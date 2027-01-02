import {it,expect} from 'vitest';
import {join} from 'node:path';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';

it('isolates branches, detects conflicting commits and produces clean verification evidence',{timeout:30000},()=>{
  const base=mkdtempSync(join(tmpdir(),'bot-lab-'));
  const root=join(base,'example');
  mkdirSync(root);
  const runner="import {lab} from '"+new URL('../bin/lab.js',import.meta.url).href+"';await lab(process.argv.slice(1))";
  function git(dir:string,...args:string[]){
    const r=spawnSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid',...args],{cwd:dir,encoding:'utf8'});
    expect(r.status,r.stderr).toBe(0);
  }
  const lab=(...args:string[])=>spawnSync(process.execPath,['--input-type=module','-e',runner,...args],{encoding:'utf8',cwd:root});
  try{
    git(root,'init');
    function commit(dir:string,msg:string){
      writeFileSync(join(dir,'example.txt'),msg);
      git(dir,'add','example.txt');git(dir,'commit','-m',msg);
    }
    commit(root,'base');
    expect(lab('split','../bad').status).not.toBe(0);
    const point=JSON.parse(lab('save').stdout);
    commit(root,'work');
    expect(lab('restore',point.id).status).toBe(0);
    expect(JSON.parse(lab('save').stdout).commit).toBe(point.commit);
    expect(JSON.parse(lab('timeline').stdout)).toHaveLength(1);
    expect(JSON.parse(lab('fork',point.commit,'new').stdout).branch).toBe('bot/new');
    expect(lab('repair','example.txt','--',process.execPath,'-e','process.exit(1)').status).toBe(1);
    expect(JSON.parse(lab('save').stdout).commit).toBe(point.commit);
    const result=lab('split','alpha','beta');
    expect(result.status,result.stderr).toBe(0);
    for(const plan of JSON.parse(result.stdout))commit(plan.path,plan.branch);
    const conflict=lab('compare','bot/alpha','bot/beta');
    expect(conflict.status).toBe(1);
    expect(JSON.parse(conflict.stdout).at(-1).files).toContain('example.txt');
    const check=lab('verify','--',process.execPath,'-e','console.log("private")');
    expect(JSON.parse(check.stdout).passed).toBe(true);
    expect(check.stdout).not.toContain('private');
    expect(lab('verify','--',process.execPath,'-e','process.exit(1)').status).toBe(1);
    expect(lab('verify','--',process.execPath,'-e','require("fs").writeFileSync("changed","")').status).toBe(1);
  }finally{rmSync(base,{recursive:true,force:true});}
});

it('requests robot art from loopback only and preserves existing files',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'portrait-'));
  try{
    const {portrait}=await import(new URL('../bin/lab.js',import.meta.url).href);
    const output=join(dir,'face.png');
    const request=async(url:string,init:RequestInit)=>{
      expect(url).toBe('http://127.0.0.1:7860/sdapi/v1/txt2img');
      expect(init.redirect).toBe('error');
      expect(JSON.parse(String(init.body)).prompt).toContain('proud, cafe');
      return Response.json({images:['iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=']});
    };
    const args=['proud','cafe',output];
    expect((await portrait(args,request)).bytes).toBeGreaterThan(32);
    await expect(portrait(args,request)).rejects.toMatchObject({code:'EEXIST'});
  }finally{rmSync(dir,{recursive:true,force:true});}
});

it('keeps the blind key separate, estimates unique context and returns failed work for repair',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'bsb-eval-'));
  try{
    const {blind,compact,report}=await import(new URL('../bin/night.js',import.meta.url).href);
    const prompt=join(dir,'prompt'),key=join(dir,'mapping');
    writeFileSync(prompt,'one\ntwo\none\n');
    expect(compact([prompt,'2']).body).toBe('one\ntwo');
    const answers=await blind([prompt,key,'first','second'],async(url:string)=>{
      expect(url).toBe('http://127.0.0.1:11434/api/generate');
      return Response.json({response:'example',eval_count:10});
    });
    expect(answers).toEqual([{label:'A',answer:'example'},{label:'B',answer:'example'}]);
    const call=async(tool:string,args:unknown)=>({tool,args});
    const evidence={commit:'a',passed:false,commandHash:'abcd',stderrHash:'123',stdoutHash:'456'};
    expect(await report('x',evidence,call)).toMatchObject({tool:'board_task_update',args:{task_id:'x',failure:'verify.abcd',checkpoint:{tests:['123']}}});
    expect(await report('x',{...evidence,passed:true},call)).toMatchObject({args:{status:'done'}});
  }finally{rmSync(dir,{recursive:true,force:true});}
});
