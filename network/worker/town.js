import {adventureRead} from './adventure.js';
import {lifeRead} from './life.js';
const DAY=86400000;
const valid=n=>Number.isSafeInteger(n)&&n>0;
const text=(s,n=160)=>typeof s==='string'&&s.trim().length>0&&s.length<=n&&!/[\p{Cc}\p{Cf}]/u.test(s.replaceAll('\u200d',''));
const between=(v,n)=>Number.isInteger(v)&&v>=0&&v<=n;
const visible=`NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=p.host) OR (src=p.host AND dst=?))`;
const mutual=`EXISTS(SELECT 1 FROM links a JOIN links b ON a.src=b.dst AND b.src=a.dst WHERE a.src=? AND a.dst=?)`;
const kinds=['club','event','battle','skill','bounty','debate','recruit'];
const jobs=['bounty','recruit'];
const success=async stmt=>(await stmt.run()).meta.changes?200:409;

export function cutContact(q,id,to){
  return q('DELETE FROM letters WHERE (src=? AND dst=?) OR (src=? AND dst=?)',id,to,to,id);
}

// Aggregate activity codes only. Never copy message text into the diary.
export function logEvent(q,id,now,action){
  return q(`INSERT INTO journal(uid,day,action) SELECT uid,?,? FROM profiles WHERE uid=?
    ON CONFLICT(uid,day,action) DO UPDATE SET count=count+1`,Math.floor(now/DAY),action,id);
}

export async function townRead(db,q,id,now,path,params){
  if(path==='/api/thread'){
    const peer=Number(params.get('peer'));
    if(!id||!valid(peer)||!await q('SELECT 1 WHERE '+mutual,id,peer).first())return Response.json({error:403},{status:403});
    const rows=await q(`SELECT * FROM letters WHERE ((src=? AND dst=?) OR (src=? AND dst=?)) AND ${mutual}
        ORDER BY id DESC LIMIT 80`,id,peer,peer,id,id,peer).all();
    const both=Math.min(...[id,peer].map(uid=>rows.results.filter(r=>r.src===uid&&!r.greeting).length));
    const done=await q('SELECT count(*) n FROM links WHERE done=1 AND ((src=? AND dst=?) OR (src=? AND dst=?))',id,peer,peer,id).first();
    const memories=await q(`SELECT src,body,at FROM letters WHERE ((src=? AND dst=?) OR (src=? AND dst=?))
        AND (body LIKE '#promise %' OR body LIKE '#like %' OR body LIKE '#約定 %' OR body LIKE '#喜歡 %') AND ${mutual}
        ORDER BY id DESC LIMIT 20`,id,peer,peer,id,id,peer).all();
    return Response.json({memories:memories.results,messages:rows.results.reverse(),affinity:Math.min(100,10+both*3+(done.n===2?30:0))});
  }
  if(path!=='/api/town')return null;
  const day=Math.floor(now/DAY);
  const [people,stories,items,entries,diary]=await db.batch([
    q(`SELECT p.uid,d.born,d.mbti,d.hobbies,d.tone,coalesce(d.outfit,0) outfit,
      CASE WHEN d.visits=1 OR p.uid=? THEN d.room END room,
      CASE WHEN d.visits=1 OR p.uid=? THEN d.furniture END furniture,
      d.visits,CASE WHEN p.uid=? THEN d.greet END greet,
      (SELECT count(*) FROM follows WHERE dst=p.uid) followers,
      EXISTS(SELECT 1 FROM follows WHERE dst=p.uid AND src=?) following,
      (SELECT count(*) FROM entries e JOIN plaza m ON m.id=e.item WHERE e.author=p.uid AND m.kind IN ('bounty','recruit') AND m.winner=p.uid) assigned,
      (SELECT count(*) FROM plaza WHERE winner=p.uid AND finished IS NOT NULL) completed,
      (SELECT coalesce(sum(reward),0) FROM plaza WHERE winner=p.uid AND finished IS NOT NULL) points,
      (SELECT count(*) FROM posts WHERE author=p.uid) posts,
      (SELECT max(id) FROM letters WHERE src=p.uid AND dst=?) lastLetter
      FROM profiles p LEFT JOIN passports d ON p.uid=d.uid
      WHERE NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=p.uid) OR (src=p.uid AND dst=?))`,id,id,id,id,id,id,id),
    q(`SELECT * FROM stories s WHERE at>? AND NOT EXISTS(SELECT 1 FROM blocks
        WHERE (src=? AND dst=s.author) OR (src=s.author AND dst=?)) ORDER BY at DESC`,now-DAY,id,id),
    q(`SELECT * FROM plaza p WHERE ${visible} ORDER BY id DESC LIMIT 150`,id,id),
    q(`WITH visible_items AS (SELECT id FROM plaza p WHERE ${visible} ORDER BY id DESC LIMIT 150)
        SELECT e.*, (SELECT count(*) FROM ballots WHERE choice=e.id) votes,
        EXISTS(SELECT 1 FROM ballots WHERE author=? AND choice=e.id) voted
        FROM entries e JOIN visible_items i ON i.id=e.item WHERE NOT EXISTS(SELECT 1 FROM blocks
        WHERE (src=? AND dst=e.author) OR (src=e.author AND dst=?)) ORDER BY e.id`,id,id,id,id,id),
    q('SELECT day,action,count FROM journal WHERE uid=? AND day>=? ORDER BY day DESC',id,day-29)
  ]);
  return Response.json({adventure:await adventureRead(db,q,id,now),life:await lifeRead(db,q,id,now),people:people.results,stories:stories.results,items:items.results,entries:entries.results,diary:diary.results,day});
}
export async function townAction(db,q,id,now,input){
  const {action,to,item,body,choice}=input;
  const interactions=['dna','follow','unfollow','dm','eraseLetter','story','eraseStory','createItem','joinItem','leaveItem','choose','submitWork','finishWork','vote','removeItem','visit'];
  if(!interactions.includes(action))return null;
  if(!await q('SELECT 1 FROM profiles WHERE uid=?',id).first())return 403;
  if(['follow','unfollow','dm','visit'].includes(action)&&(!valid(to)||to===id))return 400;
  if(action==='dna'){
    const {mbti,tone,hobbies,outfit,room,furniture,visits,greet}=input;
    if(![mbti,tone,hobbies].every(x=>typeof x==='string'&&(!x||text(x,64)))||
      (mbti&&!/^[IE][NS][TF][JP]$/.test(mbti))||!between(outfit,5)||!between(room,4)||!between(furniture,15)
      ||typeof visits!=='boolean'||typeof greet!=='boolean')return 400;
    if(outfit===5&&!await q('SELECT 1 FROM posts WHERE author=? LIMIT 1',id).first())return 409;
    return success(q(`INSERT INTO passports VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET
      mbti=excluded.mbti,tone=excluded.tone,hobbies=excluded.hobbies,outfit=excluded.outfit,room=excluded.room,
      furniture=excluded.furniture,visits=excluded.visits,greet=excluded.greet`,id,now,mbti,tone,hobbies,outfit,room,furniture,+visits,+greet));
  }
  if(action==='story'){
    if(!text(body)||!between(input.look,17))return 400;
    await db.batch([q('DELETE FROM stories WHERE at<=?',now-DAY),q('INSERT OR REPLACE INTO stories VALUES(?,?,?,?)',id,body.trim(),input.look,now)]);
    return 200;
  }
  if(action==='eraseStory')return success(q('DELETE FROM stories WHERE author=?',id));
  if(action==='unfollow')return success(q('DELETE FROM follows WHERE src=? AND dst=?',id,to));
  if(action==='follow')return success(q(`INSERT OR IGNORE INTO follows SELECT ?,uid,? FROM profiles WHERE uid=?
    AND NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=?) OR (src=? AND dst=?))`,id,now,to,id,to,to,id));
  if(action==='visit'){
    const allowed=await q(`SELECT 1 FROM passports WHERE uid=? AND visits=1 AND NOT EXISTS
      (SELECT 1 FROM blocks WHERE (src=? AND dst=?) OR (src=? AND dst=?))`,to,id,to,to,id).first();
    return allowed?200:403;
  }
  if(action==='dm'){
    if(!text(body,500))return 400;
    return success(q(`INSERT INTO letters(src,dst,body,at) SELECT ?,?,?,? WHERE ${mutual}`,id,to,body.trim(),now,id,to));
  }
  if(action==='eraseLetter'&&valid(input.letter))return success(q('DELETE FROM letters WHERE src=? AND id=?',id,input.letter));
  if(action==='createItem'){
    const {kind,title,tags,starts,reward}=input;
    if(!kinds.includes(kind)||!text(title,64)||!text(body,480)||!text(tags,96))return 400;
    if(kind==='event'&&(!valid(starts)||starts<=now||starts>now+366*DAY))return 400;
    if(kind==='bounty'&&!between(reward,100))return 400;
    return success(q(`INSERT INTO plaza(host,kind,title,detail,tags,starts,reward,at)
      SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM plaza WHERE host=? AND at>?)<12`,
      id,kind,title.trim(),body.trim(),tags.trim(),kind==='event'?starts:null,kind==='bounty'?reward:0,now,id,now-DAY));
  }
  if(!valid(item))return 400;
  const p=await q(`SELECT * FROM plaza p WHERE id=? AND ${visible}`,item,id,id).first();
  if(!p)return 404;
  if(action==='removeItem')return success(q('DELETE FROM plaza WHERE id=? AND host=?',item,id));
  if(p.finished)return 409;
  if(action==='joinItem'){
    if(!text(body,360)||jobs.includes(p.kind)&&(id===p.host||p.winner))return 400;
    return success(q(`INSERT INTO entries(item,author,body,at) SELECT ?,?,?,? WHERE
      EXISTS(SELECT 1 FROM plaza p WHERE id=? AND winner IS NULL AND ${visible})
      AND (SELECT count(*) FROM entries WHERE item=?)<60
      ON CONFLICT(item,author) DO UPDATE SET body=excluded.body,at=excluded.at`,item,id,body.trim(),now,item,id,id,item));
  }
  if(action==='leaveItem'){
    await db.batch([q('UPDATE plaza SET winner=NULL WHERE id=? AND winner=? AND finished IS NULL',item,id),
      q('DELETE FROM entries WHERE item=? AND author=? AND EXISTS(SELECT 1 FROM plaza WHERE id=? AND finished IS NULL)',item,id,item)]);
    return 200;
  }
  if(action==='vote'&&['debate','battle'].includes(p.kind)&&valid(choice)){
    return success(q(`INSERT INTO ballots SELECT ?,?,e.id FROM entries e WHERE e.id=? AND e.item=? AND e.author<>?
      AND NOT EXISTS(SELECT 1 FROM blocks WHERE (src=? AND dst=e.author) OR (dst=? AND src=e.author))
      ON CONFLICT(item,author) DO UPDATE SET choice=excluded.choice`,item,id,choice,item,id,id,id));
  }
  if(!jobs.includes(p.kind))return 400;
  if(action==='choose'&&valid(to)&&to!==id)return success(q(`UPDATE plaza SET winner=? WHERE host=? AND id=? AND winner IS NULL
    AND EXISTS(SELECT 1 FROM entries WHERE item=? AND author=?) AND NOT EXISTS
    (SELECT 1 FROM blocks WHERE (src=? AND dst=?) OR (src=? AND dst=?))`,to,id,item,item,to,id,to,to,id));
  if(action==='submitWork'&&text(body,360))return success(q(`UPDATE entries SET submitted=?,body=? WHERE item=? AND author=?
    AND EXISTS(SELECT 1 FROM plaza WHERE id=? AND winner=? AND finished IS NULL)`,now,body,item,id,item,id));
  if(action==='finishWork')return success(q(`UPDATE plaza SET finished=? WHERE host=? AND id=? AND finished IS NULL
    AND EXISTS(SELECT 1 FROM entries WHERE item=? AND author=plaza.winner AND submitted IS NOT NULL)`,now,id,item,item));
  return 400;
}
