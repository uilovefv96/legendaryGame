import {useEffect,useRef,useState} from 'react';
import {moves,rigs,type MoveId,type RigId} from '../../data/swordMotions';
import {cameras,motionStage,slots,type MotionView} from './motionStage';
import type {MotionPlayer} from './swordMotion';
import '../../styles/motionLab.css';

type Clock={play:boolean;rate:number};
const start:Clock={play:true,rate:1};
const initial:MotionView={move:'thrust',view:'侧面',trace:false,feet:false,solo:'both'};
type Settings=MotionView & {linked:boolean;legacy:Clock;v5:Clock};

export function MotionLab(){
  const canvas=useRef<HTMLCanvasElement>(null);
  const bars=useRef<Partial<Record<RigId,HTMLInputElement|null>>>({});
  const phase=useRef({legacy:0,v5:0});
  const [players,report]=useState<Partial<Record<RigId,MotionPlayer|string>>>({});
  const [opts,set]=useState<Settings>({...initial,linked:true,legacy:start,v5:start});
  const settings=useRef(opts);
  function change(delta:Partial<Settings>){settings.current={...settings.current,...delta};set(settings.current)}
  function adjust(id:RigId,delta:Partial<Clock>,p?:number){
    const clock={...opts[id],...delta};
    if(p!==undefined){phase.current[id]=p;if(opts.linked)phase.current={legacy:p,v5:p}}
    change(opts.linked?{legacy:clock,v5:clock}:{[id]:clock});
  }
  useEffect(()=>{
    const el=canvas.current!,loaded=new Map<RigId,MotionPlayer>();
    const stage=motionStage(el,(id,result)=>{
      if(typeof result!=='string')loaded.set(id,result);
      report(old=>({...old,[id]:result}));
    });
    let frame=0,last=performance.now();
    function tick(now:number){
      const s=settings.current,dt=Math.min(.1,(now-last)/1000);last=now;
      // 联动以同一归一化相位采样。解除联动后，隐藏或暂停一侧不影响另一侧。
      for(const id of slots){
        const actor=loaded.get(id),clock=s[id];
        if(s.linked&&id==='v5'&&loaded.has('legacy'))phase.current.v5=phase.current.legacy;
        else if(actor&&clock.play)phase.current[id]=(phase.current[id]+dt*clock.rate/actor.duration(s.move))%1;
        const bar=bars.current[id];if(bar)bar.value=String(phase.current[id]);
      }
      stage.draw(s,phase.current);el.dataset.action=s.move;
      frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>{cancelAnimationFrame(frame);stage.dispose()};
  },[]);
  const switchLink=()=>{
    if(opts.linked)return change({linked:false});
    const id=opts.solo==='v5'?'v5':'legacy',p=phase.current[id];
    phase.current={legacy:p,v5:p};change({linked:true,legacy:opts[id],v5:opts[id]});
  };
  return <main className="motion-lab">
    <header><a href="?preview=asset-lab&rev=v5">‹　人物试装</a><h1>剑法研习</h1>
      <nav>{(Object.keys(moves) as MoveId[]).map(move=><button key={move} aria-pressed={opts.move===move} onClick={()=>change({move})}>{moves[move].label}</button>)}</nav>
      <small>GameShipKit　·　CC0　 /　 全身对照</small></header>
    <section className={opts.solo==='both'?'paired':''}>
      <canvas ref={canvas} aria-label="双骨架剑法预览"/>
      {slots.map(id=>{
        if(opts.solo!=='both'&&opts.solo!==id)return null;
        const player=players[id],rig=rigs[id],clock=opts[id];
        return <article key={id} aria-label={rig.label}>
          <div className="motion-title"><h2>{rig.label}</h2><span>{rig.count} 骨　·　{rig.grip}</span>
            {!player?<p>载入中…</p>:typeof player==='string'?<p role="alert">{player}</p>:player.available(opts.move)?
              <small>{moves[opts.move].clip}　/　{player.duration(opts.move).toFixed(2)} 秒</small>:<p role="alert">片段不可用，已回退内置横斩</p>}</div>
          <div className="motion-clock">
            <button onClick={()=>adjust(id,{play:!clock.play})}>{clock.play?'暂停':'播放'}</button>
            <input type="range" aria-label={rig.label+'相位'} min="0" max="1" step="0.0001" ref={b=>{bars.current[id]=b}} defaultValue="0" onInput={e=>adjust(id,{play:false},+e.currentTarget.value)}/>
            <select aria-label={rig.label+'速度'} value={clock.rate} onChange={e=>adjust(id,{rate:+e.target.value})}>{[.25,.5,1].map(n=><option key={n} value={n}>{n} ×</option>)}</select>
          </div>
        </article>;
      })}
    </section>
    <footer><nav>{(['both',...slots] as const).map(id=><button key={id} aria-pressed={opts.solo===id} onClick={()=>change({solo:id})}>{id==='both'?'并排':rigs[id].label}</button>)}</nav>
      <nav>{(Object.keys(cameras) as MotionView['view'][]).map(view=><button key={view} aria-pressed={view===opts.view} onClick={()=>change({view})}>{view}</button>)}</nav>
      <nav><button aria-pressed={opts.linked} onClick={switchLink}>同步相位</button><button aria-pressed={opts.trace} onClick={()=>change({trace:!opts.trace})}>剑尖轨迹</button>
        <button aria-pressed={opts.feet} onClick={()=>change({feet:!opts.feet})}>{opts.feet?'青 · 支撑　橙 · 抬脚':'脚底接触'}</button></nav>
    </footer>
  </main>;
}
