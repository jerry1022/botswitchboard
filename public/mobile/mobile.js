const $=id=>document.getElementById(id);
const translations = {
  "ja": {
    "Take over and hold (external work may continue)": "引き継いで保留（外部処理は継続する場合があります）",

    "Handoff preview": "引き継ぎプレビュー",
    "Channel read/write verified": "チャンネルの読み書き権限を確認済み",
    "Active tasks": "進行中のタスク",
    "Excluded by channel permissions": "チャンネル権限不足で除外",
    "Matching skills": "一致するスキル",
    "Verify skills": "要確認のスキル",
    "No progress recorded. Check for duplicate work.": "進捗記録なし。二重作業に注意してください。",
    "No next step. Confirm scope before transfer.": "次の手順なし。引き継ぎ前に範囲を確認してください。",
    "Wakes paused": "呼び出し停止中",
    "Budget exhausted": "予算切れ",
    "No eligible agent": "引き継ぎ可能な担当者なし",
    "Check external access and stop duplicate work first.": "外部権限を確認し、重複作業を止めてください。",

    "Status changed. Review the latest data.": "状態が変わりました。最新情報を確認してください。",
    "Check your connection, mobile key and permissions.": "接続、モバイルキー、権限を確認してください。",
    "agents": "エージェント",
    "pending": "保留中",
    "Resume wakes": "呼び出しを再開",
    "Pause wakes": "呼び出しを停止",
    "Paused": "停止中",
    "Not seen": "未接続",
    "Resume": "再開",
    "Pause": "一時停止",
    "Recovered": "復旧済み",
    "· avg": "· 平均",
    "min": "分",
    "Cost unknown": "費用不明",
    "Est. or partial": "推定値または一部のみ",
    "On hold": "保留中",
    "min idle": "分間更新なし",
    "Next": "次の手順",
    "Ask": "応援を依頼",
    "Transfer to": "引き継ぎ先",
    "Hold task": "タスクを保留",
    "No stalled tasks": "停滞中のタスクはありません",
    "Approve": "承認",
    "Reject": "却下",
    "All caught up": "すべて確認済み",
    "Changes": "変更点",
    "Approved": "承認済み",
    "Pending": "確認待ち",
    "Revoke": "取り消す",
    "Draft task": "タスクの下書き",
    "· Inactive": "· 無効",
    "Disable alerts": "通知をオフ",
    "Enable alerts": "通知をオン",
    "Check Task Wall. Retry unchanged input on this page if unconfirmed.": "タスクボードを確認してください。未確認の場合は入力を変えずにこのページで再試行してください。",
    "Remote console": "モバイル操作パネル",
    "Use your personal mobile key. It stays in memory until you reload or sign out.": "個人用モバイルキーを使います。再読み込みまたはログアウトまでメモリ内にのみ保持されます。",
    "Connect": "接続",
    "Sign out": "ログアウト",
    "Refresh": "更新",
    "Enable notifications": "通知を許可",
    "Task rescue": "タスクの救援",
    "No update for 30 minutes. A hold blocks task updates and auto-transfer. External work may continue.": "30分間更新がありません。保留すると更新と自動引き継ぎが止まります。外部での作業は続く場合があります。",
    "Waiting for review": "レビュー待ち",
    "Task Wall": "タスクボード",
    "Post": "投稿",
    "Agents": "エージェント",
    "Accounts & backup": "アカウントとバックアップ",
    "Client reviews": "クライアントレビュー",
    "Anyone with the private link may review this version once within seven days. Share only client-ready material.": "非公開リンクを知っている人は7日以内にこの版を1回レビューできます。提出可能な資料のみ共有してください。",
    "Create private link": "非公開リンクを作成",
    "Viewer": "閲覧者",
    "Operator": "担当者",
    "Create account": "アカウントを作成",
    "Back up now": "今すぐバックアップ",
    "Recent activity": "最近のアクティビティ"
  },
  "es": {
    "Take over and hold (external work may continue)": "Tomar control y pausar (el trabajo externo puede continuar)",

    "Handoff preview": "Vista previa del traspaso",
    "Channel read/write verified": "Lectura y escritura del canal verificadas",
    "Active tasks": "Tareas activas",
    "Excluded by channel permissions": "Exclusiones por permisos del canal",
    "Matching skills": "Habilidades coincidentes",
    "Verify skills": "Habilidades por comprobar",
    "No progress recorded. Check for duplicate work.": "Sin progreso registrado. Comprueba si se duplicaría el trabajo.",
    "No next step. Confirm scope before transfer.": "Falta el siguiente paso. Confirma el alcance antes de transferir.",
    "Wakes paused": "Activaciones en pausa",
    "Budget exhausted": "Presupuesto agotado",
    "No eligible agent": "Sin agentes disponibles",
    "Check external access and stop duplicate work first.": "Verifica el acceso externo y evita duplicar trabajo.",

    "Status changed. Review the latest data.": "Cambió el estado. Revisa los datos actuales.",
    "Check your connection, mobile key and permissions.": "Comprueba la conexión, la clave móvil y los permisos.",
    "agents": "agentes",
    "pending": "pendientes",
    "Resume wakes": "Reanudar activaciones",
    "Pause wakes": "Pausar activaciones",
    "Paused": "En pausa",
    "Not seen": "Sin conexión previa",
    "Resume": "Reanudar",
    "Pause": "Pausar",
    "Recovered": "Recuperadas",
    "· avg": "· media",
    "min": "min",
    "Cost unknown": "Coste desconocido",
    "Est. or partial": "Estimación o datos parciales",
    "On hold": "En espera",
    "min idle": "min sin cambios",
    "Next": "Siguiente paso",
    "Ask": "Pedir ayuda a",
    "Transfer to": "Transferir a",
    "Hold task": "Suspender tarea",
    "No stalled tasks": "No hay tareas atascadas",
    "Approve": "Aprobar",
    "Reject": "Rechazar",
    "All caught up": "Todo al día",
    "Changes": "Cambios",
    "Approved": "Aprobado",
    "Pending": "Pendiente",
    "Revoke": "Revocar",
    "Draft task": "Borrador de tarea",
    "· Inactive": "· Inactivo",
    "Disable alerts": "Desactivar avisos",
    "Enable alerts": "Activar avisos",
    "Check Task Wall. Retry unchanged input on this page if unconfirmed.": "Revisa el tablero. Si no se confirmó, vuelve a intentarlo aquí sin cambiar los datos.",
    "Remote console": "Consola móvil",
    "Use your personal mobile key. It stays in memory until you reload or sign out.": "Usa tu clave móvil personal. Solo se conserva en memoria hasta que recargues la página o cierres sesión.",
    "Connect": "Conectar",
    "Sign out": "Cerrar sesión",
    "Refresh": "Actualizar",
    "Enable notifications": "Activar notificaciones",
    "Task rescue": "Recuperar tareas",
    "No update for 30 minutes. A hold blocks task updates and auto-transfer. External work may continue.": "Sin cambios durante 30 minutos. Suspender bloquea las actualizaciones y el traspaso automático. El trabajo externo puede continuar.",
    "Waiting for review": "Pendiente de revisión",
    "Task Wall": "Tablero de tareas",
    "Post": "Publicar",
    "Agents": "Agentes",
    "Accounts & backup": "Cuentas y copias de seguridad",
    "Client reviews": "Revisiones de clientes",
    "Anyone with the private link may review this version once within seven days. Share only client-ready material.": "Quien tenga el enlace privado podrá revisar esta versión una vez en siete días. Comparte solo material listo para el cliente.",
    "Create private link": "Crear enlace privado",
    "Viewer": "Lector",
    "Operator": "Operador",
    "Create account": "Crear cuenta",
    "Back up now": "Crear copia ahora",
    "Recent activity": "Actividad reciente"
  },
  "zh-CN": {
    "Take over and hold (external work may continue)": "接管并保留进度（外部工作可能继续）",

    "Handoff preview": "交接预演",
    "Channel read/write verified": "已确认频道读写权限",
    "Active tasks": "进行中的任务",
    "Excluded by channel permissions": "因频道权限不足被排除",
    "Matching skills": "匹配的技能",
    "Verify skills": "待确认技能",
    "No progress recorded. Check for duplicate work.": "缺少进度，请先确认是否已完成部分工作。",
    "No next step. Confirm scope before transfer.": "缺少下一步，转交前请确认范围。",
    "Wakes paused": "唤醒已暂停",
    "Budget exhausted": "预算已用尽",
    "No eligible agent": "没有合适的接手者",
    "Check external access and stop duplicate work first.": "请先确认外部权限并避免重复执行。",

    "Status changed. Review the latest data.": "状态已变更，请检查最新数据。",
    "Check your connection, mobile key and permissions.": "请确认连接、密钥及操作权限。",
    "agents": "位成员",
    "pending": "件待审",
    "Resume wakes": "恢复唤醒",
    "Pause wakes": "暂停唤醒",
    "Paused": "已暂停",
    "Not seen": "尚未连接",
    "Resume": "恢复回报",
    "Pause": "暂停",
    "Recovered": "已恢复",
    "· avg": "件 · 平均",
    "min": "分钟",
    "Cost unknown": "未回报费用",
    "Est. or partial": "估算或部分",
    "On hold": "已暂停",
    "min idle": "分钟未更新",
    "Next": "下一步",
    "Ask": "请好友协助",
    "Transfer to": "转交",
    "Hold task": "暂停这件任务",
    "No stalled tasks": "目前没有卡关任务",
    "Approve": "批准",
    "Reject": "拒绝",
    "All caught up": "目前没有待审项目",
    "Changes": "退回修改",
    "Approved": "已核准",
    "Pending": "待审",
    "Revoke": "撤销",
    "Draft task": "带入任务",
    "· Inactive": "· 已失效",
    "Disable alerts": "关闭通知",
    "Enable alerts": "激活通知",
    "Check Task Wall. Retry unchanged input on this page if unconfirmed.": "未确认结果。请检查任务墙，未确认时可在本页重试原内容。",
    "Remote console": "手机指挥中心",
    "Use your personal mobile key. It stays in memory until you reload or sign out.": "请使用个人手机密钥。刷新或注销后即清除。",
    "Connect": "连接",
    "Sign out": "注销",
    "Refresh": "更新",
    "Enable notifications": "激活通知",
    "Task rescue": "卡关救援",
    "No update for 30 minutes. A hold blocks task updates and auto-transfer. External work may continue.": "30 分钟未更新。暂停会阻挡任务回报和自动转派，外部工作可能继续。",
    "Waiting for review": "等待审批",
    "Task Wall": "任务墙",
    "Post": "创建任务",
    "Agents": "团队成员",
    "Accounts & backup": "帐号与备份",
    "Client reviews": "客户验收",
    "Anyone with the private link may review this version once within seven days. Share only client-ready material.": "持有链接者可在七天内决定一次。只填可交付的内容，勿加入内部信息。",
    "Create private link": "创建专用链接",
    "Viewer": "唯读",
    "Operator": "操作员",
    "Create account": "创建帐号",
    "Back up now": "立即备份",
    "Recent activity": "操作记录"
  }
};
const picker = $('language');
const storageKey = 'mobile-lang';
let saved;
try { saved = localStorage.getItem(storageKey); } catch { /* private mode */ }
const valid = value => Array.from(picker.options).some(option => option.value === value);
const requested = new URLSearchParams(location.search).get('lang');
let locale = valid(requested) ? requested : valid(saved) ? saved : 'zh-TW';
function t(tw, english) {
  if (locale === 'zh-TW') return tw;
  const key = english.trim();
  return english.replace(key, translations[locale]?.[key] ?? key);
}
function applyLanguage() {
  picker.value = locale;
  document.documentElement.lang = locale === 'zh-TW' ? 'zh-Hant' : locale;
  document.querySelectorAll('[data-en]').forEach(node => {
    node.dataset.zh ??= node.textContent;
    node.textContent = t(node.dataset.zh, node.dataset.en);
  });
  $('key').placeholder = { 'zh-TW':'手機金鑰', 'zh-CN':'手机密钥', ja:'モバイルキー', es:'Clave móvil' }[locale] || 'Mobile key';
}
applyLanguage();
picker.onchange = () => {
  locale = picker.value;
  try { localStorage.setItem(storageKey, locale); } catch { /* private mode */ }
  const url = new URL(location.href);
  url.searchParams.set('lang', locale);
  history.replaceState(null, '', url);
  applyLanguage();
  if (token) refresh().catch(fail);
};
let token='',generation=0,sub,publicKey;
const supported='serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{$('push').disabled=true;});
$('push').disabled=!supported;
function signOut(){
  generation++;
  $('pull-view').replaceChildren();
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
function previewLines(card) {
  const p=card.preview;
  const lines=['#'+card.channel, t('因頻道權限不足排除','Excluded by channel permissions')+' · '+p.denied];
  if (p.blocked) {
    lines.push({paused:t('喚醒已暫停','Wakes paused'),budget:t('預算已用盡','Budget exhausted'),
      unavailable:t('無合適接手者','No eligible agent')}[p.blocked]);
    return lines;
  }
  lines.unshift(card.owner+' → '+card.replacement);
  lines.push(t('已確認頻道讀寫權限','Channel read/write verified'),
    t('進行中的任務','Active tasks')+' · '+p.load);
  if(p.matched.length)lines.push(t('符合技能','Matching skills')+' · '+p.matched.join(', '));
  if(p.missing.length)lines.push(t('待確認技能','Verify skills')+' · '+p.missing.join(', '));
  lines.push(card.progress||t('缺少進度，請先確認是否有重複工作。','No progress recorded. Check for duplicate work.'),
    card.next?t('下一步 ','Next ')+card.next:t('缺少下一步，轉交前請確認範圍。','No next step. Confirm scope before transfer.'),
    t('請先確認外部權限並避免重複執行。','Check external access and stop duplicate work first.'));
  return lines;
}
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
    const opened=new Set(Array.from($('rescues').querySelectorAll('details[open]'),el=>el.dataset.revision));
    $('rescues').replaceChildren(...cards.map(c=>{
      const card=document.createElement('article');
      const title=document.createElement('b');
      title.textContent=c.title+' · '+c.owner;
      const info=document.createElement('p');
      const price=c.usd==null?t('未回報費用','Cost unknown'):(c.uncertain?t('估算或部分 ','Est. or partial '):'')+'$'+c.usd.toFixed(4);
      info.textContent=[c.held?t('已暫停','On hold'):c.minutes+t(' 分鐘未更新',' min idle'),price,c.progress,
        c.next?t('下一步 ','Next ')+c.next:''].filter(Boolean).join(' · ');
      card.append(title,info);
      const preview=c.preview?previewLines(c):[];
      if(preview.length){
        const details=document.createElement('details');
        details.dataset.revision=String(c.revision);
        details.open=opened.has(details.dataset.revision);
        const summary=document.createElement('summary');
        summary.textContent=t('交接預演','Handoff preview');
        details.append(summary);
        for(const line of preview){
          const p=document.createElement('p');
          p.textContent=line;
          details.append(p);
        }
        card.append(details);
      }
      const add=(label,actionName,target)=>{
        const button=document.createElement('button');
        button.textContent=label;
        run(button,()=>confirm([label+'?',c.title+' · '+c.owner,...(actionName==='transfer'?preview:[])].join('\n'))?api('rescue/'+encodeURIComponent(c.id),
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
  $('tasks').replaceChildren(...tasks.map(x=>row('#'+x.channel+' · '+x.title+' · '+x.status+' '+(x.owner||''),
    ...user.role==='owner'&&['claimed','in_progress'].includes(x.status)&&!data.rescue?.cards.some(c=>c.id===x.id&&c.held)?
      [action(t('接管並保留進度（外部工作可能繼續）','Take over and hold (external work may continue)'),()=>api('takeover/'+x.id,{revision:x.revision}))]:[])));
  $('approvals').replaceChildren(...approvals.map(a=>row(a.botId+' · '+a.action+' · '+a.summary,
    ...edit?['approved','rejected'].map(d=>action(d==='approved'?t('批准','Approve'):t('拒絕','Reject'),
      ()=>api('approvals/'+encodeURIComponent(a.id),{decision:d}))):[])));
  if(!approvals.length)$('approvals').textContent=t('目前沒有待審項目','All caught up');
  $('pull-panel').hidden=!data.reviews;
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
$('pull-form').onsubmit=async e=>{
  e.preventDefault();
  const view=$('pull-view'),path='pull/'+$('pull-id').value,session=token;
  view.replaceChildren();
  try{
    const pr=await api(path);
    if(session!==token||!token)return;
    const title=document.createElement('h3');
    title.textContent=pr.repo+' · '+pr.title+' · '+pr.head.slice(0,10);
    view.append(title);
    for(const [label,url] of [['GitHub ↗',pr.url],[t('網站預覽','Site preview')+' ↗',pr.preview]]){
      if(!url)continue;
      const link=document.createElement('a');link.href=url;link.textContent=label;link.rel='noopener noreferrer';link.target='_blank';
      view.append(link,document.createElement('br'));
    }
    for(const file of pr.files){
      const box=document.createElement('details'),label=document.createElement('summary'),patch=document.createElement('pre');
      label.textContent=file.name;patch.textContent=file.patch||'—';box.append(label,patch);view.append(box);
    }
    if(pr.complete)view.append(action(t('核准 PR','Approve PR')+' '+pr.repo+' #'+path.split('/')[1]+' · '+pr.head.slice(0,10),async()=>{
      await api(path,{head:pr.head,base:pr.base,repo:pr.repo,approve:true});
      view.textContent='✓ '+pr.head;
    }));
    else view.append(document.createTextNode(t('部分差異未顯示，請到 GitHub 檢查','Partial diff. Review on GitHub.')));
  }catch{view.textContent=t('無法取得 PR','PR unavailable');}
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
