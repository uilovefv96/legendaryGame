Shader "Qingxi45/WetBank"
{
    Properties {
        _BaseMap("卵石",2D)="white"{}
        _BumpMap("法线",2D)="bump"{}
        _Moss("苔藓",2D)="white"{}
        _Cull("剔除",Float)=2
        _BaseColor("基色",Color)=(1,1,1,1)
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        Pass
        {
            Tags {"LightMode"="UniversalForward"}
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            TEXTURE2D(_BaseMap);SAMPLER(sampler_BaseMap);
            TEXTURE2D(_Moss);SAMPLER(sampler_Moss);
            TEXTURE2D(_BumpMap);SAMPLER(sampler_BumpMap);
            struct V {float4 pos:SV_POSITION;float3 world:TEXCOORD0;float3 n:TEXCOORD1;};
            V vert(float3 p:POSITION,float3 n:NORMAL)
            {
                V o;o.world=TransformObjectToWorld(p);o.pos=TransformWorldToHClip(o.world);o.n=TransformObjectToWorldNormal(n);return o;
            }
            half4 frag(V i):SV_Target
            {
                float2 uv=i.world.xz*.41;
                half3 moss=SAMPLE_TEXTURE2D(_Moss,sampler_Moss,uv*.36).rgb;
                half3 rock=SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,uv).rgb;
                float waterline=i.world.y+1.2+.13*sin(i.world.x*3.2)+.22*(rock.g-.2);
                half wet=1-smoothstep(.08,.88,waterline);
                half cover=smoothstep(.055,.29,moss.g+sin(uv.x)*.07+sin(uv.y*.48)*.11);
                half3 base=lerp(rock*.38,moss*.32,cover*.7)*lerp(1,.30,wet);
                half3 detail=UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap,sampler_BumpMap,uv));
                half3 n=normalize(i.n+half3(detail.x,0,detail.y)*.67);
                Light sun=GetMainLight(TransformWorldToShadowCoord(i.world));
                half3 view=GetWorldSpaceNormalizeViewDir(i.world);
                half glint=pow(saturate(dot(normalize(sun.direction+view),n)),lerp(9,72,wet));
                half3 rgb=base*(max(SampleSH(n),.13)+sun.color*saturate(dot(n,sun.direction))*sun.shadowAttenuation);
                return half4(rgb+wet*(glint*.39+.058*pow(1-saturate(dot(view,n)),4)),1);
            }
            ENDHLSL
        }
        UsePass "Universal Render Pipeline/Lit/DepthOnly"
        UsePass "Universal Render Pipeline/Lit/DepthNormals"
    }
}
