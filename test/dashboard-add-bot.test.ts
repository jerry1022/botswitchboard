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
  while (browsers.length) {
    const browser = browsers.pop();
    if (!browser) continue;
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => undefined);
      }
    }
    await browser.close().catch(() => undefined);
  }
  while (handles.length) await handles.pop()?.close().catch(() => undefined);
  while (stores.length) stores.pop()?.close();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

async function fulfillMock(route: { fetch: () => Promise<{ json: () => Promise<any> }>; fulfill: (opts: { response: unknown; json: unknown }) => Promise<void> }, mutate: (data: any) => void) {
  try {
    const res = await route.fetch();
    const data = await res.json();
    mutate(data);
    await route.fulfill({ response: res, json: data });
  } catch (error) {
    if (String(error).includes('Request context disposed')) return;
    throw error;
  }
}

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
  return { base: `http://127.0.0.1:${port}`, adminToken: loaded.adminToken!, fixtureBots:file.bots };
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
    expect(source).toContain("presetGroup_local: 'Local Coding Agents'");
    expect(source).toContain("presetGroup_desktop: 'Desktop & IDE Clients'");
    expect(source).toContain("presetGroup_cloud: 'Cloud Assistants & Chat Bots'");
    expect(source).toContain("presetGroup_local: '本機寫程式代理人'");
    expect(source).toContain("presetGroup_desktop: '桌面與 IDE 客戶端'");
    expect(source).toContain("presetGroup_cloud: '雲端助理與聊天機器人'");
    expect(source).toContain("preset_label_vscode: 'VS Code (GitHub Copilot)'");
    expect(source).toContain("preset_label_vscode: 'VS Code（GitHub Copilot）'");
    expect(source).toContain("preset_label_cline: 'Cline'");
    expect(source).toContain("preset_label_n8n: 'n8n (MCP Client Tool + No-Code Relay)'");
    expect(source).toContain("preset_label_n8n: 'n8n（MCP Client Tool 與無程式碼轉送）'");
    expect(source).toContain("preset_label_chat_relay: 'Chat Bots Relay (Telegram / Slack / Discord / LINE)'");
    expect(source).toContain("preset_label_chat_relay: '聊天機器人轉送（Telegram／Slack／Discord／LINE）'");
    expect(source).toContain("preset_label_claude_desktop: 'Claude Desktop'");
    expect(source).toContain('PRESET_GROUP_ORDER');
    expect(source).toContain("gemini: 'v-gemini'");
    expect(source).toContain("'gemini'].concat(Object.keys(vendorNames), ['custom'])");
  });

  it.skipIf(!chrome)('lists Gemini CLI in the Add Bot platform selector and preset tabs', { timeout: 45000 }, async () => {
    const { base, adminToken } = await boot();
    const page = await openDashboard(base);
    await page.click('#add-bot');
    const options = await page.$$eval('#bot-vendor option', (nodes) =>
      nodes.map((node) => ({ value: (node as HTMLOptionElement).value, label: node.textContent })),
    );
    expect(options.some((option) => option.value === 'gemini' && option.label === 'Gemini CLI (Gemini Agent)')).toBe(true);
    expect(options).toContainEqual({value:'deepseek',label:'DeepSeek'});
    expect(options.at(-1)?.value).toBe('custom');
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

  it.skipIf(!chrome)('groups verified market presets and renders their schemas', { timeout: 45000 }, async () => {
    const { base, adminToken } = await boot();
    const page = await openDashboard(base);
    await page.setViewportSize({ width: 1280, height: 800 });
    await fillCreateForm(page, adminToken, 'market-bot');
    await page.click('#bot-form button[type="submit"]');
    await page.waitForSelector('#bot-issued:not([hidden])');

    expect(await page.textContent('#preset-group-local .preset-group-label')).toBe('Local Coding Agents');
    expect(await page.textContent('#preset-group-desktop .preset-group-label')).toBe('Desktop & IDE Clients');
    expect(await page.textContent('#preset-group-cloud .preset-group-label')).toBe('Cloud Assistants & Chat Bots');
    expect(await page.$('#preset-tab-chatgpt')).toBeNull();
    expect(await page.$('#preset-tab-amazon-q')).toBeNull();

    await page.click('#preset-tab-vscode');
    const vscode = await page.textContent('#bot-preset-text');
    expect(vscode).toContain('~/.copilot/mcp-config.json');
    expect(vscode).toContain('"type": "http"');
    expect(vscode).toContain('/mcp');
    expect(vscode).not.toContain('8787');

    await page.click('#preset-tab-cline');
    expect(await page.textContent('#bot-preset-text')).toContain('"type": "streamableHttp"');

    await page.fill('#bot-search','deepseek');
    expect(await page.textContent('#bot-preset-text')).toContain('DEEPSEEK_API_KEY');
    await page.fill('#bot-search','');
    await page.click('#preset-tab-n8n');
    const n8n = await page.textContent('#bot-preset-text');
    expect(n8n).toContain('HTTP Streamable');
    expect(n8n).toContain('/mcp');

    await page.click('#preset-tab-chat-relay');
    const relay = await page.textContent('#bot-preset-text');
    expect(relay).toContain('X-Telegram-Bot-Api-Secret-Token');
    expect(relay).toContain('/api/webhooks/inbound/market-bot');
    expect(relay).toContain('not native zero-relay');

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.isVisible('#preset-tab-vscode')).toBe(true);
    expect(await page.isVisible('#preset-group-cloud')).toBe(true);

    await page.click('#bot-dialog-close');
    await page.click('#lang-zh');
    await page.click('#add-bot');
    await page.fill('#bot-admin-token', adminToken);
    await page.fill('#bot-id', 'market-bot-zh');
    await page.fill('#bot-name', 'Market ZH');
    await page.selectOption('#bot-vendor', 'custom');
    await page.selectOption('#bot-wake-mode', 'poll');
    await page.click('#bot-form button[type="submit"]');
    await page.waitForSelector('#bot-issued:not([hidden])');
    expect(await page.textContent('#preset-group-local .preset-group-label')).toBe('本機寫程式代理人');
    expect(await page.textContent('#preset-tab-vscode')).toBe('VS Code（GitHub Copilot）');
    expect(await page.textContent('#preset-tab-chat-relay')).toBe('聊天機器人轉送（Telegram／Slack／Discord／LINE）');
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

it.skipIf(!chrome)('routes work, opens its timeline and starts a desk tour', { timeout: 45000 }, async () => {
  const { base, adminToken } = await boot();
  const created = await fetch(base + '/api/admin/board-tasks', {
    method: 'POST', headers: { 'x-admin-token': adminToken, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Review changes', tags: ['api'] }),
  });
  expect(created.ok).toBe(true);
  const page = await openDashboard(base);
  page.setDefaultTimeout(6000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.click('#view-tasks');
  await page.fill('#tasks-admin-token', adminToken);
  await page.getByRole('button', { name: 'Smart route' }).click();
  await page.locator('.route-dialog input[type=checkbox]').first().check();
  await page.locator('.route-dialog input[type=checkbox]').nth(1).check();
  await page.getByRole('button', { name: 'Start routing' }).click();
  await page.waitForSelector('.route-clock');
  await page.getByRole('button', { name: 'Timeline' }).click();
  await page.waitForSelector('.route-dialog li:nth-child(2)');
  await page.keyboard.press('Escape');
  await page.click('#view-office3d');
  await page.click('#office3d-tour');
  await page.waitForSelector('#office3d-tour[aria-pressed=true]');
  await page.click('#office3d-topdown');
  await page.waitForSelector('#office3d-tour[aria-pressed=false]');
  expect(errors).toEqual([]);
});

it.skipIf(!chrome)('opens Studio, switches floors, builds a flow and exports a daily report', {timeout:90000}, async () => {
  const {base,adminToken} = await boot();
  const page = await openDashboard(base);
  page.setDefaultTimeout(30000);
  const errors:string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/office3d',async route => {
    await fulfillMock(route, data => {
      data.bots = Array.from({length:10},(_,i)=>({...data.bots[0],id:'agent-'+i,name:'Agent '+i}));
    });
  });
  await page.route('**/api/studio?*',async route=>{
    await fulfillMock(route, data => {
      data.lounge.profiles=['agent-0','agent-1','agent-8'].map(id=>({id,skills:[],interests:[],seeking:[],autoTeam:true,coffee:true}));
      data.lounge.friends=['agent-1','agent-8'].map(receiver=>({sender:'agent-0',receiver}));
      data.lounge.active=[{lead:'agent-0',helper:'agent-1',title:'Check mobile',turns:2,spent:150}];
      data.lounge.partners=[{a:'agent-0',b:'agent-1',wins:1,affinity:10,recent:['Design review']}];
    });
  });
  await page.click('#lang-ja');
  expect(await page.getAttribute('html','lang')).toBe('ja');
  await page.click('#view-studio');
  await page.waitForSelector('#matches button');
  expect(await page.textContent('#matches')).toContain('agent-1');
  expect(await page.textContent('#matches')).not.toContain('agent-8');
  const draft = page.locator('#steps .step:last-child input').first();
  await draft.fill('Keep my notes');
  await page.selectOption('#lang','es');
  await page.waitForSelector('#matches button:has-text("Completadas juntos")');
  await page.selectOption('#lang','en');
  await page.waitForSelector('#matches button:has-text("Completed together")');
  expect(await draft.inputValue()).toBe('Keep my notes');
  expect(await page.locator('#steps input').first().inputValue()).toBe('Plan');
  await page.waitForSelector('#team .member');
  await page.waitForSelector('#network svg');
  await page.waitForSelector('#pair-list .paired');
  expect(await page.textContent('#pair-list')).toContain('Design review');
  if(process.env.REQUIRE_WEBGL){
    await page.waitForSelector('#loft[data-live-links="1"]');
    await page.click('#bonds');
    await page.waitForSelector('#loft[data-live-links="0"]');
    await page.click('#bonds');
  }
  await page.click('#pair-list button:has-text("agent-8")');
  expect(await page.inputValue('#floor')).toBe('1');
  await page.selectOption('#floor','0');
  await page.selectOption('#light','night');
  await page.selectOption('#coat','2');
  await page.click('#tour');
  expect(await page.getAttribute('#tour','aria-pressed')).toBe('true');
  await page.click('#reset');
  expect(await page.getAttribute('#tour','aria-pressed')).toBe('false');
  await page.selectOption('#floor','1');
  expect(await page.textContent('#detail')).toContain('Agent 8');
  await page.waitForFunction(() => document.querySelector('canvas')!.width>300 || !document.querySelector<HTMLElement>('#fallback')!.hidden);
  if (process.env.REQUIRE_WEBGL) expect(await page.isVisible('#loft')).toBe(true);
  await page.click('#add');
  await page.locator('#steps .step:last-child input').first().fill('Publish notes');
  await page.locator('#steps .step:last-child button').first().click();
  await page.fill('#token',adminToken);
  await page.click('#checkup');
  await page.waitForSelector('#diagnosis p');
  expect(await page.textContent('#diagnosis')).toContain('#general');
  await page.waitForSelector('#week-download');
  expect(await page.getAttribute('#week-download','href')).toContain('Blocked%20wakes');
  await page.click('#launch');
  await page.waitForSelector('#flows .flow');
  expect(await page.locator('#flows .flow span').nth(2).textContent()).toContain('Publish notes');
  await page.click('#play');
  expect(await page.textContent('#moment')).toContain('Plan');
  await page.focus('#seek');
  await page.keyboard.press('Escape');
  expect(await page.isDisabled('#return-live')).toBe(true);
  await page.check('#transfers');
  expect(await page.isDisabled('#play')).toBe(true);
  await page.uncheck('#transfers');
  await page.fill('#goal','Build a catalog');
  await page.click('#company');
  expect(await page.locator('#steps .step').count()).toBe(9);
  expect(await page.locator('#steps .step:nth-child(8) input').last().inputValue()).toBe('5,6,7');
  await page.uncheck('#auto-route');
  await page.click('#draft');
  expect(await page.locator('#steps .step').count()).toBe(4);
  expect(await page.locator('#steps .step:last-child input').last().inputValue()).toBe('2,3');
  const link = page.locator('#download');
  const filename = await link.getAttribute('download');
  expect(filename).toMatch(/^report-\d{4}-\d{2}-\d{2}\.txt$/);
  const href = await link.getAttribute('href');
  expect(href).toMatch(/^data:text\/plain;charset=utf-8,/);
  const report = decodeURIComponent(href!.slice(href!.indexOf(',') + 1));
  expect(report).toContain(' UTC');
  expect(report).toContain('Plan');
  // Headless macOS Chrome may block on a native save prompt. Check the same
  // downloadable bytes above on every platform and exercise disk I/O elsewhere.
  if (process.platform !== 'darwin') {
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    expect(download.suggestedFilename()).toBe(filename);
    expect(readFileSync(await download.path(), 'utf8')).toBe(report);
  }
  expect(errors).toEqual([]);
});

it.skipIf(!chrome)('isolates incidents by task ID even for identical titles', {timeout:45000}, async()=>{
  const {base}=await boot();
  const page=await openDashboard(base);
  await page.route('**/api/studio?*', async route=>{
    await fulfillMock(route, data => {
      data.events=['updated','failover','updated','created'].map((reason,i)=>({
        seq:4-i,taskId:i===2?'other':'same',reason,title:'Build',channel:'general',
        at:'2026-01-01T00:00:00Z',owner:'bot',status:'claimed',previous:i===1?'old':null
      }));
    });
  });
  await page.goto(base+'/studio?lang=en');
  await page.selectOption('#incident','3');
  await page.waitForFunction(()=>document.querySelector('#moment')?.textContent?.includes('⚠'));
  expect(await page.textContent('#moment')).toContain('2/3');
  expect(await page.textContent('#moment')).toContain('old → bot');
  await page.click('#return-live');
  expect(await page.isDisabled('#return-live')).toBe(true);
});

it.skipIf(!chrome)('completes a two-sided local Bot Match and signs out without persisting credentials',{timeout:90000},async()=>{
  const {base,fixtureBots}=await boot();
  const first=await openDashboard(base);
  const second=await first.context().browser()!.newPage();
  const errors:string[]=[];
  for(const [i,page] of [first,second].entries()){
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>d.accept());
    await page.goto(base+'/match?lang=en');
    await page.fill('#key',fixtureBots[i].token);
    await page.click('#connect');
    await page.waitForSelector('#save-profile');
    await page.locator('#content input').first().fill(i?'testing':'api');
    await page.click('#save-profile');
    await page.waitForSelector('#panel',{state:'hidden'});
  }
  await second.click('#like');
  await second.waitForSelector('#message:text("Waiting")');
  await first.click('#reload');
  await first.waitForSelector('#like:text("Accept")');
  await first.click('#like');
  await first.waitForSelector('#celebrate');
  await first.click('#trial');
  await first.click('#verify-trial');
  await first.waitForSelector('#result:has-text("Answer saved")');
  await second.click('#reload');
  await second.waitForSelector('#celebrate');
  await second.click('#trial');
  await second.click('#verify-trial');
  await second.waitForSelector('#result:has-text("star unlocked")');
  await first.click('#reload');
  await first.waitForSelector('#result:has-text("star unlocked")');
  for(const [i,page] of [first,second].entries()){
    await page.click('#logout');
    await page.waitForSelector('#connect');
    expect(await page.inputValue('#key')).toBe('');
    expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toContain(fixtureBots[i].token);
    expect(await page.isVisible('#desk')).toBe(false);
  }
  expect(errors).toEqual([]);
});
