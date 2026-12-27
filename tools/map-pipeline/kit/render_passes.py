"""Blender 4.5 精确多通道导出模块（供 ComfyUI ControlNet 与 Three.js 2.5D 遮挡复用）。

一次锁定相机即可输出像素级严丝合缝的四大通道：
1. beauty (scene.png)  : Cycles OptiX 物理渲染彩图（作为 ControlNet Img2Img 底图）
2. depth.png           : 相机精确几何深度图（近白远黑 16-bit PNG，直连 ComfyUI ControlNet Depth，拒绝 AI 估算误差）
3. height.png          : 世界海拔高度图（供 Three.js 2.5D 角色遮挡比较，像素级对应 heightRisePx）
4. light.png           : 纯地面受光灰度参考图（隐藏高大遮挡物仅保留投影，驱动 3D 角色走入林荫/阳光实时明暗）
"""
from __future__ import annotations

from pathlib import Path

import bpy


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
    """在不破坏原始材质的前提下，用 ViewLayer material_override 输出线性无色调映射的精确数据图。"""
    vl = scene.view_layers[0]
    old_override = vl.material_override
    old_samples = scene.cycles.samples
    old_denoise = scene.cycles.use_denoising
    old_vt = scene.view_settings.view_transform
    old_look = scene.view_settings.look
    old_exp = scene.view_settings.exposure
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


def _render_ground_light_pass(scene: bpy.types.Scene, out_path: Path) -> None:
    """隐藏高大树冠/屋顶/桥栏的相机可见性（保留投射阴影！），烘出纯地面/桥面受光图 light.png。"""
    vl = scene.view_layers[0]
    old_override = vl.material_override
    old_samples = scene.cycles.samples
    old_denoise = scene.cycles.use_denoising
    old_cmode = scene.render.image_settings.color_mode
    old_cdepth = scene.render.image_settings.color_depth
    old_path = scene.render.filepath

    l_mat = _make_ground_light_receiver_material()
    hidden_state: list[tuple[bpy.types.Object, bool]] = []
    # 只保留地形、水面、桥体与桥头石板在相机中可见；其余高大树竹、灌木、老宅和桥栏仅投射阴影
    ground_prefixes = ("B01_Terrain", "B01_StreamWater", "B01_ArchBridge_Body", "B01_ApproachFlagstones")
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
        out_path.parent.mkdir(parents=True, exist_ok=True)
        scene.render.filepath = str(out_path)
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


def render_controlnet_and_25d_passes(
    scene: bpy.types.Scene,
    out_dir: Path,
    near_dist: float = 34.0,
    far_dist: float = 58.0,
    height_min: float = -0.5,
    height_max: float = 6.5,
) -> dict[str, Path]:
    """一键导出精确几何 depth.png（16-bit）、2.5D 遮挡 height.png（8-bit）与脚点受光 light.png（8-bit）。"""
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

    _render_ground_light_pass(scene, light_path)
    return {"depth": depth_path, "height": height_path, "light": light_path}
