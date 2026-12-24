// Selection is independent of the current visibility filters and of solo mode.
let activeWire=null,soloMode=false
const mutedWires=new Set()
function leaveSolo(){
 if(!soloMode)return
 soloMode=false
 v.restoreView();v.select(selected||null)
 for(const p of meta.values())v.setVisible(p.id,p.check.checked)
}
function deselect(render=true){
 ui?.clearChoice();leaveSolo();activeWire=null;selected=null;focus=''
 v.select(null);$('selected').hidden=$('wireCard').hidden=true
 if(render)draw()
}
function soloFit(){
 if(!selected&&!activeWire)return
 if(!soloMode)v.saveView()
 soloMode=true
 for(const p of meta.values())v.setVisible(p.id,p.id===selected)
 if(selected){v.focus(selected);v.select(null)}
 else v.framePath(activeWire.path.map(sceneCoords))
 draw()
}
function toggleSolo(){if(soloMode){leaveSolo();draw()}else soloFit()}
function toggleHidden(){
 leaveSolo()
 if(activeWire){
  const k=activeWire.id
  if(mutedWires.has(k)||!activeWire.visible){
   mutedWires.delete(k);colors.get(activeWire.net).c.checked=true;$('vis').checked=true
   filter='';$('group').value=groupFilter=''
  }else mutedWires.add(k)
 }else if(selected){
  const p=meta.get(selected);visible(p,!p.check.checked)
 }
 draw()
}
function syncChoice(){
 const t=meta.get(selected),r=activeWire
 for(const p of meta.values()){
  const label=p.check.parentElement
  label.classList.toggle('picked',p===t)
  label.classList.toggle('muted',soloMode?p!==t:!p.check.checked)
 }
 if(t){
  $('partHide').textContent=t.check.checked?'Скрыть':'Показать'
  $('partSolo').textContent=soloMode?'К сборке':'Отдельно'
 }
 if(r){
  $('wireHide').textContent=r.visible&&!mutedWires.has(r.id)?'Скрыть · H':'Показать · H'
  $('wireSolo').textContent=soloMode?'К сборке':'Отдельно'
  $('wireName').textContent=r.id+' · '+r.net+' · Ø '+r.d+' мм'
  $('wireRoute').textContent=[r.from,r.to].filter(Boolean).join(' → ')
  $('wireStats').textContent=fmt(r.length)+' мм по оси · R мин. '+(Number.isFinite(r.radius)?fmt(r.radius)+' мм':'∞')+(r.warning?' · Пересечение с '+r.warning:'')
 }
 $('backAssembly').hidden=!soloMode
}
function pickWire(id,fromEditor=false){
 const r=lines.find(x=>x.id===id)
 if(!r)return
 if(!fromEditor&&ui?.editing()){ui.choose(id);return}
 selected=null;v.select(null);$('selected').hidden=true
 activeWire=r;$('wireCard').hidden=false
 tabView(true)
 if(soloMode)soloFit();else draw()
 dockRows.find(x=>x.r===r)?.tr.scrollIntoView({block:'nearest'})
}
$('wireClose').onclick=()=>deselect()
$('wireHide').onclick=toggleHidden
$('wireSolo').onclick=toggleSolo
$('backAssembly').onclick=toggleSolo
$('clear').addEventListener('click',()=>{mutedWires.clear();deselect()})
document.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.altKey||e.metaKey||document.querySelector('dialog[open]'))return
 if(e.key==='Escape'){$('screw').value='';ui?.end();deselect();return}
 if(e.key==='?'&&!e.target.matches('input,textarea,select')){$('guide').showModal();return}
 if(e.target.matches('input,textarea,select'))return
 if(e.code==='KeyH')toggleHidden()
 if(e.code==='KeyF')toggleSolo()
})
window.LoomSelection={
 selectPart:id=>pick(id),selectWire:id=>pickWire(id),clear:()=>deselect(),
 toggleSolo,toggleHidden,
 current:()=>({part:selected,wire:activeWire?.id??null,solo:soloMode})
}
