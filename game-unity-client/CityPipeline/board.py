"""使用独立端和 Chrome 实拍，按原比例缩放，帧率取自同轮日志。"""
import io
import json
import re
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageStat, ImageChops

root = Path(sys.argv[1])
log = (root/'map.log').read_text(encoding='utf8', errors='replace')
fps = dict(re.findall(r'^SHOT (\w+) ([\d.]+)',log,re.M))
vram = (root/'vram.txt').read_text().strip()
if '1920x1080 PCFlagship' not in log or 'chunks=12 lights=101' not in log or 'BFS areas=12 bridges=8' not in log or 'WALK ' not in log:
    raise RuntimeError('验收日志不完整')
board = Image.new('RGB',(1800,736),'#0c1b22')
draw = ImageDraw.Draw(board)
title = ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc',22)
font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18)
active = re.search(r'^SHOT walk .*areas=(\d+)',log,re.M).group(1)
shots = [('overview','临川十二坊  /  三河八桥'),('plaza','临川府衙  /  晴昼'),('rain','北渠石桥  /  烟雨夜 · 101 灯'),('snow','西城门  /  飞雪'),('walk',f'跨区步行  /  {active} 区活跃 · 共 12 区')]
web = (root/'initial.json').exists() and (root/'web-A08.png').exists()
shots.append(('web-A08','Chrome  /  WebGL 2') if web else ('cut','遮挡对照  /  实心 → 镂空'))
if web:
    total = sum(e['transfer'] for e in json.loads((root/'initial.json').read_text()))
    if not 0 < total <= 20_000_000: raise ValueError('浏览器传输量不合格')

def load(key):
    im=Image.open(root/(key+'.png')).convert('RGB')
    if key!="web-A08" and im.size!=(1920,1080): raise ValueError(key)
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
    image.thumbnail((596,335),Image.Resampling.LANCZOS)
    board.paste(image,(x+(600-image.width)//2,y+31))
    draw.text((x+13,y+1),label,font=title,fill='#f5db9f')
    note=f'首包 {total/1e6:.3f} MB' if key=='web-A08' else (f'{vram} MiB   ' if key=='walk' else '')+fps[key]+' FPS'
    draw.text((x+586,y+6),note,font=font,fill='#b0ebe3',anchor='rt')
for quality in range(94,29,-1):
    stream=io.BytesIO()
    board.save(stream,format='JPEG',quality=quality,optimize=True)
    if stream.tell()<=250000:
        (root/'linchuan-12chunk-board.jpg').write_bytes(stream.getvalue())
        print('board',stream.tell(),'quality',quality,'VRAM MiB',vram)
        break
else: raise ValueError('超出体积限制')
