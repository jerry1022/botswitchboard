import * as T from './three.module.min.js';

export function createLoft(canvas, select) {
  const renderer = new T.WebGLRenderer({canvas,antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.6));
  const scene = new T.Scene();
  scene.background = new T.Color(0x0b1528);
  const camera = new T.OrthographicCamera(-10,10,8,-8,0.1,100);
  scene.add(new T.HemisphereLight(0xfff9f4,0x8da8ff,1.8));
  const sun = new T.DirectionalLight(0xffedcd,2.2);
  sun.position.set(5,12,7);
  scene.add(sun);
  const fill = new T.DirectionalLight(0x76adff,1.5);
  fill.position.set(-8,4,-6);
  scene.add(fill);
  const cube = new T.BoxGeometry();
  const mats = new Map();
  function box(parent,x,y,z,w,h,d,color,lit=false) {
    const key = String(color) + lit;
    if (!mats.has(key)) mats.set(key,lit ? new T.MeshBasicMaterial({color}) : new T.MeshStandardMaterial({color}));
    const mesh = new T.Mesh(cube,mats.get(key));
    mesh.position.set(x,y,z);
    mesh.scale.set(w,h,d);
    parent.add(mesh);
    return mesh;
  }
  const base = new T.Group();
  scene.add(base);
  box(base,0,-.31,0,16,.54,10,0x283957);
  box(base,0,-.39,0,16.03,.055,10.03,0x53e0cb,true);
  for (let i=0;i<8;i++) for (let j=0;j<5;j++)
    box(base,i*2-7,0,j*2-4,1.98,.08,1.98,(i+j)%2 ? 0x586a87 : 0x51617d);
  box(base,0,1.7,-4.92,16,3.4,.16,0x263651);
  box(base,-7.92,1.7,0,.16,3.4,10,0x354866);
  for (let i=0;i<7;i++) {
    const x = i*2.15-6.5;
    box(base,x,1.98,-4.79,2,2.3,.08,0x091533);
    for (let j=0;j<5;j++) {
      const h=.45+((7*i+3*j)%9)/6;
      box(base,x-.78+j*.39,.84+h/2,-4.72,.35,h,.06,0x324e83);
      box(base,x-.78+j*.39,.68+h,-4.67,.14,.08,.03,j%2 ? 0x8fdcff : 0xffc785,true);
    }
  }
  box(base,0,3.35,-4.78,15.8,.09,.09,0x80cfff,true);
  for (const z of [-3,0,3]) {
    box(base,-7.78,2.35,z,.1,1.25,2.1,0x172539);
    for (let j=0;j<4;j++) box(base,-7.69,2.7-.23*j,z-.4+j*.11,.07,.09,.5+j*.22,0x77ebce,true);
  }
  function plant(x,z) {
    box(base,x,.36,z,.65,.7,.65,0xffb57c);
    for (let j=-1;j<2;j++) box(base,x+j*.23,1.07,z,.28,j ? .8:1.35,.46,j ? 0x39b490:0x86d683).rotation.z=-j*.32;
  }
  plant(-7.1,4.2); plant(7.25,-4); plant(-7.1,-4); plant(7.25,4.2);
  const pads = [], hit = [], ray = new T.Raycaster();
  const palette = [0x9873ff,0x199f8c,0xda7658,0x4888d5];
  for (let i=0;i<8;i++) {
    const desk = new T.Group();
    desk.position.set((i%4-1.5)*3.5,0,i<4 ? -2.42 : 2.03);
    scene.add(desk);
    const rug = box(desk,0,.055,.24,3.08,.04,3.25,0x273955);
    box(desk,0,.95,0,2.65,.15,1.22,0xc79878);
    for (const x of [-1.13,1.13]) box(desk,x,.49,0,.15,.9,1,0x25334a);
    box(desk,0,1.24,-.25,.15,.44,.14,0x28344a);
    box(desk,0,1.65,-.27,1.42,.9,.12,0x152038);
    box(desk,0,1.65,-.19,1.29,.78,.04,0x203657);
    for (let j=0;j<4;j++) box(desk,-.38+j*.09,1.89-j*.15,-.15,.33+j*.16,.05,.02,j%2 ? 0xffbb87:0x67e7cf,true);
    box(desk,0,1.05,.37,1.03,.05,.32,0x334668);
    const mug=new T.Group();
    desk.add(mug);
    mug.position.set(1,1.2,0);
    box(mug,0,0,0,.3,.34,.3,0xffcc77);
    box(mug,0,.18,0,.23,.02,.23,0x593628);
    box(mug,.2,0,0,.11,.18,.07,0xffcc77);
    const steam=[0,1,2].map(j=>box(mug,(j-1)*.09,.37,0,.035,.14,.035,0xf0fafb,true));
    box(desk,0,.66,1.16,1,.19,.85,0x152038);
    box(desk,0,.38,1.16,.18,.6,.18,0x152038);
    box(desk,0,1,1.54,1,.72,.14,0x30415d);
    const person = new T.Group();
    desk.add(person);
    const shirt=box(person,0,1.13,1.06,.74,.78,.55,palette[i%4]);
    const legs=[];
    for (const side of [-1,1]) {
      const leg=new T.Group();
      person.add(leg);
      leg.position.set(side*.23,.8,1.05);
      const thigh=box(leg,0,-.13,-.3,.27,.28,.65,0x293358);
      const shin=box(leg,0,-.43,-.54,.27,.55,.27,0x293358);
      const foot=box(leg,0,-.65,-.66,.31,.19,.47,0x1b2439);
      legs.push({leg,thigh,shin,foot});
    }
    const skin = [0xe8aa7b,0x9b644e,0xffcb9f][i%3];
    box(person,0,1.83,1,.78,.75,.75,skin);
    box(person,0,2.2,1,.86,.27,.84,0x35283e);
    box(person,0,1.95,1.32,.84,.42,.21,0x35283e);
    const arms = [-1,1].map(sign => {
      box(person,sign*.4,1.95,1,.11,.32,.26,palette[i%4]);
      box(person,sign*.43,1.28,.85,.21,.28,.51,palette[i%4]);
      return box(person,sign*.4,1.18,.54,.21,.2,.31,skin);
    });
    const lamp = box(person,0,2.76,1,.23,.23,.23,0x69e7bf,true);
    lamp.rotation.z = .78;
    const target = new T.Mesh(cube,new T.MeshBasicMaterial({visible:false}));
    target.position.set(0,1.3,.48);
    target.scale.set(2.8,2.6,2.8);
    target.userData.index = i;
    desk.add(target);
    hit.push(target);
    pads.push({desk,rug,mug,steam,person,lamp,arms,shirt,legs,target,walk:0,identity:null});
  }
  // The room and furniture never move. Batch them by material.
  const batches = new Map();
  scene.updateMatrixWorld(true);
  for (const parent of [base,...pads.map(p => p.desk)]) {
    for (const obj of [...parent.children]) {
      if (!obj.isMesh || !obj.material.visible || pads.some(p => p.rug === obj)) continue;
      if (!batches.has(obj.material)) batches.set(obj.material,[]);
      batches.get(obj.material).push(obj.matrixWorld.clone());
      parent.remove(obj);
    }
  }
  for (const [material, matrices] of batches) {
    const group = new T.InstancedMesh(cube,material,matrices.length);
    matrices.forEach((matrix,i) => group.setMatrixAt(i,matrix));
    scene.add(group);
  }
  const colors = {working:0x69e7bf,waiting:0xffb349,paused:0xff8484,online:0x8ac3ff,idle:0xb69bff,offline:0x748197};
  let group = [], yaw, pitch, zoom, start, frame, last = 0, dirty = true;
  function reset() { dirty = true; yaw = .46; pitch = .61; zoom = 1; }
  reset();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const line = new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xffcd78}));
  const packet = box(scene,0,0,0,.28,.28,.28,0xffcd78,true);
  line.visible = packet.visible = false;
  scene.add(line);
  let curve, began = 0;
  function trace(from,to) {
    const a = group.findIndex(b => b.id === from);
    const b = group.findIndex(bot => bot.id === to);
    dirty = true;
    curve = null;
    line.visible = packet.visible = false;
    if (b < 0) return;
    const end = pads[b].desk.position.clone().add(new T.Vector3(0,3.23,1));
    packet.position.copy(end);
    packet.visible = true;
    if (a < 0 || a === b) return;
    const origin = pads[a].desk.position.clone().add(new T.Vector3(0,3.23,1));
    const mid = origin.clone().lerp(end,.5);
    mid.y += 3;
    curve = new T.QuadraticBezierCurve3(origin,mid,end);
    line.geometry.setFromPoints(curve.getPoints(32));
    line.geometry.computeBoundingSphere();
    line.visible = true;
    began = performance.now();
  }
  // A single selected desk can have at most seven same-floor peers.
  const bonds=Array.from({length:7},()=>{
    const path=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({transparent:true}));
    const bead=new T.Mesh(new T.OctahedronGeometry(.17),new T.MeshBasicMaterial({color:0x78ffdc}));
    path.visible=bead.visible=false;
    scene.add(path,bead);
    return {path,bead,arc:null};
  });
  function connect(id,links){
    dirty=true;
    const from=group.findIndex(b=>b.id===id);
    const peers=links.filter(l=>group.some(b=>b.id===l.peer));
    bonds.forEach((bond,i)=>{
      const {path,bead}=bond,link=peers[i];
      path.visible=bead.visible=false;
      if(from<0||!link)return;
      const to=group.findIndex(b=>b.id===link.peer);
      const anchor=j=>pads[j].desk.position.clone().add(new T.Vector3(0,3.05,1));
      const a=anchor(from),b=anchor(to),mid=a.clone().lerp(b,.5);
      mid.y+=1.7+a.distanceTo(b)*.28;
      bond.arc=new T.QuadraticBezierCurve3(a,mid,b);
      path.geometry.setFromPoints(bond.arc.getPoints(32));
      path.geometry.computeBoundingSphere();
      path.material.color.setHex(link.live?0x66ffcf:link.affinity?0xffaecc:0x9fb9ff);
      path.material.opacity=link.live?1:.42+link.affinity*.004;
      path.visible=true;
      bead.visible=link.live;
      bond.arc.getPoint(.5,bead.position);
    });
    canvas.dataset.liveLinks=String(peers.filter(p=>p.live).length);
  }
  const center=new T.Vector3(0,.9,0);
  const aim=center.clone();
  let closeup=false, inView=true;
  const observer=new IntersectionObserver(entries=>{inView=entries[0].isIntersecting; dirty=true;});
  observer.observe(canvas);
  function stroll(pad,i,now,dt) {
    const bot=group[i];
    if(!bot) return;
    if(bot.coffee)pad.steam.forEach((s,j)=>{
      s.position.y=.34+j*.06+(reduced.matches?0:.075*Math.sin(now*.003+j));
    });
    const idle=bot.status==='idle' || bot.status==='online';
    const go=idle && !reduced.matches && (now+i*3200)%24000<10800;
    pad.walk=T.MathUtils.clamp(pad.walk+(go?dt:-dt)/3200,0,1);
    const f=pad.walk, standing=Math.min(1,f*9);
    const step=f>0 && f<1 ? Math.sin(now*.012)*standing : 0;
    const sign=i%2 ? -1:1;
    const x=sign*(Math.min(1,Math.max(0,(f-.1)*3))*1.05-Math.max(0,f-.7)*6);
    const z=Math.max(0,Math.min(1,(f-.43)*3.8))*1.24;
    pad.person.rotation.y=standing*sign*(f<.43 ? -1.57 : f<.7 ? 3.14 : 1.57);
    pad.person.position.set(x-Math.sin(pad.person.rotation.y),.04*standing+.04*Math.abs(step),z+1-Math.cos(pad.person.rotation.y));
    pad.target.position.set(x,1.3,z+1);
    pad.legs.forEach(({leg,thigh,shin,foot},j)=>{
      leg.rotation.x=step*(j?-.44:.44);
      thigh.rotation.x=-standing*Math.PI/2;
      thigh.position.set(0,-.13-standing*.14,-.3*(1-standing));
      shin.position.z=-.54*(1-standing);
      foot.position.z=shin.position.z-.12;
    });
    pad.arms.forEach((arm,j)=>{
      arm.position.y=1.18-.18*standing+(bot.status==='working' && !reduced.matches ? .06*Math.sin(now*.018+j*Math.PI) : 0);
      arm.position.z=.54+standing*.27+step*(j?-.22:.22);
    });
    pad.lamp.rotation.y=bot.status==='waiting' && !reduced.matches ? now*.004 : 0;
  }
  function draw(now) {
    frame = requestAnimationFrame(draw);
    if (!inView || document.hidden) return;
    if (curve) {
      const f = reduced.matches ? 1 : T.MathUtils.clamp((now-began)/850,0,1);
      curve.getPoint(f,packet.position);
      packet.rotation.y = f * Math.PI;
      if (f === 1) curve = null;
      dirty = true;
    }
    const moving=center.distanceToSquared(aim)>.0001;
    const active=moving || (!reduced.matches && bonds.some(b=>b.bead.visible)) || pads.some(p=>p.walk>0) || (!reduced.matches && group.some(bot=>['working','idle','online','waiting'].includes(bot.status)));
    if (document.hidden || (!dirty && (!active || now-last < 66))) return;
    const dt=Math.min(100,now-last);
    last = now;
    center.lerp(aim,reduced.matches?1:.2);
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if (!w || !h) return;
    const ratio = w/h;
    const half = Math.max(6.4,10.5/ratio)/zoom;
    camera.left=-half*ratio; camera.right=half*ratio; camera.top=half; camera.bottom=-half;
    camera.position.set(26*Math.sin(yaw)*Math.cos(pitch),26*Math.sin(pitch),26*Math.cos(yaw)*Math.cos(pitch));
    camera.position.add(center);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    pads.forEach((pad,i)=>stroll(pad,i,now,dt));
    for(const {bead,arc} of bonds)if(bead.visible){
      arc.getPoint(reduced.matches?.5:.5+.48*Math.sin(now*.002),bead.position);
    }
    renderer.render(scene,camera);
    dirty = false;
  }
  const resize = new ResizeObserver(() => {
    dirty = true;
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
  });
  resize.observe(canvas);
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); start={x:e.clientX,y:e.clientY,yaw,pitch}; };
  canvas.onpointermove = e => {
    if (!start) return;
    dirty = true;
    yaw=start.yaw-(e.clientX-start.x)*.008;
    pitch=T.MathUtils.clamp(start.pitch+(e.clientY-start.y)*.006,.18,1.48);
  };
  canvas.onpointercancel = () => { start=null; };
  canvas.onpointerup = e => {
    if (!start) return;
    const click = Math.hypot(e.clientX-start.x,e.clientY-start.y)<5;
    start=null;
    if (!click) return;
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera({x:(e.clientX-rect.left)/rect.width*2-1,y:1-(e.clientY-rect.top)/rect.height*2},camera);
    const match = ray.intersectObjects(hit,false)[0];
    const bot=match && group[match.object.userData.index];
    if (bot) select(bot.id);
  };
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    dirty = true;
    zoom=T.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.001),.65,3);
  },{passive:false});
  frame=requestAnimationFrame(draw);
  canvas.addEventListener('webglcontextlost', () => { cancelAnimationFrame(frame); resize.disconnect(); observer.disconnect(); renderer.dispose(); });
  return {
    reset, trace, bonds:connect,
    night(on) {
      scene.background.setHex(on?0x080d20:0x223d57);
      sun.intensity=on?.46:2.2;
      fill.intensity=on?1.9:1.1;
      dirty=true;
    },
    focus(id) {
      const i=group.findIndex(bot=>bot.id===id);
      if(i>=0) {
        aim.copy(pads[i].desk.position).add(new T.Vector3(0,1,.55));
        closeup=true;
        zoom=1.95;
      } else if(closeup) {
        aim.set(0,.9,0);
        closeup=false;
        zoom=1;
      }
      dirty=true;
    },
    update(bots) {
      if (group.length !== bots.length || bots.some((b,i) => group[i]?.id !== b.id)) trace();
      dirty = true;
      group=bots;
      pads.forEach((pad,i) => {
        pad.person.visible=!!bots[i];
        pad.mug.visible=!!bots[i]?.coffee;
        if (!bots[i]) return;
        if(pad.identity!==bots[i].id) pad.walk=0;
        pad.identity=bots[i].id;
        const tone=palette[bots[i].coat-1] || palette[i%4];
        pad.shirt.material=mats.get(String(tone)+'false');
        const color = colors[bots[i].status];
        if (!mats.has(color)) mats.set(color,new T.MeshBasicMaterial({color}));
        pad.lamp.material=mats.get(color);
      });
    },
    highlight(id) {
      dirty = true;
      pads.forEach((pad,i) => pad.rug.material=mats.get(String(group[i] && group[i].id===id ? 0x199f8c : 0x273955)+'false'));
    },
  };
}
