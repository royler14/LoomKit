// Optional browser regression test. Run after building Demo.html.
const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||undefined,headless:true,args:['--enable-unsafe-swiftshader']})
 try{
  const p=await b.newPage({viewport:{width:1370,height:840}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(pathToFileURL(path.resolve(__dirname,'Demo.html')).href)
  await p.click('#mount')
  const rect=await p.locator('canvas').boundingBox()
  for(const mode of ['part','solo','wire','edit']){
   await p.evaluate(m=>{
    if(m==='part'||m==='solo')LoomSelection.selectPart('rail')
    else LoomSelection.selectWire('A1')
    if(m==='solo')LoomSelection.toggleSolo()
   },mode)
   if(mode==='edit')await p.click('[data-id=toggle]')
   await p.mouse.click(rect.x+5,rect.y+rect.height*.8)
   assert.deepEqual(await p.evaluate(()=>LoomSelection.current()),{part:null,wire:null,solo:false},mode)
   assert(await p.evaluate(()=>$('selected').hidden&&$('wireCard').hidden&&!ui.chosen()&&!ui.reference()&&!document.querySelector('.picked,.chosen')),mode)
  }
  assert.deepEqual(errors,[])
  console.log('OK · blank click, part, isolated part, wire, edit')
 }finally{await b.close()}
})()
