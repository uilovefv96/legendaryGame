import * as THREE from 'three';
import map from '../../data/linchuan.json';

// 从同一张底图取样，遮挡面与地面在相机缩放时保持逐像素对齐。
export function createStreetLayers(url: string, failed: () => void) {
  const { width, height } = map;
  const texture = new THREE.TextureLoader().load(url, undefined, undefined, failed);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext('2d')!;
  for (const outline of map.occluders) {
    ctx.beginPath();
    for (const [x,y] of outline) ctx.lineTo(x,y);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
  }
  const alpha = new THREE.CanvasTexture(mask);
  const geometry = new THREE.PlaneGeometry(width, height);
  const time = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { picture: { value: texture }, time },
    vertexShader: `varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform sampler2D picture;
      uniform float time;
      varying vec2 vUv;
      void main(){
        vec3 c=texture2D(picture,vUv).rgb;
        // 仅在溪流范围内扰动青色水面，保留石岸、拱桥及树冠的轮廓。
        float river=smoothstep(.015,.065,min(c.g,c.b)-c.r)*step(.69,vUv.x);
        float wave=sin(vUv.y*370.+time*3.+sin(vUv.x*94.+time))*sin(vUv.x*215.-time*1.4);
        vec3 flow=texture2D(picture,vUv+vec2(wave*.0006,wave*.0016)).rgb;
        c=mix(c,flow+vec3(.065,.09,.1)*smoothstep(.82,1.,wave),river);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const floor = new THREE.Mesh(geometry, material);
  floor.position.z = -500;
  const front = new THREE.MeshBasicMaterial({map:texture, alphaMap:alpha, alphaTest:0.5});
  const foreground = new THREE.Mesh(geometry, front);
  foreground.position.z = 700;
  return { floor, foreground, time, dispose() {
    texture.dispose(); alpha.dispose(); geometry.dispose(); material.dispose(); front.dispose();
  } };
}
