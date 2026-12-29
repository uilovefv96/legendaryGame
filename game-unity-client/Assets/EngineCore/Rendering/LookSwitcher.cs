using System;
using UnityEngine;
using UnityEngine.InputSystem;

namespace EngineCore.Rendering
{
    public enum Weather { Clear, Rain, Snow }
    public enum Shot { Wide, Closeup, Weather }
    public enum Preset { A, B, C }

    // 只分发选择，不持有任何场景资源。业务层负责把选择映射到配方。
    public sealed class LookSwitcher : MonoBehaviour
    {
        public bool directWeather;
        public bool blockWeatherT;
        public event Action<Preset, Weather, Shot> Changed;
        public Preset Style { get; private set; }
        public Weather Climate { get; private set; }
        public Shot CameraShot { get; private set; }

        public static string Option(string flag)
        {
            var args = Environment.GetCommandLineArgs();
            int index = Array.IndexOf(args, flag);
            return index >= 0 && index + 1 < args.Length ? args[index + 1] : null;
        }

        static T Read<T>(string key) where T : struct, Enum =>
            Enum.TryParse<T>(Option(key), true, out var value) && Enum.IsDefined(typeof(T), value) ? value : default;

        void Start() => Select(Read<Preset>("-stylePreset"), Read<Weather>("-weather"), Read<Shot>("-cameraShot"));

        public void Select(Preset style, Weather weather, Shot shot)
        {
            Style = style;
            Climate = weather;
            CameraShot = shot;
            Changed?.Invoke(style, weather, shot);
        }

        void Update()
        {
            var k = Keyboard.current;
            if (k == null) return;
            if (k.digit1Key.wasPressedThisFrame) Select(Preset.A, Climate, CameraShot);
            if (k.digit2Key.wasPressedThisFrame) Select(Preset.B, Climate, CameraShot);
            if (k.digit3Key.wasPressedThisFrame) Select(Preset.C, Climate, CameraShot);
            if (directWeather && k.rKey.wasPressedThisFrame) Select(Style, Weather.Clear, CameraShot);
            if (directWeather && !blockWeatherT && k.tKey.wasPressedThisFrame) Select(Style, Weather.Rain, CameraShot);
            if (directWeather && k.yKey.wasPressedThisFrame) Select(Style, Weather.Snow, CameraShot);
            if (!directWeather && !blockWeatherT && k.tKey.wasPressedThisFrame) Select(Style, (Weather)(((int)Climate + 1) % 3), CameraShot);
            if (k.vKey.wasPressedThisFrame) Select(Style, Climate, (Shot)(((int)CameraShot + 1) % 3));
        }
    }
}
