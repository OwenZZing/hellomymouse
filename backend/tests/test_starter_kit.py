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
from unittest.mock import call, patch
from zipfile import ZipFile

import pymupdf
from docx import Document
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import handbook
import hypothesis_report
import main
from handbook_samples import Reader, example
from hypothesis_samples import IdeaReader


class ReportApiCase(unittest.TestCase):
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
        base = dict(status="pending", needs_api=False, error="")
        chapters = [dict(base, id=f"{i:02}") for i in range(5)]
        filename = "Your Lab Handbook.docx" if options.get("language") == "en" else "우리 연구실 사용설명서.docx"
        report = dict(base, id="handbook", filename=filename)
        manifest = {"files": [report], "chapters": chapters, "warnings": []}
        doc = Document()
        for entry in chapters:
            if entry["id"] in self.failures:
                entry.update(status="failed", error="render_failed")
            elif "analysis" in self.failures and entry["id"] == "02":
                entry.update(status="failed", error="quota_minute", needs_api=True)
            else:
                doc.add_heading(entry["id"], 1)
                entry.update(status="ready")
            publish(manifest)
            self.pause.set()
            if not self.resume.wait(5):
                raise TimeoutError()
        if "handbook" in self.failures or not any(row["status"] == "ready" for row in chapters):
            report.update(status="failed", error="render_failed")
        else:
            doc.save(output_dir / filename)
            report["status"] = "ready"
        return manifest

    def wait_job(self, job, expected_count=1):
        url = f"/api/job/{job}/status?session={self.owner}"
        until = time.monotonic() + 10
        while time.monotonic() < until:
            status = self.client.get(url).json()
            if status.get("status") == "error" or (
                status.get("status") == "done" and self.count.call_count >= expected_count
            ):
                return status
            time.sleep(0.025)
        self.fail("Analysis did not complete")

    def upload(self, total=1):
        files = []
        with pymupdf.open(stream=self.pdf, filetype="pdf") as doc:
            for number in range(total):
                doc.set_metadata({"title": f"Lab paper {number + 1}"})
                files.append(("files", ("source.pdf", doc.tobytes(), "application/pdf")))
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


class StarterKitTests(ReportApiCase):
    def test_gemini_daily_limit_allows_explicit_model_change_on_cached_retry(self):
        self.enterContext(patch.dict(sys.modules, {"handbook": handbook}))
        labs, refs, options = example(self.root / "sample")
        uploads = [("files", (p.name, p.read_bytes(), "application/pdf")) for p in labs]
        self.owner = self.client.post("/api/upload", files=uploads).json()["session_id"]
        reader = Reader()
        def exhausted(prompt, system, max_tokens):
            if system.startswith("HB:methods"):
                raise RuntimeError("quota_day")
            return reader.call(prompt, system, max_tokens)

        self.api.return_value.call.side_effect = exhausted
        self.api.return_value.provider = "gemini"
        status = self.start(dict(session_id=self.owner, api_key="fake", api_provider="gemini", model="gemini-helium"))
        self.assertTrue(status["needs_api"])
        self.assertTrue(any(c["error"] == "quota_day" for c in status["chapters"]))
        self.assertEqual(self.retry(use_flash_lite=True, api_key="fake", session_id="other").status_code, 404)
        self.assertEqual(self.retry(use_flash_lite=True).status_code, 400)
        self.assertEqual(main.jobs[self.job]["model"], "gemini-helium")
        self.api.return_value.call.side_effect = reader.call
        self.assertEqual(self.retry(use_flash_lite=True, api_key="fake").status_code, 200)
        done = self.wait_job(self.job)
        self.assertFalse(done["needs_api"], done)
        self.assertEqual(main.jobs[self.job]["model"], "gemini-3.5-flash-lite")
        self.assertEqual(sum(stage == "HB:paper" for stage, *_ in reader.calls), len(labs))
        self.assert_handbook(done, ["00", "01", "02", "03", "04"])
        self.count.assert_called_once_with("handbook")

    def assert_handbook(self, status, ids):
        self.assertNotIn("zip", status)
        self.assertEqual([f["id"] for f in status["files"]], ["handbook"])
        self.assertEqual(status["files"][0]["status"], "ready")
        self.assertEqual({c["id"] for c in status["chapters"] if c["status"] == "ready"}, set(ids))
        response = self.download("handbook")
        response.raise_for_status()
        default = self.client.get(f"/api/download/{self.job}?session={self.owner}")
        self.assertEqual(response.content, default.content)
        self.assertTrue(Document(BytesIO(response.content)).paragraphs)
        self.assertEqual(self.download("zip").status_code, 404)
        self.assertEqual(self.download("00").status_code, 404)
        return response.content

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
        restored = self.client.post("/api/session/restore", json={"session_id": self.owner})
        self.assertEqual(restored.headers["cache-control"], "private, no-store")
        self.assertEqual(restored.json(), {"exists": True, "projects": [project], "warnings": []})
        fields = {"assigned_project": "Mechanics", "major": "Physics", "experience": "Thesis",
                  "known_skills": "R", "goal": "Graphs", "professor_instructions": "Read P01",
                  "student_level": "advanced", "lab_name": "Lab A"}
        status = self.start({**body, **fields, "roadmap": ["retired"]})
        self.assertEqual(self.calls[-2:], ["lab_source (6).pdf", "ref_outside.pdf"])
        self.assertEqual(len(self.calls), 7)
        self.assertEqual(self.options, {**fields, "language": "en", "web": True,
                                        "stage0_result": {"projects": [project]}})
        self.assertNotIn("Lab A", str(status))
        self.assertEqual(status["files"][0]["filename"], "Your Lab Handbook.docx")
        self.assert_handbook(status, ["00", "01", "02", "03", "04"])
        self.count.assert_called_once_with("handbook")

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
        self.count.assert_called_once_with("handbook")

    def test_retry_a_skipped_paper_even_when_handbook_was_rendered(self):
        self.failures.add("paper")
        status = self.start(self.upload())
        self.assertTrue(status["needs_api"])
        self.assertTrue(all(entry["status"] == "ready" for entry in status["files"]))
        self.failures.clear()
        self.assertEqual(self.retry(api_key="new-test-key").status_code, 200)
        self.assertFalse(self.wait_job(self.job)["needs_api"])
        self.assertEqual(self.api.call_count, 2)
        self.count.assert_called_once_with("handbook")

    def test_partial_render_retries_without_key_after_restart(self):
        self.failures.add("03")
        status = self.start(self.upload())
        self.assert_handbook(status, ["00", "01", "02", "04"])
        self.assertEqual(status["chapters"][3]["error"], "render_failed")
        self.assertEqual(self.download("03").status_code, 404)
        self.assertFalse(status["needs_api"])
        main.jobs.clear()
        main.sessions.clear()
        self.failures.clear()
        self.assertEqual(self.retry().json(), {"job_id": self.job})
        self.assert_handbook(self.wait_job(self.job), ["00", "01", "02", "03", "04"])
        self.assertEqual(len(self.calls), 2)
        self.api.assert_called_once()
        self.count.assert_called_once_with("handbook")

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
        render = handbook.render_chapter

        def fail_one(number, *args):
            if number == "03":
                raise OSError("private-detail")
            return render(number, *args)

        with patch.object(handbook, "render_chapter", side_effect=fail_one):
            status = self.start(body)
        partial = self.assert_handbook(status, ["00", "01", "02", "04"])
        self.assertNotIn(b"ch03_", ZipFile(BytesIO(partial)).read("word/document.xml"))
        self.assertNotIn("private-detail", str(status))
        self.assertEqual(next(c for c in status["chapters"] if c["id"] == "03")["error"], "render_failed")
        main.sessions.clear()
        main.jobs.clear()
        with patch.object(handbook, "validate_document", side_effect=OSError("private-detail")):
            self.assertEqual(self.retry().json(), {"job_id": self.job})
            failed = self.wait_job(self.job)
        self.assertEqual(failed["error"], "report_failed")
        self.assertFalse(failed["needs_api"])
        failed_methods = next(c for c in failed["chapters"] if c["id"] == "03")
        self.assertEqual(failed_methods["status"], "failed")
        self.assertFalse(failed_methods["needs_api"])
        self.assertNotIn("saved_chapters", failed)
        self.assertNotIn("private-detail", str(failed))
        self.assertEqual(self.download("handbook").content, partial)
        self.assertEqual(self.retry().json(), {"job_id": self.job})
        status = self.wait_job(self.job)
        self.assert_handbook(status, ["00", "01", "02", "03", "04"])
        self.assertCountEqual([call[0] for call in reader.calls],
                              ["HB:paper"] * 6 + ["HB:overview", "HB:concepts", "HB:methods", "HB:foundations"])
        self.assertEqual(status["files"][0]["filename"], "우리 연구실 사용설명서.docx")
        xml = ZipFile(BytesIO(self.download("handbook").content)).read("word/document.xml").decode()
        methods, projects = xml.split('w:name="ch03_top"')[1].split('w:name="ch01_top"')
        reading = projects.split('w:name="ch04_top"')[1]
        self.assertIn("ImageJ", methods)
        self.assertIn("연구실 논문 5편 중 5편", methods)
        self.assertNotIn("CellProfiler", methods)
        self.assertIn("외부 참고 논문", reading)
        self.assertIn('w:anchor="ch00_P06"', reading)
        self.assertIn("sample-05.pdf", xml)
        self.assertIn("recommended.pdf", xml)
        self.assertIn("The median measured length was 83 pixels at 3 percent noise.", xml)
        self.assertIn("unreadable_pages", str(status["warnings"]))
        self.assertIn("partial_excerpt", str(status["warnings"]))
        self.api.assert_called_once()
        self.count.assert_called_once_with("handbook")

    def test_failed_retry_preserves_the_previous_handbook(self):
        self.failures.add("03")
        self.start(self.upload())
        original = self.download("handbook").content
        self.failures = {"handbook"}
        self.assertEqual(self.retry().status_code, 200)
        self.assertEqual(self.wait_job(self.job)["error"], "report_failed")
        self.assertEqual(self.download("handbook").content, original)
        self.failures.clear()
        self.assertEqual(self.retry().status_code, 200)
        self.assert_handbook(self.wait_job(self.job), ["00", "01", "02", "03", "04"])
        self.api.assert_called_once()
        self.count.assert_called_once_with("handbook")

    def test_legacy_volumes_remain_available_after_single_document_migration(self):
        self.start(self.upload())
        job = main.jobs[self.job]
        directory = main._RESULT_ROOT_DIR / self.job
        job.pop("chapters")
        job["files"] = []
        job["zip"] = dict(filename="legacy.zip", status="ready")
        with ZipFile(directory / "legacy.zip", "w") as archive:
            for i in range(5):
                filename = f"{i:02}.docx"
                job["files"].append(dict(id=f"{i:02}", filename=filename, status="ready"))
                (directory / filename).write_bytes(filename.encode())
                archive.write(directory / filename, filename)
        job["files"][3].update(status="failed", needs_api=False, error="render_failed")
        main._persist_job_state(self.job, job)
        main.jobs.clear()
        self.assertEqual(self.download("02").content, b"02.docx")
        self.assertEqual(self.download("03").status_code, 404)
        self.assertEqual(self.download("zip").status_code, 200)
        self.assertEqual(self.download("zip", "wrong").status_code, 404)
        self.assertEqual(self.retry().status_code, 200)
        status = self.wait_job(self.job)
        self.assertNotIn("zip", status)
        self.assertEqual(status["files"][0]["id"], "handbook")
        main.jobs.clear()
        self.assertEqual(self.download("handbook").status_code, 200)
        self.assertEqual(self.download("02").content, b"02.docx")
        self.assertEqual(self.download("zip").status_code, 200)
        self.api.assert_called_once()
        self.count.assert_called_once_with("handbook")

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
        self.count.assert_called_once_with("handbook")

    def test_interrupted_render_keeps_ready_handbook_and_restarts_without_a_key(self):
        self.start(self.upload())
        job = main.jobs[self.job]
        job.update(running=True, needs_api=True)
        job["chapters"][3].update(status="pending")
        main._persist_job_state(self.job, job)
        main.jobs.clear()
        main.sessions.clear()
        status = self.wait_job(self.job)
        self.assertEqual(status["chapters"][3]["error"], "job_interrupted")
        self.assertFalse(status["needs_api"])
        self.assertEqual(self.download("handbook").status_code, 200)
        self.assertEqual(self.download("zip").status_code, 404)
        self.assertEqual(self.retry().status_code, 200)
        self.assertEqual(self.wait_job(self.job)["chapters"][3]["status"], "ready")
        self.api.assert_called_once()
        self.count.assert_called_once_with("handbook")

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
        self.assertEqual(self.download("handbook").status_code, 200)
        self.resume.set()
        self.assert_handbook(self.wait_job(self.job), ["00", "01", "02", "03", "04"])
        self.assertEqual(self.api.call_count, 2)
        self.count.assert_called_once_with("handbook")

    def test_progress_shows_chapters_only_until_the_handbook_is_saved(self):
        self.resume.clear()
        body = self.upload()
        self.job = self.client.post("/api/analyze", json=body).json()["job_id"]
        self.assertTrue(self.pause.wait(5))
        status = self.client.get(f"/api/job/{self.job}/status?session={self.owner}").json()
        self.assertEqual(status["status"], "running")
        response = self.client.post("/api/session/delete", json={"session_id": self.owner})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(status["files"][0]["status"], "pending")
        self.assertEqual(status["chapters"][0]["status"], "ready")
        self.assertEqual(self.download("handbook").status_code, 404)
        self.assertEqual(self.download("00").status_code, 404)
        self.assertEqual(self.client.post("/api/analyze", json=body).json(), {"job_id": self.job})
        self.resume.set()
        self.assertEqual(self.wait_job(self.job)["status"], "done")
        self.api.assert_called_once()

    def test_session_delete_covers_all_owned_reports_and_survives_restart(self):
        self.start(self.upload())
        sid, first = self.owner, self.job
        self.start(self.upload())
        other = self.owner
        main._persist_job_state("old-report", {"session_id": sid, "options": {}, "running": True})
        main._write_state(main._cache_path("old-report"), {"private": "cached"})
        main.sessions.clear()
        main.jobs.clear()
        self.assertEqual(self.client.post("/api/session/delete", json={"session_id": "../bad"}).status_code, 422)
        self.assertTrue(main._cache_path(first).exists())
        for _ in range(2):
            self.assertEqual(self.client.post("/api/session/delete", json={"session_id": sid}).json(), {"ok": True})
        self.assertFalse(main._session_upload_dir(sid).exists())
        self.assertFalse(main._session_state_path(sid).exists())
        for job in (first, "old-report"):
            self.assertFalse(main._cache_path(job).exists())
            self.assertFalse(main._job_state_path(job).exists())
            self.assertFalse((main._RESULT_ROOT_DIR / job).exists())
            self.assertEqual(self.client.get(f"/api/download/{job}?session={sid}").status_code, 404)
        self.assertEqual(self.client.post("/api/session/restore", json={"session_id": sid}).json(), {"exists": False})
        self.assertTrue(main._session_upload_dir(other).exists())
        self.assertEqual(self.download("handbook").status_code, 200)

    def test_delete_during_scan_or_disk_error_can_be_retried(self):
        self.upload()
        sid = self.owner
        body = {"session_id": sid}
        main.sessions[sid]["_scanning"] = True
        self.assertEqual(self.client.post("/api/session/delete", json=body).status_code, 409)
        del main.sessions[sid]["_scanning"]
        with patch.object(main.shutil, "rmtree", side_effect=OSError("private")):
            response = self.client.post("/api/session/delete", json=body)
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private", response.text)
        self.assertTrue(main._session_state_path(sid).exists())
        self.assertEqual(self.client.post("/api/session/delete", json=body).json(), {"ok": True})
        self.assertNotIn(sid, main.sessions)
        self.assertFalse(main._session_upload_dir(sid).exists())

    def test_unreadable_session_is_not_reported_as_deleted(self):
        self.upload()
        main.sessions.clear()
        main._session_state_path(self.owner).write_text("{", encoding="utf-8")
        response = self.client.post("/api/session/delete", json={"session_id": self.owner})
        self.assertEqual(response.status_code, 503)
        self.assertTrue(main._session_upload_dir(self.owner).is_dir())

    def test_owner_and_expiry_protect_all_artifacts_and_cache(self):
        self.failures.add("03")
        self.start(self.upload())
        before = main.jobs[self.job]["_created"]
        for name in ("handbook", "00", "zip"):
            self.assertEqual(self.download(name, "wrong").status_code, 404)
        self.assertEqual(self.retry(session_id="wrong").status_code, 404)
        self.assertEqual(main.jobs[self.job]["_created"], before)
        for name in ("../source.pdf", "analysis", "00_Guide.docx", "cache"):
            self.assertEqual(self.download(name).status_code, 404)
        main.jobs[self.job]["_created"] -= main._JOB_TTL_SECONDS + 1
        self.assertEqual(self.retry().status_code, 404)
        self.assertEqual(self.download("handbook").status_code, 404)
        self.assertEqual(self.download("zip").status_code, 404)
        self.assertFalse(main._cache_path(self.job).exists())
        self.assertFalse((main._RESULT_ROOT_DIR / self.job).exists())
        self.assertFalse(main._job_state_path(self.job).exists())

    def test_duplicate_pdfs_rejected_across_upload_roles_without_creating_a_session(self):
        original = ("files", ("source.pdf", self.pdf, "application/pdf"))
        for role, name in (("files", "source.pdf"), ("files", "copy.pdf"), ("ref_files", "copy.pdf")):
            with self.subTest(role=role, name=name):
                duplicate = (role, (name, self.pdf, "application/pdf"))
                response = self.client.post("/api/upload", files=[original, duplicate])
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {"detail": "duplicate_pdf"})
                self.assertFalse(main.sessions)
                self.assertFalse(list(main._SESSION_STATE_DIR.iterdir()))
                self.assertFalse(list(main._UPLOAD_ROOT_DIR.iterdir()))
        self.api.assert_not_called()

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


class HypothesisApiTests(ReportApiCase):
    def setUp(self):
        super().setUp()
        self.enterContext(patch.dict(sys.modules, {
            "hypothesis_report": SimpleNamespace(build_hypotheses=self.build_hypotheses),
        }))

    def build_hypotheses(self, client, labs, refs, options, output, progress, cache, publish):
        self.assertNotIn("api_key", options)
        if not cache.get("analysis_complete"):
            self.assertIsNotNone(client)
            cache.update(stage="hypotheses", sources=[Path(p).name for p in [*labs, *refs]])
            progress("Reviewing evidence", 60)
            if "quota" in self.failures:
                raise RuntimeError("429 insufficient_quota private-test-key")
            cache["analysis_complete"] = True
        else:
            self.assertIsNone(client)
            self.assertEqual(cache["sources"], ["lab_source.pdf", "ref_outside.pdf"])
        name = "Hypothesis Report.docx" if options["language"] == "en" else "가설 보고서.docx"
        item = dict(id="hypotheses", filename=name, status="pending", error="", needs_api=False)
        manifest = {"files": [item], "warnings": [], "needs_api": False}
        publish(manifest)
        if "save" in self.failures:
            item.update(status="failed", error="render_failed")
        else:
            doc = Document()
            doc.add_heading(name, 1)
            doc.save(output / name)
            item.update(status="ready")
        return manifest

    def test_tool_scoped_reports_remain_distinct_after_restart(self):
        body = self.upload()
        self.start({**body, "tool": "hypotheses"})
        starter = self.job
        self.assertEqual(self.download("hypotheses").status_code, 404)
        main.jobs[starter].pop("tool")
        main._persist_job_state(starter, main.jobs[starter])
        self.job = self.client.post("/api/hypotheses", json={**body, "tool": "handbook"}).json()["job_id"]
        self.assertNotEqual(self.job, starter)
        status = self.wait_job(self.job, expected_count=2)
        self.assertEqual(status["status"], "done")
        self.assertEqual(status["tool"], "hypotheses")
        self.assertEqual(status["files"][0]["filename"], "Hypothesis Report.docx")
        self.assertFalse(status["chapters"])
        self.assertEqual(self.download("handbook").status_code, 404)
        self.assertEqual(self.download("00").status_code, 404)
        self.assertEqual(self.download("zip").status_code, 404)
        main.jobs.clear()
        main.sessions.clear()
        for route, expected in (("analyze", starter), ("hypotheses", self.job)):
            self.assertEqual(self.client.post(f"/api/{route}", json=body).json(), {"job_id": expected})
        self.assertEqual(self.wait_job(starter)["tool"], "handbook")
        self.assertEqual(self.wait_job(self.job)["tool"], "hypotheses")
        stream = self.client.get(f"/api/progress/{self.job}?session={self.owner}")
        self.assertEqual(json.loads(stream.text.removeprefix("data: "))["message"], "Hypothesis report ready")
        default = self.client.get(f"/api/download/{self.job}?session={self.owner}")
        self.assertEqual(default.content, self.download("hypotheses").content)
        self.assertEqual(Document(BytesIO(default.content)).paragraphs[0].text, "Hypothesis Report.docx")
        self.assertEqual(self.retry().status_code, 409)
        self.assertEqual(self.api.call_count, 2)
        self.assertEqual(self.count.call_args_list, [call("handbook"), call("hypotheses")])

    def test_hypothesis_pipeline_rebuilds_word_from_the_persisted_analysis(self):
        self.enterContext(patch.dict(sys.modules, {"handbook": handbook, "hypothesis_report": hypothesis_report}))
        labs, refs, options = example(self.root / "sample")
        uploads = [(role, (path.name, path.read_bytes(), "application/pdf"))
                   for role, paths in (("files", labs), ("ref_files", refs)) for path in paths]
        self.owner = self.client.post("/api/upload", files=uploads).json()["session_id"]
        projects = options.pop("stage0_result")
        body = dict(session_id=self.owner, api_key="private-test-key", api_provider="openai", **options)
        with patch("analyzer.processor.AnalysisPipeline.run_stage0", return_value=projects):
            self.assertEqual(self.client.post("/api/stage0", json=body).json()["projects"], projects["projects"])
        reader = IdeaReader()
        self.api.reset_mock()
        self.api.return_value.call.side_effect = reader.call
        with patch.object(hypothesis_report, "validate_document", side_effect=OSError("private-detail")):
            self.job = self.client.post("/api/hypotheses", json=body).json()["job_id"]
            failed = self.wait_job(self.job)
        self.assertEqual(failed["error"], "report_failed")
        self.assertNotIn("private-detail", str(failed))
        self.assertFalse(failed["needs_api"])
        self.assertEqual(self.download("hypotheses").status_code, 404)
        self.count.assert_not_called()
        main.jobs.clear()
        main.sessions.clear()
        self.assertEqual(self.retry().json(), {"job_id": self.job})
        status = self.wait_job(self.job)
        self.assertEqual(status["status"], "done", status)
        self.assertEqual(status["files"][0]["filename"], "가설 보고서.docx")
        self.assertEqual([call[0] for call in reader.calls], ["HM:paper"] * 6 + ["HM:hypotheses"])
        self.assertNotIn(body["api_key"], str(reader.calls))
        result = self.download("hypotheses")
        result.raise_for_status()
        doc = Document(BytesIO(result.content))
        self.assertEqual(doc.core_properties.author, "Hypothesis Maker")
        xml = ZipFile(BytesIO(result.content)).read("word/document.xml").decode()
        for i in range(1, 8):
            self.assertIn(f' w:name="H{i}"', xml)
        self.assertGreaterEqual(xml.count("★★★★☆"), 7)
        self.assertIn("sample-05.pdf", xml)
        self.assertIn("recommended.pdf", xml)
        self.assertIn("We used ImageJ to measure edge length in synthetic tiles.", xml)
        self.assertNotIn(body["api_key"], xml)
        self.api.assert_called_once()
        self.count.assert_called_once_with("hypotheses")

    def test_hypothesis_render_retry_and_owner_validation(self):
        self.failures.add("save")
        body = {**self.upload(), "language": "ko"}
        self.job = self.client.post("/api/hypotheses", json=body).json()["job_id"]
        failed = self.wait_job(self.job)
        self.assertEqual(failed["error"], "report_failed")
        self.assertFalse(failed["needs_api"])
        self.count.assert_not_called()
        main.jobs.clear()
        main.sessions.clear()
        self.failures.clear()
        self.assertEqual(self.retry(session_id="wrong").status_code, 404)
        self.assertEqual(self.retry().json(), {"job_id": self.job})
        status = self.wait_job(self.job)
        self.assertEqual(status["files"][0]["filename"], "가설 보고서.docx")
        self.assertEqual(self.download("hypotheses", "wrong").status_code, 404)
        self.assertEqual(self.download("hypotheses").status_code, 200)
        self.assertEqual(self.client.get(f"/api/job/{self.job}/status?session=wrong").status_code, 404)
        self.assertEqual(self.client.get(f"/api/progress/{self.job}?session=wrong").status_code, 404)
        main.jobs[self.job]["_created"] -= main._JOB_TTL_SECONDS + 1
        self.assertEqual(self.download("hypotheses").status_code, 404)
        self.assertEqual(self.retry().status_code, 404)
        self.assertFalse(main._cache_path(self.job).exists())
        self.api.assert_called_once()
        self.count.assert_called_once_with("hypotheses")

    def test_one_upload_can_run_both_tools_without_duplicate_jobs(self):
        body = self.upload()
        self.resume.clear()
        starter = self.client.post("/api/analyze", json=body).json()["job_id"]
        self.assertTrue(self.pause.wait(5))
        try:
            hypotheses = self.client.post("/api/hypotheses", json=body).json()["job_id"]
            self.assertNotEqual(hypotheses, starter)
            self.assertEqual(self.wait_job(hypotheses)["status"], "done")
            self.assertEqual(self.client.post("/api/analyze", json=body).json(), {"job_id": starter})
            self.assertEqual(self.client.post("/api/analyze", json={**body, "major": "Math"}).status_code, 409)
        finally:
            self.resume.set()
        self.assertEqual(self.wait_job(starter, expected_count=2)["status"], "done")
        self.assertEqual(self.api.call_count, 2)
        self.assertEqual(self.count.call_args_list, [call("hypotheses"), call("handbook")])

    def test_hypothesis_provider_error_is_sanitized_and_needs_a_key(self):
        self.failures.add("quota")
        body = self.upload()
        self.job = self.client.post("/api/hypotheses", json=body).json()["job_id"]
        status = self.wait_job(self.job)
        self.assertEqual(status["error"], "credit_exhausted")
        self.count.assert_not_called()
        self.assertEqual(status["stage"], "hypotheses")
        self.assertTrue(status["needs_api"])
        self.assertNotIn(body["api_key"], str(status))
        for path in (main._cache_path(self.job), main._job_state_path(self.job), main._session_state_path(self.owner)):
            self.assertNotIn(body["api_key"], path.read_text(encoding="utf-8"))
        self.failures.clear()
        self.assertEqual(self.retry().json(), {"detail": "api_key_required"})
        self.assertEqual(self.retry(api_key="replacement-test-key").json(), {"job_id": self.job})
        self.assertEqual(self.wait_job(self.job)["status"], "done")
        self.assertEqual(self.api.call_count, 2)
        self.count.assert_called_once_with("hypotheses")
