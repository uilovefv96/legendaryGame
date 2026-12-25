import protobuf from 'protobufjs';
import { MessageType, type MessageTypeCode } from './frameCodec';

/**
 * 与 game-protocol/src/main/proto/game_protocol.proto 1:1 对应的 Protobuf 定义。
 * 字段编号与服务端保持严格一致，确保 WebSocket 二进制帧可直接被 Java Netty 解码。
 */

export const Direction = {
  DIRECTION_UNSPECIFIED: 0,
  UP: 1,
  DOWN: 2,
  LEFT: 3,
  RIGHT: 4,
} as const;
export type DirectionCode = (typeof Direction)[keyof typeof Direction];

export const ErrorCode = {
  ERROR_CODE_UNSPECIFIED: 0,
  OK: 1,
  INVALID_REQUEST: 2,
  NOT_AUTHENTICATED: 3,
  SERVER_BUSY: 4,
  NOT_IN_SCENE: 5,
  INVALID_INPUT_SEQUENCE: 6,
  OUT_OF_BOUNDS: 7,
  INVALID_DIRECTION: 8,
  INVALID_SKILL: 9,
  SKILL_ON_COOLDOWN: 10,
  OUT_OF_RANGE: 11,
  TARGET_DEAD: 12,
  PLAYER_PROFILE_UNAVAILABLE: 13,
  LOGIN_IN_PROGRESS: 14,
} as const;
export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

export function formatErrorCode(code: number): string {
  switch (code) {
    case ErrorCode.OK:
      return '正常';
    case ErrorCode.INVALID_REQUEST:
      return '非法请求';
    case ErrorCode.NOT_AUTHENTICATED:
      return '尚未认证';
    case ErrorCode.SERVER_BUSY:
      return '服务端繁忙';
    case ErrorCode.NOT_IN_SCENE:
      return '尚未进入场景';
    case ErrorCode.INVALID_INPUT_SEQUENCE:
      return '输入序号无效';
    case ErrorCode.OUT_OF_BOUNDS:
      return '超出地图边界';
    case ErrorCode.INVALID_DIRECTION:
      return '无效方向';
    case ErrorCode.INVALID_SKILL:
      return '无效技能';
    case ErrorCode.SKILL_ON_COOLDOWN:
      return '技能冷却中';
    case ErrorCode.OUT_OF_RANGE:
      return '目标超出攻击范围';
    case ErrorCode.TARGET_DEAD:
      return '目标已死亡';
    case ErrorCode.PLAYER_PROFILE_UNAVAILABLE:
      return '角色档案暂不可用';
    case ErrorCode.LOGIN_IN_PROGRESS:
      return '登录正在处理中';
    default:
      return `未知错误(${code})`;
  }
}

export interface LoginResponseMsg {
  errorCode: number;
  accountId: string;
  playerId: string;
  sessionId: string;
}

export interface HeartbeatResponseMsg {
  serverTimeMillis: number;
}

export interface EnterSceneResponseMsg {
  errorCode: number;
  sceneId: string;
}

export interface PlayerPositionSnapshotMsg {
  playerId: string;
  x: number;
  y: number;
  lastInputSequence: number;
}

export interface MonsterSnapshotMsg {
  monsterId: string;
  x: number;
  y: number;
  health: number;
}

export interface SceneSnapshotMsg {
  sceneId: string;
  players: PlayerPositionSnapshotMsg[];
  monsters: MonsterSnapshotMsg[];
}

export interface MoveResponseMsg {
  errorCode: number;
  inputSequence: number;
  x: number;
  y: number;
}

export interface EntityRemovedEventMsg {
  sceneId: string;
  playerId: string;
}

export interface AttackResponseMsg {
  errorCode: number;
  skillId: number;
  inputSequence: number;
  targetId: string;
  damage: number;
  targetHealth: number;
  targetDead: boolean;
  experience: number;
  gold: number;
}

export interface MonsterDamagedEventMsg {
  sceneId: string;
  attackerId: string;
  monsterId: string;
  damage: number;
  health: number;
}

export interface MonsterRemovedEventMsg {
  sceneId: string;
  monsterId: string;
}

export interface RewardEventMsg {
  sceneId: string;
  playerId: string;
  experience: number;
  gold: number;
  rewardId: string;
}

const root = protobuf.Root.fromJSON({
  nested: {
    legendary: {
      nested: {
        protocol: {
          nested: {
            Direction: {
              values: { ...Direction },
            },
            ErrorCode: {
              values: { ...ErrorCode },
            },
            LoginRequest: {
              fields: {
                accountName: { type: 'string', id: 1 },
                clientVersion: { type: 'string', id: 2 },
              },
            },
            LoginResponse: {
              fields: {
                errorCode: { type: 'ErrorCode', id: 1 },
                accountId: { type: 'string', id: 2 },
                playerId: { type: 'string', id: 3 },
                sessionId: { type: 'string', id: 4 },
              },
            },
            HeartbeatRequest: {
              fields: {
                clientTimeMillis: { type: 'int64', id: 1 },
              },
            },
            HeartbeatResponse: {
              fields: {
                serverTimeMillis: { type: 'int64', id: 1 },
              },
            },
            EnterSceneRequest: {
              fields: {
                sceneId: { type: 'string', id: 1 },
              },
            },
            EnterSceneResponse: {
              fields: {
                errorCode: { type: 'ErrorCode', id: 1 },
                sceneId: { type: 'string', id: 2 },
              },
            },
            MoveRequest: {
              fields: {
                direction: { type: 'Direction', id: 1 },
                inputSequence: { type: 'uint32', id: 2 },
              },
            },
            PlayerPositionSnapshot: {
              fields: {
                playerId: { type: 'string', id: 1 },
                x: { type: 'int32', id: 2 },
                y: { type: 'int32', id: 3 },
                lastInputSequence: { type: 'uint32', id: 4 },
              },
            },
            MonsterSnapshot: {
              fields: {
                monsterId: { type: 'string', id: 1 },
                x: { type: 'int32', id: 2 },
                y: { type: 'int32', id: 3 },
                health: { type: 'int32', id: 4 },
              },
            },
            SceneSnapshot: {
              fields: {
                sceneId: { type: 'string', id: 1 },
                players: { rule: 'repeated', type: 'PlayerPositionSnapshot', id: 2 },
                monsters: { rule: 'repeated', type: 'MonsterSnapshot', id: 3 },
              },
            },
            MoveResponse: {
              fields: {
                errorCode: { type: 'ErrorCode', id: 1 },
                inputSequence: { type: 'uint32', id: 2 },
                x: { type: 'int32', id: 3 },
                y: { type: 'int32', id: 4 },
              },
            },
            EntityRemovedEvent: {
              fields: {
                sceneId: { type: 'string', id: 1 },
                playerId: { type: 'string', id: 2 },
              },
            },
            AttackRequest: {
              fields: {
                skillId: { type: 'uint32', id: 1 },
                direction: { type: 'Direction', id: 2 },
                inputSequence: { type: 'uint32', id: 3 },
              },
            },
            AttackResponse: {
              fields: {
                errorCode: { type: 'ErrorCode', id: 1 },
                skillId: { type: 'uint32', id: 2 },
                inputSequence: { type: 'uint32', id: 3 },
                targetId: { type: 'string', id: 4 },
                damage: { type: 'int32', id: 5 },
                targetHealth: { type: 'int32', id: 6 },
                targetDead: { type: 'bool', id: 7 },
                experience: { type: 'int32', id: 8 },
                gold: { type: 'int32', id: 9 },
              },
            },
            MonsterDamagedEvent: {
              fields: {
                sceneId: { type: 'string', id: 1 },
                attackerId: { type: 'string', id: 2 },
                monsterId: { type: 'string', id: 3 },
                damage: { type: 'int32', id: 4 },
                health: { type: 'int32', id: 5 },
              },
            },
            MonsterRemovedEvent: {
              fields: {
                sceneId: { type: 'string', id: 1 },
                monsterId: { type: 'string', id: 2 },
              },
            },
            RewardEvent: {
              fields: {
                sceneId: { type: 'string', id: 1 },
                playerId: { type: 'string', id: 2 },
                experience: { type: 'int32', id: 3 },
                gold: { type: 'int32', id: 4 },
                rewardId: { type: 'string', id: 5 },
              },
            },
          },
        },
      },
    },
  },
});

/** 导出独立的描述数据，供跨端协议校验；不暴露运行时编解码对象。 */
export function describeProtoSchema(): protobuf.INamespace {
  return structuredClone(root.toJSON());
}

const TYPE_BY_CODE: Record<MessageTypeCode, protobuf.Type> = {
  [MessageType.LOGIN_REQUEST]: root.lookupType('legendary.protocol.LoginRequest'),
  [MessageType.HEARTBEAT_REQUEST]: root.lookupType('legendary.protocol.HeartbeatRequest'),
  [MessageType.MOVE_REQUEST]: root.lookupType('legendary.protocol.MoveRequest'),
  [MessageType.LOGIN_RESPONSE]: root.lookupType('legendary.protocol.LoginResponse'),
  [MessageType.HEARTBEAT_RESPONSE]: root.lookupType('legendary.protocol.HeartbeatResponse'),
  [MessageType.ENTER_SCENE_REQUEST]: root.lookupType('legendary.protocol.EnterSceneRequest'),
  [MessageType.ENTER_SCENE_RESPONSE]: root.lookupType('legendary.protocol.EnterSceneResponse'),
  [MessageType.PLAYER_POSITION_SNAPSHOT]: root.lookupType('legendary.protocol.PlayerPositionSnapshot'),
  [MessageType.SCENE_SNAPSHOT]: root.lookupType('legendary.protocol.SceneSnapshot'),
  [MessageType.MOVE_RESPONSE]: root.lookupType('legendary.protocol.MoveResponse'),
  [MessageType.ENTITY_REMOVED_EVENT]: root.lookupType('legendary.protocol.EntityRemovedEvent'),
  [MessageType.ATTACK_REQUEST]: root.lookupType('legendary.protocol.AttackRequest'),
  [MessageType.ATTACK_RESPONSE]: root.lookupType('legendary.protocol.AttackResponse'),
  [MessageType.MONSTER_DAMAGED_EVENT]: root.lookupType('legendary.protocol.MonsterDamagedEvent'),
  [MessageType.MONSTER_REMOVED_EVENT]: root.lookupType('legendary.protocol.MonsterRemovedEvent'),
  [MessageType.REWARD_EVENT]: root.lookupType('legendary.protocol.RewardEvent'),
};

export function encodeProtoBody(type: MessageTypeCode, payload: Record<string, unknown>): Uint8Array {
  const protoType = TYPE_BY_CODE[type];
  const msg = protoType.create(payload);
  return protoType.encode(msg).finish();
}

export function decodeProtoBody<T>(type: MessageTypeCode, bytes: Uint8Array): T {
  const protoType = TYPE_BY_CODE[type];
  const decoded = protoType.decode(bytes);
  return protoType.toObject(decoded, {
    longs: Number,
    enums: Number,
    defaults: true,
    arrays: true,
  }) as T;
}
