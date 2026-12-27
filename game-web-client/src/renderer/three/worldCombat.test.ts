import { describe, expect, it } from 'vitest';
import { createWorldCombatEngine, DEFAULT_WORLD_ENEMIES } from './worldCombat';

describe('大世界野外敌人 AI 与武侠连击战斗内核', () => {
  it('三段连击依次触发一二三式，命中触发微顿帧、击杀生成掉落并走近自动拾取', () => {
    const engine = createWorldCombatEngine([DEFAULT_WORLD_ENEMIES[0]]);
    const target = engine.enemies[0];
    const heroPos = { x: target.pos.x - 40, y: target.pos.y };

    const s1 = engine.performHeroStrike('combo', heroPos, 0);
    expect(s1?.skillName).toBe('一式·拂云');
    expect(s1?.hits).toBe(1);
    expect(s1?.hitstopSec).toBeGreaterThan(0);

    const s2 = engine.performHeroStrike('combo', heroPos, 0);
    expect(s2?.skillName).toBe('二式·穿林');
    const s3 = engine.performHeroStrike('combo', heroPos, 0);
    expect(s3?.skillName).toBe('三式·回风');
    expect(s3?.kills).toBe(1);
    expect(target.state).toBe('dead');
    expect(engine.drops.length).toBe(1);

    // 经过 0.3s 后主角位于掉落旁，自动拾取银两并增加战利品计数
    const { lootPicked } = engine.step(0.3, target.pos, () => true);
    expect(lootPicked.length).toBe(1);
    expect(engine.silver).toBe(18);
    expect(engine.lootCount).toBe(1);
    expect(engine.drops.length).toBe(0);
  });

  it('突进斩触发冷却，冷却期内无法重复释放；敌人进入警戒圈自动追击', () => {
    const engine = createWorldCombatEngine([DEFAULT_WORLD_ENEMIES[0]]);
    const target = engine.enemies[0];
    const farHero = { x: target.pos.x - 180, y: target.pos.y };

    expect(target.state).toBe('idle');
    engine.step(0.05, farHero, () => true);
    expect(target.state).toBe('chase');

    const dash1 = engine.performHeroStrike('dash', { x: target.pos.x - 60, y: target.pos.y }, 0);
    expect(dash1?.skillName).toBe('突进·青锋破阵');
    expect(engine.dashCooldownLeft).toBeGreaterThan(3);
    // 冷却期内再次释放返回 null
    expect(engine.performHeroStrike('dash', { x: target.pos.x - 60, y: target.pos.y }, 0)).toBeNull();
  });
});
