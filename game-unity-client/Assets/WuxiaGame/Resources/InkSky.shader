Shader "Linchuan/InkSky"
{
    SubShader
    {
        Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" }
        Cull Off ZWrite Off
        Pass
        {
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            float4 _SkyClimate;
            struct Varyings { float4 pos:SV_POSITION; float3 ray:TEXCOORD0; };
            Varyings Vert(float3 position:POSITION)
            {
                Varyings o;
                o.pos=TransformObjectToHClip(position);
                o.ray=position;
                return o;
            }
            float hash(float2 p)
            {
                float3 q=frac(p.xyx*float3(.1031,.1030,.0973));
                q+=dot(q,q.yzx+33.33);
                return frac((q.x+q.y)*q.z);
            }
            float noise(float2 p)
            {
                float2 f=frac(p),i=floor(p);
                f=f*f*(3-2*f);
                return lerp(lerp(hash(i),hash(i+float2(1,0)),f.x),
                            lerp(hash(i+float2(0,1)),hash(i+1),f.x),f.y);
            }
            // 射线与环柱相交，使用世界坐标采样连续山脊，避免方位角接缝。
            float ridge(float2 origin,float2 dir,float slope,float radius,float height)
            {
                float b=dot(origin,dir);
                float t=sqrt(max(0,b*b+radius*radius-dot(origin,origin)))-b;
                float2 p=(origin+dir*t)*.034;
                float n=.48*noise(p)+.28*noise(p*2.9)+.15*noise(p*6)+.06*noise(p*15)+.03*noise(p*40);
                float y=_WorldSpaceCameraPos.y+slope*t;
                return smoothstep(-.35,.35,height*(.08+n*n*1.7)-y)*smoothstep(-3,height*.4,y);
            }
            half4 Frag(Varyings i):SV_Target
            {
                float3 ray=normalize(i.ray);
                float rain=_SkyClimate.x,snow=_SkyClimate.y,night=_SkyClimate.z;
                float3 mist=lerp(float3(1.36,1.01,.65),float3(.44,.57,.64),rain);
                mist=lerp(lerp(mist,float3(.86,.94,1.04),snow),float3(.052,.10,.18),night);
                float3 zenith=lerp(float3(.12,.33,.47),float3(.15,.22,.27),rain);
                zenith=lerp(lerp(zenith,float3(.36,.49,.61),snow),float3(.004,.012,.043),night);
                float3 sky=lerp(mist,zenith,smoothstep(.015,.68,ray.y));
                float sun=saturate(dot(ray,normalize(float3(.8,.29,.48))));
                sky+=float3(1,.74,.41)*(pow(sun,45)*.55+smoothstep(.99935,.99955,sun)*2)*(1-night)*(1-rain-snow);
                float2 clouds=ray.xz*3+float2(_Time.y*.012,ray.y*22);
                float veil=smoothstep(.43,.85,.6*noise(clouds)+.28*noise(clouds*2.4)+.12*noise(clouds*6));
                sky=lerp(sky,mist,veil*.52);
                float2 origin=_WorldSpaceCameraPos.xz+float2(12,12);
                float horizontal=max(.001,length(ray.xz));
                float2 dir=ray.xz/horizontal;
                float slope=ray.y/horizontal;
                float ink=.27*ridge(origin,dir,slope,260,116);
                ink=max(ink,.46*ridge(origin,dir,slope,183,62));
                ink=max(ink,.70*ridge(origin,dir,slope,121,26));
                sky=lerp(sky,zenith*float3(.42,.66,.72),ink*(1-.48*veil)*(1-.25*rain));
                return half4(lerp(sky,mist*.42,smoothstep(.01,.28,-ray.y)),1);
            }
            ENDHLSL
        }
    }
}
