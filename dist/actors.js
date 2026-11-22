import * as T from './vendor/three.module.min.js';
import {standard,clamp,random} from './world.js';

const sphere=new T.SphereGeometry(1,11,8);
const diamond=new T.OctahedronGeometry(1);
const facet=new T.IcosahedronGeometry(1,0);
const skin=standard('#dfac8d'),hair=standard('#ccd7da',{roughness:.73});
const silver=standard('#f1eddb',{metalness:.20,roughness:.47});
const dark=standard('#202b3b'),ink=standard('#25384b'),teal=standard('#3c7780');
const gold=standard('#e3b765',{metalness:.29,roughness:.48});
const cloak=standard('#edddbb',{side:T.DoubleSide});
const cloakEdge=standard('#568887',{side:T.DoubleSide});
const scarf=standard('#c98643',{side:T.DoubleSide});
const blade=standard('#abf0db',{emissive:'#58beaa',emissiveIntensity:.38,metalness:.2,roughness:.42});
const white=new T.MeshBasicMaterial({color:'#fff1e4'});
const pupil=new T.MeshBasicMaterial({color:'#19333a'});
const core=standard('#f7a174',{emissive:'#ee5b35',emissiveIntensity:.8});
const box=new T.BoxGeometry(1,1,1);
const taper=new T.CylinderGeometry(.72,1,1,7);
const cone=new T.ConeGeometry(1,1,6);
const lerp=T.MathUtils.lerp;

function group(parent,x=0,y=0,z=0){
  const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g;
}
function part(parent,geometry,mat,x,y,z,sx,sy,sz,rx=0,ry=0,rz=0){
  const m=new T.Mesh(geometry,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.rotation.set(rx,ry,rz);parent.add(m);return m;
}
function ribbon(parent,width,height,mat){
  const geo=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(new Float32Array(7*9*3),3));
  const indices=[];
  for(let y=0;y<8;y++)for(let x=0;x<6;x++){const i=y*7+x;indices.push(i,i+1,i+7,i+1,i+8,i+7);}
  geo.setIndex(indices);
  const m=new T.Mesh(geo,[mat,cloakEdge]);m.frustumCulled=false;parent.add(m);
  for(let row=0;row<8;row++)for(let col=0;col<6;col++){
    const edge=mat===cloak&&(col===0||col===5||row===7);geo.addGroup((row*6+col)*6,6,edge?1:0);
  }
  // Merge triangles with the same material so cloth uses two draw calls.
  const plain=[],trim=[];
  for(const g of geo.groups)(g.materialIndex?trim:plain).push(...indices.slice(g.start,g.start+g.count));
  geo.clearGroups();geo.setIndex([...plain,...trim]);
  if(plain.length)geo.addGroup(0,plain.length,0);
  if(trim.length)geo.addGroup(plain.length,trim.length,1);
  return (t,drive,phase,spread)=>{
    const pos=geo.attributes.position;
    for(let iy=0;iy<9;iy++){
      const v=iy/8;
      for(let ix=0;ix<7;ix++){
        const u=ix/6-.5;
        const spreadX=width*u*(.65+.55*v);
        const fold=.085*Math.cos((u+.5)*18+v*2)*v;
        pos.setXYZ(iy*7+ix,spreadX+v*v*Math.sin(t*5-v*4+phase)*(.07+drive*.11),-v*height+v*v*drive*.41+Math.abs(u)*v*.095,-.085-v*(.04+drive*.5+spread*.35)+fold+v*.09*Math.sin(t*7-v*5+phase));
      }
    }
    pos.needsUpdate=true;geo.computeVertexNormals();
  };
}
function glider(parent){
  const root=group(parent,0,2.43,-.20);
  const wingMaterial=standard('#578983',{side:T.DoubleSide,metalness:.16,emissive:'#284f51',emissiveIntensity:.24});
  const wings=[];
  for(const sign of [-1,1]){
    const wing=group(root);
    const coords=[[0,0,0],[.48,.35,-.07],[1.22,.61,-.19],[2.14,.57,-.4],[1.73,.13,-.25],[1.28,-.31,-.13],[.75,-.32,-.25],[.34,-.37,-.15]];
    const vertices=coords.flatMap(([x,y,z])=>[x*sign,y,z]);
    const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    g.setIndex([0,1,7,1,2,6,1,6,7,2,3,4,2,4,5,2,5,6]);g.computeVertexNormals();
    const wingPanel=new T.Mesh(g,wingMaterial);wing.add(wingPanel);
    const outline=new T.LineLoop(g,new T.LineBasicMaterial({color:'#f2cc77'}));wing.add(outline);
    for(let i=2;i<=6;i++){
      const a=coords[i],f=1-(i-2)*.08;
      const strip=new T.BufferGeometry().setFromPoints([new T.Vector3(.13*sign,-.07,-.025),new T.Vector3(a[0]*sign*f,a[1]*f,a[2]-.012)]);
      wing.add(new T.Line(strip,new T.LineBasicMaterial({color:'#d2ae61'})));
    }
    wings.push(wing);
  }
  return {root,wings};
}
let shadowTexture;
export function contactShadow(scene,size){
  if(!shadowTexture){
    const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;
    const ctx=canvas.getContext('2d'),gradient=ctx.createRadialGradient(32,32,2,32,32,32);
    gradient.addColorStop(0,'rgba(18,28,22,.63)');gradient.addColorStop(.44,'rgba(18,28,22,.3)');gradient.addColorStop(1,'rgba(18,28,22,0)');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64);shadowTexture=new T.CanvasTexture(canvas);shadowTexture.colorSpace=T.SRGBColorSpace;
  }
  const m=new T.Mesh(new T.PlaneGeometry(size,size),new T.MeshBasicMaterial({map:shadowTexture,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));
  m.rotation.x=-Math.PI/2;scene.add(m);return m;
}
export function createPlayer(scene){
  const root=group(scene),body=group(root);
  const hips=group(body,0,1.17,0);
  part(hips,sphere,ink,0,0,0,.32,.24,.24);
  const torso=group(hips,0,.04,0);
  part(torso,taper,teal,0,.34,0,.36,.66,.27,0,0,Math.PI);
  part(torso,taper,ink,0,.05,0,.365,.16,.265);
  part(torso,box,gold,0,.055,.273,.23,.14,.037);
  part(torso,diamond,blade,0,.06,.302,.065,.075,.03);
  part(torso,box,gold,-.065,.35,.261,.038,.45,.027,0,0,-.32);
  part(torso,sphere,gold,.06,.56,.255,.108,.091,.036);
  part(torso,diamond,blade,.06,.56,.29,.043,.053,.02);
  part(torso,taper,scarf,0,.662,0,.228,.19,.207);
  part(torso,taper,skin,0,.74,0,.115,.25,.108);
  const head=group(torso,0,.89,.015);
  part(head,sphere,skin,0,.11,0,.23,.29,.208);
  part(head,sphere,hair,0,.226,-.062,.258,.265,.223);
  part(head,sphere,hair,0,.065,-.131,.235,.28,.152);
  part(head,sphere,skin,0,.1,.203,.049,.044,.045);
  part(head,sphere,scarf,0,.007,.188,.057,.014,.02);
  for(const s of [-1,1]){
    part(head,sphere,skin,s*.218,.099,-.009,.069,.09,.05,0,0,s*.32);
    part(head,sphere,white,s*.091,.134,.188,.067,.033,.019,0,s*.24,0);
    part(head,sphere,pupil,s*.088,.133,.208,.028,.03,.013);
    part(head,box,dark,s*.097,.18,.191,.101,.014,.024,0,s*.24,s*.08);
    part(head,cone,hair,s*.196,.20,.085,.12,.37,.10,0,0,s*.19+Math.PI);
    part(head,diamond,gold,s*.246,-.007,.003,.026,.06,.024);
  }
  for(let i=0;i<6;i++)part(head,cone,hair,-.176+i*.071,.297+Math.sin(i*.7)*.044,.124,.10,.30+i*.012,.106,-.39,0,Math.PI+.35-i*.15);
  part(head,sphere,hair,.02,.273,-.228,.123,.129,.118);
  part(head,taper,scarf,.02,.212,-.254,.084,.06,.086);
  const pony=group(head,.02,.18,-.256);
  part(pony,cone,hair,0,-.15,-.035,.105,.37,.100,.32,0,Math.PI-.18);
  const legs=[],arms=[];
  for(const s of [-1,1]){
    const thigh=group(hips,s*.173,-.06,0),shin=group(thigh,0,-.50,0),foot=group(shin,0,-.49,0);
    part(thigh,taper,dark,0,-.23,0,.131,.55,.132);
    part(thigh,box,teal,s*.072,-.25,.097,.059,.35,.027,0,0,s*.10);
    part(shin,taper,ink,0,-.20,0,.123,.48,.128);
    part(shin,taper,gold,0,-.035,0,.13,.06,.136);
    part(shin,box,silver,0,-.22,.112,.121,.26,.053,.1,0,0);
    part(foot,sphere,dark,0,-.03,.073,.138,.106,.22);
    part(foot,box,gold,0,-.054,.198,.12,.022,.07);
    legs.push({thigh,shin,foot});
    const upper=group(torso,s*.335,.560,0),fore=group(upper,0,-.33,0),hand=group(fore,0,-.29,0);
    part(upper,sphere,clothPad(s),0,-.026,0,.182,.161,.177,0,0,s*.34);
    part(upper,taper,teal,0,-.176,0,.119,.31,.124);
    part(fore,taper,ink,0,-.135,0,.092,.30,.091);
    part(fore,box,silver,0,-.153,.064,.131,.195,.073);
    part(fore,taper,gold,0,-.258,0,.101,.056,.104);
    part(hand,sphere,skin,0,-.024,0,.085,.11,.083);
    arms.push({upper,fore,hand,s});
  }
  function clothPad(s){return s===1?silver:gold;}
  const sword=group(arms[1].hand,0,-.025,.033);
  sword.rotation.z=-.22;sword.rotation.x=-.63;
  part(sword,taper,ink,0,.04,0,.057,.27,.053);
  part(sword,box,gold,0,.169,0,.33,.075,.115);
  part(sword,diamond,gold,0,-.119,0,.057,.07,.057);
  part(sword,box,silver,0,.594,0,.122,.84,.072,0,0,.025);
  part(sword,box,blade,.004,.594,.026,.042,.79,.031);
  part(sword,cone,silver,-.012,1.12,0,.082,.25,.045,0,0,.025);
  const capeNode=group(torso,0,.57,-.188);
  const cape=ribbon(capeNode,.855,1.27,cloak);
  const tail=ribbon(group(torso,-.115,.65,-.359),.17,.90,scarf);
  const tail2=ribbon(group(torso,.08,.64,-.353),.14,.72,scarf);
  part(capeNode,diamond,gold,0,-.15,-.114,.135,.20,.032);
  part(capeNode,diamond,blade,0,-.15,-.139,.068,.11,.018);
  const flying=glider(body);
  const shadow=contactShadow(scene,2.7);
  let stride=0,drive=0;
  function animate(m,dt,t){
    const running=m.state==='run',walking=m.state==='walk',isClimbing=m.state==='climb';
    const moving=running||walking||isClimbing;
    drive=lerp(drive,moving?(running?1:.68):m.state==='glide'?.82:0,1-Math.exp(-9*dt));
    if(moving)stride+=dt*(running?13:walking?9:6.5);
    const swing=Math.sin(stride),step=Math.cos(stride),attack=m.attack;
    body.position.y=(moving?.056*Math.abs(step)*drive:Math.sin(t*2.3)*.026);
    body.rotation.x=running?.13*drive:m.state==='glide'?-.095:0;
    torso.rotation.y=swing*.16*drive;
    torso.rotation.z=Math.sin(t*1.8)*.02-step*.04*drive;
    head.rotation.y=-(swing*.12*drive)+Math.sin(t*.7)*.115;
    head.rotation.x=m.state==='glide'?-.10:Math.sin(t*1.8)*.026;
    pony.rotation.x=-.12+Math.sin(t*5)*.14+drive*.49;
    for(let i=0;i<2;i++){
      const side=i*2-1,l=legs[i],a=arms[i],phase=swing*side;
      l.thigh.rotation.x=phase*.82*drive;
      l.shin.rotation.x=.09+Math.max(0,phase)*(.91*drive);
      l.foot.rotation.x=-step*side*.23*drive;
      a.upper.rotation.x=-phase*.73*drive;
      a.upper.rotation.z=side*.14;
      a.fore.rotation.x=-.17-Math.max(0,-phase)*.45*drive;
      if(isClimbing){
        a.upper.rotation.x=-2.56+phase*.65;a.fore.rotation.x=-.46;
        l.thigh.rotation.x=-.54+phase*.49;l.shin.rotation.x=.72-phase*.37;
      }
      if(m.state==='jump'||m.state==='glide'){
        l.thigh.rotation.x=side*.35+(m.state==='jump'?-.36:.29);l.shin.rotation.x=.48+side*.18;
        a.upper.rotation.z=side*(m.state==='glide'?1.37:.56);a.upper.rotation.x=-.24;a.fore.rotation.x=-.40;
      }
      if(attack){
        const ease=Math.sin(Math.PI*attack.progress);
        const reverse=attack.combo%2?1:-1;
        torso.rotation.y=reverse*(.89-attack.progress*1.84)*ease;
        a.upper.rotation.x=i===1?-.35-1.9*ease:-.38*ease;
        a.upper.rotation.z=side*(.22+ease*(i===1?1.14:.43));
        a.fore.rotation.x=-.17-ease*.68;
      }
    }
    sword.visible=m.state!=='glide'&&m.state!=='climb';
    sword.rotation.x=attack?.1+Math.sin(attack.progress*Math.PI)*.87:-.95;
    sword.rotation.z=attack?-1.19+attack.progress*1.54:-.31;
    flying.root.visible=m.state==='glide';
    if(flying.root.visible)flying.wings.forEach((w,i)=>w.rotation.y=(i*2-1)*(.2+Math.sin(t*4)*.10));
    cape(t,drive,0,m.state==='glide'?1:0);tail(t,drive,2,0);tail2(t,drive,4,0);
  }
  return {root,shadow,animate};
}

const moss=standard('#778861',{flatShading:true}),blackStone=standard('#475c56',{flatShading:true});
const lightStone=standard('#a1a98a',{flatShading:true}),rust=standard('#a25d3d',{flatShading:true});
const fire=standard('#f1aa63',{emissive:'#db673e',emissiveIntensity:.55,flatShading:true});
const beastEye=new T.MeshBasicMaterial({color:'#ffdea1'});
export function createEnemy(scene,def){
  const root=group(scene),rig=group(root),shadow=contactShadow(scene,def.type?3.4:2.25);
  const legs=[],arms=[];
  let head,main,tail;
  if(def.type===0){
    main=part(rig,facet,rust,0,.83,0,.68,.55,.90,0,0,.13);
    part(rig,sphere,gold,0,.86,.22,.44,.37,.53);
    part(rig,facet,fire,0,1.15,-.08,.40,.37,.55);
    head=group(rig,0,1.03,.62);
    part(head,facet,rust,0,.07,.06,.47,.45,.43,0,0,.17);
    part(head,facet,gold,0,-.09,.349,.31,.17,.21);
    for(const s of [-1,1]){
      part(head,cone,rust,s*.31,.37,-.06,.21,.62,.18,0,0,-s*.44);
      part(head,cone,fire,s*.36,.388,.043,.098,.33,.056,0,0,-s*.44);
      part(head,sphere,beastEye,s*.22,.149,.362,.093,.055,.025,0,s*.31,-s*.28);
      for(const z of [-.44,.38]){
        const leg=group(rig,s*.40,.67,z);
        part(leg,taper,rust,0,-.24,0,.14,.54,.15);
        part(leg,facet,blackStone,0,-.49,.075,.185,.16,.234);legs.push(leg);
      }
    }
    tail=group(rig,0,.95,-.63);
    part(tail,cone,rust,0,.18,-.33,.27,.90,.29,-.96);
    part(tail,diamond,fire,0,.43,-.65,.24,.46,.24,-.7);
  }else{
    main=part(rig,facet,blackStone,0,1.18,0,.84,.83,.65,0,0,.13);
    part(rig,facet,moss,0,1.63,-.03,.81,.50,.60,0,.2,.18);
    part(rig,diamond,core,0,1.47,.57,.285,.38,.165);
    head=group(rig,0,1.96,0);
    part(head,facet,lightStone,0,.10,.13,.48,.37,.38,0,0,.1);
    part(head,box,blackStone,0,.14,.412,.52,.152,.12);
    part(head,box,fire,0,.144,.48,.42,.034,.035);
    for(const s of [-1,1]){
      part(head,cone,moss,s*.375,.37,.045,.19,.50,.19,0,0,-s*.51);
      const arm=group(rig,s*.74,1.59,0);
      part(arm,facet,moss,0,-.09,0,.43,.5,.40,0,0,.18);
      part(arm,facet,blackStone,s*.10,-.49,.075,.36,.52,.37,0,.26,.23);
      part(arm,diamond,core,s*.113,-.50,.393,.12,.175,.074);
      arms.push(arm);
      const leg=group(rig,s*.36,.78,0);
      part(leg,facet,blackStone,0,-.23,0,.31,.49,.34,0,0,.15);
      part(leg,facet,lightStone,0,-.54,.13,.35,.24,.43,0,.19,.23);
      legs.push(leg);
    }
  }
  const rng=random(Math.abs(Math.round(def.x*360+def.z*21)));
  const phase=rng()*6;
  const max=def.type?84:47;
  function animate(t,move,windup,hit,down){
    const wave=Math.sin(t*(move?12:2.1)+phase);
    rig.position.y=Math.abs(wave)*(move?.11:.047);
    head.rotation.y=Math.sin(t*1.4+phase)*.12;head.rotation.x=-windup*.24;
    main.rotation.z=.13+wave*.037+hit*.15;
    if(tail){tail.rotation.y=wave*.34;tail.rotation.x=-windup*.24;rig.rotation.x=windup*.11;}
    legs.forEach((leg,i)=>leg.rotation.x=move?wave*.49*(i%2?1:-1)*(i>1?-1:1):0);
    arms.forEach((arm,i)=>{arm.rotation.x=-windup*2.05+(move?wave*.38*(i%2?1:-1):.06);arm.rotation.z=(i?1:-1)*(.13+windup*.25);});
    rig.scale.setScalar(1-down*.91);rig.rotation.z=down*.92;
  }
  return {...def,root,rig,shadow,animate,hp:max,max,active:false,turn:phase,hit:0,windup:0,attackTimer:0,deadAt:null};
}

export function createEffects(scene){
  const colors={attack:'#f5e6ae',skill:'#9cfde1',burst:'#ffda83',hurt:'#ff9a74',activate:'#c0ffe3'};
  const ringGeometry=new T.TorusGeometry(1,.055,7,46);
  const arcGeometry=new T.TorusGeometry(1,.052,7,32,Math.PI*1.3);
  const sparks=[];
  const rings=[];
  for(let i=0;i<106;i++){
    const mat=new T.MeshBasicMaterial({transparent:true,depthWrite:false,color:0xffffff,blending:T.AdditiveBlending});
    const m=new T.Mesh(diamond,mat);m.visible=false;scene.add(m);sparks.push({m,life:0});
  }
  for(let i=0;i<16;i++){
    const mat=new T.MeshBasicMaterial({transparent:true,depthWrite:false,color:0xffffff,blending:T.AdditiveBlending});
    const m=new T.Mesh(ringGeometry,mat);m.visible=false;scene.add(m);rings.push({m,life:0});
  }
  let sCursor=0,rCursor=0;
  const rng=random(456);
  function spawn(kind,x,y,z,angle=0){
    const color=colors[kind]||colors.skill;
    const count=kind==='burst'?38:kind==='activate'?25:kind==='skill'?20:kind==='hurt'?9:14;
    const max=kind==='burst'?7.5:kind==='activate'?3.8:kind==='skill'?5:2.25;
    for(let i=0;i<count;i++){
      const p=sparks[sCursor++%sparks.length],a=rng()*Math.PI*2;
      const speed=(.3+rng()*.7)*max;
      p.m.visible=true;p.m.material.color.set(color);p.m.material.opacity=.95;
      p.m.position.set(x,y,z);p.vx=Math.cos(a)*speed;p.vz=Math.sin(a)*speed;p.vy=.4+rng()*4;
      p.life=p.max=.23+rng()*.58;p.size=.035+rng()*.12;
    }
    if(kind==='hurt')return;
    const n=kind==='attack'?1:3;
    for(let i=0;i<n;i++){
      const e=rings[rCursor++%rings.length],arc=kind==='attack'||kind==='skill';
      e.m.geometry=arc?arcGeometry:ringGeometry;e.m.visible=true;e.m.material.color.set(color);e.m.material.opacity=.86;
      e.m.position.set(x,y+.2+i*.19,z);
      e.m.rotation.set(-Math.PI/2+(arc?i*.19+.24:0),0,arc?-angle-.61+i*.48:i*.41);
      e.life=e.max=.31+i*.10+(kind==='burst'?.36:0);e.size=max*(1-i*.13);
      e.m.scale.setScalar(arc?.56:.12);
    }
  }
  function update(dt){
    for(const p of sparks){
      if(p.life<=0)continue;
      p.life-=dt;if(p.life<=0){p.m.visible=false;continue;}
      p.m.position.x+=p.vx*dt;p.m.position.z+=p.vz*dt;p.m.position.y+=p.vy*dt;p.vy-=5.8*dt;
      p.m.rotation.x+=dt*6;p.m.rotation.y+=dt*4;p.m.scale.setScalar(p.size*(p.life/p.max+.16));p.m.material.opacity=p.life/p.max;
    }
    for(const e of rings){
      if(e.life<=0)continue;
      e.life-=dt;if(e.life<=0){e.m.visible=false;continue;}
      const u=1-e.life/e.max;e.m.scale.setScalar(.2+e.size*(1-(1-u)**2));e.m.material.opacity=(1-u)*.8;
      e.m.rotation.z+=dt*1.15;e.m.position.y+=dt*.43;
    }
  }
  return {spawn,update};
}
