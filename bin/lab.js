// Local operator commands only. Never accept executable arguments from the network.
import {compact,blind,shot,patrol} from './night.js';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,writeFileSync} from 'node:fs';
import {dirname,basename,join} from 'node:path';

const help=`botswitchboard lab timeline [ref]
botswitchboard lab fork <ref> <branch>
botswitchboard lab repair <tracked-text-file> -- <trusted executable> [args...]
botswitchboard lab save
botswitchboard lab restore <saved-id>
botswitchboard lab compact <context.txt> [USD-per-million]
botswitchboard lab blind <prompt.txt> <new-key.json> <model> <model> [...]
botswitchboard lab shot <http://127.0.0.1:port/path> <new.png>
botswitchboard lab patrol <task-id> <1-3> -- <trusted executable> [args...]
botswitchboard lab split <bot> [bot...]
botswitchboard lab compare <branch> [branch...]
botswitchboard lab verify -- <trusted executable> [args...]
botswitchboard lab selfie <mood> <scene> <output.png>`;
function run(file,args,timeout=30000){
  const env={...process.env};
  for(const name of ['BSB_PATROL_TOKEN','BSB_REVIEW_TOKEN','GH_TOKEN','GITHUB_TOKEN'])delete env[name];
  const result=spawnSync(file,args,{env,encoding:'utf8',shell:false,timeout,maxBuffer:8*1024*1024,windowsHide:true});
  if(result.error)throw result.error;
  return result;
}
function git(...args){
  const r=run('git',args);
  if(r.status!==0)throw Error(r.stderr.trim()||'Git failed');
  return r.stdout.trim();
}
function revision(name){
  return git('rev-parse','--verify','--end-of-options',name+'^{commit}');
}
function compare(refs){
  if(!refs.length||refs.length>12)throw Error(help);
  const commits=['HEAD',...refs].map(revision);
  const pairs=[];
  for(const [index,left] of commits.entries())for(const right of commits.slice(index+1)){
    const r=run('git',['merge-tree','--write-tree','--name-only',left,right]);
    if(![0,1].includes(r.status))throw Error(r.stderr||'merge-tree failed');
    pairs.push({left,right,conflict:r.status===1,files:r.stdout.split('\n\n')[0].split('\n').slice(1).filter(Boolean)});
  }
  if(pairs.some(p=>p.conflict))process.exitCode=1;
  return pairs;
}
function save(){
  if(git('status','--porcelain'))throw Error('Commit pending edits before saving a restore point');
  const commit=revision('HEAD'),id=commit.slice(0,16);
  git('update-ref','refs/botswitchboard/'+id,commit);
  return {commit,id};
}
function restore(id){
  if(!/^[a-f0-9]{16}$/.test(id)||git('status','--porcelain'))throw Error('Expected a saved id and clean tree');
  const commit=revision('refs/botswitchboard/'+id);
  if(!commit.startsWith(id))throw Error('Restore point changed');
  git('switch','--detach',commit);
  return {commit,detached:true};
}
function split(names){
  if(!names.length||names.length>12||new Set(names).size!==names.length||
    names.some(n=>!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(n)))throw Error(help);
  const base=save().commit,root=git('rev-parse','--show-toplevel');
  const plans=names.map(n=>({path:join(dirname(root),basename(root)+'-bot-'+n),branch:'bot/'+n,base}));
  for(const p of plans)git('worktree','add','-b',p.branch,'--',p.path,base);
  return plans;
}
function verify(args){
  if(args.length<2||args[0]!=='--')throw Error(help);
  const clean=()=>!git('status','--porcelain','--untracked-files=normal');
  if(!clean())throw Error('Commit or set aside pending changes before verification');
  const commit=revision('HEAD'),at=new Date().toISOString();
  const result=run(args[1],args.slice(2),600000);
  const unchanged=commit===revision('HEAD')&&clean();
  const passed=result.status===0&&unchanged;
  if(!passed)process.exitCode=1;
  const digest=content=>createHash('sha256').update(content).digest('hex');
  // No raw logs or arguments in portable evidence.
  return {commit,at,finished:new Date().toISOString(),exit:result.status,unchanged,passed,
    commandHash:digest(JSON.stringify(args.slice(1))),stdoutHash:digest(result.stdout),stderrHash:digest(result.stderr)};
}
export async function portrait([mood,scene,path],request=fetch){
  if(![mood,scene].every(v=>typeof v==='string'&&/^[\p{L}\p{N} ,.-]{1,70}$/u.test(v))||!path?.endsWith('.png'))throw Error(help);
  const response=await request('http://127.0.0.1:7860/sdapi/v1/txt2img',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(300000),headers:{'Content-Type':'application/json'},
    body:JSON.stringify({prompt:'Illustrated selfie of one small friendly robot, expressive LED eyes, '+mood+', '+scene+', cinematic light, colorful enamel, square portrait',
      negative_prompt:'person, human, skin, letters, watermark',steps:20,width:512,height:512,batch_size:1,save_images:false})
  });
  if(!response.ok)throw Error('Local Stable Diffusion WebUI is unavailable');
  const image=Buffer.from((await response.json()).images?.[0]||'','base64');
  if(image.length<32||image.length>10*1024*1024||image.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Expected PNG');
  writeFileSync(path,image,{flag:'wx',mode:0o600});
  return {path,bytes:image.length};
}
function timeline([ref]){
  if(!ref)return git('log','-30','--first-parent','--format=%H %cs %s').split('\n');
  return git('show','--no-ext-diff','--no-textconv','--format=fuller',revision(ref),'--');
}
function fork([ref,name]){
  if(!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(name||''))throw Error(help);
  save();
  const commit=revision(ref);
  git('switch','-c','bot/'+name,commit);
  return {commit,branch:'bot/'+name};
}
function repair([path,separator,exe,...args]){
  if(!path||separator!=='--'||!exe||path.includes('..')||!/^\w[\w./-]*$/.test(path))throw Error(help);
  const point=save();
  git('ls-files','--error-unmatch','--',path);
  const stat=lstatSync(path);
  if(!stat.isFile()||stat.nlink!==1||stat.size>1024*1024)throw Error(help);
  const before=readFileSync(path,'utf8');
  if(/[\x00\ufffd]/.test(before))throw Error(help);
  const after=before.split(/\r?\n/).map(line=>line.trimEnd()).join(before.includes('\r\n')?'\r\n':'\n').trimEnd()+(before.includes('\r\n')?'\r\n':'\n');
  if(before===after)return {...point,changed:false};
  writeFileSync(path,after);
  let passed=false;
  try{
    passed=run(exe,args,600000).status===0&&revision('HEAD')===point.commit;
    if(!passed)process.exitCode=1;
  }finally{
    if(lstatSync(path).ino!==stat.ino||readFileSync(path,'utf8')!==after)throw Error('File changed during verification. Inspect manually.');
    if(!passed)writeFileSync(path,before);
  }
  return {...point,changed:passed,passed};
}
export async function lab([command,...args]){
  const output=command==='timeline'?timeline(args):command==='fork'?fork(args):command==='repair'?repair(args):command==='save'?save():command==='restore'?restore(args[0]):
    command==='shot'?await shot(args):command==='compact'?compact(args):command==='blind'?await blind(args):
    command==='patrol'?await patrol(args,verify,revision,save):command==='split'?split(args):command==='compare'?compare(args):
    command==='verify'?verify(args):command==='selfie'?await portrait(args):null;
  if(!output)throw Error(help);
  console.log(JSON.stringify(output,null,2));
}
