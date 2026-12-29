using EngineCore;
using EngineCore.Rendering;
using UnityEngine;
using static UnityEngine.Mathf;

namespace WuxiaGame.City
{
    public sealed class CitySound : MonoBehaviour
    {
        enum Cue { First,Second,Third,Hit,Guard,Dodge,Jump,Stone,Snow,Thunder,Breeze,Rain,Gust }
        CoreCity city;
        WuxiaAudioController pool;
        float stride;
#if UNITY_WEBGL
        float reportTime;
#endif
        Vector3 previous;
        public string Report=>string.Join(",",pool.Counts);

        // 一次合成单声道 PCM；滤波噪声叠加非整数倍金属泛音，瞬态和尾音分别包络。
        static AudioClip Synthesize(Cue cue)
        {
            bool loop=cue>=Cue.Breeze,metal=cue is Cue.Hit or Cue.Guard;
            int rate=12000;
            int count=cue==Cue.Thunder?16000:loop?20400:cue>=Cue.Stone?1800:metal?6000:4320;
            var data=new float[count];
            var rng=new System.Random(471+(int)cue);
            float low=0,mid=0;
            for(int i=0;i<count;i++)
            {
                float noise=(float)rng.NextDouble()*2-1,t=(float)i/rate,u=(float)i/count;
                low+=(noise-low)*.043f;
                mid+=(noise-mid)*.39f;
                float w=2*PI*t;
                float ring=cue==Cue.Guard?1240:cue==Cue.Hit?620:770+155*(int)cue;
                float steel=Sin(w*ring)+.45f*Sin(w*ring*1.713f)+.24f*Sin(w*ring*2.37f);
                float air=Sin(PI*u)*(.65f*mid+low);
                float sample=cue switch
                {
                    Cue.Thunder => (low*2.8f+.39f*Sin(w*(82-33*t)))*Exp(-3*t)+.33f*steel*Exp(-6*t)+noise*.6f*Exp(-45*t),
                    Cue.Breeze => low*(.5f+.2f*Sin(2*PI*u)),
                    Cue.Gust => (low*1.3f+mid*.13f)*(.65f+.29f*Sin(2*PI*u)),
                    Cue.Rain => .19f*noise+.13f*mid+(noise>.97f?.26f:0),
                    Cue.Stone => (.45f*noise+.6f*Sin(w*(178-340*t)))*Exp(-40*t),
                    Cue.Snow => (mid+.22f*noise)*Exp(-17*t),
                    Cue.Dodge => air,
                    Cue.Jump => air+.16f*Sin(w*(190+600*t))*Sin(PI*u),
                    Cue.Guard or Cue.Hit => .68f*noise*Exp(-70*t)+.33f*steel*Exp(-(cue==Cue.Guard?8:16)*t),
                    _ => air+.13f*steel*Sin(PI*u)*Exp(-5*t)
                };
                data[i]=Clamp(sample,-1,1)*Clamp01(i/24f)*Clamp01((count-1-i)/80f);
            }
            var clip=AudioClip.Create(cue.ToString(),count,1,rate,false);
            if(!clip.SetData(data,0)) Debug.LogError("PCM 写入失败："+cue);
            return clip;
        }
        public void Init(CoreCity owner)
        {
            city=owner;
            if(!city.Lens.GetComponent<AudioListener>()) city.Lens.gameObject.AddComponent<AudioListener>();
            pool=gameObject.AddComponent<WuxiaAudioController>();
            var clips=new AudioClip[13];
            int bytes=0;
            for(int i=0;i<clips.Length;i++)
            {
                clips[i]=Synthesize((Cue)i);
                bytes+=clips[i].samples*4;
            }
            pool.Init(clips,3);
            Debug.Log($"AUDIO PCM={bytes} order={string.Join(",",System.Enum.GetNames(typeof(Cue)))}");
            Bind(city.player);
            Bind(city.enemy);
            previous=city.Hero.position;
        }
        public void Thunder(Vector3 point)=>pool.Play((int)Cue.Thunder,point);
        void Bind(HumanoidCombatController actor)
        {
            actor.Started+=move=>{
                if(actor.Striking) pool.Play((int)move-(int)CombatMotion.First,actor.transform.position);
                if(move==CombatMotion.Jump || move==CombatMotion.Dodge)
                    pool.Play((int)(move==CombatMotion.Jump?Cue.Jump:Cue.Dodge),actor.transform.position);
            };
            actor.Impact+=guard=>pool.Play((int)(guard?Cue.Guard:Cue.Hit),actor.opponent.transform.position);
        }
        void LateUpdate()
        {
            pool.Weather=(int)city.Climate.Current;
            var p=city.Hero.position;
            if(city.player.State==CombatMotion.Run)
            {
                stride+=Vector3.Distance(previous,p);
                if(stride>=1.06f)
                {
                    stride%=1.06f;
                    pool.Play((int)(city.Climate.Current==Weather.Snow?Cue.Snow:Cue.Stone),p,.46f,Random.Range(.93f,1.08f));
                }
            }
            previous=p;
#if UNITY_WEBGL
            if(pool.Ready && Time.time>=reportTime && Application.absoluteURL.StartsWith("http://127.0.0.1:"))
            {
                reportTime=Time.time+3;
                Debug.Log("AUDIO counts="+Report);
            }
#endif
        }
    }
}
