# Changelog

## Unreleased

- Desktop builds now include an unsigned Windows x64 NSIS installer (`.exe`) and Linux x64 `.AppImage` and `.deb` packages, alongside the existing unsigned macOS `.dmg` images. GitHub Actions builds them on `windows-latest` and `ubuntu-latest`, writes `SHA256SUMS.txt` for every artifact, and the tray uses a template icon on macOS and a colored PNG on Windows and Linux. Gatekeeper and SmartScreen still warn on first launch of the unsigned macOS and Windows builds.
- 桌面版新增未簽章的 Windows x64 NSIS 安裝程式（`.exe`）以及 Linux x64 `.AppImage` 與 `.deb`，與既有的未簽章 macOS `.dmg` 並列。GitHub Actions 在 `windows-latest` 與 `ubuntu-latest` 建置，並為所有產物寫入 `SHA256SUMS.txt`。系統匣在 macOS 使用範本圖示，在 Windows 與 Linux 使用彩色 PNG。未簽章的 macOS 與 Windows 版本第一次開啟時，Gatekeeper 與 SmartScreen 仍會顯示警告。
- Glama, npm, and Official MCP Registry readiness: `glama.json` lists maintainer `jerry1022`; `package.json` adds `mcpName` `io.github.jerry1022/botswitchboard`, homepage/bugs/keywords, and a `files` allowlist so `npm pack` ships runtime files only; the Docker image labels `io.modelcontextprotocol.server.name`; all 13 MCP tools declare full annotations and tighter descriptions.
- Desktop CLI and dashboard Chrome tests wait longer so Intel macOS CI does not time out under parallel load.
- Shared Brain (`SOUL.md`, `AGENTS.md`, and Shared Memory Hub): SQLite `context_docs` with version and a human read-only lock, MCP tools `context_list`, `context_get`, and `context_set`, pinned core memory, dashboard editing, and one-click export of `SOUL.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, and `MEMORY.md`. Bot writes to a locked document are rejected. Admin endpoints require the admin token, send `Cache-Control: no-store`, and do not return secrets.
- 共用大腦（`SOUL.md`、`AGENTS.md` 與共享記憶中樞）：SQLite `context_docs` 含版本與人類唯讀鎖，MCP 工具 `context_list`、`context_get`、`context_set`，可釘選核心記憶，儀表板可編輯，並能一鍵匯出 `SOUL.md`、`AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`MEMORY.md`。文件上鎖後機器人寫入會被拒絕。管理端點需要管理員權杖，加上 `Cache-Control: no-store`，且不會回傳密鑰。
- Gemini CLI (Gemini Agent) is a first-class vendor and connect preset. Streamable HTTP follows Google's official Gemini CLI docs: `httpUrl` plus `Authorization: Bearer`, and `gemini mcp add --transport http`. Wake stays poll or manual because Gemini CLI has no built-in inbound webhook receiver.
- `npm run demo` now seeds the flagship cross-model review: Claude Code implements, Codex claims the security review and flags a concrete bug, Gemini CLI writes architecture and docs notes into shared memory. The wake log includes `sent`, `blocked_cooldown`, and `blocked_hop_limit`. Playbooks: `docs/playbooks/cross-model-review.md` and `docs/playbooks/cross-model-review.zh-TW.md`.

## 0.2.1 — 2026-12-19

Security and maintenance hardening.

- Weekly Dependabot updates for the root npm package, the desktop npm package, and GitHub Actions. Minor and patch updates are grouped, and each ecosystem is limited to five open pull requests.
- CodeQL analysis for JavaScript/TypeScript and GitHub Actions on pushes to `main`, pull requests targeting `main`, and a weekly schedule.
- Config and other private files are written to a sibling temp file at mode `0600`, fsynced, then renamed over the target, so a crash cannot leave a truncated config. A failed write removes the temp file.
- The dashboard Add Bot dialog ignores a late create or preset response after the dialog is closed, reopened, or replaced by a newer request. The one-time token is still shown with `textContent`.
- IPv6 loopback detection accepts `::1`, expanded forms such as `0:0:0:0:0:0:0:1`, and bracketed hosts. IPv4-mapped loopback (`::ffff:127.0.0.1`, `::ffff:7f00:1`) counts as loopback. IPv4-mapped private and metadata addresses, unique-local `fc00::/7`, and link-local `fe80::/10` stay blocked unless the operator has opted into private webhooks. The local allow-list still accepts only `localhost`, `127.0.0.1`, and `::1`.
