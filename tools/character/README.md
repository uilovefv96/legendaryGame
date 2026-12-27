# 青衫剑客样板

在雪镇地址添加 `?hero=qingshan` 试用；主角和其他玩家使用同一份模型模板，各自持有独立骨骼。此开关只影响渲染。原有角色继续作为默认配置。

头部截取自 [MPFB 基础人体网格](https://github.com/makehumancommunity/mpfb2/blob/30c159e4632ce72a6c0c6ec9650987cf432608cc/src/mpfb/data/3dobjs/base.obj)，依照 [MPFB 资产许可](https://github.com/makehumancommunity/mpfb2/blob/30c159e4632ce72a6c0c6ec9650987cf432608cc/LICENSE.ASSETS.md)使用（CC0 1.0）。短衣、左右裤腿、靴子、束发、骨架和三段动作由本项目脚本生成，不使用旧长袍模型或第三方动作。

在仓库根目录用 Blender 4.5 重建：

```powershell
$source = "$env:TEMP/legendary-mpfb-base.obj"
Invoke-WebRequest 'https://raw.githubusercontent.com/makehumancommunity/mpfb2/30c159e4632ce72a6c0c6ec9650987cf432608cc/src/mpfb/data/3dobjs/base.obj' -OutFile $source
blender --background --python-exit-code 1 --python tools/character/build_qingshan.py -- $source game-web-client/public/assets/models/characters/hero-qingshan.glb
```

走路时左右裤腿只受各自同侧骨骼影响，腰封和衣摆随骨盆，双脚按支撑与摆动相位烘焙。渲染层继续使用权威坐标和现有步频估算；不同速度和方向下的实际滑步、远程挥剑同步及多人性能仍需单独验收。

## A01 青衫行者候选

用上述相同版本的 CC0 底网（`--court` 快照附有此文件）。在仓库根目录导出到独立工作目录，检查通过后才更新 `game-web-client/visual-a01/props/swordsman.glb`：

```powershell
blender --background --python-exit-code 1 --python tools/character/build_qingshan.py -- ../legendaryGame-assets/work/legendary-mpfb-base.obj ../legendaryGame-assets/work/swordsman-review.glb --court
gltf-transform validate ../legendaryGame-assets/work/swordsman-review.glb
```

`court_swordsman.py` 制作分腿衣片、竹笠、护腕、剑和三段动作，顶点色合并为布料与钢刃两组。单一骨架由 Armature 修改器指定，蒙皮网格与骨架各自位于场景根部；Blender 4.5.18 会提示按名称选择骨架，不能直接套用于多个骨架实例。重导后复核 `SwordGrip` 父子关系、网格剑尖与动作，运行 `pnpm test` 和 `pnpm test:visual`。
