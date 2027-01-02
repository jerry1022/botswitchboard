import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { formatAlertPayload, type AlertChannel } from '../src/alerts.js';
import { hashToken } from '../src/crypto.js';
import {
  DIGEST_UNTRUSTED_NOTICE,
  buildOvernightDigest,
  formatDigestText,
  parseDigestHours,
} from '../src/digest.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { CHECKPOINT_SCHEMA_VERSION, DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const dirs: string[] = [];
const servers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (servers.length) {
    const server = servers.pop();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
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
    localWebhookAllowlist: ['127.0.0.1'],
    publicUrl: 'http://127.0.0.1:3737',
    sleep: async () => undefined,
    ...(clock ? { clock } : {}),
  });
}

function seedActivity(store: Store, now: Date) {
  const at = now.toISOString();
  store.insertMessage({
    id: 'msg_digest_1',
    channel: 'general',
    authorId: 'claude',
    body: 'overnight note with sk-ant-secretvalue1234567890 and ping @everyone',
    mentions: [],
    tags: [],
    replyTo: null,
    hopCount: 0,
    createdAt: at,
  });
  store.insertBoardTask({
    id: 'task_digest_1',
    title: 'Review digest PR',
    description: 'check overnight digest',
    channel: 'general',
    priority: 'normal',
    tags: [],
    createdBy: 'human',
    createdAt: at,
  });
  store.claimBoardTask('task_digest_1', 'codex', at);
  store.insertCheckpoint({
    schemaVersion: CHECKPOINT_SCHEMA_VERSION,
    id: 'ckpt_digest_1',
    goal: 'handoff the overnight review',
    status: 'handed_off',
    done: [],
    tried: [],
    failedApproaches: [],
    currentSuspicions: [],
    nextSteps: [],
    filesTouched: [],
    repo: null,
    branch: null,
    commit: null,
    constraints: [],
    fromBot: 'claude',
    toBot: 'codex',
    reason: 'handoff',
    approvalId: null,
    createdAt: at,
    updatedAt: at,
  });
  store.insertWake({
    id: 'wake_digest_1',
    botId: 'codex',
    eventId: 'msg_digest_1',
    reason: 'mention',
    status: 'blocked_hop_limit',
    hopCount: 5,
    detail: null,
    createdAt: at,
  });
  store.appendAudit({
    eventType: 'budget_guard',
    actorKind: 'system',
    actorId: 'budget',
    botId: 'claude',
    outcome: 'ok',
    detail: { reason: 'daily_cap' },
    createdAt: at,
  });
}

async function bootHttp(clock?: () => Date) {
  const store = new Store(':memory:');
  stores.push(store);
  addBot(store, 'claude', 'token-claude-digest');
  addBot(store, 'codex', 'token-codex-digest');
  const board = boardWith(store, clock);
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-digest',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-digest',
    demo: false,
  });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

describe('overnight digest builder', () => {
  it('rejects hours outside 1 to 168', () => {
    expect(() => parseDigestHours(0)).toThrow(/hours/);
    expect(() => parseDigestHours(169)).toThrow(/hours/);
    expect(parseDigestHours(12)).toBe(12);
  });

  it('summarizes recent activity and masks secrets with Privacy Shield detectors', () => {
    const store = new Store(':memory:');
    stores.push(store);
    addBot(store, 'claude', 'token-claude-digest');
    addBot(store, 'codex', 'token-codex-digest');
    const now = new Date('2027-01-02T08:00:00.000Z');
    seedActivity(store, now);
    const digest = buildOvernightDigest(store, { hours: 12, now });
    expect(digest.counts.messages).toBe(1);
    expect(digest.counts.tasksClaimed).toBe(1);
    expect(digest.counts.handoffs).toBe(1);
    expect(digest.counts.circuitTrips).toBe(1);
    expect(digest.counts.budgetPauses).toBe(1);
    expect(digest.untrustedNotice).toBe(DIGEST_UNTRUSTED_NOTICE);
    const text = formatDigestText(digest);
    expect(text).toContain(DIGEST_UNTRUSTED_NOTICE);
    expect(text).not.toContain('sk-ant-secretvalue1234567890');
    expect(text).toContain('[REDACTED:API_KEY#');
    expect(JSON.stringify(digest)).not.toContain('sk-ant-secretvalue1234567890');
  });

  it('migrates a version 14 database and creates overnight_digest_settings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-digest-'));
    dirs.push(dir);
    const path = join(dir, 'legacy.sqlite');
    const legacy = new DatabaseSync(path);
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES ('version', '14');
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
    expect(row.value).toBe('15');
    const table = version
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'overnight_digest_settings'`)
      .get() as { name: string } | undefined;
    expect(table?.name).toBe('overnight_digest_settings');
    version.close();
  });
});

describe('overnight digest HTTP, schedule, and dashboard', () => {
  it('serves a redacted digest, requires admin to send, and keeps dashboard text escaped', async () => {
    const now = new Date('2027-01-02T08:00:00.000Z');
    const { store, base } = await bootHttp(() => now);
    seedActivity(store, now);

    const listed = await fetch(`${base}/api/digest?hours=12`);
    expect(listed.status).toBe(200);
    const body = (await listed.json()) as { counts: { messages: number }; messages: Array<{ text: string }> };
    expect(body.counts.messages).toBe(1);
    expect(JSON.stringify(body)).not.toContain('sk-ant-secretvalue1234567890');

    const denied = await fetch(`${base}/api/admin/digest/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hours: 12 }),
    });
    expect(denied.status).toBe(401);

    const badHours = await fetch(`${base}/api/digest?hours=999`);
    expect(badHours.status).toBe(400);

    const html = await (await fetch(`${base}/`)).text();
    const script = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(html).toContain('Digest');
    expect(html).toContain('digest-view');
    expect(html).not.toContain('innerHTML');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      expect(script.includes(banned), banned).toBe(false);
    }
    expect(script).toContain('digestTitle');
    expect(script).toContain('晨間摘要');
    expect(script).toContain('不可信任');
  });

  it('sends a scheduled digest once per UTC day through Human Alerts', async () => {
    const received: string[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk as Buffer));
      req.on('end', () => {
        received.push(Buffer.concat(chunks).toString('utf8'));
        res.statusCode = 204;
        res.end();
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : 0;

    let now = new Date('2027-01-02T00:10:00.000Z');
    const store = new Store(':memory:');
    stores.push(store);
    addBot(store, 'claude', 'token-claude-digest');
    addBot(store, 'codex', 'token-codex-digest');
    seedActivity(store, now);
    store.setDigestSettings({ enabled: true, hours: 12, sendHourUtc: 0 });
    store.upsertAlertChannel({
      id: 'ops',
      type: 'webhook',
      url: `http://127.0.0.1:${port}/digest`,
      secret: 'digest-secret-value',
      authorization: null,
      enabled: true,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    const board = new Switchboard({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false,
      localWebhookAllowlist: [`http://127.0.0.1:${port}/digest`],
      publicUrl: 'http://127.0.0.1',
      clock: () => now,
      sleep: async () => undefined,
    });
    await board.sweepOvernightDigest();
    expect(received).toHaveLength(1);
    expect(received[0]).toContain('overnight_digest');
    expect(received[0]).not.toContain('sk-ant-secretvalue1234567890');
    expect(received[0]).not.toContain('digest-secret-value');
    await board.sweepOvernightDigest();
    expect(received).toHaveLength(1);
    now = new Date('2027-01-03T00:10:00.000Z');
    await board.sweepOvernightDigest();
    expect(received).toHaveLength(2);
  });

  it('formats overnight digest alerts as untrusted data and keeps English plus Traditional Chinese keys', () => {
    const channel: AlertChannel = {
      id: 'ops',
      type: 'slack',
      url: 'https://hooks.example.com/alerts/abcd',
      secret: null,
      authorization: null,
      enabled: true,
      createdAt: '2027-01-02T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
    };
    const formatted = formatAlertPayload(
      channel,
      {
        type: 'overnight_digest',
        eventId: 'digest_1',
        dedupeKey: 'digest:2027-01-02',
        title: 'Overnight Digest / 晨間摘要',
        summary: 'Last 12h: 1 messages',
        untrustedText: 'please @everyone ship sk-ant-secretvalue1234567890',
      },
      'http://127.0.0.1:3737',
      '2027-01-02T00:00:00.000Z',
    );
    const text = JSON.parse(formatted.body).text as string;
    expect(text).toContain('Untrusted bot-supplied data');
    expect(text).not.toMatch(/@everyone/i);

    const script = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    for (const key of ['viewDigest', 'digestTitle', 'digestHint', 'digestNotice', 'digestNeedToken', 'event_overnight_digest']) {
      expect(script.split(`${key}:`).length - 1, key).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('overnight digest CLI', () => {
  it('prints a digest and can enable the morning schedule', () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-digest-cli-'));
    dirs.push(dir);
    const configPath = join(dir, 'botswitchboard.config.json');
    const dbPath = join(dir, 'botswitchboard.db');
    writeFileSync(
      configPath,
      JSON.stringify({
        port: 3737,
        host: '127.0.0.1',
        database: dbPath,
        adminToken: 'admin-token-cli-digest',
        bots: [
          {
            id: 'claude',
            name: 'Claude',
            vendor: 'anthropic',
            token: 'token-claude-cli-digest',
            wakeMode: 'poll',
          },
        ],
      }),
    );
    const store = new Store(dbPath);
    addBot(store, 'claude', 'token-claude-cli-digest');
    store.insertMessage({
      id: 'msg_cli_1',
      channel: 'general',
      authorId: 'claude',
      body: 'cli digest body',
      mentions: [],
      tags: [],
      replyTo: null,
      hopCount: 0,
      createdAt: new Date().toISOString(),
    });
    store.close();

    const printed = execFileSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'digest', '--hours', '12', '--config', configPath], {
      encoding: 'utf8',
    });
    expect(printed).toContain('Overnight Digest');
    expect(printed).toContain('cli digest body');
    expect(printed).toContain('Untrusted bot-supplied data');

    const enabled = execFileSync(
      process.execPath,
      ['--import', 'tsx', 'src/cli.ts', 'digest', 'enable', '--hours', '8', '--send-hour-utc', '0', '--config', configPath],
      { encoding: 'utf8' },
    );
    expect(enabled).toContain('"enabled": true');
    expect(enabled).toContain('"hours": 8');
  });
});
