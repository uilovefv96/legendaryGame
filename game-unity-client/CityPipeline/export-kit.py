"""在 Blender 离线复用仓库配方；按原型导出米制局部网格，运行时实例共享。"""
import bpy
import json
import random
import struct
import sys
from pathlib import Path

client = Path(__file__).resolve().parents[1]
source = client.parent / 'tools/map-pipeline'
sys.path.insert(0, str(source))
from kit.building_kit import (assemble_building_from_recipe, assemble_city_feature,
                              build_city_material_palette, load_building_recipe)

out = client / 'Assets/WuxiaGame/Art/Local/City'
out.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
palette = build_city_material_palette()


def export(col, key):
    # 原始扫描资产可能有百万面。保留套件的程序化枝叶，跳过重复扫描树与岸石。
    objects = []
    for obj in col.objects:
        if obj.type != 'MESH' or not obj.material_slots:
            continue
        name = obj.material_slots[0].material.name
        if name.startswith('cc0_city_'):
            continue
        if key == 'wooden_gallery_bridge' and not obj.name.endswith(('_Timber', '_Roof', '_Detail')):
            continue
        if name.startswith('hy_'):
            obj.modifiers.clear()
            dec = obj.modifiers.new('Preview budget', 'DECIMATE')
            dec.ratio = min(1, (4200 if 'lion' in name else 950) / len(obj.data.polygons))
        objects.append(obj)
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    chunks = []
    for obj in objects:
        ev = obj.evaluated_get(graph)
        mesh = ev.to_mesh()
        mesh.calc_loop_triangles()
        coords = [ev.matrix_world @ v.co for v in mesh.vertices]
        # 变换到 Unity Y-up；交换 Y/Z 后反转绕序。
        indices = {}
        for tri in mesh.loop_triangles:
            a, b, c = tri.vertices
            mat = obj.material_slots[tri.material_index].material.name.split('.')[0]
            if key == 'wooden_gallery_bridge':
                mid = (coords[a]+coords[b]+coords[c])/3
                if mid.z < 1.5 and abs(mid.x) < 3.55:
                    continue
                if 'Ceramic' in mat:
                    continue
            indices.setdefault(mat, []).extend((a,c,b))
        for mat, ids in indices.items():
            remap = {v: i for i,v in enumerate(sorted(set(ids)))}
            points = [coords[v] for v in remap]
            # 石拱券上沿不得穿出连续桥面。通行层由统一高度函数在 Unity 生成。
            if key == 'arch_bridge' and 'Rails' not in obj.name:
                from math import cos, pi
                for v in points:
                    v.z = min(v.z, 1.35*cos(min(1,abs(v.x)/4.1)*pi/2)-.025)
            xyz = [x for p in points for x in (p.x,p.z,p.y)]
            chunks.append(mat.encode('ascii')+b'\0'+struct.pack('<ii',len(points),len(ids))+
                          struct.pack('<%df'%len(xyz),*xyz)+struct.pack('<%di'%len(ids),*(remap[i] for i in ids)))
        ev.to_mesh_clear()
    assert chunks, key
    data = struct.pack('<i',len(chunks))+b''.join(chunks)
    (out / (key+'.bytes')).write_bytes(data)
    print('PREFAB',key,len(data),flush=True)


seen = set()
for p in sorted((client.parent/'game-web-client/visual-a01/regions').glob('city-a0[1-6]/region.meta.json')):
    region = json.loads(p.read_text(encoding='utf8'))
    recipe = json.loads((source/'recipes/regions'/(region['regionId']+'.json')).read_text(encoding='utf8'))
    for f in recipe['buildings'] + region['features'] + [dict(kind='stone_well',instanceId='well',params={}),dict(kind='bamboo_grove',instanceId='bamboo',params={})]:
        key = f.get('recipe') or f['kind']
        if key in seen:
            continue
        seen.add(key)
        col = bpy.data.collections.new(key)
        bpy.context.scene.collection.children.link(col)
        if 'recipe' in f:
            assemble_building_from_recipe(col,load_building_recipe(key,f.get('overrides')),mats=palette)
        else:
            assemble_city_feature(col,dict(f,pos=[0,0,0],rotDeg=0),mats=palette,rng=random.Random(17))
        export(col,key)
