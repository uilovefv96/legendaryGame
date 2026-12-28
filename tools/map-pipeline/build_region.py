"""Legendary Online 通用配置驱动区域构建器（Blender 4.5 后台执行）。

严格遵循 `tools/map-pipeline/world-contract.json` 硬契约，替代单图硬编码脚本：
1. 读取区域配方 JSON（支持多块网格 `cols × rows` + `overlapPx` 重叠边渲染 + 中心无拉伸裁切）；
2. 统一通过 `kit.contract.setup_contract_camera` 锁定斜 45° 方位角 + 45° 俯角正交相机与 `57.6 px/m` 尺度；
3. 自动铺设地面/街面/路缘并标记 `pass_role = "ground"`（同步加入 `Pass_Ground` Collection）；
4. 调用 `kit.building_kit.assemble_building_from_recipe` 装配模块化建筑并回收全部阻挡、门洞、灯源与依赖清单；
5. 仅在评审开关 `--with-mannequin` 时放置 1.75m 尺度人偶（默认发布图严禁带人偶）；
6. Cycles OptiX/CUDA（回退 CPU）渲染 `beauty.png` + 多通道 `depth.png / height.png / light.png`，
   调用 `slice_region_to_chunks` 切片打包并写出 `legendary.region.meta.v1` 格式的 `region.meta.json`。

调用方式：
  blender -b --factory-startup --python-exit-code 1 --python tools/map-pipeline/build_region.py -- \
    --recipe <region.json> [--samples 32] [--publish-dir <dir>] [--save-blend <file>] [--with-mannequin]
"""
from __future__ import annotations

import datetime as dt
import hashlib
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

from kit.assets_root import ASSETS_ROOT  # noqa: E402
from kit.contract import (  # noqa: E402
    CONTRACT_PATH,
    get_contract_metrics,
    load_contract,
    mark_pass_role,
    setup_contract_camera,
    sha256_file,
    slice_region_to_chunks,
    world_to_pixel,
)

REGION_META_SCHEMA = "legendary.region.meta.v1"


# ---------------------------------------------------------------------------
# 1. 纯 Python 契约布局与 region.meta.json 装配（无 bpy 依赖，可离线单测）
# ---------------------------------------------------------------------------
def compute_region_render_spec(
    recipe: dict[str, Any],
    assets_base_url_override: str | None = None,
    contract: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """根据区域配方与世界硬契约计算渲染尺寸、裁切起点与默认世界范围。"""
    metrics = get_contract_metrics(contract)
    chunk_size = metrics["chunk_size"]
    ppm = metrics["px_per_meter"]

    grid = recipe.get("chunkGrid") or {}
    cols = int(grid.get("cols", 2))
    rows = int(grid.get("rows", 1))
    base_col = int(grid.get("baseCol", 0))
    base_row = int(grid.get("baseRow", 0))
    overlap_px = int(grid.get("overlapPx", 64))
    if cols < 1 or rows < 1:
        raise ValueError(f"chunkGrid 行列必须 >= 1: cols={cols}, rows={rows}")
    if overlap_px < 0:
        raise ValueError(f"chunkGrid.overlapPx 不能为负: {overlap_px}")

    target_w = cols * chunk_size
    target_h = rows * chunk_size
    render_w = target_w + 2 * overlap_px
    render_h = target_h + 2 * overlap_px

    origin_raw = recipe.get("worldOriginM") or [0.0, 0.0]
    origin_xy = (float(origin_raw[0]), float(origin_raw[1]))
    aim_height_m = float(recipe.get("aimHeightM", 0.8))

    bounds_raw = recipe.get("bounds")
    if bounds_raw and len(bounds_raw) == 4:
        bounds = [float(v) for v in bounds_raw]
    else:
        half_span = max(target_w, target_h) / ppm * 0.65
        bounds = [
            round(origin_xy[0] - half_span, 3),
            round(origin_xy[1] - half_span, 3),
            round(origin_xy[0] + half_span, 3),
            round(origin_xy[1] + half_span, 3),
        ]

    return {
        "cols": cols,
        "rows": rows,
        "baseCol": base_col,
        "baseRow": base_row,
        "chunkSizePx": chunk_size,
        "overlapPx": overlap_px,
        "targetWidthPx": target_w,
        "targetHeightPx": target_h,
        "renderWidthPx": render_w,
        "renderHeightPx": render_h,
        "worldOriginM": [origin_xy[0], origin_xy[1]],
        "aimHeightM": aim_height_m,
        "bounds": bounds,
    }


def build_calibration_anchors(
    origin_xy: tuple[float, float],
    width_px: int,
    height_px: int,
    aim_height_m: float = 0.8,
    contract: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """生成 4 个标准仿射标定锚点（原点、+X 轴、+Y 轴与第四负偏移复核点）。"""
    ox, oy = float(origin_xy[0]), float(origin_xy[1])
    specs = [
        ("原点", (ox, oy), "区域世界原点，含相机瞄准高度"),
        ("X 轴基准", (ox + 1.0, oy), "世界 +X 方向 1m 标定点"),
        ("Y 轴基准", (ox, oy + 1.0), "世界 +Y 方向 1m 标定点"),
        ("独立第四复核点", (ox - 1.5, oy + 3.5), "独立第四点，复核负坐标与仿射零漂移"),
    ]
    anchors: list[dict[str, Any]] = []
    for label, world_pt, purpose in specs:
        px, py = world_to_pixel(
            world_pt,
            origin_xy=origin_xy,
            width_px=width_px,
            height_px=height_px,
            aim_height_m=aim_height_m,
            contract=contract,
        )
        anchors.append(
            {
                "label": label,
                "world": [round(world_pt[0], 6), round(world_pt[1], 6)],
                "pixel": [round(px, 3), round(py, 3)],
                "purpose": purpose,
            }
        )
    return anchors


def _extract_xy(entry: Any, key_candidates: tuple[str, ...] = ("pos", "world", "at")) -> tuple[float, float]:
    if isinstance(entry, dict):
        if "x" in entry and "y" in entry:
            return float(entry["x"]), float(entry["y"])
        for k in key_candidates:
            v = entry.get(k)
            if isinstance(v, (list, tuple)) and len(v) >= 2:
                return float(v[0]), float(v[1])
    elif isinstance(entry, (list, tuple)) and len(entry) >= 2:
        return float(entry[0]), float(entry[1])
    raise ValueError(f"无法解析 2D 世界坐标: {entry!r}")


def _sha256_json_fallback(obj: Any) -> str:
    encoded = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _resolve_building_recipe_file(recipe_ref: str, loaded_recipe: dict[str, Any]) -> Path | None:
    """定位建筑配方磁盘文件以计算稳定 SHA-256 依赖摘要。"""
    for key in ("_sourcePath", "sourcePath", "_path", "path"):
        raw = loaded_recipe.get(key)
        if raw:
            p = Path(raw)
            if p.exists() and p.is_file():
                return p.resolve()

    candidates = [
        Path(recipe_ref),
        SCRIPT_DIR / "recipes" / "buildings" / f"{recipe_ref}.json",
        SCRIPT_DIR / "recipes" / "buildings" / recipe_ref,
        SCRIPT_DIR / "recipes" / f"{recipe_ref}.json",
        SCRIPT_DIR / "recipes" / recipe_ref,
    ]
    for cand in candidates:
        if cand.exists() and cand.is_file():
            return cand.resolve()
    return None


def _normalize_building_derived_data(
    instance_id: str,
    recipe_ref: str,
    rot_deg: float,
    assembled: dict[str, Any],
) -> dict[str, list[dict[str, Any]]]:
    """将建筑装配器返回的 footprintBlocks / doorAnchors / lanternAnchors 归一化为标准区域逻辑实体。"""
    blocks: list[dict[str, Any]] = []
    landmarks: list[dict[str, Any]] = []
    junctions: list[dict[str, Any]] = []
    atmosphere_zones: list[dict[str, Any]] = []

    for idx, raw_blk in enumerate(assembled.get("footprintBlocks") or [], start=1):
        if isinstance(raw_blk, dict):
            pts_raw = raw_blk.get("points") or []
            pts = [[round(float(p[0]), 4), round(float(p[1]), 4)] for p in pts_raw]
            if len(pts) < 3:
                continue
            blocks.append(
                {
                    "id": str(raw_blk.get("id") or f"blk_{instance_id}_{idx}"),
                    "label": str(raw_blk.get("label") or f"{instance_id} 占地 {idx}"),
                    "layer": int(raw_blk.get("layer", 0)),
                    "paddingMode": str(raw_blk.get("paddingMode", "raw")),
                    "sourceInstanceId": instance_id,
                    "points": pts,
                }
            )
        elif isinstance(raw_blk, (list, tuple)) and len(raw_blk) >= 3:
            pts = [[round(float(p[0]), 4), round(float(p[1]), 4)] for p in raw_blk]
            blocks.append(
                {
                    "id": f"blk_{instance_id}_{idx}",
                    "label": f"{instance_id} 占地 {idx}",
                    "layer": 0,
                    "paddingMode": "raw",
                    "sourceInstanceId": instance_id,
                    "points": pts,
                }
            )

    rot_rad = math.radians(rot_deg)
    default_forward = (math.sin(rot_rad), -math.cos(rot_rad))

    for idx, door in enumerate(assembled.get("doorAnchors") or [], start=1):
        dx, dy = _extract_xy(door)
        door_id = str(door.get("id")) if isinstance(door, dict) and door.get("id") else f"{instance_id}_door_{idx}"
        door_name = (
            str(door.get("name") or door.get("label"))
            if isinstance(door, dict) and (door.get("name") or door.get("label"))
            else f"{instance_id} 门洞 {idx}"
        )
        layer = int(door.get("layer", 0)) if isinstance(door, dict) else 0

        # 门前站位（若建筑/地标返回了 frontPos / approachPos / outsideX,Y 直接使用，否则沿门前法线偏移 0.9m）
        if isinstance(door, dict) and (door.get("frontPos") or door.get("approachPos")):
            fx, fy = _extract_xy(door.get("frontPos") or door.get("approachPos"))
        elif isinstance(door, dict) and "outsideX" in door and "outsideY" in door:
            fx, fy = float(door["outsideX"]), float(door["outsideY"])
        elif isinstance(door, dict) and isinstance(door.get("normal"), (list, tuple)) and len(door["normal"]) >= 2:
            nx, ny = float(door["normal"][0]), float(door["normal"][1])
            nlen = math.hypot(nx, ny) or 1.0
            fx, fy = dx + (nx / nlen) * 0.9, dy + (ny / nlen) * 0.9
        else:
            fx, fy = dx + default_forward[0] * 0.9, dy + default_forward[1] * 0.9

        landmarks.append(
            {
                "id": f"lm_{door_id}",
                "name": door_name,
                "kind": str(door.get("kind", "landmark")) if isinstance(door, dict) else "landmark",
                "x": round(fx, 4),
                "y": round(fy, 4),
                "doorWorld": [round(dx, 4), round(dy, 4)],
                "layer": layer,
                "sourceInstanceId": instance_id,
            }
        )
        junctions.append(
            {
                "id": f"jnc_{door_id}",
                "x": round(fx, 4),
                "y": round(fy, 4),
                "layer": layer,
                "sourceInstanceId": instance_id,
            }
        )

    for idx, lan in enumerate(assembled.get("lanternAnchors") or [], start=1):
        lx, ly = _extract_xy(lan)
        lan_id = str(lan.get("id")) if isinstance(lan, dict) and lan.get("id") else f"{instance_id}_lantern_{idx}"
        lan_name = (
            str(lan.get("name") or lan.get("label"))
            if isinstance(lan, dict) and (lan.get("name") or lan.get("label"))
            else f"{instance_id} 檐下灯笼 {idx}"
        )
        atmosphere_zones.append(
            {
                "id": f"atm_{lan_id}",
                "name": lan_name,
                "kind": "lantern",
                "x": round(lx, 4),
                "y": round(ly, 4),
                "radius": float(lan.get("radius", 2.2)) if isinstance(lan, dict) else 2.2,
                "intensity": float(lan.get("intensity", 0.85)) if isinstance(lan, dict) else 0.85,
                "layer": int(lan.get("layer", 0)) if isinstance(lan, dict) else 0,
                "sourceInstanceId": instance_id,
            }
        )

    return {
        "blocks": blocks,
        "landmarks": landmarks,
        "junctions": junctions,
        "atmosphereZones": atmosphere_zones,
    }


def _dedupe_by_id(items: list[dict[str, Any]], prefix: str) -> list[dict[str, Any]]:
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(items, start=1):
        copied = dict(item)
        raw_id = str(copied.get("id") or f"{prefix}_{idx}").strip()
        final_id = raw_id
        suffix = 2
        while final_id in seen:
            final_id = f"{raw_id}_{suffix}"
            suffix += 1
        seen.add(final_id)
        copied["id"] = final_id
        out.append(copied)
    return out


def collect_region_feature_specs(recipe: dict[str, Any]) -> list[dict[str, Any]]:
    """收集并归一化区域配方中的 `features` 与兼容别名 `landmarks3d` 地标装配规格。"""
    raw_items = list(recipe.get("features") or []) + list(recipe.get("landmarks3d") or [])
    normalized: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_items, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"区域地标 features[{idx - 1}] 必须为对象: {item!r}")
        kind = str(item.get("kind") or "").strip()
        if not kind:
            raise ValueError(f"区域地标 features[{idx - 1}] 缺少必填字段 kind")
        pos_raw = item.get("pos") or [0.0, 0.0, 0.0]
        fx = float(pos_raw[0])
        fy = float(pos_raw[1])
        fz = float(pos_raw[2]) if len(pos_raw) > 2 else 0.0
        fid = str(item.get("instanceId") or f"feat_{kind}_{idx}").strip()
        rot_deg = float(item.get("rotDeg", 0.0))
        params = dict(item.get("params") or {})
        spec = {
            "instanceId": fid,
            "kind": kind,
            "pos": [fx, fy, fz],
            "rotDeg": rot_deg,
            "params": params,
        }
        if item.get("name"):
            spec["name"] = str(item["name"])
        normalized.append(spec)
    return normalized


def assemble_region_meta(
    *,
    recipe: dict[str, Any],
    recipe_path: Path,
    render_spec: dict[str, Any],
    building_summaries: list[dict[str, Any]],
    derived_blocks: list[dict[str, Any]],
    derived_landmarks: list[dict[str, Any]],
    derived_junctions: list[dict[str, Any]],
    derived_atmosphere: list[dict[str, Any]],
    building_recipe_deps: list[dict[str, Any]],
    parts_used: set[str],
    sliced_package: dict[str, Any] | None,
    with_mannequin: bool,
    feature_summaries: list[dict[str, Any]] | None = None,
    floor_file: Path | None = None,
    assets_base_url_override: str | None = None,
    contract: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """生成严格符合 `legendary.region.meta.v1` schema 的区域元数据文档。"""
    cfg = contract if contract is not None else load_contract()
    metrics = get_contract_metrics(cfg)

    origin_xy = (render_spec["worldOriginM"][0], render_spec["worldOriginM"][1])
    target_w = render_spec["targetWidthPx"]
    target_h = render_spec["targetHeightPx"]
    aim_h = render_spec["aimHeightM"]

    anchors = build_calibration_anchors(
        origin_xy=origin_xy,
        width_px=target_w,
        height_px=target_h,
        aim_height_m=aim_h,
        contract=cfg,
    )

    blocks = _dedupe_by_id(derived_blocks + list(recipe.get("extraBlocks") or []) + list(recipe.get("blocks") or []), "blk")
    junctions = _dedupe_by_id(derived_junctions + list(recipe.get("junctions") or []), "jnc")
    landmarks = _dedupe_by_id(derived_landmarks + list(recipe.get("landmarks") or []), "lm")
    spawns = _dedupe_by_id(list(recipe.get("spawns") or []), "spn")
    atmosphere_zones = _dedupe_by_id(derived_atmosphere + list(recipe.get("atmosphereZones") or []), "atm")

    region_id = str(recipe.get("regionId") or recipe_path.stem)
    revision = str(recipe.get("revision") or "r1")

    assets_base_url = str(
        (recipe.get("assets") or {}).get("baseUrl")
        or assets_base_url_override
        or f"/visual-a01/{region_id}"
    )
    assets_info: dict[str, Any] = {
        "baseUrl": assets_base_url,
        "scene": "scene.webp",
        "height": "height.png",
        "light": "light.png",
        "bakedShadows": True,
    }
    if floor_file is not None and floor_file.exists():
        assets_info["floor"] = floor_file.name

    chunks_meta: list[dict[str, Any]] = []
    if sliced_package is not None:
        assets_info["files"] = sliced_package["files"]
        assets_info["webpQuality"] = sliced_package["webpQuality"]
        for ch in sliced_package["chunks"]:
            local_col = int(ch.get("localCol", ch["col"]))
            local_row = int(ch.get("localRow", ch["row"]))
            chunks_meta.append(
                {
                    "col": local_col,
                    "row": local_row,
                    "globalCol": int(ch["col"]),
                    "globalRow": int(ch["row"]),
                    "key": f"c{ch['col']}_r{ch['row']}",
                    "scene": ch["files"]["scene"]["path"],
                    "height": ch["files"]["height"]["path"],
                    "light": ch["files"]["light"]["path"],
                    "sceneBytes": int(ch["files"]["scene"]["bytes"]),
                    "sha256": {
                        "scene": ch["files"]["scene"]["sha256"],
                        "height": ch["files"]["height"]["sha256"],
                        "light": ch["files"]["light"]["sha256"],
                    },
                }
            )

    building_dep_by_recipe = {d["recipe"]: d for d in building_recipe_deps}
    dep_buildings = [
        {
            "instanceId": b["instanceId"],
            "recipeId": b["recipe"],
            "revision": str(building_dep_by_recipe.get(b["recipe"], {}).get("version", "v1")),
            "sha256": str(building_dep_by_recipe.get(b["recipe"], {}).get("sha256", "")),
        }
        for b in building_summaries
    ]

    features_list = list(feature_summaries or [])
    dep_features = [
        {
            "instanceId": f["instanceId"],
            "kind": f["kind"],
            "partsUsed": list(f.get("partsUsed") or []),
        }
        for f in features_list
    ]

    return {
        "schema": REGION_META_SCHEMA,
        "contractSchema": metrics["schema"],
        "regionId": region_id,
        "revision": revision,
        "name": str(recipe.get("name") or region_id),
        "biome": str(recipe.get("biome") or "city-gate"),
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "seed": int(recipe.get("seed", 20261227)),
        "withMannequin": bool(with_mannequin),
        "worldOriginM": render_spec["worldOriginM"],
        "bounds": render_spec["bounds"],
        "camera": {
            "type": metrics["camera_type"],
            "eulerOrder": metrics["euler_order"],
            "eulerDeg": list(metrics["euler_deg"]),
            "pxPerMeter": metrics["px_per_meter"],
        },
        "projection": {
            "width": target_w,
            "height": target_h,
            "reviewWidth": target_w,
            "worldWidth": round(target_w / metrics["px_per_meter"], 6),
            "pxPerMeter": metrics["px_per_meter"],
            "logicUnitsPerMeter": metrics["logic_units_per_meter"],
            "aimHeight": aim_h,
            "heightMinM": metrics["height_min"],
            "heightMaxM": metrics["height_max"],
            "heightRange": metrics["height_max"] - metrics["height_min"],
            "heroHeight": metrics["hero_height_m"],
            "speed": float((recipe.get("projection") or {}).get("speed", 3.2)),
        },
        "chunkGrid": {
            "chunkSize": render_spec["chunkSizePx"],
            "cols": render_spec["cols"],
            "rows": render_spec["rows"],
            "baseCol": render_spec["baseCol"],
            "baseRow": render_spec["baseRow"],
            "overlapPx": render_spec["overlapPx"],
            "renderWidthPx": render_spec["renderWidthPx"],
            "renderHeightPx": render_spec["renderHeightPx"],
        },
        "calibrationAnchors": anchors,
        "assets": assets_info,
        "chunks": chunks_meta,
        "buildings": building_summaries,
        "features": features_list,
        "blocks": blocks,
        "junctions": junctions,
        "landmarks": landmarks,
        "spawns": spawns,
        "atmosphereZones": atmosphere_zones,
        "dependencies": {
            "recipe": str(recipe_path.resolve()),
            "buildings": dep_buildings,
            "features": dep_features,
            "partsUsed": sorted(parts_used),
            "regionRecipe": {
                "path": str(recipe_path.resolve()),
                "sha256": sha256_file(recipe_path),
            },
            "worldContract": {
                "path": str(CONTRACT_PATH.resolve()),
                "sha256": sha256_file(CONTRACT_PATH),
            },
            "buildingRecipes": building_recipe_deps,
        },
    }


# ---------------------------------------------------------------------------
# 2. Blender 4.5 场景搭建、材质装配与渲染（延迟导入 bpy）
# ---------------------------------------------------------------------------
def _make_procedural_fallback_material(
    name: str,
    rgb: tuple[float, float, float],
    roughness: float = 0.78,
    noise_scale: float = 4.0,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
):
    import bpy

    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(geom.outputs["Position"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (rgb[0] * 0.72, rgb[1] * 0.72, rgb[2] * 0.72, 1.0)
    ramp.color_ramp.elements[1].color = (min(1.0, rgb[0] * 1.18), min(1.0, rgb[1] * 1.18), min(1.0, rgb[2] * 1.18), 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def _build_ancient_flagstone_material(
    name: str,
    *,
    slab_w: float = 0.96,
    slab_l: float = 0.58,
    mortar_size: float = 0.024,
    rot_deg: float = 0.0,
    color1: tuple[float, float, float] = (0.27, 0.27, 0.255),
    color2: tuple[float, float, float] = (0.40, 0.39, 0.365),
    mortar_rgb: tuple[float, float, float] = (0.09, 0.09, 0.085),
    moss_strength: float = 0.16,
    rough_base: float = 0.78,
):
    """古城大块错缝手工青石板风化路面材质（告别机械小方格，对标 A01-v1 历史厚重石街）。"""
    import bpy

    if name in bpy.data.materials:
        return bpy.data.materials[name]

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    links = nt.links

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (1280, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (960, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    geom.location = (-1500, 0)

    # 1) 按街道走向旋转世界坐标 + 极轻微噪点扰动，模拟百年手工凿石微歪缝隙
    mp_rot = nt.nodes.new("ShaderNodeMapping")
    mp_rot.location = (-1260, 220)
    mp_rot.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(-rot_deg))
    links.new(geom.outputs["Position"], mp_rot.inputs["Vector"])

    warp = nt.nodes.new("ShaderNodeTexNoise")
    warp.location = (-1040, 440)
    warp.inputs["Scale"].default_value = 1.85
    warp.inputs["Detail"].default_value = 5.0
    warp.inputs["Roughness"].default_value = 0.65
    links.new(geom.outputs["Position"], warp.inputs["Vector"])

    warp_mix = nt.nodes.new("ShaderNodeMix")
    warp_mix.data_type = "VECTOR"
    warp_mix.inputs["Factor"].default_value = 0.018
    warp_mix.location = (-820, 260)
    links.new(mp_rot.outputs["Vector"], warp_mix.inputs["A"])
    links.new(warp.outputs["Color"], warp_mix.inputs["B"])

    # 大尺度错缝青石板阵列（宽 ~0.96m × 长 ~0.58m，单块色泽深浅自然起伏）
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.location = (-540, 260)
    brick.offset = 0.5
    brick.offset_frequency = 2
    brick.squash = 1.0
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Brick Width"].default_value = slab_w
    brick.inputs["Row Height"].default_value = slab_l
    brick.inputs["Mortar Size"].default_value = mortar_size
    brick.inputs["Mortar Smooth"].default_value = 0.28
    brick.inputs["Bias"].default_value = -0.04
    brick.inputs["Color1"].default_value = (*color1, 1.0)
    brick.inputs["Color2"].default_value = (*color2, 1.0)
    brick.inputs["Mortar"].default_value = (*mortar_rgb, 1.0)
    links.new(warp_mix.outputs["Result"], brick.inputs["Vector"])

    col_sock = brick.outputs["Color"]
    normal_sock = None
    rough_tex_sock = None

    # 2) 叠乘 Poly Haven CC0 stone_tiles_02 / mossy_rock 真实石面微肌理、粗糙度与法线
    try:
        from kit.pbr_materials import _load_image, get_polyhaven_root, load_registry

        root = get_polyhaven_root()
        reg = load_registry()
        tex_entry = reg.get("textures", {}).get("mossy_rock") or reg.get("textures", {}).get("stone_tiles_02")
        if tex_entry:
            maps = tex_entry["maps"]
            mp_tex = nt.nodes.new("ShaderNodeMapping")
            mp_tex.location = (-1040, -280)
            mp_tex.inputs["Scale"].default_value = (0.32, 0.32, 0.32)
            links.new(geom.outputs["Position"], mp_tex.inputs["Vector"])

            if "diffuse" in maps:
                td = nt.nodes.new("ShaderNodeTexImage")
                td.location = (-740, -140)
                td.image = _load_image(root / maps["diffuse"]["relativePath"], "sRGB")
                td.projection = "BOX"
                td.projection_blend = 0.30
                links.new(mp_tex.outputs["Vector"], td.inputs["Vector"])

                hsv = nt.nodes.new("ShaderNodeHueSaturation")
                hsv.location = (-460, -140)
                hsv.inputs["Saturation"].default_value = 0.26
                hsv.inputs["Value"].default_value = 1.24
                links.new(td.outputs["Color"], hsv.inputs["Color"])

                mul_detail = nt.nodes.new("ShaderNodeMix")
                mul_detail.data_type = "RGBA"
                mul_detail.blend_type = "MULTIPLY"
                mul_detail.inputs["Factor"].default_value = 0.44
                mul_detail.location = (-180, 220)
                links.new(col_sock, mul_detail.inputs["A"])
                links.new(hsv.outputs["Color"], mul_detail.inputs["B"])
                col_sock = mul_detail.outputs["Result"]

            if "roughness" in maps:
                tr = nt.nodes.new("ShaderNodeTexImage")
                tr.location = (-740, -400)
                tr.image = _load_image(root / maps["roughness"]["relativePath"], "Non-Color")
                tr.projection = "BOX"
                tr.projection_blend = 0.30
                links.new(mp_tex.outputs["Vector"], tr.inputs["Vector"])
                rough_tex_sock = tr.outputs["Color"]

            if "normal" in maps:
                tn = nt.nodes.new("ShaderNodeTexImage")
                tn.location = (-740, -660)
                tn.image = _load_image(root / maps["normal"]["relativePath"], "Non-Color")
                tn.projection = "BOX"
                tn.projection_blend = 0.30
                links.new(mp_tex.outputs["Vector"], tn.inputs["Vector"])

                nmap = nt.nodes.new("ShaderNodeNormalMap")
                nmap.location = (-180, -620)
                nmap.inputs["Strength"].default_value = 0.62
                links.new(tn.outputs["Color"], nmap.inputs["Color"])
                normal_sock = nmap.outputs["Normal"]
    except Exception:
        pass

    # 3) 双层世界连续大尺度潮痕、风化脏迹与车马磨尘（彻底消除平铺感）
    macro_dirt = nt.nodes.new("ShaderNodeTexNoise")
    macro_dirt.location = (-360, 560)
    macro_dirt.inputs["Scale"].default_value = 0.16
    macro_dirt.inputs["Detail"].default_value = 7.0
    macro_dirt.inputs["Roughness"].default_value = 0.72
    links.new(geom.outputs["Position"], macro_dirt.inputs["Vector"])

    dirt_ramp = nt.nodes.new("ShaderNodeValToRGB")
    dirt_ramp.location = (-120, 560)
    dirt_ramp.color_ramp.elements[0].position = 0.28
    dirt_ramp.color_ramp.elements[0].color = (0.64, 0.64, 0.60, 1.0)
    dirt_ramp.color_ramp.elements[1].position = 0.76
    dirt_ramp.color_ramp.elements[1].color = (1.12, 1.09, 1.04, 1.0)
    links.new(macro_dirt.outputs["Fac"], dirt_ramp.inputs["Fac"])

    dirt_mul = nt.nodes.new("ShaderNodeMix")
    dirt_mul.data_type = "RGBA"
    dirt_mul.blend_type = "MULTIPLY"
    dirt_mul.inputs["Factor"].default_value = 0.68
    dirt_mul.location = (180, 260)
    links.new(col_sock, dirt_mul.inputs["A"])
    links.new(dirt_ramp.outputs["Color"], dirt_mul.inputs["B"])
    col_sock = dirt_mul.outputs["Result"]

    # 4) 石缝与局部潮湿区微苔点缀（集中在石缝凹槽处，克制写实）
    if moss_strength > 0.0:
        moss_n = nt.nodes.new("ShaderNodeTexNoise")
        moss_n.location = (-120, 800)
        moss_n.inputs["Scale"].default_value = 0.55
        moss_n.inputs["Detail"].default_value = 8.0
        links.new(geom.outputs["Position"], moss_n.inputs["Vector"])

        moss_r = nt.nodes.new("ShaderNodeMapRange")
        moss_r.location = (120, 800)
        moss_r.inputs["From Min"].default_value = 0.48
        moss_r.inputs["From Max"].default_value = 0.72
        links.new(moss_n.outputs["Fac"], moss_r.inputs["Value"])

        # 石缝处苔藓更浓，石面更淡
        inv_brick = nt.nodes.new("ShaderNodeMath")
        inv_brick.operation = "SUBTRACT"
        inv_brick.inputs[0].default_value = 1.0
        inv_brick.location = (120, 600)
        links.new(brick.outputs["Fac"], inv_brick.inputs[1])

        moss_fac = nt.nodes.new("ShaderNodeMath")
        moss_fac.operation = "MULTIPLY"
        moss_fac.location = (340, 720)
        links.new(moss_r.outputs["Result"], moss_fac.inputs[0])
        links.new(inv_brick.outputs["Value"], moss_fac.inputs[1])

        moss_amt = nt.nodes.new("ShaderNodeMath")
        moss_amt.operation = "MULTIPLY"
        moss_amt.inputs[1].default_value = min(1.0, moss_strength * 2.2)
        moss_amt.location = (520, 720)
        links.new(moss_fac.outputs["Value"], moss_amt.inputs[0])

        moss_mix = nt.nodes.new("ShaderNodeMix")
        moss_mix.data_type = "RGBA"
        moss_mix.location = (680, 260)
        moss_mix.inputs["B"].default_value = (0.068, 0.095, 0.042, 1.0)
        links.new(moss_amt.outputs["Value"], moss_mix.inputs["Factor"])
        links.new(col_sock, moss_mix.inputs["A"])
        col_sock = moss_mix.outputs["Result"]

    links.new(col_sock, bsdf.inputs["Base Color"])

    # 5) 粗糙度随大尺度潮痕起伏（干处哑光 0.86，略潮石面 0.60）
    r_map = nt.nodes.new("ShaderNodeMapRange")
    r_map.location = (380, -240)
    r_map.inputs["From Min"].default_value = 0.30
    r_map.inputs["From Max"].default_value = 0.74
    r_map.inputs["To Min"].default_value = max(0.45, rough_base - 0.16)
    r_map.inputs["To Max"].default_value = min(0.95, rough_base + 0.12)
    links.new(macro_dirt.outputs["Fac"], r_map.inputs["Value"])
    if rough_tex_sock is not None:
        r_mix = nt.nodes.new("ShaderNodeMix")
        r_mix.data_type = "FLOAT"
        r_mix.inputs["Factor"].default_value = 0.35
        r_mix.location = (640, -260)
        links.new(r_map.outputs["Result"], r_mix.inputs["A"])
        links.new(rough_tex_sock, r_mix.inputs["B"])
        links.new(r_mix.outputs["Result"], bsdf.inputs["Roughness"])
    else:
        links.new(r_map.outputs["Result"], bsdf.inputs["Roughness"])

    # 6) 清晰深邃的青石板凹缝 Bump + CC0 颗粒法线叠加
    bump_brick = nt.nodes.new("ShaderNodeBump")
    bump_brick.location = (520, -560)
    bump_brick.inputs["Strength"].default_value = 0.65
    bump_brick.inputs["Distance"].default_value = 0.032
    bump_brick.invert = True
    links.new(brick.outputs["Fac"], bump_brick.inputs["Height"])
    if normal_sock is not None:
        links.new(normal_sock, bump_brick.inputs["Normal"])
    links.new(bump_brick.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def build_region_material_library() -> dict[str, Any]:
    """装配区域写实 PBR 材质包：优先使用本地 CC0 扫描贴图与大尺度手工青石板着色器，缺贴图时优雅回退。"""
    mats: dict[str, Any] = {}
    pbr_specs = {
        "curb_stone": ("M_Region_CurbStone", "mossy_stone_wall", dict(scale=0.55, sat=0.38, val=0.80, tint_rgb=(0.86, 0.85, 0.80), tint_strength=0.38, rough_bias=0.14, moss_strength=0.18)),
        "dirt_road": ("M_Region_DirtRoad", "brown_mud_leaves_01", dict(scale=0.42, sat=0.62, val=0.66, rough_bias=0.14, moss_strength=0.06)),
        "stone_base": ("M_Region_StoneBase", "mossy_stone_wall", dict(scale=0.58, sat=0.42, val=0.76, tint_rgb=(0.86, 0.85, 0.81), tint_strength=0.36, rough_bias=0.10, moss_strength=0.22, damp_height=0.55)),
        "stone_cap": ("M_Region_StoneCap", "mossy_cobblestone", dict(scale=0.44, sat=0.42, val=0.84, tint_rgb=(0.90, 0.88, 0.82), tint_strength=0.32, rough_bias=0.10, moss_strength=0.18)),
        "brick_wall": ("M_Region_BrickWall", "mossy_stone_wall", dict(scale=0.64, sat=0.48, val=0.68, tint_rgb=(0.78, 0.77, 0.72), tint_strength=0.40, moss_strength=0.20, damp_height=0.85)),
        "cottage_wall": ("M_Region_CottageWall", "mossy_stone_wall", dict(scale=0.62, sat=0.50, val=0.70, tint_rgb=(0.82, 0.80, 0.74), tint_strength=0.35, moss_strength=0.24, damp_height=0.90)),
        "plaster_wall": ("M_Region_PlasterWall", "mossy_stone_wall", dict(scale=0.35, sat=0.22, val=0.84, tint_rgb=(0.87, 0.84, 0.77), tint_strength=0.65, rough_bias=0.18, moss_strength=0.12, damp_height=0.65)),
        "roof_tile": ("M_Region_RoofTile", "grey_roof_tiles_02", dict(scale=0.68, sat=0.44, val=0.54, tint_rgb=(0.74, 0.78, 0.80), tint_strength=0.44, rough_bias=0.14, moss_strength=0.26)),
        "roof_tile_dark": ("M_Region_RoofTileDark", "grey_roof_tiles_02", dict(scale=0.68, sat=0.42, val=0.42, tint_rgb=(0.66, 0.70, 0.74), tint_strength=0.48, rough_bias=0.16, moss_strength=0.34)),
        "old_wood": ("M_Region_OldWood", "old_wooden_floor_01", dict(scale=0.82, sat=0.66, val=0.46, tint_rgb=(0.66, 0.46, 0.30), tint_strength=0.48, rough_bias=0.14)),
        "dark_wood": ("M_Region_DarkWood", "old_wooden_floor_01", dict(scale=0.85, sat=0.58, val=0.34, tint_rgb=(0.52, 0.36, 0.24), tint_strength=0.52, rough_bias=0.16)),
        "red_wood": ("M_Region_RedWood", "old_wooden_floor_01", dict(scale=0.82, sat=0.74, val=0.44, tint_rgb=(0.56, 0.16, 0.12), tint_strength=0.62, rough_bias=0.12)),
    }
    fallback_rgb = {
        "curb_stone": (0.40, 0.39, 0.36),
        "dirt_road": (0.32, 0.25, 0.18),
        "stone_base": (0.36, 0.36, 0.34),
        "stone_cap": (0.44, 0.43, 0.39),
        "brick_wall": (0.32, 0.32, 0.30),
        "cottage_wall": (0.36, 0.35, 0.32),
        "plaster_wall": (0.64, 0.61, 0.54),
        "roof_tile": (0.16, 0.18, 0.20),
        "roof_tile_dark": (0.11, 0.13, 0.15),
        "old_wood": (0.24, 0.15, 0.09),
        "dark_wood": (0.15, 0.10, 0.06),
        "red_wood": (0.34, 0.09, 0.07),
    }

    # 大尺度手工青石板风化路面（全主城街道共用，精准对标 A01-v1 人物脚下 ~0.75m×0.48m 百年青石板尺度）
    mats["stone_street"] = _build_ancient_flagstone_material(
        "M_Region_StoneStreet",
        slab_w=0.72,
        slab_l=0.46,
        mortar_size=0.020,
        rot_deg=0.0,
        color1=(0.24, 0.24, 0.23),
        color2=(0.37, 0.36, 0.335),
        mortar_rgb=(0.085, 0.085, 0.080),
        moss_strength=0.16,
        rough_base=0.84,
    )
    mats["flagstone_road"] = _build_ancient_flagstone_material(
        "M_Region_FlagstoneRoad",
        slab_w=0.80,
        slab_l=0.50,
        mortar_size=0.019,
        rot_deg=0.0,
        color1=(0.28, 0.275, 0.258),
        color2=(0.43, 0.415, 0.382),
        mortar_rgb=(0.090, 0.090, 0.084),
        moss_strength=0.11,
        rough_base=0.78,
    )
    mats["ancient_flagstone"] = mats["flagstone_road"]
    # 临川主城专用暖色地貌：暖砂青石混合地砖（对齐 linchuan-master-city-v2.jpg 暖阳石板城景，
    # 彻底消灭大片光秃秃纯色黄沙），并结合 CC0 PBR 夯土与苔藓草岸。
    mats["warm_plaza"] = _build_ancient_flagstone_material(
        "M_Region_WarmPlaza",
        slab_w=0.92,
        slab_l=0.60,
        mortar_size=0.018,
        rot_deg=45.0,
        color1=(0.35, 0.32, 0.27),
        color2=(0.48, 0.44, 0.37),
        mortar_rgb=(0.13, 0.12, 0.10),
        moss_strength=0.14,
        rough_base=0.82,
    )
    mats["warm_earth"] = _make_procedural_fallback_material(
        "M_Region_WarmEarth", (0.42, 0.34, 0.23), roughness=0.92, noise_scale=7.5
    )
    mats["grass_bank"] = _make_procedural_fallback_material(
        "M_Region_GrassBank", (0.16, 0.26, 0.10), roughness=0.94, noise_scale=8.0
    )
    try:
        from kit.pbr_materials import build_pbr_material, load_registry

        _tex_reg = load_registry().get("textures", {})
        if "brown_mud_leaves_01" in _tex_reg:
            mats["warm_earth"] = build_pbr_material(
                "M_Region_WarmEarth_PBR",
                "brown_mud_leaves_01",
                scale=0.38,
                sat=0.54,
                val=0.84,
                tint_rgb=(0.86, 0.76, 0.60),
                tint_strength=0.45,
                rough_bias=0.16,
                moss_strength=0.10,
            )
        if "mossy_rock" in _tex_reg:
            mats["grass_bank"] = build_pbr_material(
                "M_Region_GrassBank_PBR",
                "mossy_rock",
                scale=0.42,
                sat=0.76,
                val=0.56,
                tint_rgb=(0.44, 0.64, 0.30),
                tint_strength=0.62,
                rough_bias=0.18,
                moss_strength=0.48,
            )
    except Exception:
        pass
    mats["rut_groove"] = _make_procedural_fallback_material(
        "M_Region_RutGroove", (0.15, 0.148, 0.140), roughness=0.68, noise_scale=3.2
    )
    mats["rut_border"] = _build_ancient_flagstone_material(
        "M_Region_RutBorder",
        slab_w=1.65,
        slab_l=0.38,
        mortar_size=0.018,
        rot_deg=90.0,
        color1=(0.33, 0.32, 0.295),
        color2=(0.45, 0.435, 0.405),
        mortar_rgb=(0.10, 0.10, 0.095),
        moss_strength=0.08,
        rough_base=0.72,
    )
    mats["weed_grass_dark"] = _make_procedural_fallback_material("M_Region_WeedDark", (0.055, 0.088, 0.036), roughness=0.72, noise_scale=8.0)
    mats["weed_grass_olive"] = _make_procedural_fallback_material("M_Region_WeedOlive", (0.125, 0.145, 0.058), roughness=0.68, noise_scale=8.0)
    mats["moss_patch"] = _make_procedural_fallback_material("M_Region_MossPatch", (0.072, 0.105, 0.044), roughness=0.88, noise_scale=6.5)
    mats["fallen_leaf"] = _make_procedural_fallback_material("M_Region_FallenLeaf", (0.24, 0.17, 0.085), roughness=0.78, noise_scale=10.0)

    pbr_available = True
    try:
        from kit.pbr_materials import build_pbr_material, load_registry

        reg = load_registry()
        tex_reg = reg.get("textures", {})
    except Exception as exc:
        print(f"[build_region] 警告：未加载 CC0 PBR 资产库，回退至程序化材质 ({exc})")
        pbr_available = False
        tex_reg = {}

    for key, (mat_name, tex_id, kwargs) in pbr_specs.items():
        if pbr_available and tex_id in tex_reg:
            try:
                mats[key] = build_pbr_material(mat_name, tex_id, **kwargs)
                continue
            except Exception as exc:
                print(f"[build_region] 警告：材质 {key}({tex_id}) 加载失败，回退程序化材质 ({exc})")
        mats[key] = _make_procedural_fallback_material(mat_name, fallback_rgb[key], roughness=0.80)

    # 通用补充材质（窗纸、铜件、灯笼、酒旗、阴影代理叶片、尺度人偶）
    mats["paper_window"] = _make_procedural_fallback_material(
        "M_Region_PaperWindow", (0.76, 0.67, 0.50), roughness=0.72, noise_scale=8.0,
        emission=(0.92, 0.58, 0.24), emission_strength=0.45,
    )
    mats["bronze"] = _make_procedural_fallback_material("M_Region_Bronze", (0.28, 0.23, 0.14), roughness=0.42)
    mats["banner_cloth"] = _make_procedural_fallback_material("M_Region_BannerCloth", (0.58, 0.48, 0.32), roughness=0.84)
    mats["lantern"] = _make_procedural_fallback_material(
        "M_Region_Lantern", (0.48, 0.09, 0.04), roughness=0.60,
        emission=(0.95, 0.34, 0.09), emission_strength=3.2,
    )
    mats["bamboo_leaf_dark"] = _make_procedural_fallback_material("M_Region_GoboLeaf", (0.042, 0.072, 0.024), roughness=0.56)
    mats["mannequin_body"] = _make_procedural_fallback_material("M_Region_Mannequin", (0.22, 0.42, 0.52), roughness=0.55)
    mats["mannequin_head"] = _make_procedural_fallback_material("M_Region_MannequinHead", (0.78, 0.64, 0.52), roughness=0.50)

    # 常用别名兼容建筑套件不同键名
    mats.setdefault("wood", mats["old_wood"])
    mats.setdefault("timber", mats["old_wood"])
    mats.setdefault("stone", mats["stone_base"])
    mats.setdefault("tile", mats["roof_tile"])
    mats.setdefault("wall", mats["plaster_wall"])
    mats.setdefault("brick", mats["brick_wall"])
    return mats


def reset_and_setup_cycles(samples: int = 32, exposure: float = 0.14):
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"

    prefs = bpy.context.preferences.addons["cycles"].preferences
    device_set = False
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                scene.cycles.device = "GPU"
                device_set = True
                print(f"[build_region] 启用 Cycles GPU 加速: {backend} ({', '.join(d.name for d in gpus)})")
                break
        except Exception:
            continue
    if not device_set:
        scene.cycles.device = "CPU"
        print("[build_region] 未检测到可用 OptiX/CUDA GPU，自动回退 Cycles CPU")

    scene.cycles.samples = int(samples)
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPTIX" if device_set else "OPENIMAGEDENOISE"
    except Exception:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 3
    scene.cycles.transparent_max_bounces = 16
    scene.cycles.sample_clamp_indirect = 6.0

    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.dither_intensity = 0.0

    scene.view_settings.view_transform = "AgX"
    for look in ("AgX - Base Contrast", "AgX - Medium Low Contrast"):
        try:
            scene.view_settings.look = look
            break
        except Exception:
            continue
    scene.view_settings.exposure = float(exposure)
    scene.view_settings.gamma = 1.0
    return scene


def setup_region_lighting(scene: Any, sun_cfg: dict[str, Any] | None = None):
    import bpy
    from mathutils import Vector

    cfg = sun_cfg or {}
    raw_dir = cfg.get("direction") or [-0.62, -0.46, 0.63]
    sun_dir = Vector((float(raw_dir[0]), float(raw_dir[1]), float(raw_dir[2]))).normalized()

    sun_data = bpy.data.lights.new("Region_Sun", type="SUN")
    sun_data.energy = float(cfg.get("energy", 4.9))
    sun_data.angle = math.radians(float(cfg.get("angleDeg", 3.0)))
    sun_col = cfg.get("color") or [1.0, 0.86, 0.65]
    sun_data.color = (float(sun_col[0]), float(sun_col[1]), float(sun_col[2]))
    sun_obj = bpy.data.objects.new("Region_Sun", sun_data)
    sun_obj.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun_obj)

    world = bpy.data.worlds.new("Region_World")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    sky_col = cfg.get("skyColor") or [0.19, 0.25, 0.30]
    bg.inputs["Color"].default_value = (float(sky_col[0]), float(sky_col[1]), float(sky_col[2]), 1.0)
    bg.inputs["Strength"].default_value = float(cfg.get("skyStrength", 0.82))
    return sun_dir


def _create_box_object(
    name: str,
    col: Any,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    rot_deg: float,
    mat: Any,
    bevel: float = 0.0,
):
    from kit.arch_modules import Parts

    parts = Parts()
    parts.box(center, size, mat, rot_euler=(0.0, 0.0, math.radians(rot_deg)))
    return parts.flush(name, col, bevel=bevel, smooth=False)


def build_region_ground(
    col_ground: Any,
    ground_cfg: dict[str, Any],
    render_spec: dict[str, Any],
    mats: dict[str, Any],
) -> list[Any]:
    """构建区域底板、街面石板带与路缘，并统一标记 `pass_role = "ground"`。"""
    objs: list[Any] = []
    ox, oy = render_spec["worldOriginM"]
    min_x, min_y, max_x, max_y = render_spec["bounds"]
    base_size = ground_cfg.get("baseSizeM")
    if base_size and len(base_size) >= 2:
        bw, bd = float(base_size[0]), float(base_size[1])
    else:
        bw = max(48.0, (max_x - min_x) + 32.0)
        bd = max(48.0, (max_y - min_y) + 32.0)
    base_z = float(ground_cfg.get("baseZ", 0.0))
    base_mat_key = str(ground_cfg.get("baseMaterial") or "stone_street")
    base_mat = mats.get(base_mat_key, mats["stone_street"])

    # 基础承接地面厚度 0.2m，顶面严格位于 base_z（默认 Z=0.0）
    base_obj = _create_box_object(
        "Ground_Base",
        col_ground,
        center=(ox, oy, base_z - 0.10),
        size=(bw, bd, 0.20),
        rot_deg=0.0,
        mat=base_mat,
    )
    mark_pass_role(base_obj, "ground")
    objs.append(base_obj)

    # 城市三层生态地貌的矩形承接层。它们位于底板上方极薄一层，作为可复用的
    # 配方数据入口；建筑、道路和河岸再在其上按原有 Z 规则装配，避免一次性硬编码。
    for idx, zone in enumerate(ground_cfg.get("terrainZones") or [], start=1):
        center = zone.get("center") or [0.0, 0.0]
        size = zone.get("size") or [8.0, 8.0]
        z_top = float(zone.get("z", 0.012))
        thickness = float(zone.get("thickness", 0.024))
        material = mats.get(str(zone.get("material") or "warm_earth"), mats["warm_earth"])
        if str(zone.get("shape", "box")).lower() in ("ellipse", "circle"):
            import bpy
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=48,
                radius=0.5,
                depth=thickness,
                location=(float(center[0]), float(center[1]), z_top - thickness * 0.5),
            )
            zone_obj = bpy.context.active_object
            zone_obj.name = f"Ground_TerrainZone_{idx}"
            zone_obj.scale = (float(size[0]), float(size[1]), 1.0)
            zone_obj.rotation_euler[2] = math.radians(float(zone.get("rotDeg", 0.0)))
            zone_obj.data.materials.append(material)
            for c in list(zone_obj.users_collection):
                c.objects.unlink(zone_obj)
            col_ground.objects.link(zone_obj)
        else:
            zone_obj = _create_box_object(
                f"Ground_TerrainZone_{idx}",
                col_ground,
                center=(float(center[0]), float(center[1]), z_top - thickness * 0.5),
                size=(float(size[0]), float(size[1]), thickness),
                rot_deg=float(zone.get("rotDeg", 0.0)),
                mat=material,
                bevel=0.02,
            )
        mark_pass_role(zone_obj, "ground")
        objs.append(zone_obj)

    for idx, strip in enumerate(ground_cfg.get("streetStrips") or [], start=1):
        cx, cy = float(strip["center"][0]), float(strip["center"][1])
        sw, sd = float(strip["size"][0]), float(strip["size"][1])
        rot_deg = float(strip.get("rotDeg", 0.0))
        z_top = float(strip.get("z", 0.008))
        thickness = float(strip.get("thickness", 0.04))
        mat_key = str(strip.get("material") or "flagstone_road")
        mat = mats.get(mat_key, mats["flagstone_road"])
        ob = _create_box_object(
            f"Ground_StreetStrip_{idx}",
            col_ground,
            center=(cx, cy, z_top - thickness * 0.5),
            size=(sw, sd, thickness),
            rot_deg=rot_deg,
            mat=mat,
            bevel=0.008,
        )
        mark_pass_role(ob, "ground")
        objs.append(ob)

    for idx, curb in enumerate(ground_cfg.get("curbs") or [], start=1):
        cx, cy = float(curb["center"][0]), float(curb["center"][1])
        cw, cd = float(curb["size"][0]), float(curb["size"][1])
        rot_deg = float(curb.get("rotDeg", 0.0))
        h = float(curb.get("height", 0.12))
        z_base = float(curb.get("z", 0.0))
        mat_key = str(curb.get("material") or "curb_stone")
        mat = mats.get(mat_key, mats["curb_stone"])
        ob = _create_box_object(
            f"Ground_Curb_{idx}",
            col_ground,
            center=(cx, cy, z_base + h * 0.5),
            size=(cw, cd, h),
            rot_deg=rot_deg,
            mat=mat,
            bevel=0.012,
        )
        mark_pass_role(ob, "ground")
        objs.append(ob)

    # 可选平行微凹车辙石槽 / 顺条路缘石沟（对标 A01-v1 百年车马磨蚀青石御道）
    wheel_ruts = ground_cfg.get("wheelRuts") or []
    if wheel_ruts:
        from mathutils import Matrix
        from kit.arch_modules import Parts

        for idx, rut in enumerate(wheel_ruts, start=1):
            cx, cy = float(rut["center"][0]), float(rut["center"][1])
            length_m = float(rut.get("lengthM", 26.0))
            rot_deg = float(rut.get("rotDeg", 0.0))
            spacing_m = float(rut.get("spacingM", 3.4))
            groove_w = float(rut.get("grooveWidthM", 0.16))
            border_w = float(rut.get("borderWidthM", 0.28))
            z_top = float(rut.get("z", 0.014))
            double_track = bool(rut.get("doubleTrack", True))

            xf = Matrix.Translation((cx, cy, 0.0)) @ Matrix.Rotation(math.radians(rot_deg), 4, "Z")
            rut_p = Parts(xf)
            offsets = (-spacing_m * 0.5, spacing_m * 0.5) if double_track else (0.0,)
            n_stones = max(6, int(length_m / 1.45))
            stone_l = length_m / n_stones
            for off_x in offsets:
                # 微凹深暗磨蚀槽底条
                rut_p.box((off_x, 0.0, z_top - 0.008), (groove_w, length_m, 0.020), mats["rut_groove"])
                # 槽底两侧规整顺长条磨圆护槽青石（略高于槽底 1.8cm，斜阳下形成极清晰的石槽光影线！）
                for side_b in (-1, 1):
                    bx = off_x + side_b * (groove_w * 0.5 + border_w * 0.5)
                    for iseg in range(n_stones):
                        sy = -length_m * 0.5 + (iseg + 0.5) * stone_l
                        rut_p.box(
                            (bx, sy, z_top + 0.003),
                            (border_w, stone_l - 0.022, 0.036),
                            mats["rut_border"],
                        )
            ob_rut = rut_p.flush(f"Ground_WheelRut_{idx}", col_ground, bevel=0.009, smooth=False)
            mark_pass_role(ob_rut, "ground")
            objs.append(ob_rut)

    # 可选墙根杂草、贴地苔藓斑块与枯黄落叶风化层（全部标记 pass_role="ground"）
    wall_weeds = ground_cfg.get("wallWeeds") or []
    if wall_weeds:
        from mathutils import Vector
        from kit.arch_modules import Parts

        weed_p = Parts()
        weed_mats = (mats["weed_grass_dark"], mats["weed_grass_olive"])
        for idx, strip in enumerate(wall_weeds, start=1):
            p0 = strip.get("start") or [0.0, 0.0]
            p1 = strip.get("end") or [1.0, 0.0]
            x0, y0 = float(p0[0]), float(p0[1])
            x1, y1 = float(p1[0]), float(p1[1])
            width_m = float(strip.get("widthM", 0.75))
            density = max(0.2, float(strip.get("density", 1.0)))
            w_seed = int(strip.get("seed", 1000 + idx * 37))
            wrng = random.Random(w_seed)

            dx, dy = x1 - x0, y1 - y0
            seg_len = math.hypot(dx, dy)
            if seg_len < 0.2:
                continue
            tx, ty = dx / seg_len, dy / seg_len
            nx, ny = -ty, tx

            # 1) 沿墙脚成簇生长贴地苔藓叶丛与自然杂草（完全采用有机叶片簇，杜绝任何几何方片！）
            n_clumps = max(6, int(seg_len * 3.2 * density))
            for _ in range(n_clumps):
                t = wrng.random()
                # 越靠近墙根杂草与苔藓越密，向外自然稀疏过渡
                lat = wrng.gauss(0.0, width_m * 0.26)
                lat = max(-width_m * 0.52, min(width_m * 0.52, lat))
                cx = x0 + dx * t + nx * lat
                cy = y0 + dy * t + ny * lat
                # 贴地低矮细碎苔草垫（平铺微翘，形成自然有机绿晕）
                for _ in range(wrng.randint(4, 7)):
                    ang_m = wrng.uniform(0.0, 2.0 * math.pi)
                    m_base = Vector((cx + wrng.uniform(-0.14, 0.14), cy + wrng.uniform(-0.14, 0.14), 0.012))
                    m_dir = Vector((math.cos(ang_m), math.sin(ang_m), wrng.uniform(0.08, 0.22)))
                    weed_p.leaf_blade(
                        m_base,
                        m_dir,
                        length=wrng.uniform(0.09, 0.19),
                        width=wrng.uniform(0.045, 0.085),
                        droop=wrng.uniform(0.01, 0.04),
                        mat=mats["moss_patch"],
                    )
                # 挺立微垂墙根野草丛（高 0.10~0.26m，贴地透气、不阻挡行走）
                n_blades = wrng.randint(8, 14)
                for _ in range(n_blades):
                    ang = wrng.uniform(0.0, 2.0 * math.pi)
                    b_base = Vector((cx + wrng.uniform(-0.09, 0.09), cy + wrng.uniform(-0.09, 0.09), 0.013))
                    b_dir = Vector((math.cos(ang) * 0.72, math.sin(ang) * 0.72, wrng.uniform(0.42, 0.92)))
                    weed_p.leaf_blade(
                        b_base,
                        b_dir,
                        length=wrng.uniform(0.11, 0.26),
                        width=wrng.uniform(0.024, 0.046),
                        droop=wrng.uniform(0.03, 0.09),
                        mat=wrng.choice(weed_mats),
                    )

            # 2) 少量细碎散落枯黄小叶（用微小有机叶片替代方块）
            n_leaves = max(4, int(seg_len * 2.2 * density))
            for _ in range(n_leaves):
                t = wrng.random()
                lat = wrng.uniform(-width_m * 0.75, width_m * 0.75)
                lx = x0 + dx * t + nx * lat
                ly = y0 + dy * t + ny * lat
                ang_l = wrng.uniform(0.0, 2.0 * math.pi)
                weed_p.leaf_blade(
                    Vector((lx, ly, 0.014)),
                    Vector((math.cos(ang_l), math.sin(ang_l), 0.04)),
                    length=wrng.uniform(0.06, 0.10),
                    width=wrng.uniform(0.03, 0.055),
                    droop=0.01,
                    mat=mats["fallen_leaf"],
                )

        if weed_p.verts:
            ob_weeds = weed_p.flush("Ground_WallWeeds_Weathering", col_ground, bevel=0.0, smooth=False)
            mark_pass_role(ob_weeds, "ground")
            objs.append(ob_weeds)

    return objs


def build_scale_mannequins(
    col_props: Any,
    mannequin_spec: Any,
    origin_xy: tuple[float, float],
    hero_height_m: float,
    mats: dict[str, Any],
) -> list[Any]:
    """仅在 `--with-mannequin` 评审模式下生成 1.75m 尺度参考人偶。"""
    from kit.arch_modules import Parts

    positions: list[tuple[float, float, float]] = []
    if mannequin_spec is True or mannequin_spec is None:
        positions.append((origin_xy[0], origin_xy[1], 0.0))
    elif isinstance(mannequin_spec, list):
        for entry in mannequin_spec:
            if isinstance(entry, dict) and "pos" in entry:
                p = entry["pos"]
                positions.append((float(p[0]), float(p[1]), float(p[2]) if len(p) > 2 else 0.0))
            elif isinstance(entry, (list, tuple)) and len(entry) >= 2:
                positions.append((float(entry[0]), float(entry[1]), float(entry[2]) if len(entry) > 2 else 0.0))

    scale = hero_height_m / 1.75
    created: list[Any] = []
    for idx, (mx, my, mz) in enumerate(positions, start=1):
        parts = Parts()
        # 脚底标定盘 + 双腿 + 躯干 + 头部（总高严格等于 hero_height_m）
        parts.box((mx, my, mz + 0.02 * scale), (0.52 * scale, 0.52 * scale, 0.04 * scale), mats["stone_cap"])
        for side in (-0.11, 0.11):
            parts.box((mx + side * scale, my, mz + 0.44 * scale), (0.14 * scale, 0.16 * scale, 0.80 * scale), mats["mannequin_body"])
        parts.box((mx, my, mz + 1.15 * scale), (0.44 * scale, 0.24 * scale, 0.62 * scale), mats["mannequin_body"])
        parts.box((mx, my, mz + 1.61 * scale), (0.22 * scale, 0.22 * scale, 0.28 * scale), mats["mannequin_head"])
        ob = parts.flush(f"Scale_Mannequin_{idx}", col_props, bevel=0.015)
        mark_pass_role(ob, "prop")
        created.append(ob)
    return created


def build_region_from_recipe(
    recipe_path: Path,
    *,
    samples: int | None = None,
    work_dir: Path | None = None,
    publish_dir: Path | None = None,
    save_blend: Path | None = None,
    with_mannequin: bool = False,
    export_floor: bool = False,
    skip_render: bool = False,
) -> dict[str, Any]:
    """在 Blender 中按区域配方完成建模、多通道渲染、标准切块与 `region.meta.json` 导出。"""
    import bpy
    from kit.arch_modules import build_canopy_gobo_proxy
    from kit.building_kit import (
        assemble_building_from_recipe,
        assemble_city_feature,
        build_city_material_palette,
        load_building_catalog,
        load_building_recipe,
    )
    from kit.render_passes import render_controlnet_and_25d_passes

    t0 = time.perf_counter()
    contract = load_contract()
    metrics = get_contract_metrics(contract)
    recipe = json.loads(recipe_path.read_text(encoding="utf-8"))
    render_spec = compute_region_render_spec(recipe, contract=contract)

    region_id = str(recipe.get("regionId") or recipe_path.stem)
    revision = str(recipe.get("revision") or "r1")
    seed = int(recipe.get("seed", 20261227))
    rng = random.Random(seed)

    if work_dir is None:
        work_dir = (ASSETS_ROOT / "work" / f"{region_id}-{revision}").resolve()
    work_dir.mkdir(parents=True, exist_ok=True)

    render_cfg = recipe.get("render") or {}
    final_samples = int(samples if samples is not None else render_cfg.get("samples", 32))
    sun_cfg = recipe.get("sun") or {}
    exposure = float(sun_cfg.get("exposure", 0.14))

    scene = reset_and_setup_cycles(samples=final_samples, exposure=exposure)
    sun_dir = setup_region_lighting(scene, sun_cfg=sun_cfg)

    col_ground = bpy.data.collections.new("Region_Ground")
    col_buildings = bpy.data.collections.new("Region_Buildings")
    col_features = bpy.data.collections.new("Region_Features")
    col_props = bpy.data.collections.new("Region_Props")
    col_gobo = bpy.data.collections.new("Region_Gobo")
    for col in (col_ground, col_buildings, col_features, col_props, col_gobo):
        scene.collection.children.link(col)

    mats = build_region_material_library()
    ground_cfg = recipe.get("ground") or {}
    terrain_cfg = ground_cfg.get("terrain")
    if isinstance(terrain_cfg, dict) and terrain_cfg.get("mode") == "blended_nature":
        from kit.suburb_kit import build_suburb_terrain

        avoid_circles: list[tuple[float, float, float]] = []
        for b_spec in recipe.get("buildings") or []:
            bp = b_spec.get("pos") or [0.0, 0.0]
            avoid_circles.append((float(bp[0]), float(bp[1]), 4.8))
        for f_spec in collect_region_feature_specs(recipe):
            fp = f_spec.get("pos") or [0.0, 0.0]
            r_avoid = 5.4 if f_spec.get("kind") in ("arch_bridge", "roadside_pavilion") else 2.2
            avoid_circles.append((float(fp[0]), float(fp[1]), r_avoid))
        build_suburb_terrain(scene, col_ground, col_props, terrain_cfg, render_spec, avoid_circles, rng)
    else:
        build_region_ground(col_ground, ground_cfg, render_spec, mats)

    # 加载建筑部件目录与主城建筑材质预设，逐栋装配模块化建筑
    catalog = load_building_catalog()
    building_mats = build_city_material_palette(catalog)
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
            origin=(bx, by, bz),
            rot_deg=rot_deg,
            instance_id=iid,
            mats=building_mats,
            rng=rng,
        )

        for obj in assembled.get("objects") or []:
            if not obj.get("pass_role"):
                mark_pass_role(obj, "structure")

        b_parts = [str(p) for p in (assembled.get("partsUsed") or [])]
        parts_used.update(b_parts)

        derived = _normalize_building_derived_data(iid, recipe_ref, rot_deg, assembled)
        derived_blocks.extend(derived["blocks"])
        derived_landmarks.extend(derived["landmarks"])
        derived_junctions.extend(derived["junctions"])
        derived_atmosphere.extend(derived["atmosphereZones"])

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
                "eaveBounds": assembled.get("eaveBounds"),
                "partsUsed": sorted(set(b_parts)),
            }
        )

    # 逐项装配主城公共地标 / 城门 / 牌坊 / 摊位 / 坊墙 / 广场碑鼎（features / landmarks3d）
    for feat_spec in collect_region_feature_specs(recipe):
        fid = feat_spec["instanceId"]
        kind = feat_spec["kind"]
        fx, fy, fz = feat_spec["pos"]
        rot_deg = float(feat_spec["rotDeg"])

        assembled_feat = assemble_city_feature(
            col_features,
            feat_spec,
            mats=building_mats,
            rng=rng,
        )

        for obj in assembled_feat.get("objects") or []:
            if not obj.get("pass_role"):
                mark_pass_role(obj, "structure")

        f_parts = [str(p) for p in (assembled_feat.get("partsUsed") or [])]
        parts_used.update(f_parts)

        derived_feat = _normalize_building_derived_data(fid, f"feature:{kind}", rot_deg, assembled_feat)
        derived_blocks.extend(derived_feat["blocks"])
        derived_landmarks.extend(derived_feat["landmarks"])
        derived_junctions.extend(derived_feat["junctions"])
        derived_atmosphere.extend(derived_feat["atmosphereZones"])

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
                "eaveBounds": assembled_feat.get("eaveBounds"),
                "partsUsed": sorted(set(f_parts)),
            }
        )

    # 可选林荫遮光代理（相机不可见、仅投射阴影）
    raw_gobos = recipe.get("goboShadows") or []
    if raw_gobos:
        zones: list[tuple[float, float, float]] = []
        for g in raw_gobos:
            if isinstance(g, dict):
                c = g.get("center") or [0.0, 0.0]
                zones.append((float(c[0]), float(c[1]), float(g.get("radius", 3.5))))
            elif isinstance(g, (list, tuple)) and len(g) >= 3:
                zones.append((float(g[0]), float(g[1]), float(g[2])))
        if zones:
            gobo_obj = build_canopy_gobo_proxy(col_gobo, sun_dir, zones, mats["bamboo_leaf_dark"], rng)
            mark_pass_role(gobo_obj, "gobo")

    # 仅显式传入 --with-mannequin 评审开关时放置 1.75m 尺度人偶；默认发布图严禁带人偶
    if with_mannequin:
        build_scale_mannequins(
            col_props,
            recipe.get("scaleMannequins"),
            origin_xy=(render_spec["worldOriginM"][0], render_spec["worldOriginM"][1]),
            hero_height_m=metrics["hero_height_m"],
            mats=mats,
        )

    # 锁定全大世界唯一正交契约相机（渲染分辨率含 2*overlapPx 重叠边）
    cam_distance = float(render_cfg.get("cameraDistanceM", 52.0))
    setup_contract_camera(
        scene,
        target_xy=(render_spec["worldOriginM"][0], render_spec["worldOriginM"][1]),
        width_px=render_spec["renderWidthPx"],
        height_px=render_spec["renderHeightPx"],
        aim_height_m=render_spec["aimHeightM"],
        distance_m=cam_distance,
        name=f"{region_id}_Contract_Ortho_Cam",
        contract=contract,
    )
    bpy.context.view_layer.update()

    if save_blend is not None:
        bp = save_blend.resolve()
        bp.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(bp), compress=True)
        print(f"[build_region] 已保存可编辑母版工程: {bp}")

    sliced_work: dict[str, Any] | None = None
    floor_file: Path | None = None
    if not skip_render:
        beauty_path = work_dir / "beauty.png"
        scene.render.filepath = str(beauty_path)
        bpy.ops.render.render(write_still=True)

        near_dist = float(render_cfg.get("depthNearM", max(10.0, cam_distance - 22.0)))
        far_dist = float(render_cfg.get("depthFarM", cam_distance + 22.0))
        passes = render_controlnet_and_25d_passes(
            scene,
            work_dir,
            near_dist=near_dist,
            far_dist=far_dist,
            export_floor=export_floor,
        )
        floor_file = passes.get("floor")

        overlap = render_spec["overlapPx"]
        work_pkg_dir = work_dir / "packaged"
        sliced_work = slice_region_to_chunks(
            beauty_png=beauty_path,
            height_png=passes["height"],
            light_png=passes["light"],
            publish_dir=work_pkg_dir,
            cols=render_spec["cols"],
            rows=render_spec["rows"],
            crop_origin_px=(overlap, overlap),
            chunk_size=metrics["chunk_size"],
            max_webp_bytes=metrics["max_webp_bytes"],
            base_col=render_spec["baseCol"],
            base_row=render_spec["baseRow"],
        )

        if publish_dir is not None:
            pub_resolved = publish_dir.resolve()
            sliced_pub = slice_region_to_chunks(
                beauty_png=beauty_path,
                height_png=passes["height"],
                light_png=passes["light"],
                publish_dir=pub_resolved,
                cols=render_spec["cols"],
                rows=render_spec["rows"],
                crop_origin_px=(overlap, overlap),
                chunk_size=metrics["chunk_size"],
                max_webp_bytes=metrics["max_webp_bytes"],
                base_col=render_spec["baseCol"],
                base_row=render_spec["baseRow"],
            )
            sliced_work = sliced_pub

    inferred_base_url: str | None = None
    if publish_dir is not None:
        web_root = (SCRIPT_DIR.parents[1] / "game-web-client").resolve()
        try:
            rel_pub = publish_dir.resolve().relative_to(web_root).as_posix()
            inferred_base_url = "/" + rel_pub.lstrip("/")
        except ValueError:
            inferred_base_url = None

    meta = assemble_region_meta(
        recipe=recipe,
        recipe_path=recipe_path,
        render_spec=render_spec,
        building_summaries=building_summaries,
        feature_summaries=feature_summaries,
        derived_blocks=derived_blocks,
        derived_landmarks=derived_landmarks,
        derived_junctions=derived_junctions,
        derived_atmosphere=derived_atmosphere,
        building_recipe_deps=list(recipe_dep_map.values()),
        assets_base_url_override=inferred_base_url,
        parts_used=parts_used,
        sliced_package=sliced_work,
        with_mannequin=with_mannequin,
        floor_file=floor_file,
        contract=contract,
    )

    meta_text = json.dumps(meta, ensure_ascii=False, indent=2) + "\n"
    (work_dir / "region.meta.json").write_text(meta_text, encoding="utf-8")
    if (work_dir / "packaged").exists():
        (work_dir / "packaged" / "region.meta.json").write_text(meta_text, encoding="utf-8")
    if publish_dir is not None:
        pub_resolved = publish_dir.resolve()
        pub_resolved.mkdir(parents=True, exist_ok=True)
        (pub_resolved / "region.meta.json").write_text(meta_text, encoding="utf-8")

    elapsed = time.perf_counter() - t0
    print(
        f"[build_region] 区域 {region_id}({revision}) 构建完成 ({elapsed:.1f}s) -> "
        f"work={work_dir}, publish={publish_dir or '(未指定)'}, "
        f"buildings={len(building_summaries)}, features={len(feature_summaries)}"
    )
    return meta


def main() -> None:
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]

    def get_arg(flag: str, default: str = "") -> str:
        return args[args.index(flag) + 1] if flag in args else default

    recipe_arg = get_arg("--recipe")
    if not recipe_arg:
        raise ValueError("必须通过 --recipe <region.json> 指定区域配方文件")
    recipe_path = Path(recipe_arg).resolve()
    if not recipe_path.exists():
        raise FileNotFoundError(f"区域配方文件不存在: {recipe_path}")

    samples_arg = get_arg("--samples")
    work_arg = get_arg("--work-dir")
    pub_arg = get_arg("--publish-dir")
    blend_arg = get_arg("--save-blend")

    build_region_from_recipe(
        recipe_path=recipe_path,
        samples=int(samples_arg) if samples_arg else None,
        work_dir=Path(work_arg).resolve() if work_arg else None,
        publish_dir=Path(pub_arg).resolve() if pub_arg else None,
        save_blend=Path(blend_arg).resolve() if blend_arg else None,
        with_mannequin="--with-mannequin" in args,
        export_floor="--export-floor" in args,
        skip_render="--skip-render" in args,
    )


if __name__ == "__main__":
    main()
