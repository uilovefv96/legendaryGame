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
    for (const variant of ['base', 'wide', 'props']) {
      const lens = variant==='props' ? 'wide' : variant;
      await page.goto(`/?preview=a01&lens=${lens}&art=${variant}&capture=0`, {waitUntil: 'networkidle'});
      const canvas = page.locator('canvas');
      await expect(canvas).toHaveAttribute('data-lens', lens);
      await expect(canvas).toHaveAttribute('data-art', variant==='props'?'props':'original');
      const ratio = Number(await canvas.getAttribute('data-height-ratio'));
      if (lens === 'wide') expect(ratio).toBeCloseTo(.1, 4);
      else expect(ratio).toBeGreaterThan(.11);
      await page.screenshot({path:info.outputPath(`${variant}-${width}.jpg`),quality:94});
    }
    expect(errors).toEqual([]);
  });
}

test('候选版院门、狮后和高墙站位，禁止加载原始道具模型', async ({page}, info) => {
  await page.setViewportSize({width:1920, height:1080});
  const requests = new Set<string>();
  page.on('request', request => requests.add(new URL(request.url()).pathname));
  for (const capture of [1,3,5]) {
    await page.goto(`/?preview=a01&art=props&capture=${capture}`, {waitUntil:'networkidle'});
    await expect(page.locator('canvas')).toHaveAttribute('data-art','props');
    await page.screenshot({path:info.outputPath(`props-stop-${capture}.jpg`),quality:94});
  }
  for (const layer of ['scene','height','light']) {
    expect(requests.has(`/visual-a01/props/${layer}.png`)).toBe(true);
  }
  expect(requests.has('/visual-a01/props/floor.png')).toBe(false);
  expect(requests.has('/visual-a01/props/swordsman.glb')).toBe(true);
  expect(requests.has('/assets/models/props/qingfrost-sword.glb')).toBe(false);
  expect([...requests].filter(path=>/prop-(stone-lion|silk-lantern)|\/source\/hunyuan/.test(path))).toEqual([]);
  await page.goto('/?preview=a01&art=props', {waitUntil:'networkidle'});
  await page.getByRole('button',{name:'往返演示'}).click();
  await expect(page.getByRole('button',{name:'院门'})).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button',{name:'往返演示'})).toBeVisible();
  await page.getByRole('link',{name:'对照旧版'}).click();
  await expect(page.getByRole('link',{name:'石狮与灯笼'})).toBeVisible();
});

test('青衫剑客近景、走停、持剑与演武收势', async ({page}, info) => {
  await page.setViewportSize({width:1280,height:720});
  const canvas = page.locator('canvas');
  for (const pose of ['idle','walk','slash']) {
    await page.goto(`/?preview=a01&art=props&capture=0&pose=${pose}`, {waitUntil:'networkidle'});
    await expect(canvas).toHaveAttribute('data-art','props');
    await expect(canvas).toHaveAttribute('data-action',pose==='slash'?'attack':pose);
    await page.screenshot({path:info.outputPath(`sword-${pose}.jpg`),quality:96});
  }
  await page.goto('/?preview=a01&art=props',{waitUntil:'networkidle'});
  await expect(canvas).toHaveAttribute('data-action','idle');
  await page.getByRole('button',{name:'人物近景'}).click();
  await page.keyboard.down('KeyD');
  await expect(canvas).toHaveAttribute('data-action','walk');
  await page.keyboard.up('KeyD');
  await expect(canvas).toHaveAttribute('data-action','idle');
  await page.keyboard.press('KeyJ');
  await expect(canvas).toHaveAttribute('data-action','attack');
  await expect(canvas).toHaveAttribute('data-action','idle');
  await page.getByRole('button',{name:'恢复全景'}).click();
  await expect(page.getByRole('button',{name:'人物近景'})).toBeVisible();
});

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

test('V02 双人分处明暗独立受光，交换站位后互不串扰', async ({page}, info) => {
  await page.setViewportSize({width:1920, height:1080});
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  // 1. 静态定点截一张 V02 对照图（甲在门洞暗处 capture=4，乙在青石街日照区）
  await page.goto('/?preview=a01&art=props&v02=1&capture=4', {waitUntil:'networkidle'});
  const canvas = page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-art','props');
  await expect(canvas).toHaveAttribute('data-light-a', /.+/);
  const capLightA = Number(await canvas.getAttribute('data-light-a'));
  const capLightB = Number(await canvas.getAttribute('data-light-b'));
  expect(capLightB).toBeGreaterThan(capLightA + 0.15);
  await page.screenshot({path:info.outputPath('v02-shade-vs-sun.jpg'),quality:94});

  // 2. 交互模式：确认初始甲暗乙亮，点击「交换甲乙」后甲变亮、乙变暗
  await page.goto('/?preview=a01&art=props&v02=1', {waitUntil:'networkidle'});
  await expect.poll(async () => Number(await canvas.getAttribute('data-light-b')) - Number(await canvas.getAttribute('data-light-a'))).toBeGreaterThan(0.15);
  await page.getByRole('button',{name:'交换甲乙'}).click();
  await expect.poll(async () => Number(await canvas.getAttribute('data-light-a')) - Number(await canvas.getAttribute('data-light-b'))).toBeGreaterThan(0.15);
  await page.screenshot({path:info.outputPath('v02-swapped.jpg'),quality:94});

  expect(errors).toEqual([]);
});

test('独立地图编辑器 P1 打开 A01、核对协作约定对表并通过双端同源导出校验', async ({page}, info) => {
  await page.setViewportSize({width:1440, height:900});
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  await page.goto('/?editor=map', {waitUntil:'networkidle'});
  await expect(page.getByRole('heading', {name:'地图编辑器 P1'})).toBeVisible();
  await expect(page.getByTestId('collab-summary')).toContainText('门洞双向通过：通过 · 墙体拒绝：通过');
  await expect(page.getByTestId('collab-summary')).toContainText('A01 往返闭环：通过');
  await page.getByRole('button', {name:'运行校验并生成双端导出'}).click();
  await expect(page.getByTestId('export-ok')).toBeVisible();
  await page.screenshot({path:info.outputPath('map-editor-p1.jpg'),quality:92});

  expect(errors).toEqual([]);
});

test('大世界 1024 分块流式加载、动态氛围昼夜灯笼、四档画质与跨区 LRU 回收', async ({page}, info) => {
  await page.setViewportSize({width:1280, height:720});
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  await page.goto('/?preview=world', {waitUntil:'networkidle'});
  const canvas = page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-active-chunk', 'c0_r0');
  await expect(canvas).toHaveAttribute('data-nav-version', /^A01-props-r4-[0-9a-f]{8}$/);
  await expect(canvas).toHaveAttribute('data-a01-art', 'v2');
  await expect(canvas).toHaveAttribute('data-hero', 'qingshan-v5', {timeout: 15000});

  // 初始只按视口流式缓存，不一次性加载全部 12 块，并验证两套正式武侠端游 HUD 样例切换
  const initialCached = Number(await canvas.getAttribute('data-cached-chunks'));
  expect(initialCached).toBeGreaterThan(0);
  expect(initialCached).toBeLessThan(12);
  await expect(page.getByTestId('wuxia-hud-root')).toHaveAttribute('data-hud-theme', 'ebony-bronze');
  await page.screenshot({path:info.outputPath('world-a01-integrated.jpg'),quality:92});

  // 切换至方案 B「素笺墨铜」并截图对照
  await page.getByTestId('wh-theme-switch').click();
  await expect(page.getByTestId('wuxia-hud-root')).toHaveAttribute('data-hud-theme', 'ink-vellum');
  await page.waitForTimeout(180);
  await page.screenshot({path:info.outputPath('world-hud-ink-vellum.jpg'),quality:92});
  await page.getByTestId('wh-theme-switch').click();
  await expect(page.getByTestId('wuxia-hud-root')).toHaveAttribute('data-hud-theme', 'ebony-bronze');

  // 展开顶部「联调工具」折叠抽屉执行时辰、四档画质、风场与 50 人压测验收
  await page.getByTestId('wh-dev-drawer-toggle').click();

  // 切换至夜灯时辰，验证城门灯笼暖光与时辰属性切换
  await page.getByRole('button', {name:'夜灯'}).click();
  await expect(canvas).toHaveAttribute('data-time-of-day', 'night');
  await page.waitForTimeout(700);
  await page.screenshot({path:info.outputPath('world-night-lanterns.jpg'),quality:92});

  // 验证四档画质切换（流畅 -> 高清）与风动模式切换（阵风 -> 暂停风 -> 无风 -> 阵风）
  await page.getByRole('button', {name:'流畅'}).click();
  await expect(canvas).toHaveAttribute('data-quality', 'low');
  await page.getByRole('button', {name:'高清'}).click();
  await expect(canvas).toHaveAttribute('data-quality', 'high');
  await page.getByRole('button', {name:'暂停风'}).click();
  await expect(canvas).toHaveAttribute('data-wind-mode', 'paused');
  await page.getByRole('button', {name:'无风'}).click();
  await expect(canvas).toHaveAttribute('data-wind-mode', 'off');
  await page.getByRole('button', {name:'阵风'}).click();
  await expect(canvas).toHaveAttribute('data-wind-mode', 'gust');

  // 验证古风小地图存在与 50 人同屏压测一键切换
  await expect(page.getByLabel('大世界小地图')).toBeVisible();
  await page.getByRole('button', {name:'压测 50 人'}).click();
  await expect(canvas).toHaveAttribute('data-actor-count', '50');
  await page.screenshot({path:info.outputPath('world-50-actors.jpg'),quality:90});
  await page.getByRole('button', {name:'退出 50 人压测'}).click();
  await expect(canvas).toHaveAttribute('data-actor-count', '7');

  // 切至 B00 城外官道实拍茶棚、古道石碑、车辙官道与正式端游 HUD
  await page.getByRole('button', {name:'白昼'}).click();
  await page.getByRole('button', {name:'城外官道 (c2_r0)'}).click();
  await expect(canvas).toHaveAttribute('data-active-chunk', 'c2_r0');
  await page.getByTestId('wh-dev-drawer-toggle').click();
  await page.waitForTimeout(300);
  await page.screenshot({path:info.outputPath('world-b00-road.jpg'),quality:92});

  // 切至 B01 竹溪石桥，实拍正式端游 HUD 下的 B01 写实石桥
  await page.getByTestId('wh-dev-drawer-toggle').click();
  await page.getByRole('button', {name:'竹溪石桥 (c1_r1)'}).click();
  await expect(canvas).toHaveAttribute('data-active-chunk', 'c1_r1');
  await page.getByTestId('wh-dev-drawer-toggle').click();
  await page.waitForTimeout(350);
  await page.screenshot({path:info.outputPath('world-b01-bridge.jpg'),quality:92});

  // 切至 B01 南桥遇敌点，收起抽屉并用正式底部武学快捷栏释放突进斩 + 流云三式击退山贼
  await page.getByTestId('wh-dev-drawer-toggle').click();
  await page.getByRole('button', {name:'南桥遇敌 (B01)'}).click();
  await page.getByTestId('wh-dev-drawer-toggle').click();
  await page.waitForTimeout(250);
  await page.getByTestId('wh-slot-dash').click();
  await page.waitForTimeout(150);
  await page.getByTestId('wh-slot-combo').click();
  await page.waitForTimeout(150);
  await page.getByTestId('wh-slot-combo').click();
  await expect.poll(async () => Number(await canvas.getAttribute('data-kills'))).toBeGreaterThanOrEqual(1);
  await page.screenshot({path:info.outputPath('world-b01-combat.jpg'),quality:92});

  // 跨区切到远郊 c3_r2，验证活跃块切换且触发 LRU 淘汰释放远端旧块
  await page.getByTestId('wh-dev-drawer-toggle').click();
  await page.getByRole('button', {name:'远郊练级 (c3_r2)'}).click();
  await page.getByTestId('wh-dev-drawer-toggle').click();
  await expect(canvas).toHaveAttribute('data-active-chunk', 'c3_r2');
  await expect.poll(async () => Number(await canvas.getAttribute('data-evicted-chunks'))).toBeGreaterThan(0);
  await page.screenshot({path:info.outputPath('world-chunk-streaming.jpg'),quality:92});

  expect(errors).toEqual([]);
});

test('青衫剑客 V5 + 古城门 V2 + V02 双人明暗合流验证', async ({page}, info) => {
  await page.setViewportSize({width:1280, height:720});
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  await page.goto('/?preview=a01&art=props&hero=qingshan&rev=v5&v02=1', {waitUntil:'networkidle'});
  const canvas = page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-revision', 'v5');
  await expect(canvas).toHaveAttribute('data-action', 'idle', {timeout: 15000});
  await expect(canvas).toHaveAttribute('data-light-a', /.+/);
  await expect(canvas).toHaveAttribute('data-light-b', /.+/);
  await page.screenshot({path:info.outputPath('v02-qingshan-v5-court-v2.jpg'),quality:92});

  expect(errors).toEqual([]);
});
