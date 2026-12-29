using UnityEngine;
using EngineCore;

namespace WuxiaGame.City
{
    public sealed class SwordKit
    {
        readonly Material steel,cyan,red,gold;
        readonly Mesh blade;
        public SwordKit(Material lit)
        {
            blade=Resources.Load<GameObject>("Qingfeng").GetComponentInChildren<MeshFilter>().sharedMesh;
            steel=new Material(lit);
            steel.SetTexture("_BaseMap",Resources.Load<Texture2D>("QingfengAlbedo"));
            steel.SetTexture("_BumpMap",Resources.Load<Texture2D>("QingfengNormal"));
            steel.SetTexture("_MetallicGlossMap",Resources.Load<Texture2D>("QingfengMetallic"));
            steel.EnableKeyword("_NORMALMAP");
            steel.EnableKeyword("_METALLICSPECGLOSSMAP");
            steel.SetFloat("_Smoothness",.86f);
            Material Glow(Color c)
            {
                var m=new Material(Resources.Load<Shader>("BladeLight"));
                m.SetColor("_Tint",c);
                return m;
            }
            cyan=Glow(new Color(.13f,1.6f,2.9f)); red=Glow(new Color(3,.26f,.07f)); gold=Glow(new Color(4,1.9f,.26f));
        }

        public void Cloud(HumanoidCombatController actor)
        {
            var ps=Object.Instantiate(actor.sparks,actor.transform);
            ps.transform.localPosition=Vector3.up*.1f;
            var main=ps.main;
            main.startLifetime=.42f;
            main.startSpeed=new ParticleSystem.MinMaxCurve(.45f,2.2f);
            main.startSize=.18f;
            var shape=ps.shape;
            shape.shapeType=ParticleSystemShapeType.Circle;
            shape.radius=.22f;
            ps.transform.localRotation=Quaternion.Euler(90,0,0);
            ps.GetComponent<ParticleSystemRenderer>().sharedMaterial=cyan;
            actor.Started+=move=>{ if(move==CombatMotion.Jump) ps.Emit(32); };
        }

        public void Equip(HumanoidCombatController actor,int id)
        {
            var body=actor.body;
            if(body.Index==id) return;
            body.Select(id,"Socket_Weapon_R");
            var sword=new GameObject("青锋").transform;
            sword.SetParent(body.Grip,false);
            // 右手挂点的 -Y 指向虎口。握轴已在母版校准，这里只把护手向掌根收 8 mm。
            float metersToLocal=1f/body.Grip.lossyScale.y;
            sword.SetLocalPositionAndRotation(Vector3.up*(.008f*metersToLocal),Quaternion.Euler(0,0,180));
            sword.localScale=Vector3.one*metersToLocal;
            sword.gameObject.AddComponent<MeshFilter>().sharedMesh=blade;
            sword.gameObject.AddComponent<MeshRenderer>().sharedMaterial=steel;
            TrailRenderer Trail(float y,Material material)
            {
                var tip=new GameObject("Edge").transform;
                tip.SetParent(sword,false); tip.localPosition=Vector3.up*y;
                var t=tip.gameObject.AddComponent<TrailRenderer>();
                t.sharedMaterial=material; t.minVertexDistance=.012f; t.emitting=false;
                t.startColor=Color.white; t.endColor=Color.clear;
                return t;
            }
            actor.trail=Trail(.65f,id==2||id==4?red:cyan);
            actor.trim=Trail(.80f,gold);
            if(!actor.sparks)
            {
                var ps=new GameObject("Sparks").AddComponent<ParticleSystem>();
                ps.transform.SetParent(actor.transform,false);
                ps.Stop(true,ParticleSystemStopBehavior.StopEmittingAndClear);
                var main=ps.main; main.loop=false; main.simulationSpace=ParticleSystemSimulationSpace.World;
                main.startLifetime=.22f; main.startSpeed=new ParticleSystem.MinMaxCurve(1,5); main.startSize=.037f;
                var emission=ps.emission; emission.enabled=false;
                var shape=ps.shape; shape.shapeType=ParticleSystemShapeType.Sphere; shape.radius=.07f;
                var r=ps.GetComponent<ParticleSystemRenderer>(); r.sharedMaterial=gold;
                r.renderMode=ParticleSystemRenderMode.Stretch; r.lengthScale=3; r.velocityScale=.024f;
                actor.sparks=ps;
            }
            actor.Bind();
            Debug.Log($"EQUIP {id} {body.Rig.name} {body.controller.name}");
        }
    }
}
