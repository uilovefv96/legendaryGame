// 从仓库外的 CC0 原件烘焙目标骨架局部轨道。只读 GLB，输出不含身体、贴图或技能数据。
import { join } from 'node:path';
import { assetsRoot } from '../../tools/assets-root.mjs';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {motionRevision,moves,rigs,sides,thrustGrip} from '../src/data/swordMotions.ts';
import {checkRig} from '../src/renderer/three/motionRig.ts';

const digest=b=>createHash('sha256').update(b).digest('hex');
const revision=process.argv.includes('--r1')?motionRevision:thrustGrip.revision;
const samples=60, folder='visual-a01/'+revision;
const source=readFileSync(process.argv.slice(2).find(arg=>arg!=='--r1')??join(assetsRoot, 'work/motion-study-91cb9c2/humanoid_all_motions.glb'));
const sha=digest(source);
if(sha!=='193fafe9128df66309b72e6cda1c585876497317f4ba8556f560f27c127eae88') throw Error('原件与许可记录不符');
async function load(bytes){
  // 无需图像解码。保留原始网格、关节和蒙皮权重以测量鞋底。
  const b=Buffer.from(bytes),end=20+b.readUInt32LE(12),doc=JSON.parse(b.toString('utf8',20,end));
  if(doc.textures){doc.materials=doc.materials.map(()=>({}));b.fill(32,20,end);b.write(JSON.stringify(doc),20)}
  return new GLTFLoader().parseAsync(Uint8Array.from(b).buffer,'');
}
const src=await load(source);
const v=(...x)=>new T.Vector3(...x),q=()=>new T.Quaternion();
const pos=b=>b.getWorldPosition(v()),rot=b=>b.getWorldQuaternion(q());
const dir=(a,b)=>pos(b).sub(pos(a)).normalize();
const put=(b,r)=>b.quaternion.copy(rot(b.parent).invert().multiply(r));
const aim=(a,b,d)=>put(a,q().setFromUnitVectors(dir(a,b),d).multiply(rot(a)));
const srcBone=n=>src.scene.getObjectByName(n);
const rounded=arr=>arr.map(x=>+x.toFixed(6));

// 脚踝定点，膝盖朝前外侧；按目标腿段实际长度解膝位，不拉伸骨骼。
function plant({hip,knee,ankle,sign,footRotation},goal){
  const start=pos(hip),axis=goal.clone().sub(start),d=axis.length();axis.normalize();
  const a=pos(knee).distanceTo(start),b=pos(knee).distanceTo(pos(ankle));
  if(d>a+b || d<Math.abs(a-b)) throw Error(`脚点超出腿长 ${ankle.name} ${d}`);
  const along=(a*a-b*b+d*d)/(2*d),pole=v(sign*.28,0,1);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const offset=axis.multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
  aim(hip,knee,offset.normalize());aim(knee,ankle,goal.sub(pos(knee)).normalize());put(ankle,footRotation);
}

function sole(root,sign){
  let min=Infinity;
  root.traverse(mesh=>{
    if(!mesh.isSkinnedMesh)return;
    for(let i=0;i<mesh.geometry.attributes.position.count;i++){
      const p=mesh.localToWorld(mesh.getVertexPosition(i,v()));
      if(sign*p.x>0)min=Math.min(min,p.y);
    }
  });
  if(Math.abs(min)>.08)throw Error(`无法定位鞋底 ${min}`);
  return min;
}

function adapter(model,id){
  const root=model.scene,r=rigs[id],idle=new T.AnimationMixer(root);
  idle.clipAction(model.animations.find(a=>a.name==='Idle')).play();idle.setTime(0);root.updateMatrixWorld(true);
  const bones=checkRig(root,id,'jian'),get=n=>bones.get(n),hips=get('Hips'),center=pos(hips);
  const rest=new Map([...bones.values()].map(b=>[b,rot(b)]));
  const legs=sides.map((s,i)=>{
    const sign=i?-1:1,ankle=get(s+'Foot');
    return {sign,hip:get(s+r.thigh),knee:get(s+r.shin),ankle,footRotation:rot(ankle),height:pos(ankle).y-sole(root,sign)};
  });
  const arms=sides.map(s=>({s,arm:get(s+r.arm),fore:get(s+r.fore),hand:get(s+'Hand')}));
  const grip=root.getObjectByName('SwordGrip');
  // 只对局部骨盆做短距重心转移，角色容器和导航根都没有轨道。支撑脚全程锁定。
  function pose(move,p,delta){
    for(const [b,rotation] of rest)put(b,rotation);
    const [a,b,c,d]=move.step;
    const shift=T.MathUtils.smoothstep(p,a,b)-T.MathUtils.smoothstep(p,c,d);
    const lift=.073*Math.sin(Math.PI*shift);
    const pelvis=q().slerp(rot(srcBone('Hips')),.48),torso=rot(srcBone('Chest')),chest=q().slerp(torso,.50);
    const target=center.clone().add(v(delta.x*.5,-.066+delta.y*.60,delta.z*.71));
    // 静止髋高与踝高随绑定而异，受腿长限制时只压低骨盆，不挪脚底。
    put(hips,pelvis.clone().multiply(rest.get(hips)));
    const goals=legs.map((leg,i)=>v(leg.sign*.165,leg.height+(i?0:lift),i?-.145:.13+shift*move.reach));
    hips.position.copy(hips.parent.worldToLocal(target.clone()));
    const drop=Math.max(0,...legs.map(({hip,knee,ankle},i)=>{
      const len=pos(hip).distanceTo(pos(knee))+pos(knee).distanceTo(pos(ankle))-.008;
      const {x,y,z}=pos(hip).sub(goals[i]);return y-Math.sqrt(len*len-x*x-z*z);
    }));
    target.y-=drop;hips.position.copy(hips.parent.worldToLocal(target));
    legs.forEach((leg,i)=>plant(leg,goals[i]));
    // 袍身没有完整的内层裤腿，前后片随同侧大腿前摆，不能沿用站姿露出靴口。
    legs.forEach(({hip,knee,sign},i)=>{
      for(const piece of r.cloth){
        const panel=get(sides[i]+piece);if(!panel)continue;
        const swing=dir(hip,knee).z;
        const down=v(sign*.105,-1,swing*(piece==='Apron'?.94:.74)+(piece==='Apron'?.04:-.03)).normalize();
        put(panel,q().setFromUnitVectors(v(0,1,0).applyQuaternion(rest.get(panel)),down).multiply(rest.get(panel)));
      }
    });
    r.spine.forEach((n,i)=>put(get(n),pelvis.clone().slerp(chest,(i+1)/r.spine.length).multiply(rest.get(get(n)))));
    put(get('Head'),q().slerp(rot(srcBone('Head')),.26).multiply(rest.get(get('Head'))));
    // 源胸转角很大，双臂应用同一胸廓修正。用前臂与出剑方向构造掌轴，避免剑脱离手掌。
    const correction=chest.clone().multiply(torso.invert());
    for(const {s,arm,fore,hand} of arms){
      const upper=dir(srcBone(s+'UpperArm'),srcBone(s+'LowerArm')).applyQuaternion(correction);
      const lower=dir(srcBone(s+'LowerArm'),srcBone(s+'Hand')).applyQuaternion(correction);
      const extended=revision===thrustGrip.revision && s==='Right' && move===moves.thrust && !grip;
      if(s==='Right' && move===moves.thrust){
        if(extended){
          // 肩先送，前臂沿目标前伸，保留小幅外开。肘、腕和手掌在回收时一起退回。
          upper.lerp(v(-.16,-.39,.91),shift*.94).normalize();
          lower.lerp(v(.03,-.47,.88),shift*.98).normalize();
        }else{
          upper.lerp(v(-.15,-.36,.92),shift*.86).normalize();
          lower.lerp(v(.12,-.48,.87),shift*.88).normalize();
        }
      }
      aim(arm,fore,upper);aim(fore,hand,lower);
      if(s==='Left'){
        put(hand,q().setFromUnitVectors(v(0,1,0).applyQuaternion(rot(hand)),lower).multiply(rot(hand)));continue;
      }
      if(extended){
        // 由前臂确定掌轴，再由斜握姿势确定剑轴。禁止为追求水平剑尖把掌轴强制投影到刃轴的垂面。
        const x=v(0,1,0).cross(lower).normalize();
        const y=lower.clone().applyAxisAngle(x,(13-5*shift)*Math.PI/180);
        const z=x.clone().cross(y).normalize();
        put(hand,q().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z)));
        continue;
      }
      const reach=T.MathUtils.smoothstep(upper.dot(lower),-.15,.98);
      const blade=lower.clone().lerp(v(0,0,1).applyQuaternion(chest),.35).normalize();
      blade.addScaledVector(v(0,1,0).addScaledVector(blade,-blade.y),.36*reach).normalize();
      if(move===moves.thrust)blade.lerp(v(0,.04,1),shift*.88).normalize();
      blade.y=Math.max(-.54,blade.y);blade.normalize();
      if(grip){
        put(hand,q().setFromUnitVectors(v(0,1,0).applyQuaternion(rot(grip)),blade).multiply(rot(hand)));
      }else{
        const y=lower.clone().lerp(v(0,-1,.28).normalize(),.60).normalize(),z=blade.negate();
        y.addScaledVector(z,-y.dot(z)).normalize();
        put(hand,q().setFromRotationMatrix(new T.Matrix4().makeBasis(y.clone().cross(z),y,z)));
      }
    }
  }
  return {pose,bones,hips};
}

const manifest={revision,source:'GameShipKit / Jaehyun Cho · CC0 1.0',sha256:sha,samples,three:T.REVISION,targets:{}};
if(revision===thrustGrip.revision)manifest.gripPitch=thrustGrip.pitch;
const files=new Map();
for(const [id,rig] of Object.entries(rigs)){
  if(revision===thrustGrip.revision&&id!=='v5')continue;
  const bytes=readFileSync('visual-a01/'+rig.file),{pose,bones,hips}=adapter(await load(bytes),id);
  const entries=manifest.targets[id]={body:digest(bytes),clips:{}};
  for(const [name,move] of Object.entries(moves)){
    if(revision===thrustGrip.revision&&name!=='thrust')continue;
    const clip=src.animations.find(a=>a.name===move.clip),mixer=new T.AnimationMixer(src.scene);
    const action=mixer.clipAction(clip).play();action.paused=true;mixer.update(0);
    const start=pos(srcBone('Hips')),reference=[],tracks={};
    for(let i=0;i<=samples;i++){
      // 原片在出手的两三个源帧内转角很大。向发力区间借时间，首尾和重音相位不变。
      const p=i/samples,offset=p-move.accent;
      const sourcePhase=p-.43*offset*(1-T.MathUtils.smoothstep(Math.abs(offset),.035,.20));
      action.time=sourcePhase*clip.duration;mixer.update(0);
      const delta=pos(srcBone('Hips')).sub(start);reference.push(...rounded(delta.toArray()));
      pose(move,p,delta);
      for(const [n,b] of bones)(tracks[n]??=[]).push(...rounded(b.quaternion.toArray()));
      (tracks.translation??=[]).push(...rounded(hips.position.toArray()));
    }
    mixer.stopAllAction();
    const data=JSON.stringify({revision,rig:id,weapon:'jian',source:move.clip,duration:+clip.duration.toFixed(6),reference,tracks},
      (key,value)=>{if(typeof value==='number'&&!Number.isFinite(value))throw Error(`无效采样 ${key}`);return value})+'\n';
    files.set(`${id}-${name}.json`,data);entries.clips[name]=digest(data);
  }
}
mkdirSync(folder,{recursive:true});
for(const [file,data] of files)writeFileSync(folder+'/'+file,data);
writeFileSync(folder+'/manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log(`${folder}：${files.size} 个适配片段，每段 ${samples+1} 个姿态`);
