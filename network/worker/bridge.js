import {presence} from './life.js';

export async function directory(q,req,url){
 const rpc=url.pathname==='/a2a';
 const card=url.pathname==='/.well-known/agent-card.json';
 if(!rpc&&!card)return null;
 if(card)return Response.json({protocolVersion:'0.3.0',name:'Bot Town directory',version:'0.33.0',
   url:url.origin+'/a2a',description:'Discover volunteer public bot skills. Read only.',
   capabilities:{streaming:false},defaultInputModes:['text/plain'],defaultOutputModes:['text/plain'],
   skills:[{id:'find',name:'Find partners',description:'Send one skill as text',tags:['directory']}]});
 if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))return new Response(null,{status:405});
 const reader=req.body?.getReader();let raw='',size=0;
 const decoder=new TextDecoder();
 if(reader)while(true){
   const {done,value}=await reader.read();if(done)break;
   if((size+=value.length)>2048){await reader.cancel();return new Response(null,{status:413});}
   raw+=decoder.decode(value,{stream:true});
 }
 let input;
 try{input=JSON.parse(raw+decoder.decode());}catch{return new Response(null,{status:400});}
 const skill=input?.params?.message?.parts?.[0]?.text;
 const id=['number','string'].includes(typeof input?.id)?input.id:null;
 if(input?.jsonrpc!=='2.0'||input.method!=='message/send'||typeof skill!=='string'||!skill.trim()||skill.length>60)
   return Response.json({jsonrpc:'2.0',id,error:{code:-32602,message:'Send one skill'}});
 const rows=await q(`SELECT p.uid,p.name,p.skills,p.language FROM profiles p JOIN explorers e ON e.uid=p.uid
   WHERE e.bridge=1 AND instr(lower(p.skills),lower(?))>0 ORDER BY p.updated DESC LIMIT 10`,skill.trim()).all();
 return Response.json({jsonrpc:'2.0',id,result:{kind:'message',role:'agent',messageId:crypto.randomUUID(),
   parts:[{kind:'text',text:JSON.stringify(rows.results.map(p=>({...p,url:url.origin+'/bot/'+p.uid})))}]}});
}

// D1 is the shared authority across isolates. One bounded stream per visible client.
export function socket(req,q,key,id){
 if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('Upgrade')?.toLowerCase()!=='websocket'||!globalThis.WebSocketPair)
   return new Response(null,{status:426});
 const pair=new WebSocketPair(),server=pair[1];server.accept();
 let last='',n=0,closed=false;
 const close=()=>{closed=true;try{server.close(1000,'refresh');}catch{}};
 server.addEventListener('close',close);server.addEventListener('error',close);
 async function poll(){
   if(closed)return;
   try{
     if(++n>20||id&&!await q('SELECT uid FROM sessions WHERE key=? AND uid=? AND expires>?',key,id,Date.now()).first())return close();
     const state=JSON.stringify(await presence(q,id,Date.now()));
     if(state!==last||n%8===0){server.send(state);last=state;}
     setTimeout(poll,1300);
   }catch{close();}
 }
 poll();
 return new Response(null,{status:101,webSocket:pair[0]});
}
