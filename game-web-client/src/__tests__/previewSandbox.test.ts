import { describe, expect, it } from 'vitest';
import { Direction } from '../protocol/protoMessages';
import type { PlayerEntity } from '../state/gameTypes';
import { createPreviewMonsters } from '../state/previewInventory';
import {
  isPreviewWalkable,
  PREVIEW_FLIGHT_SPEED,
  PREVIEW_WALK_SPEED,
  resolvePreviewAttack,
  stepPreviewMonsters,
  stepPreviewMovement,
} from '../state/previewSandbox';

const hero: PlayerEntity = { playerId: 'hero', x: 0, y: 0, lastInputSequence: 10, facing: Direction.RIGHT };

describe('离线预览移动', () => {
  it.each([
    [1, 0, Direction.RIGHT], [-1, 0, Direction.LEFT],
    [0, 1, Direction.UP], [0, -1, Direction.DOWN],
    [1, 1, Direction.RIGHT], [1, -1, Direction.RIGHT],
    [-1, 1, Direction.LEFT], [-1, -1, Direction.LEFT],
  ])('方向 (%i, %i) 保持相同速度，且键盘覆盖点击目标', (x, y, facing) => {
    const result = stepPreviewMovement(hero, x, y, 0.5, false, { x: -2, y: -2 }, 'frost-road');
    expect(result.player.x).toBeCloseTo((PREVIEW_WALK_SPEED * 0.5 * x) / Math.hypot(x, y));
    expect(result.player.y).toBeCloseTo((PREVIEW_WALK_SPEED * 0.5 * y) / Math.hypot(x, y));
    expect(result.player.facing).toBe(facing);
    expect(result.player.lastInputSequence).toBe(hero.lastInputSequence);
    expect(result.target).toBeNull();
  });

  it('御剑速度与舒缓步行速度符合武侠节奏设定', () => {
    expect(stepPreviewMovement(hero, 1, 0, 1, true, null).player.x).toBe(PREVIEW_FLIGHT_SPEED);
    expect(stepPreviewMovement(hero, 1, 0, 1, false, null).player.x).toBe(PREVIEW_WALK_SPEED);
  });

  it('步行和御剑均不能越过地图边界', () => {
    expect(stepPreviewMovement(hero, 1, 1, 10, true, null).player).toMatchObject({ x: 9.2, y: 8.6 });
    expect(stepPreviewMovement(hero, -1, -1, 10, false, null).player).toMatchObject({ x: -4.6, y: -3.6 });
  });

  it('沿点击方向直线移动，大步长不会越过目标，到达后停止', () => {
    const target = { x: 1, y: 2 };
    const first = stepPreviewMovement(hero, 0, 0, 0.1, true, target);
    expect(first.player.y / first.player.x).toBeCloseTo(2);
    expect(first.player.facing).toBe(Direction.UP);
    const arrived = stepPreviewMovement(first.player, 0, 0, 1, true, first.target);
    expect(arrived.player).toMatchObject(target);
    expect(stepPreviewMovement(arrived.player, 0, 0, 1, true, arrived.target)).toEqual({
      player: arrived.player, target: null,
    });
  });
});

describe('离线怪物巡逻与攻击', () => {
  it('三只怪物在警戒范围外各按相位巡逻，且不修改输入', () => {
    const monsters = createPreviewMonsters();
    const patrolling = stepPreviewMonsters(monsters, { x: -4, y: -3 }, 0);
    expect(Object.keys(patrolling)).toEqual(Object.keys(monsters));
    for (const initial of Object.values(monsters)) {
      const moved = patrolling[initial.monsterId];
      expect(Math.hypot(moved.x - initial.x, moved.y - initial.y)).toBeCloseTo(0.075);
      expect(moved.health).toBe(initial.health);
    }
    expect(monsters).toEqual(createPreviewMonsters());
    expect(stepPreviewMonsters(monsters, undefined, 3)).not.toEqual(patrolling);
  });

  it('距离小于 2.6 格时朝玩家靠近，边界与贴身时沿用巡逻', () => {
    const monster = { ...createPreviewMonsters()['monster-001'], x: 0, y: 0 };
    const monsters = { [monster.monsterId]: monster };
    const patrol = stepPreviewMonsters(monsters, undefined, 0);
    expect(stepPreviewMonsters(monsters, { x: 0, y: -2.59 }, 0)[monster.monsterId]).toMatchObject({ x: 0, y: -0.075 });
    expect(stepPreviewMonsters(monsters, { x: 0, y: -2.6 }, 0)).toEqual(patrol);
    expect(stepPreviewMonsters(monsters, { x: 0, y: -0.75 }, 0)).toEqual(patrol);
  });

  it('按方形范围和曼哈顿距离选目标，区分无目标、伤害与击杀', () => {
    const first = { ...createPreviewMonsters()['monster-001'], x: 1, y: 1 };
    const nearest = { ...createPreviewMonsters()['monster-002'], x: 0, y: 1 };
    const monsters = { first, nearest };
    expect(resolvePreviewAttack(hero, monsters, 0.5, 10)).toBeNull();
    expect(resolvePreviewAttack(hero, { first }, 1, 10)).toEqual({ target: first, nextHealth: 20, heavy: false, killed: false });
    expect(resolvePreviewAttack(hero, monsters, 1, 50)).toEqual({ target: nearest, nextHealth: 0, heavy: true, killed: true });
    expect(nearest.health).toBe(45);
  });

  it('雪镇步行不可涉水进入河道，御剑凌空时可飞跃河面', () => {
    // 石桥左上河面 (0, 2.5) 与石桥右下河面 (0, -2.0) 均不可步行；石桥中央 (0, 0) 可走
    expect(isPreviewWalkable(0, 2.5, 'snow-town')).toBe(false);
    expect(isPreviewWalkable(0, -2.0, 'snow-town')).toBe(false);
    expect(isPreviewWalkable(0, 0, 'snow-town')).toBe(true);

    // 站在石桥边缘 (0, 0.8) 试图向左上河面涉水：应被阻挡不能超过 y=0.85
    const bridgeEdgeHero = { ...hero, x: 0, y: 0.8 };
    const blocked = stepPreviewMovement(bridgeEdgeHero, 0, 1, 0.25, false, null, 'snow-town');
    expect(blocked.player.y).toBeLessThanOrEqual(0.85);

    // 开启御剑凌空后可飞跃河面
    const flying = stepPreviewMovement(bridgeEdgeHero, 0, 1, 0.25, true, null, 'snow-town');
    expect(flying.player.y).toBeGreaterThan(1.0);
  });
});
