import json
import logging
import sys
import tempfile
import time
import threading
import unittest
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from zipfile import ZipFile

import pymupdf
from docx import Document
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import handbook
import main
from handbook_samples import Reader, example


class StarterKitTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for attr in ("_JOB_STATE_DIR", "_SESSION_STATE_DIR", "_UPLOAD_ROOT_DIR", "_RESULT_ROOT_DIR"):
            folder = self.root / attr
            folder.mkdir()
            self.enterContext(patch.object(main, attr, folder))
        for store in (main.sessions, main.jobs, main._rate_buckets):
            self.enterContext(patch.dict(store, clear=True))
        self.api = self.enterContext(patch("analyzer.api_client.APIClient"))
        self.enterContext(patch.dict(sys.modules, {"handbook": SimpleNamespace(build_handbook=self.build)}))
        self.count = self.enterContext(patch.object(main, "_increment_usage_count"))
        self.client = self.enterContext(TestClient(main.app))
        self.calls = []
        self.failures = set()
        self.pause = threading.Event()
        self.resume = threading.Event()
        self.resume.set()
        self.addCleanup(self.resume.set)
        with pymupdf.open() as doc:
            doc.new_page().insert_text((40, 60), "Document for testing paper provenance")
            doc.new_page().insert_text((40, 60), "Results\nThe measured difference was twelve units.")
            self.pdf = doc.tobytes()

    def build(self, client, lab_paths, ref_paths, options, output_dir, progress, cache, publish):
        self.options = options
        if not cache.get("analysis_complete"):
            self.assertIsNotNone(client)
            self.calls.extend(Path(p).name for p in [*lab_paths, *ref_paths])
            cache["analysis_complete"] = self.failures.isdisjoint({"analysis", "paper"})
            cache["private"] = "analysis-data"
        else:
            self.assertIsNone(client)
            self.assertEqual(cache["private"], "analysis-data")
        progress("Preparing the handbook", 80)
        files = [
            dict(id=f"{i:02}", filename=f"{i:02}_Guide.docx", status="pending", needs_api=False, error="")
            for i in range(5)
        ]
        archive = dict(filename="Handbook.zip", status="pending", error="", needs_api=False)
        manifest = {"files": files, "zip": archive, "warnings": []}
        for entry in files:
            if entry["id"] in self.failures:
                entry.update(status="failed", error="render_failed")
            elif "analysis" in self.failures and entry["id"] == "02":
                entry.update(status="failed", error="quota_minute", needs_api=True)
            else:
                doc = Document()
                doc.add_paragraph(entry["id"])
                doc.save(output_dir / entry["filename"])
                entry.update(status="ready")
            publish(manifest)
            self.pause.set()
            if not self.resume.wait(5):
                raise TimeoutError()
        if "zip" in self.failures or not any(row["status"] == "ready" for row in files):
            archive.update(status="failed", error="zip_failed")
        else:
            with ZipFile(output_dir / archive["filename"], "w") as zipped:
                for entry in files:
                    if entry["status"] == "ready":
                        zipped.write(output_dir / entry["filename"], entry["filename"])
            archive["status"] = "ready"
        return manifest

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
        self.assertNotIn("study", status)
        self.assertNotIn("analysis-data", str(status))
        return status

    def download(self, name, session=None):
        return self.client.get(f"/api/download/{self.job}", params={"session": session or self.owner, "file": name})

    def retry(self, **fields):
        return self.client.post(f"/api/job/{self.job}/retry", json={"session_id": self.owner, **fields})

    def assert_archive_matches(self, status, ids):
        response = self.download("zip")
        self.assertEqual(response.headers["content-type"], "application/zip")
        with ZipFile(BytesIO(response.content)) as archive:
            ready = {f["id"]: f["filename"] for f in status["files"] if f["status"] == "ready"}
            self.assertEqual(set(ready), set(ids))
            self.assertCountEqual(archive.namelist(), ready.values())
            for name, filename in ready.items():
                doc = self.download(name)
                doc.raise_for_status()
                self.assertEqual(archive.read(filename), doc.content)
                self.assertTrue(Document(BytesIO(doc.content)).paragraphs)

    def test_sources_profiles_and_projects_survive_restart(self):
        body = self.upload(6)
        project = {"name": "Mechanics"}
        with patch("analyzer.processor.AnalysisPipeline.run_stage0", return_value={
            "projects": [project], "lab_name_guess": "made up",
        }):
            scan = self.client.post("/api/stage0", json=body).json()
        self.assertEqual(scan["projects"], [project])
        self.assertNotIn("lab_name_guess", scan)
        main.sessions.clear()
        fields = {"assigned_project": "Mechanics", "major": "Physics", "experience": "Thesis",
                  "known_skills": "R", "goal": "Graphs", "professor_instructions": "Read P01",
                  "student_level": "advanced", "lab_name": "Lab A"}
        status = self.start({**body, **fields, "roadmap": ["retired"]})
        self.assertEqual(self.calls[-2:], ["lab_source (6).pdf", "ref_outside.pdf"])
        self.assertEqual(len(self.calls), 7)
        self.assertEqual(self.options, {**fields, "language": "en", "web": True,
                                        "stage0_result": {"projects": [project]}})
        self.assertNotIn("Lab A", str(status))
        self.assert_archive_matches(status, ["00", "01", "02", "03", "04"])
        self.count.assert_called_once()

    def test_regular_report_recovers_with_no_additional_requests(self):
        body = {**self.upload(), "independent_mode": False}
        self.start(body)
        main.jobs.clear()
        main.sessions.clear()
        for path in self.root.rglob("*"):
            if path.suffix in (".json", ".cache"):
                self.assertNotIn("private-test-key", path.read_text(encoding="utf-8"))
        self.assertEqual(self.client.get(f"/api/job/{self.job}/status?session=wrong").status_code, 404)
        self.assertEqual(self.client.post("/api/analyze", json=body).json(), {"job_id": self.job})
        self.assertEqual(self.wait_job(self.job)["status"], "done")
        stream = self.client.get(f"/api/progress/{self.job}?session={self.owner}")
        self.assertNotIn("analysis-data", stream.text)
        self.assertTrue(json.loads(stream.text.removeprefix("data: "))["done"])
        self.assertEqual(self.client.get(f"/api/download/{self.job}?session={self.owner}").status_code, 200)
        self.assertEqual(self.retry().status_code, 409)
        self.assertEqual(len(self.calls), 2)
        self.count.assert_called_once()

    def test_retry_a_skipped_paper_even_when_every_document_was_rendered(self):
        self.failures.add("paper")
        status = self.start(self.upload())
        self.assertTrue(status["needs_api"])
        self.assertTrue(all(entry["status"] == "ready" for entry in status["files"]))
        self.failures.clear()
        self.assertEqual(self.retry(api_key="new-test-key").status_code, 200)
        self.assertFalse(self.wait_job(self.job)["needs_api"])
        self.assertEqual(self.api.call_count, 2)
        self.count.assert_called_once()

    def test_partial_render_retries_without_key_after_restart(self):
        self.failures.add("03")
        status = self.start(self.upload())
        self.assert_archive_matches(status, ["00", "01", "02", "04"])
        self.assertEqual(status["files"][3]["error"], "render_failed")
        self.assertEqual(self.download("03").status_code, 404)
        self.assertFalse(status["needs_api"])
        main.jobs.clear()
        main.sessions.clear()
        self.failures.clear()
        self.assertEqual(self.retry().json(), {"job_id": self.job})
        self.assert_archive_matches(self.wait_job(self.job), ["00", "01", "02", "03", "04"])
        self.assertEqual(len(self.calls), 2)
        self.api.assert_called_once()
        self.count.assert_called_once()

    def test_handbook_pipeline_reuses_verified_sources_across_disk_restore(self):
        self.enterContext(patch.dict(sys.modules, {"handbook": handbook}))
        labs, refs, options = example(self.root / "sample")
        uploads = [(role, (p.name, p.read_bytes(), "application/pdf"))
                   for role, group in (("files", labs), ("ref_files", refs)) for p in group]
        self.owner = self.client.post("/api/upload", files=uploads).json()["session_id"]
        body = dict(session_id=self.owner, api_key="private-test-key", api_provider="openai", **options)
        projects = body.pop("stage0_result")
        with patch("analyzer.processor.AnalysisPipeline.run_stage0", return_value=projects):
            self.assertEqual(self.client.post("/api/stage0", json=body).json()["projects"], projects["projects"])
        reader = Reader()
        self.api.reset_mock()
        self.api.return_value.call.side_effect = reader.call
        render = handbook.render_volume

        def fail_one(number, *args):
            if number == "03":
                raise OSError("private-detail")
            return render(number, *args)

        with patch.object(handbook, "render_volume", side_effect=fail_one):
            status = self.start(body)
        self.assert_archive_matches(status, ["00", "01", "02", "04"])
        self.assertNotIn("private-detail", str(status))
        self.assertEqual(status["files"][3]["error"], "render_failed")
        main.sessions.clear()
        main.jobs.clear()
        self.assertEqual(self.retry().json(), {"job_id": self.job})
        status = self.wait_job(self.job)
        self.assert_archive_matches(status, ["00", "01", "02", "03", "04"])
        self.assertCountEqual([call[0] for call in reader.calls],
                              ["HB:paper"] * 6 + ["HB:overview", "HB:concepts", "HB:methods", "HB:practice"])
        methods = ZipFile(BytesIO(self.download("03").content)).read("word/document.xml").decode()
        self.assertIn("ImageJ", methods)
        self.assertIn("연구실 논문 5편 중 5편", methods)
        self.assertNotIn("CellProfiler", methods)
        reading = ZipFile(BytesIO(self.download("04").content)).read("word/document.xml").decode()
        self.assertIn("sample-05.pdf", reading)
        self.assertIn("recommended.pdf", reading)
        self.assertIn("The median measured length was 83 pixels at 3 percent noise.", reading)
        self.assertIn("unreadable_pages", str(status["warnings"]))
        self.assertIn("partial_excerpt", str(status["warnings"]))
        self.api.assert_called_once()
        self.count.assert_called_once()

    def test_zip_failure_leaves_downloads_available(self):
        self.failures.add("zip")
        status = self.start(self.upload())
        self.assertEqual(status["zip"]["error"], "zip_failed")
        self.assertEqual(self.download("zip").status_code, 404)
        for entry in status["files"]:
            self.assertEqual(self.download(entry["id"]).status_code, 200)
        self.failures.clear()
        self.assertEqual(self.retry().status_code, 200)
        self.assert_archive_matches(self.wait_job(self.job), ["00", "01", "02", "03", "04"])
        self.api.assert_called_once()

    def test_failed_render_counts_only_after_a_successful_retry(self):
        self.failures.update(["00", "01", "02", "03", "04"])
        self.job = self.client.post("/api/analyze", json=self.upload()).json()["job_id"]
        status = self.wait_job(self.job)
        self.assertEqual(status["status"], "error")
        self.assertEqual(status["error"], "report_failed")
        self.assertFalse(status["needs_api"])
        self.count.assert_not_called()
        self.failures.clear()
        self.assertEqual(self.retry().status_code, 200)
        self.assertEqual(self.wait_job(self.job)["status"], "done")
        self.api.assert_called_once()
        self.count.assert_called_once()

    def test_interrupted_render_keeps_ready_files_and_restarts_without_a_key(self):
        self.start(self.upload())
        job = main.jobs[self.job]
        job.update(running=True, needs_api=True)
        job["files"][3].update(status="pending")
        job["zip"].update(status="pending")
        main._persist_job_state(self.job, job)
        main.jobs.clear()
        main.sessions.clear()
        status = self.wait_job(self.job)
        self.assertEqual(status["files"][3]["error"], "job_interrupted")
        self.assertFalse(status["needs_api"])
        self.assertEqual(self.download("00").status_code, 200)
        self.assertEqual(self.download("zip").status_code, 404)
        self.assertEqual(self.retry().status_code, 200)
        self.assertEqual(self.wait_job(self.job)["zip"]["status"], "ready")
        self.api.assert_called_once()
        self.count.assert_called_once()

    def test_retry_requires_key_only_for_pending_analysis_and_never_runs_twice(self):
        self.failures.add("analysis")
        self.assertTrue(self.start(self.upload())["needs_api"])
        self.assertEqual(self.retry().json()["detail"], "api_key_required")
        self.failures.clear()
        self.pause.clear()
        self.resume.clear()
        self.assertEqual(self.retry(api_key="private-test-key").status_code, 200)
        self.assertTrue(self.pause.wait(5))
        self.assertEqual(self.retry(api_key="private-test-key").status_code, 409)
        self.assertEqual(self.download("04").status_code, 200)
        self.resume.set()
        self.assert_archive_matches(self.wait_job(self.job), ["00", "01", "02", "03", "04"])
        self.assertEqual(self.api.call_count, 2)
        self.count.assert_called_once()

    def test_early_download_and_duplicate_analysis(self):
        self.resume.clear()
        body = self.upload()
        self.job = self.client.post("/api/analyze", json=body).json()["job_id"]
        self.assertTrue(self.pause.wait(5))
        status = self.client.get(f"/api/job/{self.job}/status?session={self.owner}").json()
        self.assertEqual(status["status"], "running")
        self.assertEqual(status["files"][0]["status"], "ready")
        self.assertEqual(self.download("00").status_code, 200)
        self.assertEqual(self.download("04").status_code, 404)
        self.assertEqual(self.client.post("/api/analyze", json=body).json(), {"job_id": self.job})
        self.resume.set()
        self.assertEqual(self.wait_job(self.job)["status"], "done")
        self.api.assert_called_once()

    def test_owner_and_expiry_protect_all_artifacts_and_cache(self):
        self.failures.add("03")
        self.start(self.upload())
        before = main.jobs[self.job]["_created"]
        for name in ("00", "zip"):
            self.assertEqual(self.download(name, "wrong").status_code, 404)
        self.assertEqual(self.retry(session_id="wrong").status_code, 404)
        self.assertEqual(main.jobs[self.job]["_created"], before)
        for name in ("../source.pdf", "analysis", "00_Guide.docx", "cache"):
            self.assertEqual(self.download(name).status_code, 404)
        main.jobs[self.job]["_created"] -= main._JOB_TTL_SECONDS + 1
        self.assertEqual(self.retry().status_code, 404)
        self.assertEqual(self.download("00").status_code, 404)
        self.assertEqual(self.download("zip").status_code, 404)
        self.assertFalse(main._cache_path(self.job).exists())
        self.assertFalse((main._RESULT_ROOT_DIR / self.job).exists())
        self.assertFalse(main._job_state_path(self.job).exists())

    def test_upload_limits_and_input_validation(self):
        files = [("files", ("sample.pdf", self.pdf, "application/pdf"))] * 21
        self.assertEqual(self.client.post("/api/upload", files=files).status_code, 413)
        with patch.object(main, "_MAX_TOTAL_SIZE", len(self.pdf)):
            self.assertEqual(self.client.post("/api/upload", files=files[:2]).status_code, 413)
        self.assertEqual(list(main._UPLOAD_ROOT_DIR.iterdir()), [])
        response = self.client.post("/api/analyze", json={**self.upload(20), "language": "invalid"})
        self.assertEqual(response.status_code, 422)
        self.assertNotIn("private-test-key", response.text)
        self.assertEqual(len(main.sessions[self.owner]["lab_paths"]), 20)
        self.api.assert_not_called()

    def test_request_diagnostics_exclude_keys_addresses_and_identifiers(self):
        record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, "%s %s %s %s %s",
                                   ("127.0.0.1", "GET", "/api/job/private-id/status?session=secret", "1.1", 200), None)
        main._private_access_log(record)
        self.assertEqual(record.getMessage(), "- GET /api/job 1.1 200")
        detail = main._annotate_failure_error("429 user@example.com API_KEY=secret /download?session=sensitive")
        self.assertNotIn("user@example.com", detail)
        self.assertNotIn("secret", detail)
        self.assertNotIn("sensitive", detail)
        self.assertEqual(main._canonicalize_failure_stage("paper", "json_parse_failure"), "paper")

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
