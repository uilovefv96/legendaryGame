import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  CHARACTER_CONTRACT,
  EQUIPMENT_CATALOG,
  getModularPartUrl,
  validateModularRecipe,
  type CharacterRecipeV1,
  type ModularBodyPresetId,
  type ModularSlotId,
  type ModularValidationResult,
} from '../../data/modularCatalog';

export type WorkbenchPoseMode = 'idle' | 'walk' | 'ready';

export interface AssembledModularCharacter {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  boneMap: Map<string, THREE.Bone>;
  sockets: Map<string, THREE.Object3D>;
  validation: ModularValidationResult;
  /** 仅用于工作台或大世界模块化 NPC 姿态联检：在角色世界坐标系驱动共享 53 骨并支持行波风场微幅摆动。 */
  applyPose: (mode: WorkbenchPoseMode, elapsedSec: number, windSway?: number) => void;
  /** 应用外置烘焙轨道的世界增量四元数姿态（供动作播放器、武学编排台与大世界共用同一骨架）。 */
  applyWorldDeltaFrame: (deltas: Record<string, THREE.Quaternion>, hipOffsetY?: number) => void;
  /** 先刷新世界矩阵，再采样主手握柄与剑尖/刀尖世界坐标，供五段式剑光/刀罡轨迹使用。 */
  sampleWeaponSegment: (outGrip: THREE.Vector3, outTip: THREE.Vector3, bladeLengthM?: number) => boolean;
  setDisplayMode: (opts: { clay: boolean; wireframe: boolean; showSockets: boolean }) => void;
  dispose: () => void;
}

const loader = new GLTFLoader();
const gltfCache = new Map<string, Promise<GLTF>>();

function loadCachedGltf(url: string): Promise<GLTF> {
  let pending = gltfCache.get(url);
  if (!pending) {
    pending = loader.loadAsync(url).catch((err) => {
      gltfCache.delete(url);
      throw err;
    });
    gltfCache.set(url, pending);
  }
  return pending;
}

/** 清空模块化 GLTF 共享加载缓存（供测试隔离或内存回收使用）。 */
export function clearModularGltfCache(): void {
  gltfCache.clear();
}

interface ProceduralMicroMaps {
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

let sharedClothMicroMaps: ProceduralMicroMaps | null = null;

/**
 * 模块级单例缓存 128×128 可平铺织物微法线与粗糙度贴图：
 * - 仅在服装材质缺少内置 normalMap/roughnessMap 时按需复用，避免多 NPC 重复创建 Canvas 与上传 GPU 纹理；
 * - 使用 DataTexture 兼顾浏览器 WebGL 与 Node Vitest 无头环境；
 * - 归模块级共享只读，单角色实例销毁时绝不释放。
 */
export function getSharedClothMicroMaps(): ProceduralMicroMaps {
  if (sharedClothMicroMaps) return sharedClothMicroMaps;
  const size = 128;
  const normalData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const warp = Math.sin((x / size) * Math.PI * 32);
      const weft = Math.cos((y / size) * Math.PI * 32);
      const weave = warp * weft;
      normalData[idx] = Math.round(128 + warp * 10);
      normalData[idx + 1] = Math.round(128 + weft * 10);
      normalData[idx + 2] = 255;
      normalData[idx + 3] = 255;

      // 粗糙度乘子落在 0.90~1.00（230~255），保持哑光织物观感
      const rVal = Math.round(242 + weave * 12);
      roughData[idx] = rVal;
      roughData[idx + 1] = rVal;
      roughData[idx + 2] = rVal;
      roughData[idx + 3] = 255;
    }
  }
  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(4, 4);
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(4, 4);
  roughnessMap.needsUpdate = true;

  sharedClothMicroMaps = { normalMap, roughnessMap };
  return sharedClothMicroMaps;
}

/**
 * 释放单角色实例独占的骨架与克隆材质：
 * 几何体与纹理均由 gltfCache 或模块级单例共享，此处严禁 dispose 几何与纹理，防止误伤同模板的其他角色。
 */
function disposeObject3DResources(
  root: THREE.Object3D,
  extraMaterials?: Iterable<THREE.Material | THREE.Material[]>
): void {
  const materials = new Set<THREE.Material>();
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh && obj.skeleton) {
      skeletons.add(obj.skeleton);
    }
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) materials.add(m);
      }
    }
  });
  if (extraMaterials) {
    for (const entry of extraMaterials) {
      const mats = Array.isArray(entry) ? entry : [entry];
      for (const m of mats) {
        if (m) materials.add(m);
      }
    }
  }
  for (const s of skeletons) s.dispose();
  for (const m of materials) m.dispose();
}

/** 克隆单个蒙皮网格并将其绑定到素体唯一的共享 Skeleton（按骨名一一重映射，几何与贴图共享只读缓存）。 */
function bindSkinnedMeshToSharedSkeleton(
  sourceMesh: THREE.SkinnedMesh,
  sharedBoneMap: Map<string, THREE.Bone>,
  materialFactory: (orig: THREE.Material) => THREE.Material
): THREE.SkinnedMesh {
  const geom = sourceMesh.geometry;
  const origMats = Array.isArray(sourceMesh.material) ? sourceMesh.material : [sourceMesh.material];
  const clonedMats = origMats.map((m) => materialFactory(m));
  const skinned = new THREE.SkinnedMesh(geom, clonedMats.length === 1 ? clonedMats[0] : clonedMats);
  skinned.name = sourceMesh.name;
  skinned.castShadow = true;
  skinned.receiveShadow = true;
  skinned.frustumCulled = false;

  const srcSkeleton = sourceMesh.skeleton;
  const remappedBones: THREE.Bone[] = [];
  const remappedInverses: THREE.Matrix4[] = [];
  for (let i = 0; i < srcSkeleton.bones.length; i++) {
    const srcBone = srcSkeleton.bones[i];
    const targetBone = sharedBoneMap.get(srcBone.name);
    if (!targetBone) {
      throw new Error(`共享骨架缺失蒙皮部件所需骨骼: ${srcBone.name}`);
    }
    remappedBones.push(targetBone);
    remappedInverses.push(srcSkeleton.boneInverses[i].clone());
  }

  const sharedSliceSkeleton = new THREE.Skeleton(remappedBones, remappedInverses);
  skinned.bind(sharedSliceSkeleton, sourceMesh.bindMatrix.clone());
  return skinned;
}

function createDyeMaterial(
  orig: THREE.Material,
  dye: CharacterRecipeV1['dye'],
  partDefaults?: Record<string, string>,
  isBody = false
): THREE.MeshStandardMaterial {
  const base =
    orig instanceof THREE.MeshStandardMaterial
      ? orig.clone()
      : new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.05 });

  if (isBody) {
    base.color.set(dye.skin);
    base.roughness = 0.78;
    base.metalness = 0.0;
    return base;
  }

  const matName = orig.name || '';
  if (matName.startsWith('Mat_Primary')) {
    base.color.set(dye.primary || partDefaults?.primary || '#3c4a56');
  } else if (matName.startsWith('Mat_Secondary')) {
    base.color.set(dye.secondary || partDefaults?.secondary || '#d8e0e5');
  } else if (matName.startsWith('Mat_Trim') || matName.startsWith('Mat_Accent')) {
    base.color.set(dye.trim || partDefaults?.trim || partDefaults?.accent || '#b5975c');
  }

  // 服装主/辅布料若未内置法线或粗糙度图，复用模块级单例 128×128 织物微纹理，零重复上传
  if (matName.startsWith('Mat_Primary') || matName.startsWith('Mat_Secondary')) {
    if (!base.normalMap || !base.roughnessMap) {
      const micro = getSharedClothMicroMaps();
      if (!base.normalMap) {
        base.normalMap = micro.normalMap;
        base.normalScale.set(0.22, 0.22);
      }
      if (!base.roughnessMap) {
        base.roughnessMap = micro.roughnessMap;
      }
    }
  }
  return base;
}

/**
 * 在角色静止姿态（+Y 向上、+Z 朝前、+X 为角色左侧）下，
 * 将标准挂点挂载到契约骨骼，并将其初始旋转对齐到角色世界坐标轴，
 * 避免 gltf-transform prune 裁掉空节点或各骨骼局部滚转导致挂件歪斜。
 */
function ensureContractSockets(
  root: THREE.Group,
  boneMap: Map<string, THREE.Bone>,
  sockets: Map<string, THREE.Object3D>,
  socketAxesHelpers: THREE.AxesHelper[],
  bodyPreset: ModularBodyPresetId
): void {
  root.updateMatrixWorld(true);
  const socketSpecs = CHARACTER_CONTRACT.sockets as Record<
    string,
    { parentBone: string; localOffsetM: number[]; purpose: string }
  >;

  // 角色世界空间中相对父骨原点的精确挂点偏移（米，+X 角色左，+Y 向上，+Z 朝前）
  const offsetScale = bodyPreset === 'female_01' ? 1.66 / 1.75 : 1.0;
  const worldOffsetsBySocket: Record<string, [number, number, number]> = {
    Socket_HeadGear: [0.0, 0.095 * offsetScale, 0.005],
    Socket_RightHandGrip: [-0.045 * offsetScale, -0.055 * offsetScale, 0.015],
    Socket_LeftHandGrip: [0.045 * offsetScale, -0.055 * offsetScale, 0.015],
    Socket_LeftWaistScabbard: [0.185 * offsetScale, -0.02, 0.01],
    Socket_BackWeapon: [0.0, 0.05 * offsetScale, -0.14 * offsetScale],
  };

  for (const [socketName, spec] of Object.entries(socketSpecs)) {
    const parentBone = boneMap.get(spec.parentBone);
    if (!parentBone) continue;
    let node = sockets.get(socketName);
    if (!node) {
      node = new THREE.Group();
      node.name = socketName;
      parentBone.add(node);
      sockets.set(socketName, node);
    }

    // 令挂点在静止姿态下与角色世界坐标轴（+Y 上，+Z 前）严格对齐
    const parentWorldPos = new THREE.Vector3();
    const parentWorldQuat = new THREE.Quaternion();
    parentBone.getWorldPosition(parentWorldPos);
    parentBone.getWorldQuaternion(parentWorldQuat);

    const off = worldOffsetsBySocket[socketName] ?? [
      spec.localOffsetM[0] ?? 0,
      spec.localOffsetM[2] ?? 0,
      spec.localOffsetM[1] ?? 0,
    ];
    const desiredWorldPos = parentWorldPos.clone().add(new THREE.Vector3(off[0], off[1], off[2]));
    parentBone.worldToLocal(desiredWorldPos);
    node.position.copy(desiredWorldPos);
    node.quaternion.copy(parentWorldQuat).invert();

    const axes = new THREE.AxesHelper(0.14);
    axes.visible = false;
    node.add(axes);
    socketAxesHelpers.push(axes);
  }
}

/**
 * 按 JSON 外观配方动态拼装写实模块化角色（兼容 Male_01 / Female_01 与跨清单 Socket 挂件）：
 * - 1 份 MPFB2 53 骨基础素体 + 唯一共享骨架；
 * - 全部蒙皮衣装（长袍/甲胄/裤子/靴子/披风）重绑定到同一套骨骼；
 * - 全部刚性挂件（束发/斗笠/铁盔/直剑/混元剑/佩刀/剑鞘）挂接到标准 Socket_* 节点。
 */
export async function assembleModularCharacter(
  recipe: CharacterRecipeV1
): Promise<AssembledModularCharacter> {
  const bodyPreset: ModularBodyPresetId =
    recipe.bodyPreset === 'female_01' || recipe.slots.body === 'body_female_01'
      ? 'female_01'
      : 'male_01';
  const validation = validateModularRecipe(recipe);
  const bodyPartId = recipe.slots.body || (bodyPreset === 'female_01' ? 'body_female_01' : 'body_male_01');
  const bodyMeta = EQUIPMENT_CATALOG.parts[bodyPartId];
  const bodyUrl = getModularPartUrl(bodyPreset, bodyPartId);
  if (!bodyMeta || !bodyUrl) {
    throw new Error(`无法加载基础素体: ${bodyPartId} (${bodyPreset})`);
  }

  // 素体统一走 gltfCache Promise 去重缓存，并用 SkeletonUtils.clone 产出独立骨骼实例
  const bodyGltf = await loadCachedGltf(bodyUrl);
  const bodyScene = cloneSkinned(bodyGltf.scene);
  const root = new THREE.Group();
  root.name = `ModularRole_${recipe.id}`;
  root.add(bodyScene);

  let baseSkinned: THREE.SkinnedMesh | null = null;
  const boneMap = new Map<string, THREE.Bone>();
  const sockets = new Map<string, THREE.Object3D>();
  const restLocalQuat = new Map<string, THREE.Quaternion>();
  const restLocalPos = new Map<string, THREE.Vector3>();
  const restWorldQuat = new Map<string, THREE.Quaternion>();
  const socketAxesHelpers: THREE.AxesHelper[] = [];

  const originalMaterialMap = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const clayMaterial = new THREE.MeshStandardMaterial({ color: 0xb7b0a5, roughness: 0.88, metalness: 0.0 });

  root.updateMatrixWorld(true);
  bodyScene.traverse((obj) => {
    if (obj instanceof THREE.Bone) {
      boneMap.set(obj.name, obj);
      restLocalQuat.set(obj.name, obj.quaternion.clone());
      restLocalPos.set(obj.name, obj.position.clone());
      restWorldQuat.set(obj.name, obj.getWorldQuaternion(new THREE.Quaternion()));
    }
    if (obj.name.startsWith('Socket_')) {
      sockets.set(obj.name, obj);
    }
    if (obj instanceof THREE.SkinnedMesh) {
      if (obj.skeleton) {
        obj.skeleton.boneInverses = obj.skeleton.boneInverses.map((m) => m.clone());
      }
      const isPrimaryBody = !baseSkinned;
      if (isPrimaryBody) {
        baseSkinned = obj;
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const clonedMats = srcMats.map((m) =>
        createDyeMaterial(m, recipe.dye, bodyMeta.dyeDefaults, isPrimaryBody)
      );
      obj.material = clonedMats.length === 1 ? clonedMats[0] : clonedMats;
      originalMaterialMap.set(obj, obj.material);
    } else if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const clonedMats = srcMats.map((m) =>
        createDyeMaterial(m, recipe.dye, bodyMeta.dyeDefaults, false)
      );
      obj.material = clonedMats.length === 1 ? clonedMats[0] : clonedMats;
      originalMaterialMap.set(obj, obj.material);
    }
  });

  if (!baseSkinned) {
    clayMaterial.dispose();
    disposeObject3DResources(root, originalMaterialMap.values());
    throw new Error('基础素体 GLB 缺少 SkinnedMesh');
  }
  const baseMesh = baseSkinned as THREE.SkinnedMesh;
  const sharedSkeleton = baseMesh.skeleton;

  // 确保全部 5 个契约挂点均挂载且对齐角色世界轴（不受 gltf-transform prune 影响）
  ensureContractSockets(root, boneMap, sockets, socketAxesHelpers, bodyPreset);

  const occludedSet = new Set<ModularSlotId>(validation.occludedSlots);
  const attachPromises: Array<Promise<void>> = [];

  for (const slot of ['hair', 'hat', 'robe', 'pants', 'boots', 'cape', 'weapon', 'sheath'] as ModularSlotId[]) {
    const partId = recipe.slots[slot];
    if (!partId || occludedSet.has(slot)) continue;
    const partMeta = EQUIPMENT_CATALOG.parts[partId];
    const partUrl = getModularPartUrl(bodyPreset, partId);
    if (!partMeta || !partUrl) continue;

    attachPromises.push(
      (async () => {
        const gltf = await loadCachedGltf(partUrl);
        if (partMeta.kind === 'skinned') {
          const skinnedSources: THREE.SkinnedMesh[] = [];
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.SkinnedMesh) skinnedSources.push(obj);
          });
          for (const src of skinnedSources) {
            const bound = bindSkinnedMeshToSharedSkeleton(src, boneMap, (orig) =>
              createDyeMaterial(orig, recipe.dye, partMeta.dyeDefaults, false)
            );
            bound.name = `Part_${slot}_${partId}`;
            baseMesh.parent?.add(bound);
            originalMaterialMap.set(bound, bound.material);
          }
        } else if (partMeta.kind === 'socket' && partMeta.socket) {
          const socketNode = sockets.get(partMeta.socket);
          if (!socketNode) return;
          const group = new THREE.Group();
          group.name = `Part_${slot}_${partId}`;
          // 挂件均在 Blender +Z 向上导出（glTF 自动转为 +Y 向上）；按挂点语义旋转到真实持握/佩剑姿态
          if (slot === 'weapon') {
            // 垂手握持：剑锋沿前下方自然伸出（绕 X 前倾 108°、略微外摆）
            group.rotation.set(Math.PI * 0.60, 0.08, -0.08);
          } else if (slot === 'sheath') {
            // 左腰佩鞘：剑鞘局部轴沿 -Y，绕 +X 正转约 41° 使鞘口朝前上、鞘尾自然斜垂向后下方
            group.position.set(0.015, 0.02, 0.035);
            group.rotation.set(0.72, -0.08, 0.12);
          }
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
              const mats = srcMats.map((m) => {
                const effectiveDye =
                  slot === 'hair' || slot === 'hat' || slot === 'weapon' || slot === 'sheath'
                    ? {
                        ...recipe.dye,
                        primary: partMeta.dyeDefaults?.primary ?? recipe.dye.primary,
                        trim: partMeta.dyeDefaults?.accent ?? recipe.dye.trim,
                      }
                    : recipe.dye;
                return createDyeMaterial(m, effectiveDye, partMeta.dyeDefaults, false);
              });
              const cloned = new THREE.Mesh(obj.geometry, mats.length === 1 ? mats[0] : mats);
              cloned.castShadow = true;
              cloned.receiveShadow = true;
              group.add(cloned);
              originalMaterialMap.set(cloned, cloned.material);
            }
          });
          socketNode.add(group);
        }
      })()
    );
  }

  await Promise.all(attachPromises);
  root.updateMatrixWorld(true);

  const tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const tmpDelta = new THREE.Quaternion();
  const tmpParentWorld = new THREE.Quaternion();
  const tmpTargetWorld = new THREE.Quaternion();

  /**
   * 在角色世界坐标系（+X 角色左，+Y 向上，+Z 朝前）对指定骨骼施加增量旋转，
   * 彻底屏蔽 MPFB2/UE game_engine 骨架各节骨自身的局部滚转差异。
   * 须按父骨 → 子骨顺序调用。
   */
  function applyWorldDelta(boneName: string, pitchX: number, yawY: number, rollZ: number): void {
    const bone = boneMap.get(boneName);
    const baseW = restWorldQuat.get(boneName);
    if (!bone || !baseW || !bone.parent) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(tmpParentWorld);
    tmpEuler.set(pitchX, yawY, rollZ, 'XYZ');
    tmpDelta.setFromEuler(tmpEuler);
    tmpTargetWorld.copy(tmpDelta).multiply(baseW);
    bone.quaternion.copy(tmpParentWorld).invert().multiply(tmpTargetWorld).normalize();
  }

  function resetAllBones(): void {
    for (const [name, bone] of boneMap.entries()) {
      const rq = restLocalQuat.get(name);
      const rp = restLocalPos.get(name);
      if (rq) bone.quaternion.copy(rq);
      if (rp) bone.position.copy(rp);
    }
    root.updateMatrixWorld(true);
  }

  function applyPose(mode: WorkbenchPoseMode, elapsedSec: number, windSway = 0): void {
    resetAllBones();
    const breath = Math.sin(elapsedSec * 2.2);
    const sway = Math.max(-0.12, Math.min(0.12, windSway));
    if (mode === 'idle') {
      // 从 A-Pose 自然垂落双臂到江湖放松站姿（叠加行波风场微幅衣袍/上身晃动）
      applyWorldDelta('spine_01', breath * 0.018 + sway * 0.18, 0, sway * 0.25);
      applyWorldDelta('spine_02', breath * 0.022 + sway * 0.22, 0, sway * 0.30);
      applyWorldDelta('head', -breath * 0.015, Math.sin(elapsedSec * 0.65) * 0.07, -sway * 0.12);
      applyWorldDelta('upperarm_l', 0.06, 0, -0.52 + breath * 0.015 + sway * 0.15);
      applyWorldDelta('lowerarm_l', -0.14, 0, -0.56);
      applyWorldDelta('upperarm_r', 0.08, 0, 0.52 - breath * 0.015 + sway * 0.15);
      applyWorldDelta('lowerarm_r', -0.18, 0, 0.56);
    } else if (mode === 'walk') {
      const w = elapsedSec * 4.8;
      const swing = Math.sin(w);
      const kneeL = Math.max(0, -Math.cos(w)) * 0.55;
      const kneeR = Math.max(0, Math.cos(w)) * 0.55;
      applyWorldDelta('pelvis', 0.03, swing * 0.07, sway * 0.14);
      applyWorldDelta('spine_02', 0.04 + sway * 0.16, -swing * 0.09, sway * 0.22);
      applyWorldDelta('head', -0.03, 0, 0);
      // 腿部前后摆（角色朝 +Z，绕世界 +X 负转为抬大腿向前，正转为小腿向后屈膝）
      applyWorldDelta('thigh_l', -swing * 0.42, 0, 0);
      applyWorldDelta('calf_l', -swing * 0.25 + kneeL, 0, 0);
      applyWorldDelta('thigh_r', swing * 0.42, 0, 0);
      applyWorldDelta('calf_r', swing * 0.25 + kneeR, 0, 0);
      // 手臂反相自然摆动
      applyWorldDelta('upperarm_l', swing * 0.34, 0, -0.50);
      applyWorldDelta('lowerarm_l', swing * 0.34 - 0.22 - Math.max(0, swing) * 0.18, 0, -0.52);
      applyWorldDelta('upperarm_r', -swing * 0.32, 0, 0.50);
      applyWorldDelta('lowerarm_r', -swing * 0.32 - 0.22 - Math.max(0, -swing) * 0.18, 0, 0.52);
    } else if (mode === 'ready') {
      // 江湖持械微弓步警戒架势：左脚略前、右手持兵前探、左手护腰
      applyWorldDelta('pelvis', 0.06, -0.24, 0);
      applyWorldDelta('spine_01', 0.08, -0.14, 0);
      applyWorldDelta('spine_02', 0.10 + breath * 0.02, -0.06, 0);
      applyWorldDelta('head', -0.02, 0.02, 0);
      applyWorldDelta('thigh_l', -0.32, -0.18, 0.05);
      applyWorldDelta('calf_l', 0.12, -0.18, 0.02);
      applyWorldDelta('thigh_r', 0.16, -0.26, -0.06);
      applyWorldDelta('calf_r', 0.38, -0.26, -0.04);
      applyWorldDelta('upperarm_l', -0.28, -0.10, -0.44);
      applyWorldDelta('lowerarm_l', -0.78, 0.35, -0.36);
      applyWorldDelta('upperarm_r', -0.46 + breath * 0.02, -0.18, 0.42);
      applyWorldDelta('lowerarm_r', -0.88 + breath * 0.02, -0.22, 0.34);
    }
    root.updateMatrixWorld(true);
  }

  function setDisplayMode(opts: { clay: boolean; wireframe: boolean; showSockets: boolean }): void {
    clayMaterial.wireframe = opts.wireframe;
    for (const [mesh, origMat] of originalMaterialMap.entries()) {
      if (opts.clay) {
        mesh.material = clayMaterial;
      } else {
        mesh.material = origMat;
        const list = Array.isArray(origMat) ? origMat : [origMat];
        for (const m of list) {
          if ('wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = opts.wireframe;
          }
        }
      }
    }
    for (const helper of socketAxesHelpers) {
      helper.visible = opts.showSockets;
    }
  }

  const TRACK_ORDER = [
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

  function applyWorldDeltaFrame(deltas: Record<string, THREE.Quaternion>, hipOffsetY = 0): void {
    resetAllBones();
    bodyScene.position.y = hipOffsetY;
    root.updateMatrixWorld(true);
    for (const boneName of TRACK_ORDER) {
      const bone = boneMap.get(boneName);
      const delta = deltas[boneName];
      const baseW = restWorldQuat.get(boneName);
      if (!bone || !delta || !baseW || !bone.parent) continue;
      bone.parent.updateWorldMatrix(true, false);
      bone.parent.getWorldQuaternion(tmpParentWorld);
      tmpTargetWorld.copy(delta).multiply(baseW);
      bone.quaternion.copy(tmpParentWorld).invert().multiply(tmpTargetWorld).normalize();
    }
    root.updateMatrixWorld(true);
  }

  const localBladeTip = new THREE.Vector3();

  function sampleWeaponSegment(outGrip: THREE.Vector3, outTip: THREE.Vector3, bladeLengthM = 0.78): boolean {
    root.updateMatrixWorld(true);
    const handSocket = sockets.get('Socket_RightHandGrip');
    if (!handSocket) return false;
    handSocket.getWorldPosition(outGrip);
    // 查找已挂载的武器子组（按武器自身局部 +Y 剑锋轴采样），空手时沿手掌延伸采样
    const weaponGroup = handSocket.children.find((c) => c.name.startsWith('Part_weapon_'));
    if (weaponGroup) {
      localBladeTip.set(0, bladeLengthM, 0);
      outTip.copy(localBladeTip).applyMatrix4(weaponGroup.matrixWorld);
    } else {
      localBladeTip.set(0, 0.25, 0.35);
      outTip.copy(localBladeTip).applyMatrix4(handSocket.matrixWorld);
    }
    return true;
  }

  return {
    root,
    skeleton: sharedSkeleton,
    boneMap,
    sockets,
    validation,
    applyPose,
    applyWorldDeltaFrame,
    sampleWeaponSegment,
    setDisplayMode,
    dispose: () => {
      clayMaterial.dispose();
      for (const h of socketAxesHelpers) {
        h.geometry.dispose();
        (h.material as THREE.Material).dispose();
      }
      disposeObject3DResources(root, originalMaterialMap.values());
    },
  };
}
