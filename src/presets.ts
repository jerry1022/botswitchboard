import { providers, providerIds, isLocal, keyName } from './providers.js';
const clients = {'copilot-cli': 'GitHub Copilot CLI', 'amp': 'Amp', 'qwen-code': 'Qwen Code', 'droid': 'Factory Droid', 'kilo': 'Kilo Code', 'trae': 'Trae', 'antigravity': 'Google Antigravity', 'kimi-cli': 'Kimi CLI', 'vibe': 'Mistral Vibe', 'langchain': 'LangChain / LangGraph', 'crew': 'CrewAI', 'agents-sdk': 'OpenAI Agents SDK', 'flowise': 'Flowise', 'dify': 'Dify'} as const;
const clientIds = Object.keys(clients) as (keyof typeof clients)[];
export const PRESET_IDS = [
  'claude-code',
  'codex',
  'gemini',
  'opencode',
  'goose',
  'openclaw',
  'hermes',
  'cursor',
  'vscode',
  'windsurf',
  'cline',
  'roo-code',
  'zed',
  'kiro',
  'continue',
  'junie',
  'claude-desktop',
  'grok',
  'orca',
  'remote-mcp',
  'webhook-bot',
  'n8n',
  'chat-relay',
  'chatgpt-oauth',
  ...clientIds, ...providerIds,
] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export const PRESET_GROUPS = ['local', 'desktop', 'cloud'] as const;
export type PresetGroup = (typeof PRESET_GROUPS)[number];

export const PRESET_GROUP_BY_ID: Record<PresetId, PresetGroup> = {
  'claude-code': 'local',
  codex: 'local',
  gemini: 'local',
  opencode: 'local',
  goose: 'local',
  openclaw: 'local',
  hermes: 'local',
  cursor: 'desktop',
  vscode: 'desktop',
  windsurf: 'desktop',
  cline: 'desktop',
  'roo-code': 'desktop',
  continue: 'desktop',
  zed: 'desktop',
  kiro: 'desktop',
  junie: 'desktop',
  'claude-desktop': 'desktop',
  grok: 'cloud',
  orca: 'cloud',
  'remote-mcp': 'cloud',
  'webhook-bot': 'cloud',
  n8n: 'cloud',
  'chat-relay': 'cloud',
  'chatgpt-oauth': 'cloud',
  'copilot-cli': 'local',
  'amp': 'local',
  'qwen-code': 'local',
  'droid': 'local',
  'kilo': 'desktop',
  'trae': 'desktop',
  'antigravity': 'desktop',
  'kimi-cli': 'local',
  'vibe': 'local',
  'langchain': 'local',
  'crew': 'local',
  'agents-sdk': 'local',
  'flowise': 'local',
  'dify': 'local',
  ...Object.fromEntries(providerIds.map(id => [id, isLocal(id) ? 'local' : 'cloud'])) as Record<typeof providerIds[number], PresetGroup>,
};

export interface ConnectPreset {
  id: PresetId;
  label: string;
  copyText: string;
  group: PresetGroup;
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

function localPort(publicUrl: string): string {
  try {
    return new URL(publicUrl).port || '3737';
  } catch {
    return '3737';
  }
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

function preset(id: PresetId, label: string, copyText: string): ConnectPreset {
  return { id, label, copyText, group: PRESET_GROUP_BY_ID[id] };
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
    preset(
      'claude-code',
      'Claude Code',
      [
        `claude mcp add --transport http botswitchboard ${shellQuote(url)} --header ${shellQuote(`Authorization: ${header}`)}`,
        '',
        claudeJson,
      ].join('\n'),
    ),
    preset(
      'codex',
      'Codex',
      [
        '# ~/.codex/config.toml',
        '[mcp_servers.botswitchboard]',
        `url = ${JSON.stringify(url)}`,
        '',
        '[mcp_servers.botswitchboard.http_headers]',
        `Authorization = ${JSON.stringify(header)}`,
      ].join('\n'),
    ),
    preset(
      'gemini',
      'Gemini CLI (Gemini Agent)',
      [
        '# ~/.gemini/settings.json',
        geminiJson,
        '',
        `gemini mcp add --transport http --scope user botswitchboard ${shellQuote(url)} --header ${shellQuote(`Authorization: ${header}`)}`,
        '',
        'Wake: Gemini CLI has no built-in inbound webhook receiver. Leave wakeMode as poll, or prompt Gemini CLI yourself on the next turn.',
        'Streamable HTTP uses the httpUrl field from the official Gemini CLI MCP docs. A url field selects SSE.',
        'gemini.google.com Custom MCP Apps (Gemini Agent tab, Customize, Connected Apps, + Custom) need a public HTTPS URL and currently have regional and account limits from Google. Gemini CLI works locally with httpUrl and an Authorization: Bearer header.',
      ].join('\n'),
    ),
    preset('opencode', 'OpenCode', opencodeCopy(url, header)),
    preset('goose', 'Goose (Block)', gooseCopy(url, header)),
    preset(
      'openclaw',
      'OpenClaw',
      [
        `openclaw mcp add botswitchboard --url ${url} --transport streamable-http`,
        '',
        openclawJson5,
        '',
        'Inbound wake: OpenClaw accepts POST /hooks/agent or POST /hooks/wake with Authorization: Bearer <OpenClaw hook token>.',
        'Set wakeUrl to that exact loopback URL and wakeAuthorization to the OpenClaw bearer token.',
        'Add the same URL to localWebhookAllowlist. Leave allowPrivateWebhooks false so private, link-local, and metadata IPs stay blocked.',
      ].join('\n'),
    ),
    preset(
      'hermes',
      'Hermes Agent',
      [
        '# ~/.hermes/config.yaml',
        hermesYaml,
        '',
        'Inbound wake: Hermes listens on port 8644 at /webhooks/<route> and checks HMAC-SHA256.',
        'BotSwitchboard sends X-Switchboard-Signature: sha256=<hex HMAC-SHA256 of the raw body> using wakeSecret.',
        `Shared wake secret: ${secret}`,
        'Set wakeUrl to http://127.0.0.1:8644/webhooks/<route> and wakeSecret to that shared secret.',
        'Add that exact URL to localWebhookAllowlist. Leave allowPrivateWebhooks false so private, link-local, and metadata IPs stay blocked.',
      ].join('\n'),
    ),
    preset('cursor', 'Cursor', ['# .cursor/mcp.json', cursorJson].join('\n')),
    preset('vscode', 'VS Code (GitHub Copilot)', vscodeCopy(url, header)),
    preset('windsurf', 'Windsurf (Cascade)', windsurfCopy(url, header)),
    preset('cline', 'Cline', clineCopy(url, header)),
    preset('roo-code', 'Roo Code', rooCodeCopy(url, header)),
    preset('zed', 'Zed', zedCopy(url, header)),
    preset('kiro', 'Kiro', kiroCopy(url, header)),
    preset('continue', 'Continue.dev', continueCopy(url, header)),
    preset('junie', 'Junie (JetBrains)', junieCopy(url, header)),
    preset('claude-desktop', 'Claude Desktop', claudeDesktopCopy(input.publicUrl, url, header)),
    preset(
      'grok',
      'Grok Bot',
      [
        `Streamable HTTP URL: ${url}`,
        `Authorization: ${header}`,
        '',
        'Wake: set wakeUrl to the Grok routine inbound webhook.',
        'Set wakeAuthorization to that routine Bearer key (with or without the Bearer prefix).',
        'If wakeSecret is set, the POST also sends X-Switchboard-Signature: sha256=<HMAC-SHA256 of the raw body>.',
      ].join('\n'),
    ),
    preset(
      'orca',
      'Orca Bots',
      [
        `Streamable HTTP URL: ${url}`,
        `Authorization: ${header}`,
        '',
        orcaJson,
        '',
        'Wake: point wakeUrl at the Orca inbound webhook and set wakeAuthorization if Orca requires a Bearer token.',
        'If wakeSecret is set, BotSwitchboard signs the raw body as X-Switchboard-Signature: sha256=<HMAC-SHA256>.',
      ].join('\n'),
    ),
    preset('remote-mcp', 'Remote MCP (Cloud Assistant)', remoteMcpCopy(input.publicUrl, token, header)),
    preset('webhook-bot', 'Universal Webhook Bot', webhookBotCopy(input.publicUrl, input.botId, token, secret)),
    preset('n8n', 'n8n (MCP Client Tool + No-Code Relay)', n8nCopy(input.publicUrl, input.botId, token, secret)),
    preset('chat-relay', 'Chat Bots Relay (Telegram / Slack / Discord / LINE)', chatRelayCopy(input.publicUrl, input.botId, token, secret)),
    preset('chatgpt-oauth', 'ChatGPT (OAuth 2.1 Remote MCP)', chatgptOauthCopy(input.publicUrl)),
    ...clientIds.map(id => preset(id, clients[id] + ' · MCP bridge', [
      'Use a trusted Streamable HTTP MCP client or adapter with Bearer header support.',
      'Check client version and transport support. These are connection parameters, not a native config file.',
      'Streamable HTTP URL: ' + url, 'Authorization: ' + header,
      'For clients supporting local stdio, adapt this example to your client. Install and verify mcp-remote first.',
      json({mcpServers:{botswitchboard:{command:'mcp-remote',
        args:[url,'--transport','http-only','--header','Authorization:${AUTH_HEADER}'],env:{AUTH_HEADER:header}}}}),
      'For hosted tools use a reachable HTTPS endpoint. Never paste credentials into a prompt.',
    ].join('\n'))),
    ...providerIds.map(id => preset(id, providers[id][0] + ' · API worker', [
      'Local CLI worker. Use a private environment. Claim a task first.',
      'BSB_PATROL_TOKEN=' + token,
      'BSB_PATROL_URL=' + url,
      isLocal(id) ? 'Start the local inference server.' : 'Set ' + keyName(id) + ' privately. Provider fees may apply.',
      'Sends title and description only. Review the result before completion.',
      'botswitchboard agent TASK_ID ' + id + ' MODEL',
    ].join('\n'))),
  ];
}

function chatgptOauthCopy(publicUrl: string): string {
  const cloud = cloudBaseUrl(publicUrl);
  const url = mcpEndpoint(cloud);
  const port = localPort(publicUrl);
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
    `  cloudflared tunnel --url http://127.0.0.1:${port}`,
    `  tailscale funnel ${port}`,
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

function vscodeCopy(url: string, header: string): string {
  return [
    '# User: ~/.copilot/mcp-config.json  (or $COPILOT_HOME/mcp-config.json)',
    '# Workspace: .mcp.json at the workspace root',
    '# Legacy .vscode/mcp.json uses a top-level "servers" object and is deprecated.',
    json({
      mcpServers: {
        botswitchboard: {
          type: 'http',
          url,
          headers: { Authorization: header },
        },
      },
    }),
    '',
    'Wake: VS Code Copilot has no built-in inbound webhook into BotSwitchboard. Leave wakeMode as poll.',
    'Do not store a literal token in a shared .mcp.json. Prefer a user-level file, or an environment reference if your Copilot build expands one.',
  ].join('\n');
}

function windsurfCopy(url: string, header: string): string {
  return [
    '# Use the file opened by Cascade → Open MCP config file.',
    '# macOS/Linux: ~/.config/devin/mcp_config.json (or $XDG_CONFIG_HOME/devin/mcp_config.json)',
    '# Windows: %AppData%/devin/mcp_config.json',
    '# Older guides mention ~/.codeium/windsurf/mcp_config.json; that path is editor MCP discovery, not the Cascade file.',
    json({
      mcpServers: {
        botswitchboard: {
          serverUrl: url,
          headers: { Authorization: header },
        },
      },
    }),
    '',
    'Remote HTTP entries use serverUrl. After saving, refresh Cascade MCP servers.',
    'Wake: leave wakeMode as poll. Cascade has no BotSwitchboard inbound webhook.',
  ].join('\n');
}

function clineCopy(url: string, header: string): string {
  return [
    '# CLI: ~/.cline/data/settings/cline_mcp_settings.json',
    '# IDE: MCP Servers → Configure → Configure MCP Servers',
    json({
      mcpServers: {
        botswitchboard: {
          type: 'streamableHttp',
          url,
          headers: { Authorization: header },
          disabled: false,
          autoApprove: [],
        },
      },
    }),
    '',
    'Set "type": "streamableHttp" explicitly. Omitting type, or using streamable-http, falls back to legacy SSE.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function rooCodeCopy(url: string, header: string): string {
  return [
    '# Global: mcp_settings.json via Edit Global MCP',
    '# Project: .roo/mcp.json',
    json({
      mcpServers: {
        botswitchboard: {
          type: 'streamable-http',
          url,
          headers: { Authorization: header },
        },
      },
    }),
    '',
    'Roo Code requires the hyphenated type "streamable-http". "streamableHttp" or a missing type will not connect.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function opencodeCopy(url: string, header: string): string {
  return [
    '# opencode.jsonc or opencode.json (V2 format under mcp.servers)',
    json({
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        servers: {
          botswitchboard: {
            type: 'remote',
            url,
            oauth: false,
            headers: { Authorization: header },
          },
        },
      },
    }),
    '',
    'Set "oauth": false so OpenCode uses the static Bearer header instead of starting an OAuth sign-in.',
    'V2 does not place server names directly under mcp.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function gooseCopy(url: string, header: string): string {
  return [
    '# macOS/Linux: ~/.config/goose/config.yaml',
    '# Windows: %APPDATA%\\Block\\goose\\config\\config.yaml',
    'extensions:',
    '  botswitchboard:',
    '    type: streamable_http',
    '    name: botswitchboard',
    `    uri: ${JSON.stringify(url)}`,
    '    headers:',
    `      Authorization: ${JSON.stringify(header)}`,
    '    enabled: true',
    '    timeout: 300',
    '',
    'Goose uses uri (not url) and type streamable_http with an underscore.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function zedCopy(url: string, header: string): string {
  return [
    '# User settings.json (zed: open settings file)',
    json({
      context_servers: {
        botswitchboard: {
          url,
          headers: { Authorization: header },
        },
      },
    }),
    '',
    'Zed stores MCP servers under context_servers, not mcpServers.',
    'An Authorization header disables Zed\'s MCP OAuth prompt for that server.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function kiroCopy(url: string, header: string): string {
  return [
    '# User: ~/.kiro/settings/mcp.json',
    '# Workspace: .kiro/settings/mcp.json',
    json({
      mcpServers: {
        botswitchboard: {
          url,
          headers: { Authorization: header },
        },
      },
    }),
    '',
    'Kiro remote entries use url and headers. Do not add a type field.',
    'Kiro accepts HTTP only for localhost; a non-loopback URL must be HTTPS.',
    'If you later switch the header to ${VAR}, approve that name in Mcp Approved Env Vars.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function continueCopy(url: string, header: string): string {
  return [
    '# ~/.continue/config.yaml  (or a block under .continue/mcpServers/)',
    'mcpServers:',
    '  - name: botswitchboard',
    '    type: streamable-http',
    `    url: ${url}`,
    '    requestOptions:',
    '      headers:',
    `        Authorization: ${JSON.stringify(header)}`,
    '',
    'Continue nests Authorization under requestOptions.headers. MCP tools appear in Agent mode only.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function junieCopy(url: string, header: string): string {
  return [
    '# Project: .junie/mcp/mcp.json',
    '# User: ~/.junie/mcp/mcp.json',
    json({
      mcpServers: {
        botswitchboard: {
          url,
          headers: { Authorization: header },
        },
      },
    }),
    '',
    'Junie HTTP entries use url and headers. Omit type. Do not use "type": "remote".',
    'This preset is for Junie, not JetBrains AI Assistant. AI Assistant has no verified official Bearer-header JSON schema here.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function claudeDesktopCopy(publicUrl: string, localUrl: string, header: string): string {
  const cloud = cloudBaseUrl(publicUrl);
  const cloudUrl = mcpEndpoint(cloud);
  return [
    '# macOS: ~/Library/Application Support/Claude/claude_desktop_config.json',
    '# Windows: %APPDATA%\\Claude\\claude_desktop_config.json',
    '# Linux: ~/.config/Claude/claude_desktop_config.json',
    json({
      mcpServers: {
        botswitchboard: {
          command: 'npx',
          args: ['-y', 'mcp-remote', localUrl, '--transport', 'http-only', '--header', 'Authorization:${AUTH_HEADER}'],
          env: {
            AUTH_HEADER: header,
          },
        },
      },
    }),
    '',
    'Local HTTP uses the mcp-remote bridge and needs Node.js. claude_desktop_config.json starts stdio servers; it has no native HTTP header field.',
    'Write --header as Authorization:${AUTH_HEADER} with no spaces around the colon. Claude Desktop on Windows splits args on spaces. Put the Bearer value in env.AUTH_HEADER.',
    `Claude Desktop cloud Connectors need a public HTTPS URL on port 443, for example ${cloudUrl}. A loopback http URL is not reachable from Anthropic's connector UI.`,
    'This is not a native zero-bridge HTTP client. Quit Claude Desktop fully after saving the file.',
    'Wake: leave wakeMode as poll.',
  ].join('\n');
}

function n8nCopy(publicUrl: string, botId: string, token: string, secret: string): string {
  const localUrl = mcpEndpoint(publicUrl);
  const cloud = cloudBaseUrl(publicUrl);
  const cloudUrl = mcpEndpoint(cloud);
  const inboundLocal = inboundWebhookEndpoint(publicUrl, botId);
  const inboundCloud = inboundWebhookEndpoint(cloud, botId);
  return [
    'n8n (MCP Client Tool + No-Code Relay) / n8n（MCP Client Tool 與無程式碼轉送）',
    '',
    'Use n8n\'s official MCP Client Tool node (version 1.2 or later) so an n8n AI Agent can call BotSwitchboard tools.',
    '請使用 n8n 官方 MCP Client Tool 節點（1.2 版或更新），讓 n8n AI Agent 呼叫 BotSwitchboard 工具。',
    'This is not a claim that n8n is a native BotSwitchboard client.',
    '這不是宣稱 n8n 已是 BotSwitchboard 的原生客戶端。',
    '',
    'MCP Client Tool / MCP Client Tool 節點：',
    '  Server Transport: HTTP Streamable',
    `  Endpoint: ${localUrl}`,
    `  Cloud n8n endpoint: ${cloudUrl}`,
    '  Authentication: Bearer Auth',
    `  Bearer Auth credential: paste the raw token only (${token}). n8n adds the "Bearer " prefix.`,
    `  Bearer Auth 憑證：只貼原始權杖（${token}）。n8n 會自行加上「Bearer 」前綴。`,
    'Older node version 1 only shows SSE Endpoint. That transport does not talk to /mcp.',
    '舊版節點 version 1 只顯示 SSE Endpoint，該傳輸無法連上 /mcp。',
    '',
    'No-code chat relay / 無程式碼聊天轉送：',
    'n8n Webhook + HTTP Request nodes can relay Telegram, Slack, Discord, and LINE into BotSwitchboard.',
    'n8n 的 Webhook 與 HTTP Request 節點可把 Telegram、Slack、Discord、LINE 轉送到 BotSwitchboard。',
    `Local inbound URL: ${inboundLocal}`,
    `Public inbound URL: ${inboundCloud}`,
    `Authorization: Bearer ${token}`,
    'HMAC is optional when the Bearer token is sent:',
    '若已送 Bearer 權杖，HMAC 可省略：',
    '  X-BotSwitchboard-Timestamp: <unix seconds>',
    '  X-BotSwitchboard-Signature: sha256=<hex HMAC-SHA256 of "${timestamp}.${rawBody}">',
    `  Shared secret (wakeSecret): ${secret}`,
    'Map each platform payload to { "type": "message", "body": "...", "channel": "telegram|slack|discord|line" }.',
    'See the Chat Bots Relay preset for the per-platform handshake that the relay must handle.',
    '各平台握手細節見「聊天機器人轉送」預設。',
    '',
    'Wake: point wakeUrl at an n8n Webhook URL you operate, or leave wakeMode as poll.',
    '喚醒：把 wakeUrl 指到你自己的 n8n Webhook，或把 wakeMode 維持 poll。',
  ].join('\n');
}

function chatRelayCopy(publicUrl: string, botId: string, token: string, secret: string): string {
  const cloud = cloudBaseUrl(publicUrl);
  const inbound = inboundWebhookEndpoint(cloud, botId);
  const mapping = json({ type: 'message', body: '...', channel: 'telegram|slack|discord|line' });
  return [
    'Chat Bots Relay (Telegram / Slack / Discord / LINE) / 聊天機器人轉送（Telegram／Slack／Discord／LINE）',
    '',
    'BotSwitchboard does not accept Telegram, Slack, Discord, or LINE webhooks directly.',
    'BotSwitchboard 不會直接接受 Telegram、Slack、Discord 或 LINE 的 webhook。',
    'Each platform uses its own signature and handshake, so a lightweight relay (n8n, a Cloudflare Worker, or a small HTTPS service you operate) must verify the platform request and POST BotSwitchboard JSON.',
    '各平台有自己的簽章與握手，因此需要輕量轉送（n8n、Cloudflare Worker，或你自己的小型 HTTPS 服務）先驗證平台請求，再 POST BotSwitchboard JSON。',
    'This is not native zero-relay webhook support.',
    '這不是原生、免轉送的 webhook 支援。',
    '',
    'Why a relay is required / 為什麼需要轉送：',
    '  Telegram: secret_token is checked as X-Telegram-Bot-Api-Secret-Token. BotSwitchboard does not read that header.',
    '  Slack: Events API sends url_verification and signs requests with X-Slack-Signature. BotSwitchboard does not complete that handshake.',
    '  Discord: interactions use Ed25519 signatures and a PING/PONG handshake. BotSwitchboard does not verify Ed25519 or answer PING.',
    '  LINE: Messaging API signs the body with x-line-signature. BotSwitchboard does not verify that header.',
    '',
    `Relay POST: ${inbound}`,
    `Authorization: Bearer ${token}`,
    'HMAC alternative / 也可改用 HMAC：',
    '  X-BotSwitchboard-Timestamp: <unix seconds>',
    '  X-BotSwitchboard-Signature: sha256=<hex HMAC-SHA256 of "${timestamp}.${rawBody}">',
    `  Shared secret (wakeSecret): ${secret}`,
    '',
    'Mapped JSON body / 對應後的 JSON：',
    mapping,
    json({ type: 'message', body: 'Need a review', channel: 'telegram' }),
    '',
    'Use channel telegram, slack, discord, or line. Put the user text in body.',
    'channel 請用 telegram、slack、discord 或 line。使用者文字放在 body。',
    'Cloud chat platforms cannot reach a loopback URL. Set publicUrl to a public HTTPS origin first.',
    '雲端聊天平台連不到 loopback 網址。請先把 publicUrl 設成公開 HTTPS 來源。',
    '',
    'Outbound wake: set wakeMode to webhook and point wakeUrl at the relay. The relay then calls the platform send-message API.',
    '對外喚醒：wakeMode 設 webhook，wakeUrl 指向轉送服務，再由轉送呼叫各平台的送訊 API。',
    'ChatGPT custom MCP connectors use the ChatGPT (OAuth 2.1 Remote MCP) preset, not a static Bearer header.',
    'ChatGPT 自訂 MCP 連接器請用「ChatGPT（OAuth 2.1 遠端 MCP）」預設，不要用靜態 Bearer 標頭。',
  ].join('\n');
}

function remoteMcpCopy(publicUrl: string, token: string, header: string): string {
  const cloud = cloudBaseUrl(publicUrl);
  const url = mcpEndpoint(cloud);
  const port = localPort(publicUrl);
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
    `  cloudflared tunnel --url http://127.0.0.1:${port}`,
    `  tailscale funnel ${port}`,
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
      switchboard: { version: '0.9.0', public_url: cloud },
    }),
    'When wakeSecret is set, outbound POSTs include X-BotSwitchboard-Signature, X-BotSwitchboard-Timestamp, and the legacy X-Switchboard-Signature.',
    '設定 wakeSecret 後，對外 POST 會帶 X-BotSwitchboard-Signature、X-BotSwitchboard-Timestamp，以及舊版 X-Switchboard-Signature。',
    'Kill switch, per-bot pause, hop limit, cooldown, and hourly budget still apply. SSRF checks still block loopback and private wake URLs unless allow-listed.',
    '緊急停止、單一機器人暫停、跳數上限、冷卻與每小時配額仍然有效。SSRF 檢查仍會擋下 loopback 與私有喚醒網址，除非列入允許清單。',
  ].join('\n');
}
