"""Resource lifetime checks without real provider calls or machine-specific RSS thresholds."""
import asyncio
import sys
import threading
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main
from analyzer.api_client import APIClient


class MemoryCleanupTests(unittest.TestCase):
    def setUp(self):
        self.pending = threading.Event()
        self.enterContext(patch.object(main, "_memory_cleanup_pending", self.pending))

    def test_idle_cleanup_is_deferred_and_coalesced(self):
        with (
            patch.object(main, "jobs", {"one": {"running": True}}),
            patch.object(main, "sessions", {"owner": {"_scanning": True}}),
            patch.object(main.gc, "collect") as collect,
            patch.object(main, "_trim_heap") as trim,
        ):
            main._reclaim_idle_memory()
            self.pending.set()
            self.pending.set()
            main._reclaim_idle_memory()
            main.jobs["one"]["running"] = False
            main._reclaim_idle_memory()
            collect.assert_not_called()
            trim.assert_not_called()
            self.assertTrue(self.pending.is_set())
            main.sessions["owner"].clear()
            main._reclaim_idle_memory()
            main._reclaim_idle_memory()
            collect.assert_called_once_with()
            trim.assert_called_once_with()
            self.assertFalse(self.pending.is_set())

    def test_key_check_closes_provider_on_success_and_failure(self):
        body = main.PreflightBody(api_provider="openai", api_key="fake")
        with patch("analyzer.api_client.APIClient") as make:
            client = make.return_value
            client.model = "model"
            self.assertTrue(asyncio.run(main.preflight(body))["ok"])
            client.close.assert_called_once_with()
            client.call.side_effect = RuntimeError("invalid api key")
            with self.assertRaises(main.HTTPException) as error:
                asyncio.run(main.preflight(body))
            self.assertEqual(error.exception.detail, "invalid_api_key")
            self.assertEqual(client.close.call_count, 2)

    def test_local_rebuild_needs_no_provider_and_schedules_cleanup(self):
        with patch("analyzer.api_client.APIClient") as make:
            with main._analysis_client("gemini", "", "", offline=True) as client:
                self.assertIsNone(client)
            make.assert_not_called()
            self.assertTrue(self.pending.is_set())

    def test_close_releases_callback_and_transport_only_once(self):
        client = APIClient.__new__(APIClient)
        transport = client._client = Mock()
        client.on_rate_wait = Mock()
        client.close()
        client.close()
        transport.close.assert_called_once_with()
        self.assertIsNone(client.on_rate_wait)
        self.assertIsNone(client._client)

    def test_unavailable_native_trim_is_safe(self):
        with patch.object(sys, "platform", "linux"), patch("ctypes.CDLL", return_value=object()):
            main._trim_heap()
