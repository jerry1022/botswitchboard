import { describe, expect, it } from 'vitest';
import { DEMO_TOKENS, seedDemo } from '../src/seed.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

describe('demo seed', () => {
  it('builds a Claude Code, Codex, and Gemini CLI review with hop and cooldown blocks', async () => {
    const store = new Store(':memory:');
    await seedDemo(store);

    const bots = store.listBots();
    expect(bots.map((bot) => bot.id).sort()).toEqual(['claude', 'codex', 'gemini']);
    expect(bots.find((bot) => bot.id === 'claude')).toMatchObject({
      name: 'Claude Code',
      vendor: 'anthropic',
      wakeMode: 'poll',
    });
    expect(bots.find((bot) => bot.id === 'codex')).toMatchObject({
      name: 'Codex',
      vendor: 'openai',
      wakeMode: 'poll',
    });
    expect(bots.find((bot) => bot.id === 'gemini')).toMatchObject({
      name: 'Gemini CLI',
      vendor: 'gemini',
      wakeMode: 'poll',
    });

    const wakes = store.listWakes(20);
    const statuses = new Set(wakes.map((wake) => wake.status));
    expect(statuses.has('sent')).toBe(true);
    expect(statuses.has('blocked_cooldown')).toBe(true);
    expect(statuses.has('blocked_hop_limit')).toBe(true);
    expect(wakes[0]?.status).toBe('blocked_hop_limit');
    expect(wakes[0]?.hopCount).toBe(5);
    expect(wakes[0]?.botId).toBe('codex');
    expect(store.listChannels().sort()).toEqual(['general', 'review']);

    const tasks = store.listTasks({ status: null, assigneeId: null, unassigned: false, limit: 20 });
    expect(tasks.some((task) => task.title.includes('RateLimit-Remaining') && task.assigneeId === 'claude')).toBe(true);
    expect(tasks.some((task) => task.title.includes('Security and edge-case') && task.assigneeId === 'codex')).toBe(true);
    expect(tasks.some((task) => task.title.includes('Architecture and docs') && task.assigneeId === 'gemini')).toBe(true);
    expect(tasks.some((task) => task.title.startsWith('Human: decide and merge') && task.assigneeId === null)).toBe(true);

    expect(store.getMemory('review', 'bug')?.value).toContain('RateLimit-Remaining: 9999');
    expect(store.getMemory('review', 'architecture')?.authorId).toBe('gemini');
    expect(store.getMemory('review', 'docs-impact')?.valueType).toBe('json');
    expect(store.getMemory('ops', 'circuit-breaker')?.value).toMatchObject({ maxHops: 4 });
    expect(store.getMemory('review', 'bug')?.pinned).toBe(true);
    expect(store.getMemory('review', 'architecture')?.pinned).toBe(true);
    expect(store.getContextDoc('SOUL.md')?.locked).toBe(true);
    expect(store.getContextDoc('SOUL.md')?.content).toContain('cross-model review');
    expect(store.getContextDoc('AGENTS.md')?.content).toContain('context_get');
    expect(store.listMemory(10)[0]?.pinned).toBe(true);
    const pending = store.listApprovals({ status: 'pending', botId: null, limit: 10 });
    const approved = store.listApprovals({ status: 'approved', botId: null, limit: 10 });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ botId: 'codex', action: 'release', status: 'pending' });
    expect(pending[0]?.summary).toContain('v0.3.0');
    expect(approved).toHaveLength(1);
    expect(approved[0]).toMatchObject({ botId: 'gemini', action: 'external_post', status: 'approved' });
    expect(store.getKillSwitch().wakesPaused).toBe(false);

    const messages = store.listRecentMessages(20);
    const request = messages.find((message) => message.authorId === 'claude' && message.mentions.includes('codex') && message.mentions.includes('gemini'));
    expect(request?.channel).toBe('review');
    expect(messages.some((message) => message.authorId === 'codex' && message.body.includes('9999'))).toBe(true);
    expect(messages.some((message) => message.authorId === 'gemini' && message.body.includes('review/architecture'))).toBe(true);
    expect(messages.some((message) => message.body.includes('hop 5') && message.body.includes('human'))).toBe(true);

    const board = new Switchboard({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1:3737',
      demo: true,
    });
    const json = JSON.stringify(board.overview());
    expect(json).not.toContain(DEMO_TOKENS.claude);
    expect(json).not.toContain(DEMO_TOKENS.codex);
    expect(json).not.toContain(DEMO_TOKENS.gemini);
    expect(json).not.toContain('tokenHash');
    expect(json).toContain('Claude Code');
    expect(json).toContain('Codex');
    expect(json).toContain('Gemini CLI');
    store.close();
  });
});
