let reference=null,groupFilter='',probe=false
function prepareClassic(){
 reference=null;groupFilter='';probe=false;initDock()
 $('group').replaceChildren(new Option('Все жгуты',''))
 for(const k of new Set(lines.map(r=>r.group||r.net)))$('group').add(new Option(k,k))
 $('design').max=Math.max(0,heights.length-1)
 $('design').hidden=$('compareBar').hidden=!heights.length
 $('extras').open=false
 $('probeText').textContent=''
}
function classic(total,pairs){
 updateDock()
 $('design').value=heights.indexOf(H)
 for(const id of ['mount','loops']){
  const on=!!H&&h===(id==='mount'?H:0)&&!soloMode&&[...meta.values()].every(t=>t.check.checked!==!!t.wall)
  $(id).classList.toggle('on',on);$(id).setAttribute('aria-pressed',String(on))
 }
 $('pairsNow').style.color=pairs?'#bd530e':''
 $('baseline').textContent=reference?reference.H+' мм':'—'
 $('swap').disabled=!reference
 const delta=total-(reference?.total??total)
 $('diff').textContent=reference?(delta>0?'+':'')+fmt(delta)+' мм':'—'
 $('bridgeNow').textContent=fmt(lines.filter(r=>r.dynamic).reduce((s,r)=>s+r.length,0))+' мм'
 $('lidNow').textContent=fmt(lines.filter(r=>r.kind==='lid').reduce((s,r)=>s+r.length,0))+' мм'
 $('sumNow').textContent=fmt(total)+' мм'
 $('pairsNow').textContent=pairs
 $('tightNow').textContent=lines.filter(r=>r.radius<(r.minRadius??5*r.d)).length
}
function designAt(k){
 if(!heights.includes(k))throw Error('Нет такой высоты');const frames=project.frames[k]
 const items=lines.map(r=>{
  const points=r.points,last=points.at(-1),q=r.dynamic?[points[0],...frames[0][r.ix],last]:points
  const nominal=WireEdit.length(r.dynamic?[points[0],...frames.at(-1)[r.ix],rise(last,k)]:q)
  const n=points.length-2
  const minimum=r.dynamic?dist(points[0],points[1])+dist(points[n],last)+Math.max(dist(points[1],points[n]),dist(points[1],rise(points[n],k)))+.001:0
  const length=Math.max(minimum,nominal+(edits[r.id]?.delta||0))
  const path=WireEdit.fit(r.dynamic?WireEdit.fit(q,zero,nominal):q,edits[r.id],length,0)
  return {...r,length,path}
 })
 const pairs=report(items)
 return {H:k,total:items.reduce((s,r)=>s+r.length,0),pairs,tight:items.filter(r=>r.radius<(r.minRadius??5*r.d)).length}
}
function switchHeight(k){
 if(!heights.includes(k))throw Error('Нет такой высоты');const f=H?h/H:1
 resetAxes();accepted=null;$('height').value=k;height(Math.round(k*f))
}
function remember(){reference={H,values:new Map(lines.map(r=>[r.id,r.length])),total:lines.reduce((s,r)=>s+r.length,0)};draw()}
$('remember').onclick=remember
$('swap').onclick=()=>{if(reference){const k=reference.H;remember();switchHeight(k)}}
$('compare').onclick=()=>{
 stop();const root=$('variants');root.replaceChildren()
 for(const k of heights){
  const row=designAt(k),tr=element('tr','')
  const b=element('button',String(k));if(k===H)b.className='fill'
  b.onclick=()=>{$('variantsDialog').close();switchHeight(k)}
  const cell=element('td','');cell.append(b)
  tr.append(cell,...[fmt(row.total),reference?fmt(row.total-reference.total):'—',row.tight,row.pairs].map(x=>element('td',String(x))))
  root.append(tr)
 }
 $('variantsDialog').showModal()
}
$('design').oninput=e=>switchHeight(heights[+e.target.value])
$('height').onchange=e=>switchHeight(+e.target.value)
$('group').onchange=e=>{groupFilter=e.target.value;focus='';$('vis').checked=true;draw()}
$('clear').addEventListener('click',()=>{$('group').value=groupFilter='';draw()})
for(const id of ['mount','loops'])$(id).onclick=()=>{
 $('screw').value='';deselect(false);stop();accepted=null;resetAxes();filter='';focus=''
 for(const p of meta.values())visible(p,!p.wall)
 $('vis').checked=true;$('lift').value=id==='mount'?H:0;draw()
}
$('probe').onclick=()=>{
 deselect(false);stop();cancelLink();probe=true;resetAxes();accepted=null;$('lift').value=0;draw()
 probe=true;$('probeText').textContent='Выберите поверхность в 3D'
}
function readPin(hit){
 if(!hit)return
 probe=false;draw()
 const round=a=>a.map(x=>+x.toFixed(4))
 const point=add(g.center,mul(hit.point,1/scale))
 const o=project.transforms?.[hit.part]
 const pin=o?LoomKit.local(o,point,unit(hit.normal)):{at:point,dir:unit(hit.normal)}
 $('probeText').textContent=hit.part+' · '+(o?'локально':'в сборке')+'\n'+JSON.stringify({at:round(pin.at),dir:round(pin.dir)})
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'){probe=false;draw()}})
window.LoomView={compare:designAt,setHeight:switchHeight,report:()=>lines.map(r=>({id:r.id,from:r.from,to:r.to,length:r.length,radius:r.radius,contacts:r.warning}))}
