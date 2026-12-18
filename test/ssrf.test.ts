import { describe, expect, it } from 'vitest';
import { isBlockedIp, isLoopbackIp, parseLocalAllowEntry, resolveWebhook, WebhookUrlError } from '../src/ssrf.js';

describe('webhook URL guard', () => {
  it('classifies private, loopback, link-local, and public addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1', '::ffff:7f00:1', 'fc00::1', '0.0.0.0']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888', '::ffff:8.8.8.8']) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it('blocks NAT64, 6to4, Teredo, and IPv4-compatible embeddings of private addresses', () => {
    for (const ip of ['64:ff9b::a9fe:a9fe', '64:ff9b:1::a9fe:a9fe', '2002:7f00:1::', '2002:0808:0808::', '::127.0.0.1', '::7f00:1', '::169.254.169.254', '2001:0:4136:e378:8000:63bf:3fff:fdd2']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('rejects embedded IPv6 webhook literals', async () => {
    for (const raw of ['http://[64:ff9b::a9fe:a9fe]/hook', 'http://[2002:7f00:1::]/hook', 'http://[::127.0.0.1]/hook']) {
      await expect(resolveWebhook(raw, { allowPrivate: false })).rejects.toMatchObject({ code: 'webhook_url_blocked' });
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

  it('allows an explicit loopback URL from the local allow-list and still blocks everything else', async () => {
    const hermes = 'http://127.0.0.1:8644/webhooks/botswitchboard';
    const openclaw = 'http://127.0.0.1:18789/hooks/agent';
    const allow = [hermes, openclaw, 'http://[::1]:8644/webhooks/botswitchboard'];
    const resolved = await resolveWebhook(hermes, { allowPrivate: false, localAllowlist: allow });
    expect(resolved.addresses).toEqual(['127.0.0.1']);
    const v6 = await resolveWebhook('http://[::1]:8644/webhooks/botswitchboard', { allowPrivate: false, localAllowlist: allow });
    expect(v6.addresses).toEqual(['::1']);
    const child = await resolveWebhook('http://127.0.0.1:18789/hooks/agent/run', { allowPrivate: false, localAllowlist: allow });
    expect(child.url.pathname).toBe('/hooks/agent/run');

    await expect(resolveWebhook('http://127.0.0.1:8644/webhooks/other', { allowPrivate: false, localAllowlist: allow })).rejects.toMatchObject({
      code: 'webhook_url_blocked',
    });
    await expect(resolveWebhook('http://127.0.0.1/hook', { allowPrivate: false, localAllowlist: allow })).rejects.toMatchObject({
      code: 'webhook_url_blocked',
    });
    await expect(resolveWebhook('http://169.254.169.254/latest/meta-data/', { allowPrivate: false, localAllowlist: ['http://169.254.169.254:80/latest'] })).rejects.toMatchObject({
      code: 'webhook_url_blocked',
    });
    await expect(resolveWebhook('http://10.0.0.8:8644/hook', { allowPrivate: false, localAllowlist: ['http://10.0.0.8:8644/hook'] })).rejects.toMatchObject({
      code: 'webhook_url_blocked',
    });
    await expect(
      resolveWebhook('http://localhost:8644/webhooks/botswitchboard', {
        allowPrivate: false,
        localAllowlist: ['http://localhost:8644/webhooks/botswitchboard'],
        lookupImpl: async () => ['127.0.0.1'],
      }),
    ).resolves.toMatchObject({ addresses: ['127.0.0.1'] });
    await expect(
      resolveWebhook('http://localhost:8644/webhooks/botswitchboard', {
        allowPrivate: false,
        localAllowlist: ['http://localhost:8644/webhooks/botswitchboard'],
        lookupImpl: async () => ['127.0.0.1', '169.254.169.254'],
      }),
    ).rejects.toMatchObject({ code: 'webhook_url_blocked' });

    expect(parseLocalAllowEntry('http://169.254.169.254:80/latest')).toBeNull();
    expect(parseLocalAllowEntry('http://127.0.0.1/webhooks/botswitchboard')).toBeNull();
    expect(parseLocalAllowEntry('http://user:pass@127.0.0.1:8644/webhooks/botswitchboard')).toBeNull();
    expect(isLoopbackIp('127.0.0.1')).toBe(true);
    expect(isLoopbackIp('::1')).toBe(true);
    expect(isLoopbackIp('169.254.169.254')).toBe(false);
    expect(isLoopbackIp('10.0.0.8')).toBe(false);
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
