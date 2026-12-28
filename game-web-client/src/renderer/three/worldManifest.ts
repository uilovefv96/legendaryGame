import {
  exportDualPayloads,
  isPointWalkable,
  isPointInsideBounds,
  isPointBlocked,
  importRegionMetaToEditorDocument,
  isPointInPolygon,
  projectWorldToPixel,
  resolveRegionAssetUrl,
  segmentsIntersect,
  type ClientMapExport,
  type RegionMetaV1,
  type ServerMapExport,
} from '../../editor/mapEditorModel';
import { buildRoutes, type StreetPoint } from '../../state/streetNavigation';
import type { LocalWindZone } from './windField';
import type { WorldLanternSource, WorldWaterZone } from './worldAtmosphere';
import { chunkKey, worldPointToChunk, type WorldChunkGridConfig } from './worldChunkManager';
import type { WorldPropPlacement, WorldPropPrefabId } from './worldPropsCatalog';

export type WorldZoneBiome = 'city-gate' | 'official-road' | 'bamboo-stream' | 'wild-woods';

/** 单个 1024 标准块的清单条目：支持挂真实 Blender 烘图分层，未配置时自动降级程序化无缝块。 */
export interface WorldChunkManifestEntry {
  col: number;
  row: number;
  biome: WorldZoneBiome;
  title: string;
  /** 可选真实底图与分层图（烘出新块后直接填入即可零代码上线）。 */
  sceneUrl?: string;
  heightUrl?: string;
  lightUrl?: string;
  /** 可选离线烘焙/精绘的真实雪景底图与雪罩图（接入双态晴雪 Shader，缺省自动回退程序化雪罩）。 */
  snowSceneUrl?: string;
  snowMaskUrl?: string;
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
  /** 可选地标类型（来自 RegionMetaV1 / 编辑器导出），用于自动识别出生点与跨区传送点。 */
  kind?: 'spawn' | 'landmark' | 'portal';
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
  landmarks: Array<{ id: string; name: string; x: number; y: number; kind?: 'spawn' | 'landmark' | 'portal' }>;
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
    return { id: `${clientMap.sceneId}:${lm.id}`, name: lm.name, x: wx, y: wy, kind: lm.kind };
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

export interface MountRegionMetaOptions {
  baseCol?: number;
  baseRow?: number;
  /**
   * 是否将本区域的碰撞多边形裁剪到自身 2048×1024 局部切片矩形内（默认 true）。
   * 整城统一合烘（unifiedAtlasSource）多区联拼时必须传 false，并在整图总画幅上统一裁剪，
   * 否则跨区延伸但在相邻切片中真实渲染的建筑（如演武茶楼、广场东西侧院、马厩杂货院等）会被误裁成 0 碰撞。
   */
  clipBlocksToRegion?: boolean;
}

export interface MountedRegionMetaWorldData {
  regionId: string;
  revision: string;
  navVersion: string;
  client: ClientMapExport;
  server: ServerMapExport;
  chunks: Record<string, WorldChunkManifestEntry>;
  blocks: WorldPixelBlock[];
  junctions: StreetPoint[];
  landmarks: WorldLandmarkPoint[];
  lanterns: WorldLanternSource[];
  windZones: LocalWindZone[];
  waterZones: WorldWaterZone[];
  props: WorldPropPlacement[];
}

/**
 * 使用 Sutherland-Hodgman 算法将二维多边形裁剪到轴对齐矩形 [minX, maxX] × [minY, maxY] 内。
 * 用于在 allowViewportBleed 延展出画模式下，把各区域的碰撞多边形严格约束在其真实渲染切片画幅内，
 * 避免画面外被裁切的延展结构（如 A01 40m 古城墙或边缘楼阁）变成跨区“幽灵空气墙”压盖相邻区域。
 */
function clipPolygonToRect(
  points: ReadonlyArray<readonly [number, number]>,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): Array<[number, number]> {
  const clipEdge = (
    poly: Array<[number, number]>,
    inside: (p: [number, number]) => boolean,
    intersect: (a: [number, number], b: [number, number]) => [number, number]
  ): Array<[number, number]> => {
    if (poly.length === 0) return [];
    const out: Array<[number, number]> = [];
    let prev = poly[poly.length - 1];
    let prevIn = inside(prev);
    for (const curr of poly) {
      const currIn = inside(curr);
      if (currIn) {
        if (!prevIn) out.push(intersect(prev, curr));
        out.push(curr);
      } else if (prevIn) {
        out.push(intersect(prev, curr));
      }
      prev = curr;
      prevIn = currIn;
    }
    return out;
  };

  let poly: Array<[number, number]> = points.map((p) => [p[0], p[1]]);
  poly = clipEdge(
    poly,
    (p) => p[0] >= minX,
    (a, b) => {
      const t = (minX - a[0]) / (b[0] - a[0] || 1e-9);
      return [minX, a[1] + t * (b[1] - a[1])];
    }
  );
  poly = clipEdge(
    poly,
    (p) => p[0] <= maxX,
    (a, b) => {
      const t = (maxX - a[0]) / (b[0] - a[0] || 1e-9);
      return [maxX, a[1] + t * (b[1] - a[1])];
    }
  );
  poly = clipEdge(
    poly,
    (p) => p[1] >= minY,
    (a, b) => {
      const t = (minY - a[1]) / (b[1] - a[1] || 1e-9);
      return [a[0] + t * (b[0] - a[0]), minY];
    }
  );
  poly = clipEdge(
    poly,
    (p) => p[1] <= maxY,
    (a, b) => {
      const t = (maxY - a[1]) / (b[1] - a[1] || 1e-9);
      return [a[0] + t * (b[0] - a[0]), maxY];
    }
  );

  if (poly.length < 3) return [];
  let area2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  if (Math.abs(area2) * 0.5 < 4) return [];
  return poly;
}

/**
 * 通用数据驱动区域挂载函数：
 * 1. 先经由 importRegionMetaToEditorDocument() 严格校验 world-contract.json 硬契约；
 * 2. 再经由 exportDualPayloads() 完成文档校验与 FNV-1a 同源 navVersion 计算；
 * 3. 自动生成 1024×1024 独立分块条目与全局偏移后的碰撞、路点、地标、灯源与风/水氛围区（零手抄像素坐标），
 *    并按本区域真实切片画幅裁剪越界碰撞多边形，防止延展出画建筑产生跨区幽灵阻挡。
 */
export function mountRegionMetaIntoWorld(
  meta: RegionMetaV1,
  options: MountRegionMetaOptions = {}
): MountedRegionMetaWorldData {
  const imported = importRegionMetaToEditorDocument(meta);
  if (!imported.ok || !imported.doc) {
    const detail = imported.issues.map((i) => `[${i.code}] ${i.message}`).join('；');
    throw new Error(`RegionMeta 契约校验失败 (${meta?.regionId ?? 'unknown'})：${detail}`);
  }

  const doc = imported.doc;
  const unifiedAtlas = 'unifiedAtlasSource' in meta && Boolean(meta.unifiedAtlasSource);
  // 整城切片可能把邻区入口或被建筑覆盖的装饰地标带入本区。仅裁掉离线预览的
  // 无效普通地标及路点，出生点、传送门、碰撞仍严格校验；导航摘要由裁后文档重算。
  if (unifiedAtlas) {
    const valid = (p: StreetPoint & { layer: number }) => isPointInsideBounds(doc, p) && !isPointBlocked(doc, p, p.layer);
    doc.junctions = doc.junctions.filter(valid);
    doc.landmarks = doc.landmarks.filter(lm => lm.kind !== 'landmark' || valid(lm));
    doc.atmosphereZones = doc.atmosphereZones?.filter(zone => isPointInsideBounds(doc, zone));
  }
  let exported = exportDualPayloads(doc);
  // 统一图集部分街坊的原始路点不足以绕过院墙。只在纯连通性失败时补充外角路点，
  // 保留原始碰撞、地标及服务端导航摘要，并重新执行完整双端校验。
  if (unifiedAtlas && !exported.ok && exported.issues.every(issue => issue.code === 'NAV_DISCONNECTED')) {
    const junctions = [...doc.junctions];
    const clearance = 0.25; // 米，避免线段恰好接触阻挡顶点
    for (const { points, layer } of doc.blocks) {
      const cx = points.reduce((sum, [x]) => sum + x, 0) / points.length;
      const cy = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
      for (const [x, y] of points) {
        const node = {
          id: `corner-${junctions.length}`, layer,
          x: x + Math.sign(x - cx) * clearance,
          y: y + Math.sign(y - cy) * clearance,
        };
        if (isPointWalkable(doc, node, layer)) junctions.push(node);
      }
    }
    exported = exportDualPayloads({ ...doc, junctions });
  }
  if (!exported.ok || !exported.client || !exported.server) {
    const detail = exported.issues.map((i) => `[${i.code}] ${i.message}`).join('；');
    throw new Error(`RegionMeta 地图文档校验失败 (${meta.regionId})：${detail}`);
  }

  const chunkSize = meta.chunkGrid.chunkSize;
  const baseCol = options.baseCol ?? meta.chunkGrid.baseCol;
  const baseRow = options.baseRow ?? meta.chunkGrid.baseRow;
  const offsetX = baseCol * chunkSize;
  const offsetY = baseRow * chunkSize;
  const regionMaxX = offsetX + meta.chunkGrid.cols * chunkSize;
  const regionMaxY = offsetY + meta.chunkGrid.rows * chunkSize;
  // 严格按契约 57.6 px/m 与 12m 高度上限计算 45° 斜视像素抬升
  const heightRisePx = (meta.camera.pxPerMeter * meta.projection.heightRange) / Math.SQRT2;

  const chunks: Record<string, WorldChunkManifestEntry> = {};
  for (const ch of meta.chunks) {
    const worldCol = baseCol + ch.col;
    const worldRow = baseRow + ch.row;
    const key = chunkKey(worldCol, worldRow);
    chunks[key] = {
      col: worldCol,
      row: worldRow,
      biome: meta.biome,
      title: `${meta.name} (${key})`,
      sceneUrl: resolveRegionAssetUrl(meta.assets.baseUrl, ch.scene, ch.sha256?.scene),
      heightUrl: resolveRegionAssetUrl(meta.assets.baseUrl, ch.height, ch.sha256?.height),
      lightUrl: resolveRegionAssetUrl(meta.assets.baseUrl, ch.light, ch.sha256?.light),
      snowSceneUrl: ch.snowScene ? resolveRegionAssetUrl(meta.assets.baseUrl, ch.snowScene, ch.sha256?.snowScene) : undefined,
      snowMaskUrl: ch.snowMask ? resolveRegionAssetUrl(meta.assets.baseUrl, ch.snowMask, ch.sha256?.snowMask) : undefined,
      sourceWidth: chunkSize,
      sourceHeight: chunkSize,
      sourceOffsetX: worldCol * chunkSize,
      sourceOffsetY: worldRow * chunkSize,
      heightRisePx,
    };
  }

  const mounted = mountClientMapIntoWorld(exported.client, offsetX, offsetY);
  const clipBlocksToRegion = options.clipBlocksToRegion ?? true;
  const clippedBlocks: WorldPixelBlock[] = [];
  for (const blk of mounted.blocks) {
    if (!clipBlocksToRegion) {
      if (blk.points.length >= 3) {
        clippedBlocks.push(blk);
      }
      continue;
    }
    const clipped = clipPolygonToRect(blk.points, offsetX, offsetY, regionMaxX, regionMaxY);
    if (clipped.length >= 3) {
      clippedBlocks.push({
        ...blk,
        points: clipped,
      });
    }
  }
  const inRegionRect = (pt: { x: number; y: number }): boolean =>
    pt.x >= offsetX && pt.x <= regionMaxX && pt.y >= offsetY && pt.y <= regionMaxY;
  const junctions = mounted.junctions.filter(inRegionRect);
  const landmarks: WorldLandmarkPoint[] = mounted.landmarks
    .filter(inRegionRect)
    .map((lm) => ({
      ...lm,
      chunkKey: worldPointToChunk(lm.x, lm.y, chunkSize).key,
    }));

  return {
    regionId: meta.regionId,
    revision: meta.revision,
    navVersion: exported.navVersion,
    client: exported.client,
    server: exported.server,
    chunks,
    blocks: clippedBlocks,
    junctions,
    landmarks,
    lanterns: mounted.lanterns,
    windZones: mounted.windZones,
    waterZones: mounted.waterZones,
    props: mounted.props,
  };
}

/**
 * 将单个新烘焙的 RegionMetaV1 直接包装为独立可实走验收的 WorldStreamManifest
 *（用于 ?preview=world&regionMeta=<url> 快速验证任意新街段，无需往默认清单手写坐标）。
 */
export function createWorldManifestFromRegionMeta(meta: RegionMetaV1): WorldStreamManifest {
  const mounted = mountRegionMetaIntoWorld(meta, { baseCol: 0, baseRow: 0 });
  const grid: WorldChunkGridConfig = {
    chunkSize: meta.chunkGrid.chunkSize,
    cols: meta.chunkGrid.cols,
    rows: meta.chunkGrid.rows,
    preloadMargin: 1,
    maxCachedChunks: Math.max(8, meta.chunkGrid.cols * meta.chunkGrid.rows),
  };

  return {
    worldId: `region-${meta.regionId.toLowerCase()}`,
    name: meta.name,
    sourceLabel: `RegionMeta (${meta.regionId} · ${mounted.navVersion})`,
    grid,
    navVersions: {
      [meta.regionId]: mounted.navVersion,
    },
    chunks: mounted.chunks,
    blocks: mounted.blocks,
    junctions: mounted.junctions,
    landmarks: mounted.landmarks,
    lanterns: mounted.lanterns,
    windZones: mounted.windZones,
    waterZones: mounted.waterZones,
    props: mounted.props,
  };
}

export interface CreateWorldManifestFromRegionsOptions {
  worldId?: string;
  name?: string;
  maxCachedChunks?: number;
}

const SEAM_RELAY_FRACTIONS = [0.25, 0.5, 0.75] as const;
const SEAM_RELAY_CLEARANCE_PX = 32;
const SEAM_RELAY_DEDUP_DIST_PX = 24;

/**
 * 多区域数据驱动大世界拼装函数：
 * 1. 接收 1～N 份严格符合 world-contract.json 的 RegionMetaV1，按各自 baseCol / baseRow 自动拼接为统一大世界；
 * 2. 100% 复用 mountRegionMetaIntoWorld() 契约校验、FNV-1a 同源 navVersion 与零手抄投影偏移；
 * 3. 严格拦截块坐标碰撞与重复 regionId；
 * 4. 对共享 1024 边界的相邻区域，在公共接缝无阻挡处自动生成轻量中继路点，保障全图跨区连续寻路。
 */
export function createWorldManifestFromRegionMetas(
  metas: ReadonlyArray<RegionMetaV1>,
  options: CreateWorldManifestFromRegionsOptions = {}
): WorldStreamManifest {
  if (!Array.isArray(metas) || metas.length === 0) {
    throw new Error('createWorldManifestFromRegionMetas 至少需要 1 份 RegionMetaV1');
  }

  const navVersions: Record<string, string> = {};
  const chunks: Record<string, WorldChunkManifestEntry> = {};
  const chunkOwner = new Map<string, string>();
  const blocks: WorldPixelBlock[] = [];
  const junctions: StreetPoint[] = [];
  const landmarks: WorldLandmarkPoint[] = [];
  const lanterns: WorldLanternSource[] = [];
  const windZones: LocalWindZone[] = [];
  const waterZones: WorldWaterZone[] = [];
  const props: WorldPropPlacement[] = [];

  let chunkSize = 1024;
  let maxCols = 0;
  let maxRows = 0;

  let hasUnifiedAtlas = false;
  for (const meta of metas) {
    const baseCol = meta?.chunkGrid?.baseCol;
    const baseRow = meta?.chunkGrid?.baseRow;
    if (!Number.isInteger(baseCol) || baseCol < 0 || !Number.isInteger(baseRow) || baseRow < 0) {
      throw new Error(
        `区域 ${meta?.regionId ?? 'unknown'} 的 chunkGrid.baseCol / baseRow 必须为非负整数（当前 [${String(baseCol)}, ${String(baseRow)}]）`
      );
    }
    if (navVersions[meta.regionId]) {
      throw new Error(`存在重复的区域标识 regionId：${meta.regionId}`);
    }

    const isUnifiedAtlasMeta = 'unifiedAtlasSource' in meta && Boolean(meta.unifiedAtlasSource);
    if (isUnifiedAtlasMeta) hasUnifiedAtlas = true;
    const mounted = mountRegionMetaIntoWorld(meta, {
      baseCol,
      baseRow,
      // 整城统一合烘多区联拼时保留跨区建筑完整多边形，稍后按整图总画幅统一裁剪
      clipBlocksToRegion: !(metas.length > 1 && isUnifiedAtlasMeta),
    });
    chunkSize = meta.chunkGrid.chunkSize;
    maxCols = Math.max(maxCols, baseCol + meta.chunkGrid.cols);
    maxRows = Math.max(maxRows, baseRow + meta.chunkGrid.rows);

    for (const [key, entry] of Object.entries(mounted.chunks)) {
      const existingOwner = chunkOwner.get(key);
      if (existingOwner) {
        throw new Error(`分块坐标冲突：${key} 同时被区域 ${existingOwner} 与 ${meta.regionId} 声明`);
      }
      chunkOwner.set(key, meta.regionId);
      chunks[key] = entry;
    }

    navVersions[meta.regionId] = mounted.navVersion;
    blocks.push(...mounted.blocks);
    junctions.push(...mounted.junctions);
    landmarks.push(...mounted.landmarks);
    lanterns.push(...mounted.lanterns);
    windZones.push(...mounted.windZones);
    waterZones.push(...mounted.waterZones);
    props.push(...mounted.props);
  }

  const grid: WorldChunkGridConfig = {
    chunkSize,
    cols: maxCols,
    rows: maxRows,
    preloadMargin: 1,
    maxCachedChunks: options.maxCachedChunks ?? Math.max(8, Object.keys(chunks).length),
  };

  // 整城统一合烘多区联拼时，将完整保留的跨区建筑多边形统一裁剪到整张大世界总画幅内，
  // 既确保所有跨区真实建筑 100% 生效碰撞，又裁去总画幅外的越界延展。
  const worldMaxX = maxCols * chunkSize;
  const worldMaxY = maxRows * chunkSize;
  const finalBlocks: WorldPixelBlock[] =
    metas.length > 1 && hasUnifiedAtlas
      ? blocks.flatMap((blk) => {
          const clipped = clipPolygonToRect(blk.points, 0, 0, worldMaxX, worldMaxY);
          return clipped.length >= 3 ? [{ ...blk, points: clipped }] : [];
        })
      : blocks;

  const isSingle = metas.length === 1;
  const manifest: WorldStreamManifest = {
    worldId: options.worldId ?? (isSingle ? `region-${metas[0].regionId.toLowerCase()}` : 'world-region-atlas'),
    name: options.name ?? (isSingle ? metas[0].name : `多区联拼大世界 (${metas.length} 区)`),
    sourceLabel: isSingle
      ? `RegionMeta (${metas[0].regionId} · ${navVersions[metas[0].regionId]})`
      : `RegionAtlas (${metas.length} 区 · ${Object.keys(chunks).length} 块)`,
    grid,
    navVersions,
    chunks,
    blocks: finalBlocks,
    junctions,
    landmarks,
    lanterns,
    windZones,
    waterZones,
    props,
  };

  // 拼装完成并合并全部跨区阻挡后，过滤落入阻挡区或全图外沿 48px 安全带内的地标与路点，
  // 防止出生点（如被邻区跨界建筑覆盖的旧 spawn）、传送点与寻路节点落入建筑内部。
  manifest.landmarks = landmarks.filter((lm) => isWorldPointWalkable(manifest, lm));
  manifest.junctions = junctions.filter((j) => isWorldPointWalkable(manifest, j));

  // 跨区自动连通增强：扫描相邻但分属不同区域的公共 1024 接缝，在无阻挡中段自动注入轻量中继路点
  if (metas.length > 1) {
    const tryAddSeamRelay = (mid: StreetPoint, sideA: StreetPoint, sideB: StreetPoint) => {
      if (
        !isWorldPointWalkable(manifest, mid) ||
        !isWorldPointWalkable(manifest, sideA) ||
        !isWorldPointWalkable(manifest, sideB)
      ) {
        return;
      }
      if (!isWorldSegmentClear(manifest, sideA, sideB)) return;
      const tooClose = manifest.junctions.some(
        (existing) => Math.hypot(existing.x - mid.x, existing.y - mid.y) < SEAM_RELAY_DEDUP_DIST_PX
      );
      if (!tooClose) {
        manifest.junctions.push({ x: Number(mid.x.toFixed(2)), y: Number(mid.y.toFixed(2)) });
      }
    };

    for (const entry of Object.values(chunks)) {
      const owner = chunkOwner.get(chunkKey(entry.col, entry.row));
      if (!owner) continue;

      // 东侧水平相邻接缝：(col, row) <-> (col + 1, row)
      const rightOwner = chunkOwner.get(chunkKey(entry.col + 1, entry.row));
      if (rightOwner && rightOwner !== owner) {
        const seamX = (entry.col + 1) * chunkSize;
        const baseY = entry.row * chunkSize;
        for (const frac of SEAM_RELAY_FRACTIONS) {
          const seamY = baseY + frac * chunkSize;
          tryAddSeamRelay(
            { x: seamX, y: seamY },
            { x: seamX - SEAM_RELAY_CLEARANCE_PX, y: seamY },
            { x: seamX + SEAM_RELAY_CLEARANCE_PX, y: seamY }
          );
        }
      }

      // 南侧垂直相邻接缝：(col, row) <-> (col, row + 1)
      const bottomOwner = chunkOwner.get(chunkKey(entry.col, entry.row + 1));
      if (bottomOwner && bottomOwner !== owner) {
        const seamY = (entry.row + 1) * chunkSize;
        const baseX = entry.col * chunkSize;
        for (const frac of SEAM_RELAY_FRACTIONS) {
          const seamX = baseX + frac * chunkSize;
          tryAddSeamRelay(
            { x: seamX, y: seamY },
            { x: seamX, y: seamY - SEAM_RELAY_CLEARANCE_PX },
            { x: seamX, y: seamY + SEAM_RELAY_CLEARANCE_PX }
          );
        }
        // 若东西两块同属上下两个 2×1 区域，则在两块交界正中（如 x=1024 / 3072）补一个中轴门道中继点
        if (
          chunkOwner.get(chunkKey(entry.col + 1, entry.row)) === owner &&
          chunkOwner.get(chunkKey(entry.col + 1, entry.row + 1)) === bottomOwner
        ) {
          const centerX = (entry.col + 1) * chunkSize;
          tryAddSeamRelay(
            { x: centerX, y: seamY },
            { x: centerX, y: seamY - SEAM_RELAY_CLEARANCE_PX },
            { x: centerX, y: seamY + SEAM_RELAY_CLEARANCE_PX }
          );
        }
      }
    }
  }

  return manifest;
}

/**
 * 为大世界清单挑选默认主角出生点：
 * - 大主城/多区清单优先落于 A03 中心广场地标，其次首个 spawn 地标，再其次首个可通行地标或路点。
 */
export function pickManifestSpawnPoint(manifest: WorldStreamManifest): StreetPoint {
  const walkableLandmarks = manifest.landmarks.filter((lm) => isWorldPointWalkable(manifest, lm));
  const a03Plaza =
    walkableLandmarks.find((lm) => /a03/i.test(lm.id) && lm.name.includes('广场')) ??
    walkableLandmarks.find((lm) => lm.name.includes('临川中心广场')) ??
    walkableLandmarks.find((lm) => lm.name.includes('广场')) ??
    walkableLandmarks.find((lm) => /a03/i.test(lm.id));
  if (a03Plaza) return { x: a03Plaza.x, y: a03Plaza.y };

  const firstSpawn = walkableLandmarks.find((lm) => lm.kind === 'spawn');
  if (firstSpawn) return { x: firstSpawn.x, y: firstSpawn.y };

  if (walkableLandmarks.length > 0) {
    return { x: walkableLandmarks[0].x, y: walkableLandmarks[0].y };
  }

  const firstJunction = manifest.junctions.find((j) => isWorldPointWalkable(manifest, j));
  if (firstJunction) return { x: firstJunction.x, y: firstJunction.y };

  return {
    x: (manifest.grid.cols * manifest.grid.chunkSize) / 2,
    y: (manifest.grid.rows * manifest.grid.chunkSize) / 2,
  };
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

/**
 * 键盘/摇杆连续步进碰撞与沿墙平滑滑动：
 * - 优先沿目标方向直行；
 * - 受阻时依次尝试轴向分量与 45° 斜墙切向滑步，确保在斜视角建筑群中撞墙平滑滑动不卡死，
 *   且任何一步均严格满足 isWorldPointWalkable + isWorldSegmentClear，绝不穿入建筑或屋顶区域。
 */
export function stepWorldMovement(
  manifest: WorldStreamManifest,
  current: StreetPoint,
  vx: number,
  vy: number,
  stepDist: number
): StreetPoint {
  const len = Math.hypot(vx, vy);
  if (len <= 1e-6 || stepDist <= 0) return current;
  const nx = vx / len;
  const ny = vy / len;
  const stepX = nx * stepDist;
  const stepY = ny * stepDist;

  const candidates: StreetPoint[] = [{ x: current.x + stepX, y: current.y + stepY }];
  if (Math.abs(stepX) > 1e-4 && Math.abs(stepY) > 1e-4) {
    candidates.push({ x: current.x + stepX, y: current.y }, { x: current.x, y: current.y + stepY });
  }
  // 45° 等距斜墙切向滑步：单键或斜键撞上斜向屋墙时沿左右偏角尝试平滑滑动
  const baseAngle = Math.atan2(ny, nx);
  const slideScale = 0.72;
  for (const offsetRad of [Math.PI / 4, -Math.PI / 4, (Math.PI * 3) / 8, -(Math.PI * 3) / 8]) {
    const ang = baseAngle + offsetRad;
    candidates.push({
      x: current.x + Math.cos(ang) * stepDist * slideScale,
      y: current.y + Math.sin(ang) * stepDist * slideScale,
    });
  }

  for (const cand of candidates) {
    if (isWorldPointWalkable(manifest, cand) && isWorldSegmentClear(manifest, current, cand)) {
      return cand;
    }
  }
  return current;
}

/** 构建大世界跨块多边形避障寻路器（支持主城 12 块与城郊东线全图连续寻路）。 */
export function createWorldRouter(manifest: WorldStreamManifest) {
  const allowed = (p: StreetPoint) => isWorldPointWalkable(manifest, p);
  const clear = (a: StreetPoint, b: StreetPoint) => isWorldSegmentClear(manifest, a, b);
  const validNodes = manifest.junctions.filter(allowed);
  const solver = buildRoutes(validNodes, allowed, clear);
  return (start: StreetPoint, end: StreetPoint): StreetPoint[] =>
    solver({ x: start.x, y: start.y }, { x: end.x, y: end.y });
}
