/**
 * 大世界 1024 标准块流式加载、多精度档位与 LRU 显存回收内核。
 *
 * 严格遵循《地图资产生产规范》决策 33：
 * - 逻辑块大小默认 1024×1024，支持 512 / 1024 / 2048 三档像素精度按需加载；
 * - 块边界严格采用「左闭右开、上闭下开」[col*S, (col+1)*S) × [row*S, (row+1)*S)；
 * - 跨块物件按稳定 ID 去重，避免相邻块重复渲染或重复碰撞；
 * - 超出视口与预加载环的远端块按 LRU 策略淘汰并触发显存 dispose 回调。
 */

export type ChunkLod = 'low' | 'standard' | 'high';

export const CHUNK_LOD_PIXELS: Record<ChunkLod, 512 | 1024 | 2048> = {
  low: 512,
  standard: 1024,
  high: 2048,
};

export interface ChunkCoord {
  col: number;
  row: number;
  key: string;
}

export interface WorldViewportRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface WorldChunkGridConfig {
  /** 逻辑块边长（默认 1024 逻辑像素）。 */
  chunkSize: number;
  /** 世界总列数（X 方向）。 */
  cols: number;
  /** 世界总行数（Y 方向）。 */
  rows: number;
  /** 视口外围预加载块环数（默认 1，确保斜向滚动不露底）。 */
  preloadMargin: number;
  /** 缓存上限（超出后按 LRU 淘汰非活跃块并释放 GPU 资源）。 */
  maxCachedChunks: number;
}

export interface CrossChunkObject {
  id: string;
  chunkKeys: readonly string[];
}

export interface ChunkStreamStats {
  lod: ChunkLod;
  lodPixels: number;
  visibleCount: number;
  cachedCount: number;
  totalLoaded: number;
  totalEvicted: number;
  activeKeys: string[];
}

export function chunkKey(col: number, row: number): string {
  return `c${col}_r${row}`;
}

/**
 * 将世界逻辑像素坐标映射到所属块坐标（左闭右开、上闭下开）。
 * 边界点 x = col * chunkSize 严格归属 col，绝不双归属或漏归属。
 */
export function worldPointToChunk(
  x: number,
  y: number,
  chunkSize: number
): { col: number; row: number; localX: number; localY: number; key: string } {
  const col = Math.floor(x / chunkSize);
  const row = Math.floor(y / chunkSize);
  const localX = x - col * chunkSize;
  const localY = y - row * chunkSize;
  return { col, row, localX, localY, key: chunkKey(col, row) };
}

/** 计算给定正交视口覆盖的「直接可见块」与「含缓冲环预加载块」。 */
export function computeVisibleChunks(
  viewport: WorldViewportRect,
  config: WorldChunkGridConfig
): { visible: ChunkCoord[]; keep: ChunkCoord[] } {
  const { chunkSize, cols, rows, preloadMargin } = config;
  const eps = 1e-6;

  // 左闭右开：maxX 恰好落在边界时属于前一块，因此减去极小量 eps
  const visMinCol = Math.max(0, Math.floor(viewport.minX / chunkSize));
  const visMaxCol = Math.min(cols - 1, Math.floor((viewport.maxX - eps) / chunkSize));
  const visMinRow = Math.max(0, Math.floor(viewport.minY / chunkSize));
  const visMaxRow = Math.min(rows - 1, Math.floor((viewport.maxY - eps) / chunkSize));

  const visible: ChunkCoord[] = [];
  for (let row = visMinRow; row <= visMaxRow; row++) {
    for (let col = visMinCol; col <= visMaxCol; col++) {
      visible.push({ col, row, key: chunkKey(col, row) });
    }
  }

  const keepMinCol = Math.max(0, visMinCol - preloadMargin);
  const keepMaxCol = Math.min(cols - 1, visMaxCol + preloadMargin);
  const keepMinRow = Math.max(0, visMinRow - preloadMargin);
  const keepMaxRow = Math.min(rows - 1, visMaxRow + preloadMargin);

  const keep: ChunkCoord[] = [];
  for (let row = keepMinRow; row <= keepMaxRow; row++) {
    for (let col = keepMinCol; col <= keepMaxCol; col++) {
      keep.push({ col, row, key: chunkKey(col, row) });
    }
  }

  return { visible, keep };
}

/** 跨块物件按稳定 ID 去重（保证跨越相邻块边界的建筑/桥体只实例化一次）。 */
export function deduplicateCrossChunkObjects<T extends CrossChunkObject>(
  objects: ReadonlyArray<T>,
  activeChunkKeys: ReadonlySet<string>
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const obj of objects) {
    if (seen.has(obj.id)) continue;
    if (obj.chunkKeys.some((k) => activeChunkKeys.has(k))) {
      seen.add(obj.id);
      out.push(obj);
    }
  }
  return out;
}

interface CacheEntry<T> {
  coord: ChunkCoord;
  lod: ChunkLod;
  resource: T;
  lastUsedTick: number;
  visible: boolean;
}

/**
 * 大世界分块 LRU 流式缓存管理器：
 * 负责按视口加载缺失块、切换可见性、并在超出缓存上限时淘汰最久未用块以释放 GPU 显存。
 */
export class WorldChunkStreamCache<T> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private tick = 0;
  private lod: ChunkLod;
  private totalLoaded = 0;
  private totalEvicted = 0;

  constructor(
    private readonly config: WorldChunkGridConfig,
    initialLod: ChunkLod = 'standard'
  ) {
    this.lod = initialLod;
  }

  get currentLod(): ChunkLod {
    return this.lod;
  }

  /** 切换 512 / 1024 / 2048 精度档位，自动释放旧档位缓存。 */
  setLod(nextLod: ChunkLod, onDispose: (resource: T, coord: ChunkCoord) => void): void {
    if (this.lod === nextLod) return;
    this.lod = nextLod;
    this.clear(onDispose);
  }

  /** 按当前视口同步活跃块，自动加载新块并淘汰超限的远端冷块。 */
  syncViewport(
    viewport: WorldViewportRect,
    onLoad: (coord: ChunkCoord, lod: ChunkLod) => T,
    onVisibilityChange: (resource: T, visible: boolean) => void,
    onDispose: (resource: T, coord: ChunkCoord) => void,
    background?: { painted: ReadonlySet<string>; placeholder: T }
  ): ChunkStreamStats {
    this.tick++;
    const { visible, keep } = computeVisibleChunks(viewport, this.config);
    const visibleSet = new Set(visible.map((c) => c.key));
    const keepSet = new Set(keep.map((c) => c.key));

    // 精绘块仅登记缓存占位；程序底板优先补可见块，每帧至多一块。通用缓存调用不设限。
    let budget = background ? 1 : Infinity;
    const ordered = background ? [...visible, ...keep.filter(c => !visibleSet.has(c.key))] : keep;
    for (const coord of ordered) {
      let entry = this.entries.get(coord.key);
      if (!entry) {
        let resource: T;
        if (background?.painted.has(coord.key)) {
          resource = background.placeholder;
        } else {
          if (budget === 0) continue;
          budget--;
          resource = onLoad(coord, this.lod);
        }
        entry = {
          coord,
          lod: this.lod,
          resource,
          lastUsedTick: this.tick,
          visible: false,
        };
        this.entries.set(coord.key, entry);
        this.totalLoaded++;
      } else {
        entry.lastUsedTick = this.tick;
      }
    }

    // 2. 同步可见性（仅视口内块可见，缓冲环外隐藏但暂留缓存）
    for (const entry of this.entries.values()) {
      const nextVisible = visibleSet.has(entry.coord.key);
      if (entry.visible !== nextVisible) {
        entry.visible = nextVisible;
        onVisibilityChange(entry.resource, nextVisible);
      }
    }

    // 3. 超出缓存上限时，仅淘汰不在 keepSet（视口+预加载环）内的最久未用块
    if (this.entries.size > this.config.maxCachedChunks) {
      const candidates = [...this.entries.values()]
        .filter((e) => !keepSet.has(e.coord.key))
        .sort((a, b) => a.lastUsedTick - b.lastUsedTick);

      const excess = this.entries.size - this.config.maxCachedChunks;
      for (let i = 0; i < Math.min(excess, candidates.length); i++) {
        const victim = candidates[i];
        this.entries.delete(victim.coord.key);
        onDispose(victim.resource, victim.coord);
        this.totalEvicted++;
      }
    }

    return {
      lod: this.lod,
      lodPixels: CHUNK_LOD_PIXELS[this.lod],
      visibleCount: visible.length,
      cachedCount: this.entries.size,
      totalLoaded: this.totalLoaded,
      totalEvicted: this.totalEvicted,
      activeKeys: visible.map((c) => c.key),
    };
  }

  /** 清空全部缓存块并释放所有 GPU 资源。 */
  clear(onDispose: (resource: T, coord: ChunkCoord) => void): void {
    for (const entry of this.entries.values()) {
      onDispose(entry.resource, entry.coord);
      this.totalEvicted++;
    }
    this.entries.clear();
  }
}
