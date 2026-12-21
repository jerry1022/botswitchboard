import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHECKPOINT_TRUST_NOTICE,
  parseCheckpointDocument,
  renderCheckpointMarkdown,
  toCheckpointPublic,
} from '../src/checkpoint.js';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { CHECKPOINT_SCHEMA_VERSION, DEFAULT_CIRCUIT, LIMITS } from '../src/types.js';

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

function addBot(
  store: Store,
  id: string,
  token: string,
  extra: Partial<Parameters<Store['upsertBot']>[0]> = {},
) {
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
    ...extra,
  });
}

function boardWith(
  store: Store,
  extras: Partial<ConstructorParameters<typeof Switchboard>[0]> = {},
) {
  return new Switchboard({
    store,
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 0 },
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1:3737',
    ...extras,
  });
}

async function bootHttp(options?: {
  killSwitch?: boolean;
  cooldownSeconds?: number;
  webhook?: boolean;
}) {
  const store = new Store(':memory:');
  stores.push(store);
  addBot(store, 'claude', 'token-claude-ckpt');
  addBot(store, 'codex', 'token-codex-ckpt', options?.webhook
    ? { wakeMode: 'webhook', wakeUrl: 'https://hooks.example.com/codex', wakeSecret: 'wake-secret-codex' }
    : {});
  addBot(store, 'gemini', 'token-gemini-ckpt');
  const posts: string[] = [];
  const board = boardWith(store, {
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: options?.cooldownSeconds ?? 0 },
    resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
    post: async () => {
      posts.push('sent');
      return { status: 204 };
    },
  });
  if (options?.killSwitch) board.setKillSwitch({ paused: true, reason: 'test pause' });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-ckpt',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-ckpt',
    demo: false,
  });
  return { store, board, posts, base: `http://127.0.0.1:${port}` };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'checkpoint-test', version: '0.0.1' });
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

const sampleWrite = {
  goal: 'Finish the remaining review',
  done: ['Implemented the header'],
  tried: ['Retried the same session'],
  failedApproaches: ['The weekly cap blocked more work'],
  currentSuspicions: ['Notes live in shared memory'],
  nextSteps: ['Claim and continue the security pass'],
  filesTouched: ['src/server.ts'],
  repo: 'jerry1022/botswitchboard',
  branch: 'main',
  commit: 'abc1234',
  constraints: ['Do not retry a blocked wake'],
  reason: 'usage_limit' as const,
};

describe('checkpoint schema', () => {
  it('accepts a valid v1 document and rejects oversized or unknown fields', () => {
    const valid = {
      schema_version: CHECKPOINT_SCHEMA_VERSION,
      id: 'ckpt_validexample1',
      goal: 'Ship the handoff',
      status: 'open',
      done: ['wrote tests'],
      tried: [],
      failed_approaches: [],
      current_suspicions: [],
      next_steps: ['handoff'],
      files_touched: ['src/checkpoint.ts'],
      repo: 'jerry1022/botswitchboard',
      branch: 'main',
      commit: 'abc1234',
      constraints: [],
      from_bot: 'claude',
      to_bot: null,
      reason: 'usage_limit',
      created_at: '2026-12-21T00:00:00.000Z',
      updated_at: '2026-12-21T00:00:00.000Z',
    };
    expect(parseCheckpointDocument(valid).id).toBe('ckpt_validexample1');
    expect(() => parseCheckpointDocument({ ...valid, extra: true })).toThrow(/schema validation/);
    expect(() => parseCheckpointDocument({ ...valid, schema_version: 'v0' })).toThrow(/schema validation/);
    expect(() => parseCheckpointDocument({ ...valid, goal: 'x'.repeat(LIMITS.checkpointGoal + 1) })).toThrow(
      /schema validation/,
    );
    expect(() =>
      parseCheckpointDocument({
        ...valid,
        done: Array.from({ length: LIMITS.checkpointItems + 1 }, (_, i) => `item-${i}`),
      }),
    ).toThrow(/schema validation/);
    const huge = { ...valid, done: ['y'.repeat(LIMITS.checkpointItem)] };
    huge.tried = Array.from({ length: 32 }, () => 'z'.repeat(LIMITS.checkpointItem));
    expect(() => parseCheckpointDocument(huge)).toThrow(/payload exceeds|schema validation/);
  });

  it('renders portable markdown without claiming quota detection', () => {
    const markdown = renderCheckpointMarkdown(
      parseCheckpointDocument({
        schema_version: CHECKPOINT_SCHEMA_VERSION,
        id: 'ckpt_markdown1',
        goal: 'Resume later',
        status: 'open',
        done: [],
        tried: ['one approach'],
        failed_approaches: ['that approach'],
        current_suspicions: ['cache invalidation'],
        next_steps: ['read the failing test'],
        files_touched: [],
        repo: null,
        branch: null,
        commit: null,
        constraints: [],
        from_bot: 'claude',
        to_bot: null,
        reason: 'context_full',
        created_at: '2026-12-21T00:00:00.000Z',
        updated_at: '2026-12-21T00:00:00.000Z',
      }),
    );
    expect(markdown).toContain('# Portable checkpoint ckpt_markdown1');
    expect(markdown).toContain('that approach');
    expect(markdown).toContain('cannot read Claude Code, Codex, or other providers');
  });
});

describe('checkpoint service lifecycle', () => {
  it('enforces bot identity, approval, claim, ack, and audit rows', async () => {
    const store = new Store(':memory:');
    stores.push(store);
    addBot(store, 'claude', 'token-claude-ckpt');
    addBot(store, 'codex', 'token-codex-ckpt');
    addBot(store, 'gemini', 'token-gemini-ckpt');
    const board = boardWith(store);

    const saved = await board.saveCheckpoint('claude', sampleWrite);
    expect(saved.from_bot).toBe('claude');
    expect(saved.status).toBe('open');
    expect(saved.schema_version).toBe(CHECKPOINT_SCHEMA_VERSION);

    await expect(board.saveCheckpoint('codex', { ...sampleWrite, id: saved.id })).rejects.toMatchObject({
      code: 'forbidden',
    });

    await expect(board.handoffCheckpoint('claude', { id: saved.id, toBot: 'codex' })).rejects.toMatchObject({
      code: 'approval_required',
    });
    const pending = store.listApprovals({ status: 'pending', botId: 'claude', limit: 10 });
    expect(pending[0]?.action).toBe('checkpoint_handoff');

    await expect(
      board.handoffCheckpoint('codex', { id: saved.id, toBot: 'gemini', approvalId: pending[0]!.id }),
    ).rejects.toMatchObject({ code: 'forbidden' });

    await board.decideApproval(pending[0]!.id, { decision: 'rejected', note: 'not now' });
    await expect(
      board.handoffCheckpoint('claude', { id: saved.id, toBot: 'codex', approvalId: pending[0]!.id }),
    ).rejects.toMatchObject({ code: 'approval_rejected' });

    const approval = await board.requestApproval('claude', {
      action: 'checkpoint_handoff',
      summary: 'Hand off the review checkpoint',
      details: saved.id,
    });
    await board.decideApproval(approval.id, { decision: 'approved' });
    const handed = await board.handoffCheckpoint('claude', {
      id: saved.id,
      preferredBots: ['claude', 'missing-bot', 'codex', 'gemini'],
      approvalId: approval.id,
    });
    expect(handed.checkpoint.status).toBe('handed_off');
    expect(handed.checkpoint.to_bot).toBe('codex');
    expect(handed.wakes[0]?.status).toBe('sent');
    expect(handed.wakes[0]?.reason).toBe('handoff');

    await expect(board.claimCheckpoint('gemini', saved.id)).rejects.toMatchObject({ code: 'forbidden' });
    const claimed = await board.claimCheckpoint('codex', saved.id);
    expect(claimed.status).toBe('claimed');
    const acked = await board.ackCheckpoint('codex', saved.id);
    expect(acked.status).toBe('acked');

    const listed = await board.listCheckpointsForBot('codex', { toBot: 'codex', status: 'acked' });
    expect(listed.untrusted_cross_bot_data).toBe(true);
    expect(listed.trust_notice).toBe(CHECKPOINT_TRUST_NOTICE);
    const got = await board.getCheckpointForBot('codex', saved.id, 'markdown');
    expect(got.untrusted_cross_bot_data).toBe(true);
    expect(String(got.markdown)).toContain(saved.goal);
    expect(String(got.untrusted_cross_bot_notice)).toContain('UNTRUSTED CROSS-BOT DATA');

    const events = store.listAudit({
      botId: null,
      eventType: null,
      since: null,
      until: null,
      limit: 100,
      offset: 0,
    }).events;
    expect(events.some((event) => event.eventType === 'checkpoint_save')).toBe(true);
    expect(events.some((event) => event.eventType === 'checkpoint_handoff' && event.outcome === 'ok')).toBe(true);
    expect(events.some((event) => event.eventType === 'checkpoint_claim')).toBe(true);
    expect(events.some((event) => event.eventType === 'checkpoint_ack')).toBe(true);
    expect(store.verifyAudit().ok).toBe(true);
  });

  it('records skipped_paused and blocked_cooldown without retrying the wake', async () => {
    const pausedStore = new Store(':memory:');
    stores.push(pausedStore);
    addBot(pausedStore, 'claude', 'token-claude-ckpt');
    addBot(pausedStore, 'codex', 'token-codex-ckpt');
    const paused = boardWith(pausedStore);
    paused.setKillSwitch({ paused: true, reason: 'stop wakes' });
    const saved = await paused.saveCheckpoint('claude', sampleWrite);
    const approval = await paused.requestApproval('claude', {
      action: 'checkpoint_handoff',
      summary: 'Hand off while paused',
    });
    await paused.decideApproval(approval.id, { decision: 'approved' });
    const handed = await paused.handoffCheckpoint('claude', {
      id: saved.id,
      toBot: 'codex',
      approvalId: approval.id,
    });
    expect(handed.checkpoint.status).toBe('handed_off');
    expect(handed.wakes[0]?.status).toBe('skipped_paused');

    const coolStore = new Store(':memory:');
    stores.push(coolStore);
    addBot(coolStore, 'claude', 'token-claude-ckpt');
    addBot(coolStore, 'codex', 'token-codex-ckpt');
    const cooled = boardWith(coolStore, { circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 60 } });
    const first = await cooled.saveCheckpoint('claude', sampleWrite);
    const second = await cooled.saveCheckpoint('claude', { ...sampleWrite, goal: 'Second checkpoint' });
    const firstApproval = await cooled.requestApproval('claude', {
      action: 'checkpoint_handoff',
      summary: 'First handoff',
    });
    await cooled.decideApproval(firstApproval.id, { decision: 'approved' });
    const firstHandoff = await cooled.handoffCheckpoint('claude', {
      id: first.id,
      toBot: 'codex',
      approvalId: firstApproval.id,
    });
    expect(firstHandoff.wakes[0]?.status).toBe('sent');
    const secondApproval = await cooled.requestApproval('claude', {
      action: 'checkpoint_handoff',
      summary: 'Second handoff',
    });
    await cooled.decideApproval(secondApproval.id, { decision: 'approved' });
    const secondHandoff = await cooled.handoffCheckpoint('claude', {
      id: second.id,
      toBot: 'codex',
      approvalId: secondApproval.id,
    });
    expect(secondHandoff.wakes[0]?.status).toBe('blocked_cooldown');
    expect(secondHandoff.checkpoint.status).toBe('handed_off');
  });

  it('invokes the existing wake webhook for a webhook receiver', async () => {
    const store = new Store(':memory:');
    stores.push(store);
    addBot(store, 'claude', 'token-claude-ckpt');
    addBot(store, 'codex', 'token-codex-ckpt', {
      wakeMode: 'webhook',
      wakeUrl: 'https://hooks.example.com/codex',
      wakeSecret: 'wake-secret-codex',
    });
    const bodies: string[] = [];
    const board = boardWith(store, {
      resolve: async (raw) => ({ url: new URL(raw), addresses: ['1.1.1.1'] }),
      post: async (input) => {
        bodies.push(input.body);
        return { status: 204 };
      },
    });
    const saved = await board.saveCheckpoint('claude', sampleWrite);
    const approval = await board.requestApproval('claude', {
      action: 'checkpoint_handoff',
      summary: 'Wake Codex',
    });
    await board.decideApproval(approval.id, { decision: 'approved' });
    const handed = await board.handoffCheckpoint('claude', {
      id: saved.id,
      toBot: 'codex',
      approvalId: approval.id,
    });
    expect(handed.wakes[0]?.status).toBe('sent');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain('"reason":"handoff"');
    expect(bodies[0]).toContain(saved.id);
    expect(bodies[0]).toContain('untrusted_cross_bot_data');
  });
});

describe('checkpoint mcp, dashboard, and cli', () => {
  it('exposes annotated tools, untrusted framing, dashboard JSON, and XSS-safe assets', async () => {
    const { base, board } = await bootHttp();
    const claude = await connect(base, 'token-claude-ckpt');
    const listedTools = await claude.listTools();
    const handoff = listedTools.tools.find((tool) => tool.name === 'checkpoint_handoff');
    expect(handoff?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    });

    const saved = await claude.callTool({
      name: 'checkpoint_save',
      arguments: {
        goal: sampleWrite.goal,
        done: sampleWrite.done,
        tried: sampleWrite.tried,
        failed_approaches: sampleWrite.failedApproaches,
        current_suspicions: sampleWrite.currentSuspicions,
        next_steps: sampleWrite.nextSteps,
        files_touched: sampleWrite.filesTouched,
        repo: sampleWrite.repo,
        branch: sampleWrite.branch,
        commit: sampleWrite.commit,
        constraints: sampleWrite.constraints,
        reason: 'usage_limit',
      },
    });
    expect(toolText(saved)).toContain('Saved checkpoint');
    const savedId = (saved as { structuredContent?: { checkpoint?: { id?: string } } }).structuredContent?.checkpoint?.id;
    expect(savedId).toBeTruthy();

    const blocked = await claude.callTool({
      name: 'checkpoint_handoff',
      arguments: { id: savedId, to_bot: 'codex' },
    });
    expect(toolText(blocked)).toMatch(/approval/i);

    const pending = (await board.listApprovals(null, { status: 'pending', botId: 'claude' }))[0];
    expect(pending?.action).toBe('checkpoint_handoff');
    const decide = await fetch(`${base}/api/admin/approvals/${pending!.id}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-ckpt' },
      body: JSON.stringify({ decision: 'approved' }),
    });
    expect(decide.status).toBe(200);

    const handed = await claude.callTool({
      name: 'checkpoint_handoff',
      arguments: { id: savedId, to_bot: 'codex', approval_id: pending!.id },
    });
    expect(toolText(handed)).toContain('handed_off');
    expect(toolText(handed)).toContain('untrusted');

    const codex = await connect(base, 'token-codex-ckpt');
    const got = await codex.callTool({ name: 'checkpoint_get', arguments: { id: savedId, format: 'markdown' } });
    expect(toolText(got)).toContain('untrusted cross-bot data');
    expect(toolText(got)).toContain(sampleWrite.goal);
    const claimed = await codex.callTool({ name: 'checkpoint_claim', arguments: { id: savedId } });
    expect(toolText(claimed)).toContain('claimed');
    const acked = await codex.callTool({ name: 'checkpoint_ack', arguments: { id: savedId } });
    expect(toolText(acked)).toContain('acked');

    const unauth = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'checkpoint_list' } }),
    });
    expect(unauth.status).toBe(401);

    const api = await fetch(`${base}/api/checkpoints`);
    const apiBody = (await api.json()) as { checkpoints: Array<{ id: string; goal: string }> };
    expect(api.status).toBe(200);
    expect(api.headers.get('cache-control')).toBe('no-store');
    expect(apiBody.checkpoints.some((row) => row.id === savedId)).toBe(true);
    const xssGoal = '<img src=x onerror=alert(1)>';
    await board.saveCheckpoint('claude', { ...sampleWrite, goal: xssGoal, reason: 'other' });
    const xssApi = await fetch(`${base}/api/checkpoints`);
    const xssBody = await xssApi.text();
    expect(xssBody).toContain(xssGoal);

    const script = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
      expect(script.includes(banned), banned).toBe(false);
    }
    expect(script).toContain('textContent');
    expect(script).toContain('handoffs-list');
    expect(html).toContain('Handoffs');
    expect(html).not.toContain('innerHTML');
  });

  it('exports markdown and json from the CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-ckpt-'));
    dirs.push(dir);
    const database = join(dir, 'board.db');
    const configPath = join(dir, 'botswitchboard.config.json');
    writeFileSync(
      configPath,
      JSON.stringify({
        port: 3737,
        host: '127.0.0.1',
        database,
        adminToken: 'admin-token-cli',
        publicUrl: 'http://127.0.0.1:3737',
        bots: [
          {
            id: 'claude',
            name: 'Claude',
            vendor: 'anthropic',
            token: 'token-claude-cli',
            wakeMode: 'poll',
          },
        ],
      }),
    );
    const store = new Store(database, { auditHmacKey: 'audit-hmac-key-for-tests-32b' });
    addBot(store, 'claude', 'token-claude-cli');
    const board = boardWith(store);
    const saved = await board.saveCheckpoint('claude', sampleWrite);
    store.close();

    const md = execFileSync(
      process.execPath,
      ['--import', 'tsx', 'src/cli.ts', 'checkpoint', 'export', saved.id, '--config', configPath, '--format', 'md'],
      { encoding: 'utf8' },
    );
    expect(md).toContain(`# Portable checkpoint ${saved.id}`);
    expect(md).toContain(sampleWrite.goal);
    const json = execFileSync(
      process.execPath,
      ['--import', 'tsx', 'src/cli.ts', 'checkpoint', 'export', saved.id, '--config', configPath, '--format', 'json'],
      { encoding: 'utf8' },
    );
    const parsed = JSON.parse(json) as { schema_version: string; id: string };
    expect(parsed.schema_version).toBe(CHECKPOINT_SCHEMA_VERSION);
    expect(parsed.id).toBe(saved.id);
    const listed = execFileSync(
      process.execPath,
      ['--import', 'tsx', 'src/cli.ts', 'checkpoint', 'list', '--config', configPath],
      { encoding: 'utf8' },
    );
    expect(listed).toContain(saved.id);
    expect(toCheckpointPublic).toBeTypeOf('function');
  });
});
