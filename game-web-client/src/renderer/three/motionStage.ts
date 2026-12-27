import * as T from 'three';
import {type RigId} from '../../data/swordMotions';
import {isSequence} from '../../data/swordSeries';
import {isCloud,sampleRate,type Effect} from '../../data/liuyun';
import {createSwordStudyFX,type Stroke} from './swordStudyFX';
import {type ExitCue} from './swordSeries';
import {loadPlayer,type MotionPlayer,type StudyId} from './swordMotion';

export const cameras={'斜视 45°':[-3,5,4],'侧面':[-5,.28,0],'正面':[0,.28,5],'游戏视距':[-3,5,4]} as const;
export type MotionView={move:StudyId;view:keyof typeof cameras;trace:boolean;feet:boolean;axes:boolean;solo:RigId|'both';effect:Effect};
export const slots=['legacy','v5'] as const;

function panel(player:MotionPlayer){
  const scene=new T.Scene(),sun=new T.DirectionalLight(0xffebcf,2.2),rim=new T.DirectionalLight(0xcceaff,2);
  const floor=new T.Mesh(new T.PlaneGeometry(16,16),new T.ShadowMaterial({opacity:.4}));
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;
  sun.position.set(-2,4,3);rim.position.set(2,2,-3);sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.008;
  Object.assign(sun.shadow.camera,{left:-2,right:2,top:2,bottom:-2});sun.shadow.camera.updateProjectionMatrix();
  const track=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xffdb83,transparent:true,opacity:.85}));
  const markers=player.feet.map(()=>{
    const ring=new T.Mesh(new T.RingGeometry(.078,.094,36),new T.MeshBasicMaterial({depthTest:false}));
    ring.rotation.x=-Math.PI/2;ring.renderOrder=3;return ring;
  });
  const axes=new T.AxesHelper(18),guide=new T.GridHelper(16,32,0xdec89f,0xa1aea0);
  guide.material.transparent=true;guide.material.opacity=.19;guide.material.depthWrite=false;
  if(player.series)player.grip.add(axes);
  const preview=new T.Group();preview.add(player.root);
  scene.add(preview,guide,sun,rim,floor,new T.HemisphereLight(0xfff7ea,0x999d9c,1.7),track,...markers);
  let traced:StudyId|undefined;
  const fx=player.series?createSwordStudyFX(scene):null;
  let show:ReturnType<NonNullable<typeof fx>['prepare']>|undefined;
  const heights=[0,0];
  return {scene,player,
    pose(opts:MotionView,p:number,cue?:ExitCue){
      const isCombo=isSequence(opts.move);
      const cloud=isCloud(opts.move),duration=player.duration(opts.move);
      preview.position.set(0,0,0);guide.visible=isCombo&&!cloud;axes.visible=opts.axes;
      if(traced!==opts.move){
        const count=cloud?Math.round(duration*sampleRate):120,stroke:Stroke[]=[];
        const points=Array.from({length:count+1},(_,i)=>{
          player.sample(opts.move,i/count);
          if(i===0)player.feet.forEach((foot,j)=>{heights[j]=foot.getWorldPosition(new T.Vector3()).y});
          const point=player.tip(new T.Vector3());
          if(isCombo&&player.series)point.add(player.series.displacement);
          if(cloud)stroke.push({tip:point,grip:player.grip.getWorldPosition(new T.Vector3())});
          return point;
        });
        show=isCloud(opts.move)?fx?.prepare(opts.move,stroke,duration):undefined;
        track.geometry.dispose();track.geometry=new T.BufferGeometry().setFromPoints(points);traced=opts.move;
      }
      if(show&&!cue)show(p*duration,opts.effect);else fx?.hide();
      const label=player.sample(opts.move,p,cue);track.visible=opts.trace&&!cue;
      if(isCombo&&player.series)preview.position.copy(player.series.displacement);
      if(cue?.kind==='run'){
        const anchor=Math.floor(preview.position.z);
        guide.position.z=anchor;floor.position.z=anchor;
      }else guide.position.z=floor.position.z=0;
      markers.forEach((ring,i)=>{
        ring.visible=opts.feet;player.feet[i].getWorldPosition(ring.position);
        // 标记踝点相对起势的高度，不把预览接触推断反馈给导航。
        ring.material.color.setHex(ring.position.y-heights[i]>.012?0xffb966:0x7de4c1);ring.position.y=.003;
      });
      return {label,offset:preview.position};
    },
    dispose(){
      for(const object of [floor,track,...markers]){object.geometry.dispose();object.material.dispose()}
      fx?.dispose();axes.removeFromParent();axes.dispose();guide.dispose();sun.shadow.dispose();player.destroy();
    },
  };
}

export function motionStage(el:HTMLCanvasElement,ready:(id:RigId,result:MotionPlayer|string)=>void){
  const renderer=new T.WebGLRenderer({canvas:el,antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));renderer.shadowMap.enabled=true;
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,50),center=new T.Vector3();
  const cancel=new AbortController(),panels=new Map<RigId,ReturnType<typeof panel>>();
  for(const id of slots)void loadPlayer(id,cancel.signal).then(player=>{
    if(cancel.signal.aborted)return player.destroy();
    panels.set(id,panel(player));ready(id,player);
  }).catch(e=>{if(!cancel.signal.aborted)ready(id,String(e))});
  const resize=()=>renderer.setSize(el.clientWidth||1,el.clientHeight||1,false);
  const observer=new ResizeObserver(resize);observer.observe(el);resize();
  return {
    draw(opts:MotionView,phase:Record<RigId,number>,cue?:ExitCue){
      const w=el.clientWidth/(opts.solo==='both'?2:1),h=el.clientHeight||1;
      const extent=opts.view==='游戏视距'?6:Math.max(isSequence(opts.move)?1.68:1.36,1.48*h/w);
      camera.top=extent;camera.bottom=-extent;camera.right=extent*w/h;camera.left=-camera.right;
      camera.updateProjectionMatrix();
      let label='';
      renderer.setScissorTest(true);
      slots.forEach((id,i)=>{
        if(opts.solo!=='both'&&opts.solo!==id)return;
        const x=opts.solo==='both'?i*w:0,side=panels.get(id);
        renderer.setViewport(x,0,w,h);renderer.setScissor(x,0,w,h);
        // 缺片的组合没有等价回退，清空当前视口，避免把上一招的姿势和轨迹当成本招。
        if(!side||(isSequence(opts.move)&&!side.player.available(opts.move))){renderer.clear();return}
        const pose=side.pose(opts,phase[id],cue);label=pose.label??'';
        center.set(0,1,isCloud(opts.move)?.62:opts.view==='侧面'?.46:.18).add(pose.offset);
        camera.position.fromArray(cameras[opts.view]).add(center);camera.lookAt(center);
        side.scene.children.forEach(o=>{
          if(o instanceof T.DirectionalLight&&o.castShadow){
            o.position.set(-2,4,3).add(pose.offset);o.target.position.copy(pose.offset);o.target.updateMatrixWorld();
          }
        });
        renderer.render(side.scene,camera);
      });
      return label;
    },
    dispose(){cancel.abort();observer.disconnect();panels.forEach(p=>p.dispose());renderer.dispose()},
  };
}
