import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import hypothesis_report as hm
from handbook_samples import example
from hypothesis_samples import IdeaReader


class HypothesisPipelineTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.labs, self.refs, self.options = example(self.root / "sources", 2)
        self.reader = IdeaReader()
        self.cache = {}

    def build(self):
        return hm.build_hypotheses(self.reader, self.labs, self.refs, self.options,
                                   self.root, lambda *_: None, self.cache, lambda *_: None)

    def synthesis(self):
        return [data for stage, data, _ in self.reader.calls if stage == "HM:hypotheses"]

    def test_invalid_or_missing_ideas_only_are_requested_again(self):
        original = self.reader.call

        def first_response(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result and len(self.synthesis()) == 1:
                items = result["hypotheses"]
                items[1]["impact_stars"] = "6"
                items[2]["source_ids"] = ["P3"]
                items[3]["source_ids"] = [{}]
                items[4]["source_ids"] = ["P1", "P40"]
                items[5]["statement"] = items[0]["statement"]
                items.pop()
            return json.dumps(result)

        self.reader.call = first_response
        self.assertEqual(self.build()["files"][0]["status"], "ready")
        first, second = self.synthesis()
        self.assertEqual(first["impact_rubric"], [list(pair) for pair in hm.STAR_LEGEND])
        self.assertEqual(first["student"]["assigned_project"], "영상 측정")
        self.assertEqual(first["focus_sources"], ["P1", "P2"])
        self.assertEqual([p["is_reference"] for p in first["papers"]], [False, False, True])
        self.assertEqual(second["requested_ids"], list(hm.IDS[1:]))
        self.assertEqual(list(second["already_covered"]), ["H1"])
        self.assertEqual(len(self.reader.calls), 5)

    def test_retry_after_restart_only_requests_unfinished_hypothesis(self):
        original = self.reader.call

        def missing_h7(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                result["hypotheses"].pop()
            return json.dumps(result)

        self.reader.call = missing_h7
        with self.assertRaisesRegex(RuntimeError, "json_parse_failure"):
            self.build()
        self.assertFalse(list(self.root.glob("*.docx")))
        self.assertEqual(set(self.cache["ideas"]), set(hm.IDS[:-1]))
        self.cache = json.loads(json.dumps(self.cache))
        self.reader = IdeaReader()
        with patch.object(hm, "extract", side_effect=AssertionError):
            self.assertEqual(self.build()["files"][0]["status"], "ready")
        self.assertEqual(len(self.reader.calls), 1)
        self.assertEqual(self.synthesis()[0]["requested_ids"], ["H7"])

    def test_quota_stops_calls_without_logging_provider_details(self):
        original = self.reader.call

        def stop(*args, **kwargs):
            if self.reader.calls:
                raise RuntimeError("requests per minute exceeded private-text")
            return original(*args, **kwargs)

        self.reader.call = stop
        with self.assertRaisesRegex(RuntimeError, "^quota_minute$"):
            self.build()
        self.assertEqual(self.cache["warnings"], [dict(stage="paper", paper=2, reason="quota_minute")])
        self.assertNotIn("private-text", json.dumps(self.cache))
        self.reader = IdeaReader()
        self.assertEqual(self.build()["files"][0]["status"], "ready")
        self.assertEqual([s for s, *_ in self.reader.calls], ["HM:paper", "HM:paper", "HM:hypotheses"])

    def test_no_hypotheses_from_external_sources_alone(self):
        self.labs = [self.root / "missing.pdf"]
        with self.assertRaisesRegex(RuntimeError, "pdf_unreadable"):
            self.build()
        self.assertEqual(self.reader.calls, [])
