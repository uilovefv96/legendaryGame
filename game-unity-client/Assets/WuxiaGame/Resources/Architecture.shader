Shader "Linchuan/Architecture"
{
    Properties
    {
        _RoadMask("Roads",2D)="white"{}
        _BoundsXZ("Ground bounds",Vector)=(0,0,1,1)
        _Moss("Ground",2D)="white"{}
        _BaseMap("Color",2D)="white"{}
        _Detail("Normal",2D)="bump"{}
        _Grain("Roughness",2D)="white"{}
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        Cull Off
        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
        float4 _PlayerFocus;
        float _WeatherWetness, _WeatherSnowAmount, _InkStyle, _Storm;
        struct Vertex {float4 p:POSITION; float3 n:NORMAL; float4 tint:COLOR; float2 m:TEXCOORD0;};
        struct Pix {float4 clip:SV_POSITION; float3 ws:TEXCOORD0; half3 n:TEXCOORD1; half4 tint:COLOR; float2 m:TEXCOORD2;};
        Pix vert(Vertex i)
        {
            Pix o;
            o.ws=TransformObjectToWorld(i.p.xyz);
            if(i.m.y==2) o.ws.x+=sin(_Time.y*1.8+dot(o.ws.xz,float2(.39,.22)))*.014*max(0,o.ws.y);
            o.clip=TransformWorldToHClip(o.ws);
            o.n=TransformObjectToWorldNormal(i.n);
            o.tint=i.tint;
            o.m=i.m;
            return o;
        }
        void cutaway(Pix i)
        {
            if (_PlayerFocus.w<=0 || i.m.y<.5 || i.m.y>2.5) return;
            float3 offset=mul((float3x3)UNITY_MATRIX_V,i.ws-_PlayerFocus.xyz);
            if(offset.z<0) return;
            float radius=i.m.y>1.5?1.4:1.6;
            float fade=(1-smoothstep(radius,radius*2,length(offset.xy)))*_PlayerFocus.w;
            int2 p=int2(i.clip.xy)&3;
            int2 q=p>>1;
            float bayer=((p.x^p.y)&1)*8+(p.y&1)*4+(q.x^q.y)*2+q.y;
            clip((bayer+.5)/16-fade*(i.m.y>1.5?.65:.75));
        }
        ENDHLSL
        Pass
        {
            Tags { "LightMode"="UniversalForward" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_HIGH
            #pragma multi_compile _ _ADDITIONAL_LIGHTS
            #pragma multi_compile_fragment _ _ADDITIONAL_LIGHT_SHADOWS
            #pragma multi_compile _ _FORWARD_PLUS
            #pragma multi_compile_fragment _ _SCREEN_SPACE_OCCLUSION
            #pragma multi_compile_fog
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            TEXTURE2D(_RoadMask); SAMPLER(sampler_RoadMask);
            TEXTURE2D(_Moss); SAMPLER(sampler_Moss);
            float4 _BoundsXZ;
            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            TEXTURE2D(_Detail); SAMPLER(sampler_Detail);
            TEXTURE2D(_Grain); SAMPLER(sampler_Grain);
            half4 frag(Pix i, bool front:SV_IsFrontFace):SV_Target
            {
                cutaway(i);
                half3 n=normalize(i.n)*(front?1:-1);
                half3 axis=abs(n);
                float2 uv=(axis.y>.52?i.ws.xz:axis.x>axis.z?i.ws.zy:i.ws.xy)*i.m.x;
                half3 tex=SAMPLE_TEXTURE2D(_BaseMap,sampler_BaseMap,uv).rgb;
                half rough=SAMPLE_TEXTURE2D(_Grain,sampler_Grain,uv).r;
                half3 grain=UnpackNormal(SAMPLE_TEXTURE2D(_Detail,sampler_Detail,uv));
                half up=smoothstep(.52,.78,n.y);
                half snow=up*_WeatherSnowAmount;
                half wet=_WeatherWetness*lerp(.28,1,up);
                half3 c=i.tint.rgb*lerp(.42,1.57,saturate(tex*1.6));
                if(i.m.y<-.5)
                {
                    half road=SAMPLE_TEXTURE2D(_RoadMask,sampler_RoadMask,(i.ws.xz-_BoundsXZ.xy)/_BoundsXZ.zw).r;
                    half3 moss=SAMPLE_TEXTURE2D(_Moss,sampler_Moss,uv*.47).rgb;
                    float2 tile=i.ws.xz*float2(1.05,2.1);
                    tile.x+=floor(tile.y)*.5;
                    float2 seam=abs(frac(tile)-.5);
                    half joint=smoothstep(.457,.5,max(seam.x,seam.y));
                    half3 stone=(.145+tex*1.15)*half3(.58,.85,1.14)*(1-.42*joint);
                    c=lerp(half3(.017,.048,.027)+moss*.25,stone,road);
                    wet*=lerp(.2,1,road);
                }
                if(_InkStyle<.5) c=lerp(c,dot(c,half3(.21,.72,.07))*half3(.73,1,1.09),.26);
                if(_InkStyle>1.5) c=pow(c, .82)*half3(1.14,.96,.85);
                c=lerp(c*(1-wet*.29),half3(.71,.8,.89),snow);
                float ripple=sin(uv.x*128+_Time.y*5)*sin(uv.y*174+_Time.y*7);
                n=normalize(n+half3(grain.x,0,grain.y)*.37+up*wet*ripple*.045);
                InputData d=(InputData)0;
                d.positionWS=i.ws;
                d.normalWS=n;
                d.viewDirectionWS=GetWorldSpaceNormalizeViewDir(i.ws);
                d.shadowCoord=TransformWorldToShadowCoord(i.ws);
                d.normalizedScreenSpaceUV=GetNormalizedScreenSpaceUV(i.clip);
                d.bakedGI=SampleSH(n)+half3(.08,.095,.13)+_Storm*half3(.18,.23,.29);
                d.shadowMask=1;
                SurfaceData s=(SurfaceData)0;
                s.albedo=c;
                s.smoothness=lerp(lerp(.32-.17*rough,.96,wet),.32,snow);
                s.emission=i.tint.rgb*i.tint.a*3;
                s.occlusion=s.alpha=1;
                half3 color=UniversalFragmentPBR(d,s).rgb;
                return half4(MixFog(color,ComputeFogFactor(TransformWorldToHClip(i.ws).z)),1);
            }
            ENDHLSL
        }
        Pass
        {
            Tags { "LightMode"="DepthOnly" }
            ColorMask 0
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment depth
            half4 depth(Pix i):SV_Target {cutaway(i);return 0;}
            ENDHLSL
        }
        Pass
        {
            Tags { "LightMode"="DepthNormals" }
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vert
            #pragma fragment normals
            half4 normals(Pix i):SV_Target {cutaway(i);return half4(normalize(i.n),0);}
            ENDHLSL
        }
        UsePass "Universal Render Pipeline/Lit/ShadowCaster"
    }
}
