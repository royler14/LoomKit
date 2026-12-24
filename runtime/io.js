function snapshot(){return {...project,height:H,lift:h,edits,angles:state()}}
function download(name,data,type){
 const a=element('a','');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
$('save').onclick=()=>{
 const json=JSON.stringify(snapshot()).replace(/</g,'\\u003c')
 const start=source.indexOf('>',source.indexOf('<script id="payload"'))+1,end=source.indexOf('</script>',start)
 download('Assembly.html',source.slice(0,start)+json+source.slice(end),'text/html;charset=utf-8')
}
$('json').onclick=()=>download('Project.json',JSON.stringify(snapshot()),'application/json')
$('csv').onclick=()=>download('Wires.csv','\ufeff'+[['ID','Цепь','Ø модели','Подъём','Положение','Ось мм','R мин','Пересечения'],...lines.map(r=>[r.id,r.net,r.d,H,h,fmt(r.length),fmt(r.radius),r.warning])].map(row=>row.map(x=>'"'+String(x).replace(/^[=+\-@]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n'),'text/csv')
function safe(fn){return async e=>{try{$('msg').textContent='Загрузка…';await fn([...e.target.files]);$('msg').textContent='Готово'}catch(err){$('msg').textContent=err.message}finally{e.target.value=''}}}
$('open').onchange=safe(async files=>{
 const manifest=files.find(f=>/\.json$/i.test(f.name))
 if(files.filter(f=>/\.json$/i.test(f.name)).length>1)throw Error('Выберите один JSON');if(manifest){
  const spec=JSON.parse(await manifest.text())
  if(Array.isArray(spec.parts))return load(spec)
  const assets=Object.create(null)
  for(const f of files)if(f!==manifest)assets[f.name]=await f.arrayBuffer()
  return load(LoomKit.compile(spec,name=>{const data=assets[name.split('/').pop()];if(!data)throw Error('Добавьте '+name);return data}))
 }
 const P={title:'Модель STL',parts:[],walls:[],note:'Без привязки проводов. Выбери деталь, чтобы назначить её подвижной.'}
 for(const [j,file] of files.entries()){
  if(!/\.stl$/i.test(file.name))throw Error('Нужны файлы STL или один проект JSON')
  const a=await WebEngine3D.loadGeometry(await file.arrayBuffer(),file.name)
  const ps=a.parts?.length?a.parts:[{first:0,count:a.positions.length/3}]
  for(const [k,p] of ps.entries()){
   const id=(j+1)+'-'+(k+1),vs=[],fs=[]
   for(let i=p.first;i<p.first+p.count;i+=3){fs.push([vs.length,vs.length+1,vs.length+2]);for(let q=i;q<i+3;q++)vs.push(Array.from(a.positions.subarray(q*3,q*3+3)))}
   P.parts.push([id,file.name+(ps.length>1?' · '+(k+1):''),['8bb3bf','d6ac70','a6b0bd'][j%3],0,vs,fs])
  }
 }
 load(P)
})
$('desc').onchange=safe(async files=>{project.metadata=JSON.parse(await files[0].text());if(selected)pick(selected)})
$('clear').onclick=()=>{focus=filter='';$('vis').checked=true;for(const {c} of colors.values())c.checked=true;draw()}
$('vis').onchange=draw;$('lift').oninput=()=>{stop();draw()}
$('play').onclick=()=>{
 if(playing)return stop()
 $('play').textContent='Ⅱ';let dir=h>=H?-1:h===0?1:playDir
 playing=setInterval(()=>{let a=Math.min(H,Math.max(0,h+dir));$('lift').value=a;draw();if(!a||a===H)dir=-dir;if(playing)playDir=dir},33)
}
load(JSON.parse($('payload').textContent))
ui=WireEdit.install({canvas,lines:()=>lines,read:id=>edits[id],write:(id,op)=>writeMany({[id]:op}),writeMany,project:p=>v.project(sceneCoords(p)),redraw:draw,
 hitWire:e=>v.pick(e.clientX,e.clientY)?.wire,
 current:()=>activeWire?.id,begin(){stop();leaveSolo();accepted=null;resetAxes();draw()},select(id){pickWire(id,true)},fraction:()=>h/H,
 sweep:()=>Array.from({length:H+1},(_,i)=>({h:i,fraction:i/H,items:lines.map(r=>pose(r,i))})),
 scene:()=>({bounds:project.size?[[0,0,0],rise(project.size,h)]:null,boxes:(project.boxes||[]).map(([up,a,b])=>[rise(a,up?h:0),rise(b,up?h:0)])})
})
window.addEventListener('dragover',e=>e.preventDefault())
window.addEventListener('drop',e=>{
 e.preventDefault();if(!e.dataTransfer.files.length)return
 $('io').open=true;$('open').files=e.dataTransfer.files;$('open').dispatchEvent(new Event('change'))
})
window.AssemblyViewer={load,snapshot,setLift(value){$('lift').value=value;draw()},show,select:pick}
