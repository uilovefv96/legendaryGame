/**
 * Legendary Online 自动化仓库健康体检脚本（Doc-Gardening & Repo Hygiene Gate）。
 *
 * 检查项：
 *   1. docs/ 根目录严格白名单（仅允许 README.md 与 00-项目全景与工具能力总览.md，禁止继续平铺）；
 *   2. 三大机读硬契约与全部项目级 .agents/skills/<name>/SKILL.md 存在且 schema / frontmatter 合法；
 *   3. 全仓所有 Markdown 文档内部相对链接 100% 可达（0 断链）；
 *   4. Git 追踪文件安全与体积体检（禁止追踪 .env.local / rclone.conf / 私钥文件，阻断新增未走 LFS 的超限文件 > 2 MB）。
 *
 * 用法：node scripts/check-repo-hygiene.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '..');
const errors = [];
const warnings = [];

function relPath(p) {
  return relative(repoRoot, p).replaceAll('\\', '/');
}

// 1. 校验 docs/ 根目录白名单（防平铺膨胀）
const docsRoot = join(repoRoot, 'docs');
const ALLOWED_DOCS_ROOT_FILES = new Set(['README.md', '00-项目全景与工具能力总览.md']);
const ALLOWED_DOCS_ROOT_DIRS = new Set([
  '01-产品与设计',
  '02-技术架构与协议',
  '03-工业化生产管线',
  '04-运行与交接手册',
  'art-review',
  '05-历史归档',
]);

for (const entry of readdirSync(docsRoot, { withFileTypes: true })) {
  if (entry.isDirectory()) {
    if (!ALLOWED_DOCS_ROOT_DIRS.has(entry.name)) {
      errors.push(`docs/ 下存在未登记子目录: docs/${entry.name}/`);
    }
  } else if (!ALLOWED_DOCS_ROOT_FILES.has(entry.name)) {
    errors.push(`docs/ 根目录禁止平铺新文件（请归入 01~05 中文子目录）: docs/${entry.name}`);
  }
}

// 2. 校验三大机读硬契约与项目级 Skills
const CONTRACTS = [
  ['tools/map-pipeline/world-contract.json', 'legendary.world.contract.v1'],
  ['tools/asset-pipeline/character-contract.json', 'legendary.character.contract.v1'],
  ['tools/motion-pipeline/motion-contract.json', 'legendary.motion.contract.v1'],
];
for (const [file, expectedSchema] of CONTRACTS) {
  const full = join(repoRoot, file);
  if (!existsSync(full)) {
    errors.push(`缺少核心机读契约: ${file}`);
    continue;
  }
  const data = JSON.parse(readFileSync(full, 'utf8'));
  if (data.schema !== expectedSchema) {
    errors.push(`契约 schema 不匹配 (${file}): got=${data.schema}, expected=${expectedSchema}`);
  }
}

const UNITY6_CORE_SKILLS = [
  'unity6-urp-wuxia',
  'wuxia-3d-world-pipeline',
  'wuxia-character-and-combat',
  'dual-machine-unity-ops',
];
const REQUIRED_SKILLS = [
  'repo-governance',
  'proto-sync',
  ...UNITY6_CORE_SKILLS,
  // 历史 2.5D/Three.js 封存 Skills：暂保留原位以兼容历史文档引用
  'map-region-pipeline',
  'character-asset-pipeline',
  'motion-combat-bake',
  'visual-qa-loop',
];
const verifiedSkills = new Set();
for (const skill of REQUIRED_SKILLS) {
  const sp = join(repoRoot, '.agents/skills', skill, 'SKILL.md');
  if (!existsSync(sp)) {
    errors.push(`缺少项目级 Skill: .agents/skills/${skill}/SKILL.md`);
    continue;
  }
  const text = readFileSync(sp, 'utf8');
  if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) {
    errors.push(`Skill 缺少 YAML frontmatter: .agents/skills/${skill}/SKILL.md`);
    continue;
  }
  verifiedSkills.add(skill);
}

// 3. 全仓 Markdown 相对路径链接 0 断链校验
const unityRoot = join(repoRoot, 'game-unity-client');
const unityGenerated = new Set(['Library', 'Temp', 'Obj', 'Logs', 'UserSettings', 'Builds', 'MemoryCaptures']);
function collectMarkdownFiles(dir, out = []) {
  const SKIP_DIRS = new Set(['.git', 'node_modules', 'target', 'dist', 'test-results', '.idea', 'assets-raw']);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      // 只排除 Unity 工程根下的生成目录，保留其他同名目录及 Git 文件体积检查。
      if (dir === unityRoot && unityGenerated.has(entry.name)) continue;
      collectMarkdownFiles(join(dir, entry.name), out);
    } else if (entry.name.endsWith('.md')) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

const mdFiles = collectMarkdownFiles(repoRoot);
const LINK_RE = /!?\[[^\]]*\]\(([^)]+)\)/g;
let totalLinksChecked = 0;

for (const mdFile of mdFiles) {
  const raw = readFileSync(mdFile, 'utf8');
  // 剥离围栏代码块（``` 与 ~~~）与行内代码片段，避免误判代码示例/PowerShell 语法中的伪路径
  const stripped = raw
    .replace(/```[\s\S]*?```/g, '')
    .replace(/~~~[\s\S]*?~~~/g, '')
    .replace(/`[^`\n]+`/g, '');
  const lines = stripped.split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const match of line.matchAll(LINK_RE)) {
      const targetRaw = match[1].trim().split(/\s+/)[0].replace(/^<|>$/g, '');
      if (
        !targetRaw ||
        targetRaw.startsWith('#') ||
        /^(https?:|mailto:|file:|data:)/i.test(targetRaw)
      ) {
        continue;
      }
      const [pathPart] = targetRaw.split('#');
      if (!pathPart) continue;
      totalLinksChecked++;
      let decoded = pathPart;
      try {
        decoded = decodeURIComponent(pathPart);
      } catch {
        // 保留原字符串
      }
      const resolvedTarget = decoded.startsWith('/')
        ? join(repoRoot, decoded.slice(1))
        : resolve(dirname(mdFile), decoded);
      if (!existsSync(resolvedTarget)) {
        errors.push(`断链 ${relPath(mdFile)}:${idx + 1} -> (${targetRaw})`);
      }
    }
  });
}

// 4. Git 追踪文件体检（拦截敏感凭据与未压缩超大源资产）
const trackedRaw = execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot }).toString('utf8');
const trackedFiles = trackedRaw.split('\0').filter(Boolean);
const FORBIDDEN_TRACKED_RE = /(^|\/)(\.env\.local|rclone\.conf|id_rsa|id_ed25519|\.codex\/config\.toml)$/i;
const MAX_TRACKED_BYTES = 2 * 1024 * 1024;
// 仅保留 9512294 已超限且仍存在的历史路径（已清理已移除旧 game-client/ 的幽灵条目），禁止向白名单新增条目。
const LEGACY_LARGE_FILE_ALLOWLIST = new Set([
  'docs/art-review/S1-A01/finish-v1.png',
  'docs/art-review/S1-heroes/A-jian-v1.png',
  'docs/art-review/S1-heroes/B-dao-v1.png',
  'docs/art-review/S1-heroes/jian-b1/liuyun.mp4',
  'docs/art-review/S1-heroes/jian-q1/q1.mp4',
  'docs/art-review/S1-heroes/jian-q1/q2.mp4',
  'docs/art-review/S1-heroes/jian-r1/slash.mp4',
  'docs/art-review/S1-heroes/shared-motion.mp4',
  'docs/art-review/S1-heroes/v5/court.mp4',
  'docs/art-review/S1-heroes/v5/run.mp4',
  'docs/art-review/round-01/A01-v1.png',
  'docs/art-review/round-01/B01-v1.png',
  'game-web-client/public/assets/models/ally.glb',
  'game-web-client/public/assets/models/boss.glb',
  'game-web-client/public/assets/models/enemy.glb',
  'game-web-client/public/assets/models/hero.fbx',
  'game-web-client/public/assets/models/hero.glb',
  'game-web-client/public/assets/models/npc.glb',
  'game-web-client/visual-a01/court-v2/scene.png',
  'game-web-client/visual-a01/props/scene.png',
]);
const largeFiles = new Map();

for (const f of trackedFiles) {
  if (FORBIDDEN_TRACKED_RE.test(f)) {
    errors.push(`禁止追踪本机凭据/配置文件: ${f}`);
  }
  const full = join(repoRoot, f);
  if (!existsSync(full)) continue;
  const size = statSync(full).size;
  if (size > MAX_TRACKED_BYTES) largeFiles.set(f, size);
}

if (largeFiles.size) {
  // 批量查询，NUL 分隔可兼容中文、空格及换行文件名。每条记录为路径、属性名、属性值。
  const attrs = execFileSync('git', ['check-attr', '-z', '--stdin', 'filter'], {
    cwd: repoRoot,
    input: [...largeFiles.keys()].join('\0') + '\0',
    encoding: 'utf8',
  }).split('\0');
  const lfsFiles = new Set();
  for (let i = 0; i + 2 < attrs.length; i += 3) {
    if (attrs[i + 2] === 'lfs') lfsFiles.add(attrs[i]);
  }
  for (const [file, size] of largeFiles) {
    if (lfsFiles.has(file)) continue;
    const detail = `${file} (${size} 字节，超过 2 MB，未走 Git LFS)`;
    if (LEGACY_LARGE_FILE_ALLOWLIST.has(file)) warnings.push(`历史白名单: ${detail}`);
    else errors.push(`禁止新增超限文件: ${detail}`);
  }
}

const verifiedUnity6Skills = UNITY6_CORE_SKILLS.filter((s) => verifiedSkills.has(s));
console.log(
  `[repo-hygiene] 扫描 ${mdFiles.length} 份 Markdown、校验 ${totalLinksChecked} 条相对链接、校验 ${verifiedSkills.size}/${REQUIRED_SKILLS.length} 个 Skill（Unity 6 主力 ${verifiedUnity6Skills.length}/${UNITY6_CORE_SKILLS.length}: ${verifiedUnity6Skills.join(', ')}）、核对 ${trackedFiles.length} 个 Git 追踪文件`
);
if (warnings.length > 0) {
  console.log(`[repo-hygiene] 警告 (${warnings.length}):`);
  for (const w of warnings) console.log(`  - ${w}`);
}
if (errors.length > 0) {
  console.error(`[repo-hygiene] 发现 ${errors.length} 项违规:`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exitCode = 1;
} else {
  console.log('[repo-hygiene] 全部仓库结构、契约、Skill 与 0 断链检查通过！');
}
