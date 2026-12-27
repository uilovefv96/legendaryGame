import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { courtMotion } from '../renderer/three/courtHero';

test('A01 导出后走停和演武时握点不脱手，实网格剑尖离地且能挥过身前', async () => {
  const bytes = readFileSync('visual-a01/props/swordsman.glb');
  const model = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const sample = courtMotion(model);
  const { scene } = model;
  const grip = scene.getObjectByName('SwordGrip');
  const hand = scene.getObjectByName('RightHand');
  expect(grip.parent).toBe(hand);
  const palm = grip.position.clone();
  const meshes = [];
  scene.traverse(node => { if (node.isSkinnedMesh) meshes.push(node); });
  // 取静止模型最前端的真实顶点，避免只测骨骼而漏掉剑刃蒙皮或轴向错误。
  let blade, tip, maxZ = 0;
  for (const mesh of meshes) {
    const positions = mesh.geometry.attributes.position;
    for (let i=0; i<positions.count; i++) {
      if (positions.getZ(i) > maxZ) {
        maxZ = positions.getZ(i); blade = mesh; tip = i;
      }
    }
  }
  const sweep = [];
  for (const action of ['idle','walk','attack']) {
    for (let i=0; i<=48; i++) {
      const p = i/48;
      scene.rotation.y = p*Math.PI*2;
      sample(2*p,1.16*p,Number(action==='walk'),action==='attack'?p:0);
      scene.updateMatrixWorld(true);
      const center = grip.getWorldPosition(new Vector3());
      const point = blade.localToWorld(blade.getVertexPosition(tip,new Vector3()));
      expect(hand.localToWorld(palm.clone()).distanceTo(center)).toBeLessThan(.0001);
      expect(point.distanceTo(center)).toBeCloseTo(.92,3);
      expect(point.y).toBeGreaterThan(.1);
      if (action==='attack') sweep.push(scene.worldToLocal(point).x);
    }
  }
  expect(Math.min(...sweep)).toBeLessThan(-1);
  expect(Math.max(...sweep)).toBeGreaterThan(.65);
});
