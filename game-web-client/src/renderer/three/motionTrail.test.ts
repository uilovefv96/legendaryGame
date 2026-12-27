import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildTrailRibbon, sampleGripTip, shouldRenderMotionTrail, type MotionTrailPoint } from './motionTrail';

describe('共享剑刃轨迹采样', () => {
  it('从剑挂点读取握柄与剑尖，不写回角色根节点', () => {
    const root = new THREE.Group();
    const sword = new THREE.Group();
    sword.position.set(2, 3, 4);
    root.add(sword);
    const sample = sampleGripTip(sword, 5);
    expect(sample.grip.toArray()).toEqual([2, 3, 4]);
    expect(sample.tip.toArray()).toEqual([2, 3, 9]);
    expect(root.position.toArray()).toEqual([0, 0, 0]);
  });

  it('短轨迹不足两个样本时不生成面片，足够样本时生成四点带状段', () => {
    const point = (x: number, age: number): MotionTrailPoint => ({
      grip: new THREE.Vector3(x, 0, 0),
      tip: new THREE.Vector3(x, 0, 1),
      age,
    });
    expect(buildTrailRibbon([point(0, 0)], .2)).toHaveLength(0);
    expect(buildTrailRibbon([point(0, 0), point(1, .2), point(2, .6)], .2)).toHaveLength(24);
  });

  it('低档关闭连续轨迹，中档及以上保留轨迹表现', () => {
    expect(shouldRenderMotionTrail('low')).toBe(false);
    expect(shouldRenderMotionTrail('medium')).toBe(true);
    expect(shouldRenderMotionTrail('high')).toBe(true);
    expect(shouldRenderMotionTrail('ultra')).toBe(true);
  });
});
