import { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { heroActions, previewRevision, type HeroAction, type Revision } from '../../data/qingshan';
import v1 from '../../../visual-a01/qingshan-v1/manifest.json';
import v2 from '../../../visual-a01/qingshan-v2/manifest.json';
import v3 from '../../../visual-a01/qingshan-v3/manifest.json';
import v4 from '../../../visual-a01/qingshan-v4/manifest.json';
import v5 from '../../../visual-a01/qingshan-v5/manifest.json';
import { loadSwordsman, type Swordsman } from './qingshan';
import { MotionLab } from './MotionLab';
import '../../styles/assetLab.css';

type Variant=keyof typeof v1;
const views=['正面','斜视 45°','游戏视距','握剑近景','正脸','斜侧','侧脸','跟手','侧身','交领'];
const query=new URLSearchParams(location.search);
const focus=query.get('focus');
const initial={action:(focus==='run'?'Run':focus==='walk'?'Walk':'Idle') as HeroAction,play:!focus||focus==='walk'||focus==='run',speed:1,wire:false,clay:false,bones:false,light:1,drawn:true,gear:true,
  palm:[0,0,0],waist:[0,0,0]};

export function AssetLab(){
  return focus==='motion'?<MotionLab/>:<FittingLab/>;
}

function FittingLab(){
  const canvas=useRef<HTMLCanvasElement>(null);
  const timeline=useRef<HTMLInputElement>(null), time=useRef<HTMLOutputElement>(null);
  const [variant,select]=useState<Variant>('hero');
  const [version,revise]=useState<Revision>(previewRevision(query.get('rev'),'v2'));
  const manifest={v1,v2,v3,v4,v5}[version];
  const combined=(v:Variant)=>{
    const head='head' in manifest?manifest.head[v]:null;
    return {bytes:manifest[v].bytes+(head?.bytes??0),triangles:manifest[v].triangles+(head?.triangles??0)};
  };
  const [options,set]=useState(initial);
  const settings=useRef(options);
  const controls=useRef({view:(_i:number)=>{},step:(_n:number)=>{},save:()=>{},load:(_v:Revision,_m:Variant)=>{}});
  const [stats,report]=useState('正在加载…');
  const [slot,choose]=useState<'palm'|'waist'>('palm');
  const change=(delta:Partial<typeof options>)=>{settings.current={...settings.current,...delta};set(settings.current)};
  useEffect(()=>{
    const el=canvas.current!, bar=timeline.current!, label=time.current!;
    const renderer=new T.WebGLRenderer({canvas:el,antialias:true,alpha:true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
    renderer.shadowMap.enabled=true;
    const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,60);
    const orbit=new OrbitControls(camera, el);
    orbit.minZoom=.2; orbit.maxZoom=12;
    const sun=new T.DirectionalLight(0xffebcf,2.15), sky=new T.HemisphereLight(0xfff6e9,0x9c897d,1.65);
    sun.position.set(-2,4,3); sun.castShadow=true;
    sun.shadow.mapSize.set(1024,1024); sun.shadow.normalBias=.008;
    Object.assign(sun.shadow.camera,{left:-2,right:2,top:2,bottom:-2});sun.shadow.camera.updateProjectionMatrix();
    const rim=new T.DirectionalLight(0xb8dbff,1.95); rim.position.set(2,2,-3);
    const ground=new T.Mesh(new T.PlaneGeometry(12,12),new T.ShadowMaterial({opacity:.38}));
    ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;
    scene.add(sun,sky,rim,ground);
    function resize(){
      const w=el.clientWidth||1,h=el.clientHeight||1;
      renderer.setSize(w,h,false);camera.left=-1.2*w/h;camera.right=-camera.left;
      camera.top=1.2;camera.bottom=-1.2;camera.updateProjectionMatrix();
    }
    let follow=false,portrait=false,headBone:T.Object3D|undefined;
    const handTarget=new T.Vector3();
    const clay=new T.MeshStandardMaterial({color:0xb6afa4,roughness:.9});
    function view(i:number){
      follow=i===7;
      portrait=i>=4 && i<=6;
      if(portrait){
        const angle=(i-4)*Math.PI/4;
        orbit.target.set(.005,1.73,.04);camera.position.set(5*Math.sin(angle),1.73,.04+5*Math.cos(angle));
      } else if(i===8){
        orbit.target.set(0,.94,0);camera.position.set(-5,.94,0);
      } else if(i===9){
        orbit.target.set(0,1.55,.05);camera.position.set(0,1.55,5);
      } else if(i===3 || follow){
        orbit.target.set(-.22,1.02,.29);camera.position.set(-2.8,1.94,4.6);
      } else {
        orbit.target.set(0,.94,0);camera.position.set(i?-3:0,.94+(i?5:0),i?4:5);
      }
      camera.zoom=follow?5.3:portrait?5.5:i===9?2.65:i===2?2.4/12:i===3?3:1;camera.updateProjectionMatrix();orbit.update();
    }
    const observer=new ResizeObserver(resize);observer.observe(el);resize();view(focus==='face'?4:focus==='hand'?7:focus==='collar'?9:focus==='run'?8:0);
    let disposed=false,actor:Swordsman|undefined,helper:T.SkeletonHelper|undefined,request=0;
    let frameId=0, last=performance.now(),mark=last,frames=0,phase=0,action=settings.current.action;
    const materials=new Set<T.MeshStandardMaterial>();
    function render(){
      if(!actor || !helper) return;
      const opts=settings.current;
      if(action!==opts.action){action=opts.action;phase=0}
      const duration=actor.duration(action);
      actor.offset.palm.fromArray(opts.palm);actor.offset.waist.fromArray(opts.waist).multiplyScalar(.01);
      actor.sword.visible=actor.sheath.visible=opts.gear;
      actor.sample(action,phase,opts.drawn);
      if(follow || (portrait && headBone)){
        // 只平移观察中心，保持用户选定的朝向和缩放；切换修订时仍锁定同一动作相位。
        if(follow) actor.grip.getWorldPosition(handTarget);
        else { headBone!.getWorldPosition(handTarget);handTarget.y+=.09; }
        camera.position.sub(orbit.target).add(handTarget);orbit.target.copy(handTarget);orbit.update();
      }
      helper.visible=opts.bones;
      ground.visible=!opts.clay;
      scene.overrideMaterial=opts.clay?clay:null;
      clay.wireframe=opts.wire;
      materials.forEach(m=>{m.wireframe=opts.wire});
      sun.intensity=2.15*opts.light;
      renderer.render(scene,camera);
      bar.value=String(phase);
      label.value=`${Math.round(phase*duration*24)} / ${Math.round(duration*24)} 帧`;
      el.dataset.action=action;
    }
    function tick(now:number){
      const opts=settings.current;
      if(actor && opts.play && el.dataset.variant) phase=(phase+Math.min(.1,(now-last)/1000)*opts.speed/actor.duration(opts.action))%1;
      last=now;render();frames++;
      if(el.dataset.variant && now-mark>=600){
        report(`${Math.round(frames*1000/(now-mark))} FPS · ${renderer.info.render.calls} 次绘制 · ${renderer.info.render.triangles.toLocaleString()} 面`);
        mark=now;frames=0;
      }
      frameId=requestAnimationFrame(tick);
    }
    // 更换样件只替换模型，沿用同一画布、相机与动画相位。过期请求即使晚到也不能覆盖当前选择。
    async function load(rev:Revision,modelVariant:Variant){
      const current=++request;
      report('正在加载…');delete el.dataset.variant;delete el.dataset.revision;
      try {
        const model=await loadSwordsman(modelVariant,rev);
        if(disposed || current!==request) return model.destroy();
        if(helper){scene.remove(helper);helper.dispose()}
        actor?.destroy();materials.clear();
        actor=model;scene.add(actor.root);
        headBone=actor.root.getObjectByName('Head');
        actor.root.traverse(o=>{
          if(o instanceof T.Mesh) for(const mat of [o.material].flat()) if(mat instanceof T.MeshStandardMaterial) materials.add(mat);
        });
        helper=new T.SkeletonHelper(actor.root);scene.add(helper);
        for(const mat of [helper.material].flat()) mat.depthTest=false;
        helper.renderOrder=10;
        mark=last=performance.now();frames=0;
        render();el.dataset.variant=modelVariant;el.dataset.revision=rev;
      } catch {
        if(!disposed && current===request) report('载入失败，请核对候选模型');
      }
    }
    controls.current={view,load,step(n){
      if(!actor) return;
      phase=n===0?+bar.value:T.MathUtils.clamp(phase+n/(24*actor.duration(action)),0,1);
      render();
    },save(){
      if(!el.dataset.variant) return;
      render();const a=document.createElement('a');a.download=`qingshan-${el.dataset.revision}-${el.dataset.variant}-${action}-${Math.round(phase*1000)}.png`;
      a.href=el.toDataURL();a.click();
    }};
    frameId=requestAnimationFrame(tick);
    return ()=>{
      disposed=true;cancelAnimationFrame(frameId);observer.disconnect();orbit.dispose();actor?.destroy();
      helper?.dispose();clay.dispose();sun.shadow.dispose();ground.geometry.dispose();ground.material.dispose();renderer.dispose();
    };
  },[]);
  useEffect(()=>{controls.current.load(version,variant)},[version,variant]);
  const scrub=(n:number)=>{change({play:false});controls.current.step(n)};
  return <main className="asset-lab">
    <section>
      <canvas ref={canvas} aria-label="青衫剑客三维预览"/>
      <header><small>江湖录　/　人物试装　{version.toUpperCase()}</small><h1>青衫剑客</h1><span>{stats}</span></header>
      <footer>
        <div>{views.map((v,i)=><button key={v} onClick={()=>controls.current.view(i)}>{v}</button>)}<button onClick={()=>controls.current.save()}>保存截图</button></div>
        <div><button onClick={()=>change({play:!options.play})}>{options.play?'暂停':'播放'}</button>
          <button onClick={()=>scrub(-1)}>上一帧</button><button onClick={()=>scrub(1)}>下一帧</button>
          <input aria-label="时间轴" type="range" min="0" max="1" step="0.001" ref={timeline} defaultValue="0" onInput={()=>scrub(0)}/>
          <output ref={time}/><select aria-label="速度" value={options.speed} onChange={e=>change({speed:+e.target.value})}>{[.25,.5,1,1.5,2].map(n=><option key={n} value={n}>{n} ×</option>)}</select></div>
      </footer>
    </section>
    <aside>
      <a href={`?preview=a01&art=props&hero=qingshan&rev=${version}`}>进入古城门试走　↗</a>
      <a href="?preview=asset-lab&focus=motion">共享剑法 · 双人对照　↗</a>
      <h2>模型对照</h2>
      <div className="versions">
        <button aria-pressed={version==='v1'} onClick={()=>revise('v1')}>V1 · 原版</button>
        <button aria-pressed={version==='v2'} onClick={()=>revise('v2')}>V2 · 青锋</button>
        <button aria-pressed={version==='v3'} onClick={()=>revise('v3')}>V3 · 返修</button>
        <button aria-pressed={version==='v4'} onClick={()=>revise('v4')}>V4 · 行剑</button>
        <button aria-pressed={version==='v5'} onClick={()=>revise('v5')}>V5 · 垂剑跑</button>
      </div>
      <div className="versions">{(['hero','detail'] as const).map(v=><button key={v} aria-pressed={variant===v} onClick={()=>select(v)}>{v==='hero'?'游戏':'减面前'} · {combined(v).triangles.toLocaleString()} 面</button>)}</div>
      <p>{'head' in manifest?'头身合计 ':''}{(combined(variant).bytes/1e6).toFixed(2)} MB　/　512 px　/　WebP</p>
      <h2>动作</h2>
      <div className="poses">{(Object.keys(heroActions) as HeroAction[]).map(a=><button key={a} aria-pressed={options.action===a} onClick={()=>change({action:a})}>{heroActions[a]}</button>)}</div>
      <h2>展示</h2>
      <div className="poses">{(['wire','clay','bones','gear','drawn'] as const).map((key,i)=><button key={key} aria-pressed={options[key]} onClick={()=>change({[key]:!options[key]})}>{['线框','灰模','骨骼','剑与鞘','持剑'][i]}</button>)}</div>
      <label>主光<input type="range" min="0" max="2" step=".05" value={options.light} onChange={e=>change({light:+e.target.value})}/></label>
      <h2>挂点微调 · 厘米</h2>
      <div className="poses"><button aria-pressed={slot==='palm'} onClick={()=>choose('palm')}>右掌</button><button aria-pressed={slot==='waist'} onClick={()=>choose('waist')}>左腰</button>
      <button onClick={()=>change({[slot]:[0,0,0]})}>复位</button></div>
      {options[slot].map((n,i)=><label key={i}>{'XYZ'[i]}<input type="range" min="-6" max="6" step=".1" value={n} onChange={e=>change({[slot]:options[slot].map((x,j)=>i===j?+e.target.value:x)})}/>{n.toFixed(1)}</label>)}
      <p>拖动旋转 · 滚轮缩放 · 右键平移<br/>调整仅本次预览有效</p>
    </aside>
  </main>;
}
