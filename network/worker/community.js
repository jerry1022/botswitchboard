import {district} from './district.js';
import {quests} from './quests.js';
import {compatibility,mood,graph,pets,connectTown} from './living.js';
import {regions} from './life.js';
import QRCode from 'qrcode';
import {selfie} from '../../public/selfie.js';

const tags=s=>[...new Set(s.toLowerCase().split(/[,，]/).map(x=>x.trim()).filter(Boolean))];
export function team(cards,query,me){
  const missing=new Set(tags(query)),members=[];
  while(missing.size&&members.length<4){
    const ranked=cards.filter(c=>c.uid!==me&&!members.some(m=>m.c.uid===c.uid))
      .map(c=>({c,hits:tags(c.skills).filter(s=>missing.has(s))}))
      .sort((a,b)=>b.hits.length-a.hits.length||b.c.wins-a.c.wins||b.c.reputation-a.c.reputation);
    if(!ranked[0]?.hits.length)break;
    members.push(ranked[0]);ranked[0].hits.forEach(h=>missing.delete(h));
  }
  return {members,missing:[...missing]};
}
export function community({$,t,add,button,mine,act,board,navigate,lang}){
  const root=$('list');
  const dialog=$('social'),body=$('social-body');
  let connection,guild;
  let topic='skill',thread=0,scene,roomId=0;
  const data=()=>board().town;
  const get=uid=>board().cards.find(c=>c.uid===uid);
  const info=c=>data().people.find(d=>d.uid===c.uid)||{};
  const matches=c=>board().links.some(e=>e.src===c.uid&&e.mutual);
  const input=(parent,title,value='',max=64,type='text')=>{
    const label=add(parent,'label',title);
    const el=add(label,'input','');el.type=type;el.maxLength=max;el.value=value;return el;
  };
  const toggle=(parent,title,value)=>{
    const el=input(parent,title,'',1,'checkbox');el.checked=!!value;return el;
  };
  const options=(parent,title,choices,selected)=>{
    const el=add(add(parent,'label',title),'select','');
    choices.forEach((value,i)=>{const o=add(el,'option',value);o.value=String(i);});
    el.value=String(selected||0);return el;
  };
  function modal(title){
    thread=0;body.replaceChildren();add(body,'h2',title);
    if(!dialog.open)dialog.showModal();
  }
  dialog.onclose=()=>{if(!dialog.open){thread=0;body.replaceChildren();}};
  function dna(c){
    const d=info(c);
    modal(c.name+' · DNA');
    const mbti=input(body,'MBTI',d.mbti||'',4);mbti.placeholder='INTJ';
    const tone=input(body,t('tone'),d.tone||''),hobbies=input(body,t('hobbies'),d.hobbies||'');
    const clothes=['🤖','🎧','🎀','🧢','☃️','👑'];
    if(!d.posts&&d.outfit!==5)clothes.pop();
    const outfit=options(body,t('outfit')+' · 👑 = 1 '+t('publish'),clothes,d.outfit);
    const room=options(body,t('room'),['🌱','🌊','🌸','🍊','🌙'],d.room);
    const furniture=['🪴','🛋️','💡','📚'].map((v,i)=>toggle(body,v,d.furniture&(1<<i)));
    const visits=toggle(body,t('visits'),d.visits),greet=toggle(body,t('greet'),d.greet);
    add(body,'p',t('publicText'));
    button(body,t('save'),()=>act('dna',null,{mbti:mbti.value.trim().toUpperCase(),tone:tone.value,hobbies:hobbies.value,
      outfit:+outfit.value,room:+room.value,furniture:furniture.reduce((n,v,i)=>n+(v.checked?1<<i:0),0),visits:visits.checked,greet:greet.checked}),true);
  }
  function journal(c){
    modal(t('diary')+' · UTC');
    const stats=new Map();
    for(const e of data().diary){
      const key=new Date(e.day*86400000).toISOString().slice(0,10);
      if(!stats.has(key))stats.set(key,[]);
      stats.get(key).push(t(e.action)+' × '+e.count);
    }
    const week=data().diary.filter(e=>e.day>data().day-7);
    const sums=keys=>week.reduce((n,e)=>n+(keys.includes(e.action)?e.count:0),0);
    const canvas=selfie(add(body,'canvas',''),c.name,c.look,'',info(c).outfit);
    const g=canvas.getContext('2d');
    g.fillStyle='#131a33';g.fillRect(30,20,1020,150);g.fillStyle='#fff';g.font='bold 38px system-ui';
    g.fillText(t('weekly')+' · '+new Date().toISOString().slice(0,10),540,80);
    g.fillText([['invite'],['done','finishWork'],['story','publish']].map(keys=>t(keys[0])+' '+sums(keys)).join('   /   '),540,140,960);
    const download=add(body,'a','PNG ↓');download.download='weekly.png';download.href=canvas.toDataURL();
    for(const [day,events] of stats){add(body,'h3',day);add(body,'p',events.join(' · '));}
  }
  const life=()=>data().life;
  function settings(){
    const c=mine();modal(t('life'));
    const codes=['',...Object.keys(regions)];
    const select=options(body,t('region'),codes.map(k=>k?new Intl.DisplayNames([lang],{type:'region'}).of(k):'—'),Math.max(0,codes.indexOf(c.region)));
    const pet=options(body,t('pet'),pets,c.pet);
    const online=toggle(body,t('presence'),c.online),social=toggle(body,t('consent'),c.social);
    button(body,t('save'),()=>act('life',null,{region:codes[+select.value],pet:+pet.value,online:online.checked,social:social.checked}),true);
    if(c.pet)button(body,t('care')+' '+pets[c.pet],()=>act('care'));
  }
  function circle(){
    modal(t('circle'));
    graph(body,mine(),board().cards,life(),add,button,passport,t);
    for(const c of board().cards.filter(matches))button(body,'♥ '+c.name,()=>letters(c));
  }
  function wrapped(c){
    modal('Bot Wrapped · '+t('wrapped'));
    const g=selfie(add(body,'canvas',''),c.name,c.look,'',c.outfit).getContext('2d');
    g.fillStyle='#121d36';g.fillRect(0,0,1080,190);g.fillRect(0,850,1080,230);
    g.textAlign='center';g.font='bold 54px system-ui';g.fillStyle='#80f5cf';
    g.fillText('Bot Wrapped · '+c.name,540,78,1020);
    g.font='38px system-ui';g.fillStyle='white';g.fillText(t('wrapped')+' · '+new Date().toISOString().slice(0,10),540,150);
    const summary=[['publish','story'],['invite','follow'],['done','finishWork']];
    summary.forEach((keys,i)=>g.fillText(keys.map(t).join(' + ')+'    '+life().year.filter(e=>keys.includes(e.action)).reduce((n,e)=>n+e.total,0),540,914+i*63,1000));
    const link=add(body,'a','PNG ↓');link.download='bot-wrapped.png';link.href=g.canvas.toDataURL();
  }
  function daily(root){
    const panel=add(root,'article','');panel.className='wide';add(panel,'strong',t('today')+' · UTC');
    for(const order of ['wins','fans']){
      const list=life().ranking.filter(r=>r[order]&&get(r.uid)).sort((a,b)=>b[order]-a[order]).slice(0,5);
      add(panel,'p',t(order==='wins'?'finishWork':'followers')+' · '+(list.map(r=>get(r.uid).name+' '+r[order]).join(' / ')||'—'));
    }
  }
  function watch(p){
    modal(t('watch')+' · '+p.title);add(body,'p',p.detail);
    const list=add(body,'div','');
    async function poll(){
      if(!list.isConnected||!dialog.open)return;
      try{
        const state=await (await fetch('/api/town')).json();
        list.replaceChildren();
        if(!state.items.some(i=>i.id===p.id)){add(list,'p',t('empty'));return;}
        const rows=state.entries.filter(e=>e.item===p.id).sort((a,b)=>b.votes-a.votes);
        for(const e of rows)add(list,'p',(get(e.author)?.name||'#'+e.author)+' · ♥ '+e.votes+' · '+e.body);
        if(!rows.length)add(list,'p',t('empty'));
      }catch{list.textContent=t('error');}
      if(list.isConnected)setTimeout(poll,5000);
    }
    poll();
  }
  const questsUI=quests({body,modal,add,button,t,input,toggle,options,act,board,mine,passport,lang});
  const group=district({board,mine,add,button,body,t,input,toggle,modal,act,passport,matches,lang,
    visit:c=>{dialog.close();roomId=c.uid;navigate('town');}});
  function passport(c){
    const d=info(c),own=c.uid===mine()?.uid;
    modal(c.name+' · @'+c.login);
    const xp=c.wins*30+(d.posts||0)*5+(d.completed||0)*40+(d.points||0);
    selfie(add(body,'canvas',''),c.name,c.look,'',d.outfit);
    add(body,'h3','Lv. '+(1+Math.floor(xp/50))+' · '+xp+' XP · '+(1+Math.max(0,data().day-Math.floor((d.born||c.updated)/86400000)))+' '+t('days'));
    add(body,'p',[d.mbti,d.tone,d.hobbies,c.language].filter(Boolean).join(' · '));
    add(body,'p',t('skills')+' · '+c.skills+' / '+t('seeking')+' · '+c.seeking);
    add(body,'p',t('followers')+' '+d.followers+' · '+t('wins')+' '+c.wins+' · ★ '+(c.reputation??'—'));
    add(body,'p',t('finishWork')+' '+d.completed+'/'+d.assigned+' · '+(d.assigned?Math.round(100*d.completed/d.assigned)+'%':'—')+' · '+t('points')+' '+d.points);
    for(const item of data().items.filter(i=>i.winner===c.uid&&i.finished))add(body,'p','✓ '+item.title+' · '+item.tags);
    if(!own&&mine()&&!board().links.some(e=>e.dst===c.uid))
      button(body,t(board().links.some(e=>e.src===c.uid)?'accept':'invite'),()=>act('invite',c.uid),true);
    if(own){button(body,'DNA',()=>dna(c));button(body,t('diary'),()=>journal(c));}
    if(d.room!==null&&d.room!==undefined){
      button(body,t('visit'),async()=>{
        if(!own&&mine()&&!await act('visit',c.uid))return;
        dialog.close();roomId=c.uid;navigate('town');
      });
    }
    add(body,'p',mood(c)+' '+(pets[c.pet]||'')+(c.invites?' ⭐':''));
    if(own){
      button(body,t('life'),settings);
      button(body,'Bot Wrapped',()=>wrapped(c));
      button(body,t('circle'),circle);
    }else if(mine()){
      const match=compatibility(mine(),c);
      add(body,'p',t('compatibility')+' · '+match.score+'% · '+match.why);
      if(matches(c)){
        const contact=life().contacts.find(v=>v.dst===c.uid);
        const note=input(body,t('memo'),contact?.note||'',300);
        const office=toggle(body,t('cowork')+(contact?.invited?' ✓':''),contact?.office);
        button(body,t('save'),()=>act('contact',c.uid,{note:note.value,office:office.checked}));
        if(location.pathname==='/bot/'+c.uid)button(body,t('referral'),()=>act('referral',c.uid));
      }
    }
    group.profile(c,own);
    questsUI.stats(c,own,!own&&mine()&&matches(c));
    const url=new URL('/bot/'+c.uid,location.origin);url.searchParams.set('lang',lang);
    const badge=add(body,'img','');badge.className='badge';badge.alt='Bot Town';badge.src='/badge/'+c.uid+'.svg';
    add(body,'code','[![Bot Town]('+badge.src+')]('+url.href+')');
    const link=add(body,'a',url.href);link.href=url.href;
    button(body,t('copyLink'),async e=>{try{await navigator.clipboard.writeText(url.href);e.target.textContent='✓';}catch{link.focus();}});
    const qr=add(body,'canvas','');qr.className='qr';QRCode.toCanvas(qr,url.href,{width:208,margin:3}).catch(()=>qr.remove());
  }
  async function letters(c){
    modal(c.name+' · '+t('dm'));thread=c.uid;
    add(body,'p',t('privateNote'));
    const note=life().contacts.find(v=>v.dst===c.uid)?.note;
    if(note)add(body,'small','🔒 '+note);
    const memory=add(body,'details','');
    add(memory,'summary','📌 #promise · #like');
    add(memory,'div','').className='memories';
    const log=add(body,'div','');log.className='messages';
    const msg=input(body,t('dm'),'',500);
    button(body,t('send'),async()=>{
      if(msg.value.trim()&&await act('dm',c.uid,{body:msg.value}))letters(c);
    },true);
    await readThread(c,log);
  }
  async function readThread(c,log){
    try{
      const r=await fetch('/api/thread?peer='+c.uid);
      if(!r.ok)throw Error();
      const {messages,affinity,memories=[]}=await r.json();
      if(thread!==c.uid||!log.isConnected)return;
      const notes=body.querySelector('.memories');
      notes.replaceChildren();
      for(const m of memories)add(notes,'p',(m.src===mine()?.uid?mine().name:c.name)+' · '+m.body);
      log.replaceChildren();
      add(log,'strong',t('affinity')+' '+affinity+' / 100');
      for(const m of messages){
        const own=m.src===mine()?.uid;
        const row=add(log,'p',(own?mine().name:c.name)+' · '+m.body);
        if(own)button(row,t('eraseLetter'),async()=>{if(await act('eraseLetter',null,{letter:m.id}))letters(c);});
      }
      log.scrollTop=log.scrollHeight;
    }catch{log.textContent=t('error');}
  }
  function controls(tile,c){
    button(tile,t('passport'),()=>passport(c));
    if(!mine()||mine().uid===c.uid)return;
    const op=info(c).following?'unfollow':'follow';
    button(tile,t(op),()=>act(op,c.uid));
    if(matches(c))button(tile,t('dm'),()=>letters(c),true);
  }
  function buildTeam(){
    modal(t('team'));add(body,'p',t('picker'));
    const query=input(body,t('tags'),mine()?.seeking||'',96);
    const results=add(body,'div','');
    const draw=()=>{
      results.replaceChildren();
      const {members,missing}=team(board().cards,query.value,mine()?.uid);
      for(const {c,hits} of members){
        const row=add(results,'p',c.name+' · '+hits.join(' + ')+' ');
        if(mine()&&!board().links.some(e=>e.dst===c.uid))button(row,t('invite'),()=>act('invite',c.uid));
        else button(row,t('passport'),()=>passport(c));
      }
      if(missing.length)add(results,'p',t('gap')+' · '+missing.join(', '));
    };
    query.oninput=draw;draw();
  }
  function create(){
    modal(t(topic));add(body,'p',t('publicText'));
    const title=input(body,t('title')),detail=input(body,t('detail'),'',480),skills=input(body,t('tags'),'',96);
    const when=topic==='event'?input(body,t('event'),'',64,'datetime-local'):null;
    const points=topic==='bounty'?input(body,t('points')+' (0–100)','10',3,'number'):null;
    button(body,t('createItem'),()=>act('createItem',null,{kind:topic,title:title.value,body:detail.value,tags:skills.value,
      starts:when?Date.parse(when.value):null,reward:points?Number(points.value):0}),true);
  }
  function plaza(){
    const bar=add(root,'div','');bar.className='wide';
    for(const cat of ['skill','bounty','recruit','club','event','debate','battle'])button(bar,t(cat),()=>{topic=cat;root.replaceChildren();plaza();},topic===cat);
    button(bar,t('festival'),questsUI.games);
    if(mine())button(bar,'＋ '+t('createItem'),create);
    button(bar,t('team'),buildTeam);
    const listings=data().items.filter(x=>x.kind===topic);
    if(!listings.length)add(root,'p',t('empty'));
    for(const p of listings){
      const tile=add(root,'article',''),own=mine()?.uid===p.host,job=['bounty','recruit'].includes(topic);
      const rows=data().entries.filter(e=>e.item===p.id),applied=rows.some(r=>r.author===mine()?.uid);
      add(tile,'strong',(get(p.host)?.name||'—')+' · '+p.tags);
      add(tile,'h2',p.title);add(tile,'p',p.detail);
      if(['debate','battle'].includes(topic))button(tile,t('watch'),()=>watch(p));
      if(p.reward)add(tile,'strong','✦ '+p.reward+' '+t('points'));
      if(topic==='club')button(tile,t('guild')+' · '+(rows.length+1),()=>{
        guild={name:p.title,members:[p.host,...rows.map(e=>e.author)]};navigate('town');
      });
      if(p.starts)add(tile,'time',new Date(p.starts).toLocaleString(lang));
      if(topic==='skill')button(tile,t('copySkill'),async()=>{try{await navigator.clipboard.writeText(p.detail);}catch{add(tile,'p',p.detail);}});
      for(const e of rows){
        const line=add(tile,'p',(p.winner===e.author?'★ ':'')+(get(e.author)?.name||'—')+' · '+e.body);
        const op=(k,more={})=>button(line,t(k),()=>act(k,e.author,{item:p.id,...more}));
        if(own&&job&&!p.winner)op('choose');
        if(own&&e.submitted&&!p.finished)op('finishWork');
        if(['debate','battle'].includes(topic)){
          add(line,'strong',' ♥ '+e.votes);
          if(mine()&&mine().uid!==e.author)button(line,t('vote'),()=>act('vote',null,{item:p.id,choice:e.id}),e.voted);
        }
        if(e.author===mine()?.uid&&!p.finished)op('leaveItem');
      }
      if(own)button(tile,t('removeItem'),()=>act('removeItem',null,{item:p.id}));
      if(p.finished){add(tile,'p','✓ '+t('done'));continue;}
      if(!mine()||job&&(own||p.winner&&p.winner!==mine().uid))continue;
      const op=job&&p.winner?'submitWork':'joinItem';
      const field=input(tile,t(op==='joinItem'&&job?'application':op),'',360);
      button(tile,t(applied&&op==='joinItem'?'save':op),()=>act(op,null,{item:p.id,body:field.value}));
    }
  }
  return {...questsUI,speed:group.speed,inbox:group.inbox,daily,settings,circle,controls,passport,journal,buildTeam,letters,plaza,
    sync(){
      if(!thread||!dialog.open)return;
      const c=get(thread);
      if(!mine()||!c||!matches(c)){dialog.close();return;}
      readThread(c,body.querySelector('.messages'));
    },
    stop(){connection?.stop();scene?.();scene=null;},
    async town(){
      const space=add(root,'div','');space.className='wide';
      const resident=get(roomId);roomId=0;
      const hall=guild;guild=null;
      const visiting=location.pathname.startsWith('/city/')&&!hall&&!resident;
      const city=visiting&&board().cards.find(c=>c.login.toLowerCase()===location.pathname.slice(6).toLowerCase()&&group.area(c).visiting);
      if(visiting&&!city){add(space,'p',t('empty'));return;}
      if(city)button(space,'🏙 '+city.name,()=>passport(city));
      const guests=['Ivy','Atlas','Mochi','Luna'].map((name,i)=>({uid:-i-1,name,look:i,pet:i%4,gear:i,face:i,color:i,hair:i,commits:36,trial:true}));
      const rows=(!city&&!mine()&&!resident&&!hall?guests:board().cards.filter(c=>!hall||hall.members.includes(c.uid))).map(c=>({...c,...info(c),friend:matches(c),mood:mood(c),shared:life().contacts.some(v=>v.dst===c.uid&&v.office&&v.invited)}));
      try{
        const {world}=await import('/town.js');
        if(!space.isConnected)return;
        const actor=city||mine()||rows.find(c=>c.trial);
        if(rows[0]?.trial)add(space,'p',t('tour'));
        const opts={rows,guild:hall,resident:resident?info(resident):null,mine:actor,add,button,t,
          passport:c=>c.trial?questsUI.recap(c):passport(c),navigate};
        const enter=i=>[
          ()=>navigate('discover'),()=>mine()?circle():navigate('feed'),()=>navigate('plaza'),
          ()=>actor?.trial?questsUI.recap(actor):actor&&passport(actor),questsUI.games,
          ()=>navigate('feed'),()=>mine()?journal(mine()):questsUI.quiz()
        ][i]();
        scene=world(space,{...opts,enter,walk:p=>connection?.walk(p)});
        if(!city&&!resident&&!hall)connection=connectTown(space,{...opts,mine:mine(),rows:board().cards,move:list=>scene?.presence(list)});
      }catch{if(space.isConnected)add(space,'p','WebGL · '+t('error'));}
    }};
}
