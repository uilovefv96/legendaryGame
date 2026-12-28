import { describe, expect, it } from 'vitest';
import {
  ALL_PRESET_CHARACTER_RECIPES,
  FEMALE_PRESET_CHARACTER_RECIPES,
  MODULAR_ASSETS_BASE_URLS,
  MODULAR_MANIFESTS,
  cloneCharacterRecipe,
  getModularAssetsBaseUrl,
  getModularManifest,
  getModularPartUrl,
  listPartsForBodyAndSlot,
  validateModularRecipe,
} from './modularCatalog';

interface NodeFs {
  existsSync(path: string): boolean;
  readFileSync(path: string): Uint8Array;
}

interface NodePath {
  resolve(...paths: string[]): string;
}

interface NodeUrl {
  fileURLToPath(url: string | URL): string;
}

interface NodeCrypto {
  createHash(alg: string): {
    update(data: Uint8Array): { digest(enc: 'hex'): string };
  };
}

async function importNodeBuiltin<T>(specifier: string): Promise<T> {
  return (await import(/* @vite-ignore */ specifier)) as T;
}

describe('modularCatalog 多素体目录与跨清单挂件解析', () => {
  it('modular-female-01 清单真实 GLB 存在、带 glTF 魔数且 SHA-256 与体积预算一致', async () => {
    const [{ existsSync, readFileSync }, { resolve }, { fileURLToPath }, { createHash }] = await Promise.all([
      importNodeBuiltin<NodeFs>('node:fs'),
      importNodeBuiltin<NodePath>('node:path'),
      importNodeBuiltin<NodeUrl>('node:url'),
      importNodeBuiltin<NodeCrypto>('node:crypto'),
    ]);
    const webRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));

    const femaleManifest = getModularManifest('female_01');
    expect(femaleManifest.bodyPreset).toBe('female_01');
    expect(femaleManifest.boneCount).toBe(53);
    expect(getModularManifest('male_01').boneCount).toBe(53);
    expect(getModularAssetsBaseUrl('female_01')).toBe('/visual-a01/modular-female-01/');
    expect(MODULAR_ASSETS_BASE_URLS.male_01).toBe('/visual-a01/modular-male-01/');

    const femaleDir = resolve(webRoot, 'visual-a01/modular-female-01');
    const entries = Object.values(femaleManifest.parts);
    expect(entries.length).toBeGreaterThanOrEqual(8);

    const decoder = new TextDecoder('ascii');
    for (const entry of entries) {
      const glbPath = resolve(femaleDir, entry.file);
      expect(existsSync(glbPath), `缺少女性模块化 GLB: ${glbPath}`).toBe(true);
      const buf = readFileSync(glbPath);
      expect(decoder.decode(buf.subarray(0, 4))).toBe('glTF');
      expect(buf.byteLength).toBe(entry.bytes);
      const digest = createHash('sha256').update(buf).digest('hex');
      expect(digest).toBe(entry.sha256);
      const maxPartBytes = entry.kind === 'base' ? 1_800_000 : 600_000;
      expect(entry.bytes).toBeLessThanOrEqual(maxPartBytes);
    }
  });

  it('全部男性与女性预设配方均通过多素体校验且满足 1.8MB / 32000 面红线', () => {
    expect(FEMALE_PRESET_CHARACTER_RECIPES.length).toBeGreaterThanOrEqual(2);
    // Wave 3 增加男侠 C3 候选；基础男性预设仍为 5 套，额外候选由 modularCatalog 显式追加。
    expect(ALL_PRESET_CHARACTER_RECIPES.length).toBe(6 + FEMALE_PRESET_CHARACTER_RECIPES.length);

    for (const recipe of ALL_PRESET_CHARACTER_RECIPES) {
      const res = validateModularRecipe(recipe);
      expect(res.ok, `${recipe.id}: ${res.errors.join('; ')}`).toBe(true);
      expect(res.totalBytes).toBeLessThanOrEqual(1_800_000);
      expect(res.totalTriangles).toBeLessThanOrEqual(32_000);
    }
  });

  it('支持 socket 挂件跨清单回退解析，同时严格隔离 base/skinned 蒙皮部件', () => {
    // 男性可使用女性目录中的混元直剑与剑鞘
    expect(getModularPartUrl('male_01', 'weapon_hunyuan_sword')).toBe(
      '/visual-a01/modular-female-01/parts/weapon_hunyuan_sword.glb'
    );
    expect(getModularPartUrl('male_01', 'sheath_hunyuan_sword')).toBe(
      '/visual-a01/modular-female-01/parts/sheath_hunyuan_sword.glb'
    );

    // 女性可使用男性目录中的青锋直剑与竹编斗笠
    expect(getModularPartUrl('female_01', 'weapon_straight_sword')).toBe(
      '/visual-a01/modular-male-01/parts/weapon_straight_sword.glb'
    );
    expect(getModularPartUrl('female_01', 'hat_bamboo_douli')).toBe(
      '/visual-a01/modular-male-01/parts/hat_bamboo_douli.glb'
    );

    // 蒙皮与素体部件严禁跨素体回退
    expect(getModularPartUrl('female_01', 'robe_qingshan_long')).toBeNull();
    expect(getModularPartUrl('male_01', 'robe_female_wuxia')).toBeNull();
    expect(getModularPartUrl('female_01', 'body_male_01')).toBeNull();

    // 跨清单组合配方校验通过并正确累计预算
    const maleWithHunyuan = cloneCharacterRecipe(
      ALL_PRESET_CHARACTER_RECIPES.find((r) => r.id === 'qingshan_swordsman')!
    );
    maleWithHunyuan.slots.weapon = 'weapon_hunyuan_sword';
    maleWithHunyuan.slots.sheath = 'sheath_hunyuan_sword';
    const maleRes = validateModularRecipe(maleWithHunyuan);
    expect(maleRes.ok, maleRes.errors.join('; ')).toBe(true);
    expect(maleRes.totalBytes).toBeGreaterThan(
      MODULAR_MANIFESTS.female_01.parts.weapon_hunyuan_sword.bytes
    );

    const femaleWithDouli = cloneCharacterRecipe(
      ALL_PRESET_CHARACTER_RECIPES.find((r) => r.id === 'female_swordsman')!
    );
    femaleWithDouli.slots.hat = 'hat_bamboo_douli';
    femaleWithDouli.slots.weapon = 'weapon_straight_sword';
    femaleWithDouli.slots.sheath = 'sheath_straight_sword';
    const femaleRes = validateModularRecipe(femaleWithDouli);
    expect(femaleRes.ok, femaleRes.errors.join('; ')).toBe(true);
    expect(femaleRes.occludedSlots).toContain('hair');
  });

  it('拦截素体与蒙皮/专属发型不匹配，并按素体过滤可用槽位列表', () => {
    const female = cloneCharacterRecipe(
      ALL_PRESET_CHARACTER_RECIPES.find((r) => r.id === 'female_swordsman')!
    );
    female.slots.robe = 'robe_qingshan_long';
    const badFemale = validateModularRecipe(female);
    expect(badFemale.ok).toBe(false);
    expect(badFemale.errors.some((e) => e.includes('素体不兼容'))).toBe(true);

    const male = cloneCharacterRecipe(
      ALL_PRESET_CHARACTER_RECIPES.find((r) => r.id === 'qingshan_swordsman')!
    );
    male.slots.boots = 'boots_female_cloth';
    const badMale = validateModularRecipe(male);
    expect(badMale.ok).toBe(false);
    expect(badMale.errors.some((e) => e.includes('素体不兼容'))).toBe(true);

    const femaleRobes = listPartsForBodyAndSlot('female_01', 'robe').map((p) => p.id);
    expect(femaleRobes).toEqual(['robe_female_wuxia', 'robe_female_town']);
    const femaleWeapons = listPartsForBodyAndSlot('female_01', 'weapon').map((p) => p.id);
    expect(femaleWeapons).toContain('weapon_hunyuan_sword');
    expect(femaleWeapons).toContain('weapon_straight_sword');
  });
});
