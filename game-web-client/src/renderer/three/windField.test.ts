import { describe, expect, it } from 'vitest';
import { DEFAULT_WIND_CONFIG, sampleWindField, type LocalWindZone } from './windField';

describe('共享行波风场（P1 环境风动交接）', () => {
  it('关闭或降档为 off 时返回零摆动，保持根部与挂点完全静止', () => {
    const offSample = sampleWindField(860, 480, 3.2, { ...DEFAULT_WIND_CONFIG, quality: 'off' });
    const disabledSample = sampleWindField(860, 480, 3.2, { ...DEFAULT_WIND_CONFIG, enabled: false });
    expect(offSample).toEqual({ fx: 0, fy: 0, gust: 0, sway: 0, effectiveStrength: 0 });
    expect(disabledSample).toEqual({ fx: 0, fy: 0, gust: 0, sway: 0, effectiveStrength: 0 });
  });

  it('行波阵风沿风向传播：迎风侧比背风侧更早到达阵风波峰', () => {
    const cfg = { ...DEFAULT_WIND_CONFIG, directionRad: 0, wavelengthPx: 400, waveSpeed: 1 };
    // 沿 +X 方向，x=0 为迎风侧，x=100 为背风侧（落后 1/4 周期 = 0.25s）
    let peakTimeUpwind = 0;
    let peakValUpwind = -Infinity;
    let peakTimeDownwind = 0;
    let peakValDownwind = -Infinity;

    for (let i = 0; i <= 100; i++) {
      const t = i * 0.01;
      const up = sampleWindField(0, 0, t, cfg);
      const down = sampleWindField(100, 0, t, cfg);
      if (up.gust > peakValUpwind) {
        peakValUpwind = up.gust;
        peakTimeUpwind = t;
      }
      if (down.gust > peakValDownwind) {
        peakValDownwind = down.gust;
        peakTimeDownwind = t;
      }
    }

    // 迎风侧在 t≈0.75 达峰前先于背风侧，或在周期内领先约 0.25s
    const lag = (peakTimeDownwind - peakTimeUpwind + 1) % 1;
    expect(lag).toBeGreaterThan(0.2);
    expect(lag).toBeLessThan(0.3);
  });

  it('同位置不同叶簇分组相位差错开且局部风区平滑增强', () => {
    const g1 = sampleWindField(1200, 1500, 1.4, DEFAULT_WIND_CONFIG, [], 0, 1);
    const g2 = sampleWindField(1200, 1500, 1.4, DEFAULT_WIND_CONFIG, [], 1.8, 1);
    expect(g1.sway).not.toBeCloseTo(g2.sway, 3);

    const zones: LocalWindZone[] = [{ id: 'w1', x: 1200, y: 1500, radiusPx: 260, intensity: 0.9 }];
    const inside = sampleWindField(1200, 1500, 1.4, DEFAULT_WIND_CONFIG, zones);
    const outside = sampleWindField(1600, 1500, 1.4, DEFAULT_WIND_CONFIG, zones);
    expect(inside.effectiveStrength).toBeGreaterThan(outside.effectiveStrength);
  });
});
