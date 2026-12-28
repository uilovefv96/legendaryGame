import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { TOWN_SMALL_ANIMAL_RECIPES } from '../../data/townCrowdRecipes';
import type { CrowdActorFrame, CrowdBubbleData } from '../../world/crowdTypes';
import * as wuxiaRigMod from './wuxiaRig';
import {
  createCrowdRenderer,
  createSharedAnimalGeometries,
  createSmallAnimalRig,
  projectCrowdBubbles,
} from './crowdRenderer';

function makeNpcFrame(overrides: Partial<CrowdActorFrame> = {}): CrowdActorFrame {
  return {
    id: 'npc-1',
    kind: 'npc',
    name: '苏小娘',
    roleArchetype: 'vendor',
    appearanceId: 'market-vendor-peach-v1',
    bodyPreset: 'female_01',
    state: 'patrol',
    x: 900,
    y: 520,
    liftPx: 0,
    yaw: 0.4,
    moving: true,
    walkPhase: 1.2,
    idlePhase: 0.3,
    inView: true,
    ...overrides,
  };
}

function makeAnimalFrame(overrides: Partial<CrowdActorFrame> = {}): CrowdActorFrame {
  return {
    id: 'animal-goose-1',
    kind: 'animal',
    name: '溪畔大白鹅',
    species: 'goose',
    state: 'roam',
    x: 1580,
    y: 1680,
    liftPx: 0,
    yaw: -0.5,
    moving: true,
    walkPhase: 2.1,
    idlePhase: 0.4,
    inView: true,
    ...overrides,
  };
}

describe('crowdRenderer 与头顶气泡投影层', () => {
  it('projectCrowdBubbles 准确映射世界坐标与 headLiftPx，并剔除屏外或透明气泡', () => {
    const bubbles: CrowdBubbleData[] = [
      {
        actorId: 'a1',
        speakerName: '茶博士',
        text: '雪天喝碗热茶！',
        kind: 'weather',
        worldX: 1000,
        worldY: 600,
        headLiftPx: 110,
        opacity: 0.9,
      },
      {
        actorId: 'a2',
        speakerName: '隐身人',
        text: '已淡出',
        kind: 'rumor',
        worldX: 1000,
        worldY: 600,
        headLiftPx: 84,
        opacity: 0,
      },
      {
        actorId: 'a3',
        speakerName: '城外客',
        text: '太远看不见',
        kind: 'rumor',
        worldX: 3800,
        worldY: 2800,
        headLiftPx: 84,
        opacity: 1,
      },
    ];

    const projected = projectCrowdBubbles(bubbles, {
      camX: 900,
      camY: 500,
      zoom: 1.2,
      viewW: 1920,
      viewH: 1080,
    });

    expect(projected).toHaveLength(1);
    expect(projected[0].actorId).toBe('a1');
    expect(projected[0].screenX).toBeCloseTo(960 + 100 * 1.2, 1);
    expect(projected[0].screenY).toBeCloseTo(540 + 100 * 1.2 - 110 * 1.2, 1);
    expect(projected[0].opacity).toBe(0.9);
  });

  it('在 Node Vitest 下同步创建双素体 NPC（1.66m / 1.75m 比例）与四种小动物，并同步 liftPx 高差', () => {
    const parent = new THREE.Group();
    const renderer = createCrowdRenderer(parent);

    const frames: CrowdActorFrame[] = [
      makeNpcFrame({ id: 'npc-f', bodyPreset: 'female_01', x: 860, y: 480, liftPx: 36 }),
      makeNpcFrame({ id: 'npc-m', bodyPreset: 'male_01', appearanceId: 'city-guard-sword-v1', x: 920, y: 500, liftPx: 0 }),
      makeAnimalFrame({ id: 'ani-horse', species: 'horse', x: 950, y: 510, liftPx: 12 }),
      makeAnimalFrame({ id: 'ani-dog', species: 'dog', x: 960, y: 520 }),
      makeAnimalFrame({ id: 'ani-cat', species: 'cat', x: 970, y: 530 }),
      makeAnimalFrame({ id: 'ani-goose', species: 'goose', x: 980, y: 540 }),
    ];

    const res = renderer.update(frames, () => 0.85, 0.016);
    expect(parent.children).toHaveLength(6);
    expect(res.activeSkeletonUpdates).toBe(6);
    expect(res.frozenSkipped).toBe(0);
    expect(res.feet).toEqual([
      { x: 860, y: 480, liftPx: 36 },
      { x: 920, y: 500, liftPx: 0 },
      { x: 950, y: 510, liftPx: 12 },
      { x: 960, y: 520, liftPx: 0 },
      { x: 970, y: 530, liftPx: 0 },
      { x: 980, y: 540, liftPx: 0 },
    ]);

    // 校验桥面 liftPx 抬升精确反映在锚点 Y 坐标
    const femaleAnchor = parent.children[0];
    const maleAnchor = parent.children[1];
    expect(femaleAnchor.position.x).toBe(860);
    expect(femaleAnchor.position.y).toBeCloseTo(-480 + 36, 4);

    // 校验 female_01 (1.66m) 与 male_01 (1.75m) 身高缩放比例
    const femaleRigRoot = femaleAnchor.children[1];
    const maleRigRoot = maleAnchor.children[1];
    expect(femaleRigRoot.scale.y / maleRigRoot.scale.y).toBeCloseTo(1.66 / 1.75, 3);

    renderer.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('严格执行视野外骨骼冻结：inView=false 时隐藏节点并完全跳过骨骼、小动物四肢与受光更新', () => {
    const poseSpy = vi.spyOn(wuxiaRigMod, 'applyWuxiaPose');
    const parent = new THREE.Group();
    const renderer = createCrowdRenderer(parent);

    // 第 1 帧：先全部可见以初始化位置与姿态
    const initialFrames: CrowdActorFrame[] = [
      makeNpcFrame({ id: 'npc-visible', inView: true, x: 860, y: 480 }),
      makeNpcFrame({ id: 'npc-frozen', inView: true, x: 3200, y: 2400 }),
      makeAnimalFrame({ id: 'animal-frozen', inView: true, x: 3300, y: 2500 }),
    ];
    renderer.update(initialFrames, () => 0.9, 0.016);
    poseSpy.mockClear();

    const sampleLight = vi.fn(() => 0.5);
    const frozenSnapshot = parent.children[2].rotation.clone();

    // 第 2 帧：将 npc-frozen 与 animal-frozen 移出视口（inView=false）
    const nextFrames: CrowdActorFrame[] = [
      makeNpcFrame({ id: 'npc-visible', inView: true, x: 870, y: 485, walkPhase: 2.5 }),
      makeNpcFrame({ id: 'npc-frozen', inView: false, x: 3250, y: 2420, walkPhase: 9.9 }),
      makeAnimalFrame({ id: 'animal-frozen', inView: false, x: 3350, y: 2520, walkPhase: 9.9 }),
    ];
    const res = renderer.update(nextFrames, sampleLight, 0.016);

    expect(res.activeSkeletonUpdates).toBe(1);
    expect(res.frozenSkipped).toBe(2);
    expect(res.feet).toHaveLength(1);
    expect(res.feet[0].x).toBe(870);

    // 只对可见的 1 名角色调用了姿态与受光采样
    expect(poseSpy).toHaveBeenCalledTimes(1);
    expect(sampleLight).toHaveBeenCalledTimes(1);
    expect(sampleLight).toHaveBeenCalledWith(870, 485);

    expect(parent.children[0].visible).toBe(true);
    expect(parent.children[1].visible).toBe(false);
    expect(parent.children[2].visible).toBe(false);
    expect(parent.children[2].rotation.y).toBe(frozenSnapshot.y);

    poseSpy.mockRestore();
    renderer.dispose();
  });

  it('createSmallAnimalRig 产出的全部 7 只市井小动物零 BoxGeometry 且采用哑光毛发材质', () => {
    const geos = createSharedAnimalGeometries();
    for (const recipe of TOWN_SMALL_ANIMAL_RECIPES) {
      const rig = createSmallAnimalRig(geos, recipe.species, recipe.id);
      let meshCount = 0;
      rig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount++;
          expect(obj.geometry).not.toBeInstanceOf(THREE.BoxGeometry);
          expect(obj.geometry.type).not.toBe('BoxGeometry');
        }
      });
      expect(meshCount).toBeGreaterThanOrEqual(8);
      // 校验主毛发/羽绒材质具备哑光质感（roughness 0.85~0.92），杜绝塑料反光
      const primaryCoat = rig.materials[0] as THREE.MeshStandardMaterial;
      expect(primaryCoat.roughness).toBeGreaterThanOrEqual(0.85);
      expect(primaryCoat.roughness).toBeLessThanOrEqual(0.92);
      for (const m of rig.materials) m.dispose();
    }
    for (const g of Object.values(geos)) g.dispose();
  });

  it('人群密集时近中景可见 NPC 保持 60Hz 连续姿态不脱拍，仅对视锥外与极远景低优先个体降频跳过', () => {
    const parent = new THREE.Group();
    const renderer = createCrowdRenderer(parent, { farThrottleDistancePx: 720 });

    // 场景 1：20 名 NPC 聚集在主角近中景广场（距离焦点均 < 720px），每帧均应全员 60Hz 流畅更新
    const nearDenseFrames: CrowdActorFrame[] = Array.from({ length: 20 }, (_, i) =>
      makeNpcFrame({
        id: `npc-near-${i}`,
        roleArchetype: i < 2 ? 'guard' : 'villager',
        x: 800 + (i % 5) * 40,
        y: 450 + Math.floor(i / 5) * 40,
        inView: true,
      })
    );

    const focus = { x: 880, y: 510 };
    const first = renderer.update(nearDenseFrames, () => 0.9, 0.016, focus);
    expect(first.activeSkeletonUpdates).toBe(20);
    expect(first.frozenSkipped).toBe(0);

    // 紧接着第 2 个 60Hz 帧（16ms）：全部 20 名近中景 NPC 保持连续刷新，无 30Hz 顿挫脱拍
    const second = renderer.update(nearDenseFrames, () => 0.9, 0.016, focus);
    expect(second.activeSkeletonUpdates).toBe(20);
    expect(second.feet).toHaveLength(20);

    // 场景 2：混合近中景（10 人）、极远景低优先（6 人，距焦点 > 720px）与屏外（4 人，inView=false）
    const mixedFrames: CrowdActorFrame[] = [
      ...Array.from({ length: 10 }, (_, i) =>
        makeNpcFrame({
          id: `npc-near-${i}`,
          roleArchetype: 'villager',
          x: 820 + i * 35,
          y: 500,
          inView: true,
        })
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        makeNpcFrame({
          id: `npc-far-${i}`,
          roleArchetype: 'villager',
          x: 880 + 900 + i * 40,
          y: 510,
          inView: true,
        })
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        makeNpcFrame({
          id: `npc-off-${i}`,
          roleArchetype: 'villager',
          x: 3200 + i * 30,
          y: 2200,
          inView: false,
        })
      ),
    ];

    const mixInit = renderer.update(mixedFrames, () => 0.9, 0.016, focus);
    expect(mixInit.frozenSkipped).toBe(4);
    expect(mixInit.activeSkeletonUpdates).toBe(16);

    // 下一 60Hz 帧：10 名近中景全量更新、4 名屏外跳过、6 名极远景低优先被降频跳过
    const mixNext = renderer.update(mixedFrames, () => 0.9, 0.016, focus);
    expect(mixNext.frozenSkipped).toBe(4);
    expect(mixNext.activeSkeletonUpdates).toBe(10);
    expect(mixNext.feet).toHaveLength(16);

    // 累计超过 33ms 进入下一 30Hz 周期后，极远景低优先逐步恢复刷新
    const mixThird = renderer.update(mixedFrames, () => 0.9, 0.02, focus);
    expect(mixThird.activeSkeletonUpdates).toBeGreaterThan(10);

    renderer.dispose();
  });

  it('dispose() 取消在途异步换装请求并释放所有资源，销毁后 update 安全空转', async () => {
    const parent = new THREE.Group();
    let resolveLoad!: (obj: THREE.Object3D | null) => void;
    const pendingPromise = new Promise<THREE.Object3D | null>((resolve) => {
      resolveLoad = resolve;
    });

    const renderer = createCrowdRenderer(parent, {
      loadModularAppearance: () => pendingPromise,
    });

    renderer.update([makeNpcFrame({ id: 'npc-async', inView: true })], () => 1, 0.016);
    expect(parent.children).toHaveLength(1);

    // 在异步模型返回前销毁渲染器
    renderer.dispose();
    expect(parent.children).toHaveLength(0);

    const lateGeo = new THREE.BoxGeometry(10, 10, 10);
    const lateMat = new THREE.MeshBasicMaterial();
    const geoDisposeSpy = vi.spyOn(lateGeo, 'dispose');
    const matDisposeSpy = vi.spyOn(lateMat, 'dispose');
    const lateObj = new THREE.Mesh(lateGeo, lateMat);

    resolveLoad(lateObj);
    await Promise.resolve();
    await Promise.resolve();

    // 晚到结果必须被丢弃且释放资源，不得重新挂入场景
    expect(parent.children).toHaveLength(0);
    expect(geoDisposeSpy).toHaveBeenCalledTimes(1);
    expect(matDisposeSpy).toHaveBeenCalledTimes(1);

    const afterDispose = renderer.update([makeNpcFrame({ id: 'npc-async', inView: true })], () => 1, 0.016);
    expect(afterDispose).toEqual({ feet: [], activeSkeletonUpdates: 0, frozenSkipped: 0 });
  });
});
