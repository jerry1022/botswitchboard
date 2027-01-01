import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

export const rescueSchema=z.object({
  action:z.enum(['assist','transfer','hold','resume']),
  revision:z.number().int().positive(),
  target:z.string().optional(),
}).strict();

export class Rescue {
  constructor(private db:DatabaseSync){
    db.exec(`
      CREATE TABLE IF NOT EXISTS rescue_holds(task TEXT PRIMARY KEY REFERENCES board_tasks(id) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS rescue_events(id INTEGER PRIMARY KEY,task TEXT REFERENCES board_tasks(id) ON DELETE CASCADE,
        stalled TEXT,action TEXT,at TEXT,recovered TEXT);
      CREATE INDEX IF NOT EXISTS rescue_task ON rescue_events(task,recovered);
      CREATE TRIGGER IF NOT EXISTS clear_hold AFTER UPDATE ON board_tasks
        WHEN new.claimed_by IS NOT old.claimed_by OR new.status NOT IN ('claimed','in_progress')
        BEGIN DELETE FROM rescue_holds WHERE task=new.id; END;
    `);
  }

  revision(id:string){return this.db.prepare('SELECT max(seq) seq FROM task_history WHERE task_id=?').get(id)?.seq;}

  held(id:string){return !!this.db.prepare('SELECT 1 FROM rescue_holds WHERE task=?').get(id);}

  stale(now:string){
    return this.db.prepare(`SELECT t.id,t.title,t.channel,t.updated_at AS updated,t.claimed_by AS owner,
      (SELECT max(seq) FROM task_history WHERE task_id=t.id) AS revision,
      h.task IS NOT NULL AS held,
      (SELECT sum(micros)/1e6 FROM usage_events WHERE task=t.id) AS usd,
      (SELECT count(*) FROM usage_events WHERE task=t.id AND (micros IS NULL OR estimated=1)) AS uncertain,
      coalesce(json_extract(r.snapshot,'$.progress'),t.result_summary) AS progress,json_extract(r.snapshot,'$.next') AS next,
      round((unixepoch(?) - unixepoch(t.updated_at))/60) AS minutes
      FROM board_tasks t LEFT JOIN rescue_holds h ON h.task=t.id LEFT JOIN task_resume r ON r.task=t.id
      WHERE t.status IN ('claimed','in_progress') AND t.claimed_by IS NOT NULL AND
      (h.task IS NOT NULL OR t.id IN (
        SELECT s.id FROM board_tasks s WHERE s.status IN ('claimed','in_progress') AND s.claimed_by IS NOT NULL
        AND unixepoch(s.updated_at)<=unixepoch(?)-1800 AND NOT EXISTS(SELECT 1 FROM rescue_holds WHERE task=s.id)
        ORDER BY s.updated_at,s.id LIMIT 30))
      ORDER BY held DESC,t.updated_at,t.id`).all(now,now) as unknown as Array<{
        id:string;title:string;owner:string;channel:string;revision:number;updated:string;held:number;minutes:number;
        usd:number|null;uncertain:number;progress:string|null;next:string|null
      }>;
  }

  record(id:string,action:string,updated:string,now:string){
    if(action==='hold')this.db.prepare('INSERT INTO rescue_holds VALUES(?)').run(id);
    if(action==='resume')this.db.prepare('DELETE FROM rescue_holds WHERE task=?').run(id);
    if(action==='transfer'||action==='assist'){
      this.db.prepare(`INSERT INTO rescue_events(task,stalled,action,at)
        SELECT ?,datetime(?,'+30 minutes'),?,? WHERE NOT EXISTS(
          SELECT 1 FROM rescue_events WHERE task=? AND recovered IS NULL)`).run(id,updated,action,now,id);
    }
  }
  progress(id:string,now:string){
    this.db.prepare('UPDATE rescue_events SET recovered=? WHERE task=? AND recovered IS NULL').run(now,id);
  }
  stats(){
    return this.db.prepare(`SELECT count(*) AS recovered,round(avg((unixepoch(recovered)-unixepoch(stalled))/60),1) AS minutes
      FROM rescue_events WHERE recovered IS NOT NULL`).get();
  }
}
