using UnityEngine;
using EngineCore.World;
using static UnityEngine.Mathf;

namespace EngineCore
{
    // 预烘圆盘、冷却扇区和线刻图标，重绘只读贴图。
    public sealed class HudAtlas
    {
        public readonly Texture2D Map,Dot,Arrow;
        public readonly Texture2D[] Masks=new Texture2D[33],Icons=new Texture2D[6];
        public readonly Vector2 Center;
        public readonly float Radius;
        public Vector2 Project(Vector3 p)=>new Vector2(p.x-Center.x,Center.y-p.z)/Radius;
        static Texture2D Bake(int size,System.Func<float,float,Color> sample)
        {
            var t=new Texture2D(size,size,TextureFormat.RGBA32,false){wrapMode=TextureWrapMode.Clamp};
            for(int j=0;j<size;j++) for(int i=0;i<size;i++) t.SetPixel(i,j,sample((2*i+1f)/size-1,(2*j+1f)/size-1));
            t.Apply(false,true);
            return t;
        }
        public HudAtlas(WalkSurface map,Vector3[] centers)
        {
            Center=new Vector2((map.left+map.right)/2,(map.north+map.south)/2);
            Radius=new Vector2(map.right-map.left,map.north-map.south).magnitude*.55f;
            Dot=Bake(32,(x,y)=>x*x+y*y<1?Color.white:Color.clear);
            Arrow=Bake(48,(x,y)=>Abs(x)<(.94f-y)*.32f && y>-.41f-Abs(x)*.7f?Color.white:Color.clear);
            Map=Bake(320,(x,y)=>{
                float r=Sqrt(x*x+y*y);
                if(r>1) return Color.clear;
                if(r>.982f || Abs(r-.91f)<.005f || r>.925f && Abs(Sin(Atan2(y,x)*32))<.18f) return new Color(.94f,.78f,.48f);
                var ink=new Color(.035f,.102f,.122f,.86f);
                float wx=Center.x+x*Radius,wz=Center.y+y*Radius;
                if(wx<map.left || wx>map.right || wz<map.south || wz>map.north) return ink;
                foreach(var river in map.waterways)
                {
                    var banks=river.Banks(wx);
                    if(wz>banks.x && wz<banks.y) return new Color(.13f,.45f,.54f);
                }
                foreach(var center in centers)
                {
                    float dx=Abs(wx-center.x),dz=Abs(wz-center.z);
                    if(Max(dx,dz)<12.6f && Min(dx,dz)<1.1f) return new Color(.69f,.59f,.39f);
                    if(Max(dx,dz)<12.6f && Max(dx,dz)>11.8f) return new Color(.35f,.42f,.37f);
                }
                foreach(var b in map.blocks)
                    if(wx>b.left && wx<b.right && wz>b.south && wz<b.north) return new Color(.24f,.34f,.33f);
                return ink;
            });
            for(int i=0;i<Masks.Length;i++) Masks[i]=Bake(64,(x,y)=>Repeat(Atan2(x,y)/(2*PI),1)<i/32f?Color.white:Color.clear);
            for(int i=0;i<Icons.Length;i++) Icons[i]=Bake(96,(x,y)=>{
                float r=Sqrt(x*x+y*y),a=Atan2(y,x),u=(x+y)*.707f,v=(x-y)*.707f;
                bool line=i switch {
                    0=>Abs(v)<.085f && Abs(u)<.85f || Abs(u+.42f)<.045f && Abs(v)<.31f || Abs(r-.69f)<.025f && y>0,
                    1=>Abs(r-.78f)<.036f || Abs(x-.57f*y+(y>0?.15f:-.15f))<.152f && Abs(y)<.91f,
                    2=>Abs(y)<.75f && Abs(x)<.87f && Abs(Sin((y-.44f*x*x)*10))<.43f,
                    3=>Abs(Abs(y)-.36f+x*.55f)<.085f && Abs(x)<.59f || Abs(Abs(y)-.63f+x*.55f)<.06f && Abs(x)<.32f,
                    4=>Abs(r-.52f)<.055f && y>0 || Abs(y+.17f-.09f*Sin(5*x))<.056f && Abs(x)<.87f || Abs(y+.47f)<.055f && Abs(x)<.46f,
                    _=>Abs(Abs(x)+Abs(y)*.8f-.68f)<.06f || Abs(x)<.06f && Abs(y)<.48f
                };
                if(line) return new Color(1,.91f,.65f);
                return new Color(.06f,.2f,.26f)+new Color(.07f,.31f,.29f,0)*Clamp01(1-r+.1f*Sin(6*a));
            });
        }
        public void Dispose()
        {
            foreach(var t in Masks) Object.Destroy(t);
            foreach(var t in Icons) Object.Destroy(t);
            Object.Destroy(Map); Object.Destroy(Arrow); Object.Destroy(Dot);
        }
    }
}
