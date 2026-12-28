/**
 * Legendary Online 地图模块化工业生产 CLI（严格对齐 world-contract.json 硬契约）。
 *
 * 主线命令：
 *   node tools/map-pipeline/cli.mjs validate-contract                         校验契约单测、建筑配方单测、大主城总图单测与本地 CC0 资产库
 *   node tools/map-pipeline/cli.mjs build-workbench [args...]                 在 Blender 中运行模块化建筑工作台 build_workbench.py
 *   node tools/map-pipeline/cli.mjs build-region <recipe.json> [args...]      在 Blender 中按区域配方构建并切块导出 region.meta.json
 *   node tools/map-pipeline/cli.mjs build-city [--only A01,A02] [--samples 32] 按 city-atlas.json 批量构建大主城并发布至 game-web-client/visual-a01/regions/
 *   node tools/map-pipeline/cli.mjs fetch [--1k|--2k]                         拉取并校验 CC0 写实底材库
 *   node tools/map-pipeline/cli.mjs validate-kit                              校验本地 CC0 资产库完整性和文件存在性
 *   node tools/map-pipeline/cli.mjs setup-comfy                               校验并断点下载本地 ComfyUI SDXL + Depth 模型
 *   node tools/map-pipeline/cli.mjs bake-props [--only id]                    批产 45° 写实透明 WebP 道具包与 manifest
 *
 * 兼容命令 [legacy 过渡]（主城闭环后将按 world-contract.json 迁回 build-region）：
 *   node tools/map-pipeline/cli.mjs proof b01|b00 [--samples 48]    [legacy 过渡] 烘出单图评审底图
 *   node tools/map-pipeline/cli.mjs bake b01|b00 [--samples 48]     [legacy 过渡] 按 2048x1024 烘出单图与通道
 *   node tools/map-pipeline/cli.mjs refine b01|b00 [--publish] ...  [legacy 过渡] 受控低幅精绘（须提供 --prompt 与 --style-ref）
 */
import { assetsRoot } from '../assets-root.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const contractPath = join(import.meta.dirname, 'world-contract.json');
const polyhavenRoot = join(assetsRoot, 'environments/polyhaven');
const webRoot = join(repo, 'game-web-client');

function loadWorldContract() {
  if (!existsSync(contractPath)) {
    throw new Error(`缺少世界硬契约文件: ${contractPath}`);
  }
  const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
  if (contract.schema !== 'legendary.world.contract.v1') {
    throw new Error(`世界硬契约 schema 不合法: ${contract.schema}`);
  }
  return contract;
}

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
  const res = spawnSync(bin, argv, { cwd, env: { ...process.env, LEGENDARY_ASSETS_ROOT: assetsRoot }, stdio: 'inherit' });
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

function validateContract(contract, args) {
  const euler = contract.camera.eulerDeg.join(', ');
  console.log(
    `[map-pipeline] 世界契约已加载 (${contract.schema}): ` +
      `ORTHO(${euler}°) | ${contract.scale.pxPerMeter} px/m | ` +
      `height ${contract.heightMap.minM}~${contract.heightMap.maxM}m | ` +
      `chunk ${contract.chunk.sizePx}px | milestone=${contract.buildPriority?.activeMilestone ?? 'n/a'}`
  );

  const contractTest = join(import.meta.dirname, 'test_contract_pipeline.py');
  run('python', ['-m', 'unittest', contractTest]);

  const recipeTest = join(import.meta.dirname, 'test_building_recipes.py');
  if (existsSync(recipeTest)) {
    run('python', ['-m', 'unittest', recipeTest]);
  } else {
    console.log('[map-pipeline] 未发现 test_building_recipes.py，跳过建筑配方单测');
  }

  const cityAtlasTest = join(import.meta.dirname, 'test_city_atlas.py');
  if (existsSync(cityAtlasTest)) {
    run('python', ['-m', 'unittest', cityAtlasTest]);
  } else {
    console.log('[map-pipeline] 未发现 test_city_atlas.py，跳过大主城总图单测');
  }

  const suburbAtlasTest = join(import.meta.dirname, 'test_suburb_atlas.py');
  if (existsSync(suburbAtlasTest)) {
    run('python', ['-m', 'unittest', suburbAtlasTest]);
  }

  if (!args.includes('--skip-kit')) {
    validateKit();
  }
  console.log('[map-pipeline] validate-contract 全部校验通过');
}

function buildAtlasByFile(atlasFilename, args) {
  const atlasPath = join(import.meta.dirname, 'recipes', atlasFilename);
  if (!existsSync(atlasPath)) {
    throw new Error(`未找到空间总图: ${atlasPath}`);
  }
  const atlas = JSON.parse(readFileSync(atlasPath, 'utf8'));
  const allRegions = Array.isArray(atlas.regions) ? atlas.regions : [];
  if (allRegions.length === 0) {
    throw new Error(`${atlasFilename} 未配置任何区域: ${atlasPath}`);
  }

  let onlyTokens = null;
  let samples = null;
  let saveBlend = false;
  let unified = false;
  const passthrough = [];

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--unified') {
      unified = true;
    } else if (token === '--only') {
      const val = args[++i];
      if (!val || val.startsWith('--')) {
        throw new Error('--only 需要传入逗号分隔的区域编号，例如 --only A01,A02');
      }
      onlyTokens = val
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    } else if (token.startsWith('--only=')) {
      onlyTokens = token
        .slice('--only='.length)
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    } else if (token === '--samples') {
      const val = args[++i];
      if (!val || Number.isNaN(Number(val))) {
        throw new Error('--samples 需要传入正整数采样数，例如 --samples 32');
      }
      samples = String(Number(val));
    } else if (token.startsWith('--samples=')) {
      const val = token.slice('--samples='.length);
      if (!val || Number.isNaN(Number(val))) {
        throw new Error('--samples 需要传入正整数采样数，例如 --samples=32');
      }
      samples = String(Number(val));
    } else if (token === '--save-blend') {
      saveBlend = true;
    } else {
      passthrough.push(token);
    }
  }

  let selected = allRegions;
  if (onlyTokens && onlyTokens.length > 0) {
    const matched = [];
    const matchedIds = new Set();
    for (const wanted of onlyTokens) {
      const hit = allRegions.find((r) => {
        const candidates = [r.code, r.regionId, r.slug].filter(Boolean).map((x) => String(x).toLowerCase());
        return candidates.includes(wanted);
      });
      if (!hit) {
        const validCodes = allRegions.map((r) => r.code).join(', ');
        throw new Error(`--only 包含未知区域 "${wanted}"，可选区域: ${validCodes}`);
      }
      if (!matchedIds.has(hit.code)) {
        matchedIds.add(hit.code);
        matched.push(hit);
      }
    }
    selected = matched;
  }

  const blender = findBlender();
  if (unified) {
    if (onlyTokens && onlyTokens.length > 0) {
      throw new Error('--unified 整城零接缝合烘模式不能与 --only 混用，请直接渲染整座 city-atlas.json');
    }
    const buildAtlasScript = join(import.meta.dirname, 'build_atlas.py');
    const pyArgs = ['--atlas', atlasPath];
    if (samples !== null) {
      pyArgs.push('--samples', samples);
    }
    if (saveBlend) {
      pyArgs.push('--save-blend', join(assetsRoot, 'maps', `${atlas.atlasId || 'linchuan-city-core'}-unified.blend`));
    }
    pyArgs.push(...passthrough);
    console.log(`[map-pipeline] 启动整城零接缝合烘 (${atlas.atlasId}) -> 一次渲染 ${atlas.grid.totalWidthPx}×${atlas.grid.totalHeightPx} 并分发 ${allRegions.length} 区 / ${atlas.grid.totalChunks} 块切片`);
    run(blender, [
      '-b', '--factory-startup', '--python-exit-code', '1',
      '--python', buildAtlasScript,
      '--', ...pyArgs,
    ]);
    return;
  }

  const buildRegionScript = join(import.meta.dirname, 'build_region.py');
  console.log(
    `[map-pipeline] 开始按 city-atlas.json 批量构建大主城区域 (${selected.length}/${allRegions.length}): ` +
      selected.map((r) => `${r.code}(${r.slug})`).join(', ')
  );

  for (const entry of selected) {
    const recipePath = resolve(join(import.meta.dirname, 'recipes'), entry.recipe);
    if (!existsSync(recipePath)) {
      throw new Error(`未找到区域配方文件 (${entry.code}): ${recipePath}`);
    }
    const publishDir = resolve(repo, entry.publishDir);
    const pyArgs = ['--recipe', recipePath, '--publish-dir', publishDir];
    if (samples !== null) {
      pyArgs.push('--samples', samples);
    }
    if (saveBlend) {
      pyArgs.push('--save-blend', join(assetsRoot, 'maps', `${entry.slug}.blend`));
    }
    pyArgs.push(...passthrough);

    console.log(`[map-pipeline] >>> 构建 ${entry.code} (${entry.name}) -> ${entry.publishDir}`);
    run(blender, [
      '-b', '--factory-startup', '--python-exit-code', '1',
      '--python', buildRegionScript,
      '--', ...pyArgs,
    ]);
  }
  console.log(`[map-pipeline] 大主城批量构建完成: 共 ${selected.length} 个区域已发布至 game-web-client/visual-a01/regions/`);
}

function main() {
  const contract = loadWorldContract();
  const [command, ...args] = process.argv.slice(2);

  if (command === 'validate-contract') {
    return validateContract(contract, args);
  }
  if (command === 'build-workbench') {
    const script = join(import.meta.dirname, 'build_workbench.py');
    if (!existsSync(script)) {
      throw new Error(`未找到工作台脚本: ${script}`);
    }
    const blender = findBlender();
    return run(blender, [
      '-b', '--factory-startup', '--python-exit-code', '1',
      '--python', script,
      '--', ...args,
    ]);
  }
  if (command === 'build-region') {
    const recipeArg = args[0];
    if (!recipeArg || recipeArg.startsWith('--')) {
      throw new Error('用法: node tools/map-pipeline/cli.mjs build-region <recipe.json> [--samples 32] [--publish-dir <dir>] [--save-blend <file>] [--with-mannequin]');
    }
    const recipePath = resolve(repo, recipeArg);
    if (!existsSync(recipePath)) {
      throw new Error(`未找到区域配方文件: ${recipePath}`);
    }
    const rest = args.slice(1);
    const blender = findBlender();
    return run(blender, [
      '-b', '--factory-startup', '--python-exit-code', '1',
      '--python', join(import.meta.dirname, 'build_region.py'),
      '--', '--recipe', recipePath, ...rest,
    ]);
  }
  if (command === 'build-city') {
    return buildAtlasByFile('city-atlas.json', args);
  }
  if (command === 'build-suburb') {
    return buildAtlasByFile('suburb-atlas.json', args);
  }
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
    console.warn(`[map-pipeline] 注意：${command} 为 [legacy 过渡] 单图命令，新区域请统一使用 build-region <recipe.json>`);
    validateKit();
    const target = args[0] || 'b01';
    const targetMap = {
      b01: { script: 'b01_v3.py', work: 'work/b01-v3', blend: 'maps/b01-v3.blend', prefix: 'b01' },
      b00: { script: 'b00_road.py', work: 'work/b00-v1', blend: 'maps/b00-v1.blend', prefix: 'b00' },
    };
    const cfg = targetMap[target];
    if (!cfg) throw new Error(`暂不支持 [legacy 过渡] 地图目标: ${target}`);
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
    console.warn('[map-pipeline] 注意：refine b01|b00 为 [legacy 过渡] 命令，且仍受 world-contract.json 硬校验约束（须传 --prompt 与 --style-ref）');
    const target = args[0] || 'b01';
    const targetMap = {
      b01: { work: 'work/b01-v3', pub: 'visual-a01/b01-v3', prefix: 'b01' },
      b00: { work: 'work/b00-v1', pub: 'visual-a01/b00-v1', prefix: 'b00' },
    };
    const cfg = targetMap[target];
    if (!cfg) throw new Error(`暂不支持 [legacy 过渡] 地图目标: ${target}`);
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
      '--width', String(contract.chunk.sizePx * 2),
      '--height-px', String(contract.chunk.sizePx),
      ...filtered,
    ];
    if (publish) {
      argv.push('--publish-dir', join(webRoot, cfg.pub));
    }
    return run('python', argv);
  }
  throw new Error(
    '用法: node tools/map-pipeline/cli.mjs ' +
      'validate-contract | build-workbench [args...] | build-region <recipe.json> [args...] | ' +
      'build-city [--only A01,A02,...] [--samples 32] | ' +
      'fetch | validate-kit | setup-comfy | bake-props | ' +
      '[legacy 过渡] proof|bake|refine [b01|b00]'
  );
}

try {
  main();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
