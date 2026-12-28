import { describe, expect, it } from 'vitest';
import realCityA01Raw from '../../visual-a01/regions/city-a01/region.meta.json';
import realCityA02Raw from '../../visual-a01/regions/city-a02/region.meta.json';
import realCityA03Raw from '../../visual-a01/regions/city-a03/region.meta.json';
import realCityA04Raw from '../../visual-a01/regions/city-a04/region.meta.json';
import realCityA05Raw from '../../visual-a01/regions/city-a05/region.meta.json';
import realCityA06Raw from '../../visual-a01/regions/city-a06/region.meta.json';
import realSuburbB00Raw from '../../visual-a01/regions/suburb-b00/region.meta.json';
import realSuburbB01Raw from '../../visual-a01/regions/suburb-b01/region.meta.json';
import {
  resolveCrowdSpawnPoints,
  TOWN_CROWD_NPC_RECIPES,
  TOWN_SMALL_ANIMAL_RECIPES,
} from '../data/townCrowdRecipes';
import type { RegionMetaV1 } from '../editor/mapEditorModel';
import {
  createWorldManifestFromRegionMetas,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
  pickManifestSpawnPoint,
  type WorldStreamManifest,
} from '../renderer/three/worldManifest';
import { createCrowdSimulation } from './crowdSimulation';

const CITY_METAS = [
  realCityA01Raw,
  realCityA02Raw,
  realCityA03Raw,
  realCityA04Raw,
  realCityA05Raw,
  realCityA06Raw,
] as unknown as RegionMetaV1[];

const SUBURB_METAS = [realSuburbB00Raw, realSuburbB01Raw] as unknown as RegionMetaV1[];

describe('20 人市井生态配方与模拟内核', () => {
  it('配方表严格包含 20 名 NPC（覆盖双素体/全部身份/结伴组/雪景台词）与 6~8 只小动物', () => {
    expect(TOWN_CROWD_NPC_RECIPES).toHaveLength(20);
    const ids = new Set(TOWN_CROWD_NPC_RECIPES.map((n) => n.id));
    expect(ids.size).toBe(20);

    const presets = new Set(TOWN_CROWD_NPC_RECIPES.map((n) => n.bodyPreset));
    expect(presets.has('male_01')).toBe(true);
    expect(presets.has('female_01')).toBe(true);

    const archetypes = new Set(TOWN_CROWD_NPC_RECIPES.map((n) => n.roleArchetype));
    expect(archetypes).toEqual(new Set(['guard', 'vendor', 'keeper', 'villager', 'scholar', 'traveler']));

    const paired = TOWN_CROWD_NPC_RECIPES.filter((n) => n.chatPartnerId);
    expect(paired.length).toBeGreaterThanOrEqual(4);
    for (const npc of paired) {
      const partner = TOWN_CROWD_NPC_RECIPES.find((p) => p.id === npc.chatPartnerId);
      expect(partner?.chatPartnerId).toBe(npc.id);
    }

    const weatherCapable = TOWN_CROWD_NPC_RECIPES.filter((n) =>
      n.speechPool.some((s) => s.snowOnly || s.kind === 'weather')
    );
    expect(weatherCapable.length).toBeGreaterThanOrEqual(15);

    expect(TOWN_SMALL_ANIMAL_RECIPES.length).toBeGreaterThanOrEqual(6);
    expect(TOWN_SMALL_ANIMAL_RECIPES.length).toBeLessThanOrEqual(8);
    expect(new Set(TOWN_SMALL_ANIMAL_RECIPES.map((a) => a.species))).toEqual(
      new Set(['horse', 'dog', 'cat', 'goose'])
    );
  });

  it('在临川大主城 (A01~A06) 与城郊东线 (B00~B01) 两类清单中全员生成合法出生点与 >=2 条畅通航点', () => {
    const manifests: Array<{ label: string; manifest: WorldStreamManifest }> = [
      {
        label: 'city',
        manifest: createWorldManifestFromRegionMetas(CITY_METAS, { worldId: 'linchuan-city-core' }),
      },
      {
        label: 'suburb',
        manifest: createWorldManifestFromRegionMetas(SUBURB_METAS, { worldId: 'linchuan-suburb-east' }),
      },
    ];

    for (const { label, manifest } of manifests) {
      const plan = resolveCrowdSpawnPoints(manifest, TOWN_CROWD_NPC_RECIPES, TOWN_SMALL_ANIMAL_RECIPES);
      for (const npc of TOWN_CROWD_NPC_RECIPES) {
        const entry = plan.npcs[npc.id];
        expect(entry, `${label} ${npc.id} 存在`).toBeDefined();
        expect(isWorldPointWalkable(manifest, entry.spawnPoint), `${label} ${npc.id} 出生点可走`).toBe(true);
        expect(entry.waypoints.length, `${label} ${npc.id} 航点 >=2`).toBeGreaterThanOrEqual(2);
        for (let i = 0; i < entry.waypoints.length; i++) {
          const a = entry.waypoints[i];
          const b = entry.waypoints[(i + 1) % entry.waypoints.length];
          expect(isWorldPointWalkable(manifest, a), `${label} ${npc.id} wp[${i}] 可走`).toBe(true);
          expect(isWorldSegmentClear(manifest, a, b), `${label} ${npc.id} 航段 ${i} 无阻挡`).toBe(true);
        }
      }

      for (const animal of TOWN_SMALL_ANIMAL_RECIPES) {
        const entry = plan.animals[animal.id];
        expect(entry, `${label} ${animal.id} 存在`).toBeDefined();
        expect(isWorldPointWalkable(manifest, entry.spawnPoint), `${label} ${animal.id} 出生点可走`).toBe(true);
        expect(entry.waypoints.length, `${label} ${animal.id} 航点 >=2`).toBeGreaterThanOrEqual(2);
        for (let i = 0; i < entry.waypoints.length; i++) {
          const a = entry.waypoints[i];
          const b = entry.waypoints[(i + 1) % entry.waypoints.length];
          expect(isWorldPointWalkable(manifest, a)).toBe(true);
          expect(isWorldSegmentClear(manifest, a, b)).toBe(true);
        }
      }
    }
  });

  it('状态机推进 patrol / pause / chat / vendor-call，且全员移动始终处于可通行区域', () => {
    const manifest = createWorldManifestFromRegionMetas(CITY_METAS, { worldId: 'linchuan-city-core' });
    const spawn = pickManifestSpawnPoint(manifest);
    const router = createWorldRouter(manifest);
    const sim = createCrowdSimulation(manifest, { router, seed: 1001 });
    expect(sim.getNpcCount()).toBe(20);
    expect(sim.getAnimalCount()).toBe(7);

    const observedStates = new Set<string>();
    const fullViewport = { minX: -500, maxX: 5000, minY: -500, maxY: 4000 };

    for (let i = 0; i < 160; i++) {
      const res = sim.step({
        dt: 0.1,
        heroPos: spawn,
        viewport: fullViewport,
        snowAmount: 0,
      });
      expect(res.totalActors).toBe(27);
      for (const actor of res.actors) {
        if (actor.kind === 'npc') observedStates.add(actor.state);
        expect(isWorldPointWalkable(manifest, { x: actor.x, y: actor.y })).toBe(true);
      }
    }

    expect(observedStates.has('patrol')).toBe(true);
    expect(observedStates.has('pause')).toBe(true);
    expect(observedStates.has('vendor-call')).toBe(true);
    expect(observedStates.has('chat')).toBe(true);
  });

  it('天气联动气泡：晴天过滤 snowOnly 台词，snowAmount >= 0.35 优先雪景台词，同屏气泡 <= 4 且透明度合法', () => {
    const manifest = createWorldManifestFromRegionMetas(CITY_METAS, { worldId: 'linchuan-city-core' });
    const spawn = pickManifestSpawnPoint(manifest);
    const fullViewport = { minX: 0, maxX: 4096, minY: 0, maxY: 3072 };
    const snowOnlyTexts = new Set(
      TOWN_CROWD_NPC_RECIPES.flatMap((n) => n.speechPool.filter((s) => s.snowOnly).map((s) => s.text))
    );

    const clearSim = createCrowdSimulation(manifest, { seed: 42 });
    let clearBubbleSeen = 0;
    for (let i = 0; i < 80; i++) {
      const res = clearSim.step({
        dt: 0.1,
        heroPos: spawn,
        viewport: fullViewport,
        snowAmount: 0,
      });
      expect(res.bubbles.length).toBeLessThanOrEqual(4);
      for (const b of res.bubbles) {
        clearBubbleSeen++;
        expect(b.opacity).toBeGreaterThanOrEqual(0);
        expect(b.opacity).toBeLessThanOrEqual(1);
        expect(snowOnlyTexts.has(b.text)).toBe(false);
      }
    }
    expect(clearBubbleSeen).toBeGreaterThan(0);

    const snowSim = createCrowdSimulation(manifest, { seed: 42 });
    let weatherBubbleCount = 0;
    for (let i = 0; i < 80; i++) {
      const res = snowSim.step({
        dt: 0.1,
        heroPos: spawn,
        viewport: fullViewport,
        snowAmount: 0.85,
      });
      expect(res.bubbles.length).toBeLessThanOrEqual(4);
      for (const b of res.bubbles) {
        if (b.kind === 'weather') weatherBubbleCount++;
      }
    }
    expect(weatherBubbleCount).toBeGreaterThan(0);
  });

  it('视口 120px 缓冲裁剪准确统计 active/frozen 数量，高差 liftPx 平滑跟随且点击交互精确命中', () => {
    const manifest = createWorldManifestFromRegionMetas(CITY_METAS, { worldId: 'linchuan-city-core' });
    const spawn = pickManifestSpawnPoint(manifest);
    let targetElevation = 0;
    const sim = createCrowdSimulation(manifest, {
      seed: 77,
      getElevationPx: () => targetElevation,
    });

    // 仅包含中心广场周边局部小视口，必然存在大量视野外冻结实体
    const smallView = {
      minX: spawn.x - 200,
      maxX: spawn.x + 200,
      minY: spawn.y - 140,
      maxY: spawn.y + 140,
    };
    const step1 = sim.step({
      dt: 0.05,
      heroPos: spawn,
      viewport: smallView,
      snowAmount: 0.5,
    });
    expect(step1.activeSkeletonCount + step1.frozenSkeletonCount).toBe(step1.totalActors);
    expect(step1.frozenSkeletonCount).toBeGreaterThan(0);

    // 验证 120px 缓冲边界逻辑
    for (const actor of step1.actors) {
      const expectedInView =
        actor.x >= smallView.minX - 120 &&
        actor.x <= smallView.maxX + 120 &&
        actor.y >= smallView.minY - 120 &&
        actor.y <= smallView.maxY + 120;
      expect(actor.inView).toBe(expectedInView);
    }

    // 抬高桥面高差，校验 liftPx 平滑收敛
    targetElevation = 48;
    for (let i = 0; i < 20; i++) {
      sim.step({ dt: 0.05, heroPos: spawn, viewport: smallView, snowAmount: 0.5 });
    }
    const elevated = sim.step({ dt: 0.05, heroPos: spawn, viewport: smallView, snowAmount: 0.5 });
    expect(elevated.actors[0].liftPx).toBeGreaterThan(45);
    expect(elevated.actors[0].liftPx).toBeLessThanOrEqual(48.01);

    // 验证点击查找与靠近交互 NPC
    const firstNpc = elevated.actors.find((a) => a.kind === 'npc')!;
    const hit = sim.findNpcAtWorldPoint(firstNpc.x + 8, firstNpc.y - 6, 48);
    expect(hit?.id).toBe(firstNpc.id);
    expect(sim.findNpcAtWorldPoint(-9999, -9999, 48)).toBeNull();

    const nearRes = sim.step({
      dt: 0.016,
      heroPos: { x: firstNpc.x + 15, y: firstNpc.y },
      viewport: smallView,
      snowAmount: 0.5,
    });
    expect(nearRes.nearbyInteractable?.id).toBe(firstNpc.id);
  });
});
