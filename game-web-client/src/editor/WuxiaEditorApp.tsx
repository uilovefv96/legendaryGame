import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  PRESET_CHARACTER_RECIPES,
  type CharacterRecipeV1,
} from '../data/characterModular';
import {
  checkArtRoleCompatibility,
  cloneWuxiaArt,
  FOUR_STATE_LABELS,
  MOTION_MANIFEST,
  QUALITY_TIER_LABELS,
  validateWuxiaArt,
  VFX_PRESETS,
  WUXIA_ARTS,
  type QualityTierId,
  type WuxiaArtV1,
  type WuxiaFourStateEffect,
  type WuxiaMoveV1,
} from '../data/wuxiaArts';
import {
  assembleModularCharacter,
  type AssembledModularCharacter,
} from '../renderer/three/characterAssembler';
import {
  applyBakedClipToModularActor,
  loadBakedMotionClip,
  type BakedMotionClipV1,
} from '../renderer/three/modularMotionPlayer';
import { WuxiaVfxEngine } from '../renderer/three/wuxiaVfxEngine';
import './wuxiaEditor.css';

const CAMERA_VIEWS = [
  { id: 'iso45', label: '斜视 45° 游戏位', pos: [-2.7, 3.1, 2.9], target: [0, 0.92, 0.55], zoom: 0.95 },
  { id: 'side', label: '侧面看重心步法', pos: [-3.9, 1.05, 0.55], target: [0, 0.95, 0.55], zoom: 1.05 },
  { id: 'front', label: '正前看刀剑轨迹', pos: [0.35, 1.15, 4.1], target: [0, 0.96, 0.4], zoom: 1.0 },
  { id: 'impact', label: '接触落点近景', pos: [-1.8, 1.45, 2.5], target: [0, 1.04, 1.05], zoom: 1.65 },
] as const;

/**
 * 独立可视化武学动作与五段式 VFX 编排台（仅开发态按需挂载，不打入玩家生产包）。
 * 入口：/?editor=wuxia-lab
 */
export function WuxiaEditorApp() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [roleId, setRoleId] = useState<string>(PRESET_CHARACTER_RECIPES[0].id);
  const [artsMap, setArtsMap] = useState<Record<string, WuxiaArtV1>>(() =>
    Object.fromEntries(Object.entries(WUXIA_ARTS).map(([k, v]) => [k, cloneWuxiaArt(v)]))
  );
  const [artId, setArtId] = useState<string>('art_liuyun_sword');
  const [playMode, setPlayMode] = useState<'single' | 'combo'>('single');
  const [moveIndex, setMoveIndex] = useState<number>(0);
  const [effect, setEffect] = useState<WuxiaFourStateEffect>('hit');
  const [quality, setQuality] = useState<QualityTierId>('high');
  const [playing, setPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(1.0);
  const [phase, setPhase] = useState<number>(0.5);
  const [statusText, setStatusText] = useState<string>('正在初始化武学编排台…');
  const [jsonOpen, setJsonOpen] = useState<boolean>(false);
  const [jsonText, setJsonText] = useState<string>('');
  const [jsonErr, setJsonErr] = useState<string | null>(null);

  const role: CharacterRecipeV1 = useMemo(
    () => PRESET_CHARACTER_RECIPES.find((r) => r.id === roleId) ?? PRESET_CHARACTER_RECIPES[0],
    [roleId]
  );
  const art = artsMap[artId] ?? Object.values(artsMap)[0];
  const activeMove: WuxiaMoveV1 = art.moves[Math.min(moveIndex, art.moves.length - 1)] ?? art.moves[0];
  const artErrors = useMemo(() => validateWuxiaArt(art), [art]);
  const compat = useMemo(() => checkArtRoleCompatibility(art, role), [art, role]);

  const actorRef = useRef<AssembledModularCharacter | null>(null);
  const vfxRef = useRef<WuxiaVfxEngine | null>(null);
  const clipsRef = useRef<Map<string, BakedMotionClipV1>>(new Map());
  const cameraApiRef = useRef<{ applyView: (i: number) => void }>({ applyView: () => {} });

  // 实时渲染循环所需的最新状态快照（避免频繁重建 RAF）
  const stateRef = useRef({
    art,
    playMode,
    moveIndex,
    effect,
    quality,
    playing,
    speed,
    phase,
    hitstopLeftMs: 0,
    triggeredContactKey: '',
  });
  stateRef.current.art = art;
  stateRef.current.playMode = playMode;
  stateRef.current.moveIndex = moveIndex;
  stateRef.current.effect = effect;
  stateRef.current.quality = quality;
  stateRef.current.playing = playing;
  stateRef.current.speed = speed;

  // 1. 初始化 Three.js 舞台与五段式 VFX 引擎
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 50);
    const orbit = new OrbitControls(camera, canvas);
    orbit.enableDamping = true;
    orbit.minZoom = 0.35;
    orbit.maxZoom = 6;

    const sun = new THREE.DirectionalLight(0xffe7c2, 2.25);
    sun.position.set(-2.6, 4.8, 3.0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -1.6 });
    const sky = new THREE.HemisphereLight(0xf3ece0, 0x5c5349, 1.4);
    const rim = new THREE.DirectionalLight(0x98c2ea, 1.35);
    rim.position.set(2.4, 2.0, -3.4);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 48),
      new THREE.MeshStandardMaterial({ color: 0x35312c, roughness: 0.94 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const grid = new THREE.GridHelper(4.8, 24, 0x7b6748, 0x453f37);
    grid.position.y = 0.002;

    const vfx = new WuxiaVfxEngine();
    vfxRef.current = vfx;
    scene.add(sun, sky, rim, floor, grid, vfx.group);

    function resize() {
      const w = canvas!.clientWidth || 1;
      const h = canvas!.clientHeight || 1;
      renderer.setSize(w, h, false);
      const aspect = w / h;
      camera.left = -1.35 * aspect;
      camera.right = 1.35 * aspect;
      camera.top = 1.35;
      camera.bottom = -1.35;
      camera.updateProjectionMatrix();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    function applyView(idx: number) {
      const v = CAMERA_VIEWS[idx] ?? CAMERA_VIEWS[0];
      camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
      orbit.target.set(v.target[0], v.target[1], v.target[2]);
      camera.zoom = v.zoom;
      camera.updateProjectionMatrix();
      orbit.update();
    }
    cameraApiRef.current = { applyView };
    applyView(0);

    (canvas as unknown as { __scene?: THREE.Scene }).__scene = scene;

    const scratchDeltas: Record<string, THREE.Quaternion> = {};
    const gripVec = new THREE.Vector3();
    const tipVec = new THREE.Vector3();
    let lastNow = performance.now();
    let uiSyncTick = 0;
    let raf = 0;

    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      const dtMs = Math.min(50, now - lastNow);
      lastNow = now;
      const st = stateRef.current;
      const curMove = st.art.moves[Math.min(st.moveIndex, st.art.moves.length - 1)] ?? st.art.moves[0];
      const clip = clipsRef.current.get(curMove.motionId);
      const actor = actorRef.current;
      const engine = vfxRef.current;

      if (actor && clip && engine) {
        let advanced = false;
        if (st.playing) {
          if (st.hitstopLeftMs > 0) {
            st.hitstopLeftMs = Math.max(0, st.hitstopLeftMs - dtMs);
          } else {
            const dPhase = ((dtMs / 1000) * st.speed) / Math.max(0.1, clip.durationSec);
            const prevPhase = st.phase;
            let nextPhase = prevPhase + dPhase;

            // 命中模式下跨过 contactPhase 时触发数据驱动短促顿帧 Hitstop
            const key = `${curMove.moveId}@${st.moveIndex}`;
            if (
              st.effect === 'hit' &&
              curMove.hitstopMs > 0 &&
              prevPhase < curMove.contactPhase &&
              nextPhase >= curMove.contactPhase &&
              st.triggeredContactKey !== key
            ) {
              st.triggeredContactKey = key;
              st.hitstopLeftMs = curMove.hitstopMs;
              nextPhase = curMove.contactPhase;
            }

            if (nextPhase >= 1.0) {
              engine.clearTrail();
              st.triggeredContactKey = '';
              if (st.playMode === 'combo' && st.art.moves.length > 1) {
                const nextIdx = (st.moveIndex + 1) % st.art.moves.length;
                st.moveIndex = nextIdx;
                setMoveIndex(nextIdx);
              }
              nextPhase = 0;
            }
            st.phase = nextPhase;
            advanced = true;
            uiSyncTick++;
            if (uiSyncTick % 2 === 0) setPhase(nextPhase);
          }
        }

        applyBakedClipToModularActor(actor, clip, st.phase, scratchDeltas);
        actor.sampleWeaponSegment(gripVec, tipVec, curMove.motionId.startsWith('yanling') ? 0.72 : 0.78);
        const preset = VFX_PRESETS[curMove.vfxPresetId] ?? Object.values(VFX_PRESETS)[0];
        engine.update({
          phase: st.phase,
          move: curMove,
          preset,
          effect: st.effect,
          quality: st.quality,
          grip: gripVec,
          tip: tipVec,
          recordTrailSample: advanced || !st.playing,
        });
      }

      orbit.update();
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      orbit.dispose();
      vfx.dispose();
      floor.geometry.dispose();
      (floor.material as THREE.Material).dispose();
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      if (actorRef.current) {
        scene.remove(actorRef.current.root);
        actorRef.current.dispose();
        actorRef.current = null;
      }
      renderer.dispose();
    };
  }, []);

  // 2. 切换模块化角色（共用同一套 53 骨外置动作轨道）
  useEffect(() => {
    const canvas = canvasRef.current;
    const scene = (canvas as unknown as { __scene?: THREE.Scene } | null)?.__scene;
    if (!scene) return;
    let cancelled = false;
    setStatusText(`正在加载角色「${role.name}」与 53 骨动作轨道…`);
    assembleModularCharacter(role)
      .then((assembled) => {
        if (cancelled) {
          assembled.dispose();
          return;
        }
        if (actorRef.current) {
          scene.remove(actorRef.current.root);
          actorRef.current.dispose();
        }
        actorRef.current = assembled;
        scene.add(assembled.root);
        vfxRef.current?.clearTrail();
        setStatusText(`已就绪 · 角色「${role.name}」× 武学「${art.name}」`);
      })
      .catch((err) => {
        if (!cancelled) setStatusText(`角色加载失败: ${err instanceof Error ? err.message : String(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [role]);

  // 3. 预加载当前武学引用的全部动作轨道
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      art.moves.map(async (m) => {
        const clip = await loadBakedMotionClip(m.motionId);
        clipsRef.current.set(m.motionId, clip);
      })
    )
      .then(() => {
        if (!cancelled) {
          vfxRef.current?.clearTrail();
          setStatusText(`已就绪 · 角色「${role.name}」× 武学「${art.name}」（${art.moves.length} 式）`);
        }
      })
      .catch((err) => {
        if (!cancelled) setStatusText(`动作轨道加载失败: ${err instanceof Error ? err.message : String(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [art, role.name]);

  function updateMoveField<K extends keyof WuxiaMoveV1>(field: K, value: WuxiaMoveV1[K]) {
    setArtsMap((prev) => {
      const cur = cloneWuxiaArt(prev[artId]);
      const idx = Math.min(moveIndex, cur.moves.length - 1);
      cur.moves[idx] = { ...cur.moves[idx], [field]: value };
      return { ...prev, [artId]: cur };
    });
  }

  function scrubTo(nextPhase: number) {
    vfxRef.current?.clearTrail();
    stateRef.current.phase = nextPhase;
    stateRef.current.hitstopLeftMs = 0;
    stateRef.current.triggeredContactKey = '';
    setPhase(nextPhase);
  }

  function importArtJson() {
    try {
      const parsed = JSON.parse(jsonText) as WuxiaArtV1;
      const errs = validateWuxiaArt(parsed);
      if (errs.length > 0) {
        setJsonErr(`契约校验未通过：${errs.join('；')}`);
        return;
      }
      setArtsMap((prev) => ({ ...prev, [parsed.id]: cloneWuxiaArt(parsed) }));
      setArtId(parsed.id);
      setMoveIndex(0);
      setJsonErr(null);
      setJsonOpen(false);
    } catch (e) {
      setJsonErr(`JSON 解析失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const clipMeta = MOTION_MANIFEST.clips[activeMove.motionId];

  return (
    <div className="we-root">
      <header className="we-header">
        <div>
          <h1>Legendary Online · 武学时间轴与五段式 VFX 编排台</h1>
          <p className="we-sub">
            零代码配表编排 · 共享 53 骨外置轨道 · 一招四对照（素招 / 挥空 / 格挡 / 命中）与四档画质自动降级
          </p>
        </div>
        <div className="we-status">{statusText}</div>
      </header>

      <div className="we-body">
        <aside className="we-panel we-left">
          <section className="we-card">
            <h2>1. 演武角色（验证跨角色复用）</h2>
            <div className="we-btn-grid">
              {PRESET_CHARACTER_RECIPES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={r.id === roleId ? 'we-btn active' : 'we-btn'}
                  onClick={() => setRoleId(r.id)}
                >
                  {r.name}
                </button>
              ))}
            </div>
            <div className={compat.compatible ? 'we-compat ok' : 'we-compat warn'}>
              {compat.compatible ? '✓ ' : '⚠ '}
              {compat.reason}
            </div>
          </section>

          <section className="we-card">
            <h2>2. 武学与招式选择</h2>
            <select
              className="we-select"
              value={artId}
              onChange={(e) => {
                setArtId(e.target.value);
                setMoveIndex(0);
                scrubTo(0);
              }}
            >
              {Object.values(artsMap).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}（{a.weaponFamily}）
                </option>
              ))}
            </select>
            <div className="we-mode-row">
              <button
                type="button"
                className={playMode === 'single' ? 'we-btn active' : 'we-btn'}
                onClick={() => setPlayMode('single')}
              >
                单招精调
              </button>
              <button
                type="button"
                className={playMode === 'combo' ? 'we-btn active' : 'we-btn'}
                onClick={() => setPlayMode('combo')}
              >
                整套连招
              </button>
            </div>
            <div className="we-move-tabs">
              {art.moves.map((m, idx) => (
                <button
                  key={m.moveId}
                  type="button"
                  className={idx === moveIndex ? 'we-btn active' : 'we-btn'}
                  onClick={() => {
                    setMoveIndex(idx);
                    scrubTo(0);
                  }}
                >
                  {idx + 1}. {m.name}
                </button>
              ))}
            </div>
          </section>

          <section className="we-card">
            <h2>3. 一招四对照与画质降级</h2>
            <div className="we-btn-grid">
              {(['plain', 'whiff', 'block', 'hit'] as WuxiaFourStateEffect[]).map((eff) => (
                <button
                  key={eff}
                  type="button"
                  className={effect === eff ? 'we-btn active' : 'we-btn'}
                  onClick={() => {
                    setEffect(eff);
                    vfxRef.current?.clearTrail();
                  }}
                >
                  {FOUR_STATE_LABELS[eff]}
                </button>
              ))}
            </div>
            <label className="we-field">
              <span>画质档位（实时验证降级红线）</span>
              <select
                className="we-select"
                value={quality}
                onChange={(e) => setQuality(e.target.value as QualityTierId)}
              >
                {(['low', 'medium', 'high', 'ultra'] as QualityTierId[]).map((q) => (
                  <option key={q} value={q}>
                    {QUALITY_TIER_LABELS[q]}
                  </option>
                ))}
              </select>
            </label>
          </section>
        </aside>

        <main className="we-stage-wrap">
          <canvas ref={canvasRef} className="we-canvas" />
          <div className="we-timeline-bar">
            <div className="we-play-controls">
              <button
                type="button"
                className={playing ? 'we-chip active' : 'we-chip'}
                onClick={() => setPlaying((p) => !p)}
              >
                {playing ? '暂停' : '播放'}
              </button>
              {[0.25, 0.5, 1.0].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={speed === sp ? 'we-chip active' : 'we-chip'}
                  onClick={() => setSpeed(sp)}
                >
                  {sp}x
                </button>
              ))}
              <button
                type="button"
                className="we-chip"
                onClick={() => {
                  setPlaying(false);
                  scrubTo(activeMove.contactPhase);
                }}
              >
                跳至接触帧 ({Math.round(activeMove.contactPhase * 100)}%)
              </button>
              <span className="we-phase-readout">
                相位 {(phase * 100).toFixed(1)}% · {((clipMeta?.durationSec ?? 1) * phase).toFixed(2)}s /{' '}
                {(clipMeta?.durationSec ?? 1).toFixed(2)}s
              </span>
            </div>

            <div className="we-scrubber-wrap">
              <div className="we-markers">
                <i className="m-light" style={{ left: `${activeMove.lightPhase * 100}%` }} title="起光" />
                <i className="m-contact" style={{ left: `${activeMove.contactPhase * 100}%` }} title="接触" />
                <i className="m-fade" style={{ left: `${activeMove.fadePhase * 100}%` }} title="消退" />
                <i className="m-cancel" style={{ left: `${activeMove.cancelWindowStart * 100}%` }} title="取消窗口" />
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.005}
                value={phase}
                onChange={(e) => {
                  setPlaying(false);
                  scrubTo(Number(e.target.value));
                }}
              />
            </div>

            <div className="we-cam-row">
              {CAMERA_VIEWS.map((v, i) => (
                <button
                  key={v.id}
                  type="button"
                  className="we-chip"
                  onClick={() => cameraApiRef.current.applyView(i)}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </div>
        </main>

        <aside className="we-panel we-right">
          <section className="we-card">
            <h2>4. 实时节拍与 VFX 调参</h2>
            <label className="we-field">
              <span>五段式 VFX 预设</span>
              <select
                className="we-select"
                value={activeMove.vfxPresetId}
                onChange={(e) => updateMoveField('vfxPresetId', e.target.value)}
              >
                {Object.values(VFX_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.id})
                  </option>
                ))}
              </select>
            </label>
            <label className="we-slider">
              <span>起光相位 lightPhase：{activeMove.lightPhase.toFixed(2)}</span>
              <input
                type="range"
                min={0.08}
                max={0.65}
                step={0.01}
                value={activeMove.lightPhase}
                onChange={(e) => updateMoveField('lightPhase', Number(e.target.value))}
              />
            </label>
            <label className="we-slider">
              <span>接触相位 contactPhase：{activeMove.contactPhase.toFixed(2)}</span>
              <input
                type="range"
                min={0.18}
                max={0.82}
                step={0.01}
                value={activeMove.contactPhase}
                onChange={(e) => updateMoveField('contactPhase', Number(e.target.value))}
              />
            </label>
            <label className="we-slider">
              <span>消退相位 fadePhase：{activeMove.fadePhase.toFixed(2)}</span>
              <input
                type="range"
                min={0.45}
                max={0.98}
                step={0.01}
                value={activeMove.fadePhase}
                onChange={(e) => updateMoveField('fadePhase', Number(e.target.value))}
              />
            </label>
            <label className="we-slider">
              <span>取消窗口 cancelWindowStart：{activeMove.cancelWindowStart.toFixed(2)}</span>
              <input
                type="range"
                min={0.5}
                max={0.99}
                step={0.01}
                value={activeMove.cancelWindowStart}
                onChange={(e) => updateMoveField('cancelWindowStart', Number(e.target.value))}
              />
            </label>
            <label className="we-slider">
              <span>命中顿帧 hitstopMs：{activeMove.hitstopMs} ms</span>
              <input
                type="range"
                min={0}
                max={160}
                step={5}
                value={activeMove.hitstopMs}
                onChange={(e) => updateMoveField('hitstopMs', Number(e.target.value))}
              />
            </label>
          </section>

          <section className="we-card">
            <h2>5. 动作 120 Hz 定量质检</h2>
            <div className={artErrors.length === 0 ? 'we-compat ok' : 'we-compat warn'}>
              {artErrors.length === 0 ? '✓ 武学配方与轨道校验全部通过' : artErrors.join('；')}
            </div>
            {clipMeta ? (
              <dl className="we-metrics">
                <div>
                  <dt>引用轨道</dt>
                  <dd>{clipMeta.motionId}</dd>
                </div>
                <div>
                  <dt>轨道体积 / 帧数</dt>
                  <dd>
                    {(clipMeta.bytes / 1024).toFixed(1)} KB · {clipMeta.frameCount}f
                  </dd>
                </div>
                <div>
                  <dt>脚底穿地</dt>
                  <dd>{(clipMeta.qa.maxSolePenetrationM * 1000).toFixed(2)} mm</dd>
                </div>
                <div>
                  <dt>腕轴逐帧最大角</dt>
                  <dd>{clipMeta.qa.maxWristStepDeg.toFixed(2)}°</dd>
                </div>
              </dl>
            ) : null}
          </section>

          <section className="we-card">
            <h2>6. 导出 / 导入武学配方 JSON</h2>
            <button
              type="button"
              className="we-btn we-full"
              onClick={() => {
                setJsonText(JSON.stringify(art, null, 2));
                setJsonErr(null);
                setJsonOpen(true);
              }}
            >
              编辑 / 复制当前武学 JSON
            </button>
            {jsonOpen ? (
              <div className="we-json-box">
                <textarea rows={11} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
                {jsonErr ? <div className="we-json-err">{jsonErr}</div> : null}
                <div className="we-mode-row">
                  <button type="button" className="we-btn active" onClick={importArtJson}>
                    校验并热重载
                  </button>
                  <button type="button" className="we-btn" onClick={() => setJsonOpen(false)}>
                    关闭
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
