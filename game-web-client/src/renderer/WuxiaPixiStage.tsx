import { useEffect, useRef } from 'react';
import {
  Application,
  Assets,
  ColorMatrixFilter,
  Container,
  Graphics,
  Sprite,
  Text,
  TextStyle,
  Texture,
} from 'pixi.js';
import { Direction, type DirectionCode } from '../protocol/protoMessages';
import { isTownWalkable } from '../state/useGameClient';
import type { MonsterEntity, PlayerEntity, VisualEffectsState } from '../state/gameTypes';

export type WeatherMode = 'snow' | 'clearing';

interface WuxiaPixiStageProps {
  localPlayerId: string;
  players: Record<string, PlayerEntity>;
  monsters: Record<string, MonsterEntity>;
  weather: WeatherMode;
  effectsRef: React.MutableRefObject<VisualEffectsState>;
  onWalkToGrid: (gx: number, gy: number, showRipple?: boolean) => void;
  onQuickAttack: () => void;
}

interface VisualActor {
  x: number;
  y: number;
  facingLeft: boolean;
  lastFootprintAt: number;
}

interface FootprintMark {
  wx: number;
  wy: number;
  createdAt: number;
}

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  vy: number;
  vx: number;
  driftPhase: number;
  alpha: number;
}

interface NpcWalker {
  id: string;
  name: string;
  waypoints: Array<{ x: number; y: number }>;
  speed: number;
  lines: string[];
  x: number;
  y: number;
  targetIdx: number;
  facingLeft: boolean;
  quoteIdx: number;
  nextQuoteAt: number;
  quoteUntil: number;
}

const ISO_STEP_X = 76;
const ISO_STEP_Y = 42;
const ORIGIN_U = 0.47;
const ORIGIN_V = 0.56;

function directionToIsoAngle(dir: DirectionCode): number {
  switch (dir) {
    case Direction.RIGHT:
      return Math.atan2(-ISO_STEP_Y, ISO_STEP_X);
    case Direction.LEFT:
      return Math.atan2(ISO_STEP_Y, -ISO_STEP_X);
    case Direction.UP:
      return Math.atan2(-ISO_STEP_Y, -ISO_STEP_X);
    case Direction.DOWN:
      return Math.atan2(ISO_STEP_Y, ISO_STEP_X);
    default:
      return Math.atan2(-ISO_STEP_Y, ISO_STEP_X);
  }
}

export function WuxiaPixiStage({
  localPlayerId,
  players,
  monsters,
  weather,
  effectsRef,
  onWalkToGrid,
  onQuickAttack,
}: WuxiaPixiStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playersRef = useRef(players);
  const monstersRef = useRef(monsters);
  const localIdRef = useRef(localPlayerId);
  const weatherRef = useRef(weather);
  const onWalkRef = useRef(onWalkToGrid);
  const onQuickAttackRef = useRef(onQuickAttack);

  playersRef.current = players;
  monstersRef.current = monsters;
  localIdRef.current = localPlayerId;
  weatherRef.current = weather;
  onWalkRef.current = onWalkToGrid;
  onQuickAttackRef.current = onQuickAttack;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let destroyed = false;
    const app = new Application();

    const init = async () => {
      await app.init({
        resizeTo: host,
        backgroundColor: 0x0c0f14,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
      });

      if (destroyed) {
        app.destroy(true);
        return;
      }

      host.innerHTML = '';
      host.appendChild(app.canvas);

      const loadSafe = async (url: string): Promise<Texture> => {
        try {
          return await Assets.load<Texture>(url);
        } catch {
          return Texture.EMPTY;
        }
      };

      const [townTex, heroTex, allyTex, rivalTex, npcTex] = await Promise.all([
        loadSafe('/assets/wuxia/town-snow.jpg'),
        loadSafe('/assets/wuxia/hero-swordsman.png'),
        loadSafe('/assets/wuxia/ally-cultivator.png'),
        loadSafe('/assets/wuxia/rival-blademaster.png'),
        loadSafe('/assets/wuxia/npc-scholar.png'),
      ]);

      if (destroyed) {
        app.destroy(true);
        return;
      }

      const worldRoot = new Container();
      app.stage.addChild(worldRoot);

      const weatherFilter = new ColorMatrixFilter();
      worldRoot.filters = [weatherFilter];

      const mapSprite = new Sprite(townTex);
      const baseMapW = Math.max(1920, townTex.width * 1.45);
      const baseMapH = townTex.width > 0 ? baseMapW * (townTex.height / townTex.width) : 1080;
      mapSprite.width = baseMapW;
      mapSprite.height = baseMapH;
      worldRoot.addChild(mapSprite);

      const gridToMap = (wx: number, wy: number) => ({
        mx: baseMapW * ORIGIN_U + (wx - wy) * ISO_STEP_X,
        my: baseMapH * ORIGIN_V - (wx + wy) * ISO_STEP_Y,
      });

      const screenToGrid = (clientX: number, clientY: number) => {
        const rect = app.canvas.getBoundingClientRect();
        const sx = clientX - rect.left;
        const sy = clientY - rect.top;
        const mx = sx - worldRoot.x;
        const my = sy - worldRoot.y;
        const dx = (mx - baseMapW * ORIGIN_U) / ISO_STEP_X;
        const dy = (baseMapH * ORIGIN_V - my) / ISO_STEP_Y;
        const gx = Math.round((dx + dy) * 0.5);
        const gy = Math.round((dy - dx) * 0.5);
        return { gx, gy };
      };

      const groundFx = new Graphics();
      worldRoot.addChild(groundFx);

      const afterimageLayer = new Container();
      worldRoot.addChild(afterimageLayer);

      const entityLayer = new Container();
      entityLayer.sortableChildren = true;
      worldRoot.addChild(entityLayer);

      const combatFx = new Graphics();
      worldRoot.addChild(combatFx);

      const floatTextLayer = new Container();
      worldRoot.addChild(floatTextLayer);

      const screenFx = new Graphics();
      app.stage.addChild(screenFx);

      // 鼠标左键点击/按住拖动自由走动 + 右键快捷出剑
      let pointerDown = false;
      let lastDragGridKey = '';
      let hoverGrid: { gx: number; gy: number } | null = null;

      const onPointerDown = (ev: PointerEvent) => {
        if (ev.button === 2) {
          onQuickAttackRef.current();
          return;
        }
        if (ev.button !== 0) return;
        pointerDown = true;
        const { gx, gy } = screenToGrid(ev.clientX, ev.clientY);
        lastDragGridKey = `${gx},${gy}`;
        onWalkRef.current(gx, gy, true);
      };

      const onPointerMove = (ev: PointerEvent) => {
        const { gx, gy } = screenToGrid(ev.clientX, ev.clientY);
        hoverGrid = { gx, gy };
        if (!pointerDown) return;
        const key = `${gx},${gy}`;
        if (key !== lastDragGridKey) {
          lastDragGridKey = key;
          onWalkRef.current(gx, gy, false);
        }
      };

      const onPointerUp = () => {
        pointerDown = false;
        lastDragGridKey = '';
      };

      const onContextMenu = (ev: MouseEvent) => ev.preventDefault();

      app.canvas.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      app.canvas.addEventListener('contextmenu', onContextMenu);

      const snowflakes: Snowflake[] = Array.from({ length: 145 }, () => ({
        x: Math.random() * 1920,
        y: Math.random() * 1080,
        radius: 1.1 + Math.random() * 2.4,
        vy: 34 + Math.random() * 68,
        vx: -18 - Math.random() * 24,
        driftPhase: Math.random() * Math.PI * 2,
        alpha: 0.35 + Math.random() * 0.55,
      }));

      const npcs: NpcWalker[] = [
        {
          id: 'npc-scholar',
          name: '青衫书生',
          waypoints: [
            { x: -1.1, y: 1.2 },
            { x: -0.2, y: 2.3 },
            { x: 0.5, y: 1.8 },
            { x: -0.6, y: 0.7 },
          ],
          speed: 0.42,
          lines: [
            '雨歇雪至，一城青瓦渐渐白了头。',
            '踏雪过桥时，桥下溪水尚有余温。',
            '雪从檐上慢慢化开，倒是个温酒的好时辰。',
          ],
          x: -1.1,
          y: 1.2,
          targetIdx: 1,
          facingLeft: false,
          quoteIdx: 0,
          nextQuoteAt: performance.now() + 1800,
          quoteUntil: performance.now() + 6200,
        },
        {
          id: 'npc-merchant',
          name: '酒楼掌柜',
          waypoints: [
            { x: 2.3, y: -0.4 },
            { x: 2.8, y: 0.3 },
            { x: 1.9, y: -0.9 },
          ],
          speed: 0.3,
          lines: [
            '客官小心，东街与桥北来了几位赤煞恶客！',
            '按 2 施展万剑归宗，三丈内皆可御剑伤敌！',
            '左键点地即可踏雪漫游，按 4 还能御剑凌空。',
          ],
          x: 2.3,
          y: -0.4,
          targetIdx: 1,
          facingLeft: true,
          quoteIdx: 0,
          nextQuoteAt: performance.now() + 4200,
          quoteUntil: performance.now() + 8600,
        },
      ];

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

      const actorDisplays = new Map<string, ActorDisplay>();
      const visualPlayers: Record<string, VisualActor> = {};
      const footprints: FootprintMark[] = [];
      const activeFloatTexts = new Map<number, Text>();
      const activeAfterimages = new Map<number, Sprite>();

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

      const ensureActorDisplay = (
        key: string,
        tex: Texture,
        targetHeight: number,
        label: string,
        style: TextStyle
      ): ActorDisplay => {
        const existing = actorDisplays.get(key);
        if (existing) {
          if (existing.nameText.text !== label) existing.nameText.text = label;
          return existing;
        }
        const root = new Container();
        const underFx = new Graphics();
        const sprite = new Sprite(tex);
        sprite.anchor.set(0.5, 0.94);
        if (tex.height > 0) {
          const scale = targetHeight / tex.height;
          sprite.scale.set(scale);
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
        entityLayer.addChild(root);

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
        actorDisplays.set(key, created);
        return created;
      };

      const cam = { x: baseMapW * ORIGIN_U, y: baseMapH * ORIGIN_V };
      let snowFactor = weatherRef.current === 'snow' ? 1 : 0;

      app.ticker.add((ticker) => {
        const dt = Math.min(0.05, ticker.deltaMS / 1000);
        const now = performance.now();
        const t = now / 1000;
        const vw = app.screen.width;
        const vh = app.screen.height;

        const targetSnow = weatherRef.current === 'snow' ? 1 : 0;
        snowFactor += (targetSnow - snowFactor) * Math.min(1, dt * 1.4);

        weatherFilter.reset();
        const warm = 1 - snowFactor;
        weatherFilter.matrix = [
          0.92 + warm * 0.16, 0.02 * warm, 0, 0, warm * 0.03,
          0.01 * warm, 0.96 + warm * 0.08, 0, 0, warm * 0.015,
          0, 0.02 * snowFactor, 1.03 - warm * 0.14, 0, snowFactor * 0.025,
          0, 0, 0, 1, 0,
        ];

        const currentPlayers = playersRef.current;
        const currentMonsters = monstersRef.current;
        const localId = localIdRef.current;
        const effects = effectsRef.current;
        const isFlying = now < effects.flySwordUntil;

        const aliveKeys = new Set<string>();
        for (const p of Object.values(currentPlayers)) {
          const key = `player:${p.playerId}`;
          aliveKeys.add(key);
          let vp = visualPlayers[p.playerId];
          if (!vp) {
            vp = {
              x: p.x,
              y: p.y,
              facingLeft: p.facing === Direction.LEFT,
              lastFootprintAt: now,
            };
            visualPlayers[p.playerId] = vp;
          } else {
            const prevX = vp.x;
            const prevY = vp.y;
            const blend = 1 - Math.exp(-(isFlying && p.playerId === localId ? 17 : 13) * dt);
            vp.x += (p.x - vp.x) * blend;
            vp.y += (p.y - vp.y) * blend;
            if (p.facing === Direction.LEFT || p.facing === Direction.UP) vp.facingLeft = true;
            else if (p.facing === Direction.RIGHT || p.facing === Direction.DOWN) vp.facingLeft = false;

            if (
              !(isFlying && p.playerId === localId) &&
              Math.hypot(vp.x - prevX, vp.y - prevY) > 0.018 &&
              now - vp.lastFootprintAt > 150 &&
              snowFactor > 0.15
            ) {
              vp.lastFootprintAt = now;
              footprints.push({ wx: vp.x, wy: vp.y, createdAt: now });
            }
          }

          const isLocal = p.playerId === localId;
          const pos = gridToMap(vp.x, vp.y);
          const moving = Math.hypot(p.x - vp.x, p.y - vp.y) > 0.03;
          const flightLift = isLocal && isFlying ? 28 + Math.sin(t * 5.2) * 5 : 0;
          const bob =
            flightLift > 0
              ? flightLift
              : moving
                ? Math.abs(Math.sin(t * 16)) * 6
                : Math.sin(t * 2.8 + (isLocal ? 0 : 1.5)) * 1.8;

          const display = ensureActorDisplay(
            key,
            isLocal ? heroTex : allyTex.width > 0 ? allyTex : heroTex,
            116,
            isLocal ? `★ ${p.playerId}` : p.playerId,
            isLocal ? nameStyleSelf : nameStyleAlly
          );

          display.root.x = pos.mx;
          display.root.y = pos.my;
          display.root.zIndex = pos.my + (flightLift > 0 ? 40 : 0);
          display.sprite.y = -bob;
          const baseScale = display.sprite.texture.height > 0 ? 116 / display.sprite.texture.height : 1;
          display.sprite.scale.set(vp.facingLeft ? -baseScale : baseScale, baseScale);

          display.underFx.clear();
          display.underFx
            .ellipse(0, 2, flightLift > 0 ? 18 : 24, flightLift > 0 ? 7 : 10)
            .fill({ color: 0x090e14, alpha: flightLift > 0 ? 0.3 : 0.45 });
          display.underFx
            .ellipse(0, 2, 28, 12)
            .stroke({ color: isLocal ? 0x62f2c8 : 0x74c7ff, width: 1.6, alpha: 0.55 });

          // 御剑凌空：脚下青绿流光巨剑 + 飘散云雾（致敬视频 2）
          if (isLocal && isFlying) {
            const swordY = -flightLift + 4;
            const dir = vp.facingLeft ? -1 : 1;
            display.underFx
              .poly([
                -42 * dir, swordY + 4,
                0, swordY - 5,
                48 * dir, swordY,
                0, swordY + 8,
              ])
              .fill({ color: 0x38e59d, alpha: 0.9 })
              .stroke({ color: 0xe6fff5, width: 1.5, alpha: 0.95 });
            // 云雾拖尾
            for (let c = 0; c < 4; c++) {
              const cx = -dir * (18 + c * 16) + Math.sin(t * 7 + c) * 5;
              const cy = swordY + 8 + Math.cos(t * 6 + c) * 3;
              display.underFx
                .ellipse(cx, cy, 18 - c * 2, 7)
                .fill({ color: 0xe8f3f7, alpha: 0.28 - c * 0.05 });
            }
          }

          // 境界突破冲天鎏金光柱
          if (isLocal && now < effects.levelUpUntil) {
            const remain = (effects.levelUpUntil - now) / 2300;
            const pulse = Math.sin(t * 14) * 0.15 + 0.85;
            display.underFx
              .rect(-28, -280, 56, 282)
              .fill({ color: 0xffe07d, alpha: 0.22 * remain * pulse });
            display.underFx
              .ellipse(0, 0, 44 * (1.2 - remain * 0.3), 18 * (1.2 - remain * 0.3))
              .stroke({ color: 0xffe07d, width: 3, alpha: remain });
          }

          // 环身流光飞剑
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
            display.orbitFx
              .circle(ox + dirX * len, oy + dirY * len, 2.4)
              .fill({ color: 0xffffff, alpha: bladeAlpha });
          }
        }

        for (const pid of Object.keys(visualPlayers)) {
          if (!currentPlayers[pid]) delete visualPlayers[pid];
        }

        // 渲染怪物/敌手
        for (const m of Object.values(currentMonsters)) {
          const key = `monster:${m.monsterId}`;
          aliveKeys.add(key);
          const pos = gridToMap(m.x, m.y);
          const flashUntil = effects.hitFlashByMonster[m.monsterId] ?? 0;
          const isFlashing = now < flashUntil;
          const jitter = isFlashing ? Math.sin(now * 0.14) * 5 : 0;
          const breath = Math.sin(t * 2.4 + 0.9) * 1.8;

          const title =
            m.monsterId === 'monster-002'
              ? '玄铁重刀客'
              : m.monsterId === 'monster-003'
                ? '桥北孤煞'
                : '赤煞刀客';

          const display = ensureActorDisplay(
            key,
            rivalTex,
            122,
            `${title} (${m.health}/${m.maxHealth})`,
            nameStyleEnemy
          );
          display.root.x = pos.mx + jitter;
          display.root.y = pos.my;
          display.root.zIndex = pos.my;
          display.sprite.y = -breath;
          display.sprite.tint = isFlashing ? 0xffc8c8 : 0xffffff;

          display.underFx.clear();
          display.underFx.ellipse(0, 3, 27, 11).fill({ color: 0x0b080a, alpha: 0.5 });
          display.underFx.ellipse(0, 3, 30, 13).stroke({ color: 0xd9383a, width: 1.8, alpha: 0.6 });

          display.hpBar.clear();
          const bw = 72;
          const bh = 6;
          const by = -126;
          const ratio = Math.max(0, Math.min(1, m.health / Math.max(1, m.maxHealth)));
          display.hpBar.rect(-bw / 2 - 1, by - 1, bw + 2, bh + 2).fill({ color: 0x100a0c, alpha: 0.88 });
          display.hpBar.rect(-bw / 2, by, bw * ratio, bh).fill({ color: 0xc92a2a, alpha: 0.95 });
          display.hpBar.rect(-bw / 2 - 1, by - 1, bw + 2, bh + 2).stroke({ color: 0xc9a05c, width: 1 });
          display.nameText.y = by - 5;
        }

        // 巡逻 NPC
        for (const npc of npcs) {
          const key = `npc:${npc.id}`;
          aliveKeys.add(key);
          const target = npc.waypoints[npc.targetIdx];
          const dx = target.x - npc.x;
          const dy = target.y - npc.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 0.05) {
            npc.targetIdx = (npc.targetIdx + 1) % npc.waypoints.length;
          } else {
            const step = Math.min(dist, npc.speed * dt);
            npc.x += (dx / dist) * step;
            npc.y += (dy / dist) * step;
            npc.facingLeft = dx - dy < 0;
          }

          if (now >= npc.nextQuoteAt) {
            npc.quoteIdx = (npc.quoteIdx + 1) % npc.lines.length;
            npc.quoteUntil = now + 4600;
            npc.nextQuoteAt = now + 7800 + Math.random() * 2600;
          }

          const pos = gridToMap(npc.x, npc.y);
          const display = ensureActorDisplay(
            key,
            npcTex.width > 0 ? npcTex : heroTex,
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

          if (now < npc.quoteUntil) {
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

        for (const [k, disp] of actorDisplays.entries()) {
          if (!aliveKeys.has(k)) {
            entityLayer.removeChild(disp.root);
            disp.root.destroy({ children: true });
            actorDisplays.delete(k);
          }
        }

        // 地面特效：鼠标悬停菱形框 + 点击涟漪 + 雪地脚印 + 河道水波
        groundFx.clear();
        if (hoverGrid && isTownWalkable(hoverGrid.gx, hoverGrid.gy)) {
          const hp = gridToMap(hoverGrid.gx, hoverGrid.gy);
          groundFx
            .poly([
              hp.mx, hp.my - ISO_STEP_Y * 0.55,
              hp.mx + ISO_STEP_X * 0.55, hp.my,
              hp.mx, hp.my + ISO_STEP_Y * 0.55,
              hp.mx - ISO_STEP_X * 0.55, hp.my,
            ])
            .stroke({ color: 0x62f2c8, width: 1.2, alpha: 0.32 });
        }

        effects.clickRipples = effects.clickRipples.filter((r) => now - r.startedAt < r.durationMs);
        for (const r of effects.clickRipples) {
          const p = (now - r.startedAt) / r.durationMs;
          const pos = gridToMap(r.wx, r.wy);
          groundFx
            .ellipse(pos.mx, pos.my, 12 + p * 28, 6 + p * 14)
            .stroke({ color: 0x7fffe0, width: 2 * (1 - p * 0.5), alpha: (1 - p) * 0.85 });
        }

        for (let i = footprints.length - 1; i >= 0; i--) {
          const fp = footprints[i];
          const age = now - fp.createdAt;
          if (age > 7500) {
            footprints.splice(i, 1);
            continue;
          }
          const alpha = (1 - age / 7500) * 0.34 * snowFactor;
          const pos = gridToMap(fp.wx, fp.wy);
          groundFx.ellipse(pos.mx - 5, pos.my + 1, 5, 2.5).fill({ color: 0x3b4d5c, alpha });
          groundFx.ellipse(pos.mx + 5, pos.my + 4, 5, 2.5).fill({ color: 0x3b4d5c, alpha });
        }

        for (let i = 0; i < 8; i++) {
          const wave = Math.sin(t * 2.1 + i * 1.15);
          const rx = baseMapW * (0.14 + i * 0.055) + wave * 6;
          const ry = baseMapH * (0.64 - i * 0.042);
          groundFx
            .moveTo(rx - 14, ry + 7)
            .lineTo(rx + 14, ry - 7)
            .stroke({ color: 0xc9e8ea, width: 1.5, alpha: 0.14 + Math.abs(wave) * 0.12 });
        }

        // 踏雪无痕轻功残影
        const keptAfterIds = new Set<number>();
        effects.afterimages = effects.afterimages.filter((a) => now - a.startedAt < a.durationMs);
        for (const a of effects.afterimages) {
          if (now < a.startedAt) continue;
          keptAfterIds.add(a.id);
          let sp = activeAfterimages.get(a.id);
          if (!sp) {
            sp = new Sprite(heroTex);
            sp.anchor.set(0.5, 0.94);
            const baseScale = heroTex.height > 0 ? 116 / heroTex.height : 1;
            sp.scale.set(a.facingLeft ? -baseScale : baseScale, baseScale);
            sp.tint = 0x62f2c8;
            const pos = gridToMap(a.wx, a.wy);
            sp.x = pos.mx;
            sp.y = pos.my;
            afterimageLayer.addChild(sp);
            activeAfterimages.set(a.id, sp);
          }
          const progress = (now - a.startedAt) / a.durationMs;
          sp.alpha = (1 - progress) * 0.55;
        }
        for (const [id, sp] of activeAfterimages.entries()) {
          if (!keptAfterIds.has(id)) {
            afterimageLayer.removeChild(sp);
            sp.destroy();
            activeAfterimages.delete(id);
          }
        }

        // 战斗特效：月牙剑气 + 万剑归宗飞剑齐射 + 剑芒粒子
        combatFx.clear();
        effects.slashes = effects.slashes.filter((s) => now - s.startedAt < s.durationMs);
        for (const s of effects.slashes) {
          const progress = (now - s.startedAt) / s.durationMs;
          const pos = gridToMap(s.x, s.y);
          const angle = directionToIsoAngle(s.direction);
          const cx = pos.mx + Math.cos(angle) * (34 + progress * 38);
          const cy = pos.my - 46 + Math.sin(angle) * (34 + progress * 38);
          const r = 42 + progress * 22;
          const alpha = 1 - progress;
          combatFx
            .arc(cx, cy, r, angle - 1.05 + progress * 0.35, angle + 1.05)
            .stroke({ color: 0x62f2c8, width: 10 * (1 - progress * 0.55), alpha: alpha * 0.9 });
          combatFx
            .arc(cx, cy, r - 3, angle - 0.8 + progress * 0.25, angle + 0.8)
            .stroke({ color: 0xfff3c4, width: 3.5 * (1 - progress * 0.4), alpha });
        }

        effects.projectiles = effects.projectiles.filter((pr) => now - pr.startedAt < pr.durationMs);
        for (const pr of effects.projectiles) {
          if (now < pr.startedAt) continue;
          const p = Math.min(1, (now - pr.startedAt) / pr.durationMs);
          const sPos = gridToMap(pr.startX, pr.startY);
          const tPos = gridToMap(pr.targetX, pr.targetY);
          const curX = sPos.mx + (tPos.mx - sPos.mx) * p;
          const curY = sPos.my - 52 + (tPos.my - sPos.my) * p - Math.sin(p * Math.PI) * (32 + pr.arcOffset);
          const ang = Math.atan2(tPos.my - sPos.my, tPos.mx - sPos.mx);
          const dx = Math.cos(ang) * 24;
          const dy = Math.sin(ang) * 24;
          combatFx
            .moveTo(curX - dx, curY - dy)
            .lineTo(curX + dx, curY + dy)
            .stroke({ color: 0x5af7c6, width: 4, alpha: 1 - p * 0.25 });
          combatFx
            .circle(curX + dx, curY + dy, 3.2)
            .fill({ color: 0xffffff, alpha: 1 - p * 0.2 });
        }

        effects.sparks = effects.sparks.filter((sp) => now - sp.startedAt < sp.durationMs);
        for (const sp of effects.sparks) {
          const progress = (now - sp.startedAt) / sp.durationMs;
          const pos = gridToMap(sp.x + sp.vx * progress * 0.38, sp.y + sp.vy * progress * 0.38);
          combatFx
            .circle(pos.mx, pos.my - 44, sp.size * (1 - progress * 0.4))
            .fill({ color: 0x8ef5d4, alpha: 1 - progress });
        }

        // 飘字
        const keptFloatIds = new Set<number>();
        effects.floatingTexts = effects.floatingTexts.filter((ft) => now - ft.startedAt < ft.durationMs);
        for (const ft of effects.floatingTexts) {
          keptFloatIds.add(ft.id);
          let label = activeFloatTexts.get(ft.id);
          if (!label) {
            label = new Text({
              text: ft.text,
              style: new TextStyle({
                fontFamily: 'Georgia, "Songti SC", "Microsoft YaHei", serif',
                fontSize: Math.round(22 * ft.scale),
                fontWeight: '700',
                fill: ft.color,
                stroke: { color: '#0d0907', width: 4 },
              }),
            });
            label.anchor.set(0.5, 0.5);
            floatTextLayer.addChild(label);
            activeFloatTexts.set(ft.id, label);
          }
          const progress = (now - ft.startedAt) / ft.durationMs;
          const pos = gridToMap(ft.x, ft.y);
          label.x = pos.mx;
          label.y = pos.my - 95 - progress * 58;
          label.alpha = progress < 0.7 ? 1 : Math.max(0, 1 - (progress - 0.7) / 0.3);
        }
        for (const [id, node] of activeFloatTexts.entries()) {
          if (!keptFloatIds.has(id)) {
            floatTextLayer.removeChild(node);
            node.destroy();
            activeFloatTexts.delete(id);
          }
        }

        // 相机平滑跟随
        const localVisual = localId ? visualPlayers[localId] : undefined;
        if (localVisual) {
          const target = gridToMap(localVisual.x, localVisual.y);
          const camBlend = 1 - Math.exp(-6.5 * dt);
          cam.x += (target.mx - cam.x) * camBlend;
          cam.y += (target.my - cam.y) * camBlend;
        }

        let shakeX = 0;
        let shakeY = 0;
        if (now < effects.shakeUntil) {
          const remain = Math.min(1, (effects.shakeUntil - now) / 220);
          const mag = effects.shakeIntensity * remain;
          shakeX = (Math.random() - 0.5) * 2 * mag;
          shakeY = (Math.random() - 0.5) * 2 * mag;
        } else {
          effects.shakeIntensity = 0;
        }

        const minCamX = vw * 0.5;
        const maxCamX = Math.max(minCamX, baseMapW - vw * 0.5);
        const minCamY = vh * 0.5;
        const maxCamY = Math.max(minCamY, baseMapH - vh * 0.5);
        const clampedX = Math.max(minCamX, Math.min(maxCamX, cam.x));
        const clampedY = Math.max(minCamY, Math.min(maxCamY, cam.y));

        worldRoot.x = Math.round(vw * 0.5 - clampedX + shakeX);
        worldRoot.y = Math.round(vh * 0.5 - clampedY + shakeY);

        // 屏幕空间天气
        screenFx.clear();
        if (snowFactor > 0.04) {
          for (const flake of snowflakes) {
            flake.y += flake.vy * dt * (0.4 + 0.6 * snowFactor);
            flake.x += (flake.vx + Math.sin(t * 1.4 + flake.driftPhase) * 14) * dt;
            if (flake.y > vh + 10) {
              flake.y = -10;
              flake.x = Math.random() * (vw + 140);
            }
            if (flake.x < -10) flake.x = vw + 10;
            screenFx
              .circle(flake.x, flake.y, flake.radius)
              .fill({ color: 0xf4f8ff, alpha: flake.alpha * snowFactor });
          }
        }
        if (warm > 0.05) {
          screenFx
            .poly([vw * 0.62, 0, vw, 0, vw * 0.72, vh, vw * 0.34, vh])
            .fill({ color: 0xffe4a8, alpha: warm * 0.06 });
        }
        screenFx.rect(0, 0, vw, 34).fill({ color: 0x0a0d12, alpha: 0.36 });
        screenFx.rect(0, vh - 46, vw, 46).fill({ color: 0x0a0d12, alpha: 0.52 });
      });

      return () => {
        app.canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        app.canvas.removeEventListener('contextmenu', onContextMenu);
      };
    };

    let cleanupListeners: (() => void) | undefined;
    void init().then((fn) => {
      cleanupListeners = fn;
    });

    return () => {
      destroyed = true;
      cleanupListeners?.();
      try {
        app.destroy(true);
      } catch {
        // 忽略未完成初始化时的销毁异常
      }
    };
  }, [effectsRef]);

  return <div ref={hostRef} className="pixi-stage-host" />;
}
