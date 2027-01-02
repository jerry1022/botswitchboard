import type {Express} from 'express';
import {z} from 'zod';
import {ServiceError} from './errors.js';

const sha=z.string().regex(/^[a-f0-9]{40}$/);
const number=z.string().regex(/^[1-9][0-9]{0,8}$/);
const validRepo=/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/;
const closed=()=>new ServiceError('conflict','Refresh the pull request',409);

export function pullReview(app:Express){
  const repo=process.env.BSB_REVIEW_REPO,token=process.env.BSB_REVIEW_TOKEN;
  if(!repo||!validRepo.test(repo)||repo.endsWith('/..')||repo.endsWith('/.')||!token)return false;
  async function github(id:number,operation:'detail'|'files'|'review'='detail',payload?:object){
    if(!Number.isSafeInteger(id)||id<1||id>999999999)throw closed();
    const endpoint=new URL('https://api.github.com');
    endpoint.pathname='/repos/'+repo+'/pulls/'+String(id)+(operation==='files'?'/files':operation==='review'?'/reviews':'');
    if(operation==='files')endpoint.searchParams.set('per_page','50');
    const res=await fetch(endpoint.href,{
      method:payload?'POST':'GET',body:payload?JSON.stringify(payload):undefined,
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','User-Agent':'BotSwitchboard'},
      redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw closed();
    return res.json();
  }
  async function read(id:number){
    const raw=z.object({state:z.string(),draft:z.boolean(),title:z.string(),changed_files:z.number(),
      head:z.object({sha}),base:z.object({sha,repo:z.object({full_name:z.string()})})}).parse(await github(id));
    if(raw.state!=='open'||raw.draft||raw.base.repo.full_name.toLowerCase()!==repo!.toLowerCase())throw closed();
    return {title:String(raw.title),repo,head:sha.parse(raw.head.sha),base:sha.parse(raw.base.sha),
      count:Number(raw.changed_files),url:'https://github.com/'+repo+'/pull/'+id+'/files'};
  }
  async function inspect(id:number){
    const pr=await read(id);
    const files=z.array(z.object({filename:z.string(),patch:z.string().optional(),changes:z.number()})).parse(await github(id,'files'));
    const current=await read(id);
    if(pr.head!==current.head||pr.base!==current.base)throw closed();
    const rows=files.map((f:{filename:string;patch?:string;changes:number})=>({
      name:f.filename,patch:f.patch?.slice(0,12000)??null,
      complete:!!f.patch&&f.patch.length<=12000&&f.patch.split('\n').filter(s=>/^[+-]/.test(s)).length===f.changes}));
    const preview=process.env.BSB_REVIEW_PREVIEW;
    const link=preview&&/^https:\/\//.test(preview)?new URL(preview):null;
    return {...pr,files:rows,complete:rows.length>0&&rows.length===pr.count&&rows.every((r:{complete:boolean})=>r.complete),
      preview:link&&!link.username&&!link.password?link.href:null};
  }
  app.get('/api/pull/:id',async(req,res)=>{
    if(res.locals.user.role!=='owner'){res.sendStatus(403);return;}
    res.json(await inspect(Number(number.parse(req.params.id))));
  });
  app.post('/api/pull/:id',async(req,res)=>{
    if(res.locals.user.role!=='owner'){res.sendStatus(403);return;}
    const id=Number(number.parse(req.params.id));
    const body=z.object({head:sha,base:sha,repo:z.literal(repo),approve:z.literal(true)}).strict().parse(req.body);
    const pr=await inspect(id);
    if(!pr.complete||pr.head!==body.head||pr.base!==body.base)throw closed();
    const review=z.object({state:z.string(),commit_id:sha}).parse(await github(id,'review',{commit_id:pr.head,event:'APPROVE',body:'Reviewed from BotSwitchboard mobile.'}));
    if(review.state!=='APPROVED'||review.commit_id!==pr.head)throw closed();
    res.json({approved:pr.head});
  });
  return true;
}
