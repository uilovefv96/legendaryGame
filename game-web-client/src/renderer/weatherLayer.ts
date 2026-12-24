import { ColorMatrixFilter, type Container, Graphics } from 'pixi.js';

export type WeatherMode = 'snow' | 'clearing';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  vy: number;
  vx: number;
  driftPhase: number;
  alpha: number;
}

/**
 * 对应 world-wuxia-dark.jpg 地图中 6 处真实火盆与石灯笼的归一化坐标，
 * 用于叠加 WebGL additive 暖橘呼吸点光源，拉出电影级明暗对比。
 */
const BRAZIER_LIGHTS: Array<{ u: number; v: number; radius: number; phase: number }> = [
  { u: 0.215, v: 0.135, radius: 92, phase: 0.2 },
  { u: 0.48, v: 0.225, radius: 108, phase: 1.4 },
  { u: 0.54, v: 0.405, radius: 112, phase: 2.3 },
  { u: 0.692, v: 0.492, radius: 118, phase: 3.1 },
  { u: 0.365, v: 0.605, radius: 96, phase: 4.0 },
  { u: 0.212, v: 0.945, radius: 104, phase: 5.2 },
];

/**
 * 电影级光影与气候氛围层：
 * 1. 世界空间火盆/灯笼动态呼吸暖光（additive 混合）
 * 2. 暗调青灰雪景 ↔ 雪后初晴暖光滤镜平滑过渡
 * 3. 细密飘雪、斜阳体积光、受击闪白与电影四周暗角
 */
export class WeatherLayer {
  private readonly weatherFilter = new ColorMatrixFilter();
  private readonly lightFx = new Graphics();
  private readonly screenFx = new Graphics();
  private readonly snowflakes: Snowflake[];
  private readonly baseMapW: number;
  private readonly baseMapH: number;
  private snowFactor: number;

  constructor(
    stage: Container,
    worldRoot: Container,
    baseMapW: number,
    baseMapH: number,
    initialWeather: WeatherMode
  ) {
    this.baseMapW = baseMapW;
    this.baseMapH = baseMapH;
    worldRoot.filters = [this.weatherFilter];
    this.lightFx.blendMode = 'add';
    worldRoot.addChild(this.lightFx);
    stage.addChild(this.screenFx);

    this.snowFactor = initialWeather === 'snow' ? 1 : 0;
    this.snowflakes = Array.from({ length: 165 }, () => ({
      x: Math.random() * 1920,
      y: Math.random() * 1080,
      radius: 0.9 + Math.random() * 2.0,
      vy: 36 + Math.random() * 72,
      vx: -20 - Math.random() * 26,
      driftPhase: Math.random() * Math.PI * 2,
      alpha: 0.28 + Math.random() * 0.52,
    }));
  }

  getSnowFactor(): number {
    return this.snowFactor;
  }

  update(
    dt: number,
    timeSec: number,
    vw: number,
    vh: number,
    weather: WeatherMode,
    flashAlpha: number
  ): void {
    const targetSnow = weather === 'snow' ? 1 : 0;
    this.snowFactor += (targetSnow - this.snowFactor) * Math.min(1, dt * 1.4);

    // 压低环境亮度强化暗调电影质感（雪景偏清冷青灰，初晴偏暖金对比）
    this.weatherFilter.reset();
    const warm = 1 - this.snowFactor;
    this.weatherFilter.matrix = [
      0.86 + warm * 0.16, 0.02 * warm, 0, 0, warm * 0.018,
      0.01 * warm, 0.89 + warm * 0.09, 0, 0, warm * 0.01,
      0, 0.02 * this.snowFactor, 0.96 - warm * 0.12, 0, this.snowFactor * 0.015,
      0, 0, 0, 1, 0,
    ];

    // 1. 世界空间火盆/灯笼呼吸暖橘点光源
    const lf = this.lightFx;
    lf.clear();
    for (const light of BRAZIER_LIGHTS) {
      const lx = this.baseMapW * light.u;
      const ly = this.baseMapH * light.v;
      const flicker = 0.86 + Math.sin(timeSec * 6.5 + light.phase) * 0.14;
      const r = light.radius * flicker;
      lf.circle(lx, ly, r).fill({ color: 0xff8b2e, alpha: 0.09 * flicker });
      lf.circle(lx, ly, r * 0.48).fill({ color: 0xffc864, alpha: 0.14 * flicker });
      lf.circle(lx, ly, r * 0.16).fill({ color: 0xfff3c4, alpha: 0.22 * flicker });
    }

    // 2. 屏幕空间细密飘雪、斜阳与电影暗角
    const fx = this.screenFx;
    fx.clear();

    if (this.snowFactor > 0.04) {
      for (const flake of this.snowflakes) {
        flake.y += flake.vy * dt * (0.4 + 0.6 * this.snowFactor);
        flake.x += (flake.vx + Math.sin(timeSec * 1.4 + flake.driftPhase) * 14) * dt;
        if (flake.y > vh + 10) {
          flake.y = -10;
          flake.x = Math.random() * (vw + 140);
        }
        if (flake.x < -10) flake.x = vw + 10;
        fx.circle(flake.x, flake.y, flake.radius).fill({
          color: 0xf4f8ff,
          alpha: flake.alpha * this.snowFactor,
        });
      }
    }

    if (warm > 0.05) {
      fx.poly([vw * 0.64, 0, vw, 0, vw * 0.72, vh, vw * 0.36, vh]).fill({
        color: 0xffe4a8,
        alpha: warm * 0.055,
      });
    }

    if (flashAlpha > 0.01) {
      fx.rect(0, 0, vw, vh).fill({ color: 0xe6fff7, alpha: flashAlpha });
    }

    // 上下轻电影暗角（更贴近视频 2 压暗四周的聚光感）
    fx.rect(0, 0, vw, 38).fill({ color: 0x05070a, alpha: 0.42 });
    fx.rect(0, vh - 70, vw, 70).fill({ color: 0x05070a, alpha: 0.56 });
  }
}
