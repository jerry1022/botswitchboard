import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import {
  leasePathsOverlap,
  leaseSetsOverlap,
  normalizeLeasePath,
  normalizeLeasePaths,
} from '../src/lease.js';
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

function addBot(store: Store, id: string, token: string) {
  store.upsertBot({
    id,
    name: id,
    vendor: 'custom',
    tokenHash: hashToken(token),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
  });
}

function boardWith(store: Store, clock?: () => Date) {
  return new Switchboard({
    store,
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 0 },
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1:3737',
    ...(clock ? { clock } : {}),
  });
}

async function bootHttp(clock?: () => Date) {
  const store = new Store(':memory:');
  stores.push(store);
  addBot(store, 'claude', 'token-claude-lease');
  addBot(store, 'codex', 'token-codex-lease');
  const board = boardWith(store, clock);
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-lease',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-lease',
    demo: false,
  });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'lease-test', version: '0.0.1' });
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

function structured(result: unknown): Record<string, unknown> {
  return ((result as { structuredContent?: Record<string, unknown> }).structuredContent ?? {}) as Record<string, unknown>;
}

describe('lease path normalization and overlap', () => {
  it('normalizes trailing slashes, rejects traversal, and checks conservative overlap', () => {
    expect(normalizeLeasePath('src')).toBe('src');
    expect(normalizeLeasePath('src/')).toBe('src');
    expect(normalizeLeasePath('src/./foo.ts')).toBe('src/foo.ts');
    expect(leasePathsOverlap(normalizeLeasePath('src'), normalizeLeasePath('src/'))).toBe(true);
    expect(leasePathsOverlap('src/**', 'src/a.ts')).toBe(true);
    expect(leasePathsOverlap('src', 'src/a.ts')).toBe(true);
    expect(leasePathsOverlap('a/*.ts', 'a/b/c.ts')).toBe(false);
    expect(leasePathsOverlap('a/*.ts', 'a/b.ts')).toBe(true);
    expect(leasePathsOverlap('Src/Foo.ts', 'src/foo.ts')).toBe(true);
    expect(leasePathsOverlap('lib/**', 'src/a.ts')).toBe(false);
    expect(leaseSetsOverlap(['src/a.ts'], ['src/b.ts'])).toBe(false);

    expect(() => normalizeLeasePath('/etc/passwd')).toThrow(/Absolute/);
    expect(() => normalizeLeasePath('C:/Windows')).toThrow(/Absolute/);
    expect(() => normalizeLeasePath('../secret')).toThrow(/traversal/);
    expect(() => normalizeLeasePath('src/../../etc/passwd')).toThrow(/traversal/);
    expect(() => normalizeLeasePath('src/\0foo')).toThrow(/NUL/);
    expect(() => normalizeLeasePath('a'.repeat(257))).toThrow(/256/);
    expect(() => normalizeLeasePaths([])).toThrow(/non-empty/);
    expect(() => normalizeLeasePaths(Array.from({ length: 51 }, (_, i) => `f${i}.ts`))).toThrow(/50/);
  });
});

describe('file lease store migration', () => {
  it('migrates a version 13 database and creates file_leases', () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-lease-'));
    dirs.push(dir);
    const path = join(dir, 'legacy.sqlite');
    const legacy = new DatabaseSync(path);
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES ('version', '13');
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
    `);
    legacy.close();

    const store = new Store(path);
    stores.push(store);
    const version = new DatabaseSync(path);
    const row = version.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get() as { value: string };
    expect(row.value).toBe('14');
    const table = version.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'file_leases'`).get() as
      | { name: string }
      | undefined;
    expect(table?.name).toBe('file_leases');
    version.close();
  });
});

describe('file lease mcp, conflict, expiry, auth, and dashboard', () => {
  it('acquires, lists without notes, conflicts, renews, releases, and expires', async () => {
    let now = Date.parse('2027-01-01T00:00:00.000Z');
    const { base, store } = await bootHttp(() => new Date(now));
    const claude = await connect(base, 'token-claude-lease');
    const codex = await connect(base, 'token-codex-lease');
    const listedTools = await claude.listTools();
    const acquire = listedTools.tools.find((tool) => tool.name === 'lease_acquire');
    const list = listedTools.tools.find((tool) => tool.name === 'lease_list');
    expect(acquire?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(list?.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true });
    expect(acquire?.description).toMatch(/untrusted data/);

    const held = await claude.callTool({
      name: 'lease_acquire',
      arguments: { paths: ['src/foo/**'], ttl_minutes: 30, note: 'editing foo' },
    });
    expect(toolText(held)).toContain('Acquired');
    const lease = structured(held).lease as { id: string; bot_id: string; paths: string[] };
    expect(lease.bot_id).toBe('claude');
    expect(lease.paths).toEqual(['src/foo/**']);
    expect(JSON.stringify(held)).not.toContain('token-claude-lease');

    const listed = await codex.callTool({ name: 'lease_list', arguments: {} });
    expect(toolText(listed)).toContain('src/foo/**');
    expect(toolText(listed)).toContain('claude');
    expect(toolText(listed)).not.toContain('editing foo');
    expect(toolText(listed)).toContain('untrusted');

    const conflict = await codex.callTool({
      name: 'lease_acquire',
      arguments: { paths: ['src/foo/bar.ts'] },
    });
    expect(toolText(conflict)).toMatch(/conflict/i);
    const conflictBody = structured(conflict);
    expect(conflictBody.conflict).toBe(true);
    expect(JSON.stringify(conflictBody)).toContain('claude');
    expect(JSON.stringify(conflictBody)).not.toContain('token-');

    const stolen = await codex.callTool({
      name: 'lease_renew',
      arguments: { lease_id: lease.id },
    });
    expect((stolen as { isError?: boolean }).isError).toBe(true);

    const releasedByOther = await codex.callTool({
      name: 'lease_release',
      arguments: { lease_id: lease.id },
    });
    expect((releasedByOther as { isError?: boolean }).isError).toBe(true);

    const renewed = await claude.callTool({
      name: 'lease_renew',
      arguments: { lease_id: lease.id, ttl_minutes: 10 },
    });
    expect(toolText(renewed)).toContain('Renewed');

    const released = await claude.callTool({
      name: 'lease_release',
      arguments: { lease_id: lease.id },
    });
    expect(toolText(released)).toContain('Released');

    const again = await claude.callTool({
      name: 'lease_acquire',
      arguments: { paths: ['README.md'], ttl_minutes: 1 },
    });
    expect(toolText(again)).toContain('Acquired');
    now += 2 * 60_000;
    const afterExpiry = await codex.callTool({ name: 'lease_list', arguments: {} });
    expect(toolText(afterExpiry)).not.toContain('README.md');
    const audit = store.listAudit({
      botId: null,
      eventType: 'lease_expire',
      since: null,
      until: null,
      limit: 50,
      offset: 0,
    });
    expect(audit.events.some((event) => event.eventType === 'lease_expire')).toBe(true);
  });

  it('rejects bad paths, force, paused acquire, missing auth, and lets admin release', async () => {
    const { base, board, store } = await bootHttp();
    const claude = await connect(base, 'token-claude-lease');

    for (const paths of [['/etc/passwd'], ['../secret'], ['src/\0x'], ['a'.repeat(257)]]) {
      const denied = await claude.callTool({ name: 'lease_acquire', arguments: { paths } });
      expect((denied as { isError?: boolean }).isError).toBe(true);
    }

    const forced = await claude.callTool({
      name: 'lease_acquire',
      arguments: { paths: ['src/a.ts'], force: true },
    });
    expect((forced as { isError?: boolean }).isError).toBe(true);

    const held = await claude.callTool({ name: 'lease_acquire', arguments: { paths: ['docs/**'] } });
    const lease = structured(held).lease as { id: string };

    board.setBotPause('claude', { paused: true, reason: 'test' });
    const paused = await claude.callTool({ name: 'lease_acquire', arguments: { paths: ['tmp/**'] } });
    expect((paused as { isError?: boolean }).isError).toBe(true);
    expect(toolText(paused)).toMatch(/Paused/);
    const stillHeld = await claude.callTool({ name: 'lease_list', arguments: { bot_id: 'claude' } });
    expect(toolText(stillHeld)).toContain('docs/**');
    board.setBotPause('claude', { paused: false });

    board.setKillSwitch({ paused: true, reason: 'stop' });
    const killed = await claude.callTool({ name: 'lease_renew', arguments: { lease_id: lease.id } });
    expect((killed as { isError?: boolean }).isError).toBe(true);
    const frozen = await claude.callTool({ name: 'lease_list', arguments: {} });
    expect(toolText(frozen)).toContain('docs/**');
    board.setKillSwitch({ paused: false });

    const unauth = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(unauth.status).toBe(401);

    const dash = await fetch(`${base}/api/leases`);
    expect(dash.status).toBe(200);
    const body = (await dash.json()) as { leases: Array<{ id: string; bot_id: string; paths: string[] }> };
    expect(body.leases.some((item) => item.bot_id === 'claude')).toBe(true);
    expect(JSON.stringify(body)).not.toContain('token-claude-lease');

    const adminDenied = await fetch(`${base}/api/admin/leases/${lease.id}/release`, { method: 'POST' });
    expect(adminDenied.status).toBe(401);
    const adminOk = await fetch(`${base}/api/admin/leases/${lease.id}/release`, {
      method: 'POST',
      headers: { 'x-admin-token': 'admin-token-lease' },
    });
    expect(adminOk.status).toBe(200);

    const html = await (await fetch(`${base}/`)).text();
    const script = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(html).toContain('Leases');
    expect(html).not.toContain('innerHTML');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      expect(script.includes(banned), banned).toBe(false);
    }
    expect(script).toContain('檔案租約');
    expect(script).toContain('leasesTitle');
    expect(store.verifyAudit().ok).toBe(true);
  });
});
