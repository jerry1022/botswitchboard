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
  return {api,svc,base,owner,board,dir,send,db,store,peer:file.bots[1].id,bot:file.bots[0].id};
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

async function stuck(){
  const a=await fixture();
  for(const id of [a.bot,a.peer])await a.board.lounge(id,{action:'join',autoTeam:true,autoMatch:true,interests:['api'],skills:['testing']});
  const {id}=await a.board.createBoardTask(a.bot,{title:'Review mobile checkout',channel:'general',tags:['testing']});
  await a.board.claimBoardTask(a.bot,id);
  await a.board.updateBoardTask(a.bot,{taskId:id,status:'in_progress',checkpoint:{progress:'API ready',next:'Run tests'},
    usage:{event_id:'cost-1',input_tokens:1000,output_tokens:800,usd:.14,estimated:false}});
  expect(a.board.rescueCards()).toEqual([]);
  a.store.updateBoardTask(id,{updatedAt:new Date(Date.now()-40*60000).toISOString()});
  const home=async()=> (await a.api('home')).json();
  const card=(await home()).rescue.cards[0];
  return {...a,id,home,card,path:'rescue/'+id};
}

it('only allows a current rescue card and preserves checkpoints across transfer',async()=>{
  const a=await stuck();
  expect(a.card.preview).toMatchObject({blocked:null,load:0,matched:['testing'],missing:[]});
  expect(a.card).toMatchObject({helper:a.peer,owner:a.bot,usd:.14,progress:'API ready',next:'Run tests'});
  const viewer=await (await a.api('users',a.owner,{name:'visitor',role:'viewer'})).json();
  expect((await (await a.api('home',viewer.token)).json()).rescue).toBeUndefined();
  const data={revision:a.card.revision,action:'transfer',target:a.card.replacement};
  expect((await a.api(a.path,viewer.token,data)).status).toBe(403);
  expect((await a.api(a.path,a.owner,{...data,target:a.bot})).status).toBe(409);
  const results=await Promise.all([a.api(a.path,a.owner,data),a.api(a.path,a.owner,data)]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  const task=a.store.getBoardTask(a.id)!;
  expect(task.claimedBy).toBe(data.target);
  expect(a.store.studio.restore([task],data.target)[0]).toMatchObject({resume:{next:'Run tests'}});
  await a.board.updateBoardTask(data.target,{taskId:a.id,status:'done'});
  expect((await a.home()).rescue.stats.recovered).toBe(1);
});

it('holds one task until resumed and blocks outdated assistance',async()=>{
  const a=await stuck();
  const assist={action:'assist',revision:a.card.revision,target:a.peer};
  expect((await a.api(a.path,a.owner,{action:'hold',revision:a.card.revision})).ok).toBe(true);
  await expect(a.board.updateBoardTask(a.bot,{taskId:a.id,status:'done'})).rejects.toMatchObject({code:'paused'});
  expect((await a.api(a.path,a.owner,assist)).status).toBe(409);
  const hold=(await a.home()).rescue.cards[0];
  expect(hold.held).toBe(1);
  expect((await a.api(a.path,a.owner,{action:'resume',revision:hold.revision})).ok).toBe(true);
  await a.board.updateBoardTask(a.bot,{taskId:a.id,status:'done'});
});

it('rejects private, loopback and non-allowlisted push endpoints',async()=>{
  const a=await fixture();
  const keys={auth:'x'.repeat(22),p256dh:'y'.repeat(87)};
  for(const endpoint of [
    'https://127.0.0.1/push',
    'https://localhost/push',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/push',
    'http://fcm.googleapis.com/example',
    'https://evil.example/push',
    'https://fcm.googleapis.com:8443/example',
  ]){
    expect((await a.api('push',a.owner,{endpoint,keys})).status).toBe(400);
  }
  expect(a.db.prepare('SELECT count(*) AS n FROM mobile_push').get()?.n).toBe(0);
});

it('sends only generic flags, a 5s timeout, and keeps the VAPID private key off the API',async()=>{
  const a=await fixture();
  const sub={endpoint:'https://fcm.googleapis.com/example',keys:{auth:'x'.repeat(22),p256dh:'y'.repeat(87)}};
  await a.api('push',a.owner,sub);
  const approval=await a.board.requestApproval(a.bot,{action:'release',summary:'secret task title'});
  await a.svc.notify();
  expect(a.send).toHaveBeenCalledTimes(1);
  const [sentSub,payload,options]=a.send.mock.calls[0]!;
  expect(sentSub).toMatchObject(sub);
  expect(JSON.parse(String(payload))).toEqual({alert:true,rescue:false});
  expect(String(payload)).not.toContain('secret task title');
  expect(String(payload)).not.toContain(approval.id);
  expect(options).toMatchObject({timeout:5000,TTL:300});
  const home=await (await a.api('home')).json();
  const stored=JSON.parse(readFileSync(join(a.dir,'push-keys.json'),'utf8'));
  expect(home.publicKey).toBe(stored.publicKey);
  expect(JSON.stringify(home)).not.toContain(stored.privateKey);
  expect(JSON.stringify(home)).not.toContain(a.owner);
});

it('drops gone push endpoints and keeps the subscription after other failures or timeouts',async()=>{
  const a=await fixture();
  const sub={endpoint:'https://fcm.googleapis.com/example',keys:{auth:'x'.repeat(22),p256dh:'y'.repeat(87)}};
  await a.api('push',a.owner,sub);
  await a.board.requestApproval(a.bot,{action:'release',summary:'keep private'});
  a.send.mockRejectedValueOnce(Object.assign(new Error('gone'),{statusCode:410}));
  await a.svc.notify();
  expect(a.db.prepare('SELECT count(*) AS n FROM mobile_push').get()?.n).toBe(0);

  await a.api('push',a.owner,sub);
  a.send.mockRejectedValueOnce(Object.assign(new Error('missing'),{statusCode:404}));
  await a.svc.notify();
  expect(a.db.prepare('SELECT count(*) AS n FROM mobile_push').get()?.n).toBe(0);

  await a.api('push',a.owner,sub);
  a.send.mockRejectedValueOnce(Object.assign(new Error('upstream'),{statusCode:500}));
  await a.svc.notify();
  expect(a.db.prepare('SELECT count(*) AS n FROM mobile_push').get()?.n).toBe(1);
  a.send.mockRejectedValueOnce(new Error('Socket timeout'));
  await a.svc.notify();
  expect(a.db.prepare('SELECT count(*) AS n FROM mobile_push').get()?.n).toBe(1);
  expect(a.send.mock.calls.at(-1)?.[2]).toMatchObject({timeout:5000,TTL:300});
});

it('does not send a stored subscription that fails the push allow-list',async()=>{
  const a=await fixture();
  const sub={endpoint:'https://fcm.googleapis.com/example',keys:{auth:'x'.repeat(22),p256dh:'y'.repeat(87)}};
  await a.api('push',a.owner,sub);
  a.db.prepare('UPDATE mobile_push SET subscription=? WHERE endpoint=?')
    .run(JSON.stringify({endpoint:'https://127.0.0.1/steal',keys:sub.keys}),sub.endpoint);
  await a.board.requestApproval(a.bot,{action:'release',summary:'blocked endpoint'});
  await a.svc.notify();
  expect(a.send).not.toHaveBeenCalled();
  expect(a.db.prepare('SELECT count(*) AS n FROM mobile_push').get()?.n).toBe(1);
});

it('deduplicates generic rescue notifications and pairs without transferring ownership',async()=>{
  const a=await stuck();
  const sub={endpoint:'https://fcm.googleapis.com/example',keys:{auth:'x'.repeat(22),p256dh:'y'.repeat(87)}};
  await a.api('push',a.owner,sub);
  await a.svc.notify();await a.svc.notify();
  expect(a.send).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(a.send.mock.calls)).not.toContain(a.card.title);
  expect((await a.api(a.path,a.owner,{action:'assist',target:a.peer,revision:a.card.revision})).ok).toBe(true);
  expect(await a.board.lounge(a.peer)).toMatchObject({active:[{task:a.id,lead:a.bot,helper:a.peer}]});
  expect(a.store.getBoardTask(a.id)?.claimedBy).toBe(a.bot);
});

it.skipIf(!existsSync(chrome))('confirms task hold and resume on mobile',{timeout:45000},async()=>{
  const a=await stuck();
  const browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.on('dialog',d=>d.accept());
    await page.goto(a.base);
    await page.fill('#key',a.owner);
    await page.click('#login button');
    await page.waitForSelector('#rescues article');
    expect(await page.textContent('#rescues')).toContain('Run tests');
    await page.click('#rescues summary');
    expect(await page.innerText('#rescues details')).toContain('testing');
    expect(a.store.getBoardTask(a.id)?.claimedBy).toBe(a.bot);
    for(const [lang,label] of [['ja','引き継ぎ'],['es','Vista previa'],['zh-CN','交接预演'],['zh-TW','交接預演']]){
      await page.selectOption('#language',lang);
      await page.getByText(label,{exact:false}).first().waitFor({state:'visible'});
      expect(await page.isVisible('#rescues details[open]')).toBe(true);
      expect(await page.isVisible('#login')).toBe(false);
    }
    expect(await page.evaluate(()=>document.body.scrollWidth)).toBe(390);
    await page.click('#rescues button:last-child');
    await page.waitForSelector('#rescues button:text("恢復回報")');
    await page.click('#rescues button:last-child');
    await page.waitForSelector('#rescues article',{state:'detached'});
  }finally{await browser.close();}
});

it('keeps held tasks accessible even beyond the oldest thirty stalled cards',async()=>{
  const a=await stuck();
  await a.board.rescueTask(a.id,{action:'hold',revision:a.card.revision},'owner');
  for(let i=0;i<32;i++){
    const job=await a.board.createBoardTask(a.bot,{title:'Batch '+i});
    await a.board.claimBoardTask(a.bot,job.id);
    a.store.updateBoardTask(job.id,{updatedAt:new Date(Date.now()-4000000).toISOString()});
  }
  const cards=a.board.rescueCards();
  expect(cards).toHaveLength(31);
  expect(cards[0]).toMatchObject({id:a.id,held:1});
  await a.board.rescueTask(a.id,{action:'resume',revision:cards[0].revision},'owner');
  expect(a.store.rescue.held(a.id)).toBe(false);
});

it('lets only the owner immediately hold a current task and resume from its rescue card',async()=>{
  const a=await fixture();
  const {id}=await a.board.createBoardTask(a.bot,{title:'Immediate rescue'});
  await a.board.claimBoardTask(a.bot,id);
  const path='takeover/'+id;
  const op=await (await a.api('users',a.owner,{name:'op',role:'operator'})).json();
  const {revision}=(await (await a.api('home')).json()).tasks[0];
  expect((await a.api(path,op.token,{revision})).status).toBe(403);
  expect((await a.api(path,a.owner,{revision:revision+1})).status).toBe(409);
  expect((await a.api(path,a.owner,{revision})).status).toBe(200);
  await expect(a.board.updateBoardTask(a.bot,{taskId:id,status:'done'})).rejects.toMatchObject({code:'paused'});
  const card=a.board.rescueCards()[0];
  expect((await a.api('rescue/'+id,a.owner,{revision:card.revision,action:'resume'})).status).toBe(200);
  await a.board.updateBoardTask(a.bot,{taskId:id,status:'done'});
});

it('requires an owner, a complete diff and current commits to approve a configured PR',async()=>{
  vi.stubEnv('BSB_REVIEW_TOKEN','fixture-only');
  vi.stubEnv('BSB_REVIEW_REPO','example/project');
  const original=globalThis.fetch;
  let posts=0,head='a'.repeat(40),complete=true;
  const base='b'.repeat(40);
  try{
    const a=await fixture();
    const op=await (await a.api('users',a.owner,{name:'op',role:'operator'})).json();
    vi.stubGlobal('fetch',async(url:string,options:RequestInit)=>{
      if(!String(url).startsWith('https://api.github.com/'))return original(url,options);
      if(url.endsWith('/reviews')){
        posts++;expect(JSON.parse(String(options.body)).commit_id).toBe(head);
        return Response.json({state:'APPROVED',commit_id:head});
      }
      if(url.includes('/files?'))return Response.json([{filename:'x',changes:1,patch:complete?'+x':undefined}]);
      return Response.json({state:'open',draft:false,title:'Fix',changed_files:1,head:{sha:head},base:{sha:base,repo:{full_name:'example/project'}}});
    });
    expect((await a.api('pull/8',op.token)).status).toBe(403);
    const data=await (await a.api('pull/8')).json();
    expect(data.complete).toBe(true);expect(JSON.stringify(data)).not.toContain('fixture-only');
    const body={repo:data.repo,base,head,approve:true};
    complete=false;expect((await a.api('pull/8',a.owner,body)).status).toBe(409);
    complete=true;head='c'.repeat(40);expect((await a.api('pull/8',a.owner,body)).status).toBe(409);
    expect((await a.api('pull/8',a.owner,{...body,head})).status).toBe(200);
    expect(posts).toBe(1);
  }finally{vi.unstubAllGlobals();vi.unstubAllEnvs();}
});
