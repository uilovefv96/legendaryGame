import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assemble } from '../renderer/three/qingshan';
import { rehearsalGait } from '../renderer/three/courtHero';

// Node 没有浏览器 WebP 解码器。只替换内存副本的材质，仍使用真实顶点、权重和关节。
async function candidate(variant,revision) {
  const bytes=readFileSync(`visual-a01/qingshan-${revision}/${variant}.glb`);
  const end=20+bytes.readUInt32LE(12);
  const doc=JSON.parse(bytes.toString('utf8',20,end));
  doc.materials=[{}];bytes.fill(32,20,end);bytes.write(JSON.stringify(doc),20);
  return assemble(await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,''),revision);
}
describe.each(['v1','v2','v3','v4','v5'].flatMap(v=>[['hero',v],['detail',v]]))('青衫剑客 %s %s',(variant,revision)=>{
  test('逐帧对照拔收、掌心、鞘口和真实刃尖',async()=>{
    const actor=await candidate(variant,revision);
    const {root,sword,sheath,grip}=actor;
    const tip=sword.getObjectByName('Tip');
    const pos=tip.geometry.attributes.position;
    let index=0;
    for(let i=1;i<pos.count;i++)if(pos.getZ(i)>pos.getZ(index))index=i;
    for(const motion of ['Idle','Walk','Run','Attack','Draw','Sheathe']){
      let prev;
      for(let i=0;i<=120;i++){
        const phase=i/120;
        root.rotation.y=phase*2*Math.PI;
        actor.sample(motion,phase);root.updateMatrixWorld(true);
        const hand=grip.getWorldPosition(new Vector3());
        const handle=sword.getWorldPosition(new Vector3());
        const point=tip.localToWorld(tip.getVertexPosition(index,new Vector3()));
        const p=motion==='Draw'?phase:motion==='Sheathe'?1-phase:1;
        if(p>=.30) expect(hand.distanceTo(handle)).toBeLessThan(.0001);
        if(p<=.68){
          const local=sheath.worldToLocal(point.clone());
          expect(Math.hypot(local.x,local.y)).toBeLessThan(.0001);
          if(revision!=='v1' && p<=.300001) expect(local.z).toBeCloseTo(.74-.112,4);
        }
        expect(point.distanceTo(handle)).toBeCloseTo(.74,4);
        expect(point.y).toBeGreaterThan(.08);
        root.worldToLocal(point);
        if(prev) expect(point.distanceTo(prev),`${motion} ${i}`).toBeLessThan(.28);
        prev=point;
      }
    }
    actor.destroy();
  });
  test('真实蒙皮鞋底贴地，双靴和衣摆没有跨身体的异常长边',async()=>{
    const actor=await candidate(variant,revision);
    const mesh=actor.root.getObjectByName('Qingshan');
    const {index,attributes}=mesh.geometry;
    const points=Array.from({length:attributes.position.count},()=>new Vector3());
    const rest=points.map((_,i)=>new Vector3().fromBufferAttribute(attributes.position,i));
    if(revision==='v3'||revision==='v4'||revision==='v5'){
      // 手腕裁切面朝斜下方：防止裁掉右靴后仅左脚仍满足最低点约束。
      for(const side of ['Left','Right']){
        const toe=mesh.skeleton.bones.findIndex(b=>b.name===side+'ToeBase');
        const toePoints=rest.filter((_,i)=>attributes.skinIndex.getX(i)===toe);
        expect(toePoints.length).toBeGreaterThan(3);
        const width=toePoints.map(p=>p.x);
        expect(Math.max(...width)-Math.min(...width)).toBeGreaterThan(.04);
      }
    }
    for(const action of ['Idle','Walk','Run','Attack','Draw']){
      for(const phase of [0,.25,.5,.75]){
        actor.sample(action,phase);actor.root.updateMatrixWorld(true);
        let min=Infinity,stretch=0;
        points.forEach((p,i)=>{mesh.localToWorld(mesh.getVertexPosition(i,p));min=Math.min(min,p.y)});
        for(let i=0;i<index.count;i++){
          const a=index.getX(i),b=index.getX(i%3===2?i-2:i+1);
          // 原件有长达 42cm 的纵向衣褶，检测形变增加的长度，避免误报原生长边。
          if(points[a].y<.86) stretch=Math.max(stretch,points[a].distanceTo(points[b])-rest[a].distanceTo(rest[b]));
        }
        expect(Math.abs(min),`${action} ${phase}`).toBeLessThan(.035);
        expect(stretch,`${action} ${phase}`).toBeLessThan(.20);
      }
    }
    actor.destroy();
  });
});

test.each(['v3','v4','v5'])('%s 腕掌方向在持剑动作中不再出现 V2 的大幅折返',async revision=>{
  const actor=await candidate('hero',revision);
  const elbow=actor.root.getObjectByName('RightForeArm'),wrist=actor.grip.parent;
  for(const name of ['Idle','Walk','Run','Attack','Draw','Sheathe']){
    for(let i=0;i<=100;i++){
      actor.sample(name,i/100);
      const w=wrist.getWorldPosition(new Vector3());
      const forearm=w.clone().sub(elbow.getWorldPosition(new Vector3()));
      const palm=actor.grip.getWorldPosition(new Vector3()).sub(w);
      // 防退化用的宽松界限（V2 待机约 60°），不代表生理关节角或美术合格线。
      expect(forearm.angleTo(palm),`${name} ${i}%`).toBeLessThan(Math.PI/4);
    }
  }
  actor.destroy();
});

test.each(['v2','v3','v4','v5'])('%s 收剑后放松右手，走跑时独立摆臂，剑留在腰间；拔收交接姿态连续',async revision=>{
  const actor=await candidate('hero',revision);
  const pose=(action,phase,drawn)=>{
    actor.sample(action,phase,drawn);
    const hand=actor.grip.getWorldPosition(new Vector3());
    const end=actor.sheath.worldToLocal(actor.sword.getWorldPosition(new Vector3()));
    if(!drawn) expect(end.distanceTo(new Vector3(0,0,-.112))).toBeLessThan(.0001);
    return hand;
  };
  const rest=pose('Idle',0,false);
  for(const [a,p] of [['Draw',0],['Sheathe',1]]) expect(pose(a,p,false).distanceTo(rest)).toBeLessThan(.001);
  for(const gait of ['Walk','Run']){
    const samples=[0,.25,.5,.75].map(p=>pose(gait,p,false).z);
    expect(Math.max(...samples)-Math.min(...samples)).toBeGreaterThan(.2);
  }
  actor.destroy();
});

test.each(['v4','v5'])('%s 持剑走路保留空手上臂摆幅，腕和剑尖留在衣摆外，动作交接不跳剑',async revision=>{
  const actor=await candidate('hero',revision);
  const pos=name=>actor.root.getObjectByName(name).getWorldPosition(new Vector3());
  const tip=()=>actor.sword.localToWorld(new Vector3(0,0,.74));
  for(let i=0;i<=100;i++){
    actor.sample('Walk',i/100,false);
    const elbow=pos('RightForeArm');
    actor.sample('Walk',i/100,true);
    expect(pos('RightForeArm').distanceTo(elbow)).toBeLessThan(.005);
    const hip=pos('Hips');
    expect(pos('RightHand').x-hip.x).toBeLessThan(-.18);
    expect(tip().x-hip.x).toBeLessThan(-.38);
  }
  actor.sample('Idle',0);
  const rest=tip();
  for(const [motion,p] of [['Draw',1],['Sheathe',0],['Attack',0],['Attack',1]]){
    actor.sample(motion,p);
    expect(tip().distanceTo(rest),motion).toBeLessThan(.025);
  }
  actor.destroy();
});

test('V5 跑步时剑尖始终向后下垂，右手能摆到髋后，左指随步态收拢',async()=>{
  const actor=await candidate('hero','v5');
  const finger=actor.root.getObjectByName('LeftIndex');
  const rest=finger.quaternion.clone();
  let rear=0,front=0,curl=0;
  for(let i=0;i<=100;i++){
    actor.sample('Run',i/100);
    const blade=actor.sword.localToWorld(new Vector3(0,0,.74));
    expect(blade.z).toBeLessThan(-.30);
    expect(blade.y).toBeGreaterThan(.38);
    expect(blade.y).toBeLessThan(actor.sword.position.y-.25);
    rear=Math.min(rear,actor.sword.position.z);
    front=Math.max(front,actor.sword.position.z);
    curl=Math.max(curl,rest.angleTo(finger.quaternion));
  }
  expect(rear).toBeLessThan(-.08);
  expect(front).toBeLessThan(.30);
  expect(curl).toBeGreaterThan(.2);
  actor.destroy();
});

test('V5 在不同落脚相位走转跑、急停再横斩，握点和剑尖连续',async()=>{
  const actor=await candidate('hero','v5');
  for(let i=0;i<18;i++){
    const state=rehearsalGait();
    let last;
    for(let frame=0;frame<=55;frame++){
      state.advance(1/60,frame<38,frame>=18 && frame<38);
      if(frame===55) actor.sample('Attack',0);
      else actor.sample('Walk',i/18,true,state.stride,0,state.runWeight);
      const tip=actor.sword.localToWorld(new Vector3(0,0,.74));
      if(last)expect(tip.distanceTo(last),`相位 ${i}，帧 ${frame}`).toBeLessThan(.17);
      expect(actor.grip.getWorldPosition(new Vector3()).distanceTo(actor.sword.position)).toBeLessThan(.0001);
      last=tip;
    }
  }
  actor.destroy();
});
