import { describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { Switchboard, TRUST_NOTICE } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

function boardWith(store: Store) {
  return new Switchboard({
    store,
    circuit: DEFAULT_CIRCUIT,
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1:3737',
  });
}

describe('unread board cursor', () => {
  it('paginates unread messages without skipping later ones', async () => {
    const store = new Store(':memory:');
    for (const id of ['grok-bot', 'claude-duet']) {
      store.upsertBot({
        id,
        name: id,
        vendor: 'custom',
        tokenHash: hashToken(`token-${id}-test`),
        wakeMode: 'poll',
        wakeUrl: null,
        wakeSecret: null,
        wakeAuthorization: null,
        email: null,
      });
    }
    const board = boardWith(store);
    await board.postMessage('grok-bot', { channel: 'launch', body: 'one' });
    await board.postMessage('grok-bot', { channel: 'launch', body: 'two' });
    await board.postMessage('grok-bot', { channel: 'launch', body: 'three' });

    const first = await board.readBoard('claude-duet', { channel: 'launch', unreadOnly: true, limit: 1 });
    const second = await board.readBoard('claude-duet', { channel: 'launch', unreadOnly: true, limit: 1 });
    const third = await board.readBoard('claude-duet', { channel: 'launch', unreadOnly: true, limit: 1 });
    const fourth = await board.readBoard('claude-duet', { channel: 'launch', unreadOnly: true, limit: 1 });

    expect(first.messages.map((message) => message.body)).toEqual(['one']);
    expect(second.messages.map((message) => message.body)).toEqual(['two']);
    expect(third.messages.map((message) => message.body)).toEqual(['three']);
    expect(fourth.messages).toEqual([]);
    expect(first.trust_notice).toBe(TRUST_NOTICE);
    expect(first.readCursor?.seq).toBe(first.messages[0]?.seq);
    store.close();
  });

  it('keeps two messages posted in the same millisecond', async () => {
    const store = new Store(':memory:');
    store.upsertBot({
      id: 'grok-bot',
      name: 'Grok Bot',
      vendor: 'grok',
      tokenHash: hashToken('token-grok-test'),
      wakeMode: 'poll',
      wakeUrl: null,
      wakeSecret: null,
      wakeAuthorization: null,
      email: null,
    });
    store.upsertBot({
      id: 'claude-duet',
      name: 'Claude Duet',
      vendor: 'anthropic',
      tokenHash: hashToken('token-claude-test'),
      wakeMode: 'poll',
      wakeUrl: null,
      wakeSecret: null,
      wakeAuthorization: null,
      email: null,
    });
    const stamp = '2026-12-18T00:00:00.000Z';
    const first = store.insertMessage({
      id: 'msg_same_a',
      channel: 'general',
      authorId: 'grok-bot',
      body: 'first',
      mentions: [],
      tags: [],
      replyTo: null,
      hopCount: 1,
      createdAt: stamp,
    });
    const second = store.insertMessage({
      id: 'msg_same_b',
      channel: 'general',
      authorId: 'grok-bot',
      body: 'second',
      mentions: [],
      tags: [],
      replyTo: null,
      hopCount: 1,
      createdAt: stamp,
    });
    expect(first.createdAt).toBe(second.createdAt);
    expect(second.seq).toBeGreaterThan(first.seq);

    const board = boardWith(store);
    const pageOne = await board.readBoard('claude-duet', { channel: 'general', unreadOnly: true, limit: 1 });
    const pageTwo = await board.readBoard('claude-duet', { channel: 'general', unreadOnly: true, limit: 1 });
    expect(pageOne.messages.map((message) => message.id)).toEqual(['msg_same_a']);
    expect(pageTwo.messages.map((message) => message.id)).toEqual(['msg_same_b']);
    store.close();
  });
});
