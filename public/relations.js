// SVG shared by the live office network and memory navigator.
export function drawGraph(host, nodes, links, activate) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 720 380');
  const add = (tag, attrs, parent=svg) => {
    const item = document.createElementNS(svg.namespaceURI,tag);
    for (const [key,v] of Object.entries(attrs)) item.setAttribute(key,v);
    parent.append(item);
    return item;
  };
  const points = new Map(nodes.map(({id},i) => {
    const angle = 2*Math.PI*i/nodes.length - Math.PI/2;
    return [id,[360+260*Math.cos(angle),190+144*Math.sin(angle)]];
  }));
  for (const {from,to,kind} of links) {
    if (!points.has(from) || !points.has(to) || from===to) continue;
    const [x,y]=points.get(from), [u,v]=points.get(to);
    const color = ({handoff:'#ffbd70',wake:'#bda6ff',message:'#69e7bf',alert:'#ff8391'})[kind] || '#76acff';
    const line=add('line',{x1:x,y1:y,x2:u,y2:v,stroke:color,'stroke-width':2,opacity:.72,class:'pulse'});
    add('title',{},line).textContent=from+' → '+to+' · '+kind;
    if(kind!=='friends') add('path',{d:'M-6 -5 L6 0 L-6 5Z',fill:color,transform:'translate('+(x*.34+u*.66)+' '+(y*.34+v*.66)+') rotate('+Math.atan2(v-y,u-x)*180/Math.PI+')'});
  }
  for (const {id,label} of nodes) {
    const [x,y]=points.get(id);
    const g=add('g',{transform:'translate('+x+' '+y+')',tabindex:0,role:'button','aria-label':label});
    add('rect',{x:-66,y:-17,width:132,height:34,rx:14,fill:'#182a40',stroke:'#6692bf'},g);
    add('title',{},g).textContent=label;
    add('text',{'text-anchor':'middle',y:5,fill:'#edf5ff','font-size':14},g).textContent=Array.from(label).slice(0,11).join('');
    g.onclick=()=>activate(id);
    g.onkeydown=e=>{ if(e.key==='Enter'||e.key===' '){e.preventDefault(); activate(id);} };
  }
  host.replaceChildren(svg);
}
