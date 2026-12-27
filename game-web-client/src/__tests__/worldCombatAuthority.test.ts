import { describe, expect, it } from 'vitest';
import { WorldCombatAuthority } from '../state/worldCombatAuthority';

describe('大世界攻击权威适配器', () => {
  it('为每个技能请求分配单调递增序号并只接受一次回包', () => {
    const authority = new WorldCombatAuthority();
    const first = authority.issue(1);
    const second = authority.issue(2);

    expect(first).toBe(1);
    expect(second).toBe(2);
    expect(authority.pendingCount()).toBe(2);
    expect(authority.settle({ inputSequence: first, skillId: 1, errorCode: 1 })).toEqual({
      status: 'accepted',
      skillId: 1,
    });
    expect(authority.settle({ inputSequence: first, skillId: 1, errorCode: 1 })).toEqual({ status: 'unknown' });
    expect(authority.pendingCount()).toBe(1);
  });

  it('服务端拒绝时结束待处理请求，客户端不能继续把它当成命中', () => {
    const authority = new WorldCombatAuthority();
    const sequence = authority.issue(1);

    expect(authority.settle({ inputSequence: sequence, skillId: 1, errorCode: 10 })).toEqual({
      status: 'rejected',
      skillId: 1,
    });
    expect(authority.pendingCount()).toBe(0);
  });

  it('重置连接后丢弃旧连接的迟到回包', () => {
    const authority = new WorldCombatAuthority();
    const sequence = authority.issue(1);
    authority.reset();

    expect(authority.settle({ inputSequence: sequence, skillId: 1, errorCode: 1 })).toEqual({ status: 'unknown' });
    expect(authority.issue(2)).toBe(1);
  });

  it('重连只清除待确认请求，保留输入序号避免服务端误判重放', () => {
    const authority = new WorldCombatAuthority();
    expect(authority.issue(1)).toBe(1);
    authority.clearPending();
    expect(authority.pendingCount()).toBe(0);
    expect(authority.issue(1)).toBe(2);
  });
});
