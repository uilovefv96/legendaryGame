"""地图管线统一定位源资产盘，不依赖 Blender 当前工作目录。"""
import os
from pathlib import Path

_configured = os.environ.get("LEGENDARY_ASSETS_ROOT", "").strip()
ASSETS_ROOT = Path(_configured or Path(__file__).resolve().parents[4] / "legendaryGame-assets").resolve()
