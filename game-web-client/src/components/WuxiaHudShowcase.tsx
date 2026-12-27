import { useEffect, useMemo, useState, type ReactNode } from 'react';
import '../styles/wuxiaHud.css';

/** 两套可实时切换评审的扁平复古无框端游 HUD 主题。 */
export type WuxiaHudTheme = 'ebony-bronze' | 'ink-vellum';

/** 武学快捷栏可触发操作标识。 */
export type WuxiaHudActionId = 'combo' | 'dash' | 'sheathe' | 'dodge' | 'potion';

/** 右下极简系统菜单标识。 */
export type WuxiaHudMenuId = 'character' | 'bag' | 'skills' | 'journal' | 'map';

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
    label: '玄墨旧铜',
    subtitle: '扁平无框 · 圆形古风罗盘小地图 · 1px 淡旧铜细线',
  },
  'ink-vellum': {
    id: 'ink-vellum',
    label: '素笺清雅',
    subtitle: '扁平极细 · 极细方框小地图 · 轻透浅金线性',
  },
};

/** 严守《产品设计》与拍板扁平复古规范的固定写实色板常量。 */
export const WUXIA_HUD_PALETTE = {
  hp: '#6e1712',
  hpHighlight: '#b02d22',
  mp: '#16385e',
  mpHighlight: '#2e6aa5',
  stamina: '#215241',
  staminaHighlight: '#429476',
  exp: '#b58c3e',
  expHighlight: '#d9b263',
  textPrimary: '#ede3cf',
  textSecondary: '#c4a56c',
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
  /** 非受控模式下的默认主题，默认 'ebony-bronze'（玄墨旧铜·扁平无框）。 */
  defaultTheme?: WuxiaHudTheme;
  /** 主题切换回调。 */
  onThemeChange?: (next: WuxiaHudTheme) => void;

  /** 左上角主角状态与三管资源。 */
  hero: WuxiaHudHeroState;
  /** 上中当前锁定或交战目标；为 null/undefined 时完全隐藏保持视野清爽。 */
  target?: WuxiaHudTargetState | null;
  /** 底部武学快捷栏与战斗连招状态。 */
  combat?: WuxiaHudCombatState;

  /** 右上舆图坐标区提示：区域名与世界坐标。 */
  zoneName?: string;
  heroPos?: { x: number; y: number };
  /** 联调抽屉内辅助状态提示（帧率、模型名或不可达提示，不占顶部中央视野）。 */
  statusHint?: string;

  /** 右侧中段「江湖纪事」任务标题与步骤；不传时自动推导 30 秒实景闭环主线。 */
  questTitle?: string;
  questSteps?: ReadonlyArray<WuxiaHudQuestStep>;
  defaultQuestCollapsed?: boolean;

  /** 左下无框轻透「江湖传闻 / 战斗纪要」日志，组件严格最多展示最近 4 条。 */
  logs?: ReadonlyArray<WuxiaHudLogEntry>;

  /** 右上小地图插槽，直接挂载现有可点击小地图而不破坏寻路。 */
  minimapSlot?: ReactNode;
  /** 联调工具折叠抽屉插槽，收纳传送/画质/时辰/风场/压测/编辑器入口。 */
  devDrawerSlot?: ReactNode;
  /** 联调抽屉默认是否展开，默认 false（折叠）。 */
  defaultDevDrawerOpen?: boolean;
  /** 探索呼吸淡隐默认状态，默认 false。 */
  defaultAmbientFade?: boolean;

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

/* ================= 精致扁平线性武侠矢量图标（绝不使用 Emoji） ================= */

/** 左上圆形旧铜门派剑徽（细线古剑纹） */
function SectSwordEmblemSvg() {
  return (
    <svg viewBox="0 0 28 28" className="wh-emblem-svg" aria-hidden="true">
      <path d="M14 3.5 L15.6 7.5 L14.8 18.6 H13.2 L12.4 7.5 Z" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
      <path d="M14 5.5 V18.5" stroke="#c4a56c" strokeWidth="0.9" opacity="0.85" />
      <path d="M9.6 18.6 C11.4 17.6 16.6 17.6 18.4 18.6" fill="none" stroke="#d9b263" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M14 19 V23.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="14" cy="24.2" r="1.2" fill="#d9b263" />
    </svg>
  );
}

/** 银两方孔钱微标 */
function CoinIcon() {
  return (
    <svg viewBox="0 0 14 14" className="wh-coin-svg" aria-hidden="true">
      <circle cx="7" cy="7" r="5.3" fill="none" stroke="currentColor" strokeWidth="1.15" />
      <rect x="5.2" y="5.2" width="3.6" height="3.6" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

/** 极简齿轮图标（右上角联调抽屉触发器） */
function GearIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="2.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M8 2.1 V3.7 M8 12.3 V13.9 M2.1 8 H3.7 M12.3 8 H13.9 M3.8 3.8 L4.9 4.9 M11.1 11.1 L12.2 12.2 M12.2 3.8 L11.1 4.9 M4.9 11.1 L3.8 12.2"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 主题样式极简切换图标（圆罗盘 ⇄ 方舆图） */
function ThemeToggleIcon({ theme }: { theme: WuxiaHudTheme }) {
  if (theme === 'ebony-bronze') {
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <path d="M8 4.4 L9.4 8 L8 11.6 L6.6 8 Z" fill="none" stroke="currentColor" strokeWidth="1.05" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="3.5" width="10" height="9" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3 6.2 H5.6 M10.4 9.8 H13" stroke="currentColor" strokeWidth="1.05" />
    </svg>
  );
}

/* 六枚切角技能槽线性武侠矢量图标 */

/** J：长剑劈斩 */
function ComboIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.5 19.5 L18.8 5.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M14.2 5.2 H18.8 V9.8" fill="none" stroke="#d9b263" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6.8 14.4 L9.6 17.2" stroke="#d9b263" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M5.5 11 C9.5 10.6 14 8.4 17.2 4.8" fill="none" stroke="#c4a56c" strokeWidth="1.05" strokeLinecap="round" opacity="0.72" />
    </svg>
  );
}

/** K：圆盾格挡 */
function GuardIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="7.4" fill="none" stroke="#d9b263" strokeWidth="1.35" />
      <circle cx="12" cy="12" r="4.1" fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.85" />
      <path d="M12 4.6 V8 M12 16 V19.4 M4.6 12 H8 M16 12 H19.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      <circle cx="12" cy="12" r="1.2" fill="#d9b263" />
    </svg>
  );
}

/** 1：飞燕突进 */
function DashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 17.5 L19.5 6.5 L14.8 14.2 L10.2 14.8 Z" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
      <path d="M4.5 12.2 L11.5 8.8 M6.5 19.6 L14.5 16.4" stroke="#d9b263" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** Space：凌波闪避 */
function DodgeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 16 C8.5 15.2 11.5 10 18.8 7.6" fill="none" stroke="#6cc4a2" strokeWidth="1.45" strokeLinecap="round" />
      <path d="M5.5 19.5 C10.8 18.6 14.8 14.8 20 11.4" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" opacity="0.88" />
      <path d="M16.2 6.5 L19.4 7.5 L17.6 10.2" fill="none" stroke="#d9b263" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** F：青锋拔收 */
function SheatheIcon({ drawn }: { drawn: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5.5 18.5 L16.5 7.5" stroke={drawn ? '#ede3cf' : '#c4a56c'} strokeWidth="1.5" strokeLinecap="round" />
      <path d="M8.2 13.2 L10.8 15.8" stroke="#d9b263" strokeWidth="1.4" strokeLinecap="round" />
      <path
        d={drawn ? 'M14 5.5 H18.5 V10' : 'M18.5 10 H14 V5.5'}
        fill="none"
        stroke={drawn ? '#d9b263' : '#9c865b'}
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** R：青瓷药葫芦 */
function PotionIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M10.2 4.5 H13.8 L13.1 7.2 C15.2 8 15.8 9.8 14.4 11.4 C16.6 12.8 16.8 17.5 13.8 19.2 H10.2 C7.2 17.5 7.4 12.8 9.6 11.4 C8.2 9.8 8.8 8 10.9 7.2 Z"
        fill="rgba(66, 148, 118, 0.22)"
        stroke="#d9b263"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M9.4 11.6 H14.6" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
    </svg>
  );
}

/* 右下角极简淡金线性系统菜单图标 */

function CharacterMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="6.6" r="2.7" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.8 16.2 C5.4 12.8 7.5 11.2 10 11.2 C12.5 11.2 14.6 12.8 15.2 16.2" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function BagMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M7.2 6.8 C7.2 5 8.4 4 10 4 C11.6 4 12.8 5 12.8 6.8" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M5.2 7.2 H14.8 L15.8 15.8 H4.2 Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M8.5 10.2 H11.5" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
    </svg>
  );
}

function SkillsMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5 4.2 H14.6 V15.8 H5 Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M7.6 4.2 V15.8 M10 7.6 H12.6 M10 10.6 H12.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

function JournalMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4.6 5.2 H15.4 V14.8 H4.6 Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M7.5 5.2 V14.8 M10 5.2 V14.8 M12.5 5.2 V14.8" stroke="currentColor" strokeWidth="1" opacity="0.72" />
    </svg>
  );
}

function MapMenuIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M3.8 5.6 L7.8 4.4 L12.2 5.8 L16.2 4.6 V14.4 L12.2 15.6 L7.8 14.2 L3.8 15.4 Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M7.8 4.4 V14.2 M12.2 5.8 V15.6" stroke="currentColor" strokeWidth="1" opacity="0.78" />
    </svg>
  );
}

function AmbientFadeIcon({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M3.2 10 C5.2 6.8 7.6 5.4 10 5.4 C12.4 5.4 14.8 6.8 16.8 10 C14.8 13.2 12.4 14.6 10 14.6 C7.6 14.6 5.2 13.2 3.2 10 Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="10" cy="10" r="2" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.15" />
    </svg>
  );
}

/** 左上角色门派圆镜：古铜双环 + 顶部如意云头小冠 + 四向暗金菱扣 */
function BronzeMirrorFrameSvg() {
  return (
    <svg viewBox="0 0 60 60" className="wh-mirror-ornament" aria-hidden="true">
      <defs>
        <linearGradient id="whBronzeRingGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#e6c47a" />
          <stop offset="50%" stopColor="#9d763c" />
          <stop offset="100%" stopColor="#5e431f" />
        </linearGradient>
      </defs>
      {/* 外氧化古铜虚刻环 */}
      <circle cx="30" cy="30" r="27.5" fill="none" stroke="rgba(181, 140, 62, 0.36)" strokeWidth="0.9" strokeDasharray="3 2.5" />
      {/* 主古铜暗金环 */}
      <circle cx="30" cy="30" r="24.5" fill="none" stroke="url(#whBronzeRingGrad)" strokeWidth="1.6" />
      {/* 内暗金丝边 */}
      <circle cx="30" cy="30" r="21.5" fill="none" stroke="rgba(232, 200, 128, 0.34)" strokeWidth="0.8" />
      {/* 顶部如意云头冠饰 */}
      <path
        d="M23 6.2 C25.2 3.2 27.6 2.4 30 2.4 C32.4 2.4 34.8 3.2 37 6.2 M26.8 5.2 L30 2.6 L33.2 5.2"
        fill="none"
        stroke="#e6c47a"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 左右两颗暗金菱形卡扣 */}
      <polygon points="5.5,30 8,27.5 10.5,30 8,32.5" fill="#d9b263" stroke="#4a3417" strokeWidth="0.7" />
      <polygon points="49.5,30 52,27.5 54.5,30 52,32.5" fill="#d9b263" stroke="#4a3417" strokeWidth="0.7" />
    </svg>
  );
}

/** 底部技能栏两侧扁平古铜暗金如意云头托翼（不增加高度，仅优雅延展两端） */
function DockCloudBracketSvg({ side }: { side: 'left' | 'right' }) {
  return (
    <svg
      viewBox="0 0 54 44"
      className={`wh-dock-wing wh-dock-wing--${side}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`whWingGrad-${side}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="rgba(140, 104, 52, 0.08)" />
          <stop offset="55%" stopColor="rgba(184, 142, 72, 0.72)" />
          <stop offset="100%" stopColor="#e4c278" />
        </linearGradient>
      </defs>
      {/* 主托脊线与古铜回纹卷云 */}
      <path
        d="M52 22 H24 C17 22 14 17 17 13 C19.5 10 24 12.2 22.8 15.8 C22 18.2 19 18 18.5 16.2"
        fill="none"
        stroke={`url(#whWingGrad-${side})`}
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M52 34 H12 L4 28 L12 22"
        fill="none"
        stroke="rgba(181, 140, 62, 0.56)"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 上沿暗金回纹折线 */}
      <path
        d="M52 10 H36 L31 15 H25"
        fill="none"
        stroke="rgba(224, 190, 118, 0.48)"
        strokeWidth="1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 衔接处暗金菱形扣 */}
      <polygon points="48,22 51,18.8 54,22 51,25.2" fill="#e0bd74" stroke="#453016" strokeWidth="0.7" />
      <circle cx="14" cy="28" r="1.4" fill="#d8b062" />
    </svg>
  );
}

/** 圆形古风罗盘外环极细刻度（氧化古铜双环 + 二十四向刻线 + 四方古字 + 云纹卡耳） */
function CompassDialOverlay() {
  return (
    <svg viewBox="0 0 156 156" className="wh-compass-dial" aria-hidden="true">
      <defs>
        <linearGradient id="whCompassBronze" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#e5c378" />
          <stop offset="50%" stopColor="#9c753b" />
          <stop offset="100%" stopColor="#654922" />
        </linearGradient>
      </defs>
      {/* 外暗金细刻虚环 */}
      <circle cx="78" cy="78" r="74.5" fill="none" stroke="rgba(196, 160, 92, 0.34)" strokeWidth="0.9" strokeDasharray="2 3.2" />
      {/* 古铜主环 */}
      <circle cx="78" cy="78" r="69.5" fill="none" stroke="url(#whCompassBronze)" strokeWidth="1.8" />
      {/* 内暗金丝线环 */}
      <circle cx="78" cy="78" r="65.5" fill="none" stroke="rgba(232, 200, 130, 0.36)" strokeWidth="0.8" />
      {/* 八方主刻度与斜角云纹菱扣 */}
      <path
        d="M78 4 V11 M78 145 V152 M4 78 H11 M145 78 H152 M26 26 L31 31 M130 26 L125 31 M26 130 L31 125 M130 130 L125 125"
        stroke="#e2bf73"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      {/* 十六次刻度 */}
      <path
        d="M52 13 L54 17 M104 13 L102 17 M143 52 L139 54 M143 104 L139 102 M104 143 L102 139 M52 143 L54 139 M13 104 L17 102 M13 52 L17 54"
        stroke="rgba(210, 174, 102, 0.55)"
        strokeWidth="0.9"
        strokeLinecap="round"
      />
      {/* 东西南三向极细古字（北字独立置顶高亮） */}
      <text x="142" y="81" textAnchor="middle" fill="rgba(216, 184, 118, 0.72)" fontSize="8" fontFamily="STKaiti, KaiTi, serif">东</text>
      <text x="78" y="148" textAnchor="middle" fill="rgba(216, 184, 118, 0.72)" fontSize="8" fontFamily="STKaiti, KaiTi, serif">南</text>
      <text x="14" y="81" textAnchor="middle" fill="rgba(216, 184, 118, 0.72)" fontSize="8" fontFamily="STKaiti, KaiTi, serif">西</text>
      {/* 四角微小古铜卡扣 */}
      <polygon points="28,28 31.5,25.5 32.5,29.5 29,31.5" fill="#d9b263" />
      <polygon points="128,28 124.5,25.5 123.5,29.5 127,31.5" fill="#d9b263" />
      <polygon points="28,128 31.5,130.5 32.5,126.5 29,124.5" fill="#d9b263" />
      <polygon points="128,128 124.5,130.5 123.5,126.5 127,124.5" fill="#d9b263" />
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
 * Legendary Online 扁平复古无框端游正式 HUD：
 * - 彻底去除厚重矩形底盒、双层硬边框与浮雕铆钉，仅保留极轻自然暗角与 1px 淡旧铜线性；
 * - 两套主题同为无框低遮挡：默认 `ebony-bronze`（玄墨旧铜·圆形罗盘）与 `ink-vellum`（素笺清雅·极细方框）；
 * - 严格保留端游锚位与全部 `data-testid` / `aria-*` 契约，零侵入对接 WorldStreamStage 与 E2E。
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
  defaultAmbientFade = false,
  onAction,
  onGuardChange,
  onMenuAction,
}: WuxiaHudShowcaseProps) {
  const [internalTheme, setInternalTheme] = useState<WuxiaHudTheme>(defaultTheme);
  const [questCollapsed, setQuestCollapsed] = useState(defaultQuestCollapsed);
  const [devDrawerOpen, setDevDrawerOpen] = useState(defaultDevDrawerOpen);
  const [ambientFade, setAmbientFade] = useState(defaultAmbientFade);

  // 记录 30 秒闭环主线的单调完成状态，避免玩家短暂折返时已达成节点回退
  const [milestones, setMilestones] = useState({ exitedGate: false, crossedBridge: false });

  const activeTheme: WuxiaHudTheme = theme ?? internalTheme;
  const activeThemeMeta = WUXIA_HUD_THEMES[activeTheme];
  const nextTheme: WuxiaHudTheme = activeTheme === 'ebony-bronze' ? 'ink-vellum' : 'ebony-bronze';
  const isCompassMode = activeTheme === 'ebony-bronze';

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
  const targetPoisePct = target ? resolveTargetPoisePercent(target) : 0;

  // 交战态（锁定目标、格挡或连击中）自动唤醒呼吸淡隐
  const inCombat = Boolean(target) || isGuarding || comboCount > 0;
  const isAmbientResting = ambientFade && !inCombat && !devDrawerOpen;

  return (
    <div
      className={`wuxia-hud ${isAmbientResting ? 'is-ambient-fade' : ''}`}
      data-hud-theme={activeTheme}
      data-ambient-fade={ambientFade ? 'true' : 'false'}
      data-testid="wuxia-hud-root"
      aria-label="武侠端游正式 HUD"
    >
      {/* 四周极轻自然电影暗角（绝不拦截点击寻路） */}
      <div className="wh-vignette" aria-hidden="true" />

      {/* 1. 左上角：扁平无框角色状态（圆形旧铜门派剑徽 + 错阶锋刃三细条） */}
      <section className="wh-hero-anchor" aria-label="角色状态" data-testid="wh-hero-frame">
        <div className="wh-hero-cluster">
          <div className="wh-emblem-wrap" aria-label={`门派徽记 ${heroSect}，等级 ${heroLevel}`}>
            <BronzeMirrorFrameSvg />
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
              {/* 气血：7px 暗朱砂斜切锋刃细条 + 右侧等宽数值 */}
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

              {/* 内力：5px 黛蓝斜切锋刃细条（微错阶缩进） */}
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

              {/* 体力：3px 青玉绿细线（微错阶缩进） */}
              <div className="wh-blade-row wh-blade-row--stamina">
                <div
                  className="wh-blade-track wh-blade-track--stamina"
                  role="progressbar"
                  aria-label="体力"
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

      {/* 2. 上中：极细无框目标条（无锁定目标时完全不渲染任何顶部元素！） */}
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

      {/* 3 & 4. 右上角：圆形罗盘/极细方框小地图 + 极简 ⚙ 联调抽屉 + 右中无框江湖纪事 */}
      <div className="wh-right-rail">
        <section
          className={`wh-minimap-wrap ${isCompassMode ? 'wh-minimap--compass' : 'wh-minimap--frame'}`}
          aria-label="舆图与坐标"
          data-testid="wh-minimap-frame"
        >
          <div className="wh-minimap-stage">
            {/* 角落极简工具簇：⚙ 联调工具 + 样式快速切换微图标（零顶部占位，兼容既有 E2E 选择器） */}
            <div className="wh-minimap-tools">
              <button
                type="button"
                className={`wh-micro-btn ${devDrawerOpen ? 'is-active' : ''}`}
                aria-label="联调工具"
                title="联调工具"
                aria-expanded={devDrawerOpen}
                aria-controls="wh-dev-drawer-panel"
                data-testid="wh-dev-drawer-toggle"
                onClick={() => setDevDrawerOpen((open) => !open)}
              >
                <GearIcon />
              </button>
              <button
                type="button"
                className="wh-micro-btn"
                aria-label={`切换 HUD 样式（当前：${activeThemeMeta.label}）`}
                title={`当前：${activeThemeMeta.label}（${activeThemeMeta.subtitle}），点击切换至${WUXIA_HUD_THEMES[nextTheme].label}`}
                data-testid="wh-theme-switch"
                onClick={handleToggleTheme}
              >
                <ThemeToggleIcon theme={activeTheme} />
              </button>
            </div>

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

        {/* 联调抽屉：展开后悬浮在右上小地图下方，绝不遮挡画面中央主角 */}
        {devDrawerOpen ? (
          <div
            id="wh-dev-drawer-panel"
            className="wh-dev-drawer"
            data-testid="wh-dev-drawer"
            role="region"
            aria-label="联调工具抽屉"
          >
            <div className="wh-dev-drawer-head">
              <span className="wh-dev-drawer-title">联调工具 · {activeThemeMeta.label}</span>
              <button
                type="button"
                className="wh-drawer-close"
                onClick={() => setDevDrawerOpen(false)}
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

            {statusHint ? (
              <div className="wh-dev-status-hint" title={statusHint}>
                {statusHint}
              </div>
            ) : null}

            <div className="wh-dev-drawer-body">
              {devDrawerSlot ?? (
                <span className="wh-dev-drawer-empty">
                  可通过 devDrawerSlot 注入传送、画质、时辰、风场、50人压测与编辑器入口。
                </span>
              )}
            </div>
          </div>
        ) : null}

        {/* 右中：无框「江湖纪事」任务追踪（右侧 1.5px 旧铜竖线 + 朱砂小菱点 + 干净阴影字） */}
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
            <span className="wh-quest-heading">江湖纪事</span>
            <i className="wh-quest-diamond" aria-hidden="true" />
          </div>

          {!questCollapsed ? (
            <div className="wh-quest-body">
              <div className="wh-quest-subtitle">
                {allQuestsDone ? <span className="wh-quest-done-tag">已成</span> : null}
                <span>{questTitle}</span>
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
                      {step.detail && isActive ? <div className="wh-quest-step-detail">{step.detail}</div> : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : null}
        </aside>
      </div>

      {/* 5. 左下角：彻底无框轻透聊天 / 战斗纪要（3~4 行渐隐流，零底盒） */}
      <section className="wh-log-anchor" aria-label="江湖传闻与战斗纪要" data-testid="wh-log-panel">
        <ul className="wh-log-list">
          {visibleLogs.map((entry, idx) => {
            const kind = entry.kind ?? 'rumor';
            const fadeStep = visibleLogs.length <= 1 ? 3 : Math.min(3, Math.floor((idx / (visibleLogs.length - 1)) * 3));
            return (
              <li key={entry.id} className={`wh-log-item wh-log-item--${kind} wh-log-fade--${fadeStep}`}>
                <span className="wh-log-tag">[{LOG_KIND_LABEL[kind]}]</span>
                <span className="wh-log-msg">{entry.text}</span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* 6. 正下方居中：扁平复古古铜暗金切角技能栏（剑脊菱点 + 两侧暗金如意云头托翼 + 6 枚 42×42 八角古铜槽） */}
      <section className="wh-dock-anchor" aria-label="武学快捷栏" data-testid="wh-action-dock">
        <div
          className="wh-stance-diamonds"
          title={`流云三式 · ${stance.activeLabel}${comboCount > 0 ? ` · ${comboCount} 连击` : ''}`}
        >
          <span className="wh-sr-only" data-testid="wh-active-stance">
            {stance.activeLabel}
          </span>
          <span className="wh-stance-spine wh-stance-spine--left" aria-hidden="true" />
          {([1, 2, 3] as const).map((idx) => (
            <i key={idx} className={`wh-stance-gem ${stance.step >= idx ? 'is-lit' : ''}`} aria-hidden="true" />
          ))}
          <span className="wh-stance-spine wh-stance-spine--right" aria-hidden="true" />
          {comboCount > 0 ? <span className="wh-combo-mini">×{comboCount}</span> : null}
        </div>

        <div className="wh-dock-tray">
          <DockCloudBracketSvg side="left" />
          <div className="wh-slots-row" role="toolbar" aria-label="武学招式快捷栏">
          {/* J：流云三式（长剑劈斩） */}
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

          {/* K：格挡（圆盾格挡） */}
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

          {/* 1：突进破阵（飞燕突进） */}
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

          {/* R：金疮药（青瓷药葫芦 + 右下数量角标） */}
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
          <DockCloudBracketSvg side="right" />
        </div>
      </section>

      {/* 7. 右下角：极简淡金线性系统菜单（零底框，5 枚线性小图标 + 呼吸淡隐切换；使用 role="navigation" 免疫外部 .court nav 全局样式） */}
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
      </div>

      {/* 8. 屏幕最底边：2.5px 满宽暗金经验细线（hover 显示精简经验百分比） */}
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
