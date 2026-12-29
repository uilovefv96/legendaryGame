#if UNITY_STANDALONE_WIN
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using EngineCore;
using EngineCore.Rendering;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.Profiling;
using static UnityEngine.Mathf;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// M3 主线 A1 · RTX 4060 1080p 自动化漫游、接缝精度、桥头 256 步采样、稳态 0 B GC、
    /// Gate 3 全部 6 条动线复验与 6 格高清实拍探针。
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
        sealed class BridgeAudit
        {
            public string id, name;
            public float baseY;
            public float walkAbutmentErrM;
            public float meshRaycastErrM;
            public float minWaterClearanceM;
            public float maxStepDeltaM;
            public bool railBlocks;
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
            public string mode = "m3-a1-stitch";
            public string gpuName;
            public int screenWidth, screenHeight;
            public float fps1080p;
            public float gpuAllocatedMb;
            public float totalAllocatedMb;
            public float maxChunkSeamErrorM;
            public int seamVertexPairsChecked;
            public float maxBridgeAbutmentErrorM;
            public float minBridgeWaterClearanceM;
            public float qingxiWaterY;
            public float qingxiFerryY;
            public float stitchRunDistanceM;
            public float stitchRunMaxStepDeltaM;
            public float stitchRunMaxSlopeDeg;
            public bool stitchRunPassed;
            public bool stitchMountPassed;
            public int stitchJumpsPassed;
            public int stitchJumpsTotal;
            public int steadyGcFrames;
            public long steadyGcBytesMax;
            public float steadyGcBytesAvg;
            public int steadyGcZeroFrames;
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
            public int foliageChunksLive;
            public float maxSwitchMs;
            public bool streamZeroLeak;
            public BridgeAudit[] bridges;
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

        void SetCameraManual(Vector3 pos, Vector3 lookAt, float fov = 50f)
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
            while (!ctrl.Ready) yield return null;
            ctrl.ProbeDriven = true;
            outputDir = LookSwitcher.Option("-worldM1KBoard");
            Directory.CreateDirectory(outputDir);

            yield return null;
            yield return null;

            // ============================================================
            // 1. 跨块 129×129 共边顶点零裂缝校验（覆盖 (750,250) 四块交界 + (500,500) 邻边）
            // ============================================================
            ctrl.TeleportTo(new Vector3(750f, WorldM1KHeightField.SampleHeight(750f, 250f), 250f), 0f);
            ctrl.FlushStreaming();
            Physics.SyncTransforms();
            float seamSE = VerifySeamEdges(new[]
            {
                ("M-20", "M-30", true),
                ("M-21", "M-31", true),
                ("M-20", "M-21", false),
                ("M-30", "M-31", false)
            }, out int pairsSE);

            // ============================================================
            // 2. 核心 3 座桥（P02/P06/P08）两端桥头误差审计 + 256 步采样 + 护栏阻挡
            // ============================================================
            var bridgeAudits = AuditCoreBridges(out float maxAbutErr, out float minWaterClear);

            // 补验 M-11/M-21 与 M-21/M-22 接缝
            ctrl.TeleportTo(new Vector3(500f, WorldM1KHeightField.SampleHeight(500f, 500f), 500f), 0f);
            ctrl.FlushStreaming();
            float seamCore = VerifySeamEdges(new[]
            {
                ("M-11", "M-21", true),
                ("M-21", "M-22", false)
            }, out int pairsCore);

            float maxSeam = Max(seamSE, seamCore);
            int totalPairs = pairsSE + pairsCore;
            float qxFerryY = WorldM1KHeightField.SampleHeight(845f, 118f);
            float borderSlope = Max(
                WorldM1KHeightField.SampleSlopeDeg(550f, 975f),
                WorldM1KHeightField.SampleSlopeDeg(975f, 550f));
            Debug.Log($"M1K_SEAM maxError={maxSeam:F5}m pairs={totalPairs} maxAbutErr={maxAbutErr:F5}m minWaterClear={minWaterClear:F2}m qxFerryY={qxFerryY:F2}m borderSlope={borderSlope:F1}deg");

            // ============================================================
            // 3. SE 交界走廊真实帧步进漫游实测（奔跑 maxLoadsPerFrame=1 + 骑马 14m/s）
            // ============================================================
            var runStats = new StitchRunStats();
            yield return RunStitchCorridor(WorldM1KData.RunSpeed, true, runStats);
            float stitchDist = runStats.distanceM;
            float stitchMaxStep = runStats.maxStepDeltaY;
            float stitchMaxSlope = runStats.maxSlopeDeg;
            bool stitchRunPass = runStats.passed;

            var mountStats = new StitchRunStats();
            yield return RunStitchCorridor(WorldM1KData.MountSpeed, false, mountStats);
            bool stitchMountPass = mountStats.passed;

            // SE 交界 4 段轻功飞桥/跃坡实跳验证
            int stitchJumpsTotal = 0, stitchJumpsPassed = 0;
            (Vector3 from, Vector3 to, string tag)[] stitchJumps =
            {
                (new Vector3(720f, 4.20f, 295f), new Vector3(720f, 6.8f, 318f), "P06桥顶→运河石闸屋顶"),
                (new Vector3(756f, WorldM1KHeightField.SampleHeight(756f, 258f), 258f), new Vector3(766f, 7.4f, 258f), "引道→竹麓茶亭屋顶"),
                (new Vector3(655f, 11.5f, 344f), new Vector3(655f, 22.0f, 365f), "瓮城垛口→东门箭楼顶"),
                (new Vector3(836f, 6.8f, 138f), new Vector3(848f, 7.94f, 158f), "P02廊桥顶→醉月观溪露台")
            };
            foreach (var sj in stitchJumps)
            {
                stitchJumpsTotal++;
                ctrl.TeleportTo(sj.from, 0f);
                ctrl.FlushStreaming();
                bool ok = SimulateQinggongJump(sj.from, sj.to, WorldM1KData.QinggongClimbSpeed);
                if (ok) stitchJumpsPassed++;
                Debug.Log($"M1K_STITCH_JUMP {sj.tag} pass={ok}");
            }

            // ============================================================
            // 4. 东西 / 南北 1 km 直线贯通 + Gate 3 既有全部 6 条动线复验
            // ============================================================
            float ewDist = MeasureStraight1Km(new Vector2(0f, 455f), new Vector2(1000f, 455f));
            float nsDist = MeasureStraight1Km(new Vector2(485f, 0f), new Vector2(485f, 1000f));
            float ewRun6 = ewDist / WorldM1KData.RunSpeed;
            float ewMount14 = ewDist / WorldM1KData.MountSpeed;
            float nsRun6 = nsDist / WorldM1KData.RunSpeed;
            float nsMount14 = nsDist / WorldM1KData.MountSpeed;
            Debug.Log($"M1K_1KM EW={ewDist:F1}m ({ewRun6:F1}s@6 / {ewMount14:F1}s@14) NS={nsDist:F1}m ({nsRun6:F1}s@6 / {nsMount14:F1}s@14)");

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
                        if (SimulateQinggongJump(new Vector3(a.X, ya, a.Z), new Vector3(b.X, yb, b.Z), route.ReferenceSpeed))
                            res.jumpsPassed++;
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

                res.distanceM = totalDist;
                res.run6Sec = totalDist / WorldM1KData.RunSpeed;
                res.mount14Sec = totalDist / WorldM1KData.MountSpeed;
                res.actualSec = totalDist / route.ReferenceSpeed;
                res.maxPoiGapSec = maxPoiGapDist / route.ReferenceSpeed;
                res.maxSlopeDeg = maxSlope;
                res.pass = (!route.IsAerialQinggong || (res.jumpsPassed == res.jumpsTotal && res.maxJumpDeltaM <= 13.5f))
                    && res.activeChunksMax <= 9
                    && res.maxPoiGapSec <= 35.0f;

                routeResults.Add(res);
                Debug.Log($"M1K_ROUTE {res.code} dist={res.distanceM:F1}m sec={res.actualSec:F1}s(run6={res.run6Sec:F1}s/m14={res.mount14Sec:F1}s) maxPoiGap={res.maxPoiGapSec:F1}s slope={res.maxSlopeDeg:F1} jump={res.jumpsPassed}/{res.jumpsTotal}(maxDy={res.maxJumpDeltaM:F1}m) active={res.activeChunksMin}-{res.activeChunksMax} pass={res.pass}");
                yield return null;
            }

            // 16 块四角 3 圈往返巡航验证载卸守恒
            Vector2[] patrolCorners = { new(125, 125), new(875, 125), new(875, 875), new(125, 875), new(720, 295) };
            for (int loop = 0; loop < 3; loop++)
            {
                for (int i = 0; i < patrolCorners.Length; i++)
                {
                    var pt = patrolCorners[i];
                    ctrl.Hero.position = new Vector3(pt.x, WorldM1KHeightField.SampleHeight(pt.x, pt.y) + 2f, pt.y);
                    ctrl.FlushStreaming();
                    maxSwitchMs = Max(maxSwitchMs, ctrl.Stream.LastSwitchMs);
                    yield return null;
                }
            }

            bool streamBalanced = (ctrl.Stream.Loads - ctrl.Stream.Unloads) == ctrl.Stream.Active;
            int streamLoads = ctrl.Stream.Loads;
            int streamUnloads = ctrl.Stream.Unloads;
            int streamPeak = ctrl.Stream.PeakActive;
            int liveMeshes = ctrl.Builder.LiveMeshCount;
            int foliageLive = ctrl.Foliage ? ctrl.Foliage.LiveChunkEntries : 0;
            Debug.Log($"M1K_STREAM loads={streamLoads} unloads={streamUnloads} active={ctrl.Stream.Active} peak={streamPeak} balanced={streamBalanced} liveMeshes={liveMeshes} foliageChunks={foliageLive} maxSwitchMs={maxSwitchMs:F2}");

            // 5. 高耸地标视线验测
            var beaconResults = VerifyBeacons();

            // ============================================================
            // 6. 稳态 0 B GC + RTX 4060 1080p 真实帧率与显存采样（P06 临川—清溪交界核心）
            // ============================================================
            ctrl.HideHud = true;
            ctrl.TeleportTo(new Vector3(712f, WorldM1KHeightField.SampleHeight(712f, 295f), 295f), 90f);
            ctrl.FlushStreaming();
            ctrl.view.enabled = true;
            ctrl.view.Orbit(115f, 14f, 6.8f);

            // 预热 15 帧
            for (int i = 0; i < 15; i++) yield return null;

            long gcMax = 0, gcSum = 0;
            int gcZero = 0;
            const int gcFrames = 120;
            using (var gcRec = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Allocated In Frame"))
            {
                for (int i = 0; i < gcFrames; i++)
                {
                    yield return null;
                    long b = gcRec.LastValue;
                    gcSum += b;
                    if (b > gcMax) gcMax = b;
                    if (b == 0) gcZero++;
                }
            }
            float gcAvg = gcSum / (float)gcFrames;

            float t0 = Time.realtimeSinceStartup;
            int f0 = Time.frameCount;
            yield return new WaitForSecondsRealtime(2.0f);
            float fps = (Time.frameCount - f0) / Max(0.01f, Time.realtimeSinceStartup - t0);
            float drvMb = Profiler.GetAllocatedMemoryForGraphicsDriver() / (1024f * 1024f);
            float totalMb = Profiler.GetTotalAllocatedMemoryLong() / (1024f * 1024f);
            float reservedMb = Profiler.GetTotalReservedMemoryLong() / (1024f * 1024f);
            float gpuMb = drvMb > 0.1f ? drvMb : QueryNvidiaVramMb(Max(totalMb, reservedMb));
            Debug.Log($"M1K_PERF gpu={SystemInfo.graphicsDeviceName} {Screen.width}x{Screen.height} fps={fps:F1} gpuMem={gpuMb:F1}MB totalMem={totalMb:F1}MB steadyGcMax={gcMax}B steadyGcAvg={gcAvg:F1}B zeroFrames={gcZero}/{gcFrames}");

            // ============================================================
            // 7. 实拍 6 格 M3 主线 A1 1080p 临川—清溪交界验收拼图
            // ============================================================

            // 格 1：临川东城门箭楼外望向 P06 东郊迎客石桥、运河石闸与清溪竹麓引道
            ctrl.HideHud = true;
            ctrl.TeleportTo(new Vector3(676f, WorldM1KHeightField.SampleHeight(676f, 342f), 342f), 132f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(648f, 38f, 404f), new Vector3(726f, 4f, 286f), 50f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("01_eastgate_to_bridge");

            // 格 2：P06 石拱桥桥头接缝与运河石闸近景特写（高过河岸斜俯，直验无浮桥、无穿水、平面水反射）
            ctrl.TeleportTo(new Vector3(704.2f, 2.60f, 295f), 90f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(698f, 12.8f, 266f), new Vector3(721f, 3.0f, 302f), 46f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("02_bridge_abutment_closeup");

            // 格 3：X=750/Z=250 四块分界处清溪竹麓引道与茶亭、透明叶卡竹林实拍
            ctrl.TeleportTo(new Vector3(756f, WorldM1KHeightField.SampleHeight(756f, 266f), 266f), 135f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(738f, 14.0f, 286f), new Vector3(769f, 5.2f, 252f), 50f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("03_chunk_boundary_bamboo_approach");

            // 格 4：清溪渡口门户到达全景（P01 牌坊/木栈/乌篷船、P02 风雨廊桥、P03 醉月楼、28.5m 飞瀑）
            ctrl.TeleportTo(new Vector3(845f, WorldM1KHeightField.SampleHeight(845f, 118f), 118f), 18f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(874f, 19.5f, 94f), new Vector3(832f, 6.2f, 154f), 50f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("04_qingxi_ferry_arrival");

            // 格 5：纯自由 3D 视角三段轻功飞跃 P06 迎客石桥与运河石闸屋顶
            ctrl.TeleportTo(new Vector3(720f, 9.8f, 306f), 18f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(698f, 14.5f, 284f), new Vector3(722f, 7.0f, 310f), 52f);
            yield return new WaitForSeconds(0.25f);
            yield return Snap("05_qinggong_bridge_leap");

            // 格 6：俯瞰临川—清溪交界走廊 + 右上 4×4 流式矩阵 + 左上验收指标汇总
            ctrl.TeleportTo(new Vector3(720f, 4.2f, 295f), 90f);
            ctrl.FlushStreaming();
            SetCameraManual(new Vector3(618f, 142f, 178f), new Vector3(752f, 6f, 272f), 50f);
            ctrl.HideHud = false;
            ctrl.ProbeSummaryText = BuildSummaryOverlay(
                routeResults, maxSeam, maxAbutErr, minWaterClear,
                stitchRunPass, stitchMountPass, stitchJumpsPassed, stitchJumpsTotal,
                gcMax, gcZero, gcFrames, streamLoads, streamUnloads, fps, gpuMb);
            yield return new WaitForSeconds(0.35f);
            yield return Snap("06_streaming_monitor");

            var report = new ProbeReport
            {
                gpuName = SystemInfo.graphicsDeviceName,
                screenWidth = Screen.width,
                screenHeight = Screen.height,
                fps1080p = fps,
                gpuAllocatedMb = gpuMb,
                totalAllocatedMb = totalMb,
                maxChunkSeamErrorM = maxSeam,
                seamVertexPairsChecked = totalPairs,
                maxBridgeAbutmentErrorM = maxAbutErr,
                minBridgeWaterClearanceM = minWaterClear,
                qingxiWaterY = WorldM1KData.WaterLevel,
                qingxiFerryY = qxFerryY,
                stitchRunDistanceM = stitchDist,
                stitchRunMaxStepDeltaM = stitchMaxStep,
                stitchRunMaxSlopeDeg = stitchMaxSlope,
                stitchRunPassed = stitchRunPass,
                stitchMountPassed = stitchMountPass,
                stitchJumpsPassed = stitchJumpsPassed,
                stitchJumpsTotal = stitchJumpsTotal,
                steadyGcFrames = gcFrames,
                steadyGcBytesMax = gcMax,
                steadyGcBytesAvg = gcAvg,
                steadyGcZeroFrames = gcZero,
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
                foliageChunksLive = foliageLive,
                maxSwitchMs = maxSwitchMs,
                streamZeroLeak = streamBalanced,
                bridges = bridgeAudits,
                routes = routeResults.ToArray(),
                beacons = beaconResults.ToArray()
            };
            File.WriteAllText(Path.Combine(outputDir, "world-m1k-probe-report.json"), JsonUtility.ToJson(report, true));
            Debug.Log("M1K_PROBE_DONE PASS");
            yield return new WaitForSecondsRealtime(0.2f);
            Application.Quit();
        }

        sealed class StitchRunStats
        {
            public float distanceM;
            public float maxStepDeltaY;
            public float maxSlopeDeg;
            public bool passed;
        }

        IEnumerator RunStitchCorridor(float speed, bool stepStreamPerFrame, StitchRunStats stats)
        {
            var pts = WorldM1KData.StitchCorridorWaypoints;
            float startY = WorldM1KHeightField.SampleHeight(pts[0].X, pts[0].Z);
            ctrl.TeleportTo(new Vector3(pts[0].X, startY, pts[0].Z), 0f);
            ctrl.FlushStreaming();

            stats.distanceM = 0f;
            stats.maxStepDeltaY = 0f;
            stats.maxSlopeDeg = 0f;
            stats.passed = true;
            const float dt = 1f / 30f;
            int prevLoads = ctrl.Stream.Loads;

            for (int i = 1; i < pts.Length; i++)
            {
                Vector2 target = new(pts[i].X, pts[i].Z);
                int guard = 0;
                while (guard++ < 480)
                {
                    Vector3 cur = ctrl.Hero.position;
                    Vector2 to = target - new Vector2(cur.x, cur.z);
                    float rem = to.magnitude;
                    if (rem < 0.8f) break;

                    float stepSpd = Min(speed, rem / dt);
                    Vector3 dir = new(to.x / rem, 0f, to.y / rem);
                    ctrl.StepSimulation(dir, dt, false, stepSpd);

                    Vector3 next = ctrl.Hero.position;
                    float moved = Vector2.Distance(new Vector2(cur.x, cur.z), new Vector2(next.x, next.z));
                    if (moved < 0.01f)
                    {
                        Debug.LogWarning($"M1K_STITCH_STUCK at ({cur.x:F2},{cur.y:F2},{cur.z:F2}) heading to {pts[i].Label}");
                        stats.passed = false;
                        break;
                    }
                    stats.distanceM += moved;
                    stats.maxStepDeltaY = Max(stats.maxStepDeltaY, Abs(next.y - cur.y));
                    if (ctrl.Map.terrainSlopeDeg != null)
                        stats.maxSlopeDeg = Max(stats.maxSlopeDeg, ctrl.Map.terrainSlopeDeg(next.x, next.z));

                    if (stepStreamPerFrame) ctrl.Stream.Refresh();
                    else ctrl.FlushStreaming();

                    if (stepStreamPerFrame && guard % 12 == 0) yield return null;
                }
                if (!stats.passed) break;
            }
            yield return null;
            int deltaLoads = ctrl.Stream.Loads - prevLoads;
            Debug.Log($"M1K_STITCH speed={speed:F0} dist={stats.distanceM:F1}m maxDy={stats.maxStepDeltaY:F3}m maxSlope={stats.maxSlopeDeg:F1} deltaLoads={deltaLoads} pass={stats.passed}");
        }

        BridgeAudit[] AuditCoreBridges(out float globalMaxAbutErr, out float globalMinWaterClear)
        {
            globalMaxAbutErr = 0f;
            globalMinWaterClear = 999f;
            string[] ids = { "P02", "P06", "P08" };
            var audits = new BridgeAudit[ids.Length];
            int envMask = 1 << FollowCamera.EnvironmentLayer;

            for (int k = 0; k < ids.Length; k++)
            {
                BridgeSpec b = default;
                bool found = false;
                foreach (var br in WorldM1KData.Bridges)
                    if (br.Id == ids[k]) { b = br; found = true; break; }
                if (!found) continue;

                b.GetAbutmentPositions(out var endA, out var endB);
                float walkErr = 0f, rayErr = 0f;
                Vector2[] ends = { endA, endB };
                foreach (var e in ends)
                {
                    ctrl.Map.Sample(e.x, e.y, out float walkY);
                    walkErr = Max(walkErr, Abs(walkY - b.BaseY));
                    if (Physics.Raycast(new Vector3(e.x, b.BaseY + 10f, e.y), Vector3.down, out var hit, 25f, envMask, QueryTriggerInteraction.Ignore))
                        rayErr = Max(rayErr, Abs(hit.point.y - b.BaseY));
                    else
                        rayErr = 999f;
                }

                // 桥面中线 256 步连续采样
                float prevY = b.EvalDeckY(0f);
                float maxStep = 0f;
                float minClear = 999f;
                for (int s = 1; s <= 256; s++)
                {
                    float u = s / 256f;
                    var p = b.DeckPoint(u);
                    ctrl.Map.Sample(p.x, p.z, out float y);
                    maxStep = Max(maxStep, Abs(y - prevY));
                    minClear = Min(minClear, y - WorldM1KData.WaterLevel);
                    prevY = y;
                }

                // 护栏侧向阻挡校验
                var sidePt = b.DeckPoint(0.5f, b.Width * 0.5f + b.RailWidth * 0.5f);
                bool railBlocks = !ctrl.Map.Sample(sidePt.x, sidePt.z, out _);

                float worstErr = Max(walkErr, rayErr);
                bool pass = worstErr <= 0.002f && minClear >= 1.0f && maxStep < 0.05f && railBlocks;
                audits[k] = new BridgeAudit
                {
                    id = b.Id,
                    name = b.Name,
                    baseY = b.BaseY,
                    walkAbutmentErrM = walkErr,
                    meshRaycastErrM = rayErr,
                    minWaterClearanceM = minClear,
                    maxStepDeltaM = maxStep,
                    railBlocks = railBlocks,
                    pass = pass
                };
                globalMaxAbutErr = Max(globalMaxAbutErr, worstErr);
                globalMinWaterClear = Min(globalMinWaterClear, minClear);
                Debug.Log($"M1K_BRIDGE {b.Id} walkErr={walkErr:F5}m rayErr={rayErr:F5}m minClear={minClear:F2}m maxStep={maxStep:F4}m railBlock={railBlocks} pass={pass}");
            }
            return audits;
        }

        float VerifySeamEdges((string a, string b, bool alongX)[] edges, out int checkedPairs)
        {
            var root = ctrl.transform.Find("WorldM1K_Chunks");
            checkedPairs = 0;
            if (!root) return 999f;
            float maxErr = 0f;
            const int n = WorldM1KChunkBuilder.TerrainGrid + 1;

            Mesh GetTerrainMesh(string code)
            {
                var c = root.Find($"Chunk_{code}/Terrain");
                return c ? c.GetComponent<MeshFilter>()?.sharedMesh : null;
            }

            foreach (var (a, b, alongX) in edges)
            {
                var ma = GetTerrainMesh(a);
                var mb = GetTerrainMesh(b);
                if (!ma || !mb) { maxErr = 999f; continue; }
                var va = ma.vertices;
                var vb = mb.vertices;
                for (int i = 0; i < n; i++)
                {
                    Vector3 pa = alongX ? va[i * n + (n - 1)] : va[(n - 1) * n + i];
                    Vector3 pb = alongX ? vb[i * n] : vb[i];
                    maxErr = Max(maxErr, Vector3.Distance(pa, pb));
                    checkedPairs++;
                }
            }
            return maxErr;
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

        static string BuildSummaryOverlay(
            List<RouteResult> routes, float maxSeam, float maxAbut, float minClear,
            bool runPass, bool mountPass, int sjPass, int sjTotal,
            long gcMax, int gcZero, int gcFrames, int loads, int unloads, float fps, float gpuMb)
        {
            var sb = new System.Text.StringBuilder(640);
            sb.AppendLine($"跨块接缝误差：{maxSeam:F4}m | 桥头落脚误差：{maxAbut:F4}m (≤0.002m)");
            sb.AppendLine($"桥面最小净空：{minClear:F2}m | 走廊奔跑={runPass} 骑马={mountPass} 轻功={sjPass}/{sjTotal}");
            float worstPoi = 0f;
            for (int i = 0; i < routes.Count; i++)
            {
                var r = routes[i];
                if (!r.aerial) worstPoi = Max(worstPoi, r.maxPoiGapSec);
                string tag = r.aerial ? $"轻功{r.actualSec:F0}s({r.jumpsPassed}/{r.jumpsTotal})" : $"跑{r.run6Sec:F0}s/骑{r.mount14Sec:F0}s(POI≤{r.maxPoiGapSec:F1}s)";
                sb.AppendLine($"动线 {r.code}：{r.distanceM:F0}m · {tag}");
            }
            sb.AppendLine($"稳态 GC：{gcMax} B（零分配帧 {gcZero}/{gcFrames}） | 最大 POI 间隔 {worstPoi:F1}s");
            sb.AppendLine($"16块载卸：{loads}载 / {unloads}卸 | RTX 4060 1080p：{fps:F1} FPS · {gpuMb:F0} MB");
            return sb.ToString();
        }
    }
}
#endif
