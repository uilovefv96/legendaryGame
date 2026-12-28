using System.Collections;
using System.IO;
using UnityEngine;

namespace WuxiaGame
{
    public sealed class DesktopProbe : MonoBehaviour
    {
        IEnumerator Start()
        {
            Application.runInBackground = true;
            QualitySettings.vSyncCount = 0;
            yield return new WaitForSecondsRealtime(4);
            float start = Time.realtimeSinceStartup;
            int frame = Time.frameCount;
            yield return new WaitForSecondsRealtime(10);
            float elapsed = Time.realtimeSinceStartup - start;
            int frames = Time.frameCount - frame;
            Debug.Log($"BENCH {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} {frames} frames {elapsed:F4}s {frames / elapsed:F2} FPS");
            yield return new WaitForEndOfFrame();
            var shot = ScreenCapture.CaptureScreenshotAsTexture();
            for (int q = 92; q >= 12; q -= 4)
            {
                var data = shot.EncodeToJPG(q);
                if (data.Length > 250000) continue;
                string path = Path.Combine(Path.GetTempPath(), "LinchuanA03.jpg");
                File.WriteAllBytes(path, data);
                Debug.Log($"CAPTURE {path} {data.Length}");
                Application.Quit(0);
                yield break;
            }
            Application.Quit(1);
        }
    }
}
