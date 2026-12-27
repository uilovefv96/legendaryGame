import * as THREE from 'three';
import {
  MOTION_MANIFEST,
  MOTIONS_ASSETS_BASE_URL,
} from '../../data/wuxiaArts';
import type { AssembledModularCharacter } from './characterAssembler';

export interface BakedMotionClipV1 {
  schema: 'legendary.motion.clip.v1';
  motionId: string;
  label: string;
  rigPreset: string;
  weaponFamily: string;
  sampleRateHz: number;
  durationSec: number;
  frameCount: number;
  loop: boolean;
  deltaSpace: 'world-delta-quat';
  events: {
    lightPhase: number;
    contactPhase: number;
    cancelWindowStart: number;
    fadePhase: number;
  };
  rootReference: Array<[number, number, number]>;
  hipHeightOffsets?: number[];
  tracks: Record<string, number[]>;
}

const clipCache = new Map<string, Promise<BakedMotionClipV1>>();

export async function loadBakedMotionClip(motionId: string): Promise<BakedMotionClipV1> {
  const entry = MOTION_MANIFEST.clips[motionId];
  if (!entry) {
    throw new Error(`未在动作清单中找到轨道: ${motionId}`);
  }
  const url = `${MOTIONS_ASSETS_BASE_URL}${entry.file}`;
  let pending = clipCache.get(url);
  if (!pending) {
    pending = fetch(url).then(async (res) => {
      if (!res.ok) throw new Error(`加载动作轨道失败 (${res.status}): ${url}`);
      return (await res.json()) as BakedMotionClipV1;
    });
    clipCache.set(url, pending);
  }
  return pending;
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

/**
 * 确定性采样烘焙轨道在归一化相位 phase ∈ [0, 1] 的全部骨骼世界增量四元数与平地高度偏移。
 * 支持任意倍速、暂停、逐帧反向拖动，零累计误差。
 */
export function sampleBakedClipAtPhase(
  clip: BakedMotionClipV1,
  phase: number,
  outDeltas: Record<string, THREE.Quaternion>
): { hipOffsetY: number; rootRef: [number, number, number] } {
  const clamped = Math.max(0, Math.min(1, phase));
  const fExact = clamped * (clip.frameCount - 1);
  const i0 = Math.floor(fExact);
  const i1 = Math.min(clip.frameCount - 1, i0 + 1);
  const alpha = fExact - i0;

  for (const [boneName, flat] of Object.entries(clip.tracks)) {
    const o0 = i0 * 4;
    const o1 = i1 * 4;
    qa.set(flat[o0], flat[o0 + 1], flat[o0 + 2], flat[o0 + 3]);
    qb.set(flat[o1], flat[o1 + 1], flat[o1 + 2], flat[o1 + 3]);
    let target = outDeltas[boneName];
    if (!target) {
      target = new THREE.Quaternion();
      outDeltas[boneName] = target;
    }
    target.copy(qa).slerp(qb, alpha).normalize();
  }

  const h0 = clip.hipHeightOffsets?.[i0] ?? 0;
  const h1 = clip.hipHeightOffsets?.[i1] ?? 0;
  const r0 = clip.rootReference[i0] ?? [0, 0, 0];
  const r1 = clip.rootReference[i1] ?? [0, 0, 0];
  return {
    hipOffsetY: h0 + (h1 - h0) * alpha,
    rootRef: [
      r0[0] + (r1[0] - r0[0]) * alpha,
      r0[1] + (r1[1] - r0[1]) * alpha,
      r0[2] + (r1[2] - r0[2]) * alpha,
    ],
  };
}

/** 将烘焙轨道直接应用到任意共享 53 骨模块化角色实例。 */
export function applyBakedClipToModularActor(
  actor: AssembledModularCharacter,
  clip: BakedMotionClipV1,
  phase: number,
  scratchDeltas: Record<string, THREE.Quaternion>
): { hipOffsetY: number; rootRef: [number, number, number] } {
  const sampled = sampleBakedClipAtPhase(clip, phase, scratchDeltas);
  actor.applyWorldDeltaFrame(scratchDeltas, sampled.hipOffsetY);
  return sampled;
}
