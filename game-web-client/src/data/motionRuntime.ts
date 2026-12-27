/**
 * 工作台、大世界和后续联机表现共用的动作语义边界。
 *
 * 这里登记的是“表现合同”，不承载伤害、位移或奖励。客户端可以用它采样
 * 骨骼和剑光；服务端仍需按自己的 Tick 规则裁决命中与最终坐标。
 */
export type WorldMotionKind = 'combo' | 'dash';

export interface MotionCue {
  motionId: string;
  moveId: string;
  weaponFamily: 'one-hand-sword';
  contactPhase: number;
  cancelWindowStart: number;
  rootReference: 'world-authoritative';
  trailSamples: 'grip-tip';
}

const WORLD_MOTION_CUES: Readonly<Record<WorldMotionKind, readonly MotionCue[]>> = {
  combo: [
    { motionId: 'liuyun.fuyun.v1', moveId: 'fuyun', weaponFamily: 'one-hand-sword', contactPhase: .52, cancelWindowStart: .78, rootReference: 'world-authoritative', trailSamples: 'grip-tip' },
    { motionId: 'liuyun.chuanlin.v1', moveId: 'chuanlin', weaponFamily: 'one-hand-sword', contactPhase: .52, cancelWindowStart: .8, rootReference: 'world-authoritative', trailSamples: 'grip-tip' },
    { motionId: 'liuyun.huifeng.v1', moveId: 'huifeng', weaponFamily: 'one-hand-sword', contactPhase: .52, cancelWindowStart: .84, rootReference: 'world-authoritative', trailSamples: 'grip-tip' },
  ],
  dash: [
    { motionId: 'q1.dash.v1', moveId: 'dash', weaponFamily: 'one-hand-sword', contactPhase: .52, cancelWindowStart: .86, rootReference: 'world-authoritative', trailSamples: 'grip-tip' },
  ],
};

function assertCue(cue: MotionCue): MotionCue {
  if (!cue.motionId || !cue.moveId || cue.weaponFamily !== 'one-hand-sword' || cue.rootReference !== 'world-authoritative' || cue.trailSamples !== 'grip-tip') {
    throw new Error(`动作合同字段无效: ${cue.motionId}`);
  }
  if (cue.contactPhase <= 0 || cue.contactPhase >= 1 || cue.cancelWindowStart <= cue.contactPhase || cue.cancelWindowStart > 1) {
    throw new Error(`动作相位无效: ${cue.motionId}`);
  }
  return cue;
}

for (const cues of Object.values(WORLD_MOTION_CUES)) {
  for (const cue of cues) assertCue(cue);
}

/** 按当前连击步骤取得表现合同；不存在的步骤回退到第一式。 */
export function getWorldMotionCue(kind: WorldMotionKind, step = 1): MotionCue {
  const cues = WORLD_MOTION_CUES[kind];
  return cues[Math.max(0, Math.min(cues.length - 1, step - 1))];
}

/** 仅用于将模型播放器的相位转换为可比较的接触/取消窗口。 */
export function isMotionContactPhase(cue: MotionCue, phase: number): boolean {
  return phase >= cue.contactPhase;
}

export function canCancelMotion(cue: MotionCue, phase: number): boolean {
  return phase >= cue.cancelWindowStart;
}
