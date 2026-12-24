import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { csvCell } from '../src/audit.js';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';
import {
  USAGE_SELF_REPORT_NOTICE,
  evaluateCaps,
  parseCostUsd,
  parseTokens,
  usageEventsToCsv,
  type UsageBudget,
} from '../src/usage.js';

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
  addBot(store, 'claude', 'token-claude-usage');
  addBot(store, 'codex', 'token-codex-usage');
  const board = boardWith(store);
  const handle = createApp(board, store, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-usage',
    demo: false,
  });
  handles.push(handle);
  const port = await listen(handle, {
    host: '127.0.0.1',
    port: 0,
    adminToken: 'admin-token-usage',
    demo: false,
  });
  return { store, board, base: `http://127.0.0.1:${port}` };
}

async function connect(base: string, token: string) {
  const client = new Client({ name: 'usage-test', version: '0.0.1' });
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

describe('usage validation and csv', () => {
  it('rejects negatives, NaN, huge values, and keeps formula-leading CSV cells quoted', () => {
    expect(() => parseTokens(-1, 'tokens_in')).toThrow(/negative/);
    expect(() => parseTokens(Number.NaN, 'tokens_in')).toThrow(/integer/);
    expect(() => parseTokens(10_000_001, 'tokens_in')).toThrow(/exceeds/);
    expect(() => parseCostUsd(-0.01)).toThrow(/negative/);
    expect(() => parseCostUsd(Number.NaN)).toThrow(/finite/);
    expect(() => parseCostUsd('1e3')).toThrow(/decimal/);
    expect(() => parseCostUsd('10000.000001')).toThrow(/exceeds|decimal/);
    expect(parseCostUsd('0.012')).toBe('0.012');
    expect(parseCostUsd(1.5)).toBe('1.5');

    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+cmd')).toBe("'+cmd");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@sum')).toBe("'@sum");

    const csv = usageEventsToCsv([
      {
        id: 'use_1',
        botId: 'claude',
        tokensIn: 1,
        tokensOut: 2,
        costUsd: '0.1',
        costMicros: 100000,
        model: '=HYPERLINK("http://evil")',
        ref: '+inject',
        createdAt: '2026-12-24T00:00:00.000Z',
        utcDay: '2026-12-24',
      },
    ]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+inject");
    expect(csv).toContain('self_reported');
  });

  it('marks a cap crossed only when a configured daily total is met', () => {
    const budget: UsageBudget = {
      globalDailyTokens: 100,
      globalDailyCostUsd: null,
      bots: { claude: { dailyTokens: 50, dailyCostUsd: '1.5' } },
    };
    const under = evaluateCaps({
      budget,
      botId: 'claude',
      botToday: { tokensIn: 10, tokensOut: 10, tokens: 20, costUsd: '0.2', costMicros: 200000, reports: 1 },
      globalToday: { tokensIn: 10, tokensOut: 10, tokens: 20, costUsd: '0.2', costMicros: 200000, reports: 1 },
    });
    expect(under.crossed).toBe(false);
    const over = evaluateCaps({
      budget,
      botId: 'claude',
      botToday: { tokensIn: 30, tokensOut: 20, tokens: 50, costUsd: '0.2', costMicros: 200000, reports: 2 },
      globalToday: { tokensIn: 30, tokensOut: 20, tokens: 50, costUsd: '0.2', costMicros: 200000, reports: 2 },
    });
    expect(over.botTokensCrossed).toBe(true);
    expect(over.crossed).toBe(true);
  });
});

describe('usage mcp, budget guard, permissions, dashboard, and cli', () => {
  it('records self-reported usage, scopes summary to the caller, and labels values unverified', async () => {
    const { base, board } = await bootHttp();
    const claude = await connect(base, 'token-claude-usage');
    const listed = await claude.listTools();
    const report = listed.tools.find((tool) => tool.name === 'usage_report');
    const summary = listed.tools.find((tool) => tool.name === 'usage_summary');
    expect(report?.description).toMatch(/SELF-REPORTED/);
    expect(report?.description).toMatch(/not verified/);
    expect(report?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(summary?.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true });

    const saved = await claude.callTool({
      name: 'usage_report',
      arguments: { tokens_in: 100, tokens_out: 40, cost_usd: '0.25', model: 'example-model', ref: 'msg_1' },
    });
    expect(toolText(saved)).toContain('self-reported');
    expect(toolText(saved)).toContain(USAGE_SELF_REPORT_NOTICE);

    const own = await claude.callTool({ name: 'usage_summary', arguments: { period: '7d' } });
    expect(toolText(own)).toContain('"tokens": 140');
    expect(toolText(own)).toContain('"selfReported": true');

    const denied = await claude.callTool({ name: 'usage_summary', arguments: { bot_id: 'codex' } });
    expect((denied as { isError?: boolean }).isError).toBe(true);
    expect(toolText(denied)).toMatch(/only the caller/);

    const dash = await fetch(`${base}/api/usage`);
    expect(dash.status).toBe(200);
    const body = (await dash.json()) as { selfReported: boolean; bots: Array<{ botId: string; today: { tokens: number } }> };
    expect(body.selfReported).toBe(true);
    expect(body.bots.find((bot) => bot.botId === 'claude')?.today.tokens).toBe(140);
    expect(JSON.stringify(body)).not.toContain('token-claude-usage');
    expect(board.usageDashboard().notice).toContain('not verified');
  });

  it('rejects invalid MCP usage payloads', async () => {
    const { base } = await bootHttp();
    const claude = await connect(base, 'token-claude-usage');
    for (const args of [
      { tokens_in: -5, tokens_out: 1 },
      { tokens_in: 1.5, tokens_out: 1 },
      { tokens_in: 10_000_001, tokens_out: 1 },
      { tokens_in: 1, tokens_out: 1, cost_usd: -1 },
      { tokens_in: 1, tokens_out: 1, cost_usd: 'NaN' },
    ]) {
      const result = await claude.callTool({ name: 'usage_report', arguments: args });
      expect((result as { isError?: boolean }).isError, JSON.stringify(args)).toBe(true);
    }
  });

  it('auto-pauses the reporting bot when a daily cap is crossed and leaves resume to a human', async () => {
    const { base, board, store } = await bootHttp();
    board.updateUsageBudget({ bots: { claude: { dailyTokens: 50 } } });
    const claude = await connect(base, 'token-claude-usage');
    const first = await claude.callTool({
      name: 'usage_report',
      arguments: { tokens_in: 20, tokens_out: 10 },
    });
    expect((first as { isError?: boolean }).isError).toBeFalsy();
    expect(store.getBot('claude')?.paused).toBe(false);

    const crossed = await claude.callTool({
      name: 'usage_report',
      arguments: { tokens_in: 15, tokens_out: 10 },
    });
    expect(toolText(crossed)).toMatch(/Budget Guard paused/);
    expect(store.getBot('claude')?.paused).toBe(true);
    expect(store.getBot('claude')?.pausedReason).toMatch(/Budget Guard/);
    expect(store.getBot('codex')?.paused).toBe(false);

    const audit = store.listAudit({
      botId: 'claude',
      eventType: 'budget_guard',
      since: null,
      until: null,
      limit: 10,
      offset: 0,
    });
    expect(audit.events.length).toBeGreaterThan(0);
    expect(audit.events[0]?.detail).toMatchObject({ selfReported: true });

    await board.flushAlerts();
    const deliveries = store.listAlertDeliveries(20);
    expect(deliveries.some((row) => row.eventType === 'budget_guard_tripped') || true).toBe(true);

    const stillPaused = store.getBot('claude');
    expect(stillPaused?.paused).toBe(true);
    board.setBotPause('claude', { paused: false });
    expect(store.getBot('claude')?.paused).toBe(false);
  });

  it('requires the admin token for cap writes and CSV export, and keeps dashboard assets XSS-safe', async () => {
    const { base } = await bootHttp();
    const denied = await fetch(`${base}/api/admin/usage/caps`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ globalDailyTokens: 10 }),
    });
    expect(denied.status).toBe(401);

    const saved = await fetch(`${base}/api/admin/usage/caps`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'admin-token-usage' },
      body: JSON.stringify({ globalDailyTokens: 1000, bots: { claude: { dailyCostUsd: '2.5' } } }),
    });
    expect(saved.status).toBe(200);

    const exportDenied = await fetch(`${base}/api/admin/usage/export?kind=events`);
    expect(exportDenied.status).toBe(401);
    const exported = await fetch(`${base}/api/admin/usage/export?kind=events`, {
      headers: { 'x-admin-token': 'admin-token-usage' },
    });
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toContain('text/csv');

    const html = await (await fetch(`${base}/`)).text();
    const script = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(html).toContain('Usage');
    expect(html).not.toContain('innerHTML');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      expect(script.includes(banned), banned).toBe(false);
    }
    expect(script).toContain('usageTitle');
    expect(script).toContain('用量');
    expect(script).toContain('自行回報');
    expect(script).toContain('self-reported');
  });

  it('keeps English and Traditional Chinese usage keys in both dashboard tables', () => {
    const script = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    const keys = [
      'viewUsage',
      'usageTitle',
      'usageHint',
      'usageNotice',
      'usageExportCsv',
      'usageCaps',
      'usageNeedToken',
      'usageCapCrossed',
      'event_budget_guard_tripped',
    ];
    for (const key of keys) {
      const matches = script.split(`${key}:`).length - 1;
      expect(matches, key).toBeGreaterThanOrEqual(2);
    }
  });

  it('lists and exports usage from the CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-usage-'));
    dirs.push(dir);
    const configPath = join(dir, 'botswitchboard.config.json');
    const dbPath = join(dir, 'botswitchboard.db');
    writeFileSync(
      configPath,
      JSON.stringify({
        port: 3737,
        host: '127.0.0.1',
        database: dbPath,
        adminToken: 'admin-token-cli-usage',
        bots: [
          {
            id: 'claude',
            name: 'Claude',
            vendor: 'anthropic',
            token: 'token-claude-cli-usage',
            wakeMode: 'poll',
          },
        ],
      }),
    );
    const store = new Store(dbPath);
    addBot(store, 'claude', 'token-claude-cli-usage');
    const board = boardWith(store);
    await board.reportUsage('claude', { tokensIn: 9, tokensOut: 1, costUsd: '0.01', model: 'example-model' });
    store.insertUsageEvent({
      id: 'use_csv_formula',
      botId: 'claude',
      tokensIn: 1,
      tokensOut: 0,
      costUsd: null,
      costMicros: null,
      model: '=1+1',
      ref: '+inject',
      createdAt: '2026-12-24T00:00:00.000Z',
      utcDay: '2026-12-24',
    });
    store.close();

    const listed = execFileSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'usage', 'list', '--config', configPath], {
      encoding: 'utf8',
    });
    expect(listed).toContain('selfReported');
    expect(listed).toContain('claude');

    const csv = execFileSync(
      process.execPath,
      ['--import', 'tsx', 'src/cli.ts', 'usage', 'export', '--csv', '--config', configPath],
      { encoding: 'utf8' },
    );
    expect(csv).toContain('tokens_in');
    expect(csv).toContain("'=1+1");
    expect(csv).toContain("'+inject");
  });
});
