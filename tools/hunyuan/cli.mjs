import { assetsRoot } from '../assets-root.mjs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { check, inspectGlb, MiB, readBounded } from './assets.mjs';
import { loadPlan } from './plan.mjs';
import { importStudio, resume, status, submit } from './jobs.mjs';
import { tokenHub } from './tokenhub.mjs';

const root = resolve(assetsRoot, 'source/hunyuan');
const help = `混元 3D 离线道具工具（从仓库根运行 node tools/hunyuan/cli.mjs）
  plan <清单.json>                                      离线检查与估算
  inspect <模型.glb>                                    离线检查模型
  studio <模型.glb> <资产ID> --source <来源说明>          归档网页导出的原件
  status <资产ID>                                       离线读取记录，校验成品
  submit <清单.json> <资产ID> --free <可用积分> --postpaid-off  提交一件并等待归档
  resume <资产ID> [--job <已核实任务ID>] [--once]        只查询和下载，绝不重提
仅 submit 和 resume 联网。--postpaid-off 表示已人工确认后付费关闭，不会修改账号设置。`;

function show(record) {
  const { id, state, params, estimate, actualCredits, glb, preview, startedAt, archivedAt } = record;
  if (params.model === 'Studio') console.log({ id, state, source: record.source, archivedAt });
  else console.log({ id, state, model: params.model, estimate, actualCredits: actualCredits ?? '未回报', startedAt, archivedAt });
  if (glb || record.fbx) console.log('模型：', glb ?? record.fbx);
  if (state === 'archived') console.log(`归档：${resolve(root, id)}，预览：${preview?.name ?? '未提供'}`);
  if (state === 'failed') process.exitCode = 1;
}

async function main([command, ...args]) {
  if (!command || command === '--help') return console.log(help);
  const options = {
    plan: {}, inspect: {}, status: {}, studio: { source: { type: 'string' } },
    submit: { free: { type: 'string' }, 'postpaid-off': { type: 'boolean' } },
    resume: { job: { type: 'string' }, once: { type: 'boolean' } },
  };
  check(Object.hasOwn(options, command), help);
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: options[command] });
  check(positionals.length === (['submit', 'studio'].includes(command) ? 2 : 1), help);
  const [target, id] = positionals;
  if (command === 'studio') return show(importStudio(root, target, id, values.source));
  if (command === 'inspect') return console.log(inspectGlb(readBounded(target, 256 * MiB)));
  if (command === 'status') return show(status(root, target));
  if (command === 'plan') {
    const { tasks, totals, budget } = loadPlan(target);
    for (const task of tasks) {
      console.log(`${task.id} | ${task.params.model} | ${task.input.image ?? task.input.parent ?? '文字'} | ${task.estimate} 积分`);
    }
    for (const [model, amount] of Object.entries(totals)) console.log(`${model} 预估 ${amount} / 清单上限 ${budget[model]}`);
    return console.log('离线估算，未查询余额、未提交。');
  }
  const api = tokenHub(process.env.TOKENHUB_API_KEY);
  if (command === 'resume') return show(await resume(root, target, api, values));
  check(/^\d+$/.test(values.free), '请用 --free 填写本次核实的可用免费积分');
  await submit(root, target, id, { free: Number(values.free), postpaidOff: values['postpaid-off'] }, api);
  console.log(`${id} 已提交；中断后请使用 resume ${id}`);
  show(await resume(root, id, api));
}

try { await main(process.argv.slice(2)); }
catch (error) {
  console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? help : error.message);
  process.exitCode = 1;
}
