import { describe, expect, it } from 'vitest';
import realCityA01Raw from '../../visual-a01/regions/city-a01/region.meta.json';
import realCityA02Raw from '../../visual-a01/regions/city-a02/region.meta.json';
import realCityA03Raw from '../../visual-a01/regions/city-a03/region.meta.json';
import realCityA04Raw from '../../visual-a01/regions/city-a04/region.meta.json';
import realCityA05Raw from '../../visual-a01/regions/city-a05/region.meta.json';
import realCityA06Raw from '../../visual-a01/regions/city-a06/region.meta.json';
import realSuburbB00Raw from '../../visual-a01/regions/suburb-b00/region.meta.json';
import realSuburbB01Raw from '../../visual-a01/regions/suburb-b01/region.meta.json';
import realWorkbenchMetaRaw from '../../visual-a01/regions/workbench-street/region.meta.json';
import {
  CITY_CORE_REGION_URLS,
  SUBURB_EAST_REGION_URLS,
  loadCityCoreWorldManifest,
  loadSingleRegionWorldManifest,
  loadSuburbEastWorldManifest,
} from '../data/cityCoreAtlas';
import {
  createWorldManifestFromRegionMetas,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
  pickManifestSpawnPoint,
} from '../renderer/three/worldManifest';
import {
  projectWorldToPixel,
  validateRegionMetaAgainstContract,
  type MapProjectionConfig,
  type RegionMetaV1,
} from './mapEditorModel';

interface CityRegionSpec {
  regionId: string;
  slug: string;
  name: string;
  landmarkName: string;
  landmarkKind: 'spawn' | 'landmark';
  baseCol: number;
  baseRow: number;
}

const CITY_CORE_SPECS: ReadonlyArray<CityRegionSpec> = [
  {
    regionId: 'A06',
    slug: 'city-a06',
    name: 'A06 · 西北坊市',
    landmarkName: '西北坊市牌坊',
    landmarkKind: 'landmark',
    baseCol: 0,
    baseRow: 0,
  },
  {
    regionId: 'A05',
    slug: 'city-a05',
    name: 'A05 · 东北官署',
    landmarkName: '临川府衙前坪',
    landmarkKind: 'landmark',
    baseCol: 2,
    baseRow: 0,
  },
  {
    regionId: 'A04',
    slug: 'city-a04',
    name: 'A04 · 西市客栈',
    landmarkName: '西市醉仙楼',
    landmarkKind: 'landmark',
    baseCol: 0,
    baseRow: 1,
  },
  {
    regionId: 'A03',
    slug: 'city-a03',
    name: 'A03 · 临川中心广场',
    landmarkName: 'A03 临川中心广场',
    landmarkKind: 'spawn',
    baseCol: 2,
    baseRow: 1,
  },
  {
    regionId: 'A02',
    slug: 'city-a02',
    name: 'A02 · 南街工坊',
    landmarkName: '南街百工坊',
    landmarkKind: 'landmark',
    baseCol: 0,
    baseRow: 2,
  },
  {
    regionId: 'A01',
    slug: 'city-a01',
    name: 'A01 · 临川东门',
    landmarkName: 'A01 临川东门',
    landmarkKind: 'landmark',
    baseCol: 2,
    baseRow: 2,
  },
];

/** 构造严格对齐 world-contract.json 的 2×1（2048×1024）主城子区域 RegionMetaV1 夹具。 */
function createCityRegionMetaFixture(spec: CityRegionSpec): RegionMetaV1 {
  const projection: MapProjectionConfig = {
    width: 2048,
    height: 1024,
    reviewWidth: 2048,
    worldWidth: 2048 / 57.6,
    aimHeight: 1.0,
    heightRange: 12,
    heroHeight: 100.8,
    speed: 3.6,
  };

  const makeAnchor = (label: string, world: [number, number]) => {
    const p = projectWorldToPixel(projection, { x: world[0], y: world[1] });
    return {
      label,
      world,
      pixel: [Number(p.x.toFixed(3)), Number(p.y.toFixed(3))] as [number, number],
    };
  };

  const tag = spec.regionId.toLowerCase();
  return {
    schema: 'legendary.region.meta.v1',
    contractSchema: 'legendary.world.contract.v1',
    regionId: spec.regionId,
    revision: `${tag}-r1`,
    name: spec.name,
    biome: 'city-gate',
    camera: {
      type: 'ORTHO',
      eulerOrder: 'XYZ',
      eulerDeg: [45, 0, 45],
      pxPerMeter: 57.6,
    },
    projection,
    worldOriginM: [0, 0],
    bounds: [-12, -12, 12, 12],
    chunkGrid: {
      chunkSize: 1024,
      cols: 2,
      rows: 1,
      baseCol: spec.baseCol,
      baseRow: spec.baseRow,
    },
    assets: {
      baseUrl: `/visual-a01/regions/${spec.slug}`,
      scene: 'scene.webp',
      height: 'height.png',
      light: 'light.png',
    },
    chunks: [
      {
        col: 0,
        row: 0,
        key: 'c0_r0',
        scene: 'chunks/c0_r0_scene.webp',
        height: 'chunks/c0_r0_height.png',
        light: 'chunks/c0_r0_light.png',
        sceneBytes: 245000,
      },
      {
        col: 1,
        row: 0,
        key: 'c1_r0',
        scene: 'chunks/c1_r0_scene.webp',
        height: 'chunks/c1_r0_height.png',
        light: 'chunks/c1_r0_light.png',
        sceneBytes: 256000,
      },
    ],
    // 区域北侧布置两段建筑墙体，中间与主街通道保持畅通
    blocks: [
      {
        id: `blk-${tag}-west-hall`,
        label: `${spec.name}西厢房`,
        layer: 0,
        paddingMode: 'pre-padded',
        points: [
          [-6.5, 2.2],
          [-2.0, 2.2],
          [-2.0, 5.2],
          [-6.5, 5.2],
        ],
      },
      {
        id: `blk-${tag}-east-hall`,
        label: `${spec.name}东厢房`,
        layer: 0,
        paddingMode: 'pre-padded',
        points: [
          [1.6, 2.2],
          [6.2, 2.2],
          [6.2, 5.2],
          [1.6, 5.2],
        ],
      },
    ],
    junctions: [
      { id: `jnc-${tag}-west`, x: -5.5, y: 0.0, layer: 0 },
      { id: `jnc-${tag}-center`, x: -0.2, y: 0.0, layer: 0 },
      { id: `jnc-${tag}-gate`, x: -0.2, y: 3.4, layer: 0 },
      { id: `jnc-${tag}-east`, x: 5.5, y: 0.0, layer: 0 },
    ],
    landmarks: [
      {
        id: `lm-${tag}-main`,
        name: spec.landmarkName,
        kind: spec.landmarkKind,
        x: -0.2,
        y: 0.0,
        layer: 0,
      },
      {
        id: `lm-${tag}-east-corner`,
        name: `${spec.name}东口`,
        kind: 'landmark',
        x: 5.5,
        y: 0.0,
        layer: 0,
      },
    ],
    spawns: [
      {
        id: `spn-${tag}-guard`,
        name: `${spec.name}巡逻守卫`,
        kind: 'npc',
        x: -0.2,
        y: 0.5,
        radius: 1.0,
        templateId: 'npc-city-guard',
        count: 1,
        layer: 0,
      },
    ],
    atmosphereZones: [
      {
        id: `atm-${tag}-lantern`,
        name: `${spec.name}街口灯笼`,
        kind: 'lantern',
        x: -1.6,
        y: 1.6,
        radius: 2.4,
        intensity: 0.9,
        layer: 0,
      },
      {
        id: `atm-${tag}-wind`,
        name: `${spec.name}穿堂微风`,
        kind: 'wind',
        x: 0.0,
        y: 0.0,
        radius: 3.0,
        intensity: 0.6,
        layer: 0,
      },
    ],
    calibrationAnchors: [
      makeAnchor('原点', [0, 0]),
      makeAnchor('X 轴', [1, 0]),
      makeAnchor('Y 轴', [0, 1]),
      makeAnchor('复核点', [-3.5, 2.5]),
    ],
  };
}

describe('大主城 A01~A06 多区域自动拼装清单与跨区寻路', () => {
  it('6 份 2×1 区域自动拼装为 4×3（12 块）大主城清单，汇总 FNV-1a navVersions 与阻挡/灯源/地标', () => {
    const metas = CITY_CORE_SPECS.map((spec) => createCityRegionMetaFixture(spec));
    for (const meta of metas) {
      expect(validateRegionMetaAgainstContract(meta)).toEqual([]);
    }

    const manifest = createWorldManifestFromRegionMetas(metas, {
      worldId: 'linchuan-city-core',
      name: '临川大主城 (A01~A06)',
    });

    // 1. 自动归一化全局网格尺寸 4×3，chunkSize = 1024
    expect(manifest.grid.chunkSize).toBe(1024);
    expect(manifest.grid.cols).toBe(4);
    expect(manifest.grid.rows).toBe(3);

    // 2. 挂载全部 12 个独立 1024×1024 分块（c0_r0 ~ c3_r2）
    const expectedKeys = [
      'c0_r0', 'c1_r0', 'c2_r0', 'c3_r0',
      'c0_r1', 'c1_r1', 'c2_r1', 'c3_r1',
      'c0_r2', 'c1_r2', 'c2_r2', 'c3_r2',
    ].sort();
    expect(Object.keys(manifest.chunks).sort()).toEqual(expectedKeys);
    expect(manifest.chunks['c2_r1'].sceneUrl).toBe('/visual-a01/regions/city-a03/chunks/c0_r0_scene.webp');
    expect(manifest.chunks['c3_r1'].sourceOffsetX).toBe(3072);
    expect(manifest.chunks['c3_r1'].sourceOffsetY).toBe(1024);
    expect(manifest.chunks['c3_r2'].sourceOffsetX).toBe(3072);
    expect(manifest.chunks['c3_r2'].sourceOffsetY).toBe(2048);

    // 3. 合并 6 个区域的 FNV-1a navVersions
    expect(Object.keys(manifest.navVersions).sort()).toEqual(['A01', 'A02', 'A03', 'A04', 'A05', 'A06']);
    for (const [regionId, navVersion] of Object.entries(manifest.navVersions)) {
      expect(navVersion).toMatch(new RegExp(`^${regionId.toLowerCase()}-r1-[0-9a-f]{8}$`));
    }

    // 4. 汇总全部阻挡（6×2）、灯源（6×1）、风区（6×1）、地标（6×2）及跨区接缝中继路点
    expect(manifest.blocks).toHaveLength(12);
    expect(manifest.lanterns).toHaveLength(6);
    expect(manifest.windZones).toHaveLength(6);
    expect(manifest.landmarks).toHaveLength(12);
    // 原始路点 6×4 = 24，加上自动生成的跨区接缝中继路点，且每个路点都不落入阻挡区
    expect(manifest.junctions.length).toBeGreaterThan(24);
    for (const j of manifest.junctions) {
      expect(isWorldPointWalkable(manifest, j)).toBe(true);
    }

    // 5. 自动挑选出生点精准落在 A03 临川中心广场
    const spawn = pickManifestSpawnPoint(manifest);
    const a03Plaza = manifest.landmarks.find((lm) => lm.id === 'A03:lm-a03-main')!;
    expect(spawn).toEqual({ x: a03Plaza.x, y: a03Plaza.y });
  });

  it('跨区连续寻路：西北 A06 → 中部 A03 广场 → 东南 A01 东门全线连通且全程不穿任何建筑阻挡', () => {
    const metas = CITY_CORE_SPECS.map((spec) => createCityRegionMetaFixture(spec));
    const manifest = createWorldManifestFromRegionMetas(metas, {
      worldId: 'linchuan-city-core',
      name: '临川大主城 (A01~A06)',
    });
    const router = createWorldRouter(manifest);

    const a06Landmark = manifest.landmarks.find((lm) => lm.id === 'A06:lm-a06-main')!;
    const a03Plaza = manifest.landmarks.find((lm) => lm.id === 'A03:lm-a03-main')!;
    const a01Gate = manifest.landmarks.find((lm) => lm.id === 'A01:lm-a01-main')!;

    expect(a06Landmark).toBeDefined();
    expect(a03Plaza).toBeDefined();
    expect(a01Gate).toBeDefined();

    const assertValidPath = (from: { x: number; y: number }, to: { x: number; y: number }) => {
      const path = router(from, to);
      expect(path.length).toBeGreaterThan(0);
      expect(path[path.length - 1].x).toBeCloseTo(to.x, 1);
      expect(path[path.length - 1].y).toBeCloseTo(to.y, 1);

      let prev = from;
      for (const pt of path) {
        expect(isWorldPointWalkable(manifest, pt)).toBe(true);
        expect(isWorldSegmentClear(manifest, prev, pt)).toBe(true);
        prev = pt;
      }
    };

    // 分段跨区巡游 + 对角全城直达
    assertValidPath(a06Landmark, a03Plaza);
    assertValidPath(a03Plaza, a01Gate);
    assertValidPath(a06Landmark, a01Gate);

    // 建筑阻挡体内部严格拒绝落脚与寻路
    const a03WestWall = manifest.blocks.find((b) => b.id === 'A03:blk-a03-west-hall')!;
    const wallCenter = {
      x: a03WestWall.points.reduce((s, p) => s + p[0], 0) / a03WestWall.points.length,
      y: a03WestWall.points.reduce((s, p) => s + p[1], 0) / a03WestWall.points.length,
    };
    expect(isWorldPointWalkable(manifest, wallCenter)).toBe(false);
    expect(router(a06Landmark, wallCenter)).toEqual([]);
  });

  it('严格拒绝块坐标冲突、重复 regionId 与空列表输入', () => {
    const a06 = createCityRegionMetaFixture(CITY_CORE_SPECS[0]);
    // 构造与 A06 (c0_r0, c1_r0) 在 c1_r0 发生重叠的非法区域
    const overlapping = createCityRegionMetaFixture({
      regionId: 'A05_CONFLICT',
      slug: 'city-a05-conflict',
      name: '重叠测试区',
      landmarkName: '重叠地标',
      landmarkKind: 'landmark',
      baseCol: 1,
      baseRow: 0,
    });

    expect(() => createWorldManifestFromRegionMetas([a06, overlapping])).toThrow(/分块坐标冲突.*c1_r0/);

    // 重复 regionId 必须被拒绝
    const duplicateId = createCityRegionMetaFixture({
      ...CITY_CORE_SPECS[1],
      regionId: 'A06',
    });
    expect(() => createWorldManifestFromRegionMetas([a06, duplicateId])).toThrow(/重复的区域标识.*A06/);

    // 空数组必须被拒绝
    expect(() => createWorldManifestFromRegionMetas([])).toThrow(/至少需要 1 份 RegionMetaV1/);
  });

  it('真实 Blender 产物 workbench-street/region.meta.json 单区传入 createWorldManifestFromRegionMetas 无缝工作', () => {
    const realMeta = realWorkbenchMetaRaw as unknown as RegionMetaV1;
    const manifest = createWorldManifestFromRegionMetas([realMeta]);

    expect(manifest.grid.chunkSize).toBe(1024);
    expect(manifest.grid.cols).toBe(2);
    expect(manifest.grid.rows).toBe(1);
    expect(Object.keys(manifest.chunks).sort()).toEqual(['c0_r0', 'c1_r0']);
    expect(manifest.blocks).toHaveLength(3);
    expect(manifest.lanterns).toHaveLength(5);
    expect(manifest.navVersions[realMeta.regionId]).toMatch(/^r1-[0-9a-f]{8}$/);

    // 自动出生点落在主街西口 spawn 地标，且可寻路至双层客栈入口
    const spawn = pickManifestSpawnPoint(manifest);
    const kezhanDoor = manifest.landmarks.find((lm) => lm.id.includes('bldg_kezhan_01:door_0'))!;
    expect(isWorldPointWalkable(manifest, spawn)).toBe(true);
    expect(kezhanDoor).toBeDefined();

    const router = createWorldRouter(manifest);
    const path = router(spawn, kezhanDoor);
    expect(path.length).toBeGreaterThan(0);
    let prev = spawn;
    for (const pt of path) {
      expect(isWorldPointWalkable(manifest, pt)).toBe(true);
      expect(isWorldSegmentClear(manifest, prev, pt)).toBe(true);
      prev = pt;
    }
  });

  it('cityCoreAtlas.ts 注册表与异步加载器：全齐时一键装配 12 块，部分缺失时清晰报错，单区支持独立加载', async () => {
    expect(CITY_CORE_REGION_URLS).toEqual([
      '/visual-a01/regions/city-a06/region.meta.json',
      '/visual-a01/regions/city-a05/region.meta.json',
      '/visual-a01/regions/city-a04/region.meta.json',
      '/visual-a01/regions/city-a03/region.meta.json',
      '/visual-a01/regions/city-a02/region.meta.json',
      '/visual-a01/regions/city-a01/region.meta.json',
    ]);

    const fixtureByUrl = new Map<string, RegionMetaV1>(
      CITY_CORE_SPECS.map((spec) => [
        `/visual-a01/regions/${spec.slug}/region.meta.json`,
        createCityRegionMetaFixture(spec),
      ])
    );

    // 1. 全部 6 份就绪时，并发拉取并装配完整 12 块大主城
    const okFetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const data = fixtureByUrl.get(url);
      if (!data) return new Response('Not Found', { status: 404 });
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const fullRes = await loadCityCoreWorldManifest({ fetcher: okFetcher });
    expect(fullRes.loadedCount).toBe(6);
    expect(fullRes.errors).toEqual([]);
    expect(fullRes.manifest).toBeDefined();
    expect(fullRes.manifest?.worldId).toBe('linchuan-city-core');
    expect(Object.keys(fullRes.manifest?.chunks ?? {})).toHaveLength(12);

    // 2. 部分区域缺失（例如 city-a05 返回 404、city-a02 返回 SPA HTML 回退页）时清晰报错
    const partialFetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('city-a05')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('city-a02')) {
        return new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      const data = fixtureByUrl.get(url);
      return new Response(JSON.stringify(data), { status: 200 });
    }) as typeof fetch;

    const partialRes = await loadCityCoreWorldManifest({ fetcher: partialFetcher });
    expect(partialRes.manifest).toBeUndefined();
    expect(partialRes.loadedCount).toBe(4);
    expect(partialRes.errors.length).toBeGreaterThanOrEqual(3);
    expect(partialRes.errors[0]).toContain('4/6');

    // 3. 单区快速拉取（支持 workbench-street 及非零 baseCol 的单个 city-a03 归一化为 2×1）
    const singleFetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('workbench-street')) {
        return new Response(JSON.stringify(realWorkbenchMetaRaw), { status: 200 });
      }
      const data = fixtureByUrl.get(url);
      if (!data) return new Response('Not Found', { status: 404 });
      return new Response(JSON.stringify(data), { status: 200 });
    }) as typeof fetch;

    const wbRes = await loadSingleRegionWorldManifest('/visual-a01/regions/workbench-street/region.meta.json', {
      fetcher: singleFetcher,
    });
    expect(wbRes.error).toBeUndefined();
    expect(wbRes.manifest?.grid.cols).toBe(2);
    expect(wbRes.manifest?.grid.rows).toBe(1);

    const a03SingleRes = await loadSingleRegionWorldManifest('/visual-a01/regions/city-a03/region.meta.json', {
      fetcher: singleFetcher,
    });
    expect(a03SingleRes.error).toBeUndefined();
    expect(a03SingleRes.manifest?.grid.cols).toBe(2);
    expect(a03SingleRes.manifest?.grid.rows).toBe(1);
    expect(Object.keys(a03SingleRes.manifest?.chunks ?? {}).sort()).toEqual(['c0_r0', 'c1_r0']);
  });

  it('真实 Blender 产物全城联调：A01~A06 六份 region.meta.json 自动拼装为 4×3 大主城且全城跨区连续寻路通过', () => {
    const realMetas = [
      realCityA06Raw,
      realCityA05Raw,
      realCityA04Raw,
      realCityA03Raw,
      realCityA02Raw,
      realCityA01Raw,
    ] as unknown as RegionMetaV1[];

    for (const meta of realMetas) {
      expect(validateRegionMetaAgainstContract(meta)).toEqual([]);
    }

    const manifest = createWorldManifestFromRegionMetas(realMetas, {
      worldId: 'linchuan-city-core',
      name: '临川大主城 (A01~A06)',
    });
    expect(manifest.grid.cols).toBe(4);
    expect(manifest.grid.rows).toBe(3);
    expect(Object.keys(manifest.chunks)).toHaveLength(12);
    expect(Object.keys(manifest.navVersions)).toHaveLength(6);

    const spawn = pickManifestSpawnPoint(manifest);
    expect(isWorldPointWalkable(manifest, spawn)).toBe(true);

    const router = createWorldRouter(manifest);
    const a06Landmark = manifest.landmarks.find((lm) => lm.id.startsWith('city_a06_inn_quarter:'))!;
    const a04Landmark = manifest.landmarks.find((lm) => lm.id.startsWith('city_a04_west_market:'))!;
    const a03Landmark = manifest.landmarks.find((lm) => lm.id.startsWith('city_a03_central_plaza:'))!;
    const a05Landmark = manifest.landmarks.find((lm) => lm.id.startsWith('city_a05_east_market:'))!;
    const a02Landmark = manifest.landmarks.find((lm) => lm.id.startsWith('city_a02_east_street:'))!;
    const a01Landmark = manifest.landmarks.find((lm) => lm.id.startsWith('city_a01_east_gate:'))!;

    // 从 A06 客栈依次走通 A04 西市 → A03 中心广场 → A05 东市 → A02 东门主街 → A01 古城东门
    const routeChain = [a06Landmark, a04Landmark, a03Landmark, a05Landmark, a02Landmark, a01Landmark];
    for (let i = 0; i < routeChain.length - 1; i++) {
      const from = routeChain[i];
      const to = routeChain[i + 1];
      const path = router(from, to);
      expect(path.length).toBeGreaterThan(0);
      let prev = { x: from.x, y: from.y };
      for (const pt of path) {
        expect(isWorldPointWalkable(manifest, pt)).toBe(true);
        expect(isWorldSegmentClear(manifest, prev, pt)).toBe(true);
        prev = pt;
      }
    }
  });

  it('阶段 3 城郊回正联调：真实 B00 城外官道 + B01 竹溪石桥拼装为 2×2 无缝城郊，官道过拱桥直通南岸且溪流非桥段禁涉水', async () => {
    expect(SUBURB_EAST_REGION_URLS).toEqual([
      '/visual-a01/regions/suburb-b00/region.meta.json',
      '/visual-a01/regions/suburb-b01/region.meta.json',
    ]);

    const realSuburbMetas = [realSuburbB00Raw, realSuburbB01Raw] as unknown as RegionMetaV1[];
    for (const meta of realSuburbMetas) {
      expect(validateRegionMetaAgainstContract(meta)).toEqual([]);
    }

    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('suburb-b00')) return new Response(JSON.stringify(realSuburbB00Raw), { status: 200 });
      if (url.includes('suburb-b01')) return new Response(JSON.stringify(realSuburbB01Raw), { status: 200 });
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const loaded = await loadSuburbEastWorldManifest({ fetcher });
    expect(loaded.errors).toEqual([]);
    expect(loaded.loadedCount).toBe(2);
    const manifest = loaded.manifest!;
    expect(manifest.grid.cols).toBe(2);
    expect(manifest.grid.rows).toBe(2);
    expect(Object.keys(manifest.chunks).sort()).toEqual(['c0_r0', 'c0_r1', 'c1_r0', 'c1_r1']);

    const b00Fork = manifest.landmarks.find((lm) => lm.id === 'suburb_b00_official_road:lm_b00_fork_spawn')!;
    const b01Cross = manifest.landmarks.find((lm) => lm.id === 'suburb_b01_bamboo_bridge:lm_b01_crossroads_spawn')!;
    const b01SouthBank = manifest.landmarks.find((lm) => lm.id === 'suburb_b01_bamboo_bridge:lm_b01_south_bank_fork')!;
    expect(b00Fork).toBeDefined();
    expect(b01Cross).toBeDefined();
    expect(b01SouthBank).toBeDefined();

    // 1. B00 官道驿亭岔口 → B01 三岔口 → 过青石单孔拱桥抵达南岸岔口全线畅通
    const router = createWorldRouter(manifest);
    for (const [from, to] of [
      [b00Fork, b01Cross],
      [b01Cross, b01SouthBank],
      [b00Fork, b01SouthBank],
    ]) {
      const path = router(from, to);
      expect(path.length).toBeGreaterThan(0);
      let prev = { x: from.x, y: from.y };
      for (const pt of path) {
        expect(isWorldPointWalkable(manifest, pt)).toBe(true);
        expect(isWorldSegmentClear(manifest, prev, pt)).toBe(true);
        prev = pt;
      }
    }

    // 2. 溪流上游深水河道必须被阻挡，禁止玩家不走拱桥直接涉水穿河
    const streamBlock = manifest.blocks.find((b) => b.id.includes('blk_b01_stream_upper'))!;
    expect(streamBlock).toBeDefined();
    const streamCenter = {
      x: streamBlock.points.reduce((s, p) => s + p[0], 0) / streamBlock.points.length,
      y: streamBlock.points.reduce((s, p) => s + p[1], 0) / streamBlock.points.length,
    };
    expect(isWorldPointWalkable(manifest, streamCenter)).toBe(false);
  });
});
