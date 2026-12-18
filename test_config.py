import unittest

from monitor import configure


class Configuration(unittest.TestCase):
    def test_fail_closed(self):
        env = dict(
            ROLE="hub", HUB_IP="100.64.0.1", PEER_IP="100.64.0.2", READERS="100.64.0.3"
        )
        for patch in [
            dict(READERS=""),
            dict(ROLE="typo"),
            dict(HUB_IP="0.0.0.0"),
            dict(PEER_IP=env["HUB_IP"]),
            dict(READERS=env["PEER_IP"]),
        ]:
            with self.assertRaises(ValueError):
                configure(env | patch)
        self.assertTrue(configure(env)[0])
        self.assertFalse(configure(env | dict(ROLE="peer", READERS=""))[0])
