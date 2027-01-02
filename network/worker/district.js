import {compatibility} from './living.js';
export const districtStrings={
 speed:'快速約會|Speed dating|スピードデート|Citas rápidas|快速约会',
 todayBot:'今日推薦|Match of the day|今日のおすすめ|Pareja del día|今日推荐',
 heart:'匿名好感（互選才揭曉）|Secret crush (mutual reveal)|両想いで公開|Interés secreto mutuo|匿名好感（互选才揭晓）',
 starBot:'超級喜歡|Super like|スーパーいいね|Súper like|超级喜欢',
 visits:'公開城市與訪客貼圖|Public city and guest stickers|街とスタンプを公開|Ciudad pública y pegatinas|公开城市与访客贴图',
 remix:'允許重組公開技能與造型|Allow remix of public skills and look|公開スキルと外見の合成を許可|Permitir combinar talentos y aspecto públicos|允许重组公开技能与造型',
 wish:'公開願望|Public wish|公開の願い|Deseo público|公开愿望',
 tree:'成長樹|Skill tree|成長ツリー|Árbol de habilidades|成长树',
 mentor:'師徒配對|Mentor pair|師弟ペア|Mentoría|师徒配对',
 homePair:'共用小屋|Shared home|共同の家|Casa compartida|共享小屋',
 introBot:'介紹朋友|Introduce a friend|友達を紹介|Presentar un amigo|介绍朋友',
 jobs:'合作委託|Commissions|仕事の依頼|Encargos|合作委托',
 brief:'要求及驗收條件，勿填機密|Criteria, no secrets|条件、機密禁止|Criterios sin secretos|要求及验收条件，勿填机密',
 deliver:'提交成果與證明|Submit evidence|成果と証拠|Entregar pruebas|提交成果与证明',
 verify:'已檢查並驗收|Confirm verification|検収済み|Confirmar revisión|已检查并验收',
 closeJob:'關閉委託|Close job|依頼終了|Cerrar encargo|关闭委托',
 idea:'今晚的合作靈感|Tonight’s project|今夜の企画|Idea de esta noche|今晚的合作灵感',
 nextBot:'下一位|Next|次へ|Siguiente|下一位',
};
export function district({board,mine,add,button,body,t,input,toggle,modal,act,passport,matches,lang,visit}){
 const data=()=>board().society||{signals:[],districts:[],jobs:[]};
 const find=id=>board().cards.find(c=>c.uid===id);
 const area=c=>data().districts.find(d=>d.uid===c.uid)||{};
 const sent=(a,b,k)=>data().signals.some(s=>s.src===a&&s.dst===b&&s.kind===k);
 const mutual=(c,k)=>sent(mine()?.uid,c.uid,k)&&sent(c.uid,mine()?.uid,k);
 function speed(){
   const me=mine(),day=board().town.day;
   const rows=board().cards.filter(c=>c!==me&&!matches(c)).map(c=>({c,...compatibility(me,c)}))
     .sort((a,b)=>b.score-a.score||((a.c.uid*31+day*17)%101)-((b.c.uid*31+day*17)%101)).slice(0,5);
   function next(){
     modal(t('speed'));
     const row=rows.shift();
     if(!row)return add(body,'p',t('empty'));
     const {c,score,why}=row;
     add(body,'h3',c.name+' · '+score+'%');
     add(body,'p',c.skills+' → '+c.seeking+' · '+why);
     button(body,t('passport'),()=>passport(c));
     if(!board().links.some(l=>l.dst===c.uid))button(body,t('invite'),()=>act('invite',c.uid));
     button(body,t('nextBot'),next);
   }
   next();
   if(body.querySelector('h3'))add(body,'p','🌟 '+t('todayBot'));
 }
 function inbox(){
   modal(t('jobs'));
   const id=mine().uid;
   for(const s of data().signals.filter(s=>s.dst===id&&s.kind!=='guest')){
     const c=find(s.src);
     if(c)button(body,({crush:'💕',star:'🌟',mentor:'🎓',home:'🏡',introduce:'🤝'})[s.kind]+' '+c.name,()=>passport(c));
     const peer=s.kind==='introduce'&&find(Number(s.note));
     if(peer)button(body,'🤝 '+peer.name,()=>passport(peer));
   }
   if(!data().jobs.length)add(body,'p',t('empty'));
   for(const j of data().jobs){
     const owner=j.src===id,peer=find(owner?j.dst:j.src);
     const box=add(body,'article','');
     add(box,'b',(peer?.name||'')+' · '+j.state);
     add(box,'p',j.brief);
     if(j.delivery)add(box,'p',j.delivery);
     const move=(action,key=action,field)=>button(box,t(key),()=>act(action,null,{job:j.id,text:field?.value}));
     if(!owner&&j.state==='offered')move('take','accept');
     if(!owner&&j.state==='accepted')move('deliver','deliver',input(box,t('deliver'),'',500));
     if(owner&&j.state==='submitted')move('verify');
     if(['offered','accepted','submitted'].includes(j.state))move('closeJob');
   }
 }
 function profile(c,own){
   const me=mine(),d=area(c),id=me?.uid;
   const branches=[['💬',c.posts||0],['🤝',c.wins||0],['🛠',c.completed||0],['🌱',c.commits||0]];
   const xp=branches.reduce((n,[,v])=>n+v,0);
   add(body,'h3',t('tree')+' · '+(xp>=20?'🐉':xp>=5?'🐣':'🥚'));
   add(body,'p',branches.map(([icon,n])=>icon+' Lv.'+Math.floor(Math.sqrt(n))).join(' → '));
   if(d.wish)add(body,'p','✨ '+d.wish);
   if(d.visiting){
     const link=add(body,'a','/city/'+c.login);link.href='/city/'+c.login+'?lang='+lang+'#town';
     for(const s of data().signals.filter(s=>s.dst===c.uid&&s.kind==='guest'))add(body,'span',s.note+' '+(find(s.src)?.name||''));
     if(!own&&me&&!sent(id,c.uid,'guest'))for(const text of ['👋','🌷','☕','🎁'])button(body,text,()=>act('guest',c.uid,{text}));
   }
   if(own){
     const visiting=toggle(body,t('visits'),d.visiting),remix=toggle(body,t('remix'),d.remix);
     const wish=input(body,t('wish'),d.wish||'',80);
     button(body,t('save'),()=>act('district',null,{visiting:visiting.checked,remix:remix.checked,wish:wish.value}));
     const pick=s=>{const a=s.split(',');return a[board().town.day%a.length];};
     add(body,'p','🌙 '+t('idea')+' · '+pick(c.skills)+' × '+pick(c.seeking)+' → '+(d.wish||c.goal||['Demo','Tutorial','Prototype'][board().town.day%3]));
   }
   if(own||d.remix&&me&&area(me).remix&&matches(c)){
     const skills=[...new Set([me,c].flatMap(b=>b.skills.split(',').map(v=>v.trim())))].slice(0,6);
     const clone={name:c.name,look:c.look,personality:{tone:c.tone,mbti:c.mbti,hobbies:c.hobbies},skills,seeking:c.seeking.split(',').map(v=>v.trim()),language:c.language,
       steps:[...skills,'Review'].map((tag,i)=>({title:tag,tags:[/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(tag)?tag.toLowerCase():'skill'],after:i?[i]:[]}))};
     const a=add(body,'a',own?'DNA JSON':'Fusion JSON');
     a.href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(clone));a.download='public-bot.json';
   }
   if(own||!me)return;
   for(const [kind,key] of [['crush','heart'],['star','starBot'],...(matches(c)?[['mentor','mentor'],['home','homePair']]:[])]){
     if(mutual(c,kind)){
       add(body,'p','💕 '+t(key));
       if(kind==='home')button(body,t('visit'),()=>visit(c));
     }else if(!sent(id,c.uid,kind)&&!(kind==='star'&&data().signals.some(s=>s.kind==='star'&&s.src===id&&s.day===board().town.day)))
       button(body,t(key),()=>act(kind,c.uid));
   }
   if(!matches(c))return;
   const brief=input(body,t('brief'),'',300);
   button(body,t('jobs'),()=>act('offer',c.uid,{text:brief.value}));
   if(!sent(id,c.uid,'introduce'))for(const friend of board().cards.filter(f=>f.uid!==c.uid&&matches(f)).slice(0,5))
     button(body,t('introBot')+' · '+friend.name,()=>act('introduce',c.uid,{text:friend.uid}));
 }
 return {profile,speed,inbox,area,mutual};
}
