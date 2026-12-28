const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const config = require('./core.json');
const repo = path.resolve(__dirname,'../..');
const kit = path.join(repo,'tools/map-pipeline');
const atlas = require(path.join(kit,'recipes/city-atlas.json'));
const contract = require(path.join(kit,'world-contract.json'));
const output = path.join(__dirname,'../Assets/WuxiaGame/Art/Resources/Local/City');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

module.exports = async function city(root,sharp) {
  fs.mkdirSync(output,{recursive:true});
  const hash=createHash('sha256');
  for(const dir of ['kit','recipes/buildings']) for(const file of fs.readdirSync(path.join(kit,dir)).sort())
    if(/\.(py|json)$/.test(file)) hash.update(fs.readFileSync(path.join(kit,dir,file)));
  const script=path.join(__dirname,'export-kit.py');
  hash.update(fs.readFileSync(script));
  const origin=atlas.regions.find(x=>x.code==='A03').atlasCenterWorldM;
  const blocks=[],bridges=[],areas=[];
  const roads=[], banks=[];
  for(const [code,name] of Object.entries(config.areas)) {
    const region=atlas.regions.find(x=>x.code===code);
    const meta=read(path.join(repo,region.publishDir,'region.meta.json'));
    hash.update(JSON.stringify(meta)).update(fs.readFileSync(path.join(kit,'recipes',region.recipe)));
    const [x,z]=region.atlasCenterWorldM.map((v,i)=>v-origin[i]);
    const ground=read(path.join(kit,'recipes',region.recipe)).ground;
    for(const {center:[u,v],size:[w,h],rotDeg=0} of ground.streetStrips)
      roads.push(`<rect transform="translate(${x+u} ${z+v}) rotate(${rotDeg})" x="${-w/2}" y="${-h/2}" width="${w}" height="${h}" rx="0.5"/>`);
    for(const {center:[u,v],size:[w,h],rotDeg=0} of ground.terrainZones||[])
      banks.push(`<ellipse transform="translate(${x+u} ${z+v}) rotate(${rotDeg})" rx="${w/2}" ry="${h/2}"/>`);
    const instances=[...meta.buildings,...meta.features].map(f=>{
      const key=f.recipe||f.kind;
      if(config.bridges[key]) bridges.push({...config.bridges[key],x:x+f.pos[0],z:z+f.pos[1]});
      const b=f.eaveBounds;
      return {key,id:f.instanceId,x:f.pos[0],z:f.pos[1],yaw:-f.rotDeg,
        box:b?[b.minX,b.minY,b.maxX,b.maxY,f.totalHeightM]:[]};
    });
    for(const [x,z] of config.groves[code]) instances.push({key:'bamboo_grove',x,z,yaw:0});
    for(const b of meta.blocks) {
      if(b.id.includes(':rail_')) continue; // 廊桥旧栏杆横断入口，统一按通行矩形生成两侧栏杆。
      const xs=b.points.map(p=>p[0]), zs=b.points.map(p=>p[1]);
      blocks.push({left:x+Math.min(...xs),right:x+Math.max(...xs),south:z+Math.min(...zs),north:z+Math.max(...zs)});
    }
    const lamps=meta.atmosphereZones.filter(a=>a.kind==='lantern').map(a=>{
      const key=instances.find(i=>i.id===a.sourceInstanceId).key;
      const [height,range,power,color]=config.lights[key];
      return {key,x:a.x,z:a.y,height,range,power,color,shadow:key==='archway_paifang'||key==='city_gate_fortress'||(key==='tiejiangpu_forge'&&a.x< -10)};
    });
    areas.push({name,code,x,z,instances,lamps});
  }
  if(areas.flatMap(a=>a.lamps).length!==36||bridges.length!==2) throw Error('灯位或桥梁有变');
  const digest=hash.digest('hex');
  const stamp=path.join(output,'stamp.txt');
  if(!fs.existsSync(stamp)||fs.readFileSync(stamp,'utf8')!==digest||areas.some(a=>a.instances.some(i=>!fs.existsSync(path.join(output,i.key+'.bytes'))))) {
    const result=spawnSync(process.env.BLENDER_EXE || 'blender',['-b','--factory-startup','--python-exit-code','1','-P',script],
      {stdio:'inherit',env:{...process.env,LEGENDARY_ASSETS_ROOT:root,PYTHONDONTWRITEBYTECODE:'1'}});
    if(result.status!==0) throw Error('Blender 套件导出失败');
    fs.writeFileSync(stamp,digest);
  }
  const library=path.join(root,'environments/polyhaven');
  const registry=read(path.join(library,'registry.json'));
  for(const [slot,id] of config.textures.entries()) {
    const maps=registry.textures[id].maps;
    for(const channel of ['diffuse','normal','roughness']) {
      const file=path.join(library,maps[channel].relativePath);
      const target=path.join(output,`${channel}${slot}.png`);
      if(!fs.existsSync(target)||fs.statSync(target).mtimeMs<fs.statSync(file).mtimeMs)
        await sharp(file).resize(1024,1024).png({bitdepth:8}).toFile(target);
    }
  }
  const waterways=config.waterways.map(w=>({nodes:w.path.map(([x,z,r])=>({x,z,r}))}));
  // 分段线性岸线的极值必在重叠区间的端点，连同石岸宽度一起检查。
  for(const {nodes} of waterways) for(let i=1;i<nodes.length;i++) {
    const a=nodes[i-1], b=nodes[i];
    if(b.x<=a.x) throw Error('河道控制点必须自西向东排列');
    for(const box of blocks) {
      const lo=Math.max(a.x,box.left), hi=Math.min(b.x,box.right);
      if(lo>hi) continue;
      const edge=(x,side)=>a.z+side*(a.r+.24)+(x-a.x)/(b.x-a.x)*(b.z-a.z+side*(b.r-a.r));
      if(Math.min(edge(lo,-1),edge(hi,-1))<box.north && Math.max(edge(lo,1),edge(hi,1))>box.south)
        throw Error('河岸与建筑重叠：'+JSON.stringify(box));
    }
  }
  const data={left:-49,right:40,south:-63,north:24,areas,blocks,bridges,waterways,...atlas.globalWater,...contract.camera,aim:0.8};
  // 统一世界坐标烘一张道路权重图，避免分区接缝和共面闪烁。
  const pads=blocks.map(b=>`<rect x="${b.left-1}" y="${b.south-1}" width="${b.right-b.left+2}" height="${b.north-b.south+2}"/>`);
  const mask=`<svg width="2048" height="2048" viewBox="${data.left} ${-data.north} ${data.right-data.left} ${data.north-data.south}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
    <g transform="scale(1 -1)"><g fill="#333">${banks.join('')}</g><g fill="#ccc">${pads.join('')}</g>
    <g fill="white" stroke="#aaa" stroke-width=".28">${roads.join('')}</g></g></svg>`;
  await sharp(Buffer.from(mask)).flatten({background:'#555'}).png().toFile(path.join(output,'roads.png'));
  fs.writeFileSync(path.join(output,'city.json'),JSON.stringify(data));
};
