Shader "Qingxi45/ValleyMist"
{
    Properties { _Tint("山岚",Color)=(.72549,.77647,.80784,1) }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent+300" }
        Pass
        {
            Name "ValleyMist"
            ZWrite Off ZTest Always Cull Off Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 4.5
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            CBUFFER_START(UnityPerMaterial)
                half4 _Tint;
            CBUFFER_END
            float4 vert(float3 p:POSITION):SV_POSITION { return float4(p.xy*2,0,1); }
            half4 frag(float4 pos:SV_POSITION):SV_Target
            {
                float2 uv=GetNormalizedScreenSpaceUV(pos);
                float depth=SampleSceneDepth(uv);
                float3 nearWS=GetCameraPositionWS();
                float3 ray=ComputeWorldSpacePosition(uv,depth,UNITY_MATRIX_I_VP)-nearWS;
                float dist=length(ray);
                // 从 35 米开始沿视线积分指数高度密度，朝下看时以溪面为边界。
                float lengthWS=max(dist-35,0);
                float3 dir=ray/max(dist,.001);
                if(dir.y<-.001)lengthWS=min(lengthWS,max(0,(-1.2-nearWS.y)/dir.y-35));
                float h=(nearWS.y+35*dir.y)*.045;
                float dh=lengthWS*dir.y*.045;
                float integral=abs(dh)<.001?1:(1-exp(-dh))/dh;
                float trans=exp(-.036*lengthWS*exp(-h)*integral-.009*lengthWS);
                half glow=pow(saturate(dot(dir,normalize(float3(.42,.46,.89)))),16);
                return half4(_Tint.rgb+glow*half3(.23,.16,.065),saturate(1-trans));
            }
            ENDHLSL
        }
    }
}
