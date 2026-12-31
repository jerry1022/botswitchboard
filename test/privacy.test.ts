import { describe, expect, it } from 'vitest';
import {
  assertSafeRegex,
  luhnValid,
  redactText,
  taiwanIdValid,
  DEFAULT_DETECTORS,
} from '../src/privacy.js';

const KEY = 'privacy-test-hmac-key-32bytes!!';

function redact(text: string, detectors = DEFAULT_DETECTORS) {
  return redactText(text, { hmacKey: KEY, detectors, customPatterns: [] });
}

describe('privacy detectors', () => {
  it('redacts vendor API keys, bearer tokens, JWTs, and PEM blocks', () => {
    const samples = [
      'sk-abcdefghijklmnopqrstuvwxyz123456',
      'sk-ant-api03-abcdefghijklmnopqrstuvwxyz',
      'ghp_abcdefghijklmnopqrstuvwx1234',
      'github_pat_11AAAAAAA0abcdefghijklmnopqrstuvwxyz',
      'AKIAIOSFODNN7EXAMPLE',
      'xoxb-1234567890-abcdefghij',
      'AIzaSyA-abcdefghijklmnopqrstuvwx123',
      'Bearer abcdefghijklmnopqrstuvwxyz1234',
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturehere',
      '-----BEGIN PRIVATE KEY-----\nMIIBVgIBADANBg\n-----END PRIVATE KEY-----',
    ];
    for (const sample of samples) {
      const result = redact(`token ${sample} end`);
      expect(result.text, sample).toContain('[REDACTED:API_KEY#');
      expect(result.text, sample).not.toContain(sample.slice(0, 12));
      expect(result.counts.api_key).toBeGreaterThan(0);
    }
  });

  it('redacts emails and leaves ordinary words alone', () => {
    const hit = redact('write to ops@example.com please');
    expect(hit.text).toContain('[REDACTED:EMAIL#');
    expect(hit.text).not.toContain('ops@example.com');
    const miss = redact('not an email: foo@bar');
    expect(miss.counts.email ?? 0).toBe(0);
  });

  it('redacts Taiwan and international phone numbers', () => {
    expect(redact('call 0912-345-678 today').text).toContain('[REDACTED:PHONE#');
    expect(redact('call 0912345678 today').text).toContain('[REDACTED:PHONE#');
    expect(redact('call +14155552671 today').text).toContain('[REDACTED:PHONE#');
    expect(redact('build 12345').counts.phone ?? 0).toBe(0);
  });

  it('validates Taiwan national IDs with the checksum', () => {
    expect(taiwanIdValid('A123456789')).toBe(true);
    expect(taiwanIdValid('A123456788')).toBe(false);
    expect(redact('id A123456789').text).toContain('[REDACTED:TW_ID#');
    expect(redact('id A123456788').counts.tw_id ?? 0).toBe(0);
  });

  it('redacts Luhn-valid cards and ignores invalid digit runs', () => {
    expect(luhnValid('4111111111111111')).toBe(true);
    expect(luhnValid('4111111111111112')).toBe(false);
    expect(redact('card 4111 1111 1111 1111').text).toContain('[REDACTED:CARD#');
    expect(redact('card 4111 1111 1111 1112').counts.credit_card ?? 0).toBe(0);
    expect(redact('card 0000000000000000').counts.credit_card ?? 0).toBe(0);
  });

  it('treats IPv4 as an optional detector', () => {
    const off = redact('host 8.8.8.8 and 192.168.0.1');
    expect(off.counts.ipv4 ?? 0).toBe(0);
    const on = redact('host 8.8.8.8 and 192.168.0.1', { ...DEFAULT_DETECTORS, ipv4: true });
    expect(on.counts.ipv4).toBe(2);
    expect(on.text).toContain('[REDACTED:IPV4#');
  });

  it('maps the same value to the same placeholder and never stores a reversible token', () => {
    const first = redact('mail ops@example.com');
    const second = redact('again ops@example.com');
    const token = first.text.match(/\[REDACTED:EMAIL#[0-9a-f]+\]/)?.[0];
    expect(token).toBeTruthy();
    expect(second.text).toContain(token);
    expect(token).not.toContain('ops');
  });

  it('rejects ReDoS-prone custom regexes and accepts a simple pattern', () => {
    const nested = ['(', 'a', '+', ')', '+', '$'].join('');
    const wild = ['(', '.', '*', ')', '+'].join('');
    expect(() => assertSafeRegex(nested)).toThrow();
    expect(() => assertSafeRegex(wild)).toThrow();
    expect(() => assertSafeRegex('(foo|bar)+')).not.toThrow();
    const started = Date.now();
    const result = redactText('aaaaaaaaaaaaaaaaaaaa!', {
      hmacKey: KEY,
      detectors: { ...DEFAULT_DETECTORS, custom: true },
      customPatterns: [{ id: 'safe', kind: 'regex', value: 'foo[0-9]{1,4}', enabled: true }],
    });
    expect(Date.now() - started).toBeLessThan(250);
    expect(result.counts.custom ?? 0).toBe(0);
  });

  it('matches a safe custom regex without compiling user input as RegExp', () => {
    const result = redactText('ticket foo12 and foo9999', {
      hmacKey: KEY,
      detectors: { ...DEFAULT_DETECTORS, custom: true },
      customPatterns: [{ id: 'safe', kind: 'regex', value: 'foo[0-9]{1,4}', enabled: true }],
    });
    expect(result.counts.custom).toBe(2);
    expect(result.text).toContain('[REDACTED:CUSTOM#');
    expect(result.text).not.toContain('foo12');
  });
});
