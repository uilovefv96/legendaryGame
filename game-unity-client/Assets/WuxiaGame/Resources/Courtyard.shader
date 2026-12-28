Shader "Linchuan/Courtyard"
{
    Properties { [MainTexture] _BaseMap("Street",2D)="white" {} }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        Pass
        {
            Tags { "LightMode"="UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_HIGH
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            float _InkStyle, _Wet, _Veil;
            float4 _LanternLeft, _LanternRight;
            float3 _MistColor;
            struct V { float4 clip:SV_POSITION; float3 world:TEXCOORD0; float2 uv:TEXCOORD1; };
            V Vert(float4 p:POSITION,float2 uv:TEXCOORD0)
            {
                V o;
                o.world=TransformObjectToWorld(p.xyz);
                o.clip=TransformWorldToHClip(o.world);
                o.uv=uv;
                return o;
            }
            // 灯镜像沿视线投到湿石平面，纵向扰动模拟积水破碎高光。
            half Glow(float3 world,float4 lamp,float3 eye,float noise)
            {
                float2 diff=world.xz-lamp.xz;
                float2 toMirror=diff-eye.xz*lamp.y/max(.46,eye.y);
                toMirror += noise*.09;
                float2 across = float2(eye.z,-eye.x);
                float2 uv=float2(dot(toMirror,across)*4,dot(toMirror,eye.xz)*.54);
                return lamp.w*(.45/(1+dot(diff,diff)) + _Wet*(.42+noise*.27)/(1+dot(uv,uv)));
            }
            half4 Frag(V i):SV_Target
            {
                half3 stone=SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,i.uv).rgb;
                half l=dot(stone,half3(.21,.72,.07));
                float3 eye=GetWorldSpaceNormalizeViewDir(i.world);
                Light sun=GetMainLight(TransformWorldToShadowCoord(i.world));
                half3 c;
                if(_InkStyle < .5)
                    c=lerp(l.xxx,stone,.48)*half3(.65,.95,1.1)+half3(.018,.04,.05);
                else if(_InkStyle < 1.5)
                {
                    c=stone*half3(.79,.64,.56)*(.72+.76*l)+half3(.009,.012,.017);
                    float x=i.uv.x*38+i.uv.y*14;
                    c+=half3(.17,.09,.036)*pow(saturate(.5+.5*sin(x)),7)*smoothstep(.36,.8,i.uv.y);
                }
                else
                {
                    half band=.55+.38*smoothstep(.09,.13,l)+.26*smoothstep(.32,.38,l);
                    c=stone*half3(1.36,1.06,.78)*band+half3(.048,.022,.044);
                    c*=1-saturate(fwidth(l)*2)*.38;
                }
                half ripple=sin(i.uv.y*1450+8*sin(i.uv.x*125)+_Time.y*5)*sin(i.uv.x*56+i.uv.y*710);
                half wet=_Wet*smoothstep(.06,.38,l);
                c=c*(1-.37*_Wet)+wet*half3(.12,.18,.23)*(.65+.35*ripple);
                c*=lerp(.46,1,sun.shadowAttenuation);
                c+=half3(1,.32,.062)*(Glow(i.world,_LanternLeft,eye,ripple)+Glow(i.world,_LanternRight,eye,ripple));
                float depth=-TransformWorldToView(i.world).z;
                return half4(lerp(c,_MistColor,saturate((depth-17)*_Veil)),1);
            }
            ENDHLSL
        }
        UsePass "Universal Render Pipeline/Lit/DepthOnly"
        UsePass "Universal Render Pipeline/Lit/DepthNormals"
    }
}
