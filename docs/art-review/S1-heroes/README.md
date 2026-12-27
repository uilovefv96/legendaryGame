# S1.4 · 青衫剑客 A 已选定 · V5 持剑奔跑待复审

**流云三式 · 首轮待评审**：[素招与三种反馈](jian-b1/liuyun.mp4) · [工作台与复拍](../../04-runbooks/本地运行.md#共享剑法工作台)。每组依次是侧面素招、斜视挥空、格挡、命中，前 11.6 秒原速，随后半速。重点看拂云转穿林时是否拖拍、穿林是否顺腕、回风的重心和收步。练功桩仅为模拟目标，录像按相位采样，不是联机或实时帧率证据。

**V5 剑法组合 · 待评审**：[Q1 连击](jian-q1/q1.mp4) · [Q2 突进归鞘](jian-q1/q2.mp4) · [交互工作台与复拍](../../04-runbooks/本地运行.md#共享剑法工作台)。两段均先原速、后半速，取自工作台 30 fps 相位采样，不能用于评估实时帧率。

- Q1 先看 45° 整套，再看侧面 A → B → C，重点看转身时腕部和剑尖是否连贯。比较接缝时，在工作台锁同一视角换路线。
- Q2 先看侧面突进接一击，再看 45° 突进接两击。留意后脚刹停、回正时长、剑柄由掌心交给剑鞘的时机。长袍在深蹲、扭腰时仍有尖折和挤压，需复审。

**V5 直刺腕部返修 · 待复审**：[同帧侧面](jian-r2/wrist.jpg) · [原速与半速](jian-r2/wrist.mp4)。左右都是青衫 V5，左 `jian-r1`、右 `jian-r2`。观察护腕到手背的延伸方向和出剑后回收。下方首版两招录像保留作对照。

**共享剑法 A · 全身样例待评审**：[踏步直刺 · 侧面](jian-r1/thrust.mp4) · [转髋斩击 · 45°](jian-r1/slash.mp4) · [早期仅上身试验](shared-motion.mp4) · [交互工作台](../../04-runbooks/本地运行.md#共享剑法工作台)。左为旧版 17 骨固定剑，右为 V5 游戏档 51 骨独立青锋。两招均由 GameShipKit / Jaehyun Cho 的 [CC0 原片](../../03-pipelines/共享动作库与武学系统设计.md)适配。每段前两圈原速、后两圈半速，由工作台逐相位截图编码，不是实时帧率证明。

- 直刺看后脚支撑、前脚先抬再落、转肩送剑及回收。V5 腕部仍偏折，膝前袍片有尖折，握点重合不能代替手型评审。
- 斩击看躯干带动、剑弧和收势。两段均为离线单招，没有连招、伤害和特效。[采样数据](../../03-pipelines/武学动作生产与验收规范.md#共享剑法-jian-r1)。

**2026-12-27 第五轮**：[古城门近景实跑](v5/court.mp4) · [V4 / V5 同步对照](v5/run.mp4) · [摆臂侧面](v5/side.jpg) · [本地工作台](../../04-runbooks/本地运行.md#青衫剑客-a--开发预览)。已按确认的 B 方案重建右臂和持剑姿态，补左手五指、肩后贴图和袍摆权重，保留 V4 头部、步行与独立直剑、剑鞘。

- 古城门：1920×1080，实录拔剑、走转跑、减速、转身急停、再跑接横斩与收剑。重点看停步时剑尖轨迹和横斩起势。
- 同步对照：左 V4、右 V5，0～6 秒侧面，6～12 秒斜视。每个角度前 3 秒原速，后 3 秒半速。原地同步采样，不含地图位移。
- 仍需复核：大步抬膝时衣片的局部尖折、肩部材质分界和左手握形。当前是单人开发试装，未作为全职业母版。

**2026-12-27 第四轮**：[V3 / V4 离线对照页](v4/compare.html) · [古城门实拍](v4/court-v4.jpg) · [工作台与重拍](../../04-runbooks/本地运行.md#青衫剑客-a--开发预览)。针对第三轮脸颊偏肿、领口层次不清、走路右肘外拐的反馈，本轮只复审两项：

1. [正脸](v4/face-v4.jpg)、[斜侧](v4/turn-v4.jpg)、[交领](v4/collar-v4.jpg)：看脸颊与下颌轮廓、内外领交叠和肩颈接缝，尤其留意领片与原衣料的材质差异。
2. 持剑步行：[正面](v4/walk-front.mp4) · [侧面](v4/walk-side.mp4) · [45°](v4/walk-angle.mp4)。左 V3、右 V4，同步原地步态，前两圈原速、第三圈半速。看右肘摆幅、手腕与剑是否连贯、剑是否穿过衣摆。

**2026-12-27 第三轮**：[V2 / V3 离线对照页](v3/compare.html) · [古城门实拍](v3/court-1920.jpg) · [工作台用法](../../04-runbooks/本地运行.md#青衫剑客-a--开发预览)。同一 Chrome 工作台、相同光照和动作进度，局部镜头分别跟随掌心或头骨。截图来自[实机回归](../../../game-web-client/e2e/qingshan-v3.visual.ts)，保留 V2 原图。

- A 右手：[空手](v3/relax-v3.jpg)、[持剑](v3/grip-v3.jpg)、[奔跑](v3/run-v3.jpg)、[横斩](v3/cut-v3.jpg)。优先看前臂和掌背是否协调；指根接缝、护腕材质、握柄与拇指接触仍需人工复核。
- B 头部：[游戏档](v3/face-v3.jpg)、[近景档](v3/face-detail.jpg)、[斜侧](v3/turn.jpg)、[侧面](v3/profile.jpg)、[灰模](v3/clay.jpg)、[线框](v3/wire.jpg)。核对面相、五官、发际和颈口；眼神固定，发束、衣领仍有硬边。

## 第二轮

**2026-12-27 第二轮**：[同机位对照页](v2/compare.html)可离线打开，拖动分界线看古城全景、人物正面、握剑近景与横斩。使用 1920×1080 的 Chrome 实拍，V1 与 V2 都在同一工作台或同一站位采集，非设定图。对照图供评审，未覆盖原版基准。

[古城门 V2](v2/court-v2.jpg) · [人物正面](v2/lab-v2.jpg) · [握剑](v2/hand-v2.jpg) · [横斩](v2/slash-v2.jpg) · [地图重建](../S1-A01/README.md) · [运行与录制](../../04-runbooks/本地运行.md)。优先看正常视距能否辨清青衫与手中剑，再看起停、入鞘、衣摆穿插与腕口接缝。工作台截图中的帧率包括初次编译或切换后的短时采样，不能当作性能验收结果。

### 2026-12-27 复核：右手不协调、面部方块感明显

两项均未通过美术评审。下图是 **V2 现状**，用于后续同帧复审。工作台 1920×1080、默认光照、暂停，截取局部；面部为正面待机第 0 帧放大，右手为游戏档「握剑近景」持剑奔跑第 0 帧。近景用于排查，不代表游戏视距。

| [右手 · 持剑奔跑](v2/wrist-run.jpg) | [正面 · 游戏档](v2/face-game.jpg) | [正面 · 减面前](v2/face-detail.jpg) |
| --- | --- | --- |
| ![前臂与掌部折转、护腕开口](v2/wrist-run.jpg) | ![眉眼、鼻梁和下颌折线](v2/face-game.jpg) | ![减面前仍可见折线](v2/face-detail.jpg) |

先复核[右手动作与头部两个局部样例](../../03-pipelines/3D角色资产与动画管线方案.md#v2-返修与复审)，通过前不将此候选作为批量角色母版。

## 第一轮

2026-12-27。已按负责人选择制作 A 空手底模、独立直剑与剑鞘。先看 [古城门实机](A-court-v1.jpg)、[工作台正面](A-lab-v1.jpg)、[横斩近景](A-slash-v1.jpg)。[运行与重建](../../03-pipelines/3D角色资产与动画管线方案.md)。旧 [A01 实机角色](../S1-A01/swordsman.html)保留对照。下方两张设定图仅为美术参考，未将三视图直接送入单图生模。

| 方案 | 建议保留 | 建模前需确定 |
| --- | --- | --- |
| [A · 青衫剑客](A-jian-v1.png) | 米色麻布、青灰交领、垂直长衣轮廓与腰间朱绳。接近城门和竹林参考中的浅衣游侠 | 袍摆破损建议收敛；剑鞘长度与剑身须按同一尺度重画。分片衣摆、长发与剑鞘需分别处理 |
| [B · 玄衣刀客](B-dao-v1.png) | 斗笠、暗褐皮背心、肋侧铁片、短下摆。俯视时可靠笠沿和腰巾区分身体朝向 | 发髻露出笠顶，建议改低发髻及完整笠顶。补足暗部层次，明确刀鞘两处悬挂点和曲率 |

先比较右侧人物轮廓及持械方向，再看左侧手指、护手与武器的关系。推荐 A 先验证基础人体、长衣和握剑，B 留作可拆头饰、刀与轻甲的对照。若采用 A 配斗笠，保留无帽发型，另做佩戴时的头发状态。

## 参考与制作记录

已人工复看负责人提供的城门视频 23 秒与郊外视频 26 秒，原片和提帧留在本机。两张设定图使用内置 ImageGen 独立生成，直接参考已通过的 [A01](../round-01/A01-v1.png) 与 [B01](../round-01/B01-v1.png)。只有从 A 经内置 ImageGen 单独生成的 [A-neutral-v1.png](A-neutral-v1.png) 通过 [production.json](production.json) 发送给混元。下方保留最终提示词。

### A 空手底模参考

从这张原创角色设定图制作专用于图生3D的单人正视参考图。纯白无缝背景，无地面阴影。只画一个男人一次，居中完整从发髻到靴底，竖版全身，正面正交，均匀柔光，细腻逼真写实PBR角色。保持左侧人物的成熟中国男性面容、头身比、发髻与黑马尾、米白色粗麻交领青灰缘长衫、布料纹理、褐色护腕腰带、腰间一处红绳玉扣、深灰宽腿裤、黑色旧布靴。重要：完全去掉武器、剑、剑鞘、帽子和手持物，双手空，五指轻微自然弯曲向斜下方。完全对称的标准 A-pose，身体直立双臂从肩膀向左右外展约45度并向下伸直，腋下和身体之间留清楚的大三角空白，双手远离胯部。双脚平放朝前，双腿分开略宽于肩，从两腿根至脚之间有贯通的白背景缝隙。两片长衫下摆左右分开各自落在左右腿上，至膝下，避免连成裙子。无飘带。绝无其他视图、道具、文字或多个人。

### A

Use case: stylized-concept. Original character design plate A for a grounded historical Chinese wuxia ARPG. One beautifully cohesive landscape 3:2 image, no text whatsoever. Treat input 1 (town) and input 2 (river path) only as lighting, era and weathering references, never depict their scenery or figures. DESIGN: Qing grey roaming jian swordsman. An original Chinese man age 32, lean, tall but realistic 7.6 heads, high tied black hair, natural long half ponytail with a blackened bronze hairpin, a few flyaways, defined cheekbones, calm intent eyes, faint stubble; a real weathered traveler. No hat. Warm ivory undyed ramie cross-collar right-closing overrobe, desaturated slate-teal lapels and trailing split inner skirt in faded blue-grey, belted at natural waist, separate side-slit panels ending mid calf, visible separate dark trousers and dusty stitched black cloth boots, slim worn dark chestnut belt and bracers, one tiny cinnabar cord and a simple celadon toggle. Distinctive restrained layered collar, narrow tapered wrists. Faded indigo woven border at hem; precise edge wear, actual seams, wrinkles from weight and motion, restrained mud at the hem. ONE slim traditional straight Chinese double edge jian sword in his right hand, palm closed around the dark wrapped grip BETWEEN pommel and modest tarnished brass crossguard; blade about 75 cm, point angles outward down safely clear of ground and body. Matching empty plain dark wood scabbard secured at left hip with two straps. Three full-body depictions OF THE SAME SINGLE DESIGN in evenly spaced columns on one uninterrupted warm light stone-gray seamless studio floor. Left: large front 3/4 standing, viewer sees the face, right sword arm on viewer left; center: matching large rear 3/4 standing to inspect rear tailoring, hair and weapon suspension; right: a slightly smaller but fully detailed game-view true 45-degree overhead isometric full body stepping into a sword guard, edge read against floor. All complete from crown to soles with margins, aligned on a common ground, soft contact shadows. Modest upper left sunlight, soft skylight in occlusion. Highly realistic expensive historical costume and prop reference, sculptural physically based CG surfaces, finely resolved matte textile, subdued rich earth palette, human anatomy, cinematic but practical. Not anime, no text, no dividers, no ornaments on paper, no vignettes, no graphics, no UI, no weapon duplicates, no magic, no glow, no exaggerated fantasy or opera details. Show entire swords.

### B

Use case: stylized-concept. Original character design plate B for a grounded historical Chinese wuxia ARPG. One beautifully cohesive landscape 3:2 image, no text whatsoever. Treat input 1 (town) and input 2 (river path) only as lighting, era and weathering references, never depict their scenery or figures. DESIGN: Dark-clad veteran dao swordsman. An original Chinese man age 36, strong lean build with natural shoulders and realistic 7.6 heads, weather-beaten skin, short black stubble, alert gaze, long hair bundled high and tied with a russet cord. An unmistakable shallow, broad Chinese woven brown bamboo douli rain hat with a dark repaired rim and a chin cord, tipped up enough to see his face. Restrained well-used late imperial Chinese travel clothing, ink indigo charcoal cross collar narrow-sleeve tunic with side slits to the knee, dark umber leather vest over padded cotton, small rows of worn blackened iron lamellar protection over ribs only, real ties and hand stitching, slim oxhide wrist guards and belt, one brick-red sash tucked under belt and a small worn brown belt pouch, tapered black trousers, worn shin wraps, dusty leather boots. Several well-separated dark values to read at a distance; charcoal, smoke indigo, dark brown, glints of blued iron. ONE authentic narrow gently curving Chinese single edge liuyedao saber held in his right hand. Show natural fingers closed around leather grip BETWEEN pommel and compact dark metal disc guard; realistic 75 cm blade angled forward out to his side, edge down, held off the ground. Matching empty scabbard secured at the left hip with two suspension straps, never a second blade. Three full-body depictions OF THE SAME SINGLE DESIGN in evenly spaced columns on one uninterrupted warm light stone-gray seamless studio floor. Left: large front 3/4 standing, viewer sees face under hat, right sword arm on viewer left; center: matching large rear 3/4 standing to inspect rear tailoring, hair and weapon suspension; right: slightly smaller but fully detailed game-view true 45-degree overhead isometric full body stepping into a low saber guard, edge readable against floor. All complete from crown to soles with margins, aligned on a common ground, soft contact shadows. Modest upper left sunlight and soft skylight. High-end realistic historical costume and prop reference, sculptural physically based CG surfaces, finely resolved matte textiles, age at stress points and restrained dust, human anatomy. No text, no dividers, no graphics, no scene, no cape, no magic, no glow, no fantasy spikes, no huge shoulder plates, no ninja mask, no Japanese samurai details, no katana, no weapon duplicates, no anime. Show entire blades.
