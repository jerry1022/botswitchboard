import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/crypto.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED_TOOLS = [
  'board_channels',
  'board_read',
  'board_post',
  'board_tasks_list',
  'board_task_create',
  'board_task_claim',
  'board_task_update',
  'task_list',
  'task_create',
  'task_claim',
  'task_update',
  'memory_get',
  'memory_search',
  'memory_set',
  'bot_roster',
  'context_list',
  'context_get',
  'context_set',
  'approval_request',
  'approval_list',
  'approval_get',
  'checkpoint_save',
  'checkpoint_list',
  'checkpoint_get',
  'checkpoint_handoff',
  'checkpoint_claim',
  'checkpoint_ack',
  'board_exchange', 'board_team', 'board_lounge', 'board_friend',
  'board_meetings_list',
  'board_meeting_read',
  'board_meeting_speak',
  'board_meeting_conclude',
  'usage_report',
  'usage_summary',
  'privacy_status',
  'lease_acquire',
  'lease_renew',
  'lease_release',
  'lease_list',
] as const;

const handles: AppHandle[] = [];
const stores: Store[] = [];
const clients: Client[] = [];

afterEach(async () => {
  while (clients.length) {
    const client = clients.pop();
    if (client) await client.close().catch(() => undefined);
  }
  while (handles.length) {
    const handle = handles.pop();
    if (handle) await handle.close().catch(() => undefined);
  }
  while (stores.length) stores.pop()?.close();
});

describe('glama and npm registry metadata', () => {
  it('ships valid glama.json with jerry1022 as a maintainer', () => {
    const raw = readFileSync(join(repoRoot, 'glama.json'), 'utf8');
    const parsed = JSON.parse(raw) as { maintainers?: unknown };
    expect(Array.isArray(parsed.maintainers)).toBe(true);
    expect(parsed.maintainers).toContain('jerry1022');
  });

  it('declares npm files and mcpName, and npm pack omits test files', () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      files?: unknown;
      mcpName?: unknown;
    };
    expect(Array.isArray(pkg.files)).toBe(true);
    expect(pkg.mcpName).toBe('io.github.jerry1022/botswitchboard');

    const npmExecPath = process.env.npm_execpath;
    const packed = npmExecPath
      ? execFileSync(process.execPath, [npmExecPath, 'pack', '--dry-run', '--json'], {
          cwd: repoRoot,
          encoding: 'utf8',
        })
      : execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', '--dry-run', '--json'], {
          cwd: repoRoot,
          encoding: 'utf8',
          shell: process.platform === 'win32',
        });
    const report = JSON.parse(packed) as { files?: { path: string }[] }[] | { files?: { path: string }[] };
    const files = Array.isArray(report) ? (report[0]?.files ?? []) : (report.files ?? []);
    const paths = files.map((file) => file.path);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.some((path) => path === 'test' || path.startsWith('test/'))).toBe(false);
  });
});

describe('mcp tool definitions', () => {
  it('registers all tools with descriptions and explicit annotations', async () => {
    const store = new Store(':memory:');
    stores.push(store);
    const token = 'token-registry-ready';
    store.upsertBot({
      id: 'grok-bot',
      name: 'Grok Bot',
      vendor: 'grok',
      tokenHash: hashToken(token),
      wakeMode: 'poll',
      wakeUrl: null,
      wakeSecret: null,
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
    const handle = createApp(board, store, {
      host: '127.0.0.1',
      port: 0,
      adminToken: 'admin-token-registry',
      demo: false,
    });
    handles.push(handle);
    const port = await listen(handle, {
      host: '127.0.0.1',
      port: 0,
      adminToken: 'admin-token-registry',
      demo: false,
    });
    const client = new Client({ name: 'botswitchboard-registry-test', version: '0.0.1' });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);
    clients.push(client);

    const listed = await client.listTools();
    const names = listed.tools.map((tool) => tool.name).sort();
    expect(names).toEqual([...EXPECTED_TOOLS].sort());

    for (const tool of listed.tools) {
      expect(tool.description?.trim().length ?? 0, `${tool.name} description`).toBeGreaterThan(0);
      expect(tool.annotations, `${tool.name} annotations`).toEqual(
        expect.objectContaining({
          readOnlyHint: expect.any(Boolean),
          destructiveHint: expect.any(Boolean),
          idempotentHint: expect.any(Boolean),
          openWorldHint: expect.any(Boolean),
        }),
      );
    }
  });
});
