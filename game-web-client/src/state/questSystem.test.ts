import { describe, expect, it } from 'vitest';
import {
  acceptQuest,
  advanceQuestsOnKill,
  claimQuestReward,
  createInitialQuestStates,
} from './questSystem';

describe('questSystem', () => {
  it('默认接取首个雪镇悬赏，其余悬赏处于可接取状态', () => {
    const states = createInitialQuestStates();
    expect(states['quest-town-bandits'].status).toBe('active');
    expect(states['quest-hanlin-patrol'].status).toBe('available');
    expect(states['quest-boss-xuanshuang'].status).toBe('available');
  });

  it('按区域与目标怪物推进悬赏并在达标后可交付领赏', () => {
    let states = createInitialQuestStates();
    // 错误区域击杀不推进雪镇任务
    const wrongZone = advanceQuestsOnKill(states, 'monster-001', 'frost-road');
    expect(wrongZone.nextStates['quest-town-bandits'].progress).toBe(0);

    // 雪镇击杀 2 只赤煞恶客达标
    const step1 = advanceQuestsOnKill(states, 'monster-001', 'snow-town');
    expect(step1.nextStates['quest-town-bandits'].progress).toBe(1);
    expect(step1.newlyCompleted).toHaveLength(0);

    const step2 = advanceQuestsOnKill(step1.nextStates, 'monster-002', 'snow-town');
    expect(step2.nextStates['quest-town-bandits'].status).toBe('completed');
    expect(step2.newlyCompleted.map((q) => q.id)).toEqual(['quest-town-bandits']);

    // 交付领赏后变为 claimed 且不可重复领取
    const claimed = claimQuestReward(step2.nextStates, 'quest-town-bandits');
    expect(claimed.claimed?.id).toBe('quest-town-bandits');
    expect(claimed.nextStates['quest-town-bandits'].status).toBe('claimed');

    const secondClaim = claimQuestReward(claimed.nextStates, 'quest-town-bandits');
    expect(secondClaim.claimed).toBeNull();
  });

  it('支持接取剑冢首领悬赏并在斩杀玄霜剑魔后完成', () => {
    let states = createInitialQuestStates();
    states = acceptQuest(states, 'quest-boss-xuanshuang');
    expect(states['quest-boss-xuanshuang'].status).toBe('active');

    const res = advanceQuestsOnKill(states, 'boss-xuanshuang', 'sword-tomb');
    expect(res.nextStates['quest-boss-xuanshuang'].status).toBe('completed');
    expect(res.newlyCompleted[0]?.id).toBe('quest-boss-xuanshuang');
  });
});
