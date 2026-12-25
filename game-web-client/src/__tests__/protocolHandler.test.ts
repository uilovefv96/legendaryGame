import { describe, expect, it } from 'vitest';
import { Direction } from '../protocol/protoMessages';
import type { PlayerEntity } from '../state/gameTypes';
import { mergePlayerPositionSnapshot } from '../state/protocolHandler';

const self: PlayerEntity = { playerId: 'hero', x: 2, y: 3, lastInputSequence: 10, facing: Direction.DOWN };
const peer: PlayerEntity = { playerId: 'peer', x: 0, y: 0, lastInputSequence: 2, facing: Direction.RIGHT };
const players = { hero: self, peer };

describe('合并玩家位置快照', () => {
  it('拒绝更旧的输入序号且保留原对象', () => {
    expect(mergePlayerPositionSnapshot(players, { playerId: 'hero', x: 0, y: 0, lastInputSequence: 9 })).toBe(players);
  });

  it.each([
    [3, 5, Direction.RIGHT],
    [1, 5, Direction.LEFT],
    [2, 4, Direction.UP],
    [2, 2, Direction.DOWN],
    [2, 3, Direction.DOWN],
  ])('新序号更新坐标 (%i, %i) 并推导朝向 %i', (x, y, facing) => {
    const snap = { playerId: 'hero', x, y, lastInputSequence: 11 };
    const result = mergePlayerPositionSnapshot(players, snap);
    expect(result).toEqual({ hero: { ...snap, facing }, peer });
    expect(result.peer).toBe(peer);
    expect(players.hero).toBe(self);
  });

  it('允许同序号的权威修正，新玩家默认朝右', () => {
    const snap = { playerId: 'hero', x: 5, y: 3, lastInputSequence: 10 };
    expect(mergePlayerPositionSnapshot(players, snap).hero).toEqual({ ...snap, facing: Direction.RIGHT });
    expect(mergePlayerPositionSnapshot({}, snap).hero).toEqual({ ...snap, facing: Direction.RIGHT });
  });
});
