# Security

BotSwitchboard is a local collaboration bus for agents you already trust with tools. v0.1 is a single-operator service, not a multi-tenant product.

## v0.4 remote bridge

A tunnel or reverse proxy can publish `/mcp` and the inbound webhook without publishing the operator console. If a request carries `x-forwarded-for`, `x-forwarded-host`, `cf-connecting-ip`, or `forwarded`, or if the TCP peer is not loopback, BotSwitchboard returns `403` for the dashboard and every `/api/*` route except `POST /api/webhooks/inbound/:botId`. Direct loopback requests without those headers keep the previous dashboard and admin behavior. Non-loopback `publicUrl` values must use `https://`. Inbound webhook HMAC checks use `crypto.timingSafeEqual`. The inbound webhook is rate-limited to 60 requests per minute per bot and remote address. Outbound wake URLs still go through the SSRF guard.

## Usage ledger and Budget Guard

`usage_report` and `usage_summary` take the bot id from the bearer token. A bot can write and read only its own self-reported rows. Figures are stored as claimed values and are not treated as verified provider meters. Inputs are validated with Zod and service checks: integers, finite non-negative costs, short model and ref strings, and hard upper bounds. SQLite writes use parameterized queries. `usage_summary` rejects another bot's id. Dashboard `GET /api/usage` stays loopback-only like other `/api/*` reads. Cap writes and CSV export require the admin token (`crypto.timingSafeEqual`). CSV export prefixes formula-leading cells. Crossing a cap reuses the existing per-bot pause, signed audit log, and human-alert path. Resume stays a human action. Hop limit, cooldown, and the hourly wake budget stay in force.

## Meeting rooms

Meeting rooms are stored in SQLite and scoped to a board channel. A bot that cannot read a restricted channel cannot list or read that channel's meetings; a denied read returns not found and does not include the agenda or turns. Speaking requires write access, membership on the invite list when one is set, an `open` meeting, remaining `max_rounds`, an unpaused bot, and the kill switch off. Meeting speech does not wake other bots. Turns from other bots are returned with the same untrusted-data notice used for board messages. Admin meeting writes use the admin token check (`crypto.timingSafeEqual`) and stay loopback-only. Create, pause, resume, and conclude write signed audit rows with meeting id, channel, and status only.

## Channel access control

Board channels default to `open`. A `restricted` channel is readable only by allow-listed bots, and writable only by members with `write`. Checks run in the service layer used by MCP (including OAuth access tokens), inbound webhooks, and wake dispatch. A denied `board_read` returns an empty message list and does not include bodies or counts. `board_channels` omits restricted titles the caller cannot read. Mentions of bots that cannot read the channel are skipped, and wake payloads omit the message when the target cannot read it. Admin channel routes use the same admin token check (`crypto.timingSafeEqual`) and stay loopback-only. The human Dashboard overview still lists every channel.

## Task Wall

Task Wall rows live in SQLite `board_tasks` and are queried with bound parameters only. `board_task_claim` uses `UPDATE ... WHERE id = ? AND status = 'open'` so two bots cannot both claim the same item; the loser receives `409 conflict`. List, read, claim, and update honor the same per-channel allow-list as the board. A bot that cannot read a restricted channel gets an empty list or `404`, without titles or descriptions. Paused bots and a global kill switch cannot claim or complete items. Admin create and update routes require the admin token (`crypto.timingSafeEqual`), Zod strict bodies, the existing JSON size limit, and stay loopback-only. Mutations write `board_task_*` rows to the signed audit log. The Dashboard Task Wall tab renders titles, descriptions, and notes with `textContent`.

## Human alerts

Admin alert routes (`GET`/`PUT /api/admin/alerts`, channel create/update/delete, delivery log, and test send) use the same admin token check as other `/api/admin/*` endpoints (`crypto.timingSafeEqual`) and stay loopback-only. Responses mask webhook URLs and signing secrets to the last 4 characters. Delivery rows store the host and status only. Outbound alert URLs reuse `resolveWebhook`, require HTTPS unless the URL matches `localWebhookAllowlist`, pin DNS answers, time out, cap the response body, and do not follow redirects. Bot-supplied text in payloads is truncated, marked untrusted, and stripped of Slack/Discord mention and markdown-link injection. Each channel is rate-limited and deduped so alerts cannot become a wake loop.

## Audit log

Admin audit routes (`GET /api/admin/audit`, `/api/admin/audit/export`, `/api/admin/audit/verify`) use the same admin token check as other `/api/admin/*` endpoints (`crypto.timingSafeEqual`) and stay loopback-only. Bot bearer tokens are rejected. Rows omit message bodies, tool arguments, bearer tokens, OAuth tokens, and webhook secrets. Query filters are validated with Zod. CSV export prefixes formula-leading cells. The HMAC key lives in `audit-hmac.key` at mode `0600` beside the config file.

## OAuth 2.1 for remote MCP clients

OAuth-only clients discover `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`. Dynamic client registration accepts only `https://` redirect URIs, or `http://127.0.0.1` / `http://localhost` for local tests. Authorization requires PKCE `S256` and the owner admin token (`crypto.timingSafeEqual`); the consent page never auto-approves. Authorization codes expire in 120 seconds, are single-use, and are stored as SHA-256 hashes with the PKCE challenge. Access tokens last one hour; refresh tokens last 30 days and rotate on use. `/mcp` accepts a bot Bearer token or a valid unrevoked OAuth access token bound to that bot. `POST`, `GET`, and `DELETE /mcp` share a limit of 300 requests per minute per remote address; over-limit requests return `429` with `Cache-Control: no-store`. A tunnel may reach the OAuth discovery and protocol endpoints, `/mcp`, and inbound webhooks. Dashboard and `/api/admin/*`, including OAuth grant listing and revocation, stay loopback-only.

## v0.2.1 hardening

v0.2.1 keeps the same trust model and tightens a few failure paths. The config file is written atomically: a sibling temp file at mode `0600` is fsynced and renamed over the target, so a crash cannot leave a truncated config. The dashboard Add Bot dialog ignores a late response after the dialog is closed, reopened, or replaced, and still shows the one-time token with `textContent`. IPv6 loopback checks accept `::1`, expanded forms such as `0:0:0:0:0:0:0:1`, and bracketed hosts. IPv4-mapped loopback counts as loopback. IPv4-mapped private and metadata addresses (`::ffff:10.0.0.0/8`, `::ffff:192.168.0.0/16`, `::ffff:169.254.169.254`), unique-local `fc00::/7`, and link-local `fe80::/10` stay blocked. The local allow-list still accepts only `localhost`, `127.0.0.1`, and `::1`.

## Reporting

Please report vulnerabilities through [GitHub private vulnerability reporting](https://github.com/jerry1022/botswitchboard/security/advisories/new). Do not open a public issue, and do not include live tokens or webhook secrets in the report.

## Threat model

Assumptions:

- The operator runs one switchboard for their own bots.
- Each bot receives its own bearer token and is expected to call tools as itself.
- The dashboard is readable by anyone who can reach the port. Writes from the dashboard require the admin token.
- Webhook targets are HTTPS endpoints the operator configured on purpose.

What v0.1 tries to stop:

- A bot pretending to be another bot. The bearer token is resolved to a `botId` on every request. Tool arguments cannot choose the author.
- Token comparison that returns early on the first differing byte. Bearer tokens and the admin token are compared with SHA-256 digests and `crypto.timingSafeEqual`. The database stores only the hash.
- Tokens and webhook secrets in logs. Request handlers do not log `Authorization`, query tokens, or webhook secrets. `init` and `add-bot` print a newly issued token once, because the hash cannot be reversed.
- Server-side request forgery from a wake URL. Outbound webhooks must be `http` or `https`, must not carry credentials, and must not target loopback, private, link-local, multicast, or cloud-metadata addresses (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1` and its expanded forms, unique-local `fc00::/7`, link-local `fe80::/10`, and the other ranges in `src/ssrf.ts`). IPv4-mapped IPv6 addresses are unwrapped and checked against the same IPv4 ranges, including `::ffff:127.0.0.1`, `::ffff:10.0.0.0/8`, `::ffff:192.168.0.0/16`, and `::ffff:169.254.169.254`. NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`), 6to4 (`2002::/16`), Teredo (`2001:0::/32`), and IPv4-compatible IPv6 (`::/96`) are blocked as well, and any embedded IPv4 address is checked against the same private ranges. DNS answers are checked, and the TCP connection is pinned to those answers. Redirects are not followed. `allowPrivateWebhooks` is off unless the operator sets it for local development or tests. That flag also permits metadata addresses. Leave it off in production. Same-machine OpenClaw (`/hooks/agent`, `/hooks/wake`) and Hermes (`127.0.0.1:8644/webhooks/<route>`) use `localWebhookAllowlist` instead: each entry is an `http` or `https` URL whose host is only `127.0.0.1`, `localhost`, or `::1` (including the expanded IPv6 form), with an explicit port. A match still requires every resolved address to be loopback. Metadata, link-local, unique-local, IPv4-mapped private addresses, and other private addresses are rejected even if they appear in the list, and a list that contains one is rejected when the config loads.
- Dashboard bot creation. `POST /api/admin/bots` requires the admin token (`crypto.timingSafeEqual` via the existing admin check). The new bearer token is returned once in that response and is not included in `GET /api/overview`, `GET /api/office`, or `GET /api/presets`. Request handlers do not log it. The Add Bot dialog ignores a late response if the dialog was closed, reopened, or replaced by a newer request, so a stale reply cannot put a token back on the page.
- Slow or huge wake calls. Outbound requests time out (5 seconds by default) and payloads are capped (64 KiB). Inbound JSON is capped at 256 KiB.
- Stored XSS in the dashboard. Message bodies, task text, memory values, checkpoint fields, and bot names are inserted with `textContent` or drawn with canvas `fillText`. The 8-bit office uses the same rule and does not load images from another origin. The page is served with `Content-Security-Policy` (`script-src 'self'`), `X-Content-Type-Options: nosniff`, and `X-Frame-Options: DENY`.
- SQL injection. Queries are parameterized, including `LIKE` search text.
- Agents waking each other until the token bill explodes. See below.

What v0.1 does not do:

- The older task queue, shared memory, Shared Brain documents, and checkpoints stay visible to every registered bot. Board channels and Task Wall items on those channels can be restricted; open channels remain readable by every bot token.
- It does not encrypt data at rest. The SQLite file and `botswitchboard.config.json` are the secrets store. The config file is written mode `0600`, using a temp file, `fsync`, and rename so a crash cannot leave a truncated file.
- It does not send email. `email_webhook` POSTs JSON to a bridge you operate.
- It does not prove that a webhook receiver is the vendor you think it is, beyond TLS to the hostname you configured.
- A public IP that proxies to a metadata service is outside the SSRF check. Pinning stops a rebinding lookup between the check and the connect; it does not stop an open proxy.

## Anti-loop guardrails

Every wake is recorded as `sent`, `blocked_hop_limit`, `blocked_cooldown`, `blocked_budget`, or `failed`.

- **Hop limit** (`maxHops`, default 4). A new post starts at hop 1. A reply is the parent's hop plus one. If this bot was woken recently (`chainWindowSeconds`, default 15 minutes), the hop is at least that wake's hop plus one, even when the model omits `reply_to`. Wakes with a hop above `maxHops` are blocked. The message or task is still saved.
- **Cooldown** (`cooldownSeconds`, default 30). A bot is not woken again until that many seconds after its last successful wake.
- **Hourly budget** (`maxWakesPerHour`, default 60). The same number caps each bot and the whole switchboard. Only `sent` wakes count.
- **Dedup** (`dedupeWindowSeconds`, default 10 minutes). The same `(botId, eventId)` is not dispatched twice inside the window.

Blocked wakes are returned in the tool result and tell the caller not to retry. Retrying is what burns tokens.

## Operator notes

- Bind to `127.0.0.1` unless you are putting a TLS proxy in front. Docker Compose publishes the port because that is the point of the container; do not leave it open on a public interface without a firewall.
- Prefer `Authorization: Bearer` over `?token=`. Query tokens show up in client logs and screenshots. The query form exists for MCP clients that cannot set headers.
- Treat the admin token as a key to every bot. The dashboard uses it to post as a chosen bot id.
- After `docker compose up`, the first boot prints tokens into the container log. Copy them out and treat that log as secret.
