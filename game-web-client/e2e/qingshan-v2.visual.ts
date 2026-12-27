import { expect, test } from '@playwright/test';

test('V2 工作台：同帧对照、握剑近景、模型切换',async({page},info)=>{
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/?preview=asset-lab&rev=v2');
  const canvas=page.locator('canvas');
  const button=(name:string)=>page.getByRole('button',{name}).click();
  const shot=async(label:string)=>{
    await expect(page.getByText(/FPS/)).toBeVisible();
    await page.screenshot({path:info.outputPath(`${label}.jpg`),quality:94});
  };
  await expect(canvas).toHaveAttribute('data-revision','v2');
  await button('暂停');
  await page.getByLabel('时间轴').press('Home');
  await shot('lab-v2');
  await button('V1');
  await expect(canvas).toHaveAttribute('data-revision','v1');
  await shot('lab-v1');
  await button('握剑近景');await button('下一帧');
  const frame=await page.locator('output').innerText();
  await shot('hand-v1');
  await button('V2');
  await expect(canvas).toHaveAttribute('data-revision','v2');
  await expect(page.locator('output')).toHaveText(frame);
  await shot('hand-v2');
  await button('减面前');await expect(canvas).toHaveAttribute('data-variant','detail');
  await button('斜视 45°');await button('奔跑');
  await expect(canvas).toHaveAttribute('data-action','Run');
  await shot('run-v2');
  await button('骨骼');await button('线框');
  await expect(canvas).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('V2 古城门：原机位、局部遮挡、演武和走跑',async({page},info)=>{
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  const canvas=page.locator('canvas');
  const target='/?preview=a01&art=props&hero=qingshan';
  for(const width of [1920,2560]){
    await page.setViewportSize({width,height:width*9/16});
    for(const rev of ['v1','v2']){
      for(const pose of width===1920?['','&pose=slash']:['']){
        await page.goto(`${target}&rev=${rev}&capture=0${pose}`);
        await expect(canvas).toHaveAttribute('data-art','props');
        await expect(canvas).toHaveAttribute('data-revision',rev);
        expect(Number(await canvas.getAttribute('data-height-ratio'))).toBeCloseTo(pose ? .4 : .1,4);
        await page.screenshot({path:info.outputPath(`${pose?'slash':'court'}-${rev}-${width}.jpg`),quality:95});
      }
    }
  }
  await page.setViewportSize({width:1920,height:1080});
  for(const stop of [3,4]){
    await page.goto(`${target}&rev=v2&capture=${stop}`);
    await expect(canvas).toHaveAttribute('data-art','props');
    await page.screenshot({path:info.outputPath(`near-${stop}.jpg`),quality:94});
  }
  await page.goto(`${target}&rev=v2`);
  const action=(a:string)=>expect(canvas).toHaveAttribute('data-action',a,{timeout:8000});
  await action('idle');
  // 可选的评审实录只在显式启用时延长动作停留，日常回归不依赖视频编码器。
  const record=process.env.COURT_RECORD==='1';
  if(record){
    await page.screencast.start({path:info.outputPath('court-v2.mp4'),size:{width:1920,height:1080},fps:25});
    await page.waitForTimeout(1000);
  }
  await page.keyboard.down('d');await action('walk');
  if(record) await page.waitForTimeout(1250);
  await page.keyboard.down('Shift');await action('run');
  if(record) await page.waitForTimeout(650);
  await page.keyboard.up('Shift');await action('walk');await page.keyboard.up('d');await action('idle');
  if(record){
    await page.keyboard.down('s');await page.waitForTimeout(560);await page.keyboard.up('s');
    await page.getByRole('button',{name:'人物近景'}).click();
    await page.waitForTimeout(800);
  }
  await page.keyboard.press('f');await action('draw');await action('idle');
  if(record) await page.waitForTimeout(650);
  await page.keyboard.press('j');await action('attack');await action('idle');
  if(record) await page.waitForTimeout(500);
  await page.keyboard.press('f');await action('sheathe');await action('idle');
  if(record){
    await page.getByRole('button',{name:'恢复全景'}).click();
    await page.getByRole('button',{name:'青石街'}).click();
    await action('walk'); await action('idle');
    await page.waitForTimeout(600);
    await page.screencast.stop();
  }
  expect(errors).toEqual([]);
});
