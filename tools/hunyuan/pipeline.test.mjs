import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inspectGlb } from './assets.mjs';
import { loadPlan } from './plan.mjs';
import { importStudio, resume, status, submit } from './jobs.mjs';
import { tokenHub } from './tokenhub.mjs';

const model = 'hy-3d-3.6';
const id = 'test-stone-v1';
const options = { free: 50, postpaidOff: true };
const job = '1472100000000000001';
const glb = readFileSync(resolve(import.meta.dirname, '../../game-web-client/public/assets/models/props/stone-lantern.glb'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Zs0AAAAASUVORK5CYII=', 'base64');
const link = 'https://test.cos.ap-guangzhou.myqcloud.com/model.glb?signature=private-test';
const done = { status: 'completed', result_credit_consumed: 45, data: [
  { type: 'obj', url: 'https://example.invalid/file.zip' },
  { type: 'GLB', url: link, preview_image_url: link.replace('model.glb', 'preview.png') },
] };
const quiet = { once: true, log() {} };

test('派生绑定只提交已核验的上游，归档不保留签名链接，拒绝损坏的 FBX', async t => {
  const {root,file,plan,write}=workspace(t);
  const child='test-rig-v1';
  plan.budget['hy-3d-rigging']=10;
  plan.tasks.push({id:child,model:'hy-3d-rigging',parent:id,source:'检查行走绑定'});
  write();
  const api={submit:async()=>({id:job}),query:async()=>done,download:async url=>url===link?glb:png};
  await submit(root,file,id,options,api);
  await resume(root,id,api,quiet);
  await assert.rejects(submit(root,file,child,options,{...api,download:async()=>png}),/与归档不一致/);
  assert.equal(existsSync(join(root,child)),false);
  let body;
  await submit(root,file,child,options,{...api,submit:async value=>{body=value;return {id:job}}});
  assert.deepEqual(body,{model:'hy-3d-rigging',motion_type:23,file_3d:{url:link}});
  api.query=async()=>({...done,data:[{type:'FBX',url:link}]});
  await assert.rejects(resume(root,child,api,quiet),/无效 FBX/);
  api.download=async()=>Buffer.from('Kaydara FBX Binary  \x00\x1a\x00');
  await resume(root,child,api,quiet);
  const record=status(root,child);
  assert.equal(record.fbx.name,'model.fbx');
  assert.doesNotMatch(JSON.stringify(record),/private-test|https:/);
  writeFileSync(join(root,child,'model.fbx'),'损坏');
  assert.throws(()=>status(root,child),/校验失败/);
});

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'legend-hy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'plan.json');
  const root = join(dir, 'out');
  const task = { id, model, source: '本地测试', prompt: '石雕' };
  const plan = { budget: { [model]: 50 }, tasks: [task] };
  const write = () => writeFileSync(file, JSON.stringify(plan));
  write();
  return { dir, root, file, task, plan, write };
}

test('预算按模型累计，清单错误或免费余额不足时零请求、零占位', async t => {
  const { root, file, task, plan, write } = workspace(t);
  let calls = 0;
  const api = { submit: () => calls++ };
  await assert.rejects(submit(root, file, id, { free: 50 }, api), /后付费/);
  await assert.rejects(submit(root, file, id, { ...options, free: 49 }, api), /免费积分/);
  plan.tasks.push({ ...task, id: 'test-next-v1' });
  write();
  await assert.rejects(submit(root, file, id, options, api), /预算不足/);
  plan.tasks[1].id = id;
  write();
  assert.throws(() => loadPlan(file), /重复/);
  assert.equal(calls, 0);
  assert.equal(existsSync(root), false);
});

test('Studio 原件无需密钥即可离线归档，拒绝坏包和已占用修订', t => {
  const { root, dir } = workspace(t);
  const file = join(dir, 'input.glb');
  writeFileSync(file, glb.subarray(0, 64));
  assert.throws(() => importStudio(root, file, id, '工具验证'), /长度/);
  assert.equal(existsSync(root), false);
  writeFileSync(file, glb);
  const record = importStudio(root, file, id, '工具验证');
  assert.equal(record.jobId, undefined);
  assert.deepEqual(readFileSync(join(root, id, 'model.glb')), glb);
  assert.throws(() => importStudio(root, file, id, '重复'), /EEXIST/);
  assert.equal(status(root, id).source, '工具验证');
});

test('拒绝目录穿越、混合输入和未经核价的参数', t => {
  const { task, file, write } = workspace(t);
  task.image = '../test.png';
  write();
  assert.throws(() => loadPlan(file), /二选一/);
  delete task.prompt;
  write();
  assert.throws(() => loadPlan(file), /同目录/);
  task.tex_res = '8k';
  write();
  assert.throws(() => loadPlan(file), /未知字段/);
  assert.throws(() => status('.', '../test-v1'), /资产 ID/);
});

test('同时提交同一修订只有一份请求，超时不重发，补录字符串 ID 后只查询', async t => {
  const { root, file } = workspace(t);
  let calls = 0;
  const api = tokenHub('fake-secret', async (url, init) => {
    calls++;
    if (url.endsWith('/submit')) throw new Error('fake-secret');
    assert.deepEqual(JSON.parse(init.body), { model, id: job });
    return Response.json({ status: 'failed' });
  });
  const first = submit(root, file, id, options, api);
  const second = submit(root, file, id, options, api);
  await Promise.all([assert.rejects(first, /提交结果未确认：连接失败或超时。请先在控制台核账/), assert.rejects(second, /已占用/)]);
  await assert.rejects(resume(root, id, api, quiet), /核账/);
  assert.equal(calls, 1);
  assert.equal((await resume(root, id, api, { ...quiet, job })).state, 'failed');
  await resume(root, id, api, quiet);
  assert.equal(calls, 2);
});

test('模拟单图提交、轮询、下载、预览中断恢复和归档复核，不保存密钥、图片编码或签名链接', async t => {
  const { root, dir, file, task, write } = workspace(t);
  delete task.prompt;
  task.image = 'lion.png';
  writeFileSync(join(dir, task.image), png);
  write();
  const hits = [];
  let previewAttempts = 0;
  const api = tokenHub('fake-secret', async (url, init) => {
    const { hostname, pathname } = new URL(url);
    hits.push(pathname);
    assert.equal(init.redirect, 'error');
    if (hostname === 'tokenhub.tencentmaas.com') {
      assert.equal(init.headers.Authorization, 'Bearer fake-secret');
      const body = JSON.parse(init.body);
      if (pathname === '/v1/api/3d/submit') {
        assert.equal(body.image_base64, png.toString('base64'));
        assert.equal(body.enable_pbr, true);
        assert.equal(body.prompt, undefined);
        return Response.json({ id: job, status: 'queued' });
      }
      assert.deepEqual(body, { model, id: job });
      return Response.json(hits.length === 2 ? { status: 'in_progress' } : done);
    }
    assert.equal(init.headers, undefined);
    if (pathname === '/model.glb') return new Response(glb);
    if (!previewAttempts++) return new Response(null, { status: 503 });
    return new Response(png);
  });
  const result = await submit(root, file, id, { ...options, free: 45 }, api);
  assert.equal(result.estimate, 45);
  assert.equal((await resume(root, id, api, quiet)).state, 'in_progress');
  await assert.rejects(resume(root, id, api, quiet), /503/);
  assert.equal(status(root, id).state, 'completed');
  const record = await resume(root, id, api, quiet);
  assert.equal(record.state, 'archived');
  assert.equal(record.actualCredits, 45);
  assert.equal(record.glb.triangles, 39992);
  assert.equal(record.preview.name, 'preview.png');
  const count = hits.length;
  await resume(root, id, api, quiet);
  assert.equal(hits.length, count);
  assert.equal(hits.filter(path => path === '/model.glb').length, 1);
  const stored = readFileSync(join(root, id, 'record.json'), 'utf8');
  assert.doesNotMatch(stored, /private-test|fake-secret|iVBORw0KGgo|https:/);
  writeFileSync(join(root, id, 'model.glb'), '损坏');
  assert.throws(() => status(root, id), /校验失败/);
});

test('拒绝不可信的下载地址、响应超限、截断或伪造的模型，恢复不会创建第二个任务', async t => {
  const { root, file } = workspace(t);
  const api = tokenHub('fake-secret', async () => new Response(glb));
  await assert.rejects(async () => api.download('https://myqcloud.com.example.org/a', 32), /白名单/);
  await assert.rejects(api.download(link, 32), /大小限制/);
  assert.throws(() => inspectGlb(glb.subarray(0, -1)), /长度/);
  await submit(root, file, id, options, { submit: async () => ({ id: job }) });
  await assert.rejects(resume(root, id, { query: async () => done, download: async () => png }, quiet), /GLB/);
  assert.equal(existsSync(join(root, id, 'model.glb')), false);
  await assert.rejects(submit(root, file, id, options, api), /已占用/);
});

test('恢复锁保护在途查询，网络错误后释放，补录不能覆盖已知任务', async t => {
  const { root, file } = workspace(t);
  await submit(root, file, id, options, { submit: async () => ({ id: job }) });
  const pending = Promise.withResolvers();
  const api = { query: () => pending.promise };
  const first = resume(root, id, api, quiet);
  await assert.rejects(resume(root, id, api, quiet), /已有恢复进程/);
  pending.reject(new Error('查询超时'));
  await assert.rejects(first, /查询超时/);
  await assert.rejects(resume(root, id, api, { ...quiet, job: 'other' }), /补录/);
  assert.equal(status(root, id).jobId, job);
  const next = await resume(root, id, { query: async () => ({ status: 'queued' }) }, quiet);
  assert.equal(next.state, 'queued');
});
