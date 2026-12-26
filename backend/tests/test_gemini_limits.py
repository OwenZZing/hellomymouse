import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch, call

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gemini_limits
from analyzer.api_client import APIClient
from provider_errors import ProviderQuotaError


class GeminiReportTests(unittest.TestCase):
    def setUp(self):
        self.now = 0
        self.enterContext(patch.dict(gemini_limits._requests, clear=True))
        clock = self.enterContext(patch.object(gemini_limits, "time"))
        clock.monotonic.side_effect = lambda: self.now
        clock.sleep.side_effect = self.advance
        self.enterContext(patch.object(APIClient, "_init_gemini"))
        self.client = APIClient("gemini", "fake-report-key")
        self.client._client = Mock()
        self.client._genai_types = SimpleNamespace(GenerateContentConfig=dict)
        self.client._safety_settings = []
        self.generate = self.client._client.models.generate_content
        self.ok = SimpleNamespace(text="ok", candidates=[SimpleNamespace(finish_reason=None)])
        self.generate.return_value = self.ok
        self.status = Mock()
        self.progress = gemini_limits.report_progress(self.client, self.status, "ko")

    def advance(self, seconds):
        self.now += seconds

    def test_preflight_and_scan_count_in_same_key_window(self):
        for _ in range(2):
            gemini_limits.request("fake-report-key", self.client.model, lambda: None)
        for i in range(13):
            self.client.call(str(i))
        self.assertEqual(self.now, 0)
        gemini_limits.request("different-key", self.client.model, lambda: None, self.status)
        self.assertEqual(self.now, 0)
        self.advance(45)
        self.progress("연구 방법 정리 중", 70)
        self.client.call("next")
        self.assertEqual(self.now, 61)
        self.assertIn("16초", self.status.call_args_list[1].args[0])
        self.assertEqual(self.status.call_args, call("연구 방법 정리 중", 70))
        self.assertNotIn("fake-report-key", repr(gemini_limits._requests))

    def test_per_minute_retry_reuses_request_once(self):
        limit = RuntimeError("429 RESOURCE_EXHAUSTED inputTokensPerMinute retryDelay: 3.2s")
        self.generate.side_effect = [limit, self.ok]
        self.assertEqual(self.client.call("current"), "ok")
        self.assertEqual(self.now, 5)
        self.assertEqual(self.generate.call_args_list[0], self.generate.call_args_list[1])
        self.generate.side_effect = limit
        with self.assertRaisesRegex(ProviderQuotaError, "분당"):
            self.client.call("next")
        self.assertEqual(self.generate.call_count, 4)

    def test_reports_request_json_while_key_checks_accept_text(self):
        for prompt, field in (("HB:paper", "methods"), ("HB:method_tail", "methods"),
                              ("HB:concepts", "items"), ("HB:foundations", "items"),
                              ("HB:methods", "items"), ("HM:paper", "key_results"), ("HM:hypotheses", "hypotheses")):
            self.client.call("test", prompt + "\nWrite in Korean")
            config = self.generate.call_args.kwargs["config"]
            self.assertEqual(config["response_mime_type"], "application/json")
            self.assertIn(field, config["response_json_schema"]["required"])
            self.assertEqual(config["response_json_schema"]["properties"][field]["type"], "array")
        self.client.call("test", max_tokens=10)
        self.assertNotIn("response_mime_type", self.generate.call_args.kwargs["config"])

    def test_free_choice_does_not_switch_models_on_repeated_blocks(self):
        self.generate.return_value = SimpleNamespace(candidates=[])
        with patch("analyzer.api_client.time.sleep"), self.assertRaisesRegex(RuntimeError, "안전 필터"):
            self.client.call("test")
        self.assertEqual({c.kwargs["model"] for c in self.generate.call_args_list}, {"gemini-3.5-flash-lite"})

    def test_daily_limit_or_disabled_quota_does_not_sleep_or_switch(self):
        for reason in ("PerMinute PerDay", "PerMinute limit: 0", "PerMinute retry in 120s", "PerDay"):
            self.generate.side_effect = RuntimeError("429 RESOURCE_EXHAUSTED " + reason)
            with self.assertRaises(ProviderQuotaError):
                self.client.call("test")
        self.assertEqual(self.now, 0)
        self.assertEqual(self.generate.call_count, 4)
        self.assertEqual({c.kwargs["model"] for c in self.generate.call_args_list}, {"gemini-3.5-flash-lite"})
