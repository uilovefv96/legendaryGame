Shader "WuxiaGame/WorldTerrainPBR"
{
    Properties
    {
        _RoadTex ("Road Albedo (stone_tiles_02)", 2D) = "white" {}
        _RoadNorm ("Road Normal", 2D) = "bump" {}
        _GrassTex ("Grass Albedo (forest_ground_04)", 2D) = "white" {}
        _GrassNorm ("Grass Normal", 2D) = "bump" {}
        _MudTex ("Mud Albedo (brown_mud_leaves_01)", 2D) = "white" {}
        _MudNorm ("Mud Normal", 2D) = "bump" {}
        _RockTex ("Rock Albedo (mossy_rock)", 2D) = "white" {}
        _RockNorm ("Rock Normal", 2D) = "bump" {}
        _TileRoad ("Road Tile Scale", Float) = 0.24
        _TileGrass ("Grass Tile Scale", Float) = 0.14
        _TileMud ("Mud Tile Scale", Float) = 0.18
        _TileRock ("Rock Tile Scale", Float) = 0.12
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
                float _TileRoad;
                float _TileGrass;
                float _TileMud;
                float _TileRock;
            CBUFFER_END

            TEXTURE2D(_RoadTex);  SAMPLER(sampler_RoadTex);
            TEXTURE2D(_RoadNorm); SAMPLER(sampler_RoadNorm);
            TEXTURE2D(_GrassTex); SAMPLER(sampler_GrassTex);
            TEXTURE2D(_GrassNorm); SAMPLER(sampler_GrassNorm);
            TEXTURE2D(_MudTex);   SAMPLER(sampler_MudTex);
            TEXTURE2D(_MudNorm);  SAMPLER(sampler_MudNorm);
            TEXTURE2D(_RockTex);  SAMPLER(sampler_RockTex);
            TEXTURE2D(_RockNorm); SAMPLER(sampler_RockNorm);

            float _WeatherWetness;
            float _WeatherSnowAmount;

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                half4 color : COLOR; // R=road, G=grass, B=mud, A=rock
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                half4 weights : COLOR;
                half fogFactor : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                VertexPositionInputs pos = GetVertexPositionInputs(v.positionOS.xyz);
                o.positionCS = pos.positionCS;
                o.positionWS = pos.positionWS;
                o.normalWS = half3(TransformObjectToWorldNormal(v.normalOS));
                o.weights = v.color;
                o.fogFactor = ComputeFogFactor(pos.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                half3 n = normalize(i.normalWS);
                half4 w = i.weights;
                half wSum = max(0.001h, w.r + w.g + w.b + w.a);
                w /= wSum;

                // 陡崖岩石走世界空间三平面投影，彻底消除山壁垂直拉伸
                float2 uvRoad = i.positionWS.xz * _TileRoad;
                float2 uvGrass = i.positionWS.xz * _TileGrass;
                float2 uvMud = i.positionWS.xz * _TileMud;
                float3 pRock = i.positionWS * _TileRock;
                half3 tri = pow(abs(n), 4.0h);
                tri /= max(0.001h, tri.x + tri.y + tri.z);

                half3 cRoad = SAMPLE_TEXTURE2D(_RoadTex, sampler_RoadTex, uvRoad).rgb;
                half3 cGrass = SAMPLE_TEXTURE2D(_GrassTex, sampler_GrassTex, uvGrass).rgb;
                half3 cMud = SAMPLE_TEXTURE2D(_MudTex, sampler_MudTex, uvMud).rgb;
                half3 cRock = tri.x * SAMPLE_TEXTURE2D(_RockTex, sampler_RockTex, pRock.zy).rgb
                            + tri.y * SAMPLE_TEXTURE2D(_RockTex, sampler_RockTex, pRock.xz).rgb
                            + tri.z * SAMPLE_TEXTURE2D(_RockTex, sampler_RockTex, pRock.xy).rgb;

                // 克制 7-2-1 生态微调：80% 真实 PBR 肌理，按子区自然区分冷暖
                half qxMask = smoothstep(680.0h, 760.0h, (half)i.positionWS.x) * (1.0h - smoothstep(260.0h, 340.0h, (half)i.positionWS.z));
                half northMask = smoothstep(630.0h, 760.0h, (half)i.positionWS.z) * smoothstep(210.0h, 300.0h, (half)i.positionWS.x);
                half valleyMask = smoothstep(650.0h, 730.0h, (half)i.positionWS.x) * smoothstep(300.0h, 390.0h, (half)i.positionWS.z) * (1.0h - smoothstep(700.0h, 780.0h, (half)i.positionWS.z));

                // 青石官道叠加极轻石缝微肌理
                float2 paver = i.positionWS.xz * float2(0.85, 1.45);
                paver.x += floor(paver.y) * 0.5;
                float2 seam = abs(frac(paver) - 0.5);
                half joint = smoothstep(0.455, 0.50, max(seam.x, seam.y));
                cRoad *= half3(0.92h, 0.90h, 0.84h) * (1.0h - 0.24h * joint);

                half3 grassTint = lerp(half3(0.82h, 0.88h, 0.68h), half3(0.62h, 0.82h, 0.70h), qxMask);
                grassTint = lerp(grassTint, half3(0.58h, 0.74h, 0.54h), valleyMask);
                grassTint = lerp(grassTint, half3(0.56h, 0.53h, 0.48h), northMask * 0.65h);
                cGrass *= grassTint;
                cMud *= half3(0.76h, 0.72h, 0.62h);
                cRock *= lerp(half3(0.76h, 0.78h, 0.76h), half3(0.48h, 0.49h, 0.54h), northMask * 0.75h);

                half3 albedo = w.r * cRoad + w.g * cGrass + w.b * cMud + w.a * cRock;

                half3 nRoad = UnpackNormal(SAMPLE_TEXTURE2D(_RoadNorm, sampler_RoadNorm, uvRoad));
                half3 nGrass = UnpackNormal(SAMPLE_TEXTURE2D(_GrassNorm, sampler_GrassNorm, uvGrass));
                half3 nMud = UnpackNormal(SAMPLE_TEXTURE2D(_MudNorm, sampler_MudNorm, uvMud));
                float2 rockNormUv = tri.x > tri.z ? pRock.zy : (tri.y > tri.z ? pRock.xz : pRock.xy);
                half3 nRock = UnpackNormal(SAMPLE_TEXTURE2D(_RockNorm, sampler_RockNorm, rockNormUv));
                half2 detail = w.r * nRoad.xy + w.g * nGrass.xy + w.b * nMud.xy + w.a * nRock.xy;
                n = normalize(n + half3(detail.x, 0.0h, detail.y) * 0.48h);

                half wet = max((half)_WeatherWetness, (1.0h - smoothstep(0.05h, 1.35h, (half)i.positionWS.y)) * (1.0h - w.a * 0.5h));
                half snow = smoothstep(0.55h, 0.82h, n.y) * step(0.1h, (half)i.positionWS.y) * (half)_WeatherSnowAmount;
                albedo = lerp(albedo * (1.0h - 0.28h * wet), half3(0.74h, 0.82h, 0.88h), snow);

                InputData d = (InputData)0;
                d.positionWS = i.positionWS;
                d.normalWS = n;
                d.viewDirectionWS = GetWorldSpaceNormalizeViewDir(i.positionWS);
                d.shadowCoord = TransformWorldToShadowCoord(i.positionWS);
                d.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.positionCS);
                d.bakedGI = SampleSH(n) + half3(0.09h, 0.11h, 0.13h);
                d.shadowMask = 1;

                SurfaceData s = (SurfaceData)0;
                s.albedo = albedo;
                s.smoothness = lerp(lerp(0.16h + w.r * 0.10h, 0.88h, wet), 0.28h, snow);
                s.occlusion = 1;
                s.alpha = 1;

                half3 color = UniversalFragmentPBR(d, s).rgb;

                // 20% 克制东方水墨远景大气透视（> 260 m 柔化融入 InkSky 三环远山）
                half dist = length(_WorldSpaceCameraPos - i.positionWS);
                half inkMist = smoothstep(260.0h, 1400.0h, dist);
                half lowFade = 1.0h - smoothstep(0.0h, 120.0h, (half)i.positionWS.y);
                half3 mistTint = half3(0.30h, 0.37h, 0.42h);
                color = lerp(color, mistTint, inkMist * lerp(0.18h, 0.48h, lowFade));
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
