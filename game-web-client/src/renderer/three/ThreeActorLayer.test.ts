import { describe, expect, it } from 'vitest';
import { mapVelocityToYaw } from './ThreeActorLayer';

describe('ThreeActorLayer mapVelocityToYaw', () => {
  it('将屏幕位移准确映射为 3D 角色 360° 朝向角', () => {
    expect(mapVelocityToYaw(0, 10, 0)).toBeCloseTo(0, 4); // 朝下（正面）
    expect(mapVelocityToYaw(10, 0, 0)).toBeCloseTo(Math.PI * 0.5, 4); // 朝右
    expect(mapVelocityToYaw(-10, 0, 0)).toBeCloseTo(-Math.PI * 0.5, 4); // 朝左
    expect(Math.abs(mapVelocityToYaw(0, -10, 0))).toBeCloseTo(Math.PI, 4); // 朝上（背面）
    expect(mapVelocityToYaw(0, 0, 1.23)).toBeCloseTo(1.23, 4); // 静止保持原朝向
  });
});
