import { describe, expect, it } from 'vitest';
import {
  decodeFrame,
  encodeFrame,
  FRAME_HEADER_LENGTH,
  FRAME_MAGIC,
  MessageType,
} from '../protocol/frameCodec';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

describe('frameCodec', () => {
  it('encodes and decodes 14-byte header with body round-trip', () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const encoded = encodeFrame(MessageType.MOVE_REQUEST, 42, payload);

    expect(encoded.byteLength).toBe(FRAME_HEADER_LENGTH + payload.byteLength);
    const decoded = decodeFrame(toArrayBuffer(encoded));

    expect(decoded.type).toBe(MessageType.MOVE_REQUEST);
    expect(decoded.requestId).toBe(42);
    expect(Array.from(decoded.body)).toEqual([1, 2, 3, 4, 5]);
  });

  it('rejects truncated frame, bad magic, bad version, and mismatched length', () => {
    expect(() => decodeFrame(new ArrayBuffer(8))).toThrow(/14/);

    const badMagic = toArrayBuffer(encodeFrame(MessageType.HEARTBEAT_REQUEST, 1, new Uint8Array()));
    new DataView(badMagic).setUint16(0, FRAME_MAGIC + 1, false);
    expect(() => decodeFrame(badMagic)).toThrow(/magic/);

    const badVersion = toArrayBuffer(encodeFrame(MessageType.HEARTBEAT_REQUEST, 1, new Uint8Array()));
    new DataView(badVersion).setUint8(2, 99);
    expect(() => decodeFrame(badVersion)).toThrow(/版本/);

    const badLength = toArrayBuffer(encodeFrame(MessageType.HEARTBEAT_REQUEST, 1, new Uint8Array([1, 2])));
    new DataView(badLength).setInt32(10, 10, false);
    expect(() => decodeFrame(badLength)).toThrow(/长度/);
  });
});
