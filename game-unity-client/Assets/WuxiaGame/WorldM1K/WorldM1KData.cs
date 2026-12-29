using System;
using UnityEngine;

namespace WuxiaGame.WorldM1K
{
    public enum SubZoneId
    {
        QingxiFerry = 0,
        LinchuanCity = 1,
        MapleBambooValley = 2,
        WestTeaPost = 3,
        NorthSwordHeifeng = 4
    }

    public readonly struct BridgeSpec
    {
        public readonly string Id;
        public readonly string Name;
        public readonly float Cx;
        public readonly float Cz;
        public readonly float Width;
        public readonly float Length;
        public readonly float BaseY;
        public readonly float Rise;
        public readonly float RailWidth;
        public readonly bool AlongZ;
        public readonly bool Covered;
        public readonly bool DoubleArch;
        public readonly bool HasSluice;

        public BridgeSpec(
            string id,
            string name,
            float cx,
            float cz,
            float width,
            float length,
            float baseY,
            float rise,
            float railWidth,
            bool alongZ,
            bool covered = false,
            bool doubleArch = false,
            bool hasSluice = false)
        {
            Id = id;
            Name = name;
            Cx = cx;
            Cz = cz;
            Width = width;
            Length = length;
            BaseY = baseY;
            Rise = rise;
            RailWidth = railWidth;
            AlongZ = alongZ;
            Covered = covered;
            DoubleArch = doubleArch;
            HasSluice = hasSluice;
        }

        public void GetAbutmentPositions(out Vector2 endA, out Vector2 endB)
        {
            float halfL = Length * 0.5f;
            if (AlongZ)
            {
                endA = new Vector2(Cx, Cz - halfL);
                endB = new Vector2(Cx, Cz + halfL);
            }
            else
            {
                endA = new Vector2(Cx - halfL, Cz);
                endB = new Vector2(Cx + halfL, Cz);
            }
        }

        public float EvalDeckY(float u)
        {
            return BaseY + Rise * Mathf.Sin(Mathf.PI * Mathf.Clamp01(u));
        }

        public bool ContainsDeck(float x, float z, float padWidth, out float u, out float acrossSigned)
        {
            float alongSigned = AlongZ ? (z - Cz) : (x - Cx);
            acrossSigned = AlongZ ? (x - Cx) : (z - Cz);
            float halfL = Length * 0.5f;
            float halfW = Width * 0.5f + padWidth;
            if (Mathf.Abs(alongSigned) <= halfL + 0.0001f && Mathf.Abs(acrossSigned) <= halfW)
            {
                u = Mathf.Clamp01(alongSigned / Length + 0.5f);
                return true;
            }
            u = 0f;
            return false;
        }

        public void GetLocalAxes(float x, float z, out float alongSigned, out float acrossSigned)
        {
            alongSigned = AlongZ ? (z - Cz) : (x - Cx);
            acrossSigned = AlongZ ? (x - Cx) : (z - Cz);
        }

        public Vector3 DeckPoint(float u, float acrossOffset = 0f, float yOffset = 0f)
        {
            float along = (Mathf.Clamp01(u) - 0.5f) * Length;
            float y = EvalDeckY(u) + yOffset;
            return AlongZ
                ? new Vector3(Cx + acrossOffset, y, Cz + along)
                : new Vector3(Cx + along, y, Cz + acrossOffset);
        }
    }

    public readonly struct PoiSpec
    {
        public readonly string Id;
        public readonly string Name;
        public readonly SubZoneId Zone;
        public readonly float X;
        public readonly float Z;
        public readonly float BaseY;
        public readonly float TopY;
        public readonly bool IsTallBeacon;

        public PoiSpec(string id, string name, SubZoneId zone, float x, float z, float baseY, float topY, bool isTallBeacon = false)
        {
            Id = id;
            Name = name;
            Zone = zone;
            X = x;
            Z = z;
            BaseY = baseY;
            TopY = topY;
            IsTallBeacon = isTallBeacon;
        }

        public Vector3 BasePos => new(X, BaseY, Z);
        public Vector3 TopPos => new(X, TopY, Z);
    }

    public readonly struct QinggongPadSpec
    {
        public readonly string Id;
        public readonly string RouteTag;
        public readonly float X;
        public readonly float Z;
        public readonly float Width;
        public readonly float Depth;
        public readonly float TopY;

        public QinggongPadSpec(string id, string routeTag, float x, float z, float width, float depth, float topY)
        {
            Id = id;
            RouteTag = routeTag;
            X = x;
            Z = z;
            Width = width;
            Depth = depth;
            TopY = topY;
        }

        public Rect Bounds => new(X - Width * 0.5f, Z - Depth * 0.5f, Width, Depth);
        public Vector3 CenterTop => new(X, TopY, Z);
    }

    public readonly struct RouteWaypoint
    {
        public readonly string Label;
        public readonly float X;
        public readonly float Z;
        public readonly float TargetY; // <= -999 表示自动贴地
        public readonly bool IsPoi;
        public readonly bool UseQinggong;

        public RouteWaypoint(string label, float x, float z, bool isPoi = true, float targetY = -1000f, bool useQinggong = false)
        {
            Label = label;
            X = x;
            Z = z;
            IsPoi = isPoi;
            TargetY = targetY;
            UseQinggong = useQinggong;
        }
    }

    public sealed class RouteSpec
    {
        public readonly string Code;
        public readonly string Name;
        public readonly float ReferenceSpeed; // m/s (6 = 奔跑, 14 = 骑马, 12 = 飞崖轻功)
        public readonly bool IsAerialQinggong;
        public readonly float PlannedMinSec;
        public readonly float PlannedMaxSec;
        public readonly RouteWaypoint[] Waypoints;

        public RouteSpec(string code, string name, float referenceSpeed, bool isAerialQinggong, float plannedMinSec, float plannedMaxSec, RouteWaypoint[] waypoints)
        {
            Code = code;
            Name = name;
            ReferenceSpeed = referenceSpeed;
            IsAerialQinggong = isAerialQinggong;
            PlannedMinSec = plannedMinSec;
            PlannedMaxSec = plannedMaxSec;
            Waypoints = waypoints;
        }
    }

    /// <summary>
    /// Gate 2 审签真源（world-prototype-plan.md）与 M3 主线 A1 SE 交界无缝缝合的机读唯一事实源：
    /// M 级 1,000 × 1,000 m（4×4 块 250 m）、统一桥梁规格、C¹ 连续官道高程、五大子区、22 处 POI、
    /// 东南清溪 (+840,0,+160) 无缝收编、交界三段轻功台与 6 条验尺动线。
    /// </summary>
    public static class WorldM1KData
    {
        public const float WorldSize = 1000f;
        public const int GridCols = 4;
        public const int GridRows = 4;
        public const float ChunkSize = 250f;
        public const float WaterLevel = 0f;
        public const float RunSpeed = 6f;
        public const float MountSpeed = 14f;
        public const float QinggongClimbSpeed = 12f;

        // 东南角清溪渡口 S 级样板（240×240m）收编中心与边界
        public static readonly Vector3 QingxiOrigin = new(840f, 0f, 160f);
        public static readonly Rect QingxiBounds = new(720f, 40f, 240f, 240f);

        public static readonly string[] SubZoneNames =
        {
            "① 清溪渡口门户",
            "② 临川清河核心主城",
            "③ 红枫翠竹飞瀑谷",
            "④ 西郊茶园古驿",
            "⑤ 北境乱石剑冢与黑风寨"
        };

        // 语义辅助与建筑材质微调色板（克制 7-2-1 古风色系）
        public static readonly Color[] SubZoneGroundColors =
        {
            new(0.45f, 0.72f, 0.68f),
            new(0.64f, 0.58f, 0.50f),
            new(0.28f, 0.52f, 0.36f),
            new(0.60f, 0.70f, 0.42f),
            new(0.32f, 0.31f, 0.34f)
        };

        public static readonly Color[] SubZoneBlockColors =
        {
            new(0.76f, 0.73f, 0.68f), // ① 清溪温润青砖灰木
            new(0.78f, 0.72f, 0.62f), // ② 主城砖木建筑
            new(0.62f, 0.60f, 0.54f), // ③ 禅院山谷
            new(0.76f, 0.68f, 0.54f), // ④ 驿站茶亭
            new(0.44f, 0.42f, 0.44f)  // ⑤ 匪寨黑岩
        };

        public static readonly Color RoadColor = new(0.84f, 0.72f, 0.42f);
        public static readonly Color WaterColor = new(0.14f, 0.55f, 0.64f);
        public static readonly Color WaterfallColor = new(0.92f, 0.97f, 1.00f);
        public static readonly Color QinggongGoldColor = new(0.94f, 0.72f, 0.28f);
        public static readonly Color MapleAccentColor = new(0.82f, 0.28f, 0.18f);
        public static readonly Color BeaconFireColor = new(1.00f, 0.44f, 0.10f);

        // 统一 6 座桥梁唯一真源（高度场锁平、WalkSurface、3D 网格、碰撞体与 256 步探针共用）
        public static readonly BridgeSpec[] Bridges =
        {
            new("P02", "清溪风雨廊桥", 836f, 134f, 8.4f, 24f, 2.10f, 1.15f, 0.45f, true, covered: true),
            new("P06", "东郊迎客石桥", 720f, 295f, 10.0f, 32f, 2.60f, 1.60f, 0.50f, false, hasSluice: true),
            new("P08", "运河双拱石桥", 555f, 345f, 10.5f, 32f, 2.80f, 1.65f, 0.50f, true, doubleArch: true),
            new("B-TY", "听雨廊桥", 470f, 342f, 8.6f, 28f, 2.80f, 1.25f, 0.45f, true, covered: true),
            new("P12", "临川西门护城石桥", 295f, 435f, 10.0f, 28f, 3.20f, 1.30f, 0.50f, false),
            new("P20", "北关断桥", 465f, 655f, 10.0f, 26f, 23.50f, 1.25f, 0.50f, true)
        };

        // 全部 22 处编号 POI（坐标与海拔严格对齐 world-prototype-plan.md）
        public static readonly PoiSpec[] Pois =
        {
            // ① 清溪水岸渡口门户（无缝收编 S 级 (+840,0,+160)）
            new("P01", "清溪渡口牌坊/码头", SubZoneId.QingxiFerry, 845f, 118f, 1.85f, 13.5f, true),
            new("P02", "风雨廊桥", SubZoneId.QingxiFerry, 836f, 134f, 2.10f, 6.8f),
            new("P03", "清溪醉月楼", SubZoneId.QingxiFerry, 848f, 162f, 4.40f, 15.0f),
            new("P04", "听瀑亭与28.5m飞瀑", SubZoneId.QingxiFerry, 814f, 196f, 15.8f, 28.5f),
            new("P05", "青云初刹与钟亭", SubZoneId.QingxiFerry, 844f, 248f, 32.0f, 40.0f),

            // ② 临川清河核心古镇主城
            new("P06", "东郊迎客石桥", SubZoneId.LinchuanCity, 720f, 295f, 2.60f, 6.8f),
            new("P07", "临川东城门箭楼", SubZoneId.LinchuanCity, 655f, 365f, 3.80f, 22.0f, true),
            new("P08", "双拱石桥与运河画舫", SubZoneId.LinchuanCity, 555f, 345f, 2.80f, 7.8f),
            new("P09", "四柱牌坊与演武广场", SubZoneId.LinchuanCity, 485f, 455f, 4.50f, 16.0f, true),
            new("P10", "三层临水醉仙楼", SubZoneId.LinchuanCity, 415f, 390f, 4.20f, 24.0f, true),
            new("P11", "西市百炼铸剑坊", SubZoneId.LinchuanCity, 365f, 485f, 4.50f, 13.5f),
            new("P12", "临川西门护城石桥", SubZoneId.LinchuanCity, 295f, 435f, 3.20f, 16.0f),

            // ③ 红枫翠竹飞瀑山谷与崖顶青云主刹
            new("P13", "翠竹谷口茶寮", SubZoneId.MapleBambooValley, 715f, 385f, 18.0f, 25.0f),
            new("P14", "翠微双级叠瀑/水帘洞", SubZoneId.MapleBambooValley, 785f, 465f, 28.0f, 62.0f, true),
            new("P15", "红枫悬崖栈道/索桥", SubZoneId.MapleBambooValley, 735f, 555f, 46.0f, 53.0f),
            new("P16", "崖顶青云主刹/七层古塔", SubZoneId.MapleBambooValley, 855f, 645f, 72.0f, 98.0f, true),

            // ④ 西郊茶园梯田与官道古驿站
            new("P17", "龙门官道古驿站/拴马坪", SubZoneId.WestTeaPost, 175f, 445f, 6.20f, 18.5f),
            new("P18", "云栖茶园梯田/水车亭", SubZoneId.WestTeaPost, 145f, 295f, 12.0f, 21.5f),
            new("P19", "西岭古碑林/望川亭", SubZoneId.WestTeaPost, 130f, 595f, 34.0f, 44.5f, true),

            // ⑤ 北境乱石剑冢与黑风匪寨
            new("P20", "北关断桥险隘门楼", SubZoneId.NorthSwordHeifeng, 465f, 655f, 23.5f, 37.0f),
            new("P21", "残剑古冢与巨剑碑阵", SubZoneId.NorthSwordHeifeng, 385f, 785f, 48.0f, 66.0f),
            new("P22", "黑风匪寨聚义厅与烽火台", SubZoneId.NorthSwordHeifeng, 595f, 875f, 74.0f, 86.0f, true)
        };

        // 5 处核心高耸视觉地标（用于 150–300m 视线验测）
        public static readonly int[] PrimaryBeaconIndices = { 6, 9, 13, 15, 21 };

        // 带显式设计高程的 C¹ 连续主干官道（y 为精确规划路面海拔，彻底消除阶跃断崖与路河重合）
        public static readonly Vector3[][] MainRoadPaths =
        {
            // 主干 0：清溪渡口 → 风雨廊桥 → 醉月楼 → 竹麓引道 → 东郊迎客石桥 → 东城门 → 城内南岸 → 双拱桥 → 演武广场 → 西门 → 龙门驿 → 西关
            new[]
            {
                new Vector3(845f, 1.85f, 118f),
                new Vector3(836f, 2.10f, 122f),
                new Vector3(836f, 2.10f, 146f),
                new Vector3(848f, 4.40f, 162f),
                new Vector3(828f, 4.25f, 194f),
                new Vector3(792f, 3.70f, 232f),
                new Vector3(760f, 3.05f, 266f),
                new Vector3(736f, 2.60f, 295f),
                new Vector3(704f, 2.60f, 295f),
                new Vector3(682f, 3.25f, 332f),
                new Vector3(655f, 3.80f, 365f),
                new Vector3(595f, 3.15f, 326f),
                new Vector3(555f, 2.80f, 329f),
                new Vector3(555f, 2.80f, 361f),
                new Vector3(485f, 4.50f, 455f),
                new Vector3(365f, 4.50f, 485f),
                new Vector3(309f, 3.20f, 435f),
                new Vector3(281f, 3.20f, 435f),
                new Vector3(175f, 6.20f, 445f),
                new Vector3(25f, 6.20f, 455f)
            },
            // 主城内部支路（双拱桥北 → 听雨廊桥北 → 醉仙楼 → 演武广场）
            new[]
            {
                new Vector3(555f, 2.80f, 361f),
                new Vector3(470f, 2.80f, 356f),
                new Vector3(415f, 4.20f, 390f),
                new Vector3(485f, 4.50f, 455f)
            },
            // 动线 E1：演武广场 → 北关断桥 → 残剑古冢 → 黑风匪寨
            new[]
            {
                new Vector3(485f, 4.50f, 455f),
                new Vector3(476f, 12.8f, 558f),
                new Vector3(465f, 23.5f, 642f),
                new Vector3(465f, 23.5f, 668f),
                new Vector3(425f, 35.8f, 720f),
                new Vector3(385f, 48.0f, 785f),
                new Vector3(490f, 62.5f, 835f),
                new Vector3(595f, 74.0f, 875f)
            },
            // 动线 F：西郊龙门驿站 ↔ 云栖茶园 ↔ 西岭望川亭 ↔ 残剑古冢
            new[]
            {
                new Vector3(175f, 6.20f, 445f),
                new Vector3(145f, 12.0f, 295f),
                new Vector3(138f, 16.5f, 445f),
                new Vector3(130f, 34.0f, 595f),
                new Vector3(255f, 41.5f, 690f),
                new Vector3(385f, 48.0f, 785f)
            },
            // 东北山谷步道：东门外 → 翠竹茶寮 → 翠微叠瀑 → 红枫悬栈 → 青云主刹
            new[]
            {
                new Vector3(655f, 3.80f, 365f),
                new Vector3(715f, 18.0f, 385f),
                new Vector3(785f, 28.0f, 465f),
                new Vector3(735f, 46.0f, 555f),
                new Vector3(805f, 59.0f, 605f),
                new Vector3(855f, 72.0f, 645f)
            },
            // 南北 1km 校验贯通支线（过听雨廊桥 B-TY）
            new[]
            {
                new Vector3(485f, 2.20f, 40f),
                new Vector3(485f, 2.80f, 220f),
                new Vector3(470f, 2.80f, 328f),
                new Vector3(470f, 2.80f, 356f),
                new Vector3(485f, 4.50f, 455f)
            }
        };

        // XZ 投影视图（兼容原有只读代码）
        public static readonly Vector2[][] MainRoads = BuildRoadProjections();

        static Vector2[][] BuildRoadProjections()
        {
            var arr = new Vector2[MainRoadPaths.Length][];
            for (int r = 0; r < MainRoadPaths.Length; r++)
            {
                var src = MainRoadPaths[r];
                var dst = new Vector2[src.Length];
                for (int i = 0; i < src.Length; i++)
                    dst[i] = new Vector2(src[i].x, src[i].z);
                arr[r] = dst;
            }
            return arr;
        }

        // 全部高武三段轻功飞檐/飞崖/交界飞桥落脚台（保留既有 25 块 + 新增 S-01..S-05）
        public static readonly QinggongPadSpec[] QinggongPads =
        {
            // 动线 C · 主城飞檐走壁环线
            new("C-01", "C", 415f, 390f, 18f, 16f, 24.0f),
            new("C-02", "C", 442f, 372f, 12f, 10f, 16.5f),
            new("C-03", "C", 470f, 355f, 14f, 10f, 11.2f),
            new("C-04", "C", 478f, 405f, 12f, 12f, 14.0f),
            new("C-05", "C", 485f, 455f, 16f, 12f, 16.0f),
            new("C-06", "C", 542f, 425f, 12f, 12f, 15.2f),
            new("C-07", "C", 598f, 395f, 12f, 12f, 18.2f),
            new("C-08", "C", 655f, 365f, 18f, 14f, 22.0f),

            // 动线 D · 招牌三段轻功飞崖登塔（+4.4m → +72m 塔座 / +83m 观景台）
            new("D-01", "D", 848f, 162f, 14f, 12f, 13.0f),
            new("D-02", "D", 846f, 196f, 12f, 12f, 21.5f),
            new("D-03", "D", 845f, 224f, 12f, 12f, 28.5f),
            new("D-04", "D", 844f, 248f, 18f, 14f, 34.0f),
            new("D-05", "D", 826f, 315f, 14f, 14f, 30.0f),
            new("D-06", "D", 804f, 390f, 14f, 14f, 26.5f),
            new("D-07", "D", 785f, 465f, 16f, 14f, 31.0f),
            new("D-08", "D", 764f, 504f, 12f, 12f, 39.0f),
            new("D-09", "D", 735f, 555f, 18f, 14f, 47.5f),
            new("D-10", "D", 772f, 584f, 12f, 12f, 56.5f),
            new("D-11", "D", 812f, 614f, 12f, 12f, 65.0f),
            new("D-12", "D", 855f, 645f, 20f, 20f, 73.0f),
            new("D-13", "D", 855f, 645f, 12f, 12f, 83.0f),

            // 动线 E2 · 青云古塔 → 东崖飞索轻功绕后 → 黑风匪寨烽火台
            new("E2-01", "E2", 792f, 702f, 14f, 14f, 75.5f),
            new("E2-02", "E2", 728f, 760f, 14f, 14f, 78.5f),
            new("E2-03", "E2", 662f, 818f, 14f, 14f, 81.5f),
            new("E2-04", "E2", 595f, 875f, 18f, 16f, 86.0f),

            // M3 主线 A1 · SE 临川—清溪交界走廊轻功飞桥/跃坡落脚台
            new("S-01", "S", 836f, 134f, 8.6f, 20f, 6.8f),   // P02 风雨廊桥瓦顶
            new("S-02", "S", 848f, 158f, 12f, 6f, 7.94f),    // P03 醉月楼二层观溪露台
            new("S-03", "S", 766f, 258f, 9f, 9f, 7.4f),      // 竹麓引道茶亭瓦顶（X=750/Z=250 视廊）
            new("S-04", "S", 720f, 318f, 10f, 8f, 6.8f),     // P06 运河石闸守闸亭屋顶
            new("S-05", "S", 655f, 344f, 10f, 10f, 11.5f)    // 东门外瓮城垛口台（跃向 C-08 东门顶 ΔY=10.5m）
        };

        // SE 临川中心 → 东门 → 交界石桥闸口 → 竹麓引道 → 清溪渡口 专项漫游路径
        public static readonly RouteWaypoint[] StitchCorridorWaypoints =
        {
            new("P09 演武广场", 485f, 455f, true),
            new("P08 引道北口", 555f, 372f, false),
            new("P08 双拱桥北", 555f, 361f, false),
            new("P08 双拱桥顶", 555f, 345f, true),
            new("P08 双拱桥南", 555f, 329f, false),
            new("P08 引道南口", 555f, 320f, false),
            new("城内南岸大道", 595f, 326f, false),
            new("P07 东城门箭楼", 655f, 365f, true),
            new("东郊引路拐点", 682f, 332f, false),
            new("P06 引道西口", 696f, 295f, false),
            new("P06 石桥西头", 704f, 295f, false),
            new("P06 迎客石桥", 720f, 295f, true),
            new("P06 石桥东头", 736f, 295f, false),
            new("四块交界竹麓", 760f, 266f, false),
            new("竹麓古道中段", 792f, 232f, false),
            new("清溪北麓引道", 828f, 194f, false),
            new("P03 清溪醉月楼", 848f, 162f, true),
            new("P02 引道北口", 836f, 152f, false),
            new("P02 廊桥北头", 836f, 146f, false),
            new("P02 风雨廊桥", 836f, 134f, true),
            new("P02 廊桥南头", 836f, 122f, false),
            new("P01 清溪渡口", 845f, 118f, true)
        };

        // 6 条典型验证动线（同步对齐桥头锚点，保持全部 22 处 POI 不变且最大 POI 间隔 ≤ 35s）
        public static readonly RouteSpec[] Routes =
        {
            new("A", "主线迎宾大道（清溪→东门→演武广场）", RunSpeed, false, 90f, 120f, new[]
            {
                new RouteWaypoint("P01 清溪渡口", 845, 118, true),
                new RouteWaypoint("P02 廊桥南头", 836, 122, false),
                new RouteWaypoint("P02 风雨廊桥", 836, 134, true),
                new RouteWaypoint("P02 廊桥北头", 836, 146, false),
                new RouteWaypoint("P03 清溪醉月楼", 848, 162, true),
                new RouteWaypoint("竹麓引道中段", 792, 232, false),
                new RouteWaypoint("四块交界处", 760, 266, false),
                new RouteWaypoint("P06 石桥东头", 736, 295, false),
                new RouteWaypoint("P06 东郊石桥", 720, 295, true),
                new RouteWaypoint("P06 石桥西头", 704, 295, false),
                new RouteWaypoint("东门外引路", 682, 332, false),
                new RouteWaypoint("P07 东城门箭楼", 655, 365, true),
                new RouteWaypoint("城内南岸大道", 595, 326, false),
                new RouteWaypoint("P08 双拱桥南", 555, 329, false),
                new RouteWaypoint("P08 双拱石桥", 555, 345, true),
                new RouteWaypoint("P08 双拱桥北", 555, 361, false),
                new RouteWaypoint("P09 演武广场", 485, 455, true)
            }),
            new("B", "东西大贯通官道（渡口→主城→龙门驿→西关）", RunSpeed, false, 155f, 195f, new[]
            {
                new RouteWaypoint("P01 清溪渡口", 845, 118, true),
                new RouteWaypoint("P02 廊桥南头", 836, 122, false),
                new RouteWaypoint("P02 风雨廊桥", 836, 134, true),
                new RouteWaypoint("P02 廊桥北头", 836, 146, false),
                new RouteWaypoint("P03 清溪醉月楼", 848, 162, true),
                new RouteWaypoint("竹麓引道中段", 792, 232, false),
                new RouteWaypoint("四块交界处", 760, 266, false),
                new RouteWaypoint("P06 石桥东头", 736, 295, false),
                new RouteWaypoint("P06 东郊石桥", 720, 295, true),
                new RouteWaypoint("P06 石桥西头", 704, 295, false),
                new RouteWaypoint("东门外引路", 682, 332, false),
                new RouteWaypoint("P07 东城门箭楼", 655, 365, true),
                new RouteWaypoint("城内南岸大道", 595, 326, false),
                new RouteWaypoint("P08 双拱桥南", 555, 329, false),
                new RouteWaypoint("P08 双拱石桥", 555, 345, true),
                new RouteWaypoint("P08 双拱桥北", 555, 361, false),
                new RouteWaypoint("P09 演武广场", 485, 455, true),
                new RouteWaypoint("P11 百炼铸剑坊", 365, 485, true),
                new RouteWaypoint("P12 西门桥东", 309, 435, false),
                new RouteWaypoint("P12 西门石桥", 295, 435, true),
                new RouteWaypoint("P12 西门桥西", 281, 435, false),
                new RouteWaypoint("P17 龙门古驿站", 175, 445, true),
                new RouteWaypoint("西境关口", 25, 455, true)
            }),
            new("C", "主城飞檐走壁环线（三段屋顶轻功）", MountSpeed, true, 20f, 36f, new[]
            {
                new RouteWaypoint("P10 醉仙楼顶", 415, 390, true, 24.0f, true),
                new RouteWaypoint("临河屋脊", 442, 372, false, 16.5f, true),
                new RouteWaypoint("听雨廊桥顶", 470, 355, true, 11.2f, true),
                new RouteWaypoint("中街飞檐", 478, 405, false, 14.0f, true),
                new RouteWaypoint("P09 牌坊顶", 485, 455, true, 16.0f, true),
                new RouteWaypoint("东市屋顶", 542, 425, false, 15.2f, true),
                new RouteWaypoint("东街飞檐", 598, 395, false, 18.2f, true),
                new RouteWaypoint("P07 东门箭楼顶", 655, 365, true, 22.0f, true)
            }),
            new("D", "三段轻功飞崖登塔（+4m→+83m/塔尖98m）", QinggongClimbSpeed, true, 38f, 60f, new[]
            {
                new RouteWaypoint("P03 醉月楼顶", 848, 162, true, 13.0f, true),
                new RouteWaypoint("竹崖岩台", 846, 196, false, 21.5f, true),
                new RouteWaypoint("飞瀑岩台", 845, 224, false, 28.5f, true),
                new RouteWaypoint("P05 青云初刹", 844, 248, true, 34.0f, true),
                new RouteWaypoint("翠竹岭台", 826, 315, false, 30.0f, true),
                new RouteWaypoint("P13 谷口峭壁", 804, 390, true, 26.5f, true),
                new RouteWaypoint("P14 翠微叠瀑", 785, 465, true, 31.0f, true),
                new RouteWaypoint("水帘中台", 764, 504, false, 39.0f, true),
                new RouteWaypoint("P15 红枫悬栈", 735, 555, true, 47.5f, true),
                new RouteWaypoint("绝壁一级台", 772, 584, false, 56.5f, true),
                new RouteWaypoint("山门二级台", 812, 614, false, 65.0f, true),
                new RouteWaypoint("P16 古塔基座", 855, 645, true, 73.0f, true)
            }),
            new("E1", "北伐挑寨·正面强攻（广场→北关→剑冢→黑风寨）", RunSpeed, false, 88f, 120f, new[]
            {
                new RouteWaypoint("P09 演武广场", 485, 455, true),
                new RouteWaypoint("北街坊口", 476, 558, true),
                new RouteWaypoint("P20 北关桥南口", 465, 642, false),
                new RouteWaypoint("P20 北关断桥", 465, 655, true),
                new RouteWaypoint("P20 北关桥北口", 465, 668, false),
                new RouteWaypoint("北峡险道", 425, 720, false),
                new RouteWaypoint("P21 残剑古冢", 385, 785, true),
                new RouteWaypoint("黑风前哨", 490, 835, true),
                new RouteWaypoint("P22 黑风匪寨", 595, 875, true)
            }),
            new("E2", "北伐挑寨·东崖轻功绕后（古塔→飞崖空降烽火台）", QinggongClimbSpeed, true, 22f, 38f, new[]
            {
                new RouteWaypoint("P16 青云古塔", 855, 645, true, 73.0f, true),
                new RouteWaypoint("东崖孤峰一", 792, 702, false, 75.5f, true),
                new RouteWaypoint("断崖索桥二", 728, 760, false, 78.5f, true),
                new RouteWaypoint("后山隐崖三", 662, 818, false, 81.5f, true),
                new RouteWaypoint("P22 北崖烽火台", 595, 875, true, 86.0f, true)
            }),
            new("F", "西郊田园与护镖环线（西门→驿站→茶园→望川亭→剑冢）", RunSpeed, false, 138f, 175f, new[]
            {
                new RouteWaypoint("P12 西门石桥", 295, 435, true),
                new RouteWaypoint("P17 龙门古驿站", 175, 445, true),
                new RouteWaypoint("P18 云栖茶园", 145, 295, true),
                new RouteWaypoint("采茶村落微POI", 138, 445, true),
                new RouteWaypoint("P19 西岭望川亭", 130, 595, true),
                new RouteWaypoint("官道伏击点微POI", 255, 690, true),
                new RouteWaypoint("P21 残剑古冢", 385, 785, true)
            })
        };

        public static string ChunkCode(int col, int row) => $"M-{col}{row}";
    }
}
