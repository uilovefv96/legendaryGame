import {
  projectWorldToPixel,
  type EditorAtmosphereZone,
  type EditorBlock,
  type EditorJunction,
  type EditorLandmark,
  type EditorSpawnZone,
  type MapAssetRefs,
  type MapEditorDocument,
  type MapProjectionConfig,
} from './mapEditorModel';

/** 全大世界唯一空间、相机、高度与切片硬契约常量（与 tools/map-pipeline/world-contract.json 严格对齐）。 */
export const WORLD_CONTRACT_CONSTRAINTS = {
  regionMetaSchema: 'legendary.region.meta.v1',
  contractSchema: 'legendary.world.contract.v1',
  cameraType: 'ORTHO',
  eulerOrder: 'XYZ',
  eulerDeg: [45, 0, 45] as const,
  eulerToleranceDeg: 1e-3,
  pxPerMeter: 57.6,
  pxPerMeterTolerance: 0.05,
  heightRangeM: 12,
  heightRangeToleranceM: 1e-3,
  chunkSizePx: 1024,
  maxSceneWebpBytesPerChunk: 512000,
  calibrationMaxPixelError: 0.05,
} as const;

export type RegionMetaBiome = 'city-gate' | 'official-road' | 'bamboo-stream' | 'wild-woods';

export interface RegionMetaChunkEntry {
  col: number;
  row: number;
  key: string;
  /** 相对 assets.baseUrl 或绝对路径。 */
  scene: string;
  height: string;
  light: string;
  /** 可选离线烘焙/精绘的真实雪景底图与雪罩图（存在时替代程序化雪罩回退）。 */
  snowScene?: string;
  snowMask?: string;
  sceneBytes: number;
  snowSceneBytes?: number;
  sha256?: { scene?: string; height?: string; light?: string; snowScene?: string; snowMask?: string };
}

export interface RegionMetaCalibrationAnchor {
  label: string;
  world: [number, number];
  pixel: [number, number];
}

export interface RegionMetaDependencies {
  recipe?: string;
  buildings?: Array<{ instanceId: string; recipeId: string; revision: string; sha256?: string }>;
  partsUsed?: string[];
}

export interface RegionMetaV1 {
  schema: 'legendary.region.meta.v1';
  contractSchema: 'legendary.world.contract.v1';
  regionId: string;
  revision: string;
  name: string;
  biome: RegionMetaBiome;
  camera: {
    type: 'ORTHO';
    eulerOrder: 'XYZ';
    eulerDeg: [number, number, number];
    pxPerMeter: number;
  };
  projection: MapProjectionConfig;
  worldOriginM: [number, number];
  bounds: [number, number, number, number];
  chunkGrid: {
    chunkSize: number;
    cols: number;
    rows: number;
    baseCol: number;
    baseRow: number;
  };
  assets: {
    baseUrl: string;
    scene: string;
    height: string;
    light: string;
    floor?: string;
    snowScene?: string;
    snowMask?: string;
  };
  chunks: RegionMetaChunkEntry[];
  blocks: EditorBlock[];
  junctions: EditorJunction[];
  landmarks: EditorLandmark[];
  spawns: EditorSpawnZone[];
  atmosphereZones: EditorAtmosphereZone[];
  calibrationAnchors?: RegionMetaCalibrationAnchor[];
  dependencies?: RegionMetaDependencies;
}

export type RegionMetaValidationCode =
  | 'INVALID_SCHEMA'
  | 'INVALID_CONTRACT_SCHEMA'
  | 'INVALID_REGION_ID'
  | 'INVALID_CAMERA_TYPE'
  | 'INVALID_CAMERA_EULER_ORDER'
  | 'INVALID_CAMERA_EULER_DEG'
  | 'INVALID_PX_PER_METER'
  | 'INVALID_PROJECTION_SCALE'
  | 'INVALID_HEIGHT_RANGE'
  | 'INVALID_CHUNK_SIZE'
  | 'INVALID_ASPECT_OR_GRID'
  | 'CHUNK_BYTES_EXCEEDED'
  | 'CHUNK_MISMATCH'
  | 'CALIBRATION_DRIFT'
  | 'MISSING_ASSET';

export interface RegionMetaValidationIssue {
  code: RegionMetaValidationCode;
  field: string;
  message: string;
  actual?: unknown;
  expected?: unknown;
}

export interface RegionMetaImportResult {
  ok: boolean;
  issues: RegionMetaValidationIssue[];
  doc?: MapEditorDocument;
}

/** 将 region.meta.json 中的相对资源路径与 assets.baseUrl 安全拼接；绝对路径或完整 URL 原样返回。 */
export function resolveRegionAssetUrl(baseUrl: string, assetPath: string, cacheHash?: string): string {
  const trimmedPath = (assetPath ?? '').trim();
  if (!trimmedPath) return '';
  const appendVersion = (url: string) => {
    const hash = (cacheHash ?? '').trim();
    if (!hash || /^(?:data:|blob:)/i.test(url)) return url;
    return `${url}${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(hash)}`;
  };
  if (/^(?:\/|https?:\/\/|data:|blob:)/i.test(trimmedPath)) return appendVersion(trimmedPath);
  const normalizedBase = (baseUrl ?? '').trim().replace(/\/+$/, '');
  const normalizedPath = trimmedPath.replace(/^\.\//, '').replace(/^\/+/, '');
  return appendVersion(normalizedBase ? `${normalizedBase}/${normalizedPath}` : normalizedPath);
}

/**
 * 严格对照 world-contract.json 校验 region.meta.json：
 * 拦截错误相机俯角、偏离 57.6 px/m 尺度、缩窄 12m 高度上限、非 1024 拉伸分辨率、
 * 单块超 500 KB 红线以及标定锚点像素漂移，确保从源头杜绝错位地图进入编辑器或大世界。
 */
export function validateRegionMetaAgainstContract(meta: RegionMetaV1): RegionMetaValidationIssue[] {
  const issues: RegionMetaValidationIssue[] = [];
  const c = WORLD_CONTRACT_CONSTRAINTS;

  if (!meta || typeof meta !== 'object') {
    return [
      {
        code: 'INVALID_SCHEMA',
        field: 'root',
        message: 'region.meta.json 顶层必须为 JSON 对象',
        actual: typeof meta,
        expected: 'object',
      },
    ];
  }

  if (meta.schema !== c.regionMetaSchema) {
    issues.push({
      code: 'INVALID_SCHEMA',
      field: 'schema',
      message: `元数据 schema 必须为 ${c.regionMetaSchema}，当前为 ${String(meta.schema)}`,
      actual: meta.schema,
      expected: c.regionMetaSchema,
    });
  }

  if (meta.contractSchema !== c.contractSchema) {
    issues.push({
      code: 'INVALID_CONTRACT_SCHEMA',
      field: 'contractSchema',
      message: `世界契约 contractSchema 必须为 ${c.contractSchema}，当前为 ${String(meta.contractSchema)}`,
      actual: meta.contractSchema,
      expected: c.contractSchema,
    });
  }

  if (!meta.regionId?.trim()) {
    issues.push({
      code: 'INVALID_REGION_ID',
      field: 'regionId',
      message: '缺少有效的区域标识 regionId',
      actual: meta.regionId,
    });
  }

  // 1. 相机硬契约校验：ORTHO + XYZ + [45, 0, 45] + 57.6 px/m
  const cam = meta.camera;
  if (!cam || cam.type !== c.cameraType) {
    issues.push({
      code: 'INVALID_CAMERA_TYPE',
      field: 'camera.type',
      message: `相机类型必须为 ${c.cameraType}，当前为 ${String(cam?.type)}`,
      actual: cam?.type,
      expected: c.cameraType,
    });
  }

  if (!cam || cam.eulerOrder !== c.eulerOrder) {
    issues.push({
      code: 'INVALID_CAMERA_EULER_ORDER',
      field: 'camera.eulerOrder',
      message: `相机欧拉角顺序必须为 ${c.eulerOrder}，当前为 ${String(cam?.eulerOrder)}`,
      actual: cam?.eulerOrder,
      expected: c.eulerOrder,
    });
  }

  const euler = cam?.eulerDeg;
  const eulerValid =
    Array.isArray(euler) &&
    euler.length === 3 &&
    euler.every((v, idx) => Number.isFinite(v) && Math.abs(v - c.eulerDeg[idx]) <= c.eulerToleranceDeg);
  if (!eulerValid) {
    issues.push({
      code: 'INVALID_CAMERA_EULER_DEG',
      field: 'camera.eulerDeg',
      message: `相机欧拉角必须严格等于 [${c.eulerDeg.join(', ')}]（容差 ${c.eulerToleranceDeg}°），当前为 ${JSON.stringify(euler)}`,
      actual: euler,
      expected: [...c.eulerDeg],
    });
  }

  if (!cam || !Number.isFinite(cam.pxPerMeter) || Math.abs(cam.pxPerMeter - c.pxPerMeter) > c.pxPerMeterTolerance) {
    issues.push({
      code: 'INVALID_PX_PER_METER',
      field: 'camera.pxPerMeter',
      message: `相机逻辑尺度 pxPerMeter 必须为 ${c.pxPerMeter}（容差 ${c.pxPerMeterTolerance}），当前为 ${String(cam?.pxPerMeter)}`,
      actual: cam?.pxPerMeter,
      expected: c.pxPerMeter,
    });
  }

  // 2. 投影尺度与高度上限（严禁缩窄为 6.5m）
  const proj = meta.projection;
  const derivedPpm =
    proj && Number.isFinite(proj.width) && Number.isFinite(proj.worldWidth) && proj.worldWidth > 0
      ? proj.width / proj.worldWidth
      : Number.NaN;
  if (!Number.isFinite(derivedPpm) || Math.abs(derivedPpm - c.pxPerMeter) > c.pxPerMeterTolerance) {
    issues.push({
      code: 'INVALID_PROJECTION_SCALE',
      field: 'projection.width / projection.worldWidth',
      message: `投影像素尺度 projection.width / projection.worldWidth 必须为 ${c.pxPerMeter}（容差 ${c.pxPerMeterTolerance}），当前为 ${Number.isFinite(derivedPpm) ? derivedPpm.toFixed(4) : '无效值'}`,
      actual: derivedPpm,
      expected: c.pxPerMeter,
    });
  }

  if (
    !proj ||
    !Number.isFinite(proj.heightRange) ||
    Math.abs(proj.heightRange - c.heightRangeM) > c.heightRangeToleranceM
  ) {
    issues.push({
      code: 'INVALID_HEIGHT_RANGE',
      field: 'projection.heightRange',
      message: `高度图上限 projection.heightRange 必须等于 ${c.heightRangeM}m（严禁缩窄为 6.5m），当前为 ${String(proj?.heightRange)}`,
      actual: proj?.heightRange,
      expected: c.heightRangeM,
    });
  }

  // 3. 1024 切块与 strictAspectMatch 校验
  const grid = meta.chunkGrid;
  if (!grid || grid.chunkSize !== c.chunkSizePx) {
    issues.push({
      code: 'INVALID_CHUNK_SIZE',
      field: 'chunkGrid.chunkSize',
      message: `分块边长 chunkGrid.chunkSize 必须为 ${c.chunkSizePx}，当前为 ${String(grid?.chunkSize)}`,
      actual: grid?.chunkSize,
      expected: c.chunkSizePx,
    });
  }

  const validGridDims =
    grid &&
    Number.isInteger(grid.cols) &&
    grid.cols >= 1 &&
    Number.isInteger(grid.rows) &&
    grid.rows >= 1;
  const expectedWidth = validGridDims ? grid.cols * c.chunkSizePx : Number.NaN;
  const expectedHeight = validGridDims ? grid.rows * c.chunkSizePx : Number.NaN;

  if (!validGridDims || !proj || proj.width !== expectedWidth || proj.height !== expectedHeight) {
    issues.push({
      code: 'INVALID_ASPECT_OR_GRID',
      field: 'projection.width / projection.height',
      message: `严格等比切块校验失败：分辨率必须精确等于 cols×1024 与 rows×1024（期望 ${Number.isFinite(expectedWidth) ? `${expectedWidth}×${expectedHeight}` : '合法正整数网格'}，实际 ${String(proj?.width)}×${String(proj?.height)}）`,
      actual: [proj?.width, proj?.height],
      expected: [expectedWidth, expectedHeight],
    });
  }

  // 4. 必需资产引用检查
  if (!meta.assets?.scene?.trim() || !meta.assets?.height?.trim() || !meta.assets?.light?.trim()) {
    issues.push({
      code: 'MISSING_ASSET',
      field: 'assets',
      message: '缺少必需整图资源引用（assets.scene / assets.height / assets.light 不能为空）',
      actual: meta.assets,
    });
  }

  // 5. 分块清单与单块 500 KB 红线校验
  const chunks = Array.isArray(meta.chunks) ? meta.chunks : [];
  if (validGridDims && chunks.length !== grid.cols * grid.rows) {
    issues.push({
      code: 'CHUNK_MISMATCH',
      field: 'chunks',
      message: `分块数量与网格尺寸不匹配：期望 ${grid.cols * grid.rows} 块（${grid.cols}×${grid.rows}），实际 ${chunks.length} 块`,
      actual: chunks.length,
      expected: grid.cols * grid.rows,
    });
  }

  const seenCoords = new Set<string>();
  for (let i = 0; i < chunks.length; i++) {
    const ch = chunks[i];
    const coordTag = `${ch.col},${ch.row}`;
    if (
      validGridDims &&
      (!Number.isInteger(ch.col) ||
        !Number.isInteger(ch.row) ||
        ch.col < 0 ||
        ch.col >= grid.cols ||
        ch.row < 0 ||
        ch.row >= grid.rows)
    ) {
      issues.push({
        code: 'CHUNK_MISMATCH',
        field: `chunks[${i}]`,
        message: `分块 ${ch.key || `#${i}`} 坐标 (${ch.col}, ${ch.row}) 超出 ${grid.cols}×${grid.rows} 网格范围`,
        actual: [ch.col, ch.row],
      });
    } else if (seenCoords.has(coordTag)) {
      issues.push({
        code: 'CHUNK_MISMATCH',
        field: `chunks[${i}]`,
        message: `存在重复分块坐标 (${ch.col}, ${ch.row})`,
        actual: coordTag,
      });
    } else {
      seenCoords.add(coordTag);
    }

    if (!ch.scene?.trim() || !ch.height?.trim() || !ch.light?.trim()) {
      issues.push({
        code: 'MISSING_ASSET',
        field: `chunks[${i}]`,
        message: `分块 ${ch.key || `(${ch.col},${ch.row})`} 缺少 scene / height / light 切片引用`,
      });
    }

    if (!Number.isFinite(ch.sceneBytes) || ch.sceneBytes < 0 || ch.sceneBytes > c.maxSceneWebpBytesPerChunk) {
      issues.push({
        code: 'CHUNK_BYTES_EXCEEDED',
        field: `chunks[${i}].sceneBytes`,
        message: `分块 ${ch.key || `(${ch.col},${ch.row})`} 彩图体积 ${String(ch.sceneBytes)} B 超出单块 ${c.maxSceneWebpBytesPerChunk} B（500 KB）红线`,
        actual: ch.sceneBytes,
        expected: `<= ${c.maxSceneWebpBytesPerChunk}`,
      });
    }
  }

  // 6. 标定锚点像素投影漂移复核（扣除区域世界原点 worldOriginM 后最大误差 <= 0.05 px）
  const originX = Array.isArray(meta.worldOriginM) && Number.isFinite(meta.worldOriginM[0]) ? meta.worldOriginM[0] : 0;
  const originY = Array.isArray(meta.worldOriginM) && Number.isFinite(meta.worldOriginM[1]) ? meta.worldOriginM[1] : 0;
  if (Array.isArray(meta.calibrationAnchors) && meta.calibrationAnchors.length > 0 && proj && Number.isFinite(derivedPpm)) {
    for (let i = 0; i < meta.calibrationAnchors.length; i++) {
      const anchor = meta.calibrationAnchors[i];
      const projected = projectWorldToPixel(proj, {
        x: anchor.world[0] - originX,
        y: anchor.world[1] - originY,
      });
      const pixelErr = Math.hypot(projected.x - anchor.pixel[0], projected.y - anchor.pixel[1]);
      if (!Number.isFinite(pixelErr) || pixelErr > c.calibrationMaxPixelError) {
        issues.push({
          code: 'CALIBRATION_DRIFT',
          field: `calibrationAnchors[${i}]`,
          message: `标定锚点「${anchor.label}」存在投影漂移：偏差 ${Number.isFinite(pixelErr) ? pixelErr.toFixed(4) : 'NaN'} px，超出阈值 ${c.calibrationMaxPixelError} px（理论 [${projected.x.toFixed(3)}, ${projected.y.toFixed(3)}]，实报 [${anchor.pixel[0]}, ${anchor.pixel[1]}]）`,
          actual: anchor.pixel,
          expected: [Number(projected.x.toFixed(3)), Number(projected.y.toFixed(3))],
        });
      }
    }
  }

  return issues;
}

/**
 * 校验并无损导入 region.meta.json 为标准 MapEditorDocument：
 * 契约校验不通过时拒绝导入并返回全部违规明细，通过后可直接送入 validateMapDocument() 与 exportDualPayloads()。
 */
export function importRegionMetaToEditorDocument(meta: RegionMetaV1): RegionMetaImportResult {
  const issues = validateRegionMetaAgainstContract(meta);
  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const assets: MapAssetRefs = {
    scene: resolveRegionAssetUrl(meta.assets.baseUrl, meta.assets.scene),
    height: resolveRegionAssetUrl(meta.assets.baseUrl, meta.assets.height),
    light: resolveRegionAssetUrl(meta.assets.baseUrl, meta.assets.light),
    ...(meta.assets.floor ? { floor: resolveRegionAssetUrl(meta.assets.baseUrl, meta.assets.floor) } : {}),
  };

  const originX = Array.isArray(meta.worldOriginM) && Number.isFinite(meta.worldOriginM[0]) ? meta.worldOriginM[0] : 0;
  const originY = Array.isArray(meta.worldOriginM) && Number.isFinite(meta.worldOriginM[1]) ? meta.worldOriginM[1] : 0;
  const toLocalX = (x: number) => Number((x - originX).toFixed(4));
  const toLocalY = (y: number) => Number((y - originY).toFixed(4));

  const doc: MapEditorDocument = {
    sceneId: meta.regionId,
    revision: meta.revision,
    name: meta.name,
    projection: {
      ...meta.projection,
      reviewWidth: meta.projection.reviewWidth || meta.projection.width,
    },
    assets,
    bounds: [
      toLocalX(meta.bounds[0]),
      toLocalY(meta.bounds[1]),
      toLocalX(meta.bounds[2]),
      toLocalY(meta.bounds[3]),
    ],
    blocks: (meta.blocks ?? []).map((b) => ({
      ...b,
      points: b.points.map(([x, y]) => [toLocalX(x), toLocalY(y)] as [number, number]),
    })),
    junctions: (meta.junctions ?? []).map((j) => ({ ...j, x: toLocalX(j.x), y: toLocalY(j.y) })),
    landmarks: (meta.landmarks ?? []).map((lm) => ({ ...lm, x: toLocalX(lm.x), y: toLocalY(lm.y) })),
    spawns: (meta.spawns ?? []).map((sp) => ({ ...sp, x: toLocalX(sp.x), y: toLocalY(sp.y) })),
    atmosphereZones: (meta.atmosphereZones ?? []).map((az) => ({ ...az, x: toLocalX(az.x), y: toLocalY(az.y) })),
  };

  return { ok: true, issues: [], doc };
}
