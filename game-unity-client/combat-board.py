import io,sys
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont,ImageStat
root=Path(sys.argv[1])
final=root.parent/'phase4-final'
final.mkdir(exist_ok=True)
font=ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc',19)
board=Image.new('RGB',(1800,849),'#102228')
draw=ImageDraw.Draw(board)
def save(im,path):
    for q in range(95,30,-1):
        buf=io.BytesIO()
        im.save(buf,format='JPEG',quality=q,optimize=True)
        if buf.tell()<=250000:
            path.write_bytes(buf.getvalue()); print(path,buf.tell(),q);return
    raise ValueError(path)
def load(key):
    im=Image.open(root/(key+'.png')).convert('RGB')
    assert im.size==(1920,1080)
    thumb=im.resize((450,253))
    stat=ImageStat.Stat(thumb.convert('L'))
    assert 15<stat.mean[0]<236 and stat.stddev[0]>10 and sum(r>215 and g<55 and b>215 for r,g,b in thumb.get_flattened_data())<15,key
    return im
for i,(key,label) in enumerate(zip('idle run air hit0 hit1 hit2 dodge guard party0 party1 party2 party3'.split(),['持剑待机','疾跑','轻功 · 腾空','起云','流风','归雪 · 命中','闪避','格挡','五人同架 · 戒备','同招 · 起云','同招 · 流风','同招 · 归雪'])):
    x,y=i%4*450,i//4*283
    board.paste(load(key).resize((448,252),Image.Resampling.LANCZOS),(x+1,y+30))
    draw.text((x+10,y+2),f'{i+1:02}   {label}',font=font,fill='#f6d79b')
save(board,root/'combat-action-strip.jpg')
save(load('showcase').resize((1800,1013),Image.Resampling.LANCZOS),final/'overnight-hero-showcase.jpg')
