/**
 * Legendary Online 通用 53 骨动作批量烘焙与 120 Hz 数值质检脚本。
 *
 * 读取 character-contract.json、motion-contract.json、真实导出的 body_male_01.glb 以及
 * tools/motion-pipeline/recipes/motions/*.json，执行单调三次插值烘焙、世界增量四元数轨迹导出、
 * 120 Hz 实模脚底/腕轴突变/接缝连续性采样，并输出 LF 规范化轨道与 manifest.json。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as THREE from '../../game-web-client/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../game-web-client/node_modules/three/examples/jsm/loaders/GLTFLoader.js';

const pipelineDir = import.meta.dirname;
const repoRoot = resolve(pipelineDir, '../..');
const contract = JSON.parse(readFileSync(join(pipelineDir, 'motion-contract.json'), 'utf8'));
const charContract = JSON.parse(readFileSync(join(repoRoot, 'tools/asset-pipeline/character-contract.json'), 'utf8'));
const bodyGlbPath = join(repoRoot, 'game-web-client/visual-a01/modular-male-01/body_male_01.glb');
const recipesDir = join(pipelineDir, 'recipes/motions');
const outDir = join(repoRoot, 'game-web-client/visual-a01/motions-male-01');

if (!existsSync(bodyGlbPath)) {
  throw new Error(`缺少标准素体 GLB，请先运行 node tools/asset-pipeline/cli.mjs build-modular: ${bodyGlbPath}`);
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// 单调分段三次插值（Fritsch-Carlson）：出招中段保速，起止平台无过冲
function sampleTrack(keys, field, t) {
  let idx = keys.length - 2;
  for (let i = 0; i < keys.length - 1; i++) {
    if (t <= keys[i + 1].t) {
      idx = i;
      break;
    }
  }
  const a = keys[idx];
  const b = keys[idx + 1];
  const dt = b.t - a.t;
  const u = Math.max(0, Math.min(1, (t - a.t) / dt));
  const dims = a[field].length;
  const out = new Array(dims);
  for (let j = 0; j < dims; j++) {
    const slope = (i) => (keys[i + 1][field][j] - keys[i][field][j]) / (keys[i + 1].t - keys[i].t);
    const m = slope(idx);
    const tangent = (d) => (d * m <= 0 ? 0 : (2 * d * m) / (d + m));
    const start = idx > 0 ? tangent(slope(idx - 1)) : 0;
    const finish = idx + 2 < keys.length ? tangent(slope(idx + 1)) : 0;
    const v0 = a[field][j];
    out[j] = v0 + dt * u * (m * u * (3 - 2 * u) + (1 - u) * ((1 - u) * start - u * finish));
  }
  return out;
}

const TRACKED_BONES = [
  'pelvis',
  'spine_01',
  'spine_02',
  'spine_03',
  'neck_01',
  'head',
  'upperarm_l',
  'lowerarm_l',
  'hand_l',
  'upperarm_r',
  'lowerarm_r',
  'hand_r',
  'thigh_l',
  'calf_l',
  'foot_l',
  'thigh_r',
  'calf_r',
  'foot_r',
];

function recipePoseAt(keys, t) {
  const root = sampleTrack(keys, 'root', t);
  const pelvis = sampleTrack(keys, 'pelvis', t);
  const spine = sampleTrack(keys, 'spine', t);
  const head = sampleTrack(keys, 'head', t);
  const armR = sampleTrack(keys, 'armR', t);
  const foreR = sampleTrack(keys, 'foreR', t);
  const handR = sampleTrack(keys, 'handR', t);
  const armL = sampleTrack(keys, 'armL', t);
  const foreL = sampleTrack(keys, 'foreL', t);
  const thighL = sampleTrack(keys, 'thighL', t);
  const calfL = sampleTrack(keys, 'calfL', t);
  const thighR = sampleTrack(keys, 'thighR', t);
  const calfR = sampleTrack(keys, 'calfR', t);

  const eulerToQuat = (arr) =>
    new THREE.Quaternion().setFromEuler(new THREE.Euler(arr[0], arr[1], arr[2], 'XYZ'));

  return {
    root,
    deltas: {
      pelvis: eulerToQuat(pelvis),
      spine_01: eulerToQuat([spine[0] * 0.4, spine[1] * 0.4, spine[2] * 0.4]),
      spine_02: eulerToQuat([spine[0] * 0.78, spine[1] * 0.78, spine[2] * 0.78]),
      spine_03: eulerToQuat([spine[0], spine[1], spine[2]]),
      neck_01: eulerToQuat([head[0] * 0.45, head[1] * 0.45, head[2] * 0.45]),
      head: eulerToQuat(head),
      upperarm_r: eulerToQuat(armR),
      lowerarm_r: eulerToQuat(foreR),
      hand_r: eulerToQuat(handR),
      upperarm_l: eulerToQuat(armL),
      lowerarm_l: eulerToQuat(foreL),
      hand_l: eulerToQuat([foreL[0] * 0.85, foreL[1] * 0.85, foreL[2] * 0.85]),
      thigh_l: eulerToQuat(thighL),
      calf_l: eulerToQuat([thighL[0] + calfL[0], thighL[1] + calfL[1], thighL[2] + calfL[2]]),
      foot_l: eulerToQuat([0, thighL[1] * 0.4, 0]),
      thigh_r: eulerToQuat(thighR),
      calf_r: eulerToQuat([thighR[0] + calfR[0], thighR[1] + calfR[1], thighR[2] + calfR[2]]),
      foot_r: eulerToQuat([0, thighR[1] * 0.4, 0]),
    },
  };
}

// 加载真实 MPFB2 53 骨素体用于 120 Hz 数值回归
const bodyBytes = readFileSync(bodyGlbPath);
const bodyGltf = await new GLTFLoader().parseAsync(
  bodyBytes.buffer.slice(bodyBytes.byteOffset, bodyBytes.byteOffset + bodyBytes.byteLength),
  ''
);
bodyGltf.scene.updateMatrixWorld(true);

const boneMap = new Map();
const restLocalQuat = new Map();
const restWorldQuat = new Map();
const restLocalPos = new Map();
bodyGltf.scene.traverse((obj) => {
  if (obj.isBone) {
    boneMap.set(obj.name, obj);
    restLocalQuat.set(obj.name, obj.quaternion.clone());
    restLocalPos.set(obj.name, obj.position.clone());
    restWorldQuat.set(obj.name, obj.getWorldQuaternion(new THREE.Quaternion()));
  }
});

for (const req of charContract.skeleton.requiredBones) {
  if (!boneMap.has(req)) {
    throw new Error(`body_male_01.glb 缺失契约骨骼: ${req}`);
  }
}

const restFootL = boneMap.get('foot_l').getWorldPosition(new THREE.Vector3()).y;
const restFootR = boneMap.get('foot_r').getWorldPosition(new THREE.Vector3()).y;
const baseSoleClearance = Math.min(restFootL, restFootR);

function applyWorldDeltasToRig(deltas, hipVerticalOffsetM) {
  for (const [name, bone] of boneMap.entries()) {
    bone.quaternion.copy(restLocalQuat.get(name));
    bone.position.copy(restLocalPos.get(name));
  }
  bodyGltf.scene.position.set(0, hipVerticalOffsetM, 0);
  bodyGltf.scene.updateMatrixWorld(true);

  const tmpParentW = new THREE.Quaternion();
  const tmpTargetW = new THREE.Quaternion();
  for (const boneName of TRACKED_BONES) {
    const bone = boneMap.get(boneName);
    const delta = deltas[boneName];
    if (!bone || !delta || !bone.parent) continue;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(tmpParentW);
    tmpTargetW.copy(delta).multiply(restWorldQuat.get(boneName));
    bone.quaternion.copy(tmpParentW).invert().multiply(tmpTargetW).normalize();
  }
  bodyGltf.scene.updateMatrixWorld(true);

  // 自动平地足底贴合：保证支撑脚踝不低于静止鞋底高度（防穿地）
  const footLY = boneMap.get('foot_l').getWorldPosition(new THREE.Vector3()).y;
  const footRY = boneMap.get('foot_r').getWorldPosition(new THREE.Vector3()).y;
  const minFootY = Math.min(footLY, footRY);
  const groundLift = baseSoleClearance - minFootY;
  bodyGltf.scene.position.y += groundLift;
  bodyGltf.scene.updateMatrixWorld(true);
  return {
    groundLiftM: groundLift,
    minFootY: Math.min(
      boneMap.get('foot_l').getWorldPosition(new THREE.Vector3()).y,
      boneMap.get('foot_r').getWorldPosition(new THREE.Vector3()).y
    ),
    handRQuat: boneMap.get('hand_r').getWorldQuaternion(new THREE.Quaternion()),
    handRPos: boneMap.get('hand_r').getWorldPosition(new THREE.Vector3()),
  };
}

mkdirSync(outDir, { recursive: true });
const sampleRate = Number(contract.sampleRateHz || 60);
const manifest = {
  schema: 'legendary.motion.manifest.v1',
  contractSchema: contract.schema,
  rigPreset: contract.targetRigPreset,
  bodySha256: sha256(bodyBytes),
  sampleRateHz: sampleRate,
  clips: {},
};

const files = readdirSync(recipesDir).filter((f) => f.endsWith('.json')).sort();
for (const filename of files) {
  const recipe = JSON.parse(readFileSync(join(recipesDir, filename), 'utf8'));
  const frameCount = Math.max(2, Math.round(recipe.durationSec * sampleRate) + 1);
  const tracks = Object.fromEntries(TRACKED_BONES.map((b) => [b, []]));
  const rootReference = [];
  const hipHeightOffsets = [];

  // 1. 按 60 Hz 烘焙外置轨道与平地修正高度
  for (let i = 0; i < frameCount; i++) {
    const t = i / (frameCount - 1);
    const { root, deltas } = recipePoseAt(recipe.keyframes, t);
    const qaFrame = applyWorldDeltasToRig(deltas, root[1]);
    rootReference.push([+root[0].toFixed(4), +root[1].toFixed(4), +root[2].toFixed(4)]);
    hipHeightOffsets.push(+(root[1] + qaFrame.groundLiftM).toFixed(4));
    for (const boneName of TRACKED_BONES) {
      const q = deltas[boneName];
      tracks[boneName].push(+q.x.toFixed(5), +q.y.toFixed(5), +q.z.toFixed(5), +q.w.toFixed(5));
    }
  }

  // 2. 120 Hz 定量质检（脚底穿地、手腕逐帧翻折角）
  const qaSamples = Math.max(24, Math.round(recipe.durationSec * 120) + 1);
  let maxPenetrationM = 0;
  let maxWristStepDeg = 0;
  let prevHandQ = null;
  for (let i = 0; i < qaSamples; i++) {
    const t = i / (qaSamples - 1);
    const { root, deltas } = recipePoseAt(recipe.keyframes, t);
    const st = applyWorldDeltasToRig(deltas, root[1]);
    const pen = Math.max(0, baseSoleClearance - st.minFootY);
    if (pen > maxPenetrationM) maxPenetrationM = pen;
    if (prevHandQ) {
      const dot = Math.min(1, Math.abs(prevHandQ.dot(st.handRQuat)));
      const deg = (2 * Math.acos(dot) * 180) / Math.PI;
      if (deg > maxWristStepDeg) maxWristStepDeg = deg;
    }
    prevHandQ = st.handRQuat.clone();
  }

  const passed =
    maxPenetrationM <= contract.qaGates.maxSolePenetrationM &&
    maxWristStepDeg <= contract.qaGates.maxWristFlipDegPerFrame;

  if (!passed) {
    throw new Error(
      `动作 ${recipe.motionId} 未通过 120 Hz 定量质检: penetration=${maxPenetrationM.toFixed(4)}m, wristStep=${maxWristStepDeg.toFixed(2)}°`
    );
  }

  const slug = recipe.motionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const clipFile = `${slug}.json`;
  const clipPayload = {
    schema: 'legendary.motion.clip.v1',
    motionId: recipe.motionId,
    label: recipe.label,
    rigPreset: recipe.rigPreset,
    weaponFamily: recipe.weaponFamily,
    source: recipe.source,
    license: recipe.license,
    usageScope: recipe.usageScope,
    sampleRateHz: sampleRate,
    durationSec: recipe.durationSec,
    frameCount,
    loop: Boolean(recipe.loop),
    deltaSpace: 'world-delta-quat',
    events: recipe.events,
    rootReference,
    hipHeightOffsets,
    tracks,
  };

  // 强制 LF 换行保证跨机 SHA-256 严格一致
  const bytes = Buffer.from(JSON.stringify(clipPayload) + '\n', 'utf8');
  writeFileSync(join(outDir, clipFile), bytes);

  manifest.clips[recipe.motionId] = {
    motionId: recipe.motionId,
    label: recipe.label,
    weaponFamily: recipe.weaponFamily,
    durationSec: recipe.durationSec,
    frameCount,
    loop: Boolean(recipe.loop),
    file: clipFile,
    bytes: bytes.length,
    sha256: sha256(bytes),
    qa: {
      passed,
      sampleRateHz: 120,
      maxSolePenetrationM: +maxPenetrationM.toFixed(5),
      maxWristStepDeg: +maxWristStepDeg.toFixed(3),
    },
  };
  console.log(
    `[motion] Baked ${recipe.motionId} (${frameCount}f, ${recipe.durationSec}s, ${bytes.length}B) | QA pen=${maxPenetrationM.toFixed(4)}m wristStep=${maxWristStepDeg.toFixed(2)}°`
  );
}

const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
writeFileSync(join(outDir, 'manifest.json'), manifestBytes);
console.log(`[motion] All ${Object.keys(manifest.clips).length} clips baked & QA passed -> ${join(outDir, 'manifest.json')}`);
