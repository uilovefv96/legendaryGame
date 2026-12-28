// CC0 原片批量适配。根曲线仅供离线舞台展示，导出的局部骨骼不含世界位移。
import { join } from 'node:path';
import { assetsRoot } from '../../tools/assets-root.mjs';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {checkRig} from '../src/renderer/three/motionRig.ts';
import {rigs,sides,jianGrip} from '../src/data/swordMotions.ts';
import {parts,seriesRevision,ualSource} from '../src/data/swordSeries.ts';

const hash=b=>createHash('sha256').update(b).digest('hex');
const srcBytes=readFileSync(process.argv[2]??join(assetsRoot, 'work/quaternius-ual2/Unreal-Godot/UAL2_Standard_RM.glb'));
const body=readFileSync('visual-a01/'+rigs.v5.file);
if(hash(srcBytes)!==ualSource.sha)throw Error('请核对 Standard RM 原件、版本与许可');
async function read(bytes){
  const b=Buffer.from(bytes),end=20+b.readUInt32LE(12),doc=JSON.parse(b.toString('utf8',20,end));
  doc.materials=doc.materials.map(()=>({}));b.fill(32,20,end);b.write(JSON.stringify(doc),20);
  return new GLTFLoader().parseAsync(Uint8Array.from(b).buffer,'');
}
const started=performance.now(),source=await read(srcBytes),target=await read(body);
const loaded=performance.now();
const v=(...x)=>new T.Vector3(...x),q=()=>new T.Quaternion();
const pos=b=>b.getWorldPosition(v()),rot=b=>b.getWorldQuaternion(q());
const dir=(a,b)=>pos(b).sub(pos(a)).normalize();
const put=(b,r)=>b.quaternion.copy(rot(b.parent).invert().multiply(r).normalize());
const aim=(a,b,d)=>put(a,q().setFromUnitVectors(dir(a,b),d).multiply(rot(a)));
const sourceBone=name=>{
  const b=source.scene.getObjectByName(name);if(!b?.isBone)throw Error(`缺源骨 ${name}`);return b;
};
const world=sourceBone('root'),mapping={...ualSource.torso};
for(const s of sides)for(const [key,name] of Object.entries(ualSource.limbs))mapping[s+key]=name+'_'+s[0].toLowerCase();
const src=name=>sourceBone(mapping[name]);
const [index,little,middle]=ualSource.fingers.map(sourceBone);
const idle=new T.AnimationMixer(target.scene);
idle.clipAction(target.animations.find(a=>a.name==='Idle')).play();idle.setTime(0);
target.scene.updateMatrixWorld(true);
const bones=checkRig(target.scene,'v5','jian'),bone=k=>bones.get(k),hips=bone('Hips');
const rest=new Map([...bones].map(([key,b])=>[key,rot(b)]));
const base={},height=pos(hips).y/pos(src('Hips')).y;
for(const k of Object.keys(mapping)){
  const b=src(k),parent=bone(k).parent.name;
  if(mapping[parent] && b.parent!==src(parent))throw Error(`源链错误 ${k}`);
  base[k]=rot(b).invert();
}
if(src('Hips').parent!==world||Math.abs(height-1)>.2||pos(src('RightHand')).x>=0||pos(sourceBone('ball_r')).z<=pos(src('RightFoot')).z)throw Error('原片方向或单位不符');
const delta=k=>rot(src(k)).multiply(base[k]);
// 只在静止姿势求一次骨轴补偿。若用每帧已转过的父骨反解补偿，挥剑时会出现肘部翻转。
const axes={};
for(const s of sides){
  for(const [a,b] of [['Arm','ForeArm'],['ForeArm','Hand'],['UpLeg','Leg'],['Leg','Foot']]){
    const from=dir(bone(s+a),bone(s+b)),to=dir(src(s+a),src(s+b));
    axes[s+a]=q().setFromUnitVectors(from,to).multiply(rest.get(s+a));
  }
}
const leftPalm=q().setFromUnitVectors(dir(bone('LeftHand'),target.scene.getObjectByName('LeftMiddle')),dir(src('LeftHand'),middle)).multiply(rest.get('LeftHand'));
// 脚踝目标从源片世界坐标换算；目标腿长不同，按源膝弯曲面求解，不拉伸骨骼。
const legs=sides.map(s=>{
  const a=bone(s+'UpLeg'),b=bone(s+'Leg'),c=bone(s+'Foot');
  const toe=sourceBone('ball_'+s[0].toLowerCase());
  const mesh=target.scene.getObjectByName('Qingshan'),sole=[],indices=mesh.geometry.attributes.skinIndex;
  const inverse=c.matrixWorld.clone().invert();
  for(let i=0;i<indices.count;i++){
    if(!mesh.skeleton.bones[indices.getX(i)].name.startsWith(s))continue;
    const p=mesh.localToWorld(mesh.getVertexPosition(i,v()));
    if(p.y<.1)sole.push(p.applyMatrix4(inverse).multiplyScalar(rigs.v5.unit));
  }
  if(!sole.length)throw Error(`缺少鞋底 ${s}`);
  return {s,a,b,c,upper:pos(a).distanceTo(pos(b)),lower:pos(b).distanceTo(pos(c)),sole,toe,toeY:pos(toe).y,origin:pos(src(s+'Foot')).y};
});
function solveLeg({s,a,b,c,upper,lower},goal){
  put(a,delta(s+'UpLeg').multiply(axes[s+'UpLeg']));
  put(b,delta(s+'Leg').multiply(axes[s+'Leg']));
  const axis=goal.clone().sub(pos(a)),d=axis.length();axis.normalize();
  if(d>=upper+lower||d<=Math.abs(upper-lower))throw Error('脚点超出可达范围 '+s);
  const pole=dir(src(s+'UpLeg'),src(s+'Leg'));
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along=(upper**2-lower**2+d*d)/(2*d);
  aim(a,b,axis.multiplyScalar(along).addScaledVector(pole,Math.sqrt(upper**2-along**2)).normalize());
  aim(b,c,goal.clone().sub(pos(b)).normalize());
  put(c,delta(s+'Foot').multiply(rest.get(s+'Foot')));
  for(const panel of rigs.v5.cloth){
    const key=s+panel,down=dir(a,b).addScaledVector(v(0,-1,0),panel==='Apron'?.32:.7).normalize();
    const basePanel=delta('Hips').multiply(rest.get(key));
    put(bone(key),q().setFromUnitVectors(v(0,1,0).applyQuaternion(basePanel),down).multiply(basePanel));
  }
}
// 避免逐帧累积校正：每次先重建绑定基准，再按源躯干转角、上下臂方向和指根握柄轴求掌向。
function pose(){
  const offset=pos(world);offset.y=0;
  const local=b=>pos(b).sub(offset).multiplyScalar(height);
  for(const [k,b] of bones)put(b,rest.get(k));
  // 将源胸腰转角摊给整条脊柱，避免腰带附近一节承受全部扭曲。
  const hip=delta('Hips'),chest=delta('Spine2');
  const spine={Hips:0,Spine:.28,Spine1:.55,Spine2:.8};
  for(const [k,t] of Object.entries(spine))put(bone(k),hip.clone().slerp(chest,t).multiply(rest.get(k)));
  for(const k of ['Neck','Head'])put(bone(k),delta(k).multiply(rest.get(k)));
  const pelvis=local(src('Hips'));
  hips.position.copy(hips.parent.worldToLocal(pelvis.clone()));
  const goals=legs.map(({s,sole,toe,toeY,origin})=>{
    const foot=s+'Foot',p=local(src(foot)),orientation=delta(foot).multiply(rest.get(foot));
    const up=v(0,1,0).applyQuaternion(orientation.invert());
    const floor=-Math.min(...sole.map(pt=>pt.dot(up)));
    const lift=Math.min(p.y-origin*height,(pos(toe).y-toeY)*height);
    p.y=floor+Math.max(0,lift-.006);return p;
  });
  const drop=Math.max(0,...legs.map(({a,upper,lower},i)=>{
    const {x,y,z}=pos(a).sub(goals[i]);return y-Math.sqrt((upper+lower-.003)**2-x*x-z*z);
  }));
  pelvis.y-=drop;hips.position.copy(hips.parent.worldToLocal(pelvis));
  legs.forEach((l,i)=>solveLeg(l,goals[i]));
  for(const s of sides){
    const shoulder=s+'Shoulder',arm=s+'Arm',fore=s+'ForeArm',hand=s+'Hand';
    put(bone(shoulder),delta(shoulder).multiply(rest.get(shoulder)));
    const lower=dir(src(fore),src(hand));
    for(const a of [arm,fore])put(bone(a),delta(a).multiply(axes[a]));
    if(s==='Left'){put(bone(hand),delta(hand).multiply(leftPalm));continue}
    const blade=dir(little,index),pitch=T.MathUtils.clamp(Math.asin(T.MathUtils.clamp(lower.dot(blade),-1,1)),0,jianGrip.oblique);
    const y=dir(src(hand),index).add(dir(src(hand),little));
    y.addScaledVector(blade,-y.dot(blade)).normalize();
    const z=blade.negate(),x=y.clone().cross(z).normalize();
    const handQ=q().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z)).multiply(q().setFromAxisAngle(v(1,0,0),-pitch));
    put(bone(hand),handQ);
    return pitch;
  }
}
const mapped=performance.now(),output=`visual-a01/${seriesRevision}`,files=new Map();
const manifest={revision:seriesRevision,source:'Quaternius · Universal Animation Library 2 Standard · CC0 1.0',sha256:hash(srcBytes),body:hash(body),three:T.REVISION,clips:{}};
for(const [id,name] of Object.entries(parts)){
  const clip=source.animations.find(c=>c.name===name);if(!clip)throw Error(`缺少原片 ${name}`);
  const mixer=new T.AnimationMixer(source.scene),action=mixer.clipAction(clip).play();action.paused=true;
  const count=Math.round(clip.duration*60),tracks={},reference=[],pitch=[];
  mixer.update(0);const start=pos(world);
  for(let i=0;i<=count;i++){
    action.time=clip.duration*i/count;mixer.update(0);
    pitch.push(pose());reference.push(...pos(world).sub(start).multiplyScalar(height).toArray());
    for(const [k,b] of bones)(tracks[k]??=[]).push(...b.quaternion.toArray());
    (tracks.translation??=[]).push(...hips.position.toArray());
  }
  mixer.stopAllAction();mixer.uncacheRoot(source.scene);
  const data=JSON.stringify({revision:seriesRevision,rig:'v5',weapon:'jian',source:name,duration:clip.duration,tracks,reference,pitch},(k,x)=>{
    if(typeof x!=='number')return x;if(!Number.isFinite(x))throw Error(`无效数值 ${name} ${k}`);return +x.toFixed(6);
  })+'\n';
  files.set(`v5-${id}.json`,data);manifest.clips[id]=hash(data);
  console.log(name,count+1,'帧，前移',reference.at(-1).toFixed(3),'m');
}
mkdirSync(output,{recursive:true});
for(const [file,data] of files)writeFileSync(`${output}/${file}`,data);
writeFileSync(`${output}/manifest.json`,JSON.stringify(manifest,null,2)+'\n');
console.log('毫秒：解析 / 映射 / 批量烘焙写盘',...[loaded-started,mapped-loaded,performance.now()-mapped].map(Math.round));
