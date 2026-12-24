"""生成项目原创的两首循环配乐，不依赖外部采样或第三方包。"""

from array import array
from math import pi, sin
from pathlib import Path
from random import Random
from sys import byteorder
import wave


RATE = 22050
# 每个数字是 MIDI 音高；None 为一个八分音符的休止。
THEME = (
    (64, 67, 69, None, 67, 64, 62, 64),
    (60, 64, 67, None, 69, 67, 64, None),
    (62, 65, 69, 72, 71, 69, 65, None),
    (67, 64, 62, None, 59, 62, 64, None),
    (64, 67, 69, None, 72, 71, 69, 67),
    (65, 69, 72, None, 69, 67, 65, None),
    (64, 67, 71, 74, 72, 71, 67, None),
    (65, 62, 59, 62, 64, None, None, None),
)
ROOTS = (45, 48, 50, 43, 45, 41, 40, 43)


def render(path, bpm, boss):
    step = round(RATE * 30 / bpm)
    noise = Random(1701)
    samples = array("h")
    for melody, root in zip(THEME, ROOTS):
        for beat, note in enumerate(melody):
            if note is not None and boss:
                note -= 12 if beat % 2 == 0 else 5
            lead = 0 if note is None else 440 * 2 ** ((note - 69) / 12)
            bass_note = root + (7 if beat % 4 >= 2 else 0) - (5 if boss else 0)
            bass = 440 * 2 ** ((bass_note - 69) / 12)
            for i in range(step):
                t = i / RATE
                # 短淡入淡出避免方波在音符/循环边界产生爆音。
                envelope = max(0, min(t / .007, (step - 1 - i) / (RATE * .04), 1))
                pulse = 1 if (t * lead) % 1 < (.25 if boss else .5) else -1
                triangle = 1 - 4 * abs((t * bass) % 1 - .5)
                drum = 0
                if beat % 4 == 0 and t < .10:
                    drum = .32 * sin(2 * pi * (95 * t - 210 * t * t)) * (1 - t / .10)
                elif (boss or beat % 2) and t < .048:
                    drum = .19 * noise.uniform(-1, 1) * (1 - t / .048)
                phrase = (.30 * pulse if lead else 0) + .29 * triangle + drum
                samples.append(round(26000 * envelope * phrase))
    if byteorder != "little":
        samples.byteswap()
    with wave.open(str(path), "wb") as output:
        output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        output.writeframes(samples.tobytes())


if __name__ == "__main__":
    target = Path(__file__).resolve().parents[1] / "game-client/Assets/Resources/Outpost"
    target.mkdir(exist_ok=True)
    render(target / "CourtyardLoop.wav", 116, False)
    render(target / "BossLoop.wav", 156, True)
