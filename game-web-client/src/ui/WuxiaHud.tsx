import { useEffect, useState } from 'react';
import { getMonsterMeta, getZoneConfig, QUESTS_CONFIG, SKILLS_CONFIG, ZONES_CONFIG } from '../data/gameData';
import type { WeatherMode } from '../renderer/WuxiaPixiStage';
import {
  getRealmInfo,
  type ClientRunMode,
  type CombatLogEntry,
  type ConnectionPhase,
  type InventoryState,
  type MonsterEntity,
  type PlayerEntity,
} from '../state/gameTypes';
import { computeHeroStats } from '../state/previewInventory';
import type { QuestStateMap } from '../state/questSystem';

interface WuxiaHudProps {
  runMode: ClientRunMode;
  zoneId: string;
  zoneTransitionSeq: number;
  phase: ConnectionPhase;
  accountName: string;
  wsUrl: string;
  localPlayerId: string;
  sceneId: string;
  pingMs: number | null;
  errorText: string;
  players: Record<string, PlayerEntity>;
  monsters: Record<string, MonsterEntity>;
  inventory: InventoryState;
  quests: QuestStateMap;
  currentHp: number;
  maxHp: number;
  potionReadyAt: number;
  potionCooldownMs: number;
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
  weather: WeatherMode;
  muted: boolean;
  showMinimap: boolean;
  onToggleWeather: () => void;
  onToggleMute: () => void;
  onToggleMinimap: () => void;
  onOpenCharacter: () => void;
  onSwitchZone: (zoneId: string) => void;
  onAcceptQuest: (questId: string) => void;
  onClaimQuest: (questId: string) => void;
  onDrinkPotion: () => void;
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

/** 精致暗黑国风 SVG 图标（用于踏雪无痕与御剑凌空，彻底告别网页 Emoji）。 */
function DashIconSvg() {
  return (
    <svg viewBox="0 0 40 40" className="wx-ds-svg" aria-hidden="true">
      <defs>
        <linearGradient id="dashGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#9fffe5" />
          <stop offset="100%" stopColor="#268f78" />
        </linearGradient>
      </defs>
      <path d="M6 28 C14 26, 22 18, 33 11" stroke="url(#dashGrad)" strokeWidth="2.8" fill="none" strokeLinecap="round" />
      <path d="M9 20 C16 19, 23 14, 30 9" stroke="#d9fff4" strokeWidth="1.6" fill="none" strokeLinecap="round" opacity="0.85" />
      <path d="M12 32 C20 30, 27 24, 35 18" stroke="#53d6b2" strokeWidth="1.8" fill="none" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

function FlightIconSvg() {
  return (
    <svg viewBox="0 0 40 40" className="wx-ds-svg" aria-hidden="true">
      <defs>
        <linearGradient id="flightGrad" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#2dc77e" />
          <stop offset="55%" stopColor="#9cffc7" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
      </defs>
      <path d="M7 31 L31 9 L26 20 L18 24 Z" fill="url(#flightGrad)" opacity="0.92" />
      <path d="M10 34 C16 32, 24 31, 33 27" stroke="#d7e8ec" strokeWidth="2.2" fill="none" strokeLinecap="round" opacity="0.55" />
      <circle cx="31" cy="9" r="2.2" fill="#ffffff" />
    </svg>
  );
}

/**
 * 1:1 对标双参考视频的极简电影感 HUD：
 * - 顶部零干扰：仅留极轻暗透状态微标；目标血条居中独立悬浮在顶栏下方，永不与按钮重叠
 * - 左下角：视频 1 式宋体诗意节气题字 + 朱红「封神」竖印章（带柔和墨晕衬底）
 * - 底部贴边：视频 2 式暗黑金属长条（狂草“剑”+ 红蓝血蓝条 + 细经验条 + 国风实绘技能图标）
 */
export function WuxiaHud({
  runMode,
  zoneId,
  zoneTransitionSeq,
  phase,
  accountName,
  wsUrl,
  localPlayerId,
  sceneId,
  pingMs,
  errorText,
  players,
  monsters,
  inventory,
  quests,
  currentHp,
  maxHp,
  potionReadyAt,
  potionCooldownMs,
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
  weather,
  muted,
  showMinimap,
  onToggleWeather,
  onToggleMute,
  onToggleMinimap,
  onOpenCharacter,
  onSwitchZone,
  onAcceptQuest,
  onClaimQuest,
  onDrinkPotion,
  onAttack,
  onCastSwordsRain,
  onCastDash,
  onCastSwordFlight,
  onDisconnect,
  onReconnect,
}: WuxiaHudProps) {
  const [showLog, setShowLog] = useState(false);
  const [showQuests, setShowQuests] = useState(true);
  const [bannerVisible, setBannerVisible] = useState(true);
  const [inkTransitionActive, setInkTransitionActive] = useState(false);

  useEffect(() => {
    setBannerVisible(true);
    const timer = window.setTimeout(() => setBannerVisible(false), 5000);
    return () => window.clearTimeout(timer);
  }, [weather, sceneId, zoneId]);

  useEffect(() => {
    if (zoneTransitionSeq <= 0) return;
    setInkTransitionActive(true);
    const timer = window.setTimeout(() => setInkTransitionActive(false), 780);
    return () => window.clearTimeout(timer);
  }, [zoneTransitionSeq]);

  const cdBasic = useCooldownRatio(attackReadyAt, attackCooldownMs);
  const cdRain = useCooldownRatio(swordsRainReadyAt, swordsRainCooldownMs);
  const cdDash = useCooldownRatio(dashReadyAt, dashCooldownMs);
  const cdFlight = useCooldownRatio(flightReadyAt, flightCooldownMs);
  const cdPotion = useCooldownRatio(potionReadyAt, potionCooldownMs);

  const curZone = getZoneConfig(zoneId);
  const hpPct = Math.max(0, Math.min(100, (currentHp / Math.max(1, maxHp)) * 100));

  const self = localPlayerId ? players[localPlayerId] : undefined;
  const playerCount = Object.keys(players).length;
  const activeMonsters = Object.values(monsters);
  const targetMonster =
    self && activeMonsters.length > 0
      ? [...activeMonsters].sort(
          (a, b) =>
            Math.abs(a.x - self.x) + Math.abs(a.y - self.y) - (Math.abs(b.x - self.x) + Math.abs(b.y - self.y))
        )[0]
      : activeMonsters[0] ?? null;

  const realm = getRealmInfo(totalExp);
  const stats = computeHeroStats(realm.index, inventory.equipped);
  const expSpan = Math.max(1, realm.nextExp - realm.prevExp);
  const expProgress = Math.min(100, ((totalExp - realm.prevExp) / expSpan) * 100);

  return (
    <div className="wx-hud-layer">
      {/* 顶部极简透明信息条（绝不遮挡画面） */}
      <header className="wx-top-bar wx-top-minimal">
        <div className="wx-top-left">
          <span className="wx-mini-seal">{weather === 'snow' ? '雪至' : '初晴'}</span>
          <span className="wx-loc-name">{curZone.name}</span>
          <span className="wx-loc-sep">·</span>
          <span className="wx-loc-meta">
            {runMode === 'preview' ? '大世界漫游' : `侠客 ${playerCount}`}
          </span>
          <span className="wx-loc-sep">·</span>
          <span className="wx-loc-meta">
            <i className={`wx-dot ${phase === 'in_scene' ? 'is-ok' : 'is-warn'}`} />
            {runMode === 'preview' ? '本地' : pingMs !== null ? `${pingMs}ms` : '连接中'}
          </span>
          {runMode === 'preview' ? (
            <div className="wx-zone-tabs">
              {ZONES_CONFIG.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  className={`wx-zone-tab ${z.id === curZone.id ? 'is-active' : ''}`}
                  onClick={() => onSwitchZone(z.id)}
                >
                  {z.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="wx-top-right">
          <button type="button" className="wx-top-btn" onClick={onToggleMinimap} title="雪镇舆图 (M)">
            {showMinimap ? '隐舆图' : '舆图'}
          </button>
          <button type="button" className="wx-top-btn" onClick={onOpenCharacter} title="角色行囊 (C / B)">
            行囊
          </button>
          <button type="button" className="wx-top-btn" onClick={onToggleWeather} title="切换雪晴 (Q)">
            {weather === 'snow' ? '初晴' : '落雪'}
          </button>
          <button type="button" className="wx-top-btn" onClick={onToggleMute} title="静音开关">
            {muted ? '静音' : '声效'}
          </button>
          <button type="button" className="wx-top-btn" onClick={() => setShowLog((v) => !v)}>
            {showLog ? '隐战报' : '战报'}
          </button>
          <button type="button" className="wx-top-btn wx-top-btn-exit" onClick={onDisconnect}>
            退隐
          </button>
        </div>
      </header>

      {/* 目标血条：独立悬浮于顶栏正下方居中，永不与按钮重叠 */}
      {targetMonster ? (
        <div className="wx-target-float">
          <div className="wx-target-head">
            <span className="wx-target-name">{getMonsterMeta(targetMonster.monsterId).name}</span>
            <span className="wx-target-pos">
              {targetMonster.health} / {targetMonster.maxHealth}
            </span>
          </div>
          <div className="wx-target-track">
            <div
              className="wx-target-fill"
              style={{
                width: `${Math.max(0, Math.min(100, (targetMonster.health / targetMonster.maxHealth) * 100))}%`,
              }}
            />
          </div>
        </div>
      ) : null}

      {/* 视频 1 式左下角诗意节气/区域印章题字 */}
      <div className={`wx-poetic-banner ${bannerVisible ? 'is-show' : ''}`}>
        <div className="wx-poetic-title-row">
          <span className="wx-poetic-heading">
            {curZone.id === 'snow-town' ? (weather === 'snow' ? '雨歇雪至' : '雪后初晴') : curZone.heading}
          </span>
          <span className="wx-poetic-seal">{curZone.seal}</span>
        </div>
        <div className="wx-poetic-divider" />
        <p className="wx-poetic-sub">
          {curZone.id === 'snow-town'
            ? weather === 'snow'
              ? '一城青瓦，渐渐白了头'
              : '雪从檐上慢慢化开'
            : curZone.subtitle}
        </p>
      </div>

      {/* 可选半透明战报 */}
      {showLog ? (
        <aside className="wx-log-box">
          {logs.slice(0, 6).map((item) => (
            <div key={item.id} className={`wx-log-line wx-log-${item.kind}`}>
              <span className="wx-log-time">[{item.time}]</span>
              <span>{item.text}</span>
            </div>
          ))}
        </aside>
      ) : null}

      {/* 右侧极简悬赏追踪面板（可折叠） */}
      {runMode === 'preview' ? (
        <aside className={`wx-quest-tracker ${showQuests ? '' : 'is-collapsed'}`}>
          <button
            type="button"
            className="wx-quest-tracker-head"
            onClick={() => setShowQuests((v) => !v)}
          >
            <span>江湖悬赏</span>
            <span className="wx-quest-toggle">{showQuests ? '收起' : '展开'}</span>
          </button>
          {showQuests ? (
            <div className="wx-quest-list">
              {QUESTS_CONFIG.map((q) => {
                const st = quests[q.id];
                const status = st?.status ?? 'available';
                return (
                  <div key={q.id} className={`wx-quest-item is-${status}`}>
                    <div className="wx-quest-item-row">
                      <strong className="wx-quest-item-title">{q.title}</strong>
                      <span className="wx-quest-item-count">
                        {status === 'claimed'
                          ? '已完结'
                          : status === 'completed'
                            ? '可领赏'
                            : status === 'active'
                              ? `${st.progress}/${q.requiredCount}`
                              : '待接'}
                      </span>
                    </div>
                    <div className="wx-quest-item-sub">{q.targetLabel}</div>
                    <div className="wx-quest-item-actions">
                      {status === 'available' ? (
                        <button
                          type="button"
                          className="wx-quest-mini-btn"
                          onClick={() => onAcceptQuest(q.id)}
                        >
                          接取
                        </button>
                      ) : status === 'active' && q.zoneId !== zoneId ? (
                        <button
                          type="button"
                          className="wx-quest-mini-btn"
                          onClick={() => onSwitchZone(q.zoneId)}
                        >
                          前往区域
                        </button>
                      ) : status === 'completed' ? (
                        <button
                          type="button"
                          className="wx-quest-mini-btn is-claim"
                          onClick={() => onClaimQuest(q.id)}
                        >
                          交付领赏
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </aside>
      ) : null}

      {/* 区域切换水墨晕染过场遮罩 */}
      {inkTransitionActive ? (
        <div className="wx-ink-transition" key={zoneTransitionSeq}>
          <div className="wx-ink-transition-inner">
            <span className="wx-poetic-seal">{curZone.seal}</span>
            <strong className="wx-ink-transition-title">{curZone.name}</strong>
            <span className="wx-ink-transition-sub">{curZone.subtitle}</span>
          </div>
        </div>
      ) : null}

      {/* 1:1 对标视频 2 贴底暗黑金属质感操作栏 */}
      <footer className="wx-dark-dock wx-dock-flush">
        <div className="wx-dark-exp-bar" title={`历练 ${totalExp} / ${realm.nextExp} · ${realm.name}`}>
          <div className="wx-dark-exp-fill" style={{ width: `${expProgress}%` }} />
          <span className="wx-dark-exp-label">
            {realm.name} · {totalExp} / {realm.nextExp}
          </span>
        </div>

        <div className="wx-dark-dock-inner">
          <div className="wx-sword-emblem" title={`${accountName} (${self ? `${self.x}, ${self.y}` : '0, 0'})`}>
            <span className="wx-sword-char">剑</span>
          </div>

          <div className="wx-dark-vitals">
            <div className="wx-dark-bar wx-bar-hp">
              <div className="wx-dark-bar-fill" style={{ width: `${hpPct}%` }} />
              <span className="wx-dark-bar-name">生命值</span>
              <span className="wx-dark-bar-val">{currentHp} / {maxHp}</span>
            </div>
            <div className="wx-dark-bar wx-bar-mp">
              <div className="wx-dark-bar-fill" style={{ width: '100%' }} />
              <span className="wx-dark-bar-name">真气值</span>
              <span className="wx-dark-bar-val">{stats.maxMp} / {stats.maxMp}</span>
            </div>
          </div>

          <div className="wx-dark-slots">
            <button
              type="button"
              className="wx-dark-slot has-art"
              onClick={onAttack}
              title={SKILLS_CONFIG.basicAttack.tooltip}
            >
              <img src="/assets/wuxia/icons/icon-sword.jpg" alt="青锋剑诀" className="wx-ds-art" />
              <span className="wx-ds-key">1</span>
              <span className="wx-ds-caption">{SKILLS_CONFIG.basicAttack.name}</span>
              {cdBasic > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdBasic * 100)}%` }} /> : null}
            </button>

            <button
              type="button"
              className="wx-dark-slot has-art"
              onClick={onCastSwordsRain}
              title={SKILLS_CONFIG.swordsRain.tooltip}
            >
              <img src="/assets/wuxia/icons/icon-rain.jpg" alt="万剑归宗" className="wx-ds-art" />
              <span className="wx-ds-key">2</span>
              <span className="wx-ds-caption">{SKILLS_CONFIG.swordsRain.name}</span>
              {cdRain > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdRain * 100)}%` }} /> : null}
            </button>

            <button
              type="button"
              className="wx-dark-slot"
              onClick={onCastDash}
              title={SKILLS_CONFIG.dash.tooltip}
            >
              <DashIconSvg />
              <span className="wx-ds-key">3</span>
              <span className="wx-ds-caption">{SKILLS_CONFIG.dash.name}</span>
              {cdDash > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdDash * 100)}%` }} /> : null}
            </button>

            <button
              type="button"
              className="wx-dark-slot is-accent"
              onClick={onCastSwordFlight}
              title={SKILLS_CONFIG.swordFlight.tooltip}
            >
              <FlightIconSvg />
              <span className="wx-ds-key">4</span>
              <span className="wx-ds-caption">{SKILLS_CONFIG.swordFlight.name}</span>
              {cdFlight > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdFlight * 100)}%` }} /> : null}
            </button>

            <button
              type="button"
              className="wx-dark-slot wx-slot-text"
              onClick={onDrinkPotion}
              title="服用金创丹恢复 45% 气血（快捷键 R）"
            >
              <span className="wx-ds-key">R</span>
              <span className="wx-ds-seal" style={{ color: '#8ee6b2' }}>金创</span>
              {cdPotion > 0 ? <span className="wx-slot-cd" style={{ height: `${Math.round(cdPotion * 100)}%` }} /> : null}
            </button>

            <button
              type="button"
              className="wx-dark-slot wx-slot-text"
              onClick={onOpenCharacter}
              title="角色属性与随身行囊（快捷键 C / B）"
            >
              <span className="wx-ds-key">C</span>
              <span className="wx-ds-seal">行囊</span>
            </button>

            <button
              type="button"
              className="wx-dark-slot wx-slot-text"
              onClick={onToggleMinimap}
              title="青瓦雪镇舆图（快捷键 M）"
            >
              <span className="wx-ds-key">M</span>
              <span className="wx-ds-seal">舆图</span>
            </button>
          </div>

          <div className="wx-dark-gold" title="随身银两">
            <span>银两</span>
            <strong>{totalGold}</strong>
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
