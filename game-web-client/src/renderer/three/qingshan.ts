import * as T from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { heroActions, swordsman as spec, type HeroAction, type Revision } from '../../data/qingshan';
import { createQingfeng } from './qingfeng';
import { createSeries, type SeriesData, type SeriesModel } from './swordSeries';
import type { PartId } from '../../data/swordSeries';

export function disposeModel(root:T.Object3D) {
  const textures = new Set<T.Texture>();
  root.traverse(o => {
    if (o instanceof T.SkinnedMesh) o.skeleton.dispose();
    if (!(o instanceof T.Mesh)) return;
    o.geometry.dispose();
    for (const mat of [o.material].flat()) {
      for (const value of Object.values(mat)) if (value instanceof T.Texture) textures.add(value);
      mat.dispose();
    }
  });
  textures.forEach(t => { t.dispose(); if(typeof ImageBitmap!=='undefined' && t.image instanceof ImageBitmap) t.image.close(); });
}

// 两个独立的刚性部件，局部 +Z 分别为剑锋和鞘底方向。剑原点在握柄中部。
function equipment() {
  const sword = new T.Group(), sheath = new T.Group();
  sword.name = 'Jian'; sheath.name = 'Scabbard';
  const bronze = 0xd4a75e, wood = 0x36201a;
  function part(group:T.Group, name:string, shape:T.BufferGeometry, z:number, color:number, metal=.32) {
    const mesh = new T.Mesh(shape,new T.MeshStandardMaterial({ color, metalness:metal, roughness:.47, flatShading:true }));
    mesh.position.z = z;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  }
  function band(g:T.Group, z:number, r:number, len:number, color:number) {
    return part(g,'Fitting',new T.CylinderGeometry(r,r,len,10).rotateX(Math.PI/2),z,color);
  }
  band(sword,0,.017,.217,0x492522);
  band(sword,-.112,.027,.036,bronze);
  band(sword,.082,.02,.024,bronze);
  part(sword,'Guard',new T.CylinderGeometry(.069,.053,.023,8).rotateX(Math.PI/2).scale(1,.44,1),.10,bronze);
  const length=spec.tip-spec.guard;
  const blade=new T.CylinderGeometry(.017,.023,length-.067,4).rotateX(Math.PI/2).scale(1,.38,1);
  part(sword,'Blade',blade,spec.guard+(length-.067)/2,0xd7e5e8,.24);
  part(sword,'Tip',new T.ConeGeometry(.017,.067,4).rotateX(Math.PI/2).scale(1,.38,1),spec.tip-.0335,0xe1ebec,.24);
  band(sheath,length/2,.031,length,wood).scale.y=.65;
  for (const z of [.013,.151,length-.014]) band(sheath,z,.034,.03,bronze).scale.y=.7;
  return {sword,sheath};
}

export function assemble(model:GLTF, revision:Revision='v1') {
  const root=model.scene;
  const hand=root.getObjectByName('RightHand'), hips=root.getObjectByName('Hips');
  if (!hand || !hips) throw new Error('缺少右手或髋骨');
  const mixer=new T.AnimationMixer(root);
  function bind(name:HeroAction,free=false){
    const clipName=free?`Free${name}`:name;
    const clip=model.animations.find(c=>c.name===clipName);
    if (!clip) throw new Error(`缺少动作 ${clipName}`);
    const action=mixer.clipAction(clip).play();
    action.paused=true;
    return {name,free,action,duration:clip.duration};
  }
  const actions=(Object.keys(heroActions) as HeroAction[]).map(name=>bind(name));
  if(revision!=='v1') actions.push(bind('Idle',true),bind('Walk',true),bind('Run',true));
  const duration=(name:HeroAction)=>actions.find(a=>a.name===name)!.duration;
  const qingfeng=revision!=='v1'?createQingfeng():undefined;
  const {sword,sheath}=qingfeng ?? equipment();
  root.add(sword,sheath);
  root.traverse(o=>{ if(o instanceof T.Mesh) o.castShadow=o.receiveShadow=true; });
  const grip=new T.Object3D(); grip.name='SwordGrip'; hand.add(grip);
  const offset={ palm:new T.Vector3(), waist:new T.Vector3() };
  const palm=new T.Vector3(), mouth=new T.Vector3(), axis=new T.Vector3(), rest=new T.Vector3();
  const toward=new T.Vector3(), tilted=new T.Vector3(.69,-.25,-.68).normalize();
  const forward=new T.Vector3(0,0,1), inverse=new T.Matrix4(), local=new T.Matrix4();
  const {smoothstep}=T.MathUtils;
  // 在装配时按该模型的接柄帧标定鞘口。腰带允许少量活动，避免刚触柄就露出剑刃。
  const catchMouth=new T.Vector3();
  if(qingfeng){
    for(const a of actions){
      a.action.time=spec.catch*a.duration;
      a.action.setEffectiveWeight(Number(a.name==='Draw'));
    }
    mixer.update(0);
    grip.position.fromArray(spec.grip);
    root.updateWorldMatrix(true,true);
    inverse.copy(root.matrixWorld).invert();
    local.multiplyMatrices(inverse,grip.matrixWorld);
    tilted.set(0,0,-1).transformDirection(local);
    catchMouth.setFromMatrixPosition(local).addScaledVector(tilted,spec.guard);
    catchMouth.sub(rest.setFromMatrixPosition(local.multiplyMatrices(inverse,hips.matrixWorld)));
  }
  function sample(name:HeroAction, phase:number, drawn=true, stride=1, idle=0, runWeight=Number(name==='Run')) {
    const moving=name==='Walk'||name==='Run';
    const p=name==='Draw'?phase:name==='Sheathe'?1-phase:name==='Attack'||drawn?1:0;
    const changing=name==='Draw'||name==='Sheathe';
    // 手未碰剑柄时，从空手站姿平滑进出拔剑片段；持械移动使用相同的步态相位。
    const freeWeight=!qingfeng?0:changing?1-smoothstep(p,0,.16):Number(!p);
    for (const a of actions) {
      const selected=a.name===name;
      const gait=a.name==='Walk'||a.name==='Run';
      // 同一落脚相位混合走跑，松开 Shift 时不会瞬间换脚。
      a.action.time=(selected || moving && gait ? phase : idle)*a.duration;
      const locomotion=a.name==='Run'?stride*runWeight:a.name==='Walk'?stride*(1-runWeight):a.name==='Idle'?1-stride:0;
      const armed=moving?locomotion:Number(selected);
      const empty=changing?Number(a.name==='Idle'):armed;
      a.action.setEffectiveWeight(a.free?empty*freeWeight:armed*(1-freeWeight));
    }
    mixer.update(0);
    syncGear(name,phase,p,stride);
  }
  // 外置动作已设置好全身骨骼，只更新持剑挂点，不能再用内置动作覆盖腕骨。
  function syncGear(name:HeroAction,phase:number,p:number,stride:number,gripPitch=0){
    grip.position.fromArray(spec.grip).add(offset.palm);
    grip.rotation.x=gripPitch;
    root.updateWorldMatrix(true,true);
    inverse.copy(root.matrixWorld).invert();
    local.multiplyMatrices(inverse,grip.matrixWorld);
    palm.setFromMatrixPosition(local);
    axis.set(0,0,-1).transformDirection(local);
    // 拔收共用同一时间轴。握住前剑随鞘，出鞘前以鞘口反解刃轴，离鞘后完全跟随腕骨。
    const tilt=smoothstep(p,0,spec.catch)*(1-smoothstep(p,spec.clear,.94));
    mouth.setFromMatrixPosition(local.multiplyMatrices(inverse,hips!.matrixWorld));
    rest.fromArray(spec.hip);
    if(qingfeng) rest.lerp(catchMouth,smoothstep(p,.08,spec.catch)*(1-smoothstep(p,spec.catch,.54)));
    mouth.add(rest).add(offset.waist);
    rest.fromArray(spec.sheathAxis).normalize().lerp(tilted,tilt).normalize();
    toward.subVectors(mouth,palm).normalize();
    if (p<spec.catch) {
      const latch=qingfeng?0:smoothstep(p,.23,spec.catch);
      rest.lerp(toward,latch).normalize();
      sword.position.copy(mouth).addScaledVector(rest,-T.MathUtils.lerp(spec.guard,mouth.distanceTo(palm),latch));
      axis.copy(rest);
    } else {
      sword.position.copy(palm);
      axis.lerp(toward,1-smoothstep(p,spec.clear,.74)).normalize();
      rest.lerp(toward,1-smoothstep(p,spec.clear,.83)).normalize();
    }
    sword.quaternion.setFromUnitVectors(forward,axis);
    // 出鞘后用完整的握柄坐标系保留刃面滚转，收剑时平滑交还给鞘口。
    if(qingfeng && p>spec.clear){
      local.multiplyMatrices(inverse,grip.matrixWorld);
      bladeFrame.setFromRotationMatrix(local.extractRotation(local)).multiply(gripToSword);
      sword.quaternion.slerp(bladeFrame,smoothstep(p,spec.clear,.94));
    }
    sheath.position.copy(mouth);
    sheath.quaternion.setFromUnitVectors(forward,rest);
    qingfeng?.update(name,phase,stride);
  }
  const bladeFrame=new T.Quaternion(),gripToSword=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI);
  sample('Idle',0);
  const attackClip=actions.find(a=>a.name==='Attack')!.action.getClip();
  const api={root,sample,duration,sword,sheath,grip,offset,attackClip,clips:model.animations,syncGear,holdSword(phase:number,pitch=0){ syncGear('Attack',phase,1,1,pitch); },destroy(){
    mixer.stopAllAction(); mixer.uncacheRoot(root); root.removeFromParent(); disposeModel(root);
  }};
  // 工作台与大世界共用这一套 AnimationMixer。外置片段只绑定当前 V5 骨架，
  // 不复制角色或混合器；根位移仍仅作为动作参考，不写回世界坐标。
  const seriesBind=(clip:T.AnimationClip)=>{
    const action=mixer.clipAction(clip).play();
    action.paused=true;
    action.setEffectiveWeight(0);
    return action;
  };
  // 只有带独立剑鞘和 V5 外置动作的角色才装配流云系列；V1 旧角色继续走原有内置动作。
  const series=qingfeng ? createSeries(api satisfies SeriesModel,mixer,seriesBind,(pitch)=>syncGear('Attack',0,1,1,pitch)) : null;
  function installSeriesPart(part:PartId,data:SeriesData){
    if (!series) throw new Error('当前角色修订不支持流云动作');
    const count=data.tracks.translation.length/3;
    if(!Number.isInteger(count)||count<2||data.reference.length!==count*3||data.pitch.length!==count)
      throw new Error(`流云片段帧数或握姿无效: ${part}`);
    const times=Array.from({length:count},(_,i)=>i*data.duration/(count-1));
    const values=(name:string,width:number)=>{
      const source=data.tracks[name];
      if(!source||source.length!==count*width||!source.every(Number.isFinite))throw new Error(`流云片段轨道无效: ${part}/${name}`);
      return source;
    };
    const tracks:T.KeyframeTrack[]=[new T.VectorKeyframeTrack('Hips.position',times,values('translation',3))];
    for(const name of Object.keys(data.tracks)){
      if(name==='translation')continue;
      if(!root.getObjectByName(name))throw new Error(`V5 缺少流云骨骼: ${name}`);
      const rotations=values(name,4);
      for(let i=0;i<rotations.length;i+=4){
        if(Math.abs(Math.hypot(rotations[i],rotations[i+1],rotations[i+2],rotations[i+3])-1)>.001)
          throw new Error(`流云旋转未归一化: ${part}/${name}`);
      }
      tracks.push(new T.QuaternionKeyframeTrack(`${name}.quaternion`,times,rotations));
    }
    series.install(part,data,new T.AnimationClip(`liuyun-${part}`,data.duration,tracks));
  }
  return {...api,series,installSeriesPart,mixer};
}
export type Swordsman = ReturnType<typeof assemble>;
export function fitHead(body:T.Object3D,head:T.Object3D){
  const joint=body.getObjectByName('Head');
  if(!joint) throw new Error('缺少头部挂点');
  const {scale,yaw,origin}=spec.head;
  head.scale.setScalar(scale);
  head.rotation.y=yaw;
  head.position.fromArray(origin).multiplyScalar(scale).applyQuaternion(head.quaternion);
  joint.add(head);
}
export async function loadSwordsman(variant:'hero'|'detail'='hero',revision:Revision='v1') {
  const loader=new GLTFLoader();
  const gltf=await loader.loadAsync(`${spec.folder(revision)}${variant}.glb`);
  try {
    if(revision==='v3'||revision==='v4'||revision==='v5') {
      const head=await loader.loadAsync(spec.head.folder(revision)+(variant==='hero'?'game.glb':'head.glb'));
      try { fitHead(gltf.scene,head.scene); } catch(error) { disposeModel(head.scene); throw error; }
    }
    return assemble(gltf,revision);
  } catch (error) { disposeModel(gltf.scene); throw error; }
}
