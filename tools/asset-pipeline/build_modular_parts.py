"""Legendary Online 模块化角色服装、头饰与武器批量生产脚本（Blender 4.5 后台执行）。

职责：
1. 加载由 mpfb_base.py 产出的统一拓扑 MPFB2 53 骨源工程（默认 ../legendaryGame-assets/work/mpfb-male_01/source.blend）；
2. 读取 character-contract.json 与 equipment-catalog.json，按统一槽位批量生成：
   - 蒙皮服装部件（robe / pants / boots / cape）：基于真实 MPFB2 素体表面按解剖区域裁切+轮廓塑形+DATA_TRANSFER 传递 53 骨权重（限幅 ≤4 + 归一化 + 零未绑定顶点校验），导出为可与素体共享同一 THREE.Skeleton 的独立 GLB；
   - 刚性挂件部件（hair / hat / weapon / sheath）：按标准米制局部原点与挂点轴构建，导出独立 GLB；
3. 将瘦身后的基础素体 body_male_01.glb 与全部独立部件发布到目标目录（默认 game-web-client/visual-a01/modular-male-01/），
   并对全部角色 JSON 配方执行组合预算（≤ 1.8 MB / ≤ 32,000 面）与 SHA-256 清单输出。

用法：
  blender -b --python-exit-code 1 --python tools/asset-pipeline/build_modular_parts.py -- \
    --base-dir ../legendaryGame-assets/work/mpfb-male_01 \
    --publish-dir game-web-client/visual-a01/modular-male-01
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
from pathlib import Path
from typing import Any

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from character_contract import (  # noqa: E402
    load_all_role_recipes,
    load_character_contract,
    load_equipment_catalog,
    sha256_file,
    validate_catalog,
    validate_role_recipe,
)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="批量构建并导出模块化角色服装与挂件 GLB")
    parser.add_argument(
        "--base-dir",
        default=str((SCRIPT_DIR.parents[2] / "legendaryGame-assets" / "work" / "mpfb-male_01").resolve()),
        help="mpfb_base.py 产出目录（需含 source.blend 与 game.glb）",
    )
    parser.add_argument(
        "--publish-dir",
        default=str((SCRIPT_DIR.parents[1] / "game-web-client" / "visual-a01" / "modular-male-01").resolve()),
        help="模块化部件发布目录",
    )
    return parser.parse_args(argv)


def hex_to_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    # sRGB -> linear
    def lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (lin(r), lin(g), lin(b), 1.0)


def make_pbr_material(name: str, hex_color: str, roughness: float = 0.72, metallic: float = 0.0) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = hex_to_rgba(hex_color)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def count_mesh_triangles(obj: bpy.types.Object) -> int:
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(deps)
    me = eval_obj.to_mesh()
    me.calc_loop_triangles()
    tris = len(me.loop_triangles)
    eval_obj.to_mesh_clear()
    return tris


def transfer_and_verify_weights(
    part_obj: bpy.types.Object,
    base_body: bpy.types.Object,
    rig: bpy.types.Object,
) -> tuple[int, int]:
    """从统一 MPFB2 素体向独立服装网格传递 53 骨蒙皮权重并强制校验 0 未绑顶点与影响数 ≤ 4。"""
    part_obj.vertex_groups.clear()
    for vg in base_body.vertex_groups:
        part_obj.vertex_groups.new(name=vg.name)

    dt_mod = part_obj.modifiers.new(name="WeightTransfer", type="DATA_TRANSFER")
    dt_mod.object = base_body
    dt_mod.use_vert_data = True
    dt_mod.data_types_verts = {"VGROUP_WEIGHTS"}
    dt_mod.vert_mapping = "POLYINTERP_NEAREST"

    bpy.ops.object.select_all(action="DESELECT")
    part_obj.select_set(True)
    bpy.context.view_layer.objects.active = part_obj
    bpy.ops.object.modifier_apply(modifier=dt_mod.name)

    # 兜底：任何残留零权重顶点按最近素体顶点补齐权重
    base_verts = [(base_body.matrix_world @ v.co, v) for v in base_body.data.vertices]
    for v in part_obj.data.vertices:
        nz = [g for g in v.groups if g.weight > 1e-6]
        if nz:
            continue
        wv = part_obj.matrix_world @ v.co
        nearest_v = min(base_verts, key=lambda item: (item[0] - wv).length_squared)[1]
        for g in nearest_v.groups:
            if g.weight > 1e-6:
                gname = base_body.vertex_groups[g.group].name
                part_obj.vertex_groups[gname].add([v.index], g.weight, "REPLACE")

    # 绑定骨架修改器后再限幅归一化，确保 BONE_DEFORM / ALL 均可稳定执行
    arm_mod = part_obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = rig
    part_obj.parent = rig

    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    max_inf = 0
    unweighted = 0
    for v in part_obj.data.vertices:
        nz = [g for g in v.groups if g.weight > 1e-6]
        max_inf = max(max_inf, len(nz))
        if not nz:
            unweighted += 1
    if max_inf > 4 or unweighted > 0:
        raise RuntimeError(f"部件 {part_obj.name} 权重不合契约: max_inf={max_inf}, unweighted={unweighted}")
    return max_inf, unweighted


def extract_body_shell(
    name: str,
    base_body: bpy.types.Object,
    face_predicate,
    offset_m: float = 0.012,
    thickness_m: float = 0.004,
    flare_z: tuple[float, float] | None = None,
    flare_amount: float = 0.0,
    decimate_ratio: float = 0.55,
    sash_z: tuple[float, float] | None = None,
    collar_z: float | None = None,
    materials: list[bpy.types.Material] | None = None,
) -> bpy.types.Object:
    """从 MPFB2 素体表面按解剖区域提取可穿戴服装壳，并塑造外扩、下摆与多染色区。"""
    src_mesh = base_body.data
    bm = bmesh.new()
    bm.from_mesh(src_mesh)
    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()

    remove_faces = []
    for f in bm.faces:
        c = base_body.matrix_world @ f.calc_center_median()
        if not face_predicate(c):
            remove_faces.append(f)
    if remove_faces:
        bmesh.ops.delete(bm, geom=remove_faces, context="FACES")

    # 清理孤立顶点
    loose_verts = [v for v in bm.verts if not v.link_faces]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")

    bm.normal_update()
    for v in bm.verts:
        co = v.co.copy()
        n = v.normal.normalized() if v.normal.length > 1e-6 else Vector((0.0, -1.0, 0.0))
        extra = offset_m
        if flare_z is not None and flare_amount > 0.0:
            z_lo, z_hi = flare_z
            if z_lo <= co.z <= z_hi:
                t = max(0.0, min(1.0, (z_hi - co.z) / max(1e-4, z_hi - z_lo)))
                horiz = Vector((co.x, co.y, 0.0))
                if horiz.length > 1e-4:
                    co += horiz.normalized() * (flare_amount * (t ** 1.35))
        co += n * extra
        v.co = co

    # 按高度分配染色材质槽（0=主色, 1=副色/领缘, 2=腰封/镶边；腰封限定在躯干宽度内不染到袖口）
    if materials and len(materials) >= 2:
        for f in bm.faces:
            c = f.calc_center_median()
            if sash_z is not None and len(materials) >= 3 and sash_z[0] <= c.z <= sash_z[1] and abs(c.x) <= 0.23:
                f.material_index = 2
            elif collar_z is not None and c.z >= collar_z and abs(c.x) <= 0.24:
                f.material_index = 1
            else:
                f.material_index = 0

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()

    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    if materials:
        for mat in materials:
            obj.data.materials.append(mat)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    if decimate_ratio < 0.99:
        dec = obj.modifiers.new(name="Decimate", type="DECIMATE")
        dec.ratio = decimate_ratio
        bpy.ops.object.modifier_apply(modifier=dec.name)

    if thickness_m > 0.0:
        sol = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
        sol.thickness = thickness_m
        sol.offset = 1.0
        bpy.ops.object.modifier_apply(modifier=sol.name)

    bpy.ops.object.shade_smooth()
    return obj


def build_cape_mesh(name: str, materials: list[bpy.types.Material]) -> bpy.types.Object:
    """构建贴合双肩、自然下垂至小腿后的江湖披风网格。"""
    bm = bmesh.new()
    rows = 12
    cols = 10
    grid: list[list[bmesh.types.BMVert]] = []
    for r in range(rows):
        t = r / (rows - 1)  # 0=肩领, 1=下摆
        z = 1.44 - t * 1.10
        half_w = 0.20 + t * 0.22
        y_back = 0.105 + t * 0.14 + math.sin(t * math.pi) * 0.03
        row_verts: list[bmesh.types.BMVert] = []
        for c in range(cols):
            u = (c / (cols - 1)) * 2.0 - 1.0  # -1..1
            x = u * half_w
            curve_y = y_back - (1.0 - u * u) * (0.045 - t * 0.015) + math.cos(u * math.pi * 2.0) * 0.008 * t
            row_verts.append(bm.verts.new((x, curve_y, z)))
        grid.append(row_verts)

    for r in range(rows - 1):
        for c in range(cols - 1):
            f = bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
            f.material_index = 1 if (r == 0 or r == rows - 2 or c == 0 or c == cols - 2) else 0

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()

    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    for m in materials:
        obj.data.materials.append(m)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    sol = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol.thickness = 0.005
    bpy.ops.object.modifier_apply(modifier=sol.name)
    bpy.ops.object.shade_smooth()
    return obj


def build_skinned_garment(part_id: str, meta: dict[str, Any], base_body: bpy.types.Object) -> bpy.types.Object:
    dye = meta.get("dyeDefaults") or {}
    m_primary = make_pbr_material("Mat_Primary", dye.get("primary", "#3c4a56"), roughness=0.76)
    m_secondary = make_pbr_material("Mat_Secondary", dye.get("secondary", "#d2d9de"), roughness=0.72)
    m_trim = make_pbr_material("Mat_Trim", dye.get("trim", "#a88b55"), roughness=0.52, metallic=0.25)

    if part_id == "robe_qingshan_long":
        return extract_body_shell(
            part_id,
            base_body,
            face_predicate=lambda c: 0.42 <= c.z <= 1.49 and abs(c.x) <= 0.42,
            offset_m=0.015,
            thickness_m=0.004,
            flare_z=(0.42, 0.96),
            flare_amount=0.065,
            decimate_ratio=0.22,
            sash_z=(0.97, 1.07),
            collar_z=1.37,
            materials=[m_primary, m_secondary, m_trim],
        )
    if part_id == "robe_guard_armor":
        m_primary = make_pbr_material("Mat_Primary", dye.get("primary", "#384652"), roughness=0.45, metallic=0.55)
        return extract_body_shell(
            part_id,
            base_body,
            face_predicate=lambda c: 0.58 <= c.z <= 1.50 and abs(c.x) <= 0.36,
            offset_m=0.020,
            thickness_m=0.007,
            flare_z=(0.58, 0.94),
            flare_amount=0.045,
            decimate_ratio=0.26,
            sash_z=(0.95, 1.06),
            collar_z=1.36,
            materials=[m_primary, m_secondary, m_trim],
        )
    if part_id == "robe_villager_tunic":
        return extract_body_shell(
            part_id,
            base_body,
            face_predicate=lambda c: 0.72 <= c.z <= 1.48 and abs(c.x) <= 0.40,
            offset_m=0.013,
            thickness_m=0.004,
            flare_z=(0.72, 0.96),
            flare_amount=0.025,
            decimate_ratio=0.24,
            sash_z=(0.96, 1.03),
            collar_z=1.38,
            materials=[m_primary, m_secondary, m_trim],
        )
    if part_id == "robe_keeper_gown":
        return extract_body_shell(
            part_id,
            base_body,
            face_predicate=lambda c: 0.36 <= c.z <= 1.49 and abs(c.x) <= 0.43,
            offset_m=0.018,
            thickness_m=0.004,
            flare_z=(0.36, 0.98),
            flare_amount=0.055,
            decimate_ratio=0.22,
            sash_z=(0.98, 1.08),
            collar_z=1.38,
            materials=[m_primary, m_secondary, m_trim],
        )
    if part_id == "robe_bandit_vest":
        return extract_body_shell(
            part_id,
            base_body,
            face_predicate=lambda c: 0.74 <= c.z <= 1.49 and abs(c.x) <= 0.28,
            offset_m=0.018,
            thickness_m=0.006,
            flare_z=(0.74, 0.95),
            flare_amount=0.02,
            decimate_ratio=0.28,
            sash_z=(0.95, 1.05),
            collar_z=1.36,
            materials=[m_primary, m_secondary, m_trim],
        )
    if part_id == "pants_cloth_wide":
        return extract_body_shell(
            part_id,
            base_body,
            face_predicate=lambda c: 0.14 <= c.z <= 1.01 and abs(c.x) <= 0.30,
            offset_m=0.010,
            thickness_m=0.003,
            decimate_ratio=0.28,
            materials=[m_primary],
        )
    if part_id == "boots_leather_tall":
        m_primary = make_pbr_material("Mat_Primary", dye.get("primary", "#26211e"), roughness=0.48, metallic=0.08)
        return extract_body_shell(
            part_id,
            base_body,
            face_predicate=lambda c: 0.0 <= c.z <= 0.34,
            offset_m=0.009,
            thickness_m=0.004,
            decimate_ratio=0.24,
            collar_z=0.29,
            materials=[m_primary, m_trim],
        )
    if part_id == "boots_cloth_shoes":
        return extract_body_shell(
            part_id,
            base_body,
            face_predicate=lambda c: 0.0 <= c.z <= 0.13,
            offset_m=0.007,
            thickness_m=0.003,
            decimate_ratio=0.24,
            collar_z=0.09,
            materials=[m_primary, m_trim],
        )
    if part_id == "cape_jianghu_cloak":
        return build_cape_mesh(part_id, [m_primary, m_trim])
    raise ValueError(f"未实现的蒙皮服装部件: {part_id}")


def build_socket_attachment(part_id: str, meta: dict[str, Any]) -> bpy.types.Object:
    """在局部原点构建刚性挂件（头发/头盔/斗笠/刀剑/剑鞘），严格对齐对应 Socket 局部坐标。"""
    dye = meta.get("dyeDefaults") or {}
    m_primary = make_pbr_material("Mat_Primary", dye.get("primary", "#333333"), roughness=0.65)
    m_accent = make_pbr_material("Mat_Accent", dye.get("accent", "#9c7e47"), roughness=0.38, metallic=0.55)

    bm = bmesh.new()

    def add_mesh_primitive(fn, mat_idx: int = 0, matrix: Matrix | None = None, **kwargs):
        before = set(bm.faces)
        fn(bm, **kwargs)
        new_faces = [f for f in bm.faces if f not in before]
        new_verts = list({v for f in new_faces for v in f.verts})
        if matrix is not None:
            bmesh.ops.transform(bm, matrix=matrix, verts=new_verts)
        for f in new_faces:
            f.material_index = mat_idx

    if part_id == "hair_topknot_bun":
        # 贴合头颅的发冠罩 + 顶部高束发髻 + 横向玉簪
        add_mesh_primitive(
            bmesh.ops.create_uvsphere,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.015, 0.02)) @ Matrix.Diagonal((0.098, 0.112, 0.105, 1.0)),
            u_segments=16,
            v_segments=10,
            radius=1.0,
        )
        add_mesh_primitive(
            bmesh.ops.create_uvsphere,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.025, 0.135)) @ Matrix.Diagonal((0.040, 0.044, 0.048, 1.0)),
            u_segments=14,
            v_segments=8,
            radius=1.0,
        )
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.025, 0.138)) @ Euler((0.0, math.radians(90), 0.0)).to_matrix().to_4x4(),
            cap_ends=True,
            segments=10,
            radius1=0.005,
            radius2=0.004,
            depth=0.145,
        )
    elif part_id == "hair_short_tied":
        add_mesh_primitive(
            bmesh.ops.create_uvsphere,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.012, 0.018)) @ Matrix.Diagonal((0.096, 0.110, 0.102, 1.0)),
            u_segments=14,
            v_segments=10,
            radius=1.0,
        )
        add_mesh_primitive(
            bmesh.ops.create_uvsphere,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.088, 0.05)) @ Matrix.Diagonal((0.028, 0.032, 0.028, 1.0)),
            u_segments=10,
            v_segments=8,
            radius=1.0,
        )
    elif part_id == "hat_bamboo_douli":
        # 宽檐竹编斗笠（明代武侠比例：直径 ~52cm，微弧宽檐 + 顶结 + 内圈）
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.0, 0.145)),
            cap_ends=True,
            segments=28,
            radius1=0.27,
            radius2=0.022,
            depth=0.14,
        )
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.0, 0.072)),
            cap_ends=True,
            segments=20,
            radius1=0.108,
            radius2=0.102,
            depth=0.045,
        )
        add_mesh_primitive(
            bmesh.ops.create_uvsphere,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.0, 0.218)),
            u_segments=10,
            v_segments=6,
            radius=0.024,
        )
    elif part_id == "hat_guard_helm":
        m_primary = make_pbr_material("Mat_Primary", dye.get("primary", "#4a5159"), roughness=0.35, metallic=0.72)
        # 明式官军铁笠盔 + 红缨顶珠 + 护颈
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.0, 0.125)),
            cap_ends=True,
            segments=24,
            radius1=0.185,
            radius2=0.035,
            depth=0.125,
        )
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.015, 0.03)),
            cap_ends=True,
            segments=20,
            radius1=0.115,
            radius2=0.105,
            depth=0.095,
        )
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.0, 0.215)),
            cap_ends=True,
            segments=12,
            radius1=0.026,
            radius2=0.005,
            depth=0.075,
        )
    elif part_id == "hat_cloth_cap":
        # 员外/掌柜方巾青布帽
        add_mesh_primitive(
            bmesh.ops.create_cube,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.0, 0.115)) @ Matrix.Diagonal((0.185, 0.205, 0.125, 1.0)),
            size=1.0,
        )
        add_mesh_primitive(
            bmesh.ops.create_cube,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, -0.102, 0.092)) @ Matrix.Diagonal((0.042, 0.012, 0.038, 1.0)),
            size=1.0,
        )
    elif part_id == "weapon_straight_sword":
        m_primary = make_pbr_material("Mat_Primary", dye.get("primary", "#b8c4cc"), roughness=0.22, metallic=0.88)
        # 握柄中心在 (0,0,0)，剑锋沿 +Z 延伸 0.78m（与 Socket_RightHandGrip 对齐）
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.0, -0.02)),
            cap_ends=True,
            segments=10,
            radius1=0.014,
            radius2=0.013,
            depth=0.17,
        )
        add_mesh_primitive(
            bmesh.ops.create_uvsphere,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.0, -0.112)),
            u_segments=10,
            v_segments=6,
            radius=0.021,
        )
        add_mesh_primitive(
            bmesh.ops.create_cube,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.0, 0.072)) @ Matrix.Diagonal((0.115, 0.026, 0.020, 1.0)),
            size=1.0,
        )
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.0, 0.445)) @ Matrix.Diagonal((1.0, 0.24, 1.0, 1.0)),
            cap_ends=True,
            segments=4,
            radius1=0.024,
            radius2=0.002,
            depth=0.73,
        )
    elif part_id in ("weapon_guard_saber", "weapon_bandit_blade"):
        m_primary = make_pbr_material("Mat_Primary", dye.get("primary", "#a4adb3"), roughness=0.26, metallic=0.85)
        broad = 1.45 if part_id == "weapon_bandit_blade" else 1.0
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.0, -0.02)),
            cap_ends=True,
            segments=10,
            radius1=0.016,
            radius2=0.015,
            depth=0.18,
        )
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=1,
            matrix=Matrix.Translation((0.0, 0.0, 0.075)),
            cap_ends=True,
            segments=16,
            radius1=0.044 * broad,
            radius2=0.042 * broad,
            depth=0.014,
        )
        add_mesh_primitive(
            bmesh.ops.create_cube,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.010, 0.42)) @ Matrix.Diagonal((0.012, 0.046 * broad, 0.68, 1.0)),
            size=1.0,
        )
    elif part_id in ("sheath_straight_sword", "sheath_saber"):
        width = 0.042 if part_id == "sheath_saber" else 0.032
        add_mesh_primitive(
            bmesh.ops.create_cone,
            mat_idx=0,
            matrix=Matrix.Translation((0.0, 0.0, -0.36)) @ Matrix.Diagonal((0.45, 1.0, 1.0, 1.0)),
            cap_ends=True,
            segments=12,
            radius1=width * 0.55,
            radius2=width * 0.72,
            depth=0.76,
        )
        # 鞘口与鞘尾铜箍
        for z_pos, r_scale in ((0.01, 0.78), (-0.73, 0.60)):
            add_mesh_primitive(
                bmesh.ops.create_cone,
                mat_idx=1,
                matrix=Matrix.Translation((0.0, 0.0, z_pos)) @ Matrix.Diagonal((0.48, 1.0, 1.0, 1.0)),
                cap_ends=True,
                segments=12,
                radius1=width * r_scale,
                radius2=width * r_scale,
                depth=0.045,
            )
    else:
        raise ValueError(f"未实现的刚性挂件: {part_id}")

    me = bpy.data.meshes.new(part_id)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(part_id, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(m_primary)
    obj.data.materials.append(m_accent)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth()
    return obj


def export_glb(objs: list[bpy.types.Object], out_path: Path, with_skins: bool) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_skins=with_skins,
        export_all_influences=False,
    )


def main() -> None:
    args = parse_args()
    base_dir = Path(args.base_dir).resolve()
    pub_dir = Path(args.publish_dir).resolve()
    source_blend = base_dir / "source.blend"
    base_game_glb = base_dir / "game.glb"
    base_manifest_path = base_dir / "manifest.json"
    if not source_blend.exists() or not base_game_glb.exists():
        raise FileNotFoundError(
            f"缺少基础素体产物，请先运行 node tools/asset-pipeline/cli.mjs base-body --preset male_01 --save-blend ({base_dir})"
        )

    contract = load_character_contract()
    catalog = load_equipment_catalog()
    cat_errors = validate_catalog(catalog, contract)
    if cat_errors:
        raise RuntimeError(f"部件目录契约校验失败: {cat_errors}")
    roles = load_all_role_recipes()

    pub_dir.mkdir(parents=True, exist_ok=True)
    (pub_dir / "parts").mkdir(parents=True, exist_ok=True)

    # 1. 复制已校验的基础素体 game.glb
    body_dst = pub_dir / "body_male_01.glb"
    shutil.copy2(base_game_glb, body_dst)
    base_manifest = json.loads(base_manifest_path.read_text(encoding="utf-8"))

    part_manifest: dict[str, Any] = {
        "body_male_01": {
            "id": "body_male_01",
            "slot": "body",
            "kind": "base",
            "file": "body_male_01.glb",
            "bytes": body_dst.stat().st_size,
            "triangles": int(base_manifest["game"]["triangles"]),
            "sha256": sha256_file(body_dst),
        }
    }

    # 2. 打开 MPFB2 源工程，批量生成蒙皮服装与刚性挂件
    bpy.ops.wm.open_mainfile(filepath=str(source_blend))
    rig = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
    base_body = next((o for o in bpy.context.scene.objects if o.type == "MESH"), None)
    if rig is None or base_body is None:
        raise RuntimeError("source.blend 中缺少素体或骨架")

    for part_id, meta in catalog["parts"].items():
        if meta["kind"] == "base":
            continue
        out_glb = pub_dir / meta["file"]
        if meta["kind"] == "skinned":
            garment = build_skinned_garment(part_id, meta, base_body)
            max_inf, unweighted = transfer_and_verify_weights(garment, base_body, rig)
            tris = count_mesh_triangles(garment)
            export_glb([rig, garment], out_glb, with_skins=True)
            bpy.data.objects.remove(garment, do_unlink=True)
            part_manifest[part_id] = {
                "id": part_id,
                "slot": meta["slot"],
                "kind": "skinned",
                "file": meta["file"],
                "bytes": out_glb.stat().st_size,
                "triangles": tris,
                "maxSkinInfluences": max_inf,
                "unweightedVertices": unweighted,
                "sha256": sha256_file(out_glb),
            }
        elif meta["kind"] == "socket":
            attach = build_socket_attachment(part_id, meta)
            tris = count_mesh_triangles(attach)
            export_glb([attach], out_glb, with_skins=False)
            bpy.data.objects.remove(attach, do_unlink=True)
            part_manifest[part_id] = {
                "id": part_id,
                "slot": meta["slot"],
                "kind": "socket",
                "socket": meta["socket"],
                "file": meta["file"],
                "bytes": out_glb.stat().st_size,
                "triangles": tris,
                "sha256": sha256_file(out_glb),
            }
        print(
            f"[modular] Built {part_id} ({meta['kind']}) -> {meta['file']} "
            f"({part_manifest[part_id]['bytes']} bytes, {part_manifest[part_id]['triangles']} tris)"
        )

    manifest_obj: dict[str, Any] = {
        "schema": "legendary.modular.manifest.v1",
        "contractSchema": contract["schema"],
        "bodyPreset": "male_01",
        "rigPreset": "game_engine",
        "boneCount": int(base_manifest["roundtrip"]["bone_count"]),
        "sockets": base_manifest["roundtrip"]["sockets"],
        "parts": part_manifest,
        "roles": {},
    }

    # 3. 逐套校验全部角色配方的兼容性与组合资源预算
    for role in roles:
        check = validate_role_recipe(role, catalog, contract, manifest=manifest_obj)
        if not check["ok"]:
            raise RuntimeError(f"角色配方 {role['id']} 组合校验失败: {check['errors']}")
        manifest_obj["roles"][role["id"]] = {
            "name": role["name"],
            "archetype": role["archetype"],
            "weaponFamily": role["weaponFamily"],
            "occludedSlots": check["occludedSlots"],
            "budget": check["budget"],
        }

    manifest_path = pub_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest_obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[modular] All {len(part_manifest)} parts & {len(roles)} roles exported and verified -> {manifest_path}")


if __name__ == "__main__":
    main()
