using UnityEngine;
using static UnityEngine.Mathf;

namespace EngineCore
{
    // 一次分配弧面、面片和双层折线。短时效果按最早使用顺序覆盖。
    public sealed class CombatEffects : MonoBehaviour
    {
        static readonly int Tint=Shader.PropertyToID("_Tint"), Shape=Shader.PropertyToID("_Shape");
        static readonly Color Jade=new(.04f,1.34f,1.58f), Gold=new(6,2.1f,.25f);
        sealed class SpriteFx
        {
            public Transform node;
            public Material mat;
            public MeshFilter filter;
            public Color color;
            public float age,life,radius;
            public int shape;
        }
        sealed class Bolt
        {
            public LineRenderer halo,core;
            public Vector3 from,to;
            public float life,next;
        }
        struct Spark { public Transform node; public Vector3 velocity; public float life,floor; }
        readonly SpriteFx[] pool=new SpriteFx[32];
        readonly Bolt[] bolts=new Bolt[8];
        readonly Vector3[] boltPoints=new Vector3[15];
        readonly Spark[] sparks=new Spark[144];
        Material sparkMat,halo,core;
        Mesh arc,quad;
        Camera lens;
        int cursor,boltIndex,sparkIndex;

        static Mesh Ribbon(bool crescent)
        {
            int n=crescent?64:1;
            var v=new Vector3[(n+1)*2];
            var uv=new Vector2[v.Length];
            var ix=new int[n*6];
            for(int j=0;j<=n;j++)
            {
                float u=(float)j/n,a=(u-.5f)*3.95f;
                for(int k=0;k<2;k++)
                {
                    int i=j*2+k;
                    uv[i]=new Vector2(u,k);
                    v[i]=crescent?new Vector3(Sin(a),0,Cos(a))*(.91f+(k-.68f)*.59f*Sin(PI*u)):new Vector3(u*2-1,0,k*2-1);
                }
                if(j==n) break;
                int b=j*6,s=j*2;
                ix[b]=s; ix[b+1]=ix[b+3]=s+1; ix[b+2]=ix[b+4]=s+2; ix[b+5]=s+3;
            }
            return new Mesh{vertices=v,uv=uv,triangles=ix};
        }
        Transform Node(string label)
        {
            var t=new GameObject(label).transform;
            t.SetParent(transform,false);
            t.gameObject.SetActive(false);
            return t;
        }
        LineRenderer Line(Material material,float width)
        {
            var line=Node("雷").gameObject.AddComponent<LineRenderer>();
            line.sharedMaterial=material;
            line.widthMultiplier=width;
            line.positionCount=boltPoints.Length;
            line.numCornerVertices=2;
            line.shadowCastingMode=UnityEngine.Rendering.ShadowCastingMode.Off;
            return line;
        }
        public void Init(Camera camera,Material source)
        {
            lens=camera;
            arc=Ribbon(true); quad=Ribbon(false);
            Material Make(int mode,Color c)
            {
                var m=new Material(source);
                m.SetFloat(Shape,mode); m.SetColor(Tint,c);
                return m;
            }
            sparkMat=Make(4,Gold*2);
            halo=Make(3,new Color(.06f,.56f,2.4f)); core=Make(3,new Color(5,6,7));
            for(int i=0;i<pool.Length;i++)
            {
                var t=Node("剑气");
                var m=Make(0,Jade);
                var r=t.gameObject.AddComponent<MeshRenderer>();
                r.sharedMaterial=m;
                r.shadowCastingMode=UnityEngine.Rendering.ShadowCastingMode.Off;
                pool[i]=new SpriteFx{node=t,mat=m,filter=t.gameObject.AddComponent<MeshFilter>()};
            }
            for(int i=0;i<bolts.Length;i++) bolts[i]=new Bolt{halo=Line(halo,.36f),core=Line(core,.067f)};
            for(int i=0;i<sparks.Length;i++)
            {
                var t=sparks[i].node=Node("火星");
                t.gameObject.AddComponent<MeshFilter>().sharedMesh=quad;
                var r=t.gameObject.AddComponent<MeshRenderer>();
                r.sharedMaterial=sparkMat;
                r.shadowCastingMode=UnityEngine.Rendering.ShadowCastingMode.Off;
            }
        }
        void Emit(int mode,Vector3 p,Quaternion q,Color c,float radius,float duration)
        {
            var f=pool[cursor]; cursor=(cursor+1)%pool.Length;
            f.node.SetPositionAndRotation(p,q);
            f.filter.sharedMesh=mode==0?arc:quad;
            f.shape=mode; f.color=c; f.radius=radius; f.age=0; f.life=duration;
            f.mat.SetFloat(Shape,mode);
            f.node.gameObject.SetActive(true);
            Animate(f,0);
        }
        public void Slash(Transform actor,int form,bool wind=false)
        {
            var q=actor.rotation*Quaternion.Euler(0,0,form==0?22:form==1?-34:10);
            Emit(0,actor.position+Vector3.up*1.06f,q,wind||form==0?Jade:form==1?new Color(1.65f,.79f,.18f):new Color(2,.14f,.045f),wind?2.45f:2.08f,wind?.52f:.33f);
        }
        public void Seal(Vector3 p)=>Emit(1,p+Vector3.up*.056f,Quaternion.identity,new Color(.11f,1.25f,1.9f),3.9f,1.3f);
        public void Wave(Vector3 p,Quaternion q)=>Emit(2,p+Vector3.up,q*Quaternion.Euler(90,0,0),Jade,2.5f,.38f);
        public void Chain(Vector3 from,Vector3 to)
        {
            var b=bolts[boltIndex]; boltIndex=(boltIndex+1)%bolts.Length;
            b.from=from; b.to=to; b.life=.68f; b.next=0;
            b.halo.gameObject.SetActive(true); b.core.gameObject.SetActive(true);
            Jitter(b);
            Emit(4,to,Quaternion.identity,new Color(3,7,12),.82f,.72f);
        }
        void Jitter(Bolt b)
        {
            b.next=.04f;
            int last=boltPoints.Length-1;
            for(int j=0;j<=last;j++)
            {
                var p=Vector3.Lerp(b.from,b.to,(float)j/last);
                if(j>0 && j<last) p+=Random.insideUnitSphere*.23f;
                boltPoints[j]=p;
            }
            // 光晕和亮芯共用同一条折线，每层一次提交全部顶点。
            b.halo.SetPositions(boltPoints);
            b.core.SetPositions(boltPoints);
        }
        public void Impact(Vector3 foot)
        {
            var p=foot+Vector3.up;
            Emit(2,p,lens.transform.rotation*Quaternion.Euler(90,0,0),new Color(2,2,2),1.35f,.08f);
            for(int i=0;i<28;i++)
            {
                ref var s=ref sparks[sparkIndex]; sparkIndex=(sparkIndex+1)%sparks.Length;
                s.node.position=p; s.floor=foot.y+.025f;
                s.life=Random.Range(.42f,.75f);
                s.velocity=Random.onUnitSphere*Random.Range(3f,8f)+Vector3.up*1.2f;
                s.node.gameObject.SetActive(true);
            }
        }
        void Animate(SpriteFx f,float dt)
        {
            float u=f.age/f.life;
            var c=f.color; c.a=1-SmoothStep(0,1,u);
            f.mat.SetColor(Tint,c);
            float scale=f.shape==2?.15f+.85f*u:f.shape==1?.8f+.2f*Min(1,u*9):.84f+.32f*u;
            f.node.localScale=Vector3.one*(scale*f.radius);
            if(f.shape==4) f.node.rotation=lens.transform.rotation*Quaternion.Euler(90,0,0);
            else if(f.shape<=1) f.node.Rotate(0,dt*(f.shape==1?46:220),0);
        }
        void LateUpdate()
        {
#if UNITY_STANDALONE_WIN
            long baseline=Measure?System.GC.GetAllocatedBytesForCurrentThread():0;
#endif
            float dt=Time.deltaTime;
            foreach(var f in pool) if(f.age<f.life)
            {
                f.age+=dt;
                if(f.age>=f.life) f.node.gameObject.SetActive(false);
                else Animate(f,dt);
            }
            foreach(var b in bolts) if(b.life>0)
            {
                if((b.life-=dt)<=0) { b.halo.gameObject.SetActive(false); b.core.gameObject.SetActive(false); }
                else if((b.next-=dt)<=0) Jitter(b);
            }
            for(int i=0;i<sparks.Length;i++)
            {
                ref var s=ref sparks[i];
                if(s.life<=0) continue;
                if((s.life-=dt)<=0) { s.node.gameObject.SetActive(false); continue; }
                s.velocity.y-=19*dt;
                var p=s.node.position+s.velocity*dt;
                if(p.y<s.floor) { p.y=s.floor; s.velocity.y=Abs(s.velocity.y)*.52f; }
                s.node.SetPositionAndRotation(p,Quaternion.LookRotation(s.velocity,lens.transform.forward));
                s.node.localScale=new Vector3(.042f,1,.04f+s.velocity.magnitude*.028f)*Min(1,s.life*5);
            }
#if UNITY_STANDALONE_WIN
            if(Measure) Allocated+=System.GC.GetAllocatedBytesForCurrentThread()-baseline;
#endif
        }
#if UNITY_STANDALONE_WIN
        public bool Measure;
        public long Allocated;
#endif
        void OnDestroy()
        {
            foreach(var f in pool) if(f!=null) Destroy(f.mat);
            Destroy(arc); Destroy(quad); Destroy(sparkMat); Destroy(halo); Destroy(core);
        }
    }
}
