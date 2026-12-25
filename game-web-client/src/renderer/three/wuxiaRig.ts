import * as THREE from 'three';

export type RigAction = 'idle' | 'walk' | 'attack' | 'fly';
export type ActorRigTheme = 'hero' | 'ally' | 'enemy' | 'boss' | 'npc';

export interface WuxiaRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  hairTail: THREE.Group;
  capeUpper: THREE.Group;
  capeLower: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  swordPivot: THREE.Group;
  swordGlowMat: THREE.MeshBasicMaterial;
}

interface ThemePalette {
  robeDark: number;
  robeLight: number;
  sash: number;
  blade: number;
  bladeEmissive: number;
  glow: number;
  hasWeapon: boolean;
  bladeLen: number;
  bladeWidth: number;
}

const THEME_PALETTES: Record<ActorRigTheme, ThemePalette> = {
  hero: {
    robeDark: 0x1e3545,
    robeLight: 0xdce6eb,
    sash: 0xc9a05c,
    blade: 0xd9f6ff,
    bladeEmissive: 0x226658,
    glow: 0x62f2c8,
    hasWeapon: true,
    bladeLen: 0.96,
    bladeWidth: 0.045,
  },
  ally: {
    robeDark: 0x2c4259,
    robeLight: 0xeaf2f7,
    sash: 0x74c7ff,
    blade: 0xe6f8ff,
    bladeEmissive: 0x2a5f8a,
    glow: 0x74c7ff,
    hasWeapon: true,
    bladeLen: 0.92,
    bladeWidth: 0.042,
  },
  enemy: {
    robeDark: 0x2a1418,
    robeLight: 0x5c2429,
    sash: 0xb83232,
    blade: 0x9aa4b0,
    bladeEmissive: 0x5c1414,
    glow: 0xff5a5a,
    hasWeapon: true,
    bladeLen: 0.9,
    bladeWidth: 0.085,
  },
  boss: {
    robeDark: 0x181529,
    robeLight: 0x3b2c5e,
    sash: 0xffb703,
    blade: 0x9eeeff,
    bladeEmissive: 0x246b8f,
    glow: 0x58d8ff,
    hasWeapon: true,
    bladeLen: 1.24,
    bladeWidth: 0.095,
  },
  npc: {
    robeDark: 0x3b352c,
    robeLight: 0xc8beaa,
    sash: 0x9e8252,
    blade: 0xd9f6ff,
    bladeEmissive: 0x000000,
    glow: 0x000000,
    hasWeapon: false,
    bladeLen: 0,
    bladeWidth: 0,
  },
};

/**
 * 构建带完整铰接骨骼的暗调武侠 3D 人形模型（总高约 1.85 单位，脚底原点 y=0）。
 * 支持主角 / 队友 / 敌对刀客 / 玄霜剑魔首领 / 城镇居民 5 套主题，并作为未放置外部 .glb 模型时的兜底骨骼。
 */
export function createWuxiaRig(theme: ActorRigTheme = 'hero'): WuxiaRig {
  const pal = THEME_PALETTES[theme];
  const root = new THREE.Group();

  const robeDark = new THREE.MeshStandardMaterial({ color: pal.robeDark, roughness: 0.72, metalness: 0.12 });
  const robeLight = new THREE.MeshStandardMaterial({ color: pal.robeLight, roughness: 0.74, metalness: 0.06 });
  const sashMat = new THREE.MeshStandardMaterial({ color: pal.sash, roughness: 0.35, metalness: 0.65 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.65, metalness: 0.15 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xebd1ba, roughness: 0.65, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: theme === 'boss' ? 0xdde8f2 : 0x121418, roughness: 0.5, metalness: 0.15 });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: pal.blade,
    emissive: pal.bladeEmissive,
    emissiveIntensity: theme === 'boss' ? 0.75 : 0.45,
    roughness: 0.2,
    metalness: 0.85,
  });
  const swordGlowMat = new THREE.MeshBasicMaterial({
    color: pal.glow,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.2, 10), robeDark);
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.2, 0.075, 12), sashMat);
  belt.position.y = 0.08;
  hips.add(belt);

  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);

  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.175, 0.52, 10), robeDark);
  chest.position.y = 0.26;
  torso.add(chest);

  const innerLapel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.22), robeLight);
  innerLapel.position.set(0, 0.34, 0.08);
  torso.add(innerLapel);

  const shoulders = new THREE.Mesh(
    new THREE.BoxGeometry(theme === 'boss' ? 0.6 : 0.5, theme === 'boss' ? 0.16 : 0.12, 0.24),
    theme === 'boss' ? sashMat : robeDark
  );
  shoulders.position.y = 0.48;
  torso.add(shoulders);

  // 两段式披风/道袍后摆
  const capeUpper = new THREE.Group();
  capeUpper.position.set(0, 0.48, -0.13);
  torso.add(capeUpper);
  const capeTopMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.04), robeDark);
  capeTopMesh.position.y = -0.24;
  capeUpper.add(capeTopMesh);

  const capeLower = new THREE.Group();
  capeLower.position.set(0, -0.46, 0);
  capeUpper.add(capeLower);
  const capeBotMesh = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.46, 0.035), robeLight);
  capeBotMesh.position.y = -0.23;
  capeLower.add(capeBotMesh);

  // 头部 + 束发玉冠 / 斗笠
  const head = new THREE.Group();
  head.position.y = 0.58;
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.1, 8), skinMat);
  neck.position.y = 0.03;
  head.add(neck);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), skinMat);
  headMesh.position.y = 0.18;
  head.add(headMesh);

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.168, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hairCap.position.y = 0.19;
  head.add(hairCap);

  if (theme === 'enemy') {
    // 江湖刀客竹编斗笠
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.16, 14), sashMat);
    hat.position.y = 0.34;
    head.add(hat);
  } else {
    const topknot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.11, 10), hairMat);
    topknot.position.set(0, 0.37, -0.02);
    head.add(topknot);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.014, 8, 12), sashMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 0.34, -0.02);
    head.add(crown);
  }

  const hairTail = new THREE.Group();
  hairTail.position.set(0, 0.18, -0.15);
  head.add(hairTail);
  const tailMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.045), hairMat);
  tailMesh.position.y = -0.2;
  hairTail.add(tailMesh);

  const buildLeg = (xSign: number) => {
    const hip = new THREE.Group();
    hip.position.set(xSign * 0.125, -0.06, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.072, 0.42, 8), robeLight);
    thigh.position.y = -0.21;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.4, 8), bootMat);
    shin.position.y = -0.2;
    knee.add(shin);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.22), bootMat);
    foot.position.set(0, -0.4, 0.05);
    knee.add(foot);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  const buildArm = (xSign: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(xSign * 0.28, 0.45, 0);
    torso.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.082, 0.3, 8), robeDark);
    upper.position.y = -0.15;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);

    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.055, 0.28, 8), robeLight);
    lower.position.y = -0.14;
    elbow.add(lower);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), skinMat);
    hand.position.y = -0.29;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  const swordPivot = new THREE.Group();
  swordPivot.position.set(0, -0.3, 0.03);
  rightArm.elbow.add(swordPivot);

  if (pal.hasWeapon) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.22, 8), bootMat);
    grip.rotation.x = Math.PI / 2;
    swordPivot.add(grip);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.04), sashMat);
    guard.position.z = 0.11;
    swordPivot.add(guard);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(pal.bladeWidth, 0.018, pal.bladeLen), bladeMat);
    blade.position.z = 0.12 + pal.bladeLen * 0.5;
    swordPivot.add(blade);

    const swordGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.26, pal.bladeLen * 1.08), swordGlowMat);
    swordGlow.rotation.x = -Math.PI / 2;
    swordGlow.position.z = 0.12 + pal.bladeLen * 0.52;
    swordPivot.add(swordGlow);
  }

  return {
    root,
    hips,
    torso,
    head,
    hairTail,
    capeUpper,
    capeLower,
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
  };
}

/**
 * 驱动 3D 武侠角色四态骨骼动画：
 * - idle：平时自然挺拔站立（收剑斜垂，绝非战斗弓步）
 * - walk：双腿交替迈步 + 膝盖自然弯曲 + 反相摆臂 + 披风与发带后飘
 * - attack：蓄力高举 -> 150° 爆发斜劈（亮起青金/寒霜剑芒）-> 收剑回稳
 * - fly：御剑凌空破风（双足踏剑微倾 + 一手掐剑诀 + 披风长发剧烈后扬）
 */
export function applyWuxiaPose(rig: WuxiaRig, action: RigAction, phase: number): void {
  rig.hips.position.y = 0.92;
  rig.hips.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.swordGlowMat.opacity = 0;

  if (action === 'fly') {
    const wave = Math.sin(phase * Math.PI * 2);
    rig.hips.position.y = 0.94 + wave * 0.03;
    rig.torso.rotation.x = 0.22;
    rig.leftHip.rotation.set(-0.18, 0, -0.06);
    rig.leftKnee.rotation.set(0.24, 0, 0);
    rig.rightHip.rotation.set(0.14, 0, 0.06);
    rig.rightKnee.rotation.set(0.16, 0, 0);
    // 左手背负腰后，右手掐剑诀平伸
    rig.leftShoulder.rotation.set(0.45, 0, -0.22);
    rig.leftElbow.rotation.set(-0.65, 0, 0);
    rig.rightShoulder.rotation.set(-0.65, 0.15, 0.25);
    rig.rightElbow.rotation.set(-0.45, 0, 0);
    rig.swordPivot.rotation.set(0.5, 0, 0);
    rig.capeUpper.rotation.x = 0.68 + wave * 0.1;
    rig.capeLower.rotation.x = 0.46 + Math.cos(phase * Math.PI * 2) * 0.14;
    rig.hairTail.rotation.x = 0.72 + wave * 0.12;
    return;
  }

  if (action === 'idle') {
    const breath = Math.sin(phase * Math.PI * 2);
    rig.hips.position.y = 0.92 + breath * 0.015;
    rig.torso.rotation.x = 0.03 + breath * 0.015;
    rig.head.rotation.y = Math.sin(phase * Math.PI * 2 * 0.5) * 0.07;

    rig.leftHip.rotation.set(-0.04, 0, -0.05);
    rig.leftKnee.rotation.set(0.06, 0, 0);
    rig.rightHip.rotation.set(0.04, 0, 0.05);
    rig.rightKnee.rotation.set(0.04, 0, 0);

    rig.leftShoulder.rotation.set(0.08, 0, -0.12 - breath * 0.02);
    rig.leftElbow.rotation.set(-0.18, 0, 0);
    rig.rightShoulder.rotation.set(0.14, 0, 0.14 + breath * 0.02);
    rig.rightElbow.rotation.set(-0.26, 0, 0);
    rig.swordPivot.rotation.set(0.95, 0, 0);

    rig.capeUpper.rotation.x = 0.12 + breath * 0.04;
    rig.capeLower.rotation.x = 0.08 + Math.cos(phase * Math.PI * 2) * 0.05;
    rig.hairTail.rotation.x = 0.14 + breath * 0.05;
    return;
  }

  if (action === 'walk') {
    const a = phase * Math.PI * 2;
    const stride = Math.sin(a);
    const lift = Math.abs(Math.cos(a));

    rig.hips.position.y = 0.9 + (1 - lift) * 0.065;
    rig.hips.rotation.y = stride * 0.16;
    rig.torso.rotation.x = 0.14;
    rig.torso.rotation.y = -stride * 0.14;
    rig.head.rotation.y = stride * 0.06;

    rig.leftHip.rotation.set(-stride * 0.68, 0, -0.03);
    rig.leftKnee.rotation.set(Math.max(0.08, Math.sin(a - 0.85) * 0.78), 0, 0);
    rig.rightHip.rotation.set(stride * 0.68, 0, 0.03);
    rig.rightKnee.rotation.set(Math.max(0.08, Math.sin(a + Math.PI - 0.85) * 0.78), 0, 0);

    rig.leftShoulder.rotation.set(stride * 0.56, 0, -0.1);
    rig.leftElbow.rotation.set(-0.35 - Math.max(0, stride) * 0.35, 0, 0);
    rig.rightShoulder.rotation.set(-stride * 0.42 + 0.18, 0, 0.16);
    rig.rightElbow.rotation.set(-0.32 - Math.max(0, -stride) * 0.25, 0, 0);
    rig.swordPivot.rotation.set(1.18, 0, 0);

    rig.capeUpper.rotation.x = 0.36 + lift * 0.14;
    rig.capeLower.rotation.x = 0.28 + Math.sin(a - 0.6) * 0.18;
    rig.hairTail.rotation.x = 0.42 + lift * 0.16;
    return;
  }

  const p = Math.max(0, Math.min(1, phase));
  if (p < 0.25) {
    const k = p / 0.25;
    rig.hips.position.y = 0.9 - k * 0.05;
    rig.torso.rotation.y = -0.55 * k;
    rig.torso.rotation.x = -0.1 * k;
    rig.leftHip.rotation.set(-0.32 * k, 0, -0.08);
    rig.leftKnee.rotation.set(0.35 * k, 0, 0);
    rig.rightHip.rotation.set(0.28 * k, 0, 0.08);
    rig.rightKnee.rotation.set(0.22 * k, 0, 0);

    rig.rightShoulder.rotation.set(-2.15 * k, 0.25 * k, 0.42 * k);
    rig.rightElbow.rotation.set(-0.55 * k, 0, 0);
    rig.leftShoulder.rotation.set(0.45 * k, 0, -0.3 * k);
    rig.leftElbow.rotation.set(-0.6 * k, 0, 0);
    rig.swordPivot.rotation.set(0.25, 0, 0);
    rig.swordGlowMat.opacity = 0.25 * k;
  } else if (p < 0.58) {
    const k = (p - 0.25) / 0.33;
    const ease = Math.sin(k * Math.PI * 0.5);
    rig.hips.position.y = 0.85;
    rig.torso.rotation.y = -0.55 + ease * 1.25;
    rig.torso.rotation.x = 0.24 * ease;
    rig.leftHip.rotation.set(-0.46, 0, -0.08);
    rig.leftKnee.rotation.set(0.45, 0, 0);
    rig.rightHip.rotation.set(0.42, 0, 0.08);
    rig.rightKnee.rotation.set(0.32, 0, 0);

    rig.rightShoulder.rotation.set(-2.15 + ease * 2.95, 0.25 - ease * 0.55, 0.42 - ease * 0.62);
    rig.rightElbow.rotation.set(-0.55 + ease * 0.4, 0, 0);
    rig.leftShoulder.rotation.set(0.45 - ease * 0.8, 0, -0.35);
    rig.leftElbow.rotation.set(-0.5, 0, 0);
    rig.swordPivot.rotation.set(0.15, 0, 0);
    rig.swordGlowMat.opacity = 0.88 * (1 - k * 0.35);
  } else {
    const k = 1 - (p - 0.58) / 0.42;
    rig.hips.position.y = 0.92 - 0.07 * k;
    rig.torso.rotation.y = 0.7 * k;
    rig.torso.rotation.x = 0.24 * k;
    rig.leftHip.rotation.set(-0.46 * k, 0, -0.05);
    rig.leftKnee.rotation.set(0.45 * k, 0, 0);
    rig.rightHip.rotation.set(0.42 * k, 0, 0.05);
    rig.rightKnee.rotation.set(0.32 * k, 0, 0);

    rig.rightShoulder.rotation.set(0.8 * k + 0.14 * (1 - k), -0.3 * k, -0.2 * k + 0.14 * (1 - k));
    rig.rightElbow.rotation.set(-0.15 * k - 0.26 * (1 - k), 0, 0);
    rig.leftShoulder.rotation.set(-0.35 * k + 0.08 * (1 - k), 0, -0.12);
    rig.leftElbow.rotation.set(-0.3, 0, 0);
    rig.swordPivot.rotation.set(0.15 * k + 0.95 * (1 - k), 0, 0);
    rig.swordGlowMat.opacity = 0.4 * k;
  }

  rig.capeUpper.rotation.x = 0.45;
  rig.capeLower.rotation.x = 0.36;
  rig.hairTail.rotation.x = 0.48;
}
