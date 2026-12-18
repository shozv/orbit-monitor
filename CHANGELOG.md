# Changelog

## Unreleased

### Upgrade notice

Existing hubs must set DASHBOARD_SHA256 before restarting. Use the generated password procedure in the README. PEER_IP still works for one peer. Set PEERS instead to name several peers. Keep the name Peer for the existing machine to preserve its history.

### Added

- Concurrent collection for up to 16 peers, independent health checks and dynamic dashboard charts
- Mandatory browser authentication for approved dashboard readers
- Linux Compose deployment and an isolated demo that uses synthetic data
- CI checks for the backend, frontend, browsers and Docker image

### Fixed

- Release SQLite connections in storage tests and clear active flags for removed nodes at startup
