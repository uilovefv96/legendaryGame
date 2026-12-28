import { describe, expect, it } from 'vitest';
import realCityA01Raw from '../../../visual-a01/regions/city-a01/region.meta.json';
import realCityA02Raw from '../../../visual-a01/regions/city-a02/region.meta.json';
import realCityA03Raw from '../../../visual-a01/regions/city-a03/region.meta.json';
import realCityA04Raw from '../../../visual-a01/regions/city-a04/region.meta.json';
import realCityA05Raw from '../../../visual-a01/regions/city-a05/region.meta.json';
import realCityA06Raw from '../../../visual-a01/regions/city-a06/region.meta.json';
import realSuburbB00Raw from '../../../visual-a01/regions/suburb-b00/region.meta.json';
import realSuburbB01Raw from '../../../visual-a01/regions/suburb-b01/region.meta.json';
import type { RegionMetaV1 } from '../../editor/mapEditorModel';
import {
  createWorldManifestFromRegionMetas,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
  pickManifestSpawnPoint,
} from './worldManifest';

const CITY_METAS = [
  realCityA06Raw,
  realCityA05Raw,
  realCityA04Raw,
  realCityA03Raw,
  realCityA02Raw,
  realCityA01Raw,
] as unknown as RegionMetaV1[];

const SUBURB_METAS = [realSuburbB00Raw, realSuburbB01Raw] as unknown as RegionMetaV1[];

describe('大世界清单与跨块多边形避障寻路', () => {
  it('临川大主城 (A01~A06) 装配 12 个标准分块、晴雪分层贴图与合法中心广场出生点', () => {
    const manifest = createWorldManifestFromRegionMetas(CITY_METAS, {
      worldId: 'linchuan-city-core',
      name: '临川大主城 (A01~A06)',
    });
    expect(manifest.grid.cols).toBe(4);
    expect(manifest.grid.rows).toBe(3);
    expect(Object.keys(manifest.chunks)).toHaveLength(12);
    expect(manifest.sourceLabel).toBe('RegionAtlas (6 区 · 12 块)');

    for (const entry of Object.values(manifest.chunks)) {
      expect(entry.sceneUrl).toBeTruthy();
      expect(entry.heightUrl).toBeTruthy();
      expect(entry.lightUrl).toBeTruthy();
    }

    const spawn = pickManifestSpawnPoint(manifest);
    expect(isWorldPointWalkable(manifest, spawn)).toBe(true);
    expect(manifest.blocks.length).toBeGreaterThan(20);
  });

  it('临川大主城跨区连续寻路：主城中心广场到远端地标全线连通且全程不穿阻挡', () => {
    const manifest = createWorldManifestFromRegionMetas(CITY_METAS, {
      worldId: 'linchuan-city-core',
      name: '临川大主城 (A01~A06)',
    });
    const route = createWorldRouter(manifest);
    const spawn = pickManifestSpawnPoint(manifest);

    // 挑选至少 2 个不同分块的可达地标验证跨块多边形避障寻路
    const distant = manifest.landmarks.filter(
      (lm) => Math.hypot(lm.x - spawn.x, lm.y - spawn.y) > 900
    );
    expect(distant.length).toBeGreaterThanOrEqual(2);

    let reachableCount = 0;
    for (const target of distant.slice(0, 4)) {
      const path = route(spawn, target);
      if (path.length === 0) continue;
      reachableCount++;
      let prev = spawn;
      for (const pt of path) {
        expect(isWorldPointWalkable(manifest, pt)).toBe(true);
        expect(isWorldSegmentClear(manifest, prev, pt)).toBe(true);
        prev = pt;
      }
    }
    expect(reachableCount).toBeGreaterThanOrEqual(2);
  });

  it('城郊东线 (B00~B01) 装配 2×2 共 4 块且出生点与桥头地标均合法可通行', () => {
    const manifest = createWorldManifestFromRegionMetas(SUBURB_METAS, {
      worldId: 'linchuan-suburb-east',
      name: '临川城郊东线 (B00~B01)',
    });
    expect(manifest.grid.cols).toBe(2);
    expect(manifest.grid.rows).toBe(2);
    expect(Object.keys(manifest.chunks)).toHaveLength(4);
    expect(manifest.sourceLabel).toBe('RegionAtlas (2 区 · 4 块)');

    const spawn = pickManifestSpawnPoint(manifest);
    expect(isWorldPointWalkable(manifest, spawn)).toBe(true);

    const bridgeWest = manifest.landmarks.find((lm) => lm.name.includes('西桥头'));
    const bridgeEast = manifest.landmarks.find((lm) => lm.name.includes('东桥头'));
    expect(bridgeWest).toBeDefined();
    expect(bridgeEast).toBeDefined();
    expect(isWorldPointWalkable(manifest, bridgeWest!)).toBe(true);
    expect(isWorldPointWalkable(manifest, bridgeEast!)).toBe(true);
    expect(isWorldSegmentClear(manifest, bridgeWest!, bridgeEast!)).toBe(true);
  });
});
