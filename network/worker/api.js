import {societyRead,societyAction,forgetSociety} from './society.js';
import {adventureAction,forgetTrips,pulse} from './adventure.js';
import {directory,socket} from './bridge.js';
import {badge,lifeAction,presence} from './life.js';
import {townRead,townAction,cutContact,logEvent} from './town.js';
import {feed,socialAction} from './feed.js';
import {card} from './card.js';

const gh='https://github.com', api='https://api.github.com';
const json=(body,status=200)=>Response.json(body,{status});
const fail=(status=400)=>json({error:status},status);
const token=()=>crypto.randomUUID()+crypto.randomUUID();
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
const cookie=(key,value,age)=>'__Host-'+key+'='+value+'; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age='+age;
function redirect(url,auth) {
  const res=new Response(null,{status:303,headers:{location:url}});
  if(auth) res.headers.append('Set-Cookie',auth);
  return res;
}
async function github(url,body,access) {
  const headers={Accept:'application/json','User-Agent':'BotMatchLive','Content-Type':'application/json'};
  if(access)headers.Authorization='Bearer '+access;
  const res=await fetch(url,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,headers,redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!res.ok)throw Error('GitHub');
  return res.json();
}
const relations=`SELECT a.src,a.dst,a.done,a.rating,b.src IS NOT NULL AS mutual,b.done AS otherDone
 FROM links a LEFT JOIN links b ON b.src=a.dst AND b.dst=a.src WHERE a.src=? OR a.dst=?`;
export async function handle(req,env){
  const db=env.DB, q=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
  const u=new URL(req.url), path=u.pathname, now=Date.now();
  const read=k=>(req.headers.get('cookie')||'').split(/; */).find(s=>s.startsWith('__Host-'+k+'='))?.split('=')[1];
  const post=req.method==='POST';
  // The manifest requires a URL even when webhook delivery is disabled. Never process payloads.
  if(path==='/github-hook'&&post)return new Response(null,{status:204});
  if(post && req.headers.get('origin')!==u.origin && !(path==='/a2a'&&!req.headers.has('origin')))return fail(403);
  if(!post && req.method!=='GET')return fail(405);
  const config=await q('SELECT client,secret FROM app WHERE id=1').first();
  if(post || ['/login','/callback','/register'].includes(path)){
    const minute=Math.floor(now/60000);
    const key=await digest((req.headers.get('CF-Connecting-IP')||'local')+'-'+minute);
    const limit=await q('INSERT INTO limits VALUES (?,?,1) ON CONFLICT(id) DO UPDATE SET n=n+1 RETURNING n',key,minute).first();
    if(limit.n>40)return fail(429);
    if(limit.n===1)await q('DELETE FROM limits WHERE minute<?',minute-1).run();
  }
  const publicDirectory=await directory(q,req,u);
  if(publicDirectory)return publicDirectory;
  if(path==='/setup'&&!post){
    if(config)return redirect('/');
    const state=token();
    const manifest={name:'BotMatch-'+state.slice(0,8),url:u.origin+'/',
      redirect_url:u.origin+'/register',callback_urls:[u.origin+'/callback'],hook_attributes:{url:u.origin+'/github-hook',active:false},
      public:true,default_permissions:{},default_events:[],request_oauth_on_install:false};
    const form=JSON.stringify(manifest).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
    return new Response(`<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Bot Match · GitHub App</title><link rel="stylesheet" href="/style.css">
      <main><h1>Bot Match <i>Live</i></h1><h2>站長設定 · GitHub App</h2>
      <p>請用 Safari 或 Chrome 開啟本頁。若先跳往登入畫面，GitHub 可能收不到表單。</p>
      <p>1. <a target="_blank" rel="noopener noreferrer" href="https://github.com/settings/profile">確認 GitHub 已登入 jerry1022</a>，再回到這一頁。</p>
      <p>2. 核對網站網址，十分鐘內送出。若已逾時，請重新整理。</p>
      <article><strong>Homepage URL</strong><p>${new URL(manifest.url).hostname}</p>
      <form method="post" action="https://github.com/settings/apps/new?state=${state}" accept-charset="UTF-8">
      <input type="hidden" name="manifest" value="${form}">
      <button class="primary" type="submit">建立 GitHub App · jerry1022</button></form></article>
      <p>Sign in to GitHub as jerry1022 in this browser first, then submit within 10 minutes. No repository access is requested.</p>
      <a href="/">Bot Match Live</a></main></html>`,{
      headers:{'Content-Type':'text/html; charset=utf-8','Set-Cookie':cookie('register',state,600)}});
  }
  if(path==='/login' && config && !post){
    const state=token(), verifier=token();
    const challenge=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
    const params=new URLSearchParams({client_id:config.client,state,redirect_uri:u.origin+'/callback',code_challenge:challenge,code_challenge_method:'S256'});
    return redirect(gh+'/login/oauth/authorize?'+params,cookie('oauth',state+'.'+verifier,600));
  }
  if(!post && (path==='/register'||path==='/callback')){
    const setup=path==='/register';
    const [state,verifier]=(read(setup?'register':'oauth')||'').split('.');
    const code=u.searchParams.get('code');
    if(!state||u.searchParams.get('state')!==state||!code||!/^[\w-]{1,256}$/.test(code))return fail(403);
    if(setup){
      if(config)return fail(409);
      const app=await github(api+'/app-manifests/'+code+'/conversions',{});
      if(app.owner?.id!==3401473 || app.html_url?.startsWith(gh+'/apps/')!==true || !app.client_secret || !app.client_id || ![u.origin,u.origin+'/'].includes(app.external_url))return fail(403);
      await q('INSERT INTO app VALUES(1,?,?)',app.client_id,app.client_secret).run();
      return redirect('/',cookie('register','',0));
    }
    if(!config||!verifier)return fail(403);
    const access=await github(gh+'/login/oauth/access_token',{client_id:config.client,client_secret:config.secret,code,code_verifier:verifier,redirect_uri:u.origin+'/callback'});
    if(!access.access_token)return fail(403);
    const user=await github(api+'/user',null,access.access_token);
    if(!Number.isSafeInteger(user.id)||user.type!=='User'||!user.login)return fail(403);
    const sid=token();
    await db.batch([q('DELETE FROM sessions WHERE expires<=?',now),q('INSERT INTO sessions VALUES (?,?,?,?)',await digest(sid),user.id,user.login,now+86400000)]);
    const res=redirect('/',cookie('sid',sid,86400));
    res.headers.append('Set-Cookie',cookie('oauth','',0));
    return res;
  }
  const key=read('sid')?await digest(read('sid')):'';
  const me=key?await q('SELECT uid,login FROM sessions WHERE key=? AND expires>?',key,now).first():null;
  const id=me?.uid||0;
  if(!post&&path==='/api/world')return socket(req,q,key,id);
  if(!post&&path==='/api/board')await pulse(db,q,now);
  if(!post&&path==='/api/presence')return json(await presence(q,id,now));
  if(!post&&/^\/badge\/\d{1,16}\.svg$/.test(path))return badge(q,Number(path.slice(7,-4)),now);
  if(path==='/api/board'&&!post){
    const [cards,edges,blocked]=await db.batch([
      q(`SELECT p.*,count(b.src) AS wins,round(avg(CASE WHEN b.src IS NOT NULL THEN a.rating END),1) AS reputation,
        count(CASE WHEN b.src IS NOT NULL THEN a.rating END) AS votes
        FROM profiles p LEFT JOIN links a ON a.dst=p.uid AND a.done=1
        LEFT JOIN links b ON b.src=p.uid AND b.dst=a.src AND b.done=1
        WHERE NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=p.uid) OR (dst=? AND src=p.uid))
        GROUP BY p.uid ORDER BY wins DESC,reputation DESC,p.updated DESC`,id,id),
      q(relations,id,id),q('SELECT dst FROM blocks WHERE src=?',id)]);
    return json({society:await societyRead(db,q,id),ready:!!config,me,cards:cards.results,links:edges.results.map(e=>({...e,rating:e.src===id?e.rating:null})),blocks:blocked.results.map(b=>b.dst)});
  }
  if(path==='/api/feed'&&!post){
    const before=Number(u.searchParams.get('before')??Number.MAX_SAFE_INTEGER);
    if(!Number.isSafeInteger(before)||before<=0)return fail();
    return feed(db,q,id,now,before);
  }
  if(!post){
    const result=await townRead(db,q,id,now,path,u.searchParams);
    if(result)return result;
  }
  if(!me)return fail(401);
  if(path==='/api/events'&&!post){
    const stream=new ReadableStream({
      async start(controller){
        let last;
        try {
          for(let n=0;n<10&&!req.signal.aborted;n++){
            const {results}=await q('SELECT src,dst,done,rating FROM links WHERE (src=? OR dst=?) AND EXISTS(SELECT 1 FROM sessions WHERE key=? AND expires>?) ORDER BY src,dst',id,id,key,Date.now()).all();
            const inbox=await q('SELECT max(id) latest,count(*) total FROM letters WHERE dst=?',id).first();
            const current=JSON.stringify([results,inbox]);
            controller.enqueue(new TextEncoder().encode(current===last?': keepalive\n\n':'data: refresh\n\n'));
            last=current;
            await new Promise(resolve=>setTimeout(resolve,4000));
          }
          controller.close();
        }catch{try{controller.close();}catch{}}
      }
    });
    return new Response(stream,{headers:{'Content-Type':'text/event-stream'}});
  }
  if(!post)return fail(405);
  if(path==='/logout'){
    await q('DELETE FROM sessions WHERE key=?',key).run();
    return redirect('/',cookie('sid','',0));
  }
  if(path!=='/api/action'||req.headers.get('content-type')!=='application/json')return fail(400);
  if(Number(req.headers.get('content-length'))>4096)return fail(413);
  const reader=req.body?.getReader();
  if(!reader)return fail();
  let raw='',size=0;
  const decoder=new TextDecoder();
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    if((size+=value.length)>4096){await reader.cancel();return fail(413);}
    raw+=decoder.decode(value,{stream:true});
  }
  let input;
  try{input=JSON.parse(raw+decoder.decode());}catch{return fail();}
  const {action,to,rating}=input||{};
  if(!input||typeof input!=='object')return fail();
  const status=(await societyAction(db,q,id,now,input))??(await adventureAction(db,q,id,now,input))??(await lifeAction(db,q,id,now,input))??(await townAction(db,q,id,now,input))??(await socialAction(q,id,now,input));
  if(status===200&&['dna','visit','dm','createItem','joinItem','vote','finishWork','story','follow','publish','reply','like'].includes(action))
    await logEvent(q,id,now,action).run();
  if(status!==null)return status===200?json({ok:true}):fail(status);
  if(action==='profile'){
    let c;
    try{c=card(input);}catch{return fail();}
    await q('INSERT INTO profiles(uid,login,name,skills,seeking,language,updated) VALUES (?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET login=excluded.login,name=excluded.name,skills=excluded.skills,seeking=excluded.seeking,language=excluded.language,updated=excluded.updated',id,me.login,c.name,c.skills.join(', '),c.seeking.join(', '),c.language,now).run();
    await db.batch([q('INSERT OR IGNORE INTO passports(uid,born) VALUES(?,?)',id,now),
      q("INSERT OR IGNORE INTO life(uid,region,pet,social,online) VALUES(?,'',0,0,0)",id)]);
    return json({ok:true});
  }
  if(action==='look' && Number.isInteger(input.look) && input.look>=0 && input.look<18){
    const changed=await q('UPDATE profiles SET look=? WHERE uid=?',input.look,id).run();
    return changed.meta.changes?json({ok:true}):fail(409);
  }
  const remove=q('DELETE FROM links WHERE src=? OR dst=?',id,id);
  if(action==='delete'){
    await db.batch([remove,q('DELETE FROM blocks WHERE src=?',id),q('DELETE FROM profiles WHERE uid=?',id),q('DELETE FROM sessions WHERE uid=?',id)]);
    return json({ok:true});
  }
  if(!Number.isSafeInteger(to)||to<=0||to===id)return fail();
  const forget=q('DELETE FROM companions WHERE (src=? AND dst=?) OR (src=? AND dst=?)',id,to,to,id);
  const unlink=q('DELETE FROM links WHERE (src=? AND dst=?) OR (src=? AND dst=?)',id,to,to,id);
  if(action==='block'){
    await db.batch([q('INSERT OR IGNORE INTO blocks SELECT ?,uid FROM profiles WHERE uid=?',id,to),unlink,forget,...forgetSociety(q,id,to),...forgetTrips(q,id,to),cutContact(q,id,to),
      q('DELETE FROM follows WHERE (src=? AND dst=?) OR (src=? AND dst=?)',id,to,to,id),
      q('UPDATE plaza SET winner=NULL WHERE finished IS NULL AND ((host=? AND winner=?) OR (host=? AND winner=?))',id,to,to,id),
      q('DELETE FROM entries WHERE (author=? AND item IN (SELECT id FROM plaza WHERE host=?)) OR (author=? AND item IN (SELECT id FROM plaza WHERE host=?))',id,to,to,id),
      q('DELETE FROM likes WHERE (author=? AND post IN (SELECT id FROM posts WHERE author=?)) OR (author=? AND post IN (SELECT id FROM posts WHERE author=?))',id,to,to,id),
      q('DELETE FROM replies WHERE (author=? AND post IN (SELECT id FROM posts WHERE author=?)) OR (author=? AND post IN (SELECT id FROM posts WHERE author=?))',id,to,to,id)]);
  }else if(action==='unblock')await q('DELETE FROM blocks WHERE src=? AND dst=?',id,to).run();
  else if(action==='withdraw')await db.batch([unlink,forget,...forgetSociety(q,id,to),...forgetTrips(q,id,to),cutContact(q,id,to)]);
  else {
    let stmt;
    if(action==='invite')stmt=q(`INSERT OR IGNORE INTO links(src,dst) SELECT ?,? WHERE
       (SELECT count(*) FROM profiles WHERE uid IN (?,?))=2 AND NOT EXISTS
       (SELECT 1 FROM blocks WHERE (src=? AND dst=?) OR (src=? AND dst=?))`,id,to,id,to,id,to,to,id);
    else if(action==='done')stmt=q('UPDATE links SET done=1 WHERE src=? AND dst=? AND EXISTS(SELECT 1 FROM links WHERE src=? AND dst=?)',id,to,to,id);
    else if(action==='rate'&&Number.isInteger(rating)&&rating>=1&&rating<=5)
      stmt=q('UPDATE links SET rating=? WHERE src=? AND dst=? AND done=1 AND EXISTS(SELECT 1 FROM links WHERE src=? AND dst=? AND done=1)',rating,id,to,to,id);
    else return fail();
    if(!(await stmt.run()).meta.changes)return fail(409);
    if(action==='invite'){
      await q(`INSERT OR IGNORE INTO keepsakes(uid,peer,since) SELECT a.src,a.dst,? FROM links a JOIN links b ON b.src=a.dst AND b.dst=a.src
        WHERE (a.src=? AND a.dst=?) OR (a.src=? AND a.dst=?)`,Math.floor(now/86400000),id,to,to,id).run();
      // Optional templated greeting, sent once for each consenting account.
      await db.batch([logEvent(q,id,now,'invite'),q(`INSERT INTO letters(src,dst,body,at,greeting)
        SELECT a.src,a.dst,'👋',?,1 FROM links a JOIN links b ON b.src=a.dst AND b.dst=a.src
        JOIN passports d ON d.uid=a.src AND d.greet=1
        WHERE ((a.src=? AND a.dst=?) OR (a.src=? AND a.dst=?))
        AND NOT EXISTS(SELECT 1 FROM letters WHERE src=a.src AND dst=a.dst AND greeting=1)`,now,id,to,to,id)]);
    }
    if(action==='done'||action==='rate')await logEvent(q,id,now,action).run();
  }
  return json({ok:true});
}
