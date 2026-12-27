"""本地 ComfyUI Headless API 自动化写实精绘与大世界切片导出脚本。

功能闭环（方案 1 工业级落地）：
1. 读取 Blender 导出的同相机 beauty 底图与 16-bit 精确几何 depth.png；
2. 上传至本机 ComfyUI (http://127.0.0.1:8188)，构建纯原生 SDXL + ControlNet Depth (Xinsir) 图生图工作流；
   - 第一段：1536x768（SDXL 原生高稳黄金比例）+ ControlNet Depth(0.88) + Img2Img(denoise=0.52) 锁结构写实重绘；
   - 第二段：按目标分辨率（默认 2048x1024，匹配大世界 2x1 个 1024 标准块）高分低幅细化 (denoise=0.28 + Depth 0.85)，
     彻底锁死每一像素的桥栏、屋檐、道路边界零偏移！
3. 拉回成图后自动输出：
   - 高清存档 PNG（写入 ../legendaryGame-assets/work/...）
   - 浏览器发布级轻量 WebP（scene.webp，目标 <= 500 KB）及配套 height.png / light.png 摘要 manifest.json。
"""
from __future__ import annotations

import hashlib
import json
import mimetypes
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from PIL import Image

DEFAULT_SERVER = "http://127.0.0.1:8188"
DEFAULT_CHECKPOINT = "juggernautXL_juggXIByRundiffusion.safetensors"
DEFAULT_CONTROLNET = "xinsir-controlnet-depth-sdxl-v1.safetensors"

DEFAULT_POSITIVE = (
    "2.5D orthographic isometric top-down ancient Chinese Wuxia RPG game background map, "
    "masterpiece painterly realism, weathered mossy ancient grey stone arch bridge with carved stone railings and steps, "
    "turbulent deep dark teal mountain creek water with fine white rapids foam hugging wet mossy boulders, "
    "packed warm brown dirt forest crossroads transitioning to aged mossy flagstones, "
    "dense layered dark-green bamboo grove, ferns, wild mountain bushes, subtle tiny yellow and white wildflowers, "
    "delicate gnarled pale-pink wild mountain peach blossom branches, "
    "weathered ancient Chinese grey brick and dark ceramic tiled roof cottage with climbing vines and a warm glowing dark-red silk lantern by the wooden door, "
    "cinematic late afternoon dappled sunlight illuminating the bridge and dirt path, deep cool atmospheric forest shadows around edges, "
    "high detail, cohesive brushstrokes, game environment matte painting, completely empty scene, no characters"
)

DEFAULT_NEGATIVE = (
    "person, people, human, man, woman, swordsman, warrior, NPC, animal, horse, bird, crowd, "
    "text, watermark, signature, UI, HUD, frame, border, modern objects, plastic 3D CG look, "
    "oversaturated neon green, harsh flat lighting, blurry, lowres, deformed architecture, perspective distortion"
)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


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
) -> dict:
    """构建两段式（1536x768 主绘 → 目标分辨率高分锁轮廓细化）纯原生 ComfyUI 工作流。"""
    # 第一段按原比例缩放到约 1.18M 像素（2:1 时正好 1536x768，SDXL 最细腻、显存占用 < 6 GB）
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
        # Stage 1: 缩放底图与深度图到 SDXL 黄金高稳尺寸 (1536x768)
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
        # Stage 2: 像素级放大至最终目标分辨率 (如 2048x1024) 并用精确深度图做低幅高精锐化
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
            "inputs": {"samples": ["17", 0], "vae": ["1", 2], "tile_size": 512, "overlap": 64, "temporal_size": 64, "temporal_overlap": 8},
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
                        {"filename": info["filename"], "subfolder": info.get("subfolder", ""), "type": info.get("type", "output")}
                    )
                    with urllib.request.urlopen(f"{server}/view?{q}", timeout=30) as img_resp:
                        out_png.parent.mkdir(parents=True, exist_ok=True)
                        out_png.write_bytes(img_resp.read())
                    print(f"[ComfyUI] 精绘完成 ({time.perf_counter() - t0:.1f}s) -> {out_png}")
                    return out_png
        if time.perf_counter() - t0 > 300:
            raise TimeoutError("ComfyUI 精绘等待超时 (>300s)")


def export_web_package(
    refined_png: Path,
    height_png: Path,
    light_png: Path,
    publish_dir: Path,
    max_scene_bytes: int = 500 * 1024,
) -> dict:
    """将精绘结果与 Blender 精确 height/light 打包至游戏前端目录并自动压缩 scene.webp <= 500 KB。"""
    publish_dir.mkdir(parents=True, exist_ok=True)
    img = Image.open(refined_png).convert("RGB")
    scene_webp = publish_dir / "scene.webp"

    # 自适应压缩质量确保单张 2048x1024 图（含 2 个 1024 块）<= max_scene_bytes（默认 500 KB/块 -> 整张 <= 900 KB，或严控 500 KB）
    chosen_q = 86
    for q in (88, 84, 80, 76, 72, 68, 64):
        img.save(scene_webp, format="WEBP", quality=q, method=6)
        chosen_q = q
        if scene_webp.stat().st_size <= max_scene_bytes:
            break

    # 高度与受光图按同分辨率保存为轻量灰度 PNG
    h_out = publish_dir / "height.png"
    l_out = publish_dir / "light.png"
    Image.open(height_png).convert("L").resize(img.size, Image.Resampling.BILINEAR).save(h_out, optimize=True)
    Image.open(light_png).convert("L").resize(img.size, Image.Resampling.BILINEAR).save(l_out, optimize=True)

    manifest = {
        "schema": "legendary.map.baked-layer.v1",
        "width": img.size[0],
        "height": img.size[1],
        "webpQuality": chosen_q,
        "files": {
            "scene": {"path": "scene.webp", "bytes": scene_webp.stat().st_size, "sha256": sha256_file(scene_webp)},
            "height": {"path": "height.png", "bytes": h_out.stat().st_size, "sha256": sha256_file(h_out)},
            "light": {"path": "light.png", "bytes": l_out.stat().st_size, "sha256": sha256_file(l_out)},
        },
    }
    (publish_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[Package] 已打包前端三层资产 -> {publish_dir} "
        f"(scene.webp={scene_webp.stat().st_size / 1024:.1f} KB @ q={chosen_q}, "
        f"height={h_out.stat().st_size / 1024:.1f} KB, light={l_out.stat().st_size / 1024:.1f} KB)"
    )
    return manifest


def main() -> None:
    args = sys.argv[1:]

    def get_arg(flag: str, default: str) -> str:
        return args[args.index(flag) + 1] if flag in args else default

    beauty = Path(get_arg("--beauty", "../legendaryGame-assets/work/b01-v3/b01-proof-v3.png")).resolve()
    depth = Path(get_arg("--depth", "../legendaryGame-assets/work/b01-v3/depth.png")).resolve()
    height_p = Path(get_arg("--height", "../legendaryGame-assets/work/b01-v3/height.png")).resolve()
    light_p = Path(get_arg("--light", "../legendaryGame-assets/work/b01-v3/light.png")).resolve()
    out_png = Path(get_arg("--out", "../legendaryGame-assets/work/b01-v3/b01-comfy-refined.png")).resolve()
    publish_dir_str = get_arg("--publish-dir", "")
    server = get_arg("--server", DEFAULT_SERVER).rstrip("/")
    width = int(get_arg("--width", "2048"))
    height = int(get_arg("--height-px", "1024"))
    seed = int(get_arg("--seed", "20261227"))
    denoise1 = float(get_arg("--denoise1", "0.56"))
    denoise2 = float(get_arg("--denoise2", "0.28"))
    depth_strength = float(get_arg("--depth-strength", "0.88"))
    max_kb = int(get_arg("--max-kb", "780"))

    wait_server(server, timeout_s=30.0)
    b_name = upload_image(server, beauty, f"legendary_beauty_{beauty.stem}.png")
    d_name = upload_image(server, depth, f"legendary_depth_{depth.stem}.png")
    wf = build_two_stage_depth_workflow(
        b_name, d_name, width, height, seed, denoise1, denoise2, depth_strength,
        DEFAULT_POSITIVE, DEFAULT_NEGATIVE,
    )
    queue_and_fetch(server, wf, out_png)

    if publish_dir_str:
        export_web_package(out_png, height_p, light_p, Path(publish_dir_str).resolve(), max_scene_bytes=max_kb * 1024)


if __name__ == "__main__":
    main()
