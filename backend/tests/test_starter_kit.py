import json
import sys
import tempfile
import time
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import pymupdf
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
from analyzer import prompts


class StarterKitTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for attr in ("_JOB_STATE_DIR", "_SESSION_STATE_DIR", "_UPLOAD_ROOT_DIR", "_RESULT_ROOT_DIR"):
            folder = self.root / attr
            folder.mkdir()
            self.enterContext(patch.object(main, attr, folder))
        for store in (main.sessions, main.jobs, main._rate_buckets):
            self.enterContext(patch.dict(store, clear=True))
        self.enterContext(patch("analyzer.api_client.APIClient")).return_value.call.side_effect = self.generate
        self.count = self.enterContext(patch.object(main, "_increment_usage_count"))
        self.client = self.enterContext(TestClient(main.app))
        self.calls = []
        self.results = [dict(id=f"H{i}", name=f"Name {i}", statement=f"Claim {i}",
                             source_ids=["P1"], impact_stars="★★★★☆") for i in range(1, 8)]
        with pymupdf.open() as doc:
            doc.new_page().insert_text((40, 60), "Document for testing paper provenance")
            doc.new_page().insert_text((40, 60), "Results\nThe measured difference was twelve units.")
            self.pdf = doc.tobytes()

    def generate(self, data, system, max_tokens):
        if system == prompts.STAGE_1_SYSTEM:
            self.calls.append("paper")
            self.assertIn("limitations in English", data)
            ref = "professor-recommended" in data
            return json.dumps({
                "filename": "invented.pdf", "is_reference": not ref, "summary": "A comparison",
                "techniques": ["External technique" if ref else "Lab technique"],
                "software_and_tools": [{"name": "Plotter"}, {"name": "PLOTTER"}],
                "quotes": [{"quote": "The measured difference was twelve units.", "page": 1}],
                "limitation_for_hypo": "Hidden gap",
            })
        if system in (prompts.STAGE_2_SYSTEM, prompts.STAGE_2_SYSTEM_EN):
            self.calls.append("synthesis")
            self.synthesis = data
            return json.dumps({"hypotheses": self.results})
        if system in (prompts.STAGE_2B_SYSTEM, prompts.STAGE_2B_SYSTEM_EN):
            return '{"checklist":[],"background_knowledge":{},"roadmap":[]}'
        if system in (prompts.STAGE_2C_SYSTEM, prompts.STAGE_2C_SYSTEM_EN):
            self.tasks = data
            return '{"starter_tasks":[]}'
        self.fail("Unexpected API call")

    def wait_job(self, job):
        url = f"/api/job/{job}/status?session={self.owner}"
        until = time.monotonic() + 10
        while time.monotonic() < until:
            status = self.client.get(url).json()
            if status.get("status") == "error" or (status.get("status") == "done" and self.count.called):
                return status
            time.sleep(0.025)
        self.fail("Analysis did not complete")

    def upload(self, total=1):
        files = [("files", ("source.pdf", self.pdf, "application/pdf")) for _ in range(total)]
        files.append(("ref_files", ("outside.pdf", self.pdf, "application/pdf")))
        self.owner = self.client.post("/api/upload", files=files).json()["session_id"]
        return {"session_id": self.owner, "api_key": "private-test-key", "api_provider": "openai", "language": "en"}

    def start(self, body):
        self.job = self.client.post("/api/analyze", json=body).json()["job_id"]
        status = self.wait_job(self.job)
        self.assertEqual(status["status"], "done", status)
        self.assertEqual(status["filename"], "Research_Starter_Kit.docx")
        self.assertNotIn("study", status)

    def test_single_report_preserves_all_sources_and_excludes_recommended_equipment(self):
        self.start(self.upload(6))
        self.assertEqual(self.calls, ["paper"] * 7 + ["synthesis"])
        self.assertIn("source (6).pdf", self.synthesis)
        self.assertNotIn("External technique", self.synthesis)
        self.assertIn("Plotter (×6)", self.tasks)
        doc = self.client.get(f"/api/download/{self.job}?session={self.owner}")
        doc.raise_for_status()
        xml = ZipFile(BytesIO(doc.content)).read("word/document.xml").decode("utf-8")
        for i in range(1, 8):
            self.assertIn(f"Claim {i}", xml)
        self.assertIn("★★★★☆", xml)
        self.assertEqual(xml.count("PDF p. 2"), 7)
        self.assertNotIn("invented.pdf", xml)
        self.assertNotIn("External technique", xml)
        self.count.assert_called_once()

    def test_regular_report_recovers_with_no_additional_requests(self):
        self.start({**self.upload(), "independent_mode": False})
        main.jobs.clear()
        main.sessions.clear()
        for path in self.root.rglob("*.json"):
            self.assertNotIn("private-test-key", path.read_text(encoding="utf-8"))
        self.assertEqual(self.client.get(f"/api/job/{self.job}/status?session=wrong").status_code, 404)
        self.assertEqual(self.wait_job(self.job)["status"], "done")
        stream = self.client.get(f"/api/progress/{self.job}?session={self.owner}")
        self.assertTrue(json.loads(stream.text.removeprefix("data: "))["done"])
        self.assertEqual(self.client.get(f"/api/download/{self.job}?session={self.owner}").status_code, 200)
        self.assertEqual(self.calls, ["paper", "paper", "synthesis"])
        self.count.assert_called_once()

    def test_retired_requests_do_not_start_an_analysis(self):
        body = self.upload()
        response = self.client.post("/api/analyze", json={**body, "independent_mode": True})
        self.assertEqual(response.status_code, 409)
        self.assertNotIn("private-test-key", response.text)
        self.assertFalse(main.jobs)
        self.assertFalse(self.calls)
        schema = self.client.get("/openapi.json").json()
        self.assertNotIn("independent_mode", schema["components"]["schemas"]["AnalyzeBody"]["properties"])
        for action in ("feedback", "reveal"):
            self.assertNotIn(f"/api/job/{{job_id}}/{action}", schema["paths"])
        self.count.assert_not_called()

    def test_saved_guide_without_a_report_is_not_a_completed_job(self):
        self.upload()
        main._write_state(main._job_state_path("old"), {
            "session_id": self.owner, "study_context": {"study": {"background": "Draft"}},
        })
        status = self.wait_job("old")
        self.assertEqual(status["error"], "job_interrupted")
        self.assertNotIn("study", status)
        self.assertFalse(self.calls)
