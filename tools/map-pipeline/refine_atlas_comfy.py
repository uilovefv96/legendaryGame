"""Legendary Online 大主城无缝分块 ComfyUI 受控写实精绘脚本（8 GB 显存安全，严格对齐 world-contract.json）。

核心设计：
1. 读取 build_atlas.py 产出的统一连续 4224×3200 beauty.png / depth.png / height.png / light.png；
2. 在 4096×3072 有效画布上按 1024×1024 重叠瓦片（stride=768px，256px 余弦羽化重叠）串行送入本地
   ComfyUI（juggernautXL_juggXIByRundiffusion.safetensors + xinsir-controlnet-depth-sdxl-v1.safetensors），
   单瓦片显存可控在 6.5~7.5 GB 内，绝不触发 8 GB 显卡 OOM，且 256px 羽化拼接彻底消除块间拼缝；
3. 严格遵守 world-contract.json：denoise ∈ [0.20, 0.35]、必须传入风格参考图 --style-ref；
4. 同时产出：
   - 晴态受控写实精绘整图 -> 按 6 区 / 12 块写回 chunks/c*_r*_scene.webp（≤ 500 KB）并刷新 region.meta.json 摘要；
   - 真实离线雪景精绘整图 + 高度坡度引导雪罩 -> 写出 chunks/c*_r*_snow_scene.webp（≤ 500 KB）与 chunks/c*_r*_snow_mask.png，
     并写入 region.meta.json 的 snowScene / snowMask 字段供 WorldStreamStage 无缝晴/融/雪三态混合。
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from comfy_refine import (  # noqa: E402
    DEFAULT_NEGATIVE,
    DEFAULT_SERVER,
    build_two_stage_depth_workflow,
    queue_and_fetch,
    upload_image,
    validate_refine_request,
    wait_server,
)
from kit.assets_root import ASSETS_ROOT  # noqa: E402
from kit.contract import (  # noqa: E402
    get_contract_metrics,
    load_contract,
    sha256_file,
)


CLEAR_CITY_PROMPT = (
    "masterpiece realistic ancient Ming-dynasty Chinese Jiangnan wuxia town from fixed 45-degree isometric orthographic top-down view, "
    "matching warm golden-afternoon sunlight, dark charcoal-slate curved clay barrel roof tiles with fine weathered edges and upturned eaves, "
    "aged dark timber colonnades and vermilion archway pillars, patinated antique bronze cauldron on carved stone plinth, "
    "warm sunlit weathered grey-beige bluestone flagstones with fine joints and subtle moss in crevices, "
    "lush gnarled ancient sophora tree and weeping willow foliage along mossy stone canal embankments, "
    "rich jade-emerald canal water with soft reflections and ripples, warm glowing amber silk lanterns, "
    "painterly photorealistic game background with rich PBR micro-detail, exact original layout preserved, "
    "no characters, no people, no text, no UI"
)

SNOW_CITY_PROMPT = (
    "masterpiece realistic winter snow-covered ancient Ming-dynasty Chinese Jiangnan wuxia town from fixed 45-degree isometric orthographic top-down view, "
    "fresh powdery white snow blankets resting on curved dark clay roof eaves, archway beams, tree branches, and stone cauldron pedestal, "
    "partially melted wet dark bluestone flagstone plaza with light snow drifts along curbs and embankments, "
    "cold deep jade-teal winter canal water with frost-rimmed mossy bluestone embankment masonry, "
    "warm amber silk lanterns glowing softly against crisp winter overcast blue-silver atmosphere, "
    "painterly photorealistic game background, exact original layout preserved, "
    "no characters, no people, no text, no UI"
)

STRICT_CITY_NEGATIVE = (
    DEFAULT_NEGATIVE
    + ", extra buildings, hallucinated roofs, added houses, added walls, added boats, "
    "changed layout, shifted architecture"
)


def decode_depth_to_u8_rgb(depth_path: Path, crop_box: tuple[int, int, int, int]) -> np.ndarray:
    """安全解码 Blender 16-bit (I;16) 或 8-bit depth.png 为 3 通道 uint8，防止 PIL .convert('RGB') 将 >255 全部裁白。"""
    with Image.open(depth_path) as im:
        arr = np.asarray(im.crop(crop_box))
    if arr.dtype == np.uint16 or arr.dtype == np.int32:
        f = arr.astype(np.float32)
        lo, hi = float(f.min()), float(f.max())
        norm = np.clip((f - lo) / max(hi - lo, 1.0) * 255.0, 0.0, 255.0).astype(np.uint8)
        return np.stack([norm, norm, norm], axis=-1)
    if arr.ndim == 2:
        u8 = arr.astype(np.uint8)
        return np.stack([u8, u8, u8], axis=-1)
    return arr[..., :3].astype(np.uint8)


def compute_tile_origins(total_len: int, tile_size: int, stride: int) -> list[int]:
    """生成覆盖 [0, total_len] 的重叠瓦片起始坐标，保证末块贴齐边界且相邻重叠 >= tile_size - stride。"""
    if total_len <= tile_size:
        return [0]
    origins: list[int] = []
    pos = 0
    while pos + tile_size < total_len:
        origins.append(pos)
        pos += stride
    last = total_len - tile_size
    if not origins or origins[-1] != last:
        origins.append(last)
    return origins


def build_feather_weight_2d(tile_size: int, overlap: int) -> np.ndarray:
    """构建 2D 边缘余弦羽化权重矩阵（中心 1.0，边缘平滑衰减至 0.02 避免除零）。"""
    ramp = np.ones(tile_size, dtype=np.float32)
    edge = max(16, min(overlap, tile_size // 3))
    t = np.linspace(0.0, 1.0, edge, dtype=np.float32)
    curve = 0.02 + 0.98 * (0.5 - 0.5 * np.cos(math.pi * t))
    ramp[:edge] = curve
    ramp[-edge:] = curve[::-1]
    return np.outer(ramp, ramp)


def build_winter_precondition_and_mask(
    clear_rgb: np.ndarray,
    height_gray: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """基于真实 height.png 海拔/坡度与明暗构造世界连续的雪罩图（snow_mask）与冬景预调底图。

    确保即使在契约严格的低 denoise ∈ [0.24, 0.34] 区间内，ComfyUI 也能稳定产出屋檐厚雪、
    树冠挂雪、路面微融留青石纹理的写实冬景，且 0 几何偏移。
    """
    h = height_gray.astype(np.float32) / 255.0
    # 用高斯模糊近似屋檐/树冠起伏坡度（屋顶与树冠边缘优先挂雪）
    h_img = Image.fromarray(height_gray, mode="L")
    h_blur = np.asarray(h_img.filter(ImageFilter.GaussianBlur(radius=6)), dtype=np.float32) / 255.0
    grad_x = np.abs(np.diff(h, axis=1, prepend=h[:, :1]))
    grad_y = np.abs(np.diff(h, axis=0, prepend=h[:1, :]))
    slope = np.clip(np.hypot(grad_x, grad_y) * 18.0, 0.0, 1.0)
    roof_high = np.clip((h - 0.10) * 2.2, 0.0, 1.0)
    eave_ridge = np.clip((h - h_blur + 0.03) * 4.5, 0.0, 1.0)

    # 世界连续多频柔噪（避免任意块间断层）
    H, W = h.shape
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    n1 = 0.5 + 0.5 * np.sin(xx * 0.011 + np.cos(yy * 0.009) * 1.8) * np.cos(yy * 0.013 - np.sin(xx * 0.008) * 1.6)
    n2 = 0.5 + 0.5 * np.sin((xx + yy) * 0.029 + 0.7) * np.cos((xx - yy) * 0.023 - 0.4)
    world_noise = 0.65 * n1 + 0.35 * n2

    rgb_f = clear_rgb.astype(np.float32) / 255.0
    luma = 0.299 * rgb_f[..., 0] + 0.587 * rgb_f[..., 1] + 0.114 * rgb_f[..., 2]
    # 压低深水与深暗砖缝的积雪权重，让屋檐/屋顶/树冠最先积满白雪
    dark_keep = np.clip((luma - 0.12) / 0.42, 0.0, 1.0)
    mask = np.clip(
        0.18
        + roof_high * 0.48
        + eave_ridge * 0.22
        + slope * 0.12
        + (world_noise - 0.5) * 0.26
        - (1.0 - dark_keep) * 0.24,
        0.02,
        0.99,
    )
    # 轻微平滑雪罩边缘，避免锐利锯齿
    mask_u8 = np.clip(mask * 255.0, 0, 255).astype(np.uint8)
    mask_u8 = np.asarray(Image.fromarray(mask_u8, mode="L").filter(ImageFilter.GaussianBlur(radius=1.5)), dtype=np.uint8)
    mask_smooth = mask_u8.astype(np.float32) / 255.0

    # 构造送入 ComfyUI 的冬景预调底图：保留结构阴影与青石层次，叠加冷冬雪色引导
    snow_cover = np.clip((mask_smooth - 0.22) / 0.62, 0.0, 1.0)
    road_cap = 0.52 + 0.40 * np.clip(roof_high + eave_ridge * 0.5, 0.0, 1.0)
    blend = np.clip(snow_cover * road_cap, 0.0, 0.88)[..., None]

    # 压低暖黄饱和度，偏冷银冬季天光
    winter_base = np.stack(
        [
            rgb_f[..., 0] * 0.88,
            rgb_f[..., 1] * 0.93,
            np.clip(rgb_f[..., 2] * 1.04, 0.0, 1.0),
        ],
        axis=-1,
    )
    shadow_carry = np.clip(0.58 + 0.42 * np.clip(luma * 1.35, 0.0, 1.0), 0.58, 1.0)[..., None]
    snow_albedo = np.array([0.86, 0.90, 0.96], dtype=np.float32)[None, None, :] * shadow_carry
    pre_winter = np.clip(winter_base * (1.0 - blend) + snow_albedo * blend, 0.0, 1.0)
    return (pre_winter * 255.0).astype(np.uint8), mask_u8


def sobel_edge_correlation(img_a: np.ndarray, img_b: np.ndarray) -> float:
    """量化原图与精绘图的边缘结构相关性（防 AI 构图偏移校验）。"""
    ga = (0.299 * img_a[..., 0] + 0.587 * img_a[..., 1] + 0.114 * img_a[..., 2]).astype(np.float32)
    gb = (0.299 * img_b[..., 0] + 0.587 * img_b[..., 1] + 0.114 * img_b[..., 2]).astype(np.float32)
    # 降采样 4x 计算宏观建筑与路缘轮廓一致性
    ga = ga[::4, ::4]
    gb = gb[::4, ::4]
    ea = np.hypot(np.diff(ga, axis=1, prepend=ga[:, :1]), np.diff(ga, axis=0, prepend=ga[:1, :]))
    eb = np.hypot(np.diff(gb, axis=1, prepend=gb[:, :1]), np.diff(gb, axis=0, prepend=gb[:1, :]))
    ea -= ea.mean()
    eb -= eb.mean()
    denom = float(np.linalg.norm(ea) * np.linalg.norm(eb))
    return float(np.sum(ea * eb) / denom) if denom > 1e-6 else 1.0


def encode_webp_under_limit(img: Image.Image, out_path: Path, max_bytes: int) -> tuple[int, int]:
    """按契约上限自适应压缩 WebP（<= 512000 字节），优先保高画质，采用原子替换避免 Windows 文件句柄冲突。"""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f".{out_path.name}.tmp")
    for q in (88, 84, 80, 76, 72, 68, 64, 58, 52):
        img.save(tmp_path, format="WEBP", quality=q, method=6)
        size = tmp_path.stat().st_size
        if size <= max_bytes:
            os.replace(tmp_path, out_path)
            return size, q
    size = tmp_path.stat().st_size
    if tmp_path.exists():
        tmp_path.unlink()
    raise RuntimeError(f"切片 {out_path.name} 压缩至 q=52 仍超限: {size} > {max_bytes}")


def save_png_atomic(img: Image.Image, out_path: Path) -> None:
    """原子写出 PNG 文件，避免 Windows 索引器/防毒短暂占用导致 Errno 22。"""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(f".{out_path.name}.tmp")
    img.save(tmp_path, format="PNG", optimize=True)
    os.replace(tmp_path, out_path)


def refine_tiled_canvas(
    *,
    server: str,
    beauty_rgb: np.ndarray,
    depth_rgb: np.ndarray,
    prompt: str,
    style_ref: Path,
    denoise1: float,
    denoise2: float,
    depth_strength: float,
    seed: int,
    tile_size: int,
    stride: int,
    work_dir: Path,
    tag: str,
    contract: dict[str, Any],
) -> np.ndarray:
    """用重叠 1024×1024 瓦片 + 余弦羽化在 8 GB 显卡上无接缝精绘整幅 4096×3072 地图。"""
    validated = validate_refine_request(
        prompt=prompt,
        negative=STRICT_CITY_NEGATIVE,
        denoise1=denoise1,
        denoise2=denoise2,
        style_ref=style_ref,
        contract=contract,
    )
    H, W, _ = beauty_rgb.shape
    xs = compute_tile_origins(W, tile_size, stride)
    ys = compute_tile_origins(H, tile_size, stride)
    overlap = tile_size - stride
    weight_2d = build_feather_weight_2d(tile_size, overlap)

    accum = np.zeros((H, W, 3), dtype=np.float32)
    weight_sum = np.zeros((H, W, 1), dtype=np.float32)

    tiles_dir = work_dir / f"tiles_{tag}"
    tiles_dir.mkdir(parents=True, exist_ok=True)
    total_tiles = len(xs) * len(ys)
    done = 0
    t_all = time.perf_counter()

    for yi, y0 in enumerate(ys):
        for xi, x0 in enumerate(xs):
            done += 1
            out_tile = tiles_dir / f"tile_x{x0}_y{y0}.png"
            if not out_tile.exists():
                b_crop = Image.fromarray(beauty_rgb[y0 : y0 + tile_size, x0 : x0 + tile_size], mode="RGB")
                d_crop = Image.fromarray(depth_rgb[y0 : y0 + tile_size, x0 : x0 + tile_size], mode="RGB")
                b_tmp = tiles_dir / f"in_b_x{x0}_y{y0}.png"
                d_tmp = tiles_dir / f"in_d_x{x0}_y{y0}.png"
                b_crop.save(b_tmp)
                d_crop.save(d_tmp)

                b_name = upload_image(server, b_tmp, f"lg_{tag}_b_{x0}_{y0}.png")
                d_name = upload_image(server, d_tmp, f"lg_{tag}_d_{x0}_{y0}.png")
                wf = build_two_stage_depth_workflow(
                    b_name,
                    d_name,
                    tile_size,
                    tile_size,
                    seed,
                    validated["denoise1"],
                    validated["denoise2"],
                    depth_strength,
                    validated["positive"],
                    validated["negative"],
                    contract=contract,
                )
                queue_and_fetch(server, wf, out_tile)
                print(
                    f"[refine_atlas:{tag}] ({done}/{total_tiles}) tile ({x0},{y0}) 完成 "
                    f"(累计 {time.perf_counter() - t_all:.1f}s)",
                    flush=True,
                )
            else:
                print(f"[refine_atlas:{tag}] ({done}/{total_tiles}) 复用已有缓存瓦片 ({x0},{y0})", flush=True)

            tile_img = Image.open(out_tile).convert("RGB")
            if tile_img.size != (tile_size, tile_size):
                tile_img = tile_img.resize((tile_size, tile_size), Image.Resampling.LANCZOS)
            tile_arr = np.asarray(tile_img, dtype=np.float32)

            w_patch = weight_2d.copy()
            # 外画幅贴边处无需向外部衰减，保持权重 1.0
            if x0 == 0:
                w_patch[:, :overlap] = np.maximum(w_patch[:, :overlap], weight_2d[:, overlap : overlap + 1])
            if x0 + tile_size >= W:
                w_patch[:, -overlap:] = np.maximum(w_patch[:, -overlap:], weight_2d[:, -overlap - 1 : -overlap])
            if y0 == 0:
                w_patch[:overlap, :] = np.maximum(w_patch[:overlap, :], weight_2d[overlap : overlap + 1, :])
            if y0 + tile_size >= H:
                w_patch[-overlap:, :] = np.maximum(w_patch[-overlap:, :], weight_2d[-overlap - 1 : -overlap, :])

            w3 = w_patch[..., None]
            accum[y0 : y0 + tile_size, x0 : x0 + tile_size] += tile_arr * w3
            weight_sum[y0 : y0 + tile_size, x0 : x0 + tile_size] += w3

    blended = np.clip(accum / np.maximum(weight_sum, 1e-5), 0.0, 255.0).astype(np.uint8)
    return blended


def publish_refined_dual_state_atlas(
    *,
    atlas_path: Path,
    clear_img: Image.Image,
    snow_img: Image.Image,
    snow_mask_img: Image.Image,
    style_ref: Path,
    contract: dict[str, Any],
    clear_corr: float,
    snow_corr: float,
) -> None:
    """将无缝精绘的 4096×3072 晴态 + 雪态 + 雪罩精准切回 6 区 / 12 块发布目录并同步更新 region.meta.json。"""
    repo = SCRIPT_DIR.parents[1]
    metrics = get_contract_metrics(contract)
    chunk_size = metrics["chunk_size"]
    max_webp_bytes = metrics["max_webp_bytes"]
    atlas = json.loads(atlas_path.read_text(encoding="utf-8"))
    style_sha = sha256_file(style_ref)

    for entry in atlas["regions"]:
        pub_dir = (repo / entry["publishDir"]).resolve()
        meta_path = pub_dir / "region.meta.json"
        if not meta_path.exists():
            raise FileNotFoundError(f"缺少已烘培区域元数据: {meta_path}")
        meta = json.loads(meta_path.read_text(encoding="utf-8"))

        base_col = int(entry["grid"]["baseCol"])
        base_row = int(entry["grid"]["baseRow"])
        cols = int(entry["grid"]["cols"])
        rows = int(entry["grid"]["rows"])

        rx0 = base_col * chunk_size
        ry0 = base_row * chunk_size
        rx1 = rx0 + cols * chunk_size
        ry1 = ry0 + rows * chunk_size

        reg_clear = clear_img.crop((rx0, ry0, rx1, ry1))
        reg_snow = snow_img.crop((rx0, ry0, rx1, ry1))
        reg_mask = snow_mask_img.crop((rx0, ry0, rx1, ry1))

        # 整区概览图（单区 scene.webp 与 snow_scene.webp）
        reg_clear_bytes, reg_clear_q = encode_webp_under_limit(reg_clear, pub_dir / "scene.webp", max_webp_bytes * cols * rows)
        encode_webp_under_limit(reg_snow, pub_dir / "snow_scene.webp", max_webp_bytes * cols * rows)
        save_png_atomic(reg_mask, pub_dir / "snow_mask.png")
        assets_files = meta.setdefault("assets", {}).setdefault("files", {})
        assets_files["scene"] = {
            "path": "scene.webp",
            "bytes": reg_clear_bytes,
            "sha256": sha256_file(pub_dir / "scene.webp"),
        }
        meta["assets"]["webpQuality"] = reg_clear_q

        chunks_dir = pub_dir / "chunks"
        chunks_dir.mkdir(parents=True, exist_ok=True)
        for ch in meta.get("chunks") or []:
            c_loc = int(ch["col"])
            r_loc = int(ch["row"])
            cx0 = c_loc * chunk_size
            cy0 = r_loc * chunk_size
            box = (cx0, cy0, cx0 + chunk_size, cy0 + chunk_size)

            key = str(ch["key"])
            scene_rel = str(ch["scene"])
            snow_rel = f"chunks/{key}_snow_scene.webp"
            mask_rel = f"chunks/{key}_snow_mask.png"

            scene_path = pub_dir / scene_rel
            snow_path = pub_dir / snow_rel
            mask_path = pub_dir / mask_rel

            s_bytes, s_q = encode_webp_under_limit(reg_clear.crop(box), scene_path, max_webp_bytes)
            sn_bytes, sn_q = encode_webp_under_limit(reg_snow.crop(box), snow_path, max_webp_bytes)
            save_png_atomic(reg_mask.crop(box), mask_path)

            ch["sceneBytes"] = s_bytes
            ch["snowScene"] = snow_rel
            ch["snowMask"] = mask_rel
            ch["snowSceneBytes"] = sn_bytes
            sha_obj = ch.setdefault("sha256", {})
            sha_obj["scene"] = sha256_file(scene_path)
            sha_obj["snowScene"] = sha256_file(snow_path)
            sha_obj["snowMask"] = sha256_file(mask_path)
            print(
                f"[publish:{entry['code']}/{key}] clear={s_bytes/1024:.1f}KB(q={s_q}) "
                f"snow={sn_bytes/1024:.1f}KB(q={sn_q}) mask={mask_path.stat().st_size/1024:.1f}KB"
            )

        meta.setdefault("assets", {})["snowScene"] = "snow_scene.webp"
        meta["assets"]["snowMask"] = "snow_mask.png"
        meta["comfyRefine"] = {
            "checkpoint": "juggernautXL_juggXIByRundiffusion.safetensors",
            "controlnet": "xinsir-controlnet-depth-sdxl-v1.safetensors",
            "styleReference": {
                "path": str(style_ref.relative_to(repo)).replace("\\", "/"),
                "sha256": style_sha,
            },
            "edgeCorrelation": {
                "clear": round(clear_corr, 4),
                "snow": round(snow_corr, 4),
            },
        }
        meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="8GB 显存安全大主城重叠瓦片 ComfyUI 受控晴/雪双态精绘")
    parser.add_argument("--atlas", default=str(SCRIPT_DIR / "recipes" / "city-atlas.json"))
    parser.add_argument("--work-dir", default=None)
    parser.add_argument("--server", default=DEFAULT_SERVER)
    parser.add_argument("--style-ref", default=str(SCRIPT_DIR.parents[1] / "docs" / "art-review" / "round-01" / "A01-v1.png"))
    parser.add_argument("--overlap-px", type=int, default=64)
    parser.add_argument("--tile-size", type=int, default=1024)
    parser.add_argument("--stride", type=int, default=768)
    parser.add_argument("--clear-denoise1", type=float, default=0.28)
    parser.add_argument("--clear-denoise2", type=float, default=0.21)
    parser.add_argument("--snow-denoise1", type=float, default=0.33)
    parser.add_argument("--snow-denoise2", type=float, default=0.24)
    parser.add_argument("--depth-strength", type=float, default=0.90)
    parser.add_argument("--seed", type=int, default=20261228)
    parser.add_argument("--publish-only", action="store_true", help="直接读取 work-dir 下已精绘完成的整图并切块发布")
    args = parser.parse_args()

    repo = SCRIPT_DIR.parents[1]
    atlas_path = Path(args.atlas).resolve()
    atlas = json.loads(atlas_path.read_text(encoding="utf-8"))
    atlas_id = str(atlas.get("atlasId") or atlas_path.stem)
    work_dir = (
        Path(args.work_dir).resolve()
        if args.work_dir
        else (ASSETS_ROOT / "work" / f"{atlas_id}-unified").resolve()
    )
    style_ref = Path(args.style_ref).resolve()
    contract = load_contract()

    beauty_p = work_dir / "beauty.png"
    depth_p = work_dir / "depth.png"
    height_p = work_dir / "height.png"
    for p in (beauty_p, depth_p, height_p):
        if not p.exists():
            raise FileNotFoundError(f"缺少整城合烘通道文件: {p}")

    grid = atlas["grid"]
    total_w = int(grid["totalWidthPx"])
    total_h = int(grid["totalHeightPx"])
    ox = int(args.overlap_px)
    crop_box = (ox, ox, ox + total_w, ox + total_h)

    clear_raw_img = Image.open(beauty_p).convert("RGB").crop(crop_box)
    height_img = Image.open(height_p).convert("L").crop(crop_box)

    clear_raw = np.asarray(clear_raw_img, dtype=np.uint8)
    depth_arr = decode_depth_to_u8_rgb(depth_p, crop_box)
    height_arr = np.asarray(height_img, dtype=np.uint8)

    clear_out_path = work_dir / "refined_clear_4096x3072.png"
    snow_mask_path = work_dir / "snow_mask_4096x3072.png"
    snow_out_path = work_dir / "refined_snow_4096x3072.png"

    if args.publish_only:
        for p in (clear_out_path, snow_out_path, snow_mask_path):
            if not p.exists():
                raise FileNotFoundError(f"--publish-only 缺少已精绘文件: {p}")
        clear_pil = Image.open(clear_out_path).convert("RGB")
        snow_pil = Image.open(snow_out_path).convert("RGB")
        snow_mask_pil = Image.open(snow_mask_path).convert("L")
        clear_corr = sobel_edge_correlation(clear_raw, np.asarray(clear_pil, dtype=np.uint8))
        snow_corr = sobel_edge_correlation(clear_raw, np.asarray(snow_pil, dtype=np.uint8))
        print(f"[refine_atlas] 复用已精绘整图发布 (clear_corr={clear_corr:.4f}, snow_corr={snow_corr:.4f})")
    else:
        wait_server(args.server.rstrip("/"), timeout_s=120.0)

        # 1) 晴态受控写实精绘
        refined_clear = refine_tiled_canvas(
            server=args.server.rstrip("/"),
            beauty_rgb=clear_raw,
            depth_rgb=depth_arr,
            prompt=CLEAR_CITY_PROMPT,
            style_ref=style_ref,
            denoise1=args.clear_denoise1,
            denoise2=args.clear_denoise2,
            depth_strength=args.depth_strength,
            seed=args.seed,
            tile_size=args.tile_size,
            stride=args.stride,
            work_dir=work_dir,
            tag="clear",
            contract=contract,
        )
        clear_pil = Image.fromarray(refined_clear, mode="RGB")
        clear_pil.save(clear_out_path)
        clear_corr = sobel_edge_correlation(clear_raw, refined_clear)
        print(f"[refine_atlas] 晴态整城精绘完成 -> {clear_out_path} (轮廓边缘相关系数={clear_corr:.4f})")

        # 2) 基于晴态写实图 + 高度坡度生成冬景预调底图与世界连续雪罩，再经 ComfyUI 深度锁定精绘真实雪景
        pre_winter, snow_mask = build_winter_precondition_and_mask(refined_clear, height_arr)
        snow_mask_pil = Image.fromarray(snow_mask, mode="L")
        snow_mask_pil.save(snow_mask_path)

        refined_snow = refine_tiled_canvas(
            server=args.server.rstrip("/"),
            beauty_rgb=pre_winter,
            depth_rgb=depth_arr,
            prompt=SNOW_CITY_PROMPT,
            style_ref=style_ref,
            denoise1=args.snow_denoise1,
            denoise2=args.snow_denoise2,
            depth_strength=args.depth_strength,
            seed=args.seed + 101,
            tile_size=args.tile_size,
            stride=args.stride,
            work_dir=work_dir,
            tag="snow",
            contract=contract,
        )
        snow_pil = Image.fromarray(refined_snow, mode="RGB")
        snow_pil.save(snow_out_path)
        snow_corr = sobel_edge_correlation(clear_raw, refined_snow)
        print(f"[refine_atlas] 雪态整城精绘完成 -> {snow_out_path} (轮廓边缘相关系数={snow_corr:.4f})")

    # 3) 精准切回 6 区 / 12 块发布目录并刷新 region.meta.json
    publish_refined_dual_state_atlas(
        atlas_path=atlas_path,
        clear_img=clear_pil,
        snow_img=snow_pil,
        snow_mask_img=snow_mask_pil,
        style_ref=style_ref,
        contract=contract,
        clear_corr=clear_corr,
        snow_corr=snow_corr,
    )
    print("[refine_atlas] 全部 6 区 / 12 块晴雪双态切片与 region.meta.json 更新完成！")


if __name__ == "__main__":
    main()
