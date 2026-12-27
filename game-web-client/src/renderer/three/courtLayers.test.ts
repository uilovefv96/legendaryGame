import { describe, expect, it } from 'vitest';
import { advance, allowed, clearPath, route } from '../../state/courtNavigation';
import {
  computeActorLightTint,
  CROWD_PATROL_SPECS,
  V02_SHADE_SPOT,
  V02_SUN_SPOT,
} from './courtCrowd';
import { sampleLightFromBuffer } from './courtLayers';

describe('A01 地图多角色独立受光与巡逻路线', () => {
  it('按脚点坐标独立采样光照缓冲，边缘坐标自动防越界', () => {
    const imgW = 10;
    const imgH = 10;
    const data = new Uint8ClampedArray(imgW * imgH * 4);
    // 左半区为强日照（220），右半区为深暗门洞（60）
    for (let y = 0; y < imgH; y++) {
      for (let x = 0; x < imgW; x++) {
        const idx = (y * imgW + x) * 4;
        const val = x < 5 ? 220 : 60;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }

    const sunLight = sampleLightFromBuffer(data, imgW, imgH, 200, 360, 1440, 720);
    const shadeLight = sampleLightFromBuffer(data, imgW, imgH, 1200, 360, 1440, 720);
    expect(sunLight).toBeGreaterThan(0.9);
    expect(shadeLight).toBeLessThan(0.05);

    // 越界坐标不得返回 NaN
    const edgeLow = sampleLightFromBuffer(data, imgW, imgH, -50, -50, 1440, 720);
    const edgeHigh = sampleLightFromBuffer(data, imgW, imgH, 2000, 1200, 1440, 720);
    expect(Number.isNaN(edgeLow)).toBe(false);
    expect(Number.isNaN(edgeHigh)).toBe(false);
  });

  it('独立受光色温调制在暗部保留细节且不产生死黑，脚影随光照自然增减', () => {
    const shade = computeActorLightTint(0);
    const sun = computeActorLightTint(1);
    expect(shade.r).toBeGreaterThan(0.4);
    expect(shade.b).toBeGreaterThan(shade.r); // 暗部略带冷青环境光
    expect(sun.r).toBeCloseTo(1, 5);
    expect(sun.g).toBeCloseTo(1, 5);
    expect(sun.b).toBeCloseTo(1, 5);
    expect(sun.shadowOpacity).toBeGreaterThan(shade.shadowOpacity);
  });

  it('V02 站位与守卫/行人巡逻路线全部合法且不穿石狮与墙体', () => {
    expect(allowed(V02_SUN_SPOT)).toBe(true);
    expect(allowed(V02_SHADE_SPOT)).toBe(true);

    for (const spec of CROWD_PATROL_SPECS) {
      for (let i = 0; i < spec.waypoints.length; i++) {
        const from = spec.waypoints[i];
        const to = spec.waypoints[(i + 1) % spec.waypoints.length];
        expect(allowed(from), `${spec.id} 起点合法`).toBe(true);
        const path = route(from, to);
        expect(path.length, `${spec.id} 路点连通`).toBeGreaterThan(0);

        let cur = { ...from };
        for (let step = 0; path.length && step < 400; step++) {
          const next = advance(cur, path, 0, 0, 0.05);
          expect(allowed(next), `${spec.id} 不越界`).toBe(true);
          expect(clearPath(cur, next), `${spec.id} 不穿墙`).toBe(true);
          cur = next;
        }
        expect(cur).toEqual(to);
      }
    }
  });
});
