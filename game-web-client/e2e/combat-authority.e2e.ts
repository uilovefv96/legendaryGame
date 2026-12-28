import { expect, test } from '@playwright/test';

test('浏览器攻击意图经过服务端回包后更新怪物生命', async ({ page }) => {
  await page.goto('/?mode=online');
  await page.getByLabel('江湖名号').fill('e2e-combat-authority');
  await page.getByLabel('服务端 WebSocket 网关').fill('ws://127.0.0.1:19001/ws');
  await page.getByRole('button', { name: '仗剑入城（联机）' }).click();

  await expect(page.locator('.name-self')).toBeVisible();
  // 服务端默认把玩家放在 (0,0)，monster-001 在右侧 (1,0)，只需发送一次普通攻击意图。
  await expect(page.locator('.wx-target-pos')).toHaveText(/20\s*\/\s*20/, { timeout: 5000 });
  await page.keyboard.press('Space');
  await expect(page.locator('.wx-target-pos')).toHaveText(/10\s*\/\s*20/, { timeout: 5000 });
});
