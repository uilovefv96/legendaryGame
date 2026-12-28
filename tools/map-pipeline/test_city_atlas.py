"""Legendary Online 阶段 2 大主城总图（A01～A06）与空间/连通性校验单测（纯 Python，零 Blender 依赖）。

运行方式：
  python -m unittest -v tools/map-pipeline/test_city_atlas.py
"""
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

from build_region import (  # noqa: E402
    REGION_META_SCHEMA,
    _normalize_building_derived_data,
    assemble_region_meta,
    collect_region_feature_specs,
    compute_region_render_spec,
)
from kit.building_kit import (  # noqa: E402
    derive_building_metadata,
    derive_city_feature_metadata,
    load_building_catalog,
    load_building_recipe,
    validate_building_recipe,
)
from kit.contract import (  # noqa: E402
    get_contract_metrics,
    load_contract,
    world_to_pixel,
)

RECIPES_DIR = PIPELINE_DIR / "recipes"
ATLAS_PATH = RECIPES_DIR / "city-atlas.json"
SQRT2 = math.sqrt(2.0)


def _sat_polygons_overlap(poly1: list[list[float]], poly2: list[list[float]], pad: float = 0.0) -> bool:
    """使用分离轴定理（SAT）判定两个凸多边形（支持任意旋转角）是否重叠或间距小于 pad。"""
    def _axes(poly: list[list[float]]) -> list[tuple[float, float]]:
        axes: list[tuple[float, float]] = []
        n = len(poly)
        for i in range(n):
            x1, y1 = poly[i]
            x2, y2 = poly[(i + 1) % n]
            ex, ey = x2 - x1, y2 - y1
            length = math.hypot(ex, ey)
            if length > 1e-9:
                axes.append((-ey / length, ex / length))
        return axes

    for ax, ay in _axes(poly1) + _axes(poly2):
        p1 = [x * ax + y * ay for x, y in poly1]
        p2 = [x * ax + y * ay for x, y in poly2]
        if max(p1) + pad <= min(p2) or max(p2) + pad <= min(p1):
            return False
    return True


def _point_in_convex_poly(pt: tuple[float, float], poly: list[list[float]], pad: float = 0.0) -> bool:
    """判定点是否落入凸多边形内部（或距边界 <= pad）。"""
    px, py = pt
    n = len(poly)
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    sign = 1.0 if area >= 0.0 else -1.0
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        ex, ey = x2 - x1, y2 - y1
        length = math.hypot(ex, ey)
        if length < 1e-9:
            continue
        nx, ny = (-ey / length) * sign, (ex / length) * sign
        if (px - x1) * nx + (py - y1) * ny < -pad:
            return False
    return True


def _segment_clear(
    p0: tuple[float, float],
    p1: tuple[float, float],
    polys: list[list[list[float]]],
    pad: float = 0.12,
) -> bool:
    """判定两点之间的直线路径是否全程无阻挡。"""
    dist = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    steps = max(4, int(dist / 0.25) + 1)
    for k in range(steps + 1):
        t = k / steps
        x = p0[0] + (p1[0] - p0[0]) * t
        y = p0[1] + (p1[1] - p0[1]) * t
        for poly in polys:
            if _point_in_convex_poly((x, y), poly, pad=pad):
                return False
    return True


class CityAtlasValidationTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.contract = load_contract()
        cls.metrics = get_contract_metrics(cls.contract)
        cls.catalog = load_building_catalog()
        cls.atlas = json.loads(ATLAS_PATH.read_text(encoding="utf-8"))
        cls.region_entries: list[dict[str, Any]] = list(cls.atlas["regions"])
        cls.region_recipes: dict[str, dict[str, Any]] = {}
        cls.region_paths: dict[str, Path] = {}
        for entry in cls.region_entries:
            r_path = (RECIPES_DIR / entry["recipe"]).resolve()
            cls.region_paths[entry["code"]] = r_path
            cls.region_recipes[entry["code"]] = json.loads(r_path.read_text(encoding="utf-8"))

    def _derive_region_structures(self, code: str) -> tuple[list[tuple[str, dict[str, Any]]], list[tuple[str, str, list[list[float]]]]]:
        recipe = self.region_recipes[code]
        structures: list[tuple[str, dict[str, Any]]] = []
        blocks: list[tuple[str, str, list[list[float]]]] = []

        for b_spec in recipe.get("buildings") or []:
            b_rec = load_building_recipe(b_spec["recipe"], overrides=b_spec.get("overrides") or None)
            errs = validate_building_recipe(b_rec, self.catalog)
            self.assertEqual(errs, [], f"{code}/{b_spec['instanceId']} 建筑配方校验失败: {errs}")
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

        return structures, blocks

    def test_01_atlas_4x3_grid_coverage_and_exact_world_centers(self) -> None:
        """city-atlas.json 的 6 个区域必须严丝合缝覆盖 4×3 共 12 个 1024 块，零重叠、零空洞，且中心坐标精确匹配契约反投影。"""
        self.assertEqual(self.atlas["schema"], "legendary.city.atlas.v1")
        grid = self.atlas["grid"]
        self.assertEqual((grid["cols"], grid["rows"]), (4, 3))
        self.assertEqual(grid["chunkSizePx"], self.metrics["chunk_size"])
        self.assertEqual(grid["totalChunks"], 12)
        self.assertEqual((grid["totalWidthPx"], grid["totalHeightPx"]), (4096, 3072))

        codes = [e["code"] for e in self.region_entries]
        self.assertEqual(sorted(codes), ["A01", "A02", "A03", "A04", "A05", "A06"])

        covered: dict[tuple[int, int], str] = {}
        ppm = self.metrics["px_per_meter"]
        chunk_px = self.metrics["chunk_size"]
        gx0, gy0 = grid["referenceCenterPx"]

        for entry in self.region_entries:
            code = entry["code"]
            g = entry["grid"]
            base_col, base_row, cols, rows = g["baseCol"], g["baseRow"], g["cols"], g["rows"]
            self.assertEqual((cols, rows), (2, 1), f"{code} 应为 2×1 区域")

            # 1) 4×3 块覆盖零重叠
            for dr in range(rows):
                for dc in range(cols):
                    cell = (base_col + dc, base_row + dr)
                    self.assertNotIn(cell, covered, f"网格单元 {cell} 被 {covered.get(cell)} 与 {code} 重复覆盖")
                    covered[cell] = code

            # 2) 精确像素边界与反投影世界中心校验
            cx = (base_col + cols / 2.0) * chunk_px
            cy = (base_row + rows / 2.0) * chunk_px
            self.assertEqual(entry["atlasCenterPx"], [cx, cy])
            self.assertEqual(
                entry["pixelBounds"],
                [base_col * chunk_px, base_row * chunk_px, (base_col + cols) * chunk_px, (base_row + rows) * chunk_px],
            )
            dpx = cx - gx0
            dpy = cy - gy0
            exp_ox = dpx * SQRT2 / (2.0 * ppm) + dpy / ppm
            exp_oy = dpx * SQRT2 / (2.0 * ppm) - dpy / ppm
            got_ox, got_oy = entry["atlasCenterWorldM"]
            self.assertAlmostEqual(got_ox, exp_ox, places=4, msg=f"{code} atlasCenterWorldM.x 反投影偏差")
            self.assertAlmostEqual(got_oy, exp_oy, places=4, msg=f"{code} atlasCenterWorldM.y 反投影偏差")

            # 3) 对应区域配方与总图元信息完全一致
            recipe = self.region_recipes[code]
            self.assertEqual(recipe["regionId"], entry["regionId"])
            self.assertEqual(recipe["biome"], "city-gate")
            self.assertEqual(recipe["worldOriginM"], [0.0, 0.0])
            self.assertEqual(recipe["assets"]["baseUrl"], entry["baseUrl"])
            self.assertEqual(entry["publishDir"], f"game-web-client/visual-a01/regions/{entry['slug']}")
            self.assertEqual(recipe["chunkGrid"]["baseCol"], base_col)
            self.assertEqual(recipe["chunkGrid"]["baseRow"], base_row)
            self.assertEqual(recipe["chunkGrid"]["cols"], cols)
            self.assertEqual(recipe["chunkGrid"]["rows"], rows)
            self.assertEqual(recipe["chunkGrid"]["chunkSizePx"], chunk_px)
            self.assertEqual(recipe["chunkGrid"]["overlapPx"], 64)
            base_sz = recipe["ground"]["baseSizeM"]
            self.assertGreaterEqual(base_sz[0], 72.0)
            self.assertGreaterEqual(base_sz[1], 72.0)

        # 确认 4×3 = 12 个分块无任何空洞
        expected_cells = {(c, r) for c in range(4) for r in range(3)}
        self.assertEqual(set(covered.keys()), expected_cells, "4×3 大主城网格存在未覆盖空洞")

        # 确认全部跨区连接引用的边界路点真实存在
        for conn in self.atlas["connections"]:
            for side in ("from", "to"):
                ref = conn[side]
                r_code = ref["region"]
                j_id = ref["junctionId"]
                j_ids = {j["id"] for j in self.region_recipes[r_code].get("junctions") or []}
                self.assertIn(j_id, j_ids, f"跨区连接 {conn['id']} 引用的路点 {r_code}.{j_id} 不存在")

    def test_02_buildings_and_features_valid_height_and_zero_overlap(self) -> None:
        """6 个区域所有建筑与地标必须通过配方校验、高度 <= 12m，且任意两个实体的 footprintBlocks 互不重叠。"""
        max_h = self.metrics["height_max"]
        all_building_recipes_used: set[str] = set()
        all_feature_kinds_used: set[str] = set()

        for entry in self.region_entries:
            code = entry["code"]
            recipe = self.region_recipes[code]
            for b in recipe.get("buildings") or []:
                all_building_recipes_used.add(b["recipe"])
            for f in collect_region_feature_specs(recipe):
                all_feature_kinds_used.add(f["kind"])

            structures, blocks = self._derive_region_structures(code)
            self.assertGreaterEqual(len(structures), 3, f"{code} 场景建筑与地标数量过少")

            for iid, meta in structures:
                self.assertLessEqual(
                    float(meta["totalHeightM"]),
                    max_h,
                    f"{code}/{iid} 总高 {meta['totalHeightM']}m 超过契约上限 {max_h}m",
                )

            # 任意不同实例的占地多边形两两 SAT 零重叠校验
            for i in range(len(blocks)):
                iid_a, blk_a, poly_a = blocks[i]
                for j in range(i + 1, len(blocks)):
                    iid_b, blk_b, poly_b = blocks[j]
                    if iid_a == iid_b:
                        continue
                    self.assertFalse(
                        _sat_polygons_overlap(poly_a, poly_b, pad=0.0),
                        f"{code} 中 {blk_a} 与 {blk_b} 发生实体占地重叠",
                    )

        # 验证 7 种建筑配方与 5 种核心公共地标（及新增古槐地标 ancient_tree）均已在 A01～A06 全城实装覆盖
        expected_buildings = {
            "minju_courtyard",
            "yaopu_shop",
            "kezhan_inn",
            "tiejiangpu_forge",
            "zahuopu_shop",
            "qianzhuang_bank",
            "chaguan_shop",
        }
        expected_features = {
            "city_gate_fortress",
            "archway_paifang",
            "market_stall",
            "courtyard_wall",
            "plaza_monument",
            "ancient_tree",
        }
        self.assertEqual(all_building_recipes_used, expected_buildings)
        self.assertTrue(
            expected_features.issubset(all_feature_kinds_used),
            f"缺少核心主城地标类型: {expected_features - all_feature_kinds_used}",
        )

    def test_03_points_walkable_gates_passthrough_and_full_connectivity(self) -> None:
        """每区所有路点/地标/刷怪点/门前停靠点均在 bounds 内且不落入任何阻挡，城门洞与牌坊畅通，且全区单连通可达。"""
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
            for iid, meta in structures:
                for da in meta.get("doorAnchors") or []:
                    fp = da.get("frontPos") or [da["outsideX"], da["outsideY"]]
                    nav_points.append((f"door:{da['id']}", (float(fp[0]), float(fp[1]))))

            # 1) 逐点检查 bounds 内 + 严格不落入任何阻挡多边形
            for label, pt in nav_points:
                self.assertTrue(
                    min_x <= pt[0] <= max_x and min_y <= pt[1] <= max_y,
                    f"{code} 点位 {label}={pt} 超出区域 bounds={recipe['bounds']}",
                )
                for _, blk_id, poly in blocks:
                    self.assertFalse(
                        _point_in_convex_poly(pt, poly, pad=0.05),
                        f"{code} 点位 {label}={pt} 落入阻挡 {blk_id} 内",
                    )

            # 2) 城门洞（A01）、牌坊中门（A03）与带门院墙（A01/A06）双向穿行直通验证
            for f_spec in collect_region_feature_specs(recipe):
                kind = f_spec["kind"]
                if kind in ("city_gate_fortress", "archway_paifang") or (
                    kind == "courtyard_wall" and float(f_spec["params"].get("gateWidthM", 0.0)) > 0.0
                ):
                    f_meta = derive_city_feature_metadata(f_spec)
                    self.assertEqual(len(f_meta["doorAnchors"]), 2)
                    p_a = tuple(f_meta["doorAnchors"][0]["frontPos"])
                    p_b = tuple(f_meta["doorAnchors"][1]["frontPos"])
                    center = (0.5 * (p_a[0] + p_b[0]), 0.5 * (p_a[1] + p_b[1]))
                    for _, blk_id, poly in blocks:
                        self.assertFalse(
                            _point_in_convex_poly(center, poly, pad=0.20),
                            f"{code} 通行地标 {f_spec['instanceId']} 门洞中心 {center} 被 {blk_id} 堵塞",
                        )
                    self.assertTrue(
                        _segment_clear(p_a, p_b, polys, pad=0.15),
                        f"{code} 通行地标 {f_spec['instanceId']} 南北门外点 {p_a} -> {p_b} 未保持畅通",
                    )

            # 3) 0.5m 栅格 BFS 全区连通性校验（确保全部路点/门前点/地标/刷怪点互达）
            step = 0.5
            nx_cells = int(round((max_x - min_x) / step)) + 1
            ny_cells = int(round((max_y - min_y) / step)) + 1
            walkable = [[True] * ny_cells for _ in range(nx_cells)]
            for ix in range(nx_cells):
                wx = min_x + ix * step
                for iy in range(ny_cells):
                    wy = min_y + iy * step
                    for poly in polys:
                        if _point_in_convex_poly((wx, wy), poly, pad=0.12):
                            walkable[ix][iy] = False
                            break

            def _nearest_walkable_cell(pt: tuple[float, float]) -> tuple[int, int] | None:
                bx = max(0, min(nx_cells - 1, int(round((pt[0] - min_x) / step))))
                by = max(0, min(ny_cells - 1, int(round((pt[1] - min_y) / step))))
                if walkable[bx][by]:
                    return (bx, by)
                for r in range(1, 4):
                    for dx in range(-r, r + 1):
                        for dy in range(-r, r + 1):
                            cx, cy = bx + dx, by + dy
                            if 0 <= cx < nx_cells and 0 <= cy < ny_cells and walkable[cx][cy]:
                                return (cx, cy)
                return None

            mapped_cells: list[tuple[str, tuple[int, int]]] = []
            for label, pt in nav_points:
                cell = _nearest_walkable_cell(pt)
                self.assertIsNotNone(cell, f"{code} 点位 {label}={pt} 周围无可行走栅格")
                mapped_cells.append((label, cell))  # type: ignore[arg-type]

            start_cell = mapped_cells[0][1]
            visited = {start_cell}
            queue = deque([start_cell])
            while queue:
                cx, cy = queue.popleft()
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                    nx_, ny_ = cx + dx, cy + dy
                    if 0 <= nx_ < nx_cells and 0 <= ny_ < ny_cells and walkable[nx_][ny_] and (nx_, ny_) not in visited:
                        visited.add((nx_, ny_))
                        queue.append((nx_, ny_))

            for label, cell in mapped_cells:
                self.assertIn(cell, visited, f"{code} 点位 {label} 与区域主路网不连通（形成孤岛）")

    def test_04_all_structures_within_2048x1024_safe_viewport(self) -> None:
        """校验建筑与地标的 2048×1024 画幅投影：未启用自然延展出画的区域严格落在安全区内；启用 allowViewportBleed 的延展围合构图（如 A01）确保结构与画幅有效相交、不跑飞失踪。"""
        ppm = self.metrics["px_per_meter"]
        for entry in self.region_entries:
            code = entry["code"]
            recipe = self.region_recipes[code]
            origin = (float(recipe["worldOriginM"][0]), float(recipe["worldOriginM"][1]))
            aim_h = float(recipe.get("aimHeightM", 0.8))
            region_bleed = bool(recipe.get("allowViewportBleed", False))
            structures, _ = self._derive_region_structures(code)

            for iid, meta in structures:
                eb = meta["eaveBounds"]
                if region_bleed:
                    # 自然延展出画模式（对标 A01-v1.png 消除孤岛沙盘感）：验证其 3D 包围盒投影与 2048×1024 画幅有实质相交
                    proj_pts = [
                        world_to_pixel((corner[0], corner[1]), origin, 2048, 1024, aim_h, self.contract)
                        for corner in eb["corners"]
                    ]
                    min_px = min(p[0] for p in proj_pts)
                    max_px = max(p[0] for p in proj_pts)
                    min_py = min(p[1] for p in proj_pts) - (float(meta["totalHeightM"]) - aim_h) * ppm / SQRT2
                    max_py = max(p[1] for p in proj_pts)
                    self.assertTrue(
                        max_px >= 0.0 and min_px <= 2048.0 and max_py >= 0.0 and min_py <= 1024.0,
                        f"{code}/{iid} 投影包围盒 ([{min_px:.1f},{max_px:.1f}] x [{min_py:.1f},{max_py:.1f}]) 完全落出 2048×1024 画幅外",
                    )
                    continue

                # 1) 占地角点位于内部安全区 [120, 1928] x [100, 924]
                for blk in meta["footprintBlocks"]:
                    for pt in blk["points"]:
                        px, py = world_to_pixel((pt[0], pt[1]), origin, 2048, 1024, aim_h, self.contract)
                        self.assertTrue(
                            120.0 <= px <= 1928.0 and 100.0 <= py <= 924.0,
                            f"{code}/{iid} 占地角点 {pt} 投影 ({px:.1f}, {py:.1f}) 超出安全区",
                        )

                # 2) 屋檐外扩角点完整落在 2048×1024 画幅内 [40, 2008] x [40, 984]
                for corner in eb["corners"]:
                    px, py = world_to_pixel((corner[0], corner[1]), origin, 2048, 1024, aim_h, self.contract)
                    self.assertTrue(
                        40.0 <= px <= 2008.0 and 40.0 <= py <= 984.0,
                        f"{code}/{iid} 屋檐角点 {corner} 投影 ({px:.1f}, {py:.1f}) 跑出画幅安全区",
                    )

                # 3) 屋脊最高点投影 y >= 0（不被画幅顶边裁切）
                cx_w = 0.5 * (eb["minX"] + eb["maxX"])
                cy_w = 0.5 * (eb["minY"] + eb["maxY"])
                _, cy_px = world_to_pixel((cx_w, cy_w), origin, 2048, 1024, aim_h, self.contract)
                roof_top_y = cy_px - (float(meta["totalHeightM"]) - aim_h) * ppm / SQRT2
                self.assertGreaterEqual(
                    roof_top_y,
                    0.0,
                    f"{code}/{iid} 屋脊顶点投影 y={roof_top_y:.1f} < 0（顶部将被画幅截断）",
                )

    def test_05_build_region_feature_meta_assembly_integration(self) -> None:
        """验证 build_region.py 离线元数据装配可正确汇总 A01 城门与 A03 广场地标的阻挡、门洞、灯源与依赖。"""
        for code in ("A01", "A03"):
            recipe = self.region_recipes[code]
            r_path = self.region_paths[code]
            render_spec = compute_region_render_spec(recipe, contract=self.contract)

            b_summaries: list[dict[str, Any]] = []
            f_summaries: list[dict[str, Any]] = []
            d_blocks: list[dict[str, Any]] = []
            d_landmarks: list[dict[str, Any]] = []
            d_junctions: list[dict[str, Any]] = []
            d_atm: list[dict[str, Any]] = []
            parts_used: set[str] = set()
            b_deps: list[dict[str, Any]] = []

            for b in recipe.get("buildings") or []:
                rec = load_building_recipe(b["recipe"], b.get("overrides") or None)
                m = derive_building_metadata(rec, tuple(b["pos"]), float(b.get("rotDeg", 0.0)), b["instanceId"], self.catalog)
                parts_used.update(m["partsUsed"])
                d = _normalize_building_derived_data(b["instanceId"], b["recipe"], float(b.get("rotDeg", 0.0)), m)
                d_blocks.extend(d["blocks"])
                d_landmarks.extend(d["landmarks"])
                d_junctions.extend(d["junctions"])
                d_atm.extend(d["atmosphereZones"])
                b_summaries.append({
                    "instanceId": b["instanceId"],
                    "recipe": b["recipe"],
                    "pos": b["pos"],
                    "rotDeg": float(b.get("rotDeg", 0.0)),
                    "totalHeightM": m["totalHeightM"],
                    "eaveBounds": m["eaveBounds"],
                    "partsUsed": m["partsUsed"],
                })
                b_deps.append({
                    "recipe": b["recipe"],
                    "version": "v1",
                    "path": rec["_sourcePath"],
                    "sha256": rec["_sha256"],
                    "instances": [b["instanceId"]],
                })

            for f in collect_region_feature_specs(recipe):
                m = derive_city_feature_metadata(f)
                parts_used.update(m["partsUsed"])
                d = _normalize_building_derived_data(f["instanceId"], f"feature:{f['kind']}", float(f["rotDeg"]), m)
                d_blocks.extend(d["blocks"])
                d_landmarks.extend(d["landmarks"])
                d_junctions.extend(d["junctions"])
                d_atm.extend(d["atmosphereZones"])
                f_summaries.append({
                    "instanceId": f["instanceId"],
                    "kind": f["kind"],
                    "name": f.get("name") or f["kind"],
                    "pos": f["pos"],
                    "rotDeg": float(f["rotDeg"]),
                    "params": f["params"],
                    "totalHeightM": m["totalHeightM"],
                    "eaveBounds": m["eaveBounds"],
                    "partsUsed": m["partsUsed"],
                })

            meta = assemble_region_meta(
                recipe=recipe,
                recipe_path=r_path,
                render_spec=render_spec,
                building_summaries=b_summaries,
                feature_summaries=f_summaries,
                derived_blocks=d_blocks,
                derived_landmarks=d_landmarks,
                derived_junctions=d_junctions,
                derived_atmosphere=d_atm,
                building_recipe_deps=b_deps,
                parts_used=parts_used,
                sliced_package=None,
                with_mannequin=False,
                contract=self.contract,
            )
            self.assertEqual(meta["schema"], REGION_META_SCHEMA)
            self.assertEqual(meta["assets"]["baseUrl"], recipe["assets"]["baseUrl"])
            self.assertEqual(len(meta["features"]), len(f_summaries))
            self.assertGreaterEqual(len(meta["blocks"]), len(d_blocks))
            self.assertGreaterEqual(len(meta["atmosphereZones"]), 2)
            self.assertGreaterEqual(len(meta["dependencies"]["features"]), len(f_summaries))
            self.assertIn(f"feature:{f_summaries[0]['kind']}", meta["dependencies"]["partsUsed"])

    def test_06_unified_atlas_zero_cross_region_3d_overlap(self) -> None:
        """整城连续 3D 合烘校验：6 个区域按 atlasCenterWorldM 放入统一世界后，跨区建筑/地标实体两两零 SAT 重叠。"""
        world_blocks: list[tuple[str, str, list[list[float]]]] = []
        for entry in self.region_entries:
            code = entry["code"]
            ox, oy = float(entry["atlasCenterWorldM"][0]), float(entry["atlasCenterWorldM"][1])
            _, blocks = self._derive_region_structures(code)
            for _, blk_id, poly in blocks:
                world_blocks.append((code, blk_id, [[p[0] + ox, p[1] + oy] for p in poly]))

        for i in range(len(world_blocks)):
            code_a, blk_a, poly_a = world_blocks[i]
            for j in range(i + 1, len(world_blocks)):
                code_b, blk_b, poly_b = world_blocks[j]
                if code_a == code_b:
                    continue
                self.assertFalse(
                    _sat_polygons_overlap(poly_a, poly_b, pad=0.0),
                    f"整城合装跨区 3D 重叠: {code_a}/{blk_a} <-> {code_b}/{blk_b}",
                )


if __name__ == "__main__":
    unittest.main()
