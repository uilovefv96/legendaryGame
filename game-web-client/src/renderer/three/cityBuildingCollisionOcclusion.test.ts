import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import realCityA01Raw from '../../../visual-a01/regions/city-a01/region.meta.json';
import realCityA02Raw from '../../../visual-a01/regions/city-a02/region.meta.json';
import realCityA03Raw from '../../../visual-a01/regions/city-a03/region.meta.json';
import realCityA04Raw from '../../../visual-a01/regions/city-a04/region.meta.json';
import realCityA05Raw from '../../../visual-a01/regions/city-a05/region.meta.json';
import realCityA06Raw from '../../../visual-a01/regions/city-a06/region.meta.json';
import { isPointInPolygon, type RegionMetaV1 } from '../../editor/mapEditorModel';
import {
  createWorldManifestFromRegionMetas,
  createWorldRouter,
  isWorldPointWalkable,
  isWorldSegmentClear,
  pickManifestSpawnPoint,
  stepWorldMovement,
  type WorldPixelBlock,
} from './worldManifest';
import {
  createDualStateOcclusionMaterial,
  evaluateActorOcclusionAtPixel,
} from './worldWeather';

const REAL_CITY_METAS = [
  realCityA06Raw,
  realCityA05Raw,
  realCityA04Raw,
  realCityA03Raw,
  realCityA02Raw,
  realCityA01Raw,
] as unknown as RegionMetaV1[];

function polygonCentroid(points: ReadonlyArray<readonly [number, number]>): { x: number; y: number } {
  const sum = points.reduce(
    (acc, [x, y]) => ({ x: acc.x + x, y: acc.y + y }),
    { x: 0, y: 0 }
  );
  return { x: sum.x / points.length, y: sum.y / points.length };
}

describe('临川大主城建筑碰撞防穿屋顶与前景遮挡回归验证', () => {
  const manifest = createWorldManifestFromRegionMetas(REAL_CITY_METAS, {
    worldId: 'linchuan-city-core',
    name: '临川大主城 (A01~A06)',
  });

  it('主城出生点处于合法可走地面，且不再落入被跨区建筑覆盖的演武茶楼内部', () => {
    const spawn = pickManifestSpawnPoint(manifest);
    expect(isWorldPointWalkable(manifest, spawn)).toBe(true);
    for (const blk of manifest.blocks) {
      expect(isPointInPolygon(spawn, blk.points), `出生点不应落入阻挡 ${blk.id}`).toBe(false);
    }

    // 确认整城 6 区原先被单区裁剪误删的跨区建筑全部保留
    const expectedCrossRegionBlockIds = [
      'city_a05_east_market:演武茶楼:body',
      'city_a03_central_plaza:广场东侧院:body',
      'city_a03_central_plaza:广场西侧院:body',
      'city_a04_west_market:马厩杂货院:body',
      'city_a04_west_market:西市白墙院:body',
      'city_a02_east_street:河畔院落:body',
      'city_a02_east_street:feat_0_roadside_pavilion:pavilion_body',
    ];
    for (const id of expectedCrossRegionBlockIds) {
      expect(manifest.blocks.some((b) => b.id === id), `跨区建筑 ${id} 必须保留碰撞`).toBe(true);
    }

    // 演武茶楼跨区建筑内部中心必须严格不可走（禁止回归单区裁切误删跨区阻挡）
    const teahouseBlk = manifest.blocks.find((b) => b.id === 'city_a05_east_market:演武茶楼:body');
    expect(teahouseBlk).toBeDefined();
    expect(isWorldPointWalkable(manifest, polygonCentroid(teahouseBlk!.points))).toBe(false);
    // 所有暴露给传送/巡游的清单地标均必须合法可走
    for (const lm of manifest.landmarks) {
      expect(isWorldPointWalkable(manifest, lm), `地标 ${lm.id} 必须可通行`).toBe(true);
    }
  });

  it('建筑墙体与跨区屋顶区域严格不可通行：点击寻路拒绝进入、键盘连续步进绝不穿墙且撞斜墙平滑滑动', () => {
    const spawn = pickManifestSpawnPoint(manifest);
    const router = createWorldRouter(manifest);

    // 覆盖主城各区代表性建筑（包含原被单区裁没的跨区整栋建筑与本区建筑）
    const targetBuildingIds = [
      'city_a05_east_market:演武茶楼:body',
      'city_a03_central_plaza:醉仙楼:body',
      'city_a03_central_plaza:广场东侧院:body',
      'city_a03_central_plaza:广场西侧院:body',
      'city_a04_west_market:马厩杂货院:body',
      'city_a04_west_market:西侧铁匠炉棚:body',
      'city_a02_east_street:河畔院落:body',
      'city_a06_inn_quarter:白墙黛瓦四合院甲:body',
    ];

    const blocksById = new Map<string, WorldPixelBlock>(manifest.blocks.map((b) => [b.id, b]));
    for (const id of targetBuildingIds) {
      const blk = blocksById.get(id);
      expect(blk, `应存在建筑阻挡 ${id}`).toBeDefined();
      const center = polygonCentroid(blk!.points);
      expect(isWorldPointWalkable(manifest, center), `${id} 中心点必须不可走`).toBe(false);
      expect(router(spawn, center), `点击寻路不可进入 ${id}`).toEqual([]);
    }

    // 键盘 WASD 连续向跨区建筑「演武茶楼」墙体方向步进：绝不进入建筑内部，且撞上 45° 斜墙能沿边平滑滑动
    const teahouse = blocksById.get('city_a05_east_market:演武茶楼:body')!;
    const teahouseCenter = polygonCentroid(teahouse.points);
    // 从出生点出发持续朝演武茶楼中心按键步进 60 帧（每帧 14px，远超两者直线距离）
    let pos = { ...spawn };
    let slideMovedAfterContact = false;
    let prevDistToCenter = Math.hypot(teahouseCenter.x - pos.x, teahouseCenter.y - pos.y);
    for (let step = 0; step < 60; step++) {
      const dx = teahouseCenter.x - pos.x;
      const dy = teahouseCenter.y - pos.y;
      const next = stepWorldMovement(manifest, pos, dx, dy, 14);
      expect(isWorldPointWalkable(manifest, next)).toBe(true);
      expect(isWorldSegmentClear(manifest, pos, next)).toBe(true);
      expect(isPointInPolygon(next, teahouse.points)).toBe(false);

      const moved = Math.hypot(next.x - pos.x, next.y - pos.y);
      const nextDist = Math.hypot(teahouseCenter.x - next.x, teahouseCenter.y - next.y);
      // 接近斜墙时，向心距离无法大幅缩短但角色仍能沿墙切向滑动
      if (moved > 2 && prevDistToCenter - nextDist < 8) {
        slideMovedAfterContact = true;
      }
      prevDistToCenter = nextDist;
      pos = next;
    }
    expect(slideMovedAfterContact).toBe(true);
  });

  it('前景遮挡层在角色位于建筑北侧屋檐后方时正常生效，不被脚点屋顶高度误裁或误隐藏', () => {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const heightTex = new THREE.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1);
    const mat = createDualStateOcclusionMaterial({
      sceneTex: tex,
      heightTex,
      sizePx: new THREE.Vector2(1024, 1024),
      feet: [new THREE.Vector2(500, 420)],
      mapFeet: [new THREE.Vector2(500, 420)],
      risePx: (57.6 * 12) / Math.SQRT2,
      maxActors: 8,
    });

    // 回归防退化：着色器必须以角色自身海拔差（mapFeet.y - feet.y）作为 actorLift，禁止用 heightMap(footUv) 反查脚底高度
    expect(mat.fragmentShader).toContain('mapFeet[i].y - feet[i].y');
    expect(mat.fragmentShader).not.toContain('texture2D(heightMap, footUv)');

    // 场景 1：主角（平地 actorLift=0）走到 8.6m 高客栈北侧屋檐后方，屋顶像素覆盖其头身（lift ≈ 350px）
    const behindRoofHero = evaluateActorOcclusionAtPixel({
      pixelX: 500,
      pixelY: 380,
      screenFootX: 500,
      screenFootY: 420,
      mapFootX: 500,
      mapFootY: 420,
      surfaceLiftPx: 350,
      isHero: true,
    });
    expect(behindRoofHero.occluded).toBe(true);
    expect(behindRoofHero.relLiftPx).toBeCloseTo(350, 3);
    expect(behindRoofHero.alpha).toBeGreaterThanOrEqual(0.5);
    expect(behindRoofHero.alpha).toBeLessThan(1.0);

    // 同位置市井 NPC 必须实遮挡（alpha = 1），避免屋顶透影穿帮
    const behindRoofNpc = evaluateActorOcclusionAtPixel({
      pixelX: 500,
      pixelY: 380,
      screenFootX: 500,
      screenFootY: 420,
      mapFootX: 500,
      mapFootY: 420,
      surfaceLiftPx: 350,
      isHero: false,
    });
    expect(behindRoofNpc.occluded).toBe(true);
    expect(behindRoofNpc.alpha).toBe(1);

    // 场景 2：角色站在建筑南侧门前（建筑地面基线 300 + 80 = 380 < 角色脚点 440），不应被背后墙体误遮挡
    const inFrontOfBuilding = evaluateActorOcclusionAtPixel({
      pixelX: 500,
      pixelY: 300,
      screenFootX: 500,
      screenFootY: 440,
      mapFootX: 500,
      mapFootY: 440,
      surfaceLiftPx: 80,
      isHero: true,
    });
    expect(inFrontOfBuilding.occluded).toBe(false);

    // 场景 3：角色走上拱桥中段（actorLift = 63px）：桥面本身（68px）不误遮挡，南侧桥栏（102px）正常遮挡下身
    const onBridgeDeck = evaluateActorOcclusionAtPixel({
      pixelX: 500,
      pixelY: 355,
      screenFootX: 500,
      screenFootY: 357,
      mapFootX: 500,
      mapFootY: 420,
      surfaceLiftPx: 68,
      isHero: true,
    });
    expect(onBridgeDeck.occluded).toBe(false);

    const behindBridgeRail = evaluateActorOcclusionAtPixel({
      pixelX: 500,
      pixelY: 340,
      screenFootX: 500,
      screenFootY: 357,
      mapFootX: 500,
      mapFootY: 420,
      surfaceLiftPx: 102,
      isHero: true,
    });
    expect(behindBridgeRail.occluded).toBe(true);

    mat.dispose();
    tex.dispose();
    heightTex.dispose();
  });
});
