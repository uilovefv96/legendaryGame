import { expect, test } from '@playwright/test';

test('模块化换装工作台：同素体五套写实角色一键换装、步行联动、清零检视与零报错', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto('/?preview=character-workbench', { waitUntil: 'networkidle' });
  await expect(page.locator('.cw-status')).toContainText('已装配「青衫剑客」', { timeout: 15_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('01-qingshan.png') });

  // 切换到城门守卫并检查头发自动遮盖与契约通过
  await page.getByRole('button', { name: '临川城门守卫' }).click();
  await expect(page.locator('.cw-status')).toContainText('已装配「临川城门守卫」', { timeout: 15_000 });
  await expect(page.locator('.cw-badge.ok')).toBeVisible();
  await page.waitForTimeout(350);
  await page.screenshot({ path: info.outputPath('02-city-guard.png') });

  // 切换到东市商铺掌柜并切到步行检验姿态
  await page.getByRole('button', { name: '东市商铺掌柜' }).click();
  await expect(page.locator('.cw-status')).toContainText('已装配「东市商铺掌柜」', { timeout: 15_000 });
  await page.getByRole('button', { name: '步行检验' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('03-shop-keeper-walk.png') });

  // 切换到黑风寨拦路山贼并切到持械警戒姿态
  await page.getByRole('button', { name: '黑风寨拦路山贼' }).click();
  await expect(page.locator('.cw-status')).toContainText('已装配「黑风寨拦路山贼」', { timeout: 15_000 });
  await page.getByRole('button', { name: '持械警戒' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('04-road-bandit-ready.png') });

  // 验证全卸空手清零检视
  await page.getByRole('button', { name: '全卸空手清零检视' }).click();
  await expect(page.locator('.cw-status')).toContainText('已装配「裸素体全卸清零检视」', { timeout: 15_000 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: info.outputPath('05-bare-male-01.png') });

  expect(errors).toEqual([]);
});
