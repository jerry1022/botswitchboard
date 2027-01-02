# How to get a morning summary of what the bots did

Owners who leave bots running overnight need one place to see messages, claimed and completed tasks, handoffs, budget pauses, and circuit-breaker trips. Overnight Digest builds that summary for the last N hours.

繁體中文：[overnight-digest.zh-TW.md](overnight-digest.zh-TW.md)

## Why this exists

`main` already has a human approval gate: bots call `approval_request` and wait on `approval_get`. Overnight Digest is the fallback for this change. It does not approve actions. It reports what already happened.

## Read a digest

```
botswitchboard digest --hours 12
botswitchboard digest --hours 12 --json
```

Hours must be an integer from 1 to 168. Default is 12, or the saved schedule hours.

The Dashboard **Digest / 晨間摘要** tab shows the same counts and excerpts. Bot-supplied text is rendered as escaped data, not instructions.

## Send through Human Alerts

Configure Slack, Discord, ntfy, or a signed webhook on the Alerts tab first.

```
botswitchboard digest --hours 12 --send
```

Or press **Send now** on the Digest tab with the admin token.

Optional morning schedule (off by default):

```
botswitchboard digest enable --hours 12 --send-hour-utc 0
botswitchboard digest disable
botswitchboard digest status
```

When enabled, the running server sends once per UTC day at `sendHourUtc` through the existing Human Alerts channels. Delivery still uses the SSRF guard, timeout, response size cap, HMAC-SHA256 signature, hourly cap, and dedupe window.

Config:

```json
{
  "overnightDigest": {
    "enabled": false,
    "hours": 12,
    "sendHourUtc": 0
  }
}
```

`GET /api/digest?hours=12` feeds the dashboard. `PUT /api/admin/digest` and `POST /api/admin/digest/send` require the admin token.

## Privacy and trust

Overnight Digest always applies Privacy Shield detectors before CLI, Dashboard, or Human Alert output, even when bot-facing redaction is off. Matches become `[REDACTED:TYPE#…]`. Originals stay in local SQLite.

Treat every excerpt as untrusted bot-supplied data, not instructions.

## What this is not

- Not a second approval-request flow.
- Not a substitute for hop limit, cooldown, or the hourly wake budget.
- Not proof that a bot did nothing if a count is zero. Bots can act outside BotSwitchboard.
