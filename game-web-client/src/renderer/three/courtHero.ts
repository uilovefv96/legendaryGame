import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import map from '../../data/a01.json';
import { pixels } from '../../state/courtNavigation';
import { createSlantedShadowTexture } from './ThreeWorldActors';
import { rehearsal, swordsman, type Revision } from '../../data/qingshan';
import type { Swordsman } from './qingshan';

// 单人演武的起停混合。记录线性进度再平滑采样，半途松键或反复切换也能从当前姿势返回。
// 停下时保留最后的跑步权重，避免从奔跑绕经一个突兀的走路姿势才回到待机。
export function rehearsalGait(){
  let travel=0, pace=0;
  const ease=(t:number)=>t*t*(3-2*t);
  return {
    advance(dt:number,moving:boolean,run:boolean){
      if(travel===0) pace=Number(run);
      else if(moving) pace=THREE.MathUtils.clamp(pace+(run?dt:-dt)/rehearsal.changeGaitSeconds,0,1);
      travel=THREE.MathUtils.clamp(travel+(moving?dt:-dt)/rehearsal.gatherSeconds,0,1);
    },
    get stride(){return ease(travel)},
    get runWeight(){return ease(pace)},
  };
}

// 只负责 A01 单人试装。动作按已走距离和演武时间采样，不产生位移或战斗事件。
export function courtMotion(model: GLTF) {
  const mixer = new THREE.AnimationMixer(model.scene);
  const clip = (name: string) => {
    const source = model.animations.find(item => item.name === name);
    if (!source) throw new Error(`青衫样板缺少动作 ${name}`);
    const action = mixer.clipAction(source).play();
    action.paused = true;
    return action;
  };
  const idle = clip('Idle'), walk = clip('Walk'), attack = clip('Attack');
  return (seconds: number, meters: number, strideWeight: number, slash: number, weight = Number(slash > 0)) => {
    idle.time = seconds % idle.getClip().duration;
    walk.time = (meters / 1.16 % 1) * walk.getClip().duration;
    attack.time = slash * attack.getClip().duration;
    idle.setEffectiveWeight((1-weight)*(1-strideWeight));
    walk.setEffectiveWeight((1-weight)*strideWeight);
    attack.setEffectiveWeight(weight);
    mixer.update(0);
  };
}

export function courtHero(parent: THREE.Group, sun: THREE.DirectionalLight, fail: () => void, revision?:Revision) {
  const refined=!!revision && revision!=='v1';
  const foot = new THREE.Group();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(.98, .68), new THREE.MeshBasicMaterial({
    map: createSlantedShadowTexture(), transparent: true, depthWrite: false,
  }));
  shadow.rotation.set(-Math.PI/2, 0, -.38);
  shadow.position.set(.025, .006, .04);
  // 局部接影面只显示脚下投影。跟随脚点移动光源和目标，避免用整张地图的范围分摊精度。
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6,6), new THREE.ShadowMaterial({depthWrite:false}));
  ground.receiveShadow = true;
  ground.rotation.x = -Math.PI/2;
  sun.castShadow = true;
  sun.shadow.mapSize.set(512,512);
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .45;
  sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, {left:-155, right:155, top:155, bottom:-155, near:1, far:1100});
  sun.shadow.camera.updateProjectionMatrix();
  parent.add(sun.target);
  foot.add(shadow,ground);
  // 以踝和趾的中点压出两只靴子的接触影，抬脚时淡出；身体投影由场景主光处理。
  const contacts:{ankle:THREE.Object3D;toe:THREE.Object3D;patch:typeof shadow}[]=[];
  const anklePoint=new THREE.Vector3(),toePoint=new THREE.Vector3();
  const inverseFoot=new THREE.Matrix4();
  function contactShadows(){
    inverseFoot.copy(foot.matrixWorld).invert();
    for(const {ankle,toe,patch} of contacts){
      anklePoint.setFromMatrixPosition(ankle.matrixWorld).applyMatrix4(inverseFoot);
      toePoint.setFromMatrixPosition(toe.matrixWorld).applyMatrix4(inverseFoot);
      patch.position.lerpVectors(anklePoint,toePoint,.57);
      patch.position.y=.004;
      patch.rotation.set(-Math.PI/2,0,Math.atan2(anklePoint.z-toePoint.z,toePoint.x-anklePoint.x));
      const lift=Math.min(anklePoint.y-.1,toePoint.y);
      patch.material.opacity=.86*(1-THREE.MathUtils.smoothstep(lift,.015,.17));
    }
  }
  foot.rotation.x = Math.PI/4;
  foot.scale.setScalar(pixels);
  parent.add(foot);
  foot.visible = false;
  let disposed = false, body: THREE.Group | undefined, sample: ReturnType<typeof courtMotion> | undefined;
  let meters = 0, seconds = 0, stride = 0;
  let swing = 0, weight = 0;
  function release(root: THREE.Object3D) {
    const skeletons = new Set<THREE.Skeleton>();
    root.traverse(obj => {
      if (obj instanceof THREE.SkinnedMesh) skeletons.add(obj.skeleton);
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        for (const mat of [obj.material].flat()) mat.dispose();
      }
    });
    skeletons.forEach(skeleton => skeleton.dispose());
  }
  let actor:Swordsman|undefined, drawn=false, elapsed=0, queued=false, cycle=0, runWeight=0;
  const transition=revision==='v5'?rehearsalGait():undefined;
  let action:'Draw'|'Sheathe'|'Attack'|undefined;
  if (import.meta.env.DEV && revision) {
    void import('./qingshan').then(m=>m.loadSwordsman('hero',revision)).then(instance=>{
      if(disposed) return instance.destroy();
      actor=instance;
      body=actor.root;
      foot.add(body);
      if(refined){
        for(const side of ['Left','Right']){
          const ankle=body.getObjectByName(side+'Foot'),toe=body.getObjectByName(side+'ToeBase');
          if(!ankle||!toe) continue;
          const patch=new THREE.Mesh(new THREE.PlaneGeometry(.44,.23),new THREE.MeshBasicMaterial({
            color:0x563e2b,map:shadow.material.map,transparent:true,depthWrite:false,
          }));
          foot.add(patch);contacts.push({ankle,toe,patch});
        }
      }
      foot.visible=true;
    }).catch(()=>{if(!disposed) fail()});
  } else void new GLTFLoader().loadAsync('/visual-a01/props/swordsman.glb').then(model => {
    if (disposed) return release(model.scene);
    body = model.scene;
    body.traverse(node => {
      if (node instanceof THREE.Mesh) node.castShadow = node.receiveShadow = true;
    });
    foot.add(body);
    sample = courtMotion(model);
    foot.visible = true;
  }).catch(() => { if (!disposed) fail(); });
  return {
    get ready() { return !!sample || !!actor; },
    get action() { return action; },
    perform(attack:boolean){
      if(!actor || action) return;
      queued=attack && !drawn;
      action=!drawn?'Draw':attack?'Attack':'Sheathe';
      elapsed=0;
    },
    update(x: number, y: number, yaw: number, dt: number, distance: number, slash: number, light: number, freezeStep: boolean, run=false) {
      if (!body) return;
      foot.position.set(x-map.width/2, map.height/2-y, y/2);
      sun.target.position.copy(foot.position);
      sun.position.set(-335,590,248).add(foot.position);
      ground.material.opacity = light*.43;
      shadow.material.opacity = refined ? .37 : .72;
      const delta = yaw - body.rotation.y;
      const turn=Math.atan2(Math.sin(delta),Math.cos(delta));
      const follow=dt ? 1-Math.exp(-dt*(refined?rehearsal.turnRate:16)) : 1;
      body.rotation.y += turn*follow;
      if(refined){
        // 在局部前进方向轻微侧倾，转身结束时回正，脚点仍由导航给定。
        body.rotation.order='YXZ';
        body.rotation.z+=(-Math.sin(turn)*stride*rehearsal.lean-body.rotation.z)*follow;
      }
      meters += distance;
      seconds += dt;
      const rate=refined?(distance?rehearsal.startRate:rehearsal.stopRate):21;
      if(transition){
        transition.advance(dt,distance>0,run);
        stride=transition.stride;
        runWeight=transition.runWeight;
      } else stride += (Number(distance>0)-stride) * (dt ? 1-Math.exp(-dt*rate) : 1);
      if (actor) {
        const gait=run?'Run':'Walk';
        if(!transition) runWeight+=(Number(run)-runWeight)*(refined && dt ? 1-Math.exp(-dt*rehearsal.gaitRate) : 1);
        const step=THREE.MathUtils.lerp(swordsman.cycle.Walk,swordsman.cycle.Run,runWeight);
        cycle=(cycle+distance/step)%1;
        // 先把最后一个落脚相位收至站姿，再进入横斩或拔收。收步期间不推进接柄、挥剑事件。
        if(action && transition && stride>0){
          actor.sample(gait,cycle,drawn,stride,seconds/actor.duration('Idle')%1,runWeight);
        } else if(action){
          elapsed+=dt;
          const phase=Math.min(1,elapsed/actor.duration(action));
          actor.sample(action,phase);
          if(phase===1){
            drawn=action!=='Sheathe'; action=queued?'Attack':undefined; queued=false; elapsed=0;
          }
        } else if(slash) actor.sample('Attack',slash);
        else actor.sample(gait,freezeStep ? .19 : cycle,freezeStep || drawn,freezeStep?1:stride,seconds/actor.duration('Idle')%1,runWeight);
        if(refined) contactShadows();
        return;
      }
      // 演武途中接管移动时保留原动作相位，短暂混回步态，避免剑尖瞬移。
      if (slash) swing = slash;
      weight += (Number(slash>0)-weight) * (dt ? 1-Math.exp(-dt*28) : 1);
      sample?.(seconds, freezeStep ? .14 : meters, freezeStep ? 1 : stride, swing, weight);
    },
    destroy() {
      disposed = true;
      parent.remove(foot);
      parent.remove(sun.target);
      sun.shadow.dispose();
      actor?.destroy();
      shadow.material.map?.dispose();
      release(foot);
    },
  };
}
