using UnityEngine;
using EngineCore;

namespace WuxiaGame.City
{
    public sealed class SwordKit
    {
        readonly Material steel,brass,wrap,cyan,red,gold;
        readonly Mesh blade=new();
        public SwordKit(Material lit)
        {
            Material Metal(Color color,float shine) { var m=new Material(lit){color=color}; m.SetFloat("_Smoothness",shine); return m; }
            steel=Metal(new Color(.74f,.91f,1),.85f);
            brass=Metal(new Color(.95f,.64f,.24f),.7f);
            wrap=Metal(new Color(.14f,.06f,.04f),.3f);
            Material Glow(Color c)
            {
                var m=new Material(Resources.Load<Shader>("BladeLight"));
                m.SetColor("_Tint",c);
                return m;
            }
            cyan=Glow(new Color(.13f,1.6f,2.9f)); red=Glow(new Color(3,.26f,.07f)); gold=Glow(new Color(4,1.9f,.26f));
            // 双刃菱形截面，沿握柄局部 Y 轴延伸，末端收尖。
            var v=new Vector3[9];
            var triangles=new System.Collections.Generic.List<int>();
            for(int i=0;i<4;i++)
            {
                var axis=Quaternion.Euler(0,90*i,0)*Vector3.right*(i%2==0?.033f:.009f);
                v[i]=Vector3.up*.13f+axis;
                v[i+4]=Vector3.up*.99f+axis*.67f;
                int j=(i+1)%4;
                triangles.AddRange(new[]{i,j,i+4,j,j+4,i+4,i+4,j+4,8});
            }
            v[8]=Vector3.up*1.18f;
            blade.vertices=v; blade.triangles=triangles.ToArray(); blade.RecalculateNormals();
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
            void Part(float y,Vector3 size,Material material,PrimitiveType shape=PrimitiveType.Cube)
            {
                var part=GameObject.CreatePrimitive(shape);
                Object.Destroy(part.GetComponent<Collider>());
                part.transform.SetParent(sword,false);
                part.transform.localScale=size; part.transform.localPosition=Vector3.up*y;
                part.GetComponent<Renderer>().sharedMaterial=material;
            }
            // 圆柄避免方角穿过弯曲的手指；Cylinder 的原始高度为 2。
            Part(0,new Vector3(.032f,.13f,.032f),wrap,PrimitiveType.Cylinder);
            Part(.13f,new Vector3(.205f,.032f,.046f),brass);
            Part(-.135f,new Vector3(.046f,.014f,.046f),brass,PrimitiveType.Cylinder);
            for(int i=-2;i<=2;i++) Part(i*.05f,new Vector3(.034f,.0025f,.034f),brass,PrimitiveType.Cylinder);
            TrailRenderer Trail(float y,Material material)
            {
                var tip=new GameObject("Edge").transform;
                tip.SetParent(sword,false); tip.localPosition=Vector3.up*y;
                var t=tip.gameObject.AddComponent<TrailRenderer>();
                t.sharedMaterial=material; t.minVertexDistance=.012f; t.emitting=false;
                t.startColor=Color.white; t.endColor=Color.clear;
                return t;
            }
            actor.trail=Trail(.97f,id==2||id==4?red:cyan);
            actor.trim=Trail(1.15f,gold);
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
