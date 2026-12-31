// A deterministic portrait. Only the nickname and the selected look affect pixels.
export function selfie(canvas,name,look=0,partner='',outfit=0){
  const ctx=canvas.getContext('2d');
  canvas.width=canvas.height=1080;
  const seed=s=>Array.from(s).reduce((n,c)=>Math.imul(31,n)+c.codePointAt(0)>>>0,7);
  const box=(x,y,w,h,r,color)=>{
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();
  };
  const gradient=(x,y,a,b,...colors)=>{
    const g=ctx.createLinearGradient(x,y,a,b);
    colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g;
  };
  const theme=look%3;
  const [sky,light,base]=[['#221843','#d879bb','#ffa46c'],['#071638','#1b648a','#4cfee0'],['#402866','#9a82ef','#ffcee6']][theme];
  box(0,0,1080,1080,0,gradient(0,0,0,1050,sky,light,base));
  if(theme===0)box(602,132,346,346,173,'#ffdbab');
  if(theme===2){
    ctx.save();ctx.translate(781,272);ctx.rotate(-.4);
    box(-143,-143,286,286,143,gradient(0,-140,0,143,'#ffcfc5','#ec84cd'));
    ctx.strokeStyle='#fff1d7';ctx.lineWidth=12;ctx.beginPath();ctx.ellipse(0,0,211,39,0,0,Math.PI);ctx.stroke();ctx.restore();
  }
  for(let i=0;i<95;i++){
    const x=i*239%1080,y=(i*i*47)%660,r=i%5+1;
    box(x,y,r,r,r/2,'#ffffff9e');
    if(i%12===1){box(x-7,y,18,3,2,'#fff');box(x+1,y-8,3,19,2,'#fff');}
  }
  if(theme!==2)for(let i=0;i<20;i++){
    const top=324+(i*179)%300;
    box(i*56,top,55,800,3,sky+'ac');
    for(let j=0;j<6;j++)box(i*56+10,top+j*28+12,26,6,3,j%2?base:'#ffffff55');
  }
  function robot(id,x,y,scale,angle,flip){
    const n=seed(id),h=(n%360+Math.floor(look/3)*73)%360;
    const paint=(l)=>'hsl('+h+' 82% '+l+'%)';
    const shell=gradient(-150,-250,85,195,'#ffffff',paint(78),paint(49),paint(30));
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);ctx.rotate(angle);
    ctx.shadowBlur=42;ctx.shadowColor='#10132f70';ctx.shadowOffsetY=18;
    box(-209,178,418,371,155,shell);
    box(-135,272,270,134,50,'#102439');
    box(-72,317,144,22,11,paint(78));
    box(-12,-308,24,145,10,'#253a55');
    box(-37,-350,74,74,37,shell);
    box(-345,-75,690,161,64,shell);
    box(-302,-222,604,444,160,shell);
    ctx.shadowBlur=ctx.shadowOffsetY=0;
    box(-269,-184,538,345,131,'#ecfaff');
    box(-263,-178,526,333,127,gradient(-80,-180,80,160,'#324666','#081528','#12243e'));
    box(-183,-154,225,12,6,'#ffffff3a');
    ctx.shadowColor=paint(75);ctx.shadowBlur=25;
    for(const d of [-1,1]){
      if((look%2===1&&d===1)||look%5===4){
        ctx.beginPath();ctx.moveTo(d*108-43,-16);ctx.quadraticCurveTo(d*108,-85,d*108+43,-16);
        ctx.strokeStyle=paint(84);ctx.lineCap='round';ctx.lineWidth=23;ctx.stroke();
      }else box(d*108-24,-83,48,105,24,paint(84));
      box(d*155-31,40,62,18,9,'#ff91b0');
    }
    ctx.beginPath();ctx.moveTo(-36,54);ctx.quadraticCurveTo(0,96,36,54);
    ctx.strokeStyle='#efffff';ctx.lineCap='round';ctx.lineWidth=13;ctx.stroke();
    ctx.shadowBlur=0;
    if(outfit&&(!partner||flip)){
      ctx.fillStyle='#ffdb72';
      if(outfit===1){
        for(const x of [-321,263])box(x,-102,58,190,26,'#b49dff');
      }else if(outfit===2){
        for(const x of [-94,2])box(x,184,92,62,16,'#ff648f');
        box(-22,186,44,58,13,'#ffb7c8');
      }else if(outfit===3){
        box(-198,-277,396,108,58,'#15bd95');box(-83,-198,324,34,16,'#038e83');
      }else if(outfit===4){
        box(-163,-290,326,130,64,'#e55361');box(-185,-210,370,49,20,'#fff');
        box(94,-332,80,80,40,'white');
      }else if(outfit===5){
        ctx.beginPath();ctx.moveTo(-124,-195);
        for(const [x,y] of [[-155,-318],[-65,-264],[0,-359],[65,-264],[155,-318],[124,-195]])ctx.lineTo(x,y);
        ctx.fill();
      }
    }
    ctx.translate(flip?-277:277,259);ctx.rotate(flip?-.18:.18);
    box(-65,-173,53,157,27,shell);box(13,-166,53,155,27,shell);
    box(-85,-48,170,157,73,shell);
    ctx.restore();
  }
  if(partner){robot(name,291,554,.8,-.15,true);robot(partner,789,562,.8,.14,false);}
  else robot(name,529,535,1.19,look%2?.12:-.12,false);
  box(0,755,1080,325,0,gradient(0,755,0,1080,'#080b2500','#080b25f5'));
  ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='bold 67px system-ui';
  ctx.fillText(partner?name+' + '+partner:name,540,954,948);
  ctx.font='bold 25px monospace';ctx.fillStyle='#cffbff';ctx.fillText('B O T   M A T C H    /    0'+(theme+1),540,1021);
  return canvas;
}
export function camera(root,name,labels,partner='',start=0,save,outfit=0){
  let look=start;
  const canvas=document.createElement('canvas'),download=document.createElement('a');
  canvas.setAttribute('aria-label',labels[0]);
  download.download='bot-match.png';download.textContent=labels[2];
  const change=document.createElement('button');
  change.type='button';change.textContent=labels[1];
  function draw(){
    selfie(canvas,name,look,partner,outfit);
    download.href=canvas.toDataURL('image/png');
  }
  change.onclick=()=>{look=(look+1)%18;draw();};
  root.append(canvas,change,download);
  if(save){
    const use=document.createElement('button');
    use.type='button';use.textContent=labels[3];use.onclick=()=>save(look);
    root.append(use);
  }
  draw();
  return ()=>look;
}
