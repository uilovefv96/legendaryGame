import type { ActorRigTheme, WuxiaAppearance } from '../renderer/three/wuxiaRig';

/** 同一套 WuxiaRig 的外观配方。配方只改变材质、挂件开关和武器配置，不复制骨架。 */
export interface RoleAppearanceRecipe {
  id: string;
  label: string;
  theme: ActorRigTheme;
  appearance: WuxiaAppearance;
}

export const ROLE_APPEARANCE_RECIPES = {
  qingshanHero: {
    id: 'qingshan-hero-v5',
    label: '青衫剑客',
    theme: 'hero',
    appearance: { robeDark: 0x2c4e63, robeLight: 0xe6eff4, sash: 0xd8b16a, hasCape: true, hasHat: false, hasWeapon: true, hasSplitRobe: true },
  },
  cityGuard: {
    id: 'city-guard-sword-v1',
    label: '城门守卫',
    theme: 'ally',
    appearance: { robeDark: 0x344b58, robeLight: 0xcbd4d4, sash: 0x9b7545, hasCape: false, hasHat: true, hasWeapon: true, hasSplitRobe: true },
  },
  bridgeBandit: {
    id: 'bridge-bandit-sword-v1',
    label: '竹溪山贼',
    theme: 'enemy',
    appearance: { robeDark: 0x5a2630, robeLight: 0x8d403e, sash: 0xb27b43, hasCape: false, hasHat: true, hasWeapon: true, hasSplitRobe: true },
  },
  woodsScout: {
    id: 'woods-scout-sword-v1',
    label: '寒林哨探',
    theme: 'enemy',
    appearance: { robeDark: 0x3c4144, robeLight: 0x69706e, sash: 0x8e6f43, hasCape: false, hasHat: false, hasWeapon: true, hasSplitRobe: true },
  },
} as const satisfies Record<string, RoleAppearanceRecipe>;

export type RoleAppearanceId = keyof typeof ROLE_APPEARANCE_RECIPES;

export function getEnemyAppearanceRecipe(enemyId: string): RoleAppearanceRecipe {
  if (enemyId.includes('woods')) return ROLE_APPEARANCE_RECIPES.woodsScout;
  return ROLE_APPEARANCE_RECIPES.bridgeBandit;
}
