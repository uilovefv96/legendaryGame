"""从 props-r4 母版构建古城门 V2；原始布局、导航和标定镜头保持不变。"""
import random
import sys
from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from blender_cycles import configure_cycles  # noqa: E402


scene = bpy.context.scene
rng = random.Random(20261227)
rand = rng.uniform
pick = rng.choice
materials = bpy.data.materials


def pigment(name, base, rgb, grain=1):
    """沿用母版米制材质，单独调整手作物的颜料与纹理。"""
    m = materials[base].copy()
    m.name = name
    tree = m.node_tree
    ramp = next(n for n in tree.nodes if n.type == 'VALTORGB')
    for element, gain in zip(ramp.color_ramp.elements, (.38, 1.55)):
        element.color = (*[v * gain for v in rgb], 1)
    for node in tree.nodes:
        if node.type == 'TEX_NOISE':
            node.inputs['Scale'].default_value *= grain
    return m


class Parts:
    """同类物件集中建网格，便于编辑、替换和重新烘焙。"""
    def __init__(self):
        self.verts, self.faces, self.slots = [], [], []
        self.mats = []

    def add(self, points, faces, mat):
        base = len(self.verts)
        self.verts.extend(points)
        if mat not in self.mats:
            self.mats.append(mat)
        self.faces.extend(tuple(base+i for i in f) for f in faces)
        self.slots.extend([self.mats.index(mat)]*len(faces))

    def loft(self, rings, mat, caps=True):
        n = len(rings[0])
        faces = [(j+i, j+(i+1)%n, j+(i+1)%n+n, j+i+n)
                 for j in range(0, (len(rings)-1)*n, n) for i in range(n)]
        if caps:
            end = n*(len(rings)-1)
            faces += [tuple(reversed(range(n))), tuple(range(end, end+n))]
        self.add([v for ring in rings for v in ring], faces, mat)

    def box(self, p, dim, mat):
        x,y,z = p
        w,d,h = dim
        self.loft([[(x+i*w/2,y+j*d/2,z+k*h/2) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
                   for k in (-1,1)], mat)

    def rod(self, p, q, radius, mat, end=None, sides=10):
        p,q = Vector(p), Vector(q)
        d = (q-p).normalized()
        u = d.orthogonal().normalized()
        v = d.cross(u)
        radial = [u*cos(i*2*pi/sides) + v*sin(i*2*pi/sides) for i in range(sides)]
        self.loft([[p+r*radius for r in radial], [q+r*(end or radius) for r in radial]], mat)

    def turned(self, x, y, profile, mat, sides=24, caps=True):
        self.loft([[(x+r*cos(i*2*pi/sides),y+r*sin(i*2*pi/sides),z) for i in range(sides)]
                   for z,r in profile], mat, caps)

    def flush(self, name, bevel=0):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        for mat in self.mats:
            mesh.materials.append(mat)
        mesh.polygons.foreach_set('material_index', self.slots)
        ob = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(ob)
        if bevel:
            mod = ob.modifiers.new('手工棱线', 'BEVEL')
            mod.width, mod.segments = bevel, 2
        return ob


def roofline():
    ridge, timber = Parts(), Parts()
    # 左、右两栋前景屋和朱门。檐边尺寸与 court-v1.py 铺瓦网格一致。
    for x,y in [(-5,-17),(13,-3),(-10,-1)]:
        for k in (-1,1):
            for side in (-1,1):
                def eave(u, dz=0):
                    t = u/3.85
                    return Vector((x+k*u, y+side*6.57, 4.97-1.72*t**.68+.44*t**1.5+dz))

                for i in range(18):
                    a,b = i*3.85/18,(i+1)*3.85/18
                    ridge.rod(eave(a,.109), eave(b,.109), .092, pick(tiles))
                    timber.rod(eave(a,-.21), eave(b,-.21), .093, wood)
                    timber.rod(eave(a,-.33), eave(b,-.33), .041, worn)
                    peg = eave(a,-.21)
                    timber.rod(peg,peg+Vector((0,side*.111,0)),.029,bronze)
                tip = eave(3.85,.117)
                for i in range(7):
                    def curl(t):
                        return tip+Vector((k*.34*t, side*.25*t, .33*t*t))
                    ridge.rod(curl(i/7), curl((i+1)/7), .136-.1*i/7, pick(tiles))
                # 前景飞檐下的榫卯和斗拱，避免与远处院墙共面。
                if x != -10:
                    for j in range(3):
                        timber.box((x+2.82*k,y+side*6.17,3.11+j*.139),(.44+.22*j,.39+.19*j,.126),red if j==1 else wood)
                    for i in range(32):
                        p = eave(i*.112+.1,-.475)
                        timber.rod(p-Vector((0,.34*side,0)),p,.052,wood,sides=8)
            # 局部用亮度不一的瓦口和浅色勾缝打断规律的竖向瓦垄。
            for j in range(-31,32):
                v = j*.203
                for i in range(2,13):
                    u = i*.32
                    t = u/3.85
                    p = Vector((x+k*u, y+v, 4.97-1.72*t**.68+.44*(abs(v)/6.57)**8*t**1.5))
                    ridge.rod(p-Vector((k*.026,0,0)),p,.093,pick(tiles),sides=12)
        for side in (-1,1):
            # 脊端陶制宝瓶与压脊瓦。
            ridge.turned(x,y+side*6.44,[(4.94,.155),(5.12,.176),(5.18,.209),(5.25,.193),
                                       (5.28,.127),(5.38,.132),(5.4,.17),(5.43,.139),
                                       (5.6,.125),(5.73,.022)],tile_edge)
            if x != -10:
                # 前景延伸两条斜脊，压住瓦面与垂脊交界处的生硬直线。
                for k in (-1,1):
                    def hip(t):
                        return Vector((x+k*3.85*t,y+side*(3.15+t*3.42),
                                       5.055-1.72*t**.68+.44*((3.15+t*3.42)/6.57)**8*t**1.5))
                    for i in range(19):
                        ridge.rod(hip(i/19),hip((i+1)/19),.14,pick(tiles),.152,16)
                        ridge.rod(hip(i/19),hip((i+.17)/19),.165,tile_edge,sides=16)
    # 院门两端加翘头与暗红檐下横枋。
    for side in (-1,1):
        p = Vector((-5.9,-1+side*2.79,3.47))
        for i in range(8):
            def end(t):
                return p+Vector((.15*t,side*.41*t,.27*t*t))
            ridge.rod(end(i/8),end((i+1)/8),.134-i*.014,pick(tiles))
        timber.rod((-5.98,-1,4.18),(-5.98,-1+side*1.76,3.26),.074,wood)
    timber.box((-5.97,-1,3.22),(.15,4.98,.17),wood)
    timber.box((-5.873,-1,3.21),(.05,4.91,.045),worn)
    ridge.flush('屋面 · 翘角与压脊瓦')
    timber.flush('门楼 · 榫枋与封檐板',.007)


def masonry():
    stone = Parts()
    # 原门洞两侧砖柱的前沿在 y=5.95。勒脚在 y=5.68 后，门洞净宽不变。
    for sign in (-1,1):
        x = 2.35+sign*2.35
        for z,rise,span,depth in [(.24,.48,.74,.34),(.51,.059,.77,.356),(.60,.106,.71,.32),
                                  (2.89,.15,.66,.33),(3,.062,.77,.36)]:
            stone.box((x,5.875,z),(span,depth,rise),pick(bricks))
        for j in range(6):
            stone.box((x,5.905,.844+j*.36),(.603,.234,.348),pick(bricks))
        # 门楼外缘石砖的深浅变化，以及护阶。
        y = -1 + sign*1.62
        for i in range(7):
            x = -6.78 + i*.176
            h = .793-i*.078
            stone.box((x,y,h/2),(.18,.254,h),pick(bricks))
            stone.box((x,y,h),(.19,.286,.034),stone_cap)
    stone.flush('门楼 · 拱脚与护阶',.009)


def furnishing():
    pots, board = Parts(), Parts()
    # 小件靠在院墙和城墙勒脚内；不把可通行街面变成视觉障碍。
    for x,y,h,r in [(-6.666,-5.43,.71,.19),(-6.675,-5.87,.485,.165),
                    (-6.666,2.98,.63,.176),(-6.68,3.4,.37,.124)]:
        assert x+r < -6.42
        profile = [(0,.62),(.046,.69),(.35,.9),(.675,1),(.815,.94),(.92,.68),(.96,.66),
                   (.97,.76),(1,.78),(1,.60),(.763,.62)]
        pots.turned(x,y,[(z*h,rr*r) for z,rr in profile],pick([clay,glaze]))
        for z in [.555,.593,.631]:
            pots.turned(x,y,[(z*h,.986*r),((z+.018)*h,.99*r)],clay,caps=False)
        if h > .5:
            pots.turned(x,y,[(h,.82*r),(h+.022,.84*r),(h+.056,.17*r)],worn)
            pots.turned(x,y,[(h+.052,.18*r),(h+.09,.15*r)],wood)
    for x,y in [(-6.695,-6.31),(-6.696,3.78)]:
        for i in range(15):
            f = i/15
            pots.turned(x,y,[(.015+i*.019,.13+.037*f),(.027+i*.019,.131+.037*f)],straw,caps=False)
        for i in range(21):
            a = i*2*pi/21
            pots.rod((x+.132*cos(a),y+.132*sin(a),.014),(x+.166*cos(a),y+.166*sin(a),.30),.008,worn,sides=6)
        pots.turned(x,y,[(.293,.171),(.31,.171),(.316,.164),(.297,.16)],straw)
    pots.flush('宅前 · 酱釉陶瓮与竹筐')
    paper = pigment('褪色棉纸','石雕',(.54,.405,.238),2)
    # 官府张榜处：局部剥落、短墨迹和红印。缩远后只读形，不仿造可读文本。
    for x,y in [(-4.215,5.83)]:
        for i in range(10):
            board.box((x+(i-4.5)*.154,y,1.56),(.151,.089,1.21),pick([wood,wood,worn]))
        for z in [1,2.12]:
            board.box((x,y-.055,z),(1.63,.083,.082),wood)
        for s in (-1,1):
            board.box((x+.77*s,y-.024,1.21),(.086,.122,1.71),wood)
        for i in range(11):
            board.rod((x+(i-5)*.161,6.048,2.28),(x+(i-5)*.161,5.71,2.15),.082,pick(tiles),sides=12)
        for i in range(3):
            px, pz = x+(i-1)*.427+rand(-.03,.03),1.566+rand(-.07,.063)
            board.box((px,y-.05,pz),(.368,.006,.732),paper)
            for col in range(5):
                for j in range(rng.randint(7,13)):
                    board.box((px+.054*(col-2),y-.055,pz+.274-.039*j),(rand(.016,.032),.003,.027),wood)
            board.box((px-.12,y-.057,pz-.264),(.071,.003,.071),red)
    board.flush('城墙 · 旧木榜与红印')


def leaf_cluster(parts, p, length, angle, mat, aspect=.36):
    f = Vector((cos(angle),sin(angle),rand(-.25,.25))) * (.5*length)
    side = Vector((-sin(angle),cos(angle),rand(-.48,.48))) * (.5*length*aspect)
    mid = p + Vector((0,0,length*.095))
    parts.add([p-f,p-side,p+f,p+side,mid],[(j,(j+1)%4,4) for j in range(4)],mat)


def foliage():
    shrubs, debris, overhead = Parts(), Parts(), Parts()
    # 小灌木的根位于原有墙脚或街界外，枝尖可伸出墙。
    for x,y in [(-6.68,-6.71),(-6.66,4.11),(-6.63,4.86),(-5.92,5.78),
                (-5.49,5.81),(-2.79,5.78),(7.47,5.80),(9.77,5.81)]:
        h = rand(.52,1.22)
        for j in range(18):
            base = Vector((x+rand(-.072,.072),y+rand(-.042,.042),.012))
            angle = rand(0,2*pi)
            d = Vector((cos(angle)*rand(.12,.51), sin(angle)*rand(.12,.37),rand(.26,h)))
            shrubs.rod(base,base+d,.013,wood,.003,5)
            for i in range(21):
                pos = base+d*rand(.34,1) + Vector((rand(-.11,.11),rand(-.11,.11),rand(-.06,.06)))
                leaf_cluster(shrubs,pos,rand(.087,.195),rand(0,2*pi),pick(leaves))
    for x,y,dx,dy,n in [(-6.22,-5.1,.24,1.67,270),(-5.93,3.57,.38,.93,170),(-3.5,5.59,1.48,.28,220),
                        (7.5,5.64,1.4,.23,235),(4.98,-3,.055,3.61,59),(-.277,-4,.05,2.1,42)]:
        for i in range(n):
            pos = Vector((rng.gauss(x,dx),rng.gauss(y,dy),rand(.005,.018)))
            leaf_cluster(debris,pos,rand(.035,.124),rand(0,2*pi),pick([worn,straw,bronze,leaves[0]]),.52)
    # 在街界外生长的树梢，作为左上角取景框；叠加于原场景的远景投影代理。
    for x,y,z,span in [(-9.7,1.9,6.1,2.1),(-9.45,-4.25,6.45,2.16)]:
        for i in range(30):
            a = rand(0,2*pi)
            center = Vector((x+span*cos(a)*rand(.3,1),y+span*sin(a)*rand(.3,1),z+rand(-.75,.36)))
            shrubs.rod((x,y,4.93),center,.051,wood,.018,7)
            for j in range(115):
                p = center+Vector((rng.gauss(0,.32),rng.gauss(0,.34),rng.gauss(0,.23)))
                leaf_cluster(shrubs,p,rand(.11,.29),rand(0,2*pi),pick(leaves))
    # 沿日光向量投放不可见枝叶代理，主角路径中间留光带。
    for x,y in [(-4,-7),(8.3,-.1),(6.3,-3.9),(-5,4),(-3.1,-3.74)]:
        for i in range(54):
            a,r,h = rand(0,2*pi),rand(.15,3.6),rand(7.5,10.5)
            center = Vector((x+r*cos(a)-h*.67,y+r*sin(a)-h*.32,h))
            for j in range(36):
                p = center+Vector((rng.gauss(0,.34),rng.gauss(0,.39),rng.gauss(0,.24)))
                leaf_cluster(overhead,p,rand(.12,.51),rand(0,2*pi),pick(leaves),.56)
    shrubs.flush('墙根 · 灌木与树梢')
    debris.flush('路旁 · 黄叶与枯枝')
    overhead.flush('投影代理 · 近景疏叶').visible_camera = False


def age(mat, region):
    """以世界位置连续采样，潮气、蹭痕及车辙跨砖缝衔接。"""
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    world = next(n for n in tree.nodes if n.type == 'NEW_GEOMETRY').outputs['Position']
    color = bsdf.inputs['Base Color']
    link = tree.links.new

    def new(kind, column, row):
        node = tree.nodes.new('ShaderNode'+kind)
        node.location = (column*210-1950, -620-row*320)
        return node

    def calc(op, a, b, col, row):
        node = new('Math', col, row)
        node.operation = op
        for i,source in enumerate((a,b)):
            if isinstance(source,(float,int)):
                node.inputs[i].default_value = source
            else:
                link(source,node.inputs[i])
        return node.outputs[0]

    def levels(source, low, high, strength, col, row):
        node = new('MapRange',col,row)
        link(source,node.inputs['Value'])
        for key, value in [('From Min',low), ('From Max',high), ('To Max',strength)]:
            node.inputs[key].default_value = value
        return node.outputs[0]

    def noise(stretch, row):
        proj = new('VectorMath',0,row)
        proj.operation = 'MULTIPLY'
        link(world,proj.inputs[0])
        proj.inputs[1].default_value = stretch
        node = new('TexNoise',1,row)
        link(proj.outputs[0],node.inputs['Vector'])
        node.inputs['Scale'].default_value = 1
        node.inputs['Detail'].default_value = 7
        node.inputs['Roughness'].default_value = .715
        return node.outputs['Fac']

    def tint(mask, rgb, row, mode='MULTIPLY'):
        layer = new('MixRGB',8,row)
        layer.blend_type = mode
        link(mask,layer.inputs[0])
        link(color.links[0].from_socket,layer.inputs[1])
        layer.inputs[2].default_value = (*rgb,1)
        link(layer.outputs[0],color)

    xyz = new('SeparateXYZ',0,2)
    link(world,xyz.inputs[0])
    x,y,z = xyz.outputs
    if region == '石路':
        # 两侧边石内外积灰泛青，附近石块更暗。路面高频颗粒与大块色差叠加。
        varied = noise((.77,.67,1),0)
        fine = noise((14,11,1),1)
        tint(levels(varied,.44,.63,.72,2,0),(.39,.52,.65),0)
        tint(levels(fine,.48,.69,.68,2,1),(.26,.31,.35),1)
        axis = calc('ABSOLUTE',calc('SUBTRACT',x,2.35,1,2),0,2,2)
        curb = calc('ABSOLUTE',calc('SUBTRACT',axis,2.65,3,2),0,4,2)
        wall = calc('ABSOLUTE',calc('SUBTRACT',5.94,y,2,3),0,3,3)
        grime = calc('MINIMUM',curb,wall,5,2)
        grime = calc('MINIMUM',grime,calc('ADD',x,6.72,2,4),6,2)
        dirt = levels(grime,.69,.04,1,6,3)
        tint(calc('MULTIPLY',dirt,levels(varied,.34,.56,.85,4,3),7,3),(.23,.29,.10),3)
        # 约 1.4m 轮距，沿道路行进方向起伏，不绘制贯穿全图的双直线。
        wheel = noise((.15,.43,.25),5)
        line = calc('SUBTRACT',axis,calc('ADD',wheel,.22,3,5),4,5)
        band = levels(calc('ABSOLUTE',line,0,5,5),.26,.03,.41,6,5)
        tint(calc('MULTIPLY',levels(fine,.36,.61,1,3,6),band,7,5),(.198,.134,.086),5,'MIX')
        link(calc('ADD',levels(varied,.33,.62,.39,3,0),.39,4,0),bsdf.inputs['Roughness'])
    elif region == '墙':
        # 檐水冲刷：较宽潮线随高度降低变浓，叠加纵向细水印。
        streaks = noise((4.3,4.3,.47),0)
        tint(levels(streaks,.475,.624,.55,2,0),(.33,.35,.27),0)
        stain = noise((2.2,2.5,3),1)
        bottom = levels(z,2.5,0,1,2,2)
        tint(calc('MULTIPLY',bottom,levels(stain,.38,.59,.81,2,1),4,2),(.062,.076,.034),2,'MIX')
        tint(levels(stain,.42,.278,.64,4,1),(.39,.36,.31),3,'MIX')
    elif region == '瓦':
        # 高处淡色灰尘，积水处成簇的苔痕。
        dust = noise((.94,1.17,1.3),0)
        tint(levels(dust,.51,.70,.48,2,0),(.164,.145,.093),0,'MIX')
        tint(levels(noise((8.3,3.7,2.1),1),.466,.32,.89,2,1),(.19,.184,.069),1,'MIX')
    else:
        chips = noise((7.9,5.8,3.12),0)
        tint(levels(chips,.52,.638,.83,2,0),(.32,.25,.176),0,'MIX')


assert bpy.app.background and Path(bpy.data.filepath).name == 'A01-props-v1.blend'
out = Path(sys.argv[sys.argv.index('--out') + 1]).resolve()
out.mkdir(parents=True, exist_ok=False)
wood, red, bronze = (materials[n] for n in ('榆木','旧朱漆','旧铜'))
stone_cap = materials['磨边']
bricks = [m for m in materials if m.name.startswith('城砖')]
tile_edge = pigment('风化陶瓦','石雕',(.14,.131,.106),2)
tiles = [m for m in materials if m.name.startswith('黛瓦')] + [tile_edge]
worn = pigment('褪色黄榆','榆木',(.191,.089,.042),2.2)
straw = pigment('竹篾','榆木',(.295,.188,.068),3)
clay = pigment('粗陶','榆木',(.205,.083,.039),2)
glaze = pigment('酱釉','榆木',(.075,.047,.03),1.2)
leaves = [pigment('枝叶','榆木',col,1.4) for col in [(.068,.088,.025),(.13,.145,.039),(.19,.19,.057),(.269,.219,.09)]]
roofline()
masonry()
furnishing()
foliage()
for mat in materials:
    if mat.name.startswith('磨面青石'):
        age(mat,'石路')
    elif mat.name.startswith(('墙根潮砖','城砖')):
        age(mat,'墙')
    elif mat.name.startswith('黛瓦'):
        age(mat,'瓦')
    elif mat.name in ('旧朱漆','墙灰'):
        age(mat,'漆')
scene.objects['院门反射光'].data.energy = 111
sun = next(o for o in scene.objects if o.type=='LIGHT' and o.data.type=='SUN')
sun.data.energy, sun.data.angle = 3.94, .048
sun.data.color = (1,.879,.71)
sky = next(n for n in scene.world.node_tree.nodes if n.type=='BACKGROUND')
sky.inputs['Color'].default_value = (.241,.271,.332,1)
bpy.context.view_layer.update()
if '--proof' in sys.argv:
    scene.render.filepath = str(out/'proof.png')
    configure_cycles(scene)
    scene.cycles.samples = 8
    bpy.ops.render.render(write_still=True)
else:
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'A01-props-v1.blend'),compress=True)
