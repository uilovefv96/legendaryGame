import * as THREE from 'three';
import { CHUNK_LOD_PIXELS, chunkKey, type ChunkCoord, type ChunkLod } from './worldChunkManager';
import type { WorldStreamManifest, WorldChunkManifestEntry, WorldZoneBiome } from './worldManifest';

/** 按实际贴图矩形判断，兼容一图跨两块的 B00/B01；A01 上下留白仍需底板。 */
export function paintedChunkKeys(manifest: WorldStreamManifest): Set<string> {
  const { chunkSize: size } = manifest.grid;
  const keys = new Set<string>();
  for (const entry of Object.values(manifest.chunks)) {
    if (!entry.sceneUrl) continue;
    const x = entry.sourceOffsetX ?? entry.col * size;
    const y = entry.sourceOffsetY ?? entry.row * size;
    const endX = x + (entry.sourceWidth ?? size);
    const endY = y + (entry.sourceHeight ?? size);
    for (let row = Math.ceil(y / size); (row + 1) * size <= endY; row++) {
      for (let col = Math.ceil(x / size); (col + 1) * size <= endX; col++) {
        keys.add(chunkKey(col, row));
      }
    }
  }
  return keys;
}

/** 确定性 2D 网格哈希（基于全局世界坐标，保证相邻 1024 分块边缘 100% 连续无缝）。 */
function hash2(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** 连续双线性值噪声（输入全局世界坐标，跨块边界无跳变）。 */
function valueNoise2D(wx: number, wy: number, cellSize: number): number {
  const gx = wx / cellSize;
  const gy = wy / cellSize;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0);
  const b = hash2(x0 + 1, y0);
  const c = hash2(x0, y0 + 1);
  const d = hash2(x0 + 1, y0 + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** 计算点到线段的最短距离，用于绘制贯穿全图的连续官道与林间古道。 */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const lenSq = abx * abx + aby * aby || 1;
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / lenSq));
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

/** 全图主干道折线（A01 城南出口 -> 北桥头 -> 青石桥 -> 南桥头 -> 寒林古道 -> 远郊营地）。 */
const WORLD_ROAD_SEGMENTS: ReadonlyArray<[number, number, number, number, number]> = [
  [860, 480, 1180, 860, 118],
  [1180, 860, 1535, 1320, 106],
  [1535, 1320, 1535, 1840, 110],
  [1535, 1840, 1980, 2060, 96],
  [1980, 2060, 2450, 2150, 92],
  [2450, 2150, 3480, 2540, 94],
  // 东侧城郊支路
  [1180, 860, 2380, 720, 86],
  [2380, 720, 3260, 1180, 80],
];

/** 判断大世界坐标是否落在自然弯曲的 B01 竹溪河道及湿润岸边范围内。 */
function streamProfile(wx: number, wy: number): { inWater: boolean; bankBlend: number } {
  if (wx < 1010 || wx > 3040) return { inWater: false, bankBlend: 0 };
  const wave = Math.sin(wx * 0.0042) * 22 + Math.cos(wx * 0.011) * 9;
  const centerY = 1585 + wave;
  const halfWater = 104 + Math.sin(wx * 0.007) * 12;
  const dist = Math.abs(wy - centerY);
  if (dist < halfWater) return { inWater: true, bankBlend: 1 };
  const bankDist = dist - halfWater;
  if (bankDist < 58) return { inWater: false, bankBlend: 1 - bankDist / 58 };
  return { inWater: false, bankBlend: 0 };
}

/**
 * 生成写实古风无缝 1024 标准分块纹理（彻底替代测试方格）：
 * - 基于全局世界坐标连续采样多层噪声、夯土车辙官道、鹅卵石溪岸、青石板拼缝拱桥、苔藓寒林与山寨营地；
 * - 相邻分块边缘 100% 连续无接缝；仅在显式开启 showGrid 时叠加调试边框。
 */
export function createWuxiaChunkTexture(
  entry: WorldChunkManifestEntry,
  coord: ChunkCoord,
  lod: ChunkLod,
  showGrid: boolean
): THREE.CanvasTexture {
  const px = Math.min(512, CHUNK_LOD_PIXELS[lod] === 2048 ? 512 : CHUNK_LOD_PIXELS[lod] === 512 ? 256 : 512);
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(px, px);
  const data = img.data;

  const worldOriginX = coord.col * 1024;
  const worldOriginY = coord.row * 1024;
  const stepWorld = 1024 / px;

  // 各生态基色（古风低饱和青灰/苔绿/枯土色系，与 A01 古城门 V2 视觉无缝衔接）
  const biomeBase: Record<WorldZoneBiome, [number, number, number]> = {
    'city-gate': [96, 92, 82],
    'official-road': [90, 92, 76],
    'bamboo-stream': [66, 84, 68],
    'wild-woods': [64, 76, 60],
  };
  const [br, bg, bb] = biomeBase[entry.biome] ?? biomeBase['official-road'];

  for (let py = 0; py < px; py++) {
    const wy = worldOriginY + py * stepWorld;
    for (let pxIdx = 0; pxIdx < px; pxIdx++) {
      const wx = worldOriginX + pxIdx * stepWorld;

      const nLarge = valueNoise2D(wx, wy, 220);
      const nMid = valueNoise2D(wx, wy, 68);
      const nFine = valueNoise2D(wx, wy, 18);
      const shade = 0.84 + nLarge * 0.22 + (nMid - 0.5) * 0.14 + (nFine - 0.5) * 0.08;

      let r = br * shade;
      let g = bg * shade;
      let b = bb * shade;

      // 枯草/青苔自然斑块过渡
      if (nLarge > 0.58) {
        const moss = (nLarge - 0.58) * 1.4;
        r = r * (1 - moss * 0.25) + 58 * moss * 0.25;
        g = g * (1 - moss * 0.25) + 86 * moss * 0.25;
        b = b * (1 - moss * 0.25) + 56 * moss * 0.25;
      }

      // 1. 贯穿全图的夯土/青石官道（带双道车辙暗痕与碎石路缘）
      let minRoadRatio = 99;
      for (const [ax, ay, bx, by, halfW] of WORLD_ROAD_SEGMENTS) {
        const d = distToSegment(wx, wy, ax, ay, bx, by);
        const ratio = d / halfW;
        if (ratio < minRoadRatio) minRoadRatio = ratio;
      }
      if (minRoadRatio < 1.18) {
        const wobble = (nMid - 0.5) * 0.18;
        const edge = Math.max(0, Math.min(1, 1 - (minRoadRatio + wobble - 0.72) / 0.42));
        if (edge > 0) {
          const rut = Math.abs(minRoadRatio - 0.36) < 0.09 ? 0.86 : 1;
          const roadR = (132 + (nFine - 0.5) * 16) * rut;
          const roadG = (122 + (nFine - 0.5) * 14) * rut;
          const roadB = (102 + (nFine - 0.5) * 12) * rut;
          r = r * (1 - edge) + roadR * edge;
          g = g * (1 - edge) + roadG * edge;
          b = b * (1 - edge) + roadB * edge;
        }
      }

      // 2. 远郊黑风寨夯土营地空地（围绕 x=3480, y=2540）
      const campDist = Math.hypot(wx - 3480, wy - 2540);
      if (campDist < 280) {
        const t = Math.max(0, 1 - campDist / 280);
        const campBlend = t * t * 0.78;
        r = r * (1 - campBlend) + (116 + (nFine - 0.5) * 14) * campBlend;
        g = g * (1 - campBlend) + (104 + (nFine - 0.5) * 12) * campBlend;
        b = b * (1 - campBlend) + (86 + (nFine - 0.5) * 10) * campBlend;
      }

      // 3. B01 竹溪蜿蜒河床与湿润鹅卵石岸边（桥面 x ∈ [1410, 1660] 单独覆盖，不泛水）
      const onBridgeX = wx >= 1408 && wx <= 1662;
      const onBridgeY = wy >= 1438 && wy <= 1722;
      if (!(onBridgeX && onBridgeY)) {
        const sp = streamProfile(wx, wy);
        if (sp.inWater) {
          const depthNoise = 0.82 + nMid * 0.25;
          r = 26 * depthNoise;
          g = 58 * depthNoise;
          b = 64 * depthNoise;
        } else if (sp.bankBlend > 0) {
          // 湿润深褐石岸 + 鹅卵石颗粒
          const pebble = nFine > 0.66 ? 1.18 : 0.88;
          const bankR = 78 * pebble;
          const bankG = 76 * pebble;
          const bankB = 68 * pebble;
          const k = sp.bankBlend * 0.85;
          r = r * (1 - k) + bankR * k;
          g = g * (1 - k) + bankG * k;
          b = b * (1 - k) + bankB * k;
        }
      }

      // 4. 古风青石拱桥（x ∈ [1410, 1660], y ∈ [1440, 1720]：青石板拼缝 + 中轴明度引路 + 边沿暗影）
      if (onBridgeX && onBridgeY) {
        const slabX = ((wx - 1410) % 42 + 42) % 42;
        const slabY = ((wy - 1440) % 28 + 28) % 28;
        const mortar = slabX < 2.2 || slabY < 2.0 ? 0.72 : 1.0;
        const centerHighlight = 1.08 - Math.abs(wx - 1535) / 480;
        const stoneShade = mortar * centerHighlight * (0.94 + nFine * 0.12);
        r = 142 * stoneShade;
        g = 136 * stoneShade;
        b = 124 * stoneShade;
        // 东西两侧桥沿石条压边
        if (wx < 1426 || wx > 1644) {
          r *= 0.76;
          g *= 0.76;
          b *= 0.76;
        }
      }

      // 5. 斑驳树冠投影（在寒林与竹溪沿岸叠加柔和斑驳树影，增强纵深层次）
      if (entry.biome === 'wild-woods' || entry.biome === 'bamboo-stream') {
        const canopy = valueNoise2D(wx + 310, wy - 190, 130);
        if (canopy > 0.64 && !(onBridgeX && onBridgeY)) {
          const dim = 1 - (canopy - 0.64) * 0.62;
          r *= dim;
          g *= dim;
          b *= dim;
        }
      }

      const idx = (py * px + pxIdx) * 4;
      data[idx] = Math.max(0, Math.min(255, r));
      data[idx + 1] = Math.max(0, Math.min(255, g));
      data[idx + 2] = Math.max(0, Math.min(255, b));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // 仅在开发调试开启块边界时叠加标尺与块号，默认实景模式完全纯净
  if (showGrid) {
    ctx.strokeStyle = 'rgba(243, 198, 105, 0.55)';
    ctx.lineWidth = Math.max(1.5, px / 256);
    ctx.strokeRect(1, 1, px - 2, px - 2);
    ctx.fillStyle = 'rgba(20, 17, 13, 0.72)';
    ctx.fillRect(10, 10, 210, 28);
    ctx.fillStyle = '#f5dfae';
    ctx.font = `bold ${Math.max(11, px / 38)}px Consolas, monospace`;
    ctx.fillText(`${coord.key} · ${entry.title}`, 16, 29);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
