export const VENDORS = ['grok', 'anthropic', 'openai', 'meta', 'custom', 'orca', 'openclaw', 'hermes', 'gemini',
  'deepseek', 'mistral', 'qwen', 'kimi', 'glm', 'minimax', 'sonar', 'groq', 'openrouter', 'together', 'ollama', 'lmstudio', 'copilot-cli', 'amp', 'qwen-code', 'droid', 'kilo', 'trae', 'antigravity', 'kimi-cli', 'vibe', 'langchain', 'crew', 'agents-sdk', 'flowise', 'dify'] as const;
export type Vendor = (typeof VENDORS)[number];
export type WakeMode = 'webhook' | 'poll' | 'email_webhook';
export const TRUST_LEVELS = ['local', 'cloud', 'untrusted'] as const;
export type TrustLevel = (typeof TRUST_LEVELS)[number];
export type TaskStatus = 'open' | 'in_progress' | 'review' | 'done' | 'blocked';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type WakeStatus =
  | 'sent'
  | 'blocked_hop_limit'
  | 'blocked_cooldown'
  | 'blocked_budget'
  | 'failed'
  | 'skipped_paused';
export type WakeReason = 'mention' | 'assignment' | 'handoff';
export const CHECKPOINT_SCHEMA_VERSION = 'botswitchboard.checkpoint/v1' as const;
export const CHECKPOINT_STATUSES = ['open', 'handed_off', 'claimed', 'acked', 'completed', 'cancelled'] as const;
export type CheckpointStatus = (typeof CHECKPOINT_STATUSES)[number];
export const CHECKPOINT_REASONS = ['usage_limit', 'context_full', 'handoff', 'end_of_day', 'blocked', 'other'] as const;
export type CheckpointReason = (typeof CHECKPOINT_REASONS)[number];
export type BreakerHealth = 'idle' | 'holding' | 'capped';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const APPROVAL_ACTIONS = [
  'git_push',
  'release',
  'deploy',
  'external_post',
  'delete_data',
  'checkpoint_handoff',
] as const;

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
  checkpointGoal: 200,
  checkpointItem: 2000,
  checkpointItems: 32,
  checkpointFiles: 64,
  checkpointFilePath: 512,
  checkpointRepo: 200,
  checkpointBranch: 200,
  checkpointCommit: 64,
  checkpointConstraint: 500,
  checkpointConstraints: 16,
  checkpointPayloadBytes: 48_000,
  checkpointId: 80,
  checkpointPreferredBots: 8,
  checkpointList: 100,
  alertChannels: 16,
  alertDeliveries: 100,
  channelAclMembers: 64,
  channelAclChannels: 128,
  meetingTitle: 200,
  meetingAgenda: 8000,
  meetingContent: 8000,
  meetingSummary: 8000,
  meetingParticipants: 32,
  meetingList: 100,
  meetingTurns: 400,
  meetingId: 80,
  meetingDefaultRounds: 6,
  meetingMaxRounds: 50,
  meetingTurnsPerRound: 32,
  privacyPreview: 8000,
  boardTaskList: 100,
  boardTaskSummary: 4000,
  boardTaskId: 80,
  usageTokensPerField: 10_000_000,
  usageModel: 80,
  usageRef: 80,
  usageExport: 10_000,
} as const;

export const MEETING_STATUSES = ['open', 'paused', 'concluded'] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];
export const MEETING_TURN_KINDS = ['idea', 'question', 'reply', 'decision', 'human_note'] as const;
export type MeetingTurnKind = (typeof MEETING_TURN_KINDS)[number];
export const BOT_MEETING_TURN_KINDS = ['idea', 'question', 'reply', 'decision'] as const;
export type BotMeetingTurnKind = (typeof BOT_MEETING_TURN_KINDS)[number];

export interface Meeting {
  id: string;
  title: string;
  agenda: string;
  channel: string;
  participants: string[];
  status: MeetingStatus;
  maxRounds: number;
  currentRound: number;
  turnCount: number;
  summary: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  concludedAt: string | null;
}

export interface MeetingTurn {
  id: string;
  meetingId: string;
  speaker: string;
  kind: MeetingTurnKind;
  content: string;
  replyToId: string | null;
  roundNumber: number;
  createdAt: string;
}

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
  trustLevel: TrustLevel;
}

export interface BotPublic {
  id: string;
  name: string;
  vendor: Vendor;
  wakeMode: WakeMode;
  trustLevel: TrustLevel;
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

export interface Checkpoint {
  schemaVersion: typeof CHECKPOINT_SCHEMA_VERSION;
  id: string;
  goal: string;
  status: CheckpointStatus;
  done: string[];
  tried: string[];
  failedApproaches: string[];
  currentSuspicions: string[];
  nextSteps: string[];
  filesTouched: string[];
  repo: string | null;
  branch: string | null;
  commit: string | null;
  constraints: string[];
  fromBot: string;
  toBot: string | null;
  reason: CheckpointReason;
  approvalId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CheckpointPublic {
  schema_version: typeof CHECKPOINT_SCHEMA_VERSION;
  id: string;
  goal: string;
  status: CheckpointStatus;
  done: string[];
  tried: string[];
  failed_approaches: string[];
  current_suspicions: string[];
  next_steps: string[];
  files_touched: string[];
  repo: string | null;
  branch: string | null;
  commit: string | null;
  constraints: string[];
  from_bot: string;
  to_bot: string | null;
  reason: CheckpointReason;
  created_at: string;
  updated_at: string;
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
