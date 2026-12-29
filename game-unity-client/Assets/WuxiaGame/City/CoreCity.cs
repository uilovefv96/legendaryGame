using System.Collections;
using System;
using EngineCore;
using EngineCore.Rendering;
using EngineCore.World;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.AddressableAssets;
using UnityEngine.SceneManagement;
using UnityEngine.ResourceManagement.AsyncOperations;

namespace WuxiaGame.City
{
    public sealed class CoreCity : MonoBehaviour
    {
        [Serializable] class Catalogue { public LightingRecipe[] styles; }
        public TextAsset recipe;
        public Move[] forms;
        public Material lit, glow;
        public FollowCamera view;
        public Atlas Map {get;private set;}
        public ChunkStreamManager Stream {get;private set;}
        public OcclusionCutaway Cut {get;private set;}
        public WorldClimate Climate {get;private set;}
        public Transform Hero {get;private set;}
        public int Lights {get;private set;}
        public InkHud Hud {get;private set;}
        public Camera Lens {get;private set;}
        public MountController Mount {get;private set;}
        HumanoidMotor motor;
        public HumanoidCombatController player,enemy;
        CombatSet set;
        public SwordKit kitSword;
        float speed,streetLoad,streetUnload;
        public ShadowPatrol patrol;
        bool probe,ready;
        public Battle Battle {get;private set;}
        readonly CityContent content=new();
        public QingxiWorld Ferry {get;private set;}
        public bool Switching {get;private set;}
        static bool launched;
        CityKit kit;
        void OnDestroy()
        {
            Mount?.Dispose();
            Battle?.ReleaseMaterials();
            kit?.Dispose();
            content.Dispose();
        }
        public void Travel()
        {
            if(Switching) return;
            Switching=true;
            if(Ferry) { SceneManager.LoadSceneAsync("LinchuanCore4Chunk"); return; }
            // Single 场景由 Addressables 在 SceneManager 卸载时回收，失败句柄由发起方释放。
            Addressables.LoadSceneAsync("scene/qingxi",LoadSceneMode.Single).Completed+=op=>{
                if(op.Status==AsyncOperationStatus.Succeeded) return;
                Addressables.Release(op);
                Switching=false;
                Debug.LogError("清溪场景加载失败");
            };
        }
        public void TravelWorldM1K()
        {
            if(Switching) return;
            Switching=true;
            if(Application.CanStreamedLevelBeLoaded("WorldM1KGreybox"))
            {
                SceneManager.LoadSceneAsync("WorldM1KGreybox");
                return;
            }
            Addressables.LoadSceneAsync("scene/world_m1k_greybox",LoadSceneMode.Single).Completed+=op=>{
                if(op.Status==AsyncOperationStatus.Succeeded) return;
                Addressables.Release(op);
                Switching=false;
                Debug.LogError("M 级 1km 灰盒场景加载失败");
            };
        }
        void Swap(int id)=>StartCoroutine(player.body.Request(id,content.Actor(set.actors[id]),()=>kitSword.Equip(player,id)));
        static readonly string[] Labels={"持剑  ·  戒备","疾跑","轻功  ·  起跳","轻功  ·  腾空","轻功  ·  落地","青锋  ·  起云","青锋  ·  流风","青锋  ·  归雪","闪避","格挡","受击"};

        public HumanoidCombatController Spawn(int index,Vector3 position)
        {
            var actor=new GameObject(set.actors[index]).AddComponent<HumanoidCombatController>();
            actor.transform.position=position;
            actor.set=set; actor.map=Map; actor.view=view; actor.speed=speed;
            actor.body=actor.gameObject.AddComponent<CharacterSwapController>();
            actor.body.controller=content.Get<RuntimeAnimatorController>("combat/controller");
            actor.body.prefab=id=>content.Get<GameObject>("combat/actor/"+set.actors[id]);

            kitSword.Equip(actor,index);
            return actor;
        }

        IEnumerator Start()
        {
            var args=Environment.GetCommandLineArgs();
            if (LookSwitcher.Option("-lookBoard")!=null || Array.IndexOf(args,"-bench")>=0 || Array.IndexOf(args,"-studio")>=0)
            {
                enabled=false;
                UnityEngine.SceneManagement.SceneManager.LoadScene("LinchuanA03");
                yield break;
            }
            Hud=gameObject.AddComponent<InkHud>();
            if(gameObject.scene.name=="QingxiFerry") Ferry=gameObject.AddComponent<QingxiWorld>();
            Hud.Present(Ferry?"清溪渡口":"临川","加载中",0);
            if(!launched && !Ferry && (LookSwitcher.Option("-scene")=="worldm1k" || LookSwitcher.Option("-worldM1KBoard")!=null || Array.IndexOf(args,"-worldM1K")>=0))
            {
                launched=true;
                TravelWorldM1K();
                while(Switching) yield return null;
            }
            if(!launched && !Ferry && (LookSwitcher.Option("-scene")=="qingxi" || LookSwitcher.Option("-qingxiBoard")!=null))
            {
                launched=true;
                Travel();
                while(Switching) yield return null;
            }
            yield return content.Bootstrap();
            Map=JsonUtility.FromJson<Atlas>(content.Get<TextAsset>("city/meta").text);
            speed=JsonUtility.FromJson<Linchuan.World>(content.Get<TextAsset>("city/world").text).speed;
            Map.landing=new RoofSurface();
            if(!Ferry) foreach(var area in Map.areas) foreach(var item in area.instances)
                foreach(var roof in Map.roofs) if(roof.key==item.key)
                    Map.landing.Add(roof,area.Center+new Vector3(item.x,0,item.z),item.yaw);
            if(Ferry) yield return Ferry.Load(Map,content);
            kit=new CityKit(Map,content);
            if(Ferry) Ferry.Build(Map,content,kit);
            else
            {
                CanalBuilder.Build(kit,transform,Map);
                CanalBuilder.Lanterns(transform,Map,lit,glow);
            }
            set=JsonUtility.FromJson<CombatSet>(content.Get<TextAsset>("combat/moves").text);
            foreach(var track in set.moves) _=track.Hash;
            kitSword=new SwordKit(lit);
            yield return content.Actor(set.actors[0]);
            player=Spawn(0,Ferry?new Vector3(0,1.85f,-46):new Vector3(-1,0,-2));
#if UNITY_STANDALONE_WIN
            player.enforceStamina=!QingxiProbe.Cycling && LookSwitcher.Option("-qingxiBoard")==null && LookSwitcher.Option("-livingBoard")==null && LookSwitcher.Option("-orbitBoard")==null && LookSwitcher.Option("-combatBoard")==null && LookSwitcher.Option("-vfxBoard")==null;
#else
            player.enforceStamina=true;
#endif
            Hero=player.transform;
            Hero.rotation=Quaternion.Euler(0,Ferry?0:90,0);
            motor=Hero.gameObject.AddComponent<HumanoidMotor>();
            Mount=new MountController();
            Mount.Initialize(Hero,lit);
            player.OnCombatOrHit+=()=>Mount.NotifyCombatOrHit();
            Hud.combat=true;
            view.target=Hero; view.aimHeight=Map.aim; view.distance=52;
            Lens=view.GetComponent<Camera>();
            Lens.orthographicSize=4.4f;
            Lens.transform.rotation=Quaternion.Euler(Map.elevationDeg,-Map.azimuthDeg,0);
            if (LookSwitcher.Option("-mapBoard")==null && LookSwitcher.Option("-combatBoard")==null)
                view.EnableOrbit(-Map.azimuthDeg,Map.elevationDeg);
            if(Ferry) view.Orbit(4,9,4.5f);
            Lens.clearFlags=CameraClearFlags.Skybox;
            RenderSettings.skybox=new Material(Resources.Load<Shader>("InkSky"));
            Lens.backgroundColor=new Color(.31f,.42f,.46f);
            var mirror=gameObject.AddComponent<PlanarWater>();
            mirror.source=Lens; mirror.water=kit.water; mirror.height=Map.waterZM;
            Cut=gameObject.AddComponent<OcclusionCutaway>();
            Cut.player=Hero; Cut.view=Lens;
            Stream=gameObject.AddComponent<ChunkStreamManager>();
            Stream.player=Hero;
            bool web=Application.platform==RuntimePlatform.WebGLPlayer;
            if(web) { Stream.loadRadius=38; Stream.unloadRadius=46; }
            Stream.enabled=false;
            if(!Ferry) foreach(var area in Map.areas)
                Stream.RegisterAsync(area.code,area.Center,done=>kit.Begin(area,this,done),()=>kit.Release(area));
            float radius=Stream.loadRadius;
            Stream.loadRadius=5;
            while(!Ferry && Stream.Active==0) { Stream.Refresh(); yield return null; }
            Climate=gameObject.AddComponent<WorldClimate>();
            Climate.player=Hero;
            Climate.looks=JsonUtility.FromJson<Catalogue>(Resources.Load<TextAsset>("Looks").text).styles;
            Climate.Board=LookSwitcher.Option("-mapBoard")!=null;

            var sky=new GameObject("Weather").transform;
            sky.SetParent(Hero,false);
            Climate.snow=Atmosphere.Precipitation(sky,new Material(glow){color=Color.white},web?260:800,false);
            Climate.rain=Atmosphere.Precipitation(sky,new Material(glow){color=new Color(.6f,.68f,.75f)},web?320:1200,true);
            foreach (var ps in new[]{Climate.rain,Climate.snow})
            {
                bool rain=ps==Climate.rain;
                ps.Stop(true,ParticleSystemStopBehavior.StopEmittingAndClear);
                var main=ps.main;
                main.maxParticles=web?800:3200;
                main.startSpeed=rain?16:2.2f;
                main.startLifetime=rain?.44f:3;
                main.startSize=rain?.012f:.023f;
                if(!rain) ps.GetComponent<ParticleSystemRenderer>().sharedMaterial=new Material(Resources.Load<Shader>("Flake"));
                if (rain) ps.transform.localRotation=Quaternion.Euler(76,0,0);
            }
            var looks=gameObject.AddComponent<LookSwitcher>();
            looks.directWeather=true;
            looks.blockWeatherT=true;
            looks.Changed+=Climate.Set;
            if(Ferry)
            {
                var style=Climate.looks[0];
                style.saturation=-8; style.contrast=6; style.bloom=.42f;
                Climate.clearSunAngles=new Vector2(36,-42);
            }
            ready=true;
            yield return new WaitForEndOfFrame();
            if(!Ferry) Debug.Log("READY A03");
            if(web) yield return new WaitForSecondsRealtime(.6f);
            streetLoad=Stream.loadRadius=radius;
            streetUnload=Stream.unloadRadius;
            Stream.enabled=!Ferry;
            yield return content.Actor(set.actors[4]);
            if(!content.Get<GameObject>("combat/actor/"+set.actors[4])) yield break;
            enemy=Spawn(4,Ferry?new Vector3(-2,22.4f,52):new Vector3(1,0,-2));
            enemy.transform.rotation=Quaternion.Euler(0,-90,0);
            enemy.opponent=player; player.opponent=enemy;
#if UNITY_WEBGL
            if(Application.absoluteURL.StartsWith("http://127.0.0.1:") && Application.absoluteURL.EndsWith("?districtQA"))
                yield return DistrictProof();
#endif
#if UNITY_STANDALONE_WIN
            if (LookSwitcher.Option("-orbitBoard")!=null)
            {
                probe=true;
                enemy.gameObject.SetActive(false);
                yield return content.Actor(set.actors[3]);
                gameObject.AddComponent<OrbitProbe>();
                yield break;
            }
            if (Climate.Board) { enemy.gameObject.SetActive(false); gameObject.AddComponent<MapProbe>(); }
            probe=LookSwitcher.Option("-combatBoard")!=null;
            if(probe)
            {
                for(int i=1;i<4;i++) yield return content.Actor(set.actors[i]);
                gameObject.AddComponent<CombatProbe>();
                yield break;
            }
#endif
            if(Climate.Board) yield break;
            if(!Ferry) patrol=gameObject.AddComponent<ShadowPatrol>();
            if(patrol) patrol.Init(this);
            gameObject.AddComponent<CitySound>().Init(this);
            kitSword.Cloud(player);
            Battle=new Battle(this,GetComponent<CitySound>());
            if(Ferry) Ferry.Arm(this);
            Hud.Bind(this);
            for(int i=1;i<4;i++)
            {
                yield return content.Actor(set.actors[i]);
                if(!content.Get<GameObject>("combat/actor/"+set.actors[i])) yield break;
            }
            Battle.Crowd=gameObject.AddComponent<StreetLife>();
            Battle.Crowd.Populate(this,Ferry?Ferry.Plan.people:null);
#if UNITY_STANDALONE_WIN
            if(QingxiProbe.Cycling) { yield return QingxiProbe.Cycle(this);yield break; }
#endif
            if(Ferry) Ferry.Ready(this);
#if UNITY_STANDALONE_WIN
            // 实机路线复核从主城正常启动，先核实街坊站位再走与 F9 相同的地图入口。
            if (!launched && !Ferry && LookSwitcher.Option("-riverReview") != null)
            {
                launched = true;
                var crowd = Battle.Crowd;
                int walkable = 0;
                for (int i = 0; i < crowd.Count; ++i)
                {
                    var p = crowd.Person(i).position;
                    if (Map.Sample(p.x, p.z, out float y) && Mathf.Abs(p.y - y) < .1f) walkable++;
                    else Debug.LogWarning($"RIVER NPC {i} pos={p:F3} ground={y:F3}");
                }
                Debug.Log($"RIVER CoreCity NPC walkable={walkable}/{crowd.Count}");
                TravelWorldM1K();
                yield break;
            }
            if(LookSwitcher.Option("-vfxBoard")!=null) gameObject.AddComponent<VfxProbe>();
#endif
#if UNITY_STANDALONE_WIN
            if(LookSwitcher.Option("-livingBoard")!=null)
            {
                probe=true;
                gameObject.AddComponent<LivingProbe>();
            }
#endif
        }

#if UNITY_WEBGL
        // 本地离线验收入口：逐区停在可走面，沿用正常取景、流式加载和 HUD。
        IEnumerator DistrictProof()
        {
            probe=true;
            enemy.gameObject.SetActive(false);
            foreach(var area in Map.areas)
            {
                var point=area.Center;
                bool found=false;
                for(int r=0;r<=8&&!found;r++)
                for(int z=-r;z<=r&&!found;z++)
                for(int x=-r;x<=r;x++)
                {
                    if(!Map.Sample(area.x+x,area.z+z,out float height)) continue;
                    point=new Vector3(area.x+x,height,area.z+z);
                    found=true;
                    break;
                }
                if(!found) throw new InvalidOperationException(area.code);
                Hero.position=point;
                float timeout=Time.realtimeSinceStartup+20;
                while(!area.lamps[0].light || !area.lamps[0].light.gameObject.activeInHierarchy)
                {
                    if(Time.realtimeSinceStartup>timeout) throw new InvalidOperationException(area.code);
                    yield return null;
                }
                yield return new WaitForSecondsRealtime(1.1f);
                Debug.Log($"DISTRICT {area.code} {Map.Nearest(Hero.position)} active={Stream.Active} unloads={Stream.Unloads}");
                yield return new WaitForSecondsRealtime(1);
            }
            enemy.gameObject.SetActive(true);
            probe=false;
        }
#endif

        void Duel()
        {
            var k=Keyboard.current;
            var mouse=Mouse.current;
            if(k!=null)
            {
                for(int i=0;i<4;i++) if(k[Key.F1+i].wasPressedThisFrame) Swap(i);
                if(k.tKey.wasPressedThisFrame) Mount?.ToggleMount(player.Free && !player.Paused);
            }
            var input=motor.ReadMovement();
            Vector3 dir=Quaternion.Euler(0,Lens.transform.eulerAngles.y,0)*new Vector3(input.x,0,input.y);
            bool attack=mouse?.leftButton.wasPressedThisFrame==true;
            bool jumpPressed=k?.spaceKey.wasPressedThisFrame==true || k?.jKey.wasPressedThisFrame==true;
            bool glideHold=k?.spaceKey.isPressed==true || k?.jKey.isPressed==true;
            if(Mount!=null && Mount.IsMounted)
            {
                if(jumpPressed) Mount.NotifyQinggongJump();
                else if(attack || k?.qKey.wasPressedThisFrame==true || k?.eKey.wasPressedThisFrame==true) Mount.NotifyCombatOrHit();
            }
            if(Mount!=null)
            {
                player.speed=Mount.IsMounted?MountController.MountSpeed:speed;
                player.MountSeatOffsetY=Mount.SaddleHeight;
                Mount.Tick(Mount.IsMounted && dir.sqrMagnitude>.01f?MountController.MountSpeed:0f,Time.deltaTime);
            }
            var d=enemy?Hero.position-enemy.transform.position:Vector3.zero; d.y=0;
            if((attack || k?.fKey.isPressed==true) && d.magnitude<3 && d.magnitude>.01f && player.Free)
            {
                Hero.rotation=Quaternion.LookRotation(-d);
                dir=Vector3.zero;
            }
            if(Battle!=null) Battle.Tick(dir,attack,k,jumpPressed,glideHold);
            else player.Tick(dir,attack,k?.shiftKey.wasPressedThisFrame==true,jumpPressed,k?.fKey.isPressed==true,glideHold);
            if(patrol) patrol.Tick();
            if(Ferry && Battle!=null) Ferry.Fight(this);
        }

        void Update()
        {
            if(!ready) return;
            if(Keyboard.current?.f8Key.wasPressedThisFrame==true) Travel();
            if(Keyboard.current?.f9Key.wasPressedThisFrame==true) TravelWorldM1K();
            if(Switching) return;
            if(Ferry && Battle!=null) Ferry.SelectEnemy(this);
            if(!Climate.Board && !probe) Duel();
            Hud.Present(Map.Nearest(Hero.position),player.body.Loading?"换装中":player.body.Failed?"加载失败 请重试":Labels[(int)player.State],player.Phase);
            view.airborne=player.State is CombatMotion.Jump or CombatMotion.Air;
            view.mounted=Mount!=null && Mount.IsMounted;
            view.gliding=player.Gliding;
            // 登高后分帧补齐全城，回到街面再按原半径释放；不绕过流送预算。
            if(!Climate.Board && Stream.enabled)
            {
                if(Hero.position.y>=4.5f) { Stream.loadRadius=230; Stream.unloadRadius=240; }
                else if(Hero.position.y<2) { Stream.loadRadius=streetLoad; Stream.unloadRadius=streetUnload; }
            }
            if(!Climate.Board && view.enabled) Cut.bypass=!view.Classic;
            Lights=Map.Illuminate(Hero.position,Climate.LampScale);
        }
    }
}
