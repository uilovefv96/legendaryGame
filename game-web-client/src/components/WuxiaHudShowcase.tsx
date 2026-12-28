import { useEffect, useMemo, useState, type ReactNode } from 'react';
import '../styles/wuxiaHud.css';
import { HudAtmosphereBar } from './hud/HudAtmosphereBar';
import { resolvePoeticBannerCopy } from './hud/HudPoeticBanner';
import type {
  HudAtmosphereState,
  HudDressingOption,
  HudTimeOfDay,
  HudWeatherMode,
} from './hud/hudTypes';

/** 两套可实时切换评审的轻盈通透国风端游 HUD 主题（路线 A+：天刀极简留白美学）。 */
export type WuxiaHudTheme = 'ebony-bronze' | 'ink-vellum';

/** 武学快捷栏可触发操作标识。 */
export type WuxiaHudActionId = 'combo' | 'dash' | 'sheathe' | 'dodge' | 'potion';

/** 右下极简系统菜单标识。 */
export type WuxiaHudMenuId = 'character' | 'bag' | 'skills' | 'journal' | 'map';

/** 当前锁定敌目标的行为态（兼容 WorldEnemyState）。 */
export type WuxiaHudEnemyStatus = 'idle' | 'chase' | 'windup' | 'recover' | 'engaged';

/** 右下极简小功能图标栏可展开的互斥抽屉类型（默认全部收起，点开即用）。 */
type UtilityPopoverId = 'none' | 'atmosphere' | 'dressing' | 'dev';

export interface WuxiaHudThemeMeta {
  id: WuxiaHudTheme;
  label: string;
  subtitle: string;
}

export const WUXIA_HUD_THEMES: Record<WuxiaHudTheme, WuxiaHudThemeMeta> = {
  'ebony-bronze': {
    id: 'ebony-bronze',
    label: '清霜轻墨',
    subtitle: '轻墨雾面高通透 · 细银鎏金 1px 细线 · 轻盈圆罗盘',
  },
  'ink-vellum': {
    id: 'ink-vellum',
    label: '素笺清雅',
    subtitle: '月白宣纸轻雾面 · 极细方舆图 · 晴雪双态高可读',
  },
};

/** 路线 A+ 天刀轻盈国风色板常量（高通透轻墨/月白 + 细银鎏金 + 朱砂印点缀）。 */
export const WUXIA_HUD_PALETTE = {
  hp: '#9a2722',
  hpHighlight: '#d94d3e',
  mp: '#255a88',
  mpHighlight: '#5ba5dc',
  stamina: '#287761',
  staminaHighlight: '#64c6a7',
  exp: '#c5a66a',
  expHighlight: '#e8cfa0',
  textPrimary: '#f5f7f9',
  textSecondary: '#d8cfb8',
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
  poise?: number;
  maxPoise?: number;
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
  /** 非受控模式下的默认主题，默认 'ebony-bronze'（清霜轻墨·轻盈通透）。 */
  defaultTheme?: WuxiaHudTheme;
  /** 主题切换回调。 */
  onThemeChange?: (next: WuxiaHudTheme) => void;

  /** 左上角主角状态与三管轻盈细条（气血/内力/轻功）。 */
  hero: WuxiaHudHeroState;
  /** 上中当前锁定或交战目标；为 null/undefined 时完全隐藏保持视野清爽。 */
  target?: WuxiaHudTargetState | null;
  /** 底部武学快捷栏与战斗连招状态。 */
  combat?: WuxiaHudCombatState;

  /** 右上舆图坐标区提示：区域名与世界坐标。 */
  zoneName?: string;
  heroPos?: { x: number; y: number };
  /** 联调抽屉内辅助状态提示（帧率、模型名或不可达提示，不占主视野）。 */
  statusHint?: string;

  /** 右上「江湖纪事」任务标题与步骤；默认精简为 1–2 行紧凑无框条目，可展开/折叠。 */
  questTitle?: string;
  questSteps?: ReadonlyArray<WuxiaHudQuestStep>;
  defaultQuestCollapsed?: boolean;
  /** 是否默认展开全部任务步骤，默认 false（仅展示 1–2 行紧凑条目）。 */
  defaultQuestShowAll?: boolean;

  /** 左下极简无框浮动「江湖传闻 / 战斗纪要」，默认最多 3 条且支持一键折叠。 */
  logs?: ReadonlyArray<WuxiaHudLogEntry>;
  maxLogs?: number;
  defaultLogCollapsed?: boolean;

  /** 右上小地图插槽，直接挂载现有可点击小地图而不破坏寻路。 */
  minimapSlot?: ReactNode;
  /** 联调工具折叠抽屉插槽，收纳传送/画质/风场/压测/图集入口。 */
  devDrawerSlot?: ReactNode;
  /** 联调抽屉默认是否展开，默认 false（折叠）。 */
  defaultDevDrawerOpen?: boolean;
  /** 探索呼吸淡隐默认状态，默认 false。 */
  defaultAmbientFade?: boolean;

  /** 收折进右下极简小功能图标栏的天气/昼夜控制（默认收起，点开即用）。 */
  atmosphere?: HudAtmosphereState;
  onTimeOfDayChange?: (timeOfDay: HudTimeOfDay) => void;
  onWeatherChange?: (weatherMode: HudWeatherMode, snowAmount: number) => void;

  /** 收折进右下极简小功能图标栏的易容换装预设（默认收起，点开即用）。 */
  dressingOptions?: ReadonlyArray<HudDressingOption>;
  activeDressingId?: string;
  onSelectDressing?: (recipeId: string) => void;
  defaultDressingOpen?: boolean;

  /** 开发态角色工作台与地图编辑器入口（收折进右下联调抽屉，生产态自动剔除）。 */
  onOpenWorkbench?: (target: 'character' | 'map') => void;

  /** 武学快捷栏交互回调。 */
  onAction?: (action: WuxiaHudActionId) => void;
  onGuardChange?: (guarding: boolean) => void;
  /** 右下极简系统菜单点击回调。 */
  onMenuAction?: (menuId: WuxiaHudMenuId) => void;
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

/** 截取最近 N 条日志（默认最多 3 条），保证左下浮动传闻轻盈不遮角色。 */
export function sliceRecentLogs(
  logs: ReadonlyArray<WuxiaHudLogEntry> | undefined,
  maxItems = 3
): ReadonlyArray<WuxiaHudLogEntry> {
  const source = logs === undefined ? DEFAULT_WUXIA_LOGS : logs;
  if (maxItems <= 0) return [];
  return source.length > maxItems ? source.slice(source.length - maxItems) : source;
}

/**
 * 精简「江湖纪事」为最多 2 行紧凑任务条目（默认展示当前进行中目标 + 下一目标；全部完成时仅保留 1 条总结）。
 */
export function selectCompactQuestSteps(
  steps: ReadonlyArray<WuxiaHudQuestStep>,
  maxLines = 2
): ReadonlyArray<WuxiaHudQuestStep> {
  if (steps.length <= maxLines) return steps;
  const firstActiveIdx = steps.findIndex((s) => !s.completed);
  if (firstActiveIdx === -1) {
    return steps.slice(steps.length - 1);
  }
  const slice = steps.slice(firstActiveIdx, firstActiveIdx + maxLines);
  if (slice.length < maxLines && firstActiveIdx > 0) {
    return steps.slice(Math.max(0, steps.length - maxLines));
  }
  return slice;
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

/** 依据敌方架势字段或行为态推导目标 2px 浅金架势条比例。 */
export function resolveTargetPoisePercent(target: WuxiaHudTargetState): number {
  if (target.poise !== undefined && target.maxPoise !== undefined) {
    return clampPercent(target.poise, target.maxPoise);
  }
  switch (target.status) {
    case 'windup':
      return 92;
    case 'recover':
      return 28;
    case 'chase':
    case 'engaged':
      return 64;
    case 'idle':
    default:
      return 78;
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

/* ================= 精致极简线性国风矢量图标（细银/月白单线，零 Emoji） ================= */

/** 左上极简门派细剑徽 */
function SectSwordEmblemSvg() {
  return (
    <svg viewBox="0 0 28 28" className="wh-emblem-svg" aria-hidden="true">
      <path d="M14 4 L15.4 8 L14.7 18.4 H13.3 L12.6 8 Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M14 6 V18.2" stroke="rgba(232, 207, 160, 0.85)" strokeWidth="0.85" />
      <path d="M10 18.6 C11.6 17.7 16.4 17.7 18 18.6" fill="none" stroke="#e8cfa0" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M14 19 V23.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="14" cy="24" r="1.1" fill="#e8cfa0" />
    </svg>
  );
}

/** 银两方孔钱微标 */
function CoinIcon() {
  return (
    <svg viewBox="0 0 14 14" className="wh-coin-svg" aria-hidden="true">
      <circle cx="7" cy="7" r="5.1" fill="none" stroke="currentColor" strokeWidth="1.1" />
      <rect x="5.3" y="5.3" width="3.4" height="3.4" fill="none" stroke="currentColor" strokeWidth="0.95" />
    </svg>
  );
}

/** 极简齿轮图标（联调工具与工坊抽屉） */
function GearIcon() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="2.7" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M9 2.6 V4.4 M9 13.6 V15.4 M2.6 9 H4.4 M13.6 9 H15.4 M4.5 4.5 L5.7 5.7 M12.3 12.3 L13.5 13.5 M13.5 4.5 L12.3 5.7 M5.7 12.3 L4.5 13.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 天时晴雪图标（太阳+雪花折半细线） */
function WeatherIcon({ snowy }: { snowy: boolean }) {
  if (snowy) {
    return (
      <svg viewBox="0 0 18 18" aria-hidden="true">
        <path
          d="M9 2.5 V15.5 M3.4 5.8 L14.6 12.2 M14.6 5.8 L3.4 12.2"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <circle cx="9" cy="9" r="1.6" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="3.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M9 2.5 V4.3 M9 13.7 V15.5 M2.5 9 H4.3 M13.7 9 H15.5 M4.4 4.4 L5.7 5.7 M12.3 12.3 L13.6 13.6 M13.6 4.4 L12.3 5.7 M5.7 12.3 L4.4 13.6"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 易容换装（交领汉服袍襟细线图标） */
function DressingIcon() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <path
        d="M6.4 3.4 L9 6.6 L11.6 3.4 L14.8 5.4 L13.4 8.2 L12.2 7.5 V14.8 H5.8 V7.5 L4.6 8.2 L3.2 5.4 Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M9 6.6 L11 10.6" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" />
    </svg>
  );
}

/** 主题样式极简切换图标（圆罗盘 ⇄ 极细方舆图） */
function ThemeToggleIcon({ theme }: { theme: WuxiaHudTheme }) {
  if (theme === 'ebony-bronze') {
    return (
      <svg viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <path d="M9 5.2 L10.5 9 L9 12.8 L7.5 9 Z" fill="none" stroke="currentColor" strokeWidth="1.05" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <rect x="3.5" y="4" width="11" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.5 7 H6.4 M11.6 11 H14.5" stroke="currentColor" strokeWidth="1.05" />
    </svg>
  );
}

/* 六枚核心武学快捷槽线性矢量图标 */

function ComboIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.8 19.2 L18.8 5.2" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
      <path d="M14.4 5.2 H18.8 V9.6" fill="none" stroke="#e8cfa0" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 14.4 L9.6 17" stroke="#e8cfa0" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M5.6 11 C9.5 10.6 14 8.4 17.2 4.8" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" opacity="0.62" />
    </svg>
  );
}

function GuardIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="7.2" fill="none" stroke="#e8cfa0" strokeWidth="1.3" />
      <circle cx="12" cy="12" r="3.9" fill="none" stroke="currentColor" strokeWidth="1.05" opacity="0.82" />
      <path d="M12 4.8 V8 M12 16 V19.2 M4.8 12 H8 M16 12 H19.2" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" />
      <circle cx="12" cy="12" r="1.15" fill="#e8cfa0" />
    </svg>
  );
}

function DashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.2 17.4 L19.4 6.6 L14.8 14.2 L10.2 14.8 Z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M4.6 12.2 L11.5 8.8 M6.6 19.4 L14.4 16.3" stroke="#e8cfa0" strokeWidth="1.15" strokeLinecap="round" />
    </svg>
  );
}

function DodgeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.2 16 C8.6 15.2 11.6 10 18.8 7.6" fill="none" stroke="#7bd6b8" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M5.6 19.4 C10.8 18.5 14.8 14.8 19.8 11.4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />
      <path d="M16.2 6.5 L19.4 7.5 L17.6 10.2" fill="none" stroke="#e8cfa0" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SheatheIcon({ drawn }: { drawn: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5.5 18.5 L16.5 7.5" stroke={drawn ? '#f5f7f9' : '#d0c4a8'} strokeWidth="1.45" strokeLinecap="round" />
      <path d="M8.2 13.2 L10.8 15.8" stroke="#e8cfa0" strokeWidth="1.35" strokeLinecap="round" />
      <path
        d={drawn ? 'M14 5.5 H18.5 V10' : 'M18.5 10 H14 V5.5'}
        fill="none"
        stroke={drawn ? '#e8cfa0' : '#a8a08e'}
        strokeWidth="1.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PotionIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M10.2 4.6 H13.8 L13.1 7.2 C15.2 8 15.8 9.8 14.4 11.4 C16.6 12.8 16.8 17.4 13.8 19 H10.2 C7.2 17.4 7.4 12.8 9.6 11.4 C8.2 9.8 8.8 8 10.9 7.2 Z"
        fill="rgba(100, 198, 167, 0.24)"
        stroke="#e8cfa0"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M9.4 11.6 H14.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

/* 右下角极简细银线性系统菜单图标 */

function CharacterMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="6.6" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5 16 C5.6 12.8 7.6 11.3 10 11.3 C12.4 11.3 14.4 12.8 15 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function BagMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M7.3 6.8 C7.3 5.1 8.5 4.2 10 4.2 C11.5 4.2 12.7 5.1 12.7 6.8" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M5.4 7.2 H14.6 L15.5 15.6 H4.5 Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M8.5 10.2 H11.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

function SkillsMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5.2 4.4 H14.6 V15.6 H5.2 Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M7.7 4.4 V15.6 M10 7.7 H12.6 M10 10.7 H12.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

function JournalMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4.8 5.2 H15.2 V14.8 H4.8 Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M7.6 5.2 V14.8 M10 5.2 V14.8 M12.4 5.2 V14.8" stroke="currentColor" strokeWidth="1" opacity="0.72" />
    </svg>
  );
}

function MapMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 5.6 L7.8 4.5 L12.2 5.8 L16 4.7 V14.3 L12.2 15.4 L7.8 14.1 L4 15.2 Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M7.8 4.5 V14.1 M12.2 5.8 V15.4" stroke="currentColor" strokeWidth="1" opacity="0.75" />
    </svg>
  );
}

function AmbientFadeIcon({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M3.4 10 C5.3 6.9 7.6 5.6 10 5.6 C12.4 5.6 14.7 6.9 16.6 10 C14.7 13.1 12.4 14.4 10 14.4 C7.6 14.4 5.3 13.1 3.4 10 Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="10" cy="10" r="1.9" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/** 极简轻罗盘 1px 细银/鎏金刻度环（去掉厚重旧铜大框，仅留纤细四向微刻） */
function CompassDialOverlay() {
  return (
    <svg viewBox="0 0 124 124" className="wh-compass-dial" aria-hidden="true">
      <circle cx="62" cy="62" r="59" fill="none" stroke="rgba(236, 241, 246, 0.34)" strokeWidth="1" />
      <circle cx="62" cy="62" r="55.5" fill="none" stroke="rgba(232, 207, 160, 0.24)" strokeWidth="0.75" strokeDasharray="2 4" />
      <path
        d="M62 2.5 V7 M62 117 V121.5 M2.5 62 H7 M117 62 H121.5"
        stroke="rgba(236, 241, 246, 0.68)"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

const LOG_KIND_LABEL: Record<NonNullable<WuxiaHudLogEntry['kind']>, string> = {
  rumor: '传闻',
  combat: '战报',
  loot: '拾遗',
  system: '提示',
};

const SYSTEM_MENU_ITEMS: ReadonlyArray<{
  id: WuxiaHudMenuId;
  keyLabel: string;
  label: string;
}> = [
  { id: 'character', keyLabel: 'C', label: '角色' },
  { id: 'bag', keyLabel: 'B', label: '行囊' },
  { id: 'skills', keyLabel: 'N', label: '武学' },
  { id: 'journal', keyLabel: 'L', label: '江湖志' },
  { id: 'map', keyLabel: 'M', label: '大地图' },
];

function renderSystemMenuIcon(id: WuxiaHudMenuId) {
  switch (id) {
    case 'character':
      return <CharacterMenuIcon />;
    case 'bag':
      return <BagMenuIcon />;
    case 'skills':
      return <SkillsMenuIcon />;
    case 'journal':
      return <JournalMenuIcon />;
    case 'map':
      return <MapMenuIcon />;
  }
}

/**
 * Legendary Online 路线 A+ 极简轻盈通透单层国风 HUD（对标《天涯明月刀》与原型视频 01/02）：
 * - 单一清爽主 HUD 层：彻底消除双层叠压与 35% 四角硬暗角（常规探索零暗角，主视野通透度 ≥ 94%）；
 * - 高通透轻墨/月白雾面微背板（≤ 26–32% 透明度 + 轻量 backdrop-filter）+ 细银/月白/浅淡鎏金 1px 细线 + 朱砂小印点缀；
 * - 天气/昼夜、易容换装、角色工作台、地图编辑器与联调工具全部收折进右下角极简小功能图标栏，默认收起、点开即用。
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
  defaultQuestShowAll = false,
  logs,
  maxLogs = 3,
  defaultLogCollapsed = false,
  minimapSlot,
  devDrawerSlot,
  defaultDevDrawerOpen = false,
  defaultAmbientFade = false,
  atmosphere,
  onTimeOfDayChange,
  onWeatherChange,
  dressingOptions,
  activeDressingId,
  onSelectDressing,
  defaultDressingOpen = false,
  onOpenWorkbench,
  onAction,
  onGuardChange,
  onMenuAction,
}: WuxiaHudShowcaseProps) {
  const [internalTheme, setInternalTheme] = useState<WuxiaHudTheme>(defaultTheme);
  const [questCollapsed, setQuestCollapsed] = useState(defaultQuestCollapsed);
  const [questShowAll, setQuestShowAll] = useState(defaultQuestShowAll);
  const [logCollapsed, setLogCollapsed] = useState(defaultLogCollapsed);
  const [activePopover, setActivePopover] = useState<UtilityPopoverId>(() => {
    if (defaultDevDrawerOpen) return 'dev';
    if (defaultDressingOpen) return 'dressing';
    return 'none';
  });
  const [ambientFade, setAmbientFade] = useState(defaultAmbientFade);

  // 记录 30 秒闭环主线的单调完成状态，避免玩家短暂折返时已达成节点回退
  const [milestones, setMilestones] = useState({ exitedGate: false, crossedBridge: false });

  const activeTheme: WuxiaHudTheme = theme ?? internalTheme;
  const activeThemeMeta = WUXIA_HUD_THEMES[activeTheme];
  const nextTheme: WuxiaHudTheme = activeTheme === 'ebony-bronze' ? 'ink-vellum' : 'ebony-bronze';
  const isCompassMode = activeTheme === 'ebony-bronze';

  const devDrawerOpen = activePopover === 'dev';
  const atmosphereOpen = activePopover === 'atmosphere';
  const dressingOpen = activePopover === 'dressing';

  const togglePopover = (id: Exclude<UtilityPopoverId, 'none'>) => {
    setActivePopover((curr) => (curr === id ? 'none' : id));
  };

  useEffect(() => {
    if (activePopover === 'none' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActivePopover('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePopover]);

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

  const visibleQuestSteps = useMemo(
    () => (questShowAll ? resolvedQuestSteps : selectCompactQuestSteps(resolvedQuestSteps, 2)),
    [resolvedQuestSteps, questShowAll]
  );

  const firstActiveQuestId = resolvedQuestSteps.find((s) => !s.completed)?.id ?? null;
  const completedQuestCount = resolvedQuestSteps.filter((s) => s.completed).length;
  const allQuestsDone = resolvedQuestSteps.length > 0 && firstActiveQuestId === null;
  const hasMoreQuestSteps = resolvedQuestSteps.length > 2;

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

  const visibleLogs = sliceRecentLogs(logs, maxLogs);
  const enemyStatus = target ? getEnemyStatusMeta(target.status) : null;
  const targetHpPct = target ? clampPercent(target.hp, target.maxHp) : 0;
  const targetPoisePct = target ? resolveTargetPoisePercent(target) : 0;

  const poeticCopy = useMemo(() => {
    if (!atmosphere) return null;
    return resolvePoeticBannerCopy({
      weatherMode: atmosphere.weatherMode,
      snowAmount: atmosphere.snowAmount,
      timeOfDay: atmosphere.timeOfDay,
      zoneName,
    });
  }, [atmosphere, zoneName]);

  // 交战态（锁定目标、格挡或连击中）自动唤醒呼吸淡隐；常规探索默认零暗角，仅危血时轻柔提示
  const inCombat = Boolean(target) || isGuarding || comboCount > 0;
  const isLowHp = hpPct > 0 && hpPct < 30;
  const isAmbientResting = ambientFade && !inCombat && activePopover === 'none';

  return (
    <div
      className={`wuxia-hud ${isAmbientResting ? 'is-ambient-fade' : ''}`}
      data-hud-theme={activeTheme}
      data-ambient-fade={ambientFade ? 'true' : 'false'}
      data-testid="wuxia-hud-root"
      aria-label="武侠端游正式 HUD"
    >
      {/* 常规探索彻底零暗角（opacity: 0），仅角色危血时微亮朱红边缘提示 */}
      <div
        className={`wh-vignette ${isLowHp ? 'is-low-hp' : ''}`}
        data-vignette={isLowHp ? 'low-hp' : 'none'}
        aria-hidden="true"
      />

      {/* 1. 左上角：紧凑轻盈角色徽标 + 细长高质感气血/内力/轻功条 */}
      <section className="wh-hero-anchor" aria-label="角色状态" data-testid="wh-hero-frame">
        <div className="wh-hero-cluster">
          <div className="wh-emblem-wrap" aria-label={`门派徽记 ${heroSect}，等级 ${heroLevel}`}>
            <div className="wh-emblem-ring">
              <SectSwordEmblemSvg />
            </div>
            <span className="wh-level-badge" title={`等级 ${heroLevel}`}>
              {heroLevel}
            </span>
          </div>

          <div className="wh-hero-info">
            <div className="wh-hero-topline">
              <span className="wh-hero-name" title={`${heroTitle}·${heroName}`}>
                {heroName}
              </span>
              <span className="wh-sect-seal" aria-label={`门派：${heroSect}`}>
                {heroSect}
              </span>
              <span className="wh-hero-silver" title={`银两 ${heroSilver}`}>
                <CoinIcon />
                <span>{heroSilver}</span>
              </span>
            </div>

            <div className="wh-blade-bars">
              {/* 气血：5px 细长高质感朱红条 */}
              <div className="wh-blade-row wh-blade-row--hp">
                <div
                  className="wh-blade-track wh-blade-track--hp"
                  role="progressbar"
                  aria-label="气血"
                  aria-valuenow={Math.round(hero.hp)}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(hero.maxHp)}
                >
                  <div className="wh-blade-fill wh-blade-fill--hp" style={{ width: `${hpPct.toFixed(1)}%` }} />
                </div>
                <span className="wh-blade-val">
                  {Math.round(hero.hp)} / {Math.round(hero.maxHp)}
                </span>
              </div>

              {/* 内力：3.5px 黛青细条 */}
              <div className="wh-blade-row wh-blade-row--mp">
                <div
                  className="wh-blade-track wh-blade-track--mp"
                  role="progressbar"
                  aria-label="内力"
                  aria-valuenow={Math.round(heroMp)}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(heroMaxMp)}
                >
                  <div className="wh-blade-fill wh-blade-fill--mp" style={{ width: `${mpPct.toFixed(1)}%` }} />
                </div>
                <span className="wh-blade-val wh-blade-val--sub">
                  {Math.round(heroMp)} / {Math.round(heroMaxMp)}
                </span>
              </div>

              {/* 轻功：2.5px 天青玉细线 */}
              <div className="wh-blade-row wh-blade-row--stamina">
                <div
                  className="wh-blade-track wh-blade-track--stamina"
                  role="progressbar"
                  aria-label="轻功"
                  aria-valuenow={Math.round(heroStamina)}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(heroMaxStamina)}
                >
                  <div className="wh-blade-fill wh-blade-fill--stamina" style={{ width: `${staminaPct.toFixed(1)}%` }} />
                </div>
                <span className="wh-blade-val wh-blade-val--tiny">
                  {Math.round(heroStamina)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 上中：极细无框目标条（无锁定目标时完全不渲染，零顶栏遮挡） */}
      {target && enemyStatus ? (
        <section
          className={`wh-target-anchor ${enemyStatus.tone === 'windup' ? 'is-windup' : ''}`}
          aria-label="当前目标"
          data-testid="wh-target-frame"
        >
          <div className="wh-target-topline">
            <div className="wh-target-identity">
              {target.title ? <span className="wh-target-title">{target.title}</span> : null}
              <span className="wh-target-name">{target.name}</span>
              {target.level !== undefined ? <span className="wh-target-lvl">Lv.{target.level}</span> : null}
            </div>
            <div className="wh-target-right">
              <span className="wh-target-hp-text">
                {Math.round(target.hp)} / {Math.round(target.maxHp)}
              </span>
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
          </div>

          <div
            className="wh-target-hp-track"
            role="progressbar"
            aria-label={`${target.name}气血`}
            aria-valuenow={Math.round(target.hp)}
            aria-valuemin={0}
            aria-valuemax={Math.round(target.maxHp)}
          >
            <div className="wh-target-hp-fill" style={{ width: `${targetHpPct.toFixed(1)}%` }} />
          </div>

          <div
            className="wh-target-poise-track"
            role="progressbar"
            aria-label={`${target.name}架势`}
            aria-valuenow={Math.round(targetPoisePct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="wh-target-poise-fill" style={{ width: `${targetPoisePct.toFixed(1)}%` }} />
          </div>
        </section>
      ) : null}

      {/* 3. 右上角：轻巧通透小地图 + 1–2 行紧凑无框「江湖纪事」（可折叠） */}
      <div className="wh-right-rail">
        <section
          className={`wh-minimap-wrap ${isCompassMode ? 'wh-minimap--compass' : 'wh-minimap--frame'}`}
          aria-label="舆图与坐标"
          data-testid="wh-minimap-frame"
        >
          <div className="wh-minimap-stage">
            <span className="wh-compass-north" aria-hidden="true">
              北
            </span>
            {isCompassMode ? <CompassDialOverlay /> : null}

            <div className="wh-minimap-viewport">
              {minimapSlot ? (
                <div className="wh-minimap-slot" data-testid="wh-minimap-slot">
                  {minimapSlot}
                </div>
              ) : (
                <div className="wh-minimap-placeholder">
                  <span>舆图</span>
                </div>
              )}
            </div>
          </div>

          <div className="wh-minimap-caption">
            <span className="wh-minimap-zone" title={zoneName}>
              {zoneName}
            </span>
            <span className="wh-minimap-coord">
              {Math.round(heroPos.x)}, {Math.round(heroPos.y)}
            </span>
          </div>
        </section>

        {/* 右上精简「江湖纪事」：默认 1–2 行紧凑无框条目，支持一键展开全部或折叠 */}
        <aside className="wh-quest-rail" aria-label="江湖纪事" data-testid="wh-quest-panel">
          <div className="wh-quest-head">
            <button
              type="button"
              className="wh-quest-toggle"
              aria-expanded={!questCollapsed}
              data-testid="wh-quest-toggle"
              onClick={() => setQuestCollapsed((c) => !c)}
            >
              {questCollapsed ? '展开' : '收起'}
            </button>
            {!questCollapsed && hasMoreQuestSteps ? (
              <button
                type="button"
                className="wh-quest-toggle"
                aria-expanded={questShowAll}
                data-testid="wh-quest-expand-all"
                onClick={() => setQuestShowAll((v) => !v)}
              >
                {questShowAll ? '精简' : `${completedQuestCount}/${resolvedQuestSteps.length}`}
              </button>
            ) : null}
            <span className="wh-quest-heading" title={questTitle}>
              江湖纪事
            </span>
            <i className="wh-quest-diamond" aria-hidden="true" />
          </div>

          {!questCollapsed ? (
            <div className="wh-quest-body">
              {allQuestsDone && !questShowAll ? (
                <div className="wh-quest-summary-done">
                  <span className="wh-quest-done-tag">已成</span>
                  <span>{questTitle}</span>
                </div>
              ) : (
                <>
                  {questShowAll ? (
                    <div className="wh-quest-subtitle">
                      {allQuestsDone ? <span className="wh-quest-done-tag">已成</span> : null}
                      <span>{questTitle}</span>
                    </div>
                  ) : null}
                  <ol className="wh-quest-list">
                    {visibleQuestSteps.map((step) => {
                      const isActive = !step.completed && step.id === firstActiveQuestId;
                      return (
                        <li
                          key={step.id}
                          className={`wh-quest-item ${step.completed ? 'is-done' : ''} ${isActive ? 'is-active' : ''}`}
                          data-quest-step={step.id}
                          data-completed={step.completed ? 'true' : 'false'}
                        >
                          <div className="wh-quest-step-row">
                            {step.target !== undefined ? (
                              <span className="wh-quest-step-progress">
                                {step.current ?? 0}/{step.target}
                              </span>
                            ) : null}
                            <span className="wh-quest-step-label">{step.label}</span>
                            <span className="wh-quest-dot" aria-hidden="true">
                              {step.completed ? '✓' : ''}
                            </span>
                          </div>
                          {questShowAll && step.detail && isActive ? (
                            <div className="wh-quest-step-detail">{step.detail}</div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                </>
              )}
            </div>
          ) : null}
        </aside>
      </div>

      {/* 4. 左下角：极简半透明无框浮动江湖传闻/提示流（一键折叠，默认只显最新 2–3 条） */}
      <section
        className={`wh-log-anchor ${logCollapsed ? 'is-collapsed' : ''}`}
        aria-label="江湖传闻与战斗纪要"
        data-testid="wh-log-panel"
      >
        {!logCollapsed ? (
          <ul className="wh-log-list">
            {visibleLogs.map((entry, idx) => {
              const kind = entry.kind ?? 'rumor';
              const fadeStep =
                visibleLogs.length <= 1 ? 3 : Math.min(3, Math.floor((idx / (visibleLogs.length - 1)) * 3));
              return (
                <li key={entry.id} className={`wh-log-item wh-log-item--${kind} wh-log-fade--${fadeStep}`}>
                  <span className="wh-log-tag">[{LOG_KIND_LABEL[kind]}]</span>
                  <span className="wh-log-msg">{entry.text}</span>
                </li>
              );
            })}
          </ul>
        ) : null}
        <button
          type="button"
          className="wh-log-toggle"
          data-testid="wh-log-toggle"
          aria-expanded={!logCollapsed}
          aria-label={logCollapsed ? '展开江湖传闻' : '收起江湖传闻'}
          title={logCollapsed ? '展开江湖传闻' : '收起江湖传闻'}
          onClick={() => setLogCollapsed((c) => !c)}
        >
          <span>{logCollapsed ? '传闻 ▸' : '传闻 ▾'}</span>
        </button>
      </section>

      {/* 5. 正中下：精致轻盈单行核心招式快捷栏（无厚重八角金属翼框，保留清晰按键与冷却反馈） */}
      <section className="wh-dock-anchor" aria-label="武学快捷栏" data-testid="wh-action-dock">
        <div
          className="wh-stance-diamonds"
          title={`流云三式 · ${stance.activeLabel}${comboCount > 0 ? ` · ${comboCount} 连击` : ''}`}
        >
          <span className="wh-sr-only" data-testid="wh-active-stance">
            {stance.activeLabel}
          </span>
          {([1, 2, 3] as const).map((idx) => (
            <i key={idx} className={`wh-stance-gem ${stance.step >= idx ? 'is-lit' : ''}`} aria-hidden="true" />
          ))}
          {comboCount > 0 ? <span className="wh-combo-mini">×{comboCount}</span> : null}
        </div>

        <div className="wh-dock-tray">
          <div className="wh-slots-row" role="toolbar" aria-label="武学招式快捷栏">
            {/* J：流云三式 */}
            <button
              type="button"
              className={`wh-slot ${stance.step > 0 ? 'is-active' : ''}`}
              data-testid="wh-slot-combo"
              aria-label={`流云三式（J）：${stance.activeLabel}`}
              title={`流云三式 [J] · ${stance.activeLabel}`}
              onClick={() => onAction?.('combo')}
            >
              <span className="wh-slot-inner">
                <span className="wh-slot-key">J</span>
                <span className="wh-slot-icon">
                  <ComboIcon />
                </span>
              </span>
            </button>

            {/* K：格挡 */}
            <button
              type="button"
              className={`wh-slot ${isGuarding ? 'is-guarding' : ''}`}
              aria-pressed={isGuarding}
              data-testid="wh-slot-guard"
              aria-label={`格挡（K）：${isGuarding ? '架招中' : '按住守势'}`}
              title={`格挡 [K] · ${isGuarding ? '架招中' : '按住守势'}`}
              onMouseDown={() => onGuardChange?.(true)}
              onMouseUp={() => onGuardChange?.(false)}
              onMouseLeave={() => {
                if (isGuarding) onGuardChange?.(false);
              }}
            >
              <span className="wh-slot-inner">
                <span className="wh-slot-key">K</span>
                <span className="wh-slot-icon">
                  <GuardIcon />
                </span>
              </span>
            </button>

            {/* 1：突进破阵 */}
            <button
              type="button"
              className={`wh-slot ${dashCdPct > 0 ? 'is-cooldown' : ''}`}
              data-testid="wh-slot-dash"
              aria-label={`突进破阵（1）：${dashCdPct > 0 ? `冷却 ${dashCdText}` : '就绪'}`}
              title={`突进破阵 [1] · ${dashCdPct > 0 ? `调息 ${dashCdText}` : '就绪'}`}
              onClick={() => onAction?.('dash')}
            >
              <span className="wh-slot-inner">
                <span className="wh-slot-key">1</span>
                <span className="wh-slot-icon">
                  <DashIcon />
                </span>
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
              </span>
            </button>

            {/* Space：凌波闪避 */}
            <button
              type="button"
              className={`wh-slot ${dodgeCdPct > 0 ? 'is-cooldown' : ''}`}
              data-testid="wh-slot-dodge"
              aria-label={`闪避（Space）：${dodgeCdPct > 0 ? `冷却 ${dodgeCdText}` : '就绪'}`}
              title={`凌波闪避 [Space] · ${dodgeCdPct > 0 ? `换气 ${dodgeCdText}` : '就绪'}`}
              onClick={() => onAction?.('dodge')}
            >
              <span className="wh-slot-inner">
                <span className="wh-slot-key wh-slot-key--wide">Space</span>
                <span className="wh-slot-icon">
                  <DodgeIcon />
                </span>
                {dodgeCdPct > 0 ? (
                  <>
                    <span className="wh-slot-cd-mask" style={{ height: `${dodgeCdPct.toFixed(1)}%` }} aria-hidden="true" />
                    <span className="wh-slot-cd-text">{dodgeCdText}</span>
                  </>
                ) : null}
              </span>
            </button>

            {/* F：青锋拔收 */}
            <button
              type="button"
              className={`wh-slot ${weaponDrawn ? 'is-active' : ''}`}
              aria-pressed={weaponDrawn}
              data-testid="wh-slot-sheathe"
              aria-label={`拔收（F）：${weaponDrawn ? '已拔剑' : '已入鞘'}`}
              title={`青锋拔收 [F] · ${weaponDrawn ? '已拔剑' : '已入鞘'}`}
              onClick={() => onAction?.('sheathe')}
            >
              <span className="wh-slot-inner">
                <span className="wh-slot-key">F</span>
                <span className="wh-slot-icon">
                  <SheatheIcon drawn={weaponDrawn} />
                </span>
              </span>
            </button>

            {/* R：金疮药 */}
            <button
              type="button"
              className={`wh-slot ${potionCdPct > 0 ? 'is-cooldown' : ''}`}
              data-testid="wh-slot-potion"
              aria-label={`金疮药（R）：剩余 ${potionCount} 瓶`}
              title={`金疮药 [R] · 剩余 ${potionCount} 瓶`}
              onClick={() => onAction?.('potion')}
            >
              <span className="wh-slot-inner">
                <span className="wh-slot-key">R</span>
                <span className="wh-slot-icon">
                  <PotionIcon />
                </span>
                <span className="wh-slot-count" data-testid="wh-potion-count">
                  {potionCount}
                </span>
                {potionCdPct > 0 ? (
                  <>
                    <span className="wh-slot-cd-mask" style={{ height: `${potionCdPct.toFixed(1)}%` }} aria-hidden="true" />
                    <span className="wh-slot-cd-text">{potionCdText}</span>
                  </>
                ) : null}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* 6. 右下角：极简单行小功能图标栏（天气/昼夜、易容换装、工作台、编辑器与联调工具全部默认收折） */}
      <div className="wh-utility-anchor">
        {/* 互斥轻雾面浮层：点开即用，默认全收起不占主视野 */}
        {atmosphereOpen && atmosphere ? (
          <div
            id="wh-atmosphere-popover"
            className="wh-utility-popover wh-atmo-popover"
            data-testid="wh-atmosphere-popover"
            role="region"
            aria-label="晴雪与昼夜面板"
          >
            <div className="wh-popover-head">
              <div className="wh-popover-title-group">
                <span className="wh-popover-seal" aria-hidden="true">天时</span>
                <span className="wh-popover-title" data-testid="wh-poetic-title">
                  {poeticCopy?.title ?? '临川晴昼'}
                </span>
              </div>
              <button
                type="button"
                className="wh-drawer-close"
                onClick={() => setActivePopover('none')}
              >
                收起
              </button>
            </div>
            {poeticCopy?.subtitle ? (
              <div className="wh-popover-subtitle" data-testid="wh-poetic-subtitle">
                {poeticCopy.subtitle}
              </div>
            ) : null}
            <HudAtmosphereBar
              timeOfDay={atmosphere.timeOfDay}
              weatherMode={atmosphere.weatherMode}
              snowAmount={atmosphere.snowAmount}
              onTimeOfDayChange={onTimeOfDayChange}
              onWeatherChange={onWeatherChange}
              className="wh-atmo-inline"
            />
          </div>
        ) : null}

        {dressingOpen && dressingOptions && dressingOptions.length > 0 ? (
          <div
            id="wh-dressing-popover"
            className="wh-utility-popover wh-dressing-popover"
            data-testid="wh-dressing-popover"
            role="region"
            aria-label="易容换装预设"
          >
            <div className="wh-popover-head">
              <div className="wh-popover-title-group">
                <span className="wh-popover-seal" aria-hidden="true">衣冠</span>
                <span className="wh-popover-title">易容换装</span>
              </div>
              <button
                type="button"
                className="wh-drawer-close"
                onClick={() => setActivePopover('none')}
              >
                收起
              </button>
            </div>
            <div className="wh-dressing-list">
              {dressingOptions.map((opt) => {
                const active = opt.recipeId === activeDressingId;
                return (
                  <button
                    key={opt.recipeId}
                    type="button"
                    className={`wh-dressing-item ${active ? 'is-active' : ''}`}
                    data-testid={`wh-dressing-opt-${opt.recipeId}`}
                    aria-pressed={active}
                    onClick={() => onSelectDressing?.(opt.recipeId)}
                  >
                    <span>{opt.label}</span>
                    <span className="wh-dressing-tag">
                      {opt.bodyPreset === 'female_01' ? '女侠' : '男侠'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {devDrawerOpen ? (
          <div
            id="wh-dev-drawer-panel"
            className="wh-utility-popover wh-dev-drawer"
            data-testid="wh-dev-drawer"
            role="region"
            aria-label="联调工具抽屉"
          >
            <div className="wh-popover-head">
              <div className="wh-popover-title-group">
                <span className="wh-popover-seal" aria-hidden="true">工坊</span>
                <span className="wh-popover-title">联调工具 · {activeThemeMeta.label}</span>
              </div>
              <button
                type="button"
                className="wh-drawer-close"
                onClick={() => setActivePopover('none')}
              >
                收起
              </button>
            </div>

            <div className="wh-dev-drawer-prefs">
              <label className="wh-drawer-check">
                <input
                  type="checkbox"
                  checked={ambientFade}
                  data-testid="wh-ambient-fade-toggle"
                  onChange={(e) => setAmbientFade(e.target.checked)}
                />
                <span>探索呼吸淡隐</span>
              </label>
              <button type="button" className="wh-drawer-chip" onClick={handleToggleTheme}>
                样式：{activeThemeMeta.label} ⇄ {WUXIA_HUD_THEMES[nextTheme].label}
              </button>
            </div>

            {import.meta.env.DEV && onOpenWorkbench ? (
              <div className="wh-dev-workbench-row">
                <button
                  type="button"
                  className="wh-drawer-chip"
                  data-testid="wh-quick-workbench-character"
                  onClick={() => onOpenWorkbench('character')}
                >
                  角色工作台
                </button>
                <button
                  type="button"
                  className="wh-drawer-chip"
                  data-testid="wh-quick-workbench-map"
                  onClick={() => onOpenWorkbench('map')}
                >
                  地图编辑器
                </button>
              </div>
            ) : null}

            {statusHint ? (
              <div className="wh-dev-status-hint" title={statusHint}>
                {statusHint}
              </div>
            ) : null}

            <div className="wh-dev-drawer-body">
              {devDrawerSlot ?? (
                <span className="wh-dev-drawer-empty">
                  可通过 devDrawerSlot 注入传送、画质、风场、50人压测与编辑器入口。
                </span>
              )}
            </div>
          </div>
        ) : null}

        {/* 单行极简小功能图标栏（无双层堆叠，默认紧凑驻守右下角） */}
        <div role="navigation" className="wh-system-menu" aria-label="系统功能入口" data-testid="wh-system-menu">
          {SYSTEM_MENU_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="wh-sys-btn"
              data-testid={`wh-sys-${item.id}`}
              aria-label={`${item.label}（${item.keyLabel}）`}
              title={`${item.label} [${item.keyLabel}]`}
              onClick={() => {
                if (item.id === 'journal' && !onMenuAction) {
                  setQuestCollapsed((c) => !c);
                }
                onMenuAction?.(item.id);
              }}
            >
              <span className="wh-sys-icon">{renderSystemMenuIcon(item.id)}</span>
              <span className="wh-sys-key">{item.keyLabel}</span>
            </button>
          ))}

          <span className="wh-sys-sep" aria-hidden="true" />

          {atmosphere ? (
            <button
              type="button"
              className={`wh-sys-btn ${atmosphereOpen ? 'is-active' : ''}`}
              data-testid="wh-tool-atmosphere"
              aria-label="天时与晴雪控制"
              aria-expanded={atmosphereOpen}
              aria-controls="wh-atmosphere-popover"
              title="天时 · 昼夜与晴雪控制"
              onClick={() => togglePopover('atmosphere')}
            >
              <span className="wh-sys-icon">
                <WeatherIcon snowy={atmosphere.weatherMode === 'snowing' || atmosphere.snowAmount >= 0.35} />
              </span>
            </button>
          ) : null}

          {dressingOptions && dressingOptions.length > 0 ? (
            <button
              type="button"
              className={`wh-sys-btn ${dressingOpen ? 'is-active' : ''}`}
              data-testid="wh-quick-dressing-toggle"
              aria-label="易容换装"
              aria-expanded={dressingOpen}
              aria-controls="wh-dressing-popover"
              title="易容换装"
              onClick={() => togglePopover('dressing')}
            >
              <span className="wh-sys-icon">
                <DressingIcon />
              </span>
            </button>
          ) : null}

          <button
            type="button"
            className="wh-sys-btn"
            aria-label={`切换 HUD 样式（当前：${activeThemeMeta.label}）`}
            title={`当前：${activeThemeMeta.label}（${activeThemeMeta.subtitle}），点击切换至${WUXIA_HUD_THEMES[nextTheme].label}`}
            data-testid="wh-theme-switch"
            onClick={handleToggleTheme}
          >
            <span className="wh-sys-icon">
              <ThemeToggleIcon theme={activeTheme} />
            </span>
          </button>

          <button
            type="button"
            className={`wh-sys-btn ${ambientFade ? 'is-active' : ''}`}
            data-testid="wh-sys-ambient-fade"
            aria-pressed={ambientFade}
            aria-label="探索呼吸淡隐"
            title={ambientFade ? '关闭探索呼吸淡隐' : '开启探索呼吸淡隐'}
            onClick={() => setAmbientFade((v) => !v)}
          >
            <span className="wh-sys-icon">
              <AmbientFadeIcon active={ambientFade} />
            </span>
          </button>

          <button
            type="button"
            className={`wh-sys-btn ${devDrawerOpen ? 'is-active' : ''}`}
            aria-label="联调工具"
            title="联调工具与工作台"
            aria-expanded={devDrawerOpen}
            aria-controls="wh-dev-drawer-panel"
            data-testid="wh-dev-drawer-toggle"
            onClick={() => togglePopover('dev')}
          >
            <span className="wh-sys-icon">
              <GearIcon />
            </span>
          </button>
        </div>
      </div>

      {/* 7. 屏幕最底边：2px 细鎏金经验细线（hover 显示精简修为提示） */}
      <div
        className="wh-exp-edge"
        role="progressbar"
        aria-label="修为经验"
        aria-valuenow={Math.round(heroExp)}
        aria-valuemin={0}
        aria-valuemax={Math.round(heroMaxExp)}
        data-testid="wh-exp-bar"
      >
        <div className="wh-exp-tooltip" data-testid="wh-exp-tooltip">
          修为 {Math.round(heroExp)} / {Math.round(heroMaxExp)} · {Math.round(expPct)}%
        </div>
        <div className="wh-exp-line">
          <div className="wh-exp-fill" style={{ width: `${expPct.toFixed(1)}%` }} />
        </div>
      </div>
    </div>
  );
}

export default WuxiaHudShowcase;
