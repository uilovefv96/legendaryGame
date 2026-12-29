"""按枝条生长方向绘制透明卡；保留离线 PNG，普通同步无需 Pillow。"""
from PIL import Image, ImageDraw, ImageFilter
from random import Random
from math import sin, cos, pi
from pathlib import Path

rng=Random(29)
u=rng.uniform
out=Path(__file__).parent/'Qingxi'
out.mkdir(exist_ok=True)

def blade(x,y,a,h,w,color):
    def p(t,s):
        return x+h*t*sin(a)+s*w*cos(a),y-h*t*cos(a)+s*w*sin(a)+t*t*h*.19
    draw.polygon([p(0,0),p(.23,-.8),p(.52,-1),p(.8,-.55),p(1,0),p(.52,.72),p(.25,.6)],color)
    draw.line([p(0,0),p(.4,0),p(.88,0)],tuple(min(255,c+22) for c in color[:3]))

def maple(x,y,a,r):
    c=rng.choice([(151,49,31),(186,64,33),(203,84,38),(172,51,31),(209,115,44)])
    for i in range(-3,4):blade(x,y,a+i*.66,r*(1-.16*abs(i)),r*.235,c)

for k,name in enumerate(['leaf_green_bamboo','leaf_red_maple','leaf_willow_frond','leaf_reed_grass','qingxi_decals']):
    image=Image.new('RGBA',(512,512))
    draw=ImageDraw.Draw(image)
    if k<2:
        for a in (-.83,-.44,.03,.49,.88):
            x,y=256,508
            for i in range(13):
                X,Y=x+27*sin(a),y-31*cos(a)
                draw.line((x,y,X,Y),(92,74,38),max(1,6-i//2))
                x,y=X,Y
                if i<3:continue
                b=a+(-1)**i*u(.5,1.8)
                if k:maple(x,y,b,u(21,49))
                else:
                    for j in range(3):blade(x,y,b+j*.33,u(60,134),u(6,13),rng.choice([(55,98,61),(107,148,78),(83,133,73),(47,91,59)]))
    if k==2:
        for i in range(6):
            x,y=256,0
            for j in range(rng.randint(16,24)):
                X,Y=x+(i-2.5)*14/(1+j*.7)+u(-4,4),y+19
                draw.line((x,y,X,Y),(87,89,45),3)
                blade(X,Y,pi+(-1)**j*u(.3,1.3),u(34,65),7,rng.choice([(99,137,73),(138,165,91),(68,110,53)]))
                x,y=X,Y
    if k==3:
        for i in range(94):
            x=128+i%2*256+u(-42,42)
            blade(x,511,u(-.42,.42),u(90,330),u(4,10),rng.choice([(71,101,44),(91,128,63),(115,143,68)]))
        for i in range(9):
            x,y=u(32,215),u(80,182)
            draw.line((128,512,x,y),(134,132,79),3)
            for j in range(42):blade(x,y-j,u(-.65,.65),u(8,32),2,(182,164,112))
    if k==4:
        for i in range(4):
            for j in range(95 if i==2 else 980):
                a=u(0,6.28);r=u(0,102);x=128+i%2*256+cos(a)*r;y=128+i//2*256+sin(a)*r
                if i==2:maple(x,y,a,u(3,10))
                else:
                    s=u(1,17);draw.ellipse((x-s,y-s*.5,x+s,y+s*.5),[(43,69,27,105),(46,35,25,74),(),(11,27,29,128)][i])
    alpha=image.getchannel('A')
    image=image.filter(ImageFilter.MaxFilter(9));image.putalpha(alpha)
    image.save(out/(name+'.png'),optimize=True)
