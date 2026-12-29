Shader "Linchuan/Silk"
{
    Properties
    {
        _HitFlash("受击",Float)=0
        _Robe("主袍",Color)=(1,1,1,0)
        _Edge("滚边",Color)=(1,1,1,0)
        _Motif("暗纹",Color)=(1,1,1,0)
        [MainTexture] _BaseMap("Albedo", 2D) = "white" {}
        [Normal] _BumpMap("法线", 2D) = "bump" {}
        _MetallicGlossMap("Metallic", 2D) = "black" {}
        [HideInInspector] _SmoothnessInGreen("双通道金属度贴图",Float)=0
        _RegionMask("皮肤 发 眼 锦缎",2D)="black" {}
        _HasRegionMask("启用分区",Float)=0
        [Normal] _WeaveDetailMap("织纹",2D)="bump" {}
        _SkinWrap("漫散射包裹",Float)=.42
        _SkinSSSStrength("皮下散射",Float)=.38
        _SkinScatterColor("血色",Color)=(.851,.408,.275,1)
        _SkinRimColor("透光",Color)=(1,.886,.769,1)
        _EyeCatchlightIntensity("角膜",Float)=1.35
        _IrisBasisL("左眼 UV 基向量",Vector)=(1,0,0,1)
        _IrisBasisR("右眼 UV 基向量",Vector)=(1,0,0,1)
        _IrisCenters("双眼 UV 中心",Vector)=(0,0,0,0)
        _EyeSkyReflect("眼部天光",Float)=.28
        _HairShift1("冷环偏移",Float)=-.12
        _HairShift2("暖环偏移",Float)=.18
        _HairExp1("冷环锐度",Float)=84
        _HairExp2("暖环锐度",Float)=32
        _HairJitter("丝缕扰动",Float)=.22
        _WeaveTiling("织纹密度",Float)=10
        _WeaveStrength("织纹强度",Float)=.35
        _SilkSheenStrength("柔光",Float)=.32
        _SilkCoatStrength("锦缎涂层",Float)=.24
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        CBUFFER_START(UnityPerMaterial)
        float4 _IrisBasisL,_IrisBasisR,_IrisCenters,_Robe,_Edge,_Motif,_SkinScatterColor,_SkinRimColor;
        float _HitFlash,_HasRegionMask,_SkinWrap,_SkinSSSStrength;
        float _EyeCatchlightIntensity,_EyeSkyReflect,_HairShift1,_HairShift2;
        float _HairExp1,_HairExp2,_HairJitter,_WeaveTiling;
        float _WeaveStrength,_SilkSheenStrength,_SilkCoatStrength;
        float _SmoothnessInGreen;
        CBUFFER_END
        struct Input { float4 p:POSITION; float3 n:NORMAL; float4 t:TANGENT; float2 uv:TEXCOORD0; };
        ENDHLSL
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
            #if !defined(SHADER_API_GLES3) && !defined(SHADER_API_GLCORE) && !defined(SHADER_API_WEBGPU)
                #define SILK_FLAGSHIP
                #define _CLEARCOAT
            #endif
            // 禁用 URP 内置无下限的重复遮蔽，最终按分区单次合成。
            #if defined(_SCREEN_SPACE_OCCLUSION)
                #define SILK_AO
                #undef _SCREEN_SPACE_OCCLUSION
            #endif
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            TEXTURE2D(_BumpMap); SAMPLER(sampler_BumpMap);
            TEXTURE2D(_MetallicGlossMap); SAMPLER(sampler_MetallicGlossMap);
            TEXTURE2D(_RegionMask); SAMPLER(sampler_RegionMask);
            TEXTURE2D(_WeaveDetailMap); SAMPLER(sampler_WeaveDetailMap);
            float _InkStyle;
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

                half4 mask=SAMPLE_TEXTURE2D(_MetallicGlossMap,sampler_MetallicGlossMap,i.uv);
                half4 region=SAMPLE_TEXTURE2D(_RegionMask,sampler_RegionMask,i.uv);
                half warm=smoothstep(.025,.13,base.r-base.b)*smoothstep(.22,.5,base.g);
                region=lerp(half4(warm,0,0,1-warm),region,_HasRegionMask);
                half eye=smoothstep(.24,.87,region.b);
                half skin=saturate(region.r*1.28)*(1-eye);
                half silk=region.a*(1-mask.r);
                if (_Robe.a>0)
                {
                    half l=dot(base,half3(.26,.62,.12));
                    half chroma=max(base.r,max(base.g,base.b))-min(base.r,min(base.g,base.b));
                    half trim=smoothstep(.09,.27,chroma)+.52*(1-smoothstep(.05,.15,l));
                    half pattern=(1-smoothstep(.17,.46,l))*(1-saturate(trim));
                    half3 dye=lerp(lerp(_Robe.rgb,_Motif.rgb,pattern),_Edge.rgb,saturate(trim));
                    half cloth=smoothstep(.012,.065,l)*silk;
                    base=lerp(base,dye*(.13+1.2*l),cloth*_Robe.a);
                }

                half3 detail=UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap,sampler_BumpMap,i.uv));
                #ifdef SILK_FLAGSHIP
                    half3 weave=UnpackNormal(SAMPLE_TEXTURE2D(_WeaveDetailMap,sampler_WeaveDetailMap,i.uv*_WeaveTiling));
                    half3 t=detail+half3(0,0,1);
                    half3 u=lerp(half3(0,0,1),weave*half3(-1,-1,1),silk*_WeaveStrength);
                    detail=t*dot(t,u)/max(t.z,.001)-u;
                #endif
                half3 b=cross(n,i.tangent.xyz)*i.tangent.w;
                n=normalize(n*detail.z+i.tangent.xyz*detail.x+b*detail.y);
                half edge=1-saturate(dot(n,v));
                InputData p=(InputData)0;
                p.positionWS=i.world;
                p.normalWS=n;
                p.viewDirectionWS=v;
                p.shadowCoord=TransformWorldToShadowCoord(i.world);
                p.bakedGI=SampleSH(n)+half3(.08,.09,.11);
                p.shadowMask=1;
                p.normalizedScreenSpaceUV=GetNormalizedScreenSpaceUV(i.clip);
                SurfaceData s=(SurfaceData)0;
                s.albedo=base*lerp(.78,.68,skin);
                s.metallic=mask.r;
                s.smoothness=lerp(.72*(_SmoothnessInGreen>0?mask.g:mask.a),.38,skin);
                s.occlusion=s.alpha=1;
                #ifdef SILK_FLAGSHIP
                    s.clearCoatMask=_SilkCoatStrength*saturate(silk+mask.r);
                    s.clearCoatSmoothness=.58;
                #endif
                half3 col=UniversalFragmentPBR(p,s).rgb;
                Light key=GetMainLight(p.shadowCoord);
                half3 h=SafeNormalize(key.direction+v);
                half nl=dot(n,key.direction), nh=saturate(dot(n,h));
                half3 lit=key.color*key.shadowAttenuation;
                half wrap=saturate((nl+_SkinWrap)/(1+_SkinWrap));
                half lobes=.054*pow(nh,21);
                #ifdef SILK_FLAGSHIP
                    lobes+=.095*pow(nh,87);
                #endif
                col+=skin*(base*half3(.12,.102,.091)+lit*lobes*wrap);
                col+=region.r*_SkinSSSStrength*(_SkinScatterColor.rgb*(wrap-saturate(nl))
                    +_SkinRimColor.rgb*edge*edge*saturate(-nl)*.52);
                // 单网格双眼可分属相距很远的 UV 岛；用各自虹膜中心限制反射范围。
                float2 left=(i.uv-_IrisCenters.xy)*1024;
                float2 right=(i.uv-_IrisCenters.zw)*1024;
                bool firstEye=dot(left,left)<dot(right,right);
                float2 delta=firstEye?left:right;
                float4 axes=firstEye?_IrisBasisL:_IrisBasisR;
                float2 iris=delta.x*axes.xy+delta.y*axes.zw;
                float2 tilt=TransformWorldToViewDir(n).xy;
                float2 dome=iris*.305+tilt*.15;
                float2 offset=dome-float2(-.17,.36);
                half glint=exp2(-39*dot(offset,offset));
                half sky=exp2(-28*pow(abs(length(dome+float2(0,.21))-.84),2))*saturate(dome.y*2);
                col+=eye*(base*.09+half3(.62,.79,1)*sky*_EyeSkyReflect*.13
                    +_EyeCatchlightIntensity*glint*.68);
                // 头发沿切线束的正交方向形成两道错开的亮带。
                half shift=_HairShift1;
                #ifdef SILK_FLAGSHIP
                    shift+=_HairJitter*(detail.x+.24*sin(i.uv.x*1700));
                #endif
                half th=dot(SafeNormalize(b+n*shift),h);
                half3 ring=half3(.565,.657,.745)*pow(saturate(1-th*th),.5*_HairExp1)*.108;
                #ifdef SILK_FLAGSHIP
                    th=dot(SafeNormalize(b+n*_HairShift2),h);
                    ring+=half3(.195,.102,.069)*pow(saturate(1-th*th),.5*_HairExp2)*.15;
                #endif
                col+=region.g*ring*(.19+lit*wrap);
                col+=silk*_SilkSheenStrength*edge*edge*(base+.12)*(.35+lit*wrap);
                if (_InkStyle>1.5)
                {
                    half d=nl*.5+.5;
                    half ramp=.36+.37*smoothstep(.35,.44,d)+.44*smoothstep(.68,.76,d);
                    col=lerp(col,base*ramp*(1-.68*smoothstep(.55,.86,edge)),.82*(1-skin)*(1-eye));
                }
                #ifdef SILK_AO
                    half ao=saturate(SampleAmbientOcclusion(p.normalizedScreenSpaceUV)+1-_AmbientOcclusionParam.x);
                    col*=max(lerp(.65,.78,step(.01,region.r+region.b)),ao);
                #endif
                return half4(col+_HitFlash*(.12+edge*edge*2),1);
            }
            ENDHLSL
        }
        // 避免 UsePass 引入 Lit 的另一份 UnityPerMaterial 布局。
        Pass
        {
            Tags { "LightMode"="ShadowCaster" }
            ColorMask 0
            HLSLPROGRAM
            #pragma vertex Shadow
            #pragma fragment Depth
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            #include "Packages/com.unity.render-pipelines.core/ShaderLibrary/CommonMaterial.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection, _LightPosition;
            float4 Shadow(Input i):SV_POSITION
            {
                float3 w=TransformObjectToWorld(i.p.xyz);
                float3 l=_LightDirection;
                #ifdef _CASTING_PUNCTUAL_LIGHT_SHADOW
                    l=normalize(_LightPosition-w);
                #endif
                return ApplyShadowClamping(TransformWorldToHClip(ApplyShadowBias(w,TransformObjectToWorldNormal(i.n),l)));
            }
            half4 Depth():SV_Target { return 0; }
            ENDHLSL
        }
        Pass
        {
            Tags { "LightMode"="DepthOnly" }
            ColorMask R
            HLSLPROGRAM
            #pragma vertex DepthVertex
            #pragma fragment Depth
            float4 DepthVertex(Input i):SV_POSITION { return TransformObjectToHClip(i.p.xyz); }
            float Depth(float4 p:SV_POSITION):SV_Target { return p.z; }
            ENDHLSL
        }
        Pass
        {
            Tags { "LightMode"="DepthNormals" }
            HLSLPROGRAM
            #pragma vertex DepthVertex
            #pragma fragment DepthNormal
            #pragma multi_compile_fragment _ _GBUFFER_NORMALS_OCT
            float4 DepthVertex(Input i,out half3 n:TEXCOORD0):SV_POSITION
            {
                n=TransformObjectToWorldNormal(i.n);
                return TransformObjectToHClip(i.p.xyz);
            }
            half4 DepthNormal(half3 n:TEXCOORD0):SV_Target
            {
                #if defined(_GBUFFER_NORMALS_OCT)
                    return half4(PackFloat2To888(saturate(PackNormalOctQuadEncode(normalize(n))*.5+.5)),0);
                #else
                    return half4(normalize(n),0);
                #endif
            }
            ENDHLSL
        }
    }
}
