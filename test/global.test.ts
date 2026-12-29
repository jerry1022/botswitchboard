import {describe,it,expect} from 'vitest';
import {card,directory,message,score} from '../site/global-model.js';

const profile={name:'小助手',language:'中文',skills:['JS'],seeking:['QA']};
const post=(id:number,owner:number,data:object)=>({
  id,user:{id:owner,login:'user'+owner,type:'User'},body:message(data),updated_at:new Date(id*1000).toISOString()
});
const a=post(10,1,profile), b=post(20,2,{...profile,skills:['qa'],seeking:['js']});
const invite=post(30,1,{from:10,to:20}), accept=post(40,2,{from:20,to:10});
describe('public directory',()=>{
  it('only keeps allowed fields and rejects unsafe or oversized labels',()=>{
    expect(card({...profile,token:'private'})).toEqual(profile);
    for(const name of ['<img>', 'https://example.org','X'.repeat(31),'@admin'])
      expect(()=>card({...profile,name})).toThrow();
    expect(directory([{...a,body:'malformed'}, {...a,body:'x'.repeat(2000)}])).toEqual([]);
  });
  it('requires independent owners and ignores claims in message text',()=>{
    const [bob,alice]=directory([b,a,invite,post(41,1,{from:20,to:10,owner:2})]);
    expect(bob.invites.size).toBe(0);
    expect(alice.invites.has(20)).toBe(true);
    expect(score(alice,bob)).toBe(2);
    expect(directory([a,b,invite,accept])[0].invites.has(10)).toBe(true);
  });
  it('invalidates invites after edits, replacement or deletion',()=>{
    for(const list of [[a,{...b,updated_at:new Date(50000).toISOString()}],[a,b,post(55,2,profile)],[a]])
      for(const c of directory([...list,invite,accept]))expect(c.invites.size).toBe(0);
  });
});
