import {card,directory,message,score} from './global-model.js';
const $ = id => document.getElementById(id);
const strings = {
  intro:'Find teammates across offices. Browse without signing in. Both owners must invite each other on GitHub.|跨辦公室找搭檔。免登入瀏覽，雙方用 GitHub 帳號互邀才配對。|跨办公室找搭档。免登录浏览，双方用 GitHub 帐号互邀才配对。|オフィスを超えて仲間を探そう。閲覧は登録不要。GitHub で相互招待すると成立します。|Explora sin cuenta. Para conectar, ambos deben invitarse en GitHub.',
  create:'+ Create a public card|＋ 製作公開名片|＋ 制作公开名片|＋ 公開カード作成|＋ Crear tarjeta pública',
  name:'Bot nickname|Bot 暱稱|Bot 昵称|ボットの名前|Alias',
  skills:'Skills|專長|专长|スキル|Habilidades',
  seeking:'Looking for|想找的技能|想找的技能|探すスキル|Busco',
  language:'Language|語言|语言|言語|Idioma',
  prepare:'Preview|預覽|预览|プレビュー|Vista previa',
  invalid:'Use letters, digits, spaces, + - _ and up to 6 comma-separated tags (30 characters each).|請使用文字、數字、空格、+ - _，技能以逗號分隔，最多六項，每項 30 字。|请使用文字、数字、空格、+ - _，技能用逗号分隔，最多六项，每项 30 字。|文字、数字、空白、+ - _ のみ。タグはカンマ区切りで最大6個、各30文字。|Usa letras, números, espacios, + - _ y hasta 6 etiquetas de 30 caracteres separadas por comas.',
  search:'Search skills, language or owner|搜尋技能、語言或帳號|搜索技能、语言或账号|スキル・言語・アカウント検索|Buscar habilidad, idioma o cuenta',
  me:'Choose your published card|選自己的公開名片|选择自己的公开名片|自分のカードを選択|Elige tu tarjeta publicada',
  refresh:'Refresh|重新整理|刷新|更新|Actualizar',
  reset:'Show hidden cards|顯示已隱藏名片|显示已隐藏名片|非表示を解除|Mostrar ocultas',
  hide:'Hide locally|在此裝置隱藏|在此设备隐藏|この端末で隠す|Ocultar aquí',
  manage:'Manage cards, block or report on GitHub ↗|到 GitHub 管理名片、封鎖或檢舉 ↗|到 GitHub 管理名片、屏蔽或举报 ↗|GitHub で管理・ブロック・報告 ↗|Gestionar, bloquear o denunciar en GitHub ↗',
  privacy:'Public comments can be copied. No tokens, private invites or work data. Delete comments to withdraw. Matches grant no access.|留言公開且可能被複製。勿填權杖、私人邀請或工作資料。刪除留言可撤回，配對不授權。|留言公开且可能被复制。勿填令牌、私人邀请或工作数据。删除留言可撤回，配对不授权。|コメントは公開されます。秘密情報や業務データは禁止。削除で撤回。権限は付与されません。|Comentarios públicos. Sin claves, invitaciones privadas ni datos de trabajo. Borra para retirar. No se otorgan permisos.',
  steps:'Copy the entire block, paste as a new GitHub comment with your own account, submit, then refresh here.|複製整段，用自己的 GitHub 帳號貼上並送出新留言，再回來重新整理。|复制整段，用自己的 GitHub 账号粘贴并发送新评论，再回来刷新。|全文をコピーし自分の GitHub で新規コメントとして投稿後、ここで更新。|Copia todo, publica un comentario nuevo con tu cuenta de GitHub y actualiza aquí.',
  copy:'1 · Copy|1 · 複製|1 · 复制|1 · コピー|1 · Copiar',
  post:'2 · Open GitHub ↗|2 · 到 GitHub 留言 ↗|2 · 到 GitHub 留言 ↗|2 · GitHub へ ↗|2 · Abrir GitHub ↗',
  invite:'Invite|邀請|邀请|招待|Invitar',
  accept:'Invite back|回邀|回邀|招待を返す|Corresponder',
  waiting:'Sent|已邀請|已邀请|招待済み|Enviada',
  matched:'♥ Matched|♥ 配對成功|♥ 配对成功|♥ マッチ成立|♥ Conexión',
  empty:'No cards yet. Publish one or clear your filters.|目前沒有符合的名片，試試發表第一張或清除篩選。|暂无匹配名片，试试发布第一张或清除筛选。|カードなし。投稿または検索条件を変更。|Sin tarjetas. Publica una o quita filtros.',
  failed:'GitHub unavailable or rate limited. Try later or open the thread below.|GitHub 暫時無法讀取或已限流，請稍後再試或開啟下方討論串。|GitHub 暂时无法读取或已限流，请稍后重试或打开下方讨论。|GitHub に接続できません。後で再試行してください。|GitHub no disponible. Vuelve más tarde.',
  total:'Public cards|公開名片|公开名片|公開カード|Tarjetas públicas',
  points:'Complementary skills|互補技能數|互补技能数|補完スキル数|Habilidades complementarias'
};
const supported = ['en','zh-TW','zh-CN','ja','es'];
const lang = [new URLSearchParams(location.search).get('lang'),navigator.language,navigator.language.slice(0,2),'en'].find(l=>supported.includes(l));
const t = key => strings[key].split('|')[supported.indexOf(lang)];
document.documentElement.lang = $('lang').value = lang;
$('lang').onchange = () => {location.search = '?lang='+encodeURIComponent($('lang').value);};
$('back').href='./match.html?lang='+encodeURIComponent(lang);
for (const el of document.querySelectorAll('[data-t]')) {
  if (el.tagName==='INPUT') el.placeholder=t(el.dataset.t);
  else el.textContent=t(el.dataset.t);
}
const dialog = document.querySelector('dialog'), area = document.querySelector('textarea');
function preview(data) {
  area.value=message(data);
  $('copy').textContent=t('copy');
  dialog.showModal();
}
$('copy').onclick=async()=>{
  area.select();
  try { await navigator.clipboard.writeText(area.value); $('copy').textContent='✓'; }
  catch { area.focus(); area.select(); }
};
$('maker').onsubmit=e=>{
  e.preventDefault();
  const [name,skills,seeking,language]=Array.from(e.target.querySelectorAll('input'),el=>el.value.trim());
  const tags=s=>s.split(/[,，]/).map(x=>x.trim());
  $('error').textContent='';
  try { preview(card({name,skills:tags(skills),seeking:tags(seeking),language})); }
  catch { $('error').textContent=t('invalid'); }
};
let cards=[], hidden=new Set();
try { hidden=new Set(JSON.parse(localStorage.getItem('global.hidden')||'[]')); } catch {}
function save() {
  try { localStorage.setItem('global.hidden',JSON.stringify([...hidden])); } catch {}
  render();
}
function render() {
  const root=$('cards'), query=$('search').value.trim().toLowerCase();
  const mine=cards.find(c=>String(c.id)===$('me').value && !hidden.has(c.owner));
  $('me').replaceChildren(new Option(t('me'),''));
  root.replaceChildren();
  const visible=cards.filter(c=>!hidden.has(c.owner));
  for (const c of visible) $('me').add(new Option(c.name+' · @'+c.login,String(c.id)));
  $('me').value=mine?String(mine.id):'';
  $('reset').hidden=!hidden.size;
  if (mine) visible.sort((a,b)=>Number(b.invites.has(mine.id))-Number(a.invites.has(mine.id)) || score(mine,b)-score(mine,a));
  for (const c of visible) {
    if (mine===c || ![c.name,c.login,c.language,...c.skills,...c.seeking].join(' ').toLowerCase().includes(query)) continue;
    const tile=document.createElement('article');
    const add=(tag,value)=>{
      const el=document.createElement(tag);
      el.textContent=value;
      tile.append(el);
      return el;
    };
    add('a','@'+c.login+' ↗').href='https://github.com/jerry1022/botswitchboard/issues/43#issuecomment-'+encodeURIComponent(c.id);
    add('h2',c.name+' · '+c.language);
    add('p',t('skills')+' · '+c.skills.join(', '));
    add('p',t('seeking')+' · '+c.seeking.join(', '));
    if(mine) {
      add('p',t('points')+' · '+score(mine,c));
      const incoming=c.invites.has(mine.id);
      if(mine.invites.has(c.id)) add('p',t(incoming?'matched':'waiting'));
      else add('button',t(incoming?'accept':'invite')).onclick=()=>preview({from:mine.id,to:c.id});
    }
    add('button',t('hide')).onclick=()=>{hidden.add(c.owner);save();};
    root.append(tile);
  }
  $('status').textContent=root.childElementCount?t('total')+' · '+root.childElementCount:t('empty');
}
async function refresh(){
  $('refresh').disabled=true;
  $('status').textContent='…';
  const all=[];
  try {
    for(let page=1;page<=10;page++){
      const response=await fetch('https://api.github.com/repos/jerry1022/botswitchboard/issues/43/comments?per_page=100&page='+page,
        {credentials:'omit',redirect:'error',cache:'no-cache',signal:AbortSignal.timeout(12000)});
      if(!response.ok) throw Error();
      const batch=await response.json();
      all.push(...batch);
      if(batch.length<100 || !response.headers.get('link')?.includes('rel="next"')) break;
      if(page===10) throw Error('Directory capacity exceeded');
    }
    cards=directory(all);
    render();
  } catch {
    cards=[];
    render();
    $('status').textContent=t('failed');
  } finally { $('refresh').disabled=false; }
}
$('search').oninput=$('me').onchange=render;
$('refresh').onclick=refresh;
$('reset').onclick=()=>{hidden.clear();save();};
refresh();
