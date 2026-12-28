import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import realSuburbB01Raw from '../../../visual-a01/regions/suburb-b01/region.meta.json';
import type { RegionMetaV1 } from '../../editor/mapEditorModel';
import { DEFAULT_WIND_CONFIG } from './windField';
import { GRAPHICS_QUALITY_ORDER } from './graphicsQuality';
import { createWorldManifestFromRegionMeta, type WorldStreamManifest } from './worldManifest';
import {
  computeSnowColorTint,
  createDualStateGroundMaterial,
  createDualStateOcclusionMaterial,
  createWeatherState,
  extractBridgeZonesFromManifest,
  sampleBridgeElevationPx,
  smoothActorElevation,
  stepWeatherState,
  updateDualStateSnowUniforms,
  type BridgeElevationZone,
} from './worldWeather';
import { createWorldWeatherParticles } from './worldWeatherParticles';

describe('晴雪双态天气与桥面高差系统 (worldWeather)', () => {
  it('stepWeatherState 严格钳位 [0,1]，dt<=0 原样返回，积雪与融雪单调变化', () => {
    const initial = createWeatherState('clear', 0);
    expect(stepWeatherState(initial, 1, 'snowing', 0)).toBe(initial);
    expect(stepWeatherState(initial, 1, 'snowing', -0.5)).toBe(initial);

    let state = initial;
    for (let i = 0; i < 10; i++) {
      const next = stepWeatherState(state, 1, 'snowing', 0.25);
      expect(next.snowAmount).toBeGreaterThanOrEqual(state.snowAmount);
      expect(next.snowAmount).toBeLessThanOrEqual(1);
      expect(next.snowfallIntensity).toBeGreaterThanOrEqual(state.snowfallIntensity);
      state = next;
    }
    expect(state.snowAmount).toBeGreaterThan(0.4);
    expect(state.snowfallIntensity).toBeGreaterThan(0.95);

    // 推满至 1 后验证上限钳位
    const full = stepWeatherState(state, 5, 'snowing', 20);
    expect(full.snowAmount).toBe(1);
    expect(full.snowfallIntensity).toBeLessThanOrEqual(1);

    // 融雪阶段从高到低单调递减，飘雪粒子同步熄灭
    let melting = full;
    for (let i = 0; i < 12; i++) {
      const next = stepWeatherState(melting, 0, 'melting', 0.25);
      expect(next.snowAmount).toBeLessThanOrEqual(melting.snowAmount);
      expect(next.snowAmount).toBeGreaterThanOrEqual(0);
      expect(next.snowfallIntensity).toBeLessThanOrEqual(melting.snowfallIntensity);
      melting = next;
    }
    expect(melting.snowAmount).toBeLessThan(full.snowAmount);
    expect(melting.snowfallIntensity).toBeLessThan(0.05);

    const cleared = stepWeatherState(melting, -2, 'clear', 30);
    expect(cleared.snowAmount).toBe(0);
    expect(cleared.snowfallIntensity).toBe(0);
  });

  it('computeSnowColorTint 在晴雪天呈现清冷天光与寒水色，夜间保留灯笼对比', () => {
    const clearDay = computeSnowColorTint(0, 0);
    expect(clearDay.ambientTint).toEqual([1, 1, 1]);
    expect(clearDay.snowCoolFactor).toBe(0);

    const snowDay = computeSnowColorTint(1, 0);
    expect(snowDay.ambientTint[2]).toBeGreaterThan(snowDay.ambientTint[0]);
    expect(snowDay.waterIceTint[2]).toBeGreaterThan(clearDay.waterIceTint[2]);
    expect(snowDay.snowCoolFactor).toBe(1);

    const snowNight = computeSnowColorTint(1, 2);
    expect(snowNight.snowCoolFactor).toBeLessThan(snowDay.snowCoolFactor);
    expect(snowNight.ambientTint[2]).toBeGreaterThan(snowNight.ambientTint[0]);
  });

  it('sampleBridgeElevationPx 与 smoothActorElevation 正确插值桥拱与帧率无关平滑', () => {
    const bridges: BridgeElevationZone[] = [
      {
        id: 'test-bridge',
        startX: 100,
        startY: 200,
        endX: 500,
        endY: 200,
        halfWidthPx: 80,
        peakLiftPx: 64,
      },
    ];

    expect(sampleBridgeElevationPx(100, 200, bridges)).toBe(0);
    expect(sampleBridgeElevationPx(500, 200, bridges)).toBe(0);
    expect(sampleBridgeElevationPx(80, 200, bridges)).toBe(0);
    expect(sampleBridgeElevationPx(300, 290, bridges)).toBe(0);

    const midCenter = sampleBridgeElevationPx(300, 200, bridges);
    const quarterCenter = sampleBridgeElevationPx(200, 200, bridges);
    const midEdge = sampleBridgeElevationPx(300, 272, bridges);

    expect(midCenter).toBeCloseTo(64, 4);
    expect(quarterCenter).toBeGreaterThan(0);
    expect(quarterCenter).toBeLessThan(midCenter);
    expect(midEdge).toBeGreaterThan(0);
    expect(midEdge).toBeLessThan(midCenter);

    expect(smoothActorElevation(10, 60, 0)).toBe(10);
    const oneStep = smoothActorElevation(0, 64, 0.2);
    let fourSteps = 0;
    for (let i = 0; i < 4; i++) {
      fourSteps = smoothActorElevation(fourSteps, 64, 0.05);
    }
    expect(oneStep).toBeCloseTo(fourSteps, 5);
    expect(oneStep).toBeGreaterThan(50);
  });

  it('extractBridgeZonesFromManifest 同时支持单桥中点回退推轴与 RegionMetaV1 成对桥头地标', () => {
    const midpointFallbackManifest: WorldStreamManifest = {
      worldId: 'bridge-midpoint-fixture',
      name: '桥中点回退夹具',
      sourceLabel: 'fixture',
      grid: { chunkSize: 1024, cols: 4, rows: 3, preloadMargin: 1, maxCachedChunks: 8 },
      navVersions: {},
      chunks: {},
      blocks: [],
      junctions: [
        { x: 1945, y: 1595 },
        { x: 1595, y: 1695 },
        { x: 1295, y: 1855 },
      ],
      landmarks: [
        { id: 'world-b01-bridge', name: '竹溪石桥 (c1_r1)', x: 1595, y: 1695, chunkKey: 'c1_r1' },
      ],
      lanterns: [],
      windZones: [],
      waterZones: [],
      props: [],
    };
    const fallbackZones = extractBridgeZonesFromManifest(midpointFallbackManifest);
    expect(fallbackZones.length).toBeGreaterThanOrEqual(1);
    expect(sampleBridgeElevationPx(1595, 1695, fallbackZones)).toBeGreaterThan(45);
    expect(sampleBridgeElevationPx(860, 480, fallbackZones)).toBe(0);

    const b01Meta = realSuburbB01Raw as unknown as RegionMetaV1;
    const regionManifest = createWorldManifestFromRegionMeta(b01Meta);
    const regionZones = extractBridgeZonesFromManifest(regionManifest);
    expect(regionZones.length).toBe(1);

    const bridgeMid = regionManifest.landmarks.find((lm) => lm.id.includes('lm_b01_stone_bridge'));
    expect(bridgeMid).toBeDefined();
    expect(sampleBridgeElevationPx(bridgeMid!.x, bridgeMid!.y, regionZones)).toBeGreaterThan(55);
  });

  it('双态晴雪地面与遮挡材质支持程序化雪罩回退、离线雪景切换及 feet/mapFeet 分离', () => {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const heightTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);

    const procGround = createDualStateGroundMaterial({
      sceneTex: tex,
      heightTex,
      initialSnowAmount: 0.45,
      worldOriginPx: new THREE.Vector2(1024, 1024),
      worldSizePx: new THREE.Vector2(1024, 1024),
    });
    expect(procGround.uniforms.uHasSnowTex.value).toBe(0);
    expect(procGround.uniforms.uSnowAmount.value).toBeCloseTo(0.45);
    expect((procGround.uniforms.uWorldOriginPx.value as THREE.Vector2).x).toBe(1024);
    expect((procGround.uniforms.uWorldSizePx.value as THREE.Vector2).x).toBe(1024);
    expect(procGround.fragmentShader).toContain('applyDualStateSnow');
    expect(procGround.fragmentShader).toContain('worldNoiseUv');
    expect(procGround.fragmentShader).toContain('weatherFbm');

    updateDualStateSnowUniforms(procGround, {
      snowAmount: 1.4,
      ambientTint: [0.88, 0.94, 1.04],
      timeSec: 12.5,
    });
    expect(procGround.uniforms.uSnowAmount.value).toBe(1);
    expect(procGround.uniforms.uTime.value).toBe(12.5);
    expect((procGround.uniforms.uAmbientTint.value as THREE.Vector3).z).toBeCloseTo(1.04);

    const texSnow = new THREE.DataTexture(new Uint8Array([220, 230, 245, 255]), 1, 1);
    const texMask = new THREE.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1);
    const bakedGround = createDualStateGroundMaterial({
      sceneTex: tex,
      snowSceneTex: texSnow,
      snowMaskTex: texMask,
    });
    expect(bakedGround.uniforms.uHasSnowTex.value).toBe(1);

    // 遮挡材质：显式分离 screen-space feet（叠加 -liftPx）与 mapFeet（地面原始坐标）
    const feet = [new THREE.Vector2(500, 340)];
    const mapFeet = [new THREE.Vector2(500, 400)];
    const occlusionWithMapFeet = createDualStateOcclusionMaterial({
      sceneTex: tex,
      heightTex,
      sizePx: new THREE.Vector2(1024, 1024),
      feet,
      mapFeet,
      risePx: 480,
      maxActors: 8,
    });
    expect(occlusionWithMapFeet.fragmentShader).toContain('uniform vec2 feet[MAX_ACTORS]');
    expect(occlusionWithMapFeet.fragmentShader).toContain('uniform vec2 mapFeet[MAX_ACTORS]');
    expect(occlusionWithMapFeet.fragmentShader).toContain('applyDualStateSnow');
    expect((occlusionWithMapFeet.uniforms.feet.value as THREE.Vector2[])[0].y).toBe(340);
    expect((occlusionWithMapFeet.uniforms.mapFeet.value as THREE.Vector2[])[0].y).toBe(400);

    // 缺省 mapFeet 时自动回退复用 feet
    const occlusionDefaultMapFeet = createDualStateOcclusionMaterial({
      sceneTex: tex,
      heightTex,
      sizePx: new THREE.Vector2(1024, 1024),
      feet,
      risePx: 480,
    });
    expect((occlusionDefaultMapFeet.uniforms.mapFeet.value as THREE.Vector2[])[0].y).toBe(340);

    procGround.dispose();
    bakedGround.dispose();
    occlusionWithMapFeet.dispose();
    occlusionDefaultMapFeet.dispose();
    tex.dispose();
    heightTex.dispose();
    texSnow.dispose();
    texMask.dispose();
  });
});

describe('大世界晴雪/炊烟/薄雾粒子系统 (worldWeatherParticles)', () => {
  it('按四档画质调节粒子 drawRange 上限且不超出对象池容量，并完整 dispose', () => {
    const controller = createWorldWeatherParticles();
    expect(controller.group.children.length).toBe(3);

    const snowPoints = controller.group.children[0] as THREE.Points;
    const smokePoints = controller.group.children[1] as THREE.Points;
    const mistPoints = controller.group.children[2] as THREE.Points;

    controller.setSmokeEmitters([
      { id: 'inn-chimney', x: 860, y: 420, liftPx: 96, intensity: 1 },
    ]);

    const snowCounts: number[] = [];
    const smokeCounts: number[] = [];
    const mistCounts: number[] = [];

    for (const quality of GRAPHICS_QUALITY_ORDER) {
      controller.update({
        dt: 0.016,
        elapsedSec: 1.5,
        cameraCenterX: 900,
        cameraCenterY: 500,
        viewportWidth: 1920,
        viewportHeight: 1080,
        weather: {
          mode: 'snowing',
          snowAmount: 0.8,
          snowfallIntensity: 1,
          mistDensity: 1,
        },
        windConfig: DEFAULT_WIND_CONFIG,
        waterZones: [{ id: 'stream', minX: 1100, maxX: 1900, minY: 1400, maxY: 1700 }],
        quality,
      });
      snowCounts.push(snowPoints.geometry.drawRange.count);
      smokeCounts.push(smokePoints.geometry.drawRange.count);
      mistCounts.push(mistPoints.geometry.drawRange.count);
    }

    for (let i = 1; i < GRAPHICS_QUALITY_ORDER.length; i++) {
      expect(snowCounts[i]).toBeGreaterThan(snowCounts[i - 1]);
      expect(smokeCounts[i]).toBeGreaterThan(smokeCounts[i - 1]);
      expect(mistCounts[i]).toBeGreaterThan(mistCounts[i - 1]);
    }
    expect(snowCounts[3]).toBeLessThanOrEqual(360);
    expect(smokeCounts[3]).toBeLessThanOrEqual(48);
    expect(mistCounts[3]).toBeLessThanOrEqual(64);

    // 晴朗无雪时关闭飘雪 drawRange
    controller.update({
      dt: 0.016,
      elapsedSec: 2.0,
      cameraCenterX: 900,
      cameraCenterY: 500,
      viewportWidth: 1920,
      viewportHeight: 1080,
      weather: {
        mode: 'clear',
        snowAmount: 0,
        snowfallIntensity: 0,
        mistDensity: 0,
      },
      windConfig: DEFAULT_WIND_CONFIG,
      waterZones: [],
      quality: 'ultra',
    });
    expect(snowPoints.geometry.drawRange.count).toBe(0);
    expect(snowPoints.visible).toBe(false);
    expect(mistPoints.geometry.drawRange.count).toBe(0);
    expect(mistPoints.visible).toBe(false);

    const snowGeoSpy = vi.spyOn(snowPoints.geometry, 'dispose');
    const smokeMatSpy = vi.spyOn(smokePoints.material as THREE.Material, 'dispose');
    const mistGeoSpy = vi.spyOn(mistPoints.geometry, 'dispose');
    controller.dispose();
    expect(snowGeoSpy).toHaveBeenCalledTimes(1);
    expect(smokeMatSpy).toHaveBeenCalledTimes(1);
    expect(mistGeoSpy).toHaveBeenCalledTimes(1);
  });
});
