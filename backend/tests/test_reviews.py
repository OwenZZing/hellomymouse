import asyncio
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import gspread
from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
import sheets


class ReviewTests(unittest.TestCase):
    def test_saved_review_appears_with_existing_reviews_and_preserves_display_name(self):
        rows = [
            sheets._REVIEW_HEADERS,
            ["first", "", "", "5", "", "", "", "1"],
            [""] * 8,
            ["", "", "", "3", "anonymous review", "", "", "2"],
            ["second", "", "", "invalid", "", "", "", "3"],
        ]
        ws = Mock()
        ws.get.return_value = rows
        ws.get_all_records.side_effect = lambda **kw: gspread.Worksheet.get_all_records(ws, **kw)
        ws.append_row.side_effect = lambda row: rows.append(list(map(str, row)))
        job = {"session_id": "owner", "api_provider": "gemini", "model": "test-model"}
        body = main.ReviewBody(review_name=" 0007 ", review_stars=4)
        with (
            patch.dict(main.jobs, {"job": job}),
            patch.object(main, "_touch_job"),
            patch.object(sheets, "_sheet", return_value=ws),
        ):
            saved = asyncio.run(main.submit_review("job", body, "owner"))
            reviews = asyncio.run(main.get_reviews())["reviews"]
        self.assertTrue(saved["ok"])
        self.assertEqual(saved["review"], reviews[-1])
        self.assertEqual(reviews[-1]["provider"], "gemini")
        self.assertEqual(reviews[-1]["model"], "test-model")
        self.assertEqual([r["name"] for r in reviews], ["first", "", "second", "0007"])
        self.assertEqual([r["stars"] for r in reviews], [5, 3, 0, 4])

    def test_storage_errors_never_report_success_or_expose_internal_details(self):
        body = main.ReviewBody(review_name="sample")
        error = RuntimeError("internal details")
        with (
            patch.dict(main.jobs, {"job": {"session_id": "owner"}}),
            patch.object(main, "_touch_job"),
            patch.object(sheets, "append_review", side_effect=error),
            patch.object(sheets, "get_reviews", side_effect=error),
        ):
            for call in (main.submit_review("job", body, "owner"), main.submit_review_direct(body), main.get_reviews()):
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
                    asyncio.run(main.submit_review_direct(invalid))
                self.assertEqual(caught.exception.status_code, 400)
            append.assert_not_called()
