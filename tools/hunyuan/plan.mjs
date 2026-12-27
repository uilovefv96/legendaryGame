import { dirname, join } from 'node:path';
import { lstatSync } from 'node:fs';
import { check, imageType, MiB, readBounded, sha256 } from './assets.mjs';

// 2026-12-27 公开价格，生成仅覆盖 Normal 4k，不能据此推断账号余额。
const prices = {
  'hy-3d-rigging': 10, 'hy-3d-motion': 10, 'hy-3d-retopology': 50, 'hy-3d-uv': 10,
  'hy-3d-3.6': { prompt: 50, image: 45 },
  'hy-3d-3.6-flash': { prompt: 30, image: 25 },
};

export function assetId(id) {
  check(typeof id === 'string' && /^[a-z][a-z0-9-]{1,70}-v[1-9]\d{0,4}$/.test(id),
    '资产 ID 须为小写英文、数字和短横线，并带 -v1 等修订号');
  return id;
}

function fields(object, allowed) {
  check(object && typeof object === 'object' && !Array.isArray(object) &&
    Object.keys(object).every(k => allowed.includes(k)), '清单结构错误或含未知字段，请对照 example.json');
}

export function loadPlan(file) {
  let plan;
  try { plan = JSON.parse(readBounded(file, MiB).toString('utf8').replace(/^\uFEFF/, '')); }
  catch { throw new Error('无法读取任务清单，请检查路径和 JSON（最大 1 MiB）'); }
  fields(plan, ['budget', 'tasks']);
  fields(plan.budget, Object.keys(prices));
  check(Array.isArray(plan.tasks) && plan.tasks.length, '任务清单为空');
  const totals = {};
  const seen = new Set();
  const tasks = plan.tasks.map(task => {
    fields(task, ['id', 'model', 'source', 'prompt', 'image', 'faceCount', 'parent', 'gait']);
    const { id, model, source, prompt, image } = task;
    assetId(id);
    check(!seen.has(id), `重复资产 ID：${id}`);
    seen.add(id);
    check(typeof model === 'string' && Object.hasOwn(prices, model), `${id}：不支持该模型`);
    check(typeof source === 'string' && source.trim() && source.length <= 300, `${id}：请填写输入来源`);
    if (typeof prices[model] === 'number') {
      const motion = model === 'hy-3d-motion';
      fields(task, ['id', 'model', 'source', 'parent', ...(motion ? ['prompt'] : []), ...(model === 'hy-3d-rigging' ? ['gait'] : [])]);
      const input = { parent: assetId(task.parent) };
      check(input.parent !== id, '不能引用自身');
      const params = { model };
      if (motion) {
        check(typeof prompt === 'string' && prompt.trim() && [...prompt].length <= 128, '动作描述须为 1～128 字符');
        Object.assign(params, { prompt, duration: 3, enable_mesh: true });
      }
      if (model === 'hy-3d-rigging') {
        check(task.gait === undefined || ['walk', 'run'].includes(task.gait), '步态仅允许 walk 或 run');
        params.motion_type = task.gait === 'run' ? 34 : 23;
      }
      if (model === 'hy-3d-retopology') Object.assign(params, { polygon_type: 'triangle', face_level: 'medium' });
      const estimate = prices[model];
      totals[model] = (totals[model] ?? 0) + estimate;
      return { id, source, params, input, estimate };
    }
    check(!('parent' in task) && !('gait' in task) && ('prompt' in task) !== ('image' in task), `${id}：prompt 与 image 须二选一`);
    const params = { model, generate_type: 'Normal', tex_res: '4k', enable_pbr: true, bake_lighting: false };
    if ('faceCount' in task) {
      check(model === 'hy-3d-3.6' && Number.isInteger(task.faceCount) && task.faceCount >= 1000 && task.faceCount <= 2000000, '仅标准版允许指定 1000～2000000 目标面数');
      params.face_count = task.faceCount;
    }
    let input;
    if ('image' in task) {
      check(typeof image === 'string' && /^[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$/i.test(image),
        `${id}：图片应为清单同目录下的独立文件名`);
      const path = join(dirname(file), image);
      check(lstatSync(path).isFile(), `${id}：只接受普通图片文件`);
      const bytes = readBounded(path, 6 * MiB);
      imageType(bytes);
      input = { image, sha256: sha256(bytes) };
    } else {
      check(typeof prompt === 'string' && prompt.trim() && [...prompt].length <= 1024, `${id}：提示词须为 1～1024 字符`);
      input = { prompt };
    }
    const estimate = prices[model][image ? 'image' : 'prompt'];
    totals[model] = (totals[model] ?? 0) + estimate;
    return { id, source, params, input, estimate };
  });
  for (const [model, total] of Object.entries(totals)) {
    check(Number.isSafeInteger(plan.budget[model]) && plan.budget[model] >= total,
      `${model} 清单预算不足或缺失，预估需要 ${total} 积分`);
  }
  return { tasks, totals, budget: plan.budget };
}

export function requestBody(file, task) {
  if (task.input.prompt) return { ...task.params, prompt: task.input.prompt };
  const bytes = readBounded(join(dirname(file), task.input.image), 6 * MiB);
  check(sha256(bytes) === task.input.sha256, '图片已变化，请重新核对输入');
  return { ...task.params, image_base64: bytes.toString('base64') };
}
