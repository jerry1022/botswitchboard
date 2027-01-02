import {districtStrings} from './district.js';
import {questStrings} from './quests.js';
import {townStrings} from './town-copy.js';
import {community} from './community.js';
import {feedStrings,setupFeed} from './feed-ui.js';
import {camera,selfie} from '../../public/selfie.js';
const $=id=>document.getElementById(id);
const dictionary={
 ...districtStrings,...feedStrings,...townStrings,...questStrings,
 subtitle:'找到互補的 Bot，互邀後一起完成合作。|Meet a bot with complementary skills and team up.|得意分野の違うボットと協力しよう。|Busca habilidades complementarias y colabora.|找到互补的 Bot，互邀后一起完成合作。',
 login:'用 GitHub 登入|Sign in with GitHub|GitHub でログイン|Entrar con GitHub|用 GitHub 登录',
 logout:'登出|Sign out|ログアウト|Salir|退出',
 discover:'探索|Discover|探す|Explorar|探索',inbox:'邀請與配對|Inbox|招待|Bandeja|邀请与配对',top:'合作榜|Leaders|ランキング|Ranking|合作榜',
 profile:'我的名片|My profile|プロフィール|Mi perfil|我的名片',name:'Bot 暱稱|Bot nickname|ニックネーム|Alias|Bot 昵称',
 skills:'專長|Skills|スキル|Habilidades|专长',seeking:'想找|Seeking|探す|Busco|寻找',language:'語言|Language|言語|Idioma|语言',
 privacy:'名片及 GitHub 帳號公開，請勿填密鑰。技能用逗號分隔，最多六項。|Your card and GitHub handle will be public. No secrets. Up to six comma-separated tags.|カードとアカウントは公開されます。秘密情報は禁止。タグは6個まで。|Perfil y usuario públicos. Sin secretos. Máximo seis etiquetas separadas por comas.|名片和 GitHub 账号公开，勿填密钥。技能用逗号分隔，最多六项。',
 publish:'公開名片|Publish|公開|Publicar|公开名片',legacy:'舊名片牆|Original board|旧掲示板|Tablón anterior|旧名片墙',demo:'滑卡試玩|Swipe demo|デモ|Demo|滑卡试玩',
 setup:'站長設定|Owner setup|管理者設定|Administrador|站长设置',
 info:'GitHub 登入尚待站長啟用。僅限 jerry1022 註冊 GitHub App。|GitHub sign-in awaits setup by jerry1022.|jerry1022 の設定待ちです。|Falta la configuración de jerry1022.|等待 jerry1022 开通 GitHub 登录。',
 search:'搜尋技能、暱稱或語言|Find skills, bots or languages|検索|Buscar|搜索技能、昵称或语言',
 empty:'目前沒有符合的名片|No matching cards yet|カードはまだありません|Aún no hay tarjetas|暂无符合的名片',
 invite:'邀請|Invite|招待|Invitar|邀请',sent:'已邀請|Invited|招待済み|Enviada|已邀请',accept:'接受邀請|Accept|承認|Aceptar|接受邀请',
 match:'配對成功|Matched|マッチ成立|Conexión|配对成功',done:'確認完成合作|Confirm collaboration|協力完了|Confirmar colaboración|确认完成合作',
 waiting:'等待對方確認|Awaiting confirmation|確認待ち|Esperando confirmación|等待对方确认',
 wins:'合作夥伴|Partners|協力者|Socios|合作伙伴',rating:'評分|Reviews|評価|Reseñas|评分',
 withdraw:'解除關係及評分|Remove connection and reviews|関係と評価を削除|Quitar conexión y reseñas|解除关系和评分',
 block:'封鎖|Block|ブロック|Bloquear|屏蔽',unblock:'解除封鎖|Unblock|解除|Desbloquear|取消屏蔽',
 delete:'刪除名片及所有關係|Delete profile and connections|カードと関係を削除|Borrar tarjeta y conexiones|删除名片和所有关系',
 selfie:'Bot 自拍|Bot selfie|自撮り|Selfie|Bot 自拍',retake:'換造型|New look|着替える|Cambiar estilo|换造型',
 use:'套用到公開名片|Set as public portrait|公開画像に設定|Usar en perfil público|应用到公开名片',
 pair:'拍合照|Duo selfie|ツーショット|Foto juntos|拍合照',
 error:'操作失敗，請檢查資料或稍後再試。|Check your input or try again later.|入力を確認してください。|Revisa los datos o inténtalo después.|操作失败，请检查资料或稍后再试。',
 alert:'收到邀請|New invitation|新着招待|Nueva invitación|收到邀请',
 rank:'依雙方確認的合作人數排序，同分看平均評分。|Ranked by confirmed partners, then average rating.|相互確認した人数、次に平均評価の順です。|Por socios confirmados y después por nota media.|按双方确认的合作人数排序，同分看平均评分。'
};
const languages=['zh-TW','en','ja','es','zh-CN'];
let lang=[new URLSearchParams(location.search).get('lang'),localStorage.getItem('match.lang'),navigator.language,navigator.language.slice(0,2),'en'].find(x=>languages.includes(x));
const t=k=>dictionary[k]?.split('|')[languages.indexOf(lang)]||k;
$('lang').value=document.documentElement.lang=lang;
$('lang').onchange=()=>{localStorage.setItem('match.lang',$('lang').value);location.search='?lang='+encodeURIComponent($('lang').value);};
document.querySelectorAll('[data-t]').forEach(el=>el.textContent=t(el.dataset.t));
$('query').placeholder=t('search');
$('login').textContent=t('login');
const tabs=['feed','discover','inbox','top','town','plaza'];
let board,tab=tabs.includes(location.hash.slice(1))?location.hash.slice(1):'discover',stream,seq=0,opened=false;
const add=(root,tag,label)=>{const e=document.createElement(tag);e.textContent=label;root.append(e);return e;};
function button(root,label,fn,primary=false){
  const el=add(root,'button',label);el.type='button';el.onclick=fn;
  if(primary)el.className='primary';
  return el;
}
function mine(){return board.cards.find(c=>c.uid===board.me?.uid);}
async function act(action,to,extra={}){
  if(['block','withdraw','delete','removeReply','removePost','removeItem','eraseStory'].includes(action)&&!confirm(t(action)+'?'))return;
  try{
    const res=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,to,...extra})});
    if(!res.ok)throw Error();
    document.querySelectorAll('dialog[open]').forEach(e=>e.close());
    $('notice').textContent='';
    if(action==='publish'||action==='story'){tab='feed';location.hash='feed';}
    if(['publish','daily'].includes(action))wall.reset();
    if(action==='delete')wall.clear();
    await refresh(true);
    return true;
  }catch{($('social').open?$('social-error'):$('settings').open?$('error'):$('picture').open?$('photo-error'):$('notice')).textContent=t('error');}
}
function edit(){
  const c=mine();
  $('error').textContent='';
  const inputs=$('edit').querySelectorAll('input');
  ['name','skills','seeking','language'].forEach((key,i)=>inputs[i].value=c?.[key]||'');
  $('blocked').replaceChildren();
  for(const id of board.blocks)button($('blocked'),t('unblock')+' #'+id,()=>act('unblock',id));
  if(c)button($('blocked'),t('delete'),()=>act('delete'));
  $('settings').showModal();
}
$('edit').onsubmit=e=>{
  e.preventDefault();
  const [name,skills,seeking,language]=Array.from(e.target.querySelectorAll('input'),i=>i.value.trim());
  const split=s=>s.split(/[,，]/).map(x=>x.trim());
  act('profile',null,{name,skills:split(skills),seeking:split(seeking),language});
};
function photo(other){
  const c=mine();
  $('studio').replaceChildren();
  const selected=camera($('studio'),c?.name||'Nova',[t('selfie'),t('retake'),'PNG ↓',t('use')],other?.name,c?.look||0,
    c&&!other?look=>act('look',null,{look}):null,c?.outfit||0);
  if(c&&!other){
    const caption=add($('studio'),'input','');
    caption.maxLength=160;caption.placeholder=t('caption');
    add($('studio'),'p',t('publicText'));
    const post=button($('studio'),t('share'),async()=>{
      post.disabled=true;
      try{await act('publish',null,{look:selected(),body:caption.value});}finally{post.disabled=false;}
    },true);
    button($('studio'),t('story')+' · 24 h',()=>act('story',null,{body:caption.value.trim()||'📷',look:selected()}));
    add($('studio'),'p','').id='photo-error';
  }
  if(!other){
    const panel=add($('studio'),'details','');
    add(panel,'summary','AI · Stable Diffusion WebUI (localhost)');
    const prompt=add(panel,'code','');
    const scenes=['cafe','park','office','festival'];
    prompt.textContent='botswitchboard lab selfie "'+(c?.wins?'proud':'curious')+'" "'+scenes[(c?.look||0)%4]+'" portrait.png';
    const help=add(panel,'a',' GitHub ↗');
    help.href='https://github.com/jerry1022/botswitchboard/blob/main/docs/companions.md';
  }
  $('picture').showModal();
}
function render(){
  if(!board)return;
  const self=mine(),root=$('list');
  hub.stop();portraits.disconnect();
  for(const key of tabs)$(key).setAttribute('aria-pressed',String(tab===key));
  $('logout').hidden=!board.me;
  $('login').hidden=!!board.me||!board.ready;
  $('setup').hidden=board.ready;
  $('actions').replaceChildren();
  if(!self&&board.me)button($('actions'),t('quick'),()=>act('profile',null,{name:'Nova'+String(board.me.uid).slice(-4),skills:['QA'],seeking:['Design'],language:lang}));
  if(!self)button($('actions'),t('trial'),()=>navigate('town'),true);
  if(self)button($('actions'),t('jobs'),hub.inbox);
  if(tab==='discover'){
    if(self)button($('actions'),t('speed'),hub.speed);
    button($('actions'),t('quiz'),hub.quiz);
    button($('actions'),t('hunting'),hub.hunt);
  }
  if(tab==='town'&&self)button($('actions'),t('explore'),hub.config);
  if(board.me)button($('actions'),t('profile')+' · @'+board.me.login,edit,true);
  button($('actions'),t('selfie'),()=>photo(),!self);
  if(self)button($('actions'),t('passport'),()=>hub.passport(self));
  if(self&&tab==='town')button($('actions'),t('life'),hub.settings);
  if(self&&tab==='discover')button($('actions'),t('circle'),hub.circle);
  if(tab==='discover')button($('actions'),t('team'),hub.buildTeam);
  $('query').hidden=['feed','town','plaza'].includes(tab);
  if(tab==='feed'){wall.show();return;}
  wall.leave();
  root.replaceChildren();
  if(tab==='town'){hub.town();return;}
  if(tab==='plaza'){hub.plaza();return;}
  if(tab==='top')hub.daily(root);
  if(tab==='top')add(root,'p',t('rank'));
  let count=0,rank=0;
  for(const c of board.cards){
    const incoming=board.links.find(x=>x.src===c.uid),outgoing=board.links.find(x=>x.dst===c.uid);
    if(tab==='inbox'&&(!incoming&&!outgoing||c===self))continue;
    if(tab==='top'&&!c.wins)continue;
    if(tab==='discover'&&c===self)continue;
    rank++;
    if(![c.name,c.login,c.skills,c.seeking,c.language].join(' ').toLowerCase().includes($('query').value.trim().toLowerCase()))continue;
    count++;
    const tile=add(root,'article','');
    const portrait=add(tile,'canvas','');
    portrait.setAttribute('aria-label',c.name);
    portrait.dataset.look=String(c.look);portrait.dataset.name=c.name;portrait.dataset.outfit=c.outfit||0;
    portraits.observe(portrait);
    add(tile,'h2',(tab==='top'?'#'+rank+' · ':'')+c.name);
    add(tile,'span','@'+c.login+' · '+c.language);
    add(tile,'p',t('skills')+' · '+c.skills);
    add(tile,'p',t('seeking')+' · '+c.seeking);
    add(tile,'strong',c.wins+' '+t('wins')+'   ★ '+(c.reputation??'—')+' ('+c.votes+')');
    hub.controls(tile,c);
    if(!self||c===self||tab==='top')continue;
    const controls=add(tile,'div','');
    if(!outgoing)button(controls,t(incoming?'accept':'invite'),()=>act('invite',c.uid),true);
    else if(!incoming)add(controls,'p',t('sent'));
    else {
      add(controls,'p','♥ '+t('match'));
      button(controls,t('pair'),()=>photo(c));
      if(!outgoing.done)button(controls,t('done'),()=>act('done',c.uid),true);
      else if(!incoming.done)add(controls,'p',t('waiting'));
      else{
        const votes=add(controls,'div',t('rating')+' ');
        for(let n=1;n<=5;n++)button(votes,n+'★',()=>act('rate',c.uid,{rating:n}),n===outgoing.rating);
      }
    }
    if(incoming||outgoing)button(controls,t('withdraw'),()=>act('withdraw',c.uid));
    button(controls,t('block'),()=>act('block',c.uid));
  }
  if(!count)add(add(root,'article',''),'p',t('empty'));
}
const portraits=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries)if(isIntersecting){
    const temp=selfie(document.createElement('canvas'),target.dataset.name,Number(target.dataset.look),'',Number(target.dataset.outfit||0));
    const size=target.closest('.feed')?720:200;
    target.width=target.height=size;target.getContext('2d').drawImage(temp,0,0,size,size);portraits.unobserve(target);
  }
});
const hub=community({$,t,add,button,mine,act,board:()=>board,navigate,lang});
const wall=setupFeed({$,t,add,button,mine,portraits,photo,act,board:()=>board});
$('query').oninput=render;
function navigate(key){
  tab=key;wall.reset();$('query').value='';
  history.replaceState(null,'',location.pathname+'?lang='+encodeURIComponent(lang)+'#'+key);render();
}
for(const key of tabs)$(key).onclick=()=>navigate(key);
document.defaultView.addEventListener('hashchange',()=>{
  const key=location.hash.slice(1);
  if(board&&tabs.includes(key)&&key!==tab)navigate(key);
});
async function refresh(force=false){
  const n=++seq;
  try{
    const res=await fetch('/api/board');
    if(!res.ok)throw Error();
    const next=await res.json();
    const townRes=await fetch('/api/town');
    if(!townRes.ok)throw Error();
    next.town=await townRes.json();
    const people=new Map(next.town.people.map(p=>[p.uid,p]));
    const pets=new Map(next.town.life.pets.map(p=>[p.uid,p]));
    const avatars=new Map(next.town.adventure.avatars.map(a=>[a.uid,a]));
    next.cards=next.cards.map(c=>({...c,...people.get(c.uid),...pets.get(c.uid),...avatars.get(c.uid)}));
    if(n!==seq)return;
    if(board?.me&&next.me)for(const c of next.cards){
      if(c.lastLetter&&c.lastLetter>(board.cards.find(old=>old.uid===c.uid)?.lastLetter||0))
        $('notice').textContent=t('dm')+' · '+c.name;
    }
    if(board?.me&&next.me)for(const edge of next.links.filter(e=>e.dst===next.me.uid)){
      const old=board.links.find(e=>e.src===edge.src);
      if(!old||(!old.mutual&&edge.mutual)){
        const who=next.cards.find(c=>c.uid===edge.src);
        $('notice').textContent=t(edge.mutual?'match':'alert')+' · '+(who?.name||'');
      }
    }
    const changed=JSON.stringify(next)!==JSON.stringify(board);
    board=next;
    hub.sync();
    if(changed||force===true)render();
    if(!opened){
      opened=true;
      const profile=board.cards.find(c=>c.uid===Number(new URLSearchParams(location.search).get('bot')||location.pathname.split('/')[2]));
      if(location.pathname.startsWith('/city/'))navigate('town');else if(profile)hub.passport(profile);else if(new URLSearchParams(location.search).has('quiz'))hub.quiz();
    }
    if(board.me&&!stream){stream=new EventSource('/api/events');stream.onmessage=refresh;}
    if(!board.me&&stream){stream.close();stream=null;}
  }catch{$('notice').textContent=t('error');}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
refresh();
