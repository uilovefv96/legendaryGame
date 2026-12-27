import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ALL_PRESET_CHARACTER_RECIPES,
  cloneCharacterRecipe,
  EQUIPMENT_CATALOG,
  findRecipesUsingPart,
  getModularManifest,
  listPartsForBodyAndSlot,
  SLOT_LABELS,
  validateModularRecipe,
  type CharacterRecipeV1,
  type ModularBodyPresetId,
  type ModularSlotId,
  type WeaponFamilyId,
} from '../../data/modularCatalog';
import {
  assembleModularCharacter,
  type AssembledModularCharacter,
  type WorkbenchPoseMode,
} from './characterAssembler';
import '../../styles/characterWorkbench.css';

const CAMERA_PRESETS = [
  { id: 'front', label: '正面全身', pos: [0, 1.05, 3.6], target: [0, 0.92, 0], zoom: 1.05 },
  { id: 'iso45', label: '斜视 45°', pos: [-2.6, 3.2, 2.6], target: [0, 0.88, 0], zoom: 1.0 },
  { id: 'game', label: '游戏视距', pos: [-2.6, 3.2, 2.6], target: [0, 0.88, 0], zoom: 0.36 },
  { id: 'side', label: '左侧全貌', pos: [-3.6, 1.0, 0], target: [0, 0.92, 0], zoom: 1.05 },
  { id: 'back', label: '背面披风', pos: [0, 1.05, -3.6], target: [0, 0.92, 0], zoom: 1.05 },
  { id: 'head', label: '头盔/发冠近景', pos: [0.55, 1.66, 2.1], target: [0, 1.62, 0], zoom: 3.1 },
  { id: 'hand', label: '握柄/腰鞘近景', pos: [-1.4, 1.15, 2.2], target: [-0.15, 0.96, 0.08], zoom: 2.3 },
] as const;

const EDITABLE_SLOTS: ModularSlotId[] = [
  'hair',
  'hat',
  'robe',
  'pants',
  'boots',
  'cape',
  'weapon',
  'sheath',
];

const POSE_LABELS: Record<WorkbenchPoseMode, string> = {
  idle: '待机呼吸',
  walk: '步行检验',
  ready: '持械警戒',
};

export function CharacterWorkbench() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [recipe, setRecipe] = useState<CharacterRecipeV1>(() =>
    cloneCharacterRecipe(ALL_PRESET_CHARACTER_RECIPES[0])
  );
  const [poseMode, setPoseMode] = useState<WorkbenchPoseMode>('idle');
  const [clay, setClay] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [showBones, setShowBones] = useState(false);
  const [showSockets, setShowSockets] = useState(false);
  const [statusText, setStatusText] = useState('正在初始化 MPFB2 共享骨架装配器…');
  const [jsonDrawerOpen, setJsonDrawerOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [selectedReversePart, setSelectedReversePart] = useState('hat_bamboo_douli');

  const bodyPreset: ModularBodyPresetId = recipe.bodyPreset === 'female_01' ? 'female_01' : 'male_01';
  const activeManifest = useMemo(() => getModularManifest(bodyPreset), [bodyPreset]);
  const validation = useMemo(() => validateModularRecipe(recipe), [recipe]);
  const reverseHits = useMemo(
    () => findRecipesUsingPart(selectedReversePart, ALL_PRESET_CHARACTER_RECIPES),
    [selectedReversePart]
  );

  const poseRef = useRef(poseMode);
  poseRef.current = poseMode;
  const displayRef = useRef({ clay, wireframe, showBones, showSockets });
  displayRef.current = { clay, wireframe, showBones, showSockets };

  const actorRef = useRef<AssembledModularCharacter | null>(null);
  const skeletonHelperRef = useRef<THREE.SkeletonHelper | null>(null);
  const cameraApiRef = useRef<{ applyPreset: (idx: number) => void }>({ applyPreset: () => {} });

  // 初始化 Three.js r188 舞台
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
    orbit.minZoom = 0.25;
    orbit.maxZoom = 8;

    const sun = new THREE.DirectionalLight(0xffe9c7, 2.2);
    sun.position.set(-2.5, 4.5, 3.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2.5, bottom: -1 });
    const sky = new THREE.HemisphereLight(0xf6f0e4, 0x625a50, 1.45);
    const rim = new THREE.DirectionalLight(0x9fc3e6, 1.35);
    rim.position.set(2.5, 2.2, -3.2);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.4, 48),
      new THREE.MeshStandardMaterial({ color: 0x3b3630, roughness: 0.94, metalness: 0.0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;

    const grid = new THREE.GridHelper(3.6, 18, 0x7c6848, 0x4b443b);
    grid.position.y = 0.002;

    scene.add(sun, sky, rim, floor, grid);

    function resize() {
      const w = canvas!.clientWidth || 1;
      const h = canvas!.clientHeight || 1;
      renderer.setSize(w, h, false);
      const aspect = w / h;
      camera.left = -1.15 * aspect;
      camera.right = 1.15 * aspect;
      camera.top = 1.15;
      camera.bottom = -1.15;
      camera.updateProjectionMatrix();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    function applyPreset(idx: number) {
      const preset = CAMERA_PRESETS[idx] ?? CAMERA_PRESETS[0];
      camera.position.set(preset.pos[0], preset.pos[1], preset.pos[2]);
      orbit.target.set(preset.target[0], preset.target[1], preset.target[2]);
      camera.zoom = preset.zoom;
      camera.updateProjectionMatrix();
      orbit.update();
    }
    cameraApiRef.current = { applyPreset };
    applyPreset(1);

    let raf = 0;
    const t0 = performance.now();
    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      const elapsed = (now - t0) / 1000;
      const actor = actorRef.current;
      if (actor) {
        actor.applyPose(poseRef.current, elapsed);
      }
      if (skeletonHelperRef.current) {
        skeletonHelperRef.current.visible = displayRef.current.showBones;
      }
      orbit.update();
      renderer.render(scene, camera);
    }
    raf = requestAnimationFrame(tick);

    // 供装配 effect 挂载角色
    (canvas as unknown as { __scene?: THREE.Scene }).__scene = scene;

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      orbit.dispose();
      floor.geometry.dispose();
      (floor.material as THREE.Material).dispose();
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      if (actorRef.current) {
        scene.remove(actorRef.current.root);
        actorRef.current.dispose();
        actorRef.current = null;
      }
      if (skeletonHelperRef.current) {
        scene.remove(skeletonHelperRef.current);
        skeletonHelperRef.current.dispose();
        skeletonHelperRef.current = null;
      }
      renderer.dispose();
    };
  }, []);

  // 配方变更时按共享骨架实时重装配
  useEffect(() => {
    const canvas = canvasRef.current;
    const scene = (canvas as unknown as { __scene?: THREE.Scene } | null)?.__scene;
    if (!scene) return;

    let cancelled = false;
    setStatusText(`正在按配方装配「${recipe.name}」…`);
    assembleModularCharacter(recipe)
      .then((assembled) => {
        if (cancelled) {
          assembled.dispose();
          return;
        }
        if (actorRef.current) {
          scene.remove(actorRef.current.root);
          actorRef.current.dispose();
        }
        if (skeletonHelperRef.current) {
          scene.remove(skeletonHelperRef.current);
          skeletonHelperRef.current.dispose();
        }
        actorRef.current = assembled;
        scene.add(assembled.root);

        const helper = new THREE.SkeletonHelper(assembled.root);
        helper.visible = displayRef.current.showBones;
        skeletonHelperRef.current = helper;
        scene.add(helper);

        assembled.setDisplayMode({
          clay: displayRef.current.clay,
          wireframe: displayRef.current.wireframe,
          showSockets: displayRef.current.showSockets,
        });
        setStatusText(
          `已装配「${recipe.name}」· ${bodyPreset === 'female_01' ? 'Female_01' : 'Male_01'} · 共享 ${assembled.boneMap.size} 骨 / ${assembled.sockets.size} 挂点 · ${assembled.validation.activePartIds.length} 有效部件`
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setStatusText(`装配失败: ${err instanceof Error ? err.message : String(err)}`);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [recipe]);

  // 切换灰模 / 线框 / 挂点显示
  useEffect(() => {
    actorRef.current?.setDisplayMode({ clay, wireframe, showSockets });
  }, [clay, wireframe, showSockets]);

  function updateSlot(slot: ModularSlotId, partId: string | null) {
    setRecipe((prev) => {
      const next = cloneCharacterRecipe(prev);
      next.slots[slot] = partId;
      // 切换主手武器时自动对齐 weaponFamily（保留故意冲突测试能力时仍允许单独切鞘验证报错）
      if (slot === 'weapon') {
        const meta = partId ? EQUIPMENT_CATALOG.parts[partId] : null;
        next.weaponFamily = (meta?.weaponFamily ?? 'unarmed') as WeaponFamilyId;
      }
      return next;
    });
  }

  function clearAllEquipment() {
    const preset: ModularBodyPresetId = recipe.bodyPreset === 'female_01' ? 'female_01' : 'male_01';
    setRecipe((prev) => ({
      ...cloneCharacterRecipe(prev),
      id: `bare_${preset}_check`,
      name: '裸素体全卸清零检视',
      bodyPreset: preset,
      weaponFamily: 'unarmed',
      slots: {
        body: preset === 'female_01' ? 'body_female_01' : 'body_male_01',
        hair: null,
        hat: null,
        robe: null,
        pants: null,
        boots: null,
        cape: null,
        weapon: null,
        sheath: null,
      },
    }));
  }

  function applyImportedJson() {
    try {
      const parsed = JSON.parse(jsonText) as CharacterRecipeV1;
      const check = validateModularRecipe(parsed);
      if (!check.ok) {
        setJsonError(`契约拒绝导入：${check.errors.join('；')}`);
        return;
      }
      setRecipe(cloneCharacterRecipe(parsed));
      setJsonError(null);
      setJsonDrawerOpen(false);
    } catch (e) {
      setJsonError(`JSON 解析失败: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <div className="cw-root" data-body-preset={bodyPreset} data-recipe-id={recipe.id}>
      <header className="cw-header">
        <div>
          <h1>Legendary Online · 模块化角色换装工作台</h1>
          <p className="cw-sub">
            多素体标准 <code>{bodyPreset === 'female_01' ? 'Female_01' : 'Male_01'}</code>（MPFB2 CC0 · {activeManifest.boneCount} 骨）· 零代码 JSON 配方装配与契约质检
          </p>
        </div>
        <div className="cw-status">{statusText}</div>
      </header>

      <div className="cw-body">
        <aside className="cw-panel cw-left">
          <section className="cw-card">
            <h2>1. 全素体预设角色（{ALL_PRESET_CHARACTER_RECIPES.length} 套一键换装）</h2>
            <div className="cw-preset-grid">
              {ALL_PRESET_CHARACTER_RECIPES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={recipe.id === item.id ? 'cw-btn active' : 'cw-btn'}
                  data-preset-body={item.bodyPreset}
                  onClick={() => setRecipe(cloneCharacterRecipe(item))}
                >
                  {item.name}
                </button>
              ))}
              <button type="button" className="cw-btn cw-btn-warn" onClick={clearAllEquipment}>
                全卸空手清零检视
              </button>
            </div>
          </section>

          <section className="cw-card">
            <h2>2. 槽位自由拼装</h2>
            <div className="cw-slot-list">
              {EDITABLE_SLOTS.map((slot) => {
                const options = listPartsForBodyAndSlot(bodyPreset, slot);
                const occluded = validation.occludedSlots.includes(slot);
                return (
                  <label key={slot} className="cw-slot-row">
                    <span>
                      {SLOT_LABELS[slot]}
                      {occluded ? <em className="cw-occ">（已遮盖）</em> : null}
                    </span>
                    <select
                      value={recipe.slots[slot] ?? ''}
                      onChange={(e) => updateSlot(slot, e.target.value || null)}
                    >
                      <option value="">（无 / 空槽）</option>
                      {options.map((part) => (
                        <option key={part.id} value={part.id}>
                          {part.name}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          </section>

          <section className="cw-card">
            <h2>3. 四通道实时染色</h2>
            <div className="cw-dye-grid">
              {(
                [
                  ['skin', '肤色'],
                  ['primary', '主布/甲色'],
                  ['secondary', '副色/里襟'],
                  ['trim', '腰封/镶边'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="cw-dye-item">
                  <span>{label}</span>
                  <input
                    type="color"
                    value={recipe.dye[key]}
                    onChange={(e) =>
                      setRecipe((prev) => ({
                        ...cloneCharacterRecipe(prev),
                        dye: { ...prev.dye, [key]: e.target.value },
                      }))
                    }
                  />
                </label>
              ))}
            </div>
          </section>
        </aside>

        <main className="cw-stage-wrap">
          <canvas ref={canvasRef} className="cw-canvas" />
          <div className="cw-toolbar">
            <div className="cw-btn-group">
              {CAMERA_PRESETS.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  className="cw-chip"
                  onClick={() => cameraApiRef.current.applyPreset(idx)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="cw-btn-group">
              {(['idle', 'walk', 'ready'] as WorkbenchPoseMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={poseMode === mode ? 'cw-chip active' : 'cw-chip'}
                  onClick={() => setPoseMode(mode)}
                >
                  {POSE_LABELS[mode]}
                </button>
              ))}
            </div>
            <div className="cw-btn-group">
              <button type="button" className={clay ? 'cw-chip active' : 'cw-chip'} onClick={() => setClay((v) => !v)}>
                灰模轮廓
              </button>
              <button
                type="button"
                className={wireframe ? 'cw-chip active' : 'cw-chip'}
                onClick={() => setWireframe((v) => !v)}
              >
                线框
              </button>
              <button
                type="button"
                className={showBones ? 'cw-chip active' : 'cw-chip'}
                onClick={() => setShowBones((v) => !v)}
              >
                53 骨骼
              </button>
              <button
                type="button"
                className={showSockets ? 'cw-chip active' : 'cw-chip'}
                onClick={() => setShowSockets((v) => !v)}
              >
                挂点轴
              </button>
            </div>
          </div>
        </main>

        <aside className="cw-panel cw-right">
          <section className="cw-card">
            <h2>4. 契约红线与预算实测</h2>
            <div className={validation.ok ? 'cw-badge ok' : 'cw-badge fail'}>
              {validation.ok ? '✓ 契约与兼容性全部通过' : '✕ 检测到契约冲突（已拦截）'}
            </div>
            {validation.errors.length > 0 ? (
              <ul className="cw-errors">
                {validation.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            ) : null}
            <dl className="cw-metrics">
              <div>
                <dt>组合体积</dt>
                <dd>
                  {(validation.totalBytes / 1024).toFixed(1)} KB / {(validation.maxBytes / 1024).toFixed(0)} KB
                </dd>
              </div>
              <div>
                <dt>组合三角面</dt>
                <dd>
                  {validation.totalTriangles.toLocaleString()} / {validation.maxTriangles.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt>共享骨架</dt>
                <dd>
                  {recipe.rigPreset}（{activeManifest.boneCount} 骨）
                </dd>
              </div>
              <div>
                <dt>武器族</dt>
                <dd>{recipe.weaponFamily}</dd>
              </div>
              <div>
                <dt>遮盖隐藏槽位</dt>
                <dd>{validation.occludedSlots.length ? validation.occludedSlots.join(', ') : '无'}</dd>
              </div>
            </dl>
          </section>

          <section className="cw-card">
            <h2>5. 部件依赖反查</h2>
            <select
              className="cw-full-select"
              value={selectedReversePart}
              onChange={(e) => setSelectedReversePart(e.target.value)}
            >
              {Object.values(EQUIPMENT_CATALOG.parts).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
            <p className="cw-reverse-result">
              引用此部件的角色（{reverseHits.length}）：
              <strong>{reverseHits.length ? reverseHits.join('、') : '无'}</strong>
            </p>
          </section>

          <section className="cw-card">
            <h2>6. JSON 配方导入 / 导出</h2>
            <div className="cw-json-actions">
              <button
                type="button"
                className="cw-btn"
                onClick={() => {
                  setJsonText(JSON.stringify(recipe, null, 2));
                  setJsonError(null);
                  setJsonDrawerOpen(true);
                }}
              >
                编辑 / 复制配方 JSON
              </button>
            </div>
            {jsonDrawerOpen ? (
              <div className="cw-json-box">
                <textarea value={jsonText} onChange={(e) => setJsonText(e.target.value)} rows={12} />
                {jsonError ? <div className="cw-json-err">{jsonError}</div> : null}
                <div className="cw-json-actions">
                  <button type="button" className="cw-btn active" onClick={applyImportedJson}>
                    校验并重建角色
                  </button>
                  <button type="button" className="cw-btn" onClick={() => setJsonDrawerOpen(false)}>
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
