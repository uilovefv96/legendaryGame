import { useEffect, useRef } from 'react';
import { Application, Assets, Container, Sprite, Texture } from 'pixi.js';
import type { MonsterEntity, PlayerEntity, VisualEffectsState } from '../state/gameTypes';
import { EntityLayer } from './entityLayer';
import { GameFeelController } from './feel';
import { createIsoProjection, gridToMap, mapToGrid } from './isoMath';
import { NpcPatrolSystem } from './npcLayer';
import { WuxiaVfxLayer } from './vfxPool';
import { WeatherLayer, type WeatherMode } from './weatherLayer';

export type { WeatherMode } from './weatherLayer';

interface WuxiaPixiStageProps {
  localPlayerId: string;
  players: Record<string, PlayerEntity>;
  monsters: Record<string, MonsterEntity>;
  weather: WeatherMode;
  effectsRef: React.MutableRefObject<VisualEffectsState>;
  onWalkToGrid: (gx: number, gy: number, showRipple?: boolean) => void;
  onQuickAttack: () => void;
}

/**
 * 武侠 2.5D PixiJS 舞台薄容器组件。
 * 只负责挂载 Pixi Application、加载纹理资源、转发指针意图与编排各渲染子层。
 */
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
    let vfxLayer: WuxiaVfxLayer | null = null;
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

      const mapSprite = new Sprite(townTex);
      const baseMapW = Math.max(1920, townTex.width * 1.45);
      const baseMapH = townTex.width > 0 ? baseMapW * (townTex.height / townTex.width) : 1080;
      mapSprite.width = baseMapW;
      mapSprite.height = baseMapH;
      worldRoot.addChild(mapSprite);

      const proj = createIsoProjection(baseMapW, baseMapH);
      const entityLayer = new EntityLayer(
        worldRoot,
        { hero: heroTex, ally: allyTex, rival: rivalTex, npc: npcTex },
        proj
      );
      vfxLayer = new WuxiaVfxLayer(worldRoot, entityLayer.container, heroTex, proj);
      const npcSystem = new NpcPatrolSystem(performance.now());
      const weatherLayer = new WeatherLayer(app.stage, worldRoot, weatherRef.current);
      const feel = new GameFeelController();

      const screenToGrid = (clientX: number, clientY: number) => {
        const rect = app.canvas.getBoundingClientRect();
        const scale = worldRoot.scale.x || 1;
        const sx = clientX - rect.left;
        const sy = clientY - rect.top;
        const mx = (sx - worldRoot.x) / scale;
        const my = (sy - worldRoot.y) / scale;
        return mapToGrid(mx, my, proj);
      };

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

      const cam = { x: baseMapW * proj.originU, y: baseMapH * proj.originV };

      app.ticker.add((ticker) => {
        const rawDt = Math.min(0.05, ticker.deltaMS / 1000);
        const now = performance.now();
        const timeSec = now / 1000;
        const vw = app.screen.width;
        const vh = app.screen.height;
        const effects = effectsRef.current;

        // 消费状态层写入的打击感信号队列
        while (effects.feelSignals.length > 0) {
          const tier = effects.feelSignals.shift()!;
          feel.trigger(tier);
        }

        const feelStep = feel.step(rawDt);
        const visualDt = feelStep.scaledDt;

        const npcs = npcSystem.update(visualDt, now);
        entityLayer.update({
          dt: visualDt,
          now,
          timeSec,
          snowFactor: weatherLayer.getSnowFactor(),
          localPlayerId: localIdRef.current,
          players: playersRef.current,
          monsters: monstersRef.current,
          npcs,
          effects,
          onFootprint: (wx, wy, ts) => vfxLayer?.addFootprint(wx, wy, ts),
        });

        vfxLayer?.update(now, timeSec, weatherLayer.getSnowFactor(), hoverGrid, effects);

        // 相机平滑跟随 + Trauma 震屏 + 击杀微缩放
        const localVisual = entityLayer.getLocalVisual(localIdRef.current);
        if (localVisual) {
          const target = gridToMap(localVisual.x, localVisual.y, proj);
          const camBlend = 1 - Math.exp(-6.5 * rawDt);
          cam.x += (target.mx - cam.x) * camBlend;
          cam.y += (target.my - cam.y) * camBlend;
        }

        const zoom = 1 + feelStep.zoomBoost;
        worldRoot.scale.set(zoom);

        const minCamX = (vw * 0.5) / zoom;
        const maxCamX = Math.max(minCamX, baseMapW - (vw * 0.5) / zoom);
        const minCamY = (vh * 0.5) / zoom;
        const maxCamY = Math.max(minCamY, baseMapH - (vh * 0.5) / zoom);
        const clampedX = Math.max(minCamX, Math.min(maxCamX, cam.x));
        const clampedY = Math.max(minCamY, Math.min(maxCamY, cam.y));

        worldRoot.x = Math.round(vw * 0.5 - clampedX * zoom + feelStep.offsetX);
        worldRoot.y = Math.round(vh * 0.5 - clampedY * zoom + feelStep.offsetY);

        weatherLayer.update(rawDt, timeSec, vw, vh, weatherRef.current, feelStep.flashAlpha);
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
      vfxLayer?.destroy();
      try {
        app.destroy(true);
      } catch {
        // 忽略未完成初始化时的销毁异常
      }
    };
  }, [effectsRef]);

  return <div ref={hostRef} className="pixi-stage-host" />;
}
