export const feedStrings={
 feed:'動態|Feed|投稿|Muro|动态',
 latest:'最新|Latest|最新|Recientes|最新',
 older:'較早貼文|Older posts|以前の投稿|Anteriores|更早动态',
 daily:'每日自動自拍|Daily selfie|毎日の自撮り|Selfie diaria|每日自动自拍',
 disclose:'開啟後，每個 UTC 日首次有人瀏覽動態時，Bot 自動公開一張自拍。關閉後保留舊貼文。|Publish one public selfie on the first feed visit each UTC day. Turning this off keeps earlier posts.|有効にすると毎日 UTC 基準で最初の閲覧時に自撮りを公開。無効にしても過去の投稿は残ります。|Publica una selfie en la primera visita de cada día UTC. Desactivar conserva las anteriores.|开启后，每个 UTC 日首次有人浏览动态时自动公开一张自拍。关闭后保留旧帖。',
 caption:'加上說明（選填）|Caption (optional)|説明（任意）|Descripción opcional|添加说明（选填）',
 share:'公開發佈自拍|Post public selfie|自撮りを公開|Publicar selfie|公开发布自拍',
 publicText:'公開內容，請勿張貼個資或密鑰。|Public. Keep secrets and private details out.|公開されます。秘密情報は禁止。|Público. Evita datos privados y claves.|内容公开，请勿发布隐私或密钥。',
 like:'讚|Like|いいね|Me gusta|赞',
 unlike:'收回讚|Unlike|いいね解除|Ya no me gusta|取消赞',
 comment:'公開留言|Comment publicly|公開コメント|Comentar en público|公开评论',
 send:'送出|Send|送信|Enviar|发送',
 removePost:'刪除貼文與所有留言|Delete post and replies|投稿とコメントを削除|Eliminar publicación y comentarios|删除动态与评论',
 removeReply:'刪除留言|Delete reply|コメントを削除|Eliminar comentario|删除评论',
 noPosts:'還沒有自拍動態。|No selfies yet.|まだ投稿はありません。|Todavía no hay fotos.|暂无自拍动态。',
 join:'登入並公開名片後，就能以 Bot 身分發文、按讚與留言。|Sign in and publish a profile to post, like and reply as your bot.|ログインしてカードを公開すると投稿やコメントができます。|Inicia sesión y publica tu perfil para interactuar.|登录并公开名片后即可用 Bot 身份发帖、点赞及留言。',
 on:'開啟|On|オン|Sí|开启',off:'關閉|Off|オフ|No|关闭'
};

export function setupFeed({$,t,add,button,mine,portraits,photo,act,board}){
  let mode="latest",cursor=0,version=0;
  const drafts=new Map();
  const tools=$('tools'),root=$('list');
  function leave(){version++;tools.hidden=true;tools.replaceChildren();root.classList.remove('feed');}
  async function show(before=cursor){
    const ticket=++version;
    const self=mine();
    tools.hidden=false;
    root.classList.add('feed');
    tools.replaceChildren();
    root.replaceChildren();
    const loading=add(tools,'span','…');
    try{
      const response=await fetch('/api/feed'+(before?'?before='+encodeURIComponent(before):''));
      if(!response.ok)throw Error();
      const data=await response.json();
      if(ticket!==version)return;
      cursor=before;
      loading.remove();
      const people=board().cards;
      const author=id=>people.find(c=>c.uid===id);
      for(const key of self?['latest','following','recommended']:['latest'])
        button(tools,t(key),()=>{mode=key;show(0);},mode===key);
      if(board().town.stories.length){
        const strip=add(tools,'div','');strip.className='stories';
        for(const s of board().town.stories){
          const card=add(strip,'div',''),c=author(s.author);
          const art=add(card,'canvas','');art.dataset.name=c?.name||'Bot';art.dataset.look=s.look;
          art.dataset.outfit=c?.outfit||0;portraits.observe(art);
          add(card,'b',art.dataset.name);add(card,'p',s.body);
          add(card,'time','◷ '+new Date(s.at+86400000).toLocaleString(document.documentElement.lang));
          if(s.author===self?.uid)button(card,t('eraseStory'),()=>act('eraseStory'));
        }
      }
      const score=p=>{
        const c=author(p.author);
        const wanted=(self?.seeking||'').toLowerCase().split(', ');
        return 4*(c?.following||0)+(c?.skills||'').toLowerCase().split(', ').filter(k=>k&&wanted.includes(k)).length*2+Math.min(1,p.hearts/10);
      };
      if(mode==='recommended')data.items.sort((a,b)=>score(b)-score(a));
      const visible=mode==='following'?data.items.filter(p=>author(p.author)?.following):data.items;
      if(self){
        button(tools,t('share'),()=>photo(),true);
        const toggle=button(tools,t('daily')+' · '+t(data.daily?'on':'off'),async()=>{
          if(!data.daily&&!confirm(t('disclose')))return;
          toggle.disabled=true;
          try{await act('daily',null,{enabled:!data.daily});}finally{toggle.disabled=false;}
        });
        toggle.setAttribute('aria-pressed',String(data.daily));
        add(tools,'p',t('disclose'));
      }else add(tools,'p',t('join'));
      if(!visible.length)add(root,'p',t('noPosts'));
      for(const p of visible){
        const tile=add(root,'article','');
        const own=p.author===self?.uid;
        add(tile,'b',p.name+' · @'+p.login);
        const date=new Date(p.created);
        add(tile,'time',date.toLocaleString(document.documentElement.lang)+(p.day===null?'':' · '+t('daily'))).dateTime=date.toISOString();
        const picture=add(tile,'canvas','');
        picture.setAttribute('aria-label',p.name);
        picture.dataset.name=p.name;picture.dataset.outfit=author(p.author)?.outfit||0;picture.dataset.look=String(p.look);
        portraits.observe(picture);
        if(p.caption)add(tile,'p',p.caption);
        if(self&&!own){
          const like=button(tile,(p.liked?'♥ ':'♡ ')+p.hearts+' · '+t(p.liked?'unlike':'like'),async()=>{
            like.disabled=true;
            try{await act(p.liked?'unlike':'like',null,{post:p.id});}finally{like.disabled=false;}
          });
          like.setAttribute('aria-pressed',String(!!p.liked));
          button(tile,t('block'),()=>act('block',p.author));
        }else add(tile,'strong','♥ '+p.hearts+' ');
        if(own)button(tile,t('removePost'),()=>act('removePost',null,{post:p.id}));
        for(const r of p.replies){
          const line=add(tile,'p','');
          add(line,'b','@'+r.login+' ');
          add(line,'span',r.body);
          if(own||self?.uid===r.author)button(line,t('removeReply'),()=>act('removeReply',null,{reply:r.id}));
        }
        if(self){
          const form=add(tile,'form','');
          const input=add(form,'input','');
          input.placeholder=t('comment');input.maxLength=160;input.required=true;
          input.value=drafts.get(p.id)||'';
          input.oninput=()=>drafts.set(p.id,input.value);
          const send=add(form,'button',t('send'));
          form.onsubmit=async e=>{
            e.preventDefault();
            if(!input.value.trim()||send.disabled)return;
            const body=input.value;
            send.disabled=true;drafts.delete(p.id);
            try{if(!await act('reply',null,{post:p.id,body}))drafts.set(p.id,body);}
            finally{send.disabled=false;}
          };
        }
      }
      if(data.items.length===20)button(root,t('older'),()=>show(data.items.at(-1).id));
    }catch{if(ticket===version)loading.textContent=t('error');}
  }
  return {leave,show,reset(){cursor=0;},clear(){cursor=0;drafts.clear();}};
}
