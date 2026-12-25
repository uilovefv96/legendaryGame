import { useEffect, useRef } from 'react';
import { Application, Assets, Container, Sprite, Texture } from 'pixi.js';
import { getZoneConfig, ZONES_CONFIG, type NpcConfig } from '../data/gameData';
import type {
  GroundLootItem,
  MonsterEntity,
  PlayerEntity,
  VisualEffectsState,
} from '../state/gameTypes';
import { CloudParallaxLayer } from './cloudLayer';
import { EntityLayer } from './entityLayer';
import { GameFeelController } from './feel';
import { createIsoProjection, gridToMap, mapToGrid } from './isoMath';
import { NpcPatrolSystem } from './npcLayer';
import { bakeActorSpriteSheet } from './spriteSheetBaker';
import { ThreeActorLayer, type ThreeActorFrame } from './three/ThreeActorLayer';
import { WuxiaVfxLayer } from './vfxPool';
import { WeatherLayer, type WeatherMode } from './weatherLayer';

export type { WeatherMode } from './weatherLayer';

interface WuxiaPixiStageProps {
  zoneId: string;
  localPlayerId: string;
  players: Record<string, PlayerEntity>;
  monsters: Record<string, MonsterEntity>;
  groundLoot: GroundLootItem[];
  weather: WeatherMode;
  effectsRef: React.MutableRefObject<VisualEffectsState>;
  onWalkToGrid: (gx: number, gy: number, showRipple?: boolean) => void;
  onQuickAttack: () => void;
  onPickupLoot: (lootId: number) => void;
  onSelectNpc: (npc: NpcConfig) => void;
}

/**
 * 武侠 2.5D PixiJS 舞台薄容器组件。
 * 负责挂载 Pixi Application、三区专属地图热切换、鼠标滚轮缩放、拾取/NPC 交互与渲染子层编排。
 */
export function WuxiaPixiStage({
  zoneId,
  localPlayerId,
  players,
  monsters,
  groundLoot,
  weather,
  effectsRef,
  onWalkToGrid,
  onQuickAttack,
  onPickupLoot,
  onSelectNpc,
}: WuxiaPixiStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const zoneIdRef = useRef(zoneId);
  const playersRef = useRef(players);
  const monstersRef = useRef(monsters);
  const lootRef = useRef(groundLoot);
  const localIdRef = useRef(localPlayerId);
  const weatherRef = useRef(weather);
  const onWalkRef = useRef(onWalkToGrid);
  const onQuickAttackRef = useRef(onQuickAttack);
  const onPickupLootRef = useRef(onPickupLoot);
  const onSelectNpcRef = useRef(onSelectNpc);

  zoneIdRef.current = zoneId;
  playersRef.current = players;
  monstersRef.current = monsters;
  lootRef.current = groundLoot;
  localIdRef.current = localPlayerId;
  weatherRef.current = weather;
  onWalkRef.current = onWalkToGrid;
  onQuickAttackRef.current = onQuickAttack;
  onPickupLootRef.current = onPickupLoot;
  onSelectNpcRef.current = onSelectNpc;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let destroyed = false;
    let vfxLayer: WuxiaVfxLayer | null = null;
    let threeLayer: ThreeActorLayer | null = null;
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
      host.style.position = 'relative';
      host.appendChild(app.canvas);
      threeLayer = new ThreeActorLayer(host);

      const loadSafe = async (url: string): Promise<Texture> => {
        try {
          return await Assets.load<Texture>(url);
        } catch {
          return Texture.EMPTY;
        }
      };

      const [zoneTexturesEntries, cloudTex, heroTex, allyTex, rivalTex, npcTex] = await Promise.all([
        Promise.all(
          ZONES_CONFIG.map(async (z) => [z.id, await loadSafe(z.mapAsset)] as const)
        ),
        loadSafe('/assets/wuxia/vfx/cloud-mist.jpg'),
        loadSafe('/assets/wuxia/characters/hero-swordsman.png'),
        loadSafe('/assets/wuxia/characters/ally-cultivator.png'),
        loadSafe('/assets/wuxia/characters/rival-blademaster.png'),
        loadSafe('/assets/wuxia/characters/npc-scholar.png'),
      ]);

      if (destroyed) {
        app.destroy(true);
        return;
      }

      const mapTexturesByZone = new Map<string, Texture>(zoneTexturesEntries);
      const initialZone = getZoneConfig(zoneIdRef.current);
      const initialTex = mapTexturesByZone.get(initialZone.id) ?? Texture.EMPTY;

      const worldRoot = new Container();
      app.stage.addChild(worldRoot);

      const mapSprite = new Sprite(initialTex);
      const baseMapW = Math.max(2400, initialTex.width * 1.7);
      const baseMapH = initialTex.width > 0 ? baseMapW * (initialTex.height / initialTex.width) : 1350;
      mapSprite.width = baseMapW;
      mapSprite.height = baseMapH;
      worldRoot.addChild(mapSprite);

      const proj = createIsoProjection(baseMapW, baseMapH);
      const heroSheet = bakeActorSpriteSheet(heroTex, 'hero');
      const bossSheet = bakeActorSpriteSheet(rivalTex, 'boss');
      const entityLayer = new EntityLayer(
        worldRoot,
        { hero: heroTex, ally: allyTex, rival: rivalTex, npc: npcTex, heroSheet, bossSheet },
        proj
      );
      vfxLayer = new WuxiaVfxLayer(worldRoot, entityLayer.container, heroTex, proj);
      const npcSystem = new NpcPatrolSystem(performance.now());
      const weatherLayer = new WeatherLayer(
        app.stage,
        worldRoot,
        baseMapW,
        baseMapH,
        weatherRef.current,
        initialZone
      );
      const cloudLayer = new CloudParallaxLayer(app.stage, cloudTex);
      const feel = new GameFeelController();
      let appliedZoneId = initialZone.id;

      let userZoom = 1.0;
      let currentZoom = 1.0;

      const clientToMap = (clientX: number, clientY: number) => {
        const rect = app.canvas.getBoundingClientRect();
        const scale = worldRoot.scale.x || 1;
        return {
          mx: (clientX - rect.left - worldRoot.x) / scale,
          my: (clientY - rect.top - worldRoot.y) / scale,
        };
      };

      const screenToGrid = (clientX: number, clientY: number) => {
        const { mx, my } = clientToMap(clientX, clientY);
        return mapToGrid(mx, my, proj);
      };

      let pointerDown = false;
      let lastDragGridKey = '';
      let hoverGrid: { gx: number; gy: number } | null = null;
      let latestNpcs = npcSystem.update(0, performance.now());

      const onPointerDown = (ev: PointerEvent) => {
        if (ev.button === 2) {
          onQuickAttackRef.current();
          return;
        }
        if (ev.button !== 0) return;

        const { mx, my } = clientToMap(ev.clientX, ev.clientY);

        // 优先检测是否点击地面光柱掉落物
        for (const loot of lootRef.current) {
          const lp = gridToMap(loot.x, loot.y, proj);
          if (Math.hypot(mx - lp.mx, my - (lp.my - 26)) < 36) {
            onPickupLootRef.current(loot.id);
            return;
          }
        }

        // 其次检测是否点击城镇 NPC 触发对话（仅安全雪镇出现居民）
        if (getZoneConfig(zoneIdRef.current).showTownNpcs) {
          for (const npc of latestNpcs) {
            const np = gridToMap(npc.x, npc.y, proj);
            if (Math.hypot(mx - np.mx, my - (np.my - 34)) < 34) {
              onSelectNpcRef.current({
                id: npc.id,
                name: npc.name,
                title:
                  npc.id === 'npc-scholar'
                    ? '雪桥吟客'
                    : npc.id === 'npc-guard'
                      ? '雪镇捕头'
                      : npc.id === 'npc-merchant'
                        ? '醉仙居东家'
                        : '青城散修',
                speed: npc.speed,
                facingLeft: npc.facingLeft,
                initialQuoteDelayMs: 0,
                initialQuoteDurationMs: 0,
                waypoints: npc.waypoints,
                lines: npc.lines,
              });
              return;
            }
          }
        }

        pointerDown = true;
        const { gx, gy } = mapToGrid(mx, my, proj);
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

      const onWheel = (ev: WheelEvent) => {
        ev.preventDefault();
        const delta = ev.deltaY > 0 ? -0.07 : 0.07;
        userZoom = Math.max(0.82, Math.min(1.32, userZoom + delta));
      };

      const onContextMenu = (ev: MouseEvent) => ev.preventDefault();

      app.canvas.addEventListener('pointerdown', onPointerDown);
      app.canvas.addEventListener('wheel', onWheel, { passive: false });
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      app.canvas.addEventListener('contextmenu', onContextMenu);

      const cam = { x: baseMapW * proj.originU, y: baseMapH * proj.originV };

      app.ticker.add((ticker) => {
        const rawDt = Math.min(0.05, ticker.deltaMS / 1000);
        const now = performance.now();
        const timeSec = now / 1000;
        const vw = app.screen.width;
        const vh = app.screen.height;
        const effects = effectsRef.current;
        const isFlying = now < effects.flySwordUntil;

        while (effects.feelSignals.length > 0) {
          feel.trigger(effects.feelSignals.shift()!);
        }

        const feelStep = feel.step(rawDt);
        const visualDt = feelStep.scaledDt;

        // 区域切换时同步热替换专属地图纹理与区域点光源
        const activeZone = getZoneConfig(zoneIdRef.current);
        if (activeZone.id !== appliedZoneId) {
          appliedZoneId = activeZone.id;
          const nextTex = mapTexturesByZone.get(activeZone.id);
          if (nextTex && nextTex.width > 0) {
            mapSprite.texture = nextTex;
            mapSprite.width = baseMapW;
            mapSprite.height = baseMapH;
          }
          weatherLayer.setZone(activeZone);
        }

        latestNpcs = activeZone.showTownNpcs ? npcSystem.update(visualDt, now) : [];
        entityLayer.update({
          dt: visualDt,
          now,
          timeSec,
          snowFactor: weatherLayer.getSnowFactor(),
          localPlayerId: localIdRef.current,
          players: playersRef.current,
          monsters: monstersRef.current,
          groundLoot: lootRef.current,
          npcs: latestNpcs,
          effects,
          onFootprint: (wx, wy, ts) => vfxLayer?.addFootprint(wx, wy, ts),
        });

        vfxLayer?.update(now, timeSec, weatherLayer.getSnowFactor(), hoverGrid, effects);

        const localVisual = entityLayer.getLocalVisual(localIdRef.current);
        if (localVisual) {
          const target = gridToMap(localVisual.x, localVisual.y, proj);
          const camBlend = 1 - Math.exp(-6.5 * rawDt);
          cam.x += (target.mx - cam.x) * camBlend;
          cam.y += (target.my - cam.y) * camBlend;
        }

        // 御剑穿云时镜头自动平滑拉远，俯瞰雪镇青瓦
        const targetZoom = (isFlying ? Math.min(userZoom, 0.86) : userZoom) + feelStep.zoomBoost;
        currentZoom += (targetZoom - currentZoom) * Math.min(1, rawDt * 4.5);
        worldRoot.scale.set(currentZoom);

        const minCamX = (vw * 0.5) / currentZoom;
        const maxCamX = Math.max(minCamX, baseMapW - (vw * 0.5) / currentZoom);
        const minCamY = (vh * 0.5) / currentZoom;
        const maxCamY = Math.max(minCamY, baseMapH - (vh * 0.5) / currentZoom);
        const clampedX = Math.max(minCamX, Math.min(maxCamX, cam.x));
        const clampedY = Math.max(minCamY, Math.min(maxCamY, cam.y));

        worldRoot.x = Math.round(vw * 0.5 - clampedX * currentZoom + feelStep.offsetX);
        worldRoot.y = Math.round(vh * 0.5 - clampedY * currentZoom + feelStep.offsetY);

        // 同步渲染 Three.js 透明 3D 骨骼角色层（与 2.5D 地图缩放与坐标 1:1 严格对齐）
        if (threeLayer) {
          const snapshots = entityLayer.getActorRenderSnapshots();
          const threeFrames: ThreeActorFrame[] = snapshots.map((s) => ({
            key: s.key,
            theme: s.theme,
            screenX: worldRoot.x + s.mx * currentZoom,
            screenY: worldRoot.y + s.my * currentZoom,
            heightPx: s.heightPx * currentZoom,
            flightLiftPx: s.flightLiftPx * currentZoom,
            targetYaw: s.yaw,
            action: s.action,
            attackProgress: s.attackProgress,
            hitFlash: s.hitFlash,
          }));
          threeLayer.render(visualDt, vw, vh, threeFrames);
        }

        cloudLayer.update(rawDt, timeSec, vw, vh, isFlying);
        weatherLayer.update(rawDt, timeSec, vw, vh, weatherRef.current, feelStep.flashAlpha);
      });

      return () => {
        app.canvas.removeEventListener('pointerdown', onPointerDown);
        app.canvas.removeEventListener('wheel', onWheel);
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
      vfxLayer?.destroy();
      threeLayer?.destroy();
      try {
        app.destroy(true);
      } catch {
        // 忽略未完成初始化时的销毁异常
      }
    };
  }, [effectsRef]);

  return <div ref={hostRef} className="pixi-stage-host" />;
}
