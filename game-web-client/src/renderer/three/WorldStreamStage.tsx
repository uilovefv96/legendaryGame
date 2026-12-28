import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { StreetPoint } from '../../state/streetNavigation';
import { rehearsal, swordsman as qingshanSpec } from '../../data/qingshan';
import { applyIndependentLightTint, computeActorLightTint } from './courtCrowd';
import { rehearsalGait } from './courtHero';
import { sampleLightFromBuffer } from './courtLayers';
import {
  getGraphicsQualityProfile,
  GRAPHICS_QUALITY_ORDER,
  type GraphicsQualityPresetId,
} from './graphicsQuality';
import type { Swordsman } from './qingshan';
import { mapVelocityToYaw } from './ThreeActorLayer';
import { createSlantedShadowTexture } from './ThreeWorldActors';
import { applyWuxiaPose, createWuxiaRig, type ActorRigTheme } from './wuxiaRig';
import {
  DEFAULT_WIND_CONFIG,
  sampleWindField,
  type WindFieldConfig,
  type WindQualityMode,
} from './windField';
import {
  computeSnowyAtmosphereLighting,
  createWorldAtmosphereLayer,
  sampleLanternWarmth,
  TIME_OF_DAY_TARGETS,
  type WorldTimeOfDay,
} from './worldAtmosphere';
import {
  createDualStateGroundMaterial,
  createDualStateOcclusionMaterial,
  createWeatherState,
  extractBridgeZonesFromManifest,
  sampleBridgeElevationPx,
  smoothActorElevation,
  stepWeatherState,
  updateDualStateSnowUniforms,
  type WeatherStateMode,
} from './worldWeather';
import {
  createWorldWeatherParticles,
  type WeatherSmokeEmitter,
} from './worldWeatherParticles';
import {
  WorldChunkStreamCache,
  worldPointToChunk,
  type ChunkCoord,
  type ChunkLod,
  type ChunkStreamStats,
} from './worldChunkManager';
import { createWuxiaChunkTexture, paintedChunkKeys } from './worldChunkTexture';
import {
  clearEditorExportForWorldPreview,
  createDefaultWorldManifest,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
  loadEditorExportForWorldPreview,
  pickManifestSpawnPoint,
  stepWorldMovement,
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
import { createWorldCombatEngine, DEFAULT_WORLD_ENEMIES } from './worldCombat';
import { getWorldMotionCue, isMotionContactPhase, type MotionCue } from '../../data/motionRuntime';
import { isSequence } from '../../data/swordSeries';
import { getEnemyAppearanceRecipe, ROLE_APPEARANCE_RECIPES, type RoleAppearanceRecipe } from '../../data/roleAppearance';
import {
  ALL_PRESET_CHARACTER_RECIPES,
  cloneCharacterRecipe,
  type CharacterRecipeV1,
} from '../../data/modularCatalog';
import { assembleModularCharacter, type AssembledModularCharacter } from './characterAssembler';
import { createCrowdSimulation } from '../../world/crowdSimulation';
import type { CrowdInteractableNpc } from '../../world/crowdTypes';
import { createCrowdRenderer, projectCrowdBubbles } from './crowdRenderer';
import { sampleGripTip, shouldRenderMotionTrail, type MotionTrailPoint } from './motionTrail';
import { applyBakedClipToModularActor, loadBakedMotionClip, type BakedMotionClipV1 } from './modularMotionPlayer';
import {
  WorldHudOverlay,
  type WorldHudHandle,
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
import {
  createHudEventBus,
  HudNpcDialogue,
  clampSpeechBubbles,
  type HudDressingOption,
  type HudNpcDialogueState,
} from '../../components/hud';
import '../../styles/hudAncient.css';
import '../../styles/court.css';

type WuxiaHudTarget = NonNullable<WuxiaHudShowcaseProps['target']>;

const OCCLUSION_MAX_ACTORS = 28;

interface ChunkMeshResource {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  texture: THREE.Texture;
}

/** 根据清单地标、营火摆件与灯源自动推导客栈/茶肆/铁匠铺炊烟发射锚点。 */
function deriveSmokeEmittersFromManifest(manifest: WorldStreamManifest): WeatherSmokeEmitter[] {
  const emitters: WeatherSmokeEmitter[] = [];
  const pushUnique = (emitter: WeatherSmokeEmitter, minSpacing = 140) => {
    if (emitters.some((e) => Math.hypot(e.x - emitter.x, e.y - emitter.y) < minSpacing)) return;
    emitters.push(emitter);
  };

  for (const lm of manifest.landmarks) {
    if (/客栈|茶|酒|铺|肆|坊|铁|炉|inn|tea|tavern|shop|stall|smithy/i.test(`${lm.id} ${lm.name}`)) {
      pushUnique({ id: `smoke-lm-${lm.id}`, x: lm.x, y: lm.y, liftPx: 78, intensity: 0.92 });
    }
  }
  for (const prop of manifest.props) {
    if (prop.prefabId === 'prop-campfire') {
      pushUnique({ id: `smoke-prop-${prop.id}`, x: prop.x, y: prop.y, liftPx: 22, intensity: 1.15 }, 100);
    }
  }
  for (const lantern of manifest.lanterns) {
    if (/pavilion|cottage|inn|tea|campfire/i.test(lantern.id)) {
      pushUnique({ id: `smoke-lt-${lantern.id}`, x: lantern.x, y: lantern.y, liftPx: 84, intensity: 0.85 });
    }
  }
  if (emitters.length === 0) {
    for (const lm of manifest.landmarks.slice(0, 2)) {
      pushUnique({ id: `smoke-fallback-${lm.id}`, x: lm.x, y: lm.y, liftPx: 72, intensity: 0.72 });
    }
  }
  return emitters;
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
    if (!params.has('atlas') || params.get('atlas') === 'city') return { kind: 'city' as const, url: '' };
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
  const [atlasLoading, setAtlasLoading] = useState(initialAtlasRequest.kind !== 'default');
  const waitingForAtlas = atlasLoading && !customManifest && initialAtlasRequest.kind !== 'default';
  const [atlasNotice, setAtlasNotice] = useState('');
  const manifest = customManifest ?? defaultWorld.manifest;
  const overrideWarning = atlasNotice || defaultWorld.overrideWarning;
  const hasEditorOverride = !customManifest && defaultWorld.hasEditorOverride;
  const router = useMemo(() => createWorldRouter(manifest), [manifest]);
  const a01NavVersion = manifest.navVersions.A01 ?? Object.values(manifest.navVersions)[0] ?? '';

  // 图集切换请求序号令牌，防止快速切换主城/城郊时旧异步请求回写覆盖最新选择
  const atlasReqIdRef = useRef(0);

  const switchToDefaultSuburb = () => {
    atlasReqIdRef.current += 1;
    setAtlasLoading(false);
    setCustomManifest(null);
    setAtlasMode('default');
    setAtlasNotice('');
    setBlockedHint('');
  };

  const switchToCityCoreAtlas = async () => {
    const reqId = ++atlasReqIdRef.current;
    setAtlasLoading(true);
    setAtlasNotice('正在加载临川大主城 (A01~A06)…');
    try {
      const res = await loadCityCoreWorldManifest();
      if (reqId !== atlasReqIdRef.current) return;
      if (res.manifest) {
        setCustomManifest(res.manifest);
        setAtlasMode('city');
        setAtlasNotice('');
        setBlockedHint('');
      } else {
        setAtlasNotice(res.errors[0] || `临川大主城加载失败（已就绪 ${res.loadedCount}/6）`);
      }
    } finally {
      if (reqId === atlasReqIdRef.current) {
        setAtlasLoading(false);
      }
    }
  };

  const switchToSuburbEastAtlas = async () => {
    const reqId = ++atlasReqIdRef.current;
    setAtlasLoading(true);
    setAtlasNotice('正在加载城郊东线 (B00~B01)…');
    try {
      const res = await loadSuburbEastWorldManifest();
      if (reqId !== atlasReqIdRef.current) return;
      if (res.manifest) {
        setCustomManifest(res.manifest);
        setAtlasMode('suburb');
        setAtlasNotice('');
        setBlockedHint('');
      } else {
        setAtlasNotice(res.errors[0] || `城郊东线加载失败（已就绪 ${res.loadedCount}/2）`);
      }
    } finally {
      if (reqId === atlasReqIdRef.current) {
        setAtlasLoading(false);
      }
    }
  };

  useEffect(() => {
    if (initialAtlasRequest.kind === 'default') return;
    let cancelled = false;
    const reqId = ++atlasReqIdRef.current;
    setAtlasLoading(true);
    if (initialAtlasRequest.kind === 'city') {
      setAtlasNotice('正在加载临川大主城 (A01~A06)…');
      void loadCityCoreWorldManifest().then((res) => {
        if (cancelled || reqId !== atlasReqIdRef.current) return;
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
        if (cancelled || reqId !== atlasReqIdRef.current) return;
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
        if (cancelled || reqId !== atlasReqIdRef.current) return;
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
  const [weatherMode, setWeatherMode] = useState<WeatherStateMode>('clear');
  const [targetSnowAmount, setTargetSnowAmount] = useState<number>(0);
  const [windMode, setWindMode] = useState<'gust' | 'paused' | 'off'>('gust');
  const [crowdStress, setCrowdStress] = useState(false);
  const [cruise, setCruise] = useState(false);
  const [zoomPreset, setZoomPreset] = useState<0.8 | 1 | 1.3>(1);
  const [blockedHint, setBlockedHint] = useState('');
  const [heroModelLabel, setHeroModelLabel] = useState('加载青衫剑客 V5…');
  const [activeDressingId, setActiveDressingId] = useState<string>('qingshan_swordsman');
  const [activeDialogue, setActiveDialogue] = useState<HudNpcDialogueState | null>(null);
  const attachmentRef = useRef<WorldHudHandle>(null);
  const [perf, setPerf] = useState({ fps: 60, frameMs: 16.7, drawCalls: 0, triangles: 0 });
  const hudEventBus = useMemo(() => createHudEventBus(), []);
  const dressingOptions: HudDressingOption[] = useMemo(
    () =>
      ALL_PRESET_CHARACTER_RECIPES.map((r) => ({
        recipeId: r.id,
        label: r.name,
        bodyPreset: r.bodyPreset,
      })),
    []
  );
  const activeDressingRecipe: CharacterRecipeV1 = useMemo(
    () => ALL_PRESET_CHARACTER_RECIPES.find((r) => r.id === activeDressingId) ?? ALL_PRESET_CHARACTER_RECIPES[0],
    [activeDressingId]
  );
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
  const weatherModeRef = useRef<WeatherStateMode>(weatherMode);
  const targetSnowAmountRef = useRef<number>(targetSnowAmount);
  const windModeRef = useRef<'gust' | 'paused' | 'off'>(windMode);
  const crowdStressRef = useRef(crowdStress);
  const cruiseRef = useRef(cruise);
  const zoomRef = useRef(zoomPreset);
  const activeDressingIdRef = useRef<string>(activeDressingId);
  const activeDressingRecipeRef = useRef<CharacterRecipeV1>(activeDressingRecipe);
  const teleportRef = useRef<(x: number, y: number) => void>(() => {});
  const routeToRef = useRef<(x: number, y: number) => void>(() => {});
  const heroActionRef = useRef<(mode: 'sheathe' | 'combo' | 'dash') => void>(() => {});
  const applyHeroDressingRef = useRef<(recipe: CharacterRecipeV1) => void>(() => {});
  const activeDialogueNpcRef = useRef<CrowdInteractableNpc | null>(null);
  const guardRef = useRef(false);

  qualityRef.current = quality;
  lodRef.current = lod;
  showGridRef.current = showGrid;
  timeOfDayRef.current = timeOfDay;
  weatherModeRef.current = weatherMode;
  targetSnowAmountRef.current = targetSnowAmount;
  windModeRef.current = windMode;
  crowdStressRef.current = crowdStress;
  cruiseRef.current = cruise;
  zoomRef.current = zoomPreset;
  activeDressingIdRef.current = activeDressingId;
  activeDressingRecipeRef.current = activeDressingRecipe;

  useEffect(() => {
    const offTime = hudEventBus.on('timeOfDay:change', (payload) => {
      setTimeOfDay(payload.timeOfDay);
    });
    const offWeather = hudEventBus.on('weather:change', (payload) => {
      setWeatherMode(payload.weatherMode);
      setTargetSnowAmount(payload.snowAmount);
    });
    const offDressing = hudEventBus.on('dressing:select', (payload) => {
      setActiveDressingId(payload.recipeId);
    });
    const offDialogueClose = hudEventBus.on('npc:dialogueClose', () => {
      activeDialogueNpcRef.current = null;
      setActiveDialogue(null);
    });
    const offDialogueOpt = hudEventBus.on('npc:dialogueOption', (payload) => {
      if (payload.optionId === 'rumor' && activeDialogueNpcRef.current) {
        const npc = activeDialogueNpcRef.current;
        const rotated = npc.lines.length > 1 ? [...npc.lines.slice(1), npc.lines[0]] : npc.lines;
        npc.lines = rotated;
        setActiveDialogue({
          npcId: npc.id,
          name: npc.name,
          title: npc.title ? `〈${npc.title}〉` : undefined,
          lines: rotated.slice(0, 3),
          options: [
            { id: 'rumor', label: '再听一则传闻', kind: 'rumor' },
            { id: 'close', label: '告辞离去', kind: 'close' },
          ],
        });
      }
    });
    const offWorkbench = hudEventBus.on('workbench:open', (payload) => {
      if (!import.meta.env.DEV) return;
      const nextUrl = payload.target === 'character' ? '?preview=character-workbench' : '?editor=map';
      window.location.assign(nextUrl);
    });
    const offAtlas = hudEventBus.on('atlas:switch', (payload) => {
      if (payload.atlas === 'city') void switchToCityCoreAtlas();
      else if (payload.atlas === 'suburb') void switchToSuburbEastAtlas();
      else switchToDefaultSuburb();
    });
    return () => {
      offTime();
      offWeather();
      offDressing();
      offDialogueClose();
      offDialogueOpt();
      offWorkbench();
      offAtlas();
      hudEventBus.clear();
    };
  }, [hudEventBus]);

  useEffect(() => {
    applyHeroDressingRef.current(activeDressingRecipe);
  }, [activeDressingRecipe]);

  const applyQualityPreset = (next: GraphicsQualityPresetId) => {
    setQuality(next);
    setLod(getGraphicsQualityProfile(next).chunkLod);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || waitingForAtlas) return;

    const worldW = manifest.grid.cols * manifest.grid.chunkSize;
    const worldH = manifest.grid.rows * manifest.grid.chunkSize;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    const pixelRatio = () => Math.min(window.devicePixelRatio || 1, 1.25, getGraphicsQualityProfile(qualityRef.current).maxPixelRatio);
    renderer.setPixelRatio(pixelRatio());
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.07;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x161816);

    const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
    sun.position.set(-320, 560, 420);
    const sky = new THREE.HemisphereLight(0xd9e8f5, 0x4d584e, 1.35);
    const rim = new THREE.DirectionalLight(0xd6eaff, 0.72);
    rim.position.set(280, 360, -420);
    scene.add(sun, sky, rim);

    const chunkGroup = new THREE.Group();
    scene.add(chunkGroup);

    // 阶段 2 古风动态氛围层（清单驱动水域波纹 Shader + 酒旗/竹木芦苇行波风动 + 桥栏只遮下身 + 分层夜灯）
    const atmosphere = createWorldAtmosphereLayer(manifest.lanterns, manifest.windZones, manifest.waterZones, {
      hideB01Placeholder: Boolean(manifest.chunks['c1_r1']?.sceneUrl) || manifest.worldId !== 'jianghu-suburb-01',
    });
    scene.add(atmosphere.group);

    // Wave 1 A 线：晴雪/炊烟/薄雾粒子系统 + 双态天气状态机 + 拱桥高差区间
    let weatherState = createWeatherState(weatherModeRef.current, targetSnowAmountRef.current);
    const bridgeZones = extractBridgeZonesFromManifest(manifest);
    const sampleBridgeLift = (wx: number, wy: number) => sampleBridgeElevationPx(wx, wy, bridgeZones);
    const weatherParticles = createWorldWeatherParticles();
    weatherParticles.setSmokeEmitters(deriveSmokeEmittersFromManifest(manifest));
    scene.add(weatherParticles.group);
    let appliedQuality: GraphicsQualityPresetId = qualityRef.current;

    const chunkGeo = new THREE.PlaneGeometry(manifest.grid.chunkSize, manifest.grid.chunkSize);
    const background = { painted: paintedChunkKeys(manifest), placeholder: null };
    const cache = new WorldChunkStreamCache<ChunkMeshResource | null>(manifest.grid, lodRef.current);
    let appliedGridFlag = showGridRef.current;

    // 通用多区域分层加载器：自动挂接 manifest.chunks 中所有带真实 sceneUrl/heightUrl/lightUrl 的区域（A01、B00、B01、A01~A06 共用）
    interface MountedRealRegion {
      offX: number;
      offY: number;
      width: number;
      height: number;
      lightData: ImageData | null;
      feet: THREE.Vector2[];
      mapFeet: THREE.Vector2[];
      backMat: THREE.ShaderMaterial;
      frontMat: THREE.ShaderMaterial | null;
      dispose: () => void;
    }
    const texLoader = new THREE.TextureLoader();
    const mountedRegions: MountedRealRegion[] = [];
    const pendingRegions = Object.values(manifest.chunks).filter(entry => entry.sceneUrl);
    let regionsDisposed = false;
    // 每帧只启动一个区域，优先视口内最近的块，再预取相邻一环。按贴图矩形兼容跨块旧图。
    const streamRegion = (cx: number, cy: number, halfW: number, halfH: number) => {
      let best = -1;
      let priority = Infinity;
      const size = manifest.grid.chunkSize;
      for (let i = 0; i < pendingRegions.length; i++) {
        const e = pendingRegions[i];
        const w = (e.sourceWidth ?? size) / 2;
        const h = (e.sourceHeight ?? size) / 2;
        const dx = Math.abs((e.sourceOffsetX ?? e.col * size) + w - cx);
        const dy = Math.abs((e.sourceOffsetY ?? e.row * size) + h - cy);
        const gap = Math.max(dx - w - halfW, dy - h - halfH);
        if (gap > size * manifest.grid.preloadMargin) continue;
        const score = (gap >= 0 ? worldW + worldH : 0) + Math.hypot(dx, dy);
        if (score < priority) { best = i; priority = score; }
      }
      if (best < 0) return;
      const [chunkEntry] = pendingRegions.splice(best, 1);
      if (!chunkEntry.sceneUrl) return;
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
      const snowSceneTex = chunkEntry.snowSceneUrl ? texLoader.load(chunkEntry.snowSceneUrl) : null;
      if (snowSceneTex) {
        snowSceneTex.colorSpace = THREE.SRGBColorSpace;
      }
      const snowMaskTex = chunkEntry.snowMaskUrl ? texLoader.load(chunkEntry.snowMaskUrl) : null;
      if (snowMaskTex) {
        snowMaskTex.generateMipmaps = false;
        snowMaskTex.minFilter = THREE.LinearFilter;
      }
      const feet = Array.from({ length: OCCLUSION_MAX_ACTORS }, () => new THREE.Vector2(-9999, -9999));
      const mapFeet = Array.from({ length: OCCLUSION_MAX_ACTORS }, () => new THREE.Vector2(-9999, -9999));
      const backMat = createDualStateGroundMaterial({
        sceneTex,
        heightTex,
        snowSceneTex,
        snowMaskTex,
        initialSnowAmount: weatherState.snowAmount,
        worldOriginPx: new THREE.Vector2(rox, roy),
        worldSizePx: new THREE.Vector2(rw, rh),
      });
      const frontMat = heightTex
        ? createDualStateOcclusionMaterial({
            sceneTex,
            heightTex,
            snowSceneTex,
            snowMaskTex,
            sizePx: new THREE.Vector2(rw, rh),
            worldOriginPx: new THREE.Vector2(rox, roy),
            worldSizePx: new THREE.Vector2(rw, rh),
            feet,
            mapFeet,
            risePx: rise,
            staturePx: 72,
            maxActors: OCCLUSION_MAX_ACTORS,
            initialSnowAmount: weatherState.snowAmount,
          })
        : null;
      const region: MountedRealRegion = {
        offX: rox,
        offY: roy,
        width: rw,
        height: rh,
        lightData: null,
        feet,
        mapFeet,
        backMat,
        frontMat,
        dispose: () => {},
      };
      const lightTex = chunkEntry.lightUrl
        ? texLoader.load(chunkEntry.lightUrl, (tex) => {
            if (regionsDisposed) return;
            const img = tex.image as HTMLImageElement;
            const c = document.createElement('canvas');
            c.width = Math.min(128, img.width);
            c.height = Math.min(128, img.height);
            const ctx = c.getContext('2d')!;
            ctx.drawImage(img, 0, 0, c.width, c.height);
            region.lightData = ctx.getImageData(0, 0, c.width, c.height);
          })
        : null;

      const geo = new THREE.PlaneGeometry(rw, rh);
      const backMesh = new THREE.Mesh(geo, region.backMat);
      backMesh.position.set(rox + rw / 2, -(roy + rh / 2), -200);
      scene.add(backMesh);

      let frontMesh: THREE.Mesh | null = null;
      if (frontMat) {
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
        snowSceneTex?.dispose();
        snowMaskTex?.dispose();
      };
      mountedRegions.push(region);
    };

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
      const mat = createDualStateGroundMaterial({
        sceneTex: texture,
        initialSnowAmount: weatherState.snowAmount,
        worldOriginPx: new THREE.Vector2(
          coord.col * manifest.grid.chunkSize,
          coord.row * manifest.grid.chunkSize
        ),
        worldSizePx: new THREE.Vector2(manifest.grid.chunkSize, manifest.grid.chunkSize),
      });
      const mesh = new THREE.Mesh(chunkGeo, mat);
      mesh.position.set(
        coord.col * manifest.grid.chunkSize + manifest.grid.chunkSize / 2,
        -(coord.row * manifest.grid.chunkSize + manifest.grid.chunkSize / 2),
        -400
      );
      mesh.visible = false;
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

    const disposeChunk = (res: ChunkMeshResource | null) => {
      if (!res) return;
      chunkGroup.remove(res.mesh);
      res.mesh.material.dispose();
      res.texture.dispose();
    };

    // 主角与 2 名跨块巡逻 NPC（均独立受光 + 参与 A01 多角色前景遮挡）
    const shadowTex = createSlantedShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(46, 32);
    const createdActorNodes: Array<{
      rig: ReturnType<typeof createWuxiaRig>;
      shadowMat: THREE.MeshBasicMaterial;
    }> = [];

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
      createdActorNodes.push({ rig, shadowMat });
      return { anchor, rig, shadow };
    };

    const hero = createActorNode('hero', ROLE_APPEARANCE_RECIPES.qingshanHero);
    // 开发态动态接入青衫剑客 V5 写实模型（生产包死代码消除，失败时自动保留默认剑客模型）；同时支持多素体易容换装。
    let qingshanHero: Swordsman | null = null;
    let qingshanDisposed = false;
    let qingshanDrawn = false;
    let qingshanAction: 'Draw' | 'Sheathe' | 'Attack' | 'Liuyun' | undefined;
    let liuyunReady = false;
    const trailPoints: MotionTrailPoint[] = [];
    const trailPool = Array.from({ length: 10 }, () => ({ grip: new THREE.Vector3(), tip: new THREE.Vector3(), age: 0 }));
    let trailCursor = 0;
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

    const modularHolder = new THREE.Group();
    modularHolder.rotation.x = Math.PI / 4;
    modularHolder.scale.setScalar(57.6);
    hero.anchor.add(modularHolder);
    let assembledHero: AssembledModularCharacter | null = null;
    let modularLoadToken = 0;
    let modularReadyTimer = 0;
    let modularMotionClip: BakedMotionClipV1 | null = null;
    let modularMotionClipId: string | null = null;
    const modularMotionDeltas: Record<string, THREE.Quaternion> = {};

    applyHeroDressingRef.current = (recipe: CharacterRecipeV1) => {
      const token = ++modularLoadToken;
      canvas.dataset.heroPreset = recipe.bodyPreset;
      canvas.dataset.heroRecipe = recipe.id;

      if (recipe.id === 'qingshan_swordsman') {
        if (assembledHero) {
          modularHolder.remove(assembledHero.root);
          assembledHero.dispose();
          assembledHero = null;
        }
        hero.rig.root.scale.setScalar(72 / 1.85);
        if (qingshanHero) {
          qingshanHero.root.visible = true;
          hero.rig.root.visible = false;
          setHeroModelLabel('青衫剑客 V5');
          canvas.dataset.hero = 'qingshan-v5';
        } else {
          hero.rig.root.visible = true;
          setHeroModelLabel('默认剑客');
          canvas.dataset.hero = 'fallback';
        }
        return;
      }

      if (qingshanHero) {
        qingshanHero.root.visible = false;
      }
      const presetTag = recipe.bodyPreset === 'female_01' ? 'Female_01' : 'Male_01';
      hero.rig.root.scale.setScalar((72 / 1.85) * (recipe.bodyPreset === 'female_01' ? 1.66 / 1.75 : 1));
      hero.rig.root.visible = !assembledHero;
      setHeroModelLabel(`正在装配 ${recipe.name} (${presetTag})…`);

      void assembleModularCharacter(recipe)
        .then((assembled) => {
          if (qingshanDisposed || token !== modularLoadToken) {
            assembled.dispose();
            return;
          }
          if (assembledHero) {
            modularHolder.remove(assembledHero.root);
            assembledHero.dispose();
          }
          assembledHero = assembled;
          modularMotionClip = null;
          modularMotionClipId = null;
          modularHolder.add(assembled.root);
          hero.rig.root.visible = false;
          setHeroModelLabel(`${recipe.name} (${presetTag})`);
          canvas.dataset.hero = `${recipe.id}-${recipe.bodyPreset}`;
        })
        .catch(() => {
          if (!qingshanDisposed && token === modularLoadToken) {
            hero.rig.root.visible = true;
            setHeroModelLabel(`${recipe.name} (回退模型)`);
          }
        });
    };

    void import('./qingshan')
      .then((m) => m.loadSwordsman('hero', 'v5'))
      .then((instance) => {
        if (qingshanDisposed) {
          instance.destroy();
          return;
        }
        qingshanHero = instance;
        qingshanHolder.add(instance.root);
        const usingQingshan = activeDressingIdRef.current === 'qingshan_swordsman';
        instance.root.visible = usingQingshan;
        if (usingQingshan) {
          hero.rig.root.visible = false;
          setHeroModelLabel('青衫剑客 V5');
          canvas.dataset.hero = 'qingshan-v5';
        }
        // 资产仍由同一角色实例装配；失败时保留通用 Attack，不阻塞大世界启动。
        void Promise.all((['fuyun', 'chuanlin', 'huifeng'] as const).map(async (part) => {
          const response = await fetch(`/visual-a01/jian-b1/v5-${part}.json`);
          if (!response.ok) throw new Error(`流云片段 ${part} 加载失败`);
          const data = await response.json();
          if (qingshanDisposed) return;
          instance.installSeriesPart(part, data);
        })).then(() => {
          if (qingshanDisposed) return;
          liuyunReady = Boolean(instance.series?.ready('fuyun') && instance.series.ready('chuanlin') && instance.series.ready('huifeng'));
        }).catch(() => {
          if (!qingshanDisposed) liuyunReady = false;
        });
      })
      .catch(() => {
        if (!qingshanDisposed) {
          setHeroModelLabel('默认剑客');
          canvas.dataset.hero = 'fallback';
        }
      });
    canvas.dataset.a01Art = a01Art;
    canvas.dataset.heroPreset = activeDressingRecipeRef.current.bodyPreset;
    canvas.dataset.heroRecipe = activeDressingRecipeRef.current.id;
    if (activeDressingIdRef.current !== 'qingshan_swordsman') {
      applyHeroDressingRef.current(activeDressingRecipeRef.current);
    }

    // 野外山贼/刀客战斗演练引擎与 3D 视觉载体（攻击前摇红圈 + 剑气刀光 + 掉落光柱）
    // 非默认城郊图集下仅保留落在可通行地面的敌方点位，避免野外固定坐标误落主城建筑/屋顶内部
    const combat = createWorldCombatEngine(
      manifest.worldId === 'jianghu-suburb-01'
        ? undefined
        : DEFAULT_WORLD_ENEMIES.filter((enemy) => isWorldPointWalkable(manifest, enemy.home))
    );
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
    // 每段四顶点、两三角形，固定索引和动态位置缓冲，挥剑时只改有效范围。
    const trailGeometry = new THREE.BufferGeometry();
    const trailPosition = new THREE.BufferAttribute(new Float32Array((trailPool.length - 1) * 12), 3);
    trailPosition.setUsage(THREE.DynamicDrawUsage);
    trailGeometry.setAttribute('position', trailPosition);
    const indices: number[] = [];
    for (let i = 0; i < trailPool.length - 1; i++) {
      const j = i * 4;
      indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
    }
    trailGeometry.setIndex(indices);
    const side = new THREE.Vector3();
    const base = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const trailMaterial = new THREE.MeshBasicMaterial({
      color: 0xb9f4ff,
      transparent: true,
      opacity: .72,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const trailMesh = new THREE.Mesh(trailGeometry, trailMaterial);
    trailMesh.frustumCulled = false;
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
      const useQingshanV5 = Boolean(qingshanHero && activeDressingIdRef.current === 'qingshan_swordsman');
      if (mode === 'sheathe') {
        if (!useQingshanV5 || qingshanAction || pendingStrike) return;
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
      if (useQingshanV5) {
        qingshanAction = !qingshanDrawn
          ? 'Draw'
          : liuyunReady && pendingStrike?.mode === 'combo'
            ? 'Liuyun'
            : 'Attack';
        qingshanElapsed = 0;
      } else {
        if (assembledHero) modularReadyTimer = 0.55;
        const result = combat.performHeroStrike(mode, { x: px, y: py }, yaw, {
          clear: (from, to) => isWorldPointWalkable(manifest, to) && isWorldSegmentClear(manifest, from, to),
          blade: false,
        });
        pendingStrike = null;
        if (result) lastSkillName = result.skillName;
      }
    };

    // Wave 1/2 B 线：20 人市井生态 + 7 只小动物漫游，默认优先异步替换为 MPFB2 53 骨写实模块化角色（消除积木人）
    const crowdGroup = new THREE.Group();
    scene.add(crowdGroup);
    const crowdSim = createCrowdSimulation(manifest, {
      router,
      getElevationPx: sampleBridgeLift,
    });

    // 为市井 20 名 NPC 建立低饱和明代市井多色系配方映射 + 并发限流队列（杜绝高饱和纯白肩领撞衫）
    const npcDyeOverrides: Record<string, Partial<CharacterRecipeV1['dye']>> = {
      'city-guard-sword-v1': { primary: '#2d3f4a', secondary: '#55656d', trim: '#8a693e' },
      'market-vendor-peach-v1': { primary: '#724642', secondary: '#9c7c6d', trim: '#a67b4b' },
      'market-vendor-amber-v1': { primary: '#634c37', secondary: '#8f7b62', trim: '#9c7742' },
      'market-vendor-tea-v1': { primary: '#3d5244', secondary: '#6c7c6d', trim: '#876840' },
      'inn-keeper-brocade-v1': { primary: '#4f3829', secondary: '#7c664f', trim: '#a37e42' },
      'scholar-indigo-v1': { primary: '#2b3b4f', secondary: '#5c6b7a', trim: '#74828f' },
      'town-villager-brown-v1': { primary: '#56493c', secondary: '#7c7060', trim: '#6f5c43' },
      'town-villager-indigo-v1': { primary: '#374857', secondary: '#61717d', trim: '#7c6a4a' },
      'villager-linen-v1': { primary: '#5c5546', secondary: '#827966', trim: '#736148' },
      'town-woman-ochre-v1': { primary: '#6f543b', secondary: '#96806a', trim: '#9e7644' },
      'town-woman-jade-v1': { primary: '#395750', secondary: '#69817a', trim: '#9b7946' },
      'town-woman-plum-v1': { primary: '#593b49', secondary: '#826773', trim: '#9a7445' },
      'traveler-cloak-v1': { primary: '#3d4549', secondary: '#636c70', trim: '#7d6343' },
    };
    const fallbackTownDyes: Array<Partial<CharacterRecipeV1['dye']>> = [
      { primary: '#594b3d', secondary: '#7d6f5e', trim: '#8b6a41' },
      { primary: '#374856', secondary: '#606f7a', trim: '#856e48' },
      { primary: '#445346', secondary: '#6a786b', trim: '#876d44' },
      { primary: '#63433e', secondary: '#8a6c64', trim: '#967247' },
      { primary: '#4c4640', secondary: '#726b62', trim: '#7e6a4b' },
      { primary: '#533e4b', secondary: '#7a6571', trim: '#947448' },
    ];
    const hashActorId = (id: string): number => {
      let h = 2166136261;
      for (let i = 0; i < id.length; i++) {
        h ^= id.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return Math.abs(h);
    };
    const pickNpcModularRecipe = (
      actorId: string,
      appearanceId: string,
      bodyPreset: 'male_01' | 'female_01'
    ): CharacterRecipeV1 | null => {
      const baseId =
        bodyPreset === 'female_01'
          ? appearanceId.includes('sword') || appearanceId.includes('guard')
            ? 'female_swordsman'
            : 'town_woman'
          : appearanceId.includes('guard')
            ? 'city_guard'
            : appearanceId.includes('keeper') || appearanceId.includes('scholar') || appearanceId.includes('vendor')
              ? 'shop_keeper'
              : appearanceId.includes('traveler')
                ? 'qingshan_swordsman'
                : 'town_villager';
      const tpl =
        ALL_PRESET_CHARACTER_RECIPES.find((r) => r.id === baseId) ??
        ALL_PRESET_CHARACTER_RECIPES.find((r) => r.bodyPreset === bodyPreset) ??
        ALL_PRESET_CHARACTER_RECIPES[0];
      if (!tpl) return null;
      const cloned = cloneCharacterRecipe(tpl);
      cloned.id = `crowd_${actorId}`;
      const dyePatch =
        npcDyeOverrides[appearanceId] ?? fallbackTownDyes[hashActorId(actorId) % fallbackTownDyes.length];
      if (dyePatch) {
        cloned.dye = { ...cloned.dye, ...dyePatch };
      }
      return cloned;
    };

    let activeModularLoads = 0;
    const modularLoadQueue: Array<{ run: () => void; cancel: () => void }> = [];
    const runQueuedModularLoad = <T,>(fn: () => Promise<T>): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        if (qingshanDisposed) {
          resolve(null as T);
          return;
        }
        const exec = () => {
          if (qingshanDisposed) {
            resolve(null as T);
            return;
          }
          activeModularLoads++;
          fn()
            .then(resolve, reject)
            .finally(() => {
              activeModularLoads--;
              const nextJob = modularLoadQueue.shift();
              if (nextJob) nextJob.run();
            });
        };
        if (activeModularLoads < 3) exec();
        else modularLoadQueue.push({ run: exec, cancel: () => resolve(null as T) });
      });

    const crowdRenderer = createCrowdRenderer(crowdGroup, {
      shadowTex,
      getElevationPx: sampleBridgeLift,
      sampleWindSway: (wx, wy) => {
        if (windModeRef.current === 'off') return 0;
        const w = sampleWindField(wx, wy, windTimeSec, DEFAULT_WIND_CONFIG, manifest.windZones);
        const boost = windModeRef.current === 'gust' ? 1.45 : 1;
        return (w.fx * 0.65 + w.fy * 0.35 + w.sway * 0.35) * 0.1 * boost;
      },
      loadModularAppearance: (actorId, appearanceId, bodyPreset) =>
        runQueuedModularLoad(async () => {
          if (qingshanDisposed) return null;
          const recipe = pickNpcModularRecipe(actorId, appearanceId, bodyPreset);
          if (!recipe) return null;
          const assembled = await assembleModularCharacter(recipe);
          if (qingshanDisposed) {
            assembled.dispose();
            return null;
          }
          return {
            object: assembled.root,
            applyPose: assembled.applyPose,
            dispose: assembled.dispose,
          };
        }),
    });

    // 踏雪脚印复用池（32 枚柔和青蓝雪印，积雪 >= 0.28 时随主角步履落印并在 5.5 秒内淡出）
    const maxFootprints = 32;
    const footprintGeo = new THREE.PlaneGeometry(14, 9);
    const footprintGroup = new THREE.Group();
    scene.add(footprintGroup);
    const footprintPool = Array.from({ length: maxFootprints }, () => {
      const mat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        color: 0x3b4d63,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(footprintGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 15;
      footprintGroup.add(mesh);
      return { mesh, mat, age: 99, maxAge: 5.5 };
    });
    let footprintCursor = 0;
    let footprintStepAccum = 0;
    let footprintLeftSide = 1;
    let lastFootprintX = 0;
    let lastFootprintY = 0;
    let footprintInit = false;

    // 50 人同屏性能压测池（47 名共享几何/材质的江湖侠客，连同主角共 50 档位兼容）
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
    const moteCanvas = document.createElement('canvas');
    moteCanvas.width = moteCanvas.height = 32;
    const ctx = moteCanvas.getContext('2d')!;
    const glow = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    glow.addColorStop(0, '#fff');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 32, 32);
    const moteMap = new THREE.CanvasTexture(moteCanvas);
    const moteMat = new THREE.PointsMaterial({
      map: moteMap, color: 0xe9dec4, size: 4, transparent: true, opacity: 0.45, depthWrite: false, alphaTest: 0.01,
    });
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
    let heroLiftPx = sampleBridgeLift(px, py);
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
    let latestNearbyNpc: CrowdInteractableNpc | null = null;
    const keys = new Set<string>();

    const openNpcDialogue = (npc: CrowdInteractableNpc) => {
      const cloned: CrowdInteractableNpc = { ...npc, lines: npc.lines.slice() };
      activeDialogueNpcRef.current = cloned;
      setActiveDialogue({
        npcId: cloned.id,
        name: cloned.name,
        title: cloned.title ? `〈${cloned.title}〉` : undefined,
        lines: cloned.lines.slice(0, 3),
        options: [
          { id: 'rumor', label: '打听临川近事', kind: 'rumor' },
          { id: 'close', label: '告辞离去', kind: 'close' },
        ],
      });
      hudEventBus.emit('npc:interact', { npcId: cloned.id });
    };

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
      const x = THREE.MathUtils.clamp(nx, 64, worldW - 64);
      const y = THREE.MathUtils.clamp(ny, 64, worldH - 64);
      if (!isWorldPointWalkable(manifest, { x, y })) return;
      px = x;
      py = y;
      heroLiftPx = sampleBridgeLift(px, py);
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
      if (e.code === 'KeyE' && !e.repeat && latestNearbyNpc) {
        openNpcDialogue(latestNearbyNpc);
      }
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
      const hitNpc = crowdSim.findNpcAtWorldPoint(wx, wy, 56);
      if (hitNpc) {
        openNpcDialogue(hitNpc);
        return;
      }
      if (activeDialogueNpcRef.current) {
        activeDialogueNpcRef.current = null;
        setActiveDialogue(null);
      }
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
        renderer.setPixelRatio(pixelRatio());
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
      weatherState = stepWeatherState(weatherState, targetSnowAmountRef.current, weatherModeRef.current, rawDt);
      const todLighting = computeSnowyAtmosphereLighting(timePhase, weatherState.snowAmount);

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
        const nextPos = stepWorldMovement(manifest, { x: px, y: py }, vx, vy, speed * dt);
        px = nextPos.x;
        py = nextPos.y;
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
      heroLiftPx = smoothActorElevation(heroLiftPx, sampleBridgeLift(px, py), rawDt);
      hero.anchor.position.set(px, -py + heroLiftPx, 20 + py * 0.01);

      const useQingshanV5 = Boolean(qingshanHero && activeDressingIdRef.current === 'qingshan_swordsman');
      if (useQingshanV5 && qingshanHero) {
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
              hero.anchor.position.set(px, -py + heroLiftPx, 20 + py * 0.01);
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
            const point = trailPool[trailCursor];
            trailCursor = (trailCursor + 1) % trailPool.length;
            point.grip.copy(sample.grip);
            point.tip.copy(sample.tip);
            point.age = 0;
            trailPoints.unshift(point);
            if (trailPoints.length > trailPool.length) trailPoints.pop();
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
      } else if (assembledHero) {
        if (modularReadyTimer > 0) modularReadyTimer = Math.max(0, modularReadyTimer - dt);
        assembledHero.root.rotation.y = yaw;
        const mPose = modularReadyTimer > 0 ? 'ready' : moving ? 'walk' : 'idle';
        const desiredClipId = modularReadyTimer > 0
          ? 'mocap.cc0.block.v1'
          : moving
            ? 'mocap.cc0.walk.v1'
            : 'loco.idle_guard.v1';
        if (modularMotionClipId !== desiredClipId) {
          modularMotionClipId = desiredClipId;
          modularMotionClip = null;
          void loadBakedMotionClip(desiredClipId).then((clip) => {
            if (modularMotionClipId === desiredClipId) modularMotionClip = clip;
          }).catch(() => {
            if (modularMotionClipId === desiredClipId) modularMotionClip = null;
          });
        }
        const heroWindSway =
          windModeRef.current === 'off'
            ? 0
            : (() => {
                const w = sampleWindField(px, py, windTimeSec, DEFAULT_WIND_CONFIG, manifest.windZones);
                const boost = windModeRef.current === 'gust' ? 1.45 : 1;
                return (w.fx * 0.65 + w.fy * 0.35 + w.sway * 0.35) * 0.11 * boost;
              })();
        if (modularMotionClip && modularMotionClip.durationSec > 0) {
          const phase = (elapsedSec % modularMotionClip.durationSec) / modularMotionClip.durationSec;
          applyBakedClipToModularActor(assembledHero, modularMotionClip, phase, modularMotionDeltas);
          // 动捕每帧重建基础骨姿，仅附加微风偏转，不再调用会清空整套骨骼的 applyPose。
          assembledHero.boneMap.get('spine_02')?.rotateZ(heroWindSway * 0.22);
        } else {
          assembledHero.applyPose(mPose, elapsedSec, heroWindSway);
        }
        applyIndependentLightTint(assembledHero.root, heroLight);
        trailPoints.length = 0;
      } else {
        hero.rig.root.rotation.y = yaw;
        applyWuxiaPose(hero.rig, moving ? 'walk' : 'idle', moving ? walkPhase : idlePhase);
        applyIndependentLightTint(hero.rig.root, heroLight);
        trailPoints.length = 0;
      }

      for (const point of trailPoints) point.age = Math.min(1, point.age + dt * 4.5);
      if (useQingshanV5 && shouldRenderMotionTrail(activeProfile.id) && trailPoints.length > 1 && (qingshanAction === 'Attack' || qingshanAction === 'Liuyun')) {
        for (let i = 1; i < trailPoints.length; i++) {
          const tip = trailPoints[i - 1].tip;
          const current = trailPoints[i];
          side.subVectors(current.tip, tip).cross(up);
          if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
          side.normalize().multiplyScalar(7 * (1 - current.age));
          base.copy(current.grip).lerp(current.tip, 0.22);
          const j = (i - 1) * 4;
          trailPosition.setXYZ(j, tip.x + side.x, tip.y + side.y, tip.z + side.z);
          trailPosition.setXYZ(j + 1, tip.x - side.x, tip.y - side.y, tip.z - side.z);
          trailPosition.setXYZ(j + 2, base.x - side.x, base.y - side.y, base.z - side.z);
          trailPosition.setXYZ(j + 3, base.x + side.x, base.y + side.y, base.z + side.z);
        }
        trailPosition.needsUpdate = true;
        trailGeometry.setDrawRange(0, (trailPoints.length - 1) * 6);
        trailMesh.visible = true;
        trailMaterial.opacity = qingshanAction === 'Liuyun' ? .84 : .58;
      } else {
        trailMesh.visible = false;
      }
      blockMesh.position.set(px, -py + heroLiftPx, 42 + py * .01);
      blockMesh.scale.setScalar(1 + (1 - combat.blockFlash / .24) * .5);
      blockMaterial.opacity = Math.max(0, combat.blockFlash / .24) * .82;
      hero.shadow.material.opacity = computeActorLightTint(heroLight).shadowOpacity;

      // 踏雪足印更新：积雪覆盖 >= 0.28 时随主角步行每 26px 交替落印，淡出后自动回收
      if (!footprintInit) {
        lastFootprintX = px;
        lastFootprintY = py;
        footprintInit = true;
      } else {
        const stepMoved = Math.hypot(px - lastFootprintX, py - lastFootprintY);
        if (weatherState.snowAmount >= 0.28 && stepMoved > 0.5 && stepMoved < 120) {
          footprintStepAccum += stepMoved;
          if (footprintStepAccum >= 26) {
            footprintStepAccum = 0;
            const slot = footprintPool[footprintCursor];
            footprintCursor = (footprintCursor + 1) % maxFootprints;
            const sideOff = footprintLeftSide * 5.5;
            footprintLeftSide = -footprintLeftSide;
            slot.age = 0;
            slot.mesh.position.set(
              px + Math.cos(yaw) * sideOff,
              -(py + Math.sin(yaw) * sideOff) + heroLiftPx,
              8 + py * 0.005
            );
            slot.mesh.rotation.z = -yaw;
            slot.mesh.visible = true;
          }
        }
        lastFootprintX = px;
        lastFootprintY = py;
      }
      for (const fp of footprintPool) {
        if (!fp.mesh.visible) continue;
        fp.age += dt;
        const lifeFrac = 1 - fp.age / fp.maxAge;
        const snowScale = THREE.MathUtils.clamp((weatherState.snowAmount - 0.18) / 0.45, 0, 1);
        if (lifeFrac <= 0 || snowScale <= 0.02) {
          fp.mesh.visible = false;
          fp.mat.opacity = 0;
        } else {
          fp.mat.opacity = lifeFrac * snowScale * 0.34;
        }
      }

      // 连续图集以实际网格为边界；超宽屏和单区域预览也不能缩到露出地图外侧。
      camera.zoom = Math.max(zoomRef.current, viewW / worldW, viewH / worldH);
      camera.updateProjectionMatrix();
      const halfW = viewW / 2 / camera.zoom;
      const halfH = viewH / 2 / camera.zoom;
      const camX = THREE.MathUtils.clamp(px, halfW, worldW - halfW);
      const camY = THREE.MathUtils.clamp(py, halfH, worldH - halfH);
      camera.position.x = camX;
      camera.position.y = -camY;
      camera.updateMatrixWorld();
      streamRegion(camX, camY, halfW, halfH);

      // 更新 20 人市井人群与小动物（含视野外骨骼冻结与过桥高差同步）
      const crowdStep = crowdSim.step({
        dt: rawDt,
        heroPos: { x: px, y: py },
        viewport: {
          minX: camX - halfW,
          maxX: camX + halfW,
          minY: camY - halfH,
          maxY: camY + halfH,
        },
        snowAmount: weatherState.snowAmount,
      });
      latestNearbyNpc = crowdStep.nearbyInteractable;
      const crowdRenderResult = crowdRenderer.update(crowdStep.actors, sampleWorldLight, rawDt);

      // 收集主角、野外山贼及最近市井行人脚点（含地面投影与高差抬升），喂给遮挡 Shader
      const activeFeet: Array<{ x: number; y: number; liftPx: number }> = [
        { x: px, y: py, liftPx: heroLiftPx },
      ];

      // 更新野外山贼 3D 载体、受击闪白、前摇红圈、剑气刀光与掉落光柱
      combat.enemies.forEach((enemy, idx) => {
        const vis = enemyVisuals[idx];
        vis.anchor.visible = enemy.state !== 'dead';
        if (!vis.anchor.visible) return;
        const enemyLift = sampleBridgeLift(enemy.pos.x, enemy.pos.y);
        vis.anchor.position.set(enemy.pos.x, -enemy.pos.y + enemyLift, 20 + enemy.pos.y * 0.01);
        vis.rig.root.rotation.y = enemy.yaw;
        const action = enemy.state === 'chase' ? 'walk' : enemy.state === 'windup' ? 'attack' : 'idle';
        applyWuxiaPose(vis.rig, action, action === 'walk' ? enemy.walkPhase : enemy.idlePhase);
        vis.warnRing.visible = enemy.state === 'windup';
        const enemyLight = enemy.hitFlashTimer > 0 ? 1.55 : sampleWorldLight(enemy.pos.x, enemy.pos.y);
        applyIndependentLightTint(vis.rig.root, Math.min(1, enemyLight));
        activeFeet.push({ x: enemy.pos.x, y: enemy.pos.y, liftPx: enemyLift });
      });

      if (crowdRenderResult.feet.length > 0) {
        const sortedCrowdFeet = crowdRenderResult.feet
          .slice()
          .sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py));
        for (const cf of sortedCrowdFeet) {
          activeFeet.push(cf);
        }
      }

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

      // 将视觉抬升脚点 feet (-liftPx) 与未抬升地面脚点 mapFeet 分别喂给双态前景遮挡 Shader
      for (const r of mountedRegions) {
        if (!r.frontMat) continue;
        r.frontMat.uniforms.heroIndex.value = -1;
        let count = 0;
        for (const f of activeFeet) {
          if (count >= OCCLUSION_MAX_ACTORS) break;
          // 与着色器的椭圆外接框一致，跨缝角色须同时进入相邻两块。
          const fy = f.y - f.liftPx;
          if (f.x + 133 >= Math.max(r.offX, camX - halfW) && f.x - 133 <= Math.min(r.offX + r.width, camX + halfW) &&
              fy + 122 >= Math.max(r.offY, camY - halfH) && fy - 183 <= Math.min(r.offY + r.height, camY + halfH)) {
            if (f === activeFeet[0]) r.frontMat.uniforms.heroIndex.value = count;
            r.feet[count].set(f.x - r.offX, f.y - f.liftPx - r.offY);
            r.mapFeet[count].set(f.x - r.offX, f.y - r.offY);
            count++;
          }
        }
        r.frontMat.uniforms.footCount.value = count;
        r.frontMat.visible = count > 0;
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

      const nextStats = cache.syncViewport(
        {
          minX: camX - halfW,
          maxX: camX + halfW,
          minY: camY - halfH,
          maxY: camY + halfH,
        },
        loadChunk,
        (res, visible) => {
          if (res) res.mesh.visible = visible;
        },
        disposeChunk,
        background
      );

      sun.color.setRGB(todLighting.sunColor[0], todLighting.sunColor[1], todLighting.sunColor[2]);
      sun.intensity = todLighting.sunIntensity;
      sky.intensity = todLighting.skyIntensity;
      const snowUniformParams = {
        snowAmount: weatherState.snowAmount,
        ambientTint: todLighting.ambientTint,
        timeSec: elapsedSec,
      };
      for (const r of mountedRegions) {
        updateDualStateSnowUniforms(r.backMat, snowUniformParams);
        if (r.frontMat) {
          updateDualStateSnowUniforms(r.frontMat, snowUniformParams);
        }
      }
      for (const child of chunkGroup.children) {
        const mesh = child as THREE.Mesh;
        if (mesh.material instanceof THREE.ShaderMaterial) {
          updateDualStateSnowUniforms(mesh.material, snowUniformParams);
        }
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
      weatherParticles.update({
        dt: rawDt,
        elapsedSec,
        cameraCenterX: camX,
        cameraCenterY: camY,
        viewportWidth: viewW / camera.zoom,
        viewportHeight: viewH / camera.zoom,
        weather: weatherState,
        windConfig,
        waterZones: manifest.waterZones,
        quality: qualityRef.current,
      });

      motes.position.set(camX, -camY, 0);
      moteMat.opacity = 0.45 * (1 - weatherState.snowfallIntensity * 0.72);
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

      const projectToScreen = (wx: number, wy: number, lift = 84) => ({
        sx: viewW / 2 + (wx - camX) * camera.zoom,
        sy: viewH / 2 + (wy - camY) * camera.zoom - lift * camera.zoom,
      });
      const heroScreen = projectToScreen(px, py, 84 + heroLiftPx);
      const plates: ProjectedNameplate[] = [
        {
          id: 'hero',
          label: activeDressingRecipeRef.current.name,
          title: '〈临川游侠〉',
          kind: 'hero' as const,
          screenX: heroScreen.sx,
          screenY: heroScreen.sy,
          hpRatio: combat.heroHp / combat.heroMaxHp,
        },
        ...combat.enemies
          .filter((en) => en.state !== 'dead')
          .map((en) => {
            const eLift = sampleBridgeLift(en.pos.x, en.pos.y);
            const p = projectToScreen(en.pos.x, en.pos.y, 84 + eLift);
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
        const fLift = sampleBridgeLift(fl.x, fl.y);
        const p = projectToScreen(fl.x, fl.y, 48 + prog * 42 + fLift);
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

      const bubbles = clampSpeechBubbles(projectCrowdBubbles(crowdStep.bubbles, {
        camX, camY, zoom: camera.zoom, viewW, viewH,
      }), viewW, viewH);
      attachmentRef.current?.sync({ nameplates: plates, floaters, bubbles });

      if (now - lastStatsReport > 200) {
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
          npcPositions: crowdStep.npcPositions,
          enemyPositions: combat.enemies
            .filter((en) => en.state !== 'dead')
            .map((en) => ({ id: en.template.id, x: en.pos.x, y: en.pos.y })),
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
        canvas.dataset.weatherMode = weatherState.mode;
        canvas.dataset.snowAmount = weatherState.snowAmount.toFixed(2);
        canvas.dataset.windMode = windModeRef.current;
        canvas.dataset.actorCount = String(crowdStressRef.current ? 50 : 3 + combat.enemies.filter((e) => e.state !== 'dead').length);
        canvas.dataset.crowdTotal = String(crowdStep.totalActors);
        canvas.dataset.crowdActive = String(crowdStep.activeSkeletonCount);
        canvas.dataset.crowdFrozen = String(crowdStep.frozenSkeletonCount);
        canvas.dataset.kills = String(combat.killCount);
        canvas.dataset.comboCount = String(combat.comboCount);
        canvas.dataset.lootCount = String(combat.lootCount);
        canvas.dataset.lastSkill = lastSkillName;
        canvas.dataset.heroAction = useQingshanV5
          ? (qingshanAction ?? (moving ? (running ? 'Run' : 'Walk') : 'Idle'))
          : (modularReadyTimer > 0 ? 'Attack' : moving ? (running ? 'Run' : 'Walk') : 'Idle');
        canvas.dataset.heroArmed = String(qingshanDrawn);
        canvas.dataset.heroPreset = activeDressingRecipeRef.current.bodyPreset;
        canvas.dataset.heroRecipe = activeDressingRecipeRef.current.id;
        canvas.dataset.source = manifest.sourceLabel;
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      qingshanDisposed = true;
      qingshanHero?.destroy();
      assembledHero?.dispose();
      assembledHero = null;
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('click', onClick);
      cache.clear(disposeChunk);
      atmosphere.dispose();
      weatherParticles.dispose();
      crowdRenderer.dispose();
      regionsDisposed = true;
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
      const actorGeos = new Set<THREE.BufferGeometry>();
      const actorMats = new Set<THREE.Material>();
      for (const actorNode of createdActorNodes) {
        actorMats.add(actorNode.shadowMat);
        actorNode.rig.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            if (obj.geometry) actorGeos.add(obj.geometry);
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m) actorMats.add(m);
            }
          }
        });
      }
      for (const g of actorGeos) g.dispose();
      for (const m of actorMats) m.dispose();
      shadowGeo.dispose();
      shadowTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      moteMap.dispose();
      footprintGeo.dispose();
      for (const fp of footprintPool) fp.mat.dispose();
      for (const pendingJob of modularLoadQueue.splice(0)) {
        pendingJob.cancel();
      }
      renderer.dispose();
    };
  }, [a01Art, a01NavVersion, manifest, router, hudEventBus, waitingForAtlas]);

  const comboStep = Math.min(3, Math.max(0, hudState.combatSummary.comboCount % 4)) as 0 | 1 | 2 | 3;

  return (
    <main className="court">
      <canvas
        ref={canvasRef}
        aria-label="大世界分块流式漫游"
        data-weather-mode={weatherMode}
      />
      <WorldHudOverlay
        manifest={manifest}
        heroPos={hudState.heroPos}
        heroPath={hudState.heroPath}
        npcPositions={hudState.npcPositions}
        enemyPositions={hudState.enemyPositions}
        attachmentRef={attachmentRef}
        zoneBanner={hudState.zoneBanner}
        combatSummary={hudState.combatSummary}
        onRouteTo={(wx, wy) => routeToRef.current(wx, wy)}
        hideMinimap
      />
      <WuxiaHudShowcase
        theme={hudTheme}
        onThemeChange={setHudTheme}
        hero={{
          name: activeDressingRecipe.name,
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
            onRouteTo={(wx, wy) => {
              hudEventBus.emit('minimap:route', { worldX: wx, worldY: wy });
              routeToRef.current(wx, wy);
            }}
          />
        }
        onAction={(action) => {
          hudEventBus.emit('skill:trigger', { action });
          if (action === 'combo' || action === 'dash' || action === 'sheathe') {
            heroActionRef.current(action);
          }
        }}
        onGuardChange={(guarding) => {
          guardRef.current = guarding;
          hudEventBus.emit('guard:change', { guarding });
        }}
        onMenuAction={(menuId) => {
          hudEventBus.emit('hud:menuAction', { menuId });
        }}
        atmosphere={{
          timeOfDay,
          weatherMode,
          snowAmount: targetSnowAmount,
        }}
        onTimeOfDayChange={(nextTod) => {
          hudEventBus.emit('timeOfDay:change', { timeOfDay: nextTod });
        }}
        onWeatherChange={(nextMode, nextSnow) => {
          hudEventBus.emit('weather:change', { weatherMode: nextMode, snowAmount: nextSnow });
        }}
        dressingOptions={dressingOptions}
        activeDressingId={activeDressingId}
        onSelectDressing={(recipeId) => {
          hudEventBus.emit('dressing:select', { recipeId });
        }}
        onOpenWorkbench={(target) => {
          hudEventBus.emit('workbench:open', { target });
        }}
        devDrawerSlot={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 12 }}>
              <a href="?preview=a01&art=props&hero=qingshan&rev=v5&v02=1">古城门 V2 · V5 双人明暗</a>
              {import.meta.env.DEV && <a href="?editor=map">地图编辑器</a>}
              {import.meta.env.DEV && <a href="?preview=character-workbench">角色工作台</a>}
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
                来源 {manifest.sourceLabel} · 同屏 {crowdStress ? 50 : 3} 人 · 市井 {hudState.npcPositions.length} 人 · 可见 {stats.visibleCount} / 缓存{' '}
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
              <button type="button" aria-pressed={windMode === 'gust'} onClick={() => setWindMode('gust')}>阵风</button>
              <button type="button" aria-pressed={windMode === 'paused'} onClick={() => setWindMode('paused')}>暂停风</button>
              <button type="button" aria-pressed={windMode === 'off'} onClick={() => setWindMode('off')}>无风</button>
            </div>
          </div>
        }
      />
      {activeDialogue ? (
        <div className="ha-shell-root">
          <HudNpcDialogue dialogue={activeDialogue} eventBus={hudEventBus} />
        </div>
      ) : null}
    </main>
  );
}
export default WorldStreamStage;
