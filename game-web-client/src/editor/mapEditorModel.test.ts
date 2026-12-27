import { describe, expect, it } from 'vitest';
import {
  A01_CALIBRATION_ANCHORS,
  createA01EditorDocument,
  exportDualPayloads,
  findEditorRoute,
  isPolygonSelfIntersecting,
  projectWorldToPixel,
  quantizeMeter,
  unprojectPixelToWorld,
  validateMapDocument,
  verifyA01CollaborationChecks,
} from './mapEditorModel';

describe('地图编辑器 P0 内核与双端同源导出', () => {
  it('A01 初始文档全部校验通过，双端导出同源同版且服务端不携带贴图', () => {
    const doc = createA01EditorDocument();
    const res1 = exportDualPayloads(doc);
    const res2 = exportDualPayloads(doc);

    expect(res1.ok).toBe(true);
    expect(res1.issues).toEqual([]);
    expect(res1.navVersion).toBe(res2.navVersion); // 重复导出确定性一致
    expect(res1.client?.navVersion).toBe(res1.server?.navVersion);
    expect(res1.client?.assets.scene).toBe('/visual-a01/props/scene.png');
    expect('assets' in (res1.server ?? {})).toBe(false);
    expect(res1.server?.unitScale).toBe(100);
    expect(res1.server?.entries.length).toBe(doc.landmarks.length);
  });

  it('世界坐标投影、反投影与定点量化（含负值）保持一致', () => {
    const doc = createA01EditorDocument();
    const p = { x: 2.35, y: -1.25 };
    const px = projectWorldToPixel(doc.projection, p);
    const back = unprojectPixelToWorld(doc.projection, px.x, px.y);
    expect(back.x).toBeCloseTo(p.x, 5);
    expect(back.y).toBeCloseTo(p.y, 5);

    expect(quantizeMeter(2.5)).toBe(250);
    expect(quantizeMeter(-1.25)).toBe(-125);
    expect(Object.is(quantizeMeter(-0.0001), 0)).toBe(true);
  });

  it('拒绝自交多边形、退化图形、重复 ID、越界、阻挡内出生、缺失传送目标与导航断口', () => {
    // 1. 自交蝴蝶形多边形
    expect(
      isPolygonSelfIntersecting([
        [0, 0],
        [2, 2],
        [2, 0],
        [0, 2],
      ])
    ).toBe(true);

    const doc = createA01EditorDocument();
    // 注入自交块 + 退化块 + 重复 ID + 越界地标 + 阻挡内刷怪区 + 缺目标传送口
    doc.blocks.push({
      id: 'blk-self-cross',
      label: '自交块',
      layer: 0,
      points: [
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 1],
      ],
    });
    doc.blocks.push({
      id: 'blk-degenerate',
      label: '退化块',
      layer: 0,
      points: [
        [0, 0],
        [1, 0],
        [2, 0],
      ],
    });
    doc.landmarks.push({
      id: doc.landmarks[0].id, // 重复 ID
      name: '越界传送点',
      kind: 'portal',
      x: 99,
      y: 99,
      layer: 0,
    });
    doc.spawns.push({
      id: 'spn-in-wall',
      name: '墙内刷新',
      kind: 'monster',
      x: -1.35,
      y: 5.0, // 城门西石狮内部
      radius: 1,
      templateId: 'monster-001',
      count: 1,
      layer: 0,
    });

    const issues = validateMapDocument(doc);
    const codes = new Set(issues.map((i) => i.code));
    expect(codes.has('SELF_INTERSECTING_POLYGON')).toBe(true);
    expect(codes.has('DEGENERATE_POLYGON')).toBe(true);
    expect(codes.has('DUPLICATE_ID')).toBe(true);
    expect(codes.has('OUT_OF_BOUNDS')).toBe(true);
    expect(codes.has('MISSING_PORTAL_TARGET')).toBe(true);
    expect(codes.has('INSIDE_BLOCK')).toBe(true);

    // 2. 单独测试门洞被封死时的导航断口拒绝
    const blockedDoc = createA01EditorDocument();
    blockedDoc.blocks.push({
      id: 'blk-seal-gate',
      label: '封死门洞',
      layer: 0,
      points: [
        [0.5, 6.0],
        [4.2, 6.0],
        [4.2, 8.0],
        [0.5, 8.0],
      ],
    });
    const navIssues = validateMapDocument(blockedDoc);
    expect(navIssues.some((i) => i.code === 'NAV_DISCONNECTED')).toBe(true);
  });

  it('A01 寻路模拟：主街到城外连通，穿墙直走不可达', () => {
    const doc = createA01EditorDocument();
    const street = doc.landmarks[0];
    const outside = doc.landmarks[5];
    const path = findEditorRoute(doc, street, outside, 0);
    expect(path.length).toBeGreaterThan(0);
    expect(path[path.length - 1]).toEqual({ x: outside.x, y: outside.y });

    // 墙体内部点不可达
    expect(findEditorRoute(doc, street, { x: 0, y: 7 }, 0)).toEqual([]);
  });

  it('对齐《地图编辑器与角色协作约定》：6 点对表、宽画幅零漂移、门洞通过/墙体拒绝与 A01 往返闭环', () => {
    const doc = createA01EditorDocument();
    expect(A01_CALIBRATION_ANCHORS.length).toBe(6);
    expect(doc.blocks.every((b) => b.paddingMode === 'pre-padded')).toBe(true);

    const summary = verifyA01CollaborationChecks(doc);
    expect(summary.maxPixelError).toBeLessThan(0.01);
    expect(summary.maxWideDriftMeters).toBeLessThan(0.00001);
    expect(summary.gatePassable).toBe(true);
    expect(summary.wallRejected).toBe(true);
    expect(summary.roundTripPassed).toBe(true);
    expect(summary.failedLegs).toEqual([]);

    // P1 氛围区域仅导出给客户端，不影响服务端逻辑 navVersion
    const baseRes = exportDualPayloads(doc);
    expect(baseRes.client?.atmosphereZones.length).toBeGreaterThanOrEqual(3);
    doc.atmosphereZones = [
      ...(doc.atmosphereZones ?? []),
      { id: 'atm-test-water', name: '测试水波区', kind: 'water', x: 0.5, y: 0.5, radius: 1.5, intensity: 0.8, layer: 0 },
    ];
    const withAtmRes = exportDualPayloads(doc);
    expect(withAtmRes.ok).toBe(true);
    expect(withAtmRes.navVersion).toBe(baseRes.navVersion);
    expect('atmosphereZones' in (withAtmRes.server ?? {})).toBe(false);
  });
});
