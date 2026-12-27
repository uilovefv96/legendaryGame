import { describe, expect, it } from 'vitest';
import { getEnemyAppearanceRecipe, ROLE_APPEARANCE_RECIPES } from './roleAppearance';

describe('同骨架角色外观配方', () => {
  it('守卫和山贼只替换配方，不改变角色主题与武器兼容要求', () => {
    const guard = ROLE_APPEARANCE_RECIPES.cityGuard;
    const bandit = ROLE_APPEARANCE_RECIPES.bridgeBandit;
    expect(guard.id).not.toBe(bandit.id);
    expect(guard.appearance.hasWeapon).toBe(true);
    expect(bandit.appearance.hasWeapon).toBe(true);
    expect(guard.appearance.hasSplitRobe).toBe(true);
    expect(bandit.appearance.hasSplitRobe).toBe(true);
  });

  it('按敌人数据选择外观配方，未知敌人稳定回退桥边山贼', () => {
    expect(getEnemyAppearanceRecipe('bandit-bridge-south-1').id).toBe('bridge-bandit-sword-v1');
    expect(getEnemyAppearanceRecipe('bandit-woods-1').id).toBe('woods-scout-sword-v1');
    expect(getEnemyAppearanceRecipe('unknown').id).toBe('bridge-bandit-sword-v1');
  });
});
