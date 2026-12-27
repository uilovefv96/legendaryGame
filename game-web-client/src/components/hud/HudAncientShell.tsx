import type { ReactNode } from 'react';
import '../../styles/hudAncient.css';
import { HudAtmosphereBar } from './HudAtmosphereBar';
import type { HudEventBus } from './hudEventBus';
import { HudNpcDialogue } from './HudNpcDialogue';
import { HudPoeticBanner } from './HudPoeticBanner';
import { HudQuickEntryBar } from './HudQuickEntryBar';
import { HudSpeechBubbles } from './HudSpeechBubbles';
import type {
  HudAtmosphereState,
  HudBubbleViewItem,
  HudDressingOption,
  HudNpcDialogueOption,
  HudNpcDialogueState,
  HudTimeOfDay,
  HudWeatherMode,
} from './hudTypes';

export interface HudAncientShellProps {
  atmosphere: HudAtmosphereState;
  onTimeOfDayChange?: (timeOfDay: HudTimeOfDay) => void;
  onWeatherChange?: (weatherMode: HudWeatherMode, snowAmount: number) => void;
  zoneName?: string;
  poeticBannerVisible?: boolean;
  poeticSealText?: string;
  bubbles?: ReadonlyArray<HudBubbleViewItem>;
  dialogue?: HudNpcDialogueState | null;
  onDialogueClose?: () => void;
  onDialogueOption?: (option: HudNpcDialogueOption) => void;
  dressingOptions?: ReadonlyArray<HudDressingOption>;
  activeDressingId?: string;
  onSelectDressing?: (recipeId: string) => void;
  onOpenWorkbench?: (target: 'character' | 'map') => void;
  defaultDressingOpen?: boolean;
  /** 可选舆图与快捷武学插槽（配合独立场景或 WuxiaHudShowcase 协同挂载） */
  minimapSlot?: ReactNode;
  actionDockSlot?: ReactNode;
  eventBus?: HudEventBus;
  children?: ReactNode;
}

/**
 * 古风低遮挡 HUD 统一交互壳：
 * - 根层保持 pointer-events: none 且不创建独立 z-index 堆叠上下文，确保各子层精确错位与中央 ~90%+ 视野通透；
 * - 通过纯前端事件总线 hudEventBus + 显式 Props 与 Three.js 舞台完全解耦。
 */
export function HudAncientShell({
  atmosphere,
  onTimeOfDayChange,
  onWeatherChange,
  zoneName,
  poeticBannerVisible = true,
  poeticSealText = '临川',
  bubbles = [],
  dialogue = null,
  onDialogueClose,
  onDialogueOption,
  dressingOptions = [],
  activeDressingId,
  onSelectDressing,
  onOpenWorkbench,
  defaultDressingOpen = false,
  minimapSlot,
  actionDockSlot,
  eventBus,
  children,
}: HudAncientShellProps) {
  return (
    <div
      className="ha-shell-root"
      data-testid="wh-ancient-shell"
      data-weather-mode={atmosphere.weatherMode}
      data-time-of-day={atmosphere.timeOfDay}
    >
      <HudSpeechBubbles bubbles={bubbles} />

      <HudPoeticBanner
        weatherMode={atmosphere.weatherMode}
        snowAmount={atmosphere.snowAmount}
        timeOfDay={atmosphere.timeOfDay}
        zoneName={zoneName}
        sealText={poeticSealText}
        visible={poeticBannerVisible}
      />

      <HudAtmosphereBar
        timeOfDay={atmosphere.timeOfDay}
        weatherMode={atmosphere.weatherMode}
        snowAmount={atmosphere.snowAmount}
        onTimeOfDayChange={onTimeOfDayChange}
        onWeatherChange={onWeatherChange}
        eventBus={eventBus}
      />

      {minimapSlot ? (
        <div className="ha-slot-minimap" data-testid="wh-ancient-minimap-slot">
          {minimapSlot}
        </div>
      ) : null}

      {actionDockSlot ? (
        <div className="ha-slot-dock" data-testid="wh-ancient-dock-slot">
          {actionDockSlot}
        </div>
      ) : null}

      <HudQuickEntryBar
        dressingOptions={dressingOptions}
        activeDressingId={activeDressingId}
        onSelectDressing={onSelectDressing}
        onOpenWorkbench={onOpenWorkbench}
        eventBus={eventBus}
        defaultOpen={defaultDressingOpen}
      />

      <HudNpcDialogue
        dialogue={dialogue}
        onClose={onDialogueClose}
        onSelectOption={onDialogueOption}
        eventBus={eventBus}
      />

      {children}
    </div>
  );
}

export default HudAncientShell;
