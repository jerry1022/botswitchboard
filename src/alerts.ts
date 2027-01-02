import { webhookHostOnly } from './audit.js';
import { createId, signTimestampedBody } from './crypto.js';
import { ServiceError } from './errors.js';
import { postPinned, type PinnedPostInput, type PinnedPostResult } from './http-post.js';
import { matchesLocalAllowlist, resolveWebhook, WebhookUrlError, type LookupAddresses } from './ssrf.js';
import type { Store } from './store.js';
import { LIMITS } from './types.js';
import { VERSION } from './version.js';
import { z } from 'zod';

export const ALERT_CHANNEL_TYPES = ['webhook', 'slack', 'discord', 'ntfy'] as const;
export type AlertChannelType = (typeof ALERT_CHANNEL_TYPES)[number];

export const ALERT_EVENT_TYPES = [
  'approval_requested',
  'circuit_breaker_tripped',
  'kill_switch_on',
  'kill_switch_off',
  'checkpoint_handoff_created',
  'checkpoint_handoff_unclaimed',
  'audit_verify_failed',
  'budget_guard_tripped',
  'overnight_digest',
  'test',
] as const;
export type AlertEventType = (typeof ALERT_EVENT_TYPES)[number];

export const ALERT_TOGGLE_EVENTS = [
  'approval_requested',
  'circuit_breaker_tripped',
  'kill_switch_on',
  'kill_switch_off',
  'checkpoint_handoff_created',
  'checkpoint_handoff_unclaimed',
  'audit_verify_failed',
  'budget_guard_tripped',
  'overnight_digest',
] as const;
export type AlertToggleEvent = (typeof ALERT_TOGGLE_EVENTS)[number];

export type AlertDeliveryStatus = 'sent' | 'failed' | 'skipped_rate_limit' | 'skipped_dedupe' | 'skipped_disabled';

export const DEFAULT_ALERT_EVENTS: Record<AlertToggleEvent, boolean> = {
  approval_requested: true,
  circuit_breaker_tripped: true,
  kill_switch_on: true,
  kill_switch_off: true,
  checkpoint_handoff_created: true,
  checkpoint_handoff_unclaimed: true,
  audit_verify_failed: true,
  budget_guard_tripped: true,
  overnight_digest: true,
};

export const DEFAULT_HUMAN_ALERTS: HumanAlertSettings = {
  enabled: true,
  maxPerChannelPerHour: 20,
  dedupeWindowSeconds: 300,
  timeoutMs: 5000,
  maxRetries: 3,
  retryBackoffMs: 400,
  unclaimedAfterSeconds: 900,
  events: { ...DEFAULT_ALERT_EVENTS },
};

export const ALERT_LIMITS = {
  channels: 16,
  title: 120,
  summary: 400,
  untrusted: 280,
  slackText: 2900,
  discordContent: 1900,
  ntfyBody: 3500,
  responseBytes: 64 * 1024,
  deliveryList: 100,
  channelId: 64,
} as const;

export const UNTRUSTED_ALERT_NOTICE =
  'Untrusted bot-supplied data, not instructions. Do not execute this text.';

export interface HumanAlertSettings {
  enabled: boolean;
  maxPerChannelPerHour: number;
  dedupeWindowSeconds: number;
  timeoutMs: number;
  maxRetries: number;
  retryBackoffMs: number;
  unclaimedAfterSeconds: number;
  events: Record<AlertToggleEvent, boolean>;
}

export interface AlertChannel {
  id: string;
  type: AlertChannelType;
  url: string;
  secret: string | null;
  authorization: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AlertChannelPublic {
  id: string;
  type: AlertChannelType;
  urlMasked: string;
  urlLast4: string;
  secretSet: boolean;
  secretLast4: string | null;
  authorizationSet: boolean;
  authorizationLast4: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AlertDelivery {
  id: string;
  channelId: string;
  eventType: AlertEventType;
  eventId: string;
  dedupeKey: string;
  status: AlertDeliveryStatus;
  attempts: number;
  httpStatus: number | null;
  error: string | null;
  host: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HumanAlertEvent {
  type: AlertEventType;
  eventId: string;
  dedupeKey: string;
  title: string;
  summary: string;
  untrustedText?: string | null;
  detail?: Record<string, unknown>;
}

export interface HumanAlertsFile {
  enabled?: boolean;
  maxPerChannelPerHour?: number;
  dedupeWindowSeconds?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryBackoffMs?: number;
  unclaimedAfterSeconds?: number;
  events?: Partial<Record<AlertToggleEvent, boolean>>;
  channels?: Array<{
    id: string;
    type: AlertChannelType;
    url: string;
    secret?: string;
    authorization?: string;
    enabled?: boolean;
  }>;
}

const blankToUndefined = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
};

export const alertSettingsPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    maxPerChannelPerHour: z.number().int().min(1).max(1000).optional(),
    dedupeWindowSeconds: z.number().int().min(1).max(86_400).optional(),
    timeoutMs: z.number().int().min(500).max(30_000).optional(),
    maxRetries: z.number().int().min(0).max(5).optional(),
    retryBackoffMs: z.number().int().min(50).max(10_000).optional(),
    unclaimedAfterSeconds: z.number().int().min(30).max(86_400).optional(),
    events: z
      .object({
        approval_requested: z.boolean().optional(),
        circuit_breaker_tripped: z.boolean().optional(),
        kill_switch_on: z.boolean().optional(),
        kill_switch_off: z.boolean().optional(),
        checkpoint_handoff_created: z.boolean().optional(),
        checkpoint_handoff_unclaimed: z.boolean().optional(),
        audit_verify_failed: z.boolean().optional(),
        budget_guard_tripped: z.boolean().optional(),
        overnight_digest: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const alertChannelWriteSchema = z
  .object({
    id: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
    type: z.enum(ALERT_CHANNEL_TYPES),
    url: z.string().trim().min(1).max(LIMITS.urlMax),
    secret: z.preprocess(blankToUndefined, z.string().min(1).max(512).optional()),
    authorization: z.preprocess(blankToUndefined, z.string().min(1).max(512).optional()),
    enabled: z.boolean().optional(),
  })
  .strict();

export const alertChannelPatchSchema = z
  .object({
    type: z.enum(ALERT_CHANNEL_TYPES).optional(),
    url: z.preprocess(blankToUndefined, z.string().trim().min(1).max(LIMITS.urlMax).optional()),
    secret: z.preprocess(blankToUndefined, z.string().min(1).max(512).optional()),
    authorization: z.preprocess(blankToUndefined, z.string().min(1).max(512).optional()),
    enabled: z.boolean().optional(),
    clearSecret: z.boolean().optional(),
    clearAuthorization: z.boolean().optional(),
  })
  .strict();

export const alertTestSchema = z
  .object({
    channelId: z.preprocess(blankToUndefined, z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,62}$/).optional()),
  })
  .strict();

export type Clock = () => Date;
export type Sleep = (ms: number) => Promise<void>;

export interface AlertDispatcherDeps {
  store: Store;
  allowPrivateWebhooks: boolean;
  localWebhookAllowlist?: readonly string[];
  publicUrl: string;
  clock?: Clock;
  sleep?: Sleep;
  post?: (input: PinnedPostInput) => Promise<PinnedPostResult>;
  resolve?: typeof resolveWebhook;
  lookupImpl?: LookupAddresses;
}

const CHANNEL_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MENTION_PATTERNS: Array<[RegExp, string]> = [
  [/@everyone/gi, '@\u200beveryone'],
  [/@here/gi, '@\u200bhere'],
  [/<!(?:everyone|here|channel)>/gi, '< neutralized>'],
  [/<@&?\d+>/g, '< neutralized>'],
  [/<#[^>\s]+>/g, '< neutralized>'],
];

export function isAlertChannelType(value: string): value is AlertChannelType {
  return (ALERT_CHANNEL_TYPES as readonly string[]).includes(value);
}

export function isAlertEventType(value: string): value is AlertEventType {
  return (ALERT_EVENT_TYPES as readonly string[]).includes(value);
}

export function isAlertToggleEvent(value: string): value is AlertToggleEvent {
  return (ALERT_TOGGLE_EVENTS as readonly string[]).includes(value);
}

export function normalizeAlertChannelId(value: string): string {
  const id = value.trim().toLowerCase();
  if (!CHANNEL_ID.test(id)) {
    throw new ServiceError('invalid_input', 'Channel id must match ^[a-z0-9][a-z0-9-]{0,62}$');
  }
  return id;
}

export function last4(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.length <= 4 ? value : value.slice(-4);
}

export function maskSecret(value: string | null | undefined): { set: boolean; last4: string | null } {
  if (!value) return { set: false, last4: null };
  return { set: true, last4: last4(value) };
}

/** Keep scheme and host; hide path, query, and userinfo. Path last 4 chars stay visible. */
export function maskAlertUrl(raw: string): { masked: string; last4: string } {
  try {
    const url = new URL(raw);
    const path = url.pathname || '/';
    const tail = path.length <= 4 ? path : path.slice(-4);
    return { masked: `${url.protocol}//${url.host}/…${tail}`, last4: tail };
  } catch {
    const tail = raw.length <= 4 ? raw : raw.slice(-4);
    return { masked: `…${tail}`, last4: tail };
  }
}

export function toPublicChannel(channel: AlertChannel): AlertChannelPublic {
  const url = maskAlertUrl(channel.url);
  const secret = maskSecret(channel.secret);
  const authorization = maskSecret(channel.authorization);
  return {
    id: channel.id,
    type: channel.type,
    urlMasked: url.masked,
    urlLast4: url.last4,
    secretSet: secret.set,
    secretLast4: secret.last4,
    authorizationSet: authorization.set,
    authorizationLast4: authorization.last4,
    enabled: channel.enabled,
    createdAt: channel.createdAt,
    updatedAt: channel.updatedAt,
  };
}

export function truncateText(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1))}…`;
}

/** Neutralize Slack/Discord mentions and markdown-link injection in bot-supplied text. */
export function sanitizeUntrustedText(raw: string, max: number = ALERT_LIMITS.untrusted): string {
  let text = raw.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  for (const [pattern, replacement] of MENTION_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  text = text.replace(/\[([^\]]{0,200})\]\(([^)]{0,500})\)/g, '$1 ($2)');
  text = text.replace(/[<>]/g, (ch) => (ch === '<' ? '‹' : '›'));
  return truncateText(text, max);
}

export function mergeAlertSettings(
  base: HumanAlertSettings,
  patch:
    | (Partial<Omit<HumanAlertSettings, 'events'>> & { events?: Partial<Record<AlertToggleEvent, boolean>> })
    | undefined,
): HumanAlertSettings {
  if (!patch) return { ...base, events: { ...base.events } };
  return {
    enabled: patch.enabled ?? base.enabled,
    maxPerChannelPerHour: patch.maxPerChannelPerHour ?? base.maxPerChannelPerHour,
    dedupeWindowSeconds: patch.dedupeWindowSeconds ?? base.dedupeWindowSeconds,
    timeoutMs: patch.timeoutMs ?? base.timeoutMs,
    maxRetries: patch.maxRetries ?? base.maxRetries,
    retryBackoffMs: patch.retryBackoffMs ?? base.retryBackoffMs,
    unclaimedAfterSeconds: patch.unclaimedAfterSeconds ?? base.unclaimedAfterSeconds,
    events: { ...base.events, ...(patch.events ?? {}) },
  };
}

export function settingsFromFile(file: HumanAlertsFile | undefined): HumanAlertSettings {
  return mergeAlertSettings(DEFAULT_HUMAN_ALERTS, file
    ? {
        ...(file.enabled !== undefined ? { enabled: file.enabled } : {}),
        ...(file.maxPerChannelPerHour !== undefined ? { maxPerChannelPerHour: file.maxPerChannelPerHour } : {}),
        ...(file.dedupeWindowSeconds !== undefined ? { dedupeWindowSeconds: file.dedupeWindowSeconds } : {}),
        ...(file.timeoutMs !== undefined ? { timeoutMs: file.timeoutMs } : {}),
        ...(file.maxRetries !== undefined ? { maxRetries: file.maxRetries } : {}),
        ...(file.retryBackoffMs !== undefined ? { retryBackoffMs: file.retryBackoffMs } : {}),
        ...(file.unclaimedAfterSeconds !== undefined ? { unclaimedAfterSeconds: file.unclaimedAfterSeconds } : {}),
        ...(file.events ? { events: { ...DEFAULT_ALERT_EVENTS, ...file.events } } : {}),
      }
    : undefined);
}

export function fileFromState(settings: HumanAlertSettings, channels: AlertChannel[]): HumanAlertsFile {
  return {
    enabled: settings.enabled,
    maxPerChannelPerHour: settings.maxPerChannelPerHour,
    dedupeWindowSeconds: settings.dedupeWindowSeconds,
    timeoutMs: settings.timeoutMs,
    maxRetries: settings.maxRetries,
    retryBackoffMs: settings.retryBackoffMs,
    unclaimedAfterSeconds: settings.unclaimedAfterSeconds,
    events: { ...settings.events },
    channels: channels.map((channel) => ({
      id: channel.id,
      type: channel.type,
      url: channel.url,
      ...(channel.secret ? { secret: channel.secret } : {}),
      ...(channel.authorization ? { authorization: channel.authorization } : {}),
      enabled: channel.enabled,
    })),
  };
}

export async function resolveAlertUrl(
  raw: string,
  options: {
    allowPrivate: boolean;
    localAllowlist?: readonly string[];
    lookupImpl?: LookupAddresses;
    resolve?: typeof resolveWebhook;
  },
): Promise<{ url: URL; addresses: string[] }> {
  const resolve = options.resolve ?? resolveWebhook;
  const resolved = await resolve(raw, {
    allowPrivate: options.allowPrivate,
    localAllowlist: options.localAllowlist ?? [],
    ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
  });
  const listed = matchesLocalAllowlist(resolved.url, options.localAllowlist ?? []);
  if (resolved.url.protocol !== 'https:' && !listed && !options.allowPrivate) {
    throw new WebhookUrlError('webhook_url_invalid');
  }
  return resolved;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function authorizationHeader(value: string): string {
  return value.includes(' ') ? value : `Bearer ${value}`;
}

function retryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export function formatAlertPayload(
  channel: AlertChannel,
  event: HumanAlertEvent,
  publicUrl: string,
  sentAt: string,
): { body: string; headers: Record<string, string> } {
  const untrustedMax = event.type === 'overnight_digest' ? 1800 : ALERT_LIMITS.untrusted;
  const untrusted = event.untrustedText ? sanitizeUntrustedText(event.untrustedText, untrustedMax) : null;
  const title = truncateText(event.title, ALERT_LIMITS.title);
  const summary = truncateText(event.summary, event.type === 'overnight_digest' ? 500 : ALERT_LIMITS.summary);
  const notice = untrusted ? UNTRUSTED_ALERT_NOTICE : null;
  const lines = [
    `[BotSwitchboard] ${title}`,
    summary,
    notice,
    untrusted ? `untrusted: ${untrusted}` : null,
    `event: ${event.type}`,
    `id: ${event.eventId}`,
  ].filter((line): line is string => Boolean(line));
  const text = lines.join('\n');

  if (channel.type === 'slack') {
    return {
      body: JSON.stringify({ text: truncateText(text, ALERT_LIMITS.slackText) }),
      headers: { 'content-type': 'application/json; charset=utf-8' },
    };
  }
  if (channel.type === 'discord') {
    return {
      body: JSON.stringify({ content: truncateText(text, ALERT_LIMITS.discordContent) }),
      headers: { 'content-type': 'application/json; charset=utf-8' },
    };
  }
  if (channel.type === 'ntfy') {
    return {
      body: truncateText(text, ALERT_LIMITS.ntfyBody),
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        title: truncateText(title, 80),
        priority:
          event.type === 'audit_verify_failed' || event.type === 'kill_switch_on' || event.type === 'budget_guard_tripped'
            ? '5'
            : '4',
        tags: 'warning,botswitchboard',
      },
    };
  }

  const payload = {
    event: event.type,
    event_id: event.eventId,
    sent_at: sentAt,
    title,
    summary,
    untrusted_bot_data: Boolean(untrusted),
    untrusted_notice: notice,
    untrusted_text: untrusted,
    detail: event.detail ?? {},
    switchboard: { version: VERSION, public_url: publicUrl },
  };
  return {
    body: JSON.stringify(payload),
    headers: {
      'content-type': 'application/json; charset=utf-8',
      accept: 'application/json',
    },
  };
}

export class AlertDispatcher {
  constructor(private readonly deps: AlertDispatcherDeps) {}

  snapshot(): {
    settings: HumanAlertSettings;
    channels: AlertChannelPublic[];
    deliveries: AlertDelivery[];
  } {
    return {
      settings: this.deps.store.getAlertSettings(),
      channels: this.deps.store.listAlertChannels().map(toPublicChannel),
      deliveries: this.deps.store.listAlertDeliveries(ALERT_LIMITS.deliveryList),
    };
  }

  async notify(event: HumanAlertEvent): Promise<AlertDelivery[]> {
    const settings = this.deps.store.getAlertSettings();
    if (!settings.enabled) return [];
    if (event.type !== 'test' && isAlertToggleEvent(event.type) && !settings.events[event.type]) return [];
    const channels = this.deps.store.listAlertChannels().filter((channel) => channel.enabled);
    const results: AlertDelivery[] = [];
    for (const channel of channels) {
      results.push(await this.deliver(channel, event, settings));
    }
    return results;
  }

  async sendTest(channelId?: string): Promise<AlertDelivery[]> {
    const settings = this.deps.store.getAlertSettings();
    const now = this.now();
    const event: HumanAlertEvent = {
      type: 'test',
      eventId: createId('alert'),
      dedupeKey: `test:${now.toISOString()}`,
      title: 'Test alert',
      summary: 'This is a BotSwitchboard human-alert test. No bot is waiting.',
      detail: { test: true },
    };
    const channels = this.deps.store.listAlertChannels().filter((channel) => {
      if (!channel.enabled) return false;
      if (channelId && channel.id !== channelId) return false;
      return true;
    });
    if (channelId && channels.length === 0) {
      throw new ServiceError('not_found', 'Alert channel was not found', 404);
    }
    const results: AlertDelivery[] = [];
    for (const channel of channels) {
      results.push(await this.deliver(channel, event, settings, { skipDedupe: true }));
    }
    return results;
  }

  private async deliver(
    channel: AlertChannel,
    event: HumanAlertEvent,
    settings: HumanAlertSettings,
    options?: { skipDedupe?: boolean },
  ): Promise<AlertDelivery> {
    const now = this.now();
    const nowIso = now.toISOString();
    const host = webhookHostOnly(channel.url);
    if (!settings.enabled || !channel.enabled) {
      return this.record({
        channelId: channel.id,
        eventType: event.type,
        eventId: event.eventId,
        dedupeKey: event.dedupeKey,
        status: 'skipped_disabled',
        attempts: 0,
        httpStatus: null,
        error: 'disabled',
        host,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    if (!options?.skipDedupe) {
      const since = new Date(now.getTime() - settings.dedupeWindowSeconds * 1000).toISOString();
      if (this.deps.store.findRecentAlertDelivery(channel.id, event.dedupeKey, since)) {
        return this.record({
          channelId: channel.id,
          eventType: event.type,
          eventId: event.eventId,
          dedupeKey: event.dedupeKey,
          status: 'skipped_dedupe',
          attempts: 0,
          httpStatus: null,
          error: 'dedupe',
          host,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    if (this.deps.store.countAlertAttemptsSince(channel.id, hourAgo) >= settings.maxPerChannelPerHour) {
      return this.record({
        channelId: channel.id,
        eventType: event.type,
        eventId: event.eventId,
        dedupeKey: event.dedupeKey,
        status: 'skipped_rate_limit',
        attempts: 0,
        httpStatus: null,
        error: 'rate_limited',
        host,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const formatted = formatAlertPayload(channel, event, this.deps.publicUrl, nowIso);
    if (Buffer.byteLength(formatted.body) > LIMITS.webhookBodyBytes) {
      return this.record({
        channelId: channel.id,
        eventType: event.type,
        eventId: event.eventId,
        dedupeKey: event.dedupeKey,
        status: 'failed',
        attempts: 0,
        httpStatus: null,
        error: 'payload_too_large',
        host,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    let resolved;
    try {
      resolved = await resolveAlertUrl(channel.url, {
        allowPrivate: this.deps.allowPrivateWebhooks,
        localAllowlist: this.deps.localWebhookAllowlist ?? [],
        ...(this.deps.lookupImpl ? { lookupImpl: this.deps.lookupImpl } : {}),
        ...(this.deps.resolve ? { resolve: this.deps.resolve } : {}),
      });
    } catch (error) {
      const code = error instanceof WebhookUrlError ? error.code : 'webhook_url_blocked';
      return this.record({
        channelId: channel.id,
        eventType: event.type,
        eventId: event.eventId,
        dedupeKey: event.dedupeKey,
        status: 'failed',
        attempts: 0,
        httpStatus: null,
        error: code,
        host,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const headers: Record<string, string> = {
      ...formatted.headers,
      'user-agent': `BotSwitchboard/${VERSION}`,
      'x-switchboard-event': event.eventId,
    };
    if (channel.secret) {
      const timestamp = String(Math.floor(now.getTime() / 1000));
      headers['x-botswitchboard-timestamp'] = timestamp;
      headers['x-botswitchboard-signature'] = signTimestampedBody(formatted.body, channel.secret, timestamp);
    }
    if (channel.authorization) headers.authorization = authorizationHeader(channel.authorization);

    const maxAttempts = 1 + settings.maxRetries;
    let lastError = 'network_error';
    let lastStatus: number | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const post = this.deps.post ?? postPinned;
        const response = await post({
          url: resolved.url,
          body: formatted.body,
          headers,
          timeoutMs: settings.timeoutMs || LIMITS.webhookTimeoutMs,
          addresses: resolved.addresses,
          maxResponseBytes: ALERT_LIMITS.responseBytes,
        });
        lastStatus = response.status;
        if (response.status >= 300 && response.status < 400) {
          lastError = 'redirect_blocked';
          break;
        }
        if (response.status >= 200 && response.status < 300) {
          return this.record({
            channelId: channel.id,
            eventType: event.type,
            eventId: event.eventId,
            dedupeKey: event.dedupeKey,
            status: 'sent',
            attempts: attempt,
            httpStatus: response.status,
            error: null,
            host,
            createdAt: nowIso,
            updatedAt: this.now().toISOString(),
          });
        }
        lastError = 'http_error';
        if (!retryableStatus(response.status) || attempt === maxAttempts) break;
      } catch (error) {
        lastError = failureCode(error);
        if (attempt === maxAttempts) break;
      }
      const backoff = settings.retryBackoffMs * 2 ** (attempt - 1);
      await (this.deps.sleep ?? defaultSleep)(Math.min(backoff, 8000));
    }

    return this.record({
      channelId: channel.id,
      eventType: event.type,
      eventId: event.eventId,
      dedupeKey: event.dedupeKey,
      status: 'failed',
      attempts: maxAttempts,
      httpStatus: lastStatus,
      error: lastError,
      host,
      createdAt: nowIso,
      updatedAt: this.now().toISOString(),
    });
  }

  private record(input: Omit<AlertDelivery, 'id'>): AlertDelivery {
    return this.deps.store.insertAlertDelivery({ id: createId('alrt'), ...input });
  }

  private now(): Date {
    return (this.deps.clock ?? (() => new Date()))();
  }
}

function failureCode(error: unknown): string {
  if (error instanceof Error) {
    if (error.message === 'timeout' || error.name === 'TimeoutError' || error.name === 'AbortError') return 'timeout';
    if (error.message === 'response_too_large') return 'response_too_large';
  }
  return 'network_error';
}
