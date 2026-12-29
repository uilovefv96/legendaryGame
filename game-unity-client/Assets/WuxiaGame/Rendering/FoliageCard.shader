Shader "Linchuan/FoliageCard"
{
 Properties { _BaseMap("Leaf",2D)="white"{} _WindAmp("Wind",Float)=.22 _FadeEnd("Fade",Float)=500 }
 SubShader {
  Tags {"RenderPipeline"="UniversalPipeline" "Queue"="AlphaTest" "RenderType"="TransparentCutout"}
  Cull Off
  HLSLINCLUDE
  #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
  CBUFFER_START(UnityPerMaterial)
   float4 _BaseMap_ST;
   float _WindAmp,_FadeEnd;
  CBUFFER_END
  TEXTURE2D(_BaseMap);SAMPLER(sampler_BaseMap);
  float _Storm,_WeatherSnowAmount,_WeatherWetness;
  struct V {float4 p:POSITION;float3 n:NORMAL;float2 uv:TEXCOORD0;half4 c:COLOR; UNITY_VERTEX_INPUT_INSTANCE_ID};
  struct P {float4 p:SV_POSITION;float3 w:TEXCOORD0;float3 n:TEXCOORD1;float2 uv:TEXCOORD2;float fog:TEXCOORD3;half4 c:COLOR;};
  P vert(V v){
   UNITY_SETUP_INSTANCE_ID(v);
   P o; float3 w=TransformObjectToWorld(v.p.xyz);
   float phase=_Time.y*1.65*(1+_Storm*1.1)+dot(w.xz,float2(.27,.19));
   float sway=(sin(phase)+.35*sin(phase*2.3+1.1))*_WindAmp*v.c.g;
   float f=sin(_Time.y*5.4+w.x*3.1+w.z*2.7)*.035*v.c.g;
   w.xz+=float2(.76,-.65)*sway+float2(f,-f*.7);
   o.w=w;o.p=TransformWorldToHClip(w);o.n=TransformObjectToWorldNormal(v.n);o.uv=v.uv;o.c=v.c;
   o.c.b=frac(dot(unity_ObjectToWorld._m03_m23,float2(.31,.23)));o.fog=ComputeFogFactor(o.p.z);return o;
  }
  half4 leaf(P i){
   half4 c=SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,i.uv);
   if(i.uv.x<0)c=half4(.105,.087,.036,1);
   c.a*=1-smoothstep(_FadeEnd*.77,_FadeEnd,distance(i.w,_WorldSpaceCameraPos));clip(c.a-.42);return c;
  }
  ENDHLSL
  Pass {
   AlphaToMask On
   HLSLPROGRAM
   #pragma target 3.5
   #pragma vertex vert
   #pragma fragment frag
   #pragma multi_compile_instancing
   #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
   #pragma multi_compile_fog
   half4 frag(P i):SV_Target {
    half4 c=leaf(i);Light l=GetMainLight(TransformWorldToShadowCoord(i.w));
    half s=pow(saturate(dot(-l.direction,GetWorldSpaceNormalizeViewDir(i.w))),3);
    c.rgb*=lerp(half3(.39,.53,.59),half3(1.42,1.32,.99),i.c.r)*(.8+i.c.b*.43)*(1-.2*_WeatherWetness);
    c.rgb=lerp(c.rgb,half3(.76,.85,.89),_WeatherSnowAmount*i.c.a);
    c.rgb*=.5+l.color*(.21+.65*saturate(dot(i.n,l.direction))+.48*s*i.c.g)*l.shadowAttenuation;
    return half4(MixFog(c.rgb,i.fog),c.a);
   }
   ENDHLSL
  }
  Pass {
   Tags {"LightMode"="ShadowCaster"}
   ColorMask 0
   HLSLPROGRAM
   #pragma vertex vert
   #pragma fragment shadow
   #pragma multi_compile_instancing
   half4 shadow(P i):SV_Target {return leaf(i);}
   ENDHLSL
  }
 }
}
