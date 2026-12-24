let linking=false,firstPin=null
function cancelLink(){
 linking=false;firstPin=null;$('link').textContent='Соединить две точки';$('status').textContent='Щелчок по детали · ЛКМ вращение · колесо масштаб'
}
$('link').onclick=()=>{
 probe=false;if(linking){cancelLink();draw();return}
 deselect(false);stop();accepted=null;resetAxes();ui.reset();$('lift').value=0;linking=true;draw()
 $('link').textContent='Отменить выбор';$('status').textContent='Укажите первую точку на поверхности'
}
function surface(hit){
 if(!hit){
  if(linking)cancelLink()
  if(probe){probe=false;$('probeText').textContent=''}
  $('screw').value=''
  deselect();return
 }
 if(probe)return readPin(hit)
 if(hit?.wire)return pickWire(hit.wire)
 if(!linking)return screwClick(hit)||pick(hit?.part)
 if(!hit)return
 if(h){$('lift').value=0;draw();$('status').textContent='Крышка закрыта. Повторите выбор.';return}
 const pin={pos:add(g.center,mul(hit.point,1/scale)),dir:unit(hit.normal),up:meta.get(hit.part).up,id:hit.part}
 if(!firstPin){firstPin=pin;$('status').textContent=pin.id+' → укажите вторую точку';return}
 if(dist(pin.pos,firstPin.pos)<1){$('status').textContent='Точки слишком близки';return}
 const diameter=+$('diameter').value,net=$('net').value.trim()
 if(!(diameter>=.1&&diameter<=50)||!net){$('status').textContent='Проверьте диаметр и название';return}
 let start=firstPin,end=pin
 if(start.up&&!end.up)[start,end]=[end,start]
 const kind=start.up?'lid':end.up?'bridge':'base'
 let i=lines.length+1;while(lines.some(r=>r.id==='W'+i))i++
 const a=start.pos,b=end.pos,u=mul(start.dir,Math.max(diameter*1.6,3)),v1=mul(end.dir,Math.max(diameter*1.6,3)),p=add(a,u),q=add(b,v1)
 const wire={id:'W'+i,net,d:diameter,kind,a,b,u,v:v1,from:start.id,to:end.id,preview:true}
 const dir=Math.hypot(p[0]-q[0],p[1]-q[1])<.001?[1,0,0]:unit([q[1]-p[1],p[0]-q[0],0])
 function arc(z,extra){
  const dest=rise(q,z),s=Math.max(4,dist(p,dest)*.16)
  const ctrl=add(p,mul(start.dir,s)),last=add(dest,mul(end.dir,s))
  return Array.from({length:33},(_,k)=>{
   const t=k/32,j=1-t
   return p.map((c,m)=>c*j*j*j+3*ctrl[m]*j*j*t+3*last[m]*j*t*t+dest[m]*t*t*t+extra*dir[m]*Math.sin(t*Math.PI)**2)
  })
 }
 wire.points=[a,...arc(0,0),b]
 const P=snapshot();P.wires=[...(P.wires||[]),wire]
 if(kind==='bridge'){
  P.frames=P.frames||{}
  for(const height of heights.length?heights:[H]){
   const frames=P.frames[height]||Array.from({length:21},()=>[])
   const target=Math.max(WireEdit.length(arc(height,0)),WireEdit.length(arc(0,0)))+diameter*2
   frames.forEach((f,j)=>{
    const z=height*j/(frames.length-1)
    let lo=0,hi=target
    for(let k=0;k<19;k++){const a=(lo+hi)/2;if(WireEdit.length(arc(z,a))<target)lo=a;else hi=a}
    f.push(arc(z,hi))
   })
   P.frames[height]=frames
  }
 }
 cancelLink();load(P);$('status').textContent=wire.id+' · эскиз без обхода препятствий'
}
$('removeLink').onclick=()=>{
 const P=snapshot(),last=P.wires?.at(-1)
 if(!last?.preview){$('status').textContent='Нет добавленных вручную связей';return}
 P.wires.pop();if(last.kind==='bridge')for(const fs of Object.values(P.frames))for(const frame of fs)frame.pop()
 delete P.edits[last.id];load(P)
}
document.addEventListener('keydown',e=>{if(e.key==='Escape')cancelLink()})
