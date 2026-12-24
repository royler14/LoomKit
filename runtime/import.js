/* Streaming STL import, shared by the worker and the no-worker fallback. */
(()=>{
'use strict';
const BLOCK_TRIANGLES=16384, DEFAULT_COLOR=[148,168,224];

async function parse(source,{signal,onProgress=()=>{},maxGeometryBytes=512*1024*1024,maxFileBytes=4*1024*1024*1024}={}){
  let reader,total=0,received=0,lastProgress=0;
  if(source.buffer instanceof ArrayBuffer){
    total=source.buffer.byteLength;
    let consumed=false;
    reader={async read(){if(consumed)return{done:true};consumed=true;return{value:new Uint8Array(source.buffer),done:false}},async cancel(){}};
  }else{
    const response=await fetch(source.url,{signal});
    if(!response.ok)throw new Error(`HTTP ${response.status}: ${source.name||'STL'}`);
    total=Number(response.headers.get('Content-Length'))||Number(source.size)||0;
    if(total>maxFileBytes){await response.body?.cancel();throw new Error('STL: файл превышает бюджет загрузки');}
    if(!response.body)throw new Error('Браузер не поддерживает потоковую загрузку STL');
    reader=response.body.getReader();
  }
  let pending=new Uint8Array(0),offset=0;
  const check=()=>{if(signal?.aborted)throw new DOMException('Просмотр отменён','AbortError')};
  async function read(size){
    check();
    const bytes=new Uint8Array(size);let written=0;
    while(written<size){
      if(offset===pending.length){
        const next=await reader.read();check();
        if(next.done)break;
        pending=next.value;offset=0;received+=pending.length;
        if(received>maxFileBytes)throw new Error('STL: файл превышает бюджет загрузки');
      }
      const take=Math.min(size-written,pending.length-offset);
      bytes.set(pending.subarray(offset,offset+take),written);written+=take;offset+=take;
    }
    return bytes.subarray(0,written);
  }
  const report=(count,expected=0)=>{
    const now=Date.now();if(now-lastProgress<100&&count!==expected)return;lastProgress=now;
    onProgress(expected?`Читаю STL: ${Math.floor(count/expected*100)}% · ${count.toLocaleString('ru-RU')} / ${expected.toLocaleString('ru-RU')} треугольников`:`Читаю STL: ${count.toLocaleString('ru-RU')} треугольников`);
  };
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  let positions,normals,colors=null,count=0,capacity=0;
  function checkBudget(triangles,withColors=false,multiplier=1){
    if(triangles*9*(withColors?6:5)*multiplier>maxGeometryBytes)
      throw new Error(`STL: для ${triangles.toLocaleString('ru-RU')} треугольников нужно больше памяти, чем доступно для просмотра на этом устройстве`);
  }
  function allocate(triangles){
    checkBudget(triangles);capacity=triangles;
    positions=new Float32Array(triangles*9);normals=new Int8Array(triangles*9);
  }
  function addTriangle(vertices,nx,ny,nz,color=null){
    const base=count*9;
    for(let i=0;i<9;i++){
      const v=vertices[i];if(!Number.isFinite(v)||Math.abs(v)>3.402823466e38)throw new Error(`STL: неверная координата в треугольнике ${count+1}`);
      positions[base+i]=v;const axis=i%3;
      if(v<min[axis])min[axis]=v;if(v>max[axis])max[axis]=v;
    }
    let length=Math.hypot(nx,ny,nz);
    if(!Number.isFinite(length)||length<1e-12){
      const ux=vertices[3]-vertices[0],uy=vertices[4]-vertices[1],uz=vertices[5]-vertices[2];
      const vx=vertices[6]-vertices[0],vy=vertices[7]-vertices[1],vz=vertices[8]-vertices[2];
      nx=uy*vz-uz*vy;ny=uz*vx-ux*vz;nz=ux*vy-uy*vx;length=Math.hypot(nx,ny,nz);
    }
    if(!length){nx=0;ny=0;nz=1;length=1;}
    nx=Math.round(nx/length*127);ny=Math.round(ny/length*127);nz=Math.round(nz/length*127);
    for(let i=0;i<9;i+=3){normals[base+i]=nx;normals[base+i+1]=ny;normals[base+i+2]=nz;}
    if(color&&!colors){
      checkBudget(capacity,true);colors=new Uint8Array(capacity*9);
      for(let i=0;i<base;i+=3)colors.set(DEFAULT_COLOR,i);
    }
    if(colors)for(let i=0;i<9;i+=3)colors.set(color||DEFAULT_COLOR,base+i);
    count++;
  }
  try{
    const header=await read(84),view=new DataView(header.buffer,header.byteOffset,header.byteLength);
    const declared=header.length===84?view.getUint32(80,true):0,expectedBytes=84+declared*50;
    const startsSolid=/^\s*solid(?:\s|$)/i.test(new TextDecoder().decode(header));
    // A binary STL may also start with "solid". Prefer its exact length when known.
    const binary=header.length===84&&(!startsSolid||(declared>0&&total===expectedBytes)||header.includes(0));
    if(binary){
      if(!declared)throw new Error('STL: нет треугольников');
      if(total&&expectedBytes>total)throw new Error('STL: файл обрезан — размер не соответствует числу треугольников');
      if(expectedBytes>maxFileBytes)throw new Error('STL: файл превышает бюджет загрузки');
      allocate(declared);
      let magics=null;
      for(let i=0;i<=70;i++)if(header[i]===67&&header[i+1]===79&&header[i+2]===76&&header[i+3]===79&&header[i+4]===82&&header[i+5]===61){magics=[header[i+6],header[i+7],header[i+8]];break;}
      const vertices=new Float64Array(9);
      while(count<declared){
        const triangles=Math.min(BLOCK_TRIANGLES,declared-count),bytes=await read(triangles*50);
        if(bytes.length!==triangles*50)throw new Error('STL: файл обрезан при чтении треугольников');
        const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
        for(let o=0;o<bytes.length;o+=50){
          for(let j=0;j<9;j++)vertices[j]=dv.getFloat32(o+12+j*4,true);
          const attr=dv.getUint16(o+48,true);let color=null;
          if(magics)color=attr&0x8000?magics:[Math.round((attr&31)*255/31),Math.round(((attr>>5)&31)*255/31),Math.round(((attr>>10)&31)*255/31)];
          else if(attr&0x8000)color=[Math.round(((attr>>10)&31)*255/31),Math.round(((attr>>5)&31)*255/31),Math.round((attr&31)*255/31)];
          addTriangle(vertices,dv.getFloat32(o,true),dv.getFloat32(o+4,true),dv.getFloat32(o+8,true),color);
        }
        report(count,declared);
      }
    }else{
      // Keep only a small text window and typed geometry blocks for ASCII STL.
      const chunks=[],decoder=new TextDecoder(),vertices=new Float64Array(9);
      let line='',vertexCount=0,nx=0,ny=0,nz=0,allCount=0,facet=false;
      allocate(Math.min(BLOCK_TRIANGLES,Math.floor(maxGeometryBytes/90)));
      if(!capacity)throw new Error('STL: недостаточно памяти для геометрии');
      function consumeLine(raw){
        const text=raw.trim();if(!text)return;
        const parts=text.split(/\s+/),key=parts[0].toLowerCase();
        if(key==='facet'){
          if(facet)throw new Error('STL: незавершённая грань');
          facet=true;vertexCount=0;nx=+parts[2];ny=+parts[3];nz=+parts[4];
        }else if(key==='vertex'){
          if(!facet||vertexCount>=3||parts.length!==4)throw new Error('STL: неверная ASCII грань');
          vertices.set([+parts[1],+parts[2],+parts[3]],vertexCount++*3);
        }else if(key==='endfacet'){
          if(!facet||vertexCount!==3)throw new Error('STL: неполная ASCII грань');
          if(count===capacity){chunks.push({positions,normals});allocate(capacity);count=0;}
          checkBudget(allCount+1,false,2);addTriangle(vertices,nx,ny,nz);allCount++;facet=false;
        }
      }
      function consume(text,final=false){
        line+=text;let start=0,match;const newline=/[\r\n]/g;
        while((match=newline.exec(line))!==null){consumeLine(line.slice(start,match.index));start=match.index+1;}
        line=line.slice(start);if(line.length>65536)throw new Error('STL: слишком длинная строка ASCII');
        if(final&&line){consumeLine(line);line='';}
      }
      consume(decoder.decode(header,{stream:true}));
      while(true){const bytes=await read(256*1024);if(!bytes.length)break;consume(decoder.decode(bytes,{stream:true}));report(allCount);}
      consume(decoder.decode(),true);
      if(facet)throw new Error('STL: файл обрезан внутри ASCII грани');
      if(!allCount)throw new Error('STL: не нашёл треугольную геометрию');
      chunks.push({positions:positions.subarray(0,count*9),normals:normals.subarray(0,count*9)});
      allocate(allCount);let dest=0;
      for(let i=0;i<chunks.length;i++){const chunk=chunks[i];positions.set(chunk.positions,dest);normals.set(chunk.normals,dest);dest+=chunk.positions.length;chunks[i]=null;}
      count=allCount;
    }
    onProgress('Подготавливаю модель к показу…');
    const dimensions=max.map((v,i)=>v-min[i]),span=Math.max(...dimensions)||1,scale=1.75/span,center=min.map((v,i)=>v/2+max[i]/2);
    for(let i=0;i<positions.length;i+=3){positions[i]=(positions[i]-center[0])*scale;positions[i+1]=(positions[i+1]-center[1])*scale;positions[i+2]=(positions[i+2]-center[2])*scale;}
    return{positions,normals,colors,hasColors:!!colors,normalized:true,center,dimensions,triangles:count,bytesRead:received,engine:'STL streaming worker'};
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock?.();}
}
globalThis.WebEngineSTL={parse};
})();

/* Client-side 3D import worker. AssimpJS + WebAssembly runs in the browser, never on the VPS. */
'use strict';


const MAX_TRIANGLES = 2_000_000;
const IDENTITY = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
const DEFAULT_COLOR = [0.58, 0.66, 0.88];
let assimpPromise = null;
let occtPromise = null;
let iptWasmPromise = null;

const extOf = name => {
  const m = String(name || '').toLowerCase().match(/\.[^.]+$/);
  return m ? m[0] : '';
};

function loadAssimp() {
  if (assimpPromise) return assimpPromise;
  assimpPromise = (async () => {
    importScripts('./vendor/assimpjs.js?v=0.0.10');
    if (typeof self.assimpjs !== 'function') throw new Error('AssimpJS не загружен');
    return self.assimpjs({ locateFile: name => `./vendor/${name}` });
  })();
  return assimpPromise;
}

function optionalImportScripts(url) {
  try {
    importScripts(url);
    return true;
  } catch (error) {
    return false;
  }
}

function occtFactory() {
  if (typeof self.occtimportjs === 'function') return self.occtimportjs;
  try {
    if (typeof occtimportjs === 'function') return occtimportjs;
  } catch (_) {}
  return null;
}

function iptWasmInit() {
  if (typeof self.wasm_bindgen === 'function') return self.wasm_bindgen;
  try {
    if (typeof wasm_bindgen === 'function') return wasm_bindgen;
  } catch (_) {}
  return null;
}

function loadOcct() {
  if (occtPromise) return occtPromise;
  occtPromise = (async () => {
    if (!occtFactory() && !optionalImportScripts('./vendor/occt-import-js.js?v=0.0.23')) {
      throw new Error('occt-import-js не найден в ./vendor');
    }
    const factory = occtFactory();
    if (typeof factory !== 'function') throw new Error('occt-import-js не загрузился');
    return factory({ locateFile: name => `./vendor/${name}` });
  })();
  return occtPromise;
}

function loadIptWasm() {
  if (iptWasmPromise) return iptWasmPromise;
  iptWasmPromise = (async () => {
    if (!iptWasmInit() && !optionalImportScripts('./vendor/ipt-wasm/ipt_wasm.js?v=media15')) {
      throw new Error('IPT WASM не собран: нет ./vendor/ipt-wasm/ipt_wasm.js');
    }
    const init = iptWasmInit();
    if (typeof init !== 'function') throw new Error('IPT WASM loader не найден');
    const exports = await init('./vendor/ipt-wasm/ipt_wasm_bg.wasm?v=media15');
    const api = typeof init.ipt_to_step === 'function' ? init : exports;
    if (typeof api?.ipt_to_step !== 'function') throw new Error('IPT WASM не экспортирует ipt_to_step');
    return api;
  })();
  return iptWasmPromise;
}

function mul4(a, b) {
  const o = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c];
    }
  }
  return o;
}

function point(m, v) {
  const x = Number(v[0]) || 0, y = Number(v[1]) || 0, z = Number(v[2]) || 0;
  const w = m[12] * x + m[13] * y + m[14] * z + m[15];
  const iw = w && Math.abs(w - 1) > 1e-8 ? 1 / w : 1;
  return [
    (m[0] * x + m[1] * y + m[2] * z + m[3]) * iw,
    (m[4] * x + m[5] * y + m[6] * z + m[7]) * iw,
    (m[8] * x + m[9] * y + m[10] * z + m[11]) * iw
  ];
}

function normalPoint(m, v) {
  const x = Number(v[0]) || 0, y = Number(v[1]) || 0, z = Number(v[2]) || 0;
  let nx = m[0] * x + m[1] * y + m[2] * z;
  let ny = m[4] * x + m[5] * y + m[6] * z;
  let nz = m[8] * x + m[9] * y + m[10] * z;
  const len = Math.hypot(nx, ny, nz);
  if (!Number.isFinite(len) || len <= 1e-8) return null;
  return [nx / len, ny / len, nz / len];
}

function triNormal(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function cleanNormal(n, fallback) {
  if (!n || !Number.isFinite(n[0]) || !Number.isFinite(n[1]) || !Number.isFinite(n[2])) return fallback;
  const len = Math.hypot(n[0], n[1], n[2]);
  return len > 1e-8 ? [n[0] / len, n[1] / len, n[2] / len] : fallback;
}

function cleanColor(c, fallback = DEFAULT_COLOR) {
  if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !Number.isFinite(c[2])) return fallback;
  const max = Math.max(c[0], c[1], c[2]);
  const scale = max > 1.01 ? 255 : 1;
  return [
    Math.max(0, Math.min(1, c[0] / scale)),
    Math.max(0, Math.min(1, c[1] / scale)),
    Math.max(0, Math.min(1, c[2] / scale))
  ];
}

function colorFromValue(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    const flat = Array.isArray(value[0]) ? value[0] : value;
    if (flat.length >= 3) return cleanColor(flat.map(Number), null);
  }
  if (typeof value === 'object') {
    if (['r', 'g', 'b'].every(k => k in value)) return cleanColor([+value.r, +value.g, +value.b], null);
    if (['red', 'green', 'blue'].every(k => k in value)) return cleanColor([+value.red, +value.green, +value.blue], null);
  }
  if (typeof value === 'string') {
    const nums = value.match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) || [];
    if (nums.length >= 3) return cleanColor(nums, null);
  }
  return null;
}

function materialColor(material) {
  if (!material) return null;
  for (const key of ['diffuse', 'baseColor', 'base_color', 'color']) {
    const c = colorFromValue(material[key]);
    if (c) return c;
  }
  const props = Array.isArray(material.properties) ? material.properties : [];
  const preferred = ['$clr.diffuse', '$clr.base', '$mat.gltf.pbrMetallicRoughness.baseColorFactor'];
  for (const needle of preferred) {
    const prop = props.find(p => String(p?.key || '').includes(needle));
    const c = colorFromValue(prop?.value ?? prop?.data ?? prop?.mData);
    if (c) return c;
  }
  const fallback = props.find(p => /diffuse|base.?color|albedo/i.test(String(p?.key || '')));
  return colorFromValue(fallback?.value ?? fallback?.data ?? fallback?.mData);
}

function meshVertexColorReader(mesh) {
  const sets = mesh?.colors || mesh?.colorsets || mesh?.vertexcolors;
  const raw = Array.isArray(sets?.[0]) ? sets[0] : Array.isArray(sets) && typeof sets[0] === 'number' ? sets : null;
  if (!raw || raw.length < 3) return null;
  const vertexCount = Array.isArray(mesh.vertices) ? Math.floor(mesh.vertices.length / 3) : 0;
  const stride = vertexCount && raw.length >= vertexCount * 4 ? 4 : 3;
  return index => {
    const offset = index * stride;
    return offset + 2 < raw.length ? cleanColor([+raw[offset], +raw[offset + 1], +raw[offset + 2]], null) : null;
  };
}

function addTriColors(colors, a, b = a, c = a) {
  colors.push(...cleanColor(a), ...cleanColor(b), ...cleanColor(c));
}

function pushTri(pos, nrm, a, b, c, na = null, nb = null, nc = null) {
  if (pos.length / 9 >= MAX_TRIANGLES) throw new Error(`Модель больше лимита предпросмотра: ${MAX_TRIANGLES.toLocaleString()} треугольников`);
  const face = triNormal(a, b, c);
  na = cleanNormal(na, face);
  nb = cleanNormal(nb, face);
  nc = cleanNormal(nc, face);
  pos.push(...a, ...b, ...c);
  nrm.push(...na, ...nb, ...nc);
}


// Ranges are expressed in vertices. Keep instance identity separate from display names.
function ranges(positions) {
  const parts = [], ids = new Set(), next = new Map();
  function finish(label, group = '', metadata = {}) {
    const first = parts.length ? parts.at(-1).first + parts.at(-1).count : 0;
    const count = positions.length / 3 - first;
    if (!count) return;
    const name = String(label || '').trim() || 'Part ' + (parts.length + 1);
    const base = String(metadata?.id || name);
    let id = base, n = next.get(base) || 2;
    while (ids.has(id)) id = base + '#' + n++;
    next.set(base, n);
    ids.add(id);
    parts.push({ id, name, first, count, group, metadata });
  }
  return { parts, finish };
}

// Union triangles sharing an exact Float32 position. Hash collisions compare XYZ.
function islands(g, limit) {
  const p = g.positions, n = p.length / 9;
  if (n < 2 || !limit) return;
  if (n > limit) { g.notice = 'Connectivity skipped above ' + limit + ' triangles'; return; }
  const parents = new Int32Array(n).fill(-1);
  function root(i) {
    while (parents[i] >= 0) {
      if (parents[parents[i]] >= 0) parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }
  const bits = new Uint32Array(p.buffer, p.byteOffset, p.length);
  const table = new Int32Array(2 ** Math.ceil(Math.log2(5*n)));
  const mask = table.length - 1;
  const word = j => p[j] === 0 ? 0 : bits[j];
  for (let i=0; i<p.length; i+=3) {
    let h = Math.imul(word(i),73856093)^Math.imul(word(i+1),19349663)^Math.imul(word(i+2),83492791);
    h = (h ^ (h >>> 16)) & mask;
    while (table[h]) {
      const j = table[h]-1;
      if (p[i]===p[j] && p[i+1]===p[j+1] && p[i+2]===p[j+2]) {
        let a=root(Math.floor(i/9)), b=root(Math.floor(j/9));
        if (a!==b) {
          if (parents[a]>parents[b]) [a,b]=[b,a];
          parents[a]+=parents[b]; parents[b]=a;
        }
        break;
      }
      h=(h+1)&mask;
    }
    if (!table[h]) table[h]=i+1;
  }
  const groups = new Map();
  for(let i=0;i<n;i++) {
    const k=root(i);
    groups.set(k,(groups.get(k)||0)+1);
    if(groups.size>4096) { g.notice='Over 4096 islands. Kept as one mesh'; return; }
  }
  if(groups.size<2) return;
  let offset=0;
  g.parts=[];
  for(const [k,size] of groups) {
    const id='island-'+(g.parts.length+1);
    g.parts.push({id,name:id,first:offset*3,count:size*3});
    groups.set(k,offset); offset+=size;
  }
  const order=new Uint32Array(n);
  for(let i=0;i<n;i++){
    const k=root(i);
    order[i]=groups.get(k);
    groups.set(k,order[i]+1);
  }
  for(const key of ['positions','normals','colors']) {
    const src=g[key];
    if(!src) continue;
    const dst=new src.constructor(src.length);
    for(let i=0;i<n;i++) for(let c=0;c<9;c++) dst[order[i]*9+c]=src[i*9+c];
    g[key]=dst;
  }
}

function sceneGeometry(scene) {
  const meshes = Array.isArray(scene.meshes) ? scene.meshes : [];
  const materials = Array.isArray(scene.materials) ? scene.materials : [];
  const positions = [], normals = [], colors = [];
  const used = new Set();

  const {parts,finish}=ranges(positions);
  function addMesh(index, matrix, label, group) {
    const mesh = meshes[index];
    if (!mesh || !Array.isArray(mesh.vertices) || !Array.isArray(mesh.faces)) return;
    used.add(index);
    const verts = mesh.vertices;
    const norms = Array.isArray(mesh.normals) && mesh.normals.length >= verts.length ? mesh.normals : null;
    const meshColor = materialColor(materials[Number(mesh.materialindex) || 0]) || DEFAULT_COLOR;
    const vertexColor = meshVertexColorReader(mesh);
    const at = i => point(matrix, [verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]]);
    const normalAt = i => norms ? normalPoint(matrix, [norms[i * 3], norms[i * 3 + 1], norms[i * 3 + 2]]) : null;
    const colorAt = i => vertexColor?.(i) || meshColor;
    for (const face of mesh.faces) {
      if (!Array.isArray(face) || face.length < 3) continue;
      const root = Number(face[0]);
      if (!Number.isInteger(root)) continue;
      for (let k = 1; k + 1 < face.length; k++) {
        const ib = Number(face[k]), ic = Number(face[k + 1]);
        if (![root, ib, ic].every(i => Number.isInteger(i) && i >= 0 && i * 3 + 2 < verts.length)) continue;
        pushTri(positions, normals, at(root), at(ib), at(ic), normalAt(root), normalAt(ib), normalAt(ic));
        addTriColors(colors, colorAt(root), colorAt(ib), colorAt(ic));
      }
    }
    finish(label || mesh.name, group);
  }

  function walk(node, parent, path=[]) {
    if (!node || typeof node !== 'object') return;
    const local = Array.isArray(node.transformation) && node.transformation.length === 16
      ? node.transformation.map(Number)
      : IDENTITY;
    const world = mul4(parent, local);
    if (Array.isArray(node.meshes)) for (const idx of node.meshes) addMesh(Number(idx), world, node.name, path.join(' / '));
    if (Array.isArray(node.children)) for (const child of node.children) walk(child, world, node.name ? [...path,node.name] : path);
  }

  if (scene.rootnode) walk(scene.rootnode, IDENTITY);
  // Broken/minimal exporters sometimes omit node references. Still make them viewable.
  for (let i = 0; i < meshes.length; i++) if (!used.has(i)) addMesh(i, IDENTITY);
  if (positions.length < 9) throw new Error('Assimp: геометрия не найдена');
  return {
    parts, positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    hasColors: colors.some((v, i) => Math.abs(v - DEFAULT_COLOR[i % 3]) > 0.01)
  };
}

function parseObj(buf) {
  const text = new TextDecoder().decode(buf), vertices = [], vertexColors = [], positions = [], normals = [], colors = [];
  const {parts,finish}=ranges(positions);
  let object='', group='';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+#.*$/, '').replace(/^([vgof])\s+/, '$1 ');
    if (/^[og] /.test(line)) {
      finish(group || object, group ? object : '');
      if(line[0]==='o') { object=line.slice(2).trim(); group=''; }
      else group=line.slice(2).trim();
      continue;
    }
    if (!line || line[0] === '#') continue;
    if (line.startsWith('v ')) {
      const p = line.split(/\s+/);
      vertices.push([+p[1], +p[2], +p[3]]);
      vertexColors.push(p.length >= 7 ? cleanColor([+p[4], +p[5], +p[6]], null) : null);
      continue;
    }
    if (line.startsWith('f ')) {
      const ids = line.slice(2).trim().split(/\s+/).map(t => {
        let i = parseInt(t.split('/')[0], 10);
        if (i < 0) i = vertices.length + i + 1;
        return i - 1;
      }).filter(i => i >= 0 && i < vertices.length);
      for (let i = 1; i + 1 < ids.length; i++) {
        const a = ids[0], b = ids[i], c = ids[i + 1];
        pushTri(positions, normals, vertices[a], vertices[b], vertices[c]);
        addTriColors(colors, vertexColors[a] || DEFAULT_COLOR, vertexColors[b] || DEFAULT_COLOR, vertexColors[c] || DEFAULT_COLOR);
      }
    }
  }
  finish(group || object, group ? object : '');
  if (positions.length < 9) throw new Error('OBJ: не нашёл треугольную геометрию');
  return {
    parts, positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    hasColors: vertexColors.some(Boolean)
  };
}

function parseStl(buf) {
  const dv = new DataView(buf), positions = [], normals = [];
  let binary = false, count = 0;
  if (buf.byteLength >= 84) { count = dv.getUint32(80, true); binary = 84 + count * 50 <= buf.byteLength && count > 0; }
  if (binary) {
    let o = 84;
    for (let i = 0; i < count && o + 50 <= buf.byteLength; i++, o += 50) {
      const n = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)];
      const a = [dv.getFloat32(o + 12, true), dv.getFloat32(o + 16, true), dv.getFloat32(o + 20, true)];
      const b = [dv.getFloat32(o + 24, true), dv.getFloat32(o + 28, true), dv.getFloat32(o + 32, true)];
      const c = [dv.getFloat32(o + 36, true), dv.getFloat32(o + 40, true), dv.getFloat32(o + 44, true)];
      pushTri(positions, normals, a, b, c, n, n, n);
    }
  } else {
    const text = new TextDecoder().decode(buf), verts = [];
    for (const m of text.matchAll(/vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g)) {
      verts.push([+m[1], +m[2], +m[3]]);
      if (verts.length === 3) { pushTri(positions, normals, verts[0], verts[1], verts[2]); verts.length = 0; }
    }
  }
  if (positions.length < 9) throw new Error('STL: не нашёл треугольную геометрию');
  return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

function accessorValues(gltf, bins, idx) {
  const a = gltf.accessors?.[idx]; if (!a) throw new Error('GLTF: accessor не найден');
  const bv = gltf.bufferViews?.[a.bufferView]; if (!bv) throw new Error('GLTF: bufferView не найден');
  const bin = bins[bv.buffer || 0]; if (!bin) throw new Error('GLTF: бинарный буфер отсутствует');
  const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type] || 1;
  const bpc = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
  if (!bpc) throw new Error('GLTF: неподдерживаемый componentType');
  const start=(bv.byteOffset || 0)+(a.byteOffset || 0), stride=bv.byteStride || comps*bpc, count=a.count;
  if(a.sparse || !Number.isSafeInteger(count) || count<0 || stride<comps*bpc ||
     start<0 || start+(count-1)*stride+comps*bpc>bin.byteLength) throw Error('Unsupported or invalid accessor');
  const out=new Array(count*comps), dv=new DataView(bin);
  const read = off => {
    switch (a.componentType) {
      case 5120: return dv.getInt8(off);
      case 5121: return dv.getUint8(off);
      case 5122: return dv.getInt16(off, true);
      case 5123: return dv.getUint16(off, true);
      case 5125: return dv.getUint32(off, true);
      case 5126: return dv.getFloat32(off, true);
      default: return 0;
    }
  };
  for (let i = 0; i < count; i++) for (let c = 0; c < comps; c++) out[i * comps + c] = read(start + i * stride + c * bpc);
  return { values: out, components: comps, count };
}

function gltfMaterialColor(gltf, index) {
  const material = gltf.materials?.[Number(index)];
  return colorFromValue(material?.pbrMetallicRoughness?.baseColorFactor)
    || colorFromValue(material?.diffuseFactor)
    || colorFromValue(material?.baseColorFactor)
    || DEFAULT_COLOR;
}

function localTransform(node) {
  if(node.matrix) return IDENTITY.map((_,i)=>node.matrix[(i%4)*4+Math.floor(i/4)]);
  const [x,y,z,w]=node.rotation || [0,0,0,1];
  const [a,b,c]=node.scale || [1,1,1], [u,v,t]=node.translation || [0,0,0];
  return [
    (1-2*(y*y+z*z))*a, 2*(x*y-z*w)*b, 2*(x*z+y*w)*c, u,
    2*(x*y+z*w)*a, (1-2*(x*x+z*z))*b, 2*(y*z-x*w)*c, v,
    2*(x*z-y*w)*a, 2*(y*z+x*w)*b, (1-2*(x*x+y*y))*c, t,
    0,0,0,1
  ];
}

function extractGltf(gltf,bins) {
  const positions=[], normals=[], colors=[];
  const {parts,finish}=ranges(positions);
  const nodes=gltf.nodes || [], meshes=gltf.meshes || [], visited=new Set();
  function emit(prim,world,normalMatrix) {
    if ((prim.mode ?? 4)!==4 || prim.attributes?.POSITION===undefined) return;
    const pv = accessorValues(gltf, bins, prim.attributes.POSITION), nv = prim.attributes.NORMAL !== undefined ? accessorValues(gltf, bins, prim.attributes.NORMAL) : null;
    const cv = prim.attributes.COLOR_0 !== undefined ? accessorValues(gltf, bins, prim.attributes.COLOR_0) : null;
    const idx = prim.indices !== undefined ? accessorValues(gltf, bins, prim.indices).values : Array.from({ length: pv.count }, (_, i) => i);
    const material = gltfMaterialColor(gltf, prim.material);
    const pointFor = i => [pv.values[i * 3], pv.values[i * 3 + 1], pv.values[i * 3 + 2]];
    const normalFor = i => nv ? [nv.values[i * 3], nv.values[i * 3 + 1], nv.values[i * 3 + 2]] : null;
    const colorFor = i => cv ? cleanColor([cv.values[i * cv.components], cv.values[i * cv.components + 1], cv.values[i * cv.components + 2]], material) : material;
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const ia = idx[i], ib = idx[i + 1], ic = idx[i + 2];
      if (![ia,ib,ic].every(i => Number.isInteger(i) && i>=0 && i<pv.count)) throw Error('Invalid glTF triangle index');
      const pos = i => point(world,pointFor(i));
      const normal = i => nv ? normalPoint(normalMatrix,normalFor(i)) : null;
      pushTri(positions, normals, pos(ia), pos(ib), pos(ic), normal(ia), normal(ib), normal(ic));
      addTriColors(colors, colorFor(ia), colorFor(ib), colorFor(ic));
    }
  }
  function visit(index,parent,path) {
    if (visited.has(index)) throw Error('Repeated glTF node or cycle');
    visited.add(index);
    const node=nodes[index], world=mul4(parent,localTransform(node));
    const mesh=meshes[node.mesh];
    if(mesh) {
      const [a,b,c,,d,e,f,,g,h,i]=world;
      const cofactor=[e*i-f*h,f*g-d*i,d*h-e*g,0,c*h-b*i,a*i-c*g,b*g-a*h,0,b*f-c*e,c*d-a*f,a*e-b*d,0];
      for(const prim of mesh.primitives) emit(prim,world,cofactor);
      const extras={...mesh.extras,...node.extras}, metadata={};
      for(const field of ['id','name','manufacturer','group','partNumber','description','url']){
        if(typeof extras[field]==='string') metadata[field]=extras[field];
      }
      if(metadata.url && !/^https?:\/\//i.test(metadata.url)) delete metadata.url;
      finish(node.name || mesh.name, path.join(' / '), metadata);
    }
    for(const child of node.children || []) visit(child,world,node.name?[...path,node.name]:path);
  }
  if(!nodes.length) meshes.forEach((_,mesh)=>nodes.push({mesh}));
  const children=new Set(nodes.flatMap(n=>n.children||[]));
  const roots=gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? nodes.map((_,i)=>i).filter(i=>!children.has(i));
  for (const root of roots) visit(root,IDENTITY,[]);
  if(!positions.length) throw Error('glTF has no triangle primitives');
  return {
    parts, positions: new Float32Array(positions), normals:new Float32Array(normals), colors:new Float32Array(colors), hasColors:true
  };
}

function parseGlb(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('GLB: неверный заголовок');
  let off = 12, gltf = null, bin = null;
  while (off + 8 <= buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), start = off + 8, end = start + len;
    if (end > buf.byteLength) break;
    if (type === 0x4e4f534a) gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, start, len)).replace(/\0+$/, ''));
    else if (type === 0x004e4942) bin = buf.slice(start, end);
    off = end;
  }
  if (!gltf || !bin) throw new Error('GLB: нет JSON/BIN chunk');
  return extractGltf(gltf, [bin]);
}

function parseGltf(buf) {
  const gltf = JSON.parse(new TextDecoder().decode(buf)), bins = [];
  for (const b of gltf.buffers || []) {
    if (!b.uri) throw new Error('GLTF: внешний buffer; используй .glb');
    if (!b.uri.startsWith('data:')) throw new Error('GLTF: внешние .bin не поддерживаются fallback-парсером');
    const comma = b.uri.indexOf(','), meta = b.uri.slice(0, comma), data = b.uri.slice(comma + 1);
    if (meta.includes(';base64')) { const raw = atob(data), arr = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i); bins.push(arr.buffer); }
    else bins.push(new TextEncoder().encode(decodeURIComponent(data)).buffer);
  }
  return extractGltf(gltf, bins);
}

function parsePly(buf) {
  const text = new TextDecoder().decode(buf);
  if (!text.startsWith('ply')) throw new Error('PLY: неверный файл');
  const end = text.indexOf('end_header');
  if (end < 0) throw new Error('PLY: нет end_header');
  const header = text.slice(0, end).split(/\r?\n/);
  if (header.some(l => l.includes('format binary'))) throw new Error('PLY: пока fallback только ASCII');
  let vc = 0, fc = 0;
  for (const l of header) { let m = l.match(/^element vertex (\d+)/); if (m) vc = +m[1]; m = l.match(/^element face (\d+)/); if (m) fc = +m[1]; }
  const lines = text.slice(end + 'end_header'.length).trim().split(/\r?\n/), verts = [], positions = [], normals = [];
  for (let i = 0; i < vc && i < lines.length; i++) { const p = lines[i].trim().split(/\s+/).map(Number); verts.push([p[0], p[1], p[2]]); }
  for (let i = 0; i < fc && vc + i < lines.length; i++) {
    const p = lines[vc + i].trim().split(/\s+/).map(Number), n = p[0], ids = p.slice(1, 1 + n);
    for (let k = 1; k + 1 < ids.length; k++) if (verts[ids[0]] && verts[ids[k]] && verts[ids[k + 1]]) pushTri(positions, normals, verts[ids[0]], verts[ids[k]], verts[ids[k + 1]]);
  }
  if (positions.length < 9) throw new Error('PLY: геометрия не найдена');
  return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

function occtMeshToGeometry(result) {
  const meshes = Array.isArray(result?.meshes) ? result.meshes : [];
  if (!result?.success || !meshes.length) {
    const details = result?.error || result?.message || '';
    throw new Error(`OpenCascade не получил треугольную сетку из STEP${details ? `: ${details}` : ''}`);
  }
  const positions = [], normals = [], colors = [];
  const {parts,finish}=ranges(positions);
  for (const mesh of meshes) {
    const verts = mesh?.attributes?.position?.array || [];
    const norms = mesh?.attributes?.normal?.array || [];
    const index = mesh?.index?.array || [];
    const brepFaces = Array.isArray(mesh?.brep_faces) ? mesh.brep_faces : [];
    const meshColor = colorFromValue(mesh?.color) || DEFAULT_COLOR;
    if (verts.length < 9) continue;
    const ids = index.length >= 3 ? index : Array.from({ length: Math.floor(verts.length / 3) }, (_, i) => i);
    const hasNormals = norms.length >= verts.length;
    const at = i => [Number(verts[i * 3]) || 0, Number(verts[i * 3 + 1]) || 0, Number(verts[i * 3 + 2]) || 0];
    const normalAt = i => hasNormals ? [Number(norms[i * 3]) || 0, Number(norms[i * 3 + 1]) || 0, Number(norms[i * 3 + 2]) || 0] : null;
    let faceGroup = 0, triangleIndex = 0;
    for (let i = 0; i + 2 < ids.length; i += 3) {
      const ia = Number(ids[i]), ib = Number(ids[i + 1]), ic = Number(ids[i + 2]);
      if (![ia, ib, ic].every(v => Number.isInteger(v) && v >= 0 && v * 3 + 2 < verts.length)) continue;
      while (faceGroup < brepFaces.length && Number(brepFaces[faceGroup]?.last) < triangleIndex) faceGroup++;
      const face = brepFaces[faceGroup];
      const color = face && triangleIndex >= Number(face.first) && triangleIndex <= Number(face.last)
        ? colorFromValue(face.color) || meshColor
        : meshColor;
      pushTri(positions, normals, at(ia), at(ib), at(ic), normalAt(ia), normalAt(ib), normalAt(ic));
      addTriColors(colors, color);
      triangleIndex++;
    }
    finish(mesh.name);
  }
  if (positions.length < 9) throw new Error('OpenCascade: после tessellation нет валидных треугольников');
  return {
    parts, positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    hasColors: colors.some((v, i) => Math.abs(v - DEFAULT_COLOR[i % 3]) > 0.01),
    engine: 'cadmpeg IPT + OpenCascade worker'
  };
}

async function parseIpt(primary) {
  self.postMessage({ type: 'status', text: 'IPT -> STEP в браузере…' });
  const wasm = await loadIptWasm();
  const step = wasm.ipt_to_step(new Uint8Array(primary.buffer), primary.name || 'part.ipt');
  const occt = await loadOcct();
  const attempts = [
    { linearDeflection: 0.0025, angularDeflection: 0.6 },
    { linearDeflection: 0.006, angularDeflection: 0.85 },
    { linearDeflection: 0.015, angularDeflection: 1.1 }
  ];
  let lastError = null;
  for (let i = 0; i < attempts.length; i++) {
    const params = {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      ...attempts[i]
    };
    self.postMessage({ type: 'status', text: `STEP -> 3D mesh в браузере (${i + 1}/${attempts.length})…` });
    try {
      const result = occt.ReadStepFile(new Uint8Array(step), params);
      return occtMeshToGeometry(result);
    } catch (error) {
      lastError = error;
      if (!String(error?.message || error).includes(String(MAX_TRIANGLES)) && i === 0) break;
    }
  }
  throw lastError || new Error('IPT import failed');
}

function parseNative(buf, name) {
  switch (extOf(name)) {
    case '.obj': return parseObj(buf);
    case '.stl': return parseStl(buf);
    case '.glb': return parseGlb(buf);
    case '.gltf': return parseGltf(buf);
    case '.ply': return parsePly(buf);
    default: throw new Error('native fallback: поддерживаются STL, OBJ, GLB, GLTF и ASCII PLY');
  }
}

self.onmessage = async event => {
  const msg = event.data || {};
  if (msg.type !== 'parse') return;
  try {
    const files = (msg.files || []).filter(file => file && file.name && (file.buffer instanceof ArrayBuffer || (extOf(file.name) === '.stl' && typeof file.url === 'string')));
    if (!files.length) throw new Error('Нет файла модели');
    let geometry = null;
    let engine = 'worker';
    const primary = files[0];
    if (extOf(primary.name) === '.stl') {
      geometry = await WebEngineSTL.parse(primary, {
        maxGeometryBytes: msg.maxGeometryBytes,
        maxFileBytes: msg.maxFileBytes,
        onProgress: text => self.postMessage({ type: 'status', text })
      });
      engine = 'STL streaming worker';
    }
    if (extOf(primary.name) === '.ipt') {
      geometry = await parseIpt(primary);
      engine = geometry.engine || 'cadmpeg IPT worker';
    }
    const ext=extOf(primary.name);
    if (['.step','.stp','.iges','.igs','.brep'].includes(ext)) {
      const occt=await loadOcct();
      const read=ext==='.brep'?'ReadBrepFile':ext.startsWith('.i')?'ReadIgesFile':'ReadStepFile';
      geometry=occtMeshToGeometry(occt[read](new Uint8Array(primary.buffer),null));
      engine='OCCT/WASM';
    }
    if (files.length===1 && ['.obj','.gltf','.glb'].includes(ext)) {
      try {
        geometry=parseNative(primary.buffer, primary.name);
        engine='native assembly worker';
      } catch(error) {
        if(ext==='.obj') throw error;
        // Allow installed Assimp to handle unsupported encodings.
      }
    }
    try {
      if (!geometry) {
        self.postMessage({ type: 'status', text: 'Загружаю Assimp/WASM…' });
        const ajs = await loadAssimp();
        self.postMessage({ type: 'status', text: 'Разбираю 3D на этом устройстве…' });
        const list = new ajs.FileList();
        const added = new Set();
        const add = (name, buffer) => { if (!name || added.has(name)) return; list.AddFile(name, new Uint8Array(buffer)); added.add(name); };
        for (const file of files) add(file.name, file.buffer);

        // glTF commonly refers to a sidecar .bin by a relative path. Server filenames are flattened
        // for storage, so add a path alias when a sibling attachment has the same basename.
        if (primary && /\.gltf$/i.test(primary.name) && primary.buffer.byteLength <= 16 * 1024 * 1024) {
          try {
            const doc = JSON.parse(new TextDecoder().decode(primary.buffer));
            const refs = [...(doc.buffers || []), ...(doc.images || [])].map(x => x && x.uri).filter(x => typeof x === 'string' && !x.startsWith('data:'));
            for (const ref of refs) {
              if (added.has(ref)) continue;
              const base = ref.replace(/\\/g, '/').split('/').pop();
              const match = files.find(f => f.name === ref || f.name.replace(/\\/g, '/').split('/').pop() === base);
              if (match) add(ref, match.buffer);
            }
          } catch (_) {}
        }

        const result = ajs.ConvertFileList(list, 'assjson');
        if (!result.IsSuccess() || result.FileCount() < 1) {
          throw new Error(`Assimp не смог импортировать модель (код ${result.GetErrorCode()})`);
        }
        const resultFile = result.GetFile(0);
        const jsonText = new TextDecoder().decode(resultFile.GetContent());
        self.postMessage({ type: 'status', text: 'Готовлю геометрию…' });
        geometry = sceneGeometry(JSON.parse(jsonText));
        engine = 'AssimpJS/WASM worker';
      }
    } catch (assimpError) {
      self.postMessage({ type: 'status', text: 'Пробую встроенный fallback parser…' });
      try {
        geometry = parseNative(primary.buffer, primary.name);
        engine = 'native worker fallback';
      } catch (nativeError) {
        const a = assimpError && assimpError.message ? assimpError.message : String(assimpError);
        const n = nativeError && nativeError.message ? nativeError.message : String(nativeError);
        throw new Error(`${a}; fallback: ${n}`);
      }
    }
    if (!geometry.parts?.length && ['.stl','.ply'].includes(ext)) {
      islands(geometry,msg.splitLimit ?? 500000);
    }
    const message = {
      parts: geometry.parts, notice: geometry.notice,
      type: 'done',
      positions: geometry.positions.buffer,
      normals: geometry.normals.buffer,
      normalType: geometry.normals instanceof Int8Array ? 'int8' : 'float32',
      colorType: geometry.colors instanceof Uint8Array ? 'uint8' : 'float32',
      normalized: !!geometry.normalized,
      center:geometry.center, dimensions: geometry.dimensions,
      bytesRead: geometry.bytesRead,
      triangles: geometry.positions.length / 9,
      engine,
      hasColors: !!geometry.hasColors
    };
    const transfers = [geometry.positions.buffer, geometry.normals.buffer];
    if (geometry.colors && geometry.colors.length === geometry.positions.length) {
      message.colors = geometry.colors.buffer;
      transfers.push(geometry.colors.buffer);
    }
    self.postMessage(message, transfers);
  } catch (error) {
    self.postMessage({ type: 'error', message: error && error.message ? error.message : String(error) });
  }
};
