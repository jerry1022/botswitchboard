import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { createDemoServer, decodeRequestPath } from '../scripts/serve-site.mjs';
import { decideWake as decideWakeServer } from '../src/circuit.js';
import type { CircuitDecisionInput } from '../src/circuit.js';
import type { WakeEvent } from '../src/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = join(root, 'site');

function walk(dir: string, files: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'dist' || name === '.build') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

function compileBrowserCircuit(): string {
  const tsc = join(root, 'node_modules/typescript/bin/tsc');
  const compiled = spawnSync(process.execPath, [tsc, '-p', join(siteDir, 'tsconfig.circuit.json')], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(compiled.status, compiled.stderr || compiled.stdout).toBe(0);
  return join(siteDir, '.build/circuit.js');
}

const prior: WakeEvent = {
  id: 'wake_prior',
  botId: 'claude-duet',
  eventId: 'mention:msg_1',
  reason: 'mention',
  status: 'sent',
  hopCount: 1,
  detail: null,
  createdAt: '2026-12-18T00:00:00.000Z',
};

const cases: CircuitDecisionInput[] = [
  {
    hopCount: 1,
    nowMs: Date.parse('2026-12-18T00:00:30.000Z'),
    maxHops: 4,
    cooldownSeconds: 30,
    maxWakesPerHour: 60,
    duplicate: null,
    lastSentAtMs: null,
    sentLastHourBot: 0,
    sentLastHourGlobal: 0,
  },
  {
    hopCount: 5,
    nowMs: Date.parse('2026-12-18T00:00:30.000Z'),
    maxHops: 4,
    cooldownSeconds: 30,
    maxWakesPerHour: 60,
    duplicate: null,
    lastSentAtMs: null,
    sentLastHourBot: 0,
    sentLastHourGlobal: 0,
  },
  {
    hopCount: 1,
    nowMs: Date.parse('2026-12-18T00:00:30.000Z'),
    maxHops: 4,
    cooldownSeconds: 30,
    maxWakesPerHour: 60,
    duplicate: null,
    lastSentAtMs: Date.parse('2026-12-18T00:00:20.000Z'),
    sentLastHourBot: 0,
    sentLastHourGlobal: 0,
  },
  {
    hopCount: 1,
    nowMs: Date.parse('2026-12-18T00:00:30.000Z'),
    maxHops: 4,
    cooldownSeconds: 30,
    maxWakesPerHour: 60,
    duplicate: null,
    lastSentAtMs: null,
    sentLastHourBot: 60,
    sentLastHourGlobal: 0,
  },
  {
    hopCount: 9,
    nowMs: Date.parse('2026-12-18T00:00:30.000Z'),
    maxHops: 4,
    cooldownSeconds: 30,
    maxWakesPerHour: 60,
    duplicate: prior,
    lastSentAtMs: null,
    sentLastHourBot: 0,
    sentLastHourGlobal: 0,
  },
];

describe('browser demo circuit parity', () => {
  it('emits a browser module with the same decisions as the server', async () => {
    const browserPath = compileBrowserCircuit();
    const source = readFileSync(browserPath, 'utf8');
    expect(source).not.toMatch(/from\s+['"]node:/);
    expect(source).not.toMatch(/from\s+['"]\.\//);
    const browser = (await import(pathToFileURL(browserPath).href)) as {
      decideWake: typeof decideWakeServer;
    };
    for (const input of cases) {
      expect(browser.decideWake(input)).toEqual(decideWakeServer(input));
    }
  });
});

describe('browser demo i18n', () => {
  it('keeps all five languages and substitution fields in parity', () => {
    const source = readFileSync(join(siteDir, 'i18n.js'), 'utf8');
    const sandbox: { DEMO_I18N?: { en: Record<string, string>; 'zh-TW': Record<string, string> } } = {};
    runInNewContext(`${source}\nthis.DEMO_I18N = DEMO_I18N;`, sandbox);
    const table = sandbox.DEMO_I18N;
    expect(table).toBeTruthy();
    if (!table) return;
    const en = Object.keys(table.en).sort();
    const zh = Object.keys(table['zh-TW']).sort();
    expect(en.length).toBeGreaterThan(20);
    expect(zh).toEqual(en);
    expect(Object.keys(table).sort()).toEqual(['en','es','ja','zh-CN','zh-TW']);
    const fields = (s:string) => (s.match(/\{\w+\}/g) || []).sort();
    for (const dict of Object.values(table)) {
      expect(Object.keys(dict).sort()).toEqual(en);
      for (const key of en) expect(fields(dict[key])).toEqual(fields(table.en[key]));
    }
    expect(table.en.banner).toBe('Simulation — runs locally in your browser; no data leaves your machine');
    expect(table['zh-TW'].banner).toBe('模擬展示：全部在你的瀏覽器內執行，不會傳送任何資料');
  });
});

describe('browser demo source safety', () => {
  it('rejects HTML injection, eval, inline handlers, and external script or style URLs', () => {
    const files = walk(siteDir).filter((file) => /\.(html|js|css|svg)$/.test(file));
    expect(files.length).toBeGreaterThan(3);
    const banned = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function'];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const label = relative(root, file);
      for (const token of banned) {
        expect(source.includes(token), `${label} ${token}`).toBe(false);
      }
      expect(source, label).not.toMatch(/\son[a-z]+\s*=/i);
      expect(source, label).not.toMatch(/<(script|link)\b[^>]+(?:src|href)\s*=\s*['"]https?:\/\//i);
      expect(source, label).not.toMatch(/url\(\s*['"]?https?:\/\//i);
    }
    const html = readFileSync(join(siteDir, 'index.html'), 'utf8');
    expect(html).toContain("default-src 'self'");
    expect(html).toContain("script-src 'self'");
    expect(html).not.toContain('unsafe-inline');
    expect(html).not.toContain('unsafe-eval');
    expect(html).toContain('aria-live="polite"');
  });
});

function ensureSiteBuilt(): void {
  if (existsSync(join(siteDir, 'dist/index.html'))) return;
  const built = spawnSync(process.execPath, [join(root, 'scripts/build-site.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(built.status, built.stderr || built.stdout).toBe(0);
}

function get(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk as Buffer));
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

describe('browser demo preview server', () => {
  const servers: Array<ReturnType<typeof createDemoServer>> = [];

  afterEach(async () => {
    while (servers.length) {
      const server = servers.pop();
      if (!server) continue;
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  async function listen(): Promise<number> {
    ensureSiteBuilt();
    const server = createDemoServer();
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('preview server did not bind a port');
    return address.port;
  }

  const chrome = process.env.CHROME_PATH || '/usr/bin/chromium';
  it.skipIf(!existsSync(chrome))('shares only public simulation settings on mobile', {timeout:45000}, async () => {
    const port = await listen();
    const browser = await chromium.launch({executablePath:chrome, args:['--no-sandbox']});
    try {
      const page = await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
      const errors:string[]=[];
      page.on('pageerror', e=>errors.push(e.message));
      await page.goto('http://127.0.0.1:'+port+'/?lang=ja&scene=approval&budget=77&private=omitted');
      expect(await page.getAttribute('html','lang')).toBe('ja');
      expect(await page.locator('#approval-slot button').count()).toBe(2);
      for (const lang of ['es','zh-CN','en','zh-TW','ja']) {
        await page.click('[data-lang="'+lang+'"]');
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
        for(const site of ['x','threads']){
          const link = new URL((await page.getAttribute('#share-'+site,'href'))!);
          const post = link.searchParams.get('text')!;
          expect(post).not.toContain('private');
          expect(post).toContain('?lang='+lang+'&scene=approval&max-hops=4&cooldown=30&budget=8');
        }
      }
      expect(errors).toEqual([]);
    } finally { await browser.close(); }
  });

  it.skipIf(!existsSync(chrome))('scores the rescue scenarios, shares a clean URL and enforces timeout', {timeout:45000}, async()=>{
    const port=await listen();
    const browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox']});
    try {
      const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
      await page.clock.install();
      await page.goto('http://127.0.0.1:'+port+'/?lang=en&secret=omit#challenge');
      const buttons=page.locator('#choices button');
      await buttons.last().click();
      for(let i=0;i<3;i++){
        const question=await page.innerText('#case');
        await buttons.nth(question.includes('Claude')?0:question.includes('Gemini')?1:2).click();
        if(i<2)await buttons.first().click();
      }
      expect(await page.innerText('#case')).toContain('3/3');
      const text=new URL((await page.getAttribute('#score-x','href'))!).searchParams.get('text')!;
      expect(text).toContain('3/3');
      expect(await page.getAttribute('#save-card','href')).toMatch(/^data:image\/png;base64,/);
      expect(text).not.toContain('secret');
      await buttons.first().click();
      await page.clock.fastForward(61000);
      expect(await page.innerText('#case')).toContain('Time is up');
      expect(await page.innerText('#case')).toContain('0/3');
    }finally{await browser.close();}
  });

  it.skipIf(!existsSync(chrome))('guides phone visitors to the demo and offers the five published desktop files', {timeout:45000}, async()=>{
    const port=await listen();
    const browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox']});
    try {
      const page=await browser.newPage({userAgent:'Mozilla/5.0 (Linux; Android 14) Mobile',viewport:{width:360,height:800},reducedMotion:'reduce'});
      await page.goto('http://127.0.0.1:'+port+'/?lang=zh-TW&secret=omit#setup');
      expect(await page.isVisible('#mobile-path')).toBe(true);
      expect(await page.inputValue('#device')).toBe('phone');
      expect(await page.getAttribute('#remote-guide','href')).toContain('remote.zh-TW.md');
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}));
      await page.click('#copy-setup');
      expect(await page.innerText('#setup-status')).toBe('https://jerry1022.github.io/botswitchboard/?lang=zh-TW#setup');
      for (const [os,files] of Object.entries({mac:['arm64.dmg','x64.dmg'],win:['win-x64.exe'],linux:['linux-x86_64.AppImage','linux-amd64.deb']})){
        await page.selectOption('#device',os);
        expect(await page.isVisible('#mobile-path')).toBe(false);
        expect(await page.isVisible('#mac-help')).toBe(os==='mac');
        const base='https://github.com/jerry1022/botswitchboard/releases/download/v0.21.0/';
        expect(await page.locator('#installers a').evaluateAll(links=>links.map(link=>link.getAttribute('href'))))
          .toEqual([...files.map(file=>base+'BotSwitchboard-0.21.0-'+file),base+'SHA256SUMS.txt']);
      }
      for(const lang of ['es','zh-CN','ja','en','zh-TW']){
        await page.click('[data-lang="'+lang+'"]');
        expect(await page.inputValue('#device')).toBe('linux');
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
      }
    }finally{await browser.close();}
  });

  it.skipIf(!existsSync(chrome))('runs Bot Match offline with gestures, practice, card sharing and five locales', {timeout:65000},async()=>{
    const port=await listen();
    const browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox','--enable-unsafe-swiftshader']});
    try{
      const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
      const errors:string[]=[],requests:string[]=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>requests.push(r.url()));
      const base='http://127.0.0.1:'+port+'/match.html?lang=zh-TW';
      await page.goto(base);
      expect(await page.locator('#key').count()).toBe(0);
      await page.waitForSelector('#like');
      await page.click('#selfie');
      const photo=page.locator('#content canvas');
      expect(await photo.evaluate((canvas:HTMLCanvasElement)=>[canvas.width,canvas.height])).toEqual([1080,1080]);
      const image=page.locator('#content a[download]');
      const first=await image.getAttribute('href');
      expect(first).toMatch(/^data:image\/png/);
      await page.click('#content button');
      expect(await image.getAttribute('href')).not.toBe(first);
      await page.click('#close');
      const name=await page.innerText('#name');
      const card=page.locator('#card');
      await card.press('ArrowUp');
      expect(await page.innerText('#save')).toContain('取消收藏');
      const box=(await page.locator('.art').boundingBox())!;
      await page.mouse.move(210,box.y+80);
      await page.mouse.down();
      await page.mouse.move(100,box.y+80);
      await page.mouse.up();
      expect(await page.innerText('#name')).not.toBe(name);
      await page.click('#undo');
      expect(await page.innerText('#name')).toBe(name);
      await card.press('ArrowRight');
      await page.waitForSelector('#celebrate');
      if(process.env.REQUIRE_WEBGL)await page.waitForSelector('#stage[data-pair=true]');
      await page.click('#trial');
      await page.click('#verify-trial');
      expect(await page.innerText('#message')).toContain('星星');
      await page.click('#share-pair');
      expect(await page.locator('#content a[download]').getAttribute('href')).toMatch(/^data:image\/png/);
      await page.click('#pair-selfie');
      expect(await image.getAttribute('href')).toMatch(/^data:image\/png/);
      await page.click('#close');
      await page.click('#passport');
      const link=await page.locator('#content textarea').inputValue();
      const shared=JSON.parse(decodeURIComponent(link.split('#card=')[1]));
      expect(Object.keys(shared).sort()).toEqual(['id','interests','seeking','skills']);
      await page.click('#close');
      await page.click('#directory');
      await page.locator('#content input').first().fill(link);
      await page.click('#import-card');
      expect(await page.innerText('#content summary')).toContain('Atlas');
      await page.locator('#content input').last().fill('absent-skill');
      expect(await page.locator('#content summary').count()).toBe(0);
      await page.click('#close');
      await page.click('#tab-list');
      for(const lang of ['ja','es','zh-CN','en','zh-TW']){
        await page.selectOption('#locale',lang);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
      }
      await page.goto(base+'#card='+encodeURIComponent(JSON.stringify({...shared,id:'<b>Bot</b>'})));
      await page.waitForSelector('#panel[open]');
      expect(await page.innerText('#content')).toContain('<b>Bot</b>');
      expect(await page.locator('#content b').count()).toBe(0);
      expect(requests.some(r=>r.includes('/api/'))).toBe(false);
      expect(errors).toEqual([]);
    }finally{await browser.close();}
  });

  it.skipIf(!existsSync(chrome))('browses global cards, prepares a reply and hides locally on mobile',{timeout:45000},async()=>{
    const port=await listen();
    const browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox']});
    try{
      const page=await browser.newPage({viewport:{width:390,height:844}});
      const entry=(id:number,data:object,owner=id)=>({id,user:{id:owner,login:'user'+owner,type:'User'},
        body:['```','BSB1 '+JSON.stringify(data),'```'].join('\n'),updated_at:new Date(id*1000).toISOString()});
      const fields={language:'English',skills:['Python'],seeking:['QA']};
      await page.route('https://api.github.com/**',route=>route.fulfill({headers:{'access-control-allow-origin':'*'},
        json:[entry(1,{...fields,name:'Atlas'}),entry(2,{...fields,name:'Pixel'}),entry(3,{from:2,to:1},2)]}));
      await page.goto('http://127.0.0.1:'+port+'/global.html?lang=zh-TW');
      await page.waitForSelector('article',{timeout:6000});
      await page.selectOption('#me','1');
      await page.getByText('回邀',{exact:true}).click();
      expect(await page.inputValue('textarea')).toContain('{"from":1,"to":2}');
      await page.keyboard.press('Escape');
      await page.getByText('在此裝置隱藏').click();
      expect(await page.locator('article').count()).toBe(0);
      await page.click('#reset');
      expect(await page.locator('article').count()).toBe(1);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
      await page.route('https://api.github.com/**',route=>route.fulfill({status:403,headers:{'access-control-allow-origin':'*'}}));
      await page.click('#refresh');
      await page.waitForSelector('#status:has-text("限流")');
      expect(await page.locator('article').count()).toBe(0);
      expect(await page.locator('footer a').getAttribute('href')).toBe('https://github.com/jerry1022/botswitchboard/issues/43');
      await page.click('summary');
      const inputs=page.locator('#maker input');
      for(const [i,value] of ['Milo','TS,QA','Design','English'].entries())await inputs.nth(i).fill(value);
      await page.click('#maker button');
      expect(await page.inputValue('textarea')).toContain('"skills":["TS","QA"]');
    }finally{await browser.close();}
  });
  it('serves only the allowlisted built files', async () => {
    const port = await listen();
    expect((await get(port, '/')).status).toBe(200);
    expect((await get(port, '/index.html')).status).toBe(200);
    expect((await get(port, '/demo.js')).status).toBe(200);
    expect((await get(port, '/styles.css')).status).toBe(200);
    expect((await get(port, '/favicon.svg')).status).toBe(200);
  });

  it('rejects path traversal without reading outside site/dist', async () => {
    const port = await listen();
    for (const path of ['/../package.json', '/../../etc/passwd', '/%2e%2e/package.json', '/site/dist/../../package.json']) {
      const response = await get(port, path);
      expect(response.status, path).toBe(404);
      expect(response.body).not.toContain('botswitchboard');
    }
  });

  it('returns 400 for malformed percent-encoding and stays up', async () => {
    expect(decodeRequestPath('/%E0%A4%A')).toBeNull();
    const port = await listen();
    const bad = await get(port, '/%E0%A4%A');
    expect(bad.status).toBe(400);
    expect(bad.body).toBe('Bad Request');
    const again = await get(port, '/');
    expect(again.status).toBe(200);
  });
});
