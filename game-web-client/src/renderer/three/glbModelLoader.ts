import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ActorRigTheme, RigAction } from './wuxiaRig';

export interface LoadedGlbTemplate {
  scene: THREE.Group;
  clips: Partial<Record<RigAction, THREE.AnimationClip>>;
  unitScale: number;
  /** 模型正面朝向偏置角（常见 Mixamo/glTF 模型按朝向 +Z 或 -Z 校准）。 */
  yawOffset: number;
}

interface ModelConfig {
  fbxUrl?: string;
  glbUrl: string;
  yawOffset: number;
}

const MODEL_CONFIGS: Partial<Record<ActorRigTheme, ModelConfig>> = {
  hero: { fbxUrl: '/assets/models/hero.fbx', glbUrl: '/assets/models/hero.glb', yawOffset: 0 },
  ally: { fbxUrl: '/assets/models/ally.fbx', glbUrl: '/assets/models/ally.glb', yawOffset: 0 },
  boss: { fbxUrl: '/assets/models/boss.fbx', glbUrl: '/assets/models/boss.glb', yawOffset: 0 },
  enemy: { fbxUrl: '/assets/models/enemy.fbx', glbUrl: '/assets/models/enemy.glb', yawOffset: 0 },
  npc: { fbxUrl: '/assets/models/npc.fbx', glbUrl: '/assets/models/npc.glb', yawOffset: 0 },
};

const SHARED_FBX_ANIMS: Array<{ action: RigAction; url: string }> = [
  { action: 'walk', url: '/assets/models/anims/walk.fbx' },
  { action: 'attack', url: '/assets/models/anims/attack.fbx' },
];

let sharedAnimClipsPromise: Promise<Partial<Record<RigAction, THREE.AnimationClip>>> | null = null;

async function assetExists(url: string): Promise<boolean> {
  try {
    const head = await fetch(url, { method: 'HEAD' });
    if (!head.ok) return false;
    const ct = head.headers.get('content-type') || '';
    return !ct.includes('text/html');
  } catch {
    return false;
  }
}

/**
 * 清理 Mixamo 外部动作轨道中的 Hips 水平位移漂移（保留旋转与原地脚底稳定），
 * 防止不同模型比例下出现走路前后抽动或浮空偏离脚底光环。
 */
function stripRootHorizontalMotion(clip: THREE.AnimationClip): THREE.AnimationClip {
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    if (/hips\.position$/i.test(track.name) && track.values.length >= 3) {
      const baseX = track.values[0];
      const baseZ = track.values[2];
      for (let i = 0; i < track.values.length; i += 3) {
        track.values[i] = baseX;
        track.values[i + 2] = baseZ;
      }
    }
  }
  return cloned;
}

/** 共享的 Mixamo 标准人形骨骼动作库（walk / attack），全游戏所有 Mixamo 绑骨角色复用。 */
async function loadSharedFbxAnims(): Promise<Partial<Record<RigAction, THREE.AnimationClip>>> {
  if (sharedAnimClipsPromise) return sharedAnimClipsPromise;
  sharedAnimClipsPromise = (async () => {
    const loader = new FBXLoader();
    const out: Partial<Record<RigAction, THREE.AnimationClip>> = {};
    await Promise.all(
      SHARED_FBX_ANIMS.map(async ({ action, url }) => {
        if (!(await assetExists(url))) return;
        try {
          const fbx = await loader.loadAsync(url);
          if (fbx.animations.length > 0) {
            out[action] = stripRootHorizontalMotion(fbx.animations[0]);
          }
        } catch {
          // 忽略单个可选动作加载失败
        }
      })
    );
    return out;
  })();
  return sharedAnimClipsPromise;
}

/** 按常见 Mixamo / Blender 动作名自动归类到 idle / walk / attack / fly。 */
function matchClipAction(name: string): RigAction | null {
  const lower = name.toLowerCase();
  if (lower.includes('attack') || lower.includes('slash') || lower.includes('swing')) return 'attack';
  if (lower.includes('walk') || lower.includes('run') || lower.includes('move')) return 'walk';
  if (lower.includes('fly') || lower.includes('float')) return 'fly';
  if (lower.includes('idle') || lower.includes('stand') || lower.includes('mixamo')) return 'idle';
  return null;
}

/**
 * 毫秒级归一化外部 3D 模型（FBX / GLB）：
 * 直接基于 Mesh geometry.boundingBox 计算（避免 SkinnedMesh 逐顶点 CPU 蒙皮计算阻塞主线程），
 * 自动脚底归零居中并换算到标准身高 1.85。
 */
function normalizeModelRoot(rawScene: THREE.Group): { normalizedRoot: THREE.Group; unitScale: number } {
  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const meshBox = new THREE.Box3();
  rawScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
      if (obj.geometry.boundingBox) {
        meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
        box.union(meshBox);
      }
    }
  });
  if (box.isEmpty()) {
    box.setFromObject(rawScene);
  }
  const height = Math.max(0.1, box.max.y - box.min.y);
  const unitScale = 1.85 / height;

  const center = new THREE.Vector3();
  box.getCenter(center);
  rawScene.position.set(-center.x, -box.min.y, -center.z);
  const normalizedRoot = new THREE.Group();
  normalizedRoot.add(rawScene);
  return { normalizedRoot, unitScale };
}

/**
 * 外部商业写实 3D 骨骼模型异步加载器（优先加载 Mixamo 绑骨 `.fbx` + 共享动作库，
 * 其次加载 `.glb`，均未放置时静默返回 null 由内置骨骼兜底）。
 */
export async function tryLoadGlbTemplate(theme: ActorRigTheme): Promise<LoadedGlbTemplate | null> {
  const cfg = MODEL_CONFIGS[theme];
  if (!cfg) return null;

  // 1. 优先尝试加载 Mixamo 绑骨 .fbx（自带皮肤与 Idle，自动挂载共享 walk / attack 动作库）
  if (cfg.fbxUrl && (await assetExists(cfg.fbxUrl))) {
    try {
      const fbxLoader = new FBXLoader();
      const [fbx, sharedClips] = await Promise.all([
        fbxLoader.loadAsync(cfg.fbxUrl),
        loadSharedFbxAnims(),
      ]);

      // 修复部分 FBX 材质默认过于反光或透明度异常的问题，保留古风布料柔和质感
      fbx.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat && 'shininess' in mat) {
              (mat as THREE.MeshPhongMaterial).shininess = 18;
            }
            if (mat && 'transparent' in mat && mat.opacity >= 0.99) {
              mat.transparent = false;
            }
          }
        }
      });

      const { normalizedRoot, unitScale } = normalizeModelRoot(fbx);
      const clips: Partial<Record<RigAction, THREE.AnimationClip>> = { ...sharedClips };
      if (fbx.animations.length > 0 && !clips.idle) {
        clips.idle = fbx.animations[0];
      }
      return { scene: normalizedRoot, clips, unitScale, yawOffset: cfg.yawOffset };
    } catch {
      // FBX 加载失败则回落到 GLB
    }
  }

  // 2. 回落尝试加载 .glb 模型
  if (!(await assetExists(cfg.glbUrl))) return null;
  try {
    const loader = new GLTFLoader();
    const gltf: GLTF = await loader.loadAsync(cfg.glbUrl);
    const { normalizedRoot, unitScale } = normalizeModelRoot(gltf.scene);

    const clips: Partial<Record<RigAction, THREE.AnimationClip>> = {};
    for (const clip of gltf.animations) {
      const action = matchClipAction(clip.name);
      if (action && !clips[action]) {
        clips[action] = clip;
      }
    }
    return { scene: normalizedRoot, clips, unitScale, yawOffset: cfg.yawOffset };
  } catch {
    return null;
  }
}
