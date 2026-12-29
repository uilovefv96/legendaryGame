Shader "Linchuan/QingxiTerrain"
{
 Properties {
  [HideInInspector] _Control("Mask",2D)="red"{}
  [HideInInspector] _Splat0("Mud",2D)="white"{}
  [HideInInspector] _Splat1("Road",2D)="white"{}
  [HideInInspector] _Splat2("Soil",2D)="white"{}
  [HideInInspector] _Splat3("Rock",2D)="white"{}
  [HideInInspector] _Normal0("Mud",2D)="bump"{}
  [HideInInspector] _Normal1("Road",2D)="bump"{}
  [HideInInspector] _Normal2("Soil",2D)="bump"{}
  [HideInInspector] _Normal3("Rock",2D)="bump"{}
 }
 SubShader {
  Tags {"RenderPipeline"="UniversalPipeline" "TerrainCompatible"="True" "Queue"="Geometry-100"}
  Pass {
   Tags {"LightMode"="UniversalForward"}
   HLSLPROGRAM
   #pragma target 3.5
   #pragma vertex vert
   #pragma fragment frag
   #pragma multi_compile_instancing
   #pragma instancing_options assumeuniformscaling nomatrices nolightprobe nolightmap
   #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
   #pragma multi_compile_fog
   #define _NORMALMAP 1
   #include "Packages/com.unity.render-pipelines.universal/Shaders/Terrain/TerrainLitInput.hlsl"
   #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
   float _WeatherSnowAmount,_WeatherWetness;
   struct V {float4 p:POSITION;float3 n:NORMAL;float2 uv:TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID};
   struct P {float4 p:SV_POSITION;float3 w:TEXCOORD0;float3 n:TEXCOORD1;float2 uv:TEXCOORD2;float fog:TEXCOORD3;};
   P vert(V v){
    UNITY_SETUP_INSTANCE_ID(v);
    TerrainInstancing(v.p,v.n,v.uv);
    P o;o.w=TransformObjectToWorld(v.p.xyz);o.p=TransformWorldToHClip(o.w);o.n=v.n;o.uv=v.uv;o.fog=ComputeFogFactor(o.p.z);return o;
   }
   #define TILE(tex,uv) SAMPLE_TEXTURE2D(tex,sampler_Splat0,uv).rgb
   half4 frag(P i):SV_Target {
    half4 m=SAMPLE_TEXTURE2D(_Control,sampler_Control,i.uv);
    float3 p=i.w*.18;
    half3 a=pow(abs(normalize(i.n)),4);a/=max(.01,a.x+a.y+a.z);
    half3 rock=a.x*TILE(_Splat3,p.zy)+a.y*TILE(_Splat3,p.xz)+a.z*TILE(_Splat3,p.xy);
    half3 c=m.r*TILE(_Splat0,i.w.xz*.28)*half3(.68,.64,.58)+m.g*TILE(_Splat1,i.w.xz*.52)*half3(.76,.82,.84)
     +m.b*TILE(_Splat2,i.w.xz*.24)*half3(.56,.60,.46)+m.a*rock*half3(.54,.60,.64);
    half2 grain=m.r*TILE(_Normal0,i.w.xz*.28).xy+m.g*TILE(_Normal1,i.w.xz*.52).xy+m.b*TILE(_Normal2,i.w.xz*.24).xy+m.a*TILE(_Normal3,a.x>a.z?p.zy:p.xy).xy-.5;
    half3 n=normalize(i.n+half3(grain.x,0,grain.y)*.48);
    Light l=GetMainLight(TransformWorldToShadowCoord(i.w));
    c=lerp(c*1.48,half3(.76,.85,.89),smoothstep(.55,.82,n.y)*step(0,i.w.y)*_WeatherSnowAmount);
    half wet=max(_WeatherWetness,1-smoothstep(0,.8,i.w.y));
    half spec=pow(saturate(dot(n,normalize(GetWorldSpaceNormalizeViewDir(i.w)+l.direction))),42)*wet;
    c=c*(1-.25*wet)*(.32+SampleSH(n)+saturate(dot(n,l.direction))*l.color*l.shadowAttenuation)+spec*.24;
    return half4(MixFog(c,i.fog),1);
   }
   ENDHLSL
  }
  UsePass "Universal Render Pipeline/Terrain/Lit/ShadowCaster"
  UsePass "Universal Render Pipeline/Terrain/Lit/DepthOnly"
  UsePass "Universal Render Pipeline/Terrain/Lit/DepthNormals"
 }
}
