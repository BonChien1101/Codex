import * as T from './vendor/three.module.min.js';
import {bounds,spawn,camps,shrines,createWorld,elevation,surfaceHeight,region,clamp,standard,random} from './world.js';
import {createPlayer,createEnemy,createEffects} from './actors.js';
import {createUI,loadState,saveState,icon} from './ui.js';

const stage=document.querySelector('#stage'),loading=document.querySelector('#loading');
const TAU=Math.PI*2;
const distanceTo=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const lerp=T.MathUtils.lerp;
const turn=(a,b,s)=>a+((b-a+Math.PI)%TAU+TAU)%TAU*s-Math.PI*s;

function start(){
  const touch=matchMedia('(pointer:coarse)').matches;
  const state=loadState();
  const renderer=new T.WebGLRenderer({canvas:stage,antialias:!touch&&state.quality==='high',alpha:false,powerPreference:'high-performance'});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(56,1,.12,300);
  const world=createWorld(scene);
  const avatar=createPlayer(scene);
  const enemies=camps.map(c=>createEnemy(scene,c));
  const effects=createEffects(scene);
  const feet=new T.Vector3(Number.isFinite(state.x)?clamp(state.x,bounds.minX+1,bounds.maxX-1):spawn.x,0,Number.isFinite(state.z)?clamp(state.z,bounds.minZ+1,bounds.maxZ-1):spawn.z);
  feet.y=surfaceHeight(feet.x,feet.z);
  const level=()=>1+Math.floor(state.xp/90);
  const player={hp:100+(level()-1)*13,stamina:100,level:level(),max:100+(level()-1)*13,skill:0,burst:0,vy:0,state:'idle',
    attack:null,combo:0,shield:0,dead:false,wake:0,angle:Math.PI};
  const view={yaw:0,pitch:.095,distance:8.25,ready:false};
  const input={keys:new Set(),x:0,z:0,jump:false};
  const aim=new T.Vector3(),eye=new T.Vector3();
  const velocity=new T.Vector2(),desiredVelocity=new T.Vector2();
  const pickups=createLoot();
  let toastTarget,paused=false,nearest=null,t=0,last=performance.now();
  let hudAt=0, clockAt=0, persistAt=4, frameAverage=1/55, scale=1, sampledAt=0, dirty=true;
  let audio=null, melody=null, notes=0;

  function createLoot(){
    const rng=random(94), items=[];
    const flowerMat=standard('#f4ce8b',{emissive:'#c77937',emissiveIntensity:.45});
    const stems=standard('#71a683'),wood=standard('#6d533d'),metal=standard('#d8b76b',{metalness:.36});
    const box=new T.BoxGeometry(1,1,1),bud=new T.OctahedronGeometry(1),stem=new T.CylinderGeometry(.025,.045,1,5);
    const piece=(parent,g,m,x,y,z,sx,sy,sz)=>{
      const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);parent.add(mesh);return mesh;
    };
    for(let i=0;i<29;i++){
      const z=24-i*4.45,x=(i%2?1:-1)*(4+rng()*22),y=surfaceHeight(x,z);
      if(y<0)continue;
      const node=new T.Group();node.position.set(x,y,z);scene.add(node);
      for(const s of [-1,0,1]){
        const h=.46+rng()*.25;
        piece(node,stem,stems,s*.12,h*.5,0,1,h,1).rotation.z=s*.17;
        piece(node,bud,flowerMat,s*.17,h,.02,.14,.19,.13);
      }
      node.visible=!state.collected.includes(i);
      items.push({x,z,i,type:'flower',label:'Hái Hoa Ngân',node});
    }
    for(const [i,[x,z]] of [[3,13],[-19,-15],[25,-54],[-18,-81]].entries()){
      const node=new T.Group();node.position.set(x,surfaceHeight(x,z),z);scene.add(node);
      node.rotation.y=.4+i*.45;
      piece(node,box,wood,0,.30,0,1.14,.6,.68);
      const lid=new T.Group();lid.position.set(0,.61,-.35);node.add(lid);
      piece(lid,box,metal,0,.06,.34,1.19,.16,.75);
      for(const s of [-1,1])piece(node,box,metal,s*.38,.31,0,.12,.62,.706);
      piece(node,box,metal,0,.49,.35,.20,.22,.07);
      const glint=piece(node,bud,flowerMat,0,1.15,0,.10,.17,.10);
      const opened=state.chests.includes(i);lid.rotation.x=opened?-1.3:0;glint.visible=!opened;
      items.push({x,z,i,type:'chest',label:'Mở rương',node,lid,glint});
    }
    return items;
  }
  function target(){
    if(state.stage===0)return shrines[0];
    if(state.stage===1)return enemies.filter(m=>m.hp>0).reduce((best,m)=>!best||distanceTo(feet,m.root.position)<distanceTo(feet,best.root.position)?m:best,null)?.root.position;
    if(state.stage===2)return shrines.filter((_,i)=>!state.activated.includes(i)).reduce((best,p)=>!best||distanceTo(feet,p)<distanceTo(feet,best)?p:best,null);
    return null;
  }
  function position(){return {x:feet.x,z:feet.z,angle:player.angle,region:region(feet.x,feet.z),dead:player.dead};}
  function persist(){
    state.x=feet.x;state.z=feet.z;saveState(state);
  }
  function beep(kind){
    if(!state.sound)return;
    try{
      audio??=new AudioContext();
      if(audio.state==='suspended')void audio.resume().catch(()=>{});
      const now=audio.currentTime;
      const pitches={attack:[280,128,.16,'triangle'],skill:[570,220,.31,'sine'],burst:[210,720,.62,'triangle'],
        hit:[130,65,.12,'triangle'],jump:[240,420,.13,'sine'],reward:[610,910,.39,'sine'],ambient:[104,116,.8,'sine']};
      const [a,b,l,type]=pitches[kind];
      const o=audio.createOscillator(),g=audio.createGain(),filter=audio.createBiquadFilter();
      o.type=type;o.frequency.setValueAtTime(a,now);o.frequency.exponentialRampToValueAtTime(b,now+l);
      filter.type='lowpass';filter.frequency.value=2200;
      const volume=kind==='ambient'?.018:.085;
      g.gain.setValueAtTime(.001,now);g.gain.exponentialRampToValueAtTime(volume,now+.025);g.gain.exponentialRampToValueAtTime(.001,now+l);
      o.connect(filter);filter.connect(g);g.connect(audio.destination);o.start(now);o.stop(now+l+.02);
    }catch{}
  }
  function toggleSound(){
    state.sound=!state.sound;
    if(state.sound)beep('reward');
    clearInterval(melody);
    if(state.sound)melody=setInterval(()=>{if(!document.hidden&&notes++%3===0)beep('ambient');},4700);
    persist();
  }
  function resize(){
    const ratio=state.quality==='low'?.70:Math.min(devicePixelRatio,state.quality==='high'?1.65:touch?1.08:1.33);
    renderer.setPixelRatio(ratio*scale);
    renderer.setSize(innerWidth,innerHeight,false);
    camera.aspect=innerWidth/Math.max(innerHeight,1);camera.updateProjectionMatrix();dirty=true;
  }
  function setQuality(quality){state.quality=quality;scale=1;resize();persist();}
  function pause(value){paused=value;input.keys.clear();input.x=0;input.z=0;input.jump=false;joystick.style.transform='';}
  function earn(amount){
    state.xp+=amount;
    if(level()>player.level){
      player.level=level();player.max=100+(player.level-1)*13;player.hp=player.max;
      ui.showToast('Aerin đạt cấp '+player.level);beep('reward');
    }
  }
  function heal(){
    if(!state.flowers||player.dead||player.hp>=player.max)return false;
    state.flowers--;player.hp=Math.min(player.max,player.hp+35);effects.spawn('activate',feet.x,feet.y+.7,feet.z);
    beep('reward');ui.showToast('Đã dùng Hoa Ngân · +35 HP tối đa');persist();return true;
  }
  function teleport(i,force=false){
    if(!force&&!state.activated.includes(i))return;
    const d=shrines[i]||spawn;
    feet.set(d.x,d.z===spawn.z?0:surfaceHeight(d.x,d.z+3),d.z===spawn.z?d.z:d.z+3);
    if(d===spawn)feet.y=surfaceHeight(feet.x,feet.z);
    player.vy=0;player.state='idle';player.angle=Math.PI;velocity.set(0,0);view.yaw=0;view.ready=false;
    if(!force)ui.showToast('Đã đến '+d.name);
    persist();
  }
  function recover(){
    if(!player.dead)return;
    player.dead=false;player.hp=player.max;player.stamina=100;player.shield=3;
    teleport(state.activated.at(-1)??-1,true);
    ui.showToast('Aerin đã hồi sức.');
  }
  function interact(){
    if(paused||player.dead||!nearest)return;
    const {type,item}=nearest;nearest=null;
    if(type==='shrine'){
      if(item.index!==0&&state.stage<2){ui.showToast('Thu đủ ba Mảnh Đá Sao để đánh thức bia này.');return;}
      if(state.activated.includes(item.index)){
        player.hp=player.max;player.stamina=100;ui.showToast('Bia đã phục hồi HP và thể lực.');
      }else{
        state.activated.push(item.index);
        if(item.index===0)state.stage=state.kills>=3?2:1;
        if(state.activated.length===3)state.stage=3;
        player.hp=player.max;
        effects.spawn('activate',item.x,item.group.position.y+1.3,item.z);beep('reward');
        ui.showToast(state.stage===3?'Nhiệm vụ hoàn thành · Thung Lũng Sao đã thức tỉnh':item.name+' đã thức tỉnh');
        earn(state.stage===3?95:28);
      }
    }else if(type==='flower'){
      state.collected.push(item.i);state.flowers++;item.node.visible=false;ui.showToast('Đã hái Hoa Ngân × 1');beep('reward');
    }else{
      state.chests.push(item.i);state.shards++;state.flowers+=2;item.glint.visible=false;
      effects.spawn('activate',item.x,item.node.position.y+.6,item.z);beep('reward');
      ui.showToast('Rương cổ · Mảnh Đá Sao × 1 · Hoa Ngân × 2');earn(35);
    }
    persist();
  }
  function findInteraction(){
    let best=3.15,result=null;
    for(const item of world.points){
      const d=distanceTo(feet,item);
      if(d<best&&Math.abs(feet.y-item.group.position.y)<2){
        best=d;result={type:'shrine',item,label:state.activated.includes(item.index)?'Hồi sức tại bia':'Chạm vào '+item.name};
      }
    }
    for(const item of pickups){
      if(item.type==='flower'?!item.node.visible:!item.glint.visible)continue;
      const d=distanceTo(feet,item);
      if(d<Math.min(best,2.25)&&Math.abs(feet.y-item.node.position.y)<1.6){best=d;result={type:item.type,item,label:item.label};}
    }
    nearest=result;
  }
  const damageLabels=[];
  function damageText(message,x,y,z){
    let item=damageLabels.find(l=>l.end<=t);
    if(!item){item={label:ui.createLabel('damage',''),end:0};damageLabels.push(item);}
    item.label.textContent=message;Object.assign(item,{x,y,z,end:t+.78});
  }
  function attack(kind){
    if(player[kind]>0||player.attack||player.state==='climb'||player.state==='glide')return;
    const duration=kind==='attack'?.39:kind==='skill'?.54:.69,radius=kind==='attack'?3.25:kind==='skill'?7.9:8.2;
    let closest=null;
    for(const m of enemies){
      const dst=distanceTo(feet,m.root.position);
      if(m.hp>0&&dst<Math.min(kind==='burst'?radius:radius+1,closest?.dst??Infinity))closest={m,dst};
    }
    if(closest&&kind!=='burst'){
      const p=closest.m.root.position;player.angle=Math.atan2(p.x-feet.x,p.z-feet.z);
    }
    if(kind==='skill')player.skill=4.5;
    if(kind==='burst')player.burst=12;
    player.combo=t-(player.lastSwing??-5)>.95?0:(player.combo+1)%3;player.lastSwing=t;
    player.attack={kind,duration,radius,progress:0,elapsed:0,combo:player.combo,struck:false};
    if(kind==='burst')player.shield=Math.max(player.shield,1.05);
  }
  function strike(a){
    a.struck=true;
    const x=feet.x+Math.sin(player.angle)*(a.kind==='burst'?0:1.15);
    const z=feet.z+Math.cos(player.angle)*(a.kind==='burst'?0:1.15);
    effects.spawn(a.kind,x,feet.y+.83,z,player.angle);beep(a.kind);
    const damage=(a.kind==='attack'?20+a.combo*4:a.kind==='skill'?34:58)+(player.level-1)*3;
    for(const m of enemies){
      if(m.hp<=0)continue;
      const p=m.root.position,d=distanceTo(feet,p);
      if(d>a.radius||Math.abs(feet.y-p.y)>2.6)continue;
      const dot=(Math.sin(player.angle)*(p.x-feet.x)+Math.cos(player.angle)*(p.z-feet.z))/Math.max(.01,d);
      if(a.kind!=='burst'&&dot<(a.kind==='skill'?.24:-.16))continue;
      m.hp=Math.max(0,m.hp-damage);m.hit=.26;m.active=true;m.attackTimer=Math.min(m.attackTimer,.24);
      damageText(String(damage),p.x,p.y+(m.type?2.6:1.8),p.z);
      effects.spawn('hurt',p.x,p.y+.8,p.z);
      if(m.hp===0){
        m.deadAt=t;state.kills++;state.shards++;earn(m.type?31:23);
        if(state.stage===1&&state.kills>=3){state.stage=2;ui.showToast('Đã đủ Mảnh Đá Sao. Hãy đánh thức hai bia còn lại.');}
        else ui.showToast('Nhặt được Mảnh Đá Sao × 1');
        persist();
      }
    }
  }
  function takeDamage(value){
    if(player.shield>0||player.dead)return;
    player.hp=Math.max(0,player.hp-value);player.shield=.72;
    effects.spawn('hurt',feet.x,feet.y+1,feet.z);damageText('−'+value,feet.x,feet.y+2.8,feet.z);beep('hit');
    if(!player.hp){player.dead=true;player.wake=t+1.75;player.attack=null;ui.showToast('Aerin đã gục. Đang quay về điểm hồi sức…');}
  }
  function wallAt(x,z){
    return world.solid.find(c=>((x-c.x)/c.w)**2+((z-c.z)/c.d)**2<1);
  }
  function motion(dt){
    player.shield=Math.max(0,player.shield-dt);
    player.skill=Math.max(0,player.skill-dt);player.burst=Math.max(0,player.burst-dt);
    if(player.dead){
      avatar.root.rotation.z=lerp(avatar.root.rotation.z,1.40,dt*5);
      if(t>=player.wake)recover();
      return;
    }
    avatar.root.rotation.z=0;
    const key=(...keys)=>keys.some(k=>input.keys.has(k));
    let ix=Number(key('KeyD','ArrowRight'))-Number(key('KeyA','ArrowLeft'))+input.x;
    let iz=Number(key('KeyW','ArrowUp'))-Number(key('KeyS','ArrowDown'))+input.z;
    const len=Math.hypot(ix,iz),move=len>.13;
    if(len>1){ix/=len;iz/=len;}
    let wx=Math.cos(view.yaw)*ix-Math.sin(view.yaw)*iz,wz=-Math.sin(view.yaw)*ix-Math.cos(view.yaw)*iz;
    const water=feet.y<-.40, previousGround=surfaceHeight(feet.x,feet.z);
    const wasGround=feet.y<=Math.max(previousGround,wallAt(feet.x,feet.z)?.top??-Infinity)+.025&&player.vy<=0&&player.state!=='climb';
    const running=wasGround&&!water&&move&&player.stamina>1&&(key('ShiftLeft','ShiftRight')||Math.hypot(input.x,input.z)>.89);
    let glide=player.state==='glide'&&player.stamina>0;
    if(input.jump){
      if(wasGround||player.state==='climb'){
        player.vy=water?5.8:7.9;feet.y+=.075;glide=false;beep('jump');
      }else if(player.state!=='climb'&&!player.attack&&player.stamina>5&&feet.y>previousGround+.36){
        glide=!glide;
        if(glide){player.vy=Math.min(player.vy,.8);beep('skill');}
      }
    }
    const jumpPressed=input.jump;input.jump=false;
    if(glide&&!move){wx=Math.sin(player.angle)*.60;wz=Math.cos(player.angle)*.60;}
    const speed=(water?2.6:glide?6.7:running?8.8:5.3)*(player.attack?.38:1);
    const snap=1-Math.exp(-dt*(wasGround?14:6));
    velocity.lerp(desiredVelocity.set(wx*speed,wz*speed),snap);
    const nx=clamp(feet.x+velocity.x*dt,bounds.minX+.8,bounds.maxX-.8);
    const nz=clamp(feet.z+velocity.y*dt,bounds.minZ+.8,bounds.maxZ-.8);
    const wall=wallAt(nx,nz),blocked=wall&&feet.y<wall.top-.06;
    const climb=blocked&&move&&!jumpPressed&&!player.attack&&player.stamina>0;
    if(climb){
      feet.y=Math.min(wall.top+.08,feet.y+dt*3.4);
      player.vy=0;player.state='climb';player.stamina=Math.max(0,player.stamina-13*dt);
      player.angle=turn(player.angle,Math.atan2(wall.x-feet.x,wall.z-feet.z),snap);
    }else{
      if(!blocked){feet.x=nx;feet.z=nz;}
      const foot=Math.max(surfaceHeight(feet.x,feet.z),!blocked&&wall?wall.top:-Infinity);
      player.vy=glide?lerp(player.vy,-1.55,1-Math.exp(-dt*7)):player.vy-dt*22;
      const next=feet.y+player.vy*dt;
      const onGround=next<=foot;
      feet.y=onGround?foot:next;
      if(onGround)player.vy=0;
      player.state=onGround?(move?running?'run':'walk':'idle'):glide?'glide':'jump';
      if(move&&!player.attack)player.angle=turn(player.angle,Math.atan2(wx,wz),1-Math.exp(-dt*14));
      const effort=glide?12:running?15:0;
      player.stamina=clamp(player.stamina+dt*(effort?-effort:onGround?24:5),0,100);
    }
    if(player.attack){
      const a=player.attack;a.elapsed+=dt;a.progress=clamp(a.elapsed/a.duration,0,1);
      if(a.progress>.32&&!a.struck)strike(a);
      if(a.elapsed>=a.duration)player.attack=null;
    }
  }
  function updateEnemies(dt){
    for(const m of enemies){
      const p=m.root.position,d=distanceTo(feet,p);
      const alive=m.hp>0,dying=m.deadAt!==null&&t-m.deadAt<.65;
      const visible=(alive||dying)&&d<66;
      m.root.visible=visible;m.shadow.visible=visible;
      if(!visible)continue;
      m.hit=Math.max(0,m.hit-dt);
      let moving=false,wind=0;
      if(alive){
        const reach=m.type?2.42:1.85,dx=feet.x-p.x,dz=feet.z-p.z;
        const dHome=Math.hypot(m.x-p.x,m.z-p.z);
        if(d<8.7&&Math.abs(feet.y-p.y)<3&&!player.dead)m.active=true;
        if(d>16||dHome>13||player.dead)m.active=false;
        const tx=m.active?feet.x:m.x,tz=m.active?feet.z:m.z;
        const offX=tx-p.x,offZ=tz-p.z,dist=Math.hypot(offX,offZ);
        m.attackTimer=Math.max(0,m.attackTimer-dt);
        if(m.active&&m.attackTimer<=0&&d<reach&&Math.abs(feet.y-p.y)<2.15)m.attackTimer=m.type?1.75:1.35;
        const attackStart=m.type?1.24:.96,attackEnd=m.type?.98:.71;
        if(m.attackTimer>attackEnd){
          wind=clamp((m.attackTimer-attackEnd)/(attackStart-attackEnd),0,1);
          if(m.attackTimer<=attackStart&&m.attackTimer+dt>attackStart&&d<reach+.28&&Math.abs(feet.y-p.y)<1.75){
            takeDamage(m.type?18:11);effects.spawn('hurt',p.x+dx*.3,p.y+.45,p.z+dz*.3);
          }
        }
        if(wind===0&&dist>(m.active?reach-.25:.16)){
          const step=dt*(m.active?(m.type?2.25:3.12):2);
          const nx=p.x+offX/dist*step,nz=p.z+offZ/dist*step;
          if(!wallAt(nx,nz)){p.x=nx;p.z=nz;moving=true;}
        }
        if(dist>.2)m.turn=turn(m.turn,Math.atan2(offX,offZ),1-Math.exp(-dt*6));
        p.y=surfaceHeight(p.x,p.z);
      }
      m.root.rotation.y=m.turn;
      m.shadow.position.set(p.x,p.y+.035,p.z);
      m.animate(t,moving,wind,m.hit*2,dying?clamp((t-m.deadAt)/.65,0,1):0);
    }
  }
  function updateCamera(dt){
    const radius=view.distance*(touch?1.12:1),yOffset=2.92;
    aim.set(feet.x,feet.y+yOffset,feet.z);
    const flat=Math.cos(view.pitch)*radius;
    eye.set(feet.x+Math.sin(view.yaw)*flat,feet.y+yOffset+Math.sin(view.pitch)*radius,feet.z+Math.cos(view.yaw)*flat);
    for(let i=1;i<=8;i++){
      const f=i/8, x=lerp(aim.x,eye.x,f),z=lerp(aim.z,eye.z,f),y=lerp(aim.y,eye.y,f);
      const floor=elevation(x,z)+.65;
      if(y<floor)eye.y+=(floor-y)/f;
      const obstacle=wallAt(x,z);
      if(obstacle&&y<obstacle.top+.6&&feet.y<obstacle.top-.1){eye.lerp(aim,1-Math.max(.22,f-.11));break;}
    }
    if(!view.ready){camera.position.copy(eye);view.ready=true;}
    else camera.position.lerp(eye,1-Math.exp(-dt*13));
    camera.lookAt(aim);camera.updateMatrixWorld();
  }
  function action(type){
    if(paused||player.dead)return;
    if(type==='jump')input.jump=true;else attack(type);
  }
  const ui=createUI({getState:()=>state,getPosition:position,getTarget:target,interact,action,pause,heal,teleport,setQuality,toggleSound,recover});
  const marker=ui.createLabel('quest',icon('star')+'<span></span>');
  for(const m of enemies){
    m.root.position.set(m.x,surfaceHeight(m.x,m.z),m.z);
    m.label=ui.createLabel('enemy',`<span>${m.type?'Hộ Vệ Đá':'Hỏa Hồ'}</span><i><b></b></i>`);
    m.bar=m.label.querySelector('b');
  }
  const movement=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','ShiftLeft','ShiftRight']);
  const shortcuts={Space:'jump',KeyK:'attack',KeyE:'skill',KeyQ:'burst'};
  const menuKeys={KeyM:'map',KeyB:'bag',KeyJ:'quests',Escape:'settings'};
  addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||/SELECT|INPUT|TEXTAREA/.test(e.target.tagName))return;
    if(e.code==='Escape'&&ui.menu.open)return;
    if(menuKeys[e.code]){
      e.preventDefault();
      if(!e.repeat)ui.togglePanel(menuKeys[e.code]);
      return;
    }
    if(paused)return;
    if(e.code==='Space'&&e.target.tagName==='BUTTON')return;
    if(movement.has(e.code)){e.preventDefault();input.keys.add(e.code);}
    if(shortcuts[e.code]){e.preventDefault();if(!e.repeat)action(shortcuts[e.code]);}
    if(e.code==='KeyF'&&!e.repeat){e.preventDefault();interact();}
  });
  addEventListener('keyup',e=>input.keys.delete(e.code));
  addEventListener('blur',()=>{input.keys.clear();input.x=0;input.z=0;input.jump=false;look=null;activeJoystick=null;joystick.style.transform='';});
  addEventListener('pagehide',persist);
  addEventListener('resize',resize);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)persist();});
  stage.addEventListener('contextmenu',e=>e.preventDefault());
  stage.addEventListener('webglcontextlost',e=>{e.preventDefault();loading.hidden=false;loading.classList.add('has-error');loading.querySelector('p').textContent='Kết nối đồ họa bị gián đoạn. Hãy tải lại trang để tiếp tục.';});
  let look=null;
  stage.addEventListener('pointerdown',e=>{
    if(paused)return;
    if(e.pointerType==='mouse'&&e.button===0){action('attack');return;}
    if(e.pointerType!=='mouse'||e.button===2){
      look={id:e.pointerId,x:e.clientX,y:e.clientY};stage.setPointerCapture(e.pointerId);
    }
  });
  stage.addEventListener('pointermove',e=>{
    if(!look||look.id!==e.pointerId||paused)return;
    view.yaw-=(e.clientX-look.x)*.0052;view.pitch=clamp(view.pitch+(e.clientY-look.y)*.0046,-.35,1.12);
    look.x=e.clientX;look.y=e.clientY;
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,e=>{if(look?.id===e.pointerId)look=null;});
  stage.addEventListener('wheel',e=>{e.preventDefault();if(!paused)view.distance=clamp(view.distance+e.deltaY*.008,4.2,15.5);},{passive:false});
  const joystickArea=document.querySelector('#joystick'),joystick=joystickArea.querySelector('i');
  let activeJoystick=null;
  function joystickMove(e){
    if(paused||e.pointerId!==activeJoystick)return;
    const rect=joystickArea.getBoundingClientRect(),r=rect.width*.38;
    let x=(e.clientX-(rect.left+rect.width*.5))/r,y=(e.clientY-(rect.top+rect.height*.5))/r;
    const d=Math.hypot(x,y);
    if(d>1){x/=d;y/=d;}
    input.x=x;input.z=-y;joystick.style.transform=`translate(${x*r}px,${y*r}px)`;
  }
  joystickArea.addEventListener('pointerdown',e=>{if(paused)return;activeJoystick=e.pointerId;joystickArea.setPointerCapture(e.pointerId);joystickMove(e);});
  joystickArea.addEventListener('pointermove',joystickMove);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])joystickArea.addEventListener(name,e=>{if(e.pointerId===activeJoystick){activeJoystick=null;input.x=0;input.z=0;joystick.style.transform='';}});

  function updateClock(){
    const now=new Date();world.timeOfDay(now.getHours()+now.getMinutes()/60+now.getSeconds()/3600);ui.setClock(now);dirty=true;
  }
  function frame(now){
    const realDt=(now-last)/1000,dt=clamp(realDt,0,.12);last=now;
    if(!document.hidden){
      if(now>=clockAt){updateClock();clockAt=now+1000;}
      if(!paused){
        const steps=Math.max(1,Math.ceil(dt/.035)),step=dt/steps;
        for(let i=0;i<steps;i++){t+=step;motion(step);updateEnemies(step);}
        avatar.root.position.copy(feet);avatar.root.rotation.y=player.angle;
        const floor=Math.max(surfaceHeight(feet.x,feet.z),wallAt(feet.x,feet.z)?.top??-Infinity);
        avatar.shadow.position.set(feet.x,floor+.034,feet.z);avatar.shadow.material.opacity=clamp(1-(feet.y-floor)*.13,.18,1);
        avatar.animate(player,dt,t);effects.update(dt);updateCamera(dt);findInteraction();
        for(const p of pickups){
          if(p.type==='chest'){
            p.glint.rotation.y=t*1.22;p.glint.position.y=1.16+Math.sin(t*2.2+p.i)*.08;
            p.lid.rotation.x=lerp(p.lid.rotation.x,p.glint.visible?0:-1.3,1-Math.exp(-dt*8));
          }
        }
        world.update(t,camera,state.activated,state.quality==='low'?.7:scale);
        for(const m of enemies){
          const p=m.root.position;
          ui.project(m.label,p.x,p.y+(m.type?2.73:1.89),p.z,camera,m.hp>0&&distanceTo(feet,p)<17);
          if(!m.label.hidden)m.bar.style.width=100*m.hp/m.max+'%';
        }
        for(const d of damageLabels)ui.project(d.label,d.x,d.y+(.78-d.end+t)*1.1,d.z,camera,t<d.end);
        if(t>=persistAt){persist();persistAt=t+4;}
      }
      if(now>=hudAt){
        toastTarget=target();ui.updateHud(state,position(),toastTarget,player);ui.setInteract(paused||player.dead?null:nearest);
        hudAt=now+110;
      }
      if(toastTarget){
        const p=toastTarget,y=surfaceHeight(p.x,p.z)+(state.stage===1?3.75:4.23);
        marker.querySelector('span').textContent=Math.round(distanceTo(feet,p))+' m';
        ui.project(marker,p.x,y,p.z,camera,!paused);
      }else marker.hidden=true;
      if(!paused||dirty){renderer.render(scene,camera);dirty=false;}
      if(!paused&&realDt>0&&realDt<1)frameAverage=lerp(frameAverage,realDt,.04);
      if(!paused&&state.quality==='auto'&&now>sampledAt+2300){
        const desired=clamp(scale+(frameAverage>.024?-.10:frameAverage<.018?.07:0),.60,1.04);
        if(desired!==scale){scale=desired;resize();}
        sampledAt=now;
      }
      if(!loading.hidden&&!loading.classList.contains('has-error'))loading.hidden=true;
    }
    requestAnimationFrame(frame);
  }
  resize();updateClock();updateCamera(.016);requestAnimationFrame(frame);
}

try{start();}catch(error){
  loading.classList.add('has-error');
  loading.querySelector('p').textContent='Không thể khởi động đồ họa 3D. Hãy thử tải lại hoặc mở bằng trình duyệt có hỗ trợ WebGL 2.';
  console.error('Asterveil:',error);
}
