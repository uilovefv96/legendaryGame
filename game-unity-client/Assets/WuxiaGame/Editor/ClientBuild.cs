using UnityEditor.AddressableAssets.Settings;
using UnityEditor.Build;
using System.IO;
using System.Linq;
using EngineCore;
using UnityEditor;
using UnityEditor.Animations;
using UnityEditor.Build.Reporting;
using UnityEditor.Compilation;
using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace WuxiaGame.Editor
{
    public static class ClientBuild
    {
        const string Data = "Assets/WuxiaGame/Data/";
        const string City = "Assets/WuxiaGame/Scenes/LinchuanCore4Chunk.unity";
        const string Scene = "Assets/WuxiaGame/Scenes/LinchuanA03.unity";
        const string Local = "Assets/WuxiaGame/Art/Local/";

        static T Save<T>(string path, T asset) where T : Object
        {
            AssetDatabase.CreateAsset(asset, path);
            return asset;
        }

        static T Load<T>(string path) where T : Object => AssetDatabase.LoadAssetAtPath<T>(path)
            ?? throw new FileNotFoundException("资源缺失，请同步资产：" + path);

        // Silk 只采样金属度 R 和光滑度 A。桌面无损打包成两个 8 位通道，保留全部 mip。
        static void PackMetallic(Material mat)
        {
            const string map="_MetallicGlossMap";
            string path=AssetDatabase.GetAssetPath(mat.GetTexture(map));
            bool packed=EditorUserBuildSettings.activeBuildTarget==BuildTarget.StandaloneWindows64;
            var importer=(TextureImporter)AssetImporter.GetAtPath(path);
            importer.swizzleG=packed?TextureImporterSwizzle.A:TextureImporterSwizzle.G;
            if(packed)
            {
                var pc=importer.GetPlatformTextureSettings("Standalone");
                pc.overridden=true;
                pc.format=TextureImporterFormat.RG16;
                importer.SetPlatformTextureSettings(pc);
            }
            if(AssetDatabase.WriteImportSettingsIfDirty(path)) AssetDatabase.ImportAsset(path);
            var texture=Load<Texture2D>(path);
            if(packed && texture.format!=TextureFormat.RG16) throw new InvalidDataException("双通道导入失败："+path);
            mat.SetFloat("_SmoothnessInGreen",packed?1:0);
        }

        static void PrepareCombat()
        {
            const string dir=Local+"Combat/";
            var set=JsonUtility.FromJson<CombatSet>(Load<TextAsset>(dir+"moves.json").text);
            Texture2D Detail(string file,bool normal)
            {
                if(!File.Exists(file)) return null;
                var importer=(TextureImporter)AssetImporter.GetAtPath(file);
                importer.sRGBTexture=false;
                importer.textureType=normal?TextureImporterType.NormalMap:TextureImporterType.Default;
                importer.maxTextureSize=normal?256:512;
                importer.textureCompression=TextureImporterCompression.Uncompressed;
                importer.alphaIsTransparency=false;
                if(AssetDatabase.WriteImportSettingsIfDirty(file)) AssetDatabase.ImportAsset(file);
                return Load<Texture2D>(file);
            }
            var weave=EditorUserBuildSettings.activeBuildTarget==BuildTarget.WebGL?null:Detail(dir+"WeaveDetail.png",true);
            foreach(var id in set.actors)
            {
                // 在打包前为每个母版绑定一次，避免运行时实例化角色材质。
                var mat=Load<Material>(dir+id+".mat");
                mat.shader=Load<Shader>("Assets/WuxiaGame/Resources/Silk.shader");
                PackMetallic(mat);
                var mask=Detail(dir+id+"_RegionMask.png",false);
                // 由五套 v1 母版正面投射的虹膜中心（1024 像素，左上原点）。
                var (eyes,l,r)=id switch {
                    "hero_male_moonwhite"=>(new Vector4(905,179,470,168),
                        new Vector4(-1.17f,-0.61f,0.54f,-1.65f),new Vector4(0.45f,1.57f,-1.36f,0.11f)),
                    "hero_female_moonwhite"=>(new Vector4(851,265,848,244),
                        new Vector4(-0.11f,-1.54f,1.62f,-0.2f),new Vector4(-0.33f,-1.42f,1.57f,-0.31f)),
                    "hero_male_crimson"=>(new Vector4(492,785,493,754),
                        new Vector4(0.08f,-1.11f,1.18f,-0.18f),new Vector4(-0.07f,-1.1f,1.13f,0.21f)),
                    "hero_female_inkjade"=>(new Vector4(840,130,205,583),
                        new Vector4(-0.08f,1.02f,-1.27f,0.02f),new Vector4(-0.37f,-0.99f,1.27f,-0.16f)),
                    "enemy_shadow_assassin"=>(new Vector4(477,184,442,181),
                        new Vector4(-0.94f,-0.27f,0.28f,-1.04f),new Vector4(-1.01f,0f,0.04f,-0.99f)),
                    _=>(Vector4.zero,Vector4.zero,Vector4.zero)
                };
                mat.SetVector("_IrisBasisL",l);
                mat.SetVector("_IrisBasisR",r);
                mat.SetVector("_IrisCenters",new Vector4(eyes.x+.5f,1023.5f-eyes.y,eyes.z+.5f,1023.5f-eyes.w)/1024);
                mat.SetTexture("_RegionMask",mask);
                mat.SetFloat("_HasRegionMask",mask?1:0);
                mat.SetTexture("_WeaveDetailMap",weave);
                EditorUtility.SetDirty(mat);
                var actor=Load<GameObject>(dir+id+".fbx");
                var rig=actor.GetComponent<Animator>();
                if(!rig || !rig.avatar || !rig.avatar.isValid || !rig.avatar.isHuman ||
                   !actor.GetComponentsInChildren<Transform>().Any(t=>t.name=="Socket_Weapon_R"))
                    throw new InvalidDataException("角色或挂点无效："+id);
            }
            const string path=dir+"Shared.controller";
            var controller=AssetDatabase.LoadAssetAtPath<AnimatorController>(path);
            if(!controller) controller=AnimatorController.CreateAnimatorControllerAtPath(path);
            var machine=controller.layers[0].stateMachine;
            foreach(var move in set.moves)
            {
                var clip=AssetDatabase.LoadAllAssetsAtPath(dir+move.clip+".fbx").OfType<AnimationClip>()
                    .Single(c=>c.name==move.clip && c.humanMotion);
                var state=machine.states.Select(s=>s.state).FirstOrDefault(s=>s.name==move.clip) ?? machine.AddState(move.clip);
                state.motion=clip;
                state.speed=clip.length*60f/move.frames;
                state.iKOnFeet=move==set.moves[0];
                EditorUtility.SetDirty(state);
            }
            if(machine.states.Length!=11) throw new InvalidDataException("共享动作表数量错误");
            EditorUtility.SetDirty(controller);
            Debug.Log($"COMBAT actors={set.actors.Length} humanoidClips={machine.states.Length}");
        }
        [MenuItem("Legendary/Prepare Local Art")]
        public static void Prepare()
        {
            AssetDatabase.Refresh();
            Load<Texture2D>(Local + "street.png");
            Load<Texture2D>(Local + "clear.png");
            Load<TextAsset>(Local + "City/city.json");
            for (int i=0;i<9;i++)
            foreach (var channel in new[] { "normal", "roughness" })
            {
                string file = Local + $"City/{channel}{i}.png";
                var importer = (TextureImporter)AssetImporter.GetAtPath(file);
                if (!importer) throw new FileNotFoundException(file);
                importer.sRGBTexture = false;
                if (channel == "normal") importer.textureType = TextureImporterType.NormalMap;
                if (AssetDatabase.WriteImportSettingsIfDirty(file)) AssetDatabase.ImportAsset(file);
            }
            Load<TextAsset>(Local + "world.json");
            foreach (var id in new[] { "male", "female" })
            {
                var model = Load<GameObject>(Local + id + ".fbx");
                if (!model.GetComponentInChildren<SkinnedMeshRenderer>()) throw new InvalidDataException(id);
                string path = Local + id + "Silk.mat";
                var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
                if (!mat) mat = Save(path, new Material(Load<Material>(Data + "Street.mat")));
                var maps = new[] { "_BaseMap", "_MetallicGlossMap", "_BumpMap" };
                for (int i = 0; i < maps.Length; i++)
                {
                    string file = Local + id + i + ".png";
                    var importer = (TextureImporter)AssetImporter.GetAtPath(file);
                    if (!importer) throw new FileNotFoundException(file);
                    importer.sRGBTexture = i == 0;
                    if (i == 2) importer.textureType = TextureImporterType.NormalMap;
                    if (AssetDatabase.WriteImportSettingsIfDirty(file)) AssetDatabase.ImportAsset(file);
                    mat.SetTexture(maps[i], Load<Texture2D>(file));
                }
                mat.EnableKeyword("_NORMALMAP");
                mat.EnableKeyword("_METALLICSPECGLOSSMAP");
                mat.SetFloat("_Smoothness", .72f);
                EditorUtility.SetDirty(mat);
            }
            PrepareCombat();
            AssetDatabase.SaveAssets();
            CityBundles.Configure(EditorUserBuildSettings.activeBuildTarget==BuildTarget.WebGL);
            AssetDatabase.SaveAssets();
        }

        static bool IsMcp(string path) => path.Contains("MCPForUnity", System.StringComparison.OrdinalIgnoreCase)
            || path.Contains("com.coplaydev.unity-mcp", System.StringComparison.OrdinalIgnoreCase);

        public static void CheckPlayerIsolation()
        {
            if (typeof(Move).Assembly.GetReferencedAssemblies().Any(a => a.Name.StartsWith("WuxiaGame")||a.Name.StartsWith("Unity.Addressables")))
                throw new InvalidDataException("EngineCore 反向依赖业务层");
            // 在 IL2CPP 转换前检查实际目标的源码归属，不能只靠产物中有没有同名 DLL。
            foreach (var assembly in CompilationPipeline.GetAssemblies(AssembliesType.Player))
                if (IsMcp(assembly.name) || assembly.sourceFiles.Any(IsMcp) || assembly.allReferences.Any(IsMcp))
                    throw new InvalidDataException("Player 混入 Unity MCP：" + assembly.name);
            Debug.Log($"ISOLATION {EditorUserBuildSettings.activeBuildTarget} MCP=0 reverse=0");
        }

        public static void Build()
        {
            CheckPlayerIsolation();
            Load<SceneAsset>(Scene);
            Prepare();
            var target = EditorUserBuildSettings.activeBuildTarget;
            string output = target switch
            {
                BuildTarget.StandaloneWindows64 => "Builds/Windows/Legendary.exe",
                BuildTarget.WebGL => "Builds/WebGL",
                _ => throw new System.NotSupportedException(target.ToString())
            };
            // 生成前验证目标平台的默认档位，避免跨端复用上一次编辑器选中的画质。
            bool web = target == BuildTarget.WebGL;
            var expected = Load<UniversalRenderPipelineAsset>(Data + (web ? "WebBalanced.asset" : "PCFlagship.asset"));
            var levels = QualitySettings.GetActiveQualityLevelsForPlatform(web ? "WebGL" : "Standalone");
            if (levels.Length != 1 || QualitySettings.GetRenderPipelineAssetAt(levels[0]) != expected)
                throw new InvalidDataException($"{target} 画质档位没有指向 {expected.name}");
            if(web)
            {
                PlayerSettings.WebGL.compressionFormat=WebGLCompressionFormat.Gzip;
                PlayerSettings.WebGL.decompressionFallback=false;
                PlayerSettings.WebGL.exceptionSupport=WebGLExceptionSupport.None;
                PlayerSettings.SetIl2CppCodeGeneration(NamedBuildTarget.WebGL,Il2CppCodeGeneration.OptimizeSize);
                PlayerSettings.SetManagedStrippingLevel(NamedBuildTarget.WebGL,ManagedStrippingLevel.Medium);
            }
            AddressableAssetSettings.CleanPlayerContent();
            // 分组按内容哈希命名，避免把上次构建的旧哈希一起部署。
            if(web && Directory.Exists("ServerData/WebGL"))
                foreach(string file in Directory.GetFiles("ServerData/WebGL","*.bundle",SearchOption.AllDirectories)) File.Delete(file);
            AddressableAssetSettings.BuildPlayerContent(out var result);
            if(!string.IsNullOrEmpty(result.Error)) throw new InvalidDataException(result.Error);
            var report = BuildPipeline.BuildPlayer(web?new[]{City}:new[] { City, Scene }, output, target, BuildOptions.None);
            if (report.GetFiles().Any(file => IsMcp(file.path)))
                throw new InvalidDataException("构建输出混入 Unity MCP");
            if(web && report.summary.result==BuildResult.Succeeded)
            {
                string remote=output+"/ServerData/WebGL";
                Directory.CreateDirectory(remote);
                foreach(string file in Directory.GetFiles(remote,"*.bundle",SearchOption.AllDirectories)) File.Delete(file);
                foreach(string file in Directory.GetFiles("ServerData/WebGL","*.bundle",SearchOption.AllDirectories))
                {
                    string targetFile=Path.Combine(remote,Path.GetRelativePath("ServerData/WebGL",file));
                    Directory.CreateDirectory(Path.GetDirectoryName(targetFile));
                    File.Copy(file,targetFile,true);
                }
                // 同源服务器按 Content-Encoding 提供首屏包；保留原文件供普通静态托管回退。
                foreach(string path in Directory.GetFiles(output+"/StreamingAssets","*.bundle",SearchOption.AllDirectories))
                {
                    using var source=File.OpenRead(path);
                    using var file=File.Create(path+".gz");
                    using var gzip=new System.IO.Compression.GZipStream(file,System.IO.Compression.CompressionLevel.Optimal);
                    source.CopyTo(gzip);
                }
                long initial=new DirectoryInfo(output).GetFiles("*",SearchOption.AllDirectories)
                    .Where(f=>!f.FullName.Contains("ServerData")&&!f.FullName.Contains("DoNotShip")&&!f.Name.EndsWith(".bundle")).Sum(f=>f.Length);
                Debug.Log($"WEBGL_INITIAL_BYTES={initial}");
                if(initial>20000000) throw new InvalidDataException("首包超过 20 MB");
            }
            Debug.Log($"RESULT {target} {report.summary.result} {report.summary.totalSize} bytes");
            if (report.summary.result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }

        /// <summary>
        /// 独立构建 M 级 1 km Gate 3 灰盒验尺包（零外部大包依赖，供 4060 本地零下载直出实拍并复核 Player 隔离与双档配置）。
        /// </summary>
        public static void BuildGreybox()
        {
            CheckPlayerIsolation();
            var target = EditorUserBuildSettings.activeBuildTarget;
            bool web = target == BuildTarget.WebGL;
            string buildScene = WorldM1KGreyboxBuilder.PrepareGreyboxBuildScene(web);
            string output = target switch
            {
                BuildTarget.StandaloneWindows64 => "Builds/Windows/LegendaryM1KGreybox.exe",
                BuildTarget.WebGL => "Builds/WebGL_M1KGreybox",
                _ => throw new System.NotSupportedException(target.ToString())
            };
            var expected = Load<UniversalRenderPipelineAsset>(Data + (web ? "WebBalanced.asset" : "PCFlagship.asset"));
            var levels = QualitySettings.GetActiveQualityLevelsForPlatform(web ? "WebGL" : "Standalone");
            if (levels.Length != 1 || QualitySettings.GetRenderPipelineAssetAt(levels[0]) != expected)
                throw new InvalidDataException($"{target} 画质档位没有指向 {expected.name}");
            if (web)
            {
                PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
                PlayerSettings.WebGL.decompressionFallback = false;
                PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.None;
                PlayerSettings.SetIl2CppCodeGeneration(NamedBuildTarget.WebGL, Il2CppCodeGeneration.OptimizeSize);
                PlayerSettings.SetManagedStrippingLevel(NamedBuildTarget.WebGL, ManagedStrippingLevel.Medium);
            }
            var report = BuildPipeline.BuildPlayer(new[] { buildScene }, output, target, BuildOptions.None);
            if (report.GetFiles().Any(file => IsMcp(file.path)))
                throw new InvalidDataException("构建输出混入 Unity MCP");
            if (web && report.summary.result == BuildResult.Succeeded)
            {
                long total = new DirectoryInfo(output).GetFiles("*", SearchOption.AllDirectories)
                    .Where(f => !f.FullName.Contains("DoNotShip")).Sum(f => f.Length);
                Debug.Log($"WEBGL_GREYBOX_BYTES={total}");
                if (total > 20000000) throw new InvalidDataException("WebGL 灰盒包超过 20 MB");
            }
            Debug.Log($"RESULT GREYBOX {target} {report.summary.result} {report.summary.totalSize} bytes");
            if (report.summary.result != BuildResult.Succeeded) EditorApplication.Exit(1);
        }
    }
}
