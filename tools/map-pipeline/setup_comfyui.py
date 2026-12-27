"""初始化并校验本地 E:\\ComfyUI 所需的 SDXL 写实底模与 ControlNet Depth 模型。

优先通过 ModelScope（魔搭阿里云国内高速 CDN）自动下载并断点续传：
- MusePublic/Juggernaut_XL_SD_XL -> juggernautXL_juggXIByRundiffusion.safetensors (~7.1 GB)
- BlackDeCat/xinsir-controlnet-sdxl -> xinsir-controlnet-depth-sdxl-v1.safetensors (~2.5 GB)
所有模型仅存于 E:\\ComfyUI\\models\\，绝不提交入 Git。
"""
from __future__ import annotations

import os
import shutil
import time
from pathlib import Path

COMFY_ROOT = Path(os.environ.get("COMFYUI_ROOT", r"E:\ComfyUI")).resolve()

MODELS = [
    {
        "name": "Juggernaut-XI (写实古风 SDXL 主底模)",
        "repo": "MusePublic/Juggernaut_XL_SD_XL",
        "file": "juggernautXL_juggXIByRundiffusion.safetensors",
        "dest": COMFY_ROOT / "models" / "checkpoints" / "juggernautXL_juggXIByRundiffusion.safetensors",
        "min_bytes": 6_000_000_000,
    },
    {
        "name": "Xinsir ControlNet Depth SDXL v1 (精确深度锁轮廓)",
        "repo": "BlackDeCat/xinsir-controlnet-sdxl",
        "file": "xinsir-controlnet-depth-sdxl-v1.safetensors",
        "dest": COMFY_ROOT / "models" / "controlnet" / "xinsir-controlnet-depth-sdxl-v1.safetensors",
        "min_bytes": 2_000_000_000,
    },
]


def main() -> None:
    if not COMFY_ROOT.exists():
        raise FileNotFoundError(f"未找到 ComfyUI 目录: {COMFY_ROOT}")

    from modelscope.hub.file_download import model_file_download

    cache_dir = COMFY_ROOT / ".modelscope_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    for m in MODELS:
        dest: Path = m["dest"]
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists() and dest.stat().st_size >= m["min_bytes"]:
            print(f"[SKIP] {m['name']} 已就绪 ({dest.stat().st_size / 1e9:.2f} GB) -> {dest}")
            continue

        print(f"[DL][ModelScope] {m['name']} ({m['repo']} / {m['file']}) ...", flush=True)
        t0 = time.perf_counter()
        downloaded = Path(
            model_file_download(
                model_id=m["repo"],
                file_path=m["file"],
                local_dir=str(dest.parent),
            )
        )
        if downloaded.resolve() != dest.resolve():
            shutil.move(str(downloaded), str(dest))
        if dest.stat().st_size < m["min_bytes"]:
            raise RuntimeError(f"下载体积异常过小: {dest.stat().st_size} bytes < {m['min_bytes']}")
        print(f"[OK] {m['name']} 完成 ({dest.stat().st_size / 1e9:.2f} GB, 耗时 {time.perf_counter() - t0:.1f}s)")

    print("[ComfyUI Setup] 全部核心模型已就绪！")


if __name__ == "__main__":
    main()
