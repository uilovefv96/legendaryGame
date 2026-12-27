import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { check, imageType, inspectGlb, MiB, readBounded, sha256 } from './assets.mjs';
import { assetId, loadPlan, requestBody } from './plan.mjs';

const now = () => new Date().toISOString();
const validJob = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);

function save(dir, record) {
  const temp = join(dir, 'record.tmp');
  writeFileSync(temp, JSON.stringify(record, null, 2) + '\n', { flush: true });
  renameSync(temp, join(dir, 'record.json'));
}

export function status(root, id) {
  const dir = join(root, assetId(id));
  let record;
  try { record = JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8')); }
  catch { throw new Error(`${id}：找不到有效记录，请检查归档目录`); }
  check(record.id === id && record.version === 1, '归档记录与资产 ID 或版本不一致');
  if (record.state === 'archived') {
    check(record.glb?.name === 'model.glb' || record.fbx?.name === 'model.fbx', '归档记录缺少模型信息');
    for (const file of [record.glb, record.fbx, record.preview].filter(Boolean)) {
      check(/^(model\.(glb|fbx)|preview\.(png|jpg|webp))$/.test(file.name) &&
        sha256(readBounded(join(dir, file.name), 256 * MiB)) === file.sha256, '归档文件校验失败');
    }
  }
  return record;
}

export async function submit(root, file, id, options, api) {
  const { tasks } = loadPlan(file);
  const task = tasks.find(t => t.id === id);
  check(task, '清单中没有指定任务');
  check(options.postpaidOff === true && Number.isSafeInteger(options.free) && options.free >= task.estimate,
    `须确认已关闭后付费，且该模型可用免费积分不少于 ${task.estimate}`);
  let body;
  if (task.input.parent) {
    const parent = status(root, task.input.parent);
    const motion = task.params.model === 'hy-3d-motion';
    const type = motion ? 'fbx' : 'glb';
    const key = motion ? 'retarget_file' : task.params.model === 'hy-3d-uv' ? 'file' : 'file_3d';
    check(parent.state === 'archived' && validJob(parent.jobId) && parent[type]?.bytes < 60 * MiB &&
      (!motion || parent.params.model === 'hy-3d-rigging'), '请先归档匹配的云端上游资产（小于 60 MiB）');
    if (key === 'file') check(parent.glb.triangles <= 30000, 'UV 输入超过三万面');
    // 签名链接仅驻留内存。校验下载摘要，防止上游内容被替换或已过期时消耗额度。
    const result = await api.query(parent.params.model, parent.jobId);
    const url = result.data?.find(f => f.type?.toLowerCase() === type)?.url;
    check(result.status === 'completed' && url && sha256(await api.download(url, 60 * MiB)) === parent[type].sha256, '云端原件已过期或与归档不一致');
    task.input.sha256 = parent[type].sha256;
    body = { ...task.params, [key]: { url } };
  } else body = requestBody(file, task);
  const dir = join(root, id);
  mkdirSync(root, { recursive: true });
  // 目录是永久占位：两个工作进程争抢同一修订时只能有一个提交。
  try { mkdirSync(dir); } catch (err) {
    if (err.code === 'EEXIST') throw new Error(`${id} 已占用；请查看 status 或使用 resume，禁止重提`);
    throw err;
  }
  const record = { version: 1, ...task, startedAt: now(), state: 'unconfirmed' };
  save(dir, record);
  try {
    const response = await api.submit(body);
    check(validJob(response?.id), '未返回有效任务 ID');
    record.jobId = response.id;
    record.state = 'submitted';
    save(dir, record);
  } catch (err) {
    // 即使超时，服务端也可能已经接单。保留占位，禁止自动重试。
    const hint = record.jobId ? `已收到任务 ID ${record.jobId}，请保留` : '提交结果未确认';
    throw new Error(`${hint}：${err.message}。请先在控制台核账，勿重新提交`);
  }
  return record;
}

function store(dir, name, bytes) {
  const target = join(dir, name);
  const digest = sha256(bytes);
  if (existsSync(target)) {
    check(sha256(readBounded(target, 256 * MiB)) === digest, `${name} 与已有文件不一致，已停止覆盖`);
  } else {
    writeFileSync(`${target}.part`, bytes, { flush: true });
    renameSync(`${target}.part`, target);
  }
  return { name, bytes: bytes.length, sha256: digest };
}

// Studio 正式导出的原件与 TokenHub 共享校验和归档格式，不伪造云任务或积分记录。
export function importStudio(root, file, id, source) {
  const dir = join(root, assetId(id));
  check(typeof source === 'string' && source.trim() && source.length <= 300, '请用 --source 标注模型版本和来源记录');
  const bytes = readBounded(file, 256 * MiB);
  const stats = inspectGlb(bytes);
  mkdirSync(root, { recursive: true });
  mkdirSync(dir);
  const record = {
    version: 1, id, source, params: { model: 'Studio' }, state: 'archived', archivedAt: now(),
    glb: { ...store(dir, 'model.glb', bytes), ...stats },
  };
  save(dir, record);
  return status(root, id);
}

async function archive(dir, record, data, api) {
  check(Array.isArray(data), '缺少结果文件列表');
  const fbx = ['hy-3d-rigging', 'hy-3d-motion', 'hy-3d-uv'].includes(record.params.model);
  const file = data.find(item => String(item?.type).toLowerCase() === (fbx ? 'fbx' : 'glb'));
  check(file?.url, fbx ? '结果没有 FBX' : '结果没有 GLB，不能用其他格式替代');
  if (fbx) {
    const bytes = await api.download(file.url, 256 * MiB);
    check(/^(Kaydara FBX Binary|; FBX )/.test(bytes.toString('ascii', 0, 24)), '无效 FBX 文件');
    record.fbx = store(dir, 'model.fbx', bytes);
    save(dir, record);
  } else if (!record.glb) {
    const bytes = await api.download(file.url, 256 * MiB);
    const stats = inspectGlb(bytes);
    record.glb = { ...store(dir, 'model.glb', bytes), ...stats };
    save(dir, record);
  } else {
    check(sha256(readBounded(join(dir, 'model.glb'), 256 * MiB)) === record.glb.sha256, '已存模型校验失败');
  }
  const preview = file.preview_image_url || data.find(item => item?.preview_image_url)?.preview_image_url;
  if (preview) {
    const bytes = await api.download(preview, 20 * MiB);
    record.preview = store(dir, `preview.${imageType(bytes)}`, bytes);
  }
  record.state = 'archived';
  record.archivedAt = now();
  save(dir, record);
}

// 恢复只需资产 ID 和本地记录，即使原图已移走也不需要再次上传。
export async function resume(root, id, api, { job, once = false, log = console.log } = {}) {
  const dir = join(root, assetId(id));
  const lock = join(dir, 'resume.lock');
  try { writeFileSync(lock, `${process.pid} ${now()}`, { flag: 'wx' }); }
  catch (err) {
    if (err.code === 'EEXIST') throw new Error('已有恢复进程，请检查 resume.lock');
    throw err;
  }
  // Ctrl+C 时同步文件操作已结束，释放本进程的临时锁；永久提交占位和进度保留。
  const interrupt = () => {
    unlinkSync(lock);
    process.exit(130);
  };
  process.once('SIGINT', interrupt);
  try {
    const record = status(root, id);
    if (job !== undefined) {
      check(record.state === 'unconfirmed' && !record.jobId && validJob(job), '仅允许对未确认记录补录已核实的任务 ID');
      record.jobId = job;
      record.state = 'submitted';
      save(dir, record);
    }
    if (['archived', 'failed'].includes(record.state)) return record;
    check(validJob(record.jobId), '提交结果未知，需先核账再用 --job 补录任务 ID');
    for (let attempt = 0; attempt < 90; attempt++) {
      if (attempt) await wait(10000);
      const result = await api.query(record.params.model, record.jobId);
      check(['queued', 'in_progress', 'failed', 'completed'].includes(result?.status), '未知任务状态，保留记录供恢复');
      record.state = result.status;
      record.checkedAt = now();
      if (Number.isSafeInteger(result.result_credit_consumed) && result.result_credit_consumed >= 0) {
        record.actualCredits = result.result_credit_consumed;
      }
      save(dir, record);
      log(`${id}：${record.state}`);
      if (record.state === 'completed') await archive(dir, record, result.data, api);
      if (once || ['archived', 'failed'].includes(record.state)) return record;
    }
    throw new Error('轮询已暂停，请用 resume 继续查询');
  } finally {
    process.off('SIGINT', interrupt);
    unlinkSync(lock);
  }
}
