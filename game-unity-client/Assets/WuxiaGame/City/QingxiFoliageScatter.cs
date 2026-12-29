using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using static UnityEngine.Mathf;

namespace WuxiaGame.City
{
    public sealed class QingxiFoliageScatter : MonoBehaviour
    {
        readonly List<(Mesh mesh,Material mat,Matrix4x4[] batch)> groups=new();
        readonly System.Random rng=new(2912);
        float Rand(float lo,float hi)=>Lerp(lo,hi,(float)rng.NextDouble());
        static Vector3 Rad(float a)=>new(Cos(a),0,Sin(a));
        Mesh Tree(int type)
        {
            var v=new List<Vector3>();var uv=new List<Vector2>();var normals=new List<Vector3>();
            var colors=new List<Color>();var ids=new List<int>();
            bool bamboo=type==0,willow=type==2,grass=type>=4,fallen=type==6;
            float height=bamboo?9:grass?1:7;
            void Quad(int n,int stride)=>ids.AddRange(new[]{n,n-1,n-stride,n-1,n-stride-1,n-stride});
            void Stem(Vector3 p,Vector3 q,float r,float tip)
            {
                var rot=Quaternion.FromToRotation(Vector3.up,q-p);
                for(int j=0;j<2;j++) for(int i=0;i<=5;i++)
                {
                    var axis=rot*Rad(PI*2*i/5);
                    v.Add((j==0?p:q)+axis*(j==0?r:tip));uv.Add(Vector2.left);normals.Add(axis);colors.Add(new Color(.72f,0,0,0));
                    if(j*i!=0) Quad(v.Count-1,6);
                }
            }
            if(!grass) for(int j=0;j<(bamboo?3:1);j++)
            {
                var dir=Rad(j*2.1f);var p=Vector3.down*.55f;
                for(int k=1;k<=4;k++)
                {
                    var q=Vector3.up*(height*k*.226f)+dir*(k*.19f)+Vector3.right*(.16f*Sin(k*2));
                    Stem(p,q,bamboo?.054f:.32f-k*.045f,bamboo?.04f:.27f-k*.045f);p=q;
                }
            }
            int cards=bamboo?14:willow?32:grass?3:40;
            for(int i=0;i<cards;i++)
            {
                float a=grass?PI*i/3:i*2.4f;
                var dir=Rad(a);var across=Rad(a+PI*.5f);
                float y=grass?0:height*(bamboo?Rand(.38f,.88f):Rand(.57f,.96f));
                var basePoint=Vector3.up*y+dir*(grass?0:bamboo?.55f:Rand(.7f,2.7f));
                if(!grass && !bamboo) Stem(Vector3.up*(y-.95f)+Vector3.right*.45f,basePoint,.085f,.024f);
                float width=grass?1.1f:bamboo?3.1f:3.6f;
                int segments=grass?1:2;
                for(int j=0;j<=2;j++) for(int k=0;k<=segments;k++)
                {
                    float u=(float)k/segments,t=j*.5f;
                    var p=basePoint+across*((u-.5f)*width);
                    if(fallen) p+=dir*(t-.5f)+Vector3.up*.045f;
                    else if(grass) p+=Vector3.up*(t*(type==4?.77f:1.4f))+dir*(t*t*.14f);
                    else if(willow) p+=Vector3.down*(t*4.3f)+dir*(.34f*t);
                    else p+=dir*(t*1.75f)+Vector3.up*((i%3==0?2.2f:-1.2f)*t+Sin(t*PI)*.65f);
                    v.Add(p);normals.Add(((p-Vector3.up*height*.63f).normalized*.8f+Vector3.up*.2f).normalized);
                    uv.Add(new Vector2(type==4?.5f+u*.5f:type==5?u*.5f:u,willow?1-t:t));
                    float light=Clamp01(p.y/height);
                    colors.Add(new Color(fallen?.8f:.4f+light*.6f,fallen?0:t,0,.25f+light*.75f));
                    if(j*k!=0) Quad(v.Count-1,segments+1);
                }
            }
            var mesh=new Mesh();mesh.SetVertices(v);mesh.SetNormals(normals);mesh.SetColors(colors);mesh.SetUVs(0,uv);mesh.SetTriangles(ids,0);return mesh;
        }
        internal void Plant(Atlas map,QingxiRecipe plan,CityContent content,bool web)
        {
            int[] counts=web?new[]{320,18,10,12,510,200,260}:new[]{580,28,14,18,940,360,480};
            for(int k=0;k<counts.Length;k++)
            {
                var batch=new Matrix4x4[counts[k]];
                var mat=new Material(content.Get<Material>("qx/FoliageCard")){enableInstancing=true};
                int id=k switch {3=>0,4 or 5=>3,6=>1,_=>k};
                mat.SetTexture("_BaseMap",content.Get<Texture2D>("qx/leaf_"+QingxiRecipe.Leaves[id]));
                mat.SetFloat("_WindAmp",k==2?.28f:k==0?.22f:.13f);
                mat.SetFloat("_FadeEnd",k>=4?(web?35:55):420);
                int n=0;
                for(int attempt=0;n<batch.Length && attempt<80000;attempt++)
                {
                    float x=Rand(-70,70),z=Rand(k==0?20:-56,106);
                    if(k==2 || k==5)
                    {
                        var banks=map.waterways[0].Banks(x);int side=rng.Next(2);
                        z=banks[side]+(side*2-1)*(k==5?Rand(-1,1):2);
                        if((k==2 && x>-14 && x<28) || Abs(x+4)<5 || Abs(x-54)<4 || (x>4 && x<28 && z< -30)) continue;
                    }
                    if(k==1 && n<6) (x,z)=n switch{0=>(-7,-42),1=>(6,-44),2=>(-25,29),3=>(-28,40),4=>(-3,71),_=>(14,-4)};
                    if(k==3 && n==0) (x,z)=(24,96);
                    if(k==1 && n==6) (x,z)=(-51,11);
                    if(!(k==1 && n<7) && k<4 && (x> -52 && x< -39 && z>0 && z<38 || x> -49 && x< -24 && z>26 && z<37 || z< -17 && Abs(x)<5)) continue;
                    float y=map.terrainHeight(x,z);
                    if(!(k==1 && n<7) && !(k==3 && n==0))
                    {
                        if(k==5 ? y<-.15f || y>1.35f : y<1 || map.terrainSlopeDeg(x,z)>(k==0?48:38)) continue;
                        if(k!=6 && QingxiRecipe.RoadMask(x,z)>.1f) continue;
                        bool skip=false;
                        foreach(var p in plan.pads) if(QingxiRecipe.Distance(p,x,z)<(k<4?1:.25f)) {skip=true;break;}
                        if(skip && k!=6 && k!=5) continue;
                    }
                    batch[n++]=Matrix4x4.TRS(new Vector3(x,y,z),Quaternion.Euler(0,Rand(0,360),0),Vector3.one*Rand(.73f,1.19f));
                }
                if(n!=batch.Length) throw new System.InvalidOperationException("植被不足 "+k+":"+n);
                groups.Add((Tree(k),mat,batch));
            }
        }
        readonly Matrix4x4[] near=new Matrix4x4[1023],far=new Matrix4x4[1023];
        Camera lens;
        void Update()
        {
            if(!lens) lens=Camera.main;
            if(!lens) return;
            Vector3 eye=lens.transform.position,front=lens.transform.forward;
            foreach(var g in groups)
            {
                int a=0,b=0;
                bool trees=g.batch.Length<50,bamboo=g.batch.Length is 580 or 320;
                foreach(var m in g.batch)
                {
                    var delta=new Vector3(m.m03,m.m13,m.m23)-eye;
                    float d=delta.sqrMagnitude;
                    if(!trees && !bamboo && d>55*55) continue;
                    if(trees || d<(bamboo?30*30:14*14)) near[a++]=m;
                    else if(Vector3.Dot(delta,front)>Sqrt(d)*.57f-9) far[b++]=m;
                }
                if(a!=0) Graphics.DrawMeshInstanced(g.mesh,0,g.mat,near,a,null,ShadowCastingMode.On,true,0,null,LightProbeUsage.Off);
                if(b!=0) Graphics.DrawMeshInstanced(g.mesh,0,g.mat,far,b,null,ShadowCastingMode.Off,true,0,lens,LightProbeUsage.Off);
            }
        }
        void OnDestroy()
        {
            foreach(var g in groups){Destroy(g.mesh);Destroy(g.mat);}
            groups.Clear();
        }
    }
}
