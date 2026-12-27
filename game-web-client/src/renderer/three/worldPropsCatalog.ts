import * as THREE from 'three';

export type WorldPropPrefabId =
  | 'prop-pine-tree'
  | 'prop-bamboo-grove'
  | 'prop-stone-lantern'
  | 'prop-wooden-stall'
  | 'prop-campfire'
  | 'prop-stone-stele'
  | 'prop-wooden-crate'
  | 'prop-boulder';

export interface WorldPropPrefabDef {
  id: WorldPropPrefabId;
  name: string;
  category: '植被' | '市井' | '光源' | '地貌';
  /** 逻辑像素宽/高（45° 正交投影尺度）。 */
  widthPx: number;
  heightPx: number;
  /** 脚点在贴图底部的归一化纵坐标偏移（0 = 底边，越大脚点越靠上）。 */
  anchorBottomRatio: number;
  /** 默认脚底碰撞半径（米），供地图编辑器与运行态参考。 */
  footprintRadiusM: number;
  /** 可选外部透明 PNG 贴图地址（6800 离线管线烘出真实道具后填此字段即可零代码替换）。 */
  spriteUrl?: string;
  /** 是否随行波风场微动。 */
  swayWithWind?: boolean;
  /** 是否在暮色/夜间自动提供暖光。 */
  emitsNightGlow?: boolean;
}

export interface WorldPropPlacement {
  id: string;
  prefabId: WorldPropPrefabId;
  /** 大世界逻辑像素坐标（脚点落位）。 */
  x: number;
  y: number;
  scale?: number;
  flipX?: boolean;
}

export const WORLD_PROP_CATALOG: ReadonlyArray<WorldPropPrefabDef> = [
  {
    id: 'prop-pine-tree',
    name: '古松苍树',
    category: '植被',
    widthPx: 186,
    heightPx: 218,
    anchorBottomRatio: 0.1645,
    footprintRadiusM: 0.75,
    spriteUrl: '/visual-a01/props-pack/prop-pine-tree.webp',
    swayWithWind: true,
  },
  {
    id: 'prop-bamboo-grove',
    name: '翠竹丛',
    category: '植被',
    widthPx: 126,
    heightPx: 186,
    anchorBottomRatio: 0.1372,
    footprintRadiusM: 0.55,
    spriteUrl: '/visual-a01/props-pack/prop-bamboo-grove.webp',
    swayWithWind: true,
  },
  {
    id: 'prop-stone-lantern',
    name: '古道石灯',
    category: '光源',
    widthPx: 74,
    heightPx: 84,
    anchorBottomRatio: 0.2459,
    footprintRadiusM: 0.35,
    spriteUrl: '/visual-a01/props-pack/prop-stone-lantern.webp',
    emitsNightGlow: true,
  },
  {
    id: 'prop-wooden-stall',
    name: '路边茶棚',
    category: '市井',
    widthPx: 210,
    heightPx: 172,
    anchorBottomRatio: 0.2735,
    footprintRadiusM: 1.3,
    spriteUrl: '/visual-a01/props-pack/prop-wooden-stall.webp',
  },
  {
    id: 'prop-campfire',
    name: '营地篝火',
    category: '光源',
    widthPx: 108,
    heightPx: 73,
    anchorBottomRatio: 0.4018,
    footprintRadiusM: 0.55,
    spriteUrl: '/visual-a01/props-pack/prop-campfire.webp',
    emitsNightGlow: true,
  },
  {
    id: 'prop-stone-stele',
    name: '官道指路碑',
    category: '市井',
    widthPx: 88,
    heightPx: 81,
    anchorBottomRatio: 0.1828,
    footprintRadiusM: 0.4,
    spriteUrl: '/visual-a01/props-pack/prop-stone-stele.webp',
  },
  {
    id: 'prop-wooden-crate',
    name: '行商木货箱',
    category: '市井',
    widthPx: 98,
    heightPx: 56,
    anchorBottomRatio: 0.2691,
    footprintRadiusM: 0.5,
    spriteUrl: '/visual-a01/props-pack/prop-wooden-crate.webp',
  },
  {
    id: 'prop-boulder',
    name: '青苔山石',
    category: '地貌',
    widthPx: 128,
    heightPx: 65,
    anchorBottomRatio: 0.3944,
    footprintRadiusM: 0.8,
    spriteUrl: '/visual-a01/props-pack/prop-boulder.webp',
  },
];

export function getPropPrefab(id: WorldPropPrefabId): WorldPropPrefabDef {
  return WORLD_PROP_CATALOG.find((p) => p.id === id) ?? WORLD_PROP_CATALOG[0];
}

/**
 * 大世界城郊官道、B01 竹溪两岸、寒林古道与黑风寨营地的 42 处错落古风布景：
 * 严格避开主干通行线与青石桥面通道（x ∈ [1410, 1660]），保证寻路零阻塞。
 */
export const DEFAULT_WORLD_PROPS: ReadonlyArray<WorldPropPlacement> = [
  // A01 城南出口 -> 官道沿线（茶棚、石碑、货箱、古松）
  { id: 'wp-road-stele-1', prefabId: 'prop-stone-stele', x: 1330, y: 920 },
  { id: 'wp-road-stall-1', prefabId: 'prop-wooden-stall', x: 1840, y: 690, scale: 1.05 },
  { id: 'wp-road-crate-1', prefabId: 'prop-wooden-crate', x: 1945, y: 730 },
  { id: 'wp-road-lantern-1', prefabId: 'prop-stone-lantern', x: 1745, y: 745 },
  { id: 'wp-road-pine-1', prefabId: 'prop-pine-tree', x: 1790, y: 520, scale: 1.1 },
  { id: 'wp-road-pine-2', prefabId: 'prop-pine-tree', x: 2150, y: 590, scale: 0.95, flipX: true },
  { id: 'wp-road-pine-3', prefabId: 'prop-pine-tree', x: 2580, y: 610, scale: 1.15 },
  { id: 'wp-road-boulder-1', prefabId: 'prop-boulder', x: 2040, y: 890 },
  { id: 'wp-road-bamboo-1', prefabId: 'prop-bamboo-grove', x: 1320, y: 1140 },
  { id: 'wp-road-lantern-2', prefabId: 'prop-stone-lantern', x: 1415, y: 1260 },

  // B01 竹溪石桥南北两岸（桥头石灯、翠竹林、溪畔巨石、古松、指路碑）
  { id: 'wp-b01-lantern-n', prefabId: 'prop-stone-lantern', x: 1438, y: 1420 },
  { id: 'wp-b01-lantern-s', prefabId: 'prop-stone-lantern', x: 1632, y: 1742 },
  { id: 'wp-b01-stele-n', prefabId: 'prop-stone-stele', x: 1658, y: 1385 },
  { id: 'wp-b01-bamboo-1', prefabId: 'prop-bamboo-grove', x: 1245, y: 1415, scale: 1.1 },
  { id: 'wp-b01-bamboo-2', prefabId: 'prop-bamboo-grove', x: 1120, y: 1445, flipX: true },
  { id: 'wp-b01-bamboo-3', prefabId: 'prop-bamboo-grove', x: 1290, y: 1785, scale: 1.05 },
  { id: 'wp-b01-bamboo-4', prefabId: 'prop-bamboo-grove', x: 1760, y: 1410, scale: 1.15 },
  { id: 'wp-b01-bamboo-5', prefabId: 'prop-bamboo-grove', x: 1865, y: 1755, flipX: true },
  { id: 'wp-b01-bamboo-6', prefabId: 'prop-bamboo-grove', x: 2140, y: 1405, scale: 1.05 },
  { id: 'wp-b01-bamboo-7', prefabId: 'prop-bamboo-grove', x: 2380, y: 1745 },
  { id: 'wp-b01-boulder-1', prefabId: 'prop-boulder', x: 1345, y: 1455, scale: 0.9 },
  { id: 'wp-b01-boulder-2', prefabId: 'prop-boulder', x: 1720, y: 1730, flipX: true },
  { id: 'wp-b01-boulder-3', prefabId: 'prop-boulder', x: 1190, y: 1765, scale: 1.15 },
  { id: 'wp-b01-pine-1', prefabId: 'prop-pine-tree', x: 1095, y: 1265, scale: 1.12 },
  { id: 'wp-b01-pine-2', prefabId: 'prop-pine-tree', x: 1890, y: 1275, scale: 1.05, flipX: true },
  { id: 'wp-b01-stall-s', prefabId: 'prop-wooden-stall', x: 1315, y: 1935, scale: 0.96 },

  // 寒林古道沿线（古松林、山石、路灯、货箱）
  { id: 'wp-woods-pine-1', prefabId: 'prop-pine-tree', x: 1825, y: 2220, scale: 1.18 },
  { id: 'wp-woods-pine-2', prefabId: 'prop-pine-tree', x: 2115, y: 1945, scale: 1.08, flipX: true },
  { id: 'wp-woods-pine-3', prefabId: 'prop-pine-tree', x: 2285, y: 2330, scale: 1.2 },
  { id: 'wp-woods-pine-4', prefabId: 'prop-pine-tree', x: 2640, y: 2010, scale: 1.05 },
  { id: 'wp-woods-pine-5', prefabId: 'prop-pine-tree', x: 2890, y: 2440, scale: 1.15, flipX: true },
  { id: 'wp-woods-boulder-1', prefabId: 'prop-boulder', x: 2040, y: 2210 },
  { id: 'wp-woods-boulder-2', prefabId: 'prop-boulder', x: 2560, y: 2295, scale: 1.1, flipX: true },
  { id: 'wp-woods-lantern-1', prefabId: 'prop-stone-lantern', x: 2495, y: 2080 },
  { id: 'wp-woods-bamboo-1', prefabId: 'prop-bamboo-grove', x: 2745, y: 2180 },

  // 远郊黑风寨营地（篝火、木货箱、茶棚寨棚、古松、石碑）
  { id: 'wp-camp-fire-1', prefabId: 'prop-campfire', x: 3425, y: 2495, scale: 1.15 },
  { id: 'wp-camp-stall-1', prefabId: 'prop-wooden-stall', x: 3585, y: 2375, scale: 1.12 },
  { id: 'wp-camp-crate-1', prefabId: 'prop-wooden-crate', x: 3330, y: 2565 },
  { id: 'wp-camp-crate-2', prefabId: 'prop-wooden-crate', x: 3630, y: 2595, flipX: true },
  { id: 'wp-camp-stele-1', prefabId: 'prop-stone-stele', x: 3255, y: 2445 },
  { id: 'wp-camp-pine-1', prefabId: 'prop-pine-tree', x: 3180, y: 2280, scale: 1.2 },
  { id: 'wp-camp-pine-2', prefabId: 'prop-pine-tree', x: 3760, y: 2410, scale: 1.15, flipX: true },
];

/**
 * 程序化绘制高质感 2.5D 古风摆件透明贴片（自带脚底接触影与层次笔触）。
 * 当对应 Prefab 配置了外部 `spriteUrl` 时，运行态会优先使用外部 Blender/混元透明 PNG。
 */
export function createProceduralPropTexture(def: WorldPropPrefabDef): THREE.CanvasTexture {
  const w = Math.round(def.widthPx * 1.5);
  const h = Math.round(def.heightPx * 1.5);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const cx = w / 2;
  const footY = h * (1 - def.anchorBottomRatio);

  // 统一斜向脚底接触影（匹配 45° 光向）
  ctx.save();
  ctx.fillStyle = 'rgba(18, 16, 13, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx + w * 0.06, footY + 3, w * 0.34, h * 0.08, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (def.id === 'prop-pine-tree') {
    // 树干
    ctx.fillStyle = '#4a3525';
    ctx.beginPath();
    ctx.moveTo(cx - 12, footY);
    ctx.lineTo(cx - 6, footY - h * 0.45);
    ctx.lineTo(cx + 8, footY - h * 0.45);
    ctx.lineTo(cx + 14, footY);
    ctx.closePath();
    ctx.fill();
    // 层叠古松针叶冠（暗底 + 亮面）
    const tiers = [
      { y: footY - h * 0.36, rx: w * 0.42, ry: h * 0.16, col: '#243a2b' },
      { y: footY - h * 0.52, rx: w * 0.36, ry: h * 0.15, col: '#2d4935' },
      { y: footY - h * 0.67, rx: w * 0.27, ry: h * 0.14, col: '#38593f' },
      { y: footY - h * 0.78, rx: w * 0.17, ry: h * 0.11, col: '#486d4c' },
    ];
    for (const t of tiers) {
      ctx.fillStyle = t.col;
      ctx.beginPath();
      ctx.ellipse(cx, t.y, t.rx, t.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(164, 198, 138, 0.16)';
      ctx.beginPath();
      ctx.ellipse(cx - t.rx * 0.22, t.y - t.ry * 0.25, t.rx * 0.52, t.ry * 0.45, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (def.id === 'prop-bamboo-grove') {
    const stalks = [-24, -8, 6, 22];
    for (let i = 0; i < stalks.length; i++) {
      const sx = cx + stalks[i];
      const topY = h * (0.14 + (i % 2) * 0.08);
      ctx.strokeStyle = i % 2 === 0 ? '#4d7349' : '#3a5c3a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(sx, footY);
      ctx.quadraticCurveTo(sx + (i - 1.5) * 6, (footY + topY) / 2, sx + (i - 1.5) * 12, topY);
      ctx.stroke();
      // 竹叶簇
      ctx.fillStyle = i % 2 === 0 ? '#3f6841' : '#527e4e';
      for (let k = 0; k < 4; k++) {
        const ly = topY + k * 24;
        ctx.beginPath();
        ctx.ellipse(sx + (k % 2 === 0 ? -16 : 16), ly, 22, 7, k % 2 === 0 ? -0.45 : 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (def.id === 'prop-stone-lantern') {
    ctx.fillStyle = '#7c786e';
    ctx.fillRect(cx - 18, footY - 12, 36, 12);
    ctx.fillStyle = '#8d887d';
    ctx.fillRect(cx - 8, footY - 72, 16, 60);
    // 灯笼火室
    ctx.fillStyle = '#5c5850';
    ctx.fillRect(cx - 16, footY - 102, 32, 30);
    ctx.fillStyle = '#f2c879';
    ctx.fillRect(cx - 9, footY - 96, 18, 18);
    // 攒尖石顶
    ctx.fillStyle = '#6c6860';
    ctx.beginPath();
    ctx.moveTo(cx - 26, footY - 100);
    ctx.lineTo(cx, footY - 126);
    ctx.lineTo(cx + 26, footY - 100);
    ctx.closePath();
    ctx.fill();
  } else if (def.id === 'prop-wooden-stall') {
    // 四根木柱
    ctx.fillStyle = '#563824';
    ctx.fillRect(cx - 86, footY - 110, 10, 110);
    ctx.fillRect(cx + 76, footY - 110, 10, 110);
    ctx.fillRect(cx - 56, footY - 98, 8, 92);
    ctx.fillRect(cx + 48, footY - 98, 8, 92);
    // 木案与茶壶
    ctx.fillStyle = '#754e32';
    ctx.fillRect(cx - 72, footY - 46, 144, 14);
    ctx.fillStyle = '#5a3b25';
    ctx.fillRect(cx - 64, footY - 32, 128, 28);
    // 青布斜棚顶
    ctx.fillStyle = '#3b5663';
    ctx.beginPath();
    ctx.moveTo(cx - 106, footY - 102);
    ctx.lineTo(cx - 82, footY - 156);
    ctx.lineTo(cx + 88, footY - 156);
    ctx.lineTo(cx + 108, footY - 102);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#d4b47c';
    ctx.lineWidth = 3;
    ctx.stroke();
  } else if (def.id === 'prop-campfire') {
    // 石圈与柴火
    ctx.fillStyle = '#5f5b52';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * 26, footY - 6 + Math.sin(a) * 10, 10, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#4e311d';
    ctx.fillRect(cx - 22, footY - 16, 44, 8);
    // 火焰
    ctx.fillStyle = '#f26a21';
    ctx.beginPath();
    ctx.moveTo(cx - 18, footY - 12);
    ctx.quadraticCurveTo(cx - 8, footY - 64, cx, footY - 72);
    ctx.quadraticCurveTo(cx + 12, footY - 58, cx + 18, footY - 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffd966';
    ctx.beginPath();
    ctx.moveTo(cx - 9, footY - 14);
    ctx.quadraticCurveTo(cx, footY - 48, cx + 9, footY - 14);
    ctx.closePath();
    ctx.fill();
  } else if (def.id === 'prop-stone-stele') {
    ctx.fillStyle = '#6f6c64';
    ctx.fillRect(cx - 26, footY - 16, 52, 16);
    ctx.fillStyle = '#8b877d';
    ctx.beginPath();
    ctx.roundRect(cx - 18, footY - 106, 36, 92, [14, 14, 2, 2]);
    ctx.fill();
    ctx.strokeStyle = '#4d4a43';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#3b3933';
    ctx.font = 'bold 18px "STKaiti", "KaiTi", serif';
    ctx.textAlign = 'center';
    ctx.fillText('竹', cx, footY - 72);
    ctx.fillText('溪', cx, footY - 48);
  } else if (def.id === 'prop-wooden-crate') {
    ctx.fillStyle = '#7e5938';
    ctx.fillRect(cx - 34, footY - 52, 46, 48);
    ctx.strokeStyle = '#4a311c';
    ctx.lineWidth = 3;
    ctx.strokeRect(cx - 34, footY - 52, 46, 48);
    ctx.fillStyle = '#916842';
    ctx.fillRect(cx + 2, footY - 38, 34, 34);
    ctx.strokeRect(cx + 2, footY - 38, 34, 34);
  } else {
    // prop-boulder 青苔山石
    ctx.fillStyle = '#656962';
    ctx.beginPath();
    ctx.moveTo(cx - 54, footY);
    ctx.lineTo(cx - 42, footY - 44);
    ctx.lineTo(cx - 8, footY - 68);
    ctx.lineTo(cx + 38, footY - 48);
    ctx.lineTo(cx + 56, footY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(92, 128, 78, 0.45)';
    ctx.beginPath();
    ctx.ellipse(cx - 10, footY - 48, 28, 12, -0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}
