"""下载并校验 Poly Haven CC0 1.0 写实材质与 3D 自然资产至本地独立资产库。

遵循 docs/美术资产管理规范.md 与 6800 资产管线规范：
- 仅写入仓库外独立资产库 ../legendaryGame-assets/environments/polyhaven/（不入 Git）；
- 为每个资产生成带来源、CC0 1.0 许可与 SHA-256 摘要的 registry.json；
- 幂等执行：已存在且校验通过的文件跳过下载，方便跨机重建。
"""
from __future__ import annotations

import hashlib
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

USER_AGENT = "LegendaryOnlineMapPipeline/1.0"

TEXTURE_IDS = [
    "brown_mud_leaves_01",   # 林间夯土落叶小径
    "forest_ground_04",      # 林下腐殖泥地
    "mossy_cobblestone",     # 青苔旧石板
    "stone_tiles_02",        # 青石错缝砖（桥面/引道）
    "mossy_stone_wall",      # 风化青苔石砌（桥拱/石墙）
    "mossy_rock",            # 溪边青苔岩石
    "grey_roof_tiles_02",    # 江南老黛瓦
    "old_wooden_floor_01",   # 老榆木门窗木梁
    "bark_willow_02",        # 古树皮
]

MODEL_IDS = [
    "boulder_01",            # 写实扫描巨石
    "coast_rocks_01",        # 河岸乱石组 A
    "coast_rocks_02",        # 河岸乱石组 B
    "rock_07",               # 块石
    "moss_01",               # 立体苔藓块
    "fern_02",               # 林下蕨类
    "nettle_plant",          # 浓密阔叶灌木
    "periwinkle_plant",      # 低矮灌木丛
    "celandine_01",          # 林边草本与小黄花
    "grass_medium_01",       # 野草簇
    "flower_ursinia",        # 路边小花簇
    "dry_branches_medium_01",# 地面枯枝
    "island_tree_01",        # 写实阔叶树（可作后景古树与调色桃树）
]


def http_get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def download_file(url: str, dest: Path, expected_md5: str | None = None) -> dict:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        if expected_md5:
            md5 = hashlib.md5(dest.read_bytes()).hexdigest()
            if md5 == expected_md5:
                return {"path": str(dest), "bytes": dest.stat().st_size, "sha256": sha256_file(dest), "cached": True}
        else:
            return {"path": str(dest), "bytes": dest.stat().st_size, "sha256": sha256_file(dest), "cached": True}

    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    with urllib.request.urlopen(req, timeout=60) as resp, tmp.open("wb") as out:
        while True:
            buf = resp.read(256 * 1024)
            if not buf:
                break
            out.write(buf)
    tmp.replace(dest)
    return {"path": str(dest), "bytes": dest.stat().st_size, "sha256": sha256_file(dest), "cached": False}


def fetch_texture(asset_id: str, root: Path, res: str = "2k") -> dict:
    files = http_get_json(f"https://api.polyhaven.com/files/{asset_id}")
    asset_dir = root / "textures" / asset_id
    maps_out: dict[str, dict] = {}
    # 抓取 Diffuse / Normal(GL) / Roughness / AO / Displacement (优先 jpg 控体积，法线/置换优先 png/jpg)
    wanted = {
        "diffuse": ("Diffuse", ["jpg", "png"]),
        "normal": ("nor_gl", ["png", "jpg", "exr"]),
        "roughness": ("Rough", ["jpg", "png"]),
        "ao": ("AO", ["jpg", "png"]),
        "displacement": ("Displacement", ["png", "jpg"]),
    }
    for slot, (key, exts) in wanted.items():
        if key not in files:
            continue
        res_block = files[key].get(res) or files[key].get("1k")
        if not res_block:
            continue
        picked_ext = next((e for e in exts if e in res_block), None)
        if not picked_ext:
            continue
        info = res_block[picked_ext]
        filename = f"{asset_id}_{slot}_{res}.{picked_ext}"
        rec = download_file(info["url"], asset_dir / filename, info.get("md5"))
        rec["url"] = info["url"]
        rec["relativePath"] = f"textures/{asset_id}/{filename}"
        maps_out[slot] = rec

    return {
        "id": asset_id,
        "kind": "texture",
        "source": f"https://polyhaven.com/a/{asset_id}",
        "license": "CC0 1.0",
        "resolution": res,
        "maps": maps_out,
    }


def fetch_model(asset_id: str, root: Path, res: str = "2k") -> dict:
    files = http_get_json(f"https://api.polyhaven.com/files/{asset_id}")
    asset_dir = root / "models" / asset_id
    # 优先用 gltf（含 bin 与 textures），Blender 4.5 原生无损导入且路径最干净
    gltf_block = files.get("gltf", {})
    res_block = gltf_block.get(res) or gltf_block.get("1k")
    if not res_block or "gltf" not in res_block:
        raise RuntimeError(f"模型 {asset_id} 缺少 gltf 格式")
    main_info = res_block["gltf"]
    main_name = Path(main_info["url"]).name
    downloaded = {}
    rec_main = download_file(main_info["url"], asset_dir / main_name, main_info.get("md5"))
    rec_main["url"] = main_info["url"]
    downloaded[main_name] = rec_main

    for rel, inc in main_info.get("include", {}).items():
        rec = download_file(inc["url"], asset_dir / rel, inc.get("md5"))
        rec["url"] = inc["url"]
        downloaded[rel] = rec

    return {
        "id": asset_id,
        "kind": "model",
        "source": f"https://polyhaven.com/a/{asset_id}",
        "license": "CC0 1.0",
        "resolution": res,
        "entry": f"models/{asset_id}/{main_name}",
        "files": downloaded,
    }


def main() -> None:
    repo = Path(__file__).resolve().parents[2]
    root = (repo.parent / "legendaryGame-assets" / "environments" / "polyhaven").resolve()
    root.mkdir(parents=True, exist_ok=True)
    res = "1k" if "--1k" in sys.argv else "2k"

    registry = {
        "schema": "legendary-env-cc0-registry-v1",
        "provider": "Poly Haven (https://polyhaven.com)",
        "license": "CC0 1.0 Universal (Public Domain Dedication)",
        "resolution": res,
        "textures": {},
        "models": {},
    }

    print(f"[CC0 Kit] 目标目录: {root} (分辨率: {res})")
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = {}
        for tid in TEXTURE_IDS:
            futures[pool.submit(fetch_texture, tid, root, res)] = ("texture", tid)
        for mid in MODEL_IDS:
            futures[pool.submit(fetch_model, mid, root, res)] = ("model", mid)

        for fut in as_completed(futures):
            kind, aid = futures[fut]
            try:
                rec = fut.result()
                if kind == "texture":
                    registry["textures"][aid] = rec
                    print(f"  [OK][TEX] {aid}: {list(rec['maps'].keys())}")
                else:
                    registry["models"][aid] = rec
                    print(f"  [OK][MOD] {aid}: {rec['entry']} ({len(rec['files'])} files)")
            except Exception as exc:
                print(f"  [ERR][{kind}] {aid}: {exc}", file=sys.stderr)
                raise

    (root / "LICENSE.CC0.txt").write_text(
        "All assets in this folder are downloaded from Poly Haven (https://polyhaven.com)\n"
        "under the CC0 1.0 Universal (Public Domain Dedication) license.\n"
        "https://creativecommons.org/publicdomain/zero/1.0/\n",
        encoding="utf-8",
    )
    reg_path = root / "registry.json"
    reg_path.write_text(json.dumps(registry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[CC0 Kit] 全部完成！已归档 {len(registry['textures'])} 套材质 + {len(registry['models'])} 个写实 3D 模型 -> {reg_path}")


if __name__ == "__main__":
    main()
