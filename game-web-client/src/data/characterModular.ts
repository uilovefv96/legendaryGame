import contractRaw from '../../../tools/asset-pipeline/character-contract.json';
import catalogRaw from '../../../tools/asset-pipeline/recipes/characters/equipment-catalog.json';
import qingshanRecipe from '../../../tools/asset-pipeline/recipes/characters/roles/qingshan_swordsman.json';
import guardRecipe from '../../../tools/asset-pipeline/recipes/characters/roles/city_guard.json';
import villagerRecipe from '../../../tools/asset-pipeline/recipes/characters/roles/town_villager.json';
import keeperRecipe from '../../../tools/asset-pipeline/recipes/characters/roles/shop_keeper.json';
import banditRecipe from '../../../tools/asset-pipeline/recipes/characters/roles/road_bandit.json';
import manifestRaw from '../../visual-a01/modular-male-01/manifest.json';
import femaleManifestRaw from '../../visual-a01/modular-female-01/manifest.json';

export type ModularSlotId =
  | 'body'
  | 'hair'
  | 'hat'
  | 'robe'
  | 'pants'
  | 'boots'
  | 'cape'
  | 'weapon'
  | 'sheath';

export type WeaponFamilyId = 'unarmed' | 'one-hand-sword' | 'saber' | 'spear';
export type ModularPartKind = 'base' | 'skinned' | 'socket';

export interface ModularPartMeta {
  id: string;
  name: string;
  slot: ModularSlotId;
  kind: ModularPartKind;
  socket?: string;
  weaponFamily?: WeaponFamilyId;
  rev: number;
  rigPresets: string[];
  file: string;
  occludes?: ModularSlotId[];
  conflictsWith?: string[];
  license: string;
  dyeDefaults?: Record<string, string>;
}

export interface ModularPartManifestEntry {
  id: string;
  slot: ModularSlotId;
  kind: ModularPartKind;
  socket?: string;
  file: string;
  bytes: number;
  triangles: number;
  maxSkinInfluences?: number;
  unweightedVertices?: number;
  sha256: string;
}

export interface CharacterRecipeV1 {
  schema: 'legendary.character.recipe.v1';
  id: string;
  name: string;
  archetype: 'player' | 'ally' | 'npc' | 'enemy';
  bodyPreset: 'male_01' | 'female_01';
  rigPreset: string;
  weaponFamily: WeaponFamilyId;
  slots: Record<ModularSlotId, string | null>;
  dye: {
    skin: string;
    primary: string;
    secondary: string;
    trim: string;
  };
}

export interface ModularValidationResult {
  ok: boolean;
  errors: string[];
  occludedSlots: ModularSlotId[];
  totalBytes: number;
  maxBytes: number;
  totalTriangles: number;
  maxTriangles: number;
  activePartIds: string[];
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export const MODULAR_ASSETS_BASE_URL = '/visual-a01/modular-male-01/';
export const CHARACTER_CONTRACT = contractRaw;
export const EQUIPMENT_CATALOG = catalogRaw as {
  schema: string;
  parts: Record<string, ModularPartMeta>;
};
export const MODULAR_MANIFEST = manifestRaw as {
  schema: string;
  boneCount: number;
  sockets: string[];
  parts: Record<string, ModularPartManifestEntry>;
};
const FEMALE_SOCKET_FALLBACK_PARTS = (femaleManifestRaw as {
  parts: Record<string, ModularPartManifestEntry>;
}).parts;

export const SLOT_LABELS: Record<ModularSlotId, string> = {
  body: '基础素体',
  hair: '发型发冠',
  hat: '头饰斗笠',
  robe: '外袍甲胄',
  pants: '下装长裤',
  boots: '鞋靴',
  cape: '披风',
  weapon: '主手兵器',
  sheath: '腰佩剑鞘',
};

export const PRESET_CHARACTER_RECIPES: readonly CharacterRecipeV1[] = [
  qingshanRecipe as CharacterRecipeV1,
  guardRecipe as CharacterRecipeV1,
  villagerRecipe as CharacterRecipeV1,
  keeperRecipe as CharacterRecipeV1,
  banditRecipe as CharacterRecipeV1,
];

export function cloneCharacterRecipe(recipe: CharacterRecipeV1): CharacterRecipeV1 {
  return {
    ...recipe,
    slots: { ...recipe.slots },
    dye: { ...recipe.dye },
  };
}

export function listPartsForSlot(slot: ModularSlotId): ModularPartMeta[] {
  return Object.values(EQUIPMENT_CATALOG.parts).filter((part) => part.slot === slot);
}

/** 严格按 character-contract.json 校验角色外观配方，拦截缺件、骨架不符、槽位/兵器冲突与超预算。 */
export function validateCharacterRecipe(recipe: CharacterRecipeV1): ModularValidationResult {
  const errors: string[] = [];
  const validSlots = new Set<string>(CHARACTER_CONTRACT.slots.order);
  const validWeapons = new Set<string>(CHARACTER_CONTRACT.weaponFamilies);
  const expectedRig = CHARACTER_CONTRACT.skeleton.rigPreset;
  const maxBytes = CHARACTER_CONTRACT.budgets.maxCombinedGameBytes;
  const maxTriangles = CHARACTER_CONTRACT.budgets.maxCombinedTriangles;

  if (recipe.schema !== 'legendary.character.recipe.v1') {
    errors.push(`配方 schema 非法: ${String(recipe.schema)}`);
  }
  if (!(recipe.bodyPreset in CHARACTER_CONTRACT.bodyPresets)) {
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

  const equipped: Partial<Record<ModularSlotId, ModularPartMeta>> = {};
  for (const [slotName, partId] of Object.entries(recipe.slots) as Array<[ModularSlotId, string | null]>) {
    if (!validSlots.has(slotName)) {
      errors.push(`未知槽位名: ${slotName}`);
      continue;
    }
    if (!partId) continue;
    const part = EQUIPMENT_CATALOG.parts[partId];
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
    const meta =
      MODULAR_MANIFEST.parts[part.id] ??
      (part.kind === 'socket' ? FEMALE_SOCKET_FALLBACK_PARTS[part.id] : undefined);
    if (!meta) {
      errors.push(`导出清单缺少部件统计: ${part.id}`);
      continue;
    }
    totalBytes += meta.bytes;
    totalTriangles += meta.triangles;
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

/** 按部件 ID 反查所有引用该部件的预设角色配方。 */
export function findRecipesUsingPart(
  partId: string,
  recipes: readonly CharacterRecipeV1[] = PRESET_CHARACTER_RECIPES
): string[] {
  return recipes
    .filter((recipe) => Object.values(recipe.slots).includes(partId))
    .map((recipe) => recipe.id)
    .sort();
}
