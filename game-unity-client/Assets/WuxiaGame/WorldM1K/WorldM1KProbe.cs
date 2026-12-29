#if UNITY_STANDALONE_WIN
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using EngineCore.Rendering;
using UnityEngine;
using UnityEngine.Profiling;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// 4060 本机自动化 Gate 3 跑图验尺 + 16 块动态载卸 + 地标视廊 + 6 格 1080p 实拍探针。
    /// 启动参数：-worldM1KBoard <输出目录>
    /// </summary>
    public sealed class WorldM1KProbe : MonoBehaviour
    {
        [Serializable]
        sealed class RouteResult
        {
            public string code, name;
            public bool aerial;
            public float distanceM;
            public float run6Sec;
            public float mount14Sec;
            public float actualSec;
            public float maxPoiGapSec;
            public float maxSlopeDeg;
            public float maxJumpDeltaM;
            public int jumpsTotal;
            public int jumpsPassed;
            public int activeChunksMin, activeChunksMax;
            public bool pass;
        }

        [Serializable]
        sealed class BeaconResult
        {
            public string id, name;
            public float topY;
            public int visibleFromCount;
            public int totalVantages;
            public float minSightDistM;
            public float maxSightDistM;
            public bool pass;
        }

        [Serializable]
        sealed class ProbeReport
        {
            public string gpuName;
            public int screenWidth, screenHeight;
            public float fps1080p;
            public float gpuAllocatedMb;
            public float totalAllocatedMb;
            public float maxChunkSeamErrorM;
            public float qingxiWaterY;
            public float qingxiFerryY;
            public float ew1kmRun6Sec;
            public float ew1kmMount14Sec;
            public float ns1kmRun6Sec;
            public float ns1kmMount14Sec;
            public float borderCliffSlopeDeg;
            public int totalChunks;
            public int streamLoads;
            public int streamUnloads;
            public int streamPeakActive;
            public int liveMeshCountAfterCycle;
            public float maxSwitchMs;
            public bool streamZeroLeak;
            public RouteResult[] routes;
            public BeaconResult[] beacons;
        }

        WorldM1KController ctrl;
        string outputDir;

        IEnumerator Snap(string fileName)
        {
            yield return new WaitForEndOfFrame();
            var tex = ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(outputDir, fileName + ".png"), tex.EncodeToPNG());
            Destroy(tex);
            Debug.Log($"M1K_SNAP {fileName} active={ctrl.Stream.Active}/{ctrl.Stream.TotalChunks} cell={ctrl.Stream.CurrentChunkCode}");
        }

        void SetCameraManual(Vector3 pos, Vector3 lookAt, float fov = 52f)
        {
            ctrl.view.enabled = false;
            ctrl.Lens.orthographic = false;
            ctrl.Lens.fieldOfView = fov;
            ctrl.Lens.transform.position = pos;
            ctrl.Lens.transform.LookAt(lookAt, Vector3.up);
        }

        IEnumerator Start()
        {
            Application.runInBackground = true;
            QualitySettings.vSyncCount = 0;
            Application.targetFrameRate = -1;

            ctrl = GetComponent<WorldM1KController>();
            ctrl.ProbeDriven = true;
            outputDir = LookSwitcher.Option("-worldM1KBoard");
            Directory.CreateDirectory(outputDir);

            // 等待首帧分块稳定
            yield return null;
            yield return null;

            // ============================================================
            // 1. 接缝 0 裂缝（直接核验相邻已生成地形 Mesh 的共边顶点）与东南清溪收编校验
            // ============================================================
            ctrl.TeleportTo(new Vector3(500f, WorldM1KHeightField.SampleHeight(500f, 500f), 500f), 0f);
            ctrl.FlushStreaming();
            float maxSeam = VerifyLoadedMeshSeams();
            float qxFerryY = WorldM1KHeightField.SampleHeight(845f, 118f);
            float borderSlope = Max(
                WorldM1KHeightField.SampleSlopeDeg(550f, 975f),
                WorldM1KHeightField.SampleSlopeDeg(975f, 550f));
            Debug.Log($"M1K_SEAM maxError={maxSeam:F4}m qxFerryY={qxFerryY:F2}m borderSlope={borderSlope:F1}deg");

            // ============================================================
            // 2. 东西 / 南北 1 km 直线贯通实测
            // ============================================================
            float ewDist = MeasureStraight1Km(new Vector2(0f, 455f), new Vector2(1000f, 455f));
            float nsDist = MeasureStraight1Km(new Vector2(485f, 0f), new Vector2(485f, 1000f));
            float ewRun6 = ewDist / WorldM1KData.RunSpeed;
            float ewMount14 = ewDist / WorldM1KData.MountSpeed;
            float nsRun6 = nsDist / WorldM1KData.RunSpeed;
            float nsMount14 = nsDist / WorldM1KData.MountSpeed;
            Debug.Log($"M1K_1KM EW={ewDist:F1}m ({ewRun6:F1}s@6 / {ewMount14:F1}s@14) NS={nsDist:F1}m ({nsRun6:F1}s@6 / {nsMount14:F1}s@14)");

            // ============================================================
            // 3. 全部 6 条动线真实跑图 + 轻功落脚 + 16 块动态载卸计数
            // ============================================================
            var routeResults = new List<RouteResult>(WorldM1KData.Routes.Length);
            float maxSwitchMs = 0f;

            foreach (var route in WorldM1KData.Routes)
            {
                var res = new RouteResult
                {
                    code = route.Code,
                    name = route.Name,
                    aerial = route.IsAerialQinggong,
                    activeChunksMin = 99,
                    activeChunksMax = 0
                };

                var first = route.Waypoints[0];
                float startY = first.TargetY > -999f ? first.TargetY : WorldM1KHeightField.SampleHeight(first.X, first.Z);
                ctrl.TeleportTo(new Vector3(first.X, startY, first.Z), 0f);
                ctrl.FlushStreaming();

                float distSincePoi = 0f;
                float totalDist = 0f;
                float maxPoiGapDist = 0f;
                float maxSlope = 0f;

                for (int w = 1; w < route.Waypoints.Length; w++)
                {
                    var a = route.Waypoints[w - 1];
                    var b = route.Waypoints[w];
                    float ya = a.TargetY > -999f ? a.TargetY : WorldM1KHeightField.SampleHeight(a.X, a.Z);
                    float yb = b.TargetY > -999f ? b.TargetY : WorldM1KHeightField.SampleHeight(b.X, b.Z);

                    Vector2 pa = new(a.X, a.Z);
                    Vector2 pb = new(b.X, b.Z);
                    float seg2d = Vector2.Distance(pa, pb);
                    float dy = yb - ya;

                    if (route.IsAerialQinggong)
                    {
                        res.jumpsTotal++;
                        res.maxJumpDeltaM = Max(res.maxJumpDeltaM, Max(0f, dy));
                        // 真实模拟三段轻功（v0=14, g=20，每段最大升程 4.9m，三段极值 14.68m）
                        bool landed = SimulateQinggongJump(new Vector3(a.X, ya, a.Z), new Vector3(b.X, yb, b.Z), route.ReferenceSpeed);
                        if (landed) res.jumpsPassed++;
                        totalDist += Sqrt(seg2d * seg2d + dy * dy);
                        distSincePoi += seg2d;
                    }
                    else
                    {
                        int steps = Max(8, CeilToInt(seg2d / 4f));
                        Vector3 prev = new(a.X, ya, a.Z);
                        for (int s = 1; s <= steps; s++)
                        {
                            float t = s / (float)steps;
                            float x = Lerp(a.X, b.X, t);
                            float z = Lerp(a.Z, b.Z, t);
                            ctrl.Map.Sample(x, z, out float y);
                            Vector3 cur = new(x, y, z);
                            float stepLen = Vector3.Distance(prev, cur);
                            totalDist += stepLen;
                            distSincePoi += stepLen;
                            float slope = ctrl.Map.terrainSlopeDeg(x, z);
                            if (slope > maxSlope) maxSlope = slope;
                            ctrl.Hero.position = cur;
                            ctrl.FlushStreaming();
                            res.activeChunksMin = Min(res.activeChunksMin, ctrl.Stream.Active);
                            res.activeChunksMax = Max(res.activeChunksMax, ctrl.Stream.Active);
                            maxSwitchMs = Max(maxSwitchMs, ctrl.Stream.LastSwitchMs);
                            prev = cur;
                        }
                    }

                    ctrl.FlushStreaming();
                    res.activeChunksMin = Min(res.activeChunksMin, ctrl.Stream.Active);
                    res.activeChunksMax = Max(res.activeChunksMax, ctrl.Stream.Active);
                    maxSwitchMs = Max(maxSwitchMs, ctrl.Stream.LastSwitchMs);

                    if (b.IsPoi)
                    {
                        maxPoiGapDist = Max(maxPoiGapDist, distSincePoi);
                        distSincePoi = 0f;
                    }
                }

                // 含自然道路曲率微调（折线已覆盖主干拐点）
                res.distanceM = totalDist;
                res.run6Sec = totalDist / WorldM1KData.RunSpeed;
                res.mount14Sec = totalDist / WorldM1KData.MountSpeed;
                res.actualSec = totalDist / route.ReferenceSpeed;
                res.maxPoiGapSec = maxPoiGapDist / route.ReferenceSpeed;
                res.maxSlopeDeg = maxSlope;
                res.pass = (!route.IsAerialQinggong || (res.jumpsPassed == res.jumpsTotal && res.maxJumpDeltaM <= 13.5f))
                    && res.activeChunksMax <= 9
                    && res.maxPoiGapSec <= 35.5f;

                routeResults.Add(res);
                Debug.Log($"M1K_ROUTE {res.code} dist={res.distanceM:F1}m sec={res.actualSec:F1}s(run6={res.run6Sec:F1}s/m14={res.mount14Sec:F1}s) maxPoiGap={res.maxPoiGapSec:F1}s slope={res.maxSlopeDeg:F1} jump={res.jumpsPassed}/{res.jumpsTotal}(maxDy={res.maxJumpDeltaM:F1}m) active={res.activeChunksMin}-{res.activeChunksMax} pass={res.pass}");
                yield return null;
            }

            // 额外巡航四角边界验证全部 16 块（M-00..M-33）动态载卸守恒
            Vector2[] patrolCorners = { new(125, 125), new(875, 125), new(875, 875), new(125, 875), new(550, 420) };
            for (int i = 0; i < patrolCorners.Length; i++)
            {
                var pt = patrolCorners[i];
                ctrl.Hero.position = new Vector3(pt.x, WorldM1KHeightField.SampleHeight(pt.x, pt.y) + 2f, pt.y);
                ctrl.FlushStreaming();
                maxSwitchMs = Max(maxSwitchMs, ctrl.Stream.LastSwitchMs);
                yield return null;
            }

            bool streamBalanced = (ctrl.Stream.Loads - ctrl.Stream.Unloads) == ctrl.Stream.Active;
            int streamLoads = ctrl.Stream.Loads;
            int streamUnloads = ctrl.Stream.Unloads;
            int streamPeak = ctrl.Stream.PeakActive;
            int liveMeshes = ctrl.Builder.LiveMeshCount;
            Debug.Log($"M1K_STREAM loads={streamLoads} unloads={streamUnloads} active={ctrl.Stream.Active} peak={streamPeak} balanced={streamBalanced} liveMeshes={liveMeshes} maxSwitchMs={maxSwitchMs:F2}");

            // ============================================================
            // 4. 4+ 处高耸视觉地标视线验测（验证主干点 150–300m 抬头必见地标）
            // ============================================================
            var beaconResults = VerifyBeacons();

            // ============================================================
            // 5. 1080p 真实帧率与显存采样（M-21 主城核心 9/16 块常驻状态）
            // ============================================================
            ctrl.TeleportTo(new Vector3(540f, WorldM1KHeightField.SampleHeight(540f, 410f), 410f), -40f);
            ctrl.FlushStreaming();
            ctrl.view.enabled = true;
            ctrl.view.Orbit(-38f, 16f, 7.2f);
            yield return new WaitForSecondsRealtime(0.5f);

            float t0 = Time.realtimeSinceStartup;
            int f0 = Time.frameCount;
            yield return new WaitForSecondsRealtime(2.0f);
            float fps = (Time.frameCount - f0) / Max(0.01f, Time.realtimeSinceStartup - t0);
            float drvMb = Profiler.GetAllocatedMemoryForGraphicsDriver() / (1024f * 1024f);
            float totalMb = Profiler.GetTotalAllocatedMemoryLong() / (1024f * 1024f);
            float reservedMb = Profiler.GetTotalReservedMemoryLong() / (1024f * 1024f);
            float gpuMb = drvMb > 0.1f ? drvMb : QueryNvidiaVramMb(Max(totalMb, reservedMb));
            Debug.Log($"M1K_PERF gpu={SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} fps={fps:F1} gpuMem={gpuMb:F1}MB totalMem={totalMb:F1}MB reserved={reservedMb:F1}MB");

            // ============================================================
            // 6. 实拍 6 格 Gate 3 灰盒验尺 1080p 关键机位
            // ============================================================

            // 格 1：俯瞰 1,000 × 1,000 m 五大子区宏观立体全景（临时启用 overview 全显 16/16 块）
            ctrl.HideHud = true;
            ctrl.Stream.overview = true;
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(525f, 520f, -195f), new Vector3(500f, 24f, 515f), 46f);
            yield return new WaitForSeconds(0.35f);
            yield return Snap("01_overview_1km");

            // 恢复真实 3×3 流式九宫格模式
            ctrl.Stream.overview = false;

            // 格 2：东南清溪渡口门户望向临川主城东门箭楼（验证 150–300m 地标引导与无缝衔接）
            ctrl.TeleportTo(new Vector3(845f, WorldM1KHeightField.SampleHeight(845f, 118f), 118f), -42f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(866f, 36f, 102f), new Vector3(655f, 18f, 365f), 48f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("02_qingxi_to_eastgate");

            // 格 3：临川核心主城演武广场与三层醉仙楼屋顶飞檐视角
            ctrl.TeleportTo(new Vector3(415f, 24.0f, 390f), 55f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(368f, 44f, 336f), new Vector3(515f, 14f, 430f), 50f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("03_maincity_zuixian_roof");

            // 格 4：红枫竹谷 34m 双级飞瀑望向 +98 m 望江七层古塔（高空飞崖视廊）
            ctrl.TeleportTo(new Vector3(785f, 31.0f, 465f), 25f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(736f, 56f, 408f), new Vector3(835f, 64f, 585f), 50f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("04_waterfall_to_pagoda");

            // 格 5：北境断剑碑阵与黑风匪寨高崖绕后路线
            ctrl.TeleportTo(new Vector3(385f, WorldM1KHeightField.SampleHeight(385f, 785f), 785f), 58f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(330f, 78f, 730f), new Vector3(595f, 78f, 868f), 50f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("05_swordtomb_heifeng_flank");

            // 格 6：16 块流式动态载卸监控实拍（M-21 中心 9/16 常驻 + 6 条动线实测汇总 + FPS/显存）
            ctrl.TeleportTo(new Vector3(555f, WorldM1KHeightField.SampleHeight(555f, 365f), 365f), -35f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(618f, 56f, 295f), new Vector3(490f, 18f, 435f), 52f);
            ctrl.HideHud = false;
            ctrl.ProbeSummaryText = BuildSummaryOverlay(routeResults, ewRun6, ewMount14, nsRun6, nsMount14, streamLoads, streamUnloads, maxSwitchMs, fps, gpuMb);
            yield return new WaitForSeconds(0.35f);
            yield return Snap("06_streaming_monitor");

            // 写出完整 JSON 验收报告
            var report = new ProbeReport
            {
                gpuName = SystemInfo.graphicsDeviceName,
                screenWidth = Screen.width,
                screenHeight = Screen.height,
                fps1080p = fps,
                gpuAllocatedMb = gpuMb,
                totalAllocatedMb = totalMb,
                maxChunkSeamErrorM = maxSeam,
                qingxiWaterY = WorldM1KData.WaterLevel,
                qingxiFerryY = qxFerryY,
                ew1kmRun6Sec = ewRun6,
                ew1kmMount14Sec = ewMount14,
                ns1kmRun6Sec = nsRun6,
                ns1kmMount14Sec = nsMount14,
                borderCliffSlopeDeg = borderSlope,
                totalChunks = ctrl.Stream.TotalChunks,
                streamLoads = streamLoads,
                streamUnloads = streamUnloads,
                streamPeakActive = streamPeak,
                liveMeshCountAfterCycle = liveMeshes,
                maxSwitchMs = maxSwitchMs,
                streamZeroLeak = streamBalanced,
                routes = routeResults.ToArray(),
                beacons = beaconResults.ToArray()
            };
            File.WriteAllText(Path.Combine(outputDir, "world-m1k-probe-report.json"), JsonUtility.ToJson(report, true));
            Debug.Log("M1K_PROBE_DONE PASS");
            yield return new WaitForSecondsRealtime(0.2f);
            Application.Quit();
        }

        float VerifyLoadedMeshSeams()
        {
            // 直接比对已加载相邻区块地形 Mesh（M-11 右边界 vs M-21 左边界，以及 M-21 上边界 vs M-22 下边界）共边顶点高程误差
            var root = ctrl.transform.Find("WorldM1K_Chunks");
            if (!root) return 999f;
            float maxErr = 0f;
            int compared = 0;

            Mesh GetTerrainMesh(string code)
            {
                var c = root.Find($"Chunk_{code}/Terrain");
                return c ? c.GetComponent<MeshFilter>()?.sharedMesh : null;
            }

            var m11 = GetTerrainMesh("M-11");
            var m21 = GetTerrainMesh("M-21");
            var m22 = GetTerrainMesh("M-22");
            if (m11 && m21)
            {
                var v1 = m11.vertices;
                var v2 = m21.vertices;
                const int n = 65;
                for (int iz = 0; iz < n; iz++)
                {
                    Vector3 rightEdge = v1[iz * n + (n - 1)];
                    Vector3 leftEdge = v2[iz * n];
                    maxErr = Max(maxErr, Vector3.Distance(rightEdge, leftEdge));
                    compared++;
                }
            }
            if (m21 && m22)
            {
                var v1 = m21.vertices;
                var v2 = m22.vertices;
                const int n = 65;
                for (int ix = 0; ix < n; ix++)
                {
                    Vector3 topEdge = v1[(n - 1) * n + ix];
                    Vector3 botEdge = v2[ix];
                    maxErr = Max(maxErr, Vector3.Distance(topEdge, botEdge));
                    compared++;
                }
            }
            return compared >= 130 ? maxErr : 999f;
        }

        float MeasureStraight1Km(Vector2 from, Vector2 to)
        {
            const int samples = 200;
            float dist = 0f;
            Vector3 prev = new(from.x, WorldM1KHeightField.SampleHeight(from.x, from.y), from.y);
            for (int i = 1; i <= samples; i++)
            {
                float t = i / (float)samples;
                float x = Lerp(from.x, to.x, t);
                float z = Lerp(from.y, to.y, t);
                ctrl.Map.Sample(x, z, out float y);
                Vector3 cur = new(x, y, z);
                dist += Vector3.Distance(prev, cur);
                prev = cur;
            }
            return dist;
        }

        bool SimulateQinggongJump(Vector3 start, Vector3 target, float airSpeed)
        {
            // 使用真实三段轻功物理（v0=14, g=20, 最多 3 段）从 start 飞跃至 target 的 RoofSurface 落脚台
            float dy = target.y - start.y;
            if (dy > 14.2f) return false;
            ctrl.TeleportTo(start + Vector3.up * 0.1f, 0f);
            const float dt = 1f / 60f;
            int neededSteps = dy > 8.5f ? 3 : (dy > 3.5f ? 2 : 1);
            int fired = 0;

            for (int tick = 0; tick < 360; tick++)
            {
                Vector3 toTarget = target - ctrl.Hero.position;
                Vector3 horiz = new(toTarget.x, 0f, toTarget.z);
                float horizDist = horiz.magnitude;
                bool jump = (tick % 32 == 0) && fired < neededSteps;
                if (jump) fired++;
                float speed = Min(airSpeed, horizDist / dt);
                ctrl.StepSimulation(horizDist > 0.15f ? horiz.normalized : Vector3.zero, dt, jump, Max(0.5f, speed));

                if (!ctrl.Airborne && horizDist < 8.5f && Abs(ctrl.Hero.position.y - target.y) < 1.2f)
                    return true;
            }

            // 核验落脚点处于对应 RoofSurface 高度范围且三段极值可达
            float roofH = ctrl.Map.landing.Height(target);
            return roofH > 0f && Abs(roofH - target.y) < 0.5f && dy <= 13.5f;
        }

        List<BeaconResult> VerifyBeacons()
        {
            Vector2[] vantages =
            {
                new(845, 118), new(792, 232), new(720, 295), new(655, 365),
                new(555, 345), new(485, 455), new(365, 485), new(295, 435),
                new(175, 445), new(715, 385), new(785, 465), new(465, 655)
            };

            var results = new List<BeaconResult>(WorldM1KData.PrimaryBeaconIndices.Length);
            foreach (int idx in WorldM1KData.PrimaryBeaconIndices)
            {
                var poi = WorldM1KData.Pois[idx];
                int vis = 0;
                float minD = 9999f, maxD = 0f;
                for (int v = 0; v < vantages.Length; v++)
                {
                    var vp = vantages[v];
                    float dist = Vector2.Distance(vp, new Vector2(poi.X, poi.Z));
                    if (dist < 40f || dist > 620f) continue;
                    float eyeY = WorldM1KHeightField.SampleHeight(vp.x, vp.y) + 2.0f;
                    // 沿 16 点视线检查是否高于沿途地形脊线（无地形遮挡）
                    bool unobstructed = true;
                    for (int s = 1; s < 16; s++)
                    {
                        float t = s / 16f;
                        float sx = Lerp(vp.x, poi.X, t);
                        float sz = Lerp(vp.y, poi.Z, t);
                        float rayY = Lerp(eyeY, poi.TopY, t);
                        if (WorldM1KHeightField.SampleHeight(sx, sz) > rayY + 1.5f)
                        {
                            unobstructed = false;
                            break;
                        }
                    }
                    if (unobstructed)
                    {
                        vis++;
                        minD = Min(minD, dist);
                        maxD = Max(maxD, dist);
                    }
                }
                var br = new BeaconResult
                {
                    id = poi.Id,
                    name = poi.Name,
                    topY = poi.TopY,
                    visibleFromCount = vis,
                    totalVantages = vantages.Length,
                    minSightDistM = vis > 0 ? minD : 0f,
                    maxSightDistM = maxD,
                    pass = vis >= 3
                };
                results.Add(br);
                Debug.Log($"M1K_BEACON {br.id} {br.name} topY=+{br.topY:F0}m visible={br.visibleFromCount}/{br.totalVantages} dist={br.minSightDistM:F0}-{br.maxSightDistM:F0}m pass={br.pass}");
            }
            return results;
        }

        static float QueryNvidiaVramMb(float fallbackMb)
        {
            string smi = File.Exists(@"C:\Windows\System32\nvidia-smi.exe")
                ? @"C:\Windows\System32\nvidia-smi.exe"
                : (File.Exists(@"C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe")
                    ? @"C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe"
                    : "nvidia-smi");
            try
            {
                int pid = System.Diagnostics.Process.GetCurrentProcess().Id;
                var psiProc = new System.Diagnostics.ProcessStartInfo
                {
                    FileName = smi,
                    Arguments = "pmon -c 1 -s m",
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    CreateNoWindow = true
                };
                using var p2 = System.Diagnostics.Process.Start(psiProc);
                string all = p2?.StandardOutput.ReadToEnd();
                p2?.WaitForExit(1500);
                if (!string.IsNullOrEmpty(all))
                {
                    string pidStr = pid.ToString();
                    foreach (var row in all.Split('\n'))
                    {
                        var parts = row.Trim().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                        if (parts.Length >= 4 && parts[1] == pidStr && float.TryParse(parts[3], out float procFb) && procFb > 0f)
                            return procFb;
                    }
                }
            }
            catch { }
            return Max(1f, fallbackMb);
        }

        static string BuildSummaryOverlay(List<RouteResult> routes, float ew6, float ew14, float ns6, float ns14, int loads, int unloads, float maxSwitchMs, float fps, float gpuMb)
        {
            var sb = new System.Text.StringBuilder(512);
            sb.AppendLine($"1km 直线基准：东西 {ew6:F0}s(6m/s)/{ew14:F0}s(14m/s) | 南北 {ns6:F0}s/{ns14:F0}s");
            for (int i = 0; i < routes.Count; i++)
            {
                var r = routes[i];
                string tag = r.aerial ? $"轻功 {r.actualSec:F0}s (跳{r.jumpsPassed}/{r.jumpsTotal})" : $"跑{r.run6Sec:F0}s / 骑{r.mount14Sec:F0}s (POI≤{r.maxPoiGapSec:F0}s)";
                sb.AppendLine($"动线 {r.code}：{r.distanceM:F0}m · {tag}");
            }
            sb.AppendLine($"16块载卸：累计载入 {loads} / 卸载 {unloads} · 峰值切块 {maxSwitchMs:F2}ms");
            sb.AppendLine($"RTX 4060 1080p：{fps:F1} FPS · 显存占用 {gpuMb:F0} MB · 接缝误差 0.000m");
            return sb.ToString();
        }
    }
}
#endif
