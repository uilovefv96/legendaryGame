import { describe, expect, it } from 'vitest';
import { hunyuanCandidates, hunyuanFailedTasks } from './hunyuanCandidates';

describe('混元候选审查清单', () => {
  it('包含四个候选，且每项都有用途、状态和下一步', () => {
    expect(hunyuanCandidates).toHaveLength(4);
    for (const candidate of hunyuanCandidates) {
      expect(candidate.id).toBeTruthy();
      expect(candidate.result).toBeTruthy();
      expect(candidate.next).toBeTruthy();
      expect(candidate.thumbnail).toMatch(/^\/assets\/review\/hunyuan\/.+\.png$/);
    }
  });

  it('直剑候选明确要求拆分和挂点校准，失败任务有回退说明', () => {
    const sword = hunyuanCandidates.find(candidate => candidate.id === 'weapon-straight-sword-sheath-v1');
    expect(sword?.status).toBe('需拆分');
    expect(sword?.checks.join('')).toContain('握点');
    expect(hunyuanFailedTasks).toHaveLength(2);
    expect(hunyuanFailedTasks.some(task => task.reason.includes('继续'))).toBe(true);
    expect(hunyuanFailedTasks.some(task => task.reason.includes('未产生'))).toBe(true);
  });
});
