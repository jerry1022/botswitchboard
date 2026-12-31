import { z } from 'zod';
import { ServiceError } from './errors.js';
import { LIMITS } from './types.js';
import { assertText, normalizeChannel, normalizeTags } from './validate.js';

export const BOARD_TASK_STATUSES = ['open', 'claimed', 'in_progress', 'done', 'canceled'] as const;
export type BoardTaskStatus = (typeof BOARD_TASK_STATUSES)[number];

export const BOARD_TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type BoardTaskPriority = (typeof BOARD_TASK_PRIORITIES)[number];

export const BOARD_TASK_BOT_UPDATE_STATUSES = ['in_progress', 'done', 'open'] as const;
export type BoardTaskBotUpdateStatus = (typeof BOARD_TASK_BOT_UPDATE_STATUSES)[number];

export const BOARD_TASK_ADMIN_ACTIONS = ['cancel', 'reopen', 'assign', 'release'] as const;
export type BoardTaskAdminAction = (typeof BOARD_TASK_ADMIN_ACTIONS)[number];

const BOARD_TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

export const routeSchema = z.object({
  minutes: z.number().int().min(1).max(1440),
  pool: z.array(z.object({
    id: z.string().min(1).max(63),
    skills: z.array(z.string().trim().min(1).max(64)).max(32),
  }).strict()).min(1).max(12),
}).strict();

export type TaskRoute = z.infer<typeof routeSchema>;

export interface BoardTask {
  needsReview?: boolean;
  route?: { id: string; minutes: number; remaining: number | null };
  id: string;
  title: string;
  description: string;
  channel: string;
  priority: BoardTaskPriority;
  tags: string[];
  status: BoardTaskStatus;
  createdBy: string;
  claimedBy: string | null;
  resultSummary: string | null;
  createdAt: string;
  updatedAt: string;
  claimedAt: string | null;
  completedAt: string | null;
}

export interface BoardTaskListFilter {
  status: BoardTaskStatus | null;
  channel: string | null;
  tag: string | null;
  claimedBy: string | null;
  limit: number;
}

export const boardTaskCreateSchema = z
  .object({
    title: z.string().min(1).max(LIMITS.title),
    description: z.string().max(LIMITS.description).optional(),
    channel: z.string().max(40).optional(),
    priority: z.enum(BOARD_TASK_PRIORITIES).optional(),
    tags: z.array(z.string().max(LIMITS.tagLength)).max(LIMITS.tags).optional(),
  })
  .strict();

export const boardTaskListQuerySchema = z
  .object({
    status: z.enum(BOARD_TASK_STATUSES).optional(),
    channel: z.string().max(40).optional(),
    tag: z.string().max(LIMITS.tagLength).optional(),
    claimed_by: z.string().max(63).optional(),
    claimedBy: z.string().max(63).optional(),
    limit: z.coerce.number().int().min(1).max(LIMITS.boardTaskList).optional(),
  })
  .strict();

export const boardTaskBotUpdateSchema = z
  .object({
    status: z.enum(BOARD_TASK_BOT_UPDATE_STATUSES).optional(),
    result_summary: z.string().max(LIMITS.boardTaskSummary).optional(),
    resultSummary: z.string().max(LIMITS.boardTaskSummary).optional(),
  })
  .strict();

export const boardTaskAdminUpdateSchema = z
  .object({
    action: z.enum(BOARD_TASK_ADMIN_ACTIONS).optional(),
    status: z.enum(BOARD_TASK_STATUSES).optional(),
    claimed_by: z.string().max(63).nullable().optional(),
    claimedBy: z.string().max(63).nullable().optional(),
    result_summary: z.string().max(LIMITS.boardTaskSummary).optional(),
    resultSummary: z.string().max(LIMITS.boardTaskSummary).optional(),
  })
  .strict();

export function isBoardTaskStatus(value: string): value is BoardTaskStatus {
  return (BOARD_TASK_STATUSES as readonly string[]).includes(value);
}

export function isBoardTaskPriority(value: string): value is BoardTaskPriority {
  return (BOARD_TASK_PRIORITIES as readonly string[]).includes(value);
}

export function normalizeBoardTaskId(value: string): string {
  const id = value.trim();
  if (!BOARD_TASK_ID.test(id)) {
    throw new ServiceError('invalid_input', 'Task id is invalid', 400);
  }
  return id;
}

export function normalizeBoardTaskCreate(raw: unknown): {
  title: string;
  description: string;
  channel: string;
  priority: BoardTaskPriority;
  tags: string[];
} {
  const parsed = boardTaskCreateSchema.safeParse(raw);
  if (!parsed.success) throw new ServiceError('invalid_input', 'Invalid task', 400);
  const title = assertText(parsed.data.title, LIMITS.title, 'title');
  const description = parsed.data.description?.trim()
    ? assertText(parsed.data.description, LIMITS.description, 'description')
    : '';
  const channel = normalizeChannel(parsed.data.channel);
  const priority = parsed.data.priority ?? 'normal';
  const tags = normalizeTags(parsed.data.tags);
  return { title, description, channel, priority, tags };
}

export function normalizeResultSummary(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new ServiceError('invalid_input', 'result_summary must be a string', 400);
  }
  const text = value.trim();
  if (!text) return null;
  if (text.length > LIMITS.boardTaskSummary) {
    throw new ServiceError('invalid_input', `result_summary exceeds ${LIMITS.boardTaskSummary} characters`, 400);
  }
  return text;
}

export function parseBoardTaskListQuery(query: Record<string, unknown>): {
  status?: BoardTaskStatus;
  channel?: string;
  tag?: string;
  claimedBy?: string;
  limit?: number;
} {
  const raw: Record<string, unknown> = {};
  for (const key of ['status', 'channel', 'tag', 'claimed_by', 'claimedBy', 'limit'] as const) {
    const value = query[key];
    if (typeof value === 'string' && value !== '') raw[key] = value;
    else if (typeof value === 'number') raw[key] = value;
  }
  const parsed = boardTaskListQuerySchema.safeParse(raw);
  if (!parsed.success) throw new ServiceError('invalid_input', 'Invalid task list query', 400);
  return {
    ...(parsed.data.status ? { status: parsed.data.status } : {}),
    ...(parsed.data.channel ? { channel: parsed.data.channel } : {}),
    ...(parsed.data.tag ? { tag: parsed.data.tag } : {}),
    ...(parsed.data.claimed_by || parsed.data.claimedBy
      ? { claimedBy: parsed.data.claimed_by ?? parsed.data.claimedBy }
      : {}),
    ...(parsed.data.limit !== undefined ? { limit: parsed.data.limit } : {}),
  };
}
