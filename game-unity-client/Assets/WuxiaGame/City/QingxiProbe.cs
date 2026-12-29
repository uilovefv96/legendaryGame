#if UNITY_STANDALONE_WIN
using System.Collections;
using System.IO;
using EngineCore;
using EngineCore.Rendering;
using UnityEngine;

namespace WuxiaGame.City
{
    public sealed class QingxiProbe : MonoBehaviour
    {
        static int cycles;
        public static IEnumerator Cycle(CoreCity city)
        {
            yield return new WaitForSecondsRealtime(4.5f);
            Debug.Log($"QX STEADY {cycles} {city.gameObject.scene.name}");
            if(!city.Ferry && cycles==3) { Application.Quit();yield break; }
            if(city.Ferry) cycles++;
            city.Travel();
        }
        public static bool Cycling=>cycles>0;
        CoreCity c;
        string output;
        IEnumerator Snap(string key)
        {
            yield return new WaitForEndOfFrame();
            var frame=ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(output,key+".png"),frame.EncodeToPNG());
            Destroy(frame);
            Debug.Log($"QX {key} at={c.Hero.position} arm={c.view.Arm} fov={c.Lens.fieldOfView}");
        }
        IEnumerator Start()
        {
            Application.runInBackground=true;QualitySettings.vSyncCount=0;Application.targetFrameRate=-1;
            c=GetComponent<CoreCity>();output=LookSwitcher.Option("-qingxiBoard");Directory.CreateDirectory(output);
            Debug.Log($"QX {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height}");
            foreach(var b in c.Map.bridges)
            {
                bool ok=true;
                for(int j=0;j<=256;j++)
                {
                    float z=b.z+(j/256f-.5f)*b.length;
                    ok&=c.Map.Sample(b.x,z,out float y) && Mathf.Abs(y-b.Height(z))<.005f;
                }
                Debug.Log($"QX BRIDGE {b.x} pass={ok}");
            }
            c.Climate.Board=true;
            c.view.Orbit(4,9,4.8f);
            yield return new WaitForSeconds(1.5f);
            yield return Snap("01_ferry_vista");
            c.Hero.position=new Vector3(1.5f,1.85f,-38);c.view.Orbit(-9,-3,4);
            yield return new WaitForSeconds(.6f);
            yield return Snap("01_bank");
            var pier=new Vector3(11,1.25f,-40);
            c.Hero.position=pier;c.view.Orbit(-14,3,6);
            yield return new WaitForSeconds(.7f);
            yield return Snap("01_pier");
            c.view.Orbit(-21,12,8);
            yield return new WaitForSeconds(.6f);
            yield return Snap("01_wharf");
            c.view.Orbit(-20,6,9);
            yield return new WaitForSeconds(.6f);
            yield return Snap("01_gallery");
            c.Hero.position=new Vector3(9,7.94f,.2f);c.view.Orbit(22,9,4.2f);
            c.Climate.night=true;c.Climate.Set(Preset.A,Weather.Rain,Shot.Wide);
            yield return new WaitForSeconds(1);
            yield return Snap("02_tavern_night_rain");
            c.Climate.night=false;c.Climate.Set(Preset.A,Weather.Clear,Shot.Wide);
            c.Hero.position=new Vector3(-26.6f,15.8f,33);c.view.Orbit(-91,7,3.3f);
            yield return new WaitForSeconds(1);
            yield return Snap("03_waterfall_pavilion");
            var shore=new Vector3(-46,0,12);
            while(shore.z>0 && (!c.Map.Sample(shore.x,shore.z,out shore.y) || shore.y<1)) shore.z-=.5f;
            c.Hero.position=shore;c.view.Orbit(-4,-7,4.5f);
            yield return new WaitForSeconds(.85f);
            yield return Snap("03_pool");
            c.view.Orbit(-6,2,7);
            yield return new WaitForSeconds(.8f);
            yield return Snap("03_cascade");
            c.view.Orbit(-6,10,8);
            yield return new WaitForSeconds(.8f);
            yield return Snap("03_reflection");
            int passed=0;
            Time.captureFramerate=60;
            foreach(var jump in c.Ferry.Plan.jumps)
            {
                c.player.Play(CombatMotion.Land);c.player.Play(CombatMotion.Idle);
                c.Hero.position=jump.start;
                c.view.Orbit(jump.id=="R1-6"?-31:0,21,5);
                for(int i=0;i<240;i++)
                {
                    var d=jump.end-c.Hero.position;d.y=0;
                    c.player.Tick(Vector3.ClampMagnitude(d*(60/6.8f),1),jump:i%40==0 && i/40<jump.steps);
                    if(c.player.State==CombatMotion.Land) break;
                    yield return null;
                    if(i==102 && jump.id=="R1-6") yield return Snap("04_qinggong_flight");
                }
                float error=Vector3.Distance(c.Hero.position,jump.end);
                if(error<=.05f && c.player.State==CombatMotion.Land) passed++;
                Debug.Log($"QX {jump.id} landed={c.Hero.position} error={error:F3}");
            }
            Debug.Log($"QINGXI_CLIMB {passed}/16");Time.captureFramerate=0;
            c.player.Play(CombatMotion.Idle);
            c.Hero.position=new Vector3(-4,22.4f,50);c.Hero.LookAt(new Vector3(-2,22.4f,52));c.view.Orbit(55,20,5);
            yield return new WaitForSeconds(.8f);
            for(int i=0;i<3;i++) c.Battle.Enemies[i].actor.transform.position=new Vector3(-2+i,22.4f,50+i*1.12f);
            c.Ferry.SelectEnemy(c);c.Battle.Energy=100;Debug.Log("QX Q="+c.Battle.Cast(1));
            yield return new WaitForSeconds(.16f);
            yield return Snap("05_bamboo_ambush");
            c.Climate.Board=false;
            yield return new WaitForSeconds(1.5f);
            for(int attempt=0;attempt<300;attempt++)
            {
                if(c.Battle.Cast(2)){Debug.Log("QX E=True");break;}
                yield return null;
            }
            yield return new WaitForSeconds(.23f);
            yield return Snap("05_wind");
            c.player.Play(CombatMotion.Idle);
            c.Hero.position=new Vector3(-18,34.6f,84);c.view.Orbit(112,16,5.8f);
            c.Climate.Board=true;c.Climate.Set(Preset.A,Weather.Snow,Shot.Wide);
            yield return new WaitForSeconds(1);
            yield return Snap("06_summit_temple_snow");
            c.Climate.Set(Preset.A,Weather.Clear,Shot.Wide);c.Climate.Board=false;
            c.Hero.position=new Vector3(0,1.85f,-46);c.view.Orbit(4,9,4.5f);
            yield return new WaitForSeconds(1.5f);
            float start=Time.realtimeSinceStartup;int frames=Time.frameCount;
            yield return new WaitForSecondsRealtime(3);
            Debug.Log($"QX FPS={(Time.frameCount-frames)/(Time.realtimeSinceStartup-start):F1}");
            cycles=1;
            c.Travel();
        }
    }
}
#endif
