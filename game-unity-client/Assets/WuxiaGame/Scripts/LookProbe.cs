using System.Collections;
using System.IO;
using System.Globalization;
using EngineCore.Rendering;
using UnityEngine;
using UnityEngine.Rendering;

namespace WuxiaGame
{
    public sealed class LookProbe : MonoBehaviour
    {
        IEnumerator Start()
        {
            string folder = LookSwitcher.Option("-lookBoard");
            Directory.CreateDirectory(folder);
            Application.runInBackground = true;
            QualitySettings.vSyncCount = 0;
            var control = GetComponent<LookSwitcher>();
            yield return null;
            Debug.Log($"DEVICE {SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} {GraphicsSettings.currentRenderPipeline.name}");
            foreach (Preset style in System.Enum.GetValues(typeof(Preset)))
            {
                foreach (Shot shot in System.Enum.GetValues(typeof(Shot)))
                {
                    var weather = shot == Shot.Weather ? Weather.Rain : Weather.Clear;
                    control.Select(style, weather, shot);
                    yield return new WaitForSecondsRealtime(1.5f);
                    double start = Time.realtimeSinceStartupAsDouble;
                    int frame = Time.frameCount;
                    yield return new WaitForSecondsRealtime(3);
                    double elapsed = Time.realtimeSinceStartupAsDouble - start;
                    int frames = Time.frameCount - frame;
                    string id = $"{style}-{shot}";
                    string record = string.Format(CultureInfo.InvariantCulture, "CELL {0} {1} {2:F5} {3:F2}", id, frames, elapsed, frames / elapsed);
                    Debug.Log(record);
                    yield return new WaitForEndOfFrame();
                    var image = ScreenCapture.CaptureScreenshotAsTexture();
                    File.WriteAllBytes(Path.Combine(folder, id + ".png"), image.EncodeToPNG());
                    Destroy(image);
                }
                control.Select(style, Weather.Snow, Shot.Weather);
                yield return new WaitForSecondsRealtime(.5f);
                yield return new WaitForEndOfFrame();
                var snow = ScreenCapture.CaptureScreenshotAsTexture();
                File.WriteAllBytes(Path.Combine(folder, style + "-Snow.png"), snow.EncodeToPNG());
                Destroy(snow);
            }
            Application.Quit();
        }
    }
}
