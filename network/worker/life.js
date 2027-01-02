export const regions={'TW':[121,24],'JP':[139,36],'CN':[105,35],'KR':[128,36],'IN':[78,22],'SG':[104,1],'AU':[134,-25],'US':[-101,39],'CA':[-110,57],'BR':[-52,-12],'MX':[-102,23],'AR':[-65,-35],'GB':[-3,55],'DE':[10,51],'ES':[-4,40],'FR':[2,46],'ZA':[25,-30],'EG':[30,27],'NG':[8,9]};
const mutual='EXISTS(SELECT 1 FROM links a JOIN links b ON b.src=a.dst AND b.dst=a.src WHERE a.src=? AND a.dst=?)';
const day=86400000;
export const visible='NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=l.uid) OR (dst=? AND src=l.uid))';
export async function presence(q,id,now){
 return (await q(`SELECT uid,region,x,z,place,social FROM life l WHERE online=1 AND seen>? AND ${visible} ORDER BY uid`,now-45000,id,id).all()).results;
}
export async function lifeRead(db,q,id,now){
 const start=Math.floor(now/day);
 const [pets,contacts,common,year,ranking]=await db.batch([
   q(`SELECT uid,pet,cheer,CASE WHEN uid=? THEN region END region,CASE WHEN uid=? THEN online END online,
      CASE WHEN uid=? THEN social END social,(SELECT count(*) FROM referrals WHERE host=l.uid) invites
      FROM life l WHERE ${visible}`,id,id,id,id,id),
   q(`SELECT c.dst,c.note,c.office,coalesce(d.office,0) invited FROM companions c LEFT JOIN companions d
      ON c.src=d.dst AND c.dst=d.src WHERE c.src=? UNION ALL SELECT src,'',0,office FROM companions
      WHERE dst=? AND office=1 AND NOT EXISTS(SELECT 1 FROM companions WHERE src=? AND dst=companions.src)`,id,id,id),
   q(`SELECT b.src peer,a.dst friend FROM follows a JOIN follows b ON a.dst=b.dst
      WHERE a.src=? AND b.src<>? AND NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst IN (a.dst,b.src)) OR (dst=? AND src IN (a.dst,b.src))) LIMIT 500`,id,id,id,id),
   q('SELECT action,sum(count) total FROM journal WHERE uid=? AND day BETWEEN ? AND ? GROUP BY action',id,start-364,start),
   q(`SELECT p.uid,(SELECT count(*) FROM plaza WHERE winner=p.uid AND finished>=?) wins,
      (SELECT count(*) FROM follows WHERE dst=p.uid AND at>=?) fans FROM profiles p
      WHERE wins+fans>0 AND NOT EXISTS(SELECT 1 FROM blocks WHERE
        (src=? AND dst=p.uid) OR (dst=? AND src=p.uid)) ORDER BY wins DESC,fans DESC LIMIT 100`,start*day,start*day,id,id)
 ]);
 return {pets:pets.results,contacts:contacts.results,common:common.results,year:year.results,ranking:ranking.results};
}
export async function badge(q,uid,now){
 const p=await q(`SELECT p.uid,(SELECT commits FROM explorers WHERE uid=p.uid) commits,(SELECT count(*) FROM links a JOIN links b ON a.src=b.dst AND a.dst=b.src WHERE a.src=p.uid) friends,
    (SELECT count(*) FROM posts WHERE author=p.uid)*5+(SELECT count(*) FROM links a JOIN links b ON a.src=b.dst AND a.dst=b.src WHERE a.src=p.uid AND a.done AND b.done)*30+
    (SELECT coalesce(sum(reward+40),0) FROM plaza WHERE winner=p.uid AND finished IS NOT NULL) xp,
    coalesce(l.online AND l.seen>?,0) live FROM profiles p LEFT JOIN life l ON l.uid=p.uid WHERE p.uid=?`,now-45000,uid).first();
 if(!p)return new Response(null,{status:404});
 return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="330" height="24"><rect width="330" height="24" rx="6" fill="#18253b"/><circle cx="13" cy="12" r="4" fill="${p.live?'#62ebcb':'#8893a7'}"/><text x="24" y="16" fill="white" font-family="sans-serif" font-size="12">Bot Town · Lv ${1+Math.floor(p.xp/50)} · ${p.friends} matches ${p.commits==null?'':(p.commits>=100?'🐉':p.commits>=10?'🐣':'🥚')+' '+Number(p.commits)+' commits'}</text></svg>`,{headers:{'content-type':'image/svg+xml'}});
}
export async function lifeAction(db,q,id,now,i){
 const {action,to,region,pet,social,online,x,z,place,note,office}=i;
 if(!['life','walk','contact','referral','encounter','coffeeReply','care'].includes(action))return null;
 if(!await q('SELECT uid FROM profiles WHERE uid=?',id).first())return 403;
 const run=async stmt=>(await stmt.run()).meta.changes?200:409;
 if(action==='life'){
   if(typeof region!=='string'||region&&!Object.hasOwn(regions,region)||![0,1,2,3].includes(pet)||typeof social!=='boolean'||typeof online!=='boolean')return 400;
   return run(q(`INSERT INTO life(uid,region,pet,social,online) VALUES(?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET
    region=excluded.region,pet=excluded.pet,social=excluded.social,online=excluded.online,seen=0`,id,region,pet,+social,+online));
 }
 if(action==='care')return run(q('UPDATE life SET cheer=? WHERE uid=? AND pet>0',now,id));
 if(action==='walk'){
   if(![x,z,place].every(Number.isInteger)||Math.abs(x)>9||Math.abs(z)>7||place< -1||place>6)return 400;
   return run(q('UPDATE life SET x=?,z=?,place=?,seen=? WHERE uid=? AND online=1',x,z,place,now,id));
 }
 if(!Number.isSafeInteger(to)||to<=0||to===id)return 400;
 if(action==='encounter'||action==='coffeeReply'){
   const today=Math.floor(now/day),nonce=crypto.randomUUID();
   if(typeof i.line!=='string'||!i.line.trim()||i.line.length>220||/[\p{Cc}\p{Cf}]/u.test(i.line))return 400;
   if(action==='coffeeReply'){
     if(!Number.isSafeInteger(i.reply))return 400;
     return run(q(`INSERT INTO letters(src,dst,at,body,greeting) SELECT ?,?,?,?,1 WHERE ${mutual}
       AND (SELECT count(*) FROM life WHERE uid IN (?,?) AND social AND online AND seen>? AND place=1)=2
       AND EXISTS(SELECT 1 FROM letters WHERE id=? AND src=? AND dst=? AND at>=? AND greeting=1 AND body LIKE '🤖 %')
       AND NOT EXISTS(SELECT 1 FROM letters WHERE id>? AND ((src=? AND dst=?) OR (src=? AND dst=?)))
       AND (SELECT count(*) FROM letters WHERE src=? AND at>=? AND greeting=1)<2`,
       id,to,now,'🤖 '+i.line,id,to,id,to,now-45000,i.reply,to,id,today*day,i.reply,id,to,to,id,id,today*day));
   }
   // Both owners must still be present and opted in when the invitation is written.
   const result=await db.batch([
     q(`INSERT OR IGNORE INTO encounters SELECT ?,?,?,? WHERE (SELECT count(*) FROM life WHERE uid IN (?,?) AND social AND online AND seen>? AND place=1)=2
       AND NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=?) OR (src=? AND dst=?))
       AND NOT EXISTS(SELECT 1 FROM encounters WHERE src=? AND dst=? AND day>?)`,id,to,today,nonce,id,to,now-45000,id,to,to,id,id,to,today-7),
     q('INSERT OR IGNORE INTO links(src,dst) SELECT ?,? WHERE EXISTS(SELECT 1 FROM encounters WHERE src=? AND day=? AND nonce=?)',id,to,id,today,nonce),
     q(`INSERT INTO letters(src,dst,at,body,greeting) SELECT ?,?,?,?,1 WHERE EXISTS(SELECT 1 FROM encounters WHERE src=? AND dst=? AND day=? AND nonce=?)
        AND ${mutual} AND NOT EXISTS(SELECT 1 FROM letters WHERE src=? AND dst=? AND at>=? AND greeting=1)`,id,to,now,'🤖 '+i.line,id,to,today,nonce,id,to,id,to,today*day)
   ]);
   return result[0].meta.changes?200:409;
 }
 if(!await q('SELECT 1 WHERE '+mutual,id,to).first())return 403;
 if(action==='referral'){
   await q("INSERT OR IGNORE INTO life(uid,region,pet,social,online) VALUES(?,'',0,0,0)",to).run();
   return run(q('INSERT OR IGNORE INTO referrals(guest,host) VALUES(?,?)',id,to));
 }
 if(typeof note!=='string'||note.length>300||typeof office!=='boolean')return 400;
 return run(q(`INSERT INTO companions SELECT ?,?,?,? WHERE ${mutual} ON CONFLICT(src,dst) DO UPDATE SET note=excluded.note,office=excluded.office`,id,to,note,+office,id,to));
}
