"""青衫剑客局部样例 B：保留 MPFB 眼睑、鼻翼、唇线及下颌的独立基础头。"""

from hashlib import sha256
from math import cos, sin, exp, pi, sqrt, atan2
from pathlib import Path
from random import Random
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from blender_cycles import configure_cycles  # noqa: E402


repo = Path(__file__).resolve().parents[2]
_configured = os.environ.get("LEGENDARY_ASSETS_ROOT", "").strip()
ASSETS_ROOT = Path(_configured or repo.parent / "legendaryGame-assets").resolve()
work = ASSETS_ROOT / 'work'
source = work / 'legendary-mpfb-base.obj'
portrait = repo / 'docs/art-review/S1-heroes/A-neutral-v1.png'
lean = '--v4' in sys.argv
folder = work / ('qingshan-head-v4' if lean else 'qingshan-head-v3')
folder.mkdir(parents=True, exist_ok=True)
assert sha256(source.read_bytes()).hexdigest() == '8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c'
assert sha256(portrait.read_bytes()).hexdigest() == 'c49175805b28b512ba757c9efbe4898eec327fc1d13bf70b112f4cb6b03da56c'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rng = Random(12027)


def smooth(a, b, x):
    k = min(1, max(0, (x-a)/(b-a)))
    return k*k*(3-2*k)


def spline(x, controls):
    for (a, av), (b, bv) in zip(controls, controls[1:]):
        if x < b:
            return av+(bv-av)*max(0, (x-a)/(b-a))
    return controls[-1][1]


def material(name, roughness, tex=None, metal=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    if tex:
        node = nodes.new('ShaderNodeTexImage')
        node.image = tex
    else:
        node = nodes.new('ShaderNodeVertexColor')
        node.layer_name = 'Pigment'
    links.new(node.outputs['Color'], shader.inputs['Base Color'])
    return mat


def model(name, points, faces, mat, colors=None, uv=None):
    mesh = bpy.data.meshes.new(name)
    # 设计空间：横向、向上、向前，以分米为标尺，颈根为零点。
    mesh.from_pydata([(.103*x, -.098*(z-.32), .105*(y-5.81)) for x,y,z in points], [], faces)
    mesh.update()
    assert not mesh.validate()
    for p in mesh.polygons:
        p.use_smooth = True
    if colors:
        pigment = mesh.color_attributes.new(name='Pigment', type='BYTE_COLOR', domain='POINT')
        for attr, rgb in zip(pigment.data, colors):
            attr.color_srgb = (*rgb, 1)
    if uv:
        layer = mesh.uv_layers.new()
        for face in mesh.polygons:
            for loop in face.loop_indices:
                layer.data[loop].uv = uv[mesh.loops[loop].vertex_index]
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(mat)
    return obj


def skin_map():
    # 只取已选原画的五官肤色；视线、眉弓、鼻底和唇缝逐段配准。耳侧及颈部不投影头发或背景。
    src = bpy.data.images.load(str(portrait))
    pixels = src.pixels[:]
    width, height = src.size
    def sample(x, y):
        idx = (height-1-int(y))*width*4 + int(x)*4
        dx, dy = x-int(x), y-int(y)
        return [sum(w*pixels[idx+i+off] for off,w in [(0,(1-dx)*(1-dy)), (4,dx*(1-dy)),
                    (-4*width,(1-dx)*dy), (4-4*width,dx*dy)]) for i in range(3)]

    tex = bpy.data.images.new('Complexion', 512, 512, alpha=False)
    rgba = []
    for row in range(512):
        y = 5.99+(row+.5)*2.11/512
        sy = spline(y, [(6.16,221),(6.34,213),(6.605,191),(6.84,174),(6.95,168),
                        (7.282,143),(7.46,129),(7.8,103),(8.1,91)])
        for col in range(512):
            x = (col-255.5)*1.57/512
            r = abs(x)
            sx = spline(y, [(6.16,79),(6.6,88),(6.9,76),(7.28,74),(7.7,72)])
            photo = sample(511+x*sx,sy)
            edge = spline(y,[(6.10,.18),(6.31,.34),(6.58,.45),(6.9,.615),(7.96,.58)])
            weight = smooth(edge,edge-.156,r)*smooth(6.16,6.33,y)*smooth(7.96,7.79,y)
            weight *= 1-.84*exp(-((r-.309)/.149)**4-((y-7.283)/.054)**4)
            weight *= 1-.32*exp(-((y-6.60)/.066)**2-(r/.20)**4)
            shade = .94+.04*smooth(6.1,6.8,y)
            grain = rng.uniform(-.023,.023)
            skin = (.759,.543,.422)
            for i in range(3):
                # 轻压固有光照对比，给实时日照保留空间。
                tone = min(skin[i]+.09, photo[i]*.90+skin[i]*.10)
                rgba.append((skin[i]+(tone-skin[i])*weight)*shade+grain)
            rgba.append(1)
    tex.pixels[:] = rgba
    tex.pack()
    return tex


def head():
    raw, faces, group = [], [], ''
    for line in source.read_text(encoding='utf8').splitlines():
        if line.startswith('v '):
            raw.append(tuple(map(float, line.split()[1:])))
        elif line.startswith('g '):
            group = line.split()[1]
        elif line.startswith('f ') and group == 'body':
            ids = [int(v.split('/')[0])-1 for v in line.split()[1:]]
            if min(raw[i][1] for i in ids) > 5.81:
                faces.append(ids)
    ids = sorted({i for f in faces for i in f})
    assert len(ids) == 4307
    lookup = {v:i for i,v in enumerate(ids)}
    boundary = set()
    for f in faces:
        for i,j in zip(f,f[1:]+f[:1]):
            boundary.symmetric_difference_update({tuple(sorted((i,j)))})
    neck = {i for edge in boundary for i in edge if raw[i][1]<6.05}
    points, uv = [], []
    for item in ids:
        x, y, z = raw[item]
        r = abs(x)
        # 仅面向镜头的区域使用原画投影，背侧与颈部落入留出的纯肤色区。
        # 后脑单独展开；接缝落在束发内，避免将正面五官穿投到耳后。
        ratio = smooth(.95,.48,z)
        u = .5 + (x*(1-ratio)+(.76 if x>=0 else -.76)*ratio)/1.57
        v = (y-5.99)/2.11 * smooth(.18,.74,z)
        uv.append((min(.99,max(.01,u)),min(.99,max(.01,v))))
        # 加宽下颌，增强眉弓、颧骨与下巴，减薄唇峰，轻提外眼角。
        jaw = exp(-((y-6.46)/.33)**2)*smooth(.05,.49,r)
        if lean:
            # 颧弓下方单独收面，不缩放眼距、耳位与颈圈；颏尖保留正面宽度。
            cheek = exp(-((y-6.78)/.29)**2)*smooth(.17,.52,r)*smooth(.44,.98,z)
            x *= 1-.038*jaw-.056*cheek
            z -= .046*cheek
            z += .023*exp(-((y-6.33)/.15)**2)*smooth(1.05,1.38,z)
        else:
            x *= 1+.115*jaw+.046*smooth(6.95,6.38,y)
        z += .041*exp(-((y-7.46)/.11)**2)*smooth(1.1,1.34,z)
        z += .029*exp(-((y-7.05)/.19)**2-((r-.49)/.18)**2)*smooth(.9,1.25,z)
        z += .047*exp(-((y-6.30)/.11)**2)*smooth(1.18,1.45,z)
        z -= .044*exp(-((y-6.65)/.125)**2)*smooth(1.4,1.54,z)
        y += .019*smooth(.25,.45,r)*exp(-((y-7.28)/.16)**2)*smooth(1.1,1.32,z)
        if item in neck:
            # 颈底延入衣襟。前侧略放宽并向下延伸，避免斜视和正面露出水平断面。
            front = smooth(.02,.62,z)
            y = 5.81-.38-.16*front
            scale = .49/max(.44,sqrt(x*x+(z-.21)**2))
            x *= scale
            z = .21+(z-.21)*scale+.32*front
        points.append((x,y,z))
    model('QingshanHead', points, [[lookup[i] for i in f] for f in faces], material('WarmSkin',.73,skin_map()), uv=uv)


def strip(points, faces, ring, previous):
    start = len(points)
    n = len(ring)
    points.extend(ring)
    if previous:
        for j in range(n):
            a, b = start+j, start+(j+1)%n
            faces.append((a-n,b-n,b,a))


def eyes():
    points, faces, colors = [], [], []
    for side in (-1,1):
        for i, (radius, color) in enumerate([
                (.001,(.09,.06,.05)),(.025,(.09,.06,.05)),(.028,(.19,.13,.10)),
                (.042,(.28,.175,.10)),(.054,(.18,.115,.09)),(.060,(.115,.081,.068)),
                (.061,(.64,.52,.44)),(.072,(.86,.795,.728)),(.105,(.78,.70,.64)),
                (.137,(.72,.55,.49)),(.169,(.49,.29,.27))]):
            ring = []
            for j in range(32):
                t = 2*pi*j/32
                x, y = radius*cos(t), -radius*sin(t)
                depth = 1.246 + .157*sqrt(max(.04,1-(radius/.169)**2)) - side*.12*x
                ring.append((side*.303+x,7.292+y,depth))
                glint = .73*exp(-((x+.022)**2+(y-.023)**2)/.000048)
                colors.append(tuple(v*(1-.3*smooth(.0,.055,y))+glint for v in color))
            strip(points,faces,ring,i)
            if not i:
                faces.append(tuple(reversed(range(len(points)-32,len(points)))))
    model('Eyes',points,faces,material('Iris',.34),colors)


def hair():
    points, faces, colors = [], [], []
    def lock(centerline, widths, depth=.72, segments=8, shade=.13):
        centers = [Vector(v) for v in centerline]
        normal = Vector((0,0,1))
        for i, (center,w) in enumerate(zip(centers,widths)):
            axis = (centers[min(len(centers)-1,i+1)]-centers[max(0,i-1)]).normalized()
            u = normal.cross(axis).normalized()
            normal = axis.cross(u).normalized()
            ring = []
            for j in range(segments):
                t = 2*pi*j/segments
                ring.append(center + w*(u*cos(t)+normal*depth*sin(t)))
                c = shade*(.86+.14*sin(j*17.37))
                colors.append((c,c*.91,c*.89))
            strip(points,faces,ring,i)

    # 发际线沿鬓角绕到耳后，分束向后收拢到头顶；首圈埋入皮肤，避免悬边。
    for i in range(25):
        u = i/24
        ring = []
        for j in range(192):
            angle = 2*pi*j/192
            a = abs(atan2(sin(angle),cos(angle)))
            start = spline(a,[(0,7.82),(.25,7.89),(.56,7.80),(.84,7.59),(1.02,7.21),
                              (1.20,7.08),(1.35,7.35),(1.7,7.29),(2.08,6.79),(pi,6.36)])
            y = start+(8.58-start)*sin(.5*pi*u)
            angle += .18*sin(angle*2)*sin(4.5*u)
            ridge = .013*sin(20*angle+1.7*sin(5*u))+.009*cos(47*angle+6*u)
            r = sqrt(max(.02,1-((y-7.47)/1.15)**2))
            r *= .87+.20*smooth(0,.13,u)+ridge
            x = .79*sin(angle)*r
            z = .55+1.038*cos(angle)*r-.28*u*u
            ring.append((x,y,z))
            c = .104+1.4*ridge+.023*cos(77*angle)
            colors.append((c,c*.93,c*.92))
        strip(points,faces,ring,i)
    for s in (-1,1):
        # 上睑沿真实睑缘放置一层细窄睫线，内外眼角逐渐变细。
        lock([(s*x,y,z) for x,y,z in [(.17,7.278,1.401),(.205,7.298,1.397),(.235,7.31,1.396),
              (.266,7.323,1.406),(.31,7.335,1.411),(.35,7.338,1.409),(.38,7.336,1.401),
              (.41,7.329,1.385),(.44,7.31,1.356),(.475,7.322,1.343)]],
             [.001,.004,.006,.007,.008,.008,.009,.008,.006,.001],.72,6,.15)
        for j in range(6):
            d = j*.025
            lock([(s*.07,7.89,1.38),(s*.10,7.945,1.46),(s*.18,8.010+d*.28,1.478),
                  (s*.265,8.023+d*.35,1.45),(s*(.343+d*.4),8.005+d*.35,1.41),
                  (s*(.416+d*.66),7.968+d*.42,1.376-d*.5), (s*(.49+d*.78),7.89+d*.32,1.345-d),
                  (s*(.548+d*.83),7.81,1.295-d),(s*(.57+d),7.67,1.27-d),(s*(.62+d*.85),7.43,1.215-d),
                  (s*(.61+d),7.20,1.19-d),(s*(.63+d),6.95+d*2,1.13-d),(s*(.61+d*1.55),6.90+d*2,1.11-d)],
                 [.018,.032,.034,.036,.042,.049,.055,.056,.062,.051,.029,.007,.001],.69,8,.096+.008*j)
        for j in range(3):
            d = j*.018
            lock([(s*.32,7.94,1.40),(s*.49,7.80,1.39),(s*(.56+d),7.55,1.34-d),
                  (s*(.54+d),7.3,1.33-d),(s*(.59+d),7.12,1.31-d),(s*(.60+d),6.94+d*3,1.29-d)],
                 [.012,.017,.014,.009,.004,.0008],.62,6,.115+j*.026)
    for j in range(16):
        angle = j*pi/8
        lock([(r*sin(angle),y,.28+r*cos(angle)) for y,r in [(8.40,.08),(8.52,.19),(8.61,.265),(8.71,.283),(8.79,.237),(8.84,.145),(8.82,.02)]],
             [.063,.071,.075,.077,.068,.055,.027],.88,8,.097+.045*rng.random())
    for j in range(14):
        s = (j-6.5)*.059
        lock([(s*.48,8.4,.21),(s*.82,8.16,-.235),(s,7.91,-.455),(s*1.2,7.46,-.505),
              (s*1.32,7.02,-.54),(s*1.45,6.58,-.637),(s*1.55,6.15,-.77),
              (s*1.42,5.72,-.82),(s*1.54,5.18+rng.random()*.47,-.86)],
             [.063,.091,.126,.135,.123,.097,.076,.045,.002],.91,8,.103+.037*rng.random())
    model('BoundHair',points,faces,material('BlackHair',.57),colors)
    points, faces, colors = [], [], []
    lock([(-.78,8.58,.25),(-.75,8.58,.25),(-.66,8.58,.25),(-.635,8.58,.25),(.68,8.55,.25),(.75,8.55,.25)],
         [.001,.033,.038,.022,.014,.001],1,12,.50)
    for j in range(4):
        lock([(0,8.48+.022*j,.28),(0,8.505+.022*j,.28)],[.285,.283],1,28,.42+.07*(j%2))
    model('Hairpin',points,faces,material('Bronze',.41,metal=.55),[(r,g*.79,b*.52) for r,g,b in colors])


def render():
    scene.render.engine='CYCLES'
    configure_cycles(scene)
    scene.cycles.samples=4
    scene.render.resolution_x, scene.render.resolution_y=480,580
    scene.render.resolution_percentage=100
    scene.world=bpy.data.worlds.new('Sky')
    scene.world.color=(.48,.48,.48)
    center = Vector((0,-.024,.162))
    for i, (pos,energy) in enumerate([((-.44,-.67,.61),9),((.42,-.35,.34),3),((.1,.45,.64),10)]):
        lamp=bpy.data.lights.new('Studio',type='AREA')
        lamp.energy, lamp.size=energy,.48
        obj=bpy.data.objects.new('Light',lamp)
        scene.collection.objects.link(obj)
        obj.location=pos
        obj.rotation_euler=(center-obj.location).to_track_quat('-Z','Y').to_euler()
    cam=bpy.data.cameras.new('Camera')
    cam.type='ORTHO'
    cam.ortho_scale=.38
    scene.camera=camera=bpy.data.objects.new('Camera',cam)
    scene.collection.objects.link(camera)
    for i, angle in enumerate([0,.75,pi/2]):
        camera.location=center+Vector((sin(angle),-cos(angle),0))
        camera.rotation_euler=(center-camera.location).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath=str(folder/f'head-{i}.png')
        bpy.ops.render.render(write_still=True)


head()
eyes()
hair()
bpy.ops.wm.save_as_mainfile(filepath=str(folder/'source.blend'))
bpy.ops.export_scene.gltf(filepath=str(folder/'head.glb'), export_format='GLB', export_vertex_color='ACTIVE',
                          export_image_format='WEBP', export_image_quality=94, export_animations=False)
if '--review' in sys.argv:
    render()
