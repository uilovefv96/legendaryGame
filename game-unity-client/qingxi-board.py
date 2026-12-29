"""从 Player 与 Chrome 取证目录生成 1800 像素六格审阅图，原帧保留。"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json, sys

root=Path(sys.argv[1])
web=root/'web-qingxi0.png'
board=Image.new('RGB',(1800,760),'#101d22')
draw=ImageDraw.Draw(board)
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',16)
small=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',14)
files=['01_gallery','03_cascade','02_tavern_night_rain','04_qinggong_flight','05_bamboo_ambush','web-qingxi0' if web.exists() else '06_summit_temple_snow']
names=['清溪渡口  ·  栈桥望山','清溪碧潭  ·  飞湍','醉月楼  ·  夜雨','三段踏云  ·  山门','幽篁伏击坪  ·  惊雷剑阵 / 御风裂空','Chrome WebGL 2  ·  F8' if web.exists() else '悬崖钟亭  ·  雪']
for i,(key,title) in enumerate(zip(files,names)):
    x,y=i%3*600,i//3*380
    im=Image.open(root/(key+'.png')).convert('RGB')
    im.thumbnail((598,336),Image.Resampling.LANCZOS)
    board.paste(im,(x+(600-im.width)//2,y))
    if i in (0,4):
        detail=Image.open(root/('01_ferry_vista.png' if i==0 else '05_wind.png')).convert('RGB')
        detail.thumbnail((168,95),Image.Resampling.LANCZOS)
        draw.rectangle((x+421,y+233,x+591,y+330),fill='#e4c088')
        board.paste(detail,(x+422,y+234))
    draw.text((x+12,y+344),f'0{i+1}     '+title,'#f4d69e',font=font)
    if i==5 and web.exists():
        def size(file,filter=''):
            return sum(e['transfer'] for e in json.loads((root/file).read_text()) if filter in e['name'])
        draw.text((x+248,y+347),f"首包 {size('initial.json'):,} B   清溪 {size('qingxi.json','remote_qingxi'):,} B",'#dbe4de',font=small)
for quality in range(91,18,-3):
    out=root/'qingxi-ferry-flagship-board.jpg'
    board.save(out,quality=quality,optimize=True)
    if out.stat().st_size<=250000:break
assert out.stat().st_size<=250000
print(out,out.stat().st_size)
