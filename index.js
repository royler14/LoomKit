const fs=require('node:fs'),path=require('node:path')
const api=require('./loom.js')
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n')
function html(project){
 const blob='window.importURL=URL.createObjectURL(new Blob(['+JSON.stringify(read('runtime/import.js'))+"],{type:'text/javascript'}));\n"
 const code=blob+['loom','runtime/engine','runtime/wire-edit','runtime/tube','runtime/viewer','runtime/connect','runtime/dock','runtime/classic','runtime/selection','runtime/io'].map(f=>read(f+'.js')).join('\n;\n')
 return read('runtime/template.html').replace('/*THEME*/',()=>read('runtime/style.css')).replace('/*CLASSIC_THEME*/',()=>read('runtime/classic.css'))
 .replace('<!--EDITOR-->',()=>read('runtime/editor.html'))
 .replace('/*BUNDLE*/',()=>code.replace(/<\/script/gi,'<\\/script'))
 .replace('__PROJECT__',()=>JSON.stringify(project).replace(/</g,'\\u003c'))
}
function build(spec,out,base='.'){
 const p=Array.isArray(spec.parts)?spec:api.compile(spec,file=>{
  if(!file)throw Error('Нужны file, mesh или box')
  const root=fs.realpathSync(base),src=fs.realpathSync(path.resolve(root,file)),rel=path.relative(root,src)
  if(rel.startsWith('..')||path.isAbsolute(rel)||!/.+\.stl$/i.test(src))throw Error('Нужен STL внутри каталога проекта')
  return fs.readFileSync(src)
 })
 fs.writeFileSync(out,html(p));return p
}
module.exports={...api,html,build}
if(require.main===module){
 const [input,output='View.html']=process.argv.slice(2)
 if(!input||!output.endsWith('.html'))throw Error('node index.js project.json View.html')
 const p=build(JSON.parse(fs.readFileSync(input,'utf8').replace(/^\uFEFF/,'')),output,path.dirname(input))
 console.log(output,p.parts.length,'meshes,',p.wires?.length||0,'wires')
}
