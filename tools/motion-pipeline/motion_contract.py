"""Legendary Online 通用动作契约、商用许可门禁与配方校验模块（纯 Python，无 bpy 依赖）。"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

PIPELINE_DIR = Path(__file__).resolve().parent
CONTRACT_PATH = PIPELINE_DIR / "motion-contract.json"
MOTIONS_DIR = PIPELINE_DIR / "recipes" / "motions"
WUXIA_DIR = PIPELINE_DIR / "recipes" / "wuxia"
CHAR_CONTRACT_PATH = PIPELINE_DIR.parent / "asset-pipeline" / "character-contract.json"


def load_motion_contract(path: Path | None = None) -> dict[str, Any]:
    target = path or CONTRACT_PATH
    data = json.loads(target.read_text(encoding="utf-8"))
    if data.get("schema") != "legendary.motion.contract.v1":
        raise ValueError(f"动作契约 schema 不合法: {data.get('schema')}")
    return data


def load_character_contract() -> dict[str, Any]:
    return json.loads(CHAR_CONTRACT_PATH.read_text(encoding="utf-8"))


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def check_commercial_license(
    license_id: str,
    source_label: str = "",
    usage_scope: str = "commercial",
    contract: dict[str, Any] | None = None,
) -> list[str]:
    """商用许可防火墙：默认禁止 SMPL / GVHMR / 非商用权重进入正式发布管线。"""
    c = contract or load_motion_contract()
    policy = c["licensePolicy"]
    errors: list[str] = []
    combined = f"{license_id} {source_label}".upper()

    blocked = [kw for kw in policy["commercialBlockedKeywords"] if kw.upper() in combined]
    if usage_scope == "commercial":
        if blocked:
            errors.append(f"命中商用禁用权重/许可关键词 {blocked}，仅允许标注 usageScope='research-only'")
        if license_id not in policy["commercialAllowed"]:
            errors.append(f"许可 {license_id} 不在商用白名单 {policy['commercialAllowed']} 中")
    elif usage_scope != "research-only":
        errors.append(f"非法 usageScope: {usage_scope}（仅支持 commercial | research-only）")
    return errors


def validate_motion_recipe(
    recipe: dict[str, Any],
    contract: dict[str, Any] | None = None,
    char_contract: dict[str, Any] | None = None,
) -> list[str]:
    c = contract or load_motion_contract()
    cc = char_contract or load_character_contract()
    errors: list[str] = []

    if recipe.get("schema") != "legendary.motion.recipe.v1":
        errors.append(f"动作配方 schema 非法: {recipe.get('schema')}")
    if not recipe.get("motionId"):
        errors.append("缺少 motionId")
    if recipe.get("rigPreset") != c["targetRigPreset"]:
        errors.append(f"动作目标骨架不匹配: {recipe.get('rigPreset')} != {c['targetRigPreset']}")

    valid_weapons = set(cc["weaponFamilies"]) | {"any"}
    if recipe.get("weaponFamily") not in valid_weapons:
        errors.append(f"武器族非法: {recipe.get('weaponFamily')}")

    errors.extend(
        check_commercial_license(
            str(recipe.get("license", "")),
            str(recipe.get("source", "")),
            str(recipe.get("usageScope", "commercial")),
            c,
        )
    )

    dur = float(recipe.get("durationSec", 0))
    if dur <= 0.1 or dur > 12.0:
        errors.append(f"durationSec 超出合理范围 (0.1~12s): {dur}")

    keyframes = recipe.get("keyframes")
    if not isinstance(keyframes, list) or len(keyframes) < 2:
        errors.append("keyframes 至少需要起止 2 个关键帧")
    else:
        times = [float(kf.get("t", -1)) for kf in keyframes]
        if abs(times[0]) > 1e-6 or abs(times[-1] - 1.0) > 1e-6:
            errors.append(f"keyframes 归一化时间必须从 0.0 到 1.0: got [{times[0]}, {times[-1]}]")
        if any(times[i] >= times[i + 1] for i in range(len(times) - 1)):
            errors.append("keyframes 时间必须严格递增")

    events = recipe.get("events") or {}
    contact = events.get("contactPhase")
    cancel = events.get("cancelWindowStart")
    if contact is not None:
        if not (0.0 < float(contact) < 1.0):
            errors.append(f"contactPhase 必须在 (0, 1) 内: {contact}")
        if cancel is not None and not (float(contact) < float(cancel) <= 1.0):
            errors.append(f"cancelWindowStart({cancel}) 必须大于 contactPhase({contact}) 且 <= 1.0")

    return errors


def load_all_motion_recipes(motions_dir: Path | None = None) -> list[dict[str, Any]]:
    target = motions_dir or MOTIONS_DIR
    return [json.loads(p.read_text(encoding="utf-8")) for p in sorted(target.glob("*.json"))]
