export const PRESET_IDS = ['claude-code', 'codex', 'cursor', 'grok', 'orca', 'openclaw', 'hermes', 'gemini'] as const;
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
  ];
}
