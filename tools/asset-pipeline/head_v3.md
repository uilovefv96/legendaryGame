# 青衫剑客 V3 · 样例 B 独立头部

仅用于近景评审。原件为 [MPFB `base.obj`](https://github.com/makehumancommunity/mpfb2/blob/30c159e4632ce72a6c0c6ec9650987cf432608cc/src/mpfb/data/3dobjs/base.obj)，[CC0 1.0 许可](https://github.com/makehumancommunity/mpfb2/blob/30c159e4632ce72a6c0c6ec9650987cf432608cc/LICENSE.ASSETS.md)。保留基础眼睑、鼻翼、唇线和下颌拓扑；调整眉弓、眼角、颧骨、唇峰、下巴和颈口。肤色来自本项目 [A 空手设定图](../../docs/art-review/S1-heroes/A-neutral-v1.png)五官区域的局部投影，眼球、束发、发簪由[脚本](head_v3.py)生成。无额外云端任务。

## 本地重建

使用 Blender 4.5.18 LTS。将上述固定修订的 `base.obj` 保存为 `../legendaryGame-assets/work/legendary-mpfb-base.obj`。脚本校验该文件及设定图的 SHA-256；更换来源后须重新标定，不可只改摘要。

在仓库根执行：

```powershell
blender -b --factory-startup --python-exit-code 1 --python tools/asset-pipeline/head_v3.py -- --review
gltf-transform validate ../legendaryGame-assets/work/qingshan-head-v3/head.glb
```

输出 `../legendaryGame-assets/work/qingshan-head-v3/` 下的 `source.blend` 和 `head.glb`。`--review` 另输出 `head-0.png` 正面、`head-1.png` 斜侧、`head-2.png` 侧面。校验及人工核对通过后，将工作目录的 `head.glb` 复制到 `game-web-client/visual-a01/qingshan-head-v3/` 供独立开发预览。

## 装配与边界

glTF 按米，+Y 向上，+Z 向前，颈根以 Y=0 为标尺，颈底延入衣襟约 4～6 厘米。眼高约 0.156、鼻尖 Z 约 0.133、发髻顶 Y 约 0.324。挂接头骨时须换算骨骼尺度，不能直接以厘米单位装配。验收需要在实机另查转头时的颈口、眼睑、马尾与衣领穿插，以及与身体肤色的衔接。

近景 `head.glb`：696,716 字节，四个网格共 25,672 个三角面：头部 8,564、眼球 1,340、束发 15,424、发簪 344。四个材质，一张 512×512 WebP，其余使用顶点色。`node tools/asset-pipeline/cli.mjs optimize --v3` 同时从该近景件生成游戏档 `game.glb`，摘要见[清单](../../game-web-client/visual-a01/qingshan-v3/manifest.json)。眼神与嘴型固定，马尾未独立蒙皮。头发仍有明显分束，侧面细节少于正面。当前用于判断造型，未作为同屏批量角色或可捏脸模板验收。
