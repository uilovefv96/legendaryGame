import { describe, expect, it } from 'vitest';
import realWorkbenchMetaRaw from '../../visual-a01/regions/workbench-street/region.meta.json';
import {
  createWorldManifestFromRegionMeta,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
  mountRegionMetaIntoWorld,
} from '../renderer/three/worldManifest';
import {
  exportDualPayloads,
  importRegionMetaToEditorDocument,
  projectWorldToPixel,
  validateRegionMetaAgainstContract,
  type MapProjectionConfig,
  type RegionMetaV1,
} from './mapEditorModel';

/** 构造严格对齐 world-contract.json 的 2×1（2048×1024）主城验证街段 RegionMetaV1。 */
function createValidWorkbenchStreetMeta(): RegionMetaV1 {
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

  return {
    schema: 'legendary.region.meta.v1',
    contractSchema: 'legendary.world.contract.v1',
    regionId: 'A02_WORKBENCH_STREET',
    revision: 'workbench-street-r1',
    name: '主城模块化验证街段',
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
      baseCol: 0,
      baseRow: 0,
    },
    assets: {
      baseUrl: '/visual-a01/regions/workbench-street',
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
        sceneBytes: 248000,
        sha256: { scene: 'aaa111', height: 'bbb222', light: 'ccc333' },
      },
      {
        col: 1,
        row: 0,
        key: 'c1_r0',
        scene: 'chunks/c1_r0_scene.webp',
        height: 'chunks/c1_r0_height.png',
        light: 'chunks/c1_r0_light.png',
        sceneBytes: 262400,
        sha256: { scene: 'ddd444', height: 'eee555', light: 'fff666' },
      },
    ],
    // 街道北侧建筑左右两翼墙体，中间 x ∈ (-2.2, 1.2) 留出完整门口通道
    blocks: [
      {
        id: 'blk-street-inn-west',
        label: '北侧客栈西翼墙体',
        layer: 0,
        paddingMode: 'pre-padded',
        points: [
          [-7.0, 2.2],
          [-2.2, 2.2],
          [-2.2, 6.2],
          [-7.0, 6.2],
        ],
      },
      {
        id: 'blk-street-inn-east',
        label: '北侧客栈东翼墙体',
        layer: 0,
        paddingMode: 'pre-padded',
        points: [
          [1.2, 2.2],
          [6.5, 2.2],
          [6.5, 6.2],
          [1.2, 6.2],
        ],
      },
    ],
    junctions: [
      { id: 'jnc-street-west', x: -6.0, y: 0.0, layer: 0 },
      { id: 'jnc-street-mid', x: -0.5, y: 0.0, layer: 0 },
      { id: 'jnc-inn-doorway', x: -0.5, y: 3.5, layer: 0 },
      { id: 'jnc-inn-courtyard', x: -0.5, y: 5.5, layer: 0 },
      { id: 'jnc-street-east', x: 6.0, y: 0.0, layer: 0 },
    ],
    landmarks: [
      { id: 'lm-street-west', name: '西街口', kind: 'spawn', x: -6.0, y: 0.0, layer: 0 },
      { id: 'lm-inn-door', name: '客栈门口', kind: 'landmark', x: -0.5, y: 3.5, layer: 0 },
      { id: 'lm-inn-yard', name: '客栈后院', kind: 'landmark', x: -0.5, y: 5.5, layer: 0 },
      { id: 'lm-street-east', name: '东街口', kind: 'landmark', x: 6.0, y: 0.0, layer: 0 },
    ],
    spawns: [
      {
        id: 'spn-inn-keeper',
        name: '客栈掌柜迎宾区',
        kind: 'npc',
        x: -0.5,
        y: 1.0,
        radius: 1.0,
        templateId: 'npc-inn-keeper',
        count: 1,
        layer: 0,
      },
    ],
    atmosphereZones: [
      {
        id: 'atm-inn-lantern-west',
        name: '客栈西檐灯笼',
        kind: 'lantern',
        x: -2.0,
        y: 1.8,
        radius: 2.2,
        intensity: 0.9,
        layer: 0,
      },
      {
        id: 'atm-street-breeze',
        name: '主街穿堂风',
        kind: 'wind',
        x: 0.0,
        y: 0.0,
        radius: 3.2,
        intensity: 0.65,
        layer: 0,
      },
    ],
    calibrationAnchors: [
      makeAnchor('原点', [0, 0]),
      makeAnchor('X 轴', [1, 0]),
      makeAnchor('Y 轴', [0, 1]),
      makeAnchor('西侧校验点', [-4, 3]),
    ],
    dependencies: {
      recipe: 'tools/map-pipeline/recipes/workbench_street.json',
      buildings: [{ instanceId: 'inn-01', recipeId: 'wuxia-inn-2f', revision: 'r1' }],
      partsUsed: ['roof_eave_grey', 'wood_door_double'],
    },
  };
}

describe('region.meta.json 硬契约校验与自动导流链路', () => {
  it('2×1（2048×1024）主城验证街段全链路贯通：契约校验 → 编辑器文档 → 双端同源导出 → 自动挂载 2 个 1024 分块', () => {
    const meta = createValidWorkbenchStreetMeta();

    // 1. 契约校验零违规
    expect(validateRegionMetaAgainstContract(meta)).toEqual([]);

    // 2. 无损导入 MapEditorDocument 并解析相对资源路径
    const imported = importRegionMetaToEditorDocument(meta);
    expect(imported.ok).toBe(true);
    expect(imported.issues).toEqual([]);
    expect(imported.doc).toBeDefined();
    const doc = imported.doc!;
    expect(doc.sceneId).toBe('A02_WORKBENCH_STREET');
    expect(doc.revision).toBe('workbench-street-r1');
    expect(doc.assets.scene).toBe('/visual-a01/regions/workbench-street/scene.webp');
    expect(doc.assets.height).toBe('/visual-a01/regions/workbench-street/height.png');
    expect(doc.assets.light).toBe('/visual-a01/regions/workbench-street/light.png');
    expect(doc.blocks).toHaveLength(2);
    expect(doc.junctions).toHaveLength(5);
    expect(doc.landmarks).toHaveLength(4);
    expect(doc.atmosphereZones).toHaveLength(2);

    // 3. 送入 exportDualPayloads() 生成同源 client.json 与定点 server.json
    const exported = exportDualPayloads(doc);
    expect(exported.ok).toBe(true);
    expect(exported.issues).toEqual([]);
    expect(exported.navVersion).toMatch(/^workbench-street-r1-[0-9a-f]{8}$/);
    expect(exported.client?.navVersion).toBe(exported.navVersion);
    expect(exported.server?.navVersion).toBe(exported.navVersion);
    expect(exported.server?.unitScale).toBe(100);
    expect('assets' in (exported.server ?? {})).toBe(false);

    // 4. 自动挂载至大世界网格（默认偏移 0,0 与指定偏移 2,1）
    const mounted = mountRegionMetaIntoWorld(meta);
    const expectedRise = (57.6 * 12) / Math.SQRT2;
    expect(mounted.navVersion).toBe(exported.navVersion);
    expect(Object.keys(mounted.chunks).sort()).toEqual(['c0_r0', 'c1_r0']);
    expect(mounted.chunks.c0_r0).toMatchObject({
      col: 0,
      row: 0,
      biome: 'city-gate',
      sceneUrl: '/visual-a01/regions/workbench-street/chunks/c0_r0_scene.webp?v=aaa111',
      heightUrl: '/visual-a01/regions/workbench-street/chunks/c0_r0_height.png?v=bbb222',
      lightUrl: '/visual-a01/regions/workbench-street/chunks/c0_r0_light.png?v=ccc333',
      sourceWidth: 1024,
      sourceHeight: 1024,
      sourceOffsetX: 0,
      sourceOffsetY: 0,
    });
    expect(mounted.chunks.c0_r0.heightRisePx).toBeCloseTo(expectedRise, 6);
    expect(mounted.chunks.c1_r0).toMatchObject({
      col: 1,
      row: 0,
      sourceWidth: 1024,
      sourceHeight: 1024,
      sourceOffsetX: 1024,
      sourceOffsetY: 0,
    });
    expect(mounted.blocks).toHaveLength(2);
    expect(mounted.junctions).toHaveLength(5);
    expect(mounted.landmarks).toHaveLength(4);
    expect(mounted.lanterns).toHaveLength(1);
    expect(mounted.windZones).toHaveLength(1);

    // 指定全局网格偏移 (baseCol=2, baseRow=1) 时自动平移分块与像素坐标
    const offsetMounted = mountRegionMetaIntoWorld(meta, { baseCol: 2, baseRow: 1 });
    expect(Object.keys(offsetMounted.chunks).sort()).toEqual(['c2_r1', 'c3_r1']);
    expect(offsetMounted.chunks.c2_r1.sourceOffsetX).toBe(2048);
    expect(offsetMounted.chunks.c2_r1.sourceOffsetY).toBe(1024);
    expect(offsetMounted.chunks.c3_r1.sourceOffsetX).toBe(3072);
    expect(offsetMounted.chunks.c3_r1.sourceOffsetY).toBe(1024);
    expect(offsetMounted.junctions[0].x).toBeCloseTo(mounted.junctions[0].x + 2048, 2);
    expect(offsetMounted.junctions[0].y).toBeCloseTo(mounted.junctions[0].y + 1024, 2);
  });

  it('严格拦截所有违反 world-contract.json 硬契约的非法输入', () => {
    // 1. 错误相机俯角 [42, 0, 45]
    const badAngle = createValidWorkbenchStreetMeta();
    badAngle.camera.eulerDeg = [42, 0, 45];
    const angleIssues = validateRegionMetaAgainstContract(badAngle);
    expect(angleIssues.some((i) => i.code === 'INVALID_CAMERA_EULER_DEG')).toBe(true);
    expect(importRegionMetaToEditorDocument(badAngle).ok).toBe(false);

    // 2. 缩窄高度上限 heightRange: 6.5
    const badHeight = createValidWorkbenchStreetMeta();
    badHeight.projection.heightRange = 6.5;
    const heightIssues = validateRegionMetaAgainstContract(badHeight);
    expect(heightIssues.some((i) => i.code === 'INVALID_HEIGHT_RANGE')).toBe(true);

    // 3. 非 1024 拉伸分辨率 1344×756
    const stretched = createValidWorkbenchStreetMeta();
    stretched.projection.width = 1344;
    stretched.projection.height = 756;
    stretched.projection.reviewWidth = 1344;
    stretched.projection.worldWidth = 1344 / 57.6;
    const aspectIssues = validateRegionMetaAgainstContract(stretched);
    expect(aspectIssues.some((i) => i.code === 'INVALID_ASPECT_OR_GRID')).toBe(true);

    // 4. 单块超 500 KB 红线（sceneBytes: 600000）
    const oversizedChunk = createValidWorkbenchStreetMeta();
    oversizedChunk.chunks[1].sceneBytes = 600000;
    const bytesIssues = validateRegionMetaAgainstContract(oversizedChunk);
    expect(bytesIssues.some((i) => i.code === 'CHUNK_BYTES_EXCEEDED')).toBe(true);

    // 5. 标定锚点像素漂移超阈值（> 0.05 px）
    const drifted = createValidWorkbenchStreetMeta();
    drifted.calibrationAnchors![0].pixel = [
      drifted.calibrationAnchors![0].pixel[0] + 0.18,
      drifted.calibrationAnchors![0].pixel[1],
    ];
    const driftIssues = validateRegionMetaAgainstContract(drifted);
    expect(driftIssues.some((i) => i.code === 'CALIBRATION_DRIFT')).toBe(true);

    // 6. mountRegionMetaIntoWorld 遇到违规契约必须直接抛出错误，绝不静默放行
    expect(() => mountRegionMetaIntoWorld(badAngle)).toThrow(/INVALID_CAMERA_EULER_DEG/);
    expect(() => mountRegionMetaIntoWorld(badHeight)).toThrow(/INVALID_HEIGHT_RANGE/);
  });

  it('createWorldManifestFromRegionMeta 与 createWorldRouter：街道与建筑门口畅通，建筑墙体内不可落脚', () => {
    const meta = createValidWorkbenchStreetMeta();
    const manifest = createWorldManifestFromRegionMeta(meta);

    expect(manifest.grid.chunkSize).toBe(1024);
    expect(manifest.grid.cols).toBe(2);
    expect(manifest.grid.rows).toBe(1);
    expect(manifest.navVersions[meta.regionId]).toMatch(/^workbench-street-r1-[0-9a-f]{8}$/);
    expect(Object.keys(manifest.chunks).sort()).toEqual(['c0_r0', 'c1_r0']);

    const router = createWorldRouter(manifest);
    const toPx = (x: number, y: number) => projectWorldToPixel(meta.projection, { x, y });

    const streetWest = toPx(-6.0, 0.0);
    const streetEast = toPx(6.0, 0.0);
    const doorway = toPx(-0.5, 3.5);
    const courtyard = toPx(-0.5, 5.5);
    const insideWestWall = toPx(-4.5, 4.2);
    const insideEastWall = toPx(3.5, 4.2);

    // 街道、建筑门口与院内可通行；左右建筑墙体内部严格拒绝落脚
    expect(isWorldPointWalkable(manifest, streetWest)).toBe(true);
    expect(isWorldPointWalkable(manifest, doorway)).toBe(true);
    expect(isWorldPointWalkable(manifest, courtyard)).toBe(true);
    expect(isWorldPointWalkable(manifest, streetEast)).toBe(true);
    expect(isWorldPointWalkable(manifest, insideWestWall)).toBe(false);
    expect(isWorldPointWalkable(manifest, insideEastWall)).toBe(false);

    // 主街西端 → 建筑门口 → 客栈后院全线畅通，且每段均不穿墙
    const toCourtyard = router(streetWest, courtyard);
    expect(toCourtyard.length).toBeGreaterThan(0);
    expect(toCourtyard[toCourtyard.length - 1].x).toBeCloseTo(courtyard.x, 1);
    expect(toCourtyard[toCourtyard.length - 1].y).toBeCloseTo(courtyard.y, 1);

    let prev = streetWest;
    for (const pt of toCourtyard) {
      expect(isWorldPointWalkable(manifest, pt)).toBe(true);
      expect(isWorldSegmentClear(manifest, prev, pt)).toBe(true);
      prev = pt;
    }

    // 东街口 → 建筑门口同样双向可达
    const eastToDoor = router(streetEast, doorway);
    expect(eastToDoor.length).toBeGreaterThan(0);

    // 寻路到建筑墙体内部必须返回空路径
    expect(router(streetWest, insideWestWall)).toEqual([]);
    expect(router(streetWest, insideEastWall)).toEqual([]);
  });

  it('真实 Blender 产物联调：workbench-street/region.meta.json 全链路契约校验、编辑器双端导出与三栋建筑门口实走寻路通过', () => {
    const realMeta = realWorkbenchMetaRaw as unknown as RegionMetaV1;

    // 1. 严格通过 world-contract.json 全项校验（含非零 worldOriginM 下的 4 点仿射零漂移校验）
    const issues = validateRegionMetaAgainstContract(realMeta);
    expect(issues).toEqual([]);

    // 2. 自动导入为 MapEditorDocument 并直接通过双端同源导出（含 FNV-1a navVersion）
    const imported = importRegionMetaToEditorDocument(realMeta);
    expect(imported.ok).toBe(true);
    expect(imported.doc?.assets.scene).toBe('/visual-a01/regions/workbench-street/scene.webp');
    const exported = exportDualPayloads(imported.doc!);
    expect(exported.ok).toBe(true);
    expect(exported.issues).toEqual([]);
    expect(exported.server?.blocks).toHaveLength(3);

    // 3. 零手抄坐标挂载至大世界清单，验证民居/药铺/双层客栈门前均可从青石主街连通到达，建筑墙体内拒绝落脚
    const manifest = createWorldManifestFromRegionMeta(realMeta);
    expect(Object.keys(manifest.chunks).sort()).toEqual(['c0_r0', 'c1_r0']);
    expect(manifest.blocks).toHaveLength(3);
    expect(manifest.lanterns).toHaveLength(5);

    const router = createWorldRouter(manifest);
    const [ox, oy] = realMeta.worldOriginM;
    const toPx = (x: number, y: number) =>
      projectWorldToPixel(realMeta.projection, { x: x - ox, y: y - oy });

    const streetWest = toPx(-14.2, -2.2);
    const minjuDoor = toPx(-12.2, -0.07);
    const yaopuDoor = toPx(-1.8, -0.07);
    const kezhanDoor = toPx(9.15, -0.11);
    const insideKezhanWall = toPx(10.6, 3.9);

    expect(isWorldPointWalkable(manifest, streetWest)).toBe(true);
    expect(isWorldPointWalkable(manifest, minjuDoor)).toBe(true);
    expect(isWorldPointWalkable(manifest, yaopuDoor)).toBe(true);
    expect(isWorldPointWalkable(manifest, kezhanDoor)).toBe(true);
    expect(isWorldPointWalkable(manifest, insideKezhanWall)).toBe(false);

    expect(router(streetWest, minjuDoor).length).toBeGreaterThan(0);
    expect(router(streetWest, yaopuDoor).length).toBeGreaterThan(0);
    expect(router(streetWest, kezhanDoor).length).toBeGreaterThan(0);
    expect(router(streetWest, insideKezhanWall)).toEqual([]);
  });
});
