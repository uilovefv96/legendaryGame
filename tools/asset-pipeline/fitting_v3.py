"""青衫剑客局部试装。源网格为厘米，腕局部 +Y 为掌轴，-Z 为剑锋。"""
from math import pi, cos, sin, sqrt
import bmesh
from mathutils import Matrix, Vector


def rebuild(body, hand, digits):
    bm = bmesh.new()
    bm.from_mesh(body.data)
    inv = hand.inverted()
    # 移除粘连的指掌、旧腕缘及一体化头发。保留交领和颈根，头部单独装配。
    # 只截腕部小范围。不能沿掌轴无限延伸裁剪面，否则同侧靴子也会被截掉。
    cut = [v for v in bm.verts if (v.co.x < -48 and v.co.z > 94 and (inv @ v.co).y > -1.5)
           or v.co.z > 162.9 or (v.co.z > 161 and v.co.y < -12)]
    bmesh.ops.delete(bm, geom=cut, context='VERTS')
    skin, uv = bm.verts.layers.deform.active, bm.loops.layers.uv.active
    groups = body.vertex_groups
    def tube(path, guide=(0,0,1), tex=(.917,.365), count=10):
        # 相邻截面按切线转向，首尾封口，截面宽厚分别控制。权重在关节两侧连续过渡。
        prev = None
        for i, (xyz, a, b, weights) in enumerate(path):
            t = (Vector(path[min(i+1,len(path)-1)][0])-Vector(path[max(i-1,0)][0])).normalized()
            u = t.cross(Vector(guide)).normalized()
            v = t.cross(u)
            ring = []
            for j in range(count):
                angle = 2*pi*j/count
                point = bm.verts.new(hand @ (Vector(xyz)+a*cos(angle)*u+b*sin(angle)*v))
                for name, w in weights.items():
                    point[skin][groups['Right'+name].index] = w
                ring.append(point)
            polys = []
            if not prev:
                polys.append(list(reversed(ring)))
            else:
                for j in range(count):
                    k=(j+1)%count
                    polys.append([prev[j],prev[k],ring[k],ring[j]])
            if i == len(path)-1:
                polys.append(ring)
            for j, poly in enumerate(polys):
                f = bm.faces.new(poly)
                f.smooth = True
                for k, loop in enumerate(f.loops):
                    loop[uv].uv = (tex[0]+.004*((j+int(k in (1,2)))/count-.5),tex[1]+.004*((i+int(k>=2))/len(path)-.5))
            prev = ring

    wrist, palm = {'ForeArm':1}, {'Hand':1}
    mid = {'ForeArm':.5,'Hand':.5}
    tube([((.6,-10,0),4.1,4.85,wrist),((.7,-8.6,0),4.65,5.1,wrist),
          ((.75,-5,0),4.25,4.9,wrist),((.7,-1,0),3.47,4.05,wrist),
          ((.65,1,0),3.22,3.84,mid),((.65,1.6,0),3.15,3.76,mid),
          ((.65,1.7,0),2.12,2.96,mid)], tex=(.872,.51),count=16)
    for y,r in [(-7.7,4.62),(-.3,3.53)]:
        tube([((.7,y+offset,0),r+d,r+.6+d,wrist if y<-1 else mid)
              for offset,d in [(-.4,-.23),(-.31,.19),(.28,.12),(.34,-.23)]],tex=(.52,.872),count=16)
    tube([((.65,-1,0),2.55,3.0,mid),((.7,2,0),2.27,3.15,palm),((.9,4.6,0),2.23,3.4,palm),
          ((1.45,6.6,0),2.15,3.92,palm),((2.4,8.3,0),1.52,4.03,palm),
          ((2.93,10,0),1.34,3.9,palm),((2.8,11.3,0),1.05,3.68,palm),
          ((2.72,11.76,0),.57,3.3,palm)],count=14)
    for j,(name,z) in enumerate(digits.items()):
        middle, end = name+'Mid', name+'Tip'
        base, joint, tip = {name:1}, {middle:1}, {end:1}
        a, b = {name:.5,middle:.5}, {middle:.5,end:.5}
        scale = [1,1.04,.98,.86][j]
        # 食指和小指略短，中指最长，避免松手时四指等长、平行粘连。
        tube([((x,y,z),r*scale,r*.95*scale,w) for x,y,r,w in [
            (2.89,9.6,1,palm),(2.7,11,1.09,{'Hand':.5,name:.5}),(2.28,12.56,1,base),
            (.61,13.51,.91,base),(0,13.62,.97,a),(-.74,13.54,.87,joint),
            (-2.14,12.61,.81,joint),(-2.43,12.03,.86,b),(-2.51,11.54,.81,tip),
            (-2.34,10.22+[.18,-.21,.03,.71][j],.73,tip),(-2.18,9.74+[.18,-.21,.03,.71][j],.55,tip),(-2.1,9.59+[.18,-.21,.03,.71][j],.24,tip)]])
    thumb={'Thumb':1}
    tube([((1,4.6,-1.4),1.96,1.86,palm),((-.23,6.4,-2.42),1.7,1.58,{'Hand':.55,'Thumb':.45}),
          ((-1.98,7.94,-3.32),1.27,1.29,thumb),((-3.13,9.4,-3.57),1.16,1.15,thumb),
          ((-3.89,10.4,-2.94),1.06,1.08,thumb),((-4,11.21,-1.63),.94,1,thumb),
          ((-3.83,11.56,-.95),.63,.68,thumb),((-3.75,11.7,-.76),.24,.26,thumb)],guide=(1,0,0))
    bmesh.ops.triangulate(bm,faces=[face for face in bm.faces if len(face.verts)>4])
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()


def relax(pb, hand, digit, amount, index):
    # 围绕各自关节在掌平面伸指，小指略迟、略弯。拇指从食指外侧退出。
    angles = [(-.11,'')] if digit=='Thumb' else [(-1.05+.072*index,''),(-.73,'Mid'),(-.65,'Tip')]
    for angle, suffix in angles:
        bone = pb['Right'+digit+suffix]
        relative = hand.to_quaternion().inverted() @ bone.bone.matrix_local.to_quaternion()
        turn = Matrix.Rotation(angle*amount, 3,'Z').to_quaternion()
        bone.rotation_quaternion = relative.inverted() @ turn @ relative


def hold(pb, origin, name, p, target, direction, aim, orient, update, key):
    # 肘部沿肩到握点的圆周活动。先把掌长计入前臂，再在掌面偏转范围内追随剑锋。
    upper, lower, hand = (pb['Right'+n] for n in ('Arm','ForeArm','Hand'))
    rest, blade = (-33,-24,107), (-.68,.26,-.94)
    if name == 'Attack':
        target = key(p,(0,rest),(.29,(-49,-24,153)),(.51,(-25,-50,140)),(.69,(21,-32,123)),(1,rest))
        direction = key(p,(0,blade),(.15,(-1,.2,.06)),(.29,(-.82,-.16,.98)),
                        (.51,(-.42,-1,.23)),(.69,(.04,-1,-.05)),(.83,(-.48,-.7,-.5)),(1,blade))
    elif name in ('Draw','Sheathe'):
        target = key(p,(0,rest),(.30,(12,-23,112)),(.68,(-39,-54,137)),(.83,(-54,-32,136)),(1,rest))
        direction = key(p,(0,blade),(.15,(.35,.25,-1)),(.30,(.69,.68,-.25)),(.68,(.76,.56,-.35)),
                        (.76,(.65,-.56,-.67)),(.88,(-.48,-.51,-.76)),(1,blade))
    else:
        target += Vector(rest)-Vector((-36,-24,105))
        direction += Vector(blade)-Vector((-.68,-.91,-.38))
    line = origin + target - upper.head
    a,b = upper.length,lower.length+11
    d = min(line.length, a+b-.4)
    axis = line.normalized()
    pole = Vector((-.82,.58,-.65))
    pole = (pole-axis*pole.dot(axis)).normalized()
    along = (a*a-b*b+d*d)/(2*d)
    elbow = axis*along + pole*sqrt(max(0,a*a-along*along))
    aim(upper,elbow)
    reach = axis*d-elbow
    straight = reach.normalized()
    # 将偏转限制在掌轴两侧，避免剑身接近平行前臂时用叉积直接反折手腕。
    z = -direction.normalized()
    lateral = z-straight*z.dot(straight)
    y = (straight-lateral.normalized()*max(-.24,min(.24,z.dot(straight)))).normalized()
    x = y.cross(z).normalized()
    z = x.cross(y)
    fore = (reach-11*y).normalized()
    aim(lower,fore)
    orient(hand, Matrix((x,y,z)).transposed().to_quaternion())
    update()
