import { describe, expect, it } from 'vitest';
import { getGraphicsQualityProfile, GRAPHICS_QUALITY_ORDER } from './graphicsQuality';
import {
  computeSnowyAtmosphereLighting,
  computeTimeOfDayLighting,
  sampleLanternWarmth,
  type WorldLanternSource,
} from './worldAtmosphere';

describe('古风大世界动态氛围与四档画质预设', () => {
  it('白昼 → 暮色 → 夜间三段时辰光照单调平滑过渡，灯笼暖光在白昼关闭、夜间全亮', () => {
    const day = computeTimeOfDayLighting(0);
    const dusk = computeTimeOfDayLighting(1);
    const night = computeTimeOfDayLighting(2);

    expect(day.sunIntensity).toBeGreaterThan(dusk.sunIntensity);
    expect(dusk.sunIntensity).toBeGreaterThan(night.sunIntensity);
    expect(day.lanternFactor).toBe(0);
    expect(dusk.lanternFactor).toBeGreaterThan(0.5);
    expect(night.lanternFactor).toBe(1);
  });

  it('积雪氛围光照在白昼与水色呈现清冷调，并在夜间保留灯笼暖光对比', () => {
    const clearDay = computeTimeOfDayLighting(0);
    const snowyDay = computeSnowyAtmosphereLighting(0, 1);
    const clearNight = computeTimeOfDayLighting(2);
    const snowyNight = computeSnowyAtmosphereLighting(2, 1);

    expect(computeSnowyAtmosphereLighting(0, 0)).toEqual(clearDay);
    expect(snowyDay.ambientTint[2]).toBeGreaterThan(snowyDay.ambientTint[0]);
    expect(snowyDay.waterTint[2]).toBeGreaterThan(clearDay.waterTint[2]);
    expect(snowyDay.skyIntensity).toBeGreaterThan(clearDay.skyIntensity);

    expect(snowyNight.lanternFactor).toBe(1);
    expect(snowyNight.lanternFactor).toBeGreaterThanOrEqual(clearNight.lanternFactor);
    expect(snowyNight.ambientTint[2]).toBeGreaterThan(snowyNight.ambientTint[0]);
  });

  it('夜间靠近灯笼获得暖光补光，远离、白昼或隔墙时为零', () => {
    const lanterns: WorldLanternSource[] = [
      { id: 'l1', x: 860, y: 480, radiusPx: 200, intensity: 0.9 },
    ];
    expect(sampleLanternWarmth(860, 480, lanterns, 0)).toBe(0);
    expect(sampleLanternWarmth(860, 480, lanterns, 1)).toBeGreaterThan(0.3);
    expect(sampleLanternWarmth(960, 480, lanterns, 1)).toBeLessThan(sampleLanternWarmth(860, 480, lanterns, 1));
    expect(sampleLanternWarmth(1300, 480, lanterns, 1)).toBe(0);
    // 隔墙不串光：阻挡射线检测返回 false 时暖光归零
    expect(sampleLanternWarmth(860, 480, lanterns, 1, () => false)).toBe(0);
  });

  it('四档画质预设从低到高单调递增像素比、粒子数与缓存容量', () => {
    expect(GRAPHICS_QUALITY_ORDER).toEqual(['low', 'medium', 'high', 'ultra']);
    const profiles = GRAPHICS_QUALITY_ORDER.map(getGraphicsQualityProfile);
    for (let i = 1; i < profiles.length; i++) {
      expect(profiles[i].maxPixelRatio).toBeGreaterThan(profiles[i - 1].maxPixelRatio);
      expect(profiles[i].moteCount).toBeGreaterThan(profiles[i - 1].moteCount);
      expect(profiles[i].maxCachedChunks).toBeGreaterThanOrEqual(profiles[i - 1].maxCachedChunks);
    }
    expect(profiles[0].enableWaterShader).toBe(false);
    expect(profiles[3].chunkLod).toBe('high');
  });
});
