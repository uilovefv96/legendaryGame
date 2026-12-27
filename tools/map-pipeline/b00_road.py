"""B00 城外官道 · 模块化工业管线母版脚本 V1（覆盖 c2_r0 ~ c3_r0，2048×1024）。

空间定位与美学基线（严格对齐 docs/大世界区块规划与双机总分工.md 与 A01/B01 写实古风影调）：
1. 西接 A01 古城东门出城官道，向东南宽阔延展并在中央官道岔口南折下接 B01 竹溪北桥头；
2. 宽阔夯土官道内置真实几何雕琢的两道自然微凹车辙（轨距 ~1.52m）+ 过渡散铺风化青石板；
3. 官道北侧完整搭建古风路边茶棚/驿亭（举折曲坡筒瓦飞檐 + 开放三开间木构 + 桌凳茶案茶坛 + 竹竿茶幌 + 暖绢灯笼）、
   拴马木桩与饮马槽、行商木货箱与酒坛、指路青石碑，南侧岔口以古道石灯点睛；
4. 100% 复用 tools/map-pipeline/kit/（真实 CC0 5 通道 PBR 材质 + 13 类照片扫描自然资产 + Parts + Canopy Gobo），
   与 B01 共享完全一致的 42° 正交视角、AgX Base Contrast 影调、西南暖阳与冷青天光；
5. 支持 --samples / --res-x / --res-y / --out / --save-blend / --passes，一键输出
   b00-beauty-2048.png、depth.png（16-bit）、height.png（2.5D 遮挡）与 light.png（脚点受光图）。
"""
from __future__ import annotations

import math
import random
import sys
import time
from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
ASSETS_ROOT = (REPO_ROOT.parent / "legendaryGame-assets").resolve()

if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from kit.arch_modules import (  # noqa: E402
    Parts,
    build_bamboo_grove_module,
    build_canopy_gobo_proxy,
)
from kit.asset_loader import CC0AssetLibrary  # noqa: E402
from kit.pbr_materials import (  # noqa: E402
    build_blended_terrain_material,
    build_pbr_material,
)
from kit.render_passes import (  # noqa: E402
    _make_camera_depth_material,
    _make_ground_light_receiver_material,
    _make_world_height_material,
    _render_override_pass,
)


# ---------------------------------------------------------------------------
# 1. 空间布局单一事实源（官道样条、双车辙、南折支路、茶棚/石碑/拴马桩/货箱/石灯坐标）
# ---------------------------------------------------------------------------
def _sample_catmull_rom(ctrl_pts: list[tuple[float, float]], subs_per_seg: int = 18) -> list[Vector]:
    """用 Catmull-Rom 样条平滑采样官道中心线，确保车辙与路肩无折角生硬感。"""
    pts = [Vector(p) for p in ctrl_pts]
    ext = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out: list[Vector] = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(subs_per_seg):
            t = k / subs_per_seg
            t2 = t * t
            t3 = t2 * t
            v = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(v)
    out.append(pts[-1])
    return out


# 主官道：西出 A01 古城东门 -> 官道北侧茶棚前广场 -> 向东南宽阔延伸（全程畅通无前景遮挡）
MAIN_ROAD_CTRL = [
    (-16.0, 1.45),
    (-11.0, 0.65),
    (-6.2, -0.75),
    (-1.6, -2.10),
    (3.8, -3.10),
    (9.4, -3.85),
    (16.0, -4.60),
]
# 南折支路：自中央官道岔口向南微西下接 B01 竹溪北桥头（落在 c2_r0 下边中左）
SOUTH_BRANCH_CTRL = [
    (-1.6, -2.10),
    (-2.45, -4.15),
    (-3.15, -6.50),
    (-3.75, -9.40),
    (-4.35, -12.80),
]

MAIN_ROAD_POLY = _sample_catmull_rom(MAIN_ROAD_CTRL, subs_per_seg=16)
SOUTH_BRANCH_POLY = _sample_catmull_rom(SOUTH_BRANCH_CTRL, subs_per_seg=14)

# 关键地标世界坐标（2048×1024 正交可视范围约 x∈[-11, 11], y∈[-7.6, 8.8]）
FORK_CENTER_2D = Vector((-1.6, -2.10))
TEA_PAVILION_ORIGIN_2D = Vector((2.15, 1.75))
TEA_PAVILION_ROT_Z = math.radians(-11.0)  # 顺沿官道微斜，正面 (-Y) 完整面向官道与镜头，屋脊留足上方山林呼吸感
HITCHING_POST_2D = Vector((-2.50, 1.35))
HITCHING_POST_ROT_Z = math.radians(-15.0)
ROAD_STELE_2D = Vector((-5.85, 1.75))
ROAD_STELE_ROT_Z = math.radians(-26.0)  # 略转向西南斜阳，使碑面边框与刻字阴影立体清晰
CARGO_CRATES_2D = Vector((5.65, 0.35))
ROAD_LANTERN_2D = Vector((0.65, -4.75))
APRON_CENTER_2D = Vector((1.65, -0.35))  # 茶棚门前夯土空地（平滑连接官道与茶棚台阶）


def _closest_on_polyline(p: Vector, poly: list[Vector]) -> tuple[float, float, float]:
    """返回 (最小欧氏距离, 带符号横向偏移, 沿线累计路程 s)。"""
    best_d2 = 1e18
    best_signed = 0.0
    best_s = 0.0
    acc_s = 0.0
    for i in range(len(poly) - 1):
        a = poly[i]
        b = poly[i + 1]
        ab = b - a
        seg_len = ab.length
        if seg_len < 1e-6:
            continue
        u = max(0.0, min(1.0, (p - a).dot(ab) / (seg_len * seg_len)))
        proj = a + ab * u
        diff = p - proj
        d2 = diff.length_squared
        if d2 < best_d2:
            best_d2 = d2
            tang = ab / seg_len
            normal = Vector((-tang.y, tang.x))
            best_signed = diff.dot(normal)
            best_s = acc_s + u * seg_len
        acc_s += seg_len
    return math.sqrt(best_d2), best_signed, best_s


def road_metrics(x: float, y: float) -> dict[str, float]:
    """计算点 (x, y) 相对主官道、南折支路与茶棚门前空地的精确几何度量。"""
    p = Vector((x, y))
    d_main, sgn_main, s_main = _closest_on_polyline(p, MAIN_ROAD_POLY)
    d_south, sgn_south, s_south = _closest_on_polyline(p, SOUTH_BRANCH_POLY)
    d_road = min(d_main, d_south)

    # 茶棚门前夯土空地（椭圆平整区，方便过客歇脚拴马）
    rel_a = p - APRON_CENTER_2D
    ca, sa = cos(-TEA_PAVILION_ROT_Z), sin(-TEA_PAVILION_ROT_Z)
    ax = rel_a.x * ca - rel_a.y * sa
    ay = rel_a.x * sa + rel_a.y * ca
    d_apron = math.hypot(ax / 4.2, ay / 2.2)

    # 西口城门过渡区（靠近 A01 古城东门处有较多风化老青石板残留）
    d_west_stone = math.hypot((x + 9.4) / 3.2, (y - 0.25) / 2.2)
    # 岔口与茶棚踏步衔接石板区
    d_fork_stone = math.hypot((x - 1.85) / 2.2, (y + 0.05) / 1.35)

    # 真实古风车辙计算：主官道两道自然微凹车辙（轨距 ~1.56m），带轻微历史摆动
    wobble_m = 0.075 * math.sin(s_main * 0.38 + 0.5)
    rut_main_l = math.exp(-(((sgn_main - (0.78 + wobble_m)) / 0.19) ** 2))
    rut_main_r = math.exp(-(((sgn_main + (0.78 - wobble_m)) / 0.19) ** 2))
    rut_main = max(rut_main_l, rut_main_r) if d_main < 1.85 else 0.0

    # 南折支路同样保留微凹车辙，在岔口 1.6m 内柔和渐隐避免生硬交叉
    south_fade = max(0.0, min(1.0, (s_south - 1.0) / 1.6))
    wobble_s = 0.055 * math.sin(s_south * 0.52)
    rut_south_l = math.exp(-(((sgn_south - (0.68 + wobble_s)) / 0.18) ** 2))
    rut_south_r = math.exp(-(((sgn_south + (0.68 - wobble_s)) / 0.18) ** 2))
    rut_south = max(rut_south_l, rut_south_r) * south_fade * 0.90 if d_south < 1.65 else 0.0

    rut_factor = max(rut_main, rut_south)
    # 两辙之间的路心轻微草土微脊（强化双车辙的视觉可读性）
    crown_main = math.exp(-((sgn_main / 0.34) ** 2)) if d_main < 1.2 else 0.0
    crown_south = math.exp(-((sgn_south / 0.30) ** 2)) * south_fade if d_south < 1.1 else 0.0
    crown = max(crown_main, crown_south)

    return {
        "d_main": d_main,
        "d_south": d_south,
        "d_road": d_road,
        "d_apron": d_apron,
        "d_west_stone": d_west_stone,
        "d_fork_stone": d_fork_stone,
        "rut": rut_factor,
        "crown": crown,
    }


def in_tea_pavilion_footprint(x: float, y: float, pad: float = 0.55) -> bool:
    rel = Vector((x, y)) - TEA_PAVILION_ORIGIN_2D
    ca, sa = cos(-TEA_PAVILION_ROT_Z), sin(-TEA_PAVILION_ROT_Z)
    lx = rel.x * ca - rel.y * sa
    ly = rel.x * sa + rel.y * ca
    return abs(lx) < (3.0 + pad) and abs(ly) < (1.85 + pad)


def in_landmark_clearance(x: float, y: float, pad: float = 0.0) -> bool:
    """检查点是否落在茶棚、拴马桩、指路碑、货箱或石灯的净空保护区内。"""
    if in_tea_pavilion_footprint(x, y, pad=0.65 + pad):
        return True
    p = Vector((x, y))
    if (p - HITCHING_POST_2D).length < (1.65 + pad):
        return True
    if (p - ROAD_STELE_2D).length < (1.45 + pad):
        return True
    if (p - CARGO_CRATES_2D).length < (1.75 + pad):
        return True
    if (p - ROAD_LANTERN_2D).length < (1.15 + pad):
        return True
    return False


def terrain_height(x: float, y: float) -> float:
    """官道微地形高程（米）：两侧起伏自然草坡 + 平整夯土官道 + 真实微凹双车辙。"""
    m = road_metrics(x, y)

    # 1) 郊外连绵草坡基底：北侧后坡略高（增强驿亭背靠山丘的层次），南侧温和起伏
    base = (
        0.34
        + 0.24 * math.sin(x * 0.21 + y * 0.16 + 0.4)
        + 0.13 * math.cos(x * 0.43 - y * 0.37)
        + 0.06 * math.sin(x * 0.85 + y * 0.72)
    )
    if y > 3.6:
        base += ((y - 3.6) ** 1.15) * 0.14  # 茶棚背后缓缓抬升的草坡
    if y < -4.2 and x > 0.5:
        base += ((-4.2 - y) ** 1.10) * 0.11  # 东南草坡微隆
    if y < -3.0 and x < -5.8:
        base += ((-3.0 - y) ** 1.05) * 0.09  # 西南荒石坡

    # 2) 官道平整压实（主路半宽 ~2.15m，柔和过渡到两侧草坡路肩）
    road_half = 2.15 if m["d_main"] <= m["d_south"] else 1.85
    if m["d_road"] < road_half + 2.1:
        u = max(0.0, min(1.0, (m["d_road"] - road_half * 0.82) / 2.25))
        smooth = u * u * (3.0 - 2.0 * u)
        road_z = 0.09 + 0.015 * math.sin(x * 0.18)
        base = road_z * (1.0 - smooth) + base * smooth

    # 3) 茶棚台基与门前空地平整（确保茶棚台基与拴马坪完全贴地无悬空）
    if m["d_apron"] < 1.55:
        u = max(0.0, min(1.0, (m["d_apron"] - 0.75) / 0.80))
        s = u * u * (3.0 - 2.0 * u)
        base = 0.12 * (1.0 - s) + base * s

    d_pav = (Vector((x, y)) - TEA_PAVILION_ORIGIN_2D).length
    if d_pav < 4.6:
        u = max(0.0, min(1.0, (d_pav - 2.9) / 1.7))
        s = u * u * (3.0 - 2.0 * u)
        base = 0.16 * (1.0 - s) + base * s

    # 4) 雕琢真实双车辙（两道清晰微凹辙痕 + 辙心微脊）
    base -= 0.115 * m["rut"]
    base += 0.036 * m["crown"]
    return base


# ---------------------------------------------------------------------------
# 2. Cycles OptiX 渲染与光影配置（100% 复用 b01_v3.py 参数，确保无缝拼图同源影调）
# ---------------------------------------------------------------------------
def reset_and_setup_cycles(samples: int = 32, res_x: int = 2048, res_y: int = 1024) -> bpy.types.Scene:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    device_set = False
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                scene.cycles.device = "GPU"
                device_set = True
                print(f"[B00 V1] 启用 GPU 加速: {backend} ({', '.join(d.name for d in gpus)})")
                break
        except Exception:
            continue
    if not device_set:
        scene.cycles.device = "CPU"

    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPTIX"
    except Exception:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 3
    scene.cycles.transparent_max_bounces = 16
    scene.cycles.sample_clamp_indirect = 6.0

    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # 与 B01 完全同源的 AgX Base Contrast 色调映射（通透不死黑）
    scene.view_settings.view_transform = "AgX"
    for look in ("AgX - Base Contrast", "AgX - Medium Low Contrast"):
        try:
            scene.view_settings.look = look
            break
        except Exception:
            continue
    scene.view_settings.exposure = 0.14
    scene.view_settings.gamma = 1.0
    return scene


def setup_cinematic_lighting(scene: bpy.types.Scene) -> Vector:
    """100% 复用 B01 西南斜射暖阳 + 通透冷青天光，确保 A01/B00/B01 无缝拼接阴影方向与色温完全一致。"""
    sun_dir = Vector((-0.62, -0.46, 0.63)).normalized()
    sun_data = bpy.data.lights.new("Wuxia_Sun", type="SUN")
    sun_data.energy = 4.9
    sun_data.angle = math.radians(3.0)
    sun_data.color = (1.0, 0.86, 0.65)
    sun_obj = bpy.data.objects.new("Wuxia_Sun", sun_data)
    sun_obj.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun_obj)

    world = bpy.data.worlds.new("Wuxia_World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.19, 0.25, 0.30, 1.0)
    bg.inputs["Strength"].default_value = 0.82
    return sun_dir


def build_material_pack() -> dict[str, bpy.types.Material]:
    """用 CC0 真实 5 通道 PBR 贴图装配 B00 古风材质包（与 B01 色板严格统一）。"""
    mats: dict[str, bpy.types.Material] = {}
    mats["flagstone"] = build_pbr_material(
        "M_B00_Flagstone", "mossy_stone_wall", scale=0.46, sat=0.42, val=0.96,
        tint_rgb=(0.94, 0.90, 0.82), tint_strength=0.42, rough_bias=0.12, moss_strength=0.18,
    )
    mats["stone_cap"] = build_pbr_material(
        "M_B00_StoneCap", "mossy_cobblestone", scale=0.44, sat=0.45, val=0.84,
        tint_rgb=(0.89, 0.88, 0.83), tint_strength=0.34, rough_bias=0.10, moss_strength=0.24,
    )
    mats["stele_stone"] = build_pbr_material(
        "M_B00_SteleStone", "mossy_stone_wall", scale=0.68, sat=0.36, val=0.82,
        tint_rgb=(0.82, 0.86, 0.87), tint_strength=0.44, rough_bias=0.08, moss_strength=0.28, damp_height=0.55,
    )
    mats["roof_tile"] = build_pbr_material(
        "M_B00_RoofTile", "grey_roof_tiles_02", scale=0.68, sat=0.48, val=0.56,
        tint_rgb=(0.76, 0.80, 0.82), tint_strength=0.42, rough_bias=0.12, moss_strength=0.30,
    )
    mats["roof_tile_dark"] = build_pbr_material(
        "M_B00_RoofTileDark", "grey_roof_tiles_02", scale=0.68, sat=0.45, val=0.42,
        tint_rgb=(0.68, 0.72, 0.75), tint_strength=0.46, rough_bias=0.16, moss_strength=0.40,
    )
    mats["old_wood"] = build_pbr_material(
        "M_B00_OldWood", "old_wooden_floor_01", scale=0.85, sat=0.68, val=0.48,
        tint_rgb=(0.68, 0.48, 0.32), tint_strength=0.48, rough_bias=0.14,
    )
    mats["crate_wood"] = build_pbr_material(
        "M_B00_CrateWood", "old_wooden_floor_01", scale=1.15, sat=0.72, val=0.64,
        tint_rgb=(0.82, 0.65, 0.46), tint_strength=0.44, rough_bias=0.18,
    )
    mats["timber_bark"] = build_pbr_material(
        "M_B00_TimberBark", "bark_willow_02", scale=0.95, sat=0.62, val=0.50,
        tint_rgb=(0.74, 0.60, 0.46), tint_strength=0.40, rough_bias=0.16, moss_strength=0.14,
    )
    mats["mossy_boulder"] = build_pbr_material(
        "M_B00_MossyBoulder", "mossy_rock", scale=0.44, sat=0.68, val=0.64,
        rough_bias=0.05, moss_strength=0.56, damp_height=0.22,
    )

    # 暗铁箍带（货箱包角、灯笼吊杆）
    iron = bpy.data.materials.new("M_B00_DarkIron")
    iron.use_nodes = True
    bsdf = iron.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.08, 0.085, 0.09, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.72
    bsdf.inputs["Roughness"].default_value = 0.64
    mats["dark_iron"] = iron

    # 粗陶茶坛/酒瓮（深酱褐釉陶）
    jar = bpy.data.materials.new("M_B00_CeramicJar")
    jar.use_nodes = True
    nt = jar.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 6.5
    noise.inputs["Detail"].default_value = 5.0
    nt.links.new(geom.outputs["Position"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.14, 0.068, 0.036, 1.0)
    ramp.color_ramp.elements[1].color = (0.28, 0.145, 0.072, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.34
    mats["ceramic_jar"] = jar

    # 古旧粗麻/藏青茶幌布料（茶棚招牌旗帜）
    banner = bpy.data.materials.new("M_B00_TeaBanner")
    banner.use_nodes = True
    nt = banner.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 14.0
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(geom.outputs["Position"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.52, 0.44, 0.30, 1.0)
    ramp.color_ramp.elements[1].color = (0.68, 0.59, 0.42, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.14
    mats["tea_banner"] = banner

    # 靛蓝布边 / 封坛红布
    cloth_red = bpy.data.materials.new("M_B00_ClothRed")
    cloth_red.use_nodes = True
    bsdf = cloth_red.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.38, 0.085, 0.055, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.86
    mats["cloth_red"] = cloth_red

    cloth_indigo = bpy.data.materials.new("M_B00_ClothIndigo")
    cloth_indigo.use_nodes = True
    bsdf = cloth_indigo.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.065, 0.105, 0.155, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    mats["cloth_indigo"] = cloth_indigo

    # 饮马槽暗静清水
    trough_w = bpy.data.materials.new("M_B00_TroughWater")
    trough_w.use_nodes = True
    bsdf = trough_w.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.035, 0.068, 0.065, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.08
    bsdf.inputs["IOR"].default_value = 1.333
    mats["trough_water"] = trough_w

    # 檐下暗朱旧绢灯笼（与 B01 同源色温）
    lan = bpy.data.materials.new("M_B00_SilkLantern")
    lan.use_nodes = True
    bsdf = lan.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.50, 0.10, 0.04, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.62
    bsdf.inputs["Emission Color"].default_value = (0.96, 0.36, 0.10, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 3.2
    mats["lantern"] = lan

    # 少量南口过渡翠竹与遮光代理用叶材质
    def make_foliage_mat(name: str, rgb: tuple[float, float, float], rough: float = 0.56, sss: float = 0.12):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        geom = nt.nodes.new("ShaderNodeNewGeometry")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 3.2
        noise.inputs["Detail"].default_value = 5.0
        nt.links.new(geom.outputs["Position"], noise.inputs["Vector"])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (rgb[0] * 0.62, rgb[1] * 0.65, rgb[2] * 0.58, 1.0)
        ramp.color_ramp.elements[1].color = (rgb[0] * 1.22, rgb[1] * 1.18, rgb[2] * 1.05, 1.0)
        nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = rough
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = sss
        return m

    mats["bamboo_culm"] = make_foliage_mat("M_B00_BambooCulm", (0.11, 0.165, 0.068), rough=0.44, sss=0.06)
    mats["bamboo_leaf_dark"] = make_foliage_mat("M_B00_BambooLeafDark", (0.042, 0.072, 0.024), rough=0.54, sss=0.14)
    mats["bamboo_leaf_mid"] = make_foliage_mat("M_B00_BambooLeafMid", (0.078, 0.118, 0.036), rough=0.52, sss=0.18)
    mats["bamboo_leaf_light"] = make_foliage_mat("M_B00_BambooLeafLight", (0.125, 0.155, 0.052), rough=0.50, sss=0.22)
    return mats


# ---------------------------------------------------------------------------
# 3. 高精度官道地形网格 + 散铺风化青石板
# ---------------------------------------------------------------------------
def build_terrain_and_flagstones(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    rng: random.Random,
) -> tuple[bpy.types.Object, bpy.types.Object]:
    # 220×160 高密网格（约 0.20m 步距），确保双道微凹车辙线条顺滑逼真
    nx, ny = 220, 160
    min_x, max_x = -22.0, 22.0
    min_y, max_y = -18.0, 18.0

    verts = []
    faces = []
    masks = []
    for iy in range(ny + 1):
        y = min_y + (max_y - min_y) * (iy / ny)
        for ix in range(nx + 1):
            x = min_x + (max_x - min_x) * (ix / nx)
            z = terrain_height(x, y)
            verts.append((x, y, z))

            m = road_metrics(x, y)
            # R: 宽阔夯土官道 + 茶棚门前踩实空地（brown_mud_leaves_01）
            # 在两道车辙正中的微脊处微微透出一点点稀疏草皮(降低 R)，让双道车辙的轮廓从 42° 视角清晰可读！
            r_main = max(0.0, min(1.0, (2.35 - m["d_main"]) / 1.05))
            r_south = max(0.0, min(1.0, (2.00 - m["d_south"]) / 0.95))
            r_apron = max(0.0, min(1.0, (1.22 - m["d_apron"]) / 0.55)) * 0.92
            r_w = max(r_main, r_south, r_apron)
            if m["crown"] > 0.25 and m["d_apron"] > 1.05:
                r_w = max(0.42, r_w - 0.34 * m["crown"])

            # G: 西口城门青石残留 + 茶棚踏步前老石铺装（mossy_cobblestone，柔和渐隐）
            g_west = max(0.0, min(1.0, (1.15 - m["d_west_stone"]) / 0.75)) * 0.55 * r_main
            g_fork = max(0.0, min(1.0, (1.05 - m["d_fork_stone"]) / 0.70)) * 0.34 * r_apron
            g_w = max(g_west, g_fork)

            # B: 车辙深槽压实暗土（给双车辙清晰的深浅层次与实心压痕质感）
            b_rut = m["rut"] * 0.58
            d_trough = (Vector((x, y)) - HITCHING_POST_2D).length
            b_trough = max(0.0, (1.35 - d_trough) / 1.35) * 0.30
            b_w = min(0.68, max(b_rut, b_trough))
            masks.append((r_w, g_w, b_w, 1.0))

    stride = nx + 1
    for iy in range(ny):
        for ix in range(nx):
            i0 = iy * stride + ix
            faces.append((i0, i0 + 1, i0 + stride + 1, i0 + stride))

    mesh = bpy.data.meshes.new("B00_Terrain_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(build_blended_terrain_material("B00_PBR_BlendedGround"))

    col_attr = mesh.color_attributes.new(name="TerrainMask", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            col_attr.data[li].color = masks[vi]
    mesh.update()
    terrain_obj = bpy.data.objects.new("B00_Terrain", mesh)
    col.objects.link(terrain_obj)

    # 散落风化老石板（出城门西段官道、岔口过渡段、茶棚前石阶导引线）
    paver = Parts()
    # A) 西口出城门残留青石板（越往东越稀疏，自然过渡为夯土车辙官道）
    for i in range(42):
        idx = rng.randint(14, 46)
        c_pt = MAIN_ROAD_POLY[min(idx, len(MAIN_ROAD_POLY) - 2)]
        nxt = MAIN_ROAD_POLY[min(idx + 1, len(MAIN_ROAD_POLY) - 1)]
        tang = (nxt - c_pt).normalized()
        nrm = Vector((-tang.y, tang.x))
        ang = math.atan2(tang.y, tang.x)
        # 越靠东越稀疏
        if c_pt.x > -7.2 and rng.random() < (c_pt.x + 7.2) / 5.5:
            continue
        lat = rng.uniform(-1.55, 1.55)
        pos = c_pt + nrm * lat + tang * rng.uniform(-0.35, 0.35)
        gz = terrain_height(pos.x, pos.y)
        sl = rng.uniform(0.46, 0.86)
        sw = rng.uniform(0.32, 0.56)
        paver.box(
            (pos.x, pos.y, gz - 0.015 + rng.uniform(-0.008, 0.010)),
            (sl, sw, 0.07),
            mats["flagstone"] if i % 3 else mats["stone_cap"],
            rot_euler=(rng.uniform(-0.025, 0.025), rng.uniform(-0.025, 0.025), ang + rng.uniform(-0.20, 0.20)),
        )

    # B) 茶棚入口石阶导引与西口/南口自然零星嵌土老青石板（嵌平泥土，不突兀挡车辙）
    step_stones = [
        # 从主官道引向茶棚台阶的 9 块老石板
        (1.55, -0.95, 0.76, 0.50), (2.22, -0.88, 0.68, 0.44), (1.80, -0.42, 0.80, 0.48),
        (2.45, -0.35, 0.68, 0.44), (1.22, -0.15, 0.60, 0.40), (1.92, 0.02, 0.84, 0.50),
        (2.65, 0.06, 0.66, 0.42), (1.35, 0.25, 0.58, 0.38), (3.15, -0.18, 0.56, 0.38),
        # 官道边缘零星嵌入老石（顺路肩与岔口过渡，避开车辙正中）
        (-3.65, -0.15, 0.64, 0.44), (-4.40, -1.65, 0.60, 0.42), (-0.45, -1.15, 0.58, 0.40),
        (-3.55, -3.50, 0.62, 0.42), (-1.45, -4.40, 0.54, 0.38), (5.20, -2.05, 0.60, 0.40),
        (7.45, -4.85, 0.58, 0.40), (-7.80, -1.40, 0.66, 0.46),
        # 指路石碑脚下踏石
        (-5.70, 0.98, 0.70, 0.46), (-6.12, 1.12, 0.54, 0.38),
    ]
    for idx, (sx, sy, sl, sw) in enumerate(step_stones):
        gz = terrain_height(sx, sy)
        paver.box(
            (sx, sy, gz - 0.015 + rng.uniform(-0.008, 0.010)),
            (sl, sw, 0.07),
            mats["flagstone"] if idx % 2 == 0 else mats["stone_cap"],
            rot_euler=(
                rng.uniform(-0.025, 0.025),
                rng.uniform(-0.025, 0.025),
                TEA_PAVILION_ROT_Z + rng.uniform(-0.22, 0.22),
            ),
        )
    flagstones_obj = paver.flush("B00_RoadFlagstones", col, bevel=0.010)
    return terrain_obj, flagstones_obj


# ---------------------------------------------------------------------------
# 4. 古风官道核心建筑与道具套件（茶棚/驿亭、指路青石碑、拴马木桩、货箱酒坛、古道石灯）
# ---------------------------------------------------------------------------
def _add_ceramic_jar(
    parts: Parts,
    center_xy: tuple[float, float],
    base_z: float,
    radius: float,
    height: float,
    mat_jar: bpy.types.Material,
    mat_cloth: bpy.types.Material,
    sides: int = 12,
) -> None:
    """用多环放样生成圆润古风粗陶茶坛/酒瓮（含收口坛颈与红布封口）。"""
    cx, cy = center_xy
    profile = [
        (0.00, radius * 0.62),
        (0.18, radius * 0.88),
        (0.48, radius * 1.00),
        (0.76, radius * 0.84),
        (0.90, radius * 0.48),
        (1.00, radius * 0.56),
    ]
    rings = []
    for frac, rad in profile:
        z = base_z + height * frac
        rings.append([(cx + rad * cos(2 * pi * i / sides), cy + rad * sin(2 * pi * i / sides), z) for i in range(sides)])
    parts.loft(rings, mat_jar, caps=True)
    # 坛口红布扎封
    cap_rings = [
        [(cx + radius * 0.58 * cos(2 * pi * i / sides), cy + radius * 0.58 * sin(2 * pi * i / sides), base_z + height * 0.91) for i in range(sides)],
        [(cx + radius * 0.54 * cos(2 * pi * i / sides), cy + radius * 0.54 * sin(2 * pi * i / sides), base_z + height * 1.03) for i in range(sides)],
        [(cx + radius * 0.34 * cos(2 * pi * i / sides), cy + radius * 0.34 * sin(2 * pi * i / sides), base_z + height * 1.06) for i in range(sides)],
    ]
    parts.loft(cap_rings, mat_cloth, caps=True)


def build_tea_pavilion_module(
    col: bpy.types.Collection,
    origin: tuple[float, float, float],
    rot_z: float,
    mats: dict[str, bpy.types.Material],
    rng: random.Random,
) -> dict[str, Vector]:
    """官道北侧古风三开间开放式路边茶棚/驿亭。

    局部坐标约定：正面 (-Y) 完全敞开面向官道与镜头，屋脊沿 X 轴。
    台基单独输出为 B00_TeaPavilion_Platform，确保 light.png 地面受光图中茶棚顶与木柱阴影自然落在台基上！
    """
    xf = Matrix.Translation(origin) @ Matrix.Rotation(rot_z, 4, "Z")
    plat_p = Parts(xf)
    wood_p = Parts(xf)
    roof_p = Parts(xf)
    prop_p = Parts(xf)

    mat_stone = mats["flagstone"]
    mat_cap = mats["stone_cap"]
    mat_wood = mats["old_wood"]
    mat_crate = mats["crate_wood"]
    mat_tile = mats["roof_tile"]
    mat_tile_dark = mats["roof_tile_dark"]
    mat_iron = mats["dark_iron"]

    span_x = 4.95
    depth_y = 2.95
    hx = span_x * 0.5
    hy = depth_y * 0.5
    plat_h = 0.24
    eave_h = 2.38
    ridge_h = 3.58

    # 1) 青石台基（B00_TeaPavilion_Platform：深入地面 0.25m 绝不悬空，正面带 2 级宽石阶）
    plat_p.box((0.0, 0.0, plat_h * 0.5 - 0.12), (span_x + 0.54, depth_y + 0.48, plat_h + 0.24), mat_stone)
    # 台基四周压顶边石条
    plat_p.box((0.0, -hy - 0.16, plat_h - 0.03), (span_x + 0.58, 0.24, 0.09), mat_cap)
    plat_p.box((0.0, hy + 0.16, plat_h - 0.03), (span_x + 0.58, 0.24, 0.09), mat_cap)
    for sx in (-1, 1):
        plat_p.box((sx * (hx + 0.18), 0.0, plat_h - 0.03), (0.24, depth_y + 0.52, 0.09), mat_cap)
    # 正面门前青石双阶踏步
    plat_p.box((0.0, -hy - 0.48, 0.07), (2.25, 0.46, 0.24), mat_cap)
    plat_p.box((0.0, -hy - 0.80, -0.02), (2.45, 0.36, 0.18), mat_stone)

    # 2) 八柱木构骨架（前后各 4 柱形成优雅三开间）+ 雕石柱础 + 额枋雀替 + 美人靠矮栏
    col_xs = [-hx, -hx * 0.34, hx * 0.34, hx]
    col_ys = [-hy, hy]
    for cx in col_xs:
        for cy in col_ys:
            # 双层方形柱础
            wood_p.box((cx, cy, plat_h + 0.06), (0.30, 0.30, 0.12), mat_cap)
            wood_p.box((cx, cy, plat_h + 0.14), (0.23, 0.23, 0.06), mat_stone)
            # 略带收分的八角老榆木立柱
            wood_p.rod((cx, cy, plat_h + 0.15), (cx, cy, plat_h + eave_h), 0.102, mat_wood, end=0.092, sides=8)
            # 柱头斜撑雀替（面向 X/Y 梁架）
            for dx in (-1, 1):
                if (cx == -hx and dx < 0) or (cx == hx and dx > 0):
                    continue
                wood_p.rod(
                    (cx, cy, plat_h + eave_h - 0.46),
                    (cx + dx * 0.42, cy, plat_h + eave_h - 0.10),
                    0.042,
                    mat_wood,
                    sides=6,
                )

    # 前后檐额枋 + 两侧山梁 + 屋架瓜柱脊檩（彻底填实山花内部，42° 俯视无空洞穿帮）
    for cy in col_ys:
        wood_p.box((0.0, cy, plat_h + eave_h - 0.06), (span_x + 0.64, 0.17, 0.20), mat_wood)
        wood_p.box((0.0, cy, plat_h + eave_h - 0.30), (span_x + 0.16, 0.11, 0.09), mat_wood)
    for cx in col_xs:
        wood_p.box((cx, 0.0, plat_h + eave_h - 0.06), (0.16, depth_y + 0.56, 0.20), mat_wood)
        # 穿斗式三角梁架（金瓜柱 + 斜柁）
        wood_p.box((cx, 0.0, plat_h + eave_h + 0.52), (0.14, depth_y * 0.55, 0.16), mat_wood)
        wood_p.rod((cx, 0.0, plat_h + eave_h), (cx, 0.0, plat_h + ridge_h - 0.12), 0.085, mat_wood, sides=6)
    # 中央脊檩与两侧金檩
    wood_p.box((0.0, 0.0, plat_h + ridge_h - 0.16), (span_x + 1.15, 0.16, 0.18), mat_wood)
    for sy in (-1, 1):
        wood_p.box((0.0, sy * hy * 0.52, plat_h + eave_h + 0.62), (span_x + 1.10, 0.13, 0.14), mat_wood)

    # 山墙上部木格栅山花（遮挡北风，层次精致）
    for sx in (-1, 1):
        gx = sx * hx
        for iy in range(-5, 6):
            yy = iy * (hy * 0.17)
            top_z = plat_h + ridge_h - (abs(yy) / (hy + 0.1)) * (ridge_h - eave_h) - 0.14
            if top_z > plat_h + eave_h + 0.08:
                wood_p.rod((gx, yy, plat_h + eave_h), (gx, yy, top_z), 0.028, mat_wood, sides=6)

    # 后檐木矮墙板 + 两侧镂空木护栏（正面全敞开迎客！）
    # 后排中开间挡风木格栅屏风
    wood_p.box((0.0, hy - 0.02, plat_h + 0.52), (span_x * 0.96, 0.10, 0.96), mat_wood)
    for ix in range(-6, 7):
        wood_p.box((ix * 0.30, hy - 0.02, plat_h + 1.48), (0.045, 0.06, 1.02), mat_wood)
    wood_p.box((0.0, hy - 0.02, plat_h + 1.98), (span_x * 0.96, 0.10, 0.09), mat_wood)
    # 左右侧低矮美人靠护栏（高 0.78m）
    for sx in (-1, 1):
        rx = sx * hx
        wood_p.box((rx, 0.0, plat_h + 0.78), (0.12, depth_y - 0.12, 0.09), mat_wood)
        wood_p.box((rx, 0.0, plat_h + 0.24), (0.10, depth_y - 0.12, 0.08), mat_wood)
        for ib in range(-4, 5):
            wood_p.box((rx, ib * 0.32, plat_h + 0.51), (0.05, 0.05, 0.48), mat_wood)
    # 正面两侧开间极短矮拐栏（留出中央 2.4m 宽阔入口）
    for sx in (-1, 1):
        wood_p.box((sx * (hx * 0.67), -hy, plat_h + 0.74), (hx * 0.58, 0.12, 0.08), mat_wood)
        wood_p.box((sx * (hx * 0.67), -hy, plat_h + 0.24), (hx * 0.58, 0.10, 0.07), mat_wood)
        for k in (-0.36, 0.0, 0.36):
            wood_p.box((sx * (hx * 0.67) + k, -hy, plat_h + 0.49), (0.05, 0.05, 0.46), mat_wood)

    # 3) 举折微凹曲坡筒瓦飞檐屋顶（与 B01 老宅同款古建算法，绝无穿帮漏光）
    eave_x = hx + 0.76
    eave_y = hy + 0.78
    base_eave_z = plat_h + eave_h - 0.14
    top_ridge_z = plat_h + ridge_h
    slope_drop = top_ridge_z - base_eave_z

    def roof_z(u_y: float, x_pos: float) -> float:
        t = abs(u_y) / eave_y
        corner = (abs(x_pos) / eave_x) ** 6
        return top_ridge_z - slope_drop * (t ** 0.74) + 0.22 * (t ** 1.6) + 0.24 * corner * (t ** 1.4)

    # 底层封望板（紧贴筒瓦下缘防透光）
    ny_plate = 8
    for side in (-1, 1):
        for iy in range(ny_plate):
            u0 = eave_y * (iy / ny_plate)
            u1 = eave_y * ((iy + 1) / ny_plate)
            z0 = roof_z(u0, 0.0) - 0.07
            z1 = roof_z(u1, 0.0) - 0.07
            p0 = (-eave_x, side * u0, z0)
            p1 = (eave_x, side * u0, z0)
            p2 = (eave_x, side * u1, z1)
            p3 = (-eave_x, side * u1, z1)
            roof_p.loft(
                [[p0, p1, p2, p3], [(p[0], p[1], p[2] - 0.085) for p in (p0, p1, p2, p3)]],
                mat_tile_dark,
                caps=True,
            )

    # 逐垄古风半圆筒瓦 + 檐口瓦当 + 檐下木椽头
    pitch_x = 0.195
    n_cols = int((2.0 * eave_x) / pitch_x)
    n_rows = 9
    for ix in range(n_cols + 1):
        rx = -eave_x + ix * (2.0 * eave_x / max(1, n_cols))
        col_mat = mat_tile if (ix + rng.randint(0, 1)) % 2 == 0 else mat_tile_dark
        for side in (-1, 1):
            for ir in range(n_rows):
                u0 = eave_y * (ir / n_rows)
                u1 = eave_y * ((ir + 1) / n_rows)
                roof_p.rod((rx, side * u0, roof_z(u0, rx)), (rx, side * u1, roof_z(u1, rx)), 0.066, col_mat, sides=8)
            # 滴水瓦当
            roof_p.rod(
                (rx, side * (eave_y - 0.08), roof_z(eave_y - 0.08, rx)),
                (rx, side * (eave_y + 0.03), roof_z(eave_y, rx) - 0.01),
                0.072,
                mat_cap if ix % 3 == 0 else col_mat,
                sides=8,
            )
            # 檐下木椽头
            if ix % 2 == 0 and abs(rx) < eave_x - 0.18:
                wood_p.rod(
                    (rx, side * (hy - 0.05), plat_h + eave_h - 0.02),
                    (rx, side * (eave_y - 0.06), roof_z(eave_y, rx) - 0.14),
                    0.032,
                    mat_wood,
                    sides=6,
                )

    # 正脊 + 两端吻兽翘脊 + 四角飞檐翘脊
    roof_p.box((0.0, 0.0, top_ridge_z + 0.10), (2.0 * eave_x + 0.14, 0.24, 0.23), mat_cap)
    for sx in (-1, 1):
        for k in range(5):
            t0, t1 = k / 5.0, (k + 1) / 5.0
            p0 = (sx * (eave_x + 0.06 + 0.34 * t0), 0.0, top_ridge_z + 0.15 + 0.30 * t0 * t0)
            p1 = (sx * (eave_x + 0.06 + 0.34 * t1), 0.0, top_ridge_z + 0.15 + 0.30 * t1 * t1)
            roof_p.rod(p0, p1, 0.105 - 0.05 * t0, mat_cap, sides=8)
        for sy in (-1, 1):
            for ir in range(n_rows):
                u0 = eave_y * (ir / n_rows)
                u1 = eave_y * ((ir + 1) / n_rows)
                roof_p.rod(
                    (sx * eave_x, sy * u0, roof_z(u0, sx * eave_x) + 0.08),
                    (sx * eave_x, sy * u1, roof_z(u1, sx * eave_x) + 0.08),
                    0.090,
                    mat_cap,
                    sides=8,
                )
            corner_tip = Vector((sx * eave_x, sy * eave_y, roof_z(eave_y, sx * eave_x) + 0.08))
            for k in range(5):
                t0, t1 = k / 5.0, (k + 1) / 5.0
                q0 = corner_tip + Vector((sx * 0.28 * t0, sy * 0.24 * t0, 0.26 * t0 * t0))
                q1 = corner_tip + Vector((sx * 0.28 * t1, sy * 0.24 * t1, 0.26 * t1 * t1))
                roof_p.rod(q0, q1, 0.092 - 0.058 * t0, mat_cap, sides=8)

    # 4) 棚内茶案、方桌、条凳、茶坛与门口高挑「茶幌」布旗
    # 后排老榆木茶案
    prop_p.box((0.0, hy - 0.56, plat_h + 0.78), (1.92, 0.58, 0.07), mat_crate)
    for lx in (-0.84, 0.84):
        for ly in (-0.22, 0.22):
            prop_p.box((lx, hy - 0.56 + ly, plat_h + 0.38), (0.08, 0.08, 0.76), mat_wood)
    prop_p.box((0.0, hy - 0.56, plat_h + 0.26), (1.68, 0.44, 0.05), mat_wood)
    # 茶案上茶罐与陶壶
    _add_ceramic_jar(prop_p, (-0.52, hy - 0.56), plat_h + 0.81, 0.13, 0.30, mats["ceramic_jar"], mats["cloth_red"])
    _add_ceramic_jar(prop_p, (0.48, hy - 0.54), plat_h + 0.81, 0.11, 0.24, mats["ceramic_jar"], mats["cloth_red"])
    _add_ceramic_jar(prop_p, (-1.65, hy - 0.55), plat_h, 0.22, 0.52, mats["ceramic_jar"], mats["cloth_red"])
    _add_ceramic_jar(prop_p, (-2.12, hy - 0.62), plat_h, 0.19, 0.44, mats["ceramic_jar"], mats["cloth_red"])

    # 两套古风茶客方桌与条凳（分列东西开间及门前檐下，留足中央过道）
    def add_table_and_benches(tx: float, ty: float, tz: float, yaw: float = 0.0):
        c, s = cos(yaw), sin(yaw)
        def loc(lx: float, ly: float, lz: float):
            return (tx + lx * c - ly * s, ty + lx * s + ly * c, tz + lz)
        # 桌面 + 四腿 + 撑档
        prop_p.box(loc(0, 0, 0.72), (0.86, 0.86, 0.06), mat_crate, rot_euler=(0, 0, yaw))
        for lx in (-0.34, 0.34):
            for ly in (-0.34, 0.34):
                prop_p.box(loc(lx, ly, 0.35), (0.065, 0.065, 0.70), mat_wood, rot_euler=(0, 0, yaw))
        prop_p.box(loc(0, 0, 0.22), (0.64, 0.05, 0.05), mat_wood, rot_euler=(0, 0, yaw))
        # 两张对坐条凳
        for sy in (-0.64, 0.64):
            prop_p.box(loc(0, sy, 0.43), (0.84, 0.24, 0.05), mat_crate, rot_euler=(0, 0, yaw))
            for lx in (-0.30, 0.30):
                prop_p.box(loc(lx, sy, 0.21), (0.06, 0.20, 0.42), mat_wood, rot_euler=(0, 0, yaw))
        # 桌面茶壶/茶碗剪影
        _add_ceramic_jar(prop_p, (tx - 0.10, ty + 0.08), tz + 0.75, 0.07, 0.15, mats["ceramic_jar"], mats["cloth_red"], sides=8)

    add_table_and_benches(-1.55, -0.35, plat_h, yaw=0.04)
    add_table_and_benches(1.55, -0.25, plat_h, yaw=-0.06)
    # 棚外向阳处再摆一桌露天茶座（官道旅人最爱歇脚点）
    add_table_and_benches(1.85, -hy - 1.15, 0.0, yaw=0.14)

    # 门口西侧斜挑竹竿茶幌（古风路边茶棚标志性视觉锚点！）
    pole_base = Vector((-hx - 0.48, -hy - 0.22, 0.0))
    pole_top = Vector((-hx - 0.78, -hy - 0.56, 3.62))
    prop_p.box((pole_base.x, pole_base.y, 0.16), (0.34, 0.34, 0.32), mat_cap)
    prop_p.rod(pole_base, pole_top, 0.036, mats["bamboo_culm"], end=0.024, sides=8)
    bar_start = pole_top - Vector((0.0, 0.0, 0.18))
    bar_end = bar_start + Vector((-0.78, -0.10, -0.04))
    prop_p.rod(bar_start, bar_end, 0.022, mats["bamboo_culm"], sides=6)
    # 微风轻拂的双面起伏布旗（含朱红边饰）
    b_rows, b_cols = 8, 5
    banner_w = 0.66
    banner_h = 1.28
    b_dir = (bar_end - bar_start).normalized()
    b_nrm = Vector((-b_dir.y, b_dir.x, 0.0)).normalized()
    grid = []
    for ir in range(b_rows + 1):
        v = ir / b_rows
        row = []
        for ic in range(b_cols + 1):
            u = ic / b_cols
            wave = 0.055 * math.sin(v * pi * 2.2 + u * 1.4) * (0.25 + 0.75 * v)
            pt = bar_start + b_dir * (0.06 + u * banner_w) - Vector((0.0, 0.0, v * banner_h)) + b_nrm * wave
            row.append(pt)
        grid.append(row)
    b_verts = [pt for row in grid for pt in row]
    b_faces = []
    for ir in range(b_rows):
        for ic in range(b_cols):
            i0 = ir * (b_cols + 1) + ic
            # 上下边饰使用古靛蓝布条，中段暖麻布色，更有古风「茶幌」层次
            seg_mat = mats["cloth_indigo"] if (ir == 0 or ir == b_rows - 1) else mats["tea_banner"]
            prop_p.add(
                [b_verts[i0], b_verts[i0 + 1], b_verts[i0 + b_cols + 2], b_verts[i0 + b_cols + 1]],
                [(0, 1, 2, 3)],
                seg_mat,
            )
    # 旗面中央朱红古篆圆印纹饰（薄贴旗面不突兀）+ 旗底红边配重杆
    mid_p = grid[b_rows // 2][b_cols // 2]
    b_yaw = math.atan2(b_dir.y, b_dir.x)
    prop_p.box(mid_p + b_nrm * 0.006, (0.19, 0.014, 0.21), mats["cloth_red"], rot_euler=(0, 0, b_yaw))
    prop_p.box(mid_p + b_nrm * 0.010, (0.11, 0.012, 0.13), mats["tea_banner"], rot_euler=(0, 0, b_yaw))
    prop_p.rod(grid[-1][0], grid[-1][-1], 0.016, mats["cloth_red"], sides=6)

    # 5) 檐下双盏暖红旧绢灯笼（挂在前檐东西两角，照暖茶座与官道入口）
    lantern_world_coords: dict[str, Vector] = {}
    for tag, lx in (("lantern_west", -hx * 0.68), ("lantern_east", hx * 0.68)):
        hang_top = Vector((lx, -hy - 0.36, plat_h + eave_h - 0.06))
        lan_local = Vector((lx, -hy - 0.36, plat_h + eave_h - 0.50))
        prop_p.rod(hang_top, lan_local + Vector((0, 0, 0.24)), 0.012, mat_iron, sides=6)
        prop_p.box(lan_local + Vector((0, 0, 0.23)), (0.14, 0.14, 0.04), mat_wood)
        prop_p.box(lan_local - Vector((0, 0, 0.23)), (0.12, 0.12, 0.04), mat_wood)

        lan_world = xf @ lan_local
        lantern_world_coords[tag] = lan_world
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.17, location=lan_world)
        lan = bpy.context.object
        lan.name = f"B00_Pavilion_{tag}"
        lan.scale = (0.88, 0.88, 1.38)
        lan.data.materials.append(mats["lantern"])
        for c in list(lan.users_collection):
            c.objects.unlink(lan)
        col.objects.link(lan)

        ldata = bpy.data.lights.new(f"B00_Pavilion_{tag}_Glow", type="POINT")
        ldata.energy = 90.0
        ldata.color = (1.0, 0.46, 0.15)
        ldata.shadow_soft_size = 0.24
        lobj = bpy.data.objects.new(f"B00_Pavilion_{tag}_Glow", ldata)
        lobj.location = lan_world + Vector((0.0, -0.06, -0.08))
        col.objects.link(lobj)

    plat_p.flush("B00_TeaPavilion_Platform", col, bevel=0.010)
    wood_p.flush("B00_TeaPavilion_Timber", col, bevel=0.005)
    roof_p.flush("B00_TeaPavilion_RoofTiles", col)
    prop_p.flush("B00_TeaPavilion_Furniture", col, bevel=0.004)
    return lantern_world_coords


def build_road_stele_module(
    col: bpy.types.Collection,
    origin: tuple[float, float, float],
    rot_z: float,
    mats: dict[str, bpy.types.Material],
) -> None:
    """官道指路青石碑（双层须弥台座 + 减地边框碑身 + 飞檐石碑帽）。"""
    xf = Matrix.Translation(origin) @ Matrix.Rotation(rot_z, 4, "Z")
    base_p = Parts(xf)
    body_p = Parts(xf)

    mat_stele = mats["stele_stone"]
    mat_cap = mats["stone_cap"]

    # 双层青石底座（深入地面 0.25m 绝不悬空）
    base_p.box((0.0, 0.0, 0.02), (1.10, 0.68, 0.36), mat_cap)
    base_p.box((0.0, 0.0, 0.29), (0.86, 0.50, 0.22), mat_stele)

    # 碑身（略向上收分）+ 正反面内凹碑框与浅浮雕纹饰（增强斜阳立体读图性）
    body_p.loft(
        [
            [(-0.33, -0.105, 0.38), (0.33, -0.105, 0.38), (0.33, 0.105, 0.38), (-0.33, 0.105, 0.38)],
            [(-0.30, -0.092, 1.98), (0.30, -0.092, 1.98), (0.30, 0.092, 1.98), (-0.30, 0.092, 1.98)],
        ],
        mat_stele,
        caps=True,
    )
    # 正面四条边框线（面向 -Y 官道与镜头）
    body_p.box((0.0, -0.105, 1.88), (0.52, 0.04, 0.07), mat_cap)
    body_p.box((0.0, -0.105, 0.52), (0.52, 0.04, 0.07), mat_cap)
    for sx in (-0.24, 0.24):
        body_p.box((sx, -0.105, 1.20), (0.06, 0.04, 1.38), mat_cap)
    # 碑额小匾与竖向刻字微凸肌理
    body_p.box((0.0, -0.108, 1.66), (0.32, 0.03, 0.16), mat_cap)
    for cx in (-0.11, 0.0, 0.11):
        for iz in range(5):
            body_p.box((cx, -0.105, 1.40 - iz * 0.18), (0.045, 0.022, 0.11), mat_cap)

    # 传统重檐庑殿顶石碑帽
    body_p.box((0.0, 0.0, 2.02), (0.76, 0.36, 0.11), mat_cap)
    body_p.loft(
        [
            [(-0.46, -0.25, 2.07), (0.46, -0.25, 2.07), (0.46, 0.25, 2.07), (-0.46, 0.25, 2.07)],
            [(-0.34, -0.06, 2.34), (0.34, -0.06, 2.34), (0.34, 0.06, 2.34), (-0.34, 0.06, 2.34)],
        ],
        mat_cap,
        caps=True,
    )
    body_p.box((0.0, 0.0, 2.37), (0.74, 0.12, 0.09), mat_stele)

    base_p.flush("B00_Stele_Base", col, bevel=0.010)
    body_p.flush("B00_RoadStele", col, bevel=0.008)


def build_hitching_post_module(
    col: bpy.types.Collection,
    origin: tuple[float, float, float],
    rot_z: float,
    mats: dict[str, bpy.types.Material],
) -> None:
    """官道拴马木桩（三桩双横木 + 麻绳绕结）+ 原木饮马槽。"""
    xf = Matrix.Translation(origin) @ Matrix.Rotation(rot_z, 4, "Z")
    p = Parts(xf)
    mat_bark = mats["timber_bark"]
    mat_wood = mats["old_wood"]
    mat_rope = mats["tea_banner"]
    mat_water = mats["trough_water"]

    # 三根略带自然微斜的粗拴马木桩
    post_specs = [(-1.05, 0.0, 1.18, 0.04), (0.0, 0.02, 1.24, -0.03), (1.05, -0.02, 1.16, 0.05)]
    for px, py, ph, lean in post_specs:
        p.rod((px, py, -0.22), (px + lean, py, ph), 0.088, mat_bark, end=0.076, sides=8)
        # 桩头斜削与麻绳缠绕
        p.rod((px + lean, py, ph - 0.16), (px + lean, py, ph - 0.06), 0.094, mat_rope, sides=8)
        p.rod((px + lean, py, ph), (px + lean, py, ph + 0.06), 0.066, mat_wood, end=0.04, sides=8)
    # 横向拴马原木横杆（两道）
    p.rod((-1.28, -0.07, 0.94), (1.28, -0.07, 0.92), 0.052, mat_bark, sides=8)
    p.rod((-1.10, -0.07, 0.56), (1.10, -0.07, 0.55), 0.040, mat_wood, sides=8)
    # 垂挂一小段闲置缰绳
    p.rod((-0.42, -0.09, 0.93), (-0.56, -0.22, 0.56), 0.018, mat_rope, sides=6)
    p.rod((-0.56, -0.22, 0.56), (-0.36, -0.18, 0.34), 0.016, mat_rope, sides=6)

    # 旁侧粗木饮马槽（槽身 + 四角支撑腿 + 暗青静水）
    tx, ty = 0.18, 0.62
    p.box((tx, ty, 0.24), (1.28, 0.48, 0.07), mat_wood)
    p.box((tx, ty - 0.21, 0.42), (1.32, 0.06, 0.36), mat_wood)
    p.box((tx, ty + 0.21, 0.42), (1.32, 0.06, 0.36), mat_wood)
    for sx in (-0.63, 0.63):
        p.box((tx + sx, ty, 0.42), (0.06, 0.46, 0.36), mat_wood)
    for sx in (-0.48, 0.48):
        for sy in (-0.18, 0.18):
            p.box((tx + sx, ty + sy, 0.09), (0.08, 0.08, 0.34), mat_bark)
    # 槽内清水面
    p.box((tx, ty, 0.48), (1.18, 0.35, 0.04), mat_water)

    p.flush("B00_HitchingPosts", col, bevel=0.005)


def build_cargo_crates_module(
    col: bpy.types.Collection,
    origin: tuple[float, float, float],
    mats: dict[str, bpy.types.Material],
) -> None:
    """行商木货箱（带内凹箱板、加强木条、斜撑与黑铁包角）+ 粗陶酒坛堆组。"""
    p = Parts()
    mat_crate = mats["crate_wood"]
    mat_wood = mats["old_wood"]
    mat_iron = mats["dark_iron"]

    def add_crate(cx: float, cy: float, cz: float, sx: float, sy: float, sz: float, yaw: float):
        xf = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(yaw, 4, "Z")
        cp = Parts(xf)
        # 内芯箱体
        cp.box((0, 0, sz * 0.5), (sx - 0.05, sy - 0.05, sz - 0.04), mat_crate)
        # 上下木边框与四角立柱条
        for z_bar in (0.045, sz - 0.045):
            cp.box((0, -sy * 0.5 + 0.025, z_bar), (sx, 0.05, 0.08), mat_wood)
            cp.box((0, sy * 0.5 - 0.025, z_bar), (sx, 0.05, 0.08), mat_wood)
            cp.box((-sx * 0.5 + 0.025, 0, z_bar), (0.05, sy, 0.08), mat_wood)
            cp.box((sx * 0.5 - 0.025, 0, z_bar), (0.05, sy, 0.08), mat_wood)
        for bx in (-sx * 0.5 + 0.03, sx * 0.5 - 0.03):
            for by in (-sy * 0.5 + 0.03, sy * 0.5 - 0.03):
                cp.box((bx, by, sz * 0.5), (0.065, 0.065, sz), mat_wood)
                # 黑铁包角
                cp.box((bx, by, sz - 0.035), (0.075, 0.075, 0.065), mat_iron)
                cp.box((bx, by, 0.035), (0.075, 0.075, 0.065), mat_iron)
        # 顶盖木条缝
        cp.box((0, 0, sz + 0.01), (sx - 0.02, 0.07, 0.03), mat_wood)
        # 合并回总 Parts
        base = len(p.verts)
        p.verts.extend(cp.verts)
        for f, sl in zip(cp.faces, cp.slots):
            mat = cp.mats[sl]
            if mat not in p.mats:
                p.mats.append(mat)
            p.faces.append(tuple(base + i for i in f))
            p.slots.append(p.mats.index(mat))

    ox, oy, _ = origin
    # 主货箱堆（茶棚东侧官道北肩）
    z0 = terrain_height(ox, oy) - 0.03
    add_crate(ox, oy, z0, 0.84, 0.72, 0.68, math.radians(-14.0))
    z1 = terrain_height(ox + 0.88, oy - 0.14) - 0.03
    add_crate(ox + 0.88, oy - 0.14, z1, 0.72, 0.64, 0.58, math.radians(6.0))
    # 叠放在主箱上的小货箱
    add_crate(ox + 0.14, oy + 0.04, z0 + 0.67, 0.56, 0.52, 0.46, math.radians(-28.0))
    # 稍靠东路肩的一口单箱
    z2 = terrain_height(ox + 1.48, oy - 0.82) - 0.03
    add_crate(ox + 1.48, oy - 0.82, z2, 0.62, 0.54, 0.50, math.radians(-22.0))

    # 货箱旁紧挨 3 只红布封口酒坛/茶瓮
    for jx, jy, rad, h in [
        (ox - 0.62, oy - 0.28, 0.24, 0.58),
        (ox - 0.34, oy - 0.64, 0.20, 0.48),
        (ox + 0.76, oy - 0.72, 0.22, 0.52),
    ]:
        _add_ceramic_jar(p, (jx, jy), terrain_height(jx, jy) - 0.03, rad, h, mats["ceramic_jar"], mats["cloth_red"])

    p.flush("B00_CargoCrates", col, bevel=0.005)


def build_stone_lantern_module(
    col: bpy.types.Collection,
    origin: tuple[float, float, float],
    mats: dict[str, bpy.types.Material],
) -> Vector:
    """南折岔口古道石灯（给官道南转 B01 处提供一抹温润古风导引光）。"""
    xf = Matrix.Translation(origin)
    p = Parts(xf)
    mat_s = mats["stele_stone"]
    mat_c = mats["stone_cap"]

    # 石台基 + 柱身 + 莲台 + 四柱火袋 + 宝顶石笠
    p.box((0, 0, 0.06), (0.62, 0.62, 0.28), mat_c)
    p.box((0, 0, 0.26), (0.44, 0.44, 0.14), mat_s)
    p.rod((0, 0, 0.30), (0, 0, 1.05), 0.11, mat_s, end=0.095, sides=6)
    p.box((0, 0, 1.10), (0.42, 0.42, 0.11), mat_c)
    # 四角石窗柱
    for sx in (-0.13, 0.13):
        for sy in (-0.13, 0.13):
            p.box((sx, sy, 1.32), (0.055, 0.055, 0.34), mat_s)
    # 翘角石笠屋顶与宝珠
    p.loft(
        [
            [(-0.38, -0.38, 1.48), (0.38, -0.38, 1.48), (0.38, 0.38, 1.48), (-0.38, 0.38, 1.48)],
            [(-0.14, -0.14, 1.72), (0.14, -0.14, 1.72), (0.14, 0.14, 1.72), (-0.14, 0.14, 1.72)],
        ],
        mat_c,
        caps=True,
    )
    p.rod((0, 0, 1.72), (0, 0, 1.86), 0.075, mat_s, end=0.015, sides=8)
    p.flush("B00_RoadLantern", col, bevel=0.006)

    core_world = Vector(origin) + Vector((0, 0, 1.32))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.085, location=core_world)
    core = bpy.context.object
    core.name = "B00_RoadLantern_Core"
    core.data.materials.append(mats["lantern"])
    for c in list(core.users_collection):
        c.objects.unlink(core)
    col.objects.link(core)

    ldata = bpy.data.lights.new("B00_RoadLantern_Glow", type="POINT")
    ldata.energy = 60.0
    ldata.color = (1.0, 0.48, 0.16)
    ldata.shadow_soft_size = 0.18
    lobj = bpy.data.objects.new("B00_RoadLantern_Glow", ldata)
    lobj.location = core_world
    col.objects.link(lobj)
    return core_world


# ---------------------------------------------------------------------------
# 5. 高密写实 CC0 自然植被与青苔荒石散布（严格净空官道、车辙与茶棚 courtyard）
# ---------------------------------------------------------------------------
def populate_nature_assets(
    scene: bpy.types.Scene,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    rng: random.Random,
) -> None:
    lib = CC0AssetLibrary(scene)

    rock_boulder = lib.load("boulder_01", "b00_boulder", sat=0.66, val=0.52, target_max_dim=2.1, override_mat=mats["mossy_boulder"])
    rock_coast1 = lib.load("coast_rocks_01", "b00_coast1", sat=0.64, val=0.50, target_max_dim=2.4, override_mat=mats["mossy_boulder"])
    rock_coast2 = lib.load("coast_rocks_02", "b00_coast2", sat=0.64, val=0.48, target_max_dim=2.2, override_mat=mats["mossy_boulder"])
    rock_small = lib.load("rock_07", "b00_rock_s", sat=0.62, val=0.55, target_max_dim=1.15, override_mat=mats["mossy_boulder"])
    moss_clump = lib.load("moss_01", "b00_moss", hue=0.51, sat=0.72, val=0.50, target_max_dim=0.82)

    fern = lib.load("fern_02", "b00_fern", hue=0.51, sat=0.74, val=0.66, target_height=0.84)
    bush_nettle = lib.load("nettle_plant", "b00_nettle", hue=0.51, sat=0.72, val=0.62, target_height=1.18)
    # 城外官道草坡以青绿野草和暖黄白野花为主，降低长春花紫粉饱和度以防喧宾夺主
    bush_peri = lib.load("periwinkle_plant", "b00_peri", hue=0.50, sat=0.52, val=0.60, target_height=0.86)
    herb_cel = lib.load("celandine_01", "b00_cel", hue=0.50, sat=0.78, val=0.74, target_height=0.54)
    grass_clump = lib.load("grass_medium_01", "b00_grass", hue=0.51, sat=0.72, val=0.68, target_height=0.56)
    wild_flower = lib.load("flower_ursinia", "b00_flower", hue=0.50, sat=0.86, val=0.90, target_height=0.44)
    branches = lib.load("dry_branches_medium_01", "b00_branches", sat=0.68, val=0.62, target_max_dim=1.10)

    tree_green = lib.load("island_tree_01", "b00_tree_green", hue=0.51, sat=0.70, val=0.62, target_height=7.4)
    tree_warm = lib.load(
        "island_tree_01", "b00_tree_warm", hue=0.48, sat=0.68, val=0.68,
        tint_rgb=(0.86, 0.84, 0.62), tint_fac=0.22, target_height=6.2,
    )

    rocks_big = [rock_boulder, rock_coast1, rock_coast2]

    # A) 官道两侧标志性青苔荒石组（护坡、石碑背靠、岔口南坡、树根盘石）
    landmark_rocks = [
        # 指路石碑西北护石与北坡荒石
        (-7.15, 2.75, 1.15), (-4.55, 3.15, 0.85), (-9.60, 3.45, 1.25),
        (-1.10, 4.75, 1.08), (5.55, 4.55, 1.22), (8.25, 2.25, 1.05),
        # 西南草坡与南口荒石（低矮贴地，丰富起伏草坡质感且绝不挡官道）
        (-9.40, -3.15, 1.18), (-7.05, -4.45, 1.28), (-5.85, -6.20, 1.10),
        (-8.95, -6.55, 1.22), (-10.40, -1.85, 0.92),
        # 东南草坡与石灯周围荒石
        (2.25, -5.55, 1.12), (4.85, -6.45, 1.25), (7.85, -6.80, 1.12),
        (10.10, -6.35, 1.18), (-0.55, -6.85, 0.96), (6.50, -0.95, 0.82),
    ]
    for rx, ry, sc in landmark_rocks:
        gz = terrain_height(rx, ry) - 0.18
        lib.spawn(
            rng.choice(rocks_big), col, (rx, ry, gz),
            rot_z=rng.uniform(0, 2 * pi),
            scale=(sc * rng.uniform(0.88, 1.16), sc * rng.uniform(0.82, 1.12), sc * rng.uniform(0.58, 0.84)),
            tilt=(rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14)),
        )
        if rng.random() < 0.72:
            lib.spawn(
                moss_clump if rng.random() < 0.55 else fern,
                col, (rx + rng.uniform(-0.45, 0.45), ry + rng.uniform(-0.45, 0.45), gz + sc * 0.36),
                rot_z=rng.uniform(0, 2 * pi),
                scale=rng.uniform(0.70, 1.18),
            )

    # 路肩散落小荒石（严格留足官道 2.45m 净空）
    for _ in range(38):
        x = rng.uniform(-14.5, 14.5)
        y = rng.uniform(-10.5, 10.5)
        m = road_metrics(x, y)
        if m["d_road"] < 2.45 or m["d_apron"] < 1.18 or in_landmark_clearance(x, y, pad=0.2):
            continue
        gz = terrain_height(x, y) - 0.08
        lib.spawn(
            rock_small, col, (x, y, gz),
            rot_z=rng.uniform(0, 2 * pi),
            scale=rng.uniform(0.42, 0.95),
            tilt=(rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2)),
        )

    # B) 高密分层草坡与低矮野花灌木丛（严格保证官道 2.45m 以上无任何灌木入侵！）
    cluster_centers: list[tuple[float, float, float]] = []
    attempts = 0
    while len(cluster_centers) < 130 and attempts < 3400:
        attempts += 1
        x = rng.uniform(-15.5, 15.5)
        y = rng.uniform(-10.5, 10.5)
        m = road_metrics(x, y)
        if m["d_road"] < 2.55 or m["d_apron"] < 1.20 or in_landmark_clearance(x, y, pad=0.25):
            continue
        cluster_centers.append((x, y, m["d_road"]))

    for cx, cy, d_road in cluster_centers:
        n_sub = rng.randint(4, 6)
        for _ in range(n_sub):
            ox = cx + rng.gauss(0.0, 0.62)
            oy = cy + rng.gauss(0.0, 0.62)
            m = road_metrics(ox, oy)
            if m["d_road"] < 2.55 or m["d_apron"] < 1.22 or in_landmark_clearance(ox, oy, pad=0.18):
                continue
            gz = terrain_height(ox, oy)
            # 靠近路缘或位于官道南侧前景区：严格使用低矮草丛、野花、蕨类，绝不遮挡 42° 视线下的官道！
            if m["d_road"] < 3.45 or oy < -2.6:
                roll = rng.random()
                if roll < 0.42:
                    key, sc = grass_clump, rng.uniform(0.82, 1.35)
                elif roll < 0.64:
                    key, sc = herb_cel, rng.uniform(0.80, 1.25)
                elif roll < 0.82:
                    key, sc = wild_flower, rng.uniform(0.78, 1.25)
                elif roll < 0.94:
                    key, sc = fern, rng.uniform(0.70, 1.08)
                else:
                    key, sc = bush_peri, rng.uniform(0.62, 0.92)
            else:
                roll = rng.random()
                if roll < 0.34:
                    key, sc = bush_nettle, rng.uniform(0.88, 1.48)
                elif roll < 0.56:
                    key, sc = fern, rng.uniform(0.86, 1.36)
                elif roll < 0.74:
                    key, sc = grass_clump, rng.uniform(0.95, 1.50)
                elif roll < 0.86:
                    key, sc = bush_peri, rng.uniform(0.80, 1.28)
                else:
                    key, sc = (wild_flower if rng.random() < 0.6 else herb_cel), rng.uniform(0.85, 1.30)

            lib.spawn(
                key, col, (ox, oy, gz - 0.04),
                rot_z=rng.uniform(0, 2 * pi),
                scale=sc,
                tilt=(rng.uniform(-0.09, 0.09), rng.uniform(-0.09, 0.09)),
            )

    # 路肩细密草缘过渡带（在 2.32~2.85m 之间撒矮细草与零星野花，柔化夯土路与草坡接缝，绝不侵入行车道）
    for _ in range(135):
        x = rng.uniform(-13.5, 13.5)
        y = rng.uniform(-9.5, 9.0)
        m = road_metrics(x, y)
        if 2.32 <= m["d_road"] <= 2.85 and m["d_apron"] > 1.15 and not in_landmark_clearance(x, y, pad=0.12):
            gz = terrain_height(x, y)
            lib.spawn(
                rng.choice([grass_clump, grass_clump, herb_cel, wild_flower]),
                col, (x, y, gz - 0.03),
                rot_z=rng.uniform(0, 2 * pi),
                scale=rng.uniform(0.62, 1.02),
            )

    # 路边零星枯枝碎木
    for _ in range(34):
        x = rng.uniform(-13.0, 13.0)
        y = rng.uniform(-9.0, 8.5)
        m = road_metrics(x, y)
        if 2.15 < m["d_road"] < 4.5 and m["d_apron"] > 1.1 and not in_landmark_clearance(x, y):
            lib.spawn(
                branches, col, (x, y, terrain_height(x, y) + 0.01),
                rot_z=rng.uniform(0, 2 * pi), scale=rng.uniform(0.55, 1.02),
            )

    # C) 高大古树（严格部署在官道北侧后坡与极远四角，2.5D 42° 视角下绝不向前遮挡官道与茶棚！）
    ancient_trees = [
        # 西北侧高大古树（衬托指路石碑与出城远景）
        (-10.4, 5.4, 1.18, tree_green),
        (-7.0, 6.8, 1.12, tree_warm),
        (-3.2, 7.6, 1.18, tree_green),
        # 茶棚背后与东北高坡古树（与茶棚飞檐构成经典古风山水构图）
        (1.8, 8.2, 1.15, tree_green),
        (6.6, 6.2, 1.22, tree_green),
        (9.8, 4.4, 1.14, tree_warm),
        (11.6, 1.6, 1.05, tree_green),
        # 画面最左下角/右下角远外框景（仅边缘叶梢轻拂画框外缘，绝不盖住任何路面！）
        (-13.4, -7.4, 0.92, tree_green),
        (13.2, -8.2, 0.95, tree_warm),
    ]
    for tx, ty, sc, key in ancient_trees:
        lib.spawn(
            key, col, (tx, ty, terrain_height(tx, ty) - 0.14),
            rot_z=rng.uniform(0, 2 * pi),
            scale=sc,
        )

    # D) 西北角与东北角点缀少量矮修竹（绝不放在前景南侧遮挡官道，同时保持与 B01 生态连续）
    culms: list[tuple[float, float, float, float, float]] = []
    bamboo_zones = [
        (-8.6, 4.2, 1.1, 0.9, 10),
        (8.4, 2.8, 1.1, 1.0, 10),
    ]
    for zx, zy, rx, ry, count in bamboo_zones:
        for _ in range(count):
            bx = zx + rng.uniform(-rx, rx)
            by = zy + rng.uniform(-ry, ry)
            m = road_metrics(bx, by)
            if m["d_road"] < 2.8 or in_landmark_clearance(bx, by, pad=0.4):
                continue
            bz = terrain_height(bx, by) - 0.08
            h = rng.uniform(4.8, 6.8)
            lean_ang = math.atan2(FORK_CENTER_2D.y - by, FORK_CENTER_2D.x - bx) + rng.uniform(-0.8, 0.8)
            culms.append((bx, by, bz, h, lean_ang))
    if culms:
        build_bamboo_grove_module(col, culms, mats, rng, name="B00_RoadsideBamboo")


# ---------------------------------------------------------------------------
# 6. 相机与四通道导出（与 B01 100% 像素级同源）
# ---------------------------------------------------------------------------
def setup_b00_camera(scene: bpy.types.Scene, ortho_scale: float = 22.0) -> bpy.types.Object:
    cam_data = bpy.data.cameras.new("B00_OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_data.clip_start = 0.1
    cam_data.clip_end = 250.0
    cam_obj = bpy.data.objects.new("B00_OrthoCam", cam_data)
    scene.collection.objects.link(cam_obj)

    # 与 b01_v3.py 完全一致的 42° 锁视角正交俯视（dist=46.0, ortho_scale=22.0）
    target = Vector((0.0, 0.35, 0.35))
    dist = 46.0
    elev = math.radians(42.0)
    cam_pos = target + Vector((0.0, -dist * cos(elev), dist * sin(elev)))
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj
    return cam_obj


def render_b00_passes(
    scene: bpy.types.Scene,
    out_dir: Path,
    near_dist: float = 34.0,
    far_dist: float = 58.0,
    height_min: float = -0.5,
    height_max: float = 6.5,
) -> dict[str, Path]:
    """复用 kit/render_passes.py 的精确深度/高度/地面受光着色器，适配 B00 地表对象前缀。"""
    out_dir.mkdir(parents=True, exist_ok=True)
    depth_path = out_dir / "depth.png"
    height_path = out_dir / "height.png"
    light_path = out_dir / "light.png"

    d_mat = _make_camera_depth_material(near_dist, far_dist)
    h_mat = _make_world_height_material(height_min, height_max)
    try:
        _render_override_pass(scene, d_mat, depth_path, color_depth="16")
        _render_override_pass(scene, h_mat, height_path, color_depth="8")
    finally:
        bpy.data.materials.remove(d_mat, do_unlink=True)
        bpy.data.materials.remove(h_mat, do_unlink=True)

    # 地面受光参考图：仅地形、散铺石板与茶棚青石台基在相机中可见，茶棚顶/立柱/石碑/古树/灌木仅投射真实阴影
    vl = scene.view_layers[0]
    old_override = vl.material_override
    old_samples = scene.cycles.samples
    old_denoise = scene.cycles.use_denoising
    old_cmode = scene.render.image_settings.color_mode
    old_cdepth = scene.render.image_settings.color_depth
    old_path = scene.render.filepath

    l_mat = _make_ground_light_receiver_material()
    hidden_state: list[tuple[bpy.types.Object, bool]] = []
    ground_prefixes = ("B00_Terrain", "B00_RoadFlagstones", "B00_TeaPavilion_Platform", "B00_Stele_Base")
    try:
        for obj in scene.objects:
            if obj.type != "MESH":
                continue
            if not obj.name.startswith(ground_prefixes):
                hidden_state.append((obj, obj.visible_camera))
                obj.visible_camera = False
        vl.material_override = l_mat
        scene.cycles.samples = 16
        scene.cycles.use_denoising = True
        scene.render.image_settings.color_mode = "BW"
        scene.render.image_settings.color_depth = "8"
        scene.render.filepath = str(light_path)
        bpy.ops.render.render(write_still=True)
    finally:
        for obj, prev in hidden_state:
            obj.visible_camera = prev
        vl.material_override = old_override
        scene.cycles.samples = old_samples
        scene.cycles.use_denoising = old_denoise
        scene.render.image_settings.color_mode = old_cmode
        scene.render.image_settings.color_depth = old_cdepth
        scene.render.filepath = old_path
        bpy.data.materials.remove(l_mat, do_unlink=True)

    return {"depth": depth_path, "height": height_path, "light": light_path}


def _project_to_pixel(scene: bpy.types.Scene, cam_obj: bpy.types.Object, pt: Vector) -> tuple[int, int]:
    """将世界坐标投影到输出图像像素坐标 (px, py)，左上角为原点。"""
    from bpy_extras.object_utils import world_to_camera_view

    co = world_to_camera_view(scene, cam_obj, pt)
    px = int(round(co.x * scene.render.resolution_x))
    py = int(round((1.0 - co.y) * scene.render.resolution_y))
    return px, py


# ---------------------------------------------------------------------------
# 7. 主入口
# ---------------------------------------------------------------------------
def main() -> None:
    t0 = time.perf_counter()
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []

    def get_arg(flag: str, default: str) -> str:
        return args[args.index(flag) + 1] if flag in args else default

    samples = int(get_arg("--samples", "32"))
    res_x = int(get_arg("--res-x", "2048"))
    res_y = int(get_arg("--res-y", "1024"))
    out_path = Path(get_arg("--out", str(ASSETS_ROOT / "work" / "b00-v1" / "b00-beauty-2048.png"))).resolve()
    save_blend = get_arg("--save-blend", str(ASSETS_ROOT / "maps" / "b00-v1.blend"))

    scene = reset_and_setup_cycles(samples=samples, res_x=res_x, res_y=res_y)
    sun_dir = setup_cinematic_lighting(scene)
    rng = random.Random(20261228)

    col_env = bpy.data.collections.new("B00_Environment")
    scene.collection.children.link(col_env)

    mats = build_material_pack()
    build_terrain_and_flagstones(col_env, mats, rng)

    # 官道北侧核心人文布景：茶棚/驿亭 + 指路青石碑 + 拴马木桩 + 货箱酒坛 + 南口石灯
    pav_lanterns = build_tea_pavilion_module(
        col_env,
        origin=(
            TEA_PAVILION_ORIGIN_2D.x,
            TEA_PAVILION_ORIGIN_2D.y,
            terrain_height(TEA_PAVILION_ORIGIN_2D.x, TEA_PAVILION_ORIGIN_2D.y),
        ),
        rot_z=TEA_PAVILION_ROT_Z,
        mats=mats,
        rng=rng,
    )
    build_road_stele_module(
        col_env,
        origin=(ROAD_STELE_2D.x, ROAD_STELE_2D.y, terrain_height(ROAD_STELE_2D.x, ROAD_STELE_2D.y)),
        rot_z=ROAD_STELE_ROT_Z,
        mats=mats,
    )
    build_hitching_post_module(
        col_env,
        origin=(HITCHING_POST_2D.x, HITCHING_POST_2D.y, terrain_height(HITCHING_POST_2D.x, HITCHING_POST_2D.y)),
        rot_z=HITCHING_POST_ROT_Z,
        mats=mats,
    )
    build_cargo_crates_module(
        col_env,
        origin=(CARGO_CRATES_2D.x, CARGO_CRATES_2D.y, terrain_height(CARGO_CRATES_2D.x, CARGO_CRATES_2D.y)),
        mats=mats,
    )
    road_lantern_pos = build_stone_lantern_module(
        col_env,
        origin=(ROAD_LANTERN_2D.x, ROAD_LANTERN_2D.y, terrain_height(ROAD_LANTERN_2D.x, ROAD_LANTERN_2D.y)),
        mats=mats,
    )

    # 高密 CC0 写实自然资产（古树、青苔荒石、灌木草坡与野花）
    populate_nature_assets(scene, col_env, mats, rng)

    # 不可见树冠遮光代理（压暗四周远坡边缘，让中央宽阔官道、指路碑、茶棚门前与东侧货箱浴在电影级暖光束中）
    shadow_zones = [
        (-10.2, 5.2, 3.6),
        (-5.6, 7.0, 3.4),
        (7.2, 6.0, 3.8),
        (11.2, 2.4, 3.4),
        (-9.4, -5.6, 3.6),
        (5.2, -7.4, 3.6),
        (10.2, -6.6, 3.6),
    ]
    build_canopy_gobo_proxy(col_env, sun_dir, shadow_zones, mats["bamboo_leaf_dark"], rng)

    cam_obj = setup_b00_camera(scene, ortho_scale=22.0)
    bpy.context.view_layer.update()

    # 输出关键路点与地标的世界坐标及像素坐标（便于后续接入 worldManifest / 编辑器）
    anchors = {
        "west_gate_entry": Vector((-10.8, 0.61, terrain_height(-10.8, 0.61))),
        "road_fork_center": Vector((FORK_CENTER_2D.x, FORK_CENTER_2D.y, terrain_height(FORK_CENTER_2D.x, FORK_CENTER_2D.y))),
        "south_b01_exit": Vector((-3.38, -7.50, terrain_height(-3.38, -7.50))),
        "east_road_exit": Vector((10.8, -4.02, terrain_height(10.8, -4.02))),
        "tea_pavilion": Vector((TEA_PAVILION_ORIGIN_2D.x, TEA_PAVILION_ORIGIN_2D.y, terrain_height(TEA_PAVILION_ORIGIN_2D.x, TEA_PAVILION_ORIGIN_2D.y))),
        "road_stele": Vector((ROAD_STELE_2D.x, ROAD_STELE_2D.y, terrain_height(ROAD_STELE_2D.x, ROAD_STELE_2D.y))),
        "hitching_posts": Vector((HITCHING_POST_2D.x, HITCHING_POST_2D.y, terrain_height(HITCHING_POST_2D.x, HITCHING_POST_2D.y))),
        "cargo_crates": Vector((CARGO_CRATES_2D.x, CARGO_CRATES_2D.y, terrain_height(CARGO_CRATES_2D.x, CARGO_CRATES_2D.y))),
        "pavilion_lantern_west": pav_lanterns["lantern_west"],
        "pavilion_lantern_east": pav_lanterns["lantern_east"],
        "road_stone_lantern": road_lantern_pos,
    }
    print("[B00 V1] 关键地标与路点坐标（World XYZ -> Pixel XY）:")
    for k, v in anchors.items():
        px, py = _project_to_pixel(scene, cam_obj, v)
        print(f"  - {k}: world=({v.x:.2f}, {v.y:.2f}, {v.z:.2f}) -> px=({px}, {py})")

    if save_blend:
        bp = Path(save_blend).resolve()
        bp.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(bp), compress=True)
        print(f"[B00 V1] 已保存可编辑母版工程: {bp}")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)

    if "--passes" in args:
        passes = render_b00_passes(
            scene, out_path.parent, near_dist=34.0, far_dist=58.0, height_min=-0.5, height_max=6.5
        )
        print(f"[B00 V1] 已输出精确深度与遮挡通道: {passes}")

    elapsed = time.perf_counter() - t0
    print(f"[B00 V1] OptiX 渲染完成 -> {out_path} ({elapsed:.1f}s)")


if __name__ == "__main__":
    main()
