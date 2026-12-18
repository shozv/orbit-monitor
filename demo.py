from contextlib import closing

"""Run the compiled dashboard on loopback with synthetic telemetry."""

import math
import sqlite3
import tempfile
import time
from http.server import ThreadingHTTPServer
from pathlib import Path

import monitor
from storage import init, record


def populate(db):
    now = int(time.time())
    nodes = {}
    with closing(sqlite3.connect(db)) as c, c:
        init(c)
        for i in range(121):
            t = now - (120 - i) * 30
            for j, node in enumerate(("Hub", "Peer", "Worker", "Storage")):
                n = i + j * 31
                cpu = round(
                    17
                    + j * 12
                    + 6 * math.sin(n / 7)
                    + 3 * math.sin(n / 2)
                    + 22 * math.sin(n / 9) ** 14,
                    1,
                )
                ram = round(40 + j * 11 + 2 * math.cos(n / 10), 1)
                sample = dict(
                    ts=t,
                    host=node.lower() + "-demo",
                    cores=4,
                    uptime=112340 + j * 86400,
                    services={
                        "nginx" if not j else "worker": "active",
                        "tailscaled": "active",
                        "ssh": "active",
                    },
                    ram=ram,
                    cpu=cpu,
                    disk=54 - j * 9,
                    mem=4 * 2**30,
                    available=int((1 - ram / 100) * 4 * 2**30),
                    total=60 * 2**30,
                    free=int((46 + j * 9) * 60 * 2**30 / 100),
                    swap=0,
                    swapTotal=2**30,
                    rx=int(cpu * 4300),
                    tx=int(cpu * 2200),
                    ms=5 if j else None,
                )
                record(c, t, node, sample)
                nodes[node] = sample
    return dict(ts=now, nodes=nodes)


def serve():
    if not (monitor.ROOT / "index.html").exists():
        raise SystemExit("Run npm run build first")
    with tempfile.TemporaryDirectory() as tmp:
        monitor.HUB = True
        monitor.IP = "127.0.0.1"
        monitor.PEERS = {"Peer": "127.0.0.2"}
        monitor.READERS = {monitor.IP}
        monitor.DB = str(Path(tmp) / "demo.db")
        monitor.latest = populate(monitor.DB)
        with ThreadingHTTPServer((monitor.IP, monitor.PORT), monitor.Web) as server:
            server.demo_only = True
            server.timeout = 1
            print("Demo http://127.0.0.1:8791", flush=True)
            while True:
                server.handle_request()
                if time.time() - monitor.latest["ts"] >= 30:
                    monitor.latest = populate(monitor.DB)


if __name__ == "__main__":
    serve()
