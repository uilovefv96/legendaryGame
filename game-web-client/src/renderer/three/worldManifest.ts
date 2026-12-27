import {
  createA01EditorDocument,
  exportDualPayloads,
  isPointInPolygon,
  projectWorldToPixel,
  rectToPolygon,
  segmentsIntersect,
  type ClientMapExport,
} from '../../editor/mapEditorModel';
import { buildRoutes, type StreetPoint } from '../../state/streetNavigation';
import type { LocalWindZone } from './windField';
import type { WorldLanternSource, WorldWaterZone } from './worldAtmosphere';
import { chunkKey, type WorldChunkGridConfig } from './worldChunkManager';
import {
  DEFAULT_WORLD_PROPS,
  type WorldPropPlacement,
  type WorldPropPrefabId,
} from './worldPropsCatalog';

/** 编辑器导出包向大世界预览热重载的本地存储键（仅用于本机联调复现）。 */
export const EDITOR_PREVIEW_EXPORT_STORAGE_KEY = 'legendary.map.previewClientExport.v1';

export function saveEditorExportForWorldPreview(clientMap: ClientMapExport): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(EDITOR_PREVIEW_EXPORT_STORAGE_KEY, JSON.stringify(clientMap));
}

export function loadEditorExportForWorldPreview(): { client?: ClientMapExport; error?: string } {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  const raw = window.localStorage.getItem(EDITOR_PREVIEW_EXPORT_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as ClientMapExport;
    if (parsed.schema !== 'legendary.map.client.v1' || !parsed.sceneId || !parsed.projection) {
      return { error: '本地编辑器导出包格式不兼容，已回退内置 A01' };
    }
    return { client: parsed };
  } catch {
    return { error: '本地编辑器导出包解析失败，已回退内置 A01' };
  }
}

export function clearEditorExportForWorldPreview(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.removeItem(EDITOR_PREVIEW_EXPORT_STORAGE_KEY);
}

export type WorldZoneBiome = 'city-gate' | 'official-road' | 'bamboo-stream' | 'wild-woods';

/** 单个 1024 标准块的清单条目：支持挂真实 Blender 烘图分层，未配置时自动降级程序化无缝块。 */
export interface WorldChunkManifestEntry {
  col: number;
  row: number;
  biome: WorldZoneBiome;
  title: string;
  /** 可选真实底图与分层图（6800 烘出 B01 等新块后直接填入即可零代码上线）。 */
  sceneUrl?: string;
  heightUrl?: string;
  lightUrl?: string;
  /** 源图裁切/映射参数（用于把整张 A01 等连续图无损映射到所属分块）。 */
  sourceWidth?: number;
  sourceHeight?: number;
  sourceOffsetX?: number;
  sourceOffsetY?: number;
  /** 高度图最大海拔（逻辑像素），用于多角色前景遮挡计算。 */
  heightRisePx?: number;
}

/** 转换到全局大世界逻辑像素坐标系下的多边形阻挡体。 */
export interface WorldPixelBlock {
  id: string;
  regionId: string;
  label: string;
  points: Array<[number, number]>;
}

/** 全局大世界地标（用于跨块快捷定位与巡游）。 */
export interface WorldLandmarkPoint {
  id: string;
  name: string;
  x: number;
  y: number;
  chunkKey: string;
}

export interface WorldStreamManifest {
  worldId: string;
  name: string;
  /** 记录实际加载的来源与修订（如「内置 A01」或「编辑器导出包」），便于实景复核。 */
  sourceLabel: string;
  grid: WorldChunkGridConfig;
  /** 已挂载区域的同源导航版本列表（直接来自地图编辑器 P0/P1 导出包）。 */
  navVersions: Record<string, string>;
  chunks: Record<string, WorldChunkManifestEntry>;
  blocks: WorldPixelBlock[];
  junctions: StreetPoint[];
  landmarks: WorldLandmarkPoint[];
  /** 来自编辑器氛围区与桥头预置的夜间灯笼暖光光源。 */
  lanterns: WorldLanternSource[];
  /** 来自编辑器氛围区与竹溪预置的局部风区（行波风场增强）。 */
  windZones: LocalWindZone[];
  /** 来自编辑器氛围区与竹溪预置的水域波纹区（自动排除桥面）。 */
  waterZones: WorldWaterZone[];
  /** 大世界 2.5D 场景摆件列表（合并编辑器 P2 摆放与城郊/竹溪/营地默认布景）。 */
  props: WorldPropPlacement[];
}

/**
 * 将地图编辑器 P0 导出的 ClientMapExport 投影并挂载到大世界全局逻辑像素空间中。
 * 保证编辑器里标注的多边形阻挡、路点、地标与大世界运行态 1:1 严格同源。
 */
export function mountClientMapIntoWorld(
  clientMap: ClientMapExport,
  offsetX: number,
  offsetY: number
): {
  blocks: WorldPixelBlock[];
  junctions: StreetPoint[];
  landmarks: Array<{ id: string; name: string; x: number; y: number }>;
  lanterns: WorldLanternSource[];
  windZones: LocalWindZone[];
  waterZones: WorldWaterZone[];
  props: WorldPropPlacement[];
} {
  const reviewPadX = ((clientMap.projection.reviewWidth || clientMap.projection.width) - clientMap.projection.width) / 2;
  const toWorldPx = (x: number, y: number): [number, number] => {
    const p = projectWorldToPixel(clientMap.projection, { x, y });
    return [Number((p.x + reviewPadX + offsetX).toFixed(2)), Number((p.y + offsetY).toFixed(2))];
  };

  const blocks: WorldPixelBlock[] = clientMap.blocks.map((b) => ({
    id: `${clientMap.sceneId}:${b.id}`,
    regionId: clientMap.sceneId,
    label: b.label,
    points: b.points.map(([x, y]) => toWorldPx(x, y)),
  }));

  const junctions: StreetPoint[] = clientMap.junctions.map((j) => {
    const [wx, wy] = toWorldPx(j.x, j.y);
    return { x: wx, y: wy };
  });

  const landmarks = clientMap.landmarks.map((lm) => {
    const [wx, wy] = toWorldPx(lm.x, lm.y);
    return { id: `${clientMap.sceneId}:${lm.id}`, name: lm.name, x: wx, y: wy };
  });

  const ppm = clientMap.projection.width / clientMap.projection.worldWidth;
  const lanterns: WorldLanternSource[] = (clientMap.atmosphereZones ?? [])
    .filter((az) => az.kind === 'lantern')
    .map((az) => {
      const [wx, wy] = toWorldPx(az.x, az.y);
      return {
        id: `${clientMap.sceneId}:${az.id}`,
        x: wx,
        y: wy,
        lampX: wx,
        lampY: wy - 76,
        radiusPx: Math.round(az.radius * ppm),
        intensity: az.intensity,
      };
    });

  const windZones: LocalWindZone[] = (clientMap.atmosphereZones ?? [])
    .filter((az) => az.kind === 'wind')
    .map((az) => {
      const [wx, wy] = toWorldPx(az.x, az.y);
      return {
        id: `${clientMap.sceneId}:${az.id}`,
        x: wx,
        y: wy,
        radiusPx: Math.round(az.radius * ppm),
        intensity: az.intensity,
      };
    });

  const waterZones: WorldWaterZone[] = (clientMap.atmosphereZones ?? [])
    .filter((az) => az.kind === 'water')
    .map((az) => {
      const [wx, wy] = toWorldPx(az.x, az.y);
      const r = Math.max(36, Math.round(az.radius * ppm));
      return {
        id: `${clientMap.sceneId}:${az.id}`,
        minX: wx - r,
        maxX: wx + r,
        minY: wy - Math.round(r * 0.55),
        maxY: wy + Math.round(r * 0.55),
      };
    });

  const props: WorldPropPlacement[] = (clientMap.props ?? []).map((pr) => {
    const [wx, wy] = toWorldPx(pr.x, pr.y);
    return {
      id: `${clientMap.sceneId}:${pr.id}`,
      prefabId: pr.prefabId as WorldPropPrefabId,
      x: wx,
      y: wy,
      scale: pr.scale,
      flipX: pr.flipX,
    };
  });

  return { blocks, junctions, landmarks, lanterns, windZones, waterZones, props };
}

/** 判断大世界全局像素点是否可通行（在边界内且不落入任何阻挡多边形）。 */
export function isWorldPointWalkable(manifest: WorldStreamManifest, p: StreetPoint): boolean {
  const maxW = manifest.grid.cols * manifest.grid.chunkSize;
  const maxH = manifest.grid.rows * manifest.grid.chunkSize;
  if (p.x < 48 || p.x > maxW - 48 || p.y < 48 || p.y > maxH - 48) return false;
  return !manifest.blocks.some((b) => isPointInPolygon(p, b.points));
}

/** 判断大世界任意两点间的直线段是否畅通（不穿过任何跨块阻挡多边形）。 */
export function isWorldSegmentClear(manifest: WorldStreamManifest, a: StreetPoint, b: StreetPoint): boolean {
  const pa: [number, number] = [a.x, a.y];
  const pb: [number, number] = [b.x, b.y];
  for (const block of manifest.blocks) {
    if (isPointInPolygon(a, block.points) || isPointInPolygon(b, block.points)) return false;
    const pts = block.points;
    for (let i = 0; i < pts.length; i++) {
      if (segmentsIntersect(pa, pb, pts[i], pts[(i + 1) % pts.length])) return false;
    }
  }
  return true;
}

/** 构建大世界跨块多边形避障寻路器（支持 A01 → 官道 → B01 石桥 → 远郊全线连续寻路）。 */
export function createWorldRouter(manifest: WorldStreamManifest) {
  const allowed = (p: StreetPoint) => isWorldPointWalkable(manifest, p);
  const clear = (a: StreetPoint, b: StreetPoint) => isWorldSegmentClear(manifest, a, b);
  const validNodes = manifest.junctions.filter(allowed);
  const solver = buildRoutes(validNodes, allowed, clear);
  return (start: StreetPoint, end: StreetPoint): StreetPoint[] =>
    solver({ x: start.x, y: start.y }, { x: end.x, y: end.y });
}

export type WorldA01ArtRevision = 'props' | 'v2';

export interface WorldManifestOptions {
  /** A01 区域底图修订：'v2' 为最新风化与生活物件版，'props' 为首版石狮灯笼。 */
  a01Art?: WorldA01ArtRevision;
  /** 可选覆盖的编辑器客户端导出包（打通编辑 -> 导出 -> 大世界重载闭环）。 */
  clientOverride?: ClientMapExport;
}

/**
 * 构建默认连续城郊大世界清单（4×3 共 12 个 1024 标准块）：
 * - 优先消费编辑器导出的 ClientMapExport，否则回退内置 A01 同源客户端包；
 * - 预置 B01 竹溪石桥（c1_r1 / c2_r1）的溪水阻挡、水域波纹与石桥通行路点。
 */
export function createDefaultWorldManifest(options: WorldManifestOptions = {}): WorldStreamManifest {
  const a01Art: WorldA01ArtRevision = options.a01Art ?? 'props';
  const a01AssetDir = a01Art === 'v2' ? '/visual-a01/court-v2' : '/visual-a01/props';
  const grid: WorldChunkGridConfig = {
    chunkSize: 1024,
    cols: 4,
    rows: 3,
    preloadMargin: 1,
    maxCachedChunks: 8,
  };

  let a01Client: ClientMapExport;
  let sourceLabel: string;
  if (options.clientOverride) {
    a01Client = options.clientOverride;
    sourceLabel = `编辑器导出包 (${a01Client.navVersion})`;
  } else {
    const a01Export = exportDualPayloads(createA01EditorDocument());
    if (!a01Export.ok || !a01Export.client) {
      throw new Error('A01 初始地图包校验失败，无法挂载至大世界清单');
    }
    a01Client = a01Export.client;
    sourceLabel = `内置 A01 (${a01Client.navVersion})`;
  }
  const a01Mounted = mountClientMapIntoWorld(a01Client, 0, 120);

  const chunks: Record<string, WorldChunkManifestEntry> = {};
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const key = chunkKey(col, row);
      let biome: WorldZoneBiome = 'wild-woods';
      let title = '寒林练级区';
      if (col <= 1 && row === 0) {
        biome = 'city-gate';
        title = a01Art === 'v2' ? 'A01 · 古城门 V2' : 'A01 · 古城门主街';
      } else if (col >= 2 && row === 0) {
        biome = 'official-road';
        title = '城郊官道';
      } else if (row === 1 && col >= 1 && col <= 2) {
        biome = 'bamboo-stream';
        title = 'B01 · 竹溪石桥';
      }

      const entry: WorldChunkManifestEntry = { col, row, biome, title };
      // 将已验收的 A01 真实分层贴图直接挂载到 c0_r0，后续 B01 烘图按同格式填入即可
      if (col === 0 && row === 0) {
        entry.sceneUrl = `${a01AssetDir}/scene.png`;
        entry.heightUrl = `${a01AssetDir}/height.png`;
        entry.lightUrl = `${a01AssetDir}/light.png`;
        entry.sourceWidth = a01Client.projection.reviewWidth;
        entry.sourceHeight = a01Client.projection.height;
        entry.sourceOffsetX = 0;
        entry.sourceOffsetY = 120;
        entry.heightRisePx =
          (a01Client.projection.width / a01Client.projection.worldWidth) *
          a01Client.projection.heightRange /
          Math.SQRT2;
      }
      chunks[key] = entry;
    }
  }

  // B01 竹溪不可涉水区（东西两段溪流阻挡，中间留出石桥通道 x ∈ [1410, 1660]）
  const b01StreamBlocks: WorldPixelBlock[] = [
    {
      id: 'B01:stream-west',
      regionId: 'B01',
      label: '竹溪西段深水区',
      points: rectToPolygon(1024, 1480, 1410, 1720),
    },
    {
      id: 'B01:stream-east',
      regionId: 'B01',
      label: '竹溪东段深水区',
      points: rectToPolygon(1660, 1440, 2980, 1680),
    },
  ];

  // 连接 A01 → 城郊官道 → B01 石桥南北桥头 → 远郊练级区的跨块主干路点
  const crossChunkJunctions: StreetPoint[] = [
    { x: 860, y: 480 },   // A01 主街广场
    { x: 1180, y: 860 },  // A01 城南出口过渡点
    { x: 1535, y: 1320 }, // B01 北桥头
    { x: 1535, y: 1580 }, // B01 青石桥面中段
    { x: 1535, y: 1840 }, // B01 南桥头
    { x: 2450, y: 2150 }, // 寒林古道
    { x: 3520, y: 2580 }, // 远郊练级区
  ];

  const landmarks: WorldLandmarkPoint[] = [
    { id: 'world-a01-street', name: '城门区 (c0_r0)', x: 860, y: 480, chunkKey: 'c0_r0' },
    { id: 'world-b01-bridge', name: '竹溪石桥 (c1_r1)', x: 1535, y: 1580, chunkKey: 'c1_r1' },
    { id: 'world-wild-camp', name: '远郊练级 (c3_r2)', x: 3520, y: 2580, chunkKey: 'c3_r2' },
  ];

  const b01Lanterns: WorldLanternSource[] = [
    { id: 'B01:bridge-lantern-north', x: 1438, y: 1420, lampX: 1438, lampY: 1356, radiusPx: 165, intensity: 0.85 },
    { id: 'B01:bridge-lantern-south', x: 1632, y: 1742, lampX: 1632, lampY: 1678, radiusPx: 165, intensity: 0.85 },
    { id: 'CAMP:campfire-glow', x: 3425, y: 2495, lampX: 3425, lampY: 2465, radiusPx: 230, intensity: 0.98 },
  ];
  const b01WindZones: LocalWindZone[] = [
    { id: 'B01:stream-breeze', x: 1535, y: 1580, radiusPx: 520, intensity: 0.78 },
  ];
  // B01 溪流东西两段水域（严格排除青石桥面 x ∈ [1410, 1660]）
  const b01WaterZones: WorldWaterZone[] = [
    { id: 'B01:water-west', minX: 1024, maxX: 1410, minY: 1480, maxY: 1715 },
    { id: 'B01:water-east', minX: 1660, maxX: 2980, minY: 1455, maxY: 1690 },
  ];

  return {
    worldId: 'jianghu-suburb-01',
    name: '古城门至竹溪郊外（连续大世界）',
    sourceLabel,
    grid,
    navVersions: {
      [a01Client.sceneId]: a01Client.navVersion,
    },
    chunks,
    blocks: [...a01Mounted.blocks, ...b01StreamBlocks],
    junctions: [...a01Mounted.junctions, ...crossChunkJunctions],
    landmarks,
    lanterns: [...a01Mounted.lanterns, ...b01Lanterns],
    windZones: [...a01Mounted.windZones, ...b01WindZones],
    waterZones: [...a01Mounted.waterZones, ...b01WaterZones],
    props: [...a01Mounted.props, ...DEFAULT_WORLD_PROPS],
  };
}
