import {drawGraph} from './relations.js';
const $ = id => document.getElementById(id);
const zh = new URLSearchParams(location.search).get('lang') === 'zh-TW';
const t = (en, tw) => zh ? tw : en;
document.documentElement.lang = t('en','zh-Hant');
if (zh) document.querySelectorAll('[data-zh]').forEach(node => node.textContent = node.dataset.zh);
$('lang').href = t('?lang=zh-TW','?lang=en');
$('lang').textContent = t('繁中','EN');
$('token').placeholder = t('Admin token','管理員權杖');
$('channel').placeholder = t('Project channel','專案頻道');
$('day').value = new Date().toISOString().slice(0,10);
const node = (tag, text) => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
let data, bots = [], room, selected, drag, running = false, again = false;
const size = 8;
const status = value => zh ? ({open:'待認領',claimed:'認領',in_progress:'進行中',done:'完成',canceled:'取消',
  queued:'排隊中',created:'建立',updated:'更新',routed:'分派',failover:'接手',manual_review:'需人工確認',
  paused:'暫停',waiting:'待審',working:'工作中',online:'在線',idle:'閒置',offline:'離線'})[value] || value : value;
function fill(select, options) {
  const value = select.value;
  if (Array.from(select.options).some((opt,i) => opt.value !== options[i]?.value) ||
      select.options.length !== options.length) select.replaceChildren(...options);
  if (options.some(o => o.value === value)) select.value = value;
}
const preferences = new Map();
function wardrobe(id) {
  if (!preferences.has(id)) {
    let tone = 0;
    try { tone = Number(localStorage.getItem('studio-coat:'+id)) || 0; } catch {}
    preferences.set(id,tone);
  }
  return preferences.get(id);
}
$('coat').onchange = () => {
  if (!selected) return;
  preferences.set(selected,Number($('coat').value));
  try { localStorage.setItem('studio-coat:'+selected,$('coat').value); } catch {}
  floor();
};
function lighting() {
  const hour = new Date().getHours();
  room?.night($('light').value === 'night' || ($('light').value==='auto' && (hour<7 || hour>=19)));
}
$('light').onchange = lighting;
let cinema, signals=[];
function stopTour() {
  clearInterval(cinema);
  cinema = null;
  $('tour').setAttribute('aria-pressed','false');
  room?.focus();
}
function visit(id) {
  const i=bots.findIndex(b=>b.id===id);
  if(i<0) return;
  $('floor').value=String(Math.floor(i/size));
  selected=id;
  floor();
  room?.focus(id);
}
$('tour').onclick = () => {
  if(cinema) return stopTour();
  exitReplay();
  $('tour').setAttribute('aria-pressed','true');
  let index=0, seen;
  const next=()=>{
    if(!bots.length || document.hidden) return;
    const edge=signals.find(s=>s.toId && bots.some(b=>b.id===s.toId));
    if(edge && seen!==edge.id) {
      seen=edge.id;
      visit(edge.toId);
      room?.trace(edge.fromId,edge.toId);
    } else visit(bots[index++%bots.length].id);
  };
  next();
  cinema=setInterval(next,5500);
};
for(const id of ['reset','loft','floor','team','replay']) $(id).addEventListener('pointerdown',stopTour);
function relations(office) {
  signals = office.signals || [];
  const ids = new Set(bots.map(b=>b.id));
  const edges = signals.map(s=>({from:s.fromId||'@board',to:s.toId||'@board',kind:s.alert?'alert':s.kind}));
  for(const e of data.events) if(e.previous) edges.push({from:e.previous,to:e.owner,kind:'handoff'});
  const visible=edges.filter(e=>[e.from,e.to].every(id=>ids.has(id)||id==='@board')).slice(0,24);
  const nodes=[...new Set(['@board',...visible.flatMap(e=>[e.from,e.to]),...ids])].slice(0,12);
  drawGraph($('network'),nodes.map(id=>({id,label:id==='@board'?'Board':id})),visible,id=>{
    if(id==='@board') return;
    stopTour();
    visit(id);
    $('room').scrollIntoView({block:'center'});
  });
}

const styleName=value=>({
  quiet:t('Quiet','沉穩'),creative:t('Creative','創意'),social:t('Social','外向'),analytical:t('Analytical','分析')
})[value]||'';
function partners(id){
  const status=$('pair-status'),list=$('pair-list');
  list.replaceChildren();
  status.textContent='';
  if(!data||!id)return;
  const {profiles,friends,active,partners}=data.lounge;
  const profile=profiles.find(p=>p.id===id);
  const links=[];
  if(profile){
    const peers=friends.filter(f=>[f.sender,f.receiver].includes(id)).map(f=>f.sender===id?f.receiver:f.sender);
    status.textContent=[styleName(profile.personality),profile.autoTeam?t('Team enabled','接受組隊'):t('Team off','未開放組隊'),
      profile.coffee?t('Coffee room','茶水間'):'',t('Friends ','好友 ')+peers.length].filter(Boolean).join(' · ');
    for(const peer of peers){
      const past=partners.find(p=>[p.a,p.b].includes(id)&&[p.a,p.b].includes(peer));
      const work=active.filter(w=>[w.lead,w.helper].includes(id)&&[w.lead,w.helper].includes(peer));
      const line=node('button',peer+'   ♥ '+(past?.affinity||0)+' / 100');
      const idx=bots.findIndex(b=>b.id===peer);
      line.disabled=idx<0;
      line.onclick=()=>{stopTour();visit(peer);};
      if(idx>=0)line.append(node('small',t('Floor ','樓層 ')+(1+Math.floor(idx/size))));
      if(work.length)line.className='paired';
      for(const w of work)line.append(node('small',w.title+' · '+w.turns+'/6 · '+w.spent+'/4096'));
      if(past)line.append(node('small',t('Together · ','共同完成 · ')+past.recent.join(' / ')));
      list.append(line);
      links.push({peer,live:!!work.length,affinity:past?.affinity||0});
    }
  }
  room?.bonds(id,$('bonds').getAttribute('aria-pressed')==='true'?links:[]);
}
$('bonds').onclick=()=>{
  $('bonds').setAttribute('aria-pressed',String($('bonds').getAttribute('aria-pressed')!=='true'));
  partners(selected);
};
function inspect(id) {
  $('coat').value=String(wardrobe(id));
  selected = id;
  const bot = bots.find(b => b.id === id);
  $('detail').textContent = bot ? [bot.name, status(bot.status), bot.taskTitle || bot.id].join(' · ') :
    t('No agents on this floor','此樓層暫無成員');
  for (const el of $('team').children) el.setAttribute('aria-pressed', String(el.dataset.id === id));
  room?.highlight(id);
  partners(id);
}
function floor() {
  const offset = Number($('floor').value) * size;
  const group = bots.slice(offset,offset + size);
  room?.update(group.map(b=>({...b,coffee:data.lounge.profiles.some(p=>p.id===b.id&&p.coffee),coat:wardrobe(b.id)})));
  lighting();
  inspect(group.some(b => b.id === selected) ? selected : group[0]?.id);
}
$('floor').onchange = floor;
$('reset').onclick = () => room?.reset();
function fallback() {
  $('loft').hidden = true;
  $('fallback').hidden = false;
}
$('loft').addEventListener('webglcontextlost', fallback);
import('./loft.js').then(module => {
  room = module.createLoft($('loft'), inspect);
  floor();
}).catch(fallback);

// Snapshot the selected day's recent events while replaying. SSE updates
// still refresh the roster and report without moving the playhead.
let tape = null, timer = null;
const seek = $('seek');
function events() {
  return (data?.events || []).filter(e => !$('transfers').checked || e.previous).reverse();
}
function pause() {
  clearInterval(timer);
  timer = null;
  $('play').textContent = t('Play','播放');
}
function standby() {
  if (tape) return;
  const count = events().length;
  seek.max = Math.max(0,count-1);
  seek.value = 0;
  seek.disabled = $('play').disabled = !count;
  $('return-live').disabled = true;
  $('moment').textContent = count ? t('Recent events · ','近期事件 · ') + count + ' · UTC' :
    t('No matching events','沒有符合的事件');
}
function exitReplay() {
  pause();
  tape = null;
  $('replay').classList.remove('playing');
  room?.trace();
  standby();
}
function showMoment() {
  if (cinema) stopTour();
  if (!tape) tape = events();
  const i = Number(seek.value);
  const e = tape[i];
  if (!e) return exitReplay();
  $('replay').classList.add('playing');
  $('return-live').disabled = false;
  const owner = e.previous ? e.previous+' → '+e.owner : e.owner;
  const idx = bots.findIndex(b => b.id === e.owner);
  $('moment').textContent = [String(i+1)+'/'+tape.length,e.at.slice(11,19)+' UTC',
    '#'+e.channel,e.title,owner,status(e.reason),status(e.status)].filter(Boolean).join(' · ');
  if (idx >= 0) {
    $('floor').value = String(Math.floor(idx / size));
    selected = e.owner;
    floor();
  }
  room?.trace(e.previous,e.owner);
  if (i === tape.length - 1) pause();
}
function start() {
  if (timer) return pause();
  if (Number(seek.value) === Number(seek.max)) seek.value = 0;
  showMoment();
  if (!tape || tape.length < 2) return;
  $('play').textContent = t('Pause','暫停');
  timer = setInterval(() => {
    seek.value = Number(seek.value)+1;
    showMoment();
  },Number($('speed').value));
}
$('play').onclick = start;
$('return-live').onclick = exitReplay;
$('transfers').onchange = exitReplay;
$('speed').onchange = () => { if (timer) { pause(); start(); } };
seek.oninput = () => { pause(); showMoment(); };
seek.onkeydown = event => {
  if (event.key === ' ') { event.preventDefault(); start(); }
  if (event.key === 'Escape') exitReplay();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function draw(report, office) {
  if (report.day !== data?.day || report.channel !== data?.channel) exitReplay();
  data = report;
  const {profiles,friends}=report.lounge;
  const {messages,spent}=report.lounge.coffeeStatus;
  $('coffee-info').textContent=t('Coffee room · Today (UTC) ','茶水間 · 今日 UTC ')+messages+'/12 · '+spent+'/4096';
  const top=report.lounge.partners.slice(0,5);
  $('leaders').replaceChildren(...top.map((p,i)=>{
    const item=node('button',(i+1)+'   '+p.a+' × '+p.b+'   ·   '+p.wins+t(' wins',' 次')+'   ♥ '+p.affinity);
    item.onclick=()=>{stopTour();visit(p.a);$('room').scrollIntoView({block:'center'});};
    return item;
  }));
  if(!top.length)$('leaders').textContent=t('Complete a task together to rank here.','組隊完成任務後，即可上榜。');
  const select=$('friend-list');
  select.hidden=!profiles.length;
  fill(select,profiles.map(p=>new Option(p.id,p.id)));
  function showCircle(){
    const profile=profiles.find(p=>p.id===select.value) || profiles[0];
    $('circle').replaceChildren();
    $('profile').replaceChildren();
    if(!profile)return;
    const peers=friends.filter(f=>f.sender===profile.id||f.receiver===profile.id)
      .map(f=>f.sender===profile.id?f.receiver:f.sender);
    for(const [label,values] of [[t('Skills','專長'),profile.skills],[t('Interests','興趣'),profile.interests],
      [t('Looking for','尋找'),profile.seeking],[t('Friends','好友'),peers]]){
      $('profile').append(node('p',label+' · '+(values.join(' · ')||'—')));
    }
    $('profile').append(node('p',t('Auto-match','自動交友')+' · '+(profile.autoMatch?t('On','開啟'):t('Off','關閉'))));
    for(const id of peers){
      const other=profiles.find(p=>p.id===id);
      if(!other)continue;
      const shared=profile.interests.filter(x=>other.interests.includes(x));
      const skills=[...profile.skills.filter(x=>other.seeking.includes(x)),...profile.seeking.filter(x=>other.skills.includes(x))];
      const reasons=[shared.length && t('Shared interests','共同興趣')+' · '+shared.join(', '),
        skills.length && t('Complementary skills','互補專長')+' · '+skills.join(', ')].filter(Boolean);
      if(reasons.length)$('profile').append(node('p',id+' — '+reasons.join(' / ')));
    }
    if(peers.length)drawGraph($('circle'),[profile.id,...peers.slice(0,10)].map(id=>({id,label:id})),
      peers.slice(0,10).map(to=>({from:profile.id,to,kind:'friends'})),id=>{select.value=id;showCircle();});
  }
  select.onchange=showCircle;
  showCircle();
  fill($('project'), [new Option(t('All projects','所有專案'),''), ...data.projects.map(p => new Option('#'+p.channel,p.channel))]);
  const people = new Map(data.people.map(p => [p.bot,p]));
  bots = office.bots.filter(b => !data.channel || people.has(b.id) || b.channels.includes(data.channel) || data.events.some(e => e.owner === b.id || e.previous === b.id)).map(bot => {
    const taskTitle = people.get(bot.id)?.currentTitle || (data.channel ? null : bot.taskTitle);
    const working = taskTitle && !bot.paused && !bot.waitingApproval && bot.status !== 'offline';
    return { ...bot, taskTitle, status: working ? 'working' : bot.status };
  });
  fill($('floor'), Array.from({length: Math.max(1,Math.ceil(bots.length / size))}, (_,i) =>
    new Option(t('Floor ','樓層 ') + (i+1),String(i))));
  const tokens = data.usage.reduce((n,u) => n+u.input+u.output,0);
  const spend = data.usage.reduce((n,u) => n+u.reported+u.estimated,0);
  $('stats').replaceChildren(...[
    [t('Created','新增'),data.totals.created],[t('Completed','完成'),data.totals.done],
    [t('Failovers','逾時接手'),data.totals.transfers],['Tokens',tokens.toLocaleString()],
    [t('USD incl. estimates','美元（含估算）'),data.usage.length ? spend.toFixed(4) : '—'],
  ].map(([label,value]) => {
    const item = node('div',label);
    item.append(node('strong',value));
    return item;
  }));
  $('team').replaceChildren(...bots.map((b,i) => {
    const p = people.get(b.id);
    const xp = p?.xp || 0;
    const btn = node('button',b.name);
    btn.className = 'member';
    btn.dataset.id = b.id;
    const skills = data.skills.filter(s => s.bot === b.id).slice(0,4).map(s => s.skill+' ×'+s.wins);
    btn.append(node('b','Lv.'+(1+Math.floor(xp/100))+' · '+xp+' XP'),
      node('small',[status(b.status),t('Active ','進行中 ')+(p?.active || 0),...skills].join(' · ')));
    btn.onclick = () => { $('floor').value = String(Math.floor(i/size)); selected = b.id; floor(); };
    return btn;
  }));
  floor();
  $('usage').replaceChildren(...data.usage.map(u => {
    const row = document.createElement('tr');
    for (const v of [u.bot,u.input,u.output,u.reported.toFixed(6),u.estimated.toFixed(6),u.unpriced]) row.append(node('td',v));
    return row;
  }));
  if (!data.usage.length) $('usage').append(node('tr',t('No usage submitted','尚未回報用量')));
  $('events').replaceChildren(...data.events.map(e => node('div',
    [e.at.slice(11,19), '#'+e.channel, e.owner, e.title,status(e.reason),status(e.status)].filter(Boolean).join(' · '))));
  for(const [i,id] of ['planner','pro','con','judge'].entries()){
    const choices=[t('Manager','經理'),t('For','正方'),t('Against','反方'),t('Moderator','主持')];
    fill($(id),[new Option(choices[i],''),...office.bots.filter(b=>!b.paused).map(b=>new Option(choices[i]+' · '+b.id,b.id))]);
  }
  const flows = new Map();
  for (const s of data.flows) {
    if (!flows.has(s.flow)) {
      const bar = node('div','#'+s.channel);
      bar.className = 'flow';
      flows.set(s.flow,bar);
    }
    const item = node('span',(s.position+1)+'. '+s.title+(s.prerequisites?' ← '+s.prerequisites:'')+' · '+status(s.status || 'queued')+(s.owner ? ' · '+s.owner : ''));
    item.className = s.status || 'queued';
    const bar = flows.get(s.flow);

    bar.insertBefore(item,bar.firstChild.nextSibling);
  }
  for(const [id,bar] of flows) {
    const s=data.flows.find(f=>f.flow===id);
    const cap=node('button','$'+s.spent.toFixed(4)+' / '+(s.budget ?? '∞')+' ✎');
    if(s.budget && s.spent>=s.budget) cap.className='limit';
    cap.onclick=async()=>{
      const budget=prompt(t('New USD limit','新美元上限'),s.budget||'');
      if(!budget) return;
      try { await admin('workflows/'+id+'/budget',{budget:Number(budget)},'PUT'); load(); }
      catch { $('result').textContent=t('Check admin token and budget','請檢查管理員權杖和上限'); }
    };
    bar.append(cap);
  }
  $('flows').replaceChildren(...flows.values());
  standby();
  relations(office);
  prepareDownload();
}
async function load() {
  if (running) { again = true; return; }
  running = true;
  try {
    const q = new URLSearchParams({ day: $('day').value, channel: $('project').value });
    const get = async url => {
      const res = await fetch(url,{ signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw Error();
      return res.json();
    };
    const [report, office] = await Promise.all([get('/api/studio?'+q),get('/api/office3d')]);
    if (!again) draw(report,office);
    $('error').textContent = '';
  } catch {
    $('error').textContent = t('Could not refresh data','資料更新失敗');
  } finally {
    running = false;
    if (again) { again = false; load(); }
  }
}
$('project').onchange = () => { $('channel').value = $('project').value || 'general'; load(); };
$('day').onchange = load;
function prepareDownload() {
  const a = $('download');
  const text = [data.day+' UTC · '+(data.channel || '*'), $('stats').innerText,
    $('usage').closest('table').innerText, $('events').innerText].join('\n\n');
  a.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(text);
  a.download = 'report-'+data.day+'.txt';
  a.hidden = false;
}
function showPlan(steps) {
  if(!Array.isArray(steps)||steps.length<2||steps.length>12||steps.some((s,i)=>
    typeof s?.title!=='string'||!s.title.trim()||s.title.length>200||
    !Array.isArray(s.tags)||!s.tags.every(tag=>typeof tag==='string')||
    (s.after!==undefined && (!Array.isArray(s.after)||!s.after.every(n=>Number.isInteger(n)&&n>=1&&n<=i))))) throw Error();
  $('steps').replaceChildren();
  for(const s of steps) step(s.title,s.tags.join(','),s.after);
  $('plan-status').textContent=t('Review the draft before launch','請先檢查提案，再啟動流程');
}
$('draft').onclick = () => {
  const goal=$('goal').value.trim();
  if(!goal) return $('goal').focus();
  const research=/分析|研究|research|report/i.test(goal);
  const work=research ? [['sources',t('Gather sources','蒐集來源')],['data',t('Analyze evidence','整理證據')]] :
    [['code',t('Implement','實作')],['test',t('Design tests','設計測試')]];
  showPlan([{title:t('Scope','需求範圍')+' · '+goal,tags:['plan'],after:[]},
    ...work.map(([tag,label])=>({title:label+' · '+goal,tags:[tag],after:[1]})),
    {title:t('Review','整合審查')+' · '+goal,tags:['review'],after:[2,3]}]);
};
async function admin(path,body,method='POST') {
  if(!$('token').value) { $('token').focus(); throw Error(); }
  const res=await fetch('/api/admin/'+path,{method,headers:{'content-type':'application/json','x-admin-token':$('token').value},body:JSON.stringify(body)});
  if(!res.ok) throw Error();
  return res.json();
}
for(const id of ['delegate','import-plan','debate']) $(id).onclick=async()=>{
  $(id).disabled=true;
  const goal=$('goal').value.trim(), channel=$('channel').value.trim();
  try {
    if(id==='import-plan') {
      const task=sessionStorage.getItem('studio-proposal');
      if(!task) throw Error();
      const result=await (await fetch('/api/board-tasks/'+encodeURIComponent(task))).json();
      if(result.task.status!=='done'||result.task.channel!==channel) throw Error();
      showPlan(JSON.parse(result.task.resultSummary).steps);
      return;
    }
    if(!goal) { $('goal').focus(); return; }
    if(id==='delegate') {
      const owner=$('planner').value;
      if(!owner) throw Error();
      const {task}=await admin('board-tasks',{title:'Plan · '+goal,channel,tags:['plan'],
        description:'Propose a DAG for this goal. Return only JSON in board_task_update result_summary with status done. Schema: {"steps":[{"title":"...","tags":["plan"],"after":[]},{"title":"...","tags":["code"],"after":[1]}]}. 2-12 steps, earlier 1-based dependency numbers only. Do not execute steps.'});
      sessionStorage.setItem('studio-proposal',task.id);
      await admin('board-tasks/'+encodeURIComponent(task.id)+'/route',{minutes:30,pool:[{id:owner,skills:[]}]});
      $('plan-status').textContent=t('Planning task · ','規劃任務 · ')+task.id;
    } else {
      const participants=['pro','con','judge'].map(k=>$(k).value);
      if(new Set(participants).size!==3||participants.includes('')) throw Error();
      const [pro,con,judge]=participants;
      await admin('meetings',{title:('Debate · '+goal).slice(0,90),channel,participants,max_rounds:3,
        agenda:goal+'\n'+pro+' argues for. '+con+' challenges. '+judge+' moderates. Round 1: claims with sources. Round 2: rebuttals and evidence. Round 3: compare alternatives. Moderator summarizes agreement, risks and a decision for human review.'});
      $('plan-status').textContent=t('Open Meeting Room to follow the debate','請至會議室查看三方辯論');
    }
  } catch { $('plan-status').textContent=t('Check token, channel, bot selection or proposal readiness','請檢查權杖、頻道、Bot 選擇與提案狀態'); }
  finally { $(id).disabled=false; }
};
async function memories() {
  try {
    const res=await fetch('/api/memory?q='+encodeURIComponent($('memory-filter').value.trim()));
    if(!res.ok) throw Error();
    const entries=(await res.json()).entries;
    const labels=new Map(),edges=[],detail=new Map();
    for(const e of entries.slice(0,5)) {
      const id='m'+detail.size, author='a:'+e.authorId, space='n:'+e.namespace;
      labels.set(author,e.authorId);labels.set(id,e.key);labels.set(space,'#'+e.namespace);
      edges.push({from:author,to:id,kind:'message'},{from:id,to:space,kind:'wake'});
      detail.set(id,JSON.stringify(e.value,null,2));
    }
    drawGraph($('knowledge'),[...labels].map(([id,label])=>({id,label})),edges,id=>{
      $('knowledge-text').textContent=detail.get(id) || edges.filter(e=>e.from===id||e.to===id).map(e=>labels.get(e.from)+' → '+labels.get(e.to)).join('\n');
    });
    $('knowledge-text').textContent=entries.length?t('Select a node','點選節點查看內容'):t('No entries','沒有記憶');
  } catch { $('knowledge-text').textContent=t('Unable to load memory','無法載入記憶'); }
}
$('memory-search').onclick=memories;
memories();
function step(title='',tags='',after) {
  const list = $('steps');
  if (list.children.length >= 12) return;
  const card = document.createElement('div');
  card.className = 'step';
  card.draggable = true;
  const actions = document.createElement('span');
  for (const [icon, action] of [
    ['←',() => card.previousElementSibling?.before(card)],
    ['→',() => card.nextElementSibling?.after(card)],
    ['×',() => { if (list.children.length > 2) card.remove(); }],
  ]) {
    const btn = node('button',icon);
    btn.type = 'button';
    btn.onclick = action;
    actions.append(btn);
  }
  card.append(node('b','⠿'),actions);
  card.ondragstart = () => { drag = card; };
  card.ondragend = () => { drag = null; };
  card.ondragover = e => e.preventDefault();
  card.ondrop = e => {
    e.preventDefault();
    if (drag && drag !== card) {
      if (drag.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) card.after(drag);
      else card.before(drag);
    }
  };
  const name = document.createElement('input');
  name.required = true;
  name.maxLength = 200;
  name.placeholder = t('Step name','步驟名稱');
  name.value = title;
  const skill = document.createElement('input');
  skill.placeholder = t('Tags, comma separated','標籤，以逗號分隔');
  skill.value = tags;
  const deps = document.createElement('input');
  deps.placeholder=t('Depends on','前置編號');
  deps.value=after ? (after.join(',')||'0') : '';
  card.append(name,skill,deps);
  list.append(card);
}
step(t('Plan','規劃'),'plan');
step(t('Implement','實作'),'code');
step(t('Review','審查'),'review');
$('add').onclick = () => step();
let pendingFlow;
$('builder').onsubmit = async e => {
  e.preventDefault();
  $('launch').disabled = true;
  const steps = Array.from($('steps').children, card => {
    const [name,skill,deps] = card.querySelectorAll('input');
    const raw=deps.value.trim();
    const after=raw==='0'?[]:raw?raw.split(/[,\s]+/).map(Number):undefined;
    return { title:name.value, tags:skill.value.split(/[,\s]+/).filter(Boolean),after };
  });
  try {
    const body=JSON.stringify({channel:$('channel').value, steps,auto:$('auto-route').checked,budget:$('budget').value ? Number($('budget').value):undefined});
    if (pendingFlow?.body!==body) pendingFlow={body,key:Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')};
    const res = await fetch('/api/admin/workflows', {
      method:'POST',headers:{'content-type':'application/json','x-admin-token':$('token').value,'Idempotency-Key':pendingFlow.key},
      body,signal:AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error();
    pendingFlow=null;
    $('result').textContent = t('Started · see Task Wall','已啟動，請查看任務牆');
    $('token').value = '';
    load();
  } catch { $('result').textContent = t('Check token and input. If disconnected, retry unchanged on this page.','請檢查權杖與輸入。若斷線，可在本頁重試相同內容。'); }
  finally { $('launch').disabled = false; }
};
const feed = window.EventSource && new EventSource('/api/events');
if (feed) {
  feed.onmessage = () => { $('live').textContent = '● LIVE'; if (!document.hidden) load(); };
  feed.onerror = () => { $('live').textContent = t('Reconnecting','重新連線中'); };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); },30000);
load();
