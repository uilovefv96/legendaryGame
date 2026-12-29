Shader "WuxiaGame/WorldM1KGreybox"
{
    Properties
    {
        _BaseColor ("Base Tint", Color) = (1, 1, 1, 1)
        _GridStrength ("Grid Strength", Range(0, 0.5)) = 0.14
        _GridScale ("Minor Grid Meters", Float) = 25.0
        _ChunkScale ("Chunk Grid Meters", Float) = 250.0
        _Smoothness ("Smoothness", Range(0, 1)) = 0.18
        _Emissive ("Emissive Boost", Range(0, 2)) = 0.0
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" "Queue"="Geometry" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode"="UniversalForward" }
            Cull Back
            ZWrite On

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half _GridStrength;
                float _GridScale;
                float _ChunkScale;
                half _Smoothness;
                half _Emissive;
            CBUFFER_END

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
                VertexNormalInputs norm = GetVertexNormalInputs(v.normalOS);
                o.positionCS = pos.positionCS;
                o.positionWS = pos.positionWS;
                o.normalWS = half3(norm.normalWS);
                o.color = v.color * _BaseColor;
                o.fogFactor = ComputeFogFactor(pos.positionCS.z);
                return o;
            }

            half GridLine(float2 coord, float stepSize, float width)
            {
                float2 g = abs(frac(coord / stepSize - 0.5) - 0.5) / max(fwidth(coord / stepSize), 1e-4);
                float lineDist = min(g.x, g.y);
                return 1.0h - saturate(lineDist / width);
            }

            half4 Frag(Varyings i) : SV_Target
            {
                half3 n = normalize(i.normalWS);
                // 顶点色按 sRGB 语义录入，转至 Linear 保持新国风灰盒厚重明暗对比，避免 ACES 过曝发白。
                half3 albedo = pow(max(i.color.rgb, 0.001h), 2.1h);

                // 世界尺度格网仅叠加在近水平地表与屋顶，帮助 Gate 3 肉眼直观读尺。
                half upMask = saturate((n.y - 0.55h) * 2.5h);
                if (_GridStrength > 0.001h && upMask > 0.01h)
                {
                    half minorLine = GridLine(i.positionWS.xz, _GridScale, 1.15);
                    half chunkLine = GridLine(i.positionWS.xz, _ChunkScale, 2.4);
                    albedo = lerp(albedo, albedo * 0.68h, minorLine * _GridStrength * upMask);
                    albedo = lerp(albedo, half3(0.85h, 0.58h, 0.14h), chunkLine * _GridStrength * 2.2h * upMask);
                }

                float4 shadowCoord = TransformWorldToShadowCoord(i.positionWS);
                Light mainLight = GetMainLight(shadowCoord);
                half ndl = saturate(dot(n, mainLight.direction));
                half shadow = mainLight.shadowAttenuation;

                // 克制半球环境光：保留清晰山体明暗面与建筑立面投影层次。
                half hemi = n.y * 0.5h + 0.5h;
                half3 ambient = lerp(half3(0.11h, 0.13h, 0.16h), half3(0.28h, 0.34h, 0.40h), hemi);

                half3 viewDir = normalize(GetWorldSpaceViewDir(i.positionWS));
                half3 halfVec = normalize(mainLight.direction + viewDir);
                half spec = pow(saturate(dot(n, halfVec)), 32.0h) * _Smoothness * ndl * shadow;

                half3 litColor = albedo * (ambient + mainLight.color * (ndl * shadow * 0.78h)) + mainLight.color * spec * 0.25h;
                litColor += albedo * _Emissive;

                // 克制远景青灰大气透视（Linear 空间低亮度雾色，避免洗白近中景）
                half dist = length(_WorldSpaceCameraPos - i.positionWS);
                half distFog = saturate((dist - 280.0h) / 1450.0h);
                half heightFade = saturate(1.0h - (i.positionWS.y + 5.0h) / 150.0h);
                half3 mistColor = half3(0.32h, 0.39h, 0.44h);
                litColor = lerp(litColor, mistColor, distFog * lerp(0.14h, 0.38h, heightFade));
                litColor = MixFog(litColor, i.fogFactor);

                return half4(litColor, 1.0h);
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
            #pragma target 3.0
            #pragma vertex ShadowVert
            #pragma fragment ShadowFrag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/CommonMaterial.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"

            float3 _LightDirection;

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
            };

            Varyings ShadowVert(Attributes v)
            {
                Varyings o;
                float3 posWS = TransformObjectToWorld(v.positionOS.xyz);
                float3 normWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = ApplyShadowClamping(TransformWorldToHClip(ApplyShadowBias(posWS, normWS, _LightDirection)));
                return o;
            }

            half4 ShadowFrag(Varyings i) : SV_Target
            {
                return 0;
            }
            ENDHLSL
        }
    }
}
