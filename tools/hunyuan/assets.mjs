import { hash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

export const sha256 = bytes => hash('sha256', bytes, 'hex');
export const MiB = 1024 * 1024;

export function check(condition, message) {
  if (!condition) throw new Error(message);
}

export function readBounded(file, limit) {
  const info = statSync(file);
  check(info.isFile() && info.size > 0 && info.size <= limit, `需要非空文件，最大 ${limit / MiB} MiB`);
  return readFileSync(file);
}

export function imageType(bytes) {
  if (bytes.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'png';
  if (bytes.toString('hex', 0, 3) === 'ffd8ff') return 'jpg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  throw new Error('图片文件头不是 PNG、JPEG 或 WebP');
}

// 只接收内嵌资源的 GLB 2.0 三角网格。统计基于网格定义，不重复计算节点实例。
export function inspectGlb(bytes) {
  const u32 = offset => bytes.readUInt32LE(offset);
  check(bytes.length >= 32 && u32(0) === 0x46546c67 && u32(4) === 2 && u32(8) === bytes.length,
    'GLB 文件头或长度错误');
  const bin = 20 + u32(12);
  check(u32(16) === 0x4e4f534a && bin % 4 === 0 && bin + 8 <= bytes.length &&
    u32(bin + 4) === 0x004e4942 && u32(bin) % 4 === 0 && bin + 8 + u32(bin) === bytes.length,
    'GLB 的 JSON 或 BIN 块异常');
  let doc;
  try { doc = JSON.parse(bytes.toString('utf8', 20, bin)); }
  catch { throw new Error('GLB 元数据无法解析'); }
  const buffer = doc?.buffers?.[0];
  check(doc?.asset?.version === '2.0' && doc.buffers?.length === 1 && buffer && buffer.uri === undefined &&
    Number.isSafeInteger(buffer.byteLength) && buffer.byteLength > 0 &&
    u32(bin) >= buffer.byteLength && u32(bin) - buffer.byteLength < 4, 'GLB 缺少自包含二进制缓冲区');
  const views = doc.bufferViews ?? [];
  for (const view of views) {
    const offset = view.byteOffset ?? 0;
    check(view.buffer === 0 && Number.isSafeInteger(offset) && offset >= 0 &&
      Number.isSafeInteger(view.byteLength) && view.byteLength > 0 && offset + view.byteLength <= buffer.byteLength,
      'GLB 缓冲区越界');
  }
  for (const image of doc.images ?? []) {
    check(image.uri === undefined && views[image.bufferView], '贴图未内嵌或引用无效');
  }
  function accessor(index, type) {
    const item = doc.accessors?.[index];
    check(item?.type === type && Number.isSafeInteger(item.count) && item.count > 0 && views[item.bufferView],
      'GLB 网格数据引用无效或需要额外解码');
    const view = views[item.bufferView];
    const size = type === 'VEC3' ? (item.componentType === 5126 ? 12 : 0)
      : ({ 5121: 1, 5123: 2, 5125: 4 })[item.componentType];
    const start = item.byteOffset ?? 0;
    const stride = view.byteStride ?? size;
    check(size && Number.isSafeInteger(start) && start >= 0 && Number.isSafeInteger(stride) && stride >= size &&
      start + (item.count - 1) * stride + size <= view.byteLength, 'GLB 顶点或索引范围异常');
    return item.count;
  }
  let triangles = 0;
  const positions = new Map();
  for (const mesh of doc.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const position = primitive.attributes?.POSITION;
      positions.set(position, accessor(position, 'VEC3'));
      const count = primitive.indices === undefined ? positions.get(position) : accessor(primitive.indices, 'SCALAR');
      check((primitive.mode ?? 4) === 4 && count % 3 === 0, '只支持三角形网格');
      triangles += count / 3;
    }
  }
  check(triangles > 0, 'GLB 无可用网格');
  return {
    bytes: bytes.length, sha256: sha256(bytes), triangles,
    vertices: [...positions.values()].reduce((sum, n) => sum + n, 0),
    meshes: doc.meshes.length, materials: doc.materials?.length ?? 0, images: doc.images?.length ?? 0,
  };
}
