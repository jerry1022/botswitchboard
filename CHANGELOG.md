# Changelog

## Unreleased

- Gemini CLI (Gemini Agent) is a first-class vendor and connect preset. Streamable HTTP follows Google's official Gemini CLI docs: `httpUrl` plus `Authorization: Bearer`, and `gemini mcp add --transport http`. Wake stays poll or manual because Gemini CLI has no built-in inbound webhook receiver.
- `npm run demo` now seeds the flagship cross-model review: Claude Code implements, Codex claims the security review and flags a concrete bug, Gemini CLI writes architecture and docs notes into shared memory. The wake log includes `sent`, `blocked_cooldown`, and `blocked_hop_limit`. Playbooks: `docs/playbooks/cross-model-review.md` and `docs/playbooks/cross-model-review.zh-TW.md`.

## 0.2.1 — 2026-12-19

Security and maintenance hardening.

- Weekly Dependabot updates for the root npm package, the desktop npm package, and GitHub Actions. Minor and patch updates are grouped, and each ecosystem is limited to five open pull requests.
- CodeQL analysis for JavaScript/TypeScript and GitHub Actions on pushes to `main`, pull requests targeting `main`, and a weekly schedule.
- Config and other private files are written to a sibling temp file at mode `0600`, fsynced, then renamed over the target, so a crash cannot leave a truncated config. A failed write removes the temp file.
- The dashboard Add Bot dialog ignores a late create or preset response after the dialog is closed, reopened, or replaced by a newer request. The one-time token is still shown with `textContent`.
- IPv6 loopback detection accepts `::1`, expanded forms such as `0:0:0:0:0:0:0:1`, and bracketed hosts. IPv4-mapped loopback (`::ffff:127.0.0.1`, `::ffff:7f00:1`) counts as loopback. IPv4-mapped private and metadata addresses, unique-local `fc00::/7`, and link-local `fe80::/10` stay blocked unless the operator has opted into private webhooks. The local allow-list still accepts only `localhost`, `127.0.0.1`, and `::1`.
