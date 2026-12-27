import {
  isWorldPointWalkable,
  isWorldSegmentClear,
  pickManifestSpawnPoint,
  type WorldStreamManifest,
} from '../renderer/three/worldManifest';
import type { StreetPoint } from '../state/streetNavigation';
import type {
  CrowdNpcRecipe,
  ResolvedActorSpawn,
  ResolvedCrowdSpawnPlan,
  SmallAnimalRecipe,
} from '../world/crowdTypes';

/**
 * 临川古镇 20 人市井活态生态配方表（对标 1.mp4 古镇市井生态）：
 * - 严格 20 名 NPC，覆盖 male_01 / female_01 双素体、守卫/摊贩/掌柜/街坊/书生/旅人；
 * - 含 4 对结伴闲聊搭档（chatPartnerId 互指），以及晴雪天气联动台词（snowOnly / weather）。
 */
export const TOWN_CROWD_NPC_RECIPES: ReadonlyArray<CrowdNpcRecipe> = [
  {
    id: 'crowd-guard-east',
    name: '东门值守校尉',
    title: '临川城防',
    roleArchetype: 'guard',
    appearanceId: 'city-guard-sword-v1',
    bodyPreset: 'male_01',
    atlasScope: 'city',
    speedPxPerSec: 86,
    initialState: 'patrol',
    speechPool: [
      { text: '城门车马慢行，莫惊了过往行人。', kind: 'rumor' },
      { text: '雪势渐密，城楼岗哨加添炭火。', kind: 'weather', snowOnly: true },
      { text: '东市西市今日安稳，诸位游侠放心游历。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-guard-plaza',
    name: '青石街巡捕',
    title: '临川衙役',
    roleArchetype: 'guard',
    appearanceId: 'city-guard-sword-v1',
    bodyPreset: 'male_01',
    atlasScope: 'all',
    speedPxPerSec: 92,
    initialState: 'patrol',
    speechPool: [
      { text: '长街人来人往，保管好随身银两。', kind: 'rumor' },
      { text: '雨歇雪至，石板路滑，切莫纵马疾驰。', kind: 'weather', snowOnly: true },
    ],
  },
  {
    id: 'crowd-vendor-tea',
    name: '苏小娘',
    title: '暖茶摊主',
    roleArchetype: 'vendor',
    appearanceId: 'market-vendor-peach-v1',
    bodyPreset: 'female_01',
    atlasScope: 'all',
    speedPxPerSec: 68,
    initialState: 'vendor-call',
    chatPartnerId: 'crowd-villager-zhang',
    speechPool: [
      { text: '新沏的姜枣热茶，驱寒暖胃嘞！', kind: 'vendor' },
      { text: '这雪下得紧，喝碗热茶再赶路吧！', kind: 'weather', snowOnly: true },
      { text: '张伯伯，今日的干柴可比昨日潮些？', kind: 'chat' },
    ],
  },
  {
    id: 'crowd-villager-zhang',
    name: '张老汉',
    title: '街坊木匠',
    roleArchetype: 'villager',
    appearanceId: 'town-villager-brown-v1',
    bodyPreset: 'male_01',
    atlasScope: 'all',
    speedPxPerSec: 64,
    initialState: 'pause',
    chatPartnerId: 'crowd-vendor-tea',
    speechPool: [
      { text: '檐角修整妥当了，下雪也不怕漏水。', kind: 'chat' },
      { text: '一城青瓦渐渐白了头，倒真好看。', kind: 'weather', snowOnly: true },
      { text: '早年这街口可没如今这般热闹。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-vendor-lantern',
    name: '灯笼陆师傅',
    title: '纸伞灯摊',
    roleArchetype: 'vendor',
    appearanceId: 'market-vendor-amber-v1',
    bodyPreset: 'male_01',
    atlasScope: 'city',
    speedPxPerSec: 66,
    initialState: 'vendor-call',
    speechPool: [
      { text: '油纸伞、暖纱灯笼，防雪耐风！', kind: 'vendor' },
      { text: '雨歇雪至，早些把炉火和花灯点旺！', kind: 'weather', snowOnly: true },
      { text: '暮色将临，大红灯笼最衬这青瓦飞檐。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-vendor-pastry',
    name: '桂花阿婆',
    title: '点心铺子',
    roleArchetype: 'vendor',
    appearanceId: 'town-woman-ochre-v1',
    bodyPreset: 'female_01',
    atlasScope: 'all',
    speedPxPerSec: 60,
    initialState: 'vendor-call',
    speechPool: [
      { text: '刚出笼的桂花米糕，热乎着呢！', kind: 'vendor' },
      { text: '雪天吃一口甜糕，浑身都舒坦。', kind: 'weather', snowOnly: true },
      { text: '小侠客常来逛逛，老婆子给留个双份。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-vendor-cloth',
    name: '柳织娘',
    title: '锦绣布庄',
    roleArchetype: 'vendor',
    appearanceId: 'town-woman-jade-v1',
    bodyPreset: 'female_01',
    atlasScope: 'city',
    speedPxPerSec: 72,
    initialState: 'patrol',
    chatPartnerId: 'crowd-villager-lin',
    speechPool: [
      { text: '新到江南青缎，裁件风氅最是体面！', kind: 'vendor' },
      { text: '天寒了，得添几匹厚实的狐裘绒布。', kind: 'weather', snowOnly: true },
      { text: '林姑娘，你挑的那匹月白纱留着呢。', kind: 'chat' },
    ],
  },
  {
    id: 'crowd-villager-lin',
    name: '林婉儿',
    title: '绣坊女工',
    roleArchetype: 'villager',
    appearanceId: 'town-woman-cyan-v1',
    bodyPreset: 'female_01',
    atlasScope: 'city',
    speedPxPerSec: 76,
    initialState: 'patrol',
    chatPartnerId: 'crowd-vendor-cloth',
    speechPool: [
      { text: '雪花落在青缎上，倒像天然的暗纹。', kind: 'weather', snowOnly: true },
      { text: '多谢柳姐姐惦记，待会儿便去取。', kind: 'chat' },
      { text: '听说东门外竹溪新修的石桥极雅致。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-keeper-inn',
    name: '王大掌柜',
    title: '醉仙居客栈',
    roleArchetype: 'keeper',
    appearanceId: 'tea-keeper-robe-v1',
    bodyPreset: 'male_01',
    atlasScope: 'all',
    speedPxPerSec: 65,
    initialState: 'vendor-call',
    speechPool: [
      { text: '客官里边请！上房暖炕、陈年竹叶青管够！', kind: 'vendor' },
      { text: '大雪封道之前，早些进店歇脚喝口热汤。', kind: 'weather', snowOnly: true },
      { text: '楼上刚来几位江湖豪客，正在谈剑论道。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-keeper-teahouse',
    name: '茶博士周叔',
    title: '清风茶肆',
    roleArchetype: 'keeper',
    appearanceId: 'tea-keeper-robe-v1',
    bodyPreset: 'male_01',
    atlasScope: 'suburb',
    speedPxPerSec: 70,
    initialState: 'pause',
    speechPool: [
      { text: '山泉煮雪茶，清香透骨！', kind: 'vendor' },
      { text: '雪后初晴时，茶烟混着溪雾最是迷人。', kind: 'weather', snowOnly: true },
      { text: '城郊官道客旅不断，茶炉一天都不曾熄。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-scholar-shen',
    name: '沈墨言',
    title: '白鹿书生',
    roleArchetype: 'scholar',
    appearanceId: 'town-scholar-blue-v1',
    bodyPreset: 'male_01',
    atlasScope: 'all',
    speedPxPerSec: 74,
    initialState: 'patrol',
    chatPartnerId: 'crowd-scholar-chu',
    speechPool: [
      { text: '雨歇雪至，一城青瓦渐渐白了头。', kind: 'weather', snowOnly: true },
      { text: '踏雪过桥，听溪声潺潺，胜读十年书。', kind: 'chat' },
      { text: '临川文风兴盛，牌坊下常有雅集。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-scholar-chu',
    name: '楚清漪',
    title: '琴坊女史',
    roleArchetype: 'scholar',
    appearanceId: 'town-woman-ink-v1',
    bodyPreset: 'female_01',
    atlasScope: 'all',
    speedPxPerSec: 72,
    initialState: 'pause',
    chatPartnerId: 'crowd-scholar-shen',
    speechPool: [
      { text: '雪从檐上慢慢化开，滴答声恰似古琴泛音。', kind: 'weather', snowOnly: true },
      { text: '沈兄此言甚妙，正合今日词牌意境。', kind: 'chat' },
      { text: '青石巷深处新开了家墨庄，墨香甚醇。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-traveler-jianghu',
    name: '独行客韩铮',
    title: '江湖游侠',
    roleArchetype: 'traveler',
    appearanceId: 'traveler-cloak-v1',
    bodyPreset: 'male_01',
    atlasScope: 'suburb',
    speedPxPerSec: 96,
    initialState: 'patrol',
    speechPool: [
      { text: '竹溪桥南似有黑风寨眼线出没，须得留神。', kind: 'rumor' },
      { text: '风雪之中出剑，方能看清破绽。', kind: 'weather', snowOnly: true },
      { text: '前面官道茶棚可暂避风雪，歇脚再行。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-traveler-female',
    name: '燕归鸿',
    title: '青城女侠',
    roleArchetype: 'traveler',
    appearanceId: 'town-woman-swordsman-v1',
    bodyPreset: 'female_01',
    atlasScope: 'all',
    speedPxPerSec: 94,
    initialState: 'patrol',
    speechPool: [
      { text: '踏雪过桥，剑鞘上的霜花都化作水珠了。', kind: 'weather', snowOnly: true },
      { text: '临川古城虽安稳，城外寒林却藏着不少好手。', kind: 'rumor' },
      { text: '流云三式讲究身法连贯，切莫贪招。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-vendor-herbs',
    name: '百草陈郎中',
    title: '回春药摊',
    roleArchetype: 'vendor',
    appearanceId: 'herb-vendor-v1',
    bodyPreset: 'male_01',
    atlasScope: 'city',
    speedPxPerSec: 66,
    initialState: 'vendor-call',
    speechPool: [
      { text: '金创散、回气丸，行走江湖必备良药！', kind: 'vendor' },
      { text: '雪天寒气入骨，备贴驱风膏稳妥些。', kind: 'weather', snowOnly: true },
      { text: '采药人说竹溪畔的石菖蒲今年长势极好。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-villager-courier',
    name: '快脚阿福',
    title: '镖局脚夫',
    roleArchetype: 'villager',
    appearanceId: 'town-villager-indigo-v1',
    bodyPreset: 'male_01',
    atlasScope: 'suburb',
    speedPxPerSec: 98,
    initialState: 'patrol',
    speechPool: [
      { text: '借过借过！东门镖车刚卸下货！', kind: 'rumor' },
      { text: '雪积厚了推车费劲，趁早送到东市。', kind: 'weather', snowOnly: true },
    ],
  },
  {
    id: 'crowd-villager-granny',
    name: '赵大娘',
    title: '南巷街坊',
    roleArchetype: 'villager',
    appearanceId: 'town-woman-ochre-v1',
    bodyPreset: 'female_01',
    atlasScope: 'city',
    speedPxPerSec: 62,
    initialState: 'pause',
    chatPartnerId: 'crowd-villager-chen',
    speechPool: [
      { text: '陈婶，今早买的新鲜冬笋可还水灵？', kind: 'chat' },
      { text: '这场瑞雪降下来，明年收成定差不了。', kind: 'weather', snowOnly: true },
      { text: '街口的灯笼昨夜亮得真暖和。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-villager-chen',
    name: '陈婶',
    title: '南巷街坊',
    roleArchetype: 'villager',
    appearanceId: 'town-woman-peach-v1',
    bodyPreset: 'female_01',
    atlasScope: 'city',
    speedPxPerSec: 64,
    initialState: 'pause',
    chatPartnerId: 'crowd-villager-granny',
    speechPool: [
      { text: '水灵着呢！刚从竹溪那头挑来的。', kind: 'chat' },
      { text: '下雪天正好炖一锅冬笋老鸭汤！', kind: 'weather', snowOnly: true },
      { text: '家门口的白鹅一早便跑到溪边扑水去了。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-traveler-merchant',
    name: '西域行商胡伯',
    title: '驼铃商队',
    roleArchetype: 'traveler',
    appearanceId: 'traveler-merchant-v1',
    bodyPreset: 'male_01',
    atlasScope: 'suburb',
    speedPxPerSec: 78,
    initialState: 'patrol',
    speechPool: [
      { text: '临川官道平坦好走，难怪四方商旅云集。', kind: 'rumor' },
      { text: '江南飞雪别有韵味，丝绸可得苫严实了。', kind: 'weather', snowOnly: true },
      { text: '待雪晴了再启程往南州去。', kind: 'rumor' },
    ],
  },
  {
    id: 'crowd-guard-bridge',
    name: '竹溪护桥兵',
    title: '巡防兵丁',
    roleArchetype: 'guard',
    appearanceId: 'city-guard-sword-v1',
    bodyPreset: 'male_01',
    atlasScope: 'suburb',
    speedPxPerSec: 84,
    initialState: 'patrol',
    speechPool: [
      { text: '石桥拱高路窄，行人彼此照应些。', kind: 'rumor' },
      { text: '桥面落雪已扫出小径，踏雪过桥当心脚下。', kind: 'weather', snowOnly: true },
    ],
  },
];

/**
 * 市井小动物漫游配方表（7 只，覆盖 horse / dog / cat / goose）：
 * 为古镇增添生活烟火气，共享几何材质低开销渲染。
 */
export const TOWN_SMALL_ANIMAL_RECIPES: ReadonlyArray<SmallAnimalRecipe> = [
  {
    id: 'animal-horse-gate',
    species: 'horse',
    label: '驿站枣红马',
    atlasScope: 'all',
    roamRadiusPx: 95,
    speedPxPerSec: 46,
  },
  {
    id: 'animal-horse-road',
    species: 'horse',
    label: '官道白马',
    atlasScope: 'suburb',
    roamRadiusPx: 110,
    speedPxPerSec: 48,
  },
  {
    id: 'animal-dog-alley',
    species: 'dog',
    label: '巷口大黄犬',
    atlasScope: 'all',
    roamRadiusPx: 145,
    speedPxPerSec: 72,
  },
  {
    id: 'animal-dog-market',
    species: 'dog',
    label: '茶棚小花狗',
    atlasScope: 'all',
    roamRadiusPx: 130,
    speedPxPerSec: 74,
  },
  {
    id: 'animal-cat-eave',
    species: 'cat',
    label: '檐下橘猫',
    atlasScope: 'city',
    roamRadiusPx: 95,
    speedPxPerSec: 54,
  },
  {
    id: 'animal-cat-inn',
    species: 'cat',
    label: '客栈三花猫',
    atlasScope: 'all',
    roamRadiusPx: 90,
    speedPxPerSec: 52,
  },
  {
    id: 'animal-goose-stream',
    species: 'goose',
    label: '溪畔大白鹅',
    atlasScope: 'all',
    roamRadiusPx: 115,
    speedPxPerSec: 58,
    nearWater: true,
  },
];

interface AnchorCandidate {
  point: StreetPoint;
  label: string;
}

const PROBE_ANGLES = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75, Math.PI, -Math.PI * 0.75, -Math.PI * 0.5, -Math.PI * 0.25];
const PROBE_RADII = [75, 110, 55, 145];

/** 收集当前清单内所有去重且可通行的枢纽候选点 */
function collectWalkableAnchors(manifest: WorldStreamManifest): AnchorCandidate[] {
  const candidates: AnchorCandidate[] = [];
  const pushUnique = (pt: StreetPoint, label: string) => {
    if (!isWorldPointWalkable(manifest, pt)) return;
    const dup = candidates.some((c) => Math.hypot(c.point.x - pt.x, c.point.y - pt.y) < 18);
    if (!dup) {
      candidates.push({ point: { x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) }, label });
    }
  };

  for (const lm of manifest.landmarks) {
    pushUnique({ x: lm.x, y: lm.y }, `${lm.id} ${lm.name}`);
  }
  for (const j of manifest.junctions) {
    pushUnique({ x: j.x, y: j.y }, 'junction');
  }

  // 若地标与路点极少，退回默认出生点及网格扫描探测
  if (candidates.length === 0) {
    const fallback = pickManifestSpawnPoint(manifest);
    pushUnique(fallback, 'spawn-fallback');
  }
  if (candidates.length === 0) {
    const maxW = manifest.grid.cols * manifest.grid.chunkSize;
    const maxH = manifest.grid.rows * manifest.grid.chunkSize;
    for (let gy = 128; gy <= maxH - 128 && candidates.length < 16; gy += 192) {
      for (let gx = 128; gx <= maxW - 128 && candidates.length < 16; gx += 192) {
        pushUnique({ x: gx, y: gy }, 'grid-scan');
      }
    }
  }
  return candidates;
}

/** 从指定枢纽点寻找至少 2 个双向直线畅通（无阻挡、不涉水）的巡逻航点 */
function buildClearWaypointsAround(
  manifest: WorldStreamManifest,
  origin: StreetPoint,
  allAnchors: ReadonlyArray<AnchorCandidate>,
  desiredSpanPx: number,
  seedIdx: number
): StreetPoint[] {
  // 1. 优先尝试与其他可通行枢纽连线（确保巡逻路径自然沿街道延伸）
  const clearPeers = allAnchors
    .map((a) => ({ a: a.point, dist: Math.hypot(a.point.x - origin.x, a.point.y - origin.y) }))
    .filter((item) => item.dist >= 55 && item.dist <= 560 && isWorldSegmentClear(manifest, origin, item.a))
    .sort((x, y) => Math.abs(x.dist - desiredSpanPx) - Math.abs(y.dist - desiredSpanPx));

  if (clearPeers.length > 0) {
    const p1 = clearPeers[seedIdx % Math.min(3, clearPeers.length)].a;
    // 寻找能与 origin、p1 形成闭环三角形的第三点
    const p2 = clearPeers.find(
      (item) =>
        Math.hypot(item.a.x - p1.x, item.a.y - p1.y) >= 48 &&
        isWorldSegmentClear(manifest, p1, item.a) &&
        isWorldSegmentClear(manifest, item.a, origin)
    )?.a;
    return p2 ? [{ ...origin }, { ...p1 }, { ...p2 }] : [{ ...origin }, { ...p1 }];
  }

  // 2. 若枢纽跨度太大或有拐角遮挡，则在八方位半径内探测无阻挡局部巡逻点
  const localClear: StreetPoint[] = [];
  for (let i = 0; i < PROBE_ANGLES.length; i++) {
    const angle = PROBE_ANGLES[(i + seedIdx) % PROBE_ANGLES.length];
    for (const r of PROBE_RADII) {
      const candidate: StreetPoint = {
        x: Number((origin.x + Math.cos(angle) * r).toFixed(2)),
        y: Number((origin.y + Math.sin(angle) * r).toFixed(2)),
      };
      if (isWorldPointWalkable(manifest, candidate) && isWorldSegmentClear(manifest, origin, candidate)) {
        localClear.push(candidate);
        break;
      }
    }
    if (localClear.length >= 2) break;
  }

  if (localClear.length >= 2 && isWorldSegmentClear(manifest, localClear[0], localClear[1])) {
    return [{ ...origin }, localClear[0], localClear[1]];
  }
  if (localClear.length >= 1) {
    return [{ ...origin }, localClear[0]];
  }

  // 3. 极端狭窄点兜底：微移一步确保仍有 >=2 个有效航点
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2;
    const near: StreetPoint = {
      x: Number((origin.x + Math.cos(ang) * 24).toFixed(2)),
      y: Number((origin.y + Math.sin(ang) * 24).toFixed(2)),
    };
    if (isWorldPointWalkable(manifest, near) && isWorldSegmentClear(manifest, origin, near)) {
      return [{ ...origin }, near];
    }
  }

  return [{ ...origin }, { ...origin }];
}

/** 在给定枢纽点附近挑选一个合法、不重叠且直线可达的轻微偏移出生点 */
function pickOffsetSpawn(
  manifest: WorldStreamManifest,
  hub: StreetPoint,
  slotIndex: number
): StreetPoint {
  if (slotIndex === 0) return { ...hub };
  const angle = (slotIndex * 2.39996) % (Math.PI * 2); // 黄金角分散站位
  for (const radius of [36, 56, 22, 76]) {
    const pt: StreetPoint = {
      x: Number((hub.x + Math.cos(angle) * radius).toFixed(2)),
      y: Number((hub.y + Math.sin(angle) * radius).toFixed(2)),
    };
    if (isWorldPointWalkable(manifest, pt) && isWorldSegmentClear(manifest, hub, pt)) {
      return pt;
    }
  }
  return { ...hub };
}

function scoreAnchorForNpc(anchor: AnchorCandidate, npc: CrowdNpcRecipe, manifest: WorldStreamManifest): number {
  const lbl = anchor.label.toLowerCase();
  let score = 1;
  if (npc.roleArchetype === 'guard' && /门|gate|哨|巡|bridge|桥/.test(lbl)) score += 6;
  if ((npc.roleArchetype === 'vendor' || npc.roleArchetype === 'keeper') && /市|摊|茶|酒|客栈|广场|plaza|stall|inn|pavilion|chaguan/.test(lbl)) score += 6;
  if ((npc.roleArchetype === 'scholar' || npc.roleArchetype === 'traveler') && /桥|牌坊|官道|road|bridge|paifang/.test(lbl)) score += 5;
  if (npc.atlasScope === 'city' && /a0[1-6]|city/.test(lbl)) score += 3;
  if (npc.atlasScope === 'suburb' && /b0[0-1]|suburb|bridge|road|wild/.test(lbl)) score += 3;
  if (manifest.worldId.includes('city') && /a03|plaza|广场/.test(lbl)) score += 1;
  return score;
}

function scoreAnchorForAnimal(anchor: AnchorCandidate, animal: SmallAnimalRecipe, manifest: WorldStreamManifest): number {
  const lbl = anchor.label.toLowerCase();
  let score = 1;
  if (animal.nearWater) {
    if (/桥|溪|水|bridge|stream|water/.test(lbl)) score += 8;
    for (const wz of manifest.waterZones) {
      const cx = (wz.minX + wz.maxX) * 0.5;
      const cy = (wz.minY + wz.maxY) * 0.5;
      if (Math.hypot(anchor.point.x - cx, anchor.point.y - cy) < 380) score += 6;
    }
  }
  if (animal.species === 'horse' && /门|官道|驿|gate|road|b00|a01/.test(lbl)) score += 7;
  if ((animal.species === 'dog' || animal.species === 'cat') && /市|巷|茶|客栈|广场|plaza|street|inn|chaguan/.test(lbl)) score += 5;
  return score;
}

/**
 * 数据驱动生成所有市井 NPC 与小动物的合法出生点及巡逻航点：
 * - 自动适配临川大主城（A01~A06）、城郊东线（B00~B01）与默认城郊大世界；
 * - 严格通过 isWorldPointWalkable / isWorldSegmentClear 校验，杜绝落入墙体、深水或阻挡物；
 * - 保证每个个体至少拥有 >=2 个直线畅通的巡逻航点，结伴闲聊对共享邻近枢纽。
 */
export function resolveCrowdSpawnPoints(
  manifest: WorldStreamManifest,
  npcs: ReadonlyArray<CrowdNpcRecipe> = TOWN_CROWD_NPC_RECIPES,
  animals: ReadonlyArray<SmallAnimalRecipe> = TOWN_SMALL_ANIMAL_RECIPES
): ResolvedCrowdSpawnPlan {
  const allAnchors = collectWalkableAnchors(manifest);
  // 预先筛选具备有效局部畅通航点的枢纽，确保最终生成的点一定能顺利走通
  const anchors = allAnchors.filter((a) => isWorldPointWalkable(manifest, a.point));
  const pool = anchors.length > 0 ? anchors : [{ point: pickManifestSpawnPoint(manifest), label: 'fallback' }];

  const hubUsage = new Map<number, number>();
  const partnerHubIndex = new Map<string, number>();
  const npcSpawns: Record<string, ResolvedActorSpawn> = {};

  npcs.forEach((npc, idx) => {
    let chosenIdx = -1;
    if (npc.chatPartnerId && partnerHubIndex.has(npc.chatPartnerId)) {
      chosenIdx = partnerHubIndex.get(npc.chatPartnerId)!;
    } else {
      let bestScore = -Infinity;
      for (let i = 0; i < pool.length; i++) {
        const used = hubUsage.get(i) ?? 0;
        const s = scoreAnchorForNpc(pool[i], npc, manifest) - used * 3.5;
        if (s > bestScore) {
          bestScore = s;
          chosenIdx = i;
        }
      }
      if (chosenIdx < 0) chosenIdx = idx % pool.length;
      if (npc.chatPartnerId) {
        partnerHubIndex.set(npc.id, chosenIdx);
      }
    }

    const usedCount = hubUsage.get(chosenIdx) ?? 0;
    hubUsage.set(chosenIdx, usedCount + 1);

    const hub = pool[chosenIdx].point;
    const spawnPoint = pickOffsetSpawn(manifest, hub, usedCount);
    const waypoints = buildClearWaypointsAround(manifest, spawnPoint, pool, npc.roleArchetype === 'vendor' ? 95 : 185, idx);

    npcSpawns[npc.id] = {
      id: npc.id,
      spawnPoint,
      waypoints,
    };
  });

  const animalSpawns: Record<string, ResolvedActorSpawn> = {};
  animals.forEach((animal, idx) => {
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const used = hubUsage.get(i) ?? 0;
      const s = scoreAnchorForAnimal(pool[i], animal, manifest) - used * 2.0;
      if (s > bestScore) {
        bestScore = s;
        bestIdx = i;
      }
    }
    const usedCount = hubUsage.get(bestIdx) ?? 0;
    hubUsage.set(bestIdx, usedCount + 1);

    const hub = pool[bestIdx].point;
    const spawnPoint = pickOffsetSpawn(manifest, hub, usedCount + 1);
    const waypoints = buildClearWaypointsAround(manifest, spawnPoint, pool, animal.roamRadiusPx, idx + 7);

    animalSpawns[animal.id] = {
      id: animal.id,
      spawnPoint,
      waypoints,
    };
  });

  return {
    npcs: npcSpawns,
    animals: animalSpawns,
  };
}
