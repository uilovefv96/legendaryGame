import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ActorRigTheme, RigAction } from './wuxiaRig';

export interface LoadedGlbTemplate {
  scene: THREE.Group;
  clips: Partial<Record<RigAction, THREE.AnimationClip>>;
  unitScale: number;
}

const MODEL_PATHS: Partial<Record<ActorRigTheme, string>> = {
  hero: '/assets/models/hero.glb',
  boss: '/assets/models/boss.glb',
  enemy: '/assets/models/enemy.glb',
  npc: '/assets/models/npc.glb',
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
  const url = MODEL_PATHS[theme];
  if (!url) return null;

  try {
    const head = await fetch(url, { method: 'HEAD' });
    if (!head.ok) return null;
    const ct = head.headers.get('content-type') || '';
    // Vite SPA dev server 对不存在的静态路径会返回 text/html
    if (ct.includes('text/html')) return null;

    const loader = new GLTFLoader();
    const gltf: GLTF = await loader.loadAsync(url);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const height = Math.max(0.1, box.max.y - box.min.y);
    const unitScale = 1.85 / height;

    const clips: Partial<Record<RigAction, THREE.AnimationClip>> = {};
    for (const clip of gltf.animations) {
      const action = matchClipAction(clip.name);
      if (action && !clips[action]) {
        clips[action] = clip;
      }
    }
    return { scene: gltf.scene, clips, unitScale };
  } catch {
    return null;
  }
}
