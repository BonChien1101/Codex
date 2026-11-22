import * as T from './vendor/three.module.min.js';
import {bounds,clamp,elevation,groundColor,path,river,shrines} from './world.js';

export const icon=(n)=>`<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const $=id=>document.getElementById(id);
const mapColors=new T.Color();
const w=bounds.maxX-bounds.minX, h=bounds.maxZ-bounds.minZ;
const objectives=[
  'Đến bia đá cổ trong thung lũng.',
  'Hạ ba quái vật để thu Mảnh Đá Sao.',
  'Đánh thức hai bia còn lại của thung lũng.',
  'Các bia đã sáng. Tiếp tục khám phá thung lũng.'
];
const descriptions=[
  'Aerin cảm nhận được gió phát ra từ Bia Bình Minh. Hãy đến gần và chạm vào viên đá.',
  'Sức mạnh của bia làm thức tỉnh những sinh vật canh giữ. Hạ ba quái vật để thu ba Mảnh Đá Sao.',
  'Mang các mảnh đá đến Bia Dòng Ngân và Bia Vọng Tinh để khôi phục dòng gió cổ.'
];

function makeMap(){
  const canvas=document.createElement('canvas');
  canvas.width=540;canvas.height=505;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(canvas.width,canvas.height);
  for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
    const wx=bounds.minX+x/(canvas.width-1)*w,wz=bounds.minZ+y/(canvas.height-1)*h;
    const alt=elevation(wx,wz),water=alt<-.5,i=(x+y*canvas.width)*4;
    groundColor(wx,wz,alt,mapColors);
    mapColors.convertLinearToSRGB();
    const level=alt/1.8, contour=level-Math.floor(level)<.049 && !water;
    const brighten=clamp((elevation(wx-.6,wz-.6)-alt)*13,-12,12)+(contour?24:0);
    const roads=Math.abs(wx-path(wz))<.50&&Math.abs(wz-river(wx))>8.5;
    image.data[i]=water?48:roads?183:mapColors.r*117+24+brighten;
    image.data[i+1]=water?111:roads?165:mapColors.g*137+39+brighten;
    image.data[i+2]=water?117:roads?111:mapColors.b*106+29+brighten;
    image.data[i+3]=255;
  }
  ctx.putImageData(image,0,0);return canvas;
}
function diamond(ctx,x,y,r,color){
  ctx.fillStyle=color;ctx.strokeStyle='#1d322a';ctx.lineWidth=1.3;
  ctx.beginPath();ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();ctx.fill();ctx.stroke();
}
function playerArrow(ctx,x,y,rotation,scale){
  ctx.save();ctx.translate(x,y);ctx.rotate(-rotation+Math.PI);ctx.scale(scale,scale);ctx.beginPath();
  ctx.moveTo(0,-10);ctx.lineTo(6,7);ctx.lineTo(0,4);ctx.lineTo(-6,7);ctx.closePath();
  ctx.strokeStyle='#254036';ctx.lineWidth=2;ctx.fillStyle='#fff5c8';ctx.stroke();ctx.fill();ctx.restore();
}
const storageKey='asterveil-journey-v1';
export function loadState(){
  const blank={stage:0,activated:[],kills:0,shards:0,flowers:0,collected:[],chests:[],xp:0,x:0,z:22,quality:'auto',sound:false};
  try{
    const data=JSON.parse(localStorage.getItem(storageKey));
    if(data&&Number.isInteger(data.stage)&&data.stage>=0&&data.stage<=3 && ['activated','collected','chests'].every(k=>Array.isArray(data[k])))return {...blank,...data};
  }catch{}
  return blank;
}
export function saveState(data){
  try{localStorage.setItem(storageKey,JSON.stringify(data));}catch{}
}
export function createUI(api){
  const quest=$('objective'),distance=$('distance'),zone=$('zone'),clock=$('clock'),clockIcon=$('clock-icon');
  const map=$('minimap'),ctx=map.getContext('2d'),base=makeMap(),labels=$('world-labels'),toast=$('toast');
  const interact=$('interaction'),menu=$('menu'),content=$('menu-content'),tabs=[...document.querySelectorAll('[data-tab]')];
  const bars={health:$('health-fill'),text:$('health-text'),stamina:$('stamina-fill'),level:$('level')};
  const cds=Object.fromEntries([...document.querySelectorAll('[data-act] .cooldown')].map(el=>[el.parentElement.dataset.act,el]));
  let activePanel='',toastTimer=0;
  const mapX=x=>(x-bounds.minX)/w*base.width,mapY=z=>(z-bounds.minZ)/h*base.height;
  function updateMap(data,pos,target,large){
    const element=large?content.querySelector('canvas'):map;
    if(!element)return;
    const c=large?element.getContext('2d'):ctx,cw=element.width,ch=element.height;
    c.clearRect(0,0,cw,ch);c.fillStyle='#273f34';c.fillRect(0,0,cw,ch);
    const sx=large?0:mapX(pos.x)-62,sy=large?0:mapY(pos.z)-62;
    const sw=large?base.width:124,sh=large?base.height:124;
    c.drawImage(base,sx,sy,sw,sh,0,0,cw,ch);
    const px=x=>(mapX(x)-sx)/sw*cw,py=z=>(mapY(z)-sy)/sh*ch;
    if(!large){
      c.strokeStyle='#e7e4af33';c.lineWidth=2;
      for(const r of [53,103,149]){c.beginPath();c.arc(cw/2,ch/2,r,0,Math.PI*2);c.stroke();}
      c.beginPath();c.moveTo(cw/2,0);c.lineTo(cw/2,ch);c.moveTo(0,ch/2);c.lineTo(cw,ch/2);c.stroke();
    }
    for(const [i,p] of shrines.entries()){
      const x=px(p.x),y=py(p.z);
      if(x<0||x>cw||y<0||y>ch)continue;
      diamond(c,x,y,large?8:10,data.activated.includes(i)?'#a4f8d3':'#ddd6af');
      if(large){c.fillStyle='#fff1cc';c.font='bold 14px Segoe UI';c.fillText(p.name,x+10,y-10);}
    }
    if(target)diamond(c,clamp(px(target.x),16,cw-16),clamp(py(target.z),16,ch-16),large?8:10,'#ffd078');
    playerArrow(c,px(pos.x),py(pos.z),pos.angle,large?1:1.4);
  }
  function updateHud(data,pos,target,player){
    const needed=data.stage===1?Math.min(3,data.kills):0;
    quest.textContent=objectives[data.stage]+(data.stage===1?` (${needed}/3)`:'');
    distance.textContent=target?`${Math.round(Math.hypot(pos.x-target.x,pos.z-target.z))} m`:'Hoàn thành';
    zone.textContent=pos.region;
    bars.health.style.width=100*player.hp/player.max+'%';bars.text.textContent=`${Math.ceil(player.hp)} / ${player.max}`;
    bars.stamina.style.width=player.stamina+'%';bars.level.textContent='Cấp '+player.level;
    for(const k of Object.keys(cds))cds[k].textContent=player[k]>0?Math.ceil(player[k]):'';
    updateMap(data,pos,target,false);
  }
  function setClock(date){
    const h=date.getHours();clock.dateTime=date.toISOString();
    clock.textContent=date.toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    clockIcon.setAttribute('href',h>=6&&h<18?'#i-sun':'#i-moon');
  }
  function showToast(message){
    toast.textContent=message;toast.classList.add('visible');clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>toast.classList.remove('visible'),2600);
  }
  function createLabel(kind,markup){
    const node=document.createElement('div');node.className='world-label '+kind;node.innerHTML=markup;
    node.hidden=true;labels.append(node);return node;
  }
  const point=new T.Vector3();
  function project(node,x,y,z,camera,visible=true){
    if(!visible){node.hidden=true;return;}
    point.set(x,y,z).project(camera);
    node.hidden=point.z>1||point.z< -1||Math.abs(point.x)>1.06||Math.abs(point.y)>1.06;
    if(!node.hidden)node.style.transform=`translate(${(point.x*.5+.5)*innerWidth}px,${(.5-point.y*.5)*innerHeight}px) translate(-50%,-100%)`;
  }
  function setInteract(item){
    interact.hidden=!item;
    if(item)interact.querySelector('span').textContent=item.label;
  }
  function syncSound(){
    const btn=$('sound'),on=api.getState().sound;
    btn.querySelector('use').setAttribute('href',on?'#i-sound':'#i-mute');btn.setAttribute('aria-label',on?'Tắt âm thanh':'Bật âm thanh');
  }
  function showPanel(panel){
    const data=api.getState(),p=api.getPosition(),target=api.getTarget();
    activePanel=panel;
    tabs.forEach(btn=>{btn.classList.toggle('active',btn.dataset.tab===panel);btn.setAttribute('aria-pressed',String(btn.dataset.tab===panel));});
    if(panel==='map'){
      content.innerHTML=`<h2>Thung Lũng Sao</h2><canvas class="menu-map" width="570" height="365" aria-label="Bản đồ thung lũng"></canvas>
        <div class="legend"><span><i>◆</i> Mục tiêu</span><span><i style="color:#a4f8d3">◆</i> Bia đã đánh thức</span></div>
        <div class="legend">${shrines.map((s,i)=>data.activated.includes(i)?`<button class="menu-control" data-teleport="${i}">${icon('pin')} Đến ${s.name}</button>`:'').join('')}</div>`;
      updateMap(data,p,target,true);
      content.querySelectorAll('[data-teleport]').forEach(b=>b.addEventListener('click',()=>{api.teleport(Number(b.dataset.teleport));closePanel();}));
    }else if(panel==='bag'){
      const goods=[['sword','Kiếm Gió','Trang bị'],['star','Mảnh Đá Sao','× '+data.shards],['leaf','Hoa Ngân','× '+data.flowers],['bag','Rương đã mở','× '+data.chests.length]];
      content.innerHTML=`<h2>Túi đồ của Aerin</h2><div class="inventory">${goods.map(([i,n,d])=>`<div class="item">${icon(i)}<strong>${n}</strong><span>${d}</span></div>`).join('')}</div>
        <p>Hoa Ngân hồi 35 HP. Bạn có thể hái thêm dọc đường.</p><button class="menu-control" id="heal" ${data.flowers?'':'disabled'}>${icon('leaf')} Dùng Hoa Ngân</button>`;
      $('heal').addEventListener('click',()=>{if(api.heal())closePanel();});
    }else if(panel==='quests'){
      content.innerHTML=`<h2>Tiếng Gọi Của Đá Sao</h2><ol class="quest-steps">${descriptions.map((d,i)=>`<li class="${data.stage>i?'done':''}">${data.stage>i?'✓ ':''}${d}${i===1?` (${Math.min(3,data.kills)}/3)`:''}</li>`).join('')}</ol>${data.stage===3?'<p>Thung lũng đã được khôi phục. Bạn vẫn có thể tìm rương và khám phá các tàn tích.</p>':''}`;
    }else{
      content.innerHTML=`<h2>Cài đặt</h2><div class="settings-list"><label for="quality">Đồ họa
        <select id="quality"><option value="auto">Tự động</option><option value="low">Nhẹ</option><option value="high">Cao</option></select></label>
        <button class="menu-control" id="menu-sound">${icon(data.sound?'sound':'mute')} ${data.sound?'Tắt':'Bật'} âm thanh</button></div>
        <p><strong>Di chuyển</strong> WASD hoặc phím mũi tên. Giữ Shift để chạy. Nhấn Space để nhảy, rồi nhấn lần nữa khi đang trên không để lượn. Đẩy tới vách đá để leo.</p>
        <p><strong>Chiến đấu</strong> Chuột trái hoặc K để đánh kiếm, E dùng Lưỡi Gió, Q dùng Tâm Bão, F để tương tác. Giữ chuột phải và kéo để xoay góc nhìn.</p>
        <p><strong>Cảm ứng</strong> Dùng cần di chuyển, vuốt trên cảnh để xoay và chạm các nút kỹ năng. Đẩy cần hết cỡ để chạy.</p>
        <p><strong>Giờ thực</strong> Bầu trời và ánh sáng lấy giờ từ thiết bị. Tiến trình được lưu trong trình duyệt này.</p>`;
      $('quality').value=data.quality;
      $('quality').addEventListener('change',e=>api.setQuality(e.target.value));
      $('menu-sound').addEventListener('click',()=>{api.toggleSound();syncSound();showPanel('settings');});
    }
    if(!menu.open){
      setInteract(null);
      menu.showModal();
      api.pause(true);
    }
  }
  function closePanel(){
    menu.close();
    $('stage').focus({preventScroll:true});
    api.pause(false);
    if(api.getPosition().dead)api.recover();
  }
  function togglePanel(panel){if(menu.open&&activePanel===panel)closePanel();else showPanel(panel);}
  tabs.forEach(btn=>btn.addEventListener('click',()=>showPanel(btn.dataset.tab)));
  document.querySelectorAll('[data-panel]').forEach(btn=>btn.addEventListener('click',()=>togglePanel(btn.dataset.panel)));
  document.querySelectorAll('[data-act]').forEach(btn=>btn.addEventListener('click',event=>{
    api.action(btn.dataset.act);
    if(event.detail>0)$('stage').focus({preventScroll:true});
  }));
  $('close-menu').addEventListener('click',closePanel);
  menu.addEventListener('cancel',event=>{event.preventDefault();closePanel();});
  menu.addEventListener('click',e=>{if(e.target===menu){const r=menu.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closePanel();}});
  $('interact').addEventListener('click',()=>api.interact());
  $('sound').addEventListener('click',()=>{api.toggleSound();syncSound();});
  $('fullscreen').addEventListener('click',async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await $('game').requestFullscreen();}catch{showToast('Trình duyệt không cho phép toàn màn hình.');}
  });
  syncSound();
  return {updateHud,setClock,showToast,createLabel,project,setInteract,togglePanel,menu};
}
