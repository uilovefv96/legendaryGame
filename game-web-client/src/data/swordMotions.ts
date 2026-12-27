// 开发态全身对照。键为动作语义，右侧为该修订真实骨名；发束、手指等沿用角色待机姿势。
export const rigs={
  legacy:{label:'旧版剑客',file:'props/swordsman.glb',count:17,unit:1,arm:'UpperArm',fore:'Forearm',thigh:'Thigh',shin:'Shin',
    spine:['Spine2'],neck:[],shoulder:[],cloth:[],grip:'固定剑',tip:.92},
  v5:{label:'青衫剑客',file:'qingshan-v5/hero.glb',count:51,unit:.01,arm:'Arm',fore:'ForeArm',thigh:'UpLeg',shin:'Leg',
    spine:['Spine','Spine1','Spine2'],neck:['Neck'],shoulder:['Shoulder'],cloth:['Apron','Train'],grip:'独立青锋',tip:.74},
} as const;
export type RigId=keyof typeof rigs;
export const sides=['Left','Right'] as const;
export const moves={
  thrust:{label:'踏步直刺',clip:'thrust-loop',step:[.22,.43,.64,.97],reach:.31,accent:.33},
  slash:{label:'转髋斩击',clip:'slash-loop',step:[.25,.48,.67,.98],reach:.24,accent:.37},
} as const;
export type MoveId=keyof typeof moves;
export const motionRevision='jian-r1';
// 本次只改独立青锋的直刺。旧版的剑与手在同一蒙皮里，不能套独立剑的握姿。
// 斜握以横握为零，柄在手掌局部 X 轴上转动。掌型和挂点统一按同一个角度采样。
export const jianGrip={regular:0,oblique:51*Math.PI/180};
export const thrustGrip={revision:'jian-r2',pitch:jianGrip.oblique};
export const gripProfiles={legacy:{thrust:'regular',slash:'regular'},v5:{thrust:'oblique',slash:'regular'}} as const;
export function clipRevision(id:RigId,move:MoveId){
  return id==='v5' && move==='thrust'?thrustGrip.revision:motionRevision;
}

export function chains(id:RigId){
  const r=rigs[id];
  return [['Hips',...r.spine,...r.neck,'Head'],...sides.flatMap(s=>[
    ['Hips',s+r.thigh,s+r.shin,s+'Foot'],
    ['Spine2',...r.shoulder.map(n=>s+n),s+r.arm,s+r.fore,s+'Hand'],
  ])];
}
