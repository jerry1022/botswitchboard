import { describe, expect, it } from 'vitest';
import { connectPresets, PRESET_IDS } from '../src/presets.js';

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
      if (preset.id !== 'chatgpt-oauth') expect(preset.copyText).toContain('YOUR_BOT_TOKEN');
      expect(preset.copyText).not.toContain('bsb_real');
      expect(preset.copyText).not.toContain('super-secret');
    }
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
  });
});
