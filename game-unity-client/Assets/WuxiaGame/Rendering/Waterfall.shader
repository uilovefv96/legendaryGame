Shader "Linchuan/Waterfall"
{
 Properties { _Mist("Mist",Float)=0 }
 SubShader {
  Tags {"RenderPipeline"="UniversalPipeline" "Queue"="Transparent"}
  Pass {
   Blend SrcAlpha OneMinusSrcAlpha
   Cull Off ZWrite Off
   HLSLPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
   #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
   CBUFFER_START(UnityPerMaterial)
    float _Mist;
   CBUFFER_END
   float4 _SkyClimate;
   struct P {float4 p:SV_POSITION;float2 uv:TEXCOORD0;};
   P vert(float4 p:POSITION,float2 uv:TEXCOORD0){P o;o.p=TransformObjectToHClip(p.xyz);o.uv=uv;return o;}
   float hash(float2 p){return frac(sin(dot(p,float2(13.57,71.42)))*4358.7);}
   float noise(float2 p){float2 a=floor(p),b=smoothstep(0,1,frac(p));return lerp(lerp(hash(a),hash(a+float2(1,0)),b.x),lerp(hash(a+float2(0,1)),hash(a+1),b.x),b.y);}
   half4 frag(P i):SV_Target {
    float2 p=i.uv;
    float a=noise(float2(p.x*65,p.y*8-_Time.y*1.35));
    float b=noise(float2(p.x*124,p.y*15-_Time.y*2.1));
    float edge=smoothstep(0,.14,min(p.x,1-p.x)+.055*(a-.6));
    float alpha=edge*saturate(.3+a*.7+b*.23);
    if(_Mist>0){
     float scene=LinearEyeDepth(SampleSceneDepth(GetNormalizedScreenSpaceUV(i.p)),_ZBufferParams);
     alpha=pow(saturate(1-2*length(p-.5)),2)*saturate((scene-i.p.w)*.6)*.34;
    }
    return half4(lerp(half3(.52,.83,.92),half3(.15,.31,.45),_SkyClimate.z)*(.55+.8*a+.34*b),alpha);
   }
   ENDHLSL
  }
 }
}
