"""A01 青衫行者：复用青衫基础骨架，新增分片衣装与随掌刚性剑。单位为米。"""
from math import sin, cos, pi, tau, atan2
import bpy
from mathutils import Matrix, Vector

COLORS = ['9baea5','d2d3c2','efe5cc','39434a','262629','432b26','cc9d59',
          'd09a71','17171c','323238','263f44','d4e1e5','748b94','90392a','977044']
GRIP = (-.297,-.036,.875)


def weather(mesh):
    # 将色卡、裙褶阴面与笠面竹丝烘成顶点色，避免每种颜色单独发起一次绘制。
    layer=mesh.color_attributes.new(name='Dye',type='BYTE_COLOR',domain='CORNER')
    for poly in mesh.polygons:
        m=poly.material_index
        dye=COLORS[m]
        for i in poly.loop_indices:
            x,y,z=mesh.vertices[mesh.loops[i].vertex_index].co
            factor=1
            if m in (0,1,10):
                factor=.82+.09*sin(15*atan2(abs(x),-y)+z)+.085*sin(x*83+y*26+z*43)
                if m==0 and z<1: factor*=.57+.41*z
            if m==14:
                factor=.71+.105*cos(48*atan2(x,y))+.16*sin(z*333)
            rgb=[(int(dye[j:j+2],16)/255+.055)/1.055 for j in (0,2,4)]
            layer.data[i].color=(*[c**2.4*factor for c in rgb],1)
        poly.material_index=1 if m in (11,12) else 0


def dress(rings, section, oval, verts, weights, face):
    # 笠沿包边、压篾与顶部系绳。帽底不能封口，否则会切入人物面部。
    last=None
    for row in range(29):
        r=.272-row*.0095
        base=len(verts)
        for i in range(96):
            a=i*tau/96
            z=1.705+.15*(1-r/.272)+.002*cos(48*a)+.004*sin(4*a)-.17*r*sin(a)
            verts.append((r*cos(a),r*sin(a),z))
            weights.append({'Head':1.})
        if last is not None:
            for i in range(96):
                k=(i+1)%96
                mat=5 if row in (1,3,23) else 13 if row in (24,25) else 14
                face((last+i,last+k,base+k,base+i),mat)
        last=base
    face(range(last,last+96),5)
    # 两幅前襟在腰部相叠，向下分开。膝部以下收回部分大腿权重，避免随抬膝翻起。
    for side, sign in [('Right',-1),('Left',1)]:
        thigh=side+'Thigh'
        start=len(verts)
        prev=10
        steps=32
        for row,(z,w,d,follow,cloth) in enumerate([
                (.37,.302,.235,.76,10),(.389,.300,.233,.76,6),(.396,.299,.232,.76,10),
                (.433,.294,.222,.77,0),(.60,.266,.198,.91,0),(.81,.242,.165,.86,0),
                (.96,.221,.135,.25,0),(1.03,.153,.102,0,0)]):
            flare=(1.03-z)/.66
            for i in range(steps+1):
                a=(i/steps)*pi
                angle=a+(.21*flare-.07)*cos(a)
                fold=1+(.043*sin(15*a+flare)+.026*cos(24*a))*flare
                x=sign*w*sin(angle)*fold
                y=-d*cos(angle)*fold+.043*flare**2
                verts.append((x,y,z+flare**2*(.09*cos(a)+.036*cos(3*a))))
                weights.append({'Hips':1-follow,thigh:follow})
                if row and i:
                    j=start+row*(steps+1)+i
                    quad=(j-steps-2,j-steps-1,j,j-1)
                    mat=10 if i in (1,2,steps) else 6 if i==3 else prev
                    face(quad if sign==1 else reversed(quad),mat)
            prev=cloth

        # 肩袖鼓量、护腕与绑腿。外层铜边收窄，保留明暗层次。
        arm=side+'UpperArm'
        rings([section(sign*x,0,z,w,d,arm,m) for x,z,w,d,m in [
            (.269,1.135,.073,.078,10),(.267,1.15,.078,.082,6),(.264,1.157,.077,.084,0),
            (.25,1.187,.088,.096,1),(.237,1.216,.079,.089,1),(.232,1.229,.084,.096,1),
            (.222,1.31,.083,.097,10),(.216,1.335,.083,.097,1),(.190,1.412,.075,.086,1),
            (.158,1.453,.055,.070,1),(.115,1.461,.026,.049,0)]],18)
        rings([section(sign*x,-.009,z,w,w*1.1,side+'Forearm',m) for x,z,w,m in [
            (.293,.954,.046,6),(.292,.965,.048,5),(.285,1.016,.051,10),
            (.28,1.071,.056,5),(.274,1.107,.060,6),(.271,1.117,.058,2)]],14)
        rings([section(sign*.105,.005,z,w,w,side+'Shin',m) for z,w,m in [
            (.14,.056,4),(.22,.062,5),(.239,.065,4),(.334,.070,5),(.35,.071,4)]],14)
        # 鬓角、后披发束。束带在胸前留一条窄色边。
        rings([section(sign*x,y,z,w,d,'Head',8) for x,y,z,w,d in [
            (.088,-.079,1.486,.002,.003),(.092,-.061,1.566,.009,.016),
            (.081,-.038,1.67,.022,.041),(.051,.012,1.737,.033,.043)]])
        rings([section(sign*x,y,z,w,d,'HairTie',8) for x,y,z,w,d in [
            (.061,.203,1.195,.004,.007),(.046,.17,1.344,.031,.021),
            (.031,.147,1.5,.044,.039),(.022,.128,1.691,.038,.037)]])

    rings([section(0,0,z,w,d,'Spine2',m) for z,w,d,m in [
        (1.40,.166,.096,10),(1.455,.11,.093,10),(1.482,.086,.078,2),(1.49,.078,.075,2)]],24)
    for z,w,d,m in [(1.005,.165,.111,13),(1.041,.16,.11,5),(1.079,.153,.107,6)]:
        rings([section(0,0,z+h,w,d,'Hips',m) for h in (0,.035 if m!=6 else .006)],24)
    oval((0,-.114,1.049),(.036,.015,.036),'Hips',6)
    oval((0,-.125,1.049),(.022,.012,.022),'Hips',10)
    rings([section(x,y,z,w,.01,'RightThigh',m) for x,y,z,w,m in [
        (-.21,-.143,.555,.025,6),(-.209,-.144,.58,.026,13),(-.149,-.147,.785,.026,13),
        (-.09,-.122,.96,.025,13),(-.077,-.10,1.033,.023,13)]])

    # 右手手指包围沿 -Y 的握柄；五指和握柄共享手骨变换，握点是独立子骨。
    x,y,z=GRIP
    oval((x-.012,y,.913),(.031,.047,.056),'RightHand',5)
    for i in range(4):
        oval((x+.009,y-.031+i*.021,z-.006),(.032,.012,.023),'RightHand',7,10,5)
    oval((x+.024,y-.028,z+.019),(.015,.026,.02),'RightHand',7)
    # 剑首在掌后，剑格在掌前，菱形双刃收尖；刀身与脊线用两种钢色。
    axes=(Vector((1,0,0)),Vector((0,0,1)))
    def steel(rows,n):
        rings([section(x,y-t,z,w,d,'SwordGrip',m) for t,w,d,m in rows],n,axes)
    steel([(-.159,.022,.024,6),(-.138,.026,.025,5),(-.12,.016,.016,5),
           (.086,.015,.015,6),(.104,.021,.021,6)],12)
    steel([(.096,.034,.021,6),(.11,.094,.018,6),(.129,.071,.012,5),(.139,.028,.011,6)],8)
    steel([(.135,.029,.011,12),(.18,.026,.009,11),(.81,.018,.005,11),(.92,.0004,.0003,11)],4)
    steel([(.137,.008,.012,12),(.45,.006,.009,12),(.805,.002,.006,12)],4)


def pose(name,p,poses,posture,leg,aim):
    walking=name=='Walk'
    slash=sin(pi*p)**2 if name=='Attack' else 0
    cycle=cos(tau*p) if walking else 0
    breath=sin(tau*p) if name=='Idle' else 0
    posture(-.063+.029*sin(tau*p)**2 if walking else -.025+.004*breath-.055*slash)
    for i,side in enumerate(('Left','Right')):
        along=(-.055,.06)[i]+(.16,-.25)[i]*slash
        rise=0
        if walking:
            phase=(p+i*.5)%1
            # 一周期支撑半程，双脚接触地面时不滑动；摆动半程平滑回收。
            t=phase*2
            if t<=1:
                along=.58*(t-.5)
            else:
                t-=1
                along=.58*(.5-t*t*(3-2*t))
                rise=.113*sin(pi*t)
        leg(side,along,.121+rise)
        assert abs(poses[side+'Foot'].head.z-.121-rise)<.008, (name,p,side)

    def key(rest,wind,cut,finish):
        if name!='Attack': return Vector(rest)
        frames=[(0,rest),(.3,wind),(.51,cut),(.68,finish),(1,rest)]
        for (a,x),(b,y) in zip(frames,frames[1:]):
            if p<=b:
                t=(p-a)/(b-a)
                return Vector(x).lerp(Vector(y),t*t*(3-2*t))

    torso=key((0,0,0),(0,-.05,.48),(-.12,0,-.32),(-.08,0,-.46))
    spine=poses['Spine2']
    matrix=Matrix.Rotation(torso.z+.105*cycle,4,'Z') @ Matrix.Rotation(torso.x,4,'X') @ spine.matrix
    matrix.translation=spine.head.copy()
    spine.matrix=matrix
    bpy.context.view_layer.update()
    aim('LeftUpperArm',(.28,.54*cycle+.47*slash,-1))
    aim('LeftForearm',(-.2,-.46+.44*cycle+.42*slash,-1))
    aim('RightUpperArm',key((-.31,.12-.24*cycle,-1),(-.92,.14,.17),(-.13,-1,-.32),(.37,-.86,-.6)))
    aim('RightForearm',key((-.17,-.66-.21*cycle,-1),(-.24,-.6,.89),(.34,-1,-.06),(.75,-.9,-.29)))
    # 由剑锋方向反解手腕；只动手骨，SwordGrip 始终保留掌心的静止局部变换。
    direction=key((-.48,-.8,-.62+.043*breath+.08*cycle),(-.85,-.25,.93),(.23,-1,.1),(.95,-.55,-.52))
    hand=poses['RightHand']
    rotation=Vector((0,-1,0)).rotation_difference(direction.normalized())
    matrix=rotation.to_matrix().to_4x4() @ hand.bone.matrix_local
    matrix.translation=hand.head.copy()
    hand.matrix=matrix
    bpy.context.view_layer.update()
    aim('HairTie',(.08*cycle,.71+.20*slash,-.73))
    grip=poses['SwordGrip'].head
    palm=hand.matrix @ hand.bone.matrix_local.inverted() @ Vector(GRIP)
    assert (grip-palm).length<1e-5, (name,p,grip,palm)
    assert (grip+direction.normalized()*.92).z>.1, (name,p,grip)
