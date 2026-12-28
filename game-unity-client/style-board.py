"""只缩放、标注实拍帧，不对画面调色。"""
import io
import re
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageStat

root = Path(sys.argv[1])
log = (root / 'player.log').read_text(encoding='utf-8', errors='replace')
if '1920x1080 PCFlagship' not in log or re.search(r'Exception:|Shader error|not supported on this GPU', log):
    raise RuntimeError('请检查播放器画质与错误日志')
metrics = dict(re.findall(r'^CELL (\S+) \d+ [\d.]+ ([\d.]+)', log, re.M))
board = Image.new('RGB', (1800, 3 * 377), '#111c24')
draw = ImageDraw.Draw(board)
font = ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc', 19)
small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 16)
styles = [('A', '清雅水墨天刀', '#9cdee1'), ('B', '次世代写实江湖', '#ffbb77'), ('C', '国风轻渲染', '#f5b7ae')]
shots = [('Wide', '临川远景'), ('Closeup', '双侠特写'), ('Weather', '檐灯细雨'), ('Snow', '雪景复核')]
for row, (key, name, accent) in enumerate(styles):
    for col, (shot, label) in enumerate(shots):
        cell = f'{key}-{shot}'
        image = Image.open(root / (cell + '.png')).convert('RGB')
        if image.size != (1920, 1080):
            raise ValueError(cell + ' 不是 1080p')
        thumb = image.resize((596, 335), Image.Resampling.LANCZOS)
        lum = ImageStat.Stat(thumb.convert('L'))
        pink = sum(r > 210 and b > 210 and g < 65 for r,g,b in thumb.get_flattened_data())
        print(cell, metrics.get(cell, '-'), 'mean/std', round(lum.mean[0]), round(lum.stddev[0]), 'magenta', pink)
        if pink > 10 or not 25 < lum.mean[0] < 230 or lum.stddev[0] < 12:
            raise ValueError('异常帧 ' + cell)
        if shot == 'Snow':
            continue
        x, y = col*600, row*377
        board.paste(thumb, (x+2,y+40))
        draw.rectangle((x+3,y+9,x+6,y+31), fill=accent)
        draw.text((x+17,y+6), f'{key}   {name}   /   {label}', font=font, fill=accent)
        draw.text((x+581,y+9), f'{metrics[cell]} FPS', font=small, fill='white', anchor='rt')
for q in range(96, 35, -2):
    buf = io.BytesIO()
    board.save(buf, format='JPEG', quality=q, optimize=True, subsampling=2)
    if buf.tell() <= 250000:
        (root / 'style-lookdev-board.jpg').write_bytes(buf.getvalue())
        print('board', buf.tell(), 'bytes, quality', q)
        break
else:
    raise ValueError('对照板超出体积预算')
