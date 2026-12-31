import { z } from 'zod';
import type { BotFile } from './config.js';
import { createSecret, createToken, hashToken } from './crypto.js';
import { recordAuditSafe } from './audit.js';
import { ServiceError } from './errors.js';
import { connectPresets, type ConnectPreset } from './presets.js';
import { resolveWebhook, WebhookUrlError, type LookupAddresses } from './ssrf.js';
import type { Store } from './store.js';
import { LIMITS, TRUST_LEVELS, VENDORS, type TrustLevel, type WakeMode } from './types.js';

const blankToUndefined = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
};

export const registerBotSchema = z
  .object({
    id: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
    name: z.string().trim().min(1).max(LIMITS.name),
    vendor: z.enum(VENDORS).default('custom'),
    wakeMode: z.enum(['webhook', 'poll', 'email_webhook']).default('poll'),
    wakeUrl: z.preprocess(blankToUndefined, z.string().max(LIMITS.urlMax).optional()),
    wakeSecret: z.preprocess(blankToUndefined, z.string().min(1).max(512).optional()),
    wakeAuthorization: z.preprocess(blankToUndefined, z.string().min(1).max(512).optional()),
    email: z.preprocess(blankToUndefined, z.string().min(1).max(320).optional()),
    trustLevel: z.enum(TRUST_LEVELS).default('cloud'),
  })
  .strict();

export interface RegisteredBot {
  id: string;
  name: string;
  vendor: (typeof VENDORS)[number];
  wakeMode: WakeMode;
  trustLevel: TrustLevel;
  token: string;
  wakeSecret: string | null;
  presets: ConnectPreset[];
  file: BotFile;
}

export interface RegisterDeps {
  store: Store;
  allowPrivateWebhooks: boolean;
  localWebhookAllowlist: readonly string[];
  publicUrl: string;
  resolve?: typeof resolveWebhook;
  runLocked: <T>(fn: () => T) => Promise<T>;
  persist?: (file: BotFile) => void;
  lookupImpl?: LookupAddresses;
}

function constraintError(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  const code = String((error as { code?: unknown }).code);
  return code.includes('SQLITE_CONSTRAINT');
}

export async function createRegisteredBot(deps: RegisterDeps, raw: unknown): Promise<RegisteredBot> {
  const parsed = registerBotSchema.safeParse(raw);
  if (!parsed.success) throw new ServiceError('invalid_input', 'Invalid bot', 400);
  const input = parsed.data;
  if (input.wakeUrl) {
    try {
      const resolve = deps.resolve ?? resolveWebhook;
      await resolve(input.wakeUrl, {
        allowPrivate: deps.allowPrivateWebhooks,
        localAllowlist: deps.localWebhookAllowlist,
        ...(deps.lookupImpl ? { lookupImpl: deps.lookupImpl } : {}),
      });
    } catch (error) {
      const code = error instanceof WebhookUrlError ? error.code : 'webhook_url_blocked';
      throw new ServiceError(code, 'Wake URL was rejected', 400);
    }
  }

  const token = createToken();
  const wakeSecret = input.wakeSecret ?? (input.wakeMode === 'poll' ? null : createSecret());
  const file: BotFile = {
    id: input.id,
    name: input.name,
    vendor: input.vendor,
    token,
    wakeMode: input.wakeMode,
    trustLevel: input.trustLevel,
    ...(input.wakeUrl ? { wakeUrl: input.wakeUrl } : {}),
    ...(wakeSecret ? { wakeSecret } : {}),
    ...(input.wakeAuthorization ? { wakeAuthorization: input.wakeAuthorization } : {}),
    ...(input.email ? { email: input.email } : {}),
  };

  await deps.runLocked(() => {
    if (deps.store.getBot(file.id)) throw new ServiceError('duplicate_bot', 'Bot already exists', 409);
    try {
      deps.store.upsertBot({
        id: file.id,
        name: file.name,
        vendor: file.vendor,
        tokenHash: hashToken(file.token),
        wakeMode: file.wakeMode,
        wakeUrl: file.wakeUrl ?? null,
        wakeSecret: file.wakeSecret ?? null,
        wakeAuthorization: file.wakeAuthorization ?? null,
        email: file.email ?? null,
        enabled: true,
        trustLevel: file.trustLevel ?? 'cloud',
      });
    } catch (error) {
      if (constraintError(error)) throw new ServiceError('duplicate_bot', 'Bot already exists', 409);
      throw error;
    }
    if (!deps.persist) return;
    try {
      deps.persist(file);
    } catch (error) {
      deps.store.deleteBot(file.id);
      recordAuditSafe(deps.store, {
        eventType: 'bot_remove',
        actorKind: 'system',
        actorId: 'register',
        botId: file.id,
        outcome: 'error',
        detail: { reason: 'persist_failed' },
      });
      throw error;
    }
  });

  return {
    id: file.id,
    name: file.name,
    vendor: file.vendor,
    wakeMode: file.wakeMode,
    trustLevel: file.trustLevel ?? 'cloud',
    token,
    wakeSecret,
    presets: connectPresets({
      publicUrl: deps.publicUrl,
      botId: file.id,
      token,
      wakeSecret,
    }),
    file,
  };
}
