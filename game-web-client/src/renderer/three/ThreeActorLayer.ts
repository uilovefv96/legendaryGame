import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { tryLoadGlbTemplate, type LoadedGlbTemplate } from './glbModelLoader';
import { applyWuxiaPose, createWuxiaRig, type ActorRigTheme, type RigAction, type WuxiaRig } from './wuxiaRig';

export interface ThreeActorFrame {
  key: string;
  theme: ActorRigTheme;
  screenX: number;
  screenY: number;
  heightPx: number;
  flightLiftPx: number;
  targetYaw: number;
  action: RigAction;
  attackProgress: number;
  hitFlash: boolean;
}

interface ActorRuntime {
  anchor: THREE.Group;
  modelRoot: THREE.Object3D;
  contactShadow: THREE.Mesh;
  rig?: WuxiaRig;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<RigAction, THREE.AnimationAction>>;
  currentGlbAction?: RigAction;
  attachedSwordGlow?: THREE.MeshBasicMaterial;
  usingGlb: boolean;
  yawOffset: number;
  theme: ActorRigTheme;
  yaw: number;
  walkPhase: number;
  idlePhase: number;
  lastScreenX: number;
  lastScreenY: number;
  smoothScreenSpeed: number;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
function getContactShadowTexture(): THREE.CanvasTexture {
  if (sharedShadowTex) return sharedShadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(4, 7, 12, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 10, 16, 0.36)');
  grad.addColorStop(1, 'rgba(6, 10, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  sharedShadowTex = new THREE.CanvasTexture(c);
  return sharedShadowTex;
}

function createContactShadow(): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.02;
  return mesh;
}

/**
 * 按真实屏幕位移速度与人物屏幕像素身高动态计算走路动画倍速，
 * 消除 2.5D 等距地图横向(78px)/纵向(43px)速度差导致的脚底滑步与拖步感。
 */
export function computeWalkTimeScale(
  screenSpeedPxPerSec: number,
  heightPx: number,
  clipDurationSec: number,
  strideHeightRatio = 1.15
): number {
  const safeHeight = Math.max(24, heightPx);
  const safeDuration = Math.max(0.2, clipDurationSec);
  const stridePx = safeHeight * strideHeightRatio;
  const raw = (screenSpeedPxPerSec * safeDuration) / stridePx;
  return Math.max(0.75, Math.min(2.45, raw));
}

/** 为 Mixamo 绑骨主角的右手骨节挂载青霜古剑（消除空手挥剑，挥砍时亮起青金剑芒）。 */
function attachSwordToRightHand(
  root: THREE.Object3D,
  unitScale: number
): THREE.MeshBasicMaterial | undefined {
  let rightHand: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (rightHand) return;
    if (obj.type === 'Bone' && /righthand$/i.test(obj.name.replace(/[:_\s-]/g, ''))) {
      rightHand = obj;
    }
  });
  if (!rightHand) return undefined;

  // 抵消模型自身的缩放因子，保证剑身长度始终与身高比例协调（约 1.05 单位）
  const invScale = 1 / Math.max(0.0005, unitScale);
  const swordGroup = new THREE.Group();
  swordGroup.scale.setScalar(invScale);
  swordGroup.rotation.set(Math.PI * 0.48, 0, Math.PI * 0.08);
  swordGroup.position.set(0, 0.06 * invScale, 0.02 * invScale);

  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.02, 0.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x1b242c, roughness: 0.7 })
  );
  grip.rotation.x = Math.PI / 2;
  swordGroup.add(grip);

  const guard = new THREE.Mesh(
    new THREE.TorusGeometry(0.052, 0.014, 6, 12),
    new THREE.MeshStandardMaterial({ color: 0xd4aa58, roughness: 0.3, metalness: 0.78 })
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
      roughness: 0.18,
      metalness: 0.9,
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

  (rightHand as THREE.Object3D).add(swordGroup);
  return glowMat;
}

const RIG_MODEL_HEIGHT = 1.85;

/**
 * 透明 3D 骨骼角色叠加层（Three.js 锁 2.5D 斜视角正交相机）。
 *
 * <p>同时支持商业级外部 `.glb` 骨骼动画（`SkeletonUtils.clone` + `AnimationMixer` 平滑融合）
 * 与内置平滑曲面古风骨骼兜底：只要往 `public/assets/models/` 放入 `hero.glb` 等模型，
 * 刷新页面即自动接管外观与骨骼动画，零代码改动。</p>
 */
export class ThreeActorLayer {
  public readonly domElement: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly actors = new Map<string, ActorRuntime>();
  private readonly glbTemplates = new Map<ActorRigTheme, LoadedGlbTemplate>();
  private readonly loadingThemes = new Set<ActorRigTheme>();
  private disposed = false;
  private lastW = 0;
  private lastH = 0;

  constructor(host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);

    this.domElement = this.renderer.domElement;
    this.domElement.style.position = 'absolute';
    this.domElement.style.inset = '0';
    this.domElement.style.width = '100%';
    this.domElement.style.height = '100%';
    this.domElement.style.pointerEvents = 'none';
    this.domElement.style.zIndex = '2';
    host.appendChild(this.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-640, 640, 360, -360, -2000, 2000);
    this.camera.position.set(0, 0, 1200);
    this.camera.lookAt(0, 0, 0);

    // 暗调雪镇融合光照：压低总光强匹配暗调地图明度，消除过亮“手办贴纸感”
    this.scene.add(new THREE.AmbientLight(0x6d849e, 0.92));
    const keyLight = new THREE.DirectionalLight(0xffe0b2, 1.05);
    keyLight.position.set(280, 560, 460);
    this.scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x58b8e0, 0.48);
    rimLight.position.set(-380, 300, -280);
    this.scene.add(rimLight);
  }

  /** 按需懒加载当前场景实际出现的角色模型（避免首屏一次性并发解析全部区域大模型阻塞主线程）。 */
  private ensureThemeLoaded(theme: ActorRigTheme): void {
    const cacheKey: ActorRigTheme = theme === 'npc' ? 'ally' : theme;
    if (this.glbTemplates.has(cacheKey) || this.loadingThemes.has(cacheKey)) return;
    this.loadingThemes.add(cacheKey);
    void tryLoadGlbTemplate(cacheKey).then((tpl) => {
      if (!tpl || this.disposed) return;
      this.glbTemplates.set(cacheKey, tpl);
    });
  }

  private createActorRuntime(theme: ActorRigTheme, initialYaw: number): ActorRuntime {
    const anchor = new THREE.Group();
    anchor.rotation.x = 0.44;
    const contactShadow = createContactShadow();
    anchor.add(contactShadow);

    const cacheKey: ActorRigTheme = theme === 'npc' ? 'ally' : theme;
    const glbTpl = this.glbTemplates.get(cacheKey);
    if (glbTpl) {
      const cloned = cloneSkinned(glbTpl.scene);
      cloned.scale.setScalar(glbTpl.unitScale);
      anchor.add(cloned);
      this.scene.add(anchor);

      const mixer = new THREE.AnimationMixer(cloned);
      const actions: Partial<Record<RigAction, THREE.AnimationAction>> = {};
      (['idle', 'walk', 'attack', 'fly'] as RigAction[]).forEach((act) => {
        const clip = glbTpl.clips[act];
        if (clip) {
          const animAct = mixer.clipAction(clip);
          if (act === 'attack') {
            animAct.setLoop(THREE.LoopOnce, 1);
            animAct.clampWhenFinished = false;
            animAct.timeScale = 1.9;
          } else if (act === 'walk') {
            animAct.timeScale = 1.38;
          }
          actions[act] = animAct;
        }
      });

      const defaultAct = actions.idle ?? Object.values(actions)[0];
      defaultAct?.play();
      const attachedSwordGlow =
        theme === 'hero' ? attachSwordToRightHand(cloned, glbTpl.unitScale) : undefined;

      return {
        anchor,
        modelRoot: cloned,
        contactShadow,
        mixer,
        actions,
        currentGlbAction: 'idle',
        attachedSwordGlow,
        usingGlb: true,
        yawOffset: glbTpl.yawOffset,
        theme,
        yaw: initialYaw,
        walkPhase: Math.random(),
        idlePhase: Math.random(),
        lastScreenX: Number.NaN,
        lastScreenY: Number.NaN,
        smoothScreenSpeed: 0,
      };
    }

    const rig = createWuxiaRig(theme);
    anchor.add(rig.root);
    this.scene.add(anchor);
    return {
      anchor,
      modelRoot: rig.root,
      contactShadow,
      rig,
      usingGlb: false,
      yawOffset: 0,
      theme,
      yaw: initialYaw,
      walkPhase: Math.random(),
      idlePhase: Math.random(),
      lastScreenX: Number.NaN,
      lastScreenY: Number.NaN,
      smoothScreenSpeed: 0,
    };
  }

  /** 根据本帧所有实体的屏幕坐标与动作状态更新 3D 骨骼并渲染。 */
  render(dt: number, vw: number, vh: number, frames: readonly ThreeActorFrame[]): void {
    if (vw <= 0 || vh <= 0) return;

    if (vw !== this.lastW || vh !== this.lastH) {
      this.lastW = vw;
      this.lastH = vh;
      this.renderer.setSize(vw, vh, false);
      this.camera.left = -vw * 0.5;
      this.camera.right = vw * 0.5;
      this.camera.top = vh * 0.5;
      this.camera.bottom = -vh * 0.5;
      this.camera.updateProjectionMatrix();
    }

    const alive = new Set<string>();
    for (const f of frames) {
      alive.add(f.key);
      this.ensureThemeLoaded(f.theme);
      let rt = this.actors.get(f.key);
      const cacheKey: ActorRigTheme = f.theme === 'npc' ? 'ally' : f.theme;
      const glbReadyNow = this.glbTemplates.has(cacheKey);

      // 当主题变更或外部 .glb 模型刚加载就绪时，自动热切换为真实 .glb 骨骼实例
      if (!rt || rt.theme !== f.theme || (!rt.usingGlb && glbReadyNow)) {
        const keepYaw = rt?.yaw ?? f.targetYaw;
        if (rt) this.scene.remove(rt.anchor);
        rt = this.createActorRuntime(f.theme, keepYaw);
        this.actors.set(f.key, rt);
      }

      // 实时统计屏幕像素位移速度（供动态同步走路动画步频，彻底消除滑步）
      if (Number.isFinite(rt.lastScreenX) && dt > 0.0005) {
        const instSpeed = Math.hypot(f.screenX - rt.lastScreenX, f.screenY - rt.lastScreenY) / dt;
        // 忽略切图瞬移产生的极大跳变
        if (instSpeed < 900) {
          rt.smoothScreenSpeed += (instSpeed - rt.smoothScreenSpeed) * Math.min(1, dt * 14);
        }
      }
      rt.lastScreenX = f.screenX;
      rt.lastScreenY = f.screenY;

      // 360° 丝滑最短弧转向插值
      const diff = Math.atan2(Math.sin(f.targetYaw - rt.yaw), Math.cos(f.targetYaw - rt.yaw));
      rt.yaw += diff * Math.min(1, dt * 12);
      rt.modelRoot.rotation.y = rt.yaw + rt.yawOffset;

      if (rt.usingGlb && rt.mixer && rt.actions) {
        const hasClips = Object.keys(rt.actions).length > 0;
        if (hasClips) {
          const mapped: RigAction = f.action === 'fly' && !rt.actions.fly ? 'idle' : f.action;
          if (rt.currentGlbAction !== mapped) {
            const prevAct = rt.currentGlbAction ? rt.actions[rt.currentGlbAction] : undefined;
            const nextAct = rt.actions[mapped] ?? rt.actions.idle;
            if (nextAct && nextAct !== prevAct) {
              nextAct.reset().play();
              if (prevAct) {
                prevAct.crossFadeTo(nextAct, 0.16, true);
              }
            }
            rt.currentGlbAction = mapped;
          }
          if (mapped === 'walk' && rt.actions.walk) {
            const clipDur = rt.actions.walk.getClip().duration;
            rt.actions.walk.timeScale = computeWalkTimeScale(rt.smoothScreenSpeed, f.heightPx, clipDur);
          }
          rt.mixer.update(dt);
          if (rt.attachedSwordGlow) {
            rt.attachedSwordGlow.opacity = f.action === 'attack' ? 0.85 : 0.12;
          }
          rt.modelRoot.position.y = 0;
          rt.modelRoot.rotation.x = 0;
          rt.modelRoot.rotation.z = 0;
        } else {
          // 尚未绑骨的静态高精古风 .glb：自动叠加柔和呼吸、步频起伏与挥剑前冲微动
          if (f.action === 'walk') {
            rt.walkPhase = (rt.walkPhase + dt * 1.65) % 1;
            const a = rt.walkPhase * Math.PI * 2;
            rt.modelRoot.position.y = Math.abs(Math.sin(a)) * 0.08;
            rt.modelRoot.rotation.x = 0.08;
            rt.modelRoot.rotation.z = Math.sin(a) * 0.045;
          } else if (f.action === 'attack') {
            const p = Math.sin(Math.min(1, f.attackProgress) * Math.PI);
            rt.modelRoot.position.y = p * 0.05;
            rt.modelRoot.rotation.x = 0.18 * p;
            rt.modelRoot.rotation.z = -0.14 * p;
          } else {
            rt.idlePhase = (rt.idlePhase + dt * 0.45) % 1;
            const b = Math.sin(rt.idlePhase * Math.PI * 2);
            rt.modelRoot.position.y = b * 0.015;
            rt.modelRoot.rotation.x = 0;
            rt.modelRoot.rotation.z = b * 0.01;
          }
        }
      } else if (rt.rig) {
        if (f.action === 'walk') {
          rt.walkPhase = (rt.walkPhase + dt * 1.48) % 1;
          applyWuxiaPose(rt.rig, 'walk', rt.walkPhase);
        } else if (f.action === 'attack') {
          applyWuxiaPose(rt.rig, 'attack', f.attackProgress);
        } else if (f.action === 'fly') {
          rt.idlePhase = (rt.idlePhase + dt * 1.1) % 1;
          applyWuxiaPose(rt.rig, 'fly', rt.idlePhase);
        } else {
          rt.idlePhase = (rt.idlePhase + dt * 0.42) % 1;
          applyWuxiaPose(rt.rig, 'idle', rt.idlePhase);
        }
      }

      const scale = Math.max(12, f.heightPx) / RIG_MODEL_HEIGHT;
      rt.anchor.scale.setScalar(scale);
      // 接触影随御剑升空自动缩小淡化，平时紧贴脚底把人物“压”进石板与雪地
      const shadowScale = f.flightLiftPx > 2 ? 0.65 : 1.0;
      rt.contactShadow.scale.setScalar(shadowScale);
      rt.contactShadow.position.y = f.flightLiftPx > 2 ? -(f.flightLiftPx / scale) + 0.02 : 0.02;
      rt.anchor.position.set(
        f.screenX - vw * 0.5,
        vh * 0.5 - f.screenY + f.flightLiftPx,
        (f.screenY - vh * 0.5) * 0.5 + (f.flightLiftPx > 0 ? 120 : 0)
      );
    }

    for (const [key, rt] of this.actors.entries()) {
      if (!alive.has(key)) {
        this.scene.remove(rt.anchor);
        this.actors.delete(key);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  destroy(): void {
    this.disposed = true;
    this.actors.clear();
    this.glbTemplates.clear();
    this.renderer.dispose();
    this.domElement.remove();
  }
}

/** 将等距地图上的位移向量 (dxMap, dyMap) 转换为 3D 角色朝向角 yaw（0=朝下正面，+PI/2=朝右，PI=朝上背面）。 */
export function mapVelocityToYaw(dxMap: number, dyMap: number, fallbackYaw: number): number {
  if (Math.hypot(dxMap, dyMap) < 0.001) return fallbackYaw;
  return Math.atan2(dxMap, dyMap);
}
