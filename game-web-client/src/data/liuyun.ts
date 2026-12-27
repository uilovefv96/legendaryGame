// 时间以秒计，帧号只用于离线烘焙。接触点是演武提示，不是技能判定。
export const cloudRevision='jian-b1';
export const forms={
  fuyun:{title:'拂云',frames:54,light:16,contact:27,fade:38},
  chuanlin:{title:'穿林',frames:48,light:17,contact:25,fade:34},
  huifeng:{title:'回风',frames:72,light:20,contact:31,fade:46},
} as const;
export type FormId=keyof typeof forms;
export const cloudRoutes={
  liuyun:{title:'流云三式',order:['fuyun','chuanlin','huifeng'],exit:'guard'},
  fuyun:{title:'拂云',order:['fuyun'],exit:'guard'},
  chuanlin:{title:'穿林',order:['chuanlin'],exit:'guard'},
  huifeng:{title:'回风',order:['huifeng'],exit:'guard'},
} as const;
export type CloudId=keyof typeof cloudRoutes;
export function isCloud(id:string):id is CloudId{return Object.hasOwn(cloudRoutes,id)}
export function isForm(id:string):id is FormId{return Object.hasOwn(forms,id)}
export const effects=['素招','挥空','格挡','命中'] as const;
export type Effect=typeof effects[number];
export const sampleRate=60;
export const practicePost={x:-.18,z:1.74,radius:.15};
export function accents(id:CloudId){
  let start=0;
  return cloudRoutes[id].order.map(key=>{
    const form=forms[key],at=(frame:number)=>start+frame/sampleRate;
    const cue={key,light:at(form.light),contact:at(form.contact),fade:at(form.fade)};
    start=at(form.frames);return cue;
  });
}
