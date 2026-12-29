Shader "EngineCore/SlashArcHDR"
{
    Properties { [HDR] _Tint("Tint", Color)=(1,1,1,1) _Shape("Shape", Float)=0 }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent+10" "RenderType"="Transparent" }
        Pass
        {
            Blend One One
            ColorMask RGB
            ZWrite Off
            Cull Off
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.0
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            CBUFFER_START(UnityPerMaterial)
                float4 _Tint;
                float _Shape;
            CBUFFER_END
            struct Pixel { float4 pos:SV_POSITION; float2 uv:TEXCOORD0; };
            Pixel Vert(float3 pos:POSITION,float2 uv:TEXCOORD0)
            {
                Pixel o;
                o.pos=TransformObjectToHClip(pos);
                o.uv=uv;
                return o;
            }
            float hash(float2 p) { return frac(52.982*frac(dot(p,float2(.06711,.005837)))); }
            float noise(float2 p)
            {
                float2 a=floor(p), f=smoothstep(0,1,frac(p));
                return lerp(lerp(hash(a),hash(a+float2(1,0)),f.x),lerp(hash(a+float2(0,1)),hash(a+1),f.x),f.y);
            }
            float band(float r,float radius,float width) { return 1-smoothstep(width,width+.005,abs(r-radius)); }
            half4 Frag(Pixel i):SV_Target
            {
                float2 uv=i.uv, p=uv*2-1;
                float r=length(p), t=_Time.y;
                float3 c=_Tint.rgb;
                if (_Shape<.5)
                {
                    float n=noise(uv*float2(12,19)-float2(8*t,0));
                    float d=abs(uv.y-.68+.028*n);
                    float core=1-smoothstep(.018,.058,d);
                    float plume=saturate(1-d*1.7)*smoothstep(.1,.68,n);
                    float thread=band(uv.y,.38+.055*sin(uv.x*10+t*9),.008);
                    c=lerp(c*(1.6*exp(-d*8)+.45*plume)+float3(2,1,.24)*thread,3.5,core)*saturate(12*uv.x*(1-uv.x));
                }
                else if (_Shape<1.5)
                {
                    // 八方分扇区，三爻按卦序断开；内外双圈与刻度共用极坐标。
                    float a=atan2(p.y,p.x)+3.141593;
                    float sector=floor(a*1.27324);
                    float x=abs(frac(a*1.27324)-.5);
                    float row=floor((r-.61)*14);
                    float split=step(.5,frac(sector/exp2(clamp(row,0,2)+1)));
                    float bars=step(.61,r)*step(r,.824)*step(x,.29)*step(split*.054,x)*step(.41,frac((r-.61)*14));
                    float lines=band(r,.91,.007)+band(r,.87,.002)+band(r,.56,.006)+band(r,.38,.003);
                    float ticks=step(.92,r)*step(r,.96)*step(.86,frac(a*20.37183));
                    float rays=step(.466,x)*step(.42,r)*step(r,.88);
                    c=c*(lines+ticks+bars)+float3(1.6,.75,.19)*(rays+band(r,.99,.003)+band(r,.53,.003));
                }
                else if (_Shape<2.5) c*=band(r,.87,.014)+.35*band(r,.76,.006)+.25*exp(-18*abs(r-.86));
                else if (_Shape<3.5) c*=pow(saturate(1-abs(p.y)),2);
                else c*=pow(saturate(1-r),4);
                return half4(c*_Tint.a,1);
            }
            ENDHLSL
        }
    }
}
