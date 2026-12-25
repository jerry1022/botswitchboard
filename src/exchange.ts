import { generateKeyPairSync, createPublicKey, randomUUID, sign, verify, createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { ServiceError } from './errors.js';

export const exchangeFields={
  action:z.enum(['invite','preview','accept','confirm','list','remove']),
  remote:z.string().max(128).optional(),
  card:z.string().max(6000).optional(),fingerprint:z.string().length(64).optional(),
};
const tags=z.array(z.string().max(30)).max(6);
const schema=z.object({
  kind:z.enum(['invite','reply']),key:z.string().max(120),nonce:z.string().uuid(),until:z.number().int(),
  target:z.string().max(64),recipient:z.string().max(128),
  profile:z.object({id:z.string().min(1).max(128),skills:tags,interests:tags,seeking:tags}).strict(),
}).strict();
const fingerprint=(key:string)=>createHash('sha256').update(key).digest('hex');
function reject():never{throw new ServiceError('invalid_input','Invalid, expired or mismatched exchange card');}

// Offline, pinned office identities. No network access or channel grants.
export class Exchange {
  constructor(private db:DatabaseSync){
    db.exec(`CREATE TABLE IF NOT EXISTS office_identity(id INTEGER PRIMARY KEY,public TEXT,private TEXT);
      CREATE TABLE IF NOT EXISTS office_pending(nonce TEXT PRIMARY KEY,owner TEXT REFERENCES lounge_profiles(id) ON DELETE CASCADE,expiry INTEGER);
      CREATE TABLE IF NOT EXISTS office_peers(owner TEXT REFERENCES lounge_profiles(id) ON DELETE CASCADE,
        fingerprint TEXT,remote TEXT,profile TEXT,PRIMARY KEY(owner,fingerprint,remote));
      CREATE TABLE IF NOT EXISTS office_used(nonce TEXT PRIMARY KEY,expiry INTEGER);`);
  }

  run(id:string,raw:unknown){
    const {action,card,fingerprint:pin,remote}=z.object(exchangeFields).strict().parse(raw);
    const row=this.db.prepare('SELECT profile FROM lounge_profiles WHERE id=?').get(id);
    if(!row)reject();
    const {skills,interests,seeking}=JSON.parse(String(row.profile));
    const profile={id,skills,interests,seeking};
    if(!this.db.prepare('SELECT 1 FROM office_identity').get()){
      const keys=generateKeyPairSync('ed25519');
      this.db.prepare('INSERT INTO office_identity VALUES(1,?,?)').run(
        keys.publicKey.export({type:'spki',format:'der'}).toString('base64'),
        keys.privateKey.export({type:'pkcs8',format:'pem'}));
    }
    const identity=this.db.prepare('SELECT * FROM office_identity WHERE id=1').get()!;
    const key=String(identity.public),office=fingerprint(key),now=Date.now();
    this.db.prepare('DELETE FROM office_pending WHERE expiry<=?').run(now);
    this.db.prepare('DELETE FROM office_used WHERE expiry<=?').run(now);
    function pack(data:z.infer<typeof schema>){
      const bytes=Buffer.from(JSON.stringify(data));
      return bytes.toString('base64url')+'.'+sign(null,bytes,String(identity.private)).toString('base64url');
    }
    if(action==='list'||action==='remove'){
      if(action==='remove'){
        if(!pin||!remote)reject();
        this.db.prepare('DELETE FROM office_peers WHERE owner=? AND fingerprint=? AND remote=?').run(id,pin,remote);
      }
      const peers=this.db.prepare('SELECT fingerprint,profile FROM office_peers WHERE owner=?').all(id)
        .map(r=>({fingerprint:r.fingerprint,profile:JSON.parse(String(r.profile))}));
      return {office,peers};
    }
    if(action==='invite'){
      const nonce=randomUUID(),until=now+86400000;
      this.db.prepare('INSERT INTO office_pending VALUES(?,?,?)').run(nonce,id,until);
      return {office,card:pack({kind:'invite',key,nonce,until,profile,target:'',recipient:''})};
    }
    if(!card)reject();
    const parts=card.split('.');
    if(parts.length!==2)reject();
    const bytes=Buffer.from(parts[0],'base64url');
    let data:z.infer<typeof schema>;
    try{
      data=schema.parse(JSON.parse(bytes.toString()));
      const pub=createPublicKey({key:Buffer.from(data.key,'base64'),format:'der',type:'spki'});
      if(pub.asymmetricKeyType!=='ed25519'||pub.export({type:'spki',format:'der'}).toString('base64')!==data.key||
        !verify(null,bytes,pub,Buffer.from(parts[1],'base64url')))reject();
    }catch{reject();}
    const other=fingerprint(data.key);
    if(data.until<=now||data.until>now+86400000||other===office)reject();
    if(action==='preview')return {office,other,kind:data.kind,profile:data.profile,until:data.until};
    if(pin!==other||remote!==data.profile.id)reject();
    if(action==='accept'){
      if(data.kind!=='invite'||!this.db.prepare('INSERT OR IGNORE INTO office_used VALUES(?,?)').run(data.nonce,data.until).changes)reject();
    }else if(data.kind!=='reply'||data.target!==office||data.recipient!==id||
      !this.db.prepare('DELETE FROM office_pending WHERE nonce=? AND owner=?').run(data.nonce,id).changes)reject();
    this.db.prepare('INSERT OR REPLACE INTO office_peers VALUES(?,?,?,?)').run(id,other,remote,JSON.stringify(data.profile));
    return {office,other,remote,card:action==='accept'?pack({kind:'reply',key,nonce:data.nonce,
      until:data.until,profile,target:other,recipient:remote}):undefined};
  }
}
