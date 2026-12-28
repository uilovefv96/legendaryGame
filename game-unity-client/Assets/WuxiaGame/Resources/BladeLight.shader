Shader "Linchuan/BladeLight"
{
    Properties { _Tint("Tint",Color)=(1,1,1,1) }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderPipeline"="UniversalPipeline" }
        Pass
        {
            Blend SrcAlpha One
            Cull Off ZWrite Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            half4 _Tint;
            struct Pixel {float4 p:SV_POSITION; float2 uv:TEXCOORD0; half4 c:COLOR;};
            Pixel vert(float4 p:POSITION,float2 uv:TEXCOORD0,half4 c:COLOR)
            {
                Pixel o; o.p=TransformObjectToHClip(p.xyz); o.c=c; o.uv=uv; return o;
            }
            half4 frag(Pixel i):SV_Target
            {
                float v=saturate(1-abs(i.uv.y*2-1));
                return half4(min(2.5,_Tint.rgb*(.32+v*v*.58)),saturate(i.c.a)*v*.72);
            }
            ENDHLSL
        }
    }
}
