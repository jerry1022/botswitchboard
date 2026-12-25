import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { chromium } from 'playwright-core';
import { mobileService, workspacePath } from '../src/remote.js';
import { Switchboard } from '../src/service.js';
import { Store } from '../src/store.js';
import { DEFAULT_CIRCUIT } from '../src/types.js';
import { buildInitialConfig,syncBots } from '../src/config.js';

const clean: Array<()=>Promise<void>>=[];
afterEach(async()=>{while(clean.length)await clean.pop()!();});

async function fixture(name='alpha'){
  const root=mkdtempSync(join(tmpdir(),'bsb-mobile-'));
  const dir=dirname(workspacePath(name,root));
  const dbfile=join(dir,'botswitchboard.db');
  const store=new Store(dbfile);
  const file=buildInitialConfig();
  syncBots(store,file.bots);
  const board=new Switchboard({store,circuit:DEFAULT_CIRCUIT,allowPrivateWebhooks:false,publicUrl:'http://127.0.0.1'});
  const db=new DatabaseSync(dbfile);
  const send=vi.fn(async()=>({statusCode:201,headers:{},body:''}));
  const svc=mobileService(db,board,dir,name,send);
  svc.daily();
  const owner=readFileSync(join(dir,'mobile-owner.key'),'utf8');
  const server=svc.app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+(server.address() as {port:number}).port;
  clean.push(async()=>{
    await new Promise<void>(done=>server.close(()=>done()));
    db.close();store.close();rmSync(root,{recursive:true,force:true});
  });
  const api=(url:string,key=owner,body?:unknown,method=body?'POST':'GET')=>fetch(base+'/api/'+url,{
    method,headers:{Authorization:'Bearer '+key,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,
  });
  return {api,svc,base,owner,board,dir,send,bot:file.bots[0].id};
}

it('isolates mobile users, scopes writes and revokes access',async()=>{
  const a=await fixture(),b=await fixture('beta');
  expect((await b.api('home',a.owner)).status).toBe(401);
  const viewer=await (await a.api('users',a.owner,{name:'guest',role:'viewer'})).json();
  const op=await (await a.api('users',a.owner,{name:'worker',role:'operator'})).json();
  expect((await a.api('users',op.token)).status).toBe(403);
  expect((await a.api('tasks',viewer.token,{title:'Demo'})).status).toBe(403);
  expect((await a.api('tasks',op.token,{title:'Demo'})).status).toBe(201);
  expect((await (await b.api('home')).json()).tasks).toEqual([]);
  expect((await (await a.api('home',viewer.token)).json()).tasks[0].title).toBe('Demo');
  await a.api('users/worker',a.owner,undefined,'DELETE');
  expect((await a.api('home',op.token)).status).toBe(401);
  expect((await a.api('users/owner',a.owner,undefined,'DELETE')).status).toBe(403);
});

it('sends one generic push per new pending approval and honors decisions',async()=>{
  const a=await fixture();
  const sub={endpoint:'https://fcm.googleapis.com/example',keys:{auth:'x'.repeat(22),p256dh:'y'.repeat(87)}};
  expect((await a.api('push',a.owner,sub)).ok).toBe(true);
  const approval=await a.board.requestApproval(a.bot,{action:'release',summary:'demo approval'});
  await a.svc.notify();await a.svc.notify();
  expect(a.send).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(a.send.mock.calls)).not.toContain('demo approval');
  expect((await a.api('approvals/'+approval.id,a.owner,{decision:'approved'})).ok).toBe(true);
  expect((await a.board.getApproval(null,approval.id)).status).toBe('approved');
  expect((await a.api('pause',a.owner,{paused:true})).status).toBe(200);
  expect(a.board.killSwitchSnapshot().wakesPaused).toBe(true);
});

it('rotates seven readable snapshots and preserves task data',async()=>{
  const a=await fixture();
  await a.api('tasks',a.owner,{title:'Backup test'});
  const now=Date.now()+1000;
  for(let i=0;i<8;i++)a.svc.snapshot(now+i);
  const files=readdirSync(join(a.dir,'backups')).sort();
  expect(files).toHaveLength(7);
  const restored=new DatabaseSync(join(a.dir,'backups',files[6]),{readOnly:true});
  expect(restored.prepare('SELECT title FROM board_tasks').get()?.title).toBe('Backup test');
  restored.close();
});

const chrome=process.env.CHROME_PATH||'/usr/bin/chromium';
it.skipIf(!existsSync(chrome))('runs the phone console without caching authenticated responses',{timeout:50000},async()=>{
  const a=await fixture();
  const browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(a.base);
    await page.fill('#key',a.owner);
    await page.click('#login button');
    await page.waitForSelector('#admin');
    await page.fill('#title','Phone test');
    await page.route('**/api/tasks',async route=>{
      await route.fetch();
      await route.abort();
    },{times:1});
    await page.click('#create button');
    await page.waitForSelector('#create button:enabled');
    await page.click('#create button');
    await page.waitForSelector('#tasks .row');
    expect(await page.locator('#tasks .row').count()).toBe(1);
    expect(await page.textContent('#tasks')).toContain('Phone test');
    expect(await page.evaluate(()=>document.body.scrollWidth)).toBeLessThanOrEqual(390);
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    expect(await page.evaluate(async()=>!!(await caches.match('/api/home')))).toBe(false);
    await page.click('#admin details summary');
    await page.fill('#subject','Release');
    await page.fill('#version','v1');
    await page.fill('#content','Changes');
    await page.click('#deliver button');
    await page.waitForSelector('#share:not(:empty)');
    const guest=await browser.newPage({viewport:{width:375,height:820}});
    guest.on('dialog',d=>d.accept());
    await guest.goto((await page.textContent('#share'))!);
    await guest.waitForSelector('#respond');
    expect(guest.url()).not.toContain('#');
    await guest.fill('#note','Adjust layout');
    await guest.click('[value=changes]');
    await guest.waitForSelector('#status:text("Adjust layout")');
    await page.click('#refresh');
    await page.click('#reviews summary:text("退回修改"),#reviews summary:text("Changes")');
    page.once('dialog',d=>d.accept());
    await page.click('#reviews button:last-child');
    expect(await page.inputValue('#title')).toContain('Adjust layout');
    await page.click('#logout');
    expect(await page.isVisible('#login')).toBe(true);
  } finally {await browser.close();}
});

it('scopes delivery links to one immutable review and records a single decision',async()=>{
  const a=await fixture();
  const item={title:'Preview',version:'v1',content:'Example'};
  const op=await (await a.api('users',a.owner,{name:'worker',role:'operator'})).json();
  expect((await a.api('deliveries',op.token,item)).status).toBe(403);
  expect((await a.api('deliveries',op.token)).status).toBe(403);
  const link=await (await a.api('deliveries',a.owner,item)).json();
  const review=(body?:unknown)=>fetch(a.base+'/review',{method:body?'POST':'GET',
    headers:{Authorization:'Bearer '+link.token,'content-type':'application/json'},body:JSON.stringify(body)});
  expect((await a.api('home',link.token)).status).toBe(401);
  expect(await (await review()).json()).toMatchObject(item);
  expect((await review({decision:'changes'})).status).toBe(400);
  const results=await Promise.all([review({decision:'approved'}),review({decision:'changes',note:'update'})]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  const log=await (await a.api('deliveries')).text();
  expect(log).not.toContain(link.token);
  expect((await a.api('deliveries/'+link.id,a.owner,undefined,'DELETE')).ok).toBe(true);
  expect((await review()).status).toBe(404);
});

it('deduplicates a lost phone response and rejects mismatched payloads',async()=>{
  const a=await fixture();
  const send=(title:string)=>fetch(a.base+'/api/tasks',{method:'POST',headers:{Authorization:'Bearer '+a.owner,
    'content-type':'application/json','Idempotency-Key':'same-request-123456789'},body:JSON.stringify({title})});
  expect(await (await send('demo')).json()).toEqual(await (await send('demo')).json());
  expect((await send('different')).status).toBe(409);
  expect((await (await a.api('home')).json()).tasks).toHaveLength(1);
});
