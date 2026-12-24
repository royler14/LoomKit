function cable(path,r,color,vertices){
  const rgb=color.slice(1).match(/../g).map(h=>parseInt(h,16)/255);
  let u=null,last=null;
  for(let i=0;i<path.length;i++){
    const p=path[i],t=unit(sub(path[Math.min(path.length-1,i+1)],path[Math.max(0,i-1)]));
    if(!u||Math.abs(dot(t,u))>.995)u=Math.abs(t[0])<.9?[1,0,0]:[0,1,0];
    const v=unit(cross(t,u));u=unit(cross(v,t));
    const ring=[];
    for(let k=0;k<12;k++){
      const a=k*Math.PI/6,n=add(mul(u,Math.cos(a)),mul(v,Math.sin(a)));
      ring.push([...sceneCoords(add(p,mul(n,r))),...n,...rgb]);
    }
    if(last)for(let k=0;k<12;k++){
      const j=(k+1)%12;
      vertices.push(...last[k],...last[j],...ring[k],...ring[k],...last[j],...ring[j]);
    }
    last=ring;
  }
}
