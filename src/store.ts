import { Rescue } from './rescue.js';
import { Lounge } from './friends.js';
import { mobileService } from './remote.js';
import type { Switchboard } from './service.js';
import { createHash as requestHash } from 'node:crypto';
import { ServiceError as RequestError } from './errors.js';
import { Studio } from './studio.js';
import './quiet.js';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  CONTEXT_SLUGS,
  defaultTitle,
  starterContent,
  type ContextDoc,
  type ContextDocSummary,
  type ContextSlug,
} from './context-docs.js';
import {
  AUDIT_GENESIS_HASH,
  createAuditHmacKey,
  DEFAULT_AUDIT_RETENTION,
  hashAuditPayload,
  sanitizeAuditDetail,
  signAuditHash,
  verifyAuditChain,
  type AuditAppendInput,
  type AuditCheckpoint,
  type AuditEvent,
  type AuditRetention,
  type AuditVerifyResult,
} from './audit.js';
import { createId, dummyTokenHash, hashOpaqueToken, hashToken, safeEqualHex } from './crypto.js';
import type { OauthAuthCode, OauthClient, OauthGrant, OauthGrantPublic, TokenEndpointAuthMethod } from './oauth.js';
import { likePattern } from './validate.js';
import {
  DEFAULT_HUMAN_ALERTS,
  isAlertChannelType,
  isAlertEventType,
  mergeAlertSettings,
  type AlertChannel,
  type AlertChannelType,
  type AlertDelivery,
  type AlertDeliveryStatus,
  type AlertEventType,
  type HumanAlertSettings,
} from './alerts.js';
import type { ChannelAccessMode, ChannelAcl, ChannelAclMember, ChannelMemberAccess } from './channel-acl.js';
import type { BoardTask, BoardTaskListFilter, BoardTaskPriority, BoardTaskStatus } from './task-wall.js';
import type {
  Approval,
  ApprovalStatus,
  Bot,
  KillSwitchState,
  MemoryEntry,
  Message,
  PausedBotState,
  ReadCursor,
  Task,
  TaskNote,
  TaskPriority,
  TaskStatus,
  Vendor,
  WakeEvent,
  WakeMode,
  WakeReason,
  WakeStats,
  WakeStatus,
  TrustLevel,
  Checkpoint,
  CheckpointReason,
  CheckpointStatus,
  Meeting,
  MeetingStatus,
  MeetingTurn,
  MeetingTurnKind,
} from './types.js';
import { isMeetingStatus, isMeetingTurnKind } from './meeting.js';
import { CHECKPOINT_SCHEMA_VERSION } from './types.js';
import {
  EMPTY_USAGE_BUDGET,
  microsToCostUsd,
  totalsFromParts,
  utcDayFrom,
  utcDaysAgo,
  type UsageBudget,
  type UsageEvent,
  type UsageTotals,
} from './usage.js';
import {
  DEFAULT_PRIVACY_SETTINGS,
  mergePrivacySettings,
  normalizeTrustLevel,
  type PrivacySettings,
} from './privacy.js';
import type { FileLease } from './lease.js';
import {
  DEFAULT_DIGEST_SETTINGS,
  mergeDigestSettings,
  type OvernightDigestSettings,
} from './digest.js';

interface BotRow {
  id: string;
  name: string;
  vendor: string;
  token_hash: string;
  wake_mode: string;
  wake_url: string | null;
  wake_secret: string | null;
  wake_authorization: string | null;
  email: string | null;
  created_at: string;
  last_seen_at: string | null;
  enabled: number;
  paused: number;
  paused_reason: string | null;
  paused_at: string | null;
  trust_level: string | null;
}

interface MessageRow {
  seq: number;
  id: string;
  channel: string;
  author_id: string;
  body: string;
  mentions: string;
  tags: string;
  reply_to: string | null;
  hop_count: number;
  created_at: string;
}

interface TaskRow {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  assignee_id: string | null;
  creator_id: string;
  tags: string;
  created_at: string;
  updated_at: string;
}

interface NoteRow {
  id: string;
  task_id: string;
  author_id: string;
  note: string;
  created_at: string;
}

interface MemoryRow {
  namespace: string;
  key: string;
  value: string;
  value_type: string;
  author_id: string;
  updated_at: string;
  pinned: number;
}

interface MeetingRow {
  id: string;
  title: string;
  agenda: string;
  channel: string;
  participants: string;
  status: string;
  max_rounds: number;
  current_round: number;
  turn_count: number;
  summary: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  concluded_at: string | null;
}

interface MeetingTurnRow {
  id: string;
  meeting_id: string;
  speaker: string;
  kind: string;
  content: string;
  reply_to_id: string | null;
  round_number: number;
  created_at: string;
}

interface ContextRow {
  slug: string;
  title: string;
  content: string;
  version: number;
  locked: number;
  updated_by: string;
  updated_at: string;
}

interface WakeRow {
  id: string;
  bot_id: string;
  event_id: string;
  reason: string;
  status: string;
  hop_count: number;
  detail: string | null;
  created_at: string;
}

interface KillSwitchRow {
  wakes_paused: number;
  paused_reason: string | null;
  paused_at: string | null;
}

interface CheckpointRow {
  id: string;
  schema_version: string;
  goal: string;
  status: string;
  done: string;
  tried: string;
  failed_approaches: string;
  current_suspicions: string;
  next_steps: string;
  files_touched: string;
  repo: string | null;
  branch: string | null;
  commit_sha: string | null;
  constraints_json: string;
  from_bot: string;
  to_bot: string | null;
  reason: string;
  approval_id: string | null;
  created_at: string;
  updated_at: string;
}

interface AlertChannelRow {
  id: string;
  type: string;
  url: string;
  secret: string | null;
  authorization: string | null;
  enabled: number;
  created_at: string;
  updated_at: string;
}

interface AlertDeliveryRow {
  id: string;
  channel_id: string;
  event_type: string;
  event_id: string;
  dedupe_key: string;
  status: string;
  attempts: number;
  http_status: number | null;
  error: string | null;
  host: string | null;
  created_at: string;
  updated_at: string;
}

interface ApprovalRow {
  id: string;
  bot_id: string;
  action: string;
  summary: string;
  details: string | null;
  status: string;
  decision_note: string | null;
  decided_by: string | null;
  created_at: string;
  decided_at: string | null;
}

interface BoardTaskRow {
  id: string;
  title: string;
  description: string;
  channel: string;
  priority: string;
  tags: string;
  status: string;
  created_by: string;
  claimed_by: string | null;
  result_summary: string | null;
  created_at: string;
  updated_at: string;
  claimed_at: string | null;
  completed_at: string | null;
}

interface OauthClientRow {
  client_id: string;
  client_name: string;
  redirect_uris: string;
  token_endpoint_auth_method: string;
  client_secret_hash: string | null;
  created_at: string;
}

interface OauthCodeRow {
  code_hash: string;
  client_id: string;
  redirect_uri: string;
  bot_id: string;
  code_challenge: string;
  resource: string;
  expires_at: string;
  consumed: number;
}

interface OauthGrantRow {
  id: string;
  client_id: string;
  bot_id: string;
  access_token_hash: string;
  refresh_token_hash: string;
  access_expires_at: string;
  refresh_expires_at: string;
  revoked: number;
  created_at: string;
  updated_at: string;
}

export interface UpsertBotInput {
  id: string;
  name: string;
  vendor: Vendor;
  tokenHash: string;
  wakeMode: WakeMode;
  wakeUrl: string | null;
  wakeSecret: string | null;
  wakeAuthorization: string | null;
  email: string | null;
  enabled?: boolean;
  trustLevel?: TrustLevel;
}

export interface NewMessageInput {
  id: string;
  channel: string;
  authorId: string;
  body: string;
  mentions: string[];
  tags: string[];
  replyTo: string | null;
  hopCount: number;
  createdAt: string;
}

export interface NewTaskInput {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  assigneeId: string | null;
  creatorId: string;
  tags: string[];
  createdAt: string;
}

export interface NewBoardTaskInput {
  id: string;
  title: string;
  description: string;
  channel: string;
  priority: BoardTaskPriority;
  tags: string[];
  createdBy: string;
  createdAt: string;
}

export interface NewWakeInput {
  id: string;
  botId: string;
  eventId: string;
  reason: WakeReason;
  status: WakeStatus;
  hopCount: number;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

export interface NewApprovalInput {
  id: string;
  botId: string;
  action: string;
  summary: string;
  details: string | null;
  createdAt: string;
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bots (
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
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
  paused_reason TEXT,
  paused_at TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  mentions TEXT NOT NULL,
  tags TEXT NOT NULL,
  reply_to TEXT,
  hop_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (author_id) REFERENCES bots(id),
  FOREIGN KEY (reply_to) REFERENCES messages(id)
);

CREATE TABLE IF NOT EXISTS read_cursors (
  bot_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  last_read_seq INTEGER NOT NULL,
  last_read_at TEXT NOT NULL,
  PRIMARY KEY (bot_id, channel),
  FOREIGN KEY (bot_id) REFERENCES bots(id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'in_progress', 'review', 'done', 'blocked')),
  priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assignee_id TEXT,
  creator_id TEXT NOT NULL,
  tags TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (creator_id) REFERENCES bots(id),
  FOREIGN KEY (assignee_id) REFERENCES bots(id)
);

CREATE TABLE IF NOT EXISTS task_notes (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id),
  FOREIGN KEY (author_id) REFERENCES bots(id)
);

CREATE TABLE IF NOT EXISTS memory (
  namespace TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  value_type TEXT NOT NULL CHECK (value_type IN ('json', 'text')),
  author_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  PRIMARY KEY (namespace, key),
  FOREIGN KEY (author_id) REFERENCES bots(id)
);

CREATE TABLE IF NOT EXISTS context_docs (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  version INTEGER NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wake_events (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'assignment', 'handoff')),
  status TEXT NOT NULL CHECK (status IN ('sent', 'blocked_hop_limit', 'blocked_cooldown', 'blocked_budget', 'failed', 'skipped_paused')),
  hop_count INTEGER NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (bot_id) REFERENCES bots(id)
);

CREATE TABLE IF NOT EXISTS kill_switch (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  wakes_paused INTEGER NOT NULL DEFAULT 0 CHECK (wakes_paused IN (0, 1)),
  paused_reason TEXT,
  paused_at TEXT
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  decision_note TEXT,
  decided_by TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  FOREIGN KEY (bot_id) REFERENCES bots(id)
);

CREATE INDEX IF NOT EXISTS idx_messages_channel_created ON messages(channel, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_wakes_bot_created ON wake_events(bot_id, created_at);
CREATE INDEX IF NOT EXISTS idx_wakes_created ON wake_events(created_at);
CREATE INDEX IF NOT EXISTS idx_wakes_dedupe ON wake_events(bot_id, event_id, created_at);
CREATE INDEX IF NOT EXISTS idx_approvals_status_created ON approvals(status, created_at);
CREATE INDEX IF NOT EXISTS idx_approvals_bot_created ON approvals(bot_id, created_at);

CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  token_endpoint_auth_method TEXT NOT NULL CHECK (token_endpoint_auth_method IN ('none', 'client_secret_post')),
  client_secret_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  resource TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK (consumed IN (0, 1)),
  FOREIGN KEY (client_id) REFERENCES oauth_clients(client_id),
  FOREIGN KEY (bot_id) REFERENCES bots(id)
);

CREATE TABLE IF NOT EXISTS oauth_grants (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  access_token_hash TEXT NOT NULL UNIQUE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  access_expires_at TEXT NOT NULL,
  refresh_expires_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (client_id) REFERENCES oauth_clients(client_id),
  FOREIGN KEY (bot_id) REFERENCES bots(id)
);

CREATE TABLE IF NOT EXISTS oauth_csrf (
  csrf_hash TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_codes_expires ON oauth_codes(expires_at);
CREATE INDEX IF NOT EXISTS idx_oauth_grants_bot ON oauth_grants(bot_id, created_at);
CREATE INDEX IF NOT EXISTS idx_oauth_csrf_expires ON oauth_csrf(expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('bot', 'admin', 'system', 'oauth')),
  actor_id TEXT,
  bot_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'denied', 'error')),
  detail TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL,
  signature TEXT
);

CREATE TABLE IF NOT EXISTS audit_checkpoint (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pruned_through_seq INTEGER NOT NULL,
  anchor_hash TEXT NOT NULL,
  pruned_count INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_bot_created ON audit_log(bot_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_type_created ON audit_log(event_type, created_at);

CREATE TABLE IF NOT EXISTS checkpoints (
  id TEXT PRIMARY KEY,
  schema_version TEXT NOT NULL,
  goal TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'handed_off', 'claimed', 'acked', 'completed', 'cancelled')),
  done TEXT NOT NULL,
  tried TEXT NOT NULL,
  failed_approaches TEXT NOT NULL,
  current_suspicions TEXT NOT NULL,
  next_steps TEXT NOT NULL,
  files_touched TEXT NOT NULL,
  repo TEXT,
  branch TEXT,
  commit_sha TEXT,
  constraints_json TEXT NOT NULL,
  from_bot TEXT NOT NULL,
  to_bot TEXT,
  reason TEXT NOT NULL CHECK (reason IN ('usage_limit', 'context_full', 'handoff', 'end_of_day', 'blocked', 'other')),
  approval_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (from_bot) REFERENCES bots(id),
  FOREIGN KEY (to_bot) REFERENCES bots(id)
);

CREATE INDEX IF NOT EXISTS idx_checkpoints_status_updated ON checkpoints(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_checkpoints_from_bot ON checkpoints(from_bot, updated_at);
CREATE INDEX IF NOT EXISTS idx_checkpoints_to_bot ON checkpoints(to_bot, updated_at);
CREATE INDEX IF NOT EXISTS idx_checkpoints_reason ON checkpoints(reason, updated_at);

CREATE TABLE IF NOT EXISTS alert_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  max_per_channel_per_hour INTEGER NOT NULL,
  dedupe_window_seconds INTEGER NOT NULL,
  timeout_ms INTEGER NOT NULL,
  max_retries INTEGER NOT NULL,
  retry_backoff_ms INTEGER NOT NULL,
  unclaimed_after_seconds INTEGER NOT NULL,
  events_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_channels (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('webhook', 'slack', 'discord', 'ntfy')),
  url TEXT NOT NULL,
  secret TEXT,
  authorization TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_deliveries (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_id TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped_rate_limit', 'skipped_dedupe', 'skipped_disabled')),
  attempts INTEGER NOT NULL,
  http_status INTEGER,
  error TEXT,
  host TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alert_deliveries_created ON alert_deliveries(created_at);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_channel_created ON alert_deliveries(channel_id, created_at);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_dedupe ON alert_deliveries(channel_id, dedupe_key, created_at);

CREATE TABLE IF NOT EXISTS channel_acl (
  channel TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('open', 'restricted')),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_acl_members (
  channel TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  access TEXT NOT NULL CHECK (access IN ('read', 'write')),
  PRIMARY KEY (channel, bot_id),
  FOREIGN KEY (channel) REFERENCES channel_acl(channel) ON DELETE CASCADE,
  FOREIGN KEY (bot_id) REFERENCES bots(id)
);

CREATE INDEX IF NOT EXISTS idx_channel_acl_members_bot ON channel_acl_members(bot_id, channel);

CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  agenda TEXT NOT NULL,
  channel TEXT NOT NULL,
  participants TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'paused', 'concluded')),
  max_rounds INTEGER NOT NULL,
  current_round INTEGER NOT NULL,
  turn_count INTEGER NOT NULL,
  summary TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  concluded_at TEXT
);

CREATE TABLE IF NOT EXISTS meeting_turns (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL,
  speaker TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('idea', 'question', 'reply', 'decision', 'human_note')),
  content TEXT NOT NULL,
  reply_to_id TEXT,
  round_number INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (meeting_id) REFERENCES meetings(id),
  FOREIGN KEY (reply_to_id) REFERENCES meeting_turns(id)
);

CREATE INDEX IF NOT EXISTS idx_meetings_status_updated ON meetings(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_meetings_channel_updated ON meetings(channel, updated_at);
CREATE INDEX IF NOT EXISTS idx_meeting_turns_meeting_created ON meeting_turns(meeting_id, created_at);

CREATE TABLE IF NOT EXISTS usage_ledger_events (
  id TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL,
  tokens_in INTEGER NOT NULL CHECK (tokens_in >= 0),
  tokens_out INTEGER NOT NULL CHECK (tokens_out >= 0),
  cost_micros INTEGER CHECK (cost_micros IS NULL OR cost_micros >= 0),
  model TEXT,
  ref TEXT,
  created_at TEXT NOT NULL,
  utc_day TEXT NOT NULL,
  FOREIGN KEY (bot_id) REFERENCES bots(id)
);

CREATE INDEX IF NOT EXISTS idx_usage_ledger_events_bot_day ON usage_ledger_events(bot_id, utc_day);
CREATE INDEX IF NOT EXISTS idx_usage_ledger_events_day ON usage_ledger_events(utc_day);
CREATE INDEX IF NOT EXISTS idx_usage_ledger_events_created ON usage_ledger_events(created_at);

CREATE TABLE IF NOT EXISTS usage_budget (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  global_daily_tokens INTEGER,
  global_daily_cost_micros INTEGER,
  bots_json TEXT NOT NULL
);
`;

function asObject<T>(value: unknown): T | undefined {
  if (!value || typeof value !== 'object') return undefined;
  return value as T;
}

/** Copy bot fields so OAuth grant hashes cannot taint later audit hashing. */
function sanitizeAuditId(value: string | null): string | null {
  if (!value) return null;
  const match = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.exec(value);
  return match ? match[0] : null;
}

function parseStringArray(raw: string): string[] {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function parseDetail(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

function mapBot(row: BotRow): Bot {
  return {
    id: row.id,
    name: row.name,
    vendor: row.vendor as Vendor,
    tokenHash: row.token_hash,
    wakeMode: row.wake_mode as WakeMode,
    wakeUrl: row.wake_url,
    wakeSecret: row.wake_secret,
    wakeAuthorization: row.wake_authorization,
    email: row.email,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    enabled: row.enabled === 1,
    paused: row.paused === 1,
    pausedReason: row.paused_reason,
    pausedAt: row.paused_at,
    trustLevel: normalizeTrustLevel(row.trust_level),
  };
}

function mapMessage(row: MessageRow): Message {
  return {
    seq: Number(row.seq),
    id: row.id,
    channel: row.channel,
    authorId: row.author_id,
    body: row.body,
    mentions: parseStringArray(row.mentions),
    tags: parseStringArray(row.tags),
    replyTo: row.reply_to,
    hopCount: row.hop_count,
    createdAt: row.created_at,
  };
}

function mapNote(row: NoteRow): TaskNote {
  return {
    id: row.id,
    taskId: row.task_id,
    authorId: row.author_id,
    note: row.note,
    createdAt: row.created_at,
  };
}

function mapMemory(row: MemoryRow): MemoryEntry {
  let value: unknown = row.value;
  if (row.value_type === 'json') {
    try {
      value = JSON.parse(row.value) as unknown;
    } catch {
      value = row.value;
    }
  }
  return {
    namespace: row.namespace,
    key: row.key,
    value,
    valueType: row.value_type === 'json' ? 'json' : 'text',
    authorId: row.author_id,
    updatedAt: row.updated_at,
    pinned: row.pinned === 1,
  };
}

function mapContext(row: ContextRow): ContextDoc {
  return {
    slug: row.slug,
    title: row.title,
    content: row.content,
    version: Number(row.version),
    locked: row.locked === 1,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function mapContextSummary(row: ContextRow): ContextDocSummary {
  const doc = mapContext(row);
  return {
    slug: doc.slug,
    title: doc.title,
    version: doc.version,
    locked: doc.locked,
    updatedBy: doc.updatedBy,
    updatedAt: doc.updatedAt,
  };
}

function mapWake(row: WakeRow): WakeEvent {
  return {
    id: row.id,
    botId: row.bot_id,
    eventId: row.event_id,
    reason: row.reason as WakeReason,
    status: row.status as WakeStatus,
    hopCount: row.hop_count,
    detail: parseDetail(row.detail),
    createdAt: row.created_at,
  };
}

function mapKillSwitch(row: KillSwitchRow | undefined): KillSwitchState {
  return {
    wakesPaused: row?.wakes_paused === 1,
    pausedReason: row?.paused_reason ?? null,
    pausedAt: row?.paused_at ?? null,
  };
}

function mapMeeting(row: MeetingRow): Meeting {
  const status: MeetingStatus = isMeetingStatus(row.status) ? row.status : 'concluded';
  return {
    id: row.id,
    title: row.title,
    agenda: row.agenda,
    channel: row.channel,
    participants: parseStringArray(row.participants),
    status,
    maxRounds: Number(row.max_rounds),
    currentRound: Number(row.current_round),
    turnCount: Number(row.turn_count),
    summary: row.summary,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    concludedAt: row.concluded_at,
  };
}

function mapMeetingTurn(row: MeetingTurnRow): MeetingTurn {
  const kind: MeetingTurnKind = isMeetingTurnKind(row.kind) ? row.kind : 'reply';
  return {
    id: row.id,
    meetingId: row.meeting_id,
    speaker: row.speaker,
    kind,
    content: row.content,
    replyToId: row.reply_to_id,
    roundNumber: Number(row.round_number),
    createdAt: row.created_at,
  };
}

function mapCheckpoint(row: CheckpointRow): Checkpoint {
  return {
    schemaVersion: CHECKPOINT_SCHEMA_VERSION,
    id: row.id,
    goal: row.goal,
    status: row.status as CheckpointStatus,
    done: parseStringArray(row.done),
    tried: parseStringArray(row.tried),
    failedApproaches: parseStringArray(row.failed_approaches),
    currentSuspicions: parseStringArray(row.current_suspicions),
    nextSteps: parseStringArray(row.next_steps),
    filesTouched: parseStringArray(row.files_touched),
    repo: row.repo,
    branch: row.branch,
    commit: row.commit_sha,
    constraints: parseStringArray(row.constraints_json),
    fromBot: row.from_bot,
    toBot: row.to_bot,
    reason: row.reason as CheckpointReason,
    approvalId: row.approval_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapApproval(row: ApprovalRow): Approval {
  return {
    id: row.id,
    botId: row.bot_id,
    action: row.action,
    summary: row.summary,
    details: row.details,
    status: row.status as ApprovalStatus,
    decisionNote: row.decision_note,
    decidedBy: row.decided_by,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

export interface StoreOptions {
  auditHmacKey?: string | null;
  auditRetention?: Partial<AuditRetention>;
}

interface UsageEventRow {
  id: string;
  bot_id: string;
  tokens_in: number;
  tokens_out: number;
  cost_micros: number | null;
  model: string | null;
  ref: string | null;
  created_at: string;
  utc_day: string;
}

interface AuditRow {
  seq: number;
  id: string;
  created_at: string;
  event_type: string;
  actor_kind: string;
  actor_id: string | null;
  bot_id: string | null;
  outcome: string;
  detail: string;
  prev_hash: string;
  hash: string;
  signature: string | null;
}

export class Store {
  readonly studio: Studio;
  readonly rescue: Rescue;
  readonly lounge: Lounge;
  private readonly db: DatabaseSync;
  private readonly oauthHmacKey: string;
  private readonly auditHmacKey: string;
  private readonly privacyHmacKey: string;
  private auditRetention: AuditRetention;

  constructor(path: string, options: StoreOptions = {}) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
    this.migrate();
    this.studio = new Studio(this.db);
    this.rescue = new Rescue(this.db);
    this.lounge = new Lounge(this.db);
    this.db.exec(`CREATE TABLE IF NOT EXISTS submission_receipts(
      scope TEXT, request TEXT, digest TEXT, result TEXT, created INTEGER,
      PRIMARY KEY(scope,request));
      CREATE INDEX IF NOT EXISTS receipt_age ON submission_receipts(created);`);
    this.ensureDefaultContextDocs();
    this.oauthHmacKey = this.loadOrCreateOauthHmacKey();
    this.privacyHmacKey = this.loadOrCreatePrivacyHmacKey();
    this.auditHmacKey = options.auditHmacKey && options.auditHmacKey.length >= 16 ? options.auditHmacKey : createAuditHmacKey();
    this.auditRetention = {
      maxRows: options.auditRetention?.maxRows ?? DEFAULT_AUDIT_RETENTION.maxRows,
      maxDays: options.auditRetention?.maxDays ?? DEFAULT_AUDIT_RETENTION.maxDays,
    };
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_messages_channel_seq ON messages(channel, seq)`);
  }

  mobile(board:Switchboard,dir:string,workspace:string) {
    return mobileService(this.db,board,dir,workspace);
  }

  setAuditRetention(retention: Partial<AuditRetention>): void {
    this.auditRetention = {
      maxRows: retention.maxRows ?? this.auditRetention.maxRows,
      maxDays: retention.maxDays ?? this.auditRetention.maxDays,
    };
  }

  getAuditHmacKey(): string {
    return this.auditHmacKey;
  }

  hashOauthOpaque(value: string): string {
    return hashOpaqueToken(value, this.oauthHmacKey);
  }

  getPrivacyHmacKey(): string {
    return this.privacyHmacKey;
  }

  private loadOrCreatePrivacyHmacKey(): string {
    const row = asObject<{ value: string }>(
      this.db.prepare(`SELECT value FROM schema_meta WHERE key = 'privacy_hmac_key'`).get(),
    );
    if (row?.value) return row.value;
    const key = randomBytes(32).toString('base64url');
    this.db.prepare(`INSERT INTO schema_meta (key, value) VALUES ('privacy_hmac_key', ?)`).run(key);
    return key;
  }

  getPrivacySettings(): PrivacySettings {
    this.ensurePrivacyTables();
    const row = asObject<{ enabled: number; detectors_json: string; custom_json: string }>(
      this.db.prepare(`SELECT enabled, detectors_json, custom_json FROM privacy_settings WHERE id = 1`).get(),
    );
    if (!row) return { ...DEFAULT_PRIVACY_SETTINGS, detectors: { ...DEFAULT_PRIVACY_SETTINGS.detectors }, customPatterns: [] };
    let detectors = { ...DEFAULT_PRIVACY_SETTINGS.detectors };
    let customPatterns = [] as PrivacySettings['customPatterns'];
    try {
      const parsed = JSON.parse(row.detectors_json) as Record<string, unknown>;
      detectors = { ...detectors, ...parsed } as PrivacySettings['detectors'];
    } catch {
      /* keep defaults */
    }
    try {
      const parsed = JSON.parse(row.custom_json) as unknown;
      if (Array.isArray(parsed)) customPatterns = parsed as PrivacySettings['customPatterns'];
    } catch {
      customPatterns = [];
    }
    return { enabled: row.enabled === 1, detectors, customPatterns };
  }

  setPrivacySettings(patch: unknown): PrivacySettings {
    const next = mergePrivacySettings(this.getPrivacySettings(), patch);
    this.db
      .prepare(`UPDATE privacy_settings SET enabled = ?, detectors_json = ?, custom_json = ? WHERE id = 1`)
      .run(next.enabled ? 1 : 0, JSON.stringify(next.detectors), JSON.stringify(next.customPatterns));
    return next;
  }

  setBotTrust(id: string, trustLevel: TrustLevel): Bot {
    const existing = this.getBot(id);
    if (!existing) throw new RequestError('not_found', 'Bot not found', 404);
    this.db.prepare(`UPDATE bots SET trust_level = ? WHERE id = ?`).run(trustLevel, id);
    const bot = this.getBot(id);
    if (!bot) throw new Error('bot trust update failed');
    return bot;
  }

  privacyCountsSince(sinceIso: string): { total: number; byType: Record<string, number>; byBot: Record<string, number> } {
    const rows = this.db
      .prepare(
        `SELECT bot_id, detail FROM audit_log WHERE event_type = 'privacy_redact' AND created_at >= ? ORDER BY seq DESC LIMIT 5000`,
      )
      .all(sinceIso) as unknown as { bot_id: string | null; detail: string | null }[];
    const byType: Record<string, number> = {};
    const byBot: Record<string, number> = {};
    let total = 0;
    for (const row of rows) {
      const detail = parseDetail(row.detail);
      const counts = detail && typeof detail.counts === 'object' && detail.counts && !Array.isArray(detail.counts)
        ? (detail.counts as Record<string, unknown>)
        : {};
      let rowTotal = 0;
      for (const [type, value] of Object.entries(counts)) {
        const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
        if (n <= 0) continue;
        byType[type] = (byType[type] ?? 0) + n;
        rowTotal += n;
      }
      total += rowTotal;
      if (row.bot_id) byBot[row.bot_id] = (byBot[row.bot_id] ?? 0) + rowTotal;
    }
    return { total, byType, byBot };
  }

  private loadOrCreateOauthHmacKey(): string {
    const row = asObject<{ value: string }>(
      this.db.prepare(`SELECT value FROM schema_meta WHERE key = 'oauth_hmac_key'`).get(),
    );
    if (row?.value) return row.value;
    const key = randomBytes(32).toString('base64url');
    this.db.prepare(`INSERT INTO schema_meta (key, value) VALUES ('oauth_hmac_key', ?)`).run(key);
    return key;
  }

  /** Upgrade databases created before message seq cursors, pinned memory, shared context docs, kill switch, and approvals. */
  private migrate(): void {
    const version = asObject<{ value: string }>(
      this.db.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get(),
    );
    if (
      version &&
      version.value !== '1' &&
      version.value !== '2' &&
      version.value !== '3' &&
      version.value !== '4' &&
      version.value !== '5' &&
      version.value !== '6' &&
      version.value !== '7' &&
      version.value !== '8' &&
      version.value !== '9' &&
      version.value !== '10' &&
      version.value !== '11' &&
      version.value !== '12' &&
      version.value !== '13' &&
      version.value !== '14' &&
      version.value !== '15'
    ) {
      throw new Error(`Unsupported database schema version ${version.value}`);
    }
    if (!this.columnNames('messages').includes('seq')) {
      this.rebuildMessages();
    }
    if (!this.columnNames('read_cursors').includes('last_read_seq')) {
      this.db.exec(`ALTER TABLE read_cursors ADD COLUMN last_read_seq INTEGER NOT NULL DEFAULT 0`);
      this.db.exec(`
        UPDATE read_cursors
        SET last_read_seq = COALESCE((
          SELECT MAX(messages.seq) FROM messages
          WHERE messages.channel = read_cursors.channel
            AND messages.created_at <= read_cursors.last_read_at
        ), 0)
      `);
    }
    if (!this.columnNames('memory').includes('pinned')) {
      this.db.exec(`ALTER TABLE memory ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0`);
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS context_docs (
        slug TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        version INTEGER NOT NULL,
        locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
        updated_by TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    const botColumns = this.columnNames('bots');
    if (!botColumns.includes('paused')) {
      this.db.exec(`ALTER TABLE bots ADD COLUMN paused INTEGER NOT NULL DEFAULT 0`);
    }
    if (!botColumns.includes('paused_reason')) {
      this.db.exec(`ALTER TABLE bots ADD COLUMN paused_reason TEXT`);
    }
    if (!botColumns.includes('paused_at')) {
      this.db.exec(`ALTER TABLE bots ADD COLUMN paused_at TEXT`);
    }
    if (!this.columnNames('bots').includes('trust_level')) {
      this.db.exec(`ALTER TABLE bots ADD COLUMN trust_level TEXT NOT NULL DEFAULT 'cloud'`);
    }
    this.ensurePrivacyTables();
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kill_switch (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        wakes_paused INTEGER NOT NULL DEFAULT 0 CHECK (wakes_paused IN (0, 1)),
        paused_reason TEXT,
        paused_at TEXT
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL,
        action TEXT NOT NULL,
        summary TEXT NOT NULL,
        details TEXT,
        status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
        decision_note TEXT,
        decided_by TEXT,
        created_at TEXT NOT NULL,
        decided_at TEXT,
        FOREIGN KEY (bot_id) REFERENCES bots(id)
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_approvals_status_created ON approvals(status, created_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_approvals_bot_created ON approvals(bot_id, created_at)`);
    if (!this.wakeEventsAllowPaused() || !this.wakeEventsAllowHandoff()) {
      this.rebuildWakeEvents();
    }
    this.ensureKillSwitchRow();
    this.ensureOauthTables();
    this.ensureAuditTables();
    this.ensureCheckpointTables();
    this.ensureAlertTables();
    this.ensureChannelAclTables();
    this.ensureMeetingTables();
    this.ensureBoardTaskTables();
    this.ensureUsageTables();
    this.ensureLeaseTables();
    this.ensureDigestTables();
    if (!version) {
      this.db.prepare(`INSERT INTO schema_meta (key, value) VALUES ('version', '15')`).run();
    } else if (version.value !== '15') {
      this.db.prepare(`UPDATE schema_meta SET value = '15' WHERE key = 'version'`).run();
    }
  }

  private ensureDigestTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS overnight_digest_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
        hours INTEGER NOT NULL DEFAULT 12 CHECK (hours >= 1 AND hours <= 168),
        send_hour_utc INTEGER NOT NULL DEFAULT 0 CHECK (send_hour_utc >= 0 AND send_hour_utc <= 23),
        last_sent_at TEXT,
        last_sent_day TEXT
      )
    `);
    this.ensureDigestSettingsRow();
  }

  private ensureDigestSettingsRow(): void {
    const row = this.db.prepare(`SELECT id FROM overnight_digest_settings WHERE id = 1`).get();
    if (row) return;
    this.db
      .prepare(
        `INSERT INTO overnight_digest_settings (id, enabled, hours, send_hour_utc, last_sent_at, last_sent_day)
         VALUES (1, 0, ?, ?, NULL, NULL)`,
      )
      .run(DEFAULT_DIGEST_SETTINGS.hours, DEFAULT_DIGEST_SETTINGS.sendHourUtc);
  }

  private ensureLeaseTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS file_leases (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL,
        workspace TEXT NOT NULL,
        paths_json TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        FOREIGN KEY (bot_id) REFERENCES bots(id)
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_file_leases_workspace_expires ON file_leases(workspace, expires_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_file_leases_bot_expires ON file_leases(bot_id, expires_at)`);
  }

  private ensurePrivacyTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS privacy_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
        detectors_json TEXT NOT NULL,
        custom_json TEXT NOT NULL
      )
    `);
    const row = this.db.prepare(`SELECT id FROM privacy_settings WHERE id = 1`).get();
    if (!row) {
      this.db
        .prepare(`INSERT INTO privacy_settings (id, enabled, detectors_json, custom_json) VALUES (1, 0, ?, ?)`)
        .run(JSON.stringify(DEFAULT_PRIVACY_SETTINGS.detectors), JSON.stringify([]));
    }
  }

  private ensureUsageTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS usage_ledger_events (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL,
        tokens_in INTEGER NOT NULL CHECK (tokens_in >= 0),
        tokens_out INTEGER NOT NULL CHECK (tokens_out >= 0),
        cost_micros INTEGER CHECK (cost_micros IS NULL OR cost_micros >= 0),
        model TEXT,
        ref TEXT,
        created_at TEXT NOT NULL,
        utc_day TEXT NOT NULL,
        FOREIGN KEY (bot_id) REFERENCES bots(id)
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_usage_ledger_events_bot_day ON usage_ledger_events(bot_id, utc_day)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_usage_ledger_events_day ON usage_ledger_events(utc_day)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_usage_ledger_events_created ON usage_ledger_events(created_at)`);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS usage_budget (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        global_daily_tokens INTEGER,
        global_daily_cost_micros INTEGER,
        bots_json TEXT NOT NULL
      )
    `);
    this.ensureUsageBudgetRow();
  }

  private ensureUsageBudgetRow(): void {
    const row = this.db.prepare(`SELECT id FROM usage_budget WHERE id = 1`).get();
    if (row) return;
    this.db
      .prepare(
        `INSERT INTO usage_budget (id, global_daily_tokens, global_daily_cost_micros, bots_json) VALUES (1, NULL, NULL, '{}')`,
      )
      .run();
  }

  private ensureMeetingTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meetings (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        agenda TEXT NOT NULL,
        channel TEXT NOT NULL,
        participants TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open', 'paused', 'concluded')),
        max_rounds INTEGER NOT NULL,
        current_round INTEGER NOT NULL,
        turn_count INTEGER NOT NULL,
        summary TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        concluded_at TEXT
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meeting_turns (
        id TEXT PRIMARY KEY,
        meeting_id TEXT NOT NULL,
        speaker TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('idea', 'question', 'reply', 'decision', 'human_note')),
        content TEXT NOT NULL,
        reply_to_id TEXT,
        round_number INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (meeting_id) REFERENCES meetings(id),
        FOREIGN KEY (reply_to_id) REFERENCES meeting_turns(id)
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_meetings_status_updated ON meetings(status, updated_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_meetings_channel_updated ON meetings(channel, updated_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_meeting_turns_meeting_created ON meeting_turns(meeting_id, created_at)`);
  }

  private ensureBoardTaskTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS board_tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        channel TEXT NOT NULL,
        priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
        tags TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open', 'claimed', 'in_progress', 'done', 'canceled')),
        created_by TEXT NOT NULL,
        claimed_by TEXT,
        result_summary TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        claimed_at TEXT,
        completed_at TEXT,
        FOREIGN KEY (claimed_by) REFERENCES bots(id)
      );
      CREATE TABLE IF NOT EXISTS task_routes (
        task_id TEXT PRIMARY KEY REFERENCES board_tasks(id) ON DELETE CASCADE,
        minutes INTEGER NOT NULL, pool TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS task_history (
        seq INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES board_tasks(id) ON DELETE CASCADE,
        at TEXT NOT NULL, status TEXT NOT NULL, owner TEXT, reason TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_task_history ON task_history(task_id,seq);
      CREATE TRIGGER IF NOT EXISTS task_created AFTER INSERT ON board_tasks BEGIN
        INSERT INTO task_history(task_id,at,status,owner,reason)
        VALUES(new.id,new.created_at,new.status,new.created_by,'created');
      END;
      CREATE TRIGGER IF NOT EXISTS task_changed AFTER UPDATE ON board_tasks BEGIN
        INSERT INTO task_history(task_id,at,status,owner,reason)
        VALUES(new.id,new.updated_at,new.status,new.claimed_by,'updated');
        DELETE FROM task_routes WHERE task_id=new.id AND
          (new.status NOT IN ('claimed','in_progress') OR new.claimed_by IS NOT old.claimed_by);
      END;
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_board_tasks_status_updated ON board_tasks(status, updated_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_board_tasks_channel_status ON board_tasks(channel, status)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_board_tasks_claimed_by ON board_tasks(claimed_by, status)`);
  }

  private ensureChannelAclTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS channel_acl (
        channel TEXT PRIMARY KEY,
        mode TEXT NOT NULL CHECK (mode IN ('open', 'restricted')),
        updated_at TEXT NOT NULL
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS channel_acl_members (
        channel TEXT NOT NULL,
        bot_id TEXT NOT NULL,
        access TEXT NOT NULL CHECK (access IN ('read', 'write')),
        PRIMARY KEY (channel, bot_id),
        FOREIGN KEY (channel) REFERENCES channel_acl(channel) ON DELETE CASCADE,
        FOREIGN KEY (bot_id) REFERENCES bots(id)
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_channel_acl_members_bot ON channel_acl_members(bot_id, channel)`);
  }

  private ensureAlertTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS alert_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        max_per_channel_per_hour INTEGER NOT NULL,
        dedupe_window_seconds INTEGER NOT NULL,
        timeout_ms INTEGER NOT NULL,
        max_retries INTEGER NOT NULL,
        retry_backoff_ms INTEGER NOT NULL,
        unclaimed_after_seconds INTEGER NOT NULL,
        events_json TEXT NOT NULL
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS alert_channels (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('webhook', 'slack', 'discord', 'ntfy')),
        url TEXT NOT NULL,
        secret TEXT,
        authorization TEXT,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS alert_deliveries (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        event_id TEXT NOT NULL,
        dedupe_key TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped_rate_limit', 'skipped_dedupe', 'skipped_disabled')),
        attempts INTEGER NOT NULL,
        http_status INTEGER,
        error TEXT,
        host TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_alert_deliveries_created ON alert_deliveries(created_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_alert_deliveries_channel_created ON alert_deliveries(channel_id, created_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_alert_deliveries_dedupe ON alert_deliveries(channel_id, dedupe_key, created_at)`);
    this.ensureAlertSettingsRow();
  }

  private ensureAlertSettingsRow(): void {
    const row = this.db.prepare(`SELECT id FROM alert_settings WHERE id = 1`).get();
    if (row) return;
    this.db
      .prepare(
        `INSERT INTO alert_settings (
           id, enabled, max_per_channel_per_hour, dedupe_window_seconds, timeout_ms,
           max_retries, retry_backoff_ms, unclaimed_after_seconds, events_json
         ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        DEFAULT_HUMAN_ALERTS.enabled ? 1 : 0,
        DEFAULT_HUMAN_ALERTS.maxPerChannelPerHour,
        DEFAULT_HUMAN_ALERTS.dedupeWindowSeconds,
        DEFAULT_HUMAN_ALERTS.timeoutMs,
        DEFAULT_HUMAN_ALERTS.maxRetries,
        DEFAULT_HUMAN_ALERTS.retryBackoffMs,
        DEFAULT_HUMAN_ALERTS.unclaimedAfterSeconds,
        JSON.stringify(DEFAULT_HUMAN_ALERTS.events),
      );
  }

  private ensureCheckpointTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS checkpoints (
        id TEXT PRIMARY KEY,
        schema_version TEXT NOT NULL,
        goal TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open', 'handed_off', 'claimed', 'acked', 'completed', 'cancelled')),
        done TEXT NOT NULL,
        tried TEXT NOT NULL,
        failed_approaches TEXT NOT NULL,
        current_suspicions TEXT NOT NULL,
        next_steps TEXT NOT NULL,
        files_touched TEXT NOT NULL,
        repo TEXT,
        branch TEXT,
        commit_sha TEXT,
        constraints_json TEXT NOT NULL,
        from_bot TEXT NOT NULL,
        to_bot TEXT,
        reason TEXT NOT NULL CHECK (reason IN ('usage_limit', 'context_full', 'handoff', 'end_of_day', 'blocked', 'other')),
        approval_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (from_bot) REFERENCES bots(id),
        FOREIGN KEY (to_bot) REFERENCES bots(id)
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_checkpoints_status_updated ON checkpoints(status, updated_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_checkpoints_from_bot ON checkpoints(from_bot, updated_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_checkpoints_to_bot ON checkpoints(to_bot, updated_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_checkpoints_reason ON checkpoints(reason, updated_at)`);
  }

  private ensureAuditTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS audit_log (
        seq INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        event_type TEXT NOT NULL,
        actor_kind TEXT NOT NULL CHECK (actor_kind IN ('bot', 'admin', 'system', 'oauth')),
        actor_id TEXT,
        bot_id TEXT,
        outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'denied', 'error')),
        detail TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        hash TEXT NOT NULL,
        signature TEXT
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS audit_checkpoint (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        pruned_through_seq INTEGER NOT NULL,
        anchor_hash TEXT NOT NULL,
        pruned_count INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_audit_bot_created ON audit_log(bot_id, created_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_audit_type_created ON audit_log(event_type, created_at)`);
  }

  private ensureOauthTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS oauth_clients (
        client_id TEXT PRIMARY KEY,
        client_name TEXT NOT NULL,
        redirect_uris TEXT NOT NULL,
        token_endpoint_auth_method TEXT NOT NULL CHECK (token_endpoint_auth_method IN ('none', 'client_secret_post')),
        client_secret_hash TEXT,
        created_at TEXT NOT NULL
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS oauth_codes (
        code_hash TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        bot_id TEXT NOT NULL,
        code_challenge TEXT NOT NULL,
        resource TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        consumed INTEGER NOT NULL DEFAULT 0 CHECK (consumed IN (0, 1)),
        FOREIGN KEY (client_id) REFERENCES oauth_clients(client_id),
        FOREIGN KEY (bot_id) REFERENCES bots(id)
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS oauth_grants (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        bot_id TEXT NOT NULL,
        access_token_hash TEXT NOT NULL UNIQUE,
        refresh_token_hash TEXT NOT NULL UNIQUE,
        access_expires_at TEXT NOT NULL,
        refresh_expires_at TEXT NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (client_id) REFERENCES oauth_clients(client_id),
        FOREIGN KEY (bot_id) REFERENCES bots(id)
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS oauth_csrf (
        csrf_hash TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )
    `);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_oauth_codes_expires ON oauth_codes(expires_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_oauth_grants_bot ON oauth_grants(bot_id, created_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_oauth_csrf_expires ON oauth_csrf(expires_at)`);
  }

  private wakeEventsAllowPaused(): boolean {
    const row = asObject<{ sql: string | null }>(
      this.db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'wake_events'`).get(),
    );
    return Boolean(row?.sql && row.sql.includes('skipped_paused'));
  }

  private wakeEventsAllowHandoff(): boolean {
    const row = asObject<{ sql: string | null }>(
      this.db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'wake_events'`).get(),
    );
    return Boolean(row?.sql && row.sql.includes("'handoff'"));
  }

  private rebuildWakeEvents(): void {
    this.db.exec('PRAGMA foreign_keys = OFF');
    this.db.exec('BEGIN');
    try {
      this.db.exec(`
        CREATE TABLE wake_events_v4 (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL,
          event_id TEXT NOT NULL,
          reason TEXT NOT NULL CHECK (reason IN ('mention', 'assignment', 'handoff')),
          status TEXT NOT NULL CHECK (status IN ('sent', 'blocked_hop_limit', 'blocked_cooldown', 'blocked_budget', 'failed', 'skipped_paused')),
          hop_count INTEGER NOT NULL,
          detail TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (bot_id) REFERENCES bots(id)
        )
      `);
      this.db.exec(`
        INSERT INTO wake_events_v4 (id, bot_id, event_id, reason, status, hop_count, detail, created_at)
        SELECT id, bot_id, event_id, reason, status, hop_count, detail, created_at FROM wake_events
      `);
      this.db.exec('DROP TABLE wake_events');
      this.db.exec('ALTER TABLE wake_events_v4 RENAME TO wake_events');
      this.db.exec('COMMIT');
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* keep the original error */
      }
      this.db.exec('PRAGMA foreign_keys = ON');
      throw error;
    }
    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_wakes_bot_created ON wake_events(bot_id, created_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_wakes_created ON wake_events(created_at)`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_wakes_dedupe ON wake_events(bot_id, event_id, created_at)`);
  }

  private ensureKillSwitchRow(): void {
    this.db
      .prepare(
        `INSERT INTO kill_switch (id, wakes_paused, paused_reason, paused_at)
         VALUES (1, 0, NULL, NULL)
         ON CONFLICT(id) DO NOTHING`,
      )
      .run();
  }

  private ensureDefaultContextDocs(): void {
    const now = new Date().toISOString();
    for (const slug of CONTEXT_SLUGS) {
      if (this.getContextDoc(slug)) continue;
      this.db
        .prepare(
          `INSERT INTO context_docs (slug, title, content, version, locked, updated_by, updated_at)
           VALUES (?, ?, ?, 1, 0, 'system', ?)`,
        )
        .run(slug, defaultTitle(slug), starterContent(slug), now);
    }
  }

  private columnNames(table: string): string[] {
    const rows = this.db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
    return rows.map((row) => row.name);
  }

  private rebuildMessages(): void {
    this.db.exec('PRAGMA foreign_keys = OFF');
    this.db.exec('BEGIN');
    try {
      this.db.exec(`
        CREATE TABLE messages_v2 (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          channel TEXT NOT NULL,
          author_id TEXT NOT NULL,
          body TEXT NOT NULL,
          mentions TEXT NOT NULL,
          tags TEXT NOT NULL,
          reply_to TEXT,
          hop_count INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (author_id) REFERENCES bots(id),
          FOREIGN KEY (reply_to) REFERENCES messages(id)
        )
      `);
      const rows = this.db
        .prepare(
          `SELECT id, channel, author_id, body, mentions, tags, reply_to, hop_count, created_at
           FROM messages ORDER BY rowid ASC`,
        )
        .all() as unknown as Array<Omit<MessageRow, 'seq'>>;
      const insert = this.db.prepare(
        `INSERT INTO messages_v2 (id, channel, author_id, body, mentions, tags, reply_to, hop_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const row of rows) {
        insert.run(row.id, row.channel, row.author_id, row.body, row.mentions, row.tags, row.reply_to, row.hop_count, row.created_at);
      }
      this.db.exec('DROP TABLE messages');
      this.db.exec('ALTER TABLE messages_v2 RENAME TO messages');
      this.db.exec('COMMIT');
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* keep the original error */
      }
      this.db.exec('PRAGMA foreign_keys = ON');
      throw error;
    }
    this.db.exec('PRAGMA foreign_keys = ON');
  }

  getAlertSettings(): HumanAlertSettings {
    this.ensureAlertSettingsRow();
    const row = asObject<{
      enabled: number;
      max_per_channel_per_hour: number;
      dedupe_window_seconds: number;
      timeout_ms: number;
      max_retries: number;
      retry_backoff_ms: number;
      unclaimed_after_seconds: number;
      events_json: string;
    }>(this.db.prepare(`SELECT * FROM alert_settings WHERE id = 1`).get());
    if (!row) return { ...DEFAULT_HUMAN_ALERTS, events: { ...DEFAULT_HUMAN_ALERTS.events } };
    let events = { ...DEFAULT_HUMAN_ALERTS.events };
    try {
      const parsed = JSON.parse(row.events_json) as Record<string, unknown>;
      events = mergeAlertSettings(DEFAULT_HUMAN_ALERTS, {
        events: {
          approval_requested: parsed.approval_requested !== false,
          circuit_breaker_tripped: parsed.circuit_breaker_tripped !== false,
          kill_switch_on: parsed.kill_switch_on !== false,
          kill_switch_off: parsed.kill_switch_off !== false,
          checkpoint_handoff_created: parsed.checkpoint_handoff_created !== false,
          checkpoint_handoff_unclaimed: parsed.checkpoint_handoff_unclaimed !== false,
          audit_verify_failed: parsed.audit_verify_failed !== false,
          budget_guard_tripped: parsed.budget_guard_tripped !== false,
          overnight_digest: parsed.overnight_digest !== false,
        },
      }).events;
    } catch {
      /* keep defaults */
    }
    return {
      enabled: row.enabled === 1,
      maxPerChannelPerHour: Number(row.max_per_channel_per_hour),
      dedupeWindowSeconds: Number(row.dedupe_window_seconds),
      timeoutMs: Number(row.timeout_ms),
      maxRetries: Number(row.max_retries),
      retryBackoffMs: Number(row.retry_backoff_ms),
      unclaimedAfterSeconds: Number(row.unclaimed_after_seconds),
      events,
    };
  }

  setAlertSettings(settings: HumanAlertSettings): HumanAlertSettings {
    this.ensureAlertSettingsRow();
    this.db
      .prepare(
        `UPDATE alert_settings SET
           enabled = ?, max_per_channel_per_hour = ?, dedupe_window_seconds = ?, timeout_ms = ?,
           max_retries = ?, retry_backoff_ms = ?, unclaimed_after_seconds = ?, events_json = ?
         WHERE id = 1`,
      )
      .run(
        settings.enabled ? 1 : 0,
        settings.maxPerChannelPerHour,
        settings.dedupeWindowSeconds,
        settings.timeoutMs,
        settings.maxRetries,
        settings.retryBackoffMs,
        settings.unclaimedAfterSeconds,
        JSON.stringify(settings.events),
      );
    return this.getAlertSettings();
  }

  listAlertChannels(): AlertChannel[] {
    const rows = this.db
      .prepare(`SELECT * FROM alert_channels ORDER BY created_at ASC`)
      .all() as unknown as AlertChannelRow[];
    return rows.map(mapAlertChannel).filter((channel): channel is AlertChannel => channel !== null);
  }

  getAlertChannel(id: string): AlertChannel | null {
    const row = asObject<AlertChannelRow>(this.db.prepare(`SELECT * FROM alert_channels WHERE id = ?`).get(id));
    return row ? mapAlertChannel(row) : null;
  }

  upsertAlertChannel(channel: AlertChannel): AlertChannel {
    this.db
      .prepare(
        `INSERT INTO alert_channels (id, type, url, secret, authorization, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           type = excluded.type,
           url = excluded.url,
           secret = excluded.secret,
           authorization = excluded.authorization,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at`,
      )
      .run(
        channel.id,
        channel.type,
        channel.url,
        channel.secret,
        channel.authorization,
        channel.enabled ? 1 : 0,
        channel.createdAt,
        channel.updatedAt,
      );
    const saved = this.getAlertChannel(channel.id);
    if (!saved) throw new Error('alert channel upsert failed');
    return saved;
  }

  deleteAlertChannel(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM alert_channels WHERE id = ?`).run(id);
    return Number(result.changes) > 0;
  }

  replaceAlertChannels(channels: AlertChannel[]): void {
    this.transaction(() => {
      this.db.prepare(`DELETE FROM alert_channels`).run();
      for (const channel of channels) this.upsertAlertChannel(channel);
    });
  }

  insertAlertDelivery(input: AlertDelivery): AlertDelivery {
    this.db
      .prepare(
        `INSERT INTO alert_deliveries (
           id, channel_id, event_type, event_id, dedupe_key, status, attempts, http_status, error, host, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.channelId,
        input.eventType,
        input.eventId,
        input.dedupeKey,
        input.status,
        input.attempts,
        input.httpStatus,
        input.error,
        input.host,
        input.createdAt,
        input.updatedAt,
      );
    return input;
  }

  listAlertDeliveries(limit: number): AlertDelivery[] {
    const rows = this.db
      .prepare(`SELECT * FROM alert_deliveries ORDER BY created_at DESC LIMIT ?`)
      .all(limit) as unknown as AlertDeliveryRow[];
    return rows.map(mapAlertDelivery).filter((row): row is AlertDelivery => row !== null);
  }

  findRecentAlertDelivery(channelId: string, dedupeKey: string, since: string): AlertDelivery | null {
    const row = asObject<AlertDeliveryRow>(
      this.db
        .prepare(
          `SELECT * FROM alert_deliveries
           WHERE channel_id = ? AND dedupe_key = ? AND created_at >= ? AND status IN ('sent', 'failed')
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(channelId, dedupeKey, since),
    );
    return row ? mapAlertDelivery(row) : null;
  }

  countAlertAttemptsSince(channelId: string, since: string): number {
    const row = asObject<{ n: number }>(
      this.db
        .prepare(
          `SELECT COUNT(*) AS n FROM alert_deliveries
           WHERE channel_id = ? AND created_at >= ? AND status IN ('sent', 'failed')`,
        )
        .get(channelId, since),
    );
    return Number(row?.n ?? 0);
  }

  listUnclaimedHandoffs(olderThanIso: string, limit: number): Checkpoint[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM checkpoints
         WHERE status = 'handed_off' AND updated_at <= ?
         ORDER BY updated_at ASC
         LIMIT ?`,
      )
      .all(olderThanIso, limit) as unknown as CheckpointRow[];
    return rows.map(mapCheckpoint);
  }

  insertMeeting(input: Meeting): Meeting {
    this.db
      .prepare(
        `INSERT INTO meetings (
          id, title, agenda, channel, participants, status, max_rounds, current_round, turn_count,
          summary, created_by, created_at, updated_at, concluded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.title,
        input.agenda,
        input.channel,
        JSON.stringify(input.participants),
        input.status,
        input.maxRounds,
        input.currentRound,
        input.turnCount,
        input.summary,
        input.createdBy,
        input.createdAt,
        input.updatedAt,
        input.concludedAt,
      );
    const saved = this.getMeeting(input.id);
    if (!saved) throw new Error('meeting insert failed');
    return saved;
  }

  getMeeting(id: string): Meeting | null {
    const row = asObject<MeetingRow>(this.db.prepare(`SELECT * FROM meetings WHERE id = ?`).get(id));
    return row ? mapMeeting(row) : null;
  }

  listMeetings(options: { status: MeetingStatus | null; channel: string | null; limit: number }): Meeting[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM meetings
         WHERE (? IS NULL OR status = ?)
           AND (? IS NULL OR channel = ?)
         ORDER BY updated_at DESC
         LIMIT ?`,
      )
      .all(options.status, options.status, options.channel, options.channel, options.limit) as unknown as MeetingRow[];
    return rows.map(mapMeeting);
  }

  updateMeeting(input: Meeting): Meeting {
    const result = this.db
      .prepare(
        `UPDATE meetings SET
          title = ?, agenda = ?, channel = ?, participants = ?, status = ?, max_rounds = ?,
          current_round = ?, turn_count = ?, summary = ?, updated_at = ?, concluded_at = ?
         WHERE id = ?`,
      )
      .run(
        input.title,
        input.agenda,
        input.channel,
        JSON.stringify(input.participants),
        input.status,
        input.maxRounds,
        input.currentRound,
        input.turnCount,
        input.summary,
        input.updatedAt,
        input.concludedAt,
        input.id,
      );
    if (Number(result.changes) !== 1) throw new Error('meeting update failed');
    const saved = this.getMeeting(input.id);
    if (!saved) throw new Error('meeting update failed');
    return saved;
  }

  insertMeetingTurn(input: MeetingTurn): MeetingTurn {
    this.db
      .prepare(
        `INSERT INTO meeting_turns (
          id, meeting_id, speaker, kind, content, reply_to_id, round_number, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.meetingId,
        input.speaker,
        input.kind,
        input.content,
        input.replyToId,
        input.roundNumber,
        input.createdAt,
      );
    const saved = this.getMeetingTurn(input.id);
    if (!saved) throw new Error('meeting turn insert failed');
    return saved;
  }

  getMeetingTurn(id: string): MeetingTurn | null {
    const row = asObject<MeetingTurnRow>(this.db.prepare(`SELECT * FROM meeting_turns WHERE id = ?`).get(id));
    return row ? mapMeetingTurn(row) : null;
  }

  listMeetingTurns(meetingId: string, limit: number): MeetingTurn[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM meeting_turns
         WHERE meeting_id = ?
         ORDER BY created_at ASC, id ASC
         LIMIT ?`,
      )
      .all(meetingId, limit) as unknown as MeetingTurnRow[];
    return rows.map(mapMeetingTurn);
  }

  countMeetingBotTurns(meetingId: string): number {
    const row = asObject<{ n: number }>(
      this.db
        .prepare(`SELECT COUNT(*) AS n FROM meeting_turns WHERE meeting_id = ? AND speaker != 'human'`)
        .get(meetingId),
    );
    return Number(row?.n ?? 0);
  }

  insertUsageEvent(event: UsageEvent): UsageEvent {
    this.db
      .prepare(
        `INSERT INTO usage_ledger_events (id, bot_id, tokens_in, tokens_out, cost_micros, model, ref, created_at, utc_day)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.id,
        event.botId,
        event.tokensIn,
        event.tokensOut,
        event.costMicros,
        event.model,
        event.ref,
        event.createdAt,
        event.utcDay,
      );
    return event;
  }

  countUsageReportsSince(botId: string, sinceIso: string): number {
    const row = asObject<{ n: number }>(
      this.db
        .prepare(`SELECT COUNT(*) AS n FROM usage_ledger_events WHERE bot_id = ? AND created_at >= ?`)
        .get(botId, sinceIso),
    );
    return Number(row?.n ?? 0);
  }

  sumUsage(options: { botId: string | null; utcDayFrom: string; utcDayTo: string }): UsageTotals {
    const row = asObject<{
      tokens_in: number | null;
      tokens_out: number | null;
      cost_micros: number | null;
      reports: number | null;
    }>(
      this.db
        .prepare(
          `SELECT
             COALESCE(SUM(tokens_in), 0) AS tokens_in,
             COALESCE(SUM(tokens_out), 0) AS tokens_out,
             COALESCE(SUM(cost_micros), 0) AS cost_micros,
             COUNT(*) AS reports
           FROM usage_ledger_events
           WHERE utc_day >= ? AND utc_day <= ? AND (? IS NULL OR bot_id = ?)`,
        )
        .get(options.utcDayFrom, options.utcDayTo, options.botId, options.botId),
    );
    return totalsFromParts(
      Number(row?.tokens_in ?? 0),
      Number(row?.tokens_out ?? 0),
      Number(row?.cost_micros ?? 0),
      Number(row?.reports ?? 0),
    );
  }

  listUsageEvents(options: { botId: string | null; limit: number }): UsageEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM usage_ledger_events
         WHERE (? IS NULL OR bot_id = ?)
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(options.botId, options.botId, options.limit) as unknown as UsageEventRow[];
    return rows.map(mapUsageEvent);
  }

  listUsageForExport(limit: number): UsageEvent[] {
    const rows = this.db
      .prepare(`SELECT * FROM usage_ledger_events ORDER BY created_at ASC LIMIT ?`)
      .all(limit) as unknown as UsageEventRow[];
    return rows.map(mapUsageEvent);
  }

  getUsageBudget(): UsageBudget {
    this.ensureUsageBudgetRow();
    const row = asObject<{
      global_daily_tokens: number | null;
      global_daily_cost_micros: number | null;
      bots_json: string;
    }>(this.db.prepare(`SELECT global_daily_tokens, global_daily_cost_micros, bots_json FROM usage_budget WHERE id = 1`).get());
    if (!row) return { ...EMPTY_USAGE_BUDGET, bots: {} };
    return {
      globalDailyTokens: row.global_daily_tokens === null ? null : Number(row.global_daily_tokens),
      globalDailyCostUsd: row.global_daily_cost_micros === null ? null : microsToCostUsd(Number(row.global_daily_cost_micros)),
      bots: parseUsageBudgetBots(row.bots_json),
    };
  }

  setUsageBudget(budget: UsageBudget): UsageBudget {
    this.ensureUsageBudgetRow();
    const botsJson: Record<string, { dailyTokens: number | null; dailyCostUsd: string | null }> = {};
    for (const [botId, cap] of Object.entries(budget.bots)) {
      botsJson[botId] = { dailyTokens: cap.dailyTokens, dailyCostUsd: cap.dailyCostUsd };
    }
    this.db
      .prepare(
        `UPDATE usage_budget SET global_daily_tokens = ?, global_daily_cost_micros = ?, bots_json = ? WHERE id = 1`,
      )
      .run(
        budget.globalDailyTokens,
        budget.globalDailyCostUsd === null ? null : costUsdStringToMicros(budget.globalDailyCostUsd),
        JSON.stringify(botsJson),
      );
    return this.getUsageBudget();
  }

  usageDayWindow(now: Date): { today: string; weekFrom: string } {
    return { today: utcDayFrom(now), weekFrom: utcDaysAgo(now, 6) };
  }

  insertFileLease(lease: FileLease): FileLease {
    this.db
      .prepare(
        `INSERT INTO file_leases (id, bot_id, workspace, paths_json, note, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        lease.id,
        lease.botId,
        lease.workspace,
        JSON.stringify(lease.paths),
        lease.note,
        lease.createdAt,
        lease.expiresAt,
      );
    return lease;
  }

  getFileLease(id: string): FileLease | null {
    const row = this.db.prepare(`SELECT * FROM file_leases WHERE id = ?`).get(id) as FileLeaseRow | undefined;
    return row ? mapFileLease(row) : null;
  }

  listActiveFileLeases(options: {
    nowIso: string;
    workspace: string | null;
    botId: string | null;
    limit: number;
  }): FileLease[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM file_leases
         WHERE expires_at > ?
           AND (? IS NULL OR workspace = ?)
           AND (? IS NULL OR bot_id = ?)
         ORDER BY expires_at ASC, created_at ASC
         LIMIT ?`,
      )
      .all(
        options.nowIso,
        options.workspace,
        options.workspace,
        options.botId,
        options.botId,
        options.limit,
      ) as unknown as FileLeaseRow[];
    return rows.map(mapFileLease).filter((lease): lease is FileLease => lease !== null);
  }

  countActiveFileLeasesForBot(botId: string, nowIso: string): number {
    const row = asObject<{ n: number }>(
      this.db
        .prepare(`SELECT COUNT(*) AS n FROM file_leases WHERE bot_id = ? AND expires_at > ?`)
        .get(botId, nowIso),
    );
    return Number(row?.n ?? 0);
  }

  listExpiredFileLeases(nowIso: string): FileLease[] {
    const rows = this.db
      .prepare(`SELECT * FROM file_leases WHERE expires_at <= ?`)
      .all(nowIso) as unknown as FileLeaseRow[];
    return rows.map(mapFileLease).filter((lease): lease is FileLease => lease !== null);
  }

  deleteExpiredFileLeases(nowIso: string): number {
    const result = this.db.prepare(`DELETE FROM file_leases WHERE expires_at <= ?`).run(nowIso);
    return Number(result.changes ?? 0);
  }

  updateFileLeaseExpiry(id: string, expiresAt: string): FileLease | null {
    this.db.prepare(`UPDATE file_leases SET expires_at = ? WHERE id = ?`).run(expiresAt, id);
    return this.getFileLease(id);
  }

  deleteFileLease(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM file_leases WHERE id = ?`).run(id);
    return Number(result.changes ?? 0) > 0;
  }

  close(): void {
    this.db.close();
  }

  submitOnce<T>(scope: string, key: string | undefined, input: unknown, submit: () => T) {
    if (key === undefined) return { value: this.transaction(submit), replay: false };
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(key)) throw new RequestError('invalid_input','Invalid request key');
    const digest = requestHash('sha256').update(JSON.stringify(input)).digest('hex');
    return this.transaction(() => {
      const now = Date.now();
      this.db.prepare('DELETE FROM submission_receipts WHERE created < ?').run(now - 86400000);
      const row = this.db.prepare('SELECT digest,result FROM submission_receipts WHERE scope=? AND request=?').get(scope,key);
      if (row) {
        if (row.digest !== digest) throw new RequestError('conflict','Request key already used',409);
        return { value: JSON.parse(String(row.result)) as T, replay: true };
      }
      const value = submit();
      this.db.prepare('INSERT INTO submission_receipts VALUES(?,?,?,?,?)').run(scope,key,digest,JSON.stringify(value),now);
      return { value, replay: false };
    });
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* the original error is the one that matters */
      }
      throw error;
    }
  }

  upsertBot(input: UpsertBotInput): Bot {
    const existing = this.getBot(input.id);
    const now = new Date().toISOString();
    const trustLevel = input.trustLevel ?? existing?.trustLevel ?? 'cloud';
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO bots (
            id, name, vendor, token_hash, wake_mode, wake_url, wake_secret, wake_authorization, email, created_at, enabled, trust_level
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.name,
          input.vendor,
          input.tokenHash,
          input.wakeMode,
          input.wakeUrl,
          input.wakeSecret,
          input.wakeAuthorization,
          input.email,
          now,
          input.enabled === false ? 0 : 1,
          trustLevel,
        );
    } else {
      this.db
        .prepare(
          `UPDATE bots SET
            name = ?, vendor = ?, token_hash = ?, wake_mode = ?, wake_url = ?, wake_secret = ?,
            wake_authorization = ?, email = ?, enabled = ?, trust_level = ?
          WHERE id = ?`,
        )
        .run(
          input.name,
          input.vendor,
          input.tokenHash,
          input.wakeMode,
          input.wakeUrl,
          input.wakeSecret,
          input.wakeAuthorization,
          input.email,
          input.enabled === false ? 0 : 1,
          trustLevel,
          input.id,
        );
    }
    const bot = this.getBot(input.id);
    if (!bot) throw new Error('bot upsert failed');
    return bot;
  }

  deleteBot(id: string): void {
    this.db.prepare(`DELETE FROM bots WHERE id = ?`).run(id);
  }

  appendAudit(input: AuditAppendInput): AuditEvent {
    return this.transaction(() => this.appendAuditLocked(input, true));
  }

  listAudit(options: {
    botId: string | null;
    eventType: string | null;
    since: string | null;
    until: string | null;
    limit: number;
    offset: number;
  }): { events: AuditEvent[]; total: number } {
    const totalRow = asObject<{ n: number }>(
      this.db
        .prepare(
          `SELECT COUNT(*) AS n FROM audit_log
           WHERE (? IS NULL OR bot_id = ?)
             AND (? IS NULL OR event_type = ?)
             AND (? IS NULL OR created_at >= ?)
             AND (? IS NULL OR created_at <= ?)`,
        )
        .get(
          options.botId,
          options.botId,
          options.eventType,
          options.eventType,
          options.since,
          options.since,
          options.until,
          options.until,
        ),
    );
    const rows = this.db
      .prepare(
        `SELECT * FROM audit_log
         WHERE (? IS NULL OR bot_id = ?)
           AND (? IS NULL OR event_type = ?)
           AND (? IS NULL OR created_at >= ?)
           AND (? IS NULL OR created_at <= ?)
         ORDER BY seq DESC
         LIMIT ? OFFSET ?`,
      )
      .all(
        options.botId,
        options.botId,
        options.eventType,
        options.eventType,
        options.since,
        options.since,
        options.until,
        options.until,
        options.limit,
        options.offset,
      ) as unknown as AuditRow[];
    return { events: rows.map(mapAudit), total: Number(totalRow?.n ?? 0) };
  }

  listAuditSince(since: string, eventTypes: readonly string[], limit: number): AuditEvent[] {
    if (eventTypes.length === 0) return [];
    const allowed = eventTypes.filter((item) => item === 'budget_guard' || item === 'bot_pause' || item === 'overnight_digest');
    if (allowed.length === 0) return [];
    const placeholders = allowed.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT * FROM audit_log
         WHERE created_at >= ? AND event_type IN (${placeholders})
         ORDER BY seq DESC
         LIMIT ?`,
      )
      .all(since, ...allowed, limit) as unknown as AuditRow[];
    return rows.map(mapAudit);
  }

  getDigestSettings(): OvernightDigestSettings {
    this.ensureDigestTables();
    const row = asObject<{
      enabled: number;
      hours: number;
      send_hour_utc: number;
      last_sent_at: string | null;
      last_sent_day: string | null;
    }>(this.db.prepare(`SELECT * FROM overnight_digest_settings WHERE id = 1`).get());
    if (!row) return { ...DEFAULT_DIGEST_SETTINGS };
    return {
      enabled: row.enabled === 1,
      hours: Number(row.hours),
      sendHourUtc: Number(row.send_hour_utc),
      lastSentAt: row.last_sent_at,
      lastSentDay: row.last_sent_day,
    };
  }

  setDigestSettings(
    patch: Partial<Pick<OvernightDigestSettings, 'enabled' | 'hours' | 'sendHourUtc'>>,
  ): OvernightDigestSettings {
    const next = mergeDigestSettings(this.getDigestSettings(), patch);
    if (!Number.isInteger(next.hours) || next.hours < 1 || next.hours > 168) {
      throw new Error('hours must be an integer from 1 to 168');
    }
    if (!Number.isInteger(next.sendHourUtc) || next.sendHourUtc < 0 || next.sendHourUtc > 23) {
      throw new Error('sendHourUtc must be an integer from 0 to 23');
    }
    this.db
      .prepare(
        `UPDATE overnight_digest_settings
         SET enabled = ?, hours = ?, send_hour_utc = ?
         WHERE id = 1`,
      )
      .run(next.enabled ? 1 : 0, next.hours, next.sendHourUtc);
    return this.getDigestSettings();
  }

  markDigestSent(sentAt: string, sentDay: string): OvernightDigestSettings {
    this.ensureDigestTables();
    this.db
      .prepare(`UPDATE overnight_digest_settings SET last_sent_at = ?, last_sent_day = ? WHERE id = 1`)
      .run(sentAt, sentDay);
    return this.getDigestSettings();
  }

  listAuditForExport(limit: number): AuditEvent[] {
    const rows = this.db
      .prepare(`SELECT * FROM audit_log ORDER BY seq ASC LIMIT ?`)
      .all(limit) as unknown as AuditRow[];
    return rows.map(mapAudit);
  }

  listAllAuditEvents(): AuditEvent[] {
    const rows = this.db.prepare(`SELECT * FROM audit_log ORDER BY seq ASC`).all() as unknown as AuditRow[];
    return rows.map(mapAudit);
  }

  getAuditCheckpoint(): AuditCheckpoint | null {
    const row = asObject<{
      pruned_through_seq: number;
      anchor_hash: string;
      pruned_count: number;
      updated_at: string;
    }>(this.db.prepare(`SELECT pruned_through_seq, anchor_hash, pruned_count, updated_at FROM audit_checkpoint WHERE id = 1`).get());
    if (!row) return null;
    return {
      prunedThroughSeq: Number(row.pruned_through_seq),
      anchorHash: row.anchor_hash,
      prunedCount: Number(row.pruned_count),
      updatedAt: row.updated_at,
    };
  }

  verifyAudit(hmacKey: string | null = this.auditHmacKey): AuditVerifyResult {
    return verifyAuditChain(this.listAllAuditEvents(), this.getAuditCheckpoint(), hmacKey);
  }

  pruneAudit(now = new Date()): { pruned: number; checkpoint: AuditCheckpoint | null } {
    return this.transaction(() => this.pruneAuditLocked(now));
  }

  private appendAuditLocked(input: AuditAppendInput, prune: boolean): AuditEvent {
    const last = asObject<{ seq: number; hash: string }>(
      this.db.prepare(`SELECT seq, hash FROM audit_log ORDER BY seq DESC LIMIT 1`).get(),
    );
    const checkpoint = this.getAuditCheckpoint();
    const seq = last ? Number(last.seq) + 1 : (checkpoint?.prunedThroughSeq ?? 0) + 1;
    const prevHash = last ? last.hash : (checkpoint?.anchorHash ?? AUDIT_GENESIS_HASH);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const detail = sanitizeAuditDetail(input.detail);
    const actorId = this.publicAuditId(input.actorId);
    const botId = this.publicAuditId(input.botId);
    const id = createId('aud');
    const hash = hashAuditPayload({
      seq,
      id,
      createdAt,
      eventType: input.eventType,
      actorKind: input.actorKind,
      actorId,
      botId,
      outcome: input.outcome,
      detail,
      prevHash,
    }, this.auditHmacKey);
    const signature = signAuditHash(hash, this.auditHmacKey);
    this.db
      .prepare(
        `INSERT INTO audit_log (
          seq, id, created_at, event_type, actor_kind, actor_id, bot_id, outcome, detail, prev_hash, hash, signature
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        seq,
        id,
        createdAt,
        input.eventType,
        input.actorKind,
        actorId,
        botId,
        input.outcome,
        JSON.stringify(detail),
        prevHash,
        hash,
        signature,
      );
    if (prune) this.pruneAuditLocked(new Date(createdAt));
    const saved = asObject<AuditRow>(this.db.prepare(`SELECT * FROM audit_log WHERE seq = ?`).get(seq));
    if (!saved) throw new Error('audit insert failed');
    return mapAudit(saved);
  }

  private pruneAuditLocked(now: Date): { pruned: number; checkpoint: AuditCheckpoint | null } {
    const maxRows = this.auditRetention.maxRows;
    const maxDays = this.auditRetention.maxDays;
    const countRow = asObject<{ n: number }>(this.db.prepare(`SELECT COUNT(*) AS n FROM audit_log`).get());
    const count = Number(countRow?.n ?? 0);
    const cutoff = new Date(now.getTime() - maxDays * 24 * 60 * 60 * 1000).toISOString();
    const overflow = Math.max(0, count - maxRows);
    const expired = asObject<{ n: number }>(
      this.db.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE created_at < ?`).get(cutoff),
    );
    const expiredCount = Number(expired?.n ?? 0);
    const toPrune = Math.max(overflow, expiredCount);
    if (toPrune <= 0) return { pruned: 0, checkpoint: this.getAuditCheckpoint() };

    const boundary = asObject<AuditRow>(
      this.db.prepare(`SELECT * FROM audit_log ORDER BY seq ASC LIMIT 1 OFFSET ?`).get(toPrune - 1),
    );
    if (!boundary) return { pruned: 0, checkpoint: this.getAuditCheckpoint() };
    const previous = this.getAuditCheckpoint();
    const prunedCount = (previous?.prunedCount ?? 0) + toPrune;
    const updatedAt = now.toISOString();
    this.db
      .prepare(
        `INSERT INTO audit_checkpoint (id, pruned_through_seq, anchor_hash, pruned_count, updated_at)
         VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           pruned_through_seq = excluded.pruned_through_seq,
           anchor_hash = excluded.anchor_hash,
           pruned_count = excluded.pruned_count,
           updated_at = excluded.updated_at`,
      )
      .run(boundary.seq, boundary.hash, prunedCount, updatedAt);
    this.db.prepare(`DELETE FROM audit_log WHERE seq <= ?`).run(boundary.seq);
    this.appendAuditLocked(
      {
        eventType: 'audit_prune',
        actorKind: 'system',
        actorId: 'system',
        botId: null,
        outcome: 'ok',
        detail: { pruned: toPrune, prunedThroughSeq: boundary.seq },
        createdAt: updatedAt,
      },
      false,
    );
    return { pruned: toPrune, checkpoint: this.getAuditCheckpoint() };
  }

  getBot(id: string): Bot | null {
    const row = asObject<BotRow>(this.db.prepare(`SELECT * FROM bots WHERE id = ?`).get(id));
    return row ? mapBot(row) : null;
  }

  listBots(): Bot[] {
    const rows = this.db.prepare(`SELECT * FROM bots ORDER BY created_at ASC`).all() as unknown as BotRow[];
    return rows.map(mapBot);
  }

  /**
   * Compare the presented bearer token with every enabled bot hash.
   * The loop always runs to completion so a match does not return early.
   */
  authenticate(token: string): Bot | null {
    const usable = token.length >= 8 && token.length <= 512;
    const presented = usable ? hashToken(token) : dummyTokenHash();
    const rows = this.db.prepare(`SELECT * FROM bots WHERE enabled = 1`).all() as unknown as BotRow[];
    if (rows.length === 0) {
      safeEqualHex(presented, dummyTokenHash());
      return null;
    }
    let found: BotRow | undefined;
    for (const row of rows) {
      if (safeEqualHex(presented, row.token_hash) && usable) found = row;
    }
    return found ? mapBot(found) : null;
  }

  touchLastSeen(id: string, at: string): void {
    this.db.prepare(`UPDATE bots SET last_seen_at = ? WHERE id = ?`).run(at, id);
  }

  insertMessage(input: NewMessageInput): Message {
    this.db
      .prepare(
        `INSERT INTO messages (id, channel, author_id, body, mentions, tags, reply_to, hop_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.channel,
        input.authorId,
        input.body,
        JSON.stringify(input.mentions),
        JSON.stringify(input.tags),
        input.replyTo,
        input.hopCount,
        input.createdAt,
      );
    const message = this.getMessage(input.id);
    if (!message) throw new Error('message insert failed');
    return message;
  }

  getMessage(id: string): Message | null {
    const row = asObject<MessageRow>(this.db.prepare(`SELECT * FROM messages WHERE id = ?`).get(id));
    return row ? mapMessage(row) : null;
  }

  listMessages(options: {
    channel: string;
    afterSeq: number | null;
    afterTime: string | null;
    excludeAuthor: string | null;
    limit: number;
  }): Message[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM messages
         WHERE channel = ?
           AND (? IS NULL OR seq > ?)
           AND (? IS NULL OR created_at > ?)
           AND (? IS NULL OR author_id != ?)
         ORDER BY seq ASC
         LIMIT ?`,
      )
      .all(
        options.channel,
        options.afterSeq,
        options.afterSeq,
        options.afterTime,
        options.afterTime,
        options.excludeAuthor,
        options.excludeAuthor,
        options.limit,
      ) as unknown as MessageRow[];
    return rows.map(mapMessage);
  }

  listMessagesSince(since: string, limit: number): Message[] {
    const rows = this.db
      .prepare(`SELECT * FROM messages WHERE created_at >= ? ORDER BY created_at DESC LIMIT ?`)
      .all(since, limit) as unknown as MessageRow[];
    return rows.map(mapMessage);
  }

  listRecentMessages(limit: number, channel?: string): Message[] {
    const rows = this.db
      .prepare(`SELECT * FROM messages ${channel ? 'WHERE channel = ?' : ''} ORDER BY seq DESC LIMIT ?`)
      .all(...(channel ? [channel, limit] : [limit])) as unknown as MessageRow[];
    return rows.reverse().map(mapMessage);
  }

  listChannels(): string[] {
    const rows = this.db
      .prepare(`SELECT DISTINCT channel FROM messages ORDER BY channel ASC`)
      .all() as unknown as { channel: string }[];
    return rows.map((row) => row.channel);
  }

  listKnownChannels(): string[] {
    const rows = this.db
      .prepare(
        `SELECT channel FROM (
           SELECT DISTINCT channel AS channel FROM messages
           UNION
           SELECT channel FROM channel_acl
           UNION
           SELECT DISTINCT channel AS channel FROM board_tasks
         ) ORDER BY channel ASC`,
      )
      .all() as unknown as { channel: string }[];
    return rows.map((row) => row.channel);
  }

  getChannelAcl(channel: string): ChannelAcl | null {
    const row = asObject<{ channel: string; mode: string; updated_at: string }>(
      this.db.prepare(`SELECT channel, mode, updated_at FROM channel_acl WHERE channel = ?`).get(channel),
    );
    if (!row) return null;
    const members = this.db
      .prepare(`SELECT bot_id, access FROM channel_acl_members WHERE channel = ? ORDER BY bot_id ASC`)
      .all(channel) as unknown as { bot_id: string; access: string }[];
    return {
      channel: row.channel,
      mode: row.mode === 'restricted' ? 'restricted' : 'open',
      members: members
        .filter((member) => member.access === 'read' || member.access === 'write')
        .map((member) => ({ botId: member.bot_id, access: member.access as ChannelMemberAccess })),
      updatedAt: row.updated_at,
    };
  }

  listChannelAcls(): ChannelAcl[] {
    return this.listKnownChannels().map((channel) => {
      const existing = this.getChannelAcl(channel);
      if (existing) return existing;
      return { channel, mode: 'open' as ChannelAccessMode, members: [], updatedAt: '' };
    });
  }

  setChannelAcl(channel: string, mode: ChannelAccessMode, members: ChannelAclMember[], updatedAt: string): ChannelAcl {
    return this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO channel_acl (channel, mode, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(channel) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at`,
        )
        .run(channel, mode, updatedAt);
      this.db.prepare(`DELETE FROM channel_acl_members WHERE channel = ?`).run(channel);
      const insert = this.db.prepare(`INSERT INTO channel_acl_members (channel, bot_id, access) VALUES (?, ?, ?)`);
      for (const member of members) {
        insert.run(channel, member.botId, member.access);
      }
      const saved = this.getChannelAcl(channel);
      if (!saved) throw new Error('channel acl write failed');
      return saved;
    });
  }

  replaceChannelAcls(entries: Array<{ channel: string; mode: ChannelAccessMode; members: ChannelAclMember[] }>): void {
    const now = new Date().toISOString();
    this.transaction(() => {
      this.db.prepare(`DELETE FROM channel_acl_members`).run();
      this.db.prepare(`DELETE FROM channel_acl`).run();
      for (const entry of entries) {
        this.db
          .prepare(`INSERT INTO channel_acl (channel, mode, updated_at) VALUES (?, ?, ?)`)
          .run(entry.channel, entry.mode, now);
        const insert = this.db.prepare(`INSERT INTO channel_acl_members (channel, bot_id, access) VALUES (?, ?, ?)`);
        for (const member of entry.members) {
          insert.run(entry.channel, member.botId, member.access);
        }
      }
    });
  }

  getReadCursor(botId: string, channel: string): ReadCursor | null {
    const row = asObject<{ last_read_seq: number; last_read_at: string }>(
      this.db.prepare(`SELECT last_read_seq, last_read_at FROM read_cursors WHERE bot_id = ? AND channel = ?`).get(botId, channel),
    );
    if (!row) return null;
    return { seq: Number(row.last_read_seq), at: row.last_read_at };
  }

  setReadCursor(botId: string, channel: string, seq: number, at: string): void {
    this.db
      .prepare(
        `INSERT INTO read_cursors (bot_id, channel, last_read_seq, last_read_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(bot_id, channel) DO UPDATE SET
           last_read_seq = excluded.last_read_seq,
           last_read_at = excluded.last_read_at`,
      )
      .run(botId, channel, seq, at);
  }

  insertTask(input: NewTaskInput): Task {
    this.db
      .prepare(
        `INSERT INTO tasks (
          id, title, description, status, priority, assignee_id, creator_id, tags, created_at, updated_at
        ) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.title,
        input.description,
        input.priority,
        input.assigneeId,
        input.creatorId,
        JSON.stringify(input.tags),
        input.createdAt,
        input.createdAt,
      );
    const task = this.getTask(input.id);
    if (!task) throw new Error('task insert failed');
    return task;
  }

  getTask(id: string): Task | null {
    const row = asObject<TaskRow>(this.db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id));
    if (!row) return null;
    return this.hydrateTasks([row])[0] ?? null;
  }

  listTasksSince(since: string, limit: number): Task[] {
    const rows = this.db
      .prepare(`SELECT * FROM tasks WHERE updated_at >= ? ORDER BY updated_at DESC LIMIT ?`)
      .all(since, limit) as unknown as TaskRow[];
    return this.hydrateTasks(rows);
  }

  listTasks(options: { status: TaskStatus | null; assigneeId: string | null; unassigned: boolean; limit: number }): Task[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM tasks
         WHERE (? IS NULL OR status = ?)
           AND (? = 0 OR assignee_id IS NULL)
           AND (? IS NULL OR assignee_id = ?)
         ORDER BY updated_at DESC
         LIMIT ?`,
      )
      .all(
        options.status,
        options.status,
        options.unassigned ? 1 : 0,
        options.assigneeId,
        options.assigneeId,
        options.limit,
      ) as unknown as TaskRow[];
    return this.hydrateTasks(rows);
  }

  updateTask(id: string, patch: { status?: TaskStatus; assigneeId?: string | null; updatedAt: string }): void {
    const sets = ['updated_at = ?'];
    const params: SQLInputValue[] = [patch.updatedAt];
    if (patch.status) {
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (patch.assigneeId !== undefined) {
      sets.push('assignee_id = ?');
      params.push(patch.assigneeId);
    }
    params.push(id);
    this.db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  }

  addTaskNote(note: TaskNote): void {
    this.db
      .prepare(`INSERT INTO task_notes (id, task_id, author_id, note, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(note.id, note.taskId, note.authorId, note.note, note.createdAt);
  }

  taskHistory(id: string) {
    return this.db.prepare(`SELECT at,status,owner,reason FROM task_history
      WHERE task_id=? ORDER BY seq DESC LIMIT 100`).all(id).reverse();
  }

  routeStates(ids: string[]) {
    return this.db.prepare(`SELECT t.id, r.minutes, json_array_length(r.pool) AS remaining
      FROM board_tasks t LEFT JOIN task_routes r ON t.id=r.task_id
      WHERE t.id IN (SELECT value FROM json_each(?))
      AND (r.task_id IS NOT NULL OR (SELECT reason FROM task_history WHERE task_id=t.id
        ORDER BY seq DESC LIMIT 1)='manual_review')`).all(JSON.stringify(ids)) as unknown as
      { id: string; minutes: number | null; remaining: number | null }[];
  }

  remainingRoute(taskId: string) {
    return this.db.prepare('SELECT minutes,pool FROM task_routes WHERE task_id=?').get(taskId) as
      {minutes:number;pool:string}|undefined;
  }

  expiredRoutes(now: string) {
    return this.db.prepare(`SELECT r.task_id AS id,r.minutes,r.pool FROM task_routes r
      JOIN board_tasks t ON r.task_id=t.id
      WHERE NOT EXISTS(SELECT 1 FROM rescue_holds WHERE task=t.id) AND unixepoch(t.updated_at, 'subsec')+60*r.minutes <= unixepoch(?, 'subsec')`).all(now) as unknown as
      { id: string; minutes: number; pool: string }[];
  }

  taskLoads() {
    const rows = this.db.prepare(`SELECT claimed_by AS id,count(*) AS n FROM board_tasks
      WHERE status IN ('claimed','in_progress') GROUP BY claimed_by`).all();
    return new Map(rows.map(row => [String(row.id), Number(row.n)]));
  }

  routeTask(id: string, owner: string | null, now: string, minutes: number, pool: string, reason: string) {
    return this.transaction(() => {
      const task = owner ? this.updateBoardTask(id, {
        status: 'claimed', claimedBy: owner, claimedAt: now, updatedAt: now,
      }) : this.getBoardTask(id)!;
      if (owner) {
        this.db.prepare('INSERT INTO task_routes(task_id,minutes,pool) VALUES(?,?,?)').run(id, minutes, pool);
        this.db.prepare('UPDATE task_history SET reason=? WHERE seq=(SELECT max(seq) FROM task_history WHERE task_id=?)')
          .run(reason, id);
      } else {
        this.db.prepare('DELETE FROM task_routes WHERE task_id=?').run(id);
        this.db.prepare('INSERT INTO task_history(task_id,at,status,owner,reason) VALUES(?,?,?,?,?)')
          .run(id, now, task.status, task.claimedBy, reason);
      }
      return task;
    });
  }

  insertBoardTask(input: NewBoardTaskInput): BoardTask {
    this.db
      .prepare(
        `INSERT INTO board_tasks (
          id, title, description, channel, priority, tags, status, created_by, claimed_by,
          result_summary, created_at, updated_at, claimed_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, NULL, NULL, ?, ?, NULL, NULL)`,
      )
      .run(
        input.id,
        input.title,
        input.description,
        input.channel,
        input.priority,
        JSON.stringify(input.tags),
        input.createdBy,
        input.createdAt,
        input.createdAt,
      );
    const task = this.getBoardTask(input.id);
    if (!task) throw new Error('board task insert failed');
    return task;
  }

  getBoardTask(id: string): BoardTask | null {
    const row = asObject<BoardTaskRow>(this.db.prepare(`SELECT * FROM board_tasks WHERE id = ?`).get(id));
    return row ? mapBoardTask(row) : null;
  }

  listBoardTasksSince(since: string, limit: number): BoardTask[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM board_tasks
         WHERE updated_at >= ? OR (claimed_at IS NOT NULL AND claimed_at >= ?) OR (completed_at IS NOT NULL AND completed_at >= ?)
         ORDER BY updated_at DESC
         LIMIT ?`,
      )
      .all(since, since, since, limit) as unknown as BoardTaskRow[];
    return rows.map(mapBoardTask);
  }

  listBoardTasks(options: BoardTaskListFilter): BoardTask[] {
    const tagNeedle = options.tag ? `%"${options.tag}"%` : null;
    const rows = this.db
      .prepare(
        `SELECT * FROM board_tasks
         WHERE (? IS NULL OR status = ?)
           AND (? IS NULL OR channel = ?)
           AND (? IS NULL OR claimed_by = ?)
           AND (? IS NULL OR tags LIKE ?)
         ORDER BY
           CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
           updated_at DESC
         LIMIT ?`,
      )
      .all(
        options.status,
        options.status,
        options.channel,
        options.channel,
        options.claimedBy,
        options.claimedBy,
        tagNeedle,
        tagNeedle,
        options.limit,
      ) as unknown as BoardTaskRow[];
    return rows.map(mapBoardTask);
  }

  /** Atomically claim an open task. Returns null when the row is missing or no longer open. */
  claimBoardTask(id: string, claimedBy: string, claimedAt: string): BoardTask | null {
    const result = this.db
      .prepare(
        `UPDATE board_tasks
         SET status = 'claimed', claimed_by = ?, claimed_at = ?, updated_at = ?
         WHERE id = ? AND status = 'open'`,
      )
      .run(claimedBy, claimedAt, claimedAt, id);
    if (Number(result.changes) !== 1) return null;
    return this.getBoardTask(id);
  }

  updateBoardTask(
    id: string,
    patch: {
      status?: BoardTaskStatus;
      claimedBy?: string | null;
      resultSummary?: string | null;
      claimedAt?: string | null;
      completedAt?: string | null;
      updatedAt: string;
    },
  ): BoardTask {
    const sets = ['updated_at = ?'];
    const params: SQLInputValue[] = [patch.updatedAt];
    if (patch.status) {
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (patch.claimedBy !== undefined) {
      sets.push('claimed_by = ?');
      params.push(patch.claimedBy);
    }
    if (patch.resultSummary !== undefined) {
      sets.push('result_summary = ?');
      params.push(patch.resultSummary);
    }
    if (patch.claimedAt !== undefined) {
      sets.push('claimed_at = ?');
      params.push(patch.claimedAt);
    }
    if (patch.completedAt !== undefined) {
      sets.push('completed_at = ?');
      params.push(patch.completedAt);
    }
    params.push(id);
    const result = this.db.prepare(`UPDATE board_tasks SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    if (Number(result.changes) !== 1) throw new Error('board task update failed');
    const saved = this.getBoardTask(id);
    if (!saved) throw new Error('board task update failed');
    return saved;
  }

  setMemory(entry: Omit<MemoryEntry, 'pinned'> & { stored: string; pinned?: boolean }): void {
    this.db
      .prepare(
        `INSERT INTO memory (namespace, key, value, value_type, author_id, updated_at, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(namespace, key) DO UPDATE SET
           value = excluded.value,
           value_type = excluded.value_type,
           author_id = excluded.author_id,
           updated_at = excluded.updated_at,
           pinned = excluded.pinned`,
      )
      .run(
        entry.namespace,
        entry.key,
        entry.stored,
        entry.valueType,
        entry.authorId,
        entry.updatedAt,
        entry.pinned === true ? 1 : 0,
      );
  }

  deleteMemory(namespace: string, key: string): boolean {
    const result = this.db.prepare(`DELETE FROM memory WHERE namespace = ? AND key = ?`).run(namespace, key);
    return Number(result.changes) > 0;
  }

  getMemory(namespace: string, key: string): MemoryEntry | null {
    const row = asObject<MemoryRow>(
      this.db.prepare(`SELECT * FROM memory WHERE namespace = ? AND key = ?`).get(namespace, key),
    );
    return row ? mapMemory(row) : null;
  }

  listMemory(limit: number): MemoryEntry[] {
    const rows = this.db
      .prepare(`SELECT * FROM memory ORDER BY pinned DESC, updated_at DESC LIMIT ?`)
      .all(limit) as unknown as MemoryRow[];
    return rows.map(mapMemory);
  }

  searchMemory(query: string, namespace: string | null, limit: number): MemoryEntry[] {
    const pattern = likePattern(query);
    const rows = this.db
      .prepare(
        `SELECT * FROM memory
         WHERE (? IS NULL OR namespace = ?)
           AND (
             lower(key) LIKE ? ESCAPE '\\'
             OR lower(value) LIKE ? ESCAPE '\\'
             OR lower(namespace) LIKE ? ESCAPE '\\'
           )
         ORDER BY pinned DESC, updated_at DESC
         LIMIT ?`,
      )
      .all(namespace, namespace, pattern, pattern, pattern, limit) as unknown as MemoryRow[];
    return rows.map(mapMemory);
  }

  listContextDocs(): ContextDocSummary[] {
    const rows = this.db
      .prepare(`SELECT * FROM context_docs ORDER BY slug ASC`)
      .all() as unknown as ContextRow[];
    return rows.map(mapContextSummary);
  }

  getContextDoc(slug: string): ContextDoc | null {
    const row = asObject<ContextRow>(this.db.prepare(`SELECT * FROM context_docs WHERE slug = ?`).get(slug));
    return row ? mapContext(row) : null;
  }

  upsertContextDoc(input: {
    slug: ContextSlug;
    title: string;
    content: string;
    locked: boolean;
    updatedBy: string;
    updatedAt: string;
  }): ContextDoc {
    const existing = this.getContextDoc(input.slug);
    const version = existing ? existing.version + 1 : 1;
    this.db
      .prepare(
        `INSERT INTO context_docs (slug, title, content, version, locked, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           title = excluded.title,
           content = excluded.content,
           version = excluded.version,
           locked = excluded.locked,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.slug,
        input.title,
        input.content,
        version,
        input.locked ? 1 : 0,
        input.updatedBy,
        input.updatedAt,
      );
    const saved = this.getContextDoc(input.slug);
    if (!saved) throw new Error('context doc upsert failed');
    return saved;
  }

  insertWake(input: NewWakeInput): WakeEvent {
    this.db
      .prepare(
        `INSERT INTO wake_events (id, bot_id, event_id, reason, status, hop_count, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.botId,
        input.eventId,
        input.reason,
        input.status,
        input.hopCount,
        input.detail ? JSON.stringify(input.detail) : null,
        input.createdAt,
      );
    const wake = this.getWake(input.id);
    if (!wake) throw new Error('wake insert failed');
    return wake;
  }

  getWake(id: string): WakeEvent | null {
    const row = asObject<WakeRow>(this.db.prepare(`SELECT * FROM wake_events WHERE id = ?`).get(id));
    return row ? mapWake(row) : null;
  }

  findRecentWake(botId: string, eventId: string, sinceIso: string): WakeEvent | null {
    const row = asObject<WakeRow>(
      this.db
        .prepare(
          `SELECT * FROM wake_events
           WHERE bot_id = ? AND event_id = ? AND created_at >= ?
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(botId, eventId, sinceIso),
    );
    return row ? mapWake(row) : null;
  }

  latestSentWake(botId: string): WakeEvent | null {
    const row = asObject<WakeRow>(
      this.db
        .prepare(
          `SELECT * FROM wake_events
           WHERE bot_id = ? AND status = 'sent'
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(botId),
    );
    return row ? mapWake(row) : null;
  }

  latestSentWakeSince(botId: string, sinceIso: string): WakeEvent | null {
    const row = asObject<WakeRow>(
      this.db
        .prepare(
          `SELECT * FROM wake_events
           WHERE bot_id = ? AND status = 'sent' AND created_at >= ?
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(botId, sinceIso),
    );
    return row ? mapWake(row) : null;
  }

  countSentSince(sinceIso: string, botId: string | null): number {
    const row = asObject<{ n: number }>(
      this.db
        .prepare(
          `SELECT COUNT(*) AS n FROM wake_events
           WHERE status = 'sent' AND created_at >= ? AND (? IS NULL OR bot_id = ?)`,
        )
        .get(sinceIso, botId, botId),
    );
    return Number(row?.n ?? 0);
  }

  countStatusSince(sinceIso: string, status: WakeStatus, botId: string | null): number {
    const row = asObject<{ n: number }>(
      this.db
        .prepare(
          `SELECT COUNT(*) AS n FROM wake_events
           WHERE status = ? AND created_at >= ? AND (? IS NULL OR bot_id = ?)`,
        )
        .get(status, sinceIso, botId, botId),
    );
    return Number(row?.n ?? 0);
  }

  listWakesSince(since: string, limit: number): WakeEvent[] {
    const rows = this.db
      .prepare(`SELECT * FROM wake_events WHERE created_at >= ? ORDER BY created_at DESC LIMIT ?`)
      .all(since, limit) as unknown as WakeRow[];
    return rows.map(mapWake);
  }

  listWakes(limit: number): WakeEvent[] {
    const rows = this.db
      .prepare(`SELECT * FROM wake_events ORDER BY created_at DESC LIMIT ?`)
      .all(limit) as unknown as WakeRow[];
    return rows.map(mapWake);
  }

  getKillSwitch(): KillSwitchState {
    const row = asObject<KillSwitchRow>(
      this.db.prepare(`SELECT wakes_paused, paused_reason, paused_at FROM kill_switch WHERE id = 1`).get(),
    );
    return mapKillSwitch(row);
  }

  setKillSwitch(paused: boolean, reason: string | null, at: string | null): KillSwitchState {
    this.ensureKillSwitchRow();
    this.db
      .prepare(`UPDATE kill_switch SET wakes_paused = ?, paused_reason = ?, paused_at = ? WHERE id = 1`)
      .run(paused ? 1 : 0, paused ? reason : null, paused ? at : null);
    return this.getKillSwitch();
  }

  setBotPause(id: string, paused: boolean, reason: string | null, at: string | null): Bot | null {
    const existing = this.getBot(id);
    if (!existing) return null;
    this.db
      .prepare(`UPDATE bots SET paused = ?, paused_reason = ?, paused_at = ? WHERE id = ?`)
      .run(paused ? 1 : 0, paused ? reason : null, paused ? at : null, id);
    return this.getBot(id);
  }

  listPausedBots(): PausedBotState[] {
    const rows = this.db
      .prepare(`SELECT id, name, paused_reason, paused_at FROM bots WHERE paused = 1 ORDER BY created_at ASC`)
      .all() as unknown as Array<{ id: string; name: string; paused_reason: string | null; paused_at: string | null }>;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      pausedReason: row.paused_reason,
      pausedAt: row.paused_at,
    }));
  }

  wakeStats(): WakeStats {
    const rows = this.db
      .prepare(`SELECT status, COUNT(*) AS n FROM wake_events GROUP BY status`)
      .all() as unknown as Array<{ status: string; n: number }>;
    const counts: Record<string, number> = {};
    let total = 0;
    for (const row of rows) {
      const n = Number(row.n);
      counts[row.status] = n;
      total += n;
    }
    const circuitTripped =
      (counts.blocked_hop_limit ?? 0) + (counts.blocked_cooldown ?? 0) + (counts.blocked_budget ?? 0);
    return {
      total,
      sent: counts.sent ?? 0,
      failed: counts.failed ?? 0,
      circuitTripped,
      suppressed: circuitTripped,
      skippedPaused: counts.skipped_paused ?? 0,
    };
  }

  insertApproval(input: NewApprovalInput): Approval {
    this.db
      .prepare(
        `INSERT INTO approvals (id, bot_id, action, summary, details, status, decision_note, decided_by, created_at, decided_at)
         VALUES (?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, NULL)`,
      )
      .run(input.id, input.botId, input.action, input.summary, input.details, input.createdAt);
    const approval = this.getApproval(input.id);
    if (!approval) throw new Error('approval insert failed');
    return approval;
  }

  getApproval(id: string): Approval | null {
    const row = asObject<ApprovalRow>(this.db.prepare(`SELECT * FROM approvals WHERE id = ?`).get(id));
    return row ? mapApproval(row) : null;
  }

  listApprovals(options: { status: ApprovalStatus | null; botId: string | null; limit: number }): Approval[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM approvals
         WHERE (? IS NULL OR status = ?)
           AND (? IS NULL OR bot_id = ?)
         ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC
         LIMIT ?`,
      )
      .all(options.status, options.status, options.botId, options.botId, options.limit) as unknown as ApprovalRow[];
    return rows.map(mapApproval);
  }

  countPendingApprovals(): number {
    const row = asObject<{ n: number }>(
      this.db.prepare(`SELECT COUNT(*) AS n FROM approvals WHERE status = 'pending'`).get(),
    );
    return Number(row?.n ?? 0);
  }

  decideApproval(input: {
    id: string;
    decision: Exclude<ApprovalStatus, 'pending'>;
    note: string | null;
    decidedBy: string;
    decidedAt: string;
  }): Approval | 'missing' | 'already_decided' {
    const existing = this.getApproval(input.id);
    if (!existing) return 'missing';
    if (existing.status !== 'pending') return 'already_decided';
    const result = this.db
      .prepare(
        `UPDATE approvals
         SET status = ?, decision_note = ?, decided_by = ?, decided_at = ?
         WHERE id = ? AND status = 'pending'`,
      )
      .run(input.decision, input.note, input.decidedBy, input.decidedAt, input.id);
    if (Number(result.changes) === 0) {
      const again = this.getApproval(input.id);
      if (!again) return 'missing';
      return 'already_decided';
    }
    const saved = this.getApproval(input.id);
    if (!saved) throw new Error('approval decide failed');
    return saved;
  }

  /** Insert a decided approval for demo seed and tests. */
  insertDecidedApproval(input: NewApprovalInput & {
    status: Exclude<ApprovalStatus, 'pending'>;
    decisionNote: string | null;
    decidedBy: string;
    decidedAt: string;
  }): Approval {
    this.db
      .prepare(
        `INSERT INTO approvals (id, bot_id, action, summary, details, status, decision_note, decided_by, created_at, decided_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.botId,
        input.action,
        input.summary,
        input.details,
        input.status,
        input.decisionNote,
        input.decidedBy,
        input.createdAt,
        input.decidedAt,
      );
    const approval = this.getApproval(input.id);
    if (!approval) throw new Error('approval insert failed');
    return approval;
  }

  countOauthClients(): number {
    const row = asObject<{ n: number }>(this.db.prepare(`SELECT COUNT(*) AS n FROM oauth_clients`).get());
    return Number(row?.n ?? 0);
  }

  insertOauthClient(input: {
    clientId: string;
    clientName: string;
    redirectUris: string[];
    tokenEndpointAuthMethod: TokenEndpointAuthMethod;
    clientSecretHash: string | null;
    createdAt: string;
  }): OauthClient {
    this.db
      .prepare(
        `INSERT INTO oauth_clients (client_id, client_name, redirect_uris, token_endpoint_auth_method, client_secret_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.clientId,
        input.clientName,
        JSON.stringify(input.redirectUris),
        input.tokenEndpointAuthMethod,
        input.clientSecretHash,
        input.createdAt,
      );
    const client = this.getOauthClient(input.clientId);
    if (!client) throw new Error('oauth client insert failed');
    return client;
  }

  getOauthClient(clientId: string): OauthClient | null {
    const row = asObject<OauthClientRow>(this.db.prepare(`SELECT * FROM oauth_clients WHERE client_id = ?`).get(clientId));
    return row ? mapOauthClient(row) : null;
  }

  insertOauthCsrf(csrfHash: string, payload: string, expiresAt: string): void {
    this.purgeExpiredOauthCsrf(new Date().toISOString());
    this.db.prepare(`INSERT INTO oauth_csrf (csrf_hash, payload, expires_at) VALUES (?, ?, ?)`).run(csrfHash, payload, expiresAt);
  }

  takeOauthCsrf(csrfHash: string, nowIso: string): string | null {
    return this.transaction(() => {
      const row = asObject<{ payload: string; expires_at: string }>(
        this.db.prepare(`SELECT payload, expires_at FROM oauth_csrf WHERE csrf_hash = ?`).get(csrfHash),
      );
      this.db.prepare(`DELETE FROM oauth_csrf WHERE csrf_hash = ?`).run(csrfHash);
      if (!row || row.expires_at <= nowIso) return null;
      return row.payload;
    });
  }

  insertOauthCode(input: {
    codeHash: string;
    clientId: string;
    redirectUri: string;
    botId: string;
    codeChallenge: string;
    resource: string;
    expiresAt: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, bot_id, code_challenge, resource, expires_at, consumed)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      )
      .run(input.codeHash, input.clientId, input.redirectUri, input.botId, input.codeChallenge, input.resource, input.expiresAt);
  }

  getOauthCode(codeHash: string): OauthAuthCode | null {
    const row = asObject<OauthCodeRow>(this.db.prepare(`SELECT * FROM oauth_codes WHERE code_hash = ?`).get(codeHash));
    return row ? mapOauthCode(row) : null;
  }

  consumeOauthCode(codeHash: string, nowIso: string): OauthAuthCode | null {
    return this.transaction(() => {
      const row = asObject<OauthCodeRow>(this.db.prepare(`SELECT * FROM oauth_codes WHERE code_hash = ?`).get(codeHash));
      if (!row || row.consumed === 1 || row.expires_at <= nowIso) return null;
      const result = this.db
        .prepare(`UPDATE oauth_codes SET consumed = 1 WHERE code_hash = ? AND consumed = 0 AND expires_at > ?`)
        .run(codeHash, nowIso);
      if (Number(result.changes) !== 1) return null;
      return mapOauthCode({ ...row, consumed: 1 });
    });
  }

  insertOauthGrant(input: {
    id: string;
    clientId: string;
    botId: string;
    accessTokenHash: string;
    refreshTokenHash: string;
    accessExpiresAt: string;
    refreshExpiresAt: string;
    createdAt: string;
  }): OauthGrant {
    this.db
      .prepare(
        `INSERT INTO oauth_grants (
          id, client_id, bot_id, access_token_hash, refresh_token_hash, access_expires_at, refresh_expires_at, revoked, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        input.id,
        input.clientId,
        input.botId,
        input.accessTokenHash,
        input.refreshTokenHash,
        input.accessExpiresAt,
        input.refreshExpiresAt,
        input.createdAt,
        input.createdAt,
      );
    const grant = this.getOauthGrant(input.id);
    if (!grant) throw new Error('oauth grant insert failed');
    return grant;
  }

  getOauthGrant(id: string): OauthGrant | null {
    const row = asObject<OauthGrantRow>(this.db.prepare(`SELECT * FROM oauth_grants WHERE id = ?`).get(id));
    return row ? mapOauthGrant(row) : null;
  }

  /** True when the access token matches a live grant. Returns no grant fields. */
  liveGrantAccepted(token: string, nowIso: string): boolean {
    const usable = token.length >= 8 && token.length <= 512;
    const presented = usable ? hashToken(token) : dummyTokenHash();
    const row = asObject<{ revoked: number; access_expires_at: string }>(
      this.db
        .prepare(`SELECT revoked, access_expires_at FROM oauth_grants WHERE access_token_hash = ?`)
        .get(presented),
    );
    if (!row || !usable) {
      safeEqualHex(presented, dummyTokenHash());
      return false;
    }
    return row.revoked !== 1 && row.access_expires_at > nowIso;
  }

  /**
   * Public bot id for a live OAuth access token.
   * Grant columns are only an existence check. The returned id is copied from `bots`.
   */
  enabledBotIdForLiveGrant(token: string, nowIso: string): string | null {
    if (!this.liveGrantAccepted(token, nowIso)) return null;
    const presented = hashToken(token);
    const rows = this.db.prepare(`SELECT id FROM bots WHERE enabled = 1`).all() as unknown as Array<{ id: string }>;
    let matched: string | null = null;
    for (const row of rows) {
      const publicId = row.id;
      const hit = this.db
        .prepare(
          `SELECT 1 AS present FROM oauth_grants
           WHERE bot_id = ? AND access_token_hash = ? AND revoked = 0 AND access_expires_at > ?`,
        )
        .get(publicId, presented, nowIso);
      if (hit) matched = publicId;
    }
    return matched;
  }

  /**
   * Store only a public id copied from `bots`, `oauth_clients`, or a fixed actor label.
   * Never return the caller-supplied string: that value can be classified as a credential.
   */
  private publicAuditId(value: string | null): string | null {
    const cleaned = sanitizeAuditId(value);
    if (!cleaned) return null;
    if (cleaned === 'admin') return 'admin';
    if (cleaned === 'system') return 'system';
    if (cleaned === 'demo') return 'demo';
    if (cleaned === 'register') return 'register';
    if (cleaned === 'circuit') return 'circuit';
    if (cleaned === 'wake') return 'wake';
    const bots = this.db.prepare(`SELECT id FROM bots`).all() as unknown as Array<{ id: string }>;
    for (const row of bots) {
      if (row.id === cleaned) return row.id;
    }
    const clients = this.db.prepare(`SELECT client_id AS id FROM oauth_clients`).all() as unknown as Array<{ id: string }>;
    for (const row of clients) {
      if (row.id === cleaned) return row.id;
    }
    return null;
  }

  findOauthGrantByRefreshHash(refreshHash: string): OauthGrant | null {
    const row = asObject<OauthGrantRow>(
      this.db.prepare(`SELECT * FROM oauth_grants WHERE refresh_token_hash = ?`).get(refreshHash),
    );
    return row ? mapOauthGrant(row) : null;
  }

  rotateOauthGrant(input: {
    id: string;
    previousRefreshHash: string;
    accessTokenHash: string;
    refreshTokenHash: string;
    accessExpiresAt: string;
    refreshExpiresAt: string;
    updatedAt: string;
    nowIso: string;
  }): OauthGrant | null {
    return this.transaction(() => {
      const row = asObject<OauthGrantRow>(this.db.prepare(`SELECT * FROM oauth_grants WHERE id = ?`).get(input.id));
      if (!row || row.revoked === 1 || row.refresh_expires_at <= input.nowIso) return null;
      if (!safeEqualHex(row.refresh_token_hash, input.previousRefreshHash)) return null;
      const result = this.db
        .prepare(
          `UPDATE oauth_grants
           SET access_token_hash = ?, refresh_token_hash = ?, access_expires_at = ?, refresh_expires_at = ?, updated_at = ?
           WHERE id = ? AND revoked = 0 AND refresh_token_hash = ?`,
        )
        .run(
          input.accessTokenHash,
          input.refreshTokenHash,
          input.accessExpiresAt,
          input.refreshExpiresAt,
          input.updatedAt,
          input.id,
          input.previousRefreshHash,
        );
      if (Number(result.changes) !== 1) return null;
      return this.getOauthGrant(input.id);
    });
  }

  listOauthGrants(): OauthGrantPublic[] {
    const rows = this.db
      .prepare(
        `SELECT g.*, c.client_name AS client_name
         FROM oauth_grants g
         LEFT JOIN oauth_clients c ON c.client_id = g.client_id
         ORDER BY g.created_at DESC`,
      )
      .all() as unknown as Array<OauthGrantRow & { client_name: string | null }>;
    return rows.map((row) => ({
      id: row.id,
      clientId: row.client_id,
      clientName: row.client_name,
      botId: row.bot_id,
      accessExpiresAt: row.access_expires_at,
      refreshExpiresAt: row.refresh_expires_at,
      revoked: row.revoked === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  revokeOauthGrant(id: string, at: string): boolean {
    const result = this.db
      .prepare(`UPDATE oauth_grants SET revoked = 1, updated_at = ? WHERE id = ? AND revoked = 0`)
      .run(at, id);
    return Number(result.changes) > 0;
  }

  private purgeExpiredOauthCsrf(nowIso: string): void {
    this.db.prepare(`DELETE FROM oauth_csrf WHERE expires_at <= ?`).run(nowIso);
  }

  insertCheckpoint(input: Checkpoint): Checkpoint {
    this.db
      .prepare(
        `INSERT INTO checkpoints (
          id, schema_version, goal, status, done, tried, failed_approaches, current_suspicions, next_steps,
          files_touched, repo, branch, commit_sha, constraints_json, from_bot, to_bot, reason, approval_id,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.schemaVersion,
        input.goal,
        input.status,
        JSON.stringify(input.done),
        JSON.stringify(input.tried),
        JSON.stringify(input.failedApproaches),
        JSON.stringify(input.currentSuspicions),
        JSON.stringify(input.nextSteps),
        JSON.stringify(input.filesTouched),
        input.repo,
        input.branch,
        input.commit,
        JSON.stringify(input.constraints),
        input.fromBot,
        input.toBot,
        input.reason,
        input.approvalId,
        input.createdAt,
        input.updatedAt,
      );
    const saved = this.getCheckpoint(input.id);
    if (!saved) throw new Error('checkpoint insert failed');
    return saved;
  }

  updateCheckpoint(input: Checkpoint): Checkpoint {
    const result = this.db
      .prepare(
        `UPDATE checkpoints SET
          schema_version = ?, goal = ?, status = ?, done = ?, tried = ?, failed_approaches = ?,
          current_suspicions = ?, next_steps = ?, files_touched = ?, repo = ?, branch = ?, commit_sha = ?,
          constraints_json = ?, from_bot = ?, to_bot = ?, reason = ?, approval_id = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.schemaVersion,
        input.goal,
        input.status,
        JSON.stringify(input.done),
        JSON.stringify(input.tried),
        JSON.stringify(input.failedApproaches),
        JSON.stringify(input.currentSuspicions),
        JSON.stringify(input.nextSteps),
        JSON.stringify(input.filesTouched),
        input.repo,
        input.branch,
        input.commit,
        JSON.stringify(input.constraints),
        input.fromBot,
        input.toBot,
        input.reason,
        input.approvalId,
        input.updatedAt,
        input.id,
      );
    if (Number(result.changes) !== 1) throw new Error('checkpoint update failed');
    const saved = this.getCheckpoint(input.id);
    if (!saved) throw new Error('checkpoint update failed');
    return saved;
  }

  getCheckpoint(id: string): Checkpoint | null {
    const row = asObject<CheckpointRow>(this.db.prepare(`SELECT * FROM checkpoints WHERE id = ?`).get(id));
    return row ? mapCheckpoint(row) : null;
  }

  listCheckpointsSince(since: string, limit: number): Checkpoint[] {
    const rows = this.db
      .prepare(`SELECT * FROM checkpoints WHERE updated_at >= ? ORDER BY updated_at DESC LIMIT ?`)
      .all(since, limit) as unknown as CheckpointRow[];
    return rows.map(mapCheckpoint);
  }

  listCheckpoints(options: {
    status: CheckpointStatus | null;
    fromBot: string | null;
    toBot: string | null;
    reason: CheckpointReason | null;
    limit: number;
  }): Checkpoint[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM checkpoints
         WHERE (? IS NULL OR status = ?)
           AND (? IS NULL OR from_bot = ?)
           AND (? IS NULL OR to_bot = ?)
           AND (? IS NULL OR reason = ?)
         ORDER BY updated_at DESC
         LIMIT ?`,
      )
      .all(
        options.status,
        options.status,
        options.fromBot,
        options.fromBot,
        options.toBot,
        options.toBot,
        options.reason,
        options.reason,
        options.limit,
      ) as unknown as CheckpointRow[];
    return rows.map(mapCheckpoint);
  }

  findPendingHandoffApproval(botId: string, checkpointId: string): Approval | null {
    const rows = this.db
      .prepare(
        `SELECT * FROM approvals
         WHERE bot_id = ? AND action = 'checkpoint_handoff' AND status = 'pending'
         ORDER BY created_at DESC
         LIMIT 20`,
      )
      .all(botId) as unknown as ApprovalRow[];
    for (const row of rows) {
      const approval = mapApproval(row);
      if (approval.details && approval.details.includes(checkpointId)) return approval;
    }
    return null;
  }

  private hydrateTasks(rows: TaskRow[]): Task[] {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const placeholders = ids.map(() => '?').join(', ');
    const notes = this.db
      .prepare(`SELECT * FROM task_notes WHERE task_id IN (${placeholders}) ORDER BY created_at ASC`)
      .all(...(ids as SQLInputValue[])) as unknown as NoteRow[];
    const byTask = new Map<string, TaskNote[]>();
    for (const note of notes) {
      const list = byTask.get(note.task_id) ?? [];
      list.push(mapNote(note));
      byTask.set(note.task_id, list);
    }
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      status: row.status as TaskStatus,
      priority: row.priority as TaskPriority,
      assigneeId: row.assignee_id,
      creatorId: row.creator_id,
      tags: parseStringArray(row.tags),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      notes: (byTask.get(row.id) ?? []).slice(-10),
    }));
  }
}

function mapBoardTask(row: BoardTaskRow): BoardTask {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    channel: row.channel,
    priority: row.priority as BoardTaskPriority,
    tags: parseStringArray(row.tags),
    status: row.status as BoardTaskStatus,
    createdBy: row.created_by,
    claimedBy: row.claimed_by,
    resultSummary: row.result_summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    claimedAt: row.claimed_at,
    completedAt: row.completed_at,
  };
}

function mapOauthClient(row: OauthClientRow): OauthClient {
  return {
    clientId: row.client_id,
    clientName: row.client_name,
    redirectUris: parseStringArray(row.redirect_uris),
    tokenEndpointAuthMethod: row.token_endpoint_auth_method === 'client_secret_post' ? 'client_secret_post' : 'none',
    clientSecretHash: row.client_secret_hash,
    createdAt: row.created_at,
  };
}

function mapOauthCode(row: OauthCodeRow): OauthAuthCode {
  return {
    codeHash: row.code_hash,
    clientId: row.client_id,
    redirectUri: row.redirect_uri,
    botId: row.bot_id,
    codeChallenge: row.code_challenge,
    resource: row.resource,
    expiresAt: row.expires_at,
    consumed: row.consumed === 1,
  };
}

function mapOauthGrant(row: OauthGrantRow): OauthGrant {
  return {
    id: row.id,
    clientId: row.client_id,
    botId: row.bot_id,
    accessTokenHash: row.access_token_hash,
    refreshTokenHash: row.refresh_token_hash,
    accessExpiresAt: row.access_expires_at,
    refreshExpiresAt: row.refresh_expires_at,
    revoked: row.revoked === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseAuditDetail(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, unknown>;
  } catch {
    return {};
  }
}

function mapAudit(row: AuditRow): AuditEvent {
  return {
    seq: Number(row.seq),
    id: row.id,
    createdAt: row.created_at,
    eventType: row.event_type as AuditEvent['eventType'],
    actorKind: row.actor_kind as AuditEvent['actorKind'],
    actorId: row.actor_id,
    botId: row.bot_id,
    outcome: row.outcome as AuditEvent['outcome'],
    detail: parseAuditDetail(row.detail),
    prevHash: row.prev_hash,
    hash: row.hash,
    signature: row.signature,
  };
}

function mapAlertChannel(row: AlertChannelRow): AlertChannel | null {
  if (!isAlertChannelType(row.type)) return null;
  return {
    id: row.id,
    type: row.type as AlertChannelType,
    url: row.url,
    secret: row.secret,
    authorization: row.authorization,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapUsageEvent(row: UsageEventRow): UsageEvent {
  const costMicros = row.cost_micros === null ? null : Number(row.cost_micros);
  return {
    id: row.id,
    botId: row.bot_id,
    tokensIn: Number(row.tokens_in),
    tokensOut: Number(row.tokens_out),
    costMicros,
    costUsd: costMicros === null ? null : microsToCostUsd(costMicros),
    model: row.model,
    ref: row.ref,
    createdAt: row.created_at,
    utcDay: row.utc_day,
  };
}

function parseUsageBudgetBots(raw: string): UsageBudget['bots'] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: UsageBudget['bots'] = {};
    for (const [botId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(botId) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
      const cap = value as { dailyTokens?: unknown; dailyCostUsd?: unknown };
      const dailyTokens =
        typeof cap.dailyTokens === 'number' && Number.isInteger(cap.dailyTokens) && cap.dailyTokens > 0
          ? cap.dailyTokens
          : null;
      const dailyCostUsd = typeof cap.dailyCostUsd === 'string' && cap.dailyCostUsd ? cap.dailyCostUsd : null;
      if (dailyTokens === null && dailyCostUsd === null) continue;
      out[botId] = { dailyTokens, dailyCostUsd };
    }
    return out;
  } catch {
    return {};
  }
}

function costUsdStringToMicros(cost: string): number {
  const [wholeRaw, fracRaw = ''] = cost.split('.');
  const whole = Number(wholeRaw);
  const frac = (fracRaw + '000000').slice(0, 6);
  return whole * 1_000_000 + Number(frac);
}

function mapAlertDelivery(row: AlertDeliveryRow): AlertDelivery | null {
  if (!isAlertEventType(row.event_type)) return null;
  const status = row.status as AlertDeliveryStatus;
  if (
    status !== 'sent' &&
    status !== 'failed' &&
    status !== 'skipped_rate_limit' &&
    status !== 'skipped_dedupe' &&
    status !== 'skipped_disabled'
  ) {
    return null;
  }
  return {
    id: row.id,
    channelId: row.channel_id,
    eventType: row.event_type as AlertEventType,
    eventId: row.event_id,
    dedupeKey: row.dedupe_key,
    status,
    attempts: Number(row.attempts),
    httpStatus: row.http_status === null ? null : Number(row.http_status),
    error: row.error,
    host: row.host,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface FileLeaseRow {
  id: string;
  bot_id: string;
  workspace: string;
  paths_json: string;
  note: string | null;
  created_at: string;
  expires_at: string;
}

function mapFileLease(row: FileLeaseRow): FileLease | null {
  let paths: unknown;
  try {
    paths = JSON.parse(row.paths_json);
  } catch {
    return null;
  }
  if (!Array.isArray(paths) || paths.some((item) => typeof item !== 'string')) return null;
  return {
    id: row.id,
    botId: row.bot_id,
    workspace: row.workspace,
    paths,
    note: row.note,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}
