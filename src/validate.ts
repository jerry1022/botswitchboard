import { z } from 'zod';
import { AUDIT_EVENT_TYPES, AUDIT_LIST_DEFAULT, AUDIT_LIST_MAX } from './audit.js';
import { CONTEXT_SLUG_PATTERN, isContextSlug, type ContextSlug } from './context-docs.js';
import { LIMITS } from './types.js';
import { ServiceError } from './errors.js';

const CHANNEL = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const BOT_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
const TAG = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const NS = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const APPROVAL_ACTION = /^[a-z][a-z0-9_]{0,31}$/;
const APPROVAL_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

export function normalizeChannel(value: string | undefined): string {
  const channel = (value ?? 'general').trim().toLowerCase();
  if (!CHANNEL.test(channel)) {
    throw new ServiceError('invalid_channel', 'Channel must match ^[a-z0-9][a-z0-9_-]{0,39}$');
  }
  return channel;
}

export function normalizeBotId(value: string, label = 'bot id'): string {
  const id = value.trim().toLowerCase();
  if (!BOT_ID.test(id)) {
    throw new ServiceError('invalid_bot', `${label} must match ^[a-z0-9][a-z0-9-]{0,62}$`);
  }
  return id;
}

export function normalizeTags(tags: string[] | undefined): string[] {
  if (!tags || tags.length === 0) return [];
  if (tags.length > LIMITS.tags) {
    throw new ServiceError('invalid_tags', `At most ${LIMITS.tags} tags`);
  }
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().toLowerCase();
    if (!TAG.test(tag)) {
      throw new ServiceError('invalid_tags', 'Tags must match ^[a-z0-9][a-z0-9_-]{0,31}$');
    }
    if (!out.includes(tag)) out.push(tag);
  }
  return out;
}

export function normalizeMentions(mentions: string[] | undefined): string[] {
  if (!mentions || mentions.length === 0) return [];
  if (mentions.length > LIMITS.mentions) {
    throw new ServiceError('invalid_mentions', `At most ${LIMITS.mentions} mentions`);
  }
  const out: string[] = [];
  for (const raw of mentions) {
    const id = normalizeBotId(raw, 'mention');
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export function assertText(value: string, max: number, label: string): string {
  const text = value.trim();
  if (!text) throw new ServiceError('invalid_input', `${label} is required`);
  if (text.length > max) throw new ServiceError('invalid_input', `${label} exceeds ${max} characters`);
  return text;
}

export function normalizeNamespace(value: string | undefined): string {
  const namespace = (value ?? 'shared').trim();
  if (!NS.test(namespace)) {
    throw new ServiceError('invalid_namespace', 'Namespace must match ^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$');
  }
  return namespace;
}

export function normalizeMemoryKey(value: string): string {
  const key = value.trim();
  if (!NS.test(key)) {
    throw new ServiceError('invalid_key', 'Key must match ^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$');
  }
  return key;
}

export function normalizeContextSlug(value: string): ContextSlug {
  const slug = value.trim();
  if (
    !CONTEXT_SLUG_PATTERN.test(slug) ||
    slug.includes('..') ||
    slug.includes('/') ||
    slug.includes('\\') ||
    slug.includes('\0')
  ) {
    throw new ServiceError('invalid_slug', 'Slug must match ^[A-Za-z0-9._-]{1,64}$ and must not contain path segments');
  }
  if (!isContextSlug(slug)) {
    throw new ServiceError('invalid_slug', 'Slug must be SOUL.md or AGENTS.md');
  }
  return slug;
}

export function assertContextContent(value: string): string {
  if (typeof value !== 'string') throw new ServiceError('invalid_input', 'content is required');
  if (value.length > LIMITS.contextContent) {
    throw new ServiceError('invalid_input', `content exceeds ${LIMITS.contextContent} characters`);
  }
  const text = value.replace(/\u0000/g, '');
  if (!text.trim()) throw new ServiceError('invalid_input', 'content is required');
  return text;
}

export function parseSince(value: string | undefined): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new ServiceError('invalid_since', 'since must be an ISO timestamp');
  return new Date(ms).toISOString();
}

function auditQuerySchema(maxLimit: number) {
  return z
    .object({
      bot: z.string().max(63).optional(),
      event: z.enum(AUDIT_EVENT_TYPES).optional(),
      since: z.string().max(40).optional(),
      until: z.string().max(40).optional(),
      limit: z.coerce.number().int().min(1).max(maxLimit).optional(),
      offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
      format: z.enum(['jsonl', 'csv']).optional(),
    })
    .strict();
}

export interface AuditQuery {
  botId: string | null;
  eventType: string | null;
  since: string | null;
  until: string | null;
  limit: number;
  offset: number;
  format: 'jsonl' | 'csv';
}

export function parseAuditQuery(
  query: Record<string, unknown>,
  fallbackLimit = AUDIT_LIST_DEFAULT,
  maxLimit = AUDIT_LIST_MAX,
): AuditQuery {
  const raw: Record<string, unknown> = {};
  for (const key of ['bot', 'event', 'since', 'until', 'limit', 'offset', 'format'] as const) {
    const value = query[key];
    if (typeof value === 'string' && value !== '') raw[key] = value;
  }
  const parsed = auditQuerySchema(maxLimit).safeParse(raw);
  if (!parsed.success) throw new ServiceError('invalid_input', 'Invalid audit query', 400);
  const botId = parsed.data.bot ? normalizeBotId(parsed.data.bot) : null;
  return {
    botId,
    eventType: parsed.data.event ?? null,
    since: parseSince(parsed.data.since),
    until: parseSince(parsed.data.until),
    limit: parsed.data.limit ?? fallbackLimit,
    offset: parsed.data.offset ?? 0,
    format: parsed.data.format ?? 'jsonl',
  };
}

export function clampLimit(value: number | undefined, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new ServiceError('invalid_limit', `limit must be an integer from 1 to ${max}`);
  }
  return value;
}

export function likePattern(query: string): string {
  const escaped = query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  return `%${escaped.toLowerCase()}%`;
}

export function normalizePauseReason(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new ServiceError('invalid_input', 'reason must be a string');
  }
  const reason = value.trim();
  if (!reason) return null;
  if (reason.length > LIMITS.pauseReason) {
    throw new ServiceError('invalid_input', `reason exceeds ${LIMITS.pauseReason} characters`);
  }
  return reason;
}

export function normalizeApprovalAction(value: string): string {
  const action = value.trim().toLowerCase();
  if (!APPROVAL_ACTION.test(action) || action.length > LIMITS.approvalAction) {
    throw new ServiceError('invalid_action', 'Action must match ^[a-z][a-z0-9_]{0,31}$, such as git_push or release');
  }
  return action;
}

export function normalizeApprovalId(value: string): string {
  const id = value.trim();
  if (!APPROVAL_ID.test(id)) {
    throw new ServiceError('invalid_input', 'Approval id is invalid');
  }
  return id;
}

export function normalizeApprovalDetails(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    if (text.length > LIMITS.approvalDetails) {
      throw new ServiceError('invalid_input', `details exceeds ${LIMITS.approvalDetails} characters`);
    }
    return text;
  }
  if (typeof value === 'object') {
    let stored: string;
    try {
      stored = JSON.stringify(value);
    } catch {
      throw new ServiceError('invalid_input', 'details must be text or JSON');
    }
    if (stored.length > LIMITS.approvalDetails) {
      throw new ServiceError('invalid_input', `details exceeds ${LIMITS.approvalDetails} characters`);
    }
    return stored;
  }
  throw new ServiceError('invalid_input', 'details must be text or JSON');
}

export function normalizeApprovalNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new ServiceError('invalid_input', 'note must be a string');
  }
  const note = value.trim();
  if (!note) return null;
  if (note.length > LIMITS.approvalNote) {
    throw new ServiceError('invalid_input', `note exceeds ${LIMITS.approvalNote} characters`);
  }
  return note;
}
