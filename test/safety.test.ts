import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';
import { WakeDispatcher } from '../src/wake.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const clients: Client[] = [];
const dirs: string[] = [];

afterEach(async () => {
  while (clients.length) {
    const client = clients.pop();
    if (client) await client.close().catch(() => undefined);
  }
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function webhookBot(store: Store, id: string, token: string) {
  return store.upsertBot({
    id,
    name: id,
    vendor: 'custom',
    tokenHash: hashToken(token),
    wakeMode: 'webhook',
    wakeUrl: 'https://hooks.example.com/' + id,
    wakeSecret: 'wake-secret-' + id,
    wakeAuthorization: null,
    email: null,
  });
}

async function boot() {
  const store = new Store(':memory:');
  stores.push(store);
  webhookBot(store, 'codex', 'token-codex-safety');
  store.upsertBot({
    id: 'claude',
    name: 'Claude Code',
    vendor: 'anthropic',
    tokenHash: hashToken('token-claude-safety'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
  });
  const posts: string[] = [];
  const board = new Switchboard({
    store,
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 0 },
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1',
    demo: false,
    resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
    post: async () => {
      posts.push('sent');
      return { status: 204 };
    },
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-safety',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-safety',
    demo: false,
  });
  return { store, board, posts, base: `http://127.0.0.1:${port}`, adminToken: 'admin-token-safety' };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'botswitchboard-safety-test', version: '0.0.1' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  clients.push(client);
  return client;
}

function toolText(result: unknown): string {
  const content = (result as { content?: { type?: string; text?: string }[] }).content ?? [];
  return content.map((block) => block.text ?? '').join('\n');
}

describe('kill switch and approval gate', () => {
  it('records skipped_paused and makes no outbound wake HTTP call while paused', async () => {
    const store = new Store(':memory:');
    stores.push(store);
    webhookBot(store, 'grok-bot', 'token-grok-safety');
    let calls = 0;
    const wakes = new WakeDispatcher({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1:3737',
      resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
      post: async () => {
        calls += 1;
        return { status: 204 };
      },
    });

    store.setKillSwitch(true, 'maintenance', new Date().toISOString());
    const skipped = await wakes.dispatch({
      targetBotId: 'grok-bot',
      eventId: 'mention:paused',
      reason: 'mention',
      hopCount: 1,
    });
    expect(skipped.status).toBe('skipped_paused');
    expect(skipped.detail).toMatchObject({ reason: 'global_pause', pausedReason: 'maintenance' });
    expect(calls).toBe(0);

    store.setKillSwitch(false, null, null);
    store.setBotPause('grok-bot', true, 'review hold', new Date().toISOString());
    const botPaused = await wakes.dispatch({
      targetBotId: 'grok-bot',
      eventId: 'mention:bot-paused',
      reason: 'mention',
      hopCount: 1,
    });
    expect(botPaused.status).toBe('skipped_paused');
    expect(botPaused.detail).toMatchObject({ reason: 'bot_pause', pausedReason: 'review hold' });
    expect(calls).toBe(0);

    store.setBotPause('grok-bot', false, null, null);
    const sent = await wakes.dispatch({
      targetBotId: 'grok-bot',
      eventId: 'mention:resumed',
      reason: 'mention',
      hopCount: 1,
    });
    expect(sent.status).toBe('sent');
    expect(calls).toBe(1);
  });

  it('keeps kill-switch state across a restart and still allows board writes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-kill-'));
    dirs.push(dir);
    const path = join(dir, 'switchboard.sqlite');
    const first = new Store(path);
    webhookBot(first, 'grok-bot', 'token-grok-persist');
    first.setKillSwitch(true, 'restart-check', '2026-12-19T00:00:00.000Z');
    first.setBotPause('grok-bot', true, 'bot-hold', '2026-12-19T00:00:01.000Z');
    first.close();

    const store = new Store(path);
    stores.push(store);
    expect(store.getKillSwitch()).toEqual({
      wakesPaused: true,
      pausedReason: 'restart-check',
      pausedAt: '2026-12-19T00:00:00.000Z',
    });
    expect(store.getBot('grok-bot')).toMatchObject({ paused: true, pausedReason: 'bot-hold' });

    const board = new Switchboard({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1',
    });
    const posted = await board.postMessage('grok-bot', { body: 'Board still works while wakes are paused.' });
    expect(posted.message.body).toContain('Board still works');
    await board.setMemory('grok-bot', { key: 'pause-ok', value: 'memory still writes' });
    expect(store.getMemory('shared', 'pause-ok')?.value).toBe('memory still writes');
  });

  it('exposes wake stats, enforces admin auth, and rejects a second approval decision', async () => {
    const { store, posts, base, adminToken } = await boot();
    const unauth = await fetch(`${base}/api/admin/kill-switch`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paused: true, reason: 'nope' }),
    });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('cache-control')).toBe('no-store');
    expect(await unauth.text()).not.toContain(adminToken);

    const bad = await fetch(`${base}/api/admin/kill-switch`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ paused: 'yes' }),
    });
    expect(bad.status).toBe(400);
    expect(bad.headers.get('cache-control')).toBe('no-store');

    const paused = await fetch(`${base}/api/admin/kill-switch`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ paused: true, reason: 'operator hold' }),
    });
    expect(paused.status).toBe(200);
    expect(paused.headers.get('cache-control')).toBe('no-store');
    const pausedBody = (await paused.json()) as { killSwitch: { wakesPaused: boolean; pausedReason: string } };
    expect(pausedBody.killSwitch).toMatchObject({ wakesPaused: true, pausedReason: 'operator hold' });
    expect(JSON.stringify(pausedBody)).not.toContain('wake-secret');
    expect(JSON.stringify(pausedBody)).not.toContain(adminToken);

    const posted = await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ actorId: 'claude', body: 'Hold wakes.', mentions: ['codex'] }),
    });
    expect(posted.status).toBe(201);
    const postedBody = (await posted.json()) as { wakes: { status: string }[] };
    expect(postedBody.wakes[0]?.status).toBe('skipped_paused');
    expect(posts).toHaveLength(0);

    const overview = await fetch(`${base}/api/overview`);
    expect(overview.headers.get('cache-control')).toBe('no-store');
    const overviewBody = (await overview.json()) as {
      killSwitch: { wakesPaused: boolean };
      wakeStats: { skippedPaused: number; total: number };
    };
    expect(overviewBody.killSwitch.wakesPaused).toBe(true);
    expect(overviewBody.wakeStats.skippedPaused).toBeGreaterThan(0);
    expect(overviewBody.wakeStats.total).toBeGreaterThan(0);
    expect(JSON.stringify(overviewBody)).not.toContain('wake-secret-codex');
    expect(JSON.stringify(overviewBody)).not.toContain(adminToken);

    const wakes = await fetch(`${base}/api/wakes`);
    expect(wakes.headers.get('cache-control')).toBe('no-store');
    const wakesBody = (await wakes.json()) as { stats: { skippedPaused: number }; killSwitch: { wakesPaused: boolean } };
    expect(wakesBody.killSwitch.wakesPaused).toBe(true);
    expect(wakesBody.stats.skippedPaused).toBeGreaterThan(0);

    const botPause = await fetch(`${base}/api/admin/bots/codex/pause`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ paused: true, reason: 'codex hold' }),
    });
    expect(botPause.status).toBe(200);
    expect(botPause.headers.get('cache-control')).toBe('no-store');

    const client = await connect(base, 'token-codex-safety');
    const requested = await client.callTool({
      name: 'approval_request',
      arguments: {
        action: 'release',
        summary: 'Tag and publish release v0.3.0',
        details: '{"tag":"v0.3.0"}',
      },
    });
    expect(toolText(requested)).toContain('pending');
    const listed = await client.callTool({ name: 'approval_list', arguments: { status: 'pending' } });
    expect(toolText(listed)).toContain('release');
    const approvalId = store.listApprovals({ status: 'pending', botId: 'codex', limit: 5 })[0]?.id;
    expect(approvalId).toBeTruthy();

    const pendingHttp = await fetch(`${base}/api/approvals?status=pending`);
    expect(pendingHttp.status).toBe(200);
    expect(pendingHttp.headers.get('cache-control')).toBe('no-store');
    const pendingBody = (await pendingHttp.json()) as { approvals: { id: string }[]; pending: number };
    expect(pendingBody.pending).toBe(1);
    expect(pendingBody.approvals[0]?.id).toBe(approvalId);

    const decideUnauth = await fetch(`${base}/api/admin/approvals/${approvalId}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approved' }),
    });
    expect(decideUnauth.status).toBe(401);
    expect(decideUnauth.headers.get('cache-control')).toBe('no-store');

    const decided = await fetch(`${base}/api/admin/approvals/${approvalId}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ decision: 'approved', note: 'Ship it.' }),
    });
    expect(decided.status).toBe(200);
    expect(decided.headers.get('cache-control')).toBe('no-store');
    const decidedBody = (await decided.json()) as { approval: { status: string; decisionNote: string } };
    expect(decidedBody.approval).toMatchObject({ status: 'approved', decisionNote: 'Ship it.' });

    const duplicate = await fetch(`${base}/api/admin/approvals/${approvalId}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ decision: 'rejected' }),
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.headers.get('cache-control')).toBe('no-store');

    const got = await client.callTool({ name: 'approval_get', arguments: { id: approvalId } });
    expect(toolText(got)).toContain('approved');
    expect(toolText(got)).toContain('Ship it.');

    const rejectedReq = await client.callTool({
      name: 'approval_request',
      arguments: { action: 'git_push', summary: 'Push the release branch' },
    });
    expect(toolText(rejectedReq)).toContain('pending');
    const rejectId = store.listApprovals({ status: 'pending', botId: 'codex', limit: 5 })[0]?.id;
    const rejected = await fetch(`${base}/api/admin/approvals/${rejectId}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ decision: 'rejected', note: 'Wait for review.' }),
    });
    expect(rejected.status).toBe(200);
    const rejectGet = await client.callTool({ name: 'approval_get', arguments: { id: rejectId } });
    expect(toolText(rejectGet)).toContain('rejected');
    expect(toolText(rejectGet)).toContain('Wait for review.');
  });

  it('keeps dashboard kill-switch and approval rendering on safe DOM APIs', () => {
    const source = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    expect(html).toContain('Pause all wakes');
    expect(html).toContain('Approvals');
    expect(source).toContain('暫停全部喚醒');
    expect(source).toContain('恢復喚醒');
    expect(source).toContain('人工審批');
    expect(source).toContain('/api/admin/kill-switch');
    expect(source).toContain('/api/admin/approvals/');
    expect(source).toContain('createElement');
    expect(source).toContain('textContent');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      expect(source.includes(banned), banned).toBe(false);
      expect(html.includes(banned), `html ${banned}`).toBe(false);
    }
  });
});
