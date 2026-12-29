using UnityEngine;
using UnityEngine.InputSystem;
using EngineCore.Rendering;

namespace EngineCore.World
{
    public sealed class WorldClimate : MonoBehaviour
    {
        public Transform player;
        public LightingRecipe[] looks;
        public ParticleSystem rain, snow;
        public bool night;
        public Vector2 clearSunAngles=new(48,-38);
        public float LampScale { get; private set; }
        public Weather Current { get; private set; }
        public Preset Style { get; private set; }
        float wet, white;
        Vector4 sky;
        public bool Board { get; set; }

        public void Set(Preset style, Weather weather, Shot shot)
        {
            Current=weather;
            Style=style;
            var recipe=looks[(int)style];
            recipe.Apply(gameObject,weather);
            var sun=RenderSettings.sun;
            bool raining=weather==Weather.Rain, snowing=weather==Weather.Snow;
            sun.transform.rotation=Quaternion.Euler(raining?52:snowing?46:clearSunAngles.x,clearSunAngles.y,0);
            sun.intensity=night?.35f:raining?1.75f:snowing?1.65f:2.4f;
            sun.shadowStrength=raining?.55f:snowing?.68f:.82f;
            if (night) sun.color=new Color(.42f,.59f,1);
            RenderSettings.ambientLight*=night?.31f:raining?1.34f:.83f;
            RenderSettings.fogMode=raining?FogMode.ExponentialSquared:FogMode.Linear;
            RenderSettings.fogDensity=.014f;
            RenderSettings.fogStartDistance=snowing?26:38;
            RenderSettings.fogEndDistance=snowing?95:120;
            if (night) RenderSettings.fogColor*=.38f;
            LampScale=(night?1.7f:raining?1.75f:snowing?1.25f:.65f);
            Shader.SetGlobalFloat("_InkStyle", (int)style);
            Shader.SetGlobalFloat("_Storm",raining?1:0);
            rain.gameObject.SetActive(raining);
            snow.gameObject.SetActive(snowing);
            if (raining || snowing)
            {
                var system=raining?rain:snow;
                system.Simulate(3);
                system.Play();
            }
            Tick(Board?100:0);
        }

        void Tick(float delta)
        {
            var goal=new Vector4(Current==Weather.Rain?1:0,Current==Weather.Snow?1:0,night?1:0,0);
            sky=Vector4.Lerp(sky,goal,1-Mathf.Exp(-3*delta));
            Shader.SetGlobalVector("_SkyClimate",sky);
            float rate=Current==Weather.Rain?.25f:Current==Weather.Snow?.18f:.14f;
            wet=Mathf.MoveTowards(wet,Current==Weather.Rain?.85f:Current==Weather.Snow?.25f:0,rate*delta);
            white=Mathf.MoveTowards(white,Current==Weather.Snow?.94f:0,rate*delta);
            Shader.SetGlobalFloat("_WeatherWetness",wet);
            Shader.SetGlobalFloat("_WeatherSnowAmount",white);
        }

        void Update()
        {
            var k=Keyboard.current;
            if (k!=null && !Board)
            {
                if (k.nKey.wasPressedThisFrame) { night=!night; Set(Style,Current,Shot.Wide); }
            }
            Tick(Time.deltaTime);
        }
    }
}
