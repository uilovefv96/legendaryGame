import { describe, expect, it } from 'vitest';
import { MessageType } from '../protocol/frameCodec';
import {
  decodeProtoBody,
  Direction,
  encodeProtoBody,
  ErrorCode,
  formatErrorCode,
  type RewardEventMsg,
  type SceneSnapshotMsg,
} from '../protocol/protoMessages';

describe('protoMessages', () => {
  it('round-trips MoveRequest and AttackRequest', () => {
    const moveBytes = encodeProtoBody(MessageType.MOVE_REQUEST, {
      direction: Direction.RIGHT,
      inputSequence: 7,
    });
    const move = decodeProtoBody<{ direction: number; inputSequence: number }>(
      MessageType.MOVE_REQUEST,
      moveBytes
    );
    expect(move).toEqual({ direction: Direction.RIGHT, inputSequence: 7 });

    const attackBytes = encodeProtoBody(MessageType.ATTACK_REQUEST, {
      skillId: 2,
      direction: Direction.UP,
      inputSequence: 12,
    });
    const attack = decodeProtoBody<{ skillId: number; direction: number; inputSequence: number }>(
      MessageType.ATTACK_REQUEST,
      attackBytes
    );
    expect(attack).toEqual({ skillId: 2, direction: Direction.UP, inputSequence: 12 });
  });

  it('round-trips SceneSnapshot and RewardEvent with nested arrays', () => {
    const snapBytes = encodeProtoBody(MessageType.SCENE_SNAPSHOT, {
      sceneId: 'default-scene',
      players: [{ playerId: 'p-1', x: 2, y: 1, lastInputSequence: 9 }],
      monsters: [{ monsterId: 'monster-001', x: 4, y: 1, health: 30 }],
    });
    const snap = decodeProtoBody<SceneSnapshotMsg>(MessageType.SCENE_SNAPSHOT, snapBytes);
    expect(snap.sceneId).toBe('default-scene');
    expect(snap.players).toHaveLength(1);
    expect(snap.players[0]).toMatchObject({ playerId: 'p-1', x: 2, y: 1, lastInputSequence: 9 });
    expect(snap.monsters[0]).toMatchObject({ monsterId: 'monster-001', x: 4, y: 1, health: 30 });

    const rewardBytes = encodeProtoBody(MessageType.REWARD_EVENT, {
      sceneId: 'default-scene',
      playerId: 'p-1',
      experience: 100,
      gold: 10,
      rewardId: 'rw-001',
    });
    const reward = decodeProtoBody<RewardEventMsg>(MessageType.REWARD_EVENT, rewardBytes);
    expect(reward).toMatchObject({ experience: 100, gold: 10, rewardId: 'rw-001' });
  });

  it('formats ErrorCode values into readable Chinese text', () => {
    expect(formatErrorCode(ErrorCode.OUT_OF_RANGE)).toContain('攻击范围');
    expect(formatErrorCode(ErrorCode.SKILL_ON_COOLDOWN)).toContain('冷却');
  });
});
