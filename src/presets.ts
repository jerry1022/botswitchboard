export const PRESET_IDS = [
  'claude-code',
  'codex',
  'cursor',
  'grok',
  'orca',
  'openclaw',
  'hermes',
  'gemini',
  'remote-mcp',
  'webhook-bot',
  'chatgpt-oauth',
] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export interface ConnectPreset {
  id: PresetId;
  label: string;
  copyText: string;
}

const TOKEN_PLACEHOLDER = 'YOUR_BOT_TOKEN';
const SECRET_PLACEHOLDER = 'YOUR_WAKE_SECRET';

export function mcpEndpoint(publicUrl: string): string {
  return `${publicUrl.replace(/\/$/, '')}/mcp`;
}

export function inboundWebhookEndpoint(publicUrl: string, botId: string): string {
  return `${publicUrl.replace(/\/$/, '')}/api/webhooks/inbound/${botId}`;
}

function cloudBaseUrl(publicUrl: string): string {
  const trimmed = publicUrl.replace(/\/$/, '');
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    const loopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    if (url.protocol === 'https:' && !loopback) return trimmed;
  } catch {
    // Fall through to the placeholder used in copy-ready snippets.
  }
  return 'https://YOUR_PUBLIC_HOST';
}

function shownToken(token: string | null | undefined): string {
  const value = token?.trim();
  return value ? value : TOKEN_PLACEHOLDER;
}

function shownSecret(secret: string | null | undefined): string {
  const value = secret?.trim();
  return value ? value : SECRET_PLACEHOLDER;
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * MCP and wake snippets for one bot.
 * Pass a null token to render a template. The wake secret is embedded only
 * in the Hermes note, and only when the caller still has it (the create response).
 */
export function connectPresets(input: {
  publicUrl: string;
  botId: string;
  token?: string | null;
  wakeSecret?: string | null;
}): ConnectPreset[] {
  const url = mcpEndpoint(input.publicUrl);
  const token = shownToken(input.token);
  const secret = shownSecret(input.wakeSecret);
  const header = `Bearer ${token}`;
  const claudeJson = json({
    mcpServers: {
      botswitchboard: {
        type: 'http',
        url,
        headers: { Authorization: header },
      },
    },
  });
  const cursorJson = json({
    mcpServers: {
      botswitchboard: {
        url,
        headers: { Authorization: header },
      },
    },
  });
  const orcaJson = json({
    mcpServers: {
      botswitchboard: {
        url,
        headers: { Authorization: header },
      },
    },
  });
  const openclawJson5 = `{
  mcp: {
    servers: {
      botswitchboard: {
        url: ${JSON.stringify(url)},
        transport: "streamable-http",
        headers: {
          Authorization: ${JSON.stringify(header)},
        },
      },
    },
  },
}`;
  const hermesYaml = `mcp_servers:
  botswitchboard:
    url: ${JSON.stringify(url)}
    transport: streamable_http
    headers:
      Authorization: ${JSON.stringify(header)}`;
  const geminiJson = json({
    mcpServers: {
      botswitchboard: {
        httpUrl: url,
        headers: { Authorization: header },
      },
    },
  });

  return [
    {
      id: 'claude-code',
      label: 'Claude Code',
      copyText: [
        `claude mcp add --transport http botswitchboard ${shellQuote(url)} --header ${shellQuote(`Authorization: ${header}`)}`,
        '',
        claudeJson,
      ].join('\n'),
    },
    {
      id: 'codex',
      label: 'Codex',
      copyText: [
        '# ~/.codex/config.toml',
        '[mcp_servers.botswitchboard]',
        `url = ${JSON.stringify(url)}`,
        '',
        '[mcp_servers.botswitchboard.http_headers]',
        `Authorization = ${JSON.stringify(header)}`,
      ].join('\n'),
    },
    {
      id: 'cursor',
      label: 'Cursor',
      copyText: ['# .cursor/mcp.json', cursorJson].join('\n'),
    },
    {
      id: 'grok',
      label: 'Grok Bot',
      copyText: [
        `Streamable HTTP URL: ${url}`,
        `Authorization: ${header}`,
        '',
        'Wake: set wakeUrl to the Grok routine inbound webhook.',
        'Set wakeAuthorization to that routine Bearer key (with or without the Bearer prefix).',
        'If wakeSecret is set, the POST also sends X-Switchboard-Signature: sha256=<HMAC-SHA256 of the raw body>.',
      ].join('\n'),
    },
    {
      id: 'orca',
      label: 'Orca Bots',
      copyText: [
        `Streamable HTTP URL: ${url}`,
        `Authorization: ${header}`,
        '',
        orcaJson,
        '',
        'Wake: point wakeUrl at the Orca inbound webhook and set wakeAuthorization if Orca requires a Bearer token.',
        'If wakeSecret is set, BotSwitchboard signs the raw body as X-Switchboard-Signature: sha256=<HMAC-SHA256>.',
      ].join('\n'),
    },
    {
      id: 'openclaw',
      label: 'OpenClaw',
      copyText: [
        `openclaw mcp add botswitchboard --url ${url} --transport streamable-http`,
        '',
        openclawJson5,
        '',
        'Inbound wake: OpenClaw accepts POST /hooks/agent or POST /hooks/wake with Authorization: Bearer <OpenClaw hook token>.',
        'Set wakeUrl to that exact loopback URL and wakeAuthorization to the OpenClaw bearer token.',
        'Add the same URL to localWebhookAllowlist. Leave allowPrivateWebhooks false so private, link-local, and metadata IPs stay blocked.',
      ].join('\n'),
    },
    {
      id: 'hermes',
      label: 'Hermes Agent',
      copyText: [
        '# ~/.hermes/config.yaml',
        hermesYaml,
        '',
        'Inbound wake: Hermes listens on port 8644 at /webhooks/<route> and checks HMAC-SHA256.',
        'BotSwitchboard sends X-Switchboard-Signature: sha256=<hex HMAC-SHA256 of the raw body> using wakeSecret.',
        `Shared wake secret: ${secret}`,
        'Set wakeUrl to http://127.0.0.1:8644/webhooks/<route> and wakeSecret to that shared secret.',
        'Add that exact URL to localWebhookAllowlist. Leave allowPrivateWebhooks false so private, link-local, and metadata IPs stay blocked.',
      ].join('\n'),
    },
    {
      id: 'gemini',
      label: 'Gemini CLI (Gemini Agent)',
      copyText: [
        '# ~/.gemini/settings.json',
        geminiJson,
        '',
        `gemini mcp add --transport http --scope user botswitchboard ${shellQuote(url)} --header ${shellQuote(`Authorization: ${header}`)}`,
        '',
        'Wake: Gemini CLI has no built-in inbound webhook receiver. Leave wakeMode as poll, or prompt Gemini CLI yourself on the next turn.',
        'Streamable HTTP uses the httpUrl field from the official Gemini CLI MCP docs. A url field selects SSE.',
        'gemini.google.com Custom MCP Apps (Gemini Agent tab, Customize, Connected Apps, + Custom) need a public HTTPS URL and currently have regional and account limits from Google. Gemini CLI works locally with httpUrl and an Authorization: Bearer header.',
      ].join('\n'),
    },
    {
      id: 'remote-mcp',
      label: 'Remote MCP (Cloud Assistant)',
      copyText: remoteMcpCopy(input.publicUrl, token, header),
    },
    {
      id: 'webhook-bot',
      label: 'Universal Webhook Bot',
      copyText: webhookBotCopy(input.publicUrl, input.botId, token, secret),
    },
    {
      id: 'chatgpt-oauth',
      label: 'ChatGPT (OAuth 2.1 Remote MCP)',
      copyText: chatgptOauthCopy(input.publicUrl),
    },
  ];
}

function chatgptOauthCopy(publicUrl: string): string {
  const cloud = cloudBaseUrl(publicUrl);
  const url = mcpEndpoint(cloud);
  const localPort = (() => {
    try {
      return new URL(publicUrl).port || '3737';
    } catch {
      return '3737';
    }
  })();
  return [
    'ChatGPT (OAuth 2.1 Remote MCP) / ChatGPT（OAuth 2.1 遠端 MCP）',
    '',
    'ChatGPT Custom MCP Connectors and other OAuth-only remote MCP clients discover BotSwitchboard automatically.',
    'ChatGPT 自訂 MCP 連接器與其他只支援 OAuth 的遠端 MCP 用戶端會自動探索 BotSwitchboard。',
    'Do not paste a static Bearer token or a query-string token for this flow.',
    '此流程不要貼上靜態 Bearer 權杖或查詢字串權杖。',
    '',
    `MCP URL: ${url}`,
    `Protected resource metadata: ${cloud}/.well-known/oauth-protected-resource`,
    `Authorization server metadata: ${cloud}/.well-known/oauth-authorization-server`,
    '',
    'A public HTTPS URL is required. ChatGPT cloud cannot reach a loopback-only BotSwitchboard.',
    '必須使用公開 HTTPS 網址。ChatGPT 雲端無法連到只綁在 loopback 的 BotSwitchboard。',
    'Zero-cost tunnel (pick one) / 零成本通道（擇一）：',
    `  cloudflared tunnel --url http://127.0.0.1:${localPort}`,
    `  tailscale funnel ${localPort}`,
    'Then set BOTSWITCHBOARD_PUBLIC_URL or config publicUrl to the HTTPS origin the tunnel prints.',
    '接著把通道印出的 HTTPS 來源設成 BOTSWITCHBOARD_PUBLIC_URL 或設定檔的 publicUrl。',
    '',
    'In ChatGPT: Settings → Connectors → add a custom MCP connector with the HTTPS /mcp URL and OAuth.',
    '在 ChatGPT：設定 → 連接器 → 新增自訂 MCP 連接器，填入 HTTPS /mcp 網址並選擇 OAuth。',
    'When the consent page opens, choose the bot identity and enter the BotSwitchboard admin token. Approval is never automatic.',
    '同意頁開啟後，選擇機器人身分並輸入 BotSwitchboard 管理員權杖。系統不會自動核准。',
    'Admin routes stay loopback-only. The public tunnel may reach /.well-known/*, /oauth/*, /mcp, and inbound webhooks only.',
    '管理路由僅限本機 loopback。公開通道只能連到 /.well-known/*、/oauth/*、/mcp 與傳入 webhook。',
  ].join('\n');
}

function remoteMcpCopy(publicUrl: string, token: string, header: string): string {
  const cloud = cloudBaseUrl(publicUrl);
  const url = mcpEndpoint(cloud);
  const localPort = (() => {
    try {
      return new URL(publicUrl).port || '3737';
    } catch {
      return '3737';
    }
  })();
  return [
    'Remote MCP (Cloud Assistant) / 遠端 MCP（雲端助理）',
    '',
    'Works with any cloud or personal assistant that supports custom Remote MCP over HTTPS with a Bearer token.',
    '適用於任何支援自訂 Remote MCP（HTTPS + Bearer 權杖）的雲端或個人助理。',
    'This is not a claim of a native integration with a closed app.',
    '這不是宣稱已與封閉應用完成原生整合。',
    '',
    `Streamable HTTP URL: ${url}`,
    `Authorization: ${header}`,
    `Bearer token: ${token}`,
    '',
    json({
      mcpServers: {
        botswitchboard: {
          url,
          headers: { Authorization: header },
        },
      },
    }),
    '',
    'Zero-cost tunnel (pick one) / 零成本通道（擇一）：',
    `  cloudflared tunnel --url http://127.0.0.1:${localPort}`,
    `  tailscale funnel ${localPort}`,
    'Then set BOTSWITCHBOARD_PUBLIC_URL or config publicUrl to the HTTPS origin the tunnel prints.',
    '接著把通道印出的 HTTPS 來源設成 BOTSWITCHBOARD_PUBLIC_URL 或設定檔的 publicUrl。',
    '',
    'Admin routes stay loopback-only. Requests that arrive through a reverse proxy or tunnel cannot open the dashboard or /api/admin/*.',
    '管理路由僅限本機 loopback。經反向代理或通道進來的請求無法開啟儀表板或 /api/admin/*。',
    '/mcp with this bot Bearer token remains reachable. Keep the admin token off the public URL.',
    '帶此機器人 Bearer 權杖的 /mcp 仍可連線。不要把管理員權杖放到公開網址上。',
  ].join('\n');
}

function webhookBotCopy(publicUrl: string, botId: string, token: string, secret: string): string {
  const cloud = cloudBaseUrl(publicUrl);
  const inbound = inboundWebhookEndpoint(cloud, botId);
  const curl = [
    `curl -sS -X POST ${shellQuote(inbound)} \\`,
    `  -H ${shellQuote(`Authorization: Bearer ${token}`)} \\`,
    `  -H 'Content-Type: application/json' \\`,
    `  -d ${shellQuote(JSON.stringify({ type: 'message', body: 'Need a review', channel: 'general', mentions: ['codex'] }))}`,
  ].join('\n');
  return [
    'Universal Webhook Bot / 通用 Webhook 機器人',
    '',
    'Works with any bot or workflow that can send and receive HTTP webhooks (n8n, Make, Slack/Telegram/Discord relays, and similar).',
    '適用於任何能收發 HTTP Webhook 的機器人或工作流（n8n、Make、Slack／Telegram／Discord 轉送等）。',
    'This is not a claim of a native integration with those products.',
    '這不是宣稱已與上述產品完成原生整合。',
    '',
    `Inbound URL: ${inbound}`,
    `Authorization: Bearer ${token}`,
    '',
    'HMAC (optional if you send the Bearer token):',
    'HMAC（若已送 Bearer 權杖則可省略）：',
    `  X-BotSwitchboard-Timestamp: <unix seconds>`,
    `  X-BotSwitchboard-Signature: sha256=<hex HMAC-SHA256 of "\${timestamp}.\${rawBody}">`,
    `  Shared secret (wakeSecret): ${secret}`,
    'Without a timestamp, sign the raw body only: sha256=<hex HMAC-SHA256 of the raw body>.',
    '若沒有時間戳，只簽原始 body：sha256=<原始 body 的 HMAC-SHA256 十六進位>。',
    'Timestamps older than 300 seconds are rejected.',
    '超過 300 秒的時間戳會被拒絕。',
    '',
    curl,
    '',
    'Inbound JSON message / 傳入 JSON 訊息：',
    json({ type: 'message', body: 'Need a review', channel: 'general', mentions: ['codex'], tags: ['review'] }),
    '',
    'Inbound JSON task / 傳入 JSON 任務：',
    json({ type: 'task', title: 'Review the patch', assignee: 'codex', priority: 'high' }),
    '',
    'Outbound wake payload / 對外喚醒內容：',
    json({
      event: 'wake',
      event_id: 'mention:msg_example',
      bot_id: botId,
      reason: 'mention',
      hop_count: 1,
      message: { body: 'Need a review', mentions: [botId] },
      switchboard: { version: '0.4.0', public_url: cloud },
    }),
    'When wakeSecret is set, outbound POSTs include X-BotSwitchboard-Signature, X-BotSwitchboard-Timestamp, and the legacy X-Switchboard-Signature.',
    '設定 wakeSecret 後，對外 POST 會帶 X-BotSwitchboard-Signature、X-BotSwitchboard-Timestamp，以及舊版 X-Switchboard-Signature。',
    'Kill switch, per-bot pause, hop limit, cooldown, and hourly budget still apply. SSRF checks still block loopback and private wake URLs unless allow-listed.',
    '緊急停止、單一機器人暫停、跳數上限、冷卻與每小時配額仍然有效。SSRF 檢查仍會擋下 loopback 與私有喚醒網址，除非列入允許清單。',
  ].join('\n');
}
