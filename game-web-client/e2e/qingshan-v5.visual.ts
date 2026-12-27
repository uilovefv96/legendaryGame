import { expect, test } from '@playwright/test';

test('V5 工作台后垂剑、古城门走跑收步及跑后出剑',async({page},info)=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
  await page.setViewportSize({width:1920,height:1080});
  const canvas=page.locator('canvas');
  const action=(name:string)=>expect(canvas).toHaveAttribute('data-action',name,{timeout:8000});
  const click=(name:string)=>page.getByRole('button',{name}).click();
  await page.goto('/?preview=asset-lab&rev=v5&focus=run');
  await action('Run');await click('暂停');
  await page.getByLabel('时间轴').fill('0.694');
  for(const rev of ['v4','v5']){
    await click(rev.toUpperCase());await expect(canvas).toHaveAttribute('data-revision',rev);
    await expect(page.getByLabel('时间轴')).toHaveValue('0.694');
    await page.screenshot({path:info.outputPath(`${rev}-run.jpg`),quality:94});
  }
  await click('减面前');await expect(canvas).toHaveAttribute('data-variant','detail');
  await page.getByRole('link',{name:/进入古城门/}).click();
  await expect(canvas).toHaveAttribute('data-revision','v5');await action('idle');
  await click('人物近景');
  const record=process.env.COURT_RECORD==='1';
  const hold=async(ms:number)=>{if(record)await page.waitForTimeout(ms)};
  if(record)await page.screencast.start({path:info.outputPath('court-v5.mp4'),size:{width:1920,height:1080},fps:30});
  const key=page.keyboard;
  await hold(400);await key.press('f');await action('draw');await action('idle');await hold(300);
  await key.down('d');await action('walk');await hold(750);
  await key.down('Shift');await action('run');await hold(900);
  await key.up('Shift');await action('walk');await hold(520);
  await key.up('d');await action('idle');await hold(600);
  await key.down('Shift');await key.down('a');await action('run');await hold(900);
  await key.up('a');await key.up('Shift');await action('idle');await hold(700);
  await key.down('Shift');await key.down('d');await action('run');await hold(950);
  await key.press('j');await action('attack');await key.up('d');await key.up('Shift');
  await action('idle');await hold(500);
  await key.press('f');await action('sheathe');await action('idle');await hold(350);
  if(record)await page.screencast.stop();
  expect(errors).toEqual([]);
});
