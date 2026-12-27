import unittest
from unittest.mock import patch
from pathlib import Path
import sys

import gspread
from gspread.utils import a1_to_rowcol

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import sheets


class FakeWorksheet:
    def __init__(self, title: str, rows=None):
        self.title = title
        self.rows = rows or []
        self.col_count = len(self.row_values(1)) or 8
        self.append_options = []
        self.updates = []

    def row_values(self, index: int):
        if index <= len(self.rows):
            return self.rows[index - 1]
        return []

    def append_row(self, row, value_input_option=None):
        self.append_options.append(value_input_option)
        self.rows.append(list(row))

    def add_cols(self, count):
        self.col_count += count

    def update_cell(self, row, column, value):
        assert row == 1 and column == len(self.rows[0]) + 1 and column <= self.col_count
        self.rows[0].append(value)

    def get(self, value_render_option=None, pad_values=False):
        return [row + [""] * (len(self.rows[0]) - len(row)) for row in self.rows]

    get_all_records = gspread.Worksheet.get_all_records
    get_all_values = get

    def batch_update(self, data, raw):
        self.updates.append(raw)
        for cell in data:
            row, col = a1_to_rowcol(cell["range"])
            self.rows[row - 1][col - 1] = cell["values"][0][0]

    def delete_rows(self, index):
        self.rows.pop(index - 1)


class FakeSpreadsheet:
    def __init__(self):
        self.tabs = {}

    def worksheet(self, title: str):
        if title not in self.tabs:
            raise gspread.WorksheetNotFound(title)
        return self.tabs[title]

    def add_worksheet(self, title: str, rows: int, cols: int):
        ws = FakeWorksheet(title)
        self.tabs[title] = ws
        return ws


class FakeClient:
    def __init__(self, spreadsheet: FakeSpreadsheet):
        self.spreadsheet = spreadsheet

    def open_by_key(self, key: str):
        return self.spreadsheet


class SheetsTests(unittest.TestCase):
    def test_missing_failures_sheet_is_created_with_header(self):
        spreadsheet = FakeSpreadsheet()
        client = FakeClient(spreadsheet)

        with patch.object(sheets, "_client", return_value=client):
            ws = sheets._sheet("Failures")

        self.assertEqual(ws.title, "Failures")
        self.assertEqual(ws.row_values(1), sheets._FAILURE_HEADERS)

    def test_existing_sheet_without_header_gets_header(self):
        spreadsheet = FakeSpreadsheet()
        spreadsheet.tabs["Reviews"] = FakeWorksheet("Reviews")
        client = FakeClient(spreadsheet)

        with patch.object(sheets, "_client", return_value=client):
            ws = sheets._sheet("Reviews")

        self.assertEqual(ws.row_values(1), sheets._REVIEW_HEADERS)


class BoardSheetsTests(unittest.TestCase):
    def setUp(self):
        self.book = FakeSpreadsheet()
        self.enterContext(patch.object(sheets, "_client", return_value=FakeClient(self.book)))
        self.entry = dict(id="0" * 31 + "1", name="0007", comment="0012", created=123.4,
                          edit_hash="private-hash", updated=123.4)

    def test_review_headers_extend_existing_layout_only_when_posted(self):
        old = ["old", "history", "", "5", "legacy", "", "", "2026-01-01", "keep"]
        headers = [*sheets._REVIEW_FIELDS, "moderation"]
        ws = FakeWorksheet("Reviews", [headers.copy(), old.copy()])
        self.book.tabs["Reviews"] = ws
        prior, = sheets.get_reviews()
        self.assertNotIn("id", prior)
        self.assertEqual(prior["tool"], "hypotheses")
        self.assertEqual(ws.rows[0], headers)
        for tool in ("hypotheses", "handbook"):
            sheets.append_review(dict(self.entry, id=("b" if tool == "handbook" else "a") * 32,
                                      tool=tool, stars=4, moderation="untrusted"))
        self.assertEqual(ws.rows[0], [*headers, "tool", "id", "edit_hash", "updated"])
        self.assertEqual(ws.rows[1], old)
        self.assertEqual(ws.col_count, len(ws.rows[0]))
        self.assertEqual(ws.rows[-1][8], "")
        self.assertEqual(ws.append_options, ["RAW", "RAW"])
        public = sheets.get_reviews()
        self.assertEqual(public[0], prior)
        self.assertEqual([p["tool"] for p in public[1:]], ["hypotheses", "handbook"])
        self.assertEqual(public[1]["stars"], 4)
        self.assertTrue(public[-1]["editable"])
        self.assertEqual(public[-1]["name"], "0007")
        self.assertEqual(public[-1]["comment"], "0012")
        self.assertNotIn("private-hash", repr(public))
        self.assertNotIn("edit_hash", repr(public))
        self.assertNotIn("moderation", repr(public))

    def test_guestbook_is_separate_and_plain_text_is_not_interpreted(self):
        sheets.append_guestbook(self.entry)
        sheets.append_guestbook(dict(self.entry, id="c" * 32, edit_hash="", comment="=1+2"))
        entries = sheets.get_guestbook()
        ws = self.book.tabs["Guestbook"]
        self.assertEqual(ws.rows[0], sheets._GUESTBOOK_HEADERS)
        self.assertEqual(ws.append_options[1:], ["RAW", "RAW"])
        self.assertEqual(entries[0], dict(id=self.entry["id"], editable=True, name="0007", comment="0012",
                                          created=123.4, updated=123.4))
        self.assertEqual(entries[1]["comment"], "=1+2")
        self.assertFalse(entries[1]["editable"])
        self.assertNotIn("edit_hash", repr(entries))
        self.assertEqual(sheets.get_reviews(), [])

    def test_edits_and_deletes_resolve_current_row_by_id_and_preserve_other_columns(self):
        for kind, append in (("reviews", sheets.append_review), ("guestbook", sheets.append_guestbook)):
            with self.subTest(kind=kind):
                first = self.entry["id"]
                second = "f" * 32
                append(dict(self.entry, stars=4, tool="handbook"))
                append(dict(self.entry, id=second, name="neighbor", edit_hash="other"))
                ws = self.book.tabs[sheets._BOARD_TABS[kind]]
                self.assertEqual(sheets.get_post(kind, first)["edit_hash"], "private-hash")
                neighbor = sheets.get_post(kind, second)
                ws.rows[1:] = reversed(ws.rows[1:])
                changes = dict(name="0034", comment="=1+1", updated=555)
                if kind == "reviews":
                    changes.update(stars=3, field="physics", position="student")
                self.assertTrue(sheets.update_post(kind, first, changes))
                self.assertEqual(ws.updates, [True])
                edited = sheets.get_post(kind, first)
                self.assertEqual(edited["created"], self.entry["created"])
                self.assertEqual(edited["edit_hash"], "private-hash")
                self.assertEqual({key: edited[key] for key in changes}, changes)
                self.assertEqual(sheets.get_post(kind, second), neighbor)
                ws.rows[1:] = reversed(ws.rows[1:])
                self.assertTrue(sheets.delete_post(kind, first))
                self.assertIsNone(sheets.get_post(kind, first))
                self.assertEqual(sheets.get_post(kind, second), neighbor)

    def test_missing_or_ambiguous_ids_and_immutable_fields_fail_closed(self):
        sheets.append_review(self.entry)
        ws = self.book.tabs["Reviews"]
        for key in ("id", "edit_hash", "tool", "created", "provider", "model"):
            self.assertFalse(sheets.update_post("reviews", self.entry["id"], {key: "changed"}))
        ws.rows.append(ws.rows[1].copy())
        original = [row.copy() for row in ws.rows]
        for identifier in ("", "f" * 32, self.entry["id"]):
            self.assertIsNone(sheets.get_post("reviews", identifier))
            self.assertFalse(sheets.update_post("reviews", identifier, {"name": "changed"}))
            self.assertFalse(sheets.delete_post("reviews", identifier))
        self.assertEqual(ws.rows, original)
        self.assertEqual(ws.updates, [])


if __name__ == "__main__":
    unittest.main()
