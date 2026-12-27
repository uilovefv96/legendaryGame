import a01Raw from '../data/a01.json';
import { buildRoutes, type StreetPoint } from '../state/streetNavigation';

export type EditorLayerId =
  | 'scene'
  | 'height'
  | 'light'
  | 'bounds'
  | 'blocks'
  | 'junctions'
  | 'landmarks'
  | 'spawns'
  | 'atmosphere';

export interface MapProjectionConfig {
  width: number;
  height: number;
  reviewWidth: number;
  worldWidth: number;
  aimHeight: number;
  heightRange: number;
  heroHeight: number;
  speed: number;
}

export interface MapAssetRefs {
  scene: string;
  height: string;
  light: string;
  floor?: string;
}

export interface EditorBlock {
  id: string;
  label: string;
  layer: number;
  /** 区分导入的已留脚点半径障碍（pre-padded，不再扩张）与新绘原始障碍（raw）。 */
  paddingMode?: 'pre-padded' | 'raw';
  /** 顺时针或逆时针世界坐标顶点（米），至少 3 个点。 */
  points: Array<[number, number]>;
}

export interface EditorJunction {
  id: string;
  x: number;
  y: number;
  layer: number;
}

export interface EditorLandmark {
  id: string;
  name: string;
  kind: 'spawn' | 'landmark' | 'portal';
  x: number;
  y: number;
  layer: number;
  targetScene?: string;
  targetEntryId?: string;
}

export interface EditorSpawnZone {
  id: string;
  name: string;
  kind: 'npc' | 'monster';
  x: number;
  y: number;
  radius: number;
  templateId: string;
  count: number;
  layer: number;
}

/** P1 客户端视觉氛围区域（水域波纹 / 植被风动 / 夜间灯笼暖光），仅导出至客户端，不进入服务端碰撞。 */
export interface EditorAtmosphereZone {
  id: string;
  name: string;
  kind: 'water' | 'wind' | 'lantern';
  x: number;
  y: number;
  radius: number;
  intensity: number;
  layer: number;
}

/** P2 编辑器素材库摆件实例（只存稳定 prefabId 与变换，不把图片二进制写入地图 JSON）。 */
export interface EditorPropPlacement {
  id: string;
  prefabId: string;
  x: number;
  y: number;
  scale?: number;
  flipX?: boolean;
  layer: number;
}

export interface MapEditorDocument {
  sceneId: string;
  revision: string;
  name: string;
  projection: MapProjectionConfig;
  assets: MapAssetRefs;
  /** 世界可走范围 [minX, minY, maxX, maxY]（米）。 */
  bounds: [number, number, number, number];
  blocks: EditorBlock[];
  junctions: EditorJunction[];
  landmarks: EditorLandmark[];
  spawns: EditorSpawnZone[];
  atmosphereZones?: EditorAtmosphereZone[];
  props?: EditorPropPlacement[];
}

export interface ValidationIssue {
  code:
    | 'DUPLICATE_ID'
    | 'DEGENERATE_POLYGON'
    | 'SELF_INTERSECTING_POLYGON'
    | 'OUT_OF_BOUNDS'
    | 'INSIDE_BLOCK'
    | 'MISSING_PORTAL_TARGET'
    | 'NAV_DISCONNECTED'
    | 'MISSING_ASSET';
  objectId: string;
  message: string;
  coord?: [number, number];
}

export interface ClientMapExport {
  schema: 'legendary.map.client.v1';
  sceneId: string;
  revision: string;
  navVersion: string;
  name: string;
  projection: MapProjectionConfig;
  assets: MapAssetRefs;
  bounds: [number, number, number, number];
  blocks: EditorBlock[];
  junctions: EditorJunction[];
  landmarks: EditorLandmark[];
  spawns: EditorSpawnZone[];
  atmosphereZones: EditorAtmosphereZone[];
  props?: EditorPropPlacement[];
}

export interface ServerMapExport {
  schema: 'legendary.map.server.v1';
  sceneId: string;
  revision: string;
  navVersion: string;
  /** 定点量化倍率：1 米 = 100 逻辑单位。 */
  unitScale: 100;
  bounds: [number, number, number, number];
  blocks: Array<{
    id: string;
    layer: number;
    points: Array<[number, number]>;
  }>;
  entries: Array<{
    id: string;
    name: string;
    kind: 'spawn' | 'landmark' | 'portal';
    x: number;
    y: number;
    layer: number;
    targetScene?: string;
    targetEntryId?: string;
  }>;
  spawns: Array<{
    id: string;
    kind: 'npc' | 'monster';
    templateId: string;
    x: number;
    y: number;
    radius: number;
    count: number;
    layer: number;
  }>;
}

export interface DualExportResult {
  ok: boolean;
  issues: ValidationIssue[];
  navVersion: string;
  client?: ClientMapExport;
  server?: ServerMapExport;
}

/** 将米制浮点坐标量化为整数逻辑单位（1m = 100），统一负值舍入并消除 -0。 */
export function quantizeMeter(meters: number): number {
  const v = Math.round(meters * 100);
  return v === 0 ? 0 : v;
}

export function pixelsPerMeter(proj: MapProjectionConfig): number {
  return proj.width / proj.worldWidth;
}

/** 与 courtNavigation.ts 1:1 对齐的 45° 正交投影。 */
export function projectWorldToPixel(proj: MapProjectionConfig, p: StreetPoint): StreetPoint {
  const ppm = pixelsPerMeter(proj);
  const originY = proj.height / 2 + (proj.aimHeight * ppm) / Math.SQRT2;
  return {
    x: proj.width / 2 + ((p.x + p.y) * ppm) / Math.SQRT2,
    y: originY + ((p.x - p.y) * ppm) / 2,
  };
}

export function unprojectPixelToWorld(proj: MapProjectionConfig, mx: number, my: number): StreetPoint {
  const ppm = pixelsPerMeter(proj);
  const originY = proj.height / 2 + (proj.aimHeight * ppm) / Math.SQRT2;
  const sum = (mx - proj.width / 2) / ppm / Math.SQRT2;
  const diff = (my - originY) / ppm;
  return { x: sum + diff, y: sum - diff };
}

/** 宽画幅预览补宽单侧偏移（如 1720 相对 1440 为 +140px）。 */
export function reviewWidthOffsetX(proj: MapProjectionConfig, wide: boolean): number {
  return wide ? (proj.reviewWidth - proj.width) / 2 : 0;
}

/** 将显示画幅像素坐标（基准 1440 或宽图 1720）无漂移地反投影为地面米制坐标。 */
export function unprojectDisplayToWorld(
  proj: MapProjectionConfig,
  displayX: number,
  displayY: number,
  wide: boolean
): StreetPoint {
  return unprojectPixelToWorld(proj, displayX - reviewWidthOffsetX(proj, wide), displayY);
}

/** 《地图编辑器与角色协作约定》P0 六点精准对表基准。 */
export interface CalibrationAnchor {
  label: string;
  world: [number, number];
  expectedBasePx: [number, number];
  purpose: string;
}

export const A01_CALIBRATION_ANCHORS: ReadonlyArray<CalibrationAnchor> = [
  { label: '青石街', world: [0, 0], expectedBasePx: [720, 392.583], purpose: '原点，包含相机瞄准高度' },
  { label: 'X 轴', world: [1, 0], expectedBasePx: [760.729, 421.383], purpose: '向右下' },
  { label: 'Y 轴', world: [0, 1], expectedBasePx: [760.729, 363.783], purpose: '向右上' },
  { label: '狮前', world: [-1.35, 3.8], expectedBasePx: [819.787, 244.263], purpose: '独立第四点，复核负坐标' },
  { label: '门洞', world: [2.35, 7.15], expectedBasePx: [1106.929, 254.343], purpose: '可停留、可双向通过' },
  { label: '同 Y 墙体', world: [0, 7.15], expectedBasePx: [1011.215, 186.663], purpose: '禁止落脚、禁止穿越' },
];

/** 《地图编辑器与角色协作约定》A01 首轮往返路线。 */
export const A01_ROUND_TRIP_WAYPOINTS: ReadonlyArray<{ name: string; at: StreetPoint }> = [
  { name: '青石街', at: { x: 0, y: 0 } },
  { name: '狮前', at: { x: -1.35, y: 3.8 } },
  { name: '狮后', at: { x: -2.48, y: 5.4 } },
  { name: '门洞', at: { x: 2.35, y: 7.15 } },
  { name: '城外墙后', at: { x: 2.35, y: 11.85 } },
  { name: '门洞（返程）', at: { x: 2.35, y: 7.15 } },
  { name: '狮后（返程）', at: { x: -2.48, y: 5.4 } },
  { name: '狮前（返程）', at: { x: -1.35, y: 3.8 } },
  { name: '青石街（返程）', at: { x: 0, y: 0 } },
];

export interface CalibrationCheckSummary {
  maxPixelError: number;
  maxWideDriftMeters: number;
  gatePassable: boolean;
  wallRejected: boolean;
  roundTripPassed: boolean;
  failedLegs: string[];
}

/** 自动核对协作约定中的 6 点标定误差、宽画幅零漂移、门洞通过/墙体拒绝与 A01 往返闭环。 */
export function verifyA01CollaborationChecks(doc: MapEditorDocument): CalibrationCheckSummary {
  let maxPixelError = 0;
  let maxWideDriftMeters = 0;
  const wideOffset = reviewWidthOffsetX(doc.projection, true);
  for (const anchor of A01_CALIBRATION_ANCHORS) {
    const p = projectWorldToPixel(doc.projection, { x: anchor.world[0], y: anchor.world[1] });
    const err = Math.hypot(p.x - anchor.expectedBasePx[0], p.y - anchor.expectedBasePx[1]);
    if (err > maxPixelError) maxPixelError = err;
    const wideBack = unprojectDisplayToWorld(doc.projection, p.x + wideOffset, p.y, true);
    const drift = Math.hypot(wideBack.x - anchor.world[0], wideBack.y - anchor.world[1]);
    if (drift > maxWideDriftMeters) maxWideDriftMeters = drift;
  }

  const gate = { x: 2.35, y: 7.15 };
  const wall = { x: 0, y: 7.15 };
  const gatePassable =
    isPointWalkable(doc, gate, 0) &&
    findEditorRoute(doc, { x: 0, y: 0 }, gate, 0).length > 0 &&
    findEditorRoute(doc, gate, { x: 2.35, y: 11.85 }, 0).length > 0;
  const wallRejected = !isPointWalkable(doc, wall, 0) && findEditorRoute(doc, { x: 0, y: 0 }, wall, 0).length === 0;

  const failedLegs: string[] = [];
  for (let i = 0; i < A01_ROUND_TRIP_WAYPOINTS.length - 1; i++) {
    const a = A01_ROUND_TRIP_WAYPOINTS[i];
    const b = A01_ROUND_TRIP_WAYPOINTS[i + 1];
    if (findEditorRoute(doc, a.at, b.at, 0).length === 0) {
      failedLegs.push(`${a.name} → ${b.name}`);
    }
  }

  return {
    maxPixelError: Number(maxPixelError.toFixed(4)),
    maxWideDriftMeters: Number(maxWideDriftMeters.toFixed(6)),
    gatePassable,
    wallRejected,
    roundTripPassed: failedLegs.length === 0,
    failedLegs,
  };
}

/** 将轴对齐矩形 [left, top, right, bottom] 转为 4 顶点多边形。 */
export function rectToPolygon(left: number, top: number, right: number, bottom: number): Array<[number, number]> {
  const minX = Math.min(left, right);
  const maxX = Math.max(left, right);
  const minY = Math.min(top, bottom);
  const maxY = Math.max(top, bottom);
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
}

export function polygonArea(points: ReadonlyArray<[number, number]>): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

function orient(a: [number, number], b: [number, number], c: [number, number]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function onSegment(a: [number, number], b: [number, number], p: [number, number]): boolean {
  const eps = 1e-9;
  return (
    Math.min(a[0], b[0]) - eps <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) + eps &&
    Math.min(a[1], b[1]) - eps <= p[1] &&
    p[1] <= Math.max(a[1], b[1]) + eps
  );
}

/** 判断两条闭线段 AB 与 CD 是否相交（含端点接触与共线重叠）。 */
export function segmentsIntersect(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number]
): boolean {
  const eps = 1e-9;
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);

  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) {
    return true;
  }
  if (Math.abs(o1) <= eps && onSegment(a, b, c)) return true;
  if (Math.abs(o2) <= eps && onSegment(a, b, d)) return true;
  if (Math.abs(o3) <= eps && onSegment(c, d, a)) return true;
  if (Math.abs(o4) <= eps && onSegment(c, d, b)) return true;
  return false;
}

/** 检测多边形是否存在非相邻边自交。 */
export function isPolygonSelfIntersecting(points: ReadonlyArray<[number, number]>): boolean {
  const n = points.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = points[i];
    const a2 = points[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // 首尾边共享顶点
      const b1 = points[j];
      const b2 = points[(j + 1) % n];
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

/** 射线法判断点是否在多边形内部或边界上。 */
export function isPointInPolygon(p: StreetPoint, points: ReadonlyArray<[number, number]>): boolean {
  const n = points.length;
  if (n < 3) return false;
  const pt: [number, number] = [p.x, p.y];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (Math.abs(orient(a, b, pt)) <= 1e-9 && onSegment(a, b, pt)) return true;
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersect = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isPointInsideBounds(doc: MapEditorDocument, p: StreetPoint): boolean {
  const [minX, minY, maxX, maxY] = doc.bounds;
  return p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
}

export function isPointBlocked(doc: MapEditorDocument, p: StreetPoint, layer = 0): boolean {
  return doc.blocks.some((b) => b.layer === layer && isPointInPolygon(p, b.points));
}

export function isPointWalkable(doc: MapEditorDocument, p: StreetPoint, layer = 0): boolean {
  if (!isPointInsideBounds(doc, p)) return false;
  const screen = projectWorldToPixel(doc.projection, p);
  if (
    screen.y < doc.projection.heroHeight + 8 ||
    screen.y >= doc.projection.height - 24 ||
    screen.x < 24 ||
    screen.x > doc.projection.width - 24
  ) {
    return false;
  }
  return !isPointBlocked(doc, p, layer);
}

/** 判断线段 AB 是否不穿过任何同层阻挡多边形。 */
export function isSegmentClear(doc: MapEditorDocument, a: StreetPoint, b: StreetPoint, layer = 0): boolean {
  const pa: [number, number] = [a.x, a.y];
  const pb: [number, number] = [b.x, b.y];
  for (const block of doc.blocks) {
    if (block.layer !== layer) continue;
    if (isPointInPolygon(a, block.points) || isPointInPolygon(b, block.points)) return false;
    const pts = block.points;
    for (let i = 0; i < pts.length; i++) {
      if (segmentsIntersect(pa, pb, pts[i], pts[(i + 1) % pts.length])) return false;
    }
  }
  return true;
}

/** 编辑器内实时寻路模拟（与运行态复用同一可见图寻路器）。 */
export function findEditorRoute(
  doc: MapEditorDocument,
  start: StreetPoint,
  end: StreetPoint,
  layer = 0
): StreetPoint[] {
  const allowed = (p: StreetPoint) => isPointWalkable(doc, p, layer);
  const clear = (a: StreetPoint, b: StreetPoint) => isSegmentClear(doc, a, b, layer);
  const nodes = doc.junctions
    .filter((j) => j.layer === layer)
    .map((j) => ({ x: j.x, y: j.y }))
    .filter(allowed);
  const solver = buildRoutes(nodes, allowed, clear);
  return solver({ x: start.x, y: start.y }, { x: end.x, y: end.y });
}

/** 确定性 FNV-1a 32-bit 哈希，保证相同源数据重复导出得到完全一致的导航版本号。 */
export function computeDeterministicHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * 地图编辑器导出前强制校验：
 * 拒绝自交、退化、越界、重复 ID、缺失资源、出生/地标在阻挡内、传送目标缺失与导航断口。
 */
export function validateMapDocument(doc: MapEditorDocument): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seenIds = new Set<string>();

  const checkId = (id: string, coord?: [number, number]) => {
    const trimmed = id.trim();
    if (!trimmed) {
      issues.push({ code: 'DUPLICATE_ID', objectId: '(empty)', message: '对象缺少稳定 ID', coord });
      return;
    }
    if (seenIds.has(trimmed)) {
      issues.push({ code: 'DUPLICATE_ID', objectId: trimmed, message: `存在重复对象 ID：${trimmed}`, coord });
    } else {
      seenIds.add(trimmed);
    }
  };

  if (!doc.assets.scene?.trim() || !doc.assets.height?.trim() || !doc.assets.light?.trim()) {
    issues.push({
      code: 'MISSING_ASSET',
      objectId: 'assets',
      message: '缺少必需图层引用（scene / height / light 不能为空）',
    });
  }

  for (const block of doc.blocks) {
    const first = block.points[0];
    checkId(block.id, first);
    if (block.points.length < 3) {
      issues.push({
        code: 'DEGENERATE_POLYGON',
        objectId: block.id,
        message: `阻挡多边形「${block.label || block.id}」顶点数不足 3 个`,
        coord: first,
      });
      continue;
    }
    if (isPolygonSelfIntersecting(block.points)) {
      issues.push({
        code: 'SELF_INTERSECTING_POLYGON',
        objectId: block.id,
        message: `阻挡多边形「${block.label || block.id}」存在边自交`,
        coord: first,
      });
      continue;
    }
    if (polygonArea(block.points) < 0.01) {
      issues.push({
        code: 'DEGENERATE_POLYGON',
        objectId: block.id,
        message: `阻挡多边形「${block.label || block.id}」面积退化`,
        coord: first,
      });
    }
  }

  for (const j of doc.junctions) {
    checkId(j.id, [j.x, j.y]);
    if (!isPointInsideBounds(doc, j)) {
      issues.push({
        code: 'OUT_OF_BOUNDS',
        objectId: j.id,
        message: `导航路点 ${j.id} 超出地图边界`,
        coord: [j.x, j.y],
      });
    } else if (isPointBlocked(doc, j, j.layer)) {
      issues.push({
        code: 'INSIDE_BLOCK',
        objectId: j.id,
        message: `导航路点 ${j.id} 落在阻挡区内`,
        coord: [j.x, j.y],
      });
    }
  }

  for (const lm of doc.landmarks) {
    checkId(lm.id, [lm.x, lm.y]);
    if (!isPointInsideBounds(doc, lm)) {
      issues.push({
        code: 'OUT_OF_BOUNDS',
        objectId: lm.id,
        message: `地标「${lm.name}」(${lm.id}) 超出地图边界`,
        coord: [lm.x, lm.y],
      });
    } else if (isPointBlocked(doc, lm, lm.layer)) {
      issues.push({
        code: 'INSIDE_BLOCK',
        objectId: lm.id,
        message: `地标「${lm.name}」(${lm.id}) 落在阻挡区内`,
        coord: [lm.x, lm.y],
      });
    }
    if (lm.kind === 'portal' && (!lm.targetScene?.trim() || !lm.targetEntryId?.trim())) {
      issues.push({
        code: 'MISSING_PORTAL_TARGET',
        objectId: lm.id,
        message: `跨区入口「${lm.name}」(${lm.id}) 缺少目标场景或目标入口 ID`,
        coord: [lm.x, lm.y],
      });
    }
  }

  for (const sp of doc.spawns) {
    checkId(sp.id, [sp.x, sp.y]);
    if (!isPointInsideBounds(doc, sp)) {
      issues.push({
        code: 'OUT_OF_BOUNDS',
        objectId: sp.id,
        message: `刷新区「${sp.name}」(${sp.id}) 超出地图边界`,
        coord: [sp.x, sp.y],
      });
    } else if (isPointBlocked(doc, sp, sp.layer)) {
      issues.push({
        code: 'INSIDE_BLOCK',
        objectId: sp.id,
        message: `刷新区「${sp.name}」(${sp.id}) 中心落在阻挡区内`,
        coord: [sp.x, sp.y],
      });
    }
  }

  for (const az of doc.atmosphereZones ?? []) {
    checkId(az.id, [az.x, az.y]);
    if (!isPointInsideBounds(doc, az)) {
      issues.push({
        code: 'OUT_OF_BOUNDS',
        objectId: az.id,
        message: `氛围区「${az.name}」(${az.id}) 超出地图边界`,
        coord: [az.x, az.y],
      });
    }
  }

  // 导航连通性校验：同层所有合法地标之间必须可达（避免门洞/桥头断路）
  const validLandmarks = doc.landmarks.filter((lm) => isPointWalkable(doc, lm, lm.layer));
  if (validLandmarks.length >= 2) {
    const anchor = validLandmarks[0];
    for (let i = 1; i < validLandmarks.length; i++) {
      const target = validLandmarks[i];
      if (target.layer !== anchor.layer) continue;
      const path = findEditorRoute(doc, anchor, target, anchor.layer);
      if (path.length === 0) {
        issues.push({
          code: 'NAV_DISCONNECTED',
          objectId: target.id,
          message: `地标「${anchor.name}」无法寻路到达「${target.name}」`,
          coord: [target.x, target.y],
        });
      }
    }
  }

  return issues;
}

/** 校验通过后生成双端同源导出包：客户端带图层，服务端仅带定点逻辑数据不含贴图。 */
export function exportDualPayloads(doc: MapEditorDocument): DualExportResult {
  const issues = validateMapDocument(doc);
  const serverCore: Omit<ServerMapExport, 'navVersion'> = {
    schema: 'legendary.map.server.v1',
    sceneId: doc.sceneId,
    revision: doc.revision,
    unitScale: 100,
    bounds: [
      quantizeMeter(doc.bounds[0]),
      quantizeMeter(doc.bounds[1]),
      quantizeMeter(doc.bounds[2]),
      quantizeMeter(doc.bounds[3]),
    ],
    blocks: doc.blocks.map((b) => ({
      id: b.id,
      layer: b.layer,
      points: b.points.map(([x, y]) => [quantizeMeter(x), quantizeMeter(y)]),
    })),
    entries: doc.landmarks.map((lm) => ({
      id: lm.id,
      name: lm.name,
      kind: lm.kind,
      x: quantizeMeter(lm.x),
      y: quantizeMeter(lm.y),
      layer: lm.layer,
      ...(lm.kind === 'portal' ? { targetScene: lm.targetScene, targetEntryId: lm.targetEntryId } : {}),
    })),
    spawns: doc.spawns.map((sp) => ({
      id: sp.id,
      kind: sp.kind,
      templateId: sp.templateId,
      x: quantizeMeter(sp.x),
      y: quantizeMeter(sp.y),
      radius: quantizeMeter(sp.radius),
      count: sp.count,
      layer: sp.layer,
    })),
  };

  const navVersion = `${doc.revision}-${computeDeterministicHash(JSON.stringify(serverCore))}`;
  if (issues.length > 0) {
    return { ok: false, issues, navVersion };
  }

  const server: ServerMapExport = { ...serverCore, navVersion };
  const client: ClientMapExport = {
    schema: 'legendary.map.client.v1',
    sceneId: doc.sceneId,
    revision: doc.revision,
    navVersion,
    name: doc.name,
    projection: { ...doc.projection },
    assets: { ...doc.assets },
    bounds: [...doc.bounds],
    blocks: doc.blocks.map((b) => ({ ...b, points: b.points.map(([x, y]) => [x, y]) })),
    junctions: doc.junctions.map((j) => ({ ...j })),
    landmarks: doc.landmarks.map((lm) => ({ ...lm })),
    spawns: doc.spawns.map((sp) => ({ ...sp })),
    atmosphereZones: (doc.atmosphereZones ?? []).map((az) => ({ ...az })),
    props: (doc.props ?? []).map((pr) => ({ ...pr })),
  };

  return { ok: true, issues: [], navVersion, client, server };
}

const A01_BLOCK_LABELS = [
  '西侧院墙北段',
  '西院石狮基座',
  '西院南侧石墩',
  '城门西石狮',
  '城门东石狮',
  '古城墙西段',
  '古城墙东段',
];

/** 从仓库现有 a01.json 构造标准编辑器初始文档（开箱即过全部校验）。 */
export function createA01EditorDocument(): MapEditorDocument {
  return {
    sceneId: 'A01',
    revision: 'A01-props-r4',
    name: '古城门（A01）',
    projection: {
      width: a01Raw.width,
      height: a01Raw.height,
      reviewWidth: a01Raw.reviewWidth,
      worldWidth: a01Raw.worldWidth,
      aimHeight: a01Raw.aimHeight,
      heightRange: a01Raw.heightRange,
      heroHeight: a01Raw.heroHeight,
      speed: a01Raw.speed,
    },
    assets: {
      scene: '/visual-a01/props/scene.png',
      height: '/visual-a01/props/height.png',
      light: '/visual-a01/props/light.png',
    },
    bounds: [a01Raw.bounds[0], a01Raw.bounds[1], a01Raw.bounds[2], a01Raw.bounds[3]],
    blocks: a01Raw.blocks.map(([l, t, r, b], idx) => ({
      id: `blk-a01-${idx + 1}`,
      label: A01_BLOCK_LABELS[idx] ?? `阻挡区 ${idx + 1}`,
      layer: 0,
      paddingMode: 'pre-padded',
      points: rectToPolygon(l, t, r, b),
    })),
    junctions: a01Raw.junctions.map(([x, y], idx) => ({
      id: `jnc-a01-${idx + 1}`,
      x,
      y,
      layer: 0,
    })),
    landmarks: a01Raw.landmarks.map((lm, idx) => ({
      id: `lm-a01-${idx + 1}`,
      name: lm.name,
      kind: idx === 0 ? 'spawn' : 'landmark',
      x: lm.at[0],
      y: lm.at[1],
      layer: 0,
    })),
    spawns: [
      {
        id: 'spn-a01-guard-1',
        name: '城门守卫巡逻区',
        kind: 'npc',
        x: -1.35,
        y: 3.8,
        radius: 1.2,
        templateId: 'npc-gate-guard',
        count: 1,
        layer: 0,
      },
      {
        id: 'spn-a01-citizen-1',
        name: '院门市井行人区',
        kind: 'npc',
        x: -4.9,
        y: -1,
        radius: 1.0,
        templateId: 'npc-street-pedestrian',
        count: 1,
        layer: 0,
      },
    ],
    atmosphereZones: [
      {
        id: 'atm-a01-lantern-eave-west',
        name: '西院檐下灯笼',
        kind: 'lantern',
        x: -6.15,
        y: 1.05,
        radius: 2.1,
        intensity: 0.85,
        layer: 0,
      },
      {
        id: 'atm-a01-lantern-eave-east',
        name: '东院檐下灯笼',
        kind: 'lantern',
        x: -3.95,
        y: 3.75,
        radius: 2.2,
        intensity: 0.88,
        layer: 0,
      },
      {
        id: 'atm-a01-wind-street',
        name: '古城门穿堂微风',
        kind: 'wind',
        x: 0.2,
        y: 1.5,
        radius: 3.6,
        intensity: 0.55,
        layer: 0,
      },
    ],
  };
}

export {
  WORLD_CONTRACT_CONSTRAINTS,
  importRegionMetaToEditorDocument,
  resolveRegionAssetUrl,
  validateRegionMetaAgainstContract,
  type RegionMetaBiome,
  type RegionMetaCalibrationAnchor,
  type RegionMetaChunkEntry,
  type RegionMetaDependencies,
  type RegionMetaImportResult,
  type RegionMetaV1,
  type RegionMetaValidationCode,
  type RegionMetaValidationIssue,
} from './regionMeta';
