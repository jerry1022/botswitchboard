import type { WakeEvent, WakeStatus } from './types.js';

/**
 * Pure wake policy shared by the server dispatcher and the browser demo.
 * Type-only imports are erased at compile time, so the emitted module has no
 * Node APIs and can run in the browser unchanged.
 */

export interface CircuitDecisionInput {
  hopCount: number;
  nowMs: number;
  maxHops: number;
  cooldownSeconds: number;
  maxWakesPerHour: number;
  duplicate: WakeEvent | null;
  lastSentAtMs: number | null;
  sentLastHourBot: number;
  sentLastHourGlobal: number;
}

export type CircuitDecision =
  | { type: 'duplicate'; event: WakeEvent }
  | { type: 'block'; status: Exclude<WakeStatus, 'sent' | 'failed' | 'skipped_paused'>; detail: Record<string, unknown> }
  | { type: 'allow' };

/**
 * Wake policy, in order: dedupe, hop cap, per-bot cooldown, then hourly budget
 * (the same cap applies per bot and globally).
 */
export function decideWake(input: CircuitDecisionInput): CircuitDecision {
  if (input.duplicate) return { type: 'duplicate', event: input.duplicate };
  if (input.hopCount > input.maxHops) {
    return {
      type: 'block',
      status: 'blocked_hop_limit',
      detail: { maxHops: input.maxHops, hopCount: input.hopCount },
    };
  }
  if (input.lastSentAtMs !== null) {
    const elapsed = input.nowMs - input.lastSentAtMs;
    const cooldownMs = input.cooldownSeconds * 1000;
    if (elapsed < cooldownMs) {
      return {
        type: 'block',
        status: 'blocked_cooldown',
        detail: { retryAt: new Date(input.lastSentAtMs + cooldownMs).toISOString() },
      };
    }
  }
  const botOver = input.sentLastHourBot >= input.maxWakesPerHour;
  const globalOver = input.sentLastHourGlobal >= input.maxWakesPerHour;
  if (botOver || globalOver) {
    const scope = botOver && globalOver ? 'both' : botOver ? 'bot' : 'global';
    return {
      type: 'block',
      status: 'blocked_budget',
      detail: {
        scope,
        maxWakesPerHour: input.maxWakesPerHour,
        sentLastHourBot: input.sentLastHourBot,
        sentLastHourGlobal: input.sentLastHourGlobal,
      },
    };
  }
  return { type: 'allow' };
}
