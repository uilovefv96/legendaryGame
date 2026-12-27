import { expect, test } from 'vitest';
import * as T from 'three';
import { createQingfeng } from '../renderer/three/qingfeng';
import { swordsman } from '../data/qingshan';

test('青锋剑归鞘时双刃截面穿过内唇，鞘尾覆盖剑尖',()=>{
  const {sword,sheath}=createQingfeng();
  const blade=sword.getObjectByName('Tip') as T.Mesh;
  const chape=sheath.getObjectByName('Chape') as T.Mesh;
  const points=(mesh:T.Mesh)=>{
    const a=mesh.geometry.attributes.position;
    return Array.from({length:a.count},(_,i)=>new T.Vector3().fromBufferAttribute(a,i));
  };
  const steel=points(blade), copper=points(chape);
  const apex=Math.max(...steel.map(v=>v.z));
  expect(apex).toBeCloseTo(swordsman.tip,5);
  expect(Math.max(...copper.map(v=>v.z))).toBeGreaterThan(apex-swordsman.guard);
  // 以真实内唇的所有边作半平面检查，不用包围盒近似横截面。
  const lip=copper.filter(v=>Math.abs(v.z-.001)<1e-5);
  const angles=new Map(lip.map(p=>[Math.atan2(p.y,p.x),p]));
  const ring=[...angles.entries()].sort(([a],[b])=>a-b).map(([,p])=>p);
  expect(ring.length).toBeGreaterThan(4);
  for(let i=0;i<ring.length;i++) {
    const a=ring[i],b=ring[(i+1)%ring.length];
    const inward=new T.Vector3(a.y-b.y,b.x-a.x,0).normalize();
    const clearance=Math.min(...steel.map(p=>inward.dot(p)-inward.dot(a)));
    expect(clearance).toBeGreaterThan(.001);
  }
});

test('旋转剑鞘时两条皮带仍挂在腰上，剑穗在刃轴倒置时也朝下，单帧可重放',()=>{
  const {sword,sheath,update}=createQingfeng();
  const tassel=sword.getObjectByName('Tassel')!;
  const straps=[0,1].map(i=>sheath.getObjectByName(`Suspension${i}`)!);
  const end=(o:T.Object3D)=>o.localToWorld(new T.Vector3(0,0,1));
  const waist=straps.map(end);
  const down=new T.Vector3(0,-1,0);
  for(let i=0;i<=20;i++) {
    const p=i/20;
    sword.rotation.set(2*Math.PI*p,Math.PI*p,0);
    sheath.rotation.set(1.2*p,-2*p,.25);
    update('Run',p);
    const motion=tassel.quaternion.clone();
    update('Idle',.5);
    update('Run',p);
    expect(motion.angleTo(tassel.quaternion)).toBeLessThan(1e-6);
    expect(tassel.getWorldDirection(new T.Vector3()).dot(down)).toBeGreaterThan(.7);
    straps.forEach((o,j)=>expect(end(o).distanceTo(waist[j])).toBeLessThan(.0001));
  }
});
