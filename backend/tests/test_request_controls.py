import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import main


class RequestControlTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(main._rate_buckets, clear=True))

    def test_exact_web_origins_and_explicit_preview_only(self):
        with patch.dict(os.environ, clear=True):
            self.assertIn("http://localhost:3000", main._allowed_origins())
            os.environ.update(RAILWAY_PROJECT_ID="sample",
                              CORS_EXTRA_ORIGINS="https://preview.example.test/,https://*.vercel.app,*")
            self.assertEqual(main._allowed_origins(), [
                "https://hellomymouse.com", "https://www.hellomymouse.com", "https://preview.example.test"
            ])
        with TestClient(main.app) as client:
            for origin, status in (("https://hellomymouse.com", 200), ("https://unrelated.vercel.app", 400)):
                response = client.options("/api/session/restore", headers={
                    "Origin": origin, "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type",
                })
                self.assertEqual(response.status_code, status)
                self.assertNotIn("access-control-allow-credentials", response.headers)

    def test_widget_write_limit_uses_resolved_client_address(self):
        with TestClient(main.app) as client, patch.object(main, "_widget_state", return_value={"button_count": 1}) as write:
            for i in range(20):
                response = client.post("/api/widget/button", headers={"X-Forwarded-For": f"192.0.2.{i}"})
                self.assertEqual(response.status_code, 200)
            response = client.post("/api/widget/button")
            self.assertEqual(response.status_code, 429)
            self.assertEqual(response.headers["retry-after"], "60")
            self.assertEqual(write.call_count, 20)

    def test_private_proxy_preserves_separate_session_budgets(self):
        with TestClient(main.app, client=("10.1.1.1", 1234)) as client, patch.object(main, "_get_session", return_value=None):
            for _ in range(30):
                response = client.post("/api/session/restore", json={"session_id": "first"})
                self.assertEqual(response.status_code, 200)
            self.assertEqual(client.post("/api/session/restore", json={"session_id": "first"}).status_code, 429)
            self.assertEqual(client.post("/api/session/restore", json={"session_id": "second"}).status_code, 200)
