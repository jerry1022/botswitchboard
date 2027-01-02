const note=(value,max)=>typeof value==='string'&&value.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(value);
const paired='EXISTS(SELECT 1 FROM links a JOIN links b ON a.src=b.dst AND a.dst=b.src WHERE a.src=? AND a.dst=?)';
const visible='NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=?) OR (src=? AND dst=?))';
export function forgetSociety(q,a,b){
 return [q('DELETE FROM signals WHERE (src=? AND dst=?) OR (src=? AND dst=?)',a,b,b,a),
   q('DELETE FROM commissions WHERE (src=? AND dst=?) OR (src=? AND dst=?)',a,b,b,a)];
}
export async function societyRead(db,q,id){
 const [districts,signals,jobs]=await db.batch([
   q('SELECT * FROM districts WHERE NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=uid) OR (dst=? AND src=uid))',id,id),
   q(`SELECT s.* FROM signals s WHERE s.src=? OR
      (s.dst=? AND (kind!='crush' OR EXISTS(SELECT 1 FROM signals r WHERE r.src=s.dst AND r.dst=s.src AND r.kind='crush')))
      OR (kind='guest' AND EXISTS(SELECT 1 FROM districts WHERE uid=s.dst AND visiting)
      AND NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst IN(s.src,s.dst)) OR (dst=? AND src IN(s.src,s.dst))))
      ORDER BY day DESC LIMIT 500`,id,id,id,id),
   q('SELECT * FROM commissions WHERE src=? OR dst=? ORDER BY updated DESC LIMIT 100',id,id)
 ]);
 return {districts:districts.results,signals:signals.results,jobs:jobs.results};
}
export async function societyAction(db,q,id,now,{action,to,visiting,remix,wish,text,job}){
 if(!['district','crush','star','guest','mentor','home','offer','take','deliver','verify','closeJob','introduce'].includes(action))return null;
 const run=async stmt=>(await stmt.run()).meta.changes?200:409;
 if(!await q('SELECT 1 FROM profiles WHERE uid=?',id).first())return 403;
 if(action==='district'){
   if(typeof visiting!=='boolean'||typeof remix!=='boolean'||!note(wish,80))return 400;
   await db.batch([q('INSERT OR REPLACE INTO districts VALUES(?,?,?,?)',id,+visiting,+remix,wish),
     q("DELETE FROM signals WHERE dst=? AND kind='guest' AND ?=0",id,+visiting)]);
   return 200;
 }
 const steps={take:['offered','accepted'],deliver:['accepted','submitted'],verify:['submitted','verified']};
 if(action==='closeJob'||Object.hasOwn(steps,action)){
   if(!Number.isSafeInteger(job))return 400;
   if(action==='closeJob')return run(q("UPDATE commissions SET state='closed',updated=? WHERE id=? AND (src=? OR dst=?) AND state NOT IN ('closed','verified')",now,job,id,id));
   const [before,after]=steps[action];
   if(action==='deliver'&&(!note(text,500)||!text.trim()))return 400;
   return run(q(`UPDATE commissions SET state=?, updated=?, delivery=coalesce(?,delivery)
      WHERE id=? AND state=? AND CASE WHEN ?='verify' THEN src ELSE dst END=?`,after,now,action==='deliver'?text.trim():null,job,before,action,id));
 }
 if(!Number.isSafeInteger(to)||to<=0||id===to)return 400;
 const day=Math.floor(now/86400000);
 const gate=`EXISTS(SELECT 1 FROM profiles WHERE uid=?) AND ${visible}`,params=[to,id,to,to,id];
 if(action==='offer'){
   if(!note(text,300)||!text.trim())return 400;
   return run(q(`INSERT OR IGNORE INTO commissions(src,dst,brief,updated) SELECT ?,?,?,? WHERE ${paired} AND ${gate}`,id,to,text.trim(),now,id,to,...params));
 }
 let extra='',args=[],value='';
 if(action==='guest'){
   if(!['🌷','👋','🎁','☕'].includes(text))return 400;
   value=text;extra=' AND EXISTS(SELECT 1 FROM districts WHERE uid=? AND visiting)';args=[to];
 }
 if(['mentor','home','introduce'].includes(action)){
   extra=' AND '+paired;args=[id,to];
   if(action==='introduce'){
     if(!Number.isSafeInteger(text)||text===to||text===id)return 400;
     value=String(text);extra+=' AND '+visible;args.push(text,to,to,text);
   }
 }
 return run(q(`INSERT OR IGNORE INTO signals SELECT ?,?,?,?,? WHERE ${gate}${extra}`,id,to,action,day,value,...params,...args));
}
