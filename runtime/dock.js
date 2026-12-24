let dockGroups=[],dockRows=[],bomRows=[],dockWire=true
function dockOpen(on){
 document.body.classList.toggle('fold',!on)
 requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')))
}
function tabView(wire){
 dockWire=wire
 $('partPane').hidden=wire
 $('wires').hidden=!wire
 $('partTab').classList.toggle('fill',!wire)
 $('wireTab').classList.toggle('fill',wire)
 dockOpen(true)
}
$('partTab').onclick=()=>tabView(false)
$('wireTab').onclick=()=>tabView(true)
$('dismiss').onclick=()=>dockOpen(false)
$('toggleDock').onclick=()=>tabView(dockWire)
function findParts(){
 const q=$('search').value.toLowerCase().trim()
 for(const {box,items} of dockGroups){
  for(const p of items)p.check.parentElement.hidden=!p.words.includes(q)
  box.hidden=items.every(p=>p.check.parentElement.hidden)
  if(q)box.open=true
 }
}
$('search').oninput=findParts
function refreshGroups(){
 for(const {all,items} of dockGroups){
  const n=items.filter(p=>p.check.checked).length
  all.indeterminate=n>0&&n<items.length;all.checked=n===items.length
 }
}
function detailCard(t,m){
 const box=$('selected'),lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x)
 for(const [vs] of t.chunks)for(const p of vs)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k])}
 const size=lo.map((x,k)=>String(+((hi[k]-x).toFixed(2))).replace('.',',')).join(' × ')+' мм'
 const hide=element('button','Скрыть'),close=element('button','×'),solo=element('button','Отдельно')
 hide.id='partHide';hide.onclick=toggleHidden;hide.title='Скрыть или вернуть · H'
 close.onclick=()=>deselect();close.className='closeCard';close.title='Снять выделение · Esc'
 solo.id='partSolo';solo.onclick=toggleSolo;solo.title='Отдельный просмотр · F'
 const group=m.group||(t.up?'Крышка':'Основание')
 box.hidden=false
 box.replaceChildren(close,element('small',group),element('b',t.title),element('small',size))
 if(m.description)box.append(element('p',m.description))
 if(m.sku)box.append(element('code',m.sku))
 if(m.availability)box.append(element('p',m.availability))
 if(/^https?:\/\//i.test(m.url||'')){const a=element('a','Карточка товара ↗');a.href=m.url;a.rel='noopener noreferrer';a.target='_blank';box.append(a)}
 box.append(hide,solo)
 $('partPane').scrollTop=0
}
function initDock(){
 activeWire=null;soloMode=false;mutedWires.clear();$('wireCard').hidden=true
 $('search').value='';$('tree').replaceChildren();$('rows').replaceChildren()
 dockGroups=[];const map=new Map()
 for(const p of meta.values()){
  const m=project.metadata?.[p.id]||{},group=m.group||(p.up?'Крышка':'Основание')
  p.words=[p.title,p.id,group,m.sku,m.description].join(' ').toLowerCase()
  if(!map.has(group)){
   const box=element('details',''),summary=element('summary',''),all=element('input','')
   all.type='checkbox';box.open=true
   const items=[];summary.append(all,' '+group);box.append(summary);$('tree').append(box)
   all.onchange=()=>{const on=all.checked;leaveSolo();for(const t of items)visible(t,on);draw()}
   map.set(group,{box,all,items,name:group});dockGroups.push(map.get(group))
  }
  const {box,items}=map.get(group);items.push(p);box.append(p.check.parentElement)
  p.check.addEventListener('change',()=>{refreshGroups();syncChoice()})
 }
 const groups=['Основание','Крышка']
 dockGroups.sort((a,b)=>groups.includes(a.name)?groups.includes(b.name)?groups.indexOf(a.name)-groups.indexOf(b.name):-1:groups.includes(b.name)?1:0)
 for(const x of dockGroups){
  x.box.open=groups.includes(x.name)||dockGroups.length<=2
  x.box.firstChild.append(element('small',String(x.items.length)))
  $('tree').append(x.box)
 }
 refreshGroups()
 dockRows=lines.map(r=>{
  const tr=element('tr',''),cells=Array.from({length:4},()=>element('td',''))
  const btn=element('button',r.id);btn.style.borderLeft='4px solid '+colors.get(r.net).color
  cells[0].append(btn);tr.append(...cells);$('rows').append(tr)
  tr.onclick=()=>pickWire(r.id)
  return {r,tr,cells}
 })
 tabView(false)
 if(matchMedia('(max-width:980px)').matches)dockOpen(false)
}
function updateDock(){
 refreshGroups()
 let n=0,s=0,all=0,flex=0
 $('deltaHead').textContent=reference?'Δ '+reference.H:'Δ'
 for(const {r,tr,cells} of dockRows){
  const vol=Math.PI*r.d*r.d*r.length/4000
  all+=vol;if(r.dynamic)flex+=vol
  tr.hidden=!!(groupFilter&&(r.group||r.net)!==groupFilter)||!colors.get(r.net).c.checked
  if(tr.hidden)continue
  n++;s+=r.length
  const diff=r.length-(reference?.values.get(r.id)??r.length)
  cells[1].textContent=fmt(r.length);cells[2].textContent=reference?(diff>0?'+':'')+fmt(diff):'—'
  cells[3].textContent=Number.isFinite(r.radius)?fmt(r.radius):'∞'
  cells[3].className=r.radius<(r.minRadius??5*r.d)?'low':''
  tr.className=(r.warning?'clash ':'')+(activeWire===r?'chosen ':'')+(mutedWires.has(r.id)?'muted':'')
  tr.title=[r.from&&r.to?r.from+' → '+r.to:'',r.warning?'Пересечение · '+r.warning:''].filter(Boolean).join('\n')
 }
 $('sumList').textContent=n+' жил · '+fmt(s)+' мм'
 $('volume').textContent=fmt(all)+' см³';$('flexVol').textContent=fmt(flex)+' см³'
}
const bomHeader=['Узел','Деталь','Кол-во','Артикул','Примечание','Ссылка']
function makeBom(){
 const result=[],groups=new Map()
 for(const p of meta.values()){
  const m=project.metadata?.[p.id]||{}
  if(m.bom===false)continue
  const key=m.bom||p.id
  if(!groups.has(key)){
   const row={ids:[],title:m.item||p.title,qty:0,sku:m.sku||'',note:[m.description,m.availability].filter(Boolean).join(' · '),url:m.url||''}
   groups.set(key,row)
  }
  const row=groups.get(key);row.ids.push(p.id);row.qty+=Number(m.qty??1)
 }
 for(const r of groups.values())result.push([r.ids.join(', '),r.title,r.qty,r.sku,r.note,r.url])
 for(const r of project.extras||[])result.push([r.id,r.title,r.qty,r.sku,r.note,r.url])
 const totals=new Map()
 for(const r of lines){
  const k=r.net+' · '+(r.section?r.section+' мм²':'Ø '+r.d+' мм')
  totals.set(k,(totals.get(k)||0)+r.length)
 }
 for(const [k,l] of totals)result.push(['Провод',k,fmt(l)+' мм','','По оси, без заделки',''])
 return result
}
$('specBtn').onclick=()=>{
 stop();bomRows=makeBom();$('bomRows').replaceChildren()
 $('bomTitle').textContent=project.title+' · '+H+' мм'
 $('bomNote').textContent=project.bomNote||'По одной позиции на компонент, если в описании не указано другое количество. Скрытые детали включены.'
 for(const row of bomRows){
  const tr=element('tr','')
  for(const x of row.slice(0,5))tr.append(element('td',String(x??'')))
  if(/^https?:\/\//i.test(row[5]||'')){
   const a=element('a',' Карточка ↗');a.href=row[5];a.target='_blank';a.rel='noopener noreferrer';tr.children[1].append(a)
  }
  $('bomRows').append(tr)
 }
 $('bom').showModal()
}
$('bomCsv').onclick=()=>download('BOM.csv','\ufeff'+[bomHeader,...bomRows].map(row=>row.map(x=>'"'+String(x??'').replace(/^\s*[=+\-@]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n'),'text/csv')
$('restore').onclick=()=>{show('all');$('clear').click();$('search').value='';findParts()}
