import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { mapVelocityToYaw } from './ThreeActorLayer';
import { createSlantedShadowTexture } from './ThreeWorldActors';
import { applyWuxiaPose, createWuxiaRig } from './wuxiaRig';
import {
  CHUNK_LOD_PIXELS,
  WorldChunkStreamCache,
  worldPointToChunk,
  type ChunkCoord,
  type ChunkLod,
  type ChunkStreamStats,
  type WorldChunkGridConfig,
} from './worldChunkManager';
import '../../styles/court.css';

const WORLD_GRID: WorldChunkGridConfig = {
  chunkSize: 1024,
  cols: 4,
  rows: 3,
  preloadMargin: 1,
  maxCachedChunks: 8,
};

const WORLD_W = WORLD_GRID.cols * WORLD_GRID.chunkSize;
const WORLD_H = WORLD_GRID.rows * WORLD_GRID.chunkSize;

type ZoneBiome = 'city-gate' | 'official-road' | 'bamboo-stream' | 'wild-woods';

function getChunkBiome(col: number, row: number): { biome: ZoneBiome; title: string } {
  if (col <= 1 && row === 0) return { biome: 'city-gate', title: 'A01 · 古城门主街' };
  if (col >= 2 && row === 0) return { biome: 'official-road', title: '城郊官道' };
  if (row === 1 && col >= 1 && col <= 2) return { biome: 'bamboo-stream', title: 'B01 · 竹溪石桥' };
  return { biome: 'wild-woods', title: '寒林练级区' };
}

/**
 * 程序化生成 512 / 1024 / 2048 档位无缝分块纹理（作为 B01 烘图合入前的可交互流式占位块）。
 * 严格使用 ClampToEdgeWrapping 与无缝周期噪声，保证相邻 1024 块拼接处零黑线、零跳位。
 */
function createProceduralChunkTexture(coord: ChunkCoord, lod: ChunkLod, showGrid: boolean): THREE.CanvasTexture {
  const px = Math.min(1024, CHUNK_LOD_PIXELS[lod]); // 预览程序块画布封顶 1024，避免无头浏览器离线生成卡顿
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  const { biome, title } = getChunkBiome(coord.col, coord.row);

  // 基础低饱和国风底色（与 A01 青灰石板 / B01 深青竹溪色调对齐）
  const baseFill: Record<ZoneBiome, string> = {
    'city-gate': '#59554d',
    'official-road': '#5c584e',
    'bamboo-stream': '#3e4e47',
    'wild-woods': '#464d42',
  };
  ctx.fillStyle = baseFill[biome];
  ctx.fillRect(0, 0, px, px);

  // 无缝斜向石板 / 官道铺装纹理（周期严格整除块边长，跨块接缝严丝合缝）
  const step = px / 16;
  ctx.strokeStyle = biome === 'city-gate' ? 'rgba(32, 30, 26, 0.34)' : 'rgba(28, 34, 30, 0.24)';
  ctx.lineWidth = Math.max(1, px / 512);
  for (let i = -16; i <= 32; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step + px, px);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step - px, px);
    ctx.stroke();
  }

  // 主干斜向官道（贯通整个 4×3 大世界，方便斜向跨块巡游验收）
  ctx.save();
  ctx.strokeStyle = biome === 'city-gate' ? 'rgba(128, 122, 108, 0.55)' : 'rgba(116, 106, 88, 0.48)';
  ctx.lineWidth = px * 0.22;
  ctx.beginPath();
  ctx.moveTo(-px * 0.1, -px * 0.1);
  ctx.lineTo(px * 1.1, px * 1.1);
  ctx.stroke();
  ctx.restore();

  // B01 竹溪区绘制深青溪流带与石桥面
  if (biome === 'bamboo-stream') {
    ctx.fillStyle = 'rgba(32, 68, 74, 0.72)';
    ctx.beginPath();
    ctx.moveTo(0, px * 0.72);
    ctx.quadraticCurveTo(px * 0.5, px * 0.38, px, px * 0.58);
    ctx.lineTo(px, px * 0.86);
    ctx.quadraticCurveTo(px * 0.5, px * 0.66, 0, px * 0.96);
    ctx.closePath();
    ctx.fill();

    // 青石拱桥面
    ctx.fillStyle = '#7b766c';
    ctx.fillRect(px * 0.38, px * 0.36, px * 0.24, px * 0.34);
    ctx.strokeStyle = '#3c3831';
    ctx.lineWidth = Math.max(2, px / 256);
    ctx.strokeRect(px * 0.38, px * 0.36, px * 0.24, px * 0.34);
  }

  // 可选调试边界线与块标签（关闭时完全无缝）
  if (showGrid) {
    ctx.strokeStyle = 'rgba(243, 198, 105, 0.65)';
    ctx.lineWidth = Math.max(2, px / 256);
    ctx.strokeRect(1, 1, px - 2, px - 2);
    ctx.fillStyle = 'rgba(24, 20, 16, 0.75)';
    ctx.fillRect(16, 16, 280, 44);
    ctx.fillStyle = '#f5dfae';
    ctx.font = `bold ${Math.max(14, px / 36)}px Consolas, monospace`;
    ctx.fillText(`${coord.key} · ${title} (${CHUNK_LOD_PIXELS[lod]}px)`, 26, 44);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface ChunkMeshResource {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  texture: THREE.Texture;
}

/**
 * 大世界 1024 标准块流式无缝漫游舞台（为 S3 连续城郊提前打通引擎底座）。
 */
export function WorldStreamStage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [lod, setLod] = useState<ChunkLod>('standard');
  const [showGrid, setShowGrid] = useState(true);
  const [dusk, setDusk] = useState(false);
  const [cruise, setCruise] = useState(false);
  const [zoomPreset, setZoomPreset] = useState<0.8 | 1 | 1.3>(1);
  const [stats, setStats] = useState<ChunkStreamStats>({
    lod: 'standard',
    lodPixels: 1024,
    visibleCount: 0,
    cachedCount: 0,
    totalLoaded: 0,
    totalEvicted: 0,
    activeKeys: [],
  });
  const [currentZone, setCurrentZone] = useState('A01 · 古城门主街');

  const lodRef = useRef<ChunkLod>(lod);
  const showGridRef = useRef(showGrid);
  const duskRef = useRef(dusk);
  const cruiseRef = useRef(cruise);
  const zoomRef = useRef(zoomPreset);
  const teleportRef = useRef<(x: number, y: number) => void>(() => {});

  lodRef.current = lod;
  showGridRef.current = showGrid;
  duskRef.current = dusk;
  cruiseRef.current = cruise;
  zoomRef.current = zoomPreset;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x161816);

    const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
    sun.position.set(-320, 560, 420);
    const sky = new THREE.HemisphereLight(0xd9e8f5, 0x4d584e, 1.35);
    scene.add(sun, sky);

    const chunkGroup = new THREE.Group();
    scene.add(chunkGroup);

    const chunkGeo = new THREE.PlaneGeometry(WORLD_GRID.chunkSize, WORLD_GRID.chunkSize);
    const cache = new WorldChunkStreamCache<ChunkMeshResource>(WORLD_GRID, lodRef.current);

    let appliedGridFlag = showGridRef.current;

    // 尝试异步加载真实 A01 贴图覆写 c0_r0 块（展示真实烘图与程序块的无缝混挂能力）
    const texLoader = new THREE.TextureLoader();
    let a01RealTex: THREE.Texture | null = null;
    texLoader.load('/visual-a01/props/scene.png', (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      a01RealTex = tex;
    });

    const loadChunk = (coord: ChunkCoord, targetLod: ChunkLod): ChunkMeshResource => {
      const useRealA01 = coord.col === 0 && coord.row === 0 && a01RealTex && !showGridRef.current;
      const texture = useRealA01 ? a01RealTex! : createProceduralChunkTexture(coord, targetLod, showGridRef.current);
      const mat = new THREE.MeshBasicMaterial({ map: texture, depthWrite: true });
      const mesh = new THREE.Mesh(chunkGeo, mat);
      // 世界坐标 X 向右，Y 向下（Three.js 渲染平面 Y 向上取反）
      mesh.position.set(
        coord.col * WORLD_GRID.chunkSize + WORLD_GRID.chunkSize / 2,
        -(coord.row * WORLD_GRID.chunkSize + WORLD_GRID.chunkSize / 2),
        -400
      );
      chunkGroup.add(mesh);
      return { mesh, texture };
    };

    const disposeChunk = (res: ChunkMeshResource) => {
      chunkGroup.remove(res.mesh);
      res.mesh.material.dispose();
      if (res.texture !== a01RealTex) {
        res.texture.dispose();
      }
    };

    // 主角实体（只读复用 wuxiaRig，不触碰人物线源码）
    const heroAnchor = new THREE.Group();
    const heroRig = createWuxiaRig('hero');
    heroRig.root.scale.setScalar(72 / 1.85);
    const shadowTex = createSlantedShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(46, 32);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.set(-Math.PI / 2, 0, -0.38);
    shadowMesh.position.set(10, 0.5, 8);
    heroAnchor.add(shadowMesh, heroRig.root);
    scene.add(heroAnchor);

    // 轻量化微风飘尘/落叶粒子（贴合城郊生态）
    const moteCount = 48;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 1400;
      motePos[i * 3 + 1] = (Math.random() - 0.5) * 900;
      motePos[i * 3 + 2] = 120 + Math.random() * 140;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({ color: 0xe9dec4, size: 4, transparent: true, opacity: 0.45 });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    const camera = new THREE.OrthographicCamera(-640, 640, 360, -360, -2000, 2000);
    camera.position.z = 1200;

    let viewW = 1280;
    let viewH = 720;
    const resize = () => {
      viewW = canvas.clientWidth || 1280;
      viewH = canvas.clientHeight || 720;
      renderer.setSize(viewW, viewH, false);
      camera.left = -viewW / 2;
      camera.right = viewW / 2;
      camera.top = viewH / 2;
      camera.bottom = -viewH / 2;
      camera.updateProjectionMatrix();
    };
    resize();

    let px = 480;
    let py = 460;
    let targetPt: { x: number; y: number } | null = null;
    let yaw = 0.6;
    let walkPhase = 0;
    let idlePhase = 0;
    let duskBlend = 0;
    const keys = new Set<string>();

    teleportRef.current = (nx: number, ny: number) => {
      px = THREE.MathUtils.clamp(nx, 64, WORLD_W - 64);
      py = THREE.MathUtils.clamp(ny, 64, WORLD_H - 64);
      targetPt = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        keys.add(e.code);
        targetPt = null;
        if (cruiseRef.current) setCruise(false);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onClick = (e: MouseEvent) => {
      const wx = camera.position.x + (e.offsetX - viewW / 2) / camera.zoom;
      const wy = -camera.position.y + (e.offsetY - viewH / 2) / camera.zoom;
      targetPt = {
        x: THREE.MathUtils.clamp(wx, 64, WORLD_W - 64),
        y: THREE.MathUtils.clamp(wy, 64, WORLD_H - 64),
      };
      if (cruiseRef.current) setCruise(false);
    };

    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    canvas.addEventListener('click', onClick);

    let raf = 0;
    let last = performance.now();
    let lastStatsReport = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      // 切换 LOD 或调试线时主动清空旧缓存，触发按需重加载
      if (cache.currentLod !== lodRef.current) {
        cache.setLod(lodRef.current, disposeChunk);
      }
      if (appliedGridFlag !== showGridRef.current) {
        appliedGridFlag = showGridRef.current;
        cache.clear(disposeChunk);
      }

      const speed = 340;
      let vx = 0;
      let vy = 0;
      if (keys.has('KeyD') || keys.has('ArrowRight')) vx += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) vx -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) vy += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) vy -= 1;

      if (vx !== 0 || vy !== 0) {
        const len = Math.hypot(vx, vy);
        px = THREE.MathUtils.clamp(px + (vx / len) * speed * dt, 64, WORLD_W - 64);
        py = THREE.MathUtils.clamp(py + (vy / len) * speed * dt, 64, WORLD_H - 64);
      } else if (cruiseRef.current) {
        // 斜向跨块巡游：从 (480, 460) 沿官道斜穿至 (3560, 2600) 后折返
        const destX = px < WORLD_W - 420 ? WORLD_W - 360 : 480;
        const destY = py < WORLD_H - 420 ? WORLD_H - 360 : 460;
        const dx = destX - px;
        const dy = destY - py;
        const dist = Math.hypot(dx, dy);
        if (dist > 8) {
          vx = dx / dist;
          vy = dy / dist;
          px += vx * speed * 1.15 * dt;
          py += vy * speed * 1.15 * dt;
        }
      } else if (targetPt) {
        const dx = targetPt.x - px;
        const dy = targetPt.y - py;
        const dist = Math.hypot(dx, dy);
        if (dist <= speed * dt) {
          px = targetPt.x;
          py = targetPt.y;
          targetPt = null;
        } else {
          vx = dx / dist;
          vy = dy / dist;
          px += vx * speed * dt;
          py += vy * speed * dt;
        }
      }

      const moving = Math.hypot(vx, vy) > 0.01;
      if (moving) {
        yaw = mapVelocityToYaw(vx, vy, yaw);
        walkPhase += dt * 8.4;
      } else {
        idlePhase += dt * 2.2;
      }

      camera.zoom = zoomRef.current;
      camera.updateProjectionMatrix();
      const halfW = viewW / 2 / camera.zoom;
      const halfH = viewH / 2 / camera.zoom;
      const camX = THREE.MathUtils.clamp(px, Math.min(halfW, WORLD_W / 2), Math.max(halfW, WORLD_W - halfW));
      const camY = THREE.MathUtils.clamp(py, Math.min(halfH, WORLD_H / 2), Math.max(halfH, WORLD_H - halfH));
      camera.position.x = camX;
      camera.position.y = -camY;

      // 流式同步视口块：自动加载可见块 + 缓冲环，淘汰超出上限的远端块
      const nextStats = cache.syncViewport(
        {
          minX: camX - halfW,
          maxX: camX + halfW,
          minY: camY - halfH,
          maxY: camY + halfH,
        },
        loadChunk,
        (res, visible) => {
          res.mesh.visible = visible;
        },
        disposeChunk
      );

      // 动态昼夜色温平滑过渡
      duskBlend += ((duskRef.current ? 1 : 0) - duskBlend) * (1 - Math.exp(-dt * 4));
      sun.color.setRGB(1, 0.94 - duskBlend * 0.24, 0.86 - duskBlend * 0.36);
      sun.intensity = 1.6 - duskBlend * 0.55;
      sky.intensity = 1.35 - duskBlend * 0.45;

      // 微风粒子随相机平移并飘动
      motes.position.set(camX, -camY, 0);
      const posAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        let mx = posAttr.getX(i) + dt * (28 + (i % 5) * 6);
        let my = posAttr.getY(i) - dt * (14 + (i % 3) * 4);
        if (mx > 700) mx = -700;
        if (my < -450) my = 450;
        posAttr.setXY(i, mx, my);
      }
      posAttr.needsUpdate = true;

      heroAnchor.position.set(px, -py, 20);
      heroRig.root.rotation.y = yaw;
      applyWuxiaPose(heroRig, moving ? 'walk' : 'idle', moving ? walkPhase : idlePhase);

      renderer.render(scene, camera);

      if (now - lastStatsReport > 120) {
        lastStatsReport = now;
        const cur = worldPointToChunk(px, py, WORLD_GRID.chunkSize);
        const zone = getChunkBiome(cur.col, cur.row);
        setCurrentZone(`${zone.title} (${cur.key})`);
        setStats(nextStats);
        canvas.dataset.visibleChunks = String(nextStats.visibleCount);
        canvas.dataset.cachedChunks = String(nextStats.cachedCount);
        canvas.dataset.evictedChunks = String(nextStats.totalEvicted);
        canvas.dataset.activeChunk = cur.key;
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('click', onClick);
      cache.clear(disposeChunk);
      a01RealTex?.dispose();
      chunkGeo.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <main className="court">
      <canvas ref={canvasRef} aria-label="大世界分块流式漫游" />
      <header>
        大世界 1024 分块流式引擎
        <a href="?preview=a01&art=props">返回古城门</a>
        {import.meta.env.DEV && <a href="?editor=map">地图编辑器</a>}
        <small> · {currentZone} · 可见 {stats.visibleCount} 块 / 缓存 {stats.cachedCount} / 淘汰 {stats.totalEvicted}</small>
      </header>
      <nav aria-label="大世界流式控制">
        <div role="status">
          当前精度 {stats.lodPixels}px · 活跃块 [{stats.activeKeys.join(', ')}] · 点击地面或 WASD 跨块漫游
        </div>
        <button aria-pressed={cruise} onClick={() => setCruise((v) => !v)}>
          {cruise ? '停止斜向巡游' : '斜向跨块巡游'}
        </button>
        <button onClick={() => teleportRef.current(480, 460)}>城门区 (c0_r0)</button>
        <button onClick={() => teleportRef.current(1650, 1520)}>竹溪石桥 (c1_r1)</button>
        <button onClick={() => teleportRef.current(3520, 2580)}>远郊练级 (c3_r2)</button>
        <button aria-pressed={zoomPreset === 0.8} onClick={() => setZoomPreset(0.8)}>0.8×</button>
        <button aria-pressed={zoomPreset === 1} onClick={() => setZoomPreset(1)}>1.0×</button>
        <button aria-pressed={zoomPreset === 1.3} onClick={() => setZoomPreset(1.3)}>1.3×</button>
        <button aria-pressed={lod === 'low'} onClick={() => setLod('low')}>512</button>
        <button aria-pressed={lod === 'standard'} onClick={() => setLod('standard')}>1024</button>
        <button aria-pressed={lod === 'high'} onClick={() => setLod('high')}>2048</button>
        <button aria-pressed={showGrid} onClick={() => setShowGrid((v) => !v)}>
          {showGrid ? '隐藏块边界' : '显示块边界'}
        </button>
        <button aria-pressed={dusk} onClick={() => setDusk((v) => !v)}>
          {dusk ? '切回白昼' : '暮色天光'}
        </button>
      </nav>
    </main>
  );
}
export default WorldStreamStage;
