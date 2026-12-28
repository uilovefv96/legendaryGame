import { assetsRoot } from '../assets-root.mjs';
import { spawnSync } from 'node:child_process';
import { copyFileSync, constants, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { check, inspectGlb, MiB, readBounded } from '../hunyuan/assets.mjs';
import { status } from '../hunyuan/jobs.mjs';

const repo = resolve(import.meta.dirname, '../..');
const source = resolve(assetsRoot, 'source/hunyuan');
const [command, ...args] = process.argv.slice(2);
const trailing=args[0]==='--v5';
const tailored=trailing || args[0]==='--v4';
const fitting=tailored || args[0]==='--v3';
const refined=fitting || args[0]==='--v2';
if (refined) args.shift();
const version = trailing?'v5':tailored?'v4':fitting?'v3':refined?'v2':'v1';
const revision = `qingshan-${version}`;
const work = resolve(assetsRoot, 'work', revision);
const web = join(repo, 'game-web-client');
const lab = join(web, 'visual-a01', revision);
const heads = join(web, 'visual-a01', `qingshan-head-${trailing?'v4':version}`);
const variants = { hero: trailing ? .69 : tailored ? .78 : refined ? .84 : .66, detail: 1 };

function run(bin, argv, cwd = repo) {
  const result = spawnSync(bin, argv, { cwd, env: { ...process.env, LEGENDARY_ASSETS_ROOT: assetsRoot }, stdio: 'inherit' });
  check(result.status === 0, `${bin} 执行失败，请检查依赖或上一步产物`);
}

function transform(...argv) {
  const dirs = (process.env.PATH || '').split(delimiter).filter(Boolean);
  const cli = process.env.GLTF_TRANSFORM_CLI
    || dirs.flatMap(dir => [
      resolve(dir, '../node_modules/@gltf-transform/cli/bin/cli.js'),
      join(dir, 'node_modules/@gltf-transform/cli/bin/cli.js'),
    ]).find(existsSync);
  if (cli) return run(process.execPath, [cli, ...argv]);
  const cmd = dirs.flatMap(dir => [join(dir, 'gltf-transform.cmd'), join(dir, 'gltf-transform')]).find(existsSync);
  check(cmd, '请将 GLTF_TRANSFORM_CLI 指向 @gltf-transform/cli/bin/cli.js 或确保 gltf-transform 在 PATH 中');
  run(cmd, argv);
}

function validate(file) {
  const bytes = readBounded(file, 2 * MiB);
  const stats = inspectGlb(bytes);
  const doc = JSON.parse(bytes.toString('utf8', 20, 20+bytes.readUInt32LE(12)));
  check(stats.bytes <= 1800000 && doc.images.every(i => i.mimeType === 'image/webp'), '体积或贴图不符合候选标准');
  const actions=['Idle','Walk','Run','Attack','Draw','Sheathe'];
  const joints=['RightHand','Hips','LeftHand','Head'];
  if (refined) {
    actions.push('FreeIdle','FreeWalk','FreeRun');
    joints.push('RightThumb','RightIndex','RightMiddle','RightRing','RightLittle','LeftApron','RightApron','LeftTrain','RightTrain','Ponytail');
  }
  if(fitting) for(const digit of ['Index','Middle','Ring','Little']) joints.push(`Right${digit}Mid`,`Right${digit}Tip`);
  if(trailing) joints.push('LeftThumb','LeftIndex','LeftMiddle','LeftRing','LeftLittle');
  check(actions.every(n => doc.animations.some(a => a.name === n)), '动作不完整');
  check(joints.every(n => doc.skins[0].joints.some(i => doc.nodes[i].name === n)), '缺少骨骼');
  transform('validate', file);
  console.log(stats);
  return stats;
}

function validateHead(file) {
  const bytes=readBounded(file,MiB);
  const stats=inspectGlb(bytes);
  const doc=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
  check(stats.meshes===4 && stats.images===1 && doc.images[0].mimeType==='image/webp','独立头部缺少部件或贴图');
  transform('validate',file);
  return stats;
}

function optimize() {
  mkdirSync(lab, { recursive: true });
  const manifest = {};
  for (const [name, ratio] of Object.entries(variants)) {
    const tmp = join(work, `${name}.glb`);
    transform('optimize', join(work, 'baked.glb'), tmp, '--simplify', String(ratio < 1), '--simplify-ratio', String(ratio),
      '--simplify-error', '0.005', '--texture-size', '512', '--texture-compress', 'webp', '--compress', 'false');
    const bytes = readFileSync(tmp);
    const end = 20 + bytes.readUInt32LE(12);
    const doc = JSON.parse(bytes.toString('utf8', 20, end));
    // glTF 蒙皮以逆绑定矩阵为准。仅移除独立根网格被导出器复制的无效局部变换。
    const mesh = doc.nodes.findIndex(n => n.skin === 0);
    check(doc.scenes[0].nodes.includes(mesh) && !doc.nodes[mesh].children, '网格不在根层，请检查导出选项');
    delete doc.nodes[mesh].translation;
    delete doc.nodes[mesh].scale;
    const json = Buffer.from(JSON.stringify(doc));
    check(json.length <= end-20, 'GLB 元数据超长');
    bytes.fill(32, 20, end);
    json.copy(bytes, 20);
    writeFileSync(tmp, bytes);
    manifest[name] = validate(tmp);
  }
  if(trailing){
    // 共用已验过的 V4 头部，身体重烘焙不应覆盖上一修订的任何文件。
    manifest.head={hero:validateHead(join(heads,'game.glb')),detail:validateHead(join(heads,'head.glb'))};
    check(manifest.head.hero.bytes+manifest.hero.bytes<=1800000,'游戏档头身合计超过 1.8 MB');
  } else if(fitting){
    const sourceHead=tailored?resolve(work,'../qingshan-head-v4/head.glb'):join(heads,'head.glb'),tmp=join(work,'game-head.glb');
    transform('simplify',sourceHead,tmp,'--ratio','0.39','--error','0.005');
    manifest.head={hero:validateHead(tmp),detail:validateHead(sourceHead)};
    check(manifest.head.hero.bytes+manifest.hero.bytes<=1800000,'游戏档头身合计超过 1.8 MB');
    if(tailored){
      mkdirSync(heads,{recursive:true});
      copyFileSync(sourceHead,join(heads,'head.glb'));
    }
    copyFileSync(tmp,join(heads,'game.glb'));
  }
  for (const name of Object.keys(variants)) copyFileSync(join(work, `${name}.glb`), join(lab, `${name}.glb`));
  writeFileSync(join(lab, 'manifest.json'), JSON.stringify(manifest, null, 2)+'\n');
}

function findBlender() {
  const candidates = [
    process.env.BLENDER_BIN,
    'C:\\Program Files\\Blender Foundation\\Blender 4.5\\blender.exe',
    'blender',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (bin === 'blender' || existsSync(bin)) return bin;
  }
  return 'blender';
}

function buildBaseBody(cliArgs) {
  let preset = 'male_01';
  let heightM = null;
  let rig = 'game_engine';
  let simplifyRatio = '0.65';
  let saveBlend = false;
  let customOutDir = null;
  for (let i = 0; i < cliArgs.length; i++) {
    const a = cliArgs[i];
    if (a === '--preset') preset = cliArgs[++i];
    else if (a === '--height-m') heightM = cliArgs[++i];
    else if (a === '--rig') rig = cliArgs[++i];
    else if (a === '--simplify-ratio') simplifyRatio = cliArgs[++i];
    else if (a === '--out-dir') customOutDir = cliArgs[++i];
    else if (a === '--save-blend') saveBlend = true;
    else throw new Error(`base-body 不支持参数: ${a}`);
  }
  const outDir = customOutDir ? resolve(repo, customOutDir) : resolve(assetsRoot, 'work', `mpfb-${preset}`);
  mkdirSync(outDir, { recursive: true });
  const pyArgs = ['--preset', preset, '--rig', rig, '--out-dir', outDir];
  if (heightM !== null) pyArgs.push('--height-m', String(heightM));
  if (saveBlend) pyArgs.push('--save-blend');

  run(findBlender(), [
    '-b', '--python-exit-code', '1',
    '--python', join(import.meta.dirname, 'mpfb_base.py'),
    '--', ...pyArgs,
  ]);

  const rawGlb = join(outDir, 'base_raw.glb');
  const gameGlb = join(outDir, 'game.glb');
  transform(
    'optimize', rawGlb, gameGlb,
    '--simplify', 'true', '--simplify-ratio', String(simplifyRatio), '--simplify-error', '0.005',
    '--compress', 'false',
  );
  transform('validate', gameGlb);
  const gameStats = inspectGlb(readBounded(gameGlb, 2 * MiB));
  check(gameStats.bytes <= 1800000, `游戏档基础素体超过 1.8 MB 红线: ${gameStats.bytes}`);
  const roundtrip = JSON.parse(readFileSync(join(outDir, 'roundtrip.json'), 'utf8'));
  const summary = {
    schema: 'legendary.mpfb.base.v1',
    preset,
    rig,
    outDir,
    roundtrip,
    game: gameStats,
  };
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log('[asset-pipeline] base-body 校验通过:', { preset, height: roundtrip.measured_height_m, bones: roundtrip.bone_count, gameBytes: gameStats.bytes, gameTris: gameStats.triangles });
}

function buildModular(cliArgs) {
  run(findBlender(), [
    '-b', '--python-exit-code', '1',
    '--python', join(import.meta.dirname, 'build_modular_parts.py'),
    '--', ...cliArgs,
  ]);
}

function validateCharacter(cliArgs = []) {
  run('python', ['-m', 'unittest', join(import.meta.dirname, 'test_character_pipeline.py')]);
  let targetPreset = null;
  for (let i = 0; i < cliArgs.length; i++) {
    if (cliArgs[i] === '--preset') targetPreset = cliArgs[++i];
    else throw new Error(`validate-character 不支持参数: ${cliArgs[i]}`);
  }
  const presets = targetPreset ? [targetPreset] : ['male_01', 'female_01'];
  for (const preset of presets) {
    const slug = preset.replace('_', '-');
    const pubDir = join(web, 'visual-a01', `modular-${slug}`);
    const manifestFile = join(pubDir, 'manifest.json');
    if (!existsSync(manifestFile)) continue;
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    check(manifest.bodyPreset === preset, `${manifestFile} bodyPreset 不一致: ${manifest.bodyPreset} !== ${preset}`);
    for (const [partId, entry] of Object.entries(manifest.parts || {})) {
      const glbPath = join(pubDir, entry.file);
      const stats = inspectGlb(readBounded(glbPath, 2 * MiB));
      const limit = entry.kind === 'base' ? 1800000 : 600000;
      check(stats.bytes <= limit, `${preset}/${partId} 体积超限: ${stats.bytes} > ${limit}`);
    }
    console.log(`[asset-pipeline] modular-${slug} 校验通过:`, {
      parts: Object.keys(manifest.parts || {}).length,
      roles: Object.keys(manifest.roles || {}).length,
    });
  }
}

function main() {
  if (command === 'base-body') return buildBaseBody(args);
  if (command === 'build-modular') return buildModular(args);
  if (command === 'validate-character') return validateCharacter(args);
  if (refined) check(['bake','optimize','validate','preview'].includes(command),'评审样例只开放本地重建、校验和预览');
  if (['bake','optimize','validate','preview'].includes(command)) check(!args.length,'本地操作仅支持可选参数 --v2 至 --v5');
  if (['generate','rig','animate','inspect','resume','status','plan'].includes(command)) {
    const op = ['generate','rig','animate'].includes(command) ? 'submit' : command;
    return run(process.execPath, [join(import.meta.dirname, '../hunyuan/cli.mjs'), op, ...args], process.cwd());
  }
  if (command === 'bake') {
    for (const id of ['qingshan-rig-v1','qingshan-gait-v1']) check(status(source,id).state === 'archived', '缺少已归档的绑定输入');
    if(version==='v4') run('blender',['-b','--factory-startup','--python-exit-code','1','--python',join(import.meta.dirname,'head_v3.py'),'--','--v4']);
    return run('blender', ['-b','--factory-startup','--python-exit-code','1','--python',join(import.meta.dirname,refined?'bake_v2.py':'bake.py'),'--',source,work,...(fitting?[`--${version}`]:[])]);
  }
  if (command === 'optimize') return optimize();
  if (command === 'validate') {
    const manifest = JSON.parse(readFileSync(join(lab,'manifest.json')));
    for (const name of Object.keys(variants)) check(validate(join(lab, `${name}.glb`)).sha256 === manifest[name].sha256, '候选摘要不一致');
    if(fitting) for(const name of Object.keys(variants)) {
      const head=validateHead(join(heads,name==='hero'?'game.glb':'head.glb'));
      check(head.sha256===manifest.head[name].sha256,'头部摘要不一致');
      if(name==='hero') check(head.bytes+readFileSync(join(lab,'hero.glb')).length<=1800000,'游戏档头身合计超过 1.8 MB');
    }
    return;
  }
  if (command === 'preview') return run(process.execPath, ['node_modules/vite/bin/vite.js','--open',`/?preview=asset-lab&rev=${version}`], web);
  if (command === 'publish') {
    const file = join(lab,'hero.glb');
    const stats = validate(file);
    check(args[0] === '--approved-sha256' && args[1] === stats.sha256, '仅在负责人验收后提供准确候选摘要');
    const dest = join(web,'public/assets/models/characters');
    mkdirSync(dest, { recursive:true });
    return copyFileSync(file,join(dest,`${revision}.glb`),constants.COPYFILE_EXCL);
  }
  throw new Error('用法：node tools/asset-pipeline/cli.mjs plan|generate|rig|animate|resume|status|inspect|bake|optimize|validate|preview|publish|base-body|build-modular|validate-character');
}
try { main(); } catch (err) { console.error(err.message); process.exitCode = 1; }
