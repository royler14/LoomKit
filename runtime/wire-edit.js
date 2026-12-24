// Local edits follow the material nodes of the original path.
const WireEdit=(()=>{
 const length=p=>{let l=0;for(let i=1;i<p.length;i++)l+=dist3(p[i-1],p[i]);return l};
 const dist3=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
 const clamp=(t,a,b)=>Math.max(a,Math.min(b,t));
 function point(a,b,t){return a.map((v,k)=>v+(b[k]-v)*t)}
 function deform(path,op){
  if(!op)return path;
  const n=path.length-1,den=op.offset.length-1;
  return path.map((p,i)=>{
   if(i<=1||i>=n-1)return p;
   const x=i*den/n,j=Math.floor(x),v=point(op.offset[j],op.offset[j+1],x-j);
   return p.map((a,k)=>a+v[k]);
  });
 }
 function fit(base,op,target,fraction){
  if(!op)return base;
  const blend=op.fade&&Number.isFinite(fraction)?(1+Math.cos(Math.PI*Math.min(1,Math.abs(fraction-op.pose)/op.fade)))/2:1;
  const p=deform(base,op),n=p.length-1;
  if(blend<1)for(let i=2;i<n-1;i++)p[i]=point(base[i],p[i],blend);
  if(Math.abs(length(p)-target)<.0001)return p;
  const line=p.map((v,i)=>i===0||i===n?v:point(p[1],p[n-1],(i-1)/(n-2)));
  const at=s=>p.map((v,i)=>point(line[i],v,s));
  let a=0,b=1;
  while(length(at(b))<target&&b<128)b*=2;
  for(let j=0;j<21;j++){
   const t=(a+b)/2;
   if(length(at(t))<target)a=t;else b=t;
  }
  return at((a+b)/2);
 }
 function move(base,path,index,delta,span,nominal){
  const n=path.length-1,d=[0];
  for(let i=1;i<=n;i++)d.push(d[i-1]+dist3(path[i],path[i-1]));
  const edited=path.map((p,i)=>{
   const w=Math.min(span,i<index?d[index]-d[1]:d[n-1]-d[index]);
   const t=Math.abs(d[i]-d[index])/Math.max(w,.00001);
   if(i<=1||i>=n-1||t>=1)return p;
   return p.map((v,k)=>v+delta[k]*(1+Math.cos(Math.PI*t))/2);
  });
  return {offset:edited.map((p,i)=>p.map((v,k)=>v-base[i][k])),delta:length(edited)-nominal};
 }
 function project(M,canvas,p){
  const r=canvas.getBoundingClientRect();
  const c=j=>M[j]*p[0]+M[j+4]*p[1]+M[j+8]*p[2]+M[j+12];
  const w=c(3);
  return [r.left+(1+c(0)/w)*r.width/2,r.top+(1-c(1)/w)*r.height/2,w];
 }
function separation(p,q,a,b){
 const ux=q[0]-p[0],uy=q[1]-p[1],uz=q[2]-p[2],vx=b[0]-a[0],vy=b[1]-a[1],vz=b[2]-a[2]
 const wx=p[0]-a[0],wy=p[1]-a[1],wz=p[2]-a[2]
 const A=Math.max(1e-14,ux*ux+uy*uy+uz*uz),B=ux*vx+uy*vy+uz*vz,C=Math.max(1e-14,vx*vx+vy*vy+vz*vz),D=ux*wx+uy*wy+uz*wz,E=vx*wx+vy*wy+vz*wz
 const den=A*C-B*B
 let s=den>1e-10?Math.min(1,Math.max(0,(B*E-C*D)/den)):0,t=(B*s+E)/C
 if(t<0){t=0;s=Math.min(1,Math.max(0,-D/A))}
 if(t>1){t=1;s=Math.min(1,Math.max(0,(B-D)/A))}
 const x=wx+s*ux-t*vx,y=wy+s*uy-t*vy,z=wz+s*uz-t*vz
 return Math.sqrt(x*x+y*y+z*z)
}
 function clearance(w,o){
  let nearest=Infinity;
  for(let i=1;i<w.path.length;i++){
   for(let j=1;j<o.path.length;j++)nearest=Math.min(nearest,separation(w.path[i-1],w.path[i],o.path[j-1],o.path[j]));
  }
  return nearest-(w.d+o.d)/2;
 }
// A layered shortest path on the existing projected centreline. Each layer
// is a cross section. Edges are straight 3D segments between adjacent layers.
function routeOrder(w,others,ref,index,axis,sign,gap,scene,locks=[],plane=null){
 const p=w.path,n=p.length-1,r=w.d/2;
 const xy=[0,1,2].filter(i=>i!==axis),[X,Y]=xy;
 const len=[0];for(let i=1;i<=n;i++)len.push(len[i-1]+dist3(p[i-1],p[i]));
 const near=(a,line)=>{
  let min=Infinity,at;
  for(let j=1;j<line.length;j++){
   const u=line[j-1],v=line[j],x=v[X]-u[X],y=v[Y]-u[Y];
   const t=clamp(((a[X]-u[X])*x+(a[Y]-u[Y])*y)/(x*x+y*y||1),0,1);
   const d=Math.hypot(u[X]+x*t-a[X],u[Y]+y*t-a[Y]);
   if(d<min){min=d;at=point(u,v,t)}
  }
  return {d:min,at};
 };
 const rad=ref?(ref.d+w.d)/2+gap:0;
 const levels=p.map(()=>[-Infinity,Infinity]);
 let anchor=index,chosen;
 if(ref){
  const candidates=p.map(v=>near(v,ref.path));
  let best=Infinity;
  for(let i=2;i<n-1;i++){
   const distance=Math.abs(len[i]-len[index]);
   if(distance>0)continue;
   const score=candidates[i].d+.19*distance;
   if(score<best){best=score;anchor=i}
  }
  chosen=candidates[anchor];
  if(!sign)sign=p[anchor][axis]>=chosen.at[axis]?-1:1;
  for(let i=2;i<n-1;i++){
   const q=candidates[i],s=Math.abs(len[i]-len[anchor]);
   if(i!==anchor&&(s>Math.max(14,3*rad)||q.d>rad+2)&&(plane===null||Math.abs(i-anchor)>1))continue;
   const limit=plane??(q.at[axis]+sign*(rad+.04));
   levels[i][sign===1?0:1]=limit;
  }
 }
 const saved=locks.filter(l=>!(ref&&l.ref===ref.id&&l.axis===axis&&Math.abs(l.i-anchor)<=5));
 for(const l of saved){
  const other=others.find(t=>t.id===l.ref);
  if(!other||l.axis!==axis||!p[l.i])continue;
  const v=near(p[l.i],other.path).at[axis]+l.sign*((w.d+other.d)/2+l.gap);
  if(l.sign>0)levels[l.i][0]=Math.max(levels[l.i][0],v);
  else levels[l.i][1]=Math.min(levels[l.i][1],v);
 }
 const boxes=scene.boxes||[],bounds=scene.bounds;
 const obstacles=[];
 for(const o of others)if(o.id!==w.id){
  const rr=r+o.d/2+(scene.batch?.18:0);
  for(let j=1;j<o.path.length;j++){
   const a=o.path[j-1],b=o.path[j];
   obstacles.push({a,b,rr,id:o.id,x0:Math.min(a[X],b[X])-rr-gap,x1:Math.max(a[X],b[X])+rr+gap,
     y0:Math.min(a[Y],b[Y])-rr-gap,y1:Math.max(a[Y],b[Y])+rr+gap});
  }
 }
 function blocked(a,b,box){
  let lo=0,hi=1;
  for(let k=0;k<3;k++){
   const low=box[0][k]-r,high=box[1][k]+r,d=b[k]-a[k];
   if(Math.abs(d)<1e-10){if(a[k]<low||a[k]>high)return false;continue}
   const x=(low-a[k])/d,y=(high-a[k])/d;
   lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));
   if(lo>hi)return false;
  }
  return true;
 }
 const checks=[];
 for(let i=2;i<n;i++){
  const a=p[i-1],b=p[i],xx=Math.min(a[X],b[X]),xx1=Math.max(a[X],b[X]),yy=Math.min(a[Y],b[Y]),yy1=Math.max(a[Y],b[Y]);
  const nearby=obstacles.filter(o=>o.x0<=xx1&&o.x1>=xx&&o.y0<=yy1&&o.y1>=yy);
  const local=ref&&Math.abs(len[i]-len[anchor])<Math.max(14,rad*3);

  const tests=nearby.map(o=>[o,local&&o.id===ref.id?rad:Math.min(o.rr,separation(a,b,o.a,o.b))]);
  const walls=boxes.filter(box=>!blocked(a,b,box)&&box[0][X]-r<=xx1&&box[1][X]+r>=xx&&box[0][Y]-r<=yy1&&box[1][Y]+r>=yy);
  checks[i]=(u,v)=>{
   if(dist3(u,v)<.05*dist3(a,b))return false;
   if(Math.hypot(a[X]-b[X],a[Y]-b[Y])<.001&&(v[axis]-u[axis])*(b[axis]-a[axis])<=0)return false;
   for(const box of walls)if(blocked(u,v,box))return false;
   const low=Math.min(u[axis],v[axis]),high=Math.max(u[axis],v[axis]);
   for(const [o,min] of tests){
    if(Math.min(o.a[axis],o.b[axis])-min>high||Math.max(o.a[axis],o.b[axis])+min<low)continue;
    if(separation(u,v,o.a,o.b)+.00001<min)return false;
   }
   return true;
  };
 }
 const target=plane??(chosen?chosen.at[axis]+sign*(rad+.06):p[index][axis]);
 const limit=Math.max(12,Math.abs(target-p[anchor][axis])+6);
 const stride=Math.max(.6,limit/15);
 let shortest=null,bestLen=Infinity;
 for(const reach of scene.reach?[scene.reach]:[Infinity,58,32,17]){
  let states=[{v:p[1],cost:0}];
  for(let i=2;i<n;i++){
   const a=p[i],fixed=scene.batch||i===n-1||Math.abs(len[i]-len[anchor])>reach;
   const [low,high]=levels[i];
   const values=new Set([a[axis]]);
   if(!fixed){
    const c=a[axis];
    values.add(target);values.add(low);values.add(high);
    for(let k=-15;k<=15;k++)values.add(c+k*stride);
    const line=point(p[1],p[n-1],(len[i]-len[1])/(len[n-1]-len[1]));
    values.add(line[axis]);
   }
   const next=[];
   for(const z of values){
    if(!Number.isFinite(z)||z<low||z>high||bounds&&(z<Math.min(a[axis],bounds[0][axis]+r)||z>Math.max(a[axis],bounds[1][axis]-r)))continue;
    const v=a.slice();v[axis]=z;
    let cost=Infinity,prev;
    for(const node of states){
     const score=node.cost+dist3(node.v,v);
     if(score>=cost||!checks[i](node.v,v))continue;
     cost=score;prev=node;
    }
    if(prev)next.push({cost,prev,v});
   }
   states=next;
   if(!states.length)break;
  }
  if(!states.length)continue;
  let node=states[0];const result=p.slice();
  for(let i=n-1;i>=1;i--){result[i]=node.v;node=node.prev}
  const min=w.minimum||0;
  let current=length(result);
  if(current<min-1e-5)continue;
  // Continuous string shortening removes quantisation steps from the grid.
  for(let pass=0;pass<14;pass++){
   for(let j=2;j<n-1;j++){
    const i=pass%2?j:n-j;
    if(Math.abs(len[i]-len[anchor])>reach)continue;
    const a=result[i-1],b=result[i+1],c=result[i];
    const x=Math.hypot(a[X]-c[X],a[Y]-c[Y]),y=Math.hypot(b[X]-c[X],b[Y]-c[Y]);
    const goal=clamp(a[axis]+(b[axis]-a[axis])*(x+y?x/(x+y):.5),...levels[i]);
    if(Math.abs(c[axis]-goal)<.00001)continue;
    const v=c.slice();
    for(let t=1;t>=.03125;t/=2){
     v[axis]=c[axis]+(goal-c[axis])*t;
     const change=dist3(a,v)+dist3(v,b)-dist3(a,c)-dist3(c,b);
     if(current+change<min||!checks[i](a,v)||!checks[i+1](v,b))continue;
     result[i]=v;current+=change;break;
    }
   }
  }
  if(current<bestLen){shortest=result;bestLen=current}
  if(reach===Infinity)break;
 }
 if(!shortest)return null;
 if(ref)saved.push({i:anchor,axis,ref:ref.id,sign,gap});
 return {offset:shortest.map((v,i)=>v.map((x,k)=>x-w.base[i][k])),delta:bestLen-w.nominal,locks:saved,anchor,sign};
}

 function install(api){
  const root=document.getElementById('wireEdit'),get=id=>root.querySelector('[data-id="'+id+'"]');
  const canvas=api.canvas,undo=[],redo=[];
  const marker=document.createElement('div');
  marker.style.cssText='position:fixed;pointer-events:none;z-index:90;width:14px;height:14px;border:2px solid #fff;box-shadow:0 0 0 2px #092b39,0 0 12px #00eac5;border-radius:50%;background:#13c3a377;transform:translate(-50%,-50%)';
  document.body.append(marker);marker.hidden=true;
  let id='',idx=0,active=false,drag=null,tick=0;
  const item=()=>api.lines().find(w=>w.id===id);
  function select(w,i){
   get('result').textContent='';get('sweep').textContent='';
   if(!w)return;
   id=w.id;idx=clamp(i??Math.floor(w.path.length/2),2,w.path.length-3);
   get('line').value=id;get('at').max=w.path.length-3;get('at').value=idx;
   if(get('ref').value===id)get('ref').value='';
   api.select(id);paint();
  }
  function options(){
   const list=api.lines();
   for(const name of ['line','ref']){
    const el=get(name),v=el.value;
    el.replaceChildren(new Option(name==='line'?'Щёлкните по жиле':'Ближайшая',''));
    for(const w of list)el.add(new Option(w.id,w.id));
    el.value=list.some(w=>w.id===v)?v:'';
   }
  }
  function closest(w){
   const [X,Y]=[0,1,2].filter(a=>a!==+get('axis').value);
   const p=w.path[idx];let best=null;
   for(const other of api.lines()){
    if(other.id===id||get('ref').value&&get('ref').value!==other.id)continue;
    for(let i=1;i<other.path.length;i++){
     const a=other.path[i-1],b=other.path[i],dx=b[X]-a[X],dy=b[Y]-a[Y];
     const t=clamp(((p[X]-a[X])*dx+(p[Y]-a[Y])*dy)/(dx*dx+dy*dy||1),0,1);
     const q=point(a,b,t),xy=Math.hypot(q[X]-p[X],q[Y]-p[Y]);
     if(!best||xy<best.xy)best={xy,q,other,j:i,t};
    }
   }
   return best;
  }
  function paint(){
   if(!active)return;
   const w=item();
   get('undo').disabled=!undo.length;get('redo').disabled=!redo.length;
   get('reset').disabled=!w||!api.read(id);
   get('actions').hidden=!w;
   if(!w)return;
   if(idx>w.path.length-3){idx=w.path.length-3;get('at').value=idx}
   get('at').max=w.path.length-3;
   if(!w.path[idx])return;
   const k=+get('axis').value,letter='XYZ'[k],other=closest(w),p=w.path[idx],dl=w.length-w.nominal;
   get('status').textContent=id+' · '+w.length.toFixed(1)+' мм ('+(dl>=0?'+':'')+dl.toFixed(1)+') · R '+(w.radius==null?'∞':w.radius.toFixed(1))+' мм';
   get('where').textContent=letter+' '+p[k].toFixed(1)+' мм'+(other?' · '+other.other.id+' · Δ'+letter+' '+(p[k]-other.q[k]).toFixed(1)+' мм · в проекции '+other.xy.toFixed(1)+' мм':'');
   const gap=other?clearance(w,other.other):null;
   get('clearance').textContent=gap===null?'':(gap<0?'Перекрытие':'Мин. зазор')+' с '+other.other.id+' · '+Math.abs(gap).toFixed(2)+' мм';
   get('clearance').style.color=gap<0?'#ed7627':'';
   get('warn').textContent=w.warning||'';
  }
  function follow(){
   if(!active)return;
   const w=item(),p=w&&w.visible&&w.path[idx]&&api.project(w.path[idx]),r=canvas.getBoundingClientRect();
   marker.hidden=!p||p[0]<r.left||p[0]>r.right||p[1]<r.top||p[1]>r.bottom;
   if(!marker.hidden){marker.style.left=p[0]+'px';marker.style.top=p[1]+'px'}
   tick=requestAnimationFrame(follow);
  }
  function toggle(value){
   active=value;
   get('panel').hidden=!value;
   get('toggle').textContent=value?'Завершить правку':'Править провода';
   canvas.style.cursor=value?'crosshair':'';
   cancelAnimationFrame(tick);marker.hidden=true;
   if(!value){api.redraw?.();return;}
   api.begin();options();const w=api.lines().find(w=>w.id===api.current())||item();
   if(w)select(w,w.id===id?idx:undefined);else get('status').textContent='Выберите провод на модели или в списке.';
   paint();follow();
  }
  function history(before,after){
   back.hidden=true;undo.push({id,idx,before,after});if(undo.length>80)undo.shift();redo.length=0;paint();
  }
  function change(from,to,key){
   if(!from.length)return;
   back.hidden=true;const x=from.pop();to.push(x);if(x.pair){api.writeMany(x[key])}else api.write(x.id,x[key]);select(api.lines().find(w=>w.id===x.id),x.idx);
  }
  // Evaluate changed wires only. A coarse movement sweep is a diagnostic.
  function wireBox(a){return [0,1,2].map(k=>{let lo=Infinity,hi=-Infinity;for(const p of a.path){lo=Math.min(lo,p[k]);hi=Math.max(hi,p[k])}return [lo-a.d/2,hi+a.d/2]})}
  function audit(ops,cache,stopAt=Infinity,allowed=null,collect=false){
   if(!api.sweep)return [];
   if(!cache.poses)cache.poses=api.sweep();
   const bad=[];
   for(const {h,items,fraction} of cache.poses){
    const paths=items.map(t=>{
     const edit=ops[t.id];
     if(!edit||edit.original)return t;
     return {...t,box:null,blocks:null,path:fit(t.base,edit,Math.max(t.minimum,t.nominal+edit.delta),fraction)};
    });
    let issue='';
    for(const a of paths){
     if(!ops[a.id])continue;
     for(const b of paths){
      if(a.id===b.id||allowed?.has(h+'|'+b.id))continue;
      if(!a.box)a.box=wireBox(a);
      if(!b.box)b.box=wireBox(b);
      if(a.box.some(([lo,hi],i)=>lo>b.box[i][1]||hi<b.box[i][0]))continue;
      const r=(a.d+b.d)/2+(allowed&&!collect?.0001:0);
      if(!b.blocks){b.blocks=[];for(let j=1;j<b.path.length;j+=12)b.blocks.push(wireBox({path:b.path.slice(j-1,j+12),d:0}))}
      for(let i=1;i<a.path.length&&!issue;i++){
       const u=a.path[i-1],v=a.path[i];
       const xmin=Math.min(u[0],v[0])-r,xmax=Math.max(u[0],v[0])+r;
       const ymin=Math.min(u[1],v[1])-r,ymax=Math.max(u[1],v[1])+r;
       const zmin=Math.min(u[2],v[2])-r,zmax=Math.max(u[2],v[2])+r;
       for(let j=1;j<b.path.length;j++){
        if((j-1)%12===0){
         const box=b.blocks[(j-1)/12];
         if(box[0][0]>xmax||box[0][1]<xmin||box[1][0]>ymax||box[1][1]<ymin||box[2][0]>zmax||box[2][1]<zmin){j+=11;continue}
        }
        const s=b.path[j-1],t=b.path[j];
        if(s[0]<xmin&&t[0]<xmin||s[0]>xmax&&t[0]>xmax||s[1]<ymin&&t[1]<ymin||s[1]>ymax&&t[1]>ymax||s[2]<zmin&&t[2]<zmin||s[2]>zmax&&t[2]>zmax)continue;
        if(separation(u,v,s,t)<r){issue=a.id+' / '+b.id;break}
       }
      }
      if(issue&&collect){allowed.add(h+'|'+b.id);issue=''}
      if(issue)break;
     }
     if(issue)break;
    }
    if(issue)bad.push({h,issue});if(bad.length>stopAt)break;
   }
   return bad;
  }

  function order(sign){
   get('sweep').textContent='';
   const w=item();if(!w)return;
   const near=closest(w),ref=sign===null?null:near?.other,axis=+get('axis').value;
   if(!ref&&sign!==null){get('result').textContent='Укажите вторую жилу.';return}
   const previous=api.read(id),gap=clamp(+get('gap').value||0,0,50);
   const all=api.lines(),scene=api.scene();
   const baseLength=w.length+(ref?ref.length:0);
   let best=Infinity,ops,failed=Infinity;const cache={};
   function propose(a,b){
    const l=(a?w.nominal+a.delta:w.length)+(b?ref.nominal+b.delta:(ref?ref.length:0));
    if(l>=best-1e-5&&!failed)return;
    const path=a?deform(w.base,a):w.path,other=b?deform(ref.base,b):ref?.path;
    if(ref){
     const y=other[near.j-1][axis]*(1-near.t)+other[near.j][axis]*near.t;
     if((path[idx][axis]-y)*sign<(w.d+ref.d)/2+gap-.001)return;
     if(clearance({...w,path},{...ref,path:other})<gap-.00001)return;
     const radius=gap+(w.d+ref.d)/2;
     for(let i=Math.max(1,idx-5);i<=Math.min(idx+5,path.length-1);i++)
      for(let j=Math.max(1,near.j-5);j<=Math.min(near.j+5,other.length-1);j++)
       if(separation(path[i-1],path[i],other[j-1],other[j])<radius-.0001)return;
    }
    const before={},after={};
    for(const [t,op] of [[w,a],[ref,b]])if(op){before[t.id]=api.read(t.id);after[t.id]=op}
    let bad=audit(after,cache,failed);
    if(bad.length&&api.fraction&&cache.poses.length>1){
     let chosen=after;
     for(const fade of [.6,.35,.2,.1]){
      const variant={};
      for(const [key,op] of Object.entries(after))variant[key]=all.find(t=>t.id===key).dynamic?{...op,fade,pose:api.fraction()}:op;
      const check=audit(variant,cache,Math.min(failed,bad.length-1));
      if(check.length<bad.length){bad=check;chosen=variant}
      if(!check.length)break;
     }
     Object.assign(after,chosen);
    }
    if(bad.length>failed||bad.length===failed&&l>=best-1e-5)return;
    failed=bad.length;ops={before,after,bad};best=l;
   }
   if(ref&&!sign)sign=w.path[idx][axis]>=near.q[axis]?-1:1;
   const direct=routeOrder(w,all,ref,idx,axis,sign,gap,scene,previous?.locks||[]);
   if(direct)propose(direct,null);
   if(ref&&get('both').checked){
    const j=clamp(near.j-(near.t<.5?1:0),2,ref.path.length-3);
    const old=api.read(ref.id);
    const inverse=routeOrder(ref,all,w,j,axis,-sign,gap,scene,old?.locks||[],w.path[idx][axis]-sign*((w.d+ref.d)/2+gap+.04));
    if(inverse)propose(null,inverse);
    const middle=(w.path[idx][axis]+near.q[axis])/2;
    const boundary=(w.d+ref.d)/4+gap/2+.1;
    const rest=all.filter(v=>v.id!==id&&v.id!==ref.id);
    for(const adjust of [0,-boundary,boundary,w.path[idx][axis]-middle-sign*boundary,near.q[axis]-middle+sign*boundary]){
     const a=routeOrder(w,rest,ref,idx,axis,sign,gap,scene,previous?.locks||[],middle+adjust+sign*boundary);
     if(!a)continue;
     const b=routeOrder(ref,rest,w,j,axis,-sign,gap,scene,old?.locks||[],middle+adjust-sign*boundary);
     if(b)propose(a,b);
    }
   }
   if(failed&&ref){
    for(const reach of [48,30,18]){
     const shorter=routeOrder(w,all,ref,idx,axis,sign,gap,{...scene,reach},previous?.locks||[]);
     if(shorter)propose(shorter,null);
    }
   }
   if(!ops){get('result').textContent='Проход не найден. Попробуйте другую точку или ось. Трасса сохранена.';return}
   if(!ref&&best>=baseLength-.001){get('result').textContent='Более короткий вариант не найден.';return}
   if(ref)get('ref').value=ref.id;
   for(const [k,op] of Object.entries(ops.after))api.write(k,op);
   back.hidden=true;undo.push({id,idx,...ops,pair:true});redo.length=0;paint();
   const diff=best-baseLength;
   get('result').textContent=(ref?id+' '+(sign===1?'>':'<')+' '+ref.id+' по '+'XYZ'[axis]+' · сумма ':'')+baseLength.toFixed(2)+' → '+best.toFixed(2)+' мм ('+(diff>0?'+':'')+diff.toFixed(2)+')';
   const report=get('sweep');
   report.textContent=failed?'Наложения в '+failed+' из '+cache.poses.length+' положений. Первое при '+cache.poses.find(t=>t.h===ops.bad[0].h).h+' мм · '+ops.bad[0].issue:('Проверено положений · '+cache.poses.length+'. Наложений с изменёнными жилами не найдено.');
   report.style.color=failed?'#ed7627':'';
  }



  function apply(delta){
   get('result').textContent='';get('sweep').textContent='';
   const w=item();if(!w)return;
   const before=api.read(id),op=move(w.base,w.path,idx,delta,+get('span').value,w.nominal);
   api.write(id,op);history(before,op);
  }
  function hit(e){
   let best;const pos=[e.clientX,e.clientY],target=api.hitWire?.(e);if(api.hitWire&&!target)return;
   for(const w of api.lines()){
    if((target&&target!==w.id)||!w.visible||w.path.length<5)continue;
    let a=api.project(w.path[1]);if(!a)continue;
    for(let i=2;i<w.path.length-1;i++){
     const b=api.project(w.path[i]),dx=b[0]-a[0],dy=b[1]-a[1];
     const t=clamp(((pos[0]-a[0])*dx+(pos[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
     const d=Math.hypot(pos[0]-a[0]-dx*t,pos[1]-a[1]-dy*t);
     const score=d-(w.id===id?3:0);
     if(d<12&&(!best||score<best.score))best={w,i:clamp(i-(t<.5?1:0),2,w.path.length-3),score};
     a=b;
    }
   }
   return best;
  }
  function start(e){
   if(!active||e.button!==0||drag)return;
   const h=hit(e);if(!h)return;
   e.stopImmediatePropagation();e.preventDefault();canvas.setPointerCapture(e.pointerId);
   if(e.shiftKey&&id&&h.w.id!==id){
    get('ref').value=h.w.id;api.redraw?.();paint();return;
   }
   select(h.w,h.i);
   if(!get('hand').open)return;
   const w=item(),p=w.path[idx],q=api.project(p);
   const J=[0,1,2].map(k=>{const v=p.slice();v[k]+=.01;const r=api.project(v);return [(r[0]-q[0])*100,(r[1]-q[1])*100]});
   drag={x:e.clientX,y:e.clientY,J,w,before:api.read(id),ptr:e.pointerId};
  }
  function slide(e){
   if(!drag||drag.ptr!==e.pointerId)return;
   e.stopImmediatePropagation();
   const {x,y,J,w}=drag,dx=e.clientX-x,dy=e.clientY-y;
   const a=J.reduce((s,j)=>s+j[0]**2,0),b=J.reduce((s,j)=>s+j[0]*j[1],0),c=J.reduce((s,j)=>s+j[1]**2,0);
   const det=a*c-b*b;
   if(det<=1e-12||(!drag.after&&Math.hypot(dx,dy)<2))return;
   const delta=J.map(([u,v])=>(u*(c*dx-b*dy)+v*(a*dy-b*dx))/det);
   drag.after=move(w.base,w.path,idx,delta,+get('span').value,w.nominal);
   api.write(id,drag.after);paint();
  }
  function up(e){
   if(!drag||drag.ptr!==e.pointerId)return;
   e.stopImmediatePropagation();if(drag.after)history(drag.before,drag.after);drag=null;
  }
  canvas.addEventListener('pointerdown',start,true);
  canvas.addEventListener('pointermove',slide,true);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,up,true);
    const batch=document.createElement('div');
  batch.innerHTML='<button data-id="batch">Сократить все · XYZ</button> <button data-id="back" hidden>Откатить</button><small data-id="info" style="display:block;line-height:1.4;margin:4px 0">Все жилы · проверка между проводами по ходу крышки</small>';
  get('toggle').after(batch);
  const btn=get('batch'),back=get('back'),info=get('info');
  let last;
  back.onclick=()=>{if(last&&undo.at(-1)===last){change(undo,redo,'before');info.textContent='Возвращены исходные длины.'}back.hidden=true};
  btn.onclick=async()=>{
   const all=api.lines().map(w=>({...w})),scene={...api.scene(),batch:true,reach:Infinity},before={},after={};
   if(!all.length){info.textContent='Нет построенных трасс';return}
   const dialog=document.createElement('dialog');
   dialog.innerHTML='<div style="padding:18px"><b>Сокращение по X, Y, Z</b><p></p><progress style="width:100%"></progress><br><button>Прервать</button></div>';
   document.body.append(dialog);dialog.showModal();
   dialog.querySelector('button').onclick=()=>dialog.close();
   const tick=()=>new Promise(r=>setTimeout(r,1));
   try{
    await tick();
    const cache={poses:api.sweep?.()||[]};
    let gain=0;
    for(let i=0;i<all.length;i++){
     if(!dialog.open){info.textContent='Расчёт прерван, изменения не применены.';return}
     const w=all[i],old=api.read(w.id),start=w.length;
     dialog.querySelector('p').textContent=(i+1)+' / '+all.length+' · '+w.id+' · −'+gain.toFixed(1)+' мм';
     dialog.querySelector('progress').value=i/all.length;
     await tick();
     let best,trial={...w};
     for(let round=0;round<4;round++){
      const prev=trial.length;
      for(let axis=0;axis<3;axis++){
       const op=routeOrder(trial,all,null,Math.floor(w.path.length/2),axis,null,0,scene,old?.locks||[]);
       if(!op||w.nominal+op.delta>=trial.length-.001)continue;
       best=op;trial.path=deform(w.base,op);trial.length=w.nominal+op.delta;
      }
      if(prev-trial.length<.05)break;
     }
     if(!best||start-trial.length<.01)continue;
     if(w.dynamic&&api.fraction){best.pose=api.fraction();best.fade=.3}
     const allowed=new Set();
     audit({[w.id]:{original:true}},cache,Infinity,allowed,true);
     if(audit({[w.id]:best},cache,0,allowed).length)continue;
     for(const frame of cache.poses){
      const t=frame.items.find(a=>a.id===w.id);
      t.path=fit(t.base,best,trial.length,frame.fraction);t.box=t.blocks=null;
     }
     gain+=start-trial.length;before[w.id]=old;after[w.id]=best;Object.assign(w,trial);
    }
    if(!dialog.open)return;
    const ids=Object.keys(after);
    if(ids.length){
     api.writeMany(after);
     last={pair:true,id:id||ids[0],idx:idx||2,before,after};undo.push(last);redo.length=0;paint();back.hidden=false;
    }
    info.textContent='Сокращено '+ids.length+' из '+all.length+' · −'+gain.toFixed(1)+' мм. Проверено позиций: '+cache.poses.length+'. Радиусы и корпус проверьте отдельно.';
   }catch(e){info.textContent='Ошибка расчёта · '+e.message;console.error(e)}finally{dialog.remove()}
  };


  get('toggle').onclick=()=>toggle(!active);
  get('line').onchange=e=>select(api.lines().find(w=>w.id===e.target.value));
  get('ref').onchange=()=>{get('result').textContent='';get('sweep').textContent='';if(get('ref').value===id)get('ref').value='';api.redraw?.();paint()};
  get('at').oninput=e=>{idx=+e.target.value;get('result').textContent='';get('sweep').textContent='';paint()};
  get('undo').onclick=()=>change(undo,redo,'before');
  get('redo').onclick=()=>change(redo,undo,'after');
  get('reset').onclick=()=>{get('result').textContent='';get('sweep').textContent='';const before=api.read(id);api.write(id,null);history(before,null)};
  get('span').oninput=()=>get('width').textContent=get('span').value+' мм';
  for(const b of root.querySelectorAll('[data-step]'))b.onclick=()=>{
   const step=clamp(+get('step').value||1,.1,100),axis=b.dataset.step;
   apply(['X','Y','Z'].map(k=>axis[0]===k?(axis[1]==='+'?step:-step):0));
  };
  get('axis').onchange=()=>{
   const k=+get('axis').value;
   for(const b of root.querySelectorAll('[data-over]'))b.textContent=k===2?(+b.dataset.over===1?'Выше':'Ниже'):'XYZ'[k]+(+b.dataset.over===1?' +':' −');
   get('result').textContent='';get('sweep').textContent='';paint()
  };
  function runOrder(s){get('result').textContent='Подбираю маршрут и проверяю ход…';requestAnimationFrame(()=>requestAnimationFrame(()=>order(s)))}
  get('swap').onclick=()=>runOrder(0);get('tight').onclick=()=>runOrder(null);
  for(const b of root.querySelectorAll('[data-over]'))b.onclick=()=>runOrder(+b.dataset.over);
  document.addEventListener('keydown',e=>{
   if(!active||e.target.matches('input,select,textarea'))return;
   if(e.key==='Escape')toggle(false);
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();get(e.shiftKey?'redo':'undo').click()}
  });
  function clearChoice(){
   id='';idx=0;marker.hidden=true
   if(!active)return
   get('line').value='';get('ref').value=''
   get('result').textContent='';get('sweep').textContent=''
   get('status').textContent='Выберите провод на модели или в списке.'
   paint()
  }
  return {paint,clearChoice,editing:()=>active,choose:key=>select(api.lines().find(w=>w.id===key)),end(){if(active)toggle(false)},reference:()=>active?get('ref').value:'',chosen:()=>active?id:'',reset(){toggle(false);undo.length=redo.length=0;id='';idx=0;drag=null}};
 }
 return {separation,length,fit,move,install,project,clearance,routeOrder};
})();
if(typeof module!=='undefined')module.exports=WireEdit;
