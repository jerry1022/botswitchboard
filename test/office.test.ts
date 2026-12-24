import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { deriveOffice, parseOfficeSignalLimit, plainText, type OfficeSource } from '../src/office.js';
import { DEMO_TOKENS, seedDemo } from '../src/seed.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT, type BotPublic, type MemoryEntry, type Message, type Task, type WakeEvent } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];

afterEach(async () => {
  while (handles.length) {
    const handle = handles.pop();
    if (handle) await handle.close().catch(() => undefined);
  }
  while (stores.length) stores.pop()?.close();
});

function bot(id: string, patch: Partial<BotPublic> = {}): BotPublic {
  return {
    id,
    name: id,
    vendor: 'custom',
    wakeMode: 'poll',
    lastSeenAt: null,
    enabled: true,
    circuit: { wakesLastHour: 0, blockedLastHour: 0, cooldownUntil: null, status: 'idle' },
    ...patch,
  };
}

function task(id: string, assigneeId: string, status: Task['status'], updatedAt: string, title = id): Task {
  return {
    id,
    title,
    description: '',
    status,
    priority: 'normal',
    assigneeId,
    creatorId: assigneeId,
    tags: [],
    createdAt: updatedAt,
    updatedAt,
    notes: [],
  };
}

function message(id: string, authorId: string, body: string, mentions: string[] = []): Message {
  return {
    seq: 1,
    id,
    channel: 'launch',
    authorId,
    body,
    mentions,
    tags: [],
    replyTo: null,
    hopCount: 1,
    createdAt: '2026-12-18T00:00:00.000Z',
  };
}

function wake(id: string, botId: string, status: WakeEvent['status'], createdAt: string, detail: WakeEvent['detail'] = null, hopCount = 1): WakeEvent {
  return { id, botId, eventId: id, reason: 'mention', status, hopCount, detail, createdAt };
}

function source(patch: Partial<OfficeSource> = {}): OfficeSource {
  return {
    now: '2026-12-18T01:00:00.000Z',
    demo: false,
    bots: [],
    messages: [],
    tasks: [],
    memory: [],
    wakes: [],
    ...patch,
  };
}

describe('office state', () => {
  it('seats demo workers, parks idle bots, and maps breaker wakes', async () => {
    const store = new Store(':memory:');
    stores.push(store);
    await seedDemo(store);
    const board = new Switchboard({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1:3737',
      demo: true,
    });
    const office = deriveOffice(board.overview());
    const byId = Object.fromEntries(office.bots.map((item) => [item.id, item]));
    expect(office.bots.map((item) => item.id).sort()).toEqual(['claude', 'codex', 'gemini']);
    expect(byId.claude?.activity).toBe('working');
    expect(byId.claude?.zone).toBe('desk');
    expect(byId.claude?.name).toBe('Claude Code');
    expect(byId.claude?.vendor).toBe('anthropic');
    expect(byId.claude?.task?.title).toContain('RateLimit-Remaining');
    expect(byId.codex?.activity).toBe('working');
    expect(byId.codex?.zone).toBe('desk');
    expect(byId.codex?.name).toBe('Codex');
    expect(byId.codex?.vendor).toBe('openai');
    expect(byId.codex?.task?.status).toBe('review');
    expect(byId.codex?.primaryAlert).toBe('hop_limit');
    expect(byId.codex?.alerts.map((alert) => alert.kind)).toEqual(['hop_limit', 'cooldown']);
    expect(byId.codex?.alerts.find((alert) => alert.kind === 'hop_limit')?.hopCount).toBe(5);
    expect(byId.gemini?.activity).toBe('working');
    expect(byId.gemini?.zone).toBe('desk');
    expect(byId.gemini?.name).toBe('Gemini CLI');
    expect(byId.gemini?.vendor).toBe('gemini');
    expect(byId.gemini?.memory.some((entry) => entry.key === 'architecture')).toBe(true);
    expect(office.signals.some((signal) => signal.kind === 'message')).toBe(true);
    expect(office.signals.some((signal) => signal.kind === 'wake' && signal.alert)).toBe(true);
    expect(office.signals.some((signal) => signal.kind === 'wake' && signal.status === 'blocked_hop_limit')).toBe(true);
    expect(office.bulletin.length).toBeGreaterThan(0);
    expect(office.zones).toEqual(['desks', 'board', 'switchboard', 'lounge']);
    const json = JSON.stringify(office);
    expect(json).not.toContain(DEMO_TOKENS.claude);
    expect(json).not.toContain(DEMO_TOKENS.codex);
    expect(json).not.toContain(DEMO_TOKENS.gemini);
    expect(json).not.toContain('tokenHash');
    expect(json).not.toContain('wakeSecret');
  });

  it('maps hop, cooldown, budget, and webhook failures, and ignores sent wakes', () => {
    const now = '2026-12-18T01:00:00.000Z';
    const office = deriveOffice(source({
      now,
      bots: [
        bot('hopper'),
        bot('chiller', { circuit: { wakesLastHour: 1, blockedLastHour: 0, cooldownUntil: '2026-12-18T01:00:30.000Z', status: 'idle' } }),
        bot('spender', { circuit: { wakesLastHour: 60, blockedLastHour: 1, cooldownUntil: null, status: 'capped' } }),
        bot('hook'),
        bot('quiet'),
      ],
      wakes: [
        wake('w-sent', 'quiet', 'sent', '2026-12-18T00:50:00.000Z'),
        wake('w-hop', 'hopper', 'blocked_hop_limit', '2026-12-18T00:40:00.000Z', { maxHops: 4 }, 5),
        wake('w-cool', 'chiller', 'blocked_cooldown', '2026-12-18T00:30:00.000Z'),
        wake('w-budget', 'spender', 'blocked_budget', '2026-12-18T00:20:00.000Z'),
        wake('w-fail', 'hook', 'failed', '2026-12-18T00:10:00.000Z', { error: 'timeout' }),
        wake('w-markup', 'hook', 'failed', '2026-12-18T00:09:00.000Z', { error: '<script>alert(1)</script>' }),
      ],
    }));
    const byId = Object.fromEntries(office.bots.map((item) => [item.id, item]));
    expect(byId.hopper?.primaryAlert).toBe('hop_limit');
    expect(byId.hopper?.alerts[0]).toMatchObject({ live: false, hopCount: 5 });
    expect(byId.chiller?.alerts.find((alert) => alert.kind === 'cooldown')?.live).toBe(true);
    expect(byId.spender?.primaryAlert).toBe('budget');
    expect(byId.spender?.alerts[0]?.live).toBe(true);
    expect(byId.hook?.primaryAlert).toBe('webhook_error');
    expect(byId.hook?.alerts[0]?.error).toBe('timeout');
    expect(byId.quiet?.alerts).toEqual([]);
    expect(byId.quiet?.zone).toBe('lounge');
  });

  it('prefers an in-progress claim over review and leaves open, blocked, and done bots in the lounge', () => {
    const office = deriveOffice(source({
      bots: [bot('ada', { name: 'Ada', vendor: 'anthropic' })],
      tasks: [
        task('done', 'ada', 'done', '2026-12-18T00:50:00.000Z', 'Ship the notes'),
        task('review', 'ada', 'review', '2026-12-18T00:40:00.000Z', 'Read the diff'),
        task('active', 'ada', 'in_progress', '2026-12-18T00:10:00.000Z', 'Write the page'),
        task('open', 'ada', 'open', '2026-12-18T00:30:00.000Z', 'File the bug'),
        task('blocked', 'ada', 'blocked', '2026-12-18T00:20:00.000Z', 'Wait on the hook'),
      ],
    }));
    expect(office.bots[0]).toMatchObject({
      activity: 'working',
      zone: 'desk',
      seat: 0,
      task: { id: 'active', title: 'Write the page', status: 'in_progress' },
    });
    const idle = deriveOffice(source({
      bots: [bot('bea')],
      tasks: [
        task('open', 'bea', 'open', '2026-12-18T00:30:00.000Z'),
        task('blocked', 'bea', 'blocked', '2026-12-18T00:20:00.000Z'),
        task('done', 'bea', 'done', '2026-12-18T00:10:00.000Z'),
      ],
    }));
    expect(idle.bots[0]).toMatchObject({ activity: 'idle', zone: 'lounge', task: null });
    expect(idle.bots[0]?.tasks.map((item) => item.status)).toEqual(['open', 'blocked', 'done']);
  });

  it('keeps hostile names and board text as plain JSON strings', () => {
    const memory: MemoryEntry = {
      namespace: 'launch',
      key: 'hero',
      value: 'line\u0000<script>alert(1)</script>',
      valueType: 'text',
      authorId: 'ada',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };
    const office = deriveOffice(source({
      bots: [bot('ada', { name: '\u0001<img src=x onerror=alert(1)>' }), bot('bea')],
      messages: [message('m1', 'ada', 'hello\u0007<script>alert(1)</script>', ['bea']), message('m2', 'bea', 'board only')],
      memory: [memory],
    }));
    expect(office.bots[0]?.name).toBe('<img src=x onerror=alert(1)>');
    expect(office.bots[0]?.posts[0]?.body).toBe('hello<script>alert(1)</script>');
    expect(office.bots[0]?.memory[0]?.preview).toBe('line<script>alert(1)</script>');
    expect(office.signals.some((signal) => signal.label.includes('<script>alert(1)</script>'))).toBe(true);
    expect(plainText('  a\nb  ', 10)).toBe('ab');
    const encoded = JSON.stringify(office);
    expect(encoded.trimStart().startsWith('{')).toBe(true);
    expect(encoded).not.toContain('<!DOCTYPE');
  });

  it('caps signals and rejects a limit outside 1..12', () => {
    const messages = Array.from({ length: 6 }, (_, index) => message(`m${index}`, 'ada', `note ${index}`, ['bea']));
    const wakes = Array.from({ length: 6 }, (_, index) => wake(`w${index}`, 'bea', 'sent', `2026-12-18T00:0${index}:00.000Z`));
    const office = deriveOffice(source({
      bots: [bot('ada'), bot('bea')],
      messages,
      wakes,
    }), { signalLimit: 4 });
    expect(office.signals).toHaveLength(4);
    expect(office.signals.filter((signal) => signal.kind === 'message').length).toBeGreaterThan(0);
    expect(office.signals.filter((signal) => signal.kind === 'wake').length).toBeGreaterThan(0);
    expect(() => deriveOffice(source(), { signalLimit: 0 })).toThrow(/signalLimit/);
    expect(parseOfficeSignalLimit(undefined)).toEqual({ ok: true });
    expect(parseOfficeSignalLimit('8')).toEqual({ ok: true, signalLimit: 8 });
    expect(parseOfficeSignalLimit('13').ok).toBe(false);
    expect(parseOfficeSignalLimit('0').ok).toBe(false);
    expect(parseOfficeSignalLimit(['8']).ok).toBe(false);
  });

  it('serves /api/office as JSON and refuses a bad signal limit', async () => {
    const store = new Store(':memory:');
    stores.push(store);
    const token = 'office-token-value';
    const secret = 'office-wake-secret';
    store.upsertBot({
      id: 'xss-bot',
      name: '<script>alert(1)</script>',
      vendor: 'grok',
      tokenHash: hashToken(token),
      wakeMode: 'webhook',
      wakeUrl: null,
      wakeSecret: secret,
      wakeAuthorization: null,
      email: null,
    });
    const now = '2026-12-18T00:00:00.000Z';
    store.insertTask({
      id: 'task-xss',
      title: '<img src=x onerror=alert(1)>',
      description: 'desc',
      priority: 'high',
      assigneeId: 'xss-bot',
      creatorId: 'xss-bot',
      tags: [],
      createdAt: now,
    });
    store.updateTask('task-xss', { status: 'in_progress', updatedAt: now });
    store.insertMessage({
      id: 'msg-xss',
      channel: 'general',
      authorId: 'xss-bot',
      body: 'hello\u0007<script>alert(1)</script>',
      mentions: [],
      tags: [],
      replyTo: null,
      hopCount: 1,
      createdAt: now,
    });
    store.insertWake({
      id: 'wake-xss',
      botId: 'xss-bot',
      eventId: 'wake-xss',
      reason: 'assignment',
      status: 'failed',
      hopCount: 1,
      detail: { error: 'timeout' },
      createdAt: now,
    });
    const board = new Switchboard({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1',
      demo: false,
    });
    const handle = createApp(board, store, { host: '127.0.0.1', port: 0, adminToken: 'admin-office', demo: false });
    handles.push(handle);
    const port = await listen(handle, { host: '127.0.0.1', port: 0, adminToken: 'admin-office', demo: false });
    const response = await fetch(`http://127.0.0.1:${port}/api/office`);
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(text.trimStart().startsWith('{')).toBe(true);
    expect(text).not.toContain(token);
    expect(text).not.toContain(secret);
    expect(text).not.toContain('tokenHash');
    const body = JSON.parse(text) as { bots: { name: string; activity: string; task: { title: string } | null; primaryAlert: string | null }[]; bulletin: { body: string }[] };
    expect(body.bots[0]?.name).toBe('<script>alert(1)</script>');
    expect(body.bots[0]?.activity).toBe('working');
    expect(body.bots[0]?.task?.title).toBe('<img src=x onerror=alert(1)>');
    expect(body.bots[0]?.primaryAlert).toBe('webhook_error');
    expect(body.bulletin[0]?.body).toBe('hello<script>alert(1)</script>');
    expect((await fetch(`http://127.0.0.1:${port}/api/office?signalLimit=99`)).status).toBe(400);
    expect((await fetch(`http://127.0.0.1:${port}/api/office?signalLimit=nope`)).status).toBe(400);

    const page = await fetch(`http://127.0.0.1:${port}/`);
    const html = await page.text();
    expect(html).toContain('/office.js');
    expect(html).not.toContain('<script>');
    const script = await (await fetch(`http://127.0.0.1:${port}/office.js`)).text();
    expect(script).toContain('fillText');
    expect(script).toContain('textContent');
  });

  it('keeps the dashboard scripts free of HTML injection sinks', () => {
    const banned = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function'];
    for (const name of ['public/dashboard.js', 'public/office.js', 'public/office3d.js', 'public/office3d-math.js', 'public/index.html']) {
      const file = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
      for (const token of banned) expect(file.includes(token), `${name} ${token}`).toBe(false);
    }
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    expect(html).toContain('<script src="/office.js"></script>');
    expect(html).toContain('data-i18n="legendIdle"');
    const dashboard = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(dashboard).toContain('zoneLounge');
    expect(dashboard).toContain('虛擬辦公室');
    expect(dashboard).toContain('茶水間');
    expect(dashboard).toContain('公佈欄');
    expect(dashboard).toContain('交換機');
    expect(dashboard).toContain('新增 Bot');
    expect(dashboard).toContain('已複製');
    expect(dashboard).toContain('Orca Bots');
    expect(dashboard).toContain('Gemini CLI (Gemini Agent)');
    expect(dashboard).toContain('Gemini CLI（Gemini 代理）');
    expect(dashboard).toContain('openConnect');
    expect(html).toContain('id="add-bot"');
    expect(html).toContain('role="dialog"');
    const office = readFileSync(new URL('../public/office.js', import.meta.url), 'utf8');
    expect(office).toContain("orca: 'v-orca'");
    expect(office).toContain("gemini: 'v-gemini'");
    expect(office).toContain('#2ee6f0');
    expect(office).toContain('#ff7a45');
    expect(office).toContain('#c9a4ff');
    expect(office).toContain('#4285F4');
    expect(office).toContain('openConnect');
    const css = readFileSync(new URL('../public/dashboard.css', import.meta.url), 'utf8');
    expect(css).toContain('.v-orca');
    expect(css).toContain('.v-openclaw');
    expect(css).toContain('.v-hermes');
    expect(css).toContain('.v-gemini');
  });

  it('keeps orca, openclaw, hermes, and gemini as their own office vendors', () => {
    const office = deriveOffice(source({
      bots: [
        bot('orca-1', { name: 'Orca', vendor: 'orca' }),
        bot('claw-1', { name: 'Claw', vendor: 'openclaw' }),
        bot('hermes-1', { name: 'Hermes', vendor: 'hermes' }),
        bot('gemini-1', { name: 'Gemini', vendor: 'gemini' }),
        bot('legacy', { vendor: 'custom' }),
      ],
    }));
    expect(office.bots.map((item) => item.vendor)).toEqual(['orca', 'openclaw', 'hermes', 'gemini', 'custom']);
    const unknown = deriveOffice(source({
      bots: [bot('mystery', { vendor: 'not-a-vendor' as 'custom' })],
    }));
    expect(unknown.bots[0]?.vendor).toBe('custom');
  });
});
