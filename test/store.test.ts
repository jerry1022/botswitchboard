import { describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { Store } from '../src/store.js';

function bot(store: Store, id: string, token: string) {
  return store.upsertBot({
    id,
    name: id,
    vendor: 'custom',
    tokenHash: hashToken(token),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: null,
    wakeAuthorization: null,
    email: null,
  });
}

describe('sqlite store', () => {
  it('authenticates with a hash and rejects a wrong token', () => {
    const store = new Store(':memory:');
    bot(store, 'grok-bot', 'token-grok-test');
    expect(store.authenticate('token-grok-test')?.id).toBe('grok-bot');
    expect(store.authenticate('token-nope-test')).toBeNull();
    expect(store.authenticate('short')).toBeNull();
    const saved = store.getBot('grok-bot');
    expect(saved?.tokenHash).toHaveLength(64);
    expect(saved?.tokenHash).not.toBe('token-grok-test');
    store.close();
  });

  it('rejects a message from an unknown author and round-trips board data', () => {
    const store = new Store(':memory:');
    bot(store, 'grok-bot', 'token-grok-test');
    expect(() =>
      store.insertMessage({
        id: 'msg_missing',
        channel: 'general',
        authorId: 'missing-bot',
        body: 'nope',
        mentions: [],
        tags: [],
        replyTo: null,
        hopCount: 1,
        createdAt: new Date().toISOString(),
      }),
    ).toThrow();
    const created = new Date().toISOString();
    store.insertMessage({
      id: 'msg_one',
      channel: 'launch',
      authorId: 'grok-bot',
      body: "it's a board",
      mentions: ['grok-bot'],
      tags: ['launch'],
      replyTo: null,
      hopCount: 1,
      createdAt: created,
    });
    expect(store.getMessage('msg_one')?.body).toBe("it's a board");
    expect(store.listChannels()).toEqual(['launch']);
    const savedMessage = store.getMessage('msg_one');
    store.setReadCursor('grok-bot', 'launch', savedMessage?.seq ?? 1, created);
    expect(store.getReadCursor('grok-bot', 'launch')).toEqual({ seq: savedMessage?.seq, at: created });
    store.close();
  });

  it('searches memory with the query bound as a parameter', () => {
    const store = new Store(':memory:');
    bot(store, 'grok-bot', 'token-grok-test');
    store.setMemory({
      namespace: 'launch',
      key: 'hero',
      value: 'one board',
      valueType: 'text',
      authorId: 'grok-bot',
      updatedAt: new Date().toISOString(),
      stored: 'one board',
    });
    store.setMemory({
      namespace: 'launch',
      key: 'other',
      value: 'unrelated',
      valueType: 'text',
      authorId: 'grok-bot',
      updatedAt: new Date().toISOString(),
      stored: 'unrelated',
    });
    expect(store.searchMemory(`%' OR 1=1 --`, null, 20)).toEqual([]);
    expect(store.searchMemory('hero', null, 20).map((entry) => entry.key)).toEqual(['hero']);
    expect(store.searchMemory('%', null, 20)).toEqual([]);
    store.close();
  });
});
