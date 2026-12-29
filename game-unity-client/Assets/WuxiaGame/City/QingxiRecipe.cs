using System;
using EngineCore.World;
using UnityEngine;
using static UnityEngine.Mathf;

namespace WuxiaGame.City
{
    [Serializable] public sealed class QingxiRecipe
    {
        [Serializable] public class Pad { public float x,z,a,r,y,m; }
        [Serializable] public class Site
        {
            public string key,name;
            public int id;
            public float x,y,z,yaw;
            public Vector3 Point=>new(x,y,z);
        }
        [Serializable] public class Person
        {
            public string name;
            public string[] colors;
            public int model,hat,sword;
            public float scale;
            public Vector3 start,end;
        }
        [Serializable] public class Jump { public string id; public Vector3 start,end; public int steps; }
        public BankNode[] nodes;
        public Pad[] pads,ends;
        public Site[] pieces;
        public Person[] people;
        public Fixture[] lamps;
        public Jump[] jumps;
        public Vector3[] decals;
        public static readonly string[] Rocks={"boulder_01","rock_07","coast_rocks_01","coast_rocks_02","moss_01","dry_branches_medium_01","fern_02"};
        public static readonly string[] Leaves={"green_bamboo","red_maple","willow_frond","reed_grass"};
        public static float Smooth(float a,float b,float v)=>SmoothStep(0,1,InverseLerp(a,b,v));
        public static float Distance(Pad p,float x,float z)=>new Vector2(Max(0,Abs(x-p.x)-p.a),Max(0,Abs(z-p.z)-p.r)).magnitude;
        static float Level(Pad[] list,float x,float z,float h)
        {
            foreach(var p in list) h=Lerp(p.y,h,Smooth(0,p.m,Distance(p,x,z)));
            return h;
        }
        static readonly Vector2[] Road={new(0,-64),new(-4,-32),new(-4,-18),new(-4,-9),new(18,-9),new(18,24),new(-14,36),new(-2,52),new(14,58),new(4,72),new(4,85)};
        public static float RoadMask(float x,float z)
        {
            float d=Min(Abs(x-54)+Max(0,Abs(z+32)-16),Max(Abs(x)-12,Abs(z+46)-4));
            d=Min(d,Max(Abs(x-4)-9,Abs(z-82)-3));
            for(int i=1;i<Road.Length;i++)
            {
                var a=Road[i]-Road[i-1]; var b=new Vector2(x,z)-Road[i-1];
                d=Min(d,(b-a*Clamp01(Vector2.Dot(a,b)/a.sqrMagnitude)).magnitude);
            }
            return 1-Smooth(1.6f,2.4f,d);
        }
        public float SampleHeight(Channel river,float x,float z)
        {
            float h=1.9f+6.3f*Smooth(-22,16,z)+22.3f*Smooth(26,68,z)+4.3f*Smooth(66,88,z);
            h+=Smooth(62,119,Abs(x))*(22+10*Sin(z*.09f));
            h+=2.4f*(PerlinNoise(121+x*.047f,141+z*.047f)-.5f)+.8f*(PerlinNoise(42+x*.21f,51+z*.21f)-.5f);
            h=Lerp(h,28.5f+Smooth(46,65,z)*5,(1-Smooth(6,21,Abs(x+48)))*Smooth(35,45,z));
            h=Level(pads,x,z,h);
            h=Lerp(34.2f,h,Smooth(2,5,new Vector2(x-22,z-72).magnitude));
            // 潭岸石坪和栈道以同一地表承托，避免木板下陷或岸边视点悬空。
            h=Lerp(2.8f,h,Smooth(2.8f,6,new Vector2(x+46,z-8).magnitude));
            h=Lerp(1.22f,h,Smooth(0,1.3f,Max(Abs(x-16)-11,Abs(z+40.2f)-2.25f)));
            var b=river.Banks(x);
            float edge=Min(z-b.x,b.y-z);
            float bed=Lerp(-3.4f,-1.85f,Smooth(7.5f,14.5f,new Vector2(x+46,z-24).magnitude));
            float cut=Smooth(-1.1f,1.65f,edge);
            if(Abs(x+46)<16) cut*=1-Smooth(34,37,z);
            h=Lerp(h,bed,cut);
            return Level(ends,x,z,Min(39,h));
        }
    }
}
