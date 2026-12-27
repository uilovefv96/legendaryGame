import * as T from 'three';
import {sequences,partSource,type PartId,type SequenceId} from '../../data/swordSeries';
import {isCloud} from '../../data/liuyun';
import {jianGrip} from '../../data/swordMotions';
import {swordsman} from '../../data/qingshan';

export type SeriesData={revision:string;rig:string;weapon:string;source:string;duration:number;
  tracks:Record<string,number[]>;reference:number[];pitch:number[]};
export type ExitCue={phase:number;kind:'stop'|'run';seconds:number};
type Clip={action:T.AnimationAction;data:SeriesData};
export interface SeriesModel {
  root: T.Object3D;
  clips: T.AnimationClip[];
  duration(name: 'Idle'|'Sheathe'|'Run'): number;
  syncGear(name: 'Attack'|'Run'|'Sheathe'|'Idle', phase: number, p: number, stride: number, gripPitch?: number): void;
}
const gather=.32,exitTime=.24;
export function createSeries(model:SeriesModel,mixer:T.AnimationMixer,bind:(c:T.AnimationClip)=>T.AnimationAction,grip:(pitch:number)=>void){
  const installed=new Map<PartId,Clip>();
  const builtin=(name:string)=>bind(model.clips.find(c=>c.name===name)!);
  const sheathe=builtin('Sheathe'),idle=builtin('Idle'),run=builtin('Run'),free=builtin('FreeIdle');
  const durationOf=(k:PartId)=>installed.get(k)?.data.duration??0;
  const ready=(id:SequenceId)=>sequences[id].order.every(k=>installed.has(k));
  const span=(id:SequenceId)=>sequences[id].order.reduce((n,k)=>n+durationOf(k),0);
  const duration=(id:SequenceId)=>span(id)+(sequences[id].exit==='sheathe'?gather+model.duration('Sheathe'):0);
  const displacement=new T.Vector3();
  function reset(){
    for(const {action} of installed.values())action.setEffectiveWeight(0);
    for(const a of [sheathe,idle,run,free])a.setEffectiveWeight(0);
    displacement.set(0,0,0);
  }
  function install(id:PartId,data:SeriesData,clip:T.AnimationClip){
    const n=data.tracks.translation.length/3;
    if(data.reference.length!==3*n||!data.reference.every(Number.isFinite)||data.pitch.length!==n||
      !data.pitch.every(p=>Number.isFinite(p)&&p>=0&&p<=jianGrip.oblique+1e-6))throw Error(`无效握姿或位移 ${id}`);
    installed.set(id,{action:bind(clip),data});
  }
  const origin=new T.Vector3(),next=new T.Vector3();
  // 以绝对时间寻址，拖动、慢放、取消与从头播放不依赖前一次姿态。根曲线交给舞台父组，绝不写回实体。
  function sample(id:SequenceId,phase:number,cue?:ExitCue){
    reset();const {order,exit}=sequences[id];
    let time=(cue?.phase??phase)*duration(id),angle=0;
    let label:string=partSource(order[0]);
    const activate=(action:T.AnimationAction,weight:number,seconds:number)=>{
      action.time=seconds;action.setEffectiveWeight(weight);
    };
    const end=span(id),tail=time-end;
    const sheathTime=Math.max(0,tail-gather);
    const change=exit==='sheathe'?T.MathUtils.smoothstep(tail,0,gather):0;
    const cancel=cue?T.MathUtils.smoothstep(cue.seconds,0,exitTime):0;
    for(const [i,k] of order.entries()){
      const {action,data}=installed.get(k)!,{reference,pitch,duration:d}=data;
      const u=Math.min(1,time/d)*(pitch.length-1),j=Math.min(pitch.length-2,Math.floor(u));
      origin.fromArray(reference,j*3).lerp(next.fromArray(reference,j*3+3),u-j);
      displacement.add(origin);displacement.y=0;
      if(time>d&&i<order.length-1){time-=d;continue}
      const previous=i?installed.get(order[i-1])!:null;
      const blend=previous&&!isCloud(id)?T.MathUtils.smoothstep(time,0,.055):1;
      const external=(1-change)*(1-cancel);
      if(previous)activate(previous.action,external*(1-blend),previous.data.duration);
      activate(action,external*blend,Math.min(d,time));label=partSource(k);
      const value=T.MathUtils.lerp(pitch[j],pitch[j+1],u-j);
      angle=external*T.MathUtils.lerp(previous?.data.pitch.at(-1)??value,value,blend);break;
    }
    let p=1;
    if(change>0){
      p=1-Math.min(1,sheathTime/model.duration('Sheathe'));
      const armed=T.MathUtils.smoothstep(p,0,.16);
      activate(sheathe,change*armed,sheathTime);activate(free,change*(1-armed),0);
      label=tail<gather?'回正':p<swordsman.catch?'剑随鞘':'归鞘';
    }else if(cue){
      const running=cue.kind==='run';
      activate(running?run:idle,cancel,cue.seconds%(running?model.duration('Run'):model.duration('Idle')));
      if(running)displacement.z+=swordsman.cycle.Run*Math.max(0,cue.seconds-exitTime/2)/model.duration('Run');
      label=running?'接垂剑跑':'停手';
    }
    mixer.update(0);grip(angle);
    const gait=cue?.kind==='run'?(cue.seconds/model.duration('Run'))%1:phase;
    model.syncGear(change>0?'Sheathe':cue?.kind==='run'?'Run':cue?'Idle':'Attack',change>0?1-p:gait,p,1,angle);
    model.root.updateMatrixWorld(true);
    return label;
  }
  return {ready,install,sample,reset,duration,displacement,canCancel:(id:SequenceId,phase:number)=>isCloud(id)||phase*duration(id)<span(id)};
}
