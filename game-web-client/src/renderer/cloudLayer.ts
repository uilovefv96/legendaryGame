import { type Container, Graphics, Sprite, type Texture } from 'pixi.js';

interface SkyBird {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  wingPhase: number;
}

/**
 * 真实水墨云海贴图视差与飞鸟层（对标视频 2 穿云御剑）。
 *
 * <p>使用纯黑底柔和水墨云雾贴图（cloud-mist.jpg）配合 WebGL screen 混合模式，
 * 双层反向缓慢滚动；平时仅在边缘留极淡远雾，触发「御剑凌空」时云海翻涌掠过镜头，
 * 搭配水墨飞鸟剪影营造穿云破雾的纵深电影感。</p>
 */
export class CloudParallaxLayer {
  private readonly mistA: Sprite;
  private readonly mistB: Sprite;
  private readonly birdFx = new Graphics();
  private readonly birds: SkyBird[];
  private flightBlend = 0;
  private scrollA = 0;
  private scrollB = 0;

  constructor(stage: Container, cloudTex: Texture) {
    this.mistA = new Sprite(cloudTex);
    this.mistA.blendMode = 'screen';
    this.mistA.alpha = 0;

    this.mistB = new Sprite(cloudTex);
    this.mistB.blendMode = 'screen';
    this.mistB.alpha = 0;

    stage.addChild(this.mistA, this.mistB, this.birdFx);

    this.birds = Array.from({ length: 6 }, () => ({
      x: Math.random() * 1920,
      y: 80 + Math.random() * 440,
      vx: 82 + Math.random() * 64,
      vy: -16 + Math.random() * 26,
      size: 6.5 + Math.random() * 4.5,
      wingPhase: Math.random() * Math.PI * 2,
    }));
  }

  getFlightBlend(): number {
    return this.flightBlend;
  }

  update(dt: number, timeSec: number, vw: number, vh: number, isFlying: boolean): void {
    const target = isFlying ? 1 : 0;
    this.flightBlend += (target - this.flightBlend) * Math.min(1, dt * 2.6);

    // 1. 双层真实水墨云海贴图视差滚动（WebGL screen 混合，零几何色块感）
    const speedA = 18 + this.flightBlend * 85;
    const speedB = 12 + this.flightBlend * 54;
    this.scrollA = (this.scrollA + speedA * dt) % Math.max(1, vw * 0.45);
    this.scrollB = (this.scrollB + speedB * dt) % Math.max(1, vw * 0.45);

    const wA = vw * 1.48;
    const hA = vh * 1.22;
    this.mistA.width = wA;
    this.mistA.height = hA;
    this.mistA.x = -this.scrollA;
    this.mistA.y = -vh * 0.1 + Math.sin(timeSec * 0.4) * 14;
    this.mistA.alpha = 0.14 + this.flightBlend * 0.62;

    const wB = vw * 1.56;
    const hB = vh * 1.28;
    this.mistB.width = wB;
    this.mistB.height = hB;
    this.mistB.x = -(vw * 0.45 - this.scrollB);
    this.mistB.y = -vh * 0.14 + Math.cos(timeSec * 0.35) * 18;
    this.mistB.alpha = 0.08 + this.flightBlend * 0.44;

    // 2. 水墨飞鸟（平时 2 只远景掠过，御剑穿云时 6 只伴飞）
    const g = this.birdFx;
    g.clear();
    const activeBirdCount = isFlying || this.flightBlend > 0.18 ? this.birds.length : 2;
    for (let i = 0; i < activeBirdCount; i++) {
      const b = this.birds[i];
      b.x += b.vx * dt * (1 + this.flightBlend * 0.75);
      b.y += b.vy * dt;
      if (b.x > vw + 60) {
        b.x = -50;
        b.y = 70 + Math.random() * (vh * 0.56);
      }
      if (b.y < 30 || b.y > vh * 0.75) {
        b.vy = -b.vy;
      }

      const flap = Math.sin(timeSec * 10 + b.wingPhase) * b.size * 0.72;
      const alpha = 0.5 + this.flightBlend * 0.36;
      g.moveTo(b.x - b.size, b.y + flap)
        .quadraticCurveTo(b.x - b.size * 0.3, b.y - b.size * 0.5, b.x, b.y)
        .quadraticCurveTo(b.x + b.size * 0.3, b.y - b.size * 0.5, b.x + b.size, b.y + flap)
        .stroke({ color: 0x12171e, width: 1.8, alpha });
    }
  }
}
