import { useEffect, useState } from 'react';
import type {
  CombatLogEntry,
  ConnectionPhase,
  MonsterEntity,
  PlayerEntity,
} from '../state/gameTypes';

interface GameHudProps {
  phase: ConnectionPhase;
  accountName: string;
  wsUrl: string;
  localPlayerId: string;
  sceneId: string;
  pingMs: number | null;
  errorText: string;
  players: Record<string, PlayerEntity>;
  monsters: Record<string, MonsterEntity>;
  totalExp: number;
  totalGold: number;
  logs: CombatLogEntry[];
  attackReadyAt: number;
  attackCooldownMs: number;
  pressedKeys: Set<string>;
  onAttack: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
}

export function GameHud({
  phase,
  accountName,
  wsUrl,
  localPlayerId,
  sceneId,
  pingMs,
  errorText,
  players,
  monsters,
  totalExp,
  totalGold,
  logs,
  attackReadyAt,
  attackCooldownMs,
  pressedKeys,
  onAttack,
  onDisconnect,
  onReconnect,
}: GameHudProps) {
  const [cdRatio, setCdRatio] = useState(0);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const remain = attackReadyAt - performance.now();
      if (remain > 0) {
        setCdRatio(Math.min(1, remain / attackCooldownMs));
        raf = window.requestAnimationFrame(tick);
      } else {
        setCdRatio(0);
      }
    };
    if (attackReadyAt > performance.now()) {
      raf = window.requestAnimationFrame(tick);
    } else {
      setCdRatio(0);
    }
    return () => window.cancelAnimationFrame(raf);
  }, [attackReadyAt, attackCooldownMs]);

  const self = localPlayerId ? players[localPlayerId] : undefined;
  const playerCount = Object.keys(players).length;
  const activeMonsters = Object.values(monsters);
  const primaryMonster = activeMonsters[0] ?? null;

  const isKeyDown = (...codes: string[]) => codes.some((c) => pressedKeys.has(c));

  return (
    <div className="hud-layer">
      {/* 左上角：角色状态铭牌 */}
      <aside className="hud-hero-card">
        <div className="hero-portrait">
          <img src="/assets/hero-paladin.png" alt="圣殿骑士" />
        </div>
        <div className="hero-meta">
          <div className="hero-name-row">
            <span className="hero-name">{accountName}</span>
            <span className="hero-badge">圣殿骑士</span>
          </div>
          <div className="hero-sub">
            <span>ID: {localPlayerId || '—'}</span>
            <span>·</span>
            <span>坐标 ({self ? `${self.x}, ${self.y}` : '—'})</span>
          </div>
          <div className="hero-stats-row">
            <div className="stat-pill stat-exp">
              <span className="stat-label">EXP</span>
              <span className="stat-value">{totalExp}</span>
            </div>
            <div className="stat-pill stat-gold">
              <span className="stat-label">金币</span>
              <span className="stat-value">{totalGold}</span>
            </div>
            <div className="stat-pill stat-online">
              <span className={`status-dot ${phase === 'in_scene' ? 'is-ok' : 'is-warn'}`} />
              <span>{pingMs !== null ? `${pingMs}ms` : '连接中'}</span>
            </div>
          </div>
        </div>
      </aside>

      {/* 右上角：场景与在线概况 */}
      <div className="hud-scene-pill">
        <div className="scene-pill-title">暗黑遗迹 · {sceneId || 'default-scene'}</div>
        <div className="scene-pill-sub">
          在线冒险者 <strong>{playerCount}</strong> · 存活魔物 <strong>{activeMonsters.length}</strong>
        </div>
      </div>

      {/* 顶部中央：魔物目标血条 */}
      {primaryMonster ? (
        <section className="hud-boss-bar">
          <div className="boss-header">
            <span className="boss-title">深渊持炬恶魔</span>
            <span className="boss-id">
              {primaryMonster.monsterId} · ({primaryMonster.x}, {primaryMonster.y})
            </span>
          </div>
          <div className="boss-hp-track">
            <div
              className="boss-hp-fill"
              style={{
                width: `${Math.max(0, Math.min(100, (primaryMonster.health / primaryMonster.maxHealth) * 100))}%`,
              }}
            />
            <span className="boss-hp-text">
              HP {primaryMonster.health} / {primaryMonster.maxHealth}
            </span>
          </div>
        </section>
      ) : (
        <section className="hud-boss-cleared">遗迹魔物已肃清 · 可继续探索或双开测试联机同步</section>
      )}

      {/* 底部中央：暗黑 RPG 技能与操作快捷栏 */}
      <footer className="hud-action-dock">
        <div className="dock-keys">
          <div className={`keycap ${isKeyDown('KeyW', 'ArrowUp') ? 'is-active' : ''}`}>W</div>
          <div className="dock-keys-row">
            <div className={`keycap ${isKeyDown('KeyA', 'ArrowLeft') ? 'is-active' : ''}`}>A</div>
            <div className={`keycap ${isKeyDown('KeyS', 'ArrowDown') ? 'is-active' : ''}`}>S</div>
            <div className={`keycap ${isKeyDown('KeyD', 'ArrowRight') ? 'is-active' : ''}`}>D</div>
          </div>
          <div className="dock-caption">移动</div>
        </div>

        <div className="dock-divider" />

        <button
          type="button"
          className={`skill-slot ${cdRatio > 0 ? 'is-cooling' : ''}`}
          onClick={onAttack}
          title="快捷键 Space 或 J"
        >
          <span className="skill-icon">⚔</span>
          <span className="skill-name">烈焰重斩</span>
          <span className="skill-key">SPACE</span>
          {cdRatio > 0 ? (
            <span className="skill-cd-mask" style={{ height: `${Math.round(cdRatio * 100)}%` }} />
          ) : null}
        </button>

        <div className="dock-divider" />

        <div className="dock-controls">
          <button type="button" className="df-btn-ghost" onClick={onDisconnect}>
            退出遗迹
          </button>
        </div>
      </footer>

      {/* 右下角：战报日志流 */}
      <section className="hud-combat-log">
        <div className="log-header">战报记录</div>
        <div className="log-list">
          {logs.map((item) => (
            <div key={item.id} className={`log-item log-${item.kind}`}>
              <span className="log-time">{item.time}</span>
              <span className="log-text">{item.text}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 断线重连遮罩 */}
      {phase === 'disconnected' ? (
        <div className="disconnect-modal-backdrop">
          <div className="disconnect-modal">
            <span className="corner corner-tl" />
            <span className="corner corner-tr" />
            <span className="corner corner-bl" />
            <span className="corner corner-br" />
            <h2 className="disconnect-title">与遗迹的连接已中断</h2>
            <p className="disconnect-desc">
              {errorText || '服务端连接已关闭。宽限期内重新连接可恢复原角色位置。'}
            </p>
            <div className="disconnect-meta">
              账号：{accountName} · 网关：{wsUrl}
            </div>
            <div className="disconnect-actions">
              <button type="button" className="df-btn-primary" onClick={onReconnect}>
                立即重新连接
              </button>
              <button type="button" className="df-btn-ghost" onClick={onDisconnect}>
                返回登录门扉
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
