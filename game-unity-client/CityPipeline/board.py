"""使用独立端原始画面，遮挡一格由相同机位的两个中心裁切并排组成。"""
import io
import re
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageStat, ImageChops

root = Path(sys.argv[1])
log = (root/'map.log').read_text(encoding='utf8', errors='replace')
fps = dict(re.findall(r'^SHOT (\w+) ([\d.]+)',log,re.M))
vram = (root/'vram.txt').read_text().strip()
if '1920x1080 PCFlagship' not in log or 'lights=36' not in log or 'WALK ' not in log:
    raise RuntimeError('验收日志不完整')
board = Image.new('RGB',(1800,736),'#0c1b22')
draw = ImageDraw.Draw(board)
title = ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc',22)
font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18)
shots = [('overview','临川四区  /  八片联动'),('plaza','河西广场  /  晴昼'),('rain','朱雀街  /  烟雨'),('snow','东门石桥  /  飞雪'),('cut','遮挡对照  /  实心 → 镂空'),('walk','A01 → A03  /  廊桥 1.07 m')]

def load(key):
    im=Image.open(root/(key+'.png')).convert('RGB')
    if im.size!=(1920,1080): raise ValueError(key)
    thumb=im.resize((600,338))
    lum=ImageStat.Stat(thumb.convert('L'))
    pink=sum(r>215 and g<52 and b>215 for r,g,b in thumb.get_flattened_data())
    print(key,round(lum.mean[0]),round(lum.stddev[0]),'magenta',pink)
    if not 15<lum.mean[0]<235 or lum.stddev[0]<10 or pink>15: raise ValueError(key)
    return im

for i,(key,label) in enumerate(shots):
    x,y=(i%3)*600,(i//3)*368
    image=load(key)
    if key=='cut':
        before=load('solid')
        delta=ImageChops.difference(before,image).crop((785,430,1135,770))
        diff=sum(ImageStat.Stat(delta).mean)/3
        print('occlusion delta',diff)
        if diff<2: raise ValueError('角色区域没有透出差异')
        pair=Image.new('RGB',(1192,670))
        for j,im in enumerate([before,image]): pair.paste(im.crop((662,205,1258,875)),(596*j,0))
        image=pair
    board.paste(image.resize((596,335),Image.Resampling.LANCZOS),(x+2,y+31))
    draw.text((x+13,y+1),label,font=title,fill='#f5db9f')
    note=(f'{vram} MiB   ' if key=='walk' else '')+fps[key]+' FPS'
    draw.text((x+586,y+6),note,font=font,fill='#b0ebe3',anchor='rt')
for quality in range(94,29,-1):
    stream=io.BytesIO()
    board.save(stream,format='JPEG',quality=quality,optimize=True)
    if stream.tell()<=250000:
        (root/'linchuan-unity-map-board.jpg').write_bytes(stream.getvalue())
        print('board',stream.tell(),'quality',quality,'VRAM MiB',vram)
        break
else: raise ValueError('超出体积限制')
