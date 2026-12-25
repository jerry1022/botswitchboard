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
  for(const id of ['rescues','recovery','issued','tasks','users','activity','summary','last','workspace','agents','approvals','notice']) $(id).replaceChildren();
  pendingTask=null;
  $('create').reset();
  $('deliver').reset();$('share').textContent='';$('reviews').replaceChildren();
  $('invite').reset();
}
async function api(path,body,method=body?'POST':'GET',key){
  const res=await fetch('/api/'+path,{method,headers:{'Authorization':'Bearer '+token,...(key?{'Idempotency-Key':key}:{}),'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
  if(res.status===401) signOut();
  if(!res.ok)throw Object.assign(Error(),{status:res.status});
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
    catch(error){
      if(error.status===409){
        await refresh().catch(fail);
        $('notice').textContent=t('狀態已變更，請檢查最新資料。','Status changed. Review the latest data.');
      }else fail();
    }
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
  $('rescue').hidden=!data.rescue;
  if(data.rescue){
    const {cards,stats}=data.rescue;
    $('recovery').textContent=stats.recovered?t('已恢復 ','Recovered ')+stats.recovered+t(' 件 · 平均 ',' · avg ')+stats.minutes+t(' 分鐘',' min'):'';
    $('rescues').replaceChildren(...cards.map(c=>{
      const card=document.createElement('article');
      const title=document.createElement('b');
      title.textContent=c.title+' · '+c.owner;
      const info=document.createElement('p');
      const price=c.usd==null?t('未回報費用','Cost unknown'):(c.uncertain?t('估算或部分 ','Est. or partial '):'')+'$'+c.usd.toFixed(4);
      info.textContent=[c.held?t('已暫停','On hold'):c.minutes+t(' 分鐘未更新',' min idle'),price,c.progress,
        c.next?t('下一步 ','Next ')+c.next:''].filter(Boolean).join(' · ');
      card.append(title,info);
      const add=(label,actionName,target)=>{
        const button=document.createElement('button');
        button.textContent=label;
        run(button,()=>confirm(label+'?\n'+c.title+' · '+c.owner)?api('rescue/'+encodeURIComponent(c.id),
          {action:actionName,target,revision:c.revision}):null);
        card.append(button);
      };
      if(c.helper)add(t('請好友協助 ','Ask ')+c.helper,'assist',c.helper);
      if(c.replacement)add(t('轉交 ','Transfer to ')+c.replacement,'transfer',c.replacement);
      if(c.held)add(t('恢復回報','Resume'),'resume');
      else add(t('暫停這件任務','Hold task'),'hold');
      return card;
    }));
    if(!cards.length)$('rescues').textContent=t('目前沒有卡關任務','No stalled tasks');
  }
  $('tasks').replaceChildren(...tasks.map(x=>row('#'+x.channel+' · '+x.title+' · '+x.status+' '+(x.owner||''))));
  $('approvals').replaceChildren(...approvals.map(a=>row(a.botId+' · '+a.action+' · '+a.summary,
    ...edit?['approved','rejected'].map(d=>action(d==='approved'?t('批准','Approve'):t('拒絕','Reject'),
      ()=>api('approvals/'+encodeURIComponent(a.id),{decision:d}))):[])));
  if(!approvals.length)$('approvals').textContent=t('目前沒有待審項目','All caught up');
  $('admin').hidden=user.role!=='owner';
  if(user.role==='owner'){
    const [accounts,items]=await Promise.all([api('users'),api('deliveries')]);
    if(id!==generation)return;
    const expanded=new Set(Array.from($('reviews').querySelectorAll('details[open]'),e=>e.dataset.id));
    $('reviews').replaceChildren(...items.map(item=>{
      const expired=item.revoked||item.expires<=Date.now();
      const status=item.decision==='changes'?t('退回修改','Changes'):item.decision==='approved'?t('已核准','Approved'):t('待審','Pending');
      const buttons=[];
      if(!expired)buttons.push(action(t('撤銷連結','Revoke'),async()=>{
        await api('deliveries/'+item.id,undefined,'DELETE');$('share').textContent='';
      }));
      if(item.decision==='changes')buttons.push(action(t('帶入任務','Draft task'),()=>{
        $('title').value=(item.title+' · '+item.version+' · '+item.note).slice(0,200);
        $('title').focus();
      }));
      const card=document.createElement('details'),label=document.createElement('summary'),body=document.createElement('p');
      label.textContent=item.title+' · '+item.version+' · '+status+(expired?t(' · 已失效',' · Inactive'):'');
      body.textContent=[item.brand,item.content,item.decided?new Date(item.decided).toLocaleString():'',item.note].filter(Boolean).join('\n');
      card.dataset.id=String(item.id);
      card.open=expanded.has(card.dataset.id);
      card.append(label,body,...buttons);
      return card;
    }));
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
let pendingTask;
$('create').onsubmit=async e=>{
  e.preventDefault();
  const button=$('create').querySelector('button'), session=token;
  if(button.disabled)return;
  button.disabled=true;
  const body={title:$('title').value,channel:$('channel').value};
  try{
    if(pendingTask?.body!==JSON.stringify(body)) pendingTask={body:JSON.stringify(body),key:Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')};
    await api('tasks',body,'POST',pendingTask.key);
    if(session!==token)return;
    pendingTask=null;
    if($('title').value===body.title)$('title').value='';
    await refresh();
  }catch{if(session===token)$('notice').textContent=t('未確認結果。請檢查任務牆，未確認時可在本頁重試原內容。','Check Task Wall. Retry unchanged input on this page if unconfirmed.');}finally{button.disabled=false;}
};
$('deliver').onsubmit=async e=>{
  e.preventDefault();
  const session=token,button=$('deliver').querySelector('button');
  button.disabled=true;
  try{
    const item=await api('deliveries',{brand:$('brand').value,title:$('subject').value,version:$('version').value,content:$('content').value});
    if(session!==token)return;
    $('share').textContent=location.origin+'/review.html#'+item.token;
    $('deliver').reset();
    await refresh();
  }catch{fail();}finally{button.disabled=false;}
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
