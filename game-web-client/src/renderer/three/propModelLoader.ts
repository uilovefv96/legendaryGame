import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type PropAnchorMode = 'bottom' | 'center';

const loader = new GLTFLoader();
const propCache = new Map<string, Promise<THREE.Group | null>>();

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
 * 加载混元 3D 生成的静态 `.glb` 武器/装饰/地标道具，自动按目标尺寸归一化并做国风哑光校准。
 * 同一 URL 全局只解析一次，后续挂载直接克隆。
 */
export async function loadNormalizedPropGlb(
  url: string,
  targetExtent: number,
  anchor: PropAnchorMode = 'bottom'
): Promise<THREE.Group | null> {
  const cacheKey = `${url}|${targetExtent}|${anchor}`;
  let pending = propCache.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      if (!(await assetExists(url))) return null;
      try {
        const gltf = await loader.loadAsync(url);
        const raw = gltf.scene;
        raw.updateMatrixWorld(true);

        // 统一国风哑光去油光，避免写实高反光与雪镇底图割裂
        raw.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (!mat) continue;
              if ('roughness' in mat) {
                const std = mat as THREE.MeshStandardMaterial;
                std.roughness = Math.max(0.72, std.roughness);
                std.metalness = Math.min(0.38, std.metalness);
              }
              if ('emissive' in mat && mat.emissive instanceof THREE.Color) {
                if (mat.emissive.getHex() === 0x000000) {
                  mat.emissive.setHex(0x141b24);
                  if ('emissiveIntensity' in mat) {
                    (mat as THREE.MeshStandardMaterial).emissiveIntensity = 0.16;
                  }
                }
              }
            }
          }
        });

        const box = new THREE.Box3().setFromObject(raw);
        if (box.isEmpty()) return null;

        const size = new THREE.Vector3();
        box.getSize(size);
        const maxAxis = Math.max(0.01, size.x, size.y, size.z);
        const scale = targetExtent / maxAxis;

        const center = new THREE.Vector3();
        box.getCenter(center);

        const root = new THREE.Group();
        raw.scale.setScalar(scale);
        if (anchor === 'bottom') {
          raw.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        } else {
          raw.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
        }
        root.add(raw);
        return root;
      } catch {
        return null;
      }
    })();
    propCache.set(cacheKey, pending);
  }
  const tpl = await pending;
  return tpl ? tpl.clone(true) : null;
}
