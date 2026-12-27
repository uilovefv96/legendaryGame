import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('modular-male-01 真实 GLB 产物与清单一致性', () => {
  it('全部 20 件模块化 GLB 存在、带 glTF 魔数且与清单字节数一致', () => {
    const pubRoot = resolve(process.cwd(), 'visual-a01/modular-male-01');
    const manifest = JSON.parse(readFileSync(resolve(pubRoot, 'manifest.json'), 'utf8'));
    const entries = Object.values(manifest.parts);
    expect(entries.length).toBeGreaterThanOrEqual(20);
    for (const entry of entries) {
      const fullPath = resolve(pubRoot, entry.file);
      expect(existsSync(fullPath), `缺少文件 ${entry.file}`).toBe(true);
      const buf = readFileSync(fullPath);
      expect(buf.length).toBe(entry.bytes);
      expect(buf.toString('ascii', 0, 4)).toBe('glTF');
    }
  });
});
