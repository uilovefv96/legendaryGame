import * as THREE from 'three';
import map from '../../data/a01.json';
import { advance, project, route } from '../../state/courtNavigation';
import { point, type StreetPoint } from '../../state/streetNavigation';
import type { CourtActorFoot } from './courtLayers';
import { mapVelocityToYaw } from './ThreeActorLayer';
import { createSlantedShadowTexture } from './ThreeWorldActors';
import { applyWuxiaPose, createWuxiaRig, type ActorRigTheme, type WuxiaRig } from './wuxiaRig';

/** V02 双人对照默认站位：甲起点在青石街日照区（0），乙初始留在青石街日照侧，或与门洞暗区（4）互换。 */
export const V02_SUN_SPOT: StreetPoint = { x: 0.9, y: -1.1 };
export const V02_SHADE_SPOT: StreetPoint = point(map.landmarks[4].at); // 门洞暗处

/** S1.6 守卫与市井行人巡逻路线（全部经过已校验的合法地标与路网，不穿石狮与墙体）。 */
export const CROWD_PATROL_SPECS: ReadonlyArray<{
  id: string;
  label: string;
  theme: ActorRigTheme;
  speedRatio: number;
  waypoints: readonly StreetPoint[];
  pauseSec: number;
}> = [
  {
    id: 'gate-guard',
    label: '城门守卫',
    theme: 'enemy',
    speedRatio: 0.62,
    waypoints: [
      point(map.landmarks[2].at), // 狮前
      point(map.landmarks[4].at), // 门洞
      point(map.landmarks[3].at), // 狮后
    ],
    pauseSec: 1.6,
  },
  {
    id: 'street-pedestrian',
    label: '过路行人',
    theme: 'npc',
    speedRatio: 0.72,
    waypoints: [
      point(map.landmarks[1].at), // 院门
      point(map.landmarks[0].at), // 青石街
      point(map.landmarks[2].at), // 狮前
    ],
    pauseSec: 1.1,
  },
];

export interface IndependentLightResult {
  /** 独立材质色温乘子（暗部偏冷青且保留细节，避免死黑剪影）。 */
  r: number;
  g: number;
  b: number;
  /** 脚底斜向投影透明度（日照区清晰，暗影区自然淡化）。 */
  shadowOpacity: number;
}

/**
 * 纯函数：将脚点明暗系数 light ∈ [0, 1] 映射为独立的材质色温乘子与脚底斜影透明度。
 * 保证场景中每个角色仅受自身脚点所处明暗影响，彼此不串扰。
 */
export function computeActorLightTint(light: number): IndependentLightResult {
  const k = THREE.MathUtils.clamp(light, 0, 1);
  return {
    r: 0.44 + k * 0.56,
    g: 0.48 + k * 0.52,
    b: 0.56 + k * 0.44,
    shadowOpacity: 0.16 + k * 0.58,
  };
}

/**
 * 对指定 3D 对象树下的所有 Mesh 材质应用独立受光色温乘子（首次调用自动缓存原色，零侵入不改模型源文件）。
 */
export function applyIndependentLightTint(root: THREE.Object3D, light: number): void {
  const tint = computeActorLightTint(light);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || !('color' in mat) || !(mat.color instanceof THREE.Color)) continue;
      if (!mat.userData.__courtBaseColor) {
        mat.userData.__courtBaseColor = mat.color.clone();
      }
      const base = mat.userData.__courtBaseColor as THREE.Color;
      mat.color.setRGB(base.r * tint.r, base.g * tint.g, base.b * tint.b);
    }
  });
}

interface CrowdMember {
  id: string;
  anchor: THREE.Group;
  rig: WuxiaRig;
  shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  pos: StreetPoint;
  path: StreetPoint[];
  waypointIndex: number;
  waypoints: readonly StreetPoint[];
  speedRatio: number;
  pauseSec: number;
  pauseLeft: number;
  yaw: number;
  walkPhase: number;
  idlePhase: number;
  light: number;
}

const RIG_HEIGHT = 1.85;

export interface CourtCrowdOptions {
  /** 是否启用 V02 双人明暗对照（包含独立受光的「乙」角色）。 */
  enableV02: boolean;
  /** 是否启用城门守卫与市井行人动态巡逻。 */
  enablePatrol: boolean;
  /** 是否处于定点截图模式（冻结时间与步态相位）。 */
  capture: boolean;
}

export interface CourtCrowdFrameResult {
  /** 本帧所有配角的屏幕逻辑脚点（合并主角脚点后传给 courtLayers.updateActors）。 */
  feet: CourtActorFoot[];
  /** V02 乙角色的当前独立受光系数（未启用 V02 时为 null）。 */
  partnerLight: number | null;
}

/**
 * 地图侧多角色与市井动态管理器（不修改 6800 线的人物骨骼模块，仅按接口契约组合并独立调制受光）。
 */
export function createCourtCrowd(parent: THREE.Group, options: CourtCrowdOptions) {
  const shadowTex = createSlantedShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(1, 0.72);
  const members: CrowdMember[] = [];
  let partner: CrowdMember | null = null;
  let disposed = false;

  const spawnMember = (
    id: string,
    theme: ActorRigTheme,
    startPos: StreetPoint,
    waypoints: readonly StreetPoint[],
    speedRatio: number,
    pauseSec: number,
    initialYaw: number
  ): CrowdMember => {
    const anchor = new THREE.Group();
    const rig = createWuxiaRig(theme);
    const scale = map.heroHeight / RIG_HEIGHT;
    rig.root.scale.setScalar(scale);

    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.set(-Math.PI / 2, 0, -0.38);
    shadow.scale.setScalar(map.heroHeight * 0.62);
    shadow.position.set(map.heroHeight * 0.14, 0.4, map.heroHeight * 0.1);

    anchor.add(shadow, rig.root);
    parent.add(anchor);

    const member: CrowdMember = {
      id,
      anchor,
      rig,
      shadow,
      pos: { ...startPos },
      path: [],
      waypointIndex: 0,
      waypoints,
      speedRatio,
      pauseSec,
      pauseLeft: pauseSec * 0.5,
      yaw: initialYaw,
      walkPhase: 0,
      idlePhase: members.length * 1.3,
      light: 1,
    };
    members.push(member);
    return member;
  };

  if (options.enableV02) {
    partner = spawnMember('v02-partner', 'ally', V02_SUN_SPOT, [], 0, 0, -0.52);
  }

  if (options.enablePatrol) {
    for (const spec of CROWD_PATROL_SPECS) {
      spawnMember(
        spec.id,
        spec.theme,
        spec.waypoints[0],
        spec.waypoints,
        spec.speedRatio,
        spec.pauseSec,
        0.4
      );
    }
  }

  /** V02：直接设置乙角色的站位（用于与甲互换日照/暗处站位）。 */
  function setPartnerPosition(nextPos: StreetPoint) {
    if (!partner) return;
    partner.pos = { ...nextPos };
    partner.path = [];
  }

  function getPartnerPosition(): StreetPoint | null {
    return partner ? { ...partner.pos } : null;
  }

  function update(dt: number, sampleLight: (x: number, y: number) => number): CourtCrowdFrameResult {
    if (disposed) return { feet: [], partnerLight: null };
    const feet: CourtActorFoot[] = [];
    const blend = options.capture ? 1 : 1 - Math.exp(-dt * 9);

    for (const m of members) {
      const oldScreen = project(m.pos);

      if (!options.capture && m.waypoints.length > 1) {
        if (!m.path.length) {
          m.pauseLeft -= dt;
          if (m.pauseLeft <= 0) {
            m.waypointIndex = (m.waypointIndex + 1) % m.waypoints.length;
            m.path = route(m.pos, m.waypoints[m.waypointIndex]);
            m.pauseLeft = m.pauseSec;
          }
        }
        if (m.path.length) {
          m.pos = advance(m.pos, m.path, 0, 0, dt * m.speedRatio);
        }
      }

      const screen = project(m.pos);
      const dx = screen.x - oldScreen.x;
      const dy = screen.y - oldScreen.y;
      const moved = Math.hypot(dx, dy) > 0.05;

      if (moved) {
        m.yaw = mapVelocityToYaw(dx, dy * Math.SQRT2, m.yaw);
        m.walkPhase += dt * 7.8;
      } else {
        m.idlePhase += dt * 2.2;
      }

      const targetLight = sampleLight(screen.x, screen.y);
      m.light += (targetLight - m.light) * blend;

      m.anchor.position.set(screen.x - map.width / 2, map.height / 2 - screen.y, screen.y / 2);
      m.rig.root.rotation.y = m.yaw;
      applyWuxiaPose(m.rig, moved ? 'walk' : 'idle', moved ? m.walkPhase : m.idlePhase);
      applyIndependentLightTint(m.rig.root, m.light);

      const tint = computeActorLightTint(m.light);
      m.shadow.material.opacity = tint.shadowOpacity;

      feet.push({ x: screen.x, y: screen.y });
    }

    return {
      feet,
      partnerLight: partner ? partner.light : null,
    };
  }

  function destroy() {
    disposed = true;
    for (const m of members) {
      parent.remove(m.anchor);
      m.shadow.material.dispose();
      m.rig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          for (const mat of [obj.material].flat()) mat.dispose();
        }
      });
    }
    members.length = 0;
    partner = null;
    shadowGeo.dispose();
    shadowTex.dispose();
  }

  return {
    update,
    setPartnerPosition,
    getPartnerPosition,
    destroy,
  };
}
