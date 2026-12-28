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

from kit.assets_root import ASSETS_ROOT  # noqa: E402
from kit.building_kit import (  # noqa: E402
    CITY_FEATURE_KINDS,
    REGIONS_DIR,
    compute_building_metrics,
    derive_building_metadata,
    derive_city_feature_metadata,
    find_recipes_using_part,
    load_building_catalog,
    load_building_recipe,
    validate_building_recipe,
)


def _point_in_rect_poly(px: float, py: float, points: list[list[float]]) -> bool:
    """通用 2D 多边形包含判定（支持旋转矩形与边界判定）。"""
    n = len(points)
    if n < 3:
        return False
    eps = 1e-6
    # 先检查点是否落在任意边上
    for i in range(n):
        x1, y1 = points[i]
        x2, y2 = points[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        cross = abs((px - x1) * dy - (py - y1) * dx)
        if cross <= eps * max(1.0, (dx * dx + dy * dy) ** 0.5):
            if min(x1, x2) - eps <= px <= max(x1, x2) + eps and min(y1, y2) - eps <= py <= max(y1, y2) + eps:
                return True
    # 射线法判定内部
    inside = False
    j = n - 1
    for i in range(n):
        xi, yi = points[i]
        xj, yj = points[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


class BuildingRecipesTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.catalog = load_building_catalog()
        cls.contract = json.loads((PIPELINE_DIR / "world-contract.json").read_text(encoding="utf-8"))

    def test_01_catalog_and_all_seven_city_recipes_are_valid(self) -> None:
        """catalog.json 部件/材质预设完整，且全部 7 栋主城建筑配方均通过校验且总高 <= 11.5m。"""
        parts = self.catalog.get("parts", {})
        self.assertGreaterEqual(len(parts), 23, "标准件目录应包含完整的台基/柱网/槽位/二层/屋顶/招牌/挂件")
        categories = {entry["category"] for entry in parts.values()}
        for required_cat in ("plinth", "bay_frame", "facade_slot", "upper_story", "roof", "signage", "prop_attach"):
            self.assertIn(required_cat, categories)

        # 核对新增材质预设与专属槽位/挂件均已注册
        for preset_id in ("jiangnan_grey_brick", "old_timber_shop", "inn_dark_lacquer", "forge_soot_brick", "bank_noble_stone"):
            self.assertIn(preset_id, self.catalog["materialPresets"])
        for part_id in (
            "forge_open_hearth",
            "bank_barred_window",
            "bank_grand_gate",
            "sign_banner_forge",
            "sign_banner_tea",
            "sign_plaque_vertical",
            "prop_weapon_rack",
            "prop_anvil_bellows",
        ):
            self.assertIn(part_id, parts)

        # 若本地 Poly Haven CC0 注册表存在，核对所有 materialPresets 引用的 textureId 均为真实贴图 ID
        registry_path = (ASSETS_ROOT / "environments" / "polyhaven" / "registry.json")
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
            "tiejiangpu_forge": (5.0, 6.6),
            "zahuopu_shop": (4.8, 6.2),
            "qianzhuang_bank": (8.5, 9.5),
            "chaguan_shop": (5.0, 6.4),
        }
        max_contract_h = float(self.contract["heightMap"]["maxM"])
        max_building_h = float(self.catalog["limits"]["maxTotalHeightM"])

        for recipe_id, (h_lo, h_hi) in expected_heights.items():
            recipe = load_building_recipe(recipe_id)
            self.assertTrue(recipe["_sourcePath"].endswith(f"{recipe_id}.json"))
            self.assertEqual(len(recipe["_sha256"]), 64)
            errors = validate_building_recipe(recipe, self.catalog)
            self.assertEqual(errors, [], f"{recipe_id} 应通过校验，实际报错: {errors}")

            metrics = compute_building_metrics(recipe, self.catalog)
            self.assertGreaterEqual(metrics["totalHeightM"], h_lo)
            self.assertLessEqual(metrics["totalHeightM"], h_hi)
            self.assertLessEqual(metrics["totalHeightM"], max_building_h)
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
        # 5 栋建筑使用了 lattice_window
        res_win = find_recipes_using_part("lattice_window")
        self.assertEqual(
            res_win["buildingRecipes"],
            ["chaguan_shop", "kezhan_inn", "minju_courtyard", "yaopu_shop", "zahuopu_shop"],
        )
        self.assertIn("workbench_street_sample", res_win["regionRecipes"])

        # 药铺、茶肆、杂货铺使用了 shop_counter_open
        res_shop = find_recipes_using_part("shop_counter_open")
        self.assertEqual(res_shop["buildingRecipes"], ["chaguan_shop", "yaopu_shop", "zahuopu_shop"])
        self.assertIn("workbench_street_sample", res_shop["regionRecipes"])
        self.assertEqual(res_shop["regionInstances"]["workbench_street_sample"], ["bldg_yaopu_01"])

        # 客栈与钱庄为双层回廊建筑，使用 upper_corridor_gallery
        res_inn = find_recipes_using_part("upper_corridor_gallery")
        self.assertEqual(res_inn["buildingRecipes"], ["kezhan_inn", "qianzhuang_bank"])
        self.assertIn("workbench_street_sample", res_inn["regionRecipes"])

        # 新增专属部件精确命中对应建筑
        self.assertEqual(find_recipes_using_part("forge_open_hearth")["buildingRecipes"], ["tiejiangpu_forge"])
        self.assertEqual(find_recipes_using_part("prop_weapon_rack")["buildingRecipes"], ["tiejiangpu_forge"])
        self.assertEqual(find_recipes_using_part("bank_grand_gate")["buildingRecipes"], ["qianzhuang_bank"])
        self.assertEqual(find_recipes_using_part("sign_plaque_vertical")["buildingRecipes"], ["qianzhuang_bank"])
        self.assertEqual(find_recipes_using_part("sign_banner_tea")["buildingRecipes"], ["chaguan_shop"])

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

    def test_06_city_features_metadata_clearance_and_heights(self) -> None:
        """验证 5 类主城地标的阻挡拆分、门洞畅通性、灯笼/门锚点结构与 <= 11.5m 高度约束。"""
        max_h = float(self.catalog["limits"]["maxTotalHeightM"])

        # 1) 古城东门：左右城墙分离阻挡 + 4.6m 门洞中心 (0, 0) 全通道畅通
        gate_meta = derive_city_feature_metadata(
            {
                "instanceId": "gate_a01_east",
                "kind": "city_gate_fortress",
                "pos": [0.0, 0.0, 0.0],
                "rotDeg": 0.0,
                "params": {},
            }
        )
        self.assertEqual(gate_meta["kind"], "city_gate_fortress")
        self.assertLessEqual(gate_meta["totalHeightM"], max_h)
        wall_ids = {b["id"] for b in gate_meta["footprintBlocks"]}
        self.assertIn("gate_a01_east:wall_left", wall_ids)
        self.assertIn("gate_a01_east:wall_right", wall_ids)
        self.assertEqual(len(gate_meta["footprintBlocks"]), 4)  # 左右城墙 + 左右石狮座
        self.assertEqual(len(gate_meta["doorAnchors"]), 2)
        self.assertEqual(len(gate_meta["lanternAnchors"]), 2)
        for pt_x, pt_y in ((0.0, 0.0), (0.0, -2.0), (0.0, 2.0), (-2.0, 0.0), (2.0, 0.0)):
            for blk in gate_meta["footprintBlocks"]:
                self.assertFalse(
                    _point_in_rect_poly(pt_x, pt_y, blk["points"]),
                    f"城门洞通行点 ({pt_x}, {pt_y}) 不应落入阻挡 {blk['id']}",
                )
        for da in gate_meta["doorAnchors"]:
            for blk in gate_meta["footprintBlocks"]:
                self.assertFalse(_point_in_rect_poly(da["outsideX"], da["outsideY"], blk["points"]))

        # 无石狮选项仅输出左右 2 段城墙
        gate_no_lion = derive_city_feature_metadata(
            {"instanceId": "gate_plain", "kind": "city_gate_fortress", "params": {"withLions": False}}
        )
        self.assertEqual(len(gate_no_lion["footprintBlocks"]), 2)

        # 2) 四柱三楼牌坊：仅 4 根柱脚小方块阻挡，主门中心 (0, 0) 与两侧偏门全畅通
        paifang_meta = derive_city_feature_metadata(
            {"instanceId": "paifang_center", "kind": "archway_paifang", "pos": [0.0, 0.0, 0.0], "rotDeg": 0.0}
        )
        self.assertLessEqual(paifang_meta["totalHeightM"], max_h)
        self.assertEqual(len(paifang_meta["footprintBlocks"]), 4)
        self.assertEqual(len(paifang_meta["doorAnchors"]), 2)
        self.assertEqual(len(paifang_meta["lanternAnchors"]), 2)
        for pt_x, pt_y in ((0.0, 0.0), (-1.4, 0.0), (1.4, 0.0), (-3.15, 0.0), (3.15, 0.0)):
            for blk in paifang_meta["footprintBlocks"]:
                self.assertFalse(
                    _point_in_rect_poly(pt_x, pt_y, blk["points"]),
                    f"牌坊通道点 ({pt_x}, {pt_y}) 不应落入柱脚阻挡 {blk['id']}",
                )

        # 3) 市集摊位：紧凑单阻挡 + 前侧互动锚点 + 4 种品类变体
        for variant in ("herbs", "cloth", "goods", "weapons"):
            stall_meta = derive_city_feature_metadata(
                {"instanceId": f"stall_{variant}", "kind": "market_stall", "params": {"variant": variant}}
            )
            self.assertLessEqual(stall_meta["totalHeightM"], max_h)
            self.assertEqual(len(stall_meta["footprintBlocks"]), 1)
            self.assertEqual(len(stall_meta["doorAnchors"]), 1)
            self.assertEqual(len(stall_meta["lanternAnchors"]), 1)
            da = stall_meta["doorAnchors"][0]
            self.assertFalse(_point_in_rect_poly(da["outsideX"], da["outsideY"], stall_meta["footprintBlocks"][0]["points"]))

        # 4) 坊墙/院墙：无门 1 段阻挡；开院门时拆为 2 段阻挡且门洞中心 (0, 0) 畅通
        wall_closed = derive_city_feature_metadata(
            {"instanceId": "wall_closed", "kind": "courtyard_wall", "params": {"lengthM": 10.0, "gateWidthM": 0.0}}
        )
        self.assertLessEqual(wall_closed["totalHeightM"], max_h)
        self.assertEqual(len(wall_closed["footprintBlocks"]), 1)
        self.assertEqual(wall_closed["doorAnchors"], [])

        wall_gated = derive_city_feature_metadata(
            {"instanceId": "wall_gated", "kind": "courtyard_wall", "params": {"lengthM": 10.0, "gateWidthM": 2.4}}
        )
        self.assertLessEqual(wall_gated["totalHeightM"], max_h)
        self.assertEqual(len(wall_gated["footprintBlocks"]), 2)
        self.assertEqual(len(wall_gated["doorAnchors"]), 2)
        for blk in wall_gated["footprintBlocks"]:
            self.assertFalse(_point_in_rect_poly(0.0, 0.0, blk["points"]), f"院门中心 (0,0) 落入阻挡 {blk['id']}")

        # 5) 中心广场纪念基台：青铜鼎与功德碑两种样式 + 中心基台阻挡 + 4 盏角石灯
        for style in ("cauldron", "stele"):
            mon_meta = derive_city_feature_metadata(
                {"instanceId": f"mon_{style}", "kind": "plaza_monument", "params": {"style": style}}
            )
            self.assertLessEqual(mon_meta["totalHeightM"], max_h)
            self.assertEqual(len(mon_meta["footprintBlocks"]), 1)
            self.assertEqual(len(mon_meta["lanternAnchors"]), 4)
            self.assertTrue(_point_in_rect_poly(0.0, 0.0, mon_meta["footprintBlocks"][0]["points"]))

        # 非法地标类型必须报错
        with self.assertRaises(ValueError):
            derive_city_feature_metadata({"instanceId": "bad", "kind": "floating_spaceship"})

    def test_07_city_features_rotation_90_degrees_syncs_blocks_and_anchors(self) -> None:
        """全部 5 类地标旋转 90° 后，阻挡多边形、门锚点与灯笼坐标均精确同步旋转。"""
        origin = [10.0, -5.0, 0.0]
        sample_params = {
            "city_gate_fortress": {"withLions": True},
            "archway_paifang": {},
            "market_stall": {"variant": "goods"},
            "courtyard_wall": {"lengthM": 10.0, "gateWidthM": 2.6},
            "plaza_monument": {"style": "cauldron"},
        }
        for kind in CITY_FEATURE_KINDS:
            base = derive_city_feature_metadata(
                {"instanceId": f"{kind}_0", "kind": kind, "pos": [0.0, 0.0, 0.0], "rotDeg": 0.0, "params": sample_params[kind]}
            )
            rot = derive_city_feature_metadata(
                {"instanceId": f"{kind}_90", "kind": kind, "pos": origin, "rotDeg": 90.0, "params": sample_params[kind]}
            )
            self.assertLessEqual(rot["totalHeightM"], 11.5)
            self.assertEqual(len(base["footprintBlocks"]), len(rot["footprintBlocks"]))

            # 校验每个多边形顶点严格满足 (x, y) -> (ox - y, oy + x)
            for blk0, blk90 in zip(base["footprintBlocks"], rot["footprintBlocks"]):
                for (x0, y0), (x90, y90) in zip(blk0["points"], blk90["points"]):
                    self.assertAlmostEqual(x90, origin[0] - y0, places=3, msg=f"{kind} 旋转 90° X 坐标不匹配")
                    self.assertAlmostEqual(y90, origin[1] + x0, places=3, msg=f"{kind} 旋转 90° Y 坐标不匹配")

            # 校验每个门锚点坐标、门外点与朝向角同步旋转 90°
            for d0, d90 in zip(base["doorAnchors"], rot["doorAnchors"]):
                self.assertAlmostEqual(d90["x"], origin[0] - d0["y"], places=3)
                self.assertAlmostEqual(d90["y"], origin[1] + d0["x"], places=3)
                self.assertAlmostEqual(d90["outsideX"], origin[0] - d0["outsideY"], places=3)
                self.assertAlmostEqual(d90["outsideY"], origin[1] + d0["outsideX"], places=3)
                self.assertAlmostEqual(d90["facingDeg"], (d0["facingDeg"] + 90.0) % 360.0, places=2)

            # 对带通透门洞的地标，确认旋转后中心原点仍完全畅通
            if kind in ("city_gate_fortress", "archway_paifang", "courtyard_wall"):
                for blk90 in rot["footprintBlocks"]:
                    self.assertFalse(
                        _point_in_rect_poly(origin[0], origin[1], blk90["points"]),
                        f"{kind} 旋转 90° 后中心门洞落入阻挡 {blk90['id']}",
                    )


if __name__ == "__main__":
    unittest.main()
