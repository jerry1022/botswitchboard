import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  formatAlertPayload,
  maskAlertUrl,
  resolveAlertUrl,
  sanitizeUntrustedText,
  toPublicChannel,
  type AlertChannel,
} from '../src/alerts.js';
import { verifyTimestampedSignature } from '../src/crypto.js';
import { postPinned } from '../src/http-post.js';
import { Store } from '../src/store.js';
import { AlertDispatcher } from '../src/alerts.js';

function channel(extra: Partial<AlertChannel> = {}): AlertChannel {
  return {
    id: 'ops',
    type: 'webhook',
    url: 'https://hooks.example.com/alerts/abcd',
    secret: 'alert-secret-value',
    authorization: null,
    enabled: true,
    createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
    ...extra,
  };
}

describe('human alert helpers', () => {
  it('masks webhook URLs and secrets to the last 4 characters', () => {
    const masked = maskAlertUrl('https://hooks.slack.com/services/T000/B000/XXXXSECRET');
    expect(masked.masked).toContain('hooks.slack.com');
    expect(masked.masked).not.toContain('XXXXSECRET');
    expect(masked.last4).toBe('CRET');
    const pub = toPublicChannel(channel({ url: 'https://hooks.example.com/path/token-value' }));
    expect(pub.urlMasked).not.toContain('token-value');
    expect(pub.secretLast4).toBe('alue');
    expect(JSON.stringify(pub)).not.toContain('alert-secret-value');
  });

  it('neutralizes mentions, markdown links, and truncates untrusted bot text', () => {
    const cleaned = sanitizeUntrustedText('please @everyone see [click](https://evil.example) <!channel> ' + 'x'.repeat(400));
    expect(cleaned).not.toMatch(/@everyone/i);
    expect(cleaned).not.toContain('<!channel>');
    expect(cleaned).not.toContain('[click](https://evil.example)');
    expect(cleaned.length).toBeLessThanOrEqual(280);
  });

  it('formats Slack, Discord, ntfy, and signed webhook payloads', () => {
    const event = {
      type: 'approval_requested' as const,
      eventId: 'appr_1',
      dedupeKey: 'approval:appr_1',
      title: 'Approval requested',
      summary: 'codex is waiting',
      untrustedText: 'ship @here now',
    };
    const slack = formatAlertPayload(channel({ type: 'slack', secret: null }), event, 'http://127.0.0.1:3737', '2026-12-22T00:00:00.000Z');
    expect(JSON.parse(slack.body).text).toContain('Untrusted bot-supplied data');
    expect(JSON.parse(slack.body).text).not.toMatch(/@here/i);
    const discord = formatAlertPayload(channel({ type: 'discord', secret: null }), event, 'http://127.0.0.1:3737', '2026-12-22T00:00:00.000Z');
    expect(JSON.parse(discord.body).content).toContain('Approval requested');
    const ntfy = formatAlertPayload(channel({ type: 'ntfy', secret: null }), event, 'http://127.0.0.1:3737', '2026-12-22T00:00:00.000Z');
    expect(ntfy.headers['content-type']).toContain('text/plain');
    expect(ntfy.headers.title).toBe('Approval requested');
    const webhook = formatAlertPayload(channel(), event, 'http://127.0.0.1:3737', '2026-12-22T00:00:00.000Z');
    const payload = JSON.parse(webhook.body) as { untrusted_bot_data: boolean; untrusted_text: string };
    expect(payload.untrusted_bot_data).toBe(true);
    expect(payload.untrusted_text).not.toMatch(/@here/i);
  });

  it('requires https unless the URL is on the loopback allow-list', async () => {
    await expect(resolveAlertUrl('http://example.com/hook', { allowPrivate: false, lookupImpl: async () => ['93.184.216.34'] })).rejects.toMatchObject({
      code: 'webhook_url_invalid',
    });
    await expect(resolveAlertUrl('https://127.0.0.1/hook', { allowPrivate: false })).rejects.toMatchObject({
      code: 'webhook_url_blocked',
    });
    await expect(resolveAlertUrl('https://169.254.169.254/latest', { allowPrivate: false })).rejects.toMatchObject({
      code: 'webhook_url_blocked',
    });
    const allowed = await resolveAlertUrl('http://127.0.0.1:9/alerts', {
      allowPrivate: false,
      localAllowlist: ['http://127.0.0.1:9/alerts'],
    });
    expect(allowed.addresses.every((address) => address === '127.0.0.1' || address === '::1')).toBe(true);
  });
});

describe('alert dispatcher', () => {
  it('signs generic webhooks, dedupes, and rate-limits per channel', async () => {
    const store = new Store(':memory:');
    store.upsertAlertChannel(channel({ url: 'https://hooks.example.com/a' }));
    store.setAlertSettings({
      ...store.getAlertSettings(),
      maxPerChannelPerHour: 1,
      dedupeWindowSeconds: 300,
      maxRetries: 0,
    });
    const posts: Array<{ body: string; headers: Record<string, string> }> = [];
    const dispatcher = new AlertDispatcher({
      store,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1:3737',
      resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
      post: async (input) => {
        posts.push({ body: input.body, headers: input.headers });
        return { status: 204 };
      },
      sleep: async () => undefined,
    });
    const first = await dispatcher.notify({
      type: 'kill_switch_on',
      eventId: 'k1',
      dedupeKey: 'kill_switch_on',
      title: 'Kill switch on',
      summary: 'paused',
    });
    expect(first[0]?.status).toBe('sent');
    const signature = posts[0]?.headers['x-botswitchboard-signature'] ?? '';
    const timestamp = posts[0]?.headers['x-botswitchboard-timestamp'] ?? '';
    expect(verifyTimestampedSignature(posts[0]?.body ?? '', 'alert-secret-value', timestamp, signature)).toBe(true);

    const dup = await dispatcher.notify({
      type: 'kill_switch_on',
      eventId: 'k2',
      dedupeKey: 'kill_switch_on',
      title: 'Kill switch on',
      summary: 'paused',
    });
    expect(dup[0]?.status).toBe('skipped_dedupe');

    const limited = await dispatcher.notify({
      type: 'approval_requested',
      eventId: 'a1',
      dedupeKey: 'approval:a1',
      title: 'Approval requested',
      summary: 'wait',
    });
    expect(limited[0]?.status).toBe('skipped_rate_limit');
    expect(posts).toHaveLength(1);
    store.close();
  });

  it('retries a 500 with bounded backoff and records the failure', async () => {
    const store = new Store(':memory:');
    store.upsertAlertChannel(channel());
    store.setAlertSettings({ ...store.getAlertSettings(), maxRetries: 2, retryBackoffMs: 50 });
    let calls = 0;
    const dispatcher = new AlertDispatcher({
      store,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1:3737',
      resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
      post: async () => {
        calls += 1;
        return { status: 500 };
      },
      sleep: async () => undefined,
    });
    const result = await dispatcher.notify({
      type: 'circuit_breaker_tripped',
      eventId: 'w1',
      dedupeKey: 'circuit:codex:blocked_hop_limit',
      title: 'Circuit breaker tripped',
      summary: 'blocked',
    });
    expect(result[0]?.status).toBe('failed');
    expect(calls).toBe(3);
    store.close();
  });
});

describe('alert HTTP receiver', () => {
  it('posts to a local mock receiver through the allow-list and pinned lookup', async () => {
    const received: Array<{ body: string; signature: string | undefined; timestamp: string | undefined }> = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk as Buffer));
      req.on('end', () => {
        received.push({
          body: Buffer.concat(chunks).toString('utf8'),
          signature: typeof req.headers['x-botswitchboard-signature'] === 'string' ? req.headers['x-botswitchboard-signature'] : undefined,
          timestamp: typeof req.headers['x-botswitchboard-timestamp'] === 'string' ? req.headers['x-botswitchboard-timestamp'] : undefined,
        });
        res.statusCode = 204;
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : 0;
    const url = `http://127.0.0.1:${port}/alerts`;
    const store = new Store(':memory:');
    store.upsertAlertChannel(channel({ url, secret: 'local-secret' }));
    const dispatcher = new AlertDispatcher({
      store,
      allowPrivateWebhooks: false,
      localWebhookAllowlist: [url],
      publicUrl: 'http://127.0.0.1:3737',
      post: postPinned,
      sleep: async () => undefined,
    });
    const sent = await dispatcher.sendTest();
    expect(sent[0]?.status).toBe('sent');
    expect(received).toHaveLength(1);
    expect(verifyTimestampedSignature(received[0]?.body ?? '', 'local-secret', received[0]?.timestamp ?? '', received[0]?.signature ?? '')).toBe(true);
    store.close();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });
});
