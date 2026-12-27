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
  sliceRecentLogs,
  WUXIA_HUD_PALETTE,
  WUXIA_HUD_THEMES,
  WuxiaHudShowcase,
  type WuxiaHudLogEntry,
} from './WuxiaHudShowcase';

describe('WuxiaHudShowcase 核心纯逻辑', () => {
  it('正确推导 30 秒实景闭环三步主线完成状态', () => {
    const startSteps = deriveVerticalSliceQuestSteps({
      heroPos: { x: 860, y: 480 },
      zoneName: 'A01 · 古城门主街',
      killCount: 0,
    });
    expect(startSteps.map((s) => s.label)).toEqual(['出城东门', '过竹溪石桥', '击退拦路山贼']);
    expect(startSteps.map((s) => s.completed)).toEqual([false, false, false]);

    const afterGate = deriveVerticalSliceQuestSteps({
      heroPos: { x: 1180, y: 860 },
      zoneName: '城郊官道 (c1_r0)',
      killCount: 0,
    });
    expect(afterGate.map((s) => s.completed)).toEqual([true, false, false]);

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
  });

  it('流云三式招式解析、架势推导、冷却格式化与日志截断符合约束', () => {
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
    const recent = sliceRecentLogs(sixLogs, 4);
    expect(recent).toHaveLength(4);
    expect(recent.map((item) => item.id)).toEqual(['log-3', 'log-4', 'log-5', 'log-6']);
  });
});

describe('WuxiaHudShowcase 扁平复古无框双主题与全锚位渲染契约', () => {
  it('默认玄墨旧铜主题：去厚盒去铆钉、圆形罗盘小地图、无目标不渲染顶部元素', () => {
    const html = renderToStaticMarkup(
      createElement(WuxiaHudShowcase, {
        theme: 'ebony-bronze',
        hero: { hp: 180, maxHp: 200, mp: 96, maxMp: 120, stamina: 80, maxStamina: 100, exp: 420, maxExp: 1000, silver: 36 },
        target: null,
        combat: { lastSkill: '二式·穿林', comboCount: 4, dashCooldownSec: 1.8, dashMaxCooldownSec: 3.5, potionCount: 5 },
        zoneName: 'A01 · 古城门主街',
        heroPos: { x: 860, y: 480 },
        minimapSlot: createElement('div', { 'data-testid': 'injected-minimap' }, '现有小地图'),
        devDrawerSlot: createElement('button', { type: 'button' }, '传送竹溪石桥'),
      })
    );

    expect(html).toContain('data-hud-theme="ebony-bronze"');
    expect(html).toContain('wh-vignette');
    // 彻底去掉厚重面板与凸起铆钉
    expect(html).not.toContain('wh-rivets');
    expect(html).not.toContain('wh-panel');
    expect(html).not.toContain('wh-top-strip');

    // 左上无框角色状态（圆形门派徽、等级、侠名、朱砂竖印、银两、三管斜切条）
    expect(html).toContain('wh-emblem-ring');
    expect(html).toContain('青衫剑客');
    expect(html).toContain('>剑<');
    expect(html).toContain('180 / 200');
    expect(html).toContain('96 / 120');
    expect(html).toContain('wh-blade-track--stamina');

    // 无目标时不渲染任何顶部目标元素
    expect(html).not.toContain('data-testid="wh-target-frame"');

    // 右上圆形古风罗盘小地图 + 角落极简 ⚙ 联调按钮与样式切换按钮
    expect(html).toContain('wh-minimap--compass');
    expect(html).toContain('wh-compass-dial');
    expect(html).toContain('>北<');
    expect(html).toContain('data-testid="injected-minimap"');
    expect(html).toContain('data-testid="wh-dev-drawer-toggle"');
    expect(html).toContain('aria-label="联调工具"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-testid="wh-theme-switch"');
    expect(html).toContain(WUXIA_HUD_THEMES['ebony-bronze'].label);

    // 右中无框江湖纪事
    expect(html).toContain('江湖纪事');
    expect(html).toContain('wh-quest-diamond');
    expect(html).toContain('出城东门');
    expect(html).toContain('过竹溪石桥');
    expect(html).toContain('击退拦路山贼');

    // 正下方居中扁平切角技能栏（3 颗琥珀菱点 + 6 枚切角槽 + 冷却倒计时）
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

    // 右下角 5 枚线性系统菜单 + 呼吸淡隐切换
    expect(html).toContain('data-testid="wh-system-menu"');
    expect(html).toContain('data-testid="wh-sys-character"');
    expect(html).toContain('data-testid="wh-sys-bag"');
    expect(html).toContain('data-testid="wh-sys-skills"');
    expect(html).toContain('data-testid="wh-sys-journal"');
    expect(html).toContain('data-testid="wh-sys-map"');
    expect(html).toContain('data-testid="wh-sys-ambient-fade"');

    // 最底边满宽暗金经验细线与 hover 提示
    expect(html).toContain('data-testid="wh-exp-bar"');
    expect(html).toContain('420 / 1000');

    // 联调抽屉默认折叠不渲染内容
    expect(html).not.toContain('传送竹溪石桥');
  });

  it('素笺清雅主题：极细方框小地图、极细目标血线与架势线、展开抽屉含呼吸淡隐与日志 4 条上限', () => {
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
        devDrawerSlot: createElement('button', { type: 'button' }, '压测 50 人'),
      })
    );

    expect(html).toContain('data-hud-theme="ink-vellum"');
    expect(html).toContain('data-ambient-fade="true"');
    expect(html).toContain('wh-minimap--frame');
    expect(html).not.toContain('wh-compass-dial');
    expect(html).toContain('素笺清雅');

    // 上中极细目标条展示敌方称号、等级、血量、架势线与蓄力攻击态
    expect(html).toContain('data-testid="wh-target-frame"');
    expect(html).toContain('〈竹溪寨〉');
    expect(html).toContain('拦路山贼');
    expect(html).toContain('Lv.14');
    expect(html).toContain('蓄力攻击');
    expect(html).toContain('72 / 120');
    expect(html).toContain('wh-target-poise-track');

    // 联调抽屉展开后呈现呼吸淡隐开关与传入插槽
    expect(html).toContain('data-testid="wh-dev-drawer"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('探索呼吸淡隐');
    expect(html).toContain('压测 50 人');

    // 日志严格最多显示最近 4 条（第 1 条被截断）
    expect(html).not.toContain('旧传闻一条');
    expect(html).toContain('拾取碎银 18 两');

    // 任务三步全部完成标记与格挡/拔剑激活态
    expect(html).toContain('已成');
    expect(html).toContain('is-guarding');
    expect(html).toContain('已拔剑');
  });

  it('严格锁定扁平写实色板常量，支持探索呼吸淡隐、折叠江湖纪事与自定义任务步骤', () => {
    expect(WUXIA_HUD_PALETTE).toEqual({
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
    });

    const restingFadeHtml = renderToStaticMarkup(
      createElement(WuxiaHudShowcase, {
        defaultTheme: 'ink-vellum',
        defaultQuestCollapsed: true,
        defaultAmbientFade: true,
        hero: { hp: 200, maxHp: 200 },
        combat: { dashCooldownSec: 0 },
      })
    );
    expect(restingFadeHtml).toContain('data-hud-theme="ink-vellum"');
    expect(restingFadeHtml).toContain('is-ambient-fade');
    expect(restingFadeHtml).toContain('展开');
    expect(restingFadeHtml).not.toContain('出城东门');
    expect(restingFadeHtml).not.toContain('data-testid="wh-dash-cd-mask"');

    const customQuestHtml = renderToStaticMarkup(
      createElement(WuxiaHudShowcase, {
        hero: { hp: 200, maxHp: 200 },
        questTitle: '竹溪除匪',
        questSteps: [
          { id: 'q1', label: '探查渡口', completed: true },
          { id: 'q2', label: '击败黑风寨头目', completed: false, current: 0, target: 1 },
        ],
      })
    );
    expect(customQuestHtml).toContain('竹溪除匪');
    expect(customQuestHtml).toContain('探查渡口');
    expect(customQuestHtml).toContain('击败黑风寨头目');
    expect(customQuestHtml).toContain('0/1');
  });
});
