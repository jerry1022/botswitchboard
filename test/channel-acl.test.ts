import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { pkceS256Challenge } from '../src/oauth.js';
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

function addBot(
  store: Store,
  id: string,
  token: string,
  wake?: { url: string; secret: string },
) {
  store.upsertBot({
    id,
    name: id,
    vendor: 'custom',
    tokenHash: hashToken(token),
    wakeMode: wake ? 'webhook' : 'poll',
    wakeUrl: wake?.url ?? null,
    wakeSecret: wake?.secret ?? null,
    wakeAuthorization: null,
    email: null,
  });
}

async function boot(options?: { posts?: string[] }) {
  const store = new Store(':memory:');
  stores.push(store);
  addBot(store, 'writer', 'token-writer-acl');
  addBot(store, 'reader', 'token-reader-acl');
  addBot(store, 'outsider', 'token-outsider-acl');
  addBot(store, 'hook-bot', 'token-hook-acl', {
    url: 'https://hooks.example.com/hook-bot',
    secret: 'wake-secret-hook',
  });
  const board = new Switchboard({
    store,
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 0 },
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1',
    demo: false,
    resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
    post: async (input) => {
      options?.posts?.push(input.body);
      return { status: 204 };
    },
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-acl',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-acl',
    demo: false,
  });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'botswitchboard-acl-test', version: '0.0.1' });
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

function restrictSecrets(board: Switchboard) {
  return board.setChannelAccess('secrets', {
    mode: 'restricted',
    members: [
      { botId: 'writer', access: 'write' },
      { botId: 'reader', access: 'read' },
    ],
  });
}

describe('channel access defaults and store', () => {
  it('keeps existing channels open so every bot can still read and write', async () => {
    const { board } = await boot();
    await board.postMessage('writer', { channel: 'general', body: 'hello open board' });
    const read = await board.readBoard('outsider', { channel: 'general' });
    expect(read.messages.map((message) => message.body)).toEqual(['hello open board']);
    const listed = await board.listBoardChannels('outsider');
    expect(listed.channels).toContain('general');
    expect(board.listChannelAccess().find((entry) => entry.channel === 'general')?.mode).toBe('open');
  });

  it('migrates a version 8 database and leaves prior messages readable', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-acl-'));
    dirs.push(dir);
    const path = join(dir, 'legacy.sqlite');
    const legacy = new DatabaseSync(path);
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES ('version', '8');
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
      CREATE TABLE messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        channel TEXT NOT NULL,
        author_id TEXT NOT NULL,
        body TEXT NOT NULL,
        mentions TEXT NOT NULL,
        tags TEXT NOT NULL,
        reply_to TEXT,
        hop_count INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    legacy
      .prepare(
        `INSERT INTO bots (id, name, vendor, token_hash, wake_mode, created_at, enabled)
         VALUES ('writer', 'writer', 'custom', ?, 'poll', ?, 1)`,
      )
      .run(hashToken('token-writer-acl'), new Date().toISOString());
    legacy
      .prepare(
        `INSERT INTO messages (id, channel, author_id, body, mentions, tags, hop_count, created_at)
         VALUES ('msg_legacy', 'general', 'writer', 'kept from v8', '[]', '[]', 1, ?)`,
      )
      .run(new Date().toISOString());
    legacy.close();

    const store = new Store(path);
    stores.push(store);
    expect(store.getMessage('msg_legacy')?.body).toBe('kept from v8');
    expect(store.getChannelAcl('general')).toBeNull();
    const version = new DatabaseSync(path);
    const row = version.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get() as { value: string };
    expect(row.value).toBe('12');
    version.close();
  });
});

describe('restricted channel enforcement', () => {
  it('denies reads without leaking bodies, counts, or titles, and denies writes', async () => {
    const { board } = await boot();
    restrictSecrets(board);
    await board.postMessage('writer', { channel: 'secrets', body: 'classified-token-material' });

    const denied = await board.readBoard('outsider', { channel: 'secrets' });
    expect(denied.messages).toEqual([]);
    expect(JSON.stringify(denied)).not.toContain('classified-token-material');
    expect(denied.readCursor).toBeNull();

    const listed = await board.listBoardChannels('outsider');
    expect(listed.channels).not.toContain('secrets');
    expect(JSON.stringify(listed)).not.toContain('classified-token-material');

    await expect(board.postMessage('outsider', { channel: 'secrets', body: 'inject' })).rejects.toMatchObject({
      code: 'channel_denied',
    });
    await expect(board.postMessage('reader', { channel: 'secrets', body: 'reader write' })).rejects.toMatchObject({
      code: 'channel_denied',
    });

    const allowed = await board.readBoard('reader', { channel: 'secrets' });
    expect(allowed.messages.map((message) => message.body)).toEqual(['classified-token-material']);
    const writerList = await board.listBoardChannels('writer');
    expect(writerList.channels).toContain('secrets');
  });

  it('does not wake a mentioned bot that cannot read the channel, and omits the body from any wake payload', async () => {
    const posts: string[] = [];
    const { board, store } = await boot({ posts });
    restrictSecrets(board);
    const posted = await board.postMessage('writer', {
      channel: 'secrets',
      body: 'wake-secret-body',
      mentions: ['hook-bot', 'reader'],
    });
    expect(posted.skippedMentions).toContain('hook-bot');
    expect(posts.join('\n')).not.toContain('wake-secret-body');
    expect(store.listWakes(10).some((wake) => wake.botId === 'hook-bot' && wake.status === 'sent')).toBe(false);
  });

  it('keeps checkpoint handoff from becoming a board-read path for restricted bodies', async () => {
    const { board } = await boot();
    restrictSecrets(board);
    await board.postMessage('writer', { channel: 'secrets', body: 'checkpoint-should-not-see-this' });
    const saved = await board.saveCheckpoint('outsider', {
      goal: 'handoff without board access',
      reason: 'handoff',
    });
    const listed = await board.listCheckpoints('outsider', {});
    const got = await board.getCheckpoint('outsider', saved.id, 'json');
    expect(JSON.stringify(listed)).not.toContain('checkpoint-should-not-see-this');
    expect(JSON.stringify(got)).not.toContain('checkpoint-should-not-see-this');
    const exported = board.exportDocument('MEMORY.md');
    expect(exported.body).not.toContain('checkpoint-should-not-see-this');
  });
});

describe('channel access http paths', () => {
  it('enforces ACL on MCP, inbound webhook, overview dashboard, and admin mutation', async () => {
    const { board, base } = await boot();
    restrictSecrets(board);
    await board.postMessage('writer', { channel: 'secrets', body: 'dashboard-visible-secret' });

    const outsider = await connect(base, 'token-outsider-acl');
    const read = await outsider.callTool({ name: 'board_read', arguments: { channel: 'secrets' } });
    expect(toolText(read)).not.toContain('dashboard-visible-secret');
    const channels = await outsider.callTool({ name: 'board_channels', arguments: {} });
    expect(toolText(channels)).not.toContain('secrets');
    const post = await outsider.callTool({
      name: 'board_post',
      arguments: { channel: 'secrets', body: 'nope' },
    });
    expect(toolText(post)).toMatch(/Cannot post to this channel|channel_denied|Internal error|error/i);

    const inbound = await fetch(`${base}/api/webhooks/inbound/outsider`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer token-outsider-acl' },
      body: JSON.stringify({ type: 'message', channel: 'secrets', body: 'webhook inject' }),
    });
    expect(inbound.status).toBe(403);
    expect(await inbound.text()).not.toContain('dashboard-visible-secret');

    const overview = await fetch(`${base}/api/overview`);
    const overviewBody = (await overview.json()) as { messages: Array<{ body: string }>; channels: string[] };
    expect(overviewBody.channels).toContain('secrets');
    expect(overviewBody.messages.some((message) => message.body === 'dashboard-visible-secret')).toBe(true);

    const noAdmin = await fetch(`${base}/api/admin/channels/secrets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'open', members: [] }),
    });
    expect(noAdmin.status).toBe(401);

    const botAdmin = await fetch(`${base}/api/admin/channels`, {
      headers: { authorization: 'Bearer token-outsider-acl' },
    });
    expect(botAdmin.status).toBe(401);

    const saved = await fetch(`${base}/api/admin/channels/secrets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-acl' },
      body: JSON.stringify({
        mode: 'restricted',
        members: [{ botId: 'writer', access: 'write' }],
      }),
    });
    expect(saved.status).toBe(200);
    expect(saved.headers.get('cache-control')).toBe('no-store');

    const extra = await fetch(`${base}/api/admin/channels/secrets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-acl' },
      body: JSON.stringify({ mode: 'restricted', members: [], extra: true }),
    });
    expect(extra.status).toBe(400);

    const audit = await fetch(`${base}/api/admin/audit?event=channel_acl`, {
      headers: { 'x-admin-token': 'admin-token-acl' },
    });
    const auditBody = (await audit.json()) as { events: Array<{ eventType: string; detail: { channel?: string } }> };
    expect(auditBody.events.some((event) => event.eventType === 'channel_acl' && event.detail.channel === 'secrets')).toBe(
      true,
    );
    expect(JSON.stringify(auditBody)).not.toContain('dashboard-visible-secret');
    expect(JSON.stringify(auditBody)).not.toContain('admin-token-acl');
  });

  it('enforces restricted reads for an OAuth-connected MCP client', async () => {
    const { board, base } = await boot();
    restrictSecrets(board);
    await board.postMessage('writer', { channel: 'secrets', body: 'oauth-must-not-read' });

    const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
    const registered = await fetch(`${base}/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'ChatGPT Connector',
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: 'none',
      }),
    });
    const client = (await registered.json()) as { client_id: string };
    const verifier = randomBytes(32).toString('base64url');
    const challenge = pkceS256Challenge(verifier);
    const authorizeUrl = new URL(`${base}/oauth/authorize`);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('client_id', client.client_id);
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('code_challenge', challenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    authorizeUrl.searchParams.set('state', 'acl-oauth');
    authorizeUrl.searchParams.set('resource', 'http://127.0.0.1/mcp');
    const page = await fetch(authorizeUrl);
    const html = await page.text();
    const hidden = (name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(html)?.[1] ?? '';
    const posted = await fetch(`${base}/oauth/authorize`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        response_type: 'code',
        client_id: hidden('client_id') || client.client_id,
        redirect_uri: hidden('redirect_uri') || redirectUri,
        state: hidden('state') || 'acl-oauth',
        code_challenge: hidden('code_challenge') || challenge,
        code_challenge_method: 'S256',
        resource: hidden('resource') || 'http://127.0.0.1/mcp',
        scope: 'mcp',
        csrf: hidden('csrf'),
        bot_id: 'outsider',
        admin_token: 'admin-token-acl',
        decision: 'approve',
      }),
      redirect: 'manual',
    });
    const location = posted.headers.get('location') ?? '';
    const code = new URL(location).searchParams.get('code') ?? '';
    const tokenResponse = await fetch(`${base}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: client.client_id,
        code_verifier: verifier,
      }),
    });
    const tokens = (await tokenResponse.json()) as { access_token: string };
    const oauthClient = await connect(base, tokens.access_token);
    const read = await oauthClient.callTool({ name: 'board_read', arguments: { channel: 'secrets' } });
    expect(toolText(read)).not.toContain('oauth-must-not-read');
    const listed = await oauthClient.callTool({ name: 'board_channels', arguments: {} });
    expect(toolText(listed)).not.toContain('secrets');
  });
});
