const fs = require('node:fs');
const { join } = require('node:path');
const sharp = require(require.resolve('sharp', { paths: [__dirname, 'D:/develop/legendary-tools'] }));
const [, , root, rigs] = process.argv;
const source = join(root, 'work/tiandao-original-v1/converted');
const region = join(__dirname, '../game-web-client/visual-a01/regions/city-a03');
const meta = require(join(region, 'region.meta.json'));
const contract = require('../tools/map-pipeline/world-contract.json');
const dest = join(__dirname, 'Assets/WuxiaGame/Art/Resources/Local');

async function sync() {
  const { width, height, pxPerMeter, speed, aimHeight } = meta.projection;
  const size = contract.chunk.sizePx;
  if (meta.withMannequin || meta.contractSchema !== contract.schema || size !== meta.chunkGrid.chunkSize ||
      pxPerMeter !== contract.scale.pxPerMeter || meta.camera.eulerDeg.join() !== contract.camera.eulerDeg.join() ||
      meta.chunks.length * size * size !== width * height) throw Error('A03 与世界契约不一致');
  fs.mkdirSync(dest, { recursive: true });
  for (const [key, name] of [['snowScene', 'street'], ['scene', 'clear']]) {
    const tiles = [];
    for (const chunk of meta.chunks) {
      const input = join(region, chunk[key]);
      const info = await sharp(input).metadata();
      if (info.width !== size || info.height !== size) throw Error(input);
      tiles.push({ input, left: chunk.col * size, top: chunk.row * size });
    }
    await sharp({ create: { width, height, channels: 3, background: 'black' } })
      .composite(tiles).png().toFile(join(dest, name + '.png'));
  }
  for (const id of ['male', 'female']) {
    const prefix = join(source, `hero_tiandao_${id}_`);
    const out = join(dest, id);
    const rig = join(root, 'work/tiandao-original-v1/rigged', id + '.fbx');
    fs.copyFileSync(fs.existsSync(rig) ? rig : join(rigs, id + '.fbx'), out + '.fbx');
    for (const i of [0, 2]) fs.copyFileSync(prefix + i + '.png', out + i + '.png');
    // glTF 的 B 金属度、G 粗糙度转换为 URP 的 R 金属度、A 光滑度。
    const { data, info } = await sharp(prefix + '1.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i + 2];
      data[i + 3] = 255 - data[i + 1];
      data[i + 1] = data[i + 2] = 0;
    }
    await sharp(data, { raw: info }).png().toFile(out + '1.png');
  }
  const { elevationDeg, azimuthDeg } = contract.camera;
  fs.writeFileSync(join(dest, 'world.json'), JSON.stringify({ elevationDeg, azimuthDeg, pxPerMeter, speed, aimHeight }));
  require('./sync-combat.cjs')(root,dest);
  await require('./CityPipeline/sync.cjs')(root, sharp);
  console.log(meta.regionId, width, height, dest);
}
sync().catch(error => { console.error(error); process.exitCode = 1; });
