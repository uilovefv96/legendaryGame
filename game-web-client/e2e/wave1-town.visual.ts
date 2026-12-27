import { expect, test } from '@playwright/test';

async function sample90Frames(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    let glRenderer = 'unknown';
    let glVendor = 'unknown';
    if (canvas) {
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          glRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
          glVendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL));
        } else {
          glRenderer = String(gl.getParameter(gl.RENDERER));
          glVendor = String(gl.getParameter(gl.VENDOR));
        }
      }
    }
    const env = {
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency ?? 0,
      devicePixelRatio: window.devicePixelRatio,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      glVendor,
      glRenderer,
    };

    return new Promise<{
      env: typeof env;
      avgFps: number;
      avgMs: number;
      p50Ms: number;
      p95Ms: number;
      p99Ms: number;
    }>((resolve) => {
      const deltas: number[] = [];
      let prev = performance.now();
      function tick(now: number) {
        const dt = now - prev;
        prev = now;
        if (dt > 0 && dt < 500) {
          deltas.push(dt);
        }
        if (deltas.length >= 90) {
          const sorted = [...deltas].sort((a, b) => a - b);
          const avgMs = deltas.reduce((s, v) => s + v, 0) / deltas.length;
          const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p * sorted.length) / 100) - 1)];
          resolve({
            env,
            avgFps: Number((1000 / avgMs).toFixed(1)),
            avgMs: Number(avgMs.toFixed(2)),
            p50Ms: Number(pct(50).toFixed(2)),
            p95Ms: Number(pct(95).toFixed(2)),
            p99Ms: Number(pct(99).toFixed(2)),
          });
          return;
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  });
}

test('Wave 1 临川大主城 1080p：晴雪双态、20人市井气泡与冻结、古风HUD、换装及90帧性能', async ({ page }, info) => {
  test.slow();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto('/?preview=world&atlas=city', { waitUntil: 'networkidle' });
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-hero', 'qingshan-v5', { timeout: 15_000 });
  await expect(canvas).toHaveAttribute('data-source', /RegionAtlas \(6 区 · 12 块\)/, { timeout: 15_000 });

  // 验证 20 人市井人群 + 小动物总数 >= 20，且视野外骨骼冻结生效（frozen > 0）
  await expect.poll(async () => Number(await canvas.getAttribute('data-crowd-total')), { timeout: 10_000 }).toBeGreaterThanOrEqual(20);
  await expect.poll(async () => Number(await canvas.getAttribute('data-crowd-frozen')), { timeout: 10_000 }).toBeGreaterThan(0);
  const crowdTotal = Number(await canvas.getAttribute('data-crowd-total'));
  const crowdActive = Number(await canvas.getAttribute('data-crowd-active'));
  const crowdFrozen = Number(await canvas.getAttribute('data-crowd-frozen'));
  console.log('Wave1 City Crowd Stats:', { crowdTotal, crowdActive, crowdFrozen });

  // 晴朗白昼状态等待气泡出现（<= 4）并截图
  await expect(canvas).toHaveAttribute('data-weather-mode', 'clear');
  await expect(canvas).toHaveAttribute('data-time-of-day', 'day');
  await expect.poll(async () => page.locator('[data-testid^="wh-speech-bubble-"]').count(), { timeout: 10_000 }).toBeGreaterThan(0);
  const clearBubbleCount = await page.locator('[data-testid^="wh-speech-bubble-"]').count();
  expect(clearBubbleCount).toBeLessThanOrEqual(4);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('01-city-clear-day.png') });

  // 校验 HudAtmosphereBar 昼夜切换（day -> dusk -> night -> day）
  await page.getByTestId('wh-atmo-tod-dusk').click();
  await expect(canvas).toHaveAttribute('data-time-of-day', 'dusk');
  await page.waitForTimeout(450);

  await page.getByTestId('wh-atmo-tod-night').click();
  await expect(canvas).toHaveAttribute('data-time-of-day', 'night');
  await page.waitForTimeout(550);
  await page.screenshot({ path: info.outputPath('02-city-clear-night.png') });

  await page.getByTestId('wh-atmo-tod-day').click();
  await expect(canvas).toHaveAttribute('data-time-of-day', 'day');

  // 校验晴雪切换与滑块：0 -> 100% 落雪（雨歇雪至）
  const slider = page.getByTestId('wh-atmo-snow-slider');
  await page.getByTestId('wh-atmo-weather-snowing').click();
  await slider.fill('100');
  await expect(page.getByTestId('wh-atmo-snow-value')).toHaveText('100%');
  await expect(canvas).toHaveAttribute('data-weather-mode', 'snowing');
  await expect(page.getByTestId('wh-poetic-title')).toHaveText('雨歇雪至');

  // 等待渐雪积雪达到 >= 0.85 并校验同屏气泡数 <= 4 后截图
  await expect.poll(async () => Number(await canvas.getAttribute('data-snow-amount')), { timeout: 12_000 }).toBeGreaterThanOrEqual(0.85);
  const snowBubbleCount = await page.locator('[data-testid^="wh-speech-bubble-"]').count();
  expect(snowBubbleCount).toBeLessThanOrEqual(4);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('03-city-snowing-day.png') });

  // 采集 90 帧密集市井 + 飘雪场景性能
  const snowPerf = await sample90Frames(page);
  console.log('Wave1 City Snowing 90-Frame Perf:', JSON.stringify(snowPerf));
  expect(snowPerf.avgFps).toBeGreaterThanOrEqual(45);

  // 切换融雪状态（melting），验证「雪后初晴」文案及雪量回落
  await page.getByTestId('wh-atmo-weather-melting').click();
  await slider.fill('35');
  await expect(canvas).toHaveAttribute('data-weather-mode', 'melting');
  await expect(page.getByTestId('wh-poetic-title')).toHaveText('雪后初晴');
  const snowBeforeMelt = Number(await canvas.getAttribute('data-snow-amount'));
  await expect.poll(async () => Number(await canvas.getAttribute('data-snow-amount')), { timeout: 8_000 }).toBeLessThan(snowBeforeMelt);

  // 触发 HudNpcDialogue 打开与关闭（先试快捷键 E；若附近暂无 NPC 则点击可见气泡下方 NPC 身躯）
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(250);
  if (!(await page.getByTestId('wh-npc-dialogue').isVisible())) {
    const bubble = page.locator('[data-testid^="wh-speech-bubble-"]').first();
    if ((await bubble.count()) > 0) {
      const box = await bubble.boundingBox();
      if (box) {
        await page.mouse.click(box.x + box.width / 2, Math.min(1040, box.y + box.height + 44));
        await page.waitForTimeout(250);
      }
    }
  }
  await expect(page.getByTestId('wh-npc-dialogue')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('wh-npc-dialogue-name')).not.toBeEmpty();
  const dialogueHeadBox = await page.locator('.ha-npc-dialogue-head').boundingBox();
  const dialogueLinesBox = await page.getByTestId('wh-npc-dialogue-lines').boundingBox();
  expect(dialogueHeadBox).not.toBeNull();
  expect(dialogueLinesBox).not.toBeNull();
  expect(dialogueHeadBox!.y + dialogueHeadBox!.height).toBeLessThanOrEqual(dialogueLinesBox!.y + 1);
  await page.screenshot({ path: info.outputPath('04-city-npc-dialogue.png') });

  // 验证 Escape 关闭对话框
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wh-npc-dialogue')).toBeHidden();

  // 验证 HudQuickEntryBar：DEV 快捷入口可见 + Male_01 / Female_01 换装切换
  await expect(page.getByTestId('wh-quick-workbench-character')).toBeVisible();
  await expect(page.getByTestId('wh-quick-workbench-map')).toBeVisible();
  await page.getByTestId('wh-quick-dressing-toggle').click();
  await expect(page.getByTestId('wh-dressing-popover')).toBeVisible();

  await page.getByTestId('wh-dressing-opt-female_swordsman').click();
  await expect(canvas).toHaveAttribute('data-hero-preset', 'female_01');
  await expect(canvas).toHaveAttribute('data-hero-recipe', 'female_swordsman');
  await expect(canvas).toHaveAttribute('data-hero', 'female_swordsman-female_01', { timeout: 15_000 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: info.outputPath('05-city-female-hero.png') });

  // 切回 Male_01 青衫剑客
  await page.getByTestId('wh-dressing-opt-qingshan_swordsman').click();
  await expect(canvas).toHaveAttribute('data-hero-preset', 'male_01');
  await expect(canvas).toHaveAttribute('data-hero-recipe', 'qingshan_swordsman');
  await expect(canvas).toHaveAttribute('data-hero', 'qingshan-v5', { timeout: 15_000 });

  expect(errors).toEqual([]);
});

test('Wave 1 城郊东线 B00~B01 1080p：踏雪过桥与高差跟随', async ({ page }, info) => {
  test.slow();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto('/?preview=world&atlas=suburb', { waitUntil: 'networkidle' });
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-hero', 'qingshan-v5', { timeout: 15_000 });
  await expect(canvas).toHaveAttribute('data-source', /RegionAtlas \(2 区 · 4 块\)/, { timeout: 15_000 });

  // 开启落雪并通过联调抽屉传送至竹溪青石单孔拱桥西桥头，再走上桥面
  await page.getByTestId('wh-atmo-weather-snowing').click();
  await page.getByTestId('wh-atmo-snow-slider').fill('100');
  await page.getByTestId('wh-dev-drawer-toggle').click();
  const bridgeBtn = page.getByTestId('wh-dev-drawer').locator('button', { hasText: /单孔拱桥西桥头/ }).first();
  await expect(bridgeBtn).toBeVisible();
  await bridgeBtn.click();
  await page.getByTestId('wh-dev-drawer-toggle').click();

  await expect.poll(async () => Number(await canvas.getAttribute('data-snow-amount')), { timeout: 12_000 }).toBeGreaterThanOrEqual(0.7);
  // 点击屏幕中右上（东北向桥面方向）踏雪走上拱桥
  await page.mouse.click(1080, 440);
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath('06-suburb-bridge-snow.png') });

  const suburbPerf = await sample90Frames(page);
  console.log('Wave1 Suburb Bridge Snow 90-Frame Perf:', JSON.stringify(suburbPerf));
  expect(suburbPerf.avgFps).toBeGreaterThanOrEqual(45);

  expect(errors).toEqual([]);
});

test('Wave 1 角色工作台 1080p：Female_01 双配方装配与零报错渲染', async ({ page }, info) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto('/?preview=character-workbench', { waitUntil: 'networkidle' });
  await expect(page.locator('.cw-status')).toContainText('已装配「青衫剑客」', { timeout: 15_000 });

  await page.getByRole('button', { name: '青衫女侠' }).click();
  await expect(page.locator('.cw-root')).toHaveAttribute('data-body-preset', 'female_01');
  await expect(page.locator('.cw-root')).toHaveAttribute('data-recipe-id', 'female_swordsman');
  await expect(page.locator('.cw-status')).toContainText('已装配「青衫女侠」', { timeout: 15_000 });
  await expect(page.locator('.cw-status')).toContainText('Female_01');
  await expect(page.locator('.cw-badge.ok')).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: info.outputPath('07-workbench-female-swordsman.png') });

  await page.getByRole('button', { name: '临川女眷' }).click();
  await expect(page.locator('.cw-root')).toHaveAttribute('data-body-preset', 'female_01');
  await expect(page.locator('.cw-root')).toHaveAttribute('data-recipe-id', 'town_woman');
  await expect(page.locator('.cw-status')).toContainText('已装配「临川女眷」', { timeout: 15_000 });
  await expect(page.locator('.cw-badge.ok')).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('08-workbench-town-woman.png') });

  expect(errors).toEqual([]);
});
