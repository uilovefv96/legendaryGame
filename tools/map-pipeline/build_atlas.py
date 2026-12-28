"""Legendary Online 通用大区整图零接缝合烘构建器（数据驱动，严格对齐 world-contract.json）。

将 `legendary.city.atlas.v1`（例如 `recipes/city-atlas.json`）登记的所有子区域纯 JSON 配方，
依据各自精确反投影的 `atlasCenterWorldM` 偏移，一次性合装进同一个连续 3D Blender 场景中：
1. 铺设全城统一连续青石地坪 + 各区街道条带 / 车辙石槽 / 墙根野草 + 全部建筑 / 地标 / 古槐 / 树荫代理；
2. 用唯一 45° 斜视正交相机（含四周 overlap 安全边）一次性 Cycles OptiX 渲染整幅 beauty / height / light；
3. 按各区域在总图中的 `pixelBounds` 精确裁切分发到各自发布目录（`scene.webp` + `chunks/c*_r*_*` + `region.meta.json`），
   从物理根源彻底消灭相邻区域之间的拼接裁切线与光影断层，同时 100% 保持单区与全城 `region.meta.json` 兼容。

用法（通过 cli.mjs 调用）：
  node tools/map-pipeline/cli.mjs build-city --unified --samples 48 --save-blend
"""
from __future__ import annotations

import copy
import json
import math
import random
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from build_region import (  # noqa: E402
    _normalize_building_derived_data,
    _resolve_building_recipe_file,
    _sha256_json_fallback,
    assemble_region_meta,
    build_region_ground,
    build_region_material_library,
    build_scale_mannequins,
    collect_region_feature_specs,
    compute_region_render_spec,
    reset_and_setup_cycles,
    setup_region_lighting,
)
from kit.assets_root import ASSETS_ROOT  # noqa: E402
from kit.building_kit import (  # noqa: E402
    assemble_building_from_recipe,
    assemble_city_feature,
    build_city_material_palette,
    load_building_catalog,
    load_building_recipe,
)
from kit.contract import (  # noqa: E402
    get_contract_metrics,
    load_contract,
    mark_pass_role,
    setup_contract_camera,
    sha256_file,
    slice_region_to_chunks,
)
from kit.render_passes import render_controlnet_and_25d_passes  # noqa: E402


def _offset_ground_cfg(ground_cfg: dict[str, Any], ox: float, oy: float) -> dict[str, Any]:
    """将区域地面配置中的街道条带、车辙石槽、墙根野草与路缘平移到整图世界坐标。"""
    out = copy.deepcopy(ground_cfg or {})
    for strip in out.get("streetStrips") or []:
        c = strip.get("center") or [0.0, 0.0]
        strip["center"] = [float(c[0]) + ox, float(c[1]) + oy]
    for curb in out.get("curbs") or []:
        if "center" in curb and isinstance(curb.get("center"), (list, tuple)):
            c = curb["center"]
            curb["center"] = [float(c[0]) + ox, float(c[1]) + oy]
        else:
            s = curb.get("start") or [0.0, 0.0]
            e = curb.get("end") or [0.0, 0.0]
            curb["start"] = [float(s[0]) + ox, float(s[1]) + oy]
            curb["end"] = [float(e[0]) + ox, float(e[1]) + oy]
    for rut in out.get("wheelRuts") or []:
        c = rut.get("center") or [0.0, 0.0]
        rut["center"] = [float(c[0]) + ox, float(c[1]) + oy]
    for weed in out.get("wallWeeds") or []:
        s = weed.get("start") or [0.0, 0.0]
        e = weed.get("end") or [0.0, 0.0]
        weed["start"] = [float(s[0]) + ox, float(s[1]) + oy]
        weed["end"] = [float(e[0]) + ox, float(e[1]) + oy]
    for zone in out.get("terrainZones") or []:
        c = zone.get("center") or [0.0, 0.0]
        zone["center"] = [float(c[0]) + ox, float(c[1]) + oy]
    return out


def _shift_derived_to_local(derived: dict[str, list[dict[str, Any]]], ox: float, oy: float) -> dict[str, list[dict[str, Any]]]:
    """将在整图世界坐标中装配导出的 blocks/landmarks/junctions/atmosphereZones 归零回单区局部世界坐标。"""
    out = copy.deepcopy(derived)
    for blk in out.get("blocks") or []:
        blk["points"] = [[round(float(p[0]) - ox, 4), round(float(p[1]) - oy, 4)] for p in blk.get("points") or []]
    for lm in out.get("landmarks") or []:
        lm["x"] = round(float(lm["x"]) - ox, 4)
        lm["y"] = round(float(lm["y"]) - oy, 4)
        if isinstance(lm.get("doorWorld"), list) and len(lm["doorWorld"]) >= 2:
            lm["doorWorld"] = [round(float(lm["doorWorld"][0]) - ox, 4), round(float(lm["doorWorld"][1]) - oy, 4)]
    for j in out.get("junctions") or []:
        j["x"] = round(float(j["x"]) - ox, 4)
        j["y"] = round(float(j["y"]) - oy, 4)
    for atm in out.get("atmosphereZones") or []:
        atm["x"] = round(float(atm["x"]) - ox, 4)
        atm["y"] = round(float(atm["y"]) - oy, 4)
    return out


def _shift_eave_bounds_to_local(eave_bounds: dict[str, Any] | None, ox: float, oy: float) -> dict[str, Any] | None:
    if not isinstance(eave_bounds, dict):
        return eave_bounds
    eb = copy.deepcopy(eave_bounds)
    for key in ("minX", "maxX"):
        if key in eb:
            eb[key] = round(float(eb[key]) - ox, 4)
    for key in ("minY", "maxY"):
        if key in eb:
            eb[key] = round(float(eb[key]) - oy, 4)
    if isinstance(eb.get("corners"), list):
        eb["corners"] = [[round(float(c[0]) - ox, 4), round(float(c[1]) - oy, 4)] for c in eb["corners"]]
    return eb


def _point_in_poly_2d(px: float, py: float, poly: list[list[float]], pad: float = 0.0) -> bool:
    """2D 凸多边形包含判定（含安全外扩 pad），用于装饰摆件严格避让建筑与桥面。"""
    n = len(poly)
    if n < 3:
        return False
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    sign = 1.0 if area >= 0.0 else -1.0
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        ex, ey = x2 - x1, y2 - y1
        length = math.hypot(ex, ey)
        if length < 1e-9:
            continue
        nx, ny = (-ey / length) * sign, (ex / length) * sign
        if (px - x1) * nx + (py - y1) * ny < -pad:
            return False
    return True


def _build_stone_lantern_prop(
    col: Any,
    name: str,
    wx: float,
    wy: float,
    z_base: float,
    stone_mat: Any,
    glow_mat: Any,
) -> Any:
    """在河岸/广场转角生成低面数精雕古风石灯笼（仅视觉点缀，无碰撞阻挡）。"""
    from kit.arch_modules import Parts

    p = Parts()
    p.box((wx, wy, z_base + 0.14), (0.52, 0.52, 0.28), stone_mat)
    p.box((wx, wy, z_base + 0.62), (0.24, 0.24, 0.72), stone_mat)
    p.box((wx, wy, z_base + 1.04), (0.44, 0.44, 0.14), stone_mat)
    p.box((wx, wy, z_base + 1.24), (0.30, 0.30, 0.28), glow_mat)
    p.box((wx, wy, z_base + 1.44), (0.58, 0.58, 0.14), stone_mat)
    p.box((wx, wy, z_base + 1.56), (0.32, 0.32, 0.12), stone_mat)
    obj = p.flush(name, col, bevel=0.015, smooth=False)
    mark_pass_role(obj, "structure")
    return obj


def _build_tea_bench_cluster(
    col: Any,
    name: str,
    wx: float,
    wy: float,
    rot_rad: float,
    stone_mat: Any,
    wood_mat: Any,
) -> Any:
    """在茶肆/广场边缘安全空位点缀古风石桌石凳与陶缸微景。"""
    from mathutils import Matrix
    from kit.arch_modules import Parts

    xf = Matrix.Translation((wx, wy, 0.0)) @ Matrix.Rotation(rot_rad, 4, "Z")
    p = Parts(xf)
    # 中心圆感方石桌 + 两侧长凳
    p.box((0.0, 0.0, 0.34), (0.34, 0.34, 0.68), stone_mat)
    p.box((0.0, 0.0, 0.72), (0.96, 0.96, 0.10), stone_mat)
    for sy in (-0.78, 0.78):
        p.box((0.0, sy, 0.22), (0.86, 0.28, 0.08), wood_mat)
        for sx in (-0.30, 0.30):
            p.box((sx, sy, 0.11), (0.10, 0.24, 0.22), wood_mat)
    obj = p.flush(name, col, bevel=0.012, smooth=False)
    mark_pass_role(obj, "structure")
    return obj


def _dress_city_organic_scenery(
    scene: Any,
    col_ground: Any,
    col_props: Any,
    region_meta_inputs: list[dict[str, Any]],
    *,
    include_recipe_canals: bool = True,
    global_water_cfg: dict[str, Any] | None = None,
    mats: dict[str, Any] | None = None,
) -> None:
    """为主城整图合烘叠加有机生态细节：混元 3D 精模（拴马桩/青石狮）、Poly Haven CC0 苔石/蕨草/垂柳、石灯与茶凳。

    所有摆件均做严格安全避让（避开全部建筑/桥面占地多边形、路点、出生点与门洞锚点），仅做视觉柔化，不产生额外碰撞。
    """
    import bpy
    from mathutils import Vector
    from kit.asset_loader import get_or_create_asset_library
    from kit.pbr_materials import build_pbr_material, build_realistic_stream_material

    lib = get_or_create_asset_library(scene)
    rng = random.Random(20261228)

    # 1) 预加载 Poly Haven CC0 3D 植被/苔石与混元 3D 精模（缺失时单项跳过，不阻塞）
    cc0_keys: dict[str, str] = {}
    for aid, alias, kw in (
        ("fern_02", "city_cc0_fern", {"sat": 0.68, "val": 0.62, "target_height": 0.44}),
        ("grass_medium_01", "city_cc0_grass", {"sat": 0.65, "val": 0.64, "target_height": 0.34}),
        ("moss_01", "city_cc0_moss", {"sat": 0.68, "val": 0.58, "target_max_dim": 0.68}),
        ("boulder_01", "city_cc0_boulder", {"sat": 0.55, "val": 0.66, "target_max_dim": 0.78}),
        ("coast_rocks_01", "city_cc0_rock", {"sat": 0.54, "val": 0.65, "target_max_dim": 1.15}),
        ("flower_ursinia", "city_cc0_flower", {"sat": 0.72, "val": 0.74, "target_height": 0.36}),
        ("island_tree_01", "city_cc0_willow", {"sat": 0.72, "val": 0.64, "target_height": 6.4}),
    ):
        try:
            cc0_keys[aid] = lib.load(aid, alias=alias, **kw)
        except Exception:
            pass

    hy_hitching: str | None = None
    hy_lion: str | None = None
    try:
        hy_hitching = lib.load_hunyuan_glb(
            "prop-hitching-post-v1",
            alias="hy_city_hitching_post",
            target_height=1.52,
            decimate_ratio=0.04,
            hue=0.50,
            sat=0.56,
            val=0.72,
        )
    except Exception:
        hy_hitching = None
    try:
        hy_lion = lib.load_hunyuan_glb(
            "prop-stone-lion-v1",
            alias="hy_city_guard_lion",
            target_height=1.18,
            decimate_ratio=0.04,
            hue=0.50,
            sat=0.55,
            val=0.72,
        )
    except Exception:
        hy_lion = None

    # 收集全城全部可通行关键锚点（门洞、路点、出生点）与建筑/桥梁占地多边形（世界坐标）
    avoid_pts: list[tuple[float, float]] = []
    avoid_polys: list[list[list[float]]] = []
    bridge_centers: list[tuple[float, float, float]] = []
    for item in region_meta_inputs:
        ox, oy = float(item["entry"]["atlasCenterWorldM"][0]), float(item["entry"]["atlasCenterWorldM"][1])
        recipe = item["recipe"]
        for j in recipe.get("junctions") or []:
            avoid_pts.append((float(j["x"]) + ox, float(j["y"]) + oy))
        for sp in recipe.get("spawns") or []:
            avoid_pts.append((float(sp["x"]) + ox, float(sp["y"]) + oy))
        for lm in item.get("derived_landmarks") or []:
            avoid_pts.append((float(lm["x"]) + ox, float(lm["y"]) + oy))
        for blk in item.get("derived_blocks") or []:
            pts = blk.get("points") or []
            if len(pts) >= 3:
                avoid_polys.append([[float(p[0]) + ox, float(p[1]) + oy] for p in pts])
        for fsum in item.get("feature_summaries") or []:
            if "bridge" in str(fsum.get("kind") or "") or "bridge" in str(fsum.get("instanceId") or ""):
                fp = fsum.get("pos") or [0.0, 0.0]
                bridge_centers.append((float(fp[0]) + ox, float(fp[1]) + oy, 6.2))

    def is_safe_decor_pt(wx: float, wy: float, min_dist: float = 1.65, poly_pad: float = 0.45) -> bool:
        d2 = min_dist * min_dist
        for ax, ay in avoid_pts:
            if (wx - ax) ** 2 + (wy - ay) ** 2 < d2:
                return False
        for bx, by, br in bridge_centers:
            if (wx - bx) ** 2 + (wy - by) ** 2 < br * br:
                return False
        for poly in avoid_polys:
            if _point_in_poly_2d(wx, wy, poly, pad=poly_pad):
                return False
        return True

    # 1.5) 沿全局主运河两岸补厚生态：垂柳、苔石、蕨草、野花与河岸暖光石灯（彻底告别裸岸）
    spawned_bank_willows = 0
    spawned_lanterns = 0
    spawned_benches = 0
    if global_water_cfg:
        gpts = global_water_cfg.get("points") or []
        gw = max(2.8, float(global_water_cfg.get("widthM", 5.2)))
        stone_m = (mats or {}).get("stone_cap")
        glow_m = (mats or {}).get("lantern")
        if len(gpts) >= 2:
            cum_dist = 0.0
            next_willow_dist = 5.5
            next_lantern_dist = 7.0
            for si in range(len(gpts) - 1):
                p0 = Vector((float(gpts[si][0]), float(gpts[si][1]), 0.0))
                p1 = Vector((float(gpts[si + 1][0]), float(gpts[si + 1][1]), 0.0))
                seg = p1 - p0
                seg_len = seg.length
                if seg_len < 0.5:
                    continue
                perp = Vector((-seg.y / seg_len, seg.x / seg_len, 0.0))
                n_steps = max(4, int(seg_len / 2.2))
                for k in range(n_steps):
                    frac = (k + 0.5) / n_steps
                    cur_d = cum_dist + frac * seg_len
                    center_p = p0.lerp(p1, frac)
                    # 仅在整城主画幅周边（world ∈ [-52, 52]）布置，避免画外浪费
                    if abs(center_p.x) > 52.0 or abs(center_p.y) > 52.0:
                        continue
                    for side in (-1.0, 1.0):
                        bank_edge = center_p + perp * (side * (gw * 0.5 + rng.uniform(0.68, 1.25)))
                        if not is_safe_decor_pt(bank_edge.x, bank_edge.y, min_dist=1.8, poly_pad=0.55):
                            continue
                        for aid, sc_range, prob in (
                            ("coast_rocks_01", (0.55, 0.92), 0.52),
                            ("fern_02", (0.72, 1.18), 0.72),
                            ("grass_medium_01", (0.70, 1.15), 0.78),
                            ("flower_ursinia", (0.55, 0.88), 0.28),
                        ):
                            if aid in cc0_keys and rng.random() < prob:
                                for ob in lib.spawn(
                                    cc0_keys[aid],
                                    col_props,
                                    (bank_edge.x + rng.uniform(-0.32, 0.32), bank_edge.y + rng.uniform(-0.32, 0.32), 0.02),
                                    rot_z=rng.uniform(0.0, 6.28),
                                    scale=rng.uniform(*sc_range),
                                ):
                                    mark_pass_role(ob, "structure")

                    # 沿运河交替在左右岸放置探水垂柳（避开建筑、桥面与主通道）
                    if "island_tree_01" in cc0_keys and cur_d >= next_willow_dist:
                        side = 1.0 if (spawned_bank_willows % 2 == 0) else -1.0
                        tp = center_p + perp * (side * (gw * 0.5 + 1.55))
                        if is_safe_decor_pt(tp.x, tp.y, min_dist=2.4, poly_pad=1.25):
                            for ob in lib.spawn(
                                cc0_keys["island_tree_01"],
                                col_props,
                                (tp.x, tp.y, 0.0),
                                rot_z=rng.uniform(0.0, 6.28),
                                scale=rng.uniform(0.76, 0.96),
                            ):
                                mark_pass_role(ob, "structure")
                            spawned_bank_willows += 1
                            next_willow_dist = cur_d + 9.5

                    # 沿运河青石驳岸帽顶放置古风石灯笼
                    if stone_m is not None and glow_m is not None and cur_d >= next_lantern_dist:
                        side = -1.0 if (spawned_lanterns % 2 == 0) else 1.0
                        lp = center_p + perp * (side * (gw * 0.5 + 0.52))
                        if is_safe_decor_pt(lp.x, lp.y, min_dist=2.0, poly_pad=0.65):
                            _build_stone_lantern_prop(
                                col_props,
                                f"CityCanal_StoneLantern_{spawned_lanterns:02d}",
                                lp.x,
                                lp.y,
                                0.42,
                                stone_m,
                                glow_m,
                            )
                            spawned_lanterns += 1
                            next_lantern_dist = cur_d + 11.5
                cum_dist += seg_len

    # 2) 构建可选穿城水渠（青石驳岸 + 动态反光水面 + 沿河垂柳/苔石/蕨草）
    water_mat = None
    bank_mat = None
    for item in region_meta_inputs:
        ox, oy = float(item["entry"]["atlasCenterWorldM"][0]), float(item["entry"]["atlasCenterWorldM"][1])
        canals = ((item["recipe"].get("ground") or {}).get("waterCanals")) or []
        if not include_recipe_canals:
            canals = []
        if not canals:
            continue
        if water_mat is None:
            try:
                water_mat = build_realistic_stream_material()
                bank_mat = build_pbr_material("City_Canal_MossyBank", "mossy_stone_wall", scale=0.42, sat=0.64, val=0.62, moss_strength=0.35)
            except Exception:
                water_mat = None
        for ci, canal in enumerate(canals):
            pts = canal.get("points") or []
            if len(pts) < 2:
                continue
            width_m = float(canal.get("widthM", 3.6))
            # 折线运河按相邻点逐段铺设，避免只渲染首段导致整城水系断裂。
            for si in range(len(pts) - 1):
                p0 = Vector((float(pts[si][0]) + ox, float(pts[si][1]) + oy, 0.0))
                p1 = Vector((float(pts[si + 1][0]) + ox, float(pts[si + 1][1]) + oy, 0.0))
                seg = p1 - p0
                seg_len = seg.length
                if seg_len < 0.5:
                    continue
                mid = (p0 + p1) * 0.5
                ang = math.atan2(seg.y, seg.x)
                perp = Vector((-seg.y / seg_len, seg.x / seg_len, 0.0))

                # 水面条带（标记 ground 角色）
                bpy.ops.mesh.primitive_plane_add(size=1.0, location=(mid.x, mid.y, 0.045))
                w_obj = bpy.context.active_object
                w_obj.name = f"CityCanalWater_{item['entry']['code']}_{ci}_{si}"
                w_obj.scale = (seg_len, width_m, 1.0)
                w_obj.rotation_euler = (0.0, 0.0, ang)
                if water_mat is not None:
                    w_obj.data.materials.append(water_mat)
                for c in list(w_obj.users_collection):
                    c.objects.unlink(w_obj)
                col_ground.objects.link(w_obj)
                mark_pass_role(w_obj, "ground")

                # 两侧青石驳岸护堤 + 苔石/蕨草/垂柳
                for side in (-1.0, 1.0):
                    b_mid = mid + perp * (side * (width_m * 0.5 + 0.28))
                    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(b_mid.x, b_mid.y, 0.24))
                    b_obj = bpy.context.active_object
                    b_obj.name = f"CityCanalBank_{item['entry']['code']}_{ci}_{si}_{int(side)}"
                    b_obj.scale = (seg_len + 0.4, 0.56, 0.48)
                    b_obj.rotation_euler = (0.0, 0.0, ang)
                    if bank_mat is not None:
                        b_obj.data.materials.append(bank_mat)
                    for c in list(b_obj.users_collection):
                        c.objects.unlink(b_obj)
                    col_props.objects.link(b_obj)
                    mark_pass_role(b_obj, "structure")

                    # 沿驳岸点缀苔石与蕨草，彻底打破直岸感
                    n_rocks = max(3, int(seg_len / 2.2))
                    for rk in range(n_rocks):
                        frac = (rk + 0.5) / n_rocks
                        rp = p0.lerp(p1, frac) + perp * (side * (width_m * 0.5 + rng.uniform(0.18, 0.62)))
                        if not is_safe_decor_pt(rp.x, rp.y, min_dist=1.3):
                            continue
                        for aid, sc_range in (("coast_rocks_01", (0.55, 0.95)), ("fern_02", (0.7, 1.15)), ("grass_medium_01", (0.65, 1.1))):
                            if aid in cc0_keys and (aid != "coast_rocks_01" or rk % 2 == 0):
                                for ob in lib.spawn(
                                cc0_keys[aid],
                                col_props,
                                (rp.x + rng.uniform(-0.28, 0.28), rp.y + rng.uniform(-0.28, 0.28), 0.02),
                                rot_z=rng.uniform(0.0, 6.28),
                                scale=rng.uniform(*sc_range),
                                ):
                                    mark_pass_role(ob, "structure")

                # 岸边点缀 1 株探水垂柳/古树
                if "island_tree_01" in cc0_keys:
                    tp = p0.lerp(p1, 0.35) + perp * (width_m * 0.5 + 1.15)
                    if is_safe_decor_pt(tp.x, tp.y, min_dist=1.6):
                        for ob in lib.spawn(cc0_keys["island_tree_01"], col_props, (tp.x, tp.y, 0.0), rot_z=ang + 0.6, scale=0.82):
                            mark_pass_role(ob, "structure")

    # 3) 全城建筑四角柔化（CC0 苔石/蕨草/野花）+ 客栈/茶肆/城门前混元拴马桩 + 礼制大殿混元青石狮
    spawned_hitching = 0
    spawned_lions = 0
    spawned_foliage = 0
    for item in region_meta_inputs:
        ox, oy = float(item["entry"]["atlasCenterWorldM"][0]), float(item["entry"]["atlasCenterWorldM"][1])
        for bsum in item["building_summaries"]:
            eb = bsum.get("eaveBounds")
            if not isinstance(eb, dict):
                continue
            corners = eb.get("corners") or []
            for ci, c_pt in enumerate(corners):
                wx, wy = float(c_pt[0]) + ox, float(c_pt[1]) + oy
                if not is_safe_decor_pt(wx, wy, min_dist=1.75):
                    continue
                if rng.random() > 0.58:
                    continue
                pick = ("fern_02", "grass_medium_01", "moss_01", "boulder_01")[ci % 4]
                if pick in cc0_keys:
                    for ob in lib.spawn(
                        cc0_keys[pick],
                        col_props,
                        (wx + rng.uniform(-0.25, 0.25), wy + rng.uniform(-0.25, 0.25), 0.0),
                        rot_z=rng.uniform(0.0, 6.28),
                        scale=rng.uniform(0.55, 0.92),
                    ):
                        mark_pass_role(ob, "structure")
                        spawned_foliage += 1
                if "flower_ursinia" in cc0_keys and rng.random() < 0.25:
                    for ob in lib.spawn(
                        cc0_keys["flower_ursinia"],
                        col_props,
                        (wx + rng.uniform(-0.35, 0.35), wy + rng.uniform(-0.35, 0.35), 0.0),
                        rot_z=rng.uniform(0.0, 6.28),
                        scale=rng.uniform(0.55, 0.85),
                    ):
                        mark_pass_role(ob, "structure")
                        spawned_foliage += 1

            # 客栈/茶肆外侧角放置混元 3D 拴马桩（prop-hitching-post-v1）
            rec_id = str(bsum.get("recipe") or "")
            if hy_hitching and rec_id in ("kezhan_inn", "chaguan_shop") and corners:
                hp_c = corners[0]
                hx, hy = float(hp_c[0]) + ox, float(hp_c[1]) + oy
                if is_safe_decor_pt(hx, hy, min_dist=1.55):
                    for ob in lib.spawn(
                        hy_hitching,
                        col_props,
                        (hx, hy, 0.0),
                        rot_z=math.radians(float(bsum.get("rotDeg", 0.0))),
                        scale=0.92,
                    ):
                        mark_pass_role(ob, "structure")
                        spawned_hitching += 1

            # 广场北侧承宣阁与钱庄门阶两侧外角放置混元 3D 青石狮（prop-stone-lion-v1）
            if hy_lion and rec_id == "qianzhuang_bank" and len(corners) >= 2:
                for side_idx in (0, 1):
                    lc = corners[side_idx]
                    lx, ly = float(lc[0]) + ox, float(lc[1]) + oy
                    if is_safe_decor_pt(lx, ly, min_dist=1.5):
                        for ob in lib.spawn(
                            hy_lion,
                            col_props,
                            (lx, ly, 0.0),
                            rot_z=math.radians(float(bsum.get("rotDeg", 0.0)) + (15.0 if side_idx == 0 else -15.0)),
                            scale=0.85,
                        ):
                            mark_pass_role(ob, "structure")
                            spawned_lions += 1

            # 客栈/茶肆外侧安全空位点缀石桌木凳
            stone_m = (mats or {}).get("stone_cap")
            wood_m = (mats or {}).get("old_wood")
            if stone_m is not None and wood_m is not None and rec_id in ("kezhan_inn", "chaguan_shop") and len(corners) >= 3:
                tc = corners[2]
                tx, ty = float(tc[0]) + ox, float(tc[1]) + oy
                rot_r = math.radians(float(bsum.get("rotDeg", 0.0)))
                tx_out = tx + math.cos(rot_r) * 1.45
                ty_out = ty + math.sin(rot_r) * 1.45
                if is_safe_decor_pt(tx_out, ty_out, min_dist=2.2, poly_pad=0.95):
                    _build_tea_bench_cluster(
                        col_props,
                        f"CityTeaBench_{spawned_benches:02d}",
                        tx_out,
                        ty_out,
                        rot_r,
                        stone_m,
                        wood_m,
                    )
                    spawned_benches += 1

    print(
        f"[build_atlas] 主城有机生态布景完成: CC0 植被苔石={spawned_foliage}, 沿河垂柳={spawned_bank_willows}, "
        f"河岸石灯={spawned_lanterns}, 茶桌石凳={spawned_benches}, "
        f"混元拴马桩={spawned_hitching}, 混元青石狮={spawned_lions}"
    )


def _build_global_city_water_system(
    scene: Any,
    col_ground: Any,
    col_props: Any,
    water_cfg: dict[str, Any] | None,
) -> None:
    """按整城世界坐标一次性铺设连续主运河。

    主城水系不能再由 84m 区块各自画一段。该函数使用 atlas 配方中的全局曲线，
    每个相邻点都生成下凹河床、水面和两侧驳岸，因此跨区不会出现断缝，也不会把
    水路错误地送进东门城门洞。
    """
    if not water_cfg:
        return
    import bpy
    from mathutils import Vector
    from kit.pbr_materials import build_pbr_material, build_realistic_stream_material

    points = water_cfg.get("points") or []
    if len(points) < 2:
        return
    width_m = max(2.8, float(water_cfg.get("widthM", 5.2)))
    bed_z = float(water_cfg.get("bedZM", -0.32))
    # 连续地坪顶面位于 Z=0；河床仍下凹，但水面必须高于地坪才能在整图烘焙中可见。
    # 旧默认值 -0.12 会被 Ground_Base 完全遮住，造成“配置有运河、画面无水”的假完成。
    water_z = float(water_cfg.get("waterZM", 0.065))
    bank_h = max(0.28, float(water_cfg.get("bankHeightM", 0.52)))
    try:
        water_mat = build_realistic_stream_material()
        bank_mat = build_pbr_material(
            "Linchuan_Canal_Bank", "mossy_cobblestone", scale=0.38,
            sat=0.58, val=0.72, moss_strength=0.24,
        )
        bed_mat = build_pbr_material(
            "Linchuan_Canal_Bed", "stone_tiles_02", scale=0.52,
            sat=0.34, val=0.52, moss_strength=0.18,
        )
    except Exception:
        water_mat = bank_mat = bed_mat = None

    # 先按整条折线生成一张连续水面网格。逐段 primitive_plane 会在每个拐点留下
    # 矩形接缝，视觉上像十几块蓝布；这里用相邻点法线平均形成真正连续的河面带。
    water_verts: list[tuple[float, float, float]] = []
    water_faces: list[tuple[int, int, int, int]] = []
    center_points = [Vector((float(p[0]), float(p[1]), 0.0)) for p in points]
    for pi, center in enumerate(center_points):
        prev_p = center_points[max(0, pi - 1)]
        next_p = center_points[min(len(center_points) - 1, pi + 1)]
        tangent = next_p - prev_p
        if tangent.length < 1e-4:
            tangent = Vector((1.0, 0.0, 0.0))
        tangent.normalize()
        perp = Vector((-tangent.y, tangent.x, 0.0))
        left = center + perp * (width_m * 0.5)
        right = center - perp * (width_m * 0.5)
        water_verts.extend([(left.x, left.y, water_z), (right.x, right.y, water_z)])
    for pi in range(len(center_points) - 1):
        base = pi * 2
        water_faces.append((base, base + 1, base + 3, base + 2))
    water_mesh = bpy.data.meshes.new("Linchuan_GlobalCanalWater_Mesh")
    water_mesh.from_pydata(water_verts, [], water_faces)
    water_mesh.update()
    water = bpy.data.objects.new("Linchuan_GlobalCanalWater_Continuous", water_mesh)
    col_ground.objects.link(water)
    if water_mat is not None:
        water.data.materials.append(water_mat)
    mark_pass_role(water, "ground")

    # 构造真正连续无断缝的河床、两侧青石驳岸与压顶石帽（彻底修复原 primitive_cube_add(size=1.0)
    # 按 seg_len*0.5 缩放导致每段驳岸只覆盖一半长度、半途截断的缺陷）。
    def _build_extruded_ribbon(
        mesh_name: str,
        obj_name: str,
        target_col: Any,
        offset_inner: float,
        offset_outer: float,
        z_bot: float,
        z_top: float,
        mat: Any,
        pass_role: str,
    ) -> None:
        verts: list[tuple[float, float, float]] = []
        faces: list[tuple[int, int, int, int]] = []
        n_pts = len(center_points)
        for pi, center in enumerate(center_points):
            prev_p = center_points[max(0, pi - 1)]
            next_p = center_points[min(n_pts - 1, pi + 1)]
            tangent = next_p - prev_p
            if tangent.length < 1e-4:
                tangent = Vector((1.0, 0.0, 0.0))
            tangent.normalize()
            perp = Vector((-tangent.y, tangent.x, 0.0))
            p_in = center + perp * offset_inner
            p_out = center + perp * offset_outer
            verts.extend([
                (p_in.x, p_in.y, z_bot),
                (p_out.x, p_out.y, z_bot),
                (p_out.x, p_out.y, z_top),
                (p_in.x, p_in.y, z_top),
            ])
        for pi in range(n_pts - 1):
            a = pi * 4
            b = (pi + 1) * 4
            # 顶面、内立面、外立面、底面
            faces.append((a + 3, a + 2, b + 2, b + 3))
            faces.append((a + 0, a + 3, b + 3, b + 0))
            faces.append((a + 2, a + 1, b + 1, b + 2))
            faces.append((a + 1, a + 0, b + 0, b + 1))
        # 两端封口
        faces.append((0, 1, 2, 3))
        last = (n_pts - 1) * 4
        faces.append((last + 3, last + 2, last + 1, last + 0))
        mesh = bpy.data.meshes.new(mesh_name)
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(obj_name, mesh)
        target_col.objects.link(obj)
        if mat is not None:
            obj.data.materials.append(mat)
        mark_pass_role(obj, pass_role)

    cap_mat = None
    try:
        cap_mat = build_pbr_material(
            "Linchuan_Canal_Coping", "mossy_stone_wall", scale=0.45,
            sat=0.40, val=0.80, tint_rgb=(0.88, 0.86, 0.80), tint_strength=0.36, moss_strength=0.18,
        )
    except Exception:
        cap_mat = bank_mat

    half_w = width_m * 0.5
    # 1) 全程连续河床
    _build_extruded_ribbon(
        "Linchuan_GlobalCanalBed_Mesh",
        "Linchuan_GlobalCanalBed_Continuous",
        col_ground,
        -half_w - 0.55,
        half_w + 0.55,
        bed_z - 0.30,
        bed_z + 0.16,
        bed_mat,
        "ground",
    )
    # 2) 左右两侧全程连续青石驳岸护堤 + 压顶石帽 + 阶梯护脚
    bank_w = 0.62
    bank_top_z = 0.04 + bank_h * 0.68
    for side_tag, sgn in (("L", 1.0), ("R", -1.0)):
        o_in = sgn * (half_w - 0.04)
        o_out = sgn * (half_w + bank_w)
        lo, hi = (min(o_in, o_out), max(o_in, o_out))
        _build_extruded_ribbon(
            f"Linchuan_GlobalCanalBank_{side_tag}_Mesh",
            f"Linchuan_GlobalCanalBank_{side_tag}",
            col_props,
            lo,
            hi,
            bed_z,
            bank_top_z,
            bank_mat,
            "structure",
        )
        # 略宽于墙身的雕琢石压顶帽，在 45° 斜阳下勾勒出极其清晰的连续河岸线
        c_in = sgn * (half_w - 0.10)
        c_out = sgn * (half_w + bank_w + 0.10)
        c_lo, c_hi = (min(c_in, c_out), max(c_in, c_out))
        _build_extruded_ribbon(
            f"Linchuan_GlobalCanalCoping_{side_tag}_Mesh",
            f"Linchuan_GlobalCanalCoping_{side_tag}",
            col_props,
            c_lo,
            c_hi,
            bank_top_z,
            bank_top_z + 0.11,
            cap_mat,
            "structure",
        )

    print(f"[build_atlas] 全局连续主运河与无缝双侧青石驳岸完成: segments={len(points) - 1}, width={width_m:.2f}m, bedZ={bed_z:.2f}m")


def build_unified_atlas(
    atlas_path: Path,
    samples: int | None = None,
    work_dir: Path | None = None,
    save_blend: Path | None = None,
    overlap_px: int = 64,
    with_mannequin: bool = False,
    export_floor: bool = False,
    skip_render: bool = False,
) -> dict[str, Any]:
    """按 legendary.city.atlas.v1 空间总图一次性构建整座连续大区并分发切片与 region.meta.json。"""
    import bpy
    from kit.arch_modules import build_canopy_gobo_proxy

    t0 = time.perf_counter()
    repo = SCRIPT_DIR.parents[1]
    contract = load_contract()
    metrics = get_contract_metrics(contract)
    atlas = json.loads(atlas_path.read_text(encoding="utf-8"))
    if atlas.get("schema") != "legendary.city.atlas.v1":
        raise ValueError(f"不支持的总图 schema: {atlas.get('schema')!r}")

    grid = atlas["grid"]
    total_w = int(grid["totalWidthPx"])
    total_h = int(grid["totalHeightPx"])
    chunk_size = int(grid["chunkSizePx"])
    if chunk_size != metrics["chunk_size"]:
        raise ValueError(f"总图 chunkSizePx={chunk_size} 与世界契约 {metrics['chunk_size']} 不一致")

    render_w = total_w + 2 * overlap_px
    render_h = total_h + 2 * overlap_px
    atlas_id = str(atlas.get("atlasId") or atlas_path.stem)

    if work_dir is None:
        work_dir = (ASSETS_ROOT / "work" / f"{atlas_id}-unified").resolve()
    work_dir.mkdir(parents=True, exist_ok=True)

    region_entries: list[dict[str, Any]] = list(atlas.get("regions") or [])
    if not region_entries:
        raise ValueError(f"总图未配置任何区域: {atlas_path}")

    # 预加载所有区域配方，以首区（或 A01）光照与样本配置为整图统一大气光影基准
    loaded_regions: list[tuple[dict[str, Any], Path, dict[str, Any], dict[str, Any]]] = []
    for entry in region_entries:
        r_path = (atlas_path.parent / entry["recipe"]).resolve()
        recipe = json.loads(r_path.read_text(encoding="utf-8"))
        render_spec = compute_region_render_spec(recipe, contract=contract)
        loaded_regions.append((entry, r_path, recipe, render_spec))

    ref_recipe = next((r for e, _, r, _ in loaded_regions if e["code"] == "A01"), loaded_regions[0][2])
    sun_cfg = atlas.get("sun") or ref_recipe.get("sun") or {}
    final_samples = int(samples if samples is not None else (ref_recipe.get("render") or {}).get("samples", 48))
    exposure = float(sun_cfg.get("exposure", 0.11))
    aim_height_m = float(ref_recipe.get("aimHeightM", 0.8))

    scene = reset_and_setup_cycles(samples=final_samples, exposure=exposure)
    sun_dir = setup_region_lighting(scene, sun_cfg=sun_cfg)

    col_ground = bpy.data.collections.new("Atlas_Ground")
    col_buildings = bpy.data.collections.new("Atlas_Buildings")
    col_features = bpy.data.collections.new("Atlas_Features")
    col_props = bpy.data.collections.new("Atlas_Props")
    col_gobo = bpy.data.collections.new("Atlas_Gobo")
    for col in (col_ground, col_buildings, col_features, col_props, col_gobo):
        scene.collection.children.link(col)

    mats = build_region_material_library()

    # 1) 根据底图模式铺设全区无缝地表：支持主城大青石底坪 或 城郊三层融合微地形+山溪水体+CC0植被散布
    is_nature_atlas = any(
        isinstance((r.get("ground") or {}).get("terrain"), dict)
        and (r.get("ground") or {}).get("terrain", {}).get("mode") == "blended_nature"
        for _, _, r, _ in loaded_regions
    )
    dummy_render_spec = {
        "worldOriginM": [0.0, 0.0],
        "bounds": [-65.0, -65.0, 65.0, 65.0],
        "renderWidthPx": render_w,
        "renderHeightPx": render_h,
        "aimHeightM": aim_height_m,
    }
    if is_nature_atlas:
        from kit.suburb_kit import build_suburb_terrain

        merged_terrain: dict[str, Any] = {
            "mode": "blended_nature",
            "sizeM": [150.0, 150.0],
            "subdivisions": 180,
            "roads": [],
            "streams": [],
            "stoneZones": [],
            "flatZones": [],
            "scatter": {
                "enabled": True,
                "streamBoulders": 0,
                "shrubCount": 0,
                "bounds": [-48.0, -48.0, 48.0, 48.0],
                "blossomTrees": [],
                "forestTrees": [],
            },
        }
        avoid_circles: list[tuple[float, float, float]] = []
        for entry, _, recipe, _ in loaded_regions:
            ox, oy = float(entry["atlasCenterWorldM"][0]), float(entry["atlasCenterWorldM"][1])
            tcfg = (recipe.get("ground") or {}).get("terrain") or {}
            for r_item in tcfg.get("roads") or []:
                rc = copy.deepcopy(r_item)
                rc["points"] = [[float(p[0]) + ox, float(p[1]) + oy] for p in r_item.get("points") or []]
                merged_terrain["roads"].append(rc)
            for s_item in tcfg.get("streams") or []:
                sc = copy.deepcopy(s_item)
                sc["points"] = [[float(p[0]) + ox, float(p[1]) + oy] for p in s_item.get("points") or []]
                merged_terrain["streams"].append(sc)
            for sz_item in tcfg.get("stoneZones") or []:
                szc = copy.deepcopy(sz_item)
                szc["center"] = [float(sz_item["center"][0]) + ox, float(sz_item["center"][1]) + oy]
                merged_terrain["stoneZones"].append(szc)
            for fz_item in tcfg.get("flatZones") or []:
                fzc = copy.deepcopy(fz_item)
                fzc["center"] = [float(fz_item["center"][0]) + ox, float(fz_item["center"][1]) + oy]
                merged_terrain["flatZones"].append(fzc)
            sc_cfg = tcfg.get("scatter") or {}
            merged_terrain["scatter"]["streamBoulders"] += int(sc_cfg.get("streamBoulders", 0))
            merged_terrain["scatter"]["shrubCount"] += int(sc_cfg.get("shrubCount", 0))
            for bt in sc_cfg.get("blossomTrees") or []:
                btc = copy.deepcopy(bt)
                btc["pos"] = [float(bt["pos"][0]) + ox, float(bt["pos"][1]) + oy]
                merged_terrain["scatter"]["blossomTrees"].append(btc)
            for ft in sc_cfg.get("forestTrees") or []:
                ftc = copy.deepcopy(ft)
                ftc["pos"] = [float(ft["pos"][0]) + ox, float(ft["pos"][1]) + oy]
                merged_terrain["scatter"]["forestTrees"].append(ftc)
            for b_spec in recipe.get("buildings") or []:
                bp = b_spec.get("pos") or [0.0, 0.0]
                avoid_circles.append((float(bp[0]) + ox, float(bp[1]) + oy, 4.8))
            for f_spec in collect_region_feature_specs(recipe):
                fp = f_spec.get("pos") or [0.0, 0.0]
                r_avoid = 5.4 if f_spec.get("kind") in ("arch_bridge", "roadside_pavilion") else 2.2
                avoid_circles.append((float(fp[0]) + ox, float(fp[1]) + oy, r_avoid))

        build_suburb_terrain(
            scene,
            col_ground,
            col_props,
            merged_terrain,
            dummy_render_spec,
            avoid_circles,
            random.Random(202630),
        )
    else:
        unified_ground_cfg: dict[str, Any] = {
            "baseMaterial": "warm_plaza",
            "baseSizeM": [180.0, 180.0],
            "baseZ": 0.0,
            "streetStrips": [],
            "curbs": [],
            "wheelRuts": [],
            "wallWeeds": [],
            "terrainZones": [],
            # 全城连续翡翠主运河由各区局部折线统一平移合并；水面只在这里生成，
            # 避免每个区域各自铺水造成断缝或误穿东门城门洞。
            "waterCanals": [],
        }
        for entry, _, recipe, _ in loaded_regions:
            ox, oy = float(entry["atlasCenterWorldM"][0]), float(entry["atlasCenterWorldM"][1])
            shifted = _offset_ground_cfg(recipe.get("ground") or {}, ox, oy)
            unified_ground_cfg["streetStrips"].extend(shifted.get("streetStrips") or [])
            unified_ground_cfg["curbs"].extend(shifted.get("curbs") or [])
            unified_ground_cfg["wheelRuts"].extend(shifted.get("wheelRuts") or [])
            unified_ground_cfg["wallWeeds"].extend(shifted.get("wallWeeds") or [])
            unified_ground_cfg["terrainZones"].extend(shifted.get("terrainZones") or [])
            for canal in shifted.get("waterCanals") or []:
                # 保留分段折线，_dress_city_organic_scenery 会逐段铺设水面与驳岸。
                # 避免仅按区首段生成导致跨区水系中断。
                unified_ground_cfg["waterCanals"].append(canal)
        build_region_ground(col_ground, unified_ground_cfg, dummy_render_spec, mats)

    # 主城水系为整城单源曲线，不能继续依赖每个 84m 子区的局部 waterCanals。
    if not is_nature_atlas:
        _build_global_city_water_system(scene, col_ground, col_props, atlas.get("globalWater"))

    # 2) 按各自 atlasCenterWorldM 偏移，将 6 个区的全部建筑、地标、古槐与树荫代理装入同一 3D 世界
    catalog = load_building_catalog()
    building_mats = build_city_material_palette(catalog)
    all_gobo_zones: list[tuple[float, float, float]] = []
    region_meta_inputs: list[dict[str, Any]] = []

    for entry, r_path, recipe, render_spec in loaded_regions:
        code = str(entry["code"])
        ox, oy = float(entry["atlasCenterWorldM"][0]), float(entry["atlasCenterWorldM"][1])
        rng = random.Random(int(recipe.get("seed", 20261201)))

        building_summaries: list[dict[str, Any]] = []
        feature_summaries: list[dict[str, Any]] = []
        derived_blocks: list[dict[str, Any]] = []
        derived_landmarks: list[dict[str, Any]] = []
        derived_junctions: list[dict[str, Any]] = []
        derived_atmosphere: list[dict[str, Any]] = []
        parts_used: set[str] = set()
        recipe_dep_map: dict[str, dict[str, Any]] = {}

        for idx, b_spec in enumerate(recipe.get("buildings") or [], start=1):
            iid = str(b_spec.get("instanceId") or f"bldg_{idx}")
            blender_iid = f"{code}_{iid}"
            recipe_ref = str(b_spec["recipe"])
            pos_raw = b_spec.get("pos") or [0.0, 0.0, 0.0]
            bx, by = float(pos_raw[0]), float(pos_raw[1])
            bz = float(pos_raw[2]) if len(pos_raw) > 2 else 0.0
            rot_deg = float(b_spec.get("rotDeg", 0.0))
            overrides = b_spec.get("overrides") or {}

            b_recipe = load_building_recipe(recipe_ref, overrides)
            assembled = assemble_building_from_recipe(
                col_buildings,
                b_recipe,
                origin=(bx + ox, by + oy, bz),
                rot_deg=rot_deg,
                instance_id=blender_iid,
                mats=building_mats,
                rng=rng,
            )
            for obj in assembled.get("objects") or []:
                if not obj.get("pass_role"):
                    mark_pass_role(obj, "structure")

            b_parts = [str(p) for p in (assembled.get("partsUsed") or [])]
            parts_used.update(b_parts)

            # 归一化时用原区域内 instanceId 并将坐标归零回区域局部坐标系，保持 100% region.meta.json 契约一致
            derived_world = _normalize_building_derived_data(iid, recipe_ref, rot_deg, assembled)
            derived_local = _shift_derived_to_local(derived_world, ox, oy)
            for blk in derived_local["blocks"]:
                blk["id"] = blk["id"].replace(f"{blender_iid}:", f"{iid}:")
            for lm in derived_local["landmarks"]:
                lm["id"] = lm["id"].replace(f"{blender_iid}:", f"{iid}:")
            for j in derived_local["junctions"]:
                j["id"] = j["id"].replace(f"{blender_iid}:", f"{iid}:")
            for atm in derived_local["atmosphereZones"]:
                atm["id"] = atm["id"].replace(f"{blender_iid}:", f"{iid}:")

            derived_blocks.extend(derived_local["blocks"])
            derived_landmarks.extend(derived_local["landmarks"])
            derived_junctions.extend(derived_local["junctions"])
            derived_atmosphere.extend(derived_local["atmosphereZones"])

            dep_entry = recipe_dep_map.get(recipe_ref)
            if dep_entry is None:
                r_file = _resolve_building_recipe_file(recipe_ref, b_recipe)
                dep_entry = {
                    "recipe": recipe_ref,
                    "version": str(b_recipe.get("version") or b_recipe.get("revision") or "v1"),
                    "path": str(r_file) if r_file is not None else recipe_ref,
                    "sha256": sha256_file(r_file) if r_file is not None else _sha256_json_fallback(b_recipe),
                    "instances": [],
                }
                recipe_dep_map[recipe_ref] = dep_entry
            dep_entry["instances"].append(iid)

            building_summaries.append(
                {
                    "instanceId": iid,
                    "recipe": recipe_ref,
                    "pos": [round(bx, 4), round(by, 4), round(bz, 4)],
                    "rotDeg": round(rot_deg, 3),
                    "totalHeightM": round(float(assembled.get("totalHeightM", 0.0)), 4),
                    "eaveBounds": _shift_eave_bounds_to_local(assembled.get("eaveBounds"), ox, oy),
                    "partsUsed": sorted(set(b_parts)),
                }
            )

        for feat_spec in collect_region_feature_specs(recipe):
            fid = feat_spec["instanceId"]
            blender_fid = f"{code}_{fid}"
            kind = feat_spec["kind"]
            fx, fy, fz = feat_spec["pos"]
            rot_deg = float(feat_spec["rotDeg"])

            shifted_spec = copy.deepcopy(feat_spec)
            shifted_spec["instanceId"] = blender_fid
            shifted_spec["pos"] = [fx + ox, fy + oy, fz]

            assembled_feat = assemble_city_feature(
                col_features,
                shifted_spec,
                mats=building_mats,
                rng=rng,
            )
            for obj in assembled_feat.get("objects") or []:
                if not obj.get("pass_role"):
                    mark_pass_role(obj, "structure")

            f_parts = [str(p) for p in (assembled_feat.get("partsUsed") or [])]
            parts_used.update(f_parts)

            derived_world = _normalize_building_derived_data(fid, f"feature:{kind}", rot_deg, assembled_feat)
            derived_local = _shift_derived_to_local(derived_world, ox, oy)
            for blk in derived_local["blocks"]:
                blk["id"] = blk["id"].replace(f"{blender_fid}:", f"{fid}:")
            for lm in derived_local["landmarks"]:
                lm["id"] = lm["id"].replace(f"{blender_fid}:", f"{fid}:")
            for j in derived_local["junctions"]:
                j["id"] = j["id"].replace(f"{blender_fid}:", f"{fid}:")
            for atm in derived_local["atmosphereZones"]:
                atm["id"] = atm["id"].replace(f"{blender_fid}:", f"{fid}:")

            derived_blocks.extend(derived_local["blocks"])
            derived_landmarks.extend(derived_local["landmarks"])
            derived_junctions.extend(derived_local["junctions"])
            derived_atmosphere.extend(derived_local["atmosphereZones"])

            feature_summaries.append(
                {
                    "instanceId": fid,
                    "kind": kind,
                    "name": str(
                        assembled_feat.get("name")
                        or assembled_feat.get("recipeName")
                        or feat_spec.get("name")
                        or kind
                    ),
                    "pos": [round(fx, 4), round(fy, 4), round(fz, 4)],
                    "rotDeg": round(rot_deg, 3),
                    "params": dict(feat_spec.get("params") or {}),
                    "totalHeightM": round(float(assembled_feat.get("totalHeightM", 0.0)), 4),
                    "eaveBounds": _shift_eave_bounds_to_local(assembled_feat.get("eaveBounds"), ox, oy),
                    "partsUsed": sorted(set(f_parts)),
                }
            )

        for g in recipe.get("goboShadows") or []:
            if isinstance(g, dict):
                c = g.get("center") or [0.0, 0.0]
                all_gobo_zones.append((float(c[0]) + ox, float(c[1]) + oy, float(g.get("radius", 3.5))))
            elif isinstance(g, (list, tuple)) and len(g) >= 3:
                all_gobo_zones.append((float(g[0]) + ox, float(g[1]) + oy, float(g[2])))

        if with_mannequin:
            shifted_m = []
            for m in recipe.get("scaleMannequins") or []:
                p = m.get("pos") or [0.0, 0.0, 0.0]
                shifted_m.append({"pos": [float(p[0]) + ox, float(p[1]) + oy, float(p[2]) if len(p) > 2 else 0.0]})
            build_scale_mannequins(
                col_props,
                shifted_m,
                origin_xy=(ox, oy),
                hero_height_m=metrics["hero_height_m"],
                mats=mats,
            )

        region_meta_inputs.append(
            {
                "entry": entry,
                "recipe": recipe,
                "recipe_path": r_path,
                "render_spec": render_spec,
                "building_summaries": building_summaries,
                "feature_summaries": feature_summaries,
                "derived_blocks": derived_blocks,
                "derived_landmarks": derived_landmarks,
                "derived_junctions": derived_junctions,
                "derived_atmosphere": derived_atmosphere,
                "building_recipe_deps": list(recipe_dep_map.values()),
                "parts_used": parts_used,
            }
        )

    if not is_nature_atlas:
        # 整城烘焙只认 city-atlas.json 的 globalWater；各区旧 waterCanals 不再重复生成，
        # 避免跨区重复水面、河岸与装饰树把主运河加粗成多层重影，同时沿 globalWater 补齐两岸垂柳/苔石/石灯。
        _dress_city_organic_scenery(
            scene,
            col_ground,
            col_props,
            region_meta_inputs,
            include_recipe_canals=False,
            global_water_cfg=atlas.get("globalWater"),
            mats=mats,
        )

    if all_gobo_zones:
        gobo_obj = build_canopy_gobo_proxy(col_gobo, sun_dir, all_gobo_zones, mats["bamboo_leaf_dark"], random.Random(202699))
        mark_pass_role(gobo_obj, "gobo")

    # 3) 锁定整图正交契约相机（4224×3200，退距 96m 且 clip_end 360m 完整包裹整座大城无深度裁切）
    cam_distance = 96.0
    cam_obj = setup_contract_camera(
        scene,
        target_xy=(0.0, 0.0),
        width_px=render_w,
        height_px=render_h,
        aim_height_m=aim_height_m,
        distance_m=cam_distance,
        name=f"{atlas_id}_Unified_Contract_Ortho_Cam",
        contract=contract,
    )
    cam_obj.data.clip_end = 360.0
    bpy.context.view_layer.update()

    if save_blend is not None:
        bp = save_blend.resolve()
        bp.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(bp), compress=True)
        print(f"[build_atlas] 已保存整城统一可编辑母版工程: {bp}")

    beauty_path = work_dir / "beauty.png"
    passes: dict[str, Path] = {}
    if not skip_render:
        scene.render.filepath = str(beauty_path)
        bpy.ops.render.render(write_still=True)

    # 每次整城实烘都从本轮 beauty.png 直接生成独立时间戳预览，禁止继续复用
    # 旧的 refined_clear_4096x3072.png 或覆盖式 scene.webp 作为评审证据。
    preview_stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    preview_path = work_dir / f"linchuan-city-preview-{preview_stamp}.png"
    try:
        # Blender 自带 Python 不保证安装 Pillow；PNG 已由本轮 Cycles 直接写出，
        # 复制字节即可确保预览与 beauty.png 100% 同源且不触发任何旧图读取。
        preview_path.write_bytes(beauty_path.read_bytes())
        print(f"[build_atlas] 最新 beauty.png 时间戳预览: {preview_path} sha256={sha256_file(preview_path)}")
    except Exception as exc:
        print(f"[build_atlas] 警告：时间戳预览导出失败（不影响切片发布）: {exc}")

    passes = render_controlnet_and_25d_passes(
        scene,
        work_dir,
        near_dist=max(10.0, cam_distance - 48.0),
        far_dist=cam_distance + 48.0,
        export_floor=export_floor,
    )

    # 4) 从同一张无缝整城 4224×3200 大图精确裁切分发到每个区域的发布目录与 region.meta.json
    web_root = (repo / "game-web-client").resolve()
    published_summary: list[dict[str, Any]] = []
    for item in region_meta_inputs:
        entry = item["entry"]
        recipe = item["recipe"]
        render_spec = item["render_spec"]
        pub_dir = (repo / entry["publishDir"]).resolve()
        pub_dir.mkdir(parents=True, exist_ok=True)

        base_col = int(entry["grid"]["baseCol"])
        base_row = int(entry["grid"]["baseRow"])
        cols = int(entry["grid"]["cols"])
        rows = int(entry["grid"]["rows"])

        sliced_pub: dict[str, Any] | None = None
        if not skip_render:
            crop_x = overlap_px + base_col * chunk_size
            crop_y = overlap_px + base_row * chunk_size
            sliced_pub = slice_region_to_chunks(
                beauty_png=beauty_path,
                height_png=passes["height"],
                light_png=passes["light"],
                publish_dir=pub_dir,
                cols=cols,
                rows=rows,
                crop_origin_px=(crop_x, crop_y),
                chunk_size=chunk_size,
                max_webp_bytes=metrics["max_webp_bytes"],
                base_col=base_col,
                base_row=base_row,
            )

        try:
            inferred_base_url = "/" + pub_dir.relative_to(web_root).as_posix().lstrip("/")
        except ValueError:
            inferred_base_url = None

        meta = assemble_region_meta(
            recipe=recipe,
            recipe_path=item["recipe_path"],
            render_spec=render_spec,
            building_summaries=item["building_summaries"],
            feature_summaries=item["feature_summaries"],
            derived_blocks=item["derived_blocks"],
            derived_landmarks=item["derived_landmarks"],
            derived_junctions=item["derived_junctions"],
            derived_atmosphere=item["derived_atmosphere"],
            building_recipe_deps=item["building_recipe_deps"],
            assets_base_url_override=inferred_base_url,
            parts_used=item["parts_used"],
            sliced_package=sliced_pub,
            with_mannequin=with_mannequin,
            floor_file=passes.get("floor"),
            contract=contract,
        )
        meta["unifiedAtlasSource"] = {
            "atlasId": atlas_id,
            "atlasSchema": atlas["schema"],
            "atlasCenterWorldM": list(entry["atlasCenterWorldM"]),
            "pixelBounds": list(entry["pixelBounds"]),
        }

        meta_text = json.dumps(meta, ensure_ascii=False, indent=2) + "\n"
        (pub_dir / "region.meta.json").write_text(meta_text, encoding="utf-8")
        published_summary.append(
            {
                "code": entry["code"],
                "publishDir": str(pub_dir),
                "buildings": len(item["building_summaries"]),
                "features": len(item["feature_summaries"]),
                "chunks": len(meta.get("chunks") or []),
            }
        )

    elapsed = time.perf_counter() - t0
    print(
        f"[build_atlas] 整图 {atlas_id} 零接缝合烘完成 ({elapsed:.1f}s): "
        f"{render_w}×{render_h} -> {len(published_summary)} 个区域 / {grid['totalChunks']} 块切片"
    )
    return {
        "atlasId": atlas_id,
        "renderResolution": [render_w, render_h],
        "elapsedSec": round(elapsed, 2),
        "regions": published_summary,
    }


def main() -> None:
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]

    def get_arg(flag: str, default: str = "") -> str:
        return args[args.index(flag) + 1] if flag in args else default

    atlas_arg = get_arg("--atlas") or str(SCRIPT_DIR / "recipes" / "city-atlas.json")
    atlas_path = Path(atlas_arg).resolve()
    if not atlas_path.exists():
        raise FileNotFoundError(f"未找到总图文件: {atlas_path}")

    samples_arg = get_arg("--samples")
    work_arg = get_arg("--work-dir")
    blend_arg = get_arg("--save-blend")
    overlap_arg = get_arg("--overlap-px")

    build_unified_atlas(
        atlas_path=atlas_path,
        samples=int(samples_arg) if samples_arg else None,
        work_dir=Path(work_arg).resolve() if work_arg else None,
        save_blend=Path(blend_arg).resolve() if blend_arg else None,
        overlap_px=int(overlap_arg) if overlap_arg else 64,
        with_mannequin="--with-mannequin" in args,
        export_floor="--export-floor" in args,
        skip_render="--skip-render" in args,
    )


if __name__ == "__main__":
    main()
