import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { hashToken, verifySignature, verifyTimestampedSignature } from '../src/crypto.js';
import type { PinnedPostInput } from '../src/http-post.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';
import { WakeDispatcher } from '../src/wake.js';

function bot(store: Store, id: string, extra: Partial<Parameters<Store['upsertBot']>[0]> = {}) {
  return store.upsertBot({
    id,
    name: id,
    vendor: 'custom',
    tokenHash: hashToken(`token-${id}-test`),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
    ...extra,
  });
}

function dispatcher(store: Store, circuit = DEFAULT_CIRCUIT, extras: Partial<ConstructorParameters<typeof WakeDispatcher>[0]> = {}) {
  return new WakeDispatcher({
    store,
    circuit,
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1:3737',
    ...extras,
  });
}

describe('wake dispatcher', () => {
  it('records a poll wake without calling the network', async () => {
    const store = new Store(':memory:');
    bot(store, 'claude-duet');
    let called = false;
    const wake = await dispatcher(store, DEFAULT_CIRCUIT, {
      post: async () => {
        called = true;
        return { status: 204 };
      },
    }).dispatch({ targetBotId: 'claude-duet', eventId: 'mention:1', reason: 'mention', hopCount: 1 });
    expect(wake.status).toBe('sent');
    expect(wake.detail).toMatchObject({ delivery: 'poll' });
    expect(called).toBe(false);
    store.close();
  });

  it('blocks the hop limit, cooldown, budget, and duplicate wakes before delivery', async () => {
    const store = new Store(':memory:');
    bot(store, 'claude-duet');
    const posts: string[] = [];
    const circuit = { ...DEFAULT_CIRCUIT, maxHops: 2, cooldownSeconds: 60, maxWakesPerHour: 2 };
    const wakes = dispatcher(store, circuit, {
      resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
      post: async () => {
        posts.push('sent');
        return { status: 204 };
      },
    });
    const blockedHop = await wakes.dispatch({ targetBotId: 'claude-duet', eventId: 'mention:hop', reason: 'mention', hopCount: 3 });
    expect(blockedHop.status).toBe('blocked_hop_limit');

    bot(store, 'openai-dots', { wakeMode: 'webhook', wakeUrl: 'https://hooks.example.com/a', wakeSecret: 'secret' });
    const sent = await wakes.dispatch({
      targetBotId: 'openai-dots',
      eventId: 'mention:a',
      reason: 'mention',
      hopCount: 1,
    });
    expect(sent.status).toBe('sent');
    const cooled = await wakes.dispatch({
      targetBotId: 'openai-dots',
      eventId: 'mention:b',
      reason: 'mention',
      hopCount: 1,
    });
    expect(cooled.status).toBe('blocked_cooldown');

    bot(store, 'meta-muse', { wakeMode: 'webhook', wakeUrl: 'https://hooks.example.com/b' });
    const second = await wakes.dispatch({ targetBotId: 'meta-muse', eventId: 'mention:c', reason: 'mention', hopCount: 1 });
    expect(second.status).toBe('sent');
    bot(store, 'extra-bot', { wakeMode: 'webhook', wakeUrl: 'https://hooks.example.com/c' });
    const budget = await wakes.dispatch({ targetBotId: 'extra-bot', eventId: 'mention:d', reason: 'mention', hopCount: 1 });
    expect(budget.status).toBe('blocked_budget');

    const duplicate = await wakes.dispatch({
      targetBotId: 'openai-dots',
      eventId: 'mention:a',
      reason: 'mention',
      hopCount: 1,
    });
    expect(duplicate.id).toBe(sent.id);
    expect(posts).toHaveLength(2);
    store.close();
  });

  it('signs the webhook body and does not follow redirects', async () => {
    const store = new Store(':memory:');
    const seen: {
      body: string;
      signature: string | undefined;
      bridgeSignature: string | undefined;
      timestamp: string | undefined;
      authorization: string | undefined;
    }[] = [];
    bot(store, 'grok-bot', {
      wakeMode: 'webhook',
      wakeUrl: 'https://hooks.example.com/grok',
      wakeSecret: 'wake-secret',
      wakeAuthorization: 'routine-key',
    });
    const wakes = dispatcher(store, DEFAULT_CIRCUIT, {
      resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
      post: async (input: PinnedPostInput) => {
        seen.push({
          body: input.body,
          signature: input.headers['x-switchboard-signature'],
          bridgeSignature: input.headers['x-botswitchboard-signature'],
          timestamp: input.headers['x-botswitchboard-timestamp'],
          authorization: input.headers.authorization,
        });
        return { status: 302 };
      },
    });
    const wake = await wakes.dispatch({ targetBotId: 'grok-bot', eventId: 'mention:sign', reason: 'mention', hopCount: 1 });
    expect(wake.status).toBe('failed');
    expect(wake.detail).toMatchObject({ error: 'redirect_blocked' });
    expect(seen).toHaveLength(1);
    expect(verifySignature(seen[0]!.body, 'wake-secret', seen[0]!.signature ?? '')).toBe(true);
    expect(seen[0]!.timestamp).toMatch(/^\d+$/);
    expect(
      verifyTimestampedSignature(seen[0]!.body, 'wake-secret', seen[0]!.timestamp ?? '', seen[0]!.bridgeSignature ?? ''),
    ).toBe(true);
    expect(seen[0]!.authorization).toBe('Bearer routine-key');
    expect(seen[0]!.body).not.toContain('wake-secret');
    store.close();
  });

  it('fails closed when the webhook target is private and when the call times out', async () => {
    const store = new Store(':memory:');
    bot(store, 'grok-bot', { wakeMode: 'webhook', wakeUrl: 'http://127.0.0.1/hook', wakeSecret: 'secret' });
    const blocked = await dispatcher(store).dispatch({
      targetBotId: 'grok-bot',
      eventId: 'mention:private',
      reason: 'mention',
      hopCount: 1,
    });
    expect(blocked.status).toBe('failed');
    expect(blocked.detail).toMatchObject({ error: 'webhook_url_blocked' });

    store.upsertBot({
      id: 'grok-bot',
      name: 'Grok Bot',
      vendor: 'grok',
      tokenHash: hashToken('token-grok-bot-test'),
      wakeMode: 'webhook',
      wakeUrl: 'https://hooks.example.com/slow',
      wakeSecret: null,
      wakeAuthorization: null,
      email: null,
    });
    const timedOut = await dispatcher(store, DEFAULT_CIRCUIT, {
      resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
      post: async () => {
        throw new Error('timeout');
      },
    }).dispatch({ targetBotId: 'grok-bot', eventId: 'mention:slow', reason: 'mention', hopCount: 1 });
    expect(timedOut.detail).toMatchObject({ error: 'timeout' });
    store.close();
  });

  it('posts to a local receiver only when private webhooks are explicitly allowed', async () => {
    const hits: { signature: string | undefined; body: string }[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        hits.push({
          signature: typeof req.headers['x-switchboard-signature'] === 'string' ? req.headers['x-switchboard-signature'] : undefined,
          body: Buffer.concat(chunks).toString('utf8'),
        });
        res.writeHead(204);
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : 0;
    const store = new Store(':memory:');
    bot(store, 'grok-bot', {
      wakeMode: 'webhook',
      wakeUrl: `http://127.0.0.1:${port}/hook`,
      wakeSecret: 'local-secret',
    });
    const denied = await dispatcher(store).dispatch({
      targetBotId: 'grok-bot',
      eventId: 'mention:local',
      reason: 'mention',
      hopCount: 1,
    });
    expect(denied.detail).toMatchObject({ error: 'webhook_url_blocked' });
    expect(hits).toHaveLength(0);

    const allowed = new WakeDispatcher({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: true,
      publicUrl: 'http://127.0.0.1:3737',
      timeoutMs: 2000,
    });
    const sent = await allowed.dispatch({ targetBotId: 'grok-bot', eventId: 'mention:local-ok', reason: 'mention', hopCount: 1 });
    expect(sent.status).toBe('sent');
    expect(hits).toHaveLength(1);
    expect(verifySignature(hits[0]!.body, 'local-secret', hits[0]!.signature ?? '')).toBe(true);
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    store.close();
  });
});
