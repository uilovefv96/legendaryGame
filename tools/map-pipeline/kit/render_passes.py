"""Blender 4.5 精确多通道导出模块（供 ComfyUI ControlNet 与 Three.js 2.5D 遮挡复用）。

一次锁定相机即可输出像素级严丝合缝的数据通道：
1. beauty (scene.png)  : Cycles OptiX 物理渲染彩图（作为几何与光影唯一事实源）
2. depth.png           : 相机精确几何深度图（近白远黑 16-bit PNG，直连 ComfyUI ControlNet Depth）
3. height.png          : 世界海拔高度图（默认读取 `world-contract.json` 的 0.0~12.0m 线性 8-bit 灰度，关闭抖动）
4. light.png           : 纯地面受光灰度参考图（通过 `pass_role == "ground"` 或 `Pass_Ground` Collection 识别地表，
                         隐藏高大遮挡物相机可见性并保留其投射阴影，驱动 3D 角色走入林荫/阳光实时明暗）
5. floor.png (可选)    : 去除前景建筑/道具遮挡与阴影后的纯地表补底图（`export_floor=True` 时导出）
"""
from __future__ import annotations

from pathlib import Path

import bpy

try:
    from kit.contract import GROUND_COLLECTION_NAME, get_contract_metrics
except ImportError:
    from .contract import GROUND_COLLECTION_NAME, get_contract_metrics


def _make_camera_depth_material(near_dist: float, far_dist: float) -> bpy.types.Material:
    mat = bpy.data.materials.new("__Pass_CameraDepth__")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    cam = nt.nodes.new("ShaderNodeCameraData")
    mp = nt.nodes.new("ShaderNodeMapRange")
    mp.clamp = True
    # ControlNet Depth 约定：离镜头近 = 白(1.0)，离镜头远 = 黑(0.0)
    mp.inputs["From Min"].default_value = near_dist
    mp.inputs["From Max"].default_value = far_dist
    mp.inputs["To Min"].default_value = 1.0
    mp.inputs["To Max"].default_value = 0.0
    nt.links.new(cam.outputs["View Z Depth"], mp.inputs["Value"])
    nt.links.new(mp.outputs["Result"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def _make_world_height_material(z_min: float, z_max: float) -> bpy.types.Material:
    mat = bpy.data.materials.new("__Pass_WorldHeight__")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    mp = nt.nodes.new("ShaderNodeMapRange")
    mp.clamp = True
    mp.inputs["From Min"].default_value = z_min
    mp.inputs["From Max"].default_value = z_max
    mp.inputs["To Min"].default_value = 0.0
    mp.inputs["To Max"].default_value = 1.0
    nt.links.new(geom.outputs["Position"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], mp.inputs["Value"])
    nt.links.new(mp.outputs["Result"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def _render_override_pass(
    scene: bpy.types.Scene,
    override_mat: bpy.types.Material,
    out_path: Path,
    color_depth: str = "16",
) -> None:
    """在不破坏原始材质的前提下，用 ViewLayer material_override 输出线性无色调映射、零抖动的精确数据图。"""
    vl = scene.view_layers[0]
    old_override = vl.material_override
    old_samples = scene.cycles.samples
    old_denoise = scene.cycles.use_denoising
    old_vt = scene.view_settings.view_transform
    old_look = scene.view_settings.look
    old_exp = scene.view_settings.exposure
    old_dither = scene.render.dither_intensity
    old_fmt = scene.render.image_settings.file_format
    old_cmode = scene.render.image_settings.color_mode
    old_cdepth = scene.render.image_settings.color_depth
    old_path = scene.render.filepath

    try:
        vl.material_override = override_mat
        scene.cycles.samples = 8
        scene.cycles.use_denoising = False  # 几何深度/高度绝不能被 AI 降噪糊边
        scene.view_settings.view_transform = "Raw"
        scene.view_settings.look = "None"
        scene.view_settings.exposure = 0.0
        scene.render.dither_intensity = 0.0  # 防止 8-bit 高度图被抖动污染
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "BW"
        scene.render.image_settings.color_depth = color_depth
        out_path.parent.mkdir(parents=True, exist_ok=True)
        scene.render.filepath = str(out_path)
        bpy.ops.render.render(write_still=True)
    finally:
        vl.material_override = old_override
        scene.cycles.samples = old_samples
        scene.cycles.use_denoising = old_denoise
        scene.view_settings.view_transform = old_vt
        scene.view_settings.look = old_look
        scene.view_settings.exposure = old_exp
        scene.render.dither_intensity = old_dither
        scene.render.image_settings.file_format = old_fmt
        scene.render.image_settings.color_mode = old_cmode
        scene.render.image_settings.color_depth = old_cdepth
        scene.render.filepath = old_path


def _make_ground_light_receiver_material() -> bpy.types.Material:
    """中性灰漫反射材质，仅承接太阳直射与天光阴影，用于烘出 3D 角色脚点实时受光参考图 light.png。"""
    mat = bpy.data.materials.new("__Pass_GroundLight__")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.55, 0.55, 0.55, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.95
    bsdf.inputs["Specular IOR Level"].default_value = 0.0
    return mat


def _collect_ground_objects(
    scene: bpy.types.Scene,
    ground_collection_name: str = GROUND_COLLECTION_NAME,
) -> set[bpy.types.Object]:
    """按契约规则收集地表对象：`obj.get("pass_role") == "ground"` 或位于 `Pass_Ground` Collection。"""
    ground_col = bpy.data.collections.get(ground_collection_name)
    col_members = set(ground_col.all_objects) if ground_col is not None else set()

    grounds: set[bpy.types.Object] = set()
    for obj in scene.objects:
        if obj.type != "MESH":
            continue
        role = obj.get("pass_role")
        if (isinstance(role, str) and role.strip().lower() == "ground") or obj in col_members:
            grounds.add(obj)

    if not grounds:
        raise ValueError(
            f"未在场景中检测到任何地面受光对象！请使用 kit.contract.mark_pass_role(obj, 'ground') "
            f"或将地表网格放入名为 '{ground_collection_name}' 的 Collection（禁止依赖单图名称前缀）。"
        )
    return grounds


def _render_ground_light_pass(
    scene: bpy.types.Scene,
    out_path: Path,
    ground_collection_name: str = GROUND_COLLECTION_NAME,
) -> None:
    """隐藏非 ground 对象的相机可见性（保留其投射阴影！），烘出纯地面受光图 light.png。"""
    ground_objs = _collect_ground_objects(scene, ground_collection_name=ground_collection_name)

    vl = scene.view_layers[0]
    old_override = vl.material_override
    old_samples = scene.cycles.samples
    old_denoise = scene.cycles.use_denoising
    old_dither = scene.render.dither_intensity
    old_fmt = scene.render.image_settings.file_format
    old_cmode = scene.render.image_settings.color_mode
    old_cdepth = scene.render.image_settings.color_depth
    old_path = scene.render.filepath

    l_mat = _make_ground_light_receiver_material()
    hidden_state: list[tuple[bpy.types.Object, bool]] = []
    try:
        for obj in scene.objects:
            if obj.type != "MESH":
                continue
            if obj not in ground_objs:
                hidden_state.append((obj, obj.visible_camera))
                obj.visible_camera = False
        vl.material_override = l_mat
        scene.cycles.samples = 16
        scene.cycles.use_denoising = True
        scene.render.dither_intensity = 0.0
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "BW"
        scene.render.image_settings.color_depth = "8"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        scene.render.filepath = str(out_path)
        bpy.ops.render.render(write_still=True)
    finally:
        for obj, prev in hidden_state:
            obj.visible_camera = prev
        vl.material_override = old_override
        scene.cycles.samples = old_samples
        scene.cycles.use_denoising = old_denoise
        scene.render.dither_intensity = old_dither
        scene.render.image_settings.file_format = old_fmt
        scene.render.image_settings.color_mode = old_cmode
        scene.render.image_settings.color_depth = old_cdepth
        scene.render.filepath = old_path
        bpy.data.materials.remove(l_mat, do_unlink=True)


def _render_ground_floor_pass(
    scene: bpy.types.Scene,
    out_path: Path,
    ground_collection_name: str = GROUND_COLLECTION_NAME,
) -> None:
    """隐藏非 ground 对象的相机与渲染遮光，烘出纯地面补底图 floor.png。"""
    ground_objs = _collect_ground_objects(scene, ground_collection_name=ground_collection_name)

    old_fmt = scene.render.image_settings.file_format
    old_cmode = scene.render.image_settings.color_mode
    old_path = scene.render.filepath

    hidden_state: list[tuple[bpy.types.Object, bool, bool, bool]] = []
    try:
        for obj in scene.objects:
            if obj.type != "MESH":
                continue
            if obj not in ground_objs:
                hidden_state.append((obj, obj.hide_render, obj.visible_camera, obj.visible_shadow))
                obj.hide_render = True
                obj.visible_camera = False
                obj.visible_shadow = False
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGBA"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        scene.render.filepath = str(out_path)
        bpy.ops.render.render(write_still=True)
    finally:
        for obj, prev_hide, prev_cam, prev_shadow in hidden_state:
            obj.hide_render = prev_hide
            obj.visible_camera = prev_cam
            obj.visible_shadow = prev_shadow
        scene.render.image_settings.file_format = old_fmt
        scene.render.image_settings.color_mode = old_cmode
        scene.render.filepath = old_path


def render_controlnet_and_25d_passes(
    scene: bpy.types.Scene,
    out_dir: Path,
    near_dist: float = 34.0,
    far_dist: float = 72.0,
    height_min: float | None = None,
    height_max: float | None = None,
    ground_collection_name: str = GROUND_COLLECTION_NAME,
    export_floor: bool = False,
) -> dict[str, Path]:
    """一键导出精确几何 depth.png（16-bit）、2.5D 遮挡 height.png（8-bit，默认契约 0~12m）、
    脚点受光 light.png（8-bit）及可选补底图 floor.png。
    """
    metrics = get_contract_metrics()
    z_min = metrics["height_min"] if height_min is None else float(height_min)
    z_max = metrics["height_max"] if height_max is None else float(height_max)

    out_dir.mkdir(parents=True, exist_ok=True)
    depth_path = out_dir / "depth.png"
    height_path = out_dir / "height.png"
    light_path = out_dir / "light.png"

    d_mat = _make_camera_depth_material(near_dist, far_dist)
    h_mat = _make_world_height_material(z_min, z_max)
    try:
        _render_override_pass(scene, d_mat, depth_path, color_depth="16")
        _render_override_pass(scene, h_mat, height_path, color_depth="8")
    finally:
        bpy.data.materials.remove(d_mat, do_unlink=True)
        bpy.data.materials.remove(h_mat, do_unlink=True)

    _render_ground_light_pass(scene, light_path, ground_collection_name=ground_collection_name)

    result: dict[str, Path] = {"depth": depth_path, "height": height_path, "light": light_path}
    if export_floor:
        floor_path = out_dir / "floor.png"
        _render_ground_floor_pass(scene, floor_path, ground_collection_name=ground_collection_name)
        result["floor"] = floor_path
    return result
