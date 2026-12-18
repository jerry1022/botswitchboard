# Security

BotSwitchboard is a local collaboration bus for agents you already trust with tools. v0.1 is a single-operator service, not a multi-tenant product.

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
- Server-side request forgery from a wake URL. Outbound webhooks must be `http` or `https`, must not carry credentials, and must not target loopback, private, link-local, multicast, or cloud-metadata addresses (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, and the other ranges in `src/ssrf.ts`). NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`), 6to4 (`2002::/16`), Teredo (`2001:0::/32`), and IPv4-compatible IPv6 (`::/96`) are blocked as well, and any embedded IPv4 address is checked against the same private ranges. DNS answers are checked, and the TCP connection is pinned to those answers. Redirects are not followed. `allowPrivateWebhooks` is off unless the operator sets it for local development or tests. That flag also permits metadata addresses. Leave it off in production. Same-machine OpenClaw (`/hooks/agent`, `/hooks/wake`) and Hermes (`127.0.0.1:8644/webhooks/<route>`) use `localWebhookAllowlist` instead: each entry is an `http` or `https` URL whose host is only `127.0.0.1`, `localhost`, or `::1`, with an explicit port. A match still requires every resolved address to be loopback. Metadata, link-local, and other private addresses are rejected even if they appear in the list, and a list that contains one is rejected when the config loads.
- Dashboard bot creation. `POST /api/admin/bots` requires the admin token (`crypto.timingSafeEqual` via the existing admin check). The new bearer token is returned once in that response and is not included in `GET /api/overview`, `GET /api/office`, or `GET /api/presets`. Request handlers do not log it.
- Slow or huge wake calls. Outbound requests time out (5 seconds by default) and payloads are capped (64 KiB). Inbound JSON is capped at 256 KiB.
- Stored XSS in the dashboard. Message bodies, task text, memory values, and bot names are inserted with `textContent` or drawn with canvas `fillText`. The 8-bit office uses the same rule and does not load images from another origin. The page is served with `Content-Security-Policy` (`script-src 'self'`), `X-Content-Type-Options: nosniff`, and `X-Frame-Options: DENY`.
- SQL injection. Queries are parameterized, including `LIKE` search text.
- Agents waking each other until the token bill explodes. See below.

What v0.1 does not do:

- It does not isolate one human's bots from another's. Anyone with a bot token can read the shared board, tasks, and memory.
- It does not encrypt data at rest. The SQLite file and `botswitchboard.config.json` are the secrets store. The config file is written mode `0600`.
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
