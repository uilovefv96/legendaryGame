// 从原创姿态表生成可复用的局部轨道。与外部动作包共用运行时，不依赖源工程。
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {checkRig} from '../src/renderer/three/motionRig.ts';
import {rigs,sides,jianGrip} from '../src/data/swordMotions.ts';
import {forms,cloudRevision as revision,sampleRate} from '../src/data/liuyun.ts';
import {keys} from './liuyun.keys.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const body=readFileSync('visual-a01/'+rigs.v5.file),bytes=Buffer.from(body),end=20+bytes.readUInt32LE(12);
const doc=JSON.parse(bytes.toString('utf8',20,end));
doc.materials=[{}];bytes.fill(32,20,end);bytes.write(JSON.stringify(doc),20);
const {scene,animations}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
const mixer=new T.AnimationMixer(scene);
mixer.clipAction(animations.find(c=>c.name==='Idle')).play();mixer.setTime(0);scene.updateMatrixWorld(true);
const bones=checkRig(scene,'v5','jian'),get=n=>bones.get(n),hips=get('Hips');
const v=(...args)=>new T.Vector3(...args),q=()=>new T.Quaternion(),rad=Math.PI/180;
const pos=b=>b.getWorldPosition(v()),rot=b=>b.getWorldQuaternion(q());
const put=(b,r)=>b.quaternion.copy(rot(b.parent).invert().multiply(r).normalize());
const dir=(a,b)=>pos(b).sub(pos(a)).normalize();
const rest=new Map([...bones.values()].map(b=>[b,rot(b)]));
const base=pos(hips),up=v(0,1,0);
const direction=(yaw,elev)=>v(0,0,1).applyAxisAngle(v(1,0,0),-elev*rad).applyAxisAngle(up,yaw*rad);
const aim=(a,b,d)=>put(a,q().setFromUnitVectors(dir(a,b),d).multiply(rot(a)));
const legs=sides.map((s,i)=>{
  const a=get(s+'UpLeg'),b=get(s+'Leg'),c=get(s+'Foot'),sign=i?-1:1;
  const mesh=scene.getObjectByName('Qingshan');let sole=Infinity;
  for(let j=0;j<mesh.geometry.attributes.position.count;j++){
    const p=mesh.localToWorld(mesh.getVertexPosition(j,v()));if(p.x*sign>0)sole=Math.min(sole,p.y);
  }
  return {s,a,b,c,sign,height:pos(c).y-sole,upper:pos(a).distanceTo(pos(b)),lower:pos(b).distanceTo(pos(c))};
});
// 单调分段三次插值：出招中途保留速度，平台段斜率为零，避免越过接触位置。
function sample(rows,t){
  const i=Math.max(0,rows.findIndex(r=>r[0]>=t)-1),a=rows[i],b=rows[i+1];
  const dt=b[0]-a[0],u=T.MathUtils.clamp((t-a[0])/dt,0,1);
  return a.slice(1).map((group,k)=>group.map((val,j)=>{
    const slope=n=>(rows[n+1][k+1][j]-rows[n][k+1][j])/(rows[n+1][0]-rows[n][0]);
    const m=slope(i),tangent=d=>d*m<=0?0:2*d*m/(d+m);
    const start=i?tangent(slope(i-1)):0,finish=rows[i+2]?tangent(slope(i+1)):0;
    return val+dt*u*(m*u*(3-2*u)+(1-u)*((1-u)*start-u*finish));
  }));
}
function pose(rows,t){
  const [[x,down,z,yaw,turn,bend],right,left,steps]=sample(rows,t);
  const lag=sample(rows,t-4*T.MathUtils.smoothstep(rows.at(-1)[0]-t,0,10))[0];
  for(const [bone,r] of rest)put(bone,r);
  const twist=(a,b)=>q().setFromAxisAngle(v(1,0,0),b*rad).multiply(q().setFromAxisAngle(up,a*rad));
  const torso=(bone,r)=>put(bone,r.multiply(rest.get(bone)));
  torso(hips,twist(yaw,0));
  const center=base.clone().add(v(x,-down,z).multiplyScalar(.01));
  hips.position.copy(hips.parent.worldToLocal(center.clone()));
  const goals=legs.map(({sign,height},i)=>v(.17*sign,height+steps[i*2+1]*.01,steps[i*2]*.01));
  // 后脚蹬地时，先按两段腿长限制髋高，再解膝盖；不靠压缩小腿或滑动后脚补距离。
  const drop=Math.max(0,...legs.map(({a,upper,lower},i)=>{
    const p=pos(a).sub(goals[i]);return p.y-Math.sqrt((upper+lower-.004)**2-p.x*p.x-p.z*p.z);
  }));
  center.y-=drop;hips.position.copy(hips.parent.worldToLocal(center));
  legs.forEach(({s,a,b,c,sign,upper,lower},i)=>{
    const axis=goals[i].clone().sub(pos(a)),d=axis.length();axis.normalize();
    const pole=direction(sign*17+yaw*.42,0);pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const along=(upper**2-lower**2+d*d)/(2*d);
    aim(a,b,axis.multiplyScalar(along).addScaledVector(pole,Math.sqrt(upper**2-along**2)).normalize());
    aim(b,c,goals[i].clone().sub(pos(b)).normalize());put(c,rest.get(c));
    for(const piece of rigs.v5.cloth){
      const panel=get(s+piece),front=piece==='Apron',r=twist(lag[3]*.74,0).multiply(rest.get(panel));
      const flow=v(sign*(.15+down*.006)+(lag[3]-yaw)*.003,-1,dir(a,b).z*(front?.94:.62)+(front?.09:-.11)+(lag[2]-z)*.012).normalize();
      put(panel,q().setFromUnitVectors(up.clone().applyQuaternion(r),flow).multiply(r));
    }
  });
  for(const [i,n] of rigs.v5.spine.entries()){
    const f=(i+1)/3;torso(get(n),twist(yaw+(turn-yaw)*f,bend*f));
  }
  torso(get('Neck'),twist(turn*.48,bend*.56));torso(get('Head'),twist(turn*.18,bend*.18));
  for(const s of sides){
    const arm=get(s+'Arm'),fore=get(s+'ForeArm'),hand=get(s+'Hand');
    const [az,el,bz,bl,roll,pitch]=s==='Right'?right:left;
    const upper=direction(az,el),lower=direction(bz,bl);
    // 从静止轴直接解算，避免同一帧受上一帧或父骨累计旋转影响。
    for(const [bone,target] of [[arm,upper],[fore,lower]]){
      const r=rest.get(bone);put(bone,q().setFromUnitVectors(up.clone().applyQuaternion(r),target).multiply(r));
    }
    if(s==='Left'){
      const r=rest.get(hand);put(hand,q().setFromUnitVectors(up.clone().applyQuaternion(r),lower).multiply(r));continue;
    }
    // 前臂带动掌心，小幅伸腕，掌面绕前臂旋转；握角交给装备与手型共同消费。
    const side=up.clone().cross(lower).normalize().applyAxisAngle(lower,roll*rad);
    const palm=lower.clone().applyAxisAngle(side,(8+4*(1-pitch/51))*rad);
    put(hand,q().setFromRotationMatrix(new T.Matrix4().makeBasis(side,palm,side.clone().cross(palm))));
    return T.MathUtils.clamp(pitch*rad,0,jianGrip.oblique);
  }
}
const manifest={revision,body:hash(body),source:'流云三式 · 原创姿态',three:T.REVISION,sampleRate,clips:{}};
const folder='visual-a01/'+revision;
mkdirSync(folder,{recursive:true});
for(const [key,{title,frames}] of Object.entries(forms)){
  const rows=keys[key],tracks={},reference=[],pitch=[];
  if(rows[0][0]!==0||rows.at(-1)[0]!==frames)throw Error('关键帧范围错误 '+key);
  for(let i=0;i<=frames;i++){
    pitch.push(pose(rows,i));reference.push(0,0,0);
    for(const [name,bone] of bones)(tracks[name]??=[]).push(...bone.quaternion.toArray());
    (tracks.translation??=[]).push(...hips.position.toArray());
  }
  const data=JSON.stringify({revision,rig:'v5',weapon:'jian',source:title,duration:frames/sampleRate,tracks,reference,pitch},(_,x)=>{
    if(typeof x!=='number')return x;
    if(!Number.isFinite(x))throw Error(`无效姿态 ${key}`);return +x.toFixed(6);
  })+'\n';
  manifest.clips[key]=hash(data);writeFileSync(`${folder}/v5-${key}.json`,data);
  console.log(title,frames+1,'个姿态');
}
writeFileSync(`${folder}/manifest.json`,JSON.stringify(manifest,null,2)+'\n');
