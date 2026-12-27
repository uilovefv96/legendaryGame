"""Legendary Online MPFB2 统一拓扑男女基础素体生产与空场景回导验真脚本（Blender 4.5 后台执行）。

职责：
1. 调用本地已启用的 MPFB2 扩展（CC0 1.0 资产许可）按预设生成统一拓扑的写实男性（male_01）或女性（female_01）基础素体；
2. 挂载标准骨骼（默认 game_engine 53 骨）并写入标准命名挂点空物体，供后续换装与武器装配复用；
3. 自动烘焙形态键并应用 MASK 修改器剥离 MakeHuman 内部辅助壳，执行单顶点权重 ≤ 4 限幅与归一化；
4. 按目标米制身高（默认 male_01=1.75m、female_01=1.66m）精确标定尺度并令脚底踩地 Z=0；
5. 导出 base_raw.glb 并在空白 Blender 场景执行回导验真（Roundtrip），校验身高误差 ≤ 1%、最大影响数 ≤ 4 与零未绑定顶点。

用法（推荐通过 node tools/asset-pipeline/cli.mjs base-body 调用）：
  blender -b --python-exit-code 1 --python tools/asset-pipeline/mpfb_base.py -- \
    --preset male_01 --height-m 1.75 --rig game_engine --out-dir ../legendaryGame-assets/work/mpfb-male_01 --save-blend
"""
from __future__ import annotations

import argparse
import hashlib
import importlib
import json
import sys
from pathlib import Path

import bmesh
import bpy

PRESETS: dict[str, dict] = {
    "male_01": {
        "label": "江湖成年男性基础素体 Male_01",
        "default_height_m": 1.75,
        "macro": {
            "gender": 1.0,
            "age": 0.50,
            "muscle": 0.55,
            "weight": 0.45,
            "height": 0.55,
            "proportions": 0.50,
            "race": {"asian": 0.85, "caucasian": 0.15, "african": 0.0},
        },
    },
    "female_01": {
        "label": "江湖成年女性基础素体 Female_01",
        "default_height_m": 1.66,
        "macro": {
            "gender": 0.0,
            "age": 0.45,
            "muscle": 0.35,
            "weight": 0.40,
            "height": 0.48,
            "proportions": 0.50,
            "race": {"asian": 0.85, "caucasian": 0.15, "african": 0.0},
        },
    },
}

# 标准挂点与对应 game_engine 骨骼映射（若目标骨架无对应骨名则自动跳过）
STANDARD_SOCKETS: list[tuple[str, tuple[str, ...], tuple[float, float, float]]] = [
    ("Socket_RightHandGrip", ("hand_r", "RightHand", "mixamorig:RightHand"), (0.0, 0.08, 0.0)),
    ("Socket_LeftHandGrip", ("hand_l", "LeftHand", "mixamorig:LeftHand"), (0.0, 0.08, 0.0)),
    ("Socket_LeftWaistScabbard", ("pelvis", "Hips", "mixamorig:Hips"), (-0.18, 0.0, -0.02)),
    ("Socket_BackWeapon", ("spine_03", "Spine2", "mixamorig:Spine2"), (0.0, 0.0, 0.14)),
    ("Socket_HeadGear", ("head", "Head", "mixamorig:Head"), (0.0, 0.06, 0.0)),
]


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="MPFB2 统一拓扑基础素体生成与回导验真")
    parser.add_argument("--preset", choices=sorted(PRESETS.keys()), default="male_01")
    parser.add_argument("--height-m", type=float, default=None, help="目标身高（米），默认按预设取值")
    parser.add_argument("--rig", choices=("game_engine", "mixamo", "default"), default="game_engine")
    parser.add_argument("--out-dir", required=True, help="工作输出目录（建议位于 ../legendaryGame-assets/work/）")
    parser.add_argument("--save-blend", action="store_true", help="同时保存可编辑母版 source.blend")
    return parser.parse_args(argv)


def import_mpfb() -> tuple[str, object]:
    for mod_name in ("bl_ext.user_default.mpfb", "bl_ext.blender_org.mpfb", "mpfb"):
        try:
            return mod_name, importlib.import_module(mod_name)
        except Exception:
            pass
    for addon in ("bl_ext.user_default.mpfb", "bl_ext.blender_org.mpfb", "mpfb"):
        try:
            bpy.ops.preferences.addon_enable(module=addon)
            return addon, importlib.import_module(addon)
        except Exception:
            pass
    raise RuntimeError("未检测到已安装的 MPFB2 扩展，请先在 Blender 4.5 安装并启用 mpfb")


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def measure_mesh_z_bounds(mesh_obj: bpy.types.Object) -> tuple[float, float]:
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = mesh_obj.evaluated_get(depsgraph)
    me = eval_obj.to_mesh()
    min_z = float("inf")
    max_z = float("-inf")
    for v in me.vertices:
        wz = (eval_obj.matrix_world @ v.co).z
        if wz < min_z:
            min_z = wz
        if wz > max_z:
            max_z = wz
    eval_obj.to_mesh_clear()
    return min_z, max_z


def calibrate_height_and_ground(rig: bpy.types.Object, basemesh: bpy.types.Object, target_height_m: float) -> float:
    """将素体与骨架按目标米制身高精确缩放并落地 Z=0，同时应用缩放避免导出畸变。"""
    bpy.context.view_layer.update()
    min_z, max_z = measure_mesh_z_bounds(basemesh)
    raw_height = max_z - min_z
    if raw_height <= 0.1:
        raise RuntimeError(f"素体原始高度异常: {raw_height:.4f}m")
    factor = target_height_m / raw_height

    # 对骨架与网格同时施加标定缩放并落地
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    basemesh.select_set(True)
    bpy.context.view_layer.objects.active = rig
    rig.scale = (rig.scale.x * factor, rig.scale.y * factor, rig.scale.z * factor)
    bpy.context.view_layer.update()

    min_z_after, max_z_after = measure_mesh_z_bounds(basemesh)
    rig.location.z -= min_z_after
    bpy.context.view_layer.update()

    # 应用骨架与网格变换，确保逆绑定矩阵与世界尺度 1:1 干净一致
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.context.view_layer.update()
    z0, z1 = measure_mesh_z_bounds(basemesh)
    return z1 - z0


def attach_standard_sockets(rig: bpy.types.Object) -> list[str]:
    """在骨架指定骨骼下创建标准命名空物体挂点，供运行时装配武器与饰品。"""
    created: list[str] = []
    bone_names = {b.name for b in rig.data.bones}
    for socket_name, candidates, local_offset in STANDARD_SOCKETS:
        target_bone = next((c for c in candidates if c in bone_names), None)
        if not target_bone:
            continue
        empty = bpy.data.objects.new(socket_name, None)
        empty.empty_display_type = "ARROWS"
        empty.empty_display_size = 0.08
        bpy.context.scene.collection.objects.link(empty)
        empty.parent = rig
        empty.parent_type = "BONE"
        empty.parent_bone = target_bone
        empty.location = local_offset
        created.append(socket_name)
    return created


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def roundtrip_verify(glb_path: Path, target_height_m: float) -> dict:
    """在空白 Blender 场景回导 GLB 并核对真实素体网格与骨架指标。"""
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path))

    armatures = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    # 过滤 Blender glTF 导入器自动创建的 Icosphere 骨骼显示辅助形，仅统计绑定素体网格
    body_meshes = [
        o
        for o in bpy.context.scene.objects
        if o.type == "MESH" and not o.name.startswith("Icosphere")
    ]
    sockets = sorted(
        o.name for o in bpy.context.scene.objects if o.type == "EMPTY" and o.name.startswith("Socket_")
    )
    if not body_meshes or not armatures:
        raise RuntimeError(f"回导缺少素体或骨架: meshes={len(body_meshes)}, armatures={len(armatures)}")

    total_verts = 0
    total_tris = 0
    non_manifold_edges = 0
    max_influences = 0
    unweighted_verts = 0
    min_z = float("inf")
    max_z = float("-inf")

    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in body_meshes:
        eval_obj = obj.evaluated_get(depsgraph)
        me = eval_obj.to_mesh()
        me.calc_loop_triangles()
        total_verts += len(me.vertices)
        total_tris += len(me.loop_triangles)
        for v in me.vertices:
            wz = (eval_obj.matrix_world @ v.co).z
            min_z = min(min_z, wz)
            max_z = max(max_z, wz)

        for v in obj.data.vertices:
            nz = [g for g in v.groups if g.weight > 1e-6]
            if len(nz) > max_influences:
                max_influences = len(nz)
            if len(nz) == 0:
                unweighted_verts += 1

        bm = bmesh.new()
        bm.from_mesh(obj.data)
        non_manifold_edges += sum(1 for e in bm.edges if not e.is_manifold)
        bm.free()
        eval_obj.to_mesh_clear()

    height_m = max_z - min_z
    height_err_ratio = abs(height_m - target_height_m) / target_height_m
    if height_err_ratio > 0.01:
        raise RuntimeError(f"回导身高误差超 1%: got={height_m:.4f}m, target={target_height_m:.4f}m")
    if abs(min_z) > 0.015:
        raise RuntimeError(f"回导脚底未落地 Z=0: min_z={min_z:.4f}m")
    if max_influences > 4:
        raise RuntimeError(f"单顶点蒙皮影响数超限 (>4): {max_influences}")
    if unweighted_verts > 0:
        raise RuntimeError(f"存在未绑定蒙皮顶点: {unweighted_verts}")

    # 强制校验骨架关键解剖节点与素体网格处于同一垂直坐标系（防止 MPFB2 feet_on_ground 错位）
    arm = armatures[0]
    bone_z: dict[str, float] = {}
    for bname in ("pelvis", "head", "foot_l", "hand_r"):
        if bname in arm.data.bones:
            bone_z[bname] = round((arm.matrix_world @ arm.data.bones[bname].head_local).z, 4)
    if "head" in bone_z and not (0.80 * target_height_m <= bone_z["head"] <= 0.97 * target_height_m):
        raise RuntimeError(f"骨架 head 与素体垂直错位: head_z={bone_z['head']}m (预期约 {0.90*target_height_m:.2f}m)")
    if "pelvis" in bone_z and not (0.44 * target_height_m <= bone_z["pelvis"] <= 0.62 * target_height_m):
        raise RuntimeError(f"骨架 pelvis 与素体垂直错位: pelvis_z={bone_z['pelvis']}m")
    if "foot_l" in bone_z and not (0.01 <= bone_z["foot_l"] <= 0.14 * target_height_m):
        raise RuntimeError(f"骨架 foot_l 与素体垂直错位: foot_l_z={bone_z['foot_l']}m")

    return {
        "glb_path": str(glb_path),
        "bytes": glb_path.stat().st_size,
        "sha256": sha256_file(glb_path),
        "body_mesh_count": len(body_meshes),
        "armature_count": len(armatures),
        "bone_count": sum(len(a.data.bones) for a in armatures),
        "sockets": sockets,
        "vertices": total_verts,
        "triangles": total_tris,
        "target_height_m": round(target_height_m, 4),
        "measured_height_m": round(height_m, 4),
        "height_error_pct": round(height_err_ratio * 100.0, 3),
        "min_z_m": round(min_z, 4),
        "max_z_m": round(max_z, 4),
        "max_skin_influences": max_influences,
        "unweighted_vertices": unweighted_verts,
        "non_manifold_edges": non_manifold_edges,
        "bone_world_z": bone_z,
    }


def main() -> None:
    args = parse_args()
    preset_cfg = PRESETS[args.preset]
    target_height_m = float(args.height_m if args.height_m is not None else preset_cfg["default_height_m"])
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    raw_glb = out_dir / "base_raw.glb"
    report_path = out_dir / "roundtrip.json"

    mod_name, _ = import_mpfb()
    human_srv = importlib.import_module(f"{mod_name}.services.humanservice").HumanService

    clear_scene()
    # 注意：必须传 detailed_helpers=True 以生成 joint-* 定位辅助立方体，使 MPFB2 CUBE 策略
    # 能把骨骼精确贴合到当前性别/体型（如 female_01）；同时传 feet_on_ground=False 保证素体与骨架同轴，
    # 再由后续 MASK 剥离辅助几何并由 calibrate_height_and_ground 统一标定身高与脚底落地 Z=0。
    basemesh = human_srv.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=False,
        feet_on_ground=False,
        scale=0.1,
        macro_detail_dict=preset_cfg["macro"],
    )
    basemesh.name = f"Body_{args.preset}"

    rig = human_srv.add_builtin_rig(basemesh, args.rig, import_weights=True)
    if rig is None:
        raise RuntimeError(f"MPFB2 挂载骨架失败: {args.rig}")
    rig.name = f"Rig_{args.preset}"

    # 1. 烘焙形态键并应用 MASK 修改器，彻底剔除 MakeHuman 辅助壳与辅助顶点组
    bpy.context.view_layer.objects.active = basemesh
    if basemesh.data.shape_keys:
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    for mod in list(basemesh.modifiers):
        if mod.type == "MASK":
            if len(basemesh.modifiers) > 1:
                bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
    bone_names = {b.name for b in rig.data.bones}
    for vg in list(basemesh.vertex_groups):
        if vg.name not in bone_names:
            basemesh.vertex_groups.remove(vg)

    # 2. 单顶点蒙皮影响数限幅 ≤ 4 并归一化
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_limit_total(group_select_mode="BONE_DEFORM", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="BONE_DEFORM", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # 3. 精确标定目标米制身高与脚底落地 Z=0
    calibrated_h = calibrate_height_and_ground(rig, basemesh, target_height_m)

    # 4. 挂载标准命名挂点（在标定身高之后挂接，确保挂点相对偏移按米精确）
    sockets = attach_standard_sockets(rig)

    if args.save_blend:
        blend_path = out_dir / "source.blend"
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
        print(f"[mpfb_base] Saved master blend -> {blend_path}")

    # 5. 选中骨架、素体及挂点导出 GLB
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    basemesh.select_set(True)
    for obj in bpy.context.scene.objects:
        if obj.type == "EMPTY" and obj.name.startswith("Socket_"):
            obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(raw_glb),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_skins=True,
        export_all_influences=False,
    )
    print(f"[mpfb_base] Exported raw GLB -> {raw_glb} ({raw_glb.stat().st_size} bytes, calibrated_h={calibrated_h:.4f}m)")

    # 6. 空白场景回导验真
    report = roundtrip_verify(raw_glb, target_height_m)
    report["preset"] = args.preset
    report["label"] = preset_cfg["label"]
    report["rig_preset"] = args.rig
    report["mpfb_module"] = mod_name
    report["license"] = {"assets": "CC0-1.0", "generator_addon": "GPL-3.0 (offline authoring only)"}
    report["created_sockets"] = sockets
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("[mpfb_base] Roundtrip check PASSED:")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
