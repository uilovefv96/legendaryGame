"""冻结 A01 离线客户端、生成脚本与母版，不依赖 Git 工作树已提交。"""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys

from kit.assets_root import ASSETS_ROOT as assets

repo = Path(__file__).resolve().parents[2]


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def files():
    # 仅纳入运行源码与指定配置，不收集环境覆盖、构建缓存、聊天视频等。
    web = repo / 'game-web-client'
    for folder in [web / 'src', web / 'public', web / 'e2e', web / 'visual-a01', repo / 'tools/map-pipeline', repo / 'docs', repo / 'plan']:
        for path in sorted(folder.rglob('*')):
            if path.is_file() and '__pycache__' not in path.parts:
                yield path
    for name in ['AGENTS.md', '.gitignore', '.env.example', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'index.html', 'tsconfig.json', 'vite.config.ts']:
        yield web / name
    yield from sorted(web.glob('playwright*.ts'))
    for name in ['assets-root.mjs', 'character/README.md', 'character/build_qingshan.py', 'character/court_swordsman.py',
                 'hunyuan/assets.mjs', 'hunyuan/cli.mjs', 'hunyuan/example.json', 'hunyuan/jobs.mjs',
                 'hunyuan/pipeline.test.mjs', 'hunyuan/plan.mjs', 'hunyuan/repair_tangents.mjs', 'hunyuan/tokenhub.mjs']:
        yield repo / 'tools' / name
    # 只带可共享的模板和脚本，绝不递归打包本机 .codex 目录。
    for name in ['README.md', 'AGENTS.md', '.gitignore', '.codex/config.example.toml',
                 'scripts/check-workstation.ps1', '.agents/skills/proto-sync/SKILL.md', '.cbmignore']:
        yield repo / name
    for name in ['blockout.py', 'court-v1.py', 'A01-layout-v1.blend', 'A01-court-v1.blend', 'layers.py']:
        yield assets / 'maps/city/A01' / name
    # 仅收录本次已保存的评审母版与 CC0 底网。云端任务记录及其余工作目录不随包分发。
    if '--court' in sys.argv[3:]:
        yield assets / 'maps/city/A01/props-r4/A01-props-v1.blend'
        yield assets / 'work/legendary-mpfb-base.obj'


def freeze(folder):
    folder.mkdir(parents=True, exist_ok=False)
    records = {}
    for source in files():
        # 跨盘工作树和资产盘在快照内恢复为标准同级目录。
        if source.is_relative_to(repo):
            relative = Path('legendaryGame') / source.relative_to(repo)
        else:
            relative = Path('legendaryGame-assets') / source.relative_to(assets)
        target = folder / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        checksum = digest(source)
        shutil.copy2(source, target)
        records[relative.as_posix()] = checksum
    data = dict(scene='A01', revision=folder.name, baseCommit=subprocess.check_output(
        ['git', 'rev-parse', 'HEAD'], cwd=repo, text=True).strip(),
        scope='本地工作副本，含未提交文件；内部复现，非发布许可',
        sha256=records)
    (folder / 'manifest.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')


def verify(folder):
    records = json.loads((folder / 'manifest.json').read_text(encoding='utf-8'))['sha256']
    if not records:
        raise SystemExit('空清单')
    for name, expected in records.items():
        path = (folder / name).resolve()
        if not path.is_relative_to(folder) or not path.is_file() or digest(path) != expected:
            raise SystemExit(f'文件缺失或与修订不符：{name}')
    print(f'{folder.name} 校验通过：{len(records)} 个文件')


def compare(folder):
    # 只用于同机、同浏览器、同截图设置的恢复演练。跨显卡差异应另行人工复核。
    for lens in ('base', 'wide'):
        for width in (1920, 2560):
            name = f'{lens}-{width}.jpg'
            baseline = folder / 'docs/art-review/S1-A01' / name
            matches = list((folder / 'game-web-client/test-results/visual').rglob(name))
            if len(matches) != 1 or digest(matches[0]) != digest(baseline):
                raise SystemExit(f'实拍缺失、重复或需复核：{name}')
            print(f'一致：{name}')


if __name__ == '__main__':
    if len(sys.argv)<3 or sys.argv[1] not in ('freeze', 'verify', 'compare') or (
            sys.argv[3:] and not (sys.argv[1]=='freeze' and sys.argv[3:]==['--court'])):
        raise SystemExit('用法：python snapshot_a01.py freeze 快照目录 [--court]，verify 快照目录，或 compare 代码根目录')
    output = Path(sys.argv[2]).resolve()
    if sys.argv[1] == 'compare':
        compare(output)
        sys.exit(0)
    if sys.argv[1] == 'freeze':
        if output.is_relative_to(repo):
            raise SystemExit('请在代码仓库外冻结资产')
        freeze(output)
    verify(output)
