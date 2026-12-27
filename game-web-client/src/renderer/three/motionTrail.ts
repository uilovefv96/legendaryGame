import * as THREE from 'three';
import type { GraphicsQualityPresetId } from './graphicsQuality';

/** 剑刃轨迹的最小共享数据。轨迹只描述表现，不参与命中或位移裁决。 */
export interface MotionTrailPoint {
  grip: THREE.Vector3;
  tip: THREE.Vector3;
  age: number;
}

export interface MotionTrailStroke {
  grip: THREE.Vector3;
  tip: THREE.Vector3;
}

/** 低档保留命中与格挡事件，但关闭连续带状几何，避免在弱设备上增加填充率。 */
export function shouldRenderMotionTrail(quality: GraphicsQualityPresetId): boolean {
  return quality !== 'low';
}

/** 从当前挂点采样握柄和剑尖，工作台与大世界使用同一坐标语义。 */
export function sampleGripTip(
  sword: THREE.Object3D,
  tipDistance: number,
  target: MotionTrailStroke = { grip: new THREE.Vector3(), tip: new THREE.Vector3() },
): MotionTrailStroke {
  target.grip.copy(sword.getWorldPosition(new THREE.Vector3()));
  target.tip.copy(sword.localToWorld(new THREE.Vector3(0, 0, tipDistance)));
  return target;
}

/** 将最近的握柄/剑尖样本写成可直接喂给 BufferGeometry 的四点一段带状轨迹。 */
export function buildTrailRibbon(points: readonly MotionTrailPoint[], width: number): Float32Array {
  if (points.length < 2) return new Float32Array();
  const out = new Float32Array((points.length - 1) * 4 * 3);
  let offset = 0;
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1];
    const current = points[i];
    const tangent = current.tip.clone().sub(previous.tip);
    if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0);
    tangent.normalize();
    const side = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0));
    if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
    side.normalize().multiplyScalar(width * (1 - current.age));
    const base = current.grip.clone().lerp(current.tip, .22);
    const vertices = [
      previous.tip.clone().add(side), previous.tip.clone().sub(side),
      base.clone().sub(side), base.clone().add(side),
    ];
    for (const vertex of vertices) {
      out[offset++] = vertex.x;
      out[offset++] = vertex.y;
      out[offset++] = vertex.z;
    }
  }
  return out;
}
