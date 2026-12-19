import { describe, expect, it } from 'vitest';
import {
  redactSecrets,
  safeEqual,
  signBody,
  signTimestampedBody,
  verifySignature,
  verifyTimestampedSignature,
} from '../src/crypto.js';

describe('credentials and signatures', () => {
  it('compares equal and unequal secrets without throwing on different lengths', () => {
    expect(safeEqual('same-token', 'same-token')).toBe(true);
    expect(safeEqual('same-token', 'other-token')).toBe(false);
    expect(safeEqual('short', 'a-much-longer-secret')).toBe(false);
  });

  it('signs the raw body and rejects a tampered payload or secret', () => {
    const body = JSON.stringify({ event: 'wake', bot_id: 'grok-bot' });
    const header = signBody(body, 'wake-secret');
    expect(header.startsWith('sha256=')).toBe(true);
    expect(verifySignature(body, 'wake-secret', header)).toBe(true);
    expect(verifySignature(`${body} `, 'wake-secret', header)).toBe(false);
    expect(verifySignature(body, 'other-secret', header)).toBe(false);
    expect(verifySignature(body, 'wake-secret', 'sha256=deadbeef')).toBe(false);
  });

  it('signs timestamp plus body and rejects a stale or tampered header', () => {
    const body = JSON.stringify({ type: 'message', body: 'hello' });
    const header = signTimestampedBody(body, 'wake-secret', '1700000000');
    expect(header.startsWith('sha256=')).toBe(true);
    expect(verifyTimestampedSignature(body, 'wake-secret', '1700000000', header)).toBe(true);
    expect(verifyTimestampedSignature(body, 'wake-secret', '1700000001', header)).toBe(false);
    expect(verifyTimestampedSignature(`${body} `, 'wake-secret', '1700000000', header)).toBe(false);
  });

  it('redacts bearer tokens, query tokens, and signatures', () => {
    const raw = 'Authorization: Bearer bsb_secret and /mcp?token=demo_grok_bot sha256=abcdef';
    const cleaned = redactSecrets(raw);
    expect(cleaned).not.toContain('bsb_secret');
    expect(cleaned).not.toContain('demo_grok_bot');
    expect(cleaned).not.toContain('abcdef');
    expect(cleaned).toContain('Bearer [redacted]');
  });
});
