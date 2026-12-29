Shader "Qingxi45/Water"
{
    Properties { _Reflection("Reflection",2D)="black"{} }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent-10" }
        Pass
        {
            Name "Creek"
            Cull Off ZWrite Off Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            TEXTURE2D(_Reflection); SAMPLER(sampler_Reflection);
            float _HasMirror;
            struct V { float4 pos:SV_POSITION; float3 world:TEXCOORD0; };
            V vert(float3 p:POSITION)
            {
                V o;o.world=TransformObjectToWorld(p);o.pos=TransformWorldToHClip(o.world);return o;
            }
            half4 frag(V i):SV_Target
            {
                float2 uv=GetNormalizedScreenSpaceUV(i.pos);
                float3 bottom=ComputeWorldSpacePosition(uv,SampleSceneDepth(uv),UNITY_MATRIX_I_VP);
                float d=max(0,i.world.y-bottom.y);
                float2 p=i.world.xz;
                float t=_Time.y;
                float2 wave=sin(p*float2(3,8)+sin(p.yx*3+t*.6)+t*.8)+.45*cos(19*p.yx-t+sin(p*4));
                wave+=.25*sin(p*float2(28,44)+t*1.4+wave.yx);
                half3 reflection=SAMPLE_TEXTURE2D(_Reflection,sampler_Reflection,float2(uv.x,1-uv.y)+wave*float2(.0018,.0034)).rgb;
                half3 color=lerp(half3(.09,.18,.14),half3(.012,.084,.086),smoothstep(0,1.3,d));
                half fresnel=pow(1-saturate(GetWorldSpaceNormalizeViewDir(i.world).y),4);
                half edge=smoothstep(0,.32,d);
                color=lerp(color,reflection,_HasMirror*(.24+.48*fresnel)*edge);
                half glint=pow(saturate(dot(reflect(-GetWorldSpaceNormalizeViewDir(i.world),normalize(float3(wave.x*.065,1,wave.y*.1))),normalize(float3(.36,.44,.82)))),64);
                return half4(color+.009*wave.x+glint*half3(.36,.31,.2),(1-exp(-d*3.2))*(.85+.14*fresnel));
            }
            ENDHLSL
        }
    }
}
