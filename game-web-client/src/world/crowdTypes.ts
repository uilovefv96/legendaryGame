import type { StreetPoint } from '../state/streetNavigation';

/** 市井 NPC 行为状态机枚举 */
export type CrowdBehaviorState = 'patrol' | 'pause' | 'chat' | 'vendor-call';

/** 市井小动物物种枚举 */
export type SmallAnimalSpecies = 'dog' | 'cat' | 'horse' | 'goose';

/** 头顶气泡语料分类 */
export type CrowdSpeechKind = 'rumor' | 'vendor' | 'chat' | 'weather';

/** 模拟层输出的单条头顶气泡数据（世界坐标 + 抬升高度） */
export interface CrowdBubbleData {
  actorId: string;
  speakerName: string;
  text: string;
  kind: CrowdSpeechKind;
  worldX: number;
  worldY: number;
  /** 头顶抬升高度（逻辑像素，含角色自身身高抬升 + 桥面高差 liftPx） */
  headLiftPx: number;
  opacity: number;
}

/** 市井 NPC 配方条目 */
export interface CrowdNpcRecipe {
  id: string;
  name: string;
  title?: string;
  roleArchetype: 'guard' | 'vendor' | 'villager' | 'keeper' | 'scholar' | 'traveler';
  appearanceId: string;
  bodyPreset: 'male_01' | 'female_01';
  atlasScope: 'city' | 'suburb' | 'all';
  speedPxPerSec: number;
  initialState: CrowdBehaviorState;
  speechPool: ReadonlyArray<{ text: string; kind: CrowdSpeechKind; snowOnly?: boolean }>;
  chatPartnerId?: string;
}

/** 市井小动物配方条目 */
export interface SmallAnimalRecipe {
  id: string;
  species: SmallAnimalSpecies;
  label: string;
  atlasScope: 'city' | 'suburb' | 'all';
  roamRadiusPx: number;
  speedPxPerSec: number;
  nearWater?: boolean;
}

/** 单帧渲染输出的人群/小动物实体快照 */
export interface CrowdActorFrame {
  id: string;
  kind: 'npc' | 'animal';
  name: string;
  title?: string;
  roleArchetype?: CrowdNpcRecipe['roleArchetype'];
  appearanceId?: string;
  bodyPreset?: 'male_01' | 'female_01';
  species?: SmallAnimalSpecies;
  state: CrowdBehaviorState | 'roam' | 'idle';
  x: number;
  y: number;
  /** 桥面或地形高度平滑抬升（逻辑像素，默认 0） */
  liftPx?: number;
  yaw: number;
  moving: boolean;
  walkPhase: number;
  idlePhase: number;
  /** 是否在摄像机视野（含 120px 缓冲圈）内；false 时渲染层必须跳过骨骼与材质更新 */
  inView: boolean;
}

/** 可交互 NPC 快照（供点击或靠近唤起对话框） */
export interface CrowdInteractableNpc {
  id: string;
  name: string;
  title?: string;
  roleArchetype: CrowdNpcRecipe['roleArchetype'];
  lines: string[];
  worldX: number;
  worldY: number;
  distancePx: number;
}

/** 人群模拟单步输出汇总 */
export interface CrowdSimulationStepResult {
  actors: CrowdActorFrame[];
  bubbles: CrowdBubbleData[];
  npcPositions: Array<{ id: string; x: number; y: number }>;
  totalActors: number;
  activeSkeletonCount: number;
  frozenSkeletonCount: number;
  nearbyInteractable: CrowdInteractableNpc | null;
}

/** 出生点与巡逻航点解析结果 */
export interface ResolvedActorSpawn {
  id: string;
  spawnPoint: StreetPoint;
  waypoints: StreetPoint[];
}

export interface ResolvedCrowdSpawnPlan {
  npcs: Record<string, ResolvedActorSpawn>;
  animals: Record<string, ResolvedActorSpawn>;
}

/** 人群模拟初始化选项 */
export interface CrowdSimulationOptions {
  npcs?: ReadonlyArray<CrowdNpcRecipe>;
  animals?: ReadonlyArray<SmallAnimalRecipe>;
  router?: (start: StreetPoint, end: StreetPoint) => StreetPoint[];
  seed?: number;
  /** 桥面/地形高差采样回调（避免直接依赖未合流的天气模块） */
  getElevationPx?: (wx: number, wy: number) => number;
}

/** 人群模拟单步入参 */
export interface CrowdSimulationStepParams {
  dt: number;
  heroPos: StreetPoint;
  viewport: { minX: number; maxX: number; minY: number; maxY: number };
  snowAmount: number;
}

/** 人群模拟控制器接口 */
export interface CrowdSimulationController {
  step(params: CrowdSimulationStepParams): CrowdSimulationStepResult;
  findNpcAtWorldPoint(wx: number, wy: number, maxDistPx?: number): CrowdInteractableNpc | null;
  getNpcCount(): number;
  getAnimalCount(): number;
}
