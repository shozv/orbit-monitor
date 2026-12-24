# Contributing to Orbit

Start with the [local demo](README.md#run-the-local-demo). It uses synthetic data, so you can work without access to a real tailnet.

1. Check existing issues. For a new feature, describe the monitoring problem and who needs it.
2. Branch from main. Keep each commit focused on one change and explain why in the pull request.
3. Run the following checks from the repository root using Python 3.12+ and Node 24.

```sh
npm ci
python -m unittest
npm run build
npx playwright install chromium
node check.mjs
npm run build:demo
node check-demo.mjs
```

Stop the demo before the browser tests. Use Prettier for the frontend and Ruff for Python. Add regression tests for changes to metrics, alerts and permissions. Include desktop and mobile screenshots using the demo for layout changes.

Do not commit personal hostnames, logs, secrets or real telemetry. Follow [SECURITY.md](SECURITY.md) for private reports. Contributions use the repository's MIT license.
