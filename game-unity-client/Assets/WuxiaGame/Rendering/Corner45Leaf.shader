Shader "Qingxi45/BambooLeaf"
{
    Properties {
        _BaseMap("叶色及遮罩",2D)="white"{}
        _BaseColor("叶色",Color)=(1,1,1,1)
        _Cull("双面",Float)=0
        _Cutoff("叶缘",Range(0,1))=.39
        _AlphaClip("裁切",Float)=1
    }
    SubShader
    {
        Tags {"RenderPipeline"="UniversalPipeline" "Queue"="AlphaTest" "RenderType"="TransparentCutout"}
        Cull Off
        Pass
        {
            Tags {"LightMode"="UniversalForward"}
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            TEXTURE2D(_BaseMap);SAMPLER(sampler_BaseMap);
            struct V {float4 pos:SV_POSITION; float3 world:TEXCOORD0;float2 uv:TEXCOORD1;float3 normal:TEXCOORD2;};
            V vert(float3 p:POSITION,float2 uv:TEXCOORD0,float3 n:NORMAL)
            {
                V o;o.world=TransformObjectToWorld(p);o.pos=TransformWorldToHClip(o.world);
                o.uv=uv;o.normal=TransformObjectToWorldNormal(n);return o;
            }
            half4 frag(V i, FRONT_FACE_TYPE face:FRONT_FACE_SEMANTIC):SV_Target
            {
                half4 leaf=SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,i.uv);clip(leaf.a-.39);
                half3 n=SafeNormalize(i.normal)*IS_FRONT_VFACE(face,1,-1);
                Light key=GetMainLight(TransformWorldToShadowCoord(i.world));
                half sun=dot(n,key.direction);
                half rim=pow(saturate(dot(-GetWorldSpaceNormalizeViewDir(i.world),key.direction)),4);
                half3 indirect=max(SampleSH(n),half3(.18,.23,.21));
                half3 light=indirect+key.color*(.42+.58*key.shadowAttenuation)*(.54*saturate(sun)+.72*saturate(-sun)+.28*rim);
                return half4(lerp(leaf.rgb,leaf.ggg,.32)*half3(.29,.33,.28)*light+half3(.023,.048,.016)*rim,1);
            }
            ENDHLSL
        }
        UsePass "Universal Render Pipeline/Lit/ShadowCaster"
        UsePass "Universal Render Pipeline/Lit/DepthOnly"
        UsePass "Universal Render Pipeline/Lit/DepthNormals"
    }
}
