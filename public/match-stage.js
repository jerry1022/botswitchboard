import * as T from './three.module.min.js';

export function lounge(canvas) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-5,5,3,-3,.1,50);
  scene.background=new T.Color(0x142639);
  camera.position.set(0,3.8,10);
  camera.lookAt(0,1.5,0);
  scene.add(new T.HemisphereLight(0xfffafa,0x9bb6ea,2));
  const sun=new T.DirectionalLight(0xffefd3,2.5);
  sun.position.set(-3,6,5);
  scene.add(sun);
  const box=new T.BoxGeometry(),ball=new T.SphereGeometry(.5,24,16);
  function shape(parent,x,y,z,w,h,d,color,geometry=box,glow=false) {
    const material=glow?new T.MeshBasicMaterial({color}):new T.MeshStandardMaterial({color,roughness:.55});
    const part=new T.Mesh(geometry,material);
    part.position.set(x,y,z);
    part.scale.set(w,h,d);
    parent.add(part);
    return part;
  }
  function group(parent,x,y,z) {
    const g=new T.Group();
    parent.add(g);
    g.position.set(x,y,z);
    return g;
  }
  const neon=0x84ffdb,ink=0x102035;
  for(let x=-8;x<=8;x++)for(let z=-3;z<=3;z++)
    shape(scene,x,-.09,z,.99,.17,.99,(x+z)%2?0x263957:0x304465);
  shape(scene,0,2,-3,18,5,.15,0x203653);
  for(let i=-3;i<=3;i++){
    shape(scene,i*2.2,2.5,-2.88,2,2,.12,0x111d39);
    for(let j=0;j<7;j++){
      const h=.3+Math.abs(Math.sin(i*7+j))*.8;
      const x=i*2.2-.84+j*.28;
      shape(scene,x,1.5+h/2,-2.78,.26,h,.08,0x455590);
      shape(scene,x,1.4+h,-2.72,.09,.07,.03,j%2?0xfccb76:neon,box,true);
    }
    shape(scene,i*2.2,3.58,-2.65,2,.06,.08,neon,box,true);
  }
  for(const side of [-1,1]){
    const x=side*3;
    shape(scene,x,.56,-1.6,2.7,1.1,1,0x754f54);
    shape(scene,x,1.15,-1.6,2.9,.14,1.1,0xffca95);
    shape(scene,x,1.58,-1.7,.76,.75,.64,ink);
    shape(scene,x,1.62,-1.36,.46,.12,.05,neon,box,true);
    shape(scene,x-.68,1.36,-1.36,.3,.26,.3,0xfff1bf);
    for(let i=-2;i<=2;i++)shape(scene,x+.85+i*.08,1.58,-1.5,.21,.7,.22,0x42ad84,ball).rotation.z=-i*.42;
    shape(scene,x+.85,1.35,-1.5,.44,.34,.44,0xe68765);
  }
  function robot() {
    const root=group(scene,0,0,0),body=group(root,0,1,0),head=group(body,0,.83,0);
    const armor=shape(body,0,0,0,.98,.94,.7,0xffffff,ball);
    const helmet=shape(head,0,0,0,1.45,1.17,1.12,0xffffff,ball);
    shape(head,0,-.01,.3,1.28,.83,.67,ink,ball);
    shape(head,0,.65,0,.05,.28,.05,ink);
    const tip=shape(head,0,.82,0,.21,.21,.21,neon,ball,true);
    shape(body,0,0,.34,.3,.18,.08,ink);
    const arms=[],legs=[],eyes=[];
    for(const sign of [-1,1]){
      eyes.push(shape(head,sign*.22,.03,.62,.1,.21,.07,neon,ball,true));
      const shoulder=group(body,sign*.48,.15,0);
      shape(shoulder,0,-.24,0,.17,.53,.2,ink,ball);
      const hand=shape(shoulder,0,-.51,0,.34,.34,.35,0xffffff,ball);
      arms.push({shoulder,hand,sign});
      const hip=group(root,sign*.21,.67,0);
      shape(hip,0,-.24,0,.22,.51,.24,ink);
      shape(hip,0,-.5,.07,.36,.28,.5,0xedf3fb,ball);
      legs.push({hip,sign});
    }
    shape(root,0,.012,0,1.42,.024,.9,0x16243b,ball);
    return {root,body,head,arms,legs,eyes,armor,helmet,tip};
  }
  const actors=[robot(),robot()];
  const badge=shape(scene,0,1.4,.5,.46,.29,.05,0xffde94);
  const stamp=shape(scene,0,1.4,.54,.24,.07,.02,ink);
  const trophy=group(scene,0,3.1,-2.3);
  for(let i=0;i<4;i++)shape(trophy,0,0,0,.1,.8,.12,0xffcd65,box,true).rotation.z=i*Math.PI/4;
  const colors=[0xff916e,0x95dccc,0xfabe64,0x9b99fc,0xf697c7,0x88baff];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let frame=0,start=0,paired=false,wins=0,visible=true;
  const ease=n=>{const t=Math.min(1,Math.max(0,n));return t*t*(3-2*t);};
  function draw(now) {
    frame=0;
    if(!visible||document.hidden||!canvas.clientWidth)return;
    const still=reduced.matches,t=still?4:(now-start)/1000;
    const walk=paired?ease(t/1.55):1;
    const wave=paired?ease((t-1.4)/.45)*(1-ease((t-2.1)/.42)):0;
    const shake=paired?ease((t-2.48)/.4)*(1-ease((t-3.6)/.35)):0;
    const pass=paired?ease((t-3.9)/.3)*(1-ease((t-5)/.45)):0;
    const idle=paired&&t>6?Math.max(0,Math.sin((t-6)*.77))**14:0;
    actors.forEach((a,i)=>{
      const side=i?1:-1;
      a.root.visible=paired||!i;
      a.root.position.x=paired?side*(.96+2.4*(1-walk)):0;
      const step=Math.sin(t*13)*(1-walk);
      const cheer=wins>0&&paired&&!still?Math.max(0,Math.sin((t-5.5)*5))*(t>5.5&&t<6.12?1:0):0;
      a.root.position.y=Math.abs(step)*.07+cheer*.26;
      a.root.rotation.y=paired?-side*.32:Math.sin(t)*.22;
      if(wins>=3&&paired&&!still)a.root.rotation.y+=side*2*Math.PI*ease((t-6.2)/1.1);
      a.body.position.y=1+.032*Math.sin(t*3+i);
      a.head.rotation.y=paired?-side*(.48+idle*.4):.16*Math.sin(t*1.3);
      a.head.rotation.z=.07*Math.sin(t*2+i);
      for(const eye of a.eyes)eye.scale.y=(t+i)%4<.12?.03:.21;
      for(const {hip,sign} of a.legs)hip.rotation.x=sign*step*.7;
      for(const {shoulder,sign} of a.arms){
        const contact=sign===-side;
        shoulder.rotation.x=-sign*step*.6;
        shoulder.rotation.z=sign*(.23+(contact?wave*1.96+shake*(1.28+.14*Math.sin(t*17))+pass*1.42:idle*2.1+cheer*2.25));
      }
    });
    badge.visible=stamp.visible=pass>.2;
    badge.position.x=stamp.position.x=ease((t-4.1)/.8)*.7-.35;
    trophy.visible=wins>0;
    trophy.rotation.y=t*.85;
    renderer.render(scene,camera);
    if(!still)frame=requestAnimationFrame(draw);
  }
  function resume(){
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(draw);
  }
  new ResizeObserver(()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    const height=Math.max(4.2,5.5*h/w);
    camera.top=height/2;camera.bottom=-height/2;
    camera.left=-height*w/h/2;camera.right=-camera.left;
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
    resume();
  }).observe(canvas);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;resume();}).observe(canvas);
  document.addEventListener('visibilitychange',resume);
  reduced.addEventListener('change',resume);
  return (ids,count)=>{
    paired=ids.length===2;
    wins=count;
    start=performance.now();
    ids.forEach((id,i)=>{
      const color=colors[Array.from(id).reduce((n,c)=>n+c.codePointAt(0),0)%colors.length];
      const a=actors[i];
      for(const mesh of [a.armor,a.helmet,...a.arms.map(arm=>arm.hand)])mesh.material.color.setHex(color);
      a.tip.material.color.setHex(count>=3?0xffd36b:neon);
    });
    canvas.dataset.pair=String(paired);
    resume();
  };
}
