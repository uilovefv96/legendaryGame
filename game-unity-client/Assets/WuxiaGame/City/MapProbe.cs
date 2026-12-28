using System.Collections;
using System.IO;
using System.Globalization;
using EngineCore.Rendering;
using UnityEngine;
using UnityEngine.Rendering;

namespace WuxiaGame.City
{
    public sealed class MapProbe : MonoBehaviour
    {
        CoreCity city;
        string folder;
        IEnumerator Start()
        {
            folder=LookSwitcher.Option("-mapBoard");
            Directory.CreateDirectory(folder);
            Application.runInBackground=true;
            QualitySettings.vSyncCount=0;
            city=GetComponent<CoreCity>();
            city.view.enabled=false;
            city.Hud.enabled=false;
            city.Stream.overview=true;
            city.Stream.Refresh();
            yield return null;
            Debug.Log($"MAP {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} {GraphicsSettings.currentRenderPipeline.name} chunks={city.Stream.Active} lights={city.Lights}");
            foreach(var b in city.Map.bridges)
            {
                var p=new Vector3(b.x,0,b.z-b.length*.5f-.8f);
                float peak=0,step=0;
                for (int i=0;i<256;i++)
                {
                    var q=city.Map.Move(p,Vector3.forward*((b.length+1.6f)/256));
                    peak=Mathf.Max(peak,q.y); step=Mathf.Max(step,Mathf.Abs(q.y-p.y)); p=q;
                }
                bool blocked=!city.Map.Sample(b.x+b.width*.5f+1,b.z,out _);
                if (Mathf.Abs(p.z-b.z-b.length*.5f-.8f)>.01f || Mathf.Abs(peak-b.rise-b.baseHeight)>.005f || !blocked || step>.03f)
                    throw new InvalidDataException($"桥面验收失败 {p} {peak} {step} {blocked}");
                Debug.Log($"BRIDGE {b.x:F3} {b.z:F3} peak={peak:F3} step={step:F4} blocked={blocked}");
            }
            yield return Frame("overview",new Vector3(-4,0,-20),37,49,-45,Weather.Clear,Preset.A);
            city.Stream.overview=false;
            city.Hero.position=new Vector3(-38,0,-36);
            city.Stream.Refresh();
            yield return null;
            city.Hero.position=new Vector3(-4,0,-20);
            city.Stream.Refresh();
            if(city.Stream.Unloads==0 || city.Stream.Active!=city.Map.areas.Length)
                throw new InvalidDataException("远端街区未卸载或回载");
            Debug.Log($"STREAM loads={city.Stream.Loads} unloads={city.Stream.Unloads} active={city.Stream.Active}");
            yield return Frame("plaza",new Vector3(0,0,-1),5.6f,31,-18,Weather.Clear,Preset.C);
            yield return Frame("rain",new Vector3(0,0,-1),5.4f,26,-17,Weather.Rain,Preset.B);
            var stone=city.Map.bridges[1];
            yield return Frame("snow",new Vector3(stone.x,stone.rise,stone.z),7,26,-48,Weather.Snow,Preset.A);
            var behind=new Vector3(-2.8f,0,2.3f);
            city.Cut.bypass=true;
            yield return Frame("solid",behind,4.2f,45,-45,Weather.Clear,Preset.A);
            city.Cut.bypass=false;
            yield return Frame("cut",behind,4.2f,45,-45,Weather.Clear,Preset.A);
            if (city.Cut.Fade<.99f) throw new InvalidDataException("未触发透视");
            // 从 A01 一侧跨越两区中垂线，沿木廊桥中轴向北走到 A03。
            var bridge=city.Map.bridges[0];
            city.Hero.position=new Vector3(bridge.x,0,-16);
            string from=city.Map.Nearest(city.Hero.position);
            city.Climate.Set(Preset.B,Weather.Clear,Shot.Wide);
            city.Hud.enabled=true;
            city.view.enabled=true;
            city.Lens.orthographicSize=6;
            city.Lens.transform.rotation=Quaternion.Euler(45,-45,0);
            yield return new WaitForSecondsRealtime(1);
            double start=Time.realtimeSinceStartupAsDouble;
            int frame=Time.frameCount;
            while(city.Hero.position.z<bridge.z-.001f)
            {
                var p=city.Hero.position;
                city.Hero.position=city.Map.Move(p,Vector3.forward*Mathf.Min(bridge.z-p.z,2*Time.deltaTime));
                if(Time.realtimeSinceStartupAsDouble-start>7) throw new InvalidDataException("跨区阻挡 "+p);
                yield return null;
            }
            string to=city.Map.Nearest(city.Hero.position);
            if (from==to) throw new InvalidDataException("未跨区");
            Debug.Log($"WALK {from} -> {to} y={city.Hero.position.y:F3} loads={city.Stream.Loads} unloads={city.Stream.Unloads}");
            yield return Save("walk",frame,start);
            Application.Quit();
        }

        IEnumerator Frame(string id,Vector3 pos,float size,float pitch,float yaw,Weather weather,Preset preset)
        {
            city.Hero.position=id=="overview"?new Vector3(0,0,-2):pos;
            city.Climate.Set(preset,weather,Shot.Wide);
            var lens=city.Lens;
            lens.orthographicSize=size;
            lens.transform.rotation=Quaternion.Euler(pitch,yaw,0);
            lens.transform.position=pos+Vector3.up*(id=="overview"?1:1.5f)-lens.transform.forward*(id=="overview"?78:32);
            if(id=="overview") RenderSettings.fogEndDistance=260;
            yield return new WaitForSecondsRealtime(1);
            int frame=Time.frameCount;
            double start=Time.realtimeSinceStartupAsDouble;
            yield return new WaitForSecondsRealtime(2);
            yield return Save(id,frame,start);
        }

        IEnumerator Save(string id,int frame,double start)
        {
            double elapsed=Time.realtimeSinceStartupAsDouble-start;
            Debug.Log(string.Format(CultureInfo.InvariantCulture,"SHOT {0} {1:F2} fade={2:F2} areas={3} lights={4}",id,(Time.frameCount-frame)/elapsed,city.Cut.Fade,city.Stream.Active,city.Lights));
            yield return new WaitForEndOfFrame();
            var shot=ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(folder,id+".png"),shot.EncodeToPNG());
            Destroy(shot);
        }
    }
}
