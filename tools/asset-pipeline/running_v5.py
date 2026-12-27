"""青衫剑客 V5。B 方案在源骨架中重建；厘米制，-Y 向前，Z 向上。"""
from math import cos, sin, pi, radians
import bmesh
from mathutils import Vector, Matrix


def carry(pb, phase, aim, orient, update):
    # 同步右脚蹬地相位。先摆肩肘，再由前臂确定握姿，剑仍完全跟随掌骨。
    t = 2*pi*(phase-.195)
    swing = radians(-36+11*cos(t))
    lift = radians(12+6*cos(t-.28))
    drop = radians(29+5*cos(t-.49))
    aim(pb['RightArm'], Vector((-.26,-sin(swing),-cos(swing))))
    aim(pb['RightForeArm'], Vector((-.118,-sin(lift),-cos(lift))))
    z = Vector((.19,-cos(drop),sin(drop))).normalized()
    arm = pb['RightHand'].head-pb['RightForeArm'].head
    y = (arm-z*arm.dot(z)).normalized()
    orient(pb['RightHand'], Matrix((y.cross(z),y,z)).transposed().to_quaternion())
    update()


def balance(pb, hand, digits, name, p, orient, update):
    # 左手顺着小臂摆动，虎口向前上方，掌心朝内。避免沿用原片伸直的掌板。
    wrist = pb['LeftHand']
    y = (wrist.head-pb['LeftForeArm'].head).normalized()
    x = Vector((1,.09,.03))
    z = x.cross(y).normalized()
    orient(wrist, Matrix((y.cross(z),y,z)).transposed().to_quaternion())
    update()
    effort = .55+.13*cos(2*pi*p) if name=='Run' else .14 if name=='Walk' else .05
    for i, digit in enumerate([*digits,'Thumb']):
        bone = pb['Left'+digit]
        local = hand.to_quaternion().inverted() @ bone.bone.matrix_local.to_quaternion()
        angle = (.12*effort if digit=='Thumb' else .04*i+effort)
        bone.rotation_quaternion = local.inverted() @ Matrix.Rotation(angle,3,'Z').to_quaternion() @ local


def repair(body, hand, digits):
    bm = bmesh.new()
    bm.from_mesh(body.data)
    inv = hand.inverted()
    cut = [v for v in bm.verts if v.co.x>26 and v.co.z<116 and (inv@v.co).y>-.8]
    assert 70 < len(cut) < 450
    bmesh.ops.delete(bm,geom=cut,context='VERTS')
    skin, uv = bm.verts.layers.deform.active, bm.loops.layers.uv.active
    # 肩后原贴图混入头发黑色块，重投到同一贴图的素布区，避开包边。
    for face in bm.faces:
        center = face.calc_center_median()
        if center.z>135 and center.y>-.8 and (center.z>146 or 10<abs(center.x+6.6)<32):
            for loop in face.loops:
                x,y,z = loop.vert.co
                loop[uv].uv=(.416+.0007*(x+6.6),.165+.0012*(z-145)+.0007*y)
    # 跨越腰胯和膝盖的长三角形会在抬腿时反折。先插入中间截面，再按空间位置重算蒙皮。
    long_edges=[e for e in bm.edges if e.calc_length()>17 and all(33<v.co.z<98 for v in e.verts)]
    bmesh.ops.subdivide_edges(bm,edges=long_edges,cuts=1,use_grid_fill=True)
    bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>3])
    # FBX 在 UV 缝处分裂了顶点。按原坐标共享邻域，平顺肩峰和袍身，保留腰封及下摆边缘。
    def key(v):
        return tuple(round(c,4) for c in v.co)
    neighbours = {}
    for v in bm.verts:
        x,y,z = v.co
        if (49<z<100 and -55<x<23) or (134<z<157 and 12<abs(x+6.6)<31):
            neighbours.setdefault(key(v),set()).update(key(e.other_vert(v)) for e in v.link_edges)
    for v in bm.verts:
        adjacent = neighbours.get(key(v))
        # 短边集中在高密度腰饰和极窄 UV 岛；这些点平滑后易翻面或产生零切线。
        if adjacent and min((Vector(k)-v.co).length for k in adjacent)>.45:
            mean = sum((Vector(k) for k in adjacent), Vector((0,0,0)))/len(adjacent)
            v.co += (mean-v.co)*min(.36,.65/max(.01,(mean-v.co).length))

    def tube(path, group, tex=(.917,.365), count=8):
        prev = None
        for i,(x,y,z,a,b,w) in enumerate(path):
            tangent = (Vector(path[min(i+1,len(path)-1)][:3])-Vector(path[max(i-1,0)][:3])).normalized()
            u = tangent.cross(Vector((0,0,1))).normalized()
            v = tangent.cross(u)
            ring = []
            for j in range(count):
                angle = 2*pi*j/count
                point = bm.verts.new(hand @ (Vector((x,y,z))+a*cos(angle)*u+b*sin(angle)*v))
                if w: point[skin][body.vertex_groups['Left'+group].index] = w
                if w<1: point[skin][body.vertex_groups['LeftHand'].index] = 1-w
                ring.append(point)
            faces = [ring[::-1]] if not prev else [[prev[j-1],prev[j],ring[j],ring[j-1]] for j in range(count)]
            if i==len(path)-1: faces.append(ring)
            for j,points in enumerate(faces):
                f = bm.faces.new(points)
                f.smooth = True
                for k,loop in enumerate(f.loops):
                    loop[uv].uv=(tex[0]+.003*(j+int(k in (1,2)))/count,tex[1]+.003*(i+int(k>=2))/len(path))
            prev = ring

    tube([(0,-8,0,4.1,4.6,1),(0,-4,0,4.25,4.8,1),(0,.4,0,3.5,4,.6),
          (0,1.2,0,3.65,4,.3),(0,1.35,0,2.25,3,.3)],'ForeArm',(.872,.51),12)
    tube([(0,-1,0,2.6,3,.5),(0,3,0,2.2,3.15,0),(0,6,0,2.1,4.1,0),
          (.2,8.6,0,1.5,4.05,0),(0,10,0,1.1,3.5,0)],'ForeArm',count=12)
    for i,(name,z) in enumerate(digits.items()):
        reach = [0,.42,-.1,-1.1][i]
        tube([(.1,8.4,z,1,1,0),(0,9.6,z,1.02,.94,.55),(-.6,11.8,z,.92,.9,1),
              (-2,13.35+reach,z,.82,.8,1),(-3.5,13.9+reach,z,.74,.7,1),
              (-4.35,13.7+reach,z,.25,.26,1)],name)
    tube([(0,4,-2,1.9,1.6,0),(-1.5,6,-3,1.5,1.5,.5),(-3.25,8,-3.6,1.25,1.1,1),
          (-4,9.75,-3.4,.94,.98,1),(-4.1,10.1,-3.15,.45,.5,1)],'Thumb')
    bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>4])
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
