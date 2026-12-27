"""Legendary Online 主城模块化建筑核心装配引擎与配方校验器。

架构分层（严格遵守数据层与 Blender 3D 渲染层解耦原则）：
1. 纯 Python 数据、校验与依赖反查层（零 bpy 依赖，供无 Blender 单测、编辑器与 CI 直接导入）：
   - load_building_catalog()
   - load_building_recipe()
   - validate_building_recipe()
   - compute_building_metrics()
   - derive_building_metadata()
   - find_recipes_using_part()
2. Blender Cycles 3D 装配与古风写实 PBR 材质层（延迟导入 bpy）：
   - build_city_material_palette()
   - assemble_building_from_recipe()

空间坐标系与相机对齐约定（严格遵循 world-contract.json）：
- 相机固定 euler = (45°, 0°, 45°)，位于 (+X, -Y, +Z) 俯视原点；
- 建筑局部坐标系正面朝 -Y（门脸、排门柜台、门前踏步、匾额、灯笼、二层回廊均在 -Y 侧），屋脊沿 X 轴；
- rot_deg = 0 时正面朝世界 -Y（街北侧排布）；rot_deg = 90 时正面朝世界 +X（街西侧排布）。
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
import random
from math import cos, pi, sin
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# 路径常量（均基于本文件相对解析，无硬编码盘符）
# ---------------------------------------------------------------------------
PIPELINE_ROOT = Path(__file__).resolve().parents[1]
RECIPES_ROOT = PIPELINE_ROOT / "recipes"
BUILDINGS_DIR = RECIPES_ROOT / "buildings"
REGIONS_DIR = RECIPES_ROOT / "regions"
CATALOG_PATH = BUILDINGS_DIR / "catalog.json"

GROUND_SLOTS_DEFAULT = (
    "wall_brick",
    "lattice_window",
    "door_double",
    "shop_counter_open",
    "inn_grand_door",
)
ENTRANCE_SLOTS_DEFAULT = (
    "door_double",
    "shop_counter_open",
    "inn_grand_door",
)
UPPER_SLOTS_DEFAULT = (
    "wall_brick",
    "lattice_window",
    "upper_lattice_window",
    "upper_wall_timber",
)


# ---------------------------------------------------------------------------
# 1. 纯 Python 工具：深合并、目录与配方加载、高度与元数据推导、校验与依赖反查
# ---------------------------------------------------------------------------
def _deep_merge(base: Any, override: Any) -> Any:
    """递归深合并字典；列表与标量由 override 直接覆盖，不修改原始输入。"""
    if isinstance(base, dict) and isinstance(override, dict):
        merged = copy.deepcopy(base)
        for k, v in override.items():
            if k in merged and isinstance(merged[k], dict) and isinstance(v, dict):
                merged[k] = _deep_merge(merged[k], v)
            else:
                merged[k] = copy.deepcopy(v)
        return merged
    return copy.deepcopy(override)


def _canonical_sha256(payload: dict[str, Any]) -> str:
    clean = {k: v for k, v in payload.items() if not k.startswith("_")}
    encoded = json.dumps(clean, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def load_building_catalog(catalog_path: str | Path | None = None) -> dict[str, Any]:
    """加载米制建筑标准件总目录 catalog.json。"""
    path = Path(catalog_path).resolve() if catalog_path else CATALOG_PATH
    if not path.exists():
        raise FileNotFoundError(f"未找到建筑标准件目录: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def _resolve_recipe_path(recipe_ref: str | Path) -> Path:
    ref_str = str(recipe_ref).strip()
    p = Path(ref_str)
    if p.exists():
        return p.resolve()
    if not ref_str.endswith(".json"):
        candidate = BUILDINGS_DIR / f"{ref_str}.json"
        if candidate.exists():
            return candidate.resolve()
    candidate = BUILDINGS_DIR / ref_str
    if candidate.exists():
        return candidate.resolve()
    candidate_pipeline = PIPELINE_ROOT / ref_str
    if candidate_pipeline.exists():
        return candidate_pipeline.resolve()
    raise FileNotFoundError(f"未找到建筑配方文件: {recipe_ref}（已搜索 {BUILDINGS_DIR}）")


def load_building_recipe(
    recipe_ref: str | Path,
    overrides: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """加载建筑配方 JSON，支持传入配方 ID（如 'minju_courtyard'）或完整路径，并深合并 overrides。"""
    path = _resolve_recipe_path(recipe_ref)
    data = json.loads(path.read_text(encoding="utf-8"))
    if overrides:
        data = _deep_merge(data, overrides)
    data["_sourcePath"] = str(path)
    data["_sha256"] = _canonical_sha256(data)
    return data


def collect_recipe_parts(recipe: dict[str, Any]) -> set[str]:
    """提取一份建筑配方直接引用的全部标准件 ID。"""
    used: set[str] = set()
    parts = recipe.get("parts") or {}
    if isinstance(parts, dict):
        for key in ("plinth", "bayFrame", "roof", "upperStory"):
            val = parts.get(key)
            if isinstance(val, str) and val.strip():
                used.add(val.strip())
        for key in ("signage", "lanterns", "wallProps"):
            seq = parts.get(key)
            if isinstance(seq, list):
                for item in seq:
                    if isinstance(item, str) and item.strip():
                        used.add(item.strip())

    for slot_key in ("groundFacadeSlots", "upperFacadeSlots"):
        slots = recipe.get(slot_key)
        if isinstance(slots, list):
            for s in slots:
                if isinstance(s, str) and s.strip():
                    used.add(s.strip())

    signage_cfg = recipe.get("signageConfig") or {}
    if isinstance(signage_cfg, dict):
        for sub_key in ("plaque", "banner"):
            sub = signage_cfg.get(sub_key)
            if isinstance(sub, dict) and isinstance(sub.get("partId"), str) and sub["partId"].strip():
                used.add(sub["partId"].strip())

    lantern_cfg = recipe.get("lanternConfig") or {}
    if isinstance(lantern_cfg, dict):
        pid = lantern_cfg.get("partId")
        if isinstance(pid, str) and pid.strip():
            used.add(pid.strip())

    for placement in recipe.get("propPlacements") or []:
        if isinstance(placement, dict):
            pid = placement.get("partId")
            if isinstance(pid, str) and pid.strip():
                used.add(pid.strip())

    return used


def compute_building_metrics(
    recipe: dict[str, Any],
    catalog: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """按配方与目录计算建筑精确米制几何尺寸、高度估算与关键局部基准坐标。"""
    cat = catalog or load_building_catalog()
    cat_parts = cat.get("parts", {})
    dims = recipe.get("dimensions") or {}
    parts = recipe.get("parts") or {}
    roof_opts = recipe.get("roofOptions") or {}

    bays = int(dims.get("bays", 3))
    bay_w = float(dims.get("bayWidthM", 2.6))
    depth_m = float(dims.get("depthM", 4.2))
    stories = int(dims.get("stories", 1))
    ground_h = float(dims.get("groundFloorHeightM", 2.9))
    upper_h = float(dims.get("upperFloorHeightM", 2.6)) if stories == 2 else 0.0
    front_porch = float(dims.get("frontPorchM", 0.0))
    clear_door_w = float(dims.get("clearDoorWidthM", 1.5))

    plinth_meta = cat_parts.get(parts.get("plinth", ""), {}).get("metrics", {})
    plinth_h = float(plinth_meta.get("heightM", 0.24))
    plinth_outset = float(plinth_meta.get("outsetM", 0.22))
    step_depth = float(plinth_meta.get("stepDepthM", 0.62))
    step_levels = int(plinth_meta.get("stepLevels", 1))

    roof_meta = cat_parts.get(parts.get("roof", ""), {}).get("metrics", {})
    ridge_cap_h = float(roof_meta.get("ridgeCapHeightM", 0.30))
    ridge_rise = float(roof_opts.get("ridgeRiseM", 1.80))
    eave_x_over = float(roof_opts.get("eaveOverhangXM", 0.65))
    eave_y_over = float(roof_opts.get("eaveOverhangYM", 0.75))

    total_w = bays * bay_w
    wall_top_z = plinth_h + ground_h + upper_h
    ridge_z = wall_top_z + ridge_rise
    total_h = ridge_z + ridge_cap_h

    return {
        "bays": bays,
        "bayWidthM": bay_w,
        "totalWidthM": round(total_w, 4),
        "depthM": depth_m,
        "stories": stories,
        "frontPorchM": front_porch,
        "clearDoorWidthM": clear_door_w,
        "plinthHeightM": plinth_h,
        "plinthOutsetM": plinth_outset,
        "stepDepthM": step_depth,
        "stepLevels": step_levels,
        "groundFloorHeightM": ground_h,
        "upperFloorHeightM": upper_h,
        "wallTopZ": round(wall_top_z, 4),
        "ridgeZ": round(ridge_z, 4),
        "ridgeRiseM": ridge_rise,
        "ridgeCapHeightM": ridge_cap_h,
        "totalHeightM": round(total_h, 4),
        "eaveOverhangXM": eave_x_over,
        "eaveOverhangYM": eave_y_over,
    }


def validate_building_recipe(
    recipe: dict[str, Any],
    catalog: dict[str, Any] | None = None,
) -> list[str]:
    """严格校验建筑配方合法性，返回中文错误列表（空列表表示全部通过）。"""
    errors: list[str] = []
    if not isinstance(recipe, dict):
        return ["建筑配方必须为 JSON 对象（dict）"]

    cat = catalog or load_building_catalog()
    limits = cat.get("limits", {})
    slot_rules = cat.get("slotRules", {})
    cat_parts = cat.get("parts", {})
    mat_presets = cat.get("materialPresets", {})

    # 1. 必填顶层字段
    for req_key in ("id", "name", "materialPreset", "dimensions", "parts", "groundFacadeSlots"):
        if req_key not in recipe or recipe[req_key] is None:
            errors.append(f"缺少必填字段: {req_key}")

    if isinstance(recipe.get("id"), str) and not recipe["id"].strip():
        errors.append("配方字段 id 不能为空")
    if isinstance(recipe.get("name"), str) and not recipe["name"].strip():
        errors.append("配方字段 name 不能为空")

    preset_id = recipe.get("materialPreset")
    if isinstance(preset_id, str) and preset_id not in mat_presets:
        errors.append(f"材质预设未在 catalog.json 中注册: {preset_id}")

    dims = recipe.get("dimensions")
    if not isinstance(dims, dict):
        errors.append("dimensions 必须为对象")
        return errors

    parts = recipe.get("parts")
    if not isinstance(parts, dict):
        errors.append("parts 必须为对象")
        return errors

    # 2. 部件注册与分类检查
    def check_part_registered(part_id: Any, expected_category: str | None, field_label: str) -> None:
        if not isinstance(part_id, str) or not part_id.strip():
            errors.append(f"{field_label} 缺少有效的部件 ID")
            return
        entry = cat_parts.get(part_id)
        if entry is None:
            errors.append(f"{field_label} 引用了未在 catalog.json 注册的部件 ID: {part_id}")
            return
        if expected_category and entry.get("category") != expected_category:
            errors.append(
                f"{field_label} 部件 {part_id} 类别为 {entry.get('category')}，期望 {expected_category}"
            )

    check_part_registered(parts.get("plinth"), "plinth", "parts.plinth")
    check_part_registered(parts.get("bayFrame"), "bay_frame", "parts.bayFrame")
    check_part_registered(parts.get("roof"), "roof", "parts.roof")

    for seq_key, exp_cat in (("signage", "signage"), ("lanterns", "prop_attach"), ("wallProps", "prop_attach")):
        seq = parts.get(seq_key, [])
        if seq is None:
            continue
        if not isinstance(seq, list):
            errors.append(f"parts.{seq_key} 必须为数组")
            continue
        for pid in seq:
            check_part_registered(pid, exp_cat, f"parts.{seq_key}")

    signage_cfg = recipe.get("signageConfig") or {}
    if isinstance(signage_cfg, dict):
        for sub_key in ("plaque", "banner"):
            sub = signage_cfg.get(sub_key)
            if isinstance(sub, dict) and sub.get("partId"):
                check_part_registered(sub["partId"], "signage", f"signageConfig.{sub_key}.partId")

    lantern_cfg = recipe.get("lanternConfig") or {}
    if isinstance(lantern_cfg, dict) and lantern_cfg.get("partId"):
        check_part_registered(lantern_cfg["partId"], "prop_attach", "lanternConfig.partId")

    for idx, placement in enumerate(recipe.get("propPlacements") or []):
        if isinstance(placement, dict):
            check_part_registered(placement.get("partId"), "prop_attach", f"propPlacements[{idx}].partId")

    # 3. 米制尺寸范围检查
    bays_range = limits.get("bays", [2, 6])
    bay_w_range = limits.get("bayWidthM", [2.4, 3.8])
    depth_range = limits.get("depthM", [3.4, 6.8])
    stories_range = limits.get("stories", [1, 2])
    porch_range = limits.get("frontPorchM", [0.0, 1.8])
    min_door_w = float(limits.get("minClearDoorWidthM", 1.4))
    door_margin = float(limits.get("doorSideMarginM", 0.5))
    max_total_h = float(limits.get("maxTotalHeightM", 11.5))

    bays = dims.get("bays")
    if not isinstance(bays, int) or isinstance(bays, bool) or not (bays_range[0] <= bays <= bays_range[1]):
        errors.append(f"开间数 bays={bays} 超出允许范围 [{bays_range[0]}, {bays_range[1]}]")

    bay_w = dims.get("bayWidthM")
    if not isinstance(bay_w, (int, float)) or not (bay_w_range[0] <= float(bay_w) <= bay_w_range[1]):
        errors.append(f"单开间宽度 bayWidthM={bay_w} 超出允许范围 [{bay_w_range[0]}, {bay_w_range[1]}]m")

    depth_m = dims.get("depthM")
    if not isinstance(depth_m, (int, float)) or not (depth_range[0] <= float(depth_m) <= depth_range[1]):
        errors.append(f"建筑进深 depthM={depth_m} 超出允许范围 [{depth_range[0]}, {depth_range[1]}]m")

    stories = dims.get("stories")
    if not isinstance(stories, int) or isinstance(stories, bool) or not (stories_range[0] <= stories <= stories_range[1]):
        errors.append(f"建筑层数 stories={stories} 超出允许范围 [{stories_range[0]}, {stories_range[1]}]")

    front_porch = float(dims.get("frontPorchM", 0.0))
    if not (porch_range[0] <= front_porch <= porch_range[1]):
        errors.append(f"前廊进深 frontPorchM={front_porch} 超出允许范围 [{porch_range[0]}, {porch_range[1]}]m")
    if isinstance(depth_m, (int, float)) and front_porch > float(depth_m) * 0.42:
        errors.append(f"前廊进深 frontPorchM={front_porch}m 占比过大，主室进深不足")

    # 检查柱网部件对前廊/层数的兼容约束
    frame_entry = cat_parts.get(parts.get("bayFrame", ""))
    if frame_entry:
        fc = frame_entry.get("constraints", {})
        if isinstance(stories, int) and "allowedStories" in fc and stories not in fc["allowedStories"]:
            errors.append(f"柱网部件 {frame_entry['id']} 不支持 {stories} 层建筑（允许: {fc['allowedStories']}）")
        if "minFrontPorchM" in fc and front_porch < float(fc["minFrontPorchM"]):
            errors.append(f"柱网部件 {frame_entry['id']} 要求前廊至少 {fc['minFrontPorchM']}m，当前 {front_porch}m")
        if "maxFrontPorchM" in fc and front_porch > float(fc["maxFrontPorchM"]):
            errors.append(f"柱网部件 {frame_entry['id']} 允许最大前廊 {fc['maxFrontPorchM']}m，当前 {front_porch}m")

    # 4. 底层立面槽位与入口净宽检查
    allowed_ground = set(slot_rules.get("groundAllowed", GROUND_SLOTS_DEFAULT))
    entrance_slots = set(slot_rules.get("entranceSlots", ENTRANCE_SLOTS_DEFAULT))
    ground_slots = recipe.get("groundFacadeSlots")
    if not isinstance(ground_slots, list):
        errors.append("groundFacadeSlots 必须为数组")
    else:
        if isinstance(bays, int) and len(ground_slots) != bays:
            errors.append(f"底层立面槽位 groundFacadeSlots 长度 ({len(ground_slots)}) 必须严格等于开间数 bays ({bays})")
        entrance_count = 0
        for idx, slot in enumerate(ground_slots):
            if slot not in allowed_ground:
                errors.append(f"groundFacadeSlots[{idx}] 使用了非法槽位类型: {slot}")
            elif slot not in cat_parts:
                errors.append(f"groundFacadeSlots[{idx}] 槽位部件未在 catalog.json 中注册: {slot}")
            else:
                if slot in entrance_slots:
                    entrance_count += 1
                sc = cat_parts[slot].get("constraints", {})
                if isinstance(bay_w, (int, float)):
                    min_bw = float(sc.get("minBayWidthM", 0.0))
                    max_bw = float(sc.get("maxBayWidthM", 99.0))
                    if float(bay_w) < min_bw or float(bay_w) > max_bw:
                        errors.append(
                            f"槽位 {slot} 要求开间宽度 [{min_bw}, {max_bw}]m，当前 bayWidthM={bay_w}m"
                        )
        if entrance_count < 1:
            errors.append("groundFacadeSlots 必须至少包含 1 个入口槽位（door_double / shop_counter_open / inn_grand_door）")

    clear_door_w = dims.get("clearDoorWidthM")
    if not isinstance(clear_door_w, (int, float)):
        errors.append("缺少数值型门洞净宽 dimensions.clearDoorWidthM")
    else:
        cw = float(clear_door_w)
        if cw < min_door_w:
            errors.append(f"门洞净宽 clearDoorWidthM={cw}m 小于角色通行最小净宽 {min_door_w}m")
        if isinstance(bay_w, (int, float)) and cw > float(bay_w) - door_margin + 1e-6:
            errors.append(
                f"门洞净宽 clearDoorWidthM={cw}m 超过开间净余量上限 bayWidthM - {door_margin} = {float(bay_w) - door_margin:.2f}m"
            )

    # 5. 二层楼身、槽位与重檐栏杆检查
    allowed_upper = set(slot_rules.get("upperAllowed", UPPER_SLOTS_DEFAULT))
    upper_slots = recipe.get("upperFacadeSlots") or []
    upper_part = parts.get("upperStory")
    upper_balcony = recipe.get("upperBalcony")

    if stories == 2:
        check_part_registered(upper_part, "upper_story", "parts.upperStory")
        if not isinstance(upper_slots, list) or (isinstance(bays, int) and len(upper_slots) != bays):
            errors.append(
                f"双层建筑的 upperFacadeSlots 长度 ({len(upper_slots) if isinstance(upper_slots, list) else '非数组'}) 必须严格等于 bays ({bays})"
            )
        else:
            for idx, slot in enumerate(upper_slots):
                if slot not in allowed_upper:
                    errors.append(f"upperFacadeSlots[{idx}] 使用了非法二层槽位类型: {slot}")
                elif slot not in cat_parts:
                    errors.append(f"upperFacadeSlots[{idx}] 未在 catalog.json 中注册: {slot}")

        upper_h = dims.get("upperFloorHeightM")
        uh_range = limits.get("upperFloorHeightM", [2.2, 3.5])
        if not isinstance(upper_h, (int, float)) or not (uh_range[0] <= float(upper_h) <= uh_range[1]):
            errors.append(f"双层建筑二层层高 upperFloorHeightM={upper_h} 超出范围 [{uh_range[0]}, {uh_range[1]}]m")

        if not isinstance(upper_balcony, dict):
            errors.append("双层建筑必须配置 upperBalcony（含栏杆高度、回廊深与重檐开关）")
        else:
            u_entry = cat_parts.get(upper_part or "", {}).get("constraints", {})
            b_depth = upper_balcony.get("depthM")
            r_height = upper_balcony.get("railingHeightM")
            min_bd = float(u_entry.get("minBalconyDepthM", 0.7))
            max_bd = float(u_entry.get("maxBalconyDepthM", 1.4))
            min_rh = float(u_entry.get("minRailingHeightM", 0.8))
            max_rh = float(u_entry.get("maxRailingHeightM", 1.25))
            if not isinstance(b_depth, (int, float)) or not (min_bd <= float(b_depth) <= max_bd):
                errors.append(f"二层回廊深度 upperBalcony.depthM={b_depth} 超出范围 [{min_bd}, {max_bd}]m")
            if not isinstance(r_height, (int, float)) or not (min_rh <= float(r_height) <= max_rh):
                errors.append(f"二层栏杆高度 upperBalcony.railingHeightM={r_height} 超出范围 [{min_rh}, {max_rh}]m")
            if not isinstance(upper_balcony.get("doubleEave"), bool):
                errors.append("upperBalcony.doubleEave 必须为布尔值")
    elif stories == 1:
        if upper_part is not None:
            errors.append(f"单层建筑不应指定 parts.upperStory={upper_part}")
        if isinstance(upper_slots, list) and len(upper_slots) > 0:
            errors.append("单层建筑的 upperFacadeSlots 应为空数组")

    # 6. 墙根道具禁止阻塞入口槽位
    if isinstance(ground_slots, list):
        for idx, placement in enumerate(recipe.get("propPlacements") or []):
            if not isinstance(placement, dict):
                continue
            s_idx = placement.get("slotIndex")
            if isinstance(s_idx, int) and 0 <= s_idx < len(ground_slots):
                if ground_slots[s_idx] in entrance_slots:
                    errors.append(
                        f"propPlacements[{idx}] 试图将墙根道具放到入口槽位 {s_idx} ({ground_slots[s_idx]})，禁止阻塞门前净空"
                    )
            else:
                errors.append(f"propPlacements[{idx}].slotIndex={s_idx} 超出开间索引范围")

    # 7. 预测屋脊总高必须 <= 11.5m（严格落在契约 0~12m 高度编码内）
    try:
        metrics = compute_building_metrics(recipe, cat)
        if metrics["totalHeightM"] > max_total_h:
            errors.append(
                f"预测屋脊总高 {metrics['totalHeightM']:.2f}m 超过契约安全上限 {max_total_h:.2f}m（高度图编码范围为 0~12m）"
            )
    except Exception as exc:
        errors.append(f"建筑高度计算失败: {exc}")

    return errors


def _local_to_world_2d(
    lx: float,
    ly: float,
    origin: tuple[float, float, float],
    rot_deg: float,
) -> tuple[float, float]:
    """局部 2D 坐标按右手系绕 +Z 轴旋转 rot_deg 并平移到世界米制坐标。"""
    rad = math.radians(rot_deg)
    c, s = cos(rad), sin(rad)
    wx = origin[0] + lx * c - ly * s
    wy = origin[1] + lx * s + ly * c
    return (round(wx, 4), round(wy, 4))


def derive_building_metadata(
    recipe: dict[str, Any],
    origin: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot_deg: float = 0.0,
    instance_id: str = "bldg",
    catalog: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """按配方与世界位姿精确推导占地阻挡多边形、门锚点、灯笼锚点与屋檐包围盒（零 bpy 依赖）。"""
    cat = catalog or load_building_catalog()
    metrics = compute_building_metrics(recipe, cat)
    entrance_slots = set(cat.get("slotRules", {}).get("entranceSlots", ENTRANCE_SLOTS_DEFAULT))

    ox, oy, oz = float(origin[0]), float(origin[1]), float(origin[2])
    total_w = metrics["totalWidthM"]
    depth_m = metrics["depthM"]
    bays = metrics["bays"]
    bay_w = metrics["bayWidthM"]
    plinth_h = metrics["plinthHeightM"]
    plinth_outset = metrics["plinthOutsetM"]
    ground_h = metrics["groundFloorHeightM"]
    clear_door_w = metrics["clearDoorWidthM"]
    eave_x = total_w * 0.5 + metrics["eaveOverhangXM"]
    eave_y = depth_m * 0.5 + metrics["eaveOverhangYM"]

    # 1) 实体占地多边形：紧贴台基四缘，门前踏步外侧保持完全畅通可走
    fx = total_w * 0.5 + plinth_outset
    fy = depth_m * 0.5 + plinth_outset
    footprint_local = [(-fx, -fy), (fx, -fy), (fx, fy), (-fx, fy)]
    footprint_world = [list(_local_to_world_2d(lx, ly, (ox, oy, oz), rot_deg)) for lx, ly in footprint_local]

    footprint_blocks = [
        {
            "id": f"{instance_id}:body",
            "label": recipe["name"],
            "layer": 0,
            "paddingMode": "raw",
            "points": footprint_world,
        }
    ]

    # 2) 门锚点：逐入口槽位计算世界坐标门心与门外 1.05m 可停靠点
    # 局部朝向 -Y（-90°），旋转 rot_deg 后世界法线朝向角 = (-90 + rot_deg) % 360
    facing_deg = round((-90.0 + rot_deg) % 360.0, 2)
    y_front_wall = -depth_m * 0.5 + metrics["frontPorchM"]
    y_outside = -fy - 1.05
    door_anchors: list[dict[str, Any]] = []
    ground_slots = recipe.get("groundFacadeSlots") or []
    door_seq = 0
    for idx, slot in enumerate(ground_slots):
        if slot not in entrance_slots:
            continue
        slot_cx = -total_w * 0.5 + (idx + 0.5) * bay_w
        dx, dy = _local_to_world_2d(slot_cx, y_front_wall, (ox, oy, oz), rot_deg)
        out_x, out_y = _local_to_world_2d(slot_cx, y_outside, (ox, oy, oz), rot_deg)
        door_anchors.append(
            {
                "id": f"{instance_id}:door_{door_seq}",
                "label": f"{recipe['name']}入口{door_seq + 1}",
                "slotIndex": idx,
                "slotType": slot,
                "x": dx,
                "y": dy,
                "z": round(oz + plinth_h, 4),
                "outsideX": out_x,
                "outsideY": out_y,
                "frontPos": [out_x, out_y],
                "clearWidthM": clear_door_w,
                "facingDeg": facing_deg,
            }
        )
        door_seq += 1

    # 3) 灯笼锚点：与 3D 挂灯位置严格共享同一套坐标推导
    lantern_anchors: list[dict[str, Any]] = []
    lantern_cfg = recipe.get("lanternConfig") or {}
    lan_part_id = lantern_cfg.get("partId")
    if lan_part_id:
        lan_count = int(lantern_cfg.get("count", 1))
        slot_indices = lantern_cfg.get("slotIndices") or []
        lan_radius = float(lantern_cfg.get("radiusM", 5.0))
        lan_intensity = float(lantern_cfg.get("intensity", 0.88))
        lan_tone = str(lantern_cfg.get("colorTone", "warm_amber"))
        lan_z = round(oz + plinth_h + ground_h - 0.44, 4)
        lan_y = -depth_m * 0.5 - 0.34

        if lan_count == 1:
            if slot_indices:
                idx0 = max(0, min(bays - 1, int(slot_indices[0])))
                lx_list = [-total_w * 0.5 + (idx0 + 0.5) * bay_w + bay_w * 0.42]
            else:
                lx_list = [bay_w * 0.42]
        else:
            if len(slot_indices) >= 2:
                i_min = max(0, min(bays - 1, min(slot_indices)))
                i_max = max(0, min(bays - 1, max(slot_indices)))
                x_left = -total_w * 0.5 + i_min * bay_w + 0.14
                x_right = -total_w * 0.5 + (i_max + 1) * bay_w - 0.14
                lx_list = [x_left, x_right]
            else:
                lx_list = [-total_w * 0.5 + bay_w * 0.5, total_w * 0.5 - bay_w * 0.5]

        for l_idx, lx in enumerate(lx_list[:lan_count]):
            wx, wy = _local_to_world_2d(lx, lan_y, (ox, oy, oz), rot_deg)
            lantern_anchors.append(
                {
                    "id": f"{instance_id}:lantern_{l_idx}",
                    "partId": lan_part_id,
                    "x": wx,
                    "y": wy,
                    "z": lan_z,
                    "radius": lan_radius,
                    "intensity": lan_intensity,
                    "colorTone": lan_tone,
                    "_localPos": [round(lx, 4), round(lan_y, 4), round(lan_z - oz, 4)],
                }
            )

    # 4) 屋檐包围盒
    eave_corners_local = [(-eave_x, -eave_y), (eave_x, -eave_y), (eave_x, eave_y), (-eave_x, eave_y)]
    eave_corners_world = [list(_local_to_world_2d(lx, ly, (ox, oy, oz), rot_deg)) for lx, ly in eave_corners_local]
    xs = [pt[0] for pt in eave_corners_world]
    ys = [pt[1] for pt in eave_corners_world]
    eave_bounds = {
        "minX": min(xs),
        "maxX": max(xs),
        "minY": min(ys),
        "maxY": max(ys),
        "minZ": round(oz, 4),
        "maxZ": round(oz + metrics["totalHeightM"], 4),
        "corners": eave_corners_world,
    }

    return {
        "instanceId": instance_id,
        "recipeId": recipe["id"],
        "recipeName": recipe["name"],
        "recipeSha256": recipe.get("_sha256", _canonical_sha256(recipe)),
        "origin": [ox, oy, oz],
        "rotDeg": rot_deg,
        "totalWidthM": metrics["totalWidthM"],
        "depthM": metrics["depthM"],
        "totalHeightM": metrics["totalHeightM"],
        "footprintBlocks": footprint_blocks,
        "doorAnchors": door_anchors,
        "lanternAnchors": lantern_anchors,
        "eaveBounds": eave_bounds,
        "partsUsed": sorted(collect_recipe_parts(recipe)),
    }


def find_recipes_using_part(
    part_id: str,
    recipes_root: str | Path | None = None,
) -> dict[str, Any]:
    """扫描建筑与区域配方目录，反查引用指定标准件 ID 的全部建筑配方与受影响区域配方。"""
    root = Path(recipes_root).resolve() if recipes_root else RECIPES_ROOT
    b_dir = root / "buildings"
    r_dir = root / "regions"

    affected_buildings: list[str] = []
    building_parts_map: dict[str, set[str]] = {}
    if b_dir.exists():
        for fp in sorted(b_dir.glob("*.json")):
            if fp.name == "catalog.json":
                continue
            try:
                data = json.loads(fp.read_text(encoding="utf-8"))
            except Exception:
                continue
            rid = str(data.get("id") or fp.stem)
            used = collect_recipe_parts(data)
            building_parts_map[rid] = used
            if part_id in used:
                affected_buildings.append(rid)

    affected_regions: list[str] = []
    region_hits: dict[str, list[str]] = {}
    if r_dir.exists():
        for fp in sorted(r_dir.glob("*.json")):
            try:
                rdata = json.loads(fp.read_text(encoding="utf-8"))
            except Exception:
                continue
            reg_id = str(rdata.get("id") or fp.stem)
            hit_instances: list[str] = []
            for inst in rdata.get("buildings") or []:
                if not isinstance(inst, dict):
                    continue
                b_ref = str(inst.get("recipe") or inst.get("buildingId") or "")
                b_id = Path(b_ref).stem if b_ref.endswith(".json") else b_ref
                inst_id = str(inst.get("instanceId") or b_id)
                used_by_inst = set(building_parts_map.get(b_id, set()))
                ov = inst.get("overrides")
                if isinstance(ov, dict) and ov:
                    used_by_inst |= collect_recipe_parts(ov)
                if part_id in used_by_inst:
                    hit_instances.append(inst_id)
            if hit_instances:
                affected_regions.append(reg_id)
                region_hits[reg_id] = hit_instances

    return {
        "partId": part_id,
        "buildingRecipes": sorted(set(affected_buildings)),
        "regionRecipes": sorted(set(affected_regions)),
        "regionInstances": region_hits,
    }


# ---------------------------------------------------------------------------
# 2. Blender 3D 材质盘构建（延迟导入 bpy，不污染纯 Python 单测环境）
# ---------------------------------------------------------------------------
def _make_procedural_mat(
    name: str,
    base_rgb: tuple[float, float, float],
    roughness: float = 0.65,
    metallic: float = 0.0,
    emission_rgb: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
    noise_scale: float = 6.0,
    noise_contrast: float = 0.18,
):
    import bpy

    if name in bpy.data.materials:
        return bpy.data.materials[name]

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.68
    nt.links.new(geom.outputs["Position"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    lo = max(0.0, 1.0 - noise_contrast)
    hi = 1.0 + noise_contrast
    ramp.color_ramp.elements[0].color = (base_rgb[0] * lo, base_rgb[1] * lo, base_rgb[2] * lo, 1.0)
    ramp.color_ramp.elements[1].color = (
        min(1.0, base_rgb[0] * hi),
        min(1.0, base_rgb[1] * hi),
        min(1.0, base_rgb[2] * hi),
        1.0,
    )
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_rgb and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission_rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def build_city_material_palette(catalog: dict[str, Any] | None = None) -> dict[str, Any]:
    """基于本地 Poly Haven CC0 5 通道贴图 + 古风低饱和校色，构建主城建筑 PBR 材质盘。"""
    from kit.pbr_materials import build_pbr_material

    cat = catalog or load_building_catalog()
    mats: dict[str, Any] = {}

    # 1) 按 catalog.json materialPresets 生成各预设真实 CC0 PBR 材质
    for preset_id, preset in cat.get("materialPresets", {}).items():
        bindings = preset.get("pbrBindings", {})
        for slot_key, cfg in bindings.items():
            mat_name = f"City_{preset_id}_{slot_key}"
            tint_rgb = tuple(cfg["tintRgb"]) if cfg.get("tintRgb") else None
            mats[f"{preset_id}:{slot_key}"] = build_pbr_material(
                name=mat_name,
                texture_id=cfg["textureId"],
                scale=float(cfg.get("scale", 0.55)),
                hue=float(cfg.get("hue", 0.5)),
                sat=float(cfg.get("sat", 0.55)),
                val=float(cfg.get("val", 0.65)),
                tint_rgb=tint_rgb,
                tint_strength=float(cfg.get("tintStrength", 0.0)),
                rough_bias=float(cfg.get("roughBias", 0.10)),
                normal_strength=float(cfg.get("normalStrength", 1.15)),
                moss_strength=float(cfg.get("mossStrength", 0.0)),
                damp_height=float(cfg.get("dampHeight", 0.0)),
            )

    # 2) 街面与校色地台青石板材质（CC0 stone_tiles_02 + mossy_cobblestone）
    mats["street_bluestone"] = build_pbr_material(
        name="City_Street_Bluestone",
        texture_id="stone_tiles_02",
        scale=0.34,
        sat=0.32,
        val=0.72,
        tint_rgb=(0.76, 0.80, 0.82),
        tint_strength=0.40,
        rough_bias=0.14,
        normal_strength=1.10,
        moss_strength=0.12,
        damp_height=0.0,
    )
    mats["curb_bluestone"] = build_pbr_material(
        name="City_Curb_Bluestone",
        texture_id="mossy_cobblestone",
        scale=0.42,
        sat=0.34,
        val=0.76,
        tint_rgb=(0.80, 0.82, 0.80),
        tint_strength=0.36,
        rough_bias=0.12,
        moss_strength=0.18,
    )

    # 3) 古风细节专用材质（暗漆匾底、旧铜、褪色描金、暖宣纸窗背、布幌、酱釉陶瓮、旧绢灯笼）
    mats["plaque_bg"] = _make_procedural_mat("City_Plaque_BlackLacquer", (0.045, 0.036, 0.030), roughness=0.42)
    mats["brass_aged"] = _make_procedural_mat("City_Brass_Aged", (0.46, 0.35, 0.16), roughness=0.38, metallic=0.84)
    mats["gold_faded"] = _make_procedural_mat("City_Gold_Faded", (0.64, 0.49, 0.22), roughness=0.44, metallic=0.68)
    mats["paper_window_warm"] = _make_procedural_mat(
        "City_Window_WarmPaper",
        (0.46, 0.37, 0.24),
        roughness=0.82,
        emission_rgb=(0.95, 0.66, 0.32),
        emission_strength=0.42,
        noise_scale=9.0,
        noise_contrast=0.14,
    )
    mats["interior_dark"] = _make_procedural_mat(
        "City_Interior_Shadow",
        (0.06, 0.045, 0.035),
        roughness=0.92,
        emission_rgb=(0.55, 0.32, 0.14),
        emission_strength=0.14,
    )
    mats["banner_herb_cloth"] = _make_procedural_mat(
        "City_Banner_HerbCloth", (0.56, 0.47, 0.32), roughness=0.86, noise_scale=12.0, noise_contrast=0.16
    )
    mats["banner_wine_cloth"] = _make_procedural_mat(
        "City_Banner_WineCloth", (0.42, 0.11, 0.075), roughness=0.84, noise_scale=12.0, noise_contrast=0.16
    )
    mats["ceramic_glaze"] = _make_procedural_mat(
        "City_Ceramic_DarkGlaze", (0.14, 0.082, 0.046), roughness=0.28, noise_scale=5.0, noise_contrast=0.20
    )
    mats["ceramic_clay"] = _make_procedural_mat(
        "City_Ceramic_Clay", (0.28, 0.20, 0.13), roughness=0.78, noise_scale=7.5, noise_contrast=0.18
    )
    mats["lantern_silk_warm"] = _make_procedural_mat(
        "City_Lantern_WarmSilk",
        (0.68, 0.34, 0.10),
        roughness=0.58,
        emission_rgb=(1.0, 0.56, 0.18),
        emission_strength=2.8,
        noise_scale=8.0,
        noise_contrast=0.12,
    )
    mats["lantern_silk_red"] = _make_procedural_mat(
        "City_Lantern_RedSilk",
        (0.56, 0.09, 0.04),
        roughness=0.58,
        emission_rgb=(1.0, 0.34, 0.09),
        emission_strength=3.1,
        noise_scale=8.0,
        noise_contrast=0.12,
    )
    return mats


# ---------------------------------------------------------------------------
# 3. 精细几何辅助：车削陶瓮、合并入口区间、举折曲坡筒瓦、标记 pass_role
# ---------------------------------------------------------------------------
def _tag_structure_role(obj: Any) -> None:
    """标记通道角色为 structure，优先复用 kit.contract.mark_pass_role。"""
    try:
        from kit.contract import mark_pass_role

        mark_pass_role(obj, "structure")
    except Exception:
        obj["pass_role"] = "structure"


def _add_turned(parts: Any, cx: float, cy: float, base_z: float, profile: list[tuple[float, float]], mat: Any, sides: int = 16, caps: bool = True) -> None:
    """沿局部 Z 轴旋转车削体（复用 court_v2.py 酱釉陶瓮/葫芦工艺）。"""
    rings = [
        [(cx + r * cos(i * 2.0 * pi / sides), cy + r * sin(i * 2.0 * pi / sides), base_z + z) for i in range(sides)]
        for z, r in profile
    ]
    parts.loft(rings, mat, caps=caps)


def _group_contiguous_indices(indices: list[int]) -> list[tuple[int, int]]:
    """把连续相邻的入口开间索引合并为闭区间列表 [(start, end), ...]，用于生成大气连贯的宽青石踏步。"""
    if not indices:
        return []
    ordered = sorted(set(indices))
    groups: list[tuple[int, int]] = []
    start = prev = ordered[0]
    for idx in ordered[1:]:
        if idx == prev + 1:
            prev = idx
        else:
            groups.append((start, prev))
            start = prev = idx
    groups.append((start, prev))
    return groups


def _build_curved_tile_roof(
    roof_p: Any,
    wood_p: Any,
    *,
    z_eave_base: float,
    ridge_z: float,
    eave_x: float,
    eave_y: float,
    wall_hx: float,
    wall_hy: float,
    style: str,
    corner_lift: float,
    tile_pitch: float,
    mat_tile: Any,
    mat_tile_dark: Any,
    mat_cap: Any,
    mat_wood: Any,
    rng: random.Random,
) -> None:
    """构建举折微凹曲坡筒瓦主屋顶（支持硬山 yingshan / 悬山 xuanshan / 歇山 xieshan）。"""
    slope_drop = max(0.45, ridge_z - (z_eave_base - 0.16))
    is_xieshan = style == "xieshan"
    ridge_half_x = max(0.8, eave_x - (1.15 if is_xieshan else 0.0))

    def roof_z(u_y: float, x_pos: float) -> float:
        t = min(1.0, abs(u_y) / max(0.01, eave_y))
        corner = (min(1.0, abs(x_pos) / max(0.01, eave_x))) ** 5
        z = ridge_z - slope_drop * (t ** 0.74) + 0.24 * (t ** 1.65) + corner_lift * corner * (t ** 1.45)
        # 歇山顶在山花外侧形成自然四坡压低
        if is_xieshan and abs(x_pos) > ridge_half_x:
            tx = min(1.0, (abs(x_pos) - ridge_half_x) / max(0.1, eave_x - ridge_half_x))
            z -= 0.42 * (tx ** 1.35) * (1.0 - 0.55 * t)
        return z

    # 1) 底层封望板（防透光穿帮）
    ny_plate = 8
    for side in (-1, 1):
        for iy in range(ny_plate):
            u0 = eave_y * (iy / ny_plate)
            u1 = eave_y * ((iy + 1) / ny_plate)
            z0 = roof_z(u0, 0.0) - 0.08
            z1 = roof_z(u1, 0.0) - 0.08
            top_ring = [
                (-eave_x, side * u0, z0),
                (eave_x, side * u0, z0),
                (eave_x, side * u1, z1),
                (-eave_x, side * u1, z1),
            ]
            bot_ring = [(p[0], p[1], p[2] - 0.09) for p in top_ring]
            roof_p.loft([top_ring, bot_ring], mat_tile_dark, caps=True)

    # 2) 逐垄半圆筒瓦 + 檐口圆瓦当 + 檐下露木椽头
    n_cols = max(10, int((2.0 * eave_x) / tile_pitch))
    n_rows = 9
    for ix in range(n_cols + 1):
        rx = -eave_x + ix * (2.0 * eave_x / n_cols)
        col_mat = mat_tile if (ix + rng.randint(0, 1)) % 2 == 0 else mat_tile_dark
        for side in (-1, 1):
            for ir in range(n_rows):
                u0 = eave_y * (ir / n_rows)
                u1 = eave_y * ((ir + 1) / n_rows)
                roof_p.rod(
                    (rx, side * u0, roof_z(u0, rx)),
                    (rx, side * u1, roof_z(u1, rx)),
                    0.066,
                    col_mat,
                    sides=8,
                )
            # 檐口滴水圆瓦当
            roof_p.rod(
                (rx, side * (eave_y - 0.08), roof_z(eave_y - 0.08, rx)),
                (rx, side * (eave_y + 0.04), roof_z(eave_y, rx) - 0.01),
                0.074,
                mat_cap if ix % 3 == 0 else col_mat,
                sides=8,
            )
            # 檐下露木椽头
            if ix % 2 == 0 and abs(rx) < eave_x - 0.18:
                wood_p.rod(
                    (rx, side * (wall_hy - 0.04), z_eave_base - 0.02),
                    (rx, side * (eave_y - 0.06), roof_z(eave_y, rx) - 0.14),
                    0.032,
                    mat_wood,
                    sides=6,
                )

    # 3) 正脊 + 脊端卷尾吻兽
    roof_p.box((0.0, 0.0, ridge_z + 0.11), (2.0 * ridge_half_x + 0.18, 0.24, 0.25), mat_cap)
    for sx in (-1, 1):
        for k in range(5):
            t0, t1 = k / 5.0, (k + 1) / 5.0
            p0 = (sx * (ridge_half_x + 0.06 + 0.34 * t0), 0.0, ridge_z + 0.16 + 0.30 * t0 * t0)
            p1 = (sx * (ridge_half_x + 0.06 + 0.34 * t1), 0.0, ridge_z + 0.16 + 0.30 * t1 * t1)
            roof_p.rod(p0, p1, 0.115 - 0.055 * t0, mat_cap, sides=8)

        # 4) 垂脊 / 歇山戗脊 + 四角飞檐翘尖
        for sy in (-1, 1):
            for ir in range(n_rows):
                u0 = eave_y * (ir / n_rows)
                u1 = eave_y * ((ir + 1) / n_rows)
                if is_xieshan:
                    # 歇山从山花端向外斜伸至翼角
                    f0, f1 = ir / n_rows, (ir + 1) / n_rows
                    x0 = sx * (ridge_half_x + (eave_x - ridge_half_x) * f0)
                    x1 = sx * (ridge_half_x + (eave_x - ridge_half_x) * f1)
                else:
                    x0 = x1 = sx * eave_x
                roof_p.rod(
                    (x0, sy * u0, roof_z(u0, x0) + 0.085),
                    (x1, sy * u1, roof_z(u1, x1) + 0.085),
                    0.092,
                    mat_cap,
                    sides=8,
                )
            # 飞檐翼角起翘
            tip = (sx * eave_x, sy * eave_y, roof_z(eave_y, sx * eave_x) + 0.085)
            curl_len = 0.36 if is_xieshan else 0.24
            curl_h = 0.32 if is_xieshan else 0.22
            for k in range(5):
                t0, t1 = k / 5.0, (k + 1) / 5.0
                q0 = (tip[0] + sx * curl_len * t0, tip[1] + sy * (curl_len * 0.85) * t0, tip[2] + curl_h * t0 * t0)
                q1 = (tip[0] + sx * curl_len * t1, tip[1] + sy * (curl_len * 0.85) * t1, tip[2] + curl_h * t1 * t1)
                roof_p.rod(q0, q1, 0.098 - 0.062 * t0, mat_cap, sides=8)

        # 5) 悬山/硬山博风板与悬鱼装饰（在 +X/-X 山墙面清晰可辨）
        if not is_xieshan:
            bf_x = sx * (eave_x - 0.04 if style == "xuanshan" else wall_hx + 0.06)
            for sy in (-1, 1):
                wood_p.rod(
                    (bf_x, 0.0, ridge_z - 0.04),
                    (bf_x, sy * (eave_y - 0.05), roof_z(eave_y - 0.05, bf_x) - 0.14),
                    0.065,
                    mat_wood,
                    sides=6,
                )
            # 悬鱼垂饰
            wood_p.box((bf_x + sx * 0.04, 0.0, ridge_z - 0.36), (0.06, 0.22, 0.42), mat_wood)


def _build_waist_double_eave(
    roof_p: Any,
    wood_p: Any,
    *,
    z_top: float,
    hx: float,
    hy: float,
    proj: float,
    mat_tile: Any,
    mat_tile_dark: Any,
    mat_cap: Any,
    mat_wood: Any,
    rng: random.Random,
) -> None:
    """构建双层客栈一层重檐筒瓦腰檐（环绕 -Y 正面与 +X/-X 两侧山墙，层次感拉满）。"""
    eave_drop = 0.46
    ex = hx + proj
    ey_front = -hy - proj
    tile_pitch = 0.195

    # 前侧腰檐（沿 -Y 向外挑出 proj）
    n_cols = max(12, int((2.0 * ex) / tile_pitch))
    # 望板
    top_r = [(-ex, -hy, z_top - 0.05), (ex, -hy, z_top - 0.05), (ex, ey_front, z_top - eave_drop - 0.05), (-ex, ey_front, z_top - eave_drop - 0.05)]
    bot_r = [(p[0], p[1], p[2] - 0.07) for p in top_r]
    roof_p.loft([top_r, bot_r], mat_tile_dark, caps=True)

    for ix in range(n_cols + 1):
        rx = -ex + ix * (2.0 * ex / n_cols)
        cmat = mat_tile if (ix + rng.randint(0, 1)) % 2 == 0 else mat_tile_dark
        corner = (abs(rx) / max(0.01, ex)) ** 6
        lift = 0.14 * corner
        p0 = (rx, -hy + 0.04, z_top + 0.02)
        p1 = (rx, -hy - proj * 0.55, z_top - eave_drop * 0.62 + lift * 0.35)
        p2 = (rx, ey_front, z_top - eave_drop + lift)
        roof_p.rod(p0, p1, 0.058, cmat, sides=6)
        roof_p.rod(p1, p2, 0.058, cmat, sides=6)
        roof_p.rod(p2, (rx, ey_front - 0.03, p2[2] - 0.01), 0.064, mat_cap if ix % 3 == 0 else cmat, sides=6)
        if ix % 2 == 0 and abs(rx) < hx + proj * 0.7:
            wood_p.rod((rx, -hy + 0.02, z_top - 0.12), (rx, ey_front + 0.06, p2[2] - 0.10), 0.028, mat_wood, sides=6)

    # 左右两侧山墙腰檐（让 +X 迎光侧面同样具有重檐层次）
    for sx in (-1, 1):
        side_y0, side_y1 = -hy - proj, hy + 0.25
        n_side = max(8, int((side_y1 - side_y0) / tile_pitch))
        s_top = [
            (sx * hx, side_y0, z_top - 0.05),
            (sx * hx, side_y1, z_top - 0.05),
            (sx * ex, side_y1, z_top - eave_drop - 0.05),
            (sx * ex, side_y0, z_top - eave_drop - 0.05),
        ]
        s_bot = [(p[0], p[1], p[2] - 0.07) for p in s_top]
        roof_p.loft([s_top, s_bot], mat_tile_dark, caps=True)
        for iy in range(n_side + 1):
            ry = side_y0 + iy * ((side_y1 - side_y0) / n_side)
            cmat = mat_tile if (iy + rng.randint(0, 1)) % 2 == 0 else mat_tile_dark
            p0 = (sx * (hx - 0.02), ry, z_top + 0.02)
            p1 = (sx * ex, ry, z_top - eave_drop)
            roof_p.rod(p0, p1, 0.056, cmat, sides=6)
        # 前角斜脊翘尖
        roof_p.rod((sx * hx, -hy, z_top + 0.08), (sx * ex, ey_front, z_top - eave_drop + 0.18), 0.08, mat_cap, sides=8)
        roof_p.rod(
            (sx * ex, ey_front, z_top - eave_drop + 0.18),
            (sx * (ex + 0.20), ey_front - 0.20, z_top - eave_drop + 0.34),
            0.068,
            mat_cap,
            end=0.028,
            sides=8,
        )


# ---------------------------------------------------------------------------
# 4. 核心装配函数 assemble_building_from_recipe
# ---------------------------------------------------------------------------
def assemble_building_from_recipe(
    col: Any,
    recipe: dict[str, Any],
    origin: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot_deg: float = 0.0,
    instance_id: str = "bldg",
    mats: dict[str, Any] | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    """按 JSON 配方在 Blender 场景中精确组装米制古风建筑并自动派生元数据。"""
    import bpy
    from mathutils import Matrix, Vector
    from kit.arch_modules import Parts

    catalog = load_building_catalog()
    errors = validate_building_recipe(recipe, catalog)
    if errors:
        raise ValueError(f"建筑配方 {recipe.get('id', instance_id)} 校验失败:\n- " + "\n- ".join(errors))

    palette = mats if mats is not None else build_city_material_palette(catalog)
    seed = int((recipe.get("weathering") or {}).get("ageSeed", 101))
    local_rng = rng if rng is not None else random.Random(seed)

    preset_id = recipe["materialPreset"]
    mat_wall = palette[f"{preset_id}:wall"]
    mat_plinth = palette[f"{preset_id}:plinth"]
    mat_stone = palette[f"{preset_id}:stoneTrim"]
    mat_wood = palette[f"{preset_id}:wood"]
    mat_accent = palette[f"{preset_id}:woodAccent"]
    mat_tile = palette[f"{preset_id}:roofTile"]
    mat_tile_dark = palette[f"{preset_id}:roofTileDark"]
    mat_plaque = palette["plaque_bg"]
    mat_brass = palette["brass_aged"]
    mat_gold = palette["gold_faded"]
    mat_paper = palette["paper_window_warm"]
    mat_interior = palette["interior_dark"]
    mat_ceramic_glaze = palette["ceramic_glaze"]
    mat_ceramic_clay = palette["ceramic_clay"]

    metrics = compute_building_metrics(recipe, catalog)
    meta = derive_building_metadata(recipe, origin=origin, rot_deg=rot_deg, instance_id=instance_id, catalog=catalog)

    bays = metrics["bays"]
    bay_w = metrics["bayWidthM"]
    total_w = metrics["totalWidthM"]
    hx = total_w * 0.5
    depth_m = metrics["depthM"]
    hy = depth_m * 0.5
    stories = metrics["stories"]
    front_porch = metrics["frontPorchM"]
    plinth_h = metrics["plinthHeightM"]
    plinth_outset = metrics["plinthOutsetM"]
    step_depth = metrics["stepDepthM"]
    step_levels = metrics["stepLevels"]
    ground_h = metrics["groundFloorHeightM"]
    upper_h = metrics["upperFloorHeightM"]
    clear_door_w = metrics["clearDoorWidthM"]
    wall_top_z = metrics["wallTopZ"]
    ridge_z = metrics["ridgeZ"]

    y_front_outer = -hy
    y_front_wall = -hy + front_porch
    y_back_wall = hy
    wall_thick = 0.28

    parts_cfg = recipe["parts"]
    frame_metrics = catalog["parts"][parts_cfg["bayFrame"]].get("metrics", {})
    col_r = float(frame_metrics.get("columnRadiusM", 0.12))
    beam_h = float(frame_metrics.get("beamHeightM", 0.24))

    xf = Matrix.Translation(origin) @ Matrix.Rotation(math.radians(rot_deg), 4, "Z")
    stone_p = Parts(xf)
    wall_p = Parts(xf)
    wood_p = Parts(xf)
    roof_p = Parts(xf)
    detail_p = Parts(xf)

    # =========================================================================
    # 1. 石台基（plinth）与智能合并的门前青石踏步
    # =========================================================================
    pw = total_w + plinth_outset * 2.0
    pd = depth_m + plinth_outset * 2.0
    # 台基主体（略深入地面 -0.08m 防止地形缝隙穿帮）
    stone_p.box((0.0, 0.0, plinth_h * 0.5 - 0.04), (pw, pd, plinth_h + 0.08), mat_plinth)
    # 顶部挑出青石压沿条石
    stone_p.box((0.0, 0.0, plinth_h - 0.03), (pw + 0.06, pd + 0.06, 0.06), mat_stone)

    # 入口槽位正前方自动铺设宽于门洞的青石踏步（相邻入口合并为大气宽阶）
    entrance_slots = set(catalog["slotRules"]["entranceSlots"])
    ground_slots = recipe["groundFacadeSlots"]
    entrance_indices = [i for i, s in enumerate(ground_slots) if s in entrance_slots]
    for grp_start, grp_end in _group_contiguous_indices(entrance_indices):
        gx0 = -hx + grp_start * bay_w + 0.12
        gx1 = -hx + (grp_end + 1) * bay_w - 0.12
        step_w = max(clear_door_w + 0.48, gx1 - gx0)
        step_cx = 0.5 * (gx0 + gx1)
        y_edge = -hy - plinth_outset
        for lv in range(step_levels):
            frac = (lv + 1) / step_levels
            lv_h = plinth_h * (1.0 - 0.42 * (lv + 1) / (step_levels + 0.5))
            lv_d = step_depth * frac
            stone_p.box(
                (step_cx, y_edge - lv_d * 0.5, lv_h * 0.5 - 0.02),
                (step_w + 0.06 * lv, lv_d, lv_h + 0.04),
                mat_plinth,
            )
        # 两侧低矮青石垂带护阶
        for side_x in (-1, 1):
            bx = step_cx + side_x * (step_w * 0.5 + 0.11)
            stone_p.box((bx, y_edge - step_depth * 0.45, plinth_h * 0.56), (0.18, step_depth * 0.92, plinth_h * 1.12), mat_stone)

    # =========================================================================
    # 2. 开间柱网、柱础、额枋、雀替与前廊结构（bay_frame）
    # =========================================================================
    col_xs = [-hx + i * bay_w for i in range(bays + 1)]
    z_g_base = plinth_h
    z_g_top = plinth_h + ground_h

    def add_column_with_base(cx: float, cy: float, z0: float, h: float, r: float, col_mat: Any) -> None:
        # 双层青石柱础
        stone_p.box((cx, cy, z0 + 0.06), (r * 3.1, r * 3.1, 0.12), mat_stone)
        _add_turned(stone_p, cx, cy, z0 + 0.12, [(0.0, r * 1.48), (0.06, r * 1.38), (0.11, r * 1.12)], mat_stone, sides=12)
        # 圆柱身
        wood_p.rod((cx, cy, z0 + 0.20), (cx, cy, z0 + h), r, col_mat, end=r * 0.96, sides=10)

    def add_corbel(cx: float, cy: float, z_beam: float, direction_x: int, mat_c: Any) -> None:
        """檐下阶梯雕饰雀替。"""
        for step_k, (w_k, h_k, dz_k) in enumerate(((0.34, 0.12, -0.06), (0.24, 0.10, -0.15), (0.14, 0.08, -0.22))):
            wood_p.box(
                (cx + direction_x * (col_r + w_k * 0.5), cy, z_beam + dz_k),
                (w_k, 0.11, h_k),
                mat_c if step_k % 2 == 0 else mat_wood,
            )

    # 前沿主柱 / 前廊步柱
    front_col_mat = mat_accent if stories == 2 else mat_wood
    for idx, cx in enumerate(col_xs):
        add_column_with_base(cx, y_front_outer + col_r * 0.6, z_g_base, ground_h, col_r, front_col_mat)
        # 雀替（头尾单侧、中间双侧）
        if idx > 0:
            add_corbel(cx, y_front_outer + col_r * 0.6, z_g_top - beam_h, -1, mat_accent)
        if idx < bays:
            add_corbel(cx, y_front_outer + col_r * 0.6, z_g_top - beam_h, 1, mat_accent)

        # 若带前廊，在退入后的主墙线上补内柱 + 走廊顶部穿插枋/廊梁
        if front_porch > 0.05:
            add_column_with_base(cx, y_front_wall, z_g_base, ground_h, col_r * 0.88, mat_wood)
            wood_p.box(
                (cx, 0.5 * (y_front_outer + y_front_wall), z_g_top - beam_h * 0.55),
                (0.16, front_porch + 0.12, beam_h * 0.82),
                mat_wood,
            )

    # 前檐大额枋 + 平板枋
    wood_p.box((0.0, y_front_outer + col_r * 0.6, z_g_top - beam_h * 0.5), (total_w + 0.36, 0.22, beam_h), front_col_mat)
    wood_p.box((0.0, y_front_outer + col_r * 0.6, z_g_top - beam_h - 0.04), (total_w + 0.24, 0.16, 0.08), mat_wood)
    if front_porch > 0.05:
        wood_p.box((0.0, y_front_wall, z_g_top - beam_h * 0.5), (total_w + 0.20, 0.20, beam_h * 0.85), mat_wood)
        # 走廊暗影天花板（托住前廊顶部，防仰角透光）
        wood_p.box((0.0, 0.5 * (y_front_outer + y_front_wall), z_g_top - 0.06), (total_w + 0.10, front_porch + 0.08, 0.12), mat_wood)

    # 后角与两侧山墙柱
    for sx in (-1, 1):
        add_column_with_base(sx * hx, y_back_wall - col_r * 0.6, z_g_base, ground_h, col_r * 0.92, mat_wood)
        # 山墙中柱（增加 +X 迎光侧墙体韵律）
        add_column_with_base(sx * hx, 0.5 * (y_front_wall + y_back_wall), z_g_base, ground_h, col_r * 0.85, mat_wood)

    # =========================================================================
    # 3. 底层主墙围合与分间立面槽位（groundFacadeSlots，正面朝 -Y）
    # =========================================================================
    # 后墙与左右山墙（实体封闭 + 青石勒脚 + 右山墙高窗细节）
    main_depth = y_back_wall - y_front_wall
    main_cy = 0.5 * (y_front_wall + y_back_wall)

    # 后墙
    wall_p.box((0.0, y_back_wall - wall_thick * 0.5, z_g_base + ground_h * 0.5), (total_w, wall_thick, ground_h), mat_wall)
    stone_p.box((0.0, y_back_wall + 0.02, z_g_base + 0.34), (total_w + 0.06, 0.12, 0.68), mat_stone)

    # 左右山墙（+X 侧是斜 45° 镜头清晰可见的侧立面，精做勒脚、砖线与山墙小格窗）
    for sx in (-1, 1):
        gx = sx * (hx - wall_thick * 0.5)
        wall_p.box((gx, main_cy, z_g_base + ground_h * 0.5), (wall_thick, main_depth, ground_h), mat_wall)
        # 青石勒脚
        stone_p.box((sx * (hx + 0.02), main_cy, z_g_base + 0.34), (0.10, main_depth + 0.08, 0.68), mat_stone)
        # 檐下砖雕线脚
        stone_p.box((sx * (hx + 0.03), main_cy, z_g_top - 0.12), (0.10, main_depth + 0.12, 0.14), mat_stone)
        # 侧山墙精致高格窗（点缀大面青砖墙，防止大面积光板）
        sw_y = main_cy - 0.35
        sw_z = z_g_base + ground_h * 0.62
        wood_p.box((sx * (hx + 0.02), sw_y, sw_z), (0.10, 0.92, 0.78), mat_wood)
        detail_p.box((sx * (hx + 0.01), sw_y, sw_z), (0.04, 0.78, 0.64), mat_paper)
        for dy_m in (-0.22, 0.0, 0.22):
            wood_p.box((sx * (hx + 0.05), sw_y + dy_m, sw_z), (0.04, 0.035, 0.68), mat_wood)
        for dz_m in (-0.18, 0.18):
            wood_p.box((sx * (hx + 0.05), sw_y, sw_z + dz_m), (0.04, 0.80, 0.035), mat_wood)

    # 室内背板与地面（敞口铺面/客栈透过门洞看进去呈现深邃古风内景，绝不透出外部底色）
    detail_p.box((0.0, main_cy + 0.35, z_g_base + ground_h * 0.48), (total_w - 0.56, main_depth - 0.90, ground_h - 0.20), mat_interior)

    # 逐开间构建底层正面槽位（位于 y_front_wall，朝向 -Y）
    def build_lattice_window_slot(cx: float, cy: float, z0: float, span_w: float, floor_h: float, is_upper: bool = False) -> None:
        sill_h = 0.64 if is_upper else 0.96
        win_h = min(floor_h - sill_h - 0.42, 1.38 if is_upper else 1.18)
        win_w = span_w - 0.42
        win_cz = z0 + sill_h + win_h * 0.5

        # 下槛墙 + 勒脚（二层用木板裙墙，底层用青砖+石勒脚）
        if is_upper:
            wood_p.box((cx, cy + 0.08, z0 + sill_h * 0.5), (span_w - 0.12, 0.16, sill_h), mat_wood)
            wood_p.box((cx, cy - 0.01, z0 + sill_h), (span_w - 0.10, 0.22, 0.07), mat_accent)
        else:
            wall_p.box((cx, cy + 0.12, z0 + sill_h * 0.5), (span_w - 0.06, wall_thick, sill_h), mat_wall)
            stone_p.box((cx, cy - 0.02, z0 + 0.34), (span_w - 0.06, 0.09, 0.68), mat_stone)
            # 挑出青石窗台板
            stone_p.box((cx, cy - 0.06, z0 + sill_h + 0.03), (win_w + 0.22, 0.26, 0.08), mat_stone)

        # 窗上过梁墙体
        top_wall_h = max(0.24, floor_h - (sill_h + win_h))
        wall_p.box(
            (cx, cy + 0.12, z0 + sill_h + win_h + top_wall_h * 0.5),
            (span_w - 0.06, wall_thick if not is_upper else 0.16, top_wall_h),
            mat_wood if is_upper else mat_wall,
        )
        # 窗两侧壁柱
        side_w = max(0.14, (span_w - win_w) * 0.5)
        for sx in (-1, 1):
            wall_p.box(
                (cx + sx * (win_w * 0.5 + side_w * 0.5), cy + 0.12, win_cz),
                (side_w, wall_thick if not is_upper else 0.16, win_h),
                mat_wood if is_upper else mat_wall,
            )

        # 退凹木窗框 + 暗暖宣纸窗背 + 步步锦雕花窗棂
        recess_y = cy + 0.10
        frame_mat = mat_accent if is_upper else mat_wood
        wood_p.box((cx, recess_y - 0.06, z0 + sill_h + 0.07), (win_w, 0.14, 0.07), frame_mat)
        wood_p.box((cx, recess_y - 0.06, z0 + sill_h + win_h - 0.04), (win_w, 0.14, 0.07), frame_mat)
        for sx in (-1, 1):
            wood_p.box((cx + sx * (win_w * 0.5 - 0.04), recess_y - 0.06, win_cz), (0.08, 0.14, win_h), frame_mat)
        # 窗背暖宣纸
        detail_p.box((cx, recess_y + 0.04, win_cz), (win_w - 0.12, 0.03, win_h - 0.12), mat_paper)
        # 竖向与横向精致细棂 + 回字心框
        n_v = 5
        for iv in range(1, n_v):
            vx = cx - win_w * 0.5 + iv * (win_w / n_v)
            wood_p.box((vx, recess_y - 0.01, win_cz), (0.032, 0.045, win_h - 0.12), frame_mat)
        for ih in (-0.28, 0.0, 0.28):
            wood_p.box((cx, recess_y - 0.01, win_cz + ih * win_h), (win_w - 0.12, 0.045, 0.032), frame_mat)
        # 中心回字装饰框
        wood_p.box((cx, recess_y - 0.025, win_cz + win_h * 0.14), (win_w * 0.44, 0.035, 0.035), mat_accent)
        wood_p.box((cx, recess_y - 0.025, win_cz - win_h * 0.14), (win_w * 0.44, 0.035, 0.035), mat_accent)

    for idx, slot in enumerate(ground_slots):
        sx_center = -hx + (idx + 0.5) * bay_w
        if slot == "wall_brick":
            wall_p.box((sx_center, y_front_wall + wall_thick * 0.5, z_g_base + ground_h * 0.5), (bay_w - 0.04, wall_thick, ground_h), mat_wall)
            stone_p.box((sx_center, y_front_wall - 0.02, z_g_base + 0.34), (bay_w - 0.04, 0.10, 0.68), mat_stone)
            stone_p.box((sx_center, y_front_wall - 0.02, z_g_top - 0.22), (bay_w - 0.06, 0.08, 0.10), mat_stone)

        elif slot == "lattice_window":
            build_lattice_window_slot(sx_center, y_front_wall, z_g_base, bay_w, ground_h, is_upper=False)

        elif slot == "door_double":
            door_w = clear_door_w
            door_h = min(ground_h - 0.42, 2.18)
            side_w = max(0.16, (bay_w - door_w) * 0.5)
            # 门两侧砖墙与过梁墙
            for side_x in (-1, 1):
                wall_p.box(
                    (sx_center + side_x * (door_w * 0.5 + side_w * 0.5), y_front_wall + wall_thick * 0.5, z_g_base + ground_h * 0.5),
                    (side_w, wall_thick, ground_h),
                    mat_wall,
                )
                stone_p.box(
                    (sx_center + side_x * (door_w * 0.5 + side_w * 0.5), y_front_wall - 0.02, z_g_base + 0.34),
                    (side_w, 0.09, 0.68),
                    mat_stone,
                )
            top_h = max(0.24, ground_h - door_h)
            wall_p.box((sx_center, y_front_wall + wall_thick * 0.5, z_g_base + door_h + top_h * 0.5), (door_w, wall_thick, top_h), mat_wall)
            # 青石门槛 + 厚木门框 + 两枚门簪
            stone_p.box((sx_center, y_front_wall + 0.04, z_g_base + 0.07), (door_w + 0.16, 0.24, 0.14), mat_stone)
            wood_p.box((sx_center, y_front_wall + 0.04, z_g_base + door_h + 0.05), (door_w + 0.26, 0.24, 0.12), mat_wood)
            for side_x in (-1, 1):
                wood_p.box((sx_center + side_x * (door_w * 0.5 + 0.05), y_front_wall + 0.04, z_g_base + door_h * 0.5), (0.11, 0.24, door_h), mat_wood)
                # 门簪
                wood_p.box((sx_center + side_x * (door_w * 0.28), y_front_wall - 0.09, z_g_base + door_h + 0.05), (0.11, 0.14, 0.11), mat_accent)
            # 双扇退凹厚木板门 + 铜环铺首
            leaf_w = door_w * 0.48
            for side_x in (-1, 1):
                lx = sx_center + side_x * (door_w * 0.25)
                wood_p.box((lx, y_front_wall + 0.16, z_g_base + door_h * 0.5 + 0.04), (leaf_w, 0.08, door_h - 0.10), mat_wood)
                # 门扇框线
                wood_p.box((lx, y_front_wall + 0.11, z_g_base + door_h * 0.5 + 0.04), (leaf_w - 0.10, 0.03, door_h - 0.28), mat_accent)
                # 旧铜铺首与门环
                ring_x = sx_center + side_x * 0.14
                detail_p.box((ring_x, y_front_wall + 0.09, z_g_base + 1.16), (0.09, 0.03, 0.09), mat_brass)
                detail_p.rod(
                    (ring_x, y_front_wall + 0.07, z_g_base + 1.12),
                    (ring_x, y_front_wall + 0.07, z_g_base + 1.01),
                    0.022,
                    mat_brass,
                    sides=8,
                )

        elif slot == "shop_counter_open":
            # 临街敞口铺面：宽阔进深开口 + 左右折拢半开格扇排门 + 内侧深木药柜/柜台剪影
            open_w = max(clear_door_w, bay_w - 0.36)
            open_h = min(ground_h - 0.38, 2.42)
            # 顶部过梁与雕花挂落（檐下中式花格挂落！）
            top_h = max(0.24, ground_h - open_h)
            wood_p.box((sx_center, y_front_wall + 0.06, z_g_base + open_h + top_h * 0.5), (bay_w - 0.08, 0.18, top_h), mat_wood)
            # 檐下雕花挂落横条
            wood_p.box((sx_center, y_front_wall - 0.02, z_g_base + open_h - 0.12), (open_w, 0.06, 0.16), mat_accent)
            # 左右半开可拆格扇排门（向两侧收拢呈 35° 斜开迎客状）
            for side_x in (-1, 1):
                px = sx_center + side_x * (open_w * 0.5 - 0.18)
                wood_p.box(
                    (px, y_front_wall + 0.18, z_g_base + open_h * 0.48),
                    (0.38, 0.06, open_h - 0.08),
                    mat_wood,
                    rot_euler=(0.0, 0.0, side_x * math.radians(38.0)),
                )
                detail_p.box(
                    (px, y_front_wall + 0.18, z_g_base + open_h * 0.66),
                    (0.26, 0.07, open_h * 0.42),
                    mat_paper,
                    rot_euler=(0.0, 0.0, side_x * math.radians(38.0)),
                )
            # 内侧老木柜台（退入 0.55m，高 0.94m）+ 柜后百子药柜格栅剪影
            counter_y = y_front_wall + 0.62
            wood_p.box((sx_center, counter_y, z_g_base + 0.46), (open_w - 0.24, 0.52, 0.92), mat_accent)
            wood_p.box((sx_center, counter_y - 0.03, z_g_base + 0.95), (open_w - 0.18, 0.60, 0.07), mat_wood)
            # 柜面上小铜药钵与药罐剪影
            detail_p.box((sx_center - 0.28, counter_y - 0.04, z_g_base + 1.07), (0.16, 0.16, 0.16), mat_brass)
            _add_turned(
                detail_p,
                sx_center + 0.30,
                counter_y - 0.02,
                z_g_base + 0.98,
                [(0.0, 0.06), (0.10, 0.09), (0.20, 0.07), (0.23, 0.05)],
                mat_ceramic_glaze,
                sides=10,
            )
            # 后排百子药柜剪影（深木网格抽屉 + 微弱暖室内灯带）
            cab_y = y_front_wall + 1.42
            wood_p.box((sx_center, cab_y, z_g_base + 1.25), (open_w - 0.16, 0.28, 2.25), mat_wood)
            for row_z in range(4):
                for col_x in range(4):
                    dx = sx_center - (open_w - 0.46) * 0.5 + col_x * ((open_w - 0.46) / 3.0)
                    dz = z_g_base + 0.55 + row_z * 0.44
                    detail_p.box((dx, cab_y - 0.15, dz), (0.32, 0.04, 0.30), mat_accent)
                    detail_p.box((dx, cab_y - 0.18, dz), (0.04, 0.03, 0.04), mat_brass)

        elif slot == "inn_grand_door":
            # 客栈气派宽门楼：双侧红木雕花格扇 + 迎宾门枕石 + 门内古风玄关屏风
            open_w = clear_door_w
            open_h = min(ground_h - 0.38, 2.48)
            top_h = max(0.24, ground_h - open_h)
            # 门楣厚木过梁与镂空花格楣窗
            wood_p.box((sx_center, y_front_wall + 0.06, z_g_base + open_h + top_h * 0.5), (bay_w - 0.06, 0.22, top_h), mat_accent)
            detail_p.box((sx_center, y_front_wall + 0.04, z_g_base + open_h + top_h * 0.46), (open_w - 0.18, 0.06, top_h * 0.56), mat_paper)
            # 两侧雕石门枕石 + 敞开式红木雕花格扇
            for side_x in (-1, 1):
                # 门枕石
                stone_p.box(
                    (sx_center + side_x * (open_w * 0.5 - 0.04), y_front_wall - 0.08, z_g_base + 0.24),
                    (0.22, 0.42, 0.48),
                    mat_stone,
                )
                # 微敞开的红木雕花格扇门
                leaf_x = sx_center + side_x * (open_w * 0.5 - 0.24)
                wood_p.box(
                    (leaf_x, y_front_wall + 0.22, z_g_base + open_h * 0.49),
                    (0.48, 0.07, open_h - 0.08),
                    mat_accent,
                    rot_euler=(0.0, 0.0, side_x * math.radians(48.0)),
                )
                detail_p.box(
                    (leaf_x, y_front_wall + 0.22, z_g_base + open_h * 0.64),
                    (0.36, 0.08, open_h * 0.44),
                    mat_paper,
                    rot_euler=(0.0, 0.0, side_x * math.radians(48.0)),
                )
            # 门槛与门内暖影木屏风
            stone_p.box((sx_center, y_front_wall + 0.04, z_g_base + 0.06), (open_w + 0.10, 0.20, 0.12), mat_stone)
            wood_p.box((sx_center, y_front_wall + 1.15, z_g_base + 1.10), (open_w * 0.72, 0.12, 2.05), mat_accent)
            detail_p.box((sx_center, y_front_wall + 1.08, z_g_base + 1.24), (open_w * 0.56, 0.03, 1.35), mat_paper)

    # =========================================================================
    # 4. 可选二层楼身、一层重檐腰檐与外挑寻杖木回廊（stories == 2）
    # =========================================================================
    roof_hx = hx
    roof_hy = hy
    if stories == 2:
        balcony_cfg = recipe["upperBalcony"]
        bal_depth = float(balcony_cfg["depthM"])
        rail_h = float(balcony_cfg["railingHeightM"])
        waist_proj = float(balcony_cfg.get("waistEaveProjectionM", 0.92))
        z_u_base = z_g_top
        z_u_top = wall_top_z

        # 4.1 一层重檐筒瓦腰檐
        if balcony_cfg.get("doubleEave", True):
            _build_waist_double_eave(
                roof_p,
                wood_p,
                z_top=z_u_base + 0.04,
                hx=hx,
                hy=hy,
                proj=waist_proj,
                mat_tile=mat_tile,
                mat_tile_dark=mat_tile_dark,
                mat_cap=mat_stone,
                mat_wood=mat_wood,
                rng=local_rng,
            )

        # 4.2 二层退台楼身与外挑木回廊地板 + 牛腿挑梁
        u_hx = hx - 0.18
        u_y_front_balcony = -hy - 0.12
        u_y_front_wall = u_y_front_balcony + bal_depth
        u_y_back = hy - 0.16
        u_depth = u_y_back - u_y_front_wall
        u_cy = 0.5 * (u_y_front_wall + u_y_back)
        roof_hx = u_hx
        roof_hy = hy

        # 二层外挑木回廊地板与边缘托梁
        wood_p.box((0.0, 0.5 * (u_y_front_balcony + u_y_back), z_u_base + 0.08), (total_w + 0.24, (u_y_back - u_y_front_balcony) + 0.12, 0.16), mat_wood)
        for cx in col_xs:
            # 挑梁牛腿
            wood_p.box((cx, u_y_front_balcony + 0.28, z_u_base - 0.06), (0.16, 0.72, 0.16), mat_accent)

        # 4.3 寻杖雕花木栏杆（绕正面与左右短端）
        rail_y = u_y_front_balcony + 0.08
        # 上寻杖扶手 + 下地栿
        wood_p.box((0.0, rail_y, z_u_base + 0.16 + rail_h), (total_w + 0.20, 0.13, 0.09), mat_accent)
        wood_p.box((0.0, rail_y, z_u_base + 0.22), (total_w + 0.20, 0.11, 0.08), mat_wood)
        # 逐间望柱与雕花格栏板
        for idx, cx in enumerate(col_xs):
            wood_p.box((cx, rail_y, z_u_base + 0.16 + rail_h * 0.5), (0.14, 0.14, rail_h + 0.08), mat_accent)
            wood_p.box((cx, rail_y, z_u_base + 0.22 + rail_h), (0.18, 0.18, 0.07), mat_gold)
            if idx < bays:
                seg_cx = cx + bay_w * 0.5
                seg_w = bay_w - 0.16
                # 栏杆竖棂与中腰横条（中式寻杖格心）
                wood_p.box((seg_cx, rail_y, z_u_base + 0.16 + rail_h * 0.52), (seg_w, 0.05, 0.05), mat_accent)
                for k_bal in range(1, 6):
                    bx = cx + k_bal * (bay_w / 6.0)
                    wood_p.box((bx, rail_y, z_u_base + 0.16 + rail_h * 0.52), (0.04, 0.05, rail_h - 0.14), mat_wood)

        # 左右回廊端头短栏杆
        for sx in (-1, 1):
            rx = sx * (hx + 0.04)
            wood_p.box((rx, 0.5 * (rail_y + u_y_front_wall), z_u_base + 0.16 + rail_h), (0.12, bal_depth, 0.09), mat_accent)
            wood_p.box((rx, 0.5 * (rail_y + u_y_front_wall), z_u_base + 0.16 + rail_h * 0.5), (0.06, bal_depth - 0.10, rail_h - 0.16), mat_wood)

        # 4.4 二层廊柱、大额枋、小斗拱与墙体
        for idx, cx in enumerate(col_xs):
            wood_p.rod((cx, rail_y, z_u_base + 0.16), (cx, rail_y, z_u_top), col_r * 0.86, mat_accent, end=col_r * 0.82, sides=10)
            # 檐下三叠斗拱托架（迎光侧层次感极佳！）
            for j_dg in range(3):
                wood_p.box(
                    (cx, rail_y - 0.04 * j_dg, z_u_top - 0.34 + j_dg * 0.11),
                    (0.28 + 0.14 * j_dg, 0.24 + 0.12 * j_dg, 0.09),
                    mat_accent if j_dg == 1 else mat_wood,
                )
        wood_p.box((0.0, rail_y, z_u_top - 0.14), (total_w + 0.30, 0.20, 0.22), mat_accent)

        # 二层后墙与左右山墙（带二层侧高窗）
        wall_p.box((0.0, u_y_back - 0.12, z_u_base + upper_h * 0.5), (u_hx * 2.0, 0.24, upper_h), mat_wall)
        for sx in (-1, 1):
            wall_p.box((sx * (u_hx - 0.12), u_cy, z_u_base + upper_h * 0.5), (0.24, u_depth, upper_h), mat_wall)
            # 二层侧山墙雕窗
            wood_p.box((sx * (u_hx + 0.01), u_cy - 0.2, z_u_base + upper_h * 0.54), (0.10, 1.02, 0.96), mat_accent)
            detail_p.box((sx * (u_hx + 0.00), u_cy - 0.2, z_u_base + upper_h * 0.54), (0.04, 0.86, 0.80), mat_paper)

        # 二层分间立面槽位
        upper_slots = recipe.get("upperFacadeSlots") or []
        u_bay_w = (u_hx * 2.0) / bays
        for idx, u_slot in enumerate(upper_slots):
            ux = -u_hx + (idx + 0.5) * u_bay_w
            if u_slot in ("lattice_window", "upper_lattice_window"):
                build_lattice_window_slot(ux, u_y_front_wall, z_u_base + 0.14, u_bay_w, upper_h - 0.14, is_upper=True)
            else:
                wood_p.box((ux, u_y_front_wall + 0.08, z_u_base + upper_h * 0.5), (u_bay_w - 0.06, 0.18, upper_h), mat_wood)

    # =========================================================================
    # 5. 山墙三角封顶 + 举折曲坡筒瓦主屋顶（roof）
    # =========================================================================
    roof_opts = recipe.get("roofOptions") or {}
    roof_style = str(roof_opts.get("style", "yingshan"))
    roof_metrics = catalog["parts"][parts_cfg["roof"]].get("metrics", {})
    tile_pitch = float(roof_metrics.get("tilePitchM", 0.195))
    corner_lift = float(roof_metrics.get("cornerLiftM", 0.22))

    # 两侧山墙上三角封墙（防止山花处透光）
    gable_hy = roof_hy - 0.06
    for sx in (-1, 1):
        gx = sx * (roof_hx - 0.12)
        wall_p.add(
            [
                (gx - 0.12, -gable_hy, wall_top_z - 0.02),
                (gx - 0.12, gable_hy, wall_top_z - 0.02),
                (gx - 0.12, 0.0, ridge_z - 0.04),
                (gx + 0.12, -gable_hy, wall_top_z - 0.02),
                (gx + 0.12, gable_hy, wall_top_z - 0.02),
                (gx + 0.12, 0.0, ridge_z - 0.04),
            ],
            [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)],
            mat_wall,
        )

    _build_curved_tile_roof(
        roof_p,
        wood_p,
        z_eave_base=wall_top_z,
        ridge_z=ridge_z,
        eave_x=roof_hx + metrics["eaveOverhangXM"],
        eave_y=roof_hy + metrics["eaveOverhangYM"],
        wall_hx=roof_hx,
        wall_hy=roof_hy,
        style=roof_style,
        corner_lift=corner_lift,
        tile_pitch=tile_pitch,
        mat_tile=mat_tile,
        mat_tile_dark=mat_tile_dark,
        mat_cap=mat_stone,
        mat_wood=mat_wood,
        rng=local_rng,
    )

    # =========================================================================
    # 6. 经营标识（横匾、挑幌/酒旗）、檐下灯笼与墙脚陈设
    # =========================================================================
    signage_cfg = recipe.get("signageConfig") or {}

    # 6.1 门楣旧铜描金横匾（略微下倾 12°，45° 镜头一目了然）
    plaque_cfg = signage_cfg.get("plaque")
    if isinstance(plaque_cfg, dict) and plaque_cfg.get("partId"):
        s_idx = int(plaque_cfg.get("slotIndex", bays // 2))
        span_slots = int(plaque_cfg.get("spanSlots", 1))
        px = -hx + (s_idx + span_slots * 0.5) * bay_w
        py = y_front_outer - 0.12
        pz = z_g_top - beam_h * 0.85 - 0.14
        plaque_w = min(span_slots * bay_w * 0.62, 2.35)
        plaque_h = 0.62
        tilt = math.radians(-12.0)  # 绕 X 轴微下倾面向 -Y 镜头
        # 黑漆匾底
        detail_p.box((px, py, pz), (plaque_w, 0.08, plaque_h), mat_plaque, rot_euler=(tilt, 0.0, 0.0))
        # 旧铜四周边框
        detail_p.box((px, py - 0.02, pz + plaque_h * 0.5), (plaque_w + 0.10, 0.11, 0.065), mat_brass, rot_euler=(tilt, 0.0, 0.0))
        detail_p.box((px, py - 0.02, pz - plaque_h * 0.5), (plaque_w + 0.10, 0.11, 0.065), mat_brass, rot_euler=(tilt, 0.0, 0.0))
        for sx in (-1, 1):
            detail_p.box((px + sx * (plaque_w * 0.5 + 0.02), py - 0.02, pz), (0.065, 0.11, plaque_h + 0.06), mat_brass, rot_euler=(tilt, 0.0, 0.0))
        # 描金题字节奏块（缩远读形、绝不造乱码文本）
        n_glyphs = 4 if plaque_w > 1.7 else 3
        for gi in range(n_glyphs):
            gx = px + (gi - (n_glyphs - 1) * 0.5) * (plaque_w * 0.72 / n_glyphs)
            detail_p.box((gx, py - 0.05, pz + 0.02), (0.24, 0.025, 0.28), mat_gold, rot_euler=(tilt, 0.0, 0.0))

    # 6.2 临街挑杆布幌 / 葫芦药招 / 酒旗长幡（挂廊柱外侧，绝不挡门洞）
    banner_cfg = signage_cfg.get("banner")
    if isinstance(banner_cfg, dict) and banner_cfg.get("partId"):
        b_part = banner_cfg["partId"]
        col_idx = max(0, min(bays, int(banner_cfg.get("columnIndex", bays))))
        bx = col_xs[col_idx]
        side_sign = 1.0 if banner_cfg.get("side", "right") == "right" else -1.0
        by = y_front_outer + col_r * 0.5
        bz = z_g_top - 0.35 if stories == 1 else z_g_top + 0.55

        pole_len = 1.08 if b_part == "sign_banner_wine" else 0.88
        pole_tip = (bx + side_sign * pole_len * 0.65, by - pole_len * 0.76, bz + 0.36)
        wood_p.rod((bx, by, bz), pole_tip, 0.028, mat_wood, end=0.018, sides=6)

        cloth_mat = palette["banner_wine_cloth"] if b_part == "sign_banner_wine" else palette["banner_herb_cloth"]
        cloth_h = 1.48 if b_part == "sign_banner_wine" else 1.24
        cloth_w = 0.52 if b_part == "sign_banner_wine" else 0.44
        # 悬垂长布幌 + 上下木压杆 + 旧金边徽
        cloth_cx = 0.5 * (bx + pole_tip[0]) + side_sign * 0.16
        cloth_cy = 0.5 * (by + pole_tip[1]) - 0.14
        cloth_top_z = pole_tip[2] - 0.12
        detail_p.box((cloth_cx, cloth_cy, cloth_top_z - cloth_h * 0.5), (cloth_w, 0.032, cloth_h), cloth_mat, rot_euler=(0.0, 0.0, math.radians(-22.0 * side_sign)))
        wood_p.box((cloth_cx, cloth_cy, cloth_top_z), (cloth_w + 0.08, 0.05, 0.045), mat_accent, rot_euler=(0.0, 0.0, math.radians(-22.0 * side_sign)))
        wood_p.box((cloth_cx, cloth_cy, cloth_top_z - cloth_h), (cloth_w + 0.06, 0.045, 0.04), mat_accent, rot_euler=(0.0, 0.0, math.radians(-22.0 * side_sign)))
        # 药铺专属：杆梢垂挂车削木葫芦药招
        if b_part == "sign_banner_herb":
            wood_p.rod(pole_tip, (pole_tip[0], pole_tip[1], pole_tip[2] - 0.24), 0.010, mat_brass, sides=6)
            gourd_prof = [(0.0, 0.03), (0.06, 0.11), (0.14, 0.12), (0.21, 0.06), (0.28, 0.085), (0.34, 0.06), (0.39, 0.02)]
            _add_turned(detail_p, pole_tip[0], pole_tip[1], pole_tip[2] - 0.62, gourd_prof, mat_gold, sides=12)

    # 6.3 墙根酱釉陶瓮与旧木货箱（严格紧贴非门洞墙脚，绝不侵占道路）
    for placement in recipe.get("propPlacements") or []:
        p_id = placement.get("partId")
        s_idx = int(placement.get("slotIndex", 0))
        off_x = float(placement.get("offsetXM", 0.0))
        sc = float(placement.get("scale", 1.0))
        px = -hx + (s_idx + 0.5) * bay_w + off_x
        # 有前廊时紧贴主墙脚落在廊内，无前廊时紧贴前墙根落在台基边缘外侧微靠墙
        py = (y_front_wall - 0.26) if front_porch > 0.05 else (y_front_outer - plinth_outset - 0.18)
        pz = z_g_base if front_porch > 0.05 else 0.0

        if p_id == "prop_ceramic_jar":
            jar_h = 0.68 * sc
            jar_r = 0.21 * sc
            profile = [
                (0.0, 0.60), (0.06, 0.70), (0.34, 0.92), (0.66, 1.00),
                (0.82, 0.92), (0.92, 0.68), (0.97, 0.78), (1.0, 0.74),
            ]
            _add_turned(detail_p, px, py, pz, [(z * jar_h, r * jar_r) for z, r in profile], mat_ceramic_glaze, sides=14)
            # 木瓮盖与陶沿箍
            _add_turned(detail_p, px, py, pz + jar_h, [(0.0, 0.80 * jar_r), (0.03, 0.82 * jar_r), (0.07, 0.24 * jar_r)], mat_wood, sides=12)
        elif p_id == "prop_wood_crate":
            cw, cd, ch = 0.58 * sc, 0.40 * sc, 0.46 * sc
            wood_p.box((px, py, pz + ch * 0.5), (cw, cd, ch), mat_wood)
            # 货箱加固角条
            for sx in (-1, 1):
                wood_p.box((px + sx * (cw * 0.45), py - cd * 0.51, pz + ch * 0.5), (0.05, 0.03, ch), mat_accent)
            wood_p.box((px, py - cd * 0.51, pz + ch * 0.86), (cw, 0.03, 0.05), mat_accent)
            wood_p.box((px, py - cd * 0.51, pz + ch * 0.14), (cw, 0.03, 0.05), mat_accent)

    # 6.4 檐下旧绢灯笼网格 + 克制暖点光
    created_objs: list[Any] = []
    for l_idx, anchor in enumerate(meta["lanternAnchors"]):
        lx, ly, lz = anchor["_localPos"]
        l_part = anchor["partId"]
        is_red = l_part == "lantern_silk_red"
        lan_r = 0.20 if is_red else 0.165
        lan_h = 0.50 if is_red else 0.42
        lan_mat = palette["lantern_silk_red"] if is_red else palette["lantern_silk_warm"]

        # 吊绳 + 上下木帽 + 车削灯笼身 + 底部流苏
        wood_p.rod((lx, ly, z_g_top - 0.06), (lx, ly, lz + lan_h * 0.5), 0.014, mat_brass, sides=6)
        _add_turned(
            detail_p,
            lx,
            ly,
            lz - lan_h * 0.5,
            [
                (0.0, lan_r * 0.42),
                (0.06 * lan_h, lan_r * 0.62),
                (0.22 * lan_h, lan_r * 0.96),
                (0.50 * lan_h, lan_r * 1.04),
                (0.78 * lan_h, lan_r * 0.95),
                (0.94 * lan_h, lan_r * 0.62),
                (lan_h, lan_r * 0.42),
            ],
            lan_mat,
            sides=14,
        )
        # 上下黑漆木帽与底部暗红短流苏
        detail_p.box((lx, ly, lz + lan_h * 0.52), (lan_r * 0.95, lan_r * 0.95, 0.05), mat_plaque)
        detail_p.box((lx, ly, lz - lan_h * 0.52), (lan_r * 0.92, lan_r * 0.92, 0.05), mat_plaque)
        detail_p.rod((lx, ly, lz - lan_h * 0.55), (lx, ly, lz - lan_h * 0.55 - 0.16), 0.025, mat_accent, end=0.04, sides=6)

        # 真实局部 Cycles 点光（克制暖光，烘托门前踏步与廊柱）
        light_world = xf @ Vector((lx, ly - 0.08, lz - 0.08))
        ldata = bpy.data.lights.new(f"{instance_id}_LanternLight_{l_idx}", type="POINT")
        ldata.energy = 110.0 * float(anchor["intensity"])
        ldata.color = (1.0, 0.42, 0.14) if is_red else (1.0, 0.58, 0.22)
        ldata.shadow_soft_size = 0.28
        lobj = bpy.data.objects.new(f"{instance_id}_LanternLight_{l_idx}", ldata)
        lobj.location = light_world
        col.objects.link(lobj)
        created_objs.append(lobj)

    # Flush 五大部件合批网格并全部标记 pass_role = "structure"
    mesh_batches = [
        (stone_p, f"{instance_id}_PlinthStone", 0.010),
        (wall_p, f"{instance_id}_MasonryWalls", 0.008),
        (wood_p, f"{instance_id}_TimberFrame", 0.005),
        (roof_p, f"{instance_id}_CurvedRoof", 0.0),
        (detail_p, f"{instance_id}_DetailsSignage", 0.004),
    ]
    for batch, obj_name, bev in mesh_batches:
        if not batch.verts:
            continue
        ob = batch.flush(obj_name, col, bevel=bev)
        _tag_structure_role(ob)
        created_objs.append(ob)

    # 清理内部辅助字段 _localPos，保持对外返回 JSON 干净整洁
    for anchor in meta["lanternAnchors"]:
        anchor.pop("_localPos", None)

    meta["objects"] = created_objs
    return meta
