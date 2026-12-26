import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import map from '../../data/a01.json';
import { point, type StreetPoint } from '../../state/streetNavigation';
import { advance, project, route, unproject } from '../../state/courtNavigation';
import { mapVelocityToYaw } from './ThreeActorLayer';
import { ThreeWorldActors } from './ThreeWorldActors';
import { courtLayers } from './courtLayers';
import '../../styles/court.css';

const {width,height,landmarks}=map;
const stops=landmarks.map(l=>point(l.at));
const itinerary=[...stops.keys(), ...stops.slice(1,-1).map((_,i)=>stops.length-2-i)];
const query=new URLSearchParams(location.search);
const wide=import.meta.env.DEV && query.get('lens')==='wide';
const capture=import.meta.env.DEV && query.has('capture');
const margin=wide?(map.reviewWidth-width)/2:0;
export function CourtStage(){
  const canvas=useRef<HTMLCanvasElement>(null);
  const go=useRef<(index:number)=>void>(()=>{});
  const [active,setActive]=useState(0);
  const [tour,setTour]=useState(false);
  const [failed,setFailed]=useState(false);
  const [blocked,setBlocked]=useState(false);
  useEffect(()=>{
    const el=canvas.current!;
    const renderer=new THREE.WebGLRenderer({canvas:el,antialias:true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5));
    const scene=new THREE.Scene(), group=new THREE.Group();
    const sun=new THREE.DirectionalLight(0xffebca,1.7);
    sun.position.set(-300,540,400);
    const sky=new THREE.HemisphereLight(0xfff6ec,0x726553,1.55);
    const layers=courtLayers(wide,()=>setFailed(true));
    scene.add(group,layers.back,layers.front,sun,sky);
    const actors=new ThreeWorldActors(group,width,height,capture?0:undefined);
    const camera=new THREE.OrthographicCamera(-1,1,1,-1,1,3000);
    camera.position.z=1600;
    let w=1,h=1,zoom=1,cx=width/2,cy=height/2;
    const resize=()=>{
      w=el.clientWidth||1; h=el.clientHeight||1;
      renderer.setSize(w,h,false);
      camera.left=-w/2; camera.right=w/2; camera.top=h/2; camera.bottom=-h/2;
    };
    resize();
    let pos=stops[capture?Number(query.get('capture')):0] ?? stops[0], path:StreetPoint[]=[], next=-1, pause=0;
    const keys=new Set<string>();
    function stop(){next=-1; path=[]; setTour(false); setActive(-1); setBlocked(false)}
    function walk(target:StreetPoint,index:number){
      path=route(pos,target);
      if(!path.length){stop(); setBlocked(true); return}
      setActive(index);
    }
    go.current=index=>{
      const running=next>=0;
      stop();
      if(index>=0) walk(stops[index],index);
      else if(!running){next=0; pause=0; setTour(true)}
    };
    const click=(e:MouseEvent)=>{
      stop();
      walk(unproject(cx+(e.offsetX-w/2)/camera.zoom,cy+(e.offsetY-h/2)/camera.zoom),-1);
    };
    const wheel=(e:WheelEvent)=>{
      e.preventDefault(); zoom=THREE.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.001),.6,2);
    };
    const down=(e:KeyboardEvent)=>{
      if(!['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)) return;
      e.preventDefault(); if(!e.repeat) stop(); keys.add(e.code);
    };
    const up=(e:KeyboardEvent)=>keys.delete(e.code);
    const blur=()=>keys.clear();
    const held=(a:string,b:string)=>Number(keys.has(a)||keys.has(b));
    window.addEventListener('resize',resize);
    window.addEventListener('keydown',down);
    window.addEventListener('keyup',up);
    window.addEventListener('blur',blur);
    el.addEventListener('click',click);
    el.addEventListener('wheel',wheel,{passive:false});
    let raf=0,last=performance.now(),yaw=.5,light=1;
    function frame(now:number){
      const dt=capture?0:Math.min(.05,(now-last)/1000);
      last=now;
      if(next>=0 && !path.length && (pause-=dt)<=0){
        const index=itinerary[next];
        next=(next+1)%itinerary.length;
        walk(stops[index],index); pause=.85;
      }
      const old=project(pos);
      pos=advance(pos,path,held('KeyD','ArrowRight')-held('KeyA','ArrowLeft'),held('KeyW','ArrowUp')-held('KeyS','ArrowDown'),dt);
      const {x,y}=project(pos);
      const blend=capture?1:1-Math.exp(-dt*9);
      light+=(layers.update(x,y)-light)*blend;
      sun.intensity=.22+light*1.65; sky.intensity=.9+light*.7;
      // V01 对照固定竖向可见范围，不改骨骼缩放。超出补画宽度后才按边界收紧。
      camera.zoom=Math.max(w/(width+2*margin),h/height,(wide?h/height:Math.min(w/1060,h/550))*zoom);
      camera.updateProjectionMatrix();
      const rx=w/2/camera.zoom,ry=h/2/camera.zoom;
      cx=THREE.MathUtils.clamp(cx+(x-cx)*blend,rx-margin,width+margin-rx);
      cy=THREE.MathUtils.clamp(cy+(y-32-cy)*blend,ry,height-ry);
      camera.position.x=cx-width/2; camera.position.y=height/2-cy;
      yaw=mapVelocityToYaw(x-old.x,y-old.y,yaw);
      actors.update(dt,capture?0:now/1000,[{key:'self',theme:'hero',mx:x,my:y,heightPx:map.heroHeight,
        targetYaw:yaw,action:x===old.x && y===old.y?'idle':'walk',attackProgress:0,
        flightLiftPx:0,hitFlash:false,inView:true}]);
      renderer.render(scene,camera);
      if(capture && layers.ready && !el.dataset.lens){
        el.dataset.lens=wide?'wide':'base';
        el.dataset.heightRatio=String(map.heroHeight*camera.zoom/h);
      }
      raf=requestAnimationFrame(frame);
    }
    raf=requestAnimationFrame(frame);
    return ()=>{
      cancelAnimationFrame(raf);
      window.removeEventListener('resize',resize);
      window.removeEventListener('keydown',down);
      window.removeEventListener('keyup',up);
      window.removeEventListener('blur',blur);
      el.removeEventListener('click',click);
      el.removeEventListener('wheel',wheel);
      actors.destroy(); layers.dispose(); renderer.dispose();
    };
  },[]);
  return <main className="court">
    <canvas ref={canvas} aria-label="古城门漫游"/>
    {!capture && <><header>古城门 <a href="?preview=1">返回临川</a>
      {import.meta.env.DEV && <a href={wide?'?preview=a01':'?preview=a01&lens=wide'}>{wide?'切回原镜头':'试用宽镜头'}</a>}
    </header>
    <nav aria-label="漫游路线">
      <div role="status">{failed?'地图加载失败，请刷新重试':blocked?'此处无法通行，请另选落脚点':'点击地面或 WASD 行走 · 滚轮缩放'}</div>
      {landmarks.map((l,i)=><button key={l.name} aria-pressed={i===active} onClick={()=>go.current(i)}>{l.name}</button>)}
      <button onClick={()=>go.current(-1)}>{tour?'停止演示':'往返演示'}</button>
    </nav></>}
  </main>;
}
