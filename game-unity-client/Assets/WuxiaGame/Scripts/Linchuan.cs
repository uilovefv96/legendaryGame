using EngineCore.Rendering;
using System;
using System.Linq;
using UnityEngine;
using EngineCore;

namespace WuxiaGame
{
    public sealed class Linchuan : MonoBehaviour
    {
        [Serializable] public class Hero { public string id; public float x, yaw; public Color color; }
        [Serializable] public class Recipe
        {
            public string area;
            public float viewSize, snowRate;
            public Vector2 limits;
            public Hero[] heroes;
        }
        [Serializable] public class World { public float elevationDeg, azimuthDeg, pxPerMeter, speed, aimHeight; }
        public TextAsset recipe;
        public Move[] forms;
        public Material lit, glow;
        public FollowCamera view;
        Recipe config;
        World world;
        IHud hud;
        HumanoidMotor motor;
        ActionPlayer player;
        int next;
        bool impact, demo;
        [Serializable] class Catalogue { public LightingRecipe[] styles; }
        Catalogue looks;
        StreetProps props;
        Material pavement;
        ParticleSystem rain, snow;
        bool showcase;
        event Action<float> Pose;

        static T Local<T>(string key) where T : UnityEngine.Object => UnityEngine.AddressableAssets.Addressables.LoadAssetAsync<T>(key=="world"?"city/world":"studio/"+key).WaitForCompletion()
            ?? throw new InvalidOperationException("请先运行 sync-assets.ps1：" + key);

        Material LightInk(Color color) => new Material(glow) { color = color };

        void Start()
        {
            config = JsonUtility.FromJson<Recipe>(recipe.text);
            world = JsonUtility.FromJson<World>(Local<TextAsset>("world").text);
            transform.rotation = Quaternion.Euler(0, world.azimuthDeg, 0);
            var party = new GameObject("Party").transform;
            party.SetParent(transform, false);
            motor = party.gameObject.AddComponent<HumanoidMotor>();
            player = party.gameObject.AddComponent<ActionPlayer>();
            view.target = party;
            view.aimHeight = world.aimHeight;
            view.transform.localRotation = Quaternion.Euler(world.elevationDeg, 0, 0);
            view.GetComponent<Camera>().orthographicSize = config.viewSize;
            var overlay = gameObject.AddComponent<InkHud>();
            hud = overlay;
            showcase = LookSwitcher.Option("-lookBoard") != null;
            overlay.enabled = !showcase;

            // 底图已烘焙正交投影，铺回水平面时只展开俯角造成的纵向压缩。
            var street = Local<Texture2D>("street");
            var ground = GameObject.CreatePrimitive(PrimitiveType.Quad);
            ground.transform.SetParent(transform, false);
            ground.transform.localRotation = Quaternion.Euler(90, 0, 0);
            float sin = Mathf.Sin(world.elevationDeg * Mathf.Deg2Rad);
            ground.transform.localScale = new Vector3(street.width, street.height / sin, 1) / world.pxPerMeter;
            ground.transform.localPosition = Vector3.forward * world.aimHeight / Mathf.Tan(world.elevationDeg * Mathf.Deg2Rad);
            pavement = new Material(Resources.Load<Shader>("Courtyard")) { mainTexture = street };
            ground.GetComponent<Renderer>().sharedMaterial = pavement;
            props = new StreetProps(transform, lit, glow);
            looks = JsonUtility.FromJson<Catalogue>(Resources.Load<TextAsset>("Looks").text);
            foreach (var hero in config.heroes) Spawn(party, hero);
            snow = Atmosphere.Precipitation(transform, LightInk(Color.white), config.snowRate, false);
            rain = Atmosphere.Precipitation(transform, LightInk(new Color(.58f,.69f,.78f)), 3200, true);
            gameObject.AddComponent<LookSwitcher>().Changed += ApplyLook;
#if UNITY_STANDALONE_WIN
            demo = Environment.GetCommandLineArgs().Contains("-bench");
            if (showcase) gameObject.AddComponent<LookProbe>(); else if (demo) gameObject.AddComponent<DesktopProbe>();
#endif
            player.Play(forms[next++]);
        }

        void ApplyLook(Preset style, Weather weather, Shot shot)
        {
            var look = looks.styles[(int)style];
            look.Apply(gameObject, weather);
            props.Illuminate(look, weather);
            Shader.SetGlobalFloat("_InkStyle", (int)style);
            Shader.SetGlobalFloat("_Wet", weather == Weather.Rain ? 1 : look.wet);
            Shader.SetGlobalFloat("_Veil", 1 / (RenderSettings.fogEndDistance - RenderSettings.fogStartDistance));
            Shader.SetGlobalColor("_MistColor", RenderSettings.fogColor.linear);
            pavement.mainTexture = Local<Texture2D>(weather == Weather.Snow ? "street" : "clear");
            rain.gameObject.SetActive(weather == Weather.Rain);
            snow.gameObject.SetActive(weather == Weather.Snow);
            if (weather != Weather.Clear)
            {
                var system = weather == Weather.Rain ? rain : snow;
                system.Simulate(6);
                system.Play();
            }
            // 唯一游戏机位读世界契约；其余两档仅作材质与天气评审。
            bool portrait = shot == Shot.Closeup, wide = shot == Shot.Wide;
            view.aimHeight = portrait ? 1.465f : wide ? world.aimHeight : .95f;
            view.transform.localRotation = Quaternion.Euler(portrait ? 10 : wide ? world.elevationDeg : 24, 0, 0);
            view.GetComponent<Camera>().orthographicSize = portrait ? .535f : wide ? config.viewSize : 2.16f;
        }

        void Spawn(Transform party, Hero hero)
        {
            var root = new GameObject(hero.id).transform;
            root.SetParent(party, false);
            root.localPosition = Vector3.right * hero.x;
            root.localRotation = Quaternion.Euler(0, hero.yaw, 0);
            var model = Instantiate(Local<GameObject>(hero.id), root);
            var silk = new Material(Local<Material>(hero.id + "Silk")) { shader = Resources.Load<Shader>("Silk") };
            foreach (var r in model.GetComponentsInChildren<Renderer>()) r.sharedMaterial = silk;
            var bones = model.GetComponentsInChildren<Transform>();
            // 当前双侠为命名骨架，按局部静止姿态演武，不假设与正式骨架骨序相同。
            Transform Bone(string key) => bones.First(t => t.name == key);
            var spine = Bone("spine_02");
            var turn = Quaternion.AngleAxis(hero.x < 0 ? -7 : 7, Vector3.up);
            spine.rotation = root.rotation * turn * Quaternion.Inverse(root.rotation) * spine.rotation;
            var sword = props.Sword(root);
            foreach (var side in new[] { "r", "l" })
            {
                var arm = Bone("upperarm_" + side);
                var rest = arm.localRotation;
                var wrist = Bone("hand_" + side);
                var offset = root.InverseTransformDirection(wrist.position - arm.position);
                var forward = side == "r" ? .42f : .12f;
                var target = new Vector3(Mathf.Sign(offset.x)*.19f, -1, forward);
                var relaxed = Quaternion.FromToRotation(offset, target);
                var basis = Quaternion.Inverse(arm.parent.rotation) * root.rotation;
                Pose += w =>
                {
                    var swing = Quaternion.AngleAxis(side == "r" ? -25*w : 5*w,Vector3.right);
                    arm.localRotation = basis * swing * relaxed * Quaternion.Inverse(basis) * rest;
                    if (side != "r") return;
                    sword.position = wrist.position + root.TransformDirection((swing * relaxed * offset.normalized) * .048f);
                    sword.localRotation = swing * Quaternion.FromToRotation(Vector3.up, new Vector3(.42f,-.86f,.65f));
                };
            }
            var arc = Atmosphere.Arc(root, LightInk(hero.color));
            Pose += w =>
            {
                arc.gameObject.SetActive(demo || player.Phase < 1);
                arc.localRotation = Quaternion.Euler(0, 35 * w, 0);
                arc.localScale = Vector3.one * player.Current.radius;
            };
        }

        void Update()
        {
            motor.PreviewMove(motor.ReadMovement(), world.speed, config.limits);
            if (player.Phase >= 1 && (demo || motor.AttackPressed))
            {
                player.Play(forms[next]);
                next = (next + 1) % forms.Length;
                impact = false;
            }
            if (!impact && player.Phase >= .5f)
            {
                player.Impact(view);
                impact = true;
            }
            Pose(Mathf.Sin(player.Phase * Mathf.PI));
            hud.Present(config.area, player.Current.state, player.Phase);
        }
    }
}
