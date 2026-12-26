import map from '../data/linchuan.json';
import { getZoneConfig } from '../data/gameData';
import { distance, point, type StreetPoint } from '../state/streetNavigation';
import '../styles/street.css';

interface Props {
  player: StreetPoint;
  walk: (x:number,y:number) => void;
  open: boolean;
  toggle: () => void;
  leave: () => void;
  battle: () => void;
}
export function StreetHud({player,walk,open,toggle,leave,battle}: Props) {
  const distances = map.destinations.map(p => distance(player,point(p)));
  const active = distances.indexOf(Math.min(...distances));
  return <div className="street-hud">
    <div className="street-title"><b>临川府</b>　{map.places[active]}</div>
    <div className="street-menu">
      <button onClick={toggle}>舆图 M</button><button onClick={battle}>历练</button><button onClick={leave}>离开</button>
    </div>
    {open && <div className="street-atlas">
      <img src={getZoneConfig('linchuan').mapAsset} alt="临川府舆图" />
      {map.destinations.map(([x,y],i) => <button key={i} style={{left:`${x/map.width*100}%`,top:`${y/map.height*100}%`}}
        onClick={()=>{walk(x,y);toggle();}}>{map.places[i]}</button>)}
      <i style={{left:`${player.x/map.width*100}%`,top:`${player.y/map.height*100}%`}} />
    </div>}
    <nav aria-label="临川寻路">{map.destinations.map(([x,y],i) =>
      <button key={i} aria-current={active===i?'location':undefined} onClick={()=>walk(x,y)}>{map.places[i]}</button>)}</nav>
  </div>;
}
