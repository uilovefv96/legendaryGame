using UnityEngine;
using EngineCore.World;

namespace WuxiaGame.City
{
    public static class CanalBuilder
    {
        public static void Lanterns(Transform root,Atlas map,Material lit,Material glow)
        {
            // 岸灯直接落在护岸上，不增加点光预算，也不侵占行走区。
            var wood=new Material(lit){color=new Color(.24f,.095f,.055f)};
            var paper=new Material(glow){color=new Color(3.2f,.76f,.14f)};
            var copper=new Material(lit){color=new Color(.81f,.48f,.16f)};
            foreach(var (river,x) in new[]{(1,-5.44f),(1,-1.14f),(2,-53.2f),(0,10.4f)})
            {
                var anchor=new GameObject("岸灯").transform;
                anchor.SetParent(root,false);
                anchor.localPosition=new Vector3(x,map.bankHeightM,map.waterways[river].Banks(x).x-.12f);
                void Part(float y,float radius,float height,Material mat)
                {
                    var part=GameObject.CreatePrimitive(PrimitiveType.Cylinder);
                    Object.Destroy(part.GetComponent<Collider>());
                    part.transform.SetParent(anchor,false);
                    part.transform.localPosition=Vector3.up*y;
                    part.transform.localScale=new Vector3(radius,height*.5f,radius);
                    part.GetComponent<Renderer>().sharedMaterial=mat;
                }
                Part(.45f,.095f,.9f,wood); Part(.1f,.22f,.2f,copper);
                Part(.88f,.41f,.085f,wood); Part(1.1f,.33f,.4f,paper);
                Part(1.32f,.43f,.09f,wood); Part(1.39f,.26f,.06f,copper);
                Part(1.46f,.09f,.1f,wood);
                for(int i=0;i<3;i++) Part(.95f+i*.14f,.34f,.013f,copper);
            }
        }

        public static void Build(CityKit kit, Transform root, WalkSurface map)
        {
            // 每段沿 X 从西到东，两条岸线与禁行边界由同一函数给出。
            float X(float t)=>Mathf.Lerp(map.left,map.right,t);
            float Edge(int i,float t,bool top)=>map.waterways[i].Banks(X(t))[top?1:0];
            // 远岸铺到山脚，低视角和腾空时都看不到地表截断面。
            kit.Strip(root,"Far bank",6,1,(t,k)=>new Vector3((t-.5f)*560,map.bedZM-.1f,(k-.5f)*560),"78958A");
            District.Barrier(root,Vector3.down*.51f,new Vector3(400,1,400));
            foreach(var block in map.blocks)
            {
                var center=new Vector3((block.left+block.right)/2,1.75f,(block.north+block.south)/2);
                District.Barrier(root,center,new Vector3(block.right-block.left,3.5f,block.north-block.south));
            }
            int n=map.waterways.Length;
            for (int r=0;r<=n;r++)
            {
                float Low(float t)=>r==n?map.south:Edge(r,t,true);
                float High(float t)=>r==0?map.north:Edge(r-1,t,false);
                kit.Strip(root,"Flagstone",0,640,(t,k)=>new Vector3(X(t),0,k==0?Low(t):High(t)),"A0A7A7");
                if (r==n) break;
                kit.Strip(root,"River bed",8,640,(t,k)=>new Vector3(X(t),map.bedZM,Edge(r,t,k==1)),"324946");
                kit.Strip(root,"Jade canal",-1,640,(t,k)=>new Vector3(X(t),map.waterZM,Edge(r,t,k==1)),"FFFFFF");
                foreach (int side in new[]{-1,1})
                {
                    float Bank(float t)
                    {
                        foreach(var b in map.bridges)
                            if(Mathf.Abs(b.x-X(t))<b.width*.5f+.45f && Mathf.Abs(b.z-Edge(r,t,true))<6) return 0;
                        return map.bankHeightM;
                    }
                    kit.Strip(root,"Masonry",5,640,(t,k)=>new Vector3(X(t),k==0?map.bedZM:Bank(t),Edge(r,t,side>0)),"797F73");
                    kit.Strip(root,"Coping",5,640,(t,k)=>new Vector3(X(t),Bank(t),Edge(r,t,side>0)+k*.24f*side),"AFB6AE");
                    kit.Strip(root,"Kerb",5,640,(t,k)=>new Vector3(X(t),k==0?Bank(t):0,Edge(r,t,side>0)+.24f*side),"8D9083");
                }
            }
            foreach (var b in map.bridges)
            {
                float Z(float t)=>b.z+b.length*(t-.5f);
                for(int i=0;i<12;i++)
                {
                    float z=Z((i+.5f)/12),y=b.Height(z);
                    District.Barrier(root,new Vector3(b.x,y-.25f,z),new Vector3(b.width,.5f,b.length/12));
                    foreach(int side in new[]{-1,1})
                        District.Barrier(root,new Vector3(b.x+side*b.width*.5f,y+.42f,z),new Vector3(.2f,.85f,b.length/12));
                }
                bool timber=b.baseHeight>0;
                kit.Strip(root,"Walkable arch",timber?2:0,96,(t,k)=>new Vector3(b.x+(.5f-k)*b.width,b.Height(Z(t)),Z(t)),timber?"A3653C":"BEC6CA");
                if (!timber) continue;
                foreach(int side in new[]{-1,1})
                {
                    kit.Strip(root,"Approach",2,4,(t,k)=>new Vector3(b.x+(.5f-k)*b.width*side,b.baseHeight*(1-t),b.z+side*(b.length*.5f+t*.6f)),"9A603B");
                    kit.Strip(root,"Fascia",2,96,(t,k)=>new Vector3(b.x+side*b.width*.5f,b.Height(Z(t))-.36f*k,Z(t)),"643622");
                    kit.Strip(root,"Rail",2,96,(t,k)=>new Vector3(b.x+side*b.width*.5f,b.Height(Z(t))+.68f+k*.14f,Z(t)),"9C341B");
                }
            }
        }
    }
}
