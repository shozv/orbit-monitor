# <img src="public/orbit.svg" width="36" alt=""> Orbit Monitor

[![CI](https://github.com/shozv/orbit-monitor/actions/workflows/ci.yml/badge.svg)](https://github.com/shozv/orbit-monitor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-56e1b2)](LICENSE)

[Quick start](#run-the-local-demo) ? [Deployment](#deploy-on-a-private-tailnet) ? [Contributing](CONTRIBUTING.md) ? [Security](SECURITY.md)

Orbit Monitor is a self-hosted VPS monitoring dashboard. Track CPU, memory, disk space and network traffic, review performance trends and get alerts when services go down.

![Orbit dashboard showing two simulated Linux servers and their CPU history](docs/demo.png)

*The screenshot uses synthetic data. Interface language is Indonesian. Timestamps use WIB (UTC+7).*

## Run the local demo

Use Python 3.12+ and Node.js 24 with npm. No VPS, SSH key, or Tailscale account is needed for the demo.

```sh
git clone https://github.com/shozv/orbit-monitor.git
cd orbit-monitor
npm ci
npm run build
python demo.py
```

Open [the local dashboard](http://127.0.0.1:8791/). The demo generates a rolling hour of sample data in a temporary SQLite database. Stop it with Ctrl+C.

## What it measures

- CPU, available RAM, swap, root filesystem usage, uptime and network throughput on interfaces starting with eth, en or bond.
- System-wide systemd units chosen separately on each host. Orbit checks unit state only. It does not run application health checks.
- HTTP round-trip time between hub and peer. An unreachable node or a sample more than 80 seconds out of sync triggers an incident.
- CPU above 85% for five minutes, available memory below 15%, disk above 85% or 95%, and service failures. The dashboard shows current issues and the 100 most recent transitions.
- Samples every 30 seconds with 90-day retention. Charts and CSV downloads average longer ranges into time buckets. CSV timestamps are Unix seconds.

## Deploy on a private tailnet

The current version monitors two Linux servers over Tailscale. The **hub** stores both servers' metrics and serves the dashboard. The **peer** reports its own measurements and checks whether the hub is still collecting data.

Use two Linux systems with systemd, Python 3.12+, synchronized clocks and a working tailscale0 interface. Build the UI once on a development machine. Copy monitor.py, metrics.py and storage.py into /opt/orbit-monitor on both hosts. Copy the built dist directory to /opt/orbit-monitor/dist on the hub only. Keep the application files readable by the service user.

On each server, from a copy of the repository, install the service definition and create the configuration once.

```sh
sudo install -d /etc/orbit-monitor
sudo install -m 0644 deploy/orbit.service /etc/systemd/system/orbit.service
sudo install -m 0600 deploy/settings.example /etc/orbit-monitor/settings
sudoedit /etc/orbit-monitor/settings
```

| Setting | Value |
| --- | --- |
| ROLE | hub on one host, peer on the other |
| HUB_IP and PEER_IP | Actual Tailscale IPv4 addresses, identical on both hosts |
| READERS | Comma-separated Tailscale IPv4 addresses of trusted viewer devices, required on the hub |
| UNITS | Comma-separated system service names, such as ssh,tailscaled,nginx |
| BOT_TOKEN and CHAT_ID | Optional Telegram settings. Leave unset to keep reports local |

Replace **all** example addresses. Allow TCP 8791 between the two nodes and from approved readers to the hub in your tailnet policy. Start each service and check the journal.

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now orbit
sudo journalctl -u orbit -n 30
```

From an approved reader, open `http://<HUB_IP>:8791/` using the numeric address. After editing settings, restart the service with `sudo systemctl restart orbit`. To stop monitoring, run `sudo systemctl disable --now orbit` on each node. The database stays in the systemd state directory.

## Privacy and limits

Orbit relies on Tailscale and device allowlists. It has no application login. Keep the listener private and do not put an unauthenticated public proxy in front of it. Approved readers can view hostnames, service names and historical metrics. Keep real settings, databases, logs and screenshots out of Git.

Telegram is optional. When enabled, Orbit sends incident changes and the hub sends a daily summary at midnight WIB. Configure it on the peer too for independent hub outage alerts. The peer logs its own events locally, so overlapping notifications are possible. If both nodes go offline, neither can report the outage.

## Development

```sh
python -m unittest
npm run build
npx playwright install chromium
node check.mjs
```

The browser test launches its own demo on loopback. Stop any other demo instance first. For pull requests, use synthetic data and include a test for changes to sampling or incident logic.

## License

[MIT](LICENSE)
