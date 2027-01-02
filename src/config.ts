import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import {
  ALERT_CHANNEL_TYPES,
  settingsFromFile,
  type HumanAlertsFile,
} from './alerts.js';
import {
  channelAccessFileSchema,
  parseChannelAccessFile,
  type ChannelAccessFileEntry,
} from './channel-acl.js';
import { DEFAULT_AUDIT_RETENTION, recordAuditSafe, type AuditRetention } from './audit.js';
import { createSecret, createToken, hashToken } from './crypto.js';
import { ServiceError } from './errors.js';
import { writePrivateFile } from './permissions.js';
import { PublicUrlError, resolveConfiguredPublicUrl } from './public-url.js';
import { parseLocalAllowEntry } from './ssrf.js';
import type { Store } from './store.js';
import { DEFAULT_CIRCUIT, TRUST_LEVELS, VENDORS, type CircuitConfig, type Vendor, type WakeMode } from './types.js';
import { budgetFromFile, type UsageBudget } from './usage.js';

const botSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
    name: z.string().min(1).max(80),
    vendor: z.enum(VENDORS),
    token: z.string().min(8).max(512),
    wakeMode: z.enum(['webhook', 'poll', 'email_webhook']),
    wakeUrl: z.string().max(2048).optional(),
    wakeSecret: z.string().max(512).optional(),
    wakeAuthorization: z.string().max(512).optional(),
    email: z.string().max(320).optional(),
    trustLevel: z.enum(TRUST_LEVELS).optional(),
  })
  .strict();

const fileSchema = z
  .object({
    port: z.number().int().min(0).max(65535).optional(),
    host: z.string().min(1).max(255).optional(),
    database: z.string().min(1).max(1024).optional(),
    adminToken: z.string().min(8).max(512).nullable().optional(),
    publicUrl: z.string().max(2048).optional(),
    allowPrivateWebhooks: z.boolean().optional(),
    localWebhookAllowlist: z.array(z.string().min(1).max(2048)).max(32).optional(),
    circuitBreaker: z
      .object({
        maxHops: z.number().int().min(1).max(100).optional(),
        cooldownSeconds: z.number().int().min(0).max(86_400).optional(),
        maxWakesPerHour: z.number().int().min(1).max(100_000).optional(),
        dedupeWindowSeconds: z.number().int().min(1).max(86_400).optional(),
        chainWindowSeconds: z.number().int().min(1).max(86_400).optional(),
      })
      .strict()
      .optional(),
    audit: z
      .object({
        maxRows: z.number().int().min(100).max(1_000_000).optional(),
        maxDays: z.number().int().min(1).max(3650).optional(),
      })
      .strict()
      .optional(),
    humanAlerts: z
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
        channels: z
          .array(
            z
              .object({
                id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
                type: z.enum(ALERT_CHANNEL_TYPES),
                url: z.string().min(1).max(2048),
                secret: z.string().min(1).max(512).optional(),
                authorization: z.string().min(1).max(512).optional(),
                enabled: z.boolean().optional(),
              })
              .strict(),
          )
          .max(16)
          .optional(),
      })
      .strict()
      .optional(),
    channelAccess: channelAccessFileSchema.optional(),
    overnightDigest: z
      .object({
        enabled: z.boolean().optional(),
        hours: z.number().int().min(1).max(168).optional(),
        sendHourUtc: z.number().int().min(0).max(23).optional(),
      })
      .strict()
      .optional(),
    usageBudget: z
      .object({
        globalDailyTokens: z.number().int().min(1).max(1_000_000_000).nullable().optional(),
        globalDailyCostUsd: z.union([z.number(), z.string()]).nullable().optional(),
        bots: z
          .record(
            z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
            z
              .object({
                dailyTokens: z.number().int().min(1).max(1_000_000_000).nullable().optional(),
                dailyCostUsd: z.union([z.number(), z.string()]).nullable().optional(),
              })
              .strict(),
          )
          .optional(),
      })
      .strict()
      .optional(),
    bots: z.array(botSchema),
  })
  .strict();

export type BotFile = z.infer<typeof botSchema>;
export type FileConfig = z.infer<typeof fileSchema>;

export interface LoadedConfig {
  file: FileConfig;
  configPath: string;
  databasePath: string;
  host: string;
  port: number;
  adminToken: string | null;
  publicUrl: string;
  allowPrivateWebhooks: boolean;
  localWebhookAllowlist: string[];
  circuit: CircuitConfig;
  audit: AuditRetention;
  humanAlerts: HumanAlertsFile | undefined;
  channelAccess: ChannelAccessFileEntry[] | undefined;
  usageBudget: UsageBudget | undefined;
  overnightDigest: { enabled?: boolean; hours?: number; sendHourUtc?: number } | undefined;
}

export function defaultConfigPath(): string {
  return resolve(process.cwd(), 'botswitchboard.config.json');
}

export function buildInitialConfig(): FileConfig {
  return {
    port: 3737,
    host: '127.0.0.1',
    database: 'botswitchboard.db',
    adminToken: createToken(),
    publicUrl: 'http://127.0.0.1:3737',
    allowPrivateWebhooks: false,
    circuitBreaker: { ...DEFAULT_CIRCUIT },
    audit: { ...DEFAULT_AUDIT_RETENTION },
    bots: [
      {
        id: 'grok-bot',
        name: 'Grok Bot',
        vendor: 'grok',
        token: createToken(),
        wakeMode: 'webhook',
        wakeSecret: createSecret(),
      },
      {
        id: 'claude-duet',
        name: 'Claude Duet',
        vendor: 'anthropic',
        token: createToken(),
        wakeMode: 'poll',
      },
      {
        id: 'openai-dots',
        name: 'OpenAI dots',
        vendor: 'openai',
        token: createToken(),
        wakeMode: 'poll',
      },
      {
        id: 'meta-muse',
        name: 'Meta Muse',
        vendor: 'meta',
        token: createToken(),
        wakeMode: 'poll',
      },
    ],
  };
}

export function writeConfig(configPath: string, file: FileConfig): void {
  const absolute = resolve(configPath);
  writePrivateFile(absolute, `${JSON.stringify(file, null, 2)}\n`);
}

export function appendBotConfig(configPath: string, bot: BotFile): void {
  const loaded = loadConfig(configPath);
  if (loaded.file.bots.some((item) => item.id === bot.id || item.token === bot.token)) {
    throw new ServiceError('duplicate_bot', 'Bot already exists', 409);
  }
  const parsed = botSchema.safeParse(bot);
  if (!parsed.success) throw new ServiceError('invalid_input', 'Invalid bot', 400);
  writeConfig(configPath, { ...loaded.file, bots: [...loaded.file.bots, parsed.data] });
}

export function loadConfig(configPath: string, overrides?: { host?: string; port?: number }): LoadedConfig {
  const absolute = resolve(configPath);
  if (!existsSync(absolute)) {
    throw new Error(`Config not found at ${absolute}. Run: botswitchboard init`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(absolute, 'utf8')) as unknown;
  } catch {
    throw new Error(`Config at ${absolute} is not valid JSON`);
  }
  const result = fileSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`Config at ${absolute} is invalid`);
  }
  const file = result.data;
  const localWebhookAllowlist = file.localWebhookAllowlist ?? [];
  for (const entry of localWebhookAllowlist) {
    if (!parseLocalAllowEntry(entry)) throw new Error(`Config at ${absolute} is invalid`);
  }
  const ids = new Set<string>();
  const tokens = new Set<string>();
  for (const bot of file.bots) {
    if (ids.has(bot.id)) throw new Error(`Duplicate bot id ${bot.id}`);
    ids.add(bot.id);
    if (tokens.has(bot.token)) throw new Error(`Duplicate token for bot ${bot.id}`);
    tokens.add(bot.token);
  }
  const databasePath = resolveDatabase(absolute, file.database ?? 'botswitchboard.db');
  const host = overrides?.host || process.env.HOST || file.host || '127.0.0.1';
  const port = overrides?.port ?? envPort() ?? file.port ?? 3737;
  const circuit: CircuitConfig = {
    ...DEFAULT_CIRCUIT,
    ...cleanCircuit(file.circuitBreaker),
  };
  const fallbackPublicUrl = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`;
  let publicUrl: string;
  try {
    publicUrl = resolveConfiguredPublicUrl({
      fileUrl: file.publicUrl ?? null,
      fallback: fallbackPublicUrl,
    });
  } catch (error) {
    if (error instanceof PublicUrlError) throw new Error(error.message);
    throw error;
  }
  return {
    file,
    configPath: absolute,
    databasePath,
    host,
    port,
    adminToken: file.adminToken ?? null,
    publicUrl,
    allowPrivateWebhooks: file.allowPrivateWebhooks === true,
    localWebhookAllowlist,
    circuit,
    audit: {
      maxRows: file.audit?.maxRows ?? DEFAULT_AUDIT_RETENTION.maxRows,
      maxDays: file.audit?.maxDays ?? DEFAULT_AUDIT_RETENTION.maxDays,
    },
    humanAlerts: file.humanAlerts,
    channelAccess: file.channelAccess ? parseChannelAccessFile(file.channelAccess) : undefined,
    usageBudget: file.usageBudget ? parseLoadedUsageBudget(file.usageBudget, absolute) : undefined,
    overnightDigest: file.overnightDigest,
  };
}

export function syncChannelAccess(store: Store, entries: ChannelAccessFileEntry[] | undefined): void {
  if (!entries) return;
  const normalized = parseChannelAccessFile(entries);
  for (const entry of normalized) {
    for (const member of entry.members ?? []) {
      if (!store.getBot(member.botId)) {
        throw new Error(`Unknown bot ${member.botId} in channelAccess`);
      }
    }
  }
  store.replaceChannelAcls(
    normalized.map((entry) => ({
      channel: entry.channel,
      mode: entry.mode,
      members: entry.members ?? [],
    })),
  );
}

export function persistChannelAccess(configPath: string, entries: ChannelAccessFileEntry[]): void {
  const loaded = loadConfig(configPath);
  writeConfig(configPath, { ...loaded.file, channelAccess: entries });
}

export function syncHumanAlerts(store: Store, file: HumanAlertsFile | undefined): void {
  if (!file) return;
  store.setAlertSettings(settingsFromFile(file));
  if (!file.channels) return;
  const now = new Date().toISOString();
  const channels = file.channels.map((channel) => ({
    id: channel.id,
    type: channel.type,
    url: channel.url,
    secret: channel.secret?.trim() ? channel.secret.trim() : null,
    authorization: channel.authorization?.trim() ? channel.authorization.trim() : null,
    enabled: channel.enabled !== false,
    createdAt: now,
    updatedAt: now,
  }));
  const ids = new Set<string>();
  for (const channel of channels) {
    if (ids.has(channel.id)) throw new Error(`Duplicate alert channel id ${channel.id}`);
    ids.add(channel.id);
  }
  store.replaceAlertChannels(channels);
}

export function persistHumanAlerts(configPath: string, file: HumanAlertsFile): void {
  const loaded = loadConfig(configPath);
  writeConfig(configPath, { ...loaded.file, humanAlerts: file });
}

export function persistUsageBudget(configPath: string, budget: UsageBudget): void {
  const loaded = loadConfig(configPath);
  writeConfig(configPath, {
    ...loaded.file,
    usageBudget: {
      globalDailyTokens: budget.globalDailyTokens,
      globalDailyCostUsd: budget.globalDailyCostUsd,
      bots: budget.bots,
    },
  });
}

export function syncUsageBudget(store: Store, budget: UsageBudget | undefined): void {
  if (!budget) return;
  store.setUsageBudget(budget);
}

export function persistOvernightDigest(
  configPath: string,
  settings: { enabled: boolean; hours: number; sendHourUtc: number },
): void {
  const loaded = loadConfig(configPath);
  writeConfig(configPath, {
    ...loaded.file,
    overnightDigest: {
      enabled: settings.enabled,
      hours: settings.hours,
      sendHourUtc: settings.sendHourUtc,
    },
  });
}

export function syncOvernightDigest(
  store: Store,
  file: { enabled?: boolean; hours?: number; sendHourUtc?: number } | undefined,
): void {
  if (!file) return;
  store.setDigestSettings({
    ...(file.enabled !== undefined ? { enabled: file.enabled } : {}),
    ...(file.hours !== undefined ? { hours: file.hours } : {}),
    ...(file.sendHourUtc !== undefined ? { sendHourUtc: file.sendHourUtc } : {}),
  });
}

export function persistBotTrust(configPath: string, botId: string, trustLevel: BotFile['trustLevel']): void {
  const loaded = loadConfig(configPath);
  const bots = loaded.file.bots.map((bot) => (bot.id === botId ? { ...bot, trustLevel: trustLevel ?? 'cloud' } : bot));
  writeConfig(configPath, { ...loaded.file, bots });
}

export function syncBots(store: Store, bots: BotFile[]): void {
  const hashes = new Set<string>();
  for (const bot of bots) {
    const tokenHash = hashToken(bot.token);
    if (hashes.has(tokenHash)) throw new Error(`Duplicate token for bot ${bot.id}`);
    hashes.add(tokenHash);
    const existing = store.getBot(bot.id);
    store.upsertBot({
      id: bot.id,
      name: bot.name,
      vendor: bot.vendor as Vendor,
      tokenHash,
      wakeMode: bot.wakeMode as WakeMode,
      wakeUrl: emptyToNull(bot.wakeUrl),
      wakeSecret: emptyToNull(bot.wakeSecret),
      wakeAuthorization: emptyToNull(bot.wakeAuthorization),
      email: emptyToNull(bot.email),
      enabled: true,
      ...(bot.trustLevel ? { trustLevel: bot.trustLevel } : existing ? {} : { trustLevel: 'cloud' as const }),
    });
    if (!existing) {
      recordAuditSafe(store, {
        eventType: 'bot_add',
        actorKind: 'admin',
        actorId: 'admin',
        botId: bot.id,
        outcome: 'ok',
        detail: { vendor: bot.vendor, wakeMode: bot.wakeMode },
      });
    } else if (existing.tokenHash !== tokenHash) {
      recordAuditSafe(store, {
        eventType: 'token_rotation',
        actorKind: 'admin',
        actorId: 'admin',
        botId: bot.id,
        outcome: 'ok',
        detail: { rotated: true },
      });
    }
  }
}

function resolveDatabase(configPath: string, database: string): string {
  if (database === ':memory:') return database;
  return isAbsolute(database) ? database : join(dirname(configPath), database);
}

function envPort(): number | undefined {
  if (!process.env.PORT) return undefined;
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be an integer from 0 to 65535');
  }
  return port;
}

function cleanCircuit(value: FileConfig['circuitBreaker']): Partial<CircuitConfig> {
  if (!value) return {};
  const out: Partial<CircuitConfig> = {};
  if (value.maxHops !== undefined) out.maxHops = value.maxHops;
  if (value.cooldownSeconds !== undefined) out.cooldownSeconds = value.cooldownSeconds;
  if (value.maxWakesPerHour !== undefined) out.maxWakesPerHour = value.maxWakesPerHour;
  if (value.dedupeWindowSeconds !== undefined) out.dedupeWindowSeconds = value.dedupeWindowSeconds;
  if (value.chainWindowSeconds !== undefined) out.chainWindowSeconds = value.chainWindowSeconds;
  return out;
}

function emptyToNull(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parseLoadedUsageBudget(raw: unknown, configPath: string): UsageBudget {
  try {
    return budgetFromFile(raw);
  } catch {
    throw new Error(`Config at ${configPath} is invalid`);
  }
}
