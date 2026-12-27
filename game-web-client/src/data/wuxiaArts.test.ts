import { describe, expect, it } from 'vitest';
import { PRESET_CHARACTER_RECIPES } from './characterModular';
import {
  checkArtRoleCompatibility,
  cloneWuxiaArt,
  validateWuxiaArt,
  VFX_PRESETS,
  WUXIA_ARTS,
} from './wuxiaArts';

describe('wuxiaArts 武学配方与五段式 VFX 预设校验', () => {
  it('全部已登记武学与招式通过轨道引用与节拍顺序校验', () => {
    const arts = Object.values(WUXIA_ARTS);
    expect(arts.length).toBeGreaterThanOrEqual(3);
    for (const art of arts) {
      expect(validateWuxiaArt(art)).toEqual([]);
    }
  });

  it('校验角色武器族与武学兼容性（持刀守卫不可直接匹配流云剑法）', () => {
    const qingshan = PRESET_CHARACTER_RECIPES.find((r) => r.id === 'qingshan_swordsman')!;
    const guard = PRESET_CHARACTER_RECIPES.find((r) => r.id === 'city_guard')!;
    const villager = PRESET_CHARACTER_RECIPES.find((r) => r.id === 'town_villager')!;

    expect(checkArtRoleCompatibility(WUXIA_ARTS.art_liuyun_sword, qingshan).compatible).toBe(true);
    expect(checkArtRoleCompatibility(WUXIA_ARTS.art_liuyun_sword, guard).compatible).toBe(false);
    expect(checkArtRoleCompatibility(WUXIA_ARTS.art_yanling_saber, guard).compatible).toBe(true);
    expect(checkArtRoleCompatibility(WUXIA_ARTS.art_jianghu_bodywork, villager).compatible).toBe(true);
  });

  it('拦截非法的起光/接触/取消窗口相位顺序', () => {
    const broken = cloneWuxiaArt(WUXIA_ARTS.art_liuyun_sword);
    broken.moves[0].cancelWindowStart = 0.2;
    broken.moves[0].contactPhase = 0.5;
    expect(validateWuxiaArt(broken).length).toBeGreaterThan(0);
  });

  it('低档画质关闭连续拖尾与月牙波但保留接触火花', () => {
    for (const preset of Object.values(VFX_PRESETS)) {
      expect(preset.qualityPolicy.low.trail).toBe(false);
      expect(preset.qualityPolicy.low.wave).toBe(false);
      expect(preset.qualityPolicy.low.sparkScale).toBeGreaterThan(0);
      expect(preset.qualityPolicy.high.trail).toBe(true);
    }
  });
});
