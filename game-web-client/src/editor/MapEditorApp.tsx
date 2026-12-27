import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_WIND_CONFIG, sampleWindField, type LocalWindZone } from '../renderer/three/windField';
import { saveEditorExportForWorldPreview } from '../renderer/three/worldManifest';
import {
  getPropPrefab,
  WORLD_PROP_CATALOG,
  type WorldPropPrefabId,
} from '../renderer/three/worldPropsCatalog';
import type { StreetPoint } from '../state/streetNavigation';
import {
  createA01EditorDocument,
  exportDualPayloads,
  findEditorRoute,
  importRegionMetaToEditorDocument,
  projectWorldToPixel,
  quantizeMeter,
  reviewWidthOffsetX,
  unprojectDisplayToWorld,
  verifyA01CollaborationChecks,
  type DualExportResult,
  type EditorLayerId,
  type MapEditorDocument,
  type RegionMetaV1,
  type RegionMetaValidationIssue,
} from './mapEditorModel';
import './mapEditor.css';

type EditorTool = 'select' | 'block' | 'junction' | 'landmark' | 'spawn' | 'atmosphere' | 'prop' | 'route';
type SelectedRef =
  | { kind: 'block'; id: string }
  | { kind: 'junction'; id: string }
  | { kind: 'landmark'; id: string }
  | { kind: 'spawn'; id: string }
  | { kind: 'atmosphere'; id: string }
  | { kind: 'prop'; id: string }
  | null;

const LAYER_LABELS: Array<{ id: EditorLayerId; label: string }> = [
  { id: 'scene', label: '底图' },
  { id: 'height', label: '高度图' },
  { id: 'light', label: '光照图' },
  { id: 'bounds', label: '可走边界' },
  { id: 'blocks', label: '阻挡区' },
  { id: 'junctions', label: '导航路点' },
  { id: 'landmarks', label: '地标/出生' },
  { id: 'spawns', label: '刷新区' },
  { id: 'atmosphere', label: '氛围区' },
];

function downloadJson(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * 独立地图编辑器 P0（仅开发环境按需加载，不打入玩家生产包）。
 * 覆盖：缩放平移、底图/高度/光照分层、多边形阻挡、路点、地标/出生点、刷怪/NPC 区、
 * 实时寻路模拟、撤销/重做、严格校验与双端同源 JSON 导出。
 */
export function MapEditorApp() {
  const [doc, setDoc] = useState<MapEditorDocument>(() => createA01EditorDocument());
  const [undoStack, setUndoStack] = useState<MapEditorDocument[]>([]);
  const [redoStack, setRedoStack] = useState<MapEditorDocument[]>([]);
  const [tool, setTool] = useState<EditorTool>('select');
  const [activePrefabId, setActivePrefabId] = useState<WorldPropPrefabId>('prop-pine-tree');
  const [selected, setSelected] = useState<SelectedRef>(null);
  const [layers, setLayers] = useState<Record<EditorLayerId, boolean>>({
    scene: true,
    height: false,
    light: false,
    bounds: true,
    blocks: true,
    junctions: true,
    landmarks: true,
    spawns: true,
    atmosphere: true,
  });
  const [wideFrame, setWideFrame] = useState(true);
  const [windPreviewState, setWindPreviewState] = useState<'playing' | 'paused' | 'off'>('playing');
  const [windAngleDeg, setWindAngleDeg] = useState(20);
  const [windStrength, setWindStrength] = useState(0.72);
  const [windClock, setWindClock] = useState(0);
  const [dragVertex, setDragVertex] = useState<{ blockId: string; index: number; before: MapEditorDocument } | null>(
    null
  );

  // 视图变换（平移 + 缩放）
  const [view, setView] = useState({ x: 30, y: 24, scale: 0.72 });
  const [panning, setPanning] = useState(false);
  const panStartRef = useRef<{ mx: number; my: number; vx: number; vy: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const regionMetaInputRef = useRef<HTMLInputElement | null>(null);

  // region.meta.json 导入状态与契约校验错误（绝不静默吞错）
  const [regionMetaInfo, setRegionMetaInfo] = useState<{
    source: string;
    regionId: string;
    regionName: string;
    revision: string;
    chunkCount: number;
    blockCount: number;
  } | null>(null);
  const [regionMetaErrors, setRegionMetaErrors] = useState<RegionMetaValidationIssue[]>([]);
  const [regionMetaFetchError, setRegionMetaFetchError] = useState('');

  // 正在绘制的阻挡多边形顶点（世界坐标）
  const [draftPoly, setDraftPoly] = useState<Array<[number, number]>>([]);
  // 寻路模拟起终点与路径
  const [routeStart, setRouteStart] = useState<StreetPoint | null>(null);
  const [routeEnd, setRouteEnd] = useState<StreetPoint | null>(null);
  const [routePath, setRoutePath] = useState<StreetPoint[]>([]);
  const [routeStatus, setRouteStatus] = useState<string>('');

  // 状态栏鼠标坐标
  const [cursor, setCursor] = useState<{ px: number; py: number; wx: number; wy: number } | null>(null);
  const [exportResult, setExportResult] = useState<DualExportResult | null>(null);
  const [previewSyncMsg, setPreviewSyncMsg] = useState('');

  const imgWidth = wideFrame ? doc.projection.reviewWidth || doc.projection.width : doc.projection.width;
  const imgHeight = doc.projection.height;
  const xOffset = reviewWidthOffsetX(doc.projection, wideFrame);
  const collabCheck = useMemo(() => verifyA01CollaborationChecks(doc), [doc]);

  const commitDoc = useCallback((updater: (prev: MapEditorDocument) => MapEditorDocument) => {
    setDoc((prev) => {
      const next = updater(prev);
      setUndoStack((stack) => [...stack.slice(-39), prev]);
      setRedoStack([]);
      setExportResult(null);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const prev = stack[stack.length - 1];
      setRedoStack((r) => [...r, doc]);
      setDoc(prev);
      setExportResult(null);
      return stack.slice(0, -1);
    });
  }, [doc]);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1];
      setUndoStack((u) => [...u, doc]);
      setDoc(next);
      setExportResult(null);
      return stack.slice(0, -1);
    });
  }, [doc]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftPoly([]);
        setRouteStart(null);
        setRouteEnd(null);
        setRoutePath([]);
        setRouteStatus('');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo]);

  const worldToSvg = useCallback(
    (p: StreetPoint) => {
      const px = projectWorldToPixel(doc.projection, p);
      return { x: px.x + xOffset, y: px.y };
    },
    [doc.projection, xOffset]
  );

  const clientToStage = useCallback(
    (clientX: number, clientY: number) => {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const sx = (clientX - rect.left - view.x) / view.scale;
      const sy = (clientY - rect.top - view.y) / view.scale;
      const logicalX = sx - xOffset;
      const world = unprojectDisplayToWorld(doc.projection, sx, sy, wideFrame);
      return { sx, sy, logicalX, world };
    },
    [doc.projection, view.scale, view.x, view.y, wideFrame, xOffset]
  );

  const finishDraftPolygon = useCallback(() => {
    if (draftPoly.length < 3) return;
    const newId = `blk-${doc.sceneId.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
    commitDoc((prev) => ({
      ...prev,
      blocks: [
        ...prev.blocks,
        {
          id: newId,
          label: `新阻挡 ${prev.blocks.length + 1}`,
          layer: 0,
          paddingMode: 'raw',
          points: draftPoly.map(([x, y]) => [Number(x.toFixed(2)), Number(y.toFixed(2))]),
        },
      ],
    }));
    setSelected({ kind: 'block', id: newId });
    setDraftPoly([]);
  }, [commitDoc, doc.sceneId, draftPoly]);

  const handleViewportWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = Math.exp(-e.deltaY * 0.0012);
    setView((v) => {
      const nextScale = Math.min(3, Math.max(0.35, v.scale * factor));
      const ratio = nextScale / v.scale;
      return {
        scale: nextScale,
        x: mx - (mx - v.x) * ratio,
        y: my - (my - v.y) * ratio,
      };
    });
  };

  const handleViewportMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && tool === 'select' && e.target === e.currentTarget)) {
      setPanning(true);
      panStartRef.current = { mx: e.clientX, my: e.clientY, vx: view.x, vy: view.y };
      return;
    }
    if (e.button !== 0 || tool === 'select') return;
    const hit = clientToStage(e.clientX, e.clientY);
    if (!hit) return;
    const wx = Number(hit.world.x.toFixed(2));
    const wy = Number(hit.world.y.toFixed(2));

    if (tool === 'block') {
      setDraftPoly((pts) => [...pts, [wx, wy]]);
    } else if (tool === 'junction') {
      const id = `jnc-${doc.sceneId.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
      commitDoc((prev) => ({
        ...prev,
        junctions: [...prev.junctions, { id, x: wx, y: wy, layer: 0 }],
      }));
      setSelected({ kind: 'junction', id });
    } else if (tool === 'landmark') {
      const id = `lm-${doc.sceneId.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
      commitDoc((prev) => ({
        ...prev,
        landmarks: [
          ...prev.landmarks,
          { id, name: `新地标 ${prev.landmarks.length + 1}`, kind: 'landmark', x: wx, y: wy, layer: 0 },
        ],
      }));
      setSelected({ kind: 'landmark', id });
    } else if (tool === 'spawn') {
      const id = `spn-${doc.sceneId.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
      commitDoc((prev) => ({
        ...prev,
        spawns: [
          ...prev.spawns,
          {
            id,
            name: `新刷新区 ${prev.spawns.length + 1}`,
            kind: 'monster',
            x: wx,
            y: wy,
            radius: 1.5,
            templateId: 'monster-001',
            count: 3,
            layer: 0,
          },
        ],
      }));
      setSelected({ kind: 'spawn', id });
    } else if (tool === 'atmosphere') {
      const id = `atm-${doc.sceneId.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
      commitDoc((prev) => ({
        ...prev,
        atmosphereZones: [
          ...(prev.atmosphereZones ?? []),
          {
            id,
            name: `新氛围区 ${(prev.atmosphereZones?.length ?? 0) + 1}`,
            kind: 'lantern',
            x: wx,
            y: wy,
            radius: 2.2,
            intensity: 0.85,
            layer: 0,
          },
        ],
      }));
      setSelected({ kind: 'atmosphere', id });
    } else if (tool === 'prop') {
      const id = `prp-${doc.sceneId.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
      commitDoc((prev) => ({
        ...prev,
        props: [
          ...(prev.props ?? []),
          {
            id,
            prefabId: activePrefabId,
            x: wx,
            y: wy,
            scale: 1,
            flipX: false,
            layer: 0,
          },
        ],
      }));
      setSelected({ kind: 'prop', id });
    } else if (tool === 'route') {
      if (!routeStart || routeEnd) {
        setRouteStart({ x: wx, y: wy });
        setRouteEnd(null);
        setRoutePath([]);
        setRouteStatus(`起点已设为 (${wx}, ${wy})，请点击终点`);
      } else {
        const end = { x: wx, y: wy };
        const path = findEditorRoute(doc, routeStart, end, 0);
        setRouteEnd(end);
        setRoutePath(path);
        setRouteStatus(path.length > 0 ? `寻路成功：${path.length} 个拐点` : '不可达：起点/终点越界或被阻挡隔断');
      }
    }
  };

  const handleViewportMouseMove = (e: React.MouseEvent) => {
    if (dragVertex) {
      const hit = clientToStage(e.clientX, e.clientY);
      if (hit) {
        const nx = Number(hit.world.x.toFixed(2));
        const ny = Number(hit.world.y.toFixed(2));
        setDoc((prev) => ({
          ...prev,
          blocks: prev.blocks.map((b) =>
            b.id === dragVertex.blockId
              ? {
                  ...b,
                  points: b.points.map((pt, idx) => (idx === dragVertex.index ? [nx, ny] : pt)),
                }
              : b
          ),
        }));
      }
      return;
    }
    if (panning && panStartRef.current) {
      const p = panStartRef.current;
      setView((v) => ({ ...v, x: p.vx + (e.clientX - p.mx), y: p.vy + (e.clientY - p.my) }));
      return;
    }
    const hit = clientToStage(e.clientX, e.clientY);
    if (hit) {
      setCursor({ px: Math.round(hit.logicalX), py: Math.round(hit.sy), wx: hit.world.x, wy: hit.world.y });
    }
  };

  const handleViewportMouseUp = () => {
    if (dragVertex) {
      setUndoStack((stack) => [...stack.slice(-39), dragVertex.before]);
      setRedoStack([]);
      setExportResult(null);
      setDragVertex(null);
    }
    setPanning(false);
    panStartRef.current = null;
  };

  const handleValidateAndExport = () => {
    setExportResult(exportDualPayloads(doc));
  };

  const applyRegionMetaPayload = useCallback(
    (raw: unknown, sourceLabel: string): boolean => {
      const res = importRegionMetaToEditorDocument(raw as RegionMetaV1);
      if (!res.ok || !res.doc) {
        setRegionMetaErrors(res.issues);
        setRegionMetaFetchError('');
        return false;
      }
      const meta = raw as RegionMetaV1;
      setRegionMetaErrors([]);
      setRegionMetaFetchError('');
      commitDoc(() => res.doc!);
      setSelected(null);
      setDraftPoly([]);
      setRouteStart(null);
      setRouteEnd(null);
      setRoutePath([]);
      setRouteStatus('');
      setPreviewSyncMsg('');
      setWideFrame((res.doc.projection.reviewWidth || res.doc.projection.width) > res.doc.projection.width);
      setRegionMetaInfo({
        source: sourceLabel,
        regionId: meta.regionId,
        regionName: meta.name || meta.regionId,
        revision: meta.revision,
        chunkCount: meta.chunks.length,
        blockCount: res.doc.blocks.length,
      });
      return true;
    },
    [commitDoc]
  );

  const handleResetToA01 = useCallback(() => {
    commitDoc(() => createA01EditorDocument());
    setSelected(null);
    setDraftPoly([]);
    setRouteStart(null);
    setRouteEnd(null);
    setRoutePath([]);
    setRouteStatus('');
    setPreviewSyncMsg('');
    setWideFrame(true);
    setRegionMetaInfo(null);
    setRegionMetaErrors([]);
    setRegionMetaFetchError('');
  }, [commitDoc]);

  const handleImportRegionMetaFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      try {
        const parsed: unknown = JSON.parse(text);
        applyRegionMetaPayload(parsed, file.name);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setRegionMetaErrors([]);
        setRegionMetaFetchError(`解析 region.meta.json 文件失败 (${file.name})：${msg}`);
      }
    });
    e.target.value = '';
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (parsed && parsed.schema === 'legendary.region.meta.v1') {
          applyRegionMetaPayload(parsed, file.name);
          return;
        }
        const candidate = parsed as unknown as MapEditorDocument;
        if (candidate && candidate.sceneId && candidate.projection && Array.isArray(candidate.blocks)) {
          commitDoc(() => candidate);
          setSelected(null);
          setRegionMetaInfo(null);
          setRegionMetaErrors([]);
          setRegionMetaFetchError('');
        } else {
          setRegionMetaErrors([]);
          setRegionMetaFetchError(`导入源 JSON 失败 (${file.name})：缺少必需字段 sceneId / projection / blocks`);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setRegionMetaErrors([]);
        setRegionMetaFetchError(`解析 JSON 文件失败 (${file.name})：${msg}`);
      }
    });
    e.target.value = '';
  };

  // 支持通过 URL 参数 ?editor=map&meta=/visual-a01/regions/.../region.meta.json 自动拉取并加载
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const metaUrl = params.get('meta')?.trim();
    if (!metaUrl) return;
    let cancelled = false;
    void fetch(metaUrl)
      .then(async (resp) => {
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} ${resp.statusText || '请求失败'}`);
        }
        return (await resp.json()) as unknown;
      })
      .then((json) => {
        if (cancelled) return;
        applyRegionMetaPayload(json, metaUrl);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        setRegionMetaErrors([]);
        setRegionMetaFetchError(`自动加载 region.meta.json 失败 (${metaUrl})：${msg}`);
      });
    return () => {
      cancelled = true;
    };
  }, [applyRegionMetaPayload]);

  useEffect(() => {
    if (windPreviewState !== 'playing') return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      setWindClock((t) => t + dt);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [windPreviewState]);

  const editorWindZones = useMemo<LocalWindZone[]>(() => {
    const ppm = doc.projection.width / doc.projection.worldWidth;
    return (doc.atmosphereZones ?? [])
      .filter((az) => az.kind === 'wind')
      .map((az) => {
        const p = projectWorldToPixel(doc.projection, az);
        return { id: az.id, x: p.x + xOffset, y: p.y, radiusPx: az.radius * ppm, intensity: az.intensity };
      });
  }, [doc.atmosphereZones, doc.projection, xOffset]);

  const windVectors = useMemo(() => {
    if (!layers.atmosphere || windPreviewState === 'off') return [];
    const cfg = {
      ...DEFAULT_WIND_CONFIG,
      enabled: true,
      directionRad: (windAngleDeg * Math.PI) / 180,
      strength: windStrength,
    };
    const out: Array<{ x1: number; y1: number; x2: number; y2: number; gust: number }> = [];
    for (let gy = 140; gy < imgHeight - 80; gy += 130) {
      for (let gx = 160; gx < imgWidth - 120; gx += 180) {
        const s = sampleWindField(gx, gy, windClock, cfg, editorWindZones);
        const len = 14 + s.gust * 26;
        out.push({
          x1: gx,
          y1: gy,
          x2: gx + Math.cos(cfg.directionRad) * len,
          y2: gy + Math.sin(cfg.directionRad) * len,
          gust: s.gust,
        });
      }
    }
    return out;
  }, [editorWindZones, imgHeight, imgWidth, layers.atmosphere, windAngleDeg, windClock, windPreviewState, windStrength]);

  const boundsPolySvg = useMemo(() => {
    const [minX, minY, maxX, maxY] = doc.bounds;
    return [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ]
      .map((pt) => {
        const s = worldToSvg(pt);
        return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
      })
      .join(' ');
  }, [doc.bounds, worldToSvg]);

  const deleteSelected = () => {
    if (!selected) return;
    commitDoc((prev) => {
      if (selected.kind === 'block') return { ...prev, blocks: prev.blocks.filter((b) => b.id !== selected.id) };
      if (selected.kind === 'junction')
        return { ...prev, junctions: prev.junctions.filter((j) => j.id !== selected.id) };
      if (selected.kind === 'landmark')
        return { ...prev, landmarks: prev.landmarks.filter((l) => l.id !== selected.id) };
      if (selected.kind === 'atmosphere')
        return { ...prev, atmosphereZones: (prev.atmosphereZones ?? []).filter((a) => a.id !== selected.id) };
      if (selected.kind === 'prop')
        return { ...prev, props: (prev.props ?? []).filter((pr) => pr.id !== selected.id) };
      return { ...prev, spawns: prev.spawns.filter((s) => s.id !== selected.id) };
    });
    setSelected(null);
  };

  const selectedBlock = selected?.kind === 'block' ? doc.blocks.find((b) => b.id === selected.id) : null;
  const selectedJunction = selected?.kind === 'junction' ? doc.junctions.find((j) => j.id === selected.id) : null;
  const selectedLandmark = selected?.kind === 'landmark' ? doc.landmarks.find((l) => l.id === selected.id) : null;
  const selectedSpawn = selected?.kind === 'spawn' ? doc.spawns.find((s) => s.id === selected.id) : null;
  const selectedAtmosphere =
    selected?.kind === 'atmosphere' ? (doc.atmosphereZones ?? []).find((a) => a.id === selected.id) : null;
  const selectedProp = selected?.kind === 'prop' ? (doc.props ?? []).find((pr) => pr.id === selected.id) : null;

  return (
    <div className="map-editor">
      <header className="map-editor-topbar">
        <h1>地图编辑器 P1</h1>
        <span data-testid="editor-region-status">
          {regionMetaInfo
            ? `${regionMetaInfo.regionName} · ${regionMetaInfo.revision} · ${regionMetaInfo.chunkCount}块/${doc.blocks.length}阻挡`
            : `${doc.sceneId} · ${doc.revision}`}
        </span>
        <span className="sep" />
        <button aria-pressed={tool === 'select'} onClick={() => setTool('select')}>选择 / 拖顶点</button>
        <button aria-pressed={tool === 'block'} onClick={() => setTool('block')}>画阻挡多边形</button>
        <button aria-pressed={tool === 'junction'} onClick={() => setTool('junction')}>放路点</button>
        <button aria-pressed={tool === 'landmark'} onClick={() => setTool('landmark')}>放地标/出生</button>
        <button aria-pressed={tool === 'spawn'} onClick={() => setTool('spawn')}>放刷新区</button>
        <button aria-pressed={tool === 'atmosphere'} onClick={() => setTool('atmosphere')}>放氛围区</button>
        <button aria-pressed={tool === 'prop'} onClick={() => setTool('prop')}>放素材摆件</button>
        <button aria-pressed={tool === 'route'} onClick={() => setTool('route')}>寻路测试</button>
        {tool === 'block' && draftPoly.length >= 3 && (
          <button onClick={finishDraftPolygon}>完成闭合 ({draftPoly.length}点)</button>
        )}
        <span className="sep" />
        <button aria-pressed={wideFrame} onClick={() => setWideFrame((v) => !v)}>
          {wideFrame
            ? `宽画幅 ${doc.projection.reviewWidth || doc.projection.width}`
            : `基准画幅 ${doc.projection.width}`}
        </button>
        <button disabled={undoStack.length === 0} onClick={handleUndo}>撤销</button>
        <button disabled={redoStack.length === 0} onClick={handleRedo}>重做</button>
        <span className="spacer" />
        <input
          ref={regionMetaInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={handleImportRegionMetaFile}
        />
        <button onClick={() => regionMetaInputRef.current?.click()}>导入 region.meta.json</button>
        <input ref={fileInputRef} type="file" accept=".json" style={{ display: 'none' }} onChange={handleImportJson} />
        <button onClick={() => fileInputRef.current?.click()}>导入源 JSON</button>
        <button onClick={handleResetToA01}>{regionMetaInfo ? '切回内置 A01' : '重置 A01'}</button>
        <a className="btn-link" href="?preview=a01&art=props&hero=qingshan&rev=v5">V5 实走预览</a>
        <a className="btn-link" href="?preview=world">大世界预览</a>
      </header>

      <div className="map-editor-body">
        {/* 左栏：图层与对象树 */}
        <aside className="map-editor-panel left">
          <section className="map-editor-section">
            <h2>图层开关</h2>
            <div className="map-editor-layers">
              {LAYER_LABELS.map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={layers[item.id]}
                    onChange={(e) => setLayers((prev) => ({ ...prev, [item.id]: e.target.checked }))}
                  />
                  {item.label}
                </label>
              ))}
            </div>
          </section>

          <section className="map-editor-section">
            <h2>阻挡区 ({doc.blocks.length})</h2>
            <div className="map-editor-list">
              {doc.blocks.map((b) => (
                <button
                  key={b.id}
                  aria-pressed={selected?.kind === 'block' && selected.id === b.id}
                  onClick={() => setSelected({ kind: 'block', id: b.id })}
                >
                  <span>{b.label}</span>
                  <span className="tag">{b.points.length}点</span>
                </button>
              ))}
            </div>
          </section>

          <section className="map-editor-section">
            <h2>地标与入口 ({doc.landmarks.length})</h2>
            <div className="map-editor-list">
              {doc.landmarks.map((lm) => (
                <button
                  key={lm.id}
                  aria-pressed={selected?.kind === 'landmark' && selected.id === lm.id}
                  onClick={() => setSelected({ kind: 'landmark', id: lm.id })}
                >
                  <span>{lm.name}</span>
                  <span className="tag">{lm.kind}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="map-editor-section">
            <h2>NPC / 刷怪区 ({doc.spawns.length})</h2>
            <div className="map-editor-list">
              {doc.spawns.map((sp) => (
                <button
                  key={sp.id}
                  aria-pressed={selected?.kind === 'spawn' && selected.id === sp.id}
                  onClick={() => setSelected({ kind: 'spawn', id: sp.id })}
                >
                  <span>{sp.name}</span>
                  <span className="tag">{sp.kind}×{sp.count}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="map-editor-section">
            <h2>素材摆件库 P2 ({WORLD_PROP_CATALOG.length})</h2>
            <div className="map-editor-list">
              {WORLD_PROP_CATALOG.map((pf) => (
                <button
                  key={pf.id}
                  aria-pressed={tool === 'prop' && activePrefabId === pf.id}
                  onClick={() => {
                    setActivePrefabId(pf.id);
                    setTool('prop');
                  }}
                >
                  <span>{pf.name}</span>
                  <span className="tag">{pf.category}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="map-editor-section">
            <h2>动态氛围区 ({(doc.atmosphereZones ?? []).length})</h2>
            <div className="map-editor-list">
              {(doc.atmosphereZones ?? []).map((az) => (
                <button
                  key={az.id}
                  aria-pressed={selected?.kind === 'atmosphere' && selected.id === az.id}
                  onClick={() => setSelected({ kind: 'atmosphere', id: az.id })}
                >
                  <span>{az.name}</span>
                  <span className="tag">{az.kind}</span>
                </button>
              ))}
            </div>
          </section>
        </aside>

        {/* 中央交互画布 */}
        <main
          ref={viewportRef}
          className={`map-editor-viewport ${tool !== 'select' ? 'tool-draw' : ''} ${panning ? 'dragging' : ''}`}
          onWheel={handleViewportWheel}
          onMouseDown={handleViewportMouseDown}
          onMouseMove={handleViewportMouseMove}
          onMouseUp={handleViewportMouseUp}
          onMouseLeave={handleViewportMouseUp}
          onDoubleClick={() => { if (tool === 'block') finishDraftPolygon(); }}
        >
          {(regionMetaFetchError || regionMetaErrors.length > 0) && (
            <div
              role="alert"
              data-testid="region-meta-error-banner"
              className="map-editor-issues"
              style={{
                position: 'absolute',
                top: 10,
                left: 10,
                right: 10,
                zIndex: 20,
                maxHeight: 220,
                overflowY: 'auto',
                marginTop: 0,
                padding: 8,
                background: 'rgba(30, 14, 12, 0.94)',
                border: '1px solid #b84a39',
                borderRadius: 4,
              }}
              onMouseDown={(ev) => ev.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ color: '#ffb8a8' }}>
                  region.meta.json 契约校验未通过（已拒绝加载）
                </strong>
                <button
                  onClick={() => {
                    setRegionMetaErrors([]);
                    setRegionMetaFetchError('');
                  }}
                >
                  关闭提示
                </button>
              </div>
              {regionMetaFetchError && <div className="map-editor-issue">{regionMetaFetchError}</div>}
              {regionMetaErrors.map((issue, idx) => (
                <div key={`${issue.code}-${issue.field}-${idx}`} className="map-editor-issue">
                  [{issue.code}] ({issue.field}) {issue.message}
                </div>
              ))}
            </div>
          )}
          <div
            className="map-editor-stage"
            style={{
              width: imgWidth,
              height: imgHeight,
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            }}
          >
            {layers.scene && (
              <img src={doc.assets.scene} alt="地图底图" width={imgWidth} height={imgHeight} />
            )}
            {layers.height && (
              <img
                src={doc.assets.height}
                alt="高度遮挡图"
                width={imgWidth}
                height={imgHeight}
                style={{ opacity: 0.45, mixBlendMode: 'screen' }}
              />
            )}
            {layers.light && (
              <img
                src={doc.assets.light}
                alt="光照参考图"
                width={imgWidth}
                height={imgHeight}
                style={{ opacity: 0.42, mixBlendMode: 'multiply' }}
              />
            )}

            <svg width={imgWidth} height={imgHeight}>
              {layers.bounds && (
                <polygon
                  points={boundsPolySvg}
                  fill="none"
                  stroke="#5ec8e8"
                  strokeWidth={2}
                  strokeDasharray="8 5"
                  pointerEvents="none"
                />
              )}

              {layers.blocks &&
                doc.blocks.map((b) => {
                  const isSel = selected?.kind === 'block' && selected.id === b.id;
                  const pts = b.points
                    .map(([x, y]) => {
                      const s = worldToSvg({ x, y });
                      return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <g key={b.id}>
                      <polygon
                        points={pts}
                        fill={isSel ? 'rgba(235, 92, 66, 0.42)' : 'rgba(204, 68, 52, 0.25)'}
                        stroke={isSel ? '#ffd36e' : '#e46350'}
                        strokeWidth={isSel ? 2.5 : 1.5}
                        onClick={(ev) => {
                          if (tool !== 'select') return;
                          ev.stopPropagation();
                          setSelected({ kind: 'block', id: b.id });
                        }}
                      />
                      {isSel &&
                        tool === 'select' &&
                        b.points.map(([vx, vy], idx) => {
                          const s = worldToSvg({ x: vx, y: vy });
                          return (
                            <circle
                              key={`${b.id}-v-${idx}`}
                              cx={s.x}
                              cy={s.y}
                              r={6}
                              fill="#ffe27a"
                              stroke="#26180a"
                              strokeWidth={2}
                              style={{ cursor: 'move' }}
                              onMouseDown={(ev) => {
                                ev.stopPropagation();
                                setDragVertex({ blockId: b.id, index: idx, before: doc });
                              }}
                            />
                          );
                        })}
                    </g>
                  );
                })}

              {layers.atmosphere &&
                (doc.atmosphereZones ?? []).map((az) => {
                  const s = worldToSvg(az);
                  const isSel = selected?.kind === 'atmosphere' && selected.id === az.id;
                  const rx = az.radius * (doc.projection.width / doc.projection.worldWidth) * 0.7;
                  const fill =
                    az.kind === 'water'
                      ? 'rgba(54, 168, 212, 0.24)'
                      : az.kind === 'wind'
                        ? 'rgba(130, 224, 170, 0.20)'
                        : 'rgba(255, 196, 88, 0.24)';
                  const stroke =
                    isSel
                      ? '#fff2a6'
                      : az.kind === 'water'
                        ? '#56c8f2'
                        : az.kind === 'wind'
                          ? '#7de0a8'
                          : '#ffb84d';
                  return (
                    <g
                      key={az.id}
                      onClick={(ev) => {
                        if (tool !== 'select') return;
                        ev.stopPropagation();
                        setSelected({ kind: 'atmosphere', id: az.id });
                      }}
                    >
                      <ellipse
                        cx={s.x}
                        cy={s.y}
                        rx={rx}
                        ry={rx * 0.55}
                        fill={fill}
                        stroke={stroke}
                        strokeDasharray="6 4"
                        strokeWidth={isSel ? 2.5 : 1.5}
                      />
                      <text x={s.x} y={s.y + 4} textAnchor="middle" fill="#fff3d6" fontSize={11}>
                        {az.name}
                      </text>
                    </g>
                  );
                })}

              {windVectors.length > 0 && (
                <g pointerEvents="none" opacity={0.75}>
                  {windVectors.map((v, idx) => (
                    <g key={`wv-${idx}`}>
                      <line
                        x1={v.x1}
                        y1={v.y1}
                        x2={v.x2}
                        y2={v.y2}
                        stroke={v.gust > 0.65 ? '#aef5d2' : '#65b89a'}
                        strokeWidth={1.5 + v.gust * 1.4}
                      />
                      <circle cx={v.x2} cy={v.y2} r={2.2} fill="#d6ffea" />
                    </g>
                  ))}
                </g>
              )}

              {draftPoly.length > 0 && (
                <polyline
                  points={draftPoly
                    .map(([x, y]) => {
                      const s = worldToSvg({ x, y });
                      return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                    })
                    .join(' ')}
                  fill="rgba(255, 200, 92, 0.2)"
                  stroke="#ffd36e"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  pointerEvents="none"
                />
              )}

              {layers.junctions &&
                doc.junctions.map((j) => {
                  const s = worldToSvg(j);
                  const isSel = selected?.kind === 'junction' && selected.id === j.id;
                  return (
                    <circle
                      key={j.id}
                      cx={s.x}
                      cy={s.y}
                      r={isSel ? 7 : 5}
                      fill={isSel ? '#ffe27a' : '#7ae3ff'}
                      stroke="#111"
                      strokeWidth={1.5}
                      onClick={(ev) => {
                        if (tool !== 'select') return;
                        ev.stopPropagation();
                        setSelected({ kind: 'junction', id: j.id });
                      }}
                    />
                  );
                })}

              {layers.spawns &&
                doc.spawns.map((sp) => {
                  const s = worldToSvg(sp);
                  const isSel = selected?.kind === 'spawn' && selected.id === sp.id;
                  const rx = sp.radius * (doc.projection.width / doc.projection.worldWidth) * 0.7;
                  return (
                    <g
                      key={sp.id}
                      onClick={(ev) => {
                        if (tool !== 'select') return;
                        ev.stopPropagation();
                        setSelected({ kind: 'spawn', id: sp.id });
                      }}
                    >
                      <ellipse
                        cx={s.x}
                        cy={s.y}
                        rx={rx}
                        ry={rx * 0.55}
                        fill={sp.kind === 'monster' ? 'rgba(240, 120, 60, 0.22)' : 'rgba(98, 224, 152, 0.22)'}
                        stroke={isSel ? '#ffd36e' : sp.kind === 'monster' ? '#f08242' : '#62e098'}
                        strokeWidth={isSel ? 2.5 : 1.5}
                      />
                      <text x={s.x} y={s.y - 8} textAnchor="middle" fill="#fff2d6" fontSize={12}>
                        {sp.name}
                      </text>
                    </g>
                  );
                })}

              {layers.landmarks &&
                doc.landmarks.map((lm) => {
                  const s = worldToSvg(lm);
                  const isSel = selected?.kind === 'landmark' && selected.id === lm.id;
                  return (
                    <g
                      key={lm.id}
                      onClick={(ev) => {
                        if (tool !== 'select') return;
                        ev.stopPropagation();
                        setSelected({ kind: 'landmark', id: lm.id });
                      }}
                    >
                      <circle
                        cx={s.x}
                        cy={s.y}
                        r={isSel ? 9 : 7}
                        fill={lm.kind === 'spawn' ? '#4de298' : lm.kind === 'portal' ? '#c880ff' : '#f3c669'}
                        stroke="#18130d"
                        strokeWidth={2}
                      />
                      <text x={s.x} y={s.y - 12} textAnchor="middle" fill="#fff6e0" fontSize={13} fontWeight="bold">
                        {lm.name}
                      </text>
                    </g>
                  );
                })}

              {(doc.props ?? []).map((pr) => {
                const s = worldToSvg(pr);
                const def = getPropPrefab(pr.prefabId as WorldPropPrefabId);
                const isSel = selected?.kind === 'prop' && selected.id === pr.id;
                return (
                  <g
                    key={pr.id}
                    onClick={(ev) => {
                      if (tool !== 'select') return;
                      ev.stopPropagation();
                      setSelected({ kind: 'prop', id: pr.id });
                    }}
                  >
                    <rect
                      x={s.x - 16}
                      y={s.y - 24}
                      width={32}
                      height={24}
                      rx={4}
                      fill="rgba(78, 138, 92, 0.45)"
                      stroke={isSel ? '#ffe27a' : '#8ae0a2'}
                      strokeWidth={isSel ? 2.2 : 1.3}
                    />
                    <circle cx={s.x} cy={s.y} r={3.5} fill="#ffe27a" />
                    <text x={s.x} y={s.y - 28} textAnchor="middle" fill="#e6ffe8" fontSize={11}>
                      {def.name}
                    </text>
                  </g>
                );
              })}

              {routeStart && (
                <g pointerEvents="none">
                  {routePath.length > 0 && (
                    <polyline
                      points={[routeStart, ...routePath]
                        .map((pt) => {
                          const s = worldToSvg(pt);
                          return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                        })
                        .join(' ')}
                      fill="none"
                      stroke="#5aff9c"
                      strokeWidth={3.5}
                    />
                  )}
                  <circle
                    cx={worldToSvg(routeStart).x}
                    cy={worldToSvg(routeStart).y}
                    r={6}
                    fill="#5aff9c"
                    stroke="#0d2616"
                    strokeWidth={2}
                  />
                  {routeEnd && (
                    <circle
                      cx={worldToSvg(routeEnd).x}
                      cy={worldToSvg(routeEnd).y}
                      r={6}
                      fill="#ff785a"
                      stroke="#2a0f0a"
                      strokeWidth={2}
                    />
                  )}
                </g>
              )}
            </svg>
          </div>
        </main>

        {/* 右栏：属性编辑 + 校验与双端同源导出 */}
        <aside className="map-editor-panel right">
          <section className="map-editor-section">
            <h2>选中对象属性</h2>
            {!selected && <div style={{ color: '#9c8f79' }}>点击左栏或画布对象查看并编辑属性</div>}

            {selectedBlock && (
              <div>
                <div className="map-editor-field">
                  <label>稳定 ID</label>
                  <input
                    value={selectedBlock.id}
                    onChange={(e) => {
                      const val = e.target.value;
                      commitDoc((p) => ({
                        ...p,
                        blocks: p.blocks.map((b) => (b.id === selectedBlock.id ? { ...b, id: val } : b)),
                      }));
                      setSelected({ kind: 'block', id: val });
                    }}
                  />
                </div>
                <div className="map-editor-field">
                  <label>名称 / 备注</label>
                  <input
                    value={selectedBlock.label}
                    onChange={(e) =>
                      commitDoc((p) => ({
                        ...p,
                        blocks: p.blocks.map((b) => (b.id === selectedBlock.id ? { ...b, label: e.target.value } : b)),
                      }))
                    }
                  />
                </div>
                <div className="map-editor-field">
                  <label>余量模式（协作约定）</label>
                  <select
                    value={selectedBlock.paddingMode ?? 'raw'}
                    onChange={(e) =>
                      commitDoc((p) => ({
                        ...p,
                        blocks: p.blocks.map((b) =>
                          b.id === selectedBlock.id
                            ? { ...b, paddingMode: e.target.value as 'pre-padded' | 'raw' }
                            : b
                        ),
                      }))
                    }
                  >
                    <option value="pre-padded">已留脚点半径 (pre-padded)</option>
                    <option value="raw">原始障碍 (raw)</option>
                  </select>
                </div>
                <div className="map-editor-field">
                  <label>顶点数：{selectedBlock.points.length}（选中时可直接在画布拖拽金色顶点微调）</label>
                </div>
                <button onClick={deleteSelected}>删除阻挡区</button>
              </div>
            )}

            {selectedJunction && (
              <div>
                <div className="map-editor-field">
                  <label>稳定 ID</label>
                  <input value={selectedJunction.id} readOnly />
                </div>
                <div className="map-editor-row">
                  <div className="map-editor-field">
                    <label>X (米)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={selectedJunction.x}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          junctions: p.junctions.map((j) =>
                            j.id === selectedJunction.id ? { ...j, x: Number(e.target.value) } : j
                          ),
                        }))
                      }
                    />
                  </div>
                  <div className="map-editor-field">
                    <label>Y (米)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={selectedJunction.y}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          junctions: p.junctions.map((j) =>
                            j.id === selectedJunction.id ? { ...j, y: Number(e.target.value) } : j
                          ),
                        }))
                      }
                    />
                  </div>
                </div>
                <button onClick={deleteSelected}>删除路点</button>
              </div>
            )}

            {selectedLandmark && (
              <div>
                <div className="map-editor-field">
                  <label>稳定 ID</label>
                  <input value={selectedLandmark.id} readOnly />
                </div>
                <div className="map-editor-field">
                  <label>名称</label>
                  <input
                    value={selectedLandmark.name}
                    onChange={(e) =>
                      commitDoc((p) => ({
                        ...p,
                        landmarks: p.landmarks.map((l) =>
                          l.id === selectedLandmark.id ? { ...l, name: e.target.value } : l
                        ),
                      }))
                    }
                  />
                </div>
                <div className="map-editor-field">
                  <label>类型</label>
                  <select
                    value={selectedLandmark.kind}
                    onChange={(e) =>
                      commitDoc((p) => ({
                        ...p,
                        landmarks: p.landmarks.map((l) =>
                          l.id === selectedLandmark.id
                            ? { ...l, kind: e.target.value as 'spawn' | 'landmark' | 'portal' }
                            : l
                        ),
                      }))
                    }
                  >
                    <option value="spawn">出生点 (spawn)</option>
                    <option value="landmark">地标 (landmark)</option>
                    <option value="portal">跨区入口 (portal)</option>
                  </select>
                </div>
                <div className="map-editor-row">
                  <div className="map-editor-field">
                    <label>X (米)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={selectedLandmark.x}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          landmarks: p.landmarks.map((l) =>
                            l.id === selectedLandmark.id ? { ...l, x: Number(e.target.value) } : l
                          ),
                        }))
                      }
                    />
                  </div>
                  <div className="map-editor-field">
                    <label>Y (米)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={selectedLandmark.y}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          landmarks: p.landmarks.map((l) =>
                            l.id === selectedLandmark.id ? { ...l, y: Number(e.target.value) } : l
                          ),
                        }))
                      }
                    />
                  </div>
                </div>
                <button onClick={deleteSelected}>删除地标</button>
              </div>
            )}

            {selectedSpawn && (
              <div>
                <div className="map-editor-field">
                  <label>名称</label>
                  <input
                    value={selectedSpawn.name}
                    onChange={(e) =>
                      commitDoc((p) => ({
                        ...p,
                        spawns: p.spawns.map((s) =>
                          s.id === selectedSpawn.id ? { ...s, name: e.target.value } : s
                        ),
                      }))
                    }
                  />
                </div>
                <div className="map-editor-row">
                  <div className="map-editor-field">
                    <label>类型</label>
                    <select
                      value={selectedSpawn.kind}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          spawns: p.spawns.map((s) =>
                            s.id === selectedSpawn.id ? { ...s, kind: e.target.value as 'npc' | 'monster' } : s
                          ),
                        }))
                      }
                    >
                      <option value="npc">NPC</option>
                      <option value="monster">怪物</option>
                    </select>
                  </div>
                  <div className="map-editor-field">
                    <label>数量</label>
                    <input
                      type="number"
                      min={1}
                      value={selectedSpawn.count}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          spawns: p.spawns.map((s) =>
                            s.id === selectedSpawn.id ? { ...s, count: Math.max(1, Number(e.target.value)) } : s
                          ),
                        }))
                      }
                    />
                  </div>
                </div>
                <button onClick={deleteSelected}>删除刷新区</button>
              </div>
            )}

            {selectedAtmosphere && (
              <div>
                <div className="map-editor-field">
                  <label>氛围区名称</label>
                  <input
                    value={selectedAtmosphere.name}
                    onChange={(e) =>
                      commitDoc((p) => ({
                        ...p,
                        atmosphereZones: (p.atmosphereZones ?? []).map((a) =>
                          a.id === selectedAtmosphere.id ? { ...a, name: e.target.value } : a
                        ),
                      }))
                    }
                  />
                </div>
                <div className="map-editor-row">
                  <div className="map-editor-field">
                    <label>类型</label>
                    <select
                      value={selectedAtmosphere.kind}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          atmosphereZones: (p.atmosphereZones ?? []).map((a) =>
                            a.id === selectedAtmosphere.id
                              ? { ...a, kind: e.target.value as 'water' | 'wind' | 'lantern' }
                              : a
                          ),
                        }))
                      }
                    >
                      <option value="lantern">夜灯暖光 (lantern)</option>
                      <option value="water">水域波纹 (water)</option>
                      <option value="wind">植被风动 (wind)</option>
                    </select>
                  </div>
                  <div className="map-editor-field">
                    <label>半径 (米)</label>
                    <input
                      type="number"
                      step="0.2"
                      min="0.5"
                      value={selectedAtmosphere.radius}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          atmosphereZones: (p.atmosphereZones ?? []).map((a) =>
                            a.id === selectedAtmosphere.id ? { ...a, radius: Math.max(0.5, Number(e.target.value)) } : a
                          ),
                        }))
                      }
                    />
                  </div>
                </div>
                <button onClick={deleteSelected}>删除氛围区</button>
              </div>
            )}

            {selectedProp && (
              <div>
                <div className="map-editor-field">
                  <label>素材预制体</label>
                  <select
                    value={selectedProp.prefabId}
                    onChange={(e) =>
                      commitDoc((p) => ({
                        ...p,
                        props: (p.props ?? []).map((pr) =>
                          pr.id === selectedProp.id ? { ...pr, prefabId: e.target.value } : pr
                        ),
                      }))
                    }
                  >
                    {WORLD_PROP_CATALOG.map((pf) => (
                      <option key={pf.id} value={pf.id}>
                        {pf.name} ({pf.category})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="map-editor-row">
                  <div className="map-editor-field">
                    <label>缩放</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.5"
                      max="2"
                      value={selectedProp.scale ?? 1}
                      onChange={(e) =>
                        commitDoc((p) => ({
                          ...p,
                          props: (p.props ?? []).map((pr) =>
                            pr.id === selectedProp.id ? { ...pr, scale: Number(e.target.value) } : pr
                          ),
                        }))
                      }
                    />
                  </div>
                  <div className="map-editor-field">
                    <label>水平翻转</label>
                    <button
                      onClick={() =>
                        commitDoc((p) => ({
                          ...p,
                          props: (p.props ?? []).map((pr) =>
                            pr.id === selectedProp.id ? { ...pr, flipX: !pr.flipX } : pr
                          ),
                        }))
                      }
                    >
                      {selectedProp.flipX ? '已翻转' : '正向'}
                    </button>
                  </div>
                </div>
                <button onClick={deleteSelected}>删除摆件</button>
              </div>
            )}
          </section>

          {(regionMetaInfo || regionMetaFetchError || regionMetaErrors.length > 0) && (
            <section className="map-editor-section">
              <h2>RegionMeta 导流状态</h2>
              {regionMetaInfo && (
                <div className="map-editor-ok" data-testid="region-meta-loaded">
                  {`已加载：${regionMetaInfo.regionName} (${regionMetaInfo.regionId}) · ${regionMetaInfo.revision}\n` +
                    `分块：${regionMetaInfo.chunkCount} 个 1024×1024 · 阻挡：${doc.blocks.length} · 路点：${doc.junctions.length} · 地标：${doc.landmarks.length}\n` +
                    `来源：${regionMetaInfo.source}`}
                </div>
              )}
              {regionMetaFetchError && <div className="map-editor-issue">{regionMetaFetchError}</div>}
              {regionMetaErrors.length > 0 && (
                <div className="map-editor-issues">
                  {regionMetaErrors.map((issue, idx) => (
                    <div key={`panel-${issue.code}-${issue.field}-${idx}`} className="map-editor-issue">
                      [{issue.code}] {issue.message}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="map-editor-section">
            <h2>{doc.sceneId === 'A01' ? '协作约定对表复核' : '世界契约对表复核'}</h2>
            <div className="map-editor-summary" data-testid="collab-summary">
              {doc.sceneId === 'A01'
                ? `6 点标定最大误差：${collabCheck.maxPixelError}px\n` +
                  `宽画幅 1720 漂移：${collabCheck.maxWideDriftMeters}m\n` +
                  `门洞双向通过：${collabCheck.gatePassable ? '通过' : '失败'} · 墙体拒绝：${collabCheck.wallRejected ? '通过' : '失败'}\n` +
                  `A01 往返闭环：${collabCheck.roundTripPassed ? '通过' : `失败 (${collabCheck.failedLegs.join(', ')})`}`
                : `区域：${doc.name} (${doc.sceneId} · ${doc.revision})\n` +
                  `契约尺度：${(doc.projection.width / doc.projection.worldWidth).toFixed(1)} px/m · 高度 0~${doc.projection.heightRange}m\n` +
                  `画幅切块：${doc.projection.width}×${doc.projection.height} (1024 整数倍)\n` +
                  `导流对象：阻挡 ${doc.blocks.length} · 路点 ${doc.junctions.length} · 地标 ${doc.landmarks.length} · 氛围 ${doc.atmosphereZones?.length ?? 0}`}
            </div>
          </section>

          <section className="map-editor-section">
            <h2>行波风场预览 (P1)</h2>
            <div className="map-editor-row">
              <button aria-pressed={windPreviewState === 'playing'} onClick={() => setWindPreviewState('playing')}>
                播放阵风
              </button>
              <button aria-pressed={windPreviewState === 'paused'} onClick={() => setWindPreviewState('paused')}>
                暂停
              </button>
              <button aria-pressed={windPreviewState === 'off'} onClick={() => setWindPreviewState('off')}>
                关闭
              </button>
            </div>
            <div className="map-editor-field">
              <label>基础风向：{windAngleDeg}°</label>
              <input
                type="range"
                min={0}
                max={359}
                value={windAngleDeg}
                onChange={(e) => setWindAngleDeg(Number(e.target.value))}
              />
            </div>
            <div className="map-editor-field">
              <label>基础风力：{Math.round(windStrength * 100)}%</label>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(windStrength * 100)}
                onChange={(e) => setWindStrength(Number(e.target.value) / 100)}
              />
            </div>
          </section>

          <section className="map-editor-section">
            <h2>校验与双端同源导出</h2>
            <button onClick={handleValidateAndExport}>运行校验并生成双端导出</button>

            {exportResult && !exportResult.ok && (
              <div className="map-editor-issues">
                {exportResult.issues.map((issue, idx) => (
                  <div key={`${issue.code}-${issue.objectId}-${idx}`} className="map-editor-issue">
                    [{issue.code}] {issue.message}
                    {issue.coord ? ` (${issue.coord[0].toFixed(2)}, ${issue.coord[1].toFixed(2)})` : ''}
                  </div>
                ))}
              </div>
            )}

            {exportResult && exportResult.ok && exportResult.client && exportResult.server && (
              <>
                <div className="map-editor-ok" data-testid="export-ok">
                  校验通过 · 同源导航版本：{exportResult.navVersion}
                </div>
                <div className="map-editor-summary">
                  {`客户端包：${exportResult.client.schema}\n` +
                    `  图层：scene / height / light\n` +
                    `  阻挡 ${exportResult.client.blocks.length} · 路点 ${exportResult.client.junctions.length} · 地标 ${exportResult.client.landmarks.length}\n` +
                    `服务端包：${exportResult.server.schema}\n` +
                    `  贴图引用：无（纯权威逻辑）\n` +
                    `  定点单位：1m=${exportResult.server.unitScale} · 刷新区 ${exportResult.server.spawns.length}`}
                </div>
                <div className="map-editor-export-actions">
                  <button
                    onClick={() => {
                      saveEditorExportForWorldPreview(exportResult.client!);
                      setPreviewSyncMsg(`已推送 ${exportResult.navVersion} 至大世界预览（点击顶栏「大世界预览」查看）`);
                    }}
                  >
                    应用到大世界预览
                  </button>
                  <button
                    onClick={() => downloadJson(`${doc.sceneId.toLowerCase()}.client.json`, exportResult.client)}
                  >
                    下载客户端 JSON
                  </button>
                  <button
                    onClick={() => downloadJson(`${doc.sceneId.toLowerCase()}.server.json`, exportResult.server)}
                  >
                    下载服务端 JSON
                  </button>
                  <button onClick={() => downloadJson(`${doc.sceneId.toLowerCase()}.source.json`, doc)}>
                    保存编辑器草稿
                  </button>
                </div>
                {previewSyncMsg && <div className="map-editor-ok">{previewSyncMsg}</div>}
              </>
            )}
          </section>
        </aside>
      </div>

      <footer className="map-editor-statusbar">
        <span>缩放：{Math.round(view.scale * 100)}%</span>
        <span>
          {cursor
            ? `像素 (${cursor.px}, ${cursor.py}) · 世界 (${cursor.wx.toFixed(2)}m, ${cursor.wy.toFixed(2)}m) · 定点 (${quantizeMeter(cursor.wx)}, ${quantizeMeter(cursor.wy)})`
            : '移动鼠标查看像素与世界逻辑坐标'}
        </span>
        {routeStatus && <span>{routeStatus}</span>}
      </footer>
    </div>
  );
}
export default MapEditorApp;
