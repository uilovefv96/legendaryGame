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
            if(System.Array.IndexOf(System.Environment.GetCommandLineArgs(),"-portraits")>=0)
            {
                c.view.enabled=false;
                crowd.Posing=true;
                c.Climate.Board=c.Ferry;
                c.Climate.Set(Preset.A,Weather.Clear,Shot.Wide);
                var center=c.Ferry?new Vector3(11,1.25f,-40):new Vector3(25,0,21);
                var facing=Quaternion.Euler(0,c.Ferry?174:180,0);
                c.Hero.SetPositionAndRotation(center,facing);
                var partner=c.Spawn(3,center+c.Hero.right*1.1f);
                partner.transform.rotation=facing;
                var cam=c.Lens;
                cam.orthographic=false;
                void Frame(Vector3 pos,float distance,float fov)
                {
                    cam.fieldOfView=fov;
                    cam.transform.position=pos+c.Hero.forward*distance;
                    cam.transform.LookAt(pos);
                }
                yield return new WaitForSeconds(2);
                foreach(var actor in new[]{c.player,partner})
                {
                    var rig=actor.body.Rig;
                    Vector3 At(HumanBodyBones b)=>rig.GetBoneTransform(b).position;
                    var arm=At(HumanBodyBones.RightLowerArm)-At(HumanBodyBones.RightUpperArm);
                    Debug.Log($"PORTRAIT {rig.name} idle={rig.GetCurrentAnimatorStateInfo(0).fullPathHash==actor.Track.Hash} angle={Vector3.Angle(arm,Vector3.down)} wrist={At(HumanBodyBones.RightHand)-actor.transform.position}");
                    Frame(At(HumanBodyBones.LeftEye)-actor.transform.right*.03f-Vector3.up*.092f,1.2f,24);
                    yield return new WaitForSeconds(.4f);
                    yield return Snap(actor==partner?"woman":"man");
                }
                Frame(center+c.Hero.right*.55f+Vector3.up*.96f,2.05f,57);
                yield return new WaitForSeconds(.5f);
                yield return Snap("pair");
                if(!c.Ferry)
                {
                    c.Climate.night=true;
                    c.Climate.Set(Preset.A,Weather.Rain,Shot.Wide);
                    // 河东醉月楼两侧各有一盏灯，取灯下斜向窗棂的暖光。
                    partner.gameObject.SetActive(false);
                    c.Hero.SetPositionAndRotation(new Vector3(25.5f,0,22.3f),Quaternion.Euler(0,-82,0));
                    Frame(c.Hero.position+Vector3.up*1.42f,1.45f,31);
                    yield return new WaitForSeconds(2);
                    yield return Snap("rain");
                    c.Hero.SetPositionAndRotation(new Vector3(28.7f,0,22.25f),Quaternion.Euler(0,81,0));
                    Frame(c.Hero.position+Vector3.up*1.42f,1.45f,31);
                    yield return new WaitForSeconds(.7f);
                    yield return Snap("rainEast");
                }
                Application.Quit();
                yield break;
            }
            c.patrol.enabled=false;
            foe.position=new Vector3(4,0,-15);
            Debug.Log($"LIVING {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} {QualitySettings.names[QualitySettings.GetQualityLevel()]}");
            c.view.Orbit(89,8,3.7f);
            yield return new WaitForSeconds(2);
            yield return Snap("street");
            crowd.Posing=true;
            int compatible=0;
            for(int i=0;i<crowd.Count;i++)
            {
                var skin=crowd.Person(i).GetComponentInChildren<SkinnedMeshRenderer>();
                if(!skin.HasPropertyBlock() && skin.sharedMaterial.GetColor("_Robe").a>0) compatible++;
            }
            Debug.Log($"CROWD SRP={UnityEngine.Rendering.GraphicsSettings.useScriptableRenderPipelineBatching} dyeWithoutBlock={compatible}");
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
