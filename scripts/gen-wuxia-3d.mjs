#!/usr/bin/env node
/**
 * 腾讯云「混元生 3D (ai3d)」本地一键资产生产脚本。
 *
 * 用法示例：
 *   node scripts/gen-wuxia-3d.mjs \
 *     --name sword \
 *     --prompt "中国古风青霜宝剑，细长锋利剑身，鎏金护手，深青缠绳剑柄，高精写实PBR金属质感，无底座" \
 *     --out game-web-client/public/assets/models/weapons/sword.glb \
 *     --ratio 0.08
 *
 * 密钥自动从项目根目录 `.env.local` 读取（TENCENT_SECRET_ID / TENCENT_SECRET_KEY），禁止硬编码。
 */
import { assetsRoot } from '../tools/assets-root.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const HOST = 'ai3d.tencentcloudapi.com';
const SERVICE = 'ai3d';
const VERSION = '2025-05-13';
const REGION = 'ap-guangzhou';

function loadEnvLocal(rootDir) {
  const envPath = path.join(rootDir, '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const cur = argv[i];
    if (cur.startsWith('--')) {
      const k = cur.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[k] = next;
        i++;
      } else {
        args[k] = 'true';
      }
    }
  }
  return args;
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function hmacSha256(key, msg, encoding) {
  const h = crypto.createHmac('sha256', key).update(msg, 'utf8');
  return encoding ? h.digest(encoding) : h.digest();
}

/** 标准腾讯云 API v3 (TC3-HMAC-SHA256) 请求封装，零第三方依赖。 */
async function callTencentAi3d(action, payload, secretId, secretKey) {
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);

  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${HOST}\nx-tc-action:${action.toLowerCase()}\n`;
  const signedHeaders = 'content-type;host;x-tc-action';
  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    sha256Hex(body),
  ].join('\n');

  const credentialScope = `${date}/${SERVICE}/tc3_request`;
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(timestamp),
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const secretDate = hmacSha256(`TC3${secretKey}`, date);
  const secretService = hmacSha256(secretDate, SERVICE);
  const secretSigning = hmacSha256(secretService, 'tc3_request');
  const signature = hmacSha256(secretSigning, stringToSign, 'hex');

  const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(`https://${HOST}/`, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Type': 'application/json; charset=utf-8',
      Host: HOST,
      'X-TC-Action': action,
      'X-TC-Timestamp': String(timestamp),
      'X-TC-Version': VERSION,
      'X-TC-Region': REGION,
    },
    body,
  });

  const data = await res.json();
  if (!res.ok || data.Response?.Error) {
    const err = data.Response?.Error;
    throw new Error(`Tencent AI3D ${action} failed: ${err ? `${err.Code} - ${err.Message}` : res.statusText}`);
  }
  return data.Response;
}

async function downloadFile(url, destPath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buf);
  return buf.length;
}

async function main() {
  const rootDir = process.cwd();
  loadEnvLocal(rootDir);

  const secretId = process.env.TENCENT_SECRET_ID;
  const secretKey = process.env.TENCENT_SECRET_KEY;
  if (!secretId || !secretKey) {
    console.error('缺少 TENCENT_SECRET_ID 或 TENCENT_SECRET_KEY，请在项目根目录 .env.local 中配置。');
    process.exit(1);
  }

  const args = parseArgs(process.argv);
  const name = args.name || `wuxia-${Date.now()}`;
  const prompt = args.prompt;
  const model = args.model || '3.0';
  const ratio = args.ratio || '0.03';
  const outPath = args.out
    ? path.resolve(rootDir, args.out)
    : path.join(rootDir, 'game-web-client', 'public', 'assets', 'models', `${name}.glb`);

  if (!prompt) {
    console.error('请通过 --prompt 指定中文 3D 模型生成描述。');
    process.exit(1);
  }

  console.log(`[1/4] 提交腾讯云混元生 3D 任务 (${name}, Model=${model})...`);
  const submit = await callTencentAi3d(
    'SubmitHunyuanTo3DProJob',
    { Prompt: prompt, Model: model, EnablePBR: true },
    secretId,
    secretKey
  );
  const jobId = submit.JobId;
  console.log(`      JobId = ${jobId}`);

  console.log('[2/4] 轮询生成状态...');
  let glbUrl = '';
  for (let attempt = 1; attempt <= 90; attempt++) {
    await new Promise((r) => setTimeout(r, 5000));
    const q = await callTencentAi3d('QueryHunyuanTo3DProJob', { JobId: jobId }, secretId, secretKey);
    process.stdout.write(`      #${attempt} status=${q.Status}\n`);
    if (q.Status === 'DONE') {
      const files = q.ResultFile3Ds || [];
      const glbEntry = files.find((f) => String(f.Type).toUpperCase() === 'GLB') || files[0];
      if (!glbEntry?.Url) throw new Error('任务已完成但未返回 3D 文件 URL');
      glbUrl = glbEntry.Url;
      break;
    }
    if (q.Status === 'FAIL') {
      throw new Error(`混元 3D 生成失败：${q.ErrorMessage || q.ErrorCode || 'unknown'}`);
    }
  }
  if (!glbUrl) throw new Error('轮询超时（超过 7.5 分钟）');

  const rawDir = path.join(assetsRoot, 'work', 'api-downloads');
  fs.mkdirSync(rawDir, { recursive: true });
  const rawGlb = path.join(rawDir, `${name}-raw.glb`);

  console.log(`[3/4] 下载原始模型 -> ${rawGlb}`);
  const rawBytes = await downloadFile(glbUrl, rawGlb);
  console.log(`      原始大小: ${(rawBytes / 1024 / 1024).toFixed(2)} MB`);

  console.log(`[4/4] 自动减面与 WebP 贴图压缩 -> ${outPath}`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  execFileSync(
    'npx',
    [
      '--yes',
      '@gltf-transform/cli',
      'optimize',
      rawGlb,
      outPath,
      '--simplify',
      'true',
      '--simplify-ratio',
      String(ratio),
      '--simplify-error',
      '0.01',
      '--texture-size',
      '1024',
      '--texture-compress',
      'webp',
      '--compress',
      'false',
    ],
    { stdio: 'inherit', shell: true }
  );

  const finalBytes = fs.statSync(outPath).size;
  console.log(`完成！最终游戏级 GLB: ${outPath} (${(finalBytes / 1024 / 1024).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
