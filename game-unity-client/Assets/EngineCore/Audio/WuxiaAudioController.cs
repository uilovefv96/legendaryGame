using UnityEngine;
using UnityEngine.InputSystem;

namespace EngineCore
{
    // 常驻环境轨独立于短音池，密集命中不会截断天气过渡。
    public sealed class WuxiaAudioController : MonoBehaviour
    {
        readonly AudioSource[] voices=new AudioSource[12];
        AudioSource[] beds;
        AudioClip[] bank;
        int cursor;
        public int Weather;
        public bool Ready {get;private set;}
        public int[] Counts {get;private set;}
        AudioSource Source(bool loop)
        {
            var voice=new GameObject(loop?"环境":"近场").AddComponent<AudioSource>();
            voice.transform.SetParent(transform,false);
            voice.playOnAwake=false;
            voice.loop=loop;
            voice.dopplerLevel=0;
            voice.spatialBlend=loop?0:1;
            voice.minDistance=5;
            voice.maxDistance=28;
            voice.volume=0;
            return voice;
        }
        public void Init(AudioClip[] sounds,int loops)
        {
            bank=sounds;
            Counts=new int[bank.Length];
            beds=new AudioSource[loops];
            for(int i=0;i<voices.Length;i++) voices[i]=Source(false);
            for(int i=0;i<loops;i++) beds[i]=Source(true);
            if(Application.platform!=RuntimePlatform.WebGLPlayer) Unlock();
        }
        void Unlock()
        {
            Ready=true;
            for(int i=0;i<beds.Length;i++)
            {
                int id=bank.Length-beds.Length+i;
                beds[i].clip=bank[id];
                beds[i].Play();
                Counts[id]++;
            }
            Debug.Log("AUDIO unlocked");
        }
        void Update()
        {
            if(!Ready && (Keyboard.current?.anyKey.isPressed==true || Mouse.current?.leftButton.isPressed==true || Touchscreen.current?.primaryTouch.press.isPressed==true)) Unlock();
            if(!Ready) return;
            for(int i=0;i<beds.Length;i++) beds[i].volume=Mathf.MoveTowards(beds[i].volume,i==Weather?.27f:0,.24f*Time.deltaTime);
        }
        public void Play(int id,Vector3 point,float volume=1,float pitch=1)
        {
            if(!Ready) return;
            var source=voices[cursor];
            cursor=(cursor+1)%voices.Length;
            source.transform.position=point;
            source.clip=bank[id];
            source.pitch=pitch;
            source.volume=volume;
            source.Play();
            Counts[id]++;
        }
        void OnDestroy()
        {
            if(bank!=null) foreach(var clip in bank) Destroy(clip);
        }
    }
}
