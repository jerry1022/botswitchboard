const validId=n=>Number.isSafeInteger(n)&&n>0;
const validText=s=>typeof s==='string'&&s.length<=160&&!/[\p{Cc}\p{Cf}]/u.test(s.replaceAll('\u200d',''));
const visible=`NOT EXISTS(SELECT 1 FROM blocks b WHERE
    (b.src=? AND b.dst=p.author) OR (b.src=p.author AND b.dst=?))`;

// The first reader each UTC day materializes opted-in portraits. Keep the
// watermark after deletion or toggling so a removed photo cannot reappear.
export async function feed(db,q,id,now,before){
  const day=Math.floor(now/86400000);
  const due=await q('SELECT 1 FROM feed_settings WHERE enabled=1 AND last_day<? LIMIT 1',day).first();
  if(due)await db.batch([
    q(`INSERT OR IGNORE INTO posts(author,name,look,caption,created,day)
      SELECT p.uid,p.name,(p.look+?+p.uid)%18,'',?,? FROM profiles p
      JOIN feed_settings s ON s.uid=p.uid WHERE s.enabled=1 AND s.last_day<?`,day,now,day,day),
    q('UPDATE feed_settings SET last_day=? WHERE enabled=1 AND last_day<?',day,day)
  ]);
  const page=`SELECT p.* FROM posts p WHERE p.id<? AND ${visible} ORDER BY p.id DESC LIMIT 20`;
  const [posts,replies,settings]=await db.batch([
    q(`WITH page AS (${page}) SELECT p.*,u.login,
      (SELECT count(*) FROM likes l WHERE l.post=p.id AND NOT EXISTS
       (SELECT 1 FROM blocks WHERE (src=? AND dst=l.author) OR (src=l.author AND dst=?))) AS hearts,
      EXISTS(SELECT 1 FROM likes l WHERE l.post=p.id AND l.author=?) AS liked
      FROM page p JOIN profiles u ON u.uid=p.author ORDER BY p.id DESC`,before,id,id,id,id,id),
    q(`WITH page AS (${page}) SELECT r.*,u.name,u.login FROM page JOIN replies r ON r.post=page.id
      JOIN profiles u ON u.uid=r.author WHERE NOT EXISTS(SELECT 1 FROM blocks
      WHERE (src=? AND dst=r.author) OR (src=r.author AND dst=?)) ORDER BY r.id`,before,id,id,id,id),
    q('SELECT enabled FROM feed_settings WHERE uid=?',id)
  ]);
  const items=posts.results.map(p=>({...p,replies:replies.results.filter(r=>r.post===p.id)}));
  return Response.json({items,daily:!!settings.results[0]?.enabled});
}

export async function socialAction(q,id,now,input){
  const {action,post,reply,body,look,enabled}=input;
  let sql;
  switch(action){
    case 'daily':
      if(typeof enabled!=='boolean')return 400;
      sql=q(`INSERT INTO feed_settings(uid,enabled) SELECT uid,? FROM profiles WHERE uid=?
        ON CONFLICT(uid) DO UPDATE SET enabled=excluded.enabled`,Number(enabled),id);
      break;
    case 'publish':
      if(!validText(body)||!Number.isInteger(look)||look<0||look>17)return 400;
      sql=q(`INSERT INTO posts(author,name,look,caption,created) SELECT uid,name,?,?,? FROM profiles
        WHERE uid=? AND (SELECT count(*) FROM posts WHERE author=? AND day IS NULL AND created>?)<10`,
        look,body.trim(),now,id,id,now-3600000);
      break;
    case 'removeReply':
      if(!validId(reply))return 400;
      sql=q('DELETE FROM replies WHERE id=? AND (author=? OR post IN (SELECT id FROM posts WHERE author=?))',reply,id,id);
      break;
    case 'removePost':
    case 'like':
    case 'unlike':
    case 'reply': {
      if(!validId(post))return 400;
      const allowed=`FROM posts p WHERE p.id=? AND ${visible} AND EXISTS(SELECT 1 FROM profiles WHERE uid=?)`;
      if(action==='removePost')sql=q('DELETE FROM posts WHERE id=? AND author=?',post,id);
      if(action==='unlike')sql=q('DELETE FROM likes WHERE post=? AND author=?',post,id);
      if(action==='like')sql=q(`INSERT OR IGNORE INTO likes SELECT p.id,? ${allowed} AND p.author<>?`,id,post,id,id,id,id);
      if(action==='reply'){
        if(!validText(body)||!body.trim())return 400;
        sql=q(`INSERT INTO replies(post,author,body,created) SELECT p.id,?,?,? ${allowed}
          AND (SELECT count(*) FROM replies WHERE post=p.id)<50`,id,body.trim(),now,post,id,id,id);
      }
      break;
    }
    default:return null;
  }
  const result=await sql.run();
  return result.meta.changes?200:409;
}
