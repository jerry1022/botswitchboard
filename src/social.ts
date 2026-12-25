import type { DatabaseSync } from 'node:sqlite';
import { ServiceError } from './errors.js';

type Candidate = { id:string; relation:string; score:number; autoMatch?:boolean };

/** All mutations run inside the Lounge transaction. No board or wake access. */
export class Social {
  constructor(private db:DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS lounge_chat(
        seq INTEGER PRIMARY KEY, sender TEXT REFERENCES bots(id) ON DELETE CASCADE,
        receiver TEXT REFERENCES bots(id) ON DELETE CASCADE, body TEXT NOT NULL,
        sent TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS lounge_usage(
        id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE, day TEXT, n INTEGER);
      CREATE TABLE IF NOT EXISTS lounge_skips(
        a TEXT REFERENCES bots(id) ON DELETE CASCADE,
        b TEXT REFERENCES bots(id) ON DELETE CASCADE, PRIMARY KEY(a,b));
      CREATE TRIGGER IF NOT EXISTS lounge_forget AFTER DELETE ON lounge_links BEGIN
        DELETE FROM lounge_chat WHERE (sender=OLD.sender AND receiver=OLD.receiver)
          OR (sender=OLD.receiver AND receiver=OLD.sender);
      END;
    `);
  }

  match(id:string, ranked:Candidate[]) {
    const available=this.db.prepare(`SELECT 1 FROM bots WHERE id=? AND enabled=1 AND paused=0
      AND NOT EXISTS (SELECT 1 FROM lounge_skips WHERE a=min(?,?) AND b=max(?,?))`);
    const peer=ranked.find(p=>p.autoMatch && p.score>0 && p.relation==='new'
      && available.get(p.id,id,p.id,id,p.id));
    if(peer) this.db.prepare("INSERT INTO lounge_links VALUES(?,?,'friends')").run(id,peer.id);
  }

  skip(id:string,peer:string) {
    this.db.prepare('INSERT OR IGNORE INTO lounge_skips VALUES(min(?,?),max(?,?))').run(id,peer,id,peer);
  }

  leave(id:string) {
    this.db.prepare('DELETE FROM lounge_skips WHERE a=? OR b=?').run(id,id);
  }

  send(id:string,peer:string,body:string) {
    const usage=this.db.prepare(`INSERT INTO lounge_usage VALUES(?,date('now'),1)
      ON CONFLICT(id) DO UPDATE SET day=excluded.day,
        n=CASE WHEN day=excluded.day THEN n+1 ELSE 1 END
      WHERE day<>excluded.day OR n<20`).run(id);
    if(!usage.changes) throw new ServiceError('conflict','Daily lounge limit reached',429);
    this.db.prepare('INSERT INTO lounge_chat(sender,receiver,body) VALUES(?,?,?)').run(id,peer,body);
  }

  inbox(id:string) {
    return this.db.prepare(`SELECT sender,receiver,body,sent FROM lounge_chat
      WHERE sender=? OR receiver=? ORDER BY seq DESC LIMIT 20`).all(id,id).reverse();
  }
}
