using System.Collections;
using System.Collections.Generic;
using EngineCore;
using EngineCore.World;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using static UnityEngine.Mathf;

namespace WuxiaGame.City
{
    public sealed class QingxiWorld : MonoBehaviour
    {
        public QingxiRecipe Plan {get;private set;}
        readonly HashSet<string> keys=new();
        readonly List<Obstacle> blocks=new();
        readonly List<Transform> boats=new();
        readonly List<Object> owned=new();
        readonly bool[] alert=new bool[3],back=new bool[3];
        readonly Vector3[] homes={new(-2,22.4f,52),new(-8.5f,22.4f,50),new(4.5f,22.4f,49.5f)};
        readonly Vector3[] ends={new(2,22.4f,55.5f),new(-5.5f,22.4f,54.5f),new(3,22.4f,53.5f)};
        float nextAttack,previousShadow;
        int turn;
        UniversalRenderPipelineAsset pipeline;
        TerrainData data;
        CityKit kit;
        Atlas map;
        bool web;
        float Height(float x,float z)=>data.GetInterpolatedHeight(x/240+.5f,z/240+.5f)-4;
        float Slope(float x,float z)=>data.GetSteepness(x/240+.5f,z/240+.5f);
        internal IEnumerator Load(Atlas world,CityContent content)
        {
            web=Application.platform==RuntimePlatform.WebGLPlayer;
            map=world;
            content.Request<TextAsset>("qx/qingxi");
            content.Request<TerrainData>("qx/QingxiTerrainData");
            foreach(var id in QingxiRecipe.Leaves) content.Request<Texture2D>("qx/leaf_"+id);
            foreach(var id in QingxiRecipe.Rocks) content.Request<TextAsset>("qx/"+id);
            foreach(var id in new[]{"QingxiTerrain","Waterfall","FoliageCard"}) content.Request<Material>("qx/"+id);
            if(!web) content.Request<Material>("qx/QingxiDecal");
            yield return content.WaitAll();
            Plan=JsonUtility.FromJson<QingxiRecipe>(content.Get<TextAsset>("qx/qingxi").text);
            foreach(var site in Plan.pieces)
                if(site.id is not (2 or 3 or 17) && keys.Add(site.key)) content.Request<TextAsset>("city/mesh/"+site.key);
            yield return content.WaitAll();
            map.left=map.south=-120;map.right=map.north=120;
            map.waterZM=0;map.bedZM=-1.85f;
            map.waterways=new[]{new Channel{nodes=Plan.nodes}};
            map.bridges=new[]{new Bridge{x=-4,z=-26,length=11.6f,width=7,baseHeight=2.1f,rise=1.05f,rail=.22f},
                new Bridge{x=54,z=-32,length=10.4f,width=3.52f,baseHeight=2.1f,rise=1.35f,rail=.34f}};
            data=content.Get<TerrainData>("qx/QingxiTerrainData");
            map.terrainHeight=Height; map.terrainSlopeDeg=Slope;
            map.blocks=System.Array.Empty<Obstacle>();
            var areas=new List<District>();
            foreach(var (name,x,z) in new[]{("清溪渡口",0,-46),("风雨廊桥",-4,-26),("清溪醉月楼",8,2),("东岸市集",34,-10),("竹韵茶寮",6,20),("听瀑亭",-22,36),("幽篁伏击坪",-2,52),("青云古刹",4,80),("悬崖钟亭",-18,84)})
                areas.Add(new District{name=name,x=x,z=z,instances=System.Array.Empty<Piece>(),lamps=System.Array.Empty<Fixture>()});
            map.areas=areas.ToArray();
            map.areas[0].lamps=Plan.lamps;
            foreach(var l in Plan.lamps) l.z+=46;
        }
        internal void Build(Atlas world,CityContent content,CityKit cityKit)
        {
            kit=cityKit;
            foreach(var key in keys) kit.Include(key,content.Get<TextAsset>("city/mesh/"+key));
            foreach(var key in QingxiRecipe.Rocks) kit.Include(key,content.Get<TextAsset>("qx/"+key));
            var land=Terrain.CreateTerrainGameObject(data);
            land.layer=FollowCamera.EnvironmentLayer;
            land.transform.position=new Vector3(-120,-4,-120);
            var t=land.GetComponent<Terrain>();
            t.materialTemplate=content.Get<Material>("qx/QingxiTerrain");
            t.heightmapPixelError=web?6:2;t.basemapDistance=web?140:260;t.drawInstanced=true;
            if(!web)
            {
                pipeline=(UniversalRenderPipelineAsset)GraphicsSettings.currentRenderPipeline;
                previousShadow=pipeline.shadowDistance; pipeline.shadowDistance=110;
                for(int i=0;i<Plan.decals.Length;i++)
                {
                    var d=new GameObject("地表贴花").AddComponent<DecalProjector>();
                    d.material=content.Get<Material>("qx/QingxiDecal");
                    d.transform.SetPositionAndRotation(Plan.decals[i],Quaternion.Euler(i>=12&&i<15?0:90,0,0));
                    d.size=new Vector3(3,3,6);d.uvScale=Vector2.one*.5f;
                    int quadrant=i<4?2:i<12?3:i<15?1:0;
                    d.uvBias=new Vector2(quadrant%2,quadrant/2)*.5f;
                }
            }
            map.areas[0].Load(kit,transform);
            var lights=new Material(GetComponent<CoreCity>().glow){color=new Color(2.9f,.68f,.15f)};
            owned.Add(lights);
            foreach(var lamp in Plan.lamps)
            {
                if(lamp.height>4 || lamp.height<1.5f) continue;
                float baseY=Height(lamp.x,lamp.light.transform.position.z);
                if(baseY<0 || lamp.height-baseY>3) continue;
                kit.Strip(transform,"灯柱",4,8,(t,k)=>new Vector3(lamp.x+.065f*Cos(2*PI*t),k==0?baseY:lamp.height,lamp.light.transform.position.z+.065f*Sin(2*PI*t)),"704324");
                var fire=GameObject.CreatePrimitive(PrimitiveType.Sphere);
                Destroy(fire.GetComponent<Collider>());
                fire.transform.position=lamp.light.transform.position;
                fire.transform.localScale=new Vector3(.25f,.36f,.25f);
                fire.GetComponent<Renderer>().sharedMaterial=lights;
            }
            foreach(var s in Plan.pieces) Place(s);
            map.blocks=blocks.ToArray();
            // 飞檐下方有斜瓦，路线沿独立的压脊走。压脊顶和支撑梁都按世界海拔生成。
            Ridge(8,2.9f,5.9f,13.12f);
            Ridge(6,17.6f,22.95f,13.71f);
            Ridge(-14,-6.95f,-.65f,9.31f);
            Ridge(-14,13.6f,19.35f,12.41f);
            Ridge(-22,35.5f,39.35f,20.95f);
            Ridge(34,-10,-6.15f,10.26f);
            Ridge(30,3.7f,7.9f,11.14f);
            Ridge(26,16,21.4f,12.54f);
            River(content.Get<Material>("qx/Waterfall"));
            Rocks();
            gameObject.AddComponent<QingxiFoliageScatter>().Plant(map,Plan,content,web);
        }
        void OnDestroy()
        {
            if(pipeline) pipeline.shadowDistance=previousShadow;
            foreach(var asset in owned) if(asset) Destroy(asset);
        }
        void Update()
        {
            for(int i=0;i<boats.Count;i++)
            {
                var p=boats[i].position;p.y=.02f+.046f*Sin(Time.time*1.45f+i);boats[i].position=p;
            }
        }
        void Place(QingxiRecipe.Site site)
        {
            var root=new GameObject(site.id switch {1=>"HeroProp_FerryArchway",3=>"HeroProp_WupengBoat",19=>"HeroProp_TempleGate",21=>"HeroProp_TempleMainHall",_=>site.name}).transform;
            root.SetParent(transform,false);
            root.SetPositionAndRotation(site.Point,Quaternion.Euler(0,site.yaw,0));
            void Band(string name,int slot,int n,System.Func<float,int,Vector3> at,string tint)=>kit.Strip(root,name,slot,n,at,tint);
            if(site.id is 2 or 17)
            {
                bool pier=site.id==2;
                float w=pier?11:1.4f,d=pier?2.25f:7;
                Band("栈板",2,48,(t,k)=>new Vector3((t*2-1)*w,.025f,(2*k-1)*d),"AC7549");
                foreach(int side in new[]{-1,1})
                {
                    Band("栈沿",2,1,(t,k)=>new Vector3((t*2-1)*w,-k*.45f,side*d),"713E26");
                    if(!pier) Band("朱栏",2,1,(t,k)=>new Vector3(side*w,.82f+k*.12f,(t*2-1)*d),"932F19");
                    for(int j=0;j<=8;j++)
                    {
                        float u=j*.25f-1;
                        Band("木桩",4,8,(t,k)=>new Vector3((pier?u:side)*w+.11f*Cos(t*PI*2),k==0?-5:.96f,(pier?side:u)*d+.11f*Sin(t*PI*2)),"694128");
                    }
                }
                return;
            }
            if(site.id==3)
            {
                boats.Add(root);
                Band("挑灯",4,8,(t,k)=>new Vector3(.04f*Cos(t*PI*2),.42f+k*.95f,-1.87f+.04f*Sin(t*PI*2)),"734526");
                var light=GameObject.CreatePrimitive(PrimitiveType.Sphere);
                light.transform.SetParent(root,false);light.transform.localPosition=new Vector3(0,1.34f,-1.87f);
                light.transform.localScale=new Vector3(.25f,.35f,.25f);
                light.GetComponent<Renderer>().sharedMaterial=GetComponent<CoreCity>().glow;
                Destroy(light.GetComponent<Collider>());
                foreach(int side in new[]{-1,1})
                    Band("舟舷",2,22,(t,k)=>new Vector3(side*(.57f+k*.29f)*Sin(PI*t),-.18f+k*.56f+Pow(2*t-1,4)*.45f,(t-.5f)*5),"8E5130");
                Band("船板",2,18,(t,k)=>new Vector3((2*k-1)*.84f*Sin(PI*t),.34f+Pow(2*t-1,4)*.45f,(t-.5f)*5),"AD7750");
                for(int i=0;i<5;i++) Band("乌篷",1,16,(t,k)=>new Vector3(.79f*Cos(PI*t),.37f+1.28f*Sin(PI*t),(i+k)*.47f-1.1f),i%2==0?"364755":"4A5A5D");
                return;
            }
            if(site.id==23)
            {
                var bell=new GameObject("HeroProp_CliffBell").transform;
                bell.SetParent(root,false);
                kit.Strip(bell,"古钟",8,32,(t,k)=>new Vector3((.39f+k*.23f)*Sin(2*PI*t),3.2f-k*1.68f,(.39f+k*.23f)*Cos(2*PI*t)),"996D38");
            }
            var pos=site.id switch {
                6=>Vector3.forward*1.85f,
                15=>root.InverseTransformDirection(Vector3.forward*1.95f),
                _=>Vector3.zero};
            var obj=kit.Spawn(site.key,root,pos,site.id==5?90:0);
            if(site.id is 4 or 5)
            {
                var b=map.bridges[site.id-4];
                obj.localScale=site.id==4?new Vector3(1,.82f,11.6f/8.56f):new Vector3(10.4f/8.2f,1,1);
                if(site.id==4) map.landing.AddDeck(new Rect(-7.5f,-31.8f,7,11.6f),6.65f);
                return;
            }
            if(site.id==15) obj.localScale=Vector3.one*.91f;
            if(site.id==18) obj.localScale=Vector3.one*.34f;
            if(site.id==6)
            {
                map.landing.AddDeck(new Rect(2.2f,-1.1f,11.6f,2),7.94f);
                Band("观溪露台",2,16,(t,k)=>new Vector3((t-.5f)*11.6f,3.54f,-3.1f+k*2.6f),"99542C");
                Band("露台封边",2,1,(t,k)=>new Vector3((t-.5f)*11.6f,3.54f-k*.24f,-3.1f),"722A1A");
                foreach(int side in new[]{-1,1})
                    Band("外挑栏杆",2,1,(t,k)=>new Vector3(side*(1+t*4.8f),4.26f+.12f*k,-3),"992F1A");
            }
            foreach(var grid in map.roofs) if(grid.key==site.key) map.landing.Add(grid,obj.position,site.yaw);
            var size=obj.GetComponent<MeshFilter>().sharedMesh.bounds.size;
            if(site.id is 1 or 19 or 15 or 23)
            {
                District.Barrier(root,pos+Vector3.up*(size.y-1),new Vector3(size.x,1.4f,size.z));
                return;
            }
            if(site.id is 18 or 22) return;
            var center=obj.position;
            float x=size.x*.4f,z=size.z*.31f;
            District.Barrier(obj,Vector3.up*size.y*.4f,new Vector3(2*x,size.y*.8f,2*z));
            if(site.id is 11 or 24) (x,z)=(z,x);
            blocks.Add(new Obstacle{left=center.x-x,right=center.x+x,south=center.z-z,north=center.z+z});
        }
        void Ridge(float x,float from,float to,float y)
        {
            map.landing.AddDeck(new Rect(x-.55f,from,1.1f,to-from),y);
            kit.Strip(transform,"压脊瓦",1,16,(t,k)=>new Vector3(x+(k-.5f)*1.1f,y,Lerp(from,to,t)),"536678");
            foreach(int sign in new[]{-1,1})
                kit.Strip(transform,"垂脊",1,16,(t,k)=>new Vector3(x+sign*(.55f+k*.38f),y-k*(.45f+1.72f*Abs(t*2-1)),Lerp(from,to,t)),"3C505F");
        }
        void Rocks()
        {
            var rand=new System.Random(29);
            var shelves=new GameObject("借力岩台").transform;
            shelves.SetParent(transform,false);
            foreach(var pad in Plan.pads)
            {
                if(pad.y<15) continue;
                for(int j=0;j<10;j++)
                {
                    float x=pad.x+(j/4.5f-1)*pad.a,z=pad.z-pad.r-.7f;
                    float y=Height(x,z);
                    if(y>pad.y) continue;
                    var key=QingxiRecipe.Rocks[j<8?rand.Next(4):rand.Next(4,7)];
                    var rock=kit.Spawn(key,shelves,Vector3.zero,rand.Next(360));
                    var b=rock.GetComponent<MeshFilter>().sharedMesh.bounds;
                    rock.localScale=Vector3.one*((j<8?3.4f:1.1f)/Max(.01f,b.size.x,b.size.z));
                    rock.position=new Vector3(x,Min(pad.y-.6f,y),z)-rock.TransformVector(b.center);
                }
            }
        }
        void River(Material falls)
        {
            kit.water.SetVector("_FlowSpeed",new Vector4(-.14f,.06f,0,0));
            kit.water.SetFloat("_WaterfallFoam",1);
            kit.Strip(transform,"清溪",-1,320,(t,k)=>{
                float x=t*240-120;
                return new Vector3(x,0,map.waterways[0].Banks(x)[k]);
            },"FFFFFF");
            foreach(var b in map.bridges)
            {
                float Z(float t)=>b.z+(t-.5f)*b.length;
                kit.Strip(transform,"桥面",b.x<0?2:5,256,(t,k)=>new Vector3(b.x+(.5f-k)*b.width,b.Height(Z(t)),Z(t)),b.x<0?"AC6D45":"B4B7B6");
                foreach(int side in new[]{-1,1})
                {
                    float x=b.x+side*b.width*.5f;
                    for(int i=0;i<16;i++)
                    {
                        float z=Z((i+.5f)/16);
                        District.Barrier(transform,new Vector3(x,b.Height(z)+.45f,z),new Vector3(b.rail,.9f,b.length/16));
                    }
                    if(b.x<0)
                    {
                        kit.Strip(transform,"廊桥栏杆",2,64,(t,k)=>new Vector3(x,b.Height(Z(t))+.72f+.15f*k,Z(t)),"AB4023");
                        kit.Strip(transform,"廊桥横梁",2,64,(t,k)=>new Vector3(x,b.Height(Z(t))-.55f*k,Z(t)),"773A25");
                    }
                }
            }
            var mesh=new Mesh{name="飞瀑"};owned.Add(mesh);
            var v=new List<Vector3>();var uv=new List<Vector2>();var tris=new List<int>();
            Vector3[] spine={new(-48,28.5f,46),new(-47,27.6f,37),new(-46,3,32),new(-46,-.1f,24)};
            for(int j=0;j<=72;j++)
            {
                int seg=Min(j/24,2);
                float t=j/72f;
                var center=Vector3.Lerp(spine[seg],spine[seg+1],j/24f-seg);
                for(int i=0;i<=12;i++)
                {
                    float u=i/12f;
                    v.Add(center+new Vector3((u-.5f)*Lerp(6.5f,9,t),0,-.6f+.24f*Sin(i*1.6f+t*6)));
                    uv.Add(new Vector2(u,t));
                    int n=v.Count-1;
                    if(j*i!=0) tris.AddRange(new[]{n-14,n-13,n,n-14,n,n-1});
                }
            }
            mesh.SetVertices(v);mesh.SetUVs(0,uv);mesh.SetTriangles(tris,0);
            var curtain=new GameObject("飞瀑"){layer=4};
            curtain.AddComponent<MeshFilter>().sharedMesh=mesh;
            curtain.AddComponent<MeshRenderer>().sharedMaterial=falls;
            var mist=new Material(falls);owned.Add(mist);mist.SetFloat("_Mist",1);
            var ps=new GameObject("潭雾").AddComponent<ParticleSystem>();
            ps.transform.position=new Vector3(-46,.15f,31);ps.transform.rotation=Quaternion.Euler(-90,0,0);
            var main=ps.main;main.startSpeed=1.2f;main.startLifetime=2.6f;main.startSize=4;main.maxParticles=web?45:120;
            var shape=ps.shape;shape.radius=3;
            var emission=ps.emission;emission.rateOverTime=web?16:44;
            ps.GetComponent<ParticleSystemRenderer>().sharedMaterial=mist;
        }
        internal void Arm(CoreCity city)
        {
            Color Dye(string hex){ColorUtility.TryParseHtmlString("#"+hex,out var c);return c;}
            string[] colors={"1E252B","C49348","12171A","253238","5D747A","172024","2E2226","8C3B32","1C1417"};
            for(int i=0;i<3;i++)
            {
                var e=city.Battle.Enemies[i];
                e.hp=e.maximum=i==0?160:100;
                var a=e.actor;a.opponent=city.player;a.transform.position=homes[i];
                a.name=i==0?"暗影首领":i==1?"竹林伏兵·左":"竹林伏兵·右";
                a.gameObject.AddComponent<CharacterTintAndVariant>().Apply(Dye(colors[i*3]),Dye(colors[i*3+1]),Dye(colors[i*3+2]),i==0?1.05f:1);
            }
        }
        internal void SelectEnemy(CoreCity city)
        {
            if(!city.player.Free) return;
            float best=float.MaxValue;
            foreach(var e in city.Battle.Enemies)
            {
                float d=(e.Position-city.Hero.position).sqrMagnitude;
                if(e.hp<=0 || d>=best) continue;
                best=d;city.enemy=city.player.opponent=e.actor;
            }
        }
        internal void Fight(CoreCity city)
        {
            for(int i=0;i<3;i++)
            {
                var e=city.Battle.Enemies[i];var a=e.actor;
                var d=city.Hero.position-e.Position;
                alert[i]=Abs(d.y)<6.5f && d.magnitude<(alert[i]?18:9)+(i==0?2:0);
                if(!alert[i]) d=(back[i]?homes[i]:ends[i])-e.Position;
                d.y=0;
                if(!alert[i] && d.sqrMagnitude<.1f) back[i]=!back[i];
                bool near=alert[i] && d.magnitude<1.88f;
                bool attack=near && a.Free && Time.time>=nextAttack && e.hp>0;
                if(attack) {nextAttack=Time.time+1.4f;turn++;}
                if(near && d.sqrMagnitude>.001f) a.transform.rotation=Quaternion.LookRotation(d);
                var move=near?Vector3.zero:d.normalized*((alert[i]?2.75f:1.1f)/a.speed);
                a.Tick(move,attack || (i==0 && a.Striking && turn%3==1),block:near && i==0 && !attack && turn%3==2 && nextAttack-Time.time>.75f);
            }
        }
        internal void Ready(CoreCity city)
        {
            Debug.Log("READY QINGXI");
#if UNITY_STANDALONE_WIN
            if(EngineCore.Rendering.LookSwitcher.Option("-qingxiBoard")!=null) gameObject.AddComponent<QingxiProbe>();
#endif
        }
    }
}
