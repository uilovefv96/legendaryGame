import * as THREE from 'three';

export type RigAction = 'idle' | 'walk' | 'attack' | 'fly';
export type ActorRigTheme = 'hero' | 'ally' | 'enemy' | 'boss' | 'npc';

/** 模块化换装与外观装饰配置（数据驱动，0 外部绑骨成本即可自由组合时装与挂件）。 */
export interface WuxiaAppearance {
  robeDark?: number;
  robeLight?: number;
  sash?: number;
  hasHat?: boolean;
  hasCape?: boolean;
  hasSplitRobe?: boolean;
  hasWeapon?: boolean;
}

export interface WuxiaRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  hairTail: THREE.Group;
  headRibbonL: THREE.Group;
  headRibbonR: THREE.Group;
  capeUpper: THREE.Group;
  capeLower: THREE.Group;
  frontFlap: THREE.Group;
  backFlap: THREE.Group;
  leftFlap: THREE.Group;
  rightFlap: THREE.Group;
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
  pants: number;
  sash: number;
  trim: number;
  blade: number;
  bladeEmissive: number;
  glow: number;
  hasWeapon: boolean;
  hasHat: boolean;
  hasCape: boolean;
  hasSplitRobe: boolean;
  bladeLen: number;
  bladeWidth: number;
}

/**
 * 国风低饱和清冷配色表（针对暗青雪桥底图校准明度，杜绝纯黑剪影）：
 * - hero：天青灰 + 素白交领 + 鎏金玉带
 * - ally：月白 + 淡青滚边
 * - enemy：暗绛红 + 暖炭灰劲装 + 竹编斗笠（明度足够在雪桥上清晰辨认）
 * - boss：玄紫重甲 + 鎏金护肩 + 银白长发
 * - npc：暖米白 + 青灰儒袍
 */
const THEME_PALETTES: Record<ActorRigTheme, ThemePalette> = {
  hero: {
    robeDark: 0x2c4e63,
    robeLight: 0xe6eff4,
    pants: 0x222c36,
    sash: 0xd8b16a,
    trim: 0x72b6c8,
    blade: 0xe4faff,
    bladeEmissive: 0x277a6a,
    glow: 0x62f2c8,
    hasWeapon: true,
    hasHat: false,
    hasCape: true,
    hasSplitRobe: true,
    bladeLen: 1.02,
    bladeWidth: 0.044,
  },
  ally: {
    robeDark: 0x42617d,
    robeLight: 0xf0f6fa,
    pants: 0x2b3948,
    sash: 0x82ceff,
    trim: 0xb8dcf0,
    blade: 0xebfaff,
    bladeEmissive: 0x2c6594,
    glow: 0x74c7ff,
    hasWeapon: true,
    hasHat: false,
    hasCape: true,
    hasSplitRobe: true,
    bladeLen: 0.96,
    bladeWidth: 0.04,
  },
  enemy: {
    robeDark: 0x6b2c32,
    robeLight: 0x9e4b44,
    pants: 0x322b2e,
    sash: 0xcf9b58,
    trim: 0xb85248,
    blade: 0xc2ccd6,
    bladeEmissive: 0x7a1c1c,
    glow: 0xff5a5a,
    hasWeapon: true,
    hasHat: true,
    hasCape: false,
    hasSplitRobe: true,
    bladeLen: 0.94,
    bladeWidth: 0.076,
  },
  boss: {
    robeDark: 0x342854,
    robeLight: 0x5c488a,
    pants: 0x221c33,
    sash: 0xffbf2e,
    trim: 0x78c8ff,
    blade: 0xb4f2ff,
    bladeEmissive: 0x2a7aa6,
    glow: 0x58d8ff,
    hasWeapon: true,
    hasHat: false,
    hasCape: true,
    hasSplitRobe: true,
    bladeLen: 1.28,
    bladeWidth: 0.088,
  },
  npc: {
    robeDark: 0x565046,
    robeLight: 0xe3dac6,
    pants: 0x35322d,
    sash: 0xb49562,
    trim: 0x968974,
    blade: 0xd9f6ff,
    bladeEmissive: 0x000000,
    glow: 0x000000,
    hasWeapon: false,
    hasHat: false,
    hasCape: false,
    hasSplitRobe: true,
    bladeLen: 0,
    bladeWidth: 0,
  },
};

let cachedFaceTexture: THREE.CanvasTexture | null = null;

/** 生成简洁清雅的国风面部眉眼贴图（避免近看呈无面木偶，同时保持 2.5D 低饱和画风）。 */
function getWuxiaFaceTexture(): THREE.CanvasTexture {
  if (cachedFaceTexture) return cachedFaceTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f0d7c0';
    ctx.fillRect(0, 0, 128, 128);

    // 柔和颧骨与下颌阴影
    const cheek = ctx.createLinearGradient(0, 0, 0, 128);
    cheek.addColorStop(0, 'rgba(210, 170, 145, 0.16)');
    cheek.addColorStop(0.55, 'rgba(255, 240, 225, 0)');
    cheek.addColorStop(1, 'rgba(175, 130, 108, 0.28)');
    ctx.fillStyle = cheek;
    ctx.fillRect(0, 0, 128, 128);

    // 剑眉
    ctx.strokeStyle = '#241e1c';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(41, 55);
    ctx.lineTo(56, 57);
    ctx.moveTo(87, 55);
    ctx.lineTo(72, 57);
    ctx.stroke();

    // 丹凤眼轮廓
    ctx.fillStyle = '#1e1918';
    ctx.beginPath();
    ctx.ellipse(49, 64, 5.2, 2.8, 0.08, 0, Math.PI * 2);
    ctx.ellipse(79, 64, 5.2, 2.8, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // 极轻眼神高光
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(48, 63, 1.1, 0, Math.PI * 2);
    ctx.arc(78, 63, 1.1, 0, Math.PI * 2);
    ctx.fill();

    // 淡雅唇色
    ctx.strokeStyle = '#b47468';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(58, 86);
    ctx.quadraticCurveTo(64, 88, 70, 86);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedFaceTexture = tex;
  return tex;
}

/**
 * 构建精修版国风 3D 分体骨骼角色（前后左右四片独立开叉长袍下摆 + 独立双腿 + 双段披风 + 发带）：
 * - 长袍下摆随迈步自然掀开与后扬，彻底解决实心模型绑骨粘腿与穿模问题；
 * - 支持通过 `appearance` 参数数据驱动换装、配色、斗笠、披风与武器。
 */
export function createWuxiaRig(
  theme: ActorRigTheme = 'hero',
  appearance?: WuxiaAppearance
): WuxiaRig {
  const basePal = THEME_PALETTES[theme];
  const pal: ThemePalette = {
    ...basePal,
    robeDark: appearance?.robeDark ?? basePal.robeDark,
    robeLight: appearance?.robeLight ?? basePal.robeLight,
    sash: appearance?.sash ?? basePal.sash,
    hasHat: appearance?.hasHat ?? basePal.hasHat,
    hasCape: appearance?.hasCape ?? basePal.hasCape,
    hasSplitRobe: appearance?.hasSplitRobe ?? basePal.hasSplitRobe,
    hasWeapon: appearance?.hasWeapon ?? basePal.hasWeapon,
  };

  const root = new THREE.Group();

  // 国风哑光材质（高 roughness 低 metalness，与雪镇手绘底图无缝融合）
  const robeDark = new THREE.MeshStandardMaterial({
    color: pal.robeDark,
    roughness: 0.84,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const robeLight = new THREE.MeshStandardMaterial({
    color: pal.robeLight,
    roughness: 0.82,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: pal.pants,
    roughness: 0.86,
    metalness: 0.05,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: pal.trim,
    roughness: 0.72,
    metalness: 0.14,
    side: THREE.DoubleSide,
  });
  const sashMat = new THREE.MeshStandardMaterial({
    color: pal.sash,
    roughness: 0.42,
    metalness: 0.56,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x1e232b,
    roughness: 0.74,
    metalness: 0.12,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf0d7c0,
    roughness: 0.72,
    metalness: 0.02,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: getWuxiaFaceTexture(),
    roughness: 0.74,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: theme === 'boss' ? 0xdde8f2 : 0x161920,
    roughness: 0.56,
    metalness: 0.12,
  });
  const hatMat = new THREE.MeshStandardMaterial({
    color: 0x8f7348,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: pal.blade,
    emissive: pal.bladeEmissive,
    emissiveIntensity: theme === 'boss' ? 0.75 : 0.48,
    roughness: 0.22,
    metalness: 0.82,
  });
  const swordGlowMat = new THREE.MeshBasicMaterial({
    color: pal.glow,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  // 骨盆中段束腰底托
  const pelvisCore = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.168, 0.16, 14), pantsMat);
  pelvisCore.position.y = 0.02;
  hips.add(pelvisCore);

  // 鎏金玉带与前垂玉佩
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.032, 10, 20), sashMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.095;
  hips.add(belt);

  const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.056, 0.035), sashMat);
  beltBuckle.position.set(0, 0.095, 0.175);
  hips.add(beltBuckle);

  // ================= 四片独立开叉长袍下摆（走路时前摆掀开、后摆后扬，绝不粘腿） =================
  const frontFlap = new THREE.Group();
  frontFlap.position.set(0, 0.06, 0.155);
  hips.add(frontFlap);

  const backFlap = new THREE.Group();
  backFlap.position.set(0, 0.06, -0.155);
  hips.add(backFlap);

  const leftFlap = new THREE.Group();
  leftFlap.position.set(-0.165, 0.06, 0);
  hips.add(leftFlap);

  const rightFlap = new THREE.Group();
  rightFlap.position.set(0.165, 0.06, 0);
  hips.add(rightFlap);

  if (pal.hasSplitRobe) {
    // 前摆（素雅镶边长袍前片，略窄于双腿间距，迈步时清晰露出长裤与战靴）
    const frontPanel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.21, 0.56, 10, 1, true, -0.44, 0.88),
      robeLight
    );
    frontPanel.position.set(0, -0.28, -0.155);
    frontFlap.add(frontPanel);

    const frontHem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.205, 0.218, 0.055, 10, 1, true, -0.44, 0.88),
      trimMat
    );
    frontHem.position.set(0, -0.55, -0.155);
    frontFlap.add(frontHem);

    // 后摆（深色长袍后片，跑动时随风大幅后扬）
    const backPanel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.25, 0.62, 12, 1, true, Math.PI - 0.56, 1.12),
      robeDark
    );
    backPanel.position.set(0, -0.31, 0.155);
    backFlap.add(backPanel);

    const backHem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.242, 0.256, 0.06, 12, 1, true, Math.PI - 0.56, 1.12),
      trimMat
    );
    backHem.position.set(0, -0.6, 0.155);
    backFlap.add(backHem);

    // 左右侧开叉护摆
    const sideGeoL = new THREE.CylinderGeometry(0.165, 0.23, 0.5, 8, 1, true, -Math.PI * 0.5 - 0.36, 0.72);
    const leftPanel = new THREE.Mesh(sideGeoL, robeDark);
    leftPanel.position.set(0.165, -0.25, 0);
    leftFlap.add(leftPanel);

    const sideGeoR = new THREE.CylinderGeometry(0.165, 0.23, 0.5, 8, 1, true, Math.PI * 0.5 - 0.36, 0.72);
    const rightPanel = new THREE.Mesh(sideGeoR, robeDark);
    rightPanel.position.set(-0.165, -0.25, 0);
    rightFlap.add(rightPanel);
  }

  // ================= 修身古风上身 =================
  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);

  const chestPoints = [
    new THREE.Vector2(0.155, 0.0),
    new THREE.Vector2(0.172, 0.16),
    new THREE.Vector2(0.212, 0.38),
    new THREE.Vector2(0.188, 0.5),
    new THREE.Vector2(0.088, 0.55),
  ];
  const chest = new THREE.Mesh(new THREE.LatheGeometry(chestPoints, 16), robeDark);
  torso.add(chest);

  // 素白交领中衣与斜襟滚边
  const lapel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.178, 0.14, 0.35, 14, 1, true, -0.52, 1.04),
    robeLight
  );
  lapel.position.set(0, 0.33, 0.036);
  torso.add(lapel);

  // 精致弧面护肩
  const shoulderGeo = new THREE.SphereGeometry(theme === 'boss' ? 0.135 : 0.105, 12, 10);
  const leftPauldron = new THREE.Mesh(shoulderGeo, theme === 'boss' ? sashMat : trimMat);
  leftPauldron.scale.set(1.18, 0.78, 1.0);
  leftPauldron.position.set(-0.225, 0.46, 0);
  torso.add(leftPauldron);

  const rightPauldron = new THREE.Mesh(shoulderGeo, theme === 'boss' ? sashMat : trimMat);
  rightPauldron.scale.set(1.18, 0.78, 1.0);
  rightPauldron.position.set(0.225, 0.46, 0);
  torso.add(rightPauldron);

  // 两段式弧面披风（可按 appearance 开关）
  const capeUpper = new THREE.Group();
  capeUpper.position.set(0, 0.48, -0.1);
  torso.add(capeUpper);
  const capeLower = new THREE.Group();
  capeLower.position.set(0, -0.44, -0.02);
  capeUpper.add(capeLower);

  if (pal.hasCape) {
    const capeTopMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.23, 0.29, 0.45, 14, 1, true, Math.PI * 0.72, Math.PI * 0.56),
      robeDark
    );
    capeTopMesh.position.set(0, -0.225, 0.14);
    capeUpper.add(capeTopMesh);

    const capeBotMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.29, 0.36, 0.43, 14, 1, true, Math.PI * 0.7, Math.PI * 0.6),
      robeLight
    );
    capeBotMesh.position.set(0, -0.215, 0.16);
    capeLower.add(capeBotMesh);
  }

  // ================= 头部、国风面容、发髻与双飘发带 =================
  const head = new THREE.Group();
  head.position.y = 0.56;
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.068, 6, 10), skinMat);
  neck.position.y = 0.04;
  head.add(neck);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.144, 18, 14), faceMat);
  headMesh.scale.set(0.94, 1.06, 0.96);
  headMesh.position.y = 0.19;
  headMesh.rotation.y = -Math.PI * 0.5;
  head.add(headMesh);

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.153, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairMat
  );
  hairCap.scale.set(0.96, 1.06, 1.0);
  hairCap.position.y = 0.2;
  head.add(hairCap);

  // 垂落颊侧的双缕鬓发
  const sideHairGeo = new THREE.CapsuleGeometry(0.022, 0.13, 4, 8);
  const sideHairL = new THREE.Mesh(sideHairGeo, hairMat);
  sideHairL.position.set(-0.115, 0.14, 0.055);
  sideHairL.rotation.z = 0.14;
  head.add(sideHairL);

  const sideHairR = new THREE.Mesh(sideHairGeo, hairMat);
  sideHairR.position.set(0.115, 0.14, 0.055);
  sideHairR.rotation.z = -0.14;
  head.add(sideHairR);

  if (pal.hasHat) {
    // 江湖竹编宽檐斗笠（命名标记，供混元高精斗笠 .glb 就绪时无闪烁替换）
    const fallbackHatGroup = new THREE.Group();
    fallbackHatGroup.name = 'fallback-hat';
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.18, 22, 1, true), hatMat);
    hat.position.y = 0.34;
    fallbackHatGroup.add(hat);
    const hatRim = new THREE.Mesh(new THREE.TorusGeometry(0.415, 0.014, 6, 24), sashMat);
    hatRim.rotation.x = Math.PI / 2;
    hatRim.position.y = 0.252;
    fallbackHatGroup.add(hatRim);
    head.add(fallbackHatGroup);
  } else {
    const topknot = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.06, 6, 10), hairMat);
    topknot.position.set(0, 0.38, -0.02);
    head.add(topknot);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.013, 8, 16), sashMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 0.35, -0.02);
    head.add(crown);
  }

  // 后脑高马尾 + 两条轻盈发带
  const hairTail = new THREE.Group();
  hairTail.position.set(0, 0.19, -0.14);
  head.add(hairTail);
  const tailMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.34, 6, 10), hairMat);
  tailMesh.scale.set(1.35, 1, 0.65);
  tailMesh.position.y = -0.2;
  hairTail.add(tailMesh);

  const headRibbonL = new THREE.Group();
  headRibbonL.position.set(-0.04, 0.31, -0.12);
  head.add(headRibbonL);
  const headRibbonR = new THREE.Group();
  headRibbonR.position.set(0.04, 0.31, -0.12);
  head.add(headRibbonR);

  if (!pal.hasHat && theme !== 'npc') {
    const rMeshL = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.42), trimMat);
    rMeshL.position.y = -0.21;
    headRibbonL.add(rMeshL);

    const rMeshR = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.36), robeLight);
    rMeshR.position.y = -0.18;
    headRibbonR.add(rMeshR);
  }

  // ================= 独立分体双腿 + 束腿绑腿 + 短战靴 =================
  const buildLeg = (xSign: number) => {
    const hip = new THREE.Group();
    hip.position.set(xSign * 0.112, -0.04, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.28, 6, 10), pantsMat);
    thigh.position.y = -0.21;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.29, 6, 10), bootMat);
    shin.position.y = -0.21;
    knee.add(shin);

    // 绑腿护胫环
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.054, 0.12, 10), trimMat);
    wrap.position.y = -0.12;
    knee.add(wrap);

    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.115, 6, 10), bootMat);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(0, -0.4, 0.055);
    knee.add(foot);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // ================= 双臂与束口武侠袖 =================
  const buildArm = (xSign: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(xSign * 0.235, 0.44, 0);
    torso.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.18, 6, 10), robeDark);
    upper.position.y = -0.15;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);

    const sleeve = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.26, 12), robeLight);
    sleeve.rotation.x = Math.PI;
    sleeve.position.y = -0.12;
    elbow.add(sleeve);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.052, 0.08, 10), trimMat);
    cuff.position.y = -0.22;
    elbow.add(cuff);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), skinMat);
    hand.position.y = -0.285;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // ================= 菱形古剑 / 重刀 =================
  const swordPivot = new THREE.Group();
  swordPivot.position.set(0, -0.295, 0.03);
  rightArm.elbow.add(swordPivot);

  if (pal.hasWeapon) {
    const fallbackWeaponGroup = new THREE.Group();
    fallbackWeaponGroup.name = 'fallback-weapon';
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.18, 4, 8), bootMat);
    grip.rotation.x = Math.PI / 2;
    fallbackWeaponGroup.add(grip);

    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.015, 6, 12), sashMat);
    guard.scale.set(1.5, 0.48, 1);
    guard.position.z = 0.11;
    fallbackWeaponGroup.add(guard);

    const blade = new THREE.Mesh(new THREE.ConeGeometry(pal.bladeWidth, pal.bladeLen, 4), bladeMat);
    blade.rotation.x = Math.PI / 2;
    blade.scale.set(1, 1, 0.3);
    blade.position.z = 0.12 + pal.bladeLen * 0.5;
    fallbackWeaponGroup.add(blade);
    swordPivot.add(fallbackWeaponGroup);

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
  };
}

/**
 * 驱动精修版 3D 武侠角色四态骨骼动画：
 * - idle：自然挺拔站立，双脚自然并稳，前后开叉长袍与发带随雪风轻摆
 * - walk：双腿交替利落迈步，前摆随前迈腿自然掀开露脚，后摆与披风向后飘扬（零粘腿、零穿模）
 * - attack：蓄力转腰 -> 爆发斜劈（亮起青金/寒霜剑芒 + 衣摆顺惯性甩开）-> 收剑回稳
 * - fly：御剑凌空破风（披风、后摆、双发带剧烈后扬）
 */
export function applyWuxiaPose(rig: WuxiaRig, action: RigAction, phase: number): void {
  rig.hips.position.y = 0.94;
  rig.hips.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.swordGlowMat.opacity = 0;

  if (action === 'fly') {
    const wave = Math.sin(phase * Math.PI * 2);
    rig.hips.position.y = 0.96 + wave * 0.03;
    rig.torso.rotation.x = 0.22;
    rig.leftHip.rotation.set(-0.18, 0, -0.05);
    rig.leftKnee.rotation.set(0.24, 0, 0);
    rig.rightHip.rotation.set(0.14, 0, 0.05);
    rig.rightKnee.rotation.set(0.16, 0, 0);
    rig.leftShoulder.rotation.set(0.45, 0, -0.22);
    rig.leftElbow.rotation.set(-0.65, 0, 0);
    rig.rightShoulder.rotation.set(-0.65, 0.15, 0.25);
    rig.rightElbow.rotation.set(-0.45, 0, 0);
    rig.swordPivot.rotation.set(0.5, 0, 0);

    rig.frontFlap.rotation.x = -0.26 + wave * 0.08;
    rig.backFlap.rotation.x = 0.58 + wave * 0.12;
    rig.leftFlap.rotation.z = -0.22;
    rig.rightFlap.rotation.z = 0.22;

    rig.capeUpper.rotation.x = 0.68 + wave * 0.1;
    rig.capeLower.rotation.x = 0.46 + Math.cos(phase * Math.PI * 2) * 0.14;
    rig.hairTail.rotation.x = 0.72 + wave * 0.12;
    rig.headRibbonL.rotation.set(0.78 + wave * 0.14, 0, -0.18);
    rig.headRibbonR.rotation.set(0.74 - wave * 0.14, 0, 0.18);
    return;
  }

  if (action === 'idle') {
    const breath = Math.sin(phase * Math.PI * 2);
    const breeze = Math.cos(phase * Math.PI * 2);
    rig.hips.position.y = 0.94 + breath * 0.014;
    rig.torso.rotation.x = 0.025 + breath * 0.014;
    rig.head.rotation.y = Math.sin(phase * Math.PI) * 0.06;

    // 自然挺拔站姿，不再是夸张跨步
    rig.leftHip.rotation.set(-0.03, 0, -0.04);
    rig.leftKnee.rotation.set(0.05, 0, 0);
    rig.rightHip.rotation.set(0.03, 0, 0.04);
    rig.rightKnee.rotation.set(0.04, 0, 0);

    rig.leftShoulder.rotation.set(0.06, 0, -0.11 - breath * 0.02);
    rig.leftElbow.rotation.set(-0.16, 0, 0);
    rig.rightShoulder.rotation.set(0.12, 0, 0.13 + breath * 0.02);
    rig.rightElbow.rotation.set(-0.24, 0, 0);
    rig.swordPivot.rotation.set(0.95, 0, 0);

    // 站立时四片开叉袍摆自然垂落、微风轻拂
    rig.frontFlap.rotation.x = -0.05 + breath * 0.03;
    rig.backFlap.rotation.x = 0.08 + breeze * 0.04;
    rig.leftFlap.rotation.z = -0.05 - breath * 0.02;
    rig.rightFlap.rotation.z = 0.05 + breath * 0.02;

    rig.capeUpper.rotation.x = 0.12 + breath * 0.04;
    rig.capeLower.rotation.x = 0.08 + breeze * 0.05;
    rig.hairTail.rotation.x = 0.14 + breath * 0.05;
    rig.headRibbonL.rotation.set(0.18 + breath * 0.08, 0, -0.08 + breeze * 0.04);
    rig.headRibbonR.rotation.set(0.16 + breeze * 0.08, 0, 0.08 - breath * 0.04);
    return;
  }

  if (action === 'walk') {
    const a = phase * Math.PI * 2;
    const stride = Math.sin(a);
    const lift = Math.abs(Math.cos(a));

    rig.hips.position.y = 0.92 + (1 - lift) * 0.055;
    rig.hips.rotation.y = stride * 0.15;
    rig.torso.rotation.x = 0.13;
    rig.torso.rotation.y = -stride * 0.13;
    rig.head.rotation.y = stride * 0.05;

    // 干脆利落的武侠疾行步态（清晰可见双腿迈步与膝盖屈伸）
    rig.leftHip.rotation.set(-stride * 0.64, 0, -0.025);
    rig.leftKnee.rotation.set(Math.max(0.06, Math.sin(a - 0.85) * 0.72), 0, 0);
    rig.rightHip.rotation.set(stride * 0.64, 0, 0.025);
    rig.rightKnee.rotation.set(Math.max(0.06, Math.sin(a + Math.PI - 0.85) * 0.72), 0, 0);

    rig.leftShoulder.rotation.set(stride * 0.52, 0, -0.1);
    rig.leftElbow.rotation.set(-0.34 - Math.max(0, stride) * 0.32, 0, 0);
    rig.rightShoulder.rotation.set(-stride * 0.38 + 0.18, 0, 0.15);
    rig.rightElbow.rotation.set(-0.3 - Math.max(0, -stride) * 0.24, 0, 0);
    rig.swordPivot.rotation.set(1.16, 0, 0);

    // 关键表现：前摆随前迈大腿向前掀开露出脚步，后摆和侧摆顺风飘扬
    const forwardKick = Math.abs(stride);
    rig.frontFlap.rotation.x = -(0.28 + forwardKick * 0.34);
    rig.frontFlap.rotation.z = stride * 0.08;
    rig.backFlap.rotation.x = 0.38 + forwardKick * 0.24;
    rig.leftFlap.rotation.z = -(0.16 + Math.max(0, -stride) * 0.16);
    rig.rightFlap.rotation.z = 0.16 + Math.max(0, stride) * 0.16;

    rig.capeUpper.rotation.x = 0.36 + lift * 0.14;
    rig.capeLower.rotation.x = 0.28 + Math.sin(a - 0.6) * 0.18;
    rig.hairTail.rotation.x = 0.42 + lift * 0.16;
    rig.headRibbonL.rotation.set(0.52 + lift * 0.18, 0, -0.12 + stride * 0.08);
    rig.headRibbonR.rotation.set(0.48 + (1 - lift) * 0.18, 0, 0.12 - stride * 0.08);
    return;
  }

  // attack：蓄力 -> 爆发斜劈 -> 收剑
  const p = Math.max(0, Math.min(1, phase));
  if (p < 0.25) {
    const k = p / 0.25;
    rig.hips.position.y = 0.92 - k * 0.05;
    rig.torso.rotation.y = -0.55 * k;
    rig.torso.rotation.x = -0.1 * k;
    rig.leftHip.rotation.set(-0.3 * k, 0, -0.07);
    rig.leftKnee.rotation.set(0.32 * k, 0, 0);
    rig.rightHip.rotation.set(0.26 * k, 0, 0.07);
    rig.rightKnee.rotation.set(0.2 * k, 0, 0);

    rig.rightShoulder.rotation.set(-2.15 * k, 0.25 * k, 0.42 * k);
    rig.rightElbow.rotation.set(-0.55 * k, 0, 0);
    rig.leftShoulder.rotation.set(0.45 * k, 0, -0.3 * k);
    rig.leftElbow.rotation.set(-0.6 * k, 0, 0);
    rig.swordPivot.rotation.set(0.25, 0, 0);
    rig.swordGlowMat.opacity = 0.25 * k;
  } else if (p < 0.58) {
    const k = (p - 0.25) / 0.33;
    const ease = Math.sin(k * Math.PI * 0.5);
    rig.hips.position.y = 0.87;
    rig.torso.rotation.y = -0.55 + ease * 1.25;
    rig.torso.rotation.x = 0.24 * ease;
    rig.leftHip.rotation.set(-0.44, 0, -0.07);
    rig.leftKnee.rotation.set(0.42, 0, 0);
    rig.rightHip.rotation.set(0.4, 0, 0.07);
    rig.rightKnee.rotation.set(0.3, 0, 0);

    rig.rightShoulder.rotation.set(-2.15 + ease * 2.95, 0.25 - ease * 0.55, 0.42 - ease * 0.62);
    rig.rightElbow.rotation.set(-0.55 + ease * 0.4, 0, 0);
    rig.leftShoulder.rotation.set(0.45 - ease * 0.8, 0, -0.35);
    rig.leftElbow.rotation.set(-0.5, 0, 0);
    rig.swordPivot.rotation.set(0.15, 0, 0);
    rig.swordGlowMat.opacity = 0.9 * (1 - k * 0.32);
  } else {
    const k = 1 - (p - 0.58) / 0.42;
    rig.hips.position.y = 0.94 - 0.07 * k;
    rig.torso.rotation.y = 0.7 * k;
    rig.torso.rotation.x = 0.24 * k;
    rig.leftHip.rotation.set(-0.44 * k, 0, -0.04);
    rig.leftKnee.rotation.set(0.42 * k, 0, 0);
    rig.rightHip.rotation.set(0.4 * k, 0, 0.04);
    rig.rightKnee.rotation.set(0.3 * k, 0, 0);

    rig.rightShoulder.rotation.set(0.8 * k + 0.12 * (1 - k), -0.3 * k, -0.2 * k + 0.13 * (1 - k));
    rig.rightElbow.rotation.set(-0.15 * k - 0.24 * (1 - k), 0, 0);
    rig.leftShoulder.rotation.set(-0.35 * k + 0.06 * (1 - k), 0, -0.11);
    rig.leftElbow.rotation.set(-0.3, 0, 0);
    rig.swordPivot.rotation.set(0.15 * k + 0.95 * (1 - k), 0, 0);
    rig.swordGlowMat.opacity = 0.42 * k;
  }

  rig.frontFlap.rotation.x = -0.38;
  rig.backFlap.rotation.x = 0.42;
  rig.leftFlap.rotation.z = -0.24;
  rig.rightFlap.rotation.z = 0.24;
  rig.capeUpper.rotation.x = 0.45;
  rig.capeLower.rotation.x = 0.36;
  rig.hairTail.rotation.x = 0.48;
  rig.headRibbonL.rotation.set(0.56, 0, -0.16);
  rig.headRibbonR.rotation.set(0.54, 0, 0.16);
}
