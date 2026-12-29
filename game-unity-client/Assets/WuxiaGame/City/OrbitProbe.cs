#if UNITY_STANDALONE_WIN
using System.Collections;
using System.IO;
using EngineCore;
using EngineCore.Rendering;
using UnityEngine;

namespace WuxiaGame.City
{
    // 在实际流送场景中驱动同一套相机和招式，不直接改写相机矩阵。
    public sealed class OrbitProbe : MonoBehaviour
    {
        CoreCity city;
        bool jump;
        void Update()
        {
            city.player.Tick(Vector3.zero,jump:jump);
            jump=false;
        }
        IEnumerator Snap(string name,float delay=1)
        {
            yield return new WaitForSecondsRealtime(delay);
            yield return new WaitForEndOfFrame();
            var frame=ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(LookSwitcher.Option("-orbitBoard"),name+".png"),frame.EncodeToPNG());
            Destroy(frame);
            Debug.Log($"ORBIT {name} arm={city.view.Arm:F3} fov={city.Lens.fieldOfView:F1} ortho={city.Lens.orthographic} state={city.player.State}");
        }
        IEnumerator Start()
        {
            Application.runInBackground=true;
            QualitySettings.vSyncCount=0;
            city=GetComponent<CoreCity>();
            var view=city.view;
            Debug.Log($"ORBIT {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height}");
            yield return Snap("spawn",2);
            city.Hud.enabled=false;
            view.Orbit(77,-8,3.2f);
            yield return Snap("street");
            yield return new WaitForSecondsRealtime(3);
            float begin=Time.realtimeSinceStartup;
            int frames=0;
            while(Time.realtimeSinceStartup-begin<6)
            {
                view.Orbit(77+60*(Time.realtimeSinceStartup-begin),8,4.5f);
                frames++;
                yield return null;
            }
            Debug.Log($"ORBIT fps={frames/(Time.realtimeSinceStartup-begin):F2}");
            view.Orbit(-74,8,2.85f);
            yield return Snap("male");
            city.kitSword.Equip(city.player,3);
            yield return Snap("jade");
            view.Orbit(-111,6,1.8f);
            yield return Snap("grip");
            city.Hero.position=new Vector3(-2,0,-5.3f);
            city.Climate.night=true;
            city.Climate.Set(Preset.A,Weather.Rain,Shot.Wide);
            view.Orbit(178,8,3.7f);
            yield return Snap("rain",4);
            city.Climate.night=false;
            city.Climate.Set(Preset.A,Weather.Snow,Shot.Wide);
            city.Hero.position=new Vector3(-2,0,-5.3f);
            view.Orbit(12,32,9.5f);
            yield return new WaitForSecondsRealtime(6);
            jump=true;
            yield return Snap("snow",.69f);
            yield return new WaitForSecondsRealtime(2);
            city.Climate.Set(Preset.A,Weather.Clear,Shot.Wide);
            city.Hero.position=new Vector3(-5.25f,0,1);
            view.Orbit(90,11,6);
            yield return Snap("wall",7);
            view.Toggle();
            yield return Snap("classic");
            Application.Quit();
        }
    }
}
#endif
