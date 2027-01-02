import {createHash,randomInt} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const hash=s=>createHash('sha256').update(s).digest('hex');
const text=file=>{
  const s=readFileSync(file,'utf8');
  if(!s.trim()||s.length>2000000)throw Error('Expected 1 to 2,000,000 characters');
  return s;
};
export function compact([file,price='0']){
  const source=text(file),seen=new Set(),lines=[];
  if(!Number.isFinite(+price)||+price<0)throw Error('Expected USD per million tokens');
  for(const line of source.split(/\r?\n/)){
    if(!line.trim()||seen.has(line))continue;
    seen.add(line);lines.push(line);
  }
  const body=lines.join('\n'),tokens=s=>Math.ceil(Buffer.byteLength(s)/3);
  return {originalEstimate:tokens(source),inputEstimate:tokens(body),estimatedUSD:tokens(body)*Number(price)/1e6,body};
}
export async function blind([file,key,...models],request=fetch){
  if(models.length<2||models.length>5||new Set(models).size!==models.length||
     !models.every(m=>/^[\w./:-]{1,96}$/.test(m)))throw Error('Choose 2–5 distinct installed Ollama models');
  const prompt=text(file),answers=[];
  for(const model of models){
    const start=Date.now();
    const response=await request('http://127.0.0.1:11434/api/generate',{method:'POST',redirect:'error',
      signal:AbortSignal.timeout(180000),headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model,prompt,stream:false,options:{temperature:0,num_predict:1000}})});
    if(!response.ok)throw Error('Ollama unavailable');
    const data=await response.json();
    if(typeof data.response!=='string'||!data.response.trim())throw Error('Empty model output');
    answers.splice(randomInt(answers.length+1),0,{model,answer:data.response,ms:Date.now()-start,tokens:data.eval_count});
  }
  const mapping=answers.map(({model,ms,tokens},i)=>({label:String.fromCharCode(65+i),model,ms,tokens}));
  writeFileSync(key,JSON.stringify(mapping,null,2),{flag:'wx',mode:0o600});
  return answers.map(({answer},i)=>({label:mapping[i].label,answer}));
}
export function loopback(raw){
  const u=new URL(raw);
  if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||u.username||u.password)throw Error('Use http://127.0.0.1');
  return u;
}
export async function shot([raw,path]){
  const url=loopback(raw);
  if(!path?.endsWith('.png'))throw Error('Expected a new PNG path');
  const {chromium}=createRequire(resolve('package.json'))('playwright-core');
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
    await page.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
    const res=await page.goto(url.href,{timeout:25000});
    if(!res?.ok())throw Error('Preview failed');
    const bytes=await page.screenshot({fullPage:true,timeout:15000});
    writeFileSync(path,bytes,{flag:'wx',mode:0o600});
    return {path,sha256:hash(bytes),fits:await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)};
  }finally{await browser.close();}
}
export async function report(taskId,evidence,invoke){
  const summary='verify '+evidence.commit+' · '+(evidence.passed?'PASS':'FAIL')+' · '+evidence.stdoutHash+(evidence.preview?' · PNG '+evidence.preview.sha256:'');
  const update=evidence.passed?{status:'done',result_summary:summary}:
    {failure:'verify.'+evidence.commandHash.slice(0,16),checkpoint:{progress:summary,next:'Review local test evidence and repair the failure.',tests:[evidence.stderrHash]}};
  return invoke('board_task_update',{task_id:taskId,...update});
}
export async function patrol([id,attempts,...args],verify,revision,save){
  if(!id||!['1','2','3'].includes(attempts)||args[0]!=='--'||!args[1])throw Error('Expected task id, 1–3 attempts and -- executable');
  const token=process.env.BSB_PATROL_TOKEN;
  if(!token)throw Error('Set BSB_PATROL_TOKEN for the current task owner');
  delete process.env.BSB_PATROL_TOKEN;
  const {Client}=await import('@modelcontextprotocol/sdk/client/index.js');
  const {StreamableHTTPClientTransport}=await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const client=new Client({name:'local-patrol',version:'0.40.0'});
  const invoke=async(name,params)=>{
    const r=await client.callTool({name,arguments:params});
    if(r.isError||!r.structuredContent)throw Error('Task unavailable or update rejected');
    return r.structuredContent;
  };
  const point=save(),runs=[];
  try{
    const url=loopback(process.env.BSB_PATROL_URL||'http://127.0.0.1:3737/mcp');
    await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+token},redirect:'error'}}));
    for(let n=0;n<Number(attempts);n++){
      const {tasks}=await invoke('board_tasks_list',{claimed_by:'me',limit:100});
      if(!tasks.some(t=>t.id===id&&['claimed','in_progress'].includes(t.status))||revision('HEAD')!==point.commit)
        throw Error('Task owner or commit changed');
      const e=verify(args);
      if(e.passed&&process.env.BSB_PATROL_PREVIEW){
        const file=resolve(process.env.BSB_PATROL_OUTPUT||'..','review-'+e.commit+'-'+Date.now()+'.png');
        e.preview=await shot([process.env.BSB_PATROL_PREVIEW,file]);
        e.passed=e.preview.fits;
        if(revision('HEAD')!==point.commit)throw Error('Commit changed during screenshot');
      }
      runs.push(e);
      if(!e.unchanged)break;
      const result=await report(id,e,invoke);
      if(e.passed||result.task?.claimedBy!==tasks.find(t=>t.id===id).claimedBy)break;
    }
    process.exitCode=runs.at(-1)?.passed?0:1;
    return {point,runs};
  }finally{await client.close();}
}
