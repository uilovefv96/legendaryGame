export const heroActions = { Idle:'待机', Walk:'行走', Run:'奔跑', Draw:'拔剑', Attack:'横斩', Sheathe:'收剑' };
export type HeroAction = keyof typeof heroActions;
export type Revision = 'v1'|'v2'|'v3'|'v4'|'v5';
export function previewRevision(value:string|null,fallback:Revision):Revision {
  return value==='v1'||value==='v2'||value==='v3'||value==='v4'||value==='v5'?value:fallback;
}
export const swordsman = {
  folder: (revision:Revision)=>`/visual-a01/qingshan-${revision}/`,
  // 独立头模以颈底为原点，米制；头骨使用厘米，待机局部坐标相对镜头偏转约 61°。
  head: { folder:(revision:'v3'|'v4'|'v5')=>`/visual-a01/qingshan-head-${revision==='v5'?'v4':revision}/`, yaw:-1.062, origin:[-.01,-.052,-.018], scale:97 },
  grip: [0,11,0], hip: [.242,.097,.136],
  sheathAxis: [.14,-.55,-.82], guard: .112, tip: .74,
  catch: .30, clear: .68, cycle: {Walk:1.36,Run:2.64},
};

// 离线样件专用。实际步长由导航计算，混合只影响骨骼，不改路线或移动距离。
export const rehearsal = {
  walkSpeed:1.45, runSpeed:3.8, startRate:13, stopRate:16, gaitRate:10,
  turnRate:12, lean:.065,
  // V5 单人试装：以秒计，收步与走跑切换独立，不改变导航位移或服务器时序。
  gatherSeconds:.20, changeGaitSeconds:.24,
};
