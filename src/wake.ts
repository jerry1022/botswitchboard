import { recordAuditSafe, webhookHostOnly } from './audit.js';
import { createId, signBody, signTimestampedBody } from './crypto.js';
import { createQueue } from './lock.js';
import { decideWake } from './circuit.js';
import { postPinned } from './http-post.js';
import { resolveWebhook, WebhookUrlError } from './ssrf.js';
import { botCanReadChannel } from './channel-acl.js';
import type { Store } from './store.js';
import {
  LIMITS,
  type Checkpoint,
  type CircuitConfig,
  type Message,
  type Task,
  type WakeEvent,
  type WakeReason,
} from './types.js';
import { VERSION } from './version.js';

export type Clock = () => Date;

export interface WakeRequest {
  targetBotId: string;
  eventId: string;
  reason: WakeReason;
  hopCount: number;
  message?: Message | null;
  task?: Task | null;
  checkpoint?: Checkpoint | null;
}

export interface WakeDependencies {
  store: Store;
  circuit: CircuitConfig;
  allowPrivateWebhooks: boolean;
  localWebhookAllowlist?: readonly string[];
  publicUrl: string;
  clock?: Clock;
  timeoutMs?: number;
  post?: typeof postPinned;
  resolve?: typeof resolveWebhook;
  onCircuitTrip?: (wake: WakeEvent) => void;
  redactPayload?: (botId: string, payload: Record<string, unknown>) => Record<string, unknown>;
}

function failureCode(error: unknown): 'timeout' | 'network_error' {
  if (error instanceof Error) {
    if (error.message === 'timeout' || error.name === 'TimeoutError' || error.name === 'AbortError') {
      return 'timeout';
    }
  }
  return 'network_error';
}

function authorizationHeader(value: string): string {
  return value.includes(' ') ? value : `Bearer ${value}`;
}

export class WakeDispatcher {
  private readonly enqueue = createQueue();

  constructor(private readonly deps: WakeDependencies) {}

  dispatch(request: WakeRequest): Promise<WakeEvent> {
    return this.enqueue(() => this.dispatchOnce(request));
  }

  private async dispatchOnce(request: WakeRequest): Promise<WakeEvent> {
    const now = (this.deps.clock ?? (() => new Date()))();
    const nowIso = now.toISOString();
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const dedupeSince = new Date(now.getTime() - this.deps.circuit.dedupeWindowSeconds * 1000).toISOString();
    const target = this.deps.store.getBot(request.targetBotId);
    if (!target || !target.enabled) {
      return this.record({
        botId: request.targetBotId,
        eventId: request.eventId,
        reason: request.reason,
        status: 'failed',
        hopCount: request.hopCount,
        detail: { error: 'unknown_bot' },
        createdAt: nowIso,
      });
    }

    const killSwitch = this.deps.store.getKillSwitch();
    if (killSwitch.wakesPaused || target.paused) {
      const scope = killSwitch.wakesPaused ? 'global' : 'bot';
      const pausedReason = killSwitch.wakesPaused ? killSwitch.pausedReason : target.pausedReason;
      return this.record({
        botId: target.id,
        eventId: request.eventId,
        reason: request.reason,
        status: 'skipped_paused',
        hopCount: request.hopCount,
        detail: {
          reason: scope === 'global' ? 'global_pause' : 'bot_pause',
          pausedReason,
        },
        createdAt: nowIso,
      });
    }

    const duplicate = this.deps.store.findRecentWake(target.id, request.eventId, dedupeSince);
    const lastSent = this.deps.store.latestSentWake(target.id);
    const decision = decideWake({
      hopCount: request.hopCount,
      nowMs: now.getTime(),
      maxHops: this.deps.circuit.maxHops,
      cooldownSeconds: this.deps.circuit.cooldownSeconds,
      maxWakesPerHour: this.deps.circuit.maxWakesPerHour,
      duplicate,
      lastSentAtMs: lastSent ? Date.parse(lastSent.createdAt) : null,
      sentLastHourBot: this.deps.store.countSentSince(hourAgo, target.id),
      sentLastHourGlobal: this.deps.store.countSentSince(hourAgo, null),
    });

    if (decision.type === 'duplicate') return decision.event;
    if (decision.type === 'block') {
      return this.record({
        botId: target.id,
        eventId: request.eventId,
        reason: request.reason,
        status: decision.status,
        hopCount: request.hopCount,
        detail: decision.detail,
        createdAt: nowIso,
      });
    }

    if (target.wakeMode === 'poll') {
      return this.record({
        botId: target.id,
        eventId: request.eventId,
        reason: request.reason,
        status: 'sent',
        hopCount: request.hopCount,
        detail: { delivery: 'poll' },
        createdAt: nowIso,
      });
    }

    if (!target.wakeUrl) {
      return this.record({
        botId: target.id,
        eventId: request.eventId,
        reason: request.reason,
        status: 'failed',
        hopCount: request.hopCount,
        detail: { error: 'wake_url_not_configured' },
        createdAt: nowIso,
      });
    }

    const payload = {
      event: 'wake',
      event_id: request.eventId,
      bot_id: target.id,
      reason: request.reason,
      hop_count: request.hopCount,
      sent_at: nowIso,
      delivery: target.wakeMode,
      email: target.wakeMode === 'email_webhook' ? target.email : null,
      message:
        request.message && botCanReadChannel(this.deps.store, target.id, request.message.channel)
          ? {
              id: request.message.id,
              channel: request.message.channel,
              author_id: request.message.authorId,
              body: request.message.body,
              mentions: request.message.mentions,
              tags: request.message.tags,
              reply_to: request.message.replyTo,
              hop_count: request.message.hopCount,
              created_at: request.message.createdAt,
            }
          : null,
      task: request.task
        ? {
            id: request.task.id,
            title: request.task.title,
            description: request.task.description,
            status: request.task.status,
            priority: request.task.priority,
            assignee_id: request.task.assigneeId,
            creator_id: request.task.creatorId,
            tags: request.task.tags,
          }
        : null,
      checkpoint: request.checkpoint
        ? {
            schema_version: request.checkpoint.schemaVersion,
            id: request.checkpoint.id,
            goal: request.checkpoint.goal,
            status: request.checkpoint.status,
            from_bot: request.checkpoint.fromBot,
            to_bot: request.checkpoint.toBot,
            reason: request.checkpoint.reason,
            untrusted_cross_bot_data: true,
          }
        : null,
      switchboard: { version: VERSION, public_url: this.deps.publicUrl },
    };
    const outbound = this.deps.redactPayload ? this.deps.redactPayload(target.id, payload) : payload;
    const body = JSON.stringify(outbound);
    if (Buffer.byteLength(body) > LIMITS.webhookBodyBytes) {
      return this.record({
        botId: target.id,
        eventId: request.eventId,
        reason: request.reason,
        status: 'failed',
        hopCount: request.hopCount,
        detail: { error: 'payload_too_large' },
        createdAt: nowIso,
      });
    }

    let resolved;
    try {
      const resolve = this.deps.resolve ?? resolveWebhook;
      resolved = await resolve(target.wakeUrl, {
        allowPrivate: this.deps.allowPrivateWebhooks,
        localAllowlist: this.deps.localWebhookAllowlist ?? [],
      });
    } catch (error) {
      const code = error instanceof WebhookUrlError ? error.code : 'webhook_url_blocked';
      return this.record({
        botId: target.id,
        eventId: request.eventId,
        reason: request.reason,
        status: 'failed',
        hopCount: request.hopCount,
        detail: { error: code },
        createdAt: nowIso,
      });
    }

    const headers: Record<string, string> = {
      'content-type': 'application/json; charset=utf-8',
      accept: 'application/json',
      'user-agent': `BotSwitchboard/${VERSION}`,
      'x-switchboard-event': request.eventId,
    };
    if (target.wakeSecret) {
      const timestamp = String(Math.floor(now.getTime() / 1000));
      headers['x-switchboard-signature'] = signBody(body, target.wakeSecret);
      headers['x-botswitchboard-timestamp'] = timestamp;
      headers['x-botswitchboard-signature'] = signTimestampedBody(body, target.wakeSecret, timestamp);
    }
    if (target.wakeAuthorization) headers.authorization = authorizationHeader(target.wakeAuthorization);

    try {
      const post = this.deps.post ?? postPinned;
      const response = await post({
        url: resolved.url,
        body,
        headers,
        timeoutMs: this.deps.timeoutMs ?? LIMITS.webhookTimeoutMs,
        addresses: resolved.addresses,
      });
      if (response.status >= 300 && response.status < 400) {
        return this.record({
          botId: target.id,
          eventId: request.eventId,
          reason: request.reason,
          status: 'failed',
          hopCount: request.hopCount,
          detail: { error: 'redirect_blocked', status: response.status },
          createdAt: nowIso,
        });
      }
      if (response.status < 200 || response.status >= 300) {
        return this.record({
          botId: target.id,
          eventId: request.eventId,
          reason: request.reason,
          status: 'failed',
          hopCount: request.hopCount,
          detail: { error: 'http_error', status: response.status },
          createdAt: nowIso,
        });
      }
      return this.record({
        botId: target.id,
        eventId: request.eventId,
        reason: request.reason,
        status: 'sent',
        hopCount: request.hopCount,
        detail: { delivery: target.wakeMode, status: response.status },
        createdAt: nowIso,
      });
    } catch (error) {
      return this.record({
        botId: target.id,
        eventId: request.eventId,
        reason: request.reason,
        status: 'failed',
        hopCount: request.hopCount,
        detail: { error: failureCode(error) },
        createdAt: nowIso,
      });
    }
  }

  private record(input: Omit<WakeEvent, 'id'>): WakeEvent {
    // A duplicate insert can race the dedupe read. Surface the existing row.
    try {
      const wake = this.deps.store.insertWake({ id: createId('wake'), ...input });
      this.auditWake(wake);
      return wake;
    } catch {
      const since = new Date(Date.parse(input.createdAt) - this.deps.circuit.dedupeWindowSeconds * 1000).toISOString();
      const existing = this.deps.store.findRecentWake(input.botId, input.eventId, since);
      if (existing) return existing;
      throw new Error('wake insert failed');
    }
  }

  private auditWake(wake: WakeEvent): void {
    const bot = this.deps.store.getBot(wake.botId);
    const host = webhookHostOnly(bot?.wakeUrl ?? null);
    const httpStatus = typeof wake.detail?.status === 'number' ? wake.detail.status : null;
    if (wake.status === 'blocked_hop_limit' || wake.status === 'blocked_cooldown' || wake.status === 'blocked_budget') {
      recordAuditSafe(this.deps.store, {
        eventType: 'circuit_breaker',
        actorKind: 'system',
        actorId: 'circuit',
        botId: wake.botId,
        outcome: 'denied',
        detail: { status: wake.status, hopCount: wake.hopCount },
      });
      this.deps.onCircuitTrip?.(wake);
      return;
    }
    recordAuditSafe(this.deps.store, {
      eventType: 'webhook_delivery',
      actorKind: 'system',
      actorId: 'wake',
      botId: wake.botId,
      outcome: wake.status === 'sent' ? 'ok' : wake.status === 'skipped_paused' ? 'denied' : 'error',
      detail: {
        status: wake.status,
        ...(host ? { host } : {}),
        ...(httpStatus !== null ? { httpStatus } : {}),
      },
    });
  }
}
