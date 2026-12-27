import * as T from 'three';
import {accents,practicePost as post,type CloudId,type Effect} from '../../data/liuyun';
import {buildTrailRibbon, type MotionTrailPoint} from './motionTrail';

export type Stroke={tip:T.Vector3;grip:T.Vector3};
const point=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);
// 按当前相位重建短拖尾和受击，不按渲染帧累加。反向拖动、切结果与取消不会留下上次的火花。
export function createSwordStudyFX(scene:T.Scene){
  const group=new T.Group(),dummy=new T.Group(),flash=new T.Group();
  group.add(dummy,flash);scene.add(group);
  const wood=new T.MeshStandardMaterial({color:0x754634,roughness:.88});
  const brass=new T.MeshStandardMaterial({color:0xb68b52,metalness:.5,roughness:.48});
  const cord=new T.MeshStandardMaterial({color:0xbd9b69,roughness:1});
  const iron=new T.MeshStandardMaterial({color:0x46565b,metalness:.7,roughness:.34});
  function cylinder(radius:number,h:number,y:number,material:T.Material){
    const piece=new T.Mesh(new T.CylinderGeometry(radius,radius,h,20),material);
    piece.position.y=y;piece.castShadow=true;dummy.add(piece);return piece;
  }
  cylinder(.24,.096,.048,iron);cylinder(.18,.12,.15,brass);cylinder(.10,.91,.58,wood);
  cylinder(post.radius-.009,.85,1.23,wood);
  for(let i=0;i<19;i++)cylinder(post.radius,.026,.96+i*.03,cord);
  for(const y of [.81,.9,1.56,1.65])cylinder(.154,.031,y,brass);
  const guard=cylinder(.161,.59,1.23,iron);
  const sparks=new T.MeshBasicMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending});
  const ring=new T.Mesh(new T.RingGeometry(.92,1,36),sparks);flash.add(ring);
  const shape=new T.ConeGeometry(.009,.16,4);
  const shards=Array.from({length:15},(_,i)=>{
    const d=point(Math.sin(2.4*i),Math.cos(2.4*i),-.28-.47*Math.sin(i*1.7)).normalize();
    const mesh=new T.Mesh(shape,sparks);mesh.quaternion.setFromUnitVectors(point(0,1,0),d);flash.add(mesh);return {d,mesh};
  });
  const count=22,geometry=new T.BufferGeometry(),index:number[]=[];
  const position=new T.Float32BufferAttribute(new Float32Array(count*4*3),3);
  const color=new T.Float32BufferAttribute(new Float32Array(count*4*4),4);
  for(let i=0;i<count-1;i++){
    const a=i*4;index.push(a,a+1,a+2,a+1,a+3,a+2);
  }
  geometry.setAttribute('position',position);geometry.setAttribute('color',color);geometry.setIndex(index);
  const ribbon=new T.Mesh(geometry,new T.MeshBasicMaterial({transparent:true,vertexColors:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending}));
  ribbon.frustumCulled=false;group.add(ribbon);
  const edge=new T.Vector3(),base=new T.Vector3();
  function prepare(id:CloudId,stroke:Stroke[],duration:number){
    const events=accents(id);
    function at(t:number){
      const u=T.MathUtils.clamp(t/duration,0,1)*(stroke.length-1),i=Math.min(Math.floor(u),stroke.length-2);
      edge.lerpVectors(stroke[i].tip,stroke[i+1].tip,u-i);
      base.lerpVectors(stroke[i].grip,stroke[i+1].grip,u-i);
    }
    return (time:number,mode:Effect)=>{
      group.visible=mode!=='素招';if(!group.visible)return;
      const block=mode==='格挡';dummy.visible=block||mode==='命中';guard.visible=block;
      flash.visible=ribbon.visible=false;cord.emissive.setHex(0);
      dummy.position.set(post.x,0,post.z);dummy.rotation.x=0;
      const cue=events.find(e=>time>=e.light&&time<=Math.max(e.fade,e.contact+.24));
      if(!cue)return;
      const age=time-cue.contact;
      if(time<cue.fade){
        ribbon.visible=true;
        const power=T.MathUtils.smoothstep(time,cue.light,cue.light+.075)*(1-T.MathUtils.smoothstep(time,cue.fade-.11,cue.fade));
        const trailPoints:MotionTrailPoint[]=[];
        for(let i=0;i<count;i++){
          const weight=i/(count-1);at(Math.max(cue.light,time-.14*(1-weight)));
          trailPoints.push({grip:base.clone(),tip:edge.clone(),age:1-weight});
          for(let j=0;j<4;j++){
            const n=i*4+j;
            color.setXYZW(n,j===2?.86:.18,j===2?1:.75,1,[0,.17,.87,0][j]*power*weight*weight);
          }
        }
        // 工作台与大世界共用同一套握柄/剑尖带状几何；颜色仍保留工作台的相位渐变。
        position.array.fill(0);
        position.array.set(buildTrailRibbon(trailPoints,.055));
        position.needsUpdate=color.needsUpdate=true;
      }
      if(!dummy.visible||age<0||age>=.24)return;
      // 在接触帧将刃段投到桩面，不追随挥出后的剑尖。格挡只闪金属火花，命中才推动木桩。
      at(cue.contact);const f=T.MathUtils.clamp((post.z-post.radius-base.z)/(edge.z-base.z),0,1);
      flash.position.lerpVectors(base,edge,f);flash.visible=true;
      const u=age/.24,energy=(1-u)**2;
      sparks.color.setHex(block?0xffd379:0xff8a47);sparks.opacity=energy;
      ring.scale.setScalar(.038+(block?.22:.14)*(1-energy));ring.visible=block;
      for(const [i,{mesh,d}] of shards.entries()){
        mesh.position.copy(d).multiplyScalar(.045+(.18+.085*(i%5))*(1-energy));
        mesh.scale.setScalar((block?1.16:.83)*(1-u));
      }
      if(!block){
        dummy.rotation.x=.115*Math.sin(Math.PI*u)*energy*2;
        cord.emissive.setRGB(.63*energy,.16*energy,.04*energy);
      }
    };
  }
  return {prepare,hide(){group.visible=false},dispose(){
    group.removeFromParent();const geometries=new Set<T.BufferGeometry>();
    group.traverse(o=>{if(o instanceof T.Mesh)geometries.add(o.geometry)});
    geometries.forEach(g=>g.dispose());for(const m of [wood,brass,iron,cord,sparks,ribbon.material])m.dispose();
  }};
}
