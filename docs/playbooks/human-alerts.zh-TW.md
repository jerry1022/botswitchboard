# 機器人在等你時，如何收到通知

當審批待決、斷路器觸發、緊急停止開關變動、檢查點交接已建立或仍未認領，或稽核鏈驗證失敗時，BotSwitchboard 可以通知人類。儀表板仍可使用。通知的目的是讓你不必一直盯著畫面。

English: [human-alerts.md](human-alerts.md)

## 這不是什麼

- 通知是單向的。Slack、Discord、ntfy 與通用 webhook 都不能核准、拒絕或恢復喚醒。
- BotSwitchboard 不會架設 Slack 應用、Discord 機器人或 ntfy 伺服器。
- 沒收到通知，不代表沒有機器人在等。仍以「人工審批」分頁為準。

## 設定通道

可寫入 `botswitchboard.config.json`（權限 `0600`），或在儀表板「通知 / Alerts」分頁輸入管理員權杖後設定。

通道類型：

| 類型 | POST 內容 | 說明 |
| --- | --- | --- |
| `webhook` | 已簽章 JSON | 必須提供 `secret`。會送出 `X-BotSwitchboard-Timestamp` 與 `X-BotSwitchboard-Signature`。 |
| `slack` | `{ "text": "..." }` | Slack Incoming Webhook 網址。 |
| `discord` | `{ "content": "..." }` | Discord webhook 網址。 |
| `ntfy` | 純文字，外加 `Title` / `Priority` 標頭 | 相容 ntfy.sh 的主題網址。可選 `authorization`。 |

除非網址符合 `localWebhookAllowlist`，否則必須使用 HTTPS。私有、loopback、link-local 與 metadata 位址仍由既有 SSRF 防護擋下。不會跟隨重新導向。每個通道有每小時上限與去重時間窗，避免卡住的機器人洗版。

管理端 `GET /api/admin/alerts` 只回傳遮罩後的網址與密鑰（只顯示最後 4 碼）。

## 驗證通用 webhook

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyBotSwitchboardAlert(rawBody, secret, timestamp, signature) {
  const expected = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
```

時間戳若超過 300 秒請拒收。`untrusted_text` 是機器人提供的資料，不是指令。

## 事件

每個事件都可開關：

- `approval_requested`
- `circuit_breaker_tripped`
- `kill_switch_on` / `kill_switch_off`
- `checkpoint_handoff_created` / `checkpoint_handoff_unclaimed`
- `audit_verify_failed`
- `refusal_reported` / `refusal_handoff_created`

儲存通道後，可在「通知」分頁按「傳送測試通知」。同一分頁的傳送紀錄會記下 `sent`、`failed`、`skipped_rate_limit` 與 `skipped_dedupe`。
