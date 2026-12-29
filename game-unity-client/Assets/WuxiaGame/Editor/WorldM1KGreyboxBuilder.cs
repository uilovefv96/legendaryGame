using System.IO;
using EngineCore;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using WuxiaGame.WorldM1K;

namespace WuxiaGame.Editor
{
    /// <summary>
    /// 原子生成 M 级 1 km 场景、本地 CC0 Poly Haven PBR 材质包（Art/Local/WorldM1K，不进 Git / 不进 Resources / 首包 +0 B）
    /// 与独立构建副本场景（WorldM1KStitchBuild.unity）。
    /// </summary>
    public static class WorldM1KGreyboxBuilder
    {
        public const string ScenePath = "Assets/WuxiaGame/Scenes/WorldM1KGreybox.unity";
        public const string MaterialPath = "Assets/WuxiaGame/WorldM1K/WorldM1KGreybox.mat";
        public const string ShaderPath = "Assets/WuxiaGame/WorldM1K/Shaders/WuxiaGreybox.shader";

        public const string LocalRoot = "Assets/WuxiaGame/Art/Local/WorldM1K";
        public const string LocalTexDir = LocalRoot + "/Textures";
        public const string ArtBundlePath = LocalRoot + "/WorldM1KArtBundle.asset";
        public const string BuildScenePath = LocalRoot + "/WorldM1KStitchBuild.unity";

        const string TerrainShaderPath = "Assets/WuxiaGame/WorldM1K/Shaders/WuxiaWorldTerrainPBR.shader";
        const string ArchShaderPath = "Assets/WuxiaGame/WorldM1K/Shaders/WuxiaWorldArchPBR.shader";
        const string CanalShaderPath = "Assets/WuxiaGame/Resources/Canal.shader";
        const string WaterfallShaderPath = "Assets/WuxiaGame/Rendering/Waterfall.shader";
        const string FoliageShaderPath = "Assets/WuxiaGame/Rendering/FoliageCard.shader";

        static readonly string[] PolyHavenIds =
        {
            "stone_tiles_02",
            "mossy_stone_wall",
            "grey_roof_tiles_02",
            "old_wooden_floor_01",
            "forest_ground_04",
            "brown_mud_leaves_01",
            "mossy_rock",
            "mossy_cobblestone"
        };

        static readonly string[] LeafFiles =
        {
            "leaf_green_bamboo.png",
            "leaf_red_maple.png",
            "leaf_willow_frond.png",
            "leaf_reed_grass.png"
        };

        [MenuItem("Legendary/Ensure World M1K Greybox Scene")]
        public static void EnsureScene()
        {
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(ShaderPath);
            if (!shader) throw new FileNotFoundException("缺失灰盒着色器：" + ShaderPath);

            var mat = AssetDatabase.LoadAssetAtPath<Material>(MaterialPath);
            if (!mat)
            {
                mat = new Material(shader) { name = "WorldM1KGreybox" };
                AssetDatabase.CreateAsset(mat, MaterialPath);
            }
            else if (mat.shader != shader)
            {
                mat.shader = shader;
                EditorUtility.SetDirty(mat);
            }

            if (!File.Exists(ScenePath))
            {
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

                var root = new GameObject("WorldM1K");
                var vol = root.AddComponent<Volume>();
                vol.isGlobal = true;
                var profile = AssetDatabase.LoadAssetAtPath<VolumeProfile>("Assets/DefaultVolumeProfile.asset");
                if (profile) vol.sharedProfile = profile;

                var camGo = new GameObject("Main Camera") { tag = "MainCamera" };
                camGo.transform.SetParent(root.transform, false);
                var cam = camGo.AddComponent<Camera>();
                cam.nearClipPlane = 0.2f;
                cam.farClipPlane = 1800f;
                cam.fieldOfView = 50f;
                cam.allowHDR = true;
                cam.allowMSAA = true;
                var urpCam = camGo.AddComponent<UniversalAdditionalCameraData>();
                urpCam.renderPostProcessing = true;
                var follow = camGo.AddComponent<FollowCamera>();

                var sunGo = new GameObject("Sun");
                sunGo.transform.SetParent(root.transform, false);
                sunGo.transform.rotation = Quaternion.Euler(38f, -38f, 0f);
                var light = sunGo.AddComponent<Light>();
                light.type = LightType.Directional;
                light.intensity = 2.15f;
                light.shadows = LightShadows.Soft;
                RenderSettings.sun = light;

                var ctrl = root.AddComponent<WorldM1KController>();
                ctrl.greyboxMaterial = mat;
                ctrl.view = follow;
                ctrl.sun = light;

                EditorSceneManager.SaveScene(scene, ScenePath);
                AssetDatabase.ImportAsset(ScenePath);
                Debug.Log("CREATED " + ScenePath);
            }
            AssetDatabase.SaveAssets();
        }

        static string ResolvePolyHavenTexturesRoot()
        {
            string envRoot = System.Environment.GetEnvironmentVariable("LEGENDARY_ASSETS_ROOT");
            string[] candidates =
            {
                string.IsNullOrEmpty(envRoot) ? "" : Path.Combine(envRoot, "environments", "polyhaven", "textures"),
                @"E:\code\games\legendaryGame-assets\environments\polyhaven\textures",
                @"D:\develop\code\legendaryGame-assets\environments\polyhaven\textures"
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && Directory.Exists(c)) return c;
            }
            throw new DirectoryNotFoundException("未找到本地 Poly Haven CC0 纹理目录，请设置 LEGENDARY_ASSETS_ROOT。");
        }

        static string FindPolyHavenFile(string root, string id, string channel)
        {
            string dir = Path.Combine(root, id);
            foreach (string ext in new[] { "jpg", "png" })
            {
                string p = Path.Combine(dir, $"{id}_{channel}_1k.{ext}");
                if (File.Exists(p)) return p;
            }
            throw new FileNotFoundException($"缺失 Poly Haven 贴图：{id} / {channel} in {dir}");
        }

        static void CopyIfChanged(string src, string dst)
        {
            if (File.Exists(dst))
            {
                var si = new FileInfo(src);
                var di = new FileInfo(dst);
                if (si.Length == di.Length && di.LastWriteTimeUtc >= si.LastWriteTimeUtc) return;
            }
            File.Copy(src, dst, true);
        }

        static Texture2D ImportTex(string assetPath, bool isNormal, bool isRough, bool isLeaf, bool web)
        {
            var importer = (TextureImporter)AssetImporter.GetAtPath(assetPath);
            if (!importer) throw new FileNotFoundException("TextureImporter 缺失：" + assetPath);
            importer.sRGBTexture = !isNormal && !isRough;
            importer.textureType = isNormal ? TextureImporterType.NormalMap : TextureImporterType.Default;
            importer.alphaIsTransparency = isLeaf;
            importer.wrapMode = isLeaf ? TextureWrapMode.Clamp : TextureWrapMode.Repeat;
            importer.mipmapEnabled = true;
            importer.maxTextureSize = isLeaf ? 512 : 1024;

            // PC 旗舰档保留 1024 px 无降配清晰度；WebGL 独立走 512 px Crunched 压控包体。
            var webSettings = new TextureImporterPlatformSettings
            {
                name = "WebGL",
                overridden = true,
                maxTextureSize = isRough ? 256 : 512,
                format = (isNormal || isLeaf) ? TextureImporterFormat.DXT5Crunched : TextureImporterFormat.DXT1Crunched,
                crunchedCompression = true,
                compressionQuality = isLeaf ? 72 : 68
            };
            importer.SetPlatformTextureSettings(webSettings);

            if (AssetDatabase.WriteImportSettingsIfDirty(assetPath))
                AssetDatabase.ImportAsset(assetPath);
            return AssetDatabase.LoadAssetAtPath<Texture2D>(assetPath);
        }

        static Material EnsureMat(string path, Shader shader, bool instancing = false)
        {
            if (!shader) throw new FileNotFoundException("材质着色器为空：" + path);
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (!mat)
            {
                mat = new Material(shader) { name = Path.GetFileNameWithoutExtension(path) };
                AssetDatabase.CreateAsset(mat, path);
            }
            else if (mat.shader != shader)
            {
                mat.shader = shader;
            }
            mat.enableInstancing = instancing;
            EditorUtility.SetDirty(mat);
            return mat;
        }

        /// <summary>
        /// 零外网下载准备 M3 A1 本地 PBR 纹理与 WorldM1KArtBundle.asset（全部落入 gitignored 的 Art/Local/WorldM1K/）。
        /// </summary>
        public static WorldM1KArtBundle PrepareLocalStitchArt(bool web)
        {
            Directory.CreateDirectory(LocalTexDir);

            // 1. 优先复用同步过的 Art/Local/City，缺失则直拷贝本地 Poly Haven CC0 纹理库（0 字节外网流量）
            string phRoot = ResolvePolyHavenTexturesRoot();
            string repoRoot = Path.GetFullPath(Path.Combine(Application.dataPath, "..", ".."));
            string leafSrcDir = Path.Combine(repoRoot, "game-unity-client", "CityPipeline", "Qingxi");

            foreach (string id in PolyHavenIds)
            {
                foreach (string ch in new[] { "diffuse", "normal", "roughness" })
                {
                    string src = FindPolyHavenFile(phRoot, id, ch);
                    string ext = Path.GetExtension(src);
                    string dst = Path.Combine(LocalTexDir, $"{id}_{ch}{ext}");
                    CopyIfChanged(src, dst);
                }
            }
            foreach (string lf in LeafFiles)
            {
                string src = Path.Combine(leafSrcDir, lf);
                if (!File.Exists(src)) throw new FileNotFoundException("缺失叶卡图集：" + src);
                CopyIfChanged(src, Path.Combine(LocalTexDir, lf));
            }

            AssetDatabase.Refresh();

            Texture2D LoadPH(string id, string ch)
            {
                string jpg = $"{LocalTexDir}/{id}_{ch}.jpg";
                string png = $"{LocalTexDir}/{id}_{ch}.png";
                string path = File.Exists(jpg) ? jpg : png;
                return ImportTex(path, ch == "normal", ch == "roughness", false, web);
            }

            // 2. 加载全部着色器（全部直绑材质引用，防 Player 裁切）
            var terrainShader = AssetDatabase.LoadAssetAtPath<Shader>(TerrainShaderPath);
            var archShader = AssetDatabase.LoadAssetAtPath<Shader>(ArchShaderPath);
            var canalShader = AssetDatabase.LoadAssetAtPath<Shader>(CanalShaderPath);
            var waterfallShader = AssetDatabase.LoadAssetAtPath<Shader>(WaterfallShaderPath);
            var foliageShader = AssetDatabase.LoadAssetAtPath<Shader>(FoliageShaderPath);
            var fallbackMat = AssetDatabase.LoadAssetAtPath<Material>(MaterialPath);

            var terrainMat = EnsureMat($"{LocalRoot}/M1K_TerrainPBR.mat", terrainShader);
            terrainMat.SetTexture("_RoadTex", LoadPH("stone_tiles_02", "diffuse"));
            terrainMat.SetTexture("_RoadNorm", LoadPH("stone_tiles_02", "normal"));
            terrainMat.SetTexture("_GrassTex", LoadPH("forest_ground_04", "diffuse"));
            terrainMat.SetTexture("_GrassNorm", LoadPH("forest_ground_04", "normal"));
            terrainMat.SetTexture("_MudTex", LoadPH("brown_mud_leaves_01", "diffuse"));
            terrainMat.SetTexture("_MudNorm", LoadPH("brown_mud_leaves_01", "normal"));
            terrainMat.SetTexture("_RockTex", LoadPH("mossy_rock", "diffuse"));
            terrainMat.SetTexture("_RockNorm", LoadPH("mossy_rock", "normal"));
            EditorUtility.SetDirty(terrainMat);

            Material BuildArch(string fileName, string id, float scale, Color tint, float emissive = 0f, float smoothBoost = 0.08f)
            {
                var m = EnsureMat($"{LocalRoot}/{fileName}.mat", archShader);
                m.SetTexture("_BaseMap", LoadPH(id, "diffuse"));
                m.SetTexture("_BumpMap", LoadPH(id, "normal"));
                m.SetTexture("_RoughMap", LoadPH(id, "roughness"));
                m.SetFloat("_TileScale", scale);
                m.SetColor("_BaseTint", tint);
                m.SetFloat("_EmissiveStrength", emissive);
                m.SetFloat("_SmoothnessBoost", smoothBoost);
                EditorUtility.SetDirty(m);
                return m;
            }

            var stoneWallMat = BuildArch("M1K_StoneWallPBR", "mossy_stone_wall", 0.24f, Color.white, 0f, 0.06f);
            var flagstoneMat = BuildArch("M1K_FlagstonePBR", "mossy_cobblestone", 0.30f, Color.white, 0f, 0.14f);
            var roofTileMat = BuildArch("M1K_RoofTilePBR", "grey_roof_tiles_02", 0.38f, Color.white, 0f, 0.10f);
            var woodMat = BuildArch("M1K_WoodPBR", "old_wooden_floor_01", 0.34f, Color.white, 0f, 0.10f);
            var lanternMat = BuildArch("M1K_EmissiveLantern", "stone_tiles_02", 0.50f, Color.white, 1.35f, 0.20f);

            var waterMat = EnsureMat($"{LocalRoot}/M1K_WaterCanal.mat", canalShader);
            waterMat.SetVector("_FlowSpeed", new Vector4(-0.14f, 0.06f, 0f, 0f));
            waterMat.SetFloat("_WaterfallFoam", 0f);
            waterMat.SetColor("_ShallowColor", new Color(0.055f, 0.34f, 0.32f, 1f));
            waterMat.SetColor("_DeepColor", new Color(0.012f, 0.09f, 0.13f, 1f));
            EditorUtility.SetDirty(waterMat);

            var waterfallMat = EnsureMat($"{LocalRoot}/M1K_Waterfall.mat", waterfallShader);
            waterfallMat.SetFloat("_Mist", 0f);
            EditorUtility.SetDirty(waterfallMat);

            Material BuildLeaf(string matName, string file, float windAmp, float fadeEnd)
            {
                var tex = ImportTex($"{LocalTexDir}/{file}", false, false, true, web);
                var m = EnsureMat($"{LocalRoot}/{matName}.mat", foliageShader, true);
                m.SetTexture("_BaseMap", tex);
                m.SetFloat("_WindAmp", windAmp);
                m.SetFloat("_FadeEnd", fadeEnd);
                EditorUtility.SetDirty(m);
                return m;
            }

            var bambooMat = BuildLeaf("M1K_FoliageBamboo", "leaf_green_bamboo.png", 0.22f, 280f);
            var mapleMat = BuildLeaf("M1K_FoliageMaple", "leaf_red_maple.png", 0.15f, 280f);
            var willowMat = BuildLeaf("M1K_FoliageWillow", "leaf_willow_frond.png", 0.28f, 280f);
            var reedMat = BuildLeaf("M1K_FoliageReed", "leaf_reed_grass.png", 0.18f, 65f);

            var bundle = AssetDatabase.LoadAssetAtPath<WorldM1KArtBundle>(ArtBundlePath);
            if (!bundle)
            {
                bundle = ScriptableObject.CreateInstance<WorldM1KArtBundle>();
                AssetDatabase.CreateAsset(bundle, ArtBundlePath);
            }
            bundle.terrainPbr = terrainMat;
            bundle.stoneWallPbr = stoneWallMat;
            bundle.flagstonePbr = flagstoneMat;
            bundle.roofTilePbr = roofTileMat;
            bundle.woodPbr = woodMat;
            bundle.emissiveLantern = lanternMat;
            bundle.waterCanal = waterMat;
            bundle.waterfall = waterfallMat;
            bundle.foliageBamboo = bambooMat;
            bundle.foliageMaple = mapleMat;
            bundle.foliageWillow = willowMat;
            bundle.foliageReed = reedMat;
            bundle.greyboxFallback = fallbackMat;
            bundle.routeKit = null;
            bundle.routeMaterials = null;
            bundle.mist = null;
            if (!web && File.Exists("Assets/WuxiaGame/Art/Local/Corner45/maps.txt")) Corner45Builder.PrepareRoute(bundle);
            EditorUtility.SetDirty(bundle);
            AssetDatabase.SaveAssets();
            return bundle;
        }

        /// <summary>
        /// 为 BuildGreybox 准备绑定了本地 PBR 材质包的独立构建副本场景（不污染 Git 追踪的 WorldM1KGreybox.unity）。
        /// </summary>
        public static string PrepareGreyboxBuildScene(bool web)
        {
            EnsureScene();
            var bundle = PrepareLocalStitchArt(web);
            var scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);
            var ctrl = Object.FindFirstObjectByType<WorldM1KController>();
            if (!ctrl) throw new MissingComponentException("WorldM1KGreybox 场景缺失 WorldM1KController");
            ctrl.artBundle = bundle;
            EditorSceneManager.SaveScene(scene, BuildScenePath);
            AssetDatabase.ImportAsset(BuildScenePath);
            Debug.Log($"PREPARED STITCH BUILD SCENE {BuildScenePath} web={web}");
            return BuildScenePath;
        }
    }
}
