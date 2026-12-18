import { describe, expect, it } from 'vitest';
import { decideWake } from '../src/circuit.js';
import type { WakeEvent } from '../src/types.js';

const base = {
  hopCount: 1,
  nowMs: Date.parse('2026-12-18T00:00:30.000Z'),
  maxHops: 4,
  cooldownSeconds: 30,
  maxWakesPerHour: 60,
  duplicate: null,
  lastSentAtMs: null as number | null,
  sentLastHourBot: 0,
  sentLastHourGlobal: 0,
};

const prior: WakeEvent = {
  id: 'wake_prior',
  botId: 'claude-duet',
  eventId: 'mention:msg_1',
  reason: 'mention',
  status: 'sent',
  hopCount: 1,
  detail: null,
  createdAt: '2026-12-18T00:00:00.000Z',
};

describe('circuit breaker', () => {
  it('allows a wake inside every limit', () => {
    expect(decideWake(base)).toEqual({ type: 'allow' });
  });

  it('allows hop 4 and blocks hop 5', () => {
    expect(decideWake({ ...base, hopCount: 4 }).type).toBe('allow');
    const blocked = decideWake({ ...base, hopCount: 5 });
    expect(blocked).toMatchObject({ type: 'block', status: 'blocked_hop_limit' });
  });

  it('blocks inside the cooldown and allows after it', () => {
    const last = base.nowMs - 10_000;
    expect(decideWake({ ...base, lastSentAtMs: last })).toMatchObject({ type: 'block', status: 'blocked_cooldown' });
    expect(decideWake({ ...base, lastSentAtMs: base.nowMs - 31_000 }).type).toBe('allow');
  });

  it('checks the hop limit before the cooldown', () => {
    const decision = decideWake({ ...base, hopCount: 5, lastSentAtMs: base.nowMs - 1000 });
    expect(decision).toMatchObject({ type: 'block', status: 'blocked_hop_limit' });
  });

  it('blocks per-bot and global hourly budgets', () => {
    expect(decideWake({ ...base, sentLastHourBot: 60 })).toMatchObject({
      type: 'block',
      status: 'blocked_budget',
      detail: { scope: 'bot' },
    });
    expect(decideWake({ ...base, sentLastHourGlobal: 60 })).toMatchObject({
      type: 'block',
      status: 'blocked_budget',
      detail: { scope: 'global' },
    });
    expect(decideWake({ ...base, sentLastHourBot: 59, sentLastHourGlobal: 59 }).type).toBe('allow');
  });

  it('returns the existing wake inside the dedupe window', () => {
    expect(decideWake({ ...base, hopCount: 9, duplicate: prior })).toEqual({ type: 'duplicate', event: prior });
  });
});
