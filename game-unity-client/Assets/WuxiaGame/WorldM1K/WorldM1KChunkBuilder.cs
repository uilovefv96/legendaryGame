using System.Collections.Generic;
using EngineCore;
using UnityEngine;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// 单个 250 × 250 m 灰盒分块构建与成对资源回收器（0 外部大文件，卸载严格销毁全部临时 Mesh）。
    /// </summary>
    public sealed class WorldM1KChunkBuilder
    {
        const int TerrainGrid = 64; // 65×65 顶点 = 3.90625 m/格，邻块边界完全共用精确坐标与法线

        readonly Material opaqueMat;
        readonly Material waterMat;
        readonly Material emissiveMat;
        readonly Dictionary<string, List<Mesh>> ownedMeshes = new(16);

        public int LiveMeshCount { get; private set; }

        public WorldM1KChunkBuilder(Material greyboxOpaque, Material greyboxWater, Material greyboxEmissive)
        {
            opaqueMat = greyboxOpaque;
            waterMat = greyboxWater;
            emissiveMat = greyboxEmissive;
        }

        public GameObject BuildChunk(int col, int row, Transform parent)
        {
            string code = WorldM1KData.ChunkCode(col, row);
            var root = new GameObject($"Chunk_{code}");
            root.transform.SetParent(parent, false);
            var meshes = new List<Mesh>(4);
            ownedMeshes[code] = meshes;

            float x0 = col * WorldM1KData.ChunkSize;
            float z0 = row * WorldM1KData.ChunkSize;
            float x1 = x0 + WorldM1KData.ChunkSize;
            float z1 = z0 + WorldM1KData.ChunkSize;

            // 1. 连续无裂缝地形网格
            var terrainMesh = BuildTerrainMesh(code, x0, z0);
            meshes.Add(terrainMesh);
            var terrainGo = new GameObject("Terrain");
            terrainGo.transform.SetParent(root.transform, false);
            terrainGo.AddComponent<MeshFilter>().sharedMesh = terrainMesh;
            var terrainMr = terrainGo.AddComponent<MeshRenderer>();
            terrainMr.sharedMaterial = opaqueMat;
            terrainMr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On;
            terrainMr.receiveShadows = true;

            // 2. 合并本块全部灰盒建筑、POI 标牌柱、桥面、轻功橙金落脚台与地标体块为单 DrawCall 网格
            var mb = new MeshAccumulator();
            var glowMb = new MeshAccumulator();
            var waterMb = new MeshAccumulator();

            BuildWaterInChunk(waterMb, x0, z0, x1, z1);
            BuildBridgesInChunk(mb, x0, z0, x1, z1);
            BuildZoneMassingInChunk(mb, glowMb, waterMb, col, row, x0, z0, x1, z1, root.transform);
            BuildPoisInChunk(mb, glowMb, x0, z0, x1, z1, root.transform);
            BuildQinggongPadsInChunk(mb, glowMb, x0, z0, x1, z1);

            if (mb.HasGeometry)
            {
                var massMesh = mb.ToMesh($"Mass_{code}");
                meshes.Add(massMesh);
                var massGo = new GameObject("GreyboxMassing");
                massGo.transform.SetParent(root.transform, false);
                massGo.AddComponent<MeshFilter>().sharedMesh = massMesh;
                massGo.AddComponent<MeshRenderer>().sharedMaterial = opaqueMat;
            }
            if (glowMb.HasGeometry)
            {
                var glowMesh = glowMb.ToMesh($"Highlights_{code}");
                meshes.Add(glowMesh);
                var glowGo = new GameObject("GreyboxHighlights");
                glowGo.transform.SetParent(root.transform, false);
                glowGo.AddComponent<MeshFilter>().sharedMesh = glowMesh;
                var mr = glowGo.AddComponent<MeshRenderer>();
                mr.sharedMaterial = emissiveMat;
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            }
            if (waterMb.HasGeometry)
            {
                var waterMesh = waterMb.ToMesh($"Water_{code}");
                meshes.Add(waterMesh);
                var waterGo = new GameObject("WaterSurface");
                waterGo.transform.SetParent(root.transform, false);
                waterGo.AddComponent<MeshFilter>().sharedMesh = waterMesh;
                var mr = waterGo.AddComponent<MeshRenderer>();
                mr.sharedMaterial = waterMat;
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            }

            LiveMeshCount += meshes.Count;
            return root;
        }

        public void ReleaseChunk(string code)
        {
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
            foreach (var pair in ownedMeshes)
            {
                var list = pair.Value;
                for (int i = 0; i < list.Count; i++)
                    if (list[i]) Object.Destroy(list[i]);
            }
            ownedMeshes.Clear();
            LiveMeshCount = 0;
        }

        static Mesh BuildTerrainMesh(string code, float x0, float z0)
        {
            // 一次采样 67×67 高程缓存（含外扩 1 圈共边缓冲），相比逐点 5 次采样提速 ~5×，且保持相邻分块接缝与法线 100% 数学一致。
            int n = TerrainGrid + 1;
            int padN = n + 2;
            float step = WorldM1KData.ChunkSize / TerrainGrid;
            var gridH = new float[padN * padN];
            for (int iz = 0; iz < padN; iz++)
            {
                float wz = z0 + (iz - 1) * step;
                for (int ix = 0; ix < padN; ix++)
                {
                    float wx = x0 + (ix - 1) * step;
                    gridH[iz * padN + ix] = WorldM1KHeightField.SampleHeight(wx, wz);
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
                    colors[idx] = WorldM1KHeightField.SampleTerrainColor(wx, wz, wy, slope);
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
            mesh.vertices = verts;
            mesh.normals = norms;
            mesh.colors = colors;
            mesh.triangles = tris;
            mesh.RecalculateBounds();
            return mesh;
        }

        static bool InChunk(float x, float z, float x0, float z0, float x1, float z1) =>
            x >= x0 && x < x1 && z >= z0 && z < z1;

        static void BuildWaterInChunk(MeshAccumulator waterMb, float x0, float z0, float x1, float z1)
        {
            const int cells = 16;
            float step = WorldM1KData.ChunkSize / cells;
            for (int iz = 0; iz < cells; iz++)
            {
                for (int ix = 0; ix < cells; ix++)
                {
                    float cx = x0 + (ix + 0.5f) * step;
                    float cz = z0 + (iz + 0.5f) * step;
                    float hMin = Min(
                        Min(WorldM1KHeightField.SampleHeight(cx - step * 0.5f, cz - step * 0.5f),
                            WorldM1KHeightField.SampleHeight(cx + step * 0.5f, cz - step * 0.5f)),
                        Min(WorldM1KHeightField.SampleHeight(cx - step * 0.5f, cz + step * 0.5f),
                            WorldM1KHeightField.SampleHeight(cx + step * 0.5f, cz + step * 0.5f)));
                    if (hMin < 0.35f)
                        waterMb.AddQuadY(cx, WorldM1KData.WaterLevel, cz, step + 0.08f, step + 0.08f, WorldM1KData.WaterColor);
                }
            }
        }

        static void BuildBridgesInChunk(MeshAccumulator mb, float x0, float z0, float x1, float z1)
        {
            var bridges = new[]
            {
                (cx: 836f, cz: 134f, w: 9.5f, l: 32f, y: 2.4f, rise: 1.3f, alongZ: true, covered: true),
                (cx: 720f, cz: 295f, w: 11f, l: 34f, y: 2.6f, rise: 1.4f, alongZ: true, covered: false),
                (cx: 555f, cz: 345f, w: 11f, l: 32f, y: 2.8f, rise: 1.6f, alongZ: true, covered: false),
                (cx: 485f, cz: 342f, w: 9.5f, l: 32f, y: 2.8f, rise: 1.3f, alongZ: true, covered: true),
                (cx: 295f, cz: 435f, w: 24f, l: 11f, y: 3.2f, rise: 1.2f, alongZ: false, covered: false),
                (cx: 465f, cz: 655f, w: 11f, l: 24f, y: 23.5f, rise: 1.2f, alongZ: true, covered: false)
            };

            Color deckCol = new(0.82f, 0.75f, 0.62f);
            Color railCol = new(0.62f, 0.25f, 0.16f);
            Color roofCol = new(0.28f, 0.36f, 0.42f);

            foreach (var b in bridges)
            {
                if (!InChunk(b.cx, b.cz, x0, z0, x1, z1)) continue;
                const int segs = 10;
                for (int i = 0; i < segs; i++)
                {
                    float t = (i + 0.5f) / segs;
                    float y = b.y + b.rise * Sin(PI * t);
                    if (b.alongZ)
                    {
                        float segL = b.l / segs + 0.15f;
                        float sz = b.cz + (t - 0.5f) * b.l;
                        mb.AddBox(new Vector3(b.cx, y - 0.45f, sz), new Vector3(b.w, 0.9f, segL), deckCol);
                        mb.AddBox(new Vector3(b.cx - b.w * 0.46f, y + 0.55f, sz), new Vector3(0.45f, 1.1f, segL), railCol);
                        mb.AddBox(new Vector3(b.cx + b.w * 0.46f, y + 0.55f, sz), new Vector3(0.45f, 1.1f, segL), railCol);
                    }
                    else
                    {
                        float segW = b.w / segs + 0.15f;
                        float sx = b.cx + (t - 0.5f) * b.w;
                        mb.AddBox(new Vector3(sx, y - 0.45f, b.cz), new Vector3(segW, 0.9f, b.l), deckCol);
                        mb.AddBox(new Vector3(sx, y + 0.55f, b.cz - b.l * 0.46f), new Vector3(segW, 1.1f, 0.45f), railCol);
                        mb.AddBox(new Vector3(sx, y + 0.55f, b.cz + b.l * 0.46f), new Vector3(segW, 1.1f, 0.45f), railCol);
                    }
                }
                if (b.covered)
                {
                    mb.AddBox(new Vector3(b.cx, b.y + b.rise + 3.6f, b.cz), new Vector3(b.w + 1.2f, 1.2f, b.l * 0.85f), roofCol);
                }
            }
        }

        static void AddEnvironmentCollider(Transform parent, Vector3 center, Vector3 size)
        {
            var go = new GameObject("EnvCol") { layer = FollowCamera.EnvironmentLayer };
            go.transform.SetParent(parent, false);
            go.transform.position = center;
            go.AddComponent<BoxCollider>().size = size;
        }

        static void BuildZoneMassingInChunk(MeshAccumulator mb, MeshAccumulator glowMb, MeshAccumulator waterMb, int col, int row, float x0, float z0, float x1, float z1, Transform parent)
        {
            // ② 临川主城城墙（东西南北四面城郭框界，留出东门/西门/北关通行口）
            Color wallCol = new(0.55f, 0.51f, 0.45f);
            Color roofTile = new(0.28f, 0.34f, 0.40f);
            Color warmWood = new(0.68f, 0.54f, 0.38f);

            // 东墙 X=655, Z∈[280,610]（在 Z=365 留 24m 东城门洞）
            AddWallSegmentIfInChunk(mb, parent, 655f, 280f, 655f, 353f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(mb, parent, 655f, 377f, 655f, 610f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            // 西墙 X=312, Z∈[280,610]（在 Z=435 留 24m 西门洞）
            AddWallSegmentIfInChunk(mb, parent, 312f, 280f, 312f, 423f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(mb, parent, 312f, 447f, 312f, 610f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            // 南墙 Z=280, X∈[312,655]（在 X=485 留南门）
            AddWallSegmentIfInChunk(mb, parent, 312f, 280f, 472f, 280f, 5.5f, 10.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(mb, parent, 498f, 280f, 655f, 280f, 5.5f, 10.5f, wallCol, x0, z0, x1, z1);
            // 北墙 Z=610, X∈[312,655]（在 X=470 留北关口）
            AddWallSegmentIfInChunk(mb, parent, 312f, 610f, 456f, 610f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);
            AddWallSegmentIfInChunk(mb, parent, 484f, 610f, 655f, 610f, 5.5f, 11.5f, wallCol, x0, z0, x1, z1);

            // 主城街坊建筑体块（按网格有序排列，避开主官道、运河与广场中心）
            if (col is 1 or 2 && row is 1 or 2)
            {
                for (float bx = 335f; bx <= 630f; bx += 34f)
                {
                    for (float bz = 305f; bz <= 585f; bz += 34f)
                    {
                        if (!InChunk(bx, bz, x0, z0, x1, z1)) continue;
                        if (WorldM1KHeightField.RoadDistance(bx, bz) < 15f) continue;
                        if (WorldM1KHeightField.CanalSignedDistance(bx, bz) < 12f) continue;
                        if (Vector2.Distance(new Vector2(bx, bz), new Vector2(485f, 455f)) < 44f) continue; // 演武广场留空
                        if (Vector2.Distance(new Vector2(bx, bz), new Vector2(415f, 390f)) < 26f) continue; // 醉仙楼留空
                        float gy = WorldM1KHeightField.SampleHeight(bx, bz);
                        if (gy < 1.5f) continue;
                        int hash = ((int)bx * 73 + (int)bz * 37) & 3;
                        float bh = 7.2f + hash * 2.1f;
                        float bw = 14f + (hash % 2) * 4f;
                        float bd = 12f + ((hash + 1) % 2) * 4f;
                        mb.AddBox(new Vector3(bx, gy + bh * 0.5f, bz), new Vector3(bw, bh, bd), warmWood);
                        mb.AddBox(new Vector3(bx, gy + bh + 1.1f, bz), new Vector3(bw + 2.2f, 2.2f, bd + 2.2f), roofTile);
                    }
                }
            }

            // ③ 东北红枫翠竹飞瀑谷：34m 双级叠瀑白带 + 翠竹红枫林体块
            if (InChunk(795f, 480f, x0, z0, x1, z1))
            {
                // 上级飞瀑 (+62m → +44m) 与下级叠瀑 (+44m → +28m)，醒目高光白带
                glowMb.AddBox(new Vector3(818f, 53f, 488f), new Vector3(14f, 20f, 3.5f), WorldM1KData.WaterfallColor);
                glowMb.AddBox(new Vector3(802f, 36f, 474f), new Vector3(18f, 18f, 3.5f), WorldM1KData.WaterfallColor);
                waterMb.AddQuadY(785f, 28.4f, 465f, 32f, 28f, new Color(0.24f, 0.72f, 0.78f));
            }
            // ① 清溪 28.5m 飞瀑白带（对齐 S 级清溪 (-46,+184) → (794, 198)）
            if (InChunk(794f, 204f, x0, z0, x1, z1))
            {
                glowMb.AddBox(new Vector3(794f, 14.5f, 205f), new Vector3(10f, 29f, 2.8f), WorldM1KData.WaterfallColor);
            }

            // 竹林/红枫体块群落（仅③区与①区山腰）
            if (col is 2 or 3 && row is 0 or 1 or 2)
            {
                for (float tx = 675f; tx <= 965f; tx += 28f)
                {
                    for (float tz = 155f; tz <= 725f; tz += 28f)
                    {
                        if (!InChunk(tx, tz, x0, z0, x1, z1)) continue;
                        if (WorldM1KHeightField.RoadDistance(tx, tz) < 12f) continue;
                        float gy = WorldM1KHeightField.SampleHeight(tx, tz);
                        if (gy < 6f || gy > 68f) continue;
                        bool maple = ((int)(tx + tz * 3) % 5) == 0 && tz > 330f;
                        Color canopy = maple ? WorldM1KData.MapleAccentColor : new Color(0.18f, 0.54f, 0.30f);
                        float h = maple ? 11f : 15f;
                        mb.AddBox(new Vector3(tx, gy + h * 0.5f, tz), new Vector3(1.1f, h, 1.1f), new Color(0.32f, 0.25f, 0.18f));
                        mb.AddBox(new Vector3(tx, gy + h + 1.5f, tz), new Vector3(maple ? 9f : 5.5f, 5.5f, maple ? 9f : 5.5f), canopy);
                    }
                }
            }

            // ④ 西郊茶园梯田体块与农舍
            if (col == 0 && row is 1 or 2)
            {
                Color teaCol = new(0.42f, 0.68f, 0.30f);
                for (float tx = 45f; tx <= 225f; tx += 30f)
                {
                    for (float tz = 225f; tz <= 545f; tz += 22f)
                    {
                        if (!InChunk(tx, tz, x0, z0, x1, z1)) continue;
                        if (WorldM1KHeightField.RoadDistance(tx, tz) < 12f) continue;
                        float gy = WorldM1KHeightField.SampleHeight(tx, tz);
                        if (gy < 3f) continue;
                        mb.AddBox(new Vector3(tx, gy + 0.7f, tz), new Vector3(22f, 1.4f, 4.5f), teaCol);
                    }
                }
            }

            // ⑤ 北境断剑碑阵巨剑体块与山寨木栅
            if (col is 1 or 2 && row == 3)
            {
                // 巨剑碑阵（环绕 P21 (385,785)）
                if (InChunk(385f, 785f, x0, z0, x1, z1))
                {
                    Color bladeCol = new(0.42f, 0.44f, 0.48f);
                    Color hiltCol = new(0.55f, 0.34f, 0.18f);
                    for (int i = 0; i < 8; i++)
                    {
                        float ang = i * PI * 0.25f;
                        float r = i == 0 ? 0f : 24f + (i % 2) * 8f;
                        float sx = 385f + Cos(ang) * r;
                        float sz = 785f + Sin(ang) * r;
                        float gy = WorldM1KHeightField.SampleHeight(sx, sz);
                        float h = i == 0 ? 22f : 11f + (i % 3) * 3f;
                        mb.AddBox(new Vector3(sx, gy + h * 0.5f, sz), new Vector3(2.4f, h, 0.9f), bladeCol);
                        mb.AddBox(new Vector3(sx, gy + h - 2.6f, sz), new Vector3(6.5f, 1.1f, 1.3f), hiltCol);
                    }
                }
            }
        }

        static void AddWallSegmentIfInChunk(MeshAccumulator mb, Transform parent, float ax, float az, float bx, float bz, float thick, float height, Color col, float x0, float z0, float x1, float z1)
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
                mb.AddBox(new Vector3(mx, gy + height * 0.5f, mz), new Vector3(sx, height, sz), col);
                AddEnvironmentCollider(parent, new Vector3(mx, gy + height * 0.5f, mz), new Vector3(sx, height, sz));
            }
        }

        static void BuildPoisInChunk(MeshAccumulator mb, MeshAccumulator glowMb, float x0, float z0, float x1, float z1, Transform parent)
        {
            foreach (var poi in WorldM1KData.Pois)
            {
                if (!InChunk(poi.X, poi.Z, x0, z0, x1, z1)) continue;
                float gy = Max(WorldM1KData.WaterLevel, WorldM1KHeightField.SampleHeight(poi.X, poi.Z));
                Color blockCol = WorldM1KData.SubZoneBlockColors[(int)poi.Zone];
                Color roofCol = new(0.24f, 0.30f, 0.36f);
                float totalH = Max(6f, poi.TopY - gy);

                switch (poi.Id)
                {
                    case "P01": // 清溪渡口牌坊与栈桥
                        mb.AddBox(new Vector3(poi.X - 6f, gy + 5f, poi.Z), new Vector3(1.6f, 10f, 1.6f), new Color(0.68f, 0.24f, 0.16f));
                        mb.AddBox(new Vector3(poi.X + 6f, gy + 5f, poi.Z), new Vector3(1.6f, 10f, 1.6f), new Color(0.68f, 0.24f, 0.16f));
                        mb.AddBox(new Vector3(poi.X, gy + 10.6f, poi.Z), new Vector3(16f, 2.2f, 3.2f), roofCol);
                        mb.AddBox(new Vector3(poi.X + 12f, 1.2f, poi.Z + 12f), new Vector3(22f, 0.6f, 5.5f), new Color(0.64f, 0.45f, 0.28f));
                        break;

                    case "P07": // 临川东城门箭楼（通透城门洞，+22m 强剪影）
                        mb.AddBox(new Vector3(poi.X, gy + 5f, poi.Z - 11f), new Vector3(12f, 10f, 10f), blockCol);
                        mb.AddBox(new Vector3(poi.X, gy + 5f, poi.Z + 11f), new Vector3(12f, 10f, 10f), blockCol);
                        mb.AddBox(new Vector3(poi.X, gy + 11.5f, poi.Z), new Vector3(14f, 3.5f, 32f), blockCol);
                        mb.AddBox(new Vector3(poi.X, gy + 16.5f, poi.Z), new Vector3(12f, 6.5f, 24f), new Color(0.76f, 0.32f, 0.22f));
                        mb.AddBox(new Vector3(poi.X, 22.0f, poi.Z), new Vector3(16f, 2.4f, 28f), roofCol);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + 5f, poi.Z - 11f), new Vector3(12f, 10f, 10f));
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + 5f, poi.Z + 11f), new Vector3(12f, 10f, 10f));
                        break;

                    case "P09": // 四柱牌坊与演武广场（+16m）
                        mb.AddBox(new Vector3(poi.X, gy + 0.3f, poi.Z), new Vector3(46f, 0.6f, 46f), new Color(0.76f, 0.72f, 0.64f));
                        for (int s = -1; s <= 1; s += 2)
                            mb.AddBox(new Vector3(poi.X + s * 7.5f, gy + 6f, poi.Z), new Vector3(1.8f, 12f, 1.8f), new Color(0.74f, 0.26f, 0.18f));
                        mb.AddBox(new Vector3(poi.X, 15.6f, poi.Z), new Vector3(20f, 2.4f, 4.5f), roofCol);
                        break;

                    case "P10": // 三层临水醉仙楼（+24m 全城制高点）
                        mb.AddBox(new Vector3(poi.X, gy + 4f, poi.Z), new Vector3(22f, 8f, 18f), blockCol);
                        mb.AddBox(new Vector3(poi.X, gy + 10.5f, poi.Z), new Vector3(19f, 6f, 15f), new Color(0.76f, 0.42f, 0.26f));
                        mb.AddBox(new Vector3(poi.X, gy + 16.5f, poi.Z), new Vector3(15f, 6f, 13f), blockCol);
                        mb.AddBox(new Vector3(poi.X, 23.6f, poi.Z), new Vector3(20f, 2.4f, 17f), roofCol);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + 10f, poi.Z), new Vector3(20f, 20f, 16f));
                        break;

                    case "P16": // 崖顶青云主刹 + 七层望江古塔（基座 +72m → 塔尖 +98m!）
                        mb.AddBox(new Vector3(poi.X, 72.5f, poi.Z), new Vector3(36f, 2.0f, 36f), new Color(0.74f, 0.70f, 0.62f));
                        // 7 层逐级收分古塔体块
                        for (int tier = 0; tier < 7; tier++)
                        {
                            float w = 13.5f - tier * 1.25f;
                            float ty = 74.5f + tier * 3.1f;
                            mb.AddBox(new Vector3(poi.X, ty, poi.Z), new Vector3(w, 2.4f, w), new Color(0.84f, 0.74f, 0.56f));
                            mb.AddBox(new Vector3(poi.X, ty + 1.45f, poi.Z), new Vector3(w + 2.4f, 0.75f, w + 2.4f), roofCol);
                        }
                        // 塔刹直指 +98m
                        glowMb.AddBox(new Vector3(poi.X, 96.4f, poi.Z), new Vector3(1.6f, 4.2f, 1.6f), WorldM1KData.QinggongGoldColor);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, 83f, poi.Z), new Vector3(12f, 22f, 12f));
                        break;

                    case "P22": // 黑风匪寨聚义厅与北崖烽火台（+74m → +86m 烽火高塔）
                        mb.AddBox(new Vector3(poi.X - 16f, gy + 5f, poi.Z - 6f), new Vector3(20f, 10f, 14f), blockCol);
                        mb.AddBox(new Vector3(poi.X - 16f, gy + 11f, poi.Z - 6f), new Vector3(23f, 2.2f, 17f), new Color(0.24f, 0.16f, 0.16f));
                        // 烽火台直抵 +86m 并配炽橙烽火盆
                        mb.AddBox(new Vector3(poi.X, 79.5f, poi.Z), new Vector3(11f, 13f, 11f), new Color(0.28f, 0.26f, 0.28f));
                        glowMb.AddBox(new Vector3(poi.X, 88.0f, poi.Z), new Vector3(4.5f, 4.0f, 4.5f), WorldM1KData.BeaconFireColor);
                        // 匪寨木栅围墙
                        mb.AddBox(new Vector3(poi.X - 14f, gy + 3.5f, poi.Z - 26f), new Vector3(38f, 7f, 2.4f), new Color(0.36f, 0.24f, 0.16f));
                        AddEnvironmentCollider(parent, new Vector3(poi.X, 79.5f, poi.Z), new Vector3(11f, 13f, 11f));
                        break;

                    default:
                        float h = Clamp(totalH, 6f, 14f);
                        float wDef = poi.Zone == SubZoneId.WestTeaPost ? 15f : 12f;
                        mb.AddBox(new Vector3(poi.X, gy + h * 0.5f, poi.Z), new Vector3(wDef, h, wDef * 0.85f), blockCol);
                        mb.AddBox(new Vector3(poi.X, gy + h + 0.9f, poi.Z), new Vector3(wDef + 2f, 1.8f, wDef * 0.85f + 2f), roofCol);
                        AddEnvironmentCollider(parent, new Vector3(poi.X, gy + h * 0.5f, poi.Z), new Vector3(wDef, h, wDef * 0.85f));
                        break;
                }

                // 22 处编号 POI 标牌柱（垂直醒目标柱 + 顶部高亮信号头，便于 3D 远距辨认）
                float poleBase = Max(gy, poi.BaseY);
                float poleTop = Max(poi.TopY + 3.5f, poleBase + 10f);
                float poleH = poleTop - poleBase;
                mb.AddBox(new Vector3(poi.X + 8.5f, poleBase + poleH * 0.5f, poi.Z + 8.5f), new Vector3(0.55f, poleH, 0.55f), new Color(0.92f, 0.90f, 0.84f));
                Color headCol = poi.IsTallBeacon ? WorldM1KData.BeaconFireColor : WorldM1KData.QinggongGoldColor;
                glowMb.AddBox(new Vector3(poi.X + 8.5f, poleTop + 1.2f, poi.Z + 8.5f), new Vector3(2.4f, 2.4f, 2.4f), headCol);
            }
        }

        static void BuildQinggongPadsInChunk(MeshAccumulator mb, MeshAccumulator glowMb, float x0, float z0, float x1, float z1)
        {
            Color pillarCol = new(0.36f, 0.34f, 0.32f);
            foreach (var pad in WorldM1KData.QinggongPads)
            {
                if (!InChunk(pad.X, pad.Z, x0, z0, x1, z1)) continue;
                float gy = WorldM1KHeightField.SampleHeight(pad.X, pad.Z);
                // 支撑岩台/建筑承柱（避免浮空平台观感，同时保持下方可穿行清晰感）
                float supportH = Max(1.2f, pad.TopY - gy - 0.5f);
                if (supportH > 1.3f)
                {
                    mb.AddBox(new Vector3(pad.X, gy + supportH * 0.5f, pad.Z),
                        new Vector3(pad.Width * 0.48f, supportH, pad.Depth * 0.48f), pillarCol);
                }
                // 高亮橙金顶面：一眼认出三段轻功可落脚飞檐/悬崖平台
                glowMb.AddBox(new Vector3(pad.X, pad.TopY - 0.32f, pad.Z),
                    new Vector3(pad.Width, 0.64f, pad.Depth), WorldM1KData.QinggongGoldColor);
            }
        }

        /// <summary>
        /// 轻量零 GC 压力网格合并器（单分块所有灰盒体块一次合批，显著降低 DrawCall）。
        /// </summary>
        sealed class MeshAccumulator
        {
            readonly List<Vector3> verts = new(2048);
            readonly List<Vector3> norms = new(2048);
            readonly List<Color> cols = new(2048);
            readonly List<int> tris = new(3072);

            public bool HasGeometry => verts.Count > 0;

            public void AddQuadY(float cx, float y, float cz, float w, float d, Color col)
            {
                int b = verts.Count;
                float hw = w * 0.5f, hd = d * 0.5f;
                verts.Add(new Vector3(cx - hw, y, cz - hd));
                verts.Add(new Vector3(cx - hw, y, cz + hd));
                verts.Add(new Vector3(cx + hw, y, cz + hd));
                verts.Add(new Vector3(cx + hw, y, cz - hd));
                for (int i = 0; i < 4; i++) { norms.Add(Vector3.up); cols.Add(col); }
                tris.Add(b); tris.Add(b + 1); tris.Add(b + 2);
                tris.Add(b); tris.Add(b + 2); tris.Add(b + 3);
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

            void AddFace(Vector3 c, Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, Vector3 n, Color col)
            {
                col.a = 1f;
                int b = verts.Count;
                verts.Add(c + p0); verts.Add(c + p1); verts.Add(c + p2); verts.Add(c + p3);
                for (int i = 0; i < 4; i++) { norms.Add(n); cols.Add(col); }
                tris.Add(b); tris.Add(b + 1); tris.Add(b + 2);
                tris.Add(b); tris.Add(b + 2); tris.Add(b + 3);
            }

            public Mesh ToMesh(string name)
            {
                var m = new Mesh { name = name };
                if (verts.Count > 65000) m.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                m.SetVertices(verts);
                m.SetNormals(norms);
                m.SetColors(cols);
                m.SetTriangles(tris, 0);
                m.RecalculateBounds();
                return m;
            }
        }
    }
}
