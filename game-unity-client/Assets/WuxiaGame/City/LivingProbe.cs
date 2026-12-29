#if UNITY_STANDALONE_WIN
using System.Collections;
using System.IO;
using EngineCore;
using EngineCore.Rendering;
using UnityEngine;

namespace WuxiaGame.City
{
    public sealed class LivingProbe : MonoBehaviour
    {
        CoreCity c;
        Vector3 direction;
        bool jump,attack,guard,dodge,ai;
        void Update()
        {
            if(!c) return;
            c.player.Tick(direction,attack,dodge,jump,guard);
            if(ai) c.patrol.Tick();
            else c.enemy.Tick(Vector3.zero);
            jump=attack=dodge=false;
        }
        IEnumerator Snap(string id)
        {
            yield return new WaitForEndOfFrame();
            var shot=ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(LookSwitcher.Option("-livingBoard"),id+".png"),shot.EncodeToPNG());
            Destroy(shot);
            Debug.Log($"LIVING {id} hero={c.Hero.position} foe={c.enemy.transform.position} chunks={c.Stream.Active} state={c.player.State}");
        }
        IEnumerator Climb(string id,Vector3 start,Vector3 target)
        {
            c.Hero.position=start;
            c.view.Orbit(155,19,4.6f);
            yield return new WaitForSeconds(.75f);
            for(int i=0;i<3;i++)
            {
                jump=true;
                yield return new WaitForSeconds(.66f);
            }
            if(id=="tile") yield return Snap("flight");
            float limit=Time.time+3;
            while(!c.player.Free && Time.time<limit)
            {
                var d=target-c.Hero.position; d.y=0;
                direction=Vector3.ClampMagnitude(d/Mathf.Max(.001f,Time.deltaTime*6.8f),1);
                yield return null;
            }
            direction=Vector3.zero;
            var p=c.Hero.position;
            c.view.Orbit(-53,12,4.5f);
            yield return new WaitForSeconds(.85f);
            Debug.Log($"ROOF {id} y={p.y:F3} floor={c.Map.landing.Height(p):F3} drift={Vector3.Distance(p,c.Hero.position):F4}");
            if(p.y<2 || Mathf.Abs(p.y-c.Map.landing.Height(p))>.01f || Vector3.Distance(p,c.Hero.position)>.01f)
                throw new InvalidDataException("落脚异常："+id);
            yield return Snap(id);
        }
        IEnumerator Start()
        {
            Application.runInBackground=true;
            QualitySettings.vSyncCount=0;
            Application.targetFrameRate=-1;
            c=GetComponent<CoreCity>();
            var crowd=GetComponent<StreetLife>();
            var foe=c.enemy.transform;
            c.Hud.enabled=false;
            c.patrol.enabled=false;
            foe.position=new Vector3(4,0,-15);
            Debug.Log($"LIVING {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} {QualitySettings.names[QualitySettings.GetQualityLevel()]}");
            c.view.Orbit(89,8,3.7f);
            yield return new WaitForSeconds(2);
            yield return Snap("street");
            crowd.Posing=true;
            var prior=new Vector3[crowd.Count];
            for(int i=0;i<crowd.Count;i++)
            {
                prior[i]=crowd.Person(i).position;
                crowd.Person(i).SetPositionAndRotation(new Vector3(1+i/4*1.55f,0,-4.45f+i%4*1.11f),Quaternion.Euler(0,245+i%4*12,0));
            }
            c.Hero.position=new Vector3(-1,0,-2.7f);
            c.view.Orbit(90,16,3.2f);
            yield return new WaitForSeconds(1);
            yield return Snap("crowd");
            float begin=Time.realtimeSinceStartup;
            int frames=0;
            while(Time.realtimeSinceStartup-begin<6)
            {
                c.view.Orbit(90+8*Mathf.Sin(Time.time),16,3.2f);
                frames++;
                yield return null;
            }
            Debug.Log($"CROWD fps={frames/(Time.realtimeSinceStartup-begin):F2} count={crowd.Count}");
            for(int i=0;i<crowd.Count;i++) crowd.Person(i).position=prior[i];
            crowd.Posing=false;

            yield return Climb("tile",new Vector3(-6,0,1.8f),new Vector3(-11.8f,0,1.8f));
            yield return Climb("wall",new Vector3(27,0,-16.4f),new Vector3(27,0,-20.28f));
            yield return Climb("gallery",new Vector3(4,0,-3),new Vector3(4.2f,0,-9.2f));

            crowd.Posing=true;
            for(int i=0;i<8;i++) crowd.Person(i).position=prior[i]+Vector3.right*6;
            c.Hero.position=new Vector3(4,0,-3);
            foe.position=new Vector3(4,0,-15);
            c.view.Orbit(180,7,2.7f);
            c.patrol.enabled=ai=true;
            float end=Time.time+8;
            while(foe.position.z< -9.3f && Time.time<end) yield return null;
            if(Mathf.Abs(foe.position.y-1.07f)>.04f) throw new InvalidDataException("追击未经过桥拱");
            yield return Snap("bridge");
            while(foe.position.z< -5 && Time.time<end) yield return null;
            Debug.Log($"CHASE end={foe.position} distance={Vector3.Distance(foe.position,c.Hero.position):F2}");
            c.view.Orbit(106,7,2.85f);
            c.Hero.rotation=Quaternion.Euler(0,180,0);
            guard=true;
            yield return new WaitForSeconds(1.5f);
            guard=false;
            for(int i=0;i<3;i++)
            {
                attack=true;
                end=Time.time+2;
                while(c.player.Hits<=i && Time.time<end) yield return null;
                if(c.player.Hits<=i || c.enemy.State!=CombatMotion.Hit) throw new InvalidDataException("刺客未受击："+i);
                yield return Snap("hit"+i);
            }
            yield return new WaitForSeconds(1.3f);
            ai=false;
            dodge=true;
            yield return new WaitForSeconds(1);
            c.Hero.position=new Vector3(-2,0,-3);
            direction=Vector3.right;
            yield return new WaitForSeconds(.7f);
            c.Climate.Set(Preset.A,Weather.Snow,Shot.Wide);
            yield return new WaitForSeconds(.8f);
            direction=Vector3.zero;
            for(int i=0;i<8;i++) crowd.Person(i).position=prior[i];
            crowd.Posing=false;
            c.Climate.night=true;
            c.Climate.Set(Preset.A,Weather.Rain,Shot.Wide);
            c.view.Orbit(85,6,4.1f);
            c.Hero.position=new Vector3(-1,0,-2);
            ai=true;
            yield return new WaitForSeconds(4);
            yield return Snap("rain");
            Debug.Log("AUDIO counts="+GetComponent<CitySound>().Report);
            Application.Quit();
        }
    }
}
#endif
