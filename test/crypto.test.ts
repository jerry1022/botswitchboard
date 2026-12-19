import { describe, expect, it } from 'vitest';
import {
  hashClientSecret,
  hashOpaqueToken,
  redactSecrets,
  safeEqual,
  signBody,
  signTimestampedBody,
  verifyClientSecret,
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

  it('hashes OAuth client secrets with scrypt and opaque tokens with HMAC-SHA256', () => {
    const stored = hashClientSecret('client-secret-value');
    expect(stored.startsWith('scrypt$')).toBe(true);
    expect(stored).not.toContain('client-secret-value');
    expect(verifyClientSecret('client-secret-value', stored)).toBe(true);
    expect(verifyClientSecret('wrong-secret-value', stored)).toBe(false);
    expect(hashOpaqueToken('opaque-token', 'hmac-key-one')).not.toBe(hashOpaqueToken('opaque-token', 'hmac-key-two'));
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
