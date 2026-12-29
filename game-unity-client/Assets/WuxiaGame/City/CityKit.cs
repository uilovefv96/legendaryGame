using System.Linq;
using System.Collections;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;
using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.Rendering;

namespace WuxiaGame.City
{
    // 多个原型共用九套底材，局部染色、发光及遮挡分类进入顶点属性。
    public sealed class CityKit
    {
        readonly Dictionary<string, Mesh> meshes = new();
        readonly List<Mesh> strips=new();
        readonly Material[] materials = new Material[9];
        readonly Dictionary<Mesh,Material[]> slots = new();
        public readonly Material water = new(Resources.Load<Shader>("Canal"));
        const string Root="city/tex/";

        internal CityKit(EngineCore.World.WalkSurface map,CityContent content)
        {
            for (int i=0;i<materials.Length;i++)
            {
                var mat=new Material(Resources.Load<Shader>("Architecture"));
                mat.SetTexture("_BaseMap",content.Get<Texture2D>(Root+"diffuse"+i));
                mat.SetTexture("_Detail",content.Get<Texture2D>(Root+"normal"+i));
                mat.SetTexture("_Grain",content.Get<Texture2D>(Root+"roughness"+i));
                materials[i]=mat;
                if (i==0)
                {
                    mat.SetTexture("_RoadMask",content.Get<Texture2D>(Root+"roads"));
                    mat.SetTexture("_Moss",content.Get<Texture2D>(Root+"diffuse6"));
                    mat.SetVector("_BoundsXZ",new Vector4(map.left,map.south,map.right-map.left,map.north-map.south));
                }
            }
        }

        static (int,string,float) Surface(string s)
        {
            s=s.ToLowerInvariant();
            if (s=="rock") return (8,"839193",0);
            if (s.Contains("lantern") || s.Contains("ember")) return (2,"FF8129",1);
            if (s.Contains("warmpaper")) return (2,"FFD481",.32f);
            if (s.Contains("roof")) return (1,s.Contains("dark")?"364858":"52687B",0);
            if (s.Contains("gold") || s.Contains("brass")) return (2,"E4AF55",0);
            if (s.Contains("leaf")) return (6,s.Contains("dark")?"345D3A":s.Contains("mid")?"548441":"89A54A",0);
            if (s.Contains("bamboo")) return (4,"789449",0);
            if (s.Contains("bark")) return (4,"65432B",0);
            if (s.Contains("woodaccent") || s.Contains("banner") || s.Contains("vermilion")) return (2,"963623",0);
            if (s.Contains("wood") || s.Contains("timber")) return (2,"884226",0);
            if (s.Contains("plaque") || s.Contains("interior") || s.Contains("iron")) return (2,"302427",0);
            if (s.Contains("plaster") || s.Contains("jianan")) return (3,"F9EDD7",0);
            if (s.Contains("wall") || s.Contains("masonry")) return (3,"8D9797",0);
            if (s.Contains("bronze")) return (8,"517067",0);
            if (s.Contains("canvas")) return (2,"A9A78B",0);
            if (s.Contains("ceramic")) return (7,"764832",0);
            return (5,"AFB6B0",0);
        }

        readonly Dictionary<string,int> users=new();
        public Action Begin(District area,CoreCity host,Action<GameObject> complete)
        {
            var keys=area.instances.Select(i=>i.key).Distinct().ToArray();
            var work=new Dictionary<string,AsyncOperationHandle<TextAsset>>();
            foreach(string key in keys)
            {
                users.TryGetValue(key,out int count);
                users[key]=count+1;
                if(!meshes.ContainsKey(key)) work[key]=Addressables.LoadAssetAsync<TextAsset>("city/mesh/"+key);
            }
            void FreeBytes()
            {
                foreach(var op in work.Values) Addressables.Release(op);
                work.Clear();
            }
            IEnumerator Finish()
            {
                foreach(var op in work.Values) if(!op.IsDone) yield return op;
                while(!host.Stream.CanInstantiate()) yield return null;
                GameObject root=null;
                try
                {
                    foreach(var pair in work)
                        if(!meshes.ContainsKey(pair.Key)) meshes.Add(pair.Key,Decode(pair.Key,pair.Value.Result));
                    root=area.Load(this,host.transform);
                }
                catch(Exception ex) { Debug.LogException(ex); Release(area); }
                finally { FreeBytes(); }
                complete(root);
            }
            var routine=host.StartCoroutine(Finish());
            return ()=>{ if(routine!=null) host.StopCoroutine(routine); FreeBytes(); Release(area); };
        }

        public void Release(District area)
        {
            foreach(string key in area.instances.Select(i=>i.key).Distinct())
            {
                if(--users[key]>0) continue;
                users.Remove(key);
                if(!meshes.Remove(key,out var mesh)) continue;
                slots.Remove(mesh);
                UnityEngine.Object.Destroy(mesh);
            }
        }

        internal void Include(string key,TextAsset raw)=>meshes[key]=Decode(key,raw);
        internal Material SurfaceAt(int index)=>materials[index];
        internal void Dispose()
        {
            foreach(var strip in strips) UnityEngine.Object.Destroy(strip);
            foreach(var mesh in meshes.Values) UnityEngine.Object.Destroy(mesh);
            foreach(var material in materials) UnityEngine.Object.Destroy(material);
            UnityEngine.Object.Destroy(water);
        }
        Mesh Decode(string key,TextAsset raw)
        {

            using var input=new BinaryReader(new MemoryStream(raw.bytes));
            int count=input.ReadInt32();
            var vertices=new List<Vector3>(); var colors=new List<Color32>(); var uv=new List<Vector2>();
            var groups=new SortedDictionary<int,List<int>>();
            for (int part=0;part<count;part++)
            {
                string name="";
                byte b; while ((b=input.ReadByte())!=0) name+=(char)b;
                var (slot,tint,glow)=Surface(name);
                ColorUtility.TryParseHtmlString("#"+tint,out var c);
                c=c.linear; c.a=glow;
                int nv=input.ReadInt32(), ni=input.ReadInt32(), offset=vertices.Count;
                var data=new Vector2(slot==1?.67f:slot==2?.8f:.53f, slot==6||key=="bamboo_grove"?2:1);
                for (int i=0;i<nv;i++)
                {
                    vertices.Add(new Vector3(input.ReadSingle(),input.ReadSingle(),input.ReadSingle()));
                    colors.Add(c); uv.Add(data);
                }
                if (!groups.TryGetValue(slot,out var ids)) groups.Add(slot,ids=new List<int>());
                for (int i=0;i<ni;i++) ids.Add(offset+input.ReadInt32());
            }
            var mesh=new Mesh { name=key,indexFormat=IndexFormat.UInt32 };
            mesh.SetVertices(vertices); mesh.SetColors(colors); mesh.SetUVs(0,uv);
            mesh.subMeshCount=groups.Count;
            var mats=new List<Material>();
            foreach (var pair in groups)
            {
                mesh.SetTriangles(pair.Value,mats.Count);
                mats.Add(materials[pair.Key]);
            }
            mesh.RecalculateNormals();
            slots[mesh]=mats.ToArray();
            mesh.UploadMeshData(true);

            return mesh;
        }

        public Transform Spawn(string key,Transform parent,Vector3 position,float yaw)
        {
            var mesh=meshes[key];
            var obj=new GameObject(key);
            obj.transform.SetParent(parent,false);
            obj.transform.SetLocalPositionAndRotation(position,Quaternion.Euler(0,yaw,0));
            obj.AddComponent<MeshFilter>().sharedMesh=mesh;
            obj.AddComponent<MeshRenderer>().sharedMaterials=slots[mesh];
            return obj.transform;
        }

        public void Strip(Transform parent,string name,int slot,int divisions,Func<float,int,Vector3> at,string tint)
        {
            var obj=new GameObject(name);
            obj.transform.SetParent(parent,false);
            var mesh=new Mesh { name=name };
            strips.Add(mesh);
            var vertices=new List<Vector3>(); var ids=new List<int>();
            var uv=new List<Vector2>(); var colors=new List<Color>();
            ColorUtility.TryParseHtmlString("#"+tint,out var c);
            c=c.linear; c.a=0;
            for (int i=0;i<=divisions;i++)
            {
                for (int k=0;k<2;k++)
                {
                    vertices.Add(at((float)i/divisions,k));
                    colors.Add(c);
                    uv.Add(new Vector2(slot<0?k:.43f,name=="Flagstone"?-1:0));
                }
                int j=i*2;
                if (i!=0) ids.AddRange(new[]{j-2,j-1,j,j,j-1,j+1});
            }
            mesh.SetVertices(vertices); mesh.SetColors(colors); mesh.SetUVs(0,uv); mesh.SetTriangles(ids,0);
            mesh.RecalculateNormals();
            obj.AddComponent<MeshFilter>().sharedMesh=mesh;
            obj.AddComponent<MeshRenderer>().sharedMaterial=slot<0?water:materials[slot];
            obj.layer=slot<0?4:27;
        }
    }
}
