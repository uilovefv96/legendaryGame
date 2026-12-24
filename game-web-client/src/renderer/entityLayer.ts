import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { getMonsterMeta } from '../data/gameData';
import { Direction } from '../protocol/protoMessages';
import type { MonsterEntity, PlayerEntity, VisualEffectsState } from '../state/gameTypes';
import { directionToIsoAngle, gridToMap, type IsoProjection } from './isoMath';
import type { NpcRuntimeState } from './npcLayer';

export interface VisualActor {
  x: number;
  y: number;
  facingLeft: boolean;
  lastFootprintAt: number;
}

interface ActorDisplay {
  root: Container;
  sprite: Sprite;
  underFx: Graphics;
  orbitFx: Graphics;
  hpBar: Graphics;
  nameText: Text;
  bubbleBg: Graphics;
  bubbleText: Text;
}

export interface EntityTextures {
  hero: Texture;
  ally: Texture;
  rival: Texture;
  npc: Texture;
}

const nameStyleSelf = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", serif',
  fontSize: 12,
  fontWeight: '700',
  fill: '#e6fff7',
  stroke: { color: '#071419', width: 3 },
});
const nameStyleAlly = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", serif',
  fontSize: 12,
  fontWeight: '600',
  fill: '#bfe8ff',
  stroke: { color: '#09111c', width: 3 },
});
const nameStyleEnemy = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", serif',
  fontSize: 12,
  fontWeight: '700',
  fill: '#ffd3c4',
  stroke: { color: '#1f0808', width: 3 },
});
const nameStyleNpc = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", serif',
  fontSize: 11,
  fill: '#f1e4c6',
  stroke: { color: '#14110e', width: 3 },
});
const bubbleStyle = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
  fontSize: 11,
  fill: '#efe6d5',
});

/**
 * 场景实体渲染层：管理玩家、怪物与 NPC 的 Pixi 节点生命周期、平滑插值、
 * 呼吸/奔跑起伏、出招前冲回弹、受击白闪、御剑云雾、境界光柱与血条。
 */
export class EntityLayer {
  public readonly container = new Container();
  private readonly displays = new Map<string, ActorDisplay>();
  private readonly visualPlayers: Record<string, VisualActor> = {};
  private readonly textures: EntityTextures;
  private readonly proj: IsoProjection;

  constructor(worldRoot: Container, textures: EntityTextures, proj: IsoProjection) {
    this.textures = textures;
    this.proj = proj;
    this.container.sortableChildren = true;
    worldRoot.addChild(this.container);
  }

  getLocalVisual(localPlayerId: string): VisualActor | undefined {
    return localPlayerId ? this.visualPlayers[localPlayerId] : undefined;
  }

  update(params: {
    dt: number;
    now: number;
    timeSec: number;
    snowFactor: number;
    localPlayerId: string;
    players: Record<string, PlayerEntity>;
    monsters: Record<string, MonsterEntity>;
    npcs: readonly NpcRuntimeState[];
    effects: VisualEffectsState;
    onFootprint: (wx: number, wy: number, now: number) => void;
  }): void {
    const { dt, now, timeSec: t, snowFactor, localPlayerId, players, monsters, npcs, effects, onFootprint } =
      params;
    const isFlying = now < effects.flySwordUntil;
    const aliveKeys = new Set<string>();

    // 1. 玩家渲染
    for (const p of Object.values(players)) {
      const key = `player:${p.playerId}`;
      aliveKeys.add(key);

      let vp = this.visualPlayers[p.playerId];
      if (!vp) {
        vp = {
          x: p.x,
          y: p.y,
          facingLeft: p.facing === Direction.LEFT,
          lastFootprintAt: now,
        };
        this.visualPlayers[p.playerId] = vp;
      } else {
        const prevX = vp.x;
        const prevY = vp.y;
        const blend = 1 - Math.exp(-(isFlying && p.playerId === localPlayerId ? 17 : 13) * dt);
        vp.x += (p.x - vp.x) * blend;
        vp.y += (p.y - vp.y) * blend;
        if (p.facing === Direction.LEFT || p.facing === Direction.UP) vp.facingLeft = true;
        else if (p.facing === Direction.RIGHT || p.facing === Direction.DOWN) vp.facingLeft = false;

        if (
          !(isFlying && p.playerId === localPlayerId) &&
          Math.hypot(vp.x - prevX, vp.y - prevY) > 0.018 &&
          now - vp.lastFootprintAt > 150 &&
          snowFactor > 0.15
        ) {
          vp.lastFootprintAt = now;
          onFootprint(vp.x, vp.y, now);
        }
      }

      const isLocal = p.playerId === localPlayerId;
      const pos = gridToMap(vp.x, vp.y, this.proj);
      const moving = Math.hypot(p.x - vp.x, p.y - vp.y) > 0.03;
      const flightLift = isLocal && isFlying ? 28 + Math.sin(t * 5.2) * 5 : 0;
      const bob =
        flightLift > 0
          ? flightLift
          : moving
            ? Math.abs(Math.sin(t * 16)) * 6
            : Math.sin(t * 2.8 + (isLocal ? 0 : 1.5)) * 1.8;

      // 出招前冲与收剑回弹表现
      let lungeX = 0;
      let lungeY = 0;
      const lunge = effects.attackLungeByPlayer[p.playerId];
      if (lunge) {
        const age = now - lunge.startedAt;
        if (age < 170) {
          const phase = Math.sin((age / 170) * Math.PI);
          const ang = directionToIsoAngle(lunge.direction, this.proj.stepX, this.proj.stepY);
          lungeX = Math.cos(ang) * 14 * phase;
          lungeY = Math.sin(ang) * 9 * phase;
        } else {
          delete effects.attackLungeByPlayer[p.playerId];
        }
      }

      const display = this.ensureDisplay(
        key,
        isLocal ? this.textures.hero : this.textures.ally.width > 0 ? this.textures.ally : this.textures.hero,
        116,
        isLocal ? `★ ${p.playerId}` : p.playerId,
        isLocal ? nameStyleSelf : nameStyleAlly
      );

      display.root.x = pos.mx + lungeX;
      display.root.y = pos.my + lungeY;
      display.root.zIndex = pos.my + (flightLift > 0 ? 40 : 0);
      display.sprite.y = -bob;
      const baseScale = display.sprite.texture.height > 0 ? 116 / display.sprite.texture.height : 1;
      display.sprite.scale.set(vp.facingLeft ? -baseScale : baseScale, baseScale);

      this.drawPlayerFx(display, isLocal, isFlying, flightLift, vp.facingLeft, now, t, effects);
    }

    for (const pid of Object.keys(this.visualPlayers)) {
      if (!players[pid]) delete this.visualPlayers[pid];
    }

    // 2. 怪物渲染（优先按配置表读取名称、身高与光环色）
    const self = localPlayerId ? players[localPlayerId] : undefined;
    const nearestMonsterId =
      self && Object.keys(monsters).length > 0
        ? Object.values(monsters).sort(
            (a, b) =>
              Math.abs(a.x - self.x) + Math.abs(a.y - self.y) - (Math.abs(b.x - self.x) + Math.abs(b.y - self.y))
          )[0]?.monsterId
        : null;

    for (const m of Object.values(monsters)) {
      const key = `monster:${m.monsterId}`;
      aliveKeys.add(key);
      const pos = gridToMap(m.x, m.y, this.proj);
      const flashUntil = effects.hitFlashByMonster[m.monsterId] ?? 0;
      const isFlashing = now < flashUntil;
      const jitter = isFlashing ? Math.sin(now * 0.14) * 5.5 : 0;
      const breath = Math.sin(t * 2.4 + 0.9) * 1.8;
      const meta = getMonsterMeta(m.monsterId);
      const isFocused = m.monsterId === nearestMonsterId;

      const display = this.ensureDisplay(
        key,
        this.textures.rival,
        meta.spriteHeight,
        `${meta.name} (${m.health}/${m.maxHealth})`,
        nameStyleEnemy
      );
      display.root.x = pos.mx + jitter;
      display.root.y = pos.my;
      display.root.zIndex = pos.my;
      display.sprite.y = -breath;
      display.sprite.tint = isFlashing ? 0xffb3b3 : 0xffffff;

      display.underFx.clear();
      display.underFx.ellipse(0, 3, 27, 11).fill({ color: 0x0b080a, alpha: 0.5 });
      display.underFx
        .ellipse(0, 3, isFocused ? 34 : 30, isFocused ? 15 : 13)
        .stroke({ color: meta.ringColor, width: isFocused ? 2.4 : 1.8, alpha: isFocused ? 0.85 : 0.55 });

      display.hpBar.clear();
      const bw = 72;
      const bh = 6;
      const by = -meta.spriteHeight - 4;
      const ratio = Math.max(0, Math.min(1, m.health / Math.max(1, m.maxHealth)));
      display.hpBar.rect(-bw / 2 - 1, by - 1, bw + 2, bh + 2).fill({ color: 0x100a0c, alpha: 0.88 });
      display.hpBar.rect(-bw / 2, by, bw * ratio, bh).fill({ color: 0xc92a2a, alpha: 0.95 });
      display.hpBar.rect(-bw / 2 - 1, by - 1, bw + 2, bh + 2).stroke({ color: 0xc9a05c, width: 1 });
      display.nameText.y = by - 5;
    }

    // 3. 巡逻 NPC 渲染
    for (const npc of npcs) {
      const key = `npc:${npc.id}`;
      aliveKeys.add(key);
      const pos = gridToMap(npc.x, npc.y, this.proj);
      const display = this.ensureDisplay(
        key,
        this.textures.npc.width > 0 ? this.textures.npc : this.textures.hero,
        102,
        npc.name,
        nameStyleNpc
      );
      display.root.x = pos.mx;
      display.root.y = pos.my;
      display.root.zIndex = pos.my;
      display.sprite.y = -Math.abs(Math.sin(t * 7)) * 2.2;
      const npcScale = display.sprite.texture.height > 0 ? 102 / display.sprite.texture.height : 1;
      display.sprite.scale.set(npc.facingLeft ? -npcScale : npcScale, npcScale);
      display.underFx.clear();
      display.underFx.ellipse(0, 2, 20, 8).fill({ color: 0x0a0d12, alpha: 0.42 });

      if (now < npc.quoteUntil && npc.lines.length > 0) {
        const text = npc.lines[npc.quoteIdx];
        if (display.bubbleText.text !== text) display.bubbleText.text = text;
        const tw = display.bubbleText.width + 18;
        const th = 24;
        const bx = -tw / 2;
        const by = -148;
        display.bubbleBg.clear();
        display.bubbleBg
          .roundRect(bx, by, tw, th, 4)
          .fill({ color: 0x101318, alpha: 0.84 })
          .stroke({ color: 0xc9a566, width: 1, alpha: 0.65 });
        display.bubbleText.x = 0;
        display.bubbleText.y = by + th / 2;
        display.bubbleBg.visible = true;
        display.bubbleText.visible = true;
      } else {
        display.bubbleBg.visible = false;
        display.bubbleText.visible = false;
      }
    }

    // 清理离场或已死亡实体节点
    for (const [k, disp] of this.displays.entries()) {
      if (!aliveKeys.has(k)) {
        this.container.removeChild(disp.root);
        disp.root.destroy({ children: true });
        this.displays.delete(k);
      }
    }
  }

  private drawPlayerFx(
    display: ActorDisplay,
    isLocal: boolean,
    isFlying: boolean,
    flightLift: number,
    facingLeft: boolean,
    now: number,
    t: number,
    effects: VisualEffectsState
  ): void {
    display.underFx.clear();
    display.underFx
      .ellipse(0, 2, flightLift > 0 ? 18 : 24, flightLift > 0 ? 7 : 10)
      .fill({ color: 0x090e14, alpha: flightLift > 0 ? 0.3 : 0.45 });
    display.underFx
      .ellipse(0, 2, 28, 12)
      .stroke({ color: isLocal ? 0x62f2c8 : 0x74c7ff, width: 1.6, alpha: 0.55 });

    if (isLocal && isFlying) {
      const swordY = -flightLift + 4;
      const dir = facingLeft ? -1 : 1;
      display.underFx
        .poly([-42 * dir, swordY + 4, 0, swordY - 5, 48 * dir, swordY, 0, swordY + 8])
        .fill({ color: 0x38e59d, alpha: 0.9 })
        .stroke({ color: 0xe6fff5, width: 1.5, alpha: 0.95 });
      for (let c = 0; c < 4; c++) {
        const cx = -dir * (18 + c * 16) + Math.sin(t * 7 + c) * 5;
        const cy = swordY + 8 + Math.cos(t * 6 + c) * 3;
        display.underFx.ellipse(cx, cy, 18 - c * 2, 7).fill({ color: 0xe8f3f7, alpha: 0.28 - c * 0.05 });
      }
    }

    if (isLocal && now < effects.levelUpUntil) {
      const remain = (effects.levelUpUntil - now) / 2300;
      const pulse = Math.sin(t * 14) * 0.15 + 0.85;
      display.underFx.rect(-28, -280, 56, 282).fill({ color: 0xffe07d, alpha: 0.22 * remain * pulse });
      display.underFx
        .ellipse(0, 0, 44 * (1.2 - remain * 0.3), 18 * (1.2 - remain * 0.3))
        .stroke({ color: 0xffe07d, width: 3, alpha: remain });
    }

    display.orbitFx.clear();
    const bladeCount = isLocal ? 3 : 2;
    for (let i = 0; i < bladeCount; i++) {
      const ang = t * 2.5 + (i * Math.PI * 2) / bladeCount;
      const ox = Math.cos(ang) * 44;
      const oy = -48 - flightLift + Math.sin(ang) * 16;
      const bladeAlpha = Math.sin(ang) > -0.2 ? 0.92 : 0.35;
      const dirX = -Math.sin(ang);
      const dirY = Math.cos(ang) * 0.36;
      const len = 14;
      const color = isLocal ? 0x7fffe0 : 0x7bc8ff;
      display.orbitFx
        .moveTo(ox - dirX * len, oy - dirY * len)
        .lineTo(ox + dirX * len, oy + dirY * len)
        .stroke({ color, width: 3.2, alpha: bladeAlpha });
      display.orbitFx.circle(ox + dirX * len, oy + dirY * len, 2.4).fill({ color: 0xffffff, alpha: bladeAlpha });
    }
  }

  private ensureDisplay(
    key: string,
    tex: Texture,
    targetHeight: number,
    label: string,
    style: TextStyle
  ): ActorDisplay {
    const existing = this.displays.get(key);
    if (existing) {
      if (existing.nameText.text !== label) existing.nameText.text = label;
      return existing;
    }

    const root = new Container();
    const underFx = new Graphics();
    const sprite = new Sprite(tex);
    sprite.anchor.set(0.5, 0.94);
    if (tex.height > 0) {
      sprite.scale.set(targetHeight / tex.height);
    }
    const orbitFx = new Graphics();
    const hpBar = new Graphics();
    const nameText = new Text({ text: label, style });
    nameText.anchor.set(0.5, 1);
    nameText.y = -targetHeight - 6;

    const bubbleBg = new Graphics();
    const bubbleText = new Text({ text: '', style: bubbleStyle });
    bubbleText.anchor.set(0.5, 0.5);
    bubbleBg.visible = false;
    bubbleText.visible = false;

    root.addChild(underFx, sprite, orbitFx, hpBar, nameText, bubbleBg, bubbleText);
    this.container.addChild(root);

    const created: ActorDisplay = {
      root,
      sprite,
      underFx,
      orbitFx,
      hpBar,
      nameText,
      bubbleBg,
      bubbleText,
    };
    this.displays.set(key, created);
    return created;
  }
}
