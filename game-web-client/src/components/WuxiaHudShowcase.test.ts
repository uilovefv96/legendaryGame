import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  clampPercent,
  deriveVerticalSliceQuestSteps,
  formatCooldownSeconds,
  getEnemyStatusMeta,
  resolveComboStance,
  resolveTargetPoisePercent,
  selectCompactQuestSteps,
  sliceRecentLogs,
  WUXIA_HUD_PALETTE,
  WUXIA_HUD_THEMES,
  WuxiaHudShowcase,
  type WuxiaHudLogEntry,
} from './WuxiaHudShowcase';

describe('WuxiaHudShowcase 核心纯逻辑', () => {
  it('正确推导 30 秒实景闭环三步主线完成状态与 1–2 行紧凑截取', () => {
    const startSteps = deriveVerticalSliceQuestSteps({
      heroPos: { x: 860, y: 480 },
      zoneName: 'A01 · 古城门主街',
      killCount: 0,
    });
    expect(startSteps.map((s) => s.label)).toEqual(['出城东门', '过竹溪石桥', '击退拦路山贼']);
    expect(startSteps.map((s) => s.completed)).toEqual([false, false, false]);
    expect(selectCompactQuestSteps(startSteps, 2).map((s) => s.label)).toEqual(['出城东门', '过竹溪石桥']);

    const afterGate = deriveVerticalSliceQuestSteps({
      heroPos: { x: 1180, y: 860 },
      zoneName: '城郊官道 (c1_r0)',
      killCount: 0,
    });
    expect(afterGate.map((s) => s.completed)).toEqual([true, false, false]);
    expect(selectCompactQuestSteps(afterGate, 2).map((s) => s.label)).toEqual(['过竹溪石桥', '击退拦路山贼']);

    const afterBridge = deriveVerticalSliceQuestSteps({
      heroPos: { x: 1595, y: 1695 },
      zoneName: 'B01 · 竹溪石桥 (c1_r1)',
      killCount: 0,
    });
    expect(afterBridge.map((s) => s.completed)).toEqual([true, true, false]);

    const allDone = deriveVerticalSliceQuestSteps({
      heroPos: { x: 2135, y: 1505 },
      zoneName: 'B01 · 竹溪石桥 (c1_r1)',
      killCount: 2,
    });
    expect(allDone.map((s) => s.completed)).toEqual([true, true, true]);
    expect(allDone[2].current).toBe(1);
    expect(allDone[2].target).toBe(1);
    expect(selectCompactQuestSteps(allDone, 2)).toHaveLength(1);
  });

  it('流云三式招式解析、架势推导、冷却格式化与默认 3 条日志截断符合约束', () => {
    expect(resolveComboStance({ lastSkill: '一式·拂云' })).toEqual({ step: 1, activeLabel: '一式·拂云' });
    expect(resolveComboStance({ lastSkill: '二式·穿林' })).toEqual({ step: 2, activeLabel: '二式·穿林' });
    expect(resolveComboStance({ lastSkill: '三式·回风' })).toEqual({ step: 3, activeLabel: '三式·回风' });
    expect(resolveComboStance({ comboStep: 2 })).toEqual({ step: 2, activeLabel: '二式·穿林' });
    expect(resolveComboStance(undefined).step).toBe(0);

    expect(formatCooldownSeconds(0)).toBe('');
    expect(formatCooldownSeconds(0.03)).toBe('');
    expect(formatCooldownSeconds(2.36)).toBe('2.4s');
    expect(clampPercent(150, 200)).toBe(75);
    expect(clampPercent(-10, 200)).toBe(0);
    expect(clampPercent(50, 0)).toBe(0);

    expect(getEnemyStatusMeta('windup')).toEqual({ label: '蓄力攻击', tone: 'windup' });
    expect(getEnemyStatusMeta('chase')).toEqual({ label: '追击交战', tone: 'hostile' });
    expect(resolveTargetPoisePercent({ id: 'e1', name: '山贼', hp: 50, maxHp: 100, status: 'windup' })).toBe(92);
    expect(resolveTargetPoisePercent({ id: 'e2', name: '山贼', hp: 50, maxHp: 100, poise: 30, maxPoise: 60 })).toBe(50);

    const sixLogs: WuxiaHudLogEntry[] = Array.from({ length: 6 }, (_, i) => ({
      id: `log-${i + 1}`,
      text: `江湖战报第 ${i + 1} 条`,
      kind: 'combat',
    }));
    const recentDefault = sliceRecentLogs(sixLogs);
    expect(recentDefault).toHaveLength(3);
    expect(recentDefault.map((item) => item.id)).toEqual(['log-4', 'log-5', 'log-6']);

    const recentFour = sliceRecentLogs(sixLogs, 4);
    expect(recentFour).toHaveLength(4);
  });
});

describe('WuxiaHudShowcase 路线 A+ 极简轻盈通透单层 HUD 契约', () => {
  it('默认清霜轻墨主题：常规探索零暗角、去金属翼框、紧凑 2 行江湖纪事与右下收折功能图标栏', () => {
    const html = renderToStaticMarkup(
      createElement(WuxiaHudShowcase, {
        theme: 'ebony-bronze',
        hero: { hp: 180, maxHp: 200, mp: 96, maxMp: 120, stamina: 80, maxStamina: 100, exp: 420, maxExp: 1000, silver: 36 },
        target: null,
        combat: { lastSkill: '二式·穿林', comboCount: 4, dashCooldownSec: 1.8, dashMaxCooldownSec: 3.5, potionCount: 5 },
        zoneName: 'A01 · 古城门主街',
        heroPos: { x: 860, y: 480 },
        atmosphere: { timeOfDay: 'day', weatherMode: 'clear', snowAmount: 0 },
        dressingOptions: [
          { recipeId: 'qingshan_swordsman', label: '青衫剑客', bodyPreset: 'male_01' },
          { recipeId: 'female_swordsman', label: '青衫女侠', bodyPreset: 'female_01' },
        ],
        activeDressingId: 'qingshan_swordsman',
        minimapSlot: createElement('div', { 'data-testid': 'injected-minimap' }, '现有小地图'),
        devDrawerSlot: createElement('button', { type: 'button' }, '传送竹溪石桥'),
      })
    );

    expect(html).toContain('data-hud-theme="ebony-bronze"');
    // 常规探索零暗角，去除厚重金属翼框与铜镜大环
    expect(html).toContain('data-vignette="none"');
    expect(html).not.toContain('wh-dock-wing');
    expect(html).not.toContain('wh-mirror-ornament');
    expect(html).not.toContain('wh-rivets');

    // 左上轻盈角色徽标 + 细长三管条
    expect(html).toContain('wh-emblem-ring');
    expect(html).toContain('青衫剑客');
    expect(html).toContain('>剑<');
    expect(html).toContain('180 / 200');
    expect(html).toContain('96 / 120');
    expect(html).toContain('wh-blade-track--stamina');

    // 无目标时不渲染顶部目标条
    expect(html).not.toContain('data-testid="wh-target-frame"');

    // 右上轻巧圆罗盘小地图 + 精简 1–2 行江湖纪事
    expect(html).toContain('wh-minimap--compass');
    expect(html).toContain('wh-compass-dial');
    expect(html).toContain('>北<');
    expect(html).toContain('data-testid="injected-minimap"');
    expect(html).toContain('江湖纪事');
    expect(html).toContain('出城东门');
    expect(html).toContain('过竹溪石桥');
    expect(html).not.toContain('击退拦路山贼'); // 默认精简为 2 行，第三步折叠隐藏

    // 左下可折叠无框浮动传闻
    expect(html).toContain('data-testid="wh-log-panel"');
    expect(html).toContain('data-testid="wh-log-toggle"');

    // 正中下轻盈单行核心招式快捷栏
    expect(html).toContain('wh-stance-gem is-lit');
    expect(html).toContain('二式·穿林');
    expect(html).toContain('data-testid="wh-slot-combo"');
    expect(html).toContain('data-testid="wh-slot-guard"');
    expect(html).toContain('data-testid="wh-slot-dash"');
    expect(html).toContain('data-testid="wh-slot-dodge"');
    expect(html).toContain('data-testid="wh-slot-sheathe"');
    expect(html).toContain('data-testid="wh-slot-potion"');
    expect(html).toContain('1.8s');
    expect(html).toContain('data-testid="wh-potion-count"');

    // 右下极简小功能图标栏：天气/换装/联调全部默认收起，不占主视野
    expect(html).toContain('data-testid="wh-system-menu"');
    expect(html).toContain('data-testid="wh-tool-atmosphere"');
    expect(html).toContain('data-testid="wh-quick-dressing-toggle"');
    expect(html).toContain('data-testid="wh-theme-switch"');
    expect(html).toContain('data-testid="wh-sys-ambient-fade"');
    expect(html).toContain('data-testid="wh-dev-drawer-toggle"');
    expect(html).toContain(WUXIA_HUD_THEMES['ebony-bronze'].label);
    expect(html).not.toContain('data-testid="wh-atmosphere-popover"');
    expect(html).not.toContain('data-testid="wh-dressing-popover"');
    expect(html).not.toContain('data-testid="wh-dev-drawer"');
    expect(html).not.toContain('传送竹溪石桥');

    // 最底边细鎏金经验细线
    expect(html).toContain('data-testid="wh-exp-bar"');
    expect(html).toContain('420 / 1000');
  });

  it('素笺清雅主题：极细方舆图、展开抽屉含工作台入口、默认最多 3 条浮动传闻及可折叠日志', () => {
    const fiveLogs: WuxiaHudLogEntry[] = [
      { id: '1', text: '旧传闻一条', kind: 'rumor' },
      { id: '2', text: '你挥剑施展一式·拂云', kind: 'combat' },
      { id: '3', text: '命中拦路山贼，造成 38 点伤害', kind: 'combat' },
      { id: '4', text: '格挡成功，化解敌方重斩', kind: 'system' },
      { id: '5', text: '拾取碎银 18 两', kind: 'loot' },
    ];

    const html = renderToStaticMarkup(
      createElement(WuxiaHudShowcase, {
        theme: 'ink-vellum',
        defaultDevDrawerOpen: true,
        defaultAmbientFade: true,
        defaultQuestShowAll: true,
        hero: { hp: 200, maxHp: 200, weaponDrawn: true },
        target: {
          id: 'bandit-bridge-south-1',
          name: '拦路山贼',
          title: '〈竹溪寨〉',
          level: 14,
          hp: 72,
          maxHp: 120,
          status: 'windup',
        },
        combat: { isGuarding: true, killCount: 1 },
        zoneName: 'B01 · 竹溪石桥',
        heroPos: { x: 2135, y: 1505 },
        logs: fiveLogs,
        onOpenWorkbench: () => {},
        devDrawerSlot: createElement('button', { type: 'button' }, '压测 50 人'),
      })
    );

    expect(html).toContain('data-hud-theme="ink-vellum"');
    expect(html).toContain('data-ambient-fade="true"');
    expect(html).toContain('wh-minimap--frame');
    expect(html).not.toContain('wh-compass-dial');
    expect(html).toContain('素笺清雅');

    // 上中极细目标条
    expect(html).toContain('data-testid="wh-target-frame"');
    expect(html).toContain('〈竹溪寨〉');
    expect(html).toContain('拦路山贼');
    expect(html).toContain('Lv.14');
    expect(html).toContain('蓄力攻击');
    expect(html).toContain('72 / 120');

    // 联调抽屉展开后呈现呼吸淡隐、工作台入口与注入控件
    expect(html).toContain('data-testid="wh-dev-drawer"');
    expect(html).toContain('探索呼吸淡隐');
    expect(html).toContain('压测 50 人');

    // 默认日志最多显示最近 3 条（前 2 条被截断）
    expect(html).not.toContain('旧传闻一条');
    expect(html).not.toContain('你挥剑施展一式·拂云');
    expect(html).toContain('命中拦路山贼，造成 38 点伤害');
    expect(html).toContain('拾取碎银 18 两');

    // 全部步骤展开与完成态
    expect(html).toContain('已成');
    expect(html).toContain('is-guarding');
    expect(html).toContain('已拔剑');
  });

  it('锁定路线 A+ 色板常量，支持危血暗角、易容换装默认展开与折叠日志/江湖纪事', () => {
    expect(WUXIA_HUD_PALETTE).toEqual({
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
    });

    const collapsedHtml = renderToStaticMarkup(
      createElement(WuxiaHudShowcase, {
        defaultTheme: 'ink-vellum',
        defaultQuestCollapsed: true,
        defaultLogCollapsed: true,
        defaultAmbientFade: true,
        hero: { hp: 40, maxHp: 200 },
        combat: { dashCooldownSec: 0 },
      })
    );
    expect(collapsedHtml).toContain('data-vignette="low-hp"');
    expect(collapsedHtml).toContain('is-ambient-fade');
    expect(collapsedHtml).toContain('展开');
    expect(collapsedHtml).not.toContain('出城东门');
    expect(collapsedHtml).not.toContain('wh-log-list');
    expect(collapsedHtml).toContain('传闻 ▸');

    const dressingOpenHtml = renderToStaticMarkup(
      createElement(WuxiaHudShowcase, {
        hero: { hp: 200, maxHp: 200 },
        defaultDressingOpen: true,
        dressingOptions: [
          { recipeId: 'qingshan_swordsman', label: '青衫剑客', bodyPreset: 'male_01' },
          { recipeId: 'female_swordsman', label: '青衫女侠', bodyPreset: 'female_01' },
        ],
        activeDressingId: 'female_swordsman',
      })
    );
    expect(dressingOpenHtml).toContain('data-testid="wh-dressing-popover"');
    expect(dressingOpenHtml).toContain('data-testid="wh-dressing-opt-female_swordsman"');
    expect(dressingOpenHtml).toContain('女侠');
  });
});
