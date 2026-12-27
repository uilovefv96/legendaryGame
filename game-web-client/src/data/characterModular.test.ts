import { describe, expect, it } from 'vitest';
import {
  cloneCharacterRecipe,
  findRecipesUsingPart,
  MODULAR_MANIFEST,
  PRESET_CHARACTER_RECIPES,
  validateCharacterRecipe,
} from './characterModular';

describe('characterModular 模块化角色契约与五套配方', () => {
  it('五套预设角色均通过契约校验与 1.8MB / 32000 面红线', () => {
    expect(PRESET_CHARACTER_RECIPES.length).toBe(5);
    expect(MODULAR_MANIFEST.boneCount).toBe(53);
    for (const recipe of PRESET_CHARACTER_RECIPES) {
      const res = validateCharacterRecipe(recipe);
      expect(res.ok, `${recipe.id}: ${res.errors.join('; ')}`).toBe(true);
      expect(res.totalBytes).toBeLessThanOrEqual(1_800_000);
      expect(res.totalTriangles).toBeLessThanOrEqual(32_000);
    }
  });

  it('拦截缺素体、槽位错配、骨架不符与刀剑/鞘不匹配组合', () => {
    const base = cloneCharacterRecipe(PRESET_CHARACTER_RECIPES[0]);

    const noBody = cloneCharacterRecipe(base);
    noBody.slots.body = null;
    expect(validateCharacterRecipe(noBody).ok).toBe(false);

    const wrongSlot = cloneCharacterRecipe(base);
    wrongSlot.slots.hat = 'weapon_straight_sword';
    expect(validateCharacterRecipe(wrongSlot).ok).toBe(false);

    const wrongRig = cloneCharacterRecipe(base);
    wrongRig.rigPreset = 'legacy_17';
    expect(validateCharacterRecipe(wrongRig).ok).toBe(false);

    const mismatchSheath = cloneCharacterRecipe(base);
    mismatchSheath.slots.sheath = 'sheath_saber';
    const mismatchRes = validateCharacterRecipe(mismatchSheath);
    expect(mismatchRes.ok).toBe(false);
    expect(mismatchRes.errors.some((e) => e.includes('刀剑与鞘不匹配'))).toBe(true);
  });

  it('戴斗笠或铁盔时自动遮盖 hair 槽位，且部件反查准确', () => {
    const guard = PRESET_CHARACTER_RECIPES.find((r) => r.id === 'city_guard')!;
    expect(validateCharacterRecipe(guard).occludedSlots).toContain('hair');
    expect(findRecipesUsingPart('body_male_01')).toHaveLength(5);
    expect(findRecipesUsingPart('hat_bamboo_douli')).toEqual(['road_bandit', 'town_villager']);
  });
});
