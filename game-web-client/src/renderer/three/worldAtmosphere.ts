import * as THREE from 'three';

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
  x: number;
  y: number;
  radiusPx: number;
  intensity: number;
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
 * 纯函数：计算角色在某大世界脚点处获得的夜间灯笼暖光补光量（0 ~ 0.45）。
 */
export function sampleLanternWarmth(
  wx: number,
  wy: number,
  lanterns: ReadonlyArray<WorldLanternSource>,
  lanternFactor: number
): number {
  if (lanternFactor <= 0.01 || lanterns.length === 0) return 0;
  let boost = 0;
  for (const l of lanterns) {
    const dist = Math.hypot(wx - l.x, wy - l.y);
    if (dist < l.radiusPx) {
      const falloff = 1 - dist / l.radiusPx;
      boost += falloff * falloff * l.intensity * lanternFactor * 0.42;
    }
  }
  return Math.min(0.45, boost);
}

function createLanternGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 224, 150, 0.92)');
  grad.addColorStop(0.32, 'rgba(255, 166, 76, 0.46)');
  grad.addColorStop(0.7, 'rgba(230, 108, 36, 0.12)');
  grad.addColorStop(1, 'rgba(230, 108, 36, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface WorldAtmosphereController {
  group: THREE.Group;
  update(elapsedSec: number, lighting: TimeOfDayLighting, flags: { water: boolean; wind: boolean; lantern: boolean }): void;
  dispose(): void;
}

/**
 * 构建古风城郊大世界动态氛围层：
 * 1. B01 竹溪流动水波 Shader（严格拆分为东西两段水域，绝不覆盖/扰动青石桥体 x ∈ [1410, 1660]）；
 * 2. B01 竹溪两岸与寒林微风摇曳竹丛剪影；
 * 3. A01 古城门与 B01 桥头夜间灯笼暖光发光晕（随暮色/夜间平滑亮起并轻柔闪烁）。
 */
export function createWorldAtmosphereLayer(lanterns: ReadonlyArray<WorldLanternSource>): WorldAtmosphereController {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  // 1. 竹溪流动水波 Shader（东西两段，严格避开桥面 x ∈ [1410, 1660]）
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

  const waterSegments = [
    { minX: 1024, maxX: 1410, minY: 1480, maxY: 1715 }, // 竹溪西段
    { minX: 1660, maxX: 2980, minY: 1455, maxY: 1690 }, // 竹溪东段
  ];
  for (const seg of waterSegments) {
    const w = seg.maxX - seg.minX;
    const h = seg.maxY - seg.minY;
    const geo = new THREE.PlaneGeometry(w, h);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.set(seg.minX + w / 2, -(seg.minY + h / 2), -160);
    waterGroup.add(mesh);
  }
  group.add(waterGroup);

  // 2. 竹溪两岸与寒林微风摇曳竹叶剪影
  const windGroup = new THREE.Group();
  const bambooMat = new THREE.MeshBasicMaterial({ color: 0x2f4d3b, transparent: true, opacity: 0.78, depthWrite: false });
  const leafGeo = new THREE.ConeGeometry(16, 68, 4);
  leafGeo.translate(0, 34, 0);
  disposables.push(bambooMat, leafGeo);

  const bambooClusters: Array<{ pivot: THREE.Group; phase: number; amp: number }> = [];
  const clusterCoords: Array<[number, number, number]> = [
    [1140, 1420, 0.1],
    [1280, 1430, 0.8],
    [1365, 1760, 1.5],
    [1740, 1410, 2.2],
    [1920, 1730, 2.9],
    [2240, 1395, 3.6],
    [2560, 1735, 4.3],
    [2820, 1405, 5.0],
    [2380, 2060, 1.1],
    [3320, 2460, 2.5],
  ];
  for (const [bx, by, phase] of clusterCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(bx, -by, 60);
    for (let j = -1; j <= 1; j++) {
      const stalk = new THREE.Mesh(leafGeo, bambooMat);
      stalk.position.set(j * 18, 0, 0);
      stalk.rotation.z = j * 0.14;
      stalk.scale.setScalar(0.85 + (j + 1) * 0.12);
      pivot.add(stalk);
    }
    windGroup.add(pivot);
    bambooClusters.push({ pivot, phase, amp: 0.08 + (phase % 0.04) });
  }
  group.add(windGroup);

  // 3. 夜间灯笼暖光晕层（暮色与夜间自动亮起）
  const lanternGroup = new THREE.Group();
  const lanternTex = createLanternGlowTexture();
  const lanternGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(lanternTex, lanternGeo);

  const lanternSprites: Array<{
    mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    baseIntensity: number;
    phase: number;
  }> = [];

  lanterns.forEach((l, idx) => {
    const mat = new THREE.MeshBasicMaterial({
      map: lanternTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(mat);
    const mesh = new THREE.Mesh(lanternGeo, mat);
    mesh.scale.set(l.radiusPx * 2, l.radiusPx * 2, 1);
    mesh.position.set(l.x, -l.y, 480);
    mesh.renderOrder = 1050;
    lanternGroup.add(mesh);
    lanternSprites.push({ mesh, baseIntensity: l.intensity, phase: idx * 1.7 });
  });
  group.add(lanternGroup);

  return {
    group,
    update(elapsedSec, lighting, flags) {
      waterGroup.visible = flags.water;
      if (flags.water) {
        waterUniforms.uTime.value = elapsedSec;
        waterUniforms.uBaseColor.value.setRGB(
          lighting.waterTint[0],
          lighting.waterTint[1],
          lighting.waterTint[2]
        );
      }

      windGroup.visible = flags.wind;
      if (flags.wind) {
        for (const item of bambooClusters) {
          item.pivot.rotation.z = Math.sin(elapsedSec * 1.85 + item.phase) * item.amp;
        }
      }

      lanternGroup.visible = flags.lantern && lighting.lanternFactor > 0.01;
      if (lanternGroup.visible) {
        for (const item of lanternSprites) {
          const flicker = 0.92 + Math.sin(elapsedSec * 4.2 + item.phase) * 0.08;
          item.mesh.material.opacity = Math.min(0.95, lighting.lanternFactor * item.baseIntensity * flicker);
        }
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
