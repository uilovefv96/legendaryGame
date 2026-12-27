import { expect, test } from '@playwright/test';

test('武学编排台：一招四对照、跨角色换武学与低档画质降级零报错', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto('/?editor=wuxia-lab', { waitUntil: 'networkidle' });
  await expect(page.locator('.we-status')).toContainText('已就绪', { timeout: 15_000 });

  // 1. 跳到接触帧抓「流云 · 拂云 · 命中爆闪与木桩受击」
  await page.getByRole('button', { name: /跳至接触帧/ }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('01-liuyun-hit.png') });

  // 2. 切到「格挡（金属火星）」对照
  await page.getByRole('button', { name: '格挡（金属火星）' }).click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: info.outputPath('02-liuyun-block.png') });

  // 3. 切到「素招（关特效）」对照
  await page.getByRole('button', { name: '素招（关特效）' }).click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: info.outputPath('03-liuyun-plain.png') });

  // 4. 切换角色「临川城门守卫」并切至「雁翎二式（saber）」命中爆闪
  await page.getByRole('button', { name: '临川城门守卫' }).click();
  await page.locator('.we-left select').first().selectOption('art_yanling_saber');
  await page.getByRole('button', { name: '命中（爆闪+顿帧）' }).click();
  await page.getByRole('button', { name: /跳至接触帧/ }).click();
  await page.waitForTimeout(450);
  await expect(page.locator('.we-compat.ok').first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('04-guard-yanling-hit.png') });

  // 5. 切至「流畅（低档）」验证降级（关闭拖尾保留落点火花）
  await page.locator('.we-left select').nth(1).selectOption('low');
  await page.waitForTimeout(250);
  await page.screenshot({ path: info.outputPath('05-guard-yanling-low-quality.png') });

  expect(errors).toEqual([]);
});
