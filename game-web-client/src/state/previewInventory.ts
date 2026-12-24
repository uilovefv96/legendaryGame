import {
  getItemTemplate,
  ITEM_TEMPLATES,
  type EquipSlotKey,
  type ItemTemplate,
} from '../data/gameData';
import type { InventoryState, MonsterEntity } from './gameTypes';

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
      ...(starterWeapon ? { weapon: starterWeapon } : {}),
      ...(starterArmor ? { armor: starterArmor } : {}),
    },
    bag: [starterBoots, starterPendant, starterSword].filter(
      (item): item is ItemTemplate => Boolean(item)
    ),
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
    maxHp += item.hp;
    attack += item.attack;
    crit += item.crit;
  }
  return { maxHp, maxMp, attack, crit };
}

export function rollPreviewDrop(seed = Math.random()): ItemTemplate {
  const pool = ITEM_TEMPLATES;
  const idx = Math.min(pool.length - 1, Math.floor(seed * pool.length));
  return pool[idx];
}

export function createPreviewMonsters(): Record<string, MonsterEntity> {
  return {
    'monster-001': { monsterId: 'monster-001', x: 2, y: 0, health: 30, maxHealth: 30 },
    'monster-002': { monsterId: 'monster-002', x: 5, y: 1, health: 45, maxHealth: 45 },
    'monster-003': { monsterId: 'monster-003', x: 1, y: 5, health: 35, maxHealth: 35 },
  };
}
