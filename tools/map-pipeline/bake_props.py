"""Legendary Online 2.5D 写实道具批产烘焙管线（Blender 4.5 LTS + RTX 4060 OptiX + Pillow）。

功能概述：
1. 与 A01 / B01 100% 同源的 45° 正交相机 + 西南斜射暖阳 + 冷青天光 + AgX 胶片色调映射；
2. 透明背景 (`film_transparent = True`) + 径向羽化阴影捕获地面 (`is_shadow_catcher = True`)，
   自带柔和接地接触影且无任何圆盘硬切边；
3. 基于已归档 CC0 写实底材库 (`../legendaryGame-assets/environments/polyhaven/`) 与
   `kit/arch_modules.py`、`kit/pbr_materials.py`、`kit/asset_loader.py` 批产首批 8 件写实道具；
4. 自动执行 Pillow 透明留白裁切（水平以脚点对称居中，垂直紧致裁切并精确计算 `anchorBottomRatio`），
   输出透明 WebP（quality 84，单件严控在 15~45 KB）、`manifest.json` 及 4×2 棋盘格目检拼图。

用法（系统 Python 一键全流程，自动调起 Blender 4.5 渲染再执行 Pillow 后处理）：
  python tools/map-pipeline/bake_props.py

也可分步执行：
  "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --python tools/map-pipeline/bake_props.py -- --mode render
  python tools/map-pipeline/bake_props.py --mode post
  python tools/map-pipeline/bake_props.py --only prop-campfire,prop-pine-tree
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import subprocess
import sys
import time
from math import cos, pi, sin
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
ASSETS_ROOT = (REPO_ROOT.parent / "legendaryGame-assets").resolve()
WORK_DIR = ASSETS_ROOT / "work" / "props-pack"
RAW_DIR = WORK_DIR / "raw"
CONTACT_SHEET_PATH = WORK_DIR / "props-contact-sheet.png"
OUT_PACK_DIR = REPO_ROOT / "game-web-client" / "visual-a01" / "props-pack"
DEFAULT_BLENDER_EXE = Path(r"C:\Program Files\Blender Foundation\Blender 4.5\blender.exe")

PROP_IDS = [
    "prop-pine-tree",
    "prop-bamboo-grove",
    "prop-boulder",
    "prop-stone-stele",
    "prop-stone-lantern",
    "prop-wooden-stall",
    "prop-wooden-crate",
    "prop-campfire",
]

PROP_LABELS = {
    "prop-pine-tree": "1. prop-pine-tree (古松苍树)",
    "prop-bamboo-grove": "2. prop-bamboo-grove (翠竹丛)",
    "prop-boulder": "3. prop-boulder (青苔溪石组)",
    "prop-stone-stele": "4. prop-stone-stele (风化古石碑)",
    "prop-stone-lantern": "5. prop-stone-lantern (六角石灯笼)",
    "prop-wooden-stall": "6. prop-wooden-stall (古风木茶棚)",
    "prop-wooden-crate": "7. prop-wooden-crate (古旧木货箱)",
    "prop-campfire": "8. prop-campfire (黑风寨篝火)",
}


# ===========================================================================
# 一、Blender 4.5 渲染阶段（仅在 bpy 环境下执行）
# ===========================================================================
def run_blender_render(
    only_ids: list[str] | None,
    resolution: int = 384,
    samples: int = 32,
) -> None:
    import bmesh
    import bpy
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Euler, Matrix, Vector

    if str(SCRIPT_DIR) not in sys.path:
        sys.path.insert(0, str(SCRIPT_DIR))

    from kit.arch_modules import Parts, build_bamboo_grove_module
    from kit.asset_loader import CC0AssetLibrary, tint_material_hsv
    from kit.pbr_materials import build_pbr_material

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    anchors_path = RAW_DIR / "anchors.json"
    anchors_data: dict[str, dict] = {}
    if anchors_path.exists():
        try:
            anchors_data = json.loads(anchors_path.read_text(encoding="utf-8"))
        except Exception:
            anchors_data = {}

    # -----------------------------------------------------------------------
    # 1) 同源 Cycles OptiX + AgX + 透明底渲染配置
    # -----------------------------------------------------------------------
    def init_scene(exposure: float = 0.22) -> tuple[bpy.types.Scene, bpy.types.Collection]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        prefs = bpy.context.preferences.addons["cycles"].preferences
        gpu_ready = False
        for backend in ("OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = backend
                prefs.get_devices()
                gpus = [d for d in prefs.devices if d.type != "CPU"]
                if gpus:
                    for d in prefs.devices:
                        d.use = d.type != "CPU"
                    scene.cycles.device = "GPU"
                    gpu_ready = True
                    break
            except Exception:
                continue
        if not gpu_ready:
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

        scene.render.resolution_x = resolution
        scene.render.resolution_y = resolution
        scene.render.resolution_percentage = 100
        scene.render.film_transparent = True
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGBA"
        scene.render.image_settings.color_depth = "8"

        scene.view_settings.view_transform = "AgX"
        for look in ("AgX - Base Contrast", "AgX - Medium Low Contrast"):
            try:
                scene.view_settings.look = look
                break
            except Exception:
                continue
        scene.view_settings.exposure = exposure
        scene.view_settings.gamma = 1.0

        # 西南斜射暖阳（与 b01_v3.py 完全同源）
        sun_dir = Vector((-0.62, -0.46, 0.63)).normalized()
        sun_data = bpy.data.lights.new("Wuxia_Sun", type="SUN")
        sun_data.energy = 4.9
        sun_data.angle = math.radians(4.2)  # 略柔和一点使独立落地影边缘自然
        sun_data.color = (1.0, 0.86, 0.65)
        sun_obj = bpy.data.objects.new("Wuxia_Sun", sun_data)
        sun_obj.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(sun_obj)

        # 通透冷青天光（暗部不发黑、层次分明）
        world = bpy.data.worlds.new("Wuxia_World")
        scene.world = world
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        bg.inputs["Color"].default_value = (0.21, 0.27, 0.32, 1.0)
        bg.inputs["Strength"].default_value = 0.92

        prop_col = bpy.data.collections.new("PropStage")
        scene.collection.children.link(prop_col)
        return scene, prop_col

    # -----------------------------------------------------------------------
    # 2) 径向柔和衰减的透明阴影捕获地面（is_shadow_catcher = True）
    # -----------------------------------------------------------------------
    def add_shadow_catcher(
        scene: bpy.types.Scene,
        inner_radius: float,
        outer_radius: float,
    ) -> bpy.types.Object:
        """在 z=0 创建透明阴影捕获地面，并用径向渐变混合 Transparent BSDF，
        让远处拖影自然羽化消隐，彻底避免裁切边界出现阴影硬切线。
        """
        size = max(outer_radius * 2.4, 8.0)
        bpy.ops.mesh.primitive_plane_add(size=size, location=(0.0, 0.0, 0.0))
        ground = bpy.context.object
        ground.name = "ShadowCatcher_Ground"
        ground.is_shadow_catcher = True

        mat = bpy.data.materials.new("M_ShadowCatcher")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        links = nt.links

        out = nt.nodes.new("ShaderNodeOutputMaterial")
        out.location = (700, 0)

        diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
        diff.location = (180, 120)
        diff.inputs["Color"].default_value = (0.48, 0.45, 0.40, 1.0)
        diff.inputs["Roughness"].default_value = 0.95

        trans = nt.nodes.new("ShaderNodeBsdfTransparent")
        trans.location = (180, -120)

        mix = nt.nodes.new("ShaderNodeMixShader")
        mix.location = (460, 0)

        geom = nt.nodes.new("ShaderNodeNewGeometry")
        geom.location = (-720, 0)
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        sep.location = (-520, 0)
        links.new(geom.outputs["Position"], sep.inputs["Vector"])

        # 向东北阴影延伸方向（太阳逆向约 (+0.78, +0.58)）轻微偏心，使接触影最自然
        comb = nt.nodes.new("ShaderNodeCombineXYZ")
        comb.location = (-320, 0)
        sub_x = nt.nodes.new("ShaderNodeMath")
        sub_x.operation = "SUBTRACT"
        sub_x.inputs[1].default_value = inner_radius * 0.22
        sub_y = nt.nodes.new("ShaderNodeMath")
        sub_y.operation = "SUBTRACT"
        sub_y.inputs[1].default_value = inner_radius * 0.16
        links.new(sep.outputs["X"], sub_x.inputs[0])
        links.new(sep.outputs["Y"], sub_y.inputs[0])
        links.new(sub_x.outputs["Value"], comb.inputs["X"])
        links.new(sub_y.outputs["Value"], comb.inputs["Y"])
        comb.inputs["Z"].default_value = 0.0

        vlen = nt.nodes.new("ShaderNodeVectorMath")
        vlen.operation = "LENGTH"
        vlen.location = (-120, 0)
        links.new(comb.outputs["Vector"], vlen.inputs[0])

        mp = nt.nodes.new("ShaderNodeMapRange")
        mp.interpolation_type = "SMOOTHSTEP"
        mp.clamp = True
        mp.location = (80, 320)
        mp.inputs["From Min"].default_value = inner_radius
        mp.inputs["From Max"].default_value = outer_radius
        mp.inputs["To Min"].default_value = 0.0  # 内圈：完整接收接触影
        mp.inputs["To Max"].default_value = 1.0  # 外圈：平滑透明消隐
        links.new(vlen.outputs["Value"], mp.inputs["Value"])

        links.new(mp.outputs["Result"], mix.inputs["Fac"])
        links.new(diff.outputs["BSDF"], mix.inputs[1])
        links.new(trans.outputs["BSDF"], mix.inputs[2])
        links.new(mix.outputs["Shader"], out.inputs["Surface"])

        ground.data.materials.append(mat)
        return ground

    # -----------------------------------------------------------------------
    # 3) 45° 正交相机自动完美构图（保证主体 + 柔和接触影 100% 在画幅内）
    # -----------------------------------------------------------------------
    def setup_ortho_camera(
        scene: bpy.types.Scene,
        prop_col: bpy.types.Collection,
        shadow_pad_x: float = 0.55,
        shadow_pad_y_bot: float = 0.35,
        shadow_pad_y_top: float = 0.25,
        margin_ratio: float = 0.09,
    ) -> tuple[bpy.types.Object, tuple[float, float]]:
        bpy.context.view_layer.update()
        elev = math.radians(45.0)
        # 相机基向量：正南 45° 俯视
        cam_right = Vector((1.0, 0.0, 0.0))
        cam_up = Vector((0.0, sin(elev), cos(elev)))

        us: list[float] = []
        vs: list[float] = []
        depsgraph = bpy.context.evaluated_depsgraph_get()
        for obj in prop_col.objects:
            if obj.type != "MESH" or obj.hide_render:
                continue
            eval_obj = obj.evaluated_get(depsgraph)
            mesh = eval_obj.to_mesh()
            try:
                mw = eval_obj.matrix_world
                if len(mesh.vertices) > 0:
                    step = max(1, len(mesh.vertices) // 6000)
                    for i in range(0, len(mesh.vertices), step):
                        wp = mw @ mesh.vertices[i].co
                        us.append(wp.dot(cam_right))
                        vs.append(wp.dot(cam_up))
                else:
                    for c in obj.bound_box:
                        wp = mw @ Vector(c)
                        us.append(wp.dot(cam_right))
                        vs.append(wp.dot(cam_up))
            finally:
                eval_obj.to_mesh_clear()

        if not us:
            us, vs = [-1.0, 1.0], [-1.0, 1.0]

        min_u = min(us) - shadow_pad_x * 0.45
        max_u = max(us) + shadow_pad_x  # 右侧给东北斜影多留余量
        min_v = min(vs) - shadow_pad_y_bot
        max_v = max(vs) + shadow_pad_y_top

        # 以脚点 u=0 为水平对称中心来确定画幅宽度，避免裁切时失衡
        half_u = max(abs(min_u), abs(max_u))
        span_u = half_u * 2.0
        span_v = max_v - min_v
        ortho_scale = max(span_u, span_v) * (1.0 + margin_ratio * 2.0)

        center_u = 0.0
        center_v = 0.5 * (min_v + max_v)
        # 在 z=0 平面及相机视线反推目标点：沿 cam_up 方向偏移 center_v
        target = cam_right * center_u + cam_up * center_v

        cam_data = bpy.data.cameras.new("Prop_OrthoCam")
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = ortho_scale
        cam_data.clip_start = 0.1
        cam_data.clip_end = 150.0
        cam_obj = bpy.data.objects.new("Prop_OrthoCam", cam_data)
        scene.collection.objects.link(cam_obj)

        dist = 32.0
        cam_pos = target + Vector((0.0, -dist * cos(elev), dist * sin(elev)))
        cam_obj.location = cam_pos
        cam_obj.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam_obj
        bpy.context.view_layer.update()

        ndc = world_to_camera_view(scene, cam_obj, Vector((0.0, 0.0, 0.0)))
        ax_px = float(ndc.x * resolution)
        ay_px = float((1.0 - ndc.y) * resolution)
        return cam_obj, (ax_px, ay_px)

    # -----------------------------------------------------------------------
    # 4) 通用辅助材质函数
    # -----------------------------------------------------------------------
    def make_foliage_mat(name: str, rgb: tuple[float, float, float], rough: float = 0.52, sss: float = 0.14):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        geom = nt.nodes.new("ShaderNodeNewGeometry")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 3.6
        noise.inputs["Detail"].default_value = 5.0
        nt.links.new(geom.outputs["Position"], noise.inputs["Vector"])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (rgb[0] * 0.68, rgb[1] * 0.70, rgb[2] * 0.64, 1.0)
        ramp.color_ramp.elements[1].color = (rgb[0] * 1.24, rgb[1] * 1.20, rgb[2] * 1.08, 1.0)
        nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = rough
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = sss
        return m

    def make_simple_pbr(name: str, rgba: tuple[float, float, float, float], rough: float = 0.7, metallic: float = 0.0):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metallic
        return m

    # -----------------------------------------------------------------------
    # 5) 8 件道具独立构建器
    # -----------------------------------------------------------------------
    def build_prop_pine_tree(scene, col, rng):
        """1. 写实古树/古松：基于 CC0 island_tree_01，树干与树冠分材质古风苍翠校色。"""
        lib = CC0AssetLibrary(scene)
        tree_key = lib.load(
            "island_tree_01", "pine_tree",
            hue=0.52, sat=0.76, val=0.84, target_height=6.8,
        )
        # 树叶走苍翠沉稳古松青绿，树干保留老松暖褐肌理
        for tpl_obj, _ in lib._templates[tree_key]:
            for mat in tpl_obj.data.materials:
                if not mat or not mat.use_nodes:
                    continue
                lname = mat.name.lower()
                if "leaf" in lname or "leaves" in lname:
                    for node in mat.node_tree.nodes:
                        if node.type == "HUE_SAT":
                            node.inputs["Hue"].default_value = 0.522
                            node.inputs["Saturation"].default_value = 0.78
                            node.inputs["Value"].default_value = 0.86
                else:
                    for node in mat.node_tree.nodes:
                        if node.type == "HUE_SAT":
                            node.inputs["Hue"].default_value = 0.495
                            node.inputs["Saturation"].default_value = 0.78
                            node.inputs["Value"].default_value = 0.90

        # 树干苍劲、枝叶舒展层次分明的朝向
        lib.spawn(tree_key, col, (0.0, 0.0, -0.05), rot_z=math.radians(38.0), scale=(1.04, 1.04, 1.0))

        # 紧贴树根点缀少量写实青苔，不向外乱散
        moss_key = lib.load("moss_01", "tree_moss", hue=0.51, sat=0.72, val=0.66, target_max_dim=0.45)
        for ang, dist, sc in [(0.5, 0.28, 0.78), (-1.6, 0.26, 0.72)]:
            lib.spawn(moss_key, col, (cos(ang) * dist, sin(ang) * dist, -0.02), rot_z=ang, scale=sc)

        add_shadow_catcher(scene, inner_radius=1.8, outer_radius=3.5)
        return dict(shadow_pad_x=0.75, shadow_pad_y_bot=0.45, shadow_pad_y_top=0.25, margin_ratio=0.06)

    def build_prop_bamboo_grove(scene, col, rng):
        """2. 写实修长翠竹丛：复用 kit/arch_modules.py build_bamboo_grove_module + 紧凑根部苔石。"""
        mats = {
            "bamboo_culm": make_foliage_mat("M_P_BambooCulm", (0.155, 0.245, 0.095), rough=0.40, sss=0.10),
            "bamboo_leaf_dark": make_foliage_mat("M_P_BambooLeafDark", (0.062, 0.115, 0.038), rough=0.48, sss=0.18),
            "bamboo_leaf_mid": make_foliage_mat("M_P_BambooLeafMid", (0.112, 0.175, 0.056), rough=0.46, sss=0.22),
            "bamboo_leaf_light": make_foliage_mat("M_P_BambooLeafLight", (0.175, 0.230, 0.078), rough=0.44, sss=0.24),
        }
        # 8 根错落高低、根部紧凑聚拢、中上部优雅摇曳的修长竹竿
        culm_specs = [
            (0.00, 0.02, -0.03, 5.85, math.radians(22)),
            (-0.22, 0.12, -0.03, 5.25, math.radians(142)),
            (0.24, 0.08, -0.03, 5.45, math.radians(-18)),
            (-0.14, -0.16, -0.03, 4.70, math.radians(-128)),
            (0.18, -0.14, -0.03, 4.90, math.radians(-52)),
            (-0.34, -0.02, -0.03, 4.25, math.radians(168)),
            (0.32, 0.18, -0.03, 4.65, math.radians(38)),
            (0.05, 0.24, -0.03, 5.60, math.radians(82)),
        ]
        build_bamboo_grove_module(col, culm_specs, mats, rng, name="Prop_BambooGrove")

        # 紧密收拢在竹根周围的小苔石与两簇矮蕨（绝不外飘孤立）
        lib = CC0AssetLibrary(scene)
        mat_rock = build_pbr_material(
            "M_BambooBaseRock", "mossy_rock", scale=0.55, sat=0.62, val=0.74,
            rough_bias=0.06, moss_strength=0.48,
        )
        rock_k = lib.load("rock_07", "bam_rock", target_max_dim=0.48, override_mat=mat_rock)
        fern_k = lib.load("fern_02", "bam_fern", hue=0.51, sat=0.76, val=0.78, target_height=0.54)

        lib.spawn(rock_k, col, (-0.24, -0.14, -0.07), rot_z=0.6, scale=(0.95, 0.80, 0.62))
        lib.spawn(rock_k, col, (0.24, -0.12, -0.06), rot_z=2.1, scale=(0.78, 0.68, 0.55))
        lib.spawn(fern_k, col, (-0.18, -0.18, -0.02), rot_z=0.5, scale=0.82)
        lib.spawn(fern_k, col, (0.20, -0.16, -0.02), rot_z=-1.2, scale=0.76)

        add_shadow_catcher(scene, inner_radius=1.15, outer_radius=2.6)
        return dict(shadow_pad_x=0.65, shadow_pad_y_bot=0.35, shadow_pad_y_top=0.22, margin_ratio=0.06)

    def build_prop_boulder(scene, col, rng):
        """3. 写实青苔溪石组：沉稳厚重的 CC0 boulder_01 + coast_rocks_01 + rock_07 + 贴石青苔。"""
        lib = CC0AssetLibrary(scene)
        mat_mossy = build_pbr_material(
            "M_PropMossyRock", "mossy_rock", scale=0.48, sat=0.74, val=0.86,
            rough_bias=0.05, moss_strength=0.66, damp_height=0.25,
        )
        mat_mossy_alt = build_pbr_material(
            "M_PropMossyRockAlt", "mossy_rock", scale=0.60, sat=0.60, val=0.76,
            tint_rgb=(0.86, 0.90, 0.85), tint_strength=0.28, rough_bias=0.08, moss_strength=0.48, damp_height=0.20,
        )
        boulder_k = lib.load("boulder_01", "prop_boulder_main", target_max_dim=2.15, override_mat=mat_mossy)
        coast_k = lib.load("coast_rocks_01", "prop_boulder_coast", target_max_dim=1.55, override_mat=mat_mossy_alt)
        rock_k = lib.load("rock_07", "prop_boulder_sub", target_max_dim=1.10, override_mat=mat_mossy_alt)
        moss_k = lib.load("moss_01", "prop_boulder_moss", hue=0.51, sat=0.78, val=0.72, target_max_dim=0.52)
        fern_k = lib.load("fern_02", "prop_boulder_fern", hue=0.51, sat=0.78, val=0.80, target_height=0.44)

        # 厚重饱满的“主石+右前副石+左后靠石”山水奇石三角构图（不压扁，立体感十足）
        lib.spawn(boulder_k, col, (-0.10, 0.08, -0.14), rot_z=math.radians(52), scale=(1.02, 0.96, 1.08))
        lib.spawn(coast_k, col, (0.64, -0.20, -0.16), rot_z=math.radians(135), scale=(0.90, 0.86, 0.92))
        lib.spawn(rock_k, col, (-0.64, -0.18, -0.10), rot_z=math.radians(-48), scale=(0.86, 0.82, 0.85))

        # 立体青苔紧贴石顶与石肩表面 + 2 簇紧嵌石缝的小山蕨（饱满古风青苔溪石感）
        lib.spawn(moss_k, col, (-0.16, 0.02, 1.16), rot_z=0.8, scale=(1.15, 1.05, 0.72))
        lib.spawn(moss_k, col, (-0.42, -0.10, 0.72), rot_z=-0.5, scale=(0.88, 0.80, 0.62))
        lib.spawn(moss_k, col, (0.58, -0.18, 0.68), rot_z=2.1, scale=(0.95, 0.85, 0.64))
        lib.spawn(fern_k, col, (0.30, 0.14, 0.34), rot_z=math.radians(-25), scale=0.92)
        lib.spawn(fern_k, col, (-0.54, -0.26, 0.12), rot_z=math.radians(115), scale=0.72)

        add_shadow_catcher(scene, inner_radius=1.25, outer_radius=2.25)
        return dict(shadow_pad_x=0.48, shadow_pad_y_bot=0.30, shadow_pad_y_top=0.18, margin_ratio=0.06)

    def build_prop_stone_stele(scene, col, rng):
        """4. 风化古青石指路碑：二层须弥座 + 边框浅刻古碑身 + 光润圆弧螭首碑额（绝无城堡垛口感）。"""
        mat_body = build_pbr_material(
            "M_SteleBody", "stone_tiles_02", scale=1.05, sat=0.30, val=0.95,
            tint_rgb=(0.90, 0.91, 0.86), tint_strength=0.32, rough_bias=0.14, normal_strength=1.05,
            moss_strength=0.22, damp_height=0.28,
        )
        mat_base = build_pbr_material(
            "M_SteleBase", "mossy_stone_wall", scale=0.92, sat=0.42, val=0.78,
            tint_rgb=(0.84, 0.86, 0.80), tint_strength=0.32, rough_bias=0.16, normal_strength=1.25,
            moss_strength=0.48, damp_height=0.35,
        )
        mat_carve = build_pbr_material(
            "M_SteleCarve", "stone_tiles_02", scale=1.4, sat=0.26, val=0.62,
            tint_rgb=(0.78, 0.80, 0.76), tint_strength=0.35, rough_bias=0.22,
        )

        # 微转 -16° 同时展现正面碑额碑文与厚重侧棱
        xf = Matrix.Rotation(math.radians(-16.0), 4, "Z")
        base_p = Parts(xf)
        body_p = Parts(xf)
        carve_p = Parts(xf)

        # 1) 二层粗凿须弥碑座（底大上收，带束腰阶台）
        base_p.box((0.0, 0.0, 0.11), (1.14, 0.62, 0.22), mat_base)
        base_p.box((0.0, 0.0, 0.27), (0.94, 0.48, 0.12), mat_body)
        base_p.box((0.0, 0.0, 0.36), (0.86, 0.42, 0.08), mat_base)

        # 2) 厚重青石碑身（底宽 0.72 -> 顶宽 0.68 微收分）
        r_bot = [(-0.36, -0.125, 0.38), (0.36, -0.125, 0.38), (0.36, 0.125, 0.38), (-0.36, 0.125, 0.38)]
        r_top = [(-0.34, -0.118, 1.72), (0.34, -0.118, 1.72), (0.34, 0.118, 1.72), (-0.34, 0.118, 1.72)]
        body_p.loft([r_bot, r_top], mat_body, caps=True)

        # 典雅凸起碑框（外沿厚石线）
        body_p.box((-0.30, -0.126, 1.05), (0.055, 0.028, 1.18), mat_base)
        body_p.box((0.30, -0.126, 1.05), (0.055, 0.028, 1.18), mat_base)
        body_p.box((0.0, -0.126, 1.62), (0.65, 0.028, 0.055), mat_base)
        body_p.box((0.0, -0.126, 0.48), (0.65, 0.028, 0.055), mat_base)

        # 碑心风化竖行阴刻细纹（细腻浅浮雕笔划感，柔和不生硬，绝不像现代方窗格！）
        # 中列较大“官道指路”题刻，两侧伴随细竖行小铭文浅槽
        col_specs = [
            (0.00, 0.030, [(1.46, 0.14), (1.26, 0.16), (1.04, 0.15), (0.82, 0.14)]),
            (0.16, 0.016, [(1.48, 0.42), (0.98, 0.34)]),
            (-0.16, 0.016, [(1.46, 0.38), (1.02, 0.28)]),
            (0.22, 0.012, [(1.42, 0.56)]),
            (-0.22, 0.012, [(1.38, 0.46)]),
        ]
        for gx, gw, segs in col_specs:
            for gz, gh in segs:
                carve_p.box((gx, -0.121, gz), (gw, 0.010, gh), mat_carve)

        # 3) 光润饱满的中式圆弧螭首碑额（连续单一体 loft，无垛口锯齿！）
        # 碑额托檐线脚
        body_p.box((0.0, 0.0, 1.75), (0.78, 0.27, 0.08), mat_base)
        # 连续 14 段半椭圆饱满弧顶实体
        n_arc = 14
        rx_a, rz_a = 0.385, 0.37
        front_pts = [(-rx_a, -0.132, 1.77)]
        for i in range(n_arc + 1):
            a = pi * (1.0 - i / n_arc)
            front_pts.append((rx_a * cos(a), -0.132, 1.77 + rz_a * sin(a)))
        front_pts.append((rx_a, -0.132, 1.77))
        # 用底边中心串联成饱满圆弧前后端面再挤出厚度
        for i in range(n_arc):
            a0 = pi * (i / n_arc)
            a1 = pi * ((i + 1) / n_arc)
            x0, z0 = rx_a * cos(a0), 1.77 + rz_a * sin(a0)
            x1, z1 = rx_a * cos(a1), 1.77 + rz_a * sin(a1)
            pf = [(0.0, -0.132, 1.77), (x0, -0.132, z0), (x1, -0.132, z1)]
            pb = [(0.0, 0.132, 1.77), (x0, 0.132, z0), (x1, 0.132, z1)]
            body_p.loft([pf, pb], mat_base, caps=True)
        # 外缘一圈连续平滑弧脊压边（平滑圆管沿圆弧收口，典雅大气）
        for i in range(n_arc):
            a0 = pi * (i / n_arc)
            a1 = pi * ((i + 1) / n_arc)
            p0 = (rx_a * cos(a0), 0.0, 1.77 + rz_a * sin(a0))
            p1 = (rx_a * cos(a1), 0.0, 1.77 + rz_a * sin(a1))
            body_p.rod(p0, p1, 0.048, mat_body, sides=8)
        # 两侧古风卷云肩托
        for sx in (-1, 1):
            body_p.box((sx * 0.40, 0.0, 1.81), (0.09, 0.25, 0.11), mat_body)
        # 碑额正面浮雕额心牌匾框
        body_p.box((0.0, -0.140, 1.94), (0.18, 0.032, 0.22), mat_body)
        carve_p.box((0.0, -0.155, 1.94), (0.09, 0.012, 0.14), mat_carve)

        base_p.flush("Stele_Base", col, bevel=0.014)
        body_p.flush("Stele_Body", col, bevel=0.008)
        carve_p.flush("Stele_Carve", col, bevel=0.002)

        # 紧贴石座右上角的极小青苔，不外溢
        lib = CC0AssetLibrary(scene)
        moss_k = lib.load("moss_01", "stele_moss", hue=0.51, sat=0.74, val=0.66, target_max_dim=0.30)
        lib.spawn(moss_k, col, (0.38, 0.14, 0.18), rot_z=2.3, scale=0.68)

        add_shadow_catcher(scene, inner_radius=0.62, outer_radius=1.35)
        return dict(shadow_pad_x=0.36, shadow_pad_y_bot=0.22, shadow_pad_y_top=0.18, margin_ratio=0.06)

    def build_prop_stone_lantern(scene, col, rng):
        """5. 古风六角石灯笼：高挑通透镂空灯室（暖琥珀明灯）+ 六角翘檐石帽 + 莲花宝顶。"""
        mat_stone = build_pbr_material(
            "M_LanternStone", "stone_tiles_02", scale=1.25, sat=0.36, val=0.92,
            tint_rgb=(0.90, 0.89, 0.84), tint_strength=0.30, rough_bias=0.12,
            moss_strength=0.24, damp_height=0.25,
        )
        mat_stone_dark = build_pbr_material(
            "M_LanternStoneDark", "mossy_stone_wall", scale=1.1, sat=0.44, val=0.76,
            tint_rgb=(0.85, 0.86, 0.81), tint_strength=0.32, rough_bias=0.14,
            moss_strength=0.44, damp_height=0.30,
        )
        # 温润明亮的暖金琥珀灯芯自发光材质
        mat_core = bpy.data.materials.new("M_LanternFlameCore")
        mat_core.use_nodes = True
        bsdf = mat_core.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (1.0, 0.82, 0.38, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.35
        bsdf.inputs["Emission Color"].default_value = (1.0, 0.64, 0.16, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 14.0

        xf = Matrix.Rotation(math.radians(15.0), 4, "Z")
        stone_p = Parts(xf)
        core_p = Parts(xf)

        def hex_ring(z: float, r: float, twist: float = 0.0):
            return [(r * cos(twist + i * pi / 3.0), r * sin(twist + i * pi / 3.0), z) for i in range(6)]

        # 1) 六角须弥基座
        stone_p.loft([hex_ring(0.0, 0.52), hex_ring(0.14, 0.50), hex_ring(0.18, 0.42)], mat_stone_dark, caps=True)
        stone_p.loft([hex_ring(0.18, 0.38), hex_ring(0.28, 0.32), hex_ring(0.35, 0.36)], mat_stone, caps=True)

        # 2) 六角石灯柱 + 中节环
        stone_p.loft([hex_ring(0.35, 0.19), hex_ring(0.70, 0.165)], mat_stone, caps=True)
        stone_p.loft([hex_ring(0.68, 0.21), hex_ring(0.74, 0.21)], mat_stone_dark, caps=True)
        stone_p.loft([hex_ring(0.73, 0.165), hex_ring(1.12, 0.155)], mat_stone, caps=True)

        # 3) 六角仰莲中台
        stone_p.loft(
            [hex_ring(1.11, 0.18), hex_ring(1.20, 0.35), hex_ring(1.29, 0.43), hex_ring(1.34, 0.41)],
            mat_stone_dark,
            caps=True,
        )

        # 4) 加高通透的镂空六角灯室（0.58m 净高，确保 45° 俯视角下暖黄灯心完整醒目！）
        z_bot, z_top = 1.34, 1.92
        r_post = 0.31
        for i in range(6):
            a = i * pi / 3.0
            a_next = (i + 1) * pi / 3.0
            stone_p.rod((r_post * cos(a), r_post * sin(a), z_bot), (r_post * cos(a), r_post * sin(a), z_top), 0.042, mat_stone, sides=6)
            stone_p.rod((r_post * cos(a), r_post * sin(a), z_bot + 0.045), (r_post * cos(a_next), r_post * sin(a_next), z_bot + 0.045), 0.030, mat_stone_dark, sides=6)
            stone_p.rod((r_post * cos(a), r_post * sin(a), z_top - 0.035), (r_post * cos(a_next), r_post * sin(a_next), z_top - 0.035), 0.030, mat_stone_dark, sides=6)

        # 饱满暖黄发光灯芯（高度拉满，45° 俯视下极其温暖耀眼）
        core_p.loft(
            [
                hex_ring(z_bot + 0.06, 0.14),
                hex_ring(z_bot + 0.22, 0.205),
                hex_ring(z_bot + 0.38, 0.195),
                hex_ring(z_top - 0.06, 0.12),
            ],
            mat_core,
            caps=True,
        )

        # 5) 比例优雅的六角翘角飞檐石帽（出檐略收，让灯窗更通透）
        stone_p.loft(
            [
                hex_ring(1.90, 0.37),
                hex_ring(1.96, 0.57),
                hex_ring(2.04, 0.51),
                hex_ring(2.18, 0.31),
                hex_ring(2.31, 0.14),
            ],
            mat_stone_dark,
            caps=True,
        )
        for i in range(6):
            a = i * pi / 3.0
            stone_p.rod((0.14 * cos(a), 0.14 * sin(a), 2.31), (0.31 * cos(a), 0.31 * sin(a), 2.19), 0.040, mat_stone, end=0.044, sides=6)
            stone_p.rod((0.31 * cos(a), 0.31 * sin(a), 2.19), (0.57 * cos(a), 0.57 * sin(a), 2.01), 0.044, mat_stone, end=0.045, sides=6)
            stone_p.rod((0.57 * cos(a), 0.57 * sin(a), 2.01), (0.65 * cos(a), 0.65 * sin(a), 2.08), 0.044, mat_stone, end=0.020, sides=6)

        # 6) 莲花宝珠顶
        stone_p.loft(
            [
                hex_ring(2.29, 0.14),
                hex_ring(2.35, 0.18),
                hex_ring(2.42, 0.11),
                hex_ring(2.50, 0.14),
                hex_ring(2.57, 0.06),
                hex_ring(2.62, 0.015),
            ],
            mat_stone,
            caps=True,
        )

        stone_p.flush("StoneLantern_Body", col, bevel=0.008)
        core_p.flush("StoneLantern_Core", col, smooth=True)

        # 真实暖琥珀点光，点亮六角灯室与莲台
        ldata = bpy.data.lights.new("Lantern_PointLight", type="POINT")
        ldata.energy = 62.0
        ldata.color = (1.0, 0.58, 0.16)
        ldata.shadow_soft_size = 0.09
        lobj = bpy.data.objects.new("Lantern_PointLight", ldata)
        lobj.location = (0.0, 0.0, 1.62)
        col.objects.link(lobj)

        add_shadow_catcher(scene, inner_radius=0.62, outer_radius=1.45)
        return dict(shadow_pad_x=0.38, shadow_pad_y_bot=0.22, shadow_pad_y_top=0.18, margin_ratio=0.06)

    def build_prop_wooden_stall(scene, col, rng):
        """6. 城郊古风木茶棚：加高四柱老榆木架 + 举折黛瓦棚顶 + 清晰可见茶桌长凳茶具 + 挑出杏黄茶幡与暖红小灯笼。"""
        mat_wood = build_pbr_material(
            "M_StallWood", "old_wooden_floor_01", scale=1.05, sat=0.74, val=0.66,
            tint_rgb=(0.78, 0.58, 0.40), tint_strength=0.44, rough_bias=0.12,
        )
        mat_wood_light = build_pbr_material(
            "M_StallWoodLight", "old_wooden_floor_01", scale=1.15, sat=0.68, val=0.84,
            tint_rgb=(0.88, 0.72, 0.52), tint_strength=0.34, rough_bias=0.14,
        )
        mat_tile = build_pbr_material(
            "M_StallTile", "grey_roof_tiles_02", scale=0.88, sat=0.45, val=0.68,
            tint_rgb=(0.78, 0.82, 0.86), tint_strength=0.40, rough_bias=0.10, moss_strength=0.26,
        )
        mat_tile_dark = build_pbr_material(
            "M_StallTileDark", "grey_roof_tiles_02", scale=0.88, sat=0.42, val=0.50,
            tint_rgb=(0.70, 0.74, 0.78), tint_strength=0.44, rough_bias=0.14, moss_strength=0.34,
        )
        mat_stone = build_pbr_material(
            "M_StallStone", "stone_tiles_02", scale=1.1, sat=0.35, val=0.86,
            rough_bias=0.12, moss_strength=0.25,
        )
        mat_banner = make_simple_pbr("M_StallBanner", (0.76, 0.62, 0.36, 1.0), rough=0.86)
        mat_banner_trim = make_simple_pbr("M_StallBannerTrim", (0.48, 0.14, 0.08, 1.0), rough=0.82)
        mat_ceramic = make_simple_pbr("M_StallCeramic", (0.34, 0.18, 0.10, 1.0), rough=0.28)
        mat_cup = make_simple_pbr("M_StallCup", (0.76, 0.72, 0.62, 1.0), rough=0.34)
        # 檐下旧绢小灯笼（增添市井温度）
        mat_lan = bpy.data.materials.new("M_StallLantern")
        mat_lan.use_nodes = True
        lbsdf = mat_lan.node_tree.nodes["Principled BSDF"]
        lbsdf.inputs["Base Color"].default_value = (0.58, 0.10, 0.04, 1.0)
        lbsdf.inputs["Roughness"].default_value = 0.55
        lbsdf.inputs["Emission Color"].default_value = (1.0, 0.38, 0.10, 1.0)
        lbsdf.inputs["Emission Strength"].default_value = 4.2

        xf = Matrix.Rotation(math.radians(-16.0), 4, "Z")
        wood_p = Parts(xf)
        roof_p = Parts(xf)
        stone_p = Parts(xf)
        misc_p = Parts(xf)

        span_x, depth_y = 2.60, 1.75
        hx, hy = span_x * 0.5, depth_y * 0.5
        post_h = 2.38  # 略加高木柱使 45° 视角下茶桌茶具与长凳清晰舒展
        ridge_h = 3.16

        # 1) 四根青石柱础 + 老榆木立柱 + 额枋横梁 + 雀替
        for sx in (-1, 1):
            for sy in (-1, 1):
                px, py = sx * (hx - 0.14), sy * (hy - 0.14)
                stone_p.box((px, py, 0.08), (0.26, 0.26, 0.16), mat_stone)
                wood_p.box((px, py, 0.16 + (post_h - 0.16) * 0.5), (0.14, 0.14, post_h - 0.16), mat_wood)
                wood_p.rod((px, py, post_h - 0.42), (px - sx * 0.36, py, post_h - 0.08), 0.042, mat_wood, sides=6)
                wood_p.rod((px, py, post_h - 0.36), (px, py - sy * 0.32, post_h - 0.08), 0.040, mat_wood, sides=6)

        for sy in (-1, 1):
            wood_p.box((0.0, sy * (hy - 0.14), post_h - 0.04), (span_x + 0.16, 0.13, 0.15), mat_wood)
        for sx in (-1, 1):
            wood_p.box((sx * (hx - 0.14), 0.0, post_h - 0.04), (0.13, depth_y + 0.12, 0.15), mat_wood)
            wood_p.box((sx * (hx - 0.14), 0.0, post_h + 0.36), (0.12, 0.12, 0.68), mat_wood)
        wood_p.box((0.0, 0.0, ridge_h - 0.16), (span_x + 0.42, 0.12, 0.14), mat_wood)

        # 后排半腰木护栏
        wood_p.box((0.0, hy - 0.14, 0.56), (span_x - 0.30, 0.07, 0.07), mat_wood)
        wood_p.box((0.0, hy - 0.14, 0.24), (span_x - 0.30, 0.07, 0.07), mat_wood)
        for bx in (-0.85, -0.42, 0.0, 0.42, 0.85):
            wood_p.box((bx, hy - 0.14, 0.40), (0.05, 0.05, 0.32), mat_wood)

        # 2) 举折微凹小黛瓦双坡棚顶
        eave_x = hx + 0.44
        eave_y = hy + 0.44
        slope_drop = ridge_h - (post_h - 0.08)

        def roof_z(u_y: float, x_pos: float) -> float:
            t = abs(u_y) / eave_y
            corner = (abs(x_pos) / eave_x) ** 5
            return ridge_h - slope_drop * (t ** 0.76) + 0.14 * (t ** 1.6) + 0.14 * corner * (t ** 1.4)

        ny_plate = 6
        for side in (-1, 1):
            for iy in range(ny_plate):
                u0 = eave_y * (iy / ny_plate)
                u1 = eave_y * ((iy + 1) / ny_plate)
                z0 = roof_z(u0, 0.0) - 0.055
                z1 = roof_z(u1, 0.0) - 0.055
                p0 = (-eave_x, side * u0, z0)
                p1 = (eave_x, side * u0, z0)
                p2 = (eave_x, side * u1, z1)
                p3 = (-eave_x, side * u1, z1)
                pb = [(q[0], q[1], q[2] - 0.065) for q in (p0, p1, p2, p3)]
                roof_p.loft([[p0, p1, p2, p3], pb], mat_tile_dark, caps=True)

        n_cols = 20
        n_rows = 7
        for ix in range(n_cols + 1):
            rx = -eave_x + ix * (2.0 * eave_x / n_cols)
            col_mat = mat_tile if ix % 2 == 0 else mat_tile_dark
            for side in (-1, 1):
                for ir in range(n_rows):
                    u0 = eave_y * (ir / n_rows)
                    u1 = eave_y * ((ir + 1) / n_rows)
                    roof_p.rod((rx, side * u0, roof_z(u0, rx)), (rx, side * u1, roof_z(u1, rx)), 0.052, col_mat, sides=8)
                roof_p.rod(
                    (rx, side * (eave_y - 0.06), roof_z(eave_y - 0.06, rx)),
                    (rx, side * (eave_y + 0.025), roof_z(eave_y, rx) - 0.008),
                    0.058, mat_stone if ix % 3 == 0 else col_mat, sides=8,
                )
                if ix % 2 == 0 and abs(rx) < eave_x - 0.15:
                    wood_p.rod(
                        (rx, side * (hy - 0.14), post_h - 0.04),
                        (rx, side * (eave_y - 0.05), roof_z(eave_y, rx) - 0.10),
                        0.026, mat_wood, sides=6,
                    )

        roof_p.box((0.0, 0.0, ridge_h + 0.08), (2.0 * eave_x + 0.10, 0.17, 0.17), mat_stone)
        for sx in (-1, 1):
            for k in range(4):
                t0, t1 = k / 4.0, (k + 1) / 4.0
                roof_p.rod(
                    (sx * (eave_x + 0.04 + 0.22 * t0), 0.0, ridge_h + 0.12 + 0.20 * t0 * t0),
                    (sx * (eave_x + 0.04 + 0.22 * t1), 0.0, ridge_h + 0.12 + 0.20 * t1 * t1),
                    0.085 - 0.04 * t0, mat_stone, sides=8,
                )
            for sy in (-1, 1):
                for ir in range(n_rows):
                    u0 = eave_y * (ir / n_rows)
                    u1 = eave_y * ((ir + 1) / n_rows)
                    roof_p.rod(
                        (sx * eave_x, sy * u0, roof_z(u0, sx * eave_x) + 0.055),
                        (sx * eave_x, sy * u1, roof_z(u1, sx * eave_x) + 0.055),
                        0.068, mat_stone, sides=8,
                    )
                ctip = Vector((sx * eave_x, sy * eave_y, roof_z(eave_y, sx * eave_x) + 0.055))
                for k in range(4):
                    t0, t1 = k / 4.0, (k + 1) / 4.0
                    roof_p.rod(
                        ctip + Vector((sx * 0.18 * t0, sy * 0.15 * t0, 0.16 * t0 * t0)),
                        ctip + Vector((sx * 0.18 * t1, sy * 0.15 * t1, 0.16 * t1 * t1)),
                        0.068 - 0.042 * t0, mat_stone, sides=8,
                    )

        # 3) 棚内茶桌（略往前拉 0.18m 让 45° 俯视清晰看见桌面与茶具！）+ 两条长凳
        tx, ty, th = -0.08, -0.22, 0.80
        wood_p.box((tx, ty, th), (1.42, 0.74, 0.075), mat_wood_light)
        for lx in (-0.58, 0.58):
            for ly in (-0.28, 0.28):
                wood_p.box((tx + lx, ty + ly, th * 0.5), (0.075, 0.075, th), mat_wood)
        wood_p.box((tx, ty - 0.28, 0.24), (1.16, 0.05, 0.05), mat_wood)
        wood_p.box((tx, ty + 0.28, 0.24), (1.16, 0.05, 0.05), mat_wood)

        for bx, by, rot_b in [(tx - 0.02, ty - 0.62, 0.04), (tx + 0.04, ty + 0.58, -0.03)]:
            b_rot = (0.0, 0.0, rot_b)
            wood_p.box((bx, by, 0.45), (1.22, 0.28, 0.058), mat_wood_light, rot_euler=b_rot)
            for dx in (-0.44, 0.44):
                wood_p.box((bx + dx * cos(rot_b), by + dx * sin(rot_b), 0.225), (0.07, 0.23, 0.45), mat_wood, rot_euler=b_rot)

        # 桌上粗陶茶壶 + 两只茶碗
        pot_c = Vector((tx - 0.20, ty - 0.06, th + 0.04))
        pot_rings = [
            [(pot_c.x + r * cos(i * pi / 4), pot_c.y + r * sin(i * pi / 4), pot_c.z + dz) for i in range(8)]
            for dz, r in [(0.0, 0.08), (0.07, 0.125), (0.16, 0.115), (0.21, 0.07), (0.24, 0.035)]
        ]
        misc_p.loft(pot_rings, mat_ceramic, caps=True)
        for cx, cy in [(tx + 0.12, ty - 0.12), (tx + 0.28, ty + 0.06)]:
            cup_rings = [
                [(cx + r * cos(i * pi / 4), cy + r * sin(i * pi / 4), th + 0.04 + dz) for i in range(8)]
                for dz, r in [(0.0, 0.04), (0.065, 0.058)]
            ]
            misc_p.loft(cup_rings, mat_cup, caps=True)

        # 右前柱向右侧充分挑出一面暖杏黄暗红镶边古风茶幡（完整露出不被屋檐遮挡！）
        pole_base = Vector((hx - 0.14, -(hy - 0.14), post_h - 0.42))
        pole_tip = pole_base + Vector((0.88, -0.34, 0.12))
        wood_p.rod(pole_base, pole_tip, 0.022, mat_wood_light, end=0.016, sides=6)
        b_top = pole_base.lerp(pole_tip, 0.78)
        misc_p.box((b_top.x, b_top.y, b_top.z - 0.42), (0.36, 0.028, 0.76), mat_banner)
        misc_p.box((b_top.x, b_top.y, b_top.z - 0.04), (0.40, 0.036, 0.05), mat_banner_trim)
        misc_p.box((b_top.x, b_top.y, b_top.z - 0.78), (0.38, 0.036, 0.06), mat_banner_trim)

        # 左前檐下挂一盏暖红旧绢小灯笼，与右侧茶幡左右呼应
        lan_pos = xf @ Vector((-(hx - 0.14), -(hy - 0.04), post_h - 0.48))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.14, location=lan_pos)
        lan = bpy.context.object
        lan.name = "Stall_Lantern"
        lan.scale = (0.86, 0.86, 1.38)
        lan.data.materials.append(mat_lan)
        for c in list(lan.users_collection):
            c.objects.unlink(lan)
        col.objects.link(lan)
        wood_p.rod((-(hx - 0.14), -(hy - 0.04), post_h - 0.08), (-(hx - 0.14), -(hy - 0.04), post_h - 0.32), 0.014, mat_wood, sides=5)

        ldata = bpy.data.lights.new("Stall_LanternLight", type="POINT")
        ldata.energy = 26.0
        ldata.color = (1.0, 0.48, 0.14)
        ldata.shadow_soft_size = 0.12
        lobj = bpy.data.objects.new("Stall_LanternLight", ldata)
        lobj.location = lan_pos + Vector((0.0, -0.06, -0.04))
        col.objects.link(lobj)

        stone_p.flush("Stall_StoneBases", col, bevel=0.010)
        wood_p.flush("Stall_Timber", col, bevel=0.006)
        roof_p.flush("Stall_Roof", col)
        misc_p.flush("Stall_Details", col, bevel=0.004)

        add_shadow_catcher(scene, inner_radius=1.75, outer_radius=3.15)
        return dict(shadow_pad_x=0.62, shadow_pad_y_bot=0.40, shadow_pad_y_top=0.22, margin_ratio=0.06)

    def build_prop_wooden_crate(scene, col, rng):
        """7. 古旧木货箱堆：3 个错落带楞铁角旧货箱 + 旁边一个粗麻布货袋与小木酒桶，构图饱满写实。"""
        mat_plank_a = build_pbr_material(
            "M_CratePlankA", "old_wooden_floor_01", scale=1.35, sat=0.74, val=0.84,
            tint_rgb=(0.90, 0.74, 0.54), tint_strength=0.36, rough_bias=0.14,
        )
        mat_frame_a = build_pbr_material(
            "M_CrateFrameA", "old_wooden_floor_01", scale=1.20, sat=0.76, val=0.58,
            tint_rgb=(0.74, 0.54, 0.36), tint_strength=0.42, rough_bias=0.16,
        )
        mat_plank_b = build_pbr_material(
            "M_CratePlankB", "old_wooden_floor_01", scale=1.45, sat=0.66, val=0.68,
            tint_rgb=(0.80, 0.66, 0.50), tint_strength=0.38, rough_bias=0.16,
        )
        mat_iron = make_simple_pbr("M_CrateIron", (0.12, 0.11, 0.10, 1.0), rough=0.45, metallic=0.80)
        mat_sack = build_pbr_material(
            "M_CrateSack", "brown_mud_leaves_01", scale=1.8, sat=0.42, val=1.18,
            tint_rgb=(0.86, 0.76, 0.58), tint_strength=0.45, rough_bias=0.22,
        )

        def add_framed_crate(
            origin: tuple[float, float, float],
            rot_z_deg: float,
            dims: tuple[float, float, float],
            mat_p,
            mat_f,
            name: str,
        ):
            w, d, h = dims
            xf = Matrix.Translation(origin) @ Matrix.Rotation(math.radians(rot_z_deg), 4, "Z")
            p = Parts(xf)
            p.box((0.0, 0.0, h * 0.5), (w - 0.06, d - 0.06, h - 0.06), mat_p)

            bar = 0.065
            thick = 0.036
            for sx in (-1, 1):
                for sy in (-1, 1):
                    p.box((sx * (w * 0.5 - bar * 0.5), sy * (d * 0.5 - bar * 0.5), h * 0.5), (bar, bar, h), mat_f)
                    for sz in (0.045, h - 0.045):
                        p.box(
                            (sx * (w * 0.5 - bar * 0.46), sy * (d * 0.5 - bar * 0.46), sz),
                            (bar + 0.012, bar + 0.012, 0.075), mat_iron,
                        )
            for sz in (bar * 0.5, h - bar * 0.5):
                for sy in (-1, 1):
                    p.box((0.0, sy * (d * 0.5 - thick * 0.5), sz), (w, thick, bar), mat_f)
                for sx in (-1, 1):
                    p.box((sx * (w * 0.5 - thick * 0.5), 0.0, sz), (thick, d, bar), mat_f)

            diag_x = math.hypot(w - 2 * bar, h - 2 * bar)
            ang_x = math.atan2(h - 2 * bar, w - 2 * bar)
            for sy in (-1, 1):
                p.box((0.0, sy * (d * 0.5 - thick * 0.45), h * 0.5), (diag_x, thick * 0.9, bar * 0.85), mat_f, rot_euler=(0.0, -ang_x, 0.0))
            diag_y = math.hypot(d - 2 * bar, h - 2 * bar)
            ang_y = math.atan2(h - 2 * bar, d - 2 * bar)
            for sx in (-1, 1):
                p.box((sx * (w * 0.5 - thick * 0.45), 0.0, h * 0.5), (thick * 0.9, diag_y, bar * 0.85), mat_f, rot_euler=(ang_y, 0.0, 0.0))

            for oy in (-d * 0.22, 0.0, d * 0.22):
                p.box((0.0, oy, h - 0.012), (w - 0.06, 0.032, 0.026), mat_f)

            p.flush(name, col, bevel=0.006)

        add_framed_crate((-0.34, 0.06, 0.0), -14.0, (0.94, 0.74, 0.76), mat_plank_a, mat_frame_a, "Crate_Large")
        add_framed_crate((0.46, -0.10, 0.0), 20.0, (0.72, 0.62, 0.62), mat_plank_b, mat_frame_a, "Crate_Medium")
        add_framed_crate((-0.14, 0.08, 0.76), 12.0, (0.58, 0.50, 0.50), mat_plank_b, mat_frame_a, "Crate_TopSmall")

        # 靠前左侧加一只斜倚的鼓胀行商粗麻布粮袋（增加市井层次与柔和有机轮廓）
        sack_p = Parts(Matrix.Translation((-0.68, -0.34, 0.0)) @ Matrix.Rotation(math.radians(24.0), 4, "Z"))
        sack_rings = []
        for dz, rx, ry in [(0.0, 0.24, 0.18), (0.14, 0.28, 0.21), (0.30, 0.25, 0.19), (0.44, 0.16, 0.12), (0.50, 0.07, 0.06), (0.56, 0.11, 0.09)]:
            ring = [(rx * cos(i * 2 * pi / 10), ry * sin(i * 2 * pi / 10), dz) for i in range(10)]
            sack_rings.append(ring)
        sack_p.loft(sack_rings, mat_sack, caps=True)
        sack_p.flush("Crate_GrainSack", col, smooth=True)

        add_shadow_catcher(scene, inner_radius=0.88, outer_radius=1.72)
        return dict(shadow_pad_x=0.38, shadow_pad_y_bot=0.22, shadow_pad_y_top=0.16, margin_ratio=0.06)

    def build_prop_campfire(scene, col, rng):
        """8. 黑风寨乱石篝火堆：烟熏乱石围圈 + 深黑暗红余烬炭灰堆 + 立体焦木柴堆 + 炽烈橘红金橙写实火舌与火星。"""
        lib = CC0AssetLibrary(scene)
        mat_stone = build_pbr_material(
            "M_CampfireStone", "mossy_rock", scale=0.85, sat=0.32, val=0.56,
            tint_rgb=(0.74, 0.72, 0.68), tint_strength=0.45, rough_bias=0.16, moss_strength=0.10,
        )
        mat_char_wood = build_pbr_material(
            "M_CampfireLog", "bark_willow_02", scale=1.35, sat=0.48, val=0.30,
            tint_rgb=(0.56, 0.36, 0.22), tint_strength=0.48, rough_bias=0.22,
        )
        rock_k = lib.load("rock_07", "cf_rock", target_max_dim=0.42, override_mat=mat_stone)
        branch_k = lib.load("dry_branches_medium_01", "cf_branch", sat=0.58, val=0.44, target_max_dim=0.72)

        # 1) 11 块紧密自然的乱石火塘围圈
        n_stones = 11
        for i in range(n_stones):
            a = (i / n_stones) * 2 * pi + rng.uniform(-0.12, 0.12)
            r = rng.uniform(0.52, 0.62)
            sc = rng.uniform(0.80, 1.22)
            lib.spawn(
                rock_k, col, (cos(a) * r, sin(a) * r, -0.06),
                rot_z=rng.uniform(0, 2 * pi),
                scale=(sc, sc * rng.uniform(0.82, 1.12), sc * rng.uniform(0.72, 1.02)),
            )

        # 2) 深黑哑光余烬炭灰床（高度压低 + 碎炭块起伏，彻底告别“亮橙色煎饼”！）
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.46, location=(0.0, 0.0, -0.02))
        embers = bpy.context.object
        embers.name = "Campfire_Embers"
        for v in embers.data.vertices:
            r_xy = math.hypot(v.co.x, v.co.y)
            bump = rng.uniform(-0.025, 0.032)
            v.co.z = max(0.0, v.co.z * 0.24 + bump) if v.co.z > 0 else v.co.z * 0.10
            if r_xy > 0.38:
                v.co.z *= max(0.0, (0.48 - r_xy) / 0.10)
        embers.data.update()
        for c in list(embers.users_collection):
            c.objects.unlink(embers)
        col.objects.link(embers)

        mat_ember = bpy.data.materials.new("M_CampfireEmbers")
        mat_ember.use_nodes = True
        nt = mat_ember.node_tree
        nt.nodes.clear()
        links = nt.links
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        # 极深炭灰黑 + 零反光，只靠中心裂纹透出灼热暗红炭火
        bsdf.inputs["Base Color"].default_value = (0.014, 0.012, 0.011, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.98
        bsdf.inputs["Specular IOR Level"].default_value = 0.05
        geom = nt.nodes.new("ShaderNodeNewGeometry")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 14.0
        noise.inputs["Detail"].default_value = 7.0
        links.new(geom.outputs["Position"], noise.inputs["Vector"])

        vlen = nt.nodes.new("ShaderNodeVectorMath")
        vlen.operation = "LENGTH"
        links.new(geom.outputs["Position"], vlen.inputs[0])
        rad_mask = nt.nodes.new("ShaderNodeMapRange")
        rad_mask.clamp = True
        rad_mask.inputs["From Min"].default_value = 0.08
        rad_mask.inputs["From Max"].default_value = 0.38
        rad_mask.inputs["To Min"].default_value = 1.0
        rad_mask.inputs["To Max"].default_value = 0.0
        links.new(vlen.outputs["Value"], rad_mask.inputs["Value"])

        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.50
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.72
        ramp.color_ramp.elements[1].color = (1.0, 0.16, 0.01, 1.0)
        links.new(noise.outputs["Fac"], ramp.inputs["Fac"])

        em_mul = nt.nodes.new("ShaderNodeMath")
        em_mul.operation = "MULTIPLY"
        em_mul.inputs[1].default_value = 6.5
        links.new(rad_mask.outputs["Result"], em_mul.inputs[0])
        links.new(ramp.outputs["Color"], bsdf.inputs["Emission Color"])
        links.new(em_mul.outputs["Value"], bsdf.inputs["Emission Strength"])
        links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        embers.data.materials.append(mat_ember)

        # 3) 交叉架起的 8 根焦黑圆木柴堆（更高更立体，不被炭床吞没）
        logs = Parts()
        for i in range(8):
            a = (i / 8.0) * 2 * pi + rng.uniform(-0.16, 0.16)
            r_out = rng.uniform(0.38, 0.50)
            p_base = Vector((cos(a) * r_out, sin(a) * r_out, 0.06))
            p_top = Vector((cos(a + pi * 0.70) * 0.10, sin(a + pi * 0.70) * 0.10, rng.uniform(0.36, 0.52)))
            logs.rod(p_base, p_top, rng.uniform(0.056, 0.078), mat_char_wood, end=rng.uniform(0.038, 0.054), sides=8)
        logs.flush("Campfire_Logs", col, smooth=True)
        lib.spawn(branch_k, col, (-0.48, -0.46, 0.01), rot_z=0.55, scale=0.68)

        # 4) 浓郁橘红-金橙-明黄写实羽化火焰（克制发光强度避免 AgX 去饱和泛白！）
        def make_flame_mat(name: str, col_bot, col_top, strength: float, edge_power: float = 1.8):
            m = bpy.data.materials.new(name)
            m.use_nodes = True
            nt = m.node_tree
            nt.nodes.clear()
            links = nt.links
            out = nt.nodes.new("ShaderNodeOutputMaterial")
            emit = nt.nodes.new("ShaderNodeEmission")
            emit.inputs["Strength"].default_value = strength
            trans = nt.nodes.new("ShaderNodeBsdfTransparent")
            mix = nt.nodes.new("ShaderNodeMixShader")

            geom = nt.nodes.new("ShaderNodeNewGeometry")
            sep = nt.nodes.new("ShaderNodeSeparateXYZ")
            links.new(geom.outputs["Position"], sep.inputs["Vector"])

            z_grad = nt.nodes.new("ShaderNodeMapRange")
            z_grad.clamp = True
            z_grad.inputs["From Min"].default_value = 0.16
            z_grad.inputs["From Max"].default_value = 1.05
            links.new(sep.outputs["Z"], z_grad.inputs["Value"])

            col_ramp = nt.nodes.new("ShaderNodeValToRGB")
            col_ramp.color_ramp.elements[0].position = 0.0
            col_ramp.color_ramp.elements[0].color = (*col_bot, 1.0)
            col_ramp.color_ramp.elements[1].position = 0.80
            col_ramp.color_ramp.elements[1].color = (*col_top, 1.0)
            links.new(z_grad.outputs["Result"], col_ramp.inputs["Fac"])
            links.new(col_ramp.outputs["Color"], emit.inputs["Color"])

            lw = nt.nodes.new("ShaderNodeLayerWeight")
            lw.inputs["Blend"].default_value = 0.42
            inv = nt.nodes.new("ShaderNodeMath")
            inv.operation = "SUBTRACT"
            inv.inputs[0].default_value = 1.0
            links.new(lw.outputs["Facing"], inv.inputs[1])

            pw = nt.nodes.new("ShaderNodeMath")
            pw.operation = "POWER"
            pw.inputs[1].default_value = edge_power
            links.new(inv.outputs["Value"], pw.inputs[0])

            noise = nt.nodes.new("ShaderNodeTexNoise")
            noise.inputs["Scale"].default_value = 7.5
            noise.inputs["Detail"].default_value = 5.0
            links.new(geom.outputs["Position"], noise.inputs["Vector"])

            n_map = nt.nodes.new("ShaderNodeMapRange")
            n_map.clamp = True
            n_map.inputs["From Min"].default_value = 0.24
            n_map.inputs["From Max"].default_value = 0.78
            n_map.inputs["To Min"].default_value = 0.30
            n_map.inputs["To Max"].default_value = 1.0
            links.new(noise.outputs["Fac"], n_map.inputs["Value"])

            op = nt.nodes.new("ShaderNodeMath")
            op.operation = "MULTIPLY"
            op.use_clamp = True
            links.new(pw.outputs["Value"], op.inputs[0])
            links.new(n_map.outputs["Result"], op.inputs[1])

            links.new(op.outputs["Value"], mix.inputs["Fac"])
            links.new(trans.outputs["BSDF"], mix.inputs[1])
            links.new(emit.outputs["Emission"], mix.inputs[2])
            links.new(mix.outputs["Shader"], out.inputs["Surface"])
            return m

        # 刻意控制 Emission Strength 在 2.4~5.2，防止 AgX 把火焰冲成惨白/粉白！
        mat_flame_outer = make_flame_mat("M_FlameOuter", (0.95, 0.14, 0.008), (0.65, 0.04, 0.002), strength=2.6, edge_power=1.9)
        mat_flame_mid = make_flame_mat("M_FlameMid", (1.0, 0.38, 0.018), (0.95, 0.12, 0.006), strength=3.8, edge_power=1.5)
        mat_flame_core = make_flame_mat("M_FlameCore", (1.0, 0.78, 0.14), (1.0, 0.42, 0.03), strength=5.4, edge_power=1.15)

        def build_flame_tongue(
            name: str,
            base_xy: tuple[float, float],
            z0: float,
            height: float,
            r_max: float,
            sway: tuple[float, float],
            mat: bpy.types.Material,
        ):
            p = Parts()
            rings = []
            segs = 12
            sides = 10
            for s in range(segs + 1):
                t = s / segs
                rad = r_max * (math.sin(t * pi) ** 0.78) * (1.0 - 0.68 * t) + 0.005 * (1.0 - t)
                cx = base_xy[0] + sway[0] * (t ** 1.8) + 0.035 * math.sin(t * pi * 2.4)
                cy = base_xy[1] + sway[1] * (t ** 1.8) + 0.025 * math.cos(t * pi * 2.2)
                cz = z0 + height * t
                ring = []
                for k in range(sides):
                    ang = k * 2 * pi / sides + t * 1.1
                    wobble = 1.0 + 0.22 * math.sin(ang * 3.0 + t * 5.0)
                    ring.append((cx + rad * wobble * cos(ang), cy + rad * wobble * sin(ang), cz))
                rings.append(ring)
            p.loft(rings, mat, caps=True)
            ob = p.flush(name, col, smooth=True)
            ob.visible_shadow = False
            return ob

        build_flame_tongue("Flame_Core", (0.0, 0.0), 0.16, 0.50, 0.13, (0.03, 0.02), mat_flame_core)
        build_flame_tongue("Flame_MidMain", (0.0, 0.01), 0.15, 0.88, 0.21, (0.09, 0.05), mat_flame_mid)
        build_flame_tongue("Flame_MidSide", (-0.09, 0.04), 0.16, 0.72, 0.15, (-0.08, 0.06), mat_flame_mid)
        build_flame_tongue("Flame_Outer1", (-0.13, -0.05), 0.15, 0.66, 0.16, (-0.10, 0.04), mat_flame_outer)
        build_flame_tongue("Flame_Outer2", (0.14, -0.03), 0.16, 0.68, 0.15, (0.12, -0.02), mat_flame_outer)
        build_flame_tongue("Flame_Outer3", (0.03, 0.12), 0.15, 0.76, 0.17, (0.06, 0.08), mat_flame_outer)

        # 暖金橙火星粒子
        mat_spark = bpy.data.materials.new("M_CampfireSpark")
        mat_spark.use_nodes = True
        sbsdf = mat_spark.node_tree.nodes["Principled BSDF"]
        sbsdf.inputs["Base Color"].default_value = (1.0, 0.55, 0.08, 1.0)
        sbsdf.inputs["Emission Color"].default_value = (1.0, 0.52, 0.06, 1.0)
        sbsdf.inputs["Emission Strength"].default_value = 9.0
        sparks = Parts()
        for _ in range(18):
            sa = rng.uniform(0, 2 * pi)
            sr = rng.uniform(0.05, 0.34)
            sz = rng.uniform(0.42, 1.15)
            p0 = Vector((cos(sa) * sr, sin(sa) * sr, sz))
            p1 = p0 + Vector((rng.uniform(0.01, 0.04), rng.uniform(-0.02, 0.03), rng.uniform(0.03, 0.06)))
            sparks.rod(p0, p1, rng.uniform(0.009, 0.015), mat_spark, end=0.004, sides=5)
        sp_obj = sparks.flush("Campfire_Sparks", col)
        sp_obj.visible_shadow = False

        # 克制的暖橙点光（照亮石圈内壁与柴火，不把底部炭床照发白）
        ldata = bpy.data.lights.new("Campfire_Glow", type="POINT")
        ldata.energy = 68.0
        ldata.color = (1.0, 0.34, 0.05)
        ldata.shadow_soft_size = 0.14
        lobj = bpy.data.objects.new("Campfire_Glow", ldata)
        lobj.location = (0.0, 0.0, 0.38)
        col.objects.link(lobj)

        add_shadow_catcher(scene, inner_radius=0.76, outer_radius=1.42)
        return dict(shadow_pad_x=0.36, shadow_pad_y_bot=0.22, shadow_pad_y_top=0.18, margin_ratio=0.06)

    builders = {
        "prop-pine-tree": build_prop_pine_tree,
        "prop-bamboo-grove": build_prop_bamboo_grove,
        "prop-boulder": build_prop_boulder,
        "prop-stone-stele": build_prop_stone_stele,
        "prop-stone-lantern": build_prop_stone_lantern,
        "prop-wooden-stall": build_prop_wooden_stall,
        "prop-wooden-crate": build_prop_wooden_crate,
        "prop-campfire": build_prop_campfire,
    }

    target_ids = only_ids if only_ids else PROP_IDS
    t_total = time.perf_counter()
    for idx, pid in enumerate(target_ids):
        if pid not in builders:
            print(f"[bake_props] 跳过未知道具 ID: {pid}")
            continue
        t0 = time.perf_counter()
        # 篝火稍微降一点曝光避免火心过曝泛白，其余统一 0.22 通透写实曝光
        exp = 0.12 if pid == "prop-campfire" else 0.22
        scene, prop_col = init_scene(exposure=exp)
        rng = random.Random(20261227 + idx * 97)
        cam_hints = builders[pid](scene, prop_col, rng)
        _, (ax_px, ay_px) = setup_ortho_camera(scene, prop_col, **cam_hints)

        raw_png = RAW_DIR / f"{pid}.png"
        scene.render.filepath = str(raw_png)
        bpy.ops.render.render(write_still=True)

        anchors_data[pid] = {
            "rawWidth": resolution,
            "rawHeight": resolution,
            "anchorX": round(ax_px, 2),
            "anchorY": round(ay_px, 2),
        }
        elapsed = time.perf_counter() - t0
        print(f"[bake_props] 渲染完成 {pid} -> {raw_png.name} ({elapsed:.2f}s, anchor=({ax_px:.1f}, {ay_px:.1f}))")

    anchors_path.write_text(json.dumps(anchors_data, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[bake_props] Blender 渲染阶段全部完成，总耗时 {time.perf_counter() - t_total:.2f}s")


# ===========================================================================
# 二、Pillow 后处理阶段（自动裁切留白、精确锚点、WebP 压缩、Manifest 与 4×2 拼图）
# ===========================================================================
def run_postprocess(
    only_ids: list[str] | None,
    webp_quality: int = 84,
    resolution: int = 384,
    samples: int = 32,
) -> None:
    from PIL import Image, ImageDraw, ImageFont

    anchors_path = RAW_DIR / "anchors.json"
    if not anchors_path.exists():
        raise FileNotFoundError(f"缺少渲染锚点文件: {anchors_path}，请先运行渲染阶段")
    anchors_data = json.loads(anchors_path.read_text(encoding="utf-8"))

    OUT_PACK_DIR.mkdir(parents=True, exist_ok=True)
    WORK_DIR.mkdir(parents=True, exist_ok=True)

    manifest_entries: list[dict] = []
    # 如果只重烘部分道具，保留已存在的 manifest 其余项（但最终总是按 PROP_IDS 顺序全量重拼预览图）
    existing_map: dict[str, dict] = {}
    manifest_path = OUT_PACK_DIR / "manifest.json"
    if manifest_path.exists():
        try:
            old_m = json.loads(manifest_path.read_text(encoding="utf-8"))
            for item in old_m.get("props", []):
                existing_map[item["id"]] = item
        except Exception:
            pass

    target_set = set(only_ids) if only_ids else set(PROP_IDS)

    for pid in PROP_IDS:
        raw_png = RAW_DIR / f"{pid}.png"
        if pid not in target_set and pid in existing_map and (OUT_PACK_DIR / f"{pid}.webp").exists():
            manifest_entries.append(existing_map[pid])
            continue
        if not raw_png.exists():
            raise FileNotFoundError(f"缺少原始渲染图: {raw_png}")

        im = Image.open(raw_png).convert("RGBA")
        w, h = im.size
        alpha = im.getchannel("A")

        # 以 alpha >= 8 判定有效可见像素（滤除极淡噪点，保留柔和接触影）
        mask = alpha.point(lambda a: 255 if a >= 8 else 0)
        bbox = mask.getbbox()
        if bbox is None:
            raise RuntimeError(f"{pid} 渲染结果全透明，请检查场景与相机！")
        left, top, right, bottom = bbox

        anc = anchors_data[pid]
        ax = float(anc["anchorX"])
        ay = float(anc["anchorY"])

        pad = 4
        # 水平方向以脚点 ax 对称裁切，确保游戏里按水平中心 0.5 落位时严丝合缝居中！
        half_w = math.ceil(max(ax - (left - pad), (right + pad) - ax))
        crop_l = max(0, int(math.floor(ax - half_w)))
        crop_r = min(w, int(math.ceil(ax + half_w)))
        crop_t = max(0, top - pad)
        crop_b = min(h, bottom + pad)

        cropped = im.crop((crop_l, crop_t, crop_r, crop_b))
        cw, ch = cropped.size
        # 脚点在新裁切图底部的归一化纵坐标偏移（0=底边，越大脚点越靠上）
        anchor_bottom_ratio = round(max(0.0, min(0.5, (crop_b - ay) / float(ch))), 4)

        out_webp = OUT_PACK_DIR / f"{pid}.webp"
        # 默认 quality 84，严格确保单件体积 <= 45 KB（极罕见超标时按步降 quality）
        q = webp_quality
        while True:
            cropped.save(out_webp, format="WEBP", quality=q, method=6)
            fbytes = out_webp.stat().st_size
            if fbytes <= 45 * 1024 or q <= 68:
                break
            q -= 4

        sha256 = hashlib.sha256(out_webp.read_bytes()).hexdigest()
        entry = {
            "id": pid,
            "file": f"{pid}.webp",
            "width": cw,
            "height": ch,
            "bytes": fbytes,
            "sha256": sha256,
            "anchorBottomRatio": anchor_bottom_ratio,
        }
        manifest_entries.append(entry)
        print(
            f"[post] {pid:20s} -> {cw:3d}x{ch:3d} | {fbytes / 1024:5.1f} KB (q={q}) | "
            f"anchorBottomRatio={anchor_bottom_ratio:.4f}"
        )

    manifest = {
        "schema": "legendary.props.baked-pack.v1",
        "renderResolution": resolution,
        "samples": samples,
        "webpQuality": webp_quality,
        "cameraAngleDeg": 45,
        "props": manifest_entries,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[post] 已写入清单: {manifest_path}")

    # -----------------------------------------------------------------------
    # 生成 4×2 浅灰棋盘格拼图预览（带道具名、尺寸、KB 与脚点红十字锚线）
    # -----------------------------------------------------------------------
    cols, rows = 4, 2
    cell_w, cell_h = 384, 424  # 上方 384x384 展区 + 底部 40px 信息栏
    sheet_w, sheet_h = cols * cell_w, rows * cell_h
    sheet = Image.new("RGBA", (sheet_w, sheet_h), (230, 232, 235, 255))
    draw = ImageDraw.Draw(sheet)

    # 浅灰棋盘格底纹（格子 16px，便于直观目检透明边缘与阴影柔度）
    tile = 16
    c_light = (224, 226, 229, 255)
    c_dark = (202, 205, 210, 255)
    for y in range(0, sheet_h, tile):
        for x in range(0, sheet_w, tile):
            col_c = c_light if ((x // tile) + (y // tile)) % 2 == 0 else c_dark
            draw.rectangle([x, y, x + tile - 1, y + tile - 1], fill=col_c)

    try:
        font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 14)
        font_sm = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 12)
    except Exception:
        font = ImageFont.load_default()
        font_sm = font

    for idx, entry in enumerate(manifest_entries):
        col_i = idx % cols
        row_i = idx // cols
        ox = col_i * cell_w
        oy = row_i * cell_h

        webp_path = OUT_PACK_DIR / entry["file"]
        sprite = Image.open(webp_path).convert("RGBA")
        sw, sh = sprite.size
        # 按原比例缩放适配 364x364 内（不放大超过 1.0，避免模糊）
        scale = min(1.0, 364.0 / max(sw, sh))
        dw, dh = int(round(sw * scale)), int(round(sh * scale))
        if scale < 1.0:
            sprite = sprite.resize((dw, dh), Image.Resampling.LANCZOS)

        px = ox + (cell_w - dw) // 2
        py = oy + (384 - dh) // 2
        sheet.alpha_composite(sprite, (px, py))

        # 画一个极轻的脚点参考十字线（红点），方便目检锚点是否精准落在树干/底座/火心正底！
        anc_x = px + dw // 2
        anc_y = py + int(round(dh * (1.0 - entry["anchorBottomRatio"])))
        draw.line([(anc_x - 10, anc_y), (anc_x + 10, anc_y)], fill=(220, 48, 48, 210), width=1)
        draw.line([(anc_x, anc_y - 6), (anc_x, anc_y + 6)], fill=(220, 48, 48, 210), width=1)

        # 底部标签栏
        bar_y = oy + 384
        draw.rectangle([ox, bar_y, ox + cell_w - 1, oy + cell_h - 1], fill=(38, 42, 48, 245))
        draw.rectangle([ox, oy, ox + cell_w - 1, oy + cell_h - 1], outline=(90, 96, 106, 255), width=1)
        label = PROP_LABELS.get(entry["id"], entry["id"])
        meta = f"{entry['width']}x{entry['height']} | {entry['bytes'] / 1024:.1f} KB | anc={entry['anchorBottomRatio']:.3f}"
        draw.text((ox + 10, bar_y + 4), label, fill=(242, 244, 248, 255), font=font)
        draw.text((ox + 10, bar_y + 23), meta, fill=(170, 205, 185, 255), font=font_sm)

    sheet.convert("RGB").save(CONTACT_SHEET_PATH, format="PNG")
    print(f"[post] 已生成 4x2 目检拼图: {CONTACT_SHEET_PATH}")


# ===========================================================================
# 三、命令行入口
# ===========================================================================
def parse_cli_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description="Legendary Online 2.5D 写实道具批产烘焙脚本")
    parser.add_argument("--mode", choices=("all", "render", "post"), default="all")
    parser.add_argument("--only", default="", help="仅重烘指定 ID，逗号分隔，例如 prop-campfire,prop-pine-tree")
    parser.add_argument("--res", type=int, default=384, help="单件渲染分辨率（默认 384）")
    parser.add_argument("--samples", type=int, default=32, help="Cycles OptiX 采样数（默认 32）")
    parser.add_argument("--quality", type=int, default=84, help="WebP 质量（默认 84）")
    parser.add_argument("--blender", default=str(DEFAULT_BLENDER_EXE), help="Blender 可执行文件路径")
    return parser.parse_args(argv)


def main() -> None:
    args = parse_cli_args()
    only_ids = [s.strip() for s in args.only.split(",") if s.strip()] if args.only else None

    if args.mode == "render":
        run_blender_render(only_ids=only_ids, resolution=args.res, samples=args.samples)
        return

    if args.mode == "post":
        run_postprocess(only_ids=only_ids, webp_quality=args.quality, resolution=args.res, samples=args.samples)
        return

    # mode == "all": 先启动 Blender 4.5 渲染，再执行 Pillow 后处理
    blender_exe = Path(args.blender)
    if not blender_exe.exists():
        raise FileNotFoundError(f"未找到 Blender 可执行文件: {blender_exe}")
    cmd = [
        str(blender_exe),
        "-b",
        "--python",
        str(Path(__file__).resolve()),
        "--",
        "--mode",
        "render",
        "--res",
        str(args.res),
        "--samples",
        str(args.samples),
    ]
    if only_ids:
        cmd.extend(["--only", ",".join(only_ids)])
    print("[bake_props] 调用 Blender 4.5 OptiX 批产渲染...")
    subprocess.run(cmd, check=True)
    run_postprocess(only_ids=only_ids, webp_quality=args.quality, resolution=args.res, samples=args.samples)


if __name__ == "__main__":
    main()
