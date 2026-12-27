import { useEffect, useMemo, useState, type ReactNode } from 'react';
import '../styles/wuxiaHud.css';

/** 两套可实时切换评审的端游 HUD 视觉主题。 */
export type WuxiaHudTheme = 'ebony-bronze' | 'ink-vellum';

/** 武学快捷栏可触发操作标识。 */
export type WuxiaHudActionId = 'combo' | 'dash' | 'sheathe' | 'dodge' | 'potion';

/** 当前锁定敌目标的行为态（兼容 WorldEnemyState）。 */
export type WuxiaHudEnemyStatus = 'idle' | 'chase' | 'windup' | 'recover' | 'engaged';

export interface WuxiaHudThemeMeta {
  id: WuxiaHudTheme;
  label: string;
  subtitle: string;
}

export const WUXIA_HUD_THEMES: Record<WuxiaHudTheme, WuxiaHudThemeMeta> = {
  'ebony-bronze': {
    id: 'ebony-bronze',
    label: '玄木沉铜',
    subtitle: '深黑胡桃木底板 · 铆钉旧铜边框 · 暗金细线压边',
  },
  'ink-vellum': {
    id: 'ink-vellum',
    label: '素笺墨铜',
    subtitle: '微透烟墨暗底 · 极细旧铜四角云纹 · 低遮挡清雅视野',
  },
};

/** 严守《产品设计》与《美术协作指南》的固定写实色板常量。 */
export const WUXIA_HUD_PALETTE = {
  hp: '#8e221b',
  hpHighlight: '#b83227',
  mp: '#1f4a7a',
  mpHighlight: '#2f6da8',
  stamina: '#2d6a54',
  staminaHighlight: '#429476',
  exp: '#b58c3e',
  expHighlight: '#d9b263',
  textPrimary: '#e9dec7',
  textSecondary: '#bfa980',
} as const;

export const LIUYUN_STANCE_NAMES = ['一式·拂云', '二式·穿林', '三式·回风'] as const;

export interface WuxiaHudHeroState {
  name?: string;
  title?: string;
  sectEmblem?: string;
  level?: number;
  hp: number;
  maxHp: number;
  mp?: number;
  maxMp?: number;
  stamina?: number;
  maxStamina?: number;
  exp?: number;
  maxExp?: number;
  silver?: number;
  weaponDrawn?: boolean;
}

export interface WuxiaHudTargetState {
  id: string;
  name: string;
  title?: string;
  level?: number;
  hp: number;
  maxHp: number;
  status?: WuxiaHudEnemyStatus;
}

export interface WuxiaHudCombatState {
  comboStep?: 0 | 1 | 2 | 3;
  comboCount?: number;
  lastSkill?: string;
  isGuarding?: boolean;
  dashCooldownSec?: number;
  dashMaxCooldownSec?: number;
  dodgeCooldownSec?: number;
  dodgeMaxCooldownSec?: number;
  potionCooldownSec?: number;
  potionMaxCooldownSec?: number;
  potionCount?: number;
  killCount?: number;
  lootCount?: number;
}

export interface WuxiaHudQuestStep {
  id: string;
  label: string;
  detail?: string;
  completed: boolean;
  current?: number;
  target?: number;
}

export interface WuxiaHudLogEntry {
  id: string;
  text: string;
  kind?: 'rumor' | 'combat' | 'loot' | 'system';
}

export interface WuxiaHudShowcaseProps {
  /** 受控样式主题；不传时由组件内部状态管理，支持一键实时切换对比。 */
  theme?: WuxiaHudTheme;
  /** 非受控模式下的默认主题，默认 'ebony-bronze'（玄木沉铜）。 */
  defaultTheme?: WuxiaHudTheme;
  /** 主题切换回调。 */
  onThemeChange?: (next: WuxiaHudTheme) => void;

  /** 左上角主角状态与三管资源。 */
  hero: WuxiaHudHeroState;
  /** 上中当前锁定或交战目标；为 null/undefined 时自动隐藏保持画面清爽。 */
  target?: WuxiaHudTargetState | null;
  /** 底部武学快捷栏与战斗连招状态。 */
  combat?: WuxiaHudCombatState;

  /** 右上舆图坐标区提示：区域名与世界坐标。 */
  zoneName?: string;
  heroPos?: { x: number; y: number };
  /** 顶部极简条辅助提示（如帧率、模型名或不可达提示）。 */
  statusHint?: string;

  /** 右侧中段「江湖纪事」任务标题与步骤；不传时自动推导 30 秒实景闭环主线。 */
  questTitle?: string;
  questSteps?: ReadonlyArray<WuxiaHudQuestStep>;
  defaultQuestCollapsed?: boolean;

  /** 左下「江湖传闻 / 战斗纪要」日志，组件严格最多展示最近 4 条。 */
  logs?: ReadonlyArray<WuxiaHudLogEntry>;

  /** 右上小地图插槽，直接挂载现有可点击小地图而不破坏寻路。 */
  minimapSlot?: ReactNode;
  /** 顶部「联调工具」可折叠抽屉插槽，用于收纳传送/画质/时辰/风场/压测/编辑器入口。 */
  devDrawerSlot?: ReactNode;
  /** 联调抽屉默认是否展开，默认 false（折叠）。 */
  defaultDevDrawerOpen?: boolean;

  /** 武学快捷栏交互回调。 */
  onAction?: (action: WuxiaHudActionId) => void;
  onGuardChange?: (guarding: boolean) => void;
}

export const DEFAULT_WUXIA_LOGS: ReadonlyArray<WuxiaHudLogEntry> = [
  { id: 'rumor-1', kind: 'rumor', text: '东门外竹溪石桥近来有山贼设卡，过往行商多结伴而行。' },
  { id: 'system-1', kind: 'system', text: '左键点地寻路，J 施展流云三式，K 举剑格挡，1 突进破阵。' },
  { id: 'rumor-2', kind: 'rumor', text: '城门守卫正巡视主街，可径直东出城门前往竹溪历练。' },
];

/** 数值百分比钳制工具，避免 NaN 或越界。 */
export function clampPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.min(100, (value / max) * 100));
}

/** 格式化冷却倒计时显示文本（保留 1 位小数，就绪返回空串）。 */
export function formatCooldownSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0.05) return '';
  return `${seconds.toFixed(1)}s`;
}

/** 截取最近 N 条日志（默认最多 4 条），保证左下视野克制不遮挡。 */
export function sliceRecentLogs(
  logs: ReadonlyArray<WuxiaHudLogEntry> | undefined,
  maxItems = 4
): ReadonlyArray<WuxiaHudLogEntry> {
  const source = logs === undefined ? DEFAULT_WUXIA_LOGS : logs;
  if (maxItems <= 0) return [];
  return source.length > maxItems ? source.slice(source.length - maxItems) : source;
}

/** 根据 comboStep 或 lastSkill 解析流云三式当前高亮式名与阶段。 */
export function resolveComboStance(combat?: WuxiaHudCombatState): {
  step: 0 | 1 | 2 | 3;
  activeLabel: string;
} {
  if (combat?.comboStep && combat.comboStep >= 1 && combat.comboStep <= 3) {
    return {
      step: combat.comboStep,
      activeLabel: LIUYUN_STANCE_NAMES[combat.comboStep - 1],
    };
  }
  const skill = combat?.lastSkill ?? '';
  if (skill.includes('回风') || skill.includes('三式')) {
    return { step: 3, activeLabel: LIUYUN_STANCE_NAMES[2] };
  }
  if (skill.includes('穿林') || skill.includes('二式')) {
    return { step: 2, activeLabel: LIUYUN_STANCE_NAMES[1] };
  }
  if (skill.includes('拂云') || skill.includes('一式')) {
    return { step: 1, activeLabel: LIUYUN_STANCE_NAMES[0] };
  }
  return { step: 0, activeLabel: '起手待发' };
}

/** 映射敌人当前状态文案与视觉强调级别。 */
export function getEnemyStatusMeta(status: WuxiaHudEnemyStatus | undefined): {
  label: string;
  tone: 'neutral' | 'hostile' | 'windup';
} {
  switch (status) {
    case 'windup':
      return { label: '蓄力攻击', tone: 'windup' };
    case 'chase':
      return { label: '追击交战', tone: 'hostile' };
    case 'recover':
      return { label: '收势换气', tone: 'hostile' };
    case 'engaged':
      return { label: '交战中', tone: 'hostile' };
    case 'idle':
    default:
      return { label: '警戒巡哨', tone: 'neutral' };
  }
}

export interface VerticalSliceQuestInput {
  heroPos?: { x: number; y: number };
  zoneName?: string;
  killCount?: number;
  exitedGate?: boolean;
  crossedBridge?: boolean;
}

/**
 * 依据主角当前坐标、区域名与击杀数自动推导 30 秒实景闭环三步主线：
 * 1. 出城东门 → 2. 过竹溪石桥 → 3. 击退拦路山贼
 */
export function deriveVerticalSliceQuestSteps(input: VerticalSliceQuestInput): WuxiaHudQuestStep[] {
  const pos = input.heroPos ?? { x: 860, y: 480 };
  const zone = input.zoneName ?? '';
  const kills = Math.max(0, Math.floor(input.killCount ?? 0));

  const zoneOutsideGate = /城郊|官道|竹溪|石桥|远郊|黑风|c1_|c2_|c3_|c0_r1|c0_r2/.test(zone);
  const zoneAtBridge = /竹溪|石桥|南桥|远郊|黑风|c1_r1|c2_r1|c2_r2|c3_/.test(zone);

  const exitedGate = Boolean(input.exitedGate) || pos.x >= 1024 || pos.y >= 1024 || zoneOutsideGate || kills > 0;
  const crossedBridge =
    Boolean(input.crossedBridge) ||
    (pos.x >= 1500 && pos.y >= 1350) ||
    pos.x >= 1880 ||
    zoneAtBridge ||
    kills > 0;
  const defeatedBandit = kills >= 1;

  return [
    {
      id: 'exit-east-gate',
      label: '出城东门',
      detail: '沿青石主街向东南穿过古城门',
      completed: exitedGate,
    },
    {
      id: 'cross-bamboo-bridge',
      label: '过竹溪石桥',
      detail: '行经竹溪青石拱桥抵达南岸岔口',
      completed: crossedBridge,
    },
    {
      id: 'defeat-bandits',
      label: '击退拦路山贼',
      detail: '以流云三式与格挡击退寨匪',
      completed: defeatedBandit,
      current: Math.min(kills, 1),
      target: 1,
    },
  ];
}

/** 根据当前主题渲染面板角饰：玄木沉铜用铜铆钉，素笺墨铜用极细旧铜四角云纹。 */
function PanelCornerOrnament({ theme }: { theme: WuxiaHudTheme }) {
  if (theme === 'ebony-bronze') {
    return (
      <span className="wh-rivets" aria-hidden="true">
        <i className="wh-rivet wh-rivet--tl" />
        <i className="wh-rivet wh-rivet--tr" />
        <i className="wh-rivet wh-rivet--bl" />
        <i className="wh-rivet wh-rivet--br" />
      </span>
    );
  }

  return (
    <span className="wh-cloud-corners" aria-hidden="true">
      {(['tl', 'tr', 'bl', 'br'] as const).map((pos) => (
        <svg key={pos} viewBox="0 0 14 14" className={`wh-cloud-corner wh-cloud-corner--${pos}`}>
          <path
            d="M1 13 V3 C1 1.8 1.8 1 3 1 H13 M4 9 V4.8 C4 4.3 4.3 4 4.8 4 H9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="square"
          />
        </svg>
      ))}
    </span>
  );
}

/* ================= 六枚正统国风武学矢量图标（绝不使用 Emoji） ================= */

function ComboIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 25 C12 22, 19 14, 27 5" stroke="#e9dec7" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d="M7 18 C14 17, 20 12, 25 7" stroke="#d9b263" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      <path d="M10 26 C16 25, 22 21, 27 16" stroke="#bfa980" strokeWidth="1.2" fill="none" strokeLinecap="round" opacity="0.82" />
    </svg>
  );
}

function GuardIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path
        d="M16 4 L26 8 V16 C26 22 21.5 26.2 16 28.5 C10.5 26.2 6 22 6 16 V8 Z"
        fill="rgba(45, 106, 84, 0.28)"
        stroke="#d9b263"
        strokeWidth="1.6"
      />
      <path d="M16 8 V24 M11 15 H21" stroke="#e9dec7" strokeWidth="1.6" strokeLinecap="square" />
    </svg>
  );
}

function DashIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 23 L26 8 L22 18 L15 21 Z" fill="rgba(217, 178, 99, 0.34)" stroke="#e9dec7" strokeWidth="1.5" />
      <path d="M4 16 L15 11 M7 27 L19 22" stroke="#d9b263" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function SheatheIcon({ drawn }: { drawn: boolean }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M7 25 L23 9" stroke={drawn ? '#e9dec7' : '#bfa980'} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M10 18 L14 22" stroke="#d9b263" strokeWidth="2" strokeLinecap="round" />
      <path d="M18 6 L26 6 L26 14" stroke={drawn ? '#d9b263' : '#7a694c'} strokeWidth="1.3" fill="none" />
    </svg>
  );
}

function DodgeIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M6 21 C11 19, 15 13, 24 10" stroke="#429476" strokeWidth="2.1" fill="none" strokeLinecap="round" />
      <path d="M8 26 C15 24, 21 20, 27 15" stroke="#e9dec7" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <circle cx="24" cy="10" r="2.2" fill="#e9dec7" />
    </svg>
  );
}

function PotionIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M13 5 H19 V8 L17.5 10 C21 11.5 22.5 14 21 17 C23.5 19 23.5 24.5 19.5 26.5 H12.5 C8.5 24.5 8.5 19 11 17 C9.5 14 11 11.5 14.5 10 L13 8 Z" fill="rgba(142, 34, 27, 0.52)" stroke="#d9b263" strokeWidth="1.5" />
      <path d="M12 18 H20" stroke="#e9dec7" strokeWidth="1.2" opacity="0.82" />
    </svg>
  );
}

const LOG_KIND_LABEL: Record<NonNullable<WuxiaHudLogEntry['kind']>, string> = {
  rumor: '传闻',
  combat: '战报',
  loot: '拾遗',
  system: '提示',
};

/**
 * Legendary Online 传统写实武侠端游正式 HUD 组件：
 * - 支持「玄木沉铜（ebony-bronze）」与「素笺墨铜（ink-vellum）」一键实时切换；
 * - 严格按传统 PC 端游六大锚位布局，外层 pointer-events: none，绝不拦截画布点击寻路；
 * - 通过 minimapSlot 与 devDrawerSlot 零侵入对接 WorldStreamStage.tsx。
 */
export function WuxiaHudShowcase({
  theme,
  defaultTheme = 'ebony-bronze',
  onThemeChange,
  hero,
  target = null,
  combat,
  zoneName = 'A01 · 古城门主街',
  heroPos = { x: 860, y: 480 },
  statusHint = '',
  questTitle = '初涉临川 · 东出竹溪',
  questSteps,
  defaultQuestCollapsed = false,
  logs,
  minimapSlot,
  devDrawerSlot,
  defaultDevDrawerOpen = false,
  onAction,
  onGuardChange,
}: WuxiaHudShowcaseProps) {
  const [internalTheme, setInternalTheme] = useState<WuxiaHudTheme>(defaultTheme);
  const [questCollapsed, setQuestCollapsed] = useState(defaultQuestCollapsed);
  const [devDrawerOpen, setDevDrawerOpen] = useState(defaultDevDrawerOpen);

  // 记录 30 秒闭环主线的单调完成状态，避免玩家短暂折返时已达成节点回退
  const [milestones, setMilestones] = useState({ exitedGate: false, crossedBridge: false });

  const activeTheme: WuxiaHudTheme = theme ?? internalTheme;
  const activeThemeMeta = WUXIA_HUD_THEMES[activeTheme];
  const nextTheme: WuxiaHudTheme = activeTheme === 'ebony-bronze' ? 'ink-vellum' : 'ebony-bronze';

  const handleToggleTheme = () => {
    if (theme === undefined) {
      setInternalTheme(nextTheme);
    }
    onThemeChange?.(nextTheme);
  };

  useEffect(() => {
    const derived = deriveVerticalSliceQuestSteps({
      heroPos,
      zoneName,
      killCount: combat?.killCount ?? 0,
      exitedGate: milestones.exitedGate,
      crossedBridge: milestones.crossedBridge,
    });
    const nextExited = derived[0].completed;
    const nextCrossed = derived[1].completed;
    if (nextExited !== milestones.exitedGate || nextCrossed !== milestones.crossedBridge) {
      setMilestones({ exitedGate: nextExited, crossedBridge: nextCrossed });
    }
  }, [heroPos.x, heroPos.y, zoneName, combat?.killCount, milestones.exitedGate, milestones.crossedBridge]);

  const resolvedQuestSteps = useMemo(() => {
    if (questSteps) return questSteps;
    return deriveVerticalSliceQuestSteps({
      heroPos,
      zoneName,
      killCount: combat?.killCount ?? 0,
      exitedGate: milestones.exitedGate,
      crossedBridge: milestones.crossedBridge,
    });
  }, [questSteps, heroPos, zoneName, combat?.killCount, milestones.exitedGate, milestones.crossedBridge]);

  const firstActiveQuestIndex = resolvedQuestSteps.findIndex((s) => !s.completed);
  const allQuestsDone = resolvedQuestSteps.length > 0 && firstActiveQuestIndex === -1;

  const heroTitle = hero.title ?? '临川游侠';
  const heroName = hero.name ?? '青衫剑客';
  const heroSect = hero.sectEmblem ?? '剑';
  const heroLevel = hero.level ?? 12;
  const heroMp = hero.mp ?? 120;
  const heroMaxMp = hero.maxMp ?? 120;
  const heroStamina = hero.stamina ?? 100;
  const heroMaxStamina = hero.maxStamina ?? 100;
  const heroExp = hero.exp ?? 460;
  const heroMaxExp = hero.maxExp ?? 1000;
  const heroSilver = hero.silver ?? 0;
  const weaponDrawn = Boolean(hero.weaponDrawn);

  const hpPct = clampPercent(hero.hp, hero.maxHp);
  const mpPct = clampPercent(heroMp, heroMaxMp);
  const staminaPct = clampPercent(heroStamina, heroMaxStamina);
  const expPct = clampPercent(heroExp, heroMaxExp);

  const stance = resolveComboStance(combat);
  const comboCount = combat?.comboCount ?? 0;
  const isGuarding = Boolean(combat?.isGuarding);

  const dashCd = Math.max(0, combat?.dashCooldownSec ?? 0);
  const dashMaxCd = Math.max(0.1, combat?.dashMaxCooldownSec ?? 3.5);
  const dashCdPct = clampPercent(dashCd, dashMaxCd);
  const dashCdText = formatCooldownSeconds(dashCd);

  const dodgeCd = Math.max(0, combat?.dodgeCooldownSec ?? 0);
  const dodgeMaxCd = Math.max(0.1, combat?.dodgeMaxCooldownSec ?? 1.5);
  const dodgeCdPct = clampPercent(dodgeCd, dodgeMaxCd);
  const dodgeCdText = formatCooldownSeconds(dodgeCd);

  const potionCd = Math.max(0, combat?.potionCooldownSec ?? 0);
  const potionMaxCd = Math.max(0.1, combat?.potionMaxCooldownSec ?? 8);
  const potionCdPct = clampPercent(potionCd, potionMaxCd);
  const potionCdText = formatCooldownSeconds(potionCd);
  const potionCount = combat?.potionCount ?? 5;

  const visibleLogs = sliceRecentLogs(logs, 4);
  const enemyStatus = target ? getEnemyStatusMeta(target.status) : null;
  const targetHpPct = target ? clampPercent(target.hp, target.maxHp) : 0;

  return (
    <div
      className="wuxia-hud"
      data-hud-theme={activeTheme}
      data-testid="wuxia-hud-root"
      aria-label="武侠端游正式 HUD"
    >
      {/* 顶部极简收口栏：联调工具折叠抽屉 + HUD 样式一键切换 */}
      <div className="wh-top-strip" role="region" aria-label="界面样式与联调工具栏">
        <div className="wh-top-bar">
          <button
            type="button"
            className={`wh-top-btn ${devDrawerOpen ? 'is-active' : ''}`}
            aria-expanded={devDrawerOpen}
            aria-controls="wh-dev-drawer-panel"
            data-testid="wh-dev-drawer-toggle"
            onClick={() => setDevDrawerOpen((open) => !open)}
          >
            <span>联调工具</span>
            <span>{devDrawerOpen ? '▲' : '▼'}</span>
          </button>

          <span className="wh-top-divider" aria-hidden="true" />

          <button
            type="button"
            className="wh-top-btn"
            data-testid="wh-theme-switch"
            title={`当前：${activeThemeMeta.label}（${activeThemeMeta.subtitle}），点击切换至${WUXIA_HUD_THEMES[nextTheme].label}`}
            onClick={handleToggleTheme}
          >
            <span>HUD 样式：</span>
            <span className="wh-theme-badge">{activeThemeMeta.label}</span>
            <span>⇄ {WUXIA_HUD_THEMES[nextTheme].label}</span>
          </button>

          {statusHint ? (
            <>
              <span className="wh-top-divider" aria-hidden="true" />
              <span className="wh-status-hint" title={statusHint}>
                {statusHint}
              </span>
            </>
          ) : null}
        </div>

        {devDrawerOpen ? (
          <div
            id="wh-dev-drawer-panel"
            className="wh-panel wh-dev-drawer"
            data-testid="wh-dev-drawer"
            role="region"
            aria-label="联调工具抽屉"
          >
            <PanelCornerOrnament theme={activeTheme} />
            <div className="wh-dev-drawer-head">
              <span className="wh-dev-drawer-title">开发联调工具</span>
              <button
                type="button"
                className="wh-top-btn"
                onClick={() => setDevDrawerOpen(false)}
              >
                收起
              </button>
            </div>
            <div className="wh-dev-drawer-body">
              {devDrawerSlot ?? (
                <span className="wh-dev-drawer-empty">
                  可通过 devDrawerSlot 注入传送、画质、时辰、风场、50人压测与编辑器入口。
                </span>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* 1. 左上：角色状态框 */}
      <section className="wh-hero-anchor" aria-label="角色状态" data-testid="wh-hero-frame">
        <div className="wh-panel wh-hero-panel">
          <PanelCornerOrnament theme={activeTheme} />

          <div className="wh-portrait-wrap" aria-label={`门派徽记 ${heroSect}，等级 ${heroLevel}`}>
            <div className="wh-portrait-outer">
              <div className="wh-portrait-inner">
                <span className="wh-sect-emblem">{heroSect}</span>
              </div>
            </div>
            <span className="wh-level-seal">{heroLevel}级</span>
          </div>

          <div className="wh-hero-meta">
            <div className="wh-hero-head">
              <span className="wh-hero-title">《{heroTitle}·{heroName}》</span>
              <span className="wh-hero-silver">银 {heroSilver}</span>
            </div>

            <div className="wh-bars-stack">
              <div className="wh-meter-row">
                <span className="wh-meter-label">气血</span>
                <div
                  className="wh-meter-track"
                  role="progressbar"
                  aria-label="气血"
                  aria-valuenow={Math.round(hero.hp)}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(hero.maxHp)}
                >
                  <div className="wh-meter-fill wh-meter-fill--hp" style={{ width: `${hpPct.toFixed(1)}%` }} />
                  <div className="wh-meter-ticks" aria-hidden="true" />
                  <span className="wh-meter-val">
                    {Math.round(hero.hp)} / {Math.round(hero.maxHp)}
                  </span>
                </div>
              </div>

              <div className="wh-meter-row">
                <span className="wh-meter-label">内力</span>
                <div
                  className="wh-meter-track wh-meter-track--compact"
                  role="progressbar"
                  aria-label="内力"
                  aria-valuenow={Math.round(heroMp)}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(heroMaxMp)}
                >
                  <div className="wh-meter-fill wh-meter-fill--mp" style={{ width: `${mpPct.toFixed(1)}%` }} />
                  <div className="wh-meter-ticks" aria-hidden="true" />
                  <span className="wh-meter-val">
                    {Math.round(heroMp)} / {Math.round(heroMaxMp)}
                  </span>
                </div>
              </div>

              <div className="wh-meter-row">
                <span className="wh-meter-label">体力</span>
                <div
                  className="wh-meter-track wh-meter-track--compact"
                  role="progressbar"
                  aria-label="体力"
                  aria-valuenow={Math.round(heroStamina)}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(heroMaxStamina)}
                >
                  <div className="wh-meter-fill wh-meter-fill--stamina" style={{ width: `${staminaPct.toFixed(1)}%` }} />
                  <div className="wh-meter-ticks" aria-hidden="true" />
                  <span className="wh-meter-val">
                    {Math.round(heroStamina)} / {Math.round(heroMaxStamina)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 上中：当前目标框（无锁定/交战敌人时完全隐藏保持清爽） */}
      {target && enemyStatus ? (
        <section className="wh-target-anchor" aria-label="当前目标" data-testid="wh-target-frame">
          <div className={`wh-panel wh-target-panel ${enemyStatus.tone === 'windup' ? 'is-windup' : ''}`}>
            <PanelCornerOrnament theme={activeTheme} />
            <div className="wh-target-head">
              <div className="wh-target-identity">
                {target.title ? <span className="wh-target-title">{target.title}</span> : null}
                <span className="wh-target-name">{target.name}</span>
              </div>
              <span
                className={`wh-target-status ${
                  enemyStatus.tone === 'windup'
                    ? 'is-windup'
                    : enemyStatus.tone === 'hostile'
                      ? 'is-hostile'
                      : ''
                }`}
              >
                {enemyStatus.label}
              </span>
            </div>
            <div
              className="wh-target-track"
              role="progressbar"
              aria-label={`${target.name}气血`}
              aria-valuenow={Math.round(target.hp)}
              aria-valuemin={0}
              aria-valuemax={Math.round(target.maxHp)}
            >
              <div className="wh-meter-fill wh-meter-fill--hp" style={{ width: `${targetHpPct.toFixed(1)}%` }} />
              <div className="wh-meter-ticks" aria-hidden="true" />
              <span className="wh-meter-val">
                {Math.round(target.hp)} / {Math.round(target.maxHp)} ({Math.round(targetHpPct)}%)
              </span>
            </div>
          </div>
        </section>
      ) : null}

      {/* 3 & 4. 右侧纵轨：右上古风舆图坐标区 + 右侧中段「江湖纪事」任务追踪 */}
      <div className="wh-right-rail">
        <section className="wh-panel wh-minimap-panel" aria-label="舆图与坐标" data-testid="wh-minimap-frame">
          <PanelCornerOrnament theme={activeTheme} />
          <div className="wh-minimap-head">
            <span className="wh-minimap-zone" title={zoneName}>
              {zoneName}
            </span>
            <span className="wh-minimap-coord">
              {Math.round(heroPos.x)}, {Math.round(heroPos.y)}
            </span>
          </div>
          {minimapSlot ? (
            <div className="wh-minimap-slot" data-testid="wh-minimap-slot">
              {minimapSlot}
            </div>
          ) : (
            <div className="wh-minimap-placeholder">
              <span>舆图坐标</span>
              <span>点击小地图可跨块寻路</span>
            </div>
          )}
        </section>

        <aside className="wh-panel wh-quest-panel" aria-label="江湖纪事" data-testid="wh-quest-panel">
          <PanelCornerOrnament theme={activeTheme} />
          <div className="wh-quest-head">
            <div className="wh-quest-heading-wrap">
              <span className="wh-quest-seal" aria-hidden="true">
                纪
              </span>
              <span className="wh-quest-heading">江湖纪事</span>
            </div>
            <button
              type="button"
              className="wh-quest-toggle"
              aria-expanded={!questCollapsed}
              data-testid="wh-quest-toggle"
              onClick={() => setQuestCollapsed((c) => !c)}
            >
              {questCollapsed ? '展开' : '收起'}
            </button>
          </div>

          {!questCollapsed ? (
            <div className="wh-quest-body">
              <div className="wh-quest-subtitle">
                <span>{questTitle}</span>
                {allQuestsDone ? <span className="wh-quest-done-tag">已成</span> : null}
              </div>
              <ol className="wh-quest-list">
                {resolvedQuestSteps.map((step, index) => {
                  const isActive = !step.completed && index === firstActiveQuestIndex;
                  return (
                    <li
                      key={step.id}
                      className={`wh-quest-item ${step.completed ? 'is-done' : ''} ${isActive ? 'is-active' : ''}`}
                      data-quest-step={step.id}
                      data-completed={step.completed ? 'true' : 'false'}
                    >
                      <span className="wh-quest-check" aria-hidden="true">
                        {step.completed ? '✓' : index + 1}
                      </span>
                      <div className="wh-quest-text">
                        <div className="wh-quest-step-row">
                          <span className="wh-quest-step-label">{step.label}</span>
                          {step.target !== undefined ? (
                            <span className="wh-quest-step-progress">
                              {step.current ?? 0}/{step.target}
                            </span>
                          ) : null}
                        </div>
                        {step.detail ? <div className="wh-quest-step-detail">{step.detail}</div> : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : null}
        </aside>
      </div>

      {/* 5. 左下：淡雅半透明「江湖传闻 / 战斗纪要」滚屏日志（最多 4 条，不拦截点击） */}
      <section className="wh-log-anchor" aria-label="江湖传闻与战斗纪要" data-testid="wh-log-panel">
        <div className="wh-log-panel">
          <div className="wh-log-head">
            <span className="wh-log-title">江湖传闻 · 战斗纪要</span>
            <span>近 {visibleLogs.length} 条</span>
          </div>
          <ul className="wh-log-list">
            {visibleLogs.map((entry) => {
              const kind = entry.kind ?? 'rumor';
              return (
                <li key={entry.id} className={`wh-log-item wh-log-item--${kind}`}>
                  <span className="wh-log-tag">[{LOG_KIND_LABEL[kind]}]</span>
                  <span className="wh-log-msg">{entry.text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* 6. 底部正中：正统端游武学快捷栏 + 底部横贯式暗金经验条 */}
      <section className="wh-dock-anchor" aria-label="武学快捷栏与修为经验" data-testid="wh-action-dock">
        <div className="wh-panel wh-dock-panel">
          <PanelCornerOrnament theme={activeTheme} />

          <div className="wh-dock-stance-bar">
            <div className="wh-stance-pill">
              <span>流云三式</span>
              <span className="wh-stance-name" data-testid="wh-active-stance">
                {stance.activeLabel}
              </span>
              <span className="wh-stance-pips" aria-hidden="true">
                {([1, 2, 3] as const).map((idx) => (
                  <i key={idx} className={`wh-stance-pip ${stance.step >= idx ? 'is-lit' : ''}`} />
                ))}
              </span>
            </div>
            <span className="wh-combo-badge">
              {comboCount > 0 ? `${comboCount} 连击` : weaponDrawn ? '青锋出鞘' : '敛锋归鞘'}
            </span>
          </div>

          <div className="wh-slots-row" role="toolbar" aria-label="武学招式快捷栏">
            {/* J：流云三式 */}
            <button
              type="button"
              className={`wh-slot ${stance.step > 0 ? 'is-active' : ''}`}
              data-testid="wh-slot-combo"
              onClick={() => onAction?.('combo')}
            >
              <span className="wh-slot-key">J</span>
              <span className="wh-slot-icon">
                <ComboIcon />
              </span>
              <span className="wh-slot-name">流云三式</span>
              <span className="wh-slot-sub">{stance.step > 0 ? stance.activeLabel : '拂云起手'}</span>
            </button>

            {/* K：格挡 */}
            <button
              type="button"
              className={`wh-slot ${isGuarding ? 'is-guarding' : ''}`}
              aria-pressed={isGuarding}
              data-testid="wh-slot-guard"
              onMouseDown={() => onGuardChange?.(true)}
              onMouseUp={() => onGuardChange?.(false)}
              onMouseLeave={() => {
                if (isGuarding) onGuardChange?.(false);
              }}
            >
              <span className="wh-slot-key">K</span>
              <span className="wh-slot-icon">
                <GuardIcon />
              </span>
              <span className="wh-slot-name">格挡</span>
              <span className="wh-slot-sub">{isGuarding ? '架招中' : '按住守势'}</span>
            </button>

            {/* 1：突进破阵（含实时冷却遮罩与倒计时） */}
            <button
              type="button"
              className={`wh-slot ${dashCdPct > 0 ? 'is-cooldown' : ''}`}
              data-testid="wh-slot-dash"
              onClick={() => onAction?.('dash')}
            >
              <span className="wh-slot-key">1</span>
              <span className="wh-slot-icon">
                <DashIcon />
              </span>
              <span className="wh-slot-name">突进破阵</span>
              <span className="wh-slot-sub">{dashCdPct > 0 ? '调息中' : '就绪'}</span>
              {dashCdPct > 0 ? (
                <>
                  <span
                    className="wh-slot-cd-mask"
                    data-testid="wh-dash-cd-mask"
                    style={{ height: `${dashCdPct.toFixed(1)}%` }}
                    aria-hidden="true"
                  />
                  <span className="wh-slot-cd-text" data-testid="wh-dash-cd-text">
                    {dashCdText}
                  </span>
                </>
              ) : null}
            </button>

            {/* F：拔收 */}
            <button
              type="button"
              className={`wh-slot ${weaponDrawn ? 'is-active' : ''}`}
              aria-pressed={weaponDrawn}
              data-testid="wh-slot-sheathe"
              onClick={() => onAction?.('sheathe')}
            >
              <span className="wh-slot-key">F</span>
              <span className="wh-slot-icon">
                <SheatheIcon drawn={weaponDrawn} />
              </span>
              <span className="wh-slot-name">拔收</span>
              <span className="wh-slot-sub">{weaponDrawn ? '已拔剑' : '已入鞘'}</span>
            </button>

            {/* Space：闪避 */}
            <button
              type="button"
              className={`wh-slot ${dodgeCdPct > 0 ? 'is-cooldown' : ''}`}
              data-testid="wh-slot-dodge"
              onClick={() => onAction?.('dodge')}
            >
              <span className="wh-slot-key">Space</span>
              <span className="wh-slot-icon">
                <DodgeIcon />
              </span>
              <span className="wh-slot-name">闪避</span>
              <span className="wh-slot-sub">{dodgeCdPct > 0 ? '换气中' : '身法'}</span>
              {dodgeCdPct > 0 ? (
                <>
                  <span className="wh-slot-cd-mask" style={{ height: `${dodgeCdPct.toFixed(1)}%` }} aria-hidden="true" />
                  <span className="wh-slot-cd-text">{dodgeCdText}</span>
                </>
              ) : null}
            </button>

            {/* R：金疮药 */}
            <button
              type="button"
              className={`wh-slot ${potionCdPct > 0 ? 'is-cooldown' : ''}`}
              data-testid="wh-slot-potion"
              onClick={() => onAction?.('potion')}
            >
              <span className="wh-slot-key">R</span>
              <span className="wh-slot-count">×{potionCount}</span>
              <span className="wh-slot-icon">
                <PotionIcon />
              </span>
              <span className="wh-slot-name">金疮药</span>
              <span className="wh-slot-sub">{potionCdPct > 0 ? '药效中' : '回血'}</span>
              {potionCdPct > 0 ? (
                <>
                  <span className="wh-slot-cd-mask" style={{ height: `${potionCdPct.toFixed(1)}%` }} aria-hidden="true" />
                  <span className="wh-slot-cd-text">{potionCdText}</span>
                </>
              ) : null}
            </button>
          </div>

          {/* 底部横贯式暗金经验条 */}
          <div className="wh-exp-wrap">
            <div
              className="wh-exp-track"
              role="progressbar"
              aria-label="修为经验"
              aria-valuenow={Math.round(heroExp)}
              aria-valuemin={0}
              aria-valuemax={Math.round(heroMaxExp)}
              data-testid="wh-exp-bar"
            >
              <div className="wh-exp-fill" style={{ width: `${expPct.toFixed(1)}%` }} />
              <div className="wh-exp-ticks" aria-hidden="true" />
            </div>
            <div className="wh-exp-meta">
              <span>修为历练</span>
              <span>
                {Math.round(heroExp)} / {Math.round(heroMaxExp)} ({Math.round(expPct)}%)
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default WuxiaHudShowcase;
