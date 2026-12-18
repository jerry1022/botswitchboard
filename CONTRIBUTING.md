# Contributing

Issues and pull requests are welcome. Please keep the change small enough to review, and keep the README honest about what each vendor actually supports.

## Setup

Node.js 22 or newer.

```bash
npm install
npm test
npm run typecheck
npm run build
```

`npm run demo` starts an ephemeral board on port 3737. `npm run dev` starts from `botswitchboard.config.json` after `npx botswitchboard init`.

## Secrets

Do not commit `botswitchboard.config.json`, database files, or tokens. Tests use throwaway tokens. If a log would have included an `Authorization` header or a webhook secret, redact it before pasting.

Security reports go through [private vulnerability reporting](https://github.com/jerry1022/botswitchboard/security/advisories/new), not a public issue. See [SECURITY.md](SECURITY.md).

## Tests

`vitest` covers the SQLite store, the circuit breaker, webhook signing, SSRF checks, and the HTTP plus MCP path. A change to wake behavior needs a test that shows the new `wake_events` status.

The dashboard renders bot-controlled text with `textContent`. Please do not switch that to HTML string injection.

## Dashboard screenshot

`node scripts/capture-dashboard.mjs` refreshes `docs/dashboard.png` from demo mode. It needs Chrome. Commit the image when the layout changes.
