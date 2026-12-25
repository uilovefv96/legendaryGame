import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { isTownWalkable } from '../state/pathfinding';
import type { VisualEffectsState } from '../state/gameTypes';
import { directionToIsoAngle, gridToMap, type IsoProjection } from './isoMath';

export interface FootprintMark {
  wx: number;
  wy: number;
  createdAt: number;
}

const MAX_AFTERIMAGE_POOL = 28;
const MAX_FLOAT_TEXT_POOL = 42;

/**
 * 高频战斗特效与地面表现层（含对象池复用）。
 *
 * <p>轻功残影（Sprite）和伤害/经验飘字（Text）采用对象池复用并设上限，
 * 避免密集连招或多人同屏战斗时频繁创建/销毁 Pixi 对象引发 GC 掉帧。</p>
 */
export class WuxiaVfxLayer {
  private readonly groundFx = new Graphics();
  private readonly afterimageLayer = new Container();
  private readonly combatFx = new Graphics();
  private readonly floatTextLayer = new Container();

  private readonly activeAfterimages = new Map<number, Sprite>();
  private readonly freeAfterimages: Sprite[] = [];
  private readonly activeFloatTexts = new Map<number, Text>();
  private readonly freeFloatTexts: Text[] = [];
  private readonly footprints: FootprintMark[] = [];

  private readonly heroTex: Texture;
  private readonly proj: IsoProjection;

  constructor(
    worldRoot: Container,
    entityLayer: Container,
    heroTex: Texture,
    proj: IsoProjection
  ) {
    this.heroTex = heroTex;
    this.proj = proj;

    // 严格保持前后图层关系：地面特效 -> 残影 -> 实体层 -> 战斗刀光(add 辉光) -> 飘字
    this.combatFx.blendMode = 'add';
    const entityIdx = worldRoot.getChildIndex(entityLayer);
    worldRoot.addChildAt(this.groundFx, entityIdx);
    worldRoot.addChildAt(this.afterimageLayer, entityIdx + 1);
    worldRoot.addChild(this.combatFx);
    worldRoot.addChild(this.floatTextLayer);
  }

  addFootprint(wx: number, wy: number, now: number): void {
    if (this.footprints.length >= 64) {
      this.footprints.shift();
    }
    this.footprints.push({ wx, wy, createdAt: now });
  }

  update(
    now: number,
    timeSec: number,
    snowFactor: number,
    hoverGrid: { gx: number; gy: number } | null,
    effects: VisualEffectsState
  ): void {
    this.renderGroundFx(now, timeSec, snowFactor, hoverGrid, effects);
    this.renderAfterimages(now, effects);
    this.renderCombatFx(now, effects);
    this.renderFloatingTexts(now, effects);
  }

  destroy(): void {
    for (const sp of this.freeAfterimages) sp.destroy();
    for (const txt of this.freeFloatTexts) txt.destroy();
    this.freeAfterimages.length = 0;
    this.freeFloatTexts.length = 0;
    this.activeAfterimages.clear();
    this.activeFloatTexts.clear();
    this.footprints.length = 0;
  }

  private renderGroundFx(
    now: number,
    t: number,
    snowFactor: number,
    hoverGrid: { gx: number; gy: number } | null,
    effects: VisualEffectsState
  ): void {
    const g = this.groundFx;
    g.clear();

    if (hoverGrid && isTownWalkable(hoverGrid.gx, hoverGrid.gy)) {
      const hp = gridToMap(hoverGrid.gx, hoverGrid.gy, this.proj);
      g.poly([
        hp.mx, hp.my - this.proj.stepY * 0.55,
        hp.mx + this.proj.stepX * 0.55, hp.my,
        hp.mx, hp.my + this.proj.stepY * 0.55,
        hp.mx - this.proj.stepX * 0.55, hp.my,
      ]).stroke({ color: 0x62f2c8, width: 1.2, alpha: 0.32 });
    }

    effects.clickRipples = effects.clickRipples.filter((r) => now - r.startedAt < r.durationMs);
    for (const r of effects.clickRipples) {
      const p = (now - r.startedAt) / r.durationMs;
      const pos = gridToMap(r.wx, r.wy, this.proj);
      g.ellipse(pos.mx, pos.my, 12 + p * 28, 6 + p * 14).stroke({
        color: 0x7fffe0,
        width: 2 * (1 - p * 0.5),
        alpha: (1 - p) * 0.85,
      });
    }

    for (let i = this.footprints.length - 1; i >= 0; i--) {
      const fp = this.footprints[i];
      const age = now - fp.createdAt;
      if (age > 7500) {
        this.footprints.splice(i, 1);
        continue;
      }
      const alpha = (1 - age / 7500) * 0.34 * snowFactor;
      const pos = gridToMap(fp.wx, fp.wy, this.proj);
      g.ellipse(pos.mx - 5, pos.my + 1, 5, 2.5).fill({ color: 0x3b4d5c, alpha });
      g.ellipse(pos.mx + 5, pos.my + 4, 5, 2.5).fill({ color: 0x3b4d5c, alpha });
    }

    for (let i = 0; i < 8; i++) {
      const wave = Math.sin(t * 2.1 + i * 1.15);
      const rx = this.proj.baseMapW * (0.14 + i * 0.055) + wave * 6;
      const ry = this.proj.baseMapH * (0.64 - i * 0.042);
      g.moveTo(rx - 14, ry + 7)
        .lineTo(rx + 14, ry - 7)
        .stroke({ color: 0xc9e8ea, width: 1.5, alpha: 0.14 + Math.abs(wave) * 0.12 });
    }

    // BOSS 地面红圈蓄力预警（等距 2.5D 椭圆，外圈鲜红脉冲 + 内圈扩张进度 + 引爆余波）
    effects.telegraphs = effects.telegraphs.filter((tg) => now - tg.startedAt < tg.durationMs + 380);
    for (const tg of effects.telegraphs) {
      const elapsed = now - tg.startedAt;
      const pos = gridToMap(tg.x, tg.y, this.proj);
      const rx = tg.radiusTiles * this.proj.stepX * 1.12;
      const ry = tg.radiusTiles * this.proj.stepY * 1.12;

      if (elapsed < tg.durationMs) {
        const p = Math.max(0, Math.min(1, elapsed / tg.durationMs));
        const pulse = 0.72 + Math.sin(t * 14) * 0.22;
        const imminent = p > 0.82;
        // 危险底色
        g.ellipse(pos.mx, pos.my, rx, ry).fill({
          color: imminent ? 0xff4040 : 0xc9182b,
          alpha: 0.14 + p * 0.14,
        });
        // 从中心向外扩张的蓄力进度填充环
        g.ellipse(pos.mx, pos.my, rx * p, ry * p).fill({
          color: 0xff2a3c,
          alpha: 0.24 + p * 0.22,
        });
        // 锋利外边界预警环
        g.ellipse(pos.mx, pos.my, rx, ry).stroke({
          color: imminent ? 0xffe4e4 : 0xff3b47,
          width: imminent ? 3.2 : 2.2,
          alpha: 0.85 * pulse,
        });
        // 十字准星暗纹
        g.moveTo(pos.mx - rx * 0.35, pos.my)
          .lineTo(pos.mx + rx * 0.35, pos.my)
          .moveTo(pos.mx, pos.my - ry * 0.35)
          .lineTo(pos.mx, pos.my + ry * 0.35)
          .stroke({ color: 0xff8a8a, width: 1.2, alpha: 0.45 });
      } else {
        // 引爆瞬间：寒霜与猩红剑气扩散冲击波
        const blastP = Math.min(1, (elapsed - tg.durationMs) / 380);
        const fade = 1 - blastP;
        g.ellipse(pos.mx, pos.my, rx * (1 + blastP * 0.25), ry * (1 + blastP * 0.25))
          .fill({ color: 0x62e8ff, alpha: 0.28 * fade })
          .stroke({ color: 0xff4d4f, width: 4.5 * fade, alpha: 0.9 * fade });
      }
    }
  }

  private renderAfterimages(now: number, effects: VisualEffectsState): void {
    const keptIds = new Set<number>();
    effects.afterimages = effects.afterimages.filter((a) => now - a.startedAt < a.durationMs);

    for (const a of effects.afterimages) {
      if (now < a.startedAt) continue;
      keptIds.add(a.id);

      let sp = this.activeAfterimages.get(a.id);
      if (!sp) {
        if (this.activeAfterimages.size >= MAX_AFTERIMAGE_POOL) {
          const oldestKey = this.activeAfterimages.keys().next().value;
          if (oldestKey !== undefined) {
            const old = this.activeAfterimages.get(oldestKey)!;
            this.activeAfterimages.delete(oldestKey);
            old.visible = false;
            this.freeAfterimages.push(old);
          }
        }
        sp = this.freeAfterimages.pop() ?? new Sprite(this.heroTex);
        sp.anchor.set(0.5, 0.94);
        const baseScale = this.heroTex.height > 0 ? 116 / this.heroTex.height : 1;
        sp.scale.set(a.facingLeft ? -baseScale : baseScale, baseScale);
        sp.tint = 0x62f2c8;
        const pos = gridToMap(a.wx, a.wy, this.proj);
        sp.x = pos.mx;
        sp.y = pos.my;
        sp.visible = true;
        if (!sp.parent) {
          this.afterimageLayer.addChild(sp);
        }
        this.activeAfterimages.set(a.id, sp);
      }

      const progress = (now - a.startedAt) / a.durationMs;
      sp.alpha = (1 - progress) * 0.55;
    }

    for (const [id, sp] of this.activeAfterimages.entries()) {
      if (!keptIds.has(id)) {
        sp.visible = false;
        this.activeAfterimages.delete(id);
        this.freeAfterimages.push(sp);
      }
    }
  }

  private renderCombatFx(now: number, effects: VisualEffectsState): void {
    const fx = this.combatFx;
    fx.clear();

    effects.slashes = effects.slashes.filter((s) => now - s.startedAt < s.durationMs);
    for (const s of effects.slashes) {
      const progress = (now - s.startedAt) / s.durationMs;
      const pos = gridToMap(s.x, s.y, this.proj);
      const angle = directionToIsoAngle(s.direction, this.proj.stepX, this.proj.stepY);
      const cx = pos.mx + Math.cos(angle) * (34 + progress * 38);
      const cy = pos.my - 46 + Math.sin(angle) * (34 + progress * 38);
      const r = 42 + progress * 22;
      const alpha = 1 - progress;
      fx.arc(cx, cy, r, angle - 1.05 + progress * 0.35, angle + 1.05).stroke({
        color: 0x62f2c8,
        width: 10 * (1 - progress * 0.55),
        alpha: alpha * 0.9,
      });
      fx.arc(cx, cy, r - 3, angle - 0.8 + progress * 0.25, angle + 0.8).stroke({
        color: 0xfff3c4,
        width: 3.5 * (1 - progress * 0.4),
        alpha,
      });
    }

    effects.projectiles = effects.projectiles.filter((pr) => now - pr.startedAt < pr.durationMs);
    for (const pr of effects.projectiles) {
      if (now < pr.startedAt) continue;
      const p = Math.min(1, (now - pr.startedAt) / pr.durationMs);
      const sPos = gridToMap(pr.startX, pr.startY, this.proj);
      const tPos = gridToMap(pr.targetX, pr.targetY, this.proj);
      const curX = sPos.mx + (tPos.mx - sPos.mx) * p;
      const curY =
        sPos.my - 52 + (tPos.my - sPos.my) * p - Math.sin(p * Math.PI) * (32 + pr.arcOffset);
      const ang = Math.atan2(tPos.my - sPos.my, tPos.mx - sPos.mx);
      const dx = Math.cos(ang) * 24;
      const dy = Math.sin(ang) * 24;
      fx.moveTo(curX - dx, curY - dy)
        .lineTo(curX + dx, curY + dy)
        .stroke({ color: 0x5af7c6, width: 4, alpha: 1 - p * 0.25 });
      fx.circle(curX + dx, curY + dy, 3.2).fill({ color: 0xffffff, alpha: 1 - p * 0.2 });
    }

    effects.sparks = effects.sparks.filter((sp) => now - sp.startedAt < sp.durationMs);
    for (const sp of effects.sparks) {
      const progress = (now - sp.startedAt) / sp.durationMs;
      const pos = gridToMap(sp.x + sp.vx * progress * 0.38, sp.y + sp.vy * progress * 0.38, this.proj);
      fx.circle(pos.mx, pos.my - 44, sp.size * (1 - progress * 0.4)).fill({
        color: 0x8ef5d4,
        alpha: 1 - progress,
      });
    }
  }

  private renderFloatingTexts(now: number, effects: VisualEffectsState): void {
    const keptIds = new Set<number>();
    effects.floatingTexts = effects.floatingTexts.filter((ft) => now - ft.startedAt < ft.durationMs);

    for (const ft of effects.floatingTexts) {
      keptIds.add(ft.id);
      let label = this.activeFloatTexts.get(ft.id);
      if (!label) {
        if (this.activeFloatTexts.size >= MAX_FLOAT_TEXT_POOL) {
          const oldestKey = this.activeFloatTexts.keys().next().value;
          if (oldestKey !== undefined) {
            const old = this.activeFloatTexts.get(oldestKey)!;
            this.activeFloatTexts.delete(oldestKey);
            old.visible = false;
            this.freeFloatTexts.push(old);
          }
        }
        label = this.freeFloatTexts.pop();
        if (!label) {
          label = new Text({
            text: ft.text,
            style: new TextStyle({
              fontFamily: 'Georgia, "Songti SC", "Microsoft YaHei", serif',
              fontSize: 22,
              fontWeight: '700',
              fill: ft.color,
              stroke: { color: '#0d0907', width: 4 },
            }),
          });
          label.anchor.set(0.5, 0.5);
          this.floatTextLayer.addChild(label);
        } else {
          label.text = ft.text;
          label.style.fill = ft.color;
          label.visible = true;
        }
        label.scale.set(ft.scale);
        this.activeFloatTexts.set(ft.id, label);
      }

      const progress = (now - ft.startedAt) / ft.durationMs;
      const pos = gridToMap(ft.x, ft.y, this.proj);
      label.x = pos.mx;
      label.y = pos.my - 95 - progress * 58;
      // 出现初期轻弹放大，末期渐隐
      const pop = progress < 0.14 ? 1 + (1 - progress / 0.14) * 0.22 : 1;
      label.scale.set(ft.scale * pop);
      label.alpha = progress < 0.7 ? 1 : Math.max(0, 1 - (progress - 0.7) / 0.3);
    }

    for (const [id, node] of this.activeFloatTexts.entries()) {
      if (!keptIds.has(id)) {
        node.visible = false;
        this.activeFloatTexts.delete(id);
        this.freeFloatTexts.push(node);
      }
    }
  }
}
