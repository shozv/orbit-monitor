from contextlib import closing, contextmanager

"""Run the compiled dashboard on loopback with synthetic telemetry."""

import math
import sqlite3
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path

import monitor
from storage import init, record

DAY = 86400


def ages(days):
    """Seconds before now, oldest first. Older samples are sparser."""
    if days:
        yield from range(days * DAY, DAY, -900)
        yield from range(DAY, 3600, -120)
    yield from range(3600, -1, -30)


def synthetic(j, node, t, age):
    if node == "Peer" and 12 * DAY <= age < 12 * DAY + 900:
        return {}
    n = 120 - age / 30 + j * 31
    cpu = round(
        max(
            1,
            17
            + j * 12
            + 6 * math.sin(n / 7)
            + 3 * math.sin(n / 2)
            + 22 * math.sin(n / 9) ** 14
            + 5 * math.sin(age / DAY * math.tau)
            + 3 * math.sin(age / DAY / 7 * math.tau),
        ),
        1,
    )
    ram = round(40 + j * 11 + 2 * math.cos(n / 10), 1)
    # Storage fills up slowly and passes the 85% warning three days before now.
    disk = round(86 - age / DAY / 3, 1) if node == "Storage" else 54 - j * 9
    down = node == "Worker" and 1500 <= age < 2400
    return dict(
        ts=t,
        host=node.lower() + "-demo",
        cores=4,
        uptime=112340 + j * DAY,
        services={
            "nginx" if not j else "worker": "failed" if down else "active",
            "tailscaled": "active",
            "ssh": "active",
        },
        ram=ram,
        cpu=cpu,
        disk=disk,
        mem=4 * 2**30,
        available=int((1 - ram / 100) * 4 * 2**30),
        total=60 * 2**30,
        free=int((100 - disk) * 60 * 2**30 / 100),
        swap=0,
        swapTotal=2**30,
        rx=int(cpu * 4300),
        tx=int(cpu * 2200),
        ms=5 if j else None,
    )


def populate(db, days=0):
    now = int(time.time())
    nodes = {}
    with closing(sqlite3.connect(db)) as c, c:
        init(c)
        # Each refresh rebuilds the story, so incidents are not repeated.
        for table in ("samples", "events", "flags"):
            c.execute(f"delete from {table}")
        for age in ages(days):
            for j, node in enumerate(("Hub", "Peer", "Worker", "Storage")):
                nodes[node] = synthetic(j, node, now - age, age)
                record(c, now - age, node, nodes[node])
    return dict(ts=now, nodes=nodes)


@contextmanager
def demo_server(days=0):
    with tempfile.TemporaryDirectory() as tmp:
        monitor.HUB = True
        monitor.IP = "127.0.0.1"
        monitor.PEERS = {"Peer": "127.0.0.2"}
        monitor.READERS = {monitor.IP}
        monitor.DB = str(Path(tmp) / "demo.db")
        monitor.latest = populate(monitor.DB, days)
        with ThreadingHTTPServer((monitor.IP, monitor.PORT), monitor.Web) as server:
            server.demo_only = True
            yield server


def serve():
    if not (monitor.ROOT / "index.html").exists():
        raise SystemExit("Run npm run build first")
    with demo_server() as server:
        server.timeout = 1
        print("Demo http://127.0.0.1:8791", flush=True)
        while True:
            server.handle_request()
            if time.time() - monitor.latest["ts"] >= 30:
                monitor.latest = populate(monitor.DB)


def export(folder):
    """Save real API responses for the static demo."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    with demo_server(days=90) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            for h in (1, 24, 168, 720, 2160):
                for path, suffix in (("api", "json"), ("export.csv", "csv")):
                    url = f"http://{monitor.IP}:{monitor.PORT}/{path}?h={h}"
                    with monitor.opener.open(url, timeout=30) as r:
                        (folder / f"{h}.{suffix}").write_bytes(r.read())
        finally:
            server.shutdown()


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--export":
        export(sys.argv[2])
    elif len(sys.argv) > 1:
        raise SystemExit("Usage: python demo.py [--export FOLDER]")
    else:
        serve()
