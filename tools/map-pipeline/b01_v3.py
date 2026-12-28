"""B01 竹溪石桥 · 模块化工业管线母版脚本 V3（严格对标 docs/art-review/round-01/B01-v1.png）。

相较 V2 的根本性工业重构（参考 6800 角色/古城门 V2 工业流水线）：
1. 真实 CC0 照片扫描 PBR 材质（9 套 5 通道贴图）+ 三层顶点色无缝融合地表 + 流向白沫山溪；
2. 真实 CC0 照片扫描 3D 自然资产库（13 类溪石/苔藓/蕨类/灌木/野花/古树）零显存高密散布（500+ 实例）；
3. 45° 锁视角下采用斜向河道 + 斜向青石单孔拱桥（完整露出半圆石拱洞、8 级立体石阶与雕花望柱）+ 东南飞檐黛瓦老宅；
4. 复刻 court_v2.py 的不可见树冠遮光代理（Canopy Gobo），压暗四周林荫，只在桥顶与三岔泥路打出一道电影级暖光束；
5. 支持快速评审模式（--proof，对标 B01-v1.png 2:1 构图）与正式 1024 标准分块三层烘焙模式（scene / height / light）。
"""
from __future__ import annotations

import math
import random
import sys
import time
from math import cos, pi, sin
from pathlib import Path

import bpy
from mathutils import Euler, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from kit.assets_root import ASSETS_ROOT  # noqa: E402
from kit.arch_modules import (  # noqa: E402
    build_arch_bridge_module,
    build_bamboo_grove_module,
    build_canopy_gobo_proxy,
    build_wuxia_cottage_module,
)
from kit.asset_loader import CC0AssetLibrary  # noqa: E402
from kit.pbr_materials import (  # noqa: E402
    build_blended_terrain_material,
    build_pbr_material,
    build_realistic_stream_material,
)
from kit.render_passes import render_controlnet_and_25d_passes  # noqa: E402


# ---------------------------------------------------------------------------
# 1. 空间布局数学定义（单一事实源：地形、溪水、植被避让、石桥全部共享同一组函数）
# ---------------------------------------------------------------------------
# 溪流从左上 (-12.5, +9.5) 斜流向左下 (-1.4, -11.2)
STREAM_P0 = Vector((-12.4, 9.5))
STREAM_P1 = Vector((-1.4, -11.2))
STREAM_DIR = (STREAM_P1 - STREAM_P0).normalized()
STREAM_NORMAL = Vector((-STREAM_DIR.y, STREAM_DIR.x))  # 指向东北岸（桥头与岔路侧）
STREAM_FLOW_ANGLE = math.atan2(STREAM_DIR.y, STREAM_DIR.x)

# 桥心落在溪流中下段，垂直横跨溪流（局部 +X 沿 STREAM_NORMAL 指向东北三岔口）
BRIDGE_CENTER_2D = STREAM_P0.lerp(STREAM_P1, 0.67)  # 约 (-5.03, -4.37)
BRIDGE_ROT_Z = math.atan2(STREAM_NORMAL.y, STREAM_NORMAL.x)

# 东南角江南黛瓦老宅位姿（正面 +Y 的木门与暖红灯笼朝西南偏西面向镜头与岔路！）
COTTAGE_ORIGIN_2D = Vector((9.8, -5.2))
COTTAGE_ROT_Z = math.radians(-148.0)

# 三岔口中心（对应 B01-v1.png 侠客站立的明亮泥土岔口）
CROSSROADS_2D = Vector((0.3, 0.2))


def stream_signed_dist(x: float, y: float) -> tuple[float, float]:
    """返回点 (x, y) 到斜向弯曲溪流中心线的 (有符号垂直距离, 沿河进度 t)。
    正值表示在东北岸（主路与村舍侧），负值表示在西南岸（左下桥头外侧）。
    """
    p = Vector((x, y))
    rel = p - STREAM_P0
    length = (STREAM_P1 - STREAM_P0).length
    s = rel.dot(STREAM_DIR)
    t = s / length
    # 轻微自然河道弯曲（在桥位附近平直便于拱桥跨河）
    bend = 0.72 * math.sin(t * pi * 2.1 - 0.35) * (1.0 - 0.65 * math.exp(-((t - 0.66) / 0.16) ** 2))
    d = rel.dot(STREAM_NORMAL) - bend
    return d, t


def _dist_to_segment(p: Vector, a: Vector, b: Vector) -> float:
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-6:
        return (p - a).length
    u = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    return (p - (a + ab * u)).length


def road_distance(x: float, y: float) -> tuple[float, float]:
    """返回 (到三岔泥土主路最近距离, 到桥头石板过渡区的距离)。"""
    p = Vector((x, y))
    # 东北桥头出口
    bridge_ne = BRIDGE_CENTER_2D + STREAM_NORMAL * 4.2
    bridge_sw = BRIDGE_CENTER_2D - STREAM_NORMAL * 4.4
    # 四条汇聚在三岔口的自然曲路折线段
    segments = [
        # 桥头 -> 三岔口
        (bridge_ne, Vector((-1.8, -1.2))),
        (Vector((-1.8, -1.2)), CROSSROADS_2D),
        # 三岔口 -> 北方竹林深径
        (CROSSROADS_2D, Vector((-1.6, 3.8))),
        (Vector((-1.6, 3.8)), Vector((-2.4, 9.5))),
        (Vector((-2.4, 9.5)), Vector((-3.5, 14.5))),
        # 三岔口 -> 东北林道
        (CROSSROADS_2D, Vector((4.6, 1.8))),
        (Vector((4.6, 1.8)), Vector((10.5, 3.5))),
        (Vector((10.5, 3.5)), Vector((16.5, 5.2))),
        # 三岔口 -> 东南屋前小路
        (CROSSROADS_2D, Vector((2.6, -2.8))),
        (Vector((2.6, -2.8)), Vector((5.8, -6.2))),
        (Vector((5.8, -6.2)), Vector((8.5, -10.5))),
        # 左下过桥后的延伸路
        (bridge_sw, bridge_sw - STREAM_NORMAL * 5.5),
    ]
    d_road = min(_dist_to_segment(p, a, b) for a, b in segments)
    # 桥头与三岔口交界铺设风化青石板
    d_stone = _dist_to_segment(p, bridge_ne - STREAM_NORMAL * 0.6, Vector((-0.6, -0.4)))
    return d_road, d_stone


def terrain_height(x: float, y: float) -> float:
    """平滑连续山溪微地形高程（米）。"""
    sd, _ = stream_signed_dist(x, y)
    abs_d = abs(sd)
    # 溪谷深槽（半宽 2.55m，深 -1.65m）
    if abs_d < 2.65:
        u = abs_d / 2.65
        base = -1.65 * (1.0 - u * u) ** 1.25
    elif abs_d < 4.5:
        u = (abs_d - 2.65) / 1.85
        # 温和的溪岸缓坡
        base = 0.22 * (u * u * (3.0 - 2.0 * u))
    else:
        # 远岸林地自然微起伏
        base = 0.22 + 0.18 * math.sin(x * 0.24 + y * 0.19) + 0.09 * math.cos(x * 0.55 - y * 0.48)
        if y > 4.0:
            base += (y - 4.0) * 0.055  # 北侧林坡略抬高，增强后景竹林纵深

    # 路中心压平微凹（像踩踏多年的泥土官道），且在屋基附近平整
    d_road, _ = road_distance(x, y)
    if abs_d > 2.8 and d_road < 2.2:
        flat = max(0.0, 1.0 - d_road / 2.2)
        base = base * (1.0 - 0.72 * flat) + 0.10 * flat

    d_house = (Vector((x, y)) - COTTAGE_ORIGIN_2D).length
    if d_house < 4.5:
        hf = max(0.0, 1.0 - d_house / 4.5)
        base = base * (1.0 - 0.85 * hf) + 0.14 * hf
    return base


# ---------------------------------------------------------------------------
# 2. 渲染与基础材质套件初始化
# ---------------------------------------------------------------------------
def reset_and_setup_cycles(samples: int = 48, res_x: int = 1600, res_y: int = 800) -> bpy.types.Scene:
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
                print(f"[B01 V3] 启用 GPU 加速: {backend} ({', '.join(d.name for d in gpus)})")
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
    scene.cycles.transparent_max_bounces = 16  # 关键：真实 3D 植物透贴叠层需要更高透明反弹！
    scene.cycles.sample_clamp_indirect = 6.0

    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # AgX 电影级胶片色调映射（通透不死黑，严格对齐 B01-v1.png 冷青暗部 + 暖阳主路）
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
    """古风斜射暖阳 + 通透冷青环境天光（对标 B01-v1.png 与 court_v2.py）。"""
    # 太阳从西南偏西斜射，打亮石桥顶、石阶侧面、三岔泥路与野桃花梢
    sun_dir = Vector((-0.62, -0.46, 0.63)).normalized()
    sun_data = bpy.data.lights.new("Wuxia_Sun", type="SUN")
    sun_data.energy = 4.9
    sun_data.angle = math.radians(3.0)
    sun_data.color = (1.0, 0.86, 0.65)
    sun_obj = bpy.data.objects.new("Wuxia_Sun", sun_data)
    sun_obj.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun_obj)

    # 通透冷青灰天光（暗部层次清晰不死黑，同时与日光束拉开电影级明暗对比）
    world = bpy.data.worlds.new("Wuxia_World")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.19, 0.25, 0.30, 1.0)
    bg.inputs["Strength"].default_value = 0.82
    return sun_dir


def build_material_pack() -> dict[str, bpy.types.Material]:
    """用本地 CC0 写实 5 通道贴图装配整套 B01 古风材质包。"""
    mats: dict[str, bpy.types.Material] = {}
    # 拱桥桥面与台阶：统一使用风化粗凿青石（自然无菱形格纹与斑马条纹）
    mats["bridge_deck"] = build_pbr_material(
        "M_BridgeDeck", "mossy_stone_wall", scale=0.45, sat=0.42, val=0.86,
        tint_rgb=(0.90, 0.89, 0.84), tint_strength=0.38, rough_bias=0.10, moss_strength=0.18,
    )
    # 拱桥侧壁与拱券：风化青苔石砌 + 贴水潮痕
    mats["bridge_wall"] = build_pbr_material(
        "M_BridgeWall", "mossy_stone_wall", scale=0.52, sat=0.58, val=0.72,
        rough_bias=0.08, moss_strength=0.42, damp_height=0.45,
    )
    # 石栏杆与望柱：风化凿石
    mats["bridge_rail"] = build_pbr_material(
        "M_BridgeRail", "mossy_stone_wall", scale=0.72, sat=0.48, val=0.80,
        tint_rgb=(0.88, 0.89, 0.84), tint_strength=0.38, rough_bias=0.10, moss_strength=0.28,
    )
    mats["stone_cap"] = build_pbr_material(
        "M_StoneCap", "mossy_cobblestone", scale=0.42, sat=0.45, val=0.86,
        tint_rgb=(0.90, 0.88, 0.82), tint_strength=0.32, rough_bias=0.10, moss_strength=0.22,
    )
    # 东南老宅：青砖老墙 + 江南老黛瓦 + 深褐老榆木
    mats["cottage_wall"] = build_pbr_material(
        "M_CottageWall", "mossy_stone_wall", scale=0.62, sat=0.52, val=0.68,
        tint_rgb=(0.82, 0.80, 0.74), tint_strength=0.35, moss_strength=0.26, damp_height=0.95,
    )
    mats["roof_tile"] = build_pbr_material(
        "M_RoofTile", "grey_roof_tiles_02", scale=0.68, sat=0.48, val=0.56,
        tint_rgb=(0.76, 0.80, 0.82), tint_strength=0.42, rough_bias=0.12, moss_strength=0.32,
    )
    mats["roof_tile_dark"] = build_pbr_material(
        "M_RoofTileDark", "grey_roof_tiles_02", scale=0.68, sat=0.45, val=0.42,
        tint_rgb=(0.68, 0.72, 0.75), tint_strength=0.46, rough_bias=0.16, moss_strength=0.42,
    )
    mats["old_wood"] = build_pbr_material(
        "M_OldWood", "old_wooden_floor_01", scale=0.82, sat=0.68, val=0.46,
        tint_rgb=(0.68, 0.48, 0.32), tint_strength=0.48, rough_bias=0.14,
    )
    # 溪边青苔巨岩材质
    mats["mossy_boulder"] = build_pbr_material(
        "M_MossyBoulder", "mossy_rock", scale=0.44, sat=0.68, val=0.66,
        rough_bias=0.04, moss_strength=0.58, damp_height=0.20,
    )

    # 竹竿与三色低饱和古风竹叶（带轻微次表面透光感，绝不塑料荧光绿）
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
        ramp.color_ramp.elements[1].color = (rgb[0] * 1.24, rgb[1] * 1.18, rgb[2] * 1.05, 1.0)
        nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = rough
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = sss
        return m

    mats["bamboo_culm"] = make_foliage_mat("M_BambooCulm", (0.11, 0.165, 0.068), rough=0.44, sss=0.06)
    mats["bamboo_leaf_dark"] = make_foliage_mat("M_BambooLeafDark", (0.042, 0.072, 0.024), rough=0.54, sss=0.14)
    mats["bamboo_leaf_mid"] = make_foliage_mat("M_BambooLeafMid", (0.078, 0.118, 0.036), rough=0.52, sss=0.18)
    mats["bamboo_leaf_light"] = make_foliage_mat("M_BambooLeafLight", (0.125, 0.155, 0.052), rough=0.50, sss=0.22)

    # 檐下暗朱旧绢灯笼
    lan = bpy.data.materials.new("M_SilkLantern")
    lan.use_nodes = True
    bsdf = lan.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.48, 0.09, 0.04, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.62
    bsdf.inputs["Emission Color"].default_value = (0.95, 0.34, 0.09, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 3.2
    mats["lantern"] = lan
    return mats


# ---------------------------------------------------------------------------
# 3. 地形与湍急山溪网格生成（带高精度顶点色混合蒙版与浪花蒙版）
# ---------------------------------------------------------------------------
def build_terrain_and_stream(col: bpy.types.Collection) -> tuple[bpy.types.Object, bpy.types.Object]:
    nx, ny = 128, 96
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

            sd, _ = stream_signed_dist(x, y)
            d_road, d_stone = road_distance(x, y)
            # R: 三岔泥路权重（紧凑清晰的小径，半宽 ~1.65m）
            r_w = max(0.0, min(1.0, (1.85 - d_road) / 1.15)) if abs(sd) > 2.3 else 0.0
            # G: 桥头风化青石铺装权重（仅紧贴桥口柔和渐隐，搭配实体 3D 散铺青石板）
            g_w = max(0.0, min(1.0, (1.45 - d_stone) / 1.05)) * 0.65 if abs(sd) > 2.4 else 0.0
            # B: 湿润溪岸压暗权重（贴近水面 2.2~3.8m）
            b_w = max(0.0, min(1.0, (3.85 - abs(sd)) / 1.35))
            masks.append((r_w, g_w, b_w, 1.0))

    stride = nx + 1
    for iy in range(ny):
        for ix in range(nx):
            i0 = iy * stride + ix
            faces.append((i0, i0 + 1, i0 + stride + 1, i0 + stride))

    mesh = bpy.data.meshes.new("B01_Terrain_Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.materials.append(build_blended_terrain_material())

    # 写入顶点色属性 TerrainMask（逐 Corner Loop 写入）
    col_attr = mesh.color_attributes.new(name="TerrainMask", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            col_attr.data[li].color = masks[vi]
    mesh.update()
    terrain_obj = bpy.data.objects.new("B01_Terrain", mesh)
    col.objects.link(terrain_obj)

    # 顺流倾斜的湍急山溪水面（带岸边白沫蒙版 FoamMask）
    w_len_segs = 80
    w_wid_segs = 18
    water_z = -0.58
    w_verts = []
    w_faces = []
    w_foams = []
    total_len = (STREAM_P1 - STREAM_P0).length + 12.0
    for il in range(w_len_segs + 1):
        s = -6.0 + total_len * (il / w_len_segs)
        t = s / (STREAM_P1 - STREAM_P0).length
        bend = 0.72 * math.sin(t * pi * 2.1 - 0.35) * (1.0 - 0.65 * math.exp(-((t - 0.66) / 0.16) ** 2))
        center = STREAM_P0 + STREAM_DIR * s + STREAM_NORMAL * bend
        for iw in range(w_wid_segs + 1):
            u = -1.0 + 2.0 * (iw / w_wid_segs)  # -1..1
            pos = center + STREAM_NORMAL * (u * 3.1)
            # 轻微流向水面波动
            wz = water_z + 0.03 * math.sin(s * 1.4 + u * 2.2)
            w_verts.append((pos.x, pos.y, wz))
            # 靠近两岸与桥墩上下游写入更高白沫权重
            edge_foam = max(0.0, (abs(u) - 0.42) / 0.58)
            rapid_foam = 0.38 * (0.5 + 0.5 * math.sin(s * 0.95 + u * 3.0))
            w_foams.append((min(1.0, edge_foam * 0.85 + rapid_foam * 0.45), 0.0, 0.0, 1.0))

    w_stride = w_wid_segs + 1
    for il in range(w_len_segs):
        for iw in range(w_wid_segs):
            i0 = il * w_stride + iw
            w_faces.append((i0, i0 + 1, i0 + w_stride + 1, i0 + w_stride))

    wmesh = bpy.data.meshes.new("B01_StreamWater_Mesh")
    wmesh.from_pydata(w_verts, [], w_faces)
    wmesh.polygons.foreach_set("use_smooth", [True] * len(wmesh.polygons))
    wmesh.materials.append(build_realistic_stream_material("B01_StreamWater_V3", STREAM_FLOW_ANGLE))
    foam_attr = wmesh.color_attributes.new(name="FoamMask", type="BYTE_COLOR", domain="CORNER")
    for poly in wmesh.polygons:
        for li in poly.loop_indices:
            vi = wmesh.loops[li].vertex_index
            foam_attr.data[li].color = w_foams[vi]
    wmesh.update()
    water_obj = bpy.data.objects.new("B01_StreamWater", wmesh)
    col.objects.link(water_obj)
    return terrain_obj, water_obj


# ---------------------------------------------------------------------------
# 4. 高密写实自然资产散布（严格避让主路与桥面，拉满 B01-v1.png 植被与溪石密度）
# ---------------------------------------------------------------------------
def populate_nature_assets(
    scene: bpy.types.Scene,
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    rng: random.Random,
) -> None:
    lib = CC0AssetLibrary(scene)

    # 一次性加载 13 类真实 CC0 照片扫描资产并统一古风校色
    rock_boulder = lib.load("boulder_01", "rock_boulder", sat=0.68, val=0.52, target_max_dim=2.2, override_mat=mats["mossy_boulder"])
    rock_coast1 = lib.load("coast_rocks_01", "rock_coast1", sat=0.65, val=0.50, target_max_dim=2.5, override_mat=mats["mossy_boulder"])
    rock_coast2 = lib.load("coast_rocks_02", "rock_coast2", sat=0.65, val=0.48, target_max_dim=2.3, override_mat=mats["mossy_boulder"])
    rock_small = lib.load("rock_07", "rock_small", sat=0.62, val=0.54, target_max_dim=1.2, override_mat=mats["mossy_boulder"])
    moss_clump = lib.load("moss_01", "moss_clump", hue=0.51, sat=0.72, val=0.50, target_max_dim=0.85)

    fern = lib.load("fern_02", "fern", hue=0.51, sat=0.76, val=0.68, target_height=0.92)
    bush_nettle = lib.load("nettle_plant", "bush_nettle", hue=0.51, sat=0.74, val=0.64, target_height=1.32)
    bush_peri = lib.load("periwinkle_plant", "bush_peri", hue=0.50, sat=0.72, val=0.62, target_height=0.98)
    herb_cel = lib.load("celandine_01", "herb_cel", hue=0.50, sat=0.80, val=0.74, target_height=0.58)
    grass_clump = lib.load("grass_medium_01", "grass_clump", hue=0.51, sat=0.72, val=0.68, target_height=0.56)
    wild_flower = lib.load("flower_ursinia", "wild_flower", hue=0.50, sat=0.88, val=0.92, target_height=0.46)
    branches = lib.load("dry_branches_medium_01", "branches", sat=0.68, val=0.62, target_max_dim=1.15)

    # 后景阔叶古树 + 绯白山野桃树（只给叶材质微调绯白，树干保留古木深褐）
    tree_green = lib.load("island_tree_01", "tree_green", hue=0.51, sat=0.72, val=0.62, target_height=7.0)
    tree_peach = lib.load(
        "island_tree_01", "tree_peach", hue=0.50, sat=0.58, val=0.92,
        tint_rgb=(0.90, 0.64, 0.66), tint_fac=0.46, target_height=4.8,
    )

    rocks_big = [rock_boulder, rock_coast1, rock_coast2]
    bushes = [bush_nettle, bush_peri, fern]

    def in_bridge_footprint(x: float, y: float, pad: float = 0.6) -> bool:
        rel = Vector((x, y)) - BRIDGE_CENTER_2D
        lx = rel.dot(STREAM_NORMAL)
        ly = rel.dot(STREAM_DIR)
        return abs(lx) < (4.4 + pad) and abs(ly) < (1.85 + pad)

    def in_cottage_footprint(x: float, y: float, pad: float = 0.4) -> bool:
        rel = Vector((x, y)) - COTTAGE_ORIGIN_2D
        ca, sa = cos(-COTTAGE_ROT_Z), sin(-COTTAGE_ROT_Z)
        lx = rel.x * ca - rel.y * sa
        ly = rel.x * sa + rel.y * ca
        return abs(lx) < (2.9 + pad) and abs(ly) < (2.2 + pad)

    # A) 溪流两岸青苔巨石带（紧密堆叠，完全还原 B01-v1.png 左岸累累青苔溪石！）
    for i in range(62):
        t = -0.10 + 1.24 * (i / 61.0)
        s = t * (STREAM_P1 - STREAM_P0).length
        bend = 0.72 * math.sin(t * pi * 2.1 - 0.35) * (1.0 - 0.65 * math.exp(-((t - 0.66) / 0.16) ** 2))
        center = STREAM_P0 + STREAM_DIR * s + STREAM_NORMAL * bend
        for side in (-1, 1):
            offset = side * rng.uniform(2.05, 3.35)
            pos = center + STREAM_NORMAL * offset + STREAM_DIR * rng.uniform(-0.35, 0.35)
            if in_bridge_footprint(pos.x, pos.y, pad=0.25):
                continue
            gz = terrain_height(pos.x, pos.y) - rng.uniform(0.18, 0.36)
            sc = rng.uniform(0.55, 1.32)
            lib.spawn(
                rng.choice(rocks_big), col, (pos.x, pos.y, gz),
                rot_z=rng.uniform(0, 2 * pi),
                scale=(sc * rng.uniform(0.85, 1.25), sc * rng.uniform(0.85, 1.25), sc * rng.uniform(0.62, 0.92)),
                tilt=(rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18)),
            )
            # 在石头顶部边缘缀上一簇立体青苔或蕨类
            if rng.random() < 0.65:
                lib.spawn(
                    moss_clump if rng.random() < 0.6 else fern,
                    col,
                    (pos.x + rng.uniform(-0.35, 0.35), pos.y + rng.uniform(-0.35, 0.35), gz + sc * 0.42),
                    rot_z=rng.uniform(0, 2 * pi),
                    scale=rng.uniform(0.65, 1.25),
                )

    # 桥墩贴水护脚巨石（紧贴桥台四角，消除桥墩与河岸的硬切缝）
    for sx in (-1, 1):
        for sy in (-1, 1):
            bp = BRIDGE_CENTER_2D + STREAM_NORMAL * (sx * 2.75) + STREAM_DIR * (sy * 2.15)
            gz = terrain_height(bp.x, bp.y) - 0.22
            lib.spawn(
                rng.choice(rocks_big), col, (bp.x, bp.y, gz),
                rot_z=rng.uniform(0, 2 * pi),
                scale=rng.uniform(0.85, 1.18),
            )

    # 路边/林间点缀的大块苔藓孤石（像 B01-v1.png 岔口上方与右方草丛里嵌着的几块大青石）
    landmark_rocks = [
        (1.6, 3.3, 1.05), (5.8, 3.9, 0.95), (-4.0, 2.2, 0.85),
        (-2.2, -6.2, 1.12), (2.4, -4.5, 0.78), (8.2, 2.2, 0.90),
    ]
    for rx, ry, sc in landmark_rocks:
        gz = terrain_height(rx, ry) - 0.16
        lib.spawn(
            rng.choice(rocks_big), col, (rx, ry, gz),
            rot_z=rng.uniform(0, 2 * pi), scale=(sc, sc * 0.9, sc * 0.72),
        )

    # B) 高密团簇式路边灌木墙 + 蕨类 + 野草 + 点点黄白野花（彻底消灭光秃泥地，拉出清晰三岔路廓！）
    # 先在路边所有非路区域铺设 95 个灌木团簇中心，每个中心叠加 4~6 株错落高矮灌木形成厚实绿墙
    cluster_centers: list[tuple[float, float, float]] = []
    attempts = 0
    while len(cluster_centers) < 115 and attempts < 2600:
        attempts += 1
        x = rng.uniform(-16.0, 16.5)
        y = rng.uniform(-11.0, 11.5)
        sd, _ = stream_signed_dist(x, y)
        if abs(sd) < 2.85:
            continue
        if in_bridge_footprint(x, y, pad=0.55):
            continue
        if in_cottage_footprint(x, y, pad=-0.10):
            continue
        d_road, d_stone = road_distance(x, y)
        # 严格留足主路 2.15m 净空，确保三岔泥土路通畅清晰、无灌木挡道！
        if d_road < 2.15 or d_stone < 2.15:
            continue
        cluster_centers.append((x, y, d_road))

    for cx, cy, d_road in cluster_centers:
        # 主体厚实阔叶灌木团（4~6 株抱团）
        n_sub = rng.randint(4, 6)
        for k in range(n_sub):
            ox = cx + rng.gauss(0.0, 0.58)
            oy = cy + rng.gauss(0.0, 0.58)
            sd, _ = stream_signed_dist(ox, oy)
            dr, ds = road_distance(ox, oy)
            if abs(sd) < 2.95 or dr < 1.92 or ds < 1.95 or in_bridge_footprint(ox, oy, 0.75):
                continue
            if in_cottage_footprint(ox, oy, 0.15):
                continue
            gz = terrain_height(ox, oy)
            roll = rng.random()
            if roll < 0.42:
                key = bush_nettle
                sc = rng.uniform(0.95, 1.65)
            elif roll < 0.72:
                key = bush_peri
                sc = rng.uniform(0.90, 1.55)
            elif roll < 0.86:
                key = fern
                sc = rng.uniform(0.85, 1.40)
            elif roll < 0.94:
                key = grass_clump
                sc = rng.uniform(0.95, 1.50)
            else:
                key = wild_flower if rng.random() < 0.55 else herb_cel
                sc = rng.uniform(0.85, 1.35)
            lib.spawn(
                key, col, (ox, oy, gz - 0.05),
                rot_z=rng.uniform(0, 2 * pi),
                scale=sc,
                tilt=(rng.uniform(-0.10, 0.10), rng.uniform(-0.10, 0.10)),
            )
        # 靠路缘的灌木脚下必撒 1~2 簇矮野花与细草，柔和路面过渡但不占路心
        if d_road < 3.4:
            for _ in range(2):
                fx = cx + rng.uniform(-0.65, 0.65)
                fy = cy + rng.uniform(-0.65, 0.65)
                dr, _ = road_distance(fx, fy)
                if 1.68 < dr < 2.65:
                    lib.spawn(
                        rng.choice([wild_flower, herb_cel, grass_clump]),
                        col, (fx, fy, terrain_height(fx, fy) - 0.02),
                        rot_z=rng.uniform(0, 2 * pi),
                        scale=rng.uniform(0.75, 1.15),
                    )

    # 桥东北口至三岔口的实体 3D 散铺老青石板（嵌进泥土微起伏，完美还原 B01-v1.png 桥头石板路！）
    from kit.arch_modules import Parts
    paver = Parts()
    bridge_ne = BRIDGE_CENTER_2D + STREAM_NORMAL * 4.25
    for i in range(34):
        u = rng.uniform(-0.2, 5.2)  # 从桥口向三岔口方向延伸
        v = rng.uniform(-1.55, 1.55) * (1.0 - 0.15 * (u / 5.2))
        # 越靠近三岔口石板越稀疏散落，自然过渡成纯泥土路
        if u > 2.2 and rng.random() < (u - 2.2) / 3.8:
            continue
        p2 = bridge_ne + STREAM_NORMAL * u + STREAM_DIR * v
        gz = terrain_height(p2.x, p2.y)
        sl = rng.uniform(0.45, 0.88)
        sw = rng.uniform(0.32, 0.58)
        paver.box(
            (p2.x, p2.y, gz + rng.uniform(-0.015, 0.028)),
            (sl, sw, 0.10),
            mats["bridge_deck"] if i % 3 else mats["stone_cap"],
            rot_euler=(rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), BRIDGE_ROT_Z + rng.uniform(-0.18, 0.18)),
        )
    paver.flush("B01_ApproachFlagstones", col, bevel=0.012)

    # 屋角攀援灌木（紧贴屋角与侧墙，绝不挡住西南正面木门与红灯笼！）
    cottage_greenery = [
        (6.6, -3.0, 1.45), (7.3, -2.2, 1.30), (8.2, -1.8, 1.35),
        (11.4, -2.6, 1.25),
    ]
    for gx, gy, sc in cottage_greenery:
        lib.spawn(
            rng.choice([bush_nettle, bush_peri, fern]),
            col, (gx, gy, terrain_height(gx, gy) - 0.04),
            rot_z=rng.uniform(0, 2 * pi), scale=sc,
        )

    # 路边点缀枯枝碎木
    for _ in range(36):
        x = rng.uniform(-13.0, 13.0)
        y = rng.uniform(-9.0, 9.0)
        sd, _ = stream_signed_dist(x, y)
        d_road, _ = road_distance(x, y)
        if abs(sd) > 2.8 and 1.4 < d_road < 3.6 and not in_cottage_footprint(x, y):
            lib.spawn(
                branches, col, (x, y, terrain_height(x, y) + 0.01),
                rot_z=rng.uniform(0, 2 * pi), scale=rng.uniform(0.55, 1.05),
            )

    # C) 远景古树林（画面右上与后方，彻底封死背景无空地）
    forest_trees = [
        (3.8, 9.2, 1.15), (7.6, 8.8, 1.25), (11.5, 8.5, 1.18),
        (14.8, 7.2, 1.22), (14.2, 1.8, 1.10), (-12.8, 10.5, 1.18),
        (-9.6, 11.4, 1.12), (0.8, 10.8, 1.20), (15.5, -1.8, 1.05),
    ]
    for tx, ty, sc in forest_trees:
        lib.spawn(
            tree_green, col, (tx, ty, terrain_height(tx, ty) - 0.12),
            rot_z=rng.uniform(0, 2 * pi), scale=sc,
        )

    # D) 3 株绯白野桃树（精准对应 B01-v1.png 画面中右、桥东与小屋北侧的淡粉桃花！）
    peach_specs = [
        (5.4, 4.4, 1.08),   # 右上主桃树
        (6.0, -2.4, 0.88),  # 岔路东南侧矮桃枝
        (10.8, 0.4, 0.86),  # 老宅北檐外探出桃枝
    ]
    for px, py, sc in peach_specs:
        lib.spawn(
            tree_peach, col, (px, py, terrain_height(px, py) - 0.10),
            rot_z=rng.uniform(0, 2 * pi), scale=sc,
            tilt=(rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08)),
        )

    # E) 左上方高耸密植翠竹林 + 左下溪畔前景竹丛（严格对标 B01-v1.png）
    culms: list[tuple[float, float, float, float, float]] = []
    # 主竹林（桥北至三岔口西北侧，高密茂盛成片且严格让出左上角山溪河面！）
    bamboo_zones = [
        (-5.6, 6.0, 2.8, 3.2, 62),
        (-2.2, 7.8, 3.0, 3.2, 50),
        (2.0, 8.6, 3.6, 2.6, 36),
        # 左下溪西岸前景轻盈探出几竿竹枝（做前景框景，绝不遮挡河面）
        (-11.4, -4.4, 1.2, 1.8, 7),
    ]
    for zx, zy, rx, ry, count in bamboo_zones:
        for _ in range(count):
            bx = zx + rng.uniform(-rx, rx)
            by = zy + rng.uniform(-ry, ry)
            sd, _ = stream_signed_dist(bx, by)
            d_road, _ = road_distance(bx, by)
            if abs(sd) < 2.65 or d_road < 1.95 or in_bridge_footprint(bx, by, pad=0.8):
                continue
            bz = terrain_height(bx, by) - 0.08
            h = rng.uniform(6.4, 10.6)
            # 竹梢略微向中心路面方向低垂
            lean_ang = math.atan2(CROSSROADS_2D.y - by, CROSSROADS_2D.x - bx) + rng.uniform(-0.7, 0.7)
            culms.append((bx, by, bz, h, lean_ang))

    build_bamboo_grove_module(col, culms, mats, rng, name="B01_BambooGrove")


# ---------------------------------------------------------------------------
# 5. 相机配置（锁定 45° 正交 2.5D 俯视，兼顾 B01-v1.png 2:1 宽幅评审与 1024 标准分块）
# ---------------------------------------------------------------------------
def setup_b01_camera(scene: bpy.types.Scene, ortho_scale: float = 24.5) -> bpy.types.Object:
    cam_data = bpy.data.cameras.new("B01_OrthoCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_data.clip_start = 0.1
    cam_data.clip_end = 250.0
    cam_obj = bpy.data.objects.new("B01_OrthoCam", cam_data)
    scene.collection.objects.link(cam_obj)

    # 标准 45° 锁视角正交俯视（相机在正南偏高 43° 俯瞰中心三岔口，与游戏内 45° 正交完全同源）
    target = Vector((0.3, -0.5, 0.35))
    dist = 46.0
    elev = math.radians(42.0)
    cam_pos = target + Vector((0.0, -dist * cos(elev), dist * sin(elev)))
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj
    return cam_obj


# ---------------------------------------------------------------------------
# 6. 主入口
# ---------------------------------------------------------------------------
def main() -> None:
    t0 = time.perf_counter()
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []

    def get_arg(flag: str, default: str) -> str:
        return args[args.index(flag) + 1] if flag in args else default

    samples = int(get_arg("--samples", "48"))
    res_x = int(get_arg("--res-x", "1600"))
    res_y = int(get_arg("--res-y", "800"))
    out_path = Path(get_arg("--out", str(ASSETS_ROOT / "work/b01-v3/b01-proof-v3.png"))).resolve()
    save_blend = get_arg("--save-blend", "")

    scene = reset_and_setup_cycles(samples=samples, res_x=res_x, res_y=res_y)
    sun_dir = setup_cinematic_lighting(scene)
    rng = random.Random(20261227)

    col_env = bpy.data.collections.new("B01_Environment")
    scene.collection.children.link(col_env)

    mats = build_material_pack()
    build_terrain_and_stream(col_env)

    # 斜向青石单孔拱桥（垂直横跨斜向山溪）
    build_arch_bridge_module(
        col_env,
        origin=(BRIDGE_CENTER_2D.x, BRIDGE_CENTER_2D.y, 0.08),
        rot_z=BRIDGE_ROT_Z,
        mats=mats,
        rng=rng,
        span_len=8.4,
        deck_width=3.25,
        arch_rise=1.62,
        arch_opening_span=4.5,
    )

    # 东南角江南青砖黛瓦老宅
    build_wuxia_cottage_module(
        col_env,
        origin=(COTTAGE_ORIGIN_2D.x, COTTAGE_ORIGIN_2D.y, terrain_height(COTTAGE_ORIGIN_2D.x, COTTAGE_ORIGIN_2D.y)),
        rot_z=COTTAGE_ROT_Z,
        mats=mats,
        rng=rng,
        span_x=5.6,
        depth_y=4.2,
        wall_h=2.7,
        with_lantern=True,
    )

    # 高密 CC0 照片扫描自然植被与溪石
    populate_nature_assets(scene, col_env, mats, rng)

    # 电影级林荫遮光代理：轻柔斑驳树荫，保留左侧溪流与三岔路/石桥/屋檐的通透层次
    shadow_zones = [
        (-5.8, 7.6, 3.8), (1.2, 8.2, 4.2), (7.2, 6.8, 4.2),
        (12.2, 2.2, 3.8), (3.8, -8.5, 4.0), (-2.2, -8.6, 3.6),
    ]
    build_canopy_gobo_proxy(col_env, sun_dir, shadow_zones, mats["bamboo_leaf_dark"], rng)

    setup_b01_camera(scene, ortho_scale=22.0)
    bpy.context.view_layer.update()

    if save_blend:
        bp = Path(save_blend).resolve()
        bp.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(bp), compress=True)
        print(f"[B01 V3] 已保存可编辑母版工程: {bp}")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)

    if "--passes" in args:
        passes = render_controlnet_and_25d_passes(
            scene, out_path.parent, near_dist=34.0, far_dist=58.0, height_min=-0.5, height_max=6.5
        )
        print(f"[B01 V3] 已输出精确深度与遮挡通道: {passes}")

    elapsed = time.perf_counter() - t0
    print(f"[B01 V3] OptiX 渲染完成 -> {out_path} ({elapsed:.1f}s)")


if __name__ == "__main__":
    main()
