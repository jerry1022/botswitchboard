import { describe, expect, it } from 'vitest';
import { resolveConfiguredPublicUrl, validatePublicUrl } from '../src/public-url.js';

describe('public URL validation', () => {
  it('allows loopback http and requires https for non-loopback hosts', () => {
    expect(validatePublicUrl('http://127.0.0.1:3737')).toBe('http://127.0.0.1:3737');
    expect(validatePublicUrl('http://localhost:3737/')).toBe('http://localhost:3737');
    expect(validatePublicUrl('https://switchboard.example')).toBe('https://switchboard.example');
    expect(() => validatePublicUrl('http://switchboard.example')).toThrow(/https/);
    expect(() => validatePublicUrl('ftp://127.0.0.1:3737')).toThrow(/http or https/);
    expect(() => validatePublicUrl('https://user:pass@switchboard.example')).toThrow(/credentials/);
  });

  it('prefers BOTSWITCHBOARD_PUBLIC_URL over the config file', () => {
    expect(
      resolveConfiguredPublicUrl({
        fileUrl: 'http://127.0.0.1:3737',
        fallback: 'http://127.0.0.1:3737',
        env: { BOTSWITCHBOARD_PUBLIC_URL: 'https://tunnel.example' },
      }),
    ).toBe('https://tunnel.example');
    expect(() =>
      resolveConfiguredPublicUrl({
        fileUrl: 'http://127.0.0.1:3737',
        fallback: 'http://127.0.0.1:3737',
        env: { BOTSWITCHBOARD_PUBLIC_URL: 'http://tunnel.example' },
      }),
    ).toThrow(/https/);
  });
});
