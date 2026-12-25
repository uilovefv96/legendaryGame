import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { getMonsterMeta, RARITY_META, TOWN_MAP_CONFIG } from '../data/gameData';
import { Direction } from '../protocol/protoMessages';
import type {
  GroundLootItem,
  MonsterEntity,
  PlayerEntity,
  VisualEffectsState,
} from '../state/gameTypes';
import { computeActorPose } from './actorAnimator';
import { gridToMap, type IsoProjection } from './isoMath';
import type { NpcRuntimeState } from './npcLayer';
import { pickAnimFrameIndex, resolveActorAnimState, type ActorSpriteSheet } from './spriteSheet';
import { mapVelocityToYaw } from './three/ThreeActorLayer';
import type { ActorRigTheme, RigAction } from './three/wuxiaRig';

export interface VisualActor {
  x: number;
  y: number;
  facingLeft: boolean;
  yaw: number;
  lastFootprintAt: number;
}

/** 供 ThreeActorLayer 消费的实时实体快照（单一事实源，与 PixiJS 脚底光环/名牌 100% 对齐）。 */
export interface ActorRenderSnapshot {
  key: string;
  theme: ActorRigTheme;
  mx: number;
  my: number;
  heightPx: number;
  flightLiftPx: number;
  yaw: number;
  action: RigAction;
  attackProgress: number;
  hitFlash: boolean;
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
  heroSheet?: ActorSpriteSheet;
  bossSheet?: ActorSpriteSheet;
}

const nameStyleSelf = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", serif',
  fontSize: 11,
  fontWeight: '700',
  fill: '#e6fff7',
  stroke: { color: '#071419', width: 3 },
});
const nameStyleAlly = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", serif',
  fontSize: 11,
  fontWeight: '600',
  fill: '#bfe8ff',
  stroke: { color: '#09111c', width: 3 },
});
const nameStyleEnemy = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", serif',
  fontSize: 11,
  fontWeight: '700',
  fill: '#ffd3c4',
  stroke: { color: '#1f0808', width: 3 },
});
const nameStyleNpc = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", serif',
  fontSize: 10,
  fill: '#f1e4c6',
  stroke: { color: '#14110e', width: 3 },
});
const bubbleStyle = new TextStyle({
  fontFamily: '"Microsoft YaHei", "PingFang SC", sans-serif',
  fontSize: 10,
  fill: '#efe6d5',
});

/**
 * 场景实体渲染层：采用精致小巧人物比例（对标写实 2.5D 大世界），
 * 统一管理玩家、怪物、巡逻 NPC 与地面品质光柱掉落物。
 */
export class EntityLayer {
  public readonly container = new Container();
  private readonly lootFx = new Graphics();
  private readonly displays = new Map<string, ActorDisplay>();
  private readonly visualPlayers: Record<string, VisualActor> = {};
  private readonly lastMonsterPos = new Map<string, { x: number; y: number; yaw: number }>();
  private readonly lastNpcPos = new Map<string, { x: number; y: number; yaw: number }>();
  private readonly renderSnapshots: ActorRenderSnapshot[] = [];
  private readonly textures: EntityTextures;
  private readonly proj: IsoProjection;
  private readonly use3DActors: boolean;
  private readonly playerHeight = TOWN_MAP_CONFIG.actorScale.playerHeight;
  private readonly npcHeight = TOWN_MAP_CONFIG.actorScale.npcHeight;

  constructor(worldRoot: Container, textures: EntityTextures, proj: IsoProjection, use3DActors = true) {
    this.textures = textures;
    this.proj = proj;
    this.use3DActors = use3DActors;
    this.container.sortableChildren = true;
    this.lootFx.zIndex = 99999;
    this.container.addChild(this.lootFx);
    worldRoot.addChild(this.container);
  }

  getActorRenderSnapshots(): readonly ActorRenderSnapshot[] {
    return this.renderSnapshots;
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
    groundLoot: GroundLootItem[];
    npcs: readonly NpcRuntimeState[];
    effects: VisualEffectsState;
    onFootprint: (wx: number, wy: number, now: number) => void;
  }): void {
    const {
      dt,
      now,
      timeSec: t,
      snowFactor,
      localPlayerId,
      players,
      monsters,
      groundLoot,
      npcs,
      effects,
      onFootprint,
    } = params;
    const isFlying = now < effects.flySwordUntil;
    const aliveKeys = new Set<string>();
    this.renderSnapshots.length = 0;

    // 1. 玩家渲染
    for (const p of Object.values(players)) {
      const key = `player:${p.playerId}`;
      aliveKeys.add(key);

      let vp = this.visualPlayers[p.playerId];
      let dmx = 0;
      let dmy = 0;
      if (!vp) {
        const initYaw = p.facing === Direction.LEFT ? -Math.PI * 0.5 : p.facing === Direction.UP ? Math.PI : p.facing === Direction.DOWN ? 0 : Math.PI * 0.5;
        vp = { x: p.x, y: p.y, facingLeft: p.facing === Direction.LEFT, yaw: initYaw, lastFootprintAt: now };
        this.visualPlayers[p.playerId] = vp;
      } else {
        const prevX = vp.x;
        const prevY = vp.y;
        const prevMap = gridToMap(prevX, prevY, this.proj);
        const blend = 1 - Math.exp(-(isFlying && p.playerId === localPlayerId ? 15.0 : 14.0) * dt);
        vp.x += (p.x - vp.x) * blend;
        vp.y += (p.y - vp.y) * blend;
        const nextMap = gridToMap(vp.x, vp.y, this.proj);
        dmx = nextMap.mx - prevMap.mx;
        dmy = nextMap.my - prevMap.my;
        vp.yaw = mapVelocityToYaw(dmx, dmy, vp.yaw);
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
      const moving = Math.hypot(p.x - vp.x, p.y - vp.y) > 0.015;
      const lunge = effects.attackLungeByPlayer[p.playerId];
      let attackAgeMs: number | null = null;
      if (lunge) {
        const age = now - lunge.startedAt;
        if (age < 580) {
          attackAgeMs = age;
        } else {
          delete effects.attackLungeByPlayer[p.playerId];
        }
      }

      const pose = computeActorPose({
        timeSec: t,
        phaseOffset: isLocal ? 0 : 1.7,
        isMoving: moving,
        isFlying: isLocal && isFlying,
        facingLeft: vp.facingLeft,
        attackAgeMs,
        attackDirection: lunge?.direction,
        hitFlashRemainingMs: 0,
      });
      const flightLift = isLocal && isFlying ? -pose.offsetY : 0;

      const playerAction: RigAction =
        attackAgeMs !== null ? 'attack' : isLocal && isFlying ? 'fly' : moving ? 'walk' : 'idle';
      this.renderSnapshots.push({
        key,
        theme: isLocal ? 'hero' : 'ally',
        mx: pos.mx,
        my: pos.my,
        heightPx: this.playerHeight,
        flightLiftPx: flightLift,
        yaw: vp.yaw,
        action: playerAction,
        attackProgress: attackAgeMs !== null ? Math.min(1, attackAgeMs / 420) : 0,
        hitFlash: false,
      });

      const display = this.ensureDisplay(
        key,
        isLocal ? this.textures.hero : this.textures.ally.width > 0 ? this.textures.ally : this.textures.hero,
        this.playerHeight,
        isLocal ? `★ ${p.playerId}` : p.playerId,
        isLocal ? nameStyleSelf : nameStyleAlly
      );

      // 主角接入多帧动作序列帧（idle / run / attack），与物理姿态叠加
      if (isLocal && this.textures.heroSheet) {
        const animState = resolveActorAnimState({
          isMoving: moving,
          isFlying,
          attackAgeMs,
        });
        const frames = this.textures.heroSheet[animState];
        if (frames && frames.length > 0) {
          const frameIdx = pickAnimFrameIndex(animState, t, attackAgeMs, frames.length);
          const nextTex = frames[frameIdx];
          if (display.sprite.texture !== nextTex) {
            display.sprite.texture = nextTex;
          }
        }
      }

      display.root.x = pos.mx + (this.use3DActors ? 0 : pose.offsetX);
      display.root.y = pos.my;
      display.root.zIndex = pos.my + (flightLift > 0 ? 120 : 0);
      display.sprite.visible = !this.use3DActors;
      display.sprite.y = pose.offsetY;
      display.sprite.rotation = pose.rotation;
      const refHeight = this.textures.hero.height > 0 ? this.textures.hero.height : display.sprite.texture.height;
      const baseScale = refHeight > 0 ? this.playerHeight / refHeight : 1;
      display.sprite.scale.set(
        (vp.facingLeft ? -baseScale : baseScale) * pose.scaleXFactor,
        baseScale * pose.scaleYFactor
      );

      this.drawPlayerFx(display, isLocal, isFlying, flightLift, vp.facingLeft, now, t, effects);
    }

    for (const pid of Object.keys(this.visualPlayers)) {
      if (!players[pid]) delete this.visualPlayers[pid];
    }

    // 2. 怪物渲染
    const self = localPlayerId ? players[localPlayerId] : undefined;
    const nearestMonsterId =
      self && Object.keys(monsters).length > 0
        ? Object.values(monsters).sort(
            (a, b) =>
              Math.abs(a.x - self.x) + Math.abs(a.y - self.y) - (Math.abs(b.x - self.x) + Math.abs(b.y - self.y))
          )[0]?.monsterId
        : null;

    for (const [mKey, m] of Object.entries(monsters)) {
      const key = `monster:${mKey}`;
      aliveKeys.add(key);
      const pos = gridToMap(m.x, m.y, this.proj);
      const flashUntil = effects.hitFlashByMonster[m.monsterId] ?? 0;
      const hitRemain = Math.max(0, flashUntil - now);
      const isFlashing = hitRemain > 0;
      const meta = getMonsterMeta(m.monsterId);
      const isBoss = m.monsterId === 'boss-xuanshuang';
      const isFocused = m.monsterId === nearestMonsterId;
      const activeBossTelegraph = isBoss
        ? effects.telegraphs.find((tg) => !tg.resolved && tg.casterId === m.monsterId)
        : undefined;
      const bossAttackAge = activeBossTelegraph
        ? ((now - activeBossTelegraph.startedAt) % 210)
        : null;
      const pose = computeActorPose({
        timeSec: t,
        phaseOffset: m.x * 1.3 + m.y * 0.7,
        isMoving: false,
        isFlying: false,
        facingLeft: self ? self.x < m.x : true,
        attackAgeMs: bossAttackAge,
        hitFlashRemainingMs: hitRemain,
      });

      const display = this.ensureDisplay(
        key,
        this.textures.rival,
        meta.spriteHeight,
        meta.name,
        nameStyleEnemy
      );

      // 玄霜剑魔 BOSS 接入多帧动作序列帧（蓄力红圈时切换挥剑/重斩帧）
      if (isBoss && this.textures.bossSheet) {
        const animState = resolveActorAnimState({
          isMoving: false,
          isFlying: false,
          attackAgeMs: bossAttackAge,
        });
        const frames = this.textures.bossSheet[animState];
        if (frames && frames.length > 0) {
          const frameIdx = pickAnimFrameIndex(animState, t, bossAttackAge, frames.length);
          const nextTex = frames[frameIdx];
          if (display.sprite.texture !== nextTex) {
            display.sprite.texture = nextTex;
          }
        }
      }

      const prevM = this.lastMonsterPos.get(key);
      let mYaw = prevM?.yaw ?? -Math.PI * 0.35;
      let mMoving = false;
      if (prevM) {
        const pMap = gridToMap(prevM.x, prevM.y, this.proj);
        const dm = Math.hypot(pos.mx - pMap.mx, pos.my - pMap.my);
        if (dm > 0.35) {
          mMoving = true;
          mYaw = mapVelocityToYaw(pos.mx - pMap.mx, pos.my - pMap.my, mYaw);
        }
      }
      if (!mMoving && self) {
        const sMap = gridToMap(self.x, self.y, this.proj);
        mYaw = mapVelocityToYaw(sMap.mx - pos.mx, sMap.my - pos.my, mYaw);
      }
      this.lastMonsterPos.set(key, { x: m.x, y: m.y, yaw: mYaw });

      this.renderSnapshots.push({
        key,
        theme: isBoss ? 'boss' : 'enemy',
        mx: pos.mx,
        my: pos.my,
        heightPx: meta.spriteHeight,
        flightLiftPx: 0,
        yaw: mYaw,
        action: activeBossTelegraph ? 'attack' : mMoving ? 'walk' : 'idle',
        attackProgress: activeBossTelegraph
          ? Math.min(1, ((now - activeBossTelegraph.startedAt) % 600) / 600)
          : 0,
        hitFlash: isFlashing,
      });

      display.root.x = pos.mx + (this.use3DActors ? 0 : pose.offsetX);
      display.root.y = pos.my;
      display.root.zIndex = pos.my;
      display.sprite.visible = !this.use3DActors;
      display.sprite.y = pose.offsetY;
      display.sprite.rotation = pose.rotation;
      const mRefH = this.textures.rival.height > 0 ? this.textures.rival.height : display.sprite.texture.height;
      const mBase = mRefH > 0 ? meta.spriteHeight / mRefH : 1;
      display.sprite.scale.set(
        (self && self.x < m.x ? -mBase : mBase) * pose.scaleXFactor,
        mBase * pose.scaleYFactor
      );
      display.sprite.tint = isFlashing ? 0xffb3b3 : 0xffffff;

      display.underFx.clear();
      display.underFx.ellipse(0, 2, 19, 8).fill({ color: 0x0b080a, alpha: 0.5 });
      display.underFx
        .ellipse(0, 2, isFocused ? 24 : 21, isFocused ? 10 : 9)
        .stroke({ color: meta.ringColor, width: isFocused ? 2 : 1.4, alpha: isFocused ? 0.85 : 0.5 });

      display.hpBar.clear();
      const bw = 54;
      const bh = 5;
      const by = -meta.spriteHeight - 4;
      const ratio = Math.max(0, Math.min(1, m.health / Math.max(1, m.maxHealth)));
      display.hpBar.rect(-bw / 2 - 1, by - 1, bw + 2, bh + 2).fill({ color: 0x100a0c, alpha: 0.88 });
      display.hpBar.rect(-bw / 2, by, bw * ratio, bh).fill({ color: 0xc92a2a, alpha: 0.95 });
      display.hpBar.rect(-bw / 2 - 1, by - 1, bw + 2, bh + 2).stroke({ color: 0xc9a05c, width: 1 });
      display.nameText.y = by - 4;
    }

    // 3. 巡逻 NPC 渲染
    for (const npc of npcs) {
      const key = `npc:${npc.id}`;
      aliveKeys.add(key);
      const pos = gridToMap(npc.x, npc.y, this.proj);
      const display = this.ensureDisplay(
        key,
        this.textures.npc.width > 0 ? this.textures.npc : this.textures.hero,
        this.npcHeight,
        npc.name,
        nameStyleNpc
      );
      const prevNpc = this.lastNpcPos.get(key);
      let npcYaw = prevNpc?.yaw ?? (npc.facingLeft ? -Math.PI * 0.5 : Math.PI * 0.5);
      let npcMoving = false;
      if (prevNpc) {
        const pMap = gridToMap(prevNpc.x, prevNpc.y, this.proj);
        const dn = Math.hypot(pos.mx - pMap.mx, pos.my - pMap.my);
        if (dn > 0.15) {
          npcMoving = true;
          npcYaw = mapVelocityToYaw(pos.mx - pMap.mx, pos.my - pMap.my, npcYaw);
        }
      }
      this.lastNpcPos.set(key, { x: npc.x, y: npc.y, yaw: npcYaw });

      this.renderSnapshots.push({
        key,
        theme: 'npc',
        mx: pos.mx,
        my: pos.my,
        heightPx: this.npcHeight,
        flightLiftPx: 0,
        yaw: npcYaw,
        action: npcMoving ? 'walk' : 'idle',
        attackProgress: 0,
        hitFlash: false,
      });

      display.root.x = pos.mx;
      display.root.y = pos.my;
      display.root.zIndex = pos.my;
      display.sprite.visible = !this.use3DActors;
      display.sprite.y = -Math.abs(Math.sin(t * 7)) * 1.8;
      const npcScale =
        display.sprite.texture.height > 0 ? this.npcHeight / display.sprite.texture.height : 1;
      display.sprite.scale.set(npc.facingLeft ? -npcScale : npcScale, npcScale);
      display.underFx.clear();
      display.underFx.ellipse(0, 2, 15, 6).fill({ color: 0x0a0d12, alpha: 0.38 });

      if (now < npc.quoteUntil && npc.lines.length > 0) {
        const text = npc.lines[npc.quoteIdx];
        if (display.bubbleText.text !== text) display.bubbleText.text = text;
        const tw = display.bubbleText.width + 14;
        const th = 21;
        const bx = -tw / 2;
        const by = -this.npcHeight - 36;
        display.bubbleBg.clear();
        display.bubbleBg
          .roundRect(bx, by, tw, th, 3)
          .fill({ color: 0x101318, alpha: 0.82 })
          .stroke({ color: 0xc9a566, width: 1, alpha: 0.55 });
        display.bubbleText.x = 0;
        display.bubbleText.y = by + th / 2;
        display.bubbleBg.visible = true;
        display.bubbleText.visible = true;
      } else {
        display.bubbleBg.visible = false;
        display.bubbleText.visible = false;
      }
    }

    // 4. 地面品质光柱掉落渲染
    this.lootFx.clear();
    for (const loot of groundLoot) {
      const pos = gridToMap(loot.x, loot.y, this.proj);
      const rarity = RARITY_META[loot.item.rarity];
      const pulse = 0.72 + Math.sin(t * 5.2 + loot.id) * 0.25;
      const beamH = loot.item.rarity === 'legendary' ? 120 : loot.item.rarity === 'epic' ? 92 : 66;
      this.lootFx
        .ellipse(pos.mx, pos.my, 16, 7)
        .fill({ color: rarity.hex, alpha: 0.28 * pulse })
        .stroke({ color: rarity.hex, width: 1.4, alpha: 0.85 });
      this.lootFx
        .rect(pos.mx - 4, pos.my - beamH, 8, beamH)
        .fill({ color: rarity.hex, alpha: 0.26 * pulse });
      this.lootFx
        .rect(pos.mx - 1.5, pos.my - beamH, 3, beamH)
        .fill({ color: 0xffffff, alpha: 0.65 * pulse });
    }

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
      .ellipse(0, 2, flightLift > 0 ? 14 : 18, flightLift > 0 ? 5 : 7)
      .fill({ color: 0x090e14, alpha: flightLift > 0 ? 0.26 : 0.45 });
    display.underFx
      .ellipse(0, 2, 21, 9)
      .stroke({ color: isLocal ? 0x62f2c8 : 0x74c7ff, width: 1.3, alpha: 0.5 });

    // 御剑穿云：脚下青绿流光巨剑 + 飘散仙气云尾（对标视频 2）
    if (isLocal && isFlying) {
      const swordY = -flightLift + 3;
      const dir = facingLeft ? -1 : 1;
      display.underFx
        .poly([-38 * dir, swordY + 3, 0, swordY - 5, 44 * dir, swordY, 0, swordY + 7])
        .fill({ color: 0x43f59b, alpha: 0.94 })
        .stroke({ color: 0xf4fffa, width: 1.6, alpha: 0.96 });
      for (let c = 0; c < 4; c++) {
        const cx = -dir * (16 + c * 14) + Math.sin(t * 7 + c) * 4;
        const cy = swordY + 7 + Math.cos(t * 6 + c) * 3;
        display.underFx.ellipse(cx, cy, 15 - c * 2, 6).fill({ color: 0xe8f3f7, alpha: 0.3 - c * 0.05 });
      }
    }

    if (isLocal && now < effects.levelUpUntil) {
      const remain = (effects.levelUpUntil - now) / 2300;
      const pulse = Math.sin(t * 14) * 0.15 + 0.85;
      display.underFx.rect(-22, -220, 44, 222).fill({ color: 0xffe07d, alpha: 0.22 * remain * pulse });
      display.underFx
        .ellipse(0, 0, 34 * (1.2 - remain * 0.3), 14 * (1.2 - remain * 0.3))
        .stroke({ color: 0xffe07d, width: 2.5, alpha: remain });
    }

    // 环身流光飞剑（对标视频 2：WebGL add 辉光叠加，4 道青金飞剑绕身旋飞）
    display.orbitFx.clear();
    const bladeCount = isLocal ? 4 : 2;
    for (let i = 0; i < bladeCount; i++) {
      const ang = t * 3.1 + (i * Math.PI * 2) / bladeCount;
      const ox = Math.cos(ang) * 34;
      const oy = -34 - flightLift + Math.sin(ang) * 13;
      const bladeAlpha = Math.sin(ang) > -0.2 ? 0.96 : 0.36;
      const dirX = -Math.sin(ang);
      const dirY = Math.cos(ang) * 0.36;
      const len = 13;
      const color = isLocal ? 0x66ff9e : 0x6ec4ff;
      // 外层辉光拖尾
      display.orbitFx
        .moveTo(ox - dirX * (len * 1.45), oy - dirY * (len * 1.45))
        .lineTo(ox + dirX * len, oy + dirY * len)
        .stroke({ color, width: 6.5, alpha: bladeAlpha * 0.32 });
      // 核心剑芒
      display.orbitFx
        .moveTo(ox - dirX * len, oy - dirY * len)
        .lineTo(ox + dirX * len, oy + dirY * len)
        .stroke({ color: 0xd6ffea, width: 2.2, alpha: bladeAlpha });
      display.orbitFx
        .circle(ox + dirX * len, oy + dirY * len, 2.5)
        .fill({ color: 0xffffff, alpha: bladeAlpha });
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
    if (tex.height > 0) sprite.scale.set(targetHeight / tex.height);
    const orbitFx = new Graphics();
    orbitFx.blendMode = 'add';
    const hpBar = new Graphics();
    const nameText = new Text({ text: label, style });
    nameText.anchor.set(0.5, 1);
    nameText.y = -targetHeight - 5;

    const bubbleBg = new Graphics();
    const bubbleText = new Text({ text: '', style: bubbleStyle });
    bubbleText.anchor.set(0.5, 0.5);
    bubbleBg.visible = false;
    bubbleText.visible = false;

    root.addChild(underFx, sprite, orbitFx, hpBar, nameText, bubbleBg, bubbleText);
    this.container.addChild(root);

    const created: ActorDisplay = { root, sprite, underFx, orbitFx, hpBar, nameText, bubbleBg, bubbleText };
    this.displays.set(key, created);
    return created;
  }
}
