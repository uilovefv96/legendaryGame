using System.Collections;
using System.Collections.Generic;
using EngineCore;
using EngineCore.Rendering;
using EngineCore.World;
using UnityEngine;
using UnityEngine.AddressableAssets;
using UnityEngine.InputSystem;
using UnityEngine.ResourceManagement.AsyncOperations;
using UnityEngine.SceneManagement;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// M 级 1,000 × 1,000 m 运行时主控（M3 主线 A1 临川—清溪交界无缝缝合 + 16 块 3×3 九宫格流式底座）：
    /// - 支持直连 WorldM1KArtBundle（独立构建）与 Addressables 远端加载 "m1k/stitch_art"（主包 +0 B）；
    /// - 接入 PlanarWater（PC 旗舰 512 px 镜像反射）+ WorldM1KFoliageRenderer（零 GC GPU Instancing 透明叶卡）；
    /// - 严格执行 maxLoadsPerFrame = 1 与稳态 0 B GC 热路径。
    /// </summary>
    public sealed class WorldM1KController : MonoBehaviour
    {
        public Material greyboxMaterial;
        public WorldM1KArtBundle artBundle;
        public FollowCamera view;
        public Light sun;

        public WalkSurface Map { get; private set; }
        public ChunkStreamManager Stream { get; private set; }
        public WorldM1KChunkBuilder Builder { get; private set; }
        public WorldM1KFoliageRenderer Foliage { get; private set; }
        public Transform Hero { get; private set; }
        public Camera Lens { get; private set; }

        public bool MountMode { get; set; }
        public float InstantSpeed { get; private set; }
        public int QinggongSteps { get; private set; }
        public bool Airborne { get; private set; }
        public bool HideHud { get; set; }
        public bool ProbeDriven { get; set; }
        public string ProbeSummaryText { get; set; }
        public bool Ready { get; private set; }

        Material terrainMat, stoneMat, flagstoneMat, roofMat, woodMat, emissiveMat, waterMat, waterfallMat, skyMat;
        Material ownedFallbackMat;
        AsyncOperationHandle<WorldM1KArtBundle> artHandle;
        bool hasArtHandle;

        Transform chunkRoot, distantProxyRoot;
        readonly Dictionary<string, GameObject> distantProxies = new(6);
        readonly List<Transform> activeBoats = new(4);
        readonly List<string> boatChunks = new(4);

        float verticalVel;
        Vector3 prevPos;
        bool nightMode;
        bool switchingBack;
        GUIStyle titleStyle, bodyStyle, monoStyle, cellStyle;

        // 零 GC HUD 缓存
        int cachedActive = -1, cachedLoads = -1, cachedUnloads = -1;
        int cachedChunkCol = -1, cachedChunkRow = -1, cachedZoneId = -1;
        int cachedPx = int.MinValue, cachedPy = int.MinValue, cachedPz = int.MinValue, cachedSpd = int.MinValue, cachedMode = -1;
        string hudLine1 = "", hudLine2 = "", hudLine3 = "";
        float hudRefreshTimer;

        IEnumerator Start()
        {
            Application.runInBackground = true;

            // 1. 优先使用场景直连 artBundle；若为空则通过远端 Addressables 按需加载（主工程 WebGL 首包 +0 B）
            WorldM1KArtBundle bundle = artBundle;
            if (!bundle)
            {
                artHandle = Addressables.LoadAssetAsync<WorldM1KArtBundle>("m1k/stitch_art");
                hasArtHandle = true;
                yield return artHandle;
                if (artHandle.Status == AsyncOperationStatus.Succeeded && artHandle.Result)
                {
                    bundle = artHandle.Result;
                }
                else
                {
                    Debug.LogWarning("未加载到远端 m1k/stitch_art 材质包，退回轻量内置着色器。");
                }
            }

            SetupMaterials(bundle);

            // 2. 初始化解析地形行走面 + 6 座统一桥梁 + 三段轻功 RoofSurface
            Map = WorldM1KHeightField.CreateWalkSurface();

            // 3. 配置天光、远雾、WorldClimate 初始晴天参数与现有水墨天空盒
            SetupLightingAndSky();

            // 4. 创建 1.78 m 真实尺度侠客（出生在临川东城门前迎宾视廊）
            Hero = BuildHeroAvatar();
            float startY = WorldM1KHeightField.SampleHeight(684f, 326f);
            Hero.position = new Vector3(684f, Max(2.6f, startY), 326f);
            Hero.rotation = Quaternion.Euler(0f, 132f, 0f);
            prevPos = Hero.position;

            // 5. 配置纯自由 3D 第三人称相机
            if (!view) view = FindFirstObjectByType<FollowCamera>();
            Lens = view.GetComponent<Camera>();
            view.target = Hero;
            view.aimHeight = 1.6f;
            view.distance = 60f;
            view.EnableOrbit(-45f, 14f);
            view.Orbit(132f, 12f, 6.8f);
            Lens.farClipPlane = 1800f;
            Lens.clearFlags = CameraClearFlags.Skybox;

            // 6. 挂载 PlanarWater（PC 旗舰档 512 px 镜像反射；WebGL 自动跳过镜像相机）
            if (waterMat)
            {
                var mirror = gameObject.AddComponent<PlanarWater>();
                mirror.source = Lens;
                mirror.water = waterMat;
                mirror.height = WorldM1KData.WaterLevel;
            }

            // 7. 初始化 GPU Instancing 透明叶卡植被渲染器
            if (bundle && bundle.foliageBamboo && bundle.foliageMaple && bundle.foliageWillow && bundle.foliageReed)
            {
                Foliage = gameObject.AddComponent<WorldM1KFoliageRenderer>();
                Foliage.Initialize(bundle.foliageBamboo, bundle.foliageMaple, bundle.foliageWillow, bundle.foliageReed, Lens);
            }

            // 8. 注册 4×4 块（16 块 250×250 m）EngineCore 通用 3×3 九宫格流式管理器
            chunkRoot = new GameObject("WorldM1K_Chunks").transform;
            chunkRoot.SetParent(transform, false);
            Builder = new WorldM1KChunkBuilder(
                terrainMat, stoneMat, flagstoneMat, roofMat, woodMat, emissiveMat, waterMat, waterfallMat,
                Foliage, RegisterBoat, UnregisterBoats);
            BuildDistantBeaconProxies();

            Stream = gameObject.AddComponent<ChunkStreamManager>();
            Stream.player = Hero;
            Stream.maxLoadsPerFrame = 1; // 严守每帧 1 块流送预算
            Stream.quietLogs = true;
            Stream.ConfigureGrid(WorldM1KData.GridCols, WorldM1KData.GridRows, WorldM1KData.ChunkSize, Vector2.zero, 1);

            for (int r = 0; r < WorldM1KData.GridRows; r++)
            {
                for (int c = 0; c < WorldM1KData.GridCols; c++)
                {
                    int col = c;
                    int row = r;
                    string code = WorldM1KData.ChunkCode(col, row);
                    var center = new Vector3((col + 0.5f) * WorldM1KData.ChunkSize, 0f, (row + 0.5f) * WorldM1KData.ChunkSize);
                    Stream.RegisterGridAsync(
                        code, col, row, center,
                        done =>
                        {
                            var go = Builder.BuildChunk(col, row, chunkRoot);
                            SetDistantProxyVisible(code, false);
                            done(go);
                            return null;
                        },
                        () =>
                        {
                            Builder.ReleaseChunk(code);
                            SetDistantProxyVisible(code, true);
                        });
                }
            }

            // 首帧立即装载出生九宫格（避免首帧空白）
            FlushStreaming();
            Ready = true;
            Debug.Log($"READY WORLD_M1K active={Stream.Active}/{Stream.TotalChunks} cell={Stream.CurrentChunkCode} pbr={(bundle != null)}");

#if UNITY_STANDALONE_WIN
            if (LookSwitcher.Option("-worldM1KBoard") != null)
            {
                gameObject.AddComponent<WorldM1KProbe>();
            }
#endif
        }

        void SetupMaterials(WorldM1KArtBundle bundle)
        {
            Shader fallbackShader = greyboxMaterial ? greyboxMaterial.shader : Shader.Find("WuxiaGame/WorldM1KGreybox");
            if (!fallbackShader) fallbackShader = Shader.Find("Universal Render Pipeline/Lit");
            ownedFallbackMat = new Material(fallbackShader) { name = "M1K_Fallback" };
            ownedFallbackMat.SetFloat("_GridStrength", 0.0f);
            ownedFallbackMat.SetFloat("_Smoothness", 0.22f);

            if (bundle && bundle.terrainPbr)
            {
                terrainMat = bundle.terrainPbr;
                stoneMat = bundle.stoneWallPbr ? bundle.stoneWallPbr : ownedFallbackMat;
                flagstoneMat = bundle.flagstonePbr ? bundle.flagstonePbr : stoneMat;
                roofMat = bundle.roofTilePbr ? bundle.roofTilePbr : stoneMat;
                woodMat = bundle.woodPbr ? bundle.woodPbr : stoneMat;
                emissiveMat = bundle.emissiveLantern ? bundle.emissiveLantern : ownedFallbackMat;
                // 克隆一份 Canal 材质以便 PlanarWater 写入实时镜像纹理而不污染原资产
                if (bundle.waterCanal)
                {
                    waterMat = new Material(bundle.waterCanal) { name = "M1K_Water_Runtime" };
                    waterMat.SetVector("_FlowSpeed", new Vector4(-0.14f, 0.06f, 0f, 0f));
                    waterMat.SetFloat("_WaterfallFoam", 0f);
                }
                else
                {
                    waterMat = ownedFallbackMat;
                }
                waterfallMat = bundle.waterfall ? bundle.waterfall : waterMat;
            }
            else
            {
                terrainMat = ownedFallbackMat;
                stoneMat = ownedFallbackMat;
                flagstoneMat = ownedFallbackMat;
                roofMat = ownedFallbackMat;
                woodMat = ownedFallbackMat;
                emissiveMat = ownedFallbackMat;
                waterMat = ownedFallbackMat;
                waterfallMat = ownedFallbackMat;
            }
        }

        void RegisterBoat(string chunkCode, Transform boat)
        {
            activeBoats.Add(boat);
            boatChunks.Add(chunkCode);
        }

        void UnregisterBoats(string chunkCode)
        {
            for (int i = activeBoats.Count - 1; i >= 0; i--)
            {
                if (boatChunks[i] == chunkCode)
                {
                    activeBoats.RemoveAt(i);
                    boatChunks.RemoveAt(i);
                }
            }
        }

        public void FlushStreaming()
        {
            if (!Stream) return;
            int prev = Stream.maxLoadsPerFrame;
            Stream.maxLoadsPerFrame = 16;
            Stream.Refresh();
            Stream.maxLoadsPerFrame = prev;
        }

        void SetupLightingAndSky()
        {
            if (!sun)
            {
                var sunGo = new GameObject("Sun");
                sunGo.transform.SetParent(transform, false);
                sun = sunGo.AddComponent<Light>();
                sun.type = LightType.Directional;
                sun.shadows = LightShadows.Soft;
            }
            Shader.SetGlobalFloat("_WeatherWetness", 0f);
            Shader.SetGlobalFloat("_WeatherSnowAmount", 0f);
            Shader.SetGlobalFloat("_Storm", 0f);
            ApplyAtmosphere(false);

            var skyShader = Resources.Load<Shader>("InkSky");
            if (skyShader)
            {
                skyMat = new Material(skyShader);
                RenderSettings.skybox = skyMat;
                Shader.SetGlobalVector("_SkyClimate", Vector4.zero);
            }
        }

        void ApplyAtmosphere(bool night)
        {
            nightMode = night;
            sun.transform.rotation = Quaternion.Euler(night ? 32f : 34f, -42f, 0f);
            sun.color = night ? new Color(0.50f, 0.66f, 0.96f) : new Color(1.00f, 0.92f, 0.78f);
            sun.intensity = night ? 0.55f : 1.75f;
            sun.shadowStrength = night ? 0.50f : 0.80f;
            RenderSettings.sun = sun;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = night ? new Color(0.14f, 0.18f, 0.26f) : new Color(0.38f, 0.44f, 0.50f);
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogColor = night ? new Color(0.08f, 0.12f, 0.20f) : new Color(0.55f, 0.64f, 0.70f);
            RenderSettings.fogStartDistance = 380f;
            RenderSettings.fogEndDistance = 1650f;
            Shader.SetGlobalVector("_SkyClimate", new Vector4(0f, 0f, night ? 1f : 0f, 0f));
        }

        Transform BuildHeroAvatar()
        {
            var root = new GameObject("Hero_Stitch").transform;
            root.SetParent(transform, false);

            void Part(string name, PrimitiveType type, Vector3 pos, Vector3 scale, Color col, Material mat)
            {
                var go = GameObject.CreatePrimitive(type);
                go.name = name;
                Destroy(go.GetComponent<Collider>());
                go.transform.SetParent(root, false);
                go.transform.localPosition = pos;
                go.transform.localScale = scale;
                var mf = go.GetComponent<MeshFilter>();
                var mesh = Instantiate(mf.sharedMesh);
                var cols = new Color[mesh.vertexCount];
                for (int i = 0; i < cols.Length; i++) cols[i] = col;
                mesh.colors = cols;
                mf.sharedMesh = mesh;
                go.GetComponent<MeshRenderer>().sharedMaterial = mat;
            }

            Part("Torso", PrimitiveType.Capsule, new Vector3(0f, 0.95f, 0f), new Vector3(0.46f, 0.56f, 0.34f), new Color(0.92f, 0.95f, 0.98f), woodMat);
            Part("Head", PrimitiveType.Sphere, new Vector3(0f, 1.62f, 0f), new Vector3(0.28f, 0.30f, 0.28f), new Color(0.96f, 0.86f, 0.78f), woodMat);
            Part("HairCrown", PrimitiveType.Cylinder, new Vector3(0f, 1.78f, -0.02f), new Vector3(0.12f, 0.08f, 0.12f), new Color(0.14f, 0.16f, 0.20f), stoneMat);
            Part("Sash", PrimitiveType.Cube, new Vector3(0f, 0.98f, 0f), new Vector3(0.50f, 0.14f, 0.38f), WorldM1KData.QinggongGoldColor, emissiveMat);
            Part("Sword", PrimitiveType.Cube, new Vector3(0.26f, 1.15f, -0.22f), new Vector3(0.06f, 1.18f, 0.08f), new Color(0.78f, 0.88f, 0.96f), emissiveMat);
            return root;
        }

        void BuildDistantBeaconProxies()
        {
            distantProxyRoot = new GameObject("DistantBeaconProxies").transform;
            distantProxyRoot.SetParent(transform, false);

            foreach (int idx in WorldM1KData.PrimaryBeaconIndices)
            {
                var poi = WorldM1KData.Pois[idx];
                int col = Clamp(FloorToInt(poi.X / WorldM1KData.ChunkSize), 0, WorldM1KData.GridCols - 1);
                int row = Clamp(FloorToInt(poi.Z / WorldM1KData.ChunkSize), 0, WorldM1KData.GridRows - 1);
                string code = WorldM1KData.ChunkCode(col, row);
                if (!distantProxies.TryGetValue(code, out var group))
                {
                    group = new GameObject($"Proxy_{code}");
                    group.transform.SetParent(distantProxyRoot, false);
                    distantProxies[code] = group;
                }

                float h = Max(12f, poi.TopY - poi.BaseY);
                var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
                Destroy(go.GetComponent<Collider>());
                go.name = poi.Id;
                go.transform.SetParent(group.transform, false);
                go.transform.position = new Vector3(poi.X, poi.BaseY + h * 0.5f, poi.Z);
                go.transform.localScale = new Vector3(poi.Id == "P16" ? 10f : 14f, h, poi.Id == "P16" ? 10f : 14f);
                var mf = go.GetComponent<MeshFilter>();
                var mesh = Instantiate(mf.sharedMesh);
                var cols = new Color[mesh.vertexCount];
                Color c = poi.Id == "P14" ? WorldM1KData.WaterfallColor : new Color(0.56f, 0.54f, 0.48f);
                for (int i = 0; i < cols.Length; i++) cols[i] = c;
                mesh.colors = cols;
                mf.sharedMesh = mesh;
                go.GetComponent<MeshRenderer>().sharedMaterial = stoneMat;
            }
        }

        void SetDistantProxyVisible(string code, bool visible)
        {
            if (distantProxies.TryGetValue(code, out var go) && go)
                go.SetActive(visible);
        }

        public void TeleportTo(Vector3 position, float yawDeg)
        {
            Hero.position = position;
            Hero.rotation = Quaternion.Euler(0f, yawDeg, 0f);
            verticalVel = 0f;
            Airborne = false;
            QinggongSteps = 0;
            prevPos = position;
        }

        public void StepSimulation(Vector3 moveDir, float dt, bool jumpPressed, float speedOverride = -1f)
        {
            if (jumpPressed && QinggongSteps < 3)
            {
                QinggongSteps++;
                verticalVel = 14f;
                Airborne = true;
            }

            float moveSpeed = speedOverride > 0f
                ? speedOverride
                : (Airborne ? (MountMode ? WorldM1KData.QinggongClimbSpeed : 6.8f) : (MountMode ? WorldM1KData.MountSpeed : WorldM1KData.RunSpeed));

            if (moveDir.sqrMagnitude > 1e-4f)
            {
                moveDir.y = 0f;
                moveDir.Normalize();
                Hero.rotation = Quaternion.LookRotation(moveDir);
            }
            Vector3 delta = moveDir * (moveSpeed * dt);
            Vector3 p = Hero.position;
            Map.Sample(p.x, p.z, out float groundY);

            if (Airborne || p.y > groundY + 0.48f)
            {
                p = Map.landing.Move(Map, p, delta, Airborne, out float floor);
                if (!Airborne && p.y - floor > 0.48f) Airborne = true;
                if (Airborne)
                {
                    p.y += (verticalVel - 10f * dt) * dt;
                    verticalVel -= 20f * dt;
                    if (verticalVel <= 0f && p.y <= floor)
                    {
                        p.y = floor;
                        verticalVel = 0f;
                        Airborne = false;
                        QinggongSteps = 0;
                    }
                }
            }
            else
            {
                p = Map.Move(p, delta);
            }

            Hero.position = p;
            InstantSpeed = dt > 1e-5f ? Vector3.Distance(p, prevPos) / dt : 0f;
            prevPos = p;
            if (view) view.airborne = Airborne;
        }

        public void ReturnToMainCity()
        {
            if (switchingBack) return;
            if (Application.CanStreamedLevelBeLoaded("LinchuanCore4Chunk"))
            {
                switchingBack = true;
                SceneManager.LoadSceneAsync("LinchuanCore4Chunk");
            }
            else
            {
                Debug.Log("当前为独立 1km 缝合验尺包，按 F9 切回临川需完整双场景包。");
            }
        }

        void Update()
        {
            if (!Ready) return;

            // 乌篷船零 GC 起伏轻晃
            float tNow = Time.time;
            for (int i = 0; i < activeBoats.Count; i++)
            {
                var bt = activeBoats[i];
                if (!bt) continue;
                var bp = bt.position;
                bp.y = 0.04f + 0.048f * Sin(tNow * 1.45f + i * 1.1f);
                bt.position = bp;
            }

            var k = Keyboard.current;
            if (k != null)
            {
                if (k.f9Key.wasPressedThisFrame) { ReturnToMainCity(); return; }
                if (k.cKey.wasPressedThisFrame) MountMode = !MountMode;
                if (k.nKey.wasPressedThisFrame) ApplyAtmosphere(!nightMode);
            }

            if (!ProbeDriven)
            {
                Vector2 raw = Vector2.zero;
                if (k != null)
                {
                    if (k.wKey.isPressed || k.upArrowKey.isPressed) raw.y += 1f;
                    if (k.sKey.isPressed || k.downArrowKey.isPressed) raw.y -= 1f;
                    if (k.dKey.isPressed || k.rightArrowKey.isPressed) raw.x += 1f;
                    if (k.aKey.isPressed || k.leftArrowKey.isPressed) raw.x -= 1f;
                }
                bool sprintMount = MountMode || (k != null && k.leftShiftKey.isPressed);
                bool jump = k != null && (k.spaceKey.wasPressedThisFrame || k.jKey.wasPressedThisFrame);
                Vector3 dir = Lens ? Quaternion.Euler(0f, Lens.transform.eulerAngles.y, 0f) * new Vector3(raw.x, 0f, raw.y) : new Vector3(raw.x, 0f, raw.y);
                StepSimulation(dir, Min(Time.deltaTime, 0.05f), jump, sprintMount ? WorldM1KData.MountSpeed : WorldM1KData.RunSpeed);
            }

            if (!HideHud)
            {
                hudRefreshTimer -= Time.unscaledDeltaTime;
                if (hudRefreshTimer <= 0f)
                {
                    hudRefreshTimer = 0.16f;
                    RefreshHudText();
                }
            }
        }

        void RefreshHudText()
        {
            if (!Hero || !Stream) return;
            var pos = Hero.position;
            int zoneId = (int)WorldM1KHeightField.SampleSubZone(pos.x, pos.z);
            int cellX = Stream.CurrentCell.x;
            int cellY = Stream.CurrentCell.y;
            if (zoneId != cachedZoneId || cellX != cachedChunkCol || cellY != cachedChunkRow ||
                Stream.Active != cachedActive || Stream.Loads != cachedLoads || Stream.Unloads != cachedUnloads)
            {
                cachedZoneId = zoneId;
                cachedChunkCol = cellX;
                cachedChunkRow = cellY;
                cachedActive = Stream.Active;
                cachedLoads = Stream.Loads;
                cachedUnloads = Stream.Unloads;
                hudLine1 = $"{WorldM1KData.SubZoneNames[zoneId]} | 区块 {Stream.CurrentChunkCode}";
                hudLine2 = $"流式 {cachedActive}/{Stream.TotalChunks} 块 · {cachedLoads}载/{cachedUnloads}卸 · {Stream.LastSwitchMs:F1}ms";
            }

            int px = RoundToInt(pos.x);
            int py = RoundToInt(pos.y * 10f);
            int pz = RoundToInt(pos.z);
            int spd = RoundToInt(InstantSpeed * 10f);
            int modeId = Airborne ? (10 + QinggongSteps) : (MountMode ? 2 : 1);
            if (px != cachedPx || py != cachedPy || pz != cachedPz || spd != cachedSpd || modeId != cachedMode)
            {
                cachedPx = px; cachedPy = py; cachedPz = pz; cachedSpd = spd; cachedMode = modeId;
                string mode = Airborne ? $"三段轻功({QinggongSteps}/3)" : (MountMode ? "骑马 14m/s" : "奔跑 6m/s");
                hudLine3 = $"坐标({pos.x:F0},{pos.y:F1},{pos.z:F0}) 速{InstantSpeed:F1}m/s [{mode}]";
            }
        }

        static void FillRect(Rect r, Color c)
        {
            GUI.color = c;
            GUI.DrawTexture(r, Texture2D.whiteTexture);
            GUI.color = Color.white;
        }

        void OnGUI()
        {
            if (HideHud || !Ready || Event.current.type != EventType.Repaint || !Stream) return;

            if (titleStyle == null)
            {
                Font f = null;
#if UNITY_STANDALONE_WIN
                f = Font.CreateDynamicFontFromOSFont(new[] { "Microsoft YaHei", "SimHei", "Arial" }, 18);
#endif
                if (!f) f = Resources.Load<Font>("LinchuanHUD");
                titleStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 18, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleLeft };
                titleStyle.normal.textColor = new Color(1f, 0.87f, 0.56f);
                bodyStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 14, alignment = TextAnchor.MiddleLeft };
                bodyStyle.normal.textColor = new Color(0.90f, 0.97f, 0.96f);
                monoStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 13, alignment = TextAnchor.UpperLeft, wordWrap = true };
                monoStyle.normal.textColor = new Color(0.93f, 0.97f, 0.95f);
                cellStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 11, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
                cellStyle.normal.textColor = Color.white;
            }

            float scale = Min(Min(Screen.width / 1280f, Screen.height / 720f), 1.35f);
            float w = Screen.width / scale;
            var prevMat = GUI.matrix;
            GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1f));

            Color ink = new(0.03f, 0.08f, 0.11f, 0.88f);
            Color gold = new(0.96f, 0.78f, 0.42f, 1f);

            Rect panel = new(w - 492f, 16f, 476f, 138f);
            FillRect(panel, ink);
            FillRect(new Rect(panel.x, panel.y, 4f, panel.height), gold);

            GUI.Label(new Rect(panel.x + 14f, panel.y + 8f, 348f, 26f), hudLine1, titleStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 38f, 348f, 24f), hudLine2, bodyStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 66f, 348f, 24f), hudLine3, bodyStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 96f, 348f, 24f), "WASD 移动 · Shift 14m/s · Space 轻功 · F9 切回", bodyStyle);

            float gx = panel.x + 370f;
            float gy = panel.y + 18f;
            const float cell = 22f;
            for (int row = 3; row >= 0; row--)
            {
                for (int col = 0; col < 4; col++)
                {
                    Rect cr = new(gx + col * (cell + 2f), gy + (3 - row) * (cell + 2f), cell, cell);
                    bool cur = Stream.CurrentCell.x == col && Stream.CurrentCell.y == row;
                    bool loaded = Stream.IsLoaded(col, row);
                    Color c = cur ? new Color(0.96f, 0.68f, 0.16f, 0.96f)
                        : loaded ? new Color(0.18f, 0.60f, 0.56f, 0.90f)
                        : new Color(0.12f, 0.16f, 0.20f, 0.75f);
                    FillRect(cr, c);
                    GUI.Label(cr, $"{col}{row}", cellStyle);
                }
            }

            if (!string.IsNullOrEmpty(ProbeSummaryText))
            {
                Rect sum = new(16f, 16f, 560f, 304f);
                FillRect(sum, ink);
                FillRect(new Rect(sum.x, sum.y, 4f, sum.height), gold);
                GUI.Label(new Rect(sum.x + 14f, sum.y + 8f, sum.width - 24f, 28f), "M3 主线 A1 · 临川—清溪交界缝合实机验收汇总", titleStyle);
                GUI.Label(new Rect(sum.x + 14f, sum.y + 40f, sum.width - 24f, sum.height - 46f), ProbeSummaryText, monoStyle);
            }

            GUI.matrix = prevMat;
        }

        void OnDestroy()
        {
            Builder?.DisposeAll();
            if (ownedFallbackMat) Destroy(ownedFallbackMat);
            if (waterMat && (!artBundle || waterMat != artBundle.waterCanal)) Destroy(waterMat);
            if (skyMat) Destroy(skyMat);
            if (hasArtHandle && artHandle.IsValid())
            {
                Addressables.Release(artHandle);
                hasArtHandle = false;
            }
        }
    }
}
