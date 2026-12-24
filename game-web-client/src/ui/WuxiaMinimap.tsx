import { TOWN_MAP_CONFIG } from '../data/gameData';
import type { GroundLootItem, MonsterEntity, PlayerEntity } from '../state/gameTypes';
import { isTownWalkable } from '../state/pathfinding';

interface WuxiaMinimapProps {
  localPlayerId: string;
  players: Record<string, PlayerEntity>;
  monsters: Record<string, MonsterEntity>;
  groundLoot: GroundLootItem[];
  onWalkToGrid: (gx: number, gy: number) => void;
  onClose: () => void;
}

/**
 * 右上角水墨小地图（快捷键 M 开关）：显示地形可走区、侠客、恶客、掉落光点，点击可寻路。
 */
export function WuxiaMinimap({
  localPlayerId,
  players,
  monsters,
  groundLoot,
  onWalkToGrid,
  onClose,
}: WuxiaMinimapProps) {
  const { minX, maxX, minY, maxY } = TOWN_MAP_CONFIG.bounds;
  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;

  const cells: Array<{ x: number; y: number; walkable: boolean }> = [];
  for (let y = maxY; y >= minY; y--) {
    for (let x = minX; x <= maxX; x++) {
      cells.push({ x, y, walkable: isTownWalkable(x, y) });
    }
  }

  return (
    <aside className="wx-minimap-card">
      <div className="wx-minimap-head">
        <span>{TOWN_MAP_CONFIG.name} · 舆图</span>
        <button type="button" className="wx-mini-close" onClick={onClose} title="快捷键 M">
          ✕
        </button>
      </div>

      <div
        className="wx-minimap-grid"
        style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}
      >
        {cells.map((cell) => {
          const isSelf = localPlayerId && players[localPlayerId]?.x === cell.x && players[localPlayerId]?.y === cell.y;
          const hasAlly = Object.values(players).some(
            (p) => p.playerId !== localPlayerId && p.x === cell.x && p.y === cell.y
          );
          const hasMonster = Object.values(monsters).some((m) => m.x === cell.x && m.y === cell.y);
          const hasLoot = groundLoot.some((l) => l.x === cell.x && l.y === cell.y);

          return (
            <button
              key={`${cell.x},${cell.y}`}
              type="button"
              className={`wx-map-cell ${cell.walkable ? 'is-walkable' : 'is-water'}`}
              onClick={() => cell.walkable && onWalkToGrid(cell.x, cell.y)}
              title={`(${cell.x}, ${cell.y}) ${cell.walkable ? '点击踏雪前往' : '溪水不可涉足'}`}
            >
              {isSelf ? <i className="wx-map-dot is-self" /> : null}
              {!isSelf && hasAlly ? <i className="wx-map-dot is-ally" /> : null}
              {hasMonster ? <i className="wx-map-dot is-monster" /> : null}
              {hasLoot ? <i className="wx-map-dot is-loot" /> : null}
            </button>
          );
        })}
      </div>

      <div className="wx-minimap-legend">
        <span><i className="wx-map-dot is-self" /> 自身</span>
        <span><i className="wx-map-dot is-ally" /> 同城</span>
        <span><i className="wx-map-dot is-monster" /> 恶客</span>
        <span><i className="wx-map-dot is-loot" /> 宝光</span>
      </div>
    </aside>
  );
}
