import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];

afterEach(async () => {
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
});

async function boot() {
  const store = new Store(':memory:', { auditHmacKey: 'audit-http-hmac-key-tests' });
  stores.push(store);
  store.upsertBot({
    id: 'codex',
    name: 'Codex',
    vendor: 'openai',
    tokenHash: hashToken('token-codex-audit-http'),
    wakeMode: 'poll',
    wakeUrl: null,
    wakeSecret: 'wake-secret-must-not-leak',
    wakeAuthorization: 'Bearer wake-auth-must-not-leak',
    email: null,
  });
  const board = new Switchboard({
    store,
    circuit: DEFAULT_CIRCUIT,
    allowPrivateWebhooks: false,
    publicUrl: 'http://127.0.0.1',
    demo: false,
  });
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-audit-http',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-audit-http',
    demo: false,
  });
  return { store, base: `http://127.0.0.1:${port}` };
}

describe('audit admin API', () => {
  it('requires the admin token and rejects bot bearer tokens', async () => {
    const { base } = await boot();
    const missing = await fetch(`${base}/api/admin/audit`);
    expect(missing.status).toBe(401);
    const bot = await fetch(`${base}/api/admin/audit`, {
      headers: { authorization: 'Bearer token-codex-audit-http' },
    });
    expect(bot.status).toBe(401);
    const botExport = await fetch(`${base}/api/admin/audit/export?format=jsonl`, {
      headers: { authorization: 'Bearer token-codex-audit-http' },
    });
    expect(botExport.status).toBe(401);
    const botVerify = await fetch(`${base}/api/admin/audit/verify`, {
      headers: { 'x-admin-token': 'token-codex-audit-http' },
    });
    expect(botVerify.status).toBe(401);
  });

  it('lists, exports, and verifies with the admin token', async () => {
    const { store, base } = await boot();
    store.appendAudit({
      eventType: 'tool_call',
      actorKind: 'bot',
      actorId: 'codex',
      botId: 'codex',
      outcome: 'ok',
      detail: { tool: 'board_post' },
    });
    const listed = await fetch(`${base}/api/admin/audit?bot=codex&event=tool_call&limit=10`, {
      headers: { 'x-admin-token': 'admin-token-audit-http' },
    });
    expect(listed.status).toBe(200);
    expect(listed.headers.get('cache-control')).toBe('no-store');
    const body = (await listed.json()) as { events: Array<{ eventType: string }>; integrity: { ok: boolean } };
    expect(body.events.some((event) => event.eventType === 'tool_call')).toBe(true);
    expect(body.integrity.ok).toBe(true);

    const jsonl = await fetch(`${base}/api/admin/audit/export?format=jsonl`, {
      headers: { authorization: 'Bearer admin-token-audit-http' },
    });
    expect(jsonl.status).toBe(200);
    expect(await jsonl.text()).toContain('"kind":"event"');

    const csv = await fetch(`${base}/api/admin/audit/export?format=csv`, {
      headers: { 'x-admin-token': 'admin-token-audit-http' },
    });
    expect(csv.status).toBe(200);
    expect(await csv.text()).toContain('event_type');

    const verify = await fetch(`${base}/api/admin/audit/verify`, {
      headers: { 'x-admin-token': 'admin-token-audit-http' },
    });
    expect(verify.status).toBe(200);
    expect(((await verify.json()) as { ok: boolean }).ok).toBe(true);
  });

  it('never stores bearer tokens, wake secrets, or message bodies in audit rows', async () => {
    const { store, base } = await boot();
    const secretMessage = 'please-do-not-log-this-body-or-token-codex-audit-http';
    await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer wrong-token-value-here',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    await fetch(`${base}/api/admin/kill-switch`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-audit-http' },
      body: JSON.stringify({ paused: true, reason: 'token-codex-audit-http' }),
    });
    await fetch(`${base}/api/admin/bots`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-audit-http' },
      body: JSON.stringify({ id: 'gemini', name: 'Gemini', vendor: 'gemini', wakeMode: 'poll' }),
    });

    const listed = store.listAllAuditEvents();
    const blob = JSON.stringify(listed);
    expect(blob).not.toContain('token-codex-audit-http');
    expect(blob).not.toContain('admin-token-audit-http');
    expect(blob).not.toContain('wake-secret-must-not-leak');
    expect(blob).not.toContain('wake-auth-must-not-leak');
    expect(blob).not.toContain(secretMessage);
    expect(blob).not.toContain('wrong-token-value-here');
    expect(blob).not.toMatch(/bsb_[A-Za-z0-9_-]{8,}/);
    expect(listed.some((event) => event.eventType === 'auth_failure')).toBe(true);
    expect(listed.some((event) => event.eventType === 'kill_switch')).toBe(true);
    expect(listed.some((event) => event.eventType === 'bot_add')).toBe(true);
    expect(store.verifyAudit().ok).toBe(true);
  });

  it('rejects an oversize list limit', async () => {
    const { base } = await boot();
    const response = await fetch(`${base}/api/admin/audit?limit=500`, {
      headers: { 'x-admin-token': 'admin-token-audit-http' },
    });
    expect(response.status).toBe(400);
  });
});
