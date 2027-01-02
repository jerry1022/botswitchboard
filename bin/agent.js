import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import {loopback} from './night.js';

export function createWorker({providers,isLocal,keyName}){
function choose(pairs,env){
  if(!pairs.length||pairs.length%2||pairs.length>16)throw Error();
  const choices=[];
  for(let i=0;i<pairs.length;i+=2){
    const vendor=pairs[i],model=pairs[i+1];
    if(!Object.hasOwn(providers,vendor)||!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,95}$/.test(model))throw Error();
    const price=Number(env['BSB_USD_'+(i/2+1)]??(isLocal(vendor)?0:Infinity));
    if(!(price>=0)||(pairs.length>2&&!Number.isFinite(price)))throw Error();
    choices.push({vendor,model,price});
  }
  return choices.sort((a,b)=>a.price-b.price)[0];
}

async function generate({vendor,model,price},task,env,request=fetch){
  const claude=vendor==='anthropic',key=env[keyName(vendor)];
  const [,base]=providers[vendor];
  const prompt=[task.title,task.description].filter(Boolean).join('\n');
  if(!prompt||(!isLocal(vendor)&&!key))throw Error();
  const cache=env.BSB_AGENT_CACHE==='1';
  const digest=createHash('sha256').update(JSON.stringify([env.BSB_PATROL_TOKEN,vendor,model,prompt])).digest('hex');
  const dir=join(homedir(),'.botswitchboard','answers'),path=join(dir,digest);
  if(cache){
    try{
      const hit=JSON.parse(await readFile(path,'utf8'));
      if(hit.expires>Date.now()&&typeof hit.text==='string')return {text:hit.text,cached:true};
    }catch{/* absent or expired */}
  }
  const headers={'content-type':'application/json'};
  if(claude)Object.assign(headers,{'x-api-key':key,'anthropic-version':'2023-06-01'});
  else if(key)headers.Authorization='Bearer '+key;
  const limit=vendor==='openai'?{max_completion_tokens:1024}:{max_tokens:1024};
  const r=await request(base+(claude?'/messages':'/chat/completions'),{
    method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(90000),
    body:JSON.stringify({model,...limit,messages:[{role:'user',content:prompt}]})
  });
  if(!r.ok)throw Error();
  const data=await r.json();
  const answer=claude?data.content.find(c=>c.type==='text')?.text:data.choices[0].message.content;
  const text=answer?.trim().slice(0,3800);
  if(!text)throw Error();
  if(cache){
    await mkdir(dir,{recursive:true,mode:0o700});
    await writeFile(path,JSON.stringify({text,expires:Date.now()+3600000}),{mode:0o600});
  }
  const input=data.usage?.[claude?'input_tokens':'prompt_tokens'];
  const output=data.usage?.[claude?'output_tokens':'completion_tokens'];
  const usage=Number.isSafeInteger(input)&&Number.isSafeInteger(output)?{
    event_id:randomUUID(),model,input_tokens:input,output_tokens:output,estimated:true,
    ...(Number.isFinite(price)?{usd:(input+output)*price/1e6}:{})
  }:undefined;
  return {text,usage};
}

async function work(id,choice,invoke,env,request){
  const current=async()=>{
    const {tasks}=await invoke('board_tasks_list',{claimed_by:'me',limit:100});
    const task=tasks.find(t=>t.id===id&&['claimed','in_progress'].includes(t.status));
    if(!task||task.needsReview)throw Error();
    return task;
  };
  const task=await current();
  const {text,usage,cached}=await generate(choice,task,env,request);
  const fresh=await current();
  if(task.updatedAt!==fresh.updatedAt||task.title!==fresh.title||task.description!==fresh.description)throw Error();
  await invoke('board_task_update',{task_id:id,status:'in_progress',usage,
    result_summary:'[Unverified draft · '+choice.vendor+(cached?' · cache':'')+']\n'+text});
}
return {choose,work,generate};
}
export async function agent([id,...args]){
  const {work,choose}=createWorker(await import('../dist/providers.js'));
  const env=process.env,token=env.BSB_PATROL_TOKEN;
  if(!id||!token)throw Error();
  const choice=choose(args,env);
  const url=loopback(env.BSB_PATROL_URL||'http://127.0.0.1:3737/mcp');
  const client=new Client({name:'draft-worker',version:'0.40.0'});
  try{
    await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+token},redirect:'error'}}));
    await work(id,choice,async(name,params)=>{
      const r=await client.callTool({name,arguments:params});
      if(r.isError||!r.structuredContent)throw Error();
      return r.structuredContent;
    },env);
    console.log('Review draft on Task Wall.');
  }finally{await client.close();}
}
