export function buildTown(root,{rows,resident,mine,add,button,t,passport,navigate,walk,guild,enter},T,RoundedBoxGeometry){
  const places=['park','cafe','office','room','game','event','skill'];
  const sites=[[-6,-4],[0,-5],[6,-4],[-6,0],[-6,4],[0,5],[6,4]];
  const palette=[0x5ee5b0,0xff9268,0x719bfa,0xb998ff,0xff689a,0xffca54,0x56d9e5];
  const users=rows.length?rows.slice().sort((a,b)=>Number(b.uid===resident?.uid)*3-Number(a.uid===resident?.uid)*3+Number(b.uid===mine?.uid)-Number(a.uid===mine?.uid)||Number(b.shared)-Number(a.shared)||Number(b.friend)-Number(a.friend)).slice(0,10):
    ['Ivy','Atlas','Mochi','Luna','Pepper'].map((name,i)=>({name,look:i}));
  const host=resident?rows.find(r=>r.uid===resident.uid):null;
  if(!rows.length)add(root,'p',t('tour'));
  if(host)add(root,'h2',host.name+' · '+t('room'));
  const toolbar=add(root,'div',''),canvas=add(root,'canvas',''),bar=add(root,'div',''),info=add(root,'p','');
  canvas.className='world';canvas.setAttribute('aria-label','Bot Town');
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-10,10,8,-8,.1,90);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let night=new Date().getHours()>=18||new Date().getHours()<6,weather=0,wave=0,frame,then=0,elapsed=0;
  let zone=-1,current=new T.Vector3(),target=current.clone(),zoom=1;
  const sky=new T.HemisphereLight(0xfff7ee,0x929bde,2),sun=new T.DirectionalLight(0xffebbf,2);
  sun.position.set(-7,18,9);sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-15,right:15,bottom:-15,top:15});
  sun.shadow.mapSize.set(1024,1024);sun.shadow.bias=-.0004;
  scene.add(sky,sun);
  const materials=new Map(),shapes=new Map(),labels=[];
  function group(parent,x,y,z){
    const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g;
  }
  function piece(parent,x,y,z,w,h,d,color,shape='box'){
    const key=[w,h,d,shape].join('/');
    if(!shapes.has(key))shapes.set(key,shape==='ball'?new T.SphereGeometry(w/2,12,10):
      shape==='cone'?new T.ConeGeometry(w/2,h,8):shape==='disk'?new T.CylinderGeometry(w/2,w/2,h,32):
      RoundedBoxGeometry?new RoundedBoxGeometry(w,h,d,1,Math.min(.12,w/4,h/4,d/4)):new T.BoxGeometry(w,h,d));
    if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({color,roughness:.66}));
    const mesh=new T.Mesh(shapes.get(key),materials.get(color));
    mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  function sign(parent,name,y){
    const tex=document.createElement('canvas');tex.width=384;tex.height=84;
    const ctx=tex.getContext('2d');
    ctx.fillStyle='#142544';ctx.beginPath();ctx.roundRect(0,0,384,84,36);ctx.fill();
    ctx.font='bold 46px system-ui';ctx.fillStyle='white';ctx.textAlign='center';ctx.fillText(name,192,58,340);
    const map=new T.CanvasTexture(tex);map.colorSpace=T.SRGBColorSpace;
    const label=new T.Sprite(new T.SpriteMaterial({map,depthTest:false}));
    label.position.y=y;label.scale.set(2.3,.5,1);label.renderOrder=8;parent.add(label);labels.push(label);
    return label;
  }
  const island=group(scene,0,0,0),flat=group(scene,0,0,0);
  piece(island,0,-.5,0,22,.9,17,0x538995);
  piece(island,0,-.16,0,21.9,.3,16.9,0x89d6bc);
  piece(island,0,.01,0,20,.05,2.6,0xffdda7);
  piece(island,0,.01,0,3,.055,16,0xffdda7);
  piece(island,0,.06,0,9,.12,9,0xf7e5c4,'disk');
  piece(island,0,.17,0,2.8,.25,2.8,0xfef6ea,'disk');
  piece(island,0,.31,0,2.45,.09,2.45,0x40c7ec,'disk');
  const sculpture=group(island,0,1.1,0);
  piece(sculpture,0,0,0,.8,.8,.8,0xffae43).rotation.z=.78;
  function tree(g,x,z){
    piece(g,x,.6,z,.25,1.1,.25,0x784c40);
    piece(g,x,1.3,z,1.26,1.95,1.26,0x19a985,'cone');
    piece(g,x,1.93,z,.97,1.4,.97,0x65c884,'cone');
  }
  for(let i=0;i<10;i++)tree(island,i%2?9.4:-9.4,-6+Math.floor(i/2)*3);
  const buildings=sites.map(([x,z],i)=>{
    const b=group(island,x,0,z);
    if(!i){tree(b,-1,0);tree(b,1,-1);piece(b,0,.4,.7,2,.24,.6,0xac6748);}
    else{
      const h=i===2?2.9:1.65;
      const facade=group(b,0,0,0);facade.rotation.y=Math.atan2(-x,-z);
      piece(facade,0,h/2,0,3.25,h,2.35,0xffeed5);
      piece(facade,0,h,0,3.55,.36,2.65,palette[i]);
      piece(facade,0,.66,1.2,.69,1.3,.1,0x273456);
      for(const side of [-1,1])for(let r=0;r<(i===2?2:1);r++)piece(facade,side,.92+r*1.05,1.21,.67,.7,.12,0xffcb71);
      if(i===1||i===6)for(let j=0;j<7;j++)piece(facade,j*.45-1.35,1.42,1.41,.45,.18,.68,j%2?0xffffff:palette[i]).rotation.x=.24;
      if(i===3)piece(facade,0,h+.49,0,3.8,1.4,3.8,palette[i],'cone');
    }
    sign(b,t(places[i]),i===2?3.7:3.05);
    return b;
  });
  // The skyline grows logarithmically with the selected account's public commits.
  const count=mine?.commits||0;
  if(count){
    const levels=Math.min(12,1+Math.floor(Math.log2(count)));
    for(let i=0;i<levels;i++){
      const h=.8+((i*5+levels)%6)*.55,b=group(island,-8+i*1.4,0,-7.4);
      piece(b,0,h/2,0,1.2,h,1.1,palette[i%7]);
      for(let y=.35;y<h;y+=.5)piece(b,0,y,.56,.74,.2,.06,0xffedab);
    }
    sign(group(island,0,0,-7.4),'GitHub · '+count,4.5);
  }
  if(guild){
    add(root,'h2',guild.name+' · '+t('guild'));
    for(let i=0;i<Math.min(24,guild.members.length);i++){
      const a=i*2.4,r=3.6+(i%3)*.32;
      piece(island,Math.sin(a)*r,.48,Math.cos(a)*r,.54,.55,.54,palette[guild.members[i]%7]);
    }
  }
  const tram=group(island,0,0,0);
  piece(tram,0,.55,0,1.85,.72,.84,0xf9835a);
  piece(tram,0,.93,0,1.75,.12,.94,0xfff6d9);
  for(const x of [-.58,0,.58])for(const side of [-1,1]){
    piece(tram,x,.69,side*.43,.42,.28,.03,0x213958);
    if(x)piece(tram,x,.24,side*.39,.36,.36,.36,0x253245,'ball');
  }
  const stops=[[-8,.85],[0,.85],[8,.85],[0,.85]];
  let ride=false,chase=false;
  const shade=[0x68b598,0x579add,0xf5a9bd,0xffae62,0x857cc2][resident?.room||0];
  piece(flat,0,-.18,0,10,.36,8,0xe2bb90);
  piece(flat,0,1.8,-4,10,3.6,.3,shade);
  piece(flat,-5,1.8,0,.3,3.6,8,shade);
  piece(flat,0,.03,0,5,.05,5,shade,'disk');
  piece(flat,1,2,-3.82,3.2,1.98,.1,0x9ef1fb);
  for(const i of [-1,0,1])piece(flat,1+i*1.51,2,-3.72,.09,2,.12,0xfefefe);
  const furnishings=resident?.furniture??15;
  if(furnishings&1)tree(flat,3.8,-2);
  if(furnishings&2){piece(flat,0,.47,-2.48,3.86,.88,1.4,0xb25d69);piece(flat,0,1.08,-2.95,3.9,1,.45,0xfb8991);}
  if(furnishings&4){piece(flat,-2.75,1,-2.5,.1,2,.1,0x282143);piece(flat,-2.75,2,-2.5,1,.92,1,0xffc53a,'cone');}
  if(furnishings&8)for(let j=0;j<3;j++){
    piece(flat,-4.16,.2+j*.9,-.25,.8,.1,3,0x875647);
    for(let k=0;k<7;k++)piece(flat,-4.13,.57+j*.9,-1.4+k*.36,.49,.64,.28,palette[(k+j)%7]);
  }
  const work=users.filter(u=>u.status==='working');
  const month=new Date().getMonth()+1;
  const season=month===12?'🎄':month===10?'🎃':month<=2?'🏮':'';
  let manual=null,live=new Map();
  const actors=users.map((c,i)=>{
    const g=group(scene,0,.16,0),bot=group(g,0,0,0),color=palette[c.color??((c.look||i)%7)];
    piece(bot,0,.6,0,.65,.63,.48,color);piece(bot,0,1.13,0,.97,.77,.72,0xeef9ff);
    piece(bot,0,1.16,.33,.8,.51,.15,0x152445);
    const arms=[],feet=[];
    for(const side of [-1,1]){
      piece(bot,.165*side,1.2,.41,c.face===2?.17:.08,c.face===2?.05:.18,.05,0x75ffcd);
      const arm=group(bot,.39*side,.8,0);piece(arm,0,-.19,0,.2,.52,.22,color);arms.push(arm);
      feet.push(piece(bot,.19*side,.19,.02,.22,.34,.33,0x273254));
    }
    if(c.hair){
      for(let j=-1;j<=1;j++)piece(bot,j*.28,1.59,0,.35,c.hair===1?.58:.36,.51,palette[(c.hair+2)%7],c.hair===1?'cone':c.hair===2?'ball':'box');
    }
    if(c.gear===1)for(const s of [-1,1])piece(bot,s*.54,1.1,0,.19,.39,.36,0xfbb550);
    if(c.gear===2)piece(bot,0,1.19,.44,.85,.18,.07,0x995ded);
    if(c.gear===3)piece(bot,0,.72,-.35,.61,.68,.36,0xf79566);
    if(c.face)piece(bot,0,1.01,.42,c.face===3?.14:.26,c.face===3?.14:.05,.04,0xff97ae);
    if(c.outfit)piece(bot,0,1.57,0,.83,.28,.8,palette[c.outfit],'disk');
    if(c.invites)sign(g,'⭐',2.6);
    if(season)piece(bot,0,1.81,0,.65,.52,.65,month===10?0xff8e24:0xef415b,'cone');
    if(c.pet){
      const pet=group(g,.73,0,-.34);
      piece(pet,0,.27,0,.53,.5,.5,[0,0xf39842,0xa46f48,0xffffff][c.pet]);
      for(const side of [-1,1]){
        piece(pet,.15*side,.56,0,.15,c.pet===3?.5:.2,.15,0xffbeaa);
        piece(pet,.11*side,.32,.25,.07,.08,.04,0x161a31);
      }
    }
    const label=sign(g,(live.has(c.uid)?'● ':'')+(c.mood||'')+(c.status==='working'?'⚙ ':'')+c.name,1.98);
    return {g,bot,arms,feet,c,label};
  });
  const drops=new Float32Array(240*3);
  for(let i=0;i<drops.length;i++)drops[i]=Math.random()*20-10;
  const rain=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(drops,3)),new T.PointsMaterial({color:0xffffff,size:.09}));
  scene.add(rain);
  function light(){
    scene.background=new T.Color(night?0x151f46:0xb6e3f0);
    sky.intensity=night?.72:1.7;sun.intensity=night?.7:2.1;
    sun.color.set(night?0x9999ff:0xffebbf);
    materials.get(0xffcb71).emissive.set(night?0xffad24:0x301a05);
    rain.visible=!!weather;rain.material.size=weather===1?.07:.15;
  }
  let releaseStick,door;
  function go(i){
    if(i!==-1)ride=false;
    zone=i;flat.visible=i===3;island.visible=!flat.visible;
    const [x,z]=sites[i]||[0,0];target.set(i===3?0:x*.73,0,i===3?0:z*.73);
    if(door)door.textContent='🚪 '+t(places[i<0?2:i]);
    info.textContent=i<0?'Bot Town':t(places[i]);
    if(mine&&!host){
      manual={x:Math.round(x*.73),z:Math.round(z*.73+1),place:i};
      walk?.(manual);
    }
    if(reduced)current.copy(target);
  }
  if(enter)door=button(toolbar,'🚪 '+t('town'),()=>enter(zone<0?2:zone));
  button(toolbar,'Bot Town',()=>go(-1),true);
  places.forEach((key,i)=>button(toolbar,t(key),()=>go(i)));
  if(mine&&!host){
    const pad=add(root,'div','');
    button(pad,'🚌',()=>{ride=!ride;if(zone!==-1)go(-1);});
    button(pad,'🎥',()=>{chase=!chase;});
    const stick=add(pad,'button','🕹');stick.className='stick';stick.type='button';
    let dir=null,loop;
    const steer=e=>{
      const b=stick.getBoundingClientRect(),x=e.clientX-b.left-b.width/2,z=e.clientY-b.top-b.height/2;
      dir=Math.hypot(x,z)<6?null:Math.abs(x)>Math.abs(z)?[Math.sign(x),0]:[0,Math.sign(z)];
    };
    function steerStep(){
      if(!dir)return;
      ride=false;const prev=manual;if(zone!==-1)go(-1);
      manual={x:Math.min(9,Math.max(-9,prev.x+dir[0])),z:Math.min(7,Math.max(-7,prev.z+dir[1])),place:-1};
      walk?.(manual);
    }
    stick.onpointerdown=e=>{stick.setPointerCapture(e.pointerId);steer(e);steerStep();clearInterval(loop);loop=setInterval(steerStep,220);};
    stick.onpointermove=e=>{if(stick.hasPointerCapture(e.pointerId))steer(e);};
    stick.onlostpointercapture=()=>clearInterval(loop);
    releaseStick=()=>clearInterval(loop);
    for(const [icon,dx,dz] of [['←',-1,0],['↑',0,-1],['↓',0,1],['→',1,0]]){
      button(pad,icon,()=>{
        ride=false;const prev=manual;
        if(zone!==-1)go(-1);
        manual={x:Math.min(9,Math.max(-9,prev.x+dx)),z:Math.min(7,Math.max(-7,prev.z+dz)),place:-1};
        walk?.(manual);
      });
    }
  }
  if(season)button(bar,season,()=>{wave=elapsed+6;weather=month===12?2:1;light();});
  button(bar,t('night'),()=>{night=!night;light();});
  button(bar,t('weather'),()=>{weather=(weather+1)%3;light();});
  button(bar,t('wave'),()=>{wave=elapsed+3;});
  button(bar,t('photo'),()=>{
    renderer.render(scene,camera);
    const link=document.createElement('a');link.download='bot-town.png';link.href=canvas.toDataURL();link.click();
  });
  button(bar,t('plaza'),()=>navigate('plaza'));
  let points=0,next=0;
  const play=button(bar,'★ 0',()=>{
    go(4);const wait=performance.now()-next;
    points=wait>=0&&wait<1250?points+1:0;next=performance.now()+800+Math.random()*1600;
  });
  const people=add(root,'div','');
  for(const c of users)if(c.uid)button(people,c.name,()=>passport(c));
  const pointer=new T.Vector2(),ray=new T.Raycaster();
  canvas.onclick=e=>{
    const rect=canvas.getBoundingClientRect();
    pointer.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    ray.setFromCamera(pointer,camera);
    const hit=ray.intersectObjects([...actors.filter(a=>a.g.visible).map(a=>a.g),...(island.visible?buildings:[])],true)[0];
    for(let obj=hit?.object;obj;obj=obj.parent){
      const a=actors.find(a=>a.g===obj);
      if(a){wave=elapsed+2;if(a.c.uid)passport(a.c);break;}
      const index=buildings.indexOf(obj);if(index>=0){go(index);break;}
    }
  };
  function size(){
    const w=canvas.clientWidth||600,h=canvas.clientHeight||430;
    renderer.setSize(w,h,false);
    const r=w/h;camera.right=Math.max(14,10*r);camera.left=-camera.right;
    camera.top=camera.right/r;camera.bottom=-camera.top;camera.updateProjectionMatrix();
  }
  const observer=new ResizeObserver(size);observer.observe(canvas);size();go(host?3:-1);light();
  const holiday=new Date().getMonth()===11;
  if(holiday)for(let i=0;i<16;i++)piece(island,Math.sin(i)*4,.42,Math.cos(i)*4,.36,.36,.36,palette[i%7]);
  function draw(ms){
    frame=requestAnimationFrame(draw);
    if(document.hidden||ms-then<(reduced?400:32))return;
    const dt=Math.min(.1,(ms-then)/1000);then=ms;elapsed+=dt;
    const time=reduced&&!ride?0:elapsed;
    current.lerp(target,1-Math.exp(-dt*6));
    zoom+=((zone===-1?1:zone===3?1.85:2.3)-zoom)*(reduced?1:1-Math.exp(-dt*6));
    camera.zoom=zoom;camera.updateProjectionMatrix();
    const phase=time/3.2%4,segment=Math.floor(phase),frac=phase-segment;
    const from=stops[segment],to=stops[(segment+1)%4];
    tram.position.set(from[0]+(to[0]-from[0])*frac,0,from[1]);
    if(chase&&manual&&zone===-1){
      const {x,z}=ride?tram.position:manual;
      camera.zoom=3.2;camera.updateProjectionMatrix();camera.position.set(x,4.6,z+9);camera.lookAt(x,1,z);
    }else{camera.position.set(current.x+10,18,current.z+24);camera.lookAt(current);}
    sculpture.rotation.y=time;
    const inRoom=zone===3;
    actors.forEach(({g,bot,c,feet,arms,label},i)=>{
      const local=!host||c.uid===host.uid||c.uid===mine?.uid;
      g.visible=!inRoom||local;
      const a=i*2*Math.PI/users.length+time*.22;
      const radius=2.7+.49*Math.sin(time*.6+i);
      let x=Math.sin(a)*radius,z=Math.cos(a)*radius;
      if(inRoom){x=host?(c.uid===host.uid?-1:1):x*.85;z=host?0:z*.45;}
      else if(zone>=0&&i<2){x=target.x+(i?1:-1);z=target.z+1;}
      if(!inRoom&&walk){
        const pos=c.uid===mine?.uid?manual:live.get(c.uid);
        if(pos){x=pos.x;z=pos.z;}
        else if(zone===-1&&c.mood){
          const site=sites[{'😴':3,'📚':6,'☕':1,'🧑‍💻':2,'🥳':5}[c.mood]];
          if(site){x=site[0]*.72+x*.42;z=site[1]*.72+z*.35;}
        }
        if(zone===2&&c.shared){x=target.x+(i%3)-1;z=target.z+2+Math.floor(i/3);}
      }
      const aboard=ride&&c.uid===mine?.uid&&!inRoom;
      if(aboard){x=tram.position.x;z=tram.position.z;}
      g.position.y=aboard?1.02:.16;
      if(!then||reduced||!g.userData.ready){g.position.set(x,.16,z);g.userData.ready=true;}
      const typing=c.status==='working'&&!inRoom&&(zone===-1||zone===2);
      if(typing){const index=work.indexOf(c);x=4+index%4;z=-2+Math.floor(index/4);}
      // Approach destinations via the central street before crossing a building row.
      if(!inRoom&&!typing&&!aboard&&!reduced&&Math.abs(x-g.position.x)>2&&Math.abs(z-g.position.z)>1.5&&Math.abs(g.position.z)>1.1){
        z=0;x=g.position.x;
      }
      const dx=x-g.position.x,dz=z-g.position.z;
      const walking=Math.hypot(dx,dz)>.035;
      g.position.x+=dx*Math.min(1,dt*5);g.position.z+=dz*Math.min(1,dt*5);
      g.rotation.y=walking?Math.atan2(dx,dz):.38;
      label.visible=zone!==-1||users.length<5||i===0;
      const step=Math.sin(time*8)*(walking?.58:0);
      feet[0].rotation.x=step;feet[1].rotation.x=-step;bot.position.y=Math.abs(step)*.09;
      arms[0].rotation.x=typing?-1.2+.3*Math.sin(time*12):-step;
      arms[1].rotation.x=typing?-1.2-.3*Math.sin(time*12):0;arms[1].rotation.z=wave>elapsed||(!reduced&&i<2&&time%9<2)?2.3+Math.sin(time*10)*.42:.16;
    });
    if(weather&&!reduced){
      for(let i=1;i<drops.length;i+=3){drops[i]-=dt*(weather===1?10:2);if(drops[i]<0)drops[i]=9;}
      rain.geometry.attributes.position.needsUpdate=true;
    }
    play.textContent=(next&&ms>=next&&ms<next+1250?'🟢 ':'★ ')+points;
    renderer.render(scene,camera);
  }
  frame=requestAnimationFrame(draw);
  function stop(){
    releaseStick?.();cancelAnimationFrame(frame);observer.disconnect();
    for(const l of labels){l.material.map.dispose();l.material.dispose();}
    for(const resource of [...materials.values(),...shapes.values(),rain.material,rain.geometry])resource.dispose();
    sun.shadow.dispose();renderer.dispose();
  }
  stop.presence=list=>{live=new Map(list.map(p=>[p.uid,p]));};
  stop.sync=next=>{
    work.length=0;
    for(const c of users){
      c.status=next.find(b=>b.uid===c.uid)?.status;
      if(c.status==='working')work.push(c);
    }
  };
  return stop;
}
