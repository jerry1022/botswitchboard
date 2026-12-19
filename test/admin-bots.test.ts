import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildInitialConfig, loadConfig, syncBots, writeConfig, type FileConfig } from '../src/config.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const dirs: string[] = [];

afterEach(async () => {
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-admin-'));
  dirs.push(dir);
  return dir;
}

async function boot(options?: { allowlist?: string[]; configPath?: string | null; adminToken?: string }) {
  const dir = tempDir();
  const configPath = options?.configPath === undefined ? join(dir, 'botswitchboard.config.json') : options.configPath;
  const file = buildInitialConfig();
  file.localWebhookAllowlist = options?.allowlist ?? ['http://127.0.0.1:8644/webhooks/botswitchboard'];
  file.bots[0] = { ...file.bots[0]!, vendor: 'orca' };
  if (configPath) writeConfig(configPath, file);
  const loaded = configPath ? loadConfig(configPath) : null;
  const store = new Store(loaded?.databasePath ?? ':memory:');
  stores.push(store);
  if (loaded) syncBots(store, loaded.file.bots);
  const adminToken = options?.adminToken ?? loaded?.adminToken ?? 'admin-token-test';
  const board = new Switchboard({
    store,
    circuit: DEFAULT_CIRCUIT,
    allowPrivateWebhooks: false,
    localWebhookAllowlist: loaded?.localWebhookAllowlist ?? file.localWebhookAllowlist ?? [],
    publicUrl: 'http://127.0.0.1:3737',
  });
  const runtime = {
    host: '127.0.0.1',
    port: 0,
    adminToken,
    demo: false,
    configPath,
  };
  const handle = createApp(board, store, runtime);
  handles.push(handle);
  const port = await listen(handle, runtime);
  return { base: `http://127.0.0.1:${port}`, adminToken, store, configPath, file };
}

async function createBot(base: string, adminToken: string | null, body: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
  if (adminToken) headers['x-admin-token'] = adminToken;
  const response = await fetch(`${base}/api/admin/bots`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    text,
    cacheControl: response.headers.get('cache-control'),
    json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

describe('config vendors and local allow-list', () => {
  it('accepts the new vendors and an empty allow-list, and rejects metadata entries', () => {
    const dir = tempDir();
    const path = join(dir, 'botswitchboard.config.json');
    const file = buildInitialConfig();
    file.bots.push({
      id: 'hermes-agent',
      name: 'Hermes',
      vendor: 'hermes',
      token: 'bsb_hermes_token_value',
      wakeMode: 'poll',
    });
    file.bots.push({
      id: 'openclaw-bot',
      name: 'OpenClaw',
      vendor: 'openclaw',
      token: 'bsb_openclaw_token_value',
      wakeMode: 'poll',
    });
    file.bots.push({
      id: 'gemini-cli',
      name: 'Gemini',
      vendor: 'gemini',
      token: 'bsb_gemini_token_value',
      wakeMode: 'poll',
    });
    writeConfig(path, file);
    const loaded = loadConfig(path);
    expect(loaded.localWebhookAllowlist).toEqual([]);
    expect(loaded.file.bots.map((bot) => bot.vendor)).toContain('hermes');
    expect(loaded.file.bots.map((bot) => bot.vendor)).toContain('openclaw');
    expect(loaded.file.bots.map((bot) => bot.vendor)).toContain('gemini');
    chmodSync(path, 0o644);
    writeConfig(path, { ...file, localWebhookAllowlist: ['http://169.254.169.254:80/latest'] });
    expect(() => loadConfig(path)).toThrow(/invalid/);
  });
});

describe('POST /api/admin/bots', () => {
  it('requires the admin token, returns a bearer token once, and never echoes it again', async () => {
    const lines: string[] = [];
    const log = console.log;
    const err = console.error;
    console.log = (...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    };
    console.error = (...args: unknown[]) => {
      lines.push(args.map(String).join(' '));
    };
    try {
      const { base, adminToken, store, configPath } = await boot();
      const missing = await createBot(base, null, { id: 'orca-bot', name: 'Orca', vendor: 'orca' });
      expect(missing.status).toBe(401);
      const wrong = await createBot(base, 'not-the-admin', { id: 'orca-bot', name: 'Orca', vendor: 'orca' });
      expect(wrong.status).toBe(401);
      const queryOnly = await fetch(`${base}/api/admin/bots?token=${encodeURIComponent(adminToken)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ id: 'query-bot', name: 'Query', vendor: 'custom' }),
      });
      expect(queryOnly.status).toBe(401);
      expect(store.getBot('query-bot')).toBeNull();
      expect(store.getBot('orca-bot')).toBeNull();

      const created = await createBot(base, adminToken, {
        id: 'Orca-Bot',
        name: 'Orca',
        vendor: 'orca',
        wakeMode: 'poll',
        token: 'bsb_should_not_stick',
      });
      expect(created.status).toBe(400);
      expect(store.authenticate('bsb_should_not_stick')).toBeNull();

      const ok = await createBot(base, adminToken, { id: 'orca-bot', name: 'Orca', vendor: 'orca', wakeMode: 'poll' });
      expect(ok.status).toBe(201);
      expect(ok.cacheControl).toBe('no-store');
      expect(ok.json.bot).toMatchObject({ id: 'orca-bot', name: 'Orca', vendor: 'orca', wakeMode: 'poll' });
      const token = String(ok.json.token);
      expect(token.startsWith('bsb_')).toBe(true);
      expect(JSON.stringify(ok.json.bot)).not.toContain(token);
      const presets = ok.json.presets as { id: string; copyText: string }[];
      expect(presets.map((preset) => preset.id)).toContain('orca');
      expect(presets.find((preset) => preset.id === 'openclaw')?.copyText).toContain(
        'openclaw mcp add botswitchboard --url http://127.0.0.1:3737/mcp --transport streamable-http',
      );
      expect(presets.map((preset) => preset.id)).toContain('gemini');
      expect(presets.find((preset) => preset.id === 'gemini')?.copyText).toContain('"httpUrl"');
      expect(presets.find((preset) => preset.id === 'gemini')?.copyText).toContain(
        'gemini mcp add --transport http --scope user botswitchboard',
      );
      expect(presets.find((preset) => preset.id === 'cursor')?.copyText).toContain(token);
      expect(store.authenticate(token)?.id).toBe('orca-bot');

      const duplicate = await createBot(base, adminToken, { id: 'orca-bot', name: 'Again', vendor: 'custom' });
      expect(duplicate.status).toBe(409);

      const overview = await (await fetch(`${base}/api/overview`)).text();
      const office = await (await fetch(`${base}/api/office`)).text();
      const presetBody = await (await fetch(`${base}/api/presets?botId=orca-bot`)).text();
      expect(overview).not.toContain(token);
      expect(overview).not.toContain(adminToken);
      expect(overview).not.toContain('tokenHash');
      expect(office).not.toContain(token);
      expect(presetBody).not.toContain(token);
      expect(presetBody).toContain('YOUR_BOT_TOKEN');
      expect(presetBody).toContain('"vendor":"orca"');
      const saved = JSON.parse(readFileSync(configPath!, 'utf8')) as FileConfig;
      expect(saved.bots.find((bot) => bot.id === 'orca-bot')?.token).toBe(token);
      expect(lines.join('\n')).not.toContain(token);
      expect(lines.join('\n')).not.toContain(adminToken);
    } finally {
      console.log = log;
      console.error = err;
    }
  });

  it('keeps SSRF blocking on and allows only an allow-listed loopback wake URL', async () => {
    const { base, adminToken, store } = await boot();
    const blocked = await createBot(base, adminToken, {
      id: 'meta-hook',
      name: 'Meta',
      vendor: 'custom',
      wakeMode: 'webhook',
      wakeUrl: 'http://169.254.169.254/latest/meta-data/',
    });
    expect(blocked.status).toBe(400);
    expect(blocked.json.error).toBe('webhook_url_blocked');
    expect(blocked.text).not.toContain('169.254.169.254');
    expect(store.getBot('meta-hook')).toBeNull();

    const privateNet = await createBot(base, adminToken, {
      id: 'lan-hook',
      name: 'LAN',
      vendor: 'custom',
      wakeMode: 'webhook',
      wakeUrl: 'http://10.0.0.8:8644/hook',
    });
    expect(privateNet.status).toBe(400);
    expect(store.getBot('lan-hook')).toBeNull();

    const allowed = await createBot(base, adminToken, {
      id: 'hermes-bot',
      name: 'Hermes',
      vendor: 'hermes',
      wakeMode: 'webhook',
      wakeUrl: 'http://127.0.0.1:8644/webhooks/botswitchboard',
    });
    expect(allowed.status).toBe(201);
    expect(allowed.json.bot).toMatchObject({ id: 'hermes-bot', vendor: 'hermes', wakeMode: 'webhook' });
    const secret = String(allowed.json.wakeSecret);
    expect(secret.length).toBeGreaterThan(8);
    const hermes = (allowed.json.presets as { id: string; copyText: string }[]).find((preset) => preset.id === 'hermes');
    expect(hermes?.copyText).toContain('8644');
    expect(hermes?.copyText).toContain(secret);
    const listed = await (await fetch(`${base}/api/presets?botId=hermes-bot`)).text();
    expect(listed).not.toContain(secret);
    expect(listed).not.toContain(String(allowed.json.token));
    expect(listed).toContain('YOUR_WAKE_SECRET');
    const overview = await (await fetch(`${base}/api/overview`)).text();
    expect(overview).not.toContain(secret);
    expect(overview).not.toContain(String(allowed.json.token));
  });

  it('creates a gemini bot with an httpUrl preset and never leaks the token afterwards', async () => {
    const { base, adminToken, store } = await boot();
    const created = await createBot(base, adminToken, {
      id: 'gemini-bot',
      name: 'Gemini',
      vendor: 'gemini',
      wakeMode: 'poll',
    });
    expect(created.status).toBe(201);
    expect(created.cacheControl).toBe('no-store');
    expect(created.json.bot).toMatchObject({ id: 'gemini-bot', name: 'Gemini', vendor: 'gemini', wakeMode: 'poll' });
    const token = String(created.json.token);
    expect(token.startsWith('bsb_')).toBe(true);
    const gemini = (created.json.presets as { id: string; copyText: string }[]).find((preset) => preset.id === 'gemini');
    expect(gemini?.copyText).toContain('"httpUrl"');
    expect(gemini?.copyText).toContain(`Bearer ${token}`);
    expect(gemini?.copyText).toContain('gemini mcp add --transport http --scope user botswitchboard');
    expect(gemini?.copyText).not.toMatch(/"url"\s*:/);
    expect(store.authenticate(token)?.id).toBe('gemini-bot');

    const overview = await fetch(`${base}/api/overview`);
    const office = await fetch(`${base}/api/office`);
    const presets = await fetch(`${base}/api/presets?botId=gemini-bot`);
    expect(presets.headers.get('cache-control')).toBe('no-store');
    const overviewText = await overview.text();
    const officeText = await office.text();
    const presetJson = (await presets.json()) as {
      vendor: string;
      presets: { id: string; copyText: string }[];
    };
    const listedGemini = presetJson.presets.find((preset) => preset.id === 'gemini');
    expect(overviewText).not.toContain(token);
    expect(officeText).not.toContain(token);
    expect(JSON.stringify(presetJson)).not.toContain(token);
    expect(listedGemini?.copyText).toContain('YOUR_BOT_TOKEN');
    expect(presetJson.vendor).toBe('gemini');
    expect(listedGemini?.copyText).toContain('"httpUrl"');
    expect(listedGemini?.copyText).not.toMatch(/"url"\s*:/);
  });
});
