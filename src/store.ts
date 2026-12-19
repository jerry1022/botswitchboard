import './quiet.js';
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
import { dummyTokenHash, hashToken, safeEqualHex } from './crypto.js';
import { likePattern } from './validate.js';
import type {
  Bot,
  MemoryEntry,
  Message,
  ReadCursor,
  Task,
  TaskNote,
  TaskPriority,
  TaskStatus,
  Vendor,
  WakeEvent,
  WakeMode,
  WakeReason,
  WakeStatus,
} from './types.js';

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
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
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
  reason TEXT NOT NULL CHECK (reason IN ('mention', 'assignment')),
  status TEXT NOT NULL CHECK (status IN ('sent', 'blocked_hop_limit', 'blocked_cooldown', 'blocked_budget', 'failed')),
  hop_count INTEGER NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (bot_id) REFERENCES bots(id)
);

CREATE INDEX IF NOT EXISTS idx_messages_channel_created ON messages(channel, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_wakes_bot_created ON wake_events(bot_id, created_at);
CREATE INDEX IF NOT EXISTS idx_wakes_created ON wake_events(created_at);
CREATE INDEX IF NOT EXISTS idx_wakes_dedupe ON wake_events(bot_id, event_id, created_at);
`;

function asObject<T>(value: unknown): T | undefined {
  if (!value || typeof value !== 'object') return undefined;
  return value as T;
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

export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
    this.migrate();
    this.ensureDefaultContextDocs();
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_messages_channel_seq ON messages(channel, seq)`);
  }

  /** Upgrade databases created before message seq cursors, pinned memory, and shared context docs. */
  private migrate(): void {
    const version = asObject<{ value: string }>(
      this.db.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get(),
    );
    if (version && version.value !== '1' && version.value !== '2' && version.value !== '3') {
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
    if (!version) {
      this.db.prepare(`INSERT INTO schema_meta (key, value) VALUES ('version', '3')`).run();
    } else if (version.value !== '3') {
      this.db.prepare(`UPDATE schema_meta SET value = '3' WHERE key = 'version'`).run();
    }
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

  close(): void {
    this.db.close();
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
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO bots (
            id, name, vendor, token_hash, wake_mode, wake_url, wake_secret, wake_authorization, email, created_at, enabled
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        );
    } else {
      this.db
        .prepare(
          `UPDATE bots SET
            name = ?, vendor = ?, token_hash = ?, wake_mode = ?, wake_url = ?, wake_secret = ?,
            wake_authorization = ?, email = ?, enabled = ?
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

  listRecentMessages(limit: number): Message[] {
    const rows = this.db
      .prepare(`SELECT * FROM messages ORDER BY seq DESC LIMIT ?`)
      .all(limit) as unknown as MessageRow[];
    return rows.reverse().map(mapMessage);
  }

  listChannels(): string[] {
    const rows = this.db
      .prepare(`SELECT DISTINCT channel FROM messages ORDER BY channel ASC`)
      .all() as unknown as { channel: string }[];
    return rows.map((row) => row.channel);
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

  listWakes(limit: number): WakeEvent[] {
    const rows = this.db
      .prepare(`SELECT * FROM wake_events ORDER BY created_at DESC LIMIT ?`)
      .all(limit) as unknown as WakeRow[];
    return rows.map(mapWake);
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
