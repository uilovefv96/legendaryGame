import { describe, expect, it } from 'vitest';
import { GameFeelController } from '../renderer/feel';

describe('GameFeelController', () => {
  it('freezes visual scaledDt during hitstop while still decaying camera shake back to zero', () => {
    const feel = new GameFeelController();
    feel.trigger('medium');

    const duringFreeze = feel.step(0.016);
    expect(duringFreeze.scaledDt).toBe(0);
    expect(Math.hypot(duringFreeze.offsetX, duringFreeze.offsetY)).toBeGreaterThan(0);

    // 推进足够长时间后，震屏、微缩放与闪白必须完全归零，视觉步长恢复正常
    let finalStep = duringFreeze;
    for (let i = 0; i < 60; i++) {
      finalStep = feel.step(0.016);
    }
    expect(finalStep.scaledDt).toBeCloseTo(0.016, 5);
    expect(finalStep.offsetX).toBe(0);
    expect(finalStep.offsetY).toBe(0);
    expect(finalStep.zoomBoost).toBe(0);
    expect(finalStep.flashAlpha).toBe(0);
  });

  it('applies brief slow-motion and zoom boost after kill hitstop ends', () => {
    const feel = new GameFeelController();
    feel.trigger('kill');

    // 先度过 75ms 顿帧
    for (let i = 0; i < 6; i++) {
      feel.step(0.016);
    }
    const slowMoStep = feel.step(0.016);
    expect(slowMoStep.scaledDt).toBeGreaterThan(0);
    expect(slowMoStep.scaledDt).toBeLessThan(0.016);
    expect(slowMoStep.zoomBoost).toBeGreaterThan(0);

    feel.reset();
    const afterReset = feel.step(0.016);
    expect(afterReset.scaledDt).toBeCloseTo(0.016, 5);
    expect(afterReset.offsetX).toBe(0);
    expect(afterReset.zoomBoost).toBe(0);
  });
});
