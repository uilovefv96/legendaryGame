"""Legendary Online 地图管线 Stage 0 硬契约与切块校验单元测试（纯 Python，不依赖 Blender）。"""
from __future__ import annotations

import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from comfy_refine import (  # noqa: E402
    DEFAULT_NEGATIVE,
    export_web_package,
    resolve_positive_prompt,
    validate_denoise_values,
    validate_refine_request,
    validate_style_reference,
)
from build_region import (  # noqa: E402
    REGION_META_SCHEMA,
    _normalize_building_derived_data,
    assemble_region_meta,
    compute_region_render_spec,
)
from kit.contract import (  # noqa: E402
    CONTRACT_SCHEMA,
    get_contract_metrics,
    load_contract,
    pixel_to_world,
    sha256_file,
    slice_region_to_chunks,
    world_to_pixel,
)

# 与 game-web-client/src/editor/mapEditorModel.ts 中的 A01_CALIBRATION_ANCHORS 严格 1:1 对表
A01_CALIBRATION_ANCHORS = [
    ("青石街", (0.0, 0.0), (720.0, 392.583)),
    ("X 轴", (1.0, 0.0), (760.729, 421.383)),
    ("Y 轴", (0.0, 1.0), (760.729, 363.783)),
    ("狮前", (-1.35, 3.8), (819.787, 244.263)),
    ("门洞", (2.35, 7.15), (1106.929, 254.343)),
    ("同 Y 墙体", (0.0, 7.15), (1011.215, 186.663)),
]


class TestWorldContractAndProjection(unittest.TestCase):
    def test_load_contract_and_key_metrics(self) -> None:
        contract = load_contract()
        self.assertEqual(contract["schema"], CONTRACT_SCHEMA)

        metrics = get_contract_metrics(contract)
        self.assertEqual(metrics["euler_deg"], (45.0, 0.0, 45.0))
        self.assertAlmostEqual(metrics["px_per_meter"], 57.6, places=6)
        self.assertEqual(metrics["logic_units_per_meter"], 100)
        self.assertAlmostEqual(metrics["hero_height_m"], 1.75, places=6)
        self.assertAlmostEqual(metrics["height_min"], 0.0, places=6)
        self.assertAlmostEqual(metrics["height_max"], 12.0, places=6)
        self.assertEqual(metrics["chunk_size"], 1024)
        self.assertEqual(metrics["max_webp_bytes"], 512000)
        self.assertEqual(metrics["denoise_range"], (0.2, 0.35))
        self.assertTrue(metrics["require_style_reference"])
        self.assertTrue(metrics["strict_aspect_match"])

    def test_load_contract_rejects_invalid_schema(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "bad-contract.json"
            bad.write_text(json.dumps({"schema": "wrong.v0"}), encoding="utf-8")
            with self.assertRaises(ValueError):
                load_contract(bad)

    def test_a01_six_calibration_anchors_precision(self) -> None:
        for label, world_pt, expected_px in A01_CALIBRATION_ANCHORS:
            px, py = world_to_pixel(
                world_pt,
                origin_xy=(0.0, 0.0),
                width_px=1440,
                height_px=720,
                aim_height_m=0.8,
            )
            err = math.hypot(px - expected_px[0], py - expected_px[1])
            self.assertLess(err, 0.01, f"{label} 投影误差过大: got=({px:.4f},{py:.4f}), exp={expected_px}, err={err}")

    def test_negative_coords_and_offset_origin_round_trip(self) -> None:
        samples = [
            (0.0, 0.0),
            (-1.35, 3.8),
            (-12.75, -8.4),
            (19.25, -6.5),
            (-0.001, -0.001),
        ]
        origins = [(0.0, 0.0), (-14.5, 22.25)]
        for origin in origins:
            for pt in samples:
                px, py = world_to_pixel(pt, origin_xy=origin, width_px=2048, height_px=1024, aim_height_m=0.8)
                wx, wy = pixel_to_world((px, py), origin_xy=origin, width_px=2048, height_px=1024, aim_height_m=0.8)
                err = math.hypot(wx - pt[0], wy - pt[1])
                self.assertLess(err, 1e-6, f"往返误差超标: pt={pt}, origin={origin}, got=({wx},{wy}), err={err}")


class TestSliceRegionToChunks(unittest.TestCase):
    def test_slice_2176x1152_with_64px_overlap_into_two_1024_chunks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src_w, src_h = 2176, 1152
            overlap = 64

            # 合成带几何图案的 2176x1152 源图，并在左右分块不同位置放精确色块以验证中心裁切无拉伸
            beauty = Image.new("RGB", (src_w, src_h), (42, 54, 50))
            draw = ImageDraw.Draw(beauty)
            # 标出外圈 64px 重叠边（裁切后不应出现在 chunk 的 (0,0)）
            draw.rectangle((0, 0, src_w - 1, overlap - 1), fill=(220, 40, 40))
            # 左块中心区域标记色块，右块中心区域标记不同色块
            draw.rectangle((overlap + 100, overlap + 100, overlap + 420, overlap + 420), fill=(180, 140, 90))
            draw.rectangle((overlap + 1024 + 100, overlap + 100, overlap + 1024 + 420, overlap + 420), fill=(70, 115, 165))

            height = Image.new("L", (src_w, src_h), 12)
            h_draw = ImageDraw.Draw(height)
            h_draw.rectangle((overlap + 200, overlap + 200, overlap + 300, overlap + 300), fill=128)
            h_draw.rectangle((overlap + 1024 + 200, overlap + 200, overlap + 1024 + 300, overlap + 300), fill=210)

            light = Image.new("L", (src_w, src_h), 140)
            l_draw = ImageDraw.Draw(light)
            l_draw.rectangle((overlap + 150, overlap + 150, overlap + 350, overlap + 350), fill=95)

            b_path = root / "beauty.png"
            h_path = root / "height.png"
            l_path = root / "light.png"
            beauty.save(b_path)
            height.save(h_path)
            light.save(l_path)

            pub_dir = root / "publish"
            res = slice_region_to_chunks(
                beauty_png=b_path,
                height_png=h_path,
                light_png=l_path,
                publish_dir=pub_dir,
                cols=2,
                rows=1,
                crop_origin_px=(overlap, overlap),
                chunk_size=1024,
                max_webp_bytes=512000,
            )

            self.assertEqual((res["width"], res["height"]), (2048, 1024))
            self.assertEqual(len(res["chunks"]), 2)

            # 校验整幅输出尺寸与 SHA-256
            with Image.open(pub_dir / "scene.webp") as full_im:
                self.assertEqual(full_im.size, (2048, 1024))
            for key in ("scene", "height", "light"):
                info = res["files"][key]
                f_path = pub_dir / info["path"]
                self.assertTrue(f_path.exists())
                self.assertEqual(info["bytes"], f_path.stat().st_size)
                self.assertEqual(info["sha256"], sha256_file(f_path))

            # 校验两块 1024x1024 分块、体积上限、无拉伸像素对齐与 SHA-256
            for idx, expected_h_val in enumerate((128, 210)):
                chunk = res["chunks"][idx]
                self.assertEqual((chunk["col"], chunk["row"]), (idx, 0))
                self.assertEqual((chunk["width"], chunk["height"]), (1024, 1024))

                c_scene = pub_dir / chunk["files"]["scene"]["path"]
                c_height = pub_dir / chunk["files"]["height"]["path"]
                c_light = pub_dir / chunk["files"]["light"]["path"]

                self.assertLessEqual(c_scene.stat().st_size, 512000)
                with Image.open(c_scene) as im_s, Image.open(c_height) as im_h, Image.open(c_light) as im_l:
                    self.assertEqual(im_s.size, (1024, 1024))
                    self.assertEqual(im_h.size, (1024, 1024))
                    self.assertEqual(im_l.size, (1024, 1024))
                    # 精确像素核验（确认严格按 overlap=64 中心裁切且无拉伸）
                    self.assertEqual(im_h.getpixel((250, 250)), expected_h_val)
                    self.assertEqual(im_h.getpixel((5, 5)), 12)

                for key in ("scene", "height", "light"):
                    f_info = chunk["files"][key]
                    f_path = pub_dir / f_info["path"]
                    self.assertEqual(f_info["bytes"], f_path.stat().st_size)
                    self.assertEqual(f_info["sha256"], sha256_file(f_path))

    def test_slice_rejects_undersized_source(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ("b.png", "h.png", "l.png"):
                Image.new("RGB", (1920, 1080), (50, 50, 50)).save(root / name)
            with self.assertRaises(ValueError):
                slice_region_to_chunks(
                    root / "b.png",
                    root / "h.png",
                    root / "l.png",
                    root / "out",
                    cols=2,
                    rows=1,
                    crop_origin_px=(0, 0),
                    chunk_size=1024,
                )


class TestComfyRefineContractValidation(unittest.TestCase):
    def test_rejects_missing_positive_prompt(self) -> None:
        with self.assertRaises(ValueError):
            resolve_positive_prompt(prompt=None, prompt_file=None)
        with self.assertRaises(ValueError):
            resolve_positive_prompt(prompt="   ", prompt_file=None)

    def test_rejects_denoise_out_of_contract_range(self) -> None:
        # 契约允许 [0.20, 0.35]
        self.assertEqual(validate_denoise_values(0.20, 0.35), (0.20, 0.35))
        self.assertEqual(validate_denoise_values(0.30, 0.24), (0.30, 0.24))

        with self.assertRaises(ValueError):
            validate_denoise_values(0.56, 0.28)  # 过高
        with self.assertRaises(ValueError):
            validate_denoise_values(0.30, 0.15)  # 过低
        with self.assertRaises(ValueError):
            validate_denoise_values(0.36, 0.25)

    def test_rejects_missing_or_nonexistent_style_reference(self) -> None:
        with self.assertRaises(ValueError):
            validate_style_reference(None)
        with self.assertRaises(ValueError):
            validate_style_reference("")
        with self.assertRaises(ValueError):
            validate_style_reference("nonexistent_style_ref_xyz.png")

    def test_valid_refine_request_and_strict_export_web_package(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            style_ref = root / "A01-v1.png"
            Image.new("RGB", (64, 64), (100, 90, 80)).save(style_ref)

            req = validate_refine_request(
                prompt="ancient Chinese Wuxia stone street market, no characters",
                denoise1=0.30,
                denoise2=0.24,
                style_ref=style_ref,
            )
            self.assertEqual(req["negative"], DEFAULT_NEGATIVE)
            self.assertEqual(req["styleReference"]["sha256"], sha256_file(style_ref))

            # 16:9 非 1024 整数倍图必须被 strictAspectMatch 拒绝
            bad_b = root / "bad_16_9.png"
            bad_h = root / "bad_h.png"
            bad_l = root / "bad_l.png"
            Image.new("RGB", (1920, 1080), (60, 60, 60)).save(bad_b)
            Image.new("L", (1920, 1080), 20).save(bad_h)
            Image.new("L", (1920, 1080), 128).save(bad_l)
            with self.assertRaises(ValueError):
                export_web_package(bad_b, bad_h, bad_l, root / "pub_bad")

            # 标准 2048x1024 正常切片并写出 manifest.json（含 styleReference）
            ok_b = root / "ok_2048.png"
            ok_h = root / "ok_h.png"
            ok_l = root / "ok_l.png"
            Image.new("RGB", (2048, 1024), (72, 68, 60)).save(ok_b)
            Image.new("L", (2048, 1024), 24).save(ok_h)
            Image.new("L", (2048, 1024), 144).save(ok_l)

            pub_ok = root / "pub_ok"
            manifest = export_web_package(
                ok_b,
                ok_h,
                ok_l,
                pub_ok,
                style_reference=req["styleReference"],
            )
            self.assertEqual(manifest["cols"], 2)
            self.assertEqual(manifest["rows"], 1)
            self.assertEqual(len(manifest["chunks"]), 2)
            self.assertEqual(manifest["styleReference"]["sha256"], sha256_file(style_ref))
            self.assertTrue((pub_ok / "manifest.json").exists())


class TestBuildRegionMetaAssembly(unittest.TestCase):
    def test_region_render_spec_and_meta_v1_assembly(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            recipe = {
                "regionId": "A02_test_street",
                "revision": "r1",
                "name": "主城测试街段",
                "biome": "city",
                "worldOriginM": [2.0, -1.0],
                "chunkGrid": {"cols": 2, "rows": 1, "baseCol": 1, "baseRow": 0, "overlapPx": 64},
                "bounds": [-16.0, -10.0, 20.0, 10.0],
                "aimHeightM": 0.8,
            }
            recipe_path = root / "a02.json"
            recipe_path.write_text(json.dumps(recipe, ensure_ascii=False), encoding="utf-8")

            spec = compute_region_render_spec(recipe)
            self.assertEqual((spec["renderWidthPx"], spec["renderHeightPx"]), (2176, 1152))
            self.assertEqual((spec["targetWidthPx"], spec["targetHeightPx"]), (2048, 1024))

            assembled_mock = {
                "footprintBlocks": [
                    {"id": "fp_1", "label": "民居主体", "points": [[0, 0], [5, 0], [5, 4], [0, 4]]}
                ],
                "doorAnchors": [{"id": "door_main", "name": "民居大门", "pos": [2.5, 0.0], "frontPos": [2.5, -1.0]}],
                "lanternAnchors": [{"id": "lan_1", "name": "檐下灯笼", "pos": [1.8, -0.3], "radius": 2.4}],
            }
            derived = _normalize_building_derived_data("bldg_minju_1", "minju_courtyard", 0.0, assembled_mock)
            meta = assemble_region_meta(
                recipe=recipe,
                recipe_path=recipe_path,
                render_spec=spec,
                building_summaries=[
                    {
                        "instanceId": "bldg_minju_1",
                        "recipe": "minju_courtyard",
                        "pos": [0.0, 0.0, 0.0],
                        "rotDeg": 0.0,
                        "totalHeightM": 6.2,
                        "eaveBounds": [-0.6, -0.6, 5.6, 4.6],
                        "partsUsed": ["plinth_stone", "roof_gable"],
                    }
                ],
                derived_blocks=derived["blocks"],
                derived_landmarks=derived["landmarks"],
                derived_junctions=derived["junctions"],
                derived_atmosphere=derived["atmosphereZones"],
                building_recipe_deps=[
                    {
                        "recipe": "minju_courtyard",
                        "version": "v1",
                        "path": "minju_courtyard",
                        "sha256": "deadbeef",
                        "instances": ["bldg_minju_1"],
                    }
                ],
                parts_used={"plinth_stone", "roof_gable"},
                sliced_package=None,
                with_mannequin=False,
            )

            self.assertEqual(meta["schema"], REGION_META_SCHEMA)
            self.assertEqual(meta["contractSchema"], CONTRACT_SCHEMA)
            self.assertFalse(meta["withMannequin"])
            self.assertEqual(meta["camera"]["eulerDeg"], [45.0, 0.0, 45.0])
            self.assertAlmostEqual(meta["camera"]["pxPerMeter"], 57.6, places=6)
            self.assertEqual(meta["chunkGrid"]["chunkSize"], 1024)
            self.assertEqual(meta["assets"]["baseUrl"], "/visual-a01/A02_test_street")
            self.assertIsInstance(meta["chunks"], list)
            self.assertEqual(len(meta["calibrationAnchors"]), 4)
            self.assertEqual(len(meta["blocks"]), 1)
            self.assertEqual(len(meta["landmarks"]), 1)
            self.assertEqual(len(meta["junctions"]), 1)
            self.assertEqual(len(meta["atmosphereZones"]), 1)
            self.assertEqual(meta["dependencies"]["partsUsed"], ["plinth_stone", "roof_gable"])
            self.assertEqual(meta["projection"]["heightMinM"], 0.0)
            self.assertEqual(meta["projection"]["heightMaxM"], 12.0)
            self.assertEqual(meta["projection"]["heightRange"], 12.0)


if __name__ == "__main__":
    unittest.main()
