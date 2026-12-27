"""青衫剑客样板：CC0 人头底网、自制衣服、骨架与动作。Blender 4.5 后台运行。"""
import hashlib
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
court = args[2:] == ['--court']
assert court or len(args) == 2
source, output = map(Path, args[:2])
assert hashlib.sha256(source.read_bytes()).hexdigest() == '8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
colors = ['66918a','abc7bf','ebebdb','3e535c','304653','293037','ba9360','c89574','20262c','303a44','71887f']
if court:
    sys.path.insert(0, str(Path(__file__).parent))
    import court_swordsman as costume
    colors = costume.COLORS
mats = []
for i, color in enumerate(colors):
    mat = bpy.data.materials.new(['青灰布','浅青布','月白领','束腿裤','玄青靴','腰带','旧铜','肤色','墨色发','发束高光','绑腿','霜刃','乌钢','朱砂','竹篾'][i])
    mat.use_nodes = True
    # 色卡使用 sRGB，写入材质前转为线性值。
    rgb = [(int(color[j:j+2], 16) / 255 + .055) / 1.055 for j in [0,2,4]]
    shader=next(node for node in mat.node_tree.nodes if node.type=='BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = (*[v**2.4 for v in rgb],1)
    shader.inputs['Roughness'].default_value = .38 if i in (11,12) else .83
    mats.append(mat)

# Z 向上、-Y 向前。关节在服装横截面处，裙摆不进入腿部的运动范围。
spec = {'Hips':((0,0,.96),(0,0,1.09),None), 'Spine2':((0,0,1.09),(0,0,1.46),'Hips'),
        'Head':((0,0,1.46),(0,0,1.71),'Spine2'), 'HairTie':((0,.074,1.69),(0,.142,1.63),'Head')}
for sign, side in [(1,'Left'),(-1,'Right')]:
    x = sign*.105
    spec[side+'Thigh'] = ((x,0,.96),(x,-.015,.52),'Hips')
    spec[side+'Shin'] = ((x,-.015,.52),(x,.012,.121),'%sThigh'%side)
    spec[side+'Foot'] = ((x,.012,.121),(x,-.138,.065),'%sShin'%side)
    a,b,c,d=(sign*.184,0,1.43),(sign*.271,-.004,1.17),(sign*.292,-.024,.94),(sign*.297,-.036,.861)
    spec[side+'UpperArm']=(a,b,'Spine2'); spec[side+'Forearm']=(b,c,side+'UpperArm'); spec[side+'Hand']=(c,d,side+'Forearm')
if court:
    spec['SwordGrip'] = (costume.GRIP, Vector(costume.GRIP)+Vector((0,-.1,0)), 'RightHand')
rig_data=bpy.data.armatures.new('青衫共用骨架'); rig=bpy.data.objects.new('QingshanRig',rig_data)
scene.collection.objects.link(rig); bpy.context.view_layer.objects.active=rig; rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for name,(head,tail,parent) in spec.items():
    bone=rig_data.edit_bones.new(name); bone.head=head; bone.tail=tail
    if parent: bone.parent=rig_data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

verts, faces, weights, surfaces = [], [], [], []
def face(vertices, material):
    faces.append(tuple(vertices)); surfaces.append(material)

def rings(rows, n=12, orient=None):
    start=len(verts)
    for center,w,d,bones,material in rows:
        x,y,z=center
        for i in range(n):
            angle=2*math.pi*i/n
            u,v=w*math.cos(angle),d*math.sin(angle)
            delta=Vector((u,v,0)) if orient is None else orient[0]*u+orient[1]*v
            verts.append((x+delta.x,y+delta.y,z+delta.z)); weights.append(bones)
    face(reversed(range(start,start+n)),rows[0][-1])
    for j in range(len(rows)-1):
        offset=start+j*n
        for i in range(n):
            k=(i+1)%n
            face((offset+i,offset+k,offset+n+k,offset+n+i),rows[j][-1])
    face(range(start+(len(rows)-1)*n,start+len(rows)*n),rows[-1][-1])

def section(x,y,z,w,d,bone,mat):
    return ((x,y,z),w,d,({bone:1.} if isinstance(bone,str) else bone),mat)

def ellipsoid(center,radii,bone,mat,n=12,k=8):
    x,y,z=center; w,d,h=radii
    rings([section(x,y,z+h*math.sin(a),w*math.cos(a),d*math.cos(a),bone,mat)
           for i in range(k+1) for a in [-1.56+3.12*i/k]],n)

# 短交领、腰封与该区域的躯干权重独立于大腿。
rings([section(0,0,z,w,d,b,m) for z,w,d,b,m in [(.914,.145,.095,'Hips',0),(.99,.157,.102,'Hips',0),(1.074,.137,.088,'Hips',0),
     (1.166,.143,.099,'Spine2',0),(1.28,.187,.115,'Spine2',0),(1.397,.197,.101,'Spine2',0),(1.46,.075,.066,'Spine2',2)]],20)
rings([section(0,0,z,w,d,'Hips',m) for z,w,d,m in [(1.008,.154,.103,5),(1.022,.155,.104,6),(1.030,.154,.103,5),(1.078,.143,.099,5),(1.084,.141,.096,6)]],20)
ellipsoid((-.027,-.105,1.049),(.032,.012,.023),'Hips',6)
ellipsoid((0,-.001,1.485),(.058,.056,.084),'Head',7)
# 前胸外层交领，低饱和月白在游戏镜头下保留辨识度。
def lapel(points, mat, reverse=False):
    at = len(verts)
    verts.extend(points); weights.extend([{'Spine2':1.}]*len(points))
    for i in range(0,len(points)-2,2):
        patch=(at+i,at+i+1,at+i+3,at+i+2)
        face(reversed(patch) if reverse else patch,mat)

lapel([(-.071,-.044,1.473),(-.109,-.061,1.432),(-.052,-.105,1.369),(-.090,-.11,1.355),
       (.02,-.120,1.283),(-.023,-.119,1.263),(.084,-.095,1.153),(.049,-.101,1.137)],2)
lapel([(.072,-.047,1.473),(.118,-.069,1.432),(.055,-.104,1.375),(.094,-.105,1.354),
       (-.007,-.125,1.293),(.023,-.126,1.266)],2,reverse=True)

for sign,side in [(1,'Left'),(-1,'Right')]:
    t,s,f=(side+k for k in ('Thigh','Shin','Foot'))
    x=sign*.105
    # 裤腿使用独立拓扑，膝盖仅在同侧大腿与小腿间渐变。
    rings([section(x,y,z,w*slim,d*slim,b,m) for y,z,w,d,b,m in [(.012,.12,.048,.047,s,3),(.005,.185,.054,.051,s,10),
         (.004,.29,.059,.062,s,3),(-.006,.467,.066,.064,s,3),(-.015,.52,.065,.068,{t:.5,s:.5},3),
         (-.006,.578,.073,.076,t,3),(0,.721,.086,.088,t,3),(0,.86,.093,.098,t,3),(0,.962,.091,.092,t,3)]
         for slim in [.76 if court and z>.7 else 1]],14)
    rings([section(x,y,z,w,d,b,m) for y,z,w,d,b,m in [(-.044,.010,.053,.104,f,4),(-.045,.029,.056,.109,f,4),
         (-.043,.053,.056,.106,f,4),(-.025,.078,.051,.084,f,4),(.005,.11,.051,.052,{f:.62,s:.38},4),
         (.007,.15,.052,.052,s,4),(.007,.192,.053,.052,s,10),(.007,.208,.052,.05,s,10)]],14)
    a,b,c,h=(side+k for k in ('UpperArm','Forearm','Forearm','Hand'))
    rings([section(sign*x,0,z,w,d,bone,mat) for x,z,w,d,bone,mat in [(.293,.948,.041,.047,h,5),
         (.287,.982,.044,.049,c,2),(.281,1.015,.046,.051,c,5),(.275,1.105,.050,.056,c,1),
         (.269,1.169,.058,.058,{a:.5,b:.5},0),(.243,1.243,.066,.066,a,0),(.213,1.337,.078,.079,a,1),
         (.182,1.402,.071,.078,a,1),(.173,1.44,.057,.064,a,0)]],14)
    if not court or sign>0:
        ellipsoid((sign*.296,-.024,.910),(.044,.046,.06),h,7)

if court:
    costume.dress(rings, section, ellipsoid, verts, weights, face)

# 保留 MPFB 真实五官的轮廓，只取衣领上方；隐藏在发冠下的边线可保留。
raw, skin_faces=[],[]; group=''
for line in source.read_text().splitlines():
    parts=line.split()
    if not parts: continue
    if parts[0]=='v': raw.append(tuple(map(float,parts[1:4])))
    if parts[0]=='g': group=parts[1]
    if parts[0]=='f' and group=='body':
        ids=[int(word.split('/')[0])-1 for word in parts[1:]]
        if min(raw[i][1] for i in ids)>5.81: skin_faces.append(ids)
head_indices=sorted({i for poly in skin_faces for i in poly}); lookup={i:j for j,i in enumerate(head_indices)}
mesh=bpy.data.meshes.new('MPFB Head'); mesh.from_pydata([(raw[i][0]*.113,-(raw[i][2]-.49)*.107,1.47+(raw[i][1]-5.81)*.112) for i in head_indices],[],[[lookup[i] for i in poly] for poly in skin_faces]); mesh.update()
head=bpy.data.objects.new('MPFB Head',mesh); scene.collection.objects.link(head); bpy.context.view_layer.objects.active=head
mod=head.modifiers.new('头部低模','DECIMATE'); mod.ratio=.15
bpy.ops.object.modifier_apply(modifier=mod.name)
start=len(verts)
verts.extend(tuple(v.co) for v in head.data.vertices); weights.extend([{'Head':1.}]*len(head.data.vertices))
for poly in head.data.polygons: face([i+start for i in poly.vertices],7)
bpy.data.objects.remove(head,do_unlink=True)
# 头发帽片、高束发和发梢分别建模，帽片不遮住整个面部。
for side in [-1,1]:
    ellipsoid((side*.081,.005,1.634),(.021,.076,.084),'Head',8,10,7)
ellipsoid((0,.033,1.707 if court else 1.721),(.103,.088,.068),'Head',8)
if not court:
    ellipsoid((0,.075,1.769),(.055,.069,.059),'Head',9,10,7)
    ellipsoid((0,.107,1.745),(.036,.037,.026),'Head',6,10,6)
    ellipsoid((0,.131,1.676),(.041,.052,.090),'HairTie',8)
# 手工眉眼和发际线只突出长距离仍看得见的明暗，不用高频贴图。
for sign in [-1,1]:
    ellipsoid((sign*.038,-.105,1.646),(.024,.007,.008),'Head',8,8,4)
    ellipsoid((sign*.038,-.107,1.628),(.012,.007,.006),'Head',8,8,4)

mesh=bpy.data.meshes.new('青衫剑客'); mesh.from_pydata(verts,[],faces); mesh.update()
assert not mesh.validate(), '服装网格包含无效面'
fig=bpy.data.objects.new('青衫剑客',mesh); scene.collection.objects.link(fig)
if not court: fig.parent=rig
for mat in mats: mesh.materials.append(mat)
for poly,idx in zip(mesh.polygons,surfaces): poly.material_index=idx; poly.use_smooth=True
if court:
    costume.weather(mesh)
    for i in [0,1]:
        shader=next(node for node in mats[i].node_tree.nodes if node.type=='BSDF_PRINCIPLED')
        shader.inputs['Base Color'].default_value=(1,1,1,1)
        shader.inputs['Roughness'].default_value=.88 if i==0 else .38
for name in spec:
    group=fig.vertex_groups.new(name=name)
    for i,w in enumerate(weights):
        if name in w:group.add([i],w[name],'REPLACE')
mod=fig.modifiers.new('分腿蒙皮','ARMATURE'); mod.object=rig
mesh.calc_loop_triangles(); triangles=len(mesh.loop_triangles)
assert 3000 <= triangles <= (16000 if court else 8000), triangles

# 骨盆原地，双脚分别按支撑/摆动相位求两节腿的位置；动画不会驱动网络坐标。
poses=rig.pose.bones
for bone in poses: bone.rotation_mode='QUATERNION'
def aim(name, v):
    pb=poses[name]; axis=pb.matrix.to_quaternion() @ Vector((0,1,0))
    rotation=axis.rotation_difference(Vector(v).normalized()).to_matrix().to_4x4()
    matrix=rotation@pb.matrix; matrix.translation=pb.matrix.translation
    pb.matrix=matrix
    bpy.context.view_layer.update()

def leg(side, foot_y, foot_z):
    t,s,f=(side+k for k in ('Thigh','Shin','Foot'))
    hip=poses[t].head.copy()
    foot=Vector((hip.x,foot_y,foot_z))
    delta=foot-hip; dist=delta.length; line=delta.normalized()
    a,b=poses[t].length,poses[s].length
    dist=min(dist, a+b-.00001)
    projection=(a*a-b*b+dist*dist)/(2*dist)
    perp=Vector((0,line.z,-line.y))
    knee=hip+line*projection+perp*math.sqrt(max(0,a*a-projection*projection))
    aim(t,knee-hip); aim(s,foot-knee)
    aim(f,(0,-1,-.373))

def bake(name,duration,plan):
    action=bpy.data.actions.new(name); rig.animation_data_create(); rig.animation_data.action=action
    for frame in range(duration+1):
        for bone in poses: bone.matrix_basis.identity()
        bpy.context.view_layer.update()
        plan(frame/duration)
        for bone in poses:
            bone.keyframe_insert(data_path='rotation_quaternion',frame=frame,group=bone.name)
        poses['Hips'].keyframe_insert(data_path='location',frame=frame,group='Hips')
    rig.animation_data.action=None
    track=rig.animation_data.nla_tracks.new(); track.name=name; track.strips.new(name,0,action)
    track.mute=True

def posture(lift):
    pb=poses['Hips']; pb.location=pb.bone.matrix_local.to_quaternion().inverted()@Vector((0,0,lift)); bpy.context.view_layer.update()

def idle(p):
    posture(-.025+.004*math.sin(2*math.pi*p))
    leg('Left',-.028,.121); leg('Right',.047,.121)
    aim('RightUpperArm',(-.11,-.06,-.9)); aim('RightForearm',(-.12,-.25,-.9))
    aim('RightHand',(0,-.2,-1)); aim('HairTie',(0,.71,-.73))

def walk(p):
    posture(-.041+.014*(1-math.cos(4*math.pi*p))*.5)
    for i,side in enumerate(('Left','Right')):
        phase=(p+i*.5)%1; stride=.47
        if phase<.60: foot_y=-stride*.5+stride*phase/.60; lift=0
        else:
            swing=(phase-.60)/.40; foot_y=stride*(.5-swing*swing*(3-2*swing)); lift=.132*math.sin(math.pi*swing)
        leg(side,foot_y,.121+lift)
        ankle=poses[side+'Foot'].head
        # 检查每个烘焙帧。支撑脚应贴地，摆动脚按预定轨迹抬起。
        assert abs(ankle.z-(.121+lift)) < .008 and abs(ankle.y-foot_y) < .008, (side,p,tuple(ankle))
        sign=1 if i==0 else -1
        arm_swing=math.cos(2*math.pi*phase)
        aim(side+'UpperArm',(sign*.3,.41*arm_swing,-1))
        aim(side+'Forearm',(sign*.07,.32*arm_swing-.27,-1))
        aim(side+'Hand',(sign*.04,.21*arm_swing-.24,-1))
    aim('HairTie',(.11*math.sin(2*math.pi*p),.72,-.69))

def attack(p):
    posture(-.045-.028*math.sin(math.pi*p))
    leg('Left',.08,.121); leg('Right',-.15,.121)
    # 蓄力、挥过身前、回收三个阶段，手骨与剑插槽共用变换。
    def sample(keys):
        for (a,x),(b,y) in zip(keys,keys[1:]):
            if p<=b:
                t=(p-a)/(b-a); return Vector(x).lerp(Vector(y),t*t*(3-2*t))
        return Vector(keys[-1][1])
    aim('RightUpperArm',sample([(0,(-.25,-.11,-1)),(.26,(-.78,.22,.58)),(.54,(.46,-.91,.12)),(1,(-.25,-.11,-1))]))
    aim('RightForearm',sample([(0,(-.11,-.3,-1)),(.26,(-.24,.24,.94)),(.54,(.96,-.62,.06)),(1,(-.11,-.3,-1))]))
    aim('RightHand',sample([(0,(0,-.2,-1)),(.26,(-.76,.44,.56)),(.54,(.98,-.38,.15)),(1,(0,-.2,-1))]))
    aim('LeftUpperArm',(.37,-.24,-1)); aim('LeftForearm',(.24,-.62,-.72))

if court:
    for name, duration in [('Idle',48),('Walk',24),('Attack',24)]:
        bake(name,duration,lambda p:costume.pose(name,p,poses,posture,leg,aim))
else:
    bake('Idle',48,idle); bake('Walk',26,walk); bake('Attack',18,attack)
for track in rig.animation_data.nla_tracks: track.mute=False
for bone in poses: bone.matrix_basis.identity()
scene.frame_start=0; scene.frame_end=48
bpy.ops.export_scene.gltf(filepath=str(output),export_format='GLB',export_animation_mode='ACTIONS',export_frame_range=False,
                          export_vertex_color='ACTIVE' if court else 'MATERIAL')
assert output.stat().st_size<1_048_576, output.stat().st_size
print(f'青衫剑客：{triangles} 三角面，{output.stat().st_size} 字节')
