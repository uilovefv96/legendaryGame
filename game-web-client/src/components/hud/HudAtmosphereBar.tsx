import type { HudEventBus } from './hudEventBus';
import type { HudTimeOfDay, HudWeatherMode } from './hudTypes';

export interface HudAtmosphereBarProps {
  timeOfDay: HudTimeOfDay;
  weatherMode: HudWeatherMode;
  /** 积雪覆盖度 0 ~ 1 */
  snowAmount: number;
  onTimeOfDayChange?: (timeOfDay: HudTimeOfDay) => void;
  onWeatherChange?: (weatherMode: HudWeatherMode, snowAmount: number) => void;
  eventBus?: HudEventBus;
  className?: string;
}

const TIME_OF_DAY_OPTIONS: ReadonlyArray<{
  id: HudTimeOfDay;
  shortLabel: string;
  ariaLabel: string;
  testId: string;
}> = [
  { id: 'day', shortLabel: '昼', ariaLabel: '氛围时辰：白昼', testId: 'wh-atmo-tod-day' },
  { id: 'dusk', shortLabel: '暮', ariaLabel: '氛围时辰：暮色', testId: 'wh-atmo-tod-dusk' },
  { id: 'night', shortLabel: '夜', ariaLabel: '氛围时辰：夜灯', testId: 'wh-atmo-tod-night' },
];

const WEATHER_OPTIONS: ReadonlyArray<{
  id: HudWeatherMode;
  shortLabel: string;
  ariaLabel: string;
  testId: string;
}> = [
  { id: 'clear', shortLabel: '晴', ariaLabel: '天气：晴朗', testId: 'wh-atmo-weather-clear' },
  { id: 'snowing', shortLabel: '雪', ariaLabel: '天气：落雪', testId: 'wh-atmo-weather-snowing' },
  { id: 'melting', shortLabel: '融', ariaLabel: '天气：融雪', testId: 'wh-atmo-weather-melting' },
];

/** 将积雪数值安全钳位到 [0, 1]。 */
export function clampSnowAmount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * 左上角紧凑古风晴雪与昼夜氛围控制条（锚位：top 96px, left 16px, z-index 32）：
 * - 独立于联调抽屉，直接面向实景演示提供白昼/暮色/夜灯与晴/雪/融雪及 0~100% 雪量微调；
 * - 时辰按钮采用「氛围时辰：白昼/暮色/夜灯」唯一可访问名称，避免与联调抽屉同名冲突。
 */
export function HudAtmosphereBar({
  timeOfDay,
  weatherMode,
  snowAmount,
  onTimeOfDayChange,
  onWeatherChange,
  eventBus,
  className = '',
}: HudAtmosphereBarProps) {
  const clampedSnow = clampSnowAmount(snowAmount);
  const snowPercent = Math.round(clampedSnow * 100);

  const handleSelectTime = (next: HudTimeOfDay) => {
    onTimeOfDayChange?.(next);
    eventBus?.emit('timeOfDay:change', { timeOfDay: next });
  };

  const handleSelectWeather = (nextMode: HudWeatherMode) => {
    let nextSnow = clampedSnow;
    if (nextMode === 'clear') {
      nextSnow = 0;
    } else if (nextMode === 'snowing' && clampedSnow < 0.25) {
      nextSnow = 0.85;
    } else if (nextMode === 'melting' && clampedSnow < 0.1) {
      nextSnow = 0.4;
    }
    onWeatherChange?.(nextMode, nextSnow);
    eventBus?.emit('weather:change', { weatherMode: nextMode, snowAmount: nextSnow });
  };

  const handleSliderChange = (rawPercent: number) => {
    const nextSnow = clampSnowAmount(rawPercent / 100);
    const nextMode: HudWeatherMode =
      nextSnow <= 0.005 ? 'clear' : nextSnow < clampedSnow ? 'melting' : 'snowing';
    onWeatherChange?.(nextMode, nextSnow);
    eventBus?.emit('weather:change', { weatherMode: nextMode, snowAmount: nextSnow });
  };

  return (
    <section
      className={`ha-atmosphere-bar ${className}`.trim()}
      data-testid="wh-atmosphere-bar"
      aria-label="晴雪与时辰控制"
    >
      <div className="ha-atmo-group" role="group" aria-label="氛围时辰切换">
        {TIME_OF_DAY_OPTIONS.map((item) => {
          const active = timeOfDay === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`ha-atmo-btn ${active ? 'is-active' : ''}`}
              data-testid={item.testId}
              aria-label={item.ariaLabel}
              aria-pressed={active}
              title={item.ariaLabel}
              onClick={() => handleSelectTime(item.id)}
            >
              {item.shortLabel}
            </button>
          );
        })}
      </div>

      <span className="ha-atmo-divider" aria-hidden="true" />

      <div className="ha-atmo-group" role="group" aria-label="晴雪天气切换">
        {WEATHER_OPTIONS.map((item) => {
          const active = weatherMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`ha-atmo-btn ${active ? 'is-active' : ''}`}
              data-testid={item.testId}
              aria-label={item.ariaLabel}
              aria-pressed={active}
              title={item.ariaLabel}
              onClick={() => handleSelectWeather(item.id)}
            >
              {item.shortLabel}
            </button>
          );
        })}
      </div>

      <label className="ha-atmo-slider-wrap">
        <span className="ha-atmo-slider-label">雪</span>
        <input
          type="range"
          className="ha-atmo-slider"
          min={0}
          max={100}
          step={1}
          value={snowPercent}
          data-testid="wh-atmo-snow-slider"
          aria-label="积雪覆盖度"
          aria-valuetext={`${snowPercent}%`}
          onChange={(e) => handleSliderChange(Number(e.target.value))}
        />
        <span className="ha-atmo-snow-val" data-testid="wh-atmo-snow-value">
          {snowPercent}%
        </span>
      </label>
    </section>
  );
}

export default HudAtmosphereBar;
