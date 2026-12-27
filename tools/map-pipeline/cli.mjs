/**
 * Legendary Online 地图模块化工业生产 CLI（对标 tools/asset-pipeline/cli.mjs）。
 *
 * 完整方案 1 闭环：
 *   node tools/map-pipeline/cli.mjs fetch [--1k|--2k]             拉取并校验 CC0 写实底材库
 *   node tools/map-pipeline/cli.mjs validate-kit                  校验本地 CC0 资产库完整性和文件存在性
 *   node tools/map-pipeline/cli.mjs setup-comfy                   校验并断点下载本地 ComfyUI SDXL + Depth 模型
 *   node tools/map-pipeline/cli.mjs proof b01|b00 [--samples 48]  烘出评审底图（含可选 --passes 深度/遮挡/受光）
 *   node tools/map-pipeline/cli.mjs bake b01|b00 [--samples 48]   按 2048x1024 标准分块烘出底图 + 全部精确通道
 *   node tools/map-pipeline/cli.mjs bake-props [--only id]        批产 45° 写实透明 WebP 道具包与 manifest
 *   node tools/map-pipeline/cli.mjs refine b01|b00 [--publish]    调用本地 ComfyUI 锁深度写实精绘，--publish 直接打包前端 WebP + manifest
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const assetsRoot = resolve(repo, '../legendaryGame-assets');
const polyhavenRoot = join(assetsRoot, 'environments/polyhaven');
const webRoot = join(repo, 'game-web-client');

function findBlender() {
  const candidates = [
    process.env.BLENDER_BIN,
    'C:\\Program Files\\Blender Foundation\\Blender 4.5\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.4\\blender.exe',
    'blender',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (bin === 'blender' || existsSync(bin)) return bin;
  }
  throw new Error('未找到 Blender 4.5，请设置 BLENDER_BIN 或将其加入 PATH');
}

function run(bin, argv, cwd = repo) {
  const res = spawnSync(bin, argv, { cwd, stdio: 'inherit' });
  if (res.status !== 0) {
    throw new Error(`命令执行失败 (${res.status}): ${bin} ${argv.join(' ')}`);
  }
}

function validateKit() {
  const regPath = join(polyhavenRoot, 'registry.json');
  if (!existsSync(regPath)) {
    throw new Error(`缺少 CC0 资产注册表: ${regPath}，请先运行 fetch`);
  }
  const reg = JSON.parse(readFileSync(regPath, 'utf8'));
  let texCount = 0;
  let modCount = 0;
  for (const [id, item] of Object.entries(reg.textures || {})) {
    for (const [slot, info] of Object.entries(item.maps || {})) {
      const p = join(polyhavenRoot, info.relativePath);
      if (!existsSync(p)) throw new Error(`缺失贴图文件: ${id}.${slot} -> ${p}`);
    }
    texCount++;
  }
  for (const [id, item] of Object.entries(reg.models || {})) {
    const p = join(polyhavenRoot, item.entry);
    if (!existsSync(p)) throw new Error(`缺失 3D 模型文件: ${id} -> ${p}`);
    modCount++;
  }
  console.log(`[map-pipeline] CC0 资产库校验通过: ${texCount} 套写实 PBR 材质 + ${modCount} 个 3D 扫描模型 (${reg.resolution})`);
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'fetch') {
    run('python', [join(import.meta.dirname, 'fetch_cc0_kit.py'), ...args]);
    return validateKit();
  }
  if (command === 'validate-kit') {
    return validateKit();
  }
  if (command === 'setup-comfy') {
    const py = existsSync('E:\\ComfyUI\\.venv\\Scripts\\python.exe')
      ? 'E:\\ComfyUI\\.venv\\Scripts\\python.exe'
      : 'python';
    return run(py, [join(import.meta.dirname, 'setup_comfyui.py'), ...args]);
  }
  if (command === 'bake-props') {
    validateKit();
    return run('python', [join(import.meta.dirname, 'bake_props.py'), ...args]);
  }
  if (command === 'proof' || command === 'bake') {
    validateKit();
    const target = args[0] || 'b01';
    const targetMap = {
      b01: { script: 'b01_v3.py', work: 'work/b01-v3', blend: 'maps/b01-v3.blend', prefix: 'b01' },
      b00: { script: 'b00_road.py', work: 'work/b00-v1', blend: 'maps/b00-v1.blend', prefix: 'b00' },
    };
    const cfg = targetMap[target];
    if (!cfg) throw new Error(`暂不支持地图目标: ${target}`);
    const rest = args.slice(1);
    const blender = findBlender();
    const workDir = join(assetsRoot, cfg.work);
    const outPng = join(workDir, command === 'bake' ? `${cfg.prefix}-beauty-2048.png` : `${cfg.prefix}-proof.png`);
    const outBlend = join(assetsRoot, cfg.blend);
    const extra = command === 'bake' ? ['--res-x', '2048', '--res-y', '1024', '--passes', ...rest] : rest;
    return run(blender, [
      '-b', '--factory-startup', '--python-exit-code', '1',
      '--python', join(import.meta.dirname, cfg.script),
      '--', '--out', outPng, '--save-blend', outBlend, ...extra,
    ]);
  }
  if (command === 'refine') {
    const target = args[0] || 'b01';
    const targetMap = {
      b01: { work: 'work/b01-v3', pub: 'visual-a01/b01-v3', prefix: 'b01' },
      b00: { work: 'work/b00-v1', pub: 'visual-a01/b00-v1', prefix: 'b00' },
    };
    const cfg = targetMap[target];
    if (!cfg) throw new Error(`暂不支持地图目标: ${target}`);
    const rest = args.slice(1);
    const publish = rest.includes('--publish');
    const filtered = rest.filter((a) => a !== '--publish');
    const workDir = join(assetsRoot, cfg.work);
    const beauty = existsSync(join(workDir, `${cfg.prefix}-beauty-2048.png`))
      ? join(workDir, `${cfg.prefix}-beauty-2048.png`)
      : join(workDir, `${cfg.prefix}-proof.png`);
    const argv = [
      join(import.meta.dirname, 'comfy_refine.py'),
      '--beauty', beauty,
      '--depth', join(workDir, 'depth.png'),
      '--height', join(workDir, 'height.png'),
      '--light', join(workDir, 'light.png'),
      '--out', join(workDir, `${cfg.prefix}-comfy-2048.png`),
      '--width', '2048',
      '--height-px', '1024',
      ...filtered,
    ];
    if (publish) {
      argv.push('--publish-dir', join(webRoot, cfg.pub));
    }
    return run('python', argv);
  }
  throw new Error('用法: node tools/map-pipeline/cli.mjs fetch|validate-kit|setup-comfy|bake-props|proof|bake|refine [b01|b00] [额外参数]');
}

try {
  main();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
