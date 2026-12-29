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
    public struct WaystationTeleportResult
    {
        public int Index;
        public string Name;
        public string ChunkCode;
        public Vector3 LandingPos;
        public float AuthHeight;
        public float RaycastHeight;
        public float RayDeltaM;
        public float SlopeDeg;
        public int ActiveChunks;
        public bool Passed;
    }

    /// <summary>
    /// M 级 1,000 × 1,000 m 运行时主控（Item 48 大世界探索底座版）：
    /// - 保留 M3 主线 A1 16 块 3×3 九宫格流式底座、PlanarWater 与零 GC GPU Instancing 植被；
    /// - 集成三段大轻功 + 长按 Space 滑翔缓降 + 气力条 HUD（稳态 0 B GC）；
    /// - 集成 T 键呼马骑乘（14.0 m/s、镜头平滑拉远、进战/受击/轻功安全下马、纯代码占位骏马）；
    /// - 集成 22 处 POI「地名解锁」淡入淡出横幅与小地图联动、M 键 5 大子区驿站快传。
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

        public QinggongState Qinggong { get; } = new();
        public MountController Mount { get; } = new();
        public WorldM1KExploration Exploration { get; } = new();

        public bool MountMode
        {
            get => Mount.IsMounted;
            set
            {
                if (value) Mount.TryMount(!Airborne);
                else Mount.Dismount("api");
                SyncCameraFlags();
            }
        }
        public float InstantSpeed { get; private set; }
        public int QinggongSteps => Qinggong.Steps;
        public bool Airborne { get; private set; }
        public bool Gliding => Qinggong.Gliding;
        public float Stamina => Qinggong.Stamina;
        public float VerticalVelocity => verticalVel;
        public bool FastTravelOpen { get; private set; }
        public bool HideHud { get; set; }
        public bool ProbeDriven { get; set; }
        public string ProbeSummaryText { get; set; }
        public bool Ready { get; private set; }

        Material terrainMat, stoneMat, flagstoneMat, roofMat, woodMat, emissiveMat, waterMat, waterfallMat, skyMat;
        Material ownedFallbackMat;
        AsyncOperationHandle<WorldM1KArtBundle> artHandle;
        bool hasArtHandle;

        Transform chunkRoot, distantProxyRoot, heroVisual;
        GameObject glideAura;
        readonly Dictionary<string, GameObject> distantProxies = new(6);
        readonly List<Transform> activeBoats = new(4);
        readonly List<string> boatChunks = new(4);

        float verticalVel, visualOffsetY, visualPitchDeg;
        Vector3 prevPos;
        bool nightMode;
        bool switchingBack;
        GUIStyle titleStyle, bodyStyle, monoStyle, cellStyle, bannerTitleStyle, bannerSubStyle, btnStyle, btnSubStyle, centerSmallStyle;

        // 预分配静态文案表（严禁在 OnGUI 热路径做字符串拼接，确保稳态 0 B GC）
        static readonly string[,] CellLabels =
        {
            { "00", "01", "02", "03" },
            { "10", "11", "12", "13" },
            { "20", "21", "22", "23" },
            { "30", "31", "32", "33" }
        };
        static readonly string[] StaminaDigits = BuildDigits(101);
        static readonly string[] StageLabels = { "轻功就绪", "踏云一段", "踏云二段", "踏云三段" };
        static readonly string[] StageBadges = { "I", "II", "III" };
        readonly Rect[] waystationRowRects = new Rect[5];

        // 零 GC HUD 缓存
        int cachedActive = -1, cachedLoads = -1, cachedUnloads = -1;
        int cachedChunkCol = -1, cachedChunkRow = -1, cachedZoneId = -1;
        int cachedPx = int.MinValue, cachedPy = int.MinValue, cachedPz = int.MinValue, cachedSpd = int.MinValue, cachedMode = -1;
        string hudLine1 = "", hudLine2 = "", hudLine3 = "";
        float hudRefreshTimer;

        static string[] BuildDigits(int count)
        {
            var arr = new string[count];
            for (int i = 0; i < count; i++) arr[i] = i.ToString();
            return arr;
        }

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
            Map = WorldM1KHeightField.CreateWalkSurface(bundle && bundle.routeKit is { Length: > 0 });

            // 3. 配置天光、远雾、WorldClimate 初始晴天参数与现有水墨天空盒
            SetupLightingAndSky();

            // 4. 创建 1.78 m 真实尺度侠客与轻量纯代码占位骏马（出生在临川东城门前迎宾视廊）
            Hero = BuildHeroAvatar();
            float startY = WorldM1KHeightField.SampleHeight(684f, 326f);
            Hero.position = new Vector3(684f, Max(2.6f, startY), 326f);
            Hero.rotation = Quaternion.Euler(0f, 132f, 0f);
            prevPos = Hero.position;
            Mount.Initialize(Hero, woodMat);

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
            if (bundle && bundle.routeKit is { Length: > 0 })
                Builder.Route = new RiverRoute(bundle, Lens, transform);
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
            Exploration.EvaluatePosition(Hero.position, 0f);
            Ready = true;
            Debug.Log($"READY WORLD_M1K active={Stream.Active}/{Stream.TotalChunks} cell={Stream.CurrentChunkCode} pbr={(bundle != null)}");

#if UNITY_STANDALONE_WIN
            if (LookSwitcher.Option("-riverReview") != null) gameObject.AddComponent<RiverReview>();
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
                    if (waterMat.HasProperty("_FlowSpeed")) waterMat.SetVector("_FlowSpeed", new Vector4(-0.14f, 0.06f, 0f, 0f));
                    if (waterMat.HasProperty("_WaterfallFoam")) waterMat.SetFloat("_WaterfallFoam", 0f);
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
            sun.shadowStrength = night ? 0.50f : 0.64f;
            RenderSettings.sun = sun;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = night ? new Color(0.14f, 0.18f, 0.26f) : new Color(0.62f, 0.68f, 0.74f);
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

            heroVisual = new GameObject("Visual").transform;
            heroVisual.SetParent(root, false);

            void Part(string name, PrimitiveType type, Vector3 pos, Vector3 scale, Color col, Material mat, Transform parent)
            {
                var go = GameObject.CreatePrimitive(type);
                go.name = name;
                Destroy(go.GetComponent<Collider>());
                go.transform.SetParent(parent, false);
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

            Part("Torso", PrimitiveType.Capsule, new Vector3(0f, 0.95f, 0f), new Vector3(0.46f, 0.56f, 0.34f), new Color(0.92f, 0.95f, 0.98f), woodMat, heroVisual);
            Part("Head", PrimitiveType.Sphere, new Vector3(0f, 1.62f, 0f), new Vector3(0.28f, 0.30f, 0.28f), new Color(0.96f, 0.86f, 0.78f), woodMat, heroVisual);
            Part("HairCrown", PrimitiveType.Cylinder, new Vector3(0f, 1.78f, -0.02f), new Vector3(0.12f, 0.08f, 0.12f), new Color(0.14f, 0.16f, 0.20f), stoneMat, heroVisual);
            Part("Sash", PrimitiveType.Cube, new Vector3(0f, 0.98f, 0f), new Vector3(0.50f, 0.14f, 0.38f), WorldM1KData.QinggongGoldColor, emissiveMat, heroVisual);
            Part("Cloak", PrimitiveType.Cube, new Vector3(0f, 0.88f, -0.22f), new Vector3(0.52f, 0.84f, 0.07f), new Color(0.20f, 0.34f, 0.42f), woodMat, heroVisual);
            Part("Sword", PrimitiveType.Cube, new Vector3(0.26f, 1.15f, -0.22f), new Vector3(0.06f, 1.18f, 0.08f), new Color(0.78f, 0.88f, 0.96f), emissiveMat, heroVisual);

            // 轻量滑翔罡气足环（仅滑翔时显示，零 GC）
            glideAura = new GameObject("GlideAura");
            glideAura.transform.SetParent(heroVisual, false);
            glideAura.transform.localPosition = new Vector3(0f, 0.14f, -0.10f);
            Part("AuraRing", PrimitiveType.Cylinder, Vector3.zero, new Vector3(1.55f, 0.03f, 2.05f), new Color(0.45f, 0.92f, 0.78f), emissiveMat, glideAura.transform);
            glideAura.SetActive(false);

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

        void SyncCameraFlags()
        {
            if (!view) return;
            view.airborne = Airborne;
            view.mounted = Mount.IsMounted;
            view.gliding = Gliding;
        }

        public void OpenFastTravel(bool open) => FastTravelOpen = open;

        public void NotifyCombatOrHit()
        {
            Mount.NotifyCombatOrHit();
            SyncCameraFlags();
        }

        public void TeleportTo(Vector3 position, float yawDeg)
        {
            Hero.position = position;
            Hero.rotation = Quaternion.Euler(0f, yawDeg, 0f);
            verticalVel = 0f;
            Airborne = false;
            Qinggong.OnLanded();
            prevPos = position;
            SyncCameraFlags();
        }

        public bool TeleportToWaystation(int index, out WaystationTeleportResult result)
        {
            var wsList = WorldM1KExploration.Waystations;
            if (index < 0 || index >= wsList.Length)
            {
                result = default;
                return false;
            }

            var ws = wsList[index];
            Mount.Dismount("teleport");
            WorldM1KExploration.ResolveSafeLanding(Map, ws.X, ws.Z, out Vector3 safePos, out float slopeDeg);

            TeleportTo(safePos, ws.YawDeg);
            FlushStreaming();
            Physics.SyncTransforms();

            float rayY = safePos.y;
            float rayDelta = 0f;
            int envMask = 1 << FollowCamera.EnvironmentLayer;
            if (Physics.Raycast(new Vector3(safePos.x, safePos.y + 18f, safePos.z), Vector3.down, out var hit, 40f, envMask, QueryTriggerInteraction.Ignore))
            {
                rayY = hit.point.y;
                rayDelta = Abs(rayY - safePos.y);
                if (rayDelta <= 0.5f && rayY > safePos.y)
                {
                    safePos.y = rayY;
                    Hero.position = safePos;
                    prevPos = safePos;
                }
            }

            Qinggong.ResetFull();
            Exploration.EvaluatePosition(Hero.position, 0f);
            if (view) view.Orbit(ws.YawDeg, 12f, 6.8f);
            SyncCameraFlags();

            result = new WaystationTeleportResult
            {
                Index = index,
                Name = ws.Name,
                ChunkCode = Stream ? Stream.CurrentChunkCode : "--",
                LandingPos = Hero.position,
                AuthHeight = safePos.y,
                RaycastHeight = rayY,
                RayDeltaM = rayDelta,
                SlopeDeg = slopeDeg,
                ActiveChunks = Stream ? Stream.Active : 0,
                Passed = rayDelta <= 0.10f && Stream && Stream.Active <= 9
            };
            return result.Passed;
        }

        public void StepSimulation(Vector3 moveDir, float dt, bool jumpPressed, float speedOverride = -1f, bool glideHold = false, bool enforceStamina = true)
        {
            if (jumpPressed)
            {
                if (Mount.IsMounted)
                {
                    Mount.NotifyQinggongJump();
                    SyncCameraFlags();
                }
                if (Qinggong.TryLaunch(enforceStamina, out float launchVel))
                {
                    verticalVel = launchVel;
                    Airborne = true;
                }
            }

            bool wantGlide = Airborne && glideHold;
            float baseSpeed = speedOverride > 0f
                ? speedOverride
                : (wantGlide && verticalVel <= 0f
                    ? QinggongState.GlideForwardSpeed
                    : (Airborne ? 6.8f : (Mount.IsMounted ? MountController.MountSpeed : WorldM1KData.RunSpeed)));

            if (moveDir.sqrMagnitude > 1e-4f)
            {
                moveDir.y = 0f;
                moveDir.Normalize();
                Hero.rotation = Quaternion.LookRotation(moveDir);
            }
            else if (wantGlide && verticalVel <= 0f)
            {
                moveDir = Hero.forward * (QinggongState.GlideMinCruiseSpeed / Max(0.1f, baseSpeed));
            }

            Vector3 delta = moveDir * (baseSpeed * dt);
            Vector3 p = Hero.position;
            Map.Sample(p.x, p.z, out float groundY);

            if (Airborne || p.y > groundY + 0.48f)
            {
                p = Map.landing.Move(Map, p, delta, Airborne, out float floor);
                if (!Airborne && p.y - floor > 0.48f) Airborne = true;
                if (Airborne)
                {
                    Qinggong.StepVertical(dt, wantGlide, enforceStamina, ref verticalVel, out float dy);
                    p.y += dy;
                    if (verticalVel <= 0f && p.y <= floor)
                    {
                        p.y = floor;
                        verticalVel = 0f;
                        Airborne = false;
                        Qinggong.OnLanded();
                    }
                }
            }
            else
            {
                p = Map.Move(p, delta);
            }

            Qinggong.TickRecovery(dt, Airborne);
            Hero.position = p;
            InstantSpeed = dt > 1e-5f ? Vector3.Distance(p, prevPos) / dt : 0f;
            prevPos = p;
            Mount.Tick(Mount.IsMounted ? InstantSpeed : 0f, dt);
            SyncCameraFlags();
        }

        public void UpdateVisualPose(float dt)
        {
            if (!heroVisual) return;
            float targetY = Mount.SaddleHeight - Qinggong.LandingDampFactor * 0.14f;
            float targetPitch = Gliding ? QinggongState.GlidePitchDeg : 0f;
            float blend = 1f - Exp(-14f * Max(0.001f, dt));
            visualOffsetY = Lerp(visualOffsetY, targetY, blend);
            visualPitchDeg = Lerp(visualPitchDeg, targetPitch, blend);
            heroVisual.localPosition = new Vector3(0f, visualOffsetY, 0f);
            heroVisual.localRotation = Quaternion.Euler(visualPitchDeg, 0f, 0f);
            if (glideAura && glideAura.activeSelf != Gliding) glideAura.SetActive(Gliding);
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

            float dt = Min(Time.deltaTime, 0.05f);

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
            var mouse = Mouse.current;
            if (k != null)
            {
                if (k.f9Key.wasPressedThisFrame) { ReturnToMainCity(); return; }
                if (k.mKey.wasPressedThisFrame) FastTravelOpen = !FastTravelOpen;
                if (k.escapeKey.wasPressedThisFrame && FastTravelOpen) FastTravelOpen = false;
                if (k.nKey.wasPressedThisFrame) ApplyAtmosphere(!nightMode);

                if (FastTravelOpen && !ProbeDriven)
                {
                    int pick = -1;
                    if (k.digit1Key.wasPressedThisFrame || k.numpad1Key.wasPressedThisFrame) pick = 0;
                    else if (k.digit2Key.wasPressedThisFrame || k.numpad2Key.wasPressedThisFrame) pick = 1;
                    else if (k.digit3Key.wasPressedThisFrame || k.numpad3Key.wasPressedThisFrame) pick = 2;
                    else if (k.digit4Key.wasPressedThisFrame || k.numpad4Key.wasPressedThisFrame) pick = 3;
                    else if (k.digit5Key.wasPressedThisFrame || k.numpad5Key.wasPressedThisFrame) pick = 4;
                    if (pick >= 0)
                    {
                        TeleportToWaystation(pick, out _);
                        FastTravelOpen = false;
                    }
                }
                else if (!ProbeDriven)
                {
                    if (k.tKey.wasPressedThisFrame)
                    {
                        Mount.ToggleMount(!Airborne);
                        SyncCameraFlags();
                    }
                    if (k.hKey.wasPressedThisFrame || (mouse != null && mouse.leftButton.wasPressedThisFrame))
                    {
                        NotifyCombatOrHit();
                    }
                }
            }

            if (!ProbeDriven && !FastTravelOpen)
            {
                Vector2 raw = Vector2.zero;
                if (k != null)
                {
                    if (k.wKey.isPressed || k.upArrowKey.isPressed) raw.y += 1f;
                    if (k.sKey.isPressed || k.downArrowKey.isPressed) raw.y -= 1f;
                    if (k.dKey.isPressed || k.rightArrowKey.isPressed) raw.x += 1f;
                    if (k.aKey.isPressed || k.leftArrowKey.isPressed) raw.x -= 1f;
                }
                bool jump = k != null && (k.spaceKey.wasPressedThisFrame || k.jKey.wasPressedThisFrame);
                bool glideHold = k != null && (k.spaceKey.isPressed || k.jKey.isPressed);
                Vector3 dir = Lens ? Quaternion.Euler(0f, Lens.transform.eulerAngles.y, 0f) * new Vector3(raw.x, 0f, raw.y) : new Vector3(raw.x, 0f, raw.y);
                StepSimulation(dir, dt, jump, -1f, glideHold, true);
            }

            UpdateVisualPose(dt);
            Exploration.EvaluatePosition(Hero.position, Time.unscaledDeltaTime);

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
            int modeId = Gliding ? 20 : (Airborne ? (10 + QinggongSteps) : (Mount.IsMounted ? 2 : 1));
            if (px != cachedPx || py != cachedPy || pz != cachedPz || spd != cachedSpd || modeId != cachedMode)
            {
                cachedPx = px; cachedPy = py; cachedPz = pz; cachedSpd = spd; cachedMode = modeId;
                string mode = Gliding ? "滑翔缓降" : (Airborne ? StageLabels[Clamp(QinggongSteps, 0, 3)] : (Mount.IsMounted ? "骑马 14.0m/s" : "奔跑 6.0m/s"));
                hudLine3 = $"坐标({pos.x:F0},{pos.y:F1},{pos.z:F0}) 速{InstantSpeed:F1}m/s [{mode}]";
            }
        }

        static void FillRect(Rect r, Color c)
        {
            GUI.color = c;
            GUI.DrawTexture(r, Texture2D.whiteTexture);
            GUI.color = Color.white;
        }

        void EnsureGuiStyles()
        {
            if (titleStyle != null) return;
            Font f = null;
#if UNITY_STANDALONE_WIN
            f = Font.CreateDynamicFontFromOSFont(new[] { "Microsoft YaHei", "SimHei", "Arial" }, 18);
#endif
            if (!f) f = Resources.Load<Font>("LinchuanHUD");
            titleStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 17, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleLeft };
            titleStyle.normal.textColor = new Color(1f, 0.87f, 0.56f);
            bodyStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 13, alignment = TextAnchor.MiddleLeft };
            bodyStyle.normal.textColor = new Color(0.90f, 0.97f, 0.96f);
            monoStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 13, alignment = TextAnchor.UpperLeft, wordWrap = true };
            monoStyle.normal.textColor = new Color(0.93f, 0.97f, 0.95f);
            cellStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 10, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            cellStyle.normal.textColor = Color.white;
            bannerTitleStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 23, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            bannerTitleStyle.normal.textColor = new Color(1f, 0.88f, 0.55f);
            bannerSubStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 13, alignment = TextAnchor.MiddleCenter };
            bannerSubStyle.normal.textColor = new Color(0.84f, 0.96f, 0.94f);
            btnStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 16, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleLeft };
            btnStyle.normal.textColor = new Color(0.98f, 0.93f, 0.78f);
            btnSubStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 12, alignment = TextAnchor.MiddleLeft };
            btnSubStyle.normal.textColor = new Color(0.76f, 0.89f, 0.88f);
            centerSmallStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 12, fontStyle = FontStyle.Bold, alignment = TextAnchor.MiddleCenter };
            centerSmallStyle.normal.textColor = new Color(0.95f, 0.98f, 0.96f);
        }

        void OnGUI()
        {
            if (HideHud || !Ready || !Stream) return;

            var evt = Event.current;
            bool isMouseClick = FastTravelOpen && evt.type == EventType.MouseDown && evt.button == 0;
            if (!isMouseClick && evt.type != EventType.Repaint) return;

            EnsureGuiStyles();

            float scale = Min(Min(Screen.width / 1280f, Screen.height / 720f), 1.35f);
            float w = Screen.width / scale;
            float h = Screen.height / scale;

            if (isMouseClick)
            {
                Vector2 mPos = evt.mousePosition / scale;
                ComputeWaystationRects(w, h);
                for (int i = 0; i < waystationRowRects.Length; i++)
                {
                    if (waystationRowRects[i].Contains(mPos))
                    {
                        TeleportToWaystation(i, out _);
                        FastTravelOpen = false;
                        evt.Use();
                        return;
                    }
                }
                return;
            }

            var prevMat = GUI.matrix;
            GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1f));

            Color ink = new(0.03f, 0.08f, 0.11f, 0.88f);
            Color inkLight = new(0.08f, 0.16f, 0.21f, 0.92f);
            Color gold = new(0.96f, 0.78f, 0.42f, 1f);
            Color jade = new(0.42f, 0.88f, 0.68f, 1f);

            // 1. 右上角状态面板 + 4×4 流式与 22 POI 缩略小地图
            Rect panel = new(w - 498f, 16f, 482f, 152f);
            FillRect(panel, ink);
            FillRect(new Rect(panel.x, panel.y, 4f, panel.height), gold);

            GUI.Label(new Rect(panel.x + 14f, panel.y + 8f, 350f, 24f), hudLine1, titleStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 34f, 350f, 22f), hudLine2, bodyStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 58f, 350f, 22f), hudLine3, bodyStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 86f, 210f, 22f), Exploration.ProgressText, titleStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 114f, 350f, 24f), "WASD 移动 · Space 轻功/滑翔 · T 呼马 · M 驿站", bodyStyle);

            float gx = panel.x + 374f;
            float gy = panel.y + 22f;
            const float cell = 22f;
            const float stride = 24f;
            float mapSpan = stride * 4f - 2f;
            for (int row = 3; row >= 0; row--)
            {
                for (int col = 0; col < 4; col++)
                {
                    Rect cr = new(gx + col * stride, gy + (3 - row) * stride, cell, cell);
                    bool cur = Stream.CurrentCell.x == col && Stream.CurrentCell.y == row;
                    bool loaded = Stream.IsLoaded(col, row);
                    Color c = cur ? new Color(0.86f, 0.58f, 0.14f, 0.90f)
                        : loaded ? new Color(0.16f, 0.52f, 0.48f, 0.86f)
                        : new Color(0.11f, 0.15f, 0.19f, 0.78f);
                    FillRect(cr, c);
                    GUI.Label(cr, CellLabels[col, row], cellStyle);
                }
            }
            // 在 4×4 小地图叠加全部 22 处 POI 状态点（金色=已解锁，浅青=未发现）与玩家位置白点
            var pois = WorldM1KData.Pois;
            for (int i = 0; i < pois.Length; i++)
            {
                float px = gx + Clamp01(pois[i].X / WorldM1KData.WorldSize) * mapSpan;
                float py = gy + (1f - Clamp01(pois[i].Z / WorldM1KData.WorldSize)) * mapSpan;
                FillRect(new Rect(px - 2f, py - 2f, 4f, 4f), Exploration.IsDiscovered(i) ? gold : new Color(0.55f, 0.78f, 0.76f, 0.70f));
            }
            float hpx = gx + Clamp01(Hero.position.x / WorldM1KData.WorldSize) * mapSpan;
            float hpy = gy + (1f - Clamp01(Hero.position.z / WorldM1KData.WorldSize)) * mapSpan;
            FillRect(new Rect(hpx - 3f, hpy - 3f, 6f, 6f), Color.white);
            GUI.Label(new Rect(gx, gy + mapSpan + 4f, mapSpan, 18f), "金点=已探索", cellStyle);

            // 2. 底部居中克制国风气力条（不遮挡右上小地图或中心视廊）
            Rect sBar = new(w * 0.5f - 202f, h - 62f, 404f, 46f);
            FillRect(sBar, ink);
            FillRect(new Rect(sBar.x, sBar.y, 3f, sBar.height), gold);
            FillRect(new Rect(sBar.xMax - 3f, sBar.y, 3f, sBar.height), gold);
            GUI.Label(new Rect(sBar.x + 12f, sBar.y + 4f, 42f, 18f), "气力", titleStyle);

            int stamInt = Clamp(RoundToInt(Qinggong.Stamina), 0, 100);
            GUI.Label(new Rect(sBar.x + 56f, sBar.y + 5f, 38f, 18f), StaminaDigits[stamInt], bodyStyle);

            // 三段轻功珠灯 I / II / III
            for (int s = 0; s < 3; s++)
            {
                bool avail = QinggongSteps <= s;
                Rect pip = new(sBar.x + 106f + s * 28f, sBar.y + 6f, 22f, 15f);
                FillRect(pip, avail ? new Color(0.24f, 0.62f, 0.50f, 0.92f) : new Color(0.16f, 0.19f, 0.22f, 0.85f));
                GUI.Label(pip, StageBadges[s], cellStyle);
            }

            string statePill = Gliding ? "滑翔缓降 · 松Space收势"
                : (Airborne ? StageLabels[Clamp(QinggongSteps, 0, 3)]
                    : (Mount.IsMounted ? "骏马驰骋 14.0m/s" : "轻功就绪 · 长按滑翔"));
            GUI.Label(new Rect(sBar.x + 196f, sBar.y + 5f, 198f, 18f), statePill, centerSmallStyle);

            Rect barTrack = new(sBar.x + 12f, sBar.y + 28f, sBar.width - 24f, 10f);
            FillRect(barTrack, new Color(0.08f, 0.10f, 0.12f, 0.95f));
            float fillW = barTrack.width * Qinggong.StaminaNormalized;
            FillRect(new Rect(barTrack.x, barTrack.y, fillW, barTrack.height), Gliding ? gold : jade);
            FillRect(new Rect(barTrack.x, barTrack.y, fillW, 2f), new Color(1f, 0.94f, 0.78f, 0.8f));

            // 3. 顶部居中偏左安全区「地名解锁」淡入淡出横幅（确保与右上 482px 面板留足间距，零重叠）
            if (Exploration.BannerActive)
            {
                float a = Exploration.BannerAlpha;
                Color bg = new(0.03f, 0.08f, 0.11f, 0.90f * a);
                Color line = new(0.96f, 0.78f, 0.42f, a);
                float bannerW = 416f;
                float bannerX = Min(w * 0.5f - bannerW * 0.5f, panel.x - bannerW - 18f);
                Rect br = new(Max(16f, bannerX), 24f, bannerW, 76f);
                FillRect(br, bg);
                FillRect(new Rect(br.x, br.y, br.width, 2f), line);
                FillRect(new Rect(br.x, br.yMax - 2f, br.width, 2f), line);
                var prevColor = GUI.color;
                GUI.color = new Color(1f, 1f, 1f, a);
                GUI.Label(new Rect(br.x + 12f, br.y + 8f, br.width - 24f, 34f), Exploration.CurrentBannerTitle, bannerTitleStyle);
                GUI.Label(new Rect(br.x + 12f, br.y + 42f, br.width - 24f, 24f), Exploration.CurrentBannerSubtitle, bannerSubStyle);
                GUI.color = prevColor;
            }

            // 4. M 键 5 大子区驿站快传面板
            if (FastTravelOpen)
            {
                ComputeWaystationRects(w, h);
                Rect modal = new(w * 0.5f - 220f, h * 0.5f - 186f, 440f, 372f);
                FillRect(modal, ink);
                FillRect(new Rect(modal.x, modal.y, modal.width, 3f), gold);
                FillRect(new Rect(modal.x, modal.yMax - 3f, modal.width, 3f), gold);
                GUI.Label(new Rect(modal.x + 18f, modal.y + 12f, modal.width - 36f, 30f), "江湖驿站 · 快传（按 1-5 或点击）", bannerTitleStyle);

                var wsList = WorldM1KExploration.Waystations;
                for (int i = 0; i < wsList.Length; i++)
                {
                    Rect row = waystationRowRects[i];
                    FillRect(row, inkLight);
                    FillRect(new Rect(row.x, row.y, 4f, row.height), gold);
                    GUI.Label(new Rect(row.x + 16f, row.y + 5f, 220f, 24f), Exploration.WaystationRowLabels[i], btnStyle);
                    GUI.Label(new Rect(row.x + 16f, row.y + 27f, 260f, 18f), wsList[i].Subtitle, btnSubStyle);
                    GUI.Label(new Rect(row.xMax - 122f, row.y + 14f, 110f, 22f), Exploration.ZoneRatioLabels[(int)wsList[i].Zone], centerSmallStyle);
                }
                GUI.Label(new Rect(modal.x + 18f, modal.yMax - 34f, modal.width - 36f, 24f), "[M / ESC] 关闭面板 · 传送自动对齐安全地形高度", bannerSubStyle);
            }

            // 5. 探针汇总叠加面板（左上角）
            if (!string.IsNullOrEmpty(ProbeSummaryText))
            {
                Rect sum = new(16f, 16f, 520f, 336f);
                FillRect(sum, ink);
                FillRect(new Rect(sum.x, sum.y, 4f, sum.height), gold);
                GUI.Label(new Rect(sum.x + 14f, sum.y + 8f, sum.width - 24f, 26f), "Item 48 · 大世界探索底座与清债 1080p 验收汇总", titleStyle);
                GUI.Label(new Rect(sum.x + 14f, sum.y + 38f, sum.width - 24f, sum.height - 46f), ProbeSummaryText, monoStyle);
            }

            GUI.matrix = prevMat;
        }

        void ComputeWaystationRects(float w, float h)
        {
            float mx = w * 0.5f - 202f;
            float my = h * 0.5f - 134f;
            for (int i = 0; i < 5; i++)
                waystationRowRects[i] = new Rect(mx, my + i * 54f, 404f, 48f);
        }

        void OnDestroy()
        {
            Mount.Dispose();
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
