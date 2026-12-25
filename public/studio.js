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

function inspect(id) {
  $('coat').value=String(wardrobe(id));
  selected = id;
  const bot = bots.find(b => b.id === id);
  $('detail').textContent = bot ? [bot.name, status(bot.status), bot.taskTitle || bot.id].join(' · ') :
    t('No agents on this floor','此樓層暫無成員');
  for (const el of $('team').children) el.setAttribute('aria-pressed', String(el.dataset.id === id));
  room?.highlight(id);
}
function floor() {
  const offset = Number($('floor').value) * size;
  const group = bots.slice(offset,offset + size);
  room?.update(group.map(b=>({...b,coat:wardrobe(b.id)})));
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
  const flows = new Map();
  for (const s of data.flows) {
    if (!flows.has(s.flow)) {
      const bar = node('div','#'+s.channel);
      bar.className = 'flow';
      flows.set(s.flow,bar);
    }
    const item = node('span',s.title+' · '+status(s.status || 'queued')+(s.owner ? ' · '+s.owner : ''));
    item.className = s.status || 'queued';
    const bar = flows.get(s.flow);
    if (bar.children.length) bar.insertBefore(document.createTextNode(' → '),bar.firstChild.nextSibling);
    bar.insertBefore(item,bar.firstChild.nextSibling);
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
function step(title='',tags='') {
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
  card.append(name,skill);
  list.append(card);
}
step(t('Plan','規劃'),'plan');
step(t('Implement','實作'),'code');
step(t('Review','審查'),'review');
$('add').onclick = () => step();
$('builder').onsubmit = async e => {
  e.preventDefault();
  $('launch').disabled = true;
  const steps = Array.from($('steps').children, card => {
    const [name,skill] = card.querySelectorAll('input');
    return { title:name.value, tags:skill.value.split(/[,\s]+/).filter(Boolean) };
  });
  try {
    const res = await fetch('/api/admin/workflows', {
      method:'POST',headers:{'content-type':'application/json','x-admin-token':$('token').value},
      body:JSON.stringify({channel:$('channel').value, steps}),
    });
    if (!res.ok) throw Error();
    $('result').textContent = t('Started · see Task Wall','已啟動，請查看任務牆');
    $('token').value = '';
    load();
  } catch { $('result').textContent = t('Check token, titles and tags','請確認權杖、標題與標籤'); }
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
