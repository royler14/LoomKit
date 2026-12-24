(()=>{
'use strict';

const workerURL=window.importURL;
const extOf=name=>{const m=String(name||'').toLowerCase().match(/\.[^.]+$/);return m?m[0]:''};

function triNormal(a,b,c){
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
  let x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx,l=Math.hypot(x,y,z)||1;
  return [x/l,y/l,z/l];
}
function pushTri(pos,nrm,a,b,c,n=null){
  const normal=n&&Number.isFinite(n[0])?n:triNormal(a,b,c);
  pos.push(...a,...b,...c); nrm.push(...normal,...normal,...normal);
}
function parseObj(buf){
  const text=new TextDecoder().decode(buf),v=[],pos=[],nrm=[];
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim(); if(!line||line[0]==='#')continue;
    if(line.startsWith('v ')){const p=line.split(/\s+/);v.push([+p[1],+p[2],+p[3]]);continue;}
    if(line.startsWith('f ')){
      const ids=line.slice(2).trim().split(/\s+/).map(t=>{let i=parseInt(t.split('/')[0],10);if(i<0)i=v.length+i+1;return i-1;}).filter(i=>i>=0&&i<v.length);
      for(let i=1;i+1<ids.length;i++)pushTri(pos,nrm,v[ids[0]],v[ids[i]],v[ids[i+1]]);
    }
  }
  if(pos.length<9)throw new Error('OBJ: не нашёл треугольную геометрию');
  return {positions:new Float32Array(pos),normals:new Float32Array(nrm)};
}
function parseStl(buf){
  const dv=new DataView(buf),pos=[],nrm=[];
  let binary=false,count=0;
  if(buf.byteLength>=84){count=dv.getUint32(80,true);binary=84+count*50<=buf.byteLength&&count>0;}
  if(binary){
    let o=84;
    for(let i=0;i<count&&o+50<=buf.byteLength;i++,o+=50){
      const n=[dv.getFloat32(o,true),dv.getFloat32(o+4,true),dv.getFloat32(o+8,true)];
      const a=[dv.getFloat32(o+12,true),dv.getFloat32(o+16,true),dv.getFloat32(o+20,true)];
      const b=[dv.getFloat32(o+24,true),dv.getFloat32(o+28,true),dv.getFloat32(o+32,true)];
      const c=[dv.getFloat32(o+36,true),dv.getFloat32(o+40,true),dv.getFloat32(o+44,true)];
      const valid=Math.hypot(...n)>.00001; pushTri(pos,nrm,a,b,c,valid?n:null);
    }
  }else{
    const text=new TextDecoder().decode(buf),verts=[];
    for(const m of text.matchAll(/vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g)){
      verts.push([+m[1],+m[2],+m[3]]); if(verts.length===3){pushTri(pos,nrm,verts[0],verts[1],verts[2]);verts.length=0;}
    }
  }
  if(pos.length<9)throw new Error('STL: не нашёл треугольную геометрию');
  return {positions:new Float32Array(pos),normals:new Float32Array(nrm)};
}
function accessorValues(gltf,bins,idx){
  const a=gltf.accessors?.[idx]; if(!a)throw new Error('GLTF: accessor не найден');
  const bv=gltf.bufferViews?.[a.bufferView]; if(!bv)throw new Error('GLTF: bufferView не найден');
  const bin=bins[bv.buffer||0]; if(!bin)throw new Error('GLTF: бинарный буфер отсутствует');
  const comps={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[a.type]||1;
  const ctor={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType];
  const bpc={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}[a.componentType]; if(!ctor||!bpc)throw new Error('GLTF: неподдерживаемый componentType');
  const start=(bv.byteOffset||0)+(a.byteOffset||0),stride=bv.byteStride||comps*bpc,count=a.count||0,out=new Array(count*comps),dv=new DataView(bin);
  const read=(off)=>{switch(a.componentType){case 5120:return dv.getInt8(off);case 5121:return dv.getUint8(off);case 5122:return dv.getInt16(off,true);case 5123:return dv.getUint16(off,true);case 5125:return dv.getUint32(off,true);case 5126:return dv.getFloat32(off,true);}};
  for(let i=0;i<count;i++)for(let c=0;c<comps;c++)out[i*comps+c]=read(start+i*stride+c*bpc);
  return {values:out,components:comps,count};
}
function extractGltf(gltf,bins){
  let prim=null;
  for(const mesh of gltf.meshes||[]){for(const p of mesh.primitives||[]){if(p.attributes&&p.attributes.POSITION!==undefined&&(p.mode===undefined||p.mode===4)){prim=p;break;}}if(prim)break;}
  if(!prim)throw new Error('GLTF: нет TRIANGLES/POSITION');
  const pv=accessorValues(gltf,bins,prim.attributes.POSITION),nv=prim.attributes.NORMAL!==undefined?accessorValues(gltf,bins,prim.attributes.NORMAL):null;
  const idx=prim.indices!==undefined?accessorValues(gltf,bins,prim.indices).values:Array.from({length:pv.count},(_,i)=>i);
  const pos=[],nrm=[];
  const point=i=>[pv.values[i*3],pv.values[i*3+1],pv.values[i*3+2]],normal=i=>nv?[nv.values[i*3],nv.values[i*3+1],nv.values[i*3+2]]:null;
  for(let i=0;i+2<idx.length;i+=3){const ia=idx[i],ib=idx[i+1],ic=idx[i+2],a=point(ia),b=point(ib),c=point(ic);let n=null;if(nv){const na=normal(ia),nb=normal(ib),nc=normal(ic);n=[(na[0]+nb[0]+nc[0])/3,(na[1]+nb[1]+nc[1])/3,(na[2]+nb[2]+nc[2])/3];const l=Math.hypot(...n)||1;n=n.map(x=>x/l);}pushTri(pos,nrm,a,b,c,n);}
  if(pos.length<9)throw new Error('GLTF: пустая геометрия');
  return {positions:new Float32Array(pos),normals:new Float32Array(nrm)};
}
function parseGlb(buf){
  const dv=new DataView(buf); if(buf.byteLength<20||dv.getUint32(0,true)!==0x46546c67)throw new Error('GLB: неверный заголовок');
  let off=12,gltf=null,bin=null;
  while(off+8<=buf.byteLength){const len=dv.getUint32(off,true),type=dv.getUint32(off+4,true),start=off+8,end=start+len;if(end>buf.byteLength)break;if(type===0x4e4f534a)gltf=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,start,len)).replace(/\0+$/,''));else if(type===0x004e4942)bin=buf.slice(start,end);off=end;}
  if(!gltf||!bin)throw new Error('GLB: нет JSON/BIN chunk'); return extractGltf(gltf,[bin]);
}
function parseGltf(buf){
  const gltf=JSON.parse(new TextDecoder().decode(buf)),bins=[];
  for(const b of gltf.buffers||[]){if(!b.uri)throw new Error('GLTF: внешний/отдельный buffer; используй .glb');if(!b.uri.startsWith('data:'))throw new Error('GLTF: внешние .bin не поддерживаются одним вложением; используй .glb');const comma=b.uri.indexOf(',');const meta=b.uri.slice(0,comma),data=b.uri.slice(comma+1);if(meta.includes(';base64')){const raw=atob(data),arr=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)arr[i]=raw.charCodeAt(i);bins.push(arr.buffer);}else bins.push(new TextEncoder().encode(decodeURIComponent(data)).buffer);}
  return extractGltf(gltf,bins);
}
function parsePly(buf){
  const text=new TextDecoder().decode(buf); if(!text.startsWith('ply'))throw new Error('PLY: неверный файл'); const end=text.indexOf('end_header'); if(end<0)throw new Error('PLY: нет end_header');
  const header=text.slice(0,end).split(/\r?\n/); if(header.some(l=>l.includes('format binary')))throw new Error('PLY: пока preview только ASCII; файл всё равно хранится');
  let vc=0,fc=0;for(const l of header){let m=l.match(/^element vertex (\d+)/);if(m)vc=+m[1];m=l.match(/^element face (\d+)/);if(m)fc=+m[1];}
  const lines=text.slice(end+'end_header'.length).trim().split(/\r?\n/),v=[];for(let i=0;i<vc&&i<lines.length;i++){const p=lines[i].trim().split(/\s+/).map(Number);v.push([p[0],p[1],p[2]]);}const pos=[],nrm=[];
  for(let i=0;i<fc&&vc+i<lines.length;i++){const p=lines[vc+i].trim().split(/\s+/).map(Number),n=p[0],ids=p.slice(1,1+n);for(let k=1;k+1<ids.length;k++)if(v[ids[0]]&&v[ids[k]]&&v[ids[k+1]])pushTri(pos,nrm,v[ids[0]],v[ids[k]],v[ids[k+1]]);}
  if(pos.length<9)throw new Error('PLY: геометрия не найдена');return {positions:new Float32Array(pos),normals:new Float32Array(nrm)};
}
function parse(buf,name){switch(extOf(name)){case'.obj':return parseObj(buf);case'.stl':return parseStl(buf);case'.glb':return parseGlb(buf);case'.gltf':return parseGltf(buf);case'.ply':return parsePly(buf);default:throw new Error('3D preview: поддерживаются STL, OBJ, GLB, GLTF и ASCII PLY');}}

function normalizeGeometry(g){
  if(g.normalized)return g;
  const p=g.positions;let min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<p.length;i+=3)for(let c=0;c<3;c++){min[c]=Math.min(min[c],p[i+c]);max[c]=Math.max(max[c],p[i+c]);}
  const center=min.map((x,c)=>(x+max[c])/2),span=Math.max(max[0]-min[0],max[1]-min[1],max[2]-min[2])||1,scale=1.75/span;
  g.center=center;g.dimensions=max.map((v,i)=>v-min[i]);
  for(let i=0;i<p.length;i+=3)for(let c=0;c<3;c++)p[i+c]=(p[i+c]-center[c])*scale;
  if(!g.normals||g.normals.length!==p.length){
    const n=new Float32Array(p.length);
    for(let i=0;i+8<p.length;i+=9){
      const a=[p[i],p[i+1],p[i+2]],b=[p[i+3],p[i+4],p[i+5]],c=[p[i+6],p[i+7],p[i+8]],normal=triNormal(a,b,c);
      n.set(normal,i);n.set(normal,i+3);n.set(normal,i+6);
    }
    g.normals=n;
  }else{
    const n=g.normals;
    for(let i=0;i<n.length;i+=3){const l=Math.hypot(n[i],n[i+1],n[i+2]);if(l>.00001){n[i]/=l;n[i+1]/=l;n[i+2]/=l}else{n[i]=0;n[i+1]=0;n[i+2]=1;}}
  }
  const hasColors=!!(g.hasColors&&g.colors&&g.colors.length===p.length);
  if(!g.colors||g.colors.length!==p.length){
    g.colors=null;
  }else{
    for(let i=0;i<g.colors.length;i++)g.colors[i]=Math.max(0,Math.min(1,Number(g.colors[i])||0));
  }
  g.hasColors=hasColors;
  return g;
}
function mul4(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o;}
function perspective(fov,aspect,n,f){const t=1/Math.tan(fov/2),nf=1/(n-f);return new Float32Array([t/aspect,0,0,0,0,t,0,0,0,0,(f+n)*nf,-1,0,0,2*f*n*nf,0]);}
function translate(z){return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,z,1]);}
function rotX(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]);}
function rotY(a){const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);}
function qNormalize(q){const l=Math.hypot(q[0],q[1],q[2],q[3])||1;return[q[0]/l,q[1]/l,q[2]/l,q[3]/l]}
function qMul(a,b){return[
  a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
  a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
  a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
  a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]
]}
function qAxis(axis,angle){const l=Math.hypot(axis[0],axis[1],axis[2])||1,s=Math.sin(angle/2)/l;return[axis[0]*s,axis[1]*s,axis[2]*s,Math.cos(angle/2)]}
function qMat4(q){const x=q[0],y=q[1],z=q[2],w=q[3],x2=x+x,y2=y+y,z2=z+z,xx=x*x2,xy=x*y2,xz=x*z2,yy=y*y2,yz=y*z2,zz=z*z2,wx=w*x2,wy=w*y2,wz=w*z2;return new Float32Array([1-(yy+zz),xy+wz,xz-wy,0,xy-wz,1-(xx+zz),yz+wx,0,xz+wy,yz-wx,1-(xx+yy),0,0,0,0,1])}
function initialOrientation(){return qNormalize(qMul(qAxis([0,1,0],-.42),qAxis([1,0,0],-1.03)))}
function compile(gl,type,src){const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(sh)||'shader error';gl.deleteShader(sh);throw new Error(message);}return sh;}

function bytesAt(u8,off,seq){if(off<0||off+seq.length>u8.length)return false;for(let i=0;i<seq.length;i++)if(u8[off+i]!==seq[i])return false;return true}
function findBytes(u8,seq,start=0,end=u8.length){end=Math.min(end,u8.length-seq.length+1);outer:for(let i=Math.max(0,start);i<end;i++){if(u8[i]!==seq[0])continue;for(let j=1;j<seq.length;j++)if(u8[i+j]!==seq[j])continue outer;return i}return-1}
function bmpFromDib(u8,off,width,height,bpp,pixelOffset,dibSize){const absH=Math.abs(height),row=Math.ceil(width*bpp/32)*4,pixels=row*absH,total=14+pixelOffset+pixels;if(off+pixelOffset+pixels>u8.length||total>80*1024*1024)return null;const out=new Uint8Array(total),dv=new DataView(out.buffer);out[0]=0x42;out[1]=0x4d;dv.setUint32(2,total,true);dv.setUint32(10,14+pixelOffset,true);out.set(u8.subarray(off,off+pixelOffset+pixels),14);return new Blob([out],{type:'image/bmp'})}
function scanDibWindow(u8,start,end){const dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);end=Math.min(end,u8.length-40);for(let off=Math.max(0,start);off<end;off+=2){const hs=dv.getUint32(off,true);if(hs!==40&&hs!==108&&hs!==124)continue;const w=dv.getInt32(off+4,true),h=dv.getInt32(off+8,true),planes=dv.getUint16(off+12,true),bpp=dv.getUint16(off+14,true),compression=dv.getUint32(off+16,true);if(planes!==1||w<16||w>8192||Math.abs(h)<16||Math.abs(h)>8192||(bpp!==24&&bpp!==32)||(compression!==0&&compression!==3))continue;let pixelOffset=hs;if(hs===40&&compression===3)pixelOffset+=12;const blob=bmpFromDib(u8,off,w,h,bpp,pixelOffset,hs);if(blob)return{blob,format:'BMP/DIB'}}return null}
function scanInventorRawThumb(u8,start,end){const dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);end=Math.min(end,u8.length-12);for(let off=Math.max(0,start);off<end;off+=2){if(dv.getUint16(off,true)!==3||dv.getUint16(off+2,true)!==0||dv.getUint16(off+10,true)!==0)continue;const bpp=dv.getUint16(off+4,true),w=dv.getUint16(off+6,true),h=dv.getUint16(off+8,true);if((bpp!==24&&bpp!==32)||w<16||w>4096||h<16||h>4096)continue;const row=Math.ceil(w*bpp/32)*4,pixels=row*h;if(off+12+pixels>u8.length||pixels>64*1024*1024)continue;const dib=new Uint8Array(40+pixels),dd=new DataView(dib.buffer);dd.setUint32(0,40,true);dd.setInt32(4,w,true);dd.setInt32(8,h,true);dd.setUint16(12,1,true);dd.setUint16(14,bpp,true);dd.setUint32(20,pixels,true);dib.set(u8.subarray(off+12,off+12+pixels),40);const blob=bmpFromDib(dib,0,w,h,bpp,40,40);if(blob)return{blob,format:'Inventor thumbnail'}}return null}
function extractEmbeddedRaster(buffer){const u8=new Uint8Array(buffer),dv=new DataView(buffer),PNG=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];let p=findBytes(u8,PNG);if(p>=0){let o=p+8;while(o+12<=u8.length){const len=dv.getUint32(o,false),type=String.fromCharCode(u8[o+4],u8[o+5],u8[o+6],u8[o+7]),next=o+12+len;if(next>u8.length||len>64*1024*1024)break;if(type==='IEND')return{blob:new Blob([u8.slice(p,next)],{type:'image/png'}),format:'PNG'};o=next}}
  p=findBytes(u8,[0xff,0xd8,0xff]);if(p>=0){const end=findBytes(u8,[0xff,0xd9],p+3);if(end>p&&end+2-p<=64*1024*1024)return{blob:new Blob([u8.slice(p,end+2)],{type:'image/jpeg'}),format:'JPEG'}}
  p=findBytes(u8,[0x42,0x4d]);if(p>=0&&p+14<=u8.length){const size=dv.getUint32(p+2,true);if(size>=54&&size<=64*1024*1024&&p+size<=u8.length)return{blob:new Blob([u8.slice(p,p+size)],{type:'image/bmp'}),format:'BMP'}}
  const W=32*1024*1024,windows=[[0,Math.min(u8.length,W)]];if(u8.length>W)windows.push([Math.max(0,u8.length-W),u8.length]);for(const [a,b] of windows){const raw=scanInventorRawThumb(u8,a,b);if(raw)return raw;const dib=scanDibWindow(u8,a,b);if(dib)return dib}return null}
function extractIptPreview(buffer){const sig=new Uint8Array(buffer,0,Math.min(8,buffer.byteLength)),ole=[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1];if(sig.length<8||!bytesAt(sig,0,ole))throw new Error('IPT: файл не похож на OLE2/Inventor Part');const found=extractEmbeddedRaster(buffer);if(!found)throw new Error('IPT распознан, но встроенный thumbnail не найден. Полный геометрический импорт IPT Assimp не поддерживает');return found}

function parseWithModelWorker(files,{onProgress,signal,maxGeometryBytes,maxFileBytes,splitLimit}={}){
  return new Promise((resolve,reject)=>{
    if(typeof Worker==='undefined')return reject(new Error('Web Worker недоступен'));
    const worker=new Worker(workerURL);
    let settled=false;
    const abort=()=>finish(reject,new DOMException('Просмотр отменён','AbortError'));
    const finish=(fn,v)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',abort);worker.terminate();fn(v)};
    if(signal){if(signal.aborted)return abort();signal.addEventListener('abort',abort,{once:true})}
    worker.onmessage=e=>{const m=e.data||{};if(m.type==='status')onProgress?.(m.text||'Разбираю модель…');else if(m.type==='done')finish(resolve,{parts:m.parts,notice:m.notice,positions:new Float32Array(m.positions),normals:m.normalType==='int8'?new Int8Array(m.normals):new Float32Array(m.normals),colors:m.colors?(m.colorType==='uint8'?new Uint8Array(m.colors):new Float32Array(m.colors)):null,center:m.center,normalized:!!m.normalized,dimensions:m.dimensions,bytesRead:m.bytesRead,triangles:Number(m.triangles)||0,engine:m.engine||'worker',hasColors:!!m.hasColors});else if(m.type==='error')finish(reject,new Error(m.message||'Ошибка 3D worker'))};
    worker.onerror=e=>finish(reject,new Error(e.message||'Ошибка 3D worker'));
    worker.onmessageerror=()=>finish(reject,new Error('Не удалось получить геометрию из worker'));
    const payload=files.map(f=>({name:f.name,buffer:f.buffer,url:f.url,size:f.size}));
    const transfers=[...new Set(payload.map(f=>f.buffer).filter(b=>b instanceof ArrayBuffer))];
    try{worker.postMessage({type:'parse',files:payload,maxGeometryBytes,maxFileBytes,splitLimit},transfers)}catch(e){finish(reject,e)}
  });
}

async function loadGeometry(files,primaryName,opts={}){
  const list=Array.isArray(files)?[...files]:[{name:primaryName,buffer:files}];
  const index=list.findIndex(f=>f.name===primaryName);
  if(index>0)list.unshift(...list.splice(index,1));
  if(typeof Worker!=='undefined'){
    try{return await parseWithModelWorker(list,opts)}catch(e){
      if(e.name==='AbortError'||opts.signal?.aborted||extOf(primaryName)==='.stl')throw e;
      console.warn('3D worker failed, trying main-thread fallback:',e);
      const primary=list.find(f=>f.name===primaryName)||list[0];
      if(!primary||!primary.buffer?.byteLength)throw e;
      try{const g=parse(primary.buffer,primary.name);g.engine='main-thread fallback';return g}catch(nativeError){throw new Error(`${e.message}; fallback: ${nativeError.message}`)}
    }
  }
  const primary=list.find(f=>f.name===primaryName)||list[0];
  if(!primary)throw new Error('Нет файла модели');
  if(extOf(primary.name)==='.stl')return WebEngineSTL.parse(primary,opts);
  const g=parse(primary.buffer,primary.name);g.engine='native fallback';return g;
}


// The public catalogue never retains typed geometry or arbitrary JSON fields.
function catalogFields(input) {
  if (!input || typeof input!=='object' || Array.isArray(input)) throw TypeError('Expected a metadata object');
  const data={};
  for(const key of ['name','group','manufacturer','partNumber','description','url']) {
    if(!Object.hasOwn(input,key)) continue;
    if(typeof input[key]!=='string') throw TypeError(key+' must be a string');
    data[key]=input[key];
  }
  if(Object.hasOwn(input,'explode')) {
    if(!Array.isArray(input.explode)||input.explode.length!==3||!input.explode.every(Number.isFinite))
      throw TypeError('explode must contain three finite numbers');
    data.explode=[...input.explode];
  }
  if(data.url && !/^https?:\/\//i.test(data.url)) throw Error('Use an HTTP(S) product URL');
  if(data.url) data.url=new URL(data.url).href;
  return data;
}

function prepareParts(g) {
  const pos=g.positions, ids=new Set();
  const ranges=g.parts?.length?g.parts:[{id:'mesh',name:'Mesh',first:0,count:pos.length/3}];
  if(ranges.length>0xffffff) throw Error('Too many parts for 24-bit selection');
  let cursor=0;
  const scale=(Math.max(...(g.dimensions || [])) || 1)/1.75;
  const result=ranges.map(({first,count,id,name,group,metadata},index)=>{
    if(first!==cursor || !Number.isSafeInteger(count) || count<=0 || count%3 || first+count>pos.length/3)
      throw Error('Part ranges must cover consecutive complete triangles');
    if(!id || typeof id!=='string' || ids.has(id)) throw Error('Part IDs must be unique strings');
    ids.add(id); cursor+=count;
    const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
    for(let i=3*first;i<3*cursor;i+=3) for(let j=0;j<3;j++){
      const v=pos[i+j];
      if(v<min[j]) min[j]=v;
      if(v>max[j]) max[j]=v;
    }
    const center=min.map((v,j)=>(v+max[j])/2);
    const dimensions=min.map((v,j)=>(max[j]-v)*scale);
    const defaults={name:name||id,group:group||'',...catalogFields(metadata || {})};
    return {first,count,id,defaults,data:defaults,dimensions,center,hidden:false,key:index+1};
  });
  if(cursor*3!==pos.length) throw Error('Incomplete part ranges');
  return result;
}

function createRenderer(canvas,geometry,{onInfo,onError,onChange,metadata,onSurface}={},formatName='3D'){
  geometry=normalizeGeometry(geometry);
  const vertexCount=geometry.positions.length/3,triangles=vertexCount/3;
  const info={triangles,format:formatName,engine:geometry.engine||'browser',colors:!!geometry.hasColors,dimensions:geometry.dimensions,bytesRead:geometry.bytesRead};
  const parts=prepareParts(geometry), byId=new Map(parts.map(p=>[p.id,p]));
  info.partCount=parts.length; info.notice=geometry.notice;
  let selected=null,solo=null,spread=0,down=null,redraw;
  function lookup(id) {
    const p=byId.get(id);
    if(!p) throw Error('Unknown part: '+id);
    return p;
  }
  const visible=p=>solo!==null?p.id===solo:!p.hidden;
  const modelScale=1.75/(Math.max(...(info.dimensions||[]))||1);
  let moveIds=null;function offset(p,j) {
    if(moveIds)return j===2&&moveIds.has(p.id)?spread:0;return spread * (p.data.explode ? p.data.explode[j]*modelScale : p.center[j]);
  }
  function describe(p) {
    return {...p.data,id:p.id,dimensions:[...p.dimensions],triangles:p.count/3,
      visible:visible(p),hidden:p.hidden,selected:selected===p.id,isolated:solo===p.id};
  }
  function listParts(){return parts.map(describe)}
  function setMetadata(input,notify=true) {
    const map=typeof input==='string'?JSON.parse(input):input;
    if(!map || typeof map!=='object' || Array.isArray(map)) throw TypeError('Expected JSON keyed by component ID');
    const changes=new Map(),unmatched=[];
    for(const [id,value] of Object.entries(map)) {
      if(!byId.has(id)) {unmatched.push(id);continue}
      changes.set(id,catalogFields(value));
    }
    for(const p of parts) p.data={...p.defaults,...changes.get(p.id)};
    if(notify) redraw();
    return {matched:changes.size,unmatched};
  }
  function exportMetadata() {
    return Object.fromEntries(parts.map(p=>[p.id,{manufacturer:'',partNumber:'',description:'',url:'',...p.data}]));
  }
  if(metadata!=null) setMetadata(metadata,false);
  const gl=canvas.getContext('webgl',{antialias:true,alpha:true});if(!gl)throw new Error('WebGL недоступен в этом браузере');
  if(gl.isContextLost())throw new Error('Видеокарта восстанавливает 3D-контекст. Повтори открытие модели через несколько секунд.');
  let target=null,colorBuffer=null,depthBuffer=null,tw=0,th=0;
  const buffers=[],shaders=[],events=new AbortController();let prog=null,ro=null;
  let pivot=null;
  let orientation=initialOrientation(),distance=3.25,panX=0,panY=0,dirty=true,raf=0,drag=null,disposed=false;
  function dispose({loseContext=false}={}){
    if(disposed)return;disposed=true;events.abort();ro?.disconnect();if(raf)cancelAnimationFrame(raf);
    gl.deleteFramebuffer(target);gl.deleteTexture(colorBuffer);gl.deleteRenderbuffer(depthBuffer);
    for(const b of buffers)gl.deleteBuffer(b);for(const s of shaders)gl.deleteShader(s);if(prog)gl.deleteProgram(prog);
    geometry=null;drag=null;
    if(loseContext)gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  try{
  const vs=`uniform mat3 uTilt;uniform vec3 uOffset;attribute vec3 aPosition;attribute vec3 aNormal;attribute vec3 aColor;uniform mat4 uMVP;uniform mat4 uModel;varying vec3 vN;varying vec3 vP;varying vec3 vColor;void main(){vec4 p=uModel*vec4(uTilt*aPosition+uOffset,1.0);vP=p.xyz;vN=mat3(uModel)*uTilt*aNormal;vColor=aColor;gl_Position=uMVP*vec4(uTilt*aPosition+uOffset,1.0);}`;
  const fs=`#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec4 uPick;uniform float uActive;
varying vec3 vN;varying vec3 vP;varying vec3 vColor;void main(){if(uPick.a>0.5){gl_FragColor=uPick;return;}vec3 N=dot(vN,vN)>.000001?normalize(vN):vec3(0.0,0.0,1.0);if(!gl_FrontFacing)N=-N;vec3 L1=normalize(vec3(.38,.70,.60));vec3 L2=normalize(vec3(-.72,.22,.50));float key=abs(dot(N,L1));float fill=abs(dot(N,L2));float top=max(dot(N,vec3(0.0,1.0,0.0)),0.0);vec3 base=max(vColor,vec3(.025));vec3 col=base*(.52+.30*key+.15*fill+.08*top);gl_FragColor=vec4(mix(col,vec3(.02,.79,.69)*(.38+.55*key+.25*fill),uActive),1.0);}`;
  prog=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){const shader=compile(gl,type,source);shaders.push(shader);gl.attachShader(prog,shader);}
  gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog)||'link error');gl.useProgram(prog);
  function upload(name,data){
    const attribute=gl.getAttribLocation(prog,name);
    if(!data){gl.disableVertexAttribArray(attribute);gl.vertexAttrib3f(attribute,.58,.66,.88);return;}
    const buffer=gl.createBuffer();buffers.push(buffer);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw new Error('Видеокарте не хватило памяти для модели. Закрой другие 3D-вкладки и повтори открытие.');
    const type=data instanceof Int8Array?gl.BYTE:data instanceof Uint8Array?gl.UNSIGNED_BYTE:gl.FLOAT;
    gl.enableVertexAttribArray(attribute);gl.vertexAttribPointer(attribute,3,type,type!==gl.FLOAT,0,0);
  }
  upload('aPosition',geometry.positions);upload('aNormal',geometry.normals);upload('aColor',geometry.colors);
  // WebGL owns the uploaded data. Do not retain another complete mesh in JS closures.
  const surfacePositions=geometry.positions;geometry=null;
  const uMVP=gl.getUniformLocation(prog,'uMVP'),uModel=gl.getUniformLocation(prog,'uModel');
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);gl.clearColor(0,0,0,0);
  function resize(){const r=canvas.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1),w=Math.max(2,Math.round(r.width*dpr)),h=Math.max(2,Math.round(r.height*dpr));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;dirty=true;}drawSoon();}
  const uPick=gl.getUniformLocation(prog,'uPick'),uActive=gl.getUniformLocation(prog,'uActive');
  let tilt=null;const uTilt=gl.getUniformLocation(prog,'uTilt'),identity=[1,0,0,0,1,0,0,0,1];const uOffset=gl.getUniformLocation(prog,'uOffset');
  const modelPositions=surfacePositions;
  let rays, overlayCount=0;
  const overlay=gl.createBuffer();buffers.push(overlay);
  const attrs=['aPosition','aNormal','aColor'].map(name=>gl.getAttribLocation(prog,name));
  const bindings=attrs.map(a=>[gl.getVertexAttrib(a,gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING),
    gl.getVertexAttrib(a,gl.VERTEX_ATTRIB_ARRAY_TYPE),gl.getVertexAttrib(a,gl.VERTEX_ATTRIB_ARRAY_NORMALIZED)]);
  let wireRanges=[],savedCamera=null
  function saveView(){savedCamera={pivot,orientation:[...orientation],distance,panX,panY}}
  function restoreView(){if(savedCamera){({pivot,orientation,distance,panX,panY}=savedCamera);savedCamera=null;drawSoon()}}
  function framePath(points){
    const lo=[0,1,2].map(k=>Math.min(...points.map(p=>p[k])))
    const hi=[0,1,2].map(k=>Math.max(...points.map(p=>p[k])))
    pivot={center:lo.map((x,k)=>(x+hi[k])/2)}
    distance=Math.max(.2,1.65*Math.hypot(...hi.map((x,k)=>x-lo[k])))
    panX=panY=0;drawSoon()
  }
  function setOverlay(vertices,ranges=[]){
    wireRanges=ranges
    gl.bindBuffer(gl.ARRAY_BUFFER,overlay);
    gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.DYNAMIC_DRAW);
    overlayCount=vertices.length/9;drawSoon();
  }
  function drawOverlay(picking){
    gl.uniform1f(uActive,0);gl.uniformMatrix3fv(uTilt,false,identity);gl.uniform3f(uOffset,0,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,overlay);
    attrs.forEach((a,i)=>{gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,36,i*12)});
    if(!picking)gl.drawArrays(gl.TRIANGLES,0,overlayCount)
    else for(let j=0;j<wireRanges.length;j++){
      const k=parts.length+1+j,r=wireRanges[j]
      gl.uniform4f(uPick,(k&255)/255,((k>>8)&255)/255,(k>>16)/255,1)
      gl.drawArrays(gl.TRIANGLES,r.first,r.count)
    }
    attrs.forEach((a,i)=>{
      const [buffer,type,norm]=bindings[i];
      if(!buffer){gl.disableVertexAttribArray(a);return}
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.vertexAttribPointer(a,3,type,norm,0,0);
    });
  }
  function surfaceAt(id,x,y){
    if(!id||!rays)return null;
    const {R,V,P}=rays,rect=canvas.getBoundingClientRect();
    const inverse=([a,b,c])=>[0,4,8].map(i=>a*R[i]+b*R[i+1]+c*R[i+2]);
    let o=inverse([-V[12],-V[13],-V[14]]);
    let d=inverse([(2*(x-rect.left)/rect.width-1)/P[0],(1-2*(y-rect.top)/rect.height)/P[5],-1]);
    if(tilt&&moveIds.has(id)){
 o=tilt.inv(o.map((v,j)=>v-tilt.offset[j]));d=tilt.inv(d)
 }
 const part=lookup(id),v=modelPositions;
    let best=Infinity, hit=null;
    for(let i=part.first*3;i<(part.first+part.count)*3;i+=9){
      const ax=v[i],ay=v[i+1],az=v[i+2],bx=v[i+3]-ax,by=v[i+4]-ay,bz=v[i+5]-az;
      const cx=v[i+6]-ax,cy=v[i+7]-ay,cz=v[i+8]-az;
      const nx=by*cz-bz*cy,ny=bz*cx-bx*cz,nz=bx*cy-by*cx;
      const denom=nx*d[0]+ny*d[1]+nz*d[2];
      if(Math.abs(denom)<1e-14)continue;
      const t=((ax-o[0])*nx+(ay-o[1])*ny+(az-o[2])*nz)/denom;
      if(t<0||t>=best)continue;
      const px=o[0]+t*d[0]-ax,py=o[1]+t*d[1]-ay,pz=o[2]+t*d[2]-az;
      const u=(py*cz-pz*cy)*nx+(pz*cx-px*cz)*ny+(px*cy-py*cx)*nz;
      const w=(by*pz-bz*py)*nx+(bz*px-bx*pz)*ny+(bx*py-by*px)*nz;
      if(u<0||w<0||u+w>nx*nx+ny*ny+nz*nz)continue;
      best=t;
      const mag=-Math.sign(denom)/Math.hypot(nx,ny,nz);
      hit={part:id,point:o.map((a,j)=>a+t*d[j]),normal:[nx*mag,ny*mag,nz*mag]};
    }
    return hit;
  }
  function renderNow(picking=false) {
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const aspect=canvas.width/Math.max(1,canvas.height);
    const P=perspective(Math.PI/4,aspect,.05,100),R=qMat4(orientation),V=translate(-distance/Math.min(1,aspect));
    V[12]=panX; V[13]=panY;
    if(pivot){
      const [x,y,z]=tilt&&moveIds.has(pivot.id)?tilt.rot(pivot.center).map((v,j)=>v+tilt.offset[j]):pivot.center.map((v,j)=>v+offset(pivot,j));
      for(let j=0;j<3;j++) V[12+j]-=R[j]*x+R[j+4]*y+R[j+8]*z;
    }
    rays={R,V,P};gl.uniformMatrix4fv(uModel,false,R);
    gl.uniformMatrix4fv(uMVP,false,mul4(P,mul4(V,R)));
    if(!picking) gl.uniform4f(uPick,0,0,0,0);
    for(const p of parts) {
      if(!visible(p)) continue;
      const k=p.key;
      if(picking) gl.uniform4f(uPick,(k&255)/255,((k>>8)&255)/255,(k>>16)/255,1);
      gl.uniform1f(uActive,selected===p.id ? .72 : 0);
      if(tilt&&moveIds.has(p.id)){gl.uniformMatrix3fv(uTilt,false,tilt.R.flat());gl.uniform3fv(uOffset,tilt.offset)}
 else{gl.uniformMatrix3fv(uTilt,false,identity);gl.uniform3f(uOffset,offset(p,0),offset(p,1),offset(p,2))}
      gl.drawArrays(gl.TRIANGLES,p.first,p.count);
    }
    if(overlayCount)drawOverlay(picking);
  }

  // An unmultisampled target keeps adjacent ID colors from mixing at edges.
  function pick(clientX,clientY) {
    const rect=canvas.getBoundingClientRect(),w=canvas.width,h=canvas.height;
    const x=Math.floor((clientX-rect.left)*w/rect.width),y=h-1-Math.floor((clientY-rect.top)*h/rect.height);
    if(x<0||y<0||x>=w||y>=h||disposed) return null;
    if(!target) {
      target=gl.createFramebuffer(); colorBuffer=gl.createTexture(); depthBuffer=gl.createRenderbuffer();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    try {
      if(tw!==w||th!==h) {
        gl.bindTexture(gl.TEXTURE_2D,colorBuffer);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,colorBuffer,0);
        gl.bindTexture(gl.TEXTURE_2D,null);
        gl.bindRenderbuffer(gl.RENDERBUFFER,depthBuffer);
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depthBuffer);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Selection framebuffer unavailable');
        tw=w; th=h;
      }
      gl.disable(gl.DITHER); gl.enable(gl.SCISSOR_TEST); gl.scissor(x,y,1,1);
      renderNow(true);
      const pixel=new Uint8Array(4);
      gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      const key=pixel[0]+256*pixel[1]+65536*pixel[2];
      const wire=wireRanges[key-1-parts.length]
      return wire?{wire:wire.id}:parts[key-1]?.id??null;
    } finally {
      gl.disable(gl.SCISSOR_TEST); gl.enable(gl.DITHER);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null); gl.bindRenderbuffer(gl.RENDERBUFFER,null);
    }
  }
  function changed(){
    drawSoon();
    onChange?.({selected,solo,spread});
  }
  redraw=changed;
  function select(id=null){if(id!==null) lookup(id);selected=id;changed()}
  function isolate(id=null){if(id!==null) {lookup(id);selected=id} solo=id;changed()}
  function setVisible(ids,value) {
    const items=(Array.isArray(ids)?ids:[ids]).map(lookup);
    solo=null;
    for(const p of items) p.hidden=!value;
    changed();
  }
  function showAll(){for(const p of parts)p.hidden=false;solo=null;changed()}
  function explode(factor=0) {
    if(!Number.isFinite(factor)||factor<0) throw RangeError('Invalid explosion factor');
    spread=factor; changed();
  }
  function focus(id) {
    const p=lookup(id);
    pivot=p;
    panX=panY=0;
    const span=Math.max(...(info.dimensions||[]))||1;
    distance=Math.max(.2,2.7*Math.hypot(...p.dimensions)/span);
    p.hidden=false; if(solo)solo=id;
    selected=id; changed();
  }
  function draw(){raf=0;if(disposed||!dirty)return;dirty=false;renderNow();}
  function drawSoon(){if(disposed)return;dirty=true;if(!raf)raf=requestAnimationFrame(draw)}
  function reset(){pivot=null;orientation=initialOrientation();distance=3.25;panX=panY=0;drawSoon()}
  function setView(view){orientation=view==='back'?qAxis([1,0,0],Math.PI):view==='front'?[0,0,0,1]:view==='top'?qAxis([1,0,0],-Math.PI/2):view==='right'?qAxis([0,1,0],-Math.PI/2):initialOrientation();panX=panY=0;drawSoon()}
  function snapshot(width=420,height=260){if(disposed||!canvas.width||!canvas.height)return'';renderNow();const out=document.createElement('canvas');out.width=width;out.height=height;const ctx=out.getContext('2d');if(!ctx)return'';let data='',drawn=false;try{ctx.drawImage(canvas,0,0,width,height);drawn=true;data=out.toDataURL('image/webp',.78)}catch{}if(!drawn)return'';if(!data||!data.startsWith('data:image/webp'))try{data=out.toDataURL('image/jpeg',.78)}catch{}return data}
  const listen=(type,fn,options={})=>canvas.addEventListener(type,fn,{...options,signal:events.signal});
  listen('pointerdown',e=>{if(e.button!==0&&e.button!==2)return;drag={x:e.clientX,y:e.clientY,orientation:[...orientation],pan:e.shiftKey||e.button===2,panX,panY};canvas.setPointerCapture(e.pointerId);e.preventDefault()});
  listen('pointermove',e=>{if(!drag)return;if(drag.pan){const rect=canvas.getBoundingClientRect(),unit=2*distance*Math.tan(Math.PI/8)/Math.max(1,Math.min(rect.width,rect.height));panX=drag.panX+(e.clientX-drag.x)*unit;panY=drag.panY-(e.clientY-drag.y)*unit;drawSoon();return;}const dx=(e.clientX-drag.x)*.008,dy=(e.clientY-drag.y)*.008,len=Math.hypot(dx,dy);if(len>.00001){const delta=qAxis([dy/len,dx/len,0],len);orientation=qNormalize(qMul(delta,drag.orientation));drawSoon()}});
  listen('pointerup',()=>drag=null);listen('pointercancel',()=>drag=null);listen('lostpointercapture',()=>drag=null);
  listen('contextmenu',e=>e.preventDefault());
  function zoomAt(factor,x=0,y=0){
    const r=canvas.getBoundingClientRect(),old=distance
    distance=Math.max(.2,Math.min(20,distance/factor))
    const diff=(old-distance)*2*Math.tan(Math.PI/8)/Math.max(1,Math.min(r.width,r.height))
    panX-=x*diff;panY+=y*diff;drawSoon()
  }
  listen('wheel',e=>{e.preventDefault();const r=canvas.getBoundingClientRect();zoomAt(Math.exp(-e.deltaY*.001),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)},{passive:false});listen('dblclick',reset);
  listen('webglcontextlost',e=>{e.preventDefault();dispose();onError?.(new Error('3D-контекст потерян. Повтори открытие модели.'));});
  listen('pointerdown',e=>{down=e.isPrimary && !e.shiftKey && e.button===0?[e.clientX,e.clientY]:null});
  listen('pointermove',e=>{if(down && Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)down=null});
  listen('pointercancel',()=>down=null);
  listen('pointerup',e=>{if(down && e.button===0){const id=pick(e.clientX,e.clientY);if(onSurface)onSurface(id?.wire?id:surfaceAt(id,e.clientX,e.clientY));else select(id)};down=null});
  ro=new ResizeObserver(resize);ro.observe(canvas);resize();onInfo?.(info);
  return {project(p){return rays&&WireEdit.project(mul4(rays.P,mul4(rays.V,rays.R)),canvas,p)},moveLid(ids,delta,T){tilt=T;moveIds=new Set(ids);explode(delta)},zoomAt,setOverlay,saveView,restoreView,framePath,reset,setView,snapshot,dispose,listParts,setMetadata,exportMetadata,pick,select,isolate,setVisible,showAll,explode,focus};
  }catch(error){dispose();throw error;}
}

async function mount(canvas,files,name,options={}){
  const {onInfo,onError,onProgress,signal,maxGeometryBytes,maxFileBytes,splitLimit}=options;
  try{
    onProgress?.('Готовлю импортёр…');
    const geometry=await loadGeometry(files,name,{onProgress,signal,maxGeometryBytes,maxFileBytes,splitLimit});
    if(signal?.aborted)throw new DOMException('Просмотр отменён','AbortError');
    return createRenderer(canvas,geometry,options,extOf(name).slice(1).toUpperCase()||'3D');
  }catch(e){onError?.(e);throw e}
}

window.WebEngine3D={loadGeometry,normalizeGeometry,createRenderer,mount,extractIptPreview,formats:['.3d','.3ds','.3mf','.ac','.ac3d','.acc','.amj','.ase','.ask','.b3d','.blend','.bvh','.csm','.cob','.dae','.dxf','.enff','.fbx','.glb','.gltf','.hmb','.ifc','.iqm','.ipt','.irr','.irrmesh','.lwo','.lws','.lxo','.m3d','.md2','.md3','.md5','.md5mesh','.md5anim','.md5camera','.mdc','.mdl','.mesh','.mesh.xml','.mot','.ms3d','.ndo','.nff','.obj','.off','.ogex','.ply','.pmx','.prj','.q3o','.q3s','.raw','.scn','.sib','.smd','.stp','.step','.stl','.ter','.uc','.usd','.usda','.usdc','.vta','.x','.x3d','.xgl','.zgl'],engine:'AssimpJS/WASM'};
})();
