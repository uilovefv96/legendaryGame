"""青衫剑客 V4：交领裁片与随步持剑。沿用 FBX 的厘米坐标，前方为 -Y。"""
from math import sin, cos, pi
import bmesh
from mathutils import Matrix, Vector


def carry(pb, name, phase, aim, orient, update):
    upper, lower, palm = (pb['Right'+n] for n in ('Arm','ForeArm','Hand'))
    # 步行保留原片肩、肘的旋转，只收敛前臂向内的分量，握柄避开右腿。
    # 跑步的原始摆臂会横穿腰腹，降低摆幅并将腕点留在身体右侧。
    if name=='Idle':
        aim(upper,Vector((-.27,.02,-1)))
        aim(lower,Vector((-.09,-.35,-1)))
    elif name=='Run':
        direction=(upper.tail-upper.head).normalized()
        aim(upper,Vector((-.33,direction.y*.82,-.8)))
        arm=(lower.tail-lower.head).normalized()
        aim(lower,Vector((-.13,-.76+.24*arm.y,-.63+.35*arm.z)))
    else:
        arm=(lower.tail-lower.head).normalized()
        aim(lower,Vector((-.105+.18*arm.x,arm.y*.72-.19,arm.z)))
    # 以小臂为掌轴基线，剑锋斜向外下，腕部只作小角度偏转。剑在运行时跟随右掌。
    arm=(palm.head-lower.head).normalized()
    guide=Vector((-.57,.8,-.58))
    lateral=(guide-arm*arm.dot(guide)).normalized()
    tilt=.32+.022*sin(2*pi*phase)
    y=(arm-lateral*tilt).normalized()
    z=-(lateral+arm*tilt).normalized()
    orient(palm,Matrix((y.cross(z),y,z)).transposed().to_quaternion())
    update()


def settle(pb, name, phase, aim, orient, update):
    # 在拔剑离鞘、横斩起势和收势的空档与自然持剑姿态交接，绝不改动接柄区间。
    edge=min(phase,1-phase) if name=='Attack' else 1-phase
    window=.16 if name=='Attack' else .15
    if edge>=window:
        return
    arm=[pb['Right'+key] for key in ('Arm','ForeArm','Hand')]
    saved=[bone.rotation_quaternion.copy() for bone in arm]
    carry(pb,'Idle',0,aim,orient,update)
    t=edge/window
    for bone,quat in zip(arm,saved):
        bone.rotation_quaternion=bone.rotation_quaternion.slerp(quat,t*t*(3-2*t))
    update()


def collar(body):
    bm=bmesh.new()
    bm.from_mesh(body.data)
    uv=bm.loops.layers.uv.active
    skin=bm.verts.layers.deform.active
    dye={}
    # 旧交领与胸前衣片是同一张网格，向内收为衬底，避免删掉共边后肩头开洞。
    for v in bm.verts:
        x,y,z=v.co
        if z>143 and abs(x+6.6)<16:
            t=min(1,(z-143)/10)*min(1,(16-abs(x+6.6))/4)
            v.co.y+=( -2-y)*t*.28
            v.co.z-=max(0,z-155)*t*.93
        if 122<z<148 and y<-10:
            # 压低旧衣襟的凸缝，防止跨步扭身时旧布料从压边中露出。
            seam=-15+(z-132)*.67
            v.co.y+=max(0,1-abs(x-seam)/9)*min(1,(z-122)/5,(148-z)/5)*2.1
        radius=abs(x+6.6)
        if 12<radius<31 and z>144:
            t=min(1,(radius-12)/5,(31-radius)/7)
            v.co.z-=max(0,z-149+.145*(x+6.6))*.58*t

    def point(co,colour):
        x,y,z=co
        v=bm.verts.new(co)
        # 领口主要随胸骨，后领轻跟颈根。接近肩缝处渐变到锁骨。
        neck=max(0,min(.2,(z-155)*.032))
        shoulder=max(0,min(.52,(abs(x+7)-9)*.045))
        for name,weight in [('Spine2',1-neck-shoulder),('Neck',neck),
                            ('RightShoulder' if x<-7 else 'LeftShoulder',shoulder)]:
            if weight>0: v[skin][body.vertex_groups[name].index]=weight
        dye[v]=colour
        return v

    def quad(points,reverse=False):
        f=bm.faces.new(points[::-1] if reverse else points)
        f.smooth=True
        # 从原材质浅色布纹内取样，交领与原衣共用一套贴图，染色保存在顶点上。
        for loop in f.loops:
            x,y,z=loop.vert.co
            loop[uv].uv=(.738+.00012*x,.335+(z-148)*.00054)

    def tone(rgb,k):
        return tuple(min(1,c*k) for c in rgb)

    linen=(1,.98,.86)
    blue=(.195,.32,.365)
    # 肩片包到后颈；每圈前侧稍低，后侧托住后领。
    last=None
    for z,w,front,back,dip in [(143,13,10,7,3),(151,18,10.7,10,4.3),(154.5,17,9.6,10,4),
                               (156,14,8.7,9.3,4),(158,9.1,7.7,7,4.4),(159.8,5.1,6.1,5,6.5)]:
        ring=[]
        for i in range(32):
            a=2*pi*i/32
            x=w*cos(a)
            y=(front if sin(a)<0 else back)*sin(a)
            height=z-dip*max(0,-sin(a))**2-.105*x
            rgb=(.37,.51,.54) if z<159 else (.53,.54,.5)
            ring.append(point((-6.6+x,-2.4+y,height),tone(rgb,.95+.055*cos(a*8))))
        if last:
            for i in range(len(ring)):
                j=(i+1)%len(ring)
                quad([last[i],last[j],ring[j],ring[i]])
        last=ring

    # 左右领缘的内外边线，沿前胸错层交叠。让内衬、外襟、压边各自具有厚度。
    def lapel(sign):
        over=sign==1
        rows=[((0,3.3,162.6),(0,7.1,158.4)),((4.6,2,162.1),(7.2,5.4,158)),
              ((5.45,-2.9,161.9),(10,-1.9,157.1)),((5.45,-6.9,161),(11.5,-8.3,155.2)),
              ((5.05,-10.6,159.4),(11.8,-11.7,152.9)),((4.25,-13.25,157),(10.55,-14.5,150)),
              ((3.05,-15.35,154.2),(9.4,-16.5,146.7)),((1.35,-17.25,151.1),(8.1,-17.85,143.5)),
              ((-.65,-18.35,147),(6.3,-18.65,139.4)),((-3.45,-18.7,142.9),(3.4,-19,135.7)),
              ((-6.4,-18.1,138.5),(.4,-18.8,131.7)),((-9.5,-15.1,134),(-3.2,-17.8,128)),
              ((-11.4,-10.3,128),(-6.6,-13.3,123.5)),((-11,-6.6,125),(-8.3,-8.4,120)),
              ((-10,-3,123),(-8.3,-4,119))]
        last=None
        # 裁片截面：内领卷边、暗缝、靛青外襟、双线包边、反折底面。
        section=[(0,-.42,linen),(.012,.04,linen),(.18,.11,linen),(.215,-.04,tone(linen,.66)),
                 (.224,.16,tone(blue,.52)),(.25,.34,tone(blue,1.25)),(.29,.35,blue),
                 (.84,.39,blue),(.87,.42,tone(blue,1.47)),(.91,.39,blue),(.96,.32,tone(blue,.78)),
                 (1,.11,tone(blue,.55)),(.99,-.65,tone(blue,.45)),(.21,-.63,blue)]
        for i,(inner,outer) in enumerate(rows):
            if not over and i>9: break
            def project(p):
                x,y,z=p
                depth=max(0,min(1,(i-5)/3))
                return Vector((-6.6+sign*x-.12*max(0,155-z),y+depth*(-.32 if over else .58),z-.095*x*sign))
            a,b=project(inner),project(outer)
            normal=Vector((sign*max(0,1-abs(i-2)*.39),max(-1,min(1,1-i*.53)),max(0,1-i*.13))).normalized()
            ring=[point(a.lerp(b,t)+normal*d,c) for t,d,c in section]
            if last:
                for j in range(len(ring)):
                    k=(j+1)%len(ring)
                    quad([last[j],ring[j],ring[k],last[k]],reverse=not over)
            last=ring
    lapel(-1)
    lapel(1)
    # 内衫斜襟填住两层翻领之间的开口，顶缘沿人物右侧至左侧缓降。
    last=None
    for z,y,k in [(156.2,-10.4,.59),(155.9,-11.2,.91),(155.25,-11.7,.82),
                  (152,-14.5,.61),(147,-16.4,.52),(143,-16.1,.47)]:
        row=[point((-6.9+x,y+.105*x*x,z-.31*x),tone(linen,k)) for x in (-5,-3,0,3,5)]
        if last:
            for i in range(4):
                quad([last[i],row[i],row[i+1],last[i+1]])
        last=row
    bm.verts.index_update()
    colors={v.index:rgb for v,rgb in dye.items()}
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    return colors
