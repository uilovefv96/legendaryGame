import { QUESTS_CONFIG, type QuestConfig } from '../data/gameData';
import type { QuestProgress } from './gameTypes';

export type QuestStateMap = Record<string, QuestProgress>;

/**
 * 初始化悬赏任务表：默认接取首个雪镇除恶悬赏，方便玩家进入大世界即可直观追踪目标；
 * 其余高阶悬赏可在对应 NPC 对话或悬赏栏中接取。
 */
export function createInitialQuestStates(): QuestStateMap {
  const map: QuestStateMap = {};
  QUESTS_CONFIG.forEach((q, idx) => {
    map[q.id] = {
      questId: q.id,
      status: idx === 0 ? 'active' : 'available',
      progress: 0,
    };
  });
  return map;
}

export function getQuestConfig(questId: string): QuestConfig | undefined {
  return QUESTS_CONFIG.find((q) => q.id === questId);
}

export function acceptQuest(states: QuestStateMap, questId: string): QuestStateMap {
  const cur = states[questId];
  if (!cur || cur.status !== 'available') return states;
  return {
    ...states,
    [questId]: { ...cur, status: 'active', progress: 0 },
  };
}

/** 击杀怪物时推进所有匹配的进行中悬赏任务，并返回本次新达标的任务列表。 */
export function advanceQuestsOnKill(
  states: QuestStateMap,
  monsterId: string,
  zoneId: string
): { nextStates: QuestStateMap; newlyCompleted: QuestConfig[] } {
  let changed = false;
  const nextStates: QuestStateMap = { ...states };
  const newlyCompleted: QuestConfig[] = [];

  for (const cfg of QUESTS_CONFIG) {
    const cur = states[cfg.id];
    if (!cur || cur.status !== 'active') continue;
    if (cfg.zoneId !== zoneId) continue;
    if (!cfg.targetMonsterIds.includes(monsterId)) continue;

    const nextProgress = Math.min(cfg.requiredCount, cur.progress + 1);
    const completed = nextProgress >= cfg.requiredCount;
    nextStates[cfg.id] = {
      ...cur,
      progress: nextProgress,
      status: completed ? 'completed' : 'active',
    };
    changed = true;
    if (completed) {
      newlyCompleted.push(cfg);
    }
  }

  return { nextStates: changed ? nextStates : states, newlyCompleted };
}

/** 交付已完成悬赏并标记为已领赏。 */
export function claimQuestReward(
  states: QuestStateMap,
  questId: string
): { nextStates: QuestStateMap; claimed: QuestConfig | null } {
  const cur = states[questId];
  const cfg = getQuestConfig(questId);
  if (!cur || !cfg || cur.status !== 'completed') {
    return { nextStates: states, claimed: null };
  }
  return {
    nextStates: {
      ...states,
      [questId]: { ...cur, status: 'claimed' },
    },
    claimed: cfg,
  };
}
