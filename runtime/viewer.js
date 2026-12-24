const $=id=>document.getElementById(id),canvas=document.querySelector('canvas'),source='<!doctype html>'+document.documentElement.outerHTML;
const add=(a,b)=>a.map((x,i)=>x+b[i]),sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,k)=>a.map(x=>x*k),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),unit=a=>mul(a,1/(Math.hypot(...a)||1)),cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x],sceneCoords=p=>mul(sub(p,g.center),scale),mix=(p,q,t)=>p.map((x,k)=>x+(q[k]-x)*t),rise=(p,h)=>[p[0],p[1],p[2]+h],dist=(a,b)=>Math.hypot(...sub(a,b));
const fmt=x=>x.toFixed(1),element=(tag,str)=>{const a=document.createElement(tag);a.textContent=str;return a}
let g,scale,v,project,H=0,h=0,ui,parts,meta,lines=[],edits,focus='',filter='',playing=0,colors,heights,selected;
function check(root,title,fn){
 const l=element('label',''),a=element('input','');a.type='checkbox';a.checked=true;a.onchange=()=>fn(a.checked);l.append(a,element('span',title));root.append(l);return a
}
function pick(id){
 if(!id||!meta.has(id))return deselect()
 if(ui?.editing())ui.end()
 activeWire=null;$('wireCard').hidden=true
 tabView(false);selected=id;v.select(id)
 const t=meta.get(id),m=project.metadata?.[id]||{},box=$('selected')
 detailCard(t,m)
 if(soloMode)soloFit();else draw()
 $('search').value='';findParts()
 t.check.closest('details').open=true
 const tree=$('tree'),node=t.check.parentElement
 if(node.getBoundingClientRect().top<tree.getBoundingClientRect().top||node.getBoundingClientRect().bottom>tree.getBoundingClientRect().bottom)
 tree.scrollTop+=node.getBoundingClientRect().top-tree.getBoundingClientRect().top-tree.clientHeight*.35
 const l=element('label',''),c=element('input','');c.type='checkbox';c.checked=t.up;c.disabled=!!lines.length;c.onchange=()=>{for(const p of project.parts)if(p[0]===id)p[3]=+c.checked;t.up=c.checked;draw()};l.append(c,'Двигать с крышкой');if(!lines.length)box.append(l)
}
function visible(p,on){if(soloMode){leaveSolo();draw()}p.check.checked=on;v.setVisible(p.id,!!on)}
function stop(){clearInterval(playing);playing=0;$('play').textContent='▶'}
const axes=['tx','ty','ax','ay'],controls=[...axes,'screw','blade','grip','width','pull','angle','rod','thick']
function state(){return Object.fromEntries(controls.map(id=>[id,$(id).value]))}
function resetAxes(){for(const id of axes)$(id).value=0}
function setupTilt(P){accepted=null;playDir=1;
 resetAxes();$('screw').replaceChildren(new Option('Без инструмента',''))
 for(const id of Object.keys(P.toolSeats||{}))$('screw').add(new Option(id,id))
 for(const id of controls)if(P.angles?.[id]!=null)$(id).value=P.angles[id]
 $('toolBox').hidden=!P.toolSeats
}
for(const id of controls)$(id).oninput=()=>{stop();draw()}
$('straight').onclick=()=>{stop();resetAxes();accepted=null;draw()}
const motionIds=['lift',...axes]
let accepted=null,blocked='',playDir=1
function remaining(q){
 const T=transform(q[0],q.slice(1))
 let mm=Infinity,id=''
 for(const r of lines){
  if(!r.dynamic)continue
  const p=r.points,n=p.length-2
  // The straight tails at the two terminals cannot be used for slack.
  const length=Math.max(r.minimum,r.nominal+(edits[r.id]?.delta||0))
  const free=length-dist(p[0],p[1])-dist(p[n],p[n+1])-dist(p[1],T.point(p[n]))
  if(free<mm){mm=free;id=r.id}
 }
 return {id,mm}
}
function constrain(){
 const target=motionIds.map(id=>+$(id).value)
 let from=accepted
 if(!from||from[0]>H||remaining(from).mm<0){
  from=[target[0],0,0,0,0]
  if(remaining(from).mm<0)from=[0,0,0,0,0]
 }
 const steps=Math.max(...target.map((v,i)=>Math.abs(v-from[i])))
 let ok=from
 blocked=''
 for(let i=1;i<=steps;i++){
  const q=target.map((v,j)=>Math.round(from[j]+(v-from[j])*i/steps))
  const next=remaining(q)
  if(next.mm<0){
   blocked=next.id
   if(playing){playDir=target[0]>from[0]?-1:1;stop()}
   break
  }
  ok=q
 }
 accepted=ok
 motionIds.forEach((id,i)=>{if(target[i]!==ok[i])$(id).value=ok[i]})
 const {id,mm}=remaining(ok),box=$('slack')
 box.hidden=!id
 box.style.color=blocked?'#a13215':mm<3?'#a45900':'#00645c'
 box.textContent=blocked?'Предел хода · '+blocked+' удерживает крышку':id+' · запас '+fmt(Math.max(0,mm))+' мм'
}

function transform(z,values=axes.map(id=>+$(id).value)){
 const [x,y,a,b]=values,[A,B]=[a,b].map(t=>t*Math.PI/180)
 const c=Math.cos(A),s=Math.sin(A),u=Math.cos(B),v=Math.sin(B)
 const R=[[u,0,-v],[v*s,c,u*s],[v*c,-s,u*c]],rot=q=>add(add(mul(R[0],q[0]),mul(R[1],q[1])),mul(R[2],q[2]))
 const pivot=project.pivot||g.center,delta=[x,y,z],point=q=>add(add(pivot,delta),rot(sub(q,pivot)))
 const inv=q=>R.map(col=>dot(col,q))
 return {R,rot,inv,point,offset:sceneCoords(point(g.center)),active:!!(a||b||x||y)}
}
function tiltedPath(path,T,z,len){
 const n=path.length-1
 const q=path.map((pt,i)=>{
  if(i<2)return pt
  const w=Math.min(1,(i-1)/(n-2))
  return mix(pt,T.point(rise(pt,-z)),w*w*(3-2*w))
 })
 return WireEdit.fit(q,zero,len)
}
// Cylinder vs triangle in tool coordinates. Clip to two axial planes before testing the disk.
function hitTool(V,F,l,h,r){
 let lo=Infinity,hi=-Infinity,x=Infinity,X=-Infinity,y=Infinity,Y=-Infinity
 for(const p of V){lo=Math.min(lo,p[2]);hi=Math.max(hi,p[2]);x=Math.min(x,p[0]);X=Math.max(X,p[0]);y=Math.min(y,p[1]);Y=Math.max(Y,p[1])}
 if(hi<l||lo>h||x>r||X< -r||y>r||Y< -r)return false
 for(const f of F){
  let poly=f.map(i=>V[i])
  if(poly.every(p=>p[2]<l)||poly.every(p=>p[2]>h))continue
  for(const z of [l,h]){
   const out=[]
   for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],ina=z===l?a[2]>=l:a[2]<=h,inb=z===l?b[2]>=l:b[2]<=h
    if(ina)out.push(a)
    if(ina!==inb)out.push(mix(a,b,(z-a[2])/(b[2]-a[2])))
   }
   poly=out
  }
  let pos=false,neg=false
  for(let i=0;i<poly.length;i++){
   const [a,b]=poly[i],[c,d]=poly[(i+1)%poly.length],dx=c-a,dy=d-b
   let t=Math.max(0,Math.min(1,-(a*dx+b*dy)/(dx*dx+dy*dy||1)))
   if((a+dx*t)**2+(b+dy*t)**2<=r*r)return true
   if(a*d-b*c>0)pos=true
   if(a*d-b*c<0)neg=true
  }
  if(poly.length>=3&&pos!==neg)return true
 }
 return false
}
function screwClick(hit){
 if(!hit||!project.toolSeats||!meta.get(hit.part)?.up)return false
 const p=add(g.center,mul(hit.point,1/scale))

 const key=Object.keys(project.toolSeats).find(k=>{
  const q=project.toolSeats[k];return Math.abs(q[2]-p[2])<4&&Math.hypot(q[0]-p[0],q[1]-p[1])<2.6
 })
 if(!key)return false
 deselect(false);stop();$('extras').open=true;$('screw').value=key;$('pull').value=0;draw()
 $('toolBox').scrollIntoView({block:'nearest'})
 return true
}
$('heads').onclick=()=>{
 stop();filter='lid';focus='';v.reset();v.setView('back')
 for(const t of meta.values())visible(t,t.up)
 $('vis').checked=false;draw()
}
$('seeTool').onclick=()=>{
 stop();filter='inside';focus='';v.reset()
 v.setView(Math.abs(Math.cos(+$('angle').value*Math.PI/180))>.707?'top':'right')
 for(const t of meta.values())visible(t,!t.wall)
 $('vis').checked=true;draw()
}
$('backTool').onclick=()=>{
 stop();filter='all';focus='';v.reset()
 for(const t of meta.values())visible(t,true)
 $('vis').checked=true;draw()
}
// Clip a triangle or segment against a swept plate strip in tool coordinates.
function overlaps(poly,box,pad=0){
 for(let j=0;j<3;j++)for(const sign of [-1,1]){
  const bound=sign*box[j+(sign>0?3:0)]+pad
  if(poly.every(p=>sign*p[j]<=bound))continue
  const next=[]
  for(let i=0;i<poly.length;i++){
   const a=poly[i],b=poly[(i+1)%poly.length],m=sign*a[j]-bound,n=sign*b[j]-bound
   if(m<=0)next.push(a)
   if((m<=0)!==(n<=0))next.push(mix(a,b,m/(m-n)))
  }
  if(!next.length)return false
  poly=next
 }
 return true
}
function tool(T,d){
 const key=$('screw').value,tip=project.toolSeats?.[key],txt=$('toolText')
 $('toolDims').hidden=!tip;txt.textContent=''
 if(!tip){
  $('status').textContent=activeWire||selected?'H — скрыть или вернуть    ·    F — отдельно    ·    Клик по фону — снять выбор':h?'Крышка поднята на '+h+' мм. Выберите жилу или деталь на модели.':'Укладка при закрытой крышке. Для сравнения нажмите «Запомнить» и измените высоту.'
  return
 }
 const val=id=>+$(id).value,L=val('blade'),G=val('grip'),D=val('width'),pull=val('pull'),R=val('rod')/2,t=val('thick')/2
 $('totalTool').textContent='Общая длина '+(L+G)+' мм'
 const ang=val('angle')*Math.PI/180,c=Math.cos(ang),s=Math.sin(ang)
 const at=z=>T.point(rise(tip,-z)),origin=at(0)
 const local=q=>[c*q[0]+s*q[1],-s*q[0]+c*q[1],-q[2]]
 const world=([x,y,z])=>T.point(add(tip,[x*c-y*s,x*s+y*c,-pull-z]))
 const half=[[0,0],[6,.01],[12,.043],[17,.09],[20.7,.126],[12.6,.21],[12.6,.38],[21,.46],[30.4,.38],[31,.44],[31.2,.51],[30.6,.59],[29.1,.68],[26,.773],[18.6,.658],[10,.68],[7.6,.81],[13.4,.94],[9,.977],[4,.995],[0,1]]
 const outline=[...half,...half.slice(1,-1).reverse().map(([x,z])=>[-x,z])].map(([x,z])=>[x*D/62.4,L+z*G])
 const hex=Array.from({length:6},(_,i)=>[D*.092*Math.cos(i*Math.PI/3),L+G*(.49+.098*Math.sin(i*Math.PI/3))])
 const edges=[outline,hex].flatMap(a=>a.map((p,i)=>[p,a[(i+1)%a.length]]))
 const levels=[...new Set(edges.map(([[x,z]])=>+z.toFixed(7)))].sort((a,b)=>a-b)
 const boxes=[],faces=[]
 function quad(a,b,c,e){faces.push([a,b,c],[a,c,e])}
 for(const [[a,b],[x,z]] of edges)quad([a,-t,b],[x,-t,z],[x,t,z],[a,t,b])
 for(let i=1;i<levels.length;i++){
  const z=levels[i-1],Z=levels[i],mid=(z+Z)/2
  const cuts=edges.filter(([[,u],[,v]])=>(u<mid)!==(v<mid)).map(([[x,u],[y,v]])=>h=>x+(y-x)*(h-u)/(v-u)).sort((a,b)=>a(mid)-b(mid))
  for(let j=0;j<cuts.length;j+=2){
   const a=cuts[j],b=cuts[j+1]
   for(const y of [-t,t])quad([a(z),y,z],[b(z),y,z],[b(Z),y,Z],[a(Z),y,Z])
   const N=Math.ceil(Math.max(Z-z,Math.abs(a(Z)-a(z)),Math.abs(b(Z)-b(z)))/1.2)
   for(let k=0;k<N;k++){
    const u=z+(Z-z)*k/N,v=z+(Z-z)*(k+1)/N
    boxes.push([Math.min(a(u),a(v)),-t,u,Math.max(b(u),b(v)),t,v+pull])
   }
  }
 }
 const hits=new Set(),hull=[-D/2,-t,L,D/2,t,L+G+pull]
 const plate=pts=>overlaps(pts,hull)&&boxes.some(b=>overlaps(pts,b))
 for(const [id,title,color,up,vs,fs] of project.parts){
  const pts=vs.map(q=>local(up?sub(q,tip):T.inv(sub(q,origin))))
  if(hitTool(pts,fs,.1,L+pull,R)){hits.add(title);continue}
  if(hull.some((val,k)=>pts.every(q=>k<3?q[k]<val:q[k-3]>val)))continue
  for(const f of fs)if(plate(f.map(i=>pts[i]))){hits.add(title);break}
 }
 const A=at(.1),B=at(L+pull)
 for(const w of lines){
  const pts=w.path.map(q=>local(T.inv(sub(q,origin))))
  for(let i=1;i<w.path.length;i++){
   const edge=[pts[i-1],pts[i]]
   if(WireEdit.separation(A,B,w.path[i-1],w.path[i])<R+w.d/2||(overlaps(edge,hull,w.d/2)&&boxes.some(b=>overlaps(edge,b,w.d/2)))){hits.add(w.id);break}
  }
 }
 const rgb=hits.size?[.99,.29,.12]:[.06,.77,.68]
 function tri(f,col){
  const [a,b,c]=f.map(world),n=unit(cross(sub(b,a),sub(c,a)))
  for(const p of [a,b,c])d.push(...sceneCoords(p),...n,...col)
 }
 for(const f of faces)tri(f,rgb)
 const ring=(z,r,star=false)=>Array.from({length:32},(_,i)=>{
  const a=i*Math.PI/16,u=star&&i%8>1&&i%8<7?r*.38:r
  return [u*Math.cos(a),u*Math.sin(a),z]
 })
 const rings=[ring(0,.35*R,true),ring(3,R,true),ring(6,R),ring(L-1,R),ring(L+1,R*1.35),ring(L+4,R)]
 for(let i=1;i<rings.length;i++)for(let k=0;k<32;k++){
  const j=(k+1)%32,a=rings[i-1],b=rings[i],col=hits.size?rgb:[.68,.78,.85]
  tri([a[k],a[j],b[j]],col);tri([a[k],b[j],b[k]],col)
  if(i===1)tri([a[k],a[j],[0,0,0]],col)
  if(i===5)tri([b[k],b[j],[0,0,L+4]],col)
 }
 txt.style.color=hits.size?'#b3351c':'#006e66'
 txt.textContent=hits.size?'Мешают · '+[...hits].join(', '):'На прямом ходе помех не найдено'
 $('status').textContent=key+' · '+(L+G)+' мм · '+txt.textContent
}

function assess(T,d){
 for(const id of controls)if(id!=='screw')$(id+'V').textContent=$(id).value+(id.startsWith('a')?'°':' мм')
 const deficits=lines.filter(r=>r.short>.05).map(r=>r.id+' +'+fmt(r.short)+' мм')
 const msgs=[]
 const pairs=lines.filter(r=>r.warning)
 $('pairInfo').textContent=pairs.length?'Пересекаются жилы · '+pairs.map(r=>r.id).join(', '):''
 $('pairInfo').style.color='#b3351c'
 if(project.rim&&Math.min(...project.rim.corners.map(q=>T.point(q)[2]))<project.rim.z-.01)msgs.push('Край ниже борта')
 if(deficits.length)msgs.push('Не хватает длины · '+deficits.join(', '))
 $('warn').textContent=msgs.join(' / ')
 tool(T,d)
}

function show(mode){$('screw').value='';deselect(false);accepted=null;resetAxes();
 stop();filter=mode;focus='';$('selected').hidden=true;v.select(null)
 for(const p of meta.values())visible(p,mode==='bare'||mode==='all'||mode==='inside'&&!p.wall||mode==='lid'&&p.up||mode==='base'&&!p.up)
 $('vis').checked=mode!=='bare';$('lift').value=0;v.reset();if(mode==='lid')v.setView('back');if(mode==='base')v.setView('front');draw()
}
const rgb=c=>c.replace('#','').match(/../g).map(s=>parseInt(s,16)/255)
function load(P){
 if(!P.parts?.length)throw Error('Нужны parts')
 const pos=[],col=[],components=[],groups=new Map()
 for(const [id,title,color,up,vertices,faces] of P.parts){
  if(typeof id!=='string'||!id||!/^#?[a-f0-9]{6}$/i.test(color)||!vertices.length||!faces.length)throw Error('Ошибка детали '+id)
  if(!groups.has(id))groups.set(id,{id,title,up:!!up,wall:P.walls?.includes(id),chunks:[]})
  groups.get(id).chunks.push([vertices,faces,rgb(color)])
 }
 for(const p of groups.values()){
  const first=pos.length/3
  for(const [vs,fs,c] of p.chunks)for(const f of fs){
   if(f.length!==3)throw Error('Нужны треугольники')
   for(const i of f){const pt=vs[i];if(pt?.length!==3||!pt.every(Number.isFinite))throw Error('Координаты '+p.id);pos.push(...pt);col.push(...c)}
  }
  components.push({first,count:pos.length/3-first,id:p.id})
 }
 const hs=Object.keys(P.frames||{}).map(Number).sort((a,b)=>a-b)
 const ids=new Set()
 let index=0
 const rows=(P.wires||[]).map(r=>{
  if(!r.points||r.points.length<5||!(r.d>0)||ids.has(r.id)||Object.hasOwn(Object.prototype,r.id))throw Error('Неверная жила '+r.id)
  ids.add(r.id)
  const dynamic=r.kind==='bridge',ix=dynamic?index++:-1
  if(dynamic&&(!hs.length||hs.some(k=>!P.frames[k].every(f=>f[ix]?.length===r.points.length-2))))throw Error('Нет кадров для '+r.id)
  return {...r,ix,dynamic}
 })
 if(ui)cancelLink();stop();ui?.reset();v?.dispose();project=P;meta=groups;parts=components;lines=rows;heights=hs;edits=Object.assign(Object.create(null),P.edits||{});focus=filter='';selected=null
 g={positions:new Float32Array(pos),colors:new Float32Array(col),parts,hasColors:true};WebEngine3D.normalizeGeometry(g);g.normalized=true;scale=1.75/Math.max(...g.dimensions)
 v=WebEngine3D.createRenderer(canvas,g,{onSurface:surface})
 $('title').textContent=document.title=P.title||'Сборка';$('dims').textContent=(P.size||g.dimensions).map(a=>+a.toFixed(1)).join(' × ')+' мм'
 $('tip').textContent=P.about||'Детали включаются по отдельности. Для импортированных STL можно назначить движение через карточку детали.';$('note').textContent=P.note||'Единицы модели — миллиметры.'
 for(const id of ['walls','list','nets','lines','height'])$(id).replaceChildren()
 $('selected').hidden=true;$('count').textContent=parts.length
 for(const t of meta.values()){
  t.check=check($(t.wall?'walls':'list'),t.title,on=>visible(t,on))
  const span=t.check.nextSibling;span.style.cursor='pointer';span.onclick=e=>{e.preventDefault();pick(t.id)}
 }
 $('wallBox').hidden=!$('walls').children.length;$('wires').hidden=!lines.length;$('vis').checked=true
 colors=new Map()
 for(const r of lines){
  if(!colors.has(r.net)){
   const color=P.colors?.[r.net]||['#137bbf','#e88129','#2ca475','#8572bb'][colors.size%4]
   const c=check($('nets'),r.net,draw);colors.set(r.net,{color,c})
  }
  const b=element('button',r.id);$('lines').append(b);r.btn=b;b.onclick=()=>{$('group').value=groupFilter='';colors.get(r.net).c.checked=true;filter='';focus=focus===r.id?'':r.id;$('vis').checked=true;draw()}
 }
 for(const k of hs)$('height').add(new Option(k+' мм',k))
 $('height').hidden=!hs.length;$('height').value=hs.includes(P.height)?P.height:hs[0]
 if(!hs.length)$('height').parentElement.hidden=true;else $('height').parentElement.hidden=false
 prepareClassic();setupTilt(P);height(P.lift??0)
}
function height(open){
 stop();H=+$('height').value||project.travel||80;$('lift').max=H;$('lift').value=Math.min(open,H)
 for(const r of lines){
  const p=r.points,n=p.length-2;r.minimum=0;r.nominal=WireEdit.length(p)
  if(r.dynamic){
   r.curves=project.frames[H];const q=r.curves.at(-1)[r.ix]
   r.nominal=WireEdit.length([p[0],...q,rise(p.at(-1),H)])
   r.minimum=dist(p[0],p[1])+dist(p[n],p[n+1])+Math.max(dist(p[1],p[n]),dist(p[1],rise(p[n],H)))+.001
  }
 }
 draw()
}
const zero={offset:[[0,0,0],[0,0,0]]}
function pose(r,z,T=transform(z)){
 const p=r.points;let base=p
 if(r.dynamic){
  const a=r.curves,f=z/H*(a.length-1),j=Math.min(a.length-2,Math.floor(f)),b=a[j][r.ix],c=a[j+1][r.ix]
  base=WireEdit.fit([p[0],...b.map((q,i)=>mix(q,c[i],f-j)),rise(p.at(-1),z)],zero,r.nominal)
 }else if(r.kind==='lid')base=p.map(q=>rise(q,z))
 const length=Math.max(r.minimum,r.nominal+(edits[r.id]?.delta||0))
 let path=WireEdit.fit(base,edits[r.id],length,z/H)
 if(T.active&&r.dynamic)path=tiltedPath(path,T,z,length)
 else if(T.active&&r.kind==='lid')path=path.map(q=>T.point(rise(q,-z)))
 const short=Math.max(0,WireEdit.length(path)-length)
 return {id:r.id,d:r.d,base,path,short,length,nominal:r.nominal,minimum:r.minimum}
}
function report(all){
 const bins=new Map(),peers=new Map(all.map(r=>[r.id,new Set()]));let pairs=0
 for(const r of all){
  let R=Infinity
  for(let i=1;i<r.path.length;i++){
   const a=r.path[i-1],b=r.path[i],d=r.d/2
   if(i>1){const u=sub(a,r.path[i-2]),v=sub(b,a),l=Math.hypot(...cross(u,v));if(l>1e-8)R=Math.min(R,Math.hypot(...u)*Math.hypot(...v)*dist(r.path[i-2],b)/(2*l))}
   const lo=a.map((t,k)=>Math.floor((Math.min(t,b[k])-d)/12)),hi=a.map((t,k)=>Math.floor((Math.max(t,b[k])+d)/12))
   for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++){
    const key=x+','+y+','+z
    if(!bins.has(key))bins.set(key,[])
    const list=bins.get(key)
    for(const o of list)if(r!==o.r&&!peers.get(r.id).has(o.r.id)&&WireEdit.separation(a,b,o.a,o.b)<d+o.r.d/2-1e-6){
     peers.get(r.id).add(o.r.id);peers.get(o.r.id).add(r.id);pairs++
    }
    list.push({r,a,b})
   }
  }
  r.radius=R
 }
 for(const r of all)r.warning=[...peers.get(r.id)].join(', ')
 return pairs
}
function draw(){constrain();
 h=+$('lift').value;$('mm').textContent=h+' мм';const T=transform(h);v.moveLid([...meta.values()].filter(t=>t.up).map(t=>t.id),h*scale,T)
 const d=[],ranges=[];let total=0,moving=0
 for(const r of lines){Object.assign(r,pose(r,h,T));total+=r.length;if(r.dynamic)moving+=r.length}
 const pairs=report(lines)
 for(const r of lines){
  const {color,c}=colors.get(r.net)
  r.visible=(!groupFilter||(r.group||r.net)===groupFilter)&&$('vis').checked&&c.checked&&(!focus||r.id===focus)&&(!(filter==='lid'||filter==='base')||r.kind===filter)
  r.visible=soloMode?r===activeWire:r.visible&&!mutedWires.has(r.id)
  if(r.visible){
   const first=d.length/9
   cable(r.path,r.d/2,activeWire===r&&!soloMode?'#04cbb1':ui?.reference()===r.id?'#fc8c24':color,d)
   if(!probe&&!linking)ranges.push({first,count:d.length/9-first,id:r.id})
  }
  r.btn.textContent=r.id+'　'+fmt(r.length)+'　R '+fmt(r.radius)+(r.warning?' !':'')
  r.btn.title=r.warning;r.btn.style.borderLeft='5px solid '+color
 }
 $('numbers').textContent=lines.length+' жил · '+fmt(total)+' мм　/　'+pairs+' пар пересечений. Между частями '+fmt(moving)+' мм.'
 classic(total,pairs);syncChoice();assess(T,soloMode?[]:d);v.setOverlay(new Float32Array(d),ranges);ui?.paint()
}
function writeMany(map){for(const [id,op] of Object.entries(map))if(op)edits[id]=op;else delete edits[id];draw()}
