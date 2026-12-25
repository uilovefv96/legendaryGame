import type { EquipSlotKey, ItemTemplate } from '../data/gameData';
import type { DirectionCode } from '../protocol/protoMessages';
import type { FeelTier } from '../renderer/feel';

export type ConnectionPhase =
  | 'idle'
  | 'connecting'
  | 'authenticating'
  | 'entering'
  | 'in_scene'
  | 'disconnected';

export type ClientRunMode = 'online' | 'preview';

export interface PlayerEntity {
  playerId: string;
  x: number;
  y: number;
  lastInputSequence: number;
  facing: DirectionCode;
}

export interface MonsterEntity {
  monsterId: string;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
}

export interface GroundLootItem {
  id: number;
  x: number;
  y: number;
  item: ItemTemplate;
  droppedAt: number;
}

export interface InventoryState {
  equipped: Partial<Record<EquipSlotKey, ItemTemplate>>;
  bag: ItemTemplate[];
}

export interface CombatLogEntry {
  id: number;
  time: string;
  kind: 'system' | 'combat' | 'reward' | 'error';
  text: string;
}

export interface SlashEffect {
  id: number;
  x: number;
  y: number;
  direction: DirectionCode;
  startedAt: number;
  durationMs: number;
  color: string;
}

export interface SwordProjectile {
  id: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  arcOffset: number;
  startedAt: number;
  durationMs: number;
}

export interface ClickRipple {
  id: number;
  wx: number;
  wy: number;
  startedAt: number;
  durationMs: number;
}

export interface DashAfterimage {
  id: number;
  wx: number;
  wy: number;
  facingLeft: boolean;
  startedAt: number;
  durationMs: number;
}

export interface FloatingTextEffect {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  scale: number;
  startedAt: number;
  durationMs: number;
}

export interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  startedAt: number;
  durationMs: number;
}

export interface AttackLungeState {
  startedAt: number;
  direction: DirectionCode;
}

/** BOSS 地面红圈预警技能状态。 */
export interface BossTelegraph {
  id: number;
  casterId: string;
  x: number;
  y: number;
  radiusTiles: number;
  startedAt: number;
  durationMs: number;
  damage: number;
  label: string;
  resolved: boolean;
}

export type QuestStatus = 'available' | 'active' | 'completed' | 'claimed';

export interface QuestProgress {
  questId: string;
  status: QuestStatus;
  progress: number;
}

export interface VisualEffectsState {
  slashes: SlashEffect[];
  projectiles: SwordProjectile[];
  clickRipples: ClickRipple[];
  afterimages: DashAfterimage[];
  floatingTexts: FloatingTextEffect[];
  sparks: SparkParticle[];
  telegraphs: BossTelegraph[];
  hitFlashByMonster: Record<string, number>;
  attackLungeByPlayer: Record<string, AttackLungeState>;
  feelSignals: FeelTier[];
  flySwordUntil: number;
  levelUpUntil: number;
}

export interface RealmInfo {
  index: number;
  name: string;
  nextExp: number;
  prevExp: number;
}

const REALMS: Array<{ name: string; minExp: number }> = [
  { name: '炼气一层', minExp: 0 },
  { name: '炼气大圆满', minExp: 100 },
  { name: '筑基初期', minExp: 300 },
  { name: '金丹大道', minExp: 600 },
  { name: '元婴老祖', minExp: 1000 },
];

export function getRealmInfo(totalExp: number): RealmInfo {
  let idx = 0;
  for (let i = REALMS.length - 1; i >= 0; i--) {
    if (totalExp >= REALMS[i].minExp) {
      idx = i;
      break;
    }
  }
  const current = REALMS[idx];
  const next = REALMS[idx + 1];
  return {
    index: idx,
    name: current.name,
    prevExp: current.minExp,
    nextExp: next ? next.minExp : current.minExp + 500,
  };
}
