import asyncio
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import gspread
from fastapi import HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
import sheets


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, REVIEW_ADMIN_TOKEN="test-admin"))
        self.enterContext(patch.dict(main._rate_buckets, clear=True))
        self.enterContext(patch.object(main, "_reviews_cache", None))

    def review_sheet(self, rows, width=9):
        ws = Mock(col_count=width)
        ws.row_values.side_effect = lambda index: rows[index - 1]
        ws.get.return_value = rows
        ws.get_all_records.side_effect = lambda **kw: gspread.Worksheet.get_all_records(ws, **kw)
        ws.append_row.side_effect = lambda row, **kwargs: rows.append(list(map(str, row)))
        ws.update_cell.side_effect = lambda r, c, value: rows[r - 1].insert(c - 1, value)
        self.enterContext(patch.object(sheets, "_sheet", return_value=ws))
        return ws

    def test_saved_review_appears_with_existing_reviews_and_preserves_display_name(self):
        rows = [
            sheets._REVIEW_HEADERS,
            ["first", "", "", "5", "", "", "", "1"],
            [""] * 8,
            ["", "", "", "3", "anonymous review", "", "", "2"],
            ["second", "", "", "invalid", "", "", "", "3"],
        ]
        ws = self.review_sheet(rows)
        job = {"session_id": "owner", "api_provider": "gemini", "model": "test-model", "tool": "handbook"}
        body = main.ReviewBody(review_name=" 0007 ", review_stars=4)
        with (
            patch.dict(main.jobs, {"job": job}),
            patch.object(main, "_touch_job"),
        ):
            saved = asyncio.run(main.submit_review("job", body, "owner"))
            reviews = asyncio.run(main.get_reviews())["reviews"]
        self.assertTrue(saved["ok"])
        self.assertEqual(saved["review"], reviews[-1])
        self.assertEqual(reviews[-1]["provider"], "gemini")
        self.assertEqual(reviews[-1]["model"], "test-model")
        self.assertEqual([r["name"] for r in reviews], ["first", "", "second", "0007"])
        self.assertEqual([r["stars"] for r in reviews], [5, 3, 0, 4])
        self.assertEqual([r["tool"] for r in reviews], ["hypotheses"] * 3 + ["handbook"])
        ws.update_cell.assert_not_called()

    def test_game_review_round_trips_separately_from_research_and_legacy_ratings(self):
        rows = [list(sheets._POST_HEADERS), ["legacy", "", "", "3", "older review", "", "", "1"],
                ["researcher", "", "", "4", "", "", "", "2", "handbook"]]
        self.review_sheet(rows, width=len(rows[0]))
        client = self.enterContext(TestClient(main.app))
        summary = "/api/reviews?summary=true"
        existing = [{"tool": "hypotheses", "stars": 3}, {"tool": "handbook", "stars": 4}]
        self.assertEqual(client.get(summary).json()["reviews"], existing)
        game = {"tool": "surgery-trainer", "stars": 5}
        response = client.post("/api/reviews", json={**game, "comment": "게임 후기"})
        self.assertEqual(response.status_code, 200)
        review = client.get("/api/reviews").json()["reviews"][-1]
        self.assertEqual(review["id"], response.json()["post"]["id"])
        self.assertEqual(review["comment"], "게임 후기")
        self.assertEqual(review["tool"], game["tool"])
        self.assertEqual(client.get(summary).json()["reviews"], [*existing, game])

    def test_tool_column_is_added_only_on_first_write_and_keeps_original_rows(self):
        original = [[f"old-{i}", "", "", "5", "old", "", "", f"2026-0{i}-01"] for i in range(4, 9)]
        rows = [list(sheets._REVIEW_FIELDS), *(row.copy() for row in original)]
        ws = self.review_sheet(rows, width=8)
        client = self.enterContext(TestClient(main.app))
        old = client.get("/api/reviews").json()["reviews"]
        self.assertEqual([r["tool"] for r in old], ["hypotheses"] * 5)
        self.assertTrue(all("created" not in r for r in old))
        self.assertEqual([r["created"] for r in sheets.get_reviews()], [row[7] for row in original])
        ws.add_cols.assert_not_called()
        ws.update_cell.assert_not_called()
        ws.append_row.assert_not_called()
        with patch.dict(main.jobs, clear=True), patch.object(main, "_touch_job"):
            for tool, spoofed in (("handbook", "hypotheses"), ("hypotheses", "handbook")):
                main.jobs["job"] = {"session_id": "owner", "tool": tool}
                response = client.post("/api/review/job?session=owner", json={
                    "review_name": "new", "review_stars": 4, "tool": spoofed, "review_tool": spoofed,
                })
                self.assertEqual(response.json()["review"]["tool"], tool)
        ws.add_cols.assert_called_once_with(1)
        ws.update_cell.assert_called_once_with(1, 9, "tool")
        self.assertEqual(rows[0], sheets._REVIEW_HEADERS)
        self.assertEqual(rows[1:6], original)
        self.assertEqual([row[8] for row in rows[6:]], ["handbook", "hypotheses"])
        self.assertEqual(client.get("/api/reviews").json()["reviews"][:5], old)

    def test_existing_custom_columns_are_not_reused_for_the_tool(self):
        rows = [[*sheets._REVIEW_FIELDS, "moderation"], ["old", "", "", 4, "", "", "", "t", "keep"]]
        ws = self.review_sheet(rows, width=26)
        sheets.append_review({"name": "new", "tool": "handbook"})
        ws.add_cols.assert_not_called()
        ws.update_cell.assert_called_once_with(1, 10, "tool")
        self.assertEqual(rows[0][-2:], ["moderation", "tool"])
        self.assertEqual(rows[1][-1], "keep")
        self.assertEqual(rows[2][-2:], ["", "handbook"])

    def test_summary_only_exposes_ratings_and_invalidates_when_reviews_change(self):
        client = self.enterContext(TestClient(main.app))
        rows = [sheets._REVIEW_HEADERS, ["name", "", "", 4, "comment", "model", "id", "now", "handbook"]]
        ws = self.review_sheet(rows)
        ws.delete_rows.side_effect = lambda row: rows.pop(row - 1)
        headers = {"Authorization": "Bearer test-admin"}
        summary = "/api/reviews?summary=true"
        original = [{"tool": "handbook", "stars": 4}]
        self.assertEqual(client.get(summary).json()["reviews"], original)
        self.assertEqual(client.get("/api/reviews").json()["reviews"][0]["name"], "name")
        self.assertEqual(ws.get_all_records.call_count, 1)
        saved = client.post("/api/review-direct", headers=headers, json={"review_stars": 3})
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(client.get(summary).json()["reviews"], [*original, {"tool": "hypotheses", "stars": 3}])
        self.assertEqual(client.delete("/api/review/3", headers=headers).status_code, 200)
        self.assertEqual(client.get(summary).json()["reviews"], original)
        self.assertEqual(ws.get_all_records.call_count, 3)

    def test_restored_jobs_and_legacy_direct_reviews_use_server_defaults(self):
        body = main.ReviewBody(review_name="name", tool="handbook")
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(main, "_JOB_STATE_DIR", Path(tmp)),
            patch.dict(main.jobs, clear=True),
            patch.object(sheets, "append_review") as save,
        ):
            for job_id, metadata, expected in (
                ("older", {}, "handbook"),
                ("new", {"tool": "hypotheses"}, "hypotheses"),
            ):
                main._persist_job_state(job_id, {"session_id": "owner", "options": {}, **metadata})
                result = asyncio.run(main.submit_review(job_id, body, "owner"))
                self.assertEqual(result["review"]["tool"], expected)
                self.assertEqual(save.call_args.args[0]["tool"], expected)
            result = asyncio.run(main.submit_review_direct(body, "Bearer test-admin"))
            self.assertEqual(result["review"]["tool"], "hypotheses")

    def test_admin_actions_require_their_own_bearer_token(self):
        client = self.enterContext(TestClient(main.app))
        append = self.enterContext(patch.object(sheets, "append_review"))
        remove = self.enterContext(patch.object(sheets, "delete_review"))
        valid = {"Authorization": "Bearer test-admin"}
        for token, headers, expected in (
            ("", valid, 503), ("test-admin", {}, 403),
            ("test-admin", {"Authorization": "Bearer wrong"}, 403),
        ):
            with patch.dict(os.environ, REVIEW_ADMIN_TOKEN=token):
                self.assertEqual(client.post("/api/review-direct", json={"review_name": "A"},
                                             headers=headers).status_code, expected)
                self.assertEqual(client.delete("/api/review/2", headers=headers).status_code, expected)
        self.assertEqual(client.delete("/api/review/1", headers=valid).status_code, 400)
        append.assert_not_called()
        remove.assert_not_called()
        response = client.post("/api/review-direct", json={"review_name": "A"}, headers=valid)
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("created", response.json()["review"])
        self.assertEqual(client.delete("/api/review/2", headers=valid).status_code, 200)
        append.assert_called_once()
        remove.assert_called_once_with(2)

    def test_storage_errors_never_report_success_or_expose_internal_details(self):
        body = main.ReviewBody(review_name="sample")
        error = RuntimeError("internal details")
        with (
            patch.dict(main.jobs, {"job": {"session_id": "owner"}}),
            patch.object(main, "_touch_job"),
            patch.object(sheets, "append_review", side_effect=error),
            patch.object(sheets, "get_reviews", side_effect=error),
        ):
            for call in (main.submit_review("job", body, "owner"),
                         main.submit_review_direct(body, "Bearer test-admin"), main.get_reviews()):
                with self.assertRaises(HTTPException) as caught:
                    asyncio.run(call)
                self.assertEqual(caught.exception.status_code, 503)
                self.assertNotIn("internal details", caught.exception.detail)

    def test_invalid_or_unauthorized_reviews_are_not_written(self):
        body = main.ReviewBody(review_name="sample")
        with (
            patch.dict(main.jobs, {"job": {"session_id": "owner"}}),
            patch.object(main, "_touch_job"),
            patch.object(sheets, "append_review") as append,
        ):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(main.submit_review("job", body, "other"))
            self.assertEqual(caught.exception.status_code, 404)
            for invalid in (main.ReviewBody(review_name="  "), main.ReviewBody(review_stars=6)):
                with self.assertRaises(HTTPException) as caught:
                    asyncio.run(main.submit_review_direct(invalid, "Bearer test-admin"))
                self.assertEqual(caught.exception.status_code, 400)
            append.assert_not_called()
