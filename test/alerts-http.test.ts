import { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const servers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (handles.length) {
    const handle = handles.pop();
    if (handle) await handle.close().catch(() => undefined);
  }
  while (servers.length) {
    const server = servers.pop();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  while (stores.length) stores.pop()?.close();
});

async function mockReceiver() {
  const received: Array<{ url: string; body: string; headers: Record<string, string | string[] | undefined> }> = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk as Buffer));
    req.on('end', () => {
      received.push({
        url: req.url ?? '',
        body: Buffer.concat(chunks).toString('utf8'),
        headers: req.headers,
      });
      res.statusCode = 204;
      res.end();
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  return { received, url: `http://127.0.0.1:${port}/alerts`, port };
}

async function boot(allowlist: string[]) {
  const store = new Store(':memory:');
  stores.push(store);
  store.upsertBot({
    id: 'codex',
    name: 'Codex',
    vendor: 'custom',
    tokenHash: hashToken('token-codex-alerts'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
  });
  const board = new Switchboard({
    store,
    circuit: DEFAULT_CIRCUIT,
    allowPrivateWebhooks: false,
    localWebhookAllowlist: allowlist,
    publicUrl: 'http://127.0.0.1',
    sleep: async () => undefined,
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-alerts',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, { host: '127.0.0.1', port: 0, adminToken: 'admin-token-alerts', demo: false });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

describe('human alerts admin API', () => {
  it('rejects missing admin auth and never returns raw webhook secrets', async () => {
    const mock = await mockReceiver();
    const { base } = await boot([mock.url]);
    expect((await fetch(`${base}/api/admin/alerts`)).status).toBe(401);

    const created = await fetch(`${base}/api/admin/alerts/channels`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-alerts' },
      body: JSON.stringify({
        id: 'ops-hook',
        type: 'webhook',
        url: mock.url,
        secret: 'super-secret-alert-key',
      }),
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { channel: { urlMasked: string; secretLast4: string } };
    expect(JSON.stringify(createdBody)).not.toContain('super-secret-alert-key');
    expect(JSON.stringify(createdBody)).not.toContain(mock.url);
    expect(createdBody.channel.secretLast4).toBe('-key');

    const listed = await fetch(`${base}/api/admin/alerts`, {
      headers: { 'x-admin-token': 'admin-token-alerts' },
    });
    const listedBody = await listed.json();
    expect(JSON.stringify(listedBody)).not.toContain('super-secret-alert-key');
    expect(JSON.stringify(listedBody)).not.toContain(mock.url);
  });

  it('sends approval, kill-switch, and test alerts to a local mock receiver', async () => {
    const mock = await mockReceiver();
    const { base, board } = await boot([mock.url]);
    const created = await fetch(`${base}/api/admin/alerts/channels`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-alerts' },
      body: JSON.stringify({
        id: 'ops-hook',
        type: 'webhook',
        url: mock.url,
        secret: 'super-secret-alert-key',
      }),
    });
    expect(created.status).toBe(201);

    await board.requestApproval('codex', { action: 'release', summary: 'tag v1 @everyone [x](https://evil.example)' });
    await board.flushAlerts();
    expect(mock.received.length).toBeGreaterThan(0);
    const approvalPayload = JSON.parse(mock.received[0]?.body ?? '{}') as { event: string; untrusted_text: string };
    expect(approvalPayload.event).toBe('approval_requested');
    expect(approvalPayload.untrusted_text).not.toMatch(/@everyone/i);
    expect(approvalPayload.untrusted_text).not.toContain('[x](https://evil.example)');

    const paused = await fetch(`${base}/api/admin/kill-switch`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-alerts' },
      body: JSON.stringify({ paused: true, reason: 'lunch' }),
    });
    expect(paused.status).toBe(200);
    await board.flushAlerts();
    expect(mock.received.some((item) => item.body.includes('kill_switch_on'))).toBe(true);

    const test = await fetch(`${base}/api/admin/alerts/test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-alerts' },
      body: JSON.stringify({ channelId: 'ops-hook' }),
    });
    expect(test.status).toBe(200);
    const testBody = (await test.json()) as { deliveries: Array<{ status: string }> };
    expect(testBody.deliveries[0]?.status).toBe('sent');
  });

  it('blocks private alert URLs and extra JSON keys', async () => {
    const { base } = await boot([]);
    const blocked = await fetch(`${base}/api/admin/alerts/channels`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-alerts' },
      body: JSON.stringify({
        id: 'bad',
        type: 'webhook',
        url: 'https://169.254.169.254/latest/meta-data',
        secret: 'abcd1234',
      }),
    });
    expect(blocked.status).toBe(400);

    const extra = await fetch(`${base}/api/admin/alerts`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-alerts' },
      body: JSON.stringify({ enabled: true, unexpected: true }),
    });
    expect(extra.status).toBe(400);
  });
});
