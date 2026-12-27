import * as THREE from 'three';
import map from '../../data/a01.json';
import { pixels } from '../../state/courtNavigation';

export function courtLayers(revision:'base'|'wide'|'props'|'v2', fail:()=>void) {
  const width=revision==='base'?map.width:map.reviewWidth;
  const directory=import.meta.env.DEV
    ? {base:'/assets/maps/a01',wide:'/visual-a01',props:'/visual-a01/props',v2:'/visual-a01/court-v2'}[revision]
    : '/assets/maps/a01';
  const detailed=revision==='props'||revision==='v2';
  const loader=new THREE.TextureLoader();
  let light:ImageData | undefined;
  let disposed=false;
  let loaded=0;
  const texture=(name:string)=>loader.load(`${directory}/${name}.png`, texture=>{
    if (disposed) return;
    const img=texture.image as HTMLImageElement;
    // 彩图使用双倍采样，几何、脚点和相机仍用统一的逻辑像素。
    const scale = name === 'light' ? 4 : detailed && name === 'scene' ? 0.5 : 1;
    if(img.width*scale!==width || img.height*scale!==map.height){fail(); return}
    loaded++;
    if (name!=='light') return;
    // 灯光参考图只读回一次，逐帧按脚点取样，不从 WebGL 帧缓冲读像素。
    const canvas=document.createElement('canvas');
    canvas.width=img.width; canvas.height=img.height;
    const ctx=canvas.getContext('2d')!;
    ctx.drawImage(img,0,0);
    light=ctx.getImageData(0,0,img.width,img.height);
  },undefined,()=>{if (!disposed) fail()});
  const color=texture('scene'), ground=detailed?null:texture('floor'), height=texture('height'), lighting=texture('light');
  color.colorSpace=THREE.SRGBColorSpace;
  if(ground) ground.colorSpace=THREE.SRGBColorSpace;
  height.generateMipmaps=false;
  height.minFilter=THREE.LinearFilter;
  const foot=new THREE.Vector2();
  const uniforms={ colorMap:{value:color}, groundMap:{value:ground}, heightMap:{value:height},
    size:{value:new THREE.Vector2(width,map.height)}, foot:{value:foot},
    rise:{value:pixels*map.heightRange/Math.SQRT2}, stature:{value:map.heroHeight} };
  const geometry=new THREE.PlaneGeometry(width,map.height);
  // 将可见表面沿竖直方向投回地面。仅重绘主角附近、基线在脚点前方的像素。
  function layer(front:boolean) {
    const material=new THREE.ShaderMaterial({uniforms,transparent:front,depthWrite:!front,
      // 候选图保留墙面本色，只在人物与前景重叠处透出角色，避免在空白区域叠加黑色补底。
      defines:{...(front?{FRONT:1}:{}),...(detailed?{KEEP_WALL:1}:{})},
      vertexShader:`varying vec2 tex;
        void main(){tex=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 tex;
        uniform sampler2D colorMap,groundMap,heightMap;
        uniform vec2 size,foot;
        uniform float rise,stature;
        void main(){
          vec2 delta=(vec2(tex.x,1.-tex.y)*size-foot)/stature;
          float radius=length((delta+vec2(0.,.42))/vec2(1.15,1.32));
          float fade=0.;
          if(radius<1.6){
            float lift=texture2D(heightMap,tex).r*rise;
            if(lift>3. && delta.y*stature+lift>1.5){
              fade=(1.-smoothstep(.45,1.,radius))*smoothstep(.48,1.25,lift/stature);
            }
            #ifdef FRONT
              else discard;
            #endif
          }
          #ifdef FRONT
            else discard;
            #ifdef KEEP_WALL
              gl_FragColor=vec4(texture2D(colorMap,tex).rgb,1.-fade*.48);
            #else
              gl_FragColor=vec4(texture2D(colorMap,tex).rgb,1.-fade*.85);
            #endif
          #else
            vec3 base=texture2D(colorMap,tex).rgb;
            #ifndef KEEP_WALL
              if(fade>0.) base=mix(base,texture2D(groundMap,tex).rgb*.08,fade);
            #endif
            gl_FragColor=vec4(base,1.);
          #endif
          #include <colorspace_fragment>
        }`});
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.z=front?700:-500;
    mesh.renderOrder=front?1000:-1;
    return mesh;
  }
  const back=layer(false), front=layer(true);
  return {back,front,get ready(){return loaded===(detailed?3:4)},update(x:number,y:number){
    // 加宽只影响贴图原点；人物、导航和点击仍使用原始 1440 的中心坐标。
    x+=(width-map.width)/2;
    foot.set(x,y);
    if (!light) return 1;
    const i=Math.floor(x*light.width/width), j=Math.floor(y*light.height/map.height);
    let sum=0;
    for(let v=j-1;v<=j+1;v++) for(let u=i-1;u<=i+1;u++) sum+=light.data[(v*light.width+u)*4];
    return THREE.MathUtils.clamp((sum/9-85)/95,0,1);
  },dispose(){
    disposed=true;
    geometry.dispose(); back.material.dispose(); front.material.dispose();
    for(const tex of [color,ground,height,lighting]) tex?.dispose();
  }};
}
