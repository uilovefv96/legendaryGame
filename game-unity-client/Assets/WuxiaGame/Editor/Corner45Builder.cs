using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using Object = UnityEngine.Object;

namespace WuxiaGame.Editor
{
    // 仅独立验收包有固定的单日光、高度雾和 L1 探针，常规构建不参与裁剪。
    sealed class Corner45Variants : UnityEditor.Build.IPreprocessShaders
    {
        public int callbackOrder=>10000;
        public void OnProcessShader(Shader shader,UnityEditor.Rendering.ShaderSnippetData snippet,
            IList<UnityEditor.Rendering.ShaderCompilerData> variants)
        {
            if(!Environment.GetCommandLineArgs().Contains("WuxiaGame.Editor.Corner45Builder.Build") ||
                shader.name!="Universal Render Pipeline/Lit" || snippet.passName!="ForwardLit")return;
            var unused=new HashSet<string>{"FOG_EXP","FOG_EXP2","_LIGHT_COOKIES","_ADDITIONAL_LIGHT_SHADOWS",
                "_SHADOWS_SOFT_LOW","_SHADOWS_SOFT_MEDIUM","_MAIN_LIGHT_SHADOWS_SCREEN","PROBE_VOLUMES_L2",
                "_MAIN_LIGHT_SHADOWS","_SCREEN_SPACE_OCCLUSION","DYNAMICLIGHTMAP_ON","DEBUG_DISPLAY","LOD_FADE_CROSSFADE"};
            if(variants.Count==0)return;
            var common=variants[0].shaderKeywordSet.GetShaderKeywords().Select(k=>k.name).ToHashSet();
            foreach(var v in variants)common.IntersectWith(v.shaderKeywordSet.GetShaderKeywords().Select(k=>k.name));
            unused.ExceptWith(common);
            for(int i=variants.Count-1;i>=0;i--)
            {
                var keys=variants[i].shaderKeywordSet.GetShaderKeywords().Select(k=>k.name).ToArray();
                if(keys.Any(unused.Contains))variants.RemoveAt(i);
            }
            if(variants.Count==0)throw new UnityEditor.Build.BuildFailedException("样板角缺少 ForwardLit 变体");
            Debug.Log($"Corner45: {snippet.shaderType} 保留 {variants.Count} 个变体");
        }
    }
    // 仅生成独立 PC 样板；所有烘焙和导入产物都放在本机资产目录。
    public static class Corner45Builder
    {
        const string Root="Assets/WuxiaGame/Art/Local/Corner45/";
        const string ScenePath=Root+"Qingxi45.unity";
        const string Data="Assets/WuxiaGame/Data/";
        static readonly Dictionary<string,Material> Mats=new();
        static readonly Dictionary<string,GameObject> Models=new();
        static T Load<T>(string name) where T:Object => AssetDatabase.LoadAssetAtPath<T>(Root+name);
        static T Save<T>(T obj,string name) where T:Object
        {
            // 重复构建保留材质对象身份，避免预制体序列化旧对象产生空引用。
            if (obj is Material material && Load<Material>(name) is Material existing && existing)
            {
                existing.shader = material.shader;
                existing.CopyPropertiesFromMaterial(material);
                existing.enableInstancing = material.enableInstancing;
                Object.DestroyImmediate(material);
                EditorUtility.SetDirty(existing);
                return existing as T;
            }
            AssetDatabase.CreateAsset(obj,Root+name);
            return obj;
        }
        static void Configure()
        {
            foreach(var file in Directory.GetFiles(Root).Where(p=>p.EndsWith(".hdr")||p.EndsWith(".jpg")&&new[]{"Tile","Bank","Roof"}.Any(s=>Path.GetFileName(p).StartsWith(s))))
            {
                var importer=(TextureImporter)AssetImporter.GetAtPath(file);
                if(importer.maxTextureSize<4096){importer.maxTextureSize=4096;importer.SaveAndReimport();}
            }
            foreach(string file in new[]{"FlagshipRenderer.asset","PCFlagship.asset"})
                if(!File.Exists(Root+file)) AssetDatabase.CopyAsset(Data+file,Root+file);
            var renderer=Load<UniversalRendererData>("FlagshipRenderer.asset");
            var ao=new SerializedObject(renderer.rendererFeatures.First(x=>x.name.Contains("SSAO")));
            ao.FindProperty("m_Settings.Downsample").boolValue=true;
            ao.FindProperty("m_Settings.AfterOpaque").boolValue=true;
            ao.FindProperty("m_Settings.Radius").floatValue=.45f;
            ao.ApplyModifiedPropertiesWithoutUndo();
            var urp=Load<UniversalRenderPipelineAsset>("PCFlagship.asset");
            var settings=new SerializedObject(urp);
            settings.FindProperty("m_RendererDataList").GetArrayElementAtIndex(0).objectReferenceValue=renderer;
            settings.FindProperty("m_LightProbeSystem").intValue=1;
            settings.FindProperty("m_ShEvalMode").intValue=3;
            settings.FindProperty("m_ShadowDistance").floatValue=75;
            settings.FindProperty("m_ReflectionProbeBoxProjection").boolValue=true;
            settings.ApplyModifiedPropertiesWithoutUndo();
            AssetDatabase.SaveAssets();
            QualitySettings.renderPipeline=urp;
        }
        static void Materials()
        {
            foreach(string line in File.ReadLines(Root+"maps.txt"))
            {
                var row=line.Split('|');string id=row[0],key=id+":"+row[1];
                var m=new Material(Shader.Find("Universal Render Pipeline/Lit")){enableInstancing=true};
                m.SetFloat("_Smoothness",.27f);
                if(row[2]=="")row[2]=id=="A1"?"A12Color.png":"TileColor.jpg";
                m.SetTexture("_BaseMap",Load<Texture2D>(row[2]));
                m.SetColor("_BaseColor",id=="A5"?new Color(.74f,.68f,.58f):Color.white);
                if(row[3]!="")
                {
                    var imp=(TextureImporter)AssetImporter.GetAtPath(Root+row[3]);
                    if(imp.textureType!=TextureImporterType.NormalMap){imp.textureType=TextureImporterType.NormalMap;imp.SaveAndReimport();}
                    m.SetTexture("_BumpMap",Load<Texture2D>(row[3]));m.EnableKeyword("_NORMALMAP");
                }
                if(row[4]!="")
                {
                    var imp=(TextureImporter)AssetImporter.GetAtPath(Root+row[4]);
                    imp.sRGBTexture=false;imp.swizzleR=TextureImporterSwizzle.B;imp.swizzleG=TextureImporterSwizzle.R;imp.swizzleA=TextureImporterSwizzle.OneMinusG;
                    if(AssetDatabase.WriteImportSettingsIfDirty(Root+row[4]))AssetDatabase.ImportAsset(Root+row[4]);
                    var map=Load<Texture2D>(row[4]);m.SetTexture("_MetallicGlossMap",map);m.SetFloat("_Smoothness",.8f);m.EnableKeyword("_METALLICSPECGLOSSMAP");
                    if(id!="A2"&&id!="D4"){m.SetTexture("_OcclusionMap",map);m.EnableKeyword("_OCCLUSIONMAP");}
                }
                if(id.StartsWith("C")||id=="Fern"||id=="Grass")
                {
                    m.SetFloat("_Cull",0);m.SetFloat("_AlphaClip",1);m.SetFloat("_Cutoff",.42f);m.EnableKeyword("_ALPHATEST_ON");m.renderQueue=2450;
                }
                Mats[key]=Save(m,"M"+Mats.Count+".mat");Mats.TryAdd(id,Mats[key]);
            }
        }
        static GameObject Put(string id,float x,float y,float z,float scale=1,float yaw=0)
        {
            if(!Models.TryGetValue(id,out var template))
            {
                template=new GameObject(id);Models[id]=template;
                var group=template.AddComponent<LODGroup>();var levels=new LOD[3];
                for(int i=0;i<3;i++)
                {
                    var part=Object.Instantiate(Load<GameObject>($"{id}_{i}.fbx"),template.transform);
                    var r=part.GetComponentInChildren<MeshRenderer>();
                    r.sharedMaterials=r.sharedMaterials.Select(m=>m&&Mats.TryGetValue(id+":"+m.name,out var mat)?mat:Mats[id]).ToArray();
                    if(i==0 && !id.StartsWith("C") && id!="Fern" && id!="Grass")
                    {
                        GameObjectUtility.SetStaticEditorFlags(r.gameObject,StaticEditorFlags.ContributeGI);
                        r.gameObject.AddComponent<MeshCollider>();
                    }
                    levels[i]=new LOD(new[]{.32f,.12f,.012f}[i],new Renderer[]{r});
                }
                group.SetLODs(levels);group.RecalculateBounds();
            }
            else template=Object.Instantiate(template);
            template.transform.SetPositionAndRotation(new Vector3(x,y,z),Quaternion.Euler(0,yaw,0));
            template.transform.localScale=Vector3.one*scale;return template;
        }
        // 只生成可流送的套件原型，不打开样板场景，也不写入全局画质设置。
        internal static void PrepareRoute(WorldM1K.WorldM1KArtBundle bundle)
        {
            Mats.Clear();
            Models.Clear();
            foreach (string id in new[] { "Tile", "Bank", "Roof" })
            foreach (string channel in new[] { "Color", "Normal", "ORM" })
            {
                var imp = (TextureImporter)AssetImporter.GetAtPath(Root + id + channel + ".jpg");
                if (imp.maxTextureSize != 4096) { imp.maxTextureSize = 4096; imp.SaveAndReimport(); }
            }
            Materials();
            var leaf = Cutout("C52Color.jpeg", "BambooMask.jpg", "Leaf.png");
            var branch = Cutout("C10Color.png", "BranchMask.png", "Branch.png");
            foreach (var m in Mats.Values.Distinct())
            {
                string tex = m.GetTexture("_BaseMap")?.name;
                if (tex is "C52Color" or "C53Color" or "C10Color")
                {
                    m.shader = Shader.Find("Qingxi45/BambooLeaf");
                    m.SetTexture("_BaseMap", tex == "C10Color" ? branch : leaf);
                    m.SetFloat("_Cutoff", .39f);
                }
                if (tex == "D40Color") m.SetFloat("_OcclusionStrength", .12f);
                if (tex is "A30Color" or "B20Color") m.SetFloat("_Cull", 0);
                if (tex is "A411Color" or "A412Color" or "A40Color") m.SetColor("_BaseColor", new Color(.57f,.69f,.72f));
                EditorUtility.SetDirty(m);
            }
            void Pave(Material m, string id, string color, string normal)
            {
                m.SetTexture(color, Mats[id].GetTexture("_BaseMap"));
                m.SetTexture(normal, Mats[id].GetTexture("_BumpMap"));
                EditorUtility.SetDirty(m);
            }
            Pave(bundle.terrainPbr, "Tile", "_RoadTex", "_RoadNorm");
            Pave(bundle.flagstonePbr, "Tile", "_BaseMap", "_BumpMap");
            Pave(bundle.roofTilePbr, "Roof", "_BaseMap", "_BumpMap");
            Pave(bundle.stoneWallPbr, "Bank", "_BaseMap", "_BumpMap");
            Material Surface(string shader, string file) => Save(new Material(Shader.Find(shader)), "Route" + file + ".mat");
            bundle.waterCanal = Surface("Qingxi45/Water", "Water");
            bundle.mist = Surface("Qingxi45/ValleyMist", "Mist");
            bundle.mist.SetFloat("_DensityScale", .055f);
            var bank = Surface("Qingxi45/WetBank", "Bank");
            Pave(bank, "Bank", "_BaseMap", "_BumpMap");
            bank.SetTexture("_Moss", Mats["B1"].GetTexture("_BaseMap"));
            var lamp = Surface("Universal Render Pipeline/Lit", "Lamp");
            lamp.SetTexture("_BaseMap", Load<Texture2D>("Silk0.png"));
            lamp.SetTexture("_EmissionMap", lamp.GetTexture("_BaseMap"));
            lamp.SetColor("_EmissionColor", new Color(14,5,1));
            lamp.EnableKeyword("_EMISSION");
            var ridge = Save(new Material(Mats["B1"]), "RouteRidge.mat");
            ridge.SetColor("_BaseColor", new Color(.36f,.48f,.54f));
            ridge.SetFloat("_Cull", 0);
            foreach (var m in new[] { lamp, bank, ridge, bundle.mist }) EditorUtility.SetDirty(m);
            AssetDatabase.SaveAssets();
            var prefabs = new List<GameObject>();
            foreach (string id in new[] { "A1","A2","A3","A4","A5","A6","B1","C1","C3","C5","D3","D4","Grass","Fern","Silk","Ridge" })
            {
                var go = new GameObject(id);
                try
                {
                    int count = id is "Silk" or "Ridge" ? 1 : 3;
                    var levels = new LOD[count];
                    for (int i = 0; i < count; ++i)
                    {
                        var source = Load<GameObject>(count == 1 ? id + ".fbx" : $"{id}_{i}.fbx");
                        var part = Object.Instantiate(source, go.transform);
                        var r = part.GetComponentInChildren<MeshRenderer>();
                        if (count == 1) r.sharedMaterial = id == "Silk" ? lamp : ridge;
                        else r.sharedMaterials = r.sharedMaterials.Select(m => id == "B1" ? bank :
                            m && Mats.TryGetValue(id + ":" + m.name, out var match) ? match : Mats[id]).ToArray();
                        if (id == "Ridge") r.shadowCastingMode = ShadowCastingMode.Off;
                        levels[i] = new LOD(new[] { .55f, .18f, .013f }[i], new Renderer[] { r });
                    }
                    if (count > 1)
                    {
                        var group = go.AddComponent<LODGroup>();
                        group.SetLODs(levels);
                        group.RecalculateBounds();
                    }
                    prefabs.Add(PrefabUtility.SaveAsPrefabAsset(go, Root + id + ".prefab"));
                }
                finally { Object.DestroyImmediate(go); }
            }
            bundle.routeKit = prefabs.ToArray();
            // 显式保留同包材质依赖，避免增量打包只收集到 FBX 几何。
            bundle.routeMaterials = Mats.Values.Concat(new[] { bank, lamp, ridge }).Distinct().ToArray();
            EditorUtility.SetDirty(bundle);
            AssetDatabase.SaveAssets();

        }

        static float Height(float x,float z)
        {
            float bank=z+19+Mathf.Sin(x*.24f)*1.4f;
            float rise=Mathf.SmoothStep(-2.6f,0,Mathf.InverseLerp(-4,3,bank));
            float channel=Mathf.SmoothStep(0,1,Mathf.InverseLerp(4,9,Mathf.Abs(x-22-Mathf.Sin(z*.18f)*2)));
            return Mathf.Lerp(-2.6f,rise,channel)+14*Mathf.SmoothStep(0,1,Mathf.InverseLerp(12,49,z));
        }
        static void Land()
        {
            const int N=241;var verts=new Vector3[N*N];var uv=new Vector2[N*N];var ind=new List<int>();
            for(int j=0;j<N;j++)for(int i=0;i<N;i++)
            {
                int k=j*N+i;float x=(i-120)*.5f,z=(j-120)*.5f;
                verts[k]=new Vector3(x,Height(x,z),z);uv[k]=new Vector2(x,z)/3;
                if(i>0&&j>0)ind.AddRange(new[]{k-N-1,k-1,k,k-N-1,k,k-N});
            }
            var mesh=new Mesh{vertices=verts,uv=uv,triangles=ind.ToArray()};mesh.RecalculateNormals();mesh.RecalculateTangents();
            var land=new GameObject("清溪两岸");land.AddComponent<MeshFilter>().sharedMesh=Save(mesh,"Bank.asset");land.AddComponent<MeshRenderer>().sharedMaterial=Mats["Bank"];land.AddComponent<MeshCollider>();
            var road=GameObject.CreatePrimitive(PrimitiveType.Plane);road.name="中轴石径";road.transform.position=new Vector3(0,.02f,-3);road.transform.localScale=new Vector3(.45f,1,2.6f);Mats["Tile"].SetTextureScale("_BaseMap",new Vector2(2,12));road.GetComponent<Renderer>().sharedMaterial=Mats["Tile"];
            Put("A1",-31,0,3);Put("A2",-14,0,-5);Put("D4",0,0,-12);Put("A4",0,.04f,8);Put("A6",22,-2,-4);
            Put("A3",-6,10,36);Put("A5",23,12,43);
            for(int i=0;i<5;i++)Put("D3",0,-4.3f,-18-i*3.62f);
            for(int i=0;i<3;i++){Put("B2",(i-1)*45,11,54,1.3f);Put("B2",(i-1)*45,3,30,1);}
            Put("B2",-53,-2,-4,1.3f,90);Put("B2",54,-2,-4,1.3f,-90);
            UnityEngine.Random.InitState(4500);
            float R(float a,float b)=>UnityEngine.Random.Range(a,b);
            for(int i=0;i<75;i++)
            {
                float x=R(-49,49),z=R(22,50);Put("C2",x,Height(x,z)-.3f,z,R(.65f,1.65f),R(0,360));
            }
            for(int i=0;i<140;i++)
            {
                float x=R(8,41),z=R(2,26);if(Height(x,z)<-.2f)continue;
                Put("C1",x,Height(x,z),z,R(.68f,1.5f),R(0,360));
            }
            for(int i=0;i<4;i++)Put("C5",9+i*1.9f,0,-11+i*3,1,R(0,360));
            for(int i=0;i<230;i++)
            {
                float x=R(-48,48),z=-19-Mathf.Sin(x*.24f)*1.4f+R(-1,3);if(Mathf.Abs(x)<2)continue;
                Put("C3",x,Height(x,z)-.1f,z,R(.7f,1.5f),R(0,360));
                if(i%6==0)Put("B1",x,Height(x,z)-.45f,z,R(.35f,1),R(-20,20));
                Put(i%2==0?"Fern":"Grass",x,Height(x,z+2),z+2,R(.7f,1.8f),R(0,360));
            }
        }
        static void Atmosphere()
        {
            var cam=new GameObject("栈桥北望").AddComponent<Camera>();cam.tag="MainCamera";cam.nearClipPlane=.08f;cam.farClipPlane=180;
            cam.transform.position=new Vector3(0,.2f,-32);cam.transform.LookAt(new Vector3(0,4,0));cam.GetUniversalAdditionalCameraData().renderPostProcessing=true;
            var water=GameObject.CreatePrimitive(PrimitiveType.Plane);water.layer=4;water.name="溪面";water.transform.localScale=new Vector3(12,1,12);water.transform.position=Vector3.down*1.2f;
            Object.DestroyImmediate(water.GetComponent<Collider>());
            var mirror=water.AddComponent<EngineCore.World.PlanarWater>();mirror.source=cam;mirror.height=-1.2f;mirror.water=water.GetComponent<Renderer>().sharedMaterial=Save(new Material(Shader.Find("Linchuan/Canal")),"Water.mat");
            var sun=new GameObject("暮阳").AddComponent<Light>();sun.type=LightType.Directional;sun.transform.rotation=Quaternion.Euler(26,-38,0);sun.shadows=LightShadows.Soft;sun.intensity=1.7f;sun.useColorTemperature=true;sun.colorTemperature=5800;sun.lightmapBakeType=LightmapBakeType.Mixed;RenderSettings.sun=sun;
            RenderSettings.fog=true;RenderSettings.fogColor=new Color32(185,198,206,255);RenderSettings.fogMode=FogMode.Linear;RenderSettings.fogStartDistance=35;RenderSettings.fogEndDistance=112;
            var sky=Save(new Material(Shader.Find("Skybox/Panoramic")),"Sky.mat");sky.SetTexture("_MainTex",Load<Texture2D>("kloofendal_overcast_puresky_4k.hdr"));RenderSettings.skybox=sky;
            RenderSettings.ambientMode=AmbientMode.Skybox;
            var volume=new GameObject("清溪调色").AddComponent<Volume>();volume.isGlobal=true;
            var profile=volume.sharedProfile=Save(ScriptableObject.CreateInstance<VolumeProfile>(),"Grade.asset");
            var tone=profile.Add<Tonemapping>();tone.mode.Override(TonemappingMode.ACES);
            var color=profile.Add<ColorAdjustments>();color.contrast.Override(12);color.saturation.Override(-9);
            var bloom=profile.Add<Bloom>();bloom.threshold.Override(1.15f);bloom.intensity.Override(.15f);
            var split=profile.Add<SplitToning>();split.shadows.Override(new Color(.46f,.49f,.53f));split.highlights.Override(new Color(.54f,.51f,.47f));
            foreach(var c in profile.components)AssetDatabase.AddObjectToAsset(c,profile);
            var apv=new GameObject("山门探针").AddComponent<ProbeVolume>();apv.size=new Vector3(100,32,100);apv.transform.position=new Vector3(0,12,0);
            var probe=new GameObject("水岸反射").AddComponent<ReflectionProbe>();probe.transform.position=new Vector3(0,2,-13);probe.resolution=512;probe.boxProjection=true;probe.size=new Vector3(70,25,65);probe.mode=ReflectionProbeMode.Baked;
        }
        static void WithFlagship(Action operation)
        {
            var previous=QualitySettings.renderPipeline;
            try { operation(); }
            finally { QualitySettings.renderPipeline=previous; }
        }
        public static void Generate()=>WithFlagship(CreateScene);
        public static void Bake()=>WithFlagship(BakeScene);
        public static void Build()=>WithFlagship(BuildScene);
        public static void Refine()=>WithFlagship(RefineScene);
        static Texture2D Cutout(string color,string mask,string output)
        {
            Texture2D Read(string file)
            {
                var t=new Texture2D(2,2);t.LoadImage(File.ReadAllBytes(Root+file));return t;
            }
            var rgb=Read(color);var alpha=Read(mask);var pixels=rgb.GetPixels32();
            for(int i=0;i<pixels.Length;i++)
                pixels[i].a=(byte)(255*alpha.GetPixelBilinear((i%rgb.width+.5f)/rgb.width,(i/rgb.width+.5f)/rgb.height).r);
            rgb.SetPixels32(pixels);rgb.Apply();File.WriteAllBytes(Root+output,rgb.EncodeToPNG());
            Object.DestroyImmediate(rgb);Object.DestroyImmediate(alpha);AssetDatabase.ImportAsset(Root+output);
            return Load<Texture2D>(output);
        }
        static void RefineScene()
        {
            var scene=EditorSceneManager.OpenScene(ScenePath);
            var leaf=Cutout("C52Color.jpeg","BambooMask.jpg","Leaf.png");
            var branch=Cutout("C10Color.png","BranchMask.png","Branch.png");
            foreach(var mat in Object.FindObjectsByType<MeshRenderer>(FindObjectsSortMode.None).SelectMany(r=>r.sharedMaterials).Where(m=>m&&m.HasProperty("_BaseMap")).Distinct())
            {
                var name=mat.GetTexture("_BaseMap")?.name;
                if(name=="C52Color"||name=="C53Color")mat.SetTexture("_BaseMap",leaf);
                if(name=="C10Color")mat.SetTexture("_BaseMap",branch);
                if(name!=null&&name.StartsWith("C1"))mat.SetColor("_BaseColor",new Color(.48f,.57f,.49f));
                if(name=="BankColor")
                {
                    var imp=(TextureImporter)AssetImporter.GetAtPath(Root+"Rocks022NormalGL.jpg");imp.textureType=TextureImporterType.NormalMap;imp.SaveAndReimport();
                    mat.SetTexture("_BaseMap",Load<Texture2D>("Rocks022Color.jpg"));mat.SetTexture("_BumpMap",Load<Texture2D>("Rocks022NormalGL.jpg"));
                    mat.SetTextureScale("_BaseMap",new Vector2(1.6f,1.6f));mat.SetColor("_BaseColor",new Color(.71f,.76f,.69f));
                    mat.DisableKeyword("_METALLICSPECGLOSSMAP");mat.DisableKeyword("_OCCLUSIONMAP");mat.SetFloat("_Smoothness",.38f);
                }
                EditorUtility.SetDirty(mat);
            }
            // 多重阴影及平面反射都会再次绘制植被，按屏占比切换并缩短草丛投影范围。
            int pines=0;
            foreach(var g in Object.FindObjectsByType<LODGroup>(FindObjectsSortMode.None))
            {
                string id=g.name.Split('(')[0];var levels=g.GetLODs();
                if(id=="C2"&&pines++%4!=0){g.gameObject.SetActive(false);continue;}
                bool canopy=id=="C1"||id=="C2";
                bool small=id=="C3"||id=="Grass"||id=="Fern";
                for(int i=0;i<3;i++)
                {
                    levels[i].screenRelativeTransitionHeight=(canopy?new[]{.94f,.69f,.16f}:small?new[]{.52f,.24f,.041f}:new[]{.88f,.43f,.035f})[i];
                    if(id=="C2")levels[i].screenRelativeTransitionHeight=new[]{.64f,.08f,.04f}[i];
                    if(id=="A4")levels[i].screenRelativeTransitionHeight=new[]{.85f,.20f,.03f}[i];
                    if(id=="C1")levels[i].screenRelativeTransitionHeight=new[]{.78f,.18f,.1f}[i];
                    foreach(var r in levels[i].renderers)
                    {
                        if(small||canopy&&i>0||id=="A5"||id=="B2")r.shadowCastingMode=ShadowCastingMode.Off;
                        if(small||canopy||id=="C5"||id=="A5"||id=="A1"||id=="B2"||id=="A3")r.gameObject.layer=27;
                    }
                }
                g.SetLODs(levels);
            }
            AssetDatabase.SaveAssets();EditorSceneManager.SaveScene(scene);
        }
        static void CreateScene()
        {
            var scene=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,NewSceneMode.Single);
            Configure();Materials();Land();Atmosphere();
            var light=new LightingSettings{bakedGI=true,lightmapper=LightingSettings.Lightmapper.ProgressiveGPU,lightmapResolution=10,lightmapMaxSize=2048,directionalityMode=LightmapsMode.CombinedDirectional};
            Lightmapping.lightingSettings=Save(light,"CornerLighting.asset");
            EditorSceneManager.SaveScene(scene,ScenePath);
            var set=Load<ProbeVolumeBakingSet>("CornerAPV.asset")??Save(ScriptableObject.CreateInstance<ProbeVolumeBakingSet>(),"CornerAPV.asset");
            set.minDistanceBetweenProbes=1;set.simplificationLevels=3;set.TryAddScene(AssetDatabase.AssetPathToGUID(ScenePath));
            EditorUtility.SetDirty(set);AssetDatabase.SaveAssets();EditorSceneManager.SaveScene(scene);
            Debug.Log("Corner45: 场景已保存");
        }
        // 将同一小片竹林、芦苇和草丛按材质合并；保留每级几何和原世界变换。
        static void Cluster(LODGroup[] groups)
        {
            int serial=0;
            var patches=groups.Where(g=>new[]{"C1","C3","Fern","Grass"}.Contains(g.name.Split('(')[0]))
                .GroupBy(g=>(g.name.Split('(')[0],Mathf.FloorToInt(g.transform.position.x/10),Mathf.FloorToInt(g.transform.position.z/10)));
            foreach(var patch in patches)
            {
                var members=patch.ToArray();if(members.Length<2)continue;
                var group=new GameObject("林地 "+patch.Key).AddComponent<LODGroup>();
                var lods=members[0].GetLODs();
                for(int i=0;i<lods.Length;i++)
                {
                    var batches=new Dictionary<Material,List<CombineInstance>>();
                    foreach(var source in members)
                    foreach(var r in source.GetLODs()[i].renderers)
                    {
                        var mesh=r.GetComponent<MeshFilter>().sharedMesh;var mats=r.sharedMaterials;
                        for(int j=0;j<mesh.subMeshCount;j++)
                        {
                            var mat=mats[j];if(!batches.ContainsKey(mat))batches.Add(mat,new());
                            batches[mat].Add(new CombineInstance{mesh=mesh,subMeshIndex=j,transform=r.localToWorldMatrix});
                        }
                    }
                    var renderers=new List<Renderer>();
                    foreach(var pair in batches)
                    {
                        var mesh=new Mesh{indexFormat=IndexFormat.UInt32};mesh.CombineMeshes(pair.Value.ToArray(),true,true);
                        var go=new GameObject("植被 "+i){layer=27};go.transform.SetParent(group.transform);
                        go.AddComponent<MeshFilter>().sharedMesh=Save(mesh,$"Patch{serial++}.asset");
                        var r=go.AddComponent<MeshRenderer>();r.sharedMaterial=pair.Key;
                        r.shadowCastingMode=patch.Key.Item1=="C1"&&i==0?ShadowCastingMode.On:ShadowCastingMode.Off;
                        renderers.Add(r);
                    }
                    lods[i].renderers=renderers.ToArray();
                    lods[i].screenRelativeTransitionHeight=patch.Key.Item1=="C1"?new[]{.95f,.38f,.09f}[i]:new[]{.9f,.55f,.13f}[i];
                }
                group.SetLODs(lods);group.RecalculateBounds();
                foreach(var member in members)member.gameObject.SetActive(false);
            }
            Debug.Log("Corner45: 植被合批网格数 "+serial);
        }
        public static void Repair()=>WithFlagship(RepairScene);
        static void RepairScene()
        {
            Configure();var scene=EditorSceneManager.OpenScene(ScenePath);
            var groups=Object.FindObjectsByType<LODGroup>(FindObjectsSortMode.None);
            foreach(string id in new[]{"C1","C3","Fern","Grass"})for(int i=0;i<3;i++)
            {
                var imp=(ModelImporter)AssetImporter.GetAtPath(Root+$"{id}_{i}.fbx");
                if(!imp.isReadable){imp.isReadable=true;imp.SaveAndReimport();}
            }
            var mats=File.ReadAllLines(Root+"maps.txt");var used=new Dictionary<string,Material>();int ix=0;var aliases=new HashSet<string>();
            foreach(var line in mats)
            {
                var row=line.Split('|');var mat=Load<Material>($"M{ix++}.mat");used[row[0]+":"+row[1]]=mat;if(aliases.Add(row[0]))ix++;
                if(row[0]=="C5"&&row[1].StartsWith("Leaves"))
                {
                    mat.SetTexture("_BaseMap",Load<Texture2D>("Leaf.png"));mat.SetFloat("_Cull",0);mat.SetFloat("_AlphaClip",1);mat.SetFloat("_Cutoff",.38f);mat.EnableKeyword("_ALPHATEST_ON");
                    mat.SetColor("_BaseColor",new Color(.65f,.85f,.59f));mat.SetFloat("_Smoothness",.14f);
                }
                if(row[0]=="D4"){mat.SetFloat("_OcclusionStrength",.18f);mat.SetColor("_BaseColor",new Color(1.15f,1.14f,1.1f));}
                if(row[0]=="A3"||row[0]=="B2")mat.SetFloat("_Cull",0);
                EditorUtility.SetDirty(mat);
            }
            foreach(var g in groups)
            {
                var id=g.name.Split('(')[0];var levels=g.GetLODs();
                if(id=="B2"&&g.transform.position.z==30)
                {
                    var pos=g.transform.position;pos.y=4.5f;g.transform.position=pos;
                }
                for(int i=0;i<levels.Length;i++)foreach(var r in levels[i].renderers)
                {
                    if(id=="C5")
                    {
                        var source=Load<GameObject>($"C5_{i}.fbx").GetComponentInChildren<MeshRenderer>();
                        r.sharedMaterials=source.sharedMaterials.Select(m=>used["C5:"+m.name]).ToArray();
                        Debug.Log("C5 槽: "+string.Join(",",source.sharedMaterials.Select(m=>m.name)));
                    }
                    if(id=="A3")r.sharedMaterial=used["A3:Default"];
                    if(id=="C2")levels[i].screenRelativeTransitionHeight=new[]{.32f,.065f,.018f}[i];
                    if(id=="C5")levels[i].screenRelativeTransitionHeight=new[]{.58f,.21f,.04f}[i];
                    if(id=="B2")levels[i].screenRelativeTransitionHeight=new[]{.80f,.27f,.035f}[i];
                }
                g.SetLODs(levels);
            }
            Cluster(groups);
            var sun=RenderSettings.sun;sun.transform.rotation=Quaternion.Euler(26,204,0);sun.intensity=2.25f;sun.shadowStrength=.72f;
            RenderSettings.ambientIntensity=1.28f;RenderSettings.fog=false;
            var profile=Object.FindFirstObjectByType<Volume>().sharedProfile;
            if(profile.TryGet(out ColorAdjustments grade)){grade.postExposure.Override(.22f);grade.contrast.Override(10);EditorUtility.SetDirty(grade);}
            var mirror=Object.FindFirstObjectByType<EngineCore.World.PlanarWater>();
            mirror.water.shader=Shader.Find("Qingxi45/Water");EditorUtility.SetDirty(mirror.water);
            var cam=Camera.main;cam.GetUniversalAdditionalCameraData().requiresDepthTexture=true;
            var fog=GameObject.CreatePrimitive(PrimitiveType.Quad);fog.name="谷地高度雾 35m";fog.layer=27;
            Object.DestroyImmediate(fog.GetComponent<Collider>());fog.transform.SetParent(cam.transform,false);fog.transform.localPosition=Vector3.forward;
            var fogRenderer=fog.GetComponent<MeshRenderer>();fogRenderer.shadowCastingMode=ShadowCastingMode.Off;
            fogRenderer.sharedMaterial=Save(new Material(Shader.Find("Qingxi45/ValleyMist")),"MistHeight.mat");
            fogRenderer.sharedMaterial.SetColor("_Tint",new Color32(185,198,206,255));
            cam.GetComponent<Corner45Probe>().valleyMist=fog;
            var ao=new SerializedObject(Load<UniversalRendererData>("FlagshipRenderer.asset").rendererFeatures.First(x=>x.name.Contains("SSAO")));
            ao.FindProperty("m_Settings.Intensity").floatValue=1.2f;ao.FindProperty("m_Settings.Radius").floatValue=.36f;ao.ApplyModifiedPropertiesWithoutUndo();
            EditorSceneManager.SaveScene(scene);AssetDatabase.SaveAssets();
        }

        static void BakeScene()
        {
            Configure();
            var scene=EditorSceneManager.OpenScene(ScenePath);
            var cam=Camera.main;
            // 批处理没有 SceneView，先让当前 URP 初始化探针系统。
            var preview=RenderTexture.GetTemporary(640,360,24);
            cam.targetTexture=preview;
            try { cam.Render(); }
            finally { cam.targetTexture=null;RenderTexture.ReleaseTemporary(preview); }
            var capture=cam.GetComponent<Corner45Probe>()??cam.gameObject.AddComponent<Corner45Probe>();
            capture.flagship=QualitySettings.renderPipeline;
            capture.mist=Save(new Material(RenderSettings.skybox),"Mist.mat");
            capture.mist.SetTexture("_MainTex",Load<Texture2D>("misty_pines_4k.hdr"));
            var set=Load<ProbeVolumeBakingSet>("CornerAPV.asset");
            typeof(ProbeVolumeBakingSet).GetMethod("SetDefaults",System.Reflection.BindingFlags.Instance|System.Reflection.BindingFlags.NonPublic).Invoke(set,null);
            var options=new SerializedObject(set);
            options.FindProperty("settings.dilationSettings.enableDilation").boolValue=true;
            options.FindProperty("settings.virtualOffsetSettings.useVirtualOffset").boolValue=true;
            options.ApplyModifiedPropertiesWithoutUndo();EditorUtility.SetDirty(set);
            var light=Lightmapping.lightingSettings;
            light.directSampleCount=32;light.indirectSampleCount=128;light.environmentSampleCount=128;
            EditorUtility.SetDirty(light);AssetDatabase.SaveAssets();EditorSceneManager.SaveScene(scene);
            if(!Lightmapping.Bake())throw new InvalidOperationException("样板角光照烘焙失败");
            EditorSceneManager.SaveScene(scene);AssetDatabase.SaveAssets();
            Debug.Log("Corner45: 光照贴图数量 "+LightmapSettings.lightmaps.Length);
        }
        // 视觉轮次以已修复并烘焙的独立场景为基底，不改变其他关卡的材质和光照。
        public static void Visual()=>WithFlagship(VisualScene);
        static void VisualScene()
        {
            Configure();var scene=EditorSceneManager.OpenScene(ScenePath);
            var prev=GameObject.Find("清溪·第二轮");if(prev)Object.DestroyImmediate(prev);
            var root=new GameObject("清溪·第二轮").transform;
            var groups=Object.FindObjectsByType<LODGroup>(FindObjectsSortMode.None);
            GameObject Source(string id)=>groups.First(g=>g.name==id).gameObject;
            Material Surface(string id)=>Source(id).GetComponent<LODGroup>().GetLODs()[0].renderers[0].sharedMaterial;
            var leaf=Shader.Find("Qingxi45/BambooLeaf");
            foreach(var mat in Object.FindObjectsByType<MeshRenderer>(FindObjectsSortMode.None).SelectMany(r=>r.sharedMaterials).Where(m=>m&&m.HasProperty("_BaseMap")).Distinct())
            {
                var tex=mat.GetTexture("_BaseMap");if(!tex)continue;
                if(tex.name=="Leaf"||tex.name=="Branch")
                {
                    mat.shader=leaf;mat.SetTexture("_BaseMap",tex);mat.SetColor("_BaseColor",Color.white);mat.SetFloat("_Cull",0);mat.SetFloat("_AlphaClip",1);mat.SetFloat("_Cutoff",.39f);mat.EnableKeyword("_ALPHATEST_ON");mat.renderQueue=2450;
                }
                if(tex.name=="A411Color"||tex.name=="A412Color"||tex.name=="A40Color")
                {
                    mat.SetColor("_BaseColor",new Color(.57f,.69f,.72f));mat.SetFloat("_Smoothness",.19f);
                }
                if(tex.name=="D40Color"){mat.SetColor("_BaseColor",new Color(.94f,.96f,.94f));mat.SetTexture("_EmissionMap",null);mat.EnableKeyword("_EMISSION");mat.SetColor("_EmissionColor",new Color(.17f,.165f,.15f));}
                EditorUtility.SetDirty(mat);
            }
            var lamp=Save(new Material(Shader.Find("Universal Render Pipeline/Lit")),"Lamp.mat");
            var silk=Load<Texture2D>("Silk0.png");lamp.SetTexture("_BaseMap",silk);lamp.SetTexture("_EmissionMap",silk);lamp.SetColor("_EmissionColor",new Color(17,6.5f,1.6f));lamp.EnableKeyword("_EMISSION");
            void Lantern(Vector3 pos,float scale)
            {
                var go=Object.Instantiate(Load<GameObject>("Silk.fbx"),root);go.transform.position=pos;go.transform.localScale*=scale;go.GetComponentInChildren<MeshRenderer>().sharedMaterial=lamp;
                var glow=new GameObject("灯下暖光").AddComponent<Light>();glow.transform.SetParent(root);glow.transform.position=pos-Vector3.up*(.54f*scale)-Vector3.forward*.08f;glow.type=LightType.Point;glow.range=3.8f;glow.color=new Color(1,.56f,.25f);glow.intensity=3.5f;glow.shadows=LightShadows.None;
            }
            foreach(int side in new[]{-1,1})
            {
                Lantern(new Vector3(side*1.89f,4.93f,-12.91f),.92f);
                Lantern(new Vector3(-.62f+side*1.63f,3.87f,3.35f),.82f);
            }
            var fill=new GameObject("溪光反照").AddComponent<Light>();fill.transform.SetParent(root);fill.transform.position=new Vector3(0,2,-14.6f);fill.type=LightType.Point;fill.color=new Color(.84f,.90f,1);fill.range=7;fill.intensity=3.3f;
            var stone=Save(new Material(Surface("B1")),"WetStone.mat");stone.SetFloat("_Smoothness",.73f);stone.SetColor("_BaseColor",new Color(.58f,.66f,.63f));
            var cliff=Save(new Material(Surface("B1")),"Mountain.mat");cliff.SetColor("_BaseColor",new Color(.35f,.46f,.51f));cliff.SetFloat("_Smoothness",.08f);cliff.DisableKeyword("_METALLICSPECGLOSSMAP");cliff.SetFloat("_Cull",0);
            void Rock(string model,Material mat,Vector3 point,Vector3 size,float angle)
            {
                var obj=Object.Instantiate(Load<GameObject>(model+".fbx"),root);obj.transform.position=point;obj.transform.rotation=Quaternion.Euler(0,angle,0)*obj.transform.rotation;
                obj.transform.localScale=Vector3.Scale(obj.transform.localScale,size);var mr=obj.GetComponentInChildren<MeshRenderer>();mr.sharedMaterial=mat;mr.shadowCastingMode=ShadowCastingMode.Off;
            }
            UnityEngine.Random.InitState(4519);
            float R(float a,float b)=>UnityEngine.Random.Range(a,b);
            for(int band=0;band<3;band++)for(int j=-2;j<=2;j++)
            {
                float x=43*j+R(-8,8);float z=61+band*23+R(-6,6);
                var peak=new GameObject("远山").transform;peak.SetParent(root);
                var model=Object.Instantiate(Load<GameObject>("Ridge.fbx"),peak);
                model.transform.rotation=Quaternion.Euler(R(-6,6),R(-20,20),R(-13,13))*model.transform.rotation;
                var mesh=model.GetComponentInChildren<MeshRenderer>();mesh.sharedMaterial=cliff;mesh.shadowCastingMode=ShadowCastingMode.Off;
                var bounds=mesh.bounds;model.transform.position-=bounds.center;
                float height=R(38,57)+band*14;
                peak.localScale=new Vector3(R(70,98)/bounds.size.x,height/bounds.size.y,24/bounds.size.z);
                peak.position=new Vector3(x,height*.5f-10,z);
            }
            for(int i=0;i<53;i++)
            {
                float x=R(-24,17);if(Mathf.Abs(x)<1.7f)continue;
                float z=-19.3f-Mathf.Sin(x*.24f)*1.4f+R(-.56f,.65f);float size=R(.13f,.47f);
                Rock("B1_1",stone,new Vector3(x,Height(x,z)-.16f,z),new Vector3(size,size*.87f,size*.83f),R(-40,40));
            }
            foreach(int side in new[]{-1,1})Rock("B1_0",stone,new Vector3(side*2.35f,-.17f,-15.82f),new Vector3(.31f,.34f,.36f),70*side);
            var bank=GameObject.Find("清溪两岸").GetComponent<MeshRenderer>();
            var bankMat=bank.sharedMaterial;var albedo=bankMat.GetTexture("_BaseMap");var normal=bankMat.GetTexture("_BumpMap");
            bankMat.shader=Shader.Find("Qingxi45/WetBank");bankMat.SetTexture("_BaseMap",albedo);bankMat.SetTexture("_BumpMap",normal);bankMat.SetTexture("_Moss",Load<Texture2D>("Moss002Color.jpg"));EditorUtility.SetDirty(bankMat);
            RenderSettings.ambientIntensity=1.43f;RenderSettings.sun.shadowStrength=.66f;
            var profile=Object.FindFirstObjectByType<Volume>().sharedProfile;
            if(profile.TryGet(out ColorAdjustments grade)){grade.saturation.Override(-12);grade.postExposure.Override(.12f);EditorUtility.SetDirty(grade);}
            EditorSceneManager.SaveScene(scene);AssetDatabase.SaveAssets();
            Debug.Log("清溪视觉版已保存");
        }

        static void BuildScene()
        {
            ClientBuild.CheckPlayerIsolation();Configure();
            var path=Path.Combine(Environment.GetEnvironmentVariable("LEGENDARY_ASSETS_ROOT"),"work/item43-sample-corner/Win64Visual/Qingxi.exe");
            var report=BuildPipeline.BuildPlayer(new[]{ScenePath},path,BuildTarget.StandaloneWindows64,BuildOptions.Development|BuildOptions.CleanBuildCache);
            if(report.summary.result!=UnityEditor.Build.Reporting.BuildResult.Succeeded)throw new InvalidOperationException("样板角构建失败");
        }
    }
}
