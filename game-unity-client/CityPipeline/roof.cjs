// 只烘焙朝上的瓦片、屋脊和墙垛，原型共享厘米高度场，运行时不保留三角网格。
module.exports = function bakeRoof(key, bytes) {
  const cells=new Map(), density=6;
  let p=4, left=Infinity, right=-Infinity, south=Infinity, north=-Infinity;
  for(let part=bytes.readInt32LE(0);part--;){
    const name=bytes.toString('ascii',p,bytes.indexOf(0,p));
    p+=name.length+1;
    const nv=bytes.readInt32LE(p), ni=bytes.readInt32LE(p+4), start=p+8;
    p=start+12*nv;
    if(!/roof|stoneTrim|wallMasonry|plinth|canvas/i.test(name)){ p+=4*ni; continue; }
    const point=i=>{
      const j=start+12*bytes.readInt32LE(p+4*i);
      return [density*bytes.readFloatLE(j),density*bytes.readFloatLE(j+8),bytes.readFloatLE(j+4)];
    };
    for(let i=0;i<ni;i+=3){
      const [a,b,h]=point(i),[c,d,j]=point(i+1),[e,f,k]=point(i+2);
      const det=(c-a)*(f-b)-(d-b)*(e-a);
      if(Math.abs(det)<.0001 || Math.max(h,j,k)<2.5) continue;
      for(let z=Math.ceil(Math.min(b,d,f));z<=Math.max(b,d,f);z++)
      for(let x=Math.ceil(Math.min(a,c,e));x<=Math.max(a,c,e);x++){
        const u=((x-a)*(f-b)-(z-b)*(e-a))/det,v=((z-b)*(c-a)-(x-a)*(d-b))/det;
        if(u<-.0001||v<-.0001||u+v>1.0001) continue;
        const y=Math.round(100*(h+(j-h)*u+(k-h)*v));
        if(y<250) continue;
        const id=z*1000+x;
        cells.set(id,Math.max(y,cells.get(id)||0));
        left=Math.min(left,x);right=Math.max(right,x);south=Math.min(south,z);north=Math.max(north,z);
      }
    }
    p+=4*ni;
  }
  if(!cells.size) return null;
  const heights=[];
  for(let z=south;z<=north;z++) for(let x=left;x<=right;x++) heights.push(cells.get(z*1000+x)||0);
  return {key,density,left,south,width:right-left+1,heights};
};
