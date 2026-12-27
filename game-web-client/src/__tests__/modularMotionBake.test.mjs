import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('motions-male-01 53 骨外置动作轨道与 120 Hz 质检一致性', () => {
  it('全部已烘焙轨道为纯 LF、摘要匹配且通过脚底穿地与腕轴门槛', () => {
    const pubRoot = resolve(process.cwd(), 'visual-a01/motions-male-01');
    const manifest = JSON.parse(readFileSync(resolve(pubRoot, 'manifest.json'), 'utf8'));
    const clips = Object.values(manifest.clips);
    expect(clips.length).toBeGreaterThanOrEqual(8);

    for (const entry of clips) {
      const fullPath = resolve(pubRoot, entry.file);
      expect(existsSync(fullPath), `缺少动作文件 ${entry.file}`).toBe(true);
      const raw = readFileSync(fullPath);
      expect(raw.includes(13), `${entry.file} 含 CRLF 换行，违反 LF 哈希一致性`).toBe(false);
      const digest = createHash('sha256').update(raw).digest('hex');
      expect(digest).toBe(entry.sha256);
      expect(entry.qa.passed).toBe(true);
      expect(entry.qa.maxSolePenetrationM).toBeLessThanOrEqual(0.025);
      expect(entry.qa.maxWristStepDeg).toBeLessThanOrEqual(38);
    }
  });
});
