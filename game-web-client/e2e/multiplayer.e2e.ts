import { expect, test, type Page } from '@playwright/test';

async function enterTown(page: Page, account: string) {
  await page.goto('/?mode=online');
  await page.getByLabel('江湖名号').fill(account);
  await page.getByLabel('服务端 WebSocket 网关').fill('ws://127.0.0.1:19001/ws');
  await page.getByRole('button', { name: '仗剑入城（联机）' }).click();
  await expect(page.locator('.name-self')).toBeVisible();
  return (await page.locator('.name-self').innerText()).replace(/^★\s*/, '');
}

test('两名玩家独立登录后，双方均显示对方的角色铭牌', async ({ page, browser }) => {
  const second = await browser.newContext();
  try {
    const other = await second.newPage();
    const firstId = await enterTown(page, 'e2e-first');
    const secondId = await enterTown(other, 'e2e-second');
    expect(firstId).not.toBe(secondId);
    // 比对服务端分配的 ID，避免把本地预览或 NPC 铭牌误判为联机成功。
    await expect(page.locator('.name-ally')).toHaveText(secondId);
    await expect(other.locator('.name-ally')).toHaveText(firstId);
  } finally {
    await second.close();
  }
});
