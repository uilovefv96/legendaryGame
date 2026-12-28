"""从 A01 v1 与两份已归档的 Studio 模型构建独立的评审母版。"""
import hashlib
import json
import random
import sys
from math import cos, pi, sin
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from blender_cycles import configure_cycles  # noqa: E402


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_prop(asset, label):
    folder = source / asset
    record = json.loads((folder / 'record.json').read_text(encoding='utf-8'))
    path = folder / 'model.glb'
    assert record['id'] == asset and record['state'] == 'archived'
    assert digest(path) == record['glb']['sha256']
    old = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(path), import_pack_images=True)
    obj, = set(scene.objects) - old
    assert obj.type == 'MESH' and obj.data.uv_layers and len(obj.data.materials) == 1
    assert len(obj.data.polygons) == record['glb']['triangles']
    obj.name = label
    obj['asset_id'] = asset
    obj['sha256'] = record['glb']['sha256']
    obj['origin'] = record['source']
    obj.data.name = label
    obj.active_material.name = label
    print(asset, '尺寸', tuple(obj.dimensions), '贴图', [tuple(n.image.size) for n in
          obj.active_material.node_tree.nodes if n.type == 'TEX_IMAGE'])
    return obj


def tint(obj, saturation, value, glow=0):
    tree = obj.active_material.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    color = bsdf.inputs['Base Color']
    tone = tree.nodes.new('ShaderNodeHueSaturation')
    tone.location = bsdf.location + Vector((-255, 410))
    tone.inputs['Saturation'].default_value = saturation
    tone.inputs['Value'].default_value = value
    tree.links.new(color.links[0].from_socket, tone.inputs['Color'])
    tree.links.new(tone.outputs[0], color)
    if glow:
        tree.links.new(tone.outputs[0], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = glow


def weather(material, scale, threshold, tint_color, damp=False):
    """以世界米制采样，墙面水痕跨越相邻砖块，潮印随离地高度衰减。"""
    tree = material.node_tree
    link = tree.links.new
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    base = bsdf.inputs['Base Color']
    position = next(n for n in tree.nodes if n.type == 'NEW_GEOMETRY').outputs['Position']
    noise = tree.nodes.new('ShaderNodeTexNoise')
    noise.location = -900, 850
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = 8
    noise.inputs['Roughness'].default_value = .73
    link(position, noise.inputs['Vector'])
    mask = tree.nodes.new('ShaderNodeValToRGB')
    mask.location = -620, 850
    mask.color_ramp.elements[0].position = threshold
    mask.color_ramp.elements[1].position = threshold + .065
    link(noise.outputs['Fac'], mask.inputs['Fac'])
    blend = tree.nodes.new('ShaderNodeMixRGB')
    blend.location = -80, 680
    blend.inputs[2].default_value = (*tint_color, 1)
    link(base.links[0].from_socket, blend.inputs[1])
    if damp:
        xyz = tree.nodes.new('ShaderNodeSeparateXYZ')
        xyz.location = -900, 1130
        link(position, xyz.inputs[0])
        falloff = tree.nodes.new('ShaderNodeMapRange')
        falloff.location = -580, 1210
        falloff.inputs['From Max'].default_value = 1.55
        falloff.inputs['To Min'].default_value = .67
        falloff.inputs['To Max'].default_value = 0
        link(xyz.outputs['Z'], falloff.inputs['Value'])
        mul = tree.nodes.new('ShaderNodeMath')
        mul.location = -300, 1050
        mul.operation = 'MULTIPLY'
        link(falloff.outputs[0], mul.inputs[0])
        link(mask.outputs[0], mul.inputs[1])
        link(mul.outputs[0], blend.inputs[0])
    else:
        link(mask.outputs[0], blend.inputs[0])
    link(blend.outputs[0], base)


def place(obj, scale, positions, top=False):
    # 以底座或挂环为锚点。导入的 glTF 已转为 Z 朝上，正面朝 -Y。
    bounds = [Vector(v) for v in obj.bound_box]
    center = sum(bounds, Vector()) / 8
    center.z = (max if top else min)(v.z for v in bounds)
    local = Matrix.Diagonal((*scale, 1)) @ Matrix.Translation(-center)
    for i, (x, y, z, angle) in enumerate(positions):
        instance = obj if i == 0 else obj.copy()
        if i:
            scene.collection.objects.link(instance)
        instance.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(angle, 4, 'Z') @ local


def remove_old_lamps():
    # 两盏旧灯和门楼共用一个网格。按独立连通部件筛选，保留木挑杆、斗拱和门柱。
    mesh = next(o.data for o in scene.objects if o.name.startswith('门楼 · 朱漆'))
    bm = bmesh.new()
    bm.from_mesh(mesh)
    remaining = set(bm.verts)
    discard = []
    while remaining:
        part = [remaining.pop()]
        for v in part:
            for edge in v.link_edges:
                other = edge.other_vert(v)
                if other in remaining:
                    remaining.remove(other)
                    part.append(other)
        if all(abs(v.co.x + 6.12) < .23 and abs(abs(v.co.y + 1) - 1.97) < .23
               and 2.03 < v.co.z < 3.01 for v in part):
            discard.extend(part)
    assert len(discard) == 2 * (20 + 180 + 40 + 20 + 12 * 8 * 10), len(discard)
    bmesh.ops.delete(bm, geom=discard, context='VERTS')
    bm.to_mesh(mesh)
    bm.free()


def doorstep():
    # 在原四级踏步上铺分缝压顶石，踏面前缘略探出，避免斜视下连成斜坡。
    for step in range(4):
        for j in range(4):
            bpy.ops.mesh.primitive_cube_add(size=1, location=(-6.68 + .35 * step,
                -1 + (j - 1.5) * .872, .60 - .15 * step + .012))
            slab = bpy.context.object
            slab.name = '门楼 · 磨边踏步'
            slab.dimensions = (.375, .86, .045)
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            bevel = slab.modifiers.new('磨损倒角', 'BEVEL')
            bevel.width, bevel.segments = .011, 2
            slab.data.materials.append(bpy.data.materials['磨边' if (j + step) % 3 else '石雕'])

    rng = random.Random(2701)
    vertices, faces = [], []
    # 只在墙根和基座背风处积叶，避开主街与门洞。
    for x, y, along_wall in [(-3, 5.74, True), (6.9, 5.72, True), (-5.65, -4.65, False),
                             (-5.76, 3.04, False), (-1.9, 4.24, True), (6.4, 4.24, True)]:
        for _ in range(36):
            a, b = rng.gauss(0, .46), rng.gauss(0, .13)
            p = Vector((x + (a if along_wall else b), y + (b if along_wall else a), rng.uniform(.007, .017)))
            angle = rng.random() * 2 * pi
            u = Vector((cos(angle), sin(angle), 0)) * rng.uniform(.038, .086)
            v = Vector((-u.y, u.x, .016)) * .47
            start = len(vertices)
            vertices.extend((p-u, p-v, p+u, p+v, p+Vector((0, 0, .014))))
            faces.extend((start+i, start+(i+1)%4, start+4) for i in range(4))
    mesh = bpy.data.meshes.new('积叶')
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(bpy.data.materials['旧铜'])
    mesh.materials.append(bpy.data.materials['榆木'])
    for poly in mesh.polygons:
        poly.material_index = (poly.index // 4) % 2
    scene.collection.objects.link(bpy.data.objects.new('墙根 · 积叶', mesh))


assert bpy.app.background
original = Path(bpy.data.filepath)
assert original.name == 'A01-court-v1.blend'
scene = bpy.context.scene
source = original.parents[3] / 'source/hunyuan'
out = Path(sys.argv[sys.argv.index('--out') + 1]).resolve()
out.mkdir(parents=True, exist_ok=False)
camera = scene.camera
for old in list(scene.objects):
    if old.name.startswith('石狮 · '):
        bpy.data.objects.remove(old, do_unlink=True)
remove_old_lamps()
lion = load_prop('prop-stone-lion-v1', '石狮 · 青石镇门')
tint(lion, .32, 2.32, .05)
# 各向缩放限制基座进深，脚下轻微埋入铺石，保持可见雕像约 2.3 米高。
place(lion, (2.65, 2.03, 2.67), [(-1.35, 5, -.015, 0), (6.05, 5, -.015, 0),
                               (-6, -3.7, -.015, pi/2), (-6, 1.7, -.015, pi/2)])
lamp = load_prop('prop-silk-lantern-v1', '门楼 · 暗朱旧绢')
tint(lamp, 1.22, 1.7, 1.25)
place(lamp, (.8, .8, .8), [(-6.02, -2.97, 2.84, 0), (-6.02, .97, 2.84, pi)], top=True)
# 旧吊杆在斗拱下截止。补一小段铜吊钩，并以庭院反射光照亮门板和踏步。
for y in (-2.97, .97):
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=.017, depth=.22, location=(-6.02, y, 2.91))
    hook = bpy.context.object
    hook.name = '门楼 · 铜吊钩'
    hook.data.materials.append(bpy.data.materials['旧铜'])
light = bpy.data.lights.new('院门反射光', 'AREA')
light.energy, light.size, light.color = 64, 4.2, (1, .83, .67)
bounce = bpy.data.objects.new('院门反射光', light)
scene.collection.objects.link(bounce)
bounce.location = (-4, -1, 2.8)
bounce.rotation_euler = Vector((-2.6, 0, -1.35)).to_track_quat('-Z', 'Y').to_euler()
# 路缘、台阶和墙砖原本共用材质，仅给墙面副本加潮痕。
wall = next(o for o in scene.objects if o.name.startswith('城墙 ·'))
for slot in wall.material_slots:
    if slot.material.name.startswith('城砖'):
        slot.material = slot.material.copy()
        slot.material.name = '墙根潮砖'
        weather(slot.material, 1.9, .436, (.044, .049, .024), damp=True)
for mat in bpy.data.materials:
    if mat.name.startswith('黛瓦'):
        weather(mat, 2.7, .578, (.11, .105, .061))
    elif mat.name in ('旧朱漆', '墙灰'):
        weather(mat, 3.4, .575, (.295, .229, .151))
    elif mat.name.startswith('磨面青石'):
        weather(mat, 5, .584, (.327, .306, .261))
doorstep()
scene.camera = camera
scene.render.filepath = '//review-####'
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'A01-props-v1.blend'), compress=True)
scene.render.filepath = str(out / 'review.png')
configure_cycles(scene)
bpy.ops.render.render(write_still=True)
