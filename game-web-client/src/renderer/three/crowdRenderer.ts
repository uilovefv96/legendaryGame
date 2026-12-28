import * as THREE from 'three';
import type { CrowdBubbleData, CrowdActorFrame, CrowdSpeechKind, SmallAnimalSpecies } from '../../world/crowdTypes';
import { applyIndependentLightTint, computeActorLightTint } from './courtCrowd';
import { createSlantedShadowTexture } from './ThreeWorldActors';
import { applyWuxiaPose, type WuxiaRig } from './wuxiaRig';

/** 投影到屏幕坐标系后的轻量气泡数据，供 HUD 浮层高清渲染 */
export interface ProjectedCrowdBubble {
  actorId: string;
  speakerName: string;
  text: string;
  kind: CrowdSpeechKind;
  screenX: number;
  screenY: number;
  opacity: number;
}

export interface CrowdBubbleProjectionView {
  camX: number;
  camY: number;
  zoom: number;
  viewW: number;
  viewH: number;
}

/**
 * 纯函数：将带高差 headLiftPx 的世界气泡坐标投影到屏幕像素坐标，并剔除视口外或完全透明的气泡。
 */
export function projectCrowdBubbles(
  bubbles: ReadonlyArray<CrowdBubbleData>,
  view: CrowdBubbleProjectionView
): ProjectedCrowdBubble[] {
  const margin = 96;
  const out: ProjectedCrowdBubble[] = [];
  for (const b of bubbles) {
    if (b.opacity <= 0.01) continue;
    const screenX = view.viewW * 0.5 + (b.worldX - view.camX) * view.zoom;
    const screenY = view.viewH * 0.5 + (b.worldY - view.camY) * view.zoom - b.headLiftPx * view.zoom;
    if (
      screenX < -margin ||
      screenX > view.viewW + margin ||
      screenY < -margin ||
      screenY > view.viewH + margin
    ) {
      continue;
    }
    out.push({
      actorId: b.actorId,
      speakerName: b.speakerName,
      text: b.text,
      kind: b.kind,
      screenX: Number(screenX.toFixed(1)),
      screenY: Number(screenY.toFixed(1)),
      opacity: Math.max(0, Math.min(1, b.opacity)),
    });
  }
  return out;
}

export interface CrowdModularCharacterHandle {
  object: THREE.Object3D;
  applyPose?: (mode: 'idle' | 'walk' | 'ready', elapsedSec: number, windSway?: number) => void;
  dispose?: () => void;
}

export interface CrowdRendererOptions {
  shadowTex?: THREE.Texture;
  /** 桥面/地形高差采样回调（当 frame.liftPx 未提供时兜底） */
  getElevationPx?: (wx: number, wy: number) => number;
  /** 可选行波风场采样回调，驱动模块化角色衣袍/上身随风微动 */
  sampleWindSway?: (wx: number, wy: number) => number;
  /** 可选主角/镜头焦点的世界坐标采样回调（用于区分近中景 60Hz 与极远景降频） */
  getFocusPoint?: () => { x: number; y: number } | null;
  /** 极远景降频距离阈值（逻辑像素，默认 720；阈值内所有视口可见角色始终 60Hz 流畅更新） */
  farThrottleDistancePx?: number;
  /** 可选异步高模换装挂接（支持返回裸 Object3D 或带 53 骨姿态驱动与专属 dispose 的句柄） */
  loadModularAppearance?: (
    actorId: string,
    appearanceId: string,
    bodyPreset: 'male_01' | 'female_01'
  ) => Promise<THREE.Object3D | CrowdModularCharacterHandle | null>;
}

export interface CrowdRenderFoot {
  x: number;
  y: number;
  liftPx: number;
}

export interface CrowdRendererUpdateResult {
  feet: CrowdRenderFoot[];
  activeSkeletonUpdates: number;
  frozenSkipped: number;
}

export interface CrowdRendererController {
  update(
    frames: ReadonlyArray<CrowdActorFrame>,
    sampleLight: (wx: number, wy: number) => number,
    dt: number,
    focusPoint?: { x: number; y: number }
  ): CrowdRendererUpdateResult;
  dispose(): void;
}

interface NpcAppearancePalette {
  robeDark: number;
  robeLight: number;
  sash: number;
  trim: number;
  pants: number;
  hair: number;
  hasHat: boolean;
  hasCape: boolean;
  hasWeapon: boolean;
}

const APPEARANCE_PALETTES: Record<string, NpcAppearancePalette> = {
  'city-guard-sword-v1': {
    robeDark: 0x344b58,
    robeLight: 0xcbd4d4,
    sash: 0x9b7545,
    trim: 0x6f8b96,
    pants: 0x262e35,
    hair: 0x191c22,
    hasHat: true,
    hasCape: false,
    hasWeapon: true,
  },
  'market-vendor-peach-v1': {
    robeDark: 0x8f4d4b,
    robeLight: 0xf0dfce,
    sash: 0xc9965b,
    trim: 0xb67067,
    pants: 0x3d3030,
    hair: 0x1b191d,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'market-vendor-amber-v1': {
    robeDark: 0x6b533b,
    robeLight: 0xe8d9be,
    sash: 0xd19a47,
    trim: 0x9e7d52,
    pants: 0x352e28,
    hair: 0x282729,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'town-villager-brown-v1': {
    robeDark: 0x5c4f41,
    robeLight: 0xdad0bf,
    sash: 0x8a7452,
    trim: 0x7c6f5e,
    pants: 0x322d27,
    hair: 0x5d5a57,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'town-villager-indigo-v1': {
    robeDark: 0x394b5e,
    robeLight: 0xd6dfe4,
    sash: 0x9b7e51,
    trim: 0x687e91,
    pants: 0x242c36,
    hair: 0x181b21,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'town-woman-ochre-v1': {
    robeDark: 0x785a3f,
    robeLight: 0xeadcc7,
    sash: 0xb5864c,
    trim: 0x9d7a58,
    pants: 0x392f28,
    hair: 0x454242,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'town-woman-jade-v1': {
    robeDark: 0x3d665c,
    robeLight: 0xe5efe9,
    sash: 0xc9a86b,
    trim: 0x6fa192,
    pants: 0x283834,
    hair: 0x17191e,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'town-woman-cyan-v1': {
    robeDark: 0x4a6978,
    robeLight: 0xedf4f7,
    sash: 0xc29963,
    trim: 0x7ea5b5,
    pants: 0x2a363d,
    hair: 0x17191e,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'town-woman-ink-v1': {
    robeDark: 0x3a4254,
    robeLight: 0xe6e4ec,
    sash: 0xb59c6c,
    trim: 0x79849b,
    pants: 0x242834,
    hair: 0x15171d,
    hasHat: false,
    hasCape: true,
    hasWeapon: false,
  },
  'town-woman-swordsman-v1': {
    robeDark: 0x365b63,
    robeLight: 0xe4eff2,
    sash: 0xd4ad63,
    trim: 0x689aa3,
    pants: 0x232e33,
    hair: 0x161920,
    hasHat: false,
    hasCape: true,
    hasWeapon: true,
  },
  'tea-keeper-robe-v1': {
    robeDark: 0x52463a,
    robeLight: 0xe6decb,
    sash: 0xb08a50,
    trim: 0x8a7962,
    pants: 0x2f2a24,
    hair: 0x262426,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'town-scholar-blue-v1': {
    robeDark: 0x3c526e,
    robeLight: 0xebe8df,
    sash: 0x8db2c4,
    trim: 0x718aa6,
    pants: 0x29323d,
    hair: 0x171a20,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'traveler-cloak-v1': {
    robeDark: 0x454942,
    robeLight: 0xcfc9ba,
    sash: 0xa6804b,
    trim: 0x757b6d,
    pants: 0x2b2d29,
    hair: 0x191b1f,
    hasHat: true,
    hasCape: true,
    hasWeapon: true,
  },
  'herb-vendor-v1': {
    robeDark: 0x485e47,
    robeLight: 0xe3e0cf,
    sash: 0x9c8252,
    trim: 0x759171,
    pants: 0x2c342b,
    hair: 0x3a3938,
    hasHat: false,
    hasCape: false,
    hasWeapon: false,
  },
  'traveler-merchant-v1': {
    robeDark: 0x6b4738,
    robeLight: 0xdfd1bc,
    sash: 0xc9964c,
    trim: 0x997059,
    pants: 0x332722,
    hair: 0x2a2320,
    hasHat: true,
    hasCape: false,
    hasWeapon: false,
  },
};

const DEFAULT_PALETTE: NpcAppearancePalette = {
  robeDark: 0x565046,
  robeLight: 0xe3dac6,
  sash: 0xb49562,
  trim: 0x968974,
  pants: 0x35322d,
  hair: 0x181a20,
  hasHat: false,
  hasCape: false,
  hasWeapon: false,
};

/** 创建不依赖 DOM Canvas 的纯数据柔边贴图（供 Node Vitest 无头运行或兜底） */
function createHeadlessSoftTexture(rgba: [number, number, number, number]): THREE.DataTexture {
  const data = new Uint8Array([
    rgba[0], rgba[1], rgba[2], rgba[3],
    rgba[0], rgba[1], rgba[2], rgba[3],
    rgba[0], rgba[1], rgba[2], rgba[3],
    rgba[0], rgba[1], rgba[2], rgba[3],
  ]);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function createBrowserFaceTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    return createHeadlessSoftTexture([240, 215, 192, 255]);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f0d7c0';
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = '#241e1c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 28);
    ctx.lineTo(28, 29);
    ctx.moveTo(44, 28);
    ctx.lineTo(36, 29);
    ctx.stroke();
    ctx.fillStyle = '#1e1918';
    ctx.beginPath();
    ctx.arc(24, 33, 2.2, 0, Math.PI * 2);
    ctx.arc(40, 33, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface SharedHumanGeometries {
  pelvis: THREE.CylinderGeometry;
  belt: THREE.TorusGeometry;
  buckle: THREE.BoxGeometry;
  frontPanel: THREE.CylinderGeometry;
  backPanel: THREE.CylinderGeometry;
  leftPanel: THREE.CylinderGeometry;
  rightPanel: THREE.CylinderGeometry;
  chest: THREE.LatheGeometry;
  lapel: THREE.CylinderGeometry;
  pauldron: THREE.SphereGeometry;
  capeTop: THREE.CylinderGeometry;
  capeBot: THREE.CylinderGeometry;
  neck: THREE.CapsuleGeometry;
  head: THREE.SphereGeometry;
  hairCap: THREE.SphereGeometry;
  topknot: THREE.CapsuleGeometry;
  crown: THREE.TorusGeometry;
  hairTail: THREE.CapsuleGeometry;
  ribbon: THREE.PlaneGeometry;
  hatCone: THREE.ConeGeometry;
  hatRim: THREE.TorusGeometry;
  thigh: THREE.CapsuleGeometry;
  shin: THREE.CapsuleGeometry;
  foot: THREE.CapsuleGeometry;
  upperArm: THREE.CapsuleGeometry;
  sleeve: THREE.ConeGeometry;
  hand: THREE.SphereGeometry;
  grip: THREE.CapsuleGeometry;
  guard: THREE.TorusGeometry;
  blade: THREE.ConeGeometry;
  swordGlow: THREE.PlaneGeometry;
}

function createSharedHumanGeometries(): SharedHumanGeometries {
  const chestPoints = [
    new THREE.Vector2(0.155, 0.0),
    new THREE.Vector2(0.172, 0.16),
    new THREE.Vector2(0.212, 0.38),
    new THREE.Vector2(0.188, 0.5),
    new THREE.Vector2(0.088, 0.55),
  ];
  return {
    pelvis: new THREE.CylinderGeometry(0.155, 0.168, 0.16, 10),
    belt: new THREE.TorusGeometry(0.172, 0.03, 6, 14),
    buckle: new THREE.BoxGeometry(0.068, 0.054, 0.035),
    frontPanel: new THREE.CylinderGeometry(0.16, 0.21, 0.56, 8, 1, true, -0.44, 0.88),
    backPanel: new THREE.CylinderGeometry(0.17, 0.25, 0.62, 8, 1, true, Math.PI - 0.56, 1.12),
    leftPanel: new THREE.CylinderGeometry(0.165, 0.23, 0.5, 6, 1, true, -Math.PI * 0.5 - 0.36, 0.72),
    rightPanel: new THREE.CylinderGeometry(0.165, 0.23, 0.5, 6, 1, true, Math.PI * 0.5 - 0.36, 0.72),
    chest: new THREE.LatheGeometry(chestPoints, 12),
    lapel: new THREE.CylinderGeometry(0.178, 0.14, 0.35, 10, 1, true, -0.52, 1.04),
    pauldron: new THREE.SphereGeometry(0.1, 8, 8),
    capeTop: new THREE.CylinderGeometry(0.23, 0.29, 0.45, 10, 1, true, Math.PI * 0.72, Math.PI * 0.56),
    capeBot: new THREE.CylinderGeometry(0.29, 0.36, 0.43, 10, 1, true, Math.PI * 0.7, Math.PI * 0.6),
    neck: new THREE.CapsuleGeometry(0.05, 0.065, 4, 8),
    head: new THREE.SphereGeometry(0.142, 12, 10),
    hairCap: new THREE.SphereGeometry(0.15, 10, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    topknot: new THREE.CapsuleGeometry(0.042, 0.06, 4, 8),
    crown: new THREE.TorusGeometry(0.052, 0.013, 6, 12),
    hairTail: new THREE.CapsuleGeometry(0.042, 0.32, 4, 8),
    ribbon: new THREE.PlaneGeometry(0.034, 0.38),
    hatCone: new THREE.ConeGeometry(0.42, 0.18, 16, 1, true),
    hatRim: new THREE.TorusGeometry(0.415, 0.014, 5, 16),
    thigh: new THREE.CapsuleGeometry(0.066, 0.28, 4, 8),
    shin: new THREE.CapsuleGeometry(0.052, 0.29, 4, 8),
    foot: new THREE.CapsuleGeometry(0.045, 0.11, 4, 8),
    upperArm: new THREE.CapsuleGeometry(0.056, 0.18, 4, 8),
    sleeve: new THREE.ConeGeometry(0.085, 0.25, 8),
    hand: new THREE.SphereGeometry(0.043, 8, 6),
    grip: new THREE.CapsuleGeometry(0.018, 0.18, 4, 6),
    guard: new THREE.TorusGeometry(0.052, 0.014, 4, 10),
    blade: new THREE.ConeGeometry(0.042, 0.94, 4),
    swordGlow: new THREE.PlaneGeometry(0.2, 0.98),
  };
}

/**
 * 使用共享几何构造轻量化 WuxiaRig（与 applyWuxiaPose 100% 兼容，零网络阻塞）：
 * - 几何全员共享，材质按成员独立以支持个体脚点明暗调色；
 * - 按 bodyPreset 区分 male_01 (1.75m) 与 female_01 (1.66m) 身高体态与发髻差异。
 */
function createSharedWuxiaRig(
  geos: SharedHumanGeometries,
  faceTex: THREE.Texture,
  palette: NpcAppearancePalette,
  bodyPreset: 'male_01' | 'female_01'
): { rig: WuxiaRig; materials: THREE.Material[] } {
  const robeDark = new THREE.MeshStandardMaterial({ color: palette.robeDark, roughness: 0.84, metalness: 0.05, side: THREE.DoubleSide });
  const robeLight = new THREE.MeshStandardMaterial({ color: palette.robeLight, roughness: 0.82, metalness: 0.04, side: THREE.DoubleSide });
  const pantsMat = new THREE.MeshStandardMaterial({ color: palette.pants, roughness: 0.86, metalness: 0.04 });
  const trimMat = new THREE.MeshStandardMaterial({ color: palette.trim, roughness: 0.72, metalness: 0.12, side: THREE.DoubleSide });
  const sashMat = new THREE.MeshStandardMaterial({ color: palette.sash, roughness: 0.44, metalness: 0.5 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1e232b, roughness: 0.76, metalness: 0.1 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf0d7c0, roughness: 0.72, metalness: 0.02 });
  const faceMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.74, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: palette.hair, roughness: 0.58, metalness: 0.1 });
  const hatMat = new THREE.MeshStandardMaterial({ color: 0x8f7348, roughness: 0.88, metalness: 0.04, side: THREE.DoubleSide });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0xd9f2fa, roughness: 0.25, metalness: 0.78 });
  const swordGlowMat = new THREE.MeshBasicMaterial({ color: 0x62f2c8, transparent: true, opacity: 0, side: THREE.DoubleSide });

  const materials: THREE.Material[] = [
    robeDark, robeLight, pantsMat, trimMat, sashMat, bootMat, skinMat, faceMat, hairMat, hatMat, bladeMat, swordGlowMat,
  ];

  const root = new THREE.Group();
  const baseScale = 72 / 1.85;
  if (bodyPreset === 'female_01') {
    const hScale = baseScale * (1.66 / 1.75);
    root.scale.set(hScale * 0.93, hScale, hScale * 0.93);
  } else {
    root.scale.setScalar(baseScale);
  }

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  const pelvis = new THREE.Mesh(geos.pelvis, pantsMat);
  pelvis.position.y = 0.02;
  hips.add(pelvis);

  const belt = new THREE.Mesh(geos.belt, sashMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.095;
  hips.add(belt);

  const buckle = new THREE.Mesh(geos.buckle, sashMat);
  buckle.position.set(0, 0.095, 0.175);
  hips.add(buckle);

  const frontFlap = new THREE.Group();
  frontFlap.position.set(0, 0.06, 0.155);
  hips.add(frontFlap);
  const frontPanel = new THREE.Mesh(geos.frontPanel, robeLight);
  frontPanel.position.set(0, -0.28, -0.155);
  frontFlap.add(frontPanel);

  const backFlap = new THREE.Group();
  backFlap.position.set(0, 0.06, -0.155);
  hips.add(backFlap);
  const backPanel = new THREE.Mesh(geos.backPanel, robeDark);
  backPanel.position.set(0, -0.31, 0.155);
  backFlap.add(backPanel);

  const leftFlap = new THREE.Group();
  leftFlap.position.set(-0.165, 0.06, 0);
  hips.add(leftFlap);
  const leftPanel = new THREE.Mesh(geos.leftPanel, robeDark);
  leftPanel.position.set(0.165, -0.25, 0);
  leftFlap.add(leftPanel);

  const rightFlap = new THREE.Group();
  rightFlap.position.set(0.165, 0.06, 0);
  hips.add(rightFlap);
  const rightPanel = new THREE.Mesh(geos.rightPanel, robeDark);
  rightPanel.position.set(-0.165, -0.25, 0);
  rightFlap.add(rightPanel);

  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);

  const chest = new THREE.Mesh(geos.chest, robeDark);
  torso.add(chest);

  const lapel = new THREE.Mesh(geos.lapel, robeLight);
  lapel.position.set(0, 0.33, 0.036);
  torso.add(lapel);

  const leftPauldron = new THREE.Mesh(geos.pauldron, trimMat);
  leftPauldron.scale.set(1.12, 0.76, 1.0);
  leftPauldron.position.set(-0.22, 0.46, 0);
  torso.add(leftPauldron);

  const rightPauldron = new THREE.Mesh(geos.pauldron, trimMat);
  rightPauldron.scale.set(1.12, 0.76, 1.0);
  rightPauldron.position.set(0.22, 0.46, 0);
  torso.add(rightPauldron);

  const capeUpper = new THREE.Group();
  capeUpper.position.set(0, 0.48, -0.1);
  torso.add(capeUpper);
  const capeLower = new THREE.Group();
  capeLower.position.set(0, -0.44, -0.02);
  capeUpper.add(capeLower);

  if (palette.hasCape) {
    const capeTopMesh = new THREE.Mesh(geos.capeTop, robeDark);
    capeTopMesh.position.set(0, -0.225, 0.14);
    capeUpper.add(capeTopMesh);
    const capeBotMesh = new THREE.Mesh(geos.capeBot, robeLight);
    capeBotMesh.position.set(0, -0.215, 0.16);
    capeLower.add(capeBotMesh);
  }

  const head = new THREE.Group();
  head.position.y = 0.56;
  torso.add(head);

  const neck = new THREE.Mesh(geos.neck, skinMat);
  neck.position.y = 0.04;
  head.add(neck);

  const headMesh = new THREE.Mesh(geos.head, faceMat);
  headMesh.scale.set(0.94, 1.06, 0.96);
  headMesh.position.y = 0.19;
  headMesh.rotation.y = -Math.PI * 0.5;
  head.add(headMesh);

  const hairCap = new THREE.Mesh(geos.hairCap, hairMat);
  hairCap.scale.set(0.96, 1.06, 1.0);
  hairCap.position.y = 0.2;
  head.add(hairCap);

  if (palette.hasHat) {
    const hat = new THREE.Mesh(geos.hatCone, hatMat);
    hat.position.y = 0.34;
    head.add(hat);
    const hatRim = new THREE.Mesh(geos.hatRim, sashMat);
    hatRim.rotation.x = Math.PI / 2;
    hatRim.position.y = 0.252;
    head.add(hatRim);
  } else {
    const topknot = new THREE.Mesh(geos.topknot, hairMat);
    topknot.position.set(0, bodyPreset === 'female_01' ? 0.37 : 0.38, -0.02);
    head.add(topknot);
    const crown = new THREE.Mesh(geos.crown, sashMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 0.35, -0.02);
    head.add(crown);
  }

  const hairTail = new THREE.Group();
  hairTail.position.set(0, 0.19, -0.14);
  head.add(hairTail);
  const tailMesh = new THREE.Mesh(geos.hairTail, hairMat);
  tailMesh.scale.set(bodyPreset === 'female_01' ? 1.45 : 1.25, bodyPreset === 'female_01' ? 1.15 : 0.95, 0.65);
  tailMesh.position.y = -0.2;
  hairTail.add(tailMesh);

  const headRibbonL = new THREE.Group();
  headRibbonL.position.set(-0.04, 0.31, -0.12);
  head.add(headRibbonL);
  const headRibbonR = new THREE.Group();
  headRibbonR.position.set(0.04, 0.31, -0.12);
  head.add(headRibbonR);

  if (!palette.hasHat && bodyPreset === 'female_01') {
    const rL = new THREE.Mesh(geos.ribbon, trimMat);
    rL.position.y = -0.19;
    headRibbonL.add(rL);
    const rR = new THREE.Mesh(geos.ribbon, robeLight);
    rR.position.y = -0.17;
    headRibbonR.add(rR);
  }

  const buildLeg = (xSign: number) => {
    const hip = new THREE.Group();
    hip.position.set(xSign * 0.11, -0.04, 0);
    hips.add(hip);
    const thigh = new THREE.Mesh(geos.thigh, pantsMat);
    thigh.position.y = -0.21;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);
    const shin = new THREE.Mesh(geos.shin, bootMat);
    shin.position.y = -0.21;
    knee.add(shin);
    const foot = new THREE.Mesh(geos.foot, bootMat);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(0, -0.4, 0.055);
    knee.add(foot);
    return { hip, knee };
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  const buildArm = (xSign: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(xSign * 0.23, 0.44, 0);
    torso.add(shoulder);
    const upper = new THREE.Mesh(geos.upperArm, robeDark);
    upper.position.y = -0.15;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);
    const sleeve = new THREE.Mesh(geos.sleeve, robeLight);
    sleeve.rotation.x = Math.PI;
    sleeve.position.y = -0.12;
    elbow.add(sleeve);
    const hand = new THREE.Mesh(geos.hand, skinMat);
    hand.position.y = -0.28;
    elbow.add(hand);
    return { shoulder, elbow };
  };
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  const swordPivot = new THREE.Group();
  swordPivot.position.set(0, -0.295, 0.03);
  rightArm.elbow.add(swordPivot);

  if (palette.hasWeapon) {
    const grip = new THREE.Mesh(geos.grip, bootMat);
    grip.rotation.x = Math.PI / 2;
    swordPivot.add(grip);
    const guard = new THREE.Mesh(geos.guard, sashMat);
    guard.scale.set(1.4, 0.48, 1);
    guard.position.z = 0.1;
    swordPivot.add(guard);
    const blade = new THREE.Mesh(geos.blade, bladeMat);
    blade.rotation.x = Math.PI / 2;
    blade.scale.set(1, 1, 0.3);
    blade.position.z = 0.58;
    swordPivot.add(blade);
    const glow = new THREE.Mesh(geos.swordGlow, swordGlowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.z = 0.6;
    swordPivot.add(glow);
  }

  return {
    rig: {
      root,
      hips,
      torso,
      head,
      hairTail,
      headRibbonL,
      headRibbonR,
      capeUpper,
      capeLower,
      frontFlap,
      backFlap,
      leftFlap,
      rightFlap,
      leftHip: leftLeg.hip,
      leftKnee: leftLeg.knee,
      rightHip: rightLeg.hip,
      rightKnee: rightLeg.knee,
      leftShoulder: leftArm.shoulder,
      leftElbow: leftArm.elbow,
      rightShoulder: rightArm.shoulder,
      rightElbow: rightArm.elbow,
      swordPivot,
      swordGlowMat,
    },
    materials,
  };
}

export interface SharedAnimalGeometries {
  quadTorso: THREE.CapsuleGeometry;
  quadChest: THREE.SphereGeometry;
  quadNeck: THREE.CapsuleGeometry;
  quadHead: THREE.SphereGeometry;
  quadSnout: THREE.CapsuleGeometry;
  quadNose: THREE.SphereGeometry;
  quadEarPoint: THREE.ConeGeometry;
  quadEarFlop: THREE.CapsuleGeometry;
  quadLeg: THREE.CylinderGeometry;
  quadPaw: THREE.SphereGeometry;
  quadTailSeg: THREE.CapsuleGeometry;
  horseMane: THREE.CapsuleGeometry;
  gooseBody: THREE.SphereGeometry;
  gooseNeck: THREE.CapsuleGeometry;
  gooseHead: THREE.SphereGeometry;
  gooseBeak: THREE.ConeGeometry;
  gooseWing: THREE.SphereGeometry;
  gooseTail: THREE.ConeGeometry;
  gooseLeg: THREE.CylinderGeometry;
  gooseFoot: THREE.ConeGeometry;
}

/**
 * 构建平滑有机的小动物共享几何体库（全员使用 Capsule / Sphere / Cylinder / Cone，零 BoxGeometry）。
 */
export function createSharedAnimalGeometries(): SharedAnimalGeometries {
  return {
    quadTorso: new THREE.CapsuleGeometry(0.41, 0.94, 5, 12),
    quadChest: new THREE.SphereGeometry(0.41, 10, 8),
    quadNeck: new THREE.CapsuleGeometry(0.21, 0.42, 4, 10),
    quadHead: new THREE.SphereGeometry(0.31, 12, 10),
    quadSnout: new THREE.CapsuleGeometry(0.135, 0.2, 4, 10),
    quadNose: new THREE.SphereGeometry(0.068, 8, 6),
    quadEarPoint: new THREE.ConeGeometry(0.11, 0.24, 8),
    quadEarFlop: new THREE.CapsuleGeometry(0.068, 0.16, 4, 8),
    quadLeg: new THREE.CylinderGeometry(0.105, 0.068, 0.58, 8),
    quadPaw: new THREE.SphereGeometry(0.095, 8, 6),
    quadTailSeg: new THREE.CapsuleGeometry(0.052, 0.34, 4, 8),
    horseMane: new THREE.CapsuleGeometry(0.095, 0.38, 4, 8),
    gooseBody: new THREE.SphereGeometry(0.35, 12, 10),
    gooseNeck: new THREE.CapsuleGeometry(0.074, 0.34, 4, 10),
    gooseHead: new THREE.SphereGeometry(0.125, 10, 8),
    gooseBeak: new THREE.ConeGeometry(0.062, 0.19, 8),
    gooseWing: new THREE.SphereGeometry(0.24, 10, 8),
    gooseTail: new THREE.ConeGeometry(0.14, 0.32, 8),
    gooseLeg: new THREE.CylinderGeometry(0.03, 0.024, 0.25, 8),
    gooseFoot: new THREE.ConeGeometry(0.082, 0.12, 6),
  };
}

export interface AnimalRigHandle {
  root: THREE.Group;
  headPivot: THREE.Group;
  tailPivot: THREE.Group;
  legs: THREE.Group[];
  wings?: THREE.Group[];
  materials: THREE.Material[];
}

/**
 * 构建圆润柔和的市井小动物 3D 骨架（马/犬/猫/大白鹅）：
 * - 全程使用胶囊、球体与柔和锥柱拼接圆润躯干、颈部、吻部、双耳、微弯尾与四肢，彻底杜绝方块棱角；
 * - 哑光毛发/羽绒材质（roughness 0.85~0.92）贴合写实水墨地面，兼容原有行走/摇尾/啄食动画。
 */
export function createSmallAnimalRig(
  geos: SharedAnimalGeometries,
  species: SmallAnimalSpecies,
  actorId: string
): AnimalRigHandle {
  const root = new THREE.Group();
  const headPivot = new THREE.Group();
  const tailPivot = new THREE.Group();
  const legs: THREE.Group[] = [];
  const materials: THREE.Material[] = [];

  if (species === 'goose') {
    const featherMat = new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 0.89, metalness: 0.02 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xded9cd, roughness: 0.91, metalness: 0.02 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0xd48442, roughness: 0.85, metalness: 0.02 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x241f1c, roughness: 0.55, metalness: 0.04 });
    materials.push(featherMat, wingMat, beakMat, eyeMat);

    root.scale.setScalar(20);
    const body = new THREE.Mesh(geos.gooseBody, featherMat);
    body.scale.set(0.86, 0.74, 1.38);
    body.position.set(0, 0.44, 0);
    root.add(body);

    const breast = new THREE.Mesh(geos.quadChest, featherMat);
    breast.scale.set(0.56, 0.52, 0.62);
    breast.position.set(0, 0.46, 0.26);
    root.add(breast);

    tailPivot.position.set(0, 0.48, -0.42);
    const tailFeather = new THREE.Mesh(geos.gooseTail, wingMat);
    tailFeather.rotation.x = -Math.PI * 0.36;
    tailFeather.position.set(0, 0.04, -0.06);
    tailPivot.add(tailFeather);
    root.add(tailPivot);

    headPivot.position.set(0, 0.52, 0.34);
    const neckLower = new THREE.Mesh(geos.gooseNeck, featherMat);
    neckLower.position.set(0, 0.16, 0.04);
    neckLower.rotation.x = 0.24;
    const neckUpper = new THREE.Mesh(geos.gooseNeck, featherMat);
    neckUpper.scale.set(0.88, 0.72, 0.88);
    neckUpper.position.set(0, 0.38, 0.08);
    neckUpper.rotation.x = -0.1;
    const head = new THREE.Mesh(geos.gooseHead, featherMat);
    head.scale.set(0.95, 0.92, 1.12);
    head.position.set(0, 0.54, 0.1);
    const beak = new THREE.Mesh(geos.gooseBeak, beakMat);
    beak.scale.set(0.95, 1.0, 0.62);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.52, 0.24);
    const eyeL = new THREE.Mesh(geos.quadNose, eyeMat);
    eyeL.scale.setScalar(0.32);
    eyeL.position.set(-0.095, 0.57, 0.14);
    const eyeR = new THREE.Mesh(geos.quadNose, eyeMat);
    eyeR.scale.setScalar(0.32);
    eyeR.position.set(0.095, 0.57, 0.14);
    headPivot.add(neckLower, neckUpper, head, beak, eyeL, eyeR);
    root.add(headPivot);

    const wingL = new THREE.Group();
    wingL.position.set(-0.27, 0.47, -0.02);
    const wingMeshL = new THREE.Mesh(geos.gooseWing, wingMat);
    wingMeshL.scale.set(0.34, 0.72, 1.48);
    wingL.add(wingMeshL);

    const wingR = new THREE.Group();
    wingR.position.set(0.27, 0.47, -0.02);
    const wingMeshR = new THREE.Mesh(geos.gooseWing, wingMat);
    wingMeshR.scale.set(0.34, 0.72, 1.48);
    wingR.add(wingMeshR);
    root.add(wingL, wingR);

    for (const sx of [-0.11, 0.11]) {
      const legP = new THREE.Group();
      legP.position.set(sx, 0.26, 0.02);
      const legMesh = new THREE.Mesh(geos.gooseLeg, beakMat);
      legMesh.position.y = -0.125;
      const footMesh = new THREE.Mesh(geos.gooseFoot, beakMat);
      footMesh.scale.set(1.0, 0.38, 1.2);
      footMesh.rotation.x = Math.PI / 2;
      footMesh.position.set(0, -0.24, 0.04);
      legP.add(legMesh, footMesh);
      root.add(legP);
      legs.push(legP);
    }

    return { root, headPivot, tailPivot, legs, wings: [wingL, wingR], materials };
  }

  // 四足动物（horse / dog / cat）：自然低饱和暖棕/米白/炭灰哑光毛发配色
  const isHorse = species === 'horse';
  const isCat = species === 'cat';
  const coatColor = isHorse
    ? (actorId.includes('road') ? 0xd9d3c7 : 0x754530)
    : isCat
      ? (actorId.includes('inn') ? 0xe5ddd0 : 0xc88c54)
      : (actorId.includes('market') ? 0x8c7054 : 0xb88954);
  const creamColor = isHorse
    ? (actorId.includes('road') ? 0xc2bab0 : 0x5c3626)
    : isCat
      ? (actorId.includes('inn') ? 0x9c6b46 : 0xe9dfd0)
      : (actorId.includes('market') ? 0xe4dac8 : 0xdfceb4);
  const accentColor = isHorse
    ? (actorId.includes('road') ? 0x4b433c : 0x2d221c)
    : isCat
      ? (actorId.includes('inn') ? 0x463f3b : 0x9b643b)
      : (actorId.includes('market') ? 0x3d3026 : 0x4a3a2d);

  const coatMat = new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.88, metalness: 0.02 });
  const creamMat = new THREE.MeshStandardMaterial({ color: creamColor, roughness: 0.91, metalness: 0.02 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.90, metalness: 0.02 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x221d1a, roughness: 0.55, metalness: 0.04 });
  materials.push(coatMat, creamMat, accentMat, eyeMat);

  const scale = isHorse ? 34 : isCat ? 12 : 16;
  root.scale.setScalar(scale);

  if (isHorse) {
    // 圆润壮实的马躯干、胸廓与臀部
    const torso = new THREE.Mesh(geos.quadTorso, coatMat);
    torso.rotation.x = Math.PI / 2;
    torso.scale.set(1.06, 1.02, 1.04);
    torso.position.set(0, 0.96, 0);
    const chest = new THREE.Mesh(geos.quadChest, coatMat);
    chest.scale.set(1.04, 1.06, 1.02);
    chest.position.set(0, 0.98, 0.48);
    const rump = new THREE.Mesh(geos.quadChest, coatMat);
    rump.scale.set(1.06, 1.08, 1.08);
    rump.position.set(0, 0.99, -0.5);
    root.add(torso, chest, rump);

    headPivot.position.set(0, 1.12, 0.74);
    const neck = new THREE.Mesh(geos.quadNeck, coatMat);
    neck.scale.set(1.1, 1.42, 1.24);
    neck.position.set(0, 0.34, 0.16);
    neck.rotation.x = 0.44;
    const maneUpper = new THREE.Mesh(geos.horseMane, accentMat);
    maneUpper.position.set(0, 0.56, 0.04);
    maneUpper.rotation.x = 0.44;
    const maneLower = new THREE.Mesh(geos.horseMane, accentMat);
    maneLower.scale.set(0.95, 1.05, 0.95);
    maneLower.position.set(0, 0.24, -0.1);
    maneLower.rotation.x = 0.44;
    const head = new THREE.Mesh(geos.quadHead, coatMat);
    head.scale.set(0.78, 0.82, 1.16);
    head.position.set(0, 0.68, 0.38);
    head.rotation.x = 0.4;
    const muzzle = new THREE.Mesh(geos.quadSnout, creamMat);
    muzzle.scale.set(0.92, 1.25, 0.92);
    muzzle.rotation.x = Math.PI / 2 + 0.4;
    muzzle.position.set(0, 0.56, 0.66);
    const earL = new THREE.Mesh(geos.quadEarPoint, accentMat);
    earL.scale.set(0.65, 0.95, 0.55);
    earL.position.set(-0.14, 0.94, 0.28);
    earL.rotation.set(-0.12, 0, 0.12);
    const earR = new THREE.Mesh(geos.quadEarPoint, accentMat);
    earR.scale.set(0.65, 0.95, 0.55);
    earR.position.set(0.14, 0.94, 0.28);
    earR.rotation.set(-0.12, 0, -0.12);
    const eyeL = new THREE.Mesh(geos.quadNose, eyeMat);
    eyeL.scale.setScalar(0.55);
    eyeL.position.set(-0.2, 0.74, 0.48);
    const eyeR = new THREE.Mesh(geos.quadNose, eyeMat);
    eyeR.scale.setScalar(0.55);
    eyeR.position.set(0.2, 0.74, 0.48);
    headPivot.add(neck, maneUpper, maneLower, head, muzzle, earL, earR, eyeL, eyeR);
    root.add(headPivot);

    tailPivot.position.set(0, 1.04, -0.88);
    const tailTop = new THREE.Mesh(geos.quadTailSeg, accentMat);
    tailTop.scale.set(1.3, 1.15, 1.3);
    tailTop.position.set(0, -0.14, -0.12);
    tailTop.rotation.x = 0.55;
    const tailBot = new THREE.Mesh(geos.quadTailSeg, accentMat);
    tailBot.scale.set(1.45, 1.35, 1.25);
    tailBot.position.set(0, -0.52, -0.22);
    tailBot.rotation.x = 0.18;
    tailPivot.add(tailTop, tailBot);
    root.add(tailPivot);

    const horseLegs: Array<[number, number]> = [
      [-0.28, 0.56],
      [0.28, 0.56],
      [-0.28, -0.56],
      [0.28, -0.56],
    ];
    for (const [lx, lz] of horseLegs) {
      const legP = new THREE.Group();
      legP.position.set(lx, 0.78, lz);
      const joint = new THREE.Mesh(geos.quadPaw, coatMat);
      joint.scale.set(1.45, 1.65, 1.45);
      joint.position.y = -0.04;
      const legMesh = new THREE.Mesh(geos.quadLeg, coatMat);
      legMesh.scale.set(0.95, 1.22, 0.95);
      legMesh.position.y = -0.39;
      const hoof = new THREE.Mesh(geos.quadPaw, accentMat);
      hoof.scale.set(1.05, 0.78, 1.12);
      hoof.position.set(0, -0.74, 0.02);
      legP.add(joint, legMesh, hoof);
      root.add(legP);
      legs.push(legP);
    }

    return { root, headPivot, tailPivot, legs, materials };
  }

  if (isCat) {
    // 柔顺纤巧的小猫：圆润弓背、尖耳、柔和短吻与优雅上扬 S 形尾
    const torso = new THREE.Mesh(geos.quadTorso, coatMat);
    torso.rotation.x = Math.PI / 2;
    torso.scale.set(0.8, 0.88, 0.78);
    torso.position.set(0, 0.72, 0);
    const chest = new THREE.Mesh(geos.quadChest, creamMat);
    chest.scale.set(0.74, 0.76, 0.78);
    chest.position.set(0, 0.72, 0.4);
    const rump = new THREE.Mesh(geos.quadChest, coatMat);
    rump.scale.set(0.82, 0.84, 0.88);
    rump.position.set(0, 0.74, -0.4);
    root.add(torso, chest, rump);

    headPivot.position.set(0, 0.82, 0.56);
    const neck = new THREE.Mesh(geos.quadNeck, coatMat);
    neck.scale.set(0.74, 0.62, 0.74);
    neck.position.set(0, 0.12, 0.06);
    neck.rotation.x = 0.35;
    const head = new THREE.Mesh(geos.quadHead, coatMat);
    head.scale.set(0.94, 0.86, 0.88);
    head.position.set(0, 0.24, 0.2);
    const muzzle = new THREE.Mesh(geos.quadSnout, creamMat);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.scale.set(0.62, 0.5, 0.56);
    muzzle.position.set(0, 0.19, 0.42);
    const nose = new THREE.Mesh(geos.quadNose, accentMat);
    nose.scale.setScalar(0.55);
    nose.position.set(0, 0.21, 0.5);
    const earL = new THREE.Mesh(geos.quadEarPoint, accentMat);
    earL.scale.set(0.88, 0.92, 0.72);
    earL.position.set(-0.17, 0.46, 0.18);
    earL.rotation.set(0.08, 0, 0.22);
    const earR = new THREE.Mesh(geos.quadEarPoint, accentMat);
    earR.scale.set(0.88, 0.92, 0.72);
    earR.position.set(0.17, 0.46, 0.18);
    earR.rotation.set(0.08, 0, -0.22);
    const eyeL = new THREE.Mesh(geos.quadNose, eyeMat);
    eyeL.scale.setScalar(0.48);
    eyeL.position.set(-0.14, 0.28, 0.4);
    const eyeR = new THREE.Mesh(geos.quadNose, eyeMat);
    eyeR.scale.setScalar(0.48);
    eyeR.position.set(0.14, 0.28, 0.4);
    headPivot.add(neck, head, muzzle, nose, earL, earR, eyeL, eyeR);
    root.add(headPivot);

    tailPivot.position.set(0, 0.82, -0.72);
    const tailBase = new THREE.Mesh(geos.quadTailSeg, coatMat);
    tailBase.scale.set(0.72, 1.05, 0.72);
    tailBase.position.set(0, 0.16, -0.14);
    tailBase.rotation.x = -0.68;
    const tailTip = new THREE.Mesh(geos.quadTailSeg, accentMat);
    tailTip.scale.set(0.62, 0.95, 0.62);
    tailTip.position.set(0, 0.48, -0.24);
    tailTip.rotation.x = -0.15;
    tailPivot.add(tailBase, tailTip);
    root.add(tailPivot);

    const catLegs: Array<[number, number]> = [
      [-0.2, 0.42],
      [0.2, 0.42],
      [-0.2, -0.44],
      [0.2, -0.44],
    ];
    for (const [lx, lz] of catLegs) {
      const legP = new THREE.Group();
      legP.position.set(lx, 0.54, lz);
      const legMesh = new THREE.Mesh(geos.quadLeg, coatMat);
      legMesh.scale.set(0.74, 0.86, 0.74);
      legMesh.position.y = -0.27;
      const paw = new THREE.Mesh(geos.quadPaw, creamMat);
      paw.scale.set(0.8, 0.58, 1.0);
      paw.position.set(0, -0.52, 0.03);
      legP.add(legMesh, paw);
      root.add(legP);
      legs.push(legP);
    }

    return { root, headPivot, tailPivot, legs, materials };
  }

  // 市井家犬（dog）：圆润胸腹、柔和颈部、垂耳、圆鼻吻与上弯摇摆尾
  const torso = new THREE.Mesh(geos.quadTorso, coatMat);
  torso.rotation.x = Math.PI / 2;
  torso.scale.set(0.96, 0.94, 0.9);
  torso.position.set(0, 0.78, 0);
  const chest = new THREE.Mesh(geos.quadChest, creamMat);
  chest.scale.set(0.94, 0.92, 0.9);
  chest.position.set(0, 0.79, 0.42);
  const rump = new THREE.Mesh(geos.quadChest, coatMat);
  rump.scale.set(0.9, 0.88, 0.92);
  rump.position.set(0, 0.78, -0.44);
  root.add(torso, chest, rump);

  headPivot.position.set(0, 0.9, 0.62);
  const neck = new THREE.Mesh(geos.quadNeck, coatMat);
  neck.scale.set(0.92, 0.75, 0.92);
  neck.position.set(0, 0.14, 0.08);
  neck.rotation.x = 0.45;
  const head = new THREE.Mesh(geos.quadHead, coatMat);
  head.scale.set(0.94, 0.9, 1.05);
  head.position.set(0, 0.28, 0.26);
  const snout = new THREE.Mesh(geos.quadSnout, creamMat);
  snout.rotation.x = Math.PI / 2;
  snout.scale.set(0.86, 0.84, 0.9);
  snout.position.set(0, 0.21, 0.54);
  const nose = new THREE.Mesh(geos.quadNose, accentMat);
  nose.scale.setScalar(0.85);
  nose.position.set(0, 0.24, 0.68);
  const earL = new THREE.Mesh(geos.quadEarFlop, accentMat);
  earL.position.set(-0.24, 0.28, 0.2);
  earL.rotation.set(0.15, 0, 0.35);
  const earR = new THREE.Mesh(geos.quadEarFlop, accentMat);
  earR.position.set(0.24, 0.28, 0.2);
  earR.rotation.set(0.15, 0, -0.35);
  const eyeL = new THREE.Mesh(geos.quadNose, eyeMat);
  eyeL.scale.setScalar(0.52);
  eyeL.position.set(-0.16, 0.34, 0.46);
  const eyeR = new THREE.Mesh(geos.quadNose, eyeMat);
  eyeR.scale.setScalar(0.52);
  eyeR.position.set(0.16, 0.34, 0.46);
  headPivot.add(neck, head, snout, nose, earL, earR, eyeL, eyeR);
  root.add(headPivot);

  tailPivot.position.set(0, 0.88, -0.78);
  const tailBase = new THREE.Mesh(geos.quadTailSeg, coatMat);
  tailBase.scale.set(0.95, 0.9, 0.95);
  tailBase.position.set(0, 0.08, -0.14);
  tailBase.rotation.x = -0.82;
  const tailTip = new THREE.Mesh(geos.quadTailSeg, accentMat);
  tailTip.scale.set(0.76, 0.82, 0.76);
  tailTip.position.set(0, 0.28, -0.32);
  tailTip.rotation.x = -0.35;
  tailPivot.add(tailBase, tailTip);
  root.add(tailPivot);

  const dogLegs: Array<[number, number]> = [
    [-0.24, 0.46],
    [0.24, 0.46],
    [-0.24, -0.48],
    [0.24, -0.48],
  ];
  for (const [lx, lz] of dogLegs) {
    const legP = new THREE.Group();
    legP.position.set(lx, 0.58, lz);
    const shoulder = new THREE.Mesh(geos.quadPaw, coatMat);
    shoulder.scale.set(1.18, 1.25, 1.18);
    shoulder.position.y = -0.02;
    const legMesh = new THREE.Mesh(geos.quadLeg, coatMat);
    legMesh.scale.set(0.92, 0.92, 0.92);
    legMesh.position.y = -0.29;
    const paw = new THREE.Mesh(geos.quadPaw, creamMat);
    paw.scale.set(0.96, 0.65, 1.18);
    paw.position.set(0, -0.56, 0.04);
    legP.add(shoulder, legMesh, paw);
    root.add(legP);
    legs.push(legP);
  }

  return { root, headPivot, tailPivot, legs, materials };
}

function updateAnimalLimbs(
  animal: AnimalRigHandle,
  species: SmallAnimalSpecies,
  moving: boolean,
  walkPhase: number,
  idlePhase: number
): void {
  const swing = moving ? Math.sin(walkPhase) * (species === 'goose' ? 0.45 : 0.52) : 0;
  if (species === 'goose') {
    if (animal.legs.length >= 2) {
      animal.legs[0].rotation.x = swing;
      animal.legs[1].rotation.x = -swing;
    }
    animal.headPivot.rotation.x = moving ? Math.sin(walkPhase * 2) * 0.12 : Math.sin(idlePhase) * 0.08;
    if (animal.wings && animal.wings.length >= 2) {
      const flap = moving ? Math.abs(Math.sin(walkPhase)) * 0.16 : 0.03;
      animal.wings[0].rotation.z = flap;
      animal.wings[1].rotation.z = -flap;
    }
    return;
  }

  if (animal.legs.length >= 4) {
    // 对角步态：左前/右后同相，右前/左后反相
    animal.legs[0].rotation.x = swing;
    animal.legs[3].rotation.x = swing;
    animal.legs[1].rotation.x = -swing;
    animal.legs[2].rotation.x = -swing;
  }
  animal.headPivot.rotation.x = moving ? Math.sin(walkPhase * 2) * 0.08 : Math.sin(idlePhase) * 0.06;
  animal.tailPivot.rotation.y = Math.sin(moving ? walkPhase * 1.4 : idlePhase * 2.2) * (species === 'dog' ? 0.42 : 0.18);
}

interface ActorRenderEntry {
  id: string;
  kind: 'npc' | 'animal';
  index: number;
  anchor: THREE.Group;
  modelRoot: THREE.Object3D;
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  rig?: WuxiaRig;
  animal?: AnimalRigHandle;
  species?: SmallAnimalSpecies;
  modularHolder?: THREE.Group;
  modularApplyPose?: (mode: 'idle' | 'walk' | 'ready', elapsedSec: number, windSway?: number) => void;
  modularDispose?: () => void;
  usingModular: boolean;
  modularRequested: boolean;
  materials: THREE.Material[];
  modularObjects: THREE.Object3D[];
  light: number;
  poseInitialized: boolean;
  poseAccum: number;
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry?.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        m?.dispose();
      }
    }
  });
}

/**
 * 20 人市井与小动物 Three.js 渲染控制器：
 * - 同步轻量基线（共享几何 + 零 HTTP 请求），保障 Node Vitest 与首屏即时渲染；
 * - 严格视野外骨骼冻结：frame.inView === false 时隐藏节点并立即 continue，跳过姿态、小动物四肢与受光计算；
 * - 近中景全部可见角色始终保持每帧连续流畅姿态更新（消除 60Hz 位移与 30Hz 步态脱拍），仅在人群密集时对极远景低优先个体错峰降频；
 * - 锚点与脚底斜影严格跟随 liftPx（桥面高差）。
 */
export function createCrowdRenderer(
  parent: THREE.Group,
  options: CrowdRendererOptions = {}
): CrowdRendererController {
  const humanGeos = createSharedHumanGeometries();
  const animalGeos = createSharedAnimalGeometries();
  const farThrottleDistPx = options.farThrottleDistancePx ?? 720;
  const shadowGeo = new THREE.PlaneGeometry(46, 28);
  const ownedShadowTex = options.shadowTex
    ? null
    : typeof document !== 'undefined'
      ? createSlantedShadowTexture()
      : createHeadlessSoftTexture([12, 20, 32, 140]);
  const shadowTex = options.shadowTex ?? ownedShadowTex!;
  const faceTex = createBrowserFaceTexture();

  const entries = new Map<string, ActorRenderEntry>();
  let nextIndex = 0;
  let frameTick = 0;
  let disposed = false;

  const createEntry = (frame: CrowdActorFrame): ActorRenderEntry => {
    const anchor = new THREE.Group();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    // 在 -Z 正交镜头下平贴于脚下地面（z=-2 位于人物之后、底图之前）
    shadow.rotation.set(0, 0, -0.38);
    shadow.position.set(10, -2, -2);
    if (frame.kind === 'animal') {
      const sScale = frame.species === 'horse' ? 1.25 : frame.species === 'cat' ? 0.45 : 0.62;
      shadow.scale.setScalar(sScale);
    }
    anchor.add(shadow);

    if (frame.kind === 'animal') {
      const species: SmallAnimalSpecies = frame.species ?? 'dog';
      const animal = createSmallAnimalRig(animalGeos, species, frame.id);
      anchor.add(animal.root);
      parent.add(anchor);
      return {
        id: frame.id,
        kind: 'animal',
        index: nextIndex++,
        anchor,
        modelRoot: animal.root,
        shadow,
        animal,
        species,
        usingModular: false,
        modularRequested: false,
        materials: [shadowMat, ...animal.materials],
        modularObjects: [],
        light: 1,
        poseInitialized: false,
        poseAccum: 1,
      };
    }

    const palette = (frame.appearanceId && APPEARANCE_PALETTES[frame.appearanceId]) || DEFAULT_PALETTE;
    const bodyPreset = frame.bodyPreset ?? 'male_01';
    const built = createSharedWuxiaRig(humanGeos, faceTex, palette, bodyPreset);
    const modularHolder = new THREE.Group();
    // 对齐大世界斜 45° 正交投影与市井百姓自然身形尺度（贴合 8%~11% 屏高契约）
    modularHolder.rotation.x = Math.PI / 4;
    modularHolder.scale.setScalar(54.5);
    anchor.add(built.rig.root, modularHolder);
    parent.add(anchor);

    const entry: ActorRenderEntry = {
      id: frame.id,
      kind: 'npc',
      index: nextIndex++,
      anchor,
      modelRoot: built.rig.root,
      shadow,
      rig: built.rig,
      modularHolder,
      usingModular: false,
      modularRequested: false,
      materials: [shadowMat, ...built.materials],
      modularObjects: [],
      light: 1,
      poseInitialized: false,
      poseAccum: 1,
    };

    if (options.loadModularAppearance && frame.appearanceId) {
      entry.modularRequested = true;
      void options
        .loadModularAppearance(frame.id, frame.appearanceId, bodyPreset)
        .then((loaded) => {
          if (!loaded) return;
          const isHandle = 'object' in loaded && loaded.object instanceof THREE.Object3D;
          const modObj = isHandle ? loaded.object : (loaded as THREE.Object3D);
          const customDispose = isHandle ? loaded.dispose : undefined;
          const customApplyPose = isHandle ? loaded.applyPose : undefined;
          if (disposed || entries.get(frame.id) !== entry) {
            if (customDispose) customDispose();
            else disposeObjectTree(modObj);
            return;
          }
          entry.modularObjects.push(modObj);
          entry.modularApplyPose = customApplyPose;
          entry.modularDispose = customDispose;
          entry.modularHolder?.add(modObj);
          built.rig.root.visible = false;
          entry.modelRoot = modObj;
          entry.usingModular = true;
          entry.poseInitialized = false;
        })
        .catch(() => {
          // 可选高模加载失败时静默保留同步基线
        });
    }

    return entry;
  };

  function update(
    frames: ReadonlyArray<CrowdActorFrame>,
    sampleLight: (wx: number, wy: number) => number,
    dt: number,
    focusPoint?: { x: number; y: number }
  ): CrowdRendererUpdateResult {
    if (disposed) {
      return { feet: [], activeSkeletonUpdates: 0, frozenSkipped: 0 };
    }

    frameTick++;
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const lightBlend = safeDt > 0 ? 1 - Math.exp(-safeDt * 9) : 1;
    const aliveIds = new Set<string>();
    const feet: CrowdRenderFoot[] = [];
    let activeSkeletonUpdates = 0;
    let frozenSkipped = 0;

    // 统计可见人数与焦点中心，仅对密集场景下的极远景低优先个体启用错峰降频，近中景全部保持 60Hz 连续姿态
    let inViewCount = 0;
    let sumX = 0;
    let sumY = 0;
    for (const f of frames) {
      if (f.inView) {
        inViewCount++;
        sumX += f.x;
        sumY += f.y;
      }
    }
    const resolvedFocus =
      focusPoint ??
      options.getFocusPoint?.() ??
      (inViewCount > 0 ? { x: sumX / inViewCount, y: sumY / inViewCount } : null);
    const farDistSq = farThrottleDistPx * farThrottleDistPx;
    const farFieldThrottling = inViewCount > 12 && safeDt > 0 && safeDt < 0.03 && resolvedFocus !== null;

    for (const frame of frames) {
      aliveIds.add(frame.id);
      let rt = entries.get(frame.id);
      if (!rt) {
        rt = createEntry(frame);
        entries.set(frame.id, rt);
      }

      // 视野外骨骼严格冻结：立即隐藏并跳过姿态插值、小动物四肢与材质受光计算
      if (!frame.inView) {
        rt.anchor.visible = false;
        frozenSkipped++;
        continue;
      }

      const liftPx = frame.liftPx ?? (options.getElevationPx ? options.getElevationPx(frame.x, frame.y) : 0);
      rt.anchor.visible = true;
      rt.anchor.position.set(frame.x, -frame.y + liftPx, 20 + frame.y * 0.01);
      // 阴影停留在当前锚点（桥面/地面）高度
      rt.shadow.position.set(10, -2, -2);
      feet.push({ x: frame.x, y: frame.y, liftPx });

      rt.poseAccum += safeDt;
      const isPriority = frame.roleArchetype === 'guard' || frame.roleArchetype === 'keeper';
      let isExtremeFarField = false;
      if (farFieldThrottling && !isPriority && resolvedFocus) {
        const dx = frame.x - resolvedFocus.x;
        const dy = frame.y - resolvedFocus.y;
        isExtremeFarField = dx * dx + dy * dy > farDistSq;
      }
      const shouldUpdatePose =
        !rt.poseInitialized ||
        !isExtremeFarField ||
        (rt.poseAccum >= 1 / 30 && ((frameTick + rt.index) % 2 === 0 || rt.poseAccum >= 0.055));

      if (!shouldUpdatePose) {
        continue;
      }

      rt.poseInitialized = true;
      rt.poseAccum = 0;
      activeSkeletonUpdates++;

      const targetLight = sampleLight(frame.x, frame.y);
      rt.light += (targetLight - rt.light) * lightBlend;

      if (rt.kind === 'npc' && rt.rig) {
        if (!rt.usingModular) {
          rt.rig.root.rotation.y = frame.yaw;
          applyWuxiaPose(rt.rig, frame.moving ? 'walk' : 'idle', frame.moving ? frame.walkPhase : frame.idlePhase);
        } else {
          rt.modelRoot.rotation.y = frame.yaw;
          const windSway = options.sampleWindSway ? options.sampleWindSway(frame.x, frame.y) : 0;
          if (rt.modularApplyPose) {
            rt.modularApplyPose(
              frame.moving ? 'walk' : 'idle',
              frame.moving ? frame.walkPhase * 0.26 : frame.idlePhase,
              windSway
            );
          }
        }
        applyIndependentLightTint(rt.modelRoot, rt.light);
      } else if (rt.kind === 'animal' && rt.animal && rt.species) {
        rt.animal.root.rotation.y = frame.yaw;
        updateAnimalLimbs(rt.animal, rt.species, frame.moving, frame.walkPhase, frame.idlePhase);
        applyIndependentLightTint(rt.animal.root, rt.light);
      }

      rt.shadow.material.opacity = computeActorLightTint(rt.light).shadowOpacity;
    }

    // 清理已移出列表的实体资源
    for (const [id, rt] of entries.entries()) {
      if (!aliveIds.has(id)) {
        parent.remove(rt.anchor);
        for (const m of rt.materials) m.dispose();
        if (rt.modularDispose) rt.modularDispose();
        else for (const mo of rt.modularObjects) disposeObjectTree(mo);
        entries.delete(id);
      }
    }

    return { feet, activeSkeletonUpdates, frozenSkipped };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const rt of entries.values()) {
      parent.remove(rt.anchor);
      for (const m of rt.materials) m.dispose();
      if (rt.modularDispose) rt.modularDispose();
      else for (const mo of rt.modularObjects) disposeObjectTree(mo);
    }
    entries.clear();

    for (const geo of Object.values(humanGeos)) geo.dispose();
    for (const geo of Object.values(animalGeos)) geo.dispose();
    shadowGeo.dispose();
    ownedShadowTex?.dispose();
    faceTex.dispose();
  }

  return {
    update,
    dispose,
  };
}
