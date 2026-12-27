import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  clampSnowAmount,
  clampSpeechBubbles,
  createHudEventBus,
  HudAncientShell,
  HudAtmosphereBar,
  HudNpcDialogue,
  HudPoeticBanner,
  HudQuickEntryBar,
  HudSpeechBubbles,
  resolvePoeticBannerCopy,
  type HudBubbleViewItem,
  type HudDressingOption,
} from './index';

describe('hudEventBus 纯前端事件总线', () => {
  it('支持订阅、派发、单回调安全退订与全局清空', () => {
    const bus = createHudEventBus();
    const skillSpy = vi.fn();
    const routeSpy = vi.fn();
    const dressingSpy = vi.fn();
    const weatherSpy = vi.fn();

    const offSkill = bus.on('skill:trigger', skillSpy);
    bus.on('minimap:route', routeSpy);
    bus.on('dressing:select', dressingSpy);
    bus.on('weather:change', weatherSpy);

    bus.emit('skill:trigger', { action: 'combo' });
    bus.emit('minimap:route', { worldX: 1595, worldY: 1695 });
    bus.emit('dressing:select', { recipeId: 'female_swordsman' });
    bus.emit('weather:change', { weatherMode: 'snowing', snowAmount: 0.85 });

    expect(skillSpy).toHaveBeenCalledTimes(1);
    expect(skillSpy).toHaveBeenCalledWith({ action: 'combo' });
    expect(routeSpy).toHaveBeenCalledWith({ worldX: 1595, worldY: 1695 });
    expect(dressingSpy).toHaveBeenCalledWith({ recipeId: 'female_swordsman' });
    expect(weatherSpy).toHaveBeenCalledWith({ weatherMode: 'snowing', snowAmount: 0.85 });

    // 退订单个事件后不再收到后续派发，但不影响其他频道
    offSkill();
    bus.emit('skill:trigger', { action: 'dash' });
    expect(skillSpy).toHaveBeenCalledTimes(1);

    // 迭代期间自退订不遗漏同行监听器
    const onceSpy = vi.fn();
    const staySpy = vi.fn();
    let offOnce: () => void = () => {};
    offOnce = bus.on('guard:change', (payload) => {
      onceSpy(payload);
      offOnce();
    });
    bus.on('guard:change', staySpy);
    bus.emit('guard:change', { guarding: true });
    bus.emit('guard:change', { guarding: false });
    expect(onceSpy).toHaveBeenCalledTimes(1);
    expect(staySpy).toHaveBeenCalledTimes(2);

    // clear() 清空全部订阅
    bus.clear();
    bus.emit('minimap:route', { worldX: 800, worldY: 600 });
    expect(routeSpy).toHaveBeenCalledTimes(1);
  });
});

describe('HudAtmosphereBar 与 HudPoeticBanner SSR 契约', () => {
  it('HudAtmosphereBar 使用唯一 aria-label 且正确渲染晴雪按钮与 0~100% 滑块', () => {
    expect(clampSnowAmount(-0.2)).toBe(0);
    expect(clampSnowAmount(1.4)).toBe(1);
    expect(clampSnowAmount(Number.NaN)).toBe(0);

    const html = renderToStaticMarkup(
      createElement(HudAtmosphereBar, {
        timeOfDay: 'night',
        weatherMode: 'snowing',
        snowAmount: 0.75,
      })
    );

    expect(html).toContain('class="ha-atmosphere-bar"');
    expect(html).toContain('data-testid="wh-atmosphere-bar"');
    expect(html).toContain('data-testid="wh-atmo-tod-day"');
    expect(html).toContain('data-testid="wh-atmo-tod-dusk"');
    expect(html).toContain('data-testid="wh-atmo-tod-night"');
    expect(html).toContain('aria-label="氛围时辰：白昼"');
    expect(html).toContain('aria-label="氛围时辰：暮色"');
    expect(html).toContain('aria-label="氛围时辰：夜灯"');
    expect(html).toContain('data-testid="wh-atmo-weather-clear"');
    expect(html).toContain('data-testid="wh-atmo-weather-snowing"');
    expect(html).toContain('data-testid="wh-atmo-weather-melting"');
    expect(html).toContain('data-testid="wh-atmo-snow-slider"');
    expect(html).toContain('min="0"');
    expect(html).toContain('max="100"');
    expect(html).toContain('value="75"');
    expect(html).toContain('75%');
  });

  it('HudPoeticBanner 依天气与过桥区域切换 1.mp4 同源节气题字与朱红方印', () => {
    expect(resolvePoeticBannerCopy({ weatherMode: 'snowing', snowAmount: 0.8 }).title).toBe('雨歇雪至');
    expect(
      resolvePoeticBannerCopy({ weatherMode: 'snowing', snowAmount: 0.6, zoneName: 'B01 · 竹溪石桥' }).title
    ).toBe('踏雪过桥');
    expect(resolvePoeticBannerCopy({ weatherMode: 'melting', snowAmount: 0.35 }).title).toBe('雪后初晴');

    const html = renderToStaticMarkup(
      createElement(HudPoeticBanner, {
        weatherMode: 'snowing',
        snowAmount: 0.8,
        timeOfDay: 'day',
      })
    );
    expect(html).toContain('class="ha-poetic-banner"');
    expect(html).toContain('雨歇雪至');
    expect(html).toContain('一城青瓦，渐渐白了头');
    expect(html).toContain('临川');

    const hiddenHtml = renderToStaticMarkup(
      createElement(HudPoeticBanner, {
        weatherMode: 'clear',
        snowAmount: 0,
        visible: false,
      })
    );
    expect(hiddenHtml).toBe('');
  });
});

describe('HudSpeechBubbles、HudNpcDialogue 与 HudQuickEntryBar', () => {
  it('HudSpeechBubbles 执行屏幕边缘钳位、视野外裁除与最多 4 条限流', () => {
    const rawBubbles: HudBubbleViewItem[] = [
      { actorId: 'n1', speakerName: '茶博士', text: '雨歇雪至，进屋喝碗热茶', kind: 'weather', screenX: 12, screenY: 16, opacity: 0.9 },
      { actorId: 'n2', speakerName: '货郎', text: '糖炒栗子刚出锅！', kind: 'vendor', screenX: 1910, screenY: 1060, opacity: 1 },
      { actorId: 'n3', speakerName: '邻里', text: '桥上石阶有点滑', kind: 'chat', screenX: 600, screenY: 400, opacity: 0.85 },
      { actorId: 'n4', speakerName: '守卫', text: '雪天路滑，小心行步', kind: 'rumor', screenX: 820, screenY: 360, opacity: 0.7 },
      { actorId: 'n5', speakerName: '书生', text: '雪色正好吟诗', kind: 'chat', screenX: 900, screenY: 300, opacity: 0.9 },
      { actorId: 'n6', speakerName: '过客', text: '第五条应被限流', kind: 'rumor', screenX: 960, screenY: 320, opacity: 0.9 },
      { actorId: 'offscreen', speakerName: '远方人', text: '屏幕外不可见', kind: 'rumor', screenX: -200, screenY: 300, opacity: 1 },
      { actorId: 'faded', speakerName: '隐去人', text: '透明度过低', kind: 'rumor', screenX: 500, screenY: 300, opacity: 0.01 },
    ];

    const clamped = clampSpeechBubbles(rawBubbles, 1920, 1080, 4);
    expect(clamped).toHaveLength(4); // n1 顶边 y=16 < 20 被过滤，offscreen/faded 被过滤，n6 超出 maxVisible=4 被截断
    expect(clamped.map((b) => b.actorId)).toEqual(['n2', 'n3', 'n4', 'n5']);
    expect(clamped[0].screenX).toBe(1824); // 1920 - 96
    expect(clamped[0].screenY).toBe(984); // 1080 - 96

    const html = renderToStaticMarkup(
      createElement(HudSpeechBubbles, {
        bubbles: [
          { actorId: 'v1', speakerName: '糖水摊主', text: '热乎姜汤嘞', kind: 'vendor', screenX: 20, screenY: 180, opacity: 0.92 },
        ],
        viewportWidth: 1280,
        viewportHeight: 720,
      })
    );
    expect(html).toContain('class="ha-speech-layer"');
    expect(html).toContain('data-testid="wh-speech-bubble-v1"');
    expect(html).toContain('data-speech-kind="vendor"');
    expect(html).toContain('left:96px');
    expect(html).toContain('ha-speech-pointer');
  });

  it('HudNpcDialogue 在激活时渲染台词与选项按钮，空态不输出 DOM', () => {
    const emptyHtml = renderToStaticMarkup(createElement(HudNpcDialogue, { dialogue: null }));
    expect(emptyHtml).toBe('');

    const activeHtml = renderToStaticMarkup(
      createElement(HudNpcDialogue, {
        dialogue: {
          npcId: 'npc-tea-keeper',
          name: '沈掌柜',
          title: '〈竹溪茶肆〉',
          lines: ['风雪紧了，少侠可要饮一盏温茶暖身？'],
          options: [
            { id: 'accept-tea', label: '顺道查探竹溪桥头', kind: 'quest-accept', questId: 'q_bridge' },
            { id: 'leave', label: '告辞离去', kind: 'close' },
          ],
        },
      })
    );
    expect(activeHtml).toContain('class="ha-npc-dialogue"');
    expect(activeHtml).toContain('<div class="ha-npc-dialogue-head">');
    expect(activeHtml).not.toContain('<header');
    expect(activeHtml).toContain('data-testid="wh-npc-dialogue"');
    expect(activeHtml).toContain('沈掌柜');
    expect(activeHtml).toContain('〈竹溪茶肆〉');
    expect(activeHtml).toContain('风雪紧了，少侠可要饮一盏温茶暖身？');
    expect(activeHtml).toContain('data-testid="wh-npc-opt-accept-tea"');
    expect(activeHtml).toContain('data-testid="wh-npc-opt-leave"');
    expect(activeHtml).toContain('data-testid="wh-npc-dialogue-close"');
  });

  it('HudQuickEntryBar 支持 Male_01 / Female_01 换装菜单与 DEV 工作台门禁', () => {
    const options: HudDressingOption[] = [
      { recipeId: 'qingshan_swordsman', label: '青衫剑客', bodyPreset: 'male_01' },
      { recipeId: 'female_swordsman', label: '素衣女侠', bodyPreset: 'female_01' },
    ];

    const collapsedHtml = renderToStaticMarkup(
      createElement(HudQuickEntryBar, {
        dressingOptions: options,
        activeDressingId: 'qingshan_swordsman',
      })
    );
    expect(collapsedHtml).toContain('data-testid="wh-quick-entry"');
    expect(collapsedHtml).toContain('data-testid="wh-quick-dressing-toggle"');
    expect(collapsedHtml).not.toContain('data-testid="wh-dressing-popover"');

    const openHtml = renderToStaticMarkup(
      createElement(HudQuickEntryBar, {
        dressingOptions: options,
        activeDressingId: 'female_swordsman',
        defaultOpen: true,
      })
    );
    expect(openHtml).toContain('data-testid="wh-dressing-popover"');
    expect(openHtml).toContain('data-testid="wh-dressing-opt-qingshan_swordsman"');
    expect(openHtml).toContain('data-testid="wh-dressing-opt-female_swordsman"');
    expect(openHtml).toContain('女侠');
    expect(openHtml).toContain('男侠');
    expect(openHtml).toContain('aria-pressed="true"');
  });
});

describe('HudAncientShell 组合与非重叠布局样式契约', () => {
  it('正确组合全部子模块与可选插槽，并保持无重叠 CSS 锚位与穿透基线', () => {
    const html = renderToStaticMarkup(
      createElement(HudAncientShell, {
        atmosphere: { timeOfDay: 'dusk', weatherMode: 'melting', snowAmount: 0.42 },
        zoneName: 'A01 · 临川古城',
        bubbles: [
          { actorId: 'b1', speakerName: '更夫', text: '暮色将至', kind: 'rumor', screenX: 480, screenY: 320, opacity: 1 },
        ],
        dressingOptions: [
          { recipeId: 'qingshan_swordsman', label: '青衫剑客', bodyPreset: 'male_01' },
        ],
        activeDressingId: 'qingshan_swordsman',
        minimapSlot: createElement('div', { 'data-testid': 'slot-mini' }, '舆图插槽'),
        actionDockSlot: createElement('div', { 'data-testid': 'slot-dock' }, '武学插槽'),
      })
    );

    expect(html).toContain('data-testid="wh-ancient-shell"');
    expect(html).toContain('data-weather-mode="melting"');
    expect(html).toContain('data-time-of-day="dusk"');
    expect(html).toContain('data-testid="wh-atmosphere-bar"');
    expect(html).toContain('data-testid="wh-poetic-banner"');
    expect(html).toContain('data-testid="wh-speech-bubbles"');
    expect(html).toContain('data-testid="wh-quick-entry"');
    expect(html).toContain('data-testid="slot-mini"');
    expect(html).toContain('data-testid="slot-dock"');
    expect(html).toContain('雪后初晴');

    // 验证 hudAncient.css 锚位不与 wuxiaHud.css 六大锚位重叠
    const nodeProcess = (
      globalThis as unknown as {
        process?: { getBuiltinModule?: (id: string) => { readFileSync: (file: URL, enc: string) => string } };
      }
    ).process;
    const fs = nodeProcess?.getBuiltinModule?.('node:fs');
    expect(fs).toBeDefined();
    const cssText = fs!.readFileSync(new URL('../../styles/hudAncient.css', import.meta.url), 'utf8');
    expect(cssText).toMatch(/\.ha-shell-root[\s\S]*?pointer-events:\s*none;/);
    expect(cssText).toMatch(/\.ha-atmosphere-bar[\s\S]*?top:\s*96px;[\s\S]*?left:\s*16px;[\s\S]*?z-index:\s*32;/);
    expect(cssText).toMatch(/\.ha-poetic-banner[\s\S]*?left:\s*16px;[\s\S]*?bottom:\s*132px;[\s\S]*?z-index:\s*30;[\s\S]*?pointer-events:\s*none;/);
    expect(cssText).toMatch(/\.ha-speech-layer[\s\S]*?z-index:\s*25;/);
    expect(cssText).toMatch(/\.ha-npc-dialogue[\s\S]*?bottom:\s*92px;[\s\S]*?z-index:\s*36;/);
    expect(cssText).toMatch(/\.ha-shell-root\s+\.ha-npc-dialogue-head[\s\S]*?position:\s*static;/);
    expect(cssText).toMatch(/\.ha-quick-entry[\s\S]*?right:\s*18px;[\s\S]*?bottom:\s*56px;[\s\S]*?z-index:\s*32;/);
  });
});
