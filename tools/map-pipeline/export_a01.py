"""在后台读取已标定的 A01 工程，不保存源文件；输出真实补底、受光参考和可见表面高度。"""
from pathlib import Path
import sys
import bpy

s = bpy.context.scene
assert bpy.app.background and Path(bpy.data.filepath).name == 'A01-court-v1.blend'
out = Path(sys.argv[sys.argv.index('--out') + 1]).resolve()
assert out.is_dir()
assert s.render.resolution_x == 1440 and s.render.resolution_y == 720 and s.camera.data.ortho_scale == 25
# 只向两侧补画，保持中心、竖向范围、每米像素和高度编码不变。
if '--wide' in sys.argv:
    if any(out.glob('*.png')):
        raise SystemExit('请为宽幅候选指定空目录')
    s.render.resolution_x = 1720
    s.camera.data.ortho_scale = 25 * 1720 / 1440
meshes = [o for o in s.objects if o.type == 'MESH']
visible = [o for o in meshes if o.visible_camera]

def render(name):
    s.render.filepath = str(out / (name + '.png'))
    bpy.ops.render.render(write_still=True)

# 完整场景保留真实投影，补底仅保留铺地和路缘。
render('scene')
for o in visible:
    o.visible_camera = o.name.startswith(('街面', '路缘'))
# 建筑内部无入射光，直接隐藏相机射线会留下黑洞。补底单独移除挡光体。
for o in meshes:
    o.hide_render = not o.visible_camera
render('floor')
for o in meshes:
    o.hide_render = False
mat = bpy.data.materials.new('中性漫反射')
mat.use_nodes = True
tree = mat.node_tree
bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
bsdf.inputs['Base Color'].default_value = (.48, .48, .48, 1)
bsdf.inputs['Roughness'].default_value = 1
bpy.context.view_layer.material_override = mat
s.render.resolution_percentage = 25
render('light')

# 线性高度图：地面为零，白色表示 12 米。45° 相机下可以恢复该像素的落脚基线。
for o in visible:
    o.visible_camera = True
s.render.resolution_percentage = 100
s.render.dither_intensity = 0
s.view_settings.view_transform = 'Raw'
s.cycles.use_denoising = False
s.cycles.samples = 4
geo = tree.nodes.new('ShaderNodeNewGeometry')
xyz = tree.nodes.new('ShaderNodeSeparateXYZ')
scale = tree.nodes.new('ShaderNodeMath')
scale.operation = 'DIVIDE'
scale.inputs[1].default_value = 12
emit = tree.nodes.new('ShaderNodeEmission')
output = next(n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL')
for a, b in [(geo.outputs['Position'], xyz.inputs[0]), (xyz.outputs['Z'], scale.inputs[0]),
             (scale.outputs[0], emit.inputs[0]), (emit.outputs[0], output.inputs['Surface'])]:
    tree.links.new(a, b)
render('height')
