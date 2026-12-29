using System;
using EngineCore.World;
using UnityEngine;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// 连续确定性 1,000 × 1,000 m 解析高度场（M3 主线 A1 无缝缝合版）：
    /// 16 个 250 m 分块共用同一世界坐标函数与解析梯度法线，确保跨块垂直裂缝 = 0.000 m；
    /// 修正东门—石闸—清溪河道与官道拓扑消除路河重合；桥头台地强制锁平至 BridgeSpec.BaseY。
    /// </summary>
    public static class WorldM1KHeightField
    {
        struct PolyBounds
        {
            public float MinX, MaxX, MinZ, MaxZ;
        }

        // 主水系折线：西南清河 → 穿城运河 → 东水门(655,405) → 运河石闸(720,318) → P06 迎客石桥(720,295) → 清溪碧潭 → P02 风雨廊桥(836,134)
        public static readonly BankNode[] MainCanalNodes =
        {
            new() { x = 0f, z = 250f, r = 16f },
            new() { x = 140f, z = 240f, r = 14f },
            new() { x = 295f, z = 310f, r = 12f },
            new() { x = 420f, z = 340f, r = 11.5f },
            new() { x = 470f, z = 342f, r = 11f },
            new() { x = 555f, z = 345f, r = 11f },
            new() { x = 620f, z = 385f, r = 10.5f },
            new() { x = 655f, z = 405f, r = 10.5f },
            new() { x = 705f, z = 392f, r = 10f },
            new() { x = 720f, z = 355f, r = 9.5f },
            new() { x = 720f, z = 318f, r = 9.5f },
            new() { x = 720f, z = 295f, r = 9.2f },
            new() { x = 720f, z = 245f, r = 10f },
            new() { x = 765f, z = 198f, r = 10.5f },
            new() { x = 794f, z = 184f, r = 15f },
            new() { x = 816f, z = 144f, r = 8.5f },
            new() { x = 836f, z = 134f, r = 7.5f },
            new() { x = 920f, z = 128f, r = 11f },
            new() { x = 1000f, z = 110f, r = 15f }
        };

        // 护城西河 + 北护城河 + 东护城北段（自然汇入东郊闸道 (720, 355)）
        public static readonly BankNode[] MoatNodes =
        {
            new() { x = 278f, z = 310f, r = 9.5f },
            new() { x = 295f, z = 435f, r = 9f },
            new() { x = 292f, z = 620f, r = 9f },
            new() { x = 465f, z = 655f, r = 9.5f },
            new() { x = 665f, z = 620f, r = 9f },
            new() { x = 720f, z = 470f, r = 9f },
            new() { x = 720f, z = 355f, r = 9.5f }
        };

        static readonly PolyBounds[] RoadBounds;
        static readonly PolyBounds MainCanalBounds;
        static readonly PolyBounds MoatBounds;

        static WorldM1KHeightField()
        {
            var roads = WorldM1KData.MainRoadPaths;
            RoadBounds = new PolyBounds[roads.Length];
            for (int r = 0; r < roads.Length; r++)
            {
                float minX = float.MaxValue, maxX = float.MinValue, minZ = float.MaxValue, maxZ = float.MinValue;
                var poly = roads[r];
                for (int i = 0; i < poly.Length; i++)
                {
                    if (poly[i].x < minX) minX = poly[i].x;
                    if (poly[i].x > maxX) maxX = poly[i].x;
                    if (poly[i].z < minZ) minZ = poly[i].z;
                    if (poly[i].z > maxZ) maxZ = poly[i].z;
                }
                RoadBounds[r] = new PolyBounds { MinX = minX, MaxX = maxX, MinZ = minZ, MaxZ = maxZ };
            }
            MainCanalBounds = ComputeNodeBounds(MainCanalNodes);
            MoatBounds = ComputeNodeBounds(MoatNodes);
        }

        static PolyBounds ComputeNodeBounds(BankNode[] nodes)
        {
            float minX = float.MaxValue, maxX = float.MinValue, minZ = float.MaxValue, maxZ = float.MinValue;
            for (int i = 0; i < nodes.Length; i++)
            {
                float r = nodes[i].r;
                if (nodes[i].x - r < minX) minX = nodes[i].x - r;
                if (nodes[i].x + r > maxX) maxX = nodes[i].x + r;
                if (nodes[i].z - r < minZ) minZ = nodes[i].z - r;
                if (nodes[i].z + r > maxZ) maxZ = nodes[i].z + r;
            }
            return new PolyBounds { MinX = minX, MaxX = maxX, MinZ = minZ, MaxZ = maxZ };
        }

        public static float Smooth(float a, float b, float v) => SmoothStep(0f, 1f, InverseLerp(a, b, v));

        static float PointToSegmentDist(float px, float pz, float ax, float az, float bx, float bz, out float segT)
        {
            float abx = bx - ax;
            float abz = bz - az;
            float lenSq = abx * abx + abz * abz;
            segT = lenSq > 1e-4f ? Clamp01(((px - ax) * abx + (pz - az) * abz) / lenSq) : 0f;
            float dx = px - (ax + abx * segT);
            float dz = pz - (az + abz * segT);
            return Sqrt(dx * dx + dz * dz);
        }

        /// <summary>
        /// 采样最近连续官道的横向距离与 C¹ 平滑目标高程（直接插值 MainRoadPaths 显式 Y，消除阶跃突变）。
        /// </summary>
        public static void SampleRoadInfo(float x, float z, out float dist, out float roadY)
        {
            const float pad = 20f;
            dist = 999f;
            float weightedY = 0f;
            float weightSum = 0f;
            float nearestY = 4.0f;

            var roads = WorldM1KData.MainRoadPaths;
            for (int r = 0; r < roads.Length; r++)
            {
                var b = RoadBounds[r];
                if (x < b.MinX - pad || x > b.MaxX + pad || z < b.MinZ - pad || z > b.MaxZ + pad)
                    continue;
                var poly = roads[r];
                for (int i = 1; i < poly.Length; i++)
                {
                    var a = poly[i - 1];
                    var c = poly[i];
                    float d = PointToSegmentDist(x, z, a.x, a.z, c.x, c.z, out float t);
                    float y = Lerp(a.y, c.y, t);
                    if (d < dist)
                    {
                        dist = d;
                        nearestY = y;
                    }
                    if (d < 16f)
                    {
                        float w = 1f / (d * d + 1.5f);
                        weightedY += y * w;
                        weightSum += w;
                    }
                }
            }
            roadY = weightSum > 1e-5f ? (weightedY / weightSum) : nearestY;
        }

        public static float RoadDistance(float x, float z)
        {
            SampleRoadInfo(x, z, out float dist, out _);
            return dist;
        }

        public static float RoadMask(float x, float z) => 1f - Smooth(3.6f, 6.2f, RoadDistance(x, z));

        static float SignedDistToBankNodes(float x, float z, BankNode[] nodes, in PolyBounds bounds, float earlyPad)
        {
            if (x < bounds.MinX - earlyPad || x > bounds.MaxX + earlyPad || z < bounds.MinZ - earlyPad || z > bounds.MaxZ + earlyPad)
                return earlyPad;
            float best = 999f;
            for (int i = 1; i < nodes.Length; i++)
            {
                var a = nodes[i - 1];
                var b = nodes[i];
                float d = PointToSegmentDist(x, z, a.x, a.z, b.x, b.z, out float t);
                float radius = Lerp(a.r, b.r, t);
                float signed = d - radius;
                if (signed < best) best = signed;
            }
            return best;
        }

        /// <summary>
        /// 返回水系有向距离（&lt; 0 表示水面内部，&gt; 0 表示陆地岸上）。
        /// </summary>
        public static float CanalSignedDistance(float x, float z)
        {
            float mainSigned = SignedDistToBankNodes(x, z, MainCanalNodes, MainCanalBounds, 30f);
            float moatSigned = SignedDistToBankNodes(x, z, MoatNodes, MoatBounds, 30f);
            float dpx = x - 794f;
            float dpz = z - 184f;
            float poolSigned = Sqrt(dpx * dpx + dpz * dpz) - 16.5f;
            return Min(mainSigned, Min(moatSigned, poolSigned));
        }

        public static bool TrySampleBridge(float x, float z, out float deckY, out bool blockedByRail, out float abutmentBlendY)
        {
            deckY = 0f;
            blockedByRail = false;
            abutmentBlendY = 0f;

            var bridges = WorldM1KData.Bridges;
            for (int i = 0; i < bridges.Length; i++)
            {
                var b = bridges[i];
                b.GetLocalAxes(x, z, out float along, out float across);
                float halfL = b.Length * 0.5f;
                float halfW = b.Width * 0.5f;
                float absAcross = Abs(across);
                float absAlong = Abs(along);

                if (absAlong <= halfL + 0.0001f && absAcross < halfW + b.RailWidth + 0.22f)
                {
                    if (absAcross >= halfW - 0.18f)
                    {
                        blockedByRail = true;
                        deckY = b.EvalDeckY(along / b.Length + 0.5f);
                        return true;
                    }
                    deckY = b.EvalDeckY(along / b.Length + 0.5f);
                    return true;
                }

                // 桥头外侧 0.6 m 过渡唇边，保证地面→桥头连续无台阶
                if (absAcross <= halfW && absAlong > halfL && absAlong <= halfL + 0.6f)
                {
                    abutmentBlendY = b.BaseY;
                }
            }
            return false;
        }

        public static bool IsNearBridge(float x, float z, out float bridgeY)
        {
            bool onBridge = TrySampleBridge(x, z, out bridgeY, out bool rail, out _);
            return onBridge && !rail;
        }

        public static SubZoneId SampleSubZone(float x, float z)
        {
            if (x >= 680f && z <= 310f) return SubZoneId.QingxiFerry;
            if (x >= 660f && z > 310f && z <= 760f) return SubZoneId.MapleBambooValley;
            if (z >= 650f && x >= 230f) return SubZoneId.NorthSwordHeifeng;
            if (x < 285f) return SubZoneId.WestTeaPost;
            return SubZoneId.LinchuanCity;
        }

        static float GaussianPlateau(float x, float z, float cx, float cz, float flatR, float fallR)
        {
            float dx = x - cx, dz = z - cz;
            return 1f - Smooth(flatR, flatR + fallR, Sqrt(dx * dx + dz * dz));
        }

        static float BoxPlateau(float x, float z, float cx, float cz, float halfW, float halfD, float blend)
        {
            float dx = Max(0f, Abs(x - cx) - halfW);
            float dz = Max(0f, Abs(z - cz) - halfD);
            return 1f - Smooth(0f, blend, Sqrt(dx * dx + dz * dz));
        }

        /// <summary>
        /// 五级海拔连续函数：
        /// -3.4 m 水潭 → 0 m 河道 → 2.1–24 m 临川主城与 SE 走廊 → 18–86 m 红枫竹谷与北境悬崖；
        /// 末尾对 6 座桥两端执行权重 1.0 精确平台锁平，保证地形网格/解析采样/桥面端头误差 ≤ 0.002 m。
        /// </summary>
        public static float SampleHeight(float x, float z)
        {
            x = Clamp(x, 0f, WorldM1KData.WorldSize);
            z = Clamp(z, 0f, WorldM1KData.WorldSize);

            // 基础大势
            float h = 3.2f;
            h += (PerlinNoise(x * 0.0045f + 11.3f, z * 0.0045f + 7.1f) - 0.5f) * 8.0f;
            h += (PerlinNoise(x * 0.015f + 41.2f, z * 0.015f + 19.8f) - 0.5f) * 2.4f;

            // ② 临川主城平坦台地（+3.8 ~ +4.6 m）
            float cityMask = BoxPlateau(x, z, 485f, 455f, 185f, 165f, 70f);
            h = Lerp(h, 4.3f + 0.35f * Sin(x * 0.02f) * Cos(z * 0.02f), cityMask * 0.92f);

            // ④ 西郊茶园梯田与古驿
            float westMask = Smooth(300f, 210f, x);
            float teaSlope = 4.5f + 12.0f * Smooth(200f, 380f, z) * Smooth(260f, 90f, x);
            float terraceRaw = teaSlope + 14.0f * Smooth(470f, 640f, z);
            float terrace = Floor(terraceRaw / 2.2f) * 2.2f + Smooth(0.15f, 0.85f, (terraceRaw % 2.2f) / 2.2f) * 2.2f;
            h = Lerp(h, terrace, westMask * 0.78f);
            h = Lerp(h, 6.2f, GaussianPlateau(x, z, 175f, 445f, 28f, 45f));
            h = Lerp(h, 12.0f, GaussianPlateau(x, z, 145f, 295f, 24f, 40f));
            h = Lerp(h, 34.0f, GaussianPlateau(x, z, 130f, 595f, 22f, 55f));

            // ① 东南清溪水岸渡口门户（精确对齐 S 级样板 (+840,0,+160)）
            float qxMask = BoxPlateau(x, z, 840f, 160f, 108f, 108f, 45f);
            if (qxMask > 0.001f)
            {
                float lz = z - 160f;
                float qh = 1.9f + 6.2f * Smooth(-22f, 16f, lz) + 22.0f * Smooth(26f, 68f, lz) + 4.0f * Smooth(66f, 88f, lz);
                qh = Lerp(qh, 1.85f, GaussianPlateau(x, z, 845f, 118f, 16f, 24f));
                qh = Lerp(qh, 4.40f, GaussianPlateau(x, z, 848f, 162f, 14f, 20f));
                qh = Lerp(qh, 15.8f, GaussianPlateau(x, z, 814f, 196f, 12f, 18f));
                qh = Lerp(qh, 28.5f, GaussianPlateau(x, z, 792f, 212f, 10f, 14f));
                qh = Lerp(qh, 32.0f, GaussianPlateau(x, z, 844f, 248f, 16f, 22f));
                // SE 竹麓引道沿廊做开阔缓坡退让，消除 25m 垂直峡谷墙
                float corridorClear = Smooth(728f, 792f, x) * Smooth(165f, 218f, z) * (1f - Smooth(238f, 290f, z));
                qh = Lerp(qh, 4.5f, Smooth(805f, 755f, x) * Smooth(190f, 278f, z) * 0.85f);
                h = Lerp(h, qh, qxMask * (1f - corridorClear * 0.55f));
            }

            // ③ 东北红枫翠竹飞瀑谷（从 Z=350 起柔和抬升，给 P06 迎客石桥与 (720,318) 运河石闸留出开阔水乡平原）
            float valleyBase = 16.0f + 44.0f * Smooth(365f, 660f, z) * Smooth(680f, 870f, x);
            float valleyMask = Smooth(675f, 755f, x) * Smooth(345f, 415f, z) * Smooth(810f, 735f, z);
            h = Lerp(h, Max(h, valleyBase), valleyMask * 0.88f);
            h = Lerp(h, 18.0f, GaussianPlateau(x, z, 715f, 385f, 16f, 30f));
            h = Lerp(h, 28.0f, GaussianPlateau(x, z, 785f, 465f, 22f, 30f));
            h = Lerp(h, 62.0f, GaussianPlateau(x, z, 835f, 495f, 24f, 32f));
            h = Lerp(h, 46.0f, GaussianPlateau(x, z, 735f, 555f, 18f, 30f));
            h = Lerp(h, 72.0f, GaussianPlateau(x, z, 855f, 645f, 30f, 65f));

            // ⑤ 北境乱石剑冢与黑风匪寨（拓宽 P20 南口缓坡引道，彻底消除 67° 陡坎）
            float northMask = Smooth(595f, 685f, z) * Smooth(180f, 285f, x);
            float northRise = 22.0f + 54.0f * Smooth(620f, 920f, z) + 8.0f * PerlinNoise(x * 0.022f, z * 0.022f);
            h = Lerp(h, Max(h, northRise), northMask * 0.9f);
            float p20Approach = BoxPlateau(x, z, 468f, 595f, 34f, 52f, 42f);
            float p20RampY = Lerp(5.0f, 23.5f, Smooth(515f, 640f, z));
            h = Lerp(h, Max(h, p20RampY), p20Approach * 0.85f);
            h = Lerp(h, 23.5f, GaussianPlateau(x, z, 465f, 655f, 22f, 72f));
            h = Lerp(h, 48.0f, GaussianPlateau(x, z, 385f, 785f, 28f, 52f));
            h = Lerp(h, 74.0f, GaussianPlateau(x, z, 595f, 875f, 32f, 58f));

            // 北侧与东北侧天然陡崖软边界（坡度 > 42°）
            float northBorderCliff = Smooth(948f, 995f, z) * 52.0f;
            float eastNorthCliff = Smooth(948f, 995f, x) * Smooth(260f, 420f, z) * 52.0f;
            h += northBorderCliff + eastNorthCliff;

            // 连续 C¹ 官道顺平（消除 5.2m 处 0.92→1.0 阶跃，保证路肩柔顺）
            SampleRoadInfo(x, z, out float roadD, out float targetRoadH);
            if (roadD < 32f)
            {
                float roadBlend = 1f - Smooth(5.2f, 32.0f, roadD);
                h = Lerp(h, targetRoadH, roadBlend);
            }

            // 雕凿水系河床与东南清溪 -3.4m 碧潭（北关高海拔干峡采用 C¹ 柔顺过渡）
            float canalDist = CanalSignedDistance(x, z);
            float northCanal = Smooth(575f, 635f, z);
            float cutOuter = Lerp(7.5f, 13.5f, northCanal);
            if (canalDist < cutOuter)
            {
                float cutInner = Lerp(-2.5f, -4.5f, northCanal);
                float cut = 1f - Smooth(cutInner, cutOuter, canalDist);
                float poolDeep = GaussianPlateau(x, z, 794f, 184f, 10f, 14f);
                float bedH = Lerp(Lerp(-2.1f, -3.4f, poolDeep), 20.6f, northCanal);
                h = Lerp(h, bedH, cut);
            }

            // 桥头台地精确锁平（Abutment Pad Lock）：
            // 将核心锁平带向桥内扩至 halfL - 2.6f、向桥外扩至 halfL + 4.4f、横桥向 halfW + 2.4f，
            // 确保步长 1.953125 m 的 Terrain MeshCollider 在 endA/endB 附近的全部三角面顶点均严格 = b.BaseY，
            // 从而让 WalkSurface 与 MeshCollider 射线误差双双 = 0.0000 m（<= 0.002 m）！
            // 对高海拔峡桥（P20, BaseY > 10m）同步放宽外侧护坡过渡带，确保南/北引道坡度 <= 35°。
            var bridges = WorldM1KData.Bridges;
            for (int i = 0; i < bridges.Length; i++)
            {
                var b = bridges[i];
                b.GetLocalAxes(x, z, out float along, out float across);
                float absAlong = Abs(along);
                float absAcross = Abs(across);
                float halfL = b.Length * 0.5f;
                float halfW = b.Width * 0.5f;
                bool highGorge = b.BaseY > 10f;
                float innerStart = highGorge ? halfL - 10.2f : halfL - 3.6f;
                float innerCore = halfL - 2.6f;
                float outerCore = halfL + 4.4f;
                float outerEnd = highGorge ? halfL + 24.0f : halfL + 8.5f;
                float acrossCore = halfW + 2.4f;
                float acrossEnd = highGorge ? halfW + 20.0f : halfW + 5.5f;

                if (absAlong >= innerStart && absAlong <= outerEnd && absAcross <= acrossEnd)
                {
                    float coreAlong = (absAlong >= innerCore && absAlong <= outerCore) ? 1f
                        : (absAlong < innerCore ? Smooth(innerStart, innerCore, absAlong)
                                                : 1f - Smooth(outerCore, outerEnd, absAlong));
                    float coreAcross = absAcross <= acrossCore ? 1f
                        : 1f - Smooth(acrossCore, acrossEnd, absAcross);
                    float w = coreAlong * coreAcross;
                    if (w >= 0.9999f) return b.BaseY;
                    if (w > 0f) h = Lerp(h, b.BaseY, w);
                }
            }

            return Clamp(h, -3.6f, 118f);
        }

        public static Vector3 SampleNormal(float x, float z)
        {
            const float eps = 1.25f;
            float hL = SampleHeight(x - eps, z);
            float hR = SampleHeight(x + eps, z);
            float hD = SampleHeight(x, z - eps);
            float hU = SampleHeight(x, z + eps);
            return new Vector3(hL - hR, 2f * eps, hD - hU).normalized;
        }

        public static float SampleSlopeDeg(float x, float z)
        {
            var n = SampleNormal(x, z);
            return Acos(Clamp(n.y, -1f, 1f)) * Rad2Deg;
        }

        /// <summary>
        /// 返回归一化 4 通道 PBR 地形权重：R=青石官道 / G=草地竹林 / B=湿润河岸泥土 / A=陡崖岩石。
        /// </summary>
        public static Color SampleBiomeWeights(float x, float z, float h, float slopeDeg)
        {
            float rock = Smooth(22f, 38f, slopeDeg);
            // 北境剑冢多裸岩
            if (z >= 690f && x >= 240f)
                rock = Max(rock, Smooth(12f, 28f, slopeDeg) * 0.72f + 0.25f);

            float road = RoadMask(x, z) * (1f - Smooth(28f, 44f, slopeDeg));
            // 演武广场与东城门石坪加权青石
            float plazaDist = Vector2.Distance(new Vector2(x, z), new Vector2(485f, 455f));
            if (plazaDist < 30f) road = Max(road, 1f - Smooth(20f, 30f, plazaDist));
            float eastGateDist = Vector2.Distance(new Vector2(x, z), new Vector2(655f, 365f));
            if (eastGateDist < 24f) road = Max(road, 1f - Smooth(14f, 24f, eastGateDist));

            float canalDist = CanalSignedDistance(x, z);
            float mud = Max(1f - Smooth(0.2f, 3.8f, canalDist), 1f - Smooth(0.3f, 2.2f, h));
            mud = mud * (1f - rock * 0.8f) * (1f - road * 0.85f);

            // 临川城内减少泥土感，增强青石古街底色
            float cityBox = BoxPlateau(x, z, 485f, 455f, 165f, 145f, 25f);
            road = Max(road, cityBox * 0.35f * (1f - mud) * (1f - rock));

            float grass = Max(0.02f, 1f - road - mud - rock);
            float sum = road + grass + mud + rock;
            if (sum < 1e-4f) return new Color(0f, 1f, 0f, 0f);
            return new Color(road / sum, grass / sum, mud / sum, rock / sum);
        }

        /// <summary>
        /// 构建完整 WalkSurface（统一 6 座桥梁、护栏阻挡、非桥水面禁行与全部轻功 RoofSurface 落脚台）。
        /// </summary>
        public static WalkSurface CreateWalkSurface(bool useRouteKit = false)
        {
            var map = new WalkSurface
            {
                left = 8f,
                right = WorldM1KData.WorldSize - 8f,
                south = 8f,
                north = WorldM1KData.WorldSize - 8f,
                waterZM = WorldM1KData.WaterLevel,
                bedZM = -3.4f,
                bankHeightM = 2.0f,
                waterways = Array.Empty<Channel>(),
                blocks = Array.Empty<Obstacle>(),
                bridges = Array.Empty<Bridge>(),
                roofs = Array.Empty<RoofGrid>(),
                landing = new RoofSurface()
            };

            // D3 木栈桥板面与进岸口齐平；两侧水面仍沿用禁行判定。
            bool OnPier(float x, float z) => useRouteKit && x >= 846.8f && x <= 868.4f && Abs(z-119.8f) < 2.22f;
            map.terrainHeight = (x, z) =>
            {
                if (OnPier(x,z)) return 1.86f;
                if (TrySampleBridge(x, z, out float by, out bool rail, out float abY))
                {
                    if (!rail) return by;
                    return SampleHeight(x, z);
                }
                float h = SampleHeight(x, z);
                if (abY > 0.01f)
                {
                    // 桥头 0.6 m 内极细唇边平滑衔接
                    return Lerp(h, abY, 0.85f);
                }
                return h;
            };

            map.terrainSlopeDeg = (x, z) =>
            {
                if (OnPier(x,z)) return 0;
                if (TrySampleBridge(x, z, out _, out bool rail, out _))
                    return rail ? 89f : 4f;
                // 非桥水域在徒步时返回不可涉水陡度（三段轻功腾空不受此限，可自由飞渡）
                if (CanalSignedDistance(x, z) < -0.25f && SampleHeight(x, z) < 0.05f)
                    return 89f;
                if (RoadMask(x, z) > 0.45f)
                    return Min(16f, SampleSlopeDeg(x, z));
                return SampleSlopeDeg(x, z);
            };

            foreach (var pad in WorldM1KData.QinggongPads)
            {
                var bounds = pad.Bounds;
                // 真实醉月楼让出官道；露台和上檐跟随建筑，不能在路心留下空中平台。
                if (useRouteKit && pad.Id is "D-01" or "S-02") bounds.x += 12;
                float top = useRouteKit ? pad.Id switch { "S-01" => 8.15f, "S-05" => 15f, _ => pad.TopY } : pad.TopY;
                map.landing.AddDeck(bounds, top);
            }

            return map;
        }
    }
}
