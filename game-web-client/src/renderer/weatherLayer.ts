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
 * 屏幕空间天气与氛围层：雪花粒子、初晴光束、滤镜冷暖切换、受击/击杀闪白与电影暗角。
 */
export class WeatherLayer {
  private readonly weatherFilter = new ColorMatrixFilter();
  private readonly screenFx = new Graphics();
  private readonly snowflakes: Snowflake[];
  private snowFactor: number;

  constructor(stage: Container, worldRoot: Container, initialWeather: WeatherMode) {
    worldRoot.filters = [this.weatherFilter];
    stage.addChild(this.screenFx);
    this.snowFactor = initialWeather === 'snow' ? 1 : 0;
    this.snowflakes = Array.from({ length: 145 }, () => ({
      x: Math.random() * 1920,
      y: Math.random() * 1080,
      radius: 1.1 + Math.random() * 2.4,
      vy: 34 + Math.random() * 68,
      vx: -18 - Math.random() * 24,
      driftPhase: Math.random() * Math.PI * 2,
      alpha: 0.35 + Math.random() * 0.55,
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

    this.weatherFilter.reset();
    const warm = 1 - this.snowFactor;
    this.weatherFilter.matrix = [
      0.92 + warm * 0.16, 0.02 * warm, 0, 0, warm * 0.03,
      0.01 * warm, 0.96 + warm * 0.08, 0, 0, warm * 0.015,
      0, 0.02 * this.snowFactor, 1.03 - warm * 0.14, 0, this.snowFactor * 0.025,
      0, 0, 0, 1, 0,
    ];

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
      fx.poly([vw * 0.62, 0, vw, 0, vw * 0.72, vh, vw * 0.34, vh]).fill({
        color: 0xffe4a8,
        alpha: warm * 0.06,
      });
    }

    if (flashAlpha > 0.01) {
      fx.rect(0, 0, vw, vh).fill({ color: 0xe6fff7, alpha: flashAlpha });
    }

    fx.rect(0, 0, vw, 34).fill({ color: 0x0a0d12, alpha: 0.36 });
    fx.rect(0, vh - 46, vw, 46).fill({ color: 0x0a0d12, alpha: 0.52 });
  }
}
