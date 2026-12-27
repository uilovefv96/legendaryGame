import {
  validateRegionMetaAgainstContract,
  type RegionMetaV1,
} from '../editor/mapEditorModel';
import {
  createWorldManifestFromRegionMeta,
  createWorldManifestFromRegionMetas,
  type WorldStreamManifest,
} from '../renderer/three/worldManifest';

/**
 * 临川大主城核心区（A01～A06，4×3 共 12 个 1024×1024 标准分块）元数据注册表。
 * 严格对齐 Blender 模块化区域产线的发布目录约定，零手抄像素坐标。
 */
export const CITY_CORE_REGION_URLS = [
  '/visual-a01/regions/city-a06/region.meta.json',
  '/visual-a01/regions/city-a05/region.meta.json',
  '/visual-a01/regions/city-a04/region.meta.json',
  '/visual-a01/regions/city-a03/region.meta.json',
  '/visual-a01/regions/city-a02/region.meta.json',
  '/visual-a01/regions/city-a01/region.meta.json',
] as const;

/**
 * 临川城郊东线（B00 城外官道 + B01 竹溪石桥，2×2 共 4 个 1024×1024 标准分块）元数据注册表。
 * 与主城共用同一套斜 45° 契约与零接缝整图合烘管线，零手抄像素坐标。
 */
export const SUBURB_EAST_REGION_URLS = [
  '/visual-a01/regions/suburb-b00/region.meta.json',
  '/visual-a01/regions/suburb-b01/region.meta.json',
] as const;

export interface CityCoreAtlasLoadResult {
  manifest?: WorldStreamManifest;
  loadedCount: number;
  errors: string[];
}

export interface SingleRegionLoadResult {
  manifest?: WorldStreamManifest;
  error?: string;
}

export interface RegionFetchOptions {
  /** 可选自定义 fetch（便于单测注入离线夹具，默认使用浏览器全局 fetch）。 */
  fetcher?: typeof fetch;
}

async function fetchAndValidateRegionMeta(
  url: string,
  fetcher: typeof fetch
): Promise<{ meta?: RegionMetaV1; error?: string }> {
  const trimmed = url.trim();
  if (!trimmed) {
    return { error: '区域元数据路径为空' };
  }

  let response: Response;
  try {
    response = await fetcher(trimmed);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { error: `${trimmed} 请求失败：${reason}` };
  }

  if (!response.ok) {
    return { error: `${trimmed} 加载失败（HTTP ${response.status}）` };
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return { error: `${trimmed} 返回内容不是合法 JSON（可能该区域尚未导出发布）` };
  }

  const meta = parsed as RegionMetaV1;
  const issues = validateRegionMetaAgainstContract(meta);
  if (issues.length > 0) {
    const detail = issues.map((i) => `[${i.code}] ${i.message}`).join('；');
    return { error: `${trimmed} 契约校验失败：${detail}` };
  }

  return { meta };
}

/**
 * 并发拉取临川大主城核心区 6 份 region.meta.json 并自动拼装为 4×3（12 块）连续大世界清单。
 * 若部分区域尚未发布或契约校验失败，返回清晰错误列表而不静默放行残缺数据。
 */
export async function loadCityCoreWorldManifest(
  options: RegionFetchOptions & { urls?: ReadonlyArray<string> } = {}
): Promise<CityCoreAtlasLoadResult> {
  const urls = options.urls ?? CITY_CORE_REGION_URLS;
  const fetcher = options.fetcher ?? globalThis.fetch;
  if (typeof fetcher !== 'function') {
    return { loadedCount: 0, errors: ['当前运行环境不支持 fetch，无法拉取大主城区域清单'] };
  }

  const results = await Promise.all(urls.map((url) => fetchAndValidateRegionMeta(url, fetcher)));
  const metas: RegionMetaV1[] = [];
  const errors: string[] = [];

  for (const item of results) {
    if (item.meta) {
      metas.push(item.meta);
    } else if (item.error) {
      errors.push(item.error);
    }
  }

  const loadedCount = metas.length;
  if (loadedCount < urls.length || errors.length > 0) {
    return {
      loadedCount,
      errors: [`临川大主城核心区未齐备（已就绪 ${loadedCount}/${urls.length}）`, ...errors],
    };
  }

  try {
    const manifest = createWorldManifestFromRegionMetas(metas, {
      worldId: 'linchuan-city-core',
      name: '临川大主城 (A01~A06)',
    });
    return { manifest, loadedCount, errors: [] };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      loadedCount,
      errors: [`临川大主城拼装失败：${reason}`],
    };
  }
}

/**
 * 并发拉取临川城郊东线（B00 城外官道 + B01 竹溪石桥）2 份 region.meta.json，
 * 自动拼装为 2×2（4 块）连续城郊大世界清单。
 */
export async function loadSuburbEastWorldManifest(
  options: RegionFetchOptions & { urls?: ReadonlyArray<string> } = {}
): Promise<CityCoreAtlasLoadResult> {
  const urls = options.urls ?? SUBURB_EAST_REGION_URLS;
  const fetcher = options.fetcher ?? globalThis.fetch;
  if (typeof fetcher !== 'function') {
    return { loadedCount: 0, errors: ['当前运行环境不支持 fetch，无法拉取城郊东线区域清单'] };
  }

  const results = await Promise.all(urls.map((url) => fetchAndValidateRegionMeta(url, fetcher)));
  const metas: RegionMetaV1[] = [];
  const errors: string[] = [];
  for (const item of results) {
    if (item.meta) metas.push(item.meta);
    else if (item.error) errors.push(item.error);
  }
  const loadedCount = metas.length;
  if (loadedCount < urls.length || errors.length > 0) {
    return {
      loadedCount,
      errors: [`临川城郊东线未齐备（已就绪 ${loadedCount}/${urls.length}）`, ...errors],
    };
  }
  try {
    const manifest = createWorldManifestFromRegionMetas(metas, {
      worldId: 'linchuan-suburb-east',
      name: '临川城郊东线 (B00~B01)',
    });
    return { manifest, loadedCount, errors: [] };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      loadedCount,
      errors: [`临川城郊东线拼装失败：${reason}`],
    };
  }
}

/**
 * 拉取单个新烘焙区域的 region.meta.json 并封装为独立可实走的大世界清单
 *（供 ?preview=world&regionMeta=<url> 直接进入 workbench-street 或任意单个 city-a0X 验收）。
 */
export async function loadSingleRegionWorldManifest(
  metaUrl: string,
  options: RegionFetchOptions = {}
): Promise<SingleRegionLoadResult> {
  const fetcher = options.fetcher ?? globalThis.fetch;
  if (typeof fetcher !== 'function') {
    return { error: '当前运行环境不支持 fetch，无法拉取单区元数据' };
  }

  const fetched = await fetchAndValidateRegionMeta(metaUrl, fetcher);
  if (!fetched.meta) {
    return { error: fetched.error ?? `无法加载区域元数据：${metaUrl}` };
  }

  try {
    const manifest = createWorldManifestFromRegionMeta(fetched.meta);
    return { manifest };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { error: `单区清单装配失败 (${metaUrl})：${reason}` };
  }
}
