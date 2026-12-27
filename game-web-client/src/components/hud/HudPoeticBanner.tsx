import type { HudTimeOfDay, HudWeatherMode } from './hudTypes';

export interface HudPoeticBannerProps {
  weatherMode: HudWeatherMode;
  snowAmount: number;
  timeOfDay?: HudTimeOfDay;
  zoneName?: string;
  sealText?: string;
  title?: string;
  subtitle?: string;
  visible?: boolean;
}

export interface PoeticBannerCopy {
  title: string;
  subtitle: string;
}

/** 依据天气、积雪、时辰与所处地段推导对标 1.mp4 的节气诗意题字。 */
export function resolvePoeticBannerCopy(params: {
  weatherMode: HudWeatherMode;
  snowAmount: number;
  timeOfDay?: HudTimeOfDay;
  zoneName?: string;
}): PoeticBannerCopy {
  const snow = Number.isFinite(params.snowAmount) ? Math.max(0, Math.min(1, params.snowAmount)) : 0;
  const zone = params.zoneName ?? '';

  if (snow >= 0.25 && /桥|竹溪/.test(zone)) {
    return {
      title: '踏雪过桥',
      subtitle: '竹溪青石上，履痕半掩寒霜',
    };
  }
  if (params.weatherMode === 'snowing' || (params.weatherMode !== 'melting' && snow >= 0.5)) {
    return {
      title: '雨歇雪至',
      subtitle: '一城青瓦，渐渐白了头',
    };
  }
  if (params.weatherMode === 'melting' || (snow > 0.05 && snow < 0.5)) {
    return {
      title: '雪后初晴',
      subtitle: '雪从檐上慢慢化开',
    };
  }
  if (params.timeOfDay === 'night') {
    return {
      title: '临川灯火',
      subtitle: '长街微风动，檐角挂暖灯',
    };
  }
  if (params.timeOfDay === 'dusk') {
    return {
      title: '暮色初临',
      subtitle: '炊烟起晚巷，归人踏石街',
    };
  }
  return {
    title: '临川晴昼',
    subtitle: '青瓦春风静，市井烟火长',
  };
}

/**
 * 左下角无框节气诗意印章题字（锚位：left 16px, bottom 132px, z-index 30, pointer-events: none）：
 * 位于江湖传闻区正上方，无厚底框，完全不阻挡画布交互。
 */
export function HudPoeticBanner({
  weatherMode,
  snowAmount,
  timeOfDay = 'day',
  zoneName,
  sealText = '临川',
  title,
  subtitle,
  visible = true,
}: HudPoeticBannerProps) {
  if (!visible) return null;

  const resolved = resolvePoeticBannerCopy({
    weatherMode,
    snowAmount,
    timeOfDay,
    zoneName,
  });
  const displayTitle = title ?? resolved.title;
  const displaySubtitle = subtitle ?? resolved.subtitle;

  return (
    <aside
      className="ha-poetic-banner"
      data-testid="wh-poetic-banner"
      aria-label="节气诗意题字"
    >
      <div className="ha-poetic-headline">
        <span className="ha-poetic-seal" aria-hidden="true">
          {sealText}
        </span>
        <span className="ha-poetic-title" data-testid="wh-poetic-title">
          {displayTitle}
        </span>
      </div>
      <div className="ha-poetic-subtitle" data-testid="wh-poetic-subtitle">
        {displaySubtitle}
      </div>
    </aside>
  );
}

export default HudPoeticBanner;
