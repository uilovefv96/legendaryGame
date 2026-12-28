import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloneCharacterRecipe, getModularPartUrl, PRESET_CHARACTER_RECIPES } from '../../data/modularCatalog';
import {
  assembleModularCharacter,
  clearModularGltfCache,
  getSharedClothMicroMaps,
} from './characterAssembler';

/** 构造带骨架与 SkinnedMesh 的轻量模拟 GLTF（用于 Node Vitest 验证缓存、骨骼克隆与染色隔离） */
function createMockSkinnedGltf(meshName: string, materialName: string): GLTF {
  const scene = new THREE.Group();
  scene.name = `${meshName}_Scene`;

  const pelvis = new THREE.Bone();
  pelvis.name = 'pelvis';
  pelvis.position.set(0, 0.95, 0);

  const spine01 = new THREE.Bone();
  spine01.name = 'spine_01';
  spine01.position.set(0, 0.14, 0);
  pelvis.add(spine01);

  const spine02 = new THREE.Bone();
  spine02.name = 'spine_02';
  spine02.position.set(0, 0.16, 0);
  spine01.add(spine02);

  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 0.25, 0);
  spine02.add(head);

  const upperArmL = new THREE.Bone();
  upperArmL.name = 'upperarm_l';
  upperArmL.position.set(0.18, 0.12, 0);
  spine02.add(upperArmL);

  const lowerArmL = new THREE.Bone();
  lowerArmL.name = 'lowerarm_l';
  lowerArmL.position.set(0.24, 0, 0);
  upperArmL.add(lowerArmL);

  const handL = new THREE.Bone();
  handL.name = 'hand_l';
  handL.position.set(0.22, 0, 0);
  lowerArmL.add(handL);

  const upperArmR = new THREE.Bone();
  upperArmR.name = 'upperarm_r';
  upperArmR.position.set(-0.18, 0.12, 0);
  spine02.add(upperArmR);

  const lowerArmR = new THREE.Bone();
  lowerArmR.name = 'lowerarm_r';
  lowerArmR.position.set(-0.24, 0, 0);
  upperArmR.add(lowerArmR);

  const handR = new THREE.Bone();
  handR.name = 'hand_r';
  handR.position.set(-0.22, 0, 0);
  lowerArmR.add(handR);

  const thighL = new THREE.Bone();
  thighL.name = 'thigh_l';
  thighL.position.set(0.1, -0.06, 0);
  pelvis.add(thighL);

  const calfL = new THREE.Bone();
  calfL.name = 'calf_l';
  calfL.position.set(0, -0.42, 0);
  thighL.add(calfL);

  const thighR = new THREE.Bone();
  thighR.name = 'thigh_r';
  thighR.position.set(-0.1, -0.06, 0);
  pelvis.add(thighR);

  const calfR = new THREE.Bone();
  calfR.name = 'calf_r';
  calfR.position.set(0, -0.42, 0);
  thighR.add(calfR);

  scene.add(pelvis);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.1, 0, 0, 0, 0.2, 0], 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.04 });
  mat.name = materialName;

  const skinned = new THREE.SkinnedMesh(geo, mat);
  skinned.name = meshName;
  scene.add(skinned);
  scene.updateMatrixWorld(true);

  const bones = [
    pelvis,
    spine01,
    spine02,
    head,
    upperArmL,
    lowerArmL,
    handL,
    upperArmR,
    lowerArmR,
    handR,
    thighL,
    calfL,
    thighR,
    calfR,
  ];
  const skeleton = new THREE.Skeleton(bones);
  skinned.bind(skeleton);

  return { scene } as unknown as GLTF;
}

function createMockSocketGltf(meshName: string, materialName: string): GLTF {
  const scene = new THREE.Group();
  const geo = new THREE.SphereGeometry(0.12, 6, 4);
  const mat = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.5 });
  mat.name = materialName;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = meshName;
  scene.add(mesh);
  return { scene } as unknown as GLTF;
}

describe('characterAssembler 素体缓存去重与多实例骨骼/染色隔离', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearModularGltfCache();
  });

  it('并发多次加载同一 bodyUrl 只触发 1 次底层加载，且克隆出的骨骼、染色互不串色，销毁单实例不伤缓存', async () => {
    const baseRecipe = PRESET_CHARACTER_RECIPES[0];
    const bodyUrl = getModularPartUrl(baseRecipe.bodyPreset, baseRecipe.slots.body!)!;
    const robeUrl = getModularPartUrl(baseRecipe.bodyPreset, baseRecipe.slots.robe!)!;

    const cachedBodyGltf = createMockSkinnedGltf('BodyMesh', 'Mat_Skin');
    const cachedRobeGltf = createMockSkinnedGltf('RobeMesh', 'Mat_Primary_Cloth');
    const cachedSocketGltf = createMockSocketGltf('PropMesh', 'Mat_Trim_Metal');

    const loadCallsByUrl = new Map<string, number>();
    const loadSpy = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url: string) => {
      loadCallsByUrl.set(url, (loadCallsByUrl.get(url) ?? 0) + 1);
      // 模拟真实异步网络微任务，验证并发去重（防止同时发出多次请求）
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (url === bodyUrl) return cachedBodyGltf;
      if (url === robeUrl || url.includes('pants') || url.includes('boots') || url.includes('cape')) {
        return cachedRobeGltf;
      }
      return cachedSocketGltf;
    });

    const recipeA = cloneCharacterRecipe(baseRecipe);
    recipeA.id = 'npc-cache-a';
    recipeA.dye = {
      skin: '#f2d3b8',
      primary: '#2d5a7b',
      secondary: '#e8eef2',
      trim: '#c9a050',
    };

    const recipeB = cloneCharacterRecipe(baseRecipe);
    recipeB.id = 'npc-cache-b';
    recipeB.dye = {
      skin: '#d9ad8b',
      primary: '#8a3a3a',
      secondary: '#f2e4cf',
      trim: '#7d8c96',
    };

    const recipeC = cloneCharacterRecipe(baseRecipe);
    recipeC.id = 'npc-cache-c';
    recipeC.dye = {
      skin: '#e5bf9e',
      primary: '#3f6e58',
      secondary: '#dce8e0',
      trim: '#b89448',
    };

    // 模拟多名市井 NPC 同时并发拼装同一素体
    const [charA, charB, charC] = await Promise.all([
      assembleModularCharacter(recipeA),
      assembleModularCharacter(recipeB),
      assembleModularCharacter(recipeC),
    ]);

    // 同一 bodyUrl 与同一 robeUrl 均只触发 1 次底层 loadAsync
    expect(loadCallsByUrl.get(bodyUrl)).toBe(1);
    expect(loadCallsByUrl.get(robeUrl)).toBe(1);
    expect(loadSpy).toHaveBeenCalled();

    // 1. 骨骼与 Skeleton 严格独立，驱动 A 的步行姿态绝不联动 B 或模板
    expect(charA.skeleton).not.toBe(charB.skeleton);
    expect(charA.boneMap.get('thigh_l')).not.toBe(charB.boneMap.get('thigh_l'));
    expect(charA.boneMap.get('thigh_l')).not.toBe(
      cachedBodyGltf.scene.getObjectByName('thigh_l')
    );

    // 验证克隆后 SkinnedMesh 正确绑定在自身克隆骨骼上
    expect(charA.skeleton.bones).toContain(charA.boneMap.get('pelvis'));
    expect(charB.skeleton.bones).toContain(charB.boneMap.get('pelvis'));
    expect(charA.skeleton.bones).not.toContain(charB.boneMap.get('pelvis'));

    const beforeQuatB = charB.boneMap.get('thigh_l')!.quaternion.clone();
    charA.applyPose('walk', 0.45);
    expect(charA.boneMap.get('thigh_l')!.quaternion.equals(beforeQuatB)).toBe(false);
    expect(charB.boneMap.get('thigh_l')!.quaternion.equals(beforeQuatB)).toBe(true);

    // 2. 素体与服装材质严格独立，不同配方染色互不串色
    const findMat = (root: THREE.Object3D, meshName: string): THREE.MeshStandardMaterial => {
      let found: THREE.MeshStandardMaterial | null = null;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.name === meshName) {
          found = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as THREE.MeshStandardMaterial;
        }
      });
      if (!found) throw new Error(`Missing mesh ${meshName}`);
      return found;
    };

    const bodyMatA = findMat(charA.root, 'BodyMesh');
    const bodyMatB = findMat(charB.root, 'BodyMesh');
    const robeMeshName = `Part_robe_${baseRecipe.slots.robe}`;
    const robeMatA = findMat(charA.root, robeMeshName);
    const robeMatB = findMat(charB.root, robeMeshName);
    const robeMatC = findMat(charC.root, robeMeshName);

    expect(bodyMatA).not.toBe(bodyMatB);
    expect(robeMatA).not.toBe(robeMatB);
    expect(`#${bodyMatA.color.getHexString()}`).toBe(recipeA.dye.skin.toLowerCase());
    expect(`#${bodyMatB.color.getHexString()}`).toBe(recipeB.dye.skin.toLowerCase());
    expect(`#${robeMatA.color.getHexString()}`).toBe(recipeA.dye.primary.toLowerCase());
    expect(`#${robeMatB.color.getHexString()}`).toBe(recipeB.dye.primary.toLowerCase());
    expect(`#${robeMatC.color.getHexString()}`).toBe(recipeC.dye.primary.toLowerCase());

    // 3. 模块级 128×128 织物法线/粗糙度贴图单例复用
    const micro = getSharedClothMicroMaps();
    expect(robeMatA.normalMap).toBe(micro.normalMap);
    expect(robeMatB.normalMap).toBe(micro.normalMap);
    expect(robeMatA.roughnessMap).toBe(micro.roughnessMap);
    expect(robeMatC.roughnessMap).toBe(micro.roughnessMap);
    expect(micro.normalMap.image.width).toBe(128);
    expect(micro.normalMap.image.height).toBe(128);

    // 4. 销毁 charA 绝不误删共享几何与模块级纹理，charB 仍可正常驱动姿态
    const bodyGeoDisposeSpy = vi.spyOn(
      (cachedBodyGltf.scene.getObjectByName('BodyMesh') as THREE.SkinnedMesh).geometry,
      'dispose'
    );
    const microNormalDisposeSpy = vi.spyOn(micro.normalMap, 'dispose');
    charA.dispose();
    expect(bodyGeoDisposeSpy).not.toHaveBeenCalled();
    expect(microNormalDisposeSpy).not.toHaveBeenCalled();

    expect(() => charB.applyPose('idle', 1.0)).not.toThrow();
    charB.dispose();
    charC.dispose();
  });
});
