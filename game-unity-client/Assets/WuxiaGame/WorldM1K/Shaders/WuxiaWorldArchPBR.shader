Shader "WuxiaGame/WorldArchPBR"
{
    Properties
    {
        _BaseMap ("Albedo", 2D) = "white" {}
        _BumpMap ("Normal", 2D) = "bump" {}
        _RoughMap ("Roughness", 2D) = "white" {}
        _TileScale ("Triplanar Scale", Float) = 0.28
        _BaseTint ("Base Tint", Color) = (1, 1, 1, 1)
        _EmissiveStrength ("Emissive Strength", Range(0, 4)) = 0
        _SmoothnessBoost ("Smoothness Boost", Range(0, 1)) = 0.12
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" "Queue"="Geometry" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode"="UniversalForward" }
            Cull Back
            ZWrite On

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_HIGH
            #pragma multi_compile _ _ADDITIONAL_LIGHTS
            #pragma multi_compile _ _FORWARD_PLUS
            #pragma multi_compile_fragment _ _SCREEN_SPACE_OCCLUSION
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float _TileScale;
                half4 _BaseTint;
                half _EmissiveStrength;
                half _SmoothnessBoost;
            CBUFFER_END

            TEXTURE2D(_BaseMap);  SAMPLER(sampler_BaseMap);
            TEXTURE2D(_BumpMap);  SAMPLER(sampler_BumpMap);
            TEXTURE2D(_RoughMap); SAMPLER(sampler_RoughMap);

            float _WeatherWetness;
            float _WeatherSnowAmount;

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                half4 color : COLOR;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                half4 color : COLOR;
                half fogFactor : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                VertexPositionInputs pos = GetVertexPositionInputs(v.positionOS.xyz);
                o.positionCS = pos.positionCS;
                o.positionWS = pos.positionWS;
                o.normalWS = half3(TransformObjectToWorldNormal(v.normalOS));
                o.color = v.color;
                o.fogFactor = ComputeFogFactor(pos.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                half3 n = normalize(i.normalWS);
                half3 axis = abs(n);
                float2 uv = (axis.y > 0.52h ? i.positionWS.xz : (axis.x > axis.z ? i.positionWS.zy : i.positionWS.xy)) * _TileScale;

                half3 tex = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, uv).rgb;
                half rough = SAMPLE_TEXTURE2D(_RoughMap, sampler_RoughMap, uv).r;
                half3 detail = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, uv));

                // 顶点色按 sRGB 语义录入，乘 PBR 贴图保留石木真实肌理层次
                half3 tintLinear = pow(max(i.color.rgb * _BaseTint.rgb, 0.001h), 2.0h);
                half3 albedo = tintLinear * lerp(0.55h, 1.38h, saturate(tex * 1.45h));

                half up = smoothstep(0.52h, 0.80h, n.y);
                half wet = (half)_WeatherWetness * lerp(0.28h, 1.0h, up);
                half snow = up * (half)_WeatherSnowAmount;
                albedo = lerp(albedo * (1.0h - wet * 0.28h), half3(0.75h, 0.83h, 0.89h), snow);

                n = normalize(n + half3(detail.x, 0.0h, detail.y) * 0.34h);

                InputData d = (InputData)0;
                d.positionWS = i.positionWS;
                d.normalWS = n;
                d.viewDirectionWS = GetWorldSpaceNormalizeViewDir(i.positionWS);
                d.shadowCoord = TransformWorldToShadowCoord(i.positionWS);
                d.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.positionCS);
                d.bakedGI = SampleSH(n) + half3(0.08h, 0.10h, 0.13h);
                d.shadowMask = 1;

                SurfaceData s = (SurfaceData)0;
                s.albedo = albedo;
                s.smoothness = lerp(lerp(saturate(0.28h - 0.15h * rough + _SmoothnessBoost), 0.92h, wet), 0.28h, snow);
                s.emission = tintLinear * _EmissiveStrength;
                s.occlusion = 1;
                s.alpha = 1;

                half3 color = UniversalFragmentPBR(d, s).rgb;

                half dist = length(_WorldSpaceCameraPos - i.positionWS);
                half inkMist = smoothstep(280.0h, 1450.0h, dist);
                color = lerp(color, half3(0.30h, 0.37h, 0.42h), inkMist * 0.26h);
                color = MixFog(color, i.fogFactor);
                return half4(color, 1.0h);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode"="ShadowCaster" }
            ZWrite On
            ZTest LEqual
            ColorMask 0
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex ShadowVert
            #pragma fragment ShadowFrag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/CommonMaterial.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;
            struct A { float4 p : POSITION; float3 n : NORMAL; };
            struct V { float4 p : SV_POSITION; };
            V ShadowVert(A v)
            {
                V o;
                float3 ws = TransformObjectToWorld(v.p.xyz);
                float3 nw = TransformObjectToWorldNormal(v.n);
                o.p = ApplyShadowClamping(TransformWorldToHClip(ApplyShadowBias(ws, nw, _LightDirection)));
                return o;
            }
            half4 ShadowFrag(V i) : SV_Target { return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode"="DepthOnly" }
            ZWrite On
            ColorMask 0
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex DepthVert
            #pragma fragment DepthFrag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            struct A { float4 p : POSITION; };
            struct V { float4 p : SV_POSITION; };
            V DepthVert(A v) { V o; o.p = TransformObjectToHClip(v.p.xyz); return o; }
            half4 DepthFrag(V i) : SV_Target { return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthNormals"
            Tags { "LightMode"="DepthNormals" }
            ZWrite On
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex DNVert
            #pragma fragment DNFrag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            struct A { float4 p : POSITION; float3 n : NORMAL; };
            struct V { float4 p : SV_POSITION; half3 n : TEXCOORD0; };
            V DNVert(A v)
            {
                V o;
                o.p = TransformObjectToHClip(v.p.xyz);
                o.n = half3(TransformObjectToWorldNormal(v.n));
                return o;
            }
            half4 DNFrag(V i) : SV_Target { return half4(normalize(i.n), 0); }
            ENDHLSL
        }
    }
}
