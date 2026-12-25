import { describe, expect, it } from 'vitest';
import { createBossTelegraph, isPointInTelegraph } from '../state/previewSandbox';
import { pickAnimFrameIndex, resolveActorAnimState } from './spriteSheet';

describe('spriteSheet & bossTelegraph', () => {
  it('按攻击 > 奔跑/御剑 > 待机优先级解析角色动画状态', () => {
    expect(resolveActorAnimState({ isMoving: false, isFlying: false, attackAgeMs: null })).toBe('idle');
    expect(resolveActorAnimState({ isMoving: true, isFlying: false, attackAgeMs: null })).toBe('run');
    expect(resolveActorAnimState({ isMoving: false, isFlying: true, attackAgeMs: null })).toBe('run');
    expect(resolveActorAnimState({ isMoving: true, isFlying: false, attackAgeMs: 60 })).toBe('attack');
    expect(resolveActorAnimState({ isMoving: false, isFlying: false, attackAgeMs: 250 })).toBe('idle');
  });

  it('攻击动画按 0~210ms 精确映射 4 个关键帧', () => {
    expect(pickAnimFrameIndex('attack', 0, 10, 4)).toBe(0);
    expect(pickAnimFrameIndex('attack', 0, 70, 4)).toBe(1);
    expect(pickAnimFrameIndex('attack', 0, 130, 4)).toBe(2);
    expect(pickAnimFrameIndex('attack', 0, 195, 4)).toBe(3);
  });

  it('BOSS 红圈预警准确判定圈内命中与圈外闪避', () => {
    const boss = { monsterId: 'boss-xuanshuang', x: 3.5, y: 2.2, health: 180, maxHealth: 180 };
    const tg = createBossTelegraph(1, boss, { x: 2.0, y: 2.0 }, 1000, 'slash');
    expect(isPointInTelegraph({ x: 2.2, y: 2.1 }, tg)).toBe(true);
    expect(isPointInTelegraph({ x: 4.5, y: 4.5 }, tg)).toBe(false);
  });
});
