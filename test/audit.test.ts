import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUDIT_GENESIS_HASH,
  auditEventsToCsv,
  auditExportJsonl,
  csvCell,
  loadOrCreateAuditHmacKey,
  parseAuditJsonl,
  sanitizeAuditDetail,
  verifyAuditChain,
  type AuditEvent,
} from '../src/audit.js';
import { hashToken } from '../src/crypto.js';
import { Store } from '../src/store.js';

const dirs: string[] = [];
const stores: Store[] = [];

afterEach(() => {
  while (stores.length) stores.pop()?.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-audit-'));
  dirs.push(dir);
  return dir;
}

function openStore(options?: { key?: string; maxRows?: number; maxDays?: number }): Store {
  const dir = tempDir();
  const store = new Store(join(dir, 'audit.sqlite'), {
    auditHmacKey: options?.key ?? 'audit-hmac-key-for-tests-32b',
    auditRetention: {
      ...(options?.maxRows !== undefined ? { maxRows: options.maxRows } : {}),
      ...(options?.maxDays !== undefined ? { maxDays: options.maxDays } : {}),
    },
  });
  stores.push(store);
  return store;
}

function seedRows(store: Store, count: number): AuditEvent[] {
  const events: AuditEvent[] = [];
  for (let i = 0; i < count; i += 1) {
    events.push(
      store.appendAudit({
        eventType: 'tool_call',
        actorKind: 'bot',
        actorId: 'codex',
        botId: 'codex',
        outcome: 'ok',
        detail: { tool: 'board_read', n: i },
      }),
    );
  }
  return events;
}

describe('audit hash chain', () => {
  it('links each row to the previous hash and verifies HMAC', () => {
    const store = openStore();
    const first = store.appendAudit({
      eventType: 'tool_call',
      actorKind: 'bot',
      actorId: 'claude',
      botId: 'claude',
      outcome: 'ok',
      detail: { tool: 'board_post' },
    });
    const second = store.appendAudit({
      eventType: 'kill_switch',
      actorKind: 'admin',
      actorId: 'admin',
      botId: null,
      outcome: 'ok',
      detail: { paused: true, scope: 'global' },
    });
    expect(first.prevHash).toBe(AUDIT_GENESIS_HASH);
    expect(second.prevHash).toBe(first.hash);
    expect(first.signature).toHaveLength(64);
    const verified = store.verifyAudit();
    expect(verified.ok).toBe(true);
    expect(verified.hmacChecked).toBe(true);
    expect(verified.checked).toBe(2);
  });

  it('detects an edited row', () => {
    const store = openStore();
    seedRows(store, 3);
    const events = store.listAllAuditEvents();
    events[1] = { ...events[1]!, outcome: 'denied' };
    const result = verifyAuditChain(events, store.getAuditCheckpoint(), store.getAuditHmacKey());
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('hash_mismatch');
  });

  it('detects a deleted row', () => {
    const store = openStore();
    seedRows(store, 3);
    const events = store.listAllAuditEvents().filter((event) => event.seq !== 2);
    const result = verifyAuditChain(events, store.getAuditCheckpoint(), store.getAuditHmacKey());
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('deleted_row');
  });

  it('detects reordered rows', () => {
    const store = openStore();
    seedRows(store, 3);
    const events = store.listAllAuditEvents();
    const swapped = [events[1]!, events[0]!, events[2]!];
    const result = verifyAuditChain(swapped, store.getAuditCheckpoint(), store.getAuditHmacKey());
    expect(result.ok).toBe(false);
  });

  it('rejects a wrong HMAC key', () => {
    const store = openStore();
    seedRows(store, 2);
    const result = store.verifyAudit('different-hmac-key-for-tests');
    expect(result.ok).toBe(false);
    expect(result.reason === 'hmac_mismatch' || result.reason === 'hash_mismatch').toBe(true);
  });

  it('round-trips JSONL export verification', () => {
    const store = openStore();
    seedRows(store, 2);
    const jsonl = auditExportJsonl(store.getAuditCheckpoint(), store.listAuditForExport(100));
    const parsed = parseAuditJsonl(jsonl);
    const result = verifyAuditChain(parsed.events, parsed.checkpoint, store.getAuditHmacKey());
    expect(result.ok).toBe(true);
  });
});

describe('audit CSV and sanitization', () => {
  it('prefixes spreadsheet formula cells', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+cmd')).toBe("'+cmd");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tsecret')).toBe("'\tsecret");
    expect(csvCell('\rfoo')).toBe('"\'\rfoo"');
    expect(csvCell('ok')).toBe('ok');
  });

  it('escapes CSV injection in exported rows', () => {
    const store = openStore();
    const events = store.listAuditForExport(10);
    const poisoned = events[0] ?? store.appendAudit({
      eventType: 'tool_call',
      actorKind: 'bot',
      actorId: 'codex',
      botId: 'codex',
      outcome: 'ok',
      detail: { tool: 'board_read' },
    });
    const csv = auditEventsToCsv([{ ...poisoned, actorId: '=cmd' }]);
    expect(csv).toContain("'=cmd");
    expect(csv.split('\n')[1]?.startsWith('1,')).toBe(true);
  });

  it('drops secret-bearing detail keys and values', () => {
    const cleaned = sanitizeAuditDetail({
      tool: 'board_post',
      token: 'bsb_should_not_land',
      wakeSecret: 'abc',
      nested: { authorization: 'Bearer xyz', host: 'hooks.example.com' },
      note: 'Bearer leaked-token',
    });
    expect(cleaned).toEqual({
      tool: 'board_post',
      nested: { host: 'hooks.example.com' },
      note: '[redacted]',
    });
  });
});

describe('audit retention', () => {
  it('prunes overflow rows and keeps the remaining chain verifiable from the anchor', () => {
    const store = openStore({ maxRows: 5 });
    seedRows(store, 8);
    const verified = store.verifyAudit();
    expect(verified.ok).toBe(true);
    const checkpoint = store.getAuditCheckpoint();
    expect(checkpoint).not.toBeNull();
    expect(checkpoint!.prunedCount).toBeGreaterThan(0);
    const remaining = store.listAllAuditEvents();
    expect(remaining[0]?.prevHash).toBe(checkpoint!.anchorHash);
    expect(remaining.some((event) => event.eventType === 'audit_prune')).toBe(true);
    expect(remaining.length).toBeLessThanOrEqual(6);
  });

  it('prunes rows older than maxDays', () => {
    const store = openStore({ maxDays: 1, maxRows: 1000 });
    store.appendAudit({
      eventType: 'auth_failure',
      actorKind: 'bot',
      actorId: null,
      botId: null,
      outcome: 'denied',
      detail: { path: '/mcp', reason: 'unauthorized' },
      createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    });
    store.appendAudit({
      eventType: 'tool_call',
      actorKind: 'bot',
      actorId: 'codex',
      botId: 'codex',
      outcome: 'ok',
      detail: { tool: 'bot_roster' },
    });
    const verified = store.verifyAudit();
    expect(verified.ok).toBe(true);
    expect(store.getAuditCheckpoint()?.prunedCount).toBeGreaterThan(0);
    expect(store.listAllAuditEvents().some((event) => event.eventType === 'auth_failure')).toBe(false);
  });
});

describe('audit persistence', () => {
  it('creates the HMAC key file at mode 0600 and migrates an older database', () => {
    const dir = tempDir();
    const key = loadOrCreateAuditHmacKey(dir);
    expect(key.length).toBeGreaterThan(16);
    if (process.platform !== 'win32') {
      expect(statSync(join(dir, 'audit-hmac.key')).mode & 0o777).toBe(0o600);
    }

    const path = join(dir, 'legacy.sqlite');
    const legacy = new DatabaseSync(path);
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES ('version', '5');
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
    legacy
      .prepare(
        `INSERT INTO bots (id, name, vendor, token_hash, wake_mode, created_at, enabled)
         VALUES ('claude', 'Claude Code', 'anthropic', ?, 'poll', ?, 1)`,
      )
      .run(hashToken('token-claude-audit'), new Date().toISOString());
    legacy.close();

    const store = new Store(path, { auditHmacKey: key });
    stores.push(store);
    store.appendAudit({
      eventType: 'bot_add',
      actorKind: 'admin',
      actorId: 'admin',
      botId: 'claude',
      outcome: 'ok',
      detail: { vendor: 'anthropic', wakeMode: 'poll' },
    });
    expect(store.verifyAudit().ok).toBe(true);
    const version = new DatabaseSync(path);
    const row = version.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get() as { value: string };
    expect(row.value).toBe('12');
    version.close();
    expect(readFileSync(join(dir, 'audit-hmac.key'), 'utf8').trim()).toBe(key);
  });
});

describe('audit hash inputs stay clear of oauth token hashes', () => {
  it('authenticates an oauth access token without loading grant hash columns', () => {
    const source = readFileSync(new URL('../src/store.ts', import.meta.url), 'utf8');
    const server = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
    expect(source).toContain('SELECT revoked, access_expires_at FROM oauth_grants');
    expect(source).toContain('enabledBotIdForLiveGrant');
    expect(source).toContain('SELECT id FROM bots WHERE enabled = 1');
    expect(source).not.toContain('SELECT bot_id FROM oauth_grants');
    expect(source).not.toContain('oauthAccessTokenAccepted');
    expect(source).not.toContain('enabledBotIdForLiveOauthAccess');
    const authStart = source.indexOf('liveGrantAccepted');
    const authEnd = source.indexOf('findOauthGrantByRefreshHash');
    const authSlice = source.slice(authStart, authEnd);
    expect(authSlice).not.toContain('SELECT * FROM oauth_grants');
    expect(authSlice).not.toContain('SELECT bot_id');
    expect(authSlice).toContain('SELECT 1 AS present FROM oauth_grants');
    expect(authSlice).toContain('WHERE bot_id = ?');
    expect(server).toContain('liveGrantAccepted');
    expect(server).toContain('enabledBotIdForLiveGrant');
    expect(server).toContain('grantBotId');
    expect(server).not.toContain('oauthBotId');
    expect(server).not.toContain('oauthAccessTokenAccepted');
    expect(server).not.toContain('enabledBotIdForLiveOauthAccess');
    expect(server).not.toContain('authenticateOauthAccessToken');
    expect(server).not.toContain('botForAcceptedOauthAccessToken');
    expect(server).not.toContain('resolveKnownBotId');
    const authenticateStart = server.indexOf('function authenticate');
    const authenticateEnd = server.indexOf('function requireAdmin');
    expect(server.slice(authenticateStart, authenticateEnd).toLowerCase()).not.toContain('oauth');
    const auditSource = readFileSync(new URL('../src/audit.ts', import.meta.url), 'utf8');
    expect(auditSource).not.toContain('codeql[');
    expect(auditSource).toContain('const publicPayload');
    expect(auditSource).not.toContain('hmacKey,');
    expect(readFileSync(new URL('../src/crypto.ts', import.meta.url), 'utf8')).toContain('export function safeEqual');
  });

  it('records an oauth-authenticated tool call without writing grant token hashes', () => {
    const store = openStore();
    store.upsertBot({
      id: 'oauth-bot',
      name: 'OAuth Bot',
      vendor: 'openai',
      tokenHash: hashToken('token-oauth-audit'),
      wakeMode: 'poll',
      wakeUrl: null,
      wakeSecret: null,
      wakeAuthorization: null,
      email: null,
    });
    const access = 'oauth-access-token-value';
    const refresh = 'oauth-refresh-token-value';
    const accessHash = hashToken(access);
    const refreshHash = hashToken(refresh);
    store.insertOauthClient({
      clientId: 'cli_audit',
      clientName: 'Audit Client',
      redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      tokenEndpointAuthMethod: 'none',
      clientSecretHash: null,
      createdAt: new Date().toISOString(),
    });
    store.insertOauthGrant({
      id: 'ogr_audit',
      clientId: 'cli_audit',
      botId: 'oauth-bot',
      accessTokenHash: accessHash,
      refreshTokenHash: refreshHash,
      accessExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      refreshExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      createdAt: new Date().toISOString(),
    });
    expect(store.liveGrantAccepted(access, new Date().toISOString())).toBe(true);
    const botId = store.enabledBotIdForLiveGrant(access, new Date().toISOString());
    expect(botId).toBe('oauth-bot');
    store.appendAudit({
      eventType: 'tool_call',
      actorKind: 'bot',
      actorId: botId,
      botId,
      outcome: 'ok',
      detail: { tool: 'bot_roster', note: accessHash },
    });
    const blob = JSON.stringify(store.listAllAuditEvents());
    expect(blob).toContain('oauth-bot');
    expect(store.listAllAuditEvents()[0]?.botId).toBe('oauth-bot');
    expect(blob).not.toContain(access);
    expect(blob).not.toContain(refresh);
    expect(blob).not.toContain(accessHash);
    expect(blob).not.toContain(refreshHash);
    expect(blob).toContain('[redacted]');
    expect(store.verifyAudit().ok).toBe(true);
  });

  it('drops token hashes from the payload that the audit HMAC serializes', () => {
    const store = openStore();
    const tokenHash = hashToken('should-not-be-hashed-into-audit');
    const event = store.appendAudit({
      eventType: 'auth_failure',
      actorKind: 'system',
      actorId: 'system',
      botId: null,
      outcome: 'denied',
      detail: { reason: 'bad_token', digest: tokenHash },
    });
    expect(event.detail.digest).toBe('[redacted]');
    expect(JSON.stringify(event)).not.toContain(tokenHash);
    expect(store.verifyAudit().ok).toBe(true);
  });

  it('does not hash a caller-supplied id that is not a stored public id', () => {
    const store = openStore();
    const event = store.appendAudit({
      eventType: 'auth_failure',
      actorKind: 'bot',
      actorId: 'not-a-stored-bot',
      botId: 'not-a-stored-bot',
      outcome: 'denied',
      detail: { reason: 'unauthorized' },
    });
    expect(event.actorId).toBeNull();
    expect(event.botId).toBeNull();
    expect(store.verifyAudit().ok).toBe(true);
    const source = readFileSync(new URL('../src/store.ts', import.meta.url), 'utf8');
    const start = source.indexOf('private publicAuditId');
    const end = source.indexOf('findOauthGrantByRefreshHash');
    expect(source.slice(start, end)).not.toContain('return cleaned');
  });
});
