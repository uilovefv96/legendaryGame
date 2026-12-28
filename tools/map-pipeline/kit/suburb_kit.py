"""Legendary Online 城郊自然地形、山溪水体、拱桥与驿道模块化资产引擎（数据驱动，对齐 world-contract.json）。

设计原则：
- 纯 Python 元数据推导函数 `derive_suburb_feature_metadata()` 严禁在模块顶层导入 `bpy`，供契约单测与导航校验零依赖调用；
- Blender 3D 装配函数 `assemble_suburb_feature()` 与 `build_suburb_terrain()` 延迟导入 `bpy`，100% 复用 `kit/arch_modules.py`、
  `kit/pbr_materials.py` 与 `kit/asset_loader.py` 的本地 CC0 写实材质与 3D 扫描模型；
- 所有地面/水体统一通过 `mark_pass_role(obj, "ground")` 标注，所有建筑/桥梁/植被统一标注 `"structure"`，严禁按对象名前缀硬编码。
"""
from __future__ import annotations

import math
import random
from math import cos, pi, sin
from typing import Any

from kit.contract import mark_pass_role

SUBURB_FEATURE_KINDS = frozenset({
    "arch_bridge",
    "covered_bridge",
    "bamboo_grove",
    "roadside_pavilion",
    "roadside_props",
})


def _local_to_world(lx: float, ly: float, ox: float, oy: float, rot_deg: float) -> tuple[float, float]:
    rad = math.radians(rot_deg)
    c, s = math.cos(rad), math.sin(rad)
    return (ox + lx * c - ly * s, oy + lx * s + ly * c)


def _rect_poly(
    cx: float, cy: float, w: float, d: float, ox: float, oy: float, rot_deg: float
) -> list[list[float]]:
    hw, hd = w * 0.5, d * 0.5
    corners = [
        (cx - hw, cy - hd),
        (cx + hw, cy - hd),
        (cx + hw, cy + hd),
        (cx - hw, cy + hd),
    ]
    return [
        [round(wx, 4), round(wy, 4)]
        for wx, wy in (_local_to_world(lx, ly, ox, oy, rot_deg) for lx, ly in corners)
    ]


def _eave_bounds_from_local_box(
    min_lx: float, max_lx: float, min_ly: float, max_ly: float, ox: float, oy: float, rot_deg: float
) -> dict[str, Any]:
    corners = [
        _local_to_world(min_lx, min_ly, ox, oy, rot_deg),
        _local_to_world(max_lx, min_ly, ox, oy, rot_deg),
        _local_to_world(max_lx, max_ly, ox, oy, rot_deg),
        _local_to_world(min_lx, max_ly, ox, oy, rot_deg),
    ]
    xs = [c[0] for c in corners]
    ys = [c[1] for c in corners]
    return {
        "minX": round(min(xs), 4),
        "maxX": round(max(xs), 4),
        "minY": round(min(ys), 4),
        "maxY": round(max(ys), 4),
        "corners": [[round(c[0], 4), round(c[1], 4)] for c in corners],
    }


# ---------------------------------------------------------------------------
# 1. 纯 Python 城郊地标元数据推导（零 bpy 依赖）
# ---------------------------------------------------------------------------
def derive_suburb_feature_metadata(feature_spec: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """推导城郊公共地标（石拱桥 / 翠竹林 / 官道茶棚 / 驿道小品）的阻挡、通道锚点、灯源与包围盒。"""
    kind = str(feature_spec.get("kind") or "").strip()
    if kind not in SUBURB_FEATURE_KINDS:
        raise ValueError(f"不支持的城郊地标类型: {kind!r}")

    iid = str(feature_spec.get("instanceId") or kind)
    name = str(feature_spec.get("name") or iid)
    pos = feature_spec.get("pos") or [0.0, 0.0, 0.0]
    ox, oy = float(pos[0]), float(pos[1])
    oz = float(pos[2]) if len(pos) > 2 else 0.0
    rot_deg = float(feature_spec.get("rotDeg", 0.0))
    params = dict(feature_spec.get("params") or {})

    footprint_blocks: list[dict[str, Any]] = []
    door_anchors: list[dict[str, Any]] = []
    lantern_anchors: list[dict[str, Any]] = []
    parts_used: list[str] = [f"feature:{kind}"]
    ctx: dict[str, Any] = {"ox": ox, "oy": oy, "oz": oz, "rotDeg": rot_deg}

    if kind == "arch_bridge":
        span_len = float(params.get("spanLenM", 8.6))
        deck_w = float(params.get("deckWidthM", 3.2))
        arch_rise = float(params.get("archRiseM", 1.55))
        arch_open = float(params.get("archOpeningSpanM", 4.4))
        rail_thick = 0.34
        half_len = span_len * 0.5
        half_w = deck_w * 0.5

        # 桥面沿局部 +X 双向畅通；仅两侧青石栏杆设为阻挡，防止角色从桥边掉入深溪
        for side_name, sy in (("rail_south", -(half_w - rail_thick * 0.5)), ("rail_north", half_w - rail_thick * 0.5)):
            footprint_blocks.append(
                {
                    "id": f"{iid}:{side_name}",
                    "label": f"{name}石栏",
                    "layer": 0,
                    "paddingMode": "pre-padded",
                    "points": _rect_poly(0.0, sy, span_len, rail_thick, ox, oy, rot_deg),
                }
            )

        # 桥头两端通道锚点（位于桥体两端外延 0.85m 处）
        for end_id, end_label, lx in (
            ("bridge_west", f"{name}西桥头", -(half_len + 0.85)),
            ("bridge_east", f"{name}东桥头", half_len + 0.85),
        ):
            wx, wy = _local_to_world(lx, 0.0, ox, oy, rot_deg)
            door_anchors.append(
                {
                    "id": f"{iid}:{end_id}",
                    "name": end_label,
                    "kind": "landmark",
                    "x": round(wx, 4),
                    "y": round(wy, 4),
                    "frontPos": [round(wx, 4), round(wy, 4)],
                    "layer": 0,
                }
            )

        total_h = arch_rise + 1.05
        eave_bounds = _eave_bounds_from_local_box(-half_len, half_len, -half_w - 0.15, half_w + 0.15, ox, oy, rot_deg)
        ctx.update({
            "spanLenM": span_len,
            "deckWidthM": deck_w,
            "archRiseM": arch_rise,
            "archOpeningSpanM": arch_open,
            "seed": int(params.get("seed", 3001)),
        })
        parts_used.append("arch_bridge_bluestone")

    elif kind == "bamboo_grove":
        rx = float(params.get("radiusXM", 3.4))
        ry = float(params.get("radiusYM", 2.8))
        count = int(params.get("count", 42))
        min_h = float(params.get("minHeightM", 6.2))
        max_h = float(params.get("maxHeightM", 9.6))
        blocking = bool(params.get("blocking", True))
        seed = int(params.get("seed", 4011))

        if blocking:
            footprint_blocks.append(
                {
                    "id": f"{iid}:grove_core",
                    "label": f"{name}密竹林",
                    "layer": 0,
                    "paddingMode": "raw",
                    "points": _rect_poly(0.0, 0.0, rx * 1.45, ry * 1.45, ox, oy, rot_deg),
                }
            )
        total_h = min(11.4, max_h + 0.4)
        eave_bounds = _eave_bounds_from_local_box(-rx - 0.8, rx + 0.8, -ry - 0.8, ry + 0.8, ox, oy, rot_deg)
        ctx.update({
            "radiusXM": rx,
            "radiusYM": ry,
            "count": count,
            "minHeightM": min_h,
            "maxHeightM": max_h,
            "seed": seed,
        })
        parts_used.append("bamboo_grove_cluster")

    elif kind in ("roadside_pavilion", "covered_bridge"):
        width_m = float(params.get("widthM", 6.2))
        depth_m = float(params.get("depthM", 3.6))
        eave_h = float(params.get("eaveHeightM", 2.75))
        ridge_rise = float(params.get("ridgeRiseM", 1.55))
        with_banner = bool(params.get("withBanner", True))
        with_lanterns = bool(params.get("withLanterns", True))

        if kind == "covered_bridge":
            rail_w = 0.22
            for side_name, cy in (("rail_left", -(width_m * 0.5 - rail_w * 0.5)), ("rail_right", width_m * 0.5 - rail_w * 0.5)):
                footprint_blocks.append({
                    "id": f"{iid}:{side_name}",
                    "label": f"{name}栏杆",
                    "layer": 0,
                    "paddingMode": "pre-padded",
                    "points": _rect_poly(0.0, cy, depth_m, rail_w, ox, oy, rot_deg),
                })
        else:
            footprint_blocks.append({
                "id": f"{iid}:pavilion_body",
                "label": name,
                "layer": 0,
                "paddingMode": "raw",
                "points": _rect_poly(0.0, 0.0, width_m + 0.36, depth_m + 0.36, ox, oy, rot_deg),
            })
        # 茶棚正面（-Y）停靠点
        fx, fy = _local_to_world(0.0, -(depth_m * 0.5 + 1.15), ox, oy, rot_deg)
        dx, dy = _local_to_world(0.0, -(depth_m * 0.5), ox, oy, rot_deg)
        door_anchors.append(
            {
                "id": f"{iid}:front",
                "name": f"{name}歇脚茶位",
                "kind": "landmark",
                "x": round(dx, 4),
                "y": round(dy, 4),
                "frontPos": [round(fx, 4), round(fy, 4)],
                "layer": 0,
            }
        )
        if with_lanterns:
            for li, lx in enumerate((-width_m * 0.34, width_m * 0.34)):
                ly = -(depth_m * 0.5 + 0.25)
                wx, wy = _local_to_world(lx, ly, ox, oy, rot_deg)
                lantern_anchors.append(
                    {
                        "id": f"{iid}:lantern_{li}",
                        "name": f"{name}暖绢茶灯{li + 1}",
                        "x": round(wx, 4),
                        "y": round(wy, 4),
                        "radius": 4.8,
                        "intensity": 0.92,
                        "layer": 0,
                        "_localPos": (lx, ly, eave_h - 0.35),
                    }
                )
        total_h = eave_h + ridge_rise + 0.45
        eave_bounds = _eave_bounds_from_local_box(
            -(width_m * 0.5 + 0.85),
            width_m * 0.5 + 0.85,
            -(depth_m * 0.5 + 0.85),
            depth_m * 0.5 + 0.85,
            ox,
            oy,
            rot_deg,
        )
        ctx.update({
            "widthM": width_m,
            "depthM": depth_m,
            "eaveHeightM": eave_h,
            "ridgeRiseM": ridge_rise,
            "withBanner": with_banner,
            "withLanterns": with_lanterns,
        })
        parts_used.extend(["pavilion_timber_frame", "roof_xuanshan_tiles"])

    else:  # roadside_props
        variant = str(params.get("variant") or "stele").strip().lower()
        if variant == "stele":
            bw, bd, total_h = 1.25, 0.72, 2.65
        elif variant == "hitching_post":
            bw, bd, total_h = 2.45, 0.82, 1.45
        elif variant == "cargo":
            bw, bd, total_h = 1.95, 1.35, 1.25
        elif variant == "stone_lantern":
            bw, bd, total_h = 0.88, 0.88, 2.35
            lantern_anchors.append(
                {
                    "id": f"{iid}:stone_lamp",
                    "name": f"{name}古道石灯",
                    "x": round(ox, 4),
                    "y": round(oy, 4),
                    "radius": 4.6,
                    "intensity": 0.88,
                    "layer": 0,
                    "_localPos": (0.0, 0.0, 1.62),
                }
            )
        else:
            raise ValueError(f"roadside_props 不支持的 variant: {variant!r}")

        footprint_blocks.append(
            {
                "id": f"{iid}:{variant}",
                "label": name,
                "layer": 0,
                "paddingMode": "raw",
                "points": _rect_poly(0.0, 0.0, bw, bd, ox, oy, rot_deg),
            }
        )
        eave_bounds = _eave_bounds_from_local_box(-bw * 0.6, bw * 0.6, -bd * 0.6, bd * 0.6, ox, oy, rot_deg)
        ctx.update({"variant": variant, "bw": bw, "bd": bd, "totalH": total_h})
        parts_used.append(f"roadside_prop:{variant}")

    meta = {
        "instanceId": iid,
        "kind": kind,
        "name": name,
        "partsUsed": sorted(set(parts_used)),
        "totalHeightM": round(total_h, 4),
        "footprintBlocks": footprint_blocks,
        "doorAnchors": door_anchors,
        "lanternAnchors": lantern_anchors,
        "eaveBounds": eave_bounds,
    }
    return meta, ctx


# ---------------------------------------------------------------------------
# 2. Blender 3D 城郊地标装配器（延迟导入 bpy）
# ---------------------------------------------------------------------------
def _build_suburb_material_pack(building_mats: dict[str, Any]) -> dict[str, Any]:
    """补充拱桥、翠竹、驿道茶棚专用的写实 CC0 PBR 材质。"""
    import bpy
    from kit.pbr_materials import build_pbr_material

    def _simple_mat(name: str, rgb: tuple[float, float, float], rough: float = 0.62, emit: tuple[float, float, float] | None = None, emit_s: float = 0.0):
        if name in bpy.data.materials:
            return bpy.data.materials[name]
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
        if emit and emit_s > 0:
            bsdf.inputs["Emission Color"].default_value = (*emit, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emit_s
        return m

    return {
        "bridge_deck": build_pbr_material(
            "Suburb_BridgeDeck",
            "stone_tiles_02",
            scale=0.38,
            sat=0.36,
            val=0.80,
            tint_rgb=(0.82, 0.84, 0.80),
            tint_strength=0.36,
            moss_strength=0.22,
        ),
        "bridge_wall": build_pbr_material(
            "Suburb_BridgeWall",
            "mossy_stone_wall",
            scale=0.52,
            sat=0.40,
            val=0.72,
            tint_rgb=(0.76, 0.80, 0.78),
            tint_strength=0.40,
            moss_strength=0.34,
            damp_height=1.1,
        ),
        "bridge_rail": build_pbr_material(
            "Suburb_BridgeRail",
            "mossy_cobblestone",
            scale=0.48,
            sat=0.35,
            val=0.76,
            tint_rgb=(0.80, 0.82, 0.79),
            tint_strength=0.34,
            moss_strength=0.26,
        ),
        "stone_cap": build_pbr_material(
            "Suburb_StoneCap",
            "stone_tiles_02",
            scale=0.44,
            sat=0.32,
            val=0.84,
            tint_rgb=(0.84, 0.85, 0.82),
            tint_strength=0.30,
            moss_strength=0.18,
        ),
        "bamboo_culm": _simple_mat("Suburb_BambooCulm", (0.14, 0.24, 0.11), rough=0.44),
        "bamboo_leaf_dark": _simple_mat("Suburb_BambooLeafDark", (0.045, 0.105, 0.048), rough=0.56),
        "bamboo_leaf_mid": _simple_mat("Suburb_BambooLeafMid", (0.085, 0.175, 0.072), rough=0.52),
        "bamboo_leaf_light": _simple_mat("Suburb_BambooLeafLight", (0.155, 0.255, 0.105), rough=0.48),
        "wood_old": build_pbr_material(
            "Suburb_TimberOld",
            "old_wooden_floor_01",
            scale=0.78,
            sat=0.64,
            val=0.40,
            tint_rgb=(0.60, 0.42, 0.28),
            tint_strength=0.52,
            rough_bias=0.14,
        ),
        "roof_tile": build_pbr_material(
            "Suburb_RoofTile",
            "grey_roof_tiles_02",
            scale=0.66,
            sat=0.42,
            val=0.48,
            tint_rgb=(0.68, 0.74, 0.80),
            tint_strength=0.46,
            moss_strength=0.30,
        ),
        "roof_ridge": build_pbr_material(
            "Suburb_RoofRidge",
            "grey_roof_tiles_02",
            scale=0.66,
            sat=0.40,
            val=0.35,
            tint_rgb=(0.62, 0.67, 0.72),
            tint_strength=0.48,
            moss_strength=0.36,
        ),
        "banner_tea": _simple_mat("Suburb_TeaBanner", (0.18, 0.27, 0.28), rough=0.84),
        "ceramic_jar": _simple_mat("Suburb_CeramicJar", (0.20, 0.11, 0.07), rough=0.36),
        "lantern_glow": _simple_mat(
            "Suburb_LanternGlow",
            (0.96, 0.76, 0.42),
            rough=0.45,
            emit=(1.0, 0.66, 0.28),
            emit_s=4.5,
        ),
        "water_trough": _simple_mat("Suburb_TroughWater", (0.08, 0.14, 0.13), rough=0.12),
    }


def _add_point_light(col: Any, name: str, loc: tuple[float, float, float], energy: float = 85.0, radius: float = 0.25) -> Any:
    import bpy

    ld = bpy.data.lights.new(name=name, type="POINT")
    ld.energy = energy
    ld.color = (1.0, 0.68, 0.34)
    ld.shadow_soft_size = radius
    lo = bpy.data.objects.new(name=name, object_data=ld)
    lo.location = loc
    col.objects.link(lo)
    return lo


def assemble_suburb_feature(
    col: Any,
    feature_spec: dict[str, Any],
    mats: dict[str, Any],
    rng: random.Random,
) -> dict[str, Any]:
    """在 Blender 中装配城郊公共地标，并返回与 `assemble_city_feature` 同构的元数据。"""
    import bpy
    from mathutils import Matrix, Vector
    from kit.arch_modules import Parts, build_arch_bridge_module, build_bamboo_grove_module

    meta, ctx = derive_suburb_feature_metadata(feature_spec)
    kind = meta["kind"]
    iid = meta["instanceId"]
    ox, oy, oz = ctx["ox"], ctx["oy"], ctx["oz"]
    rot_deg = ctx["rotDeg"]
    rot_rad = math.radians(rot_deg)
    xf = Matrix.Translation((ox, oy, oz)) @ Matrix.Rotation(rot_rad, 4, "Z")

    sm = _build_suburb_material_pack(mats)
    created: list[Any] = []

    def _cyl(p_buf: Any, center: tuple[float, float, float], radius: float, height: float, mat: Any, sides: int = 8) -> None:
        cx_, cy_, cz_ = center
        p_buf.rod(
            Vector((cx_, cy_, cz_ - height * 0.5)),
            Vector((cx_, cy_, cz_ + height * 0.5)),
            radius,
            mat,
            end=radius,
            sides=sides,
        )

    if kind == "arch_bridge":
        br_rng = random.Random(ctx["seed"])
        body_ob, rail_ob = build_arch_bridge_module(
            col,
            origin=(ox, oy, oz),
            rot_z=rot_rad,
            mats=sm,
            rng=br_rng,
            span_len=ctx["spanLenM"],
            deck_width=ctx["deckWidthM"],
            arch_rise=ctx["archRiseM"],
            arch_opening_span=ctx["archOpeningSpanM"],
        )
        body_ob.name = f"{iid}_BridgeBody"
        rail_ob.name = f"{iid}_BridgeRails"
        # 桥面本身作为角色可踩踏承重面，标记 ground 确保桥面高度正确写入受光/地面通道；两侧栏杆标记 structure
        mark_pass_role(body_ob, "ground")
        mark_pass_role(rail_ob, "structure")
        created.extend([body_ob, rail_ob])

    elif kind == "bamboo_grove":
        b_rng = random.Random(ctx["seed"])
        rx, ry = ctx["radiusXM"], ctx["radiusYM"]
        culm_specs: list[tuple[float, float, float, float, float]] = []
        for _ in range(ctx["count"]):
            a = b_rng.uniform(0.0, 2.0 * pi)
            r = math.sqrt(b_rng.random())
            lx = cos(a) * rx * r
            ly = sin(a) * ry * r
            wx, wy = _local_to_world(lx, ly, ox, oy, rot_deg)
            h = b_rng.uniform(ctx["minHeightM"], ctx["maxHeightM"])
            lean_ang = b_rng.uniform(0.0, 2.0 * pi)
            culm_specs.append((wx, wy, oz - 0.05, h, lean_ang))
        c_ob, l_ob = build_bamboo_grove_module(col, culm_specs, sm, b_rng, name=iid)
        mark_pass_role(c_ob, "structure")
        mark_pass_role(l_ob, "structure")
        created.extend([c_ob, l_ob])

    elif kind in ("roadside_pavilion", "covered_bridge"):
        w, d = ctx["widthM"], ctx["depthM"]
        eave_h, ridge_rise = ctx["eaveHeightM"], ctx["ridgeRiseM"]
        hw, hd = w * 0.5, d * 0.5

        stone_p = Parts(xf)
        wood_p = Parts(xf)
        roof_p = Parts(xf)
        detail_p = Parts(xf)

        # 1) 青石台基与正面踏步
        stone_p.box((0.0, 0.0, 0.12), (w + 0.44, d + 0.44, 0.24), sm["bridge_deck"])
        stone_p.box((0.0, -hd - 0.36, 0.06), (2.2, 0.42, 0.12), sm["stone_cap"])

        # 2) 六根旧榆木柱 + 青石柱础 + 额枋 + 后侧矮栏
        xs_col = (-hw + 0.18, -hw * 0.32, hw * 0.32, hw - 0.18)
        for cx in xs_col:
            for cy in (-hd + 0.18, hd - 0.18):
                _cyl(stone_p, (cx, cy, 0.28), 0.18, 0.14, sm["stone_cap"], sides=8)
                _cyl(wood_p, (cx, cy, 0.24 + eave_h * 0.5), 0.105, eave_h, sm["wood_old"], sides=10)
        # 顶部檐檩横梁与雀替
        for cy in (-hd + 0.18, hd - 0.18):
            wood_p.box((0.0, cy, 0.24 + eave_h - 0.14), (w, 0.18, 0.22), sm["wood_old"])
        for cx in xs_col:
            wood_p.box((cx, 0.0, 0.24 + eave_h - 0.14), (0.16, d, 0.20), sm["wood_old"])
        # 后侧与左右半高美人靠木栏
        wood_p.box((0.0, hd - 0.18, 0.24 + 0.52), (w - 0.36, 0.10, 0.72), sm["wood_old"])
        for sx in (-hw + 0.18, hw - 0.18):
            wood_p.box((sx, 0.35, 0.24 + 0.52), (0.10, d * 0.55, 0.72), sm["wood_old"])

        # 3) 亭内两套旧木茶桌长凳 + 酱釉茶坛
        for tx in (-1.45, 1.35):
            wood_p.box((tx, 0.05, 0.24 + 0.72), (1.15, 0.78, 0.07), sm["wood_old"])
            for lx in (-0.46, 0.46):
                for ly in (-0.30, 0.30):
                    wood_p.box((tx + lx, 0.05 + ly, 0.24 + 0.36), (0.07, 0.07, 0.72), sm["wood_old"])
            for by in (-0.64, 0.74):
                wood_p.box((tx, 0.05 + by, 0.24 + 0.44), (1.05, 0.26, 0.06), sm["wood_old"])
                for lx in (-0.38, 0.38):
                    wood_p.box((tx + lx, 0.05 + by, 0.24 + 0.22), (0.06, 0.18, 0.44), sm["wood_old"])
        for jx, jy in ((hw - 0.55, hd - 0.58), (-hw + 0.55, hd - 0.55)):
            _cyl(detail_p, (jx, jy, 0.24 + 0.32), 0.22, 0.64, sm["ceramic_jar"], sides=10)

        # 4) 举折悬山筒瓦飞檐屋顶
        roof_base_z = 0.24 + eave_h
        ov_x, ov_y = hw + 0.78, hd + 0.72
        n_slope = 6
        for side in (-1, 1):
            for s in range(n_slope):
                u0 = s / n_slope
                u1 = (s + 1) / n_slope
                y0 = side * ov_y * (1.0 - u0)
                y1 = side * ov_y * (1.0 - u1)
                z0 = roof_base_z + ridge_rise * (u0 ** 1.35)
                z1 = roof_base_z + ridge_rise * (u1 ** 1.35)
                ym = 0.5 * (y0 + y1)
                zm = 0.5 * (z0 + z1)
                dy = y1 - y0
                dz = z1 - z0
                seg_l = math.hypot(dy, dz) + 0.05
                ang = math.atan2(dz, dy)
                roof_p.box((0.0, ym, zm), (ov_x * 2.0, seg_l, 0.12), sm["roof_tile"], rot_euler=(ang, 0.0, 0.0))
        # 筒瓦瓦垄条 + 正脊垂脊
        n_ribs = max(14, int((ov_x * 2.0) / 0.26))
        for ir in range(n_ribs + 1):
            rx_pos = -ov_x + 0.12 + (ov_x * 2.0 - 0.24) * (ir / n_ribs)
            for side in (-1, 1):
                p0 = Vector((rx_pos, side * ov_y, roof_base_z + 0.06))
                p1 = Vector((rx_pos, 0.0, roof_base_z + ridge_rise + 0.08))
                roof_p.rod(p0, p1, 0.048, sm["roof_ridge"], sides=5)
        roof_p.box((0.0, 0.0, roof_base_z + ridge_rise + 0.16), (ov_x * 2.0 + 0.16, 0.24, 0.28), sm["roof_ridge"])

        # 5) 挑杆青布茶幌与双暖绢灯笼
        if ctx["withBanner"]:
            bx = -hw + 0.18
            wood_p.rod(Vector((bx, -hd + 0.15, roof_base_z - 0.25)), Vector((bx - 0.85, -hd - 0.82, roof_base_z + 0.35)), 0.032, sm["wood_old"], sides=6)
            detail_p.box((bx - 0.65, -hd - 0.62, roof_base_z - 0.42), (0.52, 0.04, 1.18), sm["banner_tea"])
        if ctx["withLanterns"]:
            for li, lan in enumerate(meta["lanternAnchors"]):
                lx, ly, lz = lan["_localPos"]
                _cyl(detail_p, (lx, ly, lz), 0.16, 0.42, sm["lantern_glow"], sides=10)
                _cyl(detail_p, (lx, ly, lz + 0.24), 0.12, 0.06, sm["wood_old"], sides=8)
                _cyl(detail_p, (lx, ly, lz - 0.24), 0.12, 0.06, sm["wood_old"], sides=8)
                wpos = xf @ Vector((lx, ly, lz))
                _add_point_light(col, f"{iid}_LanternLight_{li}", (wpos.x, wpos.y, wpos.z), energy=95.0)

        for suffix, part_buf in (
            ("Stone", stone_p),
            ("Timber", wood_p),
            ("Roof", roof_p),
            ("Detail", detail_p),
        ):
            if part_buf.verts:
                ob = part_buf.flush(f"{iid}_{suffix}", col, bevel=0.008)
                mark_pass_role(ob, "structure")
                created.append(ob)

    else:  # roadside_props
        variant = ctx["variant"]
        p_stone = Parts(xf)
        p_wood = Parts(xf)
        p_detail = Parts(xf)

        if variant == "stele":
            # 须弥座青石指路碑 + 檐帽碑首
            p_stone.box((0.0, 0.0, 0.20), (1.18, 0.68, 0.40), sm["bridge_wall"])
            p_stone.box((0.0, 0.0, 1.24), (0.78, 0.26, 1.72), sm["stone_cap"])
            p_stone.box((0.0, 0.0, 2.22), (1.02, 0.46, 0.28), sm["roof_ridge"])
            p_stone.box((0.0, 0.0, 2.42), (0.68, 0.30, 0.18), sm["roof_ridge"])
        elif variant == "hitching_post":
            # 双拴马木桩横梁 + 凿石饮马槽
            for sx in (-1.02, 1.02):
                _cyl(p_wood, (sx, 0.0, 0.68), 0.09, 1.36, sm["wood_old"], sides=8)
            p_wood.box((0.0, 0.0, 1.06), (2.24, 0.11, 0.11), sm["wood_old"])
            p_stone.box((0.0, -0.34, 0.26), (1.55, 0.56, 0.52), sm["bridge_wall"])
            p_detail.box((0.0, -0.34, 0.48), (1.32, 0.36, 0.08), sm["water_trough"])
        elif variant == "cargo":
            # 行商木货箱 + 酱釉酒坛组
            p_wood.box((-0.38, 0.10, 0.36), (0.92, 0.68, 0.72), sm["wood_old"])
            p_wood.box((-0.26, 0.10, 0.94), (0.62, 0.52, 0.48), sm["wood_old"], rot_euler=(0.0, 0.0, 0.28))
            p_wood.box((0.52, 0.22, 0.28), (0.66, 0.56, 0.56), sm["wood_old"], rot_euler=(0.0, 0.0, -0.18))
            for jx, jy, jh in ((0.46, -0.34, 0.62), (0.82, -0.22, 0.52), (-0.65, -0.36, 0.58)):
                _cyl(p_detail, (jx, jy, jh * 0.5), 0.20, jh, sm["ceramic_jar"], sides=10)
        elif variant == "stone_lantern":
            # 古道石灯笼 + 暖灯芯
            _cyl(p_stone, (0.0, 0.0, 0.18), 0.42, 0.36, sm["bridge_wall"], sides=6)
            _cyl(p_stone, (0.0, 0.0, 0.84), 0.18, 1.05, sm["stone_cap"], sides=6)
            _cyl(p_stone, (0.0, 0.0, 1.40), 0.34, 0.12, sm["stone_cap"], sides=6)
            _cyl(p_detail, (0.0, 0.0, 1.62), 0.19, 0.34, sm["lantern_glow"], sides=6)
            _cyl(p_stone, (0.0, 0.0, 1.92), 0.46, 0.24, sm["roof_ridge"], sides=6)
            _cyl(p_stone, (0.0, 0.0, 2.12), 0.16, 0.20, sm["roof_ridge"], sides=6)
            wpos = xf @ Vector((0.0, 0.0, 1.62))
            _add_point_light(col, f"{iid}_StoneLampLight", (wpos.x, wpos.y, wpos.z), energy=88.0)

        for suffix, part_buf in (("Stone", p_stone), ("Wood", p_wood), ("Detail", p_detail)):
            if part_buf.verts:
                ob = part_buf.flush(f"{iid}_{suffix}", col, bevel=0.008)
                mark_pass_role(ob, "structure")
                created.append(ob)

    for lan in meta["lanternAnchors"]:
        lan.pop("_localPos", None)
    meta["objects"] = created
    return meta


# ---------------------------------------------------------------------------
# 3. 通用自然微地形 + 山溪水体 + CC0 3D 植被/溪石散布引擎
# ---------------------------------------------------------------------------
def _dist_point_to_polyline(x: float, y: float, pts: list[tuple[float, float]]) -> tuple[float, float, float]:
    """返回 (最近距离, 带符号垂直偏移, 进度 t∈[0,1])。"""
    best_d2 = 1e18
    best_signed = 0.0
    best_t = 0.0
    total_len = 0.0
    seg_lens: list[float] = []
    for i in range(len(pts) - 1):
        sl = math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
        seg_lens.append(sl)
        total_len += sl
    if total_len < 1e-6:
        return (1e9, 0.0, 0.0)
    acc = 0.0
    for i in range(len(pts) - 1):
        ax, ay = pts[i]
        bx, by = pts[i + 1]
        dx, dy = bx - ax, by - ay
        sl = seg_lens[i]
        if sl < 1e-6:
            continue
        u = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / (sl * sl)))
        px, py = ax + dx * u, ay + dy * u
        rx, ry = x - px, y - py
        d2 = rx * rx + ry * ry
        if d2 < best_d2:
            best_d2 = d2
            nx, ny = -dy / sl, dx / sl
            best_signed = rx * nx + ry * ny
            best_t = (acc + u * sl) / total_len
        acc += sl
    return (math.sqrt(best_d2), best_signed, best_t)


def build_suburb_terrain(
    scene: Any,
    col_ground: Any,
    col_scatter: Any,
    terrain_cfg: dict[str, Any],
    render_spec: dict[str, Any],
    avoid_circles: list[tuple[float, float, float]],
    rng: random.Random,
) -> list[Any]:
    """依据纯 JSON 的 `ground.terrain` 配置构建三层融合微地形、湍急山溪与 CC0 3D 写实自然散布。"""
    import bmesh
    import bpy
    from kit.asset_loader import CC0AssetLibrary
    from kit.pbr_materials import build_blended_terrain_material, build_realistic_stream_material

    ox, oy = float(render_spec["worldOriginM"][0]), float(render_spec["worldOriginM"][1])
    size_m = terrain_cfg.get("sizeM") or [84.0, 84.0]
    span_x, span_y = float(size_m[0]), float(size_m[1])
    grid_n = int(terrain_cfg.get("subdivisions", 160))

    roads = list(terrain_cfg.get("roads") or [])
    streams = list(terrain_cfg.get("streams") or [])
    stone_zones = list(terrain_cfg.get("stoneZones") or [])
    flat_zones = list(terrain_cfg.get("flatZones") or [])
    scatter_cfg = dict(terrain_cfg.get("scatter") or {})

    road_polys = [
        {
            "pts": [(float(p[0]), float(p[1])) for p in r.get("points") or []],
            "halfW": float(r.get("widthM", 3.6)) * 0.5,
            "rutSpacing": float(r.get("rutSpacingM", 0.0)),
            "rutDepth": float(r.get("rutDepthM", 0.045)),
        }
        for r in roads
        if len(r.get("points") or []) >= 2
    ]
    stream_specs = [
        {
            "pts": [(float(p[0]), float(p[1])) for p in st.get("points") or []],
            "halfW": float(st.get("halfWidthM", 2.55)),
            "depth": float(st.get("depthM", 1.55)),
            "waterZ": float(st.get("waterZ", -0.52)),
            "bendAmp": float(st.get("bendAmp", 0.45)),
            "bridgeT": float(st.get("bridgeT", -1.0)),
        }
        for st in streams
        if len(st.get("points") or []) >= 2
    ]

    def sample_stream(x: float, y: float) -> tuple[float, float, dict[str, Any] | None]:
        best_abs = 1e9
        best_sd = 1e9
        best_st = None
        for st in stream_specs:
            d, sgn, t = _dist_point_to_polyline(x, y, st["pts"])
            bend = st["bendAmp"] * math.sin(t * pi * 2.2 - 0.3)
            if st["bridgeT"] >= 0.0:
                bend *= 1.0 - 0.72 * math.exp(-((t - st["bridgeT"]) / 0.16) ** 2)
            sd = sgn - bend
            if abs(sd) < best_abs:
                best_abs = abs(sd)
                best_sd = sd
                best_st = st
        return best_abs, best_sd, best_st

    def sample_road(x: float, y: float) -> tuple[float, float]:
        best_d = 1e9
        best_rut = 0.0
        for r in road_polys:
            d, sgn, _ = _dist_point_to_polyline(x, y, r["pts"])
            norm_d = d / max(0.5, r["halfW"])
            if norm_d < best_d:
                best_d = norm_d
            if r["rutSpacing"] > 0.2 and d < r["halfW"] * 1.05:
                hr = r["rutSpacing"] * 0.5
                rl = math.exp(-((sgn - hr) / 0.18) ** 2)
                rr = math.exp(-((sgn + hr) / 0.18) ** 2)
                best_rut = max(best_rut, max(rl, rr) * r["rutDepth"])
        return best_d, best_rut

    def sample_stone(x: float, y: float) -> float:
        best = 0.0
        for sz in stone_zones:
            cx, cy = float(sz["center"][0]), float(sz["center"][1])
            rx, ry = float(sz.get("radiusXM", 2.5)), float(sz.get("radiusYM", 2.0))
            rot = math.radians(float(sz.get("rotDeg", 0.0)))
            dx, dy = x - cx, y - cy
            lx = dx * cos(-rot) - dy * sin(-rot)
            ly = dx * sin(-rot) + dy * cos(-rot)
            dist = math.hypot(lx / max(0.3, rx), ly / max(0.3, ry))
            if dist < 1.35:
                v = max(0.0, min(1.0, (1.35 - dist) / 0.65))
                best = max(best, v * v * (3.0 - 2.0 * v))
        return best

    def eval_height(x: float, y: float) -> tuple[float, float, float, float]:
        """返回 (z, road_mask, stone_mask, wet_mask)。"""
        st_abs, _, st_ref = sample_stream(x, y)
        road_norm, rut_dip = sample_road(x, y)
        stone_mask = sample_stone(x, y)

        # 微起伏自然林地基底
        z = 0.16 + 0.16 * math.sin(x * 0.20 + y * 0.17) + 0.08 * math.cos(x * 0.46 - y * 0.42)
        wet_mask = 0.0

        # 河谷深槽雕刻与湿岸过渡
        if st_ref is not None:
            hw = st_ref["halfW"]
            if st_abs < hw:
                u = st_abs / hw
                z = -st_ref["depth"] * ((1.0 - u * u) ** 1.2)
                wet_mask = 1.0
            elif st_abs < hw + 1.85:
                u = (st_abs - hw) / 1.85
                smooth_u = u * u * (3.0 - 2.0 * u)
                z = z * smooth_u + 0.02 * (1.0 - smooth_u)
                wet_mask = max(0.0, 1.0 - smooth_u * 1.15)

        # 道路压平 + 双车辙微凹
        road_mask = 0.0
        if road_norm < 1.35:
            t = max(0.0, min(1.0, (1.35 - road_norm) / 0.65))
            road_mask = t * t * (3.0 - 2.0 * t)
            if st_ref is None or st_abs > st_ref["halfW"] + 0.6:
                z = z * (1.0 - 0.80 * road_mask) + (0.08 - rut_dip) * road_mask

        # 建筑/茶棚/广场平地压平
        for fz in flat_zones:
            fx, fy, fr = float(fz["center"][0]), float(fz["center"][1]), float(fz.get("radiusM", 4.0))
            fd = math.hypot(x - fx, y - fy)
            if fd < fr:
                hf = max(0.0, 1.0 - fd / fr)
                z = z * (1.0 - 0.88 * hf) + float(fz.get("z", 0.06)) * (0.88 * hf)

        return z, road_mask, stone_mask, wet_mask

    # 1) 构建连续三层融合地形网格
    mesh = bpy.data.meshes.new("Suburb_Terrain_Mesh")
    bm = bmesh.new()
    verts_grid: list[list[Any]] = []
    masks_grid: list[list[tuple[float, float, float]]] = []

    for iy in range(grid_n + 1):
        v_row: list[Any] = []
        m_row: list[tuple[float, float, float]] = []
        wy = oy - span_y * 0.5 + (iy / grid_n) * span_y
        for ix in range(grid_n + 1):
            wx = ox - span_x * 0.5 + (ix / grid_n) * span_x
            wz, rm, sm, wm = eval_height(wx, wy)
            v_row.append(bm.verts.new((wx, wy, wz)))
            m_row.append((rm, sm, wm))
        verts_grid.append(v_row)
        masks_grid.append(m_row)

    bm.verts.ensure_lookup_table()
    for iy in range(grid_n):
        for ix in range(grid_n):
            bm.faces.new((
                verts_grid[iy][ix],
                verts_grid[iy][ix + 1],
                verts_grid[iy + 1][ix + 1],
                verts_grid[iy + 1][ix],
            ))
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True

    vcol = mesh.color_attributes.new(name="TerrainMask", type="BYTE_COLOR", domain="CORNER")
    idx_lookup = {}
    for iy in range(grid_n + 1):
        for ix in range(grid_n + 1):
            idx_lookup[iy * (grid_n + 1) + ix] = masks_grid[iy][ix]
    for loop in mesh.loops:
        rm, sm, wm = idx_lookup[loop.vertex_index]
        vcol.data[loop.index].color = (rm, sm, wm, 1.0)

    terrain_obj = bpy.data.objects.new("Suburb_Terrain", mesh)
    terrain_obj.data.materials.append(build_blended_terrain_material("Suburb_Terrain_BlendedPBR"))
    col_ground.objects.link(terrain_obj)
    mark_pass_role(terrain_obj, "ground")
    created: list[Any] = [terrain_obj]

    # 2) 为每条山溪构建真实流向水带 + 岸边白沫 FoamMask
    for si, st in enumerate(stream_specs, start=1):
        pts = st["pts"]
        p0, p1 = pts[0], pts[-1]
        flow_ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        mat_water = build_realistic_stream_material(f"Suburb_StreamWater_{si}", flow_angle_rad=flow_ang)

        w_mesh = bpy.data.meshes.new(f"Suburb_Stream_{si}_Mesh")
        wbm = bmesh.new()
        n_along = 64
        n_across = 14
        hw = st["halfW"] + 0.65
        wz = st["waterZ"]

        # 沿折线等距重采样中心点与法线
        w_rows: list[list[Any]] = []
        w_foams: list[list[float]] = []
        seg_lens = [math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) for k in range(len(pts) - 1)]
        tot_l = sum(seg_lens) or 1.0

        for ia in range(n_along + 1):
            t = ia / n_along
            target_s = t * tot_l
            acc = 0.0
            cx, cy, nx, ny = p0[0], p0[1], 0.0, 1.0
            for k, sl in enumerate(seg_lens):
                if acc + sl >= target_s or k == len(seg_lens) - 1:
                    u = max(0.0, min(1.0, (target_s - acc) / max(1e-6, sl)))
                    ax, ay = pts[k]
                    bx, by = pts[k + 1]
                    cx = ax + (bx - ax) * u
                    cy = ay + (by - ay) * u
                    nx = -(by - ay) / max(1e-6, sl)
                    ny = (bx - ax) / max(1e-6, sl)
                    break
                acc += sl
            bend = st["bendAmp"] * math.sin(t * pi * 2.2 - 0.3)
            if st["bridgeT"] >= 0.0:
                bend *= 1.0 - 0.72 * math.exp(-((t - st["bridgeT"]) / 0.16) ** 2)
            cx += nx * bend
            cy += ny * bend

            row_v: list[Any] = []
            row_f: list[float] = []
            for ic in range(n_across + 1):
                v_frac = (ic / n_across) * 2.0 - 1.0  # -1..1
                vx = cx + nx * (v_frac * hw)
                vy = cy + ny * (v_frac * hw)
                row_v.append(wbm.verts.new((vx, vy, wz)))
                # 靠岸处与河道急弯处写入更高白沫权重
                foam = max(0.0, min(1.0, (abs(v_frac) - 0.42) / 0.52))
                row_f.append(foam)
            w_rows.append(row_v)
            w_foams.append(row_f)

        wbm.verts.ensure_lookup_table()
        for ia in range(n_along):
            for ic in range(n_across):
                wbm.faces.new((w_rows[ia][ic], w_rows[ia][ic + 1], w_rows[ia + 1][ic + 1], w_rows[ia + 1][ic]))
        wbm.to_mesh(w_mesh)
        wbm.free()
        for poly in w_mesh.polygons:
            poly.use_smooth = True

        f_attr = w_mesh.color_attributes.new(name="FoamMask", type="BYTE_COLOR", domain="CORNER")
        f_lookup = {}
        for ia in range(n_along + 1):
            for ic in range(n_across + 1):
                f_lookup[ia * (n_across + 1) + ic] = w_foams[ia][ic]
        for loop in w_mesh.loops:
            fm = f_lookup[loop.vertex_index]
            f_attr.data[loop.index].color = (fm, fm, fm, 1.0)

        w_obj = bpy.data.objects.new(f"Suburb_Stream_{si}", w_mesh)
        w_obj.data.materials.append(mat_water)
        col_ground.objects.link(w_obj)
        mark_pass_role(w_obj, "ground")
        created.append(w_obj)

        # 3) CC0 照片扫描自然 3D 资产散布（溪石滚石、林下丰茂灌木/蕨类/青苔/野花、点睛野桃花树与阔叶古树）
    if scatter_cfg.get("enabled", True):
        lib = CC0AssetLibrary(scene)
        available_models = set((lib.reg.get("models") or {}).keys())

        def try_load(asset_id: str, **kwargs) -> str | None:
            if asset_id not in available_models:
                return None
            return lib.load(asset_id, **kwargs)

        rock_keys = [
            k for k in (
                try_load("boulder_01", alias="sub_rock_a", sat=0.56, val=0.56, tint_rgb=(0.40, 0.48, 0.39), tint_fac=0.34, target_max_dim=1.45),
                try_load("coast_rocks_01", alias="sub_rock_b", sat=0.54, val=0.52, tint_rgb=(0.38, 0.46, 0.38), tint_fac=0.36, target_max_dim=1.65),
                try_load("coast_rocks_02", alias="sub_rock_c", sat=0.52, val=0.54, tint_rgb=(0.42, 0.48, 0.40), tint_fac=0.32, target_max_dim=1.55),
                try_load("rock_07", alias="sub_rock_d", sat=0.55, val=0.55, tint_rgb=(0.40, 0.46, 0.38), tint_fac=0.32, target_max_dim=1.25),
            ) if k
        ]
        # 高密林下阔叶灌木 + 蕨类 + 青苔垫 + 草丛
        shrub_keys = [
            k for k in (
                try_load("fern_02", alias="sub_fern_a", sat=0.72, val=0.52, tint_rgb=(0.18, 0.34, 0.16), tint_fac=0.26, target_height=0.95),
                try_load("nettle_plant", alias="sub_nettle_a", sat=0.70, val=0.46, tint_rgb=(0.15, 0.30, 0.14), tint_fac=0.32, target_height=1.18),
                try_load("periwinkle_plant", alias="sub_peri_a", sat=0.68, val=0.48, tint_rgb=(0.16, 0.30, 0.15), tint_fac=0.30, target_height=1.08),
                try_load("grass_medium_01", alias="sub_grass_a", sat=0.68, val=0.50, tint_rgb=(0.20, 0.34, 0.15), tint_fac=0.28, target_height=0.75),
                try_load("moss_01", alias="sub_moss_a", sat=0.72, val=0.48, tint_rgb=(0.16, 0.30, 0.13), tint_fac=0.34, target_max_dim=1.45),
                try_load("celandine_01", alias="sub_cel_a", sat=0.70, val=0.56, target_height=0.62),
                try_load("flower_ursinia", alias="sub_flower_a", sat=0.74, val=0.62, target_height=0.60),
            ) if k
        ]
        # 林缘丰满大灌木团（控制蕨类高度避免像热带大芭蕉，贴合江南山林细腻尺度）
        bush_keys = [
            k for k in (
                try_load("periwinkle_plant", alias="sub_bush_peri", sat=0.64, val=0.42, tint_rgb=(0.13, 0.25, 0.12), tint_fac=0.38, target_height=1.55),
                try_load("nettle_plant", alias="sub_bush_nettle", sat=0.64, val=0.40, tint_rgb=(0.12, 0.24, 0.11), tint_fac=0.38, target_height=1.65),
                try_load("fern_02", alias="sub_bush_fern", sat=0.68, val=0.45, tint_rgb=(0.14, 0.28, 0.13), tint_fac=0.34, target_height=0.92),
            ) if k
        ]
        tree_green_keys = [
            k for k in (
                try_load("island_tree_01", alias="sub_tree_green", sat=0.62, val=0.44, tint_rgb=(0.14, 0.26, 0.13), tint_fac=0.42, target_height=6.6),
            ) if k
        ]
        blossom_key = try_load(
            "island_tree_01",
            alias="sub_blossom_peach",
            hue=0.5,
            sat=0.48,
            val=0.86,
            tint_rgb=(0.94, 0.72, 0.76),
            tint_fac=0.68,
            target_height=5.2,
        )

        def is_avoided(x: float, y: float, extra_pad: float = 0.0) -> bool:
            for ax, ay, ar in avoid_circles:
                if math.hypot(x - ax, y - ay) < ar + extra_pad:
                    return True
            return False

        # 3a) 沿山溪两岸密布青苔溪石（对标 B01-v1.png 层次丰厚的溪岸乱石）
        if rock_keys and stream_specs:
            boulder_count = int(scatter_cfg.get("streamBoulders", 58))
            for st in stream_specs:
                pts = st["pts"]
                seg_lens = [math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) for k in range(len(pts) - 1)]
                tot_l = sum(seg_lens) or 1.0
                for _ in range(boulder_count):
                    t = rng.uniform(0.03, 0.97)
                    if st["bridgeT"] >= 0.0 and abs(t - st["bridgeT"]) < 0.09:
                        continue
                    target_s = t * tot_l
                    acc = 0.0
                    cx, cy, nx, ny = pts[0][0], pts[0][1], 0.0, 1.0
                    for k, sl in enumerate(seg_lens):
                        if acc + sl >= target_s or k == len(seg_lens) - 1:
                            u = max(0.0, min(1.0, (target_s - acc) / max(1e-6, sl)))
                            ax, ay = pts[k]
                            bx, by = pts[k + 1]
                            cx, cy = ax + (bx - ax) * u, ay + (by - ay) * u
                            nx, ny = -(by - ay) / max(1e-6, sl), (bx - ax) / max(1e-6, sl)
                            break
                        acc += sl
                    bend = st["bendAmp"] * math.sin(t * pi * 2.2 - 0.3)
                    side = rng.choice((-1.0, 1.0))
                    lat = side * (st["halfW"] + rng.uniform(-0.45, 0.95))
                    rx = cx + nx * (bend + lat)
                    ry = cy + ny * (bend + lat)
                    road_n, _ = sample_road(rx, ry)
                    if road_n < 1.15 or is_avoided(rx, ry, 0.4):
                        continue
                    rz, _, _, _ = eval_height(rx, ry)
                    sc = rng.uniform(0.65, 1.48)
                    spawned = lib.spawn(
                        rng.choice(rock_keys),
                        col_scatter,
                        (rx, ry, rz - 0.16),
                        rot_z=rng.uniform(0.0, 2.0 * pi),
                        scale=(sc * rng.uniform(0.9, 1.2), sc * rng.uniform(0.85, 1.15), sc * rng.uniform(0.7, 1.05)),
                    )
                    for o in spawned:
                        mark_pass_role(o, "structure")

        # 3b) 林下灌木 / 蕨类 / 青苔 / 野花高密散布（自动避开官道与河道）
        if shrub_keys:
            shrub_count = int(scatter_cfg.get("shrubCount", 520))
            sc_bounds = scatter_cfg.get("bounds") or [ox - span_x * 0.36, oy - span_y * 0.36, ox + span_x * 0.36, oy + span_y * 0.36]
            smin_x, smin_y, smax_x, smax_y = [float(v) for v in sc_bounds]
            for _ in range(shrub_count):
                px = rng.uniform(smin_x, smax_x)
                py = rng.uniform(smin_y, smax_y)
                road_n, _ = sample_road(px, py)
                st_abs, _, st_ref = sample_stream(px, py)
                if road_n < 1.12 or is_avoided(px, py, 0.45):
                    continue
                if st_ref is not None and st_abs < st_ref["halfW"] + 0.95:
                    continue
                pz, _, _, _ = eval_height(px, py)
                use_bush = bool(bush_keys) and road_n > 1.55 and rng.random() < 0.36
                key_pick = rng.choice(bush_keys) if use_bush else rng.choice(shrub_keys)
                sc = rng.uniform(0.85, 1.38)
                spawned = lib.spawn(
                    key_pick,
                    col_scatter,
                    (px, py, pz - 0.06),
                    rot_z=rng.uniform(0.0, 2.0 * pi),
                    scale=sc,
                )
                for o in spawned:
                    mark_pass_role(o, "structure")

        # 3c) 显式点位桃梅花树与阔叶山林乔木（纯 JSON 配置精准构图，对标 B01-v1.png）
        for tp in scatter_cfg.get("blossomTrees") or []:
            if not blossom_key:
                continue
            tx, ty = float(tp["pos"][0]), float(tp["pos"][1])
            tz, _, _, _ = eval_height(tx, ty)
            sc = float(tp.get("scale", 1.0))
            spawned = lib.spawn(
                blossom_key,
                col_scatter,
                (tx, ty, tz - 0.08),
                rot_z=math.radians(float(tp.get("rotDeg", rng.uniform(0, 360)))),
                scale=sc,
            )
            for o in spawned:
                mark_pass_role(o, "structure")

        for tp in scatter_cfg.get("forestTrees") or []:
            if not tree_green_keys:
                continue
            tx, ty = float(tp["pos"][0]), float(tp["pos"][1])
            tz, _, _, _ = eval_height(tx, ty)
            sc = float(tp.get("scale", 1.0))
            spawned = lib.spawn(
                rng.choice(tree_green_keys),
                col_scatter,
                (tx, ty, tz - 0.08),
                rot_z=math.radians(float(tp.get("rotDeg", rng.uniform(0, 360)))),
                scale=sc,
            )
            for o in spawned:
                mark_pass_role(o, "structure")

    return created
