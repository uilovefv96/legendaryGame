import { NPCS_CONFIG } from '../data/gameData';

export interface NpcRuntimeState {
  id: string;
  name: string;
  waypoints: Array<{ x: number; y: number }>;
  speed: number;
  lines: string[];
  x: number;
  y: number;
  targetIdx: number;
  facingLeft: boolean;
  quoteIdx: number;
  nextQuoteAt: number;
  quoteUntil: number;
}

/** 城镇巡逻 NPC 状态机（数据源自 src/data/npcs.json）。 */
export class NpcPatrolSystem {
  private readonly npcs: NpcRuntimeState[];

  constructor(now: number) {
    this.npcs = NPCS_CONFIG.map((cfg) => {
      const start = cfg.waypoints[0] ?? { x: 0, y: 0 };
      return {
        id: cfg.id,
        name: cfg.name,
        waypoints: cfg.waypoints,
        speed: cfg.speed,
        lines: cfg.lines,
        x: start.x,
        y: start.y,
        targetIdx: cfg.waypoints.length > 1 ? 1 : 0,
        facingLeft: cfg.facingLeft,
        quoteIdx: 0,
        nextQuoteAt: now + cfg.initialQuoteDelayMs,
        quoteUntil: now + cfg.initialQuoteDelayMs + cfg.initialQuoteDurationMs,
      };
    });
  }

  update(dt: number, now: number): readonly NpcRuntimeState[] {
    for (const npc of this.npcs) {
      if (npc.waypoints.length > 1) {
        const target = npc.waypoints[npc.targetIdx];
        const dx = target.x - npc.x;
        const dy = target.y - npc.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.05) {
          npc.targetIdx = (npc.targetIdx + 1) % npc.waypoints.length;
        } else {
          const step = Math.min(dist, npc.speed * dt);
          npc.x += (dx / dist) * step;
          npc.y += (dy / dist) * step;
          npc.facingLeft = dx - dy < 0;
        }
      }

      if (npc.lines.length > 0 && now >= npc.nextQuoteAt) {
        npc.quoteIdx = (npc.quoteIdx + 1) % npc.lines.length;
        npc.quoteUntil = now + 4600;
        npc.nextQuoteAt = now + 7800 + Math.random() * 2600;
      }
    }
    return this.npcs;
  }
}
