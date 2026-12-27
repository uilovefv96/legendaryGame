import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  attachDynamicRibbonsToWaist,
  attachSwordToRightHand,
  type DynamicRibbonHandle,
} from './accessorySlots';
import { loadQingshanTemplate, tryLoadGlbTemplate, type LoadedGlbTemplate } from './glbModelLoader';
import { loadNormalizedPropGlb } from './propModelLoader';
import { computeWalkTimeScale } from './ThreeActorLayer';
import {
  applyWuxiaPose,
  createWuxiaRig,
  type ActorRigTheme,
  type RigAction,
  type WuxiaRig,
} from './wuxiaRig';

export interface WorldActorFrame {
  key: string;
  theme: ActorRigTheme;
  /** 地图空间像素坐标 (mx, my)，与 isoMath.gridToMap 1:1 对齐。 */
  mx: number;
  my: number;
  heightPx: number;
  flightLiftPx: number;
  targetYaw: number;
  action: RigAction;
  attackProgress: number;
  hitFlash: boolean;
  /** 是否位于当前主视口可见范围内（屏外暂停骨骼更新，满足性能红线）。 */
  inView: boolean;
  /** 是否为主角（渲染青色脚底光环与环绕灵剑）。 */
  isLocal?: boolean;
  isEnemy?: boolean;
  isBoss?: boolean;
}

interface WorldActorRuntime {
  anchor: THREE.Group;
  modelRoot: THREE.Object3D;
  directionalShadow: THREE.Mesh;
  ringMesh: THREE.Mesh;
  orbitSwords?: THREE.Group;
  rig?: WuxiaRig;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<RigAction, THREE.AnimationAction>>;
  currentGlbAction?: RigAction;
  attachedSwordGlow?: THREE.MeshBasicMaterial;
  ribbons?: DynamicRibbonHandle;
  usingGlb: boolean;
  yawOffset: number;
  theme: ActorRigTheme;
  yaw: number;
  walkPhase: number;
  idlePhase: number;
  lastMx: number;
  lastMy: number;
  smoothMapSpeed: number;
}

const RIG_MODEL_HEIGHT = 1.85;

/** 创建贴地左上方太阳光斜向投影纹理（冷蓝灰柔和椭圆，拉长朝右下方）。 */
export function createSlantedShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.48);
    grad.addColorStop(0, 'rgba(10, 18, 28, 0.62)');
    grad.addColorStop(0.58, 'rgba(12, 22, 34, 0.34)');
    grad.addColorStop(1, 'rgba(12, 22, 34, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** 创建脚底门派/敌我识别光环纹理。 */
function createGroundRingTexture(colorCss: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = colorCss;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, size * 0.42, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, size * 0.32, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 纯 Three.js 单引擎世界空间内的 3D 角色管理器。
 *
 * <p>所有角色直接挂载在主 3D 场景内，与地面、2.5D 遮挡立牌/低模建筑、飘雪、刀光特效
 * 共享同一套深度缓冲与光照体系；支持视口外骨骼更新裁剪与模块化骨节挂件。</p>
 */
export class ThreeWorldActors {
  private readonly parentGroup: THREE.Group;
  private readonly baseMapW: number;
  private readonly baseMapH: number;
  private readonly actors = new Map<string, WorldActorRuntime>();
  private readonly glbTemplates = new Map<ActorRigTheme, LoadedGlbTemplate>();
  private readonly loadingThemes = new Set<ActorRigTheme>();
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly shadowGeo: THREE.PlaneGeometry;
  private readonly ringGeo: THREE.PlaneGeometry;
  private readonly ringTextures: Record<'hero' | 'ally' | 'enemy' | 'boss' | 'npc', THREE.CanvasTexture>;
  private readonly useExternalModels: boolean;
  private disposed = false;
  private readonly previewQingshan: boolean;

  // 定点截图固定动作起点；正常漫游与多人场景保留各角色随机相位。
  constructor(parentGroup: THREE.Group, baseMapW: number, baseMapH: number, private readonly initialPhase?: number) {
    this.parentGroup = parentGroup;
    this.baseMapW = baseMapW;
    this.baseMapH = baseMapH;
    // 默认采用零粘腿、全可控的精修国风分体骨架 wuxiaRig；仅在 URL 显式携带 ?externalModels=1 时启用外部 FBX/GLB 素体
    const query = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
    this.previewQingshan = query.get('hero') === 'qingshan';
    this.useExternalModels = query.get('externalModels') === '1';

    this.shadowTex = createSlantedShadowTexture();
    this.shadowGeo = new THREE.PlaneGeometry(1.95, 1.1);
    this.ringGeo = new THREE.PlaneGeometry(1.25, 0.72);
    this.ringTextures = {
      hero: createGroundRingTexture('rgba(98, 242, 200, 0.72)'),
      ally: createGroundRingTexture('rgba(116, 199, 255, 0.45)'),
      enemy: createGroundRingTexture('rgba(255, 92, 92, 0.68)'),
      boss: createGroundRingTexture('rgba(255, 183, 3, 0.85)'),
      npc: createGroundRingTexture('rgba(241, 228, 198, 0.28)'),
    };
  }

  private ensureThemeLoaded(theme: ActorRigTheme): void {
    const qingshan = this.previewQingshan && (theme === 'hero' || theme === 'ally');
    if (!qingshan && !this.useExternalModels) return;
    const cacheKey = this.modelCacheKey(theme);
    if (this.glbTemplates.has(cacheKey) || this.loadingThemes.has(cacheKey)) return;
    this.loadingThemes.add(cacheKey);
    void (qingshan ? loadQingshanTemplate() : tryLoadGlbTemplate(cacheKey)).then((tpl) => {
      if (!tpl || this.disposed) return;
      this.glbTemplates.set(cacheKey, tpl);
    });
  }

  private modelCacheKey(theme: ActorRigTheme): ActorRigTheme {
    // 两个阵营共享模型模板；每个角色仍由 cloneSkinned 创建自己的骨骼和动作状态。
    if (this.previewQingshan && theme === 'ally') return 'hero';
    return theme === 'npc' && !this.previewQingshan ? 'ally' : theme;
  }

  private createOrbitSwords(): THREE.Group {
    const group = new THREE.Group();
    const bladeMat = new THREE.MeshBasicMaterial({
      color: 0x7efbe0,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    const bladeGeo = new THREE.ConeGeometry(0.055, 0.42, 4);
    for (let i = 0; i < 3; i++) {
      const sword = new THREE.Mesh(bladeGeo, bladeMat);
      const a = (i / 3) * Math.PI * 2;
      sword.position.set(Math.cos(a) * 0.78, 0.88 + Math.sin(a) * 0.14, Math.sin(a) * 0.48);
      sword.rotation.z = -0.35;
      group.add(sword);
    }
    return group;
  }

  private createActorRuntime(theme: ActorRigTheme, initialYaw: number, isLocal: boolean): WorldActorRuntime {
    const anchor = new THREE.Group();
    // 锁 2.5D 斜视角前倾角，与地图 45° 等距视角严格呼应
    anchor.rotation.x = 0.44;

    // 统一左上方太阳光斜向投影（向右下方拉长）
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });
    const directionalShadow = new THREE.Mesh(this.shadowGeo, shadowMat);
    directionalShadow.rotation.x = -Math.PI / 2;
    directionalShadow.rotation.z = -0.42;
    directionalShadow.position.set(0.32, 0.02, 0.18);
    anchor.add(directionalShadow);

    // 脚底门派/敌我识别光环
    const ringMat = new THREE.MeshBasicMaterial({
      map: this.ringTextures[theme],
      transparent: true,
      depthWrite: false,
      opacity: theme === 'npc' ? 0.35 : 0.85,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.03;
    anchor.add(ringMesh);

    const orbitSwords = isLocal ? this.createOrbitSwords() : undefined;
    if (orbitSwords) {
      anchor.add(orbitSwords);
    }

    const cacheKey = this.modelCacheKey(theme);
    const glbTpl = this.glbTemplates.get(cacheKey);
    if (glbTpl) {
      const cloned = cloneSkinned(glbTpl.scene);
      cloned.scale.setScalar(glbTpl.unitScale);
      anchor.add(cloned);
      this.parentGroup.add(anchor);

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
      const usesQingshan = this.previewQingshan && (theme === 'hero' || theme === 'ally');
      const attachedSwordGlow =
        theme === 'hero' || usesQingshan ? attachSwordToRightHand(cloned, glbTpl.unitScale) : undefined;
      const ribbons =
        theme === 'hero' ? attachDynamicRibbonsToWaist(cloned, glbTpl.unitScale, 0x9cd8e2) : undefined;

      return {
        anchor,
        modelRoot: cloned,
        directionalShadow,
        ringMesh,
        orbitSwords,
        mixer,
        actions,
        currentGlbAction: 'idle',
        attachedSwordGlow,
        ribbons,
        usingGlb: true,
        yawOffset: glbTpl.yawOffset,
        theme,
        yaw: initialYaw,
        walkPhase: this.initialPhase ?? Math.random(),
        idlePhase: this.initialPhase ?? Math.random(),
        lastMx: Number.NaN,
        lastMy: Number.NaN,
        smoothMapSpeed: 0,
      };
    }

    const rig = createWuxiaRig(theme);
    anchor.add(rig.root);
    this.parentGroup.add(anchor);

    // 异步热挂载混元 3D 生成的高精静态武器与装饰挂件（0 绑骨成本，就绪后自动隐藏程序化兜底件）
    if (theme === 'hero') {
      void loadNormalizedPropGlb('/assets/models/props/qingfrost-sword.glb', 1.24, 'bottom').then(
        (swordModel) => {
          if (!swordModel || this.disposed) return;
          const fallback = rig.swordPivot.getObjectByName('fallback-weapon');
          if (fallback) fallback.visible = false;
          swordModel.rotation.x = Math.PI * 0.5;
          swordModel.position.set(0, 0, -0.14);
          rig.swordPivot.add(swordModel);
        }
      );
    } else if (theme === 'enemy') {
      void loadNormalizedPropGlb('/assets/models/props/crimson-blade.glb', 1.18, 'bottom').then(
        (bladeModel) => {
          if (!bladeModel || this.disposed) return;
          const fallback = rig.swordPivot.getObjectByName('fallback-weapon');
          if (fallback) fallback.visible = false;
          bladeModel.rotation.x = Math.PI * 0.5;
          bladeModel.position.set(0, 0, -0.14);
          rig.swordPivot.add(bladeModel);
        }
      );
      void loadNormalizedPropGlb('/assets/models/props/bamboo-hat.glb', 0.86, 'center').then(
        (hatModel) => {
          if (!hatModel || this.disposed) return;
          const fallback = rig.head.getObjectByName('fallback-hat');
          if (fallback) fallback.visible = false;
          hatModel.position.set(0, 0.34, 0);
          rig.head.add(hatModel);
        }
      );
    }

    return {
      anchor,
      modelRoot: rig.root,
      directionalShadow,
      ringMesh,
      orbitSwords,
      rig,
      usingGlb: false,
      yawOffset: 0,
      theme,
      yaw: initialYaw,
      walkPhase: this.initialPhase ?? Math.random(),
      idlePhase: this.initialPhase ?? Math.random(),
      lastMx: Number.NaN,
      lastMy: Number.NaN,
      smoothMapSpeed: 0,
    };
  }

  /** 按本帧实体状态更新 3D 骨骼、挂件与阴影；屏外角色自动跳过骨骼更新以节省 CPU。 */
  update(dt: number, timeSec: number, frames: readonly WorldActorFrame[]): void {
    const alive = new Set<string>();

    for (const f of frames) {
      alive.add(f.key);
      this.ensureThemeLoaded(f.theme);

      let rt = this.actors.get(f.key);
      const cacheKey = this.modelCacheKey(f.theme);
      const glbReadyNow = this.glbTemplates.has(cacheKey);

      if (!rt || rt.theme !== f.theme || (!rt.usingGlb && glbReadyNow)) {
        const keepYaw = rt?.yaw ?? f.targetYaw;
        if (rt) this.parentGroup.remove(rt.anchor);
        rt = this.createActorRuntime(f.theme, keepYaw, Boolean(f.isLocal));
        this.actors.set(f.key, rt);
      }

      // 世界空间位置（地图中心原点：X 向右，Y 向上，Z 随 my 递增确保前排角色/遮挡体严格覆盖后排）
      const wx = f.mx - this.baseMapW * 0.5;
      const wy = this.baseMapH * 0.5 - f.my + f.flightLiftPx;
      const wz = f.my * 0.5 + (f.flightLiftPx > 0 ? 140 : 0);

      const scale = Math.max(12, f.heightPx) / RIG_MODEL_HEIGHT;
      rt.anchor.scale.setScalar(scale);
      rt.anchor.position.set(wx, wy, wz);
      rt.anchor.visible = f.inView;

      // 性能红线：视野外实体直接跳过骨骼动画更新
      if (!f.inView) continue;

      if (Number.isFinite(rt.lastMx) && dt > 0.0005) {
        const instSpeed = Math.hypot(f.mx - rt.lastMx, f.my - rt.lastMy) / dt;
        if (instSpeed < 900) {
          rt.smoothMapSpeed += (instSpeed - rt.smoothMapSpeed) * Math.min(1, dt * 14);
        }
      }
      rt.lastMx = f.mx;
      rt.lastMy = f.my;

      // 360° 最短弧平滑转向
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
              nextAct.reset().setEffectiveWeight(1).play();
              if (prevAct) {
                prevAct.crossFadeTo(nextAct, 0.14, true);
              }
            } else if (mapped === 'idle' && prevAct && !rt.actions.idle) {
              // 兜底：若模型缺少独立 idle 动作，停步时平滑归零权重避免定格在夸张跨步
              prevAct.fadeOut(0.16);
            }
            rt.currentGlbAction = mapped;
          }
          if (mapped === 'walk' && rt.actions.walk) {
            const clipDur = rt.actions.walk.getClip().duration;
            rt.actions.walk.timeScale = computeWalkTimeScale(rt.smoothMapSpeed, f.heightPx, clipDur);
          }
          rt.mixer.update(dt);
          if (rt.attachedSwordGlow) {
            rt.attachedSwordGlow.opacity = f.action === 'attack' ? 0.88 : 0.14;
          }
          rt.ribbons?.update(timeSec, rt.smoothMapSpeed / Math.max(40, f.heightPx * 1.4));
          rt.modelRoot.position.y = 0;
          rt.modelRoot.rotation.x = 0;
          rt.modelRoot.rotation.z = 0;
        } else {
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
          // 步频随真实地图移速动态同步，彻底消除脚底滑步
          const pace = Math.max(1.15, Math.min(2.4, rt.smoothMapSpeed / Math.max(40, f.heightPx * 1.08)));
          rt.walkPhase = (rt.walkPhase + dt * pace) % 1;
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

      // 定向斜影随御剑升空留在地面并缩小淡化
      const liftRatio = f.flightLiftPx > 2 ? 0.62 : 1.0;
      rt.directionalShadow.scale.setScalar(liftRatio);
      rt.directionalShadow.position.y = f.flightLiftPx > 2 ? -(f.flightLiftPx / scale) + 0.02 : 0.02;
      (rt.directionalShadow.material as THREE.MeshBasicMaterial).opacity = f.flightLiftPx > 2 ? 0.42 : 0.92;

      rt.ringMesh.position.y = f.flightLiftPx > 2 ? -(f.flightLiftPx / scale) + 0.03 : 0.03;

      if (rt.orbitSwords) {
        rt.orbitSwords.rotation.y = timeSec * 1.65;
      }
    }

    for (const [key, rt] of this.actors.entries()) {
      if (!alive.has(key)) {
        this.parentGroup.remove(rt.anchor);
        this.actors.delete(key);
      }
    }
  }

  destroy(): void {
    this.disposed = true;
    for (const rt of this.actors.values()) {
      this.parentGroup.remove(rt.anchor);
    }
    this.actors.clear();
    this.glbTemplates.clear();
    this.shadowTex.dispose();
    this.shadowGeo.dispose();
    this.ringGeo.dispose();
    Object.values(this.ringTextures).forEach((t) => t.dispose());
  }
}
