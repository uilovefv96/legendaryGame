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
 * 三层真实水墨云海贴图视差与飞鸟层（深度复刻视频 2 穿云御剑名场面）。
 *
 * <p>使用纯黑底水墨云雾贴图（cloud-mist.jpg）配合 WebGL screen 混合模式：
 * - 平时：画幅边缘轻柔远雾流动，不遮挡雪镇主体；
 * - 御剑穿云（按 4）：三层不同速度与尺度的浓厚云海从镜头前景翻涌掠过，
 *   配合镜头拉远与 7 只水墨飞鸟伴飞，呈现御剑穿破云层的电影级纵深感。</p>
 */
export class CloudParallaxLayer {
  private readonly mistA: Sprite;
  private readonly mistB: Sprite;
  private readonly mistC: Sprite;
  private readonly birdFx = new Graphics();
  private readonly birds: SkyBird[];
  private flightBlend = 0;
  private scrollA = 0;
  private scrollB = 0;
  private scrollC = 0;

  constructor(stage: Container, cloudTex: Texture) {
    this.mistA = new Sprite(cloudTex);
    this.mistA.blendMode = 'screen';
    this.mistA.alpha = 0;

    this.mistB = new Sprite(cloudTex);
    this.mistB.blendMode = 'screen';
    this.mistB.alpha = 0;

    this.mistC = new Sprite(cloudTex);
    this.mistC.blendMode = 'screen';
    this.mistC.alpha = 0;

    stage.addChild(this.mistA, this.mistB, this.mistC, this.birdFx);

    this.birds = Array.from({ length: 7 }, () => ({
      x: Math.random() * 1920,
      y: 70 + Math.random() * 480,
      vx: 88 + Math.random() * 68,
      vy: -18 + Math.random() * 28,
      size: 6.5 + Math.random() * 4.5,
      wingPhase: Math.random() * Math.PI * 2,
    }));
  }

  getFlightBlend(): number {
    return this.flightBlend;
  }

  update(dt: number, timeSec: number, vw: number, vh: number, isFlying: boolean): void {
    const target = isFlying ? 1 : 0;
    this.flightBlend += (target - this.flightBlend) * Math.min(1, dt * 3.2);

    // 三层水墨云海反向视差滚动（御剑穿云时浓厚翻涌，还原视频 2 穿云质感）
    const speedA = 20 + this.flightBlend * 110;
    const speedB = 14 + this.flightBlend * 76;
    const speedC = 28 + this.flightBlend * 148;

    this.scrollA = (this.scrollA + speedA * dt) % Math.max(1, vw * 0.55);
    this.scrollB = (this.scrollB + speedB * dt) % Math.max(1, vw * 0.55);
    this.scrollC = (this.scrollC + speedC * dt) % Math.max(1, vw * 0.65);

    this.mistA.width = vw * 1.62;
    this.mistA.height = vh * 1.28;
    this.mistA.x = -this.scrollA;
    this.mistA.y = -vh * 0.14 + Math.sin(timeSec * 0.45) * 16;
    this.mistA.alpha = 0.22 + this.flightBlend * 0.68;

    this.mistB.width = vw * 1.72;
    this.mistB.height = vh * 1.34;
    this.mistB.x = -(vw * 0.55 - this.scrollB);
    this.mistB.y = -vh * 0.17 + Math.cos(timeSec * 0.38) * 20;
    this.mistB.alpha = 0.12 + this.flightBlend * 0.56;

    // 第三层：仅在御剑穿云时掠过的前景高速薄云
    this.mistC.width = vw * 1.85;
    this.mistC.height = vh * 1.4;
    this.mistC.x = -this.scrollC;
    this.mistC.y = -vh * 0.2 + Math.sin(timeSec * 0.8) * 26;
    this.mistC.alpha = this.flightBlend * 0.46;

    const g = this.birdFx;
    g.clear();
    const activeBirdCount = isFlying || this.flightBlend > 0.18 ? this.birds.length : 2;
    for (let i = 0; i < activeBirdCount; i++) {
      const b = this.birds[i];
      b.x += b.vx * dt * (1 + this.flightBlend * 0.85);
      b.y += b.vy * dt;
      if (b.x > vw + 60) {
        b.x = -50;
        b.y = 70 + Math.random() * (vh * 0.56);
      }
      if (b.y < 30 || b.y > vh * 0.75) {
        b.vy = -b.vy;
      }

      const flap = Math.sin(timeSec * 10.5 + b.wingPhase) * b.size * 0.74;
      const alpha = 0.52 + this.flightBlend * 0.38;
      g.moveTo(b.x - b.size, b.y + flap)
        .quadraticCurveTo(b.x - b.size * 0.3, b.y - b.size * 0.5, b.x, b.y)
        .quadraticCurveTo(b.x + b.size * 0.3, b.y - b.size * 0.5, b.x + b.size, b.y + flap)
        .stroke({ color: 0x10151c, width: 1.9, alpha });
    }
  }
}
