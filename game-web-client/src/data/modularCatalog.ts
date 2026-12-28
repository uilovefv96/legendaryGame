import femaleSwordsmanRecipe from '../../../tools/asset-pipeline/recipes/characters/roles/female_swordsman.json';
import townWomanRecipe from '../../../tools/asset-pipeline/recipes/characters/roles/town_woman.json';
import heroMaleC3Recipe from '../../../tools/asset-pipeline/recipes/characters/roles/hero_male_c3.json';
import heroFemaleD3Recipe from '../../../tools/asset-pipeline/recipes/characters/roles/hero_female_d3.json';
import maleManifestRaw from '../../visual-a01/modular-male-01/manifest.json';
import femaleManifestRaw from '../../visual-a01/modular-female-01/manifest.json';
import {
  CHARACTER_CONTRACT,
  EQUIPMENT_CATALOG,
  PRESET_CHARACTER_RECIPES,
  SLOT_LABELS,
  cloneCharacterRecipe,
  findRecipesUsingPart,
  type CharacterRecipeV1,
  type ModularPartKind,
  type ModularPartManifestEntry,
  type ModularPartMeta,
  type ModularSlotId,
  type ModularValidationResult,
  type WeaponFamilyId,
} from './characterModular';

export type {
  CharacterRecipeV1,
  ModularPartKind,
  ModularPartManifestEntry,
  ModularPartMeta,
  ModularSlotId,
  ModularValidationResult,
  WeaponFamilyId,
};

export {
  CHARACTER_CONTRACT,
  EQUIPMENT_CATALOG,
  PRESET_CHARACTER_RECIPES,
  SLOT_LABELS,
  cloneCharacterRecipe,
  findRecipesUsingPart,
};

export type ModularBodyPresetId = 'male_01' | 'female_01';

export interface ModularPartCatalogMeta extends ModularPartMeta {
  bodyPresets?: ModularBodyPresetId[];
  homePreset?: ModularBodyPresetId;
  sourceKind?: string;
}

export interface ModularManifestData {
  schema: string;
  contractSchema?: string;
  bodyPreset: ModularBodyPresetId;
  rigPreset?: string;
  boneCount: number;
  sockets: string[];
  parts: Record<string, ModularPartManifestEntry>;
  roles?: Record<string, unknown>;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export const MODULAR_ASSETS_BASE_URLS: Record<ModularBodyPresetId, string> = {
  male_01: '/visual-a01/modular-male-01/',
  female_01: '/visual-a01/modular-female-01/',
};

export const MODULAR_MANIFESTS: Record<ModularBodyPresetId, ModularManifestData> = {
  male_01: maleManifestRaw as ModularManifestData,
  female_01: femaleManifestRaw as ModularManifestData,
};

export const FEMALE_PRESET_CHARACTER_RECIPES: readonly CharacterRecipeV1[] = [
  femaleSwordsmanRecipe as CharacterRecipeV1,
  townWomanRecipe as CharacterRecipeV1,
  heroFemaleD3Recipe as CharacterRecipeV1,
];

export const ALL_PRESET_CHARACTER_RECIPES: readonly CharacterRecipeV1[] = [
  ...PRESET_CHARACTER_RECIPES,
  ...FEMALE_PRESET_CHARACTER_RECIPES,
  heroMaleC3Recipe as CharacterRecipeV1,
];

function getCatalogParts(): Record<string, ModularPartCatalogMeta> {
  return EQUIPMENT_CATALOG.parts as Record<string, ModularPartCatalogMeta>;
}

function isPartCompatibleWithBody(part: ModularPartCatalogMeta, bodyPreset: ModularBodyPresetId): boolean {
  const presets = part.bodyPresets ?? ['male_01'];
  return presets.includes(bodyPreset);
}

/**
 * 解析部件在对应素体清单中的真实归属：
 * - `base` 与 `skinned` 部件严格只在当前 `bodyPreset` 清单内查找（防止逆绑定矩阵错配）；
 * - `socket` 刚性挂件在满足 `bodyPresets` 兼容的前提下，优先查找当前素体清单，缺失时回退到兄弟素体清单。
 */
function resolveManifestPartEntry(
  bodyPreset: ModularBodyPresetId,
  part: ModularPartCatalogMeta
): { preset: ModularBodyPresetId; entry: ModularPartManifestEntry } | null {
  if (!isPartCompatibleWithBody(part, bodyPreset)) {
    return null;
  }
  const ownManifest = MODULAR_MANIFESTS[bodyPreset];
  const ownEntry = ownManifest?.parts[part.id];
  if (ownEntry) {
    return { preset: bodyPreset, entry: ownEntry };
  }
  if (part.kind !== 'socket') {
    return null;
  }
  const otherPreset: ModularBodyPresetId = bodyPreset === 'male_01' ? 'female_01' : 'male_01';
  const siblingEntry = MODULAR_MANIFESTS[otherPreset]?.parts[part.id];
  if (siblingEntry) {
    return { preset: otherPreset, entry: siblingEntry };
  }
  return null;
}

export function getModularAssetsBaseUrl(bodyPreset: ModularBodyPresetId): string {
  return MODULAR_ASSETS_BASE_URLS[bodyPreset] ?? MODULAR_ASSETS_BASE_URLS.male_01;
}

export function getModularManifest(bodyPreset: ModularBodyPresetId): ModularManifestData {
  return MODULAR_MANIFESTS[bodyPreset] ?? MODULAR_MANIFESTS.male_01;
}

export function getModularPartUrl(bodyPreset: ModularBodyPresetId, partId: string): string | null {
  const part = getCatalogParts()[partId];
  if (!part) return null;
  const resolved = resolveManifestPartEntry(bodyPreset, part);
  if (!resolved) return null;
  return `${getModularAssetsBaseUrl(resolved.preset)}${resolved.entry.file}`;
}

export function listPartsForBodyAndSlot(
  bodyPreset: ModularBodyPresetId,
  slot: ModularSlotId
): ModularPartCatalogMeta[] {
  return Object.values(getCatalogParts()).filter(
    (part) => part.slot === slot && isPartCompatibleWithBody(part, bodyPreset)
  );
}

/**
 * 多素体与跨清单 `socket` 角色外观配方校验：
 * - 强制 `base` / `skinned` 部件与 `recipe.bodyPreset` 严格匹配；
 * - 允许兼容 `bodyPresets` 的 `socket` 刚性挂件跨 `modular-male-01` / `modular-female-01` 解析与计入预算。
 */
export function validateModularRecipe(recipe: CharacterRecipeV1): ModularValidationResult {
  const errors: string[] = [];
  const catalogParts = getCatalogParts();
  const validSlots = new Set<string>(CHARACTER_CONTRACT.slots.order);
  const validWeapons = new Set<string>(CHARACTER_CONTRACT.weaponFamilies);
  const expectedRig = CHARACTER_CONTRACT.skeleton.rigPreset;
  const maxBytes = CHARACTER_CONTRACT.budgets.maxCombinedGameBytes;
  const maxTriangles = CHARACTER_CONTRACT.budgets.maxCombinedTriangles;

  if (recipe.schema !== 'legendary.character.recipe.v1') {
    errors.push(`配方 schema 非法: ${String(recipe.schema)}`);
  }
  const hasValidBodyPreset = recipe.bodyPreset in CHARACTER_CONTRACT.bodyPresets;
  if (!hasValidBodyPreset) {
    errors.push(`未知素体预设: ${String(recipe.bodyPreset)}`);
  }
  if (recipe.rigPreset !== expectedRig) {
    errors.push(`骨架不兼容: 配方=${recipe.rigPreset}，契约要求=${expectedRig}`);
  }
  if (!validWeapons.has(recipe.weaponFamily)) {
    errors.push(`非法武器族: ${String(recipe.weaponFamily)}`);
  }

  for (const reqSlot of CHARACTER_CONTRACT.slots.required as ModularSlotId[]) {
    if (!recipe.slots[reqSlot]) {
      errors.push(`缺少必选槽位: ${reqSlot}`);
    }
  }

  const equipped: Partial<Record<ModularSlotId, ModularPartCatalogMeta>> = {};
  for (const [slotName, partId] of Object.entries(recipe.slots) as Array<[ModularSlotId, string | null]>) {
    if (!validSlots.has(slotName)) {
      errors.push(`未知槽位名: ${slotName}`);
      continue;
    }
    if (!partId) continue;
    const part = catalogParts[partId];
    if (!part) {
      errors.push(`槽位 ${slotName} 引用了未知部件: ${partId}`);
      continue;
    }
    if (part.slot !== slotName) {
      errors.push(`槽位错配: 部件 ${partId} 属于 ${part.slot}，不能装入 ${slotName}`);
      continue;
    }
    if (!part.rigPresets.includes(recipe.rigPreset)) {
      errors.push(`部件 ${partId} 不兼容骨架 ${recipe.rigPreset}`);
    }
    if (hasValidBodyPreset && !isPartCompatibleWithBody(part, recipe.bodyPreset)) {
      const supported = (part.bodyPresets ?? ['male_01']).join(', ');
      errors.push(`素体不兼容: 部件 ${partId} 仅支持 [${supported}]，不能用于 ${recipe.bodyPreset}`);
    }
    equipped[slotName] = part;
  }

  const equippedIds = new Set(Object.values(equipped).map((p) => p!.id));
  for (const part of Object.values(equipped)) {
    for (const conflictId of part?.conflictsWith ?? []) {
      if (equippedIds.has(conflictId)) {
        errors.push(`部件冲突: ${part!.id} 与 ${conflictId} 不可同时装配`);
      }
    }
  }

  const weaponPart = equipped.weapon;
  const sheathPart = equipped.sheath;
  if (weaponPart) {
    if (weaponPart.weaponFamily !== recipe.weaponFamily) {
      errors.push(`武器族冲突: 配方声明 ${recipe.weaponFamily}，主手 ${weaponPart.id} 为 ${weaponPart.weaponFamily}`);
    }
  } else if (recipe.weaponFamily !== 'unarmed') {
    errors.push(`配方声明武器族 ${recipe.weaponFamily}，但主手武器槽为空`);
  }

  if (sheathPart) {
    if (weaponPart && sheathPart.weaponFamily !== weaponPart.weaponFamily) {
      errors.push(
        `刀剑与鞘不匹配: 主手 ${weaponPart.id}(${weaponPart.weaponFamily}) 与鞘 ${sheathPart.id}(${sheathPart.weaponFamily}) 冲突`
      );
    } else if (!weaponPart && sheathPart.weaponFamily !== recipe.weaponFamily) {
      errors.push(`佩鞘 ${sheathPart.id}(${sheathPart.weaponFamily}) 与当前空手/武器族 ${recipe.weaponFamily} 冲突`);
    }
  }

  for (const [channel, color] of Object.entries(recipe.dye)) {
    if (!HEX_RE.test(color)) {
      errors.push(`染色通道 ${channel} 非合法 #RRGGBB 色值: ${color}`);
    }
  }

  const occluded = new Set<ModularSlotId>();
  for (const part of Object.values(equipped)) {
    for (const occ of part?.occludes ?? []) {
      occluded.add(occ);
    }
  }

  let totalBytes = 0;
  let totalTriangles = 0;
  const activePartIds: string[] = [];
  for (const slotName of CHARACTER_CONTRACT.slots.order as ModularSlotId[]) {
    const part = equipped[slotName];
    if (!part || occluded.has(slotName)) continue;
    activePartIds.push(part.id);
    if (!hasValidBodyPreset) continue;
    const resolved = resolveManifestPartEntry(recipe.bodyPreset, part);
    if (!resolved) {
      errors.push(`导出清单缺少部件统计: ${part.id}`);
      continue;
    }
    totalBytes += resolved.entry.bytes;
    totalTriangles += resolved.entry.triangles;
  }

  if (totalBytes > maxBytes) {
    errors.push(`组合总字节超限: ${totalBytes} > ${maxBytes}`);
  }
  if (totalTriangles > maxTriangles) {
    errors.push(`组合总三角面超限: ${totalTriangles} > ${maxTriangles}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    occludedSlots: [...occluded].sort(),
    totalBytes,
    maxBytes,
    totalTriangles,
    maxTriangles,
    activePartIds,
  };
}
