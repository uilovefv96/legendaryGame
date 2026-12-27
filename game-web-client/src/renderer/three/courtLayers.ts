import * as THREE from 'three';
import map from '../../data/a01.json';
import { pixels } from '../../state/courtNavigation';

/** 地图前景遮挡 Shader 支持同时参与局部淡化与前后遮挡的最大角色数。 */
export const MAX_COURT_ACTORS = 8;

export interface CourtActorFoot {
  x: number;
  y: number;
}

/**
 * 纯函数：按 3×3 像素邻域从光照参考图采样角色脚点明暗系数（0 = 深暗阴影，1 = 强日光）。
 * 对坐标边缘自动 clamp，避免角色贴近画幅边界时数组越界返回 NaN。
 */
export function sampleLightFromBuffer(
  data: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
  x: number,
  y: number,
  logicalWidth: number,
  logicalHeight: number
): number {
  const cx = Math.floor((x * imgWidth) / logicalWidth);
  const cy = Math.floor((y * imgHeight) / logicalHeight);
  let sum = 0;
  for (let dv = -1; dv <= 1; dv++) {
    const v = Math.min(imgHeight - 1, Math.max(0, cy + dv));
    for (let du = -1; du <= 1; du++) {
      const u = Math.min(imgWidth - 1, Math.max(0, cx + du));
      sum += data[(v * imgWidth + u) * 4];
    }
  }
  return THREE.MathUtils.clamp((sum / 9 - 85) / 95, 0, 1);
}

export function courtLayers(revision:'base'|'wide'|'props'|'v2', fail:()=>void) {
  const width=revision==='base'?map.width:map.reviewWidth;
  const xOffset=(width-map.width)/2;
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
  const feet = Array.from({ length: MAX_COURT_ACTORS }, () => new THREE.Vector2(-9999, -9999));
  const uniforms={
    colorMap:{value:color},
    groundMap:{value:ground},
    heightMap:{value:height},
    size:{value:new THREE.Vector2(width,map.height)},
    feet:{value:feet},
    footCount:{value:1},
    rise:{value:pixels*map.heightRange/Math.SQRT2},
    stature:{value:map.heroHeight},
  };
  const geometry=new THREE.PlaneGeometry(width,map.height);
  // 将可见表面沿竖直方向投回地面。仅重绘各角色附近、基线在脚点前方的像素。
  function layer(front:boolean) {
    const material=new THREE.ShaderMaterial({uniforms,transparent:front,depthWrite:!front,
      // 候选图保留墙面本色，只在人物与前景重叠处透出角色，避免在空白区域叠加黑色补底。
      defines:{
        ...(front?{FRONT:1}:{}),
        ...(detailed?{KEEP_WALL:1}:{}),
        MAX_ACTORS: MAX_COURT_ACTORS,
      },
      vertexShader:`varying vec2 tex;
        void main(){tex=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 tex;
        uniform sampler2D colorMap,groundMap,heightMap;
        uniform vec2 size;
        uniform vec2 feet[MAX_ACTORS];
        uniform int footCount;
        uniform float rise,stature;
        void main(){
          vec2 pixelPos = vec2(tex.x, 1. - tex.y) * size;
          float fade = 0.;
          bool occluded = false;
          float lift = -1.;
          for (int i = 0; i < MAX_ACTORS; i++) {
            if (i >= footCount) break;
            vec2 delta = (pixelPos - feet[i]) / stature;
            float radius = length((delta + vec2(0., .42)) / vec2(1.15, 1.32));
            if (radius < 1.6) {
              if (lift < 0.) lift = texture2D(heightMap, tex).r * rise;
              if (lift > 3. && delta.y * stature + lift > 1.5) {
                occluded = true;
                float actorFade = (1. - smoothstep(.45, 1., radius)) * smoothstep(.48, 1.25, lift / stature);
                fade = max(fade, actorFade);
              }
            }
          }
          #ifdef FRONT
            if (!occluded) discard;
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

  /** 按逻辑像素坐标独立采样光照参考图（不干扰其他角色受光）。 */
  function sampleLight(x: number, y: number): number {
    if (!light) return 1;
    return sampleLightFromBuffer(light.data, light.width, light.height, x + xOffset, y, width, map.height);
  }

  /** 更新本帧参与前景遮挡计算的所有角色脚点（最多 MAX_COURT_ACTORS 个）。 */
  function updateActors(actors: ReadonlyArray<CourtActorFoot>): void {
    const count = Math.min(actors.length, MAX_COURT_ACTORS);
    uniforms.footCount.value = count;
    for (let i = 0; i < count; i++) {
      feet[i].set(actors[i].x + xOffset, actors[i].y);
    }
  }

  return {
    back,
    front,
    get ready(){return loaded===(detailed?3:4)},
    sampleLight,
    updateActors,
    /** 向后兼容单人调用接口：同步唯一脚点并返回该脚点受光系数。 */
    update(x:number,y:number){
      updateActors([{x, y}]);
      return sampleLight(x, y);
    },
    dispose(){
      disposed=true;
      geometry.dispose(); back.material.dispose(); front.material.dispose();
      for(const tex of [color,ground,height,lighting]) tex?.dispose();
    },
  };
}
