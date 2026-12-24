# <img src="public/orbit.svg" width="36" alt=""> Orbit Monitor

[![CI](https://github.com/shozv/orbit-monitor/actions/workflows/ci.yml/badge.svg)](https://github.com/shozv/orbit-monitor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-56e1b2)](LICENSE)

**[Open the live demo](https://shozv.github.io/orbit-monitor/)** · [Run it locally](#run-the-local-demo) · [Deployment](#deploy-on-a-private-tailnet) · [How it works](#how-it-works) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)

Orbit Monitor is a self-hosted VPS monitoring dashboard. Track CPU, memory, disk space and network traffic, review performance trends and get alerts when services go down.

<a href="https://shozv.github.io/orbit-monitor/">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/demo-light.png">
    <img src="docs/demo.png" alt="Orbit dashboard showing four simulated Linux servers, a disk space warning and CPU history">
  </picture>
</a>

*The live demo and screenshots use simulated data. The demo is a static copy of real API responses, so its charts do not change between visits.*

The interface is available in English and Indonesian with light and dark themes. It follows the browser language and system theme until you pick one in the header. Timestamps use WIB (UTC+7).

## Run the local demo

Use Python 3.12+ and Node.js 24 with npm. No VPS, SSH key, or Tailscale account is needed for the demo.

```sh
git clone https://github.com/shozv/orbit-monitor.git
cd orbit-monitor
npm ci
npm run build
python demo.py
```

Open [the local dashboard](http://127.0.0.1:8791/). The four-server demo generates a rolling hour of sample data in a temporary SQLite database. Stop it with Ctrl+C.

## What it measures

- CPU, available RAM, swap, root filesystem usage, uptime and network throughput on interfaces starting with eth, en or bond.
- System-wide systemd units chosen separately on each host. Orbit checks unit state only. It does not run application health checks.
- HTTP round-trip time between hub and peer. An unreachable node or a sample more than 80 seconds out of sync triggers an incident.
- CPU above 85% for five minutes, available memory below 15%, disk above 85% or 95%, and service failures. The dashboard shows current issues and the 100 most recent transitions.
- Samples every 30 seconds with 90-day retention. Charts and CSV downloads average longer ranges into time buckets. CSV timestamps are Unix seconds.

## How it works

```mermaid
flowchart LR
  R[Approved browser] -- "login over Tailscale" --> H
  subgraph H[Hub]
    M[monitor.py] --> S[(SQLite)]
  end
  M -- "reads metrics every 30 s" --> A[Peer 1]
  M -- "reads metrics every 30 s" --> B[Peer 2 to 16]
  A -. "checks hub heartbeat" .-> M
  B -. "checks hub heartbeat" .-> M
  M -- "incident changes" --> T[Telegram, optional]
```

| Decision | Reason |
| --- | --- |
| Python standard library only on servers | Nothing to install with pip and a small surface to audit on each monitored host |
| SQLite instead of a time-series database | One process writes a few rows every 30 seconds. Long ranges are averaged into about 360 points per server |
| Hub polls the peers | Peers accept metric requests from the hub address only, and one slow peer does not lose data from the others |
| Record state changes, not every failed check | An ongoing problem alerts when it starts, changes severity or recovers, not on every sample |
| Several access checks | Orbit listens on the Tailscale interface, accepts listed devices only and then asks for a generated password |
| Demo built from the real API | CI runs the backend on simulated data and saves its responses, so the demo needs no server |

Known limits: a Telegram alert is sent once without a retry, and service checks read systemd state without testing the application itself.

## Deploy on a private tailnet

A **hub** stores history and serves the dashboard. It polls 1–16 **peers** concurrently. Each peer checks the hub heartbeat. Install one instance per Linux machine with synchronized clocks and a working tailscale0 interface. Allow TCP 8791 between the hub and each peer in both directions, and from reader devices to the hub.

### Configure the hub

Use [settings.example](deploy/settings.example) for the hub and [peer.example](deploy/peer.example) on each peer. Replace every example address. Generate a password in a private terminal using Python 3.12+.

```sh
python3 monitor.py --generate-password
```

Save the generated password in a password manager. Copy only the DASHBOARD_SHA256 line into the hub settings. **Existing hubs need this setting before upgrading.** Generate a new password and restart to rotate it. Do not use a human-chosen password with this digest format.

| Setting | Value |
| --- | --- |
| ROLE | hub or peer |
| HUB_IP | Tailscale IPv4 of the hub, the same on all hosts |
| PEERS | Hub only. Comma-separated names and addresses, e.g. Web=100.64.0.2,Worker=100.64.0.4. Use a letter followed by up to 23 letters, digits, hyphens or underscores. Keep names stable for history. |
| PEER_IP | Each peer's own Tailscale IPv4. Also supported on the hub instead of PEERS for one node named Peer. |
| READERS | Hub only. Comma-separated Tailscale IPv4 addresses of approved viewer devices, distinct from the servers |
| DASHBOARD_SHA256 | Required on the hub. The generated password digest |
| UNITS | Native deployment only. System service names such as ssh,tailscaled,nginx. Leave empty for containers. |
| BOT_TOKEN and CHAT_ID | Optional Telegram settings. Leave unset to keep reports local |

### Docker Compose on Linux

Use Linux Docker Engine with host networking and the Compose plugin. Run these commands from the checkout on each host. Choose the appropriate settings example before the first start.

```sh
# On a peer, use deploy/peer.example instead
install -m 600 deploy/settings.example settings
# Edit settings before continuing
docker compose up -d --build
docker compose logs --tail 30
```

The named volume stores SQLite data. Use `docker compose down` to stop without removing it. Containers report Linux procfs and host network counters. Disk space refers to the container filesystem and the hostname is the container's. Use systemd for native host disk and service checks. The container does not mount the host root or Docker socket.

For an independent demo on Linux, run `docker compose -f compose.demo.yaml up --build` and open http://127.0.0.1:8791/. No settings file is required for the demo.

### Native systemd

Install Python 3.12+ and build the dashboard with `npm ci` and `npm run build` on a development machine. Copy monitor.py, metrics.py and storage.py into /opt/orbit-monitor on each server. Copy the compiled dist directory into /opt/orbit-monitor/dist on the hub. Make these files readable by the service. From a checkout, install the unit and configure each host once.

```sh
sudo install -d /etc/orbit-monitor
sudo install -m 0644 deploy/orbit.service /etc/systemd/system/orbit.service
# On a peer, use deploy/peer.example instead
sudo install -m 0600 deploy/settings.example /etc/orbit-monitor/settings
sudoedit /etc/orbit-monitor/settings
sudo systemctl daemon-reload
sudo systemctl enable --now orbit
sudo journalctl -u orbit -n 30
```

Use `sudo systemctl restart orbit` after settings changes. Stop with `sudo systemctl disable --now orbit`. SQLite data stays in the systemd state directory.

### Open the dashboard

From an approved reader, open `http://<HUB_IP>:8791/` using the numeric address. Enter **orbit** and the generated password in the browser prompt. Browsers may cache these credentials. Use a private window on a shared computer and close it afterward.

## Privacy and limits

The dashboard uses HTTP Basic authentication inside Tailscale. The application does not provide TLS. Keep the listener private and do not publish it directly. The local demo runs only on loopback and skips login. Approved readers can view hostnames, service names and historical metrics. Keep real settings, databases, logs and screenshots out of Git.

Telegram is optional. When enabled, Orbit sends incident changes and the hub sends a daily summary at midnight WIB. Configure it on the peer too for independent hub outage alerts. The peer logs its own events locally, so overlapping notifications are possible. If both nodes go offline, neither can report the outage.

## Development

```sh
python -m unittest
npm run build
npx playwright install chromium
node check.mjs
npm run build:demo
node check-demo.mjs
```

The browser tests launch their own servers on loopback. Stop any other demo instance first. For pull requests, use synthetic data and include a test for changes to sampling or incident logic.

## License

[MIT](LICENSE)
