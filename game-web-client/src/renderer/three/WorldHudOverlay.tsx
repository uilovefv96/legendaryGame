import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import type { HudBubbleViewItem } from '../../components/hud';
import type { StreetPoint } from '../../state/streetNavigation';
import type { WorldStreamManifest } from './worldManifest';

export interface ProjectedNameplate {
  id: string;
  label: string;
  title?: string;
  kind: 'hero' | 'guard' | 'ally' | 'enemy';
  screenX: number;
  screenY: number;
  hpRatio: number;
}

export interface ProjectedFloater {
  id: string;
  text: string;
  screenX: number;
  screenY: number;
  crit: boolean;
  kind: 'damage' | 'loot' | 'heal';
  opacity: number;
}

interface AttachmentFrame {
  nameplates: readonly ProjectedNameplate[];
  floaters: readonly ProjectedFloater[];
  bubbles: readonly HudBubbleViewItem[];
}

export interface WorldHudHandle {
  sync: (frame: AttachmentFrame) => void;
}

export interface WorldHudOverlayProps {
  attachmentRef: Ref<WorldHudHandle>;
  manifest: WorldStreamManifest;
  heroPos: StreetPoint;
  heroPath: ReadonlyArray<StreetPoint>;
  npcPositions: ReadonlyArray<{ id: string; x: number; y: number }>;
  enemyPositions?: ReadonlyArray<{ id: string; x: number; y: number }>;

  zoneBanner?: string;
  combatSummary?: {
    comboCount: number;
    killCount: number;
    silver: number;
    lootCount: number;
    dashCooldown: number;
    lastSkill: string;
  };
  onRouteTo: (wx: number, wy: number) => void;
  /** 挂载正式端游 HUD 时隐藏旧独立小地图卡片，改由 WorldMinimapSvg 嵌入正式舆图槽位。 */
  hideMinimap?: boolean;
}

const MAP_W = 192;
const MAP_H = 144;

export interface WorldMinimapSvgProps {
  manifest: WorldStreamManifest;
  heroPos: StreetPoint;
  heroPath: ReadonlyArray<StreetPoint>;
  npcPositions: ReadonlyArray<{ id: string; x: number; y: number }>;
  enemyPositions?: ReadonlyArray<{ id: string; x: number; y: number }>;
  onRouteTo: (wx: number, wy: number) => void;
}

/** 可嵌入正式端游 HUD 右上舆图框的古风可点击小地图 SVG。 */
export function WorldMinimapSvg({
  manifest,
  heroPos,
  heroPath,
  npcPositions,
  enemyPositions = [],
  onRouteTo,
}: WorldMinimapSvgProps) {
  const worldW = manifest.grid.cols * manifest.grid.chunkSize;
  const worldH = manifest.grid.rows * manifest.grid.chunkSize;
  const toMiniX = (wx: number) => (wx / worldW) * MAP_W;
  const toMiniY = (wy: number) => (wy / worldH) * MAP_H;

  return (
    <svg
      width={MAP_W}
      height={MAP_H}
      aria-label="大世界小地图"
      style={{ display: 'block', background: 'rgba(20, 26, 32, 0.42)', borderRadius: 2, cursor: 'crosshair', width: '100%', height: 'auto' }}
      viewBox={`0 0 ${MAP_W} ${MAP_H}`}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const wx = ((e.clientX - rect.left) / rect.width) * worldW;
        const wy = ((e.clientY - rect.top) / rect.height) * worldH;
        onRouteTo(wx, wy);
      }}
    >
      {Array.from({ length: manifest.grid.cols }).map((_, c) =>
        Array.from({ length: manifest.grid.rows }).map((__, r) => (
          <rect
            key={`mg-${c}-${r}`}
            x={(c / manifest.grid.cols) * MAP_W}
            y={(r / manifest.grid.rows) * MAP_H}
            width={MAP_W / manifest.grid.cols}
            height={MAP_H / manifest.grid.rows}
            fill={
              c <= 1 && r === 0
                ? 'rgba(218, 224, 232, 0.12)'
                : r === 1 && c >= 1 && c <= 2
                  ? 'rgba(104, 184, 162, 0.14)'
                  : 'transparent'
            }
            stroke="rgba(236, 241, 246, 0.18)"
            strokeWidth={0.75}
          />
        ))
      )}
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
      {heroPath.length > 0 && (
        <polyline
          points={[heroPos, ...heroPath].map((pt) => `${toMiniX(pt.x).toFixed(1)},${toMiniY(pt.y).toFixed(1)}`).join(' ')}
          fill="none"
          stroke="#68f5a6"
          strokeWidth={1.6}
          strokeDasharray="3 2"
        />
      )}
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
      {npcPositions.map((npc) => (
        <circle key={npc.id} cx={toMiniX(npc.x)} cy={toMiniY(npc.y)} r={2.4} fill="#6ec6ff" />
      ))}
      {enemyPositions.map((en) => (
        <circle key={en.id} cx={toMiniX(en.x)} cy={toMiniY(en.y)} r={2.6} fill="#ff6655" />
      ))}
      <circle
        cx={toMiniX(heroPos.x)}
        cy={toMiniY(heroPos.y)}
        r={3.8}
        fill="#5cff9d"
        stroke="#0e2216"
        strokeWidth={1.2}
      />
    </svg>
  );
}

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
  enemyPositions = [],
  attachmentRef,
  zoneBanner = '',
  combatSummary,
  onRouteTo,
  hideMinimap = false,
}: WorldHudOverlayProps) {
  // 帧循环只写合成属性。React 异步挂载时由 ref 补写最新位置，避免首帧闪到原点。
  const nodes = useRef(new Map<string, HTMLDivElement>());
  const latest = useRef<AttachmentFrame>({ nameplates: [], floaters: [], bubbles: [] });
  const [content, setContent] = useState(latest.current);
  const { nameplates, floaters, bubbles } = content;
  function place(key: string, item: { screenX: number; screenY: number; opacity?: number }) {
    const el = nodes.current.get(key);
    if (!el) return;
    el.style.transform = `translate3d(${item.screenX}px, ${item.screenY}px, 0) translate(-50%, -100%)`;
    if (item.opacity !== undefined) el.style.opacity = String(item.opacity);
  }
  function bind(key: string) {
    return (el: HTMLDivElement | null) => {
      if (!el) { nodes.current.delete(key); return; }
      nodes.current.set(key, el);
      const frame = latest.current;
      const item = frame.nameplates.find(p => `plate:${p.id}` === key)
        ?? frame.floaters.find(f => `float:${f.id}` === key)
        ?? frame.bubbles.find(b => `bubble:${b.actorId}` === key);
      if (item) place(key, item);
    };
  }
  useImperativeHandle(attachmentRef, () => ({
    sync(frame) {
      const prev = latest.current;
      latest.current = frame;
      for (const p of frame.nameplates) place(`plate:${p.id}`, p);
      for (const f of frame.floaters) place(`float:${f.id}`, f);
      for (const b of frame.bubbles) place(`bubble:${b.actorId}`, b);
      if (frame.nameplates.length !== prev.nameplates.length || frame.floaters.length !== prev.floaters.length ||
          frame.bubbles.length !== prev.bubbles.length || frame.nameplates.some((p, i) => {
            const old = prev.nameplates[i];
            return p.id !== old.id || p.label !== old.label || p.title !== old.title || p.kind !== old.kind || p.hpRatio !== old.hpRatio;
          }) || frame.floaters.some((f, i) => {
            const old = prev.floaters[i];
            return f.id !== old.id || f.text !== old.text || f.crit !== old.crit || f.kind !== old.kind;
          }) || frame.bubbles.some((b, i) => {
            const old = prev.bubbles[i];
            return b.actorId !== old.actorId || b.text !== old.text || b.speakerName !== old.speakerName || b.kind !== old.kind;
          })) setContent(frame);
    },
  }), []);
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
          ref={bind(`plate:${np.id}`)}
          style={{
            position: 'absolute',
            left: 0, top: 0, transition: 'none',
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
              color:
                np.kind === 'hero'
                  ? '#fff8e6'
                  : np.kind === 'enemy'
                    ? '#ff9d8a'
                    : np.kind === 'guard'
                      ? '#ffd5c2'
                      : '#d6f0ff',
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
                background:
                  np.kind === 'hero'
                    ? '#58d68d'
                    : np.kind === 'enemy'
                      ? '#e74c3c'
                      : np.kind === 'guard'
                        ? '#e5735c'
                        : '#5dade2',
              }}
            />
          </div>
        </div>
      ))}

      {/* 伤害与拾取飘字层 */}
      {floaters.map((fl) => (
        <div
          key={fl.id}
          ref={bind(`float:${fl.id}`)}
          style={{
            position: 'absolute',
            left: 0, top: 0, transition: 'none',
            fontSize: fl.crit ? 17 : fl.kind === 'loot' ? 13 : 14,
            fontWeight: 700,
            color: fl.kind === 'loot' ? '#7ef5b4' : fl.crit ? '#ffd452' : '#fff3db',
            textShadow: '0 2px 4px rgba(0, 0, 0, 0.92)',
            whiteSpace: 'nowrap',
          }}
        >
          {fl.text}
        </div>
      ))}

      <div className="ha-speech-layer" aria-live="off">
        {bubbles.map(b => (
          <div key={b.actorId} ref={bind(`bubble:${b.actorId}`)} className="ha-speech-pill"
            data-testid={`wh-speech-bubble-${b.actorId}`} data-speech-kind={b.kind}
            style={{ left: 0, top: 0, transition: 'none', color: 'var(--ha-text, #fff3db)' }}>
            <span className="ha-speech-speaker">{b.speakerName}：</span>
            <span className="ha-speech-text">{b.text}</span>
            <i className="ha-speech-pointer" aria-hidden="true" />
          </div>
        ))}
      </div>

      {/* 古风区域切换水墨轻雾浮层 */}
      {zoneBanner && (
        <div
          data-testid="zone-banner"
          style={{
            position: 'fixed',
            top: 84,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '7px 28px',
            background: 'linear-gradient(90deg, rgba(18,23,29,0), rgba(18,23,29,0.34) 22%, rgba(18,23,29,0.34) 78%, rgba(18,23,29,0))',
            borderTop: '1px solid rgba(236, 241, 246, 0.34)',
            borderBottom: '1px solid rgba(236, 241, 246, 0.34)',
            backdropFilter: 'blur(4px)',
            color: '#f5f7f9',
            fontSize: 19,
            letterSpacing: 6,
            fontFamily: '"STKaiti", "KaiTi", "SimSun", serif',
            textShadow: '0 1px 3px rgba(8, 12, 18, 0.92), 0 0 10px rgba(8, 12, 18, 0.5)',
          }}
        >
          {zoneBanner}
        </div>
      )}

      {/* 古风可点击小地图（挂载正式 HUD 时交由右上舆图槽渲染） */}
      {!hideMinimap && (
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

          {/* 野外山贼红点 */}
          {enemyPositions.map((en) => (
            <circle key={en.id} cx={toMiniX(en.x)} cy={toMiniY(en.y)} r={2.6} fill="#ff6655" />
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

        {combatSummary && (
          <div
            style={{
              marginTop: 6,
              paddingTop: 5,
              borderTop: '1px solid rgba(212, 176, 106, 0.25)',
              fontSize: 11,
              color: '#e6d6b5',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>击退 {combatSummary.killCount} · 银两 {combatSummary.silver}</span>
              <span style={{ color: '#ffd466' }}>
                {combatSummary.comboCount > 0 ? `${combatSummary.comboCount} 连击` : '待机'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', opacity: 0.82 }}>
              <span>{combatSummary.lastSkill || 'J 连击 · K 格挡 · 1 突进'}</span>
              <span>
                {combatSummary.dashCooldown > 0 ? `突进 ${combatSummary.dashCooldown.toFixed(1)}s` : '突进就绪'}
              </span>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
