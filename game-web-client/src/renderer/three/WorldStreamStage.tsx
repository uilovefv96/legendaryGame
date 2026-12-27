import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { StreetPoint } from '../../state/streetNavigation';
import { rehearsal, swordsman as qingshanSpec } from '../../data/qingshan';
import { applyIndependentLightTint, computeActorLightTint } from './courtCrowd';
import { rehearsalGait } from './courtHero';
import { MAX_COURT_ACTORS, sampleLightFromBuffer } from './courtLayers';
import {
  getGraphicsQualityProfile,
  GRAPHICS_QUALITY_ORDER,
  type GraphicsQualityPresetId,
} from './graphicsQuality';
import type { Swordsman } from './qingshan';
import { mapVelocityToYaw } from './ThreeActorLayer';
import { createSlantedShadowTexture } from './ThreeWorldActors';
import { applyWuxiaPose, createWuxiaRig, type ActorRigTheme, type WuxiaRig } from './wuxiaRig';
import {
  DEFAULT_WIND_CONFIG,
  type WindFieldConfig,
  type WindQualityMode,
} from './windField';
import {
  computeTimeOfDayLighting,
  createWorldAtmosphereLayer,
  sampleLanternWarmth,
  TIME_OF_DAY_TARGETS,
  type WorldTimeOfDay,
} from './worldAtmosphere';
import {
  CHUNK_LOD_PIXELS,
  WorldChunkStreamCache,
  worldPointToChunk,
  type ChunkCoord,
  type ChunkLod,
  type ChunkStreamStats,
} from './worldChunkManager';
import {
  createDefaultWorldManifest,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
  type WorldA01ArtRevision,
  type WorldChunkManifestEntry,
  type WorldStreamManifest,
  type WorldZoneBiome,
} from './worldManifest';
import '../../styles/court.css';

/**
 * 程序化生成 512 / 1024 / 2048 档位无缝分块纹理（作为 B01 烘图合入前的可交互流式占位块）。
 * 严格使用 ClampToEdgeWrapping 与无缝周期网格，保证相邻 1024 块拼接处零黑线、零跳位。
 */
function createProceduralChunkTexture(
  entry: WorldChunkManifestEntry,
  coord: ChunkCoord,
  lod: ChunkLod,
  showGrid: boolean
): THREE.CanvasTexture {
  const px = Math.min(1024, CHUNK_LOD_PIXELS[lod]);
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;

  const baseFill: Record<WorldZoneBiome, string> = {
    'city-gate': '#59554d',
    'official-road': '#5c584e',
    'bamboo-stream': '#3e4e47',
    'wild-woods': '#464d42',
  };
  ctx.fillStyle = baseFill[entry.biome];
  ctx.fillRect(0, 0, px, px);

  const step = px / 16;
  ctx.strokeStyle = entry.biome === 'city-gate' ? 'rgba(32, 30, 26, 0.34)' : 'rgba(28, 34, 30, 0.24)';
  ctx.lineWidth = Math.max(1, px / 512);
  for (let i = -16; i <= 32; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step + px, px);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step - px, px);
    ctx.stroke();
  }

  // 贯通城郊官道
  ctx.save();
  ctx.strokeStyle = entry.biome === 'city-gate' ? 'rgba(128, 122, 108, 0.55)' : 'rgba(116, 106, 88, 0.48)';
  ctx.lineWidth = px * 0.22;
  ctx.beginPath();
  ctx.moveTo(-px * 0.1, -px * 0.1);
  ctx.lineTo(px * 1.1, px * 1.1);
  ctx.stroke();
  ctx.restore();

  // B01 竹溪石桥：与 worldManifest 中的深水区阻挡和石桥通道 1:1 对齐
  if (entry.biome === 'bamboo-stream') {
    ctx.fillStyle = 'rgba(28, 66, 74, 0.78)';
    ctx.fillRect(0, px * 0.44, px, px * 0.24);
    if (coord.col === 1 && coord.row === 1) {
      // 青石桥面（对应 x ∈ [1410, 1660] -> 块内 [386, 636]）
      ctx.fillStyle = '#857f74';
      ctx.fillRect(px * 0.377, px * 0.36, px * 0.244, px * 0.38);
      ctx.strokeStyle = '#3d3932';
      ctx.lineWidth = Math.max(2, px / 256);
      ctx.strokeRect(px * 0.377, px * 0.36, px * 0.244, px * 0.38);
    }
  }

  if (showGrid) {
    ctx.strokeStyle = 'rgba(243, 198, 105, 0.65)';
    ctx.lineWidth = Math.max(2, px / 256);
    ctx.strokeRect(1, 1, px - 2, px - 2);
    ctx.fillStyle = 'rgba(24, 20, 16, 0.75)';
    ctx.fillRect(16, 16, 300, 44);
    ctx.fillStyle = '#f5dfae';
    ctx.font = `bold ${Math.max(14, px / 36)}px Consolas, monospace`;
    ctx.fillText(`${coord.key} · ${entry.title} (${CHUNK_LOD_PIXELS[lod]}px)`, 26, 44);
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

interface ChunkMeshResource {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  texture: THREE.Texture;
}

interface RoamingNpc {
  anchor: THREE.Group;
  rig: WuxiaRig;
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  pos: StreetPoint;
  waypoints: StreetPoint[];
  wpIndex: number;
  path: StreetPoint[];
  yaw: number;
  walkPhase: number;
  idlePhase: number;
  light: number;
  speed: number;
}

/**
 * 大世界 1024 标准块流式无缝漫游舞台（三大底座合龙版）：
 * - 直接消费地图编辑器 P0 导出的同源 ClientMapExport 与跨块清单；
 * - 真实 A01 分层图（scene + height + light）与城郊/竹溪 1024 标准块混挂，多角色前景遮挡与独立受光无缝生效；
 * - 支持跨块多边形避障寻路、WASD 防穿墙、LRU 纹理回收、LOD 精度切换与暮色天光。
 */
export function WorldStreamStage() {
  const a01Art: WorldA01ArtRevision = useMemo(() => {
    if (!import.meta.env.DEV) return 'props';
    return new URLSearchParams(location.search).get('a01') === 'props' ? 'props' : 'v2';
  }, []);
  const manifest = useMemo<WorldStreamManifest>(() => createDefaultWorldManifest({ a01Art }), [a01Art]);
  const router = useMemo(() => createWorldRouter(manifest), [manifest]);
  const a01NavVersion = manifest.navVersions.A01 ?? '';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [quality, setQuality] = useState<GraphicsQualityPresetId>('high');
  const [lod, setLod] = useState<ChunkLod>('standard');
  const [showGrid, setShowGrid] = useState(true);
  const [timeOfDay, setTimeOfDay] = useState<WorldTimeOfDay>('day');
  const [windMode, setWindMode] = useState<'gust' | 'paused' | 'off'>('gust');
  const [cruise, setCruise] = useState(false);
  const [zoomPreset, setZoomPreset] = useState<0.8 | 1 | 1.3>(1);
  const [blockedHint, setBlockedHint] = useState('');
  const [heroModelLabel, setHeroModelLabel] = useState(import.meta.env.DEV ? '加载青衫剑客 V5…' : '默认剑客');
  const [perf, setPerf] = useState({ fps: 60, frameMs: 16.7, drawCalls: 0, triangles: 0 });
  const [stats, setStats] = useState<ChunkStreamStats>({
    lod: 'standard',
    lodPixels: 1024,
    visibleCount: 0,
    cachedCount: 0,
    totalLoaded: 0,
    totalEvicted: 0,
    activeKeys: [],
  });
  const [currentZone, setCurrentZone] = useState(a01Art === 'v2' ? 'A01 · 古城门 V2' : 'A01 · 古城门主街');

  const qualityRef = useRef<GraphicsQualityPresetId>(quality);
  const lodRef = useRef<ChunkLod>(lod);
  const showGridRef = useRef(showGrid);
  const timeOfDayRef = useRef<WorldTimeOfDay>(timeOfDay);
  const windModeRef = useRef<'gust' | 'paused' | 'off'>(windMode);
  const cruiseRef = useRef(cruise);
  const zoomRef = useRef(zoomPreset);
  const teleportRef = useRef<(x: number, y: number) => void>(() => {});
  const routeToRef = useRef<(x: number, y: number) => void>(() => {});
  const heroActionRef = useRef<(attack: boolean) => void>(() => {});

  qualityRef.current = quality;
  lodRef.current = lod;
  showGridRef.current = showGrid;
  timeOfDayRef.current = timeOfDay;
  windModeRef.current = windMode;
  cruiseRef.current = cruise;
  zoomRef.current = zoomPreset;

  const applyQualityPreset = (next: GraphicsQualityPresetId) => {
    setQuality(next);
    setLod(getGraphicsQualityProfile(next).chunkLod);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const worldW = manifest.grid.cols * manifest.grid.chunkSize;
    const worldH = manifest.grid.rows * manifest.grid.chunkSize;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x161816);

    const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
    sun.position.set(-320, 560, 420);
    const sky = new THREE.HemisphereLight(0xd9e8f5, 0x4d584e, 1.35);
    scene.add(sun, sky);

    const chunkGroup = new THREE.Group();
    scene.add(chunkGroup);

    // 阶段 2 古风动态氛围层（竹溪流动水波 Shader + A01 酒旗/B01 竹木芦苇行波风动 + 夜间灯笼暖光晕）
    const atmosphere = createWorldAtmosphereLayer(manifest.lanterns, manifest.windZones);
    scene.add(atmosphere.group);
    let appliedQuality: GraphicsQualityPresetId = qualityRef.current;

    const chunkGeo = new THREE.PlaneGeometry(manifest.grid.chunkSize, manifest.grid.chunkSize);
    const cache = new WorldChunkStreamCache<ChunkMeshResource>(manifest.grid, lodRef.current);
    let appliedGridFlag = showGridRef.current;

    // 加载已挂载真实分层图（A01）的底图、高度遮挡图与光照参考图
    const a01Chunk = manifest.chunks['c0_r0'];
    const a01W = a01Chunk?.sourceWidth ?? 1720;
    const a01H = a01Chunk?.sourceHeight ?? 720;
    const a01OffX = a01Chunk?.sourceOffsetX ?? 0;
    const a01OffY = a01Chunk?.sourceOffsetY ?? 120;
    const a01Rise = a01Chunk?.heightRisePx ?? 480;

    let a01LightData: ImageData | null = null;
    const texLoader = new THREE.TextureLoader();
    const a01Feet = Array.from({ length: MAX_COURT_ACTORS }, () => new THREE.Vector2(-9999, -9999));

    const a01SceneTex = a01Chunk?.sceneUrl ? texLoader.load(a01Chunk.sceneUrl) : null;
    if (a01SceneTex) a01SceneTex.colorSpace = THREE.SRGBColorSpace;

    const a01HeightTex = a01Chunk?.heightUrl ? texLoader.load(a01Chunk.heightUrl) : null;
    if (a01HeightTex) {
      a01HeightTex.generateMipmaps = false;
      a01HeightTex.minFilter = THREE.LinearFilter;
    }

    const a01LightTex = a01Chunk?.lightUrl
      ? texLoader.load(a01Chunk.lightUrl, (tex) => {
          const img = tex.image as HTMLImageElement;
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const ctx = c.getContext('2d')!;
          ctx.drawImage(img, 0, 0);
          a01LightData = ctx.getImageData(0, 0, img.width, img.height);
        })
      : null;

    // A01 真实底图与多角色前景遮挡叠层（挂在大世界空间对应位置，人物跨入 A01 自动生效真实遮挡）
    const a01Geo = new THREE.PlaneGeometry(a01W, a01H);
    const a01BackMat = a01SceneTex
      ? new THREE.MeshBasicMaterial({ map: a01SceneTex, depthWrite: true })
      : null;
    const a01BackMesh = a01BackMat ? new THREE.Mesh(a01Geo, a01BackMat) : null;
    if (a01BackMesh) {
      a01BackMesh.position.set(a01OffX + a01W / 2, -(a01OffY + a01H / 2), -200);
      scene.add(a01BackMesh);
    }

    const a01FrontUniforms = {
      colorMap: { value: a01SceneTex },
      heightMap: { value: a01HeightTex },
      size: { value: new THREE.Vector2(a01W, a01H) },
      feet: { value: a01Feet },
      footCount: { value: 0 },
      rise: { value: a01Rise },
      stature: { value: 72 },
    };
    const a01FrontMat =
      a01SceneTex && a01HeightTex
        ? new THREE.ShaderMaterial({
            uniforms: a01FrontUniforms,
            transparent: true,
            depthWrite: false,
            defines: { MAX_ACTORS: MAX_COURT_ACTORS },
            vertexShader: `varying vec2 tex;
              void main(){tex=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
            fragmentShader: `varying vec2 tex;
              uniform sampler2D colorMap,heightMap;
              uniform vec2 size;
              uniform vec2 feet[MAX_ACTORS];
              uniform int footCount;
              uniform float rise,stature;
              void main(){
                vec2 pixelPos = vec2(tex.x, 1. - tex.y) * size;
                float fade = 0.;
                bool occluded = false;
                float lift = -1.;
                for (int i = 0; i < MAX_ACTORS; i++) {
                  if (i >= footCount) break;
                  vec2 delta = (pixelPos - feet[i]) / stature;
                  float radius = length((delta + vec2(0., .42)) / vec2(1.15, 1.32));
                  if (radius < 1.6) {
                    if (lift < 0.) lift = texture2D(heightMap, tex).r * rise;
                    if (lift > 3. && delta.y * stature + lift > 1.5) {
                      occluded = true;
                      float actorFade = (1. - smoothstep(.45, 1., radius)) * smoothstep(.48, 1.25, lift / stature);
                      fade = max(fade, actorFade);
                    }
                  }
                }
                if (!occluded) discard;
                gl_FragColor = vec4(texture2D(colorMap, tex).rgb, 1. - fade * .48);
                #include <colorspace_fragment>
              }`,
          })
        : null;
    const a01FrontMesh = a01FrontMat ? new THREE.Mesh(a01Geo, a01FrontMat) : null;
    if (a01FrontMesh) {
      a01FrontMesh.position.set(a01OffX + a01W / 2, -(a01OffY + a01H / 2), 600);
      a01FrontMesh.renderOrder = 1000;
      scene.add(a01FrontMesh);
    }

    /** 按大世界任意脚点独立采样光照（A01 区域读真实 light.png，城郊/竹溪平滑过渡自然日光）。 */
    const sampleWorldLight = (wx: number, wy: number): number => {
      if (
        a01LightData &&
        wx >= a01OffX &&
        wx <= a01OffX + a01W &&
        wy >= a01OffY &&
        wy <= a01OffY + a01H
      ) {
        return sampleLightFromBuffer(
          a01LightData.data,
          a01LightData.width,
          a01LightData.height,
          wx - a01OffX,
          wy - a01OffY,
          a01W,
          a01H
        );
      }
      return 0.88;
    };

    const loadChunk = (coord: ChunkCoord, targetLod: ChunkLod): ChunkMeshResource => {
      const entry = manifest.chunks[coord.key];
      const texture = createProceduralChunkTexture(entry, coord, targetLod, showGridRef.current);
      const mat = new THREE.MeshBasicMaterial({ map: texture, depthWrite: true });
      const mesh = new THREE.Mesh(chunkGeo, mat);
      mesh.position.set(
        coord.col * manifest.grid.chunkSize + manifest.grid.chunkSize / 2,
        -(coord.row * manifest.grid.chunkSize + manifest.grid.chunkSize / 2),
        -400
      );
      chunkGroup.add(mesh);
      return { mesh, texture };
    };

    const disposeChunk = (res: ChunkMeshResource) => {
      chunkGroup.remove(res.mesh);
      res.mesh.material.dispose();
      res.texture.dispose();
    };

    // 主角与 2 名跨块巡逻 NPC（均独立受光 + 参与 A01 多角色前景遮挡）
    const shadowTex = createSlantedShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(46, 32);

    const createActorNode = (theme: ActorRigTheme) => {
      const anchor = new THREE.Group();
      const rig = createWuxiaRig(theme);
      rig.root.scale.setScalar(72 / 1.85);
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.set(-Math.PI / 2, 0, -0.38);
      shadow.position.set(10, 0.5, 8);
      anchor.add(shadow, rig.root);
      scene.add(anchor);
      return { anchor, rig, shadow };
    };

    const hero = createActorNode('hero');
    // 开发态动态接入青衫剑客 V5 写实模型（生产包死代码消除，失败时自动保留默认剑客模型）。
    let qingshanHero: Swordsman | null = null;
    let qingshanDisposed = false;
    let qingshanDrawn = false;
    let qingshanAction: 'Draw' | 'Sheathe' | 'Attack' | undefined;
    let qingshanQueued = false;
    let qingshanElapsed = 0;
    let qingshanCycle = 0;
    let qingshanSeconds = 0;
    const qingshanGait = rehearsalGait();
    const qingshanHolder = new THREE.Group();
    qingshanHolder.rotation.x = Math.PI / 4;
    qingshanHolder.scale.setScalar(57.6);
    hero.anchor.add(qingshanHolder);

    if (import.meta.env.DEV) {
      void import('./qingshan')
        .then((m) => m.loadSwordsman('hero', 'v5'))
        .then((instance) => {
          if (qingshanDisposed) {
            instance.destroy();
            return;
          }
          qingshanHero = instance;
          qingshanHolder.add(instance.root);
          hero.rig.root.visible = false;
          setHeroModelLabel('青衫剑客 V5');
          canvas.dataset.hero = 'qingshan-v5';
        })
        .catch(() => {
          if (!qingshanDisposed) {
            setHeroModelLabel('默认剑客');
            canvas.dataset.hero = 'fallback';
          }
        });
    } else {
      canvas.dataset.hero = 'fallback';
    }
    canvas.dataset.a01Art = a01Art;

    heroActionRef.current = (attack: boolean) => {
      if (!qingshanHero || qingshanAction) return;
      heroPath = [];
      qingshanQueued = attack && !qingshanDrawn;
      qingshanAction = !qingshanDrawn ? 'Draw' : attack ? 'Attack' : 'Sheathe';
      qingshanElapsed = 0;
    };
    const npcs: RoamingNpc[] = [
      {
        ...createActorNode('enemy'),
        pos: { x: 860, y: 480 },
        waypoints: [
          { x: 860, y: 480 },
          { x: 1180, y: 860 },
        ],
        wpIndex: 0,
        path: [],
        yaw: 0.5,
        walkPhase: 0,
        idlePhase: 0,
        light: 1,
        speed: 140,
      },
      {
        ...createActorNode('ally'),
        pos: { x: 1535, y: 1320 },
        waypoints: [
          { x: 1535, y: 1320 },
          { x: 1535, y: 1840 },
        ],
        wpIndex: 0,
        path: [],
        yaw: 0.2,
        walkPhase: 0,
        idlePhase: 1.2,
        light: 1,
        speed: 160,
      },
    ];

    // 轻量化微风飘尘粒子（按四档画质 drawRange 动态调节粒子密度）
    const maxMotes = 72;
    const motePos = new Float32Array(maxMotes * 3);
    for (let i = 0; i < maxMotes; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 1400;
      motePos[i * 3 + 1] = (Math.random() - 0.5) * 900;
      motePos[i * 3 + 2] = 120 + Math.random() * 140;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setDrawRange(0, getGraphicsQualityProfile(qualityRef.current).moteCount);
    const moteMat = new THREE.PointsMaterial({ color: 0xe9dec4, size: 4, transparent: true, opacity: 0.45 });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    const camera = new THREE.OrthographicCamera(-640, 640, 360, -360, -2000, 2000);
    camera.position.z = 1200;

    let viewW = 1280;
    let viewH = 720;
    const resize = () => {
      viewW = canvas.clientWidth || 1280;
      viewH = canvas.clientHeight || 720;
      renderer.setSize(viewW, viewH, false);
      camera.left = -viewW / 2;
      camera.right = viewW / 2;
      camera.top = viewH / 2;
      camera.bottom = -viewH / 2;
      camera.updateProjectionMatrix();
    };
    resize();

    let px = 860;
    let py = 480;
    let heroPath: StreetPoint[] = [];
    let yaw = 0.6;
    let walkPhase = 0;
    let idlePhase = 0;
    let heroLight = 1;
    let timePhase = TIME_OF_DAY_TARGETS[timeOfDayRef.current];
    let elapsedSec = 0;
    let windTimeSec = 0;
    let frameCount = 0;
    let perfWindowStart = performance.now();
    const keys = new Set<string>();

    const planHeroRoute = (destX: number, destY: number) => {
      const clamped: StreetPoint = {
        x: THREE.MathUtils.clamp(destX, 64, worldW - 64),
        y: THREE.MathUtils.clamp(destY, 64, worldH - 64),
      };
      const nextPath = router({ x: px, y: py }, clamped);
      if (nextPath.length > 0) {
        heroPath = nextPath;
        setBlockedHint('');
      } else {
        setBlockedHint('目标点落在阻挡区/深水区或不可达');
      }
    };

    teleportRef.current = (nx: number, ny: number) => {
      px = THREE.MathUtils.clamp(nx, 64, worldW - 64);
      py = THREE.MathUtils.clamp(ny, 64, worldH - 64);
      heroPath = [];
      setBlockedHint('');
    };
    routeToRef.current = (nx: number, ny: number) => {
      if (cruiseRef.current) setCruise(false);
      planHeroRoute(nx, ny);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code.startsWith('Shift')) keys.add(e.code);
      if (e.code === 'KeyF' && !e.repeat) heroActionRef.current(false);
      if (e.code === 'KeyJ' && !e.repeat) heroActionRef.current(true);
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        keys.add(e.code);
        heroPath = [];
        setBlockedHint('');
        if (cruiseRef.current) setCruise(false);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onClick = (e: MouseEvent) => {
      const wx = camera.position.x + (e.offsetX - viewW / 2) / camera.zoom;
      const wy = -camera.position.y + (e.offsetY - viewH / 2) / camera.zoom;
      if (cruiseRef.current) setCruise(false);
      planHeroRoute(wx, wy);
    };

    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    canvas.addEventListener('click', onClick);

    let raf = 0;
    let last = performance.now();
    let lastStatsReport = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsedSec += dt;
      if (windModeRef.current === 'gust') windTimeSec += dt;
      frameCount++;

      const activeProfile = getGraphicsQualityProfile(qualityRef.current);
      if (appliedQuality !== qualityRef.current) {
        appliedQuality = qualityRef.current;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activeProfile.maxPixelRatio));
        moteGeo.setDrawRange(0, activeProfile.moteCount);
      }

      if (cache.currentLod !== lodRef.current) {
        cache.setLod(lodRef.current, disposeChunk);
      }
      if (appliedGridFlag !== showGridRef.current) {
        appliedGridFlag = showGridRef.current;
        cache.clear(disposeChunk);
      }

      const targetTimePhase = TIME_OF_DAY_TARGETS[timeOfDayRef.current];
      timePhase += (targetTimePhase - timePhase) * (1 - Math.exp(-dt * 3.8));
      const todLighting = computeTimeOfDayLighting(timePhase);

      const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || cruiseRef.current;
      const speed = running ? 420 : 250;
      let vx = 0;
      let vy = 0;
      if (keys.has('KeyD') || keys.has('ArrowRight')) vx += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) vx -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) vy += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) vy -= 1;

      const prevX = px;
      const prevY = py;
      if (!qingshanAction && (vx !== 0 || vy !== 0)) {
        const len = Math.hypot(vx, vy);
        const stepX = (vx / len) * speed * dt;
        const stepY = (vy / len) * speed * dt;
        const cur: StreetPoint = { x: px, y: py };
        const candidates: StreetPoint[] = [
          { x: px + stepX, y: py + stepY },
          { x: px + stepX, y: py },
          { x: px, y: py + stepY },
        ];
        const valid = candidates.find((c) => isWorldPointWalkable(manifest, c) && isWorldSegmentClear(manifest, cur, c));
        if (valid) {
          px = valid.x;
          py = valid.y;
        }
      } else if (!qingshanAction) {
        if (cruiseRef.current && heroPath.length === 0) {
          const dest = px < 2200 ? { x: 3520, y: 2580 } : { x: 860, y: 480 };
          heroPath = router({ x: px, y: py }, dest);
        }
        if (heroPath.length > 0) {
          const next = heroPath[0];
          const dx = next.x - px;
          const dy = next.y - py;
          const dist = Math.hypot(dx, dy);
          const step = speed * dt;
          if (dist <= step) {
            px = next.x;
            py = next.y;
            heroPath.shift();
          } else {
            vx = dx / dist;
            vy = dy / dist;
            px += vx * step;
            py += vy * step;
          }
        }
      }

      const moveDistPx = Math.hypot(px - prevX, py - prevY);
      const moving = moveDistPx > 0.05;
      if (moving) {
        yaw = mapVelocityToYaw(px - prevX, (py - prevY) * Math.SQRT2, yaw);
        walkPhase += dt * (running ? 10.5 : 8.4);
      } else {
        idlePhase += dt * 2.2;
      }

      const blend = 1 - Math.exp(-dt * 9);
      const heroTargetLight = Math.min(
        1,
        sampleWorldLight(px, py) * (0.48 + 0.52 * (1 - timePhase * 0.35)) +
          sampleLanternWarmth(px, py, manifest.lanterns, activeProfile.enableLanternGlow ? todLighting.lanternFactor : 0)
      );
      heroLight += (heroTargetLight - heroLight) * blend;
      hero.anchor.position.set(px, -py, 20 + py * 0.01);
      if (qingshanHero) {
        qingshanSeconds += dt;
        const delta = yaw - qingshanHero.root.rotation.y;
        const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
        const follow = 1 - Math.exp(-dt * rehearsal.turnRate);
        qingshanHero.root.rotation.y += turn * follow;
        qingshanGait.advance(dt, moving, running);
        const meters = moveDistPx / 57.6;
        const stepMeters = THREE.MathUtils.lerp(qingshanSpec.cycle.Walk, qingshanSpec.cycle.Run, qingshanGait.runWeight);
        qingshanCycle = (qingshanCycle + meters / stepMeters) % 1;
        qingshanHero.root.rotation.order = 'YXZ';
        qingshanHero.root.rotation.z +=
          (-Math.sin(turn) * qingshanGait.stride * rehearsal.lean - qingshanHero.root.rotation.z) * follow;
        const gait = running ? 'Run' : 'Walk';
        if (qingshanAction && qingshanGait.stride > 0) {
          qingshanHero.sample(
            gait,
            qingshanCycle,
            qingshanDrawn,
            qingshanGait.stride,
            (qingshanSeconds / qingshanHero.duration('Idle')) % 1,
            qingshanGait.runWeight
          );
        } else if (qingshanAction) {
          qingshanElapsed += dt;
          const phase = Math.min(1, qingshanElapsed / qingshanHero.duration(qingshanAction));
          qingshanHero.sample(qingshanAction, phase);
          if (phase === 1) {
            qingshanDrawn = qingshanAction !== 'Sheathe';
            qingshanAction = qingshanQueued ? 'Attack' : undefined;
            qingshanQueued = false;
            qingshanElapsed = 0;
          }
        } else {
          qingshanHero.sample(
            gait,
            qingshanCycle,
            qingshanDrawn,
            qingshanGait.stride,
            (qingshanSeconds / qingshanHero.duration('Idle')) % 1,
            qingshanGait.runWeight
          );
        }
        applyIndependentLightTint(qingshanHero.root, heroLight);
      } else {
        hero.rig.root.rotation.y = yaw;
        applyWuxiaPose(hero.rig, moving ? 'walk' : 'idle', moving ? walkPhase : idlePhase);
        applyIndependentLightTint(hero.rig.root, heroLight);
      }
      hero.shadow.material.opacity = computeActorLightTint(heroLight).shadowOpacity;

      // 更新跨块巡逻 NPC（各自独立受光 + 收集脚点参与 A01 前景遮挡）
      const activeFeet: Array<{ x: number; y: number }> = [{ x: px, y: py }];
      for (const npc of npcs) {
        if (npc.path.length === 0) {
          npc.wpIndex = (npc.wpIndex + 1) % npc.waypoints.length;
          npc.path = router(npc.pos, npc.waypoints[npc.wpIndex]);
        }
        let nvx = 0;
        let nvy = 0;
        if (npc.path.length > 0) {
          const dest = npc.path[0];
          const dx = dest.x - npc.pos.x;
          const dy = dest.y - npc.pos.y;
          const dist = Math.hypot(dx, dy);
          const step = npc.speed * dt;
          if (dist <= step) {
            npc.pos = { ...dest };
            npc.path.shift();
          } else {
            nvx = dx / dist;
            nvy = dy / dist;
            npc.pos.x += nvx * step;
            npc.pos.y += nvy * step;
          }
        }
        const nMoving = Math.hypot(nvx, nvy) > 0.01;
        if (nMoving) {
          npc.yaw = mapVelocityToYaw(nvx, nvy, npc.yaw);
          npc.walkPhase += dt * 7.2;
        } else {
          npc.idlePhase += dt * 2.0;
        }
        npc.light += (sampleWorldLight(npc.pos.x, npc.pos.y) - npc.light) * blend;
        npc.anchor.position.set(npc.pos.x, -npc.pos.y, 20 + npc.pos.y * 0.01);
        npc.rig.root.rotation.y = npc.yaw;
        applyWuxiaPose(npc.rig, nMoving ? 'walk' : 'idle', nMoving ? npc.walkPhase : npc.idlePhase);
        applyIndependentLightTint(npc.rig.root, npc.light);
        npc.shadow.material.opacity = computeActorLightTint(npc.light).shadowOpacity;
        activeFeet.push({ x: npc.pos.x, y: npc.pos.y });
      }

      // 将所有在 A01 真实分层范围内的角色脚点喂给多角色前景遮挡 Shader
      let a01FootCount = 0;
      for (const f of activeFeet) {
        if (a01FootCount >= MAX_COURT_ACTORS) break;
        if (f.x >= a01OffX - 120 && f.x <= a01OffX + a01W + 120 && f.y >= a01OffY - 120 && f.y <= a01OffY + a01H + 120) {
          a01Feet[a01FootCount].set(f.x - a01OffX, f.y - a01OffY);
          a01FootCount++;
        }
      }
      a01FrontUniforms.footCount.value = a01FootCount;

      camera.zoom = zoomRef.current;
      camera.updateProjectionMatrix();
      const halfW = viewW / 2 / camera.zoom;
      const halfH = viewH / 2 / camera.zoom;
      const camX = THREE.MathUtils.clamp(px, Math.min(halfW, worldW / 2), Math.max(halfW, worldW - halfW));
      const camY = THREE.MathUtils.clamp(py, Math.min(halfH, worldH / 2), Math.max(halfH, worldH - halfH));
      camera.position.x = camX;
      camera.position.y = -camY;

      const nextStats = cache.syncViewport(
        {
          minX: camX - halfW,
          maxX: camX + halfW,
          minY: camY - halfH,
          maxY: camY + halfH,
        },
        loadChunk,
        (res, visible) => {
          res.mesh.visible = visible;
        },
        disposeChunk
      );

      sun.color.setRGB(todLighting.sunColor[0], todLighting.sunColor[1], todLighting.sunColor[2]);
      sun.intensity = todLighting.sunIntensity;
      sky.intensity = todLighting.skyIntensity;
      if (a01BackMat) {
        a01BackMat.color.setRGB(todLighting.ambientTint[0], todLighting.ambientTint[1], todLighting.ambientTint[2]);
      }
      const windQuality: WindQualityMode =
        windModeRef.current === 'off' || !activeProfile.enableWindSway
          ? 'off'
          : qualityRef.current === 'medium'
            ? 'reduced'
            : 'full';
      const windConfig: WindFieldConfig = {
        ...DEFAULT_WIND_CONFIG,
        enabled: windModeRef.current !== 'off',
        quality: windQuality,
      };
      atmosphere.update(elapsedSec, windTimeSec, todLighting, {
        water: activeProfile.enableWaterShader,
        lantern: activeProfile.enableLanternGlow,
        windConfig,
      });

      motes.position.set(camX, -camY, 0);
      const posAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < activeProfile.moteCount; i++) {
        let mx = posAttr.getX(i) + dt * (28 + (i % 5) * 6);
        let my = posAttr.getY(i) - dt * (14 + (i % 3) * 4);
        if (mx > 700) mx = -700;
        if (my < -450) my = 450;
        posAttr.setXY(i, mx, my);
      }
      posAttr.needsUpdate = true;

      renderer.render(scene, camera);

      if (now - lastStatsReport > 220) {
        const elapsedMs = Math.max(1, now - perfWindowStart);
        const fps = Math.round((frameCount * 1000) / elapsedMs);
        const frameMs = Number((elapsedMs / Math.max(1, frameCount)).toFixed(1));
        frameCount = 0;
        perfWindowStart = now;
        lastStatsReport = now;
        const cur = worldPointToChunk(px, py, manifest.grid.chunkSize);
        const entry = manifest.chunks[cur.key];
        setCurrentZone(`${entry?.title ?? cur.key} (${cur.key})`);
        setStats(nextStats);
        setPerf({
          fps,
          frameMs,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
        });
        canvas.dataset.visibleChunks = String(nextStats.visibleCount);
        canvas.dataset.cachedChunks = String(nextStats.cachedCount);
        canvas.dataset.evictedChunks = String(nextStats.totalEvicted);
        canvas.dataset.activeChunk = cur.key;
        canvas.dataset.navVersion = a01NavVersion;
        canvas.dataset.quality = qualityRef.current;
        canvas.dataset.timeOfDay = timeOfDayRef.current;
        canvas.dataset.windMode = windModeRef.current;
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      qingshanDisposed = true;
      qingshanHero?.destroy();
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('click', onClick);
      cache.clear(disposeChunk);
      atmosphere.dispose();
      a01SceneTex?.dispose();
      a01HeightTex?.dispose();
      a01LightTex?.dispose();
      a01Geo.dispose();
      a01BackMat?.dispose();
      a01FrontMat?.dispose();
      chunkGeo.dispose();
      shadowGeo.dispose();
      shadowTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      renderer.dispose();
    };
  }, [a01Art, a01NavVersion, manifest, router]);

  return (
    <main className="court">
      <canvas ref={canvasRef} aria-label="大世界分块流式漫游" />
      <header>
        大世界 1024 分块流式引擎
        <a href="?preview=a01&art=props&hero=qingshan&rev=v5&v02=1">古城门 V2 · V5 双人明暗</a>
        {import.meta.env.DEV && <a href="?editor=map">地图编辑器</a>}
        {import.meta.env.DEV && <a href="?preview=asset-lab&rev=v5&focus=run">角色工作台</a>}
        <small>
          {' '}
          · {heroModelLabel} · {currentZone} · 可见 {stats.visibleCount} / 缓存 {stats.cachedCount} / 淘汰{' '}
          {stats.totalEvicted}
          {import.meta.env.DEV &&
            ` · ${perf.fps} FPS (${perf.frameMs}ms) · DC ${perf.drawCalls} · Tri ${perf.triangles}`}{' '}
          · 导航 {a01NavVersion}
        </small>
      </header>
      <nav aria-label="大世界流式控制">
        <div role="status">
          {blockedHint ||
            `画质 ${getGraphicsQualityProfile(quality).label} (${stats.lodPixels}px) · Shift 疾跑 / F 拔收 / J 演武 · 点击地面跨块避障寻路`}
        </div>
        <button aria-pressed={cruise} onClick={() => setCruise((v) => !v)}>
          {cruise ? '停止跨块巡游' : '斜向跨块巡游'}
        </button>
        <button onClick={() => teleportRef.current(860, 480)}>城门区 (c0_r0)</button>
        <button onClick={() => routeToRef.current(1535, 1580)}>寻路至石桥 (c1_r1)</button>
        <button onClick={() => teleportRef.current(3520, 2580)}>远郊练级 (c3_r2)</button>
        {import.meta.env.DEV && <button onClick={() => heroActionRef.current(false)}>拔收 · F</button>}
        {import.meta.env.DEV && <button onClick={() => heroActionRef.current(true)}>演武 · J</button>}
        {GRAPHICS_QUALITY_ORDER.map((q) => (
          <button key={q} aria-pressed={quality === q} onClick={() => applyQualityPreset(q)}>
            {getGraphicsQualityProfile(q).label}
          </button>
        ))}
        <button aria-pressed={zoomPreset === 0.8} onClick={() => setZoomPreset(0.8)}>0.8×</button>
        <button aria-pressed={zoomPreset === 1} onClick={() => setZoomPreset(1)}>1.0×</button>
        <button aria-pressed={zoomPreset === 1.3} onClick={() => setZoomPreset(1.3)}>1.3×</button>
        <button aria-pressed={showGrid} onClick={() => setShowGrid((v) => !v)}>
          {showGrid ? '隐藏块边界' : '显示块边界'}
        </button>
        <button aria-pressed={timeOfDay === 'day'} onClick={() => setTimeOfDay('day')}>白昼</button>
        <button aria-pressed={timeOfDay === 'dusk'} onClick={() => setTimeOfDay('dusk')}>暮色</button>
        <button aria-pressed={timeOfDay === 'night'} onClick={() => setTimeOfDay('night')}>夜灯</button>
        <button aria-pressed={windMode === 'gust'} onClick={() => setWindMode('gust')}>阵风</button>
        <button aria-pressed={windMode === 'paused'} onClick={() => setWindMode('paused')}>暂停风</button>
        <button aria-pressed={windMode === 'off'} onClick={() => setWindMode('off')}>无风</button>
      </nav>
    </main>
  );
}
export default WorldStreamStage;
