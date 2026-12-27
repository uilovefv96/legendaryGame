import type { StreetPoint } from '../../state/streetNavigation';
import type { WorldStreamManifest } from './worldManifest';

export interface ProjectedNameplate {
  id: string;
  label: string;
  title?: string;
  kind: 'hero' | 'guard' | 'ally';
  screenX: number;
  screenY: number;
  hpRatio: number;
}

export interface WorldHudOverlayProps {
  manifest: WorldStreamManifest;
  heroPos: StreetPoint;
  heroPath: ReadonlyArray<StreetPoint>;
  npcPositions: ReadonlyArray<{ id: string; x: number; y: number }>;
  nameplates: ReadonlyArray<ProjectedNameplate>;
  onRouteTo: (wx: number, wy: number) => void;
}

const MAP_W = 192;
const MAP_H = 144;

/**
 * 大世界轻量化 React HUD 叠层：
 * - 角色头顶高清铭牌（HTML/CSS 锐利渲染，不随 WebGL 缩放发糊）；
 * - 右上角古风可点击小地图（实时显示 4×3 分块、竹溪水域、地标、NPC、主角与寻路折线，点击即跨块寻路）。
 */
export function WorldHudOverlay({
  manifest,
  heroPos,
  heroPath,
  npcPositions,
  nameplates,
  onRouteTo,
}: WorldHudOverlayProps) {
  const worldW = manifest.grid.cols * manifest.grid.chunkSize;
  const worldH = manifest.grid.rows * manifest.grid.chunkSize;

  const toMiniX = (wx: number) => (wx / worldW) * MAP_W;
  const toMiniY = (wy: number) => (wy / worldH) * MAP_H;

  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 20 }}>
      {/* 高清角色铭牌层 */}
      {nameplates.map((np) => (
        <div
          key={np.id}
          style={{
            position: 'absolute',
            left: np.screenX,
            top: np.screenY,
            transform: 'translate(-50%, -100%)',
            textAlign: 'center',
            whiteSpace: 'nowrap',
            textShadow: '0 1px 3px rgba(0,0,0,0.92)',
            fontFamily: '"Microsoft YaHei", sans-serif',
          }}
        >
          {np.title && (
            <div style={{ fontSize: 10, color: np.kind === 'hero' ? '#f3cf7a' : '#a8d5ba', lineHeight: 1.1 }}>
              {np.title}
            </div>
          )}
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: np.kind === 'hero' ? '#fff8e6' : np.kind === 'guard' ? '#ffd5c2' : '#d6f0ff',
              lineHeight: 1.2,
            }}
          >
            {np.label}
          </div>
          <div
            style={{
              width: 44,
              height: 3,
              margin: '2px auto 0',
              background: 'rgba(18, 14, 10, 0.78)',
              border: '1px solid rgba(220, 190, 128, 0.45)',
              borderRadius: 2,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${Math.round(np.hpRatio * 100)}%`,
                height: '100%',
                background: np.kind === 'hero' ? '#58d68d' : np.kind === 'guard' ? '#e5735c' : '#5dade2',
              }}
            />
          </div>
        </div>
      ))}

      {/* 古风可点击小地图 */}
      <div
        style={{
          position: 'fixed',
          top: 76,
          right: 14,
          width: MAP_W + 16,
          padding: 8,
          background: 'rgba(20, 17, 13, 0.84)',
          border: '1px solid rgba(212, 176, 106, 0.52)',
          borderRadius: 6,
          pointerEvents: 'auto',
          boxShadow: '0 4px 14px rgba(0, 0, 0, 0.48)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 11,
            color: '#e8d5ae',
            marginBottom: 4,
          }}
        >
          <span>大世界舆图</span>
          <span style={{ opacity: 0.75 }}>点击自动寻路</span>
        </div>
        <svg
          width={MAP_W}
          height={MAP_H}
          aria-label="大世界小地图"
          style={{ display: 'block', background: '#262924', borderRadius: 3, cursor: 'crosshair' }}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const wx = ((e.clientX - rect.left) / MAP_W) * worldW;
            const wy = ((e.clientY - rect.top) / MAP_H) * worldH;
            onRouteTo(wx, wy);
          }}
        >
          {/* 4×3 分块底格 */}
          {Array.from({ length: manifest.grid.cols }).map((_, c) =>
            Array.from({ length: manifest.grid.rows }).map((__, r) => (
              <rect
                key={`mg-${c}-${r}`}
                x={(c / manifest.grid.cols) * MAP_W}
                y={(r / manifest.grid.rows) * MAP_H}
                width={MAP_W / manifest.grid.cols}
                height={MAP_H / manifest.grid.rows}
                fill={c <= 1 && r === 0 ? 'rgba(130, 114, 88, 0.22)' : 'transparent'}
                stroke="rgba(218, 188, 122, 0.25)"
                strokeWidth={0.8}
              />
            ))
          )}

          {/* 水域与竹溪 */}
          {manifest.waterZones.map((wz) => (
            <rect
              key={wz.id}
              x={toMiniX(wz.minX)}
              y={toMiniY(wz.minY)}
              width={Math.max(2, toMiniX(wz.maxX - wz.minX))}
              height={Math.max(2, toMiniY(wz.maxY - wz.minY))}
              fill="rgba(56, 148, 174, 0.65)"
            />
          ))}

          {/* 寻路折线 */}
          {heroPath.length > 0 && (
            <polyline
              points={[heroPos, ...heroPath].map((pt) => `${toMiniX(pt.x).toFixed(1)},${toMiniY(pt.y).toFixed(1)}`).join(' ')}
              fill="none"
              stroke="#68f5a6"
              strokeWidth={1.6}
              strokeDasharray="3 2"
            />
          )}

          {/* 地标点 */}
          {manifest.landmarks.map((lm) => (
            <circle
              key={lm.id}
              cx={toMiniX(lm.x)}
              cy={toMiniY(lm.y)}
              r={2.8}
              fill="#f3c669"
              stroke="#1b150e"
              strokeWidth={0.8}
            />
          ))}

          {/* NPC 位置 */}
          {npcPositions.map((npc) => (
            <circle key={npc.id} cx={toMiniX(npc.x)} cy={toMiniY(npc.y)} r={2.4} fill="#6ec6ff" />
          ))}

          {/* 主角实时位置 */}
          <circle
            cx={toMiniX(heroPos.x)}
            cy={toMiniY(heroPos.y)}
            r={3.8}
            fill="#5cff9d"
            stroke="#0e2216"
            strokeWidth={1.2}
          />
        </svg>
      </div>
    </div>
  );
}
