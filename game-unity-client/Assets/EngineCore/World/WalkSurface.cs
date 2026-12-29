using System;
using UnityEngine;

namespace EngineCore.World
{
    [Serializable] public class Bridge
    {
        public float x, z, length, width, rise, baseHeight, rail;
        public float Height(float at) => baseHeight + rise * Mathf.Sin(Mathf.PI * Mathf.Clamp01((at-z)/length+.5f));
    }
    [Serializable] public class Obstacle { public float left, right, south, north; }
    [Serializable] public class BankNode { public float x, z, r; }
    [Serializable] public class Channel
    {
        public BankNode[] nodes;
        // 以 X 单调折线描述两岸；渲染与禁行共用相同的分段插值。
        public Vector2 Banks(float x)
        {
            for (int i=1; i<nodes.Length; i++)
            {
                var a=nodes[i-1]; var b=nodes[i];
                if (x>b.x && i<nodes.Length-1) continue;
                float t=Mathf.InverseLerp(a.x,b.x,x);
                float z=Mathf.Lerp(a.z,b.z,t), r=Mathf.Lerp(a.r,b.r,t);
                return new Vector2(z-r,z+r);
            }
            throw new InvalidOperationException("河道缺失控制点");
        }
    }
    [Serializable] public class WalkSurface
    {
        [NonSerialized] public Func<float,float,float> terrainHeight,terrainSlopeDeg;
        public RoofGrid[] roofs;
        [NonSerialized] public RoofSurface landing;
        public Channel[] waterways;
        public Obstacle[] blocks;
        public Bridge[] bridges;
        public float bedZM, waterZM, bankHeightM;
        public float left, right, south, north;

        public bool Sample(float x, float z, out float height, float radius=.22f)
        {
            height=terrainHeight?.Invoke(x,z)??0;
            if (x<left+radius || x>right-radius || z<south+radius || z>north-radius) return false;
            foreach (var box in blocks)
                if (x>box.left-radius && x<box.right+radius && z>box.south-radius && z<box.north+radius) return false;
            foreach (var b in bridges)
            {
                float side=Mathf.Abs(x-b.x)-b.width*.5f, end=Mathf.Abs(z-b.z)-b.length*.5f;
                if (end<=.00001f && side<b.rail+radius)
                {
                    if (side> -radius) return false;
                    height=b.Height(z);
                    return true;
                }
                if (side<=0 && end>0 && end<.6f) height=Mathf.Lerp(b.baseHeight,height,end/.6f);
            }
            foreach (var river in waterways)
            {
                var banks=river.Banks(x);
                if (z>banks.x-radius-.24f && z<banks.y+radius+.24f) return false;
            }
            return terrainSlopeDeg==null || terrainSlopeDeg(x,z)<=42;
        }

        // 离线行走按小步扫过，避免掉帧时穿过薄墙；联机最终坐标仍由服务端裁决。
        public Vector3 Move(Vector3 p, Vector3 delta)
        {
            int steps=Mathf.Max(1,Mathf.CeilToInt(delta.magnitude/.09f));
            delta/=steps;
            while (steps-->0)
            {
                if (Sample(p.x+delta.x,p.z,out float y)) p=new Vector3(p.x+delta.x,y,p.z);
                if (Sample(p.x,p.z+delta.z,out y)) p=new Vector3(p.x,y,p.z+delta.z);
            }
            return p;
        }
    }
}
