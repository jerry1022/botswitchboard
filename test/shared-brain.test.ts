import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

async function boot() {
  const store = new Store(':memory:');
  stores.push(store);
  const token = 'token-claude-brain';
  store.upsertBot({
    id: 'claude',
    name: 'Claude Code',
    vendor: 'anthropic',
    tokenHash: hashToken(token),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: 'brain-wake-secret',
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
    adminToken: 'admin-token-brain',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-brain',
    demo: false,
  });
  return { store, board, base: `http://127.0.0.1:${port}`, token, adminToken: 'admin-token-brain' };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'botswitchboard-brain-test', version: '0.0.1' });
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

describe('shared brain context docs and pinned memory', () => {
  it('lists, reads, and updates unlocked context docs and increments version', async () => {
    const { base, token } = await boot();
    const client = await connect(base, token);
    const listed = await client.callTool({ name: 'context_list', arguments: {} });
    expect(toolText(listed)).toContain('SOUL.md');
    expect(toolText(listed)).toContain('AGENTS.md');
    expect(toolText(listed)).not.toContain(token);

    const soul = await client.callTool({ name: 'context_get', arguments: { slug: 'SOUL.md' } });
    expect(toolText(soul)).toContain('Shared identity');
    const before = JSON.parse(toolText(soul).split('\n').slice(1).join('\n')) as {
      doc: { version: number; locked: boolean };
    };
    expect(before.doc.locked).toBe(false);

    const updated = await client.callTool({
      name: 'context_set',
      arguments: { slug: 'AGENTS.md', content: '# AGENTS.md\n\nUpdated by Claude Code for the review crew.\n' },
    });
    expect(toolText(updated)).toContain('Updated AGENTS.md');
    const after = await client.callTool({ name: 'context_get', arguments: { slug: 'AGENTS.md' } });
    expect(toolText(after)).toContain('Updated by Claude Code');
    const parsed = JSON.parse(toolText(after).split('\n').slice(1).join('\n')) as { doc: { version: number } };
    expect(parsed.doc.version).toBeGreaterThan(1);
  });

  it('rejects bot writes to a locked document and rejects path-traversal slugs', async () => {
    const { base, token, adminToken } = await boot();
    const locked = await fetch(`${base}/api/admin/context/SOUL.md`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ locked: true }),
    });
    expect(locked.status).toBe(200);
    expect(locked.headers.get('cache-control')).toBe('no-store');

    const client = await connect(base, token);
    const rejected = await client.callTool({
      name: 'context_set',
      arguments: { slug: 'SOUL.md', content: '# hijack\n' },
    });
    expect(toolText(rejected).toLowerCase()).toContain('locked');
    expect(toolText(rejected)).toContain('admin/human');

    const traversal = await client.callTool({
      name: 'context_get',
      arguments: { slug: '../SOUL.md' },
    });
    expect((traversal as { isError?: boolean }).isError).toBe(true);
    expect(toolText(traversal).toLowerCase()).toMatch(/slug|path/);

    const slash = await client.callTool({
      name: 'context_set',
      arguments: { slug: 'SOUL.md/../../etc/passwd', content: '# nope\n' },
    });
    expect((slash as { isError?: boolean }).isError).toBe(true);
  });

  it('protects admin context and memory writes, hides secrets, and exports markdown', async () => {
    const { base, token, adminToken } = await boot();
    const noAuth = await fetch(`${base}/api/admin/context/AGENTS.md`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '# stolen\n' }),
    });
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers.get('cache-control')).toBe('no-store');
    const noAuthBody = await noAuth.text();
    expect(noAuthBody).not.toContain(adminToken);
    expect(noAuthBody).not.toContain(token);
    expect(noAuthBody).not.toContain('brain-wake-secret');

    const saved = await fetch(`${base}/api/admin/context/AGENTS.md`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ content: '# AGENTS.md\n\nAdmin edit.\n', locked: false }),
    });
    expect(saved.status).toBe(200);
    expect(saved.headers.get('cache-control')).toBe('no-store');
    const savedText = await saved.text();
    expect(savedText).toContain('Admin edit');
    expect(savedText).not.toContain(adminToken);
    expect(savedText).not.toContain('tokenHash');

    const memoryDenied = await fetch(`${base}/api/admin/memory`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ actorId: 'claude', key: 'hero', value: 'one board' }),
    });
    expect(memoryDenied.status).toBe(401);
    expect(memoryDenied.headers.get('cache-control')).toBe('no-store');

    const memorySaved = await fetch(`${base}/api/admin/memory`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({
        actorId: 'claude',
        namespace: 'review',
        key: 'feature',
        value: 'RateLimit-Remaining',
        pinned: true,
      }),
    });
    expect(memorySaved.status).toBe(200);
    expect(memorySaved.headers.get('cache-control')).toBe('no-store');
    const memoryJson = (await memorySaved.json()) as { entry: { pinned: boolean } };
    expect(memoryJson.entry.pinned).toBe(true);

    const listed = await fetch(`${base}/api/context`);
    expect(listed.status).toBe(200);
    expect(listed.headers.get('cache-control')).toBe('no-store');
    const listedText = await listed.text();
    expect(listedText).toContain('SOUL.md');
    expect(listedText).not.toContain(adminToken);
    expect(listedText).not.toContain(token);

    const exported = await fetch(`${base}/api/export/MEMORY.md`);
    expect(exported.status).toBe(200);
    const markdown = await exported.text();
    expect(markdown).toContain('Managed by BotSwitchboard Shared Brain');
    expect(markdown).toContain('review/feature');
    expect(markdown).not.toContain(adminToken);

    const claudeExport = await fetch(`${base}/api/export/CLAUDE.md`);
    expect(await claudeExport.text()).toContain('SOUL.md');

    const deleted = await fetch(`${base}/api/admin/memory?namespace=review&key=feature`, {
      method: 'DELETE',
      headers: { 'x-admin-token': adminToken },
    });
    expect(deleted.status).toBe(200);
    expect(deleted.headers.get('cache-control')).toBe('no-store');
  });

  it('keeps memory_set backward compatible and sorts pinned entries first', async () => {
    const { base, token } = await boot();
    const client = await connect(base, token);
    await client.callTool({
      name: 'memory_set',
      arguments: { namespace: 'review', key: 'notes', value: 'unpinned note', format: 'text' },
    });
    await client.callTool({
      name: 'memory_set',
      arguments: { namespace: 'review', key: 'bug', value: 'pinned bug', format: 'text', pinned: true },
    });
    const found = await client.callTool({ name: 'memory_get', arguments: { namespace: 'review', key: 'notes' } });
    expect(toolText(found)).toContain('unpinned note');
    expect(toolText(found)).toContain('"pinned": false');

    const search = await client.callTool({ name: 'memory_search', arguments: { query: 'review', limit: 10 } });
    const payload = JSON.parse(toolText(search).split('\n').slice(1).join('\n')) as {
      entries: Array<{ key: string; pinned: boolean }>;
    };
    expect(payload.entries[0]?.key).toBe('bug');
    expect(payload.entries[0]?.pinned).toBe(true);

    await client.callTool({
      name: 'memory_set',
      arguments: { namespace: 'review', key: 'bug', value: 'pinned bug edited', format: 'text' },
    });
    const stillPinned = await client.callTool({ name: 'memory_get', arguments: { namespace: 'review', key: 'bug' } });
    expect(toolText(stillPinned)).toContain('"pinned": true');
  });

  it('migrates a legacy memory table that has no pinned column', () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-brain-'));
    dirs.push(dir);
    const path = join(dir, 'legacy.sqlite');
    const legacy = new DatabaseSync(path);
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES ('version', '2');
      CREATE TABLE bots (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        vendor TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        wake_mode TEXT NOT NULL,
        wake_url TEXT,
        wake_secret TEXT,
        wake_authorization TEXT,
        email TEXT,
        created_at TEXT NOT NULL,
        last_seen_at TEXT,
        enabled INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE memory (
        namespace TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        value_type TEXT NOT NULL,
        author_id TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (namespace, key)
      );
    `);
    legacy
      .prepare(
        `INSERT INTO bots (id, name, vendor, token_hash, wake_mode, created_at, enabled)
         VALUES ('claude', 'Claude Code', 'anthropic', ?, 'poll', ?, 1)`,
      )
      .run(hashToken('token-claude-brain'), new Date().toISOString());
    legacy
      .prepare(
        `INSERT INTO memory (namespace, key, value, value_type, author_id, updated_at)
         VALUES ('review', 'legacy', 'old row', 'text', 'claude', ?)`,
      )
      .run(new Date().toISOString());
    legacy.close();

    const store = new Store(path);
    stores.push(store);
    const entry = store.getMemory('review', 'legacy');
    expect(entry?.value).toBe('old row');
    expect(entry?.pinned).toBe(false);
    store.setMemory({
      namespace: 'review',
      key: 'legacy',
      value: 'old row',
      valueType: 'text',
      authorId: 'claude',
      updatedAt: new Date().toISOString(),
      pinned: true,
      stored: 'old row',
    });
    expect(store.getMemory('review', 'legacy')?.pinned).toBe(true);
    expect(store.getContextDoc('SOUL.md')?.slug).toBe('SOUL.md');
  });

  it('keeps dashboard Shared Brain rendering on safe DOM APIs', () => {
    const source = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    expect(html).toContain('Shared Brain');
    expect(source).toContain('共用大腦');
    expect(source).toContain('人類唯讀鎖');
    expect(source).toContain('/api/admin/context/');
    expect(source).toContain('/api/export/');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      expect(source.includes(banned), banned).toBe(false);
    }
  });
});
