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
  while (clients.length) await clients.pop()?.close().catch(() => undefined);
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
});

async function boot() {
  const store = new Store(':memory:');
  stores.push(store);
  store.upsertBot({
    id: 'local-bot',
    name: 'Local Bot',
    vendor: 'custom',
    tokenHash: hashToken('token-local-privacy'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
    trustLevel: 'local',
  });
  store.upsertBot({
    id: 'cloud-bot',
    name: 'Cloud Bot',
    vendor: 'anthropic',
    tokenHash: hashToken('token-cloud-privacy'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
    trustLevel: 'cloud',
  });
  store.upsertBot({
    id: 'untrusted-bot',
    name: 'Untrusted Bot',
    vendor: 'custom',
    tokenHash: hashToken('token-untrusted-privacy'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
    trustLevel: 'untrusted',
  });
  const board = new Switchboard({
    store,
    circuit: DEFAULT_CIRCUIT,
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1',
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-privacy',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, { host: '127.0.0.1', port: 0, adminToken: 'admin-token-privacy', demo: false });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'privacy-test', version: '0.0.1' });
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

describe('privacy shield egress', () => {
  it('leaves content unchanged while Privacy Shield is off', async () => {
    const { base, board } = await boot();
    await board.postMessage('local-bot', { body: 'secret mail ops@example.com' });
    const cloud = await connect(base, 'token-cloud-privacy');
    const read = await cloud.callTool({ name: 'board_read', arguments: { channel: 'general' } });
    expect(toolText(read)).toContain('ops@example.com');
  });

  it('redacts cloud bot reads and leaves local bot reads intact', async () => {
    const { base, board, store } = await boot();
    store.setPrivacySettings({ enabled: true });
    await board.postMessage('local-bot', { body: 'reach me at ops@example.com or 0912-345-678' });
    await board.setMemory('local-bot', { key: 'note', value: 'card 4111111111111111', namespace: 'shared' });

    const cloud = await connect(base, 'token-cloud-privacy');
    const local = await connect(base, 'token-local-privacy');
    const cloudRead = toolText(await cloud.callTool({ name: 'board_read', arguments: { channel: 'general' } }));
    const localRead = toolText(await local.callTool({ name: 'board_read', arguments: { channel: 'general' } }));
    expect(cloudRead).toContain('[REDACTED:EMAIL#');
    expect(cloudRead).not.toContain('ops@example.com');
    expect(localRead).toContain('ops@example.com');

    const cloudMem = toolText(await cloud.callTool({ name: 'memory_get', arguments: { key: 'note' } }));
    const localMem = toolText(await local.callTool({ name: 'memory_get', arguments: { key: 'note' } }));
    expect(cloudMem).toContain('[REDACTED:CARD#');
    expect(localMem).toContain('4111111111111111');

    const status = toolText(await cloud.callTool({ name: 'privacy_status', arguments: {} }));
    expect(status).toContain('cloud');
    expect(status).toContain('content_may_be_redacted');
    expect(status).not.toContain('api_key');
  });

  it('strips unpinned memory for untrusted bots and records counts without values', async () => {
    const { base, board, store } = await boot();
    store.setPrivacySettings({ enabled: true });
    await board.setMemory('local-bot', { key: 'secret-note', value: 'internal body', namespace: 'shared' });
    await board.setMemory('local-bot', { key: 'public-note', value: 'pinned body', namespace: 'shared', pinned: true });
    const untrusted = await connect(base, 'token-untrusted-privacy');
    const hidden = toolText(await untrusted.callTool({ name: 'memory_get', arguments: { key: 'secret-note' } }));
    const pinned = toolText(await untrusted.callTool({ name: 'memory_get', arguments: { key: 'public-note' } }));
    expect(hidden).toContain('[REDACTED:MEMORY#');
    expect(hidden).not.toContain('internal body');
    expect(pinned).toContain('pinned body');

    const audit = await fetch(`${base}/api/admin/audit?event=privacy_redact`, {
      headers: { 'x-admin-token': 'admin-token-privacy' },
    });
    const body = (await audit.json()) as { events: { detail: Record<string, unknown> }[] };
    expect(body.events.length).toBeGreaterThan(0);
    const blob = JSON.stringify(body);
    expect(blob).not.toContain('internal body');
    expect(blob).not.toContain('ops@example.com');
  });

  it('lets an admin preview text and rejects a nested-quantifier regex', async () => {
    const { base } = await boot();
    const preview = await fetch(`${base}/api/admin/privacy/preview`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-privacy' },
      body: JSON.stringify({ text: 'mail ops@example.com' }),
    });
    expect(preview.status).toBe(200);
    const shown = (await preview.json()) as { text: string };
    expect(shown.text).toContain('[REDACTED:EMAIL#');

    const bad = await fetch(`${base}/api/admin/privacy`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-privacy' },
      body: JSON.stringify({
        customPatterns: [{ id: 'bad', kind: 'regex', value: '(a+)+$', enabled: true }],
      }),
    });
    expect(bad.status).toBe(400);
  });
});
