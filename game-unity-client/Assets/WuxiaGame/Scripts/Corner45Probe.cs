using System.Collections;
using System.IO;

using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace WuxiaGame
{
    // 仅挂在独立验收场景；显式带 -qingxiVisual 路径时才按固定镜位截图并退出。
    public sealed class Corner45Probe : MonoBehaviour
    {
        public Material mist;
        public RenderPipelineAsset flagship;
        public GameObject valleyMist;
        IEnumerator Start()
        {
            QualitySettings.renderPipeline=flagship;QualitySettings.lodBias=.78f;
            // 反射只保留能映入近岸的景物，复用日光照明，避免再绘制四级阴影。
            yield return null;
            foreach(var reflection in Camera.allCameras)
            {
                if(reflection.name!="Canal reflection"||!reflection.targetTexture)continue;
                reflection.GetUniversalAdditionalCameraData().renderShadows=false;
                reflection.farClipPlane=38;
            }
            var args=System.Environment.GetCommandLineArgs();int index=System.Array.IndexOf(args,"-qingxiVisual");
            if(System.Array.IndexOf(args,"-mist")>=0) RenderSettings.skybox=mist;
            if(index<0||index+1>=args.Length)yield break;
            string dir=args[index+1];Directory.CreateDirectory(dir);

            GetComponent<Camera>().GetUniversalAdditionalCameraData().renderPostProcessing=true;
            Vector3[] eyes={new(0,.2f,-32),new(0,1.4f,-18),new(1.7f,.52f,-14.3f),new(-6,.2f,-23),new(6,1.4f,-16),new(-3,2,-24)};
            Vector3[] targets={new(0,4,0),new(0,4.7f,-12),new(1.8f,.6f,-12),new(-9,0,-17),new(14,7,2),new(1,3,0)};
            var end=new WaitForEndOfFrame();
            for(int i=0;i<eyes.Length;i++)
            {
                transform.position=eyes[i];transform.LookAt(targets[i]);
                for(int warm=0;warm<24;warm++)yield return end;
                var image=ScreenCapture.CaptureScreenshotAsTexture();
                File.WriteAllBytes(Path.Combine(dir,$"view-{i+1:00}.png"),image.EncodeToPNG());
                Destroy(image);
            }
            Application.Quit();
        }
    }
}
