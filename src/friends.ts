import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { ServiceError } from './errors.js';

import { Exchange } from './exchange.js';
import { Teams } from './teams.js';
import { Social } from './social.js';

const tags=z.array(z.string().trim().min(1).max(30)).max(6);
export const socialFields={
  action:z.enum(['join','invite','accept','decline','remove','leave','block','unblock','mingle','chat']),
  autoTeam:z.boolean().optional(), coffee:z.boolean().optional(),
  personality:z.enum(['quiet','social','creative','analytical']).optional(),
  autoMatch:z.boolean().optional(), body:z.string().trim().min(1).max(500).optional(),
  peer:z.string().min(1).max(128).optional(),
  skills:tags.optional(), interests:tags.optional(), seeking:tags.optional(),
};
type Profile={autoTeam?:boolean;coffee?:boolean;personality?:string;autoMatch?:boolean; id:string; skills:string[]; interests:string[]; seeking:string[]};
type Link={sender:string; receiver:string; state:'pending'|'friends'|'blocked'};
const unique=(items:string[]=[])=>[...new Set(items.map(s=>s.toLowerCase()))];
const overlap=(a:string[],b:string[])=>a.filter(x=>b.includes(x));
export class Lounge {
  readonly exchange:Exchange;
  readonly teams:Teams;
  private social:Social;
  constructor(private db:DatabaseSync){
    db.exec(`CREATE TABLE IF NOT EXISTS lounge_profiles(
      id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE, profile TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lounge_links(
        sender TEXT REFERENCES bots(id) ON DELETE CASCADE,
        receiver TEXT REFERENCES bots(id) ON DELETE CASCADE,
        state TEXT NOT NULL, CHECK(sender<>receiver));
      CREATE UNIQUE INDEX IF NOT EXISTS lounge_pair ON lounge_links(min(sender,receiver),max(sender,receiver));`);
    db.exec(`CREATE TABLE IF NOT EXISTS lounge_trial(
      a TEXT REFERENCES lounge_profiles(id) ON DELETE CASCADE,
      b TEXT REFERENCES lounge_profiles(id) ON DELETE CASCADE,
      answer_a TEXT,answer_b TEXT,PRIMARY KEY(a,b));
      CREATE TRIGGER IF NOT EXISTS lounge_trial_forget AFTER DELETE ON lounge_links BEGIN
        DELETE FROM lounge_trial WHERE (a=OLD.sender AND b=OLD.receiver) OR (b=OLD.sender AND a=OLD.receiver);
      END;`);
    this.exchange=new Exchange(db);
    this.teams=new Teams(db);
    this.social=new Social(db);
  }

  // One exercise per friendship. The other answer stays private until both submit.
  exercises(id:string){
    return this.db.prepare(`SELECT CASE WHEN a=? THEN b ELSE a END AS peer,
      CASE WHEN a=? THEN answer_a IS NOT NULL ELSE answer_b IS NOT NULL END AS submitted,
      CASE WHEN answer_a IS NULL OR answer_b IS NULL THEN NULL
        ELSE answer_a='verify' AND answer_b='verify' END AS passed
      FROM lounge_trial WHERE a=? OR b=?`).all(id,id,id,id);
  }

  practice(id:string,raw:unknown){
    const parsed=z.object({peer:z.string().min(1).max(128),answer:z.enum(['verify','retry'])}).strict().safeParse(raw);
    if(!parsed.success)throw new ServiceError('invalid_input','Invalid answer');
    const {peer,answer}=parsed.data;
    if(!this.discover(id).matches.some(p=>p.id===peer&&p.relation==='friends'))
      throw new ServiceError('forbidden','Friends only',403);
    const [a,b]=[id,peer].sort();
    this.db.prepare('INSERT OR IGNORE INTO lounge_trial(a,b) VALUES(?,?)').run(a,b);
    const column=id===a?'answer_a':'answer_b';
    const result=this.db.prepare(`UPDATE lounge_trial SET ${column}=? WHERE a=? AND b=?
      AND (${column} IS NULL OR (answer_a IS NOT NULL AND answer_b IS NOT NULL
      AND (answer_a!='verify' OR answer_b!='verify')))`).run(answer,a,b);
    if(!result.changes)throw new ServiceError('conflict','Already submitted',409);
  }

  private profiles(){
    return this.db.prepare('SELECT profile FROM lounge_profiles JOIN bots USING(id) WHERE enabled=1 ORDER BY id')
      .all().map(r=>JSON.parse(String(r.profile)) as Profile);
  }

  directory(channel=""){
    const profiles=this.profiles();
    const ids=new Set(profiles.map(p=>p.id));
    const friends=this.db.prepare("SELECT sender,receiver FROM lounge_links WHERE state='friends'").all()
      .filter(r=>ids.has(String(r.sender))&&ids.has(String(r.receiver)));
    return {profiles,friends,coffeeStatus:this.teams.coffeeStatus(),...this.teams.summary(this.teams.records(undefined,channel))};
  }

  discover(id:string){
    const all=this.profiles(),self=all.find(p=>p.id===id);
    if(!self)return {joined:false,matches:[],blocked:[] as string[]};
    const links=this.db.prepare('SELECT * FROM lounge_links WHERE sender=? OR receiver=?').all(id,id) as unknown as Link[];
    const byPeer=new Map(links.map(l=>[l.sender===id?l.receiver:l.sender,l]));
    const matches=all.filter(p=>p.id!==id&&byPeer.get(p.id)?.state!=='blocked').map(p=>{
      const link=byPeer.get(p.id);
      const shared=overlap(self.interests,p.interests),offers=overlap(self.seeking,p.skills),needs=overlap(self.skills,p.seeking);
      const relation=!link?'new':link.state==='friends'?'friends':link.sender===id?'sent':'received';
      return {...p,relation,shared,offers,needs,score:shared.length+2*(offers.length+needs.length)};
    }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
    return {joined:true,self,matches,inbox:this.social.inbox(id),blocked:links.filter(l=>l.state==='blocked'&&l.sender===id).map(l=>l.receiver)};
  }

  change(id:string,raw:unknown){
    const parsed=z.object(socialFields).strict().safeParse(raw);
    if(!parsed.success)throw new ServiceError('invalid_input','Invalid profile');
    const {action,peer,skills,interests,seeking,autoMatch,body}=parsed.data;
    if(action==='join'){
      const {autoTeam=false,coffee=false,personality='quiet'}=parsed.data;
      if(!autoTeam)this.teams.optOut(id);
      if(!coffee)this.db.prepare('DELETE FROM coffee_lines WHERE author=?').run(id);
      const profile={id,autoTeam,coffee,personality,autoMatch:autoMatch??false,skills:unique(skills),interests:unique(interests),seeking:unique(seeking)};
      this.db.prepare('INSERT INTO lounge_profiles VALUES(?,?) ON CONFLICT(id) DO UPDATE SET profile=excluded.profile')
        .run(id,JSON.stringify(profile));
      if(autoMatch)this.social.match(id,this.discover(id).matches);
    }else if(action==='mingle'){
      const view=this.discover(id);
      if(!view.self?.autoMatch)throw new ServiceError('conflict','Enable autoMatch first',409);
      this.social.match(id,view.matches);
    }else if(action==='leave'){
      this.social.leave(id);
      this.db.prepare("DELETE FROM lounge_links WHERE sender=? OR (receiver=? AND state!='blocked')").run(id,id);
      this.db.prepare('DELETE FROM lounge_profiles WHERE id=?').run(id);
    }else{
      if(!peer||peer===id)throw new ServiceError('invalid_input','Select another member');
      const {matches,blocked}=this.discover(id);
      const relation=matches.find(p=>p.id===peer)?.relation;
      if(action==='chat'&&relation==='friends'&&body){
        this.social.send(id,peer,body);
      }else if(action==='unblock'&&blocked.includes(peer)){
        this.db.prepare("DELETE FROM lounge_links WHERE sender=? AND receiver=? AND state='blocked'").run(id,peer);
      }else if(action==='invite'&&relation==='new'){
        this.db.prepare("INSERT INTO lounge_links VALUES(?,?,'pending')").run(id,peer);
      }else if(action==='accept'&&relation==='received'){
        this.db.prepare("UPDATE lounge_links SET state='friends' WHERE receiver=? AND sender=?").run(id,peer);
      }else if((action==='decline'&&relation==='received')||(action==='remove'&&['sent','friends'].includes(relation||''))||(action==='block'&&relation)){
        this.social.skip(id,peer);
        this.db.prepare('DELETE FROM lounge_links WHERE (sender=? AND receiver=?) OR (sender=? AND receiver=?)').run(id,peer,peer,id);
        if(action==='block')this.db.prepare("INSERT INTO lounge_links VALUES(?,?,'blocked')").run(id,peer);
      }else throw new ServiceError('conflict','Action unavailable. Refresh your lounge.',409);
    }
    return this.discover(id);
  }
}
