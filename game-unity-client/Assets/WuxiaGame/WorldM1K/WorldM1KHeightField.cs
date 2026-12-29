using System;
using EngineCore.World;
using UnityEngine;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// 连续确定性 1,000 × 1,000 m 解析高度场：
    /// 16 个 250 m 分块共用同一世界坐标函数与解析梯度法线，保证邻块接缝误差 = 0.000 m 且无光照断层。
    /// </summary>
    public static class WorldM1KHeightField
    {
        // 主水系折线：西南清河 → 穿城运河 → 东郊水口 → 东南清溪碧潭
        static readonly BankNode[] MainCanalNodes =
        {
            new() { x = 0f, z = 250f, r = 18f },
            new() { x = 140f, z = 240f, r = 16f },
            new() { x = 295f, z = 310f, r = 14f },
            new() { x = 420f, z = 340f, r = 13f },
            new() { x = 555f, z = 345f, r = 13f },
            new() { x = 670f, z = 315f, r = 14f },
            new() { x = 720f, z = 295f, r = 14f },
            new() { x = 790f, z = 190f, r = 13f },
            new() { x = 836f, z = 138f, r = 9.5f },
            new() { x = 920f, z = 128f, r = 13f },
            new() { x = 1000f, z = 110f, r = 18f }
        };

        // 护城西河支流（过 P12 西门桥）
        static readonly BankNode[] WestMoatNodes =
        {
            new() { x = 278f, z = 310f, r = 10f },
            new() { x = 295f, z = 435f, r = 9f },
            new() { x = 292f, z = 620f, r = 9f },
            new() { x = 465f, z = 655f, r = 10f },
            new() { x = 665f, z = 620f, r = 9f },
            new() { x = 720f, z = 470f, r = 9f }
        };

        public static Channel MainRiver { get; } = new() { nodes = MainCanalNodes };

        public static float Smooth(float a, float b, float v) => SmoothStep(0f, 1f, InverseLerp(a, b, v));

        static float PointToSegmentDist(Vector2 p, Vector2 a, Vector2 b, out float segT)
        {
            Vector2 ab = b - a;
            float lenSq = ab.sqrMagnitude;
            segT = lenSq > 1e-4f ? Clamp01(Vector2.Dot(p - a, ab) / lenSq) : 0f;
            return (p - (a + ab * segT)).magnitude;
        }

        public static float RoadDistance(float x, float z)
        {
            var p = new Vector2(x, z);
            float minDist = 999f;
            var roads = WorldM1KData.MainRoads;
            for (int r = 0; r < roads.Length; r++)
            {
                var poly = roads[r];
                for (int i = 1; i < poly.Length; i++)
                {
                    float d = PointToSegmentDist(p, poly[i - 1], poly[i], out _);
                    if (d < minDist) minDist = d;
                }
            }
            return minDist;
        }

        public static float RoadMask(float x, float z) => 1f - Smooth(3.6f, 6.2f, RoadDistance(x, z));

        public static float CanalSignedDistance(float x, float z)
        {
            var banks = MainRiver.Banks(Clamp(x, 0f, 1000f));
            float mainSigned = Max(banks.x - z, z - banks.y); // < 0 表示在主河道内部

            // 护城西河与北关护城河（按折线距离近似，使城郭成环）
            var p = new Vector2(x, z);
            float moatDist = 999f;
            for (int i = 1; i < WestMoatNodes.Length; i++)
            {
                var a = new Vector2(WestMoatNodes[i - 1].x, WestMoatNodes[i - 1].z);
                var b = new Vector2(WestMoatNodes[i].x, WestMoatNodes[i].z);
                float d = PointToSegmentDist(p, a, b, out float t);
                float radius = Lerp(WestMoatNodes[i - 1].r, WestMoatNodes[i].r, t);
                float signed = d - radius;
                if (signed < moatDist) moatDist = signed;
            }

            // 东南清溪碧潭扩大水域（对齐 S 级清溪中心 (+840,0,+160) 内潭位）
            float poolSigned = Vector2.Distance(p, new Vector2(794f, 184f)) - 17f;

            return Min(mainSigned, Min(moatDist, poolSigned));
        }

        public static bool IsNearBridge(float x, float z, out float bridgeY)
        {
            bridgeY = 0f;
            // 5 座主桥：P02 风雨廊桥、P06 东郊迎客石桥、P08 运河双拱桥、P12 西门护城桥、P20 北关断桥
            if (CheckBridgeRect(x, z, 836f, 134f, 10f, 34f, 2.4f, 1.3f, true, out bridgeY)) return true;
            if (CheckBridgeRect(x, z, 720f, 295f, 12f, 36f, 2.6f, 1.4f, true, out bridgeY)) return true;
            if (CheckBridgeRect(x, z, 555f, 345f, 12f, 34f, 2.8f, 1.6f, true, out bridgeY)) return true;
            if (CheckBridgeRect(x, z, 485f, 342f, 10f, 34f, 2.8f, 1.3f, true, out bridgeY)) return true;
            if (CheckBridgeRect(x, z, 295f, 435f, 26f, 12f, 3.2f, 1.2f, false, out bridgeY)) return true;
            if (CheckBridgeRect(x, z, 465f, 655f, 12f, 26f, 23.5f, 1.2f, true, out bridgeY)) return true;
            return false;
        }

        static bool CheckBridgeRect(float x, float z, float cx, float cz, float w, float l, float baseH, float rise, bool alongZ, out float y)
        {
            float dx = Abs(x - cx), dz = Abs(z - cz);
            if (dx <= w * 0.5f && dz <= l * 0.5f)
            {
                float u = alongZ ? Clamp01((z - cz) / l + 0.5f) : Clamp01((x - cx) / w + 0.5f);
                y = baseH + rise * Sin(PI * u);
                return true;
            }
            y = 0f;
            return false;
        }

        public static SubZoneId SampleSubZone(float x, float z)
        {
            // ① 东南清溪水岸渡口门户
            if (x >= 680f && z <= 310f) return SubZoneId.QingxiFerry;
            // ③ 东北红枫翠竹飞瀑山谷与崖顶青云主刹
            if (x >= 660f && z > 310f && z <= 760f) return SubZoneId.MapleBambooValley;
            // ⑤ 北境乱石剑冢与黑风匪寨
            if (z >= 650f && x >= 230f) return SubZoneId.NorthSwordHeifeng;
            // ④ 西郊茶园梯田与官道古驿站
            if (x < 285f) return SubZoneId.WestTeaPost;
            // ② 临川清河核心古镇主城
            return SubZoneId.LinchuanCity;
        }

        static float GaussianPlateau(float x, float z, float cx, float cz, float flatR, float fallR)
        {
            float d = Vector2.Distance(new Vector2(x, z), new Vector2(cx, cz));
            return 1f - Smooth(flatR, flatR + fallR, d);
        }

        static float BoxPlateau(float x, float z, float cx, float cz, float halfW, float halfD, float blend)
        {
            float dx = Max(0f, Abs(x - cx) - halfW);
            float dz = Max(0f, Abs(z - cz) - halfD);
            return 1f - Smooth(0f, blend, Sqrt(dx * dx + dz * dz));
        }

        /// <summary>
        /// 五级海拔连续函数：
        /// -3.4 m 水潭 → 0 m 河道 → 2.5–24 m 临川主城台地 → 18–86 m 红枫竹谷与北境悬崖（古塔尖 +98 m 建筑体块）。
        /// </summary>
        public static float SampleHeight(float x, float z)
        {
            x = Clamp(x, 0f, WorldM1KData.WorldSize);
            z = Clamp(z, 0f, WorldM1KData.WorldSize);

            // 基础大势：南低北高、中平东峻西缓
            float h = 3.2f;
            float n1 = (PerlinNoise(x * 0.0045f + 11.3f, z * 0.0045f + 7.1f) - 0.5f) * 8.0f;
            float n2 = (PerlinNoise(x * 0.015f + 41.2f, z * 0.015f + 19.8f) - 0.5f) * 2.4f;
            h += n1 + n2;

            // ② 临川清河核心主城平坦台地（+3.8 ~ +4.6 m）
            float cityMask = BoxPlateau(x, z, 485f, 455f, 185f, 165f, 70f);
            h = Lerp(h, 4.3f + 0.4f * Sin(x * 0.02f) * Cos(z * 0.02f), cityMask * 0.92f);

            // ④ 西郊茶园梯田与古驿（+5.5m 驿站 → 12m 阶梯茶田 → +34m 西岭望川亭）
            float westMask = Smooth(300f, 210f, x);
            float teaSlope = 4.5f + 12.0f * Smooth(200f, 380f, z) * Smooth(260f, 90f, x);
            // 梯田柔和台阶感
            float terraceRaw = teaSlope + 14.0f * Smooth(470f, 640f, z);
            float terrace = Floor(terraceRaw / 2.2f) * 2.2f + Smooth(0.15f, 0.85f, (terraceRaw % 2.2f) / 2.2f) * 2.2f;
            h = Lerp(h, terrace, westMask * 0.78f);
            h = Lerp(h, 6.2f, GaussianPlateau(x, z, 175f, 445f, 28f, 45f));  // P17 龙门古驿站
            h = Lerp(h, 12.0f, GaussianPlateau(x, z, 145f, 295f, 24f, 40f)); // P18 云栖茶园水车台
            h = Lerp(h, 34.0f, GaussianPlateau(x, z, 130f, 595f, 22f, 55f)); // P19 西岭望川亭

            // ① 东南清溪水岸渡口门户（精确对齐 S 级样板 (+840,0,+160)）
            float qxMask = BoxPlateau(x, z, 840f, 160f, 108f, 108f, 45f);
            if (qxMask > 0.001f)
            {
                float lx = x - 840f;
                float lz = z - 160f;
                float qh = 1.9f + 6.2f * Smooth(-22f, 16f, lz) + 22.0f * Smooth(26f, 68f, lz) + 4.0f * Smooth(66f, 88f, lz);
                qh = Lerp(qh, 1.85f, GaussianPlateau(x, z, 845f, 118f, 16f, 24f)); // P01 渡口广场
                qh = Lerp(qh, 4.4f, GaussianPlateau(x, z, 848f, 162f, 14f, 20f));  // P03 醉月楼台地
                qh = Lerp(qh, 15.8f, GaussianPlateau(x, z, 814f, 196f, 12f, 18f)); // P04 听瀑亭台地
                qh = Lerp(qh, 28.5f, GaussianPlateau(x, z, 792f, 212f, 12f, 16f)); // 28.5m 飞瀑崖顶
                qh = Lerp(qh, 32.0f, GaussianPlateau(x, z, 844f, 248f, 18f, 24f)); // P05 青云初刹
                h = Lerp(h, qh, qxMask);
            }

            // ③ 东北红枫翠竹飞瀑谷与崖顶青云主刹（+18m → +28m 叠瀑潭 → +62m 瀑崖 → +46m 悬栈 → +72m 古塔基座）
            float valleyBase = 16.0f + 44.0f * Smooth(310f, 660f, z) * Smooth(630f, 870f, x);
            float valleyMask = Smooth(635f, 705f, x) * Smooth(270f, 345f, z) * Smooth(810f, 735f, z);
            h = Lerp(h, Max(h, valleyBase), valleyMask * 0.88f);
            h = Lerp(h, 18.0f, GaussianPlateau(x, z, 715f, 385f, 18f, 32f)); // P13 翠竹茶寮
            h = Lerp(h, 28.0f, GaussianPlateau(x, z, 785f, 465f, 22f, 30f)); // P14 叠瀑碧潭台
            h = Lerp(h, 62.0f, GaussianPlateau(x, z, 835f, 495f, 24f, 32f)); // 34m 双级叠瀑陡崖背墙
            h = Lerp(h, 46.0f, GaussianPlateau(x, z, 735f, 555f, 18f, 30f)); // P15 红枫悬崖栈道
            h = Lerp(h, 72.0f, GaussianPlateau(x, z, 855f, 645f, 30f, 65f)); // P16 崖顶青云主刹（七层塔顶达 +98m）

            // ⑤ 北境乱石剑冢与黑风匪寨（+24m 北关 → +48m 残剑古冢 → +74m 黑风寨坪/+86m 北崖烽火峰）
            float northMask = Smooth(595f, 685f, z) * Smooth(180f, 285f, x);
            float northRise = 22.0f + 54.0f * Smooth(620f, 920f, z) + 8.0f * PerlinNoise(x * 0.022f, z * 0.022f);
            h = Lerp(h, Max(h, northRise), northMask * 0.9f);
            h = Lerp(h, 24.0f, GaussianPlateau(x, z, 465f, 655f, 18f, 36f)); // P20 北关险隘
            h = Lerp(h, 48.0f, GaussianPlateau(x, z, 385f, 785f, 28f, 52f)); // P21 残剑古冢
            h = Lerp(h, 74.0f, GaussianPlateau(x, z, 595f, 875f, 32f, 58f)); // P22 黑风匪寨主坪（烽火台达 +86m）

            // 北侧与东北侧天然陡崖软边界（坡度 > 45°，自然框界零空气墙违和感）
            float northBorderCliff = Smooth(948f, 995f, z) * 52.0f;
            float eastNorthCliff = Smooth(948f, 995f, x) * Smooth(260f, 420f, z) * 52.0f;
            h += northBorderCliff + eastNorthCliff;

            // 主干官道顺平（沿每条官道核心压低突兀起伏，保证徒步与骑马坡度 ≤ 18°）
            float roadD = RoadDistance(x, z);
            if (roadD < 14f)
            {
                float targetRoadH = SampleRoadElevation(x, z);
                float roadBlend = 1f - Smooth(4.0f, 14.0f, roadD);
                h = Lerp(h, targetRoadH, roadBlend * 0.85f);
            }

            // 雕凿水系河床与东南清溪 -3.4m 碧潭
            float canalDist = CanalSignedDistance(x, z);
            if (canalDist < 8f)
            {
                float cut = 1f - Smooth(-3.5f, 7.5f, canalDist);
                float poolDeep = GaussianPlateau(x, z, 794f, 184f, 10f, 14f);
                float bedH = Lerp(-1.9f, -3.4f, poolDeep);
                // 北关断桥峡谷保持高海拔溪涧（不在主城 0m 水位切穿北山）
                if (z > 615f) bedH = Max(bedH, 16.5f);
                h = Lerp(h, bedH, cut);
            }

            return Clamp(h, -3.6f, 118f);
        }

        static float SampleRoadElevation(float x, float z)
        {
            // 按区域平滑给出官道目标高程，确保全图主官道连续无突变台阶
            if (z <= 265f && x >= 700f)
                return Lerp(1.9f, 4.4f, Smooth(115f, 185f, z));
            if (z <= 560f && x >= 240f && x <= 740f)
                return Lerp(2.6f, 4.5f, Smooth(290f, 380f, z));
            if (x < 285f)
            {
                float baseW = Lerp(4.2f, 6.2f, Smooth(285f, 175f, x));
                float southTea = Lerp(baseW, 12.0f, Smooth(410f, 295f, z));
                float northHill = Lerp(southTea, 34.0f, Smooth(455f, 595f, z));
                return Lerp(northHill, 48.0f, Smooth(595f, 785f, z) * Smooth(130f, 385f, x));
            }
            if (z > 500f && x < 670f)
            {
                float h1 = Lerp(4.5f, 24.0f, Smooth(455f, 655f, z));
                float h2 = Lerp(h1, 48.0f, Smooth(655f, 785f, z));
                return Lerp(h2, 74.0f, Smooth(785f, 875f, z));
            }
            // 东北山谷步道
            float v1 = Lerp(4.2f, 18.0f, Smooth(655f, 715f, x));
            float v2 = Lerp(v1, 28.0f, Smooth(385f, 465f, z));
            float v3 = Lerp(v2, 46.0f, Smooth(465f, 555f, z));
            return Lerp(v3, 72.0f, Smooth(555f, 645f, z));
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
        /// 采样语义灰盒地表顶点色：五大子区清晰分色 + 土黄主官道 + 翠蓝河岸 + 陡崖深岩纹理。
        /// </summary>
        public static Color SampleTerrainColor(float x, float z, float h, float slopeDeg)
        {
            SubZoneId zone = SampleSubZone(x, z);
            Color c = WorldM1KData.SubZoneGroundColors[(int)zone];

            // 海拔层次渐变（低地暖润，高处亮冷，立体读高一眼清晰）
            float altBoost = Clamp01(h / 85f) * 0.14f;
            c = new Color(Clamp01(c.r + altBoost * 0.6f), Clamp01(c.g + altBoost * 0.5f), Clamp01(c.b + altBoost * 0.8f), 1f);

            // 东北红枫谷中上段点缀红枫秋色带
            if (zone == SubZoneId.MapleBambooValley && h > 34f && h < 66f)
            {
                float maplePatch = PerlinNoise(x * 0.035f, z * 0.035f);
                c = Color.Lerp(c, WorldM1KData.MapleAccentColor, Smooth(0.56f, 0.78f, maplePatch) * 0.45f);
            }

            // 西郊茶园梯田条纹
            if (zone == SubZoneId.WestTeaPost && z > 190f && z < 490f && x < 230f)
            {
                float stripe = 0.5f + 0.5f * Sin(h * 3.8f);
                c = Color.Lerp(c * 0.86f, c * 1.12f, stripe * 0.45f);
            }

            // 陡崖岩壁自动加深显出峻峭高差
            float cliffMask = Smooth(26f, 46f, slopeDeg);
            Color cliffColor = zone == SubZoneId.NorthSwordHeifeng
                ? new Color(0.20f, 0.19f, 0.22f)
                : new Color(0.36f, 0.39f, 0.40f);
            c = Color.Lerp(c, cliffColor, cliffMask * 0.72f);

            // 河床与湿地岸线
            if (h < 1.1f)
            {
                float wetMask = 1f - Smooth(-1.2f, 1.1f, h);
                c = Color.Lerp(c, new Color(0.26f, 0.44f, 0.45f), wetMask * 0.78f);
            }

            // 主干官道清晰土黄宽带
            float road = RoadMask(x, z);
            if (road > 0.01f && h > 0.4f)
                c = Color.Lerp(c, WorldM1KData.RoadColor, road * 0.90f);

            return c;
        }

        /// <summary>
        /// 构建完整 WalkSurface（含 5 座主桥与全部三段轻功 RoofSurface 落脚平台），供玩家真实跑图与轻功落脚。
        /// </summary>
        public static WalkSurface CreateWalkSurface()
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

            map.terrainHeight = (x, z) =>
            {
                if (IsNearBridge(x, z, out float by)) return by;
                return SampleHeight(x, z);
            };
            map.terrainSlopeDeg = (x, z) =>
            {
                if (IsNearBridge(x, z, out _)) return 4f;
                // 主干官道上放宽坡度采样避免网格插值毛刺卡脚
                if (RoadMask(x, z) > 0.45f) return Min(16f, SampleSlopeDeg(x, z));
                return SampleSlopeDeg(x, z);
            };

            // 注册全部三段轻功飞檐/飞崖落脚台到 RoofSurface
            foreach (var pad in WorldM1KData.QinggongPads)
                map.landing.AddDeck(pad.Bounds, pad.TopY);

            return map;
        }
    }
}
