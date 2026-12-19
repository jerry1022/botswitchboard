import { bearerFromRequest } from './auth.js';
import { safeEqual, verifySignature, verifyTimestampedSignature } from './crypto.js';
import { ServiceError } from './errors.js';
import type { Store } from './store.js';
import type { Bot } from './types.js';

export const SIGNATURE_HEADER = 'x-botswitchboard-signature';
export const TIMESTAMP_HEADER = 'x-botswitchboard-timestamp';
export const REPLAY_WINDOW_SECONDS = 300;
export const CLOCK_SKEW_SECONDS = 60;

export interface InboundAuth {
  bot: Bot;
  method: 'bearer' | 'hmac';
}

function headerValue(value: string | string[] | undefined): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim()) return value[0].trim();
  return null;
}

export function parseUnixTimestamp(raw: string | null): number | null {
  if (!raw) return null;
  if (!/^\d{1,12}$/.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) return null;
  return value;
}

export function timestampIsFresh(timestamp: number, nowMs: number): boolean {
  const nowSec = Math.floor(nowMs / 1000);
  if (timestamp > nowSec + CLOCK_SKEW_SECONDS) return false;
  if (nowSec - timestamp > REPLAY_WINDOW_SECONDS) return false;
  return true;
}

export function authenticateInboundWebhook(input: {
  store: Store;
  botId: string;
  authorization: string | undefined;
  originalUrl: string;
  signature: string | string[] | undefined;
  timestamp: string | string[] | undefined;
  rawBody: string;
  nowMs?: number;
}): InboundAuth {
  const bot = input.store.getBot(input.botId);
  if (!bot || !bot.enabled) {
    throw new ServiceError('unauthorized', 'Unauthorized', 401);
  }

  const bearer = bearerFromRequest(input.authorization, input.originalUrl);
  if (bearer) {
    const authenticated = input.store.authenticate(bearer);
    if (!authenticated || !safeEqual(authenticated.id, bot.id)) {
      throw new ServiceError('unauthorized', 'Unauthorized', 401);
    }
    return { bot: authenticated, method: 'bearer' };
  }

  const signature = headerValue(input.signature);
  if (!signature) {
    throw new ServiceError('unauthorized', 'Unauthorized', 401);
  }
  if (!bot.wakeSecret) {
    throw new ServiceError('unauthorized', 'Unauthorized', 401);
  }

  const timestampRaw = headerValue(input.timestamp);
  if (timestampRaw) {
    const timestamp = parseUnixTimestamp(timestampRaw);
    if (timestamp === null || !timestampIsFresh(timestamp, input.nowMs ?? Date.now())) {
      throw new ServiceError('stale_timestamp', 'Timestamp is outside the replay window', 401);
    }
    if (!verifyTimestampedSignature(input.rawBody, bot.wakeSecret, timestampRaw, signature)) {
      throw new ServiceError('unauthorized', 'Unauthorized', 401);
    }
    return { bot, method: 'hmac' };
  }

  if (!verifySignature(input.rawBody, bot.wakeSecret, signature)) {
    throw new ServiceError('unauthorized', 'Unauthorized', 401);
  }
  return { bot, method: 'hmac' };
}
