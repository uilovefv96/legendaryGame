import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,test} from 'vitest';
import {Quaternion,Vector3} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {assemble} from '../renderer/three/qingshan';
import {makePlayer} from '../renderer/three/swordMotion';
import {checkRig} from '../renderer/three/motionRig';
import {clipRevision,motionRevision,moves,rigs} from '../data/swordMotions';
import {cloudRevision,forms,accents,isCloud,sampleRate,practicePost} from '../data/liuyun';

const folder=`visual-a01/${motionRevision}/`,manifest=JSON.parse(readFileSync(folder+'manifest.json','utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const pos=b=>b.getWorldPosition(new Vector3());
async function model(id){
  const bytes=readFileSync('visual-a01/'+rigs[id].file);
  expect(hash(bytes)).toBe(manifest.targets[id].body);
  if(id==='v5'){
    const end=20+bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,end));
    doc.materials=[{}];bytes.fill(32,20,end);bytes.write(JSON.stringify(doc),20);
  }
  const gltf=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
  return id==='v5'?assemble(gltf,'v5'):gltf;
}
test.each(Object.keys(rigs))('%s 双招真实落脚、持剑、独立时间与原片回退',async id=>{
  const body=await model(id),actor=makePlayer(body,id),{root,feet,grip}=actor;
  const meshes=[];root.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o)});
  const other=makePlayer(await model(id),id);
  const original=new Vector3();other.sample('thrust',.31);other.tip(original);
  const max=Object.fromEntries(['drift','lift','grip','step','sole','jump'].map(n=>[n,0]));
  let blade,vertex,front=-Infinity;
  if(id==='legacy')for(const m of meshes){
    const a=m.geometry.attributes.position;
    for(let k=0;k<a.count;k++)if(a.getZ(k)>front){front=a.getZ(k);blade=m;vertex=k}
  }
  for(const name of Object.keys(moves)){
    const dir=`visual-a01/${clipRevision(id,name)}/`;
    const target=JSON.parse(readFileSync(dir+'manifest.json','utf8')).targets[id];
    const bytes=readFileSync(`${dir}${id}-${name}.json`);
    expect(target.body).toBe(manifest.targets[id].body);
    expect(hash(bytes)).toBe(target.clips[name]);
    const clip=JSON.parse(bytes);
    expect(()=>actor.install(name,{...clip,tracks:{...clip.tracks,RightHand:[]}})).toThrow(/RightHand/);
    expect(actor.available(name)).toBe(false);actor.sample(name,.31);
    expect(actor.tip(new Vector3()).distanceTo(original)).toBeLessThan(.0001);
    actor.install(name,clip);actor.sample(name,0);
    const anchor=pos(feet[1]),lead=pos(feet[0]),initial=actor.tip(new Vector3());
    let last=initial,peak=0,forward=0;
    for(let i=0;i<=120;i++){
      actor.sample(name,i/120);
      const tip=actor.tip(new Vector3());
      // 独立剑测握点；旧版没有可拆柄，比较蒙皮真实剑尖与握点轴线推算值。
      const error=id==='v5'?pos(grip).distanceTo(pos(body.sword)):blade.localToWorld(blade.getVertexPosition(vertex,new Vector3())).distanceTo(tip);
      max.grip=Math.max(max.grip,error);
      max.drift=Math.max(max.drift,pos(feet[1]).distanceTo(anchor));
      max.jump=Math.max(max.jump,tip.distanceTo(last));last=tip;
      peak=Math.max(peak,pos(feet[0]).y-lead.y);forward=Math.max(forward,pos(feet[0]).z-lead.z);
      expect(root.position.length()).toBe(0);expect(tip.y).toBeGreaterThan(.1);
      if(i%10===0){
        let floor=Infinity;
        for(const m of meshes)for(let k=0;k<m.geometry.attributes.position.count;k++){
          floor=Math.min(floor,m.localToWorld(m.getVertexPosition(k,new Vector3())).y);
        }
        max.sole=Math.max(max.sole,Math.abs(floor));
      }
    }
    expect(peak).toBeGreaterThan(.05);expect(forward).toBeGreaterThan(.2);
    max.lift=Math.max(max.lift,peak);max.step=Math.max(max.step,forward);
    expect(last.distanceTo(initial)).toBeLessThan(.001);
  }
  expect(other.tip(new Vector3()).distanceTo(original)).toBeLessThan(.0001);
  console.log(id,max);
  expect(max.sole).toBeLessThan(.018);expect(max.drift).toBeLessThan(.003);
  expect(max.grip).toBeLessThan(.002);expect(max.jump).toBeLessThan(.45);
  actor.destroy();other.destroy();
});

test('V5 直刺沿前臂送掌，剑柄避开护腕，切回横斩还原横握',async()=>{
  const body=await model('v5'),actor=makePlayer(body,'v5');
  const {root,sword,grip}=body,fore=root.getObjectByName('RightForeArm'),wrist=root.getObjectByName('RightHand');
  const mesh=root.getObjectByName('Qingshan'),indices=mesh.geometry.attributes.skinIndex;
  const cuff=[];
  for(let i=0;i<indices.count;i++)if(mesh.skeleton.bones[indices.getX(i)]===fore)cuff.push(i);
  expect(cuff.length).toBeGreaterThan(30);
  const before=pos(wrist);actor.sample('slash',.42);
  const original=actor.tip(new Vector3());
  actor.install('thrust',JSON.parse(readFileSync(`visual-a01/${clipRevision('v5','thrust')}/v5-thrust.json`)));
  const stats={peak:0,max:0,clearance:1};
  for(let i=0;i<=120;i++){
    const p=i/120;actor.sample('thrust',p);
    const arm=pos(wrist).sub(pos(fore)).normalize(),palm=pos(grip).sub(pos(wrist)).normalize();
    const angle=arm.angleTo(palm)*180/Math.PI;
    stats.max=Math.max(stats.max,angle);
    if(p>=.43&&p<=.64){
      stats.peak=Math.max(stats.peak,angle);
      const blade=actor.tip(new Vector3()).sub(pos(grip)).normalize();
      expect(blade.z).toBeGreaterThan(.98);expect(Math.abs(blade.y)).toBeLessThan(.1);
      expect(pos(wrist).z-before.z).toBeGreaterThan(.5);
    }
    // 按剑局部 Z 截取缠柄与剑首，对真实蒙皮护腕的采样顶点检查径向余量。
    for(const k of cuff){
      const pt=sword.worldToLocal(mesh.localToWorld(mesh.getVertexPosition(k,new Vector3())));
      if(pt.z<-.127||pt.z>.067)continue;
      const radius=pt.z<-.088?.025:.016;
      stats.clearance=Math.min(stats.clearance,Math.hypot(pt.x,pt.y)-radius);
    }
  }
  console.log('V5 直刺腕部',stats);
  expect(stats.max).toBeLessThan(16);expect(stats.peak).toBeLessThan(10);
  expect(stats.clearance).toBeGreaterThan(.001);expect(stats.clearance).toBeLessThan(.1);
  actor.sample('slash',.42);
  expect(actor.tip(new Vector3()).distanceTo(original)).toBeLessThan(.0001);
  expect(mesh.morphTargetInfluences[0]).toBe(0);actor.destroy();
});

test('不兼容武器、反向骨架、错误单位和缺腕骨均拒绝',async()=>{
  const actor=await model('v5'),root=actor.root;
  expect(()=>checkRig(root,'v5','spear')).toThrow(/spear/);
  root.rotation.y=Math.PI;expect(()=>checkRig(root,'v5','jian')).toThrow(/左右/);
  root.rotation.y=0;root.scale.setScalar(100);expect(()=>checkRig(root,'v5','jian')).toThrow(/单位/);
  root.scale.setScalar(1);root.getObjectByName('RightHand').name='missing';
  expect(()=>checkRig(root,'v5','jian')).toThrow(/RightHand/);actor.destroy();
});

test('V5 批量迁移：根曲线隔离、组合衔接、归鞘与随机拖动复位',async()=>{
  const {parts,sequences,seriesRevision}=await import('../data/swordSeries');
  const dir=`visual-a01/${seriesRevision}/`,m=JSON.parse(readFileSync(dir+'manifest.json'));
  const body=await model('v5'),actor=makePlayer(body,'v5');
  expect(m.body).toBe(manifest.targets.v5.body);
  for(const k of Object.keys(parts)){
    const bytes=readFileSync(`${dir}v5-${k}.json`),data=JSON.parse(bytes);
    expect(hash(bytes)).toBe(m.clips[k]);
    for(const joint of ['LeftArm','LeftForeArm','RightArm','RightForeArm','RightHand']){
      const track=data.tracks[joint];let max=0;
      for(let i=4;i<track.length;i+=4){
        const a=new Quaternion().fromArray(track,i-4),b=new Quaternion().fromArray(track,i);
        max=Math.max(max,a.angleTo(b));
      }
      expect(max,`${k} ${joint} 单帧翻转`).toBeLessThan(Math.PI/3);
    }
    expect(()=>actor.installPart(k,{...data,pitch:[]})).toThrow(/握姿/);
    actor.installPart(k,data);
  }
  const wrist=body.root.getObjectByName('RightHand'),elbow=body.root.getObjectByName('RightForeArm');
  const mesh=body.root.getObjectByName('Qingshan');
  for(const [key,s] of Object.entries(sequences)){
    if(isCloud(key))continue;
    const len=actor.duration(key),frames=Math.ceil(len*120);
    const stats={minTip:10,jump:0,hand:0,maxWrist:0,sole:0,high:0,foot:0};let last,oldHand,prevFeet;
    for(let i=0;i<=frames;i++){
      const p=i/frames,stage=actor.sample(key,p);
      const displacement=actor.series.displacement,point=actor.tip(new Vector3()).add(displacement),palm=pos(body.grip),hand=palm.clone().add(displacement);
      const feet=actor.feet.map(f=>pos(f).add(displacement));
      if(last){
        stats.jump=Math.max(stats.jump,last.distanceTo(point));stats.hand=Math.max(stats.hand,oldHand.distanceTo(hand));
        stats.foot=Math.max(stats.foot,...feet.map((f,j)=>f.distanceTo(prevFeet[j])));
      }
      last=point;oldHand=hand;prevFeet=feet;
      stats.minTip=Math.min(stats.minTip,point.y);
      if(stage!=='剑随鞘')expect(pos(body.sword).distanceTo(palm)).toBeLessThan(.002);
      if(stage.startsWith('Sword_')){
        const angle=pos(wrist).sub(pos(elbow)).angleTo(palm.sub(pos(wrist)))*180/Math.PI;
        stats.maxWrist=Math.max(stats.maxWrist,angle);
      }
      if(i%12===0){
        let floor=Infinity;
        for(let n=0;n<mesh.geometry.attributes.position.count;n++)floor=Math.min(floor,mesh.localToWorld(mesh.getVertexPosition(n,new Vector3())).y);
        stats.sole=Math.min(stats.sole,floor);stats.high=Math.max(stats.high,floor);
      }
    }
    console.log(key,stats,actor.series.displacement.z);
    expect(stats.minTip).toBeGreaterThan(.02);expect(stats.sole).toBeGreaterThan(-.02);
    expect(stats.maxWrist).toBeLessThan(25);
    // 原片本身有高速突进和转身，逐个接缝在同一亚毫秒窗口检查位置，不拿挥剑速度冒充接缝跳变。
    let at=0;
    for(const k of s.order){
      at+=JSON.parse(readFileSync(`${dir}v5-${k}.json`)).duration;
      if(at>=len)continue;
      const snapshot=t=>{
        actor.sample(key,t/len);
        return [actor.tip(new Vector3()),pos(body.grip),...actor.feet.map(pos)].map(x=>x.add(actor.series.displacement));
      };
      const before=snapshot(at-.0001),after=snapshot(at+.0001);
      after.forEach((p,i)=>expect(p.distanceTo(before[i])).toBeLessThan(.01));
    }
    actor.sample(key,1);
    expect(body.root.position.length()).toBe(0);
    expect(actor.series.displacement.z).toBeGreaterThan(s.exit==='guard'?2:4);
    if(s.exit==='sheathe')expect(body.sword.localToWorld(new Vector3(0,0,.112)).distanceTo(pos(body.sheath))).toBeLessThan(.001);
    actor.sample(key,.31);const saved=actor.tip(new Vector3());
    actor.sample(key,.31,{kind:'run',seconds:.48,phase:.31});
    expect(mesh.morphTargetInfluences.slice(0,2)).toEqual([0,0]);
    expect(pos(body.grip).distanceTo(pos(body.sword))).toBeLessThan(.002);
    actor.sample(key,.31);expect(saved.distanceTo(actor.tip(new Vector3()))).toBeLessThan(.0001);
  }
  actor.destroy();
});

test('流云三式：真实握点、剑路、落脚、共用交接帧与取消复位',async()=>{
  const body=await model('v5'),player=makePlayer(body,'v5'),dir=`visual-a01/${cloudRevision}/`;
  const info=JSON.parse(readFileSync(dir+'manifest.json'));
  expect(info.body).toBe(manifest.targets.v5.body);
  const wrist=body.root.getObjectByName('RightHand'),elbow=body.root.getObjectByName('RightForeArm');
  const captures=()=>[player.tip(new Vector3()),pos(body.grip),...player.feet.map(pos)];
  let previous,steps=0,maxAngle=0,minTip=Infinity,maxDrift=0;
  for(const [key,{frames}] of Object.entries(forms)){
    const bytes=readFileSync(`${dir}v5-${key}.json`),data=JSON.parse(bytes);
    expect(hash(bytes)).toBe(info.clips[key]);
    expect(()=>player.installPart(key,{...data,duration:2})).toThrow(/时钟/);
    player.installPart(key,data);player.sample(key,0);
    if(previous)captures().forEach((p,i)=>expect(p.distanceTo(previous[i])).toBeLessThan(.001));
    const anchor=pos(player.feet[0]);
    for(let i=0;i<=frames*2;i++){
      player.sample(key,i/(2*frames));const [tip,grip,foot]=captures();
      const angle=pos(wrist).sub(pos(elbow)).angleTo(grip.clone().sub(pos(wrist)))*180/Math.PI;
      minTip=Math.min(minTip,tip.y);maxAngle=Math.max(maxAngle,angle);maxDrift=Math.max(maxDrift,foot.distanceTo(anchor));
      expect(pos(body.sword).distanceTo(grip)).toBeLessThan(.002);
    }
    previous=captures();steps+=frames;
  }
  console.log({maxAngle,minTip,maxDrift});
  expect(maxAngle).toBeLessThan(15);expect(minTip).toBeGreaterThan(.05);expect(maxDrift).toBeLessThan(.001);
  const duration=player.duration('liuyun');expect(duration).toBeCloseTo(steps/sampleRate);
  for(const {key,contact} of accents('liuyun')){
    const phase=contact/duration;player.sample('liuyun',phase);const hit=captures();
    const error=Math.hypot(hit[0].x-practicePost.x,hit[0].z-practicePost.z)-practicePost.radius;
    console.log(key,hit[0].toArray(),error);
    expect(Math.abs(error)).toBeLessThan(.012);
    player.sample(key,forms[key].contact/forms[key].frames);
    captures().forEach((p,i)=>expect(p.distanceTo(hit[i])).toBeLessThan(.001));
    const tipAt=frame=>{player.sample(key,frame/forms[key].frames);return player.tip(new Vector3())};
    if(key==='fuyun')expect(tipAt(34).y-tipAt(20).y).toBeGreaterThan(1);
    if(key==='chuanlin'){
      expect(hit[0].z-tipAt(16).z).toBeGreaterThan(.45);
      expect(Math.abs(hit[0].y-hit[1].y)).toBeLessThan(.05);
    }
    if(key==='huifeng')expect(tipAt(37).x-tipAt(24).x).toBeGreaterThan(2);
    for(const kind of ['run','stop']){
      player.sample('liuyun',phase,{phase,kind,seconds:.45});
      expect(body.root.position.length()).toBe(0);expect(pos(body.grip).distanceTo(pos(body.sword))).toBeLessThan(.002);
      player.sample('liuyun',phase);expect(player.tip(new Vector3()).distanceTo(hit[0])).toBeLessThan(.001);
    }
  }
  player.destroy();
});
