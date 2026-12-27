"""Legendary Online 通用动作契约、商用许可防火墙与导出清单单元测试。"""
from __future__ import annotations

import copy
import json
import sys
import unittest
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from motion_contract import (  # noqa: E402
    CONTRACT_PATH,
    WUXIA_DIR,
    check_commercial_license,
    load_all_motion_recipes,
    load_character_contract,
    load_motion_contract,
    sha256_file,
    validate_motion_recipe,
)

REPO_ROOT = CONTRACT_PATH.parents[2]
MOTIONS_PUB_DIR = REPO_ROOT / "game-web-client" / "visual-a01" / "motions-male-01"


class TestMotionPipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.contract = load_motion_contract()
        cls.char_contract = load_character_contract()
        cls.recipes = load_all_motion_recipes()

    def test_contract_mappings_match_character_53_bones(self) -> None:
        required = set(self.char_contract["skeleton"]["requiredBones"])
        for rig_name, mapping in self.contract["sourceRigMappings"].items():
            mapped_targets = set(mapping.values())
            for core_bone in ("pelvis", "spine_01", "head", "upperarm_r", "lowerarm_r", "hand_r", "thigh_l", "calf_l", "foot_l"):
                self.assertIn(core_bone, mapped_targets, f"映射表 {rig_name} 缺少核心骨 {core_bone}")
            self.assertTrue(mapped_targets.issubset(required), f"映射表 {rig_name} 包含未登记骨名")

    def test_commercial_license_firewall(self) -> None:
        self.assertEqual(check_commercial_license("Apache-2.0", "video2mocap GEM-X SOMA-X", "commercial", self.contract), [])
        self.assertEqual(check_commercial_license("CC0-1.0", "Quaternius UAL2", "commercial", self.contract), [])
        self.assertEqual(check_commercial_license("Original", "Legendary Studio", "commercial", self.contract), [])

        # 非商用 SMPL / GVHMR 权重必须被商用模式拦截
        errs_gvhmr = check_commercial_license("MIT", "GVHMR SMPL-H prototype", "commercial", self.contract)
        self.assertTrue(len(errs_gvhmr) > 0)
        # 显式标为 research-only 时允许用于研发原型对照
        self.assertEqual(check_commercial_license("MIT", "GVHMR SMPL-H prototype", "research-only", self.contract), [])

    def test_all_motion_recipes_valid(self) -> None:
        self.assertGreaterEqual(len(self.recipes), 8)
        ids = set()
        for r in self.recipes:
            errs = validate_motion_recipe(r, self.contract, self.char_contract)
            self.assertEqual(errs, [], f"动作配方 {r.get('motionId')} 校验失败: {errs}")
            ids.add(r["motionId"])
        for must_have in ("liuyun.fuyun.v2", "liuyun.chuanlin.v2", "liuyun.huifeng.v2", "yanling.pojun.v1", "yanling.zhanlang.v1"):
            self.assertIn(must_have, ids)

    def test_reject_invalid_motion_recipe(self) -> None:
        sample = copy.deepcopy(self.recipes[0])
        bad_time = copy.deepcopy(sample)
        bad_time["events"]["cancelWindowStart"] = 0.2
        bad_time["events"]["contactPhase"] = 0.5
        self.assertTrue(len(validate_motion_recipe(bad_time, self.contract, self.char_contract)) > 0)

        bad_rig = copy.deepcopy(sample)
        bad_rig["rigPreset"] = "old_17_bones"
        self.assertTrue(len(validate_motion_recipe(bad_rig, self.contract, self.char_contract)) > 0)

    def test_wuxia_arts_and_vfx_tables(self) -> None:
        vfx = json.loads((WUXIA_DIR / "vfx-presets.json").read_text(encoding="utf-8"))
        arts = json.loads((WUXIA_DIR / "wuxia-arts.json").read_text(encoding="utf-8"))
        self.assertEqual(vfx["schema"], "legendary.vfx.presets.v1")
        self.assertEqual(arts["schema"], "legendary.wuxia.arts.v1")
        motion_ids = {r["motionId"] for r in self.recipes}
        preset_ids = set(vfx["presets"].keys())
        for art in arts["arts"].values():
            for move in art["moves"]:
                self.assertIn(move["motionId"], motion_ids)
                self.assertIn(move["vfxPresetId"], preset_ids)

    def test_published_motions_manifest_if_present(self) -> None:
        manifest_path = MOTIONS_PUB_DIR / "manifest.json"
        if not manifest_path.exists():
            self.skipTest("尚未烘焙 motions-male-01/manifest.json")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(manifest["schema"], "legendary.motion.manifest.v1")
        for mid, entry in manifest["clips"].items():
            p = MOTIONS_PUB_DIR / entry["file"]
            self.assertTrue(p.exists(), f"缺少动作轨道: {p}")
            self.assertEqual(sha256_file(p), entry["sha256"], f"摘要不匹配: {mid}")
            self.assertTrue(entry["qa"]["passed"], f"动作 {mid} 未通过定量质检: {entry['qa']}")


if __name__ == "__main__":
    unittest.main()
