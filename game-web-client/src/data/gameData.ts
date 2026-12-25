import itemsRaw from './items.json';
import monstersRaw from './monsters.json';
import npcsRaw from './npcs.json';
import questsRaw from './quests.json';
import skillsRaw from './skills.json';
import townMapRaw from './townMap.json';
import zonesRaw from './zones.json';

export interface BlockedRect {
  label: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TownMapConfig {
  sceneId: string;
  name: string;
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  blockedRects: BlockedRect[];
  iso: {
    stepX: number;
    stepY: number;
    originU: number;
    originV: number;
  };
  actorScale: {
    playerHeight: number;
    npcHeight: number;
  };
}

export interface MonsterMeta {
  name: string;
  spriteHeight: number;
  ringColor: number;
}

export interface NpcConfig {
  id: string;
  name: string;
  title: string;
  speed: number;
  facingLeft: boolean;
  initialQuoteDelayMs: number;
  initialQuoteDurationMs: number;
  waypoints: Array<{ x: number; y: number }>;
  lines: string[];
}

export type EquipSlotKey =
  | 'weapon'
  | 'helm'
  | 'armor'
  | 'belt'
  | 'boots'
  | 'ring'
  | 'pendant'
  | 'talisman';

export type ItemRarity = 'common' | 'fine' | 'rare' | 'epic' | 'legendary';

export interface ItemTemplate {
  id: string;
  name: string;
  slot: EquipSlotKey;
  rarity: ItemRarity;
  glyph: string;
  attack: number;
  hp: number;
  crit: number;
  desc: string;
  /** 装备强化等级（0~10，未强化时省略或为 0）。 */
  enhanceLevel?: number;
}

export interface ZoneLightConfig {
  u: number;
  v: number;
  radius: number;
  phase: number;
  color: string;
}

export type ZoneAmbientTone = 'town' | 'forest' | 'tomb';

export interface ZoneMonsterSpawn {
  monsterId: string;
  x: number;
  y: number;
  health: number;
  damage: number;
}

export interface ZoneConfig {
  id: string;
  name: string;
  seal: string;
  heading: string;
  subtitle: string;
  mapAsset: string;
  showTownNpcs: boolean;
  ambientTone: ZoneAmbientTone;
  spawn: { x: number; y: number };
  lights: ZoneLightConfig[];
  monsters: ZoneMonsterSpawn[];
}

export interface QuestConfig {
  id: string;
  title: string;
  giverNpcId: string;
  giverName: string;
  zoneId: string;
  targetLabel: string;
  targetMonsterIds: string[];
  requiredCount: number;
  rewardExp: number;
  rewardGold: number;
  rewardItemId?: string;
  brief: string;
}

export const TOWN_MAP_CONFIG: TownMapConfig = townMapRaw;
export const SKILLS_CONFIG = skillsRaw;
export const NPCS_CONFIG: NpcConfig[] = npcsRaw;
export const ZONES_CONFIG: ZoneConfig[] = zonesRaw as ZoneConfig[];
export const QUESTS_CONFIG: QuestConfig[] = questsRaw as QuestConfig[];
export const EQUIP_SLOTS = itemsRaw.slots as Array<{ key: EquipSlotKey; label: string }>;
export const ITEM_TEMPLATES = itemsRaw.templates as ItemTemplate[];

export function getZoneConfig(zoneId: string): ZoneConfig {
  return ZONES_CONFIG.find((z) => z.id === zoneId) ?? ZONES_CONFIG[0];
}

export function getQuestsByNpc(npcId: string): QuestConfig[] {
  return QUESTS_CONFIG.filter((q) => q.giverNpcId === npcId);
}

export const RARITY_META: Record<ItemRarity, { label: string; color: string; hex: number }> = {
  common: { label: '凡品', color: '#c8c4bc', hex: 0xc8c4bc },
  fine: { label: '良品', color: '#69db9c', hex: 0x69db9c },
  rare: { label: '灵品', color: '#6ec4ff', hex: 0x6ec4ff },
  epic: { label: '玄品', color: '#d08cff', hex: 0xd08cff },
  legendary: { label: '仙品', color: '#ffd166', hex: 0xffd166 },
};

function parseHexColor(raw: string, fallback: number): number {
  const parsed = Number.parseInt(raw, 16);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const defaultMonsterMeta: MonsterMeta = {
  name: monstersRaw.default.name,
  spriteHeight: monstersRaw.default.spriteHeight,
  ringColor: parseHexColor(monstersRaw.default.ringColor, 0xd9383a),
};

const monstersById: Record<string, MonsterMeta> = {};
for (const [id, entry] of Object.entries(monstersRaw.byId)) {
  monstersById[id] = {
    name: entry.name,
    spriteHeight: entry.spriteHeight,
    ringColor: parseHexColor(entry.ringColor, 0xd9383a),
  };
}

/** 按怪物 ID 读取客户端表现元数据，未知 ID 回落至默认配置。 */
export function getMonsterMeta(monsterId: string): MonsterMeta {
  return monstersById[monsterId] ?? defaultMonsterMeta;
}

export function getItemTemplate(id: string): ItemTemplate | undefined {
  return ITEM_TEMPLATES.find((t) => t.id === id);
}
