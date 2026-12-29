using System;
using System.Collections.Generic;
using EngineCore;
using EngineCore.Rendering;
using EngineCore.World;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.SceneManagement;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// M 级 1,000 × 1,000 m Gate 3 灰盒大世界运行时主控：
    /// 4×4 流式分块（九宫格常驻）、真实 WalkSurface + RoofSurface 三段轻功物理、F9 一键切回临川与右上角精简流送 HUD。
    /// </summary>
    public sealed class WorldM1KController : MonoBehaviour
    {
        public Material greyboxMaterial;
        public FollowCamera view;
        public Light sun;

        public WalkSurface Map { get; private set; }
        public ChunkStreamManager Stream { get; private set; }
        public WorldM1KChunkBuilder Builder { get; private set; }
        public Transform Hero { get; private set; }
        public Camera Lens { get; private set; }

        public bool MountMode { get; set; }
        public float InstantSpeed { get; private set; }
        public int QinggongSteps { get; private set; }
        public bool Airborne { get; private set; }
        public bool HideHud { get; set; }
        public bool ProbeDriven { get; set; }
        public string ProbeSummaryText { get; set; }

        Material opaqueMat, waterMat, emissiveMat, skyMat;
        Transform chunkRoot, distantProxyRoot;
        readonly Dictionary<string, GameObject> distantProxies = new(6);

        float verticalVel;
        Vector3 prevPos;
        bool nightMode;
        bool switchingBack;
        GUIStyle titleStyle, bodyStyle, monoStyle, cellStyle;

        // 零 GC HUD 缓存文本（仅在数值变动时更新）
        string cachedZone = "";
        string cachedChunk = "";
        int cachedActive = -1, cachedLoads = -1, cachedUnloads = -1;
        string hudLine1 = "", hudLine2 = "", hudLine3 = "";
        float hudRefreshTimer;

        void Start()
        {
            Application.runInBackground = true;

            // 1. 准备纯轻量程序化灰盒材质（绝不进 Resources/，随本场景远程分包）
            Shader shader = greyboxMaterial ? greyboxMaterial.shader : Shader.Find("WuxiaGame/WorldM1KGreybox");
            if (!shader) shader = Shader.Find("Universal Render Pipeline/Lit");
            opaqueMat = new Material(shader) { name = "M1K_Greybox_Opaque" };
            opaqueMat.SetFloat("_GridStrength", 0.14f);
            opaqueMat.SetFloat("_Smoothness", 0.18f);

            waterMat = new Material(shader) { name = "M1K_Greybox_Water" };
            waterMat.SetFloat("_GridStrength", 0.03f);
            waterMat.SetFloat("_Smoothness", 0.72f);
            waterMat.SetFloat("_Emissive", 0.08f);

            emissiveMat = new Material(shader) { name = "M1K_Greybox_Highlight" };
            emissiveMat.SetFloat("_GridStrength", 0.0f);
            emissiveMat.SetFloat("_Smoothness", 0.40f);
            emissiveMat.SetFloat("_Emissive", 0.36f);

            // 2. 初始化解析地形行走面 + 三段轻功 RoofSurface
            Map = WorldM1KHeightField.CreateWalkSurface();

            // 3. 配置天光、远雾与现有水墨天空盒（不修改 Looks.json）
            SetupLightingAndSky();

            // 4. 创建灰盒侠客实体（1.78 m 真实尺度，出生在东南清溪渡口门户 P01）
            Hero = BuildHeroAvatar();
            float startY = WorldM1KHeightField.SampleHeight(845f, 118f);
            Hero.position = new Vector3(845f, Max(1.85f, startY), 118f);
            Hero.rotation = Quaternion.Euler(0f, -45f, 0f);
            prevPos = Hero.position;

            // 5. 配置 360° 纯自由 3D 相机（远裁剪面扩至 1800 m 覆盖整座 1 km 江湖与远山）
            if (!view) view = FindFirstObjectByType<FollowCamera>();
            Lens = view.GetComponent<Camera>();
            view.target = Hero;
            view.aimHeight = 1.6f;
            view.distance = 60f;
            view.EnableOrbit(-45f, 14f);
            view.Orbit(-45f, 12f, 6.2f);
            Lens.farClipPlane = 1800f;
            Lens.clearFlags = CameraClearFlags.Skybox;

            // 6. 注册 4×4 块（16 块 250×250 m）EngineCore 通用流式管理器
            chunkRoot = new GameObject("WorldM1K_Chunks").transform;
            chunkRoot.SetParent(transform, false);
            Builder = new WorldM1KChunkBuilder(opaqueMat, waterMat, emissiveMat);
            BuildDistantBeaconProxies();

            Stream = gameObject.AddComponent<ChunkStreamManager>();
            Stream.player = Hero;
            Stream.maxLoadsPerFrame = 2;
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

            // 首帧立即装载出生九宫格（避免首帧脚下空白）
            FlushStreaming();
            Debug.Log($"READY WORLD_M1K active={Stream.Active}/{Stream.TotalChunks} cell={Stream.CurrentChunkCode}");

#if UNITY_STANDALONE_WIN
            if (LookSwitcher.Option("-worldM1KBoard") != null)
            {
                gameObject.AddComponent<WorldM1KProbe>();
            }
#endif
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
            sun.transform.rotation = Quaternion.Euler(night ? 32f : 36f, -40f, 0f);
            sun.color = night ? new Color(0.50f, 0.66f, 0.96f) : new Color(1.00f, 0.93f, 0.80f);
            sun.intensity = night ? 0.55f : 1.55f;
            sun.shadowStrength = night ? 0.50f : 0.78f;
            RenderSettings.sun = sun;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = night ? new Color(0.14f, 0.18f, 0.26f) : new Color(0.36f, 0.42f, 0.48f);
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogColor = night ? new Color(0.08f, 0.12f, 0.20f) : new Color(0.56f, 0.64f, 0.70f);
            RenderSettings.fogStartDistance = 420f;
            RenderSettings.fogEndDistance = 1700f;
            Shader.SetGlobalVector("_SkyClimate", new Vector4(0f, 0f, night ? 1f : 0f, 0f));
        }

        Transform BuildHeroAvatar()
        {
            var root = new GameObject("Hero_Greybox").transform;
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

            // 1.78 m 真实武侠人形比例（月白长衫 + 金玉腰带 + 背后长剑剪影）
            Part("Torso", PrimitiveType.Capsule, new Vector3(0f, 0.95f, 0f), new Vector3(0.46f, 0.56f, 0.34f), new Color(0.92f, 0.95f, 0.98f), opaqueMat);
            Part("Head", PrimitiveType.Sphere, new Vector3(0f, 1.62f, 0f), new Vector3(0.28f, 0.30f, 0.28f), new Color(0.96f, 0.86f, 0.78f), opaqueMat);
            Part("HairCrown", PrimitiveType.Cylinder, new Vector3(0f, 1.78f, -0.02f), new Vector3(0.12f, 0.08f, 0.12f), new Color(0.14f, 0.16f, 0.20f), opaqueMat);
            Part("Sash", PrimitiveType.Cube, new Vector3(0f, 0.98f, 0f), new Vector3(0.50f, 0.14f, 0.38f), WorldM1KData.QinggongGoldColor, emissiveMat);
            Part("Sword", PrimitiveType.Cube, new Vector3(0.26f, 1.15f, -0.22f), new Vector3(0.06f, 1.18f, 0.08f), new Color(0.78f, 0.88f, 0.96f), emissiveMat);
            return root;
        }

        /// <summary>
        /// 极轻量远景地标剪影代理：当 3×3 流送窗口外的高耸地标（古塔+98m、烽火台+86m、东门箭楼+22m、醉仙楼+24m）尚未加载细块时，
        /// 仍保持远景天际线可见；一旦对应分块加载即自动隐藏，确保 150–300m+ 远眺不断链且不重叠。
        /// </summary>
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
                Color c = poi.Id == "P14" ? WorldM1KData.WaterfallColor : new Color(0.56f, 0.52f, 0.44f);
                for (int i = 0; i < cols.Length; i++) cols[i] = c;
                mesh.colors = cols;
                mf.sharedMesh = mesh;
                go.GetComponent<MeshRenderer>().sharedMaterial = opaqueMat;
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
                verticalVel = 14f; // 与 HumanoidCombatController 严格一致（v0=14, g=20, 三段极值 14.68 m）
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
                Debug.Log("当前为独立 1km 灰盒验尺包，按 F9 切回临川需完整双场景包。");
            }
        }

        void Update()
        {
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

            hudRefreshTimer -= Time.unscaledDeltaTime;
            if (hudRefreshTimer <= 0f)
            {
                hudRefreshTimer = 0.12f;
                RefreshHudText();
            }
        }

        void RefreshHudText()
        {
            if (!Hero || !Stream) return;
            var pos = Hero.position;
            string zone = WorldM1KData.SubZoneNames[(int)WorldM1KHeightField.SampleSubZone(pos.x, pos.z)];
            if (zone != cachedZone || Stream.CurrentChunkCode != cachedChunk || Stream.Active != cachedActive ||
                Stream.Loads != cachedLoads || Stream.Unloads != cachedUnloads)
            {
                cachedZone = zone;
                cachedChunk = Stream.CurrentChunkCode;
                cachedActive = Stream.Active;
                cachedLoads = Stream.Loads;
                cachedUnloads = Stream.Unloads;
                hudLine1 = $"{cachedZone} | 区块 {cachedChunk}";
                hudLine2 = $"流式 {cachedActive}/{Stream.TotalChunks} 块 · {cachedLoads}载/{cachedUnloads}卸 · {Stream.LastSwitchMs:F1}ms";
            }
            string mode = Airborne ? $"三段轻功({QinggongSteps}/3)" : (MountMode ? "骑马 14m/s" : "奔跑 6m/s");
            hudLine3 = $"坐标({pos.x:F0},{pos.y:F1},{pos.z:F0}) 速{InstantSpeed:F1}m/s [{mode}]";
        }

        static void FillRect(Rect r, Color c)
        {
            GUI.color = c;
            GUI.DrawTexture(r, Texture2D.whiteTexture);
            GUI.color = Color.white;
        }

        void OnGUI()
        {
            if (HideHud || Event.current.type != EventType.Repaint || !Stream) return;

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
                monoStyle = new GUIStyle(GUI.skin.label) { font = f, fontSize = 14, alignment = TextAnchor.UpperLeft, wordWrap = true };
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

            // 右上角流式监控与坐标面板
            Rect panel = new(w - 492f, 16f, 476f, 138f);
            FillRect(panel, ink);
            FillRect(new Rect(panel.x, panel.y, 4f, panel.height), gold);

            GUI.Label(new Rect(panel.x + 14f, panel.y + 8f, 348f, 26f), hudLine1, titleStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 38f, 348f, 24f), hudLine2, bodyStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 66f, 348f, 24f), hudLine3, bodyStyle);
            GUI.Label(new Rect(panel.x + 14f, panel.y + 96f, 348f, 24f), "WASD 移动 · Shift 14m/s · Space 轻功 · F9 切回", bodyStyle);

            // 4×4 区块实时载卸微缩矩阵（右上角面板右侧）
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

            // 自动化验尺汇总浮标（仅在探针第 6 格流送监控实拍时展示）
            if (!string.IsNullOrEmpty(ProbeSummaryText))
            {
                Rect sum = new(16f, 16f, 540f, 286f);
                FillRect(sum, ink);
                FillRect(new Rect(sum.x, sum.y, 4f, sum.height), gold);
                GUI.Label(new Rect(sum.x + 14f, sum.y + 8f, sum.width - 24f, 28f), "M 级 1 km Gate 3 实机跑图与流式验收汇总", titleStyle);
                GUI.Label(new Rect(sum.x + 14f, sum.y + 40f, sum.width - 24f, sum.height - 46f), ProbeSummaryText, monoStyle);
            }

            GUI.matrix = prevMat;
        }

        void OnDestroy()
        {
            Builder?.DisposeAll();
            if (opaqueMat) Destroy(opaqueMat);
            if (waterMat) Destroy(waterMat);
            if (emissiveMat) Destroy(emissiveMat);
            if (skyMat) Destroy(skyMat);
        }
    }
}
