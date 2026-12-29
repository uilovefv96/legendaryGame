#if UNITY_STANDALONE_WIN
using System.Collections;
using System.IO;
using EngineCore.Rendering;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;

namespace WuxiaGame.WorldM1K
{
    // 仅 -riverReview 指定时运行，复用真实输入分支、运动状态机与流送，不依赖性能采样。
    sealed class RiverReview : MonoBehaviour
    {
        WorldM1KController world;
        string folder;
        IEnumerator KeyPress(Key key)
        {
            world.ProbeDriven = false;
            InputSystem.QueueStateEvent(Keyboard.current, new KeyboardState(key));
            yield return null;
            InputSystem.QueueStateEvent(Keyboard.current, new KeyboardState());
            yield return null;
            world.ProbeDriven = true;
            Debug.Log($"RIVER key={key} menu={world.FastTravelOpen} mounted={world.MountMode} pos={world.Hero.position:F3}");
        }
        IEnumerator Shot(int number, Vector3 eye, Vector3 focus, float fov)
        {
            world.Lens.transform.SetPositionAndRotation(eye,Quaternion.LookRotation(focus-eye));
            world.Lens.fieldOfView = fov;
            for (int i=0; i<5; ++i) yield return null;
            yield return new WaitForEndOfFrame();
            // 隐藏窗口的交换链可能没有内容，直接读取当前 Player 主相机的完整渲染目标。
            var previous = RenderTexture.active;
            RenderTexture.active = world.Lens.targetTexture;
            var frame = new Texture2D(1920,1080,TextureFormat.RGB24,false);
            frame.ReadPixels(new Rect(0,0,1920,1080),0,0);
            frame.Apply();
            RenderTexture.active = previous;
            File.WriteAllBytes(Path.Combine(folder,number+".jpg"),frame.EncodeToJPG(96));
            Debug.Log($"RIVER shot={number} {frame.width}x{frame.height} pos={world.Hero.position:F3} mount={world.MountMode}");
            Destroy(frame);
        }
        IEnumerator Start()
        {
            world = GetComponent<WorldM1KController>();
            world.HideHud = world.ProbeDriven = true;
            world.view.enabled = false;
            world.Lens.targetTexture = new RenderTexture(1920,1080,24) { antiAliasing=4 };
            folder = LookSwitcher.Option("-riverReview");
            Directory.CreateDirectory(folder);
            foreach (var bridge in WorldM1KData.Bridges)
            {
                int errors=0, openRails=0;
                for (int i=0;i<=256;i++)
                {
                    var p=bridge.DeckPoint(i/256f,0);
                    var rail=bridge.DeckPoint(i/256f,bridge.Width*.5f);
                    if (world.Map.Sample(rail.x,rail.z,out _)) openRails++;
                    if (!world.Map.Sample(p.x,p.z,out var y) || Mathf.Abs(y-p.y)>.01f) errors++;
                }
                Debug.Log($"RIVER bridge={bridge.Id} errors={errors} openRails={openRails}");
            }
            yield return KeyPress(Key.M);
            yield return KeyPress(Key.Digit1);
            yield return Shot(1,new Vector3(842,4.2f,105),new Vector3(846,5.3f,122),56);
            var pier=world.Map.Move(new Vector3(847,1.86f,119.8f),Vector3.right*20);
            Debug.Log($"RIVER pier={pier:F3}");
            var road = WorldM1KData.MainRoadPaths[0];
            for (int j=0;j<=14;j++)
            {
                if (j==3 || j==10) yield return KeyPress(Key.T);
                int steps=0;
                float apex=0;
                while (steps<1000)
                {
                    var dir=road[j]-world.Hero.position;
                    dir.y=0;
                    if (dir.magnitude<.32f) break;
                    world.StepSimulation(dir,1f/40,j==8 && steps is 0 or 28 or 56,-1,j==8);
                    world.Exploration.EvaluatePosition(world.Hero.position,.025f);
                    apex=Mathf.Max(apex,world.Hero.position.y);
                    if (++steps%12==0) yield return null;
                    if (j==8 && steps==84) yield return Shot(2,new Vector3(741,18,286),new Vector3(717,10,295),54);
                    if (j==11 && steps==85)
                    {
                        var p=world.Hero.position;
                        yield return Shot(6,p+new Vector3(6,3,4),p+new Vector3(-4,1,-2),55);
                    }
                }
                Debug.Log($"RIVER road={j} steps={steps} apex={apex:F2} pos={world.Hero.position:F3} poi={world.Exploration.DiscoveredCount} mounted={world.MountMode}");
                if (j==10) yield return Shot(5,new Vector3(963,216,8),new Vector3(704,0,272),62);
                if (j==10) yield return Shot(3,new Vector3(676,6.1f,350),new Vector3(655,11.8f,365),55);
                if (steps==1000) break;
            }
            yield return KeyPress(Key.M);
            yield return KeyPress(Key.Digit2);
            yield return Shot(4,new Vector3(479,9,433),new Vector3(495,11,465),58);

            for (int i=0;i<150;i++) world.StepSimulation(i<64 ? Vector3.forward : Vector3.zero,.025f,i is 0 or 28 or 56);
            Debug.Log($"RIVER roof={world.Hero.position:F3} airborne={world.Airborne}");
            for (int i=0;i<2;i++)
            {
                world.TeleportToWaystation(i,out var r);
                Debug.Log($"RIVER station={i} pass={r.Passed} delta={r.RayDeltaM:F4} poi={world.Exploration.IsDiscovered(i==0 ? 0 : 8)}");
            }
            var target=world.Lens.targetTexture;
            world.Lens.targetTexture=null;
            target.Release();
            Destroy(target);
            Application.Quit();
        }
    }
}
#endif
