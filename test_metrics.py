import unittest
from types import SimpleNamespace
from unittest.mock import patch

import metrics


class MetricsTest(unittest.TestCase):
    def test_rates_and_available_memory(self):
        def proc(path):
            return (
                "MemTotal: 100 kB\nMemAvailable: 40 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB"
                if path.name == "meminfo"
                else "100 30"
            )

        disk = SimpleNamespace(f_blocks=100, f_bfree=40, f_bavail=30, f_frsize=4096)
        with (
            patch.object(metrics.Path, "read_text", proc),
            patch("metrics.counters", return_value=(3, 100, 70, 500, 20)),
            patch.object(metrics.os, "statvfs", return_value=disk, create=True),
        ):
            _, d = metrics.sample((1, 50, 40, 100, 50), [])
        self.assertEqual((d["cpu"], d["ram"], d["disk"]), (40, 60, 66.7))
        self.assertEqual((d["rx"], d["tx"]), (200, 0))
