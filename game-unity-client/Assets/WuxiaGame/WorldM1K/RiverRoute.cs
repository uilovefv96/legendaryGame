using System.Collections.Generic;
using UnityEngine;
using static UnityEngine.Mathf;
using static WuxiaGame.WorldM1K.WorldM1KHeightField;

namespace WuxiaGame.WorldM1K
{
    // 套件原型由场景或 stitch_art 持有，实例随 250 米区块销毁。
    sealed class RiverRoute
    {
        readonly Dictionary<string, GameObject> kit = new();
        public RiverRoute(WorldM1KArtBundle art, Camera lens, Transform world)
        {
            foreach (var model in art.routeKit) kit.Add(model.name, model);
            var mist = GameObject.CreatePrimitive(PrimitiveType.Quad);
            Object.Destroy(mist.GetComponent<Collider>());
            mist.name = "临川谷雾";
            mist.layer = 27;
            mist.transform.SetParent(lens.transform, false);
            mist.transform.localPosition = Vector3.forward;
            var renderer = mist.GetComponent<MeshRenderer>();
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.sharedMaterial = art.mist;
            lens.depthTextureMode |= DepthTextureMode.Depth;
            // 远景水雾底色延伸至山脚，衔接动态卸载的地形边界。
            var lake = GameObject.CreatePrimitive(PrimitiveType.Plane);
            lake.layer = 4;
            Object.Destroy(lake.GetComponent<Collider>());
            lake.transform.SetParent(world,false);
            lake.transform.position = new Vector3(500,-5,500);
            lake.transform.localScale = new Vector3(260,1,260);
            lake.GetComponent<Renderer>().sharedMaterial = art.waterCanal;
            for (int band = 0; band < 3; band++)
            for (int j = 0; j < 22; j++)
            {
                float angle = (j + .37f * band) * 360 / 22;
                var rotation = Quaternion.Euler(0, angle, 0);
                var ridge = Object.Instantiate(kit["Ridge"], world).transform;
                var bounds = ridge.GetComponentInChildren<Renderer>().bounds;
                var height = 135 + 68 * band + 52 * Sin(j * 8 + band);
                var size = new Vector3(465 / bounds.size.x, height / bounds.size.y, 145 / bounds.size.z);
                ridge.localScale = size;
                ridge.rotation = rotation;
                ridge.position = new Vector3(500,height * .5f - 38,500) + rotation *
                    (Vector3.forward * (825 + 140 * band) - Vector3.Scale(bounds.center, size));
            }
        }

        public void Populate(Transform root, float x0, float z0, float x1, float z1)
        {
            bool Here(float x, float z) => x >= x0 && z >= z0 && x < x1 && z < z1;
            void Place(string id, float x, float y, float z, float yaw, Vector3 scale)
            {
                if (!Here(x,z)) return;
                var t = Object.Instantiate(kit[id], new Vector3(x,y,z), Quaternion.Euler(0,yaw,0), root).transform;
                t.localScale = scale;
                if (id is "A1" or "A2" or "A3" or "A4" or "A5")
                {
                    var box=t.gameObject.AddComponent<BoxCollider>();
                    t.gameObject.layer=EngineCore.FollowCamera.EnvironmentLayer;
                    float height=id switch { "A3" or "A5" => 10, "A2" => 2.8f, _ => 4.5f };
                    box.center=Vector3.up*height*.5f;
                    box.size=new Vector3(id=="A4" ? 9 : 12,height,10);
                }
                if (id != "Silk") return;
                var glow = t.gameObject.AddComponent<Light>();
                glow.type = LightType.Point;
                glow.color = new Color(1,.53f,.21f);
                glow.range = 5;
                glow.intensity = 5;
            }
            void Plant(string id, float x, float z, float scale, float yaw, float sink = .06f)
            {
                if (Here(x,z)) Place(id,x,SampleHeight(x,z)-sink,z,yaw,Vector3.one*scale);
            }
            void House(string id, float x, float z, float yaw, float size, float top = 0)
            {
                if (!Here(x,z)) return;
                float y = SampleHeight(x,z) - .42f;
                float h = id switch { "A1" => 5.91f, "A2" => 3.63f, "A3" => 14, "A4" => 6.05f, _ => 12.31f };
                Place(id,x,y,z,yaw,new Vector3(size,top > y + 1 ? (top-y)/h : size*1.22f,size));
                for (int i = -4; i <= 4; i++)
                {
                    var p = Quaternion.Euler(0,yaw,0)*new Vector3(i*1.23f,0,-9.3f)*size;
                    Plant(i%3==0 ? "B1" : "Grass",x+p.x,z+p.z,i%3==0 ? .13f : 1.15f,i*67);
                }
            }
            void Gate(float x, float z, float yaw, float width, float top, float depth)
            {
                float y = SampleHeight(x,z)-.18f;
                float sy = (top-y)/6.5f;
                Place("D4",x,y,z,yaw,new Vector3(width,sy,depth));
                for (int s = -1; s <= 1; s+=2)
                {
                    var p = Quaternion.Euler(0,yaw,0)*new Vector3(s*1.89f*width,4.93f*sy,-.91f*depth);
                    Place("Silk",x+p.x,y+p.y,z+p.z,0,Vector3.one*Min(1.65f,width));
                }
            }
            Gate(845,118,0,1.65f,11,1.2f);
            // 廊桥两端和中段使用莲门原型，留出桥中轻功落脚高度。
            for (int i=-1;i<=1;i++)
                Place("D4",836,2.04f,134+i*6.6f,0,new Vector3(2.15f,.94f,2.32f));
            Gate(655,365,-90,5,16,3.6f);
            Place("A4",655,13.65f,365,-90,new Vector3(2.25f,1.26f,.84f));
            Gate(485,455,0,3,16,2);
            for (int i=0; i<5; ++i) Place("D3",849+i*4.36f,-1.52f,119.8f,90,new Vector3(1.92f,1,1.19f));
            // 木栈桥原型板面在本地 Y=3.38；每段沿解析拱面两端点定向。
            var bridge = WorldM1KData.Bridges[0];
            if (Here(bridge.Cx,bridge.Cz))
            {
                for (int i=0; i<8; i++)
                {
                    var a=bridge.DeckPoint(i/8f,0);
                    var b=bridge.DeckPoint((i+1)/8f,0);
                    var rot=Quaternion.LookRotation(b-a);
                    var pos=(a+b)*.5f-rot*Vector3.up*3.38f;
                    var plank=Object.Instantiate(kit["D3"],pos,rot,root);
                    plank.transform.localScale=new Vector3(bridge.Width/2.62f,1,((b-a).magnitude+.04f)/3.72f);
                }
            }
            House("A4",860,162,0,1.17f,13);
            House("A2",814,161,90,1.1f);
            House("A1",820,107,0,.97f);
            House("A3",814,196,0,.68f,28.5f);
            House("A4",846,196,0,.8f,21.5f);
            House("A4",845,224,0,.83f,28.5f);
            House("A5",844,248,0,1.2f,34);
            House("A3",510,486,0,1.52f,29);
            House("A4",452,449,90,1.42f,17);
            House("A4",522,459,-90,1.44f,17);
            House("A3",415,390,0,1.06f,24);
            House("A4",365,504,0,1.28f);
            House("A4",678,315,45,1.07f);
            House("A2",676,299,0,1.15f);
            House("A4",681,383,180,1.12f);
            House("A3",541,322,90,.86f);
            House("A4",528,437,180,.8f);
            House("A4",467,476,0,1.12f);
            House("A3",464,503,0,1.14f);
            House("A2",518,514,90,1.24f);
            House("A3",574,309,0,1.14f);
            House("A2",604,305,0,1.06f);
            for (int i=0;i<102;i++)
            {
                float angle=i*2.4f, radius=22+4*Sin(i*.71f);
                float x=485+radius*Cos(angle), z=455+radius*Sin(angle);
                if (RoadDistance(x,z)<7 || Abs(x-485)<8) continue;
                Plant(i%6==0 ? "C5" : "Grass",x,z,i%6==0 ? 1.2f : 2,i*31);
                if (i%3==0) Plant("B1",x+.5f,z,.23f,i*19);
            }
            Place("A4",720,-.65f,318,0,new Vector3(1.23f,1.23f,.64f));
            for (int i=0;i<60;i++)
            {
                float x=666+35*Abs(Sin(i*4.41f)), z=288+72*Abs(Cos(i*3.7f));
                if (RoadDistance(x,z)>6 && CanalSignedDistance(x,z)>3) Plant(i%3==0 ? "C5" : "C1",x,z,1.35f,i*41,.24f);
            }
            House("A4",779,255,-90,.77f);
            for (int i=0;i<22;i++)
            {
                float x=770+Sin(i*5)*1.2f, z=250+i*.69f;
                if (RoadDistance(x,z)>4) Plant(i%5==0 ? "B1" : "Grass",x,z,i%5==0 ? .14f : 1.6f,i*52);
            }
            House("A4",655,344,-90,1.18f,15);
            House("A4",655,383,-90,.96f,14);
            foreach (var pad in WorldM1KData.QinggongPads)
                if (pad.RouteTag == "C" && pad.Id is not ("C-01" or "C-05" or "C-08" or "C-03"))
                    House("A4",pad.X,pad.Z,0,.77f,pad.TopY);

            // 沿东门折向双拱桥，街坊面向官道。两侧灯笼位于檐口，不在车马通道上布碰撞。
            for (int i=0; i<4; i++)
            for (int side=-1; side<=1; side+=2)
            {
                var center = new Vector3(633,0,351) - new Vector3(17,0,11)*i;
                var p = center + new Vector3(-.54f,0,.84f)*(side*15);
                if (CanalSignedDistance(p.x,p.z)<7) continue;
                House(i==2 && side==-1 ? "A3" : "A4",p.x,p.z,side==1 ? -33 : 147,1.15f);
                for (int j=-7;j<=7;j++)
                {
                    var v = center + new Vector3(-.54f,0,.84f)*(side*(6.5f+.6f*Sin(j*7))) + new Vector3(.84f,0,.54f)*j;
                    Plant(j==6 ? "C5" : j%3==0 ? "Fern" : "Grass",v.x,v.z,j==6 ? .84f : 1.6f,21*j);
                }
                for (int j=-1; j<=1; j+=2)
                {
                    var l = p - new Vector3(-.54f,0,.84f)*(side*9.9f) + new Vector3(.84f,0,.54f)*(j*2.4f);
                    Place("Silk",l.x,SampleHeight(p.x,p.z)+4.1f,l.z,0,Vector3.one*1.12f);
                }
            }
            for (int x=337; x<637; x+=32)
            for (int z=310; z<594; z+=31)
            {
                if (!Here(x,z) || RoadDistance(x,z)<15 || CanalSignedDistance(x,z)<13 ||
                    x>555 && z<380 || Abs(x-485)<56 && Abs(z-455)<55 || Abs(x-365)<23 && Abs(z-504)<24) continue;
                bool occupied=false;
                foreach (var pad in WorldM1KData.QinggongPads)
                    if (Abs(x-pad.X)<23 && Abs(z-pad.Z)<23) { occupied=true; break; }
                if (!occupied) House((x+z)%3==0 ? "A2" : (x+z)%3==1 ? "A1" : "A4",x,z,z%4*90,1.19f);
            }
            var random = new System.Random(5145);
            float R(float limit) => (float)random.NextDouble()*limit;
            for (int i=0;i<520;i++)
            {
                float x=734+R(162), z=94+R(187);
                if (!Here(x,z) || RoadDistance(x,z)<7 || SampleHeight(x,z)<.45f || Abs(x-855)<16 && z<130) continue;
                Plant(i%4==0 ? "C5" : "C1",x,z,.77f+R(.65f),R(360),.3f);
                Plant("Fern",x+.6f,z,1.4f,R(360));
            }
            var nodes=MainCanalNodes;
            for (int n=6;n<nodes.Length;n++)
            {
                var a=nodes[n-1]; var b=nodes[n];
                var v=new Vector2(b.x-a.x,b.z-a.z);
                var normal=new Vector2(-v.y,v.x).normalized;
                for (float k=0;k<v.magnitude;k+=1.9f)
                for (int side=-1;side<=1;side+=2)
                {
                    float t=k/v.magnitude;
                    var p=new Vector2(a.x,a.z)+t*v+normal*(side*(Lerp(a.r,b.r,t)+R(2)));
                    if (!Here(p.x,p.y) || RoadDistance(p.x,p.y)<6 || Abs(p.x-857)<12 && Abs(p.y-120)<4) continue;
                    float y=Max(-.35f,SampleHeight(p.x,p.y)-.15f);
                    Place("B1",p.x,y,p.y,R(180),new Vector3(.28f+R(.5f),.45f,.62f));
                    Place("C3",p.x+.55f,y,p.y+.4f,R(360),Vector3.one*(.7f+R(.64f)));
                }
            }
        }
    }
}
