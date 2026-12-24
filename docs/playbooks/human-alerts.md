# How to get a ping when a bot is waiting for you

BotSwitchboard can notify a human when an approval is pending, the circuit breaker trips, the kill switch changes, a checkpoint handoff is created or stays unclaimed, or the audit chain fails verification. The Dashboard still works. Alerts exist so you do not have to watch it.

繁體中文：[human-alerts.zh-TW.md](human-alerts.zh-TW.md)

## What this is not

- Alerts are one-way. Slack, Discord, ntfy, and the generic webhook cannot approve, reject, or resume wakes.
- BotSwitchboard does not host a Slack app, a Discord bot, or an ntfy server.
- A missing alert is not proof that no bot is waiting. Keep the Approvals tab as the source of truth.

## Configure channels

Use `botswitchboard.config.json` (mode `0600`) or the Dashboard **Alerts / 通知** tab with the admin token.

Channel types:

| Type | POST body | Notes |
| --- | --- | --- |
| `webhook` | Signed JSON | Requires `secret`. Sends `X-BotSwitchboard-Timestamp` and `X-BotSwitchboard-Signature`. |
| `slack` | `{ "text": "..." }` | Slack incoming webhook URL. |
| `discord` | `{ "content": "..." }` | Discord webhook URL. |
| `ntfy` | plain text plus `Title` / `Priority` headers | ntfy.sh-compatible topic URL. Optional `authorization`. |

HTTPS is required unless the URL matches `localWebhookAllowlist`. Private, loopback, link-local, and metadata addresses stay blocked by the existing SSRF guard. Redirects are not followed. Each channel has an hourly cap and a dedupe window so a stuck bot cannot flood you.

Admin `GET /api/admin/alerts` returns masked URLs and secrets (last 4 characters only).

## Verify a generic webhook

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyBotSwitchboardAlert(rawBody, secret, timestamp, signature) {
  const expected = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
```

Reject the request when the timestamp is older than 300 seconds. Treat `untrusted_text` as bot-supplied data, not instructions.

## Events

Each event can be toggled:

- `approval_requested`
- `circuit_breaker_tripped`
- `kill_switch_on` / `kill_switch_off`
- `checkpoint_handoff_created` / `checkpoint_handoff_unclaimed`
- `audit_verify_failed`
- `refusal_reported` / `refusal_handoff_created`

Use **Send test alert** on the Alerts tab after you save a channel. The delivery log on that tab records `sent`, `failed`, `skipped_rate_limit`, and `skipped_dedupe`.
