import * as THREE from 'three';
import type { WorldStreamManifest } from './worldManifest';

export type WeatherStateMode = 'clear' | 'snowing' | 'melting';

export interface WeatherState {
  mode: WeatherStateMode;
  /** 积雪覆盖度 0（完全晴朗无雪）~ 1（盛雪满覆） */
  snowAmount: number;
  /** 实时飘雪粒子强度 0 ~ 1 */
  snowfallIntensity: number;
  /** 炊烟/水汽薄雾浓度 0 ~ 1 */
  mistDensity: number;
}

export interface SnowMaskSource {
  /** 可选离线烘焙的雪景底图与雪罩贴图；缺省时自动启用程序化雪罩回退 */
  snowSceneUrl?: string;
  snowMaskUrl?: string;
}

export interface BridgeElevationZone {
  id: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  halfWidthPx: number;
  /** 桥拱最高抬升逻辑像素（例如 archRiseM * 57.6 / Math.SQRT2） */
  peakLiftPx: number;
}

export interface DualStateGroundMaterialOptions {
  sceneTex: THREE.Texture;
  heightTex?: THREE.Texture | null;
  snowSceneTex?: THREE.Texture | null;
  snowMaskTex?: THREE.Texture | null;
  initialSnowAmount?: number;
  /** 区块在大世界中的逻辑像素原点（用于程序化雪噪点世界坐标连续采样，消除 1024 块边界接缝） */
  worldOriginPx?: THREE.Vector2;
  /** 区块在大世界中的逻辑像素宽高（默认 1024×1024） */
  worldSizePx?: THREE.Vector2;
}

export interface DualStateOcclusionMaterialOptions extends DualStateGroundMaterialOptions {
  sizePx: THREE.Vector2;
  /** 屏幕视觉脚点（已叠加 -liftPx 抬升，用于计算前景遮挡椭圆包围范围） */
  feet: THREE.Vector2[];
  /** 地面平面脚点（未叠加抬升，用于精确采样 heightMap 中的桥面/地面基准高度，防止过桥时采样偏移到水面或栏杆） */
  mapFeet?: THREE.Vector2[];
  risePx: number;
  staturePx?: number;
  maxActors?: number;
}

/** 契约标准拱桥抬升高度：57.6 px/m * 1.55m / sqrt(2) ≈ 63.13px */
const DEFAULT_BRIDGE_PEAK_LIFT_PX = (57.6 * 1.55) / Math.SQRT2;
const DEFAULT_MAX_OCCLUSION_ACTORS = 8;

let fallbackWhiteTex: THREE.DataTexture | null = null;
function getFallbackTex(): THREE.DataTexture {
  if (!fallbackWhiteTex) {
    const data = new Uint8Array([0, 0, 0, 255]);
    fallbackWhiteTex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    fallbackWhiteTex.needsUpdate = true;
  }
  return fallbackWhiteTex;
}

function clamp01(value: number): number {
  return THREE.MathUtils.clamp(Number.isFinite(value) ? value : 0, 0, 1);
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(target, current + maxDelta);
  if (current > target) return Math.max(target, current - maxDelta);
  return target;
}

/**
 * 创建初始晴雪天气状态。
 */
export function createWeatherState(
  mode: WeatherStateMode = 'clear',
  snowAmount = mode === 'snowing' ? 0.35 : 0
): WeatherState {
  const clampedSnow = clamp01(snowAmount);
  return {
    mode,
    snowAmount: clampedSnow,
    snowfallIntensity: mode === 'snowing' ? 1 : 0,
    mistDensity: mode === 'snowing' ? 0.55 : mode === 'melting' ? 0.38 : 0.16,
  };
}

/**
 * 按帧时间步长推进晴/雪/融雪天气状态：
 * - snowing 阶段以约 0.18/s 渐增积雪，飘雪强度平滑升至 1；
 * - melting / clear 阶段以约 0.14/s 渐融积雪，飘雪强度平滑降至 0；
 * - dt <= 0 时保持当前状态不变，所有权重严格钳位在 [0, 1]。
 */
export function stepWeatherState(
  current: WeatherState,
  targetSnowAmount: number,
  mode: WeatherStateMode,
  dt: number
): WeatherState {
  if (dt <= 0) {
    return current;
  }

  const targetSnow = clamp01(targetSnowAmount);
  const snowRate = mode === 'snowing' ? 0.18 : 0.14;
  const nextSnow = clamp01(moveToward(clamp01(current.snowAmount), targetSnow, snowRate * dt));

  const targetSnowfall = mode === 'snowing' ? 1 : 0;
  const snowfallAlpha = 1 - Math.exp(-dt * (mode === 'snowing' ? 2.6 : 3.2));
  const nextSnowfall = clamp01(
    THREE.MathUtils.lerp(clamp01(current.snowfallIntensity), targetSnowfall, snowfallAlpha)
  );

  const targetMist =
    mode === 'snowing'
      ? 0.45 + nextSnow * 0.35
      : mode === 'melting'
        ? 0.18 + nextSnow * 0.38
        : 0.14 + nextSnow * 0.18;
  const mistAlpha = 1 - Math.exp(-dt * 1.8);
  const nextMist = clamp01(THREE.MathUtils.lerp(clamp01(current.mistDensity), targetMist, mistAlpha));

  return {
    mode,
    snowAmount: nextSnow,
    snowfallIntensity: nextSnowfall < 0.001 && targetSnowfall === 0 ? 0 : nextSnowfall,
    mistDensity: nextMist,
  };
}

/**
 * 纯函数：计算积雪对大世界环境天光与寒水冷调的色彩修正。
 * 积雪升高时赋予清冷天光；夜间保留灯笼暖色对比，不把场景洗平。
 */
export function computeSnowColorTint(
  snowAmount: number,
  timePhase: number
): {
  ambientTint: [number, number, number];
  snowCoolFactor: number;
  waterIceTint: [number, number, number];
} {
  const snow = clamp01(snowAmount);
  const phase = THREE.MathUtils.clamp(Number.isFinite(timePhase) ? timePhase : 0, 0, 2);
  const nightWeight = THREE.MathUtils.clamp((phase - 0.65) / 1.35, 0, 1);

  const snowCoolFactor = snow * (1 - nightWeight * 0.25);
  const ambientTint: [number, number, number] = [
    THREE.MathUtils.lerp(1.0, 0.88 - nightWeight * 0.08, snow),
    THREE.MathUtils.lerp(1.0, 0.94 - nightWeight * 0.04, snow),
    THREE.MathUtils.lerp(1.0, 1.04, snow),
  ];

  const waterIceTint: [number, number, number] = [
    THREE.MathUtils.lerp(0.14, 0.20 - nightWeight * 0.09, snow),
    THREE.MathUtils.lerp(0.36, 0.44 - nightWeight * 0.18, snow),
    THREE.MathUtils.lerp(0.41, 0.56 - nightWeight * 0.16, snow),
  ];

  return {
    ambientTint,
    snowCoolFactor,
    waterIceTint,
  };
}

/**
 * 采样大世界坐标处所有拱桥的高差抬升（逻辑像素）。
 * 位于桥长 t ∈ [0, 1] 与横向 |d| <= halfWidthPx 之外时返回 0。
 */
export function sampleBridgeElevationPx(
  wx: number,
  wy: number,
  bridges: ReadonlyArray<BridgeElevationZone>
): number {
  let maxLift = 0;
  for (const bridge of bridges) {
    const dx = bridge.endX - bridge.startX;
    const dy = bridge.endY - bridge.startY;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-4 || bridge.halfWidthPx <= 0 || bridge.peakLiftPx <= 0) continue;

    const len = Math.sqrt(lenSq);
    const apx = wx - bridge.startX;
    const apy = wy - bridge.startY;
    const t = (apx * dx + apy * dy) / lenSq;
    if (t <= 0 || t >= 1) continue;

    const lateralDist = Math.abs(apx * dy - apy * dx) / len;
    if (lateralDist >= bridge.halfWidthPx) continue;

    // 桥面中段保持饱满弧高，靠近两侧栏杆边缘 (0.65 ~ 1.0) 平滑回落
    const u = THREE.MathUtils.clamp((lateralDist / bridge.halfWidthPx - 0.65) / 0.35, 0, 1);
    const lateralSmoothstep = 1 - u * u * (3 - 2 * u);
    const archFactor = Math.pow(Math.sin(t * Math.PI), 1.2);
    const lift = archFactor * lateralSmoothstep * bridge.peakLiftPx;
    if (lift > maxLift) maxLift = lift;
  }
  return maxLift;
}

/**
 * 帧率无关指数平滑：驱动角色过桥视觉高度平滑抬升与回落。
 */
export function smoothActorElevation(currentLiftPx: number, targetLiftPx: number, dt: number): number {
  if (dt <= 0) return currentLiftPx;
  const alpha = 1 - Math.exp(-dt * 12);
  return currentLiftPx + (targetLiftPx - currentLiftPx) * alpha;
}

/**
 * 从 WorldStreamManifest 自动提取拱桥高差区间（零手抄像素坐标）：
 * 1. 优先匹配 RegionMetaV1 挂载的成对桥头地标（如 bridge_west / bridge_east 或含「西桥头/东桥头」的成对地标）；
 * 2. 对默认 jianghu-suburb-01 清单（仅含 world-b01-bridge 中点地标），自动结合南北溪水块间最近的两侧桥口路点推导桥轴。
 */
export function extractBridgeZonesFromManifest(manifest: WorldStreamManifest): BridgeElevationZone[] {
  const zones: BridgeElevationZone[] = [];
  const usedIds = new Set<string>();

  interface EndpointCandidate {
    id: string;
    x: number;
    y: number;
    groupKey: string;
    side: 'start' | 'end';
  }

  const candidates: EndpointCandidate[] = [];
  for (const lm of manifest.landmarks) {
    const idLower = lm.id.toLowerCase();
    const isBridgeEndpoint =
      idLower.includes('bridge_west') ||
      idLower.includes('bridge_east') ||
      idLower.includes('bridge_north') ||
      idLower.includes('bridge_south') ||
      idLower.includes('bridge_start') ||
      idLower.includes('bridge_end') ||
      (lm.name.includes('桥') &&
        (lm.name.includes('西') ||
          lm.name.includes('东') ||
          lm.name.includes('南') ||
          lm.name.includes('北') ||
          lm.name.includes('起') ||
          lm.name.includes('止')));
    if (!isBridgeEndpoint) continue;

    let groupKey = '';
    const colonIdx = lm.id.lastIndexOf(':');
    if (colonIdx > 0 && idLower.includes('bridge_')) {
      groupKey = lm.id.slice(0, colonIdx);
    } else {
      groupKey = lm.name
        .replace(/[东西南北起止]桥头/g, '')
        .replace(/桥头/g, '')
        .trim();
    }

    const isStart =
      idLower.includes('west') ||
      idLower.includes('north') ||
      idLower.includes('start') ||
      lm.name.includes('西') ||
      lm.name.includes('北') ||
      lm.name.includes('起');

    candidates.push({
      id: lm.id,
      x: lm.x,
      y: lm.y,
      groupKey: groupKey || 'bridge',
      side: isStart ? 'start' : 'end',
    });
  }

  const grouped = new Map<string, EndpointCandidate[]>();
  for (const item of candidates) {
    const list = grouped.get(item.groupKey) ?? [];
    list.push(item);
    grouped.set(item.groupKey, list);
  }

  for (const [groupKey, list] of grouped.entries()) {
    const startPt = list.find((c) => c.side === 'start');
    const endPt = list.find((c) => c.side === 'end' && c.id !== startPt?.id);
    if (!startPt || !endPt) continue;
    const spanPx = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
    if (spanPx < 40) continue;

    usedIds.add(startPt.id);
    usedIds.add(endPt.id);
    zones.push({
      id: `bridge:${groupKey}`,
      startX: startPt.x,
      startY: startPt.y,
      endX: endPt.x,
      endY: endPt.y,
      halfWidthPx: Math.max(82, Math.min(125, spanPx * 0.2)),
      peakLiftPx: DEFAULT_BRIDGE_PEAK_LIFT_PX,
    });
  }

  // 回退策略：针对 jianghu-suburb-01 默认清单（地标 world-b01-bridge 仅含中点，junctions 含桥东北口与桥西南阶口）
  if (zones.length === 0) {
    const bridgeMid = manifest.landmarks.find(
      (lm) => !usedIds.has(lm.id) && (lm.id === 'world-b01-bridge' || lm.name.includes('石桥') || lm.name.includes('拱桥'))
    );
    if (bridgeMid) {
      const nearby = manifest.junctions
        .map((j) => ({
          x: j.x,
          y: j.y,
          dist: Math.hypot(j.x - bridgeMid.x, j.y - bridgeMid.y),
        }))
        .filter((j) => j.dist >= 60 && j.dist <= 420)
        .sort((a, b) => a.dist - b.dist);

      let bestPair: [{ x: number; y: number }, { x: number; y: number }] | null = null;
      let bestScore = Infinity;
      for (let i = 0; i < nearby.length; i++) {
        for (let k = i + 1; k < nearby.length; k++) {
          const a = nearby[i];
          const b = nearby[k];
          const vax = a.x - bridgeMid.x;
          const vay = a.y - bridgeMid.y;
          const vbx = b.x - bridgeMid.x;
          const vby = b.y - bridgeMid.y;
          // 要求两个桥口路点分别落在桥中点的两侧
          const dot = vax * vbx + vay * vby;
          if (dot >= -1000) continue;
          const score = a.dist + b.dist;
          if (score < bestScore) {
            bestScore = score;
            bestPair = [a, b];
          }
        }
      }

      if (bestPair) {
        const [p0, p1] = bestPair;
        const spanPx = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        zones.push({
          id: `bridge:${bridgeMid.id}`,
          startX: p0.x,
          startY: p0.y,
          endX: p1.x,
          endY: p1.y,
          halfWidthPx: Math.max(92, Math.min(125, spanPx * 0.16)),
          peakLiftPx: DEFAULT_BRIDGE_PEAK_LIFT_PX,
        });
      }
    }
  }

  return zones;
}

/**
 * 地面与前景遮挡共用的双态晴雪混合 GLSL 代码段：
 * - 若同时提供 uSnowSceneMap 与 uSnowMaskMap，按 uSnowMaskMap.r 阈值进行软边缘融/积雪混合；
 * - 否则自动启用程序化雪罩回退：结合多频噪声、heightMap 海拔/屋檐坡度及原图明暗层次，
 *   让屋檐/树冠/桥栏先积雪，青石路面中心保留瓦砾纹理与方向阴影，绝不死白一片。
 */
const DUAL_STATE_SNOW_GLSL = /* glsl */ `
uniform sampler2D uSnowSceneMap;
uniform sampler2D uSnowMaskMap;
uniform float uHasSnowTex;
uniform float uHasHeightMap;
uniform float uSnowAmount;
uniform vec3 uAmbientTint;
uniform float uTime;
uniform vec2 uTexelSize;
uniform vec2 uWorldOriginPx;
uniform vec2 uWorldSizePx;

float weatherHash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float weatherValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = weatherHash2(i);
  float b = weatherHash2(i + vec2(1.0, 0.0));
  float c = weatherHash2(i + vec2(0.0, 1.0));
  float d = weatherHash2(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float weatherFbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    v += amp * weatherValueNoise(p);
    p *= 2.07;
    amp *= 0.5;
  }
  return v;
}

vec3 applyDualStateSnow(vec2 uv, vec3 baseColor, sampler2D heightTex) {
  float snowAmt = clamp(uSnowAmount, 0.0, 1.0);
  if (snowAmt <= 0.001) {
    return baseColor * uAmbientTint;
  }

  if (uHasSnowTex > 0.5) {
    vec3 snowSceneColor = texture2D(uSnowSceneMap, uv).rgb;
    float maskVal = texture2D(uSnowMaskMap, uv).r;
    float threshold = 1.0 - snowAmt;
    float snowFactor = smoothstep(threshold - 0.14, threshold + 0.12, maskVal) * smoothstep(0.0, 0.1, snowAmt);
    return mix(baseColor, snowSceneColor, snowFactor) * uAmbientTint;
  }

  // 程序化雪罩回退：多频噪声 + 高度场坡度/屋檐优先积雪 + 青石纹路与阴影保留
  float h = uHasHeightMap > 0.5 ? texture2D(heightTex, uv).r : 0.0;
  float hx = uHasHeightMap > 0.5 ? texture2D(heightTex, clamp(uv + vec2(uTexelSize.x * 2.0, 0.0), 0.0, 1.0)).r : h;
  float hy = uHasHeightMap > 0.5 ? texture2D(heightTex, clamp(uv + vec2(0.0, uTexelSize.y * 2.0), 0.0, 1.0)).r : h;
  float slope = clamp(length(vec2(hx - h, hy - h)) * 22.0, 0.0, 1.0);
  float eaveBias = smoothstep(0.04, 0.36, slope) * (1.0 - smoothstep(0.68, 1.0, slope));

  // 按大世界连续逻辑像素坐标归一化计算噪声，消除相邻 1024×1024 切片（如 x=1024）交界处的 UV 跳变接缝
  vec2 worldNoiseUv = (uWorldOriginPx + vec2(uv.x, 1.0 - uv.y) * uWorldSizePx) / 1024.0;
  float fbm = weatherFbm(worldNoiseUv * 26.0 + vec2(0.17, 0.31));
  float fine = weatherValueNoise(worldNoiseUv * 96.0);
  float luma = dot(baseColor, vec3(0.299, 0.587, 0.114));

  // 低洼暗缝与深水区压低积雪粘附；屋檐、树冠与高石栏提高积雪权重
  float grooveKeep = smoothstep(0.16, 0.62, luma);
  float procMask = clamp(
    0.24 + h * 0.42 + eaveBias * 0.24 + (fbm - 0.5) * 0.44 + (fine - 0.5) * 0.16 - (1.0 - grooveKeep) * 0.24,
    0.0,
    1.0
  );

  float threshold = 1.0 - snowAmt * 1.04;
  float snowCover = smoothstep(threshold - 0.18, threshold + 0.14, procMask) * smoothstep(0.0, 0.1, snowAmt);
  // 路面中心保留石板拼接与方向阴影层次，屋檐与高处积雪更饱满
  float roadCap = mix(0.66, 0.91, clamp(h * 1.45 + eaveBias * 0.5, 0.0, 1.0));
  float shadowCarry = mix(0.56, 1.0, clamp(luma * 1.38, 0.0, 1.0));
  vec3 snowAlbedo = vec3(0.84, 0.89, 0.95) * shadowCarry + vec3(0.03, 0.04, 0.06) * fine;

  vec3 blended = mix(baseColor, snowAlbedo, snowCover * roadCap);
  return blended * uAmbientTint;
}
`;

/**
 * 构建双态晴雪地面材质（支持 offline snowSceneTex + snowMaskTex 与程序化雪罩自动回退）。
 */
export function createDualStateGroundMaterial(opts: DualStateGroundMaterialOptions): THREE.ShaderMaterial {
  const fallback = getFallbackTex();
  const hasHeight = Boolean(opts.heightTex);
  const hasSnowTex = Boolean(opts.snowSceneTex && opts.snowMaskTex);
  const worldOriginPx = opts.worldOriginPx ? opts.worldOriginPx.clone() : new THREE.Vector2(0, 0);
  const worldSizePx = opts.worldSizePx ? opts.worldSizePx.clone() : new THREE.Vector2(1024, 1024);

  return new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: {
      colorMap: { value: opts.sceneTex },
      heightMap: { value: opts.heightTex ?? fallback },
      uSnowSceneMap: { value: opts.snowSceneTex ?? fallback },
      uSnowMaskMap: { value: opts.snowMaskTex ?? fallback },
      uHasHeightMap: { value: hasHeight ? 1.0 : 0.0 },
      uHasSnowTex: { value: hasSnowTex ? 1.0 : 0.0 },
      uSnowAmount: { value: clamp01(opts.initialSnowAmount ?? 0) },
      uAmbientTint: { value: new THREE.Vector3(1, 1, 1) },
      uTime: { value: 0 },
      uTexelSize: {
        value: new THREE.Vector2(1 / Math.max(1, worldSizePx.x), 1 / Math.max(1, worldSizePx.y)),
      },
      uWorldOriginPx: { value: worldOriginPx },
      uWorldSizePx: { value: worldSizePx },
    },
    depthWrite: true,
    vertexShader: `varying vec2 tex;
      void main() {
        tex = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec2 tex;
      uniform sampler2D colorMap;
      uniform sampler2D heightMap;
      ${DUAL_STATE_SNOW_GLSL}
      void main() {
        vec3 base = texture2D(colorMap, tex).rgb;
        vec3 finalRgb = applyDualStateSnow(tex, base, heightMap);
        gl_FragColor = vec4(finalRgb, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * 纯函数：与 createDualStateOcclusionMaterial 片元着色器 1:1 严格同源的前景遮挡判定。
 * 用于离线单测验证建筑屋顶/门楼在角色位于建筑北侧后方时的遮挡与主角半透明透视逻辑：
 * - actorLiftPx 取自角色自身物理海拔抬升（平地为 0，拱桥为桥拱抬升 = mapFoot.y - screenFoot.y），
 *   绝不从 heightMap[mapFoot] 反查（否则角色站在屋后地面时脚点正被屋顶覆盖，会误判 relLift <= 0 导致遮挡失效）。
 */
export function evaluateActorOcclusionAtPixel(params: {
  pixelX: number;
  pixelY: number;
  screenFootX: number;
  screenFootY: number;
  mapFootX?: number;
  mapFootY?: number;
  surfaceLiftPx: number;
  staturePx?: number;
  isHero?: boolean;
}): { occluded: boolean; alpha: number; relLiftPx: number } {
  const stature = params.staturePx ?? 72;
  const deltaX = (params.pixelX - params.screenFootX) / stature;
  const deltaY = (params.pixelY - params.screenFootY) / stature;
  const rx = deltaX / 1.15;
  const ry = (deltaY + 0.42) / 1.32;
  const radius = Math.hypot(rx, ry);
  const mapFootY = params.mapFootY ?? params.screenFootY;
  const actorLift = Math.max(0, mapFootY - params.screenFootY);
  const relLift = params.surfaceLiftPx - actorLift;

  if (radius >= 1.6 || !(relLift > 10.0 && deltaY * stature + relLift > 4.0)) {
    return { occluded: false, alpha: 0, relLiftPx: relLift };
  }

  let fade = 0;
  if (params.isHero) {
    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    };
    fade = (1 - smoothstep(0.45, 1.0, radius)) * smoothstep(0.48, 1.25, relLift / stature);
  }
  return { occluded: true, alpha: 1 - fade * 0.48, relLiftPx: relLift };
}

/**
 * 构建双态晴雪前景遮挡材质：
 * - 前景屋檐/树冠/桥栏与地面共享同一段晴雪混合着色逻辑，避免遮挡半透区积雪穿帮；
 * - 显式分离 screen-space `feet[]`（已叠加 -liftPx，用于计算前景遮挡椭圆包围范围）
 *   与 ground-plan `mapFeet[]`（未叠加抬升），由 `max(0.0, mapFeet[i].y - feet[i].y)` 直接得到角色自身物理抬升，
 *   避免在建筑屋檐后方错误采样 heightMap 屋顶高度导致前景遮挡失效，同时保持过桥桥面不误遮、桥栏正常遮挡。
 */
export function createDualStateOcclusionMaterial(opts: DualStateOcclusionMaterialOptions): THREE.ShaderMaterial {
  const maxActors = Math.max(1, opts.maxActors ?? DEFAULT_MAX_OCCLUSION_ACTORS);
  const fallback = getFallbackTex();
  const hasHeight = Boolean(opts.heightTex);
  const hasSnowTex = Boolean(opts.snowSceneTex && opts.snowMaskTex);

  const feetArray: THREE.Vector2[] = Array.from({ length: maxActors }, (_, i) =>
    opts.feet[i] ? opts.feet[i] : new THREE.Vector2(-9999, -9999)
  );
  const sourceMapFeet = opts.mapFeet ?? opts.feet;
  const mapFeetArray: THREE.Vector2[] = Array.from({ length: maxActors }, (_, i) =>
    sourceMapFeet[i] ? sourceMapFeet[i] : new THREE.Vector2(-9999, -9999)
  );

  const worldOriginPx = opts.worldOriginPx ? opts.worldOriginPx.clone() : new THREE.Vector2(0, 0);
  const worldSizePx = opts.worldSizePx ? opts.worldSizePx.clone() : opts.sizePx.clone();

  return new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: {
      colorMap: { value: opts.sceneTex },
      heightMap: { value: opts.heightTex ?? fallback },
      uSnowSceneMap: { value: opts.snowSceneTex ?? fallback },
      uSnowMaskMap: { value: opts.snowMaskTex ?? fallback },
      uHasHeightMap: { value: hasHeight ? 1.0 : 0.0 },
      uHasSnowTex: { value: hasSnowTex ? 1.0 : 0.0 },
      uSnowAmount: { value: clamp01(opts.initialSnowAmount ?? 0) },
      uAmbientTint: { value: new THREE.Vector3(1, 1, 1) },
      uTime: { value: 0 },
      uTexelSize: {
        value: new THREE.Vector2(1 / Math.max(1, opts.sizePx.x), 1 / Math.max(1, opts.sizePx.y)),
      },
      uWorldOriginPx: { value: worldOriginPx },
      uWorldSizePx: { value: worldSizePx },
      size: { value: opts.sizePx.clone() },
      feet: { value: feetArray },
      mapFeet: { value: mapFeetArray },
      footCount: { value: 0 },
      heroIndex: { value: 0 },
      rise: { value: opts.risePx },
      stature: { value: opts.staturePx ?? 72 },
    },
    transparent: true,
    depthWrite: false,
    defines: {
      MAX_ACTORS: maxActors,
    },
    vertexShader: `varying vec2 tex;
      void main() {
        tex = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec2 tex;
      uniform sampler2D colorMap;
      uniform sampler2D heightMap;
      uniform vec2 size;
      uniform vec2 feet[MAX_ACTORS];
      uniform vec2 mapFeet[MAX_ACTORS];
      uniform int footCount;
      uniform int heroIndex;
      uniform float rise;
      uniform float stature;
      ${DUAL_STATE_SNOW_GLSL}
      void main() {
        if (footCount == 0) discard;
        vec2 pixelPos = vec2(tex.x, 1.0 - tex.y) * size;
        float fade = 0.0;
        bool occluded = false;
        float lift = -1.0;
        for (int i = 0; i < MAX_ACTORS; i++) {
          if (i >= footCount) break;
          // 屏幕视觉脚点决定遮挡椭圆包围盒
          vec2 delta = (pixelPos - feet[i]) / stature;
          float radius = length((delta + vec2(0.0, 0.42)) / vec2(1.15, 1.32));
          if (radius < 1.6) {
            if (lift < 0.0) {
              lift = uHasHeightMap > 0.5 ? texture2D(heightMap, tex).r * rise : 0.0;
            }
            // 角色自身物理海拔抬升由地面脚点与屏幕视觉脚点之差精确给出（平地为 0，过桥为桥拱抬升），
            // 严禁采样 heightMap(mapFeet)：角色走到建筑北侧屋檐后方时该像素已被屋顶覆盖，反查 heightMap 会得到屋顶高度导致遮挡失效。
            float actorLift = max(0.0, mapFeet[i].y - feet[i].y);
            float relLift = lift - actorLift;
            if (relLift > 10.0 && delta.y * stature + relLift > 4.0) {
              occluded = true;
              // 仅对主角（i == heroIndex）启用屋顶/门楼半透明透视以便辨识自身位置；市井 NPC 与怪物由建筑实遮挡，避免屋顶“透影穿帮”
              if (i == heroIndex) {
                float actorFade = (1.0 - smoothstep(0.45, 1.0, radius)) * smoothstep(0.48, 1.25, relLift / stature);
                fade = max(fade, actorFade);
              }
            }
          }
        }
        if (!occluded) discard;
        vec3 base = texture2D(colorMap, tex).rgb;
        vec3 snowed = applyDualStateSnow(tex, base, heightMap);
        gl_FragColor = vec4(snowed, 1.0 - fade * 0.48);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * 统一刷新双态晴雪材质的积雪覆盖度、环境色调与时间参数。
 */
export function updateDualStateSnowUniforms(
  mat: THREE.ShaderMaterial,
  params: { snowAmount: number; ambientTint: [number, number, number]; timeSec: number }
): void {
  const uniforms = mat.uniforms;
  if (!uniforms) return;
  if (uniforms.uSnowAmount) {
    uniforms.uSnowAmount.value = clamp01(params.snowAmount);
  }
  if (uniforms.uAmbientTint?.value instanceof THREE.Vector3) {
    uniforms.uAmbientTint.value.set(params.ambientTint[0], params.ambientTint[1], params.ambientTint[2]);
  }
  if (uniforms.uTime) {
    uniforms.uTime.value = Number.isFinite(params.timeSec) ? params.timeSec : 0;
  }
}
