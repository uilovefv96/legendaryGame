# 3D 骨骼角色模型热替换目录（`.glb`）

将带骨骼动画的标准 `.glb` 模型放入本目录后，刷新浏览器即可自动替换内置占位模型，无需修改代码：

| 文件名 | 对应阵营 | 推荐包含的动画片段名（模糊匹配） |
| :--- | :--- | :--- |
| `hero.glb` | 主角（青衫剑客） | `Idle`、`Walk` / `Run`、`Attack` / `Slash` |
| `boss.glb` | 玄霜剑魔 · 首领 | `Idle`、`Walk`、`Attack` / `Slash` |
| `enemy.glb` | 野外敌对刀客 | `Idle`、`Walk`、`Attack` |
| `npc.glb` | 安全雪镇居民 | `Idle`、`Walk` |

## 3 分钟免费获取写实古风模型
1. **AI 生成**：在 Tripo AI / Meshy 生成写实中国古风剑客 `.glb`（勾选自动绑骨）。
2. **动捕绑定**：在 Sketchfab 下载 CC0/CC-BY 免费古风模型，拖入 [Mixamo](https://www.mixamo.com/) 自动绑骨，下载 `Idle` + `Walking` + `Sword Slash` 并在 Blender 中合并导出为单个 `.glb`。
