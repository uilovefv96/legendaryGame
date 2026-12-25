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
    bladeWidth: 0.042,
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
    bladeWidth: 0.04,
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
    bladeWidth: 0.075,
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
    bladeWidth: 0.088,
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
 * 构建平滑曲面古风武侠 3D 骨骼模型（使用 CapsuleGeometry + LatheGeometry 曲面建模，告别方块感）。
 * 未在 `public/assets/models/` 放置外部商业 `.glb` 模型时自动作为兜底外观。
 */
export function createWuxiaRig(theme: ActorRigTheme = 'hero'): WuxiaRig {
  const pal = THEME_PALETTES[theme];
  const root = new THREE.Group();

  const robeDark = new THREE.MeshStandardMaterial({ color: pal.robeDark, roughness: 0.68, metalness: 0.12 });
  const robeLight = new THREE.MeshStandardMaterial({ color: pal.robeLight, roughness: 0.72, metalness: 0.06 });
  const sashMat = new THREE.MeshStandardMaterial({ color: pal.sash, roughness: 0.32, metalness: 0.68 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.62, metalness: 0.16 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xebd1ba, roughness: 0.62, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({
    color: theme === 'boss' ? 0xdde8f2 : 0x121418,
    roughness: 0.45,
    metalness: 0.18,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: pal.blade,
    emissive: pal.bladeEmissive,
    emissiveIntensity: theme === 'boss' ? 0.75 : 0.45,
    roughness: 0.18,
    metalness: 0.88,
  });
  const swordGlowMat = new THREE.MeshBasicMaterial({
    color: pal.glow,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });
  const capeMat = new THREE.MeshStandardMaterial({
    color: pal.robeDark,
    roughness: 0.75,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const capeHemMat = new THREE.MeshStandardMaterial({
    color: pal.robeLight,
    roughness: 0.75,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);

  // 流线型道袍裙摆（LatheGeometry 柔和展开，替代生硬圆柱/方块）
  const skirtPoints = [
    new THREE.Vector2(0.16, 0.12),
    new THREE.Vector2(0.18, 0.0),
    new THREE.Vector2(0.24, -0.22),
    new THREE.Vector2(0.28, -0.44),
  ];
  const skirt = new THREE.Mesh(new THREE.LatheGeometry(skirtPoints, 16), robeDark);
  hips.add(skirt);

  // 鎏金玉带与前垂玉佩流苏
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.178, 0.032, 10, 20), sashMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.09;
  hips.add(belt);

  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);

  // 曲面修身胸腹（LatheGeometry 呈现宽肩细腰古风轮廓）
  const chestPoints = [
    new THREE.Vector2(0.16, 0.0),
    new THREE.Vector2(0.175, 0.16),
    new THREE.Vector2(0.215, 0.38),
    new THREE.Vector2(0.19, 0.5),
    new THREE.Vector2(0.09, 0.55),
  ];
  const chest = new THREE.Mesh(new THREE.LatheGeometry(chestPoints, 16), robeDark);
  torso.add(chest);

  // 素白交领内襟（平滑圆弧贴合前胸）
  const lapel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.14, 0.34, 14, 1, true, -0.55, 1.1),
    robeLight
  );
  lapel.position.set(0, 0.33, 0.035);
  torso.add(lapel);

  // 圆润流线护肩
  const shoulderGeo = new THREE.SphereGeometry(theme === 'boss' ? 0.135 : 0.11, 12, 10);
  const leftPauldron = new THREE.Mesh(shoulderGeo, theme === 'boss' ? sashMat : robeDark);
  leftPauldron.scale.set(1.15, 0.85, 1.0);
  leftPauldron.position.set(-0.23, 0.46, 0);
  torso.add(leftPauldron);

  const rightPauldron = new THREE.Mesh(shoulderGeo, theme === 'boss' ? sashMat : robeDark);
  rightPauldron.scale.set(1.15, 0.85, 1.0);
  rightPauldron.position.set(0.23, 0.46, 0);
  torso.add(rightPauldron);

  // 弧面飘逸披风（两段式曲面圆柱弧片，无直角方块边）
  const capeUpper = new THREE.Group();
  capeUpper.position.set(0, 0.48, -0.1);
  torso.add(capeUpper);
  const capeTopMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.3, 0.46, 14, 1, true, Math.PI * 0.72, Math.PI * 0.56),
    capeMat
  );
  capeTopMesh.position.set(0, -0.23, 0.14);
  capeUpper.add(capeTopMesh);

  const capeLower = new THREE.Group();
  capeLower.position.set(0, -0.44, -0.02);
  capeUpper.add(capeLower);
  const capeBotMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.37, 0.44, 14, 1, true, Math.PI * 0.7, Math.PI * 0.6),
    capeHemMat
  );
  capeBotMesh.position.set(0, -0.22, 0.16);
  capeLower.add(capeBotMesh);

  // 头部 + 束发玉冠 / 江湖斗笠 + 流线飘发
  const head = new THREE.Group();
  head.position.y = 0.56;
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.07, 6, 10), skinMat);
  neck.position.y = 0.04;
  head.add(neck);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.148, 16, 14), skinMat);
  headMesh.scale.set(0.95, 1.08, 0.98);
  headMesh.position.y = 0.19;
  head.add(headMesh);

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.156, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.64),
    hairMat
  );
  hairCap.scale.set(0.97, 1.08, 1.0);
  hairCap.position.y = 0.2;
  head.add(hairCap);

  if (theme === 'enemy') {
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.17, 20), sashMat);
    hat.position.y = 0.34;
    head.add(hat);
  } else {
    const topknot = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.06, 6, 10), hairMat);
    topknot.position.set(0, 0.38, -0.02);
    head.add(topknot);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.013, 8, 16), sashMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 0.35, -0.02);
    head.add(crown);
  }

  const hairTail = new THREE.Group();
  hairTail.position.set(0, 0.18, -0.14);
  head.add(hairTail);
  const tailMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.34, 6, 10), hairMat);
  tailMesh.scale.set(1.4, 1, 0.65);
  tailMesh.position.y = -0.2;
  hairTail.add(tailMesh);

  // 平滑胶囊曲面双腿与圆润长靴
  const buildLeg = (xSign: number) => {
    const hip = new THREE.Group();
    hip.position.set(xSign * 0.115, -0.06, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.28, 6, 10), robeLight);
    thigh.position.y = -0.21;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.28, 6, 10), bootMat);
    shin.position.y = -0.2;
    knee.add(shin);

    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.11, 6, 10), bootMat);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(0, -0.39, 0.055);
    knee.add(foot);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // 平滑胶囊双臂与古风宽袖
  const buildArm = (xSign: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(xSign * 0.24, 0.44, 0);
    torso.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.18, 6, 10), robeDark);
    upper.position.y = -0.15;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);

    const sleeve = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.28, 12), robeLight);
    sleeve.rotation.x = Math.PI;
    sleeve.position.y = -0.13;
    elbow.add(sleeve);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 10), skinMat);
    hand.position.y = -0.29;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // 菱形锋利长剑（无方块笨重感）
  const swordPivot = new THREE.Group();
  swordPivot.position.set(0, -0.3, 0.03);
  rightArm.elbow.add(swordPivot);

  if (pal.hasWeapon) {
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.18, 4, 8), bootMat);
    grip.rotation.x = Math.PI / 2;
    swordPivot.add(grip);

    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 6, 12), sashMat);
    guard.scale.set(1.5, 0.5, 1);
    guard.position.z = 0.11;
    swordPivot.add(guard);

    const blade = new THREE.Mesh(new THREE.ConeGeometry(pal.bladeWidth, pal.bladeLen, 4), bladeMat);
    blade.rotation.x = Math.PI / 2;
    blade.scale.set(1, 1, 0.32);
    blade.position.z = 0.12 + pal.bladeLen * 0.5;
    swordPivot.add(blade);

    const swordGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.24, pal.bladeLen * 1.06), swordGlowMat);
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
