"""Legendary Online 外部 BVH/FBX（video2mocap SOMA-77 / Mixamo / Quaternius）Blender 4.5 后台重定向脚本。

职责：
1. 读取 motion-contract.json 中的商用许可白名单与源骨架→game_engine 53 骨映射表；
2. 拦截未经授权的 SMPL / GVHMR 非商用权重进入 commercial 发布目录；
3. 在 Blender 4.5 中导入外部 BVH 或 FBX，按世界增量旋转对齐到 Male_01 53 骨标准骨架，
   剥离水平根位移至独立 rootReference 曲线，保留原地脚底稳定并输出统一 legendary.motion.clip.v1 JSON。

用法（推荐通过 node tools/motion-pipeline/cli.mjs retarget 调用）：
  blender -b --python-exit-code 1 --python tools/motion-pipeline/retarget_bvh_blender.py -- \
    --input <clip.bvh|fbx> --source-rig soma_77 --motion-id custom.slash.v1 \
    --weapon-family one-hand-sword --license Apache-2.0 --source "video2mocap GEM-X" --out <clip.json>
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

import bpy
from mathutils import Quaternion, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
_configured = os.environ.get("LEGENDARY_ASSETS_ROOT", "").strip()
ASSETS_ROOT = Path(_configured or SCRIPT_DIR.parents[2] / "legendaryGame-assets").resolve()
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from motion_contract import check_commercial_license, load_motion_contract  # noqa: E402


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description="将外部 BVH/FBX 重定向至 Male_01 53 骨标准轨道 JSON")
    p.add_argument("--input", required=True, help="源 BVH 或 FBX 动作文件")
    p.add_argument("--source-rig", choices=("soma_77", "mixamo", "gameshipkit", "game_engine"), default="soma_77")
    p.add_argument("--motion-id", required=True)
    p.add_argument("--label", default="外部重定向招式")
    p.add_argument("--weapon-family", default="one-hand-sword")
    p.add_argument("--license", required=True, help="如 Apache-2.0 / CC0-1.0 / MIT")
    p.add_argument("--source", default="external-mocap")
    p.add_argument("--usage-scope", choices=("commercial", "research-only"), default="commercial")
    p.add_argument("--base-blend", default=str((ASSETS_ROOT / "work" / "mpfb-male_01" / "source.blend").resolve()))
    p.add_argument("--out", required=True, help="输出轨道 JSON 路径")
    return p.parse_args(argv)


def main() -> None:
    args = parse_args()
    contract = load_motion_contract()
    lic_errors = check_commercial_license(args.license, args.source, args.usage_scope, contract)
    if lic_errors:
        raise RuntimeError(f"商用许可门禁拒绝导入: {'; '.join(lic_errors)}")

    input_path = Path(args.input).resolve()
    if not input_path.exists():
        raise FileNotFoundError(f"找不到输入动作文件: {input_path}")
    base_blend = Path(args.base_blend).resolve()
    if not base_blend.exists():
        raise FileNotFoundError(f"找不到标准素体源工程: {base_blend}")

    bpy.ops.wm.open_mainfile(filepath=str(base_blend))
    target_rig = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
    if target_rig is None:
        raise RuntimeError("base-blend 缺少目标骨架")

    before_objs = set(bpy.context.scene.objects)
    ext = input_path.suffix.lower()
    if ext == ".bvh":
        bpy.ops.import_anim.bvh(filepath=str(input_path))
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(input_path))
    else:
        raise ValueError(f"暂仅支持 .bvh / .fbx，收到: {ext}")

    imported_rigs = [o for o in bpy.context.scene.objects if o not in before_objs and o.type == "ARMATURE"]
    if not imported_rigs:
        raise RuntimeError("导入文件未包含任何骨架")
    src_rig = imported_rigs[0]

    mapping: dict[str, str] = contract["sourceRigMappings"][args.source_rig]
    scene = bpy.context.scene
    fps = float(scene.render.fps or 60)
    action = src_rig.animation_data.action if src_rig.animation_data else None
    if action is None:
        raise RuntimeError("源骨架不含动画轨道")

    f_start = int(round(action.frame_range[0]))
    f_end = int(round(action.frame_range[1]))
    frame_count = max(2, f_end - f_start + 1)
    duration_sec = (frame_count - 1) / fps

    # 记录首帧世界姿态作为参考差值基准
    scene.frame_set(f_start)
    bpy.context.view_layer.update()
    src_rest_w: dict[str, Quaternion] = {}
    tgt_rest_w: dict[str, Quaternion] = {}
    for s_name, t_name in mapping.items():
        if s_name in src_rig.pose.bones and t_name in target_rig.pose.bones:
            src_rest_w[s_name] = (src_rig.matrix_world @ src_rig.pose.bones[s_name].matrix).to_quaternion()
            tgt_rest_w[t_name] = (target_rig.matrix_world @ target_rig.pose.bones[t_name].matrix).to_quaternion()

    src_hips_name = next((k for k, v in mapping.items() if v == "pelvis" and k in src_rig.pose.bones), None)
    hips_origin = (
        (src_rig.matrix_world @ src_rig.pose.bones[src_hips_name].matrix).to_translation().copy()
        if src_hips_name
        else Vector((0.0, 0.0, 0.0))
    )

    tracks: dict[str, list[float]] = {t_name: [] for t_name in tgt_rest_w.keys()}
    root_reference: list[list[float]] = []

    for f in range(f_start, f_end + 1):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        if src_hips_name:
            hp = (src_rig.matrix_world @ src_rig.pose.bones[src_hips_name].matrix).to_translation() - hips_origin
            # Blender Z-up -> glTF Y-up
            root_reference.append([round(hp.x, 4), round(hp.z, 4), round(-hp.y, 4)])
        else:
            root_reference.append([0.0, 0.0, 0.0])

        for s_name, t_name in mapping.items():
            if t_name not in tgt_rest_w:
                continue
            src_w = (src_rig.matrix_world @ src_rig.pose.bones[s_name].matrix).to_quaternion()
            delta_b = src_w @ src_rest_w[s_name].inverted()
            # 转换增量四元数到 glTF 坐标系 (x, z, -y)
            axis_b, angle = delta_b.to_axis_angle()
            axis_g = Vector((axis_b.x, axis_b.z, -axis_b.y))
            if axis_g.length > 1e-6:
                q_g = Quaternion(axis_g.normalized(), angle)
            else:
                q_g = Quaternion((1.0, 0.0, 0.0, 0.0))
            tracks[t_name].extend([round(q_g.x, 5), round(q_g.y, 5), round(q_g.z, 5), round(q_g.w, 5)])

    payload = {
        "schema": "legendary.motion.clip.v1",
        "motionId": args.motion_id,
        "label": args.label,
        "rigPreset": "game_engine",
        "weaponFamily": args.weapon_family,
        "source": args.source,
        "license": args.license,
        "usageScope": args.usage_scope,
        "sampleRateHz": fps,
        "durationSec": round(duration_sec, 4),
        "frameCount": frame_count,
        "loop": False,
        "deltaSpace": "world-delta-quat",
        "events": {"lightPhase": 0.25, "contactPhase": 0.5, "cancelWindowStart": 0.78, "fadePhase": 0.82},
        "rootReference": root_reference,
        "tracks": tracks,
    }
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    out_path.write_bytes(text.encode("utf-8"))
    digest = hashlib.sha256(out_path.read_bytes()).hexdigest()
    print(f"[retarget] Exported {args.motion_id} ({frame_count} frames, {duration_sec:.2f}s) -> {out_path} sha256={digest[:12]}")


if __name__ == "__main__":
    main()
