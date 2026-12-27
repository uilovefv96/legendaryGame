"""Legendary Online 角色模块化硬契约、外观配方校验与部件依赖反查工具（纯 Python，无 bpy 依赖）。"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

PIPELINE_DIR = Path(__file__).resolve().parent
CONTRACT_PATH = PIPELINE_DIR / "character-contract.json"
RECIPES_DIR = PIPELINE_DIR / "recipes" / "characters"
CATALOG_PATH = RECIPES_DIR / "equipment-catalog.json"
ROLES_DIR = RECIPES_DIR / "roles"

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def load_character_contract(path: Path | None = None) -> dict[str, Any]:
    target = path or CONTRACT_PATH
    data = json.loads(target.read_text(encoding="utf-8"))
    if data.get("schema") != "legendary.character.contract.v1":
        raise ValueError(f"角色契约 schema 不合法: {data.get('schema')}")
    return data


def load_equipment_catalog(path: Path | None = None) -> dict[str, Any]:
    target = path or CATALOG_PATH
    data = json.loads(target.read_text(encoding="utf-8"))
    if data.get("schema") != "legendary.equipment.catalog.v1":
        raise ValueError(f"部件目录 schema 不合法: {data.get('schema')}")
    return data


def load_role_recipe(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("schema") != "legendary.character.recipe.v1":
        raise ValueError(f"角色配方 schema 不合法 ({path.name}): {data.get('schema')}")
    return data


def load_all_role_recipes(roles_dir: Path | None = None) -> list[dict[str, Any]]:
    target = roles_dir or ROLES_DIR
    return [load_role_recipe(p) for p in sorted(target.glob("*.json"))]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def validate_catalog(
    catalog: dict[str, Any],
    contract: dict[str, Any] | None = None,
) -> list[str]:
    """校验部件目录中每件部件的槽位、骨架预设、挂点与武器族声明是否符合契约。"""
    c = contract or load_character_contract()
    errors: list[str] = []
    valid_slots = set(c["slots"]["order"])
    valid_sockets = set(c["sockets"].keys())
    valid_weapons = set(c["weaponFamilies"])
    valid_presets = set(c["bodyPresets"].keys())
    expected_rig = c["skeleton"]["rigPreset"]

    parts = catalog.get("parts")
    if not isinstance(parts, dict) or not parts:
        return ["部件目录 parts 不能为空"]

    for part_id, part in parts.items():
        if part.get("id") != part_id:
            errors.append(f"部件键与内部 id 不一致: {part_id} != {part.get('id')}")
        slot = part.get("slot")
        if slot not in valid_slots:
            errors.append(f"部件 {part_id} 槽位非法: {slot}")
        kind = part.get("kind")
        if kind not in ("base", "skinned", "socket"):
            errors.append(f"部件 {part_id} 类型非法: {kind}")
        if kind == "socket" and part.get("socket") not in valid_sockets:
            errors.append(f"刚性挂件 {part_id} 缺少合法 socket: {part.get('socket')}")
        rigs = part.get("rigPresets") or []
        if expected_rig not in rigs:
            errors.append(f"部件 {part_id} 未声明兼容契约骨架 {expected_rig}")
        body_presets = part.get("bodyPresets") or ["male_01"]
        if not isinstance(body_presets, list) or not body_presets or not set(body_presets).issubset(valid_presets):
            errors.append(f"部件 {part_id} 素体预设 bodyPresets 非法: {body_presets}")
        home_preset = part.get("homePreset")
        if home_preset is not None and home_preset not in body_presets:
            errors.append(f"部件 {part_id} homePreset({home_preset}) 必须包含在 bodyPresets({body_presets}) 中")
        wf = part.get("weaponFamily")
        if wf is not None and wf not in valid_weapons:
            errors.append(f"部件 {part_id} 武器族非法: {wf}")
        if not part.get("file"):
            errors.append(f"部件 {part_id} 缺少 file 字段")
        for occ in part.get("occludes") or []:
            if occ not in valid_slots:
                errors.append(f"部件 {part_id} 遮盖槽位非法: {occ}")
    return errors


def validate_role_recipe(
    recipe: dict[str, Any],
    catalog: dict[str, Any] | None = None,
    contract: dict[str, Any] | None = None,
    manifest: dict[str, Any] | None = None,
    fallback_manifests: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """严格校验单份角色配方；返回 errors、occludedSlots 与可选预算统计。"""
    c = contract or load_character_contract()
    cat = catalog or load_equipment_catalog()
    parts = cat["parts"]
    errors: list[str] = []

    if recipe.get("schema") != "legendary.character.recipe.v1":
        errors.append(f"配方 schema 非法: {recipe.get('schema')}")

    body_preset = recipe.get("bodyPreset")
    if body_preset not in c["bodyPresets"]:
        errors.append(f"未知素体预设 bodyPreset: {body_preset}")

    rig_preset = recipe.get("rigPreset")
    if rig_preset != c["skeleton"]["rigPreset"]:
        errors.append(f"骨架不兼容: 配方={rig_preset}，契约要求={c['skeleton']['rigPreset']}")

    weapon_family = recipe.get("weaponFamily")
    if weapon_family not in c["weaponFamilies"]:
        errors.append(f"武器族 weaponFamily 非法: {weapon_family}")

    slots = recipe.get("slots")
    if not isinstance(slots, dict):
        return {"ok": False, "errors": errors + ["缺少 slots 槽位映射"], "occludedSlots": []}

    valid_slots = set(c["slots"]["order"])
    for req_slot in c["slots"]["required"]:
        if not slots.get(req_slot):
            errors.append(f"缺少必选槽位: {req_slot}")

    equipped: dict[str, dict[str, Any]] = {}
    for slot_name, part_id in slots.items():
        if slot_name not in valid_slots:
            errors.append(f"未知槽位名: {slot_name}")
            continue
        if part_id is None:
            continue
        part = parts.get(part_id)
        if not part:
            errors.append(f"槽位 {slot_name} 引用了未知部件: {part_id}")
            continue
        if part["slot"] != slot_name:
            errors.append(f"槽位错配: 部件 {part_id} 属于 {part['slot']}，不能装进 {slot_name}")
            continue
        if rig_preset not in (part.get("rigPresets") or []):
            errors.append(f"部件 {part_id} 不兼容骨架 {rig_preset}")
        part_presets = part.get("bodyPresets") or ["male_01"]
        if body_preset in c["bodyPresets"] and body_preset not in part_presets:
            errors.append(f"素体不兼容: 部件 {part_id} 仅支持 {part_presets}，不能用于 {body_preset}")
        equipped[slot_name] = part

    # 显式部件互斥冲突检查
    equipped_ids = {p["id"] for p in equipped.values()}
    for part in equipped.values():
        for conflict_id in part.get("conflictsWith") or []:
            if conflict_id in equipped_ids:
                errors.append(f"部件冲突: {part['id']} 与 {conflict_id} 不可同时装配")

    # 武器与剑鞘武器族一致性检查
    weapon_part = equipped.get("weapon")
    sheath_part = equipped.get("sheath")
    if weapon_part:
        if weapon_part.get("weaponFamily") != weapon_family:
            errors.append(
                f"武器族冲突: 配方声明 {weapon_family}，但主手武器 {weapon_part['id']} 为 {weapon_part.get('weaponFamily')}"
            )
    elif weapon_family != "unarmed":
        errors.append(f"配方声明武器族 {weapon_family}，但 weapon 槽位为空")

    if sheath_part:
        sheath_wf = sheath_part.get("weaponFamily")
        if weapon_part and sheath_wf != weapon_part.get("weaponFamily"):
            errors.append(
                f"刀剑与鞘不匹配: 主手 {weapon_part['id']}({weapon_part.get('weaponFamily')}) 与鞘 {sheath_part['id']}({sheath_wf}) 冲突"
            )
        elif not weapon_part and sheath_wf != weapon_family:
            errors.append(f"佩鞘 {sheath_part['id']}({sheath_wf}) 与空手/武器族 {weapon_family} 冲突")

    # 染色通道格式检查
    dye = recipe.get("dye") or {}
    if not isinstance(dye, dict):
        errors.append("dye 必须为键值对对象")
    else:
        for ch, val in dye.items():
            if not isinstance(val, str) or not HEX_COLOR_RE.match(val):
                errors.append(f"染色通道 {ch} 颜色值非法（需 #RRGGBB）: {val}")

    # 计算遮盖槽位（如戴斗笠/铁盔时自动隐藏头发）
    occluded: set[str] = set()
    for part in equipped.values():
        for occ in part.get("occludes") or []:
            occluded.add(occ)

    budget_report: dict[str, Any] | None = None
    if manifest and isinstance(manifest.get("parts"), dict):
        total_bytes = 0
        total_tris = 0
        for slot_name, part in equipped.items():
            if slot_name in occluded:
                continue
            info = manifest["parts"].get(part["id"])
            if not info and part.get("kind") == "socket" and fallback_manifests:
                for fb in fallback_manifests:
                    if isinstance(fb.get("parts"), dict) and part["id"] in fb["parts"]:
                        info = fb["parts"][part["id"]]
                        break
            if not info:
                errors.append(f"导出清单缺少部件统计: {part['id']}")
                continue
            total_bytes += int(info.get("bytes", 0))
            total_tris += int(info.get("triangles", 0))
        max_bytes = int(c["budgets"]["maxCombinedGameBytes"])
        max_tris = int(c["budgets"]["maxCombinedTriangles"])
        if total_bytes > max_bytes:
            errors.append(f"组合总字节超限: {total_bytes} > {max_bytes}")
        if total_tris > max_tris:
            errors.append(f"组合总三角面超限: {total_tris} > {max_tris}")
        budget_report = {
            "totalBytes": total_bytes,
            "maxBytes": max_bytes,
            "totalTriangles": total_tris,
            "maxTriangles": max_tris,
        }

    return {
        "ok": len(errors) == 0,
        "errors": errors,
        "occludedSlots": sorted(occluded),
        "budget": budget_report,
    }


def find_roles_using_part(part_id: str, roles: list[dict[str, Any]] | None = None) -> list[str]:
    """按部件 ID 反查所有引用该部件的角色配方 ID（用于部件变更影响评估）。"""
    all_roles = roles if roles is not None else load_all_role_recipes()
    hits: list[str] = []
    for role in all_roles:
        slots = role.get("slots") or {}
        if part_id in slots.values():
            hits.append(str(role.get("id")))
    return sorted(hits)
