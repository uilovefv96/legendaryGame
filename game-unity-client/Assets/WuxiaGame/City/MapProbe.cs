using System.Collections.Generic;
using System.Linq;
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
        // 每条 BFS 边都经过实际移动扫掠；沿父链双向重放，验证巡游能回到广场。
        void Patrol()
        {
            var map=city.Map;
            var start=new Vector2Int(0,-2);
            var parents=new Dictionary<Vector2Int,Vector2Int>{{start,start}};
            var queue=new Queue<Vector2Int>(); queue.Enqueue(start);
            var directions=new[]{Vector2Int.right,Vector2Int.left,Vector2Int.up,Vector2Int.down};
            Vector3 Point(Vector2Int v)=>new(v.x,0,v.y);
            bool CanMove(Vector2Int a,Vector2Int b)
            {
                var p=map.Move(Point(a),Point(b-a));
                return Mathf.Abs(p.x-b.x)<.001f && Mathf.Abs(p.z-b.y)<.001f;
            }
            while(queue.Count>0)
            {
                var a=queue.Dequeue();
                foreach(var d in directions)
                {
                    var b=a+d;
                    if(parents.ContainsKey(b)||!map.Sample(b.x,b.y,out _)||!CanMove(a,b)) continue;
                    parents.Add(b,a); queue.Enqueue(b);
                }
            }
            var targets=new List<Vector3>(map.areas.Select(a=>a.Center));
            targets.AddRange(map.bridges.Select(b=>new Vector3(b.x,0,b.z)));
            int steps=0;
            foreach(var target in targets)
            {
                var p=parents.Keys.OrderBy(v=>(Point(v)-target).sqrMagnitude).First();
                if((Point(p)-target).magnitude>5 || map.Nearest(Point(p))!=map.Nearest(target))
                    throw new InvalidDataException("巡游不可达："+target);
                while(p!=start)
                {
                    var next=parents[p];
                    if(!CanMove(p,next)) throw new InvalidDataException("巡游无法返回："+p);
                    p=next; steps+=2;
                }
            }
            foreach(var p in new[]{new Vector2(-91.9f,0),new Vector2(67.9f,0),new Vector2(0,-91.9f),new Vector2(0,67.9f)})
                if(map.Sample(p.x,p.y,out _)) throw new InvalidDataException("越界："+p);
            Debug.Log($"BFS areas={map.areas.Length} bridges={map.bridges.Length} nodes={parents.Count} roundTrip={steps}m");
        }

        IEnumerator Settle(Vector3 position)
        {
            city.Hero.position=position;
            city.Stream.Refresh();
            float end=Time.realtimeSinceStartup+15;
            int count=city.Map.areas.Count(a=>city.Stream.overview||(a.Center-position).magnitude<=city.Stream.loadRadius);
            while(city.Stream.Active<count)
            {
                if(Time.realtimeSinceStartup>end) throw new InvalidDataException("街区未就绪："+position);
                yield return null;
            }
            yield return null;
        }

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
            yield return Settle(city.Hero.position);
            Patrol();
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
            yield return Frame("overview",new Vector3(-12.57f,0,-12.57f),51,54,-45,Weather.Clear,Preset.A);
            city.Stream.overview=false;
            foreach(var code in new[]{"A08","A10","A03"})
            {
                yield return Settle(city.Map.areas.Single(a=>a.code==code).Center);
                Debug.Log($"STREAM {code} loads={city.Stream.Loads} unloads={city.Stream.Unloads} active={city.Stream.Active}");
            }
            if(city.Stream.Unloads<4) throw new InvalidDataException("未释放远区");
            yield return Frame("plaza",new Vector3(7.36f,0,41),7,30,-14,Weather.Clear,Preset.A);
            city.Stream.overview=true;
            yield return Settle(new Vector3(7.364f,1.35f,35.38f));
            yield return Frame("rain",city.Hero.position,8.5f,20,-24,Weather.Rain,Preset.A);
            city.Stream.overview=false;
            yield return Frame("snow",new Vector3(-56.28f,0,-72),10.5f,28,-20,Weather.Snow,Preset.A);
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
            city.Climate.Set(Preset.A,Weather.Clear,Shot.Wide);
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
            if(id=="snow") pos+=Vector3.up*2.5f;
            city.Climate.night=id=="rain";
            city.Climate.Set(preset,weather,Shot.Wide);
            var lens=city.Lens;
            lens.orthographicSize=size;
            lens.transform.rotation=Quaternion.Euler(pitch,yaw,0);
            lens.transform.position=pos+Vector3.up*(id=="overview"?1:1.5f)-lens.transform.forward*(id=="overview"?132:32);
            if(id=="overview") { RenderSettings.fogStartDistance=130; RenderSettings.fogEndDistance=330; }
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
