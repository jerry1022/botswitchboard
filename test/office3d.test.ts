import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { deriveOffice3D, mapOffice3DStatus, type Office3DSource } from '../src/office3d.js';
import { DEMO_TOKENS, seedDemo } from '../src/seed.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT, type Approval, type BotPublic, type Message, type Task, type WakeEvent } from '../src/types.js';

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
    trustLevel: 'cloud',
    lastSeenAt: null,
    enabled: true,
    paused: false,
    pausedReason: null,
    pausedAt: null,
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

function wake(id: string, botId: string, status: WakeEvent['status'], createdAt: string, reason: WakeEvent['reason'] = 'mention'): WakeEvent {
  return { id, botId, eventId: id, reason, status, hopCount: 1, detail: null, createdAt };
}

function approval(id: string, botId: string, status: Approval['status'] = 'pending'): Approval {
  return {
    id,
    botId,
    action: 'release',
    summary: 'Ship it',
    details: null,
    status,
    decisionNote: null,
    decidedBy: null,
    createdAt: '2026-12-18T00:50:00.000Z',
    decidedAt: null,
  };
}

function source(patch: Partial<Office3DSource> = {}): Office3DSource {
  return {
    now: '2026-12-18T01:00:00.000Z',
    demo: false,
    bots: [],
    messages: [],
    tasks: [],
    memory: [],
    wakes: [],
    approvals: [],
    channels: [],
    killSwitchPaused: false,
    ...patch,
  };
}

function loadMath() {
  const sandbox: { BotOffice3DMath?: Record<string, Function> } = {};
  const code = readFileSync(new URL('../public/office3d-math.js', import.meta.url), 'utf8');
  runInNewContext(`${code}\nthis.BotOffice3DMath = BotOffice3DMath;`, sandbox);
  if (!sandbox.BotOffice3DMath) throw new Error('math module missing');
  return sandbox.BotOffice3DMath as {
    createCamera: (preset?: string) => { yaw: number; pitch: number; distance: number; targetX: number; targetY: number; targetZ: number; fov: number };
    zoomCamera: (camera: ReturnType<typeof loadMath> extends { createCamera: (...args: never[]) => infer C } ? C : never, factor: number) => { distance: number };
    orbitCamera: (camera: { yaw: number; pitch: number }, yaw: number, pitch: number) => { yaw: number; pitch: number };
    panCamera: (camera: { targetX: number; targetZ: number }, dx: number, dy: number, height: number) => { targetX: number; targetZ: number };
    project: (camera: unknown, point: { x: number; y: number; z: number }, view: { width: number; height: number }) => { x: number; y: number; z: number; visible: boolean; scale: number };
    layoutDesks: (count: number) => { desks: { x: number; z: number; empty: boolean }[]; empty: boolean; floor: number };
    arcPoint: (from: { x: number; y: number; z: number }, hub: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, t: number) => { x: number; y: number; z: number };
    hitTest: (points: { id: string; x: number; y: number; radius?: number; visible?: boolean }[], x: number, y: number, radius: number) => { id: string } | null;
    pinchScale: (start: number, current: number) => number;
    presetCamera: (name: string) => { pitch: number; distance: number };
    MIN_DISTANCE: number;
    MAX_DISTANCE: number;
  };
}

describe('3D office state mapping', () => {
  it('maps demo bots from live pause, approval, task, and last-seen state', async () => {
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
    const overview = board.overview();
    const office = deriveOffice3D({
      now: overview.now,
      demo: overview.demo,
      bots: overview.bots,
      messages: overview.messages,
      tasks: overview.tasks,
      memory: overview.memory,
      wakes: overview.wakes,
      approvals: overview.approvals,
      channels: overview.channels,
      killSwitchPaused: overview.killSwitch.wakesPaused,
    });
    const byId = Object.fromEntries(office.bots.map((item) => [item.id, item]));
    expect(office.bots.map((item) => item.id).sort()).toEqual(['claude', 'codex', 'gemini']);
    expect(byId.claude?.status).toBe('working');
    expect(byId.codex?.status).toBe('waiting');
    expect(byId.codex?.waitingApproval).toBe(true);
    expect(byId.codex?.pendingApprovals).toBe(1);
    expect(byId.gemini?.status).toBe('working');
    expect(office.pendingApprovals).toBe(1);
    expect(office.signals.length).toBeGreaterThan(0);
    expect(office.channels.length).toBeGreaterThan(0);
    const json = JSON.stringify(office);
    expect(json).not.toContain(DEMO_TOKENS.claude);
    expect(json).not.toContain('tokenHash');
    expect(json).not.toContain('wakeSecret');
  });

  it('prefers pause, then waiting, then working, then recent activity', () => {
    const now = '2026-12-18T01:00:00.000Z';
    const nowMs = Date.parse(now);
    expect(mapOffice3DStatus(bot('a', { paused: true, lastSeenAt: now }), {
      nowMs, killSwitchPaused: false, waitingApproval: true, working: true, recentlyWoken: true,
    })).toBe('paused');
    expect(mapOffice3DStatus(bot('b', { lastSeenAt: now }), {
      nowMs, killSwitchPaused: true, waitingApproval: false, working: true, recentlyWoken: false,
    })).toBe('paused');
    expect(mapOffice3DStatus(bot('c', { lastSeenAt: now }), {
      nowMs, killSwitchPaused: false, waitingApproval: true, working: true, recentlyWoken: false,
    })).toBe('waiting');
    expect(mapOffice3DStatus(bot('d', { lastSeenAt: now }), {
      nowMs, killSwitchPaused: false, waitingApproval: false, working: true, recentlyWoken: false,
    })).toBe('working');
    expect(mapOffice3DStatus(bot('e', { lastSeenAt: '2026-12-18T00:58:00.000Z' }), {
      nowMs, killSwitchPaused: false, waitingApproval: false, working: false, recentlyWoken: false,
    })).toBe('online');
    expect(mapOffice3DStatus(bot('f', { lastSeenAt: '2026-12-18T00:10:00.000Z' }), {
      nowMs, killSwitchPaused: false, waitingApproval: false, working: false, recentlyWoken: false,
    })).toBe('idle');
    expect(mapOffice3DStatus(bot('g'), {
      nowMs, killSwitchPaused: false, waitingApproval: false, working: false, recentlyWoken: false,
    })).toBe('offline');

    const office = deriveOffice3D(source({
      now,
      bots: [
        bot('paused-bot', { paused: true, pausedReason: 'dashboard', lastSeenAt: now }),
        bot('waiter', { lastSeenAt: now }),
        bot('worker', { lastSeenAt: now }),
        bot('ghost'),
      ],
      tasks: [task('t1', 'worker', 'in_progress', now, 'Write the page')],
      approvals: [approval('ap1', 'waiter')],
      messages: [message('m1', 'worker', 'hello<script>alert(1)</script>', ['waiter'])],
      wakes: [wake('w1', 'waiter', 'sent', '2026-12-18T00:59:00.000Z', 'handoff')],
      channels: ['launch'],
    }));
    const byId = Object.fromEntries(office.bots.map((item) => [item.id, item]));
    expect(byId['paused-bot']?.status).toBe('paused');
    expect(byId['paused-bot']?.botPaused).toBe(true);
    expect(byId.waiter?.status).toBe('waiting');
    expect(byId.worker?.status).toBe('working');
    expect(byId.worker?.taskTitle).toBe('Write the page');
    expect(byId.worker?.posts[0]?.body).toBe('hello<script>alert(1)</script>');
    expect(byId.ghost?.status).toBe('offline');
    expect(office.signals.some((signal) => signal.kind === 'handoff' || signal.kind === 'message')).toBe(true);
  });

  it('keeps an empty roster empty and does not invent bots', () => {
    const office = deriveOffice3D(source());
    expect(office.bots).toEqual([]);
    expect(office.signals).toEqual([]);
    expect(office.pendingApprovals).toBe(0);
  });
});

describe('3D office camera math', () => {
  it('zooms, orbits, pans, projects, layouts, and hit-tests', () => {
    const math = loadMath();
    const camera = math.createCamera('overview');
    const zoomedIn = math.zoomCamera(camera, 1.5);
    const zoomedOut = math.zoomCamera(camera, 0.5);
    expect(zoomedIn.distance).toBeLessThan(camera.distance);
    expect(zoomedOut.distance).toBeGreaterThan(camera.distance);
    expect(math.zoomCamera(camera, 100).distance).toBe(math.MIN_DISTANCE);
    expect(math.zoomCamera(camera, 0.01).distance).toBe(math.MAX_DISTANCE);
    const orbited = math.orbitCamera(camera, 0.4, 0.2);
    expect(orbited.yaw).toBeCloseTo(camera.yaw + 0.4);
    expect(orbited.pitch).toBeGreaterThan(camera.pitch);
    const panned = math.panCamera(camera, 40, 10, 600);
    expect(panned.targetX !== camera.targetX || panned.targetZ !== camera.targetZ).toBe(true);
    const view = { width: 800, height: 450 };
    const origin = math.project(camera, { x: 0, y: 0.7, z: 0 }, view);
    expect(origin.visible).toBe(true);
    expect(origin.x).toBeGreaterThan(200);
    expect(origin.x).toBeLessThan(600);
    const closer = math.project(math.zoomCamera(camera, 1.8), { x: 0, y: 0.7, z: 0 }, view);
    expect(closer.scale).toBeGreaterThan(origin.scale);
    expect(math.layoutDesks(0).empty).toBe(true);
    expect(math.layoutDesks(0).desks).toHaveLength(4);
    expect(math.layoutDesks(3).desks).toHaveLength(3);
    expect(math.layoutDesks(20).desks).toHaveLength(20);
    expect(math.layoutDesks(24).floor).toBeGreaterThan(16);
    const mid = math.arcPoint({ x: -4, y: 1, z: 0 }, { x: 0, y: 1.7, z: 0 }, { x: 4, y: 1, z: 0 }, 0.5);
    expect(mid.y).toBeGreaterThan(1.2);
    expect(math.hitTest([{ id: 'claude', x: 100, y: 80, radius: 20 }], 108, 84, 20)?.id).toBe('claude');
    expect(math.hitTest([{ id: 'claude', x: 100, y: 80, radius: 8 }], 140, 80, 8)).toBeNull();
    expect(math.pinchScale(100, 150)).toBeCloseTo(1.5);
    expect(math.presetCamera('topdown').pitch).toBeGreaterThan(math.presetCamera('overview').pitch);
    const top = math.project(math.presetCamera('topdown'), { x: 0, y: 0.2, z: 0 }, view);
    expect(top.visible).toBe(true);
    expect(top.x).toBeGreaterThan(300);
    expect(top.x).toBeLessThan(500);
    expect(top.y).toBeGreaterThan(140);
    expect(top.y).toBeLessThan(310);
  });
});

describe('3D office dashboard serving', () => {
  it('serves /api/office3d and the canvas scripts under the existing CSP', { timeout: 45000 }, async () => {
    const store = new Store(':memory:');
    stores.push(store);
    store.upsertBot({
      id: 'xss-bot',
      name: '<script>alert(1)</script>',
      vendor: 'grok',
      tokenHash: hashToken('office3d-token'),
      wakeMode: 'poll',
      wakeUrl: null,
      wakeSecret: 'office3d-secret',
      wakeAuthorization: null,
      email: null,
    });
    const board = new Switchboard({
      store,
      circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false,
      publicUrl: 'http://127.0.0.1',
      demo: false,
    });
    const handle = createApp(board, store, { host: '127.0.0.1', port: 0, adminToken: 'admin-office3d', demo: false });
    handles.push(handle);
    const port = await listen(handle, { host: '127.0.0.1', port: 0, adminToken: 'admin-office3d', demo: false });
    const response = await fetch(`http://127.0.0.1:${port}/api/office3d`);
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(response.headers.get('content-security-policy')).not.toContain('unsafe-eval');
    expect(text).not.toContain('office3d-token');
    expect(text).not.toContain('office3d-secret');
    const body = JSON.parse(text) as { bots: { name: string; status: string }[] };
    expect(body.bots[0]?.name).toBe('<script>alert(1)</script>');
    expect(body.bots[0]?.status).toBe('offline');

    const page = await fetch(`http://127.0.0.1:${port}/`);
    const html = await page.text();
    expect(html).toContain('/office3d.js');
    expect(html).toContain('/office3d-math.js');
    expect(html).toContain('3D Office');
    expect(html).not.toContain('<script>');
    expect((await fetch(`http://127.0.0.1:${port}/office3d.js`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/office3d-math.js`)).status).toBe(200);
    const three = await fetch(`http://127.0.0.1:${port}/three.module.js`);
    const core = await fetch(`http://127.0.0.1:${port}/three.core.js`);
    expect(three.status).toBe(200);
    expect(core.status).toBe(200);
    expect(await three.text()).toContain("from './three.core.js'");
    expect(await core.text()).toContain("const REVISION = '188'");
    const legacyModule = await fetch(`http://127.0.0.1:${port}/three.module.min.js`);
    const legacyCore = await fetch(`http://127.0.0.1:${port}/three.core.min.js`);
    expect(legacyModule.status).toBe(200);
    expect(legacyCore.status).toBe(200);
    await legacyModule.arrayBuffer();
    await legacyCore.arrayBuffer();
  });

  it('keeps 3D office scripts free of HTML injection sinks', () => {
    const banned = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function'];
    for (const name of ['public/office3d.js', 'public/office3d-math.js', 'public/dashboard.js', 'public/index.html']) {
      const file = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
      for (const token of banned) expect(file.includes(token), `${name} ${token}`).toBe(false);
    }
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    expect(html).toContain('data-i18n="viewOffice3d"');
    expect(html).toContain('id="office3d-zoom-in"');
    expect(html).toContain('id="office3d-reset"');
    const dashboard = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(dashboard).toContain('3D 辦公室');
    expect(dashboard).toContain('重設視角');
    expect(dashboard).toContain('/api/office3d');
    const script = readFileSync(new URL('../public/office3d.js', import.meta.url), 'utf8');
    expect(script).toContain('fillText');
    expect(script).toContain('textContent');
    expect(script).toContain('pinchScale');
  });
});
