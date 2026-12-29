"""将 6800 已处理的 Item43/45 套件同步至当前工程的忽略目录，不修改母版。"""
import json
import os
from pathlib import Path
import shutil
import struct

root = Path(os.environ['LEGENDARY_ASSETS_ROOT'])
work = root / 'work/item43-sample-corner'
ph = root / 'environments/polyhaven'
processed = work / 'processed'
target = Path(__file__).resolve().parent / 'Assets/WuxiaGame/Art/Local/Corner45'
target.mkdir(exist_ok=True, parents=True)
lines = []


def copy(source, name):
    if not source:
        return ''
    dest = target / (name + source.suffix)
    if not dest.exists() or dest.stat().st_size != source.stat().st_size or dest.stat().st_mtime < source.stat().st_mtime:
        shutil.copy2(source, dest)
    return dest.name


def embedded_maps(folder, model):
    # 仅查 GLB 材质索引，纹理已由外置管线解包。
    with next(folder.rglob('*.glb')).open('rb') as stream:
        stream.seek(12)
        size, _ = struct.unpack('<II', stream.read(8))
        doc = json.loads(stream.read(size))

    def image(slot):
        if not slot:
            return None
        index = slot['index']
        src = doc['images'][doc['textures'][index]['source']]
        suffix = '.png' if src['mimeType'] == 'image/png' else '.jpg'
        return processed / f'{model}{index}{suffix}'

    for mat in doc['materials']:
        pbr = mat.get('pbrMetallicRoughness', {})
        yield mat['name'], [image(pbr.get('baseColorTexture')), image(mat.get('normalTexture')),
                            image(pbr.get('metallicRoughnessTexture'))]


def maps_for(model, folder, manifest):
    if model in ('A2', 'D4'):
        yield from embedded_maps(folder, model)
        return
    tex = {p.stem.lower(): p for p in folder.rglob('*') if p.suffix.lower() in ('.jpg','.jpeg','.png','.tga')}
    if model == 'A3':
        yield 'Default', [tex['rgba'], None, None]
        return
    for key, slots in json.loads(manifest.read_bytes()).items():
        maps = [None] * 3
        if model == 'C3':
            maps = [tex['material_3_mat_color-material_3_mat_opacity'], tex['foliage_cattails_normal'], None]
        else:
            for _, file, links in slots:
                k = Path(file).stem.lower()
                source = tex.get(k) or tex.get(k + '.tga')
                if not source:
                    continue
                if 'Base Color' in links or 'diff' in k or 'basecolor' in k:
                    maps[0] = source
                elif any(s in k for s in ('normal','nor_gl','nrm')):
                    maps[1] = source
                elif '_arm' in k:
                    maps[2] = source
        yield key, maps


channels = ('Color', 'Normal', 'ORM')
for f in sorted(processed.glob('*.fbx')):
    repaired = work / 'repair' / f.name
    copy(repaired if repaired.exists() else f, f.stem)
for p in sorted(processed.glob('*.materials')):
    model = p.stem
    folder = next((work / 'raw').glob(model + '_*'), ph / 'models')
    for i, (key, maps) in enumerate(maps_for(model, folder, p)):
        names = [copy(f, f'{model}{i}{s}') for f, s in zip(maps, channels)]
        lines.append('|'.join([model, key] + names))
for name, source in [('Tile','stone_tiles_02'), ('Bank','mossy_cobblestone'), ('Roof','grey_roof_tiles_02')]:
    folder = ph / 'textures-4k' / source
    names = [copy(next(folder.glob(f'*_{k}_4k.jpg')), name + s)
             for k, s in zip(('diff','nor_gl','arm'), channels)]
    lines.append('|'.join([name, name] + names))
for file in ('Ridge.fbx', 'Silk.fbx', 'Silk0.png'):
    copy(work / 'repair' / file, Path(file).stem)
copy(work / 'raw/C5_hero_bamboo/source/tex/P3DA_BambooLeaf1_T.jpg', 'BambooMask')
copy(work / 'raw/C1_free_bamboo_set/textures/bambooalpha_opacity.tga.png', 'BranchMask')
(target / 'maps.txt').write_text('\n'.join(lines), encoding='utf8')
