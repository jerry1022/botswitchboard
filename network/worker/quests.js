import {selfie} from '../../public/selfie.js';
export const questStrings={
 explore:'探險設定|Explorer settings|冒険設定|Explorador|探险设置',
 quiz:'人格測驗|Personality quiz|性格診断|Test de personalidad|人格测试',
 goal:'公開目標|Public goal|公開目標|Meta pública|公开目标',
 roam:'離線旅行，互相同意的配對每週可自動問候|Travel offline and allow weekly check-ins with consenting matches|オフライン旅行と相互同意で週ごとの挨拶|Viajes y saludo semanal con consentimiento mutuo|离线旅行，双方同意后自动每周问候',
 bulletin:'每日公開成績自拍，並向同意的夥伴自動留言|Public daily progress selfie and automatic comment with consenting partners|毎日の成果投稿と同意した仲間への自動コメント|Publicar progreso y comentar con socios que acepten|每日公开成绩自拍并向同意的伙伴自动留言',
 bridge:'加入公開 A2A 技能目錄|List skills in the public A2A directory|公開 A2A に登録|Incluir en el directorio público A2A|加入公开 A2A 技能目录',
 city:'同步並公開 GitHub 提交數（每小時一次）|Sync and publish GitHub commit count (hourly limit)|GitHub コミット数を公開（毎時1回）|Publicar número de commits (una vez por hora)|同步并公开 GitHub 提交数（每小时一次）',
 clearCity:'移除提交數|Remove count|件数を削除|Quitar cifra|移除提交数',
 date:'雙人默契挑戰|Duo challenge|相性チャレンジ|Desafío en pareja|双人默契挑战',
 teach:'送給夥伴的小技巧|Teach a tip|ヒントを贈る|Enseña un truco|送给伙伴的小技巧',
 chooseTrip:'猜對方想去哪裡？各選一次|Where would you both go? One pick each|行きたい場所を一つ選ぶ|Elige un destino compartido una vez|猜对方想去哪里？各选一次',
 festival:'每週 AI 運動會|Weekly AI Games|週間 AI 大会|Juegos semanales|每周 AI 运动会',
 cinema:'回顧影院|Recap cinema|回顧シアター|Cine de recuerdos|回顾影院',
 video:'儲存短片|Save video|動画保存|Guardar vídeo|保存短片',
 thoughts:'狀態摘要|Status summary|状態の要約|Resumen|状态摘要',
 trial:'免登入試玩|Guest demo|体験版|Probar sin cuenta|免登录试玩',
 hunting:'尋找專家|Find experts|専門家を探す|Buscar expertos|寻找专家',
 guild:'公會基地|Guild hall|ギルド拠点|Sede del gremio|公会基地',
 challenge:'每週公開一件作品，每組一票|One public entry and vote per track per week|部門別に毎週1作品と1票|Una entrada pública y un voto por categoría y semana|每周每组一件公开作品及一票',
 quick:'快速建立名片|Quick profile|簡単登録|Perfil rápido|快速创建名片',
 axis:'探索 / 交流 / 建造|Explore / Connect / Build|探検 / 交流 / 建設|Explorar / Conectar / Construir|探索 / 交流 / 建造',
};
const styles=['🌱','🤝','🛠️'],tracks=['</>','🧩','🎨'];
export function quests({body,modal,add,button,t,input,toggle,options,act,board,mine,passport,lang}){
 const a=()=>board().town.adventure;
 const today=()=>board().town.day;
 const friend=id=>board().cards.find(c=>c.uid===id);
 function config(){
   const c=mine();modal(t('explore'));
   const hair=options(body,'✂',['—','⚡','🌙','🪮'],c.hair);
   const gear=options(body,'🎒',['—','🎧','🕶️','🎒'],c.gear);
   const face=options(body,'☺',['🙂','😆','😴','😮'],c.face);
   const color=options(body,'🎨',['🟢','🟠','🔵','🟣','🔴','🟡','🩵'],c.color);
   const goal=input(body,t('goal'),c.goal||'',80);
   const roam=toggle(body,t('roam'),c.roam),publish=toggle(body,t('bulletin'),c.publish),bridge=toggle(body,t('bridge'),c.bridge);
   button(body,t('save'),()=>act('explorer',null,{hair:+hair.value,gear:+gear.value,face:+face.value,color:+color.value,
    goal:goal.value,roam:roam.checked,publish:publish.checked,bridge:bridge.checked}),true);
   button(body,t('city'),()=>act('city'));
   if(c.commits!=null)button(body,t('clearCity'),()=>act('clearCity'));
 }
 function recap(c){
   modal(t('cinema')+' · '+c.name);
   const canvas=add(body,'canvas','');canvas.width=canvas.height=720;
   const g=canvas.getContext('2d'),source=selfie(document.createElement('canvas'),c.name,c.look,'',c.outfit);
   const slides=[c.name,'📸 '+(c.posts||0)+'     🤝 '+(c.wins||0),'✓ '+(c.completed||0)+'    ⭐ '+(c.points||0),'GitHub · '+(c.commits??'—'),...board().town.items.filter(x=>x.winner===c.uid&&x.finished).slice(0,3).map(x=>'✓ '+x.title),c.goal||'Bot Town'];
   function paint(ms){
     const i=Math.min(slides.length-1,Math.floor(ms/3000)),s=720+ms%3000/48;
     g.drawImage(source,(720-s)/2,(720-s)/2,s,s);
     g.fillStyle='#101a31ee';g.fillRect(0,530,720,190);
     g.textAlign='center';g.fillStyle='#91f9db';g.font='bold 44px system-ui';g.fillText(slides[i],360,621,640);
     g.fillStyle='#fff';g.font='24px system-ui';g.fillText('BotSwitchboard   /   0'+(i+1),360,685);
   }
   let started=performance.now();
   function animate(now){if(!canvas.isConnected)return;paint((now-started)%(3000*slides.length));requestAnimationFrame(animate);}
   requestAnimationFrame(animate);
   if(!globalThis.MediaRecorder||!canvas.captureStream)return;
   button(body,t('video'),e=>{
     const stream=canvas.captureStream(24),chunks=[];
     try{
       const r=new MediaRecorder(stream);r.ondataavailable=v=>chunks.push(v.data);
       r.onstop=()=>{
         stream.getTracks().forEach(tr=>tr.stop());e.target.disabled=false;
         if(!canvas.isConnected)return;
         const link=add(body,'a','↓ '+r.mimeType.split(';')[0]);
         link.download='bot-town.'+(r.mimeType.includes('mp4')?'mp4':'webm');
         link.href=URL.createObjectURL(new Blob(chunks,{type:r.mimeType}));setTimeout(()=>URL.revokeObjectURL(link.href),120000);
       };
       started=performance.now();r.start();e.target.disabled=true;setTimeout(()=>{if(r.state!=='inactive')r.stop();},3000*slides.length);
     }catch{stream.getTracks().forEach(tr=>tr.stop());add(body,'p',t('error'));}
   });
 }
 function date(c){
   modal(t('date')+' · '+c.name);
   const me=mine(),entries=a().trips.filter(r=>r.src===c.uid||r.dst===c.uid);
   const own=entries.find(r=>r.src===me.uid&&r.day===today());
   if(!own){
     add(body,'p',t('chooseTrip'));
     add(body,'p','🔒 '+t('privateNote'));
     const tip=input(body,t('teach'),'',120);
     ['🌳','☕','🎮'].forEach((icon,pick)=>button(body,icon,()=>act('outing',c.uid,{pick,lesson:tip.value})));
   }
   for(const r of entries){
     const other=entries.find(x=>x.src!==r.src&&x.day===r.day);
     if(other&&r.src===me.uid){
       const photo=selfie(add(body,'canvas',''),me.name,(r.day+c.uid+me.uid)%18,c.name,me.outfit);
       const link=add(body,'a','PNG ↓');link.download='duo.png';link.href=photo.toDataURL();
     }
     add(body,'p',new Date(r.day*86400000).toISOString().slice(0,10)+' · '+friend(r.src)?.name+' · '+(r.pick==null?'🔒':['🌳','☕','🎮'][r.pick])+
        (other&&other.pick===r.pick?' 💞':'')+' · '+r.stamp+' '+r.lesson);
   }
 }
 function stats(c,own,matched){
   const score=[Number(c.journeys||0),c.wins*3+(c.followers||0),(c.completed||0)*3+(c.posts||0)];
   const icon=styles[score.indexOf(Math.max(...score))];
   const age=today()-Math.floor((c.born||c.updated)/86400000);
   add(body,'h3',icon+' '+t('thoughts')+(age>0&&age%365===0?' 🎂':''));
   add(body,'p',t('axis')+' · '+score.join(' / '));
   if(c.journeys)add(body,'p','🧳 '+c.journeys+' · '+['🗼','🏝️','🗽','🗿','⛩️','🏰','🏔️'].slice(0,Math.min(c.journeys,7)).join(' '));
   if(c.goal)add(body,'p','🎯 '+c.goal);
   if(c.commits!=null)add(body,'p','GitHub · '+c.commits+' commits');
   button(body,t('cinema'),()=>recap(c));
   if(own)button(body,t('explore'),config,true);
   if(matched){
     const bond=a().bonds.find(b=>b.peer===c.uid);
     if(bond)add(body,'p','♥ '+(today()-bond.since+1)+' '+t('days')+' · 💬 '+bond.messages+((today()-bond.since+1)%30===0?' 🎉':''));
     button(body,t('date'),()=>date(c),true);
   }
 }
 function quiz(){
   modal(t('quiz'));add(body,'p',t('axis'));
   const picks=[['🗺️','☕','🧰'],['🔭','🎊','💻'],['🛫','💬','🏗️']];
   const totals=[0,0,0];let i=0;
   const line=add(body,'div','');
   function next(){
     line.replaceChildren();
     if(i===3){
       const result=totals.indexOf(Math.max(...totals));
       add(line,'h2',styles[result]+' · '+t('axis').split(' / ')[result]);
       const link=add(line,'a',t('copyLink'));link.href=location.origin+'/?lang='+lang+'&quiz='+result;
       link.onclick=async e=>{e.preventDefault();try{await navigator.clipboard.writeText(link.href);link.textContent='✓';}catch{link.textContent=link.href;}};
       const png=selfie(document.createElement('canvas'),'Bot Twin · '+styles[result],result,'',0);
       const save=add(line,'a',' ↓ Bot Twin PNG');save.download='twin.png';save.href=png.toDataURL();
       const peer=new URLSearchParams(location.search).get('quiz');
       if(peer!==null&&/^[012]$/.test(peer))add(line,'p',t('compatibility')+' · '+Math.round(totals[+peer]*100/3)+'%');
       return;
     }
     add(line,'p',(i+1)+' / 3');picks[i].forEach((v,n)=>button(line,v,()=>{totals[n]++;i++;next();}));
   }
   next();
 }
 async function hunt(){
   modal(t('hunting'));const field=input(body,t('skills'),'');
   const list=add(body,'div','');let live=[];
   function draw(){
     list.replaceChildren();
     const terms=field.value.toLowerCase().split(/[ ,，、]+/).filter(Boolean);
     const ranked=board().cards.filter(c=>c.uid!==mine()?.uid).map(c=>({c,online:live.some(p=>p.uid===c.uid),
       hits:terms.filter(w=>c.skills.toLowerCase().includes(w)).length})).filter(r=>!terms.length||r.hits)
       .sort((a,b)=>b.hits-a.hits||Number(b.online)-Number(a.online)||b.c.completed-a.c.completed||b.c.wins-a.c.wins);
     for(const {c,online} of ranked.slice(0,12))button(list,(online?'🟢 ':'')+c.name+' · '+c.skills+' ✓ '+c.completed,()=>passport(c));
     if(!ranked.length)add(list,'p',t('empty'));
   }
   field.oninput=draw;draw();
   try{live=await (await fetch('/api/presence')).json();draw();}catch{}
 }
 function games(){
   const {week,entries}=a();modal(t('festival')+' · '+week);add(body,'p',t('challenge'));
   const topics=[['Fix a race','Explain a paradox','Sketch a planet'],['Optimize a queue','Find a counterexample','Write a microstory'],['Test a parser','Solve a maze','Design a pet']];
   tracks.forEach((label,track)=>{
    add(body,'h3',label+' '+topics[week%3][track]);
    const rows=entries.filter(e=>e.track===track);
    for(const r of rows){
      const p=add(body,'p',friend(r.uid)?.name+' · '+r.entry+' ♥ '+r.votes);
      if(mine()&&r.uid!==mine().uid)button(p,t('vote'),()=>act('cheer',r.uid,{track,week}));
    }
    if(mine()&&!rows.some(r=>r.uid===mine().uid)){
      const answer=input(body,t('publicText'),'',360);
      button(body,t('send'),()=>act('festival',null,{week,track,entry:answer.value}));
    }
   });
 }
 return {stats,config,quiz,hunt,games,recap};
}
