"""Legendary Online 角色硬契约、模块化部件目录与五套外观配方单元测试。"""
from __future__ import annotations

import copy
import json
import sys
import unittest
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from character_contract import (
    CONTRACT_PATH,
    ROLES_DIR,
    find_roles_using_part,
    load_all_role_recipes,
    load_character_contract,
    load_equipment_catalog,
    sha256_file,
    validate_catalog,
    validate_role_recipe,
)

REPO_ROOT = CONTRACT_PATH.parents[2]
MODULAR_MALE_DIR = REPO_ROOT / "game-web-client" / "visual-a01" / "modular-male-01"
MODULAR_FEMALE_DIR = REPO_ROOT / "game-web-client" / "visual-a01" / "modular-female-01"


class TestCharacterModularPipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.contract = load_character_contract()
        cls.catalog = load_equipment_catalog()
        cls.roles = load_all_role_recipes()

    def test_contract_core_invariants(self) -> None:
        self.assertEqual(self.contract["schema"], "legendary.character.contract.v1")
        self.assertEqual(self.contract["skeleton"]["rigPreset"], "game_engine")
        self.assertEqual(self.contract["skeleton"]["expectedBoneCount"], 53)
        self.assertEqual(self.contract["skeleton"]["maxSkinInfluences"], 4)
        self.assertFalse(self.contract["skeleton"]["allowUnweightedVertices"])
        self.assertEqual(self.contract["budgets"]["maxCombinedGameBytes"], 1800000)
        self.assertIn("Socket_RightHandGrip", self.contract["sockets"])
        self.assertIn("Socket_LeftWaistScabbard", self.contract["sockets"])

    def test_catalog_valid(self) -> None:
        errors = validate_catalog(self.catalog, self.contract)
        self.assertEqual(errors, [], f"部件目录校验失败: {errors}")
        self.assertGreaterEqual(len(self.catalog["parts"]), 18)

    def test_all_roles_valid(self) -> None:
        role_ids = {r["id"] for r in self.roles}
        expected = {
            "qingshan_swordsman",
            "city_guard",
            "town_villager",
            "shop_keeper",
            "road_bandit",
            "female_swordsman",
            "town_woman",
        }
        self.assertTrue(expected.issubset(role_ids), f"缺少预期角色配方: {expected - role_ids}")
        for role in self.roles:
            res = validate_role_recipe(role, self.catalog, self.contract)
            self.assertTrue(res["ok"], f"角色配方 {role['id']} 校验失败: {res['errors']}")

    def test_reject_illegal_and_preset_mismatch_recipes(self) -> None:
        base = copy.deepcopy(next(r for r in self.roles if r["id"] == "qingshan_swordsman"))

        # 1. 缺少必选 body 槽位
        r1 = copy.deepcopy(base)
        r1["slots"]["body"] = None
        self.assertFalse(validate_role_recipe(r1, self.catalog, self.contract)["ok"])

        # 2. 未知部件 ID
        r2 = copy.deepcopy(base)
        r2["slots"]["hat"] = "hat_nonexistent_v99"
        self.assertFalse(validate_role_recipe(r2, self.catalog, self.contract)["ok"])

        # 3. 槽位错配（把剑装进帽子槽）
        r3 = copy.deepcopy(base)
        r3["slots"]["hat"] = "weapon_straight_sword"
        self.assertFalse(validate_role_recipe(r3, self.catalog, self.contract)["ok"])

        # 4. 骨架不兼容
        r4 = copy.deepcopy(base)
        r4["rigPreset"] = "mixamo_incompatible"
        self.assertFalse(validate_role_recipe(r4, self.catalog, self.contract)["ok"])

        # 5. 刀剑与鞘不匹配（直剑配刀鞘）
        r5 = copy.deepcopy(base)
        r5["slots"]["sheath"] = "sheath_saber"
        res5 = validate_role_recipe(r5, self.catalog, self.contract)
        self.assertFalse(res5["ok"])
        self.assertTrue(any("刀剑与鞘不匹配" in e for e in res5["errors"]))

        # 6. 武器族声明与主手武器冲突（声明 unarmed 但装备直剑）
        r6 = copy.deepcopy(base)
        r6["weaponFamily"] = "unarmed"
        self.assertFalse(validate_role_recipe(r6, self.catalog, self.contract)["ok"])

        # 7. 非法染色色值
        r7 = copy.deepcopy(base)
        r7["dye"]["primary"] = "not-a-color"
        self.assertFalse(validate_role_recipe(r7, self.catalog, self.contract)["ok"])

        # 8. 素体预设不兼容（女性角色误穿男性专属长袍 / 男性角色误穿女性专属长袍）
        female_base = copy.deepcopy(next(r for r in self.roles if r["id"] == "female_swordsman"))
        r8 = copy.deepcopy(female_base)
        r8["slots"]["robe"] = "robe_qingshan_long"
        res8 = validate_role_recipe(r8, self.catalog, self.contract)
        self.assertFalse(res8["ok"])
        self.assertTrue(any("素体不兼容" in e for e in res8["errors"]))

        r9 = copy.deepcopy(base)
        r9["slots"]["robe"] = "robe_female_wuxia"
        res9 = validate_role_recipe(r9, self.catalog, self.contract)
        self.assertFalse(res9["ok"])
        self.assertTrue(any("素体不兼容" in e for e in res9["errors"]))

        # 9. 跨素体通用 socket 挂件兼容性（male_01 也可装备混元剑与鞘）
        r10 = copy.deepcopy(base)
        r10["slots"]["weapon"] = "weapon_hunyuan_sword"
        r10["slots"]["sheath"] = "sheath_hunyuan_sword"
        self.assertTrue(validate_role_recipe(r10, self.catalog, self.contract)["ok"])

    def test_hat_occludes_hair(self) -> None:
        guard = next(r for r in self.roles if r["id"] == "city_guard")
        res = validate_role_recipe(guard, self.catalog, self.contract)
        self.assertIn("hair", res["occludedSlots"])

        qingshan = next(r for r in self.roles if r["id"] == "qingshan_swordsman")
        res_q = validate_role_recipe(qingshan, self.catalog, self.contract)
        self.assertEqual(res_q["occludedSlots"], [])

    def test_reverse_lookup_part_dependencies(self) -> None:
        self.assertEqual(len(find_roles_using_part("body_male_01", self.roles)), 6)
        self.assertEqual(
            find_roles_using_part("body_female_01", self.roles),
            ["female_swordsman", "hero_female_d3", "town_woman"],
        )
        self.assertEqual(
            find_roles_using_part("hat_bamboo_douli", self.roles),
            ["road_bandit", "town_villager"],
        )
        self.assertEqual(
            find_roles_using_part("sheath_saber", self.roles),
            ["city_guard", "road_bandit"],
        )

    def test_published_modular_manifests(self) -> None:
        manifest_dirs = [
            ("male_01", MODULAR_MALE_DIR),
            ("female_01", MODULAR_FEMALE_DIR),
        ]
        loaded: dict[str, dict] = {}
        for preset, pub_dir in manifest_dirs:
            manifest_path = pub_dir / "manifest.json"
            if not manifest_path.exists():
                self.skipTest(f"尚未导出 {manifest_path}")
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertEqual(manifest.get("schema"), "legendary.modular.manifest.v1")
            self.assertEqual(manifest.get("bodyPreset"), preset)
            self.assertEqual(manifest.get("boneCount"), self.contract["skeleton"]["expectedBoneCount"])
            for part_id, meta in manifest["parts"].items():
                glb_path = pub_dir / meta["file"]
                self.assertTrue(glb_path.exists(), f"缺少已发布部件文件: {glb_path}")
                self.assertEqual(sha256_file(glb_path), meta["sha256"], f"部件校验摘要不匹配: {part_id}")
                limit = (
                    self.contract["budgets"]["maxCombinedGameBytes"]
                    if meta.get("kind") == "base"
                    else self.contract["budgets"]["maxPartBytes"]
                )
                self.assertLessEqual(meta["bytes"], limit, f"部件 {part_id} 字节超限")
            loaded[preset] = manifest

        for preset, manifest in loaded.items():
            fallbacks = [m for k, m in loaded.items() if k != preset]
            for role in [r for r in self.roles if r["bodyPreset"] == preset]:
                res = validate_role_recipe(
                    role,
                    self.catalog,
                    self.contract,
                    manifest=manifest,
                    fallback_manifests=fallbacks,
                )
                self.assertTrue(res["ok"], f"角色 {role['id']} 实测预算/清单校验失败: {res['errors']}")
                self.assertLessEqual(res["budget"]["totalBytes"], self.contract["budgets"]["maxCombinedGameBytes"])
                self.assertLessEqual(res["budget"]["totalTriangles"], self.contract["budgets"]["maxCombinedTriangles"])


if __name__ == "__main__":
    unittest.main()
