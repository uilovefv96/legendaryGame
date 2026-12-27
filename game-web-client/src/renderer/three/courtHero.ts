import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import map from '../../data/a01.json';
import { pixels } from '../../state/courtNavigation';
import { createSlantedShadowTexture } from './ThreeWorldActors';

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

export function courtHero(parent: THREE.Group, sun: THREE.DirectionalLight, fail: () => void) {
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
  void new GLTFLoader().loadAsync('/visual-a01/props/swordsman.glb').then(model => {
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
    get ready() { return !!sample; },
    update(x: number, y: number, yaw: number, dt: number, distance: number, slash: number, light: number, freezeStep: boolean) {
      if (!sample || !body) return;
      foot.position.set(x-map.width/2, map.height/2-y, y/2);
      sun.target.position.copy(foot.position);
      sun.position.set(-335,590,248).add(foot.position);
      ground.material.opacity = light*.43;
      shadow.material.opacity = .72;
      const delta = yaw - body.rotation.y;
      body.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (dt ? 1-Math.exp(-dt*16) : 1);
      meters += distance;
      seconds += dt;
      stride += (Number(distance>0)-stride) * (dt ? 1-Math.exp(-dt*21) : 1);
      // 演武途中接管移动时保留原动作相位，短暂混回步态，避免剑尖瞬移。
      if (slash) swing = slash;
      weight += (Number(slash>0)-weight) * (dt ? 1-Math.exp(-dt*28) : 1);
      sample(seconds, freezeStep ? .14 : meters, freezeStep ? 1 : stride, swing, weight);
    },
    destroy() {
      disposed = true;
      parent.remove(foot);
      parent.remove(sun.target);
      sun.shadow.dispose();
      shadow.material.map?.dispose();
      release(foot);
    },
  };
}
