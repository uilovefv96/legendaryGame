import { paintedChunkKeys } from './worldChunkTexture';
import type { WorldStreamManifest } from './worldManifest';
import { describe, expect, it } from 'vitest';
import {
  CHUNK_LOD_PIXELS,
  computeVisibleChunks,
  deduplicateCrossChunkObjects,
  WorldChunkStreamCache,
  worldPointToChunk,
  type WorldChunkGridConfig,
} from './worldChunkManager';

const TEST_GRID: WorldChunkGridConfig = {
  chunkSize: 1024,
  cols: 4,
  rows: 3,
  preloadMargin: 1,
  maxCachedChunks: 6,
};

describe('大世界 1024 标准块流式管理与 LRU 回收', () => {
  it('跨块精绘免底板，局部覆盖仍补底板，每帧只生成一个且可见块优先', () => {
    const manifest: WorldStreamManifest = {
      worldId: 'test-painted-chunks',
      name: '测试清单',
      sourceLabel: 'fixture',
      grid: TEST_GRID,
      navVersions: {},
      chunks: {
        c0_r0: {
          col: 0, row: 0, biome: 'city-gate', title: '局部覆盖',
          sceneUrl: '/partial.png', sourceWidth: 1600, sourceHeight: 720, sourceOffsetX: 0, sourceOffsetY: 120,
        },
        c2_r0: {
          col: 2, row: 0, biome: 'official-road', title: '跨块精绘B00',
          sceneUrl: '/b00.webp', sourceWidth: 2048, sourceHeight: 1024, sourceOffsetX: 2048, sourceOffsetY: 0,
        },
        c1_r1: {
          col: 1, row: 1, biome: 'bamboo-stream', title: '跨块精绘B01',
          sceneUrl: '/b01.webp', sourceWidth: 2048, sourceHeight: 1024, sourceOffsetX: 1024, sourceOffsetY: 1024,
        },
      },
      blocks: [],
      junctions: [],
      landmarks: [],
      lanterns: [],
      windZones: [],
      waterZones: [],
      props: [],
    };
    const painted = paintedChunkKeys(manifest);
    expect(painted).toEqual(new Set(['c2_r0', 'c3_r0', 'c1_r1', 'c2_r1']));
    const cache = new WorldChunkStreamCache<string>(TEST_GRID);
    const generated: string[] = [];
    const frame = () => cache.syncViewport(
      { minX: 1050, maxX: 2100, minY: 0, maxY: 900 },
      ({ key }) => {
        generated.push(key);
        return key;
      }, () => {}, () => {}, { painted, placeholder: '' }
    );
    expect(frame().cachedCount).toBe(5);
    expect(generated).toEqual(['c1_r0']);
    frame();
    expect(generated).toEqual(['c1_r0', 'c0_r0']);
    frame();
    frame();
    expect(generated).toHaveLength(4);
  });

  it('块坐标严格遵守左闭右开、上闭下开，边界点无双归属', () => {
    expect(worldPointToChunk(0, 0, 1024)).toMatchObject({ col: 0, row: 0, localX: 0, localY: 0, key: 'c0_r0' });
    expect(worldPointToChunk(1023.99, 1023.99, 1024)).toMatchObject({ col: 0, row: 0, key: 'c0_r0' });
    expect(worldPointToChunk(1024, 1024, 1024)).toMatchObject({ col: 1, row: 1, localX: 0, localY: 0, key: 'c1_r1' });
    // 精确落在 1024 边界的视口不额外触发右侧块
    const { visible } = computeVisibleChunks({ minX: 0, maxX: 1024, minY: 0, maxY: 1024 }, TEST_GRID);
    expect(visible.map((c) => c.key)).toEqual(['c0_r0']);
  });

  it('按视口动态加载、切换可见性，并在远距移动时通过 LRU 淘汰旧块释放显存', () => {
    const cache = new WorldChunkStreamCache<{ key: string; disposed: boolean }>(TEST_GRID, 'standard');
    const disposedKeys: string[] = [];

    // 初始停留在左上角 c0_r0
    const s1 = cache.syncViewport(
      { minX: 100, maxX: 900, minY: 100, maxY: 700 },
      (coord) => ({ key: coord.key, disposed: false }),
      () => {},
      (res) => {
        res.disposed = true;
        disposedKeys.push(res.key);
      }
    );
    expect(s1.visibleCount).toBe(1);
    expect(s1.activeKeys).toEqual(['c0_r0']);
    // 含 1 环预加载：c0_r0, c1_r0, c0_r1, c1_r1 共 4 块
    expect(s1.cachedCount).toBe(4);
    expect(s1.totalEvicted).toBe(0);

    // 跳转到右下角远郊 c3_r2（触发新块加载并超过 maxCachedChunks=6，淘汰左上角旧块）
    const s2 = cache.syncViewport(
      { minX: 3200, maxX: 3900, minY: 2200, maxY: 2900 },
      (coord) => ({ key: coord.key, disposed: false }),
      () => {},
      (res) => {
        res.disposed = true;
        disposedKeys.push(res.key);
      }
    );
    expect(s2.activeKeys).toEqual(['c3_r2']);
    expect(s2.cachedCount).toBeLessThanOrEqual(TEST_GRID.maxCachedChunks);
    expect(s2.totalEvicted).toBeGreaterThan(0);
    expect(disposedKeys.length).toBe(s2.totalEvicted);
  });

  it('切换 512 / 1024 / 2048 精度档位自动清理旧缓存并重建', () => {
    expect(CHUNK_LOD_PIXELS).toEqual({ low: 512, standard: 1024, high: 2048 });
    const cache = new WorldChunkStreamCache<string>(TEST_GRID, 'low');
    const disposed: string[] = [];
    cache.syncViewport(
      { minX: 0, maxX: 500, minY: 0, maxY: 500 },
      (coord, lod) => `${coord.key}@${lod}`,
      () => {},
      (res) => disposed.push(res)
    );
    cache.setLod('high', (res) => disposed.push(res));
    expect(cache.currentLod).toBe('high');
    expect(disposed.length).toBeGreaterThan(0);
  });

  it('跨块物件按稳定 ID 去重，不重复实例化', () => {
    const objects = [
      { id: 'bridge-b01', chunkKeys: ['c1_r1', 'c2_r1'] },
      { id: 'bridge-b01', chunkKeys: ['c2_r1', 'c1_r1'] },
      { id: 'gate-a01', chunkKeys: ['c0_r0'] },
    ];
    const active = new Set(['c1_r1', 'c2_r1']);
    const result = deduplicateCrossChunkObjects(objects, active);
    expect(result.map((o) => o.id)).toEqual(['bridge-b01']);
  });
});
