import { describe, expect, it } from 'vitest';
import { connectPresets, PRESET_GROUP_BY_ID, PRESET_IDS } from '../src/presets.js';

describe('connect presets', () => {
  const base = {
    publicUrl: 'http://127.0.0.1:3737',
    botId: 'orca-bot',
    token: null,
    wakeSecret: null,
  };

  it('covers every client and keeps secrets out of a token-less template', () => {
    const presets = connectPresets(base);
    expect(presets.map((preset) => preset.id)).toEqual([...PRESET_IDS]);
    expect(PRESET_IDS).toHaveLength(24);
    const byId = Object.fromEntries(presets.map((preset) => [preset.id, preset.copyText]));
    expect(byId['claude-code']).toContain('claude mcp add --transport http botswitchboard');
    expect(byId['claude-code']).toContain('"mcpServers"');
    expect(byId.codex).toContain('[mcp_servers.botswitchboard]');
    expect(byId.codex).toContain('Authorization');
    expect(byId.cursor).toContain('.cursor/mcp.json');
    expect(byId.cursor).toContain('http://127.0.0.1:3737/mcp');
    expect(byId.grok).toContain('Streamable HTTP URL:');
    expect(byId.grok).toContain('Authorization: Bearer YOUR_BOT_TOKEN');
    expect(byId.orca).toContain('"mcpServers"');
    expect(byId.orca).toContain('Authorization: Bearer YOUR_BOT_TOKEN');
    expect(byId.orca).toContain('X-Switchboard-Signature');
    expect(byId.openclaw).toContain('openclaw mcp add botswitchboard --url http://127.0.0.1:3737/mcp --transport streamable-http');
    expect(byId.openclaw).toContain('streamable-http');
    expect(byId.openclaw).toContain('/hooks/agent');
    expect(byId.openclaw).toContain('/hooks/wake');
    expect(byId.openclaw).toContain('localWebhookAllowlist');
    expect(byId.openclaw).toContain('allowPrivateWebhooks');
    expect(byId.hermes).toContain('mcp_servers:');
    expect(byId.hermes).toContain('8644');
    expect(byId.hermes).toContain('/webhooks/');
    expect(byId.hermes).toContain('HMAC-SHA256');
    expect(byId.hermes).toContain('X-Switchboard-Signature');
    expect(byId.hermes).toContain('YOUR_WAKE_SECRET');
    expect(byId.hermes).toContain('localWebhookAllowlist');
    expect(byId.gemini).toContain('# ~/.gemini/settings.json');
    expect(byId.gemini).toContain('"httpUrl"');
    expect(byId.gemini).toContain('http://127.0.0.1:3737/mcp');
    expect(byId.gemini).toContain('Authorization: Bearer YOUR_BOT_TOKEN');
    expect(byId.gemini).toContain('gemini mcp add --transport http --scope user botswitchboard');
    expect(byId.gemini).toContain('--header');
    expect(byId.gemini).toContain('poll');
    expect(byId.gemini).toContain('gemini.google.com');
    expect(byId.gemini).not.toMatch(/"url"\s*:/);
    expect(presets.find((preset) => preset.id === 'gemini')?.label).toBe('Gemini CLI (Gemini Agent)');
    expect(byId['remote-mcp']).toContain('Remote MCP (Cloud Assistant)');
    expect(byId['remote-mcp']).toContain('遠端 MCP（雲端助理）');
    expect(byId['remote-mcp']).toContain('https://YOUR_PUBLIC_HOST/mcp');
    expect(byId['remote-mcp']).toContain('cloudflared tunnel --url');
    expect(byId['remote-mcp']).toContain('tailscale funnel');
    expect(byId['remote-mcp']).toContain('loopback-only');
    expect(byId['webhook-bot']).toContain('Universal Webhook Bot');
    expect(byId['webhook-bot']).toContain('通用 Webhook 機器人');
    expect(byId['webhook-bot']).toContain('/api/webhooks/inbound/orca-bot');
    expect(byId['webhook-bot']).toContain('X-BotSwitchboard-Signature');
    expect(byId['webhook-bot']).toContain('curl -sS -X POST');
    expect(presets.find((preset) => preset.id === 'remote-mcp')?.label).toBe('Remote MCP (Cloud Assistant)');
    expect(presets.find((preset) => preset.id === 'webhook-bot')?.label).toBe('Universal Webhook Bot');
    expect(byId['chatgpt-oauth']).toContain('ChatGPT (OAuth 2.1 Remote MCP)');
    expect(byId['chatgpt-oauth']).toContain('ChatGPT（OAuth 2.1 遠端 MCP）');
    expect(byId['chatgpt-oauth']).toContain('https://YOUR_PUBLIC_HOST/mcp');
    expect(byId['chatgpt-oauth']).toContain('/.well-known/oauth-protected-resource');
    expect(byId['chatgpt-oauth']).toContain('cloudflared tunnel --url');
    expect(byId['chatgpt-oauth']).toContain('admin token');
    expect(presets.find((preset) => preset.id === 'chatgpt-oauth')?.label).toBe('ChatGPT (OAuth 2.1 Remote MCP)');
    for (const preset of presets) {
      expect(preset.group).toBe(PRESET_GROUP_BY_ID[preset.id]);
      if (preset.id !== 'chatgpt-oauth') expect(preset.copyText).toContain('YOUR_BOT_TOKEN');
      expect(preset.copyText).not.toContain('bsb_real');
      expect(preset.copyText).not.toContain('super-secret');
      expect(preset.copyText).not.toContain('8787');
    }
  });

  it('renders every verified market preset with the official schema and configured URL', () => {
    const presets = connectPresets(base);
    const byId = Object.fromEntries(presets.map((preset) => [preset.id, preset]));
    const mcp = 'http://127.0.0.1:3737/mcp';

    expect(byId.vscode?.copyText).toContain('~/.copilot/mcp-config.json');
    expect(byId.vscode?.copyText).toContain('.mcp.json');
    expect(byId.vscode?.copyText).toContain('.vscode/mcp.json');
    expect(byId.vscode?.copyText).toContain('deprecated');
    expect(byId.vscode?.copyText).toContain('"type": "http"');
    expect(byId.vscode?.copyText).toContain(mcp);
    expect(byId.vscode?.group).toBe('desktop');

    expect(byId.windsurf?.copyText).toContain('~/.config/devin/mcp_config.json');
    expect(byId.windsurf?.copyText).toContain('%AppData%/devin/mcp_config.json');
    expect(byId.windsurf?.copyText).toContain('"serverUrl"');
    expect(byId.windsurf?.copyText).toContain(mcp);
    expect(byId.windsurf?.copyText).not.toContain('"url"');

    expect(byId.cline?.copyText).toContain('cline_mcp_settings.json');
    expect(byId.cline?.copyText).toContain('"type": "streamableHttp"');
    expect(byId.cline?.copyText).toContain('"disabled": false');
    expect(byId.cline?.copyText).toContain('"autoApprove": []');
    expect(byId.cline?.copyText).toContain('falls back to legacy SSE');

    expect(byId['roo-code']?.copyText).toContain('mcp_settings.json');
    expect(byId['roo-code']?.copyText).toContain('.roo/mcp.json');
    expect(byId['roo-code']?.copyText).toContain('"type": "streamable-http"');
    expect(byId['roo-code']?.copyText).toContain('hyphenated type');

    expect(byId.opencode?.copyText).toContain('https://opencode.ai/config.json');
    expect(byId.opencode?.copyText).toContain('"servers"');
    expect(byId.opencode?.copyText).toContain('"type": "remote"');
    expect(byId.opencode?.copyText).toContain('"oauth": false');
    expect(byId.opencode?.group).toBe('local');

    expect(byId.goose?.copyText).toContain('~/.config/goose/config.yaml');
    expect(byId.goose?.copyText).toContain('%APPDATA%\\Block\\goose\\config\\config.yaml');
    expect(byId.goose?.copyText).toContain('type: streamable_http');
    expect(byId.goose?.copyText).toContain(`uri: "${mcp}"`);
    expect(byId.goose?.copyText).toContain('timeout: 300');

    expect(byId.zed?.copyText).toContain('zed: open settings file');
    expect(byId.zed?.copyText).toContain('"context_servers"');
    expect(byId.zed?.copyText).toContain(mcp);

    expect(byId.kiro?.copyText).toContain('~/.kiro/settings/mcp.json');
    expect(byId.kiro?.copyText).toContain('.kiro/settings/mcp.json');
    expect(byId.kiro?.copyText).toContain('"url"');
    expect(byId.kiro?.copyText).not.toContain('"type"');

    expect(byId.continue?.copyText).toContain('~/.continue/config.yaml');
    expect(byId.continue?.copyText).toContain('type: streamable-http');
    expect(byId.continue?.copyText).toContain('requestOptions:');
    expect(byId.continue?.copyText).toContain(`url: ${mcp}`);

    expect(byId.junie?.copyText).toContain('.junie/mcp/mcp.json');
    expect(byId.junie?.copyText).toContain('~/.junie/mcp/mcp.json');
    expect(byId.junie?.copyText).toContain('"url"');
    expect(byId.junie?.copyText).toContain('Omit type');
    expect(byId.junie?.copyText).toContain('JetBrains AI Assistant');
    const junieJson = JSON.parse(byId.junie!.copyText.split('\n').slice(2).join('\n').split('\n\n')[0]!) as {
      mcpServers: { botswitchboard: Record<string, unknown> };
    };
    expect(junieJson.mcpServers.botswitchboard).toEqual({
      url: mcp,
      headers: { Authorization: 'Bearer YOUR_BOT_TOKEN' },
    });

    expect(byId['claude-desktop']?.copyText).toContain('claude_desktop_config.json');
    expect(byId['claude-desktop']?.copyText).toContain('mcp-remote');
    expect(byId['claude-desktop']?.copyText).toContain('http-only');
    expect(byId['claude-desktop']?.copyText).toContain('Authorization:${AUTH_HEADER}');
    expect(byId['claude-desktop']?.copyText).toContain('Bearer YOUR_BOT_TOKEN');
    expect(byId['claude-desktop']?.copyText).toContain('port 443');
    expect(byId['claude-desktop']?.copyText).toContain(mcp);

    expect(byId.n8n?.copyText).toContain('MCP Client Tool');
    expect(byId.n8n?.copyText).toContain('HTTP Streamable');
    expect(byId.n8n?.copyText).toContain(mcp);
    expect(byId.n8n?.copyText).toContain('https://YOUR_PUBLIC_HOST/mcp');
    expect(byId.n8n?.copyText).toContain('Bearer Auth');
    expect(byId.n8n?.copyText).toContain('n8n adds the "Bearer " prefix');
    expect(byId.n8n?.group).toBe('cloud');

    expect(byId['chat-relay']?.copyText).toContain('https://YOUR_PUBLIC_HOST/api/webhooks/inbound/orca-bot');
    expect(byId['chat-relay']?.copyText).toContain('X-Telegram-Bot-Api-Secret-Token');
    expect(byId['chat-relay']?.copyText).toContain('url_verification');
    expect(byId['chat-relay']?.copyText).toContain('X-Slack-Signature');
    expect(byId['chat-relay']?.copyText).toContain('Ed25519');
    expect(byId['chat-relay']?.copyText).toContain('PING');
    expect(byId['chat-relay']?.copyText).toContain('x-line-signature');
    expect(byId['chat-relay']?.copyText).toContain('"channel": "telegram|slack|discord|line"');
    expect(byId['chat-relay']?.copyText).toContain('not native zero-relay');
    expect(byId['chat-relay']?.copyText).toContain('ChatGPT');
    expect(byId['chat-relay']?.group).toBe('cloud');

    expect(PRESET_IDS).not.toContain('chatgpt');
    expect(PRESET_IDS).not.toContain('amazon-q');
    expect(PRESET_IDS).not.toContain('jetbrains-ai');
  });

  it('embeds the one-time token and wake secret only in the create-time snippets', () => {
    const presets = connectPresets({ ...base, token: 'bsb_real', wakeSecret: 'super-secret' });
    const byId = Object.fromEntries(presets.map((preset) => [preset.id, preset.copyText]));
    expect(byId.cursor).toContain('Bearer bsb_real');
    expect(byId.cursor).not.toContain('YOUR_BOT_TOKEN');
    expect(byId.cursor).not.toContain('super-secret');
    expect(byId.openclaw).toContain('Bearer bsb_real');
    expect(byId.gemini).toContain('Bearer bsb_real');
    expect(byId.gemini).toContain('"httpUrl"');
    expect(byId.gemini).not.toContain('YOUR_BOT_TOKEN');
    expect(byId.gemini).not.toContain('super-secret');
    expect(byId.hermes).toContain('super-secret');
    expect(byId.hermes).not.toContain('YOUR_WAKE_SECRET');
    expect(byId['claude-code']).not.toContain('super-secret');
    expect(byId['remote-mcp']).toContain('Bearer bsb_real');
    expect(byId['webhook-bot']).toContain('super-secret');
    expect(byId['webhook-bot']).toContain('Bearer bsb_real');
    expect(byId.vscode).toContain('Bearer bsb_real');
    expect(byId.vscode).not.toContain('YOUR_BOT_TOKEN');
    expect(byId.cline).toContain('Bearer bsb_real');
    expect(byId['claude-desktop']).toContain('Bearer bsb_real');
    expect(byId.n8n).toContain('bsb_real');
    expect(byId.n8n).toContain('super-secret');
    expect(byId['chat-relay']).toContain('Bearer bsb_real');
    expect(byId['chat-relay']).toContain('super-secret');
    expect(byId['chat-relay']).not.toContain('YOUR_WAKE_SECRET');
  });

  it('uses a configured HTTPS public URL in the cloud assistant snippets', () => {
    const presets = connectPresets({
      publicUrl: 'https://switchboard.example',
      botId: 'cloud-bot',
      token: 'bsb_real',
      wakeSecret: 'super-secret',
    });
    const byId = Object.fromEntries(presets.map((preset) => [preset.id, preset.copyText]));
    expect(byId['remote-mcp']).toContain('https://switchboard.example/mcp');
    expect(byId['remote-mcp']).not.toContain('YOUR_PUBLIC_HOST');
    expect(byId['webhook-bot']).toContain('https://switchboard.example/api/webhooks/inbound/cloud-bot');
    expect(byId['chatgpt-oauth']).toContain('https://switchboard.example/mcp');
    expect(byId['chatgpt-oauth']).not.toContain('YOUR_PUBLIC_HOST');
    expect(byId.n8n).toContain('https://switchboard.example/mcp');
    expect(byId['chat-relay']).toContain('https://switchboard.example/api/webhooks/inbound/cloud-bot');
    expect(byId['claude-desktop']).toContain('https://switchboard.example/mcp');
  });

  it('renders a non-default configured port instead of a hardcoded address', () => {
    const presets = connectPresets({
      publicUrl: 'http://127.0.0.1:4123',
      botId: 'port-bot',
      token: null,
      wakeSecret: null,
    });
    const byId = Object.fromEntries(presets.map((preset) => [preset.id, preset.copyText]));
    expect(byId.vscode).toContain('http://127.0.0.1:4123/mcp');
    expect(byId.goose).toContain('http://127.0.0.1:4123/mcp');
    expect(byId.n8n).toContain('http://127.0.0.1:4123/mcp');
    expect(byId['remote-mcp']).toContain('cloudflared tunnel --url http://127.0.0.1:4123');
    for (const preset of presets) {
      expect(preset.copyText).not.toContain('8787');
      expect(preset.copyText).not.toContain('127.0.0.1:3737');
    }
  });
});
