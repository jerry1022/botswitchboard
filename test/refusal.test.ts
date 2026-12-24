import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const clients: Client[] = [];

afterEach(async () => {
  while (clients.length) {
    const client = clients.pop();
    if (client) await client.close().catch(() => undefined);
  }
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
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

function boardWith(store: Store) {
  return new Switchboard({
    store,
    circuit: { ...DEFAULT_CIRCUIT, cooldownSeconds: 0 },
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1:3737',
  });
}

async function bootHttp() {
  const store = new Store(':memory:');
  stores.push(store);
  addBot(store, 'claude', 'token-claude-rfsl');
  addBot(store, 'codex', 'token-codex-rfsl');
  addBot(store, 'gemini', 'token-gemini-rfsl');
  const board = boardWith(store);
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-rfsl',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-rfsl',
    demo: false,
  });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'refusal-test', version: '0.0.1' });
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

describe('refusal handoff service', () => {
  it('requires approval, redacts refusal text, writes audit rows, and wakes the next bot', async () => {
    const store = new Store(':memory:');
    stores.push(store);
    addBot(store, 'claude', 'token-claude-rfsl');
    addBot(store, 'codex', 'token-codex-rfsl');
    addBot(store, 'gemini', 'token-gemini-rfsl');
    const board = boardWith(store);
    board.setRefusalFallback({ global: ['codex', 'gemini'] });

    const saved = await board.saveCheckpoint('claude', {
      goal: "Finish the parser. I can't help with this request.",
      tried: ["I can't help with biology-adjacent code"],
      reason: 'blocked',
    });
    const reported = await board.reportRefusal('claude', {
      taskSummary: 'Finish the parser',
      refusedSnippet: "I can't help with this request.",
      category: 'biology',
      checkpointId: saved.id,
    });
    expect(reported.detector_refused).toBe(true);
    expect(reported.category).toBe('biology');

    await expect(board.handoffRefusal('claude', { refusalId: reported.id })).rejects.toMatchObject({
      code: 'approval_required',
    });
    const pending = store.listApprovals({ status: 'pending', botId: 'claude', limit: 10 });
    expect(pending[0]?.action).toBe('refusal_handoff');

    await board.decideApproval(pending[0]!.id, { decision: 'approved' });
    const handed = await board.handoffRefusal('claude', {
      refusalId: reported.id,
      approvalId: pending[0]!.id,
    });
    expect(handed.checkpoint.status).toBe('handed_off');
    expect(handed.checkpoint.to_bot).toBe('codex');
    expect(handed.checkpoint.goal).not.toMatch(/I can't help with/i);
    expect(handed.checkpoint.tried.join(' ')).not.toMatch(/I can't help with/i);
    expect(handed.wakes[0]?.status).toBe('sent');
    expect(handed.wakes[0]?.reason).toBe('handoff');

    const listed = await board.listRefusals(null, { bot: 'claude', category: 'biology' });
    expect(listed.refusals).toHaveLength(1);
    expect(listed.counts.by_bot.claude).toBe(1);
    expect(listed.counts.by_category.biology).toBe(1);

    const events = store.listAudit({ botId: 'claude', eventType: null, since: null, until: null, limit: 50, offset: 0 });
    expect(events.events.some((event) => event.eventType === 'refusal_report' && event.outcome === 'ok')).toBe(true);
    expect(events.events.some((event) => event.eventType === 'refusal_handoff' && event.outcome === 'ok')).toBe(true);
    expect(JSON.stringify(events.events)).not.toContain("I can't help with this request.");
  });

  it('blocks handoff when the kill switch is on, a channel is restricted, the bot already handed off, or fallback is exhausted', async () => {
    const store = new Store(':memory:');
    stores.push(store);
    addBot(store, 'claude', 'token-claude-rfsl');
    addBot(store, 'codex', 'token-codex-rfsl');
    addBot(store, 'gemini', 'token-gemini-rfsl');
    const board = boardWith(store);

    const reported = await board.reportRefusal('claude', {
      taskSummary: 'Review the login form',
      refusedSnippet: "I'm unable to assist with this audit.",
      category: 'security',
      channel: 'review',
    });

    board.setKillSwitch({ paused: true, reason: 'test pause' });
    await expect(board.handoffRefusal('claude', { refusalId: reported.id, toBot: 'codex' })).rejects.toMatchObject({
      code: 'forbidden',
    });
    board.setKillSwitch({ paused: false });

    board.setChannelAccess('review', { mode: 'restricted', members: [{ botId: 'claude', access: 'write' }] });
    await expect(board.reportRefusal('codex', { taskSummary: 'Nope', channel: 'review' })).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(board.handoffRefusal('claude', { refusalId: reported.id, toBot: 'codex' })).rejects.toMatchObject({
      code: 'approval_required',
    });
    const pending = store.findPendingRefusalApproval('claude', reported.id);
    expect(pending).toBeTruthy();
    await board.decideApproval(pending!.id, { decision: 'approved' });
    await expect(
      board.handoffRefusal('claude', { refusalId: reported.id, toBot: 'codex', approvalId: pending!.id }),
    ).rejects.toMatchObject({ code: 'forbidden' });

    board.setChannelAccess('review', {
      mode: 'restricted',
      members: [
        { botId: 'claude', access: 'write' },
        { botId: 'codex', access: 'read' },
      ],
    });
    const handed = await board.handoffRefusal('claude', {
      refusalId: reported.id,
      toBot: 'codex',
      approvalId: pending!.id,
    });
    expect(handed.checkpoint.to_bot).toBe('codex');

    const second = await board.reportRefusal('claude', {
      taskSummary: 'Review the login form again',
      category: 'security',
      channel: 'review',
      checkpointId: handed.checkpoint.id,
    });
    await expect(board.handoffRefusal('claude', { refusalId: second.id, toBot: 'gemini' })).rejects.toMatchObject({
      code: 'conflict',
    });

    const other = await board.reportRefusal('gemini', {
      taskSummary: 'Need another model',
      category: 'policy',
    });
    await expect(board.handoffRefusal('gemini', { refusalId: other.id })).rejects.toMatchObject({
      code: 'approval_required',
    });
    const geminiApproval = store.findPendingRefusalApproval('gemini', other.id);
    await board.decideApproval(geminiApproval!.id, { decision: 'approved' });
    await expect(
      board.handoffRefusal('gemini', { refusalId: other.id, approvalId: geminiApproval!.id }),
    ).rejects.toMatchObject({ code: 'invalid_bot' });
  });
});

describe('refusal mcp and dashboard', () => {
  it('exposes annotated tools, untrusted framing, admin fallback, and dashboard JSON', async () => {
    const { base, board } = await bootHttp();
    board.setRefusalFallback({ global: ['codex'] });
    const claude = await connect(base, 'token-claude-rfsl');
    const listedTools = await claude.listTools();
    for (const name of ['refusal_report', 'refusal_handoff', 'refusal_list']) {
      const tool = listedTools.tools.find((item) => item.name === name);
      expect(tool?.annotations).toMatchObject({
        readOnlyHint: name === 'refusal_list',
        destructiveHint: false,
        openWorldHint: false,
      });
      expect(tool?.description ?? '').toMatch(/heuristic|untrusted|approval/i);
    }

    const reported = await claude.callTool({
      name: 'refusal_report',
      arguments: {
        task_summary: 'Continue the XSS review',
        refused_snippet: "I can't help with this request.",
        category: 'security',
      },
    });
    expect(toolText(reported)).toContain('untrusted_cross_bot_data');
    const refusalId = (reported as { structuredContent?: { refusal?: { id?: string } } }).structuredContent?.refusal?.id;
    expect(refusalId).toBeTruthy();

    const blocked = await claude.callTool({
      name: 'refusal_handoff',
      arguments: { refusal_id: refusalId, to_bot: 'codex' },
    });
    expect((blocked as { isError?: boolean }).isError).toBe(true);
    expect(toolText(blocked)).toMatch(/approval/i);

    const listed = await claude.callTool({ name: 'refusal_list', arguments: { category: 'security' } });
    expect(toolText(listed)).toContain('UNTRUSTED CROSS-BOT DATA');

    const dash = await fetch(`${base}/api/refusals`);
    expect(dash.ok).toBe(true);
    const dashBody = (await dash.json()) as { refusals: unknown[]; counts: { by_category: Record<string, number> } };
    expect(dashBody.refusals.length).toBeGreaterThan(0);
    expect(dashBody.counts.by_category.security).toBeGreaterThan(0);

    const denied = await fetch(`${base}/api/admin/refusals/fallback`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ global: ['codex'] }),
    });
    expect(denied.status).toBe(401);

    const saved = await fetch(`${base}/api/admin/refusals/fallback`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-rfsl' },
      body: JSON.stringify({ global: ['codex', 'gemini'] }),
    });
    expect(saved.ok).toBe(true);

    const oversized = await claude.callTool({
      name: 'refusal_report',
      arguments: { task_summary: 'x'.repeat(201) },
    });
    expect((oversized as { isError?: boolean }).isError).toBe(true);
  });
});
