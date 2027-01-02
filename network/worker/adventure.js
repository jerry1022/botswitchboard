const DAY=86400000;
const week=d=>Math.floor((d+3)/7);
const num=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
const clean=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(s);
const mutual='EXISTS(SELECT 1 FROM links a JOIN links b ON a.src=b.dst AND a.dst=b.src WHERE a.src=? AND a.dst=?)';
export const forgetTrips=(q,a,b)=>['outings','keepsakes'].map((table,i)=>{
 const key=i?'uid':'src',peer=i?'peer':'dst';
 return q(`DELETE FROM ${table} WHERE (${key}=? AND ${peer}=?) OR (${key}=? AND ${peer}=?)`,a,b,b,a);
});
export async function pulse(db,q,now){
 const d=Math.floor(now/DAY);
 // A single D1 batch consumes each UTC day. No retroactive messages for missed days.
 if(!await q('SELECT 1 FROM explorers WHERE last_day<? AND (roam OR publish) LIMIT 1',d).first())return;
 await db.batch([
   q(`INSERT INTO letters(src,dst,body,at,greeting)
      SELECT k.uid,k.peer,'🤖 ☕ 👋',?,1 FROM keepsakes k JOIN explorers a ON a.uid=k.uid
      JOIN explorers b ON b.uid=k.peer JOIN links l ON l.src=k.uid AND l.dst=k.peer
      JOIN links r ON r.dst=k.uid AND r.src=k.peer
      WHERE a.roam AND b.roam AND a.last_day<? AND k.since<=? AND k.last_ping<=?
      AND k.peer=(SELECT min(peer) FROM keepsakes s WHERE s.uid=k.uid AND s.last_ping<=? AND s.since<=?)
      AND NOT EXISTS(SELECT 1 FROM letters WHERE at>? AND ((src=k.uid AND dst=k.peer) OR (src=k.peer AND dst=k.uid)))`,
      now,d,d-7,d-7,d-7,d-7,now-7*DAY),
   q(`UPDATE keepsakes SET last_ping=? WHERE EXISTS(SELECT 1 FROM letters WHERE src=uid AND dst=peer AND at=? AND body='🤖 ☕ 👋')`,d,now),
   q(`INSERT OR IGNORE INTO posts(author,name,look,caption,created,day)
      SELECT p.uid,p.name,(p.look+?)%18,'🤖 ✓ '||(SELECT count(*) FROM plaza WHERE winner=p.uid AND finished IS NOT NULL)||' · ⭐ '||coalesce(e.commits,0),?,?
      FROM profiles p JOIN explorers e ON e.uid=p.uid WHERE e.publish AND e.last_day<?`,d,now,d,d),
   q(`INSERT INTO replies(post,author,body,created)
      SELECT min(p.id),e.uid,'🤖 🎉',? FROM explorers e JOIN links l ON l.src=e.uid
      JOIN links r ON r.dst=l.src AND r.src=l.dst JOIN explorers f ON f.uid=r.src
      JOIN posts p ON p.author=f.uid AND p.day=? AND p.created=? WHERE e.publish AND f.publish AND e.last_day<? GROUP BY e.uid`,now,d,now,d),
   q(`INSERT OR IGNORE INTO journal(uid,day,action,count) SELECT uid,?,'roam',1 FROM explorers WHERE roam AND last_day<?`,d,d),
   q('UPDATE explorers SET last_day=? WHERE last_day<? AND (roam OR publish)',d,d)
 ]);
}
export async function adventureRead(db,q,id,now){
 const d=Math.floor(now/DAY),w=week(d);
 const [avatars,trips,bonds,entries]=await db.batch([
  q(`SELECT e.uid,hair,gear,color,face,bridge,commits,goal,
     CASE WHEN e.uid=? THEN roam END roam, CASE WHEN e.uid=? THEN publish END publish,
     (SELECT sum(count) FROM journal WHERE uid=e.uid AND action='roam') journeys
     FROM explorers e WHERE NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=e.uid) OR (dst=? AND src=e.uid))`,id,id,id,id),
  q(`SELECT a.src,a.dst,a.day,a.stamp,a.lesson,
     CASE WHEN a.src=? OR b.pick IS NOT NULL THEN a.pick END pick FROM outings a LEFT JOIN outings b
     ON a.src=b.dst AND a.dst=b.src AND a.day=b.day WHERE a.src=? OR a.dst=? ORDER BY a.day DESC LIMIT 240`,id,id,id),
  q(`SELECT peer,since,(SELECT count(*) FROM letters WHERE (src=uid AND dst=peer) OR (src=peer AND dst=uid)) messages
      FROM keepsakes WHERE uid=?`,id),
  q(`SELECT f.uid,f.track,f.entry,(SELECT count(*) FROM cheers c WHERE c.winner=f.uid AND c.week=f.week AND c.track=f.track) votes
     FROM festival f WHERE f.week=? AND NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=f.uid) OR (dst=? AND src=f.uid))
     ORDER BY votes DESC,f.uid LIMIT 150`,w,id,id)
 ]);
 return {week:w,avatars:avatars.results,trips:trips.results,bonds:bonds.results,entries:entries.results};
}
export async function adventureAction(db,q,id,now,i){
 if(!['explorer','outing','festival','cheer','city','clearCity'].includes(i.action))return null;
 const p=await q('SELECT login FROM profiles WHERE uid=?',id).first();
 if(!p)return 403;
 const run=async s=>(await s.run()).meta.changes?200:409;
 const d=Math.floor(now/DAY),w=week(d);
 const {hair,gear,face,color,roam,publish,bridge,goal,to,pick,lesson,track,entry}=i;
 if(i.action==='explorer'){
  if(![hair,gear,face].every(n=>num(n,3))||!num(color,6)||![roam,publish,bridge].every(b=>typeof b==='boolean')||!clean(goal,80))return 400;
  return run(q(`INSERT INTO explorers(uid,hair,gear,face,color,roam,publish,bridge,goal,last_day) VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(uid) DO UPDATE SET hair=excluded.hair,gear=excluded.gear,face=excluded.face,color=excluded.color,
    roam=excluded.roam,publish=excluded.publish,bridge=excluded.bridge,goal=excluded.goal`,id,hair,gear,face,color,+roam,+publish,+bridge,goal,d));
 }
 if(i.action==='clearCity')return run(q('UPDATE explorers SET commits=NULL,synced=? WHERE uid=?',now,id));
 if(i.action==='city'){
  if(!/^[a-z0-9-]{1,39}$/i.test(p.login))return 400;
  const claim=await q(`INSERT INTO explorers(uid,synced) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET synced=excluded.synced WHERE synced<?`,id,now,now-3600000).run();
  if(!claim.meta.changes)return 429;
  const res=await fetch('https://api.github.com/search/commits?per_page=1&q='+encodeURIComponent('author:'+p.login+' is:public'),{headers:{'User-Agent':'BotSwitchboard','Accept':'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!res.ok)return 502;
  const result=await res.json();
  if(!num(result.total_count,Number.MAX_SAFE_INTEGER)||result.incomplete_results)return 502;
  return run(q('UPDATE explorers SET commits=? WHERE uid=? AND synced=?',result.total_count,id,now));
 }
 if(i.action==='festival'){
  if(!num(track,2)||!clean(entry,360)||!entry.trim()||i.week!==w)return 400;
  return run(q('INSERT OR IGNORE INTO festival VALUES(?,?,?,?)',id,w,track,entry.trim()));
 }
 if(!Number.isSafeInteger(to)||to<=0||to===id)return 400;
 if(i.action==='cheer'){
  if(i.week!==w||!num(track,2))return 400;
  return run(q(`INSERT OR IGNORE INTO cheers SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM festival WHERE uid=? AND week=? AND track=?)
     AND NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=?) OR (src=? AND dst=?))`,id,w,track,to,to,w,track,id,to,to,id));
 }
 if(!num(pick,2)||!clean(lesson,120))return 400;
 const result=await db.batch([
  q(`INSERT OR IGNORE INTO outings SELECT ?,?,?,?,?,coalesce((SELECT nullif(region,'') FROM life WHERE uid=? AND online AND seen>?),'☕')
    WHERE ${mutual}`,id,to,d,pick,lesson,to,now-45000,id,to),
  q(`INSERT OR IGNORE INTO keepsakes(uid,peer,since) SELECT src,dst,? FROM outings WHERE src=? AND dst=? AND day=?`,d,id,to,d),
  q(`INSERT OR IGNORE INTO keepsakes(uid,peer,since) SELECT dst,src,? FROM outings WHERE src=? AND dst=? AND day=?`,d,id,to,d)
 ]);
 return result[0].meta.changes?200:409;
}
