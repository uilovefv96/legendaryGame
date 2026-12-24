import { useEffect, useRef } from 'react';
import { Direction, type DirectionCode } from '../protocol/protoMessages';
import type { MonsterEntity, PlayerEntity, VisualEffectsState } from '../state/gameTypes';

interface DarkFantasyCanvasProps {
  localPlayerId: string;
  players: Record<string, PlayerEntity>;
  monsters: Record<string, MonsterEntity>;
  effectsRef: React.MutableRefObject<VisualEffectsState>;
}

interface RenderPos {
  x: number;
  y: number;
  facingLeft: boolean;
}

interface BrazierAnchor {
  x: number;
  y: number;
  phase: number;
}

const TILE_PX = 96;
const MAP_MIN = 0;
const MAP_MAX = 99;

// 出生点广场与遗迹四周的铁艺火盆坐标（纯表现层氛围，不参与服务端碰撞）。
const BRAZIERS: BrazierAnchor[] = [
  { x: -0.5, y: 2.5, phase: 0.2 },
  { x: 3.5, y: 2.5, phase: 1.7 },
  { x: -0.5, y: -0.5, phase: 3.1 },
  { x: 3.5, y: -0.5, phase: 4.5 },
  { x: 6.5, y: 2.5, phase: 2.4 },
  { x: 6.5, y: -0.5, phase: 5.2 },
  { x: 1.5, y: 5.0, phase: 0.9 },
];

function directionToAngle(dir: DirectionCode): number {
  switch (dir) {
    case Direction.RIGHT:
      return 0;
    case Direction.UP:
      return -Math.PI / 2;
    case Direction.LEFT:
      return Math.PI;
    case Direction.DOWN:
      return Math.PI / 2;
    default:
      return 0;
  }
}

export function DarkFantasyCanvas({
  localPlayerId,
  players,
  monsters,
  effectsRef,
}: DarkFantasyCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playersRef = useRef(players);
  const monstersRef = useRef(monsters);
  const localIdRef = useRef(localPlayerId);

  playersRef.current = players;
  monstersRef.current = monsters;
  localIdRef.current = localPlayerId;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 加载手绘暗黑素材
    const floorImg = new Image();
    floorImg.src = '/assets/tile-stone-floor.jpg';
    const heroImg = new Image();
    heroImg.src = '/assets/hero-paladin.png';
    const allyImg = new Image();
    allyImg.src = '/assets/ally-knight.png';
    const monsterImg = new Image();
    monsterImg.src = '/assets/monster-fiend.png';

    let floorPattern: CanvasPattern | null = null;
    floorImg.onload = () => {
      // 缩放到合适石砖比例后再建平铺 pattern
      const off = document.createElement('canvas');
      off.width = 256;
      off.height = 256;
      const octx = off.getContext('2d');
      if (octx) {
        octx.drawImage(floorImg, 0, 0, 256, 256);
        floorPattern = ctx.createPattern(off, 'repeat');
      }
    };

    const visualPlayers: Record<string, RenderPos> = {};
    const camera = { x: 0.5, y: 0 };
    const embers = Array.from({ length: 28 }, (_, i) => ({
      seed: i * 19.37,
      ox: (Math.random() - 0.5) * 14,
      oy: (Math.random() - 0.5) * 9,
      speed: 0.25 + Math.random() * 0.45,
      size: 1.2 + Math.random() * 2.2,
    }));

    let rafId = 0;
    let lastFrameAt = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const worldToScreen = (wx: number, wy: number, w: number, h: number, camX: number, camY: number) => ({
      sx: w * 0.5 + (wx - camX) * TILE_PX,
      sy: h * 0.52 - (wy - camY) * TILE_PX,
    });

    const drawBrazier = (sx: number, sy: number, t: number, phase: number) => {
      const flicker = 0.88 + Math.sin(t * 7.5 + phase) * 0.08 + Math.sin(t * 17.3 + phase) * 0.04;

      // 地面暖光晕
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(sx, sy - 6, 4, sx, sy - 6, 175 * flicker);
      glow.addColorStop(0, 'rgba(255, 166, 62, 0.34)');
      glow.addColorStop(0.45, 'rgba(217, 98, 28, 0.14)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy - 6, 175 * flicker, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 投影
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 12, 22, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // 石底座与暗铁火盆
      ctx.fillStyle = '#242027';
      ctx.strokeStyle = '#6c5742';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(sx, sy + 6, 18, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#18141a';
      ctx.beginPath();
      ctx.ellipse(sx, sy - 2, 16, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 摇曳多层火焰
      const sway = Math.sin(t * 9 + phase) * 3;
      const flameH = 26 * flicker;
      const grad = ctx.createRadialGradient(sx + sway * 0.3, sy - 6, 2, sx, sy - 10, flameH);
      grad.addColorStop(0, '#fff4c2');
      grad.addColorStop(0.4, '#ff9c2a');
      grad.addColorStop(0.8, 'rgba(210, 52, 18, 0.72)');
      grad.addColorStop(1, 'rgba(180, 20, 10, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sx - 11, sy - 3);
      ctx.quadraticCurveTo(sx - 7 + sway, sy - 18, sx + sway, sy - 3 - flameH);
      ctx.quadraticCurveTo(sx + 8 + sway, sy - 16, sx + 11, sy - 3);
      ctx.closePath();
      ctx.fill();
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastFrameAt) / 1000);
      lastFrameAt = now;
      const t = now / 1000;
      const w = window.innerWidth;
      const h = window.innerHeight;

      const currentPlayers = playersRef.current;
      const currentMonsters = monstersRef.current;
      const localId = localIdRef.current;
      const effects = effectsRef.current;

      // 同步并平滑插值所有玩家表现坐标
      const activeIds = new Set<string>();
      for (const p of Object.values(currentPlayers)) {
        activeIds.add(p.playerId);
        const vp = visualPlayers[p.playerId];
        if (!vp) {
          visualPlayers[p.playerId] = {
            x: p.x,
            y: p.y,
            facingLeft: p.facing === Direction.LEFT,
          };
        } else {
          const blend = 1 - Math.exp(-16 * dt);
          vp.x += (p.x - vp.x) * blend;
          vp.y += (p.y - vp.y) * blend;
          if (p.facing === Direction.LEFT) vp.facingLeft = true;
          else if (p.facing === Direction.RIGHT) vp.facingLeft = false;
        }
      }
      for (const id of Object.keys(visualPlayers)) {
        if (!activeIds.has(id)) delete visualPlayers[id];
      }

      // 相机平滑跟随本地玩家
      const localVisual = localId ? visualPlayers[localId] : undefined;
      if (localVisual) {
        const camBlend = 1 - Math.exp(-7 * dt);
        camera.x += (localVisual.x - camera.x) * camBlend;
        camera.y += (localVisual.y - camera.y) * camBlend;
      }

      // 震屏偏移
      let shakeX = 0;
      let shakeY = 0;
      if (now < effects.shakeUntil) {
        const remain = (effects.shakeUntil - now) / 220;
        const mag = effects.shakeIntensity * Math.min(1, remain);
        shakeX = (Math.random() - 0.5) * 2 * mag;
        shakeY = (Math.random() - 0.5) * 2 * mag;
      } else {
        effects.shakeIntensity = 0;
      }

      ctx.save();
      ctx.translate(shakeX, shakeY);

      // 1. 黑曜石底色 + 手绘哥特石板平铺
      ctx.fillStyle = '#0d0c11';
      ctx.fillRect(-20, -20, w + 40, h + 40);

      if (floorPattern) {
        ctx.save();
        const origin = worldToScreen(0, 0, w, h, camera.x, camera.y);
        ctx.translate(origin.sx, origin.sy);
        ctx.fillStyle = floorPattern;
        ctx.fillRect(-origin.sx - 40, -origin.sy - 40, w + 80, h + 80);
        ctx.restore();
        // 降低地砖亮度让角色与技能特效更醒目
        ctx.fillStyle = 'rgba(10, 9, 14, 0.32)';
        ctx.fillRect(-20, -20, w + 40, h + 40);
      }

      // 2. 合法地图边界暗金石框与脚下微弱战术网格
      const mapLeft = worldToScreen(MAP_MIN - 0.5, MAP_MAX + 0.5, w, h, camera.x, camera.y);
      const mapRight = worldToScreen(MAP_MAX + 0.5, MAP_MIN - 0.5, w, h, camera.x, camera.y);

      // 超出合法边界的区域绘出暗黑哥特石墙护栏与柔和阴影过渡（避免生硬黑块）
      ctx.fillStyle = 'rgba(7, 6, 10, 0.56)';
      if (mapLeft.sx > 0) ctx.fillRect(0, 0, mapLeft.sx, h);
      if (mapRight.sy < h) ctx.fillRect(0, mapRight.sy, w, h - mapRight.sy);
      if (mapLeft.sy > 0) ctx.fillRect(0, 0, w, mapLeft.sy);
      if (mapRight.sx < w) ctx.fillRect(mapRight.sx, 0, w - mapRight.sx, h);

      // 边界内侧双层暗铜石檐边线
      ctx.strokeStyle = 'rgba(200, 155, 82, 0.48)';
      ctx.lineWidth = 3;
      ctx.strokeRect(
        mapLeft.sx,
        mapLeft.sy,
        mapRight.sx - mapLeft.sx,
        mapRight.sy - mapLeft.sy
      );
      ctx.strokeStyle = 'rgba(200, 155, 82, 0.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        mapLeft.sx + 7,
        mapLeft.sy + 7,
        mapRight.sx - mapLeft.sx - 14,
        mapRight.sy - mapLeft.sy - 14
      );

      // 在玩家附近绘出极淡的整数格参考线，增强战术走位可读性
      if (localVisual) {
        const cx = Math.round(localVisual.x);
        const cy = Math.round(localVisual.y);
        ctx.strokeStyle = 'rgba(212, 168, 93, 0.09)';
        ctx.lineWidth = 1;
        for (let gx = Math.max(MAP_MIN, cx - 4); gx <= Math.min(MAP_MAX, cx + 4); gx++) {
          for (let gy = Math.max(MAP_MIN, cy - 3); gy <= Math.min(MAP_MAX, cy + 3); gy++) {
            const p = worldToScreen(gx - 0.5, gy + 0.5, w, h, camera.x, camera.y);
            ctx.strokeRect(p.sx, p.sy, TILE_PX, TILE_PX);
          }
        }
      }

      // 3. 收集所有需要按 Y 深度排序的绘制对象（火盆 + 玩家 + 怪物）
      type DrawItem = { sortY: number; draw: () => void };
      const drawList: DrawItem[] = [];

      for (const b of BRAZIERS) {
        const pos = worldToScreen(b.x, b.y, w, h, camera.x, camera.y);
        if (pos.sx < -220 || pos.sx > w + 220 || pos.sy < -220 || pos.sy > h + 220) continue;
        drawList.push({
          sortY: pos.sy,
          draw: () => drawBrazier(pos.sx, pos.sy, t, b.phase),
        });
      }

      for (const p of Object.values(currentPlayers)) {
        const vp = visualPlayers[p.playerId] ?? { x: p.x, y: p.y, facingLeft: false };
        const pos = worldToScreen(vp.x, vp.y, w, h, camera.x, camera.y);
        const isLocal = p.playerId === localId;
        const movingDist = Math.hypot(p.x - vp.x, p.y - vp.y);
        const bob =
          movingDist > 0.04
            ? Math.abs(Math.sin(t * 18)) * 7
            : Math.sin(t * 3.1 + (isLocal ? 0 : 1.8)) * 2.2;

        drawList.push({
          sortY: pos.sy,
          draw: () => {
            // 脚底光环与柔和投影
            ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
            ctx.beginPath();
            ctx.ellipse(pos.sx, pos.sy + 14, 34, 13, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = isLocal ? 'rgba(232, 184, 96, 0.65)' : 'rgba(98, 178, 255, 0.55)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(pos.sx, pos.sy + 14, 36, 14, 0, 0, Math.PI * 2);
            ctx.stroke();

            const img = isLocal ? heroImg : allyImg;
            const spriteH = 128;
            if (img.complete && img.naturalWidth > 0) {
              const spriteW = (img.naturalWidth / img.naturalHeight) * spriteH;
              ctx.save();
              ctx.translate(pos.sx, pos.sy + 18 - bob);
              if (vp.facingLeft) ctx.scale(-1, 1);
              ctx.drawImage(img, -spriteW * 0.5, -spriteH, spriteW, spriteH);
              ctx.restore();
            }

            // 头顶铭牌
            const label = isLocal ? `★ ${p.playerId}` : p.playerId;
            ctx.font = '600 12px "Microsoft YaHei", sans-serif';
            const tw = ctx.measureText(label).width;
            const bx = pos.sx - tw * 0.5 - 8;
            const by = pos.sy - spriteH - 16;
            ctx.fillStyle = 'rgba(12, 10, 15, 0.78)';
            ctx.strokeStyle = isLocal ? 'rgba(218, 168, 88, 0.7)' : 'rgba(110, 176, 240, 0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(bx, by, tw + 16, 20, 4);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = isLocal ? '#f7dfa8' : '#b9ddff';
            ctx.textAlign = 'center';
            ctx.fillText(label, pos.sx, by + 14);
          },
        });
      }

      for (const m of Object.values(currentMonsters)) {
        const pos = worldToScreen(m.x, m.y, w, h, camera.x, camera.y);
        const flashUntil = effects.hitFlashByMonster[m.monsterId] ?? 0;
        const isFlashing = now < flashUntil;
        const jitterX = isFlashing ? Math.sin(now * 0.12) * 5 : 0;
        const breath = Math.sin(t * 2.6 + 0.7) * 2.5;

        drawList.push({
          sortY: pos.sy,
          draw: () => {
            // 魔物自身火把暖光
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const glow = ctx.createRadialGradient(pos.sx - 28, pos.sy - 56, 4, pos.sx - 28, pos.sy - 56, 110);
            glow.addColorStop(0, 'rgba(255, 130, 40, 0.28)');
            glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(pos.sx - 28, pos.sy - 56, 110, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
            ctx.beginPath();
            ctx.ellipse(pos.sx, pos.sy + 16, 42, 15, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = 'rgba(214, 52, 52, 0.55)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(pos.sx, pos.sy + 16, 44, 16, 0, 0, Math.PI * 2);
            ctx.stroke();

            const spriteH = 148;
            if (monsterImg.complete && monsterImg.naturalWidth > 0) {
              const spriteW = (monsterImg.naturalWidth / monsterImg.naturalHeight) * spriteH;
              ctx.save();
              ctx.translate(pos.sx + jitterX, pos.sy + 20 - breath);
              if (isFlashing) {
                ctx.filter = 'brightness(2.3) saturate(0.4)';
              }
              ctx.drawImage(monsterImg, -spriteW * 0.5, -spriteH, spriteW, spriteH);
              ctx.restore();
            }

            // 怪物头顶血条
            const barW = 86;
            const barH = 9;
            const bx = pos.sx - barW * 0.5;
            const by = pos.sy - spriteH - 18;
            const ratio = Math.max(0, Math.min(1, m.health / Math.max(1, m.maxHealth)));

            ctx.fillStyle = 'rgba(10, 8, 12, 0.88)';
            ctx.fillRect(bx - 2, by - 2, barW + 4, barH + 4);
            const hpGrad = ctx.createLinearGradient(bx, by, bx, by + barH);
            hpGrad.addColorStop(0, '#e03131');
            hpGrad.addColorStop(1, '#7f1116');
            ctx.fillStyle = hpGrad;
            ctx.fillRect(bx, by, barW * ratio, barH);
            ctx.strokeStyle = '#b98d49';
            ctx.lineWidth = 1;
            ctx.strokeRect(bx - 1, by - 1, barW + 2, barH + 2);

            ctx.font = '600 11px "Microsoft YaHei", sans-serif';
            ctx.fillStyle = '#f8d7d7';
            ctx.textAlign = 'center';
            ctx.fillText(`深渊持炬魔物 (${m.health}/${m.maxHealth})`, pos.sx, by - 6);
          },
        });
      }

      drawList.sort((a, b) => a.sortY - b.sortY);
      for (const item of drawList) item.draw();

      // 4. 挥砍弧光特效
      effects.slashes = effects.slashes.filter((s) => now - s.startedAt < s.durationMs);
      for (const s of effects.slashes) {
        const progress = (now - s.startedAt) / s.durationMs;
        const pos = worldToScreen(s.x, s.y, w, h, camera.x, camera.y);
        const angle = directionToAngle(s.direction);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(pos.sx + Math.cos(angle) * 34, pos.sy - 36 + Math.sin(angle) * 34);
        ctx.rotate(angle);
        ctx.globalAlpha = 1 - progress;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 12 * (1 - progress * 0.6);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 48 + progress * 14, -1.05 + progress * 0.5, 1.05);
        ctx.stroke();

        ctx.strokeStyle = '#fff3cf';
        ctx.lineWidth = 4 * (1 - progress * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, 48 + progress * 14, -0.85 + progress * 0.4, 0.85);
        ctx.stroke();
        ctx.restore();
      }

      // 5. 命中火花粒子
      effects.sparks = effects.sparks.filter((sp) => now - sp.startedAt < sp.durationMs);
      for (const sp of effects.sparks) {
        const progress = (now - sp.startedAt) / sp.durationMs;
        const wx = sp.x + sp.vx * progress * 0.45;
        const wy = sp.y + sp.vy * progress * 0.45;
        const pos = worldToScreen(wx, wy, w, h, camera.x, camera.y);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 1 - progress;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(pos.sx, pos.sy - 42, sp.size * (1 - progress * 0.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 6. 漂浮余烬氛围粒子
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const e of embers) {
        const cycle = (t * e.speed + e.seed) % 1;
        const wx = camera.x + e.ox + Math.sin(t + e.seed) * 0.6;
        const wy = camera.y + e.oy + (cycle - 0.5) * 4.5;
        const pos = worldToScreen(wx, wy, w, h, camera.x, camera.y);
        const alpha = Math.sin(cycle * Math.PI) * 0.45;
        ctx.fillStyle = `rgba(255, 178, 72, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pos.sx, pos.sy, e.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 7. 伤害与奖励飘字
      effects.floatingTexts = effects.floatingTexts.filter((ft) => now - ft.startedAt < ft.durationMs);
      for (const ft of effects.floatingTexts) {
        const progress = (now - ft.startedAt) / ft.durationMs;
        const pos = worldToScreen(ft.x, ft.y, w, h, camera.x, camera.y);
        const rise = progress * 64;
        const alpha = progress < 0.7 ? 1 : 1 - (progress - 0.7) / 0.3;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.font = `700 ${Math.round(22 * ft.scale)}px Georgia, "Microsoft YaHei", serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
        ctx.strokeText(ft.text, pos.sx, pos.sy - 80 - rise);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, pos.sx, pos.sy - 80 - rise);
        ctx.restore();
      }

      ctx.restore();

      // 8. 全屏电影感暗角（Vignette）
      const vig = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        Math.min(w, h) * 0.28,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.72
      );
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(5, 4, 8, 0.68)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [effectsRef]);

  return <canvas ref={canvasRef} className="game-canvas" />;
}
