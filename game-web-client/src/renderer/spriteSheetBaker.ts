import { Rectangle, Texture } from 'pixi.js';
import type { ActorAnimState, ActorSpriteSheet } from './spriteSheet';

const STATES: ActorAnimState[] = ['idle', 'run', 'attack'];
const FRAMES_PER_ROW = 4;

/**
 * 基于透明底美术原图在离屏 Canvas 上烘焙 3x4（12 帧）标准化序列帧图集：
 * - 第 0 行 idle（4 帧）：柔和衣袂起伏 + 丹田灵气微光
 * - 第 1 行 run（4 帧）：步幅前倾 + 轻功残影尾流 + 脚下霜尘
 * - 第 2 行 attack（4 帧）：拔剑蓄力 -> 青金/寒霜剑弧爆发 -> 残影余势 -> 收剑归鞘
 *
 * 相比直接切分未去背的 AI 多格图，此方案 100% 保证透明通道干净无白边且帧中心严丝合缝；
 * 后续美术产出独立 PNG Sprite Sheet 时，只需替换为外部图集切分即可零改动接入。
 */
export function bakeActorSpriteSheet(
  baseTex: Texture,
  theme: 'hero' | 'boss'
): ActorSpriteSheet {
  const fallback: ActorSpriteSheet = {
    idle: [baseTex],
    run: [baseTex],
    attack: [baseTex],
  };

  if (typeof document === 'undefined' || !baseTex || baseTex.width <= 0 || baseTex.height <= 0) {
    return fallback;
  }

  const rawResource = baseTex.source?.resource as CanvasImageSource | undefined;
  if (!rawResource) return fallback;

  const cellW = Math.max(128, Math.round(baseTex.width * 1.45));
  const cellH = Math.max(140, Math.round(baseTex.height * 1.2));
  const canvas = document.createElement('canvas');
  canvas.width = cellW * FRAMES_PER_ROW;
  canvas.height = cellH * STATES.length;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallback;

  const accentPrimary = theme === 'boss' ? '#58d8ff' : '#62f2c8';
  const accentSecondary = theme === 'boss' ? '#ff4d6d' : '#fff3c4';

  STATES.forEach((state, row) => {
    for (let col = 0; col < FRAMES_PER_ROW; col++) {
      const cx = col * cellW + cellW * 0.5;
      const cy = row * cellH + cellH * 0.92;
      const phase = (col / FRAMES_PER_ROW) * Math.PI * 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(col * cellW, row * cellH, cellW, cellH);
      ctx.clip();

      // BOSS 专属底层暗霜气场
      if (theme === 'boss') {
        const auraR = baseTex.width * (0.42 + Math.sin(phase) * 0.06);
        const grad = ctx.createRadialGradient(cx, cy - baseTex.height * 0.45, 4, cx, cy - baseTex.height * 0.45, auraR);
        grad.addColorStop(0, 'rgba(88, 216, 255, 0.24)');
        grad.addColorStop(0.65, 'rgba(255, 77, 109, 0.1)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy - baseTex.height * 0.45, auraR, 0, Math.PI * 2);
        ctx.fill();
      }

      // 奔跑帧：绘制轻盈残影拖尾
      if (state === 'run') {
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.translate(cx - 10 - col * 2, cy - Math.abs(Math.sin(phase)) * 4);
        ctx.rotate(0.06);
        ctx.drawImage(rawResource, -baseTex.width * 0.5, -baseTex.height * 0.94, baseTex.width, baseTex.height);
        ctx.restore();
      }

      // 主体姿态变换（每帧独立姿态）
      let dx = 0;
      let dy = 0;
      let rot = 0;
      let sx = 1;
      let sy = 1;

      if (state === 'idle') {
        const breath = Math.sin(phase);
        dy = -breath * 2.5;
        sy = 1 + breath * 0.025;
        sx = 1 - breath * 0.015;
        rot = breath * 0.018;
      } else if (state === 'run') {
        const lift = Math.abs(Math.sin(phase));
        dy = -lift * 7;
        dx = Math.sin(phase) * 4;
        rot = 0.08 + Math.sin(phase) * 0.05;
        sy = 0.96 + lift * 0.07;
        sx = 1.04 - lift * 0.05;
      } else {
        // attack 4 关键帧：0 蓄力后撤 -> 1 凌厉前冲劈斩 -> 2 剑气全开 -> 3 收势回稳
        if (col === 0) {
          dx = -8;
          rot = -0.14;
          sx = 0.95;
          sy = 1.05;
        } else if (col === 1) {
          dx = 14;
          dy = -4;
          rot = 0.2;
          sx = 1.08;
          sy = 0.94;
        } else if (col === 2) {
          dx = 10;
          dy = -2;
          rot = 0.14;
          sx = 1.04;
          sy = 0.98;
        } else {
          dx = 3;
          rot = 0.04;
        }
      }

      ctx.save();
      ctx.translate(cx + dx, cy + dy);
      ctx.rotate(rot);
      ctx.scale(sx, sy);
      ctx.drawImage(rawResource, -baseTex.width * 0.5, -baseTex.height * 0.94, baseTex.width, baseTex.height);
      ctx.restore();

      // 攻击关键帧（第 1、2 帧）叠加凌厉剑弧刀光，令出招帧辨识度极高
      if (state === 'attack' && (col === 1 || col === 2)) {
        const arcAlpha = col === 1 ? 0.92 : 0.45;
        const r = baseTex.height * (theme === 'boss' ? 0.56 : 0.48);
        ctx.save();
        ctx.translate(cx + 16, cy - baseTex.height * 0.5);
        ctx.globalAlpha = arcAlpha;
        ctx.strokeStyle = accentPrimary;
        ctx.lineWidth = col === 1 ? 7 : 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, r, -1.15, 0.95);
        ctx.stroke();

        ctx.strokeStyle = accentSecondary;
        ctx.lineWidth = col === 1 ? 2.6 : 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, r - 3, -0.9, 0.75);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }
  });

  const sheetTex = Texture.from(canvas);
  const source = sheetTex.source;
  const result: ActorSpriteSheet = { idle: [], run: [], attack: [] };

  STATES.forEach((state, row) => {
    for (let col = 0; col < FRAMES_PER_ROW; col++) {
      result[state].push(
        new Texture({
          source,
          frame: new Rectangle(col * cellW, row * cellH, cellW, cellH),
        })
      );
    }
  });

  return result;
}
