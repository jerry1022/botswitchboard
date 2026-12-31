import type { DatabaseSync } from 'node:sqlite';
import type { Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import { json } from 'express';
import { z } from 'zod';
import { createToken, hashToken } from './crypto.js';

const version=z.object({
  title:z.string().trim().min(1).max(120),
  version:z.string().trim().min(1).max(60),
  content:z.string().trim().min(1).max(3000),
  brand:z.string().trim().max(80).default(''),
}).strict();
const decision=z.object({
  decision:z.enum(['approved','changes']),
  note:z.string().trim().max(600).default(''),
}).strict().refine(d=>d.decision==='approved'||d.note.length>0);
const columns='id,title,version,brand,content,expires,decision,note,decided,revoked';

export function guestReview(app:Express,db:DatabaseSync){
  db.exec(`CREATE TABLE IF NOT EXISTS deliveries(
    id INTEGER PRIMARY KEY, title TEXT, version TEXT, brand TEXT, content TEXT,
    digest TEXT UNIQUE, expires INTEGER, decision TEXT, note TEXT, decided INTEGER, revoked INTEGER)`);
  app.use('/review',rateLimit({windowMs:60000,max:60,standardHeaders:true,legacyHeaders:false}),json({limit:'8kb'}));
  app.route('/review').get((req,res)=>{
    const key=hashToken(req.get('authorization')||'');
    const row=db.prepare(`SELECT ${columns} FROM deliveries WHERE digest=? AND expires>? AND revoked IS NULL`).get(key,Date.now());
    if(!row){res.sendStatus(404);return;}
    res.json(row);
  }).post((req,res)=>{
    const data=decision.parse(req.body);
    const now=Date.now();
    const row=db.prepare(`UPDATE deliveries SET decision=?,note=?,decided=?
      WHERE digest=? AND expires>? AND revoked IS NULL AND decision IS NULL RETURNING ${columns}`)
      .get(data.decision,data.note,now,hashToken(req.get('authorization')||''),now);
    if(!row){res.sendStatus(409);return;}
    res.json(row);
  });
}

// Mount after mobile authentication and the owner-only gate.
export function ownerReviews(app:Express,db:DatabaseSync){
  app.get('/api/deliveries',(_req,res)=>{
    res.json(db.prepare(`SELECT ${columns} FROM deliveries ORDER BY id DESC LIMIT 50`).all());
  });
  app.post('/api/deliveries',(req,res)=>{
    const data=version.parse(req.body);
    const token=createToken();
    const id=db.prepare('INSERT INTO deliveries(title,version,brand,content,digest,expires) VALUES(?,?,?,?,?,?)')
      .run(data.title,data.version,data.brand,data.content,hashToken('Bearer '+token),Date.now()+7*86400000).lastInsertRowid;
    res.status(201).json({id,token});
  });
  app.delete('/api/deliveries/:id',(req,res)=>{
    const result=db.prepare('UPDATE deliveries SET revoked=? WHERE id=? AND revoked IS NULL').run(Date.now(),req.params.id);
    res.status(result.changes?200:404).json({ok:!!result.changes});
  });
}
