from contextlib import closing

"""Private hub and peer for a pair of Linux hosts."""

import csv
import io
import json
import mimetypes
import os
import socket
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path

from metrics import counters, sample
from storage import history, init, record

PORT = 8791


def configure(env):
    def address(value):
        ip = IPv4Address(value.strip())
        if ip not in IPv4Network("100.64.0.0/10"):
            raise ValueError("Expected a Tailscale IPv4 address")
        return str(ip)

    if env.get("ROLE") not in ("hub", "peer"):
        raise ValueError("Set ROLE to hub or peer")
    hub = env["ROLE"] == "hub"
    a, b = address(env["HUB_IP"]), address(env["PEER_IP"])
    if a == b:
        raise ValueError("Choose two distinct nodes")
    readers = {address(x) for x in env.get("READERS", "").split(",") if x.strip()}
    if hub and (not readers or readers.intersection([a, b])):
        raise ValueError("Specify separate reader devices for the hub")
    units = [x.strip() for x in env.get("UNITS", "tailscaled").split(",") if x.strip()]
    return hub, a, b, readers, units


DB = os.getenv("STATE_DIRECTORY", ".") + "/metrics.db"
ROOT = Path(__file__).parent / "dist"
latest = {}
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def notify(msg):
    print(msg, flush=True)
    token, chat = os.getenv("BOT_TOKEN"), os.getenv("CHAT_ID")
    if token and chat:
        try:
            with opener.open(
                "https://api.telegram.org/bot" + token + "/sendMessage",
                urllib.parse.urlencode(dict(chat_id=chat, text=msg)).encode(),
                timeout=5,
            ):
                pass
        except Exception:
            print("Telegram delivery failed", flush=True)


def probe(url):
    with opener.open(url, timeout=4) as r:
        return json.loads(r.read(65536))


def collect():
    global latest
    prev = counters()
    time.sleep(1)
    previous = 0
    while True:
        start = time.monotonic()
        t = int(time.time())
        prev, d = sample(prev, UNITS)
        if not HUB:
            latest = d
        data = {"Hub" if HUB else "Peer": d}
        tic = time.monotonic()
        try:
            if HUB:
                remote = probe(f"http://{PEER_IP}:{PORT}/metrics")
                if (
                    not isinstance(remote.get("services"), dict)
                    or abs(remote["ts"] - t) > 80
                ):
                    raise ValueError()
                data["Peer"] = dict(
                    remote, ms=round((time.monotonic() - tic) * 1000, 1)
                )
            else:
                if abs(probe(f"http://{HUB_IP}:{PORT}/health")["ts"] - t) > 80:
                    raise ValueError()
                data["Monitor utama"] = dict(services={}, ram=0, disk=0)
        except Exception:
            data["Peer" if HUB else "Monitor utama"] = {}
        msgs = []
        with closing(sqlite3.connect(DB)) as c, c:
            for name, item in data.items():
                msgs.extend(record(c, t, name, item))
            if previous // 3600 != t // 3600:
                for table in ("samples", "events"):
                    c.execute(f"delete from {table} where t<?", (t - 90 * 86400,))
            if (
                HUB
                and previous
                and (previous + 7 * 3600) // 86400 != (t + 7 * 3600) // 86400
            ):
                msgs.append(
                    "Laporan 24 jam (WIB)\n"
                    + "\n".join(
                        f"{n} · CPU rata-rata {cpu or 0:.1f}% · disk maks {disk or 0:.1f}% · {lost} sampel gagal"
                        for n, cpu, disk, lost in c.execute(
                            "select node,avg(cpu),max(disk),sum(cpu is null) from samples where t>? group by node",
                            (t - 86400,),
                        )
                    )
                )
        previous = t
        if HUB:
            latest = dict(ts=t, nodes=data)
        for msg in msgs:
            notify(msg)
        time.sleep(max(1, 30 - time.monotonic() + start))


class Web(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        peer = self.client_address[0]
        if self.headers.get("Host") != f"{IP}:{PORT}":
            return self.send_error(403)
        u = urllib.parse.urlsplit(self.path)
        path = u.path
        mime = "application/json"
        if not HUB and peer == HUB_IP and path == "/metrics":
            body = json.dumps(latest).encode()
        elif HUB and peer == PEER_IP and path == "/health":
            body = json.dumps({"ts": latest.get("ts", 0)}).encode()
        elif not HUB or peer not in READERS:
            return self.send_error(403)
        elif path in ("/api", "/export.csv"):
            h = urllib.parse.parse_qs(u.query).get("h", ["1"])[0]
            if h not in ("1", "24", "168", "720", "2160"):
                return self.send_error(400)
            with closing(sqlite3.connect(DB)) as c, c:
                rows = history(c, int(h))
                if path == "/api":
                    body = json.dumps(
                        dict(
                            **latest,
                            history=rows,
                            events=c.execute(
                                "select * from events order by t desc limit 100"
                            ).fetchall(),
                            flags=c.execute("select * from flags").fetchall(),
                            now=int(time.time()),
                        )
                    ).encode()
                else:
                    s = io.StringIO()
                    w = csv.writer(s)
                    w.writerow(
                        [
                            "unix",
                            "server",
                            "cpu_pct",
                            "ram_pct",
                            "disk_pct",
                            "rx_Bps",
                            "tx_Bps",
                            "http_ms",
                        ]
                    )
                    w.writerows(rows)
                    mime = "text/csv"
                    body = s.getvalue().encode()
        else:
            p = (ROOT / ("index.html" if path == "/" else path.lstrip("/"))).resolve()
            if ROOT.resolve() not in p.parents or not p.is_file():
                return self.send_error(404)
            body = p.read_bytes()
            mime = mimetypes.guess_type(str(p))[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
        )
        self.end_headers()
        self.wfile.write(body)


def main():
    global HUB, IP, HUB_IP, PEER_IP, READERS, UNITS
    HUB, HUB_IP, PEER_IP, READERS, UNITS = configure(os.environ)
    IP = HUB_IP if HUB else PEER_IP
    os.umask(0o077)
    with closing(sqlite3.connect(DB)) as c, c:
        init(c)
    server = ThreadingHTTPServer((IP, PORT), Web, bind_and_activate=False)
    server.socket.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"tailscale0\0")
    server.server_bind()
    server.server_activate()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    collect()


if __name__ == "__main__":
    main()
