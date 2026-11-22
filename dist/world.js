import * as T from './vendor/three.module.min.js';

export const bounds = { minX:-91,maxX:91,minZ:-101,maxZ:68 };
export const spawn = {x:0,z:22};
export const shrines = [
  {x:-5,z:-13,name:'Bia Bình Minh'},
  {x:26,z:-47,name:'Bia Dòng Ngân'},
  {x:-10,z:-75,name:'Bia Vọng Tinh'}
];
export const camps = [
  {x:12,z:5,type:0},{x:17,z:1,type:0},{x:22,z:1,type:1},
  {x:25,z:-26,type:0},{x:29,z:-23,type:0},{x:27,z:-19,type:1},
  {x:2,z:-64,type:1},{x:-4,z:-61,type:0},{x:6,z:-72,type:1},
  {x:-32,z:-19,type:1},{x:-36,z:-22,type:0},{x:42,z:-51,type:1}
];
export const river = x => -38 + Math.sin(x*.066)*7 + Math.sin(x*.16)*1.7;
export const path = z => Math.sin((z-18)*.105)*4.5 + (z< -20 ? Math.min(14,(-20-z)*.3) : 0);
export const clamp = T.MathUtils.clamp;
const smooth = T.MathUtils.smoothstep;
const sand = new T.Color('#bcb273'), grass = new T.Color('#6b9951'), moss = new T.Color('#3e7659');
const cliff = new T.Color('#6d8176'), riverbed = new T.Color('#577c77');

export function random(seed){
  return () => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed/4294967296;
  };
}
const mound = (x,z,ax,az,sx,sz) => Math.exp(-((x-ax)**2/sx+(z-az)**2/sz));
export function elevation(x,z){
  let h = 1.2 + .65*Math.sin(x*.15+z*.07) + .62*Math.cos(z*.12-x*.03) + .17*Math.sin(x*.51-z*.33);
  h += 5.2*mound(x,z,2,26,620,540)+7*mound(x,z,-36,-10,220,700)+8*mound(x,z,35,-13,280,560);
  h += 9.8*mound(x,z,-13,-78,410,470)+9*mound(x,z,46,-69,420,540);
  h += 13*mound(x,z,-70,-43,230,1500)+10*mound(x,z,68,1,660,780);
  const rd=Math.abs(z-river(x));
  return T.MathUtils.lerp(-1.9+.27*Math.sin(x*.36),h,smooth(rd,2.3,11.4));
}
export function region(x,z){
  if(z>-3) return 'Sườn Đồi Bình Minh';
  if(z>river(x)+9) return 'Đồng Cỏ Vọng Phong';
  if(z>-56) return 'Dòng Ngân';
  return 'Tàn Tích Vọng Tinh';
}
export function groundColor(x,z,h,target){
  const noise=.5+.25*Math.sin(x*.19+z*.13)+.16*Math.sin(x*.51-z*.29)+.08*Math.cos(x*.9-z*.68);
  target.copy(grass).lerp(moss,clamp(noise,0,1)).multiplyScalar(.84+noise*.29);
  const rd=Math.abs(z-river(x));
  target.lerp(sand,(1-smooth(Math.abs(x-path(z)),1.05,2.15))*smooth(rd,5,10)*.86);
  target.lerp(riverbed,1-smooth(rd,2,7.5));
  const slope=Math.abs(elevation(x+.45,z)-elevation(x-.45,z))+Math.abs(elevation(x,z+.45)-elevation(x,z-.45));
  target.lerp(cliff,smooth(slope,.6,1.15)*.8);
  return target;
}
export const standard = (color,extra={}) => new T.MeshStandardMaterial({color,roughness:.85,...extra});

function terrain(){
  const tiles=new T.Group(),material=standard(0xffffff,{vertexColors:true});
  const width=(bounds.maxX-bounds.minX)/6,depth=(bounds.maxZ-bounds.minZ)/6,c=new T.Color();
  const normal=new T.Vector3();
  for(let row=0;row<6;row++)for(let col=0;col<6;col++){
    const geometry=new T.PlaneGeometry(width,depth,27,25);
    geometry.rotateX(-Math.PI/2);
    geometry.translate(bounds.minX+(col+.5)*width,0,bounds.minZ+(row+.5)*depth);
    const points=geometry.attributes.position, normals=geometry.attributes.normal, colors=new Float32Array(points.count*3);
    for(let i=0;i<points.count;i++){
      const x=points.getX(i),z=points.getZ(i),y=elevation(x,z);
      points.setY(i,y);
      groundColor(x,z,y,c).toArray(colors,i*3);
      normal.set(elevation(x-.3,z)-elevation(x+.3,z),.6,elevation(x,z-.3)-elevation(x,z+.3)).normalize();
      normals.setXYZ(i,normal.x,normal.y,normal.z);
    }
    geometry.setAttribute('color',new T.BufferAttribute(colors,3));
    tiles.add(new T.Mesh(geometry,material));
  }
  return tiles;
}

const skyUniforms = {
  zenith:{value:new T.Color()},horizon:{value:new T.Color()},sunDirection:{value:new T.Vector3()},
  night:{value:0},warmth:{value:.12}
};
function atmosphere(){
  const material=new T.ShaderMaterial({
    uniforms:skyUniforms,side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 vPoint; void main(){vPoint=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      varying vec3 vPoint; uniform vec3 zenith,horizon,sunDirection; uniform float night,warmth;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
      void main(){
        vec3 d=normalize(vPoint);float y=max(d.y,0.);vec3 c=mix(horizon,zenith,pow(y,.57));
        float light=max(0.,dot(d,sunDirection)); c+=vec3(.9,.52,.23)*warmth*pow(light,7.);
        float disc=smoothstep(.99943,.99968,light);
        c+=mix(vec3(1.,.81,.50),vec3(.52,.77,1.),night)*(disc*.82+pow(light,65.)*.12);
        float angle=atan(d.z,d.x);
        vec2 uv=vec2(angle*4.3,(d.y+.05)*17.);
        float clouds=n(uv)+n(uv*2.1)*.45+n(uv*5.4)*.19;
        float cover=smoothstep(.79,1.12,clouds)*smoothstep(.025,.15,d.y)*(1.-smoothstep(.32,.70,d.y));
        vec3 cloud=mix(vec3(.95,.96,.81),vec3(.16,.24,.34),night);
        c=mix(c,cloud,cover*(.64-night*.23));
        vec2 star=vec2(angle,d.y)*245.;vec2 cell=floor(star);
        float spot=(1.-smoothstep(.05,.15,length(fract(star)-.5)))*step(.987,hash(cell));
        c+=spot*night*smoothstep(.03,.27,d.y)*vec3(.62,.84,1.);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const dome=new T.Mesh(new T.SphereGeometry(255,32,20),material);
  dome.renderOrder=-100;
  return dome;
}
function water(){
  const vertices=[],indices=[];
  const count=180;
  for(let i=0;i<=count;i++){
    const x=bounds.minX+(bounds.maxX-bounds.minX)*i/count;
    const z=river(x);
    vertices.push(x,-.54,z-8.4,x,-.54,z+8.4);
    if(i<count){const a=i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2);}
  }
  const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);
  const uniforms={...T.UniformsUtils.clone(T.UniformsLib.fog),time:{value:0},light:{value:1}};
  const material=new T.ShaderMaterial({
    uniforms,fog:true,transparent:true,depthWrite:false,
    vertexShader:`varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main(){vWorld=position;vec4 mvPosition=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader:`varying vec3 vWorld;uniform float time,light;
      #include <fog_pars_fragment>
      void main(){
        vec3 world=vWorld;
        float a=sin(world.x*1.05+world.z*2.7-time*2.+sin(world.x*.42+time*.7)*1.7);
        float b=sin(world.x*2.45-world.z*.63+time*1.6+sin(world.z*.73)*1.4);
        float gleam=smoothstep(1.54,1.96,a+b);
        float wave=(a+b)*.028;
        vec3 c=mix(vec3(.028,.10,.14),vec3(.09,.54,.55),light)+wave+gleam*vec3(.29,.43,.38)*light;
        gl_FragColor=vec4(c,.91);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const surface=new T.Mesh(geometry,material);
  surface.renderOrder=1;
  return {surface,uniforms};
}

const dummy=new T.Object3D();
function batch(scene,geometry,material,items){
  const mesh=new T.InstancedMesh(geometry,material,items.length);
  for(let i=0;i<items.length;i++){
    const {x,y,z,sx,sy,sz,rx=0,ry=0,rz=0,c}=items[i];
    dummy.position.set(x,y,z);dummy.rotation.set(rx,ry,rz);dummy.scale.set(sx,sy,sz);
    dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    if(c)mesh.setColorAt(i,c);
  }
  mesh.computeBoundingSphere();scene.add(mesh);
  return mesh;
}
function tileBatch(scene,geometry,material,items){
  const tiles=new Map();
  for(const item of items){
    const key=[Math.floor(item.x/27),Math.floor(item.z/27)].join(',');
    if(!tiles.has(key))tiles.set(key,[]);
    tiles.get(key).push(item);
  }
  return [...tiles.values()].map(items=>batch(scene,geometry,material,items));
}
function decorate(scene){
  const rng=random(1989), between=(a,b)=>a+(b-a)*rng();
  const trunks=[],canopies=[],boulders=[],petals=[],grassPatches=[];
  const greens=['#748c43','#938e48','#ab9d50','#5e8b52','#647d42','#52754b'].map(c=>new T.Color(c));
  const florals=['#f0c66b','#f9da93','#eab5af','#c5d5ed','#e6a986'].map(c=>new T.Color(c));
  function tree(x,z,height,amber=false){
    const y=elevation(x,z);
    const bend=between(-.15,.15);
    trunks.push({x,y:y+height*.37,z,sx:height*.075,sy:height*.77,sz:height*.075,rz:bend});
    for(let j=0;j<6;j++){
      const t=j*2.4, r=j?height*between(.11,.30):0;
      canopies.push({x:x+Math.cos(t)*r,y:y+height*(j?between(.71,.91):1.05),z:z+Math.sin(t)*r,sx:height*between(.21,.31),sy:height*between(.18,.27),sz:height*between(.21,.35),ry:t,c:greens[amber?(j%3):3+j%3]});
    }
  }
  for(const [x,z,s] of [[-10,17,5.8],[10,12,5.2],[-17,8,6.7],[17,-7,7.3],[-26,-6,7],[-18,27,8],[23,20,7.9],[-16,-27,5.8],[-9,-48,6],[37,-49,5.9],[-35,-40,6.7],[-28,-60,7.2]])tree(x,z,s,true);
  for(let i=0;i<185;i++){
    const x=between(-87,87),z=between(-95,60);
    if(Math.abs(x-path(z))<5||Math.abs(z-river(x))<10||shrines.some(p=>Math.hypot(x-p.x,z-p.z)<8)||Math.hypot(x,z-19)<17)continue;
    tree(x,z,between(2.4,7.5),rng()>.67);
  }
  for(let i=0;i<292;i++){
    const x=between(-88,88),z=between(-97,61);
    if(Math.abs(x-path(z))<2.8||Math.abs(z-river(x))<3||Math.hypot(x,z-22)<3)continue;
    const s=between(.22,2.35);
    boulders.push({x,y:elevation(x,z)+s*.19,z,sx:s,sy:s*between(.48,1.4),sz:s*between(.68,1.24),ry:between(0,7),rz:between(-.32,.32),c:new T.Color().setHSL(between(.38,.5),.12,between(.35,.59))});
  }
  for(let i=0;i<9200;i++){
    const x=between(-75,75),z=between(-91,54),rd=Math.abs(z-river(x));
    if(Math.abs(x-path(z))<between(.7,2.1)||rd<7.2||shrines.some(p=>Math.hypot(x-p.x,z-p.z)<2.5))continue;
    const y=elevation(x,z),h=between(.23,.79);
    grassPatches.push({x,y,z,sx:between(.25,.52),sy:h,sz:between(.25,.52),ry:between(0,7),c:greens[Math.floor(rng()*greens.length)]});
    if(rng()<.20&&(Math.sin(x*.28-z*.31)+Math.sin(z*.6)>-.10)){
      petals.push({x:x+.08,y:y+h*.82,z,sx:between(.10,.17),sy:between(.10,.18),sz:.13,ry:between(0,7),c:florals[Math.floor(rng()*florals.length)]});
    }
  }
  tileBatch(scene,new T.CylinderGeometry(.61,1,1,5),standard('#685b43'),trunks);
  tileBatch(scene,new T.IcosahedronGeometry(1,1),standard(0xffffff,{flatShading:true}),canopies);
  const rocks=new T.IcosahedronGeometry(1,0);rocks.rotateZ(.3);
  tileBatch(scene,rocks,standard(0xffffff,{flatShading:true}),boulders);
  const blade=new T.BufferGeometry(), points=[];
  for(let j=0;j<4;j++){
    const t=j*2.38,x=Math.cos(t),z=Math.sin(t);
    points.push(z*.12,0,-x*.12,-z*.12,0,x*.12,x*.43,.82+j*.05,z*.53);
  }
  blade.setAttribute('position',new T.Float32BufferAttribute(points,3));blade.computeVertexNormals();
  const grassMat=standard(0xffffff,{side:T.DoubleSide});
  const wind={value:0};
  grassMat.onBeforeCompile=shader=>{
    shader.uniforms.wind=wind;
    shader.vertexShader='uniform float wind;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      transformed.x+=sin(wind*1.6+instanceMatrix[3].x*.63+instanceMatrix[3].z*.14)*position.y*.22;
    `);
  };
  const blades=tileBatch(scene,blade,grassMat,grassPatches);
  const blooms=tileBatch(scene,new T.OctahedronGeometry(1),standard(0xffffff,{flatShading:true,emissive:'#3a2e16',emissiveIntensity:.26}),petals);
  function update(t,camera,detail){
    wind.value=t;
    const reach=detail<.8?37:52;
    for(const tile of blades)tile.visible=tile.boundingSphere.center.distanceToSquared(camera.position)<reach**2;
    for(const tile of blooms)tile.visible=tile.boundingSphere.center.distanceToSquared(camera.position)<(reach-9)**2;
  }
  return update;
}

const stone=standard('#8e9d8f',{flatShading:true});
const pale=standard('#b6b5a0',{flatShading:true});
const brass=standard('#b59a58',{metalness:.34});
const crystal=standard('#97f0d8',{emissive:'#45dcb3',emissiveIntensity:.75,flatShading:true});
const amber=standard('#fce39d',{emissive:'#e9a53e',emissiveIntensity:1,flatShading:true});
function mesh(parent,geo,mat,x,y,z){
  const m=new T.Mesh(geo,mat);m.position.set(x,y,z);parent.add(m);return m;
}
function block(parent,mat,x,y,z,w,h,d){
  return mesh(parent,new T.BoxGeometry(w,h,d),mat,x,y,z);
}
function altar(scene,d,i){
  const group=new T.Group();
  group.position.set(d.x,elevation(d.x,d.z),d.z);
  scene.add(group);
  for(let j=0;j<3;j++)mesh(group,new T.CylinderGeometry(2.22-j*.32,2.37-j*.32,.27,8),j===2?pale:stone,0,.13+j*.25,0);
  const plinth=mesh(group,new T.CylinderGeometry(.73,.97,1.55,6),pale,0,1.43,0);
  plinth.rotation.y=.52;
  mesh(group,new T.CylinderGeometry(.64,.73,.13,6),brass,0,2.17,0);
  const gem=mesh(group,new T.OctahedronGeometry(.68,0),amber,0,3.03,0);gem.scale.y=1.6;
  const ring=mesh(group,new T.TorusGeometry(.97,.035,6,36),brass,0,2.93,0);ring.rotation.x=1.17;
  for(let a=0;a<4;a++){
    const angle=Math.PI*.25+a*Math.PI*.5;
    const m=mesh(group,new T.CylinderGeometry(.17,.25,1.14,5),stone,1.48*Math.sin(angle),1.1,1.48*Math.cos(angle));
    m.rotation.z=.13*Math.sin(angle);
    mesh(group,new T.OctahedronGeometry(.15),crystal,m.position.x,1.79,m.position.z);
  }
  return {...d,index:i,group,gem,ring};
}
function landmarks(scene){
  const rng=random(64);
  const shades=['#789787','#657f7b','#83988b','#91a99b','#68878a'].map(c=>new T.Color(c));
  const rocks=[];
  const rockGeometry=new T.IcosahedronGeometry(1,0); rockGeometry.rotateY(.42);
  for(let i=0;i<78;i++){
    const a=i/78*Math.PI*2,r=103+rng()*63,x=Math.cos(a)*r,z=-15+Math.sin(a)*r;
    const pass=z< -113&&Math.abs(x+9)<58;
    rocks.push({x,y:4+rng()*10-(pass?5:0),z,sx:13+rng()*27,sy:(16+rng()*33)*(pass?.47:1),sz:11+rng()*18,ry:rng()*8,rz:(rng()-.5)*.46,c:shades[i%5]});
  }
  for(const [x,z,h,w,c] of [[-44,-21,26,8,1],[-49,-29,38,10,0],[-39,-29,22,7,2],[43,-25,29,10,1],[49,-34,38,10,2],[62,-43,31,12,0],[-32,-65,32,10,1],[-31,-73,43,11,2],[33,-78,37,7,0],[22,-91,32,8,1],[-58,8,22,10,2],[55,12,24,9,1]]){
    rocks.push({x,y:elevation(x,z)+h*.20,z,sx:w,sy:h*.68,sz:w*1.04,ry:rng()*5,rz:(rng()-.5)*.34,c:shades[c]});
  }
  const cliffMesh=batch(scene,rockGeometry,standard(0xffffff,{flatShading:true}),rocks);
  const solid=[];
  const inners=rocks.slice(78);
  for(const r of inners){solid.push({x:r.x,z:r.z,w:r.sx*.62,d:r.sz*.62,top:r.y+r.sy*.51});}
  const arch=new T.Group();
  arch.position.set(-9,elevation(-9,-77),-77);
  scene.add(arch);
  for(let j=0;j<4;j++)block(arch,stone,0,j*.48,0,19-j*1.35,.48,7-j*.7);
  for(const side of [-1,1]){
    const pier=mesh(arch,new T.CylinderGeometry(.64,1.1,10.6,5),pale,side*6.6,6.6,0);pier.rotation.z=side*.17;
    mesh(arch,new T.OctahedronGeometry(1.14),crystal,side*7.27,12.25,.2).scale.y=1.62;
    block(arch,brass,side*6.65,6.8,1.0,1.05,.28,.27);
  }
  const circle=mesh(arch,new T.TorusGeometry(6.52,.43,5,12),stone,0,10.7,-.5);circle.rotation.z=Math.PI/12;
  mesh(arch,new T.TorusGeometry(5.86,.055,5,60),brass,0,10.7,-.39);
  const orbit=mesh(arch,new T.TorusGeometry(4.9,.055,6,70),crystal,0,10.7,-.28);orbit.rotation.y=.37;
  const core=mesh(arch,new T.OctahedronGeometry(1.22),crystal,0,10.7,0);core.scale.y=1.85;
  for(let i=0;i<14;i++){
    const angle=i/14*Math.PI*2;
    const m=mesh(arch,new T.BoxGeometry(.45,.18,.9),brass,Math.cos(angle)*6.52,10.7+Math.sin(angle)*6.52,.05);m.rotation.z=angle;
  }
  for(const [x,z,w,a] of [[-19,-27,3,.3],[-22,-29,2.8,-.25],[13,-59,3.8,.21],[20,-61,4.4,-.3],[-13,-54,4,.3],[-23,-60,6.4,-.43],[12,-10,4.3,.36],[-14,3,3.4,-.33]]){
    const y=elevation(x,z);
    const pillar=mesh(scene,new T.CylinderGeometry(.48,.8,w,5),stone,x,y+w*.43,z);
    pillar.rotation.z=a;
    mesh(scene,new T.OctahedronGeometry(.44),pale,x-.3,y+w*.91,z);
  }
  const bridge=new T.Group();scene.add(bridge);
  const bx=8,bz=river(bx);
  for(let i=-8;i<=8;i++){
    const z=bz+.97*i,y=.40+1.05*(1-(i/9)**2);
    block(bridge, i%3===0?pale:stone,bx,y,z,3.25,.28,.96);
    for(const sign of [-1,1]){
      if(i%3===0)block(bridge,pale,bx+sign*1.52,y+.49,z,.24,1,.28);
      if(i<8)block(bridge,stone,bx+sign*1.52,y+.7,z+.48,.13,.13,1.00);
    }
  }
  return {solid,orbit,core,cliffMesh};
}
export function surfaceHeight(x,z){
  if(Math.abs(x-8)<1.62 && Math.abs(z-river(8))<8.25){
    const step=Math.round((z-river(8))/.97);
    return Math.max(elevation(x,z),.54+1.05*(1-(step/9)**2));
  }
  return Math.max(-.85,elevation(x,z));
}

function pollen(scene){
  const rng=random(32), count=118, a=new Float32Array(count*3), centers=[];
  for(let i=0;i<count;i++){const x=(rng()-.5)*113,z=rng()*124-88;centers.push([x,elevation(x,z)+rng()*5,z]);}
  const geometry=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(a,3));
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`varying float alpha;void main(){vec4 v=modelViewMatrix*vec4(position,1.);alpha=1.-smoothstep(9.,38.,-v.z);gl_PointSize=clamp(36./-v.z,1.,7.);gl_Position=projectionMatrix*v;}`,
    fragmentShader:`varying float alpha;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(1.,.83,.39,alpha*(1.-smoothstep(0.,.5,d))*.68);}`
  });
  const mesh=new T.Points(geometry,mat);mesh.frustumCulled=false;scene.add(mesh);
  return (t)=>{
    for(let i=0;i<count;i++){const [x,y,z]=centers[i];a[i*3]=x+Math.sin(t*.56+i)*1.2;a[i*3+1]=y+.64*Math.sin(t*.9+i);a[i*3+2]=z+t%10*.14;}
    geometry.attributes.position.needsUpdate=true;
  };
}
export function createWorld(scene){
  const dome=atmosphere(),lake=water(),haze=new T.FogExp2('#b3cab0',.0089);
  scene.fog=haze;scene.add(dome,terrain(),lake.surface);
  const updatePlants=decorate(scene);
  const {solid,orbit,core}=landmarks(scene);
  const points=shrines.map((d,i)=>altar(scene,d,i));
  const animatePollen=pollen(scene);
  const ambient=new T.HemisphereLight('#d8f5ed','#6c5542',2.2);
  const sun=new T.DirectionalLight('#ffebc6',2.1);
  scene.add(ambient,sun);
  const daySky=new T.Color('#4487a8'),dayMist=new T.Color('#b4d1cb');
  const nightSky=new T.Color('#162941'),nightMist=new T.Color('#415e69'),duskMist=new T.Color('#deb386');
  const sundir=skyUniforms.sunDirection.value;
  function timeOfDay(hour){
    const phase=(hour-6)/24*Math.PI*2, high=Math.sin(phase);
    const daylight=smooth(high,-.37,.40), twilight=(1-smooth(Math.abs(high),.04,.47))*.70;
    skyUniforms.zenith.value.copy(nightSky).lerp(daySky,daylight);
    skyUniforms.horizon.value.copy(nightMist).lerp(dayMist,daylight).lerp(duskMist,twilight);
    skyUniforms.night.value=1-daylight;skyUniforms.warmth.value=.085+twilight*.31;
    sundir.set(Math.cos(phase)*(high<-.20?-1:1),Math.max(.09,Math.abs(high)*.65),-.83).normalize();
    haze.color.copy(skyUniforms.horizon.value);
    lake.uniforms.light.value=.36+.64*daylight;
    ambient.intensity=1.75+daylight*.76;
    ambient.color.set('#a4d2f5').lerp(new T.Color('#e4f9ec'),daylight);
    sun.position.copy(sundir).multiplyScalar(50);sun.intensity=.69+daylight*2.05;
    sun.color.set('#95b9ed').lerp(new T.Color('#ffedc5'),daylight).lerp(new T.Color('#ffc08c'),twilight*.8);
  }
  function update(t,camera,active,detail){
    dome.position.copy(camera.position);lake.uniforms.time.value=t;updatePlants(t,camera,detail);
    orbit.rotation.y=t*.31;core.rotation.y=t*.59;core.position.y=10.7+Math.sin(t*.7)*.43;
    for(const p of points){
      p.gem.position.y=3.03+Math.sin(t*1.7+p.index)*.18;
      p.gem.rotation.y=t*.83;p.gem.material=active.includes(p.index)?crystal:amber;
      p.ring.rotation.z=t*.47;p.ring.rotation.x=1.17+Math.sin(t*.55)*.28;
    }
    animatePollen(t);
  }
  return {points,solid,timeOfDay,update};
}
