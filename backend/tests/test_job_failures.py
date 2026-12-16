import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
from handbook import analysis


class JobFailureTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(main.jobs, clear=True))
        self.enterContext(patch.object(main, "_JOB_STATE_DIR", self.root))
        self.enterContext(patch.object(main, "_RESULT_ROOT_DIR", self.root))

    async def check_terminal(self, job_id, **expected):
        status = await main.job_status(job_id, "owner")
        stream = await main.progress_stream(job_id, "owner")
        data = await asyncio.wait_for(anext(stream.body_iterator), timeout=1)
        event = json.loads(data.removeprefix("data: "))
        self.assertTrue(event["done"])
        self.assertEqual(status["status"], "error" if "error" in expected else "done")
        for response in (status, event):
            for key, value in expected.items():
                self.assertEqual(response[key], value)
            self.assertNotIn("private-detail", str(response))

    async def test_interrupted_job_and_lost_report_retain_last_stage_on_restart(self):
        for reason, path, stage, pct in (
            ("job_interrupted", "", "stage2b", 84),
            ("report_missing", str(self.root / "missing.docx"), "report", 100),
        ):
            with self.subTest(reason=reason):
                main._persist_job_state(reason, {
                    "session_id": "owner", "stage": stage, "percent": pct, "result_path": path,
                })
                await self.check_terminal(reason, error=reason, stage=stage, percent=pct)

    async def test_legacy_failure_is_sanitized_on_restore(self):
        main._persist_job_state("legacy", {
            "session_id": "owner", "stage": "analyze", "percent": 75,
            "error": "JSON parse failed: private-detail",
        })
        await self.check_terminal("legacy", error="json_parse_failure", stage="analyze", percent=75)
        self.assertNotIn("private-detail", main._job_state_path("legacy").read_text(encoding="utf-8"))

    async def test_other_session_cannot_read_job_details(self):
        main.jobs["job"] = {"session_id": "owner", "error": "provider_timeout"}
        for endpoint in (main.job_status, main.progress_stream):
            with self.assertRaises(HTTPException) as caught:
                await endpoint("job", "other")
            self.assertEqual(caught.exception.status_code, 404)
            self.assertNotIn("provider_timeout", caught.exception.detail)

    async def test_preflight_explains_failures_without_returning_provider_details(self):
        body = main.PreflightBody(api_provider="openai", api_key="demo")
        for raw, expected in (
            ("429 RESOURCE_EXHAUSTED quota exceeded per minute", "quota_minute"),
            ("429 일일 할당량을 초과했습니다", "quota_day"),
            ("429 insufficient_quota", "credit_exhausted"),
            ("429 rate limit exceeded", "rate_limit"),
            ("503 overloaded", "service_overloaded"),
            ("invalid api key", "invalid_api_key"),
            ("unrecognized error", "unknown"),
        ):
            with self.subTest(reason=expected), patch("analyzer.api_client.APIClient") as client:
                client.return_value.call.side_effect = RuntimeError(raw + " private-detail")
                with self.assertRaises(HTTPException) as caught:
                    await main.preflight(body)
                self.assertEqual(caught.exception.detail, expected)

    async def test_no_live_stream_consumer_is_required_to_detect_completion(self):
        job = {"session_id": "owner", "queue": asyncio.Queue(), "percent": 61, "stage": "stage1"}
        main.jobs["pending"] = job

        async def timeout(awaitable, timeout):
            awaitable.close()
            job["error"] = "quota_minute"
            raise asyncio.TimeoutError

        stream = await main.progress_stream("pending", "owner")
        with patch.object(main.asyncio, "wait_for", side_effect=timeout):
            event = json.loads((await anext(stream.body_iterator)).removeprefix("data: "))
        self.assertTrue(event["done"])
        self.assertEqual(event["error"], "quota_minute")
        self.assertEqual(event["percent"], 61)

    async def analyze(self, papers):
        session = {"lab_paths": list(papers)}
        body = main.AnalyzeBody(session_id="owner", api_provider="gemini", api_key="test")
        render = Mock()

        def extract(path, name):
            if "bad PDF" in papers[path].get("error", ""):
                raise ValueError(papers[path]["error"])
            return dict(excerpt=path, evidence=[(1, "results", path)], title=name, blank=[], partial=False)

        def respond(prompt, system, **kwargs):
            if system.startswith("HB:paper"):
                paper = papers[json.loads(prompt)["text"]]
                if "error" in paper:
                    raise RuntimeError(paper["error"])
                return json.dumps(paper)
            if system.startswith("HB:overview"):
                return json.dumps({"intro": "A topic", "questions": ["Why?"]})
            if system.startswith("HB:practice"):
                return json.dumps({"exercises": [{
                    "paper": "P01", "title": "Example", "purpose": "Review", "prerequisite": "None",
                    "tools": "Pencil", "minutes": 5, "task": "Explain", "check": "Clearly?",
                }]})
            self.fail("Unexpected call")

        def build(client, labs, refs, options, output, progress, cache, publish):
            data, errors = analysis.analyze(client, labs, refs, options, progress, cache)
            self.assertFalse(errors)
            render(data)
            (output / "Your Lab Handbook.docx").touch()
            return {"files": [{"id": "handbook", "filename": "Your Lab Handbook.docx", "status": "ready"}],
                    "chapters": [{"id": f"{i:02}", "status": "ready"} for i in range(5)],
                    "warnings": cache["warnings"]}

        with (
            patch.object(main, "_get_session", return_value=session),
            patch.object(main, "_touch_session"),
            patch.object(main, "_increment_usage_count"),
            patch.object(main, "threading") as threading,
            patch("analyzer.api_client.APIClient") as api,
            patch.object(analysis, "extract", side_effect=extract),
            patch.dict(sys.modules, {"handbook": SimpleNamespace(build_handbook=build)}),
        ):
            api.return_value.call.side_effect = respond
            job_id = (await main.start_analysis(body))["job_id"]
            threading.Thread.call_args.kwargs["target"]()
        for path in (main._job_state_path(job_id), main._cache_path(job_id)):
            self.assertNotIn("private-detail", path.read_text(encoding="utf-8"))
        main.jobs.clear()
        return job_id, api.return_value.call, render

    async def test_partial_failure_excludes_paper_and_restores_warning_on_completion(self):
        good = {"question": "Why?", "finding": "Result", "why": "Context", "ask": "How?",
                "explain": "Approach", "terms": [], "methods": []}
        job_id, calls, render = await self.analyze({
            "a.pdf": good, "b.pdf": {"error": "bad PDF private-detail"},
        })
        self.assertEqual(calls.call_count, 3)
        render.assert_called_once()
        self.assertEqual([p["id"] for p in render.call_args.args[0]["labs"]], ["P01"])
        await self.check_terminal(job_id, stage="report", percent=100, warnings=[
            {"stage": "paper", "paper": 2, "reason": "pdf_unreadable"},
        ])

    async def test_all_papers_failed_stops_before_synthesis_without_exposing_error(self):
        job_id, calls, render = await self.analyze({"a.pdf": {"error": "timeout private-detail"}})
        calls.assert_called_once()
        render.assert_not_called()
        await self.check_terminal(job_id, stage="paper", percent=55, error="provider_timeout", warnings=[
            {"stage": "paper", "paper": 1, "reason": "provider_timeout"},
        ])
