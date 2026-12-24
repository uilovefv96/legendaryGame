import { describe, expect, it } from 'vitest';
import {
  computeHeroStats,
  createInitialInventory,
  equipBagItem,
  rollPreviewDrop,
  unequipSlot,
} from '../state/previewInventory';

describe('previewInventory', () => {
  it('equips item from bag, swaps previous slot item, and recalculates stats', () => {
    const initial = createInitialInventory();
    const baseStats = computeHeroStats(0, initial.equipped);

    const swordIdx = initial.bag.findIndex((i) => i.id === 'wpn-hanshuang');
    expect(swordIdx).toBeGreaterThanOrEqual(0);

    const afterEquip = equipBagItem(initial, swordIdx);
    expect(afterEquip.equipped.weapon?.id).toBe('wpn-hanshuang');
    expect(afterEquip.bag.some((i) => i.id === 'wpn-qingfeng')).toBe(true);

    const nextStats = computeHeroStats(0, afterEquip.equipped);
    expect(nextStats.attack).toBeGreaterThan(baseStats.attack);

    const afterUnequip = unequipSlot(afterEquip, 'weapon');
    expect(afterUnequip.equipped.weapon).toBeUndefined();
    expect(afterUnequip.bag.some((i) => i.id === 'wpn-hanshuang')).toBe(true);
  });

  it('rolls valid item template from configured drop table', () => {
    const item = rollPreviewDrop(0.5);
    expect(item.id).toBeTruthy();
    expect(item.name).toBeTruthy();
  });
});
