import { z } from 'zod';
import {
  VENDORS,
  type BotPublic,
  type MemoryEntry,
  type Message,
  type Task,
  type TaskPriority,
  type TaskStatus,
  type Vendor,
  type WakeEvent,
  type WakeMode,
  type WakeReason,
  type WakeStatus,
} from './types.js';
const WAKE_MODES = ['webhook', 'poll', 'email_webhook'] as const;
const TASK_STATUSES = ['open', 'in_progress', 'review', 'done', 'blocked'] as const;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
const WAKE_STATUSES = ['sent', 'blocked_hop_limit', 'blocked_cooldown', 'blocked_budget', 'failed', 'skipped_paused'] as const;
const WAKE_REASONS = ['mention', 'assignment', 'handoff'] as const;
const ALERT_KINDS = ['hop_limit', 'cooldown', 'budget', 'webhook_error'] as const;
const CIRCUIT_STATUSES = ['idle', 'holding', 'capped'] as const;

const vendorSchema = z.enum(VENDORS);
const wakeModeSchema = z.enum(WAKE_MODES);
const taskStatusSchema = z.enum(TASK_STATUSES);
const prioritySchema = z.enum(PRIORITIES);
const wakeStatusSchema = z.enum(WAKE_STATUSES);
const wakeReasonSchema = z.enum(WAKE_REASONS);
const alertKindSchema = z.enum(ALERT_KINDS);
const circuitStatusSchema = z.enum(CIRCUIT_STATUSES);

const officeTaskSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    status: taskStatusSchema,
    priority: prioritySchema,
    updatedAt: z.string(),
  })
  .strict();

const officePostSchema = z
  .object({
    id: z.string(),
    channel: z.string(),
    body: z.string(),
    createdAt: z.string(),
    direction: z.enum(['authored', 'mentioned']),
  })
  .strict();

const officeMemorySchema = z
  .object({
    namespace: z.string(),
    key: z.string(),
    preview: z.string(),
    updatedAt: z.string(),
  })
  .strict();

const officeWakeSchema = z
  .object({
    id: z.string(),
    status: wakeStatusSchema,
    reason: wakeReasonSchema,
    hopCount: z.number().int(),
    createdAt: z.string(),
    error: z.string().nullable(),
  })
  .strict();

const officeAlertSchema = z
  .object({
    kind: alertKindSchema,
    live: z.boolean(),
    wakeId: z.string().nullable(),
    createdAt: z.string().nullable(),
    error: z.string().nullable(),
    hopCount: z.number().int().nullable(),
  })
  .strict();

const officeBotSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    vendor: vendorSchema,
    wakeMode: wakeModeSchema,
    lastSeenAt: z.string().nullable(),
    zone: z.enum(['desk', 'lounge']),
    activity: z.enum(['working', 'idle']),
    seat: z.number().int().nonnegative(),
    circuitStatus: circuitStatusSchema,
    cooldownUntil: z.string().nullable(),
    task: officeTaskSchema.nullable(),
    alerts: z.array(officeAlertSchema),
    primaryAlert: alertKindSchema.nullable(),
    tasks: z.array(officeTaskSchema),
    posts: z.array(officePostSchema),
    memory: z.array(officeMemorySchema),
    wakes: z.array(officeWakeSchema),
  })
  .strict();

const officeSignalSchema = z
  .object({
    id: z.string(),
    kind: z.enum(['message', 'wake']),
    fromId: z.string().nullable(),
    toId: z.string().nullable(),
    target: z.enum(['bot', 'board', 'rack']),
    createdAt: z.string(),
    label: z.string(),
    status: wakeStatusSchema.nullable(),
    alert: z.boolean(),
  })
  .strict();

const bulletinSchema = z
  .object({
    id: z.string(),
    authorId: z.string(),
    channel: z.string(),
    body: z.string(),
    createdAt: z.string(),
  })
  .strict();

export const officeStateSchema = z
  .object({
    now: z.string(),
    demo: z.boolean(),
    zones: z.tuple([z.literal('desks'), z.literal('board'), z.literal('switchboard'), z.literal('lounge')]),
    bots: z.array(officeBotSchema),
    signals: z.array(officeSignalSchema),
    bulletin: z.array(bulletinSchema),
  })
  .strict();

export const officeQuerySchema = z
  .object({
    signalLimit: z.string().regex(/^(?:[1-9]|1[0-2])$/),
  })
  .strict();

export type OfficeState = z.infer<typeof officeStateSchema>;
export type OfficeBot = z.infer<typeof officeBotSchema>;
export type OfficeAlert = z.infer<typeof officeAlertSchema>;
export type OfficeSignal = z.infer<typeof officeSignalSchema>;
export type AlertKind = z.infer<typeof alertKindSchema>;

export interface OfficeSource {
  now: string;
  demo: boolean;
  bots: BotPublic[];
  messages: Message[];
  tasks: Task[];
  memory: MemoryEntry[];
  wakes: WakeEvent[];
}

export interface DeriveOfficeOptions {
  signalLimit?: number;
}

const ALERT_BY_STATUS: Partial<Record<WakeStatus, AlertKind>> = {
  blocked_hop_limit: 'hop_limit',
  blocked_cooldown: 'cooldown',
  blocked_budget: 'budget',
  failed: 'webhook_error',
};

const ALERT_SEVERITY: Record<AlertKind, number> = {
  budget: 0,
  hop_limit: 1,
  webhook_error: 2,
  cooldown: 3,
};

const TASK_STATUS_SET = new Set<string>(TASK_STATUSES);
const PRIORITY_SET = new Set<string>(PRIORITIES);
const WAKE_STATUS_SET = new Set<string>(WAKE_STATUSES);
const WAKE_REASON_SET = new Set<string>(WAKE_REASONS);
const VENDOR_SET = new Set<string>(VENDORS);
const WAKE_MODE_SET = new Set<string>(WAKE_MODES);

/**
 * Plain text for JSON consumers. Strips control characters and truncates.
 * Callers must render the result as text (textContent or canvas fillText).
 */
export function plainText(value: unknown, max: number): string {
  const raw = typeof value === 'string' ? value : value == null ? '' : safeStringify(value);
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

function safeStringify(value: unknown): string {
  try {
    const encoded = JSON.stringify(value);
    return typeof encoded === 'string' ? encoded : '';
  } catch {
    return '';
  }
}

function asVendor(value: string): Vendor {
  return VENDOR_SET.has(value) ? (value as Vendor) : 'custom';
}

function asWakeMode(value: string): WakeMode {
  return WAKE_MODE_SET.has(value) ? (value as WakeMode) : 'poll';
}

function asTaskStatus(value: string): TaskStatus | null {
  return TASK_STATUS_SET.has(value) ? (value as TaskStatus) : null;
}

function asPriority(value: string): TaskPriority {
  return PRIORITY_SET.has(value) ? (value as TaskPriority) : 'normal';
}

function asWakeStatus(value: string): WakeStatus | null {
  return WAKE_STATUS_SET.has(value) ? (value as WakeStatus) : null;
}

function asWakeReason(value: string): WakeReason | null {
  return WAKE_REASON_SET.has(value) ? (value as WakeReason) : null;
}

function errorCode(detail: Record<string, unknown> | null): string | null {
  if (!detail || typeof detail.error !== 'string') return null;
  const cleaned = plainText(detail.error, 40);
  return /^[a-z0-9_]+$/.test(cleaned) ? cleaned : null;
}

function activityRank(status: TaskStatus): number | null {
  if (status === 'in_progress') return 0;
  if (status === 'review') return 1;
  return null;
}

function toOfficeTask(task: Task): z.infer<typeof officeTaskSchema> | null {
  const status = asTaskStatus(task.status);
  if (!status) return null;
  return {
    id: plainText(task.id, 80),
    title: plainText(task.title, 200),
    status,
    priority: asPriority(task.priority),
    updatedAt: plainText(task.updatedAt, 40),
  };
}

function newestMessages(messages: Message[]): Message[] {
  return [...messages].reverse();
}

function buildAlerts(bot: BotPublic, wakes: WakeEvent[], nowMs: number): OfficeAlert[] {
  const byKind = new Map<AlertKind, OfficeAlert>();
  for (const wake of wakes) {
    if (wake.botId !== bot.id) continue;
    const status = asWakeStatus(wake.status);
    if (!status) continue;
    const kind = ALERT_BY_STATUS[status];
    if (!kind || byKind.has(kind)) continue;
    byKind.set(kind, {
      kind,
      live: false,
      wakeId: plainText(wake.id, 80),
      createdAt: plainText(wake.createdAt, 40),
      error: errorCode(wake.detail),
      hopCount: Number.isInteger(wake.hopCount) ? wake.hopCount : null,
    });
  }
  if (bot.circuit.cooldownUntil) {
    const until = Date.parse(bot.circuit.cooldownUntil);
    if (Number.isFinite(until) && until > nowMs) {
      const existing = byKind.get('cooldown');
      byKind.set('cooldown', {
        kind: 'cooldown',
        live: true,
        wakeId: existing?.wakeId ?? null,
        createdAt: existing?.createdAt ?? null,
        error: null,
        hopCount: existing?.hopCount ?? null,
      });
    }
  }
  if (bot.circuit.status === 'capped') {
    const existing = byKind.get('budget');
    byKind.set('budget', {
      kind: 'budget',
      live: true,
      wakeId: existing?.wakeId ?? null,
      createdAt: existing?.createdAt ?? null,
      error: existing?.error ?? null,
      hopCount: existing?.hopCount ?? null,
    });
  }
  return [...byKind.values()].sort((a, b) => ALERT_SEVERITY[a.kind] - ALERT_SEVERITY[b.kind]);
}

function buildSignals(source: OfficeSource, signalLimit: number): OfficeSignal[] {
  const messageSignals: OfficeSignal[] = [];
  for (const message of newestMessages(source.messages)) {
    const targets = message.mentions.filter((id) => id && id !== message.authorId);
    if (targets.length === 0) {
      messageSignals.push({
        id: `msg:${message.id}:board`,
        kind: 'message',
        fromId: message.authorId,
        toId: null,
        target: 'board',
        createdAt: message.createdAt,
        label: plainText(message.body, 80),
        status: null,
        alert: false,
      });
      continue;
    }
    for (const target of targets) {
      messageSignals.push({
        id: `msg:${message.id}:${target}`,
        kind: 'message',
        fromId: message.authorId,
        toId: target,
        target: 'bot',
        createdAt: message.createdAt,
        label: plainText(message.body, 80),
        status: null,
        alert: false,
      });
    }
  }
  const wakeSignals: OfficeSignal[] = [];
  for (const wake of source.wakes) {
    const status = asWakeStatus(wake.status);
    if (!status) continue;
    wakeSignals.push({
      id: `wake:${wake.id}`,
      kind: 'wake',
      fromId: null,
      toId: wake.botId,
      target: 'bot',
      createdAt: wake.createdAt,
      label: plainText(status, 40),
      status,
      alert: status !== 'sent',
    });
  }
  const msgTake = Math.min(messageSignals.length, Math.ceil(signalLimit / 2));
  const wakeTake = Math.min(wakeSignals.length, signalLimit - msgTake);
  const extraMessages = Math.min(messageSignals.length - msgTake, signalLimit - msgTake - wakeTake);
  const chosen = [...messageSignals.slice(0, msgTake + extraMessages), ...wakeSignals.slice(0, wakeTake)];
  return chosen
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, signalLimit)
    .map((signal) => ({
      ...signal,
      id: plainText(signal.id, 160),
      fromId: signal.fromId ? plainText(signal.fromId, 80) : null,
      toId: signal.toId ? plainText(signal.toId, 80) : null,
      createdAt: plainText(signal.createdAt, 40),
    }));
}

/**
 * Shape live switchboard state for the 8-bit office.
 * Working seats are `in_progress` (claimed or updated) and `review`.
 * Open, blocked, and done tasks leave the bot in the lounge.
 * Breaker alerts come from the recent wake log, plus a live cooldown or hourly cap.
 */
export function deriveOffice(source: OfficeSource, options: DeriveOfficeOptions = {}): OfficeState {
  const signalLimit = options.signalLimit ?? 8;
  if (!Number.isInteger(signalLimit) || signalLimit < 1 || signalLimit > 12) {
    throw new Error('signalLimit must be an integer from 1 to 12');
  }
  const nowMs = Date.parse(source.now);
  const messagesNewest = newestMessages(source.messages);
  const bots = source.bots.map((bot, seat) => {
    const assigned = source.tasks
      .filter((task) => task.assigneeId === bot.id)
      .map(toOfficeTask)
      .filter((task): task is NonNullable<typeof task> => task !== null);
    const active = [...assigned].sort((a, b) => {
      const rankA = activityRank(a.status) ?? 9;
      const rankB = activityRank(b.status) ?? 9;
      if (rankA !== rankB) return rankA - rankB;
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    })[0];
    const working = active ? activityRank(active.status) !== null : false;
    const tasks = assigned.slice(0, 8);
    if (working && active && !tasks.some((task) => task.id === active.id)) {
      tasks.unshift(active);
      tasks.pop();
    }
    const posts = messagesNewest
      .filter((message) => message.authorId === bot.id || message.mentions.includes(bot.id))
      .slice(0, 6)
      .map((message) => ({
        id: plainText(message.id, 80),
        channel: plainText(message.channel, 40),
        body: plainText(message.body, 180),
        createdAt: plainText(message.createdAt, 40),
        direction: message.authorId === bot.id ? ('authored' as const) : ('mentioned' as const),
      }));
    const memory = source.memory
      .filter((entry) => entry.authorId === bot.id)
      .slice(0, 6)
      .map((entry) => ({
        namespace: plainText(entry.namespace, 64),
        key: plainText(entry.key, 64),
        preview: plainText(typeof entry.value === 'string' ? entry.value : safeStringify(entry.value), 160),
        updatedAt: plainText(entry.updatedAt, 40),
      }));
    const wakes = source.wakes
      .filter((wake) => wake.botId === bot.id)
      .map((wake) => {
        const status = asWakeStatus(wake.status);
        const reason = asWakeReason(wake.reason);
        if (!status || !reason) return null;
        return {
          id: plainText(wake.id, 80),
          status,
          reason,
          hopCount: Number.isInteger(wake.hopCount) ? wake.hopCount : 0,
          createdAt: plainText(wake.createdAt, 40),
          error: errorCode(wake.detail),
        };
      })
      .filter((wake): wake is NonNullable<typeof wake> => wake !== null)
      .slice(0, 8);
    const alerts = buildAlerts(bot, source.wakes, Number.isFinite(nowMs) ? nowMs : 0);
    const circuitStatus = CIRCUIT_STATUSES.includes(bot.circuit.status) ? bot.circuit.status : 'idle';
    return {
      id: plainText(bot.id, 80),
      name: plainText(bot.name, 80),
      vendor: asVendor(bot.vendor),
      wakeMode: asWakeMode(bot.wakeMode),
      lastSeenAt: bot.lastSeenAt ? plainText(bot.lastSeenAt, 40) : null,
      zone: working ? ('desk' as const) : ('lounge' as const),
      activity: working ? ('working' as const) : ('idle' as const),
      seat,
      circuitStatus,
      cooldownUntil: bot.circuit.cooldownUntil ? plainText(bot.circuit.cooldownUntil, 40) : null,
      task: working && active ? active : null,
      alerts,
      primaryAlert: alerts[0]?.kind ?? null,
      tasks,
      posts,
      memory,
      wakes,
    };
  });

  const state: OfficeState = {
    now: plainText(source.now, 40),
    demo: source.demo === true,
    zones: ['desks', 'board', 'switchboard', 'lounge'],
    bots,
    signals: buildSignals(source, signalLimit),
    bulletin: messagesNewest.slice(0, 4).map((message) => ({
      id: plainText(message.id, 80),
      authorId: plainText(message.authorId, 80),
      channel: plainText(message.channel, 40),
      body: plainText(message.body, 180),
      createdAt: plainText(message.createdAt, 40),
    })),
  };
  return officeStateSchema.parse(state);
}

export function parseOfficeSignalLimit(value: unknown): { ok: true; signalLimit?: number } | { ok: false } {
  if (value === undefined) return { ok: true };
  if (typeof value !== 'string') return { ok: false };
  const parsed = officeQuerySchema.safeParse({ signalLimit: value });
  if (!parsed.success || !parsed.data.signalLimit) return { ok: false };
  return { ok: true, signalLimit: Number(parsed.data.signalLimit) };
}
