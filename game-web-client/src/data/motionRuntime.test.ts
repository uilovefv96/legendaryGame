import { describe, expect, it } from 'vitest';
import { canCancelMotion, getWorldMotionCue, isMotionContactPhase } from './motionRuntime';

describe('共享动作运行合同', () => {
  it('连击三式使用独立 motionId，并保留同一武器族与剑刃采样边界', () => {
    const first = getWorldMotionCue('combo', 1);
    const second = getWorldMotionCue('combo', 2);
    const third = getWorldMotionCue('combo', 3);
    expect(new Set([first.motionId, second.motionId, third.motionId]).size).toBe(3);
    expect([first, second, third].every((cue) => cue.weaponFamily === 'one-hand-sword')).toBe(true);
    expect(third.rootReference).toBe('world-authoritative');
  });

  it('动作接触和取消窗口由合同统一判断，越界步骤稳定回退', () => {
    const cue = getWorldMotionCue('combo', 99);
    expect(cue.moveId).toBe('huifeng');
    expect(isMotionContactPhase(cue, cue.contactPhase - .01)).toBe(false);
    expect(isMotionContactPhase(cue, cue.contactPhase)).toBe(true);
    expect(canCancelMotion(cue, cue.cancelWindowStart - .01)).toBe(false);
    expect(canCancelMotion(cue, cue.cancelWindowStart)).toBe(true);
  });
});
