Shader "Linchuan/Canal"
{
    Properties { _Reflection("Reflection",2D)="black"{}
        _ShallowColor("Shallow",Color)=(.039,.302,.282,1)
        _DeepColor("Deep",Color)=(.008,.071,.098,1)
        _FlowSpeed("Flow",Vector)=(0,0,0,0)
        _WaterfallFoam("Foam",Float)=0
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent-10" }
        Pass
        {
            Cull Off
            ZWrite On
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            TEXTURE2D(_Reflection); SAMPLER(sampler_Reflection);
            CBUFFER_START(UnityPerMaterial)
            float4 _ShallowColor,_DeepColor,_FlowSpeed;
            float _WaterfallFoam;
            CBUFFER_END
            float _Storm, _WeatherSnowAmount, _HasMirror;
            struct V {float4 pos:SV_POSITION; float3 world:TEXCOORD0; float2 uv:TEXCOORD1;};
            V vert(float4 p:POSITION,float2 uv:TEXCOORD0)
            {
                V o;
                o.world=TransformObjectToWorld(p.xyz);
                o.pos=TransformWorldToHClip(o.world);
                o.uv=uv;
                return o;
            }
            half4 frag(V i):SV_Target
            {
                float2 uv=GetNormalizedScreenSpaceUV(i.pos);
                float t=_Time.y*(1-.4*_WeatherSnowAmount);
                float2 p=i.world.xz+t*_FlowSpeed.xy;
                float2 w=sin((p.xy+t*.06)*14+sin(7*p.yx))+cos((p.yx-t*.11)*23+sin(p.xy*3));
                float ring=length(frac(p*3.5)-.5);
                w+=_Storm*cos(ring*32-t*11)*saturate(1-2*ring);
                float depth=.4;
                if (_HasMirror>0) depth=abs(SampleSceneDepth(uv)-i.pos.z)*(_ProjectionParams.z-_ProjectionParams.y);
                half3 water=lerp(half3(.025,.26,.25),half3(.003,.04,.065),1-exp(-depth*2.6));
                if(_WaterfallFoam>0) {
                    depth=_HasMirror>0?max(0,LinearEyeDepth(SampleSceneDepth(uv+w*.001),_ZBufferParams)-i.pos.w):.58;
                    water=lerp(_ShallowColor.rgb,_DeepColor.rgb,1-exp(-depth*2.2))+.052;
                    float d=distance(i.world.xz,float2(-46,31));
                    water+=saturate(1-d*.12)*(.21+.13*cos(5*d-t*4+w.x));
                }
                half3 refl=SAMPLE_TEXTURE2D(_Reflection,sampler_Reflection,float2(uv.x,1-uv.y)+w*.005*(1+.45*_Storm)).rgb;
                float foam=1-smoothstep(.01,.07,min(i.uv.x,1-i.uv.x));
                return half4(lerp(water,refl,(.39+.03*_WaterfallFoam)*_HasMirror)+.013*w.x+foam*.1+.04*_WeatherSnowAmount,1);
            }
            ENDHLSL
        }
    }
}
