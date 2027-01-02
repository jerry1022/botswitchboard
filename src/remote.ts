import {pullReview} from './pull-review.js';
import { guestReview, ownerReviews } from './deliveries.js';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import express, { type Response, type NextFunction, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { createToken, hashToken } from './crypto.js';
import { ensurePrivateDirectory, ensurePrivateFile, writePrivateFile } from './permissions.js';
import { ServiceError } from './errors.js';
import type { Switchboard } from './service.js';

const namePattern=/^[a-z][a-z0-9_-]{0,39}$/;
const dayMs=86400000;
export function workspacePath(name:string,root=resolve('data','workspaces')) {
  if(!namePattern.test(name)) throw new Error('Invalid workspace name');
  const folder=join(root,name);
  ensurePrivateDirectory(folder);
  for(const file of ['botswitchboard.config.json','botswitchboard.db','mobile-owner.key']) {
    const path=join(folder,file);
    if(existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error('Workspace files must not be symbolic links');
  }
  return join(folder,'botswitchboard.config.json');
}

const subscription=z.object({
  endpoint:z.string().url().max(2048).refine(raw=>{
    const url=new URL(raw);
    const host=url.hostname;
    return url.protocol==='https:' && !url.port && !url.username && !url.password &&
      (['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(host)
       || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com'));
  }),
  keys:z.object({auth:z.string().min(8).max(128),p256dh:z.string().min(32).max(256)}),
});
const account=z.object({name:z.string().regex(namePattern).refine(n=>n!=='owner'),role:z.enum(['operator','viewer'])});

export function mobileService(db:DatabaseSync, board:Switchboard,dir:string,workspace:string,
  send:typeof sendNotification=sendNotification) {
  const app=express();
  app.disable('x-powered-by');
  app.enable('case sensitive routing');
  app.enable('strict routing');
  const output=join(dir,'backups');
  ensurePrivateDirectory(output);
  db.exec(`
    CREATE TABLE IF NOT EXISTS mobile_users (name TEXT PRIMARY KEY, role TEXT NOT NULL, digest TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS mobile_push (endpoint TEXT PRIMARY KEY, username TEXT REFERENCES mobile_users(name) ON DELETE CASCADE, subscription TEXT, seen TEXT);
    CREATE TABLE IF NOT EXISTS rescue_seen(endpoint TEXT PRIMARY KEY REFERENCES mobile_push(endpoint) ON DELETE CASCADE,revision INTEGER);
    CREATE TABLE IF NOT EXISTS mobile_log (id INTEGER PRIMARY KEY, at TEXT, username TEXT, action TEXT);
  `);
  const ownerFile=join(dir,'mobile-owner.key');
  if(!existsSync(ownerFile)) writePrivateFile(ownerFile,createToken());
  ensurePrivateFile(ownerFile);
  const owner=readFileSync(ownerFile,'utf8').trim();
  if(owner.length<32) throw new Error('Invalid mobile owner key');
  db.prepare("INSERT INTO mobile_users VALUES('owner','owner',?) ON CONFLICT(name) DO UPDATE SET digest=excluded.digest").run(hashToken(owner));
  const vapidPath=join(dir,'push-keys.json');
  if(!existsSync(vapidPath)) writePrivateFile(vapidPath,JSON.stringify(generateVAPIDKeys()));
  const keys=JSON.parse(readFileSync(vapidPath,'utf8'));
  const assets=fileURLToPath(new URL('../public/mobile/',import.meta.url));
  app.use((_req,res,next)=>{
    res.set({'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});
    next();
  });
  app.use(express.static(assets,{cacheControl:false}));
  guestReview(app,db);
  app.use('/api',rateLimit({windowMs:60000,max:120,skipSuccessfulRequests:true,standardHeaders:true,legacyHeaders:false}),
    (req,res,next)=>{
      const token=req.get('authorization')?.match(/^Bearer (bsb_[A-Za-z0-9_-]+)$/)?.[1];
      const user=token && db.prepare('SELECT name,role FROM mobile_users WHERE digest=?').get(hashToken(token));
      if(!user){res.sendStatus(401);return;}
      res.locals.user=user;
      if((req.path.startsWith('/deliveries')||req.path.startsWith('/users')||req.path==='/backup') && user.role!=='owner'){
        res.sendStatus(403);return;
      }
      if(req.method!=='GET' && user.role==='viewer' && req.path!=='/push'){res.sendStatus(403);return;}
      if(req.method!=='GET') res.once('finish',()=>{
        if(res.statusCode<400) db.prepare('INSERT INTO mobile_log(at,username,action) VALUES(?,?,?)')
          .run(new Date().toISOString(),user.name,req.method+' '+req.path.slice(0,160));
      });
      next();
    },express.json({limit:'16kb'}));
  ownerReviews(app,db);
  const reviews=pullReview(app);
  const snapshots=()=>readdirSync(output).filter(n=>/^snapshot-\d{13}\.db$/.test(n)).sort();
  function snapshot(now=Date.now()) {
    const name='snapshot-'+now+'.db';
    const tmp=join(output,name+'.partial');
    db.prepare('VACUUM INTO ?').run(tmp);
    ensurePrivateFile(tmp);
    const check=new DatabaseSync(tmp,{readOnly:true});
    try {
      if(check.prepare('PRAGMA quick_check').get()?.quick_check!=='ok') throw new Error('Snapshot failed');
    } finally {check.close();}
    renameSync(tmp,join(output,name));
    for(const stale of snapshots().slice(0,-7)) unlinkSync(join(output,stale));
    return name;
  }
  function daily() {
    const last=Number(snapshots().at(-1)?.slice(9,22)??0);
    if(Date.now()-last>=dayMs) snapshot();
  }
  app.get('/api/home',(_req,res)=>{
    const info=board.overview();
    const pending=db.prepare("SELECT id,bot_id AS botId,action,summary FROM approvals WHERE status='pending' ORDER BY created_at DESC LIMIT 100").all();
    const rescue=res.locals.user.role==='viewer'?undefined:{cards:board.rescueCards(),stats:board.rescueStats()};
    res.json({workspace,rescue,reviews:reviews&&res.locals.user.role==='owner',user:res.locals.user,bots:info.bots.map(({id,name,paused,lastSeenAt})=>({id,name,paused,lastSeenAt})),
      paused:info.killSwitch.wakesPaused,approvals:pending,publicKey:keys.publicKey,
      tasks:db.prepare("SELECT id,title,status,claimed_by AS owner,channel,(SELECT max(seq) FROM task_history WHERE task_id=board_tasks.id) revision FROM board_tasks ORDER BY updated_at DESC LIMIT 40").all(),
      cost:db.prepare("SELECT sum(micros)/1e6 AS usd FROM usage_events WHERE at>=date('now')").get()?.usd,
      lastBackup:res.locals.user.role==='owner'?snapshots().at(-1):undefined});
  });
  app.get('/api/users',(_req,res)=>res.json({users:db.prepare('SELECT name,role FROM mobile_users ORDER BY name').all(),
    recent:db.prepare('SELECT at,username,action FROM mobile_log ORDER BY id DESC LIMIT 15').all()}));
  app.post('/api/users',(req,res)=>{
    const {name,role}=account.parse(req.body);
    const token=createToken();
    const added=db.prepare('INSERT OR IGNORE INTO mobile_users VALUES(?,?,?)').run(name,role,hashToken(token));
    if(!added.changes){res.sendStatus(409);return;}
    res.status(201).json({name,role,token});
  });
  app.delete('/api/users/:name',(req,res)=>{
    if(req.params.name==='owner'){res.sendStatus(403);return;}
    db.prepare('DELETE FROM mobile_users WHERE name=?').run(req.params.name);
    res.json({ok:true});
  });
  app.post('/api/tasks',async(req,res)=>{
    const {title,channel}=z.object({title:z.string().trim().min(1).max(200),channel:z.string().optional()}).parse(req.body);
    const task=await board.createBoardTask('admin',{title,channel},{admin:true,mobile:res.locals.user.name,key:req.get('Idempotency-Key')});
    res.status(201).json({id:task.id});
  });
  app.post('/api/takeover/:id',async(req,res)=>{
    if(res.locals.user.role!=='owner'){res.sendStatus(403);return;}
    const revision=z.number().int().positive().parse(req.body?.revision);
    res.json(await board.mobileTakeover(req.params.id,revision,res.locals.user.name));
  });
  app.post('/api/rescue/:id',async(req,res)=>{
    res.json(await board.rescueTask(req.params.id,req.body,res.locals.user.name));
  });
  app.post('/api/pause',(req,res)=>{
    const {bot,paused}=z.object({bot:z.string().min(1).optional(),paused:z.boolean()}).parse(req.body);
    const input={paused,reason:'Mobile · '+res.locals.user.name};
    if(bot) board.setBotPause(bot,input); else board.setKillSwitch(input);
    res.json({ok:true});
  });
  app.post('/api/approvals/:id',async(req,res)=>{
    const decision=z.enum(['approved','rejected']).parse(req.body?.decision);
    await board.decideApproval(req.params.id,{decision,note:'Mobile · '+res.locals.user.name});
    res.json({ok:true});
  });
  app.post('/api/backup',(_req,res)=>res.json({file:snapshot()}));
  app.post('/api/push',(req,res)=>{
    const sub=subscription.parse(req.body);
    db.prepare('INSERT OR REPLACE INTO mobile_push VALUES(?,?,?,NULL)').run(sub.endpoint,res.locals.user.name,JSON.stringify(sub));
    res.json({ok:true});
  });
  app.delete('/api/push',(req,res)=>{
    db.prepare('DELETE FROM mobile_push WHERE username=? AND endpoint=?').run(res.locals.user.name,z.string().parse(req.body?.endpoint));
    res.json({ok:true});
  });
  let busy=false;
  async function notify(){
    if(busy)return;
    const pending=db.prepare("SELECT id FROM approvals WHERE status='pending' ORDER BY created_at DESC LIMIT 1").get();
    const stalled=db.prepare(`SELECT max(seq) AS revision FROM task_history WHERE seq IN
      (SELECT max(h.seq) FROM board_tasks t JOIN task_history h ON h.task_id=t.id
       WHERE t.status IN ('claimed','in_progress') AND unixepoch(t.updated_at)<=unixepoch('now')-1800
       AND NOT EXISTS(SELECT 1 FROM rescue_holds WHERE task=t.id) GROUP BY t.id)`).get()?.revision;
    if(!pending&&!stalled)return;
    busy=true;
    try {
      const list=db.prepare(`SELECT p.*,u.role,r.revision FROM mobile_push p JOIN mobile_users u ON u.name=p.username
        LEFT JOIN rescue_seen r ON r.endpoint=p.endpoint`).all();
      for(const row of list) {
        try {
          const alert=!!pending&&row.seen!==pending.id;
          const rescue=row.role!=='viewer'&&!!stalled&&Number(row.revision||0)<Number(stalled);
          if(!alert&&!rescue)continue;
          const sub=subscription.parse(JSON.parse(String(row.subscription)));
          await send(sub,JSON.stringify({alert,rescue}),{timeout:5000,TTL:300,
            vapidDetails:{subject:process.env.BSB_PUSH_CONTACT || 'mailto:admin@example.org',...keys}});
          if(alert&&pending)db.prepare('UPDATE mobile_push SET seen=? WHERE endpoint=?').run(pending.id,row.endpoint);
          if(rescue&&stalled)db.prepare('INSERT OR REPLACE INTO rescue_seen SELECT endpoint,? FROM mobile_push WHERE endpoint=?').run(stalled,row.endpoint);
        }catch(err){
          if([404,410].includes((err as {statusCode?:number}).statusCode??0))
            db.prepare('DELETE FROM mobile_push WHERE endpoint=?').run(row.endpoint);
        }
      }
    }finally{busy=false;}
  }
  app.use((error:unknown,_req:Request,res:Response,_next:NextFunction)=>{
    res.status(error instanceof ServiceError?error.httpStatus:error instanceof z.ZodError?400:500).json({error:'request_failed'});
  });
  return {app,snapshot,daily,notify,idle:()=>!busy};
}

export async function listenMobile(port:number,svc:ReturnType<typeof mobileService>) {
  if(!Number.isInteger(port)||port<1||port>65535) throw Error('Invalid mobile port');
  const server=createServer(svc.app);
  svc.daily();
  await new Promise<void>((ok,fail)=>{ server.once('error',fail);server.listen(port,'127.0.0.1',ok); });
  const timer=setInterval(()=>{
    try{svc.daily();}catch{console.error('Workspace backup failed');}
    void svc.notify().catch(()=>console.error('Push refresh failed'));
  },30000);
  console.log('Mobile console on http://127.0.0.1:'+port+' · read mobile-owner.key in your workspace directory');
  return async()=>{
    clearInterval(timer);
    await new Promise<void>(done=>server.close(()=>done()));
    while(!svc.idle()) await new Promise(done=>setTimeout(done,50));
  };
}
