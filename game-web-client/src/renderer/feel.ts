/**
 * 联机 ARPG 纯表现层打击感控制器（GameFeelController）。
 *
 * <p>权威与网络隔离红线：
 * 顿帧（Hitstop）与击杀微慢动作仅影响渲染动画与特效的 {@code scaledDt}，
 * 绝不暂停 WebSocket 收包、心跳定时器或服务端权威快照更新。</p>
 */

export type FeelTier = 'small' | 'medium' | 'large' | 'kill';

export interface FeelStepResult {
  /** 经视觉顿帧与慢动作缩放后的表现层步长（秒），网络与逻辑严禁使用此值。 */
  scaledDt: number;
  /** 相机 X 轴震屏偏移（像素）。 */
  offsetX: number;
  /** 相机 Y 轴震屏偏移（像素）。 */
  offsetY: number;
  /** 镜头微缩放增量（0 ~ 0.06）。 */
  zoomBoost: number;
  /** 屏幕瞬间高光闪白透明度（0 ~ 0.35）。 */
  flashAlpha: number;
}

export class GameFeelController {
  private hitstopRemaining = 0;
  private slowMoRemaining = 0;
  private slowMoScale = 1;
  private trauma = 0;
  private shakeClock = 0;
  private flashAlpha = 0;
  private zoomBoost = 0;
  private nowSec = 0;
  private lastShakeSec = -10;

  public shakeStrength = 0.9;
  public maxShakePx = 11;

  reset(): void {
    this.hitstopRemaining = 0;
    this.slowMoRemaining = 0;
    this.slowMoScale = 1;
    this.trauma = 0;
    this.shakeClock = 0;
    this.flashAlpha = 0;
    this.zoomBoost = 0;
    this.nowSec = 0;
    this.lastShakeSec = -10;
  }

  /** 按受击/击杀等级触发复合打击感（震屏 + 视觉顿帧 + 微缩放 + 闪白）。 */
  trigger(tier: FeelTier): void {
    const throttled = this.nowSec - this.lastShakeSec < 0.16;

    if (tier === 'small') {
      if (!throttled) {
        this.addTrauma(0.18);
        this.lastShakeSec = this.nowSec;
      }
      return;
    }

    if (tier === 'medium') {
      if (!throttled) {
        this.addTrauma(0.36);
        this.lastShakeSec = this.nowSec;
      }
      this.addHitStop(0.036);
      this.zoomBoost = Math.max(this.zoomBoost, 0.012);
      return;
    }

    if (tier === 'large') {
      this.addTrauma(throttled ? 0.3 : 0.56);
      this.lastShakeSec = this.nowSec;
      this.addHitStop(0.06);
      this.zoomBoost = Math.max(this.zoomBoost, 0.024);
      this.flashAlpha = Math.max(this.flashAlpha, 0.14);
      return;
    }

    // kill：破敌强反馈（短顿帧 + 短暂微慢动作 + 镜头微推）
    this.addTrauma(0.75);
    this.lastShakeSec = this.nowSec;
    this.addHitStop(0.075);
    this.slowMoRemaining = Math.max(this.slowMoRemaining, 0.28);
    this.slowMoScale = 0.35;
    this.zoomBoost = Math.max(this.zoomBoost, 0.04);
    this.flashAlpha = Math.max(this.flashAlpha, 0.22);
  }

  /** 以真实帧间隔（秒）推进控制器，返回本帧表现层缩放步长与镜头偏移。 */
  step(rawDt: number): FeelStepResult {
    const dt = Math.max(0, Math.min(0.05, rawDt));
    this.nowSec += dt;

    let scaledDt = dt;
    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining = Math.max(0, this.hitstopRemaining - dt);
      scaledDt = 0;
    } else if (this.slowMoRemaining > 0) {
      this.slowMoRemaining = Math.max(0, this.slowMoRemaining - dt);
      scaledDt = dt * this.slowMoScale;
      if (this.slowMoRemaining === 0) {
        this.slowMoScale = 1;
      }
    }

    // Trauma 平方衰减震屏：即使在顿帧中也会平滑衰减并必定归零
    let offsetX = 0;
    let offsetY = 0;
    if (this.trauma > 0.001) {
      this.shakeClock += dt * 48;
      const intensity = this.trauma * this.trauma * this.maxShakePx * this.shakeStrength;
      offsetX = Math.sin(this.shakeClock * 1.37) * intensity;
      offsetY = Math.cos(this.shakeClock * 1.93) * intensity * 0.72;
      this.trauma = Math.max(0, this.trauma - dt * 2.1);
    } else {
      this.trauma = 0;
    }

    this.zoomBoost = Math.max(0, this.zoomBoost - dt * 0.12);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 0.9);

    return {
      scaledDt,
      offsetX,
      offsetY,
      zoomBoost: this.zoomBoost,
      flashAlpha: this.flashAlpha,
    };
  }

  private addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  private addHitStop(durationSec: number): void {
    this.hitstopRemaining = Math.max(this.hitstopRemaining, durationSec);
  }
}
