import sys
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
import sheets


class CommunityTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(main._rate_buckets, clear=True))
        self.enterContext(patch.object(main, "_reviews_cache", None))
        self.enterContext(patch.object(main, "_guestbook_cache", None))
        self.rows = {"reviews": {}, "guestbook": {}}
        for kind, append in (("reviews", "append_review"), ("guestbook", "append_guestbook")):
            table = self.rows[kind]
            self.enterContext(patch.object(sheets, append, side_effect=lambda row, t=table: t.update({row["id"]: row})))
            self.enterContext(patch.object(sheets, "get_" + kind, side_effect=lambda t=table: list(t.values())))
        self.enterContext(patch.object(sheets, "get_post", side_effect=lambda kind, key: self.rows[kind].get(key)))
        self.enterContext(patch.object(sheets, "update_post", side_effect=self.update))
        self.enterContext(patch.object(sheets, "delete_post", side_effect=lambda kind, key: bool(self.rows[kind].pop(key))))
        self.client = self.enterContext(TestClient(main.app))
        self.password = "수정 용 암호 507"
        self.message = dict(name=" 0007 ", comment=" 반갑습니다! ", password=self.password)

    def update(self, kind, key, changes):
        self.assertFalse({"tool", "id", "edit_hash", "created", "password"} & changes.keys())
        self.rows[kind][key].update(changes)
        return True

    def write(self, path, body, status=200):
        response = self.client.post("/api/" + path, json=body)
        self.assertEqual(response.status_code, status, response.text)
        self.assertNotIn(self.password, response.text)
        self.assertNotIn("edit_hash", response.text)
        self.assertNotIn("scrypt-v1", response.text)
        return response.json()

    def test_guestbook_create_list_edit_and_delete_invalidate_cache_and_omit_passwords(self):
        self.assertEqual(self.client.get("/api/guestbook").json(), {"entries": []})
        first = self.write("guestbook", self.message)["post"]
        second = self.write("guestbook", dict(self.message, name=""))["post"]
        self.assertRegex(first["id"], "^[0-9a-f]{32}$")
        self.assertEqual(first["name"], "0007")
        self.assertEqual(first["comment"], "반갑습니다!")
        self.assertTrue(first["editable"])
        self.assertEqual(first["updated"], 0)
        self.assertEqual(second["name"], "")
        rows = self.rows["guestbook"]
        self.assertNotIn(self.password, str(rows))
        self.assertNotEqual(rows[first["id"]]["edit_hash"], rows[second["id"]]["edit_hash"])
        self.assertEqual(self.client.get("/api/guestbook").json()["entries"], [first, second])
        path = "guestbook/" + first["id"]
        changed = self.write(path + "/edit", dict(self.message, comment="수정한 글"))["post"]
        self.assertEqual(changed["comment"], "수정한 글")
        self.assertEqual(first["created"], changed["created"])
        self.assertGreaterEqual(changed["updated"], first["created"])
        self.assertEqual(self.client.get("/api/guestbook").json()["entries"], [changed, second])
        self.assertEqual(self.write(path + "/delete", {"password": self.password}), {"ok": True})
        self.assertEqual(self.client.get("/api/guestbook").json()["entries"], [second])
        self.write(path + "/edit", self.message, 404)

    def test_tool_reviews_need_no_report_and_cannot_be_reassigned(self):
        summary = "/api/reviews?summary=true"
        self.assertEqual(self.client.get(summary).json()["reviews"], [])
        body = dict(self.message, field=" Neuroscience ", position="학생", stars=4, tool="handbook")
        review = self.write("reviews", body)["post"]
        self.assertEqual(review["provider"], "")
        self.assertEqual(review["model"], "")
        self.assertEqual(review["field"], "Neuroscience")
        plain = self.write("reviews", dict(stars=3, tool="hypotheses"))["post"]
        self.assertFalse(plain["editable"])
        self.assertEqual(self.client.get("/api/reviews").json()["reviews"], [review, plain])
        self.assertEqual(self.client.get(summary).json()["reviews"],
                         [{"tool": "handbook", "stars": 4}, {"tool": "hypotheses", "stars": 3}])
        self.write(f"reviews/{plain['id']}/edit", dict(body, tool="hypotheses"), 403)
        path = f"reviews/{review['id']}"
        self.write(path + "/edit", dict(body, tool="hypotheses"), 400)
        self.write(path + "/edit", dict(body, password=""), 422)
        saved = self.write(path + "/edit", dict(body, stars=5))["post"]
        self.assertEqual(saved["stars"], 5)
        self.assertEqual(self.client.get(summary).json()["reviews"][0], {"tool": "handbook", "stars": 5})
        self.write(path + "/delete", {"password": self.password})
        self.assertEqual(self.client.get("/api/reviews").json()["reviews"], [plain])

    def test_game_review_can_be_edited_and_removed_but_not_moved_to_a_research_tool(self):
        body = dict(self.message, tool="surgery-trainer")
        game = self.write("reviews", body)["post"]
        self.assertEqual(game["tool"], "surgery-trainer")
        path = f"reviews/{game['id']}"
        self.write(path + "/edit", dict(body, tool="handbook"), 400)
        saved = self.write(path + "/edit", dict(body, stars=5))["post"]
        self.assertEqual(saved["stars"], 5)
        self.assertEqual(self.client.get("/api/reviews").json()["reviews"], [saved])
        self.write(path + "/delete", {"password": self.password})
        self.assertEqual(self.client.get("/api/reviews").json()["reviews"], [])
        self.assertEqual(self.client.get("/api/guestbook").json()["entries"], [])

    def test_wrong_password_missing_post_or_cross_board_does_not_change_content(self):
        key = self.write("guestbook", self.message)["post"]["id"]
        wrong = "wrong password"
        self.write(f"guestbook/{key}/edit", dict(password=wrong, comment="changed"), 403)
        self.write(f"guestbook/{key}/delete", dict(password=wrong), 403)
        self.write(f"reviews/{key}/delete", dict(password=self.password), 404)
        self.write("guestbook/2/delete", dict(password=self.password), 404)
        self.rows["guestbook"][key]["edit_hash"] = "malformed"
        self.write(f"guestbook/{key}/delete", dict(password=self.password), 403)
        sheets.delete_post.assert_not_called()
        sheets.update_post.assert_not_called()

    def test_bad_passwords_and_sensitive_input_are_never_echoed_or_saved(self):
        for password in ("", "seven77", "12345678" * 17, " " * 10, None, {"secret": self.password}):
            main._rate_buckets.clear()
            self.write("guestbook", dict(self.message, password=password), 422)
        self.write("reviews", dict(self.message, tool="handbook", field="api_key=private"), 400)
        self.write("guestbook", dict(self.message, comment="My password " + self.password), 400)
        self.write("guestbook", dict(self.message, name="sk-fake_private_key_for_test"), 400)
        self.write("guestbook", dict(self.message, edit_hash="override"), 422)
        self.assertNotIn(self.password, repr(main.GuestbookPost(**self.message)))
        sheets.append_guestbook.assert_not_called()
        sheets.append_review.assert_not_called()

    def test_post_fields_and_body_limits(self):
        for changes in (dict(comment=" "), dict(name="n" * 61), dict(comment="x" * 2001),
                        dict(id="spoofed"), dict(created=123)):
            self.write("guestbook", dict(self.message, **changes), 422)
        main._rate_buckets.clear()
        for changes in (dict(tool="wrong"), dict(stars=6), dict(stars=True), dict(model="spoofed"),
                        dict(comment="", stars=0)):
            self.write("reviews", {**self.message, "tool": "handbook", **changes}, 422)
        main._rate_buckets.clear()
        self.write("guestbook", dict(self.message, comment="x" * 32769), 413)
        self.assertEqual(self.client.post("/api/reviews", content=b"{}").status_code, 415)
        sheets.append_guestbook.assert_not_called()
        sheets.append_review.assert_not_called()

    def test_post_attempts_share_limits_across_endpoints(self):
        for _ in range(5):
            self.write("reviews", {"tool": "handbook", "stars": 4})
        self.write("guestbook", self.message, 429)
        for i in range(6):
            suffix = "edit" if i % 2 else "delete"
            self.write("guestbook/" + "a" * 32 + "/" + suffix, self.message if i % 2 else
                       {"password": self.password}, 404)
        self.write("guestbook/" + "a" * 32 + "/delete", {"password": self.password}, 429)
        self.assertEqual(sheets.get_post.call_count, 6)

    def test_unavailable_storage_is_reported_without_private_details(self):
        with patch.object(sheets, "append_review", side_effect=RuntimeError(self.password)):
            self.write("reviews", dict(self.message, tool="hypotheses"), 503)
        with patch.object(sheets, "get_guestbook", side_effect=RuntimeError(self.password)):
            result = self.client.get("/api/guestbook")
            self.assertEqual(result.status_code, 503)
            self.assertNotIn(self.password, result.text)
        key = self.write("guestbook", self.message)["post"]["id"]
        with patch.object(sheets, "update_post", return_value=False):
            self.write(f"guestbook/{key}/edit", self.message, 404)
        with patch.object(sheets, "delete_post", return_value=False):
            self.write(f"guestbook/{key}/delete", {"password": self.password}, 404)
