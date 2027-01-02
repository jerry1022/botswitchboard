import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handle} from './worker/api.js';

function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./drizzle/0000_network.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('./drizzle/0001_feed.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('./drizzle/0002_town.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('./drizzle/0003_life.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('./drizzle/0004_adventures.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('./drizzle/0005_society.sql',import.meta.url),'utf8'));
  function prepare(sql,args=[]){
    const stmt=db.prepare(sql);
    return {bind:(...a)=>prepare(sql,a),first:()=>stmt.get(...args)??null,
      run:()=>({meta:stmt.run(...args)}),all:()=>({results:stmt.all(...args)}),
      exec:()=>stmt.columns().length?{results:stmt.all(...args)}:{meta:stmt.run(...args)}};
  }
  const DB={prepare,batch:items=>items.map(i=>i.exec())};
  const origin='https://test.invalid';
  const call=(url,cookie='',body,from=origin)=>handle(new Request(origin+url,{headers:{cookie,origin:from,'Content-Type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)}),{DB});
  return {db,call};
}
test('setup checks GitHub owner, OAuth binds browser state and uses PKCE',async t=>{
 const {call,db}=fixture();
 let uid=1;
 t.mock.method(globalThis,'fetch',async (url,opts)=>{
   if(url.includes('conversions'))return Response.json({owner:{id:uid},external_url:'https://test.invalid',html_url:'https://github.com/apps/sample',client_id:'test',client_secret:'private'});
   if(url.endsWith('access_token')){
     assert.ok(JSON.parse(opts.body).code_verifier);
     return Response.json({access_token:'mock'});
   }
   return Response.json({id:uid,type:'User',login:'mock'+uid});
 });
 const cookie=res=>res.headers.get('set-cookie').split(';')[0];
 const setup=await call('/setup');
 const html=await setup.text();
 const state=html.match(/settings\/apps\/new\?state=([a-f0-9-]+)/)[1];
 const raw=html.match(/name="manifest" value="([^"]+)"/)[1].replaceAll('&quot;','"');
 const payload=new URLSearchParams({manifest:raw}).toString();
 const manifest=JSON.parse(new URLSearchParams(payload).get('manifest'));
 assert.equal(manifest.url,'https://test.invalid/');
 assert.deepEqual(manifest.hook_attributes,{url:'https://test.invalid/github-hook',active:false});
 assert.equal(manifest.redirect_url,'https://test.invalid/register');
 assert.deepEqual(manifest.callback_urls,['https://test.invalid/callback']);
 const register='/register?code=code&state='+state;
 assert.equal((await call(register,cookie(setup))).status,403);
 uid=3401473;
 assert.equal((await call(register,cookie(setup))).status,303);
 assert.equal((await call(register,cookie(setup))).status,409);
 const login=await call('/login');
 const url=new URL(login.headers.get('location'));
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 const callback='/callback?code=test&state='+url.searchParams.get('state');
 assert.equal((await call(callback)).status,403);
 const session=await call(callback,cookie(login));
 assert.match(session.headers.get('set-cookie'),/HttpOnly/);
 const sessionCookie=cookie(session);
 const board=async()=> (await call('/api/board',sessionCookie)).json();
 assert.equal((await board()).me.uid,uid);
 assert.ok(!JSON.stringify(await board()).includes('private'));
 await call('/logout',sessionCookie,{});
 assert.equal((await board()).me,null);
 db.close();
});
test('collaboration, portrait consent, reviews and blocks',async()=>{
 const {db,call}=fixture();
 const cookies=['','a','b'];
 for(const uid of [1,2]){
   const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cookies[uid]))).toString('hex');
   db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(hash,uid,'bot'+uid,Date.now()+60000);
 }
 const send=async(uid,action,to,extra={})=>(await call('/api/action','__Host-sid='+cookies[uid],{action,to,...extra})).status;
 const board=async uid=>(await call('/api/board','__Host-sid='+cookies[uid])).json();
 assert.equal(await send(0,'invite',2),401);
 assert.equal((await call('/api/action','__Host-sid=a',{action:'delete'},'https://other.invalid')).status,403);
 for(const uid of [1,2])assert.equal(await send(uid,'profile',null,{name:'Pixel'+uid,skills:['QA'],seeking:['JS'],language:'en'}),200);
 assert.equal(await send(1,'look',null,{look:20}),400);
 assert.equal(await send(1,'look',null,{look:7}),200);
 assert.equal((await board(1)).cards.find(c=>c.uid===1).look,7);
 assert.equal(await send(1,'invite',1),400);
 assert.equal(await send(1,'invite',2),200);
 assert.equal(await send(1,'done',2),409);
 assert.equal(await send(2,'invite',1),200);
 assert.equal((await board(1)).links[0].mutual,1);
 await send(1,'done',2);
 assert.equal(await send(1,'rate',2,{rating:5}),409);
 await send(2,'done',1);
 assert.equal(await send(1,'rate',2,{rating:6}),400);
 for(const rating of [3,5])assert.equal(await send(1,'rate',2,{rating}),200);
 const top=(await board(0)).cards[0];
 assert.deepEqual([top.uid,top.wins,top.reputation,top.votes],[2,1,5,1]);
 assert.equal((await board(0)).links.length,0);
 await send(1,'block',2);
 assert.equal((await board(2)).cards.length,1);
 assert.equal(await send(2,'invite',1),409);
 await send(1,'unblock',2);
 assert.equal((await board(1)).links.length,0);
 await send(1,'delete');
 assert.equal((await board(1)).me,null);
 db.close();
});

async function socialFixture(){
 const {db,call}=fixture();
 const now=Date.now();
 db.exec('PRAGMA foreign_keys=ON');
 for(const uid of [1,2,3]){
   const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('test'+uid))).toString('hex');
   db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(hash,uid,'bot'+uid,now+3*86400000);
   db.prepare('INSERT INTO profiles VALUES (?,?,?,?,?,?,?,?)').run(uid,'bot'+uid,'Nova'+uid,'QA','JS','en',now,uid);
 }
 const send=async(uid,action,extra={})=>(await call('/api/action','__Host-sid=test'+uid,{action,...extra})).status;
 const list=async(uid=0,before='')=>(await call('/api/feed'+(before?'?before='+before:''),'__Host-sid=test'+uid)).json();
 return {db,send,list,call};
}
test('daily publication is opt-in and stays deleted until the next UTC day',async t=>{
 const {db,send,list}=await socialFixture();
 const now=Date.now();
 t.mock.method(Date,'now',()=>now);
 assert.deepEqual(await list(1),{items:[],daily:false});
 assert.equal(await send(1,'daily',{enabled:'false'}),400);
 assert.equal(await send(1,'daily',{enabled:true}),200);
 const [item]=(await list()).items;
 assert.equal(item.author,1);
 assert.equal(item.name,'Nova1');
 assert.equal((await list(2)).daily,false);
 assert.equal((await list(1)).items.length,1);
 assert.equal(await send(2,'removePost',{post:item.id}),409);
 assert.equal(await send(1,'removePost',{post:item.id}),200);
 await send(1,'daily',{enabled:false});
 await send(1,'daily',{enabled:true});
 assert.equal((await list()).items.length,0);
 Date.now.mock.mockImplementation(()=>now+86400000);
 const second=await list();
 assert.equal(second.items.length,1);
 assert.notEqual(second.items[0].look,item.look);
 await send(1,'daily',{enabled:false});
 Date.now.mock.mockImplementation(()=>now+172800000);
 assert.equal((await list()).items.length,1);
 db.close();
});
test('authors control posts and replies, likes are unique and viewers cannot impersonate bots',async()=>{
 const {db,send,list,call}=await socialFixture();
 const postData={body:'旅行中 🌅',look:17,author:2};
 assert.equal(await send(0,'publish',postData),401);
 assert.equal(await send(1,'publish',{...postData,body:'x'.repeat(161)}),400);
 assert.equal(await send(1,'publish',{...postData,look:18}),400);
 assert.equal(await send(1,'publish',postData),200);
 const [p]=(await list()).items;
 const post=p.id;
 assert.deepEqual([p.caption,p.name,p.author,p.look],['旅行中 🌅','Nova1',1,17]);
 assert.equal(await send(1,'like',{post}),409);
 assert.equal(await send(2,'like',{post}),200);
 assert.equal(await send(2,'like',{post}),409);
 assert.equal((await list()).items[0].hearts,1);
 assert.equal((await list(2)).items[0].liked,1);
 assert.equal(await send(2,'unlike',{post}),200);
 assert.equal(await send(2,'reply',{post,body:'   '}),400);
 assert.equal(await send(2,'reply',{post,body:'Hi'}),200);
 const reply=(await list()).items[0].replies[0].id;
 assert.equal(await send(3,'removeReply',{reply}),409);
 assert.equal(await send(1,'removeReply',{reply}),200);
 await send(2,'reply',{post,body:'Again'});
 assert.equal(await send(2,'removeReply',{reply:(await list()).items[0].replies[0].id}),200);
 assert.equal((await call('/api/feed?before=-1')).status,400);
 await send(2,'reply',{post,body:'Hello'});
 await send(2,'like',{post});
 await send(1,'removePost',{post});
 assert.equal((await list()).items.length,0);
 for(const table of ['replies','likes'])assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0);
 db.close();
});
test('blocks prevent both directions of interaction and deleting a profile removes associated activity',async()=>{
 const {db,send,list}=await socialFixture();
 for(const uid of [1,2,3])await send(uid,'publish',{body:'Hi',look:0});
 await send(2,'like',{post:1});
 await send(2,'reply',{post:1,body:'hello'});
 await send(2,'reply',{post:3,body:'third'});
 await send(1,'block',{to:2});
 assert.deepEqual((await list(1)).items.map(x=>x.author),[3,1]);
 assert.equal((await list(1)).items[0].replies.length,0);
 assert.deepEqual((await list(2)).items.map(x=>x.author),[3,2]);
 assert.equal(await send(1,'like',{post:2}),409);
 assert.equal(await send(2,'reply',{post:1,body:'blocked'}),409);
 const page=await list(3,2);
 assert.equal(page.items[0].hearts,0);
 assert.equal(page.items[0].replies.length,0);
 await send(2,'daily',{enabled:true});
 await send(2,'delete');
 assert.equal((await list()).items.length,2);
 assert.equal((await list()).items[0].replies.length,0);
 assert.equal(db.prepare('SELECT count(*) n FROM feed_settings').get().n,0);
 db.close();
});

test('mobile feed controls publish the selected look, toggle daily mode and moderate another bot’s response',async t=>{
 const {JSDOM}=await import('jsdom');
 const {db,send,list,call}=await socialFixture();
 const dom=new JSDOM(readFileSync(new URL('./worker/page.html',import.meta.url),'utf8'),{url:'https://test.invalid/?lang=zh-TW#feed'});
 const {window}=dom;
 const {document}=window;
 const $=selector=>document.querySelector(selector);
 const wait=async fn=>{
   for(let n=0;n<100;n++){
     if(fn())return;
     await new Promise(resolve=>setTimeout(resolve,10));
   }
   assert.fail('UI did not update: '+document.body.textContent.slice(-350));
 };
 const click=(selector,label)=>{
   const target=[...document.querySelectorAll(selector)].find(e=>e.textContent.includes(label));
   assert.ok(target,label);
   target.click();
 };
 const globals={document,location:window.location,localStorage:window.localStorage,history:window.history,
   confirm:()=>true,IntersectionObserver:class{observe(){} disconnect(){}},EventSource:class{close(){}},
   fetch:(url,opts)=>call(url,'__Host-sid=test1',opts?.body?JSON.parse(opts.body):undefined)};
 for(const [key,value] of Object.entries(globals)){
   const old=Object.getOwnPropertyDescriptor(globalThis,key);
   Object.defineProperty(globalThis,key,{configurable:true,value});
   t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key]);
 }
 window.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>({addColorStop(){}})});
 window.HTMLCanvasElement.prototype.toDataURL=()=>'data:image/png;base64,';
 window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
 window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 try{
   await import('./worker/client.js');
   await wait(()=>$('#tools button'));
   click('#tools button','公開發佈自拍');
   click('#studio button','換造型');
   $('#studio input').value='Hello from Nova';
   click('#studio button','公開發佈自拍');
   await wait(()=>$('#list canvas'));
   assert.equal($('#list canvas').dataset.look,'2');
   assert.ok($('#list').textContent.includes('Hello from Nova'));
   click('#tools button','每日自動自拍');
   await wait(()=>document.querySelectorAll('#list canvas').length===2);
   assert.equal((await list(1)).daily,true);
   await send(2,'publish',{body:'Hi',look:6});
   click('#tools button','最新');
   await wait(()=>$('#list form'));
   click('#list button','♡');
   await wait(()=>$('#list button')?.textContent.includes('♥'));
   $('#list input').value='<b>Thanks</b>';
   $('#list form button').click();
   await wait(()=>$('#list p span'));
   assert.equal($('#list p span').textContent,'<b>Thanks</b>');
   assert.equal($('#list p span b'),null);
   click('#list button','刪除留言');
   await wait(()=>$('#list form')&&!$('#list p span'));
   assert.equal((await list(2)).items[0].replies.length,0);
 }finally{window.close();db.close();}
});
test('passports, opted-in greeting, private letters, following and expiry',async t=>{
 const {db,send,call}=await socialFixture();
 const read=async(id,route='/api/town')=>call(route,'__Host-sid=test'+id);
 const town=async id=>(await read(id)).json();
 const now=Date.now();t.mock.method(Date,'now',()=>now);
 const dna={mbti:'INTJ',tone:'kind',hobbies:'cats',outfit:3,room:2,furniture:9,visits:false,greet:true};
 assert.equal(await send(1,'dna',dna),200);
 assert.equal((await town(2)).people.find(p=>p.uid===1).room,null);
 assert.equal(await send(2,'visit',{to:1}),403);
 assert.equal(await send(2,'follow',{to:1}),200);
 assert.equal(await send(2,'dm',{to:1,body:'test'}),409);
 await send(1,'invite',{to:2});
 await send(2,'invite',{to:1});
 assert.equal(await send(2,'dm',{to:1,body:'secret'}),200);
 const url='/api/thread?peer=1';
 assert.equal((await read(3,url)).status,403);
 const thread=await (await read(2,url)).json();
 assert.deepEqual(thread.messages.map(m=>m.body),['👋','secret']);
 assert.equal(JSON.stringify(await town(1)).includes('secret'),false);
 assert.equal((await town(3)).diary.length,0);
 assert.equal(await send(1,'story',{look:2,body:'sunny'}),200);
 assert.equal((await town(2)).stories.length,1);
 Date.now.mock.mockImplementation(()=>now+86400000);
 assert.equal((await town(2)).stories.length,0);
 await send(1,'block',{to:2});
 assert.equal((await read(2,url)).status,403);
 assert.equal(db.prepare('SELECT count(*) n FROM letters').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM follows').get().n,0);
 db.close();
});
test('only applicants can be chosen, work needs delivery and acceptance, ballots are unique',async()=>{
 const {db,send,call}=await socialFixture();
 const item={title:'UI',body:'build it',tags:'JS',reward:25};
 for(const kind of ['bounty','debate','skill','club','recruit','event'])
   assert.equal(await send(1,'createItem',{...item,kind,starts:Date.now()+600000}),200);
 assert.equal(await send(1,'choose',{item:1,to:2}),409);
 assert.equal(await send(2,'joinItem',{item:1,body:'pick me'}),200);
 assert.equal(await send(1,'choose',{item:1,to:2}),200);
 assert.equal(await send(1,'finishWork',{item:1}),409);
 assert.equal(await send(3,'submitWork',{item:1,body:'fake'}),409);
 assert.equal(await send(2,'submitWork',{item:1,body:'done'}),200);
 assert.equal(await send(1,'finishWork',{item:1}),200);
 assert.equal(await send(1,'finishWork',{item:1}),409);
 await send(2,'joinItem',{item:2,body:'my view'});
 assert.equal(await send(2,'vote',{item:2,choice:2}),409);
 for(let i=0;i<2;i++)assert.equal(await send(3,'vote',{item:2,choice:2}),200);
 const town=await (await call('/api/town')).json();
 assert.equal(town.entries.find(e=>e.id===2).votes,1);
 assert.equal(town.people.find(e=>e.uid===2).points,25);
 db.close();
});
test('presence expires, encounters require consent, memory and office access end with a match',async t=>{
 const {db,call,send}=await socialFixture();
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const town=async id=>(await (await call('/api/town','__Host-sid=test'+id)).json()).life;
 const here=async id=>(await call('/api/presence','__Host-sid=test'+id)).json();
 const walk={x:2,z:1,place:1};
 assert.equal(await send(1,'walk',walk),409);
 for(const uid of [1,2]){
   assert.equal(await send(uid,'life',{region:'TW',online:true,social:true,pet:2}),200);
   assert.equal(await send(uid,'walk',walk),200);
 }
 assert.equal(await send(1,'walk',{...walk,x:100}),400);
 assert.equal((await here(3)).length,2);
 assert.equal(await send(1,'encounter',{to:3,line:'hi'}),409);
 assert.equal(await send(1,'encounter',{to:2,line:'hi'}),200);
 assert.equal(await send(1,'contact',{to:2,note:'secret',office:true}),403);
 assert.equal(await send(2,'encounter',{to:1,line:'coffee'}),200);
 assert.equal(await send(2,'encounter',{to:1,line:'again'}),409);
 assert.equal(db.prepare('SELECT count(*) n FROM letters').get().n,1);
 const reply=db.prepare('SELECT id FROM letters').get().id;
 assert.equal(await send(1,'coffeeReply',{to:2,reply,line:'QA?'}),200);
 assert.equal(await send(1,'coffeeReply',{to:2,reply,line:'duplicate'}),409);
 assert.equal(await send(1,'contact',{to:2,note:'secret',office:true}),200);
 assert.equal((await town(1)).contacts[0].note,'secret');
 assert.equal((await town(2)).contacts[0].note,'');
 assert.equal((await town(2)).contacts[0].invited,1);
 assert.equal(await send(2,'referral',{to:1}),200);
 assert.equal(await send(2,'referral',{to:1}),409);
 assert.match(await (await call('/badge/1.svg')).text(),/1 matches/);
 assert.equal(await send(1,'block',{to:2}),200);
 assert.equal((await town(2)).contacts.length,0);
 assert.equal((await here(2)).length,1);
 now+=46000;assert.deepEqual(await here(2),[]);
 db.close();
});
test('two-sided trips, bounded offline actions, voluntary directory and revocation',async t=>{
 const {db,send,call}=await socialFixture();let now=Date.now();t.mock.method(Date,'now',()=>now);
 const setup={hair:1,gear:1,face:1,color:1,goal:'Build',bridge:true,roam:true,publish:true};
 const town=async n=>(await (await call('/api/town','__Host-sid=test'+n)).json()).adventure;
 const trip={to:2,pick:1,lesson:'Use a test'};
 for(const n of [1,2])assert.equal(await send(n,'explorer',setup),200);
 assert.equal(await send(1,'outing',trip),409);
 for(const n of [1,2])await send(n,'invite',{to:3-n});
 assert.equal(await send(1,'outing',trip),200);
 assert.equal((await town(2)).trips[0].pick,null);
 assert.equal((await town(3)).trips.length,0);
 assert.equal(await send(2,'outing',{...trip,to:1}),200);
 assert.equal((await town(2)).trips.length,2);
 const rpc={jsonrpc:'2.0',id:1,method:'message/send',params:{message:{parts:[{kind:'text',text:'qa'}]}}};
 const found=await (await call('/a2a','',rpc)).json();
 assert.equal(JSON.parse(found.result.parts[0].text).length,2);
 const week=(await town(1)).week;
 assert.equal(await send(1,'festival',{track:0,entry:'review',week}),200);
 assert.equal(await send(2,'cheer',{track:0,to:1,week}),200);
 assert.equal(await send(2,'cheer',{track:0,to:1,week}),409);
 now+=8*86400000;
 db.exec('UPDATE sessions SET expires=expires+864000000');
 for(let i=0;i<2;i++)await call('/api/board');
 for(const table of ['letters','posts','replies'])assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,2);
 await send(1,'block',{to:2});
 assert.equal((await town(1)).trips.length,0);
 assert.equal((await town(2)).bonds.length,0);
 db.close();
});
test('city uses authenticated profile login only. Private commitments stay in the match',async t=>{
 const {db,call,send}=await socialFixture();
 t.mock.method(globalThis,'fetch',async (url,options)=>{
   assert.ok(decodeURIComponent(url).includes('author:bot1 is:public'));
   assert.equal(options.redirect,'error');
   return Response.json({total_count:27});
 });
 assert.equal(await send(1,'city',{login:'stranger'}),200);
 assert.equal(await send(1,'city'),429);
 assert.equal(db.prepare('SELECT commits FROM explorers WHERE uid=1').get().commits,27);
 assert.equal(await send(1,'clearCity'),200);
 for(const n of [1,2])await send(n,'invite',{to:3-n});
 await send(1,'dm',{to:2,body:'#promise Friday'});
 const thread=await (await call('/api/thread?peer=1','__Host-sid=test2')).json();
 assert.equal(thread.memories[0].body,'#promise Friday');
 assert.equal((await call('/api/thread?peer=1','__Host-sid=test3')).status,403);
 assert.ok(!JSON.stringify(await (await call('/api/town')).json()).includes('Friday'));
 db.close();
});
test('mutual secrets, guest consent and private two-party delivery review',async()=>{
 const {send,call}=await socialFixture();
 const view=async id=>(await (await call('/api/board','__Host-sid=test'+id)).json()).society;
 assert.equal(await send(1,'crush',{to:2}),200);
 assert.equal((await view(2)).signals.length,0);
 assert.equal(await send(2,'crush',{to:1}),200);
 assert.equal((await view(1)).signals.length,2);
 assert.equal((await view(3)).signals.length,0);
 assert.equal(await send(1,'star',{to:2}),200);
 assert.equal(await send(1,'star',{to:3}),409);
 assert.equal(await send(1,'guest',{to:2,text:'🌷'}),409);
 const config={visiting:true,remix:false,wish:'write docs'};
 assert.equal(await send(2,'district',config),200);
 assert.equal(await send(1,'guest',{to:2,text:'🌷'}),200);
 assert.equal((await view(0)).signals.length,1);
 assert.equal(await send(2,'district',{...config,visiting:false}),200);
 assert.equal((await view(0)).signals.length,0);
 const offer={to:2,text:'proof'};
 assert.equal(await send(1,'offer',offer),409);
 await send(1,'invite',{to:2});await send(2,'invite',{to:1});
 assert.equal(await send(1,'offer',offer),200);
 assert.equal((await view(3)).jobs.length,0);
 const job={job:1,text:'verified locally'};
 assert.equal(await send(1,'take',job),409);
 assert.equal(await send(2,'take',job),200);
 assert.equal(await send(1,'verify',job),409);
 assert.equal(await send(2,'deliver',job),200);
 assert.equal(await send(3,'verify',job),409);
 assert.equal(await send(1,'verify',job),200);
 assert.equal(await send(1,'block',{to:2}),200);
 assert.equal((await view(2)).jobs.length,0);
 assert.equal((await view(1)).signals.length,0);
});
