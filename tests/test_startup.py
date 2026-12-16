"""Verify startup response policy without a database or a live user."""
import os
import re
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend.main import app, dist


class Startup(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, FLOW_AUTH="local", FLOW_DATABASE_SOCKET="/unused"))
        database = httpx.MockTransport(lambda request: httpx.Response(200, json={"admin": False}))
        self.enterContext(patch("backend.main.httpx.AsyncHTTPTransport", return_value=database))
        self.web = self.enterContext(TestClient(app, base_url="http://localhost", client=("127.0.0.1", 1234)))

    def test_directory_and_identity_are_timed_but_never_cached(self):
        for method, path in (("GET", "/api/catalog/page"), ("POST", "/api/session/login")):
            response = self.web.request(method, path)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["Cache-Control"], "private, no-store")
            self.assertRegex(response.headers["Server-Timing"], r"^auth;dur=[\d.]+, app;dur=[\d.]+$")

    @unittest.skipUnless((dist / "index.html").is_file(), "requires the frontend build")
    def test_workbench_prefetch_matches_the_served_editor(self):
        home = self.web.get("/")
        editor = self.web.get("/workbench.html?studio")
        for response in (home, editor):
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        self.assertIn("Server-Timing", home.headers)
        hints = re.findall(r'name="workbench-asset" content="([^"]+)"', home.text)
        self.assertEqual(len(hints), 2)
        for url in hints:
            self.assertIn('".' + url + '"', editor.text)
        entry = re.findall(r'(?:src|href)="(/assets/[^"]+)"', home.text)
        self.assertTrue(entry)
        for path in entry + hints:
            asset = self.web.get(path)
            self.assertEqual(asset.status_code, 200, path)
            self.assertEqual(asset.headers["Cache-Control"], "private, max-age=31536000, immutable")
            self.assertEqual(self.web.get(path, headers={"cf-ray": "test"}).status_code, 403)
        missing = self.web.get("/assets/missing-12345678.js")
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.headers["Cache-Control"], "private, no-store")
