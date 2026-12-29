using EngineCore.World;
using UnityEngine;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    public readonly struct WaystationSpec
    {
        public readonly int Index;
        public readonly string Id;
        public readonly string Name;
        public readonly string Subtitle;
        public readonly SubZoneId Zone;
        public readonly float X;
        public readonly float Z;
        public readonly float YawDeg;

        public WaystationSpec(int index, string id, string name, string subtitle, SubZoneId zone, float x, float z, float yawDeg)
        {
            Index = index;
            Id = id;
            Name = name;
            Subtitle = subtitle;
            Zone = zone;
            X = x;
            Z = z;
            YawDeg = yawDeg;
        }
    }

    /// <summary>
    /// 1 km M1K 大世界探索系统（零 GC）：
    /// - 全部 22 处 POI 探索发现判定、淡入淡出「地名解锁」横幅与进度统计；
    /// - 5 大子区驿站权威安全落点解析（M 键快传面板数据源）。
    /// </summary>
    public sealed class WorldM1KExploration
    {
        public const float DiscoveryRadiusM = 16.0f;
        public const float DiscoveryRadiusSq = DiscoveryRadiusM * DiscoveryRadiusM;
        public const float BannerFadeInSec = 0.35f;
        public const float BannerHoldSec = 2.40f;
        public const float BannerFadeOutSec = 0.55f;
        public const float BannerTotalSec = BannerFadeInSec + BannerHoldSec + BannerFadeOutSec;

        public static readonly WaystationSpec[] Waystations =
        {
            new(0, "W1", "清溪渡口", "东南水岸门户 · 区块 M-30", SubZoneId.QingxiFerry, 845.0f, 114.0f, 0f),
            new(1, "W2", "临川主城", "核心演武广场 · 区块 M-11", SubZoneId.LinchuanCity, 485.0f, 444.0f, 0f),
            new(2, "W3", "红枫竹谷", "翠微飞瀑山道 · 区块 M-31", SubZoneId.MapleBambooValley, 760.5f, 437.0f, 36f),
            new(3, "W4", "西郊茶驿", "龙门官道古驿 · 区块 M-01", SubZoneId.WestTeaPost, 192.0f, 444.0f, 270f),
            new(4, "W5", "北境匪寨", "黑风高崖营路 · 区块 M-23", SubZoneId.NorthSwordHeifeng, 535.0f, 852.0f, 68f)
        };

        readonly bool[] discovered;
        readonly int[] zoneTotals = new int[5];
        readonly int[] zoneFound = new int[5];
        readonly int[] bannerQueue;
        int queueHead, queueTail, queueCount;

        // 预分配静态文案表，确保运行态零 GC 字符串拼接
        readonly string[] progressLabels;
        readonly string[] bannerTitles;
        readonly string[] bannerSubs;
        public readonly string[] WaystationRowLabels = new string[5];
        public readonly string[] ZoneRatioLabels = new string[5];
        readonly string[] zoneRatioCache;

        float bannerTimer;
        int activeBannerIndex = -1;

        public int TotalCount => discovered.Length;
        public int DiscoveredCount { get; private set; }
        public string ProgressText => progressLabels[DiscoveredCount];
        public bool BannerActive => activeBannerIndex >= 0;
        public int CurrentBannerPoiIndex => activeBannerIndex;
        public string CurrentBannerTitle => activeBannerIndex >= 0 ? bannerTitles[activeBannerIndex] : "";
        public string CurrentBannerSubtitle => activeBannerIndex >= 0 ? bannerSubs[activeBannerIndex] : "";

        public float BannerAlpha
        {
            get
            {
                if (activeBannerIndex < 0) return 0f;
                if (bannerTimer < BannerFadeInSec) return Clamp01(bannerTimer / BannerFadeInSec);
                if (bannerTimer < BannerFadeInSec + BannerHoldSec) return 1f;
                float outT = (bannerTimer - BannerFadeInSec - BannerHoldSec) / BannerFadeOutSec;
                return Clamp01(1f - outT);
            }
        }

        public WorldM1KExploration()
        {
            var pois = WorldM1KData.Pois;
            int n = pois.Length;
            discovered = new bool[n];
            bannerQueue = new int[n];
            progressLabels = new string[n + 1];
            bannerTitles = new string[n];
            bannerSubs = new string[n];
            zoneRatioCache = new string[64];

            for (int i = 0; i <= n; i++)
                progressLabels[i] = $"探索进度 {i}/{n}";

            for (int i = 0; i < n; i++)
            {
                var p = pois[i];
                int z = (int)p.Zone;
                zoneTotals[z]++;
                bannerTitles[i] = $"地名解锁 · {p.Name}";
                bannerSubs[i] = $"{WorldM1KData.SubZoneNames[z]}  [{p.Id}]";
            }

            for (int i = 0; i < 5; i++)
            {
                WaystationRowLabels[i] = $"[{i + 1}]  {Waystations[i].Name}";
                UpdateZoneRatioLabel(i);
            }
        }

        void UpdateZoneRatioLabel(int z)
        {
            int f = zoneFound[z];
            int t = zoneTotals[z];
            int key = f * 8 + t;
            if (key < zoneRatioCache.Length && zoneRatioCache[key] != null)
            {
                ZoneRatioLabels[z] = zoneRatioCache[key];
                return;
            }
            string s = $"已探索 {f}/{t}";
            if (key < zoneRatioCache.Length) zoneRatioCache[key] = s;
            ZoneRatioLabels[z] = s;
        }

        public bool IsDiscovered(int poiIndex) =>
            poiIndex >= 0 && poiIndex < discovered.Length && discovered[poiIndex];

        public void ResetAll()
        {
            for (int i = 0; i < discovered.Length; i++) discovered[i] = false;
            for (int z = 0; z < 5; z++)
            {
                zoneFound[z] = 0;
                UpdateZoneRatioLabel(z);
            }
            DiscoveredCount = 0;
            queueHead = queueTail = queueCount = 0;
            activeBannerIndex = -1;
            bannerTimer = 0f;
        }

        public bool EvaluatePosition(Vector3 worldPos, float dt)
        {
            bool unlockedAny = false;
            var pois = WorldM1KData.Pois;
            float px = worldPos.x;
            float pz = worldPos.z;

            for (int i = 0; i < pois.Length; i++)
            {
                if (discovered[i]) continue;
                float dx = px - pois[i].X;
                float dz = pz - pois[i].Z;
                if (dx * dx + dz * dz <= DiscoveryRadiusSq)
                {
                    discovered[i] = true;
                    DiscoveredCount++;
                    int z = (int)pois[i].Zone;
                    zoneFound[z]++;
                    UpdateZoneRatioLabel(z);
                    EnqueueBanner(i);
                    unlockedAny = true;
                }
            }

            TickBanner(dt);
            return unlockedAny;
        }

        void EnqueueBanner(int poiIndex)
        {
            if (queueCount >= bannerQueue.Length) return;
            bannerQueue[queueTail] = poiIndex;
            queueTail = (queueTail + 1) % bannerQueue.Length;
            queueCount++;
        }

        void TickBanner(float dt)
        {
            if (activeBannerIndex < 0)
            {
                if (queueCount > 0)
                {
                    activeBannerIndex = bannerQueue[queueHead];
                    queueHead = (queueHead + 1) % bannerQueue.Length;
                    queueCount--;
                    bannerTimer = 0f;
                }
                return;
            }

            bannerTimer += dt;
            if (bannerTimer >= BannerTotalSec)
            {
                activeBannerIndex = -1;
                bannerTimer = 0f;
                if (queueCount > 0)
                {
                    activeBannerIndex = bannerQueue[queueHead];
                    queueHead = (queueHead + 1) % bannerQueue.Length;
                    queueCount--;
                }
            }
        }

        public void ForceShowBanner(int poiIndex, float atTimer = 0.85f)
        {
            if (poiIndex < 0 || poiIndex >= discovered.Length)
            {
                activeBannerIndex = -1;
                bannerTimer = 0f;
                queueHead = queueTail = queueCount = 0;
                return;
            }
            activeBannerIndex = poiIndex;
            bannerTimer = atTimer;
        }

        public static bool ResolveSafeLanding(WalkSurface map, float targetX, float targetZ, out Vector3 safePos, out float slopeDeg)
        {
            slopeDeg = 0f;
            if (map != null && map.Sample(targetX, targetZ, out float h))
            {
                safePos = new Vector3(targetX, h, targetZ);
                slopeDeg = map.terrainSlopeDeg != null ? map.terrainSlopeDeg(targetX, targetZ) : 0f;
                return true;
            }

            // 若目标点偶发紧贴障碍或坡缘，同心圆退让搜寻最近合法落点
            for (int r = 1; r <= 6; r++)
            {
                float radius = r * 1.5f;
                for (int k = 0; k < 12; k++)
                {
                    float ang = k * (PI * 2f / 12f);
                    float sx = targetX + Cos(ang) * radius;
                    float sz = targetZ + Sin(ang) * radius;
                    if (map != null && map.Sample(sx, sz, out float sy))
                    {
                        safePos = new Vector3(sx, sy, sz);
                        slopeDeg = map.terrainSlopeDeg != null ? map.terrainSlopeDeg(sx, sz) : 0f;
                        return true;
                    }
                }
            }

            float fallbackY = WorldM1KHeightField.SampleHeight(targetX, targetZ);
            safePos = new Vector3(targetX, Max(0.5f, fallbackY), targetZ);
            slopeDeg = WorldM1KHeightField.SampleSlopeDeg(targetX, targetZ);
            return false;
        }
    }
}
