import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT, LIMITS } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const clients: Client[] = [];

afterEach(async () => {
  while (clients.length) {
    const client = clients.pop();
    if (client) await client.close().catch(() => undefined);
  }
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
});

async function boot() {
  const store = new Store(':memory:');
  stores.push(store);
  const token = 'token-mcp-rate-limit';
  store.upsertBot({
    id: 'rate-bot',
    name: 'Rate Bot',
    vendor: 'custom',
    tokenHash: hashToken(token),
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
    publicUrl: 'http://127.0.0.1',
    demo: false,
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-mcp-rate',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-mcp-rate',
    demo: false,
  });
  return { base: `http://127.0.0.1:${port}`, token };
}

async function exhaustMcpBudget(base: string): Promise<void> {
  for (let i = 0; i < LIMITS.mcpPerMinute; i += 1) {
    const response = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(response.status).toBe(401);
  }
}

describe('MCP rate limiting', () => {
  it('returns 429 with Cache-Control no-store after the per-minute budget', async () => {
    const { base } = await boot();
    await exhaustMcpBudget(base);
    const limited = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('cache-control')).toBe('no-store');
    expect(await limited.json()).toMatchObject({ error: 'rate_limited' });
  });

  it('shares the budget across GET and DELETE and leaves OPTIONS unlimited', async () => {
    const { base, token } = await boot();
    await exhaustMcpBudget(base);

    const getLimited = await fetch(`${base}/mcp`, {
      method: 'GET',
      headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' },
    });
    expect(getLimited.status).toBe(429);
    expect(getLimited.headers.get('cache-control')).toBe('no-store');

    const deleteLimited = await fetch(`${base}/mcp`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(deleteLimited.status).toBe(429);
    expect(deleteLimited.headers.get('cache-control')).toBe('no-store');

    const options = await fetch(`${base}/mcp`, { method: 'OPTIONS' });
    expect(options.status).toBe(204);
  });

  it('still accepts a Streamable HTTP session, proxied MCP, and stays under the budget', async () => {
    const { base, token } = await boot();
    const proxy = { 'x-forwarded-for': '203.0.113.10', 'x-forwarded-host': 'tunnel.example' };
    const proxied = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        ...proxy,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'rate-test', version: '0.0.1' } },
      }),
    });
    expect(proxied.status).toBe(200);

    const client = new Client({ name: 'mcp-rate-limit-test', version: '0.0.1' });
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);
    clients.push(client);
    const roster = await client.callTool({ name: 'bot_roster', arguments: {} });
    const text = ((roster as { content?: { text?: string }[] }).content ?? []).map((block) => block.text ?? '').join('\n');
    expect(text).toContain('rate-bot');
    expect(text).not.toContain(token);
  });
});
