import { describe, expect, it } from 'vitest';
import { computeWalkTimeScale, mapVelocityToYaw } from './ThreeActorLayer';

describe('ThreeActorLayer 朝向与零滑步步频同步', () => {
  it('将屏幕位移准确映射为 3D 角色 360° 朝向角', () => {
    expect(mapVelocityToYaw(0, 10, 0)).toBeCloseTo(0, 4); // 朝下（正面）
    expect(mapVelocityToYaw(10, 0, 0)).toBeCloseTo(Math.PI * 0.5, 4); // 朝右
    expect(mapVelocityToYaw(-10, 0, 0)).toBeCloseTo(-Math.PI * 0.5, 4); // 朝左
    expect(Math.abs(mapVelocityToYaw(0, -10, 0))).toBeCloseTo(Math.PI, 4); // 朝上（背面）
    expect(mapVelocityToYaw(0, 0, 1.23)).toBeCloseTo(1.23, 4); // 静止保持原朝向
  });

  it('按屏幕像素移速与角色身高动态调整走路倍速，横向移速快时倍速高于纵向', () => {
    const horiz = computeWalkTimeScale(140, 76, 1.0);
    const vert = computeWalkTimeScale(78, 76, 1.0);
    expect(horiz).toBeGreaterThan(vert);
    expect(computeWalkTimeScale(10, 76, 1.0)).toBe(0.75);
    expect(computeWalkTimeScale(900, 76, 1.0)).toBe(2.45);
  });
});
