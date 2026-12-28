"""Legendary Online 主城模块化建筑核心装配引擎与配方校验器。

架构分层（严格遵守数据层与 Blender 3D 渲染层解耦原则）：
1. 纯 Python 数据、校验与依赖反查层（零 bpy 依赖，供无 Blender 单测、编辑器与 CI 直接导入）：
   - load_building_catalog()
   - load_building_recipe()
   - validate_building_recipe()
   - compute_building_metrics()
   - derive_building_metadata()
   - find_recipes_using_part()
   - derive_city_feature_metadata()
2. Blender Cycles 3D 装配与古风写实 PBR 材质层（延迟导入 bpy）：
   - build_city_material_palette()
   - assemble_building_from_recipe()
   - assemble_city_feature()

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
    "forge_open_hearth",
    "bank_barred_window",
    "bank_grand_gate",
)
ENTRANCE_SLOTS_DEFAULT = (
    "door_double",
    "shop_counter_open",
    "inn_grand_door",
    "bank_grand_gate",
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
        for sub_key in ("plaque", "banner", "verticalPlaque"):
            sub = signage_cfg.get(sub_key)
            if isinstance(sub, dict) and isinstance(sub.get("partId"), str) and sub["partId"].strip():
                used.add(sub["partId"].strip())
            elif isinstance(sub, list):
                for item in sub:
                    if isinstance(item, dict) and isinstance(item.get("partId"), str) and item["partId"].strip():
                        used.add(item["partId"].strip())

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
        for sub_key in ("plaque", "banner", "verticalPlaque"):
            sub = signage_cfg.get(sub_key)
            if isinstance(sub, dict) and sub.get("partId"):
                check_part_registered(sub["partId"], "signage", f"signageConfig.{sub_key}.partId")
            elif isinstance(sub, list):
                for v_idx, item in enumerate(sub):
                    if isinstance(item, dict) and item.get("partId"):
                        check_part_registered(
                            item["partId"],
                            "signage",
                            f"signageConfig.{sub_key}[{v_idx}].partId",
                        )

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
            errors.append(
                "groundFacadeSlots 必须至少包含 1 个入口槽位（door_double / shop_counter_open / inn_grand_door / bank_grand_gate）"
            )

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
# 1.5 纯 Python 主城地标/基础设施元数据推导（零 bpy 依赖，供单测与区域构建复用）
# ---------------------------------------------------------------------------
CITY_FEATURE_KINDS = (
    "city_gate_fortress",
    "archway_paifang",
    "market_stall",
    "courtyard_wall",
    "plaza_monument",
)
ALL_CITY_FEATURE_KINDS = CITY_FEATURE_KINDS + ("ancient_tree", "stone_well")
CITY_FEATURE_MAX_HEIGHT_M = 11.4


def _rect_poly_world(
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    origin: tuple[float, float, float],
    rot_deg: float,
) -> list[list[float]]:
    """将局部矩形 [x0, x1] × [y0, y1] 旋转并平移到世界米制 2D 多边形。"""
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [list(_local_to_world_2d(lx, ly, origin, rot_deg)) for lx, ly in corners]


def _make_eave_bounds_world(
    ex: float,
    ey: float,
    total_h: float,
    origin: tuple[float, float, float],
    rot_deg: float,
) -> dict[str, Any]:
    """按局部外轮廓半宽/半深与总高生成世界坐标包围盒。"""
    ox, oy, oz = origin
    corners_local = [(-ex, -ey), (ex, -ey), (ex, ey), (-ex, ey)]
    corners_world = [list(_local_to_world_2d(lx, ly, origin, rot_deg)) for lx, ly in corners_local]
    xs = [pt[0] for pt in corners_world]
    ys = [pt[1] for pt in corners_world]
    return {
        "minX": min(xs),
        "maxX": max(xs),
        "minY": min(ys),
        "maxY": max(ys),
        "minZ": round(oz, 4),
        "maxZ": round(oz + total_h, 4),
        "corners": corners_world,
    }


def _make_door_anchor(
    *,
    anchor_id: str,
    label: str,
    local_xy: tuple[float, float],
    outside_xy: tuple[float, float],
    clear_width_m: float,
    local_facing_deg: float,
    origin: tuple[float, float, float],
    rot_deg: float,
    z_offset: float = 0.0,
) -> dict[str, Any]:
    """构建标准门洞/通行锚点结构（与 assemble_building_from_recipe 完全同构）。"""
    wx, wy = _local_to_world_2d(local_xy[0], local_xy[1], origin, rot_deg)
    ox, oy = _local_to_world_2d(outside_xy[0], outside_xy[1], origin, rot_deg)
    return {
        "id": anchor_id,
        "label": label,
        "x": wx,
        "y": wy,
        "z": round(origin[2] + z_offset, 4),
        "outsideX": ox,
        "outsideY": oy,
        "frontPos": [ox, oy],
        "clearWidthM": round(clear_width_m, 4),
        "facingDeg": round((local_facing_deg + rot_deg) % 360.0, 2),
    }


def _make_lantern_anchor(
    *,
    anchor_id: str,
    local_pos: tuple[float, float, float],
    radius: float,
    intensity: float,
    origin: tuple[float, float, float],
    rot_deg: float,
    color_tone: str = "warm_amber",
    is_red: bool = False,
) -> dict[str, Any]:
    wx, wy = _local_to_world_2d(local_pos[0], local_pos[1], origin, rot_deg)
    return {
        "id": anchor_id,
        "x": wx,
        "y": wy,
        "z": round(origin[2] + local_pos[2], 4),
        "radius": round(radius, 4),
        "intensity": round(intensity, 4),
        "colorTone": color_tone,
        "_isRed": is_red,
        "_localPos": [round(local_pos[0], 4), round(local_pos[1], 4), round(local_pos[2], 4)],
    }


def _parse_city_feature_spec(feature_spec: dict[str, Any]) -> tuple[str, str, tuple[float, float, float], float, dict[str, Any]]:
    if not isinstance(feature_spec, dict):
        raise ValueError("feature_spec 必须为字典对象")
    kind = str(feature_spec.get("kind") or "").strip()
    if kind not in ALL_CITY_FEATURE_KINDS:
        raise ValueError(f"不支持的主城地标类型 kind={kind!r}（允许: {', '.join(ALL_CITY_FEATURE_KINDS)}）")
    instance_id = str(feature_spec.get("instanceId") or f"feat_{kind}").strip()
    pos_raw = feature_spec.get("pos") or [0.0, 0.0, 0.0]
    ox = float(pos_raw[0]) if len(pos_raw) >= 1 else 0.0
    oy = float(pos_raw[1]) if len(pos_raw) >= 2 else 0.0
    oz = float(pos_raw[2]) if len(pos_raw) >= 3 else 0.0
    rot_deg = float(feature_spec.get("rotDeg", 0.0))
    params = dict(feature_spec.get("params") or {})
    return instance_id, kind, (ox, oy, oz), rot_deg, params


def _derive_city_feature_internal(feature_spec: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """同时返回对外元数据字典与内部几何计算字典（供 3D 装配复用，确保 100% 数值一致）。"""
    from kit.suburb_kit import SUBURB_FEATURE_KINDS, derive_suburb_feature_metadata

    orig_kind = str(feature_spec.get("kind") or "").strip() if isinstance(feature_spec, dict) else ""
    raw_kind = orig_kind
    # 主城新原型复用同一套可验证的桥/亭几何：
    # 曲拱木顶廊桥对应 covered_bridge，六角湖心亭对应 roadside_pavilion。
    # 通过别名进入城郊模块，避免在主城脚本中复制一套不可维护的 Blender 硬编码。
    if raw_kind == "wooden_gallery_bridge":
        feature_spec = dict(feature_spec)
        feature_spec["kind"] = "covered_bridge"
        raw_kind = "covered_bridge"
    elif raw_kind == "lakeheart_pavilion":
        feature_spec = dict(feature_spec)
        feature_spec["kind"] = "roadside_pavilion"
        raw_kind = "roadside_pavilion"
    if raw_kind in SUBURB_FEATURE_KINDS:
        meta, ctx = derive_suburb_feature_metadata(feature_spec)
        if orig_kind and orig_kind != raw_kind:
            parts = list(meta.get("partsUsed") or [])
            alias_tag = f"feature:{orig_kind}"
            if alias_tag not in parts:
                parts.append(alias_tag)
            meta["partsUsed"] = sorted(set(parts))
        return meta, ctx

    iid, kind, origin, rot_deg, params = _parse_city_feature_spec(feature_spec)
    footprint_blocks: list[dict[str, Any]] = []
    door_anchors: list[dict[str, Any]] = []
    lantern_anchors: list[dict[str, Any]] = []
    parts_used: list[str] = [f"feature:{kind}"]
    geom_ctx: dict[str, Any] = {"origin": origin, "rotDeg": rot_deg}

    if kind == "city_gate_fortress":
        wall_len = float(params.get("wallLengthM", 18.0))
        wall_d = float(params.get("wallDepthM", 4.2))
        wall_h = float(params.get("wallHeightM", 4.8))
        gate_w = float(params.get("gateWidthM", 4.6))
        gate_h = float(params.get("gateHeightM", 3.6))
        with_lions = bool(params.get("withLions", True))
        with_notice = bool(params.get("withNoticeBoard", True))
        has_tower = bool(params.get("hasTower", True))
        with_buttresses = bool(params.get("withButtresses", False))
        with_lanterns = bool(params.get("withLanterns", True))
        lion_scale = max(0.65, min(1.65, float(params.get("lionScale", 1.0))))
        wall_mat_style = str(params.get("wallMaterialStyle", "auto")).strip().lower()

        if gate_w >= wall_len - 1.2:
            raise ValueError(f"city_gate_fortress 城门洞宽 gateWidthM={gate_w} 必须小于城墙总长 wallLengthM - 1.2")

        # 箭楼重檐或纯粹雄伟城垣垛口高度分配，严格锁定总高 <= 11.4m（落入 0~12m 契约）
        tower_plinth_h = 0.35
        tower_lower_h = 2.20
        tower_upper_h = 1.30
        tower_ridge_rise = 1.57
        tower_ridge_cap = 0.38
        if has_tower:
            raw_total = wall_h + tower_plinth_h + tower_lower_h + tower_upper_h + tower_ridge_rise + tower_ridge_cap
            if raw_total > CITY_FEATURE_MAX_HEIGHT_M:
                avail = max(2.2, CITY_FEATURE_MAX_HEIGHT_M - wall_h - tower_plinth_h - tower_ridge_cap)
                scale_t = avail / (tower_lower_h + tower_upper_h + tower_ridge_rise)
                tower_lower_h *= scale_t
                tower_upper_h *= scale_t
                tower_ridge_rise *= scale_t
            total_h = min(
                CITY_FEATURE_MAX_HEIGHT_M,
                wall_h + tower_plinth_h + tower_lower_h + tower_upper_h + tower_ridge_rise + tower_ridge_cap,
            )
        else:
            total_h = min(CITY_FEATURE_MAX_HEIGHT_M, wall_h + 1.08)

        half_len = wall_len * 0.5
        half_d = wall_d * 0.5
        half_gate = gate_w * 0.5
        buttress_out = 0.46 if with_buttresses else 0.0
        buttress_w = 2.55 if with_buttresses else 0.0

        # 左右独立城墙阻挡，中央 gateWidthM 全通道 100% 畅通
        footprint_blocks.append(
            {
                "id": f"{iid}:wall_left",
                "label": "古城东门左城墙",
                "layer": 0,
                "paddingMode": "raw",
                "points": _rect_poly_world(-half_len, -half_gate, -half_d, half_d, origin, rot_deg),
            }
        )
        footprint_blocks.append(
            {
                "id": f"{iid}:wall_right",
                "label": "古城东门右城墙",
                "layer": 0,
                "paddingMode": "raw",
                "points": _rect_poly_world(half_gate, half_len, -half_d, half_d, origin, rot_deg),
            }
        )
        if with_buttresses:
            parts_used.append("feature_prop:gate_buttress_piers")
            for side_x, tag, zh in ((-1, "buttress_left", "城门左突墩"), (1, "buttress_right", "城门右突墩")):
                bx0 = side_x * half_gate
                bx1 = side_x * min(half_len, half_gate + buttress_w)
                xa, xb = min(bx0, bx1), max(bx0, bx1)
                footprint_blocks.append(
                    {
                        "id": f"{iid}:{tag}",
                        "label": zh,
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(xa, xb, -half_d - buttress_out, -half_d, origin, rot_deg),
                    }
                )

        lion_cx = half_gate + (1.28 * lion_scale if with_buttresses else 1.05)
        lion_cy = -half_d - buttress_out - (0.98 * lion_scale if with_buttresses else 0.88)
        lion_hx = 0.45 * lion_scale
        lion_hy = 0.50 * lion_scale
        if with_lions:
            parts_used.append("feature_prop:stone_lion_pair")
            for side_x, tag, zh in ((-1, "lion_left", "城门左石狮座"), (1, "lion_right", "城门右石狮座")):
                lx = side_x * lion_cx
                footprint_blocks.append(
                    {
                        "id": f"{iid}:{tag}",
                        "label": zh,
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(lx - lion_hx, lx + lion_hx, lion_cy - lion_hy, lion_cy + lion_hy, origin, rot_deg),
                    }
                )
        if with_notice:
            parts_used.append("feature_prop:city_notice_board")

        if has_tower:
            parts_used.extend(["roof_xieshan_double_eave", "sign_plaque_horizontal"])
        if with_lanterns:
            parts_used.append("lantern_silk_red")

        # 门洞南外口与北内口双向穿行锚点
        door_anchors.append(
            _make_door_anchor(
                anchor_id=f"{iid}:gate_south",
                label="古城门南侧外口",
                local_xy=(0.0, -half_d),
                outside_xy=(0.0, -half_d - buttress_out - 1.45),
                clear_width_m=gate_w,
                local_facing_deg=-90.0,
                origin=origin,
                rot_deg=rot_deg,
            )
        )
        door_anchors.append(
            _make_door_anchor(
                anchor_id=f"{iid}:gate_north",
                label="古城门北侧内口",
                local_xy=(0.0, half_d),
                outside_xy=(0.0, half_d + 1.45),
                clear_width_m=gate_w,
                local_facing_deg=90.0,
                origin=origin,
                rot_deg=rot_deg,
            )
        )

        if with_lanterns:
            lan_z = min(wall_h - 0.55, gate_h + 0.12)
            for idx_l, side_x in enumerate((-1, 1)):
                lantern_anchors.append(
                    _make_lantern_anchor(
                        anchor_id=f"{iid}:lantern_{idx_l}",
                        local_pos=(side_x * (half_gate + 0.42), -half_d - buttress_out - 0.34, lan_z),
                        radius=6.2,
                        intensity=1.05,
                        origin=origin,
                        rot_deg=rot_deg,
                        color_tone="crimson_warm",
                        is_red=True,
                    )
                )

        eave_bounds = _make_eave_bounds_world(
            ex=half_len + 0.55,
            ey=half_d + buttress_out + (1.45 * lion_scale if with_lions else 1.05),
            total_h=total_h,
            origin=origin,
            rot_deg=rot_deg,
        )
        geom_ctx.update(
            {
                "wallLengthM": wall_len,
                "wallDepthM": wall_d,
                "wallHeightM": wall_h,
                "gateWidthM": gate_w,
                "gateHeightM": gate_h,
                "withLions": with_lions,
                "withNoticeBoard": with_notice,
                "hasTower": has_tower,
                "withButtresses": with_buttresses,
                "buttressOut": buttress_out,
                "buttressW": buttress_w,
                "withLanterns": with_lanterns,
                "lionScale": lion_scale,
                "wallMaterialStyle": wall_mat_style,
                "lionCx": lion_cx,
                "lionCy": lion_cy,
                "towerPlinthH": tower_plinth_h,
                "towerLowerH": tower_lower_h,
                "towerUpperH": tower_upper_h,
                "towerRidgeRise": tower_ridge_rise,
                "towerRidgeCap": tower_ridge_cap,
            }
        )

    elif kind == "archway_paifang":
        total_w = float(params.get("totalWidthM", 9.2))
        center_span = float(params.get("centerSpanM", 4.2))
        side_span = float(params.get("sideSpanM", 2.1))
        height_m = min(CITY_FEATURE_MAX_HEIGHT_M, float(params.get("heightM", 8.8)))

        inner_x = center_span * 0.5
        outer_x = max(inner_x + side_span, total_w * 0.5 - 0.40)
        col_xs = [-outer_x, -inner_x, inner_x, outer_x]
        pillar_half = 0.35

        # 仅 4 根柱脚小方块阻挡，中间 4.2m 主门与两侧偏门全畅通
        for p_idx, cx in enumerate(col_xs):
            footprint_blocks.append(
                {
                    "id": f"{iid}:pillar_{p_idx}",
                    "label": f"牌坊石柱础{p_idx + 1}",
                    "layer": 0,
                    "paddingMode": "raw",
                    "points": _rect_poly_world(
                        cx - pillar_half, cx + pillar_half, -pillar_half, pillar_half, origin, rot_deg
                    ),
                }
            )

        clear_center = max(1.4, center_span - pillar_half * 2.0)
        door_anchors.append(
            _make_door_anchor(
                anchor_id=f"{iid}:center_south",
                label="牌坊主门南侧",
                local_xy=(0.0, -0.35),
                outside_xy=(0.0, -1.65),
                clear_width_m=clear_center,
                local_facing_deg=-90.0,
                origin=origin,
                rot_deg=rot_deg,
            )
        )
        door_anchors.append(
            _make_door_anchor(
                anchor_id=f"{iid}:center_north",
                label="牌坊主门北侧",
                local_xy=(0.0, 0.35),
                outside_xy=(0.0, 1.65),
                clear_width_m=clear_center,
                local_facing_deg=90.0,
                origin=origin,
                rot_deg=rot_deg,
            )
        )

        lan_z = min(height_m - 3.6, 3.65)
        for idx_l, side_x in enumerate((-1, 1)):
            lantern_anchors.append(
                _make_lantern_anchor(
                    anchor_id=f"{iid}:lantern_{idx_l}",
                    local_pos=(side_x * (inner_x - 0.34), -0.36, lan_z),
                    radius=5.4,
                    intensity=0.95,
                    origin=origin,
                    rot_deg=rot_deg,
                    color_tone="crimson_warm",
                    is_red=True,
                )
            )

        parts_used.extend(["roof_xieshan_double_eave", "sign_plaque_horizontal", "lantern_silk_red"])
        total_h = height_m
        eave_bounds = _make_eave_bounds_world(
            ex=max(total_w * 0.5 + 0.65, outer_x + 1.15),
            ey=1.65,
            total_h=total_h,
            origin=origin,
            rot_deg=rot_deg,
        )
        geom_ctx.update(
            {
                "totalWidthM": total_w,
                "centerSpanM": center_span,
                "sideSpanM": side_span,
                "heightM": height_m,
                "innerX": inner_x,
                "outerX": outer_x,
                "colXs": col_xs,
            }
        )

    elif kind == "market_stall":
        width_m = float(params.get("widthM", 3.2))
        depth_m = float(params.get("depthM", 1.8))
        height_m = min(CITY_FEATURE_MAX_HEIGHT_M - 0.25, float(params.get("heightM", 2.7)))
        variant = str(params.get("variant", "goods")).strip().lower()
        if variant not in ("herbs", "cloth", "goods", "weapons"):
            variant = "goods"
        with_lantern = bool(params.get("withLantern", True))

        total_h = min(CITY_FEATURE_MAX_HEIGHT_M, height_m + 0.24)
        hw, hd = width_m * 0.5, depth_m * 0.5
        footprint_blocks.append(
            {
                "id": f"{iid}:stall",
                "label": f"市集摊位({variant})",
                "layer": 0,
                "paddingMode": "raw",
                "points": _rect_poly_world(-hw, hw, -hd, hd, origin, rot_deg),
            }
        )
        door_anchors.append(
            _make_door_anchor(
                anchor_id=f"{iid}:front",
                label="市集摊位前侧",
                local_xy=(0.0, -hd),
                outside_xy=(0.0, -hd - 0.95),
                clear_width_m=width_m,
                local_facing_deg=-90.0,
                origin=origin,
                rot_deg=rot_deg,
            )
        )
        if with_lantern:
            parts_used.append("lantern_silk_warm")
            lantern_anchors.append(
                _make_lantern_anchor(
                    anchor_id=f"{iid}:lantern_0",
                    local_pos=(hw - 0.14, -hd - 0.18, max(1.9, height_m - 0.50)),
                    radius=4.2,
                    intensity=0.78,
                    origin=origin,
                    rot_deg=rot_deg,
                    color_tone="warm_amber",
                    is_red=False,
                )
            )
        parts_used.append(f"market_variant:{variant}")
        eave_bounds = _make_eave_bounds_world(
            ex=hw + 0.28,
            ey=hd + 0.42,
            total_h=total_h,
            origin=origin,
            rot_deg=rot_deg,
        )
        geom_ctx.update(
            {
                "widthM": width_m,
                "depthM": depth_m,
                "heightM": height_m,
                "variant": variant,
                "withLantern": with_lantern,
            }
        )

    elif kind == "courtyard_wall":
        length_m = float(params.get("lengthM", 10.0))
        thick_m = float(params.get("thicknessM", 0.48))
        height_m = min(CITY_FEATURE_MAX_HEIGHT_M - 1.8, float(params.get("heightM", 2.85)))
        gate_w = float(params.get("gateWidthM", 0.0))
        wall_style = str(params.get("style", "brick")).strip().lower()
        if wall_style not in ("brick", "vermilion_mansion"):
            wall_style = "brick"
        gate_roof_style = str(params.get("gateRoofStyle", "yingshan")).strip().lower()
        if gate_roof_style not in ("yingshan", "mansion_grand"):
            gate_roof_style = "yingshan"
        with_lions = bool(params.get("withLions", False))
        with_end_piers = bool(params.get("withEndPiers", False))
        gate_offset = float(params.get("gateOffsetM", 0.0))

        hl = length_m * 0.5
        ht = thick_m * 0.5 + 0.06
        pier_w = 1.65 if with_end_piers else 0.0
        pier_d = 1.55 if with_end_piers else 0.0
        pier_hd = pier_d * 0.5

        if with_end_piers:
            parts_used.append("feature_prop:mansion_corner_piers")
        if wall_style == "vermilion_mansion":
            parts_used.append("wall_style:vermilion_mansion")

        if gate_w > 0.0:
            if gate_w >= length_m - 0.8:
                raise ValueError(f"courtyard_wall 院门宽 gateWidthM={gate_w} 必须小于墙长 lengthM - 0.8")
            hg = gate_w * 0.5
            max_off = max(0.0, hl - hg - (pier_w + 0.5 if with_end_piers else 0.4))
            gate_cx = max(-max_off, min(max_off, gate_offset))
            is_grand = gate_roof_style == "mansion_grand"
            total_h = min(CITY_FEATURE_MAX_HEIGHT_M, height_m + (2.35 if is_grand else 1.52))
            gate_proj_front = 0.52 if is_grand else 0.0

            left_x0 = -hl + (pier_w if with_end_piers else 0.0)
            right_x1 = hl - (pier_w if with_end_piers else 0.0)
            if gate_cx - hg > left_x0 + 0.08:
                footprint_blocks.append(
                    {
                        "id": f"{iid}:wall_left",
                        "label": "朱红院墙左段" if wall_style == "vermilion_mansion" else "青砖院墙左段",
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(left_x0, gate_cx - hg, -ht, ht, origin, rot_deg),
                    }
                )
            if right_x1 > gate_cx + hg + 0.08:
                footprint_blocks.append(
                    {
                        "id": f"{iid}:wall_right",
                        "label": "朱红院墙右段" if wall_style == "vermilion_mansion" else "青砖院墙右段",
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(gate_cx + hg, right_x1, -ht, ht, origin, rot_deg),
                    }
                )
            if with_end_piers:
                footprint_blocks.append(
                    {
                        "id": f"{iid}:pier_left",
                        "label": "院墙左石砌角台",
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(-hl, -hl + pier_w, -pier_hd, pier_hd, origin, rot_deg),
                    }
                )
                footprint_blocks.append(
                    {
                        "id": f"{iid}:pier_right",
                        "label": "院墙右石砌角台",
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(hl - pier_w, hl, -pier_hd, pier_hd, origin, rot_deg),
                    }
                )

            lion_cx_off = hg + 0.92
            lion_cy = -ht - gate_proj_front - 0.52
            if with_lions:
                parts_used.append("feature_prop:mansion_stone_lions")
                for side_x, tag, zh in ((-1, "lion_left", "宅门左石狮"), (1, "lion_right", "宅门右石狮")):
                    lx = gate_cx + side_x * lion_cx_off
                    footprint_blocks.append(
                        {
                            "id": f"{iid}:{tag}",
                            "label": zh,
                            "layer": 0,
                            "paddingMode": "raw",
                            "points": _rect_poly_world(lx - 0.36, lx + 0.36, lion_cy - 0.40, lion_cy + 0.40, origin, rot_deg),
                        }
                    )

            door_anchors.append(
                _make_door_anchor(
                    anchor_id=f"{iid}:gate_south",
                    label="宅门楼南外口" if is_grand else "院门南外口",
                    local_xy=(gate_cx, -ht - gate_proj_front),
                    outside_xy=(gate_cx, -ht - gate_proj_front - 1.35),
                    clear_width_m=gate_w,
                    local_facing_deg=-90.0,
                    origin=origin,
                    rot_deg=rot_deg,
                )
            )
            door_anchors.append(
                _make_door_anchor(
                    anchor_id=f"{iid}:gate_north",
                    label="宅门楼北内口" if is_grand else "院门北内口",
                    local_xy=(gate_cx, ht),
                    outside_xy=(gate_cx, ht + 1.15),
                    clear_width_m=gate_w,
                    local_facing_deg=90.0,
                    origin=origin,
                    rot_deg=rot_deg,
                )
            )

            if is_grand:
                for l_idx, side_x in enumerate((-1, 1)):
                    lantern_anchors.append(
                        _make_lantern_anchor(
                            anchor_id=f"{iid}:lantern_{l_idx}",
                            local_pos=(gate_cx + side_x * (hg + 0.14), -ht - gate_proj_front - 0.18, max(2.2, height_m - 0.12)),
                            radius=5.2,
                            intensity=0.92,
                            origin=origin,
                            rot_deg=rot_deg,
                            color_tone="crimson_warm",
                            is_red=True,
                        )
                    )
                parts_used.extend(["roof_xieshan_double_eave", "lantern_silk_red"])
            else:
                lantern_anchors.append(
                    _make_lantern_anchor(
                        anchor_id=f"{iid}:lantern_0",
                        local_pos=(gate_cx + hg + 0.22, -ht - 0.26, max(2.1, height_m - 0.24)),
                        radius=4.4,
                        intensity=0.80,
                        origin=origin,
                        rot_deg=rot_deg,
                        color_tone="warm_amber",
                        is_red=False,
                    )
                )
                parts_used.extend(["roof_yingshan_tiles", "lantern_silk_warm"])

            eave_bounds = _make_eave_bounds_world(
                ex=hl + 0.35,
                ey=max(ht + gate_proj_front + 0.85, pier_hd + 0.30, 1.12),
                total_h=total_h,
                origin=origin,
                rot_deg=rot_deg,
            )
        else:
            gate_cx = 0.0
            gate_proj_front = 0.0
            lion_cx_off = 0.0
            lion_cy = 0.0
            total_h = min(CITY_FEATURE_MAX_HEIGHT_M, height_m + (0.95 if with_end_piers else 0.34))
            if with_end_piers:
                footprint_blocks.append(
                    {
                        "id": f"{iid}:pier_left",
                        "label": "院墙左石砌角台",
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(-hl, -hl + pier_w, -pier_hd, pier_hd, origin, rot_deg),
                    }
                )
                if hl - pier_w > -hl + pier_w + 0.1:
                    footprint_blocks.append(
                        {
                            "id": f"{iid}:wall",
                            "label": "朱红黛瓦院墙" if wall_style == "vermilion_mansion" else "青砖黛瓦坊墙",
                            "layer": 0,
                            "paddingMode": "raw",
                            "points": _rect_poly_world(-hl + pier_w, hl - pier_w, -ht, ht, origin, rot_deg),
                        }
                    )
                footprint_blocks.append(
                    {
                        "id": f"{iid}:pier_right",
                        "label": "院墙右石砌角台",
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(hl - pier_w, hl, -pier_hd, pier_hd, origin, rot_deg),
                    }
                )
            else:
                footprint_blocks.append(
                    {
                        "id": f"{iid}:wall",
                        "label": "朱红黛瓦院墙" if wall_style == "vermilion_mansion" else "青砖黛瓦坊墙",
                        "layer": 0,
                        "paddingMode": "raw",
                        "points": _rect_poly_world(-hl, hl, -ht, ht, origin, rot_deg),
                    }
                )
            eave_bounds = _make_eave_bounds_world(
                ex=hl + 0.28,
                ey=max(ht + 0.32, pier_hd + 0.22),
                total_h=total_h,
                origin=origin,
                rot_deg=rot_deg,
            )
        geom_ctx.update(
            {
                "lengthM": length_m,
                "thicknessM": thick_m,
                "heightM": height_m,
                "gateWidthM": gate_w,
                "gateCx": gate_cx,
                "gateProjFront": gate_proj_front,
                "style": wall_style,
                "gateRoofStyle": gate_roof_style,
                "withLions": with_lions,
                "withEndPiers": with_end_piers,
                "pierW": pier_w,
                "pierD": pier_d,
                "lionCxOff": lion_cx_off,
                "lionCy": lion_cy,
            }
        )

    elif kind == "ancient_tree":
        height_m = min(CITY_FEATURE_MAX_HEIGHT_M, max(3.6, float(params.get("heightM", 7.2))))
        canopy_r = max(1.6, min(6.2, float(params.get("canopyRadiusM", 3.4))))
        trunk_r = max(0.24, min(0.75, float(params.get("trunkRadiusM", 0.42))))
        lean_deg = float(params.get("leanDeg", 0.0))
        lean_m = float(params.get("leanM", 0.75))
        tree_seed = int(params.get("seed", 42))

        total_h = height_m
        # 仅树干根盘落地阻挡，高悬枝叶不占地面通行
        tr_blk = max(0.36, trunk_r * 1.15)
        footprint_blocks.append(
            {
                "id": f"{iid}:trunk",
                "label": "古槐树干根基",
                "layer": 0,
                "paddingMode": "raw",
                "points": _rect_poly_world(-tr_blk, tr_blk, -tr_blk, tr_blk, origin, rot_deg),
            }
        )
        parts_used.append("foliage:ancient_sophora_canopy")
        eave_bounds = _make_eave_bounds_world(
            ex=canopy_r + abs(lean_m) + 0.35,
            ey=canopy_r + abs(lean_m) + 0.35,
            total_h=total_h,
            origin=origin,
            rot_deg=rot_deg,
        )
        geom_ctx.update(
            {
                "heightM": height_m,
                "canopyRadiusM": canopy_r,
                "trunkRadiusM": trunk_r,
                "leanDeg": lean_deg,
                "leanM": lean_m,
                "seed": tree_seed,
            }
        )

    elif kind == "stone_well":
        # 古镇核心市井古石井（八角青石井台 + 辘轳木架 + 小瓦井亭 + 井旁木桶）
        well_r = max(0.85, min(1.5, float(params.get("radiusM", 1.15))))
        with_roof = bool(params.get("withRoof", True))
        total_h = 3.15 if with_roof else 1.85
        footprint_blocks.append(
            {
                "id": f"{iid}:well_base",
                "label": "古石井井台",
                "layer": 0,
                "paddingMode": "raw",
                "points": _rect_poly_world(-well_r, well_r, -well_r, well_r, origin, rot_deg),
            }
        )
        parts_used.append("feature_prop:ancient_stone_well")
        eave_bounds = _make_eave_bounds_world(
            ex=well_r + (0.45 if with_roof else 0.15),
            ey=well_r + (0.45 if with_roof else 0.15),
            total_h=total_h,
            origin=origin,
            rot_deg=rot_deg,
        )
        geom_ctx.update(
            {
                "radiusM": well_r,
                "withRoof": with_roof,
            }
        )

    else:  # plaza_monument
        base_sz = float(params.get("baseSizeM", 4.0))
        style = str(params.get("style", "cauldron")).strip().lower()
        if style not in ("cauldron", "stele"):
            style = "cauldron"
        with_corners = bool(params.get("withCornerLanterns", True))
        total_h = 3.92 if style == "stele" else 3.85
        hb = base_sz * 0.5

        footprint_blocks.append(
            {
                "id": f"{iid}:pedestal",
                "label": "广场青石基台",
                "layer": 0,
                "paddingMode": "raw",
                "points": _rect_poly_world(-hb, hb, -hb, hb, origin, rot_deg),
            }
        )
        if with_corners:
            parts_used.append("feature_prop:stone_corner_lanterns")
            corner_off = max(0.6, hb - 0.34)
            for l_idx, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
                lantern_anchors.append(
                    _make_lantern_anchor(
                        anchor_id=f"{iid}:lantern_{l_idx}",
                        local_pos=(sx * corner_off, sy * corner_off, 1.82),
                        radius=4.6,
                        intensity=0.76,
                        origin=origin,
                        rot_deg=rot_deg,
                        color_tone="warm_amber",
                        is_red=False,
                    )
                )
        parts_used.append(f"monument_style:{style}")
        eave_bounds = _make_eave_bounds_world(
            ex=hb + 0.16,
            ey=hb + 0.16,
            total_h=total_h,
            origin=origin,
            rot_deg=rot_deg,
        )
        geom_ctx.update(
            {
                "baseSizeM": base_sz,
                "style": style,
                "withCornerLanterns": with_corners,
            }
        )

    meta = {
        "instanceId": iid,
        "kind": kind,
        "objects": [],
        "partsUsed": sorted(set(parts_used)),
        "totalHeightM": round(total_h, 4),
        "footprintBlocks": footprint_blocks,
        "doorAnchors": door_anchors,
        "lanternAnchors": lantern_anchors,
        "eaveBounds": eave_bounds,
    }
    return meta, geom_ctx


def derive_city_feature_metadata(feature_spec: dict[str, Any]) -> dict[str, Any]:
    """纯 Python 推导主城地标/基础设施的阻挡多边形、通行门洞、灯笼锚点与包围盒（零 bpy 依赖）。"""
    meta, _ = _derive_city_feature_internal(feature_spec)
    for lan in meta["lanternAnchors"]:
        lan.pop("_localPos", None)
        lan.pop("_isRed", None)
    return meta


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

    # 原型中的院墙是明快粉墙黛瓦。mossy_stone_wall 作为 PBR 底材在整城远景会
    # 被阴影压成青灰，因此对白墙预设的 wall 槽使用浅色程序材质做稳定色阶，
    # 仍保留细微噪声与粗糙度，避免成为无纹理的纯色方块。
    if "white_plaster_jianan:wall" in mats:
        mats["white_plaster_jianan:wall"] = _make_procedural_mat(
            "City_WhitePlaster_Jianan_Bright",
            (0.78, 0.72, 0.60),
            roughness=0.86,
            noise_scale=7.5,
            noise_contrast=0.12,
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
    _ensure_city_extra_materials(mats)
    return mats


def _ensure_city_extra_materials(mats: dict[str, Any]) -> dict[str, Any]:
    """补齐铁匠铺、钱庄、茶肆及主城地标所需的程序化细部材质（幂等，兼容任意外部材质盘）。"""
    extra_defs: list[tuple[str, str, tuple[float, float, float], dict[str, Any]]] = [
        ("plaque_bg", "City_Plaque_BlackLacquer", (0.045, 0.036, 0.030), {"roughness": 0.42}),
        ("brass_aged", "City_Brass_Aged", (0.46, 0.35, 0.16), {"roughness": 0.38, "metallic": 0.84}),
        ("gold_faded", "City_Gold_Faded", (0.64, 0.49, 0.22), {"roughness": 0.44, "metallic": 0.68}),
        (
            "paper_window_warm",
            "City_Window_WarmPaper",
            (0.46, 0.37, 0.24),
            {"roughness": 0.82, "emission_rgb": (0.95, 0.66, 0.32), "emission_strength": 0.42, "noise_scale": 9.0, "noise_contrast": 0.14},
        ),
        (
            "interior_dark",
            "City_Interior_Shadow",
            (0.06, 0.045, 0.035),
            {"roughness": 0.92, "emission_rgb": (0.55, 0.32, 0.14), "emission_strength": 0.14},
        ),
        ("banner_herb_cloth", "City_Banner_HerbCloth", (0.56, 0.47, 0.32), {"roughness": 0.86, "noise_scale": 12.0, "noise_contrast": 0.16}),
        ("banner_wine_cloth", "City_Banner_WineCloth", (0.42, 0.11, 0.075), {"roughness": 0.84, "noise_scale": 12.0, "noise_contrast": 0.16}),
        ("banner_forge_cloth", "City_Banner_ForgeCloth", (0.24, 0.11, 0.075), {"roughness": 0.86, "noise_scale": 12.0, "noise_contrast": 0.18}),
        ("banner_tea_cloth", "City_Banner_TeaCloth", (0.14, 0.28, 0.34), {"roughness": 0.86, "noise_scale": 12.0, "noise_contrast": 0.16}),
        ("ceramic_glaze", "City_Ceramic_DarkGlaze", (0.14, 0.082, 0.046), {"roughness": 0.28, "noise_scale": 5.0, "noise_contrast": 0.20}),
        ("ceramic_clay", "City_Ceramic_Clay", (0.28, 0.20, 0.13), {"roughness": 0.78, "noise_scale": 7.5, "noise_contrast": 0.18}),
        (
            "lantern_silk_warm",
            "City_Lantern_WarmSilk",
            (0.68, 0.34, 0.10),
            {"roughness": 0.58, "emission_rgb": (1.0, 0.56, 0.18), "emission_strength": 2.8, "noise_scale": 8.0, "noise_contrast": 0.12},
        ),
        (
            "lantern_silk_red",
            "City_Lantern_RedSilk",
            (0.56, 0.09, 0.04),
            {"roughness": 0.58, "emission_rgb": (1.0, 0.34, 0.09), "emission_strength": 3.1, "noise_scale": 8.0, "noise_contrast": 0.12},
        ),
        (
            "forge_ember_glow",
            "City_Forge_EmberGlow",
            (0.84, 0.22, 0.04),
            {"roughness": 0.84, "emission_rgb": (1.0, 0.34, 0.05), "emission_strength": 5.6, "noise_scale": 14.0, "noise_contrast": 0.32},
        ),
        ("iron_forged", "City_Iron_Forged", (0.11, 0.11, 0.12), {"roughness": 0.44, "metallic": 0.86, "noise_scale": 10.0, "noise_contrast": 0.20}),
        ("steel_blade", "City_Steel_Blade", (0.56, 0.58, 0.60), {"roughness": 0.28, "metallic": 0.92, "noise_scale": 12.0, "noise_contrast": 0.12}),
        ("charcoal_dark", "City_Charcoal_Dark", (0.045, 0.042, 0.040), {"roughness": 0.95, "noise_scale": 16.0, "noise_contrast": 0.28}),
        ("stall_canvas_warm", "City_Stall_CanvasWarm", (0.36, 0.29, 0.21), {"roughness": 0.92, "noise_scale": 16.0, "noise_contrast": 0.26}),
        ("stall_canvas_blue", "City_Stall_CanvasBlue", (0.10, 0.16, 0.22), {"roughness": 0.92, "noise_scale": 16.0, "noise_contrast": 0.26}),
        ("bronze_patina", "City_Bronze_Patina", (0.20, 0.26, 0.21), {"roughness": 0.42, "metallic": 0.76, "noise_scale": 8.0, "noise_contrast": 0.24}),
        ("stone_lion_carved", "City_Stone_LionCarved", (0.46, 0.48, 0.46), {"roughness": 0.72, "noise_scale": 7.0, "noise_contrast": 0.18}),
        ("notice_paper", "City_Notice_Paper", (0.72, 0.66, 0.52), {"roughness": 0.86, "noise_scale": 11.0, "noise_contrast": 0.14}),
        ("herb_green", "City_Herb_Green", (0.18, 0.30, 0.14), {"roughness": 0.84, "noise_scale": 14.0, "noise_contrast": 0.24}),
        ("cloth_crimson", "City_Cloth_Crimson", (0.46, 0.13, 0.10), {"roughness": 0.84, "noise_scale": 12.0, "noise_contrast": 0.16}),
        ("gate_arch_interior", "City_Gate_ArchInterior", (0.085, 0.085, 0.082), {"roughness": 0.90, "noise_scale": 5.5, "noise_contrast": 0.24}),
        ("ancient_leaf_dark", "City_AncientTree_LeafDark", (0.042, 0.072, 0.030), {"roughness": 0.62, "noise_scale": 9.0, "noise_contrast": 0.22}),
        ("ancient_leaf_mid", "City_AncientTree_LeafMid", (0.082, 0.125, 0.048), {"roughness": 0.56, "noise_scale": 9.0, "noise_contrast": 0.22}),
        ("ancient_leaf_olive", "City_AncientTree_LeafOlive", (0.148, 0.176, 0.068), {"roughness": 0.52, "noise_scale": 9.0, "noise_contrast": 0.20}),
    ]
    for key, mat_name, rgb, kwargs in extra_defs:
        if key not in mats:
            mats[key] = _make_procedural_mat(mat_name, rgb, **kwargs)
    if "city_wall_masonry" not in mats:
        mats["city_wall_masonry"] = _build_city_wall_masonry_material()
    if "vermilion_plaster_wall" not in mats:
        mats["vermilion_plaster_wall"] = _build_vermilion_plaster_material()
    if "ancient_bark" not in mats:
        mats["ancient_bark"] = _build_ancient_bark_material()
    return mats


def _build_city_wall_masonry_material(name: str = "City_Fortress_WallMasonry"):
    """古城巨石/大青砖收分城墙专属 PBR 材质（对标 A01-v1 温润沧桑大块规整城砖与墙根潮痕）。"""
    import bpy

    if name in bpy.data.materials:
        return bpy.data.materials[name]

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    links = nt.links

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (1150, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (840, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    geom.location = (-1350, 0)

    # 1) 轻微噪声扰动世界坐标，使大城砖缝略带百年手工凿砌与风化微歪
    warp = nt.nodes.new("ShaderNodeTexNoise")
    warp.location = (-1080, 260)
    warp.inputs["Scale"].default_value = 1.65
    warp.inputs["Detail"].default_value = 5.0
    links.new(geom.outputs["Position"], warp.inputs["Vector"])

    warp_mix = nt.nodes.new("ShaderNodeMix")
    warp_mix.data_type = "VECTOR"
    warp_mix.inputs["Factor"].default_value = 0.022
    warp_mix.location = (-860, 200)
    links.new(geom.outputs["Position"], warp_mix.inputs["A"])
    links.new(warp.outputs["Color"], warp_mix.inputs["B"])

    # 将 3D 世界坐标映射为沿墙面水平+竖直的砌砖坐标（X+Y 合成水平轴，Z 为竖直层高）
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    sep.location = (-660, 200)
    links.new(warp_mix.outputs["Result"], sep.inputs["Vector"])

    add_xy = nt.nodes.new("ShaderNodeMath")
    add_xy.operation = "ADD"
    add_xy.location = (-460, 280)
    links.new(sep.outputs["X"], add_xy.inputs[0])
    links.new(sep.outputs["Y"], add_xy.inputs[1])

    comb_brick = nt.nodes.new("ShaderNodeCombineXYZ")
    comb_brick.location = (-280, 240)
    links.new(add_xy.outputs["Value"], comb_brick.inputs["X"])
    links.new(sep.outputs["Z"], comb_brick.inputs["Y"])

    # 大块古城条砖（宽 ~0.70m × 高 ~0.28m，砖色冷暖深浅随机变化）
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.location = (-80, 260)
    brick.offset = 0.5
    brick.offset_frequency = 2
    brick.squash = 1.0
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Brick Width"].default_value = 0.70
    brick.inputs["Row Height"].default_value = 0.28
    brick.inputs["Mortar Size"].default_value = 0.020
    brick.inputs["Mortar Smooth"].default_value = 0.28
    brick.inputs["Bias"].default_value = -0.06
    brick.inputs["Color1"].default_value = (0.25, 0.245, 0.228, 1.0)
    brick.inputs["Color2"].default_value = (0.39, 0.375, 0.342, 1.0)
    brick.inputs["Mortar"].default_value = (0.095, 0.095, 0.088, 1.0)
    links.new(comb_brick.outputs["Vector"], brick.inputs["Vector"])

    # 2) 叠乘 Poly Haven CC0 石材微肌理与法线（无资产库时自动退化为程序化细腻石纹）
    col_sock = brick.outputs["Color"]
    normal_sock = None
    try:
        from kit.pbr_materials import _load_image, get_polyhaven_root, load_registry

        root = get_polyhaven_root()
        reg = load_registry()
        tex_entry = reg.get("textures", {}).get("stone_tiles_02") or reg.get("textures", {}).get("mossy_stone_wall")
        if tex_entry:
            maps = tex_entry["maps"]
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.location = (-860, -240)
            mp.inputs["Scale"].default_value = (0.48, 0.48, 0.48)
            links.new(geom.outputs["Position"], mp.inputs["Vector"])

            if "diffuse" in maps:
                td = nt.nodes.new("ShaderNodeTexImage")
                td.location = (-580, -140)
                td.image = _load_image(root / maps["diffuse"]["relativePath"], "sRGB")
                td.projection = "BOX"
                td.projection_blend = 0.25
                links.new(mp.outputs["Vector"], td.inputs["Vector"])

                hsv = nt.nodes.new("ShaderNodeHueSaturation")
                hsv.location = (-300, -140)
                hsv.inputs["Saturation"].default_value = 0.32
                hsv.inputs["Value"].default_value = 1.22
                links.new(td.outputs["Color"], hsv.inputs["Color"])

                mul_tex = nt.nodes.new("ShaderNodeMix")
                mul_tex.data_type = "RGBA"
                mul_tex.blend_type = "MULTIPLY"
                mul_tex.inputs["Factor"].default_value = 0.52
                mul_tex.location = (180, 180)
                links.new(col_sock, mul_tex.inputs["A"])
                links.new(hsv.outputs["Color"], mul_tex.inputs["B"])
                col_sock = mul_tex.outputs["Result"]

            if "normal" in maps:
                tn = nt.nodes.new("ShaderNodeTexImage")
                tn.location = (-580, -440)
                tn.image = _load_image(root / maps["normal"]["relativePath"], "Non-Color")
                tn.projection = "BOX"
                tn.projection_blend = 0.25
                links.new(mp.outputs["Vector"], tn.inputs["Vector"])

                nmap = nt.nodes.new("ShaderNodeNormalMap")
                nmap.location = (180, -400)
                nmap.inputs["Strength"].default_value = 0.82
                links.new(tn.outputs["Color"], nmap.inputs["Color"])
                normal_sock = nmap.outputs["Normal"]
    except Exception:
        pass

    # 3) 世界连续风化脏迹与雨水纵痕（打破大片城墙的均匀感）
    macro = nt.nodes.new("ShaderNodeTexNoise")
    macro.location = (160, 460)
    macro.inputs["Scale"].default_value = 0.24
    macro.inputs["Detail"].default_value = 7.0
    macro.inputs["Roughness"].default_value = 0.72
    links.new(geom.outputs["Position"], macro.inputs["Vector"])

    macro_ramp = nt.nodes.new("ShaderNodeValToRGB")
    macro_ramp.location = (360, 460)
    macro_ramp.color_ramp.elements[0].position = 0.30
    macro_ramp.color_ramp.elements[0].color = (0.68, 0.68, 0.64, 1.0)
    macro_ramp.color_ramp.elements[1].position = 0.74
    macro_ramp.color_ramp.elements[1].color = (1.10, 1.07, 1.02, 1.0)
    links.new(macro.outputs["Fac"], macro_ramp.inputs["Fac"])

    macro_mul = nt.nodes.new("ShaderNodeMix")
    macro_mul.data_type = "RGBA"
    macro_mul.blend_type = "MULTIPLY"
    macro_mul.inputs["Factor"].default_value = 0.65
    macro_mul.location = (440, 200)
    links.new(col_sock, macro_mul.inputs["A"])
    links.new(macro_ramp.outputs["Color"], macro_mul.inputs["B"])
    col_sock = macro_mul.outputs["Result"]

    # 4) 墙根 1.25m 潮气与微苔压暗
    sep_z = nt.nodes.new("ShaderNodeSeparateXYZ")
    sep_z.location = (220, 680)
    links.new(geom.outputs["Position"], sep_z.inputs["Vector"])

    damp_r = nt.nodes.new("ShaderNodeMapRange")
    damp_r.location = (420, 680)
    damp_r.inputs["From Min"].default_value = 0.0
    damp_r.inputs["From Max"].default_value = 1.25
    damp_r.inputs["To Min"].default_value = 0.52
    damp_r.inputs["To Max"].default_value = 0.0
    links.new(sep_z.outputs["Z"], damp_r.inputs["Value"])

    damp_mix = nt.nodes.new("ShaderNodeMix")
    damp_mix.data_type = "RGBA"
    damp_mix.blend_type = "MULTIPLY"
    damp_mix.location = (630, 220)
    damp_mix.inputs["B"].default_value = (0.34, 0.38, 0.30, 1.0)
    links.new(damp_r.outputs["Result"], damp_mix.inputs["Factor"])
    links.new(col_sock, damp_mix.inputs["A"])
    links.new(damp_mix.outputs["Result"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.86

    # 5) 砖缝凹槽 Bump + CC0 颗粒法线叠加
    bump = nt.nodes.new("ShaderNodeBump")
    bump.location = (540, -320)
    bump.inputs["Strength"].default_value = 0.58
    bump.inputs["Distance"].default_value = 0.035
    bump.invert = True
    links.new(brick.outputs["Fac"], bump.inputs["Height"])
    if normal_sock is not None:
        links.new(normal_sock, bump.inputs["Normal"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _build_vermilion_plaster_material(name: str = "City_Mansion_VermilionWall"):
    """朱红斑驳古宅院墙材质（暗朱砂灰泥 + 大片剥落暖灰底泥斑块 + 墙根潮痕，对标 A01-v1）。"""
    import bpy

    if name in bpy.data.materials:
        return bpy.data.materials[name]

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    links = nt.links

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (1050, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (740, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    geom.location = (-1250, 0)

    # 1) 剥落底泥斑块噪点（世界连续，低频斑块 + 中频边缘侵蚀）
    peel_macro = nt.nodes.new("ShaderNodeTexNoise")
    peel_macro.location = (-950, 320)
    peel_macro.inputs["Scale"].default_value = 0.62
    peel_macro.inputs["Detail"].default_value = 8.0
    peel_macro.inputs["Roughness"].default_value = 0.76
    links.new(geom.outputs["Position"], peel_macro.inputs["Vector"])

    peel_ramp = nt.nodes.new("ShaderNodeValToRGB")
    peel_ramp.location = (-680, 320)
    peel_ramp.color_ramp.elements[0].position = 0.54
    peel_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    peel_ramp.color_ramp.elements[1].position = 0.66
    peel_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    links.new(peel_macro.outputs["Fac"], peel_ramp.inputs["Fac"])

    # 2) 褪色暗朱砂面漆色域变化
    paint_var = nt.nodes.new("ShaderNodeTexNoise")
    paint_var.location = (-950, 40)
    paint_var.inputs["Scale"].default_value = 1.45
    paint_var.inputs["Detail"].default_value = 6.0
    links.new(geom.outputs["Position"], paint_var.inputs["Vector"])

    red_ramp = nt.nodes.new("ShaderNodeValToRGB")
    red_ramp.location = (-680, 40)
    red_ramp.color_ramp.elements[0].position = 0.25
    red_ramp.color_ramp.elements[0].color = (0.20, 0.068, 0.052, 1.0)
    red_ramp.color_ramp.elements[1].position = 0.78
    red_ramp.color_ramp.elements[1].color = (0.34, 0.118, 0.088, 1.0)
    links.new(paint_var.outputs["Fac"], red_ramp.inputs["Fac"])

    # 混合暗朱面漆与灰褐剥落底泥
    peel_mix = nt.nodes.new("ShaderNodeMix")
    peel_mix.data_type = "RGBA"
    peel_mix.location = (-340, 180)
    peel_mix.inputs["B"].default_value = (0.38, 0.34, 0.29, 1.0)
    links.new(peel_ramp.outputs["Color"], peel_mix.inputs["Factor"])
    links.new(red_ramp.outputs["Color"], peel_mix.inputs["A"])
    col_sock = peel_mix.outputs["Result"]

    # 3) 墙根 0.95m 潮气与水渍压暗
    sep_z = nt.nodes.new("ShaderNodeSeparateXYZ")
    sep_z.location = (-340, 440)
    links.new(geom.outputs["Position"], sep_z.inputs["Vector"])

    damp_r = nt.nodes.new("ShaderNodeMapRange")
    damp_r.location = (-120, 440)
    damp_r.inputs["From Min"].default_value = 0.0
    damp_r.inputs["From Max"].default_value = 1.05
    damp_r.inputs["To Min"].default_value = 0.62
    damp_r.inputs["To Max"].default_value = 0.0
    links.new(sep_z.outputs["Z"], damp_r.inputs["Value"])

    damp_mix = nt.nodes.new("ShaderNodeMix")
    damp_mix.data_type = "RGBA"
    damp_mix.blend_type = "MULTIPLY"
    damp_mix.location = (220, 220)
    damp_mix.inputs["B"].default_value = (0.34, 0.30, 0.26, 1.0)
    links.new(damp_r.outputs["Result"], damp_mix.inputs["Factor"])
    links.new(col_sock, damp_mix.inputs["A"])
    links.new(damp_mix.outputs["Result"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.87

    # 4) 灰泥微颗粒 + 剥落阶差凹凸法线
    grain = nt.nodes.new("ShaderNodeTexNoise")
    grain.location = (-340, -260)
    grain.inputs["Scale"].default_value = 16.0
    grain.inputs["Detail"].default_value = 8.0
    links.new(geom.outputs["Position"], grain.inputs["Vector"])

    bump_peel = nt.nodes.new("ShaderNodeBump")
    bump_peel.location = (180, -180)
    bump_peel.inputs["Strength"].default_value = 0.34
    bump_peel.inputs["Distance"].default_value = 0.02
    bump_peel.invert = True
    links.new(peel_ramp.outputs["Color"], bump_peel.inputs["Height"])

    bump_fine = nt.nodes.new("ShaderNodeBump")
    bump_fine.location = (440, -240)
    bump_fine.inputs["Strength"].default_value = 0.22
    bump_fine.inputs["Distance"].default_value = 0.01
    links.new(grain.outputs["Fac"], bump_fine.inputs["Height"])
    links.new(bump_peel.outputs["Normal"], bump_fine.inputs["Normal"])
    links.new(bump_fine.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _build_ancient_bark_material(name: str = "City_AncientTree_Bark"):
    """古槐苍劲树皮 PBR 材质：优先复用 Poly Haven CC0 bark_willow_02，缺失时回退程序化老树皮。"""
    try:
        from kit.pbr_materials import build_pbr_material, load_registry

        reg = load_registry()
        if "bark_willow_02" in reg.get("textures", {}):
            return build_pbr_material(
                name=name,
                texture_id="bark_willow_02",
                scale=1.15,
                sat=0.52,
                val=0.38,
                tint_rgb=(0.58, 0.50, 0.40),
                tint_strength=0.45,
                rough_bias=0.14,
                normal_strength=1.25,
                moss_strength=0.28,
                damp_height=1.1,
            )
    except Exception:
        pass
    return _make_procedural_mat(name, (0.14, 0.11, 0.08), roughness=0.88, noise_scale=11.0, noise_contrast=0.26)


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
            # 飞檐翼角起翘（加强古风举折翘尖剪影，打破 45° 斜视角下的直线方块感）
            tip = (sx * eave_x, sy * eave_y, roof_z(eave_y, sx * eave_x) + 0.085)
            curl_len = 0.46 if is_xieshan else 0.32
            curl_h = 0.42 if is_xieshan else 0.29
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
    _ensure_city_extra_materials(palette)
    seed = int((recipe.get("weathering") or {}).get("ageSeed", 101))
    local_rng = rng if rng is not None else random.Random(seed)
    created_objs: list[Any] = []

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
    mat_iron = palette["iron_forged"]
    mat_steel = palette["steel_blade"]
    mat_ember = palette["forge_ember_glow"]
    mat_charcoal = palette["charcoal_dark"]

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

        elif slot == "forge_open_hearth":
            # 铁匠铺敞口锻炉工坊：深木柱框 + 砖砌明火锻炉 + 炽红炭火自发光 + 打铁砧 + 兵器架剪影 + 炉火点光
            open_w = bay_w - 0.30
            open_h = min(ground_h - 0.34, 2.44)
            top_h = max(0.24, ground_h - open_h)
            # 深焦木过梁与两旁立柱框
            wood_p.box((sx_center, y_front_wall + 0.06, z_g_base + open_h + top_h * 0.5), (bay_w - 0.06, 0.22, top_h), mat_accent)
            for side_x in (-1, 1):
                wood_p.box(
                    (sx_center + side_x * (open_w * 0.5 + 0.05), y_front_wall + 0.06, z_g_base + open_h * 0.5),
                    (0.14, 0.22, open_h),
                    mat_accent,
                )
            # 砖砌明火锻炉台（退入工坊 0.92m）
            hearth_y = y_front_wall + 0.96
            hearth_w = min(open_w * 0.62, 1.42)
            wall_p.box((sx_center - 0.22, hearth_y, z_g_base + 0.44), (hearth_w, 0.86, 0.88), mat_wall)
            stone_p.box((sx_center - 0.22, hearth_y, z_g_base + 0.90), (hearth_w + 0.08, 0.92, 0.08), mat_stone)
            # 炉膛侧砖矮壁与上方锥形烟罩
            for sx_h in (-1, 1):
                wall_p.box((sx_center - 0.22 + sx_h * (hearth_w * 0.44), hearth_y + 0.08, z_g_base + 1.12), (0.16, 0.72, 0.42), mat_wall)
            wall_p.box((sx_center - 0.22, hearth_y + 0.36, z_g_base + 1.24), (hearth_w, 0.16, 0.66), mat_wall)
            # 烟罩梯形收口直通屋顶
            hood_bot = [
                (sx_center - 0.22 - hearth_w * 0.48, hearth_y - 0.32, z_g_base + 1.56),
                (sx_center - 0.22 + hearth_w * 0.48, hearth_y - 0.32, z_g_base + 1.56),
                (sx_center - 0.22 + hearth_w * 0.48, hearth_y + 0.42, z_g_base + 1.56),
                (sx_center - 0.22 - hearth_w * 0.48, hearth_y + 0.42, z_g_base + 1.56),
            ]
            hood_top = [
                (sx_center - 0.22 - 0.26, hearth_y - 0.04, z_g_top - 0.06),
                (sx_center - 0.22 + 0.26, hearth_y - 0.04, z_g_top - 0.06),
                (sx_center - 0.22 + 0.26, hearth_y + 0.40, z_g_top - 0.06),
                (sx_center - 0.22 - 0.26, hearth_y + 0.40, z_g_top - 0.06),
            ]
            wall_p.loft([hood_bot, hood_top], mat_wall, caps=True)
            # 炽红炭火自发光床 + 暗黑煤炭块
            detail_p.box((sx_center - 0.22, hearth_y - 0.04, z_g_base + 0.97), (hearth_w * 0.56, 0.46, 0.12), mat_ember)
            for cx_c, cy_c, cz_c in ((-0.38, -0.14, 0.05), (-0.08, -0.10, 0.08), (-0.24, 0.06, 0.06)):
                detail_p.box((sx_center + cx_c, hearth_y + cy_c, z_g_base + 0.99 + cz_c * 0.5), (0.16, 0.14, 0.09), mat_charcoal)
            # 工坊内打铁砧与木墩（位于锻炉侧旁）
            anv_x = sx_center + hearth_w * 0.52 + 0.12
            anv_y = y_front_wall + 0.56
            _add_turned(wood_p, anv_x, anv_y, z_g_base, [(0.0, 0.22), (0.50, 0.20)], mat_wood, sides=10)
            detail_p.box((anv_x, anv_y, z_g_base + 0.57), (0.34, 0.18, 0.14), mat_iron)
            detail_p.box((anv_x, anv_y, z_g_base + 0.67), (0.48, 0.20, 0.09), mat_iron)
            # 后墙暗影兵器架剪影
            rack_y = y_front_wall + 1.56
            wood_p.box((sx_center + 0.36, rack_y, z_g_base + 0.88), (0.86, 0.10, 1.35), mat_wood)
            for wi in (-0.26, 0.0, 0.26):
                detail_p.rod((sx_center + 0.36 + wi, rack_y - 0.06, z_g_base + 0.24), (sx_center + 0.36 + wi, rack_y - 0.06, z_g_base + 1.62), 0.018, mat_iron, sides=6)
                detail_p.box((sx_center + 0.36 + wi, rack_y - 0.06, z_g_base + 1.68), (0.045, 0.018, 0.24), mat_steel)
            # 局部橙红炉火点光（烘托锻炉敞口与前廊铁砧）
            fire_world = xf @ Vector((sx_center - 0.22, hearth_y - 0.22, z_g_base + 1.18))
            fdata = bpy.data.lights.new(f"{instance_id}_ForgeHearthLight_{idx}", type="POINT")
            fdata.energy = 145.0
            fdata.color = (1.0, 0.30, 0.06)
            fdata.shadow_soft_size = 0.34
            fobj = bpy.data.objects.new(f"{instance_id}_ForgeHearthLight_{idx}", fdata)
            fobj.location = fire_world
            col.objects.link(fobj)
            created_objs.append(fobj)

        elif slot == "bank_barred_window":
            # 钱庄厚青石窗台与坚固木铁格栅防盗高窗
            sill_h = 1.18
            win_h = min(ground_h - sill_h - 0.46, 1.05)
            win_w = bay_w - 0.56
            win_cz = z_g_base + sill_h + win_h * 0.5
            # 厚实下槛青砖墙 + 高规格青石勒脚 + 外挑厚青石窗台
            wall_p.box((sx_center, y_front_wall + wall_thick * 0.5, z_g_base + sill_h * 0.5), (bay_w - 0.04, wall_thick, sill_h), mat_wall)
            stone_p.box((sx_center, y_front_wall - 0.02, z_g_base + 0.42), (bay_w - 0.04, 0.12, 0.84), mat_stone)
            stone_p.box((sx_center, y_front_wall - 0.08, z_g_base + sill_h + 0.05), (win_w + 0.32, 0.34, 0.12), mat_stone)
            # 窗上厚青石过梁与上墙
            top_wall_h = max(0.26, ground_h - (sill_h + win_h))
            stone_p.box((sx_center, y_front_wall - 0.03, z_g_base + sill_h + win_h + 0.07), (win_w + 0.30, 0.30, 0.14), mat_stone)
            wall_p.box((sx_center, y_front_wall + wall_thick * 0.5, z_g_base + sill_h + win_h + top_wall_h * 0.5), (bay_w - 0.04, wall_thick, top_wall_h), mat_wall)
            # 两侧壁柱
            side_w = max(0.18, (bay_w - win_w) * 0.5)
            for sx_w in (-1, 1):
                wall_p.box((sx_center + sx_w * (win_w * 0.5 + side_w * 0.5), y_front_wall + wall_thick * 0.5, win_cz), (side_w, wall_thick, win_h), mat_wall)
            # 退凹深木窗框 + 粗铁条防盗格栅 + 内侧暖纸背
            recess_y = y_front_wall + 0.12
            wood_p.box((sx_center, recess_y - 0.05, z_g_base + sill_h + 0.07), (win_w, 0.16, 0.08), mat_wood)
            wood_p.box((sx_center, recess_y - 0.05, z_g_base + sill_h + win_h - 0.04), (win_w, 0.16, 0.08), mat_wood)
            for sx_w in (-1, 1):
                wood_p.box((sx_center + sx_w * (win_w * 0.5 - 0.04), recess_y - 0.05, win_cz), (0.09, 0.16, win_h), mat_wood)
            detail_p.box((sx_center, recess_y + 0.06, win_cz), (win_w - 0.14, 0.03, win_h - 0.12), mat_paper)
            # 6 根粗铁直栏 + 2 道横铁箍（钱庄金库安全辨识度！）
            n_bars = 6
            for ib in range(1, n_bars):
                bx = sx_center - win_w * 0.5 + ib * (win_w / n_bars)
                detail_p.rod((bx, recess_y - 0.02, z_g_base + sill_h + 0.08), (bx, recess_y - 0.02, z_g_base + sill_h + win_h - 0.06), 0.020, mat_iron, sides=6)
            for hz in (-0.22, 0.22):
                detail_p.box((sx_center, recess_y - 0.02, win_cz + hz * win_h), (win_w - 0.12, 0.036, 0.036), mat_iron)

        elif slot == "bank_grand_gate":
            # 钱庄双扇厚重朱漆铜钉大门 + 门枕石
            door_w = clear_door_w
            door_h = min(ground_h - 0.42, 2.42)
            side_w = max(0.18, (bay_w - door_w) * 0.5)
            top_h = max(0.26, ground_h - door_h)
            for side_x in (-1, 1):
                wall_p.box(
                    (sx_center + side_x * (door_w * 0.5 + side_w * 0.5), y_front_wall + wall_thick * 0.5, z_g_base + ground_h * 0.5),
                    (side_w, wall_thick, ground_h),
                    mat_wall,
                )
                stone_p.box(
                    (sx_center + side_x * (door_w * 0.5 + side_w * 0.5), y_front_wall - 0.02, z_g_base + 0.42),
                    (side_w, 0.12, 0.84),
                    mat_stone,
                )
            wall_p.box((sx_center, y_front_wall + wall_thick * 0.5, z_g_base + door_h + top_h * 0.5), (door_w, wall_thick, top_h), mat_wall)
            # 厚石门槛 + 雕石鼓形门枕石 + 门楣过梁与四枚鎏金门簪
            stone_p.box((sx_center, y_front_wall + 0.04, z_g_base + 0.08), (door_w + 0.20, 0.28, 0.16), mat_stone)
            wood_p.box((sx_center, y_front_wall + 0.03, z_g_base + door_h + 0.07), (door_w + 0.30, 0.28, 0.15), mat_accent)
            for side_x in (-1, 1):
                wood_p.box((sx_center + side_x * (door_w * 0.5 + 0.06), y_front_wall + 0.04, z_g_base + door_h * 0.5), (0.14, 0.28, door_h), mat_accent)
                # 门枕石（底座 + 圆鼓石）
                px_m = sx_center + side_x * (door_w * 0.5 + 0.02)
                stone_p.box((px_m, y_front_wall - 0.14, z_g_base + 0.22), (0.26, 0.48, 0.44), mat_stone)
                stone_p.box((px_m, y_front_wall - 0.22, z_g_base + 0.56), (0.20, 0.34, 0.28), mat_stone)
            for zm_i in (-0.34, -0.12, 0.12, 0.34):
                detail_p.box((sx_center + zm_i * door_w, y_front_wall - 0.11, z_g_base + door_h + 0.07), (0.11, 0.14, 0.11), mat_gold)
            # 双扇厚重朱漆大门 + 阵列旧铜门钉 + 兽首铜铺首衔环
            leaf_w = door_w * 0.485
            for side_x in (-1, 1):
                lx = sx_center + side_x * (door_w * 0.25)
                wood_p.box((lx, y_front_wall + 0.15, z_g_base + door_h * 0.5 + 0.05), (leaf_w, 0.10, door_h - 0.12), mat_accent)
                # 铜钉阵列（4行×4列）
                for r_i in range(4):
                    dz_s = z_g_base + 0.42 + r_i * ((door_h - 0.72) / 3.0)
                    for c_i in range(4):
                        dx_s = lx - leaf_w * 0.34 + c_i * (leaf_w * 0.68 / 3.0)
                        detail_p.box((dx_s, y_front_wall + 0.09, dz_s), (0.042, 0.032, 0.042), mat_brass)
                # 兽首铜铺首与大铜环
                ring_x = sx_center + side_x * 0.16
                detail_p.box((ring_x, y_front_wall + 0.08, z_g_base + 1.24), (0.12, 0.04, 0.12), mat_gold)
                detail_p.rod((ring_x, y_front_wall + 0.06, z_g_base + 1.18), (ring_x, y_front_wall + 0.06, z_g_base + 1.02), 0.026, mat_brass, sides=8)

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

    # 6.2 临街挑杆布幌 / 葫芦药招 / 酒旗长幡 / 铁匠兵器幌 / 茶肆青布幌（挂廊柱外侧，绝不挡门洞）
    banner_cfg = signage_cfg.get("banner")
    if isinstance(banner_cfg, dict) and banner_cfg.get("partId"):
        b_part = banner_cfg["partId"]
        col_idx = max(0, min(bays, int(banner_cfg.get("columnIndex", bays))))
        bx = col_xs[col_idx]
        side_sign = 1.0 if banner_cfg.get("side", "right") == "right" else -1.0
        by = y_front_outer + col_r * 0.5
        bz = z_g_top - 0.35 if stories == 1 else z_g_top + 0.55

        pole_len = 1.08 if b_part == "sign_banner_wine" else 0.94
        pole_tip = (bx + side_sign * pole_len * 0.65, by - pole_len * 0.76, bz + 0.36)
        wood_p.rod((bx, by, bz), pole_tip, 0.028, mat_wood, end=0.018, sides=6)

        if b_part == "sign_banner_wine":
            cloth_mat = palette["banner_wine_cloth"]
            cloth_h, cloth_w = 1.48, 0.52
        elif b_part == "sign_banner_forge":
            cloth_mat = palette["banner_forge_cloth"]
            cloth_h, cloth_w = 1.28, 0.46
        elif b_part == "sign_banner_tea":
            cloth_mat = palette["banner_tea_cloth"]
            cloth_h, cloth_w = 1.34, 0.46
        else:
            cloth_mat = palette["banner_herb_cloth"]
            cloth_h, cloth_w = 1.24, 0.44

        cloth_cx = 0.5 * (bx + pole_tip[0]) + side_sign * 0.16
        cloth_cy = 0.5 * (by + pole_tip[1]) - 0.14
        cloth_top_z = pole_tip[2] - 0.12
        b_rot = (0.0, 0.0, math.radians(-22.0 * side_sign))
        detail_p.box((cloth_cx, cloth_cy, cloth_top_z - cloth_h * 0.5), (cloth_w, 0.032, cloth_h), cloth_mat, rot_euler=b_rot)
        wood_p.box((cloth_cx, cloth_cy, cloth_top_z), (cloth_w + 0.08, 0.05, 0.045), mat_accent, rot_euler=b_rot)
        wood_p.box((cloth_cx, cloth_cy, cloth_top_z - cloth_h), (cloth_w + 0.06, 0.045, 0.04), mat_accent, rot_euler=b_rot)

        if b_part == "sign_banner_herb":
            wood_p.rod(pole_tip, (pole_tip[0], pole_tip[1], pole_tip[2] - 0.24), 0.010, mat_brass, sides=6)
            gourd_prof = [(0.0, 0.03), (0.06, 0.11), (0.14, 0.12), (0.21, 0.06), (0.28, 0.085), (0.34, 0.06), (0.39, 0.02)]
            _add_turned(detail_p, pole_tip[0], pole_tip[1], pole_tip[2] - 0.62, gourd_prof, mat_gold, sides=12)
        elif b_part == "sign_banner_forge":
            # 铁匠铺专属：暗铁压边 + 杆梢悬垂小大刀剪影
            detail_p.box((cloth_cx, cloth_cy - 0.02, cloth_top_z - cloth_h * 0.45), (cloth_w * 0.52, 0.025, cloth_h * 0.38), mat_iron, rot_euler=b_rot)
            detail_p.rod(pole_tip, (pole_tip[0], pole_tip[1], pole_tip[2] - 0.20), 0.012, mat_iron, sides=6)
            detail_p.box((pole_tip[0], pole_tip[1], pole_tip[2] - 0.46), (0.12, 0.028, 0.48), mat_steel, rot_euler=b_rot)
            detail_p.box((pole_tip[0], pole_tip[1], pole_tip[2] - 0.24), (0.18, 0.04, 0.05), mat_brass, rot_euler=b_rot)
        elif b_part == "sign_banner_tea":
            # 茶肆专属：青布幌心描金「茶」字印徽方块 + 铜环流苏
            detail_p.box((cloth_cx, cloth_cy - 0.02, cloth_top_z - cloth_h * 0.42), (cloth_w * 0.54, 0.024, 0.30), mat_gold, rot_euler=b_rot)
            detail_p.rod(pole_tip, (pole_tip[0], pole_tip[1], pole_tip[2] - 0.22), 0.012, mat_brass, sides=6)
            detail_p.box((pole_tip[0], pole_tip[1], pole_tip[2] - 0.28), (0.10, 0.10, 0.10), mat_brass)

    # 6.2.5 钱庄/老商号竖匾金边暗木牌（sign_plaque_vertical）
    vp_raw = signage_cfg.get("verticalPlaque")
    vp_list = vp_raw if isinstance(vp_raw, list) else ([vp_raw] if isinstance(vp_raw, dict) else [])
    for vp_cfg in vp_list:
        if not isinstance(vp_cfg, dict) or not vp_cfg.get("partId"):
            continue
        vp_col_idx = max(0, min(bays, int(vp_cfg.get("columnIndex", bays - 1))))
        vp_side = 1.0 if vp_cfg.get("side", "right") == "right" else -1.0
        vp_x = col_xs[vp_col_idx] + vp_side * (col_r + 0.08)
        vp_y = y_front_outer - 0.08
        vp_h = 1.62
        vp_w = 0.40
        vp_z = z_g_base + max(1.95, ground_h * 0.56)
        # 黑漆竖匾体 + 四周淡金雕边 + 4 块竖排描金大字节奏块
        detail_p.box((vp_x, vp_y, vp_z), (vp_w, 0.07, vp_h), mat_plaque)
        detail_p.box((vp_x, vp_y - 0.015, vp_z + vp_h * 0.5), (vp_w + 0.08, 0.095, 0.06), mat_gold)
        detail_p.box((vp_x, vp_y - 0.015, vp_z - vp_h * 0.5), (vp_w + 0.08, 0.095, 0.06), mat_gold)
        for sx_v in (-1, 1):
            detail_p.box((vp_x + sx_v * (vp_w * 0.5 + 0.02), vp_y - 0.015, vp_z), (0.055, 0.095, vp_h + 0.06), mat_gold)
        for gi in range(4):
            gz = vp_z + (1.5 - gi) * (vp_h * 0.72 / 4.0)
            detail_p.box((vp_x, vp_y - 0.042, gz), (0.20, 0.024, 0.22), mat_gold)

    # 6.3 墙根酱釉陶瓮、旧木货箱、兵器架与铁砧炭筐（严格紧贴非门洞墙脚，绝不侵占道路）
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
        elif p_id == "prop_weapon_rack":
            # 门侧兵器架（贴墙放置不挡门洞）：双侧木立柱 + 上下横木 + 4 柄直立刀枪剑戟
            rw, rd, rh = 0.94 * sc, 0.30 * sc, 1.32 * sc
            for sx_r in (-1, 1):
                rx = px + sx_r * (rw * 0.45)
                wood_p.box((rx, py, pz + 0.05), (0.09 * sc, rd, 0.10 * sc), mat_accent)
                wood_p.box((rx, py, pz + rh * 0.5), (0.07 * sc, 0.07 * sc, rh), mat_wood)
            wood_p.box((px, py, pz + rh * 0.24), (rw, 0.07 * sc, 0.07 * sc), mat_accent)
            wood_p.box((px, py, pz + rh * 0.78), (rw, 0.07 * sc, 0.08 * sc), mat_accent)
            for wi in range(4):
                wx = px - rw * 0.33 + wi * (rw * 0.66 / 3.0)
                detail_p.rod((wx, py - 0.02, pz + 0.12), (wx, py - 0.02, pz + rh * 1.06), 0.016 * sc, mat_wood, sides=6)
                detail_p.box((wx, py - 0.02, pz + rh * 1.18), (0.052 * sc, 0.018 * sc, 0.28 * sc), mat_steel)
                detail_p.box((wx, py - 0.02, pz + rh * 0.98), (0.10 * sc, 0.03 * sc, 0.03 * sc), mat_brass)
        elif p_id == "prop_anvil_bellows":
            # 铁砧木墩 + 风箱 + 炭筐组合（贴前廊工坊侧边放置）
            # 1) 铁砧木墩
            ax = px - 0.22 * sc
            _add_turned(wood_p, ax, py, pz, [(0.0, 0.20 * sc), (0.48 * sc, 0.18 * sc)], mat_wood, sides=10)
            detail_p.box((ax, py, pz + 0.54 * sc), (0.32 * sc, 0.16 * sc, 0.12 * sc), mat_iron)
            detail_p.box((ax, py, pz + 0.64 * sc), (0.48 * sc, 0.18 * sc, 0.09 * sc), mat_iron)
            # 2) 木箱风箱 + 炭筐
            bx_c = px + 0.28 * sc
            wood_p.box((bx_c, py + 0.04, pz + 0.24 * sc), (0.38 * sc, 0.30 * sc, 0.44 * sc), mat_accent)
            detail_p.rod((bx_c - 0.16 * sc, py - 0.12, pz + 0.24 * sc), (bx_c - 0.16 * sc, py - 0.26, pz + 0.24 * sc), 0.018 * sc, mat_iron, sides=6)
            _add_turned(
                detail_p,
                bx_c,
                py - 0.16 * sc,
                pz,
                [(0.0, 0.16 * sc), (0.18 * sc, 0.22 * sc), (0.34 * sc, 0.24 * sc)],
                mat_ceramic_clay,
                sides=10,
            )
            _add_turned(
                detail_p,
                bx_c,
                py - 0.16 * sc,
                pz + 0.26 * sc,
                [(0.0, 0.21 * sc), (0.10 * sc, 0.16 * sc), (0.16 * sc, 0.06 * sc)],
                mat_charcoal,
                sides=8,
            )

    # 6.4 檐下旧绢灯笼网格 + 克制暖点光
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


# ---------------------------------------------------------------------------
# 5. 主城通用地标/基础设施 3D 装配器 assemble_city_feature
# ---------------------------------------------------------------------------
def _resolve_feature_materials(mats: dict[str, Any] | None) -> dict[str, Any]:
    """解析主城地标材质盘：优先复用传入材质盘并补齐缺省预设与细部材质。"""
    if mats is None:
        palette = build_city_material_palette()
    else:
        palette = dict(mats)
        _ensure_city_extra_materials(palette)

    def pick(*keys: str, fallback_rgb: tuple[float, float, float] = (0.35, 0.35, 0.34), roughness: float = 0.78) -> Any:
        for k in keys:
            if k in palette and palette[k] is not None:
                return palette[k]
        return _make_procedural_mat(f"CityFeat_Fallback_{keys[0]}", fallback_rgb, roughness=roughness)

    return {
        "wall": pick("bank_noble_stone:wall", "jiangnan_grey_brick:wall", "brick_wall", "wall", fallback_rgb=(0.30, 0.31, 0.32)),
        "wall_dark": pick("forge_soot_brick:wall", "inn_dark_lacquer:wall", "brick_wall", fallback_rgb=(0.24, 0.25, 0.26)),
        "fortress_wall": palette["city_wall_masonry"],
        "vermilion_wall": palette["vermilion_plaster_wall"],
        "gate_interior": palette["gate_arch_interior"],
        "plinth": pick("bank_noble_stone:plinth", "jiangnan_grey_brick:plinth", "stone_base", "stone", fallback_rgb=(0.38, 0.40, 0.40)),
        "stone": pick("bank_noble_stone:stoneTrim", "jiangnan_grey_brick:stoneTrim", "stone_cap", "curb_stone", fallback_rgb=(0.44, 0.45, 0.43)),
        "wood": pick("old_timber_shop:wood", "jiangnan_grey_brick:wood", "old_wood", "wood", fallback_rgb=(0.24, 0.15, 0.09)),
        "accent": pick("inn_dark_lacquer:woodAccent", "bank_noble_stone:woodAccent", "red_wood", "dark_wood", fallback_rgb=(0.36, 0.10, 0.07)),
        "tile": pick("inn_dark_lacquer:roofTile", "jiangnan_grey_brick:roofTile", "roof_tile", "tile", fallback_rgb=(0.16, 0.19, 0.22)),
        "tile_dark": pick("inn_dark_lacquer:roofTileDark", "jiangnan_grey_brick:roofTileDark", "roof_tile_dark", fallback_rgb=(0.11, 0.13, 0.16)),
        "plaque": palette["plaque_bg"],
        "brass": palette["brass_aged"],
        "gold": palette["gold_faded"],
        "paper": palette["paper_window_warm"],
        "iron": palette["iron_forged"],
        "steel": palette["steel_blade"],
        "ember": palette["forge_ember_glow"],
        "ceramic_glaze": palette["ceramic_glaze"],
        "ceramic_clay": palette["ceramic_clay"],
        "lantern_warm": palette["lantern_silk_warm"],
        "lantern_red": palette["lantern_silk_red"],
        "canvas_warm": palette["stall_canvas_warm"],
        "canvas_blue": palette["stall_canvas_blue"],
        "bronze": palette["bronze_patina"],
        "lion_stone": palette["stone_lion_carved"],
        "notice_paper": palette["notice_paper"],
        "herb_green": palette["herb_green"],
        "cloth_crimson": palette["cloth_crimson"],
        "banner_tea": palette["banner_tea_cloth"],
        "ancient_bark": palette["ancient_bark"],
        "ancient_leaf_dark": palette["ancient_leaf_dark"],
        "ancient_leaf_mid": palette["ancient_leaf_mid"],
        "ancient_leaf_olive": palette["ancient_leaf_olive"],
    }


def _add_carved_stone_lion(
    stone_p: Any,
    lx: float,
    ly: float,
    side_x: int,
    scale: float,
    fm: dict[str, Any],
    *,
    col: Any = None,
    xf: Any = None,
    created_objs: list[Any] | None = None,
) -> None:
    """可复用威严须弥座蹲踞青石狮（优先实例化本机已归档的混元 3D 青石狮精模，缺失时无缝回退程序雕塑）。"""
    s = float(scale)
    # 三级带线脚须弥青石狮座（底座 + 束腰 + 莲瓣台面）
    stone_p.box((lx, ly, 0.18 * s), (0.96 * s, 1.06 * s, 0.36 * s), fm["plinth"])
    stone_p.box((lx, ly, 0.42 * s), (0.84 * s, 0.94 * s, 0.14 * s), fm["stone"])
    stone_p.box((lx, ly, 0.62 * s), (0.74 * s, 0.84 * s, 0.28 * s), fm["plinth"])
    stone_p.box((lx, ly, 0.80 * s), (0.86 * s, 0.96 * s, 0.11 * s), fm["stone"])

    zb = 0.855 * s
    if col is not None and xf is not None:
        try:
            import bpy
            from mathutils import Vector
            from kit.asset_loader import get_or_create_asset_library

            lib = get_or_create_asset_library(bpy.context.scene)
            hy_key = lib.load_hunyuan_glb(
                "prop-stone-lion-v1",
                alias="hy_stone_lion",
                target_height=1.22,
                decimate_ratio=0.04,
                hue=0.50,
                sat=0.55,
                val=0.72,
            )
            if hy_key:
                world_pos = xf @ Vector((lx, ly, zb - 0.03 * s))
                rot_z = xf.to_euler("XYZ").z + math.radians(-12.0 * side_x)
                spawned = lib.spawn(
                    hy_key,
                    col,
                    (world_pos.x, world_pos.y, world_pos.z),
                    rot_z=rot_z,
                    scale=s,
                )
                for ob in spawned:
                    _tag_structure_role(ob)
                    if created_objs is not None:
                        created_objs.append(ob)
                return
        except Exception:
            pass

    # 回退程序化蹲踞石狮主体（无本地混元原包时保底）
    # 后臀与蜷腿
    stone_p.box((lx, ly + 0.16 * s, zb + 0.24 * s), (0.48 * s, 0.46 * s, 0.46 * s), fm["lion_stone"])
    for sx_h in (-1, 1):
        stone_p.box((lx + sx_h * 0.22 * s, ly + 0.14 * s, zb + 0.16 * s), (0.14 * s, 0.38 * s, 0.30 * s), fm["stone"])
    # 昂胸与肩胛
    stone_p.box((lx, ly - 0.06 * s, zb + 0.48 * s), (0.52 * s, 0.44 * s, 0.54 * s), fm["lion_stone"])
    # 狮首、阔吻与双耳
    stone_p.box((lx, ly - 0.16 * s, zb + 0.84 * s), (0.40 * s, 0.40 * s, 0.36 * s), fm["lion_stone"])
    stone_p.box((lx, ly - 0.30 * s, zb + 0.78 * s), (0.28 * s, 0.16 * s, 0.18 * s), fm["stone"])
    # 卷曲厚重鬃毛（包裹颈背与耳侧）
    stone_p.box((lx, ly - 0.02 * s, zb + 0.82 * s), (0.52 * s, 0.30 * s, 0.46 * s), fm["stone"])
    stone_p.box((lx, ly - 0.08 * s, zb + 1.04 * s), (0.38 * s, 0.28 * s, 0.14 * s), fm["stone"])
    # 挺立双前爪
    for px_l in (-0.16 * s, 0.16 * s):
        stone_p.box((lx + px_l, ly - 0.26 * s, zb + 0.26 * s), (0.14 * s, 0.18 * s, 0.50 * s), fm["lion_stone"])
        stone_p.box((lx + px_l, ly - 0.31 * s, zb + 0.06 * s), (0.15 * s, 0.14 * s, 0.12 * s), fm["stone"])
    # 脚踏绣球
    _add_turned(
        stone_p,
        lx - side_x * 0.14 * s,
        ly - 0.30 * s,
        zb + 0.02 * s,
        [(0.0, 0.04 * s), (0.07 * s, 0.12 * s), (0.14 * s, 0.13 * s), (0.20 * s, 0.09 * s), (0.23 * s, 0.02 * s)],
        fm["stone"],
        sides=10,
    )


def _add_hanging_lantern_with_light(
    col: Any,
    wood_p: Any,
    detail_p: Any,
    xf: Any,
    *,
    instance_id: str,
    l_idx: int,
    lx: float,
    ly: float,
    lz: float,
    hang_top_z: float,
    is_red: bool,
    intensity: float,
    fm: dict[str, Any],
    created_objs: list[Any],
) -> None:
    import bpy
    from mathutils import Vector

    lan_r = 0.21 if is_red else 0.16
    lan_h = 0.52 if is_red else 0.40
    lan_mat = fm["lantern_red"] if is_red else fm["lantern_warm"]
    if hang_top_z > lz + lan_h * 0.5 + 0.04:
        wood_p.rod((lx, ly, hang_top_z), (lx, ly, lz + lan_h * 0.5), 0.015, fm["brass"], sides=6)

    spawned_hunyuan = False
    if is_red:
        try:
            from kit.asset_loader import get_or_create_asset_library

            lib = get_or_create_asset_library(bpy.context.scene)
            hy_key = lib.load_hunyuan_glb(
                "prop-silk-lantern-v1",
                alias="hy_silk_lantern",
                target_height=lan_h * 1.35,
                decimate_ratio=0.03,
                hue=0.50,
                sat=0.92,
                val=0.88,
            )
            if hy_key:
                world_pos = xf @ Vector((lx, ly, lz - lan_h * 0.68))
                spawned = lib.spawn(
                    hy_key,
                    col,
                    (world_pos.x, world_pos.y, world_pos.z),
                    rot_z=xf.to_euler("XYZ").z,
                    scale=1.0,
                )
                for ob in spawned:
                    _tag_structure_role(ob)
                    created_objs.append(ob)
                spawned_hunyuan = True
        except Exception:
            spawned_hunyuan = False

    if not spawned_hunyuan:
        _add_turned(
            detail_p,
            lx,
            ly,
            lz - lan_h * 0.5,
            [
                (0.0, lan_r * 0.42),
                (0.08 * lan_h, lan_r * 0.68),
                (0.25 * lan_h, lan_r * 0.98),
                (0.50 * lan_h, lan_r * 1.05),
                (0.75 * lan_h, lan_r * 0.96),
                (0.92 * lan_h, lan_r * 0.66),
                (lan_h, lan_r * 0.42),
            ],
            lan_mat,
            sides=12,
        )
        detail_p.box((lx, ly, lz + lan_h * 0.52), (lan_r * 0.94, lan_r * 0.94, 0.05), fm["plaque"])
        detail_p.box((lx, ly, lz - lan_h * 0.52), (lan_r * 0.90, lan_r * 0.90, 0.05), fm["plaque"])
        detail_p.rod((lx, ly, lz - lan_h * 0.55), (lx, ly, lz - lan_h * 0.55 - 0.16), 0.024, fm["accent"], end=0.04, sides=6)

    light_world = xf @ Vector((lx, ly - 0.08, lz - 0.06))
    ldata = bpy.data.lights.new(f"{instance_id}_FeatLight_{l_idx}", type="POINT")
    ldata.energy = 115.0 * float(intensity)
    ldata.color = (1.0, 0.40, 0.14) if is_red else (1.0, 0.58, 0.22)
    ldata.shadow_soft_size = 0.30
    lobj = bpy.data.objects.new(f"{instance_id}_FeatLight_{l_idx}", ldata)
    lobj.location = light_world
    col.objects.link(lobj)
    created_objs.append(lobj)


def assemble_city_feature(
    col: Any,
    feature_spec: dict[str, Any],
    mats: dict[str, Any] | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    """按规格字典装配主城与城郊高质感地标/基础设施并返回与建筑同构的元数据字典。"""
    from kit.suburb_kit import SUBURB_FEATURE_KINDS, assemble_suburb_feature

    orig_kind = str(feature_spec.get("kind") or "").strip() if isinstance(feature_spec, dict) else ""
    raw_kind = orig_kind
    if raw_kind == "wooden_gallery_bridge":
        feature_spec = dict(feature_spec)
        feature_spec["kind"] = "covered_bridge"
        raw_kind = "covered_bridge"
    elif raw_kind == "lakeheart_pavilion":
        feature_spec = dict(feature_spec)
        feature_spec["kind"] = "roadside_pavilion"
        raw_kind = "roadside_pavilion"
    if raw_kind in SUBURB_FEATURE_KINDS:
        local_rng = rng if rng is not None else random.Random(hash((feature_spec.get("instanceId"), raw_kind)) & 0xFFFFFFFF)
        assembled = assemble_suburb_feature(col, feature_spec, mats=mats or {}, rng=local_rng)
        if orig_kind and orig_kind != raw_kind:
            parts = list(assembled.get("partsUsed") or [])
            alias_tag = f"feature:{orig_kind}"
            if alias_tag not in parts:
                parts.append(alias_tag)
            assembled["partsUsed"] = sorted(set(parts))
        return assembled

    import bpy
    from mathutils import Matrix, Vector
    from kit.arch_modules import Parts

    meta, ctx = _derive_city_feature_internal(feature_spec)
    iid = meta["instanceId"]
    kind = meta["kind"]
    origin = ctx["origin"]
    rot_deg = ctx["rotDeg"]

    fm = _resolve_feature_materials(mats)
    local_rng = rng if rng is not None else random.Random(hash((iid, kind)) & 0xFFFFFFFF)
    xf = Matrix.Translation(origin) @ Matrix.Rotation(math.radians(rot_deg), 4, "Z")

    stone_p = Parts(xf)
    wall_p = Parts(xf)
    wood_p = Parts(xf)
    roof_p = Parts(xf)
    detail_p = Parts(xf)
    created_objs: list[Any] = []

    if kind == "city_gate_fortress":
        wall_len = ctx["wallLengthM"]
        wall_d = ctx["wallDepthM"]
        wall_h = ctx["wallHeightM"]
        gate_w = ctx["gateWidthM"]
        gate_h = ctx["gateHeightM"]
        with_lions = ctx["withLions"]
        with_notice = ctx["withNoticeBoard"]
        has_tower = ctx["hasTower"]
        with_buttresses = ctx["withButtresses"]
        buttress_out = ctx["buttressOut"]
        buttress_w = ctx["buttressW"]
        lion_scale = ctx["lionScale"]
        wall_mat_style = ctx["wallMaterialStyle"]

        use_fortress_mat = (
            wall_mat_style == "fortress_block"
            or (wall_mat_style == "auto" and (wall_len >= 22.0 or wall_h >= 5.5))
        )
        wall_mat = fm["fortress_wall"] if use_fortress_mat else fm["wall"]
        inner_mat = fm["gate_interior"] if use_fortress_mat else fm["stone"]

        half_len = wall_len * 0.5
        half_d = wall_d * 0.5
        half_gate = gate_w * 0.5
        batter = 0.44 if wall_h >= 5.5 else 0.28
        top_half_d = max(1.25, half_d - batter)  # 古城墙收分梯形截面

        # 1) 左右厚重青砖收分城墙 + 两级青石条基 + 顶缘双层挑石压沿
        for side_x in (-1, 1):
            x_in = side_x * half_gate
            x_out = side_x * half_len
            xa, xb = min(x_in, x_out), max(x_in, x_out)
            bot_ring = [(xa, -half_d, -0.08), (xb, -half_d, -0.08), (xb, half_d, -0.08), (xa, half_d, -0.08)]
            top_ring = [(xa, -top_half_d, wall_h), (xb, -top_half_d, wall_h), (xb, top_half_d, wall_h), (xa, top_half_d, wall_h)]
            wall_p.loft([bot_ring, top_ring], wall_mat, caps=True)
            # 两级厚重青石基脚（底部外拓防冲刷）
            stone_p.box((0.5 * (xa + xb), 0.0, 0.24), (xb - xa + 0.12, wall_d + 0.24, 0.52), fm["plinth"])
            stone_p.box((0.5 * (xa + xb), 0.0, 0.64), (xb - xa + 0.08, wall_d + 0.12, 0.36), fm["stone"])
            # 顶缘双层外挑青石线脚压沿
            stone_p.box((0.5 * (xa + xb), 0.0, wall_h - 0.22), (xb - xa + 0.10, top_half_d * 2.0 + 0.18, 0.14), fm["plinth"])
            stone_p.box((0.5 * (xa + xb), 0.0, wall_h - 0.06), (xb - xa + 0.12, top_half_d * 2.0 + 0.34, 0.18), fm["stone"])

            # 城门两侧外凸厚重收分门墩（对标 A01-v1 门洞两侧巨型石壁突墩）
            if with_buttresses:
                bx0 = side_x * half_gate
                bx1 = side_x * min(half_len, half_gate + buttress_w)
                bxa, bxb = min(bx0, bx1), max(bx0, bx1)
                bf_bot = -half_d - buttress_out
                bf_top = -top_half_d - buttress_out * 0.72
                bb_ring = [(bxa, bf_bot, -0.08), (bxb, bf_bot, -0.08), (bxb, -half_d + 0.20, -0.08), (bxa, -half_d + 0.20, -0.08)]
                bt_ring = [(bxa, bf_top, wall_h + 0.06), (bxb, bf_top, wall_h + 0.06), (bxb, -top_half_d + 0.20, wall_h + 0.06), (bxa, -top_half_d + 0.20, wall_h + 0.06)]
                wall_p.loft([bb_ring, bt_ring], wall_mat, caps=True)
                stone_p.box((0.5 * (bxa + bxb), 0.5 * (bf_bot - half_d), 0.32), (bxb - bxa + 0.10, buttress_out + 0.26, 0.68), fm["plinth"])
                stone_p.box((0.5 * (bxa + bxb), 0.5 * (bf_top - top_half_d), wall_h + 0.04), (bxb - bxa + 0.16, buttress_out * 0.85 + 0.26, 0.20), fm["stone"])

            # 长城墙周期性微凸收分马面壁柱（打破超长墙面单调感）
            span_wing = abs(x_out - x_in)
            if span_wing >= 10.0:
                offset_start = (buttress_w + 5.2) if with_buttresses else 5.8
                cur_d = offset_start
                while cur_d < span_wing - 1.5:
                    px = side_x * (half_gate + cur_d)
                    pw_m = 1.65
                    p_bot = [
                        (px - pw_m * 0.5, -half_d - 0.24, -0.06),
                        (px + pw_m * 0.5, -half_d - 0.24, -0.06),
                        (px + pw_m * 0.5, -half_d + 0.12, -0.06),
                        (px - pw_m * 0.5, -half_d + 0.12, -0.06),
                    ]
                    p_top = [
                        (px - pw_m * 0.44, -top_half_d - 0.16, wall_h),
                        (px + pw_m * 0.44, -top_half_d - 0.16, wall_h),
                        (px + pw_m * 0.44, -top_half_d + 0.12, wall_h),
                        (px - pw_m * 0.44, -top_half_d + 0.12, wall_h),
                    ]
                    wall_p.loft([p_bot, p_top], wall_mat, caps=True)
                    cur_d += 7.4

        # 2) 中央真半圆双层石拱券城门洞（门洞全通透、深暗幽邃、拱券立体，主街青石与车辙无缝贯通门洞）
        arch_r = half_gate
        z_spring = max(1.35, gate_h - arch_r * 0.72)
        arch_cz = gate_h - arch_r
        arch_segs = 22
        arch_thick = 0.48
        y_arch_front = -half_d - buttress_out
        if not use_fortress_mat:
            # 仅旧版小型箭楼城门保留独立门垫板；大型古城门让青石大街与双车辙无缝穿入城门洞！
            stone_p.box((0.0, -buttress_out * 0.35, 0.012), (gate_w + 0.24, wall_d + buttress_out + 0.40, 0.03), fm["plinth"])
        # 门洞直墙内衬（深暗内壁，营造幽邃洞深）+ 敞开贴壁的重木铜钉城门扇
        for side_x in (-1, 1):
            stone_p.box(
                (side_x * (half_gate + 0.14), -buttress_out * 0.45, z_spring * 0.5),
                (0.30, wall_d + buttress_out + 0.04, z_spring),
                inner_mat,
            )
            # 外口石门框条石
            stone_p.box((side_x * (half_gate + 0.18), y_arch_front + 0.18, z_spring * 0.5), (0.38, 0.42, z_spring), fm["stone"])
            # 敞开并紧贴内壁深处的重木铜钉城门扇（绝不侵占 4.6m 净宽）
            wood_p.box((side_x * (half_gate - 0.11), 0.55, gate_h * 0.42), (0.15, 2.05, gate_h * 0.80), fm["accent"])
            for rz_i in range(4):
                for ry_i in range(4):
                    detail_p.box(
                        (side_x * (half_gate - 0.20), -0.18 + ry_i * 0.48, 0.52 + rz_i * 0.68),
                        (0.04, 0.055, 0.055),
                        fm["brass"],
                    )
        # 多段真半圆石拱券石块（外圈精雕券脸石 + 深暗筒形内拱顶）+ 拱上实墙
        sin_min = max(-0.22, min(0.68, (z_spring - arch_cz) / max(0.2, arch_r)))
        a_start = math.asin(sin_min)
        a_end = pi - a_start
        for i in range(arch_segs):
            a0 = a_start + (a_end - a_start) * (i / arch_segs)
            a1 = a_start + (a_end - a_start) * ((i + 1) / arch_segs)
            am = 0.5 * (a0 + a1)
            r_in = arch_r
            r_out = arch_r + arch_thick
            # 外口精雕双层交错券脸石（前缘清晰立体）
            f_y0 = y_arch_front - 0.05
            f_y1 = y_arch_front + 0.56
            pts_f0 = [
                (r_in * cos(a0), f_y0, arch_cz + r_in * sin(a0)),
                (r_out * cos(a0), f_y0, arch_cz + r_out * sin(a0)),
                (r_out * cos(a1), f_y0, arch_cz + r_out * sin(a1)),
                (r_in * cos(a1), f_y0, arch_cz + r_in * sin(a1)),
            ]
            pts_f1 = [(p[0], f_y1, p[2]) for p in pts_f0]
            stone_p.loft([pts_f0, pts_f1], fm["stone"] if i % 2 == 0 else fm["plinth"], caps=True)

            # 深暗筒形拱洞内顶（从券脸石后延至城墙北口）
            pts_in0 = [(p[0], f_y1 - 0.04, p[2]) for p in pts_f0]
            pts_in1 = [(p[0], half_d + 0.04, p[2]) for p in pts_f0]
            stone_p.loft([pts_in0, pts_in1], inner_mat, caps=True)

            # 拱背到城墙顶面之间的实墙（自然随门墩/墙体收分，绝不落入拱洞）
            x0, x1 = r_out * cos(a1), r_out * cos(a0)
            xm = 0.5 * (x0 + x1)
            z_arch_out = arch_cz + r_out * sin(am) - 0.06
            if wall_h > z_arch_out + 0.04:
                h_fill = wall_h - z_arch_out
                seg_w = max(0.24, abs(x0 - x1) + 0.08)
                y_fill_f = -top_half_d - (buttress_out * 0.72 if with_buttresses else 0.0)
                y_fill_b = top_half_d
                wall_p.box(
                    (xm, 0.5 * (y_fill_f + y_fill_b), z_arch_out + h_fill * 0.5),
                    (seg_w, (y_fill_b - y_fill_f) + 0.14, h_fill),
                    wall_mat,
                )

        # 门洞上方顶面通长石板与双层挑檐线脚
        y_cap_f = -top_half_d - (buttress_out * 0.72 if with_buttresses else 0.0)
        y_cap_b = top_half_d
        stone_p.box((0.0, 0.5 * (y_cap_f + y_cap_b), wall_h - 0.22), (gate_w + 0.44, (y_cap_b - y_cap_f) + 0.22, 0.14), fm["plinth"])
        stone_p.box((0.0, 0.5 * (y_cap_f + y_cap_b), wall_h - 0.05), (gate_w + 0.48, (y_cap_b - y_cap_f) + 0.36, 0.18), fm["stone"])

        # 3) 城墙顶部垛口女墙（南侧带厚重箭垛，北侧矮宇墙）
        merlon_step = 1.48 if wall_len >= 22.0 else 1.35
        n_merlons = max(6, int(wall_len / merlon_step))
        m_cell = wall_len / n_merlons
        for im in range(n_merlons):
            mx = -half_len + (im + 0.5) * m_cell
            in_gate_zone = with_buttresses and abs(mx) <= (half_gate + buttress_w)
            my_parapet = (-top_half_d - buttress_out * 0.72 + 0.20) if in_gate_zone else (-top_half_d + 0.20)
            # 女墙底座连续条
            wall_p.box((mx, my_parapet, wall_h + 0.24), (m_cell + 0.03, 0.40, 0.48), wall_mat)
            # 凸起垛口 + 青石压帽
            wall_p.box((mx, my_parapet, wall_h + 0.70), (m_cell * 0.58, 0.40, 0.50), wall_mat)
            stone_p.box((mx, my_parapet, wall_h + 0.99), (m_cell * 0.64, 0.48, 0.10), fm["stone"])
        # 北侧宇墙
        wall_p.box((0.0, top_half_d - 0.18, wall_h + 0.44), (wall_len, 0.34, 0.88), wall_mat)
        stone_p.box((0.0, top_half_d - 0.18, wall_h + 0.91), (wall_len + 0.08, 0.40, 0.10), fm["stone"])

        # 4) 可选门洞上方重檐歇山飞檐箭楼（hasTower=True 时生成，严格控总高 <= 11.4m）
        if has_tower:
            tower_w = min(wall_len - 3.6, max(gate_w + 4.4, 9.2))
            tower_hx = tower_w * 0.5
            tower_hy = top_half_d - 0.08
            t_plinth_h = ctx["towerPlinthH"]
            t_low_h = ctx["towerLowerH"]
            t_up_h = ctx["towerUpperH"]
            t_ridge_rise = ctx["towerRidgeRise"]

            z_t0 = wall_h
            z_t1 = z_t0 + t_plinth_h
            z_t2 = z_t1 + t_low_h
            z_t3 = z_t2 + t_up_h
            z_ridge = z_t3 + t_ridge_rise

            stone_p.box((0.0, 0.0, z_t0 + t_plinth_h * 0.5), (tower_w + 0.55, tower_hy * 2.0 + 0.45, t_plinth_h), fm["plinth"])
            t_bays = 4
            t_bay_w = tower_w / t_bays
            t_col_xs = [-tower_hx + i * t_bay_w for i in range(t_bays + 1)]
            wall_p.box((0.0, 0.10, z_t1 + t_low_h * 0.5), (tower_w - 0.55, tower_hy * 1.55, t_low_h), fm["wall_dark"])
            for cx in t_col_xs:
                for sy in (-1, 1):
                    wood_p.rod((cx, sy * (tower_hy - 0.08), z_t1), (cx, sy * (tower_hy - 0.08), z_t2), 0.13, fm["accent"], sides=10)
            wood_p.box((0.0, -tower_hy + 0.08, z_t2 - 0.16), (tower_w + 0.36, 0.24, 0.26), fm["accent"])
            for i in range(t_bays):
                wx = -tower_hx + (i + 0.5) * t_bay_w
                wood_p.box((wx, -tower_hy + 0.38, z_t1 + t_low_h * 0.55), (t_bay_w * 0.56, 0.12, t_low_h * 0.48), fm["accent"])
                detail_p.box((wx, -tower_hy + 0.42, z_t1 + t_low_h * 0.55), (t_bay_w * 0.44, 0.04, t_low_h * 0.36), fm["paper"])

            _build_waist_double_eave(
                roof_p,
                wood_p,
                z_top=z_t2 + 0.04,
                hx=tower_hx,
                hy=tower_hy,
                proj=0.88,
                mat_tile=fm["tile"],
                mat_tile_dark=fm["tile_dark"],
                mat_cap=fm["stone"],
                mat_wood=fm["wood"],
                rng=local_rng,
            )

            u_hx = tower_hx - 0.42
            u_hy = tower_hy - 0.24
            wall_p.box((0.0, 0.0, z_t2 + t_up_h * 0.5), (u_hx * 2.0, u_hy * 2.0, t_up_h), fm["wall_dark"])
            for i in range(t_bays + 1):
                ux = -u_hx + i * (u_hx * 2.0 / t_bays)
                wood_p.rod((ux, -u_hy - 0.02, z_t2), (ux, -u_hy - 0.02, z_t3), 0.10, fm["accent"], sides=8)
            for i in range(t_bays):
                ux = -u_hx + (i + 0.5) * (u_hx * 2.0 / t_bays)
                wood_p.box((ux, -u_hy - 0.03, z_t2 + t_up_h * 0.52), (t_bay_w * 0.52, 0.09, t_up_h * 0.60), fm["accent"])
                detail_p.box((ux, -u_hy - 0.01, z_t2 + t_up_h * 0.52), (t_bay_w * 0.40, 0.04, t_up_h * 0.46), fm["paper"])
            wood_p.box((0.0, -u_hy - 0.03, z_t3 - 0.11), (u_hx * 2.0 + 0.30, 0.20, 0.20), fm["accent"])

            _build_curved_tile_roof(
                roof_p,
                wood_p,
                z_eave_base=z_t3,
                ridge_z=z_ridge,
                eave_x=u_hx + 1.05,
                eave_y=u_hy + 0.96,
                wall_hx=u_hx,
                wall_hy=u_hy,
                style="xieshan",
                corner_lift=0.36,
                tile_pitch=0.19,
                mat_tile=fm["tile"],
                mat_tile_dark=fm["tile_dark"],
                mat_cap=fm["stone"],
                mat_wood=fm["wood"],
                rng=local_rng,
            )

            pq_y = -tower_hy - 0.14
            pq_z = z_t2 - 0.52
            pq_tilt = math.radians(-10.0)
            detail_p.box((0.0, pq_y, pq_z), (2.45, 0.10, 0.78), fm["plaque"], rot_euler=(pq_tilt, 0.0, 0.0))
            detail_p.box((0.0, pq_y - 0.02, pq_z + 0.39), (2.56, 0.13, 0.07), fm["gold"], rot_euler=(pq_tilt, 0.0, 0.0))
            detail_p.box((0.0, pq_y - 0.02, pq_z - 0.39), (2.56, 0.13, 0.07), fm["gold"], rot_euler=(pq_tilt, 0.0, 0.0))
            for sx_p in (-1, 1):
                detail_p.box((sx_p * 1.25, pq_y - 0.02, pq_z), (0.07, 0.13, 0.84), fm["gold"], rot_euler=(pq_tilt, 0.0, 0.0))
            for gi in range(3):
                detail_p.box(((gi - 1) * 0.62, pq_y - 0.06, pq_z), (0.34, 0.03, 0.38), fm["gold"], rot_euler=(pq_tilt, 0.0, 0.0))

        # 5) 门洞两侧威严青石狮座与精雕蹲踞石狮（优先混元 3D 精模，复用 _add_carved_stone_lion）
        if with_lions:
            lion_cx = ctx["lionCx"]
            lion_cy = ctx["lionCy"]
            for side_x in (-1, 1):
                _add_carved_stone_lion(
                    stone_p,
                    side_x * lion_cx,
                    lion_cy,
                    side_x,
                    lion_scale,
                    fm,
                    col=col,
                    xf=xf,
                    created_objs=created_objs,
                )

        # 6) 城墙旧木官府告示榜
        if with_notice:
            nb_x = min(half_len - 1.4, half_gate + 2.8)
            nb_y = -half_d - buttress_out - 0.18
            wood_p.box((nb_x, nb_y, 1.38), (1.72, 0.12, 1.24), fm["wood"])
            detail_p.box((nb_x, nb_y - 0.06, 1.38), (1.50, 0.03, 1.02), fm["plaque"])
            for ni in (-0.42, 0.02, 0.44):
                detail_p.box((nb_x + ni, nb_y - 0.08, 1.40 + (0.05 if ni == 0.02 else -0.02)), (0.32, 0.02, 0.48), fm["notice_paper"])
            for sx_n in (-0.82, 0.82):
                wood_p.rod((nb_x + sx_n, nb_y, 0.0), (nb_x + sx_n, nb_y, 2.22), 0.055, fm["accent"], sides=6)
            roof_p.box((nb_x, nb_y - 0.08, 2.22), (2.02, 0.56, 0.10), fm["tile"], rot_euler=(math.radians(16.0), 0.0, 0.0))

        # 7) 门洞两侧挂灯支架与大红灯笼 + 暖点光（受 withLanterns 控制）
        for l_idx, anchor in enumerate(meta["lanternAnchors"]):
            lx, ly, lz = anchor["_localPos"]
            wood_p.rod((lx, y_arch_front, lz + 0.42), (lx, ly, lz + 0.42), 0.026, fm["iron"], sides=6)
            _add_hanging_lantern_with_light(
                col, wood_p, detail_p, xf,
                instance_id=iid, l_idx=l_idx, lx=lx, ly=ly, lz=lz, hang_top_z=lz + 0.42,
                is_red=True, intensity=anchor["intensity"], fm=fm, created_objs=created_objs,
            )

    elif kind == "archway_paifang":
        inner_x = ctx["innerX"]
        outer_x = ctx["outerX"]
        col_xs = ctx["colXs"]
        height_m = ctx["heightM"]

        center_col_top = max(5.2, height_m - 2.25)
        side_col_top = max(4.2, center_col_top - 1.15)
        z_beam1 = 3.85  # 主门净空 >= 3.6m
        z_beam2 = center_col_top - 0.95
        z_side_beam = 3.25

        # 1) 四根青石夹杆石柱础 + 抱鼓石 + 朱漆高柱
        for p_idx, cx in enumerate(col_xs):
            is_inner = p_idx in (1, 2)
            col_top = center_col_top if is_inner else side_col_top
            col_r = 0.21 if is_inner else 0.18
            # 方形青石台座 + 前后夹杆抱鼓石
            stone_p.box((cx, 0.0, 0.22), (0.68, 0.68, 0.44), fm["plinth"])
            stone_p.box((cx, 0.0, 0.72), (0.48, 0.72, 0.64), fm["stone"])
            for sy in (-1, 1):
                stone_p.box((cx, sy * 0.46, 0.42), (0.28, 0.28, 0.62), fm["stone"])
            # 朱漆抱柱
            wood_p.rod((cx, 0.0, 0.40), (cx, 0.0, col_top), col_r, fm["accent"], end=col_r * 0.94, sides=12)

        # 2) 三层交错额枋、雕花花板与多叠斗拱
        # 中央主间额枋组
        c_span = inner_x * 2.0
        wood_p.box((0.0, 0.0, z_beam1), (c_span + 0.24, 0.34, 0.34), fm["accent"])
        wood_p.box((0.0, 0.0, z_beam1 + 0.56), (c_span + 0.24, 0.28, 0.28), fm["wood"])
        wood_p.box((0.0, 0.0, z_beam2), (c_span + 0.42, 0.36, 0.34), fm["accent"])
        # 主间镂空花板
        detail_p.box((0.0, 0.0, z_beam1 + 0.28), (c_span - 0.55, 0.12, 0.26), fm["gold"])
        # 主楼檐下四组三叠斗拱
        for dg_x in (-inner_x, -inner_x * 0.36, inner_x * 0.36, inner_x):
            for jd in range(3):
                wood_p.box((dg_x, 0.0, center_col_top - 0.48 + jd * 0.14), (0.34 + 0.16 * jd, 0.44 + 0.24 * jd, 0.12), fm["accent"] if jd == 1 else fm["wood"])

        # 左右次间额枋与斗拱
        for side_x in (-1, 1):
            scx = side_x * 0.5 * (inner_x + outer_x)
            s_w = outer_x - inner_x
            wood_p.box((scx, 0.0, z_side_beam), (s_w + 0.20, 0.28, 0.28), fm["accent"])
            wood_p.box((scx, 0.0, side_col_top - 0.46), (s_w + 0.30, 0.32, 0.28), fm["wood"])
            detail_p.box((scx, 0.0, 0.5 * (z_side_beam + side_col_top - 0.46)), (s_w - 0.45, 0.10, 0.36), fm["gold"])
            for dg_x in (side_x * outer_x, scx):
                for jd in range(2):
                    wood_p.box((dg_x, 0.0, side_col_top - 0.28 + jd * 0.14), (0.30 + 0.14 * jd, 0.40 + 0.20 * jd, 0.11), fm["accent"])

        # 3) 中央高耸主楼歇山飞檐 + 两侧次楼悬山飞檐
        main_ridge_z = min(height_m - 0.36, center_col_top + 1.88)
        _build_curved_tile_roof(
            roof_p, wood_p,
            z_eave_base=center_col_top, ridge_z=main_ridge_z,
            eave_x=inner_x + 0.82, eave_y=1.42, wall_hx=inner_x + 0.18, wall_hy=0.42,
            style="xieshan", corner_lift=0.38, tile_pitch=0.185,
            mat_tile=fm["tile"], mat_tile_dark=fm["tile_dark"], mat_cap=fm["stone"], mat_wood=fm["wood"], rng=local_rng,
        )
        side_ridge_z = min(main_ridge_z - 1.15, side_col_top + 1.38)
        for side_x in (-1, 1):
            scx = side_x * 0.5 * (inner_x + outer_x)
            s_half_w = (outer_x - inner_x) * 0.5
            side_xf = xf @ Matrix.Translation((scx, 0.0, 0.0))
            sp_roof = Parts(side_xf)
            sp_wood = Parts(side_xf)
            _build_curved_tile_roof(
                sp_roof, sp_wood,
                z_eave_base=side_col_top, ridge_z=side_ridge_z,
                eave_x=s_half_w + 0.72, eave_y=1.18, wall_hx=s_half_w + 0.10, wall_hy=0.36,
                style="xuanshan", corner_lift=0.28, tile_pitch=0.19,
                mat_tile=fm["tile"], mat_tile_dark=fm["tile_dark"], mat_cap=fm["stone"], mat_wood=fm["wood"], rng=local_rng,
            )
            for b_p, nm in ((sp_roof, f"{iid}_SideRoof_{'R' if side_x > 0 else 'L'}"), (sp_wood, f"{iid}_SideEaveWood_{'R' if side_x > 0 else 'L'}")):
                if b_p.verts:
                    ob = b_p.flush(nm, col, bevel=0.0)
                    _tag_structure_role(ob)
                    created_objs.append(ob)

        # 4) 正中暗金大匾（双面可见）
        pq_z = 0.5 * (z_beam1 + 0.56 + z_beam2)
        for sy_p in (-1, 1):
            detail_p.box((0.0, sy_p * 0.22, pq_z), (1.82, 0.09, 0.88), fm["plaque"])
            detail_p.box((0.0, sy_p * 0.24, pq_z + 0.44), (1.92, 0.11, 0.07), fm["gold"])
            detail_p.box((0.0, sy_p * 0.24, pq_z - 0.44), (1.92, 0.11, 0.07), fm["gold"])
            for sx_p in (-1, 1):
                detail_p.box((sx_p * 0.92, sy_p * 0.24, pq_z), (0.07, 0.11, 0.92), fm["gold"])
            for gi in range(4):
                detail_p.box(((gi - 1.5) * 0.36, sy_p * 0.27, pq_z), (0.20, 0.025, 0.32), fm["gold"])

        # 5) 两盏主门大红挂灯 + 暖点光
        for l_idx, anchor in enumerate(meta["lanternAnchors"]):
            lx, ly, lz = anchor["_localPos"]
            _add_hanging_lantern_with_light(
                col, wood_p, detail_p, xf,
                instance_id=iid, l_idx=l_idx, lx=lx, ly=ly, lz=lz, hang_top_z=z_beam1 - 0.12,
                is_red=True, intensity=anchor["intensity"], fm=fm, created_objs=created_objs,
            )

    elif kind == "market_stall":
        w = ctx["widthM"]
        d = ctx["depthM"]
        h = ctx["heightM"]
        variant = ctx["variant"]
        hw, hd = w * 0.5, d * 0.5
        h_front = h
        h_back = max(2.1, h - 0.34)

        # 1) 四根立柱 + 青石柱脚垫 + 横梁斜撑
        for sx in (-1, 1):
            for sy in (-1, 1):
                px = sx * (hw - 0.10)
                py = sy * (hd - 0.10)
                ph = h_front if sy < 0 else h_back
                stone_p.box((px, py, 0.06), (0.20, 0.20, 0.12), fm["plinth"])
                wood_p.rod((px, py, 0.10), (px, py, ph), 0.058, fm["wood"], sides=8)
            # 侧向斜椽
            wood_p.rod((sx * (hw - 0.10), -hd - 0.30, h_front + 0.06), (sx * (hw - 0.10), hd + 0.20, h_back - 0.02), 0.042, fm["wood"], sides=6)
        wood_p.box((0.0, -hd + 0.10, h_front - 0.12), (w + 0.16, 0.09, 0.10), fm["accent"])
        wood_p.box((0.0, hd - 0.10, h_back - 0.10), (w + 0.16, 0.09, 0.10), fm["wood"])

        # 2) 倾斜古风亚麻/青布遮阳顶篷 + 前沿布帘
        canopy_mat = fm["canvas_blue"] if variant in ("cloth", "weapons") else fm["canvas_warm"]
        c_front_y = -hd - 0.36
        c_back_y = hd + 0.24
        c_top = [
            (-hw - 0.22, c_front_y, h_front + 0.14),
            (hw + 0.22, c_front_y, h_front + 0.14),
            (hw + 0.22, c_back_y, h_back + 0.04),
            (-hw - 0.22, c_back_y, h_back + 0.04),
        ]
        c_bot = [(p[0], p[1], p[2] - 0.05) for p in c_top]
        roof_p.loft([c_top, c_bot], canopy_mat, caps=True)
        # 顶篷木压条与竹桁（打破平板感，还原古风油布棚结构）
        for bx_frac in (-0.95, -0.48, 0.0, 0.48, 0.95):
            rx = bx_frac * (hw + 0.16)
            wood_p.rod(
                (rx, c_front_y + 0.02, h_front + 0.165),
                (rx, c_back_y - 0.02, h_back + 0.065),
                0.028,
                fm["wood"],
                sides=6,
            )
        wood_p.rod((-hw - 0.22, c_front_y + 0.03, h_front + 0.165), (hw + 0.22, c_front_y + 0.03, h_front + 0.165), 0.034, fm["accent"], sides=6)
        wood_p.rod((-hw - 0.22, c_back_y - 0.03, h_back + 0.065), (hw + 0.22, c_back_y - 0.03, h_back + 0.065), 0.034, fm["wood"], sides=6)
        # 前沿垂帘布条 + 细木压边
        detail_p.box((0.0, c_front_y + 0.02, h_front - 0.05), (w + 0.44, 0.03, 0.26), canopy_mat)
        detail_p.box((0.0, c_front_y + 0.00, h_front - 0.17), (w + 0.44, 0.035, 0.035), fm["accent"])

        # 3) 木摊案与下层货架
        table_h = 0.82
        wood_p.box((0.0, -0.04, table_h), (w - 0.16, d * 0.62, 0.07), fm["wood"])
        wood_p.box((0.0, -0.04, 0.30), (w - 0.24, d * 0.54, 0.05), fm["wood"])
        wood_p.box((0.0, -d * 0.34, table_h * 0.48), (w - 0.18, 0.05, table_h - 0.08), fm["accent"])

        # 4) 按 variant 摆放差异化商品道具
        if variant == "herbs":
            for hx_i in (-0.85, -0.25, 0.35, 0.90):
                _add_turned(detail_p, hx_i, -0.06, table_h + 0.03, [(0.0, 0.16), (0.14, 0.22), (0.20, 0.23)], fm["ceramic_clay"], sides=10)
                _add_turned(detail_p, hx_i, -0.06, table_h + 0.16, [(0.0, 0.20), (0.08, 0.15), (0.13, 0.06)], fm["herb_green"], sides=8)
            _add_turned(detail_p, 0.65, 0.38, 0.0, [(0.0, 0.14), (0.24, 0.20), (0.48, 0.16)], fm["ceramic_glaze"], sides=10)
        elif variant == "cloth":
            bolt_mats = (fm["cloth_crimson"], fm["banner_tea"], fm["canvas_warm"], fm["cloth_crimson"])
            for bi, bx_i in enumerate((-0.90, -0.30, 0.30, 0.88)):
                detail_p.rod((bx_i, -0.34, table_h + 0.12), (bx_i, 0.24, table_h + 0.12), 0.10, bolt_mats[bi % len(bolt_mats)], sides=10)
            detail_p.rod((-0.55, -0.30, table_h + 0.30), (-0.55, 0.20, table_h + 0.30), 0.09, fm["banner_tea"], sides=10)
        elif variant == "weapons":
            wood_p.box((0.0, 0.06, table_h + 0.24), (w * 0.72, 0.10, 0.38), fm["accent"])
            for wi in (-0.75, -0.25, 0.25, 0.75):
                detail_p.box((wi, -0.02, table_h + 0.10), (0.10, 0.72, 0.028), fm["steel"])
                detail_p.box((wi, -0.34, table_h + 0.10), (0.16, 0.05, 0.04), fm["brass"])
                detail_p.box((wi, -0.44, table_h + 0.10), (0.04, 0.16, 0.035), fm["wood"])
        else:  # goods
            wood_p.box((-0.78, -0.04, table_h + 0.22), (0.52, 0.42, 0.36), fm["wood"])
            _add_turned(detail_p, 0.02, -0.06, table_h + 0.03, [(0.0, 0.12), (0.18, 0.18), (0.36, 0.14)], fm["ceramic_glaze"], sides=12)
            _add_turned(detail_p, 0.56, -0.08, table_h + 0.03, [(0.0, 0.14), (0.14, 0.20), (0.24, 0.21)], fm["ceramic_clay"], sides=10)
            wood_p.box((0.92, 0.0, 0.24), (0.46, 0.38, 0.44), fm["accent"])

        # 5) 摊角暖灯笼
        for l_idx, anchor in enumerate(meta["lanternAnchors"]):
            lx, ly, lz = anchor["_localPos"]
            _add_hanging_lantern_with_light(
                col, wood_p, detail_p, xf,
                instance_id=iid, l_idx=l_idx, lx=lx, ly=ly, lz=lz, hang_top_z=h_front + 0.04,
                is_red=False, intensity=anchor["intensity"], fm=fm, created_objs=created_objs,
            )

    elif kind == "courtyard_wall":
        length_m = ctx["lengthM"]
        thick_m = ctx["thicknessM"]
        h = ctx["heightM"]
        gate_w = ctx["gateWidthM"]
        gate_cx = ctx["gateCx"]
        gate_proj = ctx["gateProjFront"]
        wall_style = ctx["style"]
        gate_roof_style = ctx["gateRoofStyle"]
        with_lions = ctx["withLions"]
        with_end_piers = ctx["withEndPiers"]
        pier_w = ctx["pierW"]
        pier_d = ctx["pierD"]
        hl = length_m * 0.5

        is_vermilion = wall_style == "vermilion_mansion"
        body_mat = fm["vermilion_wall"] if is_vermilion else fm["wall"]
        pillar_mat = fm["fortress_wall"] if is_vermilion else fm["wall"]

        def build_wall_segment(x0: float, x1: float) -> None:
            seg_len = x1 - x0
            if seg_len <= 0.12:
                return
            cx = 0.5 * (x0 + x1)
            # 青石勒脚 + 墙身（朱红斑驳灰泥或江南青砖）+ 顶部挑檐线脚
            dado_h = 0.68 if is_vermilion else 0.60
            stone_p.box((cx, 0.0, dado_h * 0.48), (seg_len + 0.04, thick_m + 0.14, dado_h), fm["plinth"])
            stone_p.box((cx, 0.0, dado_h + 0.03), (seg_len + 0.08, thick_m + 0.20, 0.08), fm["stone"])
            wall_p.box((cx, 0.0, h * 0.5), (seg_len, thick_m, h), body_mat)
            stone_p.box((cx, 0.0, h - 0.06), (seg_len + 0.10, thick_m + 0.22, 0.14), fm["stone"])
            # 周期性砖石墙柱（分隔朱红墙面形成传统古建韵律）
            n_pil = max(2, int(seg_len / 3.4) + 1)
            for ip in range(n_pil):
                px = x0 + 0.18 + ip * ((seg_len - 0.36) / max(1, n_pil - 1))
                wall_p.box((px, 0.0, h * 0.5), (0.30, thick_m + 0.12, h), pillar_mat)
                stone_p.box((px, 0.0, dado_h * 0.5), (0.36, thick_m + 0.20, dado_h + 0.06), fm["stone"])
            # 黛瓦压顶墙檐（朱红府邸院墙铺逐垄半圆筒瓦压顶脊，普通坊墙用双坡黛瓦）
            coping_w = thick_m * 0.5 + 0.28
            for sy in (-1, 1):
                roof_p.box(
                    (cx, sy * (coping_w * 0.48), h + 0.12),
                    (seg_len + 0.16, coping_w, 0.09),
                    fm["tile_dark"],
                    rot_euler=(sy * math.radians(-24.0), 0.0, 0.0),
                )
            if is_vermilion:
                n_tiles = max(4, int(seg_len / 0.21))
                for it in range(n_tiles + 1):
                    tx = x0 + it * (seg_len / n_tiles)
                    tmat = fm["tile"] if it % 2 == 0 else fm["tile_dark"]
                    for sy in (-1, 1):
                        roof_p.rod(
                            (tx, sy * 0.05, h + 0.25),
                            (tx, sy * (coping_w * 0.96), h + 0.04),
                            0.052,
                            tmat,
                            sides=6,
                        )
            roof_p.box((cx, 0.0, h + 0.27), (seg_len + 0.20, 0.18, 0.18), fm["stone"])

        def build_corner_pier(px: float) -> None:
            """院墙两端青砖石砌高台角墩（带勒脚、退凹暗木门、顶缘青石望柱矮栏，对标 A01-v1）。"""
            pier_h = h + 0.52
            stone_p.box((px, 0.0, 0.36), (pier_w + 0.14, pier_d + 0.14, 0.72), fm["plinth"])
            wall_p.box((px, 0.0, pier_h * 0.5), (pier_w, pier_d, pier_h), fm["fortress_wall"])
            stone_p.box((px, 0.0, pier_h - 0.06), (pier_w + 0.22, pier_d + 0.22, 0.16), fm["stone"])
            # 面向街道一侧的沉稳暗木侧门与青石门框
            stone_p.box((px, -pier_d * 0.5 - 0.02, 1.12), (0.96, 0.12, 1.88), fm["stone"])
            wood_p.box((px, -pier_d * 0.5 + 0.02, 1.10), (0.76, 0.08, 1.72), fm["wood"])
            # 台顶青石矮栏与四角望柱
            rail_hx = pier_w * 0.5 - 0.06
            rail_hy = pier_d * 0.5 - 0.06
            for sx_r in (-1, 1):
                for sy_r in (-1, 1):
                    stone_p.box((px + sx_r * rail_hx, sy_r * rail_hy, pier_h + 0.36), (0.18, 0.18, 0.68), fm["stone"])
            for sy_r in (-1, 1):
                stone_p.box((px, sy_r * rail_hy, pier_h + 0.30), (pier_w - 0.26, 0.10, 0.44), fm["plinth"])
            for sx_r in (-1, 1):
                stone_p.box((px + sx_r * rail_hx, 0.0, pier_h + 0.30), (0.10, pier_d - 0.26, 0.44), fm["plinth"])

        left_bound = -hl + (pier_w if with_end_piers else 0.0)
        right_bound = hl - (pier_w if with_end_piers else 0.0)
        if with_end_piers:
            build_corner_pier(-hl + pier_w * 0.5)
            build_corner_pier(hl - pier_w * 0.5)

        if gate_w > 0.0:
            hg = gate_w * 0.5
            build_wall_segment(left_bound, gate_cx - hg)
            build_wall_segment(gate_cx + hg, right_bound)

            if gate_roof_style == "mansion_grand":
                # 气派古宅大门楼（对标 A01-v1：朱漆圆门柱 + 3级青石踏步 + 铜环深木府门 + 重脊飞檐黛瓦顶）
                y_pf = -thick_m * 0.5 - gate_proj
                y_pb = thick_m * 0.5 + 0.22
                door_h = min(h + 0.28, 3.05)
                # 门楼两侧厚实青砖抱壁
                for side_x in (-1, 1):
                    bx_w = gate_cx + side_x * (hg + 0.26)
                    wall_p.box((bx_w, 0.5 * (y_pf + y_pb), (h + 0.30) * 0.5), (0.48, y_pb - y_pf, h + 0.30), fm["fortress_wall"])
                    # 门前朱漆大圆门柱 + 青石柱础
                    cx_col = gate_cx + side_x * (hg + 0.14)
                    stone_p.box((cx_col, y_pf + 0.08, 0.20), (0.44, 0.44, 0.40), fm["stone"])
                    wood_p.rod((cx_col, y_pf + 0.08, 0.36), (cx_col, y_pf + 0.08, door_h + 0.36), 0.15, fm["accent"], sides=12)
                    # 柱顶雀替雕饰
                    wood_p.box((cx_col - side_x * 0.24, y_pf + 0.08, door_h + 0.12), (0.34, 0.14, 0.18), fm["accent"])
                # 门楣厚重朱漆大额枋与平板枋
                wood_p.box((gate_cx, y_pf + 0.08, door_h + 0.26), (gate_w + 0.88, 0.28, 0.32), fm["accent"])
                wood_p.box((gate_cx, 0.0, door_h + 0.22), (gate_w + 0.42, thick_m + 0.18, 0.24), fm["wood"])
                # 门内青石槛台 + 3 级宽阔青石门前踏步（高度低缓紧贴门廊，不阻碍通道）
                stone_p.box((gate_cx, 0.5 * (y_pf + y_pb), 0.14), (gate_w + 0.26, y_pb - y_pf + 0.16, 0.28), fm["plinth"])
                for st_i in range(3):
                    st_y = y_pf - 0.16 - st_i * 0.28
                    st_h = 0.22 - st_i * 0.06
                    stone_p.box((gate_cx, st_y, st_h * 0.5), (gate_w + 0.34 + st_i * 0.12, 0.30, st_h), fm["stone"] if st_i == 0 else fm["plinth"])
                # 敞开贴壁的厚重深褐铜环府门（兼顾宅门厚重质感与 100% 穿行净空）
                for side_x in (-1, 1):
                    wood_p.box(
                        (gate_cx + side_x * (hg - 0.14), 0.42, door_h * 0.48 + 0.14),
                        (0.11, min(1.05, gate_w * 0.40), door_h - 0.16),
                        fm["wood"],
                    )
                    detail_p.box((gate_cx + side_x * (hg - 0.21), 0.16, 1.32), (0.04, 0.11, 0.11), fm["brass"])
                # 宅门楼高挑重脊悬山/歇山举折飞檐黛瓦顶
                gate_roof_base = door_h + 0.36
                gate_ridge_z = min(CITY_FEATURE_MAX_HEIGHT_M - 0.36, gate_roof_base + 1.48)
                gate_xf = xf @ Matrix.Translation((gate_cx, 0.5 * (y_pf + y_pb), 0.0))
                gp_roof = Parts(gate_xf)
                gp_wood = Parts(gate_xf)
                _build_curved_tile_roof(
                    gp_roof, gp_wood,
                    z_eave_base=gate_roof_base, ridge_z=gate_ridge_z,
                    eave_x=hg + 1.18, eave_y=max(1.32, (y_pb - y_pf) * 0.5 + 0.74),
                    wall_hx=hg + 0.48, wall_hy=(y_pb - y_pf) * 0.5,
                    style="xieshan", corner_lift=0.34, tile_pitch=0.18,
                    mat_tile=fm["tile"], mat_tile_dark=fm["tile_dark"], mat_cap=fm["stone"], mat_wood=fm["wood"], rng=local_rng,
                )
                for b_p, nm in ((gp_roof, f"{iid}_GrandGateRoof"), (gp_wood, f"{iid}_GrandGateEaveWood")):
                    if b_p.verts:
                        ob = b_p.flush(nm, col, bevel=0.0)
                        _tag_structure_role(ob)
                        created_objs.append(ob)

                # 宅门楼前一对精致威严府门青石蹲狮（优先混元 3D 精模）
                if with_lions:
                    for side_x in (-1, 1):
                        lx = gate_cx + side_x * ctx["lionCxOff"]
                        _add_carved_stone_lion(
                            stone_p,
                            lx,
                            ctx["lionCy"],
                            side_x,
                            0.76,
                            fm,
                            col=col,
                            xf=xf,
                            created_objs=created_objs,
                        )

                # 檐下双大红灯笼 + 柔和暖点光
                for l_idx, anchor in enumerate(meta["lanternAnchors"]):
                    lx, ly, lz = anchor["_localPos"]
                    _add_hanging_lantern_with_light(
                        col, wood_p, detail_p, xf,
                        instance_id=iid, l_idx=l_idx, lx=lx, ly=ly, lz=lz, hang_top_z=gate_roof_base - 0.06,
                        is_red=True, intensity=anchor["intensity"], fm=fm, created_objs=created_objs,
                    )
            else:
                # 简雅院门框、青石门槛、敞开木门扇与黛瓦门楼顶
                stone_p.box((gate_cx, 0.0, 0.07), (gate_w + 0.20, thick_m + 0.16, 0.14), fm["stone"])
                door_h = min(h - 0.25, 2.45)
                wood_p.box((gate_cx, 0.0, door_h + 0.08), (gate_w + 0.34, thick_m + 0.16, 0.18), fm["accent"])
                for side_x in (-1, 1):
                    wood_p.box((gate_cx + side_x * (hg + 0.08), 0.0, door_h * 0.5), (0.16, thick_m + 0.14, door_h), fm["accent"])
                    wood_p.box(
                        (gate_cx + side_x * (hg - 0.14), 0.32, door_h * 0.48),
                        (0.10, min(0.85, gate_w * 0.36), door_h - 0.16),
                        fm["wood"],
                    )
                gate_roof_base = h + 0.18
                gate_ridge_z = min(CITY_FEATURE_MAX_HEIGHT_M - 0.34, h + 1.18)
                gate_xf = xf @ Matrix.Translation((gate_cx, 0.0, 0.0))
                gp_roof = Parts(gate_xf)
                gp_wood = Parts(gate_xf)
                _build_curved_tile_roof(
                    gp_roof, gp_wood,
                    z_eave_base=gate_roof_base, ridge_z=gate_ridge_z,
                    eave_x=hg + 0.72, eave_y=max(0.86, thick_m * 0.5 + 0.62),
                    wall_hx=hg + 0.20, wall_hy=thick_m * 0.5 + 0.10,
                    style="yingshan", corner_lift=0.20, tile_pitch=0.19,
                    mat_tile=fm["tile"], mat_tile_dark=fm["tile_dark"], mat_cap=fm["stone"], mat_wood=fm["wood"], rng=local_rng,
                )
                for b_p, nm in ((gp_roof, f"{iid}_GateRoof"), (gp_wood, f"{iid}_GateEaveWood")):
                    if b_p.verts:
                        ob = b_p.flush(nm, col, bevel=0.0)
                        _tag_structure_role(ob)
                        created_objs.append(ob)
                for l_idx, anchor in enumerate(meta["lanternAnchors"]):
                    lx, ly, lz = anchor["_localPos"]
                    _add_hanging_lantern_with_light(
                        col, wood_p, detail_p, xf,
                        instance_id=iid, l_idx=l_idx, lx=lx, ly=ly, lz=lz, hang_top_z=gate_roof_base - 0.05,
                        is_red=False, intensity=anchor["intensity"], fm=fm, created_objs=created_objs,
                    )
        else:
            build_wall_segment(left_bound, right_bound)

    elif kind == "ancient_tree":
        # 苍劲古槐地标：扭曲老树干 + 探出院墙的自然分叉粗枝 + 多层写实深绿/橄榄绿槐叶羽簇
        height_m = ctx["heightM"]
        canopy_r = ctx["canopyRadiusM"]
        trunk_r = ctx["trunkRadiusM"]
        lean_rad = math.radians(ctx["leanDeg"])
        lean_m = ctx["leanM"]
        tree_rng = random.Random(ctx["seed"])

        bark_p = Parts(xf)
        leaf_p = Parts(xf)
        mat_bark = fm["ancient_bark"]
        leaf_mats = (fm["ancient_leaf_dark"], fm["ancient_leaf_mid"], fm["ancient_leaf_olive"])

        # 1) 粗壮苍劲根盘（5 条抓地老根）
        for ir in range(5):
            ra = ir * (2.0 * pi / 5.0) + tree_rng.uniform(-0.28, 0.28)
            root_len = trunk_r * tree_rng.uniform(2.1, 2.8)
            p_top = Vector((cos(ra) * trunk_r * 0.45, sin(ra) * trunk_r * 0.45, 0.65))
            p_mid = Vector((cos(ra) * root_len * 0.55, sin(ra) * root_len * 0.55, 0.22))
            p_end = Vector((cos(ra) * root_len, sin(ra) * root_len, -0.05))
            bark_p.rod(p_top, p_mid, trunk_r * 0.48, mat_bark, end=trunk_r * 0.30, sides=7)
            bark_p.rod(p_mid, p_end, trunk_r * 0.30, mat_bark, end=trunk_r * 0.12, sides=6)

        # 2) 自然扭曲老主干（分 6 段上升至主分叉点）
        fork_z = height_m * 0.46
        n_trunk_segs = 6
        trunk_pts: list[Vector] = []
        lean_vec = Vector((cos(lean_rad) * lean_m, sin(lean_rad) * lean_m, 0.0))
        for s in range(n_trunk_segs + 1):
            t = s / n_trunk_segs
            wobble_x = sin(t * pi * 1.4 + tree_rng.uniform(-0.2, 0.2)) * 0.22 * t
            wobble_y = cos(t * pi * 1.2) * 0.18 * t
            pt = Vector((wobble_x, wobble_y, -0.08 + (fork_z + 0.08) * t)) + lean_vec * (t ** 1.35) * 0.55
            trunk_pts.append(pt)
        for s in range(n_trunk_segs):
            t0 = s / n_trunk_segs
            t1 = (s + 1) / n_trunk_segs
            r0 = trunk_r * (1.16 if s == 0 else (1.0 - 0.34 * t0))
            r1 = trunk_r * (1.0 - 0.34 * t1)
            bark_p.rod(trunk_pts[s], trunk_pts[s + 1], r0, mat_bark, end=r1, sides=10)

        # 3) 5 根苍劲主枝 + 28 根二级/三级小枝 + 分层写实槐叶羽簇
        fork_origin = trunk_pts[-1]
        n_limbs = 5
        for ib in range(n_limbs):
            # 第一、二根主枝偏向 leanDeg 方向，自然探出院墙外！
            if ib == 0:
                ang = lean_rad + tree_rng.uniform(-0.25, 0.25)
                reach = canopy_r * tree_rng.uniform(0.95, 1.15)
            elif ib == 1:
                ang = lean_rad + tree_rng.uniform(0.55, 1.05)
                reach = canopy_r * tree_rng.uniform(0.85, 1.05)
            else:
                ang = lean_rad + (ib - 1) * (2.0 * pi / n_limbs) + tree_rng.uniform(-0.35, 0.35)
                reach = canopy_r * tree_rng.uniform(0.72, 1.02)

            limb_h = height_m - fork_z
            p0 = fork_origin - Vector((0.0, 0.0, tree_rng.uniform(0.0, 0.45)))
            p1 = p0 + Vector((cos(ang) * reach * 0.48, sin(ang) * reach * 0.48, limb_h * tree_rng.uniform(0.36, 0.55)))
            p2 = p0 + Vector((cos(ang) * reach * 0.92, sin(ang) * reach * 0.92, limb_h * tree_rng.uniform(0.62, 0.88)))
            r_limb = trunk_r * tree_rng.uniform(0.42, 0.54)
            bark_p.rod(p0, p1, r_limb, mat_bark, end=r_limb * 0.66, sides=8)
            bark_p.rod(p1, p2, r_limb * 0.66, mat_bark, end=r_limb * 0.32, sides=7)

            # 每根主枝衍生 5~7 根二级小枝，枝梢挂细腻槐叶簇
            n_sub = tree_rng.randint(5, 7)
            for isub in range(n_sub):
                frac = tree_rng.uniform(0.35, 1.0)
                sub_start = p0.lerp(p1, frac * 2.0) if frac < 0.5 else p1.lerp(p2, (frac - 0.5) * 2.0)
                sub_ang = ang + tree_rng.uniform(-1.15, 1.15)
                sub_len = canopy_r * tree_rng.uniform(0.34, 0.64)
                sub_end = sub_start + Vector((
                    cos(sub_ang) * sub_len,
                    sin(sub_ang) * sub_len,
                    tree_rng.uniform(0.15, limb_h * 0.42),
                ))
                # 严格限高不超过 height_m - 0.25
                sub_end.z = min(sub_end.z, height_m - 0.28)
                bark_p.rod(sub_start, sub_end, r_limb * 0.30, mat_bark, end=0.022, sides=6)

                # 在枝梢与枝中生成 3 个疏密错落的槐叶云簇（每簇 18~26 片写实微垂叶片）
                for cl_i in range(3):
                    cl_center = sub_start.lerp(sub_end, tree_rng.uniform(0.55, 1.05)) + Vector((
                        tree_rng.uniform(-0.48, 0.48),
                        tree_rng.uniform(-0.48, 0.48),
                        tree_rng.uniform(-0.22, 0.34),
                    ))
                    cl_center.z = min(cl_center.z, height_m - 0.14)
                    # 按高度比例自动分层色泽：低背阴深墨绿 -> 中层苍翠 -> 顶梢暖阳橄榄绿
                    z_norm = max(0.0, min(1.0, (cl_center.z - fork_z) / max(0.6, height_m - fork_z)))
                    n_leaves = tree_rng.randint(18, 26)
                    for _ in range(n_leaves):
                        la = tree_rng.uniform(0.0, 2.0 * pi)
                        lr = tree_rng.uniform(0.06, 0.72)
                        lp = cl_center + Vector((cos(la) * lr, sin(la) * lr, tree_rng.uniform(-0.24, 0.26)))
                        ldir = Vector((cos(la + tree_rng.uniform(-0.5, 0.5)), sin(la + tree_rng.uniform(-0.5, 0.5)), tree_rng.uniform(-0.25, 0.32)))
                        pick_r = tree_rng.random() + (z_norm - 0.5) * 0.45
                        if pick_r < 0.36:
                            lmat = leaf_mats[0]
                        elif pick_r < 0.76:
                            lmat = leaf_mats[1]
                        else:
                            lmat = leaf_mats[2]
                        leaf_p.leaf_blade(
                            lp,
                            ldir,
                            length=tree_rng.uniform(0.26, 0.46),
                            width=tree_rng.uniform(0.095, 0.165),
                            droop=tree_rng.uniform(0.08, 0.18),
                            mat=lmat,
                        )

        if bark_p.verts:
            ob_bark = bark_p.flush(f"{iid}_AncientTreeBark", col, smooth=True)
            _tag_structure_role(ob_bark)
            created_objs.append(ob_bark)
        if leaf_p.verts:
            ob_leaf = leaf_p.flush(f"{iid}_AncientTreeCanopy", col, smooth=False)
            _tag_structure_role(ob_leaf)
            created_objs.append(ob_leaf)

        # 4) 树根盘叠加 Poly Haven CC0 写实苔石、蕨类与古树冠层次，彻底柔化硬边
        try:
            from kit.asset_loader import get_or_create_asset_library

            lib = get_or_create_asset_library(bpy.context.scene)
            k_tree = lib.load("island_tree_01", alias="cc0_city_sophora", sat=0.68, val=0.62, target_height=min(height_m * 0.96, 7.6))
            k_fern = lib.load("fern_02", alias="cc0_city_fern", sat=0.70, val=0.64, target_height=0.48)
            k_rock = lib.load("boulder_01", alias="cc0_city_boulder", sat=0.58, val=0.68, target_max_dim=0.72)
            base_w = xf @ Vector((0.0, 0.0, -0.02))
            for ob in lib.spawn(k_tree, col, (base_w.x, base_w.y, base_w.z), rot_z=lean_rad, scale=0.88):
                _tag_structure_role(ob)
                created_objs.append(ob)
            for bi in range(4):
                ba = lean_rad + bi * (pi * 0.5) + tree_rng.uniform(-0.35, 0.35)
                br = trunk_r * 1.15 + tree_rng.uniform(0.18, 0.42)
                bp = xf @ Vector((cos(ba) * br, sin(ba) * br, -0.02))
                for ob in lib.spawn(k_rock if bi % 2 == 0 else k_fern, col, (bp.x, bp.y, bp.z), rot_z=tree_rng.uniform(0, 6.28), scale=tree_rng.uniform(0.65, 1.05)):
                    _tag_structure_role(ob)
                    created_objs.append(ob)
        except Exception:
            pass

    elif kind == "stone_well":
        well_r = ctx["radiusM"]
        with_roof = ctx["withRoof"]
        # 1) 八角风化青石井台 + 井栏 + 幽深水面
        _add_turned(stone_p, 0.0, 0.0, 0.0, [(0.0, well_r * 1.04), (0.14, well_r * 1.00), (0.18, well_r * 0.94)], fm["plinth"], sides=8)
        _add_turned(stone_p, 0.0, 0.0, 0.18, [(0.0, well_r * 0.66), (0.68, well_r * 0.62), (0.76, well_r * 0.70), (0.82, well_r * 0.54)], fm["stone"], sides=8)
        _add_turned(detail_p, 0.0, 0.0, 0.24, [(0.0, well_r * 0.46), (0.36, well_r * 0.46)], fm["gate_interior"], sides=8)

        # 2) 双木立柱 + 摇柄辘轳卷轴 + 井旁旧木水桶
        post_x = well_r * 0.78
        post_h = 2.18 if with_roof else 1.72
        for sx in (-1, 1):
            wood_p.rod((sx * post_x, 0.0, 0.14), (sx * post_x, 0.0, post_h), 0.068, fm["wood"], sides=8)
            stone_p.box((sx * post_x, 0.0, 0.22), (0.20, 0.20, 0.18), fm["plinth"])
        wood_p.rod((-post_x - 0.10, 0.0, 1.42), (post_x + 0.18, 0.0, 1.42), 0.048, fm["accent"], sides=8)
        _add_turned(detail_p, well_r * 0.82, -well_r * 0.55, 0.16, [(0.0, 0.15), (0.34, 0.19), (0.38, 0.18)], fm["wood"], sides=10)
        _add_turned(detail_p, well_r * 0.82, -well_r * 0.55, 0.28, [(0.0, 0.185), (0.04, 0.185)], fm["brass"], sides=10)

        # 3) 古朴双坡小瓦井亭顶（带微翘飞檐）
        if with_roof:
            wood_p.box((0.0, 0.0, post_h), (post_x * 2.25, 0.16, 0.14), fm["accent"])
            _build_curved_tile_roof(
                roof_p,
                wood_p,
                z_eave_base=post_h + 0.04,
                ridge_z=post_h + 0.86,
                eave_x=well_r + 0.36,
                eave_y=well_r + 0.28,
                wall_hx=post_x,
                wall_hy=0.45,
                style="xuanshan",
                corner_lift=0.14,
                tile_pitch=0.18,
                mat_tile=fm["tile"],
                mat_tile_dark=fm["tile_dark"],
                mat_cap=fm["stone"],
                mat_wood=fm["wood"],
                rng=local_rng,
            )

        # 4) 井台旁点缀写实青苔石与蕨草
        try:
            from kit.asset_loader import get_or_create_asset_library

            lib = get_or_create_asset_library(bpy.context.scene)
            k_fern = lib.load("fern_02", alias="cc0_city_fern", sat=0.70, val=0.64, target_height=0.42)
            k_grass = lib.load("grass_medium_01", alias="cc0_city_grass", sat=0.66, val=0.66, target_height=0.32)
            for idx_f, (fx_l, fy_l) in enumerate(((-well_r * 0.92, well_r * 0.52), (well_r * 0.45, well_r * 0.88))):
                fp = xf @ Vector((fx_l, fy_l, 0.0))
                for ob in lib.spawn(k_fern if idx_f == 0 else k_grass, col, (fp.x, fp.y, fp.z), rot_z=idx_f * 2.1, scale=0.82):
                    _tag_structure_role(ob)
                    created_objs.append(ob)
        except Exception:
            pass

    else:  # plaza_monument
        base_sz = ctx["baseSizeM"]
        style = ctx["style"]
        with_corners = ctx["withCornerLanterns"]
        hb = base_sz * 0.5

        # 1) 两级青石须弥座基台 + 四向踏步 + 青石望柱矮栏
        stone_p.box((0.0, 0.0, 0.18), (base_sz, base_sz, 0.40), fm["plinth"])
        stone_p.box((0.0, 0.0, 0.38), (base_sz + 0.08, base_sz + 0.08, 0.08), fm["stone"])
        u_sz = max(2.2, base_sz - 0.74)
        stone_p.box((0.0, 0.0, 0.60), (u_sz, u_sz, 0.42), fm["plinth"])
        stone_p.box((0.0, 0.0, 0.82), (u_sz + 0.10, u_sz + 0.10, 0.08), fm["stone"])
        # 青石望柱与矮栏板
        rail_r = u_sz * 0.5 - 0.06
        for sx in (-1, 1):
            for sy in (-1, 1):
                stone_p.box((sx * rail_r, sy * rail_r, 1.16), (0.20, 0.20, 0.66), fm["stone"])
                stone_p.box((sx * rail_r, sy * rail_r, 1.52), (0.24, 0.24, 0.08), fm["plinth"])
        for side in (-1, 1):
            stone_p.box((0.0, side * rail_r, 1.12), (u_sz - 0.34, 0.10, 0.34), fm["plinth"])
            stone_p.box((side * rail_r, 0.0, 1.12), (0.10, u_sz - 0.34, 0.34), fm["plinth"])

        z_plat = 0.86
        if style == "cauldron":
            # 中心八角青石须弥坛 + 古铜三足大鼎（高 ~3.85m）
            _add_turned(stone_p, 0.0, 0.0, z_plat, [(0.0, 0.92), (0.18, 0.88), (0.36, 0.78), (0.48, 0.84)], fm["stone"], sides=8)
            z_ding = z_plat + 0.48
            # 三足粗壮铜鼎脚
            for k_leg in range(3):
                ang = k_leg * (2.0 * pi / 3.0) - pi * 0.5
                lx_b, ly_b = 0.56 * cos(ang), 0.56 * sin(ang)
                lx_t, ly_t = 0.46 * cos(ang), 0.46 * sin(ang)
                detail_p.rod((lx_b, ly_b, z_ding), (lx_t, ly_t, z_ding + 0.92), 0.13, fm["bronze"], end=0.16, sides=10)
            # 车削青铜大鼎腹与鎏金纹饰环
            ding_prof = [
                (0.0, 0.36), (0.16, 0.62), (0.42, 0.78), (0.76, 0.82),
                (1.06, 0.74), (1.24, 0.80), (1.36, 0.86), (1.42, 0.74),
            ]
            _add_turned(detail_p, 0.0, 0.0, z_ding + 0.72, ding_prof, fm["bronze"], sides=16)
            _add_turned(detail_p, 0.0, 0.0, z_ding + 1.48, [(0.0, 0.84), (0.12, 0.85)], fm["brass"], sides=16)
            # 双直立鼎耳
            for sx_e in (-1, 1):
                ex = sx_e * 0.78
                detail_p.box((ex, 0.0, z_ding + 2.24), (0.10, 0.28, 0.52), fm["bronze"])
                detail_p.box((ex, 0.0, z_ding + 2.48), (0.14, 0.32, 0.10), fm["brass"])
            # 鼎心微光香火炭床
            _add_turned(detail_p, 0.0, 0.0, z_ding + 2.04, [(0.0, 0.56), (0.10, 0.44), (0.15, 0.18)], fm["ember"], sides=12)
        else:  # stele
            # 功德碑：青石龟趺莲座 + 高耸风化功德碑身 + 雕龙碑额（高 ~3.92m）
            stone_p.box((0.0, 0.0, z_plat + 0.26), (1.36, 0.86, 0.52), fm["lion_stone"])
            stone_p.box((0.0, 0.0, z_plat + 0.56), (1.16, 0.66, 0.16), fm["stone"])
            stone_p.box((0.0, 0.0, z_plat + 1.68), (1.02, 0.32, 2.08), fm["lion_stone"])
            detail_p.box((0.0, -0.17, z_plat + 1.66), (0.76, 0.03, 1.66), fm["plaque"])
            for col_i in (-0.22, 0.0, 0.22):
                detail_p.box((col_i, -0.19, z_plat + 1.66), (0.09, 0.02, 1.38), fm["gold"])
            # 弧顶碑额
            stone_p.box((0.0, 0.0, z_plat + 2.84), (1.18, 0.40, 0.36), fm["stone"])
            stone_p.box((0.0, 0.0, z_plat + 3.04), (0.78, 0.34, 0.16), fm["lion_stone"])

        # 2) 四角古风六角石灯笼 + 微暖点光
        if with_corners:
            for l_idx, anchor in enumerate(meta["lanternAnchors"]):
                lx, ly, lz = anchor["_localPos"]
                # 石灯柱座 + 六角柱身 + 暖光灯室 + 六角石檐顶 + 宝顶
                _add_turned(stone_p, lx, ly, 0.42, [(0.0, 0.24), (0.14, 0.20), (0.24, 0.13), (1.10, 0.11), (1.20, 0.22)], fm["stone"], sides=6)
                _add_turned(detail_p, lx, ly, 1.62, [(0.0, 0.17), (0.36, 0.17)], fm["lantern_warm"], sides=6)
                _add_turned(stone_p, lx, ly, 1.98, [(0.0, 0.32), (0.14, 0.22), (0.28, 0.08), (0.36, 0.03)], fm["stone"], sides=6)

                light_world = xf @ Vector((lx, ly, lz))
                ldata = bpy.data.lights.new(f"{iid}_StoneLanternLight_{l_idx}", type="POINT")
                ldata.energy = 82.0 * float(anchor["intensity"])
                ldata.color = (1.0, 0.62, 0.26)
                ldata.shadow_soft_size = 0.24
                lobj = bpy.data.objects.new(f"{iid}_StoneLanternLight_{l_idx}", ldata)
                lobj.location = light_world
                col.objects.link(lobj)
                created_objs.append(lobj)

    # Flush 合批网格并全部标记 pass_role = "structure"
    for batch, obj_name, bev in (
        (stone_p, f"{iid}_FeatStone", 0.010),
        (wall_p, f"{iid}_FeatMasonry", 0.008),
        (wood_p, f"{iid}_FeatTimber", 0.005),
        (roof_p, f"{iid}_FeatRoof", 0.0),
        (detail_p, f"{iid}_FeatDetails", 0.004),
    ):
        if not batch.verts:
            continue
        ob = batch.flush(obj_name, col, bevel=bev)
        _tag_structure_role(ob)
        created_objs.append(ob)

    for lan in meta["lanternAnchors"]:
        lan.pop("_localPos", None)
        lan.pop("_isRed", None)

    meta["objects"] = created_objs
    return meta
