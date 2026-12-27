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
  await page.route('**/jian-q1/v5-recoverB.json',r=>r.fulfill({json:{}}));
  await page.goto('/?preview=asset-lab&focus=motion');
  await expect(page.getByRole('alert')).toContainText('已回退内置横斩');
  await expect(page.getByText(/thrust-loop/)).toHaveCount(1);
  await page.getByRole('button',{name:'转髋斩击'}).click();
  await expect(page.getByText(/slash-loop/)).toHaveCount(2);
  await page.getByRole('button',{name:'Q2 · 突进二式'}).click();
  await expect(page.getByRole('alert')).toContainText('组合缺片');
  await expect(page.locator('canvas')).toHaveAttribute('data-action','dashB');
  await page.getByRole('button',{name:'Q2 · 突进一式'}).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Sword_Dash')).toBeVisible();
});

test('青衫连击原片、分段、突进收势、停手与接跑',async({page},info)=>{
  const record=process.env.UAL_FRAMES==='1';
  if(record)test.setTimeout(240000);
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/?preview=asset-lab&focus=motion&study=whole');
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  const bar=page.getByLabel('青衫剑客相位');
  await expect(page.getByText('Sword_Regular_Combo')).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(1);
  for(const [id,label,frames,view] of [
    ['whole','Q1 · 原片连击',90,'斜视 45°'],['chain','Q1 · 分段连击',89,'侧面'],
    ['dashA','Q2 · 突进一式',136,'侧面'],['dashB','Q2 · 突进二式',154,'斜视 45°'],
  ] as const){
    await click(label);await click(view);
    await expect(page.locator('canvas')).toHaveAttribute('data-action',id);
    for(const i of record?Array.from({length:frames},(_,i)=>i):[0,7,15,31,50,frames-1]){
      const p=String(+(i/frames).toFixed(4));await bar.fill(p);
      await expect(page.getByRole('button',{name:'播放',exact:true})).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await page.screenshot({path:info.outputPath(`${id}-${String(i).padStart(3,'0')}.jpg`),quality:94,
        style:'.motion-clock{visibility:hidden}'});
    }
    if(id.startsWith('dash'))await expect(page.getByText('剑随鞘')).toBeVisible();
  }
  await bar.fill('0.35');await click('停手');await expect(page.locator('.motion-title small span')).toHaveText('停手');
  await click('重新起势');await click('接垂剑跑');await expect(page.locator('.motion-title small span')).toHaveText('接垂剑跑');
  await click('握柄轴');await click('游戏视距');await click('踏步直刺');await expect(page.getByText(/thrust-loop/)).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('流云三式单招与整套复用、切换反馈、取消及重播',async({page},info)=>{
  const record=process.env.LIUYUN_FRAMES==='1';
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/?preview=asset-lab&focus=motion&study=liuyun');
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  const bar=page.getByLabel('青衫剑客相位'),segment=page.locator('.motion-title small span');
  await expect(segment).toHaveText('拂云');
  for(const [name,p] of [['拂云','0.15'],['穿林','0.45'],['回风','0.77']] as const){
    await bar.fill(p);await expect(segment).toHaveText(name);
    await click(name);await bar.fill('0.5');await expect(segment).toHaveText(name);
    await click('流云三式');
  }
  for(const [name,view,id] of [['素招','侧面','plain'],['命中','斜视 45°','hit'],['格挡','斜视 45°','block'],['挥空','斜视 45°','miss']] as const){
    await click(view);await click(name);
    await expect(page.getByRole('button',{name,exact:true})).toHaveAttribute('aria-pressed','true');
    const frames=record?Array.from({length:87},(_,i)=>i):[0,8,13,15,20,34,41,58,67,69,80,86];
    for(const i of frames){
      await bar.fill((i/87).toFixed(4));await expect(page.getByRole('button',{name:'播放',exact:true})).toBeVisible();
      await page.screenshot({path:info.outputPath(`${id}-${String(i).padStart(3,'0')}.jpg`),quality:94,style:'.motion-clock{visibility:hidden}'});
    }
  }
  await bar.fill('0.45');await click('停手');await expect(segment).toHaveText('停手');
  await click('重新起势');await expect(segment).toHaveText('拂云');
  await bar.fill('1');await click('接垂剑跑');await expect(segment).toHaveText('接垂剑跑');
  await click('Q1 · 原片连击');await expect(segment).toHaveText('Sword_Regular_Combo');
  await expect(page.getByRole('button',{name:'命中'})).toHaveCount(0);expect(errors).toEqual([]);
});
