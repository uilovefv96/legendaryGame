/**
 * Legendary Online 通用动作量产与重定向 CLI。
 *
 * 命令：
 *   node tools/motion-pipeline/cli.mjs validate-contract         校验动作契约、商用许可防火墙、武学/VFX 配方与已烘焙轨道摘要
 *   node tools/motion-pipeline/cli.mjs bake-all                  批量将 recipes/motions/*.json 烘焙至 Male_01 53 骨外置轨道并跑 120 Hz 质检
 *   node tools/motion-pipeline/cli.mjs retarget [args...]        调用 Blender 4.5 将外部 BVH/FBX（如 video2mocap SOMA-77 或 Mixamo）重定向至标准轨道
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const [command, ...args] = process.argv.slice(2);

function run(bin, argv, cwd = repo) {
  const res = spawnSync(bin, argv, { cwd, stdio: 'inherit' });
  if (res.status !== 0) {
    throw new Error(`命令执行失败 (${res.status}): ${bin} ${argv.join(' ')}`);
  }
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

function main() {
  if (command === 'validate-contract') {
    return run('python', ['-m', 'unittest', join(import.meta.dirname, 'test_motion_pipeline.py')]);
  }
  if (command === 'bake-all') {
    return run(process.execPath, [join(import.meta.dirname, 'bake_motions.mjs'), ...args]);
  }
  if (command === 'retarget') {
    return run(findBlender(), [
      '-b', '--python-exit-code', '1',
      '--python', join(import.meta.dirname, 'retarget_bvh_blender.py'),
      '--', ...args,
    ]);
  }
  throw new Error('用法: node tools/motion-pipeline/cli.mjs validate-contract | bake-all | retarget --input <bvh|fbx> ...');
}

try {
  main();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
