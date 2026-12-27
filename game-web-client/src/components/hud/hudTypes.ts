/** 古风低遮挡 HUD 共享类型契约（纯前端事件接口，零 Three.js 耦合）。 */

export type HudWeatherMode = 'clear' | 'snowing' | 'melting';
export type HudTimeOfDay = 'day' | 'dusk' | 'night';
export type HudSkillAction = 'combo' | 'dash' | 'sheathe' | 'dodge' | 'potion';
export type HudSystemMenuAction = 'character' | 'bag' | 'skills' | 'journal' | 'map';
export type HudAtlasId = 'city' | 'suburb' | 'default';

export interface HudAtmosphereState {
  timeOfDay: HudTimeOfDay;
  weatherMode: HudWeatherMode;
  /** 积雪覆盖度：0（无雪晴朗）~ 1（盛雪满覆） */
  snowAmount: number;
}

export interface HudNpcDialogueOption {
  id: string;
  label: string;
  kind?: 'quest-accept' | 'quest-claim' | 'rumor' | 'close';
  questId?: string;
}

export interface HudNpcDialogueState {
  npcId: string;
  name: string;
  title?: string;
  lines: string[];
  options?: HudNpcDialogueOption[];
}

export interface HudBubbleViewItem {
  actorId: string;
  speakerName: string;
  text: string;
  kind: 'rumor' | 'vendor' | 'chat' | 'weather';
  screenX: number;
  screenY: number;
  opacity: number;
}

export interface HudDressingOption {
  recipeId: string;
  label: string;
  bodyPreset: 'male_01' | 'female_01';
}
