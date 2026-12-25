import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ActorRigTheme, RigAction } from './wuxiaRig';

export interface LoadedGlbTemplate {
  scene: THREE.Group;
  clips: Partial<Record<RigAction, THREE.AnimationClip>>;
  unitScale: number;
  /** 模型正面朝向偏置角（常见 Mixamo/glTF 模型朝向 -Z，需加 Math.PI 对齐前进方向）。 */
  yawOffset: number;
}

const MODEL_CONFIGS: Partial<Record<ActorRigTheme, { url: string; yawOffset: number }>> = {
  hero: { url: '/assets/models/hero.glb', yawOffset: 0 },
  ally: { url: '/assets/models/ally.glb', yawOffset: 0 },
  boss: { url: '/assets/models/boss.glb', yawOffset: 0 },
  enemy: { url: '/assets/models/enemy.glb', yawOffset: 0 },
  npc: { url: '/assets/models/npc.glb', yawOffset: 0 },
};

/** 按常见 Mixamo / Blender 动作名自动归类到 idle / walk / attack / fly。 */
function matchClipAction(name: string): RigAction | null {
  const lower = name.toLowerCase();
  if (lower.includes('attack') || lower.includes('slash') || lower.includes('swing')) return 'attack';
  if (lower.includes('walk') || lower.includes('run') || lower.includes('move')) return 'walk';
  if (lower.includes('fly') || lower.includes('float')) return 'fly';
  if (lower.includes('idle') || lower.includes('stand')) return 'idle';
  return null;
}

/**
 * 外部商业写实 `.glb` 骨骼模型异步加载器（带静默回落）。
 * 只要往 `public/assets/models/` 放入 `hero.glb` / `boss.glb` 等模型，系统自动接管外观与骨骼动画；
 * 未放置外部模型时静默返回 null，由内置 3D 武侠骨骼兜底，绝不产生控制台报错。
 */
export async function tryLoadGlbTemplate(theme: ActorRigTheme): Promise<LoadedGlbTemplate | null> {
  const cfg = MODEL_CONFIGS[theme];
  if (!cfg) return null;

  try {
    const head = await fetch(cfg.url, { method: 'HEAD' });
    if (!head.ok) return null;
    const ct = head.headers.get('content-type') || '';
    // Vite SPA dev server 对不存在的静态路径会返回 text/html
    if (ct.includes('text/html')) return null;

    const loader = new GLTFLoader();
    const gltf: GLTF = await loader.loadAsync(cfg.url);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const height = Math.max(0.1, box.max.y - box.min.y);
    const unitScale = 1.85 / height;

    // 自动将模型脚底居中对齐至原点 (0, 0, 0)，避免不同平台导出模型的原点偏差导致浮空或穿地
    const center = new THREE.Vector3();
    box.getCenter(center);
    gltf.scene.position.set(-center.x, -box.min.y, -center.z);
    const normalizedRoot = new THREE.Group();
    normalizedRoot.add(gltf.scene);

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
