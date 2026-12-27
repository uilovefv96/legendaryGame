"""CC0 写实 PBR 材质装配器 + 世界米制连续做旧引擎（借鉴 court_v2.py）。

核心设计：
- 所有材质从本地独立资产库 ../legendaryGame-assets/environments/polyhaven/registry.json 加载真实扫描贴图；
- 统一采用 Object/World Box Projection，免手拆 UV、无拉伸变形、跨砖缝连续；
- 统一接入古风低饱和写实校色（对标 A01-v1 / B01-v1 电影级克制色彩，杜绝高饱和塑料感）；
- 提供多层真实 PBR 无缝混合地表（泥土落叶路 ↔ 林下苔地 ↔ 桥头青石板）与流向溪水着色器。
"""
from __future__ import annotations

import json
from pathlib import Path

import bpy


def get_polyhaven_root() -> Path:
    repo = Path(__file__).resolve().parents[3]
    root = (repo.parent / "legendaryGame-assets" / "environments" / "polyhaven").resolve()
    if not (root / "registry.json").exists():
        raise FileNotFoundError(
            f"未找到 CC0 资产注册表: {root / 'registry.json'}，请先运行 python tools/map-pipeline/fetch_cc0_kit.py"
        )
    return root


def load_registry() -> dict:
    root = get_polyhaven_root()
    return json.loads((root / "registry.json").read_text(encoding="utf-8"))


def _load_image(path: Path, colorspace: str = "sRGB") -> bpy.types.Image:
    key = str(path.resolve())
    for img in bpy.data.images:
        if img.filepath and Path(bpy.path.abspath(img.filepath)).resolve() == path.resolve():
            img.colorspace_settings.name = colorspace
            return img
    img = bpy.data.images.load(key, check_existing=True)
    img.colorspace_settings.name = colorspace
    return img


def build_pbr_material(
    name: str,
    texture_id: str,
    scale: float = 0.45,
    hue: float = 0.5,
    sat: float = 0.78,
    val: float = 0.72,
    tint_rgb: tuple[float, float, float] | None = None,
    tint_strength: float = 0.0,
    rough_bias: float = 0.06,
    normal_strength: float = 1.15,
    moss_strength: float = 0.0,
    damp_height: float = 0.0,
) -> bpy.types.Material:
    """用 Poly Haven CC0 真实贴图创建世界米制 Box-Projected 写实 PBR 材质并叠加古风做旧。"""
    if name in bpy.data.materials:
        return bpy.data.materials[name]

    root = get_polyhaven_root()
    reg = load_registry()
    entry = reg["textures"][texture_id]
    maps = entry["maps"]

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    links = nt.links

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (900, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (600, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # 世界米制坐标（让不同石块/墙体/路面的肌理与风化无缝衔接）
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    geom.location = (-1350, 0)
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.location = (-1120, 0)
    mapping.inputs["Scale"].default_value = (scale, scale, scale)
    links.new(geom.outputs["Position"], mapping.inputs["Vector"])

    def add_tex(slot: str, y: float, colorspace: str = "sRGB"):
        if slot not in maps:
            return None
        p = root / maps[slot]["relativePath"]
        node = nt.nodes.new("ShaderNodeTexImage")
        node.location = (-860, y)
        node.image = _load_image(p, colorspace)
        node.projection = "BOX"
        node.projection_blend = 0.25
        links.new(mapping.outputs["Vector"], node.inputs["Vector"])
        return node

    tex_diff = add_tex("diffuse", 380, "sRGB")
    tex_ao = add_tex("ao", 120, "Non-Color")
    tex_rough = add_tex("roughness", -140, "Non-Color")
    tex_norm = add_tex("normal", -400, "Non-Color")
    tex_disp = add_tex("displacement", -660, "Non-Color")

    # 1) 基础颜色 + AO 缝隙加深 + 古风低饱和校色
    color_sock = tex_diff.outputs["Color"] if tex_diff else None
    if color_sock and tex_ao:
        ao_mul = nt.nodes.new("ShaderNodeMix")
        ao_mul.data_type = "RGBA"
        ao_mul.blend_type = "MULTIPLY"
        ao_mul.inputs["Factor"].default_value = 0.65
        ao_mul.location = (-500, 320)
        links.new(color_sock, ao_mul.inputs["A"])
        links.new(tex_ao.outputs["Color"], ao_mul.inputs["B"])
        color_sock = ao_mul.outputs["Result"]

    if color_sock:
        hsv = nt.nodes.new("ShaderNodeHueSaturation")
        hsv.location = (-280, 320)
        hsv.inputs["Hue"].default_value = hue
        hsv.inputs["Saturation"].default_value = sat
        hsv.inputs["Value"].default_value = val
        links.new(color_sock, hsv.inputs["Color"])
        color_sock = hsv.outputs["Color"]

    if color_sock and tint_rgb and tint_strength > 0:
        tint_mix = nt.nodes.new("ShaderNodeMix")
        tint_mix.data_type = "RGBA"
        tint_mix.blend_type = "MULTIPLY"
        tint_mix.inputs["Factor"].default_value = tint_strength
        tint_mix.inputs["B"].default_value = (*tint_rgb, 1.0)
        tint_mix.location = (-80, 320)
        links.new(color_sock, tint_mix.inputs["A"])
        color_sock = tint_mix.outputs["Result"]

    # 2) 世界连续大尺度脏迹变化（打散贴图重复感，源自 court_v2.py age() 思路）
    macro_noise = nt.nodes.new("ShaderNodeTexNoise")
    macro_noise.location = (-520, 580)
    macro_noise.inputs["Scale"].default_value = 0.28
    macro_noise.inputs["Detail"].default_value = 7.0
    macro_noise.inputs["Roughness"].default_value = 0.72
    links.new(geom.outputs["Position"], macro_noise.inputs["Vector"])

    macro_ramp = nt.nodes.new("ShaderNodeValToRGB")
    macro_ramp.location = (-280, 580)
    macro_ramp.color_ramp.elements[0].position = 0.34
    macro_ramp.color_ramp.elements[0].color = (0.62, 0.64, 0.58, 1.0)
    macro_ramp.color_ramp.elements[1].position = 0.72
    macro_ramp.color_ramp.elements[1].color = (1.06, 1.02, 0.96, 1.0)
    links.new(macro_noise.outputs["Fac"], macro_ramp.inputs["Fac"])

    if color_sock:
        macro_mul = nt.nodes.new("ShaderNodeMix")
        macro_mul.data_type = "RGBA"
        macro_mul.blend_type = "MULTIPLY"
        macro_mul.inputs["Factor"].default_value = 0.72
        macro_mul.location = (120, 340)
        links.new(color_sock, macro_mul.inputs["A"])
        links.new(macro_ramp.outputs["Color"], macro_mul.inputs["B"])
        color_sock = macro_mul.outputs["Result"]

    # 3) 可选世界连续青苔叠加（仅生长在朝上面 + 潮湿噪点区）
    if moss_strength > 0 and color_sock:
        sep_n = nt.nodes.new("ShaderNodeSeparateXYZ")
        sep_n.location = (-520, 820)
        links.new(geom.outputs["Normal"], sep_n.inputs["Vector"])

        up_mask = nt.nodes.new("ShaderNodeMapRange")
        up_mask.location = (-320, 820)
        up_mask.inputs["From Min"].default_value = 0.45
        up_mask.inputs["From Max"].default_value = 0.88
        links.new(sep_n.outputs["Z"], up_mask.inputs["Value"])

        moss_noise = nt.nodes.new("ShaderNodeTexNoise")
        moss_noise.location = (-520, 1020)
        moss_noise.inputs["Scale"].default_value = 0.85
        moss_noise.inputs["Detail"].default_value = 8.0
        moss_noise.inputs["Roughness"].default_value = 0.76
        links.new(geom.outputs["Position"], moss_noise.inputs["Vector"])

        moss_range = nt.nodes.new("ShaderNodeMapRange")
        moss_range.location = (-320, 1020)
        moss_range.inputs["From Min"].default_value = 0.44
        moss_range.inputs["From Max"].default_value = 0.68
        links.new(moss_noise.outputs["Fac"], moss_range.inputs["Value"])

        moss_mul = nt.nodes.new("ShaderNodeMath")
        moss_mul.operation = "MULTIPLY"
        moss_mul.location = (-100, 920)
        links.new(up_mask.outputs["Result"], moss_mul.inputs[0])
        links.new(moss_range.outputs["Result"], moss_mul.inputs[1])

        moss_amt = nt.nodes.new("ShaderNodeMath")
        moss_amt.operation = "MULTIPLY"
        moss_amt.location = (80, 920)
        moss_amt.inputs[1].default_value = moss_strength
        links.new(moss_mul.outputs["Value"], moss_amt.inputs[0])

        moss_mix = nt.nodes.new("ShaderNodeMix")
        moss_mix.data_type = "RGBA"
        moss_mix.location = (320, 380)
        moss_mix.inputs["B"].default_value = (0.048, 0.068, 0.028, 1.0)
        links.new(moss_amt.outputs["Value"], moss_mix.inputs["Factor"])
        links.new(color_sock, moss_mix.inputs["A"])
        color_sock = moss_mix.outputs["Result"]

    # 4) 可选贴地水痕/潮气（模仿 court_v2.py 的墙根/桥墩潮线）
    if damp_height > 0 and color_sock:
        sep_p = nt.nodes.new("ShaderNodeSeparateXYZ")
        sep_p.location = (-100, 620)
        links.new(geom.outputs["Position"], sep_p.inputs["Vector"])

        damp_falloff = nt.nodes.new("ShaderNodeMapRange")
        damp_falloff.location = (100, 620)
        damp_falloff.inputs["From Min"].default_value = -0.5
        damp_falloff.inputs["From Max"].default_value = damp_height
        damp_falloff.inputs["To Min"].default_value = 0.68
        damp_falloff.inputs["To Max"].default_value = 0.0
        links.new(sep_p.outputs["Z"], damp_falloff.inputs["Value"])

        damp_mix = nt.nodes.new("ShaderNodeMix")
        damp_mix.data_type = "RGBA"
        damp_mix.blend_type = "MULTIPLY"
        damp_mix.location = (430, 320)
        damp_mix.inputs["B"].default_value = (0.28, 0.31, 0.25, 1.0)
        links.new(damp_falloff.outputs["Result"], damp_mix.inputs["Factor"])
        links.new(color_sock, damp_mix.inputs["A"])
        color_sock = damp_mix.outputs["Result"]

    if color_sock:
        links.new(color_sock, bsdf.inputs["Base Color"])

    # 5) 粗糙度
    if tex_rough:
        r_add = nt.nodes.new("ShaderNodeMath")
        r_add.operation = "ADD"
        r_add.use_clamp = True
        r_add.location = (220, -140)
        r_add.inputs[1].default_value = rough_bias
        links.new(tex_rough.outputs["Color"], r_add.inputs[0])
        links.new(r_add.outputs["Value"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = 0.82

    # 6) 法线 + 微置换凹凸
    normal_sock = None
    if tex_norm:
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.location = (100, -400)
        nmap.inputs["Strength"].default_value = normal_strength
        links.new(tex_norm.outputs["Color"], nmap.inputs["Color"])
        normal_sock = nmap.outputs["Normal"]
    if tex_disp:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.location = (340, -480)
        bump.inputs["Strength"].default_value = 0.38
        bump.inputs["Distance"].default_value = 0.04
        links.new(tex_disp.outputs["Color"], bump.inputs["Height"])
        if normal_sock:
            links.new(normal_sock, bump.inputs["Normal"])
        normal_sock = bump.outputs["Normal"]
    if normal_sock:
        links.new(normal_sock, bsdf.inputs["Normal"])

    return mat


def build_blended_terrain_material(name: str = "B01_PBR_BlendedGround") -> bpy.types.Material:
    """用顶点色蒙版把 3 套真实 CC0 PBR 贴图（泥土路 / 林下苔地 / 桥头旧青石）无缝融合。

    顶点色通道约定（在地形 Mesh 的 Color Attribute `TerrainMask` 中写入）：
    - R: 主干土路权重 (brown_mud_leaves_01)
    - G: 桥头与路口风化青石权重 (mossy_cobblestone)
    - B: 湿润溪岸岩石/泥滩压暗权重
    剩余权重自动回落到林下腐殖苔地 (forest_ground_04)。
    """
    if name in bpy.data.materials:
        return bpy.data.materials[name]

    root = get_polyhaven_root()
    reg = load_registry()

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    links = nt.links

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (1350, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (1050, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    geom.location = (-1600, 0)

    # 读取顶点色蒙版 + 细微噪点打碎过渡边（彻底杜绝直线硬边）
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "TerrainMask"
    vcol.location = (-1300, 720)
    sep_mask = nt.nodes.new("ShaderNodeSeparateColor")
    sep_mask.location = (-1060, 720)
    links.new(vcol.outputs["Color"], sep_mask.inputs["Color"])

    edge_noise = nt.nodes.new("ShaderNodeTexNoise")
    edge_noise.location = (-1300, 480)
    edge_noise.inputs["Scale"].default_value = 1.6
    edge_noise.inputs["Detail"].default_value = 6.0
    edge_noise.inputs["Roughness"].default_value = 0.72
    links.new(geom.outputs["Position"], edge_noise.inputs["Vector"])

    def perturb_mask(sock, y, strength=0.22):
        sub = nt.nodes.new("ShaderNodeMath")
        sub.operation = "SUBTRACT"
        sub.location = (-980, y)
        sub.inputs[1].default_value = 0.5
        links.new(edge_noise.outputs["Fac"], sub.inputs[0])

        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation = "MULTIPLY"
        mul.location = (-800, y)
        mul.inputs[1].default_value = strength
        links.new(sub.outputs["Value"], mul.inputs[0])

        add = nt.nodes.new("ShaderNodeMath")
        add.operation = "ADD"
        add.use_clamp = True
        add.location = (-620, y)
        links.new(sock, add.inputs[0])
        links.new(mul.outputs["Value"], add.inputs[1])

        ramp = nt.nodes.new("ShaderNodeMapRange")
        ramp.location = (-420, y)
        ramp.inputs["From Min"].default_value = 0.16
        ramp.inputs["From Max"].default_value = 0.84
        links.new(add.outputs["Value"], ramp.inputs["Value"])
        return ramp.outputs["Result"]

    road_mask = perturb_mask(sep_mask.outputs["Red"], 860, 0.24)
    stone_mask = perturb_mask(sep_mask.outputs["Green"], 620, 0.26)
    wet_mask = sep_mask.outputs["Blue"]

    def load_layer(tex_id: str, scale: float, sat: float, val: float, y_base: float):
        maps = reg["textures"][tex_id]["maps"]
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.location = (-1300, y_base)
        mp.inputs["Scale"].default_value = (scale, scale, scale)
        links.new(geom.outputs["Position"], mp.inputs["Vector"])

        diff = nt.nodes.new("ShaderNodeTexImage")
        diff.location = (-1040, y_base + 110)
        diff.image = _load_image(root / maps["diffuse"]["relativePath"], "sRGB")
        diff.projection = "BOX"
        diff.projection_blend = 0.25
        links.new(mp.outputs["Vector"], diff.inputs["Vector"])

        hsv = nt.nodes.new("ShaderNodeHueSaturation")
        hsv.location = (-740, y_base + 110)
        hsv.inputs["Saturation"].default_value = sat
        hsv.inputs["Value"].default_value = val
        links.new(diff.outputs["Color"], hsv.inputs["Color"])

        rough = nt.nodes.new("ShaderNodeTexImage")
        rough.location = (-1040, y_base - 110)
        rough.image = _load_image(root / maps["roughness"]["relativePath"], "Non-Color")
        rough.projection = "BOX"
        rough.projection_blend = 0.25
        links.new(mp.outputs["Vector"], rough.inputs["Vector"])

        norm = nt.nodes.new("ShaderNodeTexImage")
        norm.location = (-1040, y_base - 330)
        norm.image = _load_image(root / maps["normal"]["relativePath"], "Non-Color")
        norm.projection = "BOX"
        norm.projection_blend = 0.25
        links.new(mp.outputs["Vector"], norm.inputs["Vector"])

        return hsv.outputs["Color"], rough.outputs["Color"], norm.outputs["Color"]

    # 三层真实 PBR：林下腐殖地（深墨苔绿棕）、三岔土路（暖灰褐踩实泥土）、桥头石板（大块青苔旧石）
    f_col, f_rgh, f_nrm = load_layer("forest_ground_04", 0.34, 0.86, 0.46, 80)
    r_col, r_rgh, r_nrm = load_layer("brown_mud_leaves_01", 0.38, 0.78, 1.24, -520)
    s_col, s_rgh, s_nrm = load_layer("mossy_cobblestone", 0.24, 0.62, 0.94, -1120)

    def mix_rgba(fac, a, b, x, y):
        m = nt.nodes.new("ShaderNodeMix")
        m.data_type = "RGBA"
        m.location = (x, y)
        links.new(fac, m.inputs["Factor"])
        links.new(a, m.inputs["A"])
        links.new(b, m.inputs["B"])
        return m.outputs["Result"]

    # 林地 -> 土路 -> 桥头青石
    col_fr = mix_rgba(road_mask, f_col, r_col, -80, 260)
    col_frs = mix_rgba(stone_mask, col_fr, s_col, 220, 260)

    rgh_fr = mix_rgba(road_mask, f_rgh, r_rgh, -80, -160)
    rgh_frs = mix_rgba(stone_mask, rgh_fr, s_rgh, 220, -160)

    nrm_fr = mix_rgba(road_mask, f_nrm, r_nrm, -80, -560)
    nrm_frs = mix_rgba(stone_mask, nrm_fr, s_nrm, 220, -560)

    # 宏观泥尘/苔藓起伏变化，打散大面积重复感
    macro = nt.nodes.new("ShaderNodeTexNoise")
    macro.location = (220, 560)
    macro.inputs["Scale"].default_value = 0.22
    macro.inputs["Detail"].default_value = 6.0
    links.new(geom.outputs["Position"], macro.inputs["Vector"])

    macro_r = nt.nodes.new("ShaderNodeValToRGB")
    macro_r.location = (440, 560)
    macro_r.color_ramp.elements[0].position = 0.32
    macro_r.color_ramp.elements[0].color = (0.64, 0.65, 0.58, 1.0)
    macro_r.color_ramp.elements[1].position = 0.74
    macro_r.color_ramp.elements[1].color = (1.08, 1.04, 0.96, 1.0)
    links.new(macro.outputs["Fac"], macro_r.inputs["Fac"])

    col_var = nt.nodes.new("ShaderNodeMix")
    col_var.data_type = "RGBA"
    col_var.blend_type = "MULTIPLY"
    col_var.inputs["Factor"].default_value = 0.68
    col_var.location = (560, 260)
    links.new(col_frs, col_var.inputs["A"])
    links.new(macro_r.outputs["Color"], col_var.inputs["B"])

    # 湿岸变暗变亮（反光增强）
    wet_dark = nt.nodes.new("ShaderNodeMix")
    wet_dark.data_type = "RGBA"
    wet_dark.blend_type = "MULTIPLY"
    wet_dark.inputs["B"].default_value = (0.34, 0.38, 0.36, 1.0)
    wet_dark.location = (780, 260)
    links.new(wet_mask, wet_dark.inputs["Factor"])
    links.new(col_var.outputs["Result"], wet_dark.inputs["A"])
    links.new(wet_dark.outputs["Result"], bsdf.inputs["Base Color"])

    # 湿岸粗糙度压低到 0.26（有水润微光）
    rgh_wet = nt.nodes.new("ShaderNodeMix")
    rgh_wet.data_type = "FLOAT"
    rgh_wet.location = (660, -160)
    rgh_wet.inputs["B"].default_value = 0.28
    links.new(wet_mask, rgh_wet.inputs["Factor"])
    links.new(rgh_frs, rgh_wet.inputs["A"])
    links.new(rgh_wet.outputs["Result"], bsdf.inputs["Roughness"])

    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.location = (660, -560)
    nmap.inputs["Strength"].default_value = 1.25
    links.new(nrm_frs, nmap.inputs["Color"])
    links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def build_realistic_stream_material(
    name: str = "B01_StreamWater_V3",
    flow_angle_rad: float = 0.0,
) -> bpy.types.Material:
    """写实湍急山溪水材质：深墨青水体 + 双层流向波纹 + 岸边与激流白沫（使用顶点色 FoamMask）。"""
    if name in bpy.data.materials:
        return bpy.data.materials[name]

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    links = nt.links

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (1100, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (780, 0)
    bsdf.inputs["IOR"].default_value = 1.333
    bsdf.inputs["Specular IOR Level"].default_value = 0.65
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    geom.location = (-1350, 0)

    # 旋转到水流方向再拉伸坐标，得到真实的顺流细碎波纹与拉丝水花
    mp_flow = nt.nodes.new("ShaderNodeMapping")
    mp_flow.location = (-1100, 120)
    mp_flow.inputs["Rotation"].default_value = (0.0, 0.0, -flow_angle_rad)
    mp_flow.inputs["Scale"].default_value = (0.65, 2.8, 1.0)
    links.new(geom.outputs["Position"], mp_flow.inputs["Vector"])

    # 主浪纹 + 细波纹
    wave_main = nt.nodes.new("ShaderNodeTexNoise")
    wave_main.location = (-820, 260)
    wave_main.inputs["Scale"].default_value = 1.35
    wave_main.inputs["Detail"].default_value = 9.0
    wave_main.inputs["Roughness"].default_value = 0.68
    wave_main.inputs["Distortion"].default_value = 1.15
    links.new(mp_flow.outputs["Vector"], wave_main.inputs["Vector"])

    wave_fine = nt.nodes.new("ShaderNodeTexNoise")
    wave_fine.location = (-820, -40)
    wave_fine.inputs["Scale"].default_value = 4.5
    wave_fine.inputs["Detail"].default_value = 8.0
    wave_fine.inputs["Roughness"].default_value = 0.62
    wave_fine.inputs["Distortion"].default_value = 0.65
    links.new(mp_flow.outputs["Vector"], wave_fine.inputs["Vector"])

    # 读取顶点色 FoamMask（靠岸边和溪石下游自动写入更高白沫权重）
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "FoamMask"
    vcol.location = (-820, 560)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-600, 560)
    links.new(vcol.outputs["Color"], sep.inputs["Color"])

    # 浪花因子 = 顺流细碎浪峰 + 岸边/石边回旋白沫
    foam_comb = nt.nodes.new("ShaderNodeMath")
    foam_comb.operation = "ADD"
    foam_comb.location = (-360, 420)
    links.new(wave_main.outputs["Fac"], foam_comb.inputs[0])

    edge_boost = nt.nodes.new("ShaderNodeMath")
    edge_boost.operation = "MULTIPLY"
    edge_boost.location = (-560, 420)
    edge_boost.inputs[1].default_value = 0.42
    links.new(sep.outputs["Red"], edge_boost.inputs[0])
    links.new(edge_boost.outputs["Value"], foam_comb.inputs[1])

    foam_ramp = nt.nodes.new("ShaderNodeValToRGB")
    foam_ramp.location = (-120, 420)
    foam_ramp.color_ramp.elements[0].position = 0.66
    foam_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    foam_ramp.color_ramp.elements[1].position = 0.86
    foam_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    links.new(foam_comb.outputs["Value"], foam_ramp.inputs["Fac"])

    # 水面颜色：深潭墨青 ↔ 幽青溪水 ↔ 细碎激流白沫（对标 B01-v1.png）
    water_ramp = nt.nodes.new("ShaderNodeValToRGB")
    water_ramp.location = (-120, 140)
    water_ramp.color_ramp.elements[0].position = 0.20
    water_ramp.color_ramp.elements[0].color = (0.012, 0.032, 0.042, 1.0)
    water_ramp.color_ramp.elements[1].position = 0.78
    water_ramp.color_ramp.elements[1].color = (0.032, 0.072, 0.086, 1.0)
    links.new(wave_main.outputs["Fac"], water_ramp.inputs["Fac"])

    col_mix = nt.nodes.new("ShaderNodeMix")
    col_mix.data_type = "RGBA"
    col_mix.location = (380, 260)
    col_mix.inputs["B"].default_value = (0.76, 0.82, 0.84, 1.0)
    links.new(foam_ramp.outputs["Color"], col_mix.inputs["Factor"])
    links.new(water_ramp.outputs["Color"], col_mix.inputs["A"])
    links.new(col_mix.outputs["Result"], bsdf.inputs["Base Color"])

    # 水面光亮（0.07），白沫处哑光粗糙（0.62）
    rgh_mix = nt.nodes.new("ShaderNodeMix")
    rgh_mix.data_type = "FLOAT"
    rgh_mix.location = (380, 20)
    rgh_mix.inputs["A"].default_value = 0.07
    rgh_mix.inputs["B"].default_value = 0.62
    links.new(foam_ramp.outputs["Color"], rgh_mix.inputs["Factor"])
    links.new(rgh_mix.outputs["Result"], bsdf.inputs["Roughness"])

    # 两级凹凸法线让阳光在溪面上反射出碎银般的细波
    bump1 = nt.nodes.new("ShaderNodeBump")
    bump1.location = (180, -240)
    bump1.inputs["Strength"].default_value = 0.34
    bump1.inputs["Distance"].default_value = 0.08
    links.new(wave_main.outputs["Fac"], bump1.inputs["Height"])

    bump2 = nt.nodes.new("ShaderNodeBump")
    bump2.location = (440, -240)
    bump2.inputs["Strength"].default_value = 0.22
    bump2.inputs["Distance"].default_value = 0.03
    links.new(wave_fine.outputs["Fac"], bump2.inputs["Height"])
    links.new(bump1.outputs["Normal"], bump2.inputs["Normal"])
    links.new(bump2.outputs["Normal"], bsdf.inputs["Normal"])

    return mat
