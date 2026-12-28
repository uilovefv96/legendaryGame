using System;
using EngineCore;
using EngineCore.Rendering;
using EngineCore.World;
using UnityEngine;
using UnityEngine.InputSystem;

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
        HumanoidMotor motor;
        public HumanoidCombatController player,enemy;
        CombatSet set;
        public SwordKit kitSword;
        float speed,decision=2.5f;
        int tactic;
        bool probe;
        static readonly string[] Labels={"持剑  ·  戒备","疾跑","轻功  ·  起跳","轻功  ·  腾空","轻功  ·  落地","青锋  ·  起云","青锋  ·  流风","青锋  ·  归雪","闪避","格挡","受击"};

        public HumanoidCombatController Spawn(int index,Vector3 position)
        {
            var actor=new GameObject(set.actors[index]).AddComponent<HumanoidCombatController>();
            actor.transform.position=position;
            actor.set=set; actor.map=Map; actor.view=view; actor.speed=speed;
            actor.body=actor.gameObject.AddComponent<CharacterSwapController>();
            actor.body.controller=Resources.Load<RuntimeAnimatorController>("Local/Combat/Shared");
            actor.body.prefab=id=>Resources.Load<GameObject>("Local/Combat/"+set.actors[id]);
            actor.body.surface=Resources.Load<Shader>("Silk");
            kitSword.Equip(actor,index);
            return actor;
        }

        void Start()
        {
            var args=Environment.GetCommandLineArgs();
            if (LookSwitcher.Option("-lookBoard")!=null || Array.IndexOf(args,"-bench")>=0 || Array.IndexOf(args,"-studio")>=0)
            {
                enabled=false;
                UnityEngine.SceneManagement.SceneManager.LoadScene("LinchuanA03");
                return;
            }
            Map=JsonUtility.FromJson<Atlas>(Resources.Load<TextAsset>("Local/City/city").text);
            speed=JsonUtility.FromJson<Linchuan.World>(Resources.Load<TextAsset>("Local/world").text).speed;
            var kit=new CityKit(Map);
            CanalBuilder.Build(kit,transform,Map);
            CanalBuilder.Lanterns(transform,Map,lit,glow);
            set=JsonUtility.FromJson<CombatSet>(Resources.Load<TextAsset>("Local/Combat/moves").text);
            kitSword=new SwordKit(lit);
            player=Spawn(0,new Vector3(-1,0,-2));
            Hero=player.transform;
            Hero.rotation=Quaternion.Euler(0,90,0);
            enemy=Spawn(4,new Vector3(1,0,-2));
            enemy.transform.rotation=Quaternion.Euler(0,-90,0);
            enemy.opponent=player; player.opponent=enemy;
            motor=Hero.gameObject.AddComponent<HumanoidMotor>();
            Hud=gameObject.AddComponent<InkHud>(); Hud.combat=true;
            view.target=Hero; view.aimHeight=Map.aim; view.distance=52;
            Lens=view.GetComponent<Camera>();
            Lens.orthographicSize=4.4f;
            Lens.transform.rotation=Quaternion.Euler(Map.elevationDeg,-Map.azimuthDeg,0);
            Lens.clearFlags=CameraClearFlags.SolidColor;
            Lens.backgroundColor=new Color(.31f,.42f,.46f);
            var mirror=gameObject.AddComponent<PlanarWater>();
            mirror.source=Lens; mirror.water=kit.water; mirror.height=Map.waterZM;
            Cut=gameObject.AddComponent<OcclusionCutaway>();
            Cut.player=Hero; Cut.view=Lens;
            Stream=gameObject.AddComponent<ChunkStreamManager>();
            Stream.player=Hero;
            foreach(var area in Map.areas) Stream.Register(area.Center,()=>area.Load(kit,transform));
            Stream.Refresh();
            Climate=gameObject.AddComponent<WorldClimate>();
            Climate.player=Hero;
            Climate.looks=JsonUtility.FromJson<Catalogue>(Resources.Load<TextAsset>("Looks").text).styles;
            Climate.Board=LookSwitcher.Option("-mapBoard")!=null;
            bool web=Application.platform==RuntimePlatform.WebGLPlayer;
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
            looks.Changed+=Climate.Set;
#if UNITY_STANDALONE_WIN
            if (Climate.Board) { enemy.gameObject.SetActive(false); gameObject.AddComponent<MapProbe>(); }
            probe=LookSwitcher.Option("-combatBoard")!=null;
            if(probe) gameObject.AddComponent<CombatProbe>();
#endif
        }

        void Duel()
        {
            var k=Keyboard.current;
            var mouse=Mouse.current;
            if(k!=null)
            {
                for(int i=0;i<4;i++) if(k[Key.F1+i].wasPressedThisFrame) kitSword.Equip(player,i);
            }
            var input=motor.ReadMovement();
            Vector3 dir=Quaternion.Euler(0,-Map.azimuthDeg,0)*new Vector3(input.x,0,input.y);
            bool attack=motor.AttackPressed || mouse?.leftButton.wasPressedThisFrame==true;
            var d=Hero.position-enemy.transform.position; d.y=0;
            if((attack || mouse?.rightButton.isPressed==true) && d.magnitude<3 && d.magnitude>.01f && player.Free)
            {
                Hero.rotation=Quaternion.LookRotation(-d);
                dir=Vector3.zero;
            }
            player.Tick(dir,attack,k?.shiftKey.wasPressedThisFrame==true,k?.jKey.wasPressedThisFrame==true,mouse?.rightButton.isPressed==true);
            // 离线陪练：离开警戒圈返回广场巡逻，接近后留出观察和反击时间。
            decision-=Time.deltaTime;
            var move=Vector3.zero;
            bool strike=false,guard=false;
            if(enemy.Free || enemy.State==CombatMotion.Block)
            {
                if(d.magnitude>6)
                {
                    var patrol=new Vector3(1+Mathf.Sin(Time.time*.9f)*2,0,-2)-enemy.transform.position;
                    move=Vector3.ClampMagnitude(patrol,.42f);
                    decision=1.4f;
                }
                else
                {
                    if(d.sqrMagnitude>.001f) enemy.transform.rotation=Quaternion.LookRotation(d);
                    if(d.magnitude>1.85f) move=d.normalized*.62f;
                    else if(decision<=0) { tactic++; decision=2.8f; strike=tactic%3!=0; }
                    guard=tactic>0 && tactic%3==0 && decision>1.8f;
                }
            }
            enemy.Tick(move,strike,block:guard);
        }

        void Update()
        {
            if(!Climate.Board && !probe) Duel();
            Hud.Present("临川  ·  "+Map.Nearest(Hero.position),Labels[(int)player.State],player.Phase);
            Lights=Map.Illuminate(Hero.position,Climate.LampScale);
        }
    }
}
