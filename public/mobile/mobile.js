const $=id=>document.getElementById(id);
let en=localStorage.getItem('mobile-lang')==='en';
const t=(zh,english)=>en?english:zh;
document.documentElement.lang=en?'en':'zh-Hant';
if(en){
  document.querySelectorAll('[data-en]').forEach(n=>n.textContent=n.dataset.en);
  $('language').textContent='繁中';
}
$('language').onclick=()=>{localStorage.setItem('mobile-lang',en?'zh':'en');location.reload();};
let token='',generation=0,sub,publicKey;
const supported='serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{$('push').disabled=true;});
$('push').disabled=!supported;
function signOut(){
  generation++;
  token='';
  $('key').value='';
  $('login').hidden=false;
  $('home').hidden=true;
  for(const id of ['issued','tasks','users','activity','summary','last','workspace','agents','approvals','notice']) $(id).replaceChildren();
  $('create').reset();
  $('invite').reset();
}
async function api(path,body,method=body?'POST':'GET'){
  const res=await fetch('/api/'+path,{method,headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
  if(res.status===401) signOut();
  if(!res.ok) throw Error();
  return res.json();
}
function row(text,...buttons){
  const r=document.createElement('div'),label=document.createElement('div');
  r.className='row';
  label.textContent=text;
  r.append(label,...buttons);
  return r;
}
function action(label,fn){
  const button=document.createElement('button');
  button.textContent=label;
  run(button,async()=>{if(confirm(label+'?')) await fn();});
  return button;
}
function run(button,fn){
  button.onclick=async()=>{
    button.disabled=true;
    try{await fn(); await refresh();}
    catch{fail();}
    finally{button.disabled=false;}
  };
}
function fail(){ $('notice').textContent=t('請確認連線、金鑰及操作權限。','Check your connection, mobile key and permissions.'); }
async function refresh(){
  if(!token)return;
  const id=++generation;
  const data=await api('home');
  if(id!==generation)return;
  const {user,bots,tasks,approvals,paused,workspace,cost}=data;
  publicKey=data.publicKey;
  const edit=user.role!=='viewer';
  $('notice').textContent=user.name+' · '+user.role+' · '+new Date().toLocaleTimeString();
  $('workspace').textContent=workspace;
  $('summary').textContent=bots.length+t(' 位成員',' agents')+' · '+approvals.length+t(' 件待審',' pending')+' · UTC '+(cost===null?'—':'$'+cost.toFixed(4));
  $('login').hidden=true;
  $('home').hidden=false;
  $('pause').hidden=$('create').hidden=!edit;
  $('pause').textContent=paused?t('恢復喚醒','Resume wakes'):t('暫停喚醒','Pause wakes');
  run($('pause'),()=>confirm($('pause').textContent+'?')?api('pause',{paused:!paused}):null);
  $('agents').replaceChildren(...bots.map(b=>row(b.name+' · '+(b.paused?t('已暫停','Paused'):b.lastSeenAt?new Date(b.lastSeenAt).toLocaleString():t('尚未連線','Not seen')),
    ...edit?[action(b.paused?t('恢復','Resume'):t('暫停','Pause'),()=>api('pause',{bot:b.id,paused:!b.paused}))]:[])));
  $('tasks').replaceChildren(...tasks.map(x=>row('#'+x.channel+' · '+x.title+' · '+x.status+' '+(x.owner||''))));
  $('approvals').replaceChildren(...approvals.map(a=>row(a.botId+' · '+a.action+' · '+a.summary,
    ...edit?['approved','rejected'].map(d=>action(d==='approved'?t('批准','Approve'):t('拒絕','Reject'),
      ()=>api('approvals/'+encodeURIComponent(a.id),{decision:d}))):[])));
  if(!approvals.length)$('approvals').textContent=t('目前沒有待審項目','All caught up');
  $('admin').hidden=user.role!=='owner';
  if(user.role==='owner'){
    const accounts=await api('users');
    if(id!==generation)return;
    $('users').replaceChildren(...accounts.users.map(u=>row(u.name+' · '+u.role,
      ...u.role==='owner'?[]:[action(t('撤銷','Revoke'),()=>api('users/'+u.name,undefined,'DELETE'))])));
    $('activity').replaceChildren(...accounts.recent.map(a=>row(a.at+' '+a.username+' '+a.action)));
    $('last').textContent=data.lastBackup||'—';
  }
  if(supported){
    sub=await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    $('push').textContent=sub?t('關閉通知','Disable alerts'):t('啟用通知','Enable alerts');
  }
}
$('login').onsubmit=e=>{e.preventDefault();token=$('key').value.trim();$('key').value='';refresh().catch(fail);};
$('logout').onclick=async()=>{
  if(sub) {
    const current=sub;
    api('push',{endpoint:current.endpoint},'DELETE').catch(()=>{});
    current.unsubscribe().catch(()=>{});
    sub=null;
  }
  signOut();
};
$('refresh').onclick=()=>refresh().catch(fail);
$('create').onsubmit=async e=>{
  e.preventDefault();
  try{await api('tasks',{title:$('title').value,channel:$('channel').value});$('title').value='';await refresh();}catch{fail();}
};
$('invite').onsubmit=async e=>{
  e.preventDefault();
  try{
    const session=token;
    const issued=await api('users',{name:$('name').value,role:$('role').value});
    if(session!==token)return;
    $('issued').textContent=issued.token;
    setTimeout(()=>{if($('issued').textContent===issued.token)$('issued').textContent='';},60000);
    await refresh();
  }catch{fail();}
};
run($('backup'),()=>api('backup',{}));
run($('push'),async()=>{
  if(sub){await api('push',{endpoint:sub.endpoint},'DELETE');await sub.unsubscribe();sub=null;return;}
  if(await Notification.requestPermission()!=='granted')throw Error();
  const reg=await navigator.serviceWorker.ready;
  const key=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const candidate=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  try{await api('push',candidate.toJSON());sub=candidate;}
  catch(e){await candidate.unsubscribe();throw e;}
});
setInterval(()=>{if(token&&!document.hidden)refresh().catch(fail);},15000);
