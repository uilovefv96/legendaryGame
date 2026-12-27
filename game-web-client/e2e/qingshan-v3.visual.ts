import { expect, test } from '@playwright/test';

test('V3 局部复审：同帧换版、两档头部、握剑与古城门实装',async({page},info)=>{
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  const canvas=page.locator('canvas');
  const click=(name:string)=>page.getByRole('button',{name}).click();
  const timeline=page.getByLabel('时间轴');
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/?preview=asset-lab&rev=v3&focus=face');
  await expect(canvas).toHaveAttribute('data-revision','v3');
  await expect(timeline).toHaveValue('0');
  const shot=async(name:string,w=800,h=900)=>{
    await page.screenshot({path:info.outputPath(`${name}.jpg`),quality:95,
      clip:{x:801-w/2,y:510-h/2,width:w,height:h}});
  };
  const pair=async(name:string,w?:number,h?:number)=>{
    const phase=await timeline.inputValue();
    for(const rev of ['v2','v3']){
      await click(rev.toUpperCase());
      await expect(canvas).toHaveAttribute('data-revision',rev);
      await expect(timeline).toHaveValue(phase);
      await shot(`${name}-${rev}`,w,h);
    }
  };
  await pair('face');
  await click('减面前');await expect(canvas).toHaveAttribute('data-variant','detail');
  await shot('face-detail');
  await click('斜侧');await shot('turn');
  await click('灰模');await shot('clay');
  await click('线框');await shot('wire');
  await click('线框');await click('灰模');await click('侧脸');await shot('profile');
  await page.getByRole('button',{name:/^游戏 ·/}).click();
  await expect(canvas).toHaveAttribute('data-variant','hero');
  await click('跟手');await pair('grip',900,800);
  await click('持剑');await pair('relax',900,800);await click('持剑');
  await click('奔跑');await expect(canvas).toHaveAttribute('data-action','Run');
  await pair('run',900,800);
  await click('横斩');await expect(canvas).toHaveAttribute('data-action','Attack');
  await timeline.fill('0.58');await pair('cut',900,800);
  await click('待机');await click('斜视 45°');await pair('angle',1120,920);
  await click('游戏视距');await pair('distance',620,400);
  await expect(canvas).toHaveCount(1);
  for(const width of [1920,2560]){
    await page.setViewportSize({width,height:width*9/16});
    await page.goto('/?preview=a01&art=props&hero=qingshan&rev=v3&capture=0&pose=slash');
    await expect(canvas).toHaveAttribute('data-art','props');
    await expect(canvas).toHaveAttribute('data-revision','v3');
    await page.screenshot({path:info.outputPath(`court-${width}.jpg`),quality:94});
  }
  expect(errors).toEqual([]);
});
