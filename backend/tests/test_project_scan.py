import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
from analyzer.processor import AnalysisPipeline


class ProjectScanTests(unittest.TestCase):
    warning = {"stage": "stage0", "reason": "invalid_projects"}

    def scan(self, projects):
        client = Mock()
        client.call.return_value = json.dumps({"projects": projects})
        pipeline = AnalysisPipeline(client)
        with patch("analyzer.processor.extract_title_abstract", side_effect=[{}, {}]):
            result = pipeline.run_stage0(["lab_a.pdf", "lab_b.pdf"])
        client.call.assert_called_once()
        return result["projects"], pipeline.warnings

    def test_invalid_rows_do_not_discard_valid_projects_or_break_selection(self):
        good = {"name": "Optics", "id": 3, "description": "Light", "related_papers": ["a.pdf"]}
        projects, warnings = self.scan([
            None, [], "text", {"name": {}}, {"name": "  "}, good,
            {"id": 3, "name": " Motion ", "description": {}, "related_papers": ["b.pdf", None, "other.pdf"]},
            {"id": [], "name": "Fields", "related_papers": "a.pdf"},
        ])
        self.assertEqual(warnings, [self.warning])
        self.assertEqual(projects[0], good)
        self.assertEqual([p["name"] for p in projects], ["Optics", "Motion", "Fields"])
        self.assertEqual([p["description"] for p in projects], ["Light", "", ""])
        self.assertEqual([p["related_papers"] for p in projects], [["a.pdf"], ["b.pdf"], []])
        self.assertEqual(len({p["id"] for p in projects}), 3)
        self.assertTrue(all(type(p["id"]) is int and p["id"] > 0 for p in projects))

    def test_invalid_scan_can_continue_with_all_papers(self):
        for malformed in ([None], [{"name": {"topic": "X"}}], {"id": 1}, None):
            with self.subTest(malformed=malformed):
                self.assertEqual(self.scan(malformed), ([], [self.warning]))

    def test_optional_fields_and_duplicate_project_names(self):
        projects, warnings = self.scan([{"name": "Optics"}])
        self.assertEqual(projects, [{"id": 1, "name": "Optics", "description": "", "related_papers": []}])
        self.assertEqual(warnings, [])
        projects, warnings = self.scan([{"name": "Optics", "related_papers": ["a.pdf"]},
                                        {"name": "Optics", "related_papers": ["b.pdf", "a.pdf"]}])
        self.assertEqual(len(projects), 1)
        self.assertEqual(projects[0]["related_papers"], ["a.pdf", "b.pdf"])
        self.assertEqual(warnings, [self.warning])

    def test_bad_saved_scan_is_repaired_on_restore_and_reused_by_both_reports(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(main, "_SESSION_STATE_DIR", folder))
        self.enterContext(patch.dict(main.sessions, clear=True))
        self.enterContext(patch.dict(main.jobs, clear=True))
        previous = {"stage": "stage0", "reason": "pdf_unreadable", "paper": 2}
        valid = {"name": "Optics", "related_papers": ["a.pdf"]}
        main._persist_session_state("saved", {
            "tmpdir": str(folder), "lab_paths": ["lab_a.pdf", "lab_b.pdf"],
            "stage0_result": {"projects": [None, valid, {"name": []}]}, "scan_warnings": [previous],
        })
        for _ in range(2):
            main.sessions.clear()
            restored = main.restore_session(main.SessionBody(session_id="saved"), main.Response())
            self.assertEqual(restored, {"exists": True, "projects": [valid], "warnings": [previous, self.warning]})
        body = main.AnalyzeBody(session_id="saved", api_provider="openai", api_key="test")
        with patch.object(main, "_launch_job") as launch:
            for start in (main.start_analysis, main.start_hypotheses):
                asyncio.run(start(body))
                options = launch.call_args.args[1]["options"]
                self.assertEqual(options["stage0_result"], {"projects": [valid]})
