import type {
  HudAtlasId,
  HudSkillAction,
  HudSystemMenuAction,
  HudTimeOfDay,
  HudWeatherMode,
} from './hudTypes';

/** HUD 与渲染/舞台层解耦的强类型事件表。 */
export interface HudEventMap {
  'weather:change': { weatherMode: HudWeatherMode; snowAmount: number };
  'timeOfDay:change': { timeOfDay: HudTimeOfDay };
  'skill:trigger': { action: HudSkillAction };
  'guard:change': { guarding: boolean };
  'minimap:route': { worldX: number; worldY: number };
  'hud:menuAction': { menuId: HudSystemMenuAction };
  'npc:interact': { npcId: string };
  'npc:dialogueClose': Record<string, never>;
  'npc:dialogueOption': { npcId: string; optionId: string; questId?: string };
  'dressing:select': { recipeId: string };
  'dressing:toggle': { open: boolean };
  'workbench:open': { target: 'character' | 'map' };
  'atlas:switch': { atlas: HudAtlasId };
}

export interface HudEventBus {
  on<K extends keyof HudEventMap>(event: K, handler: (payload: HudEventMap[K]) => void): () => void;
  emit<K extends keyof HudEventMap>(event: K, payload: HudEventMap[K]): void;
  clear(): void;
}

/** 创建轻量化纯前端 HUD 事件总线（支持安全退订与批量清空）。 */
export function createHudEventBus(): HudEventBus {
  const listeners = new Map<keyof HudEventMap, Set<(payload: never) => void>>();

  return {
    on<K extends keyof HudEventMap>(event: K, handler: (payload: HudEventMap[K]) => void): () => void {
      let bucket = listeners.get(event);
      if (!bucket) {
        bucket = new Set();
        listeners.set(event, bucket);
      }
      const wrapped = handler as (payload: never) => void;
      bucket.add(wrapped);

      return () => {
        const current = listeners.get(event);
        if (!current) return;
        current.delete(wrapped);
        if (current.size === 0) {
          listeners.delete(event);
        }
      };
    },

    emit<K extends keyof HudEventMap>(event: K, payload: HudEventMap[K]): void {
      const bucket = listeners.get(event);
      if (!bucket || bucket.size === 0) return;
      // 使用快照遍历，防止回调内部退订/订阅导致迭代异常
      for (const fn of Array.from(bucket)) {
        (fn as (data: HudEventMap[K]) => void)(payload);
      }
    },

    clear(): void {
      listeners.clear();
    },
  };
}
