export const VENDORS = ['grok', 'anthropic', 'openai', 'meta', 'custom', 'orca', 'openclaw', 'hermes', 'gemini'] as const;
export type Vendor = (typeof VENDORS)[number];
export type WakeMode = 'webhook' | 'poll' | 'email_webhook';
export type TaskStatus = 'open' | 'in_progress' | 'review' | 'done' | 'blocked';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type WakeStatus =
  | 'sent'
  | 'blocked_hop_limit'
  | 'blocked_cooldown'
  | 'blocked_budget'
  | 'failed'
  | 'skipped_paused';
export type WakeReason = 'mention' | 'assignment';
export type BreakerHealth = 'idle' | 'holding' | 'capped';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const APPROVAL_ACTIONS = ['git_push', 'release', 'deploy', 'external_post', 'delete_data'] as const;

export interface CircuitConfig {
  maxHops: number;
  cooldownSeconds: number;
  maxWakesPerHour: number;
  dedupeWindowSeconds: number;
  chainWindowSeconds: number;
}

export const DEFAULT_CIRCUIT: CircuitConfig = {
  maxHops: 4,
  cooldownSeconds: 30,
  maxWakesPerHour: 60,
  dedupeWindowSeconds: 600,
  chainWindowSeconds: 900,
};

export const LIMITS = {
  body: 8000,
  title: 200,
  description: 8000,
  note: 4000,
  tags: 8,
  tagLength: 32,
  mentions: 20,
  memoryValue: 16000,
  memoryQuery: 200,
  contextContent: 32000,
  contextTitle: 80,
  name: 80,
  pauseReason: 200,
  approvalAction: 32,
  approvalSummary: 200,
  approvalDetails: 8000,
  approvalNote: 4000,
  approvalId: 80,
  jsonBody: '256kb',
  inboundWebhookPerMinute: 60,
  oauthPerMinute: 60,
  auditPerMinute: 120,
  mcpPerMinute: 300,
  webhookTimeoutMs: 5000,
  webhookBodyBytes: 64 * 1024,
  tokenMin: 8,
  tokenMax: 512,
  urlMax: 2048,
  auditList: 200,
  auditExport: 10_000,
} as const;

export interface Bot {
  id: string;
  name: string;
  vendor: Vendor;
  tokenHash: string;
  wakeMode: WakeMode;
  wakeUrl: string | null;
  wakeSecret: string | null;
  wakeAuthorization: string | null;
  email: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  enabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  pausedAt: string | null;
}

export interface BotPublic {
  id: string;
  name: string;
  vendor: Vendor;
  wakeMode: WakeMode;
  lastSeenAt: string | null;
  enabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  pausedAt: string | null;
  circuit: {
    wakesLastHour: number;
    blockedLastHour: number;
    cooldownUntil: string | null;
    status: BreakerHealth;
  };
}

export interface Message {
  seq: number;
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

export interface ReadCursor {
  seq: number;
  at: string;
}

export interface TaskNote {
  id: string;
  taskId: string;
  authorId: string;
  note: string;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string | null;
  creatorId: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  notes: TaskNote[];
}

export interface MemoryEntry {
  namespace: string;
  key: string;
  value: unknown;
  valueType: 'json' | 'text';
  authorId: string;
  updatedAt: string;
  pinned: boolean;
}

export interface WakeEvent {
  id: string;
  botId: string;
  eventId: string;
  reason: WakeReason;
  status: WakeStatus;
  hopCount: number;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

export interface CircuitSnapshot {
  sentLastHour: number;
  blockedBudget: number;
  blockedGuard: number;
  maxWakesPerHour: number;
}

export interface KillSwitchState {
  wakesPaused: boolean;
  pausedReason: string | null;
  pausedAt: string | null;
}

export interface PausedBotState {
  id: string;
  name: string;
  pausedReason: string | null;
  pausedAt: string | null;
}

export interface KillSwitchSnapshot extends KillSwitchState {
  pausedBots: PausedBotState[];
}

export interface WakeStats {
  total: number;
  sent: number;
  failed: number;
  circuitTripped: number;
  suppressed: number;
  skippedPaused: number;
}

export interface Approval {
  id: string;
  botId: string;
  action: string;
  summary: string;
  details: string | null;
  status: ApprovalStatus;
  decisionNote: string | null;
  decidedBy: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export function breakerHealth(snapshot: CircuitSnapshot): BreakerHealth {
  if (snapshot.sentLastHour >= snapshot.maxWakesPerHour) return 'capped';
  if (snapshot.blockedBudget > 0 || snapshot.blockedGuard > 0) return 'holding';
  return 'idle';
}
