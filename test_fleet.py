import unittest
from unittest.mock import patch

import monitor


class FleetTest(unittest.TestCase):
    config = dict(
        ROLE="hub",
        HUB_IP="100.64.0.1",
        READERS="100.64.0.4",
        PEERS="Web=100.64.0.2,DB=100.64.0.3",
    )

    def test_validation(self):
        for entry in [
            "Hub=100.64.0.5",
            "web=100.64.0.2,WEB=100.64.0.3",
            "a=100.64.0.2,b=100.64.0.2",
            "a=100.64.0.4",
            "=100.64.0.8",
            "bad",
        ]:
            with self.assertRaises(ValueError):
                monitor.configure(self.config | dict(PEERS=entry))

    def test_independent_results(self):
        sample = dict.fromkeys(
            "ts cpu ram disk rx tx available mem swap swapTotal free total cores uptime".split(),
            1,
        )
        sample.update(host="demo", services={})

        def fetch(url):
            if ".3:" in url:
                raise TimeoutError()
            return sample

        with patch.object(monitor, "probe", fetch):
            peers = monitor.configure(self.config)[2]
            data = monitor.poll_peers(peers, 1)
            self.assertEqual(list(data), ["Web", "DB"])
            self.assertEqual(data["Web"]["host"], "demo")
            self.assertEqual(data["DB"], {})
            self.assertEqual(monitor.poll_peers(peers, 120)["Web"], {})
