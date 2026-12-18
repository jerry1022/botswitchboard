import { describe, expect, it } from 'vitest';
import { DEMO_TOKENS, DEMO_WAKE_SECRET, seedDemo } from '../src/seed.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

describe('demo seed', () => {
  it('builds a launch thread with hop, cooldown, and failed-webhook examples', async () => {
    const store = new Store(':memory:');
    await seedDemo(store);
    const wakes = store.listWakes(20);
    const statuses = new Set(wakes.map((wake) => wake.status));
    expect(statuses.has('sent')).toBe(true);
    expect(statuses.has('blocked_cooldown')).toBe(true);
    expect(statuses.has('blocked_hop_limit')).toBe(true);
    expect(statuses.has('failed')).toBe(true);
    expect(wakes[0]?.status).toBe('blocked_hop_limit');
    expect(wakes[0]?.hopCount).toBe(5);
    expect(store.listChannels().sort()).toEqual(['general', 'launch']);
    expect(store.getMemory('launch', 'hero')?.value).toContain('circuit breaker');

    const board = new Switchboard({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1:3737',
      demo: true,
    });
    const json = JSON.stringify(board.overview());
    expect(json).not.toContain(DEMO_WAKE_SECRET);
    expect(json).not.toContain(DEMO_TOKENS['grok-bot']);
    expect(json).not.toContain('tokenHash');
    expect(json).toContain('Grok Bot');
    store.close();
  });
});
