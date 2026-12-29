using EngineCore;
using EngineCore.World;
using UnityEngine;

namespace WuxiaGame.City
{
    public sealed class StreetLife : MonoBehaviour
    {
        // 前八位驻广场，余下分驻两门、府衙和桥头。
        static readonly (int model,string color,int x,int z,int dx,int dz)[] Roles={
            (0,"418A87",3,-3,5,0),(1,"C56A54",5,-2,-3,-2),(0,"84435B",3,-1,4,0),
            (3,"ACBAC9",6,-4,-4,1),(2,"364865",8,-2,2,4),(1,"D9BC87",7,-1,3,-2),
            (0,"DFE4CE",0,-4,-4,1),(3,"665985",4,-5,0,-10),(4,"314E56",20,-35,0,11),
            (1,"88BCC8",7,42,0,-12),(0,"875735",-56,-53,0,12),(3,"A1BD85",-3,9,-3,-7),
            (2,"872F37",-55,-33,0,12),(1,"7084AB",34,-1,0,11),(4,"574E63",-18,31,0,11),
            (2,"AC8162",-23,-45,0,11)
        };
        class Walker
        {
            public HumanoidCombatController actor;
            public StreetPath route;
            public Vector3 home,end;
            public float wait;
            public bool returning;
        }
        readonly Walker[] people=new Walker[Roles.Length];
        CoreCity city;
        Mesh hat;
        public bool Posing;
        public int Count {get;private set;}
        public Transform Person(int i)=>people[i].actor.transform;
        static Color Dye(string hex)
        {
            ColorUtility.TryParseHtmlString("#"+hex,out var c);
            return c;
        }
        // 一份双面竹笠网格，缩小后作金冠；共用场景底材和属性块。
        static Mesh Hat()
        {
            const int n=24;
            const int back=n+1;
            var vertices=new Vector3[back*2];
            var indices=new int[n*6];
            vertices[n]=vertices[n+back]=Vector3.up*.19f;
            for(int i=0;i<n;i++)
            {
                vertices[i]=vertices[i+back]=Quaternion.Euler(0,360f*i/n,0)*Vector3.forward*.35f;
                int j=i*6;
                indices[j]=n; indices[j+3]=n+back;
                indices[j+1]=i; indices[j+5]=i+back;
                indices[j+2]=(i+1)%n; indices[j+4]=indices[j+2]+back;
            }
            var mesh=new Mesh{vertices=vertices,triangles=indices};
            mesh.RecalculateNormals();
            return mesh;
        }
        public void Populate(CoreCity owner,QingxiRecipe.Person[] village=null)
        {
            city=owner;
            hat=Hat();
            for(int i=0;i<Roles.Length;i++)
            {
                var r=Roles[i];
                var role=village?[i];
                int model=role?.model??r.model;
                int weapon=role?.sword??i%3;
                int head=role?.hat??(i%4<2?i%4+1:0);
                var nav=new StreetPath(city.Map);
                var home=role?.start??nav.Nearest(new Vector3(r.x,0,r.z));
                var actor=city.Spawn(model,home);
                if(role!=null) actor.name=role.name;
                if(!actor.body.Rig.GetComponentInChildren<SkinnedMeshRenderer>().sharedMaterial.HasProperty("_Robe"))
                    Debug.LogError("母版未绑定染色材质："+r.model);
                actor.transform.rotation=Quaternion.Euler(0,245+31*(i%3),0);
                actor.speed=1.04f+.12f*(i%6);
                var look=actor.gameObject.AddComponent<CharacterTintAndVariant>();
                if(role!=null) look.Apply(Dye(role.colors[0]),Dye(role.colors[1]),Dye(role.colors[2]),role.scale);
                else look.Apply(Dye(r.color),Dye(i%2==0?"CBA969":"657E91"),Dye(i%3==0?"335369":"543A47"),.94f+.008f*i);
                var sword=actor.body.Grip.Find("青锋");
                if(weapon==0) sword.gameObject.SetActive(false);
                else if(weapon==1) look.Attach(sword,"Socket_Back_Weapon",new Vector3(0,0,-.09f),Quaternion.Euler(0,0,37));
                if(head!=0)
                {
                    var item=new GameObject(head==1?"竹笠":"金冠");
                    item.AddComponent<MeshFilter>().sharedMesh=hat;
                    var renderer=item.AddComponent<MeshRenderer>();
                    renderer.sharedMaterial=city.lit;
                    var block=new MaterialPropertyBlock();
                    block.SetColor("_BaseColor",Dye(head==1?"96653D":"E2B96C"));
                    renderer.SetPropertyBlock(block);
                    look.Attach(item.transform,"Socket_Head_Crown",Vector3.zero,Quaternion.identity,head==1?1:.26f);
                }
                actor.body.Rig.Play(actor.Track.Hash,0,i*.061f);
                people[i]=new Walker{actor=actor,route=nav,home=home,end=role?.end??nav.Nearest(home+new Vector3(r.dx,0,r.dz)),wait=1+i*.33f};
                Count++;
            }
            Debug.Log($"CROWD count={Count}");
        }
        void OnDestroy(){ if(hat) Destroy(hat); }
        void Update()
        {
            for(int i=0;i<Count;i++)
            {
                var w=people[i];
                var a=w.actor;
                Vector3 p=a.transform.position,goal=w.returning?w.home:w.end;
                var v=Vector3.zero;
                if(!Posing && (w.wait-=Time.deltaTime)<=0)
                {
                    if((goal-p).sqrMagnitude<.04f || (city.Ferry && new Vector2(goal.x-p.x,goal.z-p.z).sqrMagnitude<.04f))
                    {
                        w.returning=!w.returning;
                        w.wait=1.6f+.33f*(i%7);
                    }
                    else if(city.Ferry)
                    {
                        var d=goal-p;d.y=0;
                        v=d.normalized;
                        if(!city.Map.Sample(p.x+v.x*.25f,p.z+v.z*.25f,out _)) { w.returning=!w.returning;w.wait=1;v=Vector3.zero; }
                    }
                    else v=w.route.Steer(p,goal,a.speed)/a.speed;
                }
                a.Tick(v);
                a.body.Rig.speed=a.Free && a.State==CombatMotion.Run?a.speed/3.2f:.83f+i*.023f;
            }
        }
    }
}
