using EngineCore;
using UnityEngine;
using UnityEngine.InputSystem;
using static UnityEngine.Mathf;

namespace WuxiaGame.City
{
    // 离线演武。复用三式姿势，特殊招式独立结算，不能再次触发普通接触窗。
    public sealed class Battle
    {
        public sealed class Target
        {
            public HumanoidCombatController actor;
            public Renderer skin;
            public Material material;
            public float maximum=100,hp=100,flash,reset;
            public bool swept;
            public Vector3 Position=>actor.transform.position;
        }
        public struct Popup { public Vector3 point; public string text; public float time; public bool critical; }
        public readonly Popup[] Numbers=new Popup[16];
        public readonly Target[] Enemies=new Target[3];
        public readonly float[] Remaining=new float[6];
        public readonly float[] Duration={.35f,8,4,1,.32f,.2f};
        public readonly float[] Cost={0,48,26,14,12,0};
        public StreetLife Crowd;
        public float Health=100,Energy=100,ComboTime;
        public int Combo;
        readonly CoreCity city;
        readonly CombatEffects fx;
        readonly CitySound sound;
        static readonly int Flash=Shader.PropertyToID("_HitFlash");
        int number,stage;
        float dash,recovery;
        Vector3 heading;
        public void ReleaseMaterials()
        {
            foreach(var enemy in Enemies) Object.Destroy(enemy.material);
        }
        public Battle(CoreCity c,CitySound audio)
        {
            city=c; sound=audio;
            fx=c.gameObject.AddComponent<CombatEffects>();
            fx.Init(c.Lens,Resources.Load<Material>("SlashArcHDR"));
            for(int i=0;i<Enemies.Length;i++)
            {
                var a=i==0?c.enemy:c.Spawn(4,new Vector3(2.4f,0,i==1?-4:0));
                a.transform.forward=Vector3.left;
                Enemies[i]=new Target{actor=a,skin=a.body.Rig.GetComponentInChildren<SkinnedMeshRenderer>()};
                var skin=Enemies[i].skin;
                Enemies[i].material=skin.sharedMaterial=new Material(skin.sharedMaterial);
                a.Slash+=form=>fx.Slash(a.transform,form);
            }
            c.player.Slash+=form=>fx.Slash(c.Hero,form);
            c.player.Started+=motion=>{
                if(motion==CombatMotion.Dodge) Spend(3);
                if(motion==CombatMotion.Jump) Spend(4);
                if(motion==CombatMotion.Block) Spend(5);
                if(c.player.Striking) Spend(0);
            };
            c.player.Impact+=guard=>{
                if(!guard)
                {
                    foreach(var e in Enemies) if(e.actor==c.player.opponent) Hit(e,c.player.State==CombatMotion.Third?34:19);
                }
                else fx.Impact(c.enemy.transform.position);
            };
            foreach(var e in Enemies) if(c.Ferry || e.actor==c.enemy) e.actor.Impact+=guard=>{
                fx.Impact(c.Hero.position);
                if(!guard) { Health=Max(0,Health-12); recovery=3; }
            };
        }
        void Hit(Target target,int damage)
        {
            target.hp=Max(0,target.hp-damage);
            target.reset=1.2f; target.flash=.16f;
            if(city.patrol && target==Enemies[0]) city.patrol.Interrupt();
            fx.Impact(target.Position);
            Combo++; ComboTime=4;
            Numbers[number]=new Popup{point=target.Position+Vector3.up*1.92f,time=Time.time,
                critical=damage>=34,text=damage switch{68=>"68",42=>"42",34=>"34",_=>"19"}};
            number=(number+1)%Numbers.Length;
        }
        void Spend(int id)
        {
            Energy-=Cost[id]; Remaining[id]=Duration[id];
        }
        bool Can(int id)=>Remaining[id]<=0 && Energy>=Cost[id];
        public bool Cast(int id)
        {
            var actor=city.player;
            if((id!=1 && id!=2) || !Can(id) || !actor.Free || actor.Paused) return false;
            var origin=city.Hero.position;
            Spend(id);
            if(id==2)
            {
                actor.Cast(CombatMotion.Second);
                heading=city.Hero.forward;
                dash=.32f; stage=0;
                foreach(var e in Enemies) e.swept=false;
                fx.Wave(origin,city.Hero.rotation);
                return true;
            }
            actor.Cast(CombatMotion.Third);
            var center=city.enemy.transform.position;
            if((center-origin).sqrMagnitude>144) center=origin+city.Hero.forward*2;
            fx.Seal(center);
            sound.Thunder(center);
            Vector3 last=origin+Vector3.up*1.24f;
            foreach(var e in Enemies)
            {
                if((e.Position-center).sqrMagnitude>16) continue;
                var point=e.Position+Vector3.up;
                fx.Chain(last,point);
                fx.Chain(point+Vector3.up*6+Vector3.right*.8f,point);
                last=point;
                Hit(e,68);
                e.actor.Recoil((e.Position-center).normalized*.48f,.08f);
            }
            actor.StopFor(.08f);
            city.view.Shake(.135f);
            return true;
        }
        void Sweep(float dt)
        {
            if(!city.player.Special) { dash=0; return; }
            var h=city.Hero;
            var before=h.position;
            float step=Min(dt,dash);
            var delta=heading*(step*15);
            h.position=city.Map.landing.Move(city.Map,before,delta,false,out _);
            dash-=step;
            while(stage<3 && dash<=.32f-stage*.11f) fx.Slash(h,stage++,true);
            var path=h.position-before;
            foreach(var e in Enemies)
            {
                var d=e.Position-before;
                if(e.swept || (d-path*Clamp01(Vector3.Dot(path,d)/Max(.0001f,path.sqrMagnitude))).sqrMagnitude>2.25f) continue;
                e.swept=true;
                Hit(e,42);
                e.actor.Recoil(heading*1.65f,.055f);
                city.view.Shake(.068f);
            }
        }
        public void Tick(Vector3 direction,bool attack,Keyboard keys,bool jumpPressed=false,bool glideHold=false)
        {
#if UNITY_STANDALONE_WIN
            long baseline=Measure?System.GC.GetAllocatedBytesForCurrentThread():0;
#endif
            float dt=Time.deltaTime;
            for(int i=0;i<Remaining.Length;i++) Remaining[i]=Max(0,Remaining[i]-dt);
            if((ComboTime-=dt)<=0) Combo=0;
            if((recovery-=dt)<=0) Health=Min(100,Health+dt*5);
            Energy=Min(100,Energy+dt*7);
            if(keys?.qKey.wasPressedThisFrame==true) Cast(1);
            if(keys?.eKey.wasPressedThisFrame==true) Cast(2);
            if(dash>0) Sweep(dt);
            var a=city.player;
            bool wantJump=jumpPressed || keys?.jKey.wasPressedThisFrame==true;
            bool wantGlide=glideHold || keys?.jKey.isPressed==true;
            a.Tick(direction,attack && (Can(0)||a.Striking),Can(3)&&keys?.shiftKey.wasPressedThisFrame==true,
                Can(4)&&wantJump,(a.State==CombatMotion.Block||Can(5))&&keys?.fKey.isPressed==true,wantGlide);
            foreach(var e in Enemies)
            {
                if(!city.Ferry && e.actor!=city.enemy) e.actor.Tick(Vector3.zero);
                if((e.reset-=dt)<=0 && e.hp<=0) e.hp=e.maximum;
                if(e.flash<=0) continue;
                e.flash=Max(0,e.flash-dt);
                e.material.SetFloat(Flash,e.flash/.16f);
            }
#if UNITY_STANDALONE_WIN
            if(Measure) Allocated+=System.GC.GetAllocatedBytesForCurrentThread()-baseline;
#endif
        }
#if UNITY_STANDALONE_WIN
        public bool Measure;
        public long Allocated;
#endif
    }
}
