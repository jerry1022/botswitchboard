const $=id=>document.getElementById(id);
const secret=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
$('print').onclick=()=>window.print();
async function load(data){
  try{
    const response=await fetch('/review',{method:data?'POST':'GET',headers:{authorization:'Bearer '+secret,
      'content-type':'application/json'},body:data?JSON.stringify(data):undefined,cache:'no-store'});
    if(response.status===409)return load();
    if(!response.ok)throw Error();
    const item=await response.json();
    $('brand').textContent=item.brand||'交付驗收 / Delivery';
    $('headline').textContent=item.title+' · '+item.version;
    $('content').textContent=item.content;
    $('status').textContent=item.decision?
      (item.decision==='approved'?'已核准 / Approved':'請修改 / Changes requested')+' · '+new Date(item.decided).toLocaleString()+'\n'+item.note:
      '有效期限 / Expires '+new Date(item.expires).toLocaleString();
    $('message').textContent='';
    $('respond').hidden=!!item.decision;
    $('delivery').hidden=false;
  }catch{
    $('delivery').hidden=true;
    $('message').textContent='請重新開啟原連結或向對方索取新連結。 / Reopen the original link or request a new one.';
  }
}
$('respond').onsubmit=async e=>{
  e.preventDefault();
  const decision=e.submitter?.value,note=$('note').value.trim();
  if(!decision)return;
  if(decision==='changes'&&!note){$('note').focus();return;}
  if(confirm(e.submitter.textContent+'?')){ $('respond').hidden=true;await load({decision,note}); }
};
load();
