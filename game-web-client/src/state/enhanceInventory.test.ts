import { describe, expect, it } from 'vitest';
import { getItemTemplate } from '../data/gameData';
import {
  compareItemStats,
  createInitialInventory,
  enhanceEquippedSlot,
  getEffectiveItemStats,
  getEnhanceCost,
} from './previewInventory';

describe('previewInventory 对比与银两强化', () => {
  it('准确计算待穿戴装备与已穿戴同部位的属性差值', () => {
    const qingfeng = getItemTemplate('wpn-qingfeng')!;
    const hanshuang = getItemTemplate('wpn-hanshuang')!;
    const diff = compareItemStats(hanshuang, qingfeng);
    expect(diff.attackDiff).toBe(hanshuang.attack - qingfeng.attack);
    expect(diff.hpDiff).toBe(hanshuang.hp - qingfeng.hp);
    expect(diff.critDiff).toBe(hanshuang.crit - qingfeng.crit);
  });

  it('银两强化成功后提升等级与面板属性，失败扣银但不降级', () => {
    const inv = createInitialInventory();
    const cost0 = getEnhanceCost(0);

    // 银两不足拦截
    const poor = enhanceEquippedSlot(inv, 'weapon', cost0 - 1, 0);
    expect(poor.ok).toBe(false);
    expect(poor.reason).toBe('gold');

    // 成功强化到 +1
    const ok1 = enhanceEquippedSlot(inv, 'weapon', 300, 0.1);
    expect(ok1.ok).toBe(true);
    expect(ok1.succeeded).toBe(true);
    expect(ok1.nextLevel).toBe(1);
    expect(ok1.nextGold).toBe(300 - cost0);
    const enhancedWeapon = ok1.nextInventory.equipped.weapon!;
    expect(getEffectiveItemStats(enhancedWeapon).attack).toBeGreaterThan(inv.equipped.weapon!.attack);

    // 模拟高阶强化失败（roll=0.99）：扣费但不降级
    const highInv = {
      ...inv,
      equipped: { ...inv.equipped, weapon: { ...inv.equipped.weapon!, enhanceLevel: 5 } },
    };
    const fail = enhanceEquippedSlot(highInv, 'weapon', 500, 0.99);
    expect(fail.ok).toBe(true);
    expect(fail.succeeded).toBe(false);
    expect(fail.nextLevel).toBe(5);
    expect(fail.nextInventory.equipped.weapon?.enhanceLevel).toBe(5);
  });
});
