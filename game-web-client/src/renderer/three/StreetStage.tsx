import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import map from '../../data/linchuan.json';
import { getZoneConfig } from '../../data/gameData';
import { point, distance, onStreet, type StreetPoint } from '../../state/streetNavigation';
import { mapVelocityToYaw } from './ThreeActorLayer';
import { ThreeWorldActors, type WorldActorFrame } from './ThreeWorldActors';
import { createStreetLayers } from './streetLayers';

interface Props {
  player: StreetPoint;
  walk: (x: number, y: number) => void;
}

const { width, height, residents } = map;
const zone = getZoneConfig('linchuan');

/** 临川使用场景像素坐标，只消费离线位置快照；与联机舞台互斥挂载。 */
export function StreetStage({player, walk}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({ player, walk });
  state.current = { player, walk };
  const [failed, setFailed] = useState(false);
  const marker = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    const scene = new THREE.Scene();
    const group = new THREE.Group();
    const sun = new THREE.DirectionalLight(0xffebca, 1.7);
    sun.position.set(-300, 540, 400);
    const layers = createStreetLayers(zone.mapAsset, () => setFailed(true));
    scene.add(group, layers.floor, layers.foreground, sun, new THREE.HemisphereLight(0xfff6ec, 0x726553, 1.55));
    const actors = new ThreeWorldActors(group, width, height);
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,1,3000);
    camera.position.z = 1600;
    let w = 1, h = 1, zoom = 1, cx = player.x, cy = player.y;
    const resize = () => {
      w = el.clientWidth || 1;
      h = el.clientHeight || 1;
      renderer.setSize(w,h,false);
      camera.left = -w/2; camera.right = w/2;
      camera.top = h/2; camera.bottom = -h/2;
    };
    resize();
    window.addEventListener('resize', resize);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom = Math.min(1.45,Math.max(.68,zoom * Math.exp(-e.deltaY*.001)));
    };
    const positions = residents.map(n => point(n.from));
    let talking = -1, until = 0;
    const click = (e: MouseEvent) => {
      const p = { x: cx+(e.offsetX-w/2)/camera.zoom, y: cy+(e.offsetY-h/2)/camera.zoom };
      talking = positions.findIndex(n => distance(n,{x:p.x,y:p.y+19}) < 21);
      until = performance.now()+3500;
      if (talking < 0 && onStreet(p)) state.current.walk(p.x,p.y);
    };
    el.addEventListener('click',click);
    el.addEventListener('wheel',wheel,{passive:false});
    let raf = 0, last = performance.now(), prev = player;
    const yaws = new Map<string, number>();
    const frame = (now: number) => {
      const dt = Math.min(.05,(now-last)/1000), t = now/1000;
      last = now;
      layers.time.value = t;
      const hero = state.current.player;
      camera.zoom = Math.max(w/width,h/height,Math.min(w/840,h/475)*zoom);
      camera.updateProjectionMatrix();
      const rx = w/2/camera.zoom, ry = h/2/camera.zoom;
      const blend = 1-Math.exp(-dt*9);
      cx = Math.max(rx,Math.min(width-rx,cx+(hero.x-cx)*blend));
      cy = Math.max(ry,Math.min(height-ry,cy+(hero.y-16-cy)*blend));
      camera.position.x = cx-width/2;
      camera.position.y = height/2-cy;
      if (marker.current) {
        // 门洞内人物会被城墙完整遮住，保留一个方位标记便于继续操作。
        marker.current.style.transform = `translate(${w/2+(hero.x-cx)*camera.zoom-5}px,${h/2+(hero.y-cy-51)*camera.zoom-7}px)`;
      }
      const frames: WorldActorFrame[] = [];
      function actor(key:string, p:StreetPoint, old:StreetPoint, theme:WorldActorFrame['theme']) {
        const yaw = mapVelocityToYaw(p.x-old.x,p.y-old.y,yaws.get(key) ?? .5);
        yaws.set(key,yaw);
        frames.push({ key, theme, mx:p.x, my:p.y, heightPx:key==='self'?46:42,
          targetYaw:yaw, action:distance(p,old)>.001?'walk':'idle', attackProgress:0,
          flightLiftPx:0,hitFlash:false,inView:Math.abs(p.x-cx)<rx+50 && Math.abs(p.y-cy)<ry+60 });
      }
      actor('self',hero,prev,'hero');
      prev = hero;
      residents.forEach((n,i) => {
        const a = point(n.from), b = point(n.to);
        const phase = (t*.32+i*2.4) / Math.max(1,distance(a,b)/100);
        const k = Math.min(1,Math.max(0,.5+.65*Math.sin(phase)));
        const pos = {x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k};
        actor(n.name,pos,positions[i],i%3===1?'ally':'npc');
        positions[i] = pos;
      });
      if (bubble.current) {
        const node = bubble.current;
        node.hidden = talking<0 || now>until;
        if (!node.hidden) {
          const p = positions[talking];
          node.textContent = `${residents[talking].name} · ${residents[talking].line}`;
          node.style.left = `${w/2+(p.x-cx)*camera.zoom}px`;
          node.style.top = `${h/2+(p.y-cy-48)*camera.zoom}px`;
        }
      }
      actors.update(dt,t,frames);
      renderer.render(scene,camera);
      raf=requestAnimationFrame(frame);
    };
    raf=requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize',resize);
      el.removeEventListener('click',click);
      el.removeEventListener('wheel',wheel);
      actors.destroy(); layers.dispose(); renderer.dispose();
    };
  },[]);
  return <>
    <canvas className="street-world" ref={canvas} aria-label="临川府街市与城郊" />
    <div className="street-marker" ref={marker} />
    <div className="street-quote" ref={bubble} hidden />
    {failed && <div className="street-error">临川地图未能加载，请刷新重试。</div>}
  </>;
}
