import { test, expect } from '@playwright/test';

// 仅检查运行条件与取景比例，保留截图交给负责人判断画面；不自动接受新基准图。
for (const [width, height] of [[1920, 1080], [2560, 1440]]) {
  test(`古城门 ${width}×${height} 同站位镜头对照`, async ({page}, info) => {
    await page.setViewportSize({width, height});
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('websocket', socket => {
      if (!socket.url().startsWith('ws://127.0.0.1:15174/')) errors.push(socket.url());
    });
    for (const lens of ['base', 'wide']) {
      await page.goto(`/?preview=a01&lens=${lens}&capture=0`, {waitUntil: 'networkidle'});
      const canvas = page.locator('canvas');
      await expect(canvas).toHaveAttribute('data-lens', lens);
      const ratio = Number(await canvas.getAttribute('data-height-ratio'));
      if (lens === 'wide') expect(ratio).toBeCloseTo(.1, 4);
      else expect(ratio).toBeGreaterThan(.11);
      await page.screenshot({path:info.outputPath(`${lens}-${width}.jpg`),quality:94});
    }
    expect(errors).toEqual([]);
  });
}

test('宽镜头离线往返启动与短时帧间隔采样', async ({page}) => {
  await page.setViewportSize({width:1920, height:1080});
  await page.goto('/?preview=a01&lens=wide', {waitUntil:'networkidle'});
  await page.getByRole('button',{name:'往返演示'}).click();
  await expect(page.getByRole('button',{name:'院门'})).toHaveAttribute('aria-pressed','true');
  // 只验证回放与采集链路，不用无头浏览器的帧间隔推断显卡性能。
  const samples = await page.evaluate(() => new Promise<number[]>(resolve => {
    const times:number[] = [];
    let previous = performance.now();
    function tick(now:number) {
      if (now > previous) times.push(now-previous);
      previous=now;
      if (times.length>=90) resolve(times);
      else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }));
  samples.sort((a,b)=>a-b);
  console.log('离线 Chrome 90 帧间隔 P50/P95/P99 (ms)', [50,95,99].map(p=>samples[Math.ceil(p*samples.length/100)-1].toFixed(2)));
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button',{name:'往返演示'})).toBeVisible();
});
