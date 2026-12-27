import * as THREE from 'three';
import {
  DEFAULT_WIND_CONFIG,
  sampleWindField,
  type LocalWindZone,
  type WindFieldConfig,
} from './windField';

export type WorldTimeOfDay = 'day' | 'dusk' | 'night';

export const TIME_OF_DAY_TARGETS: Record<WorldTimeOfDay, number> = {
  day: 0,
  dusk: 1,
  night: 2,
};

export interface TimeOfDayLighting {
  sunColor: [number, number, number];
  sunIntensity: number;
  skyIntensity: number;
  ambientTint: [number, number, number];
  lanternFactor: number;
  waterTint: [number, number, number];
}

export interface WorldLanternSource {
  id: string;
  /** 地面落光中心（大世界逻辑像素）。 */
  x: number;
  y: number;
  /** 灯体本身发亮位置（大世界逻辑像素，缺省时与地面落点同 x、向上抬升模拟悬灯）。 */
  lampX?: number;
  lampY?: number;
  radiusPx: number;
  intensity: number;
}

export interface WorldWaterZone {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * 纯函数：按连续时辰相位（0 = 白昼, 1 = 暮色, 2 = 夜间）平滑插值光照与灯笼发光系数。
 */
export function computeTimeOfDayLighting(phase: number): TimeOfDayLighting {
  const p = THREE.MathUtils.clamp(phase, 0, 2);
  if (p <= 1) {
    const t = p;
    return {
      sunColor: [
        THREE.MathUtils.lerp(1.0, 1.0, t),
        THREE.MathUtils.lerp(0.95, 0.72, t),
        THREE.MathUtils.lerp(0.86, 0.48, t),
      ],
      sunIntensity: THREE.MathUtils.lerp(1.65, 1.08, t),
      skyIntensity: THREE.MathUtils.lerp(1.38, 0.88, t),
      ambientTint: [
        THREE.MathUtils.lerp(1.0, 0.96, t),
        THREE.MathUtils.lerp(1.0, 0.84, t),
        THREE.MathUtils.lerp(1.0, 0.72, t),
      ],
      lanternFactor: THREE.MathUtils.lerp(0.0, 0.68, t),
      waterTint: [
        THREE.MathUtils.lerp(0.14, 0.24, t),
        THREE.MathUtils.lerp(0.36, 0.28, t),
        THREE.MathUtils.lerp(0.41, 0.30, t),
      ],
    };
  }
  const t = p - 1;
  return {
    sunColor: [
      THREE.MathUtils.lerp(1.0, 0.56, t),
      THREE.MathUtils.lerp(0.72, 0.68, t),
      THREE.MathUtils.lerp(0.48, 0.96, t),
    ],
    sunIntensity: THREE.MathUtils.lerp(1.08, 0.52, t),
    skyIntensity: THREE.MathUtils.lerp(0.88, 0.46, t),
    ambientTint: [
      THREE.MathUtils.lerp(0.96, 0.54, t),
      THREE.MathUtils.lerp(0.84, 0.62, t),
      THREE.MathUtils.lerp(0.72, 0.82, t),
    ],
    lanternFactor: THREE.MathUtils.lerp(0.68, 1.0, t),
    waterTint: [
      THREE.MathUtils.lerp(0.24, 0.08, t),
      THREE.MathUtils.lerp(0.28, 0.16, t),
      THREE.MathUtils.lerp(0.30, 0.26, t),
    ],
  };
}

/**
 * 纯函数：在连续时辰光照基础上叠加晴雪天气氛围（保持白昼清冷雪色、寒水冷调与夜间灯笼暖对比）。
 * @param phase 连续时辰相位（0 = 白昼, 1 = 暮色, 2 = 夜间）
 * @param snowAmount 积雪覆盖度（0 ~ 1）
 */
export function computeSnowyAtmosphereLighting(phase: number, snowAmount: number): TimeOfDayLighting {
  const base = computeTimeOfDayLighting(phase);
  const snow = THREE.MathUtils.clamp(snowAmount, 0, 1);
  if (snow <= 0.0001) return base;

  const p = THREE.MathUtils.clamp(phase, 0, 2);
  // 夜间权重：用于保持夜间灯笼暖光与冷雪天光的戏剧对比，避免夜间被雪面漫反射冲淡灯火
  const nightWeight = THREE.MathUtils.clamp((p - 0.6) / 1.4, 0, 1);
  const dayWeight = 1 - nightWeight;

  const sunColor: [number, number, number] = [
    THREE.MathUtils.lerp(base.sunColor[0], 0.82 - nightWeight * 0.24, snow * 0.65),
    THREE.MathUtils.lerp(base.sunColor[1], 0.89 - nightWeight * 0.18, snow * 0.55),
    THREE.MathUtils.lerp(base.sunColor[2], 0.99, snow * 0.7),
  ];

  // 雪天漫反射补亮天光，同时保留暮/夜的主光层次
  const sunIntensity = base.sunIntensity * THREE.MathUtils.lerp(1, 0.88 + dayWeight * 0.04, snow);
  const skyIntensity = base.skyIntensity * THREE.MathUtils.lerp(1, 1.12 - nightWeight * 0.08, snow);

  // 环境光向清冷蓝灰雪天微调，夜间压低暖偏以凸显灯笼暖光对比
  const targetAmbient: [number, number, number] = [
    THREE.MathUtils.lerp(0.92, 0.50, nightWeight),
    THREE.MathUtils.lerp(0.95, 0.61, nightWeight),
    THREE.MathUtils.lerp(1.02, 0.88, nightWeight),
  ];
  const ambientTint: [number, number, number] = [
    THREE.MathUtils.lerp(base.ambientTint[0], targetAmbient[0], snow * 0.72),
    THREE.MathUtils.lerp(base.ambientTint[1], targetAmbient[1], snow * 0.72),
    THREE.MathUtils.lerp(base.ambientTint[2], targetAmbient[2], snow * 0.72),
  ];

  // 寒水冷色：白昼偏清冽冰青，暮夜偏深邃寒碧
  const coldWater: [number, number, number] = [
    THREE.MathUtils.lerp(0.18, 0.09, nightWeight),
    THREE.MathUtils.lerp(0.42, 0.21, nightWeight),
    THREE.MathUtils.lerp(0.52, 0.34, nightWeight),
  ];
  const waterTint: [number, number, number] = [
    THREE.MathUtils.lerp(base.waterTint[0], coldWater[0], snow * 0.82),
    THREE.MathUtils.lerp(base.waterTint[1], coldWater[1], snow * 0.82),
    THREE.MathUtils.lerp(base.waterTint[2], coldWater[2], snow * 0.82),
  ];

  // 暮色雪天略早亮灯，夜间稳稳保留满额灯笼暖光对比
  const lanternFactor = THREE.MathUtils.clamp(
    base.lanternFactor + snow * (p > 0.35 && p < 1.85 ? 0.08 : 0),
    0,
    1
  );

  return {
    sunColor,
    sunIntensity,
    skyIntensity,
    ambientTint,
    lanternFactor,
    waterTint,
  };
}

/**
 * 纯函数：计算角色在某大世界脚点处获得的夜间灯笼暖光补光量（0 ~ 0.45）。
 * 支持传入隔墙可见性检测回调 `isLineClear`，确保隔墙绝不串光。
 */
export function sampleLanternWarmth(
  wx: number,
  wy: number,
  lanterns: ReadonlyArray<WorldLanternSource>,
  lanternFactor: number,
  isLineClear?: (ax: number, ay: number, bx: number, by: number) => boolean
): number {
  if (lanternFactor <= 0.01 || lanterns.length === 0) return 0;
  let boost = 0;
  for (const l of lanterns) {
    const dist = Math.hypot(wx - l.x, wy - l.y);
    if (dist < l.radiusPx) {
      if (isLineClear && !isLineClear(wx, wy, l.x, l.y)) continue;
      const falloff = 1 - dist / l.radiusPx;
      boost += falloff * falloff * l.intensity * lanternFactor * 0.42;
    }
  }
  return Math.min(0.45, boost);
}

/** 生成灯笼纸核心高光贴图（小范围、高集中度，用于精确点亮灯体本身）。 */
function createLampCoreTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 238, 178, 0.98)');
  grad.addColorStop(0.45, 'rgba(255, 168, 68, 0.72)');
  grad.addColorStop(0.8, 'rgba(220, 92, 24, 0.18)');
  grad.addColorStop(1, 'rgba(220, 92, 24, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 生成地面柔和落光贴图（低饱和克制边缘，避免地面出现突兀硬亮圆斑）。 */
function createLanternGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 198, 118, 0.48)');
  grad.addColorStop(0.4, 'rgba(242, 152, 68, 0.24)');
  grad.addColorStop(0.75, 'rgba(210, 108, 38, 0.06)');
  grad.addColorStop(1, 'rgba(210, 108, 38, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 程序化生成古风酒旗织布纹理（绛红麻布底纹 + 暗金边 + 书法「酒」字）。 */
function createBannerClothTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8b2b20';
  ctx.fillRect(0, 0, w, h);

  // 细密织布经纬线
  ctx.strokeStyle = 'rgba(42, 14, 10, 0.22)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let x = 0; x < w; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // 暗金镶边与燕尾纹
  ctx.strokeStyle = '#d4a962';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 10, w - 16, h - 24);

  // 书法「酒」字
  ctx.fillStyle = '#f2dec0';
  ctx.font = 'bold 68px "STKaiti", "KaiTi", "SimSun", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('酒', w / 2, h * 0.48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface WorldAtmosphereController {
  group: THREE.Group;
  /** 点击地面或小地图寻路时在目标落脚点触发古风涟漪反馈（对应 Alderford 00:47）。 */
  triggerMoveMarker(wx: number, wy: number): void;
  /** 角色行走或疾跑时按步频在脚底释放轻量步尘。 */
  emitFootstepDust(wx: number, wy: number, running: boolean): void;
  update(
    elapsedSec: number,
    windTimeSec: number,
    lighting: TimeOfDayLighting,
    flags: { water: boolean; lantern: boolean; windConfig: WindFieldConfig }
  ): void;
  dispose(): void;
}

/**
 * 构建古风城郊大世界动态氛围层：
 * 1. B01 竹溪流动水波 Shader（严格拆分为东西两段水域，绝不覆盖/扰动青石桥体 x ∈ [1410, 1660]）；
 * 2. A01 固定根部酒旗（旗杆固定、旗面分段按行波相位差飘动）与 B01 竹木/芦苇叶簇分组行波风动；
 * 3. A01 古城门与 B01 桥头夜间灯笼暖光发光晕（随暮色/夜间平滑亮起并轻柔闪烁）。
 */
export function createWorldAtmosphereLayer(
  lanterns: ReadonlyArray<WorldLanternSource>,
  windZones: ReadonlyArray<LocalWindZone> = [],
  waterZones: ReadonlyArray<WorldWaterZone> = [],
  options: { hideB01Placeholder?: boolean } = {}
): WorldAtmosphereController {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  // 1. 溪流与编辑器水域动态水波 Shader（完全由 manifest.waterZones 驱动，排除桥面）
  const waterGroup = new THREE.Group();
  const waterUniforms = {
    uTime: { value: 0 },
    uBaseColor: { value: new THREE.Color(0.14, 0.36, 0.41) },
    uHighlightColor: { value: new THREE.Color(0.72, 0.88, 0.92) },
  };
  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform vec3 uHighlightColor;
      void main() {
        float edgeFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float w1 = sin(vUv.x * 26.0 - uTime * 2.4 + vUv.y * 5.0);
        float w2 = sin(vUv.x * 48.0 - uTime * 3.6 - vUv.y * 9.0);
        float ripple = (w1 * 0.55 + w2 * 0.45) * 0.5 + 0.5;
        float crest = smoothstep(0.72, 0.96, ripple);
        vec3 col = mix(uBaseColor, uHighlightColor, crest * 0.38);
        float alpha = (0.48 + crest * 0.24) * edgeFade;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`,
  });
  disposables.push(waterMat);

  for (const seg of waterZones) {
    const w = Math.max(16, seg.maxX - seg.minX);
    const h = Math.max(16, seg.maxY - seg.minY);
    const geo = new THREE.PlaneGeometry(w, h);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.set(seg.minX + w / 2, -(seg.minY + h / 2), -160);
    waterGroup.add(mesh);
  }
  group.add(waterGroup);

  // 1B. B01 青石桥栏杆局部前景遮挡层（半高石栏，走过桥面时仅遮下身，不遮头肩，不泛水）
  const bridgeRailMat = new THREE.MeshBasicMaterial({ color: 0x6f695f });
  const railPostGeo = new THREE.BoxGeometry(14, 24, 14);
  const railBeamGeo = new THREE.BoxGeometry(250, 12, 10);
  disposables.push(bridgeRailMat, railPostGeo, railBeamGeo);
  const bridgeRailGroup = new THREE.Group();
  // 南侧桥栏位于 y = 1710（人物经过 y ∈ [1540, 1690] 时，renderOrder 较高仅遮腿腰下身）
  const southRailBeam = new THREE.Mesh(railBeamGeo, bridgeRailMat);
  southRailBeam.position.set(1535, -1712, 320);
  southRailBeam.renderOrder = 860;
  bridgeRailGroup.add(southRailBeam);
  for (let rx = 1425; rx <= 1645; rx += 55) {
    const post = new THREE.Mesh(railPostGeo, bridgeRailMat);
    post.position.set(rx, -1712, 322);
    post.renderOrder = 862;
    bridgeRailGroup.add(post);
  }
  if (!options.hideB01Placeholder) {
    group.add(bridgeRailGroup);
  }

  // 2A. A01 古城门院门酒旗（固定旗杆根部与挂点，旗面按列权重与行波相位差波浪飘动）
  const windGroup = new THREE.Group();
  const poleMat = new THREE.MeshBasicMaterial({ color: 0x3b2a1e });
  const poleGeo = new THREE.BoxGeometry(5, 86, 5);
  const armGeo = new THREE.BoxGeometry(34, 4, 4);
  const bannerGeo = new THREE.PlaneGeometry(30, 56, 4, 4);
  const bannerRestPos = new Float32Array((bannerGeo.getAttribute('position') as THREE.BufferAttribute).array);
  const bannerTex = createBannerClothTexture();
  const bannerMat = new THREE.MeshBasicMaterial({
    map: bannerTex,
    side: THREE.DoubleSide,
  });
  disposables.push(poleMat, poleGeo, armGeo, bannerGeo, bannerTex, bannerMat);

  const bannerRoot = new THREE.Group();
  const bannerWorldX = 635;
  const bannerWorldY = 395;
  bannerRoot.position.set(bannerWorldX, -bannerWorldY, 140);
  const poleMesh = new THREE.Mesh(poleGeo, poleMat);
  poleMesh.position.set(0, 43, 0);
  const armMesh = new THREE.Mesh(armGeo, poleMat);
  armMesh.position.set(17, 82, 0);
  const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
  bannerMesh.position.set(17, 52, 2);
  bannerRoot.add(poleMesh, armMesh, bannerMesh);
  windGroup.add(bannerRoot);

  // 2B. B01 竹木与溪边芦苇叶簇分组（根部锚定地面不漂移，组内不同叶簇带相位差与权重）
  const bambooMat = new THREE.MeshBasicMaterial({ color: 0x2f4d3b, transparent: true, opacity: 0.82, depthWrite: false });
  const reedMat = new THREE.MeshBasicMaterial({ color: 0x6c6e46, transparent: true, opacity: 0.78, depthWrite: false });
  const leafGeo = new THREE.ConeGeometry(14, 66, 4);
  leafGeo.translate(0, 33, 0);
  const reedGeo = new THREE.ConeGeometry(7, 44, 3);
  reedGeo.translate(0, 22, 0);
  disposables.push(bambooMat, reedMat, leafGeo, reedGeo);

  interface WindFoliageLeaf {
    mesh: THREE.Mesh;
    wx: number;
    wy: number;
    groupIndex: number;
    baseRotZ: number;
    phaseOffset: number;
    swayWeight: number;
    maxAngle: number;
  }
  const foliageLeaves: WindFoliageLeaf[] = [];
  const clusterCoords: Array<[number, number, 'bamboo' | 'reed']> = [
    [1140, 1420, 'bamboo'],
    [1260, 1455, 'reed'],
    [1355, 1745, 'reed'],
    [1740, 1410, 'bamboo'],
    [1880, 1715, 'reed'],
    [2240, 1395, 'bamboo'],
    [2560, 1735, 'bamboo'],
    [2820, 1405, 'reed'],
    [2380, 2060, 'bamboo'],
    [3320, 2460, 'bamboo'],
  ];
  for (const [bx, by, kind] of clusterCoords) {
    // 当 B01 已挂载真实三层写实底图时，跳过 B01 区域内的占位圆锥假竹叶，保留远郊寒林竹木
    if (options.hideB01Placeholder && bx >= 1024 && bx <= 3072 && by >= 1024 && by <= 2048) {
      continue;
    }
    const root = new THREE.Group();
    root.position.set(bx, -by, 60);
    for (let g = 0; g < 3; g++) {
      const offsetX = (g - 1) * (kind === 'bamboo' ? 18 : 11);
      const mesh = new THREE.Mesh(kind === 'bamboo' ? leafGeo : reedGeo, kind === 'bamboo' ? bambooMat : reedMat);
      mesh.position.set(offsetX, 0, 0);
      mesh.scale.setScalar(0.84 + g * 0.13);
      const baseRotZ = (g - 1) * 0.12;
      mesh.rotation.z = baseRotZ;
      root.add(mesh);
      foliageLeaves.push({
        mesh,
        wx: bx + offsetX,
        wy: by,
        groupIndex: g,
        baseRotZ,
        phaseOffset: g * 1.35 + (bx % 7) * 0.25,
        swayWeight: 0.72 + g * 0.18,
        maxAngle: kind === 'reed' ? 0.24 : 0.14,
      });
    }
    windGroup.add(root);
  }
  group.add(windGroup);

  // 3. 夜间灯笼分层发光：区分「灯体自发光」与「地面柔和落光」（避免地面凭空冒出硬亮圆斑）
  const lanternGroup = new THREE.Group();
  const lanternTex = createLanternGlowTexture();
  const lampCoreTex = createLampCoreTexture();
  const lanternGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(lanternTex, lampCoreTex, lanternGeo);

  const lanternSprites: Array<{
    groundMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    lampMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    baseIntensity: number;
    phase: number;
  }> = [];

  lanterns.forEach((l, idx) => {
    const groundMat = new THREE.MeshBasicMaterial({
      map: lanternTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lampMat = new THREE.MeshBasicMaterial({
      map: lampCoreTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(groundMat, lampMat);

    // 地面落光椭圆（贴合 45° 正交透视，压扁纵轴，位于角色脚下层）
    const groundMesh = new THREE.Mesh(lanternGeo, groundMat);
    groundMesh.scale.set(l.radiusPx * 1.45, l.radiusPx * 0.92, 1);
    groundMesh.position.set(l.x, -l.y, -120);
    groundMesh.renderOrder = 2;

    // 灯体自发光核（精确锚定灯笼纸本身位置，位于前景可见层）
    const lampMesh = new THREE.Mesh(lanternGeo, lampMat);
    lampMesh.scale.set(42, 46, 1);
    lampMesh.position.set(l.lampX ?? l.x, -(l.lampY ?? l.y - 68), 640);
    lampMesh.renderOrder = 1060;

    lanternGroup.add(groundMesh, lampMesh);
    lanternSprites.push({ groundMesh, lampMesh, baseIntensity: l.intensity, phase: idx * 1.7 });
  });

  // 3B. A01 院门夜间窗纸/门缝微光（对应 Night Service 店铺/窗纸克制照明，仅暮色与夜灯亮起）
  const windowGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffc978,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const windowGlowGeo = new THREE.PlaneGeometry(34, 18);
  disposables.push(windowGlowMat, windowGlowGeo);
  const windowSpots: Array<[number, number, number]> = [
    [432, 345, -0.58], // 西院门左侧窗棂
    [545, 258, -0.58], // 西院门右侧门缝窗纸
  ];
  for (const [wx, wy, rot] of windowSpots) {
    const wMesh = new THREE.Mesh(windowGlowGeo, windowGlowMat);
    wMesh.position.set(wx, -wy, 620);
    wMesh.rotation.z = rot;
    wMesh.renderOrder = 1045;
    lanternGroup.add(wMesh);
  }
  group.add(lanternGroup);

  // 4. 地面点击目标涟漪（双环古风淡金波纹，到达目标或超时平滑消散）
  const ringOuterGeo = new THREE.RingGeometry(12, 16, 28);
  const ringInnerGeo = new THREE.RingGeometry(4, 7, 24);
  const ringOuterMat = new THREE.MeshBasicMaterial({
    color: 0xf4d284,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const ringInnerMat = new THREE.MeshBasicMaterial({
    color: 0xfff0c2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  disposables.push(ringOuterGeo, ringInnerGeo, ringOuterMat, ringInnerMat);
  const markerGroup = new THREE.Group();
  const ringOuter = new THREE.Mesh(ringOuterGeo, ringOuterMat);
  const ringInner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
  markerGroup.add(ringOuter, ringInner);
  markerGroup.visible = false;
  markerGroup.renderOrder = 8;
  group.add(markerGroup);
  let markerAge = 99;

  // 5. 角色踩地步尘轻量粒子池（16 枚复用网格，零 GC 分配）
  const dustGeo = new THREE.CircleGeometry(7, 8);
  const dustPool: Array<{
    mesh: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
    vx: number;
    vy: number;
    age: number;
    life: number;
  }> = [];
  disposables.push(dustGeo);
  const dustGroup = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xcfc2a8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    disposables.push(mat);
    const mesh = new THREE.Mesh(dustGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 6;
    dustGroup.add(mesh);
    dustPool.push({ mesh, vx: 0, vy: 0, age: 99, life: 0.45 });
  }
  group.add(dustGroup);
  let dustCursor = 0;
  let lastUpdateTime = 0;

  return {
    group,
    triggerMoveMarker(wx, wy) {
      markerGroup.position.set(wx, -wy, -110);
      markerGroup.scale.set(1, 0.58, 1);
      markerGroup.visible = true;
      markerAge = 0;
    },
    emitFootstepDust(wx, wy, running) {
      const slot = dustPool[dustCursor];
      dustCursor = (dustCursor + 1) % dustPool.length;
      slot.age = 0;
      slot.life = running ? 0.46 : 0.34;
      slot.vx = (Math.random() - 0.5) * (running ? 36 : 18);
      slot.vy = -(running ? 16 : 9) - Math.random() * 10;
      slot.mesh.position.set(wx + (Math.random() - 0.5) * 10, -wy + 4, -108);
      slot.mesh.scale.setScalar(running ? 0.95 : 0.68);
      slot.mesh.visible = true;
    },
    update(elapsedSec, windTimeSec, lighting, flags) {
      const dt = Math.min(0.05, Math.max(0, elapsedSec - lastUpdateTime));
      lastUpdateTime = elapsedSec;
      waterGroup.visible = flags.water;
      if (flags.water) {
        waterUniforms.uTime.value = elapsedSec;
        waterUniforms.uBaseColor.value.setRGB(
          lighting.waterTint[0],
          lighting.waterTint[1],
          lighting.waterTint[2]
        );
      }

      const windCfg = flags.windConfig ?? DEFAULT_WIND_CONFIG;
      // 更新 A01 酒旗：旗杆根部与顶端挂点固定，旗面按底部/边缘权重沿行波摆动
      const posAttr = bannerGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const restX = bannerRestPos[i * 3];
        const restY = bannerRestPos[i * 3 + 1];
        const restZ = bannerRestPos[i * 3 + 2];
        // 顶部靠近横杆 y=+28 权重 0（固定不漂），旗底 y=-28 权重 1
        const hangWeight = THREE.MathUtils.clamp((28 - restY) / 56, 0, 1);
        const edgeWeight = THREE.MathUtils.clamp((restX + 15) / 30, 0, 1);
        const weight = hangWeight * (0.45 + 0.55 * edgeWeight);
        const sample = sampleWindField(
          bannerWorldX + restX,
          bannerWorldY - restY,
          windTimeSec,
          windCfg,
          windZones,
          hangWeight * 2.4,
          weight
        );
        posAttr.setXYZ(i, restX + sample.fx * 11, restY + sample.fy * 3, restZ + sample.sway * 6);
      }
      posAttr.needsUpdate = true;

      // 更新 B01 竹木与芦苇叶簇分组（reduced 降档隐藏次级叶簇，off 时精确回正静止）
      const reduced = windCfg.quality === 'reduced';
      for (const leaf of foliageLeaves) {
        leaf.mesh.visible = !reduced || leaf.groupIndex === 1;
        if (!leaf.mesh.visible) continue;
        const sample = sampleWindField(
          leaf.wx,
          leaf.wy,
          windTimeSec,
          windCfg,
          windZones,
          leaf.phaseOffset,
          leaf.swayWeight
        );
        leaf.mesh.rotation.z = leaf.baseRotZ - sample.sway * leaf.maxAngle;
      }

      bannerMat.color.setRGB(lighting.ambientTint[0], lighting.ambientTint[1], lighting.ambientTint[2]);
      bridgeRailMat.color.setRGB(
        0.44 * lighting.ambientTint[0],
        0.41 * lighting.ambientTint[1],
        0.37 * lighting.ambientTint[2]
      );

      lanternGroup.visible = flags.lantern && lighting.lanternFactor > 0.01;
      if (lanternGroup.visible) {
        for (const item of lanternSprites) {
          const flicker = 0.93 + Math.sin(elapsedSec * 4.2 + item.phase) * 0.07;
          item.groundMesh.material.opacity = Math.min(0.68, lighting.lanternFactor * item.baseIntensity * flicker * 0.65);
          item.lampMesh.material.opacity = Math.min(0.96, lighting.lanternFactor * item.baseIntensity * flicker);
        }
        windowGlowMat.opacity = Math.min(0.42, lighting.lanternFactor * 0.38);
      }

      // 更新地面点击目标涟漪
      if (markerGroup.visible) {
        markerAge += dt;
        const p = markerAge / 0.72;
        if (p >= 1) {
          markerGroup.visible = false;
        } else {
          const s = 0.65 + p * 1.35;
          ringOuter.scale.setScalar(s);
          ringInner.scale.setScalar(0.5 + p * 0.9);
          ringOuterMat.opacity = (1 - p) * 0.85;
          ringInnerMat.opacity = (1 - p) * 0.65;
        }
      }

      // 更新脚底步尘粒子
      for (const slot of dustPool) {
        if (!slot.mesh.visible) continue;
        slot.age += dt;
        const p = slot.age / slot.life;
        if (p >= 1) {
          slot.mesh.visible = false;
        } else {
          slot.mesh.position.x += slot.vx * dt;
          slot.mesh.position.y -= slot.vy * dt;
          slot.mesh.scale.setScalar(0.7 + p * 0.9);
          slot.mesh.material.opacity = (1 - p) * 0.36;
        }
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
