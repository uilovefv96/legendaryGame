import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_PROPS, getPropPrefab, WORLD_PROP_CATALOG } from './worldPropsCatalog';

describe('古风 2.5D 场景摆件库与大世界布景清单', () => {
  it('8 类预制体定义完整且所有布景条目引用的 prefabId 均合法', () => {
    expect(WORLD_PROP_CATALOG.length).toBe(8);
    expect(DEFAULT_WORLD_PROPS.length).toBeGreaterThanOrEqual(40);
    const seen = new Set<string>();
    for (const item of DEFAULT_WORLD_PROPS) {
      expect(seen.has(item.id)).toBe(false);
      seen.add(item.id);
      const def = getPropPrefab(item.prefabId);
      expect(def.id).toBe(item.prefabId);
      // 严禁把摆件放在 B01 青石桥面通行通道内（x ∈ [1430, 1640], y ∈ [1450, 1710]）
      const onBridgeLane = item.x >= 1430 && item.x <= 1640 && item.y >= 1450 && item.y <= 1710;
      expect(onBridgeLane).toBe(false);
    }
  });
});
