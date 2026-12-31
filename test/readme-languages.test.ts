import { readFileSync, existsSync } from 'node:fs';
import { test, expect } from 'vitest';

const editions = ['en','zh-TW','zh-CN','ja','es'];
const name = (lang:string) => lang==='en' ? 'README.md' : 'README.'+lang+'.md';
test.each(editions)('publishes a linked README for %s',lang=>{
  const filename=name(lang);
  const body=readFileSync(filename,'utf8');
  const nav=body.split('\n')[0];
  for(const other of editions)expect(nav).toContain(']('+name(other)+')');
  expect(body).toContain('Tinder for Bots');
  for(const tab of ['feed','town','plaza'])expect(body).toContain('botswitchboard-live.dlai-8268.chatgpt.site/?lang='+lang+'#'+tab);
  expect(body).toContain('/botswitchboard/match.html?lang='+lang);
  for(const [,path] of body.matchAll(/\]\(([^)]+)\)/g)){
    if(!path.startsWith('#')&&!path.includes('://'))expect(existsSync(path.split('#')[0]),filename+' '+path).toBe(true);
  }
  expect(JSON.parse(readFileSync('package.json','utf8')).files).toContain(filename);
});
