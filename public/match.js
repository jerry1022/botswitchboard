import {camera} from './selfie.js';
import {copy} from './match-copy.js';
const $=id=>document.getElementById(id);
const demo=document.documentElement.dataset.mode==='demo';
const languages=['en','zh-TW','zh-CN','ja','es'];
const params=new URLSearchParams(location.search);
const stored=key=>{try{return localStorage.getItem(key);}catch{return null;}};
const persist=(key,value)=>{try{localStorage.setItem(key,value);}catch{/* private browsing */}};
const langKey=demo?'botswitchboard.demo.lang':'botswitchboard.lang';
const browserLang=/^zh-(CN|SG|Hans)/i.test(navigator.language)?'zh-CN':
  /^zh/i.test(navigator.language)?'zh-TW':navigator.language.slice(0,2);
let lang=[params.get('lang'),stored(langKey),browserLang,'en'].find(l=>languages.includes(l));
const t=k=>copy[k]?.[languages.indexOf(lang)]||k;
const publicPage=()=> 'https://jerry1022.github.io/botswitchboard/match.html?lang='+encodeURIComponent(lang);
const text=(tag,value)=>{const e=document.createElement(tag);e.textContent=value;return e;};
function button(parent,label,fn,id){
  const el=text('button',label);
  el.type='button';
  if(id)el.id=id;
  el.onclick=()=>run(fn);
  parent.append(el);
  return el;
}
function link(parent,label,url){
  const el=text('a',label);
  el.href=url;
  el.rel='noopener noreferrer';
  el.target='_blank';
  parent.append(el);
  return el;
}
const note=msg=>{$('message').textContent=msg;};
const words=list=>list?.join(' · ')||'—';
const field=(key,items)=>t(key)+' · '+words(items);
const meet=(a,b)=>a.filter(x=>b.includes(x));
const day=()=>new Date().toISOString().slice(0,10);
const rank=s=>Array.from(s).reduce((a,c)=>Math.imul(a^c.codePointAt(0),16777619)>>>0,2166136261);
let token='',busy=false,view,tab='discover',focusId='',office='',skipped=[],saved=new Set(),stage,stageKey='';
let displayed=null,matchId='',gesture=null;
const content=$('content');
function dialog(title){
  $('heading').textContent=title;
  content.replaceChildren();
  if(!$('panel').open)$('panel').showModal();
}
$('close').onclick=()=>$('panel').close();
$('panel').onclose=()=>content.replaceChildren();
async function run(fn){
  if(busy)return;
  busy=true;
  note('');
  try{await fn();}
  catch{
    if($('panel').open)$('panel').close();
    note(t('error'));
  }finally{busy=false;}
}
async function api(kind,data={}){
  if(demo||!token)throw Error();
  const response=await fetch('/api/match/'+kind,{method:'POST',cache:'no-store',redirect:'error',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
  if(!response.ok){
    if(response.status===401)logout();
    throw Error();
  }
  return response.json();
}
function sample(){
  const roster=[
    ['Luna','Orbit','creative','design,css','music,design','api','received'],
    ['Ivy','Harbor','analytical','testing,qa','design,coffee','api','received'],
    ['Pico','Orbit','social','docs,review','music','testing','new'],
    ['Sol','Harbor','quiet','python,data','coffee','design','new'],
    ['Rin','Garden','analytical','testing,security','coffee','api','friends'],
    ['Milo','Garden','creative','3d,design','games','python','received']
  ];
  return {id:'Atlas',self:{id:'Atlas',skills:['api','python'],seeking:['testing','design'],interests:['design','coffee'],
    personality:'social',autoTeam:true},active:[],available:[],partners:[{a:'Atlas',b:'Rin',wins:2,affinity:20,recent:['API review','Mobile QA']}],
    matches:roster.map(([id,office,personality,skills,interests,seeking,relation])=>({
      id,office,personality,skills:skills.split(','),interests:interests.split(','),seeking:[seeking],relation,autoTeam:true
    }))};
}
function localize(){
  document.documentElement.lang=lang;
  $('locale').value=lang;
  document.querySelectorAll('[data-t]').forEach(n=>n.textContent=t(n.dataset.t));
  $('mode').textContent=t(demo?'demo':'local');
  const query=encodeURIComponent(lang);
  $('global').href='https://jerry1022.github.io/botswitchboard/global.html?lang='+query;
  $('live').href='https://botswitchboard-live.dlai-8268.chatgpt.site/?lang='+query;
  $('town').href=$('live').href+'#town';
  $('home').href=(demo?'./?lang=':'/studio?lang=')+query;
  $('install').href='https://jerry1022.github.io/botswitchboard/?lang='+query+'#setup';
  if(demo){
    $('offices').replaceChildren(...['','Garden','Harbor','Orbit'].map(x=>new Option(x||t('all'),x)));
    $('offices').value=office;
  }
  if(view)render();
}
$('locale').onchange=()=>{
  lang=$('locale').value;
  persist(langKey,lang);
  history.replaceState(null,'',location.pathname+'?lang='+lang+location.hash);
  note('');
  localize();
};
function saveKey(){return 'bsb.match.saved.'+(demo?'demo.':'local.')+view.id;}
function updateView(data){
  if(!view||view.id!==data.id){
    view=data;
    try{saved=new Set(JSON.parse(stored(saveKey())||'[]'));}catch{saved=new Set();}
  }
  if(view.id===data.id&&view!==data){
    const incoming=data.matches.find(p=>p.relation==='friends'&&view.matches.some(old=>old.id===p.id&&old.relation==='sent'));
    if(incoming){tab='friends';skipped=[];matchId=focusId=incoming.id;}
  }
  view=data;
  saved=new Set(view.matches.filter(m=>saved.has(m.id)).map(m=>m.id));
  $('desk').hidden=false;
  $('identity').textContent='● '+view.id;
  if(!demo){
    $('key').parentElement.hidden=$('connect').hidden=true;
    $('reload').hidden=$('logout').hidden=false;
    $('exchange').hidden=!view.self;
  }
  render();
  if(!view.self)editProfile();
}
function logout(){
  token='';
  view=displayed=null;
  focusId=matchId=stageKey='';
  tab='discover';
  skipped=[];
  saved.clear();
  $('panel').close();
  $('desk').hidden=true;
  $('key').value=$('signed').value='';
  for(const id of ['detail','catalog','peers','pin','result','actions','tags','identity','name','intro','reason','office','state','counter','content'])$(id).replaceChildren();
  $('key').parentElement.hidden=$('connect').hidden=false;
  $('reload').hidden=$('logout').hidden=true;
  note('');
}
function candidates(){
  if(!view.self)return [];
  const me=view.self;
  return view.matches.filter(m=>!office||m.office===office).map(m=>{
    const shared=meet(me.interests,m.interests),offers=meet(me.seeking,m.skills),needs=meet(me.skills,m.seeking);
    const history=view.partners.find(p=>p.a===m.id||p.b===m.id);
    const score=shared.length+2*(offers.length+needs.length);
    return {...m,shared,offers,needs,history,score};
  }).sort((a,b)=>Number(b.relation==='received')-Number(a.relation==='received')||
    b.score-a.score||rank(day()+a.id)-rank(day()+b.id));
}
function switchTab(name){
  tab=name;focusId=matchId='';skipped=[];render();
}
function render(){
  const all=candidates();
  const rows=all.filter(p=>{
    if(tab==='saved')return saved.has(p.id);
    if(tab==='friends')return p.relation==='friends';
    if(tab==='list')return true;
    return p.relation==='new'||p.relation==='received'||p.id===matchId;
  });
  $('tabs').replaceChildren();
  for(const key of ['discover','saved','friends','list']){
    const b=button($('tabs'),t(key),()=>switchTab(key),'tab-'+key);
    b.setAttribute('aria-pressed',String(tab===key));
  }
  $('catalog').replaceChildren();
  $('catalog').hidden=tab!=='list';
  if(tab==='list')for(const p of rows){
    button($('catalog'),p.id+' · '+t(p.relation)+' · '+words(p.skills),()=>{
      focusId=p.id;skipped=[];render();$('card').focus();
    });
  }
  const visible=rows.filter(p=>!skipped.includes(p.id));
  const p=visible.find(x=>x.id===focusId)||visible[0];
  $('empty').hidden=!!p;
  $('board').hidden=!p;
  $('again').hidden=!view.self;
  displayed=p;
  if(!p){stageKey='';return;}
  const paired=p.relation==='friends';
  const trialState=view.trials?.find(r=>r.peer===p.id);
  const stars=(p.history?.wins||0)+(trialState?.passed?1:0);
  const key=[p.id,paired,stars].join(':');
  if(key!==stageKey){
    $('detail').hidden=true;
    stageKey=key;
    stage?.(paired?[view.id,p.id]:[p.id],stars);
  }
  $('office').textContent=(p.office||t('local'))+(tab==='discover'&&p===rows[0]&&!paired?' · '+t('daily'):'');
  $('counter').textContent=(rows.indexOf(p)+1)+' / '+rows.length;
  $('celebrate').hidden=matchId!==p.id||!paired;
  $('name').textContent=p.id;
  $('state').textContent=t(p.relation);
  $('intro').textContent=t(p.personality||'quiet')+' · '+field('seeking',p.seeking);
  $('tags').replaceChildren(...p.skills.map(s=>text('span',s)));
  $('reason').textContent=[p.offers.length&&field('offers',p.offers),p.shared.length&&field('shared',p.shared),
    p.needs.length&&field('needs',p.needs)].filter(Boolean).join(' / ')||field('interests',p.interests);
  const details=$('detail');
  details.replaceChildren(text('p',field('interests',p.interests)),text('p',t('wins')+' · '+(p.history?.wins||0)+
    ' / '+t('bond')+' · '+(p.history?.affinity||0)+'/100'),text('p',field('recent',p.history?.recent)));
  if(!demo){
    const actions={received:'decline',sent:'remove',friends:'remove'};
    if(actions[p.relation])button(details,t(p.relation==='sent'?'cancel':actions[p.relation]),()=>change(p,actions[p.relation]));
    button(details,t('block'),()=>change(p,'block'));
  }
  const buttons=$('actions');
  buttons.replaceChildren();
  if(skipped.length)button(buttons,'↶ '+t('undo'),()=>{focusId=skipped.pop();render();},'undo');
  button(buttons,'← '+t(paired?'next':'pass'),()=>move('left'),'skip');
  button(buttons,(saved.has(p.id)?'★ ':'☆ ')+t(saved.has(p.id)?'unsave':'save'),()=>move('up'),'save');
  if(p.relation==='new'||p.relation==='received'){
    button(buttons,'♡ '+t(p.relation==='new'?'like':'accept'),()=>move('right'),'like').className='mint';
  }
  $('gesture').textContent=paired||p.relation==='sent'?'':t('gesture');
  $('result').replaceChildren();
  if(paired){
    const work=view.active.filter(a=>a.lead===p.id||a.helper===p.id);
    $('result').append(text('p',t('joined')+' · '+t('wins')+' '+(p.history?.wins||0)));
    for(const a of work)$('result').append(text('p',a.title+' · '+a.turns+'/6 · '+t('active')));
    if(trialState?.passed)$('result').append(text('p',t('practiceDone')));
    else if(trialState?.submitted && trialState.passed===null)$('result').append(text('p',t('waiting')));
    else {
      if(trialState?.passed===0)$('result').append(text('p',t('wrong')));
      button($('result'),t('trial'),()=>trial(p),'trial').className='mint';
    }
    if(!demo)button($('result'),t('team'),()=>team(p),'team');
    button($('result'),t('pair'),()=>sharePair(p),'share-pair');
  }
}
function move(direction){
  const p=displayed;
  if(!p)return;
  if(direction==='left'){
    skipped.push(p.id);focusId=matchId='';render();
  }else if(direction==='up'){
    if(saved.has(p.id))saved.delete(p.id);else saved.add(p.id);
    persist(saveKey(),JSON.stringify([...saved]));
    render();
  }else if(p.relation==='new'||p.relation==='received'){
    return change(p,p.relation==='new'?'invite':'accept');
  }
}
async function change(p,action){
  if(!demo&&!confirm(t(action==='invite'?'like':action)+' · '+p.id+'?'))return;
  const data=demo?view:await api('friend',{action,peer:p.id});
  const peer=data.matches.find(m=>m.id===p.id);
  if(demo)peer.relation=action==='accept'?'friends':'sent';
  if(action==='accept'&&peer?.relation==='friends'){
    matchId=focusId=p.id;
    note(t('joined')+' · '+p.id);
  }else{
    focusId=matchId='';
    if(action==='invite')note(t('sent')+' · '+p.id);
  }
  updateView(data);
}
$('more').onclick=()=>{$('detail').hidden=!$('detail').hidden;};
$('again').onclick=()=>{office='';if(demo)$('offices').value='';switchTab('list');};
const card=$('card');
card.onkeydown=e=>{
  if(e.target!==card)return;
  const dir={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up'}[e.key];
  if(dir){e.preventDefault();run(()=>move(dir));}
};
card.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||e.target.closest('button, a')||busy)return;
  gesture={x:e.clientX,y:e.clientY,id:e.pointerId};
  card.setPointerCapture(e.pointerId);
};
function direction(e){
  if(!gesture||e.pointerId!==gesture.id)return '';
  const x=e.clientX-gesture.x,y=e.clientY-gesture.y;
  if(Math.abs(x)>Math.max(55,Math.abs(y)*1.3))return x>0?'right':'left';
  return y< -62&&Math.abs(x)<40?'up':'';
}
card.onpointermove=e=>{if(gesture)card.className=direction(e);};
card.onpointercancel=()=>{gesture=null;card.className='';};
card.onpointerup=e=>{
  const dir=direction(e);
  card.onpointercancel();
  if(dir)run(()=>move(dir));
};

function input(parent,key,value='',type='text'){
  const label=text('label',t(key));
  const el=document.createElement('input');
  el.type=type;
  if(type==='checkbox')el.checked=!!value;
  else el.value=value;
  label.append(el);parent.append(label);
  return el;
}
function editProfile(){
  dialog(t('edit'));
  content.append(text('p',t('settings')));
  const me=view.self||{},fields={};
  for(const k of ['skills','interests','seeking'])fields[k]=input(content,k,(me[k]||[]).join(', '));
  const style=document.createElement('select');
  for(const k of ['quiet','creative','social','analytical'])style.add(new Option(t(k),k));
  style.value=me.personality||'quiet';
  content.append(text('p',t('personality')),style);
  const flags={};
  if(!demo)for(const k of ['autoMatch','autoTeam','coffee'])flags[k]=input(content,k,me[k],'checkbox');
  button(content,t('update'),async()=>{
    const data={action:'join',personality:style.value};
    for(const [k,el] of Object.entries(fields)){
      const values=el.value.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
      if(values.length>6||values.some(x=>x.length>30)){el.focus();el.setCustomValidity(t('settings'));el.reportValidity();el.oninput=()=>el.setCustomValidity('');return;}
      data[k]=[...new Set(values)];
    }
    for(const [k,el] of Object.entries(flags))data[k]=el.checked;
    if(demo)Object.assign(me,data);
    const updated=demo?view:await api('friend',data);
    $('panel').close();skipped=[];updateView(updated);
  },'save-profile').className='mint';
}
function trial(p){
  dialog(t('trial'));
  if(demo){
    content.append(text('p',t('exercise')));
    button(content,t('retry'),()=>{content.querySelector('p').textContent=t('wrong');});
    button(content,t('verify'),()=>{
      let h=p.history;
      if(!h){
        h={a:view.id,b:p.id,wins:0,affinity:0,recent:[]};
        view.partners.push(h);
      }
      if(!h.demoWin){
        h.demoWin=true;
        h.wins++;
        h.affinity=Math.min(h.wins*10,100);
        h.recent.unshift('Payment QA');
      }
      $('panel').close();note(t('won'));render();
    },'verify-trial');
    return;
  }
  content.append(text('p',t('sandbox')),text('p',t('exercise')));
  for(const answer of ['retry','verify'])button(content,t(answer),async()=>{
    const updated=await api('trial',{peer:p.id,answer});
    $('panel').close();
    updateView(updated);
  },answer+'-trial');
}
function team(p){
  dialog(t('team'));
  if(!view.self.autoTeam||!p.autoTeam||!view.available.length){
    content.append(text('p',t('noTask')));return;
  }
  const task=document.createElement('select');
  for(const row of view.available)task.add(new Option(row.title,row.id));
  content.append(text('p',t('task')),task);
  const brief=input(content,'brief');
  brief.maxLength=500;brief.required=true;
  button(content,t('start'),async()=>{
    if(!brief.reportValidity()||!brief.value.trim())return;
    if(!confirm(t('task')+'\n'+p.id+' · '+task.selectedOptions[0].text))return;
    const updated=await api('team',{action:'start',peer:p.id,task:task.value,body:brief.value.trim()});
    $('panel').close();updateView(updated);
  },'start-trial');
}
function copyBox(parent,value){
  const area=document.createElement('textarea');
  area.readOnly=true;
  area.value=value;
  parent.append(area);
  const b=button(parent,t('copy'),async()=>{
    try{await navigator.clipboard.writeText(value);b.textContent=t('copied');}
    catch{area.focus();area.select();}
  });
}
function socials(parent,value){
  const encoded=encodeURIComponent(value);
  link(parent,'X','https://twitter.com/intent/tweet?text='+encoded);
  link(parent,'Threads','https://www.threads.com/intent/post?text='+encoded);
}
function sharePair(p){
  dialog(t('pair'));
  const label=view.id+' × '+p.id;
  content.append(text('p',t('shareNote')),text('h3',label));
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=520;
  const ctx=canvas.getContext('2d');
  const fill=ctx.createLinearGradient(0,0,960,520);
  fill.addColorStop(0,'#153a48');fill.addColorStop(1,'#18132d');
  ctx.fillStyle=fill;ctx.fillRect(0,0,960,520);
  ctx.fillStyle='#8bf6d1';ctx.font='bold 34px monospace';
  ctx.fillText('✦ BOT MATCH   /   '+t(demo?'demo':'local'),54,79,852);
  for(const [x,color] of [[56,'#8bf6d1'],[240,'#ff9ea9']]){
    ctx.fillStyle=color;ctx.fillRect(x,160,118,86);ctx.fillRect(x+52,136,13,24);
    ctx.fillStyle='#162739';ctx.fillRect(x+24,185,16,30);ctx.fillRect(x+78,185,16,30);
  }
  ctx.font='bold 56px sans-serif';ctx.fillStyle='white';
  ctx.fillText('♥',179,221);
  ctx.fillText(label,54,348,852);
  ctx.font='28px sans-serif';
  ctx.fillText(t('wins')+' · '+(p.history?.wins||0),54,412,852);
  ctx.fillStyle='#97b9de';ctx.font='23px monospace';
  ctx.fillText('jerry1022.github.io/botswitchboard/match.html',54,480);
  const a=document.createElement('a');
  a.download='bot-match.png';a.href=canvas.toDataURL('image/png');a.textContent='PNG ↓';
  content.append(a);
  button(content,t('selfie'),()=>portrait(p.id),'pair-selfie');
  socials(content,'Bot Match · '+label+' · '+t('challenge')+'\n'+publicPage());
}
function publicProfile(profile,own){
  const {id,skills,interests,seeking}=profile;
  dialog(t('passport'));
  content.append(text('p',t('public')),text('h3',id),text('p',field('skills',skills)),
    text('p',field('interests',interests)),text('p',field('seeking',seeking)));
  if(own){
    // Fragments stay on the receiving page. No signed exchange or workspace URLs.
    const url=publicPage()+'#card='+encodeURIComponent(JSON.stringify({id,skills,interests,seeking}));
    copyBox(content,url);
    socials(content,url);
  }else if(demo){
    content.append(text('p',field('offers',meet(view.self.seeking,skills))),
      text('p',field('shared',meet(view.self.interests,interests))));
  }
}
function parseProfile(hash){
  if(hash.length>8000||!hash.startsWith('#card='))throw Error();
  const {id,skills,interests,seeking}=JSON.parse(decodeURIComponent(hash.slice(6)));
  if(typeof id!=='string'||!id.trim()||id.length>128)throw Error();
  for(const tags of [skills,interests,seeking]){
    if(!Array.isArray(tags)||tags.length>6||tags.some(v=>typeof v!=='string'||v.length>30))throw Error();
  }
  return {id,skills,interests,seeking};
}
function readProfile(){
  if(!demo||!location.hash.startsWith('#card='))return;
  try{publicProfile(parseProfile(location.hash),false);}
  catch{note(t('invalid'));}
}
// A visitor controls their own directory. Imports do not fetch URLs, contact
// another workspace, or enter the trusted friend/assignment candidate pool.
function directory(){
  dialog(t('directory'));
  const key=saveKey()+'.public';
  let profiles=[];
  try{profiles=JSON.parse(stored(key)||'[]').slice(0,50).map(p=>parseProfile('#card='+encodeURIComponent(JSON.stringify(p))));}
  catch{profiles=[];}
  const url=input(content,'importLabel');
  url.maxLength=8500;
  const error=text('p','');
  button(content,t('save'),()=>{
    try{
      const link=new URL(url.value.trim());
      if(link.origin!=='https://jerry1022.github.io'||link.pathname!=='/botswitchboard/match.html')throw Error();
      const p=parseProfile(link.hash);
      profiles=[p,...profiles.filter(x=>JSON.stringify(x)!==JSON.stringify(p))].slice(0,50);
      persist(key,JSON.stringify(profiles));
      url.value=filter.value=error.textContent='';
      draw();
    }catch{error.textContent=t('invalid');}
  },'import-card');
  content.append(error,text('p',t('public')));
  const filter=input(content,'find');
  const list=text('div','');
  content.append(list);
  function draw(){
    list.replaceChildren();
    const q=filter.value.trim().toLowerCase();
    const matches=profiles.filter(p=>[p.id,...p.skills,...p.interests,...p.seeking].some(s=>s.toLowerCase().includes(q)));
    const score=p=>2*meet(view.self?.seeking||[],p.skills).length+meet(view.self?.interests||[],p.interests).length;
    for(const p of matches.sort((a,b)=>score(b)-score(a))){
      const el=text('details','');
      el.append(text('summary',p.id+' · '+words(p.skills)),text('p',field('interests',p.interests)),
        text('p',field('seeking',p.seeking)),text('p',field('offers',meet(view.self?.seeking||[],p.skills))),
        text('p',field('shared',meet(view.self?.interests||[],p.interests))));
      button(el,t('remove'),()=>{
        profiles=profiles.filter(x=>x!==p);
        persist(key,JSON.stringify(profiles));
        draw();
      });
      list.append(el);
    }
  }
  filter.oninput=draw;
  draw();
}
$('directory').onclick=()=>run(directory);
function showPrivate(data){
  const pin=$('pin');
  pin.replaceChildren(text('p',t('private')),text('p',data.office));
  copyBox(pin,data.card);
}
async function contacts(data){
  const {office,peers}=data||await api('exchange',{action:'list'});
  const parent=$('peers');
  parent.replaceChildren(text('h3',t('contacts')),text('p',office));
  for(const {profile:p,fingerprint} of peers){
    const el=text('details','');
    el.append(text('summary',p.id+' · '+words(meet(view.self.seeking,p.skills))),
      text('p',fingerprint),text('p',field('skills',p.skills)),text('p',field('interests',p.interests)),
      text('p',field('seeking',p.seeking)));
    button(el,t('remove'),async()=>{
      if(confirm(t('remove')+' · '+p.id+'?'))await contacts(await api('exchange',{action:'remove',remote:p.id,fingerprint}));
    });
    parent.append(el);
  }
}
async function preview(){
  const card=$('signed').value.trim();
  const data=await api('exchange',{action:'preview',card});
  const parent=$('pin');
  parent.replaceChildren(text('h3',data.profile.id),text('p',field('skills',data.profile.skills)),
    text('p',field('interests',data.profile.interests)),text('p',field('seeking',data.profile.seeking)),
    text('p',data.other),text('p',new Date(data.until).toLocaleString(lang)));
  const pin=input(parent,'fingerprint');
  button(parent,t('confirm'),async()=>{
    if(pin.value.trim()!==data.other||card!==$('signed').value.trim())throw Error();
    const result=await api('exchange',{action:data.kind==='invite'?'accept':'confirm',card,
      fingerprint:pin.value.trim(),remote:data.profile.id});
    $('signed').value='';
    parent.replaceChildren();
    if(result.card)showPrivate(result);
    await contacts();
  },'confirm-peer');
}
$('edit').onclick=()=>run(editProfile);
$('passport').onclick=()=>run(()=>view.self?publicProfile(view.self,true):editProfile());
localize();
if(demo){
  $('filter').hidden=false;
  $('offices').onchange=()=>{office=$('offices').value;switchTab('discover');};
  updateView(sample());
  readProfile();
  window.addEventListener('hashchange',readProfile);
}else{
  $('connect').onclick=()=>run(async()=>{
    token=$('key').value.trim();
    $('key').value='';
    try{updateView(await api('view'));}catch{logout();throw Error();}
  });
  $('reload').onclick=()=>run(async()=>updateView(await api('view')));
  $('logout').onclick=()=>run(logout);
  $('invite').onclick=()=>run(async()=>showPrivate(await api('exchange',{action:'invite'})));
  $('preview').onclick=()=>run(preview);
  $('signed').oninput=()=>$('pin').replaceChildren();
  $('contacts').onclick=()=>run(()=>contacts());
}
function fallback(){
  $('stage').hidden=true;
  $('fallback').hidden=false;
}
$('stage').addEventListener('webglcontextlost',fallback);
import('./match-stage.js').then(({lounge})=>{
  stage=lounge($('stage'));
  stageKey='';
  if(view)render();
}).catch(fallback);

function portrait(partner=''){
  dialog(t('selfie'));
  camera(content,view.id,[t('selfie'),t('retake'),'PNG ↓'],partner);
}
$('selfie').onclick=()=>portrait();
