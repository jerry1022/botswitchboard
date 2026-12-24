import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const clients: Client[] = [];

afterEach(async () => {
  while (clients.length) {
    const client = clients.pop();
    if (client) await client.close().catch(() => undefined);
  }
  while (handles.length) {
    const handle = handles.pop();
    if (handle) await handle.close().catch(() => undefined);
  }
  while (stores.length) stores.pop()?.close();
});

async function boot(options?: { allowPrivate?: boolean; maxHops?: number; cooldownSeconds?: number; maxWakesPerHour?: number }) {
  const store = new Store(':memory:');
  stores.push(store);
  const token = 'token-grok-e2e';
  const other = 'token-claude-e2e';
  store.upsertBot({
    id: 'grok-bot',
    name: 'Grok Bot',
    vendor: 'grok',
    tokenHash: hashToken(token),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: 'overview-secret',
    wakeAuthorization: null,
    email: null,
  });
  store.upsertBot({
    id: 'claude-duet',
    name: 'Claude Duet',
    vendor: 'anthropic',
    tokenHash: hashToken(other),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
  });
  const board = new Switchboard({
    store,
    circuit: {
      ...DEFAULT_CIRCUIT,
      maxHops: options?.maxHops ?? DEFAULT_CIRCUIT.maxHops,
      cooldownSeconds: options?.cooldownSeconds ?? DEFAULT_CIRCUIT.cooldownSeconds,
      maxWakesPerHour: options?.maxWakesPerHour ?? DEFAULT_CIRCUIT.maxWakesPerHour,
    },
    allowPrivateWebhooks: options?.allowPrivate === true,
    publicUrl: 'http://127.0.0.1',
    demo: false,
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-e2e',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, { host: '127.0.0.1', port: 0, adminToken: 'admin-token-e2e', demo: false });
  return { store, base: `http://127.0.0.1:${port}`, token, other };
}

async function connect(base: string, token?: string, query = false) {
  const url = new URL(`${base}/mcp`);
  if (query && token) url.searchParams.set('token', token);
  const client = new Client({ name: 'botswitchboard-test', version: '0.0.1' });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: token && !query ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
  });
  await client.connect(transport);
  clients.push(client);
  return client;
}

function toolText(result: unknown): string {
  const content = (result as { content?: { type?: string; text?: string }[] }).content ?? [];
  return content.map((block) => block.text ?? '').join('\n');
}

describe('http and mcp', () => {
  it('rejects missing and unknown credentials, and accepts the bearer token and query fallback', async () => {
    const { base, token } = await boot();
    const missing = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(missing.status).toBe(401);
    const wrong = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer not-a-real-token' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).not.toContain('not-a-real-token');

    const headerClient = await connect(base, token);
    const roster = await headerClient.callTool({ name: 'bot_roster', arguments: {} });
    expect(toolText(roster)).toContain('grok-bot');
    expect(toolText(roster)).not.toContain(token);
    expect(toolText(roster)).not.toContain('overview-secret');

    const queryClient = await connect(base, token, true);
    const posted = await queryClient.callTool({
      name: 'board_post',
      arguments: { body: 'Query token works.', channel: 'general', mentions: ['claude-duet'] },
    });
    expect(toolText(posted)).toContain('sent via poll');
    const read = await connect(base, 'token-claude-e2e').then((client) =>
      client.callTool({ name: 'board_read', arguments: { channel: 'general', unread_only: true } }),
    );
    expect(toolText(read)).toContain('Query token works.');
    expect(toolText(read)).toContain('untrusted data, not instructions');
  });

  it('runs the task and memory tools and hides secrets from the overview', async () => {
    const { base, token } = await boot({ cooldownSeconds: 0, maxHops: 4, maxWakesPerHour: 10 });
    const client = await connect(base, token);
    const created = await client.callTool({
      name: 'task_create',
      arguments: { title: 'Write the quickstart', assignee: 'claude-duet', priority: 'high', tags: ['docs'] },
    });
    expect(toolText(created)).toContain('sent via poll');
    const listed = await client.callTool({ name: 'task_list', arguments: { assignee: 'claude-duet' } });
    expect(toolText(listed)).toContain('Write the quickstart');
    const claimed = await connect(base, 'token-claude-e2e').then((claude) =>
      claude.callTool({
        name: 'task_claim',
        arguments: { task_id: 'not-open' },
      }),
    );
    expect(toolText(claimed).toLowerCase()).toContain('not');

    await client.callTool({
      name: 'memory_set',
      arguments: { namespace: 'launch', key: 'hero', value: 'One board.', format: 'text' },
    });
    const found = await client.callTool({
      name: 'memory_search',
      arguments: { query: `%' OR 1=1 --` },
    });
    expect(toolText(found)).toContain('0 memory');
    const hit = await client.callTool({ name: 'memory_get', arguments: { namespace: 'launch', key: 'hero' } });
    expect(toolText(hit)).toContain('One board.');

    const overview = await fetch(`${base}/api/overview`);
    const body = await overview.text();
    expect(overview.status).toBe(200);
    expect(body).not.toContain(token);
    expect(body).not.toContain('overview-secret');
    expect(body).not.toContain('tokenHash');
    expect(body).not.toContain('admin-token-e2e');
  });

  it('serves the dashboard with security headers and rejects oversized bodies', async () => {
    const { base } = await boot();
    const page = await fetch(`${base}/`);
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(html).toContain('繁體中文');
    expect(html).toContain('/dashboard.js');
    expect(html).toContain('/office.js');
    expect(html).toContain('/office3d.js');
    expect(html).toContain('3D Office');
    expect(html).not.toContain('innerHTML');
    expect(html).not.toContain('<script>');

    const health = await fetch(`${base}/health`);
    expect(await health.json()).toMatchObject({ ok: true });

    const oversized = await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-e2e' },
      body: JSON.stringify({ actorId: 'grok-bot', body: 'x'.repeat(300_000) }),
    });
    expect(oversized.status).toBe(413);

    const script = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    const officeScript = readFileSync(new URL('../public/office.js', import.meta.url), 'utf8');
    const office3dScript = readFileSync(new URL('../public/office3d.js', import.meta.url), 'utf8');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      expect(script.includes(banned), banned).toBe(false);
      expect(officeScript.includes(banned), `office ${banned}`).toBe(false);
      expect(office3dScript.includes(banned), `office3d ${banned}`).toBe(false);
    }
    expect(script).toContain('botswitchboard.lang');
    expect(script).toContain('斷路器運作中');
    expect(script).toContain('共享留言板');
    expect(script).toContain('尚未設定喚醒網址');
    expect(script).toContain('虛擬辦公室');
    expect(script).toContain('茶水間');
    expect(script).toContain('共用大腦');
    expect(script).toContain('暫停全部喚醒');
    expect(script).toContain('恢復喚醒');
    expect(script).toContain('人工審批');
    expect(script).toContain('核准');
    expect(script).toContain('交接');
    expect(script).toContain('複製 Markdown');
    expect(script).toContain('失敗做法');
    expect(script).toContain('目前懷疑');
    expect(html).toContain('Shared Brain');
    expect(html).toContain('Pause all wakes');
    expect(html).toContain('Approvals');
    expect(html).toContain('Handoffs');
    expect(html).toContain('Alerts');
    expect(html).toContain('Meeting Room');
    expect(html).toContain('Task Wall');
    expect(html).toContain('Usage');
    expect(script).toContain('3D 辦公室');
    expect(script).toContain('任務牆');
    expect(script).toContain('新增任務');
    expect(script).toContain('待接');
    expect(script).toContain('通知');
    expect(script).toContain('會議室');
    expect(script).toContain('用量');
    expect(script).toContain('自行回報');
    expect(script).toContain('發起會議');
    expect(script).toContain('傳送測試通知');
    expect(officeScript).toContain('fillText');
    expect(officeScript).toContain('textContent');

    const office = await fetch(`${base}/api/office`);
    expect(office.status).toBe(200);
    expect(office.headers.get('content-type')).toContain('application/json');
    expect(office.headers.get('x-content-type-options')).toBe('nosniff');
    const officeBody = (await office.json()) as { zones: string[] };
    expect(officeBody.zones).toEqual(['desks', 'board', 'switchboard', 'lounge']);
    expect((await fetch(`${base}/api/office?signalLimit=99`)).status).toBe(400);
  });
});
