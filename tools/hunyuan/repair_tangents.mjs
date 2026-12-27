// 仅处理 glTF Transform 生成的单网格、交错 float32 顶点流。退化 UV 处没有唯一切线，
// 以不接近平行的坐标轴构造垂直于法线的单位向量，保留有效切线和已有手性。
import { writeFileSync } from 'node:fs';
import { check, inspectGlb, MiB, readBounded } from './assets.mjs';

const [, , source, out] = process.argv;
check(source && out, '用法：node tools/hunyuan/repair_tangents.mjs <输入.glb> <新修订.glb>');
const bytes = readBounded(source, 256 * MiB);
inspectGlb(bytes);
const end = 20 + bytes.readUInt32LE(12);
const doc = JSON.parse(bytes.toString('utf8', 20, end));
check(doc.meshes.length === 1 && doc.meshes[0].primitives.length === 1, '仅支持单个网格图元');
const { NORMAL, TANGENT } = doc.meshes[0].primitives[0].attributes;
const n = doc.accessors[NORMAL], t = doc.accessors[TANGENT];
check(n?.type === 'VEC3' && t?.type === 'VEC4' && n.componentType === 5126 && t.componentType === 5126 &&
  n.count === t.count && n.bufferView === t.bufferView && !n.sparse && !t.sparse, '需要交错的浮点法线与切线');
const view = doc.bufferViews[t.bufferView];
const stride = view.byteStride;
const offset = end + 8 + (view.byteOffset ?? 0);
check(stride === 48 && n.byteOffset === 12 && t.byteOffset === 32 && t.count * stride === view.byteLength,
  '顶点布局必须为位置、法线、UV、切线');
let repaired = 0;
for (let i = 0; i < t.count; i++) {
  const vertex = offset + i * stride;
  const to = vertex + t.byteOffset;
  const vector = start => [0, 4, 8].map(k => bytes.readFloatLE(start + k));
  if (Math.hypot(...vector(to)) > 1e-6) continue;
  const [x, y, z] = vector(vertex + n.byteOffset);
  const axis = Math.abs(z) < .9 ? [-y, x, 0] : [0, -z, y];
  const length = Math.hypot(...axis);
  check(length > 1e-6, '法线退化，需人工修模');
  axis.forEach((v, k) => bytes.writeFloatLE(v / length, to + k * 4));
  repaired++;
}
writeFileSync(out, bytes, { flag: 'wx' });
console.log(`修复 ${repaired} 个退化切线，输出后仍须独立执行 gltf-transform validate`);
