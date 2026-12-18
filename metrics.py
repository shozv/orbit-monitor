"""Sample Linux procfs and a configured list of systemd services."""

import os
import socket
import subprocess
import time
from pathlib import Path


def service(name):
    try:
        result = subprocess.run(
            ["systemctl", "is-active", "--", name],
            capture_output=True,
            timeout=2,
            text=True,
        )
        return result.stdout.strip() or "unknown"
    except (OSError, subprocess.TimeoutExpired):
        return "unknown"


def counters():
    a = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    net = [
        line.split(":")[1].split()
        for line in Path("/proc/net/dev").read_text().splitlines()[2:]
        if line.split(":")[0].strip().startswith(("eth", "en", "ens", "bond"))
    ]
    return (
        time.monotonic(),
        sum(a),
        a[3] + a[4],
        *[sum(int(x[i]) for x in net) for i in (0, 8)],
    )


def sample(prev, units):
    a = counters()
    m = {
        k: int(v.split()[0]) * 1024
        for k, v in (
            x.split(":") for x in Path("/proc/meminfo").read_text().splitlines()
        )
    }
    f = os.statvfs("/")
    used = f.f_blocks - f.f_bfree
    services = {s: service(s) for s in units}

    def rate(i):
        return max(0, round((a[i] - prev[i]) / max(0.01, a[0] - prev[0])))

    return a, dict(
        ts=int(time.time()),
        host=socket.gethostname(),
        cores=os.cpu_count(),
        services=services,
        cpu=round(
            min(100, max(0, 100 - 100 * (a[2] - prev[2]) / max(1, a[1] - prev[1]))), 1
        ),
        ram=round(100 * (1 - m["MemAvailable"] / m["MemTotal"]), 1),
        mem=m["MemTotal"],
        available=m["MemAvailable"],
        swap=m["SwapTotal"] - m["SwapFree"],
        swapTotal=m["SwapTotal"],
        disk=round(100 * used / (used + f.f_bavail), 1),
        free=f.f_bavail * f.f_frsize,
        total=f.f_blocks * f.f_frsize,
        rx=rate(3),
        tx=rate(4),
        uptime=int(float(Path("/proc/uptime").read_text().split()[0])),
    )
