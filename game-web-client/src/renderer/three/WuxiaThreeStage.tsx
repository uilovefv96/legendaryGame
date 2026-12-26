import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  getMonsterMeta,
  getZoneConfig,
  RARITY_META,
  TOWN_MAP_CONFIG,
  ZONES_CONFIG,
  type NpcConfig,
  type ZoneConfig,
} from '../../data/gameData';
import type {
  GroundLootItem,
  MonsterEntity,
  PlayerEntity,
  VisualEffectsState,
} from '../../state/gameTypes';
import { isTownWalkable } from '../../state/pathfinding';
import { GameFeelController } from '../feel';
import { directionToIsoAngle, createIsoProjection, gridToMap, mapToGrid } from '../isoMath';
import { NpcPatrolSystem } from '../npcLayer';
import { loadNormalizedPropGlb } from './propModelLoader';
import { mapVelocityToYaw } from './ThreeActorLayer';
import { ThreeWorldActors, type WorldActorFrame } from './ThreeWorldActors';
import type { RigAction } from './wuxiaRig';

export type WeatherMode = 'snow' | 'clearing';

interface WuxiaThreeStageProps {
  zoneId: string;
  localPlayerId: string;
  players: Record<string, PlayerEntity>;
  monsters: Record<string, MonsterEntity>;
  groundLoot: GroundLootItem[];
  weather: WeatherMode;
  effectsRef: React.MutableRefObject<VisualEffectsState>;
  onWalkToGrid: (gx: number, gy: number, showRipple?: boolean) => void;
  onQuickAttack: () => void;
  onPickupLoot: (lootId: number) => void;
  onSelectNpc: (npc: NpcConfig) => void;
}

interface VisualActorState {
  x: number;
  y: number;
  yaw: number;
  lastFootprintAt: number;
  /** 移动防抖截止时间（防止 vis 追平逻辑坐标后本帧误判为静止滑步）。 */
  movingUntil: number;
}

interface FootprintItem {
  wx: number;
  wy: number;
  createdAt: number;
}

/**
 * 2.5D 前景遮挡立牌配置（仅用于独立透明 PNG 立牌，按脚底 footV 写入深度缓冲）。
 * 严禁直接从不透明整图矩形裁切盖在可行走区域上，否则会把桥面/路面的角色盖住。
 */
interface TransparentBillboardOccluder {
  assetUrl: string;
  u: number;
  v: number;
  widthPx: number;
  heightPx: number;
  footV: number;
}

const ZONE_BILLBOARD_OCCLUDERS: Record<string, readonly TransparentBillboardOccluder[]> = {
  'snow-town': [],
};

/** 3D 静态场景地标物件（如混元 3D 生成的石灯笼、火盆、凉亭，与角色共享真实 3D 深度遮挡）。 */
interface Scene3DPropConfig {
  url: string;
  u: number;
  v: number;
  heightPx: number;
  rotationY?: number;
}

const ZONE_3D_PROPS: Record<string, readonly Scene3DPropConfig[]> = {
  'snow-town': [
    // 雪桥南侧石板广场边（踩在实地上，人物可绕行其前后体验真实 3D 深度遮挡）
    { url: '/assets/models/props/stone-lantern.glb', u: 0.452, v: 0.725, heightPx: 94, rotationY: 0.42 },
    // 广场西侧石碑旁石板路边
    { url: '/assets/models/props/stone-lantern.glb', u: 0.342, v: 0.618, heightPx: 90, rotationY: -0.35 },
  ],
};

function parseHexColor(raw: string, fallback: number): number {
  const n = Number.parseInt(raw, 16);
  return Number.isNaN(n) ? fallback : n;
}

function createSoftGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.42)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createRingTexture(strokeCss: string, fillCss?: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (fillCss) {
      ctx.fillStyle = fillCss;
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = strokeCss;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createSlashArcTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.strokeStyle = 'rgba(130, 255, 224, 0.95)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(size * 0.42, size * 0.5, size * 0.36, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(size * 0.44, size * 0.5, size * 0.36, -Math.PI * 0.36, Math.PI * 0.36);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 纯 Three.js 单引擎 2.5D 武侠舞台（锁 45° 正交视角 + 轻量高清 HTML 铭牌浮层）。
 *
 * <p>彻底取代早期的 PixiJS + Three.js 双画布叠加架构：
 * 地面底图、前景遮挡物件（石桥栏杆/屋檐/立牌/低模）、3D 骨骼角色、统一左上方太阳光斜影、
 * 飘雪粒子、剑气刀光与区域呼吸暖光全部在单一 WebGL 上下文中统一深度排序与光照渲染。</p>
 */
export function WuxiaThreeStage({
  zoneId,
  localPlayerId,
  players,
  monsters,
  groundLoot,
  weather,
  effectsRef,
  onWalkToGrid,
  onQuickAttack,
  onPickupLoot,
  onSelectNpc,
}: WuxiaThreeStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);

  const zoneIdRef = useRef(zoneId);
  const playersRef = useRef(players);
  const monstersRef = useRef(monsters);
  const lootRef = useRef(groundLoot);
  const localIdRef = useRef(localPlayerId);
  const weatherRef = useRef(weather);
  const onWalkRef = useRef(onWalkToGrid);
  const onQuickAttackRef = useRef(onQuickAttack);
  const onPickupLootRef = useRef(onPickupLoot);
  const onSelectNpcRef = useRef(onSelectNpc);

  zoneIdRef.current = zoneId;
  playersRef.current = players;
  monstersRef.current = monsters;
  lootRef.current = groundLoot;
  localIdRef.current = localPlayerId;
  weatherRef.current = weather;
  onWalkRef.current = onWalkToGrid;
  onQuickAttackRef.current = onQuickAttack;
  onPickupLootRef.current = onPickupLoot;
  onSelectNpcRef.current = onSelectNpc;

  useEffect(() => {
    const host = hostRef.current;
    const overlay = overlayRef.current;
    if (!host || !overlay) return;

    let destroyed = false;
    let rafId = 0;

    // 1. 单一 WebGLRenderer（严格遵循客户端性能红线：DPR 上限 1.5）
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x0c0f14, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-640, 640, 360, -360, -4000, 4000);
    camera.position.set(0, 0, 2200);
    camera.lookAt(0, 0, 0);

    // 2. 统一雪镇场景光照（解决暗色角色黑剪影 + 支持雪至/初晴动态色温平滑过渡）
    const hemiLight = new THREE.HemisphereLight(0xb2d2ee, 0x465668, 1.38);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1dc, 1.48);
    sunLight.position.set(-360, 620, 520);
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x7cd8ff, 0.72);
    rimLight.position.set(420, 260, -320);
    scene.add(rimLight);

    // 3. 地图平面与三区纹理预加载
    const baseMapW = 2400;
    const baseMapH = 1350;
    const proj = createIsoProjection(baseMapW, baseMapH);

    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    const textureLoader = new THREE.TextureLoader();
    const zoneTextures = new Map<string, THREE.Texture>();
    for (const z of ZONES_CONFIG) {
      if (z.id === 'linchuan') continue;
      const tex = textureLoader.load(z.mapAsset);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      zoneTextures.set(z.id, tex);
    }

    const initialZone = getZoneConfig(zoneIdRef.current);
    const groundMat = new THREE.MeshBasicMaterial({
      map: zoneTextures.get(initialZone.id) ?? null,
      color: new THREE.Color(0xe6edf4),
      depthWrite: true,
    });
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(baseMapW, baseMapH), groundMat);
    groundMesh.position.set(0, 0, -900);
    worldGroup.add(groundMesh);

    // 4. 2.5D 独立透明前景遮挡层（后续放入抠好透明背景的屋檐/桥栏/松树 PNG 立牌即自动按脚底 Z 深度遮挡）
    const occluderGroup = new THREE.Group();
    worldGroup.add(occluderGroup);

    const rebuildOccluders = (zone: ZoneConfig) => {
      while (occluderGroup.children.length > 0) {
        const child = occluderGroup.children[0];
        occluderGroup.remove(child);
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const mat = child.material as THREE.MeshBasicMaterial;
          mat.map?.dispose();
          mat.dispose();
        }
      }
      const list = ZONE_BILLBOARD_OCCLUDERS[zone.id] ?? [];
      for (const occ of list) {
        const tex = textureLoader.load(occ.assetUrl);
        tex.colorSpace = THREE.SRGBColorSpace;
        const geo = new THREE.PlaneGeometry(occ.widthPx, occ.heightPx);
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.45,
          depthWrite: true,
          color: groundMat.color,
        });
        const mesh = new THREE.Mesh(geo, mat);
        const cx = occ.u * baseMapW - baseMapW * 0.5;
        const cy = baseMapH * 0.5 - occ.v * baseMapH;
        const footMy = occ.footV * baseMapH;
        mesh.position.set(cx, cy, footMy * 0.5 + 4);
        occluderGroup.add(mesh);
      }

      // 异步挂载混元 3D 静态场景地标（石灯笼等），与角色同享深度缓冲实现真实前后遮挡
      const props3D = ZONE_3D_PROPS[zone.id] ?? [];
      const targetZoneId = zone.id;
      for (const prop of props3D) {
        void loadNormalizedPropGlb(prop.url, prop.heightPx, 'bottom').then((model) => {
          if (!model || destroyed || appliedZoneId !== targetZoneId) return;
          const holder = new THREE.Group();
          holder.rotation.x = 0.44;
          model.rotation.y = prop.rotationY ?? 0;
          holder.add(model);
          const mx = prop.u * baseMapW;
          const my = prop.v * baseMapH;
          holder.position.set(mx - baseMapW * 0.5, baseMapH * 0.5 - my, my * 0.5);
          occluderGroup.add(holder);
        });
      }
    };
    rebuildOccluders(initialZone);

    // 5. 世界空间区域呼吸暖光（灯笼/火盆/剑冢符文）
    const glowTex = createSoftGlowTexture();
    const zoneLightsGroup = new THREE.Group();
    worldGroup.add(zoneLightsGroup);
    const activeZoneLights: Array<{
      sprite: THREE.Sprite;
      baseRadius: number;
      phase: number;
    }> = [];

    const rebuildZoneLights = (zone: ZoneConfig) => {
      while (zoneLightsGroup.children.length > 0) {
        const c = zoneLightsGroup.children[0];
        zoneLightsGroup.remove(c);
        if (c instanceof THREE.Sprite) (c.material as THREE.Material).dispose();
      }
      activeZoneLights.length = 0;

      for (const l of zone.lights) {
        const mat = new THREE.SpriteMaterial({
          map: glowTex,
          color: parseHexColor(l.color, 0xff8b2e),
          transparent: true,
          opacity: 0.24,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(mat);
        const lx = baseMapW * l.u - baseMapW * 0.5;
        const ly = baseMapH * 0.5 - baseMapH * l.v;
        sp.position.set(lx, ly, -820);
        sp.scale.set(l.radius * 2.1, l.radius * 2.1, 1);
        zoneLightsGroup.add(sp);
        activeZoneLights.push({ sprite: sp, baseRadius: l.radius, phase: l.phase });
      }
    };
    rebuildZoneLights(initialZone);

    // 6. 地面特效层（悬停格、点击波纹、脚印、BOSS 红圈预警、掉落光柱、刀光剑气）
    const vfxGroup = new THREE.Group();
    worldGroup.add(vfxGroup);

    const rippleTex = createRingTexture('rgba(127, 255, 224, 0.92)');
    const telegraphTex = createRingTexture('rgba(255, 64, 72, 0.95)', 'rgba(210, 28, 42, 0.24)');
    const slashTex = createSlashArcTexture();

    // 悬停菱形格
    const hoverShape = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, proj.stepY * 0.55, 0),
      new THREE.Vector3(proj.stepX * 0.55, 0, 0),
      new THREE.Vector3(0, -proj.stepY * 0.55, 0),
      new THREE.Vector3(-proj.stepX * 0.55, 0, 0),
    ]);
    const hoverMesh = new THREE.LineLoop(
      hoverShape,
      new THREE.LineBasicMaterial({ color: 0x62f2c8, transparent: true, opacity: 0.36 })
    );
    hoverMesh.visible = false;
    vfxGroup.add(hoverMesh);

    const dynamicFxGroup = new THREE.Group();
    vfxGroup.add(dynamicFxGroup);

    // 7. 3D 飘雪粒子系统（屏幕跟随，单 DrawCall）
    const SNOW_COUNT = 180;
    const snowPositions = new Float32Array(SNOW_COUNT * 3);
    const snowVelocities = Array.from({ length: SNOW_COUNT }, () => ({
      vx: -24 - Math.random() * 28,
      vy: -42 - Math.random() * 68,
      phase: Math.random() * Math.PI * 2,
    }));
    for (let i = 0; i < SNOW_COUNT; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * 1920;
      snowPositions[i * 3 + 1] = (Math.random() - 0.5) * 1080;
      snowPositions[i * 3 + 2] = 1600;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
    const snowMat = new THREE.PointsMaterial({
      map: glowTex,
      color: 0xf4f9ff,
      size: 6.5,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const snowPoints = new THREE.Points(snowGeo, snowMat);
    scene.add(snowPoints);

    // 8. 统一世界空间 3D 角色管理器
    const worldActors = new ThreeWorldActors(worldGroup, baseMapW, baseMapH);
    const npcSystem = new NpcPatrolSystem(performance.now());
    const feel = new GameFeelController();

    const visualPlayers: Record<string, VisualActorState> = {};
    const lastMonsterPos = new Map<string, { x: number; y: number; yaw: number; movingUntil: number }>();
    const lastNpcPos = new Map<string, { x: number; y: number; yaw: number }>();
    const footprints: FootprintItem[] = [];

    let appliedZoneId = initialZone.id;
    let snowFactor = weatherRef.current === 'snow' ? 1 : 0;
    let userZoom = 1.0;
    let currentZoom = 1.0;
    let lastW = 0;
    let lastH = 0;
    const cam = { x: baseMapW * proj.originU, y: baseMapH * proj.originV };
    let currentCamX = cam.x;
    let currentCamY = cam.y;

    const clientToMap = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const vw = rect.width || 1;
      const vh = rect.height || 1;
      const dx = (clientX - rect.left - vw * 0.5) / currentZoom;
      const dy = (clientY - rect.top - vh * 0.5) / currentZoom;
      return {
        mx: currentCamX + dx,
        my: currentCamY + dy,
      };
    };

    const mapToScreen = (mx: number, my: number, vw: number, vh: number) => ({
      sx: (mx - currentCamX) * currentZoom + vw * 0.5,
      sy: (my - currentCamY) * currentZoom + vh * 0.5,
    });

    let pointerDown = false;
    let lastDragGridKey = '';
    let hoverGrid: { gx: number; gy: number } | null = null;
    let latestNpcs = npcSystem.update(0, performance.now());

    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button === 2) {
        onQuickAttackRef.current();
        return;
      }
      if (ev.button !== 0) return;

      const { mx, my } = clientToMap(ev.clientX, ev.clientY);

      // 优先检测地面掉落光柱拾取
      for (const loot of lootRef.current) {
        const lp = gridToMap(loot.x, loot.y, proj);
        if (Math.hypot(mx - lp.mx, my - (lp.my - 26)) < 38) {
          onPickupLootRef.current(loot.id);
          return;
        }
      }

      // 其次检测城镇 NPC 点击对话
      if (getZoneConfig(zoneIdRef.current).showTownNpcs) {
        for (const npc of latestNpcs) {
          const np = gridToMap(npc.x, npc.y, proj);
          if (Math.hypot(mx - np.mx, my - (np.my - 34)) < 36) {
            onSelectNpcRef.current({
              id: npc.id,
              name: npc.name,
              title:
                npc.id === 'npc-scholar'
                  ? '雪桥吟客'
                  : npc.id === 'npc-guard'
                    ? '雪镇捕头'
                    : npc.id === 'npc-merchant'
                      ? '醉仙居东家'
                      : '青城散修',
              speed: npc.speed,
              facingLeft: npc.facingLeft,
              initialQuoteDelayMs: 0,
              initialQuoteDurationMs: 0,
              waypoints: npc.waypoints,
              lines: npc.lines,
            });
            return;
          }
        }
      }

      pointerDown = true;
      const { gx, gy } = mapToGrid(mx, my, proj);
      lastDragGridKey = `${gx},${gy}`;
      onWalkRef.current(gx, gy, true);
    };

    const onPointerMove = (ev: PointerEvent) => {
      const { mx, my } = clientToMap(ev.clientX, ev.clientY);
      const { gx, gy } = mapToGrid(mx, my, proj);
      hoverGrid = { gx, gy };
      if (!pointerDown) return;
      const key = `${gx},${gy}`;
      if (key !== lastDragGridKey) {
        lastDragGridKey = key;
        onWalkRef.current(gx, gy, false);
      }
    };

    const onPointerUp = () => {
      pointerDown = false;
      lastDragGridKey = '';
    };

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const delta = ev.deltaY > 0 ? -0.07 : 0.07;
      userZoom = Math.max(0.82, Math.min(1.32, userZoom + delta));
    };

    const onContextMenu = (ev: MouseEvent) => ev.preventDefault();

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    // 复用临时动态特效池，避免每帧重复创建材质纹理
    const pooledFxMeshes: THREE.Object3D[] = [];
    const clearDynamicFx = () => {
      for (const m of pooledFxMeshes) {
        dynamicFxGroup.remove(m);
        if (m instanceof THREE.Mesh) {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      }
      pooledFxMeshes.length = 0;
    };

    // 高清 HTML 铭牌节点复用池
    const labelNodes = new Map<string, HTMLDivElement>();
    const floatNodes = new Map<number, HTMLDivElement>();

    let lastTime = performance.now();
    const playerHeight = TOWN_MAP_CONFIG.actorScale.playerHeight;
    const npcHeight = TOWN_MAP_CONFIG.actorScale.npcHeight;

    const tick = (now: number) => {
      if (destroyed) return;
      rafId = requestAnimationFrame(tick);

      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const timeSec = now / 1000;

      const vw = host.clientWidth || window.innerWidth;
      const vh = host.clientHeight || window.innerHeight;
      if (vw !== lastW || vh !== lastH) {
        lastW = vw;
        lastH = vh;
        renderer.setSize(vw, vh, false);
        camera.left = -vw * 0.5;
        camera.right = vw * 0.5;
        camera.top = vh * 0.5;
        camera.bottom = -vh * 0.5;
        camera.updateProjectionMatrix();
      }

      const effects = effectsRef.current;
      const isFlying = now < effects.flySwordUntil;
      while (effects.feelSignals.length > 0) {
        feel.trigger(effects.feelSignals.shift()!);
      }
      const feelStep = feel.step(rawDt);
      const visualDt = feelStep.scaledDt;

      // 区域热切换
      const activeZone = getZoneConfig(zoneIdRef.current);
      if (activeZone.id !== appliedZoneId) {
        appliedZoneId = activeZone.id;
        const nextTex = zoneTextures.get(activeZone.id);
        if (nextTex) {
          groundMat.map = nextTex;
          groundMat.needsUpdate = true;
        }
        rebuildOccluders(activeZone);
        rebuildZoneLights(activeZone);
      }

      // 天气平滑过渡（雪至冷青 ↔ 初晴暖阳）
      const targetSnow = weatherRef.current === 'snow' ? 1 : 0;
      snowFactor += (targetSnow - snowFactor) * Math.min(1, rawDt * 1.4);
      const warm = 1 - snowFactor;

      const toneR = activeZone.ambientTone === 'tomb' ? 0.78 : activeZone.ambientTone === 'forest' ? 0.84 : 0.9;
      const toneG = activeZone.ambientTone === 'tomb' ? 0.88 : activeZone.ambientTone === 'forest' ? 0.9 : 0.93;
      const toneB = activeZone.ambientTone === 'tomb' ? 1.05 : activeZone.ambientTone === 'forest' ? 0.97 : 0.98;
      groundMat.color.setRGB(
        Math.min(1, toneR + warm * 0.14),
        Math.min(1, toneG + warm * 0.08),
        Math.min(1, toneB - warm * 0.08)
      );
      sunLight.color.setRGB(1.0, 0.94 + warm * 0.04, 0.86 - warm * 0.12);
      sunLight.intensity = 1.42 + warm * 0.22;

      // 区域呼吸点光
      for (const l of activeZoneLights) {
        const flicker = 0.86 + Math.sin(timeSec * 6.2 + l.phase) * 0.14;
        l.sprite.scale.set(l.baseRadius * 2.1 * flicker, l.baseRadius * 2.1 * flicker, 1);
        (l.sprite.material as THREE.SpriteMaterial).opacity = 0.22 * flicker;
      }

      // 更新 NPC 巡逻
      latestNpcs = activeZone.showTownNpcs ? npcSystem.update(visualDt, now) : [];

      // 计算全部实体的位置、动作与铭牌信息
      const actorFrames: WorldActorFrame[] = [];
      const activeLabels = new Set<string>();
      const localId = localIdRef.current;

      // 先推进本地玩家位置用于相机跟随
      for (const p of Object.values(playersRef.current)) {
        let vis = visualPlayers[p.playerId];
        if (!vis) {
          vis = { x: p.x, y: p.y, yaw: 0, lastFootprintAt: 0, movingUntil: 0 };
          visualPlayers[p.playerId] = vis;
        }
        const dx = p.x - vis.x;
        const dy = p.y - vis.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 6) {
          vis.x = p.x;
          vis.y = p.y;
          vis.movingUntil = 0;
        } else if (dist > 0.004) {
          const step = Math.min(dist, visualDt * 7.8);
          vis.x += (dx / dist) * step;
          vis.y += (dy / dist) * step;
          // 记录实际发生位移，保持 130ms 行走防抖避免在每帧追平后误判为静止滑步
          vis.movingUntil = now + 130;
          const prevM = gridToMap(vis.x - (dx / dist) * 0.1, vis.y - (dy / dist) * 0.1, proj);
          const nextM = gridToMap(vis.x, vis.y, proj);
          vis.yaw = mapVelocityToYaw(nextM.mx - prevM.mx, nextM.my - prevM.my, vis.yaw);
          if (snowFactor > 0.25 && !isFlying && now - vis.lastFootprintAt > 260) {
            vis.lastFootprintAt = now;
            if (footprints.length >= 48) footprints.shift();
            footprints.push({ wx: vis.x, wy: vis.y, createdAt: now });
          }
        }
      }

      // 相机平滑跟随主角 + 边界约束
      const localVis = localId ? visualPlayers[localId] : undefined;
      if (localVis) {
        const target = gridToMap(localVis.x, localVis.y, proj);
        const camBlend = 1 - Math.exp(-6.5 * rawDt);
        cam.x += (target.mx - cam.x) * camBlend;
        cam.y += (target.my - cam.y) * camBlend;
      }

      const targetZoom = (isFlying ? Math.min(userZoom, 0.86) : userZoom) + feelStep.zoomBoost;
      currentZoom += (targetZoom - currentZoom) * Math.min(1, rawDt * 4.5);
      camera.zoom = currentZoom;
      camera.updateProjectionMatrix();

      const minCamX = (vw * 0.5) / currentZoom;
      const maxCamX = Math.max(minCamX, baseMapW - (vw * 0.5) / currentZoom);
      const minCamY = (vh * 0.5) / currentZoom;
      const maxCamY = Math.max(minCamY, baseMapH - (vh * 0.5) / currentZoom);
      currentCamX = Math.max(minCamX, Math.min(maxCamX, cam.x)) - feelStep.offsetX / currentZoom;
      currentCamY = Math.max(minCamY, Math.min(maxCamY, cam.y)) - feelStep.offsetY / currentZoom;

      camera.position.x = currentCamX - baseMapW * 0.5;
      camera.position.y = baseMapH * 0.5 - currentCamY;

      const viewHalfW = (vw * 0.5) / currentZoom + 140;
      const viewHalfH = (vh * 0.5) / currentZoom + 160;
      const isInView = (mx: number, my: number) =>
        Math.abs(mx - currentCamX) <= viewHalfW && Math.abs(my - currentCamY) <= viewHalfH;

      const upsertLabel = (
        key: string,
        mx: number,
        my: number,
        offsetY: number,
        html: string
      ) => {
        activeLabels.add(key);
        let el = labelNodes.get(key);
        if (!el) {
          el = document.createElement('div');
          el.className = 'three-actor-label';
          overlay.appendChild(el);
          labelNodes.set(key, el);
        }
        const { sx, sy } = mapToScreen(mx, my, vw, vh);
        el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy - offsetY * currentZoom)}px, 0) translate(-50%, -100%)`;
        if (el.dataset.cachedHtml !== html) {
          el.innerHTML = html;
          el.dataset.cachedHtml = html;
        }
      };

      // 组装玩家帧
      for (const p of Object.values(playersRef.current)) {
        const key = `player:${p.playerId}`;
        const vis = visualPlayers[p.playerId] ?? {
          x: p.x,
          y: p.y,
          yaw: 0,
          lastFootprintAt: 0,
          movingUntil: 0,
        };
        const pos = gridToMap(vis.x, vis.y, proj);
        const isSelf = p.playerId === localId;
        const moving = now < vis.movingUntil || Math.hypot(p.x - vis.x, p.y - vis.y) > 0.02;
        const lunge = effects.attackLungeByPlayer[p.playerId];
        const attackElapsed = lunge ? now - lunge.startedAt : -1;
        const isAttacking = attackElapsed >= 0 && attackElapsed < 360;
        const flightLiftPx = isSelf && isFlying ? 46 + Math.sin(timeSec * 3.4) * 5 : 0;
        const action: RigAction =
          isSelf && isFlying ? 'fly' : isAttacking ? 'attack' : moving ? 'walk' : 'idle';
        const inView = isInView(pos.mx, pos.my);

        actorFrames.push({
          key,
          theme: isSelf ? 'hero' : 'ally',
          mx: pos.mx,
          my: pos.my,
          heightPx: playerHeight,
          flightLiftPx,
          targetYaw: vis.yaw,
          action,
          attackProgress: isAttacking ? attackElapsed / 360 : 0,
          hitFlash: false,
          inView,
          isLocal: isSelf,
        });

        if (inView) {
          const nameCls = isSelf ? 'name-self' : 'name-ally';
          upsertLabel(
            key,
            pos.mx,
            pos.my,
            playerHeight + 10 + flightLiftPx,
            `<span class="actor-name ${nameCls}">${isSelf ? '★ ' : ''}${p.playerId}</span>`
          );
        }
      }

      // 组装怪物帧
      for (const m of Object.values(monstersRef.current)) {
        if (m.health <= 0) continue;
        const key = `monster:${m.monsterId}`;
        const prev = lastMonsterPos.get(m.monsterId) ?? { x: m.x, y: m.y, yaw: 0, movingUntil: 0 };
        const moved = Math.hypot(m.x - prev.x, m.y - prev.y) > 0.008;
        if (moved) {
          const pm = gridToMap(prev.x, prev.y, proj);
          const nm = gridToMap(m.x, m.y, proj);
          prev.yaw = mapVelocityToYaw(nm.mx - pm.mx, nm.my - pm.my, prev.yaw);
          prev.x = m.x;
          prev.y = m.y;
          prev.movingUntil = now + 180;
        }
        lastMonsterPos.set(m.monsterId, prev);

        const pos = gridToMap(m.x, m.y, proj);
        const meta = getMonsterMeta(m.monsterId);
        const isBoss = m.monsterId.includes('boss');
        const mHeight = isBoss ? playerHeight * 1.24 : playerHeight * 1.04;
        const inView = isInView(pos.mx, pos.my);

        actorFrames.push({
          key,
          theme: isBoss ? 'boss' : 'enemy',
          mx: pos.mx,
          my: pos.my,
          heightPx: mHeight,
          flightLiftPx: 0,
          targetYaw: prev.yaw,
          action: now < prev.movingUntil ? 'walk' : 'idle',
          attackProgress: 0,
          hitFlash: now < (effects.hitFlashByMonster[m.monsterId] ?? 0),
          inView,
          isEnemy: true,
          isBoss,
        });

        if (inView) {
          const hpPct = Math.max(0, Math.min(100, (m.health / Math.max(1, m.maxHealth)) * 100));
          upsertLabel(
            key,
            pos.mx,
            pos.my,
            mHeight + 10,
            `<span class="actor-name name-enemy">${meta.name}</span>
             <span class="actor-hp-bar"><span class="actor-hp-fill" style="width:${hpPct.toFixed(1)}%"></span></span>`
          );
        }
      }

      // 组装 NPC 帧
      for (const npc of latestNpcs) {
        const key = `npc:${npc.id}`;
        const prev = lastNpcPos.get(npc.id) ?? { x: npc.x, y: npc.y, yaw: 0 };
        const moved = Math.hypot(npc.x - prev.x, npc.y - prev.y) > 0.003;
        if (moved) {
          const pm = gridToMap(prev.x, prev.y, proj);
          const nm = gridToMap(npc.x, npc.y, proj);
          prev.yaw = mapVelocityToYaw(nm.mx - pm.mx, nm.my - pm.my, prev.yaw);
          prev.x = npc.x;
          prev.y = npc.y;
        }
        lastNpcPos.set(npc.id, prev);

        const pos = gridToMap(npc.x, npc.y, proj);
        const inView = isInView(pos.mx, pos.my);

        actorFrames.push({
          key,
          theme: 'npc',
          mx: pos.mx,
          my: pos.my,
          heightPx: npcHeight,
          flightLiftPx: 0,
          targetYaw: prev.yaw,
          action: moved ? 'walk' : 'idle',
          attackProgress: 0,
          hitFlash: false,
          inView,
        });

        if (inView) {
          const quote = now < npc.quoteUntil ? npc.lines[npc.quoteIdx] : '';
          const bubbleHtml = quote ? `<div class="actor-bubble">${quote}</div>` : '';
          upsertLabel(
            key,
            pos.mx,
            pos.my,
            npcHeight + 10,
            `${bubbleHtml}<span class="actor-name name-npc">${npc.name}</span>`
          );
        }
      }

      // 清理已消失实体的铭牌
      for (const [k, el] of labelNodes.entries()) {
        if (!activeLabels.has(k)) {
          el.remove();
          labelNodes.delete(k);
        }
      }

      // 更新全部 3D 角色
      worldActors.update(visualDt, timeSec, actorFrames);

      // 更新悬停可行走格
      if (hoverGrid && isTownWalkable(hoverGrid.gx, hoverGrid.gy)) {
        const hp = gridToMap(hoverGrid.gx, hoverGrid.gy, proj);
        hoverMesh.visible = true;
        hoverMesh.position.set(hp.mx - baseMapW * 0.5, baseMapH * 0.5 - hp.my, -860);
      } else {
        hoverMesh.visible = false;
      }

      // 渲染本帧动态地面/战斗特效（波纹、脚印、红圈预警、掉落光柱、刀光）
      clearDynamicFx();

      // 点击波纹
      effects.clickRipples = effects.clickRipples.filter((r) => now - r.startedAt < r.durationMs);
      for (const r of effects.clickRipples) {
        const p = (now - r.startedAt) / r.durationMs;
        const pos = gridToMap(r.wx, r.wy, proj);
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry((24 + p * 56), (12 + p * 28)),
          new THREE.MeshBasicMaterial({
            map: rippleTex,
            transparent: true,
            opacity: (1 - p) * 0.85,
            depthWrite: false,
          })
        );
        mesh.position.set(pos.mx - baseMapW * 0.5, baseMapH * 0.5 - pos.my, -850);
        dynamicFxGroup.add(mesh);
        pooledFxMeshes.push(mesh);
      }

      // 雪地脚印
      for (let i = footprints.length - 1; i >= 0; i--) {
        const fp = footprints[i];
        const age = now - fp.createdAt;
        if (age > 7000) {
          footprints.splice(i, 1);
          continue;
        }
        const alpha = (1 - age / 7000) * 0.34 * snowFactor;
        if (alpha <= 0.02) continue;
        const pos = gridToMap(fp.wx, fp.wy, proj);
        const mesh = new THREE.Mesh(
          new THREE.CircleGeometry(4.5, 8),
          new THREE.MeshBasicMaterial({
            color: 0x3b4d5c,
            transparent: true,
            opacity: alpha,
            depthWrite: false,
          })
        );
        mesh.scale.set(1.2, 0.65, 1);
        mesh.position.set(pos.mx - baseMapW * 0.5, baseMapH * 0.5 - pos.my, -855);
        dynamicFxGroup.add(mesh);
        pooledFxMeshes.push(mesh);
      }

      // BOSS 地面红圈预警
      effects.telegraphs = effects.telegraphs.filter((tg) => now - tg.startedAt < tg.durationMs + 320);
      for (const tg of effects.telegraphs) {
        const elapsed = now - tg.startedAt;
        const p = Math.max(0, Math.min(1, elapsed / tg.durationMs));
        const pos = gridToMap(tg.x, tg.y, proj);
        const w = tg.radiusTiles * proj.stepX * 2.2;
        const h = tg.radiusTiles * proj.stepY * 2.2;
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({
            map: telegraphTex,
            transparent: true,
            opacity: elapsed < tg.durationMs ? 0.55 + p * 0.35 : 0.4,
            depthWrite: false,
          })
        );
        mesh.position.set(pos.mx - baseMapW * 0.5, baseMapH * 0.5 - pos.my, -845);
        dynamicFxGroup.add(mesh);
        pooledFxMeshes.push(mesh);
      }

      // 地面品质掉落光柱
      for (const loot of lootRef.current) {
        const pos = gridToMap(loot.x, loot.y, proj);
        const rarity = RARITY_META[loot.item.rarity] ?? RARITY_META.common;
        const beam = new THREE.Mesh(
          new THREE.PlaneGeometry(18, 68),
          new THREE.MeshBasicMaterial({
            color: rarity.hex,
            transparent: true,
            opacity: 0.36 + Math.sin(timeSec * 4.5 + loot.id) * 0.12,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        beam.position.set(pos.mx - baseMapW * 0.5, baseMapH * 0.5 - pos.my + 34, pos.my * 0.5 + 10);
        dynamicFxGroup.add(beam);
        pooledFxMeshes.push(beam);
      }

      // 挥剑刀光弧面
      effects.slashes = effects.slashes.filter((s) => now - s.startedAt < s.durationMs);
      for (const sl of effects.slashes) {
        const p = (now - sl.startedAt) / sl.durationMs;
        const pos = gridToMap(sl.x, sl.y, proj);
        const angle = directionToIsoAngle(sl.direction, proj.stepX, proj.stepY);
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(92 + p * 26, 92 + p * 26),
          new THREE.MeshBasicMaterial({
            map: slashTex,
            color: new THREE.Color(sl.color || '#62f2c8'),
            transparent: true,
            opacity: (1 - p) * 0.92,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        mesh.rotation.z = -angle;
        mesh.position.set(
          pos.mx - baseMapW * 0.5 + Math.cos(angle) * 24,
          baseMapH * 0.5 - pos.my - Math.sin(angle) * 14 + 28,
          pos.my * 0.5 + 60
        );
        dynamicFxGroup.add(mesh);
        pooledFxMeshes.push(mesh);
      }

      // 万剑归宗飞剑弹道
      effects.projectiles = effects.projectiles.filter((pr) => now - pr.startedAt < pr.durationMs);
      for (const pr of effects.projectiles) {
        const p = Math.max(0, Math.min(1, (now - pr.startedAt) / pr.durationMs));
        const sp = gridToMap(pr.startX, pr.startY, proj);
        const tp = gridToMap(pr.targetX, pr.targetY, proj);
        const curMx = sp.mx + (tp.mx - sp.mx) * p;
        const curMy = sp.my + (tp.my - sp.my) * p - Math.sin(p * Math.PI) * (42 + pr.arcOffset * 0.3);
        const blade = new THREE.Mesh(
          new THREE.PlaneGeometry(12, 46),
          new THREE.MeshBasicMaterial({
            color: 0x8efce6,
            transparent: true,
            opacity: (1 - p * 0.4) * 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        blade.rotation.z = -Math.atan2(tp.my - sp.my, tp.mx - sp.mx) - Math.PI * 0.5;
        blade.position.set(curMx - baseMapW * 0.5, baseMapH * 0.5 - curMy + 24, curMy * 0.5 + 80);
        dynamicFxGroup.add(blade);
        pooledFxMeshes.push(blade);
      }

      // 伤害 / 经验飘字（高清 HTML 浮层）
      effects.floatingTexts = effects.floatingTexts.filter((ft) => now - ft.startedAt < ft.durationMs);
      const activeFloats = new Set<number>();
      for (const ft of effects.floatingTexts) {
        activeFloats.add(ft.id);
        let el = floatNodes.get(ft.id);
        if (!el) {
          el = document.createElement('div');
          el.className = 'three-float-text';
          el.textContent = ft.text;
          el.style.color = ft.color;
          overlay.appendChild(el);
          floatNodes.set(ft.id, el);
        }
        const p = (now - ft.startedAt) / ft.durationMs;
        const pos = gridToMap(ft.x, ft.y, proj);
        const { sx, sy } = mapToScreen(pos.mx, pos.my, vw, vh);
        el.style.opacity = String(Math.max(0, 1 - p));
        el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy - (64 + p * 44) * currentZoom)}px, 0) translate(-50%, -100%)`;
      }
      for (const [id, el] of floatNodes.entries()) {
        if (!activeFloats.has(id)) {
          el.remove();
          floatNodes.delete(id);
        }
      }

      // 3D 飘雪更新（紧贴相机中心）
      snowPoints.visible = snowFactor > 0.04;
      if (snowPoints.visible) {
        snowMat.opacity = 0.72 * snowFactor;
        snowMat.color.setHex(activeZone.ambientTone === 'tomb' ? 0xcff2ff : 0xf4f9ff);
        snowPoints.position.set(camera.position.x, camera.position.y, 0);
        const posAttr = snowGeo.attributes.position as THREE.BufferAttribute;
        const spanW = vw / currentZoom + 200;
        const spanH = vh / currentZoom + 200;
        for (let i = 0; i < SNOW_COUNT; i++) {
          const v = snowVelocities[i];
          let x = posAttr.getX(i) + (v.vx + Math.sin(timeSec * 1.4 + v.phase) * 14) * rawDt;
          let y = posAttr.getY(i) + v.vy * rawDt * (0.45 + 0.55 * snowFactor);
          if (y < -spanH * 0.5) {
            y = spanH * 0.5;
            x = (Math.random() - 0.5) * spanW;
          }
          if (x < -spanW * 0.5) x = spanW * 0.5;
          posAttr.setXY(i, x, y);
        }
        posAttr.needsUpdate = true;
      }

      // 受击/爆发闪屏层
      if (flashRef.current) {
        flashRef.current.style.opacity = feelStep.flashAlpha > 0.01 ? String(feelStep.flashAlpha) : '0';
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      destroyed = true;
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);

      clearDynamicFx();
      worldActors.destroy();
      for (const el of labelNodes.values()) el.remove();
      for (const el of floatNodes.values()) el.remove();
      labelNodes.clear();
      floatNodes.clear();

      for (const tex of zoneTextures.values()) tex.dispose();
      glowTex.dispose();
      rippleTex.dispose();
      telegraphTex.dispose();
      slashTex.dispose();
      snowGeo.dispose();
      snowMat.dispose();
      hoverShape.dispose();
      renderer.dispose();
    };
  }, [effectsRef]);

  return (
    <div className="pixi-stage-host three-single-stage">
      <div ref={hostRef} className="three-canvas-host" />
      <div ref={overlayRef} className="three-label-overlay" />
      <div ref={flashRef} className="three-flash-overlay" />
    </div>
  );
}
