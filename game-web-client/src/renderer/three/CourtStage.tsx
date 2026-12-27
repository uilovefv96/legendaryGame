import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import map from '../../data/a01.json';
import { previewRevision, rehearsal } from '../../data/qingshan';
import { point, type StreetPoint } from '../../state/streetNavigation';
import { advance, project, route, unproject } from '../../state/courtNavigation';
import { mapVelocityToYaw } from './ThreeActorLayer';
import { ThreeWorldActors } from './ThreeWorldActors';
import { courtLayers } from './courtLayers';
import { courtHero } from './courtHero';
import {
  applyIndependentLightTint,
  createCourtCrowd,
  V02_SHADE_SPOT,
  V02_SUN_SPOT,
} from './courtCrowd';
import '../../styles/court.css';

const {width,height,landmarks}=map;
const stops=landmarks.map(l=>point(l.at));
const itinerary=[...stops.keys(), ...stops.slice(1,-1).map((_,i)=>stops.length-2-i)];
const query=new URLSearchParams(location.search);
const v02=import.meta.env.DEV && query.get('v02')==='1';
const crowdMode=import.meta.env.DEV && (query.get('crowd')==='1' || v02);
const props=import.meta.env.DEV && (query.get('art')==='props' || v02);
const candidate=props && query.get('hero')==='qingshan';
const version=candidate?previewRevision(query.get('rev'),'v1'):'v1';
const compare={v1:'v2',v2:'v1',v3:'v2',v4:'v3',v5:'v4'}[version];
const refined=version!=='v1';
const wide=props || (import.meta.env.DEV && query.get('lens')==='wide');
const capture=import.meta.env.DEV && query.has('capture');
const closeUp=props && capture && query.has('pose');
const pose=closeUp?query.get('pose'):null;
const margin=wide?(map.reviewWidth-width)/2:0;
export function CourtStage(){
  const canvas=useRef<HTMLCanvasElement>(null);
  const go=useRef<(index:number)=>void>(()=>{});
  const practice=useRef(()=>{});
  const draw=useRef(()=>{});
  const inspect=useRef(()=>{});
  const swapV02=useRef(()=>{});
  const [detail,setDetail]=useState(false);
  const [heroFailed,setHeroFailed]=useState(false);
  const [active,setActive]=useState(0);
  const [tour,setTour]=useState(false);
  const [failed,setFailed]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const [lightReadout,setLightReadout]=useState('');
  useEffect(()=>{
    const el=canvas.current!;
    const renderer=new THREE.WebGLRenderer({canvas:el,antialias:true});
    renderer.shadowMap.enabled=props;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5));
    const scene=new THREE.Scene(), group=new THREE.Group(), heroGroup=new THREE.Group();
    group.add(heroGroup);
    const sun=new THREE.DirectionalLight(0xffebca,1.7);
    sun.position.set(-300,540,400);
    const sky=new THREE.HemisphereLight(0xfff6ec,0x726553,1.55);
    const layers=courtLayers(refined?'v2':props?'props':wide?'wide':'base',()=>setFailed(true));
    scene.add(group,layers.back,layers.front,sun,sky);
    const actors=props?null:new ThreeWorldActors(heroGroup,width,height,capture?0:undefined);
    const hero=props?courtHero(heroGroup,sun,()=>setHeroFailed(true),candidate?version:undefined):null;
    const crowd=crowdMode?createCourtCrowd(group,{enableV02:v02,enablePatrol:crowdMode,capture}):null;
    const camera=new THREE.OrthographicCamera(-1,1,1,-1,1,3000);
    camera.position.z=1600;
    let w=1,h=1,zoom=closeUp?4:1,cx=width/2,cy=height/2;
    let slash=0;
    const resize=()=>{
      w=el.clientWidth||1; h=el.clientHeight||1;
      renderer.setSize(w,h,false);
      camera.left=-w/2; camera.right=w/2; camera.top=h/2; camera.bottom=-h/2;
    };
    resize();
    let pos=stops[capture?Number(query.get('capture')):0] ?? stops[0], path:StreetPoint[]=[], next=-1, pause=0;
    if(v02 && !capture) {
      // V02 默认将甲置于门洞暗处、乙留在青石街日照区，一进入即可对照独立受光与高墙遮挡。
      pos={...V02_SHADE_SPOT};
      crowd?.setPartnerPosition(V02_SUN_SPOT);
    }
    swapV02.current=()=>{
      if(!crowd) return;
      const partnerPos=crowd.getPartnerPosition();
      if(!partnerPos) return;
      stop();
      crowd.setPartnerPosition(pos);
      pos=partnerPos;
    };
    const keys=new Set<string>();
    function stop(){next=-1; path=[]; setTour(false); setActive(-1); setBlocked(false)}
    practice.current=()=>{
      if(!hero?.ready || slash || capture) return;
      stop(); keys.clear();
      if(candidate) hero.perform(true); else slash=.001;
    };
    draw.current=()=>{if(candidate && !capture && hero?.ready){stop(); keys.clear(); hero.perform(false)}};
    inspect.current=()=>{zoom=zoom>2?1:4; setDetail(zoom>2)};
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
      e.preventDefault(); zoom=THREE.MathUtils.clamp(zoom*Math.exp(-e.deltaY*.001),.6,props?4:2);
      if(props) setDetail(zoom>2);
    };
    const down=(e:KeyboardEvent)=>{
      if(props && e.code==='KeyJ' && !e.repeat) practice.current();
      if(candidate && e.code==='KeyF' && !e.repeat) draw.current();
      if(candidate && e.code.startsWith('Shift')) keys.add(e.code);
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
    let raf=0,last=performance.now(),yaw=pose==='walk'?2.3:pose==='slash'?1.25:props?-.62:.5,light=1;
    function frame(now:number){
      const dt=capture?0:Math.min(.05,(now-last)/1000);
      last=now;
      if(next>=0 && !path.length && (pause-=dt)<=0){
        const index=itinerary[next];
        next=(next+1)%itinerary.length;
        walk(stops[index],index); pause=.85;
      }
      const previous=pos,old=project(pos);
      const run=candidate && !!held('ShiftLeft','ShiftRight');
      if(!hero?.action) pos=advance(pos,path,held('KeyD','ArrowRight')-held('KeyA','ArrowLeft'),held('KeyW','ArrowUp')-held('KeyS','ArrowDown'),dt,candidate?(run?rehearsal.runSpeed:rehearsal.walkSpeed):map.speed);
      const {x,y}=project(pos);
      const blend=capture?1:1-Math.exp(-dt*9);
      const crowdFrame=crowd?crowd.update(dt,layers.sampleLight):null;
      layers.updateActors(crowdFrame?[{x,y},...crowdFrame.feet]:[{x,y}]);
      light+=(layers.sampleLight(x,y)-light)*blend;
      if(crowdMode){
        // 多角色模式下全局主光保持稳定白昼，避免甲进阴影把日照区的乙一并拉暗。
        sun.intensity=1.7; sky.intensity=1.55;
      }else{
        sun.intensity=.22+light*1.65; sky.intensity=.9+light*.7;
      }
      // V01 对照固定竖向可见范围，不改骨骼缩放。超出补画宽度后才按边界收紧。
      camera.zoom=Math.max(w/(width+2*margin),h/height,(wide?h/height:Math.min(w/1060,h/550))*zoom);
      camera.updateProjectionMatrix();
      const rx=w/2/camera.zoom,ry=h/2/camera.zoom;
      cx=THREE.MathUtils.clamp(cx+(x-cx)*blend,rx-margin,width+margin-rx);
      cy=THREE.MathUtils.clamp(cy+(y-32-cy)*blend,ry,height-ry);
      camera.position.x=cx-width/2; camera.position.y=height/2-cy;
      // 真实俯角 45° 时，屏幕纵向位移先还原地面距离，再求人物朝向。
      yaw=mapVelocityToYaw(x-old.x,(y-old.y)*(props?Math.SQRT2:1),yaw);
      if(hero){
        const distance=Math.hypot(pos.x-previous.x,pos.y-previous.y);
        if(slash) slash=distance || slash+dt>=1 ? 0 : slash+dt;
        const swing=pose==='slash' ? .51 : slash;
        hero.update(x,y,yaw,dt,distance,swing,light,pose==='walk',run);
        if(crowdMode && hero.ready) applyIndependentLightTint(heroGroup,light);
        const state=hero.action?.toLowerCase() ?? (swing?'attack':distance || pose==='walk'?(run?'run':'walk'):'idle');
        if(hero.ready && el.dataset.action!==state) el.dataset.action=state;
      }
      if(v02 && crowdFrame && crowdFrame.partnerLight!==null && layers.ready){
        const la=light.toFixed(2), lb=crowdFrame.partnerLight.toFixed(2);
        if(el.dataset.lightA!==la || el.dataset.lightB!==lb){
          el.dataset.lightA=la;
          el.dataset.lightB=lb;
          setLightReadout(`甲受光 ${Math.round(light*100)}% · 乙受光 ${Math.round(crowdFrame.partnerLight*100)}%`);
        }
      }
      actors?.update(dt,capture?0:now/1000,[{key:'self',theme:'hero',mx:x,my:y,heightPx:map.heroHeight,
        targetYaw:yaw,action:x===old.x && y===old.y?'idle':'walk',attackProgress:0,
        flightLiftPx:0,hitFlash:false,inView:true}]);
      renderer.render(scene,camera);
      if(capture && layers.ready && (!hero || hero.ready) && !el.dataset.lens){
        el.dataset.lens=wide?'wide':'base';
        el.dataset.art=props?'props':'original';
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
      hero?.destroy(); actors?.destroy(); crowd?.destroy(); layers.dispose(); renderer.dispose();
    };
  },[]);
  return <main className="court">
    <canvas ref={canvas} aria-label="古城门漫游" data-revision={candidate?version:undefined}/>
    {!capture && <><header>古城门 <a href="?preview=1">返回临川</a>
      {import.meta.env.DEV && !props && <a href={wide?'?preview=a01':'?preview=a01&lens=wide'}>{wide?'切回原镜头':'试用宽镜头'}</a>}
      {import.meta.env.DEV && !candidate && <a href={props && !v02?'?preview=a01&lens=wide':'?preview=a01&art=props'}>{props && !v02?'对照旧版':'石狮与灯笼'}</a>}
      {candidate && <a href={`?preview=a01&art=props&hero=qingshan&rev=${compare}${v02?'&v02=1':''}`}>{version.toUpperCase()} · {refined?'对照':'试走'} {compare.toUpperCase()}</a>}
      {import.meta.env.DEV && <a href={v02?(candidate?`?preview=a01&art=props&hero=qingshan&rev=${version}`:'?preview=a01&art=props'):(candidate?`?preview=a01&art=props&hero=qingshan&rev=${version}&v02=1`:'?preview=a01&art=props&v02=1')}>{v02?'退出 V02':'V02 双人明暗'}</a>}
      {import.meta.env.DEV && <a href="?editor=map">地图编辑器</a>}
      {import.meta.env.DEV && <a href="?preview=world">大世界分块</a>}
      {props && <small> · 含 AI 生成道具{v02?' · 双人独立受光与守卫动态':''}</small>}
      {props && <a href={candidate?`?preview=asset-lab&rev=${version}`:'?preview=a01&art=props&hero=qingshan&rev=v5'}>{candidate?'角色工作台':'青衫剑客 V5'}</a>}
    </header>
    <nav aria-label="漫游路线">
      <div role="status">{failed?'地图加载失败，请刷新重试':heroFailed?'剑客加载失败，请刷新重试':blocked?'此处无法通行，请另选落脚点':lightReadout || (candidate?'点击地面或 WASD 行走 · 按住 Shift 疾跑 · 滚轮缩放':'点击地面或 WASD 行走 · 滚轮缩放')}</div>
      {landmarks.map((l,i)=><button key={l.name} aria-pressed={i===active} onClick={()=>go.current(i)}>{l.name}</button>)}
      <button onClick={()=>go.current(-1)}>{tour?'停止演示':'往返演示'}</button>
      {v02 && <button onClick={()=>swapV02.current()}>交换甲乙</button>}
      {props && <><button aria-pressed={detail} onClick={()=>inspect.current()}>{detail?'恢复全景':'人物近景'}</button>
        {candidate && <button onClick={()=>draw.current()}>拔收 · F</button>}
        <button onClick={()=>practice.current()}>演武 · J</button></>}
    </nav></>}
  </main>;
}
