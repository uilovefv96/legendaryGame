"""主城模块化建筑配方与依赖反查纯 Python 单元测试（零 Blender/bpy 依赖）。

运行方式：
  python -m unittest tools/map-pipeline/test_building_recipes.py
"""
from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from kit.building_kit import (  # noqa: E402
    REGIONS_DIR,
    compute_building_metrics,
    derive_building_metadata,
    find_recipes_using_part,
    load_building_catalog,
    load_building_recipe,
    validate_building_recipe,
)


def _point_in_rect_poly(px: float, py: float, points: list[list[float]]) -> bool:
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return min(xs) <= px <= max(xs) and min(ys) <= py <= max(ys)


class BuildingRecipesTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.catalog = load_building_catalog()
        cls.contract = json.loads((PIPELINE_DIR / "world-contract.json").read_text(encoding="utf-8"))

    def test_01_catalog_and_three_core_recipes_are_valid(self) -> None:
        """catalog.json 部件/材质预设完整，且 3 栋主城核心建筑配方全部通过校验。"""
        parts = self.catalog.get("parts", {})
        self.assertGreaterEqual(len(parts), 15, "标准件目录应包含完整的台基/柱网/槽位/二层/屋顶/招牌/挂件")
        categories = {entry["category"] for entry in parts.values()}
        for required_cat in ("plinth", "bay_frame", "facade_slot", "upper_story", "roof", "signage", "prop_attach"):
            self.assertIn(required_cat, categories)

        # 若本地 Poly Haven CC0 注册表存在，核对所有 materialPresets 引用的 textureId 均为真实贴图 ID
        registry_path = (PIPELINE_DIR.parents[2] / "legendaryGame-assets" / "environments" / "polyhaven" / "registry.json")
        if registry_path.exists():
            reg = json.loads(registry_path.read_text(encoding="utf-8"))
            real_tex_ids = set(reg.get("textures", {}).keys())
            for preset_id, preset in self.catalog["materialPresets"].items():
                for slot_key, cfg in preset["pbrBindings"].items():
                    self.assertIn(
                        cfg["textureId"],
                        real_tex_ids,
                        f"材质预设 {preset_id}.{slot_key} 引用了不存在的 Poly Haven textureId: {cfg['textureId']}",
                    )

        expected_heights = {
            "minju_courtyard": (4.5, 6.2),
            "yaopu_shop": (5.0, 6.8),
            "kezhan_inn": (8.2, 9.5),
        }
        max_contract_h = float(self.contract["heightMap"]["maxM"])

        for recipe_id, (h_lo, h_hi) in expected_heights.items():
            recipe = load_building_recipe(recipe_id)
            self.assertTrue(recipe["_sourcePath"].endswith(f"{recipe_id}.json"))
            self.assertEqual(len(recipe["_sha256"]), 64)
            errors = validate_building_recipe(recipe, self.catalog)
            self.assertEqual(errors, [], f"{recipe_id} 应通过校验，实际报错: {errors}")

            metrics = compute_building_metrics(recipe, self.catalog)
            self.assertGreaterEqual(metrics["totalHeightM"], h_lo)
            self.assertLessEqual(metrics["totalHeightM"], h_hi)
            self.assertLessEqual(metrics["totalHeightM"], max_contract_h)

            meta = derive_building_metadata(recipe, origin=(0.0, 0.0, 0.0), rot_deg=0.0, instance_id=recipe_id)
            self.assertGreaterEqual(len(meta["doorAnchors"]), 1)
            self.assertGreaterEqual(len(meta["lanternAnchors"]), 1)
            self.assertEqual(len(meta["footprintBlocks"]), 1)
            # 验证每个门外停靠点都严格位于自身实体占地之外（门口可走）
            fp_pts = meta["footprintBlocks"][0]["points"]
            for da in meta["doorAnchors"]:
                self.assertFalse(
                    _point_in_rect_poly(da["outsideX"], da["outsideY"], fp_pts),
                    f"{recipe_id} 门外点 {da['id']} 落入自身阻挡内",
                )

    def test_02_pure_json_override_rebuilds_bay_count_and_slots(self) -> None:
        """纯修改 JSON overrides（3->4 开间 + 改门窗槽位 + 切屋顶）可通过校验并正确改变几何参数。"""
        base = load_building_recipe("yaopu_shop")
        base_metrics = compute_building_metrics(base, self.catalog)

        variant = load_building_recipe(
            "yaopu_shop",
            overrides={
                "dimensions": {"bays": 4, "bayWidthM": 2.7},
                "groundFacadeSlots": ["wall_brick", "shop_counter_open", "door_double", "lattice_window"],
                "parts": {"roof": "roof_yingshan_tiles"},
                "roofOptions": {"style": "yingshan"},
                "propPlacements": [{"partId": "prop_ceramic_jar", "slotIndex": 0, "offsetXM": 0.0, "scale": 1.0}],
            },
        )
        errors = validate_building_recipe(variant, self.catalog)
        self.assertEqual(errors, [], f"合法 JSON 变体应通过校验，实际报错: {errors}")

        var_metrics = compute_building_metrics(variant, self.catalog)
        self.assertEqual(base_metrics["bays"], 3)
        self.assertEqual(var_metrics["bays"], 4)
        self.assertAlmostEqual(base_metrics["totalWidthM"], 8.4, places=3)
        self.assertAlmostEqual(var_metrics["totalWidthM"], 10.8, places=3)
        self.assertNotEqual(base["_sha256"], variant["_sha256"])

        var_meta = derive_building_metadata(variant, origin=(2.0, 3.0, 0.0), rot_deg=90.0, instance_id="yaopu_v2")
        self.assertEqual(len(var_meta["doorAnchors"]), 2)
        # rot_deg = 90° 时正面应从局部 -Y 旋转为世界 +X（facingDeg == 0.0）
        self.assertAlmostEqual(var_meta["doorAnchors"][0]["facingDeg"], 0.0, places=2)
        self.assertGreater(var_meta["doorAnchors"][0]["outsideX"], var_meta["doorAnchors"][0]["x"])

    def test_03_illegal_recipes_are_explicitly_rejected(self) -> None:
        """门洞过窄、缺失入口、未注册部件、高度超 11.5m、槽位数不匹配、阻塞入口等非法配方必须全部拦截。"""
        # 1) 门洞净宽 < 1.4m
        narrow_door = load_building_recipe("minju_courtyard", overrides={"dimensions": {"clearDoorWidthM": 1.1}})
        errs_narrow = validate_building_recipe(narrow_door, self.catalog)
        self.assertTrue(any("1.4" in e or "门洞净宽" in e for e in errs_narrow), f"未拦截过窄门洞: {errs_narrow}")

        # 2) 门洞超过 bayWidthM - 0.5
        too_wide_door = load_building_recipe("minju_courtyard", overrides={"dimensions": {"bayWidthM": 2.4, "clearDoorWidthM": 2.1}})
        errs_wide = validate_building_recipe(too_wide_door, self.catalog)
        self.assertTrue(any("开间净余量" in e for e in errs_wide), f"未拦截超宽门洞: {errs_wide}")

        # 3) 缺失入口槽位
        no_entrance = load_building_recipe(
            "minju_courtyard",
            overrides={"groundFacadeSlots": ["wall_brick", "lattice_window", "wall_brick"]},
        )
        errs_no_door = validate_building_recipe(no_entrance, self.catalog)
        self.assertTrue(any("入口槽位" in e for e in errs_no_door), f"未拦截缺失入口: {errs_no_door}")

        # 4) 未注册部件 ID
        bad_part = load_building_recipe("yaopu_shop", overrides={"parts": {"roof": "roof_fantasy_gold_pagoda"}})
        errs_part = validate_building_recipe(bad_part, self.catalog)
        self.assertTrue(any("未在 catalog.json 注册" in e for e in errs_part), f"未拦截未知部件: {errs_part}")

        # 5) 超过 11.5m 契约高度安全线（0~12m 高度图编码）
        too_tall = load_building_recipe(
            "kezhan_inn",
            overrides={
                "dimensions": {"groundFloorHeightM": 4.2, "upperFloorHeightM": 3.5},
                "roofOptions": {"ridgeRiseM": 3.8},
            },
        )
        errs_tall = validate_building_recipe(too_tall, self.catalog)
        self.assertTrue(any("11.5" in e or "屋脊总高" in e for e in errs_tall), f"未拦截超高建筑: {errs_tall}")

        # 6) groundFacadeSlots 长度与 bays 不一致
        mismatch_slots = load_building_recipe("minju_courtyard", overrides={"dimensions": {"bays": 4}})
        errs_slots = validate_building_recipe(mismatch_slots, self.catalog)
        self.assertTrue(any("groundFacadeSlots 长度" in e for e in errs_slots), f"未拦截槽位长度不匹配: {errs_slots}")

        # 7) 墙根道具放置到入口槽位前
        blocked_door = load_building_recipe(
            "minju_courtyard",
            overrides={"propPlacements": [{"partId": "prop_ceramic_jar", "slotIndex": 1, "offsetXM": 0.0, "scale": 1.0}]},
        )
        errs_block = validate_building_recipe(blocked_door, self.catalog)
        self.assertTrue(any("阻塞门前净空" in e for e in errs_block), f"未拦截墙根道具堵门: {errs_block}")

    def test_04_find_recipes_using_part_dependency_lookup(self) -> None:
        """依赖反查能够准确找出引用指定部件的全部建筑配方和受影响的区域配方。"""
        # 三栋建筑都使用了 lattice_window
        res_win = find_recipes_using_part("lattice_window")
        self.assertEqual(res_win["buildingRecipes"], ["kezhan_inn", "minju_courtyard", "yaopu_shop"])
        self.assertIn("workbench_street_sample", res_win["regionRecipes"])

        # 只有药铺使用了 shop_counter_open
        res_shop = find_recipes_using_part("shop_counter_open")
        self.assertEqual(res_shop["buildingRecipes"], ["yaopu_shop"])
        self.assertIn("workbench_street_sample", res_shop["regionRecipes"])
        self.assertEqual(res_shop["regionInstances"]["workbench_street_sample"], ["bldg_yaopu_01"])

        # 只有客栈使用了 upper_corridor_gallery
        res_inn = find_recipes_using_part("upper_corridor_gallery")
        self.assertEqual(res_inn["buildingRecipes"], ["kezhan_inn"])
        self.assertIn("workbench_street_sample", res_inn["regionRecipes"])

        # 未被使用的假部件返回空列表
        res_none = find_recipes_using_part("part_not_used_anywhere")
        self.assertEqual(res_none["buildingRecipes"], [])
        self.assertEqual(res_none["regionRecipes"], [])

    def test_05_workbench_street_sample_region_integrity(self) -> None:
        """验证街段配方 workbench_street_sample.json 结构完整、引用有效、建筑零重叠且门口全畅通。"""
        region_path = REGIONS_DIR / "workbench_street_sample.json"
        self.assertTrue(region_path.exists(), f"未找到验证街段配方: {region_path}")
        region = json.loads(region_path.read_text(encoding="utf-8"))

        self.assertEqual(region["regionId"], "workbench_street_sample")
        self.assertEqual(region["chunkGrid"]["cols"], 2)
        self.assertEqual(region["chunkGrid"]["rows"], 1)
        self.assertEqual(region["chunkGrid"]["chunkSizePx"], self.contract["chunk"]["sizePx"])
        self.assertEqual(region["chunkGrid"]["overlapPx"], 64)

        buildings = region.get("buildings", [])
        self.assertEqual(len(buildings), 3)
        recipe_ids = [b["recipe"] for b in buildings]
        self.assertEqual(set(recipe_ids), {"minju_courtyard", "yaopu_shop", "kezhan_inn"})

        derived_list = []
        for inst in buildings:
            recipe = load_building_recipe(inst["recipe"], overrides=inst.get("overrides") or None)
            errs = validate_building_recipe(recipe, self.catalog)
            self.assertEqual(errs, [], f"区域实例 {inst['instanceId']} 配方校验失败: {errs}")
            meta = derive_building_metadata(
                recipe,
                origin=tuple(inst["pos"]),
                rot_deg=float(inst.get("rotDeg", 0.0)),
                instance_id=inst["instanceId"],
                catalog=self.catalog,
            )
            derived_list.append(meta)

        # 校验任意两栋建筑实体占地互不重叠（A/B 轴对齐包围盒分离）
        for i in range(len(derived_list)):
            pts_a = derived_list[i]["footprintBlocks"][0]["points"]
            ax0, ax1 = min(p[0] for p in pts_a), max(p[0] for p in pts_a)
            ay0, ay1 = min(p[1] for p in pts_a), max(p[1] for p in pts_a)
            for j in range(i + 1, len(derived_list)):
                pts_b = derived_list[j]["footprintBlocks"][0]["points"]
                bx0, bx1 = min(p[0] for p in pts_b), max(p[0] for p in pts_b)
                by0, by1 = min(p[1] for p in pts_b), max(p[1] for p in pts_b)
                overlap_x = min(ax1, bx1) - max(ax0, bx0)
                overlap_y = min(ay1, by1) - max(ay0, by0)
                self.assertFalse(
                    overlap_x > 0 and overlap_y > 0,
                    f"建筑 {derived_list[i]['instanceId']} 与 {derived_list[j]['instanceId']} 发生占地重叠",
                )

        # 校验所有建筑门外停靠点、路点与出生点都不落入任何建筑阻挡内
        all_footprints = [m["footprintBlocks"][0]["points"] for m in derived_list]
        for m in derived_list:
            for da in m["doorAnchors"]:
                self.assertEqual(da["frontPos"], [da["outsideX"], da["outsideY"]])
                for fp in all_footprints:
                    self.assertFalse(_point_in_rect_poly(da["outsideX"], da["outsideY"], fp))
        for pt in list(region.get("junctions", [])) + list(region.get("spawns", [])) + list(region.get("landmarks", [])):
            for fp in all_footprints:
                self.assertFalse(
                    _point_in_rect_poly(pt["x"], pt["y"], fp),
                    f"区域点位 {pt['id']} 落入建筑阻挡内",
                )


if __name__ == "__main__":
    unittest.main()
