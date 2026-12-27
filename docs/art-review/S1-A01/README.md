# S1 · A01 构图白模 v1（构图通过）

## 2026-12-27 · 石狮、绢灯与青衫行者（候选）

[实机对照页](swordsman.html) · [全景](props-1920.jpg) · [持剑](sword-idle.jpg) · [行走](sword-walk.jpg) · [出剑](sword-slash.jpg) · [角色制作](../../03-工业化生产管线/3D角色资产与动画管线方案.md)。使用 V01 B 视野试制，未替代镜头评审。点击画面可在同一高清地图切换角色。新角色按米制和 45° 俯角投影，标称 10% 不含帽檐、步态和透视方向上的脚尖。

母版 `maps/city/A01/props-r4/A01-props-v1.blend`。原始地图的基础上重做四座石狮、两件绢灯，补墙砖磨损、瓦面苔斑、朱漆和落叶。`exports/A01/props-hd-r4/` 中彩色场景 3440×1440（双倍采样，与显示器无关）、补底和高度 1720×720、受光 430×180。本机 HIP 导出依次约 51.53、7.80、14.80、5.45 秒。运行仅加载场景、高度、受光共 8,372,991 字节；墙面保留原色，局部透出角色。狮后、城外和院门均有实拍，墙后仍是出口，未接 B01。

同级资产库中备齐[道具原包与记录](../../03-工业化生产管线/混元3D资产生成与减面接入规范.md)后可执行第一行重建；已有 `props-r4` 母版可直接从第二行重导。新目录名不得复用，设备参数仅适用于本机。

```powershell
blender -b ../legendaryGame-assets/maps/city/A01/A01-court-v1.blend --python-exit-code 1 -P tools/map-pipeline/court_props.py -- --cycles-device HIP --out ../legendaryGame-assets/maps/city/A01/props-review
$review = New-Item -ItemType Directory -Path ../legendaryGame-assets/exports/A01/props-hd-review -ErrorAction Stop
blender -b ../legendaryGame-assets/maps/city/A01/props-r4/A01-props-v1.blend --python-exit-code 1 -P tools/map-pipeline/export_a01.py -- --cycles-device HIP --wide --detail --out $review.FullName
```

## 古城门 V2 · 2026-12-27

[同机位对照](../S1-heroes/v2/compare.html) · [全景](../S1-heroes/v2/court-v2.jpg)。在 `props-r4` 副本上重做瓦脊、檐角、城砖和石板风化，增加旧木榜、陶瓮、竹筐、灌木、枯枝落叶与疏叶投影。保持相机、原可走区、地标位置和 45° 正交投影；目前是静态场景。角色及武器在浏览器实时渲染，未烘进地图。

源工程 `../legendaryGame-assets/maps/city/A01/court-v2-r1/A01-props-v1.blend`，导出 `../legendaryGame-assets/exports/A01/court-v2-r1/`。V2 主文件名沿用导出器约定，以目录区分修订。仓库根重建到新目录的示例（HIP 为本次实测设备）：

```powershell
blender -b ../legendaryGame-assets/maps/city/A01/props-r4/A01-props-v1.blend --python-exit-code 1 -P tools/map-pipeline/court_v2.py -- --out ../legendaryGame-assets/maps/city/A01/court-v2-review
$courtReview = New-Item -ItemType Directory -Path ../legendaryGame-assets/exports/A01/court-v2-review -ErrorAction Stop
blender -b ../legendaryGame-assets/maps/city/A01/court-v2-review/A01-props-v1.blend --python-exit-code 1 -P tools/map-pipeline/export_a01.py -- --cycles-device HIP --wide --detail --out $courtReview.FullName
```

只交付 `scene.png` 3440×1440、`height.png` 1720×720、`light.png` 430×180 到 `game-web-client/visual-a01/court-v2/`。三件合计 8,818,347 字节。`floor.png` 仅存于素材库。`pnpm test:visual` 在 Web 模块验证双分辨率同站位、狮后和门洞等取景；截图需人工评审。

## 构图记录

[目标画风](../round-01/A01-v1.png) · [白模渲染](whitebox-v1.png)

![城门与街道构图](whitebox-v1.png)

本轮只核对门洞尺度、街道宽度、屋舍退距和主角位置。左上是院门，右上为穿墙门洞，圆形体块代表石狮，三个人偶用于校准，不进底图。首稿屋面挡住主角且拱顶被裁，已调整位置。当前门洞左侧接缝、屋面、石狮轮廓仍需细化。

- 资产工作区：`maps/city/A01/A01-layout-v1.blend`，生成源 `blockout.py`，早期 `A01-blockout.blend` 仅作草稿。先另存修订再编辑，重跑脚本会覆盖同名工程。
- 米制设计，地面 Z=0，白衣人偶脚点为原点；不含斗笠约 1.75 米。门洞朝街面中心 (2.35, 6.15)，净宽 4 米、拱顶 5 米、墙厚 5 米。街道沿 Y 轴，边石中心距 5.3 米。
- 相机位置 (20, −20, 29.08427)，XYZ 欧拉角 (45°, 0°, 45°)，正交宽 25 米，画幅 1440×720。Blender 4.5.18 LTS 重新打开已保存工程，用 Cycles HIP 12 采样渲染单帧，日志耗时 7.61 秒。非游戏帧耗时。
- 后续：处理细部、写实材质及分层导出，再按[生产规范](../../03-工业化生产管线/地图资产生产规范.md)测试遮挡和通行。

## 材质试制 v1（增强图视觉方向已确认）

[Blender 原生渲染](render-v1.png) · [AI 材质增强对照](finish-v1.png) · [已确认的画风参考](../round-01/A01-v1.png)

- `maps/city/A01/A01-court-v1.blend`：在已通过机位上重建错缝铺地、墙砖、拱券、门扇、门楼、筒瓦、石狮和墙根草。程序材质，无人物。以 `A01-layout-v1.blend` 为输入，后台运行 `court-v1.py`，不覆盖白模。原生图 1440×720、16 采样，Cycles HIP 日志 `court.log` 报告 5.99 秒，源工程 9,171,095 字节。
- 从另存工程运行 `layers.py`（后台参数 `-- --cycles-device HIP --layers`）得到 `ground`、`court`、`gate`、`lions`、`grass` 五张同尺寸 RGBA PNG。仅为当前机位可见部分的遮片试导，不含被挡处补底，未验证无缝重组、独立阴影、导航或运行时遮挡。
- 增强图为 ImageGen 使用原生图与 A01 参考生成、再按原生图修复院门台阶的对照稿。1774×887，保留瓦面苔痕、朱漆剥落、石狮雕工与灯笼层次供评审。门洞、石狮基座及檐口与原图有偏移，不能直接套遮罩或进入客户端。细节需回到源工程制作或局部限定范围复核。

## 单画幅漫游 v1（运行验证）

[启动方式](../../04-运行与交接手册/本地运行.md) · [石狮后方](lion.jpg) · [门洞内](gate.jpg)

运行版使用同机位 Blender 原生图。浏览器 1280×720 实走青石街、门洞、城外出口并返回狮后。门内角色变暗，石狮基座遮脚；墙后能看见角色，但局部暗圈仍明显。「城外」只验证穿过墙厚，尚无郊外接景。Vitest 覆盖六地标两两通行、墙体拒绝、正反投影和手动打断。待复核增强细节回填、透明边缘、独立投影、切片及运行时资源占用。

从仓库根目录重导到新候选目录（需同级资产目录、Blender 4.5.18 在 PATH 中。下例仅适用于已验证的 AMD HIP 环境；笔记本的渲染设备需单独验证）。核对候选后才整体更新运行图：

```powershell
$candidate = New-Item -ItemType Directory -Path ../legendaryGame-assets/exports/A01/court-review -ErrorAction Stop
blender -b ../legendaryGame-assets/maps/city/A01/A01-court-v1.blend --python-exit-code 1 -P tools/map-pipeline/export_a01.py -- --cycles-device HIP --out $candidate.FullName
```

`scene.png` 无人全景、`floor.png` 移除遮挡体后重渲的铺地、`height.png` 线性表面高度（0～12 米）均为 1440×720；`light.png` 是保留建筑投影的中性材质受光参考，360×180。四图共 3,795,822 字节。本机 `export-a01.log` 按 scene、floor、light、height 顺序记录 6.56、4.85、1.68、2.47 秒，Cycles 日志 Peak 最高 638.62M，不代表整机显存或客户端占用。

## S1.1 · V01 镜头候选（待负责人选定）

[交互对照](V01.html) · [A 原镜头 1080p](base-1920.jpg) · [B 宽镜头 1080p](wide-1920.jpg) · [A 原镜头 1440p](base-2560.jpg) · [B 宽镜头 1440p](wide-2560.jpg)

同为 A01-court-v1，青石街原点，固定角色待机相位、时间和光照，无操作栏。Chrome 自动化窗口、DPR 1；测试的是浏览器画面，不是物理显示器或 GPU 帧率。对照用左右键或点击图切换。

| 镜头 | 原始覆盖 | 1920×1080 主基准 | 2560×1440 复核 |
|---|---|---:|---:|
| A 现行 | 1440×720，25 米宽 | 12.1% | 12.1% |
| B 候选 | 1720×720，约 29.86 米宽 | 10.0% | 10.0% |

表中是人物标称高度相对窗口高度，未测发冠、服装和武器轮廓。B 保持角色缩放与每米 57.6 像素，补渲两侧各 140 像素，允许看到更多屋面与道路。建议选 B；院落侧面、城墙背后仍需补景，现有采样密度不能代表高清材质。镜头选择不等于材质、遮挡或性能验收。

重导：为宽幅候选准备新的空目录，沿用上文 Blender 命令，在 `--` 后添加 `--wide` 并将 `--out` 改为该目录。核对三张 1720×720 和一张 430×180，审核后配套复制到 `game-web-client/visual-a01/`。此目录只供开发预览，不能替换原四图。运行和恢复步骤见[本地运行](../../04-运行与交接手册/本地运行.md)。
