import sqlite3
import unittest

import storage as m


class Checks(unittest.TestCase):
    def test_transition(self):
        c = sqlite3.connect(":memory:")
        self.addCleanup(c.close)
        m.init(c)
        d = dict(cpu=90, ram=50, disk=96, services={"ssh": "active"})
        self.assertEqual(len(m.record(c, 30, "test", d)), 1)
        for i in range(60, 330, 30):
            self.assertFalse(m.record(c, i, "test", d))
        self.assertIn("CPU", m.record(c, 330, "test", d)[0])
        self.assertEqual(len(m.record(c, 360, "test", {})), 1)
        self.assertEqual(len(m.record(c, 390, "test", dict(d, cpu=0, disk=50))), 3)
        self.assertFalse(m.issues(dict(d, disk=50), False))

    def test_missing_sample_interrupts_high_cpu(self):
        c = sqlite3.connect(":memory:")
        self.addCleanup(c.close)
        m.init(c)
        for t in range(0, 331, 30):
            d = {} if t == 120 else dict(cpu=99, ram=20, disk=20, services={})
            self.assertFalse(any("CPU" in msg for msg in m.record(c, t, "test", d)))
