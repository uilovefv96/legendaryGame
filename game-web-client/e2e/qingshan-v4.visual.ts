import { expect, test } from '@playwright/test';

test('V4 交领、脸型、持剑步态与古城门对照',async({page},info)=>{
  const sequence=process.env.QINGSHAN_FRAMES==='1';
  if(sequence)test.setTimeout(180_000);
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  const canvas=page.locator('canvas'),timeline=page.getByLabel('时间轴');
  const click=(name:string)=>page.getByRole('button',{name}).click();
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/?preview=asset-lab&rev=v4&focus=collar');
  await expect(canvas).toHaveAttribute('data-revision','v4');
  // 只隐藏工作台操作条，保留画布尺寸、材质、光照和正交投影。
  const shot=(name:string,width=960,height=1080)=>page.screenshot({path:info.outputPath(`${name}.jpg`),quality:95,
    style:'.asset-lab header,.asset-lab footer{visibility:hidden}',clip:{x:801-width/2,y:540-height/2,width,height}});
  for(const rev of ['v3','v4']){
    await click(rev.toUpperCase());
    await expect(canvas).toHaveAttribute('data-revision',rev);
    await click('待机');await expect(canvas).toHaveAttribute('data-action','Idle');
    await click('交领');await shot(`collar-${rev}`);
    await click('减面前');await expect(canvas).toHaveAttribute('data-variant','detail');
    await click('正脸');await shot(`face-${rev}`,800,920);
    await click('斜侧');await shot(`turn-${rev}`,800,920);
    await page.getByRole('button',{name:/^游戏 ·/}).click();
    await expect(canvas).toHaveAttribute('data-variant','hero');
    await click('行走');await expect(canvas).toHaveAttribute('data-action','Walk');
    for(const [view,id] of [['正面','front'],['侧身','side'],['斜视 45°','angle']]){
      await click(view);
      // 逐相位采集一个完整步态周期，去掉重复尾帧。慢放也使用真实插值姿态。
      for(const i of sequence?Array.from({length:56},(_,i)=>i):[14]){
        const phase=(i/56).toFixed(3);
        await timeline.fill(phase);
        expect(Number(await timeline.inputValue())).toBeCloseTo(+phase,3);
        await shot(`${id}-${rev}-${String(i).padStart(2,'0')}`);
      }
    }
  }
  await page.goto('/?preview=a01&art=props&hero=qingshan&rev=v4');
  await expect(canvas).toHaveAttribute('data-revision','v4');
  await expect(canvas).toHaveAttribute('data-action','idle');
  await page.keyboard.press('f');await expect(canvas).toHaveAttribute('data-action','draw');
  await expect(canvas).toHaveAttribute('data-action','idle');
  await page.keyboard.down('d');await expect(canvas).toHaveAttribute('data-action','walk');
  await page.keyboard.up('d');await expect(canvas).toHaveAttribute('data-action','idle');
  await page.screenshot({path:info.outputPath('court-v4.jpg'),quality:93});
  expect(errors).toEqual([]);
});
