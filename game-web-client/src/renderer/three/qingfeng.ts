import * as T from 'three';
import { swordsman, type HeroAction } from '../../data/qingshan';

// 建模坐标以毫米计，+Z 朝剑尖；交付给角色时转成米。鞘、刃和两件铜饰采用相同的刃面翻角。
const guard = swordsman.guard * 1000, tip = swordsman.tip * 1000, depth = tip - guard;
const brass = 0x9d7946, rim = 0xd9af72, old = 0x634f39, jade = 0x375b55;
type Point = [number, number, number];
type Section = [z:number, width:number, height:number, colour:number];

// 同一表面合成一次绘制。每道倒角独立法线，靠侧面顶点色表现旧铜磨边、剑脊与深漆木纹。
class Surface {
  private positions:number[] = [];
  private colours:number[] = [];
  private tint = new T.Color();

  face(a:Point,b:Point,c:Point,d:Point|null,colour:number,shade=1) {
    this.tint.setHex(colour).multiplyScalar(shade);
    const {r,g,b:blue} = this.tint;
    this.positions.push(...a,...b,...c);
    if (d) this.positions.push(...a,...c,...d);
    for (let i=0; i<(d?6:3); i++) this.colours.push(r,g,blue);
  }

  // 连续截面既能描述外壁，也能在鞘口折返形成内唇。相邻截面间不加封片，避免共面闪烁。
  rings(profile:Section[], sides=10, centerX=0, centerY=0, skew=0) {
    const section = ([z,w,h]:Section) => Array.from({length:sides},(_,i):Point=>{
      const a=i*2*Math.PI/sides;
      return [centerX+w*Math.cos(a), centerY+h*Math.sin(a), z+skew*Math.cos(a)];
    });
    let last=section(profile[0]);
    for(const row of profile.slice(1)) {
      const next=section(row);
      for(let i=0;i<sides;i++) {
        const j=(i+1)%sides;
        this.face(last[i],last[j],next[j],next[i],row[3],.91+.09*Math.sin(i*43+row[0]));
      }
      last=next;
    }
  }

  mesh(name:string,metalness:number,roughness:number,roll=-.55) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(this.colours,3));
    geo.scale(.001,.001,.001).rotateZ(roll);
    geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,metalness,roughness}));
    mesh.name=name;
    return mesh;
  }
}

function forge() {
  const steel=new Surface();
  // 双面各两道磨面、两道开刃。刃口只占剑宽的一小部分，光源移走时不会整片泛白。
  const edge = (z:number,w:number,h:number):Point[] => [
    [w,0,z],[.74*w,.42*h,z],[0,h,z],[-.74*w,.42*h,z],
    [-w,0,z],[-.74*w,-.42*h,z],[0,-h,z],[.74*w,-.42*h,z],
  ];
  const steelTones=[0xf7f6ef,0x849ba7,0xc8d9df,0xe8eff0,0xf7f6ef,0x849ba7,0xc8d9df,0xe8eff0];
  const sections=[edge(guard,21,6),edge(guard+33,20,5.7),edge(tip-112,16.8,4),edge(tip-52,14,3.3)];
  for(let i=0;i<8;i++) {
    const j=(i+1)%8;
    for(let k=1;k<sections.length;k++) {
      const a=sections[k-1], b=sections[k];
      steel.face(a[i],a[j],b[j],b[i],steelTones[i],k===1?.74:1);
    }
    const end=sections[sections.length-1];
    steel.face(end[i],end[j],[0,0,tip],null,steelTones[i]);
  }
  return steel.mesh('Tip',.37,.36);
}

function hilt() {
  const copper=new Surface(), cord=new Surface();
  // 剑首、束环与双翼剑格。中央暗青嵌片，外缘向剑锋轻折。
  copper.rings([
    [-127,1,1,old],[-125,22,17,brass],[-122,25,19,rim],[-117,25,19,old],
    [-114,23,18,brass],[-107,20,16,jade],[-104,21,17,rim],[-100,16,15,old],
    [-94,16,15,brass],[-88,15,14,rim],
  ]);
  copper.rings([
    [67,15,14,old],[73,17,16,rim],[79,17,16,brass],[81,19,17,old],
    [87,32,21,brass],[90,41,22,rim],[99,48,22,old],[104,36,21,brass],
    [106,30,17,rim],[110,27,16,old],[guard,21,7,brass],
  ],12);
  for(const sign of [-1,1]) {
    const wing:Point[]=[[25,0,85],[60,0,95],[69,0,109],[65,0,114],[44,0,106],[25,0,104]];
    // 以 X 对称后需反转绕序。
    if(sign>0) wing.reverse();
    const side=(offset:number)=>wing.map(([x,,z]):Point=>[sign*x,offset*(19-x*.17),z]);
    const front=side(1), back=side(-1);
    for(let i=0;i<wing.length;i++) {
      const j=(i+1)%wing.length;
      copper.face(front[i],front[j],[sign*46,15,99],null,i%2?brass:old);
      copper.face(back[j],back[i],[sign*46,-15,99],null,i%2?brass:old);
      copper.face(back[i],back[j],front[j],front[i],rim);
    }
    copper.rings([[85,1,1,old],[95,11,5,brass],[102,7,4,jade],[106,1,1,rim]],6,0,sign*19);
  }
  // 斜绳缠柄逐层压边，控制握柄最大半径为 16mm。
  for(let i=0;i<15;i++) {
    const z=-93+i*11;
    cord.rings([[z,14,13,old],[z+2,16,15,0x693f2e],[z+9,16,15,i%2?0x4a2c24:0x543027],
      [z+11,14,13,0x2b1d1c]],8,0,0,5);
  }
  return [copper.mesh('BronzeGuard',.54,.43),cord.mesh('CordGrip',.03,.82)];
}

function scabbard() {
  const fittings=new Surface(), wood=new Surface();
  // 鞘口的内壁与剑刃之间留缝，俯拍空鞘时能看到内唇和暗面。
  fittings.rings([
    [36,1,1,old],[34,24,11,0x141310],[1,24,11,0x292320],[0,27,14,brass],
    [2,30,17,rim],[7,30,17,brass],[8,29,16,old],[18,29,16,jade],
    [21,30,17,rim],[25,29,16,brass],[27,27,15,old],
  ],12);
  // 逐面放样细长木纹，深浅变化固定，换帧和缩放时不会闪烁。
  const profile=[[25,27,15],[66,27,15],[190,26,14],[depth-110,24,13],[depth-32,23,12]];
  const grain=(i:number,k:number):Point=>{
    const [z,x,y]=profile[k];
    const a=i*Math.PI/16+.034*Math.sin(k*2+i*Math.PI/4);
    return [x*Math.cos(a),y*Math.sin(a),z];
  };
  for(let i=0;i<32;i++) {
    const colour=[0x43251d,0x563025,0x4d291f,0x4c2e21,0x4d281e][i%5];
    for(let k=1;k<profile.length;k++) {
      wood.face(grain(i,k-1),grain(i+1,k-1),grain(i+1,k),grain(i,k),colour,1.1-.07*k);
    }
  }
  for(const z of [56,184]) {
    fittings.rings([[z-11,26,14,old],[z-9,29,17,rim],[z-6,29,17,brass],[z+6,28,16,old],
      [z+9,29,17,brass],[z+11,26,14,rim]],12);
  }
  fittings.rings([[depth-39,22,12,old],[depth-37,25,14,rim],[depth-32,25,14,brass],
    [depth-19,24,14,jade],[depth-16,25,15,rim],[depth+4,24,14,brass],
    [depth+10,19,12,old],[depth+15,1,1,rim]],12);
  return [fittings.mesh('Chape',.52,.46),wood.mesh('Lacquer',.05,.53)];
}

function pendant() {
  const silk=new Surface();
  silk.rings([[0,3,3,old],[47,3,3,0x8d2516],[55,9,9,0x9f3825],[63,8,8,0x661f1d],
    [66,6,6,rim],[73,6,6,jade],[76,7,7,brass],[80,5,5,0x873021]],8);
  for(let i=0;i<7;i++) {
    const angle=i*Math.PI*2/7;
    const x=Math.sin(angle), y=Math.cos(angle), colour=i%2?0x962d1f:0x6f2320;
    const z=171+8*Math.cos(i*4);
    for(let j=0;j<4;j++) {
      const vertex=(t:number,a:number):Point=>[
        (4+5*t)*x+3.5*Math.cos(a*Math.PI/2), (4+5*t)*y+3.5*Math.sin(a*Math.PI/2),80+t*(z-80),
      ];
      silk.face(vertex(0,j),vertex(0,j+1),vertex(1,j+1),vertex(1,j),colour);
    }
  }
  const tassel=silk.mesh('Tassel',.06,.77);
  tassel.position.z=-.125;
  return tassel;
}

// 每件装备只在创建时分配顶点，动作采样只改子节点局部变换，拖动时间轴和正常播放得到同一姿态。
export function createQingfeng() {
  const sword=new T.Group(), sheath=new T.Group();
  sword.name='Jian'; sheath.name='Scabbard';
  const tassel=pendant();
  sword.add(forge(),...hilt(),tassel);
  sheath.add(...scabbard());
  const straps=[.056,.184].map((z,i)=>{
    const leather=new Surface();
    leather.rings([[0,9,4,old],[840,9,4,0x482b21],[855,10,5,brass],[891,10,5,old],
      [914,10,5,rim],[1000,9,4,0x482b21]],6);
    const strap=leather.mesh('Suspension'+i,.11,.71,0);
    strap.position.z=z;
    sheath.add(strap);
    return strap;
  });
  const axis=new T.Vector3(0,0,1), direction=new T.Vector3(), inv=new T.Quaternion();
  const update=(name:HeroAction,phase:number,stride=1)=>{
    const cycle=phase*2*Math.PI;
    const sway=name==='Attack' ? Math.sin(Math.PI*phase)*1.1 :
      name==='Run' ? .57*stride : name==='Walk' ? .29*stride : .065;
    // 母节点的局部 +Z 沿刃，先在角色空间计算垂向，再逆转至剑首，避免剑穗随剑倒立。
    direction.set(Math.sin(cycle)*sway,-1,-sway*(.8+.6*Math.cos(cycle)))
      .applyQuaternion(inv.copy(sword.quaternion).invert()).normalize();
    tassel.quaternion.setFromUnitVectors(axis,direction);
    // 腰间两处悬挂点相对鞘口的位置固定，鞘旋转时两条挂带仍连接对应铜箍。
    inv.copy(sheath.quaternion).invert();
    for(let i=0;i<straps.length;i++) {
      const strap=straps[i];
      direction.set(-.087,.026,-.079-i*.092).applyQuaternion(inv).sub(strap.position);
      strap.scale.z=direction.length();
      strap.quaternion.setFromUnitVectors(axis,direction.normalize());
    }
  };
  update('Idle',0);
  return {sword,sheath,update};
}
