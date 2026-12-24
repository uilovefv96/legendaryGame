import { useEffect, useState } from 'react';
import { getMonsterMeta, SKILLS_CONFIG, TOWN_MAP_CONFIG } from '../data/gameData';
import type { WeatherMode } from '../renderer/WuxiaPixiStage';
import {
  getRealmInfo,
  type CombatLogEntry,
  type ConnectionPhase,
  type MonsterEntity,
  type PlayerEntity,
} from '../state/gameTypes';

interface WuxiaHudProps {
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
  swordsRainReadyAt: number;
  swordsRainCooldownMs: number;
  dashReadyAt: number;
  dashCooldownMs: number;
  flightReadyAt: number;
  flightCooldownMs: number;
  pressedKeys: Set<string>;
  weather: WeatherMode;
  muted: boolean;
  onToggleWeather: () => void;
  onToggleMute: () => void;
  onAttack: () => void;
  onCastSwordsRain: () => void;
  onCastDash: () => void;
  onCastSwordFlight: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
}

function useCooldownRatio(readyAt: number, durationMs: number): number {
  const [ratio, setRatio] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const remain = readyAt - performance.now();
      if (remain > 0) {
        setRatio(Math.min(1, remain / durationMs));
        raf = window.requestAnimationFrame(tick);
      } else {
        setRatio(0);
      }
    };
    if (readyAt > performance.now()) {
      raf = window.requestAnimationFrame(tick);
    } else {
      setRatio(0);
    }
    return () => window.cancelAnimationFrame(raf);
  }, [readyAt, durationMs]);
  return ratio;
}

export function WuxiaHud({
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
  swordsRainReadyAt,
  swordsRainCooldownMs,
  dashReadyAt,
  dashCooldownMs,
  flightReadyAt,
  flightCooldownMs,
  pressedKeys,
  weather,
  muted,
  onToggleWeather,
  onToggleMute,
  onAttack,
  onCastSwordsRain,
  onCastDash,
  onCastSwordFlight,
  onDisconnect,
  onReconnect,
}: WuxiaHudProps) {
  const [showLog, setShowLog] = useState(true);

  const cdBasic = useCooldownRatio(attackReadyAt, attackCooldownMs);
  const cdRain = useCooldownRatio(swordsRainReadyAt, swordsRainCooldownMs);
  const cdDash = useCooldownRatio(dashReadyAt, dashCooldownMs);
  const cdFlight = useCooldownRatio(flightReadyAt, flightCooldownMs);

  const self = localPlayerId ? players[localPlayerId] : undefined;
  const playerCount = Object.keys(players).length;
  const activeMonsters = Object.values(monsters);
  // 顶部优先显示距离主角最近的存活魔物
  const targetMonster =
    self && activeMonsters.length > 0
      ? [...activeMonsters].sort(
          (a, b) =>
            Math.abs(a.x - self.x) + Math.abs(a.y - self.y) - (Math.abs(b.x - self.x) + Math.abs(b.y - self.y))
        )[0]
      : activeMonsters[0] ?? null;

  const realm = getRealmInfo(totalExp);
  const expSpan = Math.max(1, realm.nextExp - realm.prevExp);
  const expProgress = Math.min(100, ((totalExp - realm.prevExp) / expSpan) * 100);
  const isKeyDown = (...codes: string[]) => codes.some((c) => pressedKeys.has(c));

  return (
    <div className="wx-hud-layer">
      {/* 顶部极简水墨信息条 */}
      <header className="wx-top-bar">
        <div className="wx-top-left">
          <span className="wx-mini-seal">{weather === 'snow' ? '雪至' : '初晴'}</span>
          <span className="wx-loc-name">{TOWN_MAP_CONFIG.name} · {sceneId || TOWN_MAP_CONFIG.sceneId}</span>
          <span className="wx-loc-sep">|</span>
          <span className="wx-loc-meta">同城侠客 {playerCount} · 恶客 {activeMonsters.length}</span>
          <span className="wx-loc-sep">|</span>
          <span className="wx-loc-meta">
            <i className={`wx-dot ${phase === 'in_scene' ? 'is-ok' : 'is-warn'}`} />
            {pingMs !== null ? `${pingMs}ms` : '连接中'}
          </span>
        </div>

        {targetMonster ? (
          <div className="wx-target-bar">
            <div className="wx-target-head">
              <span className="wx-target-name">{getMonsterMeta(targetMonster.monsterId).name}</span>
              <span className="wx-target-pos">
                {targetMonster.monsterId} · ({targetMonster.x}, {targetMonster.y})
              </span>
            </div>
            <div className="wx-target-track">
              <div
                className="wx-target-fill"
                style={{
                  width: `${Math.max(0, Math.min(100, (targetMonster.health / targetMonster.maxHealth) * 100))}%`,
                }}
              />
              <span className="wx-target-val">
                气血 {targetMonster.health} / {targetMonster.maxHealth}
              </span>
            </div>
          </div>
        ) : (
          <div className="wx-target-cleared">东街恶客暂退 · 6 秒后新恶客现身（左键点地可自由漫游）</div>
        )}

        <div className="wx-top-right">
          <button type="button" className="wx-top-btn" onClick={onToggleMute} title="切换音效静音">
            {muted ? '🔇 已静音' : '🔊 音效开'}
          </button>
          <button type="button" className="wx-top-btn" onClick={onToggleWeather} title="快捷键 Q">
            {weather === 'snow' ? '❄ 雨歇雪至 → 初晴' : '☀ 雪后初晴 → 落雪'}
          </button>
          <button type="button" className="wx-top-btn" onClick={() => setShowLog((v) => !v)}>
            {showLog ? '收起战报' : '展开战报'}
          </button>
          <button type="button" className="wx-top-btn wx-top-btn-exit" onClick={onDisconnect}>
            退隐江湖
          </button>
        </div>
      </header>

      {/* 左下角：克制半透明江湖战报 */}
      {showLog ? (
        <aside className="wx-log-box">
          {logs.slice(0, 5).map((item) => (
            <div key={item.id} className={`wx-log-line wx-log-${item.kind}`}>
              <span className="wx-log-time">[{item.time}]</span>
              <span>{item.text}</span>
            </div>
          ))}
        </aside>
      ) : null}

      {/* 底部居中一体化水墨暗金 HUD 面板 */}
      <footer className="wx-bottom-dock">
        <div className="wx-dock-crest">
          <div className="wx-calligraphy">剑</div>
          <div className="wx-crest-info">
            <div className="wx-hero-title">
              {accountName}
              <span className="wx-realm-tag">{realm.name}</span>
            </div>
            <div className="wx-hero-sub">
              {localPlayerId || '—'} · ({self ? `${self.x}, ${self.y}` : '0, 0'}) · 左键点地移动
            </div>
          </div>
        </div>

        <div className="wx-vitals">
          <div className="wx-vital-row">
            <span className="wx-vital-label">气血</span>
            <div className="wx-vital-track">
              <div className="wx-vital-fill wx-fill-hp" style={{ width: '100%' }} />
              <span className="wx-vital-num">{100 + realm.index * 50} / {100 + realm.index * 50}</span>
            </div>
          </div>
          <div className="wx-vital-row">
            <span className="wx-vital-label">真气</span>
            <div className="wx-vital-track">
              <div className="wx-vital-fill wx-fill-mp" style={{ width: '100%' }} />
              <span className="wx-vital-num">{100 + realm.index * 40} / {100 + realm.index * 40}</span>
            </div>
          </div>
          <div className="wx-vital-row">
            <span className="wx-vital-label">银两</span>
            <div className="wx-vital-track">
              <div className="wx-vital-fill wx-fill-gold" style={{ width: `${Math.min(100, 15 + totalGold * 3)}%` }} />
              <span className="wx-vital-num">{totalGold} 两</span>
            </div>
          </div>
        </div>

        <div className="wx-action-zone">
          <div className="wx-exp-row">
            <span className="wx-exp-label">历练</span>
            <div className="wx-exp-track">
              <div className="wx-exp-fill" style={{ width: `${expProgress}%` }} />
            </div>
            <span className="wx-exp-num">
              {totalExp} / {realm.nextExp}
            </span>
          </div>

          <div className="wx-slots-row">
            <button
              type="button"
              className="wx-slot wx-slot-skill"
              onClick={onAttack}
              title={SKILLS_CONFIG.basicAttack.tooltip}
            >
              <span className="wx-slot-glyph">{SKILLS_CONFIG.basicAttack.glyph}</span>
              <span className="wx-slot-name">{SKILLS_CONFIG.basicAttack.name}</span>
              <span className="wx-slot-key">{SKILLS_CONFIG.basicAttack.hotkey}</span>
              {cdBasic > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdBasic * 100)}%` }} /> : null}
            </button>

            <button
              type="button"
              className="wx-slot wx-slot-rain"
              onClick={onCastSwordsRain}
              title={SKILLS_CONFIG.swordsRain.tooltip}
            >
              <span className="wx-slot-glyph">{SKILLS_CONFIG.swordsRain.glyph}</span>
              <span className="wx-slot-name">{SKILLS_CONFIG.swordsRain.name}</span>
              <span className="wx-slot-key">{SKILLS_CONFIG.swordsRain.hotkey}</span>
              {cdRain > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdRain * 100)}%` }} /> : null}
            </button>

            <button
              type="button"
              className="wx-slot"
              onClick={onCastDash}
              title={SKILLS_CONFIG.dash.tooltip}
            >
              <span className="wx-slot-glyph">{SKILLS_CONFIG.dash.glyph}</span>
              <span className="wx-slot-name">{SKILLS_CONFIG.dash.name}</span>
              <span className="wx-slot-key">{SKILLS_CONFIG.dash.hotkey}</span>
              {cdDash > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdDash * 100)}%` }} /> : null}
            </button>

            <button
              type="button"
              className="wx-slot wx-slot-flight"
              onClick={onCastSwordFlight}
              title={SKILLS_CONFIG.swordFlight.tooltip}
            >
              <span className="wx-slot-glyph">{SKILLS_CONFIG.swordFlight.glyph}</span>
              <span className="wx-slot-name">{SKILLS_CONFIG.swordFlight.name}</span>
              <span className="wx-slot-key">{SKILLS_CONFIG.swordFlight.hotkey}</span>
              {cdFlight > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdFlight * 100)}%` }} /> : null}
            </button>

            <div className="wx-wasd-pad" title="也支持左键点击/按住地面自由走动">
              <span className={`wx-key ${isKeyDown('KeyW', 'ArrowUp') ? 'is-on' : ''}`}>W</span>
              <div className="wx-wasd-mid">
                <span className={`wx-key ${isKeyDown('KeyA', 'ArrowLeft') ? 'is-on' : ''}`}>A</span>
                <span className={`wx-key ${isKeyDown('KeyS', 'ArrowDown') ? 'is-on' : ''}`}>S</span>
                <span className={`wx-key ${isKeyDown('KeyD', 'ArrowRight') ? 'is-on' : ''}`}>D</span>
              </div>
            </div>
          </div>
        </div>
      </footer>

      {phase === 'disconnected' ? (
        <div className="wx-modal-backdrop">
          <div className="wx-modal">
            <h2 className="wx-modal-title">与青瓦雪镇的传讯已中断</h2>
            <p className="wx-modal-desc">
              {errorText || '连接已断开，宽限期内重连可保留原角色坐标。'}
            </p>
            <div className="wx-modal-meta">
              名号：{accountName} · 网关：{wsUrl}
            </div>
            <div className="wx-modal-actions">
              <button type="button" className="wx-btn-primary" onClick={onReconnect}>
                重连入城
              </button>
              <button type="button" className="wx-top-btn" onClick={onDisconnect}>
                返回城门
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
