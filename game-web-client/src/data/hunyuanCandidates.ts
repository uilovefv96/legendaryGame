/**
 * 混元网页试制结果的脱敏审查清单。
 * 这里只记录可提交到 Git 的评审信息；原始 GLB 保存在仓库外的独立资产库，
 * 浏览器不得根据这里的字段拼接或请求源文件。
 */
export type HunyuanCandidateStatus = '参考' | '需拆分' | '失败';

export type HunyuanCandidate = {
  id: string;
  title: string;
  category: string;
  status: HunyuanCandidateStatus;
  source: string;
  result: string;
  checks: string[];
  next: string;
  stats?: { file: string; triangles: string; vertices: string; meshes: string };
  thumbnail: string;
};

export const hunyuanCandidates: HunyuanCandidate[] = [
  {
    id: 'character-male-01-v1',
    title: 'Male_01 基础人体候选',
    category: '角色 / 素体',
    status: '参考',
    source: '混元 3D Studio V3.6 Flash · 文生 3D · 2026-12-27',
    result: '生成结果是无头长袍形体，保留比例和衣装轮廓参考价值，不能作为统一裸素体。',
    checks: ['缺失头部', '衣装与身体一体', '未绑定统一骨架'],
    next: '继续使用项目 Male_01 素体；从该候选提取比例、袖口和下摆参考。',
    stats: { file: '55.6 MB', triangles: '1,998,682', vertices: '1,030,897', meshes: '1' },
    thumbnail: '/assets/review/hunyuan/character-male-01-v1.png',
  },
  {
    id: 'character-qingshan-cloth-v1',
    title: '青衫衣装候选',
    category: '角色 / 衣装',
    status: '需拆分',
    source: '混元 3D Studio V3.6 Flash · 文生 3D · 2026-12-27',
    result: '交领、腰带、分腿袍摆和靴子可辨，但输出是整身角色，尚未成为可换装模块。',
    checks: ['衣装与身体一体', '未绑定统一骨架', '待权重和碰撞检查'],
    next: 'Blender 拆分衣装并投射到 Male_01；完成权重、衣领和跑步变形评审后再考虑低模。',
    stats: { file: '56.3 MB', triangles: '1,998,848', vertices: '1,047,770', meshes: '1' },
    thumbnail: '/assets/review/hunyuan/character-qingshan-cloth-v1.png',
  },
  {
    id: 'weapon-straight-sword-sheath-v1',
    title: '直剑与剑鞘候选',
    category: '武器 / 挂件',
    status: '需拆分',
    source: '混元 3D Studio V3.6 Flash · 文生 3D · 2026-12-27',
    result: '剑刃、护手、剑柄和鞘口轮廓可辨，适合做挂点样例，但目前是静态组合网格。',
    checks: ['1,271,170 面', '需拆分剑与鞘', '需校准右手握点和左腰鞘口'],
    next: '离线 simplify、512 WebP 和 validate；再在 V5 工作台验证右手垂剑与左腰归鞘挂点。',
    stats: { file: '36.2 MB', triangles: '1,271,170', vertices: '657,682', meshes: '1' },
    thumbnail: '/assets/review/hunyuan/weapon-straight-sword-sheath-v1.png',
  },
  {
    id: 'character-town-guard-v1',
    title: '城门守卫候选',
    category: '角色 / NPC 外观',
    status: '参考',
    source: '混元 3D Studio V3.6 Flash · 文生 3D · 2026-12-27',
    result: '甲胄、腰甲、靴子和头部轮廓完整，适合做 NPC 造型参考，不能直接替换正式 NPC。',
    checks: ['服装与身体一体', '未绑定 Male_01 骨架', '动作适配未验证'],
    next: '提取甲片分层和配色；正式接入需走统一骨架、挂点、减面和页面评审。',
    stats: { file: '56.7 MB', triangles: '1,998,042', vertices: '1,051,358', meshes: '1' },
    thumbnail: '/assets/review/hunyuan/character-town-guard-v1.png',
  },
];

export const hunyuanFailedTasks = [
  { id: 'character-head-hair-v1', title: '头部 / 发型候选', reason: '网页生成任务失败，未产生可审查 GLB。' },
  { id: 'qingshan-run-v1', title: '青衫跑步重定向', reason: '混元动作任务失败，当前继续使用项目内动作片段。' },
];
