Shader "Linchuan/Silk"
{
    Properties
    {
        _HitFlash("受击",Float)=0
        _Robe("主袍",Color)=(1,1,1,0)
        _Edge("滚边",Color)=(1,1,1,0)
        _Motif("暗纹",Color)=(1,1,1,0)
        [MainTexture] _BaseMap("Albedo", 2D) = "white" {}
        [Normal] _BumpMap("Weave", 2D) = "bump" {}
        _MetallicGlossMap("Metallic", 2D) = "black" {}
    }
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
            #pragma multi_compile _ _ADDITIONAL_LIGHTS
            #pragma multi_compile _ _FORWARD_PLUS
            #pragma multi_compile_fragment _ _SCREEN_SPACE_OCCLUSION
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            TEXTURE2D(_BumpMap); SAMPLER(sampler_BumpMap);
            TEXTURE2D(_MetallicGlossMap); SAMPLER(sampler_MetallicGlossMap);
            float _InkStyle;
            CBUFFER_START(UnityPerMaterial)
            half4 _Robe,_Edge,_Motif;
            float _HitFlash;
            CBUFFER_END
            struct Input { float4 p:POSITION; float3 n:NORMAL; float4 t:TANGENT; float2 uv:TEXCOORD0; };
            struct Pixel
            {
                float4 clip:SV_POSITION;
                float3 world:TEXCOORD0;
                half3 normal:TEXCOORD1;
                half4 tangent:TEXCOORD2;
                float2 uv:TEXCOORD3;
            };
            Pixel Vert(Input v)
            {
                Pixel o;
                o.world = TransformObjectToWorld(v.p.xyz);
                o.clip = TransformWorldToHClip(o.world);
                o.normal = TransformObjectToWorldNormal(v.n);
                o.tangent = half4(TransformObjectToWorldDir(v.t.xyz), v.t.w * GetOddNegativeScale());
                o.uv = v.uv;
                return o;
            }
            half4 Frag(Pixel i):SV_Target
            {
                float proximity = smoothstep(.32,.85,distance(_WorldSpaceCameraPos,i.world));
                clip(proximity - frac(dot(floor(i.clip.xy),float2(.75488,.56984))) - .00001);
                half3 base = SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,i.uv).rgb;
                half3 n = normalize(i.normal);
                half3 v = GetWorldSpaceNormalizeViewDir(i.world);
                half edge = 1-saturate(dot(n,v));
                half skin = smoothstep(.025,.13,base.r-base.b) * smoothstep(.22,.5,base.g);
                // 保留明度、皮肤、头发和金属刺绣；用原织物色差和明暗分区。
                if (_Robe.a>0)
                {
                    half l=dot(base,half3(.26,.62,.12));
                    half chroma=max(base.r,max(base.g,base.b))-min(base.r,min(base.g,base.b));
                    half trim=smoothstep(.09,.27,chroma)+.52*(1-smoothstep(.05,.15,l));
                    half pattern=(1-smoothstep(.17,.46,l))*(1-saturate(trim));
                    half3 dye=lerp(lerp(_Robe.rgb,_Motif.rgb,pattern),_Edge.rgb,saturate(trim));
                    half cloth=smoothstep(.012,.065,l)*(1-skin)*(1-SAMPLE_TEXTURE2D(_MetallicGlossMap,sampler_MetallicGlossMap,i.uv).r);
                    base=lerp(base,dye*(.13+1.2*l),cloth*_Robe.a);
                }
                Light key = GetMainLight(TransformWorldToShadowCoord(i.world));
                half d = saturate(dot(n,key.direction)*.5+.5);
                half3 col;
                if (_InkStyle > 1.5)
                {
                    // 两条柔边阈值分出三阶亮暗；肤色保护不抹掉五官纹理。
                    half ramp = .36 + .37*smoothstep(.35,.44,d) + .44*smoothstep(.68,.76,d);
                    half3 tint = lerp(half3(.50,.52,.91),half3(1.12,.99,.82),saturate(ramp));
                    col = base * lerp(tint*ramp,half3(1.17,1.02,.99),skin);
                    col *= 1-.68*smoothstep(.55,.86,edge);
                }
                else if (_InkStyle > .5)
                {
                    half3 detail = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap,sampler_BumpMap,i.uv));
                    half3 bitangent = cross(n,i.tangent.xyz)*i.tangent.w;
                    n = normalize(n*detail.z + i.tangent.xyz*detail.x + bitangent*detail.y);
                    half4 mask = SAMPLE_TEXTURE2D(_MetallicGlossMap,sampler_MetallicGlossMap,i.uv);
                    SurfaceData s = (SurfaceData)0;
                    s.albedo = base;
                    s.metallic = mask.r;
                    s.smoothness = .72*mask.a;
                    s.occlusion = s.alpha = 1;
                    InputData p = (InputData)0;
                    p.positionWS = i.world;
                    p.normalWS = n;
                    p.viewDirectionWS = v;
                    p.shadowCoord = TransformWorldToShadowCoord(i.world);
                    p.bakedGI = SampleSH(n) + half3(.15,.18,.23);
                    p.shadowMask = 1;
                    p.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.clip);
                    col = UniversalFragmentPBR(p,s).rgb + base*(skin*.18+.12);
                }
                else
                {
                    col = base*(half3(.38,.55,.63)+key.color*d*.36+skin*half3(.28,.12,.08));
                    col += half3(.23,.57,.72)*pow(edge,3)*(.35+d);
                }
                // 让丝绸自行合成屏幕空间遮蔽，避免衣褶被全屏后乘压成黑斑。
                if (_InkStyle < .5 || _InkStyle > 1.5)
                {
                    half ao = GetScreenSpaceAmbientOcclusion(GetNormalizedScreenSpaceUV(i.clip)).indirectAmbientOcclusion;
                    col *= max(.65h,ao);
                }
                return half4(col+_HitFlash*(.12+edge*edge*2),1);
            }
            ENDHLSL
        }
        UsePass "Universal Render Pipeline/Lit/ShadowCaster"
        UsePass "Universal Render Pipeline/Lit/DepthOnly"
        UsePass "Universal Render Pipeline/Lit/DepthNormals"
    }
}
