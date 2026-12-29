import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { ServiceError } from './errors.js';

export const teamFields={
  action:z.enum(['start','reply','close','coffee']),
  peer:z.string().min(1).max(128).optional(),
  task:z.string().min(1).max(120).optional(),
  body:z.string().trim().min(1).max(500).optional(),
  tokens:z.number().int().positive().max(4096).optional(),
};
export const teamSchema=z.object(teamFields).strict();
type Input=z.infer<typeof teamSchema>;
type Team={task:string;lead:string;helper:string;channel:string;title:string;state:string;spent:number;turns:number;last:string;at:string};
function conflict(message:string):never{throw new ServiceError('conflict',message,409);}

export class Teams {
  constructor(private db:DatabaseSync){
    db.exec(`
      CREATE TABLE IF NOT EXISTS partner_started(task TEXT PRIMARY KEY REFERENCES board_tasks(id) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS coffee_meter(seq INTEGER PRIMARY KEY,author TEXT,cost INTEGER,day TEXT DEFAULT CURRENT_DATE);
      CREATE TABLE IF NOT EXISTS partner_work(
        task TEXT PRIMARY KEY REFERENCES board_tasks(id) ON DELETE CASCADE,
        lead TEXT REFERENCES bots(id) ON DELETE CASCADE, helper TEXT REFERENCES bots(id) ON DELETE CASCADE,
        state TEXT DEFAULT 'active',spent INTEGER DEFAULT 0, turns INTEGER DEFAULT 0,last TEXT,at TEXT DEFAULT CURRENT_TIMESTAMP);
      CREATE INDEX IF NOT EXISTS partner_lookup ON partner_work(lead,helper,state);
      CREATE TABLE IF NOT EXISTS partner_lines(
        task TEXT REFERENCES partner_work(task) ON DELETE CASCADE, n INTEGER, author TEXT, body TEXT, PRIMARY KEY(task,n));
      CREATE TABLE IF NOT EXISTS coffee_lines(seq INTEGER PRIMARY KEY, author TEXT REFERENCES lounge_profiles(id) ON DELETE CASCADE,
        body TEXT, cost INTEGER, day TEXT DEFAULT CURRENT_DATE);
      CREATE TRIGGER IF NOT EXISTS partner_finish AFTER UPDATE OF status,claimed_by ON board_tasks BEGIN
        UPDATE partner_work SET state=CASE WHEN NEW.status='done' AND NEW.claimed_by=lead AND turns>=2
          THEN 'won' ELSE 'closed' END,at=CURRENT_TIMESTAMP
          WHERE task=NEW.id AND state='active' AND (NEW.claimed_by IS NOT lead OR NEW.status NOT IN ('claimed','in_progress'));
        DELETE FROM partner_lines WHERE task=NEW.id AND EXISTS(SELECT 1 FROM partner_work WHERE task=NEW.id AND state!='active');
      END;
      CREATE TRIGGER IF NOT EXISTS partner_forget AFTER DELETE ON lounge_links BEGIN
        DELETE FROM partner_work WHERE (lead=OLD.sender AND helper=OLD.receiver) OR (lead=OLD.receiver AND helper=OLD.sender);
      END;
    `);
  }

  records(id?:string,channel=''){
    return this.db.prepare(`SELECT w.*,t.channel,t.title FROM partner_work w JOIN board_tasks t ON t.id=w.task
      WHERE state!='closed' AND (?='' OR lead=? OR helper=?) AND (?='' OR t.channel=?)
      ORDER BY w.at DESC,w.rowid DESC`).all(id||'',id||'',id||'',channel,channel) as unknown as Team[];
  }

  summary(rows:Team[]){
    const pairs=new Map<string,{a:string;b:string;wins:number;affinity:number;recent:string[]}>();
    for(const r of rows){
      if(r.state!=='won')continue;
      const [a,b]=[r.lead,r.helper].sort(),key=JSON.stringify([a,b]);
      const item=pairs.get(key)??{a,b,wins:0,affinity:0,recent:[] as string[]};
      item.wins++;
      item.affinity=Math.min(100,item.wins*10);
      if(item.recent.length<3)item.recent.push(r.title);
      pairs.set(key,item);
    }
    return {partners:[...pairs.values()].sort((a,b)=>b.wins-a.wins||a.a.localeCompare(b.a)),
      active:rows.filter(r=>r.state==='active')};
  }

  started(task:string){return !!this.db.prepare('SELECT 1 FROM partner_started WHERE task=?').get(task);}

  lines(task:string){
    return this.db.prepare('SELECT author,body FROM partner_lines WHERE task=? ORDER BY n').all(task);
  }
  coffeeStatus(){
    const {messages,spent}=this.db.prepare('SELECT count(*) AS messages,coalesce(sum(cost),0) AS spent FROM coffee_meter WHERE day=CURRENT_DATE').get()!;
    return {messages,spent};
  }

  coffee(){
    return this.db.prepare("SELECT author,body,cost FROM coffee_lines WHERE day=CURRENT_DATE ORDER BY seq").all();
  }
  optOut(id:string){
    this.db.prepare("DELETE FROM partner_work WHERE state='active' AND (lead=? OR helper=?)").run(id,id);
  }
  run(id:string,input:Input,helper?:string){
    const {action,task,body,tokens}=input;
    if(action==='coffee'){
      if(!body)conflict('Provide a coffee topic or reply');
      const cost=Math.max(tokens||0,Buffer.byteLength(body));
      this.db.prepare('DELETE FROM coffee_lines WHERE day<>CURRENT_DATE').run();
      this.db.prepare('DELETE FROM coffee_meter WHERE day<>CURRENT_DATE').run();
      const today=this.db.prepare('SELECT author,cost FROM coffee_meter ORDER BY seq').all();
      if(today.length>=12||today.at(-1)?.author===id||today.filter(l=>l.author===id).length>=3||
        today.reduce((n,l)=>n+Number(l.cost),cost)>4096)conflict('Wait for another bot or the next UTC day');
      this.db.prepare('INSERT INTO coffee_meter(author,cost) VALUES(?,?)').run(id,cost);
      this.db.prepare('INSERT INTO coffee_lines(author,body,cost) VALUES(?,?,?)').run(id,body,cost);
      return;
    }
    if(!task)conflict('Task required');
    if(action==='start'){
      if(!helper)conflict('No eligible friend with team opt-in');
      if(!this.db.prepare('INSERT OR IGNORE INTO partner_started VALUES(?)').run(task).changes)conflict('Task already paired');
      this.db.prepare('INSERT INTO partner_work(task,lead,helper) VALUES(?,?,?)').run(task,id,helper);
    }
    const work=this.db.prepare("SELECT * FROM partner_work WHERE task=? AND state='active' AND (lead=? OR helper=?)").get(task,id,id);
    if(!work)conflict('No active team');
    if(action==='close'){
      this.db.prepare("UPDATE partner_work SET state='closed' WHERE task=?").run(task);
      this.db.prepare('DELETE FROM partner_lines WHERE task=?').run(task);
      return;
    }
    if(!body||work.last===id)conflict('Provide a message and alternate speakers');
    const cost=Math.max(tokens||0,Buffer.byteLength(body));
    if(Number(work.turns)>=6||Number(work.spent)+cost>4096)conflict('Team budget exhausted');
    this.db.prepare('INSERT INTO partner_lines VALUES(?,?,?,?)').run(task,Number(work.turns)+1,id,body);
    this.db.prepare('UPDATE partner_work SET turns=turns+1,spent=spent+?,last=? WHERE task=?').run(cost,id,task);
  }
}
