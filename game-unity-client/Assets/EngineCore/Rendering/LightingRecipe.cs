using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace EngineCore.Rendering
{
    [Serializable]
    public class LightingRecipe
    {
        public string id, sun, sky, mist;
        public float power, tilt, yaw, veil, bloom, exposure, contrast, saturation, lamp, wet;

        static Color Parse(string hex) => ColorUtility.TryParseHtmlString("#" + hex, out var c)
            ? c : throw new FormatException(hex);

        public void Apply(GameObject root, Weather weather)
        {
            bool rain = weather == Weather.Rain, snow = weather == Weather.Snow;
            var key = RenderSettings.sun;
            key.transform.localRotation = Quaternion.Euler(tilt, yaw, 0);
            key.color = rain ? Color.Lerp(Parse(sun), new Color(.66f,.8f,1), .7f) : Parse(sun);
            key.intensity = power * (rain ? .46f : snow ? .7f : 1);
            RenderSettings.ambientLight = Parse(sky) * (rain ? .73f : 1);
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogColor = Color.Lerp(Parse(mist), new Color(.6f,.72f,.86f), rain ? .65f : snow ? .8f : 0);
            RenderSettings.fogStartDistance = 17;
            RenderSettings.fogEndDistance = 17 + 1 / (veil + (snow ? .03f : rain ? .015f : 0));
            var profile = root.GetComponent<Volume>().profile;
            profile.TryGet(out Bloom glow);
            glow.intensity.Override(bloom);
            glow.highQualityFiltering.Override(Application.platform != RuntimePlatform.WebGLPlayer);
            if (!profile.TryGet(out ColorAdjustments grade)) grade = profile.Add<ColorAdjustments>();
            grade.postExposure.Override(exposure - (rain ? .35f : 0));
            grade.saturation.Override(saturation);
            grade.contrast.Override(contrast);
            grade.colorFilter.Override(rain ? new Color(.78f,.89f,1) : snow ? new Color(.87f,.94f,1) : Color.white);
            Debug.Log($"LOOK {id} {weather} {GraphicsSettings.currentRenderPipeline.name}");
        }
    }
}
