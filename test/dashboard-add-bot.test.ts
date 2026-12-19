import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterEach, describe, expect, it } from 'vitest';
import { buildInitialConfig, loadConfig, syncBots, writeConfig } from '../src/config.js';
import { createApp, listen, type AppHandle } from '../src/server.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';

const handles: AppHandle[] = [];
const stores: Store[] = [];
const dirs: string[] = [];
const browsers: Browser[] = [];

afterEach(async () => {
  while (browsers.length) await browsers.pop()?.close().catch(() => undefined);
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function chromePath(): string | null {
  for (const candidate of [
    process.env.CHROME_PATH,
    '/usr/local/bin/google-chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ]) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

const chrome = chromePath();

async function boot() {
  const dir = mkdtempSync(join(tmpdir(), 'botswitchboard-dash-'));
  dirs.push(dir);
  const configPath = join(dir, 'botswitchboard.config.json');
  const file = buildInitialConfig();
  writeConfig(configPath, file);
  const loaded = loadConfig(configPath);
  const store = new Store(loaded.databasePath);
  stores.push(store);
  syncBots(store, loaded.file.bots);
  const board = new Switchboard({
    store,
    circuit: DEFAULT_CIRCUIT,
    allowPrivateWebhooks: false,
    localWebhookAllowlist: [],
    publicUrl: 'http://127.0.0.1:3737',
  });
  const runtime = {
    host: '127.0.0.1',
    port: 0,
    adminToken: loaded.adminToken,
    demo: false,
    configPath,
  };
  const handle = createApp(board, store, runtime);
  handles.push(handle);
  const port = await listen(handle, runtime);
  return { base: `http://127.0.0.1:${port}`, adminToken: loaded.adminToken! };
}

async function openDashboard(base: string): Promise<Page> {
  if (!chrome) throw new Error('Chrome is required for the dashboard Add Bot tests');
  const browser = await chromium.launch({
    executablePath: chrome,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  browsers.push(browser);
  const page = await browser.newPage();
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  return page;
}

async function fillCreateForm(page: Page, adminToken: string, id: string): Promise<void> {
  await page.click('#add-bot');
  await page.fill('#bot-admin-token', adminToken);
  await page.fill('#bot-id', id);
  await page.fill('#bot-name', 'Stale Bot');
  await page.selectOption('#bot-vendor', 'custom');
  await page.selectOption('#bot-wake-mode', 'poll');
}

describe('dashboard Add Bot modal', () => {
  it('keeps token rendering on textContent and ignores stale responses', () => {
    const source = readFileSync(new URL('../public/dashboard.js', import.meta.url), 'utf8');
    expect(source).toContain('beginDialogRequest');
    expect(source).toContain('dialogRequestCurrent');
    expect(source).toContain('AbortController');
    expect(source).toContain("tokenValue.textContent = options.token");
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write']) {
      expect(source.includes(banned), banned).toBe(false);
    }
    expect(source).toContain("vendor_gemini: 'Gemini CLI (Gemini Agent)'");
    expect(source).toContain("vendor_gemini: 'Gemini CLI（Gemini 代理）'");
    expect(source).toContain("preset_label_gemini: 'Gemini CLI (Gemini Agent)'");
    expect(source).toContain("preset_label_gemini: 'Gemini CLI（Gemini 代理）'");
    expect(source).toContain("preset_label_remote_mcp: 'Remote MCP (Cloud Assistant)'");
    expect(source).toContain("preset_label_remote_mcp: '遠端 MCP（雲端助理）'");
    expect(source).toContain("preset_label_webhook_bot: 'Universal Webhook Bot'");
    expect(source).toContain("preset_label_webhook_bot: '通用 Webhook 機器人'");
    expect(source).toContain("preset_label_chatgpt_oauth: 'ChatGPT (OAuth 2.1 Remote MCP)'");
    expect(source).toContain("preset_label_chatgpt_oauth: 'ChatGPT（OAuth 2.1 遠端 MCP）'");
    expect(source).toContain("gemini: 'v-gemini'");
    expect(source).toContain("'gemini', 'custom'");
  });

  it.skipIf(!chrome)('lists Gemini CLI in the Add Bot platform selector and preset tabs', { timeout: 45000 }, async () => {
    const { base, adminToken } = await boot();
    const page = await openDashboard(base);
    await page.click('#add-bot');
    const options = await page.$$eval('#bot-vendor option', (nodes) =>
      nodes.map((node) => ({ value: (node as HTMLOptionElement).value, label: node.textContent })),
    );
    expect(options.some((option) => option.value === 'gemini' && option.label === 'Gemini CLI (Gemini Agent)')).toBe(true);
    await page.fill('#bot-admin-token', adminToken);
    await page.fill('#bot-id', 'gemini-dash');
    await page.fill('#bot-name', 'Gemini Dash');
    await page.selectOption('#bot-vendor', 'gemini');
    await page.selectOption('#bot-wake-mode', 'poll');
    await page.click('#bot-form button[type="submit"]');
    await page.waitForSelector('#bot-issued:not([hidden])');
    await page.click('#preset-tab-gemini');
    const snippet = await page.textContent('#bot-preset-text');
    expect(snippet).toContain('"httpUrl"');
    expect(snippet).toContain('gemini mcp add --transport http --scope user botswitchboard');
    expect(snippet).not.toMatch(/"url"\s*:/);
    expect(await page.textContent('#preset-tab-gemini')).toBe('Gemini CLI (Gemini Agent)');
    await page.click('#bot-dialog-close');
    await page.click('#lang-zh');
    await page.click('#add-bot');
    const zhOptions = await page.$$eval('#bot-vendor option', (nodes) =>
      nodes.map((node) => ({ value: (node as HTMLOptionElement).value, label: node.textContent })),
    );
    expect(zhOptions.some((option) => option.value === 'gemini' && option.label === 'Gemini CLI（Gemini 代理）')).toBe(true);
  });

  it.skipIf(!chrome)('shows a newly issued token once on the successful path', { timeout: 45000 }, async () => {
    const { base, adminToken } = await boot();
    const page = await openDashboard(base);
    await fillCreateForm(page, adminToken, 'fresh-bot');
    await page.click('#bot-form button[type="submit"]');
    await page.waitForSelector('#bot-issued:not([hidden])');
    const token = await page.textContent('#bot-token-value');
    expect(token?.startsWith('bsb_')).toBe(true);
    expect(await page.isHidden('#bot-dialog')).toBe(false);
    await page.click('#bot-dialog-close');
    expect(await page.textContent('#bot-token-value')).toBe('');
  });

  it.skipIf(!chrome)('does not render a late token after the modal is closed and reopened', { timeout: 45000 }, async () => {
    const { base, adminToken } = await boot();
    const page = await openDashboard(base);
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/admin/bots', async (route) => {
      await held;
      await route.continue();
    });
    await fillCreateForm(page, adminToken, 'late-bot');
    await page.click('#bot-form button[type="submit"]');
    await page.click('#bot-dialog-close');
    await page.click('#add-bot');
    expect(await page.isHidden('#bot-form')).toBe(false);
    release?.();
    await page.waitForTimeout(500);
    expect(await page.textContent('#bot-token-value')).toBe('');
    expect(await page.isHidden('#bot-issued')).toBe(true);
    expect(await page.isHidden('#bot-form')).toBe(false);
  });
});
