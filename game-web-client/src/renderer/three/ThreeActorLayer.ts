import * as THREE from 'three';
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
  rig: WuxiaRig;
  theme: ActorRigTheme;
  yaw: number;
  walkPhase: number;
  idlePhase: number;
}

const RIG_MODEL_HEIGHT = 1.85;

/**
 * 透明 3D 骨骼角色叠加层（Three.js 锁 2.5D 斜视角正交相机）。
 *
 * <p>采用与屏幕像素 1:1 对应的正交相机，直接读取 PixiJS 舞台同步下来的脚底屏幕像素坐标、
 * 缩放倍率与起飞高度，保证与 2.5D 地图、红圈预警、飘雪和滚轮缩放严丝合缝、零错位。</p>
 */
export class ThreeActorLayer {
  public readonly domElement: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly actors = new Map<string, ActorRuntime>();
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
    this.scene.add(new THREE.AmbientLight(0x88a4be, 1.4));
    const keyLight = new THREE.DirectionalLight(0xffe4be, 1.7);
    keyLight.position.set(300, 600, 500);
    this.scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x5ee8ff, 0.95);
    rimLight.position.set(-400, 320, -300);
    this.scene.add(rimLight);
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
      if (!rt || rt.theme !== f.theme) {
        if (rt) this.scene.remove(rt.anchor);
        const anchor = new THREE.Group();
        // 固定 30° 经典 2.5D 俯角，既能清晰看到双腿迈步又不压扁身形
        anchor.rotation.x = 0.52;
        const rig = createWuxiaRig(f.theme);
        anchor.add(rig.root);
        this.scene.add(anchor);
        rt = {
          anchor,
          rig,
          theme: f.theme,
          yaw: f.targetYaw,
          walkPhase: Math.random(),
          idlePhase: Math.random(),
        };
        this.actors.set(f.key, rt);
      }

      // 360° 丝滑最短弧转向插值
      const diff = Math.atan2(Math.sin(f.targetYaw - rt.yaw), Math.cos(f.targetYaw - rt.yaw));
      rt.yaw += diff * Math.min(1, dt * 12);
      rt.rig.root.rotation.y = rt.yaw;

      // 推进动画相位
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

      // 1:1 映射到屏幕像素坐标 + 按屏幕 Y 轴深度排序（前景遮挡后景）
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
    this.actors.clear();
    this.renderer.dispose();
    this.domElement.remove();
  }
}

/** 将等距地图上的位移向量 (dxMap, dyMap) 转换为 3D 角色朝向角 yaw（0=朝下正面，+PI/2=朝右，PI=朝上背面）。 */
export function mapVelocityToYaw(dxMap: number, dyMap: number, fallbackYaw: number): number {
  if (Math.hypot(dxMap, dyMap) < 0.001) return fallbackYaw;
  return Math.atan2(dxMap, dyMap);
}
