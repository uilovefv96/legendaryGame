import * as T from 'three';
import {GLTFLoader,type GLTF} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {moves,rigs,clipRevision,thrustGrip,type MoveId,type RigId} from '../../data/swordMotions';
import {fitThrustGrip} from './thrustGrip';
import {checkRig} from './motionRig';
import {disposeModel,loadSwordsman,type Swordsman} from './qingshan';

type MotionData={revision:string;rig:string;weapon:string;source:string;duration:number;tracks:Record<string,number[]>};
export function parseMotion(data:MotionData,id:RigId,move:MoveId,bones:Map<string,T.Object3D>){
  if(data.revision!==clipRevision(id,move) || data.rig!==id || data.weapon!=='jian' || data.source!==moves[move].clip)
    throw Error('动作修订、骨架或武器不匹配');
  const {duration,tracks}=data,count=tracks.translation?.length/3;
  if(!Number.isFinite(duration)||duration<=0 || !Number.isInteger(count)||count<2||count>600) throw Error('动作时长或帧数错误');
  const times=Array.from({length:count},(_,i)=>i*duration/(count-1));
  function values(name:string,width:number){
    const a=tracks[name];
    if(!Array.isArray(a)||a.length!==count*width||!a.every(Number.isFinite)) throw Error(`无效轨道 ${name}`);
    if(width===4)for(let i=0;i<a.length;i+=4){
      if(Math.abs(Math.hypot(a[i],a[i+1],a[i+2],a[i+3])-1)>.001) throw Error(`无效旋转 ${name}`);
    }
    return a;
  }
  // 只绑定已登记的局部骨骼，忽略源位移参考，外置数据不能修改实体坐标或挂件。
  return new T.AnimationClip(move,duration,[new T.VectorKeyframeTrack('Hips.position',times,values('translation',3)),
    ...Array.from(bones.keys(),name=>new T.QuaternionKeyframeTrack(name+'.quaternion',times,values(name,4)))]);
}

export function makePlayer(model:GLTF|Swordsman,id:RigId){
  const modern='root' in model?model:null,legacy='scene' in model?model:null;
  const root=modern?.root??legacy!.scene;
  const mixer=new T.AnimationMixer(root);
  const bind=(c:T.AnimationClip)=>{
    const action=mixer.clipAction(c).play();action.paused=true;action.setEffectiveWeight(0);return action;
  };
  if(legacy){
    root.traverse(o=>{if(o instanceof T.Mesh)o.castShadow=o.receiveShadow=true});
    const rest=new T.AnimationMixer(root);
    rest.clipAction(legacy.animations.find(a=>a.name==='Idle')!).play();rest.setTime(0);
  }
  const bones=checkRig(root,id,'jian');
  const poseGrip=modern?fitThrustGrip(root):null;
  const fallback=bind(legacy?legacy.animations.find(a=>a.name==='Attack')!:modern!.attackClip);
  const actions=new Map<MoveId,T.AnimationAction>();
  const grip=root.getObjectByName('SwordGrip')!;
  const feet=[bones.get('LeftFoot')!,bones.get('RightFoot')!];
  const tip=modern?new T.Vector3(0,0,rigs[id].tip):new T.Vector3(0,rigs[id].tip,0);
  const base=modern?.sword??grip;
  return {id,root,feet,grip,
    install(move:MoveId,data:MotionData){actions.set(move,bind(parseMotion(data,id,move,bones)))},
    available(move:MoveId){return actions.has(move)},
    duration(move:MoveId){return (actions.get(move)??fallback).getClip().duration},
    sample(move:MoveId,phase:number){
      const selected=actions.get(move);
      for(const action of actions.values()){
        action.setEffectiveWeight(Number(action===selected));action.time=phase*action.getClip().duration;
      }
      fallback.setEffectiveWeight(Number(!selected));fallback.time=phase*fallback.getClip().duration;
      const extended=!!selected && clipRevision(id,move)===thrustGrip.revision;
      mixer.update(0);poseGrip?.(extended);modern?.holdSword(phase,extended?thrustGrip.pitch:0);
      root.updateMatrixWorld(true);
    },
    tip(out:T.Vector3){return base.localToWorld(out.copy(tip))},
    destroy(){
      mixer.stopAllAction();mixer.uncacheRoot(root);root.removeFromParent();
      if(modern)modern.destroy();else disposeModel(root);
    },
  };
}
export type MotionPlayer=ReturnType<typeof makePlayer>;

export async function loadPlayer(id:RigId,signal:AbortSignal){
  const model=id==='v5'?await loadSwordsman('hero','v5'):await new GLTFLoader().loadAsync('/visual-a01/'+rigs[id].file);
  let player:MotionPlayer;
  try {player=makePlayer(model,id)}catch(error){
    if('root' in model)model.destroy();else disposeModel(model.scene);
    throw error;
  }
  // 两招预载，切换只改权重。单片缺失只回退对应槽，不让失败的一侧阻塞另一侧。
  await Promise.all((Object.keys(moves) as MoveId[]).map(async move=>{
    try{
      const response=await fetch(`/visual-a01/${clipRevision(id,move)}/${id}-${move}.json`,{signal});
      if(!response.ok)throw Error(`HTTP ${response.status}`);
      player.install(move,await response.json());
    }catch(error){if(!signal.aborted)console.warn(`${id} ${move} 回退原片`,error)}
  }));
  return player;
}
