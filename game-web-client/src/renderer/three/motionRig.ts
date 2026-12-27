import {Vector3,type Object3D} from 'three';
import {chains, rigs, sides, type RigId} from '../../data/swordMotions.ts';

// 只在待机零相位绑定，避免用出招时已经交叉的双手判断左右。离线与运行时共用校验。
export function checkRig(root:Object3D,id:RigId,family:string){
  const rig=rigs[id];
  if(family!=='jian') throw Error(`${rig.label} 缺少 ${family} 动作组`);
  const bones=new Map<string,Object3D>();
  for(const chain of chains(id)){
    for(const [i,name] of chain.entries()){
      const bone=root.getObjectByName(name);
      if(!bone || !('isBone' in bone)) throw Error(`${rig.label} 缺骨 ${name}`);
      if(i && bone.parent?.name!==chain[i-1]) throw Error(`${name} 父骨应为 ${chain[i-1]}`);
      bones.set(name,bone);
    }
  }
  const hip=bones.get('Hips')!,scale=hip.getWorldScale(new Vector3());
  if(scale.toArray().some(v=>Math.abs(v/rig.unit-1)>.001)) throw Error(`${rig.label} Hips 单位不匹配`);
  const pos=(name:string)=>bones.get(name)!.getWorldPosition(new Vector3());
  for(const part of [rig.arm,rig.thigh,'Hand','Foot']){
    if(pos('Left'+part).x<=pos('Right'+part).x) throw Error(`${part} 左右或朝向错误`);
  }
  if(pos('Head').y<=pos('Hips').y) throw Error('头身朝向错误');
  if(id==='legacy' && root.getObjectByName('SwordGrip')?.parent!==bones.get('RightHand')) throw Error('固定剑缺少 SwordGrip');
  for(const side of sides)for(const piece of rig.cloth){
    const bone=root.getObjectByName(side+piece);
    if(bone?.parent===hip && 'isBone' in bone)bones.set(bone.name,bone);
  }
  return bones;
}
