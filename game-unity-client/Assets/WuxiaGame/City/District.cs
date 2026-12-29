using System;
using System.Collections.Generic;
using EngineCore.World;
using UnityEngine;

namespace WuxiaGame.City
{
    [Serializable] public class Piece { public string key,id; public float x,z,yaw; public float[] box; }
    [Serializable] public class Fixture
    {
        public string key,color;
        public float x,z,height,range,power;
        public bool shadow;
        [NonSerialized] public Light light;
    }
    [Serializable] public class District
    {
        public string code,name;
        public float x,z;
        public Piece[] instances;
        public Fixture[] lamps;
        public Vector3 Center=>new(x,0,z);

        internal static void Barrier(Transform parent,Vector3 center,Vector3 size)
        {
            var obstacle=new GameObject("Environment"){layer=EngineCore.FollowCamera.EnvironmentLayer};
            obstacle.transform.SetParent(parent,false);
            obstacle.transform.localPosition=center;
            obstacle.AddComponent<BoxCollider>().size=size;
        }

        public GameObject Load(CityKit kit, Transform parent)
        {
            var root=new GameObject("Chunk_"+code);
            root.transform.SetParent(parent,false);
            root.transform.position=Center;
            foreach (var item in instances)
            {
                var obj=kit.Spawn(item.key,root.transform,new Vector3(item.x,0,item.z),item.yaw);
                bool foliage=item.key=="ancient_tree"||item.key=="bamboo_grove";
                if (item.key=="arch_bridge") continue;
                var bounds=obj.GetComponent<MeshFilter>().sharedMesh.bounds;
                if (item.box is { Length:5 })
                {
                    var b=item.box;
                    bounds=new Bounds(new Vector3((b[0]+b[2])/2-item.x,b[4]/2,(b[1]+b[3])/2-item.z),
                        new Vector3(b[2]-b[0],b[4],b[3]-b[1]));
                }
                if (!foliage)
                {
                    var center=obj.localPosition+bounds.center;
                    var size=bounds.size;
                    // 墙身、柱脚与移动禁行区同源；上层单独挡住挑出的屋檐，桥下保持通行。
                    if(item.key is not ("stone_well" or "plaza_monument"))
                    {
                        float y=Mathf.Min(3.45f,size.y*.62f);
                        Barrier(root.transform,center+Vector3.up*y*.5f,new Vector3(size.x,size.y-y,size.z));
                    }
                }
                var trigger=new GameObject("Canopy");
                trigger.transform.SetParent(root.transform,false);
                trigger.transform.localPosition=obj.localPosition+bounds.center+new Vector3(-.9f,0,.9f);
                trigger.layer=foliage?OcclusionCutaway.Foliage:OcclusionCutaway.Roof;
                var box=trigger.AddComponent<BoxCollider>();
                box.isTrigger=true;
                box.size=bounds.size+new Vector3(1.8f,0,1.8f);
            }
            foreach(var l in lamps)
            {
                var light=new GameObject(l.key+"_灯").AddComponent<Light>();
                light.transform.SetParent(root.transform,false);
                light.transform.localPosition=new Vector3(l.x,l.height,l.z);
                ColorUtility.TryParseHtmlString("#"+l.color,out var c);
                light.enabled=false; light.type=LightType.Point; light.color=c; light.range=l.range;
                if (l.shadow && Application.platform!=RuntimePlatform.WebGLPlayer)
                {
                    light.shadows=LightShadows.Soft;
                    light.shadowCustomResolution=512;
                }
                l.light=light;
            }
            return root;
        }
    }
    [Serializable] public class Atlas : WalkSurface
    {
        public District[] areas;
        public float elevationDeg,azimuthDeg,aim;
        readonly List<Fixture> visible=new(104);
        sealed class ByDistance : IComparer<Fixture>
        {
            public Vector3 origin;
            public int Compare(Fixture a,Fixture b)=>(a.light.transform.position-origin).sqrMagnitude.CompareTo((b.light.transform.position-origin).sqrMagnitude);
        }
        readonly ByDistance distance=new();
        public string Nearest(Vector3 p)
        {
            float best=float.MaxValue;
            string result="";
            foreach(var a in areas)
            {
                float d=(a.Center-p).sqrMagnitude;
                if(d<best) { best=d; result=a.name; }
            }
            return result;
        }
        public int Illuminate(Vector3 p,float multiplier)
        {
            visible.Clear();
            foreach(var a in areas) foreach(var l in a.lamps)
                if(l.light && l.light.gameObject.activeInHierarchy) visible.Add(l);
            bool web=Application.platform==RuntimePlatform.WebGLPlayer;
            int shadows=0;
            distance.origin=p;
            visible.Sort(distance);
            for(int i=0;i<visible.Count;i++)
            {
                var l=visible[i];
                l.light.enabled=!web||i<6;
                if(l.shadow && !web) l.light.shadows=shadows++<6?LightShadows.Soft:LightShadows.None;
                float flicker=l.key=="tiejiangpu_forge"?1+.12f*Mathf.Sin(12*Mathf.PI*Time.time):1;
                l.light.intensity=l.power*multiplier*flicker;
            }
            return web?Math.Min(6,visible.Count):visible.Count;
        }
    }
}
