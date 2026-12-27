import { ErrorCode, type AttackResponseMsg } from '../protocol/protoMessages';

/**
 * 大世界攻击请求的客户端边界。
 *
 * 客户端可以先播放动作表现，但不能把本地命中结果当成战斗事实。该适配器只负责
 * 分配单调递增的攻击输入序号、记录尚未被服务端确认的请求，并在回包到达时给出
 * 接受/拒绝结果。伤害、生命、死亡和奖励仍完全以服务端回包与场景事件为准。
 */
export class WorldCombatAuthority {
  private nextInputSequence = 0;
  private readonly pending = new Map<number, number>();

  issue(skillId: number): number {
    this.nextInputSequence += 1;
    this.pending.set(this.nextInputSequence, skillId);
    return this.nextInputSequence;
  }

  settle(response: Pick<AttackResponseMsg, 'inputSequence' | 'skillId' | 'errorCode'>):
    | { status: 'accepted'; skillId: number }
    | { status: 'rejected'; skillId: number }
    | { status: 'unknown' } {
    const expectedSkillId = this.pending.get(response.inputSequence);
    if (expectedSkillId === undefined) return { status: 'unknown' };
    this.pending.delete(response.inputSequence);
    const skillId = expectedSkillId || response.skillId;
    return response.errorCode === ErrorCode.OK
      ? { status: 'accepted', skillId }
      : { status: 'rejected', skillId };
  }

  reset(): void {
    this.nextInputSequence = 0;
    this.pending.clear();
  }

  /** 连接重建时只丢弃旧回包，不重置角色已经使用过的输入序号。 */
  clearPending(): void {
    this.pending.clear();
  }

  pendingCount(): number {
    return this.pending.size;
  }
}
