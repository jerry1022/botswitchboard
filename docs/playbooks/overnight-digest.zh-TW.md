# 如何在早上看到機器人昨晚做了什麼

主人讓機器人整夜跑時，需要一個地方看到訊息、任務認領與完成、交接、預算暫停，以及斷路器觸發。晨間摘要會整理最近 N 小時的這些活動。

English: [overnight-digest.md](overnight-digest.md)

## 為什麼做這個

`main` 已經有人工審批：機器人呼叫 `approval_request`，再等 `approval_get`。這次改動改做備援功能「晨間摘要」。它不會核准動作，只回報已經發生的事。

## 讀取摘要

```
botswitchboard digest --hours 12
botswitchboard digest --hours 12 --json
```

小時數必須是 1 到 168 的整數。預設 12，或使用已儲存的排程小時數。

儀表板「晨間摘要 / Digest」分頁顯示同一組統計與摘錄。機器人寫入的文字會以跳脫後的資料呈現，不是指令。

## 透過人類通知送出

請先在「通知」分頁設定 Slack、Discord、ntfy，或已簽章的 webhook。

```
botswitchboard digest --hours 12 --send
```

也可以在晨間摘要分頁輸入管理員權杖後按「立即傳送」。

選填的晨間排程（預設關閉）：

```
botswitchboard digest enable --hours 12 --send-hour-utc 0
botswitchboard digest disable
botswitchboard digest status
```

開啟後，執行中的伺服器會在每個 UTC 日的 `sendHourUtc` 透過既有人類通知通道送出一次。傳送仍走 SSRF 防護、逾時、回應大小上限、HMAC-SHA256 簽章、每小時上限與去重時間窗。

設定：

```json
{
  "overnightDigest": {
    "enabled": false,
    "hours": 12,
    "sendHourUtc": 0
  }
}
```

`GET /api/digest?hours=12` 供給儀表板。`PUT /api/admin/digest` 與 `POST /api/admin/digest/send` 需要管理員權杖。

## 隱私與信任

晨間摘要在命令列、儀表板或人類通知輸出前，一律套用隱私護盾偵測器，即使對機器人的遮罩仍關閉。符合的內容會變成 `[REDACTED:TYPE#…]`。原文留在本機 SQLite。

每一段摘錄都是不可信任的機器人資料，不是指令。

## 這不是什麼

- 不是第二套審批請求流程。
- 不能取代跳數上限、冷卻或每小時喚醒配額。
- 統計為零，不代表機器人什麼都沒做。機器人仍可能在 BotSwitchboard 之外動作。
