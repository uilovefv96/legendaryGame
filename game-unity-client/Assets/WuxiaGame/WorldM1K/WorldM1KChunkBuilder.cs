using System.Collections.Generic;
using EngineCore;
using UnityEngine;
using UnityEngine.Rendering;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// 单个 250 × 250 m 分块 PBR 构建与成对资源回收器（M3 主线 A1 无缝缝合版）：
    /// - 128×128 连续无缝地形（1.953125 m/格，共边顶点与解析法线 0.0000 m 裂缝，带 MeshCollider 防相机穿墙）；
    /// - 80% 真实古风石木砖瓦 PBR（东城门/东水闸、P06 迎客石桥与运河石闸、护岸条石、竹麓茶亭、P02 风雨廊桥、P01 渡口牌坊/木栈/乌篷船）；
    /// - GPU Instancing 透明叶卡翠竹/红枫/垂柳/芦苇与 PlanarWater 兼容水面（layer 4 + 归一化岸线 UV）；
    /// - 卸载严格销毁全部临时 Mesh、注销植被与乌篷船引用，零泄漏守恒。
    /// </summary>
    public sealed class WorldM1KChunkBuilder
    {
        public const int TerrainGrid = 128; // 129×129 = 16,641 顶点（1.953125 m/格，适配 UInt16）
        const int WaterLayer = 4;

        readonly Material terrainMat;
        readonly Material stoneMat;
        readonly Material flagstoneMat;
        readonly Material roofMat;
        readonly Material woodMat;
        readonly Material emissiveMat;
        readonly Material waterMat;
        readonly Material waterfallMat;
        readonly WorldM1KFoliageRenderer foliage;
        readonly System.Action<string, Transform> onRegisterBoat;
        readonly System.Action<string> onUnregisterBoats;

        // 复用高度采样缓存，避免单块构建重复分配大数组产生 GC
        readonly float[] gridH = new float[(TerrainGrid + 3) * (TerrainGrid + 3)];
        readonly MeshAccumulator stoneMb = new(4096);
        readonly MeshAccumulator flagstoneMb = new(2048);
        readonly MeshAccumulator roofMb = new(2048);
        readonly MeshAccumulator woodMb = new(2048);
        readonly MeshAccumulator glowMb = new(512);
        readonly MeshAccumulator waterMb = new(1024);
        readonly MeshAccumulator waterfallMb = new(512);

        readonly Dictionary<string, List<Mesh>> ownedMeshes = new(16);

        internal RiverRoute Route { get; set; }
        public int LiveMeshCount { get; private set; }

        public WorldM1KChunkBuilder(
            Material terrain,
            Material stone,
            Material flagstone,
            Material roof,
            Material wood,
            Material emissive,
            Material water,
            Material waterfall,
            WorldM1KFoliageRenderer foliageRenderer,
            System.Action<string, Transform> registerBoat = null,
            System.Action<string> unregisterBoats = null)
        {
            terrainMat = terrain;
            stoneMat = stone;
            flagstoneMat = flagstone;
            roofMat = roof;
            woodMat = wood;
            emissiveMat = emissive;
            waterMat = water;
            waterfallMat = waterfall;
            foliage = foliageRenderer;
            onRegisterBoat = registerBoat;
            onUnregisterBoats = unregisterBoats;
        }

        public GameObject BuildChunk(int col, int row, Transform parent)
        {
            string code = WorldM1KData.ChunkCode(col, row);
            var root = new GameObject($"Chunk_{code}");
            root.transform.SetParent(parent, false);
            var meshes = new List<Mesh>(8);
            ownedMeshes[code] = meshes;

            float x0 = col * WorldM1KData.ChunkSize;
            float z0 = row * WorldM1KData.ChunkSize;
            float x1 = x0 + WorldM1KData.ChunkSize;
            float z1 = z0 + WorldM1KData.ChunkSize;

            // 1. 128×128 连续无缝 PBR 地形 + Environment MeshCollider（相机弹簧臂防穿墙 + 射线验高）
            var terrainMesh = BuildTerrainMesh(code, x0, z0);
            meshes.Add(terrainMesh);
            var terrainGo = new GameObject("Terrain") { layer = FollowCamera.EnvironmentLayer };
            terrainGo.transform.SetParent(root.transform, false);
            terrainGo.AddComponent<MeshFilter>().sharedMesh = terrainMesh;
            var terrainMr = terrainGo.AddComponent<MeshRenderer>();
            terrainMr.sharedMaterial = terrainMat;
            terrainMr.shadowCastingMode = ShadowCastingMode.On;
            terrainMr.receiveShadows = true;
            terrainGo.AddComponent<MeshCollider>().sharedMesh = terrainMesh;

            // 2. 清空复用网格累加器
            stoneMb.Clear();
            flagstoneMb.Clear();
            roofMb.Clear();
            woodMb.Clear();
            glowMb.Clear();
            waterMb.Clear();
            waterfallMb.Clear();

            Route?.Populate(root.transform, x0, z0, x1, z1);
            BuildWaterInChunk(x0, z0, x1, z1);
            BuildCanalBanksInChunk(x0, z0, x1, z1);
            BuildBridgesInChunk(x0, z0, x1, z1, root.transform);
            BuildSluiceAndCorridorInChunk(x0, z0, x1, z1, root.transform);
            BuildZoneMassingInChunk(col, row, x0, z0, x1, z1, root.transform);
            BuildPoisInChunk(code, x0, z0, x1, z1, root.transform, meshes);
            BuildWaystationMarkersInChunk(x0, z0, x1, z1);
            BuildQinggongPadsInChunk(x0, z0, x1, z1);

            EmitMesh(stoneMb, $"Stone_{code}", stoneMat, root.transform, meshes, 0, ShadowCastingMode.On, true);
            EmitMesh(flagstoneMb, $"Flagstone_{code}", flagstoneMat, root.transform, meshes, 0, ShadowCastingMode.Off, true);
            EmitMesh(roofMb, $"Roof_{code}", roofMat, root.transform, meshes, 0, ShadowCastingMode.On, true);
            EmitMesh(woodMb, $"Wood_{code}", woodMat, root.transform, meshes, 0, ShadowCastingMode.On, true);
            EmitMesh(glowMb, $"Lanterns_{code}", emissiveMat, root.transform, meshes, 0, ShadowCastingMode.Off, false);
            EmitMesh(waterMb, $"WaterSurface_{code}", waterMat, root.transform, meshes, WaterLayer, ShadowCastingMode.Off, false);
            EmitMesh(waterfallMb, $"Waterfall_{code}", waterfallMat, root.transform, meshes, WaterLayer, ShadowCastingMode.Off, false);

            // 3. 分块注册 GPU Instancing 透明叶卡植被（竹林 / 红枫 / 垂柳 / 芦苇）
            if (foliage != null)
            {
                var trees = ScatterFoliageInChunk(col, row, x0, z0, x1, z1);
                foliage.RegisterChunk(code, trees);
            }

            LiveMeshCount += meshes.Count;
            return root;
        }

        void EmitMesh(MeshAccumulator mb, string name, Material mat, Transform parent, List<Mesh> meshes, int layer, ShadowCastingMode cast, bool receive)
        {
            if (!mb.HasGeometry || !mat) return;
            var mesh = mb.ToMesh(name);
            meshes.Add(mesh);
            var go = new GameObject(name) { layer = layer };
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = cast;
            mr.receiveShadows = receive;
        }

        public void ReleaseChunk(string code)
        {
            foliage?.UnregisterChunk(code);
            onUnregisterBoats?.Invoke(code);
            if (!ownedMeshes.TryGetValue(code, out var list)) return;
            for (int i = 0; i < list.Count; i++)
            {
                if (list[i]) Object.Destroy(list[i]);
            }
            LiveMeshCount -= list.Count;
            ownedMeshes.Remove(code);
        }

        public void DisposeAll()
        {
            foliage?.ClearAll();
            foreach (var pair in ownedMeshes)
            {
                var list = pair.Value;
                for (int i = 0; i < list.Count; i++)
                    if (list[i]) Object.Destroy(list[i]);
            }
            ownedMeshes.Clear();
            LiveMeshCount = 0;
        }

        Mesh BuildTerrainMesh(string code, float x0, float z0)
        {
            const int n = TerrainGrid + 1;
            const int padN = n + 2;
            float step = WorldM1KData.ChunkSize / TerrainGrid;
            for (int iz = 0; iz < padN; iz++)
            {
                float wz = z0 + (iz - 1) * step;
                int rowBase = iz * padN;
                for (int ix = 0; ix < padN; ix++)
                {
                    float wx = x0 + (ix - 1) * step;
                    gridH[rowBase + ix] = WorldM1KHeightField.SampleHeight(wx, wz);
                }
            }

            int vertCount = n * n;
            var verts = new Vector3[vertCount];
            var norms = new Vector3[vertCount];
            var colors = new Color[vertCount];
            var tris = new int[TerrainGrid * TerrainGrid * 6];
            float twoStep = 2f * step;

            for (int iz = 0; iz < n; iz++)
            {
                float wz = z0 + iz * step;
                int pz = iz + 1;
                for (int ix = 0; ix < n; ix++)
                {
                    float wx = x0 + ix * step;
                    int px = ix + 1;
                    float wy = gridH[pz * padN + px];
                    float hL = gridH[pz * padN + (px - 1)];
                    float hR = gridH[pz * padN + (px + 1)];
                    float hD = gridH[(pz - 1) * padN + px];
                    float hU = gridH[(pz + 1) * padN + px];
                    Vector3 normal = new Vector3(hL - hR, twoStep, hD - hU).normalized;
                    float slope = Acos(Clamp(normal.y, -1f, 1f)) * Rad2Deg;
                    int idx = iz * n + ix;
                    verts[idx] = new Vector3(wx, wy, wz);
                    norms[idx] = normal;
                    colors[idx] = WorldM1KHeightField.SampleBiomeWeights(wx, wz, wy, slope);
                }
            }

            int t = 0;
            for (int iz = 0; iz < TerrainGrid; iz++)
            {
                for (int ix = 0; ix < TerrainGrid; ix++)
                {
                    int v00 = iz * n + ix;
                    int v10 = v00 + 1;
                    int v01 = v00 + n;
                    int v11 = v01 + 1;
                    tris[t++] = v00; tris[t++] = v01; tris[t++] = v11;
                    tris[t++] = v00; tris[t++] = v11; tris[t++] = v10;
                }
            }

            var mesh = new Mesh { name = $"Terrain_{code}" };
            mesh.SetVertices(verts);
            mesh.SetNormals(norms);
            mesh.SetColors(colors);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        static bool InChunk(float x, float z, float x0, float z0, float x1, float z1) =>
            x >= x0 && x < x1 && z >= z0 && z < z1;

        static bool RectTouchesChunk(float minX, float minZ, float maxX, float maxZ, float x0, float z0, float x1, float z1) =>
            maxX >= x0 && minX <= x1 && maxZ >= z0 && minZ <= z1;

        void BuildWaterInChunk(float x0, float z0, float x1, float z1)
        {
            const int cells = 40; // 6.25 m 单元格，精确贴合河道折线避免外溢
            float step = WorldM1KData.ChunkSize / cells;
            for (int iz = 0; iz < cells; iz++)
            {
                for (int ix = 0; ix < cells; ix++)
                {
                    float cx = x0 + (ix + 0.5f) * step;
                    float cz = z0 + (iz + 0.5f) * step;
                    float sd = WorldM1KHeightField.CanalSignedDistance(cx, cz);
                    if (sd > 2.6f) continue;

                    // 排除高海拔北关峡涧（不在 Z > 615 放置 0 m 水面）
                    if (cz > 625f) continue;

                    // 逐角计算归一化岸线 UV.x（河心=0.5，岸边=0/1），避免 Canal.shader 全屏白沫
                    float hx = step * 0.5f;
                    float u00 = Clamp01(0.5f + WorldM1KHeightField.CanalSignedDistance(cx - hx, cz - hx) / 18f);
                    float u01 = Clamp01(0.5f + WorldM1KHeightField.CanalSignedDistance(cx - hx, cz + hx) / 18f);
                    float u11 = Clamp01(0.5f + WorldM1KHeightField.CanalSignedDistance(cx + hx, cz + hx) / 18f);
                    float u10 = Clamp01(0.5f + WorldM1KHeightField.CanalSignedDistance(cx + hx, cz - hx) / 18f);
                    // 反转岸缘距离映射：当点在陆缘 sd→0 时 UV.x→0 产生柔和浅沫；河心 sd<=-9 时 UV.x=0.5 无白沫
                    u00 = Clamp01(-WorldM1KHeightField.CanalSignedDistance(cx - hx, cz - hx) / 16f);
                    u01 = Clamp01(-WorldM1KHeightField.CanalSignedDistance(cx - hx, cz + hx) / 16f);
                    u11 = Clamp01(-WorldM1KHeightField.CanalSignedDistance(cx + hx, cz + hx) / 16f);
                    u10 = Clamp01(-WorldM1KHeightField.CanalSignedDistance(cx + hx, cz - hx) / 16f);
                    waterMb.AddWaterQuad(cx, WorldM1KData.WaterLevel, cz, step + 0.04f, step + 0.04f, u00, u01, u11, u10);
                }
            }
        }

        void BuildCanalBanksInChunk(float x0, float z0, float x1, float z1)
        {
            // 沿东水门(655,405) → (720,355) → 石闸(720,318) → P06(720,295) → (720,245) 两侧砌筑青石护岸条石
            Color copingCol = new(0.68f, 0.68f, 0.64f);
            Color wallCol = new(0.52f, 0.53f, 0.50f);
            var nodes = WorldM1KHeightField.MainCanalNodes;
            // 仅精装主城运河段至清溪渡口段（nodes 2..16）
            for (int i = 3; i < 16; i++)
            {
                var a = nodes[i - 1];
                var b = nodes[i];
                float segLen = Vector2.Distance(new Vector2(a.x, a.z), new Vector2(b.x, b.z));
                int steps = Max(2, CeilToInt(segLen / 5.5f));
                Vector2 dir = new Vector2(b.x - a.x, b.z - a.z).normalized;
                Vector2 perp = new(-dir.y, dir.x);

                for (int s = 0; s <= steps; s++)
                {
                    float t = s / (float)steps;
                    float cx = Lerp(a.x, b.x, t);
                    float cz = Lerp(a.z, b.z, t);
                    float r = Lerp(a.r, b.r, t);
                    for (int side = -1; side <= 1; side += 2)
                    {
                        float bx = cx + perp.x * (r + 0.6f) * side;
                        float bz = cz + perp.y * (r + 0.6f) * side;
                        if (!InChunk(bx, bz, x0, z0, x1, z1)) continue;
                        // 避开桥梁正跨口，防止护岸横穿桥肚
                        if (WorldM1KHeightField.TrySampleBridge(bx, bz, out _, out _, out _)) continue;
                        float gy = WorldM1KHeightField.SampleHeight(bx, bz);
                        if (gy < 0.25f || Route != null && bx > 640f) continue;
                        // 护岸壁直抵河床 -1.4m，顶部略高于路面 0.15m 形成古风条石压顶
                        float topY = Clamp(gy + 0.12f, 1.35f, 3.3f);
                        float h = topY + 1.4f;
                        stoneMb.AddOrientedBox(new Vector3(bx, topY - h * 0.5f, bz), new Vector3(1.1f, h, 5.8f), Atan2(dir.x, dir.y) * Rad2Deg, wallCol);
                        stoneMb.AddOrientedBox(new Vector3(bx, topY + 0.10f, bz), new Vector3(1.38f, 0.24f, 5.9f), Atan2(dir.x, dir.y) * Rad2Deg, copingCol);
                    }
                }
            }
        }

        void BuildBridgesInChunk(float x0, float z0, float x1, float z1, Transform parent)
        {
            Color deckCol = new(0.79f, 0.77f, 0.71f);
            Color stoneCol = new(0.60f, 0.60f, 0.56f);
            Color railWoodCol = new(0.56f, 0.22f, 0.16f);
            Color roofCol = new(0.30f, 0.36f, 0.42f);
            Color warmLantern = new(1.00f, 0.72f, 0.30f);

            var bridges = WorldM1KData.Bridges;
            for (int bi = 0; bi < bridges.Length; bi++)
            {
                var b = bridges[bi];
                if (!InChunk(b.Cx, b.Cz, x0, z0, x1, z1)) continue;

                float halfW = b.Width * 0.5f;
                float halfL = b.Length * 0.5f;
                const int segs = 32;
                float segLen = b.Length / segs;

                for (int i = 0; i < segs; i++)
                {
                    float u = (i + 0.5f) / segs;
                    float y = b.EvalDeckY(u);
                    // 双拱石桥腹轮廓（P08）vs 单拱圆弧（P06 等）
                    float archBottom;
                    if (b.DoubleArch)
                    {
                        float sub = u < 0.5f ? u * 2f : (u - 0.5f) * 2f;
                        archBottom = (u > 0.44f && u < 0.56f) ? -2.2f : Lerp(0.6f, 2.2f, Sin(PI * sub));
                    }
                    else
                    {
                        archBottom = Lerp(-0.6f, y - 0.85f, Pow(Sin(PI * u), 0.7f));
                        if (u < 0.14f || u > 0.86f) archBottom = -2.2f; // 桥墩深扎河床绝不悬空
                    }
                    float deckThick = Max(0.55f, y - archBottom);
                    float deckCenterY = y - deckThick * 0.5f;

                    Vector3 deckPos = b.DeckPoint(u, 0f, -deckThick * 0.5f);
                    Vector3 deckSize = b.AlongZ
                        ? new Vector3(b.Width, deckThick, segLen + 0.08f)
                        : new Vector3(segLen + 0.08f, deckThick, b.Width);
                    if (Route != null && b.Id == "P02") continue;
                    flagstoneMb.AddBox(deckPos, deckSize, deckCol);

                    // 桥腹侧墙石砌包边
                    for (int side = -1; side <= 1; side += 2)
                    {
                        float off = side * (halfW - 0.25f);
                        Vector3 cheekPos = b.DeckPoint(u, off, -deckThick * 0.5f);
                        Vector3 cheekSize = b.AlongZ
                            ? new Vector3(0.52f, deckThick, segLen + 0.06f)
                            : new Vector3(segLen + 0.06f, deckThick, 0.52f);
                        stoneMb.AddBox(cheekPos, cheekSize, stoneCol);

                        // 两侧护栏
                        float railOff = side * (halfW + b.RailWidth * 0.4f);
                        Vector3 railPos = b.DeckPoint(u, railOff, 0.52f);
                        Vector3 railSize = b.AlongZ
                            ? new Vector3(b.RailWidth, 1.04f, segLen + 0.04f)
                            : new Vector3(segLen + 0.04f, 1.04f, b.RailWidth);
                        if (b.Covered) woodMb.AddBox(railPos, railSize, railWoodCol);
                        else stoneMb.AddBox(railPos, railSize, stoneCol);
                    }

                    // 每 4 段立一根望柱（桥头四柱挂暖灯）
                    if (i % 4 == 0 || i == segs - 1)
                    {
                        float postU = i == segs - 1 ? 1f : i / (float)segs;
                        for (int side = -1; side <= 1; side += 2)
                        {
                            float off = side * (halfW + b.RailWidth * 0.45f);
                            Vector3 postPos = b.DeckPoint(postU, off, 0.72f);
                            stoneMb.AddBox(postPos, new Vector3(0.58f, 1.48f, 0.58f), stoneCol * 1.08f);
                            if (i == 0 || i == segs - 1)
                            {
                                glowMb.AddBox(b.DeckPoint(postU, off, 1.62f), new Vector3(0.42f, 0.52f, 0.42f), warmLantern);
                            }
                        }
                    }
                }

                // 桥头两端加铺 1.4 m 嵌入式青石衔接唇边（压入台地 0.06 m，确保零缝隙无台阶）
                for (int end = 0; end < 2; end++)
                {
                    float sign = end == 0 ? -1f : 1f;
                    float along = sign * (halfL + 0.55f);
                    Vector3 lipPos = b.AlongZ
                        ? new Vector3(b.Cx, b.BaseY - 0.14f, b.Cz + along)
                        : new Vector3(b.Cx + along, b.BaseY - 0.14f, b.Cz);
                    Vector3 lipSize = b.AlongZ
                        ? new Vector3(b.Width + 0.8f, 0.28f, 1.4f)
                        : new Vector3(1.4f, 0.28f, b.Width + 0.8f);
                    flagstoneMb.AddBox(lipPos, lipSize, deckCol * 0.96f);

                    // 桥头侧翼石墩台（扎入河岸 -2.0 m）
                    for (int side = -1; side <= 1; side += 2)
                    {
                        float wingOff = side * (halfW + 0.75f);
                        Vector3 wingPos = b.AlongZ
                            ? new Vector3(b.Cx + wingOff, b.BaseY - 1.15f, b.Cz + sign * halfL)
                            : new Vector3(b.Cx + sign * halfL, b.BaseY - 1.15f, b.Cz + wingOff);
                        stoneMb.AddBox(wingPos, new Vector3(1.8f, 2.5f, 1.8f), stoneCol);
                    }
                }

                // 桥侧碰撞体（服务相机弹簧臂与侧向阻挡，桥面中央彻底畅通）
                for (int side = -1; side <= 1; side += 2)
                {
                    float colOff = side * (halfW + b.RailWidth * 0.5f);
                    Vector3 colPos = b.AlongZ
                        ? new Vector3(b.Cx + colOff, b.BaseY + b.Rise * 0.5f + 0.6f, b.Cz)
                        : new Vector3(b.Cx, b.BaseY + b.Rise * 0.5f + 0.6f, b.Cz + colOff);
                    Vector3 colSize = b.AlongZ
                        ? new Vector3(b.RailWidth, 1.4f, b.Length)
                        : new Vector3(b.Length, 1.4f, b.RailWidth);
                    AddEnvironmentCollider(parent, colPos, colSize);
                }

                // 风雨廊桥立柱 + 双坡黛瓦屋顶（顶面严格契合 S-01 / C-03 轻功高度）
                if (b.Covered && (Route == null || b.Id != "P02"))
                {
                    float roofY = b.Id == "P02" ? 6.8f : 11.2f;
                    float eaveHalfL = b.Length * 0.44f;
                    for (int pi = 0; pi < 5; pi++)
                    {
                        float u = Lerp(0.12f, 0.88f, pi / 4f);
                        for (int side = -1; side <= 1; side += 2)
                        {
                            float off = side * (halfW - 0.1f);
                            float baseY = b.EvalDeckY(u);
                            float colH = roofY - 0.8f - baseY;
                            woodMb.AddBox(b.DeckPoint(u, off, colH * 0.5f), new Vector3(0.42f, colH, 0.42f), railWoodCol);
                        }
                    }
                    AddGableRoof(new Vector3(b.Cx, roofY - 0.85f, b.Cz), b.AlongZ ? b.Width + 1.8f : eaveHalfL * 2f, b.AlongZ ? eaveHalfL * 2f : b.Width + 1.8f, 1.35f, b.AlongZ, roofCol);
                    glowMb.AddBox(new Vector3(b.Cx, roofY - 1.5f, b.Cz - eaveHalfL * 0.7f), new Vector3(0.48f, 0.62f, 0.48f), new Color(1f, 0.45f, 0.18f));
                    glowMb.AddBox(new Vector3(b.Cx, roofY - 1.5f, b.Cz + eaveHalfL * 0.7f), new Vector3(0.48f, 0.62f, 0.48f), new Color(1f, 0.45f, 0.18f));
                }
            }
        }

        void BuildSluiceAndCorridorInChunk(float x0, float z0, float x1, float z1, Transform parent)
        {
            Color stoneCol = new(0.56f, 0.57f, 0.54f);
            Color woodCol = new(0.48f, 0.30f, 0.18f);
            Color roofCol = new(0.26f, 0.34f, 0.40f);
            Color warmCol = new(1.0f, 0.74f, 0.32f);

            // 1. P06 运河石闸 (720, 318)：双侧石闸墩 + 顶梁绞盘 + 半启木闸板 + 守闸亭（屋顶 +6.8 m，S-04 轻功落脚点）
            if (Route == null && InChunk(720f, 318f, x0, z0, x1, z1))
            {
                stoneMb.AddBox(new Vector3(710.5f, 2.2f, 318f), new Vector3(3.4f, 8.2f, 5.2f), stoneCol);
                stoneMb.AddBox(new Vector3(729.5f, 2.2f, 318f), new Vector3(3.4f, 8.2f, 5.2f), stoneCol);
                AddEnvironmentCollider(parent, new Vector3(710.5f, 2.2f, 318f), new Vector3(3.4f, 8.2f, 5.2f));
                AddEnvironmentCollider(parent, new Vector3(729.5f, 2.2f, 318f), new Vector3(3.4f, 8.2f, 5.2f));
                // 闸梁与绞车木板 + 守闸木立柱（消除悬浮亭顶）
                woodMb.AddBox(new Vector3(720f, 5.6f, 318f), new Vector3(19.0f, 0.9f, 1.4f), woodCol);
                woodMb.AddBox(new Vector3(720f, 2.4f, 318f), new Vector3(15.2f, 1.8f, 0.6f), woodCol * 0.85f);
                woodMb.AddBox(new Vector3(716.0f, 4.9f, 315.4f), new Vector3(0.42f, 2.4f, 0.42f), new Color(0.58f, 0.24f, 0.17f));
                woodMb.AddBox(new Vector3(724.0f, 4.9f, 315.4f), new Vector3(0.42f, 2.4f, 0.42f), new Color(0.58f, 0.24f, 0.17f));
                woodMb.AddBox(new Vector3(716.0f, 4.9f, 320.6f), new Vector3(0.42f, 2.4f, 0.42f), new Color(0.58f, 0.24f, 0.17f));
                woodMb.AddBox(new Vector3(724.0f, 4.9f, 320.6f), new Vector3(0.42f, 2.4f, 0.42f), new Color(0.58f, 0.24f, 0.17f));
                // 守闸亭黛瓦顶（对齐 S-04 轻功落脚台 topY = 6.8f）
                AddGableRoof(new Vector3(720f, 6.0f, 318f), 10.6f, 8.4f, 1.15f, false, roofCol);
                glowMb.AddBox(new Vector3(712.5f, 4.4f, 315.4f), new Vector3(0.45f, 0.60f, 0.45f), warmCol);
                glowMb.AddBox(new Vector3(727.5f, 4.4f, 315.4f), new Vector3(0.45f, 0.60f, 0.45f), warmCol);
            }

            // 2. 四块交界处 (766, 258) 清溪竹麓歇脚茶亭（屋顶 +7.4 m，S-03 轻功落脚点）
            if (InChunk(766f, 258f, x0, z0, x1, z1))
            {
                float gy = WorldM1KHeightField.SampleHeight(766f, 258f);
                flagstoneMb.AddBox(new Vector3(766f, gy + 0.15f, 258f), new Vector3(9.6f, 0.4f, 9.6f), new Color(0.76f, 0.74f, 0.68f));
                for (int sx = -1; sx <= 1; sx += 2)
                {
                    for (int sz = -1; sz <= 1; sz += 2)
                    {
                        float h = 6.75f - gy;
                        woodMb.AddBox(new Vector3(766f + sx * 3.2f, gy + h * 0.5f, 258f + sz * 3.2f), new Vector3(0.48f, h, 0.48f), new Color(0.58f, 0.24f, 0.17f));
                    }
                }
                // 檐口木枋横梁连柱，消除悬浮顶盖感
                woodMb.AddBox(new Vector3(766f, 6.52f, 258f - 3.2f), new Vector3(6.88f, 0.42f, 0.46f), new Color(0.48f, 0.20f, 0.14f));
                woodMb.AddBox(new Vector3(766f, 6.52f, 258f + 3.2f), new Vector3(6.88f, 0.42f, 0.46f), new Color(0.48f, 0.20f, 0.14f));
                woodMb.AddBox(new Vector3(766f - 3.2f, 6.52f, 258f), new Vector3(0.46f, 0.42f, 6.88f), new Color(0.48f, 0.20f, 0.14f));
                woodMb.AddBox(new Vector3(766f + 3.2f, 6.52f, 258f), new Vector3(0.46f, 0.42f, 6.88f), new Color(0.48f, 0.20f, 0.14f));
                AddGableRoof(new Vector3(766f, 6.58f, 258f), 10.6f, 10.6f, 1.25f, false, roofCol);
                glowMb.AddBox(new Vector3(766f, 5.2f, 254.6f), new Vector3(0.46f, 0.58f, 0.46f), warmCol);
            }

            // 3. SE 交界官道石灯笼与竹麓界石（每隔约 30 m 引导视廊至东门与渡口）
            Vector2[] lanternPosts =
            {
                new(672f, 348f), new(694f, 316f), new(748f, 282f),
                new(778f, 246f), new(812f, 212f), new(838f, 180f)
            };
            for (int i = 0; i < lanternPosts.Length; i++)
            {
                var pt = lanternPosts[i];
                if (!InChunk(pt.x, pt.y, x0, z0, x1, z1)) continue;
                float gy = WorldM1KHeightField.SampleHeight(pt.x, pt.y);
                stoneMb.AddBox(new Vector3(pt.x, gy + 1.1f, pt.y), new Vector3(0.46f, 2.2f, 0.46f), stoneCol);
                glowMb.AddBox(new Vector3(pt.x, gy + 2.4f, pt.y), new Vector3(0.38f, 0.46f, 0.38f), warmCol);
                stoneMb.AddBox(new Vector3(pt.x, gy + 2.75f, pt.y), new Vector3(0.72f, 0.22f, 0.72f), roofCol);
            }

            // 4. 东门外瓮城垛口轻功台（S-05: 655, 344, topY=11.5m）
            if (Route == null && InChunk(655f, 344f, x0, z0, x1, z1))
            {
                float gy = WorldM1KHeightField.SampleHeight(655f, 344f);
                float h = 11.5f - gy;
                stoneMb.AddBox(new Vector3(655f, gy + h * 0.5f, 344f), new Vector3(10f, h, 10f), stoneCol);
                flagstoneMb.AddBox(new Vector3(655f, 11.35f, 344f), new Vector3(10.2f, 0.3f, 10.2f), new Color(0.78f, 0.74f, 0.66f));
                AddEnvironmentCollider(parent, new Vector3(655f, gy + h * 0.5f, 344f), new Vector3(10f, h, 10f));
            }
        }

        void BuildZoneMassingInChunk(int col, int row, float x0, float z0, float x1, float z1, Transform parent)
        {
            Color wallCol = new(0.58f, 0.56f, 0.52f);
            Color roofTile = new(0.28f, 0.34f, 0.40f);
            Color warmWood = new(0.70f, 0.56f, 0.42f);

            // 东墙 X=655（在 Z=365 留 24m 东门洞，在 Z=405 留 22m 东水闸门！）
            AddWallSegmentIfInChunk(parent, 655f, 280f, 655f, 353f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(parent, 655f, 418f, 655f, 610f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            // 东水门拱顶跨河石梁（655, 405）
            if (InChunk(655f, 405f, x0, z0, x1, z1))
            {
                stoneMb.AddBox(new Vector3(655f, 9.2f, 405f), new Vector3(6.2f, 4.6f, 26f), wallCol * 0.94f);
                stoneMb.AddBox(new Vector3(655f, 3.0f, 392f), new Vector3(6.4f, 11.0f, 4.0f), wallCol);
                stoneMb.AddBox(new Vector3(655f, 3.0f, 418f), new Vector3(6.4f, 11.0f, 4.0f), wallCol);
            }

            // 西墙 / 南墙 / 北墙
            AddWallSegmentIfInChunk(parent, 312f, 280f, 312f, 423f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(parent, 312f, 447f, 312f, 610f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(parent, 312f, 280f, 472f, 280f, 5.5f, 10.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(parent, 498f, 280f, 655f, 280f, 5.5f, 10.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(parent, 312f, 610f, 456f, 610f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(parent, 484f, 610f, 655f, 610f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);

            // 主城街坊四面封闭建筑体块（石基 + 木墙 + 双坡黛瓦顶，避开官道与河道）
            if (Route == null && col is 1 or 2 && row is 1 or 2)
            {
                for (float bx = 335f; bx <= 630f; bx += 34f)
                {
                    for (float bz = 305f; bz <= 585f; bz += 34f)
                    {
                        if (!InChunk(bx, bz, x0, z0, x1, z1)) continue;
                        if (WorldM1KHeightField.RoadDistance(bx, bz) < 14f) continue;
                        if (WorldM1KHeightField.CanalSignedDistance(bx, bz) < 11f) continue;
                        if (Vector2.Distance(new Vector2(bx, bz), new Vector2(485f, 455f)) < 44f) continue;
                        if (Vector2.Distance(new Vector2(bx, bz), new Vector2(415f, 390f)) < 26f) continue;
                        float gy = WorldM1KHeightField.SampleHeight(bx, bz);
                        if (gy < 1.5f) continue;
                        int hash = ((int)bx * 73 + (int)bz * 37) & 3;
                        float bh = 7.0f + hash * 2.0f;
                        float bw = 14f + (hash % 2) * 4f;
                        float bd = 12f + ((hash + 1) % 2) * 4f;
                        stoneMb.AddBox(new Vector3(bx, gy + 0.6f, bz), new Vector3(bw + 0.8f, 1.2f, bd + 0.8f), wallCol);
                        woodMb.AddBox(new Vector3(bx, gy + bh * 0.5f, bz), new Vector3(bw, bh, bd), warmWood);
                        AddGableRoof(new Vector3(bx, gy + bh, bz), bw + 2.4f, bd + 2.4f, 1.9f, (hash & 1) == 0, roofTile);
                    }
                }
            }

            // ③ 东北红枫翠竹飞瀑谷：34m 双级叠瀑流动瀑布网格（Linchuan/Waterfall，layer 4）
            if (InChunk(795f, 480f, x0, z0, x1, z1))
            {
                waterfallMb.AddWaterfallQuad(new Vector3(818f, 53f, 488f), 14f, 20f);
                waterfallMb.AddWaterfallQuad(new Vector3(802f, 36f, 474f), 18f, 18f);
                waterMb.AddWaterQuad(785f, 28.4f, 465f, 32f, 28f, 0.5f, 0.5f, 0.5f, 0.5f);
            }
            // ① 清溪 28.5m 飞瀑流动网格
            if (InChunk(794f, 204f, x0, z0, x1, z1))
            {
                waterfallMb.AddWaterfallQuad(new Vector3(794f, 14.2f, 204f), 9.5f, 29f);
            }

            // ④ 西郊茶园梯田体块
            if (col == 0 && row is 1 or 2)
            {
                Color teaCol = new(0.38f, 0.62f, 0.30f);
                for (float tx = 45f; tx <= 225f; tx += 30f)
                {
                    for (float tz = 225f; tz <= 545f; tz += 22f)
                    {
                        if (!InChunk(tx, tz, x0, z0, x1, z1)) continue;
                        if (WorldM1KHeightField.RoadDistance(tx, tz) < 12f) continue;
                        float gy = WorldM1KHeightField.SampleHeight(tx, tz);
                        if (gy < 3f) continue;
                        woodMb.AddBox(new Vector3(tx, gy + 0.7f, tz), new Vector3(22f, 1.4f, 4.5f), teaCol);
                    }
                }
            }

            // ⑤ 北境断剑碑阵
            if (col is 1 or 2 && row == 3 && InChunk(385f, 785f, x0, z0, x1, z1))
            {
                Color bladeCol = new(0.46f, 0.48f, 0.52f);
                Color hiltCol = new(0.50f, 0.32f, 0.18f);
                for (int i = 0; i < 8; i++)
                {
                    float ang = i * PI * 0.25f;
                    float r = i == 0 ? 0f : 24f + (i % 2) * 8f;
                    float sx = 385f + Cos(ang) * r;
                    float sz = 785f + Sin(ang) * r;
                    float gy = WorldM1KHeightField.SampleHeight(sx, sz);
                    float h = i == 0 ? 22f : 11f + (i % 3) * 3f;
                    stoneMb.AddBox(new Vector3(sx, gy + h * 0.5f, sz), new Vector3(2.4f, h, 0.9f), bladeCol);
                    woodMb.AddBox(new Vector3(sx, gy + h - 2.6f, sz), new Vector3(6.5f, 1.1f, 1.3f), hiltCol);
                }
            }
        }

        void AddWallSegmentIfInChunk(Transform parent, float ax, float az, float bx, float bz, float thick, float height, Color col, float x0, float z0, float x1, float z1)
        {
            const int segs = 6;
            for (int i = 0; i < segs; i++)
            {
                float t0 = i / (float)segs;
                float t1 = (i + 1) / (float)segs;
                float mx = Lerp(ax, bx, (t0 + t1) * 0.5f);
                float mz = Lerp(az, bz, (t0 + t1) * 0.5f);
                if (!InChunk(mx, mz, x0, z0, x1, z1)) continue;
                float gy = WorldM1KHeightField.SampleHeight(mx, mz);
                float sx = Max(thick, Abs(bx - ax) / segs + 0.5f);
                float sz = Max(thick, Abs(bz - az) / segs + 0.5f);
                stoneMb.AddBox(new Vector3(mx, gy + height * 0.5f, mz), new Vector3(sx, height, sz), col);
                AddEnvironmentCollider(parent, new Vector3(mx, gy + height * 0.5f, mz), new Vector3(sx, height, sz));
            }
        }

        void BuildPoisInChunk(string code, float x0, float z0, float x1, float z1, Transform parent, List<Mesh> meshes)
        {
            Color roofCol = new(0.26f, 0.33f, 0.40f);
            Color vermilion = new(0.66f, 0.24f, 0.16f);
            Color stoneCol = new(0.62f, 0.62f, 0.58f);
            Color warmLantern = new(1.00f, 0.72f, 0.30f);

            foreach (var poi in WorldM1KData.Pois)
            {
                if (!InChunk(poi.X, poi.Z, x0, z0, x1, z1)) continue;
                float gy = Max(WorldM1KData.WaterLevel, WorldM1KHeightField.SampleHeight(poi.X, poi.Z));
                Color blockCol = WorldM1KData.SubZoneBlockColors[(int)poi.Zone];

                if (Route != null && poi.Zone is SubZoneId.QingxiFerry or SubZoneId.LinchuanCity)
                {
                    if (poi.Id == "P01") SpawnWupengBoat(code, parent, new Vector3(857.5f,.04f,126.2f), -12f, meshes);
                    if (poi.Id == "P07")
                        for (int side=-1; side<=1; side+=2)
                            AddEnvironmentCollider(parent,new Vector3(655,gy+5,365+side*10),new Vector3(6,10,3));
                    continue;
                }
                switch (poi.Id)
                {
                    case "P01": // 清溪渡口牌坊 + 木栈码头 + 3 艘乌篷船
                        woodMb.AddBox(new Vector3(poi.X - 6f, gy + 5f, poi.Z), new Vector3(1.5f, 10f, 1.5f), vermilion);
                        woodMb.AddBox(new Vector3(poi.X + 6f, gy + 5f, poi.Z), new Vector3(1.5f, 10f, 1.5f), vermilion);
                        woodMb.AddBox(new Vector3(poi.X, gy + 9.2f, poi.Z), new Vector3(14.5f, 1.0f, 1.6f), vermilion * 0.92f);
                        AddGableRoof(new Vector3(poi.X, gy + 9.8f, poi.Z), 16.8f, 3.8f, 1.4f, false, roofCol);
                        glowMb.AddBox(new Vector3(poi.X - 4.2f, gy + 6.4f, poi.Z), new Vector3(0.55f, 0.72f, 0.55f), warmLantern);
                        glowMb.AddBox(new Vector3(poi.X + 4.2f, gy + 6.4f, poi.Z), new Vector3(0.55f, 0.72f, 0.55f), warmLantern);
                        // 木栈码头向水面延伸
                        woodMb.AddBox(new Vector3(856f, 1.25f, 119.8f), new Vector3(22f, 0.48f, 5.2f), new Color(0.60f, 0.42f, 0.26f));
                        for (int p = 0; p < 5; p++)
                        {
                            float px = 847f + p * 4.5f;
                            woodMb.AddBox(new Vector3(px, -0.5f, 117.4f), new Vector3(0.35f, 3.8f, 0.35f), new Color(0.38f, 0.24f, 0.14f));
                            woodMb.AddBox(new Vector3(px, -0.5f, 122.2f), new Vector3(0.35f, 3.8f, 0.35f), new Color(0.38f, 0.24f, 0.14f));
                        }
                        // 3 艘独立乌篷船（注册动态轻晃）
                        SpawnWupengBoat(code, parent, new Vector3(850.5f, 0.04f, 125.0f), 18f, meshes);
                        SpawnWupengBoat(code, parent, new Vector3(857.5f, 0.04f, 126.2f), -12f, meshes);
                        SpawnWupengBoat(code, parent, new Vector3(862.8f, 0.04f, 124.5f), 32f, meshes);
                        break;

                    case "P02": // 廊桥主体由 BuildBridgesInChunk 统一生成
                    case "P06": // 东郊迎客石桥由 BuildBridgesInChunk 统一生成
                    case "P08": // 双拱石桥由 BuildBridgesInChunk 统一生成
                    case "P12": // 西门护城石桥由 BuildBridgesInChunk 统一生成
                        break;

                    case "P20": // 北关断桥险隘门楼（两侧石堡分立桥外，净宽 10.6 m 畅通桥面 + 上方木构飞檐箭楼）
                        stoneMb.AddBox(new Vector3(poi.X - 7.8f, 25.8f, poi.Z), new Vector3(4.6f, 12.2f, 7.6f), stoneCol * 0.90f);
                        stoneMb.AddBox(new Vector3(poi.X + 7.8f, 25.8f, poi.Z), new Vector3(4.6f, 12.2f, 7.6f), stoneCol * 0.90f);
                        stoneMb.AddBox(new Vector3(poi.X, 31.4f, poi.Z), new Vector3(20.6f, 2.2f, 8.2f), stoneCol);
                        woodMb.AddBox(new Vector3(poi.X, 34.4f, poi.Z), new Vector3(17.8f, 4.2f, 6.8f), new Color(0.46f, 0.22f, 0.16f));
                        AddGableRoof(new Vector3(poi.X, 36.2f, poi.Z), 22.0f, 10.0f, 2.1f, false, new Color(0.24f, 0.26f, 0.30f));
                        glowMb.AddBox(new Vector3(poi.X - 6.4f, 25.2f, poi.Z - 12.6f), new Vector3(0.75f, 0.90f, 0.75f), WorldM1KData.BeaconFireColor);
                        glowMb.AddBox(new Vector3(poi.X + 6.4f, 25.2f, poi.Z - 12.6f), new Vector3(0.75f, 0.90f, 0.75f), WorldM1KData.BeaconFireColor);
                        AddEnvironmentCollider(parent, new Vector3(poi.X - 7.8f, 25.8f, poi.Z), new Vector3(4.6f, 12.2f, 7.6f));
                        AddEnvironmentCollider(parent, new Vector3(poi.X + 7.8f, 25.8f, poi.Z), new Vector3(4.6f, 12.2f, 7.6f));
                        break;

                    case "P03": // 清溪醉月楼（二层木构 + 观溪露台 +7.94 m + 双坡瓦顶）
                        stoneMb.AddBox(new Vector3(poi.X, gy + 0.5f, poi.Z), new Vector3(18.5f, 1.0f, 13f), stoneCol);
                        woodMb.AddBox(new Vector3(poi.X, gy + 4.4f, poi.Z), new Vector3(16.5f, 7.6f, 11f), blockCol);
                        woodMb.AddBox(new Vector3(poi.X, 7.75f, poi.Z - 4.0f), new Vector3(12.2f, 0.42f, 6.2f), new Color(0.62f, 0.34f, 0.20f));
                        woodMb.AddBox(new Vector3(poi.X, gy + 9.2f, poi.Z), new Vector3(14.0f, 4.2f, 9.5f), new Color(0.66f, 0.34f, 0.22f));
                        AddGableRoof(new Vector3(poi.X, 12.6f, poi.Z), 19.0f, 13.6f, 2.2f, false, roofCol);
                        glowMb.AddBox(new Vector3(poi.X - 4.2f, gy + 3.2f, poi.Z - 5.8f), new Vector3(0.55f, 0.72f, 0.55f), warmLantern);
                        glowMb.AddBox(new Vector3(poi.X + 4.2f, gy + 3.2f, poi.Z - 5.8f), new Vector3(0.55f, 0.72f, 0.55f), warmLantern);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + 5.0f, poi.Z), new Vector3(16.5f, 10f, 11f));
                        break;

                    case "P07": // 临川东城门箭楼（通透 14 m 门洞 + 双层朱木黛瓦箭楼 +22 m）
                        stoneMb.AddBox(new Vector3(poi.X, gy + 5f, poi.Z - 11.5f), new Vector3(12f, 10.6f, 9.5f), stoneCol);
                        stoneMb.AddBox(new Vector3(poi.X, gy + 5f, poi.Z + 11.5f), new Vector3(12f, 10.6f, 9.5f), stoneCol);
                        stoneMb.AddBox(new Vector3(poi.X, gy + 11.6f, poi.Z), new Vector3(13.8f, 3.6f, 33f), stoneCol * 1.04f);
                        woodMb.AddBox(new Vector3(poi.X, gy + 16.2f, poi.Z), new Vector3(11.6f, 6.2f, 24f), vermilion);
                        AddGableRoof(new Vector3(poi.X, 20.6f, poi.Z), 16.4f, 29.0f, 2.4f, true, roofCol);
                        glowMb.AddBox(new Vector3(poi.X + 6.4f, gy + 7.2f, poi.Z - 6.0f), new Vector3(0.65f, 0.85f, 0.65f), warmLantern);
                        glowMb.AddBox(new Vector3(poi.X + 6.4f, gy + 7.2f, poi.Z + 6.0f), new Vector3(0.65f, 0.85f, 0.65f), warmLantern);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + 5f, poi.Z - 11.5f), new Vector3(12f, 10.6f, 9.5f));
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + 5f, poi.Z + 11.5f), new Vector3(12f, 10.6f, 9.5f));
                        break;

                    case "P09": // 四柱牌坊与演武广场
                        flagstoneMb.AddBox(new Vector3(poi.X, gy + 0.16f, poi.Z), new Vector3(46f, 0.36f, 46f), new Color(0.76f, 0.74f, 0.68f));
                        for (int s = -1; s <= 1; s += 2)
                            woodMb.AddBox(new Vector3(poi.X + s * 7.5f, gy + 6f, poi.Z), new Vector3(1.7f, 12f, 1.7f), vermilion);
                        AddGableRoof(new Vector3(poi.X, 15.2f, poi.Z), 20.4f, 4.8f, 1.4f, false, roofCol);
                        break;

                    case "P10": // 三层临水醉仙楼（+24 m）
                        stoneMb.AddBox(new Vector3(poi.X, gy + 0.8f, poi.Z), new Vector3(23f, 1.6f, 19f), stoneCol);
                        woodMb.AddBox(new Vector3(poi.X, gy + 4.5f, poi.Z), new Vector3(21f, 8f, 17f), blockCol);
                        woodMb.AddBox(new Vector3(poi.X, gy + 10.5f, poi.Z), new Vector3(18f, 6f, 14f), vermilion * 1.05f);
                        woodMb.AddBox(new Vector3(poi.X, gy + 16.5f, poi.Z), new Vector3(15f, 6f, 12f), blockCol);
                        AddGableRoof(new Vector3(poi.X, 22.8f, poi.Z), 20.5f, 17.5f, 2.5f, false, roofCol);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + 10f, poi.Z), new Vector3(20f, 20f, 16f));
                        break;

                    case "P16": // 崖顶青云主刹 + 七层望江古塔（+72m → +98m）
                        stoneMb.AddBox(new Vector3(poi.X, 72.5f, poi.Z), new Vector3(36f, 2.0f, 36f), stoneCol);
                        for (int tier = 0; tier < 7; tier++)
                        {
                            float w = 13.5f - tier * 1.25f;
                            float ty = 74.5f + tier * 3.1f;
                            woodMb.AddBox(new Vector3(poi.X, ty, poi.Z), new Vector3(w, 2.4f, w), new Color(0.76f, 0.66f, 0.50f));
                            roofMb.AddBox(new Vector3(poi.X, ty + 1.45f, poi.Z), new Vector3(w + 2.4f, 0.75f, w + 2.4f), roofCol);
                        }
                        glowMb.AddBox(new Vector3(poi.X, 96.4f, poi.Z), new Vector3(1.6f, 4.2f, 1.6f), WorldM1KData.QinggongGoldColor);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, 83f, poi.Z), new Vector3(12f, 22f, 12f));
                        break;

                    case "P22": // 黑风匪寨聚义厅与烽火台
                        woodMb.AddBox(new Vector3(poi.X - 16f, gy + 5f, poi.Z - 6f), new Vector3(20f, 10f, 14f), blockCol);
                        AddGableRoof(new Vector3(poi.X - 16f, gy + 10f, poi.Z - 6f), 23f, 17f, 2.0f, false, new Color(0.24f, 0.16f, 0.16f));
                        stoneMb.AddBox(new Vector3(poi.X, 79.5f, poi.Z), new Vector3(11f, 13f, 11f), new Color(0.32f, 0.30f, 0.32f));
                        glowMb.AddBox(new Vector3(poi.X, 88.0f, poi.Z), new Vector3(4.5f, 4.0f, 4.5f), WorldM1KData.BeaconFireColor);
                        woodMb.AddBox(new Vector3(poi.X - 14f, gy + 3.5f, poi.Z - 26f), new Vector3(38f, 7f, 2.4f), new Color(0.36f, 0.24f, 0.16f));
                        AddEnvironmentCollider(parent, new Vector3(poi.X, 79.5f, poi.Z), new Vector3(11f, 13f, 11f));
                        break;

                    default:
                        float h = Clamp(Max(6f, poi.TopY - gy), 6f, 14f);
                        float wDef = poi.Zone == SubZoneId.WestTeaPost ? 15f : 12f;
                        stoneMb.AddBox(new Vector3(poi.X, gy + 0.5f, poi.Z), new Vector3(wDef + 1f, 1.0f, wDef * 0.85f + 1f), stoneCol);
                        woodMb.AddBox(new Vector3(poi.X, gy + h * 0.5f, poi.Z), new Vector3(wDef, h, wDef * 0.85f), blockCol);
                        AddGableRoof(new Vector3(poi.X, gy + h, poi.Z), wDef + 2.2f, wDef * 0.85f + 2.2f, 1.8f, false, roofCol);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + h * 0.5f, poi.Z), new Vector3(wDef, h, wDef * 0.85f));
                        break;
                }
            }
        }

        void SpawnWupengBoat(string code, Transform parent, Vector3 pos, float yaw, List<Mesh> meshes)
        {
            var boatMb = new MeshAccumulator(256);
            boatMb.AddBox(new Vector3(0f, 0.18f, 0f), new Vector3(1.55f, 0.52f, 4.9f), new Color(0.46f, 0.28f, 0.16f));
            boatMb.AddBox(new Vector3(0f, 0.82f, 0f), new Vector3(1.42f, 0.86f, 2.4f), new Color(0.24f, 0.29f, 0.34f));
            boatMb.AddBox(new Vector3(0f, 0.88f, -1.95f), new Vector3(0.08f, 1.15f, 0.08f), new Color(0.38f, 0.22f, 0.14f));
            var mesh = boatMb.ToMesh("WupengBoat");
            meshes.Add(mesh);

            var go = new GameObject("HeroProp_WupengBoat");
            go.transform.SetParent(parent, false);
            go.transform.SetPositionAndRotation(pos, Quaternion.Euler(0f, yaw, 0f));
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = woodMat;

            var lamp = GameObject.CreatePrimitive(PrimitiveType.Cube);
            Object.Destroy(lamp.GetComponent<Collider>());
            lamp.transform.SetParent(go.transform, false);
            lamp.transform.localPosition = new Vector3(0f, 1.45f, -1.95f);
            lamp.transform.localScale = new Vector3(0.24f, 0.34f, 0.24f);
            lamp.GetComponent<MeshRenderer>().sharedMaterial = emissiveMat;

            onRegisterBoat?.Invoke(code, go.transform);
        }

        void BuildWaystationMarkersInChunk(float x0, float z0, float x1, float z1)
        {
            Color stoneCol = new(0.62f, 0.61f, 0.57f);
            Color woodCol = new(0.56f, 0.24f, 0.16f);
            Color roofCol = new(0.26f, 0.34f, 0.40f);
            Color lanternCol = new(1.00f, 0.76f, 0.32f);

            var list = WorldM1KExploration.Waystations;
            for (int i = 0; i < list.Length; i++)
            {
                var ws = list[i];
                if (Route != null && i < 2) continue;
                // 驿站界碑与挑灯设于传送落点右侧 4.8 m 路缘，避免挡路
                float mx = ws.X + 4.8f;
                float mz = ws.Z;
                if (!InChunk(mx, mz, x0, z0, x1, z1)) continue;
                float gy = Max(WorldM1KData.WaterLevel, WorldM1KHeightField.SampleHeight(mx, mz));
                stoneMb.AddBox(new Vector3(mx, gy + 0.35f, mz), new Vector3(1.5f, 0.7f, 1.5f), stoneCol);
                stoneMb.AddBox(new Vector3(mx, gy + 1.8f, mz), new Vector3(0.76f, 2.4f, 0.36f), stoneCol * 1.08f);
                woodMb.AddBox(new Vector3(mx, gy + 3.15f, mz), new Vector3(0.26f, 1.5f, 0.26f), woodCol);
                AddGableRoof(new Vector3(mx, gy + 3.0f, mz), 1.6f, 1.2f, 0.55f, false, roofCol);
                glowMb.AddBox(new Vector3(mx - 0.55f, gy + 2.75f, mz), new Vector3(0.32f, 0.44f, 0.32f), lanternCol);
            }
        }

        void BuildQinggongPadsInChunk(float x0, float z0, float x1, float z1)
        {
            // 用克制古风金边石台标识轻功落脚点，既直观指引立体跳跃又融入 80% 真实古风 PBR
            Color stoneCol = new(0.56f, 0.56f, 0.52f);
            Color trimGold = new(0.92f, 0.68f, 0.26f);

            foreach (var pad in WorldM1KData.QinggongPads)
            {
                if (!InChunk(pad.X, pad.Z, x0, z0, x1, z1)) continue;
                // S-01..S-05 已有真实屋顶/露台承托，不再叠冗余柱块
                if (pad.RouteTag == "S" || Route != null && (pad.RouteTag == "C" || pad.Z < 260)) continue;
                float gy = WorldM1KHeightField.SampleHeight(pad.X, pad.Z);
                float supportH = Max(1.0f, pad.TopY - gy - 0.5f);
                if (supportH > 1.3f)
                    stoneMb.AddBox(new Vector3(pad.X, gy + supportH * 0.5f, pad.Z), new Vector3(pad.Width * 0.44f, supportH, pad.Depth * 0.44f), stoneCol * 0.90f);
                flagstoneMb.AddBox(new Vector3(pad.X, pad.TopY - 0.30f, pad.Z), new Vector3(pad.Width, 0.56f, pad.Depth), stoneCol * 1.15f);
                // 仅保留 0.35m 纤细金边饰条提示可轻功落脚
                glowMb.AddBox(new Vector3(pad.X, pad.TopY - 0.04f, pad.Z + pad.Depth * 0.5f - 0.18f), new Vector3(pad.Width, 0.12f, 0.36f), trimGold);
                glowMb.AddBox(new Vector3(pad.X, pad.TopY - 0.04f, pad.Z - pad.Depth * 0.5f + 0.18f), new Vector3(pad.Width, 0.12f, 0.36f), trimGold);
            }
        }

        void AddGableRoof(Vector3 baseCenter, float sizeX, float sizeZ, float peakH, bool ridgeAlongZ, Color col)
        {
            // 双坡起翘屋顶轮廓（两层收分檐面 + 脊瓦，比平盒子显著提升古风建筑剪影）
            roofMb.AddBox(baseCenter + Vector3.up * (peakH * 0.22f), new Vector3(sizeX, peakH * 0.44f, sizeZ), col);
            float s2x = ridgeAlongZ ? sizeX * 0.64f : sizeX * 0.96f;
            float s2z = ridgeAlongZ ? sizeZ * 0.96f : sizeZ * 0.64f;
            roofMb.AddBox(baseCenter + Vector3.up * (peakH * 0.62f), new Vector3(s2x, peakH * 0.40f, s2z), col * 1.08f);
            float rx = ridgeAlongZ ? 0.55f : sizeX * 1.02f;
            float rz = ridgeAlongZ ? sizeZ * 1.02f : 0.55f;
            roofMb.AddBox(baseCenter + Vector3.up * (peakH * 0.92f), new Vector3(rx, peakH * 0.28f, rz), col * 1.20f);
        }

        Matrix4x4[][] ScatterFoliageInChunk(int col, int row, float x0, float z0, float x1, float z1)
        {
            var buckets = new List<Matrix4x4>[WorldM1KFoliageRenderer.TypeCount];
            for (int t = 0; t < buckets.Length; t++) buckets[t] = new List<Matrix4x4>(64);

            var rng = new System.Random(col * 7919 + row * 104729 + 37);
            float Rand(float lo, float hi) => Lerp(lo, hi, (float)rng.NextDouble());

            // 1. 翠竹与红枫（覆盖东南清溪、竹麓引道、东郊河谷与红枫竹谷）
            int treeAttempts = (col is 2 or 3 && row is 0 or 1 or 2) ? 260 : 80;
            for (int i = 0; i < treeAttempts; i++)
            {
                float x = Rand(x0 + 4f, x1 - 4f);
                float z = Rand(z0 + 4f, z1 - 4f);
                // 避开城墙内密街区、官道、水域与桥梁
                if (x > 316f && x < 650f && z > 286f && z < 604f) continue;
                if (WorldM1KHeightField.RoadDistance(x, z) < 9.5f) continue;
                float sd = WorldM1KHeightField.CanalSignedDistance(x, z);
                if (sd < 3.2f) continue;
                if (WorldM1KHeightField.TrySampleBridge(x, z, out _, out _, out _)) continue;
                float y = WorldM1KHeightField.SampleHeight(x, z);
                if (y < 1.2f || y > 72f) continue;
                if (WorldM1KHeightField.SampleSlopeDeg(x, z) > 40f) continue;
                // 避开竹麓茶亭、醉月楼、渡口广场
                if (Vector2.Distance(new Vector2(x, z), new Vector2(766f, 258f)) < 9f) continue;
                if (Vector2.Distance(new Vector2(x, z), new Vector2(845f, 118f)) < 14f) continue;
                if (Vector2.Distance(new Vector2(x, z), new Vector2(848f, 162f)) < 13f) continue;

                var zone = WorldM1KHeightField.SampleSubZone(x, z);
                if (Route != null && x > 660 && x < 896 && z > 94 && z < 375) continue;
                int type;
                if (zone == SubZoneId.MapleBambooValley && y > 24f && rng.Next(3) == 0)
                    type = WorldM1KFoliageRenderer.TypeMaple;
                else if (zone is SubZoneId.QingxiFerry or SubZoneId.MapleBambooValley)
                    type = WorldM1KFoliageRenderer.TypeBamboo;
                else if (zone == SubZoneId.WestTeaPost)
                    type = rng.Next(4) == 0 ? WorldM1KFoliageRenderer.TypeMaple : WorldM1KFoliageRenderer.TypeBamboo;
                else if (sd < 12f)
                    type = WorldM1KFoliageRenderer.TypeWillow;
                else
                    continue;

                float sc = Rand(0.82f, 1.28f);
                buckets[type].Add(Matrix4x4.TRS(new Vector3(x, y - 0.15f, z), Quaternion.Euler(0f, Rand(0f, 360f), 0f), new Vector3(sc, sc * Rand(0.92f, 1.16f), sc)));
            }

            // 2. 沿河岸垂柳与水畔芦苇（强化 SE 交界运河/清溪生态柔化）
            for (int i = 0; i < 220; i++)
            {
                float x = Rand(x0 + 3f, x1 - 3f);
                float z = Rand(z0 + 3f, z1 - 3f);
                float sd = WorldM1KHeightField.CanalSignedDistance(x, z);
                if (sd < -0.3f || sd > 6.5f) continue;
                if (WorldM1KHeightField.RoadDistance(x, z) < 7.0f) continue;
                if (WorldM1KHeightField.TrySampleBridge(x, z, out _, out _, out _)) continue;
                float y = WorldM1KHeightField.SampleHeight(x, z);
                if (y < -0.1f || y > 4.2f) continue;

                if (sd < 2.4f && y < 1.8f)
                {
                    float sc = Rand(0.85f, 1.35f);
                    buckets[WorldM1KFoliageRenderer.TypeReed].Add(Matrix4x4.TRS(new Vector3(x, y - 0.08f, z), Quaternion.Euler(0f, Rand(0f, 360f), 0f), Vector3.one * sc));
                }
                else if (sd > 2.2f && rng.Next(4) == 0 && (x < 645f || x > 668f))
                {
                    float sc = Rand(0.88f, 1.22f);
                    buckets[WorldM1KFoliageRenderer.TypeWillow].Add(Matrix4x4.TRS(new Vector3(x, y - 0.15f, z), Quaternion.Euler(0f, Rand(0f, 360f), 0f), Vector3.one * sc));
                }
            }

            var result = new Matrix4x4[buckets.Length][];
            for (int t = 0; t < buckets.Length; t++)
                result[t] = buckets[t].Count > 0 ? buckets[t].ToArray() : null;
            return result;
        }

        static void AddEnvironmentCollider(Transform parent, Vector3 center, Vector3 size)
        {
            var go = new GameObject("EnvCol") { layer = FollowCamera.EnvironmentLayer };
            go.transform.SetParent(parent, false);
            go.transform.position = center;
            go.AddComponent<BoxCollider>().size = size;
        }

        sealed class MeshAccumulator
        {
            readonly List<Vector3> verts;
            readonly List<Vector3> norms;
            readonly List<Vector2> uvs;
            readonly List<Color> cols;
            readonly List<int> tris;

            public bool HasGeometry => verts.Count > 0;

            public MeshAccumulator(int cap = 1024)
            {
                verts = new List<Vector3>(cap);
                norms = new List<Vector3>(cap);
                uvs = new List<Vector2>(cap);
                cols = new List<Color>(cap);
                tris = new List<int>(cap * 2);
            }

            public void Clear()
            {
                verts.Clear();
                norms.Clear();
                uvs.Clear();
                cols.Clear();
                tris.Clear();
            }

            public void AddWaterQuad(float cx, float y, float cz, float w, float d, float u00, float u01, float u11, float u10)
            {
                int b = verts.Count;
                float hw = w * 0.5f, hd = d * 0.5f;
                verts.Add(new Vector3(cx - hw, y, cz - hd));
                verts.Add(new Vector3(cx - hw, y, cz + hd));
                verts.Add(new Vector3(cx + hw, y, cz + hd));
                verts.Add(new Vector3(cx + hw, y, cz - hd));
                norms.Add(Vector3.up); norms.Add(Vector3.up); norms.Add(Vector3.up); norms.Add(Vector3.up);
                uvs.Add(new Vector2(u00, 0f)); uvs.Add(new Vector2(u01, 1f)); uvs.Add(new Vector2(u11, 1f)); uvs.Add(new Vector2(u10, 0f));
                cols.Add(Color.white); cols.Add(Color.white); cols.Add(Color.white); cols.Add(Color.white);
                tris.Add(b); tris.Add(b + 1); tris.Add(b + 2);
                tris.Add(b); tris.Add(b + 2); tris.Add(b + 3);
            }

            public void AddWaterfallQuad(Vector3 center, float width, float height)
            {
                int b = verts.Count;
                float hw = width * 0.5f, hh = height * 0.5f;
                verts.Add(center + new Vector3(-hw, -hh, 0f));
                verts.Add(center + new Vector3(-hw, hh, 0f));
                verts.Add(center + new Vector3(hw, hh, 0f));
                verts.Add(center + new Vector3(hw, -hh, 0f));
                for (int i = 0; i < 4; i++) { norms.Add(Vector3.back); cols.Add(Color.white); }
                uvs.Add(new Vector2(0f, 1f)); uvs.Add(new Vector2(0f, 0f)); uvs.Add(new Vector2(1f, 0f)); uvs.Add(new Vector2(1f, 1f));
                tris.Add(b); tris.Add(b + 1); tris.Add(b + 2);
                tris.Add(b); tris.Add(b + 2); tris.Add(b + 3);
            }

            public void AddOrientedBox(Vector3 center, Vector3 size, float yawDeg, Color col)
            {
                Quaternion rot = Quaternion.Euler(0f, yawDeg, 0f);
                Vector3 h = size * 0.5f;
                AddFaceRot(center, rot, new Vector3(-h.x, h.y, -h.z), new Vector3(-h.x, h.y, h.z), new Vector3(h.x, h.y, h.z), new Vector3(h.x, h.y, -h.z), Vector3.up, col);
                AddFaceRot(center, rot, new Vector3(-h.x, -h.y, h.z), new Vector3(-h.x, -h.y, -h.z), new Vector3(h.x, -h.y, -h.z), new Vector3(h.x, -h.y, h.z), Vector3.down, col * 0.72f);
                AddFaceRot(center, rot, new Vector3(-h.x, -h.y, -h.z), new Vector3(-h.x, h.y, -h.z), new Vector3(h.x, h.y, -h.z), new Vector3(h.x, -h.y, -h.z), Vector3.back, col * 0.90f);
                AddFaceRot(center, rot, new Vector3(h.x, -h.y, h.z), new Vector3(h.x, h.y, h.z), new Vector3(-h.x, h.y, h.z), new Vector3(-h.x, -h.y, h.z), Vector3.forward, col * 0.94f);
                AddFaceRot(center, rot, new Vector3(-h.x, -h.y, h.z), new Vector3(-h.x, h.y, h.z), new Vector3(-h.x, h.y, -h.z), new Vector3(-h.x, -h.y, -h.z), Vector3.left, col * 0.84f);
                AddFaceRot(center, rot, new Vector3(h.x, -h.y, -h.z), new Vector3(h.x, h.y, -h.z), new Vector3(h.x, h.y, h.z), new Vector3(h.x, -h.y, h.z), Vector3.right, col * 0.88f);
            }

            public void AddBox(Vector3 center, Vector3 size, Color col)
            {
                Vector3 h = size * 0.5f;
                AddFace(center, new Vector3(-h.x, h.y, -h.z), new Vector3(-h.x, h.y, h.z), new Vector3(h.x, h.y, h.z), new Vector3(h.x, h.y, -h.z), Vector3.up, col);
                AddFace(center, new Vector3(-h.x, -h.y, h.z), new Vector3(-h.x, -h.y, -h.z), new Vector3(h.x, -h.y, -h.z), new Vector3(h.x, -h.y, h.z), Vector3.down, col * 0.72f);
                AddFace(center, new Vector3(-h.x, -h.y, -h.z), new Vector3(-h.x, h.y, -h.z), new Vector3(h.x, h.y, -h.z), new Vector3(h.x, -h.y, -h.z), Vector3.back, col * 0.90f);
                AddFace(center, new Vector3(h.x, -h.y, h.z), new Vector3(h.x, h.y, h.z), new Vector3(-h.x, h.y, h.z), new Vector3(-h.x, -h.y, h.z), Vector3.forward, col * 0.94f);
                AddFace(center, new Vector3(-h.x, -h.y, h.z), new Vector3(-h.x, h.y, h.z), new Vector3(-h.x, h.y, -h.z), new Vector3(-h.x, -h.y, -h.z), Vector3.left, col * 0.84f);
                AddFace(center, new Vector3(h.x, -h.y, -h.z), new Vector3(h.x, h.y, -h.z), new Vector3(h.x, h.y, h.z), new Vector3(h.x, -h.y, h.z), Vector3.right, col * 0.88f);
            }

            void AddFaceRot(Vector3 c, Quaternion rot, Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 n, Color col)
            {
                col.a = 1f;
                int b = verts.Count;
                verts.Add(c + rot * p0); verts.Add(c + rot * p1); verts.Add(c + rot * p2); verts.Add(c + rot * p3);
                Vector3 rn = rot * n;
                for (int i = 0; i < 4; i++) { norms.Add(rn); uvs.Add(Vector2.zero); cols.Add(col); }
                tris.Add(b); tris.Add(b + 1); tris.Add(b + 2);
                tris.Add(b); tris.Add(b + 2); tris.Add(b + 3);
            }

            void AddFace(Vector3 c, Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 n, Color col)
            {
                col.a = 1f;
                int b = verts.Count;
                verts.Add(c + p0); verts.Add(c + p1); verts.Add(c + p2); verts.Add(c + p3);
                for (int i = 0; i < 4; i++) { norms.Add(n); uvs.Add(Vector2.zero); cols.Add(col); }
                tris.Add(b); tris.Add(b + 1); tris.Add(b + 2);
                tris.Add(b); tris.Add(b + 2); tris.Add(b + 3);
            }

            public Mesh ToMesh(string name)
            {
                var m = new Mesh { name = name };
                if (verts.Count > 65000) m.indexFormat = IndexFormat.UInt32;
                m.SetVertices(verts);
                m.SetNormals(norms);
                m.SetUVs(0, uvs);
                m.SetColors(cols);
                m.SetTriangles(tris, 0);
                m.RecalculateBounds();
                return m;
            }
        }
    }
}
