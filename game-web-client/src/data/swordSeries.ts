import {cloudRoutes,cloudRevision,forms,isForm,type FormId} from './liuyun.ts';
// 片名来自 Quaternius Standard 的实际 GLB。分段共享同一份适配轨道，Rec 只回警戒。
export const seriesRevision='jian-q1';
export const parts={
  combo:'Sword_Regular_Combo',dash:'Sword_Dash',a:'Sword_Regular_A',b:'Sword_Regular_B',c:'Sword_Regular_C',
  recoverA:'Sword_Regular_A_Rec',recoverB:'Sword_Regular_B_Rec',
} as const;
export type PartId=keyof typeof parts|FormId;
export function partSource(id:PartId){return isForm(id)?forms[id].title:parts[id]}
export function partRevision(id:PartId){return isForm(id)?cloudRevision:seriesRevision}
export const sequences={
  whole:{title:'Q1 · 原片连击',order:['combo'],exit:'guard'},
  chain:{title:'Q1 · 分段连击',order:['a','b','c'],exit:'guard'},
  dashA:{title:'Q2 · 突进一式',order:['dash','a','recoverA'],exit:'sheathe'},
  dashB:{title:'Q2 · 突进二式',order:['dash','a','b','recoverB'],exit:'sheathe'},
  ...cloudRoutes,
} as const satisfies Record<string,{title:string;order:readonly PartId[];exit:'guard'|'sheathe'}>;
export type SequenceId=keyof typeof sequences;
export function isSequence(id:string):id is SequenceId{return Object.hasOwn(sequences,id)}
export const ualSource={
  sha:'814eee878f82934992d3ea746c539df25e981487109c591f5efbb8dd03286f99',
  // 全部片段共用一份语义映射；下肢按目标腿长反解，指根用于恢复原片剑向。
  torso:{Hips:'pelvis',Spine:'spine_01',Spine1:'spine_02',Spine2:'spine_03',Neck:'neck_01',Head:'Head'},
  limbs:{Shoulder:'clavicle',Arm:'upperarm',ForeArm:'lowerarm',Hand:'hand',UpLeg:'thigh',Leg:'calf',Foot:'foot'},
  fingers:['index_01_r','pinky_01_r','middle_01_l'],
} as const;
