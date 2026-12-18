import { describe, expect, it } from 'vitest';
import { isBlockedIp, resolveWebhook, WebhookUrlError } from '../src/ssrf.js';

describe('webhook URL guard', () => {
  it('classifies private, loopback, link-local, and public addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1', '::ffff:7f00:1', 'fc00::1', '0.0.0.0']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888']) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it('rejects obfuscated loopback forms that the URL parser normalizes', async () => {
    for (const raw of ['http://127.0.0.1/hook', 'http://2130706433/', 'http://0177.0.0.1/', 'http://0x7f000001/', 'http://127.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.8/']) {
      await expect(resolveWebhook(raw, { allowPrivate: false })).rejects.toMatchObject({ code: 'webhook_url_blocked' });
    }
  });

  it('rejects blocked names and hosts that resolve to a private address', async () => {
    await expect(resolveWebhook('http://localhost/hook', { allowPrivate: false })).rejects.toBeInstanceOf(WebhookUrlError);
    await expect(resolveWebhook('http://metadata.google.internal/', { allowPrivate: false })).rejects.toMatchObject({
      code: 'webhook_url_blocked',
    });
    await expect(
      resolveWebhook('https://hooks.example.com/wake', {
        allowPrivate: false,
        lookupImpl: async () => ['1.1.1.1', '10.0.0.4'],
      }),
    ).rejects.toMatchObject({ code: 'webhook_url_blocked' });
  });

  it('allows a public address and pins it', async () => {
    const resolved = await resolveWebhook('https://hooks.example.com/wake', {
      allowPrivate: false,
      lookupImpl: async () => ['1.1.1.1'],
    });
    expect(resolved.addresses).toEqual(['1.1.1.1']);
    expect(resolved.url.hostname).toBe('hooks.example.com');
  });

  it('allows loopback only when the operator opts in, and still rejects credentials and other schemes', async () => {
    const resolved = await resolveWebhook('http://127.0.0.1:9/hook', { allowPrivate: true });
    expect(resolved.addresses).toEqual(['127.0.0.1']);
    await expect(resolveWebhook('http://user:pass@127.0.0.1/hook', { allowPrivate: true })).rejects.toMatchObject({
      code: 'webhook_url_invalid',
    });
    await expect(resolveWebhook('file:///etc/passwd', { allowPrivate: true })).rejects.toMatchObject({
      code: 'webhook_url_invalid',
    });
  });
});
