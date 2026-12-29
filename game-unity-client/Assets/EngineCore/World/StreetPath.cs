using System.Collections.Generic;
using UnityEngine;

namespace EngineCore.World
{
    // 按需搜索米格，路线倒序存放。每条边及抄近路的线段都用真实角色半径扫掠。
    public sealed class StreetPath
    {
        readonly WalkSurface map;
        readonly Dictionary<Vector2Int,Vector2Int> parent=new();
        readonly Queue<Vector2Int> open=new();
        readonly List<Vector3> path=new();
        static readonly Vector2Int[] Directions={Vector2Int.right,Vector2Int.left,Vector2Int.up,Vector2Int.down};
        Vector3 goal;
        float next;
        public StreetPath(WalkSurface surface)=>map=surface;
        public Vector3 Nearest(Vector3 p)
        {
            int x=Mathf.RoundToInt(p.x),z=Mathf.RoundToInt(p.z);
            for(int r=0;r<=12;r++)
            for(int i=-r;i<=r;i++) for(int j=-r;j<=r;j++)
                if(map.Sample(x+i,z+j,out float y,.32f)) return new Vector3(x+i,y,z+j);
            throw new System.InvalidOperationException("无落脚点："+p);
        }
        static Vector2Int Cell(Vector3 p)=>new(Mathf.RoundToInt(p.x),Mathf.RoundToInt(p.z));
        static Vector3 Point(Vector2Int p)=>new(p.x,0,p.y);
        static Vector3 Flat(Vector3 d)=>new(d.x,0,d.z);
        public bool Clear(Vector3 a,Vector3 b)
        {
            var d=Flat(b-a);
            int steps=Mathf.CeilToInt(d.magnitude/.085f);
            for(int i=1;i<=steps;i++)
            {
                var q=a+d*((float)i/steps);
                if(!map.Sample(q.x,q.z,out _,.22f)) return false;
            }
            return true;
        }
        void Search(Vector3 from,Vector3 to)
        {
            goal=to;
            path.Clear(); open.Clear(); parent.Clear();
            var start=Cell(Nearest(from));
            var end=Cell(Nearest(to));
            open.Enqueue(start); parent.Add(start,start);
            while(open.Count>0)
            {
                var a=open.Dequeue();
                if(a==end)
                {
                    if(Clear(Point(a),to)) path.Add(to);
                    for(;;)
                    {
                        path.Add(Point(a));
                        if(a==start) return;
                        a=parent[a];
                    }
                }
                foreach(var dir in Directions)
                {
                    var b=a+dir;
                    if(parent.ContainsKey(b) || !Clear(Point(a),Point(b))) continue;
                    parent.Add(b,a); open.Enqueue(b);
                }
            }
        }
        public Vector3 Steer(Vector3 from,Vector3 to,float speed)
        {
            var delta=Flat(to-from);
            if(!Clear(from,to))
            {
                if(Time.time>=next && (path.Count==0 || Flat(goal-to).sqrMagnitude>.64f))
                {
                    Search(from,to);
                    next=Time.time+.45f;
                }
                while(path.Count>1 && Clear(from,path[^2])) path.RemoveAt(path.Count-1);
                if(path.Count==0 || !Clear(from,path[^1])) { path.Clear(); return Vector3.zero; }
                delta=Flat(path[^1]-from);
            }
            else path.Clear();
            return Vector3.ClampMagnitude(delta/Mathf.Max(.001f,Time.deltaTime),speed);
        }
    }
}
