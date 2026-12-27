"""青衫剑客第二版：以原件为基准独立烘焙，手指、发梢和下摆增加可编辑辅助骨。"""
import sys
from pathlib import Path
from math import sin, cos, pi, sqrt
import bpy
import bmesh
from mathutils import Vector, Matrix

source, output, *options = sys.argv[sys.argv.index('--') + 1:]
source, output = Path(source), Path(output)
trailing = options == ['--v5']
tailored = trailing or options == ['--v4']
review = tailored or options == ['--v3']
if review:
    sys.path.insert(0, str(Path(__file__).parent))
    import fitting_v3 as fit
    if tailored:
        import tailoring_v4 as tailor
    if trailing:
        import running_v5 as running
output.mkdir(exist_ok=True, parents=True)
scene = None


def read(asset, frames):
    global scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.fbx(filepath=str(source / asset / 'model.fbx'))
    rig, = [o for o in scene.objects if o.type == 'ARMATURE']
    body, = [o for o in scene.objects if o.type == 'MESH']
    assert body.data.uv_layers and body.vertex_groups and rig.animation_data.action
    start, end = rig.animation_data.action.frame_range
    poses = []
    for i in range(frames):
        t = start + (end-start)*i/frames
        scene.frame_set(int(t), subframe=t-int(t))
        poses.append({b.name: b.matrix.to_quaternion() for b in rig.pose.bones})
    # 复制纯数值，下一次读取会释放整个临时场景。
    poses.append(poses[0])
    print(asset, len(body.data.polygons), len(rig.pose.bones), start, end)
    return poses, rig, body


run = read('qingshan-gait-v1', 18)[0]
walk, rig, body = read('qingshan-rig-v1', 28)
assert run[0].keys() == walk[0].keys()
rig.animation_data_clear()
for act in list(bpy.data.actions):
    bpy.data.actions.remove(act)
scene.render.fps = 24
rig.name, body.name = 'JianghuMale02', 'Qingshan'
pb = rig.pose.bones
origin = pb['Hips'].bone.head_local.copy()
origin.z = 0
rig.location = -origin*.01
scene.frame_start, scene.frame_end = 0, 48
update = bpy.context.view_layer.update


def smooth(a, b, v):
    t = min(1, max(0, (v-a)/(b-a)))
    return t*t*(3-2*t)


groups = body.vertex_groups
hand_rest = pb['RightHand'].bone.matrix_local.copy()
left_rest = pb['LeftHand'].bone.matrix_local.copy()
hand_inv = hand_rest.inverted()
digits = {'Index': -2.85, 'Middle': -.9, 'Ring': 1.0, 'Little': 2.78}
hem = ['LeftApron', 'RightApron', 'LeftTrain', 'RightTrain']


def add_bones():
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bones = rig.data.edit_bones

    def attach(name, parent, head, tail):
        bone = bones.new(name)
        bone.parent = bones[parent]
        bone.head, bone.tail = head, tail
        groups.new(name=name)

    for name in hem:
        x = -3 if name.startswith('Left') else -23
        dx = 2 if name.startswith('Left') else -17
        y = -9 if name.endswith('Apron') else 9
        attach(name, 'Hips', (x, y, 95), (x+dx, y, 48))
    attach('Ponytail', 'Head', (-5, 1, 177), (-13, 7, 156))
    for name, z in digits.items():
        parent = 'Right'+name
        attach(parent, 'RightHand', hand_rest@Vector((2.45,11,z)), hand_rest@Vector((0,13.5,z)))
        if review:
            attach(parent+'Mid', parent, hand_rest@Vector((0,13.5,z)), hand_rest@Vector((-2.4,12,z)))
            attach(parent+'Tip', parent+'Mid', hand_rest@Vector((-2.4,12,z)), hand_rest@Vector((-2.5,10,z)))
    attach('RightThumb', 'RightHand', hand_rest@Vector((0,6,-2)), hand_rest@Vector((-2.8,10,-2.4)))
    if trailing:
        for name,z in digits.items():
            attach('Left'+name, 'LeftHand', left_rest@Vector((0,9,z)), left_rest@Vector((-1,13,z)))
        attach('LeftThumb','LeftHand',left_rest@Vector((0,4,-2)),left_rest@Vector((-3,9,-3)))
    bpy.ops.object.mode_set(mode='OBJECT')
    update()


def replace_grip():
    # 源 FBX 的四指粘合成一张薄片。保留腕口，在掌骨局部按剑柄半径重建指节。
    bm = bmesh.new()
    bm.from_mesh(body.data)
    cut = [v for v in bm.verts if v.co.x < -50 and v.co.z > 94 and (hand_inv @ v.co).y > 4.9]
    assert cut and len(cut) < 125
    bmesh.ops.delete(bm, geom=cut, context='VERTS')
    skin = bm.verts.layers.deform.active
    uv = bm.loops.layers.uv.active

    def sweep(name, knots, side, scale=1, hair=False, cuff=False):
        prev = None
        section = 8
        center = (.52,.872) if hair else (.872,.51) if cuff else (.917,.365)
        for i, (position, radius, influence) in enumerate(knots):
            tangent = (Vector(knots[min(i+1,len(knots)-1)][0])-Vector(knots[max(i-1,0)][0])).normalized()
            u = tangent.cross(Vector(side)).normalized()
            v = tangent.cross(u).normalized()
            ring = []
            for j in range(section):
                angle=2*pi*j/section
                co=Vector(position)+radius*(u*cos(angle)+v*scale*sin(angle))
                point = bm.verts.new(co if hair else hand_rest @ co)
                parent = 'Head' if hair else 'RightHand'
                if influence < 1:
                    point[skin][groups[parent].index] = 1-influence
                if influence:
                    point[skin][groups[name].index] = influence
                ring.append(point)
            if prev:
                for j in range(section):
                    k=(j+1)%section
                    face=bm.faces.new((prev[j],prev[k],ring[k],ring[j]))
                    face.smooth=True
                    for loop,(a,b) in zip(face.loops, [(j,i-1),(j+1,i-1),(j+1,i),(j,i)]):
                        loop[uv].uv=(center[0]+(a/section-.5)*.004,center[1]+(b/len(knots)-.5)*.005)
            prev = ring

    sweep('RightHand', [((1.2,1.8,0),3.15,0), ((1.4,3.8,0),3.63,0), ((1.5,5.2,0),3.65,0),
                        ((1.55,5.5,0),3.3,0), ((1.6,5.5,0),2.4,0)], (0,0,1), 1.2, cuff=True)
    sweep('RightHand', [((1.5,2,0),1.9,0), ((1.6,5.6,0),2.54,0), ((2.4,8,0),1.95,0),
                       ((2.9,10.5,0),1.52,0), ((2.8,11.9,0),1.18,0), ((2.5,12.5,0),.32,0)], (0,0,1), 1.55)
    for n,(name,z) in enumerate(digits.items()):
        radius = [.99, 1.02, .98, .84][n]
        path = []
        for angle, r, w in [(-.28,1.18,0),(.32,1.07,.35),(.83,1,1),(1.4,.94,1),(2,.88,1),(2.6,.82,1),(3.15,.68,1),(3.28,.05,1)]:
            path.append(((2.67*cos(angle),11+2.67*sin(angle),z),radius*r,w))
        sweep('Right'+name,path,(0,0,1))
    sweep('RightThumb',[((1,6.3,-1.7),1.86,0), ((-.5,7.9,-2.2),1.58,.5),
                        ((-1.7,8.8,-2.5),1.27,1), ((-2.55,10.1,-2.3),1.15,1),
                        ((-2.95,11.3,-1.7),1.01,1), ((-3.02,11.8,-.9),.80,1),
                        ((-3.01,12,-.53),.12,1)], (0,0,1))
    for sign in (-1,1):
        for strand in range(3):
            x = sign*(1+strand*.7)
            sweep('Ponytail',[((-5+x,-1,177),.6,0), ((-9+x,3.2,168),1.16,.25),
                              ((-12+x,7.3,161),1.26,.68), ((-14+x*1.55,10.4,153),1.0,.96),
                              ((-15+x*1.8,12,147+strand*2),.51,1),
                              ((-15+x*2,11.4,144+strand*2.5),.036,1)], (1,0,0),.63,True)
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()


add_bones()
if review:
    fit.rebuild(body, hand_rest, digits)
    if trailing:
        running.repair(body, left_rest, digits)
    if tailored:
        cloth = tailor.collar(body)
else:
    replace_grip()
pb = rig.pose.bones
colors = body.data.color_attributes.new(name='Indigo', type='BYTE_COLOR', domain='POINT')


def assign(v, weights, blend):
    original = {groups[g.group].name:g.weight for g in v.groups}
    merged = {n:original.get(n,0)*(1-blend)+weights.get(n,0)*blend for n in original.keys() | weights.keys()}
    keep = sorted(merged, key=lambda n:(-merged[n],n))[:4]
    total = sum(merged[n] for n in keep)
    for n in merged:
        if n in keep and merged[n] > 0:
            groups[n].add([v.index],merged[n]/total,'REPLACE')
        elif n in original:
            groups[n].remove([v.index])


for v in body.data.vertices:
    x,y,z = v.co
    if tailored and v.index in cloth:
        colors.data[v.index].color = (*cloth[v.index],1)
        continue
    # 顶点染色按衣襟、衣摆和袖口渐变，保留原始布纹及脸、腰扣、护腕的色彩。
    dye = smooth(28,44,z)*(1-smooth(92,104,z))*smooth(-57,-48,x)*(1-smooth(21,27,x))
    dye += smooth(107,116,z)*(1-smooth(151,161,z))*smooth(-55,-43,x)*(1-smooth(25,34,x))
    dye = min(1,dye)
    dirt = smooth(52,32,z)*smooth(23,34,z)
    colors.data[v.index].color=(1-.46*dye-.08*dirt,1-.14*dye-.14*dirt,1-.2*dirt,1)
    if review and x < -48 and z > 94 and (hand_inv @ v.co).y > 1.8:
        # 让独立掌部的色温与面部、原左手接近，关节处保留少量血色差异。
        q = hand_inv @ v.co
        crease = .08*cos(2.5*q.y)*smooth(8,11,q.y)
        colors.data[v.index].color = (.74+crease,.69+crease,.63+crease,1)
    if not review and 149<z<168 and -20<x<-6 and y>3:
        assign(v, {'Ponytail':1}, smooth(3,9,y)*smooth(149,153,z))
    if trailing and x>26 and z<116 and (left_rest.inverted()@v.co).y>1.5:
        colors.data[v.index].color=(.75,.69,.64,1)
    if not trailing and x>26 and z<108:
        wrist=pb['LeftHand'].bone.matrix_local
        q=wrist.inverted()@v.co
        t=smooth(6,21,q.y)
        q.x+=4*t
        q.y-=3*t*t
        q.z-=2*t
        v.co=wrist@q
    if z < 98 and -58 < x < 25:
        blend = smooth(26, 49, z) * (1-smooth(90, 98, z))
        if blend:
            center = -12.4 - max(0, 92-z)*.17
            spread = 16 if trailing else 10
            left = smooth(center-spread, center+spread, x)
            hip = smooth(70, 95, z)
            back = smooth(-11,13,y)
            weights = {}
            for side, factor in [('Left',left), ('Right',1-left)]:
                weights[side+'Apron'] = (1-hip)*factor*(1-back)
                weights[side+'Train'] = (1-hip)*factor*back
            weights['Hips'] = hip
            assign(v, weights, blend)

# 对手部、发束与脸颊按同坐标合并法线；UV 拆缝不可直接焊接。
mesh = body.data
mesh.update()
normals = {}
for poly in mesh.polygons:
    for index in poly.vertices:
        xyz = tuple(round(c,4) for c in mesh.vertices[index].co)
        normals.setdefault(xyz,Vector((0,0,0)))
        normals[xyz] += poly.normal*sqrt(poly.area)
mesh.normals_split_custom_set_from_vertices([normals.get(tuple(round(c,4) for c in v.co),Vector((0,0,1))).normalized() for v in mesh.vertices])

# FBX 把法线图同时误接到金属度和粗糙度。衣料统一消光，保留底色和法线。
tree = body.data.materials[0].node_tree
shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
for key, value in [('Metallic', 0), ('Roughness', .83)]:
    socket = shader.inputs[key]
    for link in list(socket.links):
        tree.links.remove(link)
    socket.default_value = value
for node in tree.nodes:
    if node.type == 'NORMAL_MAP':
        node.inputs['Strength'].default_value = .55


def orient(bone, rotation):
    mat = rotation.to_matrix().to_4x4()
    mat.translation = bone.head.copy()
    bone.matrix = mat


def aim(bone, direction):
    delta = (bone.tail-bone.head).rotation_difference(direction)
    orient(bone, delta @ bone.matrix.to_quaternion())
    update()


def key(p, *points):
    for (a, x), (b, y) in zip(points, points[1:]):
        if p <= b:
            t = max(0, (p-a)/(b-a))
            return Vector(x).lerp(Vector(y), t*t*(3-2*t))
    return Vector(points[-1][1])


def arm(target, direction):
    # 本修订手骨局部 +Y 指向中指；握点在腕前 11cm，剑锋沿 -Z。解析求解肘点。
    upper, lower, hand = (pb['Right'+n] for n in ('Arm', 'ForeArm', 'Hand'))
    z = -direction.normalized()
    y = Vector((-.45, -.38, -1))
    x = y.cross(z).normalized()
    y = z.cross(x)
    rotation = Matrix((x, y, z)).transposed().to_quaternion()
    wrist = origin + target - y*11
    line = wrist-upper.head
    d = min(line.length, upper.length+lower.length-.02)
    axis = line.normalized()
    pole = Vector((-.8, .6, -1))
    pole = (pole-axis*pole.dot(axis)).normalized()
    along = (upper.length**2-lower.length**2+d*d)/(2*d)
    aim(upper, axis*along + pole*sqrt(max(0, upper.length**2-along**2)))
    aim(lower, wrist-lower.head)
    orient(hand, rotation)
    update()
    return (hand.head + y*11 - origin - target).length


def pose(name, i, frames):
    free = name.startswith('Free')
    name = name.removeprefix('Free')
    p = i/frames
    if name == 'Sheathe':
        p = 1-p
    for bone in pb:
        bone.matrix_basis.identity()
    update()
    gait = name in ('Walk', 'Run')
    ref = (run if name == 'Run' else walk)[i if gait else 0]
    for bone in pb:
        if bone.name in ref and bone.name != 'root':
            orient(bone, ref[bone.name])
            update()
    if not gait:
        aim(pb['Head'], Vector((.01,-.015,1)))
        for side, sign in [('Left', 1), ('Right', -1)]:
            aim(pb[side+'UpLeg'], Vector((sign*.14, -.21+sign*.1, -1)))
            aim(pb[side+'Leg'], Vector((sign*.03, .15+sign*.1, -1)))
            aim(pb[side+'Foot'], Vector((sign*.15, -1, -.74)))
            aim(pb[side+'ToeBase'], Vector((sign*.15, -1, 0)))
        twist = .028*sin(2*pi*p) if name=='Idle' else 0
        if name == 'Attack':
            twist = key(p, (0,(0,0)), (.29,(-.54,0)), (.65,(.62,0)), (1,(0,0))).x
        if name in ('Draw', 'Sheathe'):
            twist = .64*sin(pi*min(1,p/.65))
        spine = pb['Spine2']
        orient(spine, Matrix.Rotation(twist, 3, 'Z').to_quaternion() @ spine.matrix.to_quaternion())
        update()
        aim(pb['LeftArm'], Vector((.47, .21, -1)))
        aim(pb['LeftForeArm'], Vector((-.06, -.87, -.84)))
        aim(pb['LeftHand'], Vector((-.54, -.49, -.82)))
    # 下摆只继承大腿的部分摆幅；不跟随抬脚时的小腿反折，前后片各自避让膝部。
    speed = 1 if name=='Run' else .55 if gait else .06
    for part in hem:
        left = part.startswith('Left')
        front = part.endswith('Apron')
        thigh = pb['LeftUpLeg' if left else 'RightUpLeg']
        forward = (thigh.tail-thigh.head).normalized().y
        ripple = .046*speed*cos(2*pi*p+(.23 if left else pi))
        bias = -.034 if front else .02
        drift = forward*(.88 if front == (forward<0) else .61)
        if trailing:
            # 让同侧前后片一起随膝抬起，减少跑步时衣片相剪。
            drift=forward*(.79 if front == (forward<0) else .70)+.08*speed
        aim(pb[part],Vector((.095 if left else -.095,drift+bias+ripple,-1)))
    tail = pb['Ponytail']
    aim(tail,Vector((.18*speed*sin(2*pi*p-.5), .36+.29*speed+.09*speed*sin(4*pi*p), -1)))
    # 以实际蒙皮后的鞋底求高度，不把 FBX 的浮空偏移带进地图。
    evaluated = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    floor = min(v.co.z for v in evaluated.data.vertices)
    # Hips 与 root 连骨，直接改其 location 会在导出时被忽略。
    base = pb['root']
    base.location = base.bone.matrix_local.to_quaternion().inverted() @ Vector((0, 0, -floor+.15))
    update()
    rest, blade = (-36, -24, 105), (-.68, -.91, -.38)
    if name == 'Attack':
        target = key(p, (0,rest), (.29,(-55,-17,168)), (.51,(-18,-53,139)), (.69,(14,-34,116)), (1,rest))
        direction = key(p, (0,blade), (.29,(-.9,.18,.92)), (.51,(.2,-1,.18)), (.69,(1,-.31,-.4)), (1,blade))
    elif name in ('Draw','Sheathe'):
        target = key(p, (0,rest), (.30,(12,-23,112)), (.68,(-39,-54,137)), (.83,(-60,-19,135)), (1,rest))
        direction = key(p, (0,blade), (.15,(.8,-.8,0)), (.30,(.69,.68,-.25)), (.68,(.76,.56,-.35)), (.76,(1,-.55,.08)), (.88,(-.32,-1,.32)), (1,blade))
    else:
        swing = cos(2*pi*p) if gait else .15*sin(2*pi*p)
        target = Vector(rest)+Vector((0, 8*swing, 3*swing))
        if name=='Run':
            target+=Vector((-4,-8,3))
        direction = Vector(blade)+Vector((0,0,.09*swing))
    # 空手移动保留动作原件的自然摆臂；手指沿握剑相反方向放松。
    if not free:
        if trailing and name=='Run':
            running.carry(pb,p,aim,orient,update)
        elif tailored and name in ('Walk','Run','Idle'):
            tailor.carry(pb, name, p, aim, orient, update)
        elif review:
            fit.hold(pb, origin, name, p, target, direction, aim, orient, update, key)
            if tailored:
                tailor.settle(pb, name, p, aim, orient, update)
        else:
            arm(target, direction)
    elif not gait:
        aim(pb['RightArm'],Vector((-.36,.08,-1)))
        aim(pb['RightForeArm'],Vector((.09,-.45,-1)))
        aim(pb['RightHand'],Vector((.14,-.23,-1)))
    if trailing:
        running.balance(pb, left_rest, digits, name, p, orient, update)
    if free or name in ('Draw','Sheathe'):
        # 接柄时食指先扣，余指稍后收紧；收剑动作复用反向时间线。
        for j, digit in enumerate([*digits, 'Thumb']):
            bone = pb['Right'+digit]
            relax = .72 if free else .72*(1-smooth(.19+.015*j,.31+.015*j,p))
            if review:
                fit.relax(pb, hand_rest, digit, relax/.72, j)
                continue
            turn = Matrix.Rotation((-1 if digit!='Thumb' else 1)*relax, 3, 'Z').to_quaternion()
            relative=hand_rest.to_quaternion().inverted()@bone.bone.matrix_local.to_quaternion()
            bone.rotation_quaternion=relative.inverted()@turn@relative


rig.animation_data_create()
for name, frames in [('Idle',48), ('Walk',28), ('Run',18), ('Draw',30), ('Sheathe',30), ('Attack',24),
                     ('FreeIdle',48), ('FreeWalk',28), ('FreeRun',18)]:
    action = bpy.data.actions.new(name)
    rig.animation_data.action = action
    for i in range(frames+1):
        pose(name, i, frames)
        for bone in pb:
            bone.keyframe_insert(data_path='rotation_quaternion', frame=i, group=bone.name)
        pb['root'].keyframe_insert(data_path='location', frame=i, group='root')
    rig.animation_data.action = None
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, action)
    track.mute = True
for track in rig.animation_data.nla_tracks:
    track.mute = False
for bone in pb:
    bone.matrix_basis.identity()
bpy.ops.wm.save_as_mainfile(filepath=str(output/'source.blend'))
bpy.ops.export_scene.gltf(filepath=str(output/'baked.glb'), export_format='GLB', export_tangents=True, export_vertex_color='ACTIVE',
                          export_animation_mode='ACTIONS', export_frame_range=False)
