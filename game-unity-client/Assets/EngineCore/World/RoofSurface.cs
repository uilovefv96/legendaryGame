using System;
using System.Collections.Generic;
using UnityEngine;

namespace EngineCore.World
{
    [Serializable] public sealed class RoofGrid
    {
        public string key;
        public int density,left,south,width;
        public int[] heights;

        public float Height(float x,float z)
        {
            int ix=Mathf.RoundToInt(x*density)-left, iz=Mathf.RoundToInt(z*density)-south;
            if(ix<0 || ix>=width || iz<0 || iz*width>=heights.Length) return 0;
            return heights[iz*width+ix]*.01f;
        }
    }

    // 与地面独立的单向着陆层；桥下与城门洞仍走原有地表。
    public sealed class RoofSurface
    {
        readonly List<(RoofGrid grid,Vector3 center,Quaternion inverse)> pieces=new();
        public void Add(RoofGrid grid,Vector3 center,float yaw)=>pieces.Add((grid,center,Quaternion.Euler(0,-yaw,0)));
        readonly List<(Rect bounds,float y)> decks=new();
        public void AddDeck(Rect bounds,float y)=>decks.Add((bounds,y));
        public float Height(Vector3 at)
        {
            float top=0;
            foreach(var item in pieces)
            {
                var d=at-item.center;
                if(Mathf.Abs(d.x)>15 || Mathf.Abs(d.z)>15) continue;
                var local=item.inverse*d;
                float localY=item.grid.Height(local.x,local.z);
                if(localY>0) top=Mathf.Max(top,item.center.y+localY);
            }
            // 露台与上檐重叠时，优先选择脚下够得着的最高平台。
            foreach(var deck in decks)
                if(deck.bounds.Contains(new Vector2(at.x,at.z)) && deck.y<=at.y+.08f && (top>at.y+.08f || deck.y>top)) top=deck.y;
            return top;
        }

        // 墙脚禁行区外扩了角色半径，补齐墙顶外缘投影，避免高空也被墙脚挡住。
        float Support(WalkSurface map,Vector3 p,out bool ground,out float y)
        {
            ground=map.Sample(p.x,p.z,out y);
            float h=Height(p);
            if(ground || h>0) return h;
            foreach(var axis in Axes)
            {
                float edge=Height(p+axis*.62f);
                if(edge>0) return edge;
            }
            return 0;
        }
        static readonly Vector3[] Axes={Vector3.forward,Vector3.back,Vector3.left,Vector3.right};

        // 只接受脚下可站立的投影；下檐后转自由落体，不吸附到街面或河心。
        public Vector3 Move(WalkSurface map,Vector3 p,Vector3 delta,bool airborne,out float floor)
        {
            int n=Mathf.Max(1,Mathf.CeilToInt(delta.magnitude/.08f));
            delta/=n;
            float initial=Support(map,p,out _,out floor);
            if(initial<=p.y+.08f) floor=Mathf.Max(initial,floor);
            for(int i=0;i<n;i++)
            {
                var q=p+delta;
                float roof=Support(map,q,out bool ground,out float y);
                if(roof>0 && roof<=p.y+(airborne?.08f:.42f)) y=roof;
                else
                {
                    // 允许在陡坡上空掠过，但不能从崖脚徒步贴壁爬升。
                    bool aboveSlope=airborne && map.terrainSlopeDeg!=null && p.y>=y && map.terrainSlopeDeg(q.x,q.z)>42;
                    if(!ground && !aboveSlope) break;
                    if(roof>0 && p.y>y+2.4f && Height(p)>0 && p.y>=Height(p)-.1f) break;
                }
                floor=y;
                q.y=airborne || p.y-y>.48f?p.y:y;
                p=q;
            }
            return p;
        }
    }
}
