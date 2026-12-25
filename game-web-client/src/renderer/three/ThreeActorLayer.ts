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
  rig?: WuxiaRig;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<RigAction, THREE.AnimationAction>>;
  currentGlbAction?: RigAction;
  usingGlb: boolean;
  yawOffset: number;
  theme: ActorRigTheme;
  yaw: number;
  walkPhase: number;
  idlePhase: number;
}

const RIG_MODEL_HEIGHT = 1.85;
const GLB_THEMES: ActorRigTheme[] = ['hero', 'ally', 'boss', 'enemy', 'npc'];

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

    // 暗调雪镇写实三点光照：冷青环境 + 暖橘侧主光 + 冰蓝轮廓光
    this.scene.add(new THREE.AmbientLight(0x88a4be, 1.45));
    const keyLight = new THREE.DirectionalLight(0xffe4be, 1.75);
    keyLight.position.set(300, 600, 500);
    this.scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x5ee8ff, 0.95);
    rimLight.position.set(-400, 320, -300);
    this.scene.add(rimLight);

    // 静默探测并预加载外部商业 .glb 骨骼模型
    for (const theme of GLB_THEMES) {
      void tryLoadGlbTemplate(theme).then((tpl) => {
        if (!tpl || this.disposed) return;
        this.glbTemplates.set(theme, tpl);
      });
    }
  }

  private createActorRuntime(theme: ActorRigTheme, initialYaw: number): ActorRuntime {
    const anchor = new THREE.Group();
    anchor.rotation.x = 0.52;

    const glbTpl = this.glbTemplates.get(theme);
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
          }
          actions[act] = animAct;
        }
      });

      const defaultAct = actions.idle ?? Object.values(actions)[0];
      defaultAct?.play();

      return {
        anchor,
        modelRoot: cloned,
        mixer,
        actions,
        currentGlbAction: 'idle',
        usingGlb: true,
        yawOffset: glbTpl.yawOffset,
        theme,
        yaw: initialYaw,
        walkPhase: Math.random(),
        idlePhase: Math.random(),
      };
    }

    const rig = createWuxiaRig(theme);
    anchor.add(rig.root);
    this.scene.add(anchor);
    return {
      anchor,
      modelRoot: rig.root,
      rig,
      usingGlb: false,
      yawOffset: 0,
      theme,
      yaw: initialYaw,
      walkPhase: Math.random(),
      idlePhase: Math.random(),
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
      let rt = this.actors.get(f.key);
      const glbReadyNow = this.glbTemplates.has(f.theme);

      // 当主题变更或外部 .glb 模型刚加载就绪时，自动热切换为真实 .glb 骨骼实例
      if (!rt || rt.theme !== f.theme || (!rt.usingGlb && glbReadyNow)) {
        const keepYaw = rt?.yaw ?? f.targetYaw;
        if (rt) this.scene.remove(rt.anchor);
        rt = this.createActorRuntime(f.theme, keepYaw);
        this.actors.set(f.key, rt);
      }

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
          rt.mixer.update(dt);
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
