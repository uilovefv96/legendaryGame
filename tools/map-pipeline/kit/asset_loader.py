"""CC0 3D 扫描模型归档加载器与零显存实例化器（对标 6800 court_props.py）。

核心职责：
- 从 ../legendaryGame-assets/environments/polyhaven/registry.json 加载已登记的 CC0 写实 3D 模型；
- 自动合并多部件网格或按父子集合归入隐藏模板库，统一以底部中心为放置锚点（anchor = bottom-center）；
- 统一进行古风低饱和写实校色（压低现代热带绿/亮粉，贴合 B01-v1 / A01-v1 写实古风色板）；
- 支持零显存复制实例化（共享 Mesh Data），轻松承载数千株写实灌木、溪石、野花与古树。
"""
from __future__ import annotations

import math
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Vector

from .pbr_materials import get_polyhaven_root, load_registry


def get_hunyuan_source_root() -> Path:
    repo = Path(__file__).resolve().parents[3]
    return (repo.parent / "legendaryGame-assets" / "source" / "hunyuan").resolve()


def get_hunyuan_props_root() -> Path:
    repo = Path(__file__).resolve().parents[3]
    return (repo.parent / "legendaryGame-assets" / "environments" / "props").resolve()


_SCENE_LIB_CACHE: dict[int, "CC0AssetLibrary"] = {}


def get_or_create_asset_library(scene: bpy.types.Scene) -> "CC0AssetLibrary":
    """为同一 Blender 场景复用唯一 CC0/混元 3D 资产模板库，避免重复加载高模。"""
    key = scene.as_pointer()
    lib = _SCENE_LIB_CACHE.get(key)
    if lib is not None:
        try:
            _ = lib.lib_col.name
            return lib
        except ReferenceError:
            pass
    lib = CC0AssetLibrary(scene)
    _SCENE_LIB_CACHE[key] = lib
    return lib


def tint_material_hsv(
    mat: bpy.types.Material,
    hue: float = 0.5,
    sat: float = 0.78,
    val: float = 0.68,
    tint_rgb: tuple[float, float, float] | None = None,
    tint_fac: float = 0.0,
) -> None:
    """在 Principled BSDF 的 Base Color 前插入古风校色节点。"""
    if not mat or not mat.use_nodes:
        return
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return
    base = bsdf.inputs["Base Color"]
    if not base.is_linked:
        r, g, b, a = base.default_value
        base.default_value = (r * val, g * val, b * val, a)
        return
    src = base.links[0].from_socket
    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    hsv.location = bsdf.location + Vector((-360, 260))
    hsv.inputs["Hue"].default_value = hue
    hsv.inputs["Saturation"].default_value = sat
    hsv.inputs["Value"].default_value = val
    nt.links.new(src, hsv.inputs["Color"])
    out_sock = hsv.outputs["Color"]
    if tint_rgb and tint_fac > 0:
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MIX"
        mix.location = bsdf.location + Vector((-160, 260))
        mix.inputs["Factor"].default_value = tint_fac
        mix.inputs["B"].default_value = (*tint_rgb, 1.0)
        nt.links.new(out_sock, mix.inputs["A"])
        out_sock = mix.outputs["Result"]
    nt.links.new(out_sock, base)


class CC0AssetLibrary:
    """管理本场景所有 CC0 写实 3D 资产模板并提供极速实例化接口。"""

    def __init__(self, scene: bpy.types.Scene):
        self.scene = scene
        self.root = get_polyhaven_root()
        self.reg = load_registry()
        self.lib_col = bpy.data.collections.new("CC0_AssetLibrary")
        scene.collection.children.link(self.lib_col)
        # 模板集合不在渲染中出现，仅用于实例化共享 Mesh
        self.lib_col.hide_render = True
        self.lib_col.hide_viewport = True
        self._templates: dict[str, list[tuple[bpy.types.Object, Matrix]]] = {}

    def load(
        self,
        asset_id: str,
        alias: str | None = None,
        hue: float = 0.5,
        sat: float = 0.78,
        val: float = 0.68,
        tint_rgb: tuple[float, float, float] | None = None,
        tint_fac: float = 0.0,
        target_height: float | None = None,
        target_max_dim: float | None = None,
        override_mat: bpy.types.Material | None = None,
    ) -> str:
        """导入 CC0 glTF 模型为可复用模板，归一化原点到底部中心并统一校色。"""
        key = alias or asset_id
        if key in self._templates:
            return key

        entry = self.reg["models"][asset_id]
        base_root = self.root.resolve()
        gltf_path = (base_root / entry["entry"]).resolve()
        if not gltf_path.is_relative_to(base_root):
            raise ValueError(f"非法 CC0 模型路径（越界资产根目录）: {entry['entry']}")
        if not gltf_path.exists():
            raise FileNotFoundError(f"缺少已归档 CC0 模型: {gltf_path}")

        before = set(bpy.data.objects)
        imported: list[bpy.types.Object] = []
        committed = False
        try:
            bpy.ops.import_scene.gltf(filepath=str(gltf_path), import_pack_images=True)
            imported = [o for o in (set(bpy.data.objects) - before)]
            meshes = [o for o in imported if o.type == "MESH"]
            if not meshes:
                raise RuntimeError(f"模型 {asset_id} 未包含任何 Mesh")

            bpy.context.view_layer.update()

            # 计算整个导入组的真实世界包围盒，使底部中心落在局部原点 (0,0,0)
            all_pts: list[Vector] = []
            for obj in meshes:
                mw = obj.matrix_world.copy()
                for corner in obj.bound_box:
                    all_pts.append(mw @ Vector(corner))

            min_v = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
            max_v = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
            size = max_v - min_v
            bottom_center = Vector(((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z))

            norm_scale = 1.0
            if target_height and size.z > 1e-4:
                norm_scale = target_height / size.z
            elif target_max_dim and max(size.x, size.y, size.z) > 1e-4:
                norm_scale = target_max_dim / max(size.x, size.y, size.z)

            norm_mat = Matrix.Diagonal((norm_scale, norm_scale, norm_scale, 1.0)) @ Matrix.Translation(-bottom_center)

            # 独立拷贝并校色材质，确保别名变体互不污染（例如绿树 vs 粉桃树）
            mat_cache: dict[bpy.types.Material, bpy.types.Material] = {}
            entries: list[tuple[bpy.types.Object, Matrix]] = []
            for idx, obj in enumerate(meshes):
                local_m = norm_mat @ obj.matrix_world.copy()
                # 脱离原父级，独立挂进模板集合
                obj.parent = None
                obj.matrix_world = local_m
                obj.name = f"TPL_{key}_{idx}"
                for c in list(obj.users_collection):
                    c.objects.unlink(obj)
                self.lib_col.objects.link(obj)

                if override_mat is not None:
                    obj.data = obj.data.copy()
                    obj.data.materials.clear()
                    obj.data.materials.append(override_mat)
                elif len(obj.data.materials) > 0:
                    obj.data = obj.data.copy()
                    for si, m in enumerate(list(obj.data.materials)):
                        if m is None:
                            continue
                        if m not in mat_cache:
                            mc = m.copy()
                            mc.name = f"{key}_{m.name}"
                            tint_material_hsv(mc, hue=hue, sat=sat, val=val, tint_rgb=tint_rgb, tint_fac=tint_fac)
                            mat_cache[m] = mc
                        obj.data.materials[si] = mat_cache[m]

                entries.append((obj, local_m))

            # 清理多余 Empty 父节点
            for obj in imported:
                if obj.type != "MESH" and obj.name in bpy.data.objects:
                    bpy.data.objects.remove(obj, do_unlink=True)

            self._templates[key] = entries
            committed = True
            return key
        finally:
            if not committed:
                for obj in list(set(bpy.data.objects) - before):
                    if obj.name in bpy.data.objects:
                        bpy.data.objects.remove(obj, do_unlink=True)

    def load_hunyuan_glb(
        self,
        hunyuan_id: str,
        alias: str | None = None,
        *,
        hue: float = 0.5,
        sat: float = 0.80,
        val: float = 0.78,
        tint_rgb: tuple[float, float, float] | None = None,
        tint_fac: float = 0.0,
        target_height: float | None = None,
        target_max_dim: float | None = None,
        decimate_ratio: float = 0.045,
        override_mat: bpy.types.Material | None = None,
    ) -> str | None:
        """加载已归档的混元 3D 精模（支持预减面 LOD 优先与自动减面），底部中心归零并古风校色。

        若本机资产盘尚未同步该原包，安全返回 None 供调用方回退，不阻断离线单测。
        """
        key = alias or f"hy_{hunyuan_id}"
        if key in self._templates:
            return key

        # 优先使用已减面验证的 LOD 产物（如 prop-silk-lantern-lod-v3.glb），其次读取源盘 model.glb
        if not hunyuan_id or "/" in hunyuan_id or "\\" in hunyuan_id or ".." in hunyuan_id:
            raise ValueError(f"非法混元资产 ID: {hunyuan_id}")
        props_root = get_hunyuan_props_root().resolve()
        src_root = get_hunyuan_source_root().resolve()
        raw_candidates: list[tuple[Path, Path]] = []
        if hunyuan_id == "prop-silk-lantern-v1":
            raw_candidates.append((props_root, (props_root / "prop-silk-lantern-lod-v3.glb").resolve()))
        raw_candidates.append((props_root, (props_root / f"{hunyuan_id}-lod.glb").resolve()))
        raw_candidates.append((src_root, (src_root / hunyuan_id / "model.glb").resolve()))

        glb_path = next(
            (p for base, p in raw_candidates if p.is_relative_to(base) and p.exists()),
            None,
        )
        if glb_path is None:
            return None

        before = set(bpy.data.objects)
        committed = False
        try:
            bpy.ops.import_scene.gltf(filepath=str(glb_path), import_pack_images=True)
            imported = [o for o in (set(bpy.data.objects) - before)]
            meshes = [o for o in imported if o.type == "MESH"]
            if not meshes:
                return None

            bpy.context.view_layer.update()
            all_pts: list[Vector] = []
            for obj in meshes:
                mw = obj.matrix_world.copy()
                for corner in obj.bound_box:
                    all_pts.append(mw @ Vector(corner))

            min_v = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
            max_v = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
            size = max_v - min_v
            bottom_center = Vector(((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z))

            norm_scale = 1.0
            if target_height and size.z > 1e-4:
                norm_scale = target_height / size.z
            elif target_max_dim and max(size.x, size.y, size.z) > 1e-4:
                norm_scale = target_max_dim / max(size.x, size.y, size.z)

            norm_mat = Matrix.Diagonal((norm_scale, norm_scale, norm_scale, 1.0)) @ Matrix.Translation(-bottom_center)

            mat_cache: dict[bpy.types.Material, bpy.types.Material] = {}
            entries: list[tuple[bpy.types.Object, Matrix]] = []
            for idx, obj in enumerate(meshes):
                local_m = norm_mat @ obj.matrix_world.copy()
                obj.parent = None
                obj.matrix_world = local_m
                obj.name = f"TPL_{key}_{idx}"
                for c in list(obj.users_collection):
                    c.objects.unlink(obj)
                self.lib_col.objects.link(obj)

                # 对超 12 万面的 2M 面原包做轻量实化减面，确保实例化共享轻量化网格、OptiX 合烘极速且 57.6 px/m 细节零损
                poly_count = len(obj.data.polygons)
                if poly_count > 120000 and 0.01 <= decimate_ratio < 0.99:
                    dec = obj.modifiers.new(name="HunyuanOptiXDecimate", type="DECIMATE")
                    dec.ratio = decimate_ratio
                    deps = bpy.context.evaluated_depsgraph_get()
                    eval_obj = obj.evaluated_get(deps)
                    decimated_mesh = bpy.data.meshes.new_from_object(eval_obj)
                    decimated_mesh.name = f"TPLMesh_{key}_{idx}"
                    obj.modifiers.clear()
                    obj.data = decimated_mesh
                else:
                    obj.data = obj.data.copy()

                if override_mat is not None:
                    obj.data.materials.clear()
                    obj.data.materials.append(override_mat)
                elif len(obj.data.materials) > 0:
                    for si, m in enumerate(list(obj.data.materials)):
                        if m is None:
                            continue
                        if m not in mat_cache:
                            mc = m.copy()
                            mc.name = f"{key}_{m.name}"
                            tint_material_hsv(mc, hue=hue, sat=sat, val=val, tint_rgb=tint_rgb, tint_fac=tint_fac)
                            mat_cache[m] = mc
                        obj.data.materials[si] = mat_cache[m]

                entries.append((obj, local_m))

            for obj in imported:
                if obj.type != "MESH" and obj.name in bpy.data.objects:
                    bpy.data.objects.remove(obj, do_unlink=True)

            self._templates[key] = entries
            committed = True
            return key
        finally:
            if not committed:
                for obj in list(set(bpy.data.objects) - before):
                    if obj.name in bpy.data.objects:
                        bpy.data.objects.remove(obj, do_unlink=True)

    def spawn(
        self,
        key: str,
        col: bpy.types.Collection,
        location: tuple[float, float, float],
        rot_z: float = 0.0,
        scale: float | tuple[float, float, float] = 1.0,
        tilt: tuple[float, float] = (0.0, 0.0),
    ) -> list[bpy.types.Object]:
        """零显存实例化模板到目标集合。"""
        if isinstance(scale, (int, float)):
            sx = sy = sz = float(scale)
        else:
            sx, sy, sz = scale
        world_m = (
            Matrix.Translation(location)
            @ Euler((tilt[0], tilt[1], rot_z), "XYZ").to_matrix().to_4x4()
            @ Matrix.Diagonal((sx, sy, sz, 1.0))
        )
        spawned: list[bpy.types.Object] = []
        for tpl_obj, rel_m in self._templates[key]:
            inst = bpy.data.objects.new(f"{key}_inst", tpl_obj.data)
            inst.matrix_world = world_m @ rel_m
            col.objects.link(inst)
            spawned.append(inst)
        return spawned
