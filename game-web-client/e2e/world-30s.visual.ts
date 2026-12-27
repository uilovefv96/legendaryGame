import { expect, test } from '@playwright/test';

test('30 秒实景路线：城门 → 竹溪石桥 → 山贼交手 → 拾取收剑', async ({ page }, info) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 720 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/?preview=world', { waitUntil: 'networkidle' });
  const canvas = page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-hero', 'qingshan-v5', { timeout: 15000 });
  // 正式 HUD 将开发传送与画质入口收进联调抽屉，先显式打开后再执行路线。
  await page.getByTestId('wh-dev-drawer-toggle').click();
  await expect(page.getByTestId('wh-dev-drawer')).toBeVisible();

  // 0～10 秒：城门、守卫、石狮和角色尺度。
  await page.getByRole('button', { name: '城门区 (c0_r0)' }).click();
  await expect(canvas).toHaveAttribute('data-active-chunk', 'c0_r0');
  await expect(canvas).toHaveAttribute('data-hero-action', 'Idle');
  await page.screenshot({ path: info.outputPath('route-00-gate.jpg'), quality: 92 });

  // 10～20 秒：进入竹溪石桥，检查跨块加载和桥面路线。
  await page.getByRole('button', { name: '竹溪石桥 (c1_r1)' }).click();
  await expect(canvas).toHaveAttribute('data-active-chunk', /^c[12]_r1$/);
  await page.waitForTimeout(350);
  await page.screenshot({ path: info.outputPath('route-10-bridge.jpg'), quality: 92 });

  // 20～30 秒：南桥遇敌，连招在动作接触相位结算，随后拾取并收剑。
  await page.getByRole('button', { name: '南桥遇敌 (B01)' }).click();
  await expect(canvas).toHaveAttribute('data-active-chunk', /^c[12]_r1$/);
  await page.getByRole('button', { name: '突进 · 1' }).click();
  await page.getByRole('button', { name: '连击 · J' }).click();
  await page.getByRole('button', { name: '连击 · J' }).click();
  await page.waitForTimeout(2600);
  await expect(canvas).toHaveAttribute('data-kills', /^[1-9]\d*$/);
  await expect(canvas).toHaveAttribute('data-last-skill', /回风|青锋破阵/);
  await expect(canvas).toHaveAttribute('data-combo-count', /^[1-9]\d*$/);
  await page.screenshot({ path: info.outputPath('route-20-combat.jpg'), quality: 92 });

  // 连招可能在地图切块较慢的机器上晚一帧收势，先等动作锁释放再请求收剑。
  await expect(canvas).toHaveAttribute('data-hero-action', 'Idle', { timeout: 5000 });
  await page.getByRole('button', { name: '拔收 · F' }).click();
  await expect(canvas).toHaveAttribute('data-hero-action', 'Sheathe', { timeout: 1500 });
  await expect(canvas).toHaveAttribute('data-hero-action', 'Idle', { timeout: 5000 });
  await expect(canvas).toHaveAttribute('data-hero-armed', 'false', { timeout: 5000 });
  await page.screenshot({ path: info.outputPath('route-30-sheathed.jpg'), quality: 92 });

  expect(errors).toEqual([]);
});
