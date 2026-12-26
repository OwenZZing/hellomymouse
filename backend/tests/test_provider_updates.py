import asyncio
import json
import sys
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
from analyzer.api_client import APIClient
from analyzer.processor import AnalysisPipeline
from config import DEFAULT_MODELS, MODEL_CAPS, MODEL_REPLACEMENTS, resolve_model
from provider_errors import ProviderQuotaError, openai_limit_error


class ModelTests(unittest.TestCase):
    def test_frontend_and_backend_agree(self):
        catalog_path = Path(__file__).resolve().parents[2] / "frontend/app/tools/hypothesis-maker/models.json"
        catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
        self.assertEqual(catalog["models"], MODEL_CAPS)
        self.assertEqual(catalog["replacements"], MODEL_REPLACEMENTS)
        for provider, options in catalog["models"].items():
            self.assertEqual(next(iter(options)), DEFAULT_MODELS[provider])
            for replacement in MODEL_REPLACEMENTS.get(provider, {}).values():
                self.assertIn(replacement, options)

    def test_only_legacy_selections_are_migrated(self):
        self.assertEqual(resolve_model("claude", ""), "claude-sonnet-5-6")
        self.assertEqual(resolve_model("claude", "claude-sonnet-5-5"), "claude-sonnet-5-5")
        self.assertEqual(resolve_model("gemini", ""), "gemini-3.5-flash-lite")
        self.assertEqual(resolve_model("gemini", "gemini-helium"), "gemini-helium")
        self.assertEqual(resolve_model("gemini", "gemini-4-hydrogen"), "gemini-4-hydrogen")
        self.assertEqual(resolve_model("gemini", "gemini-4-argon"), "gemini-4-carbon")
        self.assertEqual(resolve_model("gemini", "gemini-3.7-flash"), "gemini-3.8-flash")
        self.assertEqual(resolve_model("openai", "gpt-5-mini"), "gpt-6.1-terra")
        self.assertEqual(resolve_model("openai", "gpt-5-nano"), "gpt-6-luna")
        self.assertEqual(resolve_model("openai", "gpt-5.2"), "gpt-5.2")
        self.assertEqual(resolve_model("gemini", "gemini-3.5-flash"), "gemini-3.6-flash")
        self.assertEqual(resolve_model("openrouter", "openai/gpt-oss-120b:free"), "openrouter/free")
        self.assertEqual(resolve_model("openrouter", "custom/model"), "custom/model")

    def test_preflight_uses_migrated_model_off_event_loop(self):
        loop_thread = threading.get_ident()

        def check_call(**kwargs):
            self.assertNotEqual(threading.get_ident(), loop_thread)
            return "OK"

        body = main.PreflightBody(api_provider="openai", api_key="test", model="gpt-5-mini")
        with patch.object(APIClient, "_init_openai"), patch.object(APIClient, "call", side_effect=check_call):
            self.assertEqual(asyncio.run(main.preflight(body)), {"ok": True, "model": "gpt-6.1-terra"})

    def test_failed_job_records_effective_model_over_stale_frontend_value(self):
        body = main.AnalyzeBody(session_id="s", api_provider="openai", api_key="test", model="gpt-5-mini")
        with (
            patch.dict(main.jobs, {}, clear=True),
            patch.object(main, "_get_session", return_value={"lab_paths": []}),
            patch.object(main, "_touch_session"),
            patch.object(main, "_persist_job_state"),
            patch.object(main.sheets, "append_failure") as append,
        ):
            with patch.object(main.threading.Thread, "start"):
                job_id = asyncio.run(main.start_analysis(body))["job_id"]
            feedback = main.FailureFeedbackBody(job_id=job_id, model=body.model, stage="analyze")
            asyncio.run(main.submit_failure_feedback(feedback))
            self.assertEqual(append.call_args.args[0]["model"], "gpt-6.1-terra")

    def test_stage0_scan_off_event_loop_and_connection_signature(self):
        loop_thread = threading.get_ident()

        def scan(paths):
            self.assertNotEqual(threading.get_ident(), loop_thread)
            return {"projects": paths}

        body = main.Stage0Body(session_id="s", api_provider="gemini", api_key="test")
        with (
            patch.object(main, "_get_session", return_value={"lab_paths": ["test.pdf"]}),
            patch.object(main, "_touch_session"),
            patch.object(APIClient, "_init_gemini"),
            patch.object(AnalysisPipeline, "run_stage0", side_effect=scan),
        ):
            self.assertEqual(asyncio.run(main.run_stage0(body))["projects"], ["test.pdf"])
        for error in ("서버 연결이 끊겼습니다.", "Server connection lost."):
            self.assertEqual(main._canonicalize_failure_stage("stage0", error, ""), "stage0")
            self.assertTrue(main._annotate_failure_error(error).startswith("[sig:connection_lost]"))


class QuotaTests(unittest.TestCase):
    def test_openai_billing_and_throttling_have_distinct_signatures(self):
        for code in ("credit_balance_exhausted", "insufficient_quota", "project_spend_limit_exceeded",
                     "rate_limit_exceeded", None):
            with self.subTest(code=code):
                error = openai_limit_error(SimpleNamespace(code=code, type=None))
                signature = "rate_limit" if code in ("rate_limit_exceeded", None) else "quota_exhausted"
                self.assertTrue(main._annotate_failure_error(str(error)).startswith(f"[sig:{signature}]"))

    @patch.object(APIClient, "_init_gemini")
    @patch("analyzer.processor.extract_title_abstract", return_value={"filename": "test.pdf"})
    def test_scan_stops_on_quota_instead_of_sending_a_second_request(self, _extract, _init):
        client = APIClient("gemini", "test")
        client._client = Mock()
        client._genai_types = Mock()
        client._safety_settings = []
        generate = client._client.models.generate_content
        for period, expected in (("per minute", "분당"), ("per day", "일일")):
            generate.reset_mock()
            generate.side_effect = RuntimeError(f"429 RESOURCE_EXHAUSTED. Quota exceeded {period}")
            with self.assertRaisesRegex(ProviderQuotaError, expected):
                AnalysisPipeline(client).run_stage0(["test.pdf"])
            generate.assert_called_once()

    def test_quota_interrupts_batch_before_queued_papers_are_sent(self):
        client = Mock()
        client.call.side_effect = ProviderQuotaError("Gemini API 일일 할당량 초과")
        with (
            patch("analyzer.processor.extract_paper_evidence", return_value=("text", [])),
            patch("analyzer.processor.extract_title_abstract", return_value={"title": "Test"}),
            patch("analyzer.processor.build_stage1_prompt", return_value="test"),
            self.assertRaises(ProviderQuotaError),
        ):
            AnalysisPipeline(client).run_stage1(["test.pdf"] * 19, [])
        self.assertGreater(client.call.call_count, 0)
        self.assertLessEqual(client.call.call_count, 3)

    def test_local_pdf_error_does_not_abort_batch(self):
        with patch("analyzer.processor.extract_paper_evidence", side_effect=ValueError("bad PDF")):
            results = AnalysisPipeline(Mock()).run_stage1(["bad.pdf"], [])
        self.assertEqual(results[0]["error"], "bad PDF")
