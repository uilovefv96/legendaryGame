"""Legendary Online 全大世界唯一空间、相机、高度与切片硬契约模块。

所有 Blender 构建脚本、多通道导出器、ComfyUI 精绘脚本与自动化测试均通过本模块直读
`tools/map-pipeline/world-contract.json`，禁止各脚本私自硬编码视角、尺度、高度区间或切块规则。

设计约束：
- 本模块必须在无 `bpy` / `mathutils` 的普通 Python 环境下可直接导入（用于单测、切块与打包）；
- 仅在调用 Blender 专属函数（`setup_contract_camera`、`mark_pass_role`）时延迟导入 `bpy` / `mathutils`。
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

CONTRACT_SCHEMA = "legendary.world.contract.v1"
CONTRACT_PATH = Path(__file__).resolve().parents[1] / "world-contract.json"
GROUND_COLLECTION_NAME = "Pass_Ground"

_SQRT2 = math.sqrt(2.0)


def sha256_file(path: Path | str) -> str:
    """计算文件的 SHA-256 十六进制摘要。"""
    p = Path(path)
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def load_contract(contract_path: Path | str | None = None) -> dict[str, Any]:
    """加载并校验 `world-contract.json`，确保 schema 严格匹配 `legendary.world.contract.v1`。"""
    path = Path(contract_path) if contract_path is not None else CONTRACT_PATH
    if not path.exists():
        raise FileNotFoundError(f"未找到世界硬契约文件: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    schema = data.get("schema")
    if schema != CONTRACT_SCHEMA:
        raise ValueError(
            f"世界契约 schema 不匹配: 期望 {CONTRACT_SCHEMA!r}，实际 {schema!r} ({path})"
        )
    return data


def get_contract_metrics(contract: dict[str, Any] | None = None) -> dict[str, Any]:
    """从世界硬契约提取所有核心数值指标，供相机、投影、高度编码、切块与精绘校验统一引用。"""
    cfg = contract if contract is not None else load_contract()
    cam = cfg["camera"]
    scale = cfg["scale"]
    hmap = cfg["heightMap"]
    chunk = cfg["chunk"]
    pipe = cfg["pipeline"]

    euler = cam["eulerDeg"]
    denoise = pipe["aiRefineDenoiseRange"]
    return {
        "schema": cfg["schema"],
        "camera_type": str(cam["type"]),
        "euler_order": str(cam["eulerOrder"]),
        "euler_deg": (float(euler[0]), float(euler[1]), float(euler[2])),
        "px_per_meter": float(scale["pxPerMeter"]),
        "logic_units_per_meter": int(scale["logicUnitsPerMeter"]),
        "hero_height_m": float(scale["heroReferenceHeightM"]),
        "a01_reference_width_px": int(scale["a01ReferenceWidthPx"]),
        "a01_reference_height_px": int(scale["a01ReferenceHeightPx"]),
        "a01_reference_ortho_width_m": float(scale["a01ReferenceOrthoWidthM"]),
        "height_min": float(hmap["minM"]),
        "height_max": float(hmap["maxM"]),
        "chunk_size": int(chunk["sizePx"]),
        "strict_aspect_match": bool(chunk["strictAspectMatch"]),
        "max_webp_bytes": int(chunk["maxSceneWebpBytesPerChunk"]),
        "denoise_range": (float(denoise[0]), float(denoise[1])),
        "require_style_reference": bool(pipe["requireStyleReference"]),
        "require_region_meta_export": bool(pipe["requireRegionMetaExport"]),
    }


def world_to_pixel(
    world_xy: tuple[float, float],
    origin_xy: tuple[float, float] = (0.0, 0.0),
    width_px: int = 1024,
    height_px: int = 1024,
    aim_height_m: float = 0.8,
    contract: dict[str, Any] | None = None,
) -> tuple[float, float]:
    """将地面世界坐标（米）正交投影为像素坐标，与 `mapEditorModel.ts#projectWorldToPixel` 1:1 对齐。"""
    metrics = get_contract_metrics(contract)
    ppm = metrics["px_per_meter"]
    dx = float(world_xy[0]) - float(origin_xy[0])
    dy = float(world_xy[1]) - float(origin_xy[1])
    px = width_px / 2.0 + ((dx + dy) * ppm) / _SQRT2
    py = height_px / 2.0 + (aim_height_m * ppm) / _SQRT2 + ((dx - dy) * ppm) / 2.0
    return (px, py)


def pixel_to_world(
    px_xy: tuple[float, float],
    origin_xy: tuple[float, float] = (0.0, 0.0),
    width_px: int = 1024,
    height_px: int = 1024,
    aim_height_m: float = 0.8,
    contract: dict[str, Any] | None = None,
) -> tuple[float, float]:
    """将像素坐标精确反投影回地面世界坐标（米），与 `world_to_pixel` 往返误差 < 1e-6。"""
    metrics = get_contract_metrics(contract)
    ppm = metrics["px_per_meter"]
    px, py = float(px_xy[0]), float(px_xy[1])
    origin_y = height_px / 2.0 + (aim_height_m * ppm) / _SQRT2
    half_sum = (px - width_px / 2.0) / ppm / _SQRT2
    half_diff = (py - origin_y) / ppm
    dx = half_sum + half_diff
    dy = half_sum - half_diff
    return (float(origin_xy[0]) + dx, float(origin_xy[1]) + dy)


def setup_contract_camera(
    scene: Any,
    target_xy: tuple[float, float] = (0.0, 0.0),
    width_px: int = 1024,
    height_px: int = 1024,
    aim_height_m: float = 0.8,
    distance_m: float = 52.0,
    name: str = "Contract_Ortho_Cam",
    contract: dict[str, Any] | None = None,
) -> Any:
    """在 Blender 场景中创建并锁定完全符合 `world-contract.json` 的唯一 45° 斜视正交相机。"""
    import bpy
    from mathutils import Vector

    metrics = get_contract_metrics(contract)
    ppm = metrics["px_per_meter"]
    ex, ey, ez = metrics["euler_deg"]

    cam_data = bpy.data.cameras.new(name)
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.ortho_scale = float(width_px) / ppm
    cam_data.clip_start = 0.5
    cam_data.clip_end = 250.0

    cam_obj = bpy.data.objects.new(name, cam_data)
    scene.collection.objects.link(cam_obj)

    cam_obj.rotation_mode = "XYZ"
    cam_obj.rotation_euler = (math.radians(ex), math.radians(ey), math.radians(ez))

    # 沿 XYZ(45°, 0°, 45°) 相机局部 +Z 轴退后 distance_m，使视线正对 (target_x, target_y, aim_height_m)
    back_dir = Vector((0.5, -0.5, _SQRT2 / 2.0))
    target = Vector((float(target_xy[0]), float(target_xy[1]), float(aim_height_m)))
    cam_obj.location = target + back_dir * float(distance_m)

    scene.camera = cam_obj
    scene.render.resolution_x = int(width_px)
    scene.render.resolution_y = int(height_px)
    scene.render.resolution_percentage = 100
    scene.render.pixel_aspect_x = 1.0
    scene.render.pixel_aspect_y = 1.0
    return cam_obj


def mark_pass_role(obj: Any, role: str, ground_collection_name: str = GROUND_COLLECTION_NAME) -> Any:
    """为 Blender 对象标记多通道职责属性（`ground` / `structure` / `prop` / `gobo`）。

    当 `role == "ground"` 时，同步确保对象加入 `Pass_Ground` Collection，供受光图与补底图精准筛选，
    彻底杜绝按单图对象名前缀硬编码。
    """
    import bpy

    normalized = str(role).strip().lower()
    if not normalized:
        raise ValueError("pass_role 不能为空")
    obj["pass_role"] = normalized

    if normalized == "ground":
        col = bpy.data.collections.get(ground_collection_name)
        if col is None:
            col = bpy.data.collections.new(ground_collection_name)
            scene = getattr(bpy.context, "scene", None)
            if scene is not None and col.name not in scene.collection.children:
                scene.collection.children.link(col)
        if obj.name not in col.objects:
            col.objects.link(obj)
    return obj


def _save_adaptive_webp(img: Any, out_path: Path, max_bytes: int) -> tuple[int, int]:
    """按 90..52 质量阶梯自适应保存 WebP，确保不超过体积上限且不做任何分辨率拉伸。"""
    qualities = (90, 86, 82, 78, 74, 70, 66, 62, 58, 55, 52)
    last_q = qualities[-1]
    last_size = 0
    for q in qualities:
        img.save(out_path, format="WEBP", quality=q, method=6)
        last_q = q
        last_size = out_path.stat().st_size
        if last_size <= max_bytes:
            return last_q, last_size
    raise ValueError(
        f"WebP 切片体积超出契约上限: {out_path.name} 在最低质量 q={last_q} 时仍为 "
        f"{last_size} B > {max_bytes} B（禁止通过缩放拉伸妥协，请检查噪点或色彩复杂度）"
    )


def slice_region_to_chunks(
    beauty_png: Path | str,
    height_png: Path | str,
    light_png: Path | str,
    publish_dir: Path | str,
    cols: int,
    rows: int,
    crop_origin_px: tuple[int, int] = (0, 0),
    chunk_size: int = 1024,
    max_webp_bytes: int = 512000,
    base_col: int = 0,
    base_row: int = 0,
) -> dict[str, Any]:
    """将含可选重叠边的整幅烘焙图严格裁切并打包为标准 `1024×1024` 分块与整幅预览。

    红线约束：
    - 仅执行精确像素裁切（crop），严禁调用 resize 拉伸或改变长宽比；
    - 校验 beauty / height / light 三图尺寸一致且足够覆盖裁切区域；
    - 每个 1024×1024 分块 `scene.webp` 必须 `<= max_webp_bytes`（默认 512000 B），并记录全量 SHA-256 与字节数。
    """
    try:
        from PIL import Image
    except ImportError:
        # Blender 4.5 内置 Python 默认未安装 Pillow，自动委托系统 Python 执行严格切块与 WebP 压缩（免异机污染 Blender 环境）
        import shutil
        import subprocess
        import sys as _sys

        py_bin = shutil.which("python") or shutil.which("python3")
        if not py_bin or Path(py_bin).resolve() == Path(_sys.executable).resolve():
            raise RuntimeError(
                "当前 Python 缺少 Pillow (PIL)，且未找到可用的系统 python 命令执行切片打包，请安装 Pillow"
            )
        payload = json.dumps(
            {
                "beauty_png": str(Path(beauty_png).resolve()),
                "height_png": str(Path(height_png).resolve()),
                "light_png": str(Path(light_png).resolve()),
                "publish_dir": str(Path(publish_dir).resolve()),
                "cols": int(cols),
                "rows": int(rows),
                "crop_origin_px": [int(crop_origin_px[0]), int(crop_origin_px[1])],
                "chunk_size": int(chunk_size),
                "max_webp_bytes": int(max_webp_bytes),
                "base_col": int(base_col),
                "base_row": int(base_row),
            },
            ensure_ascii=False,
        )
        proc = subprocess.run(
            [py_bin, str(Path(__file__).resolve()), "--slice-payload", payload],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(
                f"委托系统 Python 切片失败 (code={proc.returncode}): {proc.stderr.strip() or proc.stdout.strip()}"
            )
        return json.loads(proc.stdout.strip())

    if cols < 1 or rows < 1:
        raise ValueError(f"分块行列数必须为正整数: cols={cols}, rows={rows}")
    if chunk_size <= 0:
        raise ValueError(f"chunk_size 必须大于 0: {chunk_size}")
    crop_x, crop_y = int(crop_origin_px[0]), int(crop_origin_px[1])
    if crop_x < 0 or crop_y < 0:
        raise ValueError(f"裁切起点不能为负数: crop_origin_px={crop_origin_px}")

    target_w = cols * chunk_size
    target_h = rows * chunk_size
    req_w = crop_x + target_w
    req_h = crop_y + target_h

    beauty_p = Path(beauty_png)
    height_p = Path(height_png)
    light_p = Path(light_png)
    pub_dir = Path(publish_dir)
    chunks_dir = pub_dir / "chunks"

    with (
        Image.open(beauty_p) as b_raw,
        Image.open(height_p) as h_raw,
        Image.open(light_p) as l_raw,
    ):
        if b_raw.size != h_raw.size or b_raw.size != l_raw.size:
            raise ValueError(
                f"三通道源图尺寸不一致，拒绝拉伸对齐: "
                f"beauty={b_raw.size}, height={h_raw.size}, light={l_raw.size}"
            )
        src_w, src_h = b_raw.size
        if src_w < req_w or src_h < req_h:
            raise ValueError(
                f"源图尺寸 ({src_w}x{src_h}) 不足以覆盖裁切目标 "
                f"origin=({crop_x},{crop_y}) + {cols}x{rows}*{chunk_size} => 需至少 ({req_w}x{req_h})"
            )

        crop_box = (crop_x, crop_y, req_w, req_h)
        beauty_full = b_raw.convert("RGB").crop(crop_box)
        height_full = h_raw.convert("L").crop(crop_box)
        light_full = l_raw.convert("L").crop(crop_box)

    pub_dir.mkdir(parents=True, exist_ok=True)
    chunks_dir.mkdir(parents=True, exist_ok=True)

    # 1) 输出整幅无拉伸预览（scene.webp + height.png + light.png）
    full_scene_p = pub_dir / "scene.webp"
    full_height_p = pub_dir / "height.png"
    full_light_p = pub_dir / "light.png"
    full_max_bytes = max_webp_bytes * cols * rows
    full_q, full_scene_bytes = _save_adaptive_webp(beauty_full, full_scene_p, full_max_bytes)
    height_full.save(full_height_p, format="PNG", optimize=True)
    light_full.save(full_light_p, format="PNG", optimize=True)

    # 2) 严格按 chunk_size x chunk_size 切分每一块（左闭右开、上闭下开）
    chunk_entries: list[dict[str, Any]] = []
    for r in range(rows):
        for c in range(cols):
            box = (c * chunk_size, r * chunk_size, (c + 1) * chunk_size, (r + 1) * chunk_size)
            col_idx = base_col + c
            row_idx = base_row + r
            prefix = f"c{col_idx}_r{row_idx}"

            c_scene_p = chunks_dir / f"{prefix}_scene.webp"
            c_height_p = chunks_dir / f"{prefix}_height.png"
            c_light_p = chunks_dir / f"{prefix}_light.png"

            c_q, c_scene_bytes = _save_adaptive_webp(beauty_full.crop(box), c_scene_p, max_webp_bytes)
            height_full.crop(box).save(c_height_p, format="PNG", optimize=True)
            light_full.crop(box).save(c_light_p, format="PNG", optimize=True)

            chunk_entries.append(
                {
                    "col": col_idx,
                    "row": row_idx,
                    "localCol": c,
                    "localRow": r,
                    "width": chunk_size,
                    "height": chunk_size,
                    "webpQuality": c_q,
                    "files": {
                        "scene": {
                            "path": f"chunks/{c_scene_p.name}",
                            "bytes": c_scene_bytes,
                            "sha256": sha256_file(c_scene_p),
                        },
                        "height": {
                            "path": f"chunks/{c_height_p.name}",
                            "bytes": c_height_p.stat().st_size,
                            "sha256": sha256_file(c_height_p),
                        },
                        "light": {
                            "path": f"chunks/{c_light_p.name}",
                            "bytes": c_light_p.stat().st_size,
                            "sha256": sha256_file(c_light_p),
                        },
                    },
                }
            )

    return {
        "width": target_w,
        "height": target_h,
        "cols": cols,
        "rows": rows,
        "baseCol": base_col,
        "baseRow": base_row,
        "chunkSize": chunk_size,
        "cropOriginPx": [crop_x, crop_y],
        "maxWebpBytesPerChunk": max_webp_bytes,
        "webpQuality": full_q,
        "files": {
            "scene": {
                "path": full_scene_p.name,
                "bytes": full_scene_bytes,
                "sha256": sha256_file(full_scene_p),
            },
            "height": {
                "path": full_height_p.name,
                "bytes": full_height_p.stat().st_size,
                "sha256": sha256_file(full_height_p),
            },
            "light": {
                "path": full_light_p.name,
                "bytes": full_light_p.stat().st_size,
                "sha256": sha256_file(full_light_p),
            },
        },
        "chunks": chunk_entries,
    }


def _cli_main() -> None:
    import sys as _sys

    args = _sys.argv[1:]
    if len(args) >= 2 and args[0] == "--slice-payload":
        params = json.loads(args[1])
        result = slice_region_to_chunks(**params)
        print(json.dumps(result, ensure_ascii=False))
        return
    raise SystemExit("用法: python contract.py --slice-payload '<json>'")


if __name__ == "__main__":
    _cli_main()
