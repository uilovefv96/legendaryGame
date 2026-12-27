"""Blender 4.5 无窗口批处理。原件保留，按同名关节重定向，输出以米为单位。"""
import sys
from pathlib import Path
from math import sin, cos, pi, sqrt
import bpy
from mathutils import Vector, Matrix

source, output = map(Path, sys.argv[sys.argv.index('--') + 1:])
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
rig.name, body.name = 'JianghuMale01', 'Qingshan'
pb = rig.pose.bones
origin = pb['Hips'].bone.head_local.copy()
origin.z = 0
rig.location = -origin*.01
scene.frame_start, scene.frame_end = 0, 48
update = bpy.context.view_layer.update


def smooth(a, b, v):
    t = min(1, max(0, (v-a)/(b-a)))
    return t*t*(3-2*t)


# 该修订的云端蒙皮把同一衣片的相邻点随机分给了两腿，UV 边界也会被撕开。
# 沿两腿中线重新分配下摆权重；中线随斜置的右腿偏移，并在膝上向髋部平滑过渡。
groups = body.vertex_groups
hand_rest = pb['RightHand'].bone.matrix_local
for v in body.data.vertices:
    x,y,z = v.co
    if z < 98 and -58 < x < 25:
        blend = smooth(31, 43, z) * (1-smooth(90, 98, z))
        if blend:
            center = -12.4 - max(0, 92-z)*.17
            left = smooth(center-10, center+10, x)
            hip = smooth(65, 96, z)
            shin = (1-smooth(32,57,z))*.55
            weights = {'Hips': hip}
            for side, factor in [('Left',left), ('Right',1-left)]:
                weights[side+'UpLeg'] = (1-hip)*factor*(1-shin)
                weights[side+'Leg'] = (1-hip)*factor*shin
            original = {groups[g.group].name:g.weight for g in v.groups}
            merged = {n:original.get(n,0)*(1-blend)+weights.get(n,0)*blend for n in original.keys() | weights.keys()}
            keep = sorted(merged, key=lambda n:(-merged[n],n))[:4]
            total = sum(merged[n] for n in keep)
            for n in merged:
                if n in keep and merged[n] > 0:
                    groups[n].add([v.index],merged[n]/total,'REPLACE')
                elif n in original:
                    groups[n].remove([v.index])
    if x < -50 and z > 94:
        point = hand_rest.inverted() @ v.co
        if point.y > 0:
            # 低模没有指骨，按掌骨距离弯曲指尖，给直径 3.4cm 的剑柄留出空间。
            t = smooth(5,14,point.y)
            angle = -.45+3.8*smooth(9,22,point.y)
            point.x = point.x*(1-t) + (3.2*cos(angle) + (point.x-5)*.32)*t
            point.y = point.y*(1-t) + (11+3.2*sin(angle))*t
            point.z -= 2*t
            v.co = hand_rest @ point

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
    p = i/frames
    if name == 'Sheathe':
        p = 1-p
    for bone in pb:
        bone.matrix_basis.identity()
    update()
    gait = name in ('Walk', 'Run')
    ref = (run if name == 'Run' else walk)[i if gait else 0]
    for bone in pb:
        if bone.name != 'root':
            orient(bone, ref[bone.name])
            update()
    if not gait:
        aim(pb['Head'], Vector((.05,-.05,1)))
        for side, sign in [('Left', 1), ('Right', -1)]:
            aim(pb[side+'UpLeg'], Vector((sign*.14, -.21+sign*.1, -1)))
            aim(pb[side+'Leg'], Vector((sign*.03, .15+sign*.1, -1)))
            aim(pb[side+'Foot'], Vector((sign*.15, -1, -.74)))
            aim(pb[side+'ToeBase'], Vector((sign*.15, -1, 0)))
        twist = 0
        if name == 'Attack':
            twist = key(p, (0,(0,0)), (.29,(-.54,0)), (.65,(.62,0)), (1,(0,0))).x
        if name in ('Draw', 'Sheathe'):
            twist = .64*sin(pi*min(1,p/.65))
        spine = pb['Spine2']
        orient(spine, Matrix.Rotation(twist, 3, 'Z').to_quaternion() @ spine.matrix.to_quaternion())
        update()
        aim(pb['LeftArm'], Vector((.45, .16, -1)))
        aim(pb['LeftForeArm'], Vector((-.12, -.68, -1)))
        aim(pb['LeftHand'], Vector((-.25, -.55, -1)))
    # 以实际蒙皮后的鞋底求高度，不把 FBX 的浮空偏移带进地图。
    evaluated = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    floor = min(v.co.z for v in evaluated.data.vertices)
    # Hips 与 root 连骨，直接改其 location 会在导出时被忽略。
    base = pb['root']
    base.location = base.bone.matrix_local.to_quaternion().inverted() @ Vector((0, 0, -floor+.15))
    update()
    rest, blade = (-37, -26, 99), (-.78, -.91, -.52)
    if name == 'Attack':
        target = key(p, (0,rest), (.29,(-55,-17,168)), (.51,(-18,-53,139)), (.69,(14,-34,116)), (1,rest))
        direction = key(p, (0,blade), (.29,(-.9,.18,.92)), (.51,(.2,-1,.18)), (.69,(1,-.31,-.4)), (1,blade))
    elif name in ('Draw','Sheathe'):
        target = key(p, (0,rest), (.30,(12,-23,112)), (.68,(-39,-54,137)), (.83,(-60,-19,135)), (1,rest))
        direction = key(p, (0,blade), (.15,(.8,-.8,0)), (.30,(.69,.68,-.25)), (.68,(.76,.56,-.35)), (.76,(1,-.55,.08)), (.88,(-.32,-1,.32)), (1,blade))
    else:
        swing = cos(2*pi*p) if gait else .08*sin(2*pi*p)
        target = Vector(rest)+Vector((0, 8*swing, 3*swing))
        direction = Vector(blade)+Vector((0,0,.09*swing))
    arm(target, direction)


rig.animation_data_create()
for name, frames in [('Idle',48), ('Walk',28), ('Run',18), ('Draw',30), ('Sheathe',30), ('Attack',24)]:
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
bpy.ops.export_scene.gltf(filepath=str(output/'baked.glb'), export_format='GLB', export_tangents=True,
                          export_animation_mode='ACTIONS', export_frame_range=False)
