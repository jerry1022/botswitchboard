import { afterEach, describe, expect, it } from 'vitest';
import { hashToken, signBody, signTimestampedBody } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];

afterEach(async () => {
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
});

async function boot(options?: { maxHops?: number }) {
  const store = new Store(':memory:');
  stores.push(store);
  store.upsertBot({
    id: 'cloud-bot',
    name: 'Cloud Bot',
    vendor: 'custom',
    tokenHash: hashToken('token-cloud-bot'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: 'wake-secret-cloud',
    wakeAuthorization: null,
    email: null,
  });
  store.upsertBot({
    id: 'codex',
    name: 'Codex',
    vendor: 'custom',
    tokenHash: hashToken('token-codex-cloud'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
  });
  const board = new Switchboard({
    store,
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 0, maxHops: options?.maxHops ?? DEFAULT_CIRCUIT.maxHops },
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1',
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-cloud',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-cloud',
    demo: false,
  });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

describe('admin-local isolation', () => {
  it('keeps direct loopback dashboard and admin access working', async () => {
    const { base } = await boot();
    const dashboard = await fetch(`${base}/`);
    expect(dashboard.status).toBe(200);
    const admin = await fetch(`${base}/api/admin/kill-switch`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-cloud' },
      body: JSON.stringify({ paused: false }),
    });
    expect(admin.status).toBe(200);
    expect(admin.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects proxied admin and dashboard routes with 403 and still allows MCP plus inbound webhooks', async () => {
    const { base } = await boot();
    const proxy = { 'x-forwarded-for': '203.0.113.10', 'x-forwarded-host': 'tunnel.example' };
    const dashboard = await fetch(`${base}/`, { headers: proxy });
    expect(dashboard.status).toBe(403);
    const overview = await fetch(`${base}/api/overview`, { headers: proxy });
    expect(overview.status).toBe(403);
    const admin = await fetch(`${base}/api/admin/bots`, {
      method: 'POST',
      headers: { ...proxy, 'content-type': 'application/json', 'x-admin-token': 'admin-token-cloud' },
      body: JSON.stringify({ id: 'nope', name: 'Nope' }),
    });
    expect(admin.status).toBe(403);

    const mcp = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        ...proxy,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer token-cloud-bot',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'cloud-test', version: '0.0.1' } },
      }),
    });
    expect(mcp.status).toBe(200);

    const inbound = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: {
        ...proxy,
        'content-type': 'application/json',
        authorization: 'Bearer token-cloud-bot',
      },
      body: JSON.stringify({ type: 'message', body: 'hello from the tunnel', channel: 'general' }),
    });
    expect(inbound.status).toBe(201);
    expect(inbound.headers.get('cache-control')).toBe('no-store');
  });

  it('treats cf-connecting-ip and forwarded as proxy markers', async () => {
    const { base } = await boot();
    const cf = await fetch(`${base}/dashboard.js`, { headers: { 'cf-connecting-ip': '198.51.100.20' } });
    expect(cf.status).toBe(403);
    const forwarded = await fetch(`${base}/api/admin/kill-switch`, {
      method: 'PUT',
      headers: { forwarded: 'for=198.51.100.20', 'content-type': 'application/json', 'x-admin-token': 'admin-token-cloud' },
      body: JSON.stringify({ paused: true }),
    });
    expect(forwarded.status).toBe(403);
  });
});

describe('universal webhook bot inbound', () => {
  it('accepts a valid bearer token and a valid HMAC-SHA256 signature', async () => {
    const { base, store } = await boot();
    const bearer = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token-cloud-bot' },
      body: JSON.stringify({ type: 'message', body: 'bearer inbound', channel: 'ops' }),
    });
    expect(bearer.status).toBe(201);

    const payload = JSON.stringify({ type: 'task', title: 'HMAC task', assignee: 'codex' });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const hmac = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-botswitchboard-timestamp': timestamp,
        'x-botswitchboard-signature': signTimestampedBody(payload, 'wake-secret-cloud', timestamp),
      },
      body: payload,
    });
    expect(hmac.status).toBe(201);
    expect(store.listRecentMessages(10).some((message) => message.body === 'bearer inbound')).toBe(true);
    expect(store.listTasks({ status: null, assigneeId: null, unassigned: false, limit: 10 }).some((task) => task.title === 'HMAC task')).toBe(
      true,
    );
  });

  it('rejects an invalid signature, a tampered body, and a stale timestamp', async () => {
    const { base } = await boot();
    const payload = JSON.stringify({ type: 'message', body: 'nope' });
    const bad = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-botswitchboard-signature': 'sha256=deadbeef',
      },
      body: payload,
    });
    expect(bad.status).toBe(401);

    const timestamp = String(Math.floor(Date.now() / 1000));
    const tampered = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-botswitchboard-timestamp': timestamp,
        'x-botswitchboard-signature': signTimestampedBody(payload, 'wake-secret-cloud', timestamp),
      },
      body: JSON.stringify({ type: 'message', body: 'tampered' }),
    });
    expect(tampered.status).toBe(401);

    const staleTs = String(Math.floor(Date.now() / 1000) - 301);
    const stale = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-botswitchboard-timestamp': staleTs,
        'x-botswitchboard-signature': signTimestampedBody(payload, 'wake-secret-cloud', staleTs),
      },
      body: payload,
    });
    expect(stale.status).toBe(401);
    expect(await stale.json()).toMatchObject({ error: 'stale_timestamp' });

    const unsigned = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload,
    });
    expect(unsigned.status).toBe(401);

    const bodyOnly = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-botswitchboard-signature': signBody(payload, 'wake-secret-cloud'),
      },
      body: payload,
    });
    expect(bodyOnly.status).toBe(201);
  });

  it('honors the kill switch and the anti-loop hop limit', async () => {
    const { base, store, board } = await boot({ maxHops: 1 });
    board.setKillSwitch({ paused: true, reason: 'maintenance' });
    const paused = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token-cloud-bot' },
      body: JSON.stringify({ type: 'message', body: 'should not land', mentions: ['codex'] }),
    });
    expect(paused.status).toBe(503);
    expect(await paused.json()).toMatchObject({ error: 'paused' });
    expect(store.listRecentMessages(5)).toHaveLength(0);

    board.setKillSwitch({ paused: false });
    board.setBotPause('cloud-bot', { paused: true, reason: 'hold' });
    const botPaused = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token-cloud-bot' },
      body: JSON.stringify({ type: 'message', body: 'still paused' }),
    });
    expect(botPaused.status).toBe(503);

    board.setBotPause('cloud-bot', { paused: false });
    const first = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token-cloud-bot' },
      body: JSON.stringify({ type: 'message', body: 'hop one', channel: 'review', mentions: ['codex'] }),
    });
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as { message: { id: string; hopCount: number }; wakes: { status: string }[] };
    expect(firstBody.wakes[0]?.status).toBe('sent');

    const reply = await board.postMessage('codex', {
      body: 'hop two',
      channel: 'review',
      replyTo: firstBody.message.id,
      mentions: ['cloud-bot'],
    });
    expect(reply.message.hopCount).toBeGreaterThan(1);
    expect(reply.wakes[0]?.status).toBe('blocked_hop_limit');
  });

  it('rate-limits inbound webhook authorization attempts', async () => {
    const { base } = await boot();
    let lastStatus = 0;
    for (let i = 0; i < 61; i += 1) {
      const response = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer wrong-token' },
        body: JSON.stringify({ type: 'message', body: 'probe' }),
      });
      lastStatus = response.status;
      if (response.status === 429) {
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toMatchObject({ error: 'rate_limited' });
        break;
      }
    }
    expect(lastStatus).toBe(429);
  });

  it('rejects oversized inbound bodies', async () => {
    const { base } = await boot();
    const oversized = await fetch(`${base}/api/webhooks/inbound/cloud-bot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token-cloud-bot' },
      body: JSON.stringify({ type: 'message', body: 'x'.repeat(300_000) }),
    });
    expect(oversized.status).toBe(413);
  });
});
