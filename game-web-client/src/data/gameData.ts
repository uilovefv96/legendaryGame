import monstersRaw from './monsters.json';
import npcsRaw from './npcs.json';
import skillsRaw from './skills.json';
import townMapRaw from './townMap.json';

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
}

export interface MonsterMeta {
  name: string;
  spriteHeight: number;
  ringColor: number;
}

export interface NpcConfig {
  id: string;
  name: string;
  speed: number;
  facingLeft: boolean;
  initialQuoteDelayMs: number;
  initialQuoteDurationMs: number;
  waypoints: Array<{ x: number; y: number }>;
  lines: string[];
}

export const TOWN_MAP_CONFIG: TownMapConfig = townMapRaw;
export const SKILLS_CONFIG = skillsRaw;
export const NPCS_CONFIG: NpcConfig[] = npcsRaw;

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
