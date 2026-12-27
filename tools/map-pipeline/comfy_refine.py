"""本地 ComfyUI Headless API 受控写实精绘与标准 1024×1024 切片导出脚本。

严格遵循 `tools/map-pipeline/world-contract.json` 硬契约：
1. Blender Cycles PBR 为几何与光影唯一事实源，ComfyUI 精绘仅作为可选、参数化、低 denoise 细节增强；
2. 严禁硬编码单图正向提示词，必须通过 `--prompt` 或 `--prompt-file` 传入区域提示词；
3. 强校验 `denoise1` / `denoise2` 落在契约 `pipeline.aiRefineDenoiseRange`（`[0.20, 0.35]`）内；
4. 当契约 `pipeline.requireStyleReference == true` 时，强制要求传入 `--style-ref` 并记录其路径与 SHA-256；
5. `export_web_package` 接入 `kit.contract.slice_region_to_chunks`，严格按 `1024×1024` 无拉伸切块并校验单块 `<= 512000 B`。
"""
from __future__ import annotations

import json
import mimetypes
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from kit.contract import (  # noqa: E402
    get_contract_metrics,
    load_contract,
    sha256_file,
    slice_region_to_chunks,
)

DEFAULT_SERVER = "http://127.0.0.1:8188"
DEFAULT_CHECKPOINT = "juggernautXL_juggXIByRundiffusion.safetensors"
DEFAULT_CONTROLNET = "xinsir-controlnet-depth-sdxl-v1.safetensors"

# 仅保留通用无人无水印负向词，正向提示词严禁硬编码单图描述
DEFAULT_NEGATIVE = (
    "person, people, human, man, woman, swordsman, warrior, NPC, animal, horse, bird, crowd, "
    "text, watermark, signature, UI, HUD, frame, border, modern objects, plastic 3D CG look, "
    "oversaturated neon green, harsh flat lighting, blurry, lowres, deformed architecture, perspective distortion"
)


def resolve_positive_prompt(
    prompt: str | None = None,
    prompt_file: Path | str | None = None,
) -> str:
    """解析并强校验区域正向提示词：必须通过 `--prompt` 或 `--prompt-file` 提供。"""
    text = ""
    if prompt_file is not None and str(prompt_file).strip():
        p = Path(prompt_file).resolve()
        if not p.exists():
            raise ValueError(f"正向提示词文件不存在: {p}")
        text = p.read_text(encoding="utf-8").strip()
    elif prompt is not None:
        text = str(prompt).strip()

    if not text:
        raise ValueError(
            "缺少区域正向提示词：必须通过 --prompt 或 --prompt-file 提供（契约禁止硬编码单图提示词）"
        )
    return text


def resolve_negative_prompt(
    negative: str | None = None,
    negative_file: Path | str | None = None,
) -> str:
    """解析负向提示词；未提供时使用通用无人无水印负向词。"""
    if negative_file is not None and str(negative_file).strip():
        p = Path(negative_file).resolve()
        if not p.exists():
            raise ValueError(f"负向提示词文件不存在: {p}")
        text = p.read_text(encoding="utf-8").strip()
        if text:
            return text
    if negative is not None and str(negative).strip():
        return str(negative).strip()
    return DEFAULT_NEGATIVE


def validate_denoise_values(
    denoise1: float,
    denoise2: float,
    contract: dict[str, Any] | None = None,
) -> tuple[float, float]:
    """强校验两段精绘的 denoise 均落在契约 `pipeline.aiRefineDenoiseRange`（默认 `[0.20, 0.35]`）内。"""
    metrics = get_contract_metrics(contract)
    d_min, d_max = metrics["denoise_range"]
    d1, d2 = float(denoise1), float(denoise2)
    for label, val in (("denoise1", d1), ("denoise2", d2)):
        if val < d_min - 1e-9 or val > d_max + 1e-9:
            raise ValueError(
                f"{label}={val} 超出世界契约允许的精绘幅度范围 [{d_min:.2f}, {d_max:.2f}]，"
                f"拒绝执行以防破坏 Blender 物理几何与锚点对齐"
            )
    return (d1, d2)


def validate_style_reference(
    style_ref: Path | str | None,
    contract: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """当契约 `requireStyleReference == true` 时，强制校验风格锚定图存在并返回其摘要元数据。"""
    metrics = get_contract_metrics(contract)
    required = metrics["require_style_reference"]
    if style_ref is None or not str(style_ref).strip():
        if required:
            raise ValueError(
                "世界契约要求 requireStyleReference=true，必须通过 --style-ref <path> 指定风格参考图"
            )
        return None

    p = Path(style_ref).resolve()
    if not p.exists() or not p.is_file():
        raise ValueError(f"指定的风格参考图不存在或不是有效文件: {p}")

    return {
        "path": str(p),
        "bytes": p.stat().st_size,
        "sha256": sha256_file(p),
        "ipAdapterReserved": True,
    }


def validate_refine_request(
    *,
    prompt: str | None = None,
    prompt_file: Path | str | None = None,
    negative: str | None = None,
    negative_file: Path | str | None = None,
    denoise1: float = 0.30,
    denoise2: float = 0.24,
    style_ref: Path | str | None = None,
    contract: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """统一校验一次受控 AI 精绘请求的全部硬契约前置条件。"""
    cfg = contract if contract is not None else load_contract()
    pos = resolve_positive_prompt(prompt=prompt, prompt_file=prompt_file)
    neg = resolve_negative_prompt(negative=negative, negative_file=negative_file)
    d1, d2 = validate_denoise_values(denoise1, denoise2, contract=cfg)
    style_meta = validate_style_reference(style_ref, contract=cfg)
    return {
        "positive": pos,
        "negative": neg,
        "denoise1": d1,
        "denoise2": d2,
        "styleReference": style_meta,
    }


def wait_server(server: str, timeout_s: float = 60.0) -> None:
    t0 = time.perf_counter()
    while time.perf_counter() - t0 < timeout_s:
        try:
            with urllib.request.urlopen(f"{server}/system_stats", timeout=3) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(1.5)
    raise RuntimeError(f"无法连接本地 ComfyUI 服务: {server}（超时 {timeout_s}s）")


def upload_image(server: str, path: Path, remote_name: str) -> str:
    boundary = f"----LegendaryBoundary{uuid.uuid4().hex}"
    ctype = mimetypes.guess_type(path.name)[0] or "image/png"
    data = path.read_bytes()
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="image"; filename="{remote_name}"\r\n'
        f"Content-Type: {ctype}\r\n\r\n"
    ).encode("utf-8") + data + (
        f"\r\n--{boundary}\r\n"
        f'Content-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n'
        f"--{boundary}--\r\n"
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{server}/upload/image",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        res = json.loads(resp.read().decode("utf-8"))
        return res["name"]


def build_two_stage_depth_workflow(
    beauty_name: str,
    depth_name: str,
    width: int,
    height: int,
    seed: int,
    denoise1: float,
    denoise2: float,
    depth_strength: float,
    positive: str,
    negative: str,
    checkpoint: str = DEFAULT_CHECKPOINT,
    controlnet: str = DEFAULT_CONTROLNET,
    contract: dict[str, Any] | None = None,
) -> dict:
    """构建两段式（SDXL 低幅锁结构精绘 → 目标分辨率高精锐化）纯原生 ComfyUI 工作流。"""
    validate_denoise_values(denoise1, denoise2, contract=contract)
    stage1_w = max(768, int(round((width / height) * 768 / 64.0)) * 64)
    stage1_h = 768

    return {
        "1": {
            "class_type": "CheckpointLoaderSimple",
            "inputs": {"ckpt_name": checkpoint},
        },
        "2": {
            "class_type": "ControlNetLoader",
            "inputs": {"control_net_name": controlnet},
        },
        "3": {
            "class_type": "LoadImage",
            "inputs": {"image": beauty_name},
        },
        "4": {
            "class_type": "LoadImage",
            "inputs": {"image": depth_name},
        },
        "5": {
            "class_type": "CLIPTextEncode",
            "inputs": {"text": positive, "clip": ["1", 1]},
        },
        "6": {
            "class_type": "CLIPTextEncode",
            "inputs": {"text": negative, "clip": ["1", 1]},
        },
        "7": {
            "class_type": "ImageScale",
            "inputs": {
                "image": ["3", 0],
                "upscale_method": "lanczos",
                "width": stage1_w,
                "height": stage1_h,
                "crop": "disabled",
            },
        },
        "8": {
            "class_type": "ImageScale",
            "inputs": {
                "image": ["4", 0],
                "upscale_method": "lanczos",
                "width": stage1_w,
                "height": stage1_h,
                "crop": "disabled",
            },
        },
        "9": {
            "class_type": "VAEEncode",
            "inputs": {"pixels": ["7", 0], "vae": ["1", 2]},
        },
        "10": {
            "class_type": "ControlNetApplyAdvanced",
            "inputs": {
                "positive": ["5", 0],
                "negative": ["6", 0],
                "control_net": ["2", 0],
                "image": ["8", 0],
                "strength": depth_strength,
                "start_percent": 0.0,
                "end_percent": 0.92,
            },
        },
        "11": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["1", 0],
                "positive": ["10", 0],
                "negative": ["10", 1],
                "latent_image": ["9", 0],
                "seed": seed,
                "steps": 28,
                "cfg": 6.0,
                "sampler_name": "dpmpp_2m_sde",
                "scheduler": "karras",
                "denoise": denoise1,
            },
        },
        "12": {
            "class_type": "VAEDecode",
            "inputs": {"samples": ["11", 0], "vae": ["1", 2]},
        },
        "13": {
            "class_type": "ImageScale",
            "inputs": {
                "image": ["12", 0],
                "upscale_method": "lanczos",
                "width": width,
                "height": height,
                "crop": "disabled",
            },
        },
        "14": {
            "class_type": "ImageScale",
            "inputs": {
                "image": ["4", 0],
                "upscale_method": "lanczos",
                "width": width,
                "height": height,
                "crop": "disabled",
            },
        },
        "15": {
            "class_type": "VAEEncode",
            "inputs": {"pixels": ["13", 0], "vae": ["1", 2]},
        },
        "16": {
            "class_type": "ControlNetApplyAdvanced",
            "inputs": {
                "positive": ["5", 0],
                "negative": ["6", 0],
                "control_net": ["2", 0],
                "image": ["14", 0],
                "strength": min(0.95, depth_strength + 0.05),
                "start_percent": 0.0,
                "end_percent": 0.88,
            },
        },
        "17": {
            "class_type": "KSampler",
            "inputs": {
                "model": ["1", 0],
                "positive": ["16", 0],
                "negative": ["16", 1],
                "latent_image": ["15", 0],
                "seed": seed + 17,
                "steps": 18,
                "cfg": 5.5,
                "sampler_name": "dpmpp_2m_sde",
                "scheduler": "karras",
                "denoise": denoise2,
            },
        },
        "18": {
            "class_type": "VAEDecodeTiled",
            "inputs": {
                "samples": ["17", 0],
                "vae": ["1", 2],
                "tile_size": 512,
                "overlap": 64,
                "temporal_size": 64,
                "temporal_overlap": 8,
            },
        },
        "19": {
            "class_type": "SaveImage",
            "inputs": {"images": ["18", 0], "filename_prefix": "legendary_wuxia_refine"},
        },
    }


def queue_and_fetch(server: str, prompt: dict, out_png: Path) -> Path:
    client_id = uuid.uuid4().hex
    payload = json.dumps({"prompt": prompt, "client_id": client_id}).encode("utf-8")
    req = urllib.request.Request(
        f"{server}/prompt",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            res = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"ComfyUI 拒绝工作流 ({exc.code}): {detail}") from exc

    prompt_id = res["prompt_id"]
    print(f"[ComfyUI] 已提交精绘任务 prompt_id={prompt_id} ...", flush=True)

    t0 = time.perf_counter()
    while True:
        time.sleep(2.0)
        with urllib.request.urlopen(f"{server}/history/{prompt_id}", timeout=15) as resp:
            hist = json.loads(resp.read().decode("utf-8"))
        if prompt_id in hist:
            entry = hist[prompt_id]
            status = entry.get("status", {})
            if status.get("status_str") == "error":
                raise RuntimeError(f"ComfyUI 执行出错: {json.dumps(status, ensure_ascii=False)}")
            outputs = entry.get("outputs", {})
            for node_out in outputs.values():
                imgs = node_out.get("images")
                if imgs:
                    info = imgs[0]
                    q = urllib.parse.urlencode(
                        {
                            "filename": info["filename"],
                            "subfolder": info.get("subfolder", ""),
                            "type": info.get("type", "output"),
                        }
                    )
                    with urllib.request.urlopen(f"{server}/view?{q}", timeout=30) as img_resp:
                        out_png.parent.mkdir(parents=True, exist_ok=True)
                        out_png.write_bytes(img_resp.read())
                    print(f"[ComfyUI] 精绘完成 ({time.perf_counter() - t0:.1f}s) -> {out_png}")
                    return out_png
        if time.perf_counter() - t0 > 300:
            raise TimeoutError("ComfyUI 精绘等待超时 (>300s)")


def export_web_package(
    refined_png: Path | str,
    height_png: Path | str,
    light_png: Path | str,
    publish_dir: Path | str,
    max_webp_bytes: int | None = None,
    cols: int | None = None,
    rows: int | None = None,
    crop_origin_px: tuple[int, int] = (0, 0),
    base_col: int = 0,
    base_row: int = 0,
    style_reference: dict[str, Any] | None = None,
    contract: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """按世界硬契约严格无拉伸切片并打包为前端 `1024×1024` 分块包与 `manifest.json`。"""
    cfg = contract if contract is not None else load_contract()
    metrics = get_contract_metrics(cfg)
    chunk_size = metrics["chunk_size"]
    limit_bytes = metrics["max_webp_bytes"] if max_webp_bytes is None else int(max_webp_bytes)

    refined_p = Path(refined_png)
    pub_dir = Path(publish_dir)
    with Image.open(refined_p) as im:
        src_w, src_h = im.size

    if cols is None or rows is None:
        if metrics["strict_aspect_match"]:
            eff_w = src_w - 2 * int(crop_origin_px[0])
            eff_h = src_h - 2 * int(crop_origin_px[1])
            if eff_w <= 0 or eff_h <= 0 or eff_w % chunk_size != 0 or eff_h % chunk_size != 0:
                raise ValueError(
                    f"违反 strictAspectMatch：有效图像尺寸 ({eff_w}x{eff_h}) 不是 {chunk_size} 的正整数倍，"
                    f"拒绝拉伸打包（源图 {src_w}x{src_h}, crop_origin={crop_origin_px}）"
                )
            cols = eff_w // chunk_size
            rows = eff_h // chunk_size
        else:
            cols = max(1, src_w // chunk_size)
            rows = max(1, src_h // chunk_size)

    sliced = slice_region_to_chunks(
        beauty_png=refined_p,
        height_png=height_png,
        light_png=light_png,
        publish_dir=pub_dir,
        cols=cols,
        rows=rows,
        crop_origin_px=crop_origin_px,
        chunk_size=chunk_size,
        max_webp_bytes=limit_bytes,
        base_col=base_col,
        base_row=base_row,
    )

    manifest: dict[str, Any] = {
        "schema": "legendary.map.baked-layer.v1",
        "contractSchema": metrics["schema"],
        "width": sliced["width"],
        "height": sliced["height"],
        "cols": sliced["cols"],
        "rows": sliced["rows"],
        "baseCol": sliced["baseCol"],
        "baseRow": sliced["baseRow"],
        "chunkSize": sliced["chunkSize"],
        "strictAspectMatch": metrics["strict_aspect_match"],
        "webpQuality": sliced["webpQuality"],
        "files": sliced["files"],
        "chunks": sliced["chunks"],
    }
    if style_reference is not None:
        manifest["styleReference"] = style_reference

    (pub_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(
        f"[Package] 已按 {chunk_size}x{chunk_size} 契约切块打包前端资产 -> {pub_dir} "
        f"({sliced['cols']}x{sliced['rows']} 块, 整幅={sliced['files']['scene']['bytes'] / 1024:.1f} KB)"
    )
    return manifest


def main() -> None:
    args = sys.argv[1:]

    def get_arg(flag: str, default: str = "") -> str:
        return args[args.index(flag) + 1] if flag in args else default

    contract = load_contract()
    metrics = get_contract_metrics(contract)

    beauty = Path(get_arg("--beauty")).resolve() if get_arg("--beauty") else None
    depth = Path(get_arg("--depth")).resolve() if get_arg("--depth") else None
    height_p = Path(get_arg("--height")).resolve() if get_arg("--height") else None
    light_p = Path(get_arg("--light")).resolve() if get_arg("--light") else None
    out_png = Path(get_arg("--out")).resolve() if get_arg("--out") else None
    if beauty is None or depth is None or out_png is None:
        raise ValueError("必须提供 --beauty、--depth 与 --out 参数")

    publish_dir_str = get_arg("--publish-dir", "")
    server = get_arg("--server", DEFAULT_SERVER).rstrip("/")
    width = int(get_arg("--width", str(metrics["chunk_size"] * 2)))
    height = int(get_arg("--height-px", str(metrics["chunk_size"])))
    seed = int(get_arg("--seed", "20261227"))
    denoise1 = float(get_arg("--denoise1", "0.30"))
    denoise2 = float(get_arg("--denoise2", "0.24"))
    depth_strength = float(get_arg("--depth-strength", "0.88"))
    max_webp_bytes = int(get_arg("--max-webp-bytes", str(metrics["max_webp_bytes"])))
    cols_arg = get_arg("--cols", "")
    rows_arg = get_arg("--rows", "")
    crop_x = int(get_arg("--crop-x", "0"))
    crop_y = int(get_arg("--crop-y", "0"))
    base_col = int(get_arg("--base-col", "0"))
    base_row = int(get_arg("--base-row", "0"))

    if metrics["strict_aspect_match"]:
        eff_w = width - 2 * crop_x
        eff_h = height - 2 * crop_y
        if eff_w % metrics["chunk_size"] != 0 or eff_h % metrics["chunk_size"] != 0:
            raise ValueError(
                f"违反 strictAspectMatch：输出有效尺寸 ({eff_w}x{eff_h}) 必须为 {metrics['chunk_size']} 的整数倍"
            )

    validated = validate_refine_request(
        prompt=get_arg("--prompt", "") or None,
        prompt_file=get_arg("--prompt-file", "") or None,
        negative=get_arg("--negative", "") or None,
        negative_file=get_arg("--negative-file", "") or None,
        denoise1=denoise1,
        denoise2=denoise2,
        style_ref=get_arg("--style-ref", "") or None,
        contract=contract,
    )

    wait_server(server, timeout_s=30.0)
    b_name = upload_image(server, beauty, f"legendary_beauty_{beauty.stem}.png")
    d_name = upload_image(server, depth, f"legendary_depth_{depth.stem}.png")
    wf = build_two_stage_depth_workflow(
        b_name,
        d_name,
        width,
        height,
        seed,
        validated["denoise1"],
        validated["denoise2"],
        depth_strength,
        validated["positive"],
        validated["negative"],
        contract=contract,
    )
    queue_and_fetch(server, wf, out_png)

    if publish_dir_str:
        if height_p is None or light_p is None:
            raise ValueError("启用 --publish-dir 打包时必须同时提供 --height 与 --light")
        export_web_package(
            refined_png=out_png,
            height_png=height_p,
            light_png=light_p,
            publish_dir=Path(publish_dir_str).resolve(),
            max_webp_bytes=max_webp_bytes,
            cols=int(cols_arg) if cols_arg else None,
            rows=int(rows_arg) if rows_arg else None,
            crop_origin_px=(crop_x, crop_y),
            base_col=base_col,
            base_row=base_row,
            style_reference=validated["styleReference"],
            contract=contract,
        )


if __name__ == "__main__":
    main()
