const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const config = require('./core.json');
const repo = path.resolve(__dirname,'../..');
const kit = path.join(repo,'tools/map-pipeline');
const atlas = require(path.join(kit,'recipes/city-atlas.json'));
const contract = require(path.join(kit,'world-contract.json'));
const output = path.join(__dirname,'../Assets/WuxiaGame/Art/Local/City');

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

module.exports = async function city(root,sharp) {
  fs.mkdirSync(output,{recursive:true});
  const hash=createHash('sha256');
  for(const dir of ['kit','recipes/buildings']) for(const file of fs.readdirSync(path.join(kit,dir)).sort())
    if(/\.(py|json)$/.test(file)) hash.update(fs.readFileSync(path.join(kit,dir,file)));
  const script=path.join(__dirname,'export-kit.py');
  hash.update(fs.readFileSync(script));
  const origin=atlas.regions.find(x=>x.code==='A03').atlasCenterWorldM;
  const templates=new Map();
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
    const instances=[...meta.buildings,...meta.features].filter(f=>code!=='A05'||f.kind!=='arch_bridge').map(f=>{
      const key=f.recipe||f.kind;
      if(!templates.has(key)) templates.set(key,{...f,
        blocks:meta.blocks.filter(b=>b.sourceInstanceId===f.instanceId),
        lamps:meta.atmosphereZones.filter(a=>a.kind==='lantern'&&a.sourceInstanceId===f.instanceId)});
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
    if(code==='A05'||code==='A06') lamps.find(l=>l.key===(code==='A05'?'qianzhuang_bank':'kezhan_inn')).shadow=true;
    areas.push({name,code,x,z,instances,lamps});
  }
  expand(templates,areas,blocks,bridges,roads);
  if(areas.length!==12||areas.flatMap(a=>a.lamps).length!==101||bridges.length!==8) throw Error('灯位或桥梁有变');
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
  const roofs=[...new Set(areas.flatMap(a=>a.instances.map(i=>i.key)))]
    .filter(key=>!['ancient_tree','bamboo_grove','arch_bridge','stone_well','plaza_monument'].includes(key))
    .map(key=>require('./roof.cjs')(key,fs.readFileSync(path.join(output,key+'.bytes')))).filter(Boolean);
  const data={...config.bounds,roofs,areas,blocks,bridges,waterways,...atlas.globalWater,...contract.camera,aim:0.8};
  // 统一世界坐标烘一张道路权重图，避免分区接缝和共面闪烁。
  const pads=blocks.map(b=>`<rect x="${b.left-1}" y="${b.south-1}" width="${b.right-b.left+2}" height="${b.north-b.south+2}"/>`);
  const mask=`<svg width="2048" height="2048" viewBox="${data.left} ${-data.north} ${data.right-data.left} ${data.north-data.south}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
    <g transform="scale(1 -1)"><g fill="#333">${banks.join('')}</g><g fill="#ccc">${pads.join('')}</g>
    <g fill="white" stroke="#aaa" stroke-width=".28">${roads.join('')}</g></g></svg>`;
  await sharp(Buffer.from(mask)).flatten({background:'#555'}).png().toFile(path.join(output,'roads.png'));
  fs.writeFileSync(path.join(output,'city.json'),JSON.stringify(data));
};
// 以原型枢轴同步变换阻挡、檐口和灯位，尺寸沿用内城元数据。
function expand(templates,areas,blocks,bridges,roads) {
  for(const [code,{name,grid:[col,row],pieces}] of Object.entries(config.outerAreas)) {
    const west=areas.find(a=>a.code==='A04'), south=areas.find(a=>a.code==='A01');
    const x=(1-col)*west.x+(row-1)*south.x,z=(1-col)*west.z+(row-1)*south.z;
    const instances=[],lamps=[];
    for(const [id,key,u,v,rot] of pieces) {
      const src=templates.get(key);
      const item={id,key,x:u,z:v,yaw:-rot};
      instances.push(item);
      if(key==='stone_well') {
        blocks.push({left:x+u-.8,right:x+u+.8,south:z+v-.8,north:z+v+.8});
        continue;
      }
      const angle=(rot-src.rotDeg)*Math.PI/180;
      const c=Math.round(Math.cos(angle)),s=Math.round(Math.sin(angle));
      const turn=([a,b])=>[u+c*(a-src.pos[0])-s*(b-src.pos[1]),v+s*(a-src.pos[0])+c*(b-src.pos[1])];
      const bounds=points=>{
        const p=points.map(turn), xs=p.map(t=>t[0]), zs=p.map(t=>t[1]);
        return [Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)];
      };
      const b=src.eaveBounds;
      item.box=[...bounds([[b.minX,b.minY],[b.maxX,b.maxY]]),src.totalHeightM];
      for(const block of src.blocks) {
        const [l,d,r,h]=bounds(block.points);
        blocks.push({left:x+l,right:x+r,south:z+d,north:z+h});
      }
      const [height,range,power,color]=config.lights[key]||[];
      for(const [i,a] of src.lamps.entries()) {
        const [lx,lz]=turn([a.x,a.y]);
        const shadow=['city_gate_fortress','archway_paifang'].includes(key)||
          (i===0&&(key==='qianzhuang_bank'||(code==='A11'&&key==='kezhan_inn')));
        lamps.push({key,x:lx,z:lz,height,range,power,color,shadow});
      }
    }
    for(const [x,z] of config.groves[code]) instances.push({key:'bamboo_grove',x,z,yaw:0});
    areas.push({name,code,x,z,instances,lamps});
    for(const angle of [0,90]) roads.push(`<rect transform="translate(${x} ${z}) rotate(${angle})" x="-16" y="-2" width="32" height="4" rx="2"/>`);
  }
  for(const [code,key,x,z,rot] of config.extraBridges) {
    const area=areas.find(a=>a.code===code);
    area.instances.push({key,x:x-area.x,z:z-area.z,yaw:-rot});
    bridges.push({...config.bridges[key],x,z});
  }
}
