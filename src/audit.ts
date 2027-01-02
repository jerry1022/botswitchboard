import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { safeEqualHex } from './crypto.js';
import { writePrivateFile } from './permissions.js';

export const AUDIT_GENESIS_HASH = '0'.repeat(64);
export const AUDIT_HMAC_FILENAME = 'audit-hmac.key';
export const DEFAULT_AUDIT_MAX_ROWS = 50_000;
export const DEFAULT_AUDIT_MAX_DAYS = 90;
export const AUDIT_LIST_DEFAULT = 50;
export const AUDIT_LIST_MAX = 200;
export const AUDIT_EXPORT_MAX = 10_000;

export const AUDIT_EVENT_TYPES = [
  'tool_call',
  'auth_failure',
  'kill_switch',
  'bot_pause',
  'approval_request',
  'approval_decision',
  'bot_add',
  'bot_remove',
  'token_rotation',
  'oauth_client_register',
  'oauth_token_issue',
  'oauth_token_revoke',
  'webhook_delivery',
  'inbound_webhook',
  'circuit_breaker',
  'audit_prune',
  'checkpoint_save',
  'checkpoint_handoff',
  'checkpoint_claim',
  'checkpoint_ack',
  'human_alert',
  'channel_acl',
  'meeting_create',
  'meeting_pause',
  'meeting_resume',
  'meeting_conclude',
  'board_task_create',
  'board_task_claim',
  'board_task_update',
  'board_task_admin',
  'usage_report',
  'budget_guard',
  'usage_budget',
  'privacy_redact',
  'privacy_settings',
  'bot_trust',
  'lease_acquire',
  'lease_renew',
  'lease_release',
  'lease_expire',
  'lease_conflict',
  'overnight_digest',
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];
export type AuditOutcome = 'ok' | 'denied' | 'error';
export type AuditActorKind = 'bot' | 'admin' | 'system' | 'oauth';

export const AUDIT_OUTCOMES = ['ok', 'denied', 'error'] as const;
export const AUDIT_ACTOR_KINDS = ['bot', 'admin', 'system', 'oauth'] as const;

export interface AuditRetention {
  maxRows: number;
  maxDays: number;
}

export const DEFAULT_AUDIT_RETENTION: AuditRetention = {
  maxRows: DEFAULT_AUDIT_MAX_ROWS,
  maxDays: DEFAULT_AUDIT_MAX_DAYS,
};

export interface AuditAppendInput {
  eventType: AuditEventType;
  actorKind: AuditActorKind;
  actorId: string | null;
  botId: string | null;
  outcome: AuditOutcome;
  detail: Record<string, unknown>;
  createdAt?: string;
}

export interface AuditEvent {
  seq: number;
  id: string;
  createdAt: string;
  eventType: AuditEventType;
  actorKind: AuditActorKind;
  actorId: string | null;
  botId: string | null;
  outcome: AuditOutcome;
  detail: Record<string, unknown>;
  prevHash: string;
  hash: string;
  signature: string | null;
}

export interface AuditCheckpoint {
  prunedThroughSeq: number;
  anchorHash: string;
  prunedCount: number;
  updatedAt: string;
}

export interface AuditVerifyResult {
  ok: boolean;
  checked: number;
  hmacChecked: boolean;
  reason: string | null;
  checkpoint: AuditCheckpoint | null;
}

const SECRET_KEY = /token|secret|authorization|password|bearer|verifier|refresh|cookie|credential|admin/i;
const SECRET_VALUE = /(?:Bearer\s+\S+)|(?:\bbsb_[A-Za-z0-9_-]+\b)|(?:sha256=[a-f0-9]{16,})|(?:\b[a-f0-9]{64}\b)/i;
const CSV_INJECTION = /^[=+\-@\t\r]/;

export function isAuditEventType(value: string): value is AuditEventType {
  return (AUDIT_EVENT_TYPES as readonly string[]).includes(value);
}

export function auditHmacKeyPath(configDir: string): string {
  return join(resolve(configDir), AUDIT_HMAC_FILENAME);
}

export function createAuditHmacKey(): string {
  return randomBytes(32).toString('base64url');
}

/** Load a 0600 HMAC key from the config directory, creating it when missing. */
export function loadOrCreateAuditHmacKey(configDir: string): string {
  const path = auditHmacKeyPath(configDir);
  if (existsSync(path)) {
    const existing = readAuditHmacKey(path);
    if (existing) return existing;
  }
  const key = createAuditHmacKey();
  writePrivateFile(path, `${key}\n`);
  return key;
}

export function readAuditHmacKey(path: string): string | null {
  if (!existsSync(path)) return null;
  const raw = readFileSync(path, 'utf8').trim();
  if (!raw || raw.length < 16 || raw.length > 256) return null;
  if (/\s/.test(raw)) return null;
  return raw;
}

export function resolveAuditHmacKey(options: {
  keyPath?: string | null;
  configPath?: string | null;
  databasePath?: string | null;
}): string | null {
  if (options.keyPath) return readAuditHmacKey(resolve(options.keyPath));
  if (options.configPath) {
    const fromConfig = readAuditHmacKey(auditHmacKeyPath(dirname(resolve(options.configPath))));
    if (fromConfig) return fromConfig;
  }
  if (options.databasePath && options.databasePath !== ':memory:') {
    return readAuditHmacKey(auditHmacKeyPath(dirname(resolve(options.databasePath))));
  }
  return null;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== 'object') return value;
  const input = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(input).sort()) {
    out[key] = sortValue(input[key]);
  }
  return out;
}

export function hashAuditPayload(payload: {
  seq: number;
  id: string;
  createdAt: string;
  eventType: string;
  actorKind: string;
  actorId: string | null;
  botId: string | null;
  outcome: string;
  detail: Record<string, unknown>;
  prevHash: string;
}, hmacKey: string): string {
  // Hash only the public audit fields. Tokens, token hashes, and the HMAC key stay out of the serialized payload.
  const publicPayload = {
    seq: payload.seq,
    id: payload.id,
    createdAt: payload.createdAt,
    eventType: payload.eventType,
    actorKind: payload.actorKind,
    actorId: payload.actorId,
    botId: payload.botId,
    outcome: payload.outcome,
    detail: sanitizeAuditDetail(payload.detail),
    prevHash: payload.prevHash,
  };
  return createHmac('sha256', hmacKey).update(canonicalJson(publicPayload), 'utf8').digest('hex');
}

export function signAuditHash(hash: string, hmacKey: string): string {
  return createHmac('sha256', hmacKey).update(hash, 'utf8').digest('hex');
}

export function verifyAuditSignature(hash: string, signature: string, hmacKey: string): boolean {
  const expected = signAuditHash(hash, hmacKey);
  return safeEqualHex(expected, signature);
}

export function sanitizeAuditDetail(detail: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!detail) return {};
  const out: Record<string, unknown> = {};
  for (const [rawKey, rawValue] of Object.entries(detail)) {
    const key = rawKey.slice(0, 64);
    if (!key || SECRET_KEY.test(key)) continue;
    const cleaned = sanitizeValue(rawValue, 0);
    if (cleaned !== undefined) out[key] = cleaned;
  }
  return out;
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    if (SECRET_VALUE.test(value)) return '[redacted]';
    return value.length > 200 ? value.slice(0, 200) : value;
  }
  if (depth >= 3) return undefined;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1)).filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object') {
    return sanitizeAuditDetail(value as Record<string, unknown>);
  }
  return undefined;
}

export function csvCell(value: string): string {
  let cell = value;
  if (CSV_INJECTION.test(cell)) cell = `'${cell}`;
  if (/[",\n\r]/.test(cell)) cell = `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

export function auditEventsToCsv(events: AuditEvent[]): string {
  const header = [
    'seq',
    'id',
    'created_at',
    'event_type',
    'actor_kind',
    'actor_id',
    'bot_id',
    'outcome',
    'detail',
    'prev_hash',
    'hash',
    'signature',
  ];
  const lines = [header.map(csvCell).join(',')];
  for (const event of events) {
    lines.push(
      [
        String(event.seq),
        event.id,
        event.createdAt,
        event.eventType,
        event.actorKind,
        event.actorId ?? '',
        event.botId ?? '',
        event.outcome,
        canonicalJson(event.detail),
        event.prevHash,
        event.hash,
        event.signature ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function auditExportJsonl(checkpoint: AuditCheckpoint | null, events: AuditEvent[]): string {
  const head = {
    kind: 'checkpoint',
    prunedThroughSeq: checkpoint?.prunedThroughSeq ?? 0,
    anchorHash: checkpoint?.anchorHash ?? AUDIT_GENESIS_HASH,
    prunedCount: checkpoint?.prunedCount ?? 0,
    updatedAt: checkpoint?.updatedAt ?? null,
  };
  const lines = [JSON.stringify(head)];
  for (const event of events) {
    lines.push(
      JSON.stringify({
        kind: 'event',
        seq: event.seq,
        id: event.id,
        createdAt: event.createdAt,
        eventType: event.eventType,
        actorKind: event.actorKind,
        actorId: event.actorId,
        botId: event.botId,
        outcome: event.outcome,
        detail: event.detail,
        prevHash: event.prevHash,
        hash: event.hash,
        signature: event.signature,
      }),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function parseAuditJsonl(text: string): { checkpoint: AuditCheckpoint | null; events: AuditEvent[] } {
  const events: AuditEvent[] = [];
  let checkpoint: AuditCheckpoint | null = null;
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed) as unknown;
    } catch {
      throw new Error('Audit JSONL contains a line that is not valid JSON');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Audit JSONL line must be an object');
    }
    const row = parsed as Record<string, unknown>;
    if (row.kind === 'checkpoint') {
      checkpoint = {
        prunedThroughSeq: Number(row.prunedThroughSeq ?? 0),
        anchorHash: typeof row.anchorHash === 'string' ? row.anchorHash : AUDIT_GENESIS_HASH,
        prunedCount: Number(row.prunedCount ?? 0),
        updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : new Date(0).toISOString(),
      };
      continue;
    }
    events.push(eventFromUnknown(row));
  }
  return { checkpoint, events };
}

function eventFromUnknown(row: Record<string, unknown>): AuditEvent {
  const eventType = typeof row.eventType === 'string' ? row.eventType : typeof row.event_type === 'string' ? row.event_type : '';
  if (!isAuditEventType(eventType)) throw new Error('Audit row has an unknown event type');
  const outcome = typeof row.outcome === 'string' ? row.outcome : '';
  if (outcome !== 'ok' && outcome !== 'denied' && outcome !== 'error') {
    throw new Error('Audit row has an invalid outcome');
  }
  const actorKindRaw =
    typeof row.actorKind === 'string' ? row.actorKind : typeof row.actor_kind === 'string' ? row.actor_kind : '';
  if (actorKindRaw !== 'bot' && actorKindRaw !== 'admin' && actorKindRaw !== 'system' && actorKindRaw !== 'oauth') {
    throw new Error('Audit row has an invalid actor kind');
  }
  const detailRaw = row.detail;
  let detail: Record<string, unknown> = {};
  if (typeof detailRaw === 'string') {
    try {
      const parsed = JSON.parse(detailRaw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) detail = parsed as Record<string, unknown>;
    } catch {
      detail = {};
    }
  } else if (detailRaw && typeof detailRaw === 'object' && !Array.isArray(detailRaw)) {
    detail = detailRaw as Record<string, unknown>;
  }
  return {
    seq: Number(row.seq),
    id: String(row.id ?? ''),
    createdAt: String(row.createdAt ?? row.created_at ?? ''),
    eventType,
    actorKind: actorKindRaw,
    actorId: nullableString(row.actorId ?? row.actor_id),
    botId: nullableString(row.botId ?? row.bot_id),
    outcome,
    detail,
    prevHash: String(row.prevHash ?? row.prev_hash ?? ''),
    hash: String(row.hash ?? ''),
    signature: nullableString(row.signature),
  };
}

function nullableString(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  return String(value);
}

export function verifyAuditChain(
  events: AuditEvent[],
  checkpoint: AuditCheckpoint | null,
  hmacKey: string | null,
): AuditVerifyResult {
  const startHash = checkpoint?.anchorHash ?? AUDIT_GENESIS_HASH;
  let expectedPrev = startHash;
  let expectedSeq = (checkpoint?.prunedThroughSeq ?? 0) + 1;
  let hmacChecked = Boolean(hmacKey);
  const ordered = events;

  if (ordered.length === 0) {
    return { ok: true, checked: 0, hmacChecked, reason: null, checkpoint };
  }

  const seenSeq = new Set<number>();
  for (const event of ordered) {
    if (!Number.isInteger(event.seq) || event.seq < 1) {
      return fail(ordered.length, hmacChecked, checkpoint, 'invalid_seq');
    }
    if (seenSeq.has(event.seq)) {
      return fail(ordered.length, hmacChecked, checkpoint, 'duplicate_seq');
    }
    seenSeq.add(event.seq);
    if (event.seq !== expectedSeq) {
      return fail(ordered.length, hmacChecked, checkpoint, event.seq < expectedSeq ? 'reordered' : 'deleted_row');
    }
    if (!safeEqualHex(event.prevHash, expectedPrev)) {
      return fail(ordered.length, hmacChecked, checkpoint, 'prev_hash_mismatch');
    }
    const computed = hashAuditPayload({
      seq: event.seq,
      id: event.id,
      createdAt: event.createdAt,
      eventType: event.eventType,
      actorKind: event.actorKind,
      actorId: event.actorId,
      botId: event.botId,
      outcome: event.outcome,
      detail: event.detail,
      prevHash: event.prevHash,
    }, hmacKey ?? 'botswitchboard-audit-chain');
    if (!safeEqualHex(computed, event.hash)) {
      return fail(ordered.length, hmacChecked, checkpoint, 'hash_mismatch');
    }
    if (hmacKey) {
      if (!event.signature || !verifyAuditSignature(event.hash, event.signature, hmacKey)) {
        return fail(ordered.length, hmacChecked, checkpoint, 'hmac_mismatch');
      }
    }
    expectedPrev = event.hash;
    expectedSeq += 1;
  }

  return { ok: true, checked: ordered.length, hmacChecked, reason: null, checkpoint };
}

function fail(
  checked: number,
  hmacChecked: boolean,
  checkpoint: AuditCheckpoint | null,
  reason: string,
): AuditVerifyResult {
  return { ok: false, checked, hmacChecked, reason, checkpoint };
}

export function webhookHostOnly(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.host || null;
  } catch {
    return null;
  }
}

export function recordAuditSafe(
  store: { appendAudit: (input: AuditAppendInput) => unknown },
  input: AuditAppendInput,
): void {
  try {
    store.appendAudit(input);
  } catch {
    console.error('audit append failed');
  }
}

export function toolCallOutcome(error: unknown): AuditOutcome {
  if (!error || typeof error !== 'object') return 'error';
  const status = 'httpStatus' in error && typeof (error as { httpStatus?: unknown }).httpStatus === 'number'
    ? (error as { httpStatus: number }).httpStatus
    : null;
  const code = 'code' in error && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : '';
  if (status === 401 || status === 403) return 'denied';
  if (code === 'locked' || code === 'unauthorized' || code === 'forbidden') return 'denied';
  return 'error';
}
