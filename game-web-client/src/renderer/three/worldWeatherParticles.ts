import * as THREE from 'three';
import type { GraphicsQualityPresetId } from './graphicsQuality';
import { sampleWindField, type LocalWindZone, type WindFieldConfig } from './windField';
import type { WorldWaterZone } from './worldAtmosphere';
import type { WeatherState } from './worldWeather';

export interface WeatherSmokeEmitter {
  id: string;
  x: number;
  y: number;
  liftPx?: number;
  intensity?: number;
}

export interface WorldWeatherParticlesController {
  group: THREE.Group;
  setSmokeEmitters(emitters: ReadonlyArray<WeatherSmokeEmitter>): void;
  update(params: {
    dt: number;
    elapsedSec: number;
    cameraCenterX: number;
    cameraCenterY: number;
    viewportWidth: number;
    viewportHeight: number;
    weather: WeatherState;
    windConfig: WindFieldConfig;
    waterZones: ReadonlyArray<WorldWaterZone>;
    quality: GraphicsQualityPresetId;
  }): void;
  dispose(): void;
}

const MAX_SNOW_PARTICLES = 360;
const MAX_SMOKE_PARTICLES = 48;
const MAX_MIST_PARTICLES = 64;
const EMPTY_WIND_ZONES: ReadonlyArray<LocalWindZone> = [];

const SNOW_COUNT_BY_QUALITY: Record<GraphicsQualityPresetId, number> = {
  low: 90,
  medium: 180,
  high: 270,
  ultra: MAX_SNOW_PARTICLES,
};

const SMOKE_COUNT_BY_QUALITY: Record<GraphicsQualityPresetId, number> = {
  low: 12,
  medium: 24,
  high: 36,
  ultra: MAX_SMOKE_PARTICLES,
};

const MIST_COUNT_BY_QUALITY: Record<GraphicsQualityPresetId, number> = {
  low: 16,
  medium: 32,
  high: 48,
  ultra: MAX_MIST_PARTICLES,
};

/** 确定性伪随机序列，避免依赖全局 Math.random 造成粒子分布不可预测。 */
function seededUnit(index: number, salt: number): number {
  let n = Math.imul(index + 1, 374761393) + Math.imul(salt + 1, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function wrapCoord(val: number, center: number, halfSpan: number): number {
  const span = halfSpan * 2;
  if (span <= 1) return center;
  const rel = val - (center - halfSpan);
  const wrapped = ((rel % span) + span) % span;
  return center - halfSpan + wrapped;
}

/**
 * 生成柔边径向粒子贴图；在无 DOM 的 Node 测试环境下自动降级为 DataTexture，保证单测可直接运行。
 */
function createSoftRadialTexture(
  size: number,
  innerAlpha: number,
  midStop: number,
  midAlpha: number
): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const half = size / 2;
      const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, `rgba(255, 255, 255, ${innerAlpha})`);
      grad.addColorStop(midStop, `rgba(255, 255, 255, ${midAlpha})`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }
  }

  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.min(1, Math.hypot(x - half, y - half) / Math.max(1, half));
      const falloff = Math.max(0, 1 - r * r);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(falloff * innerAlpha * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function createPooledPointMaterial(
  tex: THREE.Texture,
  colorHex: number,
  baseOpacity: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: baseOpacity },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute float aSize;
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize;
      }`,
    fragmentShader: `uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        vec4 texel = texture2D(uMap, gl_PointCoord);
        float alpha = texel.a * vAlpha * uOpacity;
        if (alpha <= 0.004) discard;
        gl_FragColor = vec4(uColor * texel.rgb, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * 创建大世界晴雪/炊烟/晨雾对象池粒子系统：
 * - 三组固定上限 BufferGeometry（飘雪 360 / 炊烟 48 / 晨溪薄雾 64），帧更新零堆分配；
 * - 飘雪与炊烟均直接消费 `sampleWindField` 行波风场，并按 `graphicsQuality` 档位调节 `setDrawRange`；
 * - `dispose()` 统一回收全部几何体、着色器材质与程序化柔边贴图。
 */
export function createWorldWeatherParticles(): WorldWeatherParticlesController {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  const snowTex = createSoftRadialTexture(32, 0.96, 0.45, 0.55);
  const smokeTex = createSoftRadialTexture(64, 0.72, 0.5, 0.28);
  const mistTex = createSoftRadialTexture(64, 0.52, 0.55, 0.22);
  disposables.push(snowTex, smokeTex, mistTex);

  // 1. 飘雪对象池（上限 360 粒，围绕摄像机视口环形包裹）
  const snowPositions = new Float32Array(MAX_SNOW_PARTICLES * 3);
  const snowSizes = new Float32Array(MAX_SNOW_PARTICLES);
  const snowAlphas = new Float32Array(MAX_SNOW_PARTICLES);
  const snowPhase = new Float32Array(MAX_SNOW_PARTICLES);
  const snowSpeedScale = new Float32Array(MAX_SNOW_PARTICLES);

  for (let i = 0; i < MAX_SNOW_PARTICLES; i++) {
    snowPositions[i * 3] = (seededUnit(i, 1) - 0.5) * 1600;
    snowPositions[i * 3 + 1] = (seededUnit(i, 2) - 0.5) * 1000;
    snowPositions[i * 3 + 2] = 680 + seededUnit(i, 3) * 160;
    snowSizes[i] = 4.5 + seededUnit(i, 4) * 5.5;
    snowAlphas[i] = 0.55 + seededUnit(i, 5) * 0.4;
    snowPhase[i] = seededUnit(i, 6) * Math.PI * 2;
    snowSpeedScale[i] = 0.75 + seededUnit(i, 7) * 0.55;
  }

  const snowGeo = new THREE.BufferGeometry();
  const snowPosAttr = new THREE.BufferAttribute(snowPositions, 3);
  const snowAlphaAttr = new THREE.BufferAttribute(snowAlphas, 1);
  snowGeo.setAttribute('position', snowPosAttr);
  snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
  snowGeo.setAttribute('aAlpha', snowAlphaAttr);
  snowGeo.setDrawRange(0, 0);

  const snowMat = createPooledPointMaterial(snowTex, 0xf2f7ff, 0.88);
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.renderOrder = 1220;
  snowPoints.frustumCulled = false;
  snowPoints.visible = false;
  group.add(snowPoints);
  disposables.push(snowGeo, snowMat);

  // 2. 古镇客栈/民宅炊烟对象池（上限 48 团）
  const smokePositions = new Float32Array(MAX_SMOKE_PARTICLES * 3);
  const smokeSizes = new Float32Array(MAX_SMOKE_PARTICLES);
  const smokeAlphas = new Float32Array(MAX_SMOKE_PARTICLES);
  const smokeAge = new Float32Array(MAX_SMOKE_PARTICLES);
  const smokeLife = new Float32Array(MAX_SMOKE_PARTICLES);
  const smokeEmitterIdx = new Uint16Array(MAX_SMOKE_PARTICLES);

  for (let i = 0; i < MAX_SMOKE_PARTICLES; i++) {
    smokeLife[i] = 3.4 + seededUnit(i, 11) * 1.8;
    smokeAge[i] = seededUnit(i, 12) * smokeLife[i];
    smokeSizes[i] = 18;
    smokeAlphas[i] = 0;
    smokeEmitterIdx[i] = i;
  }

  const smokeGeo = new THREE.BufferGeometry();
  const smokePosAttr = new THREE.BufferAttribute(smokePositions, 3);
  const smokeSizeAttr = new THREE.BufferAttribute(smokeSizes, 1);
  const smokeAlphaAttr = new THREE.BufferAttribute(smokeAlphas, 1);
  smokeGeo.setAttribute('position', smokePosAttr);
  smokeGeo.setAttribute('aSize', smokeSizeAttr);
  smokeGeo.setAttribute('aAlpha', smokeAlphaAttr);
  smokeGeo.setDrawRange(0, 0);

  const smokeMat = createPooledPointMaterial(smokeTex, 0xdfe4ea, 0.42);
  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.renderOrder = 1140;
  smokePoints.frustumCulled = false;
  smokePoints.visible = false;
  group.add(smokePoints);
  disposables.push(smokeGeo, smokeMat);

  // 3. 晨雾与竹溪水汽薄雾对象池（上限 64 团）
  const mistPositions = new Float32Array(MAX_MIST_PARTICLES * 3);
  const mistSizes = new Float32Array(MAX_MIST_PARTICLES);
  const mistAlphas = new Float32Array(MAX_MIST_PARTICLES);
  const mistPhase = new Float32Array(MAX_MIST_PARTICLES);
  const mistOffsetX = new Float32Array(MAX_MIST_PARTICLES);
  const mistOffsetY = new Float32Array(MAX_MIST_PARTICLES);

  for (let i = 0; i < MAX_MIST_PARTICLES; i++) {
    mistOffsetX[i] = seededUnit(i, 21);
    mistOffsetY[i] = seededUnit(i, 22);
    mistSizes[i] = 48 + seededUnit(i, 23) * 44;
    mistAlphas[i] = 0.28 + seededUnit(i, 24) * 0.35;
    mistPhase[i] = seededUnit(i, 25) * Math.PI * 2;
    mistPositions[i * 3 + 2] = 40 + seededUnit(i, 26) * 60;
  }

  const mistGeo = new THREE.BufferGeometry();
  const mistPosAttr = new THREE.BufferAttribute(mistPositions, 3);
  const mistAlphaAttr = new THREE.BufferAttribute(mistAlphas, 1);
  mistGeo.setAttribute('position', mistPosAttr);
  mistGeo.setAttribute('aSize', new THREE.BufferAttribute(mistSizes, 1));
  mistGeo.setAttribute('aAlpha', mistAlphaAttr);
  mistGeo.setDrawRange(0, 0);

  const mistMat = createPooledPointMaterial(mistTex, 0xd8e4ed, 0.34);
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  mistPoints.renderOrder = 480;
  mistPoints.frustumCulled = false;
  mistPoints.visible = false;
  group.add(mistPoints);
  disposables.push(mistGeo, mistMat);

  let emitters: WeatherSmokeEmitter[] = [];
  let initializedSnowCenter = false;

  const resetSmokeParticle = (idx: number) => {
    if (emitters.length === 0) return;
    const emitter = emitters[idx % emitters.length];
    const jitterX = (seededUnit(idx, 31) - 0.5) * 10;
    const jitterY = (seededUnit(idx, 32) - 0.5) * 6;
    const lift = emitter.liftPx ?? 72;
    smokePositions[idx * 3] = emitter.x + jitterX;
    smokePositions[idx * 3 + 1] = -emitter.y + lift + jitterY;
    smokePositions[idx * 3 + 2] = 460 + (idx % 5) * 4;
    smokeSizes[idx] = 14 + seededUnit(idx, 33) * 8;
  };

  return {
    group,
    setSmokeEmitters(nextEmitters) {
      emitters = nextEmitters.map((e) => ({ ...e }));
      for (let i = 0; i < MAX_SMOKE_PARTICLES; i++) {
        smokeEmitterIdx[i] = emitters.length > 0 ? i % emitters.length : 0;
        resetSmokeParticle(i);
      }
    },
    update({
      dt,
      elapsedSec,
      cameraCenterX,
      cameraCenterY,
      viewportWidth,
      viewportHeight,
      weather,
      windConfig,
      waterZones,
      quality,
    }) {
      const safeDt = Math.max(0, Math.min(0.1, dt));
      const halfW = Math.max(320, viewportWidth * 0.5) + 96;
      const halfH = Math.max(240, viewportHeight * 0.5) + 96;
      const threeCenterY = -cameraCenterY;

      // 1. 更新飘雪粒子（受行波风场驱动并在视口四周无缝包裹）
      const snowCap = SNOW_COUNT_BY_QUALITY[quality] ?? SNOW_COUNT_BY_QUALITY.high;
      const snowIntensity = THREE.MathUtils.clamp(weather.snowfallIntensity, 0, 1);
      const activeSnow = snowIntensity > 0.01 ? Math.round(snowCap * snowIntensity) : 0;
      snowGeo.setDrawRange(0, activeSnow);
      snowPoints.visible = activeSnow > 0;

      if (activeSnow > 0) {
        if (!initializedSnowCenter) {
          initializedSnowCenter = true;
          for (let i = 0; i < MAX_SNOW_PARTICLES; i++) {
            snowPositions[i * 3] = cameraCenterX + (seededUnit(i, 1) - 0.5) * halfW * 2;
            snowPositions[i * 3 + 1] = threeCenterY + (seededUnit(i, 2) - 0.5) * halfH * 2;
          }
        }
        snowMat.uniforms.uOpacity.value = 0.42 + snowIntensity * 0.48;
        for (let i = 0; i < activeSnow; i++) {
          const ptr = i * 3;
          const sx = snowPositions[ptr];
          const sy = snowPositions[ptr + 1];
          const wx = sx;
          const wy = -sy;
          const wind = sampleWindField(wx, wy, elapsedSec, windConfig, EMPTY_WIND_ZONES, snowPhase[i], 1);
          const fallSpeed = (68 + (i % 7) * 9) * snowSpeedScale[i];
          const swayX = Math.sin(elapsedSec * 1.9 + snowPhase[i]) * 18;
          const nx = sx + (wind.fx * 92 + swayX) * safeDt;
          const ny = sy - (fallSpeed + Math.abs(wind.fy) * 26) * safeDt;
          snowPositions[ptr] = wrapCoord(nx, cameraCenterX, halfW);
          snowPositions[ptr + 1] = wrapCoord(ny, threeCenterY, halfH);
          snowAlphas[i] = 0.52 + 0.36 * (0.5 + 0.5 * Math.sin(elapsedSec * 2.2 + snowPhase[i]));
        }
        snowPosAttr.needsUpdate = true;
        snowAlphaAttr.needsUpdate = true;
      }

      // 2. 更新民宅/客栈炊烟粒子
      const smokeCap = SMOKE_COUNT_BY_QUALITY[quality] ?? SMOKE_COUNT_BY_QUALITY.high;
      const activeSmoke = emitters.length > 0 ? Math.min(MAX_SMOKE_PARTICLES, smokeCap) : 0;
      smokeGeo.setDrawRange(0, activeSmoke);
      smokePoints.visible = activeSmoke > 0;

      if (activeSmoke > 0) {
        for (let i = 0; i < activeSmoke; i++) {
          const emitter = emitters[smokeEmitterIdx[i] % emitters.length];
          const life = smokeLife[i];
          smokeAge[i] += safeDt;
          if (smokeAge[i] >= life) {
            smokeAge[i] %= life;
            resetSmokeParticle(i);
          }
          const ptr = i * 3;
          const ageRatio = smokeAge[i] / life;
          const wx = smokePositions[ptr];
          const wy = -smokePositions[ptr + 1];
          const wind = sampleWindField(wx, wy, elapsedSec, windConfig, EMPTY_WIND_ZONES, i * 0.4, 1);
          const riseSpeed = 28 + (i % 4) * 5;
          smokePositions[ptr] += (wind.fx * 42 + Math.sin(elapsedSec * 1.3 + i) * 6) * safeDt;
          smokePositions[ptr + 1] += (riseSpeed - wind.fy * 10) * safeDt;
          smokeSizes[i] = 15 + ageRatio * 34;
          const emitterIntensity = THREE.MathUtils.clamp(emitter.intensity ?? 1, 0.2, 1.5);
          const fadeIn = THREE.MathUtils.smoothstep(ageRatio, 0, 0.16);
          const fadeOut = 1 - THREE.MathUtils.smoothstep(ageRatio, 0.45, 1);
          smokeAlphas[i] = fadeIn * fadeOut * 0.78 * emitterIntensity;
        }
        smokePosAttr.needsUpdate = true;
        smokeSizeAttr.needsUpdate = true;
        smokeAlphaAttr.needsUpdate = true;
      }

      // 3. 更新溪畔水汽/晨间薄雾粒子
      const mistCap = MIST_COUNT_BY_QUALITY[quality] ?? MIST_COUNT_BY_QUALITY.high;
      const mistDensity = THREE.MathUtils.clamp(weather.mistDensity, 0, 1);
      const activeMist = mistDensity > 0.02 ? Math.round(mistCap * mistDensity) : 0;
      mistGeo.setDrawRange(0, activeMist);
      mistPoints.visible = activeMist > 0;

      if (activeMist > 0) {
        mistMat.uniforms.uOpacity.value = 0.14 + mistDensity * 0.24;
        for (let i = 0; i < activeMist; i++) {
          const ptr = i * 3;
          let targetX: number;
          let targetY: number;
          if (waterZones.length > 0) {
            const zone = waterZones[i % waterZones.length];
            const zw = Math.max(32, zone.maxX - zone.minX);
            const zh = Math.max(24, zone.maxY - zone.minY);
            const driftU = (mistOffsetX[i] + elapsedSec * 0.028) % 1;
            targetX = zone.minX + driftU * zw;
            targetY = -(zone.minY + mistOffsetY[i] * zh);
          } else {
            const driftU = (mistOffsetX[i] + elapsedSec * 0.018) % 1;
            targetX = cameraCenterX - halfW + driftU * halfW * 2;
            targetY = threeCenterY - halfH + mistOffsetY[i] * halfH * 2;
          }
          const wind = sampleWindField(targetX, -targetY, elapsedSec, windConfig, EMPTY_WIND_ZONES, mistPhase[i], 0.5);
          mistPositions[ptr] = targetX + wind.fx * 22;
          mistPositions[ptr + 1] = targetY - wind.fy * 10 + Math.sin(elapsedSec * 0.65 + mistPhase[i]) * 8;
          mistAlphas[i] = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(elapsedSec * 0.9 + mistPhase[i]));
        }
        mistPosAttr.needsUpdate = true;
        mistAlphaAttr.needsUpdate = true;
      }
    },
    dispose() {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
