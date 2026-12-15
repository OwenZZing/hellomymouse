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
import starter_kit
from analyzer import prompts


class IndependentTests(unittest.TestCase):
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
        if "student_hypothesis" in json.loads(data):
            self.calls.append("feedback")
            self.reflection = json.loads(data)
            return '{"feedback":"Explain your controls.","hypotheses":["Do not expose"]}'
        self.calls.append("intro")
        return '{"lab_overview":"Lab focus","background":"Concepts","hypotheses":["Do not expose"]}'

    def wait_job(self, job):
        url = f"/api/job/{job}/status?session={self.owner}"
        until = time.monotonic() + 10
        while time.monotonic() < until:
            status = self.client.get(url).json()
            if status.get("status") != "running":
                return status
            time.sleep(0.025)
        self.fail("Analysis did not complete")

    def start(self, independent, total=1):
        files = [("files", ("source.pdf", self.pdf, "application/pdf")) for _ in range(total)]
        files.append(("ref_files", ("outside.pdf", self.pdf, "application/pdf")))
        self.owner = self.client.post("/api/upload", files=files).json()["session_id"]
        self.action = {"session_id": self.owner, "api_key": "private-test-key"}
        body = {**self.action, "api_provider": "openai", "language": "en"}
        if independent:
            body["independent_mode"] = True
        self.job = self.client.post("/api/analyze", json=body).json()["job_id"]
        self.path = f"/api/job/{self.job}"
        self.answer = {**self.action, "limitations": ["First", "Second", "Third"],
                       "hypothesis": "Student draft"}
        return self.wait_job(self.job)

    def test_study_feedback_and_explicit_reveal_after_recovery(self):
        status = self.start(True, 6)
        self.assertEqual(status["status"], "done", status)
        self.assertEqual(self.calls, ["paper"] * 7 + ["intro"])
        self.count.assert_not_called()
        self.assertEqual(status["study"]["background"], "Concepts")
        papers = status["study"]["papers"]
        self.assertEqual(len({paper["filename"] for paper in papers}), 7)
        self.assertTrue(papers[-1]["is_reference"])
        self.assertFalse(papers[0]["is_reference"])
        self.assertEqual(papers[0]["quotes"][0]["page"], 2)
        self.assertNotIn("Hidden gap", str(status))
        self.assertNotIn("Do not expose", str(status))
        self.assertEqual(self.client.get(f"/api/download/{self.job}?session={self.owner}").status_code, 404)
        self.assertEqual(self.client.post(self.path + "/reveal", json=self.action).status_code, 409)
        self.assertEqual(self.client.post(self.path + "/feedback", json={**self.answer, "api_key": ""}).status_code, 401)
        self.assertEqual(self.client.get(self.path + "/status?session=wrong").status_code, 404)
        for endpoint in ("feedback", "reveal"):
            resp = self.client.post(self.path + "/" + endpoint, json={**self.answer, "session_id": "other"})
            self.assertEqual(resp.status_code, 404)
        for bad in ({"limitations": ["a", "b"]}, {"limitations": ["a", " A ", "d"]},
                    {"limitations": ["a", "", "b"]}, {"hypothesis": "  "}):
            resp = self.client.post(self.path + "/feedback", json={**self.answer, **bad})
            self.assertEqual(resp.status_code, 422)
        feedback = self.client.post(self.path + "/feedback", json=self.answer)
        self.assertEqual(feedback.json(), {"feedback": "Explain your controls."})
        self.assertEqual(self.reflection["student_hypothesis"], "Student draft")
        self.assertEqual(self.calls, ["paper"] * 7 + ["intro", "feedback"])
        main.jobs.clear()
        main.sessions.clear()
        for path in self.root.rglob("*.json"):
            contents = path.read_text(encoding="utf-8")
            self.assertNotIn("private-test-key", contents)
            self.assertNotIn("Student draft", contents)
        restored = self.wait_job(self.job)
        self.assertEqual(restored["study"]["feedback"], "Explain your controls.")
        stream = self.client.get(f"/api/progress/{self.job}?session={self.owner}")
        self.assertEqual(json.loads(stream.text.removeprefix("data: "))["study"], restored["study"])
        report = self.client.post(self.path + "/reveal", json=self.action).json()["job_id"]
        done = self.wait_job(report)
        self.assertEqual(done["status"], "done", done)
        self.assertNotIn("study", done)
        self.assertEqual(self.client.post(self.path + "/reveal", json=self.action).json()["job_id"], report)
        self.assertEqual(self.calls, ["paper"] * 7 + ["intro", "feedback", "synthesis"])
        self.assertIn("source (6).pdf", self.synthesis)
        self.assertNotIn("External technique", self.synthesis)
        self.assertIn("Plotter (×6)", self.tasks)
        doc = self.client.get(f"/api/download/{report}?session={self.owner}")
        xml = ZipFile(BytesIO(doc.content)).read("word/document.xml").decode("utf-8")
        for i in range(1, 8):
            self.assertIn(f"Claim {i}", xml)
        self.assertEqual(xml.count("PDF p. 2"), 7)
        self.assertNotIn("invented.pdf", xml)
        self.assertNotIn("External technique", xml)
        self.count.assert_called_once()

    def test_regular_mode_still_generates_a_report(self):
        status = self.start(False)
        self.assertEqual(status["status"], "done", status)
        self.assertIn("filename", status)
        self.assertNotIn("study", status)
        self.assertEqual(self.calls, ["paper", "paper", "synthesis"])
        self.assertEqual(self.client.post(self.path + "/feedback", json=self.answer).status_code, 404)

    def test_failed_feedback_keeps_guide_and_does_not_unlock_reveal(self):
        self.start(True)
        with patch("analyzer.api_client.APIClient") as client:
            client.return_value.call.side_effect = TimeoutError("private-test-key")
            failed = self.client.post(self.path + "/feedback", json=self.answer)
        self.assertEqual(failed.json(), {"detail": "provider_timeout"})
        self.assertNotIn("feedback", self.wait_job(self.job)["study"])
        self.assertEqual(self.client.post(self.path + "/reveal", json=self.action).status_code, 409)
        self.client.post(self.path + "/feedback", json=self.answer).raise_for_status()
        self.assertEqual(self.calls, ["paper", "paper", "intro", "feedback"])

    def test_invalid_reveal_is_retryable_without_repeating_papers(self):
        self.start(True)
        self.client.post(self.path + "/feedback", json=self.answer).raise_for_status()
        with patch("analyzer.processor.AnalysisPipeline._log_parse_failure"), patch.object(self, "results", self.results[:6]):
            report = self.client.post(self.path + "/reveal", json=self.action).json()["job_id"]
            self.assertEqual(self.wait_job(report)["status"], "error")
        self.count.assert_not_called()
        retry = self.client.post(self.path + "/reveal", json=self.action).json()["job_id"]
        self.assertNotEqual(report, retry)
        self.assertEqual(self.wait_job(retry)["status"], "done")
        self.assertEqual(self.calls.count("paper"), 2)
        with self.assertRaises(ValueError):
            starter_kit.validate_seven({"hypotheses": self.results[:1] * 7})
