// LoomKit — no DOM, no dependencies. All distances in millimetres.
(function(root){
'use strict'
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i])
const mul=(a,n)=>a.map(v=>v*n), norm=a=>Math.hypot(...a), mix=(a,b,t)=>add(a,mul(sub(b,a),t))
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
const len=p=>p.slice(1).reduce((s,q,i)=>s+norm(sub(q,p[i])),0)
function check(ok,msg){if(!ok)throw Error(msg)}
function vec(a){check(Array.isArray(a)&&a.length===3&&a.every(Number.isFinite),'Ожидается [x,y,z] · '+a);return a}
function unit(a){check(norm(vec(a))>1e-8,'Нулевой вектор');return mul(a,1/norm(a))}
function box(s){
 check(vec(s).every(x=>x>0),'Размер детали')
 const v=Array.from({length:8},(_,i)=>s.map((x,j)=>i>>j&1?x:0))
 return [v,[[0,2,3,1],[4,5,7,6],[0,1,5,4],[2,6,7,3],[0,4,6,2],[1,3,7,5]].flatMap(([a,b,c,d])=>[[a,b,c],[a,c,d]])]
}
function stl(data){
 const b=data instanceof Uint8Array?data:new Uint8Array(data),d=new DataView(b.buffer,b.byteOffset,b.byteLength)
 const n=b.length>=84?d.getUint32(80,true):0,v=[],f=[]
 if(n&&84+n*50===b.length){
  for(let i=0;i<n;i++)for(let j=0;j<3;j++)v.push([0,4,8].map(k=>d.getFloat32(96+50*i+j*12+k,true)))
 }else for(const m of new TextDecoder().decode(b).matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi))v.push(m.slice(1).map(Number))
 check(v.length>0&&v.length%3===0,'Некорректный STL')
 for(let i=0;i<v.length;i+=3)f.push([i,i+1,i+2])
 return [v,f]
}
function rotate(a,r){
 let v=a.slice()
 for(let i=0;i<3;i++){
  const j=(i+1)%3,k=(i+2)%3,t=r[i]*Math.PI/180,c=Math.cos(t),s=Math.sin(t)
  ;[v[j],v[k]]=[v[j]*c-v[k]*s,v[j]*s+v[k]*c]
 }
 return v
}
// Rectangular assignment. Only explicitly interchangeable terminals enter a pool.
function assign(cost){
 const m=cost[0].length,n=cost.length
 check(m>=n,'Недостаточно свободных клемм')
 const zeros=()=>Array(m+1).fill(0),u=zeros(),v=zeros(),p=zeros(),way=zeros()
 for(let i=1;i<=n;i++){
  p[0]=i
  let j=0
  const best=zeros().fill(Infinity),used=zeros()
  do{
   used[j]=1
   const a=p[j];let delta=Infinity,next=0
   for(let b=1;b<=m;b++)if(!used[b]){
    const x=cost[a-1][b-1]-u[a]-v[b]
    if(x<best[b]){best[b]=x;way[b]=j}
    if(best[b]<delta){delta=best[b];next=b}
   }
   for(let b=0;b<=m;b++)if(used[b]){u[p[b]]+=delta;v[b]-=delta}else best[b]-=delta
   j=next
  }while(p[j])
  do{const k=way[j];p[j]=p[k];j=k}while(j)
 }
 return cost.map((_,i)=>p.indexOf(i+1,1)-1)
}
function route(w,a,b,H,steps){
 check([a.lead,b.lead,w.lead].every(x=>x==null||Number.isFinite(x)&&x>0),'lead > 0');const tail=t=>add(t.p,mul(t.dir,t.lead??w.lead??Math.max(3,1.6*w.d)))
 const A=tail(a), B=tail(b), gap=norm(sub(B,A)), chord=sub(B,A)
 const twist=w.twist,turns=twist?.turns??0
 check(Number.isFinite(turns)&&Math.abs(turns)<=64,'twist.turns')
 const count=Math.max(40,Math.ceil(Math.abs(turns)*20),12*(w.via?.length||0))
 const dir=unit(w.loop||(Math.hypot(...chord.slice(0,2))<.001?[1,0,0]:[-chord[1],chord[0],0]))
 if(twist)check(twist.radius>0&&Number.isFinite(twist.radius)&&Number.isFinite(twist.phase??0),'twist.radius / phase')
 const curves=[]
 for(let j=0;j<=steps;j++){
  const z=H*j/(steps||1),D=add(B,[0,0,z]),s=Math.max(3,norm(sub(D,A))*.22)
  const knots=[A,...(w.via||[]).map((t,i,l)=>add(vec(Array.isArray(t)?t:t.at),[0,0,z*(t.follow??(i+1)/(l.length+1))])),D]
  const tangent=knots.map((q,i,l)=>i===0?mul(a.dir,s):i===l.length-1?mul(b.dir,-s):mul(sub(l[i+1],l[i-1]),.5))
  const origin=twist?.axis?vec(twist.axis[0]):A
  const finish=twist?.axis?add(vec(twist.axis[1]),[0,0,z]):D
  const axis=norm(sub(finish,origin))>.001?unit(sub(finish,origin)):a.dir
  const ex=twist?unit(cross(axis,twist.reference|| (Math.abs(axis[2])<.9?[0,0,1]:[0,1,0]))):dir,ey=cross(axis,ex)
  const curve=[]
  for(let k=0;k<=count;k++){
   const t=k/count,x=t*(knots.length-1),i=Math.min(knots.length-2,Math.floor(x)),f=x-i
   let q=mix(knots[i],knots[i+1],f*f*(3-2*f))
   q=add(q,add(mul(tangent[i],f*(1-f)**2),mul(tangent[i+1],-f*f*(1-f))))
   if(twist){
    const phi=2*Math.PI*turns*t+(twist.phase||0)*Math.PI/180
    const base=twist.axis?mix(origin,finish,t):q
    const coil=add(base,mul(add(mul(ex,Math.cos(phi)),mul(ey,Math.sin(phi))),twist.radius))
    q=mix(q,coil,Math.sin(Math.PI*Math.min(.5,4*t,4*(1-t)))**2)
   }
   curve.push(q)
  }
  curves.push(curve)
 }
 check(curves.every(c=>c.every(q=>q.every(Number.isFinite))),'Недопустимая кривая');const min=Math.max(...curves.map(len)),tails=norm(sub(A,a.p))+norm(sub(B,b.p))
 const target=w.length==null?min+(w.slack??0):w.length-tails
 check(Number.isFinite(target)&&target>=min-1e-6,w.id+' · требуется не менее '+(min+tails).toFixed(2)+' мм при '+H+' мм')
 return curves.map(c=>{
  if(Math.abs(len(c)-target)<1e-6)return c
  function at(h){return c.map((q,i)=>add(q,mul(dir,h*Math.sin(Math.PI*i/count)**2)))}
  let l=0,r=target*2
  for(let i=0;i<22;i++){let m=(l+r)/2;if(len(at(m))<target)l=m;else r=m}
  return at(r)
 })
}
function compile(spec,assets={}){
 const {title,about,heights=[40,60,80,90],steps=12}=spec
 check(heights.length&&new Set(heights).size===heights.length&&heights.every(h=>Number.isInteger(h)&&h>0)&&Number.isInteger(steps)&&steps>0,'heights / steps')
 const height=spec.height??heights.at(-1)
 check(heights.includes(height),'height отсутствует в heights')
 const P={title,about,extras:spec.extras,bomNote:spec.bomNote,height,lift:spec.lift??height,parts:[],metadata:Object.create(null),walls:[],wires:[],colors:spec.colors||{},frames:{},boxes:[],pivot:spec.pivot}
 const ports=new Map(),used=new Set(),ids=new Set()
 for(const [id,o] of Object.entries(spec.parts)){
  check(!id.includes('.')&&id,'ID детали без точки')
  const rot=q=>rotate(vec(q),vec(o.rotate||[0,0,0])),point=q=>add(rot(q),vec(o.at||[0,0,0]))
  const [vs,fs]=o.box?box(o.box):o.mesh||stl(assets instanceof Function?assets(o.file):assets[o.file])
  const color=(o.color||'86a7b3').replace(/^#/,'')
  check(/^[0-9a-f]{6}$/i.test(color)&&vs.length&&fs.length&&fs.every(f=>f.length===3&&f.every(i=>Number.isInteger(i)&&vs[i])),'Сетка или цвет '+id)
  const V=vs.map(point);(P.transforms??=Object.create(null))[id]={at:o.at||[0,0,0],rotate:o.rotate||[0,0,0]}
  P.parts.push([id,o.name||id,color,+!!o.moving,V,fs])
  if(o.wall)P.walls.push(id)
  if(o.meta)P.metadata[id]=o.meta
  if(o.box||o.obstacle)P.boxes.push([+!!o.moving,...[Math.min,Math.max].map(fn=>[0,1,2].map(k=>V.reduce((s,q)=>fn(s,q[k]),V[0][k])))])
  for(const [key,t] of Object.entries(o.ports||{})){
   check(!key.includes('.')&&key,'ID клеммы без точки')
   const ref=id+'.'+key
   ports.set(ref,{...t,ref,p:point(t.at),dir:unit(rot(t.dir)),up:!!o.moving})
   if(t.screw){check(o.moving,'Отвёртка только на подвижной детали');(P.toolSeats??={})[ref]=point(t.screw)}
  }
 }
 check(P.parts.length,'Нет деталей')
 if(spec.rim)P.rim=spec.rim
 const wires=(spec.wires||[]).map((w,i)=>({...spec.defaults,...w,id:w.id??'W'+(i+1)}))
 function take(ref,w){
  const t=ports.get(ref)
  check(t,'Нет клеммы '+ref)
  check(!used.has(ref),'Повторное подключение '+ref)
  check(!t.net||t.net===w.net,'Чужая цепь '+ref)
  used.add(ref);return t
 }
 for(const w of wires){
  check(typeof w.id==='string'&&w.id&&!ids.has(w.id)&&!(w.id in Object.prototype)&&typeof w.net==='string'&&w.net&&Number.isFinite(w.d)&&w.d>0,'ID, net или d · '+w.id)
  ids.add(w.id);w.a=take(w.from,w)
  check(!!w.pool!==!!w.to,'Укажите либо pool, либо to · '+w.id);if(!w.pool)w.b=take(w.to,w)
 }
 for(const pool of new Set(wires.map(w=>w.pool).filter(Boolean))){
  const ws=wires.filter(w=>w.pool===pool),ts=[...ports.values()].filter(t=>t.pool===pool&&!used.has(t.ref))
  check(ts.length&&ws.every(w=>ts.every(t=>t.net===w.net)),'Проверьте цепь / группу '+pool)
  assign(ws.map(w=>ts.map(t=>norm(sub(t.p,w.a.p))))).forEach((j,i)=>ws[i].b=take(ts[j].ref,ws[i]))
 }
 for(const w of wires){
  let {a,b}=w
  if(a.up&&!b.up){[a,b]=[b,a];if(w.via)w.via=w.via.slice().reverse()}
  const kind=a.up?'lid':b.up?'bridge':'base'
  let c
  if(kind==='bridge')for(const H of heights){
   const frames=P.frames[H]??=Array.from({length:steps+1},()=>[])
   const paths=route(w,a,b,H,steps)
   paths.forEach((q,i)=>frames[i].push(q));if(H===height)c=paths[0]
  }else c=route(w,a,b,0,0)[0]
  P.wires.push({id:w.id,from:a.ref,to:b.ref,group:w.group||w.net,section:w.section,net:w.net,d:w.d,kind,points:[a.p,...c,b.p],minRadius:w.minRadius??5*w.d})
 }
 P.travel=height
 return P
}
function local(o,at,dir){
 const inv=v=>[2,1,0].reduce((q,k)=>rotate(q,[0,1,2].map(j=>j===k?-o.rotate[k]:0)),v)
 return {at:inv(sub(at,o.at)),dir:inv(dir)}
}
const api={compile,stl,assign,local}
if(typeof module!=='undefined'&&module.exports)module.exports=api
else root.LoomKit=api
})(globalThis)
