import {test,expect} from '@playwright/test';

test('双骨架同相位换人、单独暂停、换招与轨迹',async({page},info)=>{
  const record=process.env.SWORD_FRAMES==='1';
  if(record)test.setTimeout(240000);
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/?preview=asset-lab&focus=motion');
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  const left=page.getByLabel('旧版剑客相位'),right=page.getByLabel('青衫剑客相位');
  await expect(page.getByText(/thrust-loop/)).toHaveCount(2);
  await left.fill('0.5');await expect(right).toHaveValue('0.5');
  await click('青衫剑客');await expect(right).toHaveValue('0.5');
  await click('旧版剑客');await expect(left).toHaveValue('0.5');await click('并排');
  await click('同步相位');await page.getByLabel('青衫剑客速度').selectOption('0.5');
  await page.getByRole('article',{name:'青衫剑客'}).getByRole('button',{name:'播放'}).click();
  await expect(right).not.toHaveValue('0.5');await expect(left).toHaveValue('0.5');
  await click('同步相位');await expect(right).toHaveValue('0.5');
  for(const [name,id,view] of [['踏步直刺','thrust','侧面'],['转髋斩击','slash','斜视 45°']]){
    await click(name);await click(view);
    await expect(page.locator('canvas')).toHaveAttribute('data-action',id);
    await expect(page.getByText(new RegExp(id+'-loop'))).toHaveCount(2);
    for(const i of record?Array.from({length:51},(_,i)=>i):[0,16,25]){
      const p=String(+(i/51).toFixed(4));await left.fill(p);await expect(right).toHaveValue(p);
      await page.screenshot({path:info.outputPath(`${id}-${String(i).padStart(2,'0')}.jpg`),quality:94,
        style:'.motion-clock {visibility:hidden}',clip:{x:0,y:0,width:1920,height:1008}});
    }
  }
  await click('剑尖轨迹');await click('脚底接触');await click('正面');
  await page.screenshot({path:info.outputPath('trace.jpg'),quality:92});
  await click('游戏视距');await expect(page.locator('canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('单侧适配片段损坏，只回退该角色该招',async({page})=>{
  await page.route('**/jian-r1/legacy-thrust.json',r=>r.fulfill({json:{}}));
  await page.goto('/?preview=asset-lab&focus=motion');
  await expect(page.getByRole('alert')).toContainText('已回退内置横斩');
  await expect(page.getByText(/thrust-loop/)).toHaveCount(1);
  await page.getByRole('button',{name:'转髋斩击'}).click();
  await expect(page.getByText(/slash-loop/)).toHaveCount(2);
});
