import protobuf from 'protobufjs';
import { describe, expect, it } from 'vitest';
import source from '../../../game-protocol/src/main/proto/game_protocol.proto?raw';
import { describeProtoSchema, Direction, ErrorCode } from '../protocol/protoMessages';

function describeMembers(namespace: protobuf.Namespace) {
  const enums: Record<string, Record<string, number>> = {};
  const messages: Record<string, Record<string, number>> = {};
  for (const member of namespace.nestedArray) {
    if (member instanceof protobuf.Enum) {
      enums[member.fullName] = member.values;
    }
    if (member instanceof protobuf.Type) {
      messages[member.fullName] = Object.fromEntries(member.fieldsArray.map(({ name, id }) => [name, id]));
    }
    if (member instanceof protobuf.Namespace) {
      const nested = describeMembers(member);
      Object.assign(enums, nested.enums);
      Object.assign(messages, nested.messages);
    }
  }
  return { enums, messages };
}

describe('跨端 Protobuf 协议一致性', () => {
  // 解析时使用 protobufjs 的默认字段命名规则，将 snake_case 转为 camelCase。
  const expected = describeMembers(protobuf.parse(source).root);
  const actual = describeMembers(protobuf.Root.fromJSON(describeProtoSchema()));

  it('全部枚举名与枚举值双向一致，且 Web 导出的常量没有漂移', () => {
    expect(actual.enums).toEqual(expected.enums);
    expect(Direction).toEqual(expected.enums['.legendary.protocol.Direction']);
    expect(ErrorCode).toEqual(expected.enums['.legendary.protocol.ErrorCode']);
  });

  it('全部消息、字段名称与编号双向一致，包含仅作嵌套使用的消息', () => {
    expect(actual.messages).toEqual(expected.messages);
  });
});
