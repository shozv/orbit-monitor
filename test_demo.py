import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

import demo


class DemoTest(unittest.TestCase):
    def test_refresh_keeps_one_set_of_incidents(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = str(Path(tmp) / "demo.db")
            seen = []
            for _ in range(2):
                demo.populate(db)
                with closing(sqlite3.connect(db)) as c:
                    seen.append(
                        c.execute(
                            "select node,issue,state from events order by t,node"
                        ).fetchall()
                    )
                    flags = c.execute("select node,issue,level from flags").fetchall()
            self.assertEqual(seen[0], seen[1])
            self.assertEqual(flags, [("Storage", "Disk penuh", "warning")])
            self.assertIn(("Worker", "worker", "critical"), seen[0])
            self.assertIn(("Worker", "worker", "recovered"), seen[0])

    def test_export_covers_every_range(self):
        with tempfile.TemporaryDirectory() as tmp:
            demo.export(tmp)
            for h in (1, 24, 168, 720, 2160):
                data = json.loads((Path(tmp) / f"{h}.json").read_text())
                self.assertEqual(len(data["nodes"]), 4)
                span = data["history"][-1][0] - data["history"][0][0]
                self.assertGreater(span, h * 3600 * 0.9)
                csv = (Path(tmp) / f"{h}.csv").read_text().splitlines()
                self.assertEqual(len(csv), len(data["history"]) + 1)
            self.assertIn("Tidak terjangkau", str(data["events"]))
