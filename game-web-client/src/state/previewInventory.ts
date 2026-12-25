import {
  getItemTemplate,
  ITEM_TEMPLATES,
  type EquipSlotKey,
  type ItemTemplate,
} from '../data/gameData';
import type { InventoryState, MonsterEntity } from './gameTypes';

export const MAX_ENHANCE_LEVEL = 10;

export interface EffectiveItemStats {
  attack: number;
  hp: number;
  crit: number;
}

export interface ItemStatDiff {
  attackDiff: number;
  hpDiff: number;
  critDiff: number;
}

export interface EnhanceResult {
  ok: boolean;
  reason?: 'empty' | 'max' | 'gold';
  succeeded: boolean;
  cost: number;
  nextLevel: number;
  nextInventory: InventoryState;
  nextGold: number;
}

/** 计算包含强化等级加成的实际装备属性。 */
export function getEffectiveItemStats(item: ItemTemplate): EffectiveItemStats {
  const lv = Math.max(0, Math.min(MAX_ENHANCE_LEVEL, item.enhanceLevel ?? 0));
  if (lv === 0) {
    return { attack: item.attack, hp: item.hp, crit: item.crit };
  }
  const bonusAttack = Math.max(lv * 3, Math.round(item.attack * lv * 0.14));
  const bonusHp = Math.max(lv * 8, Math.round(item.hp * lv * 0.12));
  const bonusCrit = Math.floor(lv / 2);
  return {
    attack: item.attack + bonusAttack,
    hp: item.hp + bonusHp,
    crit: item.crit + bonusCrit,
  };
}

/** 对比待穿戴装备与当前已穿戴同部位装备的属性差值。 */
export function compareItemStats(
  candidate: ItemTemplate,
  current?: ItemTemplate
): ItemStatDiff {
  const c = getEffectiveItemStats(candidate);
  const e = current ? getEffectiveItemStats(current) : { attack: 0, hp: 0, crit: 0 };
  return {
    attackDiff: c.attack - e.attack,
    hpDiff: c.hp - e.hp,
    critDiff: c.crit - e.crit,
  };
}

/** 银两强化单次费用（随强化等级递增）。 */
export function getEnhanceCost(currentLevel: number): number {
  return 40 + Math.max(0, currentLevel) * 35;
}

/** 银两强化成功率（0~1，前三级 100% 稳定，高阶保留江湖锻造博弈感且失败不降级）。 */
export function getEnhanceSuccessRate(currentLevel: number): number {
  if (currentLevel < 3) return 1.0;
  if (currentLevel < 6) return 0.8;
  if (currentLevel < 8) return 0.65;
  return 0.5;
}

/** 对指定已穿戴槽位执行一次银两强化。 */
export function enhanceEquippedSlot(
  state: InventoryState,
  slot: EquipSlotKey,
  currentGold: number,
  roll = Math.random()
): EnhanceResult {
  const item = state.equipped[slot];
  if (!item) {
    return { ok: false, reason: 'empty', succeeded: false, cost: 0, nextLevel: 0, nextInventory: state, nextGold: currentGold };
  }
  const lv = item.enhanceLevel ?? 0;
  if (lv >= MAX_ENHANCE_LEVEL) {
    return { ok: false, reason: 'max', succeeded: false, cost: 0, nextLevel: lv, nextInventory: state, nextGold: currentGold };
  }
  const cost = getEnhanceCost(lv);
  if (currentGold < cost) {
    return { ok: false, reason: 'gold', succeeded: false, cost, nextLevel: lv, nextInventory: state, nextGold: currentGold };
  }
  const rate = getEnhanceSuccessRate(lv);
  const succeeded = roll < rate;
  const nextLevel = succeeded ? lv + 1 : lv;
  const nextInventory: InventoryState = succeeded
    ? {
        ...state,
        equipped: {
          ...state.equipped,
          [slot]: { ...item, enhanceLevel: nextLevel },
        },
      }
    : state;

  return {
    ok: true,
    succeeded,
    cost,
    nextLevel,
    nextInventory,
    nextGold: currentGold - cost,
  };
}

/**
 * 角色装备与背包前端预览状态辅助模块。
 * M3 接入服务端背包与掉落协议后，直接将此处的本地状态切换为服务端权威同步即可，UI 零改动。
 */
export function createInitialInventory(): InventoryState {
  const starterWeapon = getItemTemplate('wpn-qingfeng');
  const starterArmor = getItemTemplate('arm-xueyi');
  const starterBoots = getItemTemplate('boo-tashui');
  const starterPendant = getItemTemplate('pen-cangyu');
  const starterSword = getItemTemplate('wpn-hanshuang');

  return {
    equipped: {
      ...(starterWeapon ? { weapon: { ...starterWeapon } } : {}),
      ...(starterArmor ? { armor: { ...starterArmor } } : {}),
    },
    bag: [starterBoots, starterPendant, starterSword]
      .filter((item): item is ItemTemplate => Boolean(item))
      .map((item) => ({ ...item })),
  };
}

export function equipBagItem(state: InventoryState, bagIndex: number): InventoryState {
  const target = state.bag[bagIndex];
  if (!target) return state;

  const nextBag = [...state.bag];
  nextBag.splice(bagIndex, 1);

  const prevEquipped = state.equipped[target.slot];
  if (prevEquipped) {
    nextBag.splice(bagIndex, 0, prevEquipped);
  }

  return {
    equipped: {
      ...state.equipped,
      [target.slot]: target,
    },
    bag: nextBag,
  };
}

export function unequipSlot(state: InventoryState, slot: EquipSlotKey): InventoryState {
  const current = state.equipped[slot];
  if (!current || state.bag.length >= 24) return state;

  const nextEquipped = { ...state.equipped };
  delete nextEquipped[slot];
  return {
    equipped: nextEquipped,
    bag: [...state.bag, current],
  };
}

export function computeHeroStats(
  realmIndex: number,
  equipped: Partial<Record<EquipSlotKey, ItemTemplate>>
): { maxHp: number; maxMp: number; attack: number; crit: number } {
  let maxHp = 120 + realmIndex * 60;
  const maxMp = 100 + realmIndex * 40;
  let attack = 12 + realmIndex * 6;
  let crit = 5 + realmIndex * 2;

  for (const item of Object.values(equipped)) {
    if (!item) continue;
    const eff = getEffectiveItemStats(item);
    maxHp += eff.hp;
    attack += eff.attack;
    crit += eff.crit;
  }
  return { maxHp, maxMp, attack, crit };
}

export function rollPreviewDrop(seed = Math.random()): ItemTemplate {
  const pool = ITEM_TEMPLATES;
  const idx = Math.min(pool.length - 1, Math.floor(seed * pool.length));
  return { ...pool[idx] };
}

export function createPreviewMonsters(): Record<string, MonsterEntity> {
  return {
    'monster-001': { monsterId: 'monster-001', x: 2.4, y: 0.2, health: 30, maxHealth: 30 },
    'monster-002': { monsterId: 'monster-002', x: 4.8, y: 1.2, health: 45, maxHealth: 45 },
    'monster-003': { monsterId: 'monster-003', x: 3.4, y: 4.4, health: 35, maxHealth: 35 },
  };
}
