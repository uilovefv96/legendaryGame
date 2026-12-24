/**
 * Legendary Online 14 字节固定消息头编解码与消息类型枚举。
 *
 * 与服务端 com.legendary.game.network.protocol.FrameHeader / MessageType 保持 1:1 对应：
 * [0..1]   magic (uint16, 0x4C47)
 * [2]      protocolVersion (uint8, 1)
 * [3]      flags (uint8, 0)
 * [4..5]   messageType (uint16)
 * [6..9]   requestId (uint32)
 * [10..13] bodyLength (int32)
 * [14..]   Protobuf body
 */

export const FRAME_HEADER_LENGTH = 14;
export const FRAME_MAGIC = 0x4c47;
export const PROTOCOL_VERSION = 1;

export const MessageType = {
  LOGIN_REQUEST: 1,
  HEARTBEAT_REQUEST: 2,
  MOVE_REQUEST: 3,
  LOGIN_RESPONSE: 4,
  HEARTBEAT_RESPONSE: 5,
  ENTER_SCENE_REQUEST: 6,
  ENTER_SCENE_RESPONSE: 7,
  PLAYER_POSITION_SNAPSHOT: 8,
  SCENE_SNAPSHOT: 9,
  MOVE_RESPONSE: 10,
  ENTITY_REMOVED_EVENT: 11,
  ATTACK_REQUEST: 12,
  ATTACK_RESPONSE: 13,
  MONSTER_DAMAGED_EVENT: 14,
  MONSTER_REMOVED_EVENT: 15,
  REWARD_EVENT: 16,
} as const;

export type MessageTypeCode = (typeof MessageType)[keyof typeof MessageType];

export interface RawFrame {
  type: MessageTypeCode;
  requestId: number;
  body: Uint8Array;
}

export function encodeFrame(
  type: MessageTypeCode,
  requestId: number,
  body: Uint8Array
): Uint8Array {
  const frame = new Uint8Array(FRAME_HEADER_LENGTH + body.byteLength);
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  view.setUint16(0, FRAME_MAGIC, false);
  view.setUint8(2, PROTOCOL_VERSION);
  view.setUint8(3, 0);
  view.setUint16(4, type, false);
  view.setUint32(6, requestId >>> 0, false);
  view.setInt32(10, body.byteLength, false);
  frame.set(body, FRAME_HEADER_LENGTH);
  return frame;
}

export function decodeFrame(buffer: ArrayBuffer): RawFrame {
  if (buffer.byteLength < FRAME_HEADER_LENGTH) {
    throw new Error(`帧长度不足 14 字节：actual=${buffer.byteLength}`);
  }
  const view = new DataView(buffer);
  const magic = view.getUint16(0, false);
  if (magic !== FRAME_MAGIC) {
    throw new Error(`非法 magic：0x${magic.toString(16)}`);
  }
  const version = view.getUint8(2);
  if (version !== PROTOCOL_VERSION) {
    throw new Error(`不支持的协议版本：${version}`);
  }
  const type = view.getUint16(4, false) as MessageTypeCode;
  const requestId = view.getUint32(6, false);
  const bodyLength = view.getInt32(10, false);
  if (bodyLength < 0 || buffer.byteLength !== FRAME_HEADER_LENGTH + bodyLength) {
    throw new Error(
      `消息体长度不匹配：expected=${bodyLength}, actual=${buffer.byteLength - FRAME_HEADER_LENGTH}`
    );
  }
  const body = new Uint8Array(buffer, FRAME_HEADER_LENGTH, bodyLength);
  return { type, requestId, body };
}
