import { describe, expect, it } from 'vitest';
import { createA01EditorDocument, exportDualPayloads } from '../../editor/mapEditorModel';
import {
  createDefaultWorldManifest,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
} from './worldManifest';

describe('大世界清单与跨块多边形避障寻路', () => {
  it('直接消费地图编辑器 P0 导出的 A01 同源客户端包并挂载真实分层图层', () => {
    const manifest = createDefaultWorldManifest();
    expect(manifest.navVersions.A01).toMatch(/^A01-props-r4-[0-9a-f]{8}$/);
    expect(manifest.chunks['c0_r0'].sceneUrl).toBe('/visual-a01/props/scene.png');
    expect(manifest.chunks['c0_r0'].heightUrl).toBe('/visual-a01/props/height.png');
    expect(manifest.chunks['c0_r0'].lightUrl).toBe('/visual-a01/props/light.png');
    expect(manifest.chunks['c2_r0'].sceneUrl).toBe('/visual-a01/b00-v1/scene.webp');
    expect(manifest.chunks['c2_r0'].heightUrl).toBe('/visual-a01/b00-v1/height.png');
    expect(manifest.chunks['c2_r0'].lightUrl).toBe('/visual-a01/b00-v1/light.png');
    expect(manifest.chunks['c1_r1'].sceneUrl).toBe('/visual-a01/b01-v3/scene.webp');
    expect(manifest.chunks['c1_r1'].heightUrl).toBe('/visual-a01/b01-v3/height.png');
    expect(manifest.chunks['c1_r1'].lightUrl).toBe('/visual-a01/b01-v3/light.png');
    // 包含 A01 挂载的 7 个阻挡 + B00 茶棚/石碑 2 个阻挡 + B01 斜溪与老宅 3 个阻挡
    expect(manifest.blocks.length).toBeGreaterThanOrEqual(12);

    // 切换至古城门 V2 底图时保持 navVersion 同源，仅替换三层渲染图路径
    const v2Manifest = createDefaultWorldManifest({ a01Art: 'v2' });
    expect(v2Manifest.navVersions.A01).toBe(manifest.navVersions.A01);
    expect(v2Manifest.chunks['c0_r0'].sceneUrl).toBe('/visual-a01/court-v2/scene.png');
    expect(v2Manifest.chunks['c0_r0'].heightUrl).toBe('/visual-a01/court-v2/height.png');
    expect(v2Manifest.chunks['c0_r0'].lightUrl).toBe('/visual-a01/court-v2/light.png');
  });

  it('B01 真实斜向山溪与老宅不可通行，但青石拱桥与三岔泥路双向畅通', () => {
    const manifest = createDefaultWorldManifest();
    // 竹溪上游深水区、桥洞下游水区与东南老宅不可通行
    expect(isWorldPointWalkable(manifest, { x: 1200, y: 1380 })).toBe(false);
    expect(isWorldPointWalkable(manifest, { x: 1650, y: 1920 })).toBe(false);
    expect(isWorldPointWalkable(manifest, { x: 2880, y: 1750 })).toBe(false);
    // 青石拱桥中段与阳光三岔口可通行
    expect(isWorldPointWalkable(manifest, { x: 1595, y: 1695 })).toBe(true);
    expect(isWorldPointWalkable(manifest, { x: 2110, y: 1515 })).toBe(true);
    // 沿拱桥跨越山溪畅通，直穿上游溪水被阻挡
    expect(isWorldSegmentClear(manifest, { x: 1295, y: 1855 }, { x: 1945, y: 1595 })).toBe(true);
    expect(isWorldSegmentClear(manifest, { x: 1120, y: 1120 }, { x: 1450, y: 1550 })).toBe(false);
  });

  it('跨块连续寻路：从 A01 主街（c0_r0）→ B01 石桥（c1_r1）→ 远郊（c3_r2）全线连通且全程不穿阻挡', () => {
    const manifest = createDefaultWorldManifest();
    const route = createWorldRouter(manifest);
    const start = { x: 860, y: 480 };
    const bridge = { x: 1595, y: 1695 };
    const wild = { x: 3520, y: 2580 };

    const toBridge = route(start, bridge);
    expect(toBridge.length).toBeGreaterThan(0);
    expect(toBridge[toBridge.length - 1]).toEqual(bridge);

    const toWild = route(start, wild);
    expect(toWild.length).toBeGreaterThan(0);
    expect(toWild[toWild.length - 1]).toEqual(wild);

    // 校验整条跨块路径每一段都严格不穿墙、不涉水
    let prev = start;
    for (const pt of toWild) {
      expect(isWorldPointWalkable(manifest, pt)).toBe(true);
      expect(isWorldSegmentClear(manifest, prev, pt)).toBe(true);
      prev = pt;
    }
  });

  it('编辑器导出包重载复现：移动灯/风/水面后原处消失、目标处出现且 navVersion 保持不变', () => {
    const baseManifest = createDefaultWorldManifest();
    const doc = createA01EditorDocument();
    // 移动一盏灯、一个风区，并新增一片水面
    doc.atmosphereZones = [
      { id: 'atm-moved-lantern', name: '移动后的灯笼', kind: 'lantern', x: 1.5, y: 2.5, radius: 2.0, intensity: 0.9, layer: 0 },
      { id: 'atm-moved-wind', name: '移动后的风区', kind: 'wind', x: -1.0, y: 1.0, radius: 3.0, intensity: 0.7, layer: 0 },
      { id: 'atm-added-water', name: '新增水池', kind: 'water', x: 0.5, y: -0.5, radius: 1.6, intensity: 0.8, layer: 0 },
    ];
    const exported = exportDualPayloads(doc);
    expect(exported.ok).toBe(true);
    expect(exported.navVersion).toBe(baseManifest.navVersions.A01);

    const reloaded = createDefaultWorldManifest({ clientOverride: exported.client });
    expect(reloaded.sourceLabel).toContain('编辑器导出包');
    expect(reloaded.navVersions.A01).toBe(baseManifest.navVersions.A01);
    // 原 A01 内置灯笼消失，仅保留移动后的新灯笼 + B01 两盏桥头灯
    expect(reloaded.lanterns.some((l) => l.id === 'A01:atm-a01-lantern-eave-west')).toBe(false);
    expect(reloaded.lanterns.filter((l) => l.id === 'A01:atm-moved-lantern')).toHaveLength(1);
    expect(reloaded.windZones.filter((w) => w.id === 'A01:atm-moved-wind')).toHaveLength(1);
    expect(reloaded.waterZones.filter((w) => w.id === 'A01:atm-added-water')).toHaveLength(1);
  });
});
