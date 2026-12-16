import os
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
import sheets


class WidgetCountTests(unittest.TestCase):
    def setUp(self):
        self.today = datetime.now(timezone.utc).date().isoformat()
        self.rows = [
            ["date", "stairs", "button_count"],
            ["2020-01-01", "3", "4", "31", "27"],
            ["2020-01-02", "4", "6", "31", "9"],
        ]
        self.ws = Mock()
        self.ws.get_all_values.return_value = self.rows
        self.ws.append_row.side_effect = lambda row: self.rows.append(list(map(str, row)))
        self.ws.update.side_effect = self.update
        self.enterContext(patch.object(sheets, "_sheet", return_value=self.ws))
        self.enterContext(patch.object(main, "_widget_cache", None))
        self.enterContext(patch.object(main, "_pending_reports", {"handbook": 0, "hypotheses": 0}))
        self.client = self.enterContext(TestClient(main.app))

    def update(self, range_name, values):
        row = int(range_name.split(":")[0][1:])
        self.assertEqual(range_name, f"B{row}:F{row}")
        self.rows[row - 1][1:6] = list(map(str, values[0]))

    def assert_counts(self, widget, hypotheses, handbook):
        self.assertEqual(widget["usage_counts"], {"hypotheses": hypotheses, "handbook": handbook})
        self.assertEqual(widget["usage_count"], hypotheses + handbook)

    def test_legacy_snapshots_all_go_to_hypotheses_and_round_trip_separately(self):
        widget = self.client.get("/api/widget").json()
        self.assert_counts(widget, 31, 0)
        self.assertEqual((widget["stairs"], widget["view_count"], widget["button_count"]), (4, 0, 0))
        self.ws.append_row.assert_not_called()
        self.ws.update.assert_not_called()
        main._increment_usage_count("handbook")
        self.assertEqual(self.rows[-1], [self.today, "4", "0", "31", "0", "1"])
        main._increment_usage_count("hypotheses")
        self.assert_counts(self.client.post("/api/widget/view").json(), 32, 1)
        self.assertEqual(self.client.post("/api/widget/button").json(), {"button_count": 1})
        with patch.dict(os.environ, WIDGET_SECRET="test"):
            response = self.client.post("/api/widget/stairs", json={"secret": "test", "count": 7})
        self.assert_counts(response.json(), 32, 1)
        self.assertEqual(self.rows[-1], [self.today, "7", "1", "32", "1", "1"])
        main._widget_cache = None
        self.assert_counts(self.client.get("/api/widget").json(), 32, 1)

    def test_day_rollover_and_incomplete_rows_keep_each_historical_maximum(self):
        self.rows[0] = sheets._WIDGET_HEADERS
        self.rows[-1] = ["2020-01-02", "4", "6", "30", "9", "3"]
        self.rows.append(["2020-01-03", "5", "6", "", "7"])
        self.assert_counts(self.client.post("/api/widget/view").json(), 31, 3)
        self.client.post("/api/widget/button")
        main._widget_cache["last_updated"] = "2020-01-04"
        main._increment_usage_count("handbook")
        self.assertEqual(self.rows[-1], [self.today, "5", "0", "31", "0", "4"])

    def test_unavailable_sheet_never_overwrites_with_zero_or_loses_pending_report(self):
        self.ws.get_all_values.side_effect = RuntimeError("unavailable")
        main._increment_usage_count("handbook")
        self.assertEqual(self.client.post("/api/widget/view").status_code, 503)
        self.ws.update.assert_not_called()
        self.ws.append_row.assert_not_called()
        self.ws.get_all_values.side_effect = None
        self.assert_counts(self.client.get("/api/widget").json(), 31, 1)
        self.assertEqual(self.rows[-1][3:], ["31", "0", "1"])
        self.ws.update.side_effect = TimeoutError()
        main._increment_usage_count("hypotheses")
        self.ws.update.side_effect = self.update
        self.assert_counts(self.client.get("/api/widget").json(), 32, 1)
        self.assertEqual(self.rows[-1][3:], ["32", "0", "1"])

    def test_concurrent_reports_start_from_an_empty_sheet(self):
        self.rows[:] = [sheets._WIDGET_HEADERS]
        self.assert_counts(self.client.get("/api/widget").json(), 0, 0)
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(main._increment_usage_count, ["handbook", "hypotheses", "handbook"] * 4))
        self.assertEqual(len(self.rows), 2)
        self.assertEqual(self.rows[-1][3:], ["4", "0", "8"])
        self.assert_counts(self.client.get("/api/widget").json(), 4, 8)
