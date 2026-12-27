import motionContractRaw from '../../../tools/motion-pipeline/motion-contract.json';
import vfxPresetsRaw from '../../../tools/motion-pipeline/recipes/wuxia/vfx-presets.json';
import wuxiaArtsRaw from '../../../tools/motion-pipeline/recipes/wuxia/wuxia-arts.json';
import motionManifestRaw from '../../visual-a01/motions-male-01/manifest.json';
import type { CharacterRecipeV1, WeaponFamilyId } from './characterModular';

export type QualityTierId = 'low' | 'medium' | 'high' | 'ultra';
export type WuxiaFourStateEffect = 'plain' | 'whiff' | 'block' | 'hit';

export interface VfxQualityPolicyEntry {
  trail: boolean;
  wave: boolean;
  afterimage: boolean;
  sparkScale: number;
}

export interface VfxPresetV1 {
  id: string;
  name: string;
  weaponFamily: WeaponFamilyId | 'any';
  anticipation: { color: string; intensity: number; radiusM: number };
  trail: {
    coreColor: string;
    edgeColor: string;
    opacity: number;
    maxSamples: number;
    widthScale: number;
    crescentWave: boolean;
    waveRadiusM: number;
  };
  impact: {
    flashColor: string;
    sparkColor: string;
    sparkCount: number;
    hitstopMs: number;
    shockwaveRadiusM: number;
  };
  block: {
    ringColor: string;
    sparkColor: string;
    sparkCount: number;
    ringRadiusM: number;
  };
  aftermath: {
    afterimageColor: string;
    afterimageCount: number;
    fadeMs: number;
  };
  qualityPolicy: Record<QualityTierId, VfxQualityPolicyEntry>;
}

export interface WuxiaMoveV1 {
  moveId: string;
  name: string;
  motionId: string;
  vfxPresetId: string;
  lightPhase: number;
  contactPhase: number;
  cancelWindowStart: number;
  fadePhase: number;
  hitstopMs: number;
  cooldownMs: number;
  rangeM: number;
  hitArcDeg: number;
  damagePreview: number;
}

export interface WuxiaArtV1 {
  id: string;
  name: string;
  school: string;
  weaponFamily: WeaponFamilyId | 'any';
  description: string;
  moves: WuxiaMoveV1[];
}

export interface MotionManifestClipEntry {
  motionId: string;
  label: string;
  weaponFamily: WeaponFamilyId | 'any';
  durationSec: number;
  frameCount: number;
  loop: boolean;
  file: string;
  bytes: number;
  sha256: string;
  qa: {
    passed: boolean;
    sampleRateHz: number;
    maxSolePenetrationM: number;
    maxWristStepDeg: number;
  };
}

export const MOTIONS_ASSETS_BASE_URL = '/visual-a01/motions-male-01/';
export const MOTION_CONTRACT = motionContractRaw;
export const VFX_PRESETS = (vfxPresetsRaw as { presets: Record<string, VfxPresetV1> }).presets;
export const WUXIA_ARTS = (wuxiaArtsRaw as { arts: Record<string, WuxiaArtV1> }).arts;
export const MOTION_MANIFEST = motionManifestRaw as {
  schema: string;
  rigPreset: string;
  sampleRateHz: number;
  clips: Record<string, MotionManifestClipEntry>;
};

export const FOUR_STATE_LABELS: Record<WuxiaFourStateEffect, string> = {
  plain: '素招（关特效）',
  whiff: '挥空（剑轨/刀罡）',
  block: '格挡（金属火星）',
  hit: '命中（爆闪+顿帧）',
};

export const QUALITY_TIER_LABELS: Record<QualityTierId, string> = {
  low: '流畅（关闭拖尾保留落点）',
  medium: '均衡（标准拖尾）',
  high: '高清（拖尾+刀罡+残影）',
  ultra: '极致（全特效增强）',
};

export function cloneWuxiaArt(art: WuxiaArtV1): WuxiaArtV1 {
  return {
    ...art,
    moves: art.moves.map((m) => ({ ...m })),
  };
}

/** 校验单门武学与全部招式的轨道引用、VFX 预设、节拍顺序与数值边界。 */
export function validateWuxiaArt(art: WuxiaArtV1): string[] {
  const errors: string[] = [];
  if (!art.id || !art.name) errors.push('武学缺少 id 或 name');
  if (!art.moves.length) errors.push(`武学 ${art.id} 至少需要 1 个招式`);

  for (const move of art.moves) {
    if (!MOTION_MANIFEST.clips[move.motionId]) {
      errors.push(`招式 ${move.moveId} 引用了未烘焙的动作轨道: ${move.motionId}`);
    }
    if (!VFX_PRESETS[move.vfxPresetId]) {
      errors.push(`招式 ${move.moveId} 引用了未知 VFX 预设: ${move.vfxPresetId}`);
    }
    if (!(move.lightPhase > 0 && move.lightPhase < move.contactPhase && move.contactPhase < 1)) {
      errors.push(`招式 ${move.moveId} 起光/接触相位顺序非法 (${move.lightPhase} / ${move.contactPhase})`);
    }
    if (!(move.contactPhase < move.cancelWindowStart && move.cancelWindowStart <= 1)) {
      errors.push(`招式 ${move.moveId} 取消窗口须晚于接触帧 (${move.cancelWindowStart} <= ${move.contactPhase})`);
    }
    if (!(move.fadePhase > move.contactPhase && move.fadePhase <= 1)) {
      errors.push(`招式 ${move.moveId} 消退相位须晚于接触帧 (${move.fadePhase})`);
    }
    if (move.hitstopMs < 0 || move.hitstopMs > 250) {
      errors.push(`招式 ${move.moveId} 顿帧时长超限 (0~250ms): ${move.hitstopMs}`);
    }
  }
  return errors;
}

/** 校验角色外观配方的武器族与目标武学是否兼容（避免持刀强使剑法或空手使兵器技）。 */
export function checkArtRoleCompatibility(
  art: WuxiaArtV1,
  role: CharacterRecipeV1
): { compatible: boolean; reason: string } {
  if (art.weaponFamily === 'any') {
    return { compatible: true, reason: '通用武学（适配全部武器族与空手）' };
  }
  if (art.weaponFamily === role.weaponFamily) {
    return { compatible: true, reason: `武器族匹配（${art.weaponFamily}）` };
  }
  return {
    compatible: false,
    reason: `武器族不匹配：武学「${art.name}」要求 ${art.weaponFamily}，当前角色「${role.name}」持 ${role.weaponFamily}`,
  };
}
