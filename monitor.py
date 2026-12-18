import base64
import binascii
import hashlib
import math
import re
import secrets
import sys
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

"""Private hub and peer for a fleet of Linux hosts."""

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
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path

from metrics import counters, sample
from storage import history, init, record

PORT = 8791


def password_digest(env):
    value = env.get("DASHBOARD_SHA256", "")
    if not re.fullmatch("[a-f0-9]{64}", value):
        raise ValueError(
            "Generate the hub login with python monitor.py --generate-password"
        )
    return value


def authorized(header, digest):
    scheme, _, data = header.partition(" ")
    if scheme.lower() != "basic" or len(data) > 512:
        return False
    try:
        user, _, password = base64.b64decode(data, validate=True).partition(b":")
    except (ValueError, binascii.Error):
        return False
    return (
        user == b"orbit"
        and bool(password)
        and secrets.compare_digest(hashlib.sha256(password).hexdigest(), digest)
    )


def generate_password():
    # The password is a uniformly random 256-bit value, never a human passphrase.
    password = secrets.token_urlsafe(32)
    return password, hashlib.sha256(password.encode()).hexdigest()


def configure(env):
    def address(value):
        ip = IPv4Address(value.strip())
        if ip not in IPv4Network("100.64.0.0/10"):
            raise ValueError("Expected a Tailscale IPv4 address")
        return str(ip)

    if env.get("ROLE") not in ("hub", "peer"):
        raise ValueError("Set ROLE to hub or peer")
    hub = env["ROLE"] == "hub"
    a = address(env["HUB_IP"])
    if hub and "PEERS" in env:
        if env.get("PEER_IP"):
            raise ValueError("Use PEERS or PEER_IP, not both")
        peers = {}
        for entry in env["PEERS"].split(","):
            name, sep, value = entry.strip().partition("=")
            if (
                not sep
                or not re.fullmatch("[A-Za-z][A-Za-z0-9_-]{0,23}", name)
                or name.lower() in {"hub", "constructor", "prototype", "tostring"}
            ):
                raise ValueError("Invalid or reserved peer name")
            if name.lower() in {n.lower() for n in peers}:
                raise ValueError("Duplicate peer name")
            peers[name] = address(value)
        if len(peers) > 16:
            raise ValueError("Up to 16 peers are supported")
    else:
        peers = {"Peer": address(env["PEER_IP"])}
    addresses = {a, *peers.values()}
    if len(addresses) != len(peers) + 1:
        raise ValueError("Node addresses must be distinct")
    readers = {address(x) for x in env.get("READERS", "").split(",") if x.strip()}
    if hub and (not readers or readers.intersection(addresses)):
        raise ValueError("Specify separate reader devices for the hub")
    units = [x.strip() for x in env.get("UNITS", "tailscaled").split(",") if x.strip()]
    return hub, a, peers, readers, units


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


def poll_one(address, now):
    start = time.monotonic()
    try:
        remote = probe(f"http://{address}:{PORT}/metrics")
        if not isinstance(remote, dict) or not isinstance(remote.get("services"), dict):
            return {}
        if not isinstance(remote.get("host"), str) or abs(remote["ts"] - now) > 80:
            return {}
        for key in (
            "ts",
            "cpu",
            "ram",
            "disk",
            "rx",
            "tx",
            "available",
            "mem",
            "swap",
            "swapTotal",
            "free",
            "total",
            "cores",
            "uptime",
        ):
            if not math.isfinite(remote[key]) or remote[key] < 0:
                return {}
        return dict(remote, ms=round((time.monotonic() - start) * 1000, 1))
    except (HTTPException, OSError, ValueError, KeyError, TypeError, OverflowError):
        return {}


def poll_peers(peers, now):
    # Keep the configuration order even when requests finish out of order.
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = pool.map(lambda ip: poll_one(ip, now), peers.values())
        return dict(zip(peers, results))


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
        if HUB:
            data.update(poll_peers(PEERS, t))
        else:
            try:
                if abs(probe(f"http://{HUB_IP}:{PORT}/health")["ts"] - t) > 80:
                    raise ValueError()
                data["Monitor utama"] = dict(services={}, ram=0, disk=0)
            except (HTTPException, OSError, ValueError, KeyError, TypeError):
                data["Monitor utama"] = {}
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
        elif HUB and peer in PEERS.values() and path == "/health":
            body = json.dumps({"ts": latest.get("ts", 0)}).encode()
        elif not HUB or peer not in READERS:
            return self.send_error(403)
        elif not getattr(self.server, "demo_only", False) and not authorized(
            self.headers.get("Authorization", ""), DIGEST
        ):
            self.send_response(401)
            self.send_header("WWW-Authenticate", 'Basic realm="Orbit"')
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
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
    global DIGEST, HUB, IP, HUB_IP, PEERS, READERS, UNITS
    HUB, HUB_IP, PEERS, READERS, UNITS = configure(os.environ)
    DIGEST = password_digest(os.environ) if HUB else None
    IP = HUB_IP if HUB else PEERS["Peer"]
    os.umask(0o077)
    with closing(sqlite3.connect(DB)) as c, c:
        init(c)
        if HUB:
            active = ["Hub", *PEERS]
            placeholders = ",".join("?" for _ in active)
            c.execute(f"delete from flags where node not in ({placeholders})", active)
    server = ThreadingHTTPServer((IP, PORT), Web, bind_and_activate=False)
    server.socket.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"tailscale0\0")
    server.server_bind()
    server.server_activate()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    collect()


if __name__ == "__main__":
    if sys.argv[1:] == ["--generate-password"]:
        password, digest = generate_password()
        print(f"Store this once in a password manager (user orbit): {password}")
        print(f"Only put this line in hub settings:\nDASHBOARD_SHA256={digest}")
    elif len(sys.argv) > 1:
        raise SystemExit("Usage: python monitor.py [--generate-password]")
    else:
        main()
