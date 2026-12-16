import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from analyzer.processor import AnalysisPipeline
from provider_errors import ProviderQuotaError


class AnalysisWarningTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock(provider="gemini")
        self.messages = []
        self.pipeline = AnalysisPipeline(self.client, lambda msg, pct: self.messages.append(msg))

    def test_scan_warns_on_unreadable_paper_and_json_fallback(self):
        self.client.call.return_value = "invalid"
        with patch("analyzer.processor.extract_title_abstract", side_effect=[
            {"filename": "good.pdf"}, ValueError("private/path")
        ]):
            result = self.pipeline.run_stage0(["good.pdf", "bad.pdf"])
        self.client.upload_files_for_gemini.assert_not_called()
        self.client.call.assert_called_once()
        self.assertEqual(result["projects"][0]["related_papers"], ["good.pdf"])
        self.assertEqual(self.pipeline.warnings, [
            {"stage": "stage0", "reason": "pdf_unreadable", "paper": 2},
            {"stage": "stage0", "reason": "json_parse_failure"},
        ])
        self.assertNotIn("private/path", str(self.messages))

    def test_paper_failures_are_distinct_and_progress_does_not_leak_exceptions(self):
        self.client.call.side_effect = TimeoutError("private request")
        with (
            patch("analyzer.processor.extract_paper_evidence", side_effect=lambda path: ("text" if path == "a.pdf" else "", [])),
            patch("analyzer.processor.extract_title_abstract", return_value={"title": "Test"}),
        ):
            papers = self.pipeline.run_stage1(["a.pdf"], ["b.pdf"])
        self.assertEqual(self.pipeline.stage, "stage1")
        self.assertEqual([p["reason"] for p in papers], ["provider_timeout", "pdf_unreadable"])
        self.assertNotIn("private request", str(self.messages))
        self.assertNotIn("완료", str(self.messages))
        self.client.call.assert_called_once()

    @patch.object(AnalysisPipeline, "_with_keepalive", return_value='{"hypotheses": []}')
    def test_optional_section_errors_are_preserved_after_completion(self, _synthesis):
        self.client.call.side_effect = [RuntimeError("503 private request"), "{}"]
        result = self.pipeline.run_stage2([], "", "")
        self.assertIn("hypotheses", result)
        self.assertEqual(self.pipeline.warnings, [
            {"stage": "stage2b", "reason": "service_overloaded"},
            {"stage": "stage2c", "reason": "json_parse_failure"},
        ])
        self.assertNotIn("private request", str(self.messages))

    @patch.object(AnalysisPipeline, "_with_keepalive", return_value='{"hypotheses": []}')
    def test_quota_stops_remaining_requests_in_the_correct_stage(self, _synthesis):
        checklist = '{"checklist": [], "background_knowledge": {}}'
        for stage, previous in (("stage2b", []), ("stage2c", [checklist])):
            with self.subTest(stage=stage):
                self.client.call.reset_mock()
                self.client.call.side_effect = previous + [ProviderQuotaError("daily limit")]
                with self.assertRaises(ProviderQuotaError):
                    self.pipeline.run_stage2([], "", "")
                self.assertEqual(self.pipeline.stage, stage)
                self.assertEqual(self.client.call.call_count, len(previous) + 1)
                self.assertEqual(self.pipeline.warnings, [])
