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
    /// Gate 2 审签真源（world-prototype-plan.md）的机读唯一事实源：
    /// M 级 1,000 × 1,000 m（4×4 块 250 m）、五大子区、22 处 POI、东南清溪 (+840,0,+160) 无缝收编与 6 条验尺动线。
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

        // 语义灰盒高区分度色板（一眼分清五大子区）
        public static readonly Color[] SubZoneGroundColors =
        {
            new(0.45f, 0.72f, 0.68f), // ① 翡翠浅青（清溪渡口）
            new(0.64f, 0.58f, 0.50f), // ② 暖赭灰（临川主城）
            new(0.28f, 0.52f, 0.36f), // ③ 苍翠绿（红枫竹谷）
            new(0.60f, 0.70f, 0.42f), // ④ 浅苔绿（西郊茶园）
            new(0.32f, 0.31f, 0.34f)  // ⑤ 深玄岩（北境剑冢与黑风寨）
        };

        public static readonly Color[] SubZoneBlockColors =
        {
            new(0.30f, 0.64f, 0.60f), // ① 清溪建筑
            new(0.72f, 0.62f, 0.49f), // ② 主城砖木建筑
            new(0.26f, 0.46f, 0.34f), // ③ 禅院山谷
            new(0.66f, 0.56f, 0.38f), // ④ 驿站茶亭
            new(0.36f, 0.30f, 0.32f)  // ⑤ 匪寨黑岩
        };

        public static readonly Color RoadColor = new(0.84f, 0.72f, 0.42f);
        public static readonly Color WaterColor = new(0.14f, 0.55f, 0.64f);
        public static readonly Color WaterfallColor = new(0.92f, 0.97f, 1.00f);
        public static readonly Color QinggongGoldColor = new(1.00f, 0.68f, 0.14f);
        public static readonly Color MapleAccentColor = new(0.82f, 0.28f, 0.18f);
        public static readonly Color BeaconFireColor = new(1.00f, 0.44f, 0.10f);

        // 全部 22 处编号 POI（坐标与海拔严格对齐 world-prototype-plan.md）
        public static readonly PoiSpec[] Pois =
        {
            // ① 清溪水岸渡口门户（无缝收编 S 级 (+840,0,+160)）
            new("P01", "清溪渡口牌坊/码头", SubZoneId.QingxiFerry, 845f, 118f, 1.85f, 13.5f, true),
            new("P02", "风雨廊桥", SubZoneId.QingxiFerry, 836f, 134f, 2.6f, 9.0f),
            new("P03", "清溪醉月楼", SubZoneId.QingxiFerry, 848f, 162f, 4.4f, 15.0f),
            new("P04", "听瀑亭与28.5m飞瀑", SubZoneId.QingxiFerry, 814f, 196f, 15.8f, 28.5f),
            new("P05", "青云初刹与钟亭", SubZoneId.QingxiFerry, 844f, 248f, 32.0f, 40.0f),

            // ② 临川清河核心古镇主城
            new("P06", "东郊迎客石桥", SubZoneId.LinchuanCity, 720f, 295f, 2.5f, 6.2f),
            new("P07", "临川东城门箭楼", SubZoneId.LinchuanCity, 655f, 365f, 3.8f, 22.0f, true),
            new("P08", "双拱石桥与运河画舫", SubZoneId.LinchuanCity, 555f, 345f, 2.8f, 7.8f),
            new("P09", "四柱牌坊与演武广场", SubZoneId.LinchuanCity, 485f, 455f, 4.5f, 16.0f, true),
            new("P10", "三层临水醉仙楼", SubZoneId.LinchuanCity, 415f, 390f, 4.2f, 24.0f, true),
            new("P11", "西市百炼铸剑坊", SubZoneId.LinchuanCity, 365f, 485f, 4.5f, 13.5f),
            new("P12", "临川西门护城石桥", SubZoneId.LinchuanCity, 295f, 435f, 3.4f, 16.0f),

            // ③ 红枫翠竹飞瀑山谷与崖顶青云主刹
            new("P13", "翠竹谷口茶寮", SubZoneId.MapleBambooValley, 715f, 385f, 18.0f, 25.0f),
            new("P14", "翠微双级叠瀑/水帘洞", SubZoneId.MapleBambooValley, 785f, 465f, 28.0f, 62.0f, true),
            new("P15", "红枫悬崖栈道/索桥", SubZoneId.MapleBambooValley, 735f, 555f, 46.0f, 53.0f),
            new("P16", "崖顶青云主刹/七层古塔", SubZoneId.MapleBambooValley, 855f, 645f, 72.0f, 98.0f, true),

            // ④ 西郊茶园梯田与官道古驿站
            new("P17", "龙门官道古驿站/拴马坪", SubZoneId.WestTeaPost, 175f, 445f, 6.2f, 18.5f),
            new("P18", "云栖茶园梯田/水车亭", SubZoneId.WestTeaPost, 145f, 295f, 12.0f, 21.5f),
            new("P19", "西岭古碑林/望川亭", SubZoneId.WestTeaPost, 130f, 595f, 34.0f, 44.5f, true),

            // ⑤ 北境乱石剑冢与黑风匪寨
            new("P20", "北关断桥险隘门楼", SubZoneId.NorthSwordHeifeng, 465f, 655f, 24.0f, 37.0f),
            new("P21", "残剑古冢与巨剑碑阵", SubZoneId.NorthSwordHeifeng, 385f, 785f, 48.0f, 66.0f),
            new("P22", "黑风匪寨聚义厅与烽火台", SubZoneId.NorthSwordHeifeng, 595f, 875f, 74.0f, 86.0f, true)
        };

        // 4 处核心推荐高耸视觉地标（用于 150–300m 视线验测）
        public static readonly int[] PrimaryBeaconIndices = { 6, 9, 13, 15, 21 }; // P07 东门箭楼, P10 醉仙楼, P14 双级叠瀑, P16 七层古塔(+98m), P22 黑风烽火台(+86m)

        // 主干官道折线（每段坡度受控 ≤ 18°，地表渲染清晰土黄宽带）
        public static readonly Vector2[][] MainRoads =
        {
            // 动线 A/B：清溪渡口 → 东郊桥 → 临川主城 → 西门 → 龙门驿站 → 西境关口
            new[]
            {
                new Vector2(845, 118), new Vector2(836, 134), new Vector2(848, 162),
                new Vector2(792, 232), new Vector2(720, 295), new Vector2(655, 365),
                new Vector2(555, 345), new Vector2(485, 455), new Vector2(365, 485),
                new Vector2(295, 435), new Vector2(175, 445), new Vector2(25, 455)
            },
            // 主城内部东西/南北支路（串联醉仙楼 P10 与广场 P09）
            new[]
            {
                new Vector2(555, 345), new Vector2(470, 355), new Vector2(415, 390),
                new Vector2(485, 455)
            },
            // 动线 E1：主城演武广场 → 北关断桥 → 残剑古冢 → 黑风匪寨
            new[]
            {
                new Vector2(485, 455), new Vector2(476, 558), new Vector2(465, 655),
                new Vector2(425, 720), new Vector2(385, 785), new Vector2(490, 835),
                new Vector2(595, 875)
            },
            // 动线 F：西郊龙门驿站 ↔ 云栖茶园 ↔ 西岭望川亭 ↔ 残剑古冢
            new[]
            {
                new Vector2(175, 445), new Vector2(145, 295), new Vector2(138, 445),
                new Vector2(130, 595), new Vector2(255, 690), new Vector2(385, 785)
            },
            // 东北山谷步道：东门外 → 翠竹茶寮 → 翠微叠瀑 → 红枫悬栈 → 青云主刹
            new[]
            {
                new Vector2(655, 365), new Vector2(715, 385), new Vector2(785, 465),
                new Vector2(735, 555), new Vector2(805, 605), new Vector2(855, 645)
            },
            // 南北 1km 校验贯通支线：南岸(500,30) → 主城 → 北境(500,970)
            new[]
            {
                new Vector2(485, 40), new Vector2(485, 220), new Vector2(485, 345), new Vector2(485, 455)
            }
        };

        // 全部高武三段轻功飞檐/飞崖落脚台（高亮橙金顶面，严格控制单跳垂直跨度 ≤ 11 m < 14.68 m 极值）
        public static readonly QinggongPadSpec[] QinggongPads =
        {
            // 动线 C · 主城飞檐走壁环线
            new("C-01", "C", 415f, 390f, 18f, 16f, 24.0f), // 醉仙楼三层屋顶
            new("C-02", "C", 442f, 372f, 12f, 10f, 16.5f), // 临河商肆屋脊
            new("C-03", "C", 470f, 355f, 14f, 10f, 11.2f), // 听雨廊桥顶
            new("C-04", "C", 478f, 405f, 12f, 12f, 14.0f), // 中街飞檐压脊
            new("C-05", "C", 485f, 455f, 16f, 12f, 16.0f), // 中心四柱牌坊顶
            new("C-06", "C", 542f, 425f, 12f, 12f, 15.2f), // 东市绸缎庄屋顶
            new("C-07", "C", 598f, 395f, 12f, 12f, 18.2f), // 东街酒肆二层檐
            new("C-08", "C", 655f, 365f, 18f, 14f, 22.0f), // 东城门箭楼顶

            // 动线 D · 招牌三段轻功飞崖登塔（+4.4m → +72m 塔座 / +83m 观景台）
            new("D-01", "D", 848f, 162f, 14f, 12f, 13.0f), // 清溪醉月楼屋顶
            new("D-02", "D", 846f, 196f, 12f, 12f, 21.5f), // 竹崖中段借力岩台
            new("D-03", "D", 845f, 224f, 12f, 12f, 28.5f), // 飞瀑东缘借力岩台
            new("D-04", "D", 844f, 248f, 18f, 14f, 34.0f), // 青云初刹屋顶露台
            new("D-05", "D", 826f, 315f, 14f, 14f, 30.0f), // 翠竹岭观云石台
            new("D-06", "D", 804f, 390f, 14f, 14f, 26.5f), // 谷口峭壁落脚台
            new("D-07", "D", 785f, 465f, 16f, 14f, 31.0f), // 翠微叠瀑潭岸飞台
            new("D-08", "D", 764f, 504f, 12f, 12f, 39.0f), // 叠瀑中级水帘岩台
            new("D-09", "D", 735f, 555f, 18f, 14f, 47.5f), // 红枫悬崖栈道主台
            new("D-10", "D", 772f, 584f, 12f, 12f, 56.5f), // 红枫绝壁飞崖一级台
            new("D-11", "D", 812f, 614f, 12f, 12f, 65.0f), // 青云山门前崖二级台
            new("D-12", "D", 855f, 645f, 20f, 20f, 73.0f), // 青云主刹七层古塔基座平台
            new("D-13", "D", 855f, 645f, 12f, 12f, 83.0f), // 古塔三层凌空观景檐

            // 动线 E2 · 青云古塔 → 东崖飞索轻功绕后 → 黑风匪寨烽火台
            new("E2-01", "E2", 792f, 702f, 14f, 14f, 75.5f), // 东崖孤峰跳台一
            new("E2-02", "E2", 728f, 760f, 14f, 14f, 78.5f), // 断崖索桥锚点台二
            new("E2-03", "E2", 662f, 818f, 14f, 14f, 81.5f), // 黑风后山隐秘崖台三
            new("E2-04", "E2", 595f, 875f, 18f, 16f, 86.0f)  // 北崖烽火台制高点
        };

        // 6 条典型验证动线（含 E1/E2 双解法）
        public static readonly RouteSpec[] Routes =
        {
            new("A", "主线迎宾大道（清溪→东门→演武广场）", RunSpeed, false, 90f, 115f, new[]
            {
                new RouteWaypoint("P01 清溪渡口", 845, 118, true),
                new RouteWaypoint("P02 风雨廊桥", 836, 134, true),
                new RouteWaypoint("P03 清溪醉月楼", 848, 162, true),
                new RouteWaypoint("东岸官道转折", 792, 232, false),
                new RouteWaypoint("P06 东郊石桥", 720, 295, true),
                new RouteWaypoint("P07 东城门箭楼", 655, 365, true),
                new RouteWaypoint("P08 双拱石桥", 555, 345, true),
                new RouteWaypoint("P09 演武广场", 485, 455, true)
            }),
            new("B", "东西大贯通官道（渡口→主城→龙门驿→西关）", RunSpeed, false, 155f, 185f, new[]
            {
                new RouteWaypoint("P01 清溪渡口", 845, 118, true),
                new RouteWaypoint("P02 风雨廊桥", 836, 134, true),
                new RouteWaypoint("P03 清溪醉月楼", 848, 162, true),
                new RouteWaypoint("东岸官道转折", 792, 232, false),
                new RouteWaypoint("P06 东郊石桥", 720, 295, true),
                new RouteWaypoint("P07 东城门箭楼", 655, 365, true),
                new RouteWaypoint("P08 双拱石桥", 555, 345, true),
                new RouteWaypoint("P09 演武广场", 485, 455, true),
                new RouteWaypoint("P11 百炼铸剑坊", 365, 485, true),
                new RouteWaypoint("P12 西门石桥", 295, 435, true),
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
                new RouteWaypoint("P20 北关断桥", 465, 655, true),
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
