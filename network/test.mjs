import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handle} from './worker/api.js';

function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./drizzle/0000_network.sql',import.meta.url),'utf8'));
  function prepare(sql,args=[]){
    const stmt=db.prepare(sql);
    return {bind:(...a)=>prepare(sql,a),first:()=>stmt.get(...args)??null,
      run:()=>({meta:stmt.run(...args)}),all:()=>({results:stmt.all(...args)}),
      exec:()=>stmt.columns().length?{results:stmt.all(...args)}:stmt.run(...args)};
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
 const register='/register?code=code&state='+setup.headers.get('X-State');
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
