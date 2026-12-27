export type WindQualityMode = 'off' | 'reduced' | 'full';

export interface WindFieldConfig {
  /** 是否启用风场（false 时返回零摆动，根部与挂点保持完全静止）。 */
  enabled: boolean;
  /** 基础风向角（弧度，0 为向东 +X，Math.PI/2 为向南 +Y）。 */
  directionRad: number;
  /** 基础风力强度（0 ~ 1）。 */
  strength: number;
  /** 行波阵风波长（大世界逻辑像素），决定相邻叶簇/酒旗的相位差。 */
  wavelengthPx: number;
  /** 行波阵风传播速度（波长/秒），保证阵风沿风向推进。 */
  waveSpeed: number;
  /** 画质降档模式：off 关闭、reduced 降频减组、full 全分组连续行波。 */
  quality: WindQualityMode;
}

export interface LocalWindZone {
  id: string;
  x: number;
  y: number;
  radiusPx: number;
  intensity: number;
}

export interface WindSample {
  /** 沿世界 X/Y 方向的风力分量（供角色侧驱动衣摆、发束、剑穗，无需地图存骨名）。 */
  fx: number;
  fy: number;
  /** 0 ~ 1 归一化阵风包络（波峰靠近 1，波谷靠近 0）。 */
  gust: number;
  /** 带符号摆动量（-1 ~ 1），直接用于叶簇角度或旗面位移。 */
  sway: number;
  /** 当前生效风力强度。 */
  effectiveStrength: number;
}

export const DEFAULT_WIND_CONFIG: WindFieldConfig = {
  enabled: true,
  directionRad: 0.35, // 东南偏东微风
  strength: 0.72,
  wavelengthPx: 620,
  waveSpeed: 0.55,
  quality: 'full',
};

/**
 * 共享行波风场采样函数（地图植被/酒旗与角色侧衣摆/发束/剑穗共用同一事实源）：
 * - 阵风严格按世界坐标沿风向传播（迎风侧先于背风侧到达波峰），跨块或移动镜头绝不重置；
 * - 降档至 reduced 时自动量化采样频率降低开销，off 或 disabled 时精确归零保持根部稳定。
 */
export function sampleWindField(
  wx: number,
  wy: number,
  worldTimeSec: number,
  config: WindFieldConfig,
  localZones: ReadonlyArray<LocalWindZone> = [],
  groupPhaseOffset = 0,
  swayWeight = 1
): WindSample {
  if (!config.enabled || config.quality === 'off' || config.strength <= 0.001 || swayWeight <= 0) {
    return { fx: 0, fy: 0, gust: 0, sway: 0, effectiveStrength: 0 };
  }

  // reduced 降档模式将时间量化到 12Hz，降低逐帧抖动与开销
  const t = config.quality === 'reduced' ? Math.floor(worldTimeSec * 12) / 12 : worldTimeSec;

  const dirX = Math.cos(config.directionRad);
  const dirY = Math.sin(config.directionRad);

  // 沿风向投影坐标：proj 越小越靠近迎风侧，行波相位 phase = proj / wavelength - t * speed
  const proj = wx * dirX + wy * dirY;
  const wavelength = Math.max(80, config.wavelengthPx);
  const wavePhase = (proj / wavelength - t * config.waveSpeed) * Math.PI * 2;

  // 主阵风行波 + 次级微风扰动（叶簇分组通过 groupPhaseOffset 错开相位，避免机械齐步摆）
  const gustWave = 0.5 + 0.5 * Math.sin(wavePhase);
  const gust = 0.25 + 0.75 * gustWave * gustWave;
  const flutter = Math.sin(wavePhase * 2.15 + groupPhaseOffset) * 0.65 + Math.sin(t * 3.1 + groupPhaseOffset * 1.7) * 0.35;

  // 叠加局部风区增强（平滑平方衰减，跨出风区无跳变）
  let localBoost = 0;
  for (const zone of localZones) {
    const dist = Math.hypot(wx - zone.x, wy - zone.y);
    if (dist < zone.radiusPx) {
      const f = 1 - dist / zone.radiusPx;
      localBoost += f * f * zone.intensity * 0.55;
    }
  }

  const effectiveStrength = Math.min(1.35, config.strength + localBoost) * swayWeight;
  const sway = Math.max(-1, Math.min(1, (gust * 0.62 + flutter * 0.38) * effectiveStrength));
  const fx = dirX * sway;
  const fy = dirY * sway;

  return { fx, fy, gust, sway, effectiveStrength };
}
