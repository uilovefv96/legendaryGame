import { ColorMatrixFilter, type Container, Graphics } from 'pixi.js';
import type { ZoneAmbientTone, ZoneConfig } from '../data/gameData';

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

interface ParsedZoneLight {
  u: number;
  v: number;
  radius: number;
  phase: number;
  color: number;
}

function parseHex(raw: string, fallback: number): number {
  const n = Number.parseInt(raw, 16);
  return Number.isNaN(n) ? fallback : n;
}

/**
 * 电影级光影与气候氛围层：
 * 1. 按区域配置渲染世界空间呼吸点光源（雪镇火盆暖光 / 寒林孤灯 / 剑冢冰蓝符文）
 * 2. 暗调青灰雪景 ↔ 雪后初晴暖光滤镜平滑过渡，并叠合区域氛围色偏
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
  private lights: ParsedZoneLight[] = [];
  private ambientTone: ZoneAmbientTone = 'town';

  constructor(
    stage: Container,
    worldRoot: Container,
    baseMapW: number,
    baseMapH: number,
    initialWeather: WeatherMode,
    initialZone: ZoneConfig
  ) {
    this.baseMapW = baseMapW;
    this.baseMapH = baseMapH;
    worldRoot.filters = [this.weatherFilter];
    this.lightFx.blendMode = 'add';
    worldRoot.addChild(this.lightFx);
    stage.addChild(this.screenFx);

    this.setZone(initialZone);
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

  setZone(zone: ZoneConfig): void {
    this.ambientTone = zone.ambientTone;
    this.lights = zone.lights.map((l) => ({
      u: l.u,
      v: l.v,
      radius: l.radius,
      phase: l.phase,
      color: parseHex(l.color, 0xff8b2e),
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

    // 压低环境亮度强化暗调电影质感，并按区域微调冷暖色偏
    this.weatherFilter.reset();
    const warm = 1 - this.snowFactor;
    const toneR = this.ambientTone === 'tomb' ? 0.8 : this.ambientTone === 'forest' ? 0.84 : 0.88;
    const toneG = this.ambientTone === 'tomb' ? 0.9 : this.ambientTone === 'forest' ? 0.9 : 0.91;
    const toneB = this.ambientTone === 'tomb' ? 1.06 : this.ambientTone === 'forest' ? 0.98 : 0.96;
    this.weatherFilter.matrix = [
      toneR + warm * 0.14, 0.02 * warm, 0, 0, warm * 0.016,
      0.01 * warm, toneG + warm * 0.08, 0, 0, warm * 0.008,
      0, 0.02 * this.snowFactor, toneB - warm * 0.1, 0, this.snowFactor * 0.015,
      0, 0, 0, 1, 0,
    ];

    // 1. 世界空间区域呼吸点光源
    const lf = this.lightFx;
    lf.clear();
    for (const light of this.lights) {
      const lx = this.baseMapW * light.u;
      const ly = this.baseMapH * light.v;
      const flicker = 0.86 + Math.sin(timeSec * 6.2 + light.phase) * 0.14;
      const r = light.radius * flicker;
      lf.circle(lx, ly, r).fill({ color: light.color, alpha: 0.095 * flicker });
      lf.circle(lx, ly, r * 0.48).fill({ color: light.color, alpha: 0.14 * flicker });
      lf.circle(lx, ly, r * 0.16).fill({ color: 0xf4fbff, alpha: 0.2 * flicker });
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
          color: this.ambientTone === 'tomb' ? 0xcff2ff : 0xf4f8ff,
          alpha: flake.alpha * this.snowFactor,
        });
      }
    }

    if (warm > 0.05 && this.ambientTone !== 'tomb') {
      fx.poly([vw * 0.64, 0, vw, 0, vw * 0.72, vh, vw * 0.36, vh]).fill({
        color: 0xffe4a8,
        alpha: warm * 0.055,
      });
    }

    if (flashAlpha > 0.01) {
      fx.rect(0, 0, vw, vh).fill({ color: 0xe6fff7, alpha: flashAlpha });
    }

    // 上下轻电影暗角
    fx.rect(0, 0, vw, 38).fill({ color: 0x05070a, alpha: 0.42 });
    fx.rect(0, vh - 70, vw, 70).fill({ color: 0x05070a, alpha: 0.56 });
  }
}
