// 使用现有 Web 工程的 Playwright 依赖，Chrome 新上下文禁用缓存。
const {chromium}=require(require.resolve('@playwright/test',{paths:[__dirname+'/../game-web-client']}));
const fs=require('node:fs'), path=require('node:path');
const {srv,base}=require('./serve-webgl.cjs');
const folder=path.resolve(process.argv[2]||'Builds/Proof');
fs.mkdirSync(folder,{recursive:true});

async function capture(browser,tour) {
  const page=await browser.newPage({viewport:{width:1400,height:920}});
  const origin='http://127.0.0.1:'+srv.address().port;
  const errors=[],urls=new Map(),entries=[];
  page.on('console',m=>console.log(m.type(),m.text().slice(0,400)));
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',res=>{if(res.status()>=400) errors.push(res.url());});
  page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
  cdp.on('Network.requestWillBeSent',e=>urls.set(e.requestId,e.request.url));
  cdp.on('Network.loadingFinished',e=>{
    const url=urls.get(e.requestId);
    if(!url?.startsWith(origin+'/')) return;
    const name=new URL(url).pathname,local=path.join(base,name);
    const size=fs.statSync(fs.existsSync(local+'.gz')?local+'.gz':local).size;
    entries.push({name,size,transfer:e.encodedDataLength});
    console.log('NET',name,size,e.encodedDataLength);
  });
  const wait=text=>page.waitForEvent('console',{predicate:m=>m.text().includes(text),timeout:60000});
  const ready=wait('READY A03');
  const crowd=tour?null:wait('CROWD count=16');
  const ferry=process.argv.includes('--qingxi');
  await page.goto(origin+'/index.html'+(ferry?'?qingxiQA':tour?'?districtQA':''));
  await ready;
  const bytes=entries.reduce((n,e)=>n+e.transfer,0);
  console.log('INITIAL',entries.reduce((n,e)=>n+e.size,0),bytes);
  if(bytes>20000000||entries.filter(e=>e.name.endsWith('.bundle')).length!==2) throw Error('首屏分包异常');
  fs.writeFileSync(path.join(folder,tour?'qa-initial.json':'initial.json'),JSON.stringify(entries,null,2));
  const canvas=page.locator('canvas').first();
  await canvas.focus();
  if(!await canvas.evaluate(c=>!!c.getContext('webgl2'))) throw Error('WebGL 2 未就绪');
  const snap=id=>canvas.screenshot({path:path.join(folder,'web-'+id+'.png')});
  if(tour) {
    for(const area of require('./Assets/WuxiaGame/Art/Local/City/city.json').areas) {
      await wait(`DISTRICT ${area.code} ${area.name}`);
      await snap(area.code);
    }
  } else {
    // 等待路人完成装备，避免其 EQUIP 日志被误判为玩家换装成功。
    await crowd;
    await snap('spawn');
    if(ferry) {
      if(entries.some(e=>e.name.includes('remote_qingxi'))) throw Error('清溪包提前加载');
      const offset=entries.length;
      for(let i=0;i<3;i++) {
        const loaded=wait('READY QINGXI');
        await page.keyboard.press('F8',{delay:170});
        await loaded;
        await page.waitForTimeout(1100);
        await snap('qingxi'+i);
        if(!i) {
          const remote=entries.slice(offset).filter(e=>e.name.includes('remote_qingxi'));
          if(!remote.length) throw Error('清溪远端请求缺失');
          console.log('QINGXI_BYTES',remote.reduce((n,e)=>n+e.size,0),remote.reduce((n,e)=>n+e.transfer,0));
          fs.writeFileSync(path.join(folder,'qingxi.json'),JSON.stringify(entries.slice(offset),null,2));
        }
        const returned=wait('CROWD count=16');
        await page.keyboard.press('F8',{delay:170});
        await returned;
        await page.waitForTimeout(500);
      }
      await snap('return');
      await page.close();
      if(errors.length) throw Error(errors.join('\n'));
      return;
    }
    const unlocked=wait('AUDIO unlocked');
    await page.keyboard.press('r',{delay:200});
    await unlocked;
    for(const i of [2,3,4,1,2]) {
      const eq=wait('EQUIP '+(i-1)+' ');
      await page.keyboard.press('F'+i,{delay:150});
      await eq;
      await page.waitForTimeout(300);
      await snap('F'+i);
    }
    if(entries.filter(e=>e.name.includes('/actor/hero_')).length!==3) throw Error('换装请求数异常');
    const moved=wait('CHUNK A02');
    // 自由镜头初始朝东，先沿街向东对准廊桥，再右移向南过桥。
    await page.keyboard.down('w');
    await page.waitForTimeout(1550);
    await page.keyboard.up('w');
    await page.keyboard.down('d');
    await page.waitForTimeout(5100);
    await page.keyboard.up('d');
    await moved;
    if(!entries.some(e=>e.name.includes('lakeheart_pavilion'))) throw Error('缺少湖心亭远端包');
    await snap('street');
    const audio=wait('AUDIO counts=');
    await page.keyboard.press('j',{delay:180});
    await page.waitForTimeout(480);
    await page.keyboard.press('j',{delay:180});
    await page.waitForTimeout(480);
    await page.keyboard.press('j',{delay:180});
    await snap('cloud');
    await audio;
  }
  await page.close();
  if(errors.length) throw Error(errors.join('\n'));
}

srv.listen(0,'127.0.0.1',async()=>{
  let browser;
  try {
    browser=await chromium.launch({channel:'chrome',headless:true});
    await capture(browser,false);
    if(!process.argv.includes('--qingxi')) await capture(browser,true);
  } finally { await browser?.close(); srv.close(); }
});
