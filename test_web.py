import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import demo
import monitor


class WebTest(unittest.TestCase):
    def test_access_boundaries(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = str(Path(tmp) / "test.db")
            with (
                monitor.ThreadingHTTPServer(("127.0.0.1", 0), monitor.Web) as server,
                patch.multiple(
                    monitor,
                    create=True,
                    DB=db,
                    HUB_IP="127.0.0.1",
                    HUB=True,
                    IP="127.0.0.1",
                    PEERS={"Peer": "127.0.0.2"},
                    READERS=set(),
                    latest=demo.populate(db),
                    PORT=server.server_port,
                ),
            ):
                t = threading.Thread(target=server.serve_forever, daemon=True)
                t.start()

                def get(path, status, headers=None):
                    conn = http.client.HTTPConnection(*server.server_address, timeout=3)
                    try:
                        conn.request("GET", path, headers=headers or {})
                        r = conn.getresponse()
                        self.assertEqual(r.status, status)
                        return r.read()
                    finally:
                        conn.close()

                try:
                    get("/api", 403)
                    get("/export.csv", 403)
                    monitor.READERS.add("127.0.0.1")
                    get("/api", 403, {"Host": "invalid.example"})
                    get("/api?h=0", 400)
                    get("/../monitor.py", 404)
                    self.assertEqual(
                        set(json.loads(get("/api", 200))["nodes"]),
                        {"Hub", "Peer", "Worker", "Storage"},
                    )
                    self.assertIn(b"Peer", get("/export.csv", 200))
                    monitor.HUB = False
                    monitor.HUB_IP = "127.0.0.1"
                    get("/api", 403)
                    get("/metrics", 200)
                finally:
                    server.shutdown()
                    t.join()
