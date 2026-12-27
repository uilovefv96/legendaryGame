import * as T from 'three';
import {thrustGrip} from '../../data/swordMotions';
import {swordsman} from '../../data/qingshan';

// V5 握柄在掌骨的局部坐标中以厘米计。握柄和包住它的指节必须绕同一个中心旋转。
// 只在工作台载入时建立目标形状，播放时改权重，护腕、衣袖和其他动作保留原状。
export function fitThrustGrip(root:T.Object3D){
  const mesh=root.getObjectByName('Qingshan');
  if(!(mesh instanceof T.SkinnedMesh))throw Error('缺少青衫手部蒙皮');
  const {geometry,skeleton}=mesh;
  const {position,normal,skinIndex}=geometry.attributes;
  const wrist=skeleton.bones.findIndex(b=>b.name==='RightHand');
  if(wrist<0 || geometry.morphAttributes.position)throw Error('不兼容的直刺手型');
  const local=skeleton.boneInverses[wrist].clone().multiply(mesh.bindMatrix),inverse=local.clone().invert();
  const center=new T.Vector3().fromArray(swordsman.grip),axis=new T.Vector3(1,0,0);
  const points=new T.Float32BufferAttribute(new Float32Array(position.count*3),3);
  const normals=new T.Float32BufferAttribute(new Float32Array(normal.count*3),3);
  const p=new T.Vector3(),n=new T.Vector3(),original=new T.Vector3();
  for(let i=0;i<position.count;i++){
    const name=skeleton.bones[skinIndex.getX(i)].name;
    if(!/^Right(Hand|Thumb|Index|Middle|Ring|Little)/.test(name))continue;
    original.fromBufferAttribute(position,i);p.copy(original).applyMatrix4(local);
    const angle=thrustGrip.pitch*T.MathUtils.smoothstep(p.y,1.9,8.2);
    p.sub(center).applyAxisAngle(axis,angle).add(center).applyMatrix4(inverse).sub(original);
    points.setXYZ(i,p.x,p.y,p.z);
    original.fromBufferAttribute(normal,i);
    n.copy(original).transformDirection(local).applyAxisAngle(axis,angle).transformDirection(inverse).sub(original);
    normals.setXYZ(i,n.x,n.y,n.z);
  }
  geometry.morphTargetsRelative=true;
  geometry.morphAttributes.position=[points];geometry.morphAttributes.normal=[normals];
  mesh.updateMorphTargets();
  return (enabled:boolean)=>{mesh.morphTargetInfluences![0]=Number(enabled)};
}
