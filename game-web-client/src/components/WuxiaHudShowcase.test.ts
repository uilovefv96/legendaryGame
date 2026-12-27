import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  clampPercent,
  deriveVerticalSliceQuestSteps,
  formatCooldownSeconds,
  getEnemyStatusMeta,
  resolveComboStance,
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

  it('流云三式招式解析、冷却格式化与日志截断符合约束', () => {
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

describe('WuxiaHudShowcase 双主题与六大锚位渲染契约', () => {
  it('方案 A（玄木沉铜）渲染六大锚位、默认折叠联调抽屉且无目标时隐藏目标框', () => {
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
    expect(html).toContain(WUXIA_HUD_THEMES['ebony-bronze'].label);
    expect(html).toContain('wh-rivets');
    expect(html).not.toContain('wh-cloud-corners');

    // 左上角色状态框
    expect(html).toContain('《临川游侠·青衫剑客》');
    expect(html).toContain('>剑<');
    expect(html).toContain('180 / 200');
    expect(html).toContain('96 / 120');
    expect(html).toContain('80 / 100');

    // 无目标时隐藏上中目标框
    expect(html).not.toContain('data-testid="wh-target-frame"');

    // 右上小地图插槽与右侧中段江湖纪事
    expect(html).toContain('data-testid="injected-minimap"');
    expect(html).toContain('江湖纪事');
    expect(html).toContain('出城东门');
    expect(html).toContain('过竹溪石桥');
    expect(html).toContain('击退拦路山贼');

    // 底部正中武学快捷栏与冷却倒计时、暗金经验条
    expect(html).toContain('流云三式');
    expect(html).toContain('二式·穿林');
    expect(html).toContain('格挡');
    expect(html).toContain('突进破阵');
    expect(html).toContain('1.8s');
    expect(html).toContain('拔收');
    expect(html).toContain('闪避');
    expect(html).toContain('金疮药');
    expect(html).toContain('420 / 1000');

    // 联调抽屉默认折叠不渲染内容
    expect(html).not.toContain('传送竹溪石桥');
  });

  it('方案 B（素笺墨铜）渲染四角云纹、锁定目标框、展开联调抽屉与日志 4 条上限', () => {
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
        hero: { hp: 200, maxHp: 200, weaponDrawn: true },
        target: {
          id: 'bandit-bridge-south-1',
          name: '拦路山贼',
          title: '〈竹溪寨〉',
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
    expect(html).toContain('素笺墨铜');
    expect(html).toContain('wh-cloud-corners');
    expect(html).not.toContain('wh-rivets');

    // 上中目标框展示敌方称号、血量与蓄力攻击态
    expect(html).toContain('data-testid="wh-target-frame"');
    expect(html).toContain('〈竹溪寨〉');
    expect(html).toContain('拦路山贼');
    expect(html).toContain('蓄力攻击');
    expect(html).toContain('72 / 120');

    // 联调抽屉展开后呈现传入插槽
    expect(html).toContain('data-testid="wh-dev-drawer"');
    expect(html).toContain('压测 50 人');

    // 日志严格最多显示最近 4 条（第 1 条被截断）
    expect(html).not.toContain('旧传闻一条');
    expect(html).toContain('拾取碎银 18 两');
    expect(html).toContain('近 4 条');

    // 任务三步全部完成标记
    expect(html).toContain('已成');
    expect(html).toContain('已拔剑');
    expect(html).toContain('架招中');
  });

  it('严格锁定写实古风色板常量，并支持折叠江湖纪事与自定义任务步骤', () => {
    expect(WUXIA_HUD_PALETTE).toEqual({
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
    });

    const collapsedHtml = renderToStaticMarkup(
      createElement(WuxiaHudShowcase, {
        defaultTheme: 'ink-vellum',
        defaultQuestCollapsed: true,
        hero: { hp: 200, maxHp: 200 },
        combat: { dashCooldownSec: 0 },
      })
    );
    expect(collapsedHtml).toContain('data-hud-theme="ink-vellum"');
    expect(collapsedHtml).toContain('展开');
    expect(collapsedHtml).not.toContain('出城东门');
    expect(collapsedHtml).not.toContain('data-testid="wh-dash-cd-mask"');
    expect(collapsedHtml).toContain('就绪');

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
