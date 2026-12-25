import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** 标准化模块化换装与外显装饰槽位（兼容 Mixamo 标准人形骨架）。 */
export type AccessorySlot = 'head' | 'back' | 'waist' | 'rightHand' | 'leftHand';

const SLOT_BONE_PATTERNS: Record<AccessorySlot, RegExp[]> = {
  head: [/head$/i, /headtop/i],
  back: [/spine2$/i, /spine1$/i, /upperchest$/i],
  waist: [/hips$/i, /pelvis$/i, /spine$/i],
  rightHand: [/righthand$/i, /handr$/i],
  leftHand: [/lefthand$/i, /handl$/i],
};

export interface DynamicRibbonHandle {
  update: (timeSec: number, speedNorm: number) => void;
}

const gltfLoader = new GLTFLoader();
const accessoryCache = new Map<string, Promise<THREE.Group | null>>();

/** 按槽位自动查找 Mixamo / 通用人形骨架中对应的 Bone 节点。 */
export function findBoneForSlot(root: THREE.Object3D, slot: AccessorySlot): THREE.Object3D | null {
  const patterns = SLOT_BONE_PATTERNS[slot];
  let matched: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (matched) return;
    if (obj.type !== 'Bone') return;
    const normalized = obj.name.replace(/[:_\s-]/g, '');
    if (patterns.some((p) => p.test(normalized))) {
      matched = obj;
    }
  });
  return matched;
}

/**
 * 为指定槽位挂载外部静态 `.glb` 装饰挂件（如混元 3D 生成的斗笠、背剑、护肩、腰佩等），
 * 零绑骨成本，支持所有符合 Mixamo 骨架协议的时装自由混搭。
 */
export async function attachGlbAccessoryToSlot(
  actorRoot: THREE.Object3D,
  slot: AccessorySlot,
  glbUrl: string,
  unitScale: number,
  options?: {
    scale?: number;
    offset?: [number, number, number];
    rotation?: [number, number, number];
  }
): Promise<THREE.Object3D | null> {
  const bone = findBoneForSlot(actorRoot, slot);
  if (!bone) return null;

  let loadPromise = accessoryCache.get(glbUrl);
  if (!loadPromise) {
    loadPromise = gltfLoader
      .loadAsync(glbUrl)
      .then((gltf) => gltf.scene)
      .catch(() => null);
    accessoryCache.set(glbUrl, loadPromise);
  }
  const tpl = await loadPromise;
  if (!tpl) return null;

  const invScale = 1 / Math.max(0.0005, unitScale);
  const holder = new THREE.Group();
  holder.name = `slot:${slot}`;
  holder.scale.setScalar(invScale * (options?.scale ?? 1));
  if (options?.offset) {
    holder.position.set(
      options.offset[0] * invScale,
      options.offset[1] * invScale,
      options.offset[2] * invScale
    );
  }
  if (options?.rotation) {
    holder.rotation.set(options.rotation[0], options.rotation[1], options.rotation[2]);
  }
  holder.add(tpl.clone(true));
  bone.add(holder);
  return holder;
}

/** 卸载角色指定槽位上的现有挂件，供换装/换武器热切换使用。 */
export function detachAccessorySlot(actorRoot: THREE.Object3D, slot: AccessorySlot): void {
  const bone = findBoneForSlot(actorRoot, slot);
  if (!bone) return;
  const targetName = `slot:${slot}`;
  for (let i = bone.children.length - 1; i >= 0; i--) {
    if (bone.children[i].name === targetName) {
      bone.remove(bone.children[i]);
    }
  }
}

/** 为 Mixamo 绑骨主角的右手骨节（rightHand 槽位）挂载青霜古剑。 */
export function attachSwordToRightHand(
  root: THREE.Object3D,
  unitScale: number
): THREE.MeshBasicMaterial | undefined {
  const rightHand = findBoneForSlot(root, 'rightHand');
  if (!rightHand) return undefined;

  const invScale = 1 / Math.max(0.0005, unitScale);
  const swordGroup = new THREE.Group();
  swordGroup.name = 'slot:rightHand';
  swordGroup.scale.setScalar(invScale);
  swordGroup.rotation.set(Math.PI * 0.48, 0, Math.PI * 0.08);
  swordGroup.position.set(0, 0.06 * invScale, 0.02 * invScale);

  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.02, 0.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x1b242c, roughness: 0.72 })
  );
  grip.rotation.x = Math.PI / 2;
  swordGroup.add(grip);

  const guard = new THREE.Mesh(
    new THREE.TorusGeometry(0.052, 0.014, 6, 12),
    new THREE.MeshStandardMaterial({ color: 0xd4aa58, roughness: 0.35, metalness: 0.72 })
  );
  guard.scale.set(1.5, 0.48, 1);
  guard.position.z = 0.1;
  swordGroup.add(guard);

  const blade = new THREE.Mesh(
    new THREE.ConeGeometry(0.036, 0.98, 4),
    new THREE.MeshStandardMaterial({
      color: 0xe2f9ff,
      emissive: 0x267a68,
      emissiveIntensity: 0.55,
      roughness: 0.22,
      metalness: 0.85,
    })
  );
  blade.rotation.x = Math.PI / 2;
  blade.scale.set(1, 1, 0.28);
  blade.position.z = 0.6;
  swordGroup.add(blade);

  const glowMat = new THREE.MeshBasicMaterial({
    color: 0x62f2c8,
    transparent: true,
    opacity: 0.15,
    side: THREE.DoubleSide,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.04), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.z = 0.62;
  swordGroup.add(glow);

  rightHand.add(swordGroup);
  return glowMat;
}

/**
 * 为腰部（waist 槽位）挂载两条轻量程序化动态武侠飘带：
 * 配合劲装分腿模型，在绝对不粘腿的前提下随移动速度与雪风自然飘扬，补足江湖飘逸感。
 */
export function attachDynamicRibbonsToWaist(
  root: THREE.Object3D,
  unitScale: number,
  colorHex = 0x9ec8d8
): DynamicRibbonHandle | undefined {
  const waistBone = findBoneForSlot(root, 'waist');
  if (!waistBone) return undefined;

  const invScale = 1 / Math.max(0.0005, unitScale);
  const holder = new THREE.Group();
  holder.name = 'slot:waist';
  holder.scale.setScalar(invScale);
  holder.position.set(0, -0.02 * invScale, -0.14 * invScale);

  const ribbonMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.85,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const makeStrip = (xOffset: number, len: number, width: number) => {
    const upper = new THREE.Group();
    upper.position.set(xOffset, 0, 0);
    const topMesh = new THREE.Mesh(new THREE.PlaneGeometry(width, len * 0.52), ribbonMat);
    topMesh.position.y = -len * 0.26;
    upper.add(topMesh);

    const lower = new THREE.Group();
    lower.position.y = -len * 0.5;
    const botMesh = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.84, len * 0.48), ribbonMat);
    botMesh.position.y = -len * 0.24;
    lower.add(botMesh);

    upper.add(lower);
    holder.add(upper);
    return { upper, lower };
  };

  const leftStrip = makeStrip(-0.085, 0.72, 0.095);
  const rightStrip = makeStrip(0.085, 0.66, 0.082);
  waistBone.add(holder);

  return {
    update: (timeSec: number, speedNorm: number) => {
      const clamped = Math.max(0, Math.min(1.5, speedNorm));
      const baseLift = 0.22 + clamped * 0.68;
      const swayA = Math.sin(timeSec * (3.2 + clamped * 4.5));
      const swayB = Math.cos(timeSec * (2.9 + clamped * 4.1) + 0.8);

      leftStrip.upper.rotation.x = baseLift + swayA * (0.09 + clamped * 0.14);
      leftStrip.lower.rotation.x = 0.18 + swayB * (0.14 + clamped * 0.2);
      leftStrip.upper.rotation.z = -0.08 + swayB * 0.07;

      rightStrip.upper.rotation.x = baseLift * 0.94 + swayB * (0.09 + clamped * 0.14);
      rightStrip.lower.rotation.x = 0.2 + swayA * (0.14 + clamped * 0.2);
      rightStrip.upper.rotation.z = 0.08 - swayA * 0.07;
    },
  };
}
