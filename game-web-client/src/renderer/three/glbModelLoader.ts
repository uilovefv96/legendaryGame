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

/** 青衫样板自带骨架与动作，不使用旧长袍的 FBX 或动作库。 */
export async function loadQingshanTemplate(): Promise<LoadedGlbTemplate | null> {
  try {
    const gltf = await new GLTFLoader().loadAsync('/assets/models/characters/hero-qingshan.glb');
    const clips: Partial<Record<RigAction, THREE.AnimationClip>> = {};
    for (const clip of gltf.animations) {
      const action = matchClipAction(clip.name);
      if (action) clips[action] = clip;
    }
    if (!clips.idle || !clips.walk || !clips.attack) return null;
    const { normalizedRoot, unitScale } = normalizeModelRoot(gltf.scene);
    return { scene: normalizedRoot, clips, unitScale, yawOffset: 0 };
  } catch {
    return null;
  }
}

interface ModelConfig {
  fbxUrl?: string;
  glbUrl: string;
  albedoUrl?: string;
  yawOffset: number;
}

const MODEL_CONFIGS: Partial<Record<ActorRigTheme, ModelConfig>> = {
  hero: { fbxUrl: '/assets/models/hero.fbx', glbUrl: '/assets/models/hero.glb', yawOffset: 0 },
  ally: { fbxUrl: '/assets/models/ally.fbx', glbUrl: '/assets/models/ally.glb', yawOffset: 0 },
  boss: { fbxUrl: '/assets/models/boss.fbx', glbUrl: '/assets/models/boss.glb', yawOffset: 0 },
  enemy: {
    fbxUrl: '/assets/models/enemy.fbx',
    glbUrl: '/assets/models/enemy.glb',
    albedoUrl: '/assets/models/textures/enemy_albedo.png',
    yawOffset: 0,
  },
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
  const effectiveTheme: ActorRigTheme =
    theme === 'hero' && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('hero') === 'enemy'
      ? 'enemy'
      : theme;
  const cfg = MODEL_CONFIGS[effectiveTheme];
  if (!cfg) return null;

  // 1. 优先尝试加载 Mixamo 绑骨 .fbx（自带皮肤与 Idle，自动挂载共享 walk / attack 动作库）
  if (cfg.fbxUrl && (await assetExists(cfg.fbxUrl))) {
    try {
      const fbxLoader = new FBXLoader();
      const [fbx, sharedClips] = await Promise.all([
        fbxLoader.loadAsync(cfg.fbxUrl),
        loadSharedFbxAnims(),
      ]);

      // 若 Mixamo 导出 FBX 未内嵌彩色贴图，自动补挂本地保留的混元原版高清 PBR 漫反射贴图
      let fallbackMap: THREE.Texture | null = null;
      if (cfg.albedoUrl && (await assetExists(cfg.albedoUrl))) {
        fallbackMap = await new THREE.TextureLoader().loadAsync(cfg.albedoUrl);
        fallbackMap.colorSpace = THREE.SRGBColorSpace;
        fallbackMap.flipY = true;
      }

      // 统一国风哑光去油光，并对过暗剪影（如玄黑劲装）温和提亮，避免在暗青雪桥上糊成纯黑
      fbx.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            if (fallbackMap && 'map' in mat && !(mat as THREE.MeshPhongMaterial).map) {
              const phong = mat as THREE.MeshPhongMaterial;
              phong.map = fallbackMap;
              phong.color.setHex(0xffffff);
              phong.needsUpdate = true;
            }
            if ('shininess' in mat) {
              const phong = mat as THREE.MeshPhongMaterial;
              phong.shininess = 5;
              phong.specular?.setHex(0x283646);
            }
            if ('roughness' in mat) {
              const std = mat as THREE.MeshStandardMaterial;
              std.roughness = Math.max(0.8, std.roughness);
              std.metalness = Math.min(0.2, std.metalness);
            }
            if ('emissive' in mat && mat.emissive instanceof THREE.Color) {
              // 极轻雪地冷青漫反射提亮，拯救暗色劲装在雪夜里的层次感，防止纯黑剪影
              const baseHex =
                'color' in mat && mat.color instanceof THREE.Color ? mat.color.getHex() : 0xffffff;
              const isDarkEnemy = effectiveTheme === 'enemy' || effectiveTheme === 'boss';
              mat.emissive.setHex(isDarkEnemy ? 0x2a2428 : 0x16222c);
              if ('emissiveIntensity' in mat) {
                (mat as THREE.MeshStandardMaterial).emissiveIntensity =
                  isDarkEnemy || baseHex < 0x333333 ? 0.42 : 0.16;
              }
            }
            if ('color' in mat && mat.color instanceof THREE.Color) {
              const lum = mat.color.r * 0.299 + mat.color.g * 0.587 + mat.color.b * 0.114;
              if (lum < 0.25) {
                // 过暗材质温和提亮，确保轮廓和布料折痕清晰可见
                mat.color.lerp(new THREE.Color(0x6e7c8a), 0.32);
              } else {
                mat.color.multiply(new THREE.Color(0xdce6f0));
              }
            }
            if ('transparent' in mat && mat.opacity >= 0.99) {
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
