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
        work_dir = (repo.parent / "legendaryGame-assets" / "work" / f"{atlas_id}-unified").resolve()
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
            "baseMaterial": (ref_recipe.get("ground") or {}).get("baseMaterial", "stone_street"),
            "baseSizeM": [180.0, 180.0],
            "baseZ": 0.0,
            "streetStrips": [],
            "curbs": [],
            "wheelRuts": [],
            "wallWeeds": [],
        }
        for entry, _, recipe, _ in loaded_regions:
            ox, oy = float(entry["atlasCenterWorldM"][0]), float(entry["atlasCenterWorldM"][1])
            shifted = _offset_ground_cfg(recipe.get("ground") or {}, ox, oy)
            unified_ground_cfg["streetStrips"].extend(shifted.get("streetStrips") or [])
            unified_ground_cfg["curbs"].extend(shifted.get("curbs") or [])
            unified_ground_cfg["wheelRuts"].extend(shifted.get("wheelRuts") or [])
            unified_ground_cfg["wallWeeds"].extend(shifted.get("wallWeeds") or [])
        build_region_ground(col_ground, unified_ground_cfg, dummy_render_spec, mats)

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
