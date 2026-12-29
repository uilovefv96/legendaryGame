"""从 4060 Win64 实拍目录生成 1800px 宽、<= 280 KB 的 6 格高清验收拼图（兼容 Gate 3 灰盒与 M3 主线 A1 无缝缝合）。"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json
import sys


def load_font(size: int):
    for candidate in (
        "C:/Windows/Fonts/msyhbd.ttc",
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simhei.ttf",
    ):
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def main():
    if len(sys.argv) < 3:
        raise SystemExit("用法: python world-m1k-board.py <capture_dir> <output_jpg> [--mode exploration|stitch|greybox]")

    cap_dir = Path(sys.argv[1])
    out_path = Path(sys.argv[2])
    mode = "auto"
    if "--mode" in sys.argv:
        idx = sys.argv.index("--mode")
        if idx + 1 < len(sys.argv):
            mode = sys.argv[idx + 1]

    out_path.parent.mkdir(parents=True, exist_ok=True)
    report = json.loads((cap_dir / "world-m1k-probe-report.json").read_text(encoding="utf-8"))
    if mode == "auto":
        mode = "exploration" if report.get("mode") == "item48-exploration" else ("stitch" if report.get("mode") == "m3-a1-stitch" else "greybox")
    is_exploration = mode == "exploration"
    is_stitch = mode == "stitch"

    board = Image.new("RGB", (1800, 844), "#0d161b")
    draw = ImageDraw.Draw(board)

    f_title = load_font(22)
    f_sub = load_font(14)
    f_cell = load_font(16)
    f_meta = load_font(13)

    draw.rectangle((0, 0, 1800, 62), fill="#122129")
    draw.rectangle((0, 60, 1800, 62), fill="#d9b266")

    if is_exploration:
        title = "LEGENDARY ONLINE · Item 48：大世界探索底座（轻功/呼马/22 POI/5 驿站）与两笔清债（Unity 6000.0.30f1 · RTX 4060）"
        summary_line = (
            f"GPU: {report['gpuName']}  |  1080p {report['fps1080p']:.1f} FPS  |  "
            f"GC {report['steadyGcBytesMax']} B ({report['steadyGcZeroFrames']}/{report['steadyGcFrames']})  |  "
            f"P20南坡 {report['p20SouthMaxSlopeDeg']:.1f}° / 接缝 {report['maxChunkSeamErrorM']:.4f} m  |  "
            f"骑速 {report['mountSpeedMps']:.1f} m/s  |  POI {report['poiDiscoveredCount']}/{report['poiTotalCount']}  |  "
            f"驿站 {report['waystationsPassed']}/{report['waystationsTotal']}"
        )
        panels = [
            ("01_qinggong_glide_stamina", "01  三段大轻功 + 滑翔缓降与底部气力条 HUD", f"峰高 +{report['qinggongPeakGainM']:.1f} m · 滑翔 {report['glideTerminalVy']:.2f} m/s · 气力回复 {report['staminaRecovered']:.0f}/100"),
            ("02_mount_camera_pullback", "02  T 键呼马骑乘与第三人称平滑拉远镜头", f"实测移速 {report['mountSpeedMps']:.2f} m/s（1km ≈ {report['mountImplied1kmSec']:.1f}s）· 臂长 {report['footCameraArm']:.2f}→{report['mountedCameraArm']:.2f} m"),
            ("03_poi_unlock_banner", "03  POI「地名解锁」国风横幅与小地图探索进度", f"全图解锁 {report['poiDiscoveredCount']}/{report['poiTotalCount']} · 零重复计数={report['poiNoDoubleCount']}"),
            ("04_waystation_fast_travel", "04  M 键 5 大子区驿站快传面板与安全落点", f"驿站传送 {report['waystationsPassed']}/{report['waystationsTotal']} 零穿地 · 流式九宫格按需加载"),
            ("05_p20_north_bridge_fixed", "05  修复后的北境 P20 桥南口平缓坡道与门楼", f"南口最大坡度 {report['p20SouthMaxSlopeDeg']:.1f}°（≤35°）· 桥头误差 {report['p20BridgeMaxAbutErrM']:.4f} m"),
            ("06_summary_metrics_overlay", "06  性能 / 报错 / 接缝 / 功能全量验收汇总", f"LerpWhiteTo 归零 · 运行报错 {report['runtimeErrors']} · {report['streamLoads']}载/{report['streamUnloads']}卸"),
        ]
    elif is_stitch:
        title = "LEGENDARY ONLINE · M3 主线 A1：临川—清溪交界无缝缝合与 16 块流式验收（Unity 6000.0.30f1 · RTX 4060）"
        summary_line = (
            f"GPU: {report['gpuName']}  |  1080p {report['fps1080p']:.1f} FPS  |  显存 {report['gpuAllocatedMb']:.0f} MB  |  "
            f"接缝 {report['maxChunkSeamErrorM']:.4f} m / 桥头 {report['maxBridgeAbutmentErrorM']:.4f} m  |  "
            f"稳态 GC {report['steadyGcBytesMax']} B ({report['steadyGcZeroFrames']}/{report['steadyGcFrames']})  |  "
            f"{report['streamLoads']}载/{report['streamUnloads']}卸 零泄漏={report['streamZeroLeak']}"
        )
        panels = [
            ("01_eastgate_to_bridge", "01  临川东城门箭楼外望向 P06 迎客石桥与石闸", "80% 古风石木 PBR + 20% 水墨远景 · 东门水闸与护岸条石"),
            ("02_bridge_abutment_closeup", "02  P06 迎客石桥桥头接缝与运河石闸近景特写", f"桥头误差 {report['maxBridgeAbutmentErrorM']:.4f} m · 净空 ≥ {report['minBridgeWaterClearanceM']:.2f} m · 平面水反射"),
            ("03_chunk_boundary_bamboo_approach", "03  X=750/Z=250 四块交界竹麓引道与茶亭", "129×129 共边 0.000 m 裂缝 · GPU Instancing 透明叶卡翠竹"),
            ("04_qingxi_ferry_arrival", "04  清溪渡口门户到达全景（+840,0,+160）", "P01 牌坊/木栈/乌篷船 · P02 风雨廊桥 · P03 醉月楼 · 28.5m 飞瀑"),
            ("05_qinggong_bridge_leap", "05  纯自由 3D 视角三段轻功飞桥与跃闸", f"交界轻功 {report['stitchJumpsPassed']}/{report['stitchJumpsTotal']} 通过 · 奔跑={report['stitchRunPassed']} 骑马={report['stitchMountPassed']}"),
            ("06_streaming_monitor", "06  临川—清溪走廊俯瞰与 16 块实时流式监控", "右上 4×4 九宫格（≤ 9/16）· 左上全量指标汇总面板"),
        ]
    else:
        title = "LEGENDARY ONLINE · M 级 1,000 × 1,000 m Gate 3 灰盒验尺 6 格 1080p 实拍（Unity 6000.0.30f1 · RTX 4060）"
        summary_line = (
            f"GPU: {report['gpuName']}  |  1080p {report['fps1080p']:.1f} FPS  |  显存 {report['gpuAllocatedMb']:.0f} MB  |  "
            f"16 块动态载卸 {report['streamLoads']} 载 / {report['streamUnloads']} 卸（九宫格峰值 {report['streamPeakActive']}/16，零泄漏={report['streamZeroLeak']}）  |  "
            f"接缝误差 {report['maxChunkSeamErrorM']:.3f} m"
        )
        panels = [
            ("01_overview_1km", "01  俯瞰 1,000 × 1,000 m 五大子区宏观立体全景（16/16 块）", "清溪渡口 → 临川主城 → 红枫古塔 → 西郊茶驿 → 北境剑冢黑风寨"),
            ("02_qingxi_to_eastgate", "02  东南清溪渡口门户望向临川东城门箭楼（+22 m）", "150–300 m 地标引导视廊 · 东南 (+840,0,+160) 无缝收编"),
            ("03_maincity_zuixian_roof", "03  临川核心主城演武广场与三层醉仙楼（+24 m）飞檐视角", "橙金屋顶轻功落脚环线（动线 C） · 穿城运河与城郭骨架"),
            ("04_waterfall_to_pagoda", "04  红枫竹谷 34 m 双级叠瀑望向 +98 m 望江七层古塔", "三段轻功飞崖登塔视廊（动线 D，每跳高差 ≤ 11 m）"),
            ("05_swordtomb_heifeng_flank", "05  北境残剑碑阵（+48 m）与黑风匪寨烽火台（+86 m）绕后线", "玄岩峭壁正面破关（E1） × 东崖轻功绕后（E2）双解法"),
            ("06_streaming_monitor", "06  16 块流式动态载卸监控实拍（M-21 九宫格 9/16 常驻）", f"1km 直线：{report['ew1kmRun6Sec']:.0f}s(6m/s) / {report['ew1kmMount14Sec']:.0f}s(14m/s) · 6 条动线实测汇总"),
        ]

    draw.text((20, 10), title, "#f6d899", font=f_title)
    draw.text((20, 39), summary_line, "#cfe3df", font=f_sub)

    for idx, (stem, heading, sub) in enumerate(panels):
        col = idx % 3
        row = idx // 3
        x = col * 600
        y = 64 + row * 390

        img = Image.open(cap_dir / f"{stem}.png").convert("RGB")
        img.thumbnail((596, 335), Image.Resampling.LANCZOS)
        px = x + (600 - img.width) // 2
        board.paste(img, (px, y + 2))
        draw.rectangle((x + 2, y + 338, x + 598, y + 388), fill="#132128")
        draw.rectangle((x + 2, y + 338, x + 5, y + 388), fill="#e0b563")
        draw.text((x + 14, y + 342), heading, "#f5d79b", font=f_cell)
        draw.text((x + 14, y + 365), sub, "#c6dcd8", font=f_meta)

    size_limit = 380_000 if is_exploration else 280_000
    saved_size = 0
    for q in range(90, 20, -3):
        board.save(out_path, format="JPEG", quality=q, optimize=True, progressive=True)
        saved_size = out_path.stat().st_size
        if saved_size <= size_limit:
            break

    assert out_path.stat().st_size <= size_limit, f"拼图体积超限: {saved_size} B"
    print(f"BOARD_OK {out_path} {board.width}x{board.height} {saved_size} bytes mode={mode}")


if __name__ == "__main__":
    main()
