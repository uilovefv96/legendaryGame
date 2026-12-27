"""Legendary Online 阶段 3 城郊总图（B00～B01）空间、桥洞畅通与跨区零重叠单测（纯 Python，零 Blender 依赖）。"""
from __future__ import annotations

import json
import math
import sys
import unittest
from collections import deque
from pathlib import Path
from typing import Any

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from build_region import collect_region_feature_specs  # noqa: E402
from kit.building_kit import (  # noqa: E402
    derive_building_metadata,
    derive_city_feature_metadata,
    load_building_catalog,
    load_building_recipe,
    validate_building_recipe,
)
from kit.contract import get_contract_metrics, load_contract  # noqa: E402
from test_city_atlas import _point_in_convex_poly, _sat_polygons_overlap, _segment_clear  # noqa: E402

RECIPES_DIR = PIPELINE_DIR / "recipes"
SUBURB_ATLAS_PATH = RECIPES_DIR / "suburb-atlas.json"
SQRT2 = math.sqrt(2.0)


class SuburbAtlasValidationTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.contract = load_contract()
        cls.metrics = get_contract_metrics(cls.contract)
        cls.catalog = load_building_catalog()
        cls.atlas = json.loads(SUBURB_ATLAS_PATH.read_text(encoding="utf-8"))
        cls.region_entries: list[dict[str, Any]] = list(cls.atlas["regions"])
        cls.region_recipes: dict[str, dict[str, Any]] = {}
        for entry in cls.region_entries:
            r_path = (RECIPES_DIR / entry["recipe"]).resolve()
            cls.region_recipes[entry["code"]] = json.loads(r_path.read_text(encoding="utf-8"))

    def _derive_region_structures(self, code: str) -> tuple[list[tuple[str, dict[str, Any]]], list[tuple[str, str, list[list[float]]]]]:
        recipe = self.region_recipes[code]
        structures: list[tuple[str, dict[str, Any]]] = []
        blocks: list[tuple[str, str, list[list[float]]]] = []

        for b_spec in recipe.get("buildings") or []:
            b_rec = load_building_recipe(b_spec["recipe"], overrides=b_spec.get("overrides") or None)
            self.assertEqual(validate_building_recipe(b_rec, self.catalog), [])
            meta = derive_building_metadata(
                b_rec,
                origin=tuple(b_spec["pos"]),
                rot_deg=float(b_spec.get("rotDeg", 0.0)),
                instance_id=b_spec["instanceId"],
                catalog=self.catalog,
            )
            structures.append((b_spec["instanceId"], meta))
            for blk in meta["footprintBlocks"]:
                blocks.append((b_spec["instanceId"], blk["id"], blk["points"]))

        for f_spec in collect_region_feature_specs(recipe):
            meta = derive_city_feature_metadata(f_spec)
            structures.append((f_spec["instanceId"], meta))
            for blk in meta["footprintBlocks"]:
                blocks.append((f_spec["instanceId"], blk["id"], blk["points"]))

        for raw_blk in recipe.get("blocks") or []:
            blocks.append((f"manual:{raw_blk['id']}", raw_blk["id"], raw_blk["points"]))

        return structures, blocks

    def test_01_suburb_atlas_2x2_grid_and_world_centers(self) -> None:
        self.assertEqual(self.atlas["schema"], "legendary.city.atlas.v1")
        grid = self.atlas["grid"]
        self.assertEqual((grid["cols"], grid["rows"], grid["totalChunks"]), (2, 2, 4))
        self.assertEqual((grid["totalWidthPx"], grid["totalHeightPx"]), (2048, 2048))

        ppm = self.metrics["px_per_meter"]
        chunk_px = self.metrics["chunk_size"]
        gx0, gy0 = grid["referenceCenterPx"]
        for entry in self.region_entries:
            g = entry["grid"]
            cx = (g["baseCol"] + g["cols"] / 2.0) * chunk_px
            cy = (g["baseRow"] + g["rows"] / 2.0) * chunk_px
            self.assertEqual(entry["atlasCenterPx"], [cx, cy])
            dpx, dpy = cx - gx0, cy - gy0
            exp_ox = dpx * SQRT2 / (2.0 * ppm) + dpy / ppm
            exp_oy = dpx * SQRT2 / (2.0 * ppm) - dpy / ppm
            self.assertAlmostEqual(entry["atlasCenterWorldM"][0], exp_ox, places=4)
            self.assertAlmostEqual(entry["atlasCenterWorldM"][1], exp_oy, places=4)

    def test_02_structures_height_and_zero_overlap_including_cross_region(self) -> None:
        max_h = self.metrics["height_max"]
        world_blocks: list[tuple[str, str, str, list[list[float]]]] = []
        for entry in self.region_entries:
            code = entry["code"]
            ox, oy = float(entry["atlasCenterWorldM"][0]), float(entry["atlasCenterWorldM"][1])
            structures, blocks = self._derive_region_structures(code)
            for iid, meta in structures:
                self.assertLessEqual(float(meta["totalHeightM"]), max_h, f"{code}/{iid} 超高")
            for i in range(len(blocks)):
                ia, ba, pa = blocks[i]
                for j in range(i + 1, len(blocks)):
                    ib, bb, pb = blocks[j]
                    if ia == ib:
                        continue
                    self.assertFalse(
                        _sat_polygons_overlap(pa, pb, pad=0.0),
                        f"{code} 内部重叠: {ba} <-> {bb}",
                    )
            for iid, bid, poly in blocks:
                world_blocks.append((code, iid, bid, [[p[0] + ox, p[1] + oy] for p in poly]))

        for i in range(len(world_blocks)):
            ca, _, ba, pa = world_blocks[i]
            for j in range(i + 1, len(world_blocks)):
                cb, _, bb, pb = world_blocks[j]
                if ca == cb:
                    continue
                self.assertFalse(
                    _sat_polygons_overlap(pa, pb, pad=0.0),
                    f"城郊合装跨区 3D 重叠: {ca}/{ba} <-> {cb}/{bb}",
                )

    def test_03_bridge_passthrough_stream_blocked_and_full_connectivity(self) -> None:
        for entry in self.region_entries:
            code = entry["code"]
            recipe = self.region_recipes[code]
            min_x, min_y, max_x, max_y = recipe["bounds"]
            structures, blocks = self._derive_region_structures(code)
            polys = [b[2] for b in blocks]

            nav_points: list[tuple[str, tuple[float, float]]] = []
            for j in recipe.get("junctions") or []:
                nav_points.append((f"junction:{j['id']}", (float(j["x"]), float(j["y"]))))
            for lm in recipe.get("landmarks") or []:
                nav_points.append((f"landmark:{lm['id']}", (float(lm["x"]), float(lm["y"]))))
            for sp in recipe.get("spawns") or []:
                nav_points.append((f"spawn:{sp['id']}", (float(sp["x"]), float(sp["y"]))))
            for _, meta in structures:
                for da in meta.get("doorAnchors") or []:
                    fp = da.get("frontPos") or [da["x"], da["y"]]
                    nav_points.append((f"door:{da['id']}", (float(fp[0]), float(fp[1]))))

            for label, pt in nav_points:
                self.assertTrue(min_x <= pt[0] <= max_x and min_y <= pt[1] <= max_y, f"{code} {label}={pt} 越界")
                for _, blk_id, poly in blocks:
                    self.assertFalse(
                        _point_in_convex_poly(pt, poly, pad=0.05),
                        f"{code} {label}={pt} 落入阻挡 {blk_id}",
                    )

            # B01 竹溪青石拱桥必须双向直通，且桥外河道不可涉水
            for f_spec in collect_region_feature_specs(recipe):
                if f_spec["kind"] == "arch_bridge":
                    f_meta = derive_city_feature_metadata(f_spec)
                    self.assertEqual(len(f_meta["doorAnchors"]), 2)
                    p_w = tuple(f_meta["doorAnchors"][0]["frontPos"])
                    p_e = tuple(f_meta["doorAnchors"][1]["frontPos"])
                    self.assertTrue(_segment_clear(p_w, p_e, polys, pad=0.12), f"{code} 拱桥 {f_spec['instanceId']} 桥面被阻挡")

            # 0.5m BFS 确认全区所有路点/地标/桥头单连通
            step = 0.5
            nx_c = int(round((max_x - min_x) / step)) + 1
            ny_c = int(round((max_y - min_y) / step)) + 1
            walk = [[True] * ny_c for _ in range(nx_c)]
            for ix in range(nx_c):
                wx = min_x + ix * step
                for iy in range(ny_c):
                    wy = min_y + iy * step
                    for poly in polys:
                        if _point_in_convex_poly((wx, wy), poly, pad=0.12):
                            walk[ix][iy] = False
                            break

            def nearest(pt: tuple[float, float]) -> tuple[int, int] | None:
                bx = max(0, min(nx_c - 1, int(round((pt[0] - min_x) / step))))
                by = max(0, min(ny_c - 1, int(round((pt[1] - min_y) / step))))
                if walk[bx][by]:
                    return (bx, by)
                for r in range(1, 4):
                    for dx in range(-r, r + 1):
                        for dy in range(-r, r + 1):
                            cx, cy = bx + dx, by + dy
                            if 0 <= cx < nx_c and 0 <= cy < ny_c and walk[cx][cy]:
                                return (cx, cy)
                return None

            mapped = [(lbl, nearest(pt)) for lbl, pt in nav_points]
            for lbl, c in mapped:
                self.assertIsNotNone(c, f"{code} {lbl} 无可行走邻格")
            start = mapped[0][1]
            visited = {start}
            q = deque([start])
            while q:
                cx, cy = q.popleft()
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                    nx_, ny_ = cx + dx, cy + dy
                    if 0 <= nx_ < nx_c and 0 <= ny_ < ny_c and walk[nx_][ny_] and (nx_, ny_) not in visited:
                        visited.add((nx_, ny_))
                        q.append((nx_, ny_))
            for lbl, c in mapped:
                self.assertIn(c, visited, f"{code} 点位 {lbl} 与主路网不连通")


if __name__ == "__main__":
    unittest.main()
