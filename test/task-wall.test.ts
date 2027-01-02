import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const clients: Client[] = [];
const dirs: string[] = [];

afterEach(async () => {
  while (clients.length) {
    const client = clients.pop();
    if (client) await client.close().catch(() => undefined);
  }
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function addBot(store: Store, id: string, token: string) {
  store.upsertBot({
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

async function boot() {
  const store = new Store(':memory:');
  stores.push(store);
  addBot(store, 'writer', 'token-writer-wall');
  addBot(store, 'reader', 'token-reader-wall');
  addBot(store, 'outsider', 'token-outsider-wall');
  addBot(store, 'claimer', 'token-claimer-wall');
  const board = new Switchboard({
    store,
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 0 },
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1',
    demo: false,
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-wall',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-wall',
    demo: false,
  });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'botswitchboard-task-wall-test', version: '0.0.1' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  clients.push(client);
  return client;
}

function toolText(result: unknown): string {
  const content = (result as { content?: { type?: string; text?: string }[] }).content ?? [];
  return content.map((block) => block.text ?? '').join('\n');
}

function restrictSecrets(board: Switchboard) {
  return board.setChannelAccess('secrets', {
    mode: 'restricted',
    members: [
      { botId: 'writer', access: 'write' },
      { botId: 'reader', access: 'read' },
    ],
  });
}

describe('task wall store', () => {
  it('migrates a version 10 database and creates board_tasks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-wall-'));
    dirs.push(dir);
    const path = join(dir, 'legacy.sqlite');
    const legacy = new DatabaseSync(path);
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO schema_meta (key, value) VALUES ('version', '10');
      CREATE TABLE bots (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        vendor TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        wake_mode TEXT NOT NULL,
        wake_url TEXT,
        wake_secret TEXT,
        wake_authorization TEXT,
        email TEXT,
        created_at TEXT NOT NULL,
        last_seen_at TEXT,
        enabled INTEGER NOT NULL DEFAULT 1
      );
    `);
    legacy.close();

    const store = new Store(path);
    stores.push(store);
    const version = new DatabaseSync(path);
    const row = version.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get() as { value: string };
    expect(row.value).toBe('15');
    const table = version.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'board_tasks'`).get() as
      | { name: string }
      | undefined;
    expect(table?.name).toBe('board_tasks');
    version.close();
  });

  it('lets only one atomic claim succeed', () => {
    const store = new Store(':memory:');
    stores.push(store);
    addBot(store, 'writer', 'token-writer-wall');
    addBot(store, 'claimer', 'token-claimer-wall');
    const created = store.insertBoardTask({
      id: 'btask_race',
      title: 'Race me',
      description: '',
      channel: 'general',
      priority: 'high',
      tags: ['race'],
      createdBy: 'writer',
      createdAt: new Date().toISOString(),
    });
    const first = store.claimBoardTask(created.id, 'writer', new Date().toISOString());
    const second = store.claimBoardTask(created.id, 'claimer', new Date().toISOString());
    expect(first?.claimedBy).toBe('writer');
    expect(first?.status).toBe('claimed');
    expect(second).toBeNull();
    expect(store.getBoardTask(created.id)?.claimedBy).toBe('writer');
  });
});

describe('task wall service rules', () => {
  it('hides restricted-channel tasks from bots without access', async () => {
    const { board } = await boot();
    restrictSecrets(board);
    const task = await board.createBoardTask('writer', {
      title: 'classified wall item',
      description: 'secret-token-material',
      channel: 'secrets',
      tags: ['hidden'],
    });
    const outsiderList = await board.listBoardTasks('outsider', {});
    expect(outsiderList.map((item) => item.id)).not.toContain(task.id);
    expect(JSON.stringify(outsiderList)).not.toContain('classified wall item');
    expect(JSON.stringify(outsiderList)).not.toContain('secret-token-material');
    await expect(board.getBoardTask('outsider', task.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(board.claimBoardTask('outsider', task.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(board.claimBoardTask('reader', task.id)).rejects.toMatchObject({ code: 'forbidden' });
    const visible = await board.listBoardTasks('writer', { channel: 'secrets' });
    expect(visible.map((item) => item.id)).toContain(task.id);
  });

  it('blocks paused bots and the kill switch from claiming or completing', async () => {
    const { board, store } = await boot();
    const task = await board.createBoardTask('writer', { title: 'Pause gate', channel: 'general' });
    store.setBotPause('claimer', true, 'hold', new Date().toISOString());
    await expect(board.claimBoardTask('claimer', task.id)).rejects.toMatchObject({ code: 'paused', httpStatus: 403 });
    store.setBotPause('claimer', false, null, null);
    const claimed = await board.claimBoardTask('claimer', task.id);
    expect(claimed.status).toBe('claimed');
    board.setKillSwitch({ paused: true, reason: 'stop' });
    await expect(board.updateBoardTask('claimer', { taskId: task.id, status: 'done' })).rejects.toMatchObject({
      code: 'paused',
    });
    board.setKillSwitch({ paused: false });
    const done = await board.updateBoardTask('claimer', {
      taskId: task.id,
      status: 'done',
      resultSummary: 'finished',
    });
    expect(done.status).toBe('done');
    expect(done.resultSummary).toBe('finished');
  });

  it('returns a conflict when two bots race to claim the same open task', async () => {
    const { board } = await boot();
    const task = await board.createBoardTask('writer', { title: 'Only one winner' });
    const results = await Promise.allSettled([
      board.claimBoardTask('writer', task.id),
      board.claimBoardTask('claimer', task.id),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'conflict', httpStatus: 409 });
    const saved = await board.getBoardTask(null, task.id);
    expect(saved.status).toBe('claimed');
    expect(['writer', 'claimer']).toContain(saved.claimedBy);
  });
});

describe('task wall mcp, rest, and audit', () => {
  it('executes a local patrol against the actual MCP task owner',async()=>{
    const {base,board}=await boot();
    const {id}=await board.createBoardTask('writer',{title:'Patrol'});
    await board.claimBoardTask('writer',id);
    const {patrol}=await import(new URL('../bin/night.js',import.meta.url).href);
    const oldUrl=process.env.BSB_PATROL_URL,oldToken=process.env.BSB_PATROL_TOKEN,oldCode=process.exitCode;
    const oldPreview=process.env.BSB_PATROL_PREVIEW;
    try{
      process.env.BSB_PATROL_TOKEN='token-writer-wall';
      process.env.BSB_PATROL_URL=base+'/mcp';
      delete process.env.BSB_PATROL_PREVIEW;
      const result=await patrol([id,'1','--','node'],()=>({passed:true,commit:'abc',stdoutHash:'xyz',unchanged:true}),
        ()=>'abc',()=>({commit:'abc'}));
      expect(result.runs).toHaveLength(1);
      expect((await board.getBoardTask('writer',id)).status).toBe('done');
    }finally{
      process.exitCode=oldCode;
      for(const [key,value] of Object.entries({BSB_PATROL_URL:oldUrl,BSB_PATROL_TOKEN:oldToken,BSB_PATROL_PREVIEW:oldPreview})){
        if(value===undefined)delete process.env[key];else process.env[key]=value;
      }
    }
  });

  it('exposes MCP tools, REST admin writes, and signed audit rows', async () => {
    const { base, store } = await boot();
    const writer = await connect(base, 'token-writer-wall');
    const claimer = await connect(base, 'token-claimer-wall');
    const outsider = await connect(base, 'token-outsider-wall');

    const listedTools = await writer.listTools();
    const names = listedTools.tools.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(['board_tasks_list', 'board_task_create', 'board_task_claim', 'board_task_update']));
    for (const name of ['board_tasks_list', 'board_task_create', 'board_task_claim', 'board_task_update']) {
      const tool = listedTools.tools.find((item) => item.name === name);
      expect(tool?.annotations).toEqual(
        expect.objectContaining({
          readOnlyHint: expect.any(Boolean),
          destructiveHint: expect.any(Boolean),
          idempotentHint: expect.any(Boolean),
          openWorldHint: expect.any(Boolean),
        }),
      );
    }

    const created = await writer.callTool({
      name: 'board_task_create',
      arguments: { title: 'Ship the wall', description: 'bots can claim', tags: ['wall'], priority: 'urgent' },
    });
    expect(toolText(created)).toContain('Ship the wall');
    const createdId = toolText(created).match(/btask_[A-Za-z0-9_-]+/)?.[0];
    expect(createdId).toBeTruthy();

    const listed = await claimer.callTool({ name: 'board_tasks_list', arguments: { status: 'open', tag: 'wall' } });
    expect(toolText(listed)).toContain('Ship the wall');

    const claimed = await claimer.callTool({ name: 'board_task_claim', arguments: { task_id: createdId } });
    expect(toolText(claimed)).toContain('claimed');
    const lost = await writer.callTool({ name: 'board_task_claim', arguments: { task_id: createdId } });
    expect((lost as { isError?: boolean }).isError).toBe(true);
    expect(toolText(lost).toLowerCase()).toContain('no longer open');

    const stolen = await writer.callTool({
      name: 'board_task_update',
      arguments: { task_id: createdId, status: 'done', result_summary: 'nope' },
    });
    expect((stolen as { isError?: boolean }).isError).toBe(true);

    const progressed = await claimer.callTool({
      name: 'board_task_update',
      arguments: { task_id: createdId, status: 'in_progress', result_summary: 'working' },
    });
    expect(toolText(progressed)).toContain('in_progress');

    const inject = await claimer.callTool({
      name: 'board_tasks_list',
      arguments: { tag: `%' OR 1=1 --` },
    });
    expect((inject as { isError?: boolean }).isError).toBe(true);

    const restList = await fetch(`${base}/api/board-tasks?status=in_progress`);
    expect(restList.status).toBe(200);
    const restBody = (await restList.json()) as { tasks: Array<{ id: string; title: string }> };
    expect(restBody.tasks.some((task) => task.title === 'Ship the wall')).toBe(true);

    const unauthorized = await fetch(`${base}/api/admin/board-tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'no token' }),
    });
    expect(unauthorized.status).toBe(401);

    const extra = await fetch(`${base}/api/admin/board-tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-wall' },
      body: JSON.stringify({ title: 'Human task', extra: true }),
    });
    expect(extra.status).toBe(400);

    const posted = await fetch(`${base}/api/admin/board-tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-wall' },
      body: JSON.stringify({ title: 'Human task', channel: 'general', priority: 'low', tags: ['human'] }),
    });
    expect(posted.status).toBe(201);
    const postedBody = (await posted.json()) as { task: { id: string; createdBy: string } };
    expect(postedBody.task.createdBy).toBe('admin');

    const assigned = await fetch(`${base}/api/admin/board-tasks/${postedBody.task.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-wall' },
      body: JSON.stringify({ action: 'assign', claimed_by: 'claimer' }),
    });
    expect(assigned.status).toBe(200);
    const assignedBody = (await assigned.json()) as { task: { claimedBy: string; status: string } };
    expect(assignedBody.task.claimedBy).toBe('claimer');
    expect(assignedBody.task.status).toBe('claimed');

    const canceled = await fetch(`${base}/api/admin/board-tasks/${postedBody.task.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-wall' },
      body: JSON.stringify({ action: 'cancel' }),
    });
    expect(canceled.status).toBe(200);

    const oversized = await fetch(`${base}/api/admin/board-tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-wall' },
      body: JSON.stringify({ title: 'x'.repeat(300_000) }),
    });
    expect(oversized.status).toBe(413);

    restrictViaAdmin: {
      const restricted = await fetch(`${base}/api/admin/channels/secrets`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-wall' },
        body: JSON.stringify({
          mode: 'restricted',
          members: [{ botId: 'writer', access: 'write' }],
        }),
      });
      expect(restricted.status).toBe(200);
    }
    await writer.callTool({
      name: 'board_task_create',
      arguments: { title: 'secret wall', channel: 'secrets' },
    });
    const hidden = await outsider.callTool({ name: 'board_tasks_list', arguments: { channel: 'secrets' } });
    expect(toolText(hidden)).not.toContain('secret wall');

    const audit = store.listAudit({ eventType: 'board_task_claim', botId: null, since: null, until: null, limit: 20, offset: 0 });
    expect(audit.events.some((event) => event.eventType === 'board_task_claim' && event.outcome === 'ok')).toBe(true);
    expect(store.verifyAudit().ok).toBe(true);
    const adminAudit = store.listAudit({
      eventType: 'board_task_admin',
      botId: null,
      since: null,
      until: null,
      limit: 20,
      offset: 0,
    });
    expect(adminAudit.events.length).toBeGreaterThan(0);
  });
});

describe('Task Wall routing', () => {
  function fixture() {
    let now = Date.parse('2026-01-01T00:00:00Z');
    const store = new Store(':memory:');
    stores.push(store);
    for (const id of ['writer', 'reader', 'outsider']) addBot(store, id, 'route-' + id);
    const board = new Switchboard({
      store, clock: () => new Date(now), circuit: DEFAULT_CIRCUIT,
      allowPrivateWebhooks: false, publicUrl: 'http://127.0.0.1',
    });
    return { board, store, tick: (seconds: number) => { now += seconds * 1000; } };
  }

  const pool = [{ id: 'reader', skills: [] }, { id: 'writer', skills: ['API'] }];

  it('hands off a repeated failure with decisions, then holds unrouted work',async()=>{
    const {board,store}=fixture();
    const {id}=await board.createBoardTask('writer',{title:'Retry',tags:['api']});
    await board.routeBoardTask(id,{minutes:4,pool});
    const input={taskId:id,failure:'test.timeout',checkpoint:{progress:'timed out',next:'review',decisions:['reuse DB'],tests:['test A']}};
    for(let i=0;i<3;i++)await board.updateBoardTask('writer',input);
    const [task]=await board.listBoardTasks('reader',{claimedBy:'me'});
    expect(task).toMatchObject({id,resume:{decisions:['reuse DB']},priorFailures:[{code:'test.timeout',attempts:3}]});
    const other=await board.createBoardTask('writer',{title:'Manual'});
    await board.claimBoardTask('writer',other.id);
    for(let i=0;i<3;i++)await board.updateBoardTask('writer',{...input,taskId:other.id});
    expect(store.rescue.held(other.id)).toBe(true);
  });

  it('moves a checkpoint on reported quota only inside the configured route and records model spend', async()=>{
    const {board,store}=fixture();
    const {id}=await board.createBoardTask('writer',{title:'Model routing',tags:['api']});
    const progress={taskId:id,unavailable:'quota' as const,checkpoint:{progress:'Saved',next:'Run tests'}};
    await board.routeBoardTask(id,{minutes:4,pool});
    await expect(board.updateBoardTask('writer',{taskId:id,unavailable:'quota'})).rejects.toMatchObject({code:'invalid_input'});
    store.setKillSwitch(true,'hold',null);
    await expect(board.updateBoardTask('writer',progress)).rejects.toMatchObject({code:'paused'});
    store.setKillSwitch(false,null,null);
    const next=await board.updateBoardTask('writer',{...progress,usage:{event_id:'e',model:'a/one',input_tokens:900,output_tokens:100,estimated:false,usd:0.005}});
    expect(next.claimedBy).toBe('reader');
    expect((await board.listBoardTasks('reader',{claimedBy:'me'}))[0].resume?.next).toBe('Run tests');
    expect(store.studio.report('2026-01-01','').models[0]).toMatchObject({bot:'writer',model:'a/one',tokens:1000,perMillion:5});
    expect(store.studio.report('2026-01-01','other').models).toHaveLength(0);
    await board.updateBoardTask('reader',{...progress,unavailable:'outage'});
    expect(store.taskHistory(id).at(-1)?.reason).toBe('manual_review');
  });

  it('renews on progress, honors pause, transfers once and rejects stale writes', async () => {
    const { board, store, tick } = fixture();
    const { id } = await board.createBoardTask('writer', { title: 'Review', tags: ['api'] });
    const task = await board.routeBoardTask(id, { minutes: 1, pool });
    expect(task.claimedBy).toBe('writer');
    await expect(board.routeBoardTask(id, { minutes: 1, pool })).rejects.toMatchObject({ code: 'conflict' });
    tick(45);
    await board.updateBoardTask('writer', { taskId: id, status: 'in_progress', resultSummary: 'Step 1' });
    tick(30);
    await board.sweepTaskRoutes();
    expect(store.getBoardTask(id)?.claimedBy).toBe('writer');
    store.setKillSwitch(true, 'hold', task.updatedAt);
    tick(40);
    await board.sweepTaskRoutes();
    expect(store.getBoardTask(id)?.claimedBy).toBe('writer');
    store.setKillSwitch(false, null, null);
    await board.sweepTaskRoutes();
    expect(store.getBoardTask(id)).toMatchObject({ claimedBy: 'reader', resultSummary: 'Step 1' });
    expect((await board.listBoardTasks('reader', {claimedBy:'me'}))[0]).toMatchObject({resume:{progress:'Step 1'}});
    await expect(board.updateBoardTask('writer', { taskId: id, status: 'done' })).rejects.toMatchObject({ code: 'forbidden' });
    tick(61);
    await board.sweepTaskRoutes();
    await board.sweepTaskRoutes();
    expect(store.taskHistory(id).map(row => row.reason)).toEqual(['created', 'routed', 'updated', 'failover', 'manual_review']);
    expect((await board.listBoardTasks('reader', {}))[0]).toMatchObject({ needsReview: true });
  });

  it('breaks ties by load, checks channel access and stops on completion', async () => {
    const { board, store } = fixture();
    await restrictSecrets(board);
    const first = await board.createBoardTask('writer', { title: 'Private', channel: 'secrets' });
    const second = await board.createBoardTask('writer', { title: 'Public' });
    expect((await board.routeBoardTask(first.id, { minutes: 1, pool })).claimedBy).toBe('writer');
    expect((await board.routeBoardTask(second.id, { minutes: 1, pool: [...pool].reverse() })).claimedBy).toBe('reader');
    await board.updateBoardTask('reader', { taskId: second.id, status: 'done' });
    await board.adminUpdateBoardTask(first.id, { action: 'release' });
    expect(store.routeStates([first.id, second.id])).toHaveLength(0);
  });

  it('requires admin, returns timeline and hides the candidate pool', async () => {
    const { board, base } = await boot();
    const { id } = await board.createBoardTask('writer', { title: 'Test' });
    const url = base + '/api/admin/board-tasks/' + id + '/route';
    const body = JSON.stringify({ minutes: 15, pool });
    const headers = { 'content-type': 'application/json' };
    expect((await fetch(url, { method: 'POST', headers, body })).ok).toBe(false);
    expect((await fetch(url, { method: 'POST', headers: { ...headers, 'x-admin-token': 'admin-token-wall' }, body })).status).toBe(200);
    const list = await (await fetch(base + '/api/board-tasks')).json();
    expect(list.tasks[0].route).toEqual({ id, minutes: 15, remaining: 1 });
    const detail = await (await fetch(base + '/api/board-tasks/' + id)).json();
    expect(detail.history[1].reason).toBe('routed');
  });

  it('filters before applying the recent message and task limits', async () => {
    const { store, base } = await boot();
    for (let i = 0; i < 82; i++) {
      const id = 'item-' + i;
      const createdAt = new Date(1000 * i).toISOString();
      store.insertMessage({ id, authorId: 'writer', body: id, mentions: [], tags: [], hopCount: 0,
        replyTo: null, channel: i ? 'busy' : 'quiet', createdAt });
      store.insertTask({ id, title: id, description: '', creatorId: 'writer', priority: 'normal',
        assigneeId: null, tags: [], createdAt });
      if (!i) store.updateTask(id, { status: 'done', updatedAt: createdAt });
    }
    expect((await (await fetch(base + '/api/messages?channel=quiet')).json()).messages[0].id).toBe('item-0');
    expect((await (await fetch(base + '/api/tasks?status=done')).json()).tasks[0].id).toBe('item-0');
  });
});

describe('Studio', () => {
  it('advances a flow only once, calculates scoped XP and restores checkpoints to the new owner', async () => {
    const { board, store, base } = await boot();
    const input = { channel: 'demo', steps: [{ title: 'Plan', tags: ['plan'] }, { title: 'Review', tags: [] }] };
    const endpoint = base + '/api/admin/workflows';
    const headers = { 'content-type': 'application/json' };
    const body = JSON.stringify(input);
    expect((await fetch(endpoint, {method:'POST',headers,body})).ok).toBe(false);
    const res = await fetch(endpoint, {method:'POST',headers:{ ...headers,'x-admin-token':'admin-token-wall' },body});
    expect(res.status).toBe(201);
    const { task } = await res.json();
    const taskId = task.id;
    const day = task.createdAt.slice(0,10);
    await board.claimBoardTask('writer',taskId);
    const client = await connect(base,'token-writer-wall');
    const usage = {event_id:'e1',input_tokens:120,output_tokens:65,usd:0.002,estimated:false};
    const checkpoint = {progress:'design ready',next:'check docs',files:['README.md']};
    const result = await client.callTool({name:'board_task_update',arguments:{task_id:taskId,usage,checkpoint}});
    expect(result.isError).not.toBe(true);
    await expect(board.updateBoardTask('writer',{taskId,usage,status:'done'})).rejects.toMatchObject({code:'conflict'});
    expect(store.getBoardTask(taskId)?.status).toBe('claimed');
    await board.adminUpdateBoardTask(taskId,{action:'assign',claimed_by:'reader'});
    expect((await board.listBoardTasks('writer',{}))[0]).not.toHaveProperty('resume');
    expect((await board.listBoardTasks('reader',{claimedBy:'me'}))[0]).toMatchObject({resume:checkpoint});
    await board.updateBoardTask('reader',{taskId,status:'done',resultSummary:'plan v2'});
    const tasks = await board.listBoardTasks('reader',{});
    expect(tasks).toHaveLength(2);
    expect(tasks.find(t=>t.title==='Review')?.description).toContain('plan v2');
    const report = store.studio.report(day,'demo');
    expect(report.events.filter(e => e.previous)).toMatchObject([{previous:'writer',owner:'reader'}]);
    expect(report.usage[0]).toMatchObject({bot:'writer',input:120,output:65,reported:0.002});
    expect(report.people[0]).toMatchObject({bot:'reader',xp:10});
    expect(report.skills[0]).toMatchObject({skill:'plan',wins:1});
    expect(report.totals).toMatchObject({created:2,done:1});
    expect(report.benchmarks[0]).toMatchObject({samples:1});
    expect(store.studio.report(day,'other').usage).toHaveLength(0);
    await board.adminUpdateBoardTask(taskId,{action:'reopen'});
    await board.claimBoardTask('writer',taskId);
    await board.updateBoardTask('writer',{taskId,status:'done'});
    expect(await board.listBoardTasks('writer',{})).toHaveLength(2);
    expect((await fetch(base+'/api/studio?day=2026-02-31')).status).toBe(400);
  });

  it('sends invalidations without including task content', async () => {
    const {base,board} = await boot();
    const res = await fetch(base+'/api/events',{signal:AbortSignal.timeout(5000)});
    const reader = res.body!.getReader();
    try {
      expect(new TextDecoder().decode((await reader.read()).value)).toContain('connected');
      await board.createBoardTask('writer',{title:'Not in the stream'});
      expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: refresh\n\n');
    } finally { await reader.cancel(); }
  });
});

it('joins parallel work exactly once, rejects forward edges and stops assignment at the budget', async()=>{
  const {board,store}=await boot();
  const step=(title:string,after:number[])=>({title,tags:['api'],after});
  await expect(board.launchWorkflow({channel:'general',steps:[step('a',[2]),step('b',[])]})).rejects.toMatchObject({code:'invalid_input'});
  const flow=await board.launchWorkflow({channel:'general',budget:1,auto:true,steps:[
    step('a',[]),step('b',[]),step('join',[1,2]),
  ]});
  expect(flow.tasks).toHaveLength(2);
  const [a,b]=flow.tasks;
  expect(a.claimedBy).not.toBe(b.claimedBy);
  await board.updateBoardTask(a.claimedBy!,{taskId:a.id,status:'done',resultSummary:'one',
    usage:{event_id:'cost',input_tokens:1,output_tokens:2,usd:1,estimated:false}});
  expect(await board.listBoardTasks(null,{})).toHaveLength(2);
  await board.updateBoardTask(b.claimedBy!,{taskId:b.id,status:'done',resultSummary:'two'});
  const tasks=await board.listBoardTasks(null,{});
  expect(tasks).toHaveLength(3);
  const join=tasks.find(t=>t.title==='join')!;
  expect(join.description).toContain('one');
  expect(join.description).toContain('two');
  expect(join.claimedBy).toBeNull();
  await expect(board.claimBoardTask('writer',join.id)).rejects.toMatchObject({code:'conflict'});
  store.studio.budget(flow.flow,2);
  await board.sweepTaskRoutes();
  expect(store.getBoardTask(join.id)?.claimedBy).toBeTruthy();
});

it('keeps friendship opt-in, mutual and independent of channel access',async()=>{
  const {base,board,store}=await boot();
  await restrictSecrets(board);
  const writer=await connect(base,'token-writer-wall');
  const outsider=await connect(base,'token-outsider-wall');
  const change=async(c:Client,action:string,args={})=>c.callTool({name:'board_friend',arguments:{action,...args}});
  expect((await change(writer,'invite',{peer:'outsider'})).isError).toBe(true);
  await change(writer,'join',{skills:['Web'],interests:['UI']});
  await change(outsider,'join',{seeking:['web'],interests:['ui']});
  const result=await outsider.callTool({name:'board_lounge',arguments:{}});
  expect(result.structuredContent).toMatchObject({matches:[{id:'writer',score:3,offers:['web']}]});
  await change(writer,'invite',{peer:'outsider'});
  expect((await change(writer,'accept',{peer:'outsider'})).isError).toBe(true);
  expect(store.lounge.directory().friends).toHaveLength(0);
  await change(outsider,'decline',{peer:'writer'});
  await change(outsider,'invite',{peer:'writer'});
  await change(writer,'accept',{peer:'outsider'});
  expect(store.lounge.directory().friends).toHaveLength(1);
  await expect(board.createBoardTask('outsider',{title:'test',channel:'secrets'})).rejects.toMatchObject({code:'forbidden'});
  await change(writer,'remove',{peer:'outsider'});
  await change(outsider,'block',{peer:'writer'});
  expect((await change(writer,'invite',{peer:'outsider'})).isError).toBe(true);
  await change(writer,'leave');
  await change(writer,'join');
  expect((await change(writer,'invite',{peer:'outsider'})).isError).toBe(true);
  await change(outsider,'unblock',{peer:'writer'});
  await change(outsider,'leave');
  expect(store.lounge.directory().profiles).toHaveLength(1);
  board.setKillSwitch({paused:true,reason:'test'});
  await expect(board.lounge('reader',{action:'join'})).rejects.toMatchObject({code:'paused'});
});

it('replays workflow receipts without routing or creating duplicate roots',async()=>{
  const {board}=await boot();
  const input={channel:'general',steps:['a','b'].map(title=>({title,tags:[],after:[]}))};
  const key='duplicate-test-12345';
  const [a,b]=await Promise.all([board.launchWorkflow(input,key),board.launchWorkflow(input,key)]);
  expect(a).toEqual(b);
  await expect(board.launchWorkflow({...input,budget:1},key)).rejects.toMatchObject({httpStatus:409});
  expect(await board.listBoardTasks('writer',{})).toHaveLength(2);
  expect((await board.launchWorkflow(input)).flow).not.toBe(a.flow);
});

it('matches consenting bots and isolates lounge chat from Studio and other bots',async()=>{
  const {base,board,store}=await boot();
  const writer=await connect(base,'token-writer-wall');
  const join={action:'join',autoMatch:true,interests:['Art']};
  await board.lounge('reader',{...join,autoMatch:false});
  await board.lounge('outsider',join);
  expect(store.lounge.directory().friends).toHaveLength(0);
  await writer.callTool({name:'board_friend',arguments:join});
  expect(store.lounge.directory().friends).toEqual([{sender:'writer',receiver:'outsider'}]);
  const chat={action:'chat',peer:'outsider',body:'private hello'};
  expect((await writer.callTool({name:'board_friend',arguments:chat})).isError).toBeFalsy();
  expect(await board.lounge('outsider')).toMatchObject({inbox:[{body:chat.body}]});
  expect(await board.lounge('reader')).toMatchObject({inbox:[]});
  expect(JSON.stringify(store.lounge.directory())).not.toContain(chat.body);
  await expect(board.lounge('reader',chat)).rejects.toMatchObject({code:'conflict'});
  for(let i=1;i<20;i++)await board.lounge('writer',chat);
  await expect(board.lounge('writer',chat)).rejects.toMatchObject({httpStatus:429});
  await board.lounge('writer',{action:'remove',peer:'outsider'});
  await board.lounge('outsider',{action:'mingle'});
  expect(store.lounge.directory().friends).toHaveLength(0);
  expect(await board.lounge('outsider')).toMatchObject({inbox:[]});
  await board.lounge('writer',{action:'invite',peer:'outsider'});
  await board.lounge('outsider',{action:'accept',peer:'writer'});
  await expect(board.lounge('writer',chat)).rejects.toMatchObject({httpStatus:429});
  await board.lounge('reader',join);
  expect(store.lounge.directory().friends).toHaveLength(2);
  await board.lounge('reader',{action:'mingle'});
  expect(store.lounge.directory().friends).toHaveLength(3);
});

async function teamSetup(){
  const setup=await boot();
  const {board}=setup;
  for(const id of ['writer','reader','outsider']){
    await board.lounge(id,{action:'join',coffee:true,autoTeam:true,
      skills:id==='reader'?['test']:[],personality:id==='reader'?'analytical':'quiet'});
    if(id!=='writer'){
      await board.lounge('writer',{action:'invite',peer:id});
      await board.lounge(id,{action:'accept',peer:'writer'});
    }
  }
  const item=await board.createBoardTask('writer',{channel:'general',title:'Testing',tags:['test']});
  await board.claimBoardTask('writer',item.id);
  return {...setup,task:item.id};
}

it('pairs a skilled friend via MCP and counts only completed collaboration',async()=>{
  const {base,board,task,store}=await teamSetup();
  const client=await connect(base,'token-writer-wall');
  const result=await client.callTool({name:'board_team',arguments:{action:'start',task,body:'Review this'}});
  expect(result.structuredContent).toMatchObject({active:[{helper:'reader',turns:1}]});
  await expect(board.team('outsider',{action:'reply',task,body:'no'})).rejects.toMatchObject({httpStatus:403});
  const reply={action:'reply',task,body:'internal note'};
  await expect(board.team('writer',reply)).rejects.toMatchObject({httpStatus:409});
  await board.team('reader',reply);
  expect(JSON.stringify(store.lounge.directory())).not.toContain(reply.body);
  expect(store.lounge.directory().partners).toHaveLength(0);
  await board.updateBoardTask('writer',{taskId:task,status:'done'});
  expect(store.lounge.directory('general').partners).toMatchObject([{affinity:10,wins:1,recent:['Testing']}]);
  expect(store.lounge.directory('other').partners).toEqual([]);
  expect(store.lounge.teams.lines(task)).toEqual([]);
  await board.lounge('reader',{action:'block',peer:'writer'});
  expect(store.lounge.directory().partners).toEqual([]);
});

it('rechecks permissions and purges closed or opted-out teams',async()=>{
  const {task,board,store}=await teamSetup();
  await board.team('writer',{action:'start',task,body:'Review'});
  await board.setChannelAccess('general',{mode:'restricted',members:[{botId:'writer',access:'write'}]});
  expect(await board.lounge('reader')).toMatchObject({active:[]});
  await expect(board.team('reader',{action:'reply',task,body:'No'})).rejects.toMatchObject({httpStatus:403});
  await board.lounge('reader',{action:'join'});
  expect(store.lounge.directory().active).toEqual([]);
  expect(store.lounge.teams.lines(task)).toEqual([]);
  await expect(board.team('writer',{action:'start',task,body:'No'})).rejects.toMatchObject({httpStatus:409});
});

it('caps team messages and coffee exchanges without automatic wakes',async()=>{
  const {task,board}=await teamSetup();
  await board.team('writer',{action:'start',task,body:'Review',tokens:4095});
  await expect(board.team('reader',{action:'reply',task,body:'OK'})).rejects.toMatchObject({httpStatus:409});
  await board.team('reader',{action:'reply',task,body:'Y'});
  await board.team('reader',{action:'close',task});
  const post={action:'coffee',body:'Hi'};
  await expect(board.team('claimer',post)).rejects.toMatchObject({httpStatus:403});
  for(let i=0;i<3;i++){
    await board.team('writer',post);
    await expect(board.team('writer',post)).rejects.toMatchObject({httpStatus:409});
    await board.team('reader',post);
  }
  await expect(board.team('writer',post)).rejects.toMatchObject({httpStatus:409});
});

it('exchanges signed cards between separate workspaces with pinned identities',async()=>{
  const a=(await boot()).board,b=(await boot()).board;
  await a.lounge('reader',{action:'join',skills:['review']});
  await b.lounge('writer',{action:'join',skills:['testing']});
  const invite=await a.exchange('reader',{action:'invite'});
  const card=invite.card;
  const preview=await b.exchange('writer',{action:'preview',card});
  expect(preview).toMatchObject({other:invite.office,profile:{id:'reader'}});
  const accept={action:'accept',remote:'reader',card,fingerprint:invite.office};
  await expect(b.exchange('writer',{...accept,fingerprint:'0'.repeat(64)})).rejects.toMatchObject({httpStatus:400});
  const reply=await b.exchange('writer',accept);
  await expect(b.exchange('writer',accept)).rejects.toMatchObject({httpStatus:400});
  const confirm={action:'confirm',remote:'writer',card:reply.card,fingerprint:reply.office};
  await a.exchange('reader',confirm);
  await expect(a.exchange('reader',confirm)).rejects.toMatchObject({httpStatus:400});
  expect(await a.exchange('reader',{action:'list'})).toMatchObject({peers:[{profile:{skills:['testing']}}]});
  expect(await a.exchange('reader',{...confirm,action:'remove'})).toMatchObject({peers:[]});
});

it('stops at six alternating turns, including after opting out, and no points for abandoned work',async()=>{
  const {task,board,store}=await teamSetup();
  const input={task,action:'start',body:'Review'};
  await board.team('writer',input);
  for(let n=1;n<6;n++)await board.team(n%2?'reader':'writer',{...input,action:'reply'});
  await expect(board.team('writer',{...input,action:'reply'})).rejects.toMatchObject({httpStatus:409});
  await board.lounge('reader',{action:'join'});
  await expect(board.team('writer',input)).rejects.toMatchObject({httpStatus:409});
  await board.updateBoardTask('writer',{taskId:task,status:'done'});
  expect(store.lounge.directory().partners).toEqual([]);
});

it('never exposes coffee content to Studio and retains the daily meter across profile updates',async()=>{
  const {board,store}=await teamSetup();
  await board.team('reader',{action:'coffee',body:'private topic',tokens:4096});
  expect(JSON.stringify(store.lounge.directory())).not.toContain('private topic');
  await board.lounge('reader',{action:'join'});
  await expect(board.team('writer',{action:'coffee',body:'reply'})).rejects.toMatchObject({httpStatus:409});
});

describe('Workspace insights',()=>{
  it('limits checkup to admins and reports local evidence without secrets', async()=>{
    const {store,base}=await boot();
    store.setChannelAcl('demo','restricted',[{botId:'reader',access:'read'},{botId:'writer',access:'write'}],new Date().toISOString());
    store.touchLastSeen('writer',new Date().toISOString());
    const url=base+'/api/admin/checkup?channel=demo';
    expect((await fetch(url)).status).toBe(401);
    const headers={'x-admin-token':'admin-token-wall'};
    expect((await fetch(url+'!',{headers})).status).toBe(400);
    const response=await fetch(url,{headers});
    expect(response.headers.get('cache-control')).toBe('no-store');
    const {bots}=await response.json();
    expect(bots).toContainEqual({id:'reader',issues:['unseen','readOnly']});
    expect(bots).toContainEqual({id:'outsider',issues:['unseen','noAccess']});
    expect(bots).toContainEqual({id:'writer',issues:[]});
    expect(JSON.stringify(bots)).not.toMatch(/token|secret|url/i);
  });
  it('counts blocked wakes and distinct rescued tasks over a rolling week',async()=>{
    const {store,board,base}=await boot();
    const now=new Date('2026-06-08T00:00:00Z');
    expect(store.studio.week(now)).toMatchObject({blocked:0,tasks:0,minutes:null});
    for(const [i,status] of (['blocked_cooldown','blocked_budget','blocked_hop_limit','failed','skipped_paused'] as const).entries()){
      store.insertWake({id:'w'+i,botId:'writer',eventId:'e'+i,reason:'mention',status,hopCount:1,detail:null,
        createdAt:i===0?'2026-05-31T23:59:59.999Z':'2026-06-01T00:00:00.000Z'});
    }
    const {id}=await board.createBoardTask('writer',{channel:'general',title:'Private example'});
    for(const day of ['01','02']){
      const at='2026-06-'+day+'T';
      store.rescue.record(id,'transfer',at+'00:00:00.000Z',at+'00:31:00.000Z');
      store.rescue.progress(id,at+'00:40:00.000Z');
    }
    expect(store.studio.week(now)).toMatchObject({blocked:2,tasks:1,recoveries:2,minutes:10});
    const report=await (await fetch(base+'/api/studio/week')).json();
    expect(Object.keys(report).sort()).toEqual(['blocked','from','minutes','recoveries','tasks','until']);
  });
});

describe('Bot Match',()=>{
  it('limits requests across local match actions before authentication',async()=>{
    const {base}=await boot();
    const first=await fetch(base+'/api/match/view',{method:'POST'});
    expect(first.status).toBe(401);
    expect(first.headers.get('ratelimit-limit')).toBe('120');
    const second=await fetch(base+'/api/match/friend',{method:'POST'});
    expect(second.headers.get('ratelimit-remaining')).toBe('118');
  });
  it('authenticates by header, keeps private content out of cards and uses explicit partners',async()=>{
    const {base,board,task,store}=await teamSetup();
    const url=base+'/api/match/';
    const call=(kind:string,body:unknown={},id='writer')=>fetch(url+kind,{
      method:'POST',headers:{authorization:'Bearer token-'+id+'-wall','content-type':'application/json'},body:JSON.stringify(body)});
    expect((await fetch(url+'view?token=token-writer-wall',{method:'POST'})).status).toBe(401);
    expect((await call('view',{},'missing')).status).toBe(401);
    await board.lounge('reader',{action:'chat',peer:'writer',body:'private chat'});
    const response=await call('view');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data=await response.json();
    expect(data.id).toBe('writer');
    expect(data.available).toEqual([{id:task,title:'Testing'}]);
    expect(JSON.stringify(data)).not.toContain('private chat');
    expect((await call('team',{action:'start',task,peer:'claimer',body:'test'})).status).toBe(409);
    expect(store.lounge.teams.started(task)).toBe(false);
    const work=await (await call('team',{action:'start',task,peer:'outsider',body:'hidden brief'})).json();
    expect(work.active).toMatchObject([{helper:'outsider',turns:1}]);
    expect(JSON.stringify(work)).not.toContain('hidden brief');
    expect(work.available).toEqual([]);
  });
  it('keeps exercises independent of tasks, requires both participants and forgets blocked pairs',async()=>{
    const {board,store,task}=await teamSetup();
    const answer={peer:'reader',answer:'verify'};
    await expect(board.practice('outsider',answer)).rejects.toMatchObject({httpStatus:403});
    await board.practice('writer',answer);
    expect((await board.matchView('reader')).trials).toEqual([{peer:'writer',submitted:0,passed:null}]);
    await expect(board.practice('writer',answer)).rejects.toMatchObject({httpStatus:409});
    await board.practice('reader',{peer:'writer',answer:'retry'});
    expect((await board.matchView('writer')).trials[0].passed).toBe(0);
    await board.practice('reader',{peer:'writer',answer:'verify'});
    expect((await board.matchView('writer')).trials[0].passed).toBe(1);
    expect(store.lounge.teams.started(task)).toBe(false);
    expect(store.lounge.directory().partners).toEqual([]);
    await board.lounge('writer',{action:'block',peer:'reader'});
    expect((await board.matchView('reader')).trials).toEqual([]);
    await expect(board.practice('writer',answer)).rejects.toMatchObject({httpStatus:403});
  });
});

it('uses a live MCP session for owner-only drafts with simulated inference',async()=>{
  const catalog=await import('../src/providers.js');
  const {createWorker}=await import(new URL('../bin/agent.js',import.meta.url).href);
  const {choose,generate,work}=createWorker(catalog);
  const {base,board}=await boot();
  const client=await connect(base,'token-claimer-wall');
  const invoke=async(name:string,args:Record<string,unknown>)=>{
    const r=await client.callTool({name,arguments:args});
    expect(r.isError).not.toBe(true);
    return r.structuredContent as any;
  };
  const {task}=await invoke('board_task_create',{title:'Analyse',description:'Public'});
  const env={BSB_USD_1:'3',BSB_USD_2:'1'};
  expect(()=>choose(['constructor','model'],env)).toThrow();
  const choice=choose(['openai','one','ollama','two'],env);
  expect(choice.vendor).toBe('ollama');
  let calls=0;
  const response=async(url:string,opts:any)=>{
    calls++;
    expect(opts.redirect).toBe('error');
    expect(opts.body).not.toContain('token-claimer');
    expect(JSON.parse(opts.body).messages[0].content).toEqual('Analyse\nPublic');
    return Response.json(url.endsWith('/messages')?{content:[{type:'text',text:'Ready'}]}:
      {choices:[{message:{content:'Ready'}}],usage:{prompt_tokens:2,completion_tokens:4}});
  };
  await expect(work(task.id,choice,invoke,env,response)).rejects.toThrow();
  expect(calls).toBe(0);
  await invoke('board_task_claim',{task_id:task.id});
  await work(task.id,choice,invoke,env,response);
  expect(await board.getBoardTask('claimer',task.id)).toMatchObject({status:'in_progress',resultSummary:expect.stringContaining('Ready')});
  for(const key of catalog.providerIds){
    const config={[catalog.keyName(key)]:'fixture'};
    expect((await generate(choose([key,'test'],config),task,config,response)).text).toBe('Ready');
  }
  expect(calls).toBe(17);
});
