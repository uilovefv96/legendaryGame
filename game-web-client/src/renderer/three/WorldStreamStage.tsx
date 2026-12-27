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
  sampleWindField,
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
  WorldChunkStreamCache,
  worldPointToChunk,
  type ChunkCoord,
  type ChunkLod,
  type ChunkStreamStats,
} from './worldChunkManager';
import { createWuxiaChunkTexture } from './worldChunkTexture';
import {
  clearEditorExportForWorldPreview,
  createDefaultWorldManifest,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
  loadEditorExportForWorldPreview,
  pickManifestSpawnPoint,
  type WorldA01ArtRevision,
  type WorldStreamManifest,
} from './worldManifest';
import {
  loadCityCoreWorldManifest,
  loadSingleRegionWorldManifest,
  loadSuburbEastWorldManifest,
} from '../../data/cityCoreAtlas';
import {
  createProceduralPropTexture,
  getPropPrefab,
  type WorldPropPrefabId,
} from './worldPropsCatalog';
import { createWorldCombatEngine } from './worldCombat';
import { getWorldMotionCue, isMotionContactPhase, type MotionCue } from '../../data/motionRuntime';
import { isSequence } from '../../data/swordSeries';
import { getEnemyAppearanceRecipe, ROLE_APPEARANCE_RECIPES, type RoleAppearanceRecipe } from '../../data/roleAppearance';
import { buildTrailRibbon, sampleGripTip, shouldRenderMotionTrail, type MotionTrailPoint } from './motionTrail';
import {
  WorldHudOverlay,
  WorldMinimapSvg,
  type ProjectedFloater,
  type ProjectedNameplate,
} from './WorldHudOverlay';
import {
  WuxiaHudShowcase,
  type WuxiaHudLogEntry,
  type WuxiaHudShowcaseProps,
  type WuxiaHudTheme,
} from '../../components/WuxiaHudShowcase';
import '../../styles/court.css';

type WuxiaHudTarget = NonNullable<WuxiaHudShowcaseProps['target']>;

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
  const initialAtlasRequest = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const regionMeta = params.get('regionMeta')?.trim() || '';
    if (regionMeta) return { kind: 'region' as const, url: regionMeta };
    if (params.get('atlas') === 'city') return { kind: 'city' as const, url: '' };
    if (params.get('atlas') === 'suburb') return { kind: 'suburb' as const, url: '' };
    return { kind: 'default' as const, url: '' };
  }, []);
  const [overrideNonce, setOverrideNonce] = useState(0);
  const defaultWorld = useMemo(() => {
    const loaded = loadEditorExportForWorldPreview();
    return {
      manifest: createDefaultWorldManifest({ a01Art, clientOverride: loaded.client }),
      overrideWarning: loaded.error ?? '',
      hasEditorOverride: Boolean(loaded.client),
    };
  }, [a01Art, overrideNonce]);
  const [customManifest, setCustomManifest] = useState<WorldStreamManifest | null>(null);
  const [atlasMode, setAtlasMode] = useState<'default' | 'city' | 'suburb' | 'region'>('default');
  const [atlasLoading, setAtlasLoading] = useState(false);
  const [atlasNotice, setAtlasNotice] = useState('');
  const manifest = customManifest ?? defaultWorld.manifest;
  const overrideWarning = atlasNotice || defaultWorld.overrideWarning;
  const hasEditorOverride = !customManifest && defaultWorld.hasEditorOverride;
  const router = useMemo(() => createWorldRouter(manifest), [manifest]);
  const a01NavVersion = manifest.navVersions.A01 ?? Object.values(manifest.navVersions)[0] ?? '';

  const switchToDefaultSuburb = () => {
    setCustomManifest(null);
    setAtlasMode('default');
    setAtlasNotice('');
    setBlockedHint('');
  };

  const switchToCityCoreAtlas = async () => {
    setAtlasLoading(true);
    setAtlasNotice('正在加载临川大主城 (A01~A06)…');
    try {
      const res = await loadCityCoreWorldManifest();
      if (res.manifest) {
        setCustomManifest(res.manifest);
        setAtlasMode('city');
        setAtlasNotice('');
        setBlockedHint('');
      } else {
        setAtlasNotice(res.errors[0] || `临川大主城加载失败（已就绪 ${res.loadedCount}/6）`);
      }
    } finally {
      setAtlasLoading(false);
    }
  };

  const switchToSuburbEastAtlas = async () => {
    setAtlasLoading(true);
    setAtlasNotice('正在加载城郊东线 (B00~B01)…');
    try {
      const res = await loadSuburbEastWorldManifest();
      if (res.manifest) {
        setCustomManifest(res.manifest);
        setAtlasMode('suburb');
        setAtlasNotice('');
        setBlockedHint('');
      } else {
        setAtlasNotice(res.errors[0] || `城郊东线加载失败（已就绪 ${res.loadedCount}/2）`);
      }
    } finally {
      setAtlasLoading(false);
    }
  };

  useEffect(() => {
    if (initialAtlasRequest.kind === 'default') return;
    let cancelled = false;
    setAtlasLoading(true);
    if (initialAtlasRequest.kind === 'city') {
      setAtlasNotice('正在加载临川大主城 (A01~A06)…');
      void loadCityCoreWorldManifest().then((res) => {
        if (cancelled) return;
        setAtlasLoading(false);
        if (res.manifest) {
          setCustomManifest(res.manifest);
          setAtlasMode('city');
          setAtlasNotice('');
          setBlockedHint('');
        } else {
          setAtlasNotice(res.errors[0] || `临川大主城加载失败（已就绪 ${res.loadedCount}/6）`);
        }
      });
    } else if (initialAtlasRequest.kind === 'suburb') {
      setAtlasNotice('正在加载城郊东线 (B00~B01)…');
      void loadSuburbEastWorldManifest().then((res) => {
        if (cancelled) return;
        setAtlasLoading(false);
        if (res.manifest) {
          setCustomManifest(res.manifest);
          setAtlasMode('suburb');
          setAtlasNotice('');
          setBlockedHint('');
        } else {
          setAtlasNotice(res.errors[0] || `城郊东线加载失败（已就绪 ${res.loadedCount}/2）`);
        }
      });
    } else if (initialAtlasRequest.kind === 'region') {
      setAtlasNotice(`正在加载区域 ${initialAtlasRequest.url}…`);
      void loadSingleRegionWorldManifest(initialAtlasRequest.url).then((res) => {
        if (cancelled) return;
        setAtlasLoading(false);
        if (res.manifest) {
          setCustomManifest(res.manifest);
          setAtlasMode('region');
          setAtlasNotice('');
          setBlockedHint('');
        } else {
          setAtlasNotice(res.error || `区域加载失败：${initialAtlasRequest.url}`);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [initialAtlasRequest]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [quality, setQuality] = useState<GraphicsQualityPresetId>('high');
  const [lod, setLod] = useState<ChunkLod>('standard');
  const [showGrid, setShowGrid] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState<WorldTimeOfDay>('day');
  const [windMode, setWindMode] = useState<'gust' | 'paused' | 'off'>('gust');
  const [crowdStress, setCrowdStress] = useState(false);
  const [cruise, setCruise] = useState(false);
  const [zoomPreset, setZoomPreset] = useState<0.8 | 1 | 1.3>(1);
  const [blockedHint, setBlockedHint] = useState('');
  const [heroModelLabel, setHeroModelLabel] = useState(import.meta.env.DEV ? '加载青衫剑客 V5…' : '默认剑客');
  const [perf, setPerf] = useState({ fps: 60, frameMs: 16.7, drawCalls: 0, triangles: 0 });
  const initialHudTheme: WuxiaHudTheme = useMemo(() => {
    const p = new URLSearchParams(location.search).get('hud');
    return p === 'ink-vellum' ? 'ink-vellum' : 'ebony-bronze';
  }, []);
  const [hudTheme, setHudTheme] = useState<WuxiaHudTheme>(initialHudTheme);
  const [hudState, setHudState] = useState<{
    heroPos: StreetPoint;
    heroPath: StreetPoint[];
    npcPositions: Array<{ id: string; x: number; y: number }>;
    enemyPositions: Array<{ id: string; x: number; y: number }>;
    nameplates: ProjectedNameplate[];
    floaters: ProjectedFloater[];
    zoneBanner: string;
    heroHp: number;
    heroMaxHp: number;
    isGuarding: boolean;
    activeTarget: WuxiaHudTarget | null;
    logs: WuxiaHudLogEntry[];
    combatSummary: {
      comboCount: number;
      killCount: number;
      silver: number;
      lootCount: number;
      dashCooldown: number;
      lastSkill: string;
    };
  }>({
    heroPos: { x: 860, y: 480 },
    heroPath: [],
    npcPositions: [],
    enemyPositions: [],
    nameplates: [],
    floaters: [],
    zoneBanner: '',
    heroHp: 180,
    heroMaxHp: 180,
    isGuarding: false,
    activeTarget: null,
    logs: [
      { id: 'init-1', kind: 'system', text: '踏入临川古城东门，可沿官道南赴竹溪石桥。' },
    ],
    combatSummary: {
      comboCount: 0,
      killCount: 0,
      silver: 0,
      lootCount: 0,
      dashCooldown: 0,
      lastSkill: '',
    },
  });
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
  const crowdStressRef = useRef(crowdStress);
  const cruiseRef = useRef(cruise);
  const zoomRef = useRef(zoomPreset);
  const teleportRef = useRef<(x: number, y: number) => void>(() => {});
  const routeToRef = useRef<(x: number, y: number) => void>(() => {});
  const heroActionRef = useRef<(mode: 'sheathe' | 'combo' | 'dash') => void>(() => {});
  const guardRef = useRef(false);

  qualityRef.current = quality;
  lodRef.current = lod;
  showGridRef.current = showGrid;
  timeOfDayRef.current = timeOfDay;
  windModeRef.current = windMode;
  crowdStressRef.current = crowdStress;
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

    // 阶段 2 古风动态氛围层（清单驱动水域波纹 Shader + 酒旗/竹木芦苇行波风动 + 桥栏只遮下身 + 分层夜灯）
    const atmosphere = createWorldAtmosphereLayer(manifest.lanterns, manifest.windZones, manifest.waterZones, {
      hideB01Placeholder: Boolean(manifest.chunks['c1_r1']?.sceneUrl) || manifest.worldId !== 'jianghu-suburb-01',
    });
    scene.add(atmosphere.group);
    let appliedQuality: GraphicsQualityPresetId = qualityRef.current;

    const chunkGeo = new THREE.PlaneGeometry(manifest.grid.chunkSize, manifest.grid.chunkSize);
    const cache = new WorldChunkStreamCache<ChunkMeshResource>(manifest.grid, lodRef.current);
    let appliedGridFlag = showGridRef.current;

    // 通用多区域分层加载器：自动挂接 manifest.chunks 中所有带真实 sceneUrl/heightUrl/lightUrl 的区域（A01、未来 B01 共用）
    interface MountedRealRegion {
      offX: number;
      offY: number;
      width: number;
      height: number;
      lightData: ImageData | null;
      feet: THREE.Vector2[];
      backMat: THREE.MeshBasicMaterial;
      frontUniforms: { footCount: { value: number } } | null;
      dispose: () => void;
    }
    const texLoader = new THREE.TextureLoader();
    const mountedRegions: MountedRealRegion[] = [];
    for (const chunkEntry of Object.values(manifest.chunks)) {
      if (!chunkEntry.sceneUrl) continue;
      const rw = chunkEntry.sourceWidth ?? manifest.grid.chunkSize;
      const rh = chunkEntry.sourceHeight ?? manifest.grid.chunkSize;
      const rox = chunkEntry.sourceOffsetX ?? chunkEntry.col * manifest.grid.chunkSize;
      const roy = chunkEntry.sourceOffsetY ?? chunkEntry.row * manifest.grid.chunkSize;
      const rise = chunkEntry.heightRisePx ?? 480;

      const sceneTex = texLoader.load(chunkEntry.sceneUrl);
      sceneTex.colorSpace = THREE.SRGBColorSpace;
      const heightTex = chunkEntry.heightUrl ? texLoader.load(chunkEntry.heightUrl) : null;
      if (heightTex) {
        heightTex.generateMipmaps = false;
        heightTex.minFilter = THREE.LinearFilter;
      }
      const region: MountedRealRegion = {
        offX: rox,
        offY: roy,
        width: rw,
        height: rh,
        lightData: null,
        feet: Array.from({ length: MAX_COURT_ACTORS }, () => new THREE.Vector2(-9999, -9999)),
        backMat: new THREE.MeshBasicMaterial({ map: sceneTex, depthWrite: true }),
        frontUniforms: null,
        dispose: () => {},
      };
      const lightTex = chunkEntry.lightUrl
        ? texLoader.load(chunkEntry.lightUrl, (tex) => {
            const img = tex.image as HTMLImageElement;
            const c = document.createElement('canvas');
            c.width = img.width;
            c.height = img.height;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(img, 0, 0);
            region.lightData = ctx.getImageData(0, 0, img.width, img.height);
          })
        : null;

      const geo = new THREE.PlaneGeometry(rw, rh);
      const backMesh = new THREE.Mesh(geo, region.backMat);
      backMesh.position.set(rox + rw / 2, -(roy + rh / 2), -200);
      scene.add(backMesh);

      let frontMat: THREE.ShaderMaterial | null = null;
      let frontMesh: THREE.Mesh | null = null;
      if (heightTex) {
        const uniforms = {
          colorMap: { value: sceneTex },
          heightMap: { value: heightTex },
          size: { value: new THREE.Vector2(rw, rh) },
          feet: { value: region.feet },
          footCount: { value: 0 },
          rise: { value: rise },
          stature: { value: 72 },
        };
        region.frontUniforms = uniforms;
        frontMat = new THREE.ShaderMaterial({
          uniforms,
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
                  vec2 footUv = clamp(vec2(feet[i].x / size.x, 1. - feet[i].y / size.y), 0., 1.);
                  float footLift = texture2D(heightMap, footUv).r * rise;
                  float relLift = lift - footLift;
                  if (relLift > 10. && delta.y * stature + relLift > 4.) {
                    occluded = true;
                    float actorFade = (1. - smoothstep(.45, 1., radius)) * smoothstep(.48, 1.25, relLift / stature);
                    fade = max(fade, actorFade);
                  }
                }
              }
              if (!occluded) discard;
              gl_FragColor = vec4(texture2D(colorMap, tex).rgb, 1. - fade * .48);
              #include <colorspace_fragment>
            }`,
        });
        frontMesh = new THREE.Mesh(geo, frontMat);
        frontMesh.position.set(rox + rw / 2, -(roy + rh / 2), 600);
        frontMesh.renderOrder = 1000;
        scene.add(frontMesh);
      }

      region.dispose = () => {
        scene.remove(backMesh);
        if (frontMesh) scene.remove(frontMesh);
        geo.dispose();
        region.backMat.dispose();
        frontMat?.dispose();
        sceneTex.dispose();
        heightTex?.dispose();
        lightTex?.dispose();
      };
      mountedRegions.push(region);
    }

    /** 按大世界任意脚点独立采样光照（自动命中所属已挂载真实分层区域，否则自然日光）。 */
    const sampleWorldLight = (wx: number, wy: number): number => {
      for (const r of mountedRegions) {
        if (r.lightData && wx >= r.offX && wx <= r.offX + r.width && wy >= r.offY && wy <= r.offY + r.height) {
          return sampleLightFromBuffer(
            r.lightData.data,
            r.lightData.width,
            r.lightData.height,
            wx - r.offX,
            wy - r.offY,
            r.width,
            r.height
          );
        }
      }
      return 0.88;
    };

    const loadChunk = (coord: ChunkCoord, targetLod: ChunkLod): ChunkMeshResource => {
      const entry = manifest.chunks[coord.key] ?? {
        col: coord.col,
        row: coord.row,
        biome: 'city-gate' as const,
        title: coord.key,
      };
      const texture = createWuxiaChunkTexture(entry, coord, targetLod, showGridRef.current);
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

    // 挂载大世界 40+ 处古风 2.5D 场景摆件（按 prefabId 共享贴图，按脚点 y 精确排序前后遮挡）
    const propsGroup = new THREE.Group();
    const propTextures = new Map<WorldPropPrefabId, THREE.Texture>();
    const propMaterials = new Map<WorldPropPrefabId, THREE.MeshBasicMaterial>();
    const propGeos: THREE.PlaneGeometry[] = [];
    const windSwayProps: Array<{ mesh: THREE.Mesh; wx: number; wy: number; phase: number }> = [];

    const b01HasRealArt = Boolean(manifest.chunks['c1_r1']?.sceneUrl);
    const b00HasRealArt = Boolean(manifest.chunks['c2_r0']?.sceneUrl);
    for (const item of manifest.props) {
      // 当 B00 / B01 已挂载真实三层写实底图时，隐藏对应区域及紧贴边缘的旧默认摆件（保留编辑器手摆与寒林/山寨摆件）
      if (
        b01HasRealArt &&
        (item.id.startsWith('wp-b01-') ||
          (item.id.startsWith('wp-') && item.x >= 960 && item.x <= 3140 && item.y >= 980 && item.y <= 2260))
      ) {
        continue;
      }
      if (b00HasRealArt && item.id.startsWith('wp-') && item.x >= 1980 && item.x <= 4096 && item.y <= 1040) {
        continue;
      }
      const def = getPropPrefab(item.prefabId);
      let mat = propMaterials.get(def.id);
      if (!mat) {
        const tex = def.spriteUrl ? texLoader.load(def.spriteUrl) : createProceduralPropTexture(def);
        tex.colorSpace = THREE.SRGBColorSpace;
        propTextures.set(def.id, tex);
        mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.01,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        propMaterials.set(def.id, mat);
      }
      const scale = item.scale ?? 1;
      const w = def.widthPx * scale;
      const h = def.heightPx * scale;
      const geo = new THREE.PlaneGeometry(w, h);
      // 将几何原点对齐到脚点基线，确保微风摇曳围绕根部旋转不漂移
      geo.translate(0, h * (0.5 - def.anchorBottomRatio), 0);
      propGeos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(item.x, -item.y, 20 + item.y * 0.01);
      if (item.flipX) mesh.scale.x = -1;
      propsGroup.add(mesh);
      if (def.swayWithWind) {
        windSwayProps.push({ mesh, wx: item.x, wy: item.y, phase: (item.x * 0.013 + item.y * 0.007) % 6.28 });
      }
    }
    scene.add(propsGroup);

    const disposeChunk = (res: ChunkMeshResource) => {
      chunkGroup.remove(res.mesh);
      res.mesh.material.dispose();
      res.texture.dispose();
    };

    // 主角与 2 名跨块巡逻 NPC（均独立受光 + 参与 A01 多角色前景遮挡）
    const shadowTex = createSlantedShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(46, 32);

    const createActorNode = (theme: ActorRigTheme, recipe?: RoleAppearanceRecipe) => {
      const anchor = new THREE.Group();
      const rig = createWuxiaRig(recipe?.theme ?? theme, recipe?.appearance);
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

    const hero = createActorNode('hero', ROLE_APPEARANCE_RECIPES.qingshanHero);
    // 开发态动态接入青衫剑客 V5 写实模型（生产包死代码消除，失败时自动保留默认剑客模型）。
    let qingshanHero: Swordsman | null = null;
    let qingshanDisposed = false;
    let qingshanDrawn = false;
    let qingshanAction: 'Draw' | 'Sheathe' | 'Attack' | 'Liuyun' | undefined;
    let liuyunReady = false;
    const trailPoints: MotionTrailPoint[] = [];
    let qingshanElapsed = 0;
    let qingshanCycle = 0;
    let qingshanSeconds = 0;
    type StrikeIntent = { mode: 'combo' | 'dash'; yaw: number; targetId?: string; comboStep: number; cue: MotionCue };
    let pendingStrike: (StrikeIntent & { committed: boolean }) | null = null;
    const strikeQueue: StrikeIntent[] = [];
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
          // 资产仍由同一角色实例装配；失败时保留通用 Attack，不阻塞大世界启动。
          void Promise.all((['fuyun', 'chuanlin', 'huifeng'] as const).map(async (part) => {
            const response = await fetch(`/visual-a01/jian-b1/v5-${part}.json`);
            if (!response.ok) throw new Error(`流云片段 ${part} 加载失败`);
            instance.installSeriesPart(part, await response.json());
          })).then(() => {
            liuyunReady = Boolean(instance.series?.ready('fuyun') && instance.series.ready('chuanlin') && instance.series.ready('huifeng'));
          }).catch(() => {
            liuyunReady = false;
          });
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

    // 野外山贼/刀客战斗演练引擎与 3D 视觉载体（攻击前摇红圈 + 剑气刀光 + 掉落光柱）
    const combat = createWorldCombatEngine();
    let lastSkillName = '';
    const enemyVisuals = combat.enemies.map((enemy) => {
      const recipe = getEnemyAppearanceRecipe(enemy.template.id);
      const node = createActorNode(recipe.theme, recipe);
      const warnGeo = new THREE.RingGeometry(24, 32, 24);
      const warnMat = new THREE.MeshBasicMaterial({
        color: 0xff4b3a,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      });
      const warnRing = new THREE.Mesh(warnGeo, warnMat);
      warnRing.position.set(0, 0, -4);
      warnRing.scale.set(1, 0.58, 1);
      warnRing.visible = false;
      node.anchor.add(warnRing);
      return { ...node, warnRing, warnGeo, warnMat };
    });

    // 剑气刀光弧面复用池（6 枚）
    const slashGeo = new THREE.RingGeometry(48, 92, 20, 1, -Math.PI * 0.42, Math.PI * 0.84);
    const slashMeshes = Array.from({ length: 6 }, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xa8f0ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(slashGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 950;
      scene.add(mesh);
      return mesh;
    });
    const trailGeometry = new THREE.BufferGeometry();
    const trailMaterial = new THREE.MeshBasicMaterial({
      color: 0xb9f4ff,
      transparent: true,
      opacity: .72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const trailMesh = new THREE.Mesh(trailGeometry, trailMaterial);
    trailMesh.visible = false;
    trailMesh.renderOrder = 955;
    scene.add(trailMesh);
    const trailSample = { grip: new THREE.Vector3(), tip: new THREE.Vector3() };
    const blockGeometry = new THREE.RingGeometry(22, 30, 24);
    const blockMaterial = new THREE.MeshBasicMaterial({
      color: 0xffd379,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const blockMesh = new THREE.Mesh(blockGeometry, blockMaterial);
    blockMesh.rotation.x = Math.PI / 2;
    blockMesh.renderOrder = 952;
    scene.add(blockMesh);

    // 战利品掉落金色光柱复用池（8 枚）
    const lootGeo = new THREE.CylinderGeometry(4, 10, 56, 8, 1, true);
    lootGeo.translate(0, 28, 0);
    const lootMeshes = Array.from({ length: 8 }, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd66b,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(lootGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 920;
      scene.add(mesh);
      return mesh;
    });

    heroActionRef.current = (mode) => {
      if (mode === 'sheathe') {
        if (!qingshanHero || qingshanAction || pendingStrike) return;
        heroPath = [];
        qingshanAction = !qingshanDrawn ? 'Draw' : 'Sheathe';
        qingshanElapsed = 0;
        return;
      }

      // 寻找附近最近敌目标自动转向，提升武侠出招爽快感
      let targetEnemy = null as (typeof combat.enemies)[number] | null;
      let bestDist = 260;
      for (const en of combat.enemies) {
        if (en.state === 'dead') continue;
        const d = Math.hypot(en.pos.x - px, en.pos.y - py);
        if (d < bestDist) {
          bestDist = d;
          targetEnemy = en;
        }
      }
      if (targetEnemy) {
        yaw = mapVelocityToYaw(targetEnemy.pos.x - px, (targetEnemy.pos.y - py) * Math.SQRT2, yaw);
      }

      const queuedComboOffset = (pendingStrike ? 1 : 0) + strikeQueue.length;
      const comboStep = mode === 'combo'
        ? ((combat.comboStep + 1 + queuedComboOffset - 1) % 3) + 1
        : 1;
      const intent: StrikeIntent = {
        mode,
        yaw,
        targetId: targetEnemy?.template.id,
        comboStep,
        cue: getWorldMotionCue(mode, comboStep),
      };
      // 动作接触前允许继续按键，按下顺序进入短队列，保证拔剑后的三连不会丢招。
      if (qingshanAction || pendingStrike) {
        if (mode === 'combo' && strikeQueue.length < 3) strikeQueue.push(intent);
        return;
      }
      // 突进冷却期间不能移动角色，也不能占用动作队列。
      if (mode === 'dash' && combat.dashCooldownLeft > 0) return;

      pendingStrike = { ...intent, committed: false };
      heroPath = [];
      if (qingshanHero) {
        qingshanAction = !qingshanDrawn
          ? 'Draw'
          : liuyunReady && pendingStrike?.mode === 'combo'
            ? 'Liuyun'
            : 'Attack';
        qingshanElapsed = 0;
      } else {
        const result = combat.performHeroStrike(mode, { x: px, y: py }, yaw, {
          clear: (from, to) => isWorldPointWalkable(manifest, to) && isWorldSegmentClear(manifest, from, to),
          blade: false,
        });
        pendingStrike = null;
        if (result) lastSkillName = result.skillName;
      }
    };
    const npcs: RoamingNpc[] = [
      {
        ...createActorNode('enemy', ROLE_APPEARANCE_RECIPES.bridgeBandit),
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
        ...createActorNode('ally', ROLE_APPEARANCE_RECIPES.cityGuard),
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

    // 50 人同屏性能压测池（47 名共享几何/材质的江湖侠客，连同主角与 2 名巡逻 NPC 共 50 人）
    const stressCount = 47;
    const stressBodyGeo = new THREE.CylinderGeometry(10, 14, 52, 6);
    stressBodyGeo.translate(0, 26, 0);
    const stressHeadGeo = new THREE.SphereGeometry(9, 8, 6);
    stressHeadGeo.translate(0, 60, 0);
    const stressBodyMat = new THREE.MeshLambertMaterial({ color: 0x4f6d7a });
    const stressHeadMat = new THREE.MeshLambertMaterial({ color: 0xe6c7a8 });
    const stressBodyInst = new THREE.InstancedMesh(stressBodyGeo, stressBodyMat, stressCount);
    const stressHeadInst = new THREE.InstancedMesh(stressHeadGeo, stressHeadMat, stressCount);
    const stressGroup = new THREE.Group();
    stressGroup.add(stressBodyInst, stressHeadInst);
    stressGroup.visible = false;
    scene.add(stressGroup);
    const stressAgents = Array.from({ length: stressCount }, (_, i) => {
      const ring = 95 + (i % 6) * 58;
      const angle = (i / stressCount) * Math.PI * 2;
      return {
        offsetX: Math.cos(angle) * ring,
        offsetY: Math.sin(angle) * ring * 0.65,
        speed: 0.45 + (i % 5) * 0.14,
        phase: i * 0.7,
      };
    });
    const stressDummy = new THREE.Object3D();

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

    const spawnPoint = pickManifestSpawnPoint(manifest);
    let px = spawnPoint.x;
    let py = spawnPoint.y;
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
        atmosphere.triggerMoveMarker(clamped.x, clamped.y);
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
      if (e.code === 'KeyF' && !e.repeat) heroActionRef.current('sheathe');
      if (e.code === 'KeyJ' && !e.repeat) heroActionRef.current('combo');
      if (e.code === 'KeyK') { guardRef.current = true; keys.add(e.code); }
      if (e.code === 'Digit1' && !e.repeat) heroActionRef.current('dash');
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        keys.add(e.code);
        heroPath = [];
        setBlockedHint('');
        if (cruiseRef.current) setCruise(false);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => { keys.delete(e.code); if(e.code==='KeyK')guardRef.current=false; };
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
    let footstepAccum = 0;
    const formatZoneLabel = (title: string, key: string): string =>
      title.includes(`(${key})`) ? title : `${title} (${key})`;
    const spawnChunk = worldPointToChunk(px, py, manifest.grid.chunkSize);
    let lastZoneTitle = manifest.chunks[spawnChunk.key]?.title ?? manifest.name;
    setCurrentZone(formatZoneLabel(lastZoneTitle, spawnChunk.key));
    let zoneBannerText = '';
    let zoneBannerTimer = 0;

    const frame = (now: number) => {
      const rawDt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const combatStep = combat.step(rawDt, { x: px, y: py }, (from, to) =>
        isWorldPointWalkable(manifest, to) && isWorldSegmentClear(manifest, from, to)
      , guardRef.current);
      const dt = combatStep.effectiveDt;
      elapsedSec += rawDt;
      if (windModeRef.current === 'gust') windTimeSec += rawDt;
      if (zoneBannerTimer > 0) {
        zoneBannerTimer = Math.max(0, zoneBannerTimer - rawDt);
        if (zoneBannerTimer === 0) zoneBannerText = '';
      }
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
          let dest: StreetPoint;
          if (manifest.worldId === 'jianghu-suburb-01') {
            dest = px < 2200 ? { x: 3520, y: 2580 } : { x: 860, y: 480 };
          } else if (manifest.landmarks.length >= 2) {
            const farthest = manifest.landmarks.reduce((best, lm) =>
              Math.hypot(lm.x - px, lm.y - py) > Math.hypot(best.x - px, best.y - py) ? lm : best
            );
            dest = { x: farthest.x, y: farthest.y };
          } else {
            dest = spawnPoint;
          }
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
        footstepAccum += moveDistPx;
        const stepThreshold = running ? 42 : 56;
        if (footstepAccum >= stepThreshold && qualityRef.current !== 'low') {
          footstepAccum = 0;
          atmosphere.emitFootstepDust(px, py, running);
        }
      } else {
        idlePhase += dt * 2.2;
      }

      const blend = 1 - Math.exp(-dt * 9);
      const lineClear = (ax: number, ay: number, bx: number, by: number) =>
        isWorldSegmentClear(manifest, { x: ax, y: ay }, { x: bx, y: by });
      const heroTargetLight = Math.min(
        1,
        sampleWorldLight(px, py) * (0.48 + 0.52 * (1 - timePhase * 0.35)) +
          sampleLanternWarmth(
            px,
            py,
            manifest.lanterns,
            activeProfile.enableLanternGlow ? todLighting.lanternFactor : 0,
            lineClear
          )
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
          const motionId = pendingStrike?.cue.moveId;
          const actionDuration = qingshanAction === 'Liuyun'
            ? motionId && isSequence(motionId) ? qingshanHero.series?.duration(motionId) ?? qingshanHero.duration('Attack') : qingshanHero.duration('Attack')
            : qingshanHero.duration(qingshanAction);
          const phase = Math.min(1, qingshanElapsed / actionDuration);
          if (qingshanAction === 'Liuyun' && motionId && isSequence(motionId) && qingshanHero.series?.ready(motionId)) {
            qingshanHero.series.sample(motionId, phase);
          } else {
            qingshanHero.sample(qingshanAction === 'Liuyun' ? 'Attack' : qingshanAction, phase);
          }
          // 动画接触前不结算伤害，也不先改世界坐标；突进位移在同一接触窗口执行。
          if (pendingStrike && !pendingStrike.committed && (qingshanAction === 'Attack' || qingshanAction === 'Liuyun') && isMotionContactPhase(pendingStrike.cue, phase)) {
            const dirX = Math.sin(pendingStrike.yaw), dirY = Math.cos(pendingStrike.yaw);
            // 突进只走到目标身前，避免近身目标被冲到身后而落在攻击扇区之外。
            const target = pendingStrike.targetId
              ? combat.enemies.find((enemy) => enemy.template.id === pendingStrike?.targetId && enemy.state !== 'dead')
              : undefined;
            const targetDistance = target ? Math.hypot(target.pos.x - px, target.pos.y - py) : Infinity;
            const desired = pendingStrike.mode === 'dash'
              ? (target ? Math.min(105, Math.max(0, targetDistance - 36)) : 105)
              : (target && targetDistance > 64 ? Math.min(34, Math.max(0, targetDistance - 48)) : 0);
            const dist = desired;
            const cur = { x: px, y: py };
            const next = { x: px + dirX * dist, y: py + dirY * dist };
            if (isWorldPointWalkable(manifest, next) && isWorldSegmentClear(manifest, cur, next)) {
              px = next.x; py = next.y;
            }
            const result = combat.performHeroStrike(pendingStrike.mode, { x: px, y: py }, pendingStrike.yaw, {
              step: pendingStrike.comboStep,
              clear: (from, to) => isWorldPointWalkable(manifest, to) && isWorldSegmentClear(manifest, from, to),
              blade: false,
            });
            pendingStrike.committed = true;
            if (result) lastSkillName = result.skillName;
          }
          if (phase >= .999) {
            const finishedAction = qingshanAction;
            qingshanDrawn = finishedAction !== 'Sheathe';
            qingshanElapsed = 0;
            if (finishedAction === 'Attack' || finishedAction === 'Liuyun') {
              const next = strikeQueue.shift();
              if (next) {
                pendingStrike = { ...next, committed: false };
                qingshanAction = liuyunReady && next.mode === 'combo' ? 'Liuyun' : 'Attack';
              } else {
                pendingStrike = null;
                qingshanAction = undefined;
              }
            } else {
              qingshanAction = pendingStrike
                ? liuyunReady && pendingStrike.mode === 'combo' ? 'Liuyun' : 'Attack'
                : undefined;
              if (!qingshanAction && pendingStrike) pendingStrike = null;
            }
          }
          if ((qingshanAction === 'Attack' || qingshanAction === 'Liuyun') && qingshanDrawn) {
            const sample = sampleGripTip(qingshanHero.sword, qingshanSpec.tip, trailSample);
            trailPoints.unshift({ grip: sample.grip.clone(), tip: sample.tip.clone(), age: 0 });
            trailPoints.splice(10);
          } else {
            trailPoints.length = 0;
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
          trailPoints.length = 0;
        }
        applyIndependentLightTint(qingshanHero.root, heroLight);
      } else {
        hero.rig.root.rotation.y = yaw;
        applyWuxiaPose(hero.rig, moving ? 'walk' : 'idle', moving ? walkPhase : idlePhase);
        applyIndependentLightTint(hero.rig.root, heroLight);
        trailPoints.length = 0;
      }

      for (const point of trailPoints) point.age = Math.min(1, point.age + dt * 4.5);
      if (shouldRenderMotionTrail(activeProfile.id) && trailPoints.length > 1 && (qingshanAction === 'Attack' || qingshanAction === 'Liuyun')) {
        const vertices = buildTrailRibbon(trailPoints, 7);
        trailGeometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
        trailGeometry.computeBoundingSphere();
        trailMesh.visible = true;
        trailMaterial.opacity = qingshanAction === 'Liuyun' ? .84 : .58;
      } else {
        trailMesh.visible = false;
      }
      blockMesh.position.set(px, -py, 42 + py * .01);
      blockMesh.scale.setScalar(1 + (1 - combat.blockFlash / .24) * .5);
      blockMaterial.opacity = Math.max(0, combat.blockFlash / .24) * .82;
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

      // 更新野外山贼 3D 载体、受击闪白、前摇红圈、剑气刀光与掉落光柱
      combat.enemies.forEach((enemy, idx) => {
        const vis = enemyVisuals[idx];
        vis.anchor.visible = enemy.state !== 'dead';
        if (!vis.anchor.visible) return;
        vis.anchor.position.set(enemy.pos.x, -enemy.pos.y, 20 + enemy.pos.y * 0.01);
        vis.rig.root.rotation.y = enemy.yaw;
        const action = enemy.state === 'chase' ? 'walk' : enemy.state === 'windup' ? 'attack' : 'idle';
        applyWuxiaPose(vis.rig, action, action === 'walk' ? enemy.walkPhase : enemy.idlePhase);
        vis.warnRing.visible = enemy.state === 'windup';
        const enemyLight = enemy.hitFlashTimer > 0 ? 1.55 : sampleWorldLight(enemy.pos.x, enemy.pos.y);
        applyIndependentLightTint(vis.rig.root, Math.min(1, enemyLight));
        activeFeet.push({ x: enemy.pos.x, y: enemy.pos.y });
      });

      slashMeshes.forEach((mesh, idx) => {
        const s = combat.slashes[idx];
        mesh.visible = Boolean(s);
        if (!s) return;
        const p = s.age / s.life;
        mesh.position.set(s.x, -s.y, 38 + s.y * 0.01);
        mesh.rotation.set(0, 0, -s.yaw + Math.PI / 2 - p * 0.65);
        mesh.scale.setScalar((s.radius / 92) * (0.85 + p * 0.35));
        mesh.material.color.setHex(s.color);
        mesh.material.opacity = (1 - p) * 0.85;
      });

      lootMeshes.forEach((mesh, idx) => {
        const drop = combat.drops[idx];
        mesh.visible = Boolean(drop);
        if (!drop) return;
        mesh.position.set(drop.pos.x, -drop.pos.y, 24);
        mesh.material.color.setHex(drop.kind === 'gear' ? 0x9ef5ff : 0xffd66b);
        mesh.material.opacity = 0.55 + Math.sin(elapsedSec * 5 + idx) * 0.2;
      });

      // 将所有角色脚点喂给每个已挂载真实分层区域的多角色前景遮挡 Shader
      for (const r of mountedRegions) {
        if (!r.frontUniforms) continue;
        let count = 0;
        for (const f of activeFeet) {
          if (count >= MAX_COURT_ACTORS) break;
          if (f.x >= r.offX - 120 && f.x <= r.offX + r.width + 120 && f.y >= r.offY - 120 && f.y <= r.offY + r.height + 120) {
            r.feet[count].set(f.x - r.offX, f.y - r.offY);
            count++;
          }
        }
        r.frontUniforms.footCount.value = count;
      }

      // 更新 50 人同屏性能压测池（InstancedMesh 合批，仅增加 2 次 DrawCall）
      stressGroup.visible = crowdStressRef.current;
      if (stressGroup.visible) {
        for (let i = 0; i < stressCount; i++) {
          const ag = stressAgents[i];
          const sx = px + ag.offsetX + Math.cos(elapsedSec * ag.speed + ag.phase) * 38;
          const sy = py + ag.offsetY + Math.sin(elapsedSec * ag.speed + ag.phase) * 24;
          stressDummy.position.set(sx, -sy, 18 + sy * 0.01);
          stressDummy.rotation.set(Math.PI / 4, elapsedSec * ag.speed + ag.phase, 0);
          stressDummy.updateMatrix();
          stressBodyInst.setMatrixAt(i, stressDummy.matrix);
          stressHeadInst.setMatrixAt(i, stressDummy.matrix);
        }
        stressBodyInst.instanceMatrix.needsUpdate = true;
        stressHeadInst.instanceMatrix.needsUpdate = true;
      }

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
      for (const r of mountedRegions) {
        r.backMat.color.setRGB(todLighting.ambientTint[0], todLighting.ambientTint[1], todLighting.ambientTint[2]);
      }
      for (const [prefabId, mat] of propMaterials) {
        if (prefabId === 'prop-campfire') {
          mat.color.setRGB(1, 0.96, 0.9);
        } else {
          mat.color.setRGB(todLighting.ambientTint[0], todLighting.ambientTint[1], todLighting.ambientTint[2]);
        }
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
      for (const sp of windSwayProps) {
        const ws = sampleWindField(sp.wx, sp.wy, windTimeSec, windConfig, manifest.windZones, sp.phase, 0.65);
        sp.mesh.rotation.z = -ws.sway * 0.055;
      }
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
        const nextTitle = entry?.title ?? cur.key;
        if (nextTitle !== lastZoneTitle) {
          lastZoneTitle = nextTitle;
          zoneBannerText = nextTitle;
          zoneBannerTimer = 2.6;
        }
        setCurrentZone(formatZoneLabel(nextTitle, cur.key));
        setStats(nextStats);
        setPerf({
          fps,
          frameMs,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
        });
        const projectToScreen = (wx: number, wy: number, lift = 84) => ({
          sx: viewW / 2 + (wx - camX) * camera.zoom,
          sy: viewH / 2 + (wy - camY) * camera.zoom - lift * camera.zoom,
        });
        const heroScreen = projectToScreen(px, py);
        const plates: ProjectedNameplate[] = [
          {
            id: 'hero',
            label: '青衫剑客',
            title: '〈临川游侠〉',
            kind: 'hero' as const,
            screenX: heroScreen.sx,
            screenY: heroScreen.sy,
            hpRatio: combat.heroHp / combat.heroMaxHp,
          },
          ...npcs.map((n, idx) => {
            const p = projectToScreen(n.pos.x, n.pos.y);
            return {
              id: `npc-${idx}`,
              label: idx === 0 ? '城门守卫' : '竹溪侠客',
              kind: (idx === 0 ? 'guard' : 'ally') as 'guard' | 'ally',
              screenX: p.sx,
              screenY: p.sy,
              hpRatio: idx === 0 ? 0.92 : 1,
            };
          }),
          ...combat.enemies
            .filter((en) => en.state !== 'dead')
            .map((en) => {
              const p = projectToScreen(en.pos.x, en.pos.y);
              return {
                id: en.template.id,
                label: en.template.name,
                title: en.template.title,
                kind: 'enemy' as const,
                screenX: p.sx,
                screenY: p.sy,
                hpRatio: en.hp / en.template.maxHp,
              };
            }),
        ].filter((p) => p.screenX > -40 && p.screenX < viewW + 40 && p.screenY > 40 && p.screenY < viewH - 40);

        const floaters: ProjectedFloater[] = combat.floaters.map((fl) => {
          const prog = fl.age / fl.life;
          const p = projectToScreen(fl.x, fl.y, 48 + prog * 42);
          return {
            id: fl.id,
            text: fl.text,
            screenX: p.sx,
            screenY: p.sy,
            crit: fl.crit,
            kind: fl.kind,
            opacity: Math.max(0, 1 - prog * prog),
          };
        });

        let nearestTarget: WuxiaHudTarget | null = null;
        let nearestDist = 420;
        for (const en of combat.enemies) {
          if (en.state === 'dead') continue;
          const d = Math.hypot(en.pos.x - px, en.pos.y - py);
          if (d < nearestDist) {
            nearestDist = d;
            nearestTarget = {
              id: en.template.id,
              name: en.template.name,
              title: en.template.title,
              level: en.template.maxHp > 200 ? 15 : 10,
              hp: Math.round(en.hp),
              maxHp: en.template.maxHp,
              status: en.state,
            };
          }
        }

        const nextLogs: WuxiaHudLogEntry[] = [
          { id: 'log-zone', kind: 'system', text: `当前身处【${nextTitle}】，可点击地面或右上舆图寻路。` },
        ];
        if (lastSkillName) {
          nextLogs.push({ id: 'log-skill', kind: 'combat', text: `施展「${lastSkillName}」，当前连击 ${combat.comboCount}。` });
        }
        if (combat.killCount > 0) {
          nextLogs.push({ id: 'log-kill', kind: 'combat', text: `已击退野外敌手 ${combat.killCount} 名。` });
        }
        if (combat.silver > 0) {
          nextLogs.push({ id: 'log-loot', kind: 'loot', text: `累计拾获碎银 ${combat.silver} 两。` });
        }

        setHudState({
          heroPos: { x: px, y: py },
          heroPath: heroPath.slice(),
          npcPositions: npcs.map((n, idx) => ({ id: `npc-${idx}`, x: n.pos.x, y: n.pos.y })),
          enemyPositions: combat.enemies
            .filter((en) => en.state !== 'dead')
            .map((en) => ({ id: en.template.id, x: en.pos.x, y: en.pos.y })),
          nameplates: plates,
          floaters,
          zoneBanner: zoneBannerText,
          heroHp: Math.round(combat.heroHp),
          heroMaxHp: combat.heroMaxHp,
          isGuarding: guardRef.current,
          activeTarget: nearestTarget,
          logs: nextLogs,
          combatSummary: {
            comboCount: combat.comboCount,
            killCount: combat.killCount,
            silver: combat.silver,
            lootCount: combat.lootCount,
            dashCooldown: combat.dashCooldownLeft,
            lastSkill: lastSkillName,
          },
        });
        canvas.dataset.visibleChunks = String(nextStats.visibleCount);
        canvas.dataset.cachedChunks = String(nextStats.cachedCount);
        canvas.dataset.evictedChunks = String(nextStats.totalEvicted);
        canvas.dataset.activeChunk = cur.key;
        canvas.dataset.navVersion = a01NavVersion;
        canvas.dataset.quality = qualityRef.current;
        canvas.dataset.timeOfDay = timeOfDayRef.current;
        canvas.dataset.windMode = windModeRef.current;
        canvas.dataset.actorCount = String(crowdStressRef.current ? 50 : 3 + combat.enemies.filter((e) => e.state !== 'dead').length);
        canvas.dataset.kills = String(combat.killCount);
        canvas.dataset.comboCount = String(combat.comboCount);
        canvas.dataset.lootCount = String(combat.lootCount);
        canvas.dataset.lastSkill = lastSkillName;
        canvas.dataset.heroAction = qingshanAction ?? (moving ? (running ? 'Run' : 'Walk') : 'Idle');
        canvas.dataset.heroArmed = String(qingshanDrawn);
        canvas.dataset.source = manifest.sourceLabel;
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
      for (const r of mountedRegions) r.dispose();
      for (const g of propGeos) g.dispose();
      for (const m of propMaterials.values()) m.dispose();
      for (const t of propTextures.values()) t.dispose();
      for (const ev of enemyVisuals) {
        ev.warnGeo.dispose();
        ev.warnMat.dispose();
      }
      slashGeo.dispose();
      for (const sm of slashMeshes) sm.material.dispose();
      trailGeometry.dispose();
      trailMaterial.dispose();
      blockGeometry.dispose();
      blockMaterial.dispose();
      lootGeo.dispose();
      for (const lm of lootMeshes) lm.material.dispose();
      stressBodyGeo.dispose();
      stressHeadGeo.dispose();
      stressBodyMat.dispose();
      stressHeadMat.dispose();
      chunkGeo.dispose();
      shadowGeo.dispose();
      shadowTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      renderer.dispose();
    };
  }, [a01Art, a01NavVersion, manifest, router]);

  const comboStep = Math.min(3, Math.max(0, hudState.combatSummary.comboCount % 4)) as 0 | 1 | 2 | 3;

  return (
    <main className="court">
      <canvas ref={canvasRef} aria-label="大世界分块流式漫游" />
      <WorldHudOverlay
        manifest={manifest}
        heroPos={hudState.heroPos}
        heroPath={hudState.heroPath}
        npcPositions={hudState.npcPositions}
        enemyPositions={hudState.enemyPositions}
        nameplates={hudState.nameplates}
        floaters={hudState.floaters}
        zoneBanner={hudState.zoneBanner}
        combatSummary={hudState.combatSummary}
        onRouteTo={(wx, wy) => routeToRef.current(wx, wy)}
        hideMinimap
      />
      <WuxiaHudShowcase
        theme={hudTheme}
        onThemeChange={setHudTheme}
        hero={{
          name: '青衫剑客',
          title: '临川游侠',
          sectEmblem: '剑',
          level: 12,
          hp: hudState.heroHp,
          maxHp: hudState.heroMaxHp,
          mp: 120,
          maxMp: 120,
          stamina: 100,
          maxStamina: 100,
          exp: 420 + hudState.combatSummary.killCount * 140,
          maxExp: 1000,
          silver: hudState.combatSummary.silver,
          weaponDrawn: true,
        }}
        target={hudState.activeTarget}
        combat={{
          comboStep,
          comboCount: hudState.combatSummary.comboCount,
          lastSkill: hudState.combatSummary.lastSkill,
          isGuarding: hudState.isGuarding,
          dashCooldownSec: hudState.combatSummary.dashCooldown,
          dashMaxCooldownSec: 3.5,
          potionCount: 5,
          killCount: hudState.combatSummary.killCount,
          lootCount: hudState.combatSummary.lootCount,
        }}
        zoneName={currentZone}
        heroPos={hudState.heroPos}
        statusHint={
          blockedHint ||
          overrideWarning ||
          `${heroModelLabel} · ${getGraphicsQualityProfile(quality).label} (${stats.lodPixels}px)${
            import.meta.env.DEV ? ` · ${perf.fps} FPS (${perf.frameMs}ms) · DC ${perf.drawCalls}` : ''
          }`
        }
        logs={hudState.logs}
        minimapSlot={
          <WorldMinimapSvg
            manifest={manifest}
            heroPos={hudState.heroPos}
            heroPath={hudState.heroPath}
            npcPositions={hudState.npcPositions}
            enemyPositions={hudState.enemyPositions}
            onRouteTo={(wx, wy) => routeToRef.current(wx, wy)}
          />
        }
        onAction={(action) => {
          if (action === 'combo' || action === 'dash' || action === 'sheathe') {
            heroActionRef.current(action);
          }
        }}
        onGuardChange={(guarding) => {
          guardRef.current = guarding;
        }}
        devDrawerSlot={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 12 }}>
              <a href="?preview=a01&art=props&hero=qingshan&rev=v5&v02=1">古城门 V2 · V5 双人明暗</a>
              {import.meta.env.DEV && <a href="?editor=map">地图编辑器</a>}
              {import.meta.env.DEV && <a href="?preview=asset-lab&rev=v5&focus=run">角色工作台</a>}
              <button
                type="button"
                aria-pressed={atlasMode === 'city'}
                disabled={atlasLoading}
                onClick={() => void switchToCityCoreAtlas()}
              >
                临川大主城 (A01~A06)
              </button>
              <button
                type="button"
                aria-pressed={atlasMode === 'suburb'}
                disabled={atlasLoading}
                onClick={() => void switchToSuburbEastAtlas()}
              >
                城郊东线 (B00~B01)
              </button>
              <button
                type="button"
                aria-pressed={atlasMode === 'default'}
                disabled={atlasLoading}
                onClick={switchToDefaultSuburb}
              >
                默认城郊
              </button>
              {hasEditorOverride && (
                <button
                  type="button"
                  onClick={() => {
                    clearEditorExportForWorldPreview();
                    setOverrideNonce((n) => n + 1);
                  }}
                >
                  恢复内置 A01
                </button>
              )}
              <span style={{ opacity: 0.78 }}>
                来源 {manifest.sourceLabel} · 同屏 {crowdStress ? 50 : 3} 人 · 可见 {stats.visibleCount} / 缓存{' '}
                {stats.cachedCount} / 淘汰 {stats.totalEvicted} · Tri {perf.triangles}
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} aria-label="大世界流式控制">
              <button type="button" aria-pressed={cruise} onClick={() => setCruise((v) => !v)}>
                {cruise ? '停止跨块巡游' : '斜向跨块巡游'}
              </button>
              {atlasMode === 'default' ? (
                <>
                  <button type="button" onClick={() => teleportRef.current(860, 480)}>城门区 (c0_r0)</button>
                  <button type="button" onClick={() => teleportRef.current(2923, 680)}>城外官道 (c2_r0)</button>
                  <button type="button" onClick={() => teleportRef.current(1595, 1695)}>竹溪石桥 (c1_r1)</button>
                  <button type="button" onClick={() => teleportRef.current(2065, 1525)}>南桥遇敌 (B01)</button>
                  <button type="button" onClick={() => teleportRef.current(3520, 2580)}>远郊练级 (c3_r2)</button>
                </>
              ) : (
                manifest.landmarks.slice(0, 12).map((lm) => (
                  <button type="button" key={lm.id} onClick={() => teleportRef.current(lm.x, lm.y)}>
                    {lm.name} ({lm.chunkKey})
                  </button>
                ))
              )}
              {import.meta.env.DEV && (
                <button type="button" onClick={() => heroActionRef.current('sheathe')}>拔收 · F</button>
              )}
              <button type="button" onClick={() => heroActionRef.current('combo')}>连击 · J</button>
              <button
                type="button"
                onMouseDown={() => { guardRef.current = true; }}
                onMouseUp={() => { guardRef.current = false; }}
              >
                格挡 · K
              </button>
              <button type="button" onClick={() => heroActionRef.current('dash')}>突进 · 1</button>
              <button type="button" aria-pressed={crowdStress} onClick={() => setCrowdStress((v) => !v)}>
                {crowdStress ? '退出 50 人压测' : '压测 50 人'}
              </button>
              {GRAPHICS_QUALITY_ORDER.map((q) => (
                <button type="button" key={q} aria-pressed={quality === q} onClick={() => applyQualityPreset(q)}>
                  {getGraphicsQualityProfile(q).label}
                </button>
              ))}
              <button type="button" aria-pressed={zoomPreset === 0.8} onClick={() => setZoomPreset(0.8)}>0.8×</button>
              <button type="button" aria-pressed={zoomPreset === 1} onClick={() => setZoomPreset(1)}>1.0×</button>
              <button type="button" aria-pressed={zoomPreset === 1.3} onClick={() => setZoomPreset(1.3)}>1.3×</button>
              <button type="button" aria-pressed={showGrid} onClick={() => setShowGrid((v) => !v)}>
                {showGrid ? '隐藏块边界' : '显示块边界'}
              </button>
              <button type="button" aria-pressed={timeOfDay === 'day'} onClick={() => setTimeOfDay('day')}>白昼</button>
              <button type="button" aria-pressed={timeOfDay === 'dusk'} onClick={() => setTimeOfDay('dusk')}>暮色</button>
              <button type="button" aria-pressed={timeOfDay === 'night'} onClick={() => setTimeOfDay('night')}>夜灯</button>
              <button type="button" aria-pressed={windMode === 'gust'} onClick={() => setWindMode('gust')}>阵风</button>
              <button type="button" aria-pressed={windMode === 'paused'} onClick={() => setWindMode('paused')}>暂停风</button>
              <button type="button" aria-pressed={windMode === 'off'} onClick={() => setWindMode('off')}>无风</button>
            </div>
          </div>
        }
      />
    </main>
  );
}
export default WorldStreamStage;
