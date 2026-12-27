"""Legendary Online 建筑工作台脚本（Stage 1 模块化建筑对照、变体复建与校验报告）。

用法示例：
  # 1. 默认模式：按 world-contract.json 斜 45° 相机渲染 3 栋主城核心建筑对照评审图（含 1.75m 尺度人偶）+ 输出校验与反查报告
  blender --background --python tools/map-pipeline/build_workbench.py -- --samples 48

  # 2. 纯 JSON 变体复建验证：零 Python 改动，仅覆写 yaopu_shop JSON 参数（3->4 开间 + 改槽位 + 切硬山顶）重渲染对比图
  blender --background --python tools/map-pipeline/build_workbench.py -- --variant-proof --samples 48

  # 3. 同时执行默认对照与变体复建
  blender --background --python tools/map-pipeline/build_workbench.py -- --all --samples 48
"""
from __future__ import annotations

import json
import math
import random
import sys
import time
from pathlib import Path
from typing import Any

import bpy
from mathutils import Vector

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
ASSETS_WORK_DIR = (REPO_ROOT.parent / "legendaryGame-assets" / "work" / "workbench-buildings").resolve()

if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from kit.arch_modules import Parts  # noqa: E402
from kit.building_kit import (  # noqa: E402
    assemble_building_from_recipe,
    build_city_material_palette,
    find_recipes_using_part,
    load_building_catalog,
    load_building_recipe,
    validate_building_recipe,
)
from kit.contract import (  # noqa: E402
    load_contract,
    mark_pass_role,
    setup_contract_camera,
)


def _reset_cycles_scene(samples: int = 48, res_x: int = 1920, res_y: int = 1080) -> bpy.types.Scene:
    """重置场景并启用 Cycles GPU（OptiX/CUDA 优先，自动回退 CPU）与古风 AgX 胶片校色。"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    device_set = False
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                scene.cycles.device = "GPU"
                device_set = True
                print(f"[Workbench] 启用 GPU 加速: {backend} ({', '.join(d.name for d in gpus)})")
                break
        except Exception:
            continue
    if not device_set:
        scene.cycles.device = "CPU"

    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPTIX"
    except Exception:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 3
    scene.cycles.sample_clamp_indirect = 6.0

    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    scene.view_settings.view_transform = "AgX"
    for look in ("AgX - Base Contrast", "AgX - Medium Low Contrast"):
        try:
            scene.view_settings.look = look
            break
        except Exception:
            continue
    scene.view_settings.exposure = 0.12
    scene.view_settings.gamma = 1.0
    return scene


def _setup_workbench_lighting(scene: bpy.types.Scene) -> Vector:
    """古风斜射暖阳 + 通透冷青天光（严格对标 A01-v1 / B01-v1 电影级明暗层次）。"""
    sun_dir = Vector((-0.56, -0.48, 0.67)).normalized()
    sun_data = bpy.data.lights.new("Workbench_Sun", type="SUN")
    sun_data.energy = 4.6
    sun_data.angle = math.radians(2.8)
    sun_data.color = (1.0, 0.87, 0.68)
    sun_obj = bpy.data.objects.new("Workbench_Sun", sun_data)
    sun_obj.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun_obj)

    world = bpy.data.worlds.new("Workbench_World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.19, 0.25, 0.31, 1.0)
    bg.inputs["Strength"].default_value = 0.84
    return sun_dir


def _build_calibration_plaza(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
    width_x: float = 48.0,
    depth_y: float = 34.0,
) -> list[bpy.types.Object]:
    """铺设青石校色地台与主街路缘边石，作为建筑对照评审的统一基准平面。"""
    p_ground = Parts()
    p_ground.box((0.0, 0.0, -0.06), (width_x, depth_y, 0.12), mats["street_bluestone"])
    ground_obj = p_ground.flush("Workbench_BluestonePlaza", col)
    mark_pass_role(ground_obj, "ground")

    # 路缘青石边石条带（标示北侧建筑街沿 y=1.1m 与南侧主街界 y=-5.2m）
    p_curb = Parts()
    for cy in (1.10, -5.20):
        p_curb.box((0.0, cy, 0.03), (width_x - 2.0, 0.34, 0.08), mats["curb_bluestone"])
    curb_obj = p_curb.flush("Workbench_StreetCurbs", col, bevel=0.01)
    mark_pass_role(curb_obj, "ground")
    return [ground_obj, curb_obj]


def _make_scale_mannequin_material() -> tuple[bpy.types.Material, bpy.types.Material]:
    def _simple(name: str, rgba: tuple[float, float, float, float], rough: float = 0.62) -> bpy.types.Material:
        if name in bpy.data.materials:
            return bpy.data.materials[name]
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = rough
        return m

    robe = _simple("Workbench_ScaleHero_Robe", (0.16, 0.30, 0.28, 1.0), 0.68)
    accent = _simple("Workbench_ScaleHero_Accent", (0.76, 0.64, 0.46, 1.0), 0.54)
    return robe, accent


def _spawn_scale_mannequin(
    col: bpy.types.Collection,
    pos_xy: tuple[float, float],
    height_m: float = 1.75,
    name: str = "ScaleHero_175",
) -> bpy.types.Object:
    """在指定世界坐标放置标准 1.75m 简化侠客尺度人偶，用于直观测评门洞净高、屋檐与人物比例。"""
    mat_robe, mat_accent = _make_scale_mannequin_material()
    scale = height_m / 1.75
    x, y = pos_xy
    p = Parts()
    # 脚底站盘（便于看清脚点落位）
    p.box((x, y, 0.015), (0.56, 0.56, 0.03), mat_accent)
    # 双腿与长袍下摆
    p.rod((x - 0.10, y, 0.03), (x - 0.09, y, 0.82 * scale), 0.075 * scale, mat_robe, end=0.09 * scale, sides=8)
    p.rod((x + 0.10, y, 0.03), (x + 0.09, y, 0.82 * scale), 0.075 * scale, mat_robe, end=0.09 * scale, sides=8)
    # 躯干（青衫武侠轮廓）
    p.box((x, y, 1.12 * scale), (0.42 * scale, 0.24 * scale, 0.62 * scale), mat_robe)
    # 腰带
    p.box((x, y, 0.96 * scale), (0.44 * scale, 0.26 * scale, 0.08 * scale), mat_accent)
    # 双臂
    for sx in (-1, 1):
        p.rod(
            (x + sx * 0.25 * scale, y, 1.38 * scale),
            (x + sx * 0.28 * scale, y - 0.04 * scale, 0.86 * scale),
            0.055 * scale,
            mat_robe,
            end=0.045 * scale,
            sides=8,
        )
    # 头部（顶高严格对齐 height_m = 1.75m）
    p.rod((x, y, 1.44 * scale), (x, y, 1.52 * scale), 0.055 * scale, mat_accent, sides=8)
    p.box((x, y, 1.635 * scale), (0.20 * scale, 0.22 * scale, 0.23 * scale), mat_accent)
    # 头顶发冠（含发髻不超标尺，主体头顶严格 1.75m）
    ob = p.flush(name, col, bevel=0.006)
    mark_pass_role(ob, "prop")
    return ob


def _run_illegal_recipe_checks(catalog: dict[str, Any]) -> list[dict[str, Any]]:
    """执行非法配方拦截测试（门洞过窄 + 不存在的部件 ID + 高度越界），返回结构化报告。"""
    results: list[dict[str, Any]] = []

    # 用例 1：门洞净宽过窄（1.05m < 1.4m）
    narrow_door = load_building_recipe(
        "minju_courtyard",
        overrides={"dimensions": {"clearDoorWidthM": 1.05}},
    )
    errs_1 = validate_building_recipe(narrow_door, catalog)
    results.append(
        {
            "caseId": "illegal_narrow_door",
            "description": "门洞净宽设为 1.05m（低于 1.4m 通行下限）",
            "intercepted": len(errs_1) > 0,
            "errors": errs_1,
        }
    )

    # 用例 2：引用不存在的部件 ID
    unknown_part = load_building_recipe(
        "yaopu_shop",
        overrides={"parts": {"roof": "roof_nonexistent_crystal_dome"}},
    )
    errs_2 = validate_building_recipe(unknown_part, catalog)
    results.append(
        {
            "caseId": "illegal_unknown_part_id",
            "description": "parts.roof 引用未在 catalog.json 注册的部件 ID",
            "intercepted": len(errs_2) > 0,
            "errors": errs_2,
        }
    )

    # 用例 3：缺失入口槽位
    no_entrance = load_building_recipe(
        "minju_courtyard",
        overrides={"groundFacadeSlots": ["wall_brick", "lattice_window", "wall_brick"]},
    )
    errs_3 = validate_building_recipe(no_entrance, catalog)
    results.append(
        {
            "caseId": "illegal_missing_entrance",
            "description": "底层立面全部为墙/窗，缺少任何入口槽位",
            "intercepted": len(errs_3) > 0,
            "errors": errs_3,
        }
    )
    return results


def render_three_building_comparison(
    out_path: Path,
    samples: int = 48,
    res_x: int = 1920,
    res_y: int = 1080,
) -> list[dict[str, Any]]:
    """渲染 3 栋主城核心建筑（民居 + 药铺 + 双层客栈）同机位对照评审图（含 1.75m 尺度人偶）。"""
    contract = load_contract()
    hero_h = float(contract["scale"]["heroReferenceHeightM"])
    scene = _reset_cycles_scene(samples=samples, res_x=res_x, res_y=res_y)
    _setup_workbench_lighting(scene)

    col = bpy.data.collections.new("Workbench_Compare3")
    scene.collection.children.link(col)
    mats = build_city_material_palette()
    _build_calibration_plaza(col, mats)

    specs = [
        ("wb_minju", "minju_courtyard", (-10.8, 3.2, 0.0), 0.0),
        ("wb_yaopu", "yaopu_shop", (-1.2, 3.4, 0.0), 0.0),
        ("wb_kezhan", "kezhan_inn", (10.4, 3.8, 0.0), 0.0),
    ]
    assembled: list[dict[str, Any]] = []
    for idx, (inst_id, recipe_id, origin, rot_deg) in enumerate(specs):
        recipe = load_building_recipe(recipe_id)
        meta = assemble_building_from_recipe(
            col,
            recipe,
            origin=origin,
            rot_deg=rot_deg,
            instance_id=inst_id,
            mats=mats,
            rng=random.Random(20261227 + idx * 17),
        )
        # 在每栋建筑自动派生的首个门外停靠点站立 1.75m 尺度人偶，直观核验比例与门口净空
        if meta["doorAnchors"]:
            da = meta["doorAnchors"][0]
            _spawn_scale_mannequin(col, (da["outsideX"], da["outsideY"]), height_m=hero_h, name=f"ScaleHero_{inst_id}")
        # 剔除不可序列化 bpy 对象以便写入 JSON 报告
        serializable = {k: v for k, v in meta.items() if k != "objects"}
        assembled.append(serializable)

    setup_contract_camera(scene, target_xy=(0.2, 1.4), width_px=res_x, height_px=res_y, aim_height_m=1.6)
    bpy.context.view_layer.update()

    out_path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)
    print(f"[Workbench] 三栋建筑对照图渲染完成 -> {out_path}")
    return assembled


def render_variant_proof(
    out_path: Path,
    samples: int = 48,
    res_x: int = 1600,
    res_y: int = 900,
) -> dict[str, Any]:
    """零 Python 改动验证：仅通过 JSON overrides 将 yaopu_shop 改造成 4 开间变体，与原版并排对照。"""
    contract = load_contract()
    hero_h = float(contract["scale"]["heroReferenceHeightM"])
    scene = _reset_cycles_scene(samples=samples, res_x=res_x, res_y=res_y)
    _setup_workbench_lighting(scene)

    col = bpy.data.collections.new("Workbench_VariantProof")
    scene.collection.children.link(col)
    mats = build_city_material_palette()
    _build_calibration_plaza(col, mats, width_x=38.0, depth_y=28.0)

    # 左侧：原版 3 开间悬山顶老字号药铺
    base_recipe = load_building_recipe("yaopu_shop")
    base_meta = assemble_building_from_recipe(
        col,
        base_recipe,
        origin=(-6.2, 2.8, 0.0),
        rot_deg=0.0,
        instance_id="yaopu_base",
        mats=mats,
        rng=random.Random(202601),
    )

    # 右侧：纯 JSON overrides 变体（3->4 开间 + 重排门窗槽位 + 切换硬山筒瓦顶 + 青砖材质预设）
    variant_overrides = {
        "id": "yaopu_shop_4bay_variant",
        "name": "临街四开间青砖药铺（纯JSON变体）",
        "materialPreset": "jiangnan_grey_brick",
        "dimensions": {
            "bays": 4,
            "bayWidthM": 2.7,
            "clearDoorWidthM": 1.85,
        },
        "parts": {
            "roof": "roof_yingshan_tiles",
        },
        "groundFacadeSlots": ["wall_brick", "shop_counter_open", "door_double", "lattice_window"],
        "roofOptions": {
            "style": "yingshan",
            "ridgeRiseM": 1.85,
            "eaveOverhangXM": 0.62,
        },
        "signageConfig": {
            "plaque": {
                "partId": "sign_plaque_horizontal",
                "text": "回春堂分号",
                "slotIndex": 1,
                "spanSlots": 2,
            },
            "banner": {
                "partId": "sign_banner_herb",
                "side": "right",
                "columnIndex": 4,
            },
        },
        "lanternConfig": {
            "slotIndices": [1, 2],
        },
        "propPlacements": [
            {"partId": "prop_ceramic_jar", "slotIndex": 0, "offsetXM": 0.0, "scale": 1.0},
            {"partId": "prop_wood_crate", "slotIndex": 3, "offsetXM": 0.15, "scale": 0.95},
        ],
    }
    variant_recipe = load_building_recipe("yaopu_shop", overrides=variant_overrides)
    variant_meta = assemble_building_from_recipe(
        col,
        variant_recipe,
        origin=(5.8, 2.8, 0.0),
        rot_deg=0.0,
        instance_id="yaopu_variant",
        mats=mats,
        rng=random.Random(202602),
    )

    for tag, m in (("base", base_meta), ("variant", variant_meta)):
        if m["doorAnchors"]:
            da = m["doorAnchors"][0]
            _spawn_scale_mannequin(col, (da["outsideX"], da["outsideY"]), height_m=hero_h, name=f"ScaleHero_{tag}")

    setup_contract_camera(scene, target_xy=(0.0, 1.2), width_px=res_x, height_px=res_y, aim_height_m=1.4)
    bpy.context.view_layer.update()

    out_path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)
    print(f"[Workbench] 纯 JSON 变体复建对比图渲染完成 -> {out_path}")

    return {
        "overridesApplied": variant_overrides,
        "base": {k: v for k, v in base_meta.items() if k != "objects"},
        "variant": {k: v for k, v in variant_meta.items() if k != "objects"},
    }


def main() -> None:
    t0 = time.perf_counter()
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []

    def get_arg(flag: str, default: str) -> str:
        return args[args.index(flag) + 1] if flag in args else default

    samples = int(get_arg("--samples", "48"))
    out_dir = Path(get_arg("--out-dir", str(ASSETS_WORK_DIR))).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    run_variant = "--variant-proof" in args or "--all" in args
    run_compare = ("--variant-proof" not in args) or "--all" in args

    catalog = load_building_catalog()
    contract = load_contract()

    report: dict[str, Any] = {
        "schema": "legendary.building.workbench.report.v1",
        "contractSchema": contract.get("schema"),
        "cameraEulerDeg": contract["camera"]["eulerDeg"],
        "pxPerMeter": contract["scale"]["pxPerMeter"],
        "heightRangeM": [contract["heightMap"]["minM"], contract["heightMap"]["maxM"]],
        "compare3Buildings": None,
        "variantProof": None,
        "illegalRecipeInterceptions": _run_illegal_recipe_checks(catalog),
        "dependencyLookup": {
            pid: find_recipes_using_part(pid)
            for pid in ("lattice_window", "shop_counter_open", "inn_grand_door", "plinth_bluestone_std", "roof_xieshan_double_eave")
        },
    }

    if run_compare:
        cmp_png = out_dir / "compare-3-buildings.png"
        report["compare3Buildings"] = {
            "imagePath": str(cmp_png),
            "instances": render_three_building_comparison(cmp_png, samples=samples),
        }

    if run_variant:
        var_png = out_dir / "variant-proof-yaopu.png"
        var_res = render_variant_proof(var_png, samples=samples)
        var_res["imagePath"] = str(var_png)
        report["variantProof"] = var_res

    report_path = out_dir / "workbench-report.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    elapsed = time.perf_counter() - t0
    print(f"[Workbench] 校验与反查报告已写入 -> {report_path} ({elapsed:.1f}s)")


if __name__ == "__main__":
    main()
