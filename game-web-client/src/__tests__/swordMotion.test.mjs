import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,test} from 'vitest';
import {Vector3} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {assemble} from '../renderer/three/qingshan';
import {makePlayer} from '../renderer/three/swordMotion';
import {checkRig} from '../renderer/three/motionRig';
import {clipRevision,motionRevision,moves,rigs} from '../data/swordMotions';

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
