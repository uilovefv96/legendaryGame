"""米制古风建筑与景观标准件模块（吸收 court_v2.py 工艺，支持任意位姿与配方复用）。

包含：
1. Parts 通用网格构建器（支持局部矩阵变换，可任意旋转/定位并自动带倒角棱线）；
2. build_arch_bridge_module：真半圆石拱洞 + 错缝石阶 + 中式望柱石栏（对标 B01-v1.png）；
3. build_wuxia_cottage_module：举折曲坡筒瓦飞檐 + 椽头横枋 + 老砖石墙 + 檐下暖灯；
4. build_bamboo_grove_module：带竹节高耸修竹林 + 多色纤长竹叶簇；
5. build_canopy_gobo_proxy：不可见树冠遮光代理（营造林荫明暗与中心日光束，源自 court_v2.py）。
"""
from __future__ import annotations

import math
import random
from math import cos, pi, sin

import bpy
from mathutils import Euler, Matrix, Vector


class Parts:
    """同类构件合批网格构建器，支持自定义局部世界矩阵（任意角度摆放）。"""

    def __init__(self, transform: Matrix | None = None):
        self.transform = transform if transform is not None else Matrix.Identity(4)
        self.verts: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.slots: list[int] = []
        self.mats: list[bpy.types.Material] = []

    def _xf(self, p: Vector | tuple[float, float, float]) -> tuple[float, float, float]:
        v = self.transform @ Vector(p)
        return (v.x, v.y, v.z)

    def add(self, points, faces, mat: bpy.types.Material) -> None:
        base = len(self.verts)
        self.verts.extend(self._xf(p) for p in points)
        if mat not in self.mats:
            self.mats.append(mat)
        mi = self.mats.index(mat)
        self.faces.extend(tuple(base + i for i in f) for f in faces)
        self.slots.extend([mi] * len(faces))

    def loft(self, rings, mat: bpy.types.Material, caps: bool = True) -> None:
        n = len(rings[0])
        faces = [
            (j + i, j + (i + 1) % n, j + (i + 1) % n + n, j + i + n)
            for j in range(0, (len(rings) - 1) * n, n)
            for i in range(n)
        ]
        if caps:
            end = n * (len(rings) - 1)
            faces += [tuple(reversed(range(n))), tuple(range(end, end + n))]
        self.add([v for ring in rings for v in ring], faces, mat)

    def box(self, center, dim, mat: bpy.types.Material, rot_euler=(0.0, 0.0, 0.0)) -> None:
        cx, cy, cz = center
        w, d, h = dim
        rot = Euler(rot_euler, "XYZ").to_matrix()
        c = Vector((cx, cy, cz))
        rings = []
        for k in (-0.5, 0.5):
            ring = []
            for i, j in [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)]:
                ring.append(c + rot @ Vector((i * w, j * d, k * h)))
            rings.append(ring)
        self.loft(rings, mat, caps=True)

    def rod(self, p, q, radius: float, mat: bpy.types.Material, end: float | None = None, sides: int = 8) -> None:
        p, q = Vector(p), Vector(q)
        delta = q - p
        if delta.length < 1e-5:
            return
        d = delta.normalized()
        u = d.orthogonal().normalized()
        v = d.cross(u)
        r_end = radius if end is None else end
        radial = [u * cos(i * 2 * pi / sides) + v * sin(i * 2 * pi / sides) for i in range(sides)]
        self.loft([[p + r * radius for r in radial], [q + r * r_end for r in radial]], mat, caps=True)

    def leaf_blade(
        self,
        base: Vector,
        direction: Vector,
        length: float,
        width: float,
        droop: float,
        mat: bpy.types.Material,
    ) -> None:
        """纤长微垂叶片（双段棱面，无低模方块感）。"""
        d = direction.normalized()
        up = Vector((0, 0, 1))
        side = d.cross(up)
        if side.length < 1e-4:
            side = Vector((1, 0, 0))
        side.normalize()
        mid = base + d * (length * 0.48) - Vector((0, 0, droop * 0.35))
        tip = base + d * length - Vector((0, 0, droop))
        p0 = base
        p1 = mid - side * (width * 0.5)
        p2 = mid + side * (width * 0.5)
        p3 = tip
        self.add([p0, p1, p2, p3], [(0, 1, 2), (1, 3, 2)], mat)

    def flush(
        self,
        name: str,
        col: bpy.types.Collection,
        bevel: float = 0.0,
        smooth: bool = False,
    ) -> bpy.types.Object:
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        for m in self.mats:
            mesh.materials.append(m)
        mesh.polygons.foreach_set("material_index", self.slots)
        if smooth:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.update()
        ob = bpy.data.objects.new(name, mesh)
        col.objects.link(ob)
        if bevel > 0:
            mod = ob.modifiers.new("手工棱线", "BEVEL")
            mod.width = bevel
            mod.segments = 2
        return ob


def build_arch_bridge_module(
    col: bpy.types.Collection,
    origin: tuple[float, float, float],
    rot_z: float,
    mats: dict[str, bpy.types.Material],
    rng: random.Random,
    span_len: float = 8.4,
    deck_width: float = 3.2,
    arch_rise: float = 1.65,
    arch_opening_span: float = 4.6,
) -> tuple[bpy.types.Object, bpy.types.Object]:
    """古风青石单孔拱桥标准件（沿局部 +X 跨越河道，Y 为桥宽）。

    返回 (桥体与石阶网格, 两侧矮栏望柱网格)，便于后期分别烘高度遮挡或调试。
    """
    xf = Matrix.Translation(origin) @ Matrix.Rotation(rot_z, 4, "Z")
    body = Parts(xf)
    rails = Parts(xf)

    half_len = span_len * 0.5
    half_w = deck_width * 0.5
    mat_deck = mats["bridge_deck"]
    mat_wall = mats["bridge_wall"]
    mat_rail = mats["bridge_rail"]
    mat_cap = mats["stone_cap"]

    def deck_z(x: float) -> float:
        t = max(-1.0, min(1.0, x / half_len))
        # 优雅中式拱背：中部平缓、两端有明显步阶坡度
        return arch_rise * (1.0 - t * t) ** 1.08

    # 1) 真半圆拱券石圈（voussoirs）+ 拱腹内壁，确保桥洞完全通透可见暗青溪水
    arch_r = arch_opening_span * 0.5
    arch_center_z = -0.58  # 拱心沉入水面下，水面之上形成饱满拱洞
    arch_segs = 20
    arch_thickness = 0.42
    for i in range(arch_segs):
        a0 = pi * (0.04 + 0.92 * i / arch_segs)
        a1 = pi * (0.04 + 0.92 * (i + 1) / arch_segs)
        am = 0.5 * (a0 + a1)
        r_in = arch_r
        r_out = arch_r + arch_thickness + rng.uniform(-0.015, 0.025)
        # 四角截面沿桥宽 Y 方向挤出
        pts_l = [
            (r_in * cos(a0), -half_w - 0.05, arch_center_z + r_in * sin(a0)),
            (r_out * cos(a0), -half_w - 0.05, arch_center_z + r_out * sin(a0)),
            (r_out * cos(a1), -half_w - 0.05, arch_center_z + r_out * sin(a1)),
            (r_in * cos(a1), -half_w - 0.05, arch_center_z + r_in * sin(a1)),
        ]
        pts_r = [(p[0], half_w + 0.05, p[2]) for p in pts_l]
        body.loft([pts_l, pts_r], mat_wall if i % 2 == 0 else mat_cap, caps=True)

        # 拱背与桥面之间的侧墙实体（spandrel wall），分左右两片与中间填芯，但绝不封堵桥洞！
        x0, x1 = r_out * cos(a1), r_out * cos(a0)
        xm = 0.5 * (x0 + x1)
        z_bot = arch_center_z + r_out * sin(am) - 0.06
        z_top = deck_z(xm) - 0.06
        if z_top > z_bot + 0.05:
            h_fill = z_top - z_bot
            seg_len = max(0.22, abs(x0 - x1) + 0.06)
            body.box((xm, 0.0, z_bot + h_fill * 0.5), (seg_len, deck_width - 0.06, h_fill), mat_wall)

    # 2) 两端厚重青石桥墩/桥台（紧贴拱脚向两岸延伸，深入河床防穿帮）
    for side in (-1, 1):
        for k in range(5):
            x_start = arch_r + 0.05 + k * ((half_len - arch_r + 0.25) / 5.0)
            x_end = arch_r + 0.05 + (k + 1) * ((half_len - arch_r + 0.25) / 5.0)
            xm = side * 0.5 * (x_start + x_end)
            z_top = deck_z(xm) - 0.05
            z_bot = -1.35
            h = max(0.3, z_top - z_bot)
            body.box((xm, 0.0, z_bot + h * 0.5), (abs(x_end - x_start) + 0.04, deck_width + 0.04, h), mat_wall)

    # 3) 平滑错缝青石桥面（中部连续弧面石条，零条纹错台）+ 两端清晰立体石阶踏步
    mid_nx = 6
    mid_span = 3.7
    dx_mid = mid_span / mid_nx
    for ix in range(mid_nx):
        x0 = -mid_span * 0.5 + ix * dx_mid
        x1 = x0 + dx_mid
        z0, z1 = deck_z(x0), deck_z(x1)
        cols = 3 if ix % 2 == 0 else 4
        col_w = (deck_width - 0.34) / cols
        for iy in range(cols):
            y0 = -(deck_width - 0.34) * 0.5 + iy * col_w + 0.012
            y1 = y0 + col_w - 0.024
            dz = rng.uniform(-0.005, 0.006)
            # 按真实弧面顶点贴合构建石板，杜绝矩形块旋转产生的亮暗锯齿横条
            ring_top = [(x0 + 0.01, y0, z0 + dz + 0.06), (x1 - 0.01, y0, z1 + dz + 0.06),
                        (x1 - 0.01, y1, z1 + dz + 0.06), (x0 + 0.01, y1, z0 + dz + 0.06)]
            ring_bot = [(p[0], p[1], p[2] - 0.18) for p in ring_top]
            body.loft([ring_bot, ring_top], mat_deck, caps=True)

    # 两端上桥石阶（每侧 7 级厚实防滑青石踏步，紧密咬合无黑缝）
    step_count = 7
    step_x0 = mid_span * 0.5
    step_x1 = half_len + 0.30
    step_dx = (step_x1 - step_x0) / step_count
    for side in (-1, 1):
        for s in range(step_count):
            x_outer = side * (step_x0 + (s + 0.5) * step_dx)
            z_step = deck_z(side * (step_x0 + (s + 0.32) * step_dx))
            pieces = 3 if s % 2 == 0 else 2
            pw = (deck_width - 0.30) / pieces
            for p in range(pieces):
                ym = -(deck_width - 0.30) * 0.5 + (p + 0.5) * pw
                body.box(
                    (x_outer, ym, z_step - 0.08 + rng.uniform(-0.006, 0.006)),
                    (step_dx + 0.08, pw - 0.016, 0.28),
                    mat_deck,
                )

    # 桥缘顺坡压顶边石（托住石栏杆）
    edge_segs = 18
    for side_y in (-1, 1):
        ey = side_y * (half_w - 0.04)
        for i in range(edge_segs):
            x0 = -half_len - 0.25 + (span_len + 0.5) * (i / edge_segs)
            x1 = -half_len - 0.25 + (span_len + 0.5) * ((i + 1) / edge_segs)
            xm = 0.5 * (x0 + x1)
            z0, z1 = deck_z(x0), deck_z(x1)
            pitch = -math.atan2(z1 - z0, x1 - x0)
            seg_l = math.hypot(x1 - x0, z1 - z0) + 0.03
            body.box((xm, ey, 0.5 * (z0 + z1) + 0.03), (seg_l, 0.28, 0.16), mat_cap, rot_euler=(0.0, pitch, 0.0))

    # 4) 中式雕花望柱与镂空青石矮栏（控高 ~0.82m，保持过桥时仅遮角色下身）
    post_xs = [-half_len - 0.12, -2.65, -1.05, 1.05, 2.65, half_len + 0.12]
    rail_h = 0.78
    for side_y in (-1, 1):
        ry = side_y * (half_w - 0.04)
        for px in post_xs:
            pz = deck_z(px) + 0.08
            # 柱础 + 方望柱身 + 双层石帽 + 宝顶（精雕层次，不再是素木棍）
            rails.box((px, ry, pz + 0.06), (0.30, 0.30, 0.12), mat_cap)
            rails.box((px, ry, pz + rail_h * 0.5 + 0.04), (0.23, 0.23, rail_h), mat_rail)
            rails.box((px, ry, pz + rail_h + 0.07), (0.29, 0.29, 0.08), mat_cap)
            rails.box((px, ry, pz + rail_h + 0.14), (0.20, 0.20, 0.08), mat_rail)
            rails.box((px, ry, pz + rail_h + 0.20), (0.12, 0.12, 0.06), mat_cap)

        # 相邻望柱之间的寻杖扶手 + 镂空石栏板 + 柱间短撑
        for i in range(len(post_xs) - 1):
            x0, x1 = post_xs[i], post_xs[i + 1]
            z0, z1 = deck_z(x0) + 0.08, deck_z(x1) + 0.08
            xm, zm = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
            pitch = -math.atan2(z1 - z0, x1 - x0)
            seg_l = math.hypot(x1 - x0, z1 - z0) - 0.14
            # 上寻杖扶手
            rails.box((xm, ry, zm + rail_h - 0.04), (seg_l, 0.17, 0.10), mat_cap, rot_euler=(0.0, pitch, 0.0))
            # 下地栿石条
            rails.box((xm, ry, zm + 0.15), (seg_l, 0.16, 0.12), mat_wall, rot_euler=(0.0, pitch, 0.0))
            # 中段雕槽石栏板（略凹进，形成明暗立体槽）
            rails.box((xm, ry, zm + 0.45), (seg_l - 0.10, 0.09, 0.36), mat_rail, rot_euler=(0.0, pitch, 0.0))
            # 栏板中部装饰凸块（华板）
            rails.box((xm, ry, zm + 0.45), (seg_l * 0.58, 0.13, 0.22), mat_cap, rot_euler=(0.0, pitch, 0.0))

    bridge_obj = body.flush("B01_ArchBridge_Body", col, bevel=0.012)
    rail_obj = rails.flush("B01_ArchBridge_Rails", col, bevel=0.008)
    return bridge_obj, rail_obj


def build_wuxia_cottage_module(
    col: bpy.types.Collection,
    origin: tuple[float, float, float],
    rot_z: float,
    mats: dict[str, bpy.types.Material],
    rng: random.Random,
    span_x: float = 5.4,
    depth_y: float = 4.0,
    wall_h: float = 2.65,
    with_lantern: bool = True,
) -> list[bpy.types.Object]:
    """江南古风青砖黛瓦村舍模块（吸收 court_v2.py 举折曲坡筒瓦与飞檐工艺）。

    局部坐标：正面朝 +Y（含木格栅门与檐下灯笼），屋脊沿 X 轴。
    """
    xf = Matrix.Translation(origin) @ Matrix.Rotation(rot_z, 4, "Z")
    wall_p = Parts(xf)
    wood_p = Parts(xf)
    roof_p = Parts(xf)

    mat_wall = mats["cottage_wall"]
    mat_wood = mats["old_wood"]
    mat_tile = mats["roof_tile"]
    mat_tile_dark = mats["roof_tile_dark"]
    mat_cap = mats["stone_cap"]

    hx = span_x * 0.5
    hy = depth_y * 0.5

    # 1) 石台基与青砖老墙（含山墙三角封顶）
    wall_p.box((0.0, 0.0, 0.08), (span_x + 0.34, depth_y + 0.34, 0.28), mat_cap)
    wall_p.box((0.0, 0.0, wall_h * 0.5 + 0.14), (span_x, depth_y, wall_h), mat_wall)
    # 两侧山墙上三角
    ridge_h = wall_h + 1.55
    for sx in (-1, 1):
        gx = sx * (hx - 0.12)
        wall_p.add(
            [
                (gx - 0.12, -hy, wall_h + 0.12),
                (gx - 0.12, hy, wall_h + 0.12),
                (gx - 0.12, 0.0, ridge_h),
                (gx + 0.12, -hy, wall_h + 0.12),
                (gx + 0.12, hy, wall_h + 0.12),
                (gx + 0.12, 0.0, ridge_h),
            ],
            [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)],
            mat_wall,
        )

    # 2) 老榆木柱、门框、双扇板门与木格栅窗（正面 +Y 及西山墙 -X）
    for px in (-hx + 0.05, -hx * 0.32, hx * 0.32, hx - 0.05):
        wood_p.box((px, hy + 0.02, wall_h * 0.5 + 0.14), (0.16, 0.16, wall_h), mat_wood)
    # 檐下额枋
    wood_p.box((0.0, hy + 0.04, wall_h + 0.02), (span_x + 0.4, 0.16, 0.18), mat_wood)
    # 双扇旧木门
    wood_p.box((0.35, hy + 0.01, 1.15), (1.36, 0.10, 2.02), mat_wood)
    for dy_bar in (-0.32, 0.0, 0.32):
        wood_p.box((0.35 + dy_bar, hy + 0.06, 1.15), (0.04, 0.03, 1.98), mat_wood)
    # 西侧雕花格栅窗
    win_x = -hx * 0.62
    wood_p.box((win_x, hy + 0.03, 1.48), (1.08, 0.12, 0.96), mat_wood)
    for gx in (-0.32, 0.0, 0.32):
        wood_p.box((win_x + gx, hy + 0.07, 1.48), (0.04, 0.05, 0.88), mat_wood)
    for gz in (-0.24, 0.0, 0.24):
        wood_p.box((win_x, hy + 0.07, 1.48 + gz), (1.00, 0.05, 0.04), mat_wood)
    # 门前青石踏步
    wall_p.box((0.35, hy + 0.38, 0.06), (1.65, 0.56, 0.22), mat_cap)

    # 3) 举折微凹曲线屋面 + 逐垄半圆筒瓦 + 飞檐翘角（源自 court_v2.py 核心算法）
    eave_x = hx + 0.68
    eave_y = hy + 0.72
    slope_drop = ridge_h - (wall_h - 0.16)

    def roof_z(u_y: float, x_pos: float) -> float:
        """u_y in [0, eave_y]: 0 为屋脊，eave_y 为檐口。中式举折微凹 + 翼角起翘。"""
        t = abs(u_y) / eave_y
        corner = (abs(x_pos) / eave_x) ** 6
        return ridge_h - slope_drop * (t ** 0.74) + 0.24 * (t ** 1.6) + 0.22 * corner * (t ** 1.4)

    # 屋面底层封望板（防透光）
    ny_plate = 8
    for side in (-1, 1):
        for iy in range(ny_plate):
            u0 = eave_y * (iy / ny_plate)
            u1 = eave_y * ((iy + 1) / ny_plate)
            z0 = roof_z(u0, 0.0) - 0.08
            z1 = roof_z(u1, 0.0) - 0.08
            p0 = (-eave_x, side * u0, z0)
            p1 = (eave_x, side * u0, z0)
            p2 = (eave_x, side * u1, z1)
            p3 = (-eave_x, side * u1, z1)
            p0b = (p0[0], p0[1], p0[2] - 0.09)
            p1b = (p1[0], p1[1], p1[2] - 0.09)
            p2b = (p2[0], p2[1], p2[2] - 0.09)
            p3b = (p3[0], p3[1], p3[2] - 0.09)
            roof_p.loft([[p0, p1, p2, p3], [p0b, p1b, p2b, p3b]], mat_tile_dark, caps=True)

    # 逐垄古风筒瓦（宽 0.19m 间距，每一垄分段贴合举折曲坡，交替明暗瓦色）
    pitch_x = 0.195
    n_cols = int((2.0 * eave_x) / pitch_x)
    n_rows = 9
    for ix in range(n_cols + 1):
        rx = -eave_x + ix * (2.0 * eave_x / max(1, n_cols))
        col_mat = mat_tile if (ix + rng.randint(0, 1)) % 2 == 0 else mat_tile_dark
        for side in (-1, 1):
            for ir in range(n_rows):
                u0 = eave_y * (ir / n_rows)
                u1 = eave_y * ((ir + 1) / n_rows)
                p_a = (rx, side * u0, roof_z(u0, rx))
                p_b = (rx, side * u1, roof_z(u1, rx))
                roof_p.rod(p_a, p_b, 0.068, col_mat, sides=8)
            # 檐口圆形瓦当（滴水收口）
            tip_p = (rx, side * (eave_y + 0.03), roof_z(eave_y, rx) - 0.01)
            roof_p.rod(
                (rx, side * (eave_y - 0.08), roof_z(eave_y - 0.08, rx)),
                tip_p,
                0.074,
                mat_cap if ix % 3 == 0 else col_mat,
                sides=8,
            )
            # 檐下木椽头（间隔露出）
            if ix % 2 == 0 and abs(rx) < eave_x - 0.2:
                wood_p.rod(
                    (rx, side * (hy - 0.05), wall_h - 0.02),
                    (rx, side * (eave_y - 0.06), roof_z(eave_y, rx) - 0.14),
                    0.034,
                    mat_wood,
                    sides=6,
                )

    # 正脊 + 两端吻兽翘脊 + 四条垂脊
    roof_p.box((0.0, 0.0, ridge_h + 0.11), (2.0 * eave_x + 0.14, 0.24, 0.24), mat_cap)
    for sx in (-1, 1):
        # 脊端翘头
        for k in range(5):
            t0, t1 = k / 5.0, (k + 1) / 5.0
            p0 = (sx * (eave_x + 0.06 + 0.34 * t0), 0.0, ridge_h + 0.16 + 0.30 * t0 * t0)
            p1 = (sx * (eave_x + 0.06 + 0.34 * t1), 0.0, ridge_h + 0.16 + 0.30 * t1 * t1)
            roof_p.rod(p0, p1, 0.11 - 0.05 * t0, mat_cap, sides=8)
        # 垂脊与角翘
        for sy in (-1, 1):
            for ir in range(n_rows):
                u0 = eave_y * (ir / n_rows)
                u1 = eave_y * ((ir + 1) / n_rows)
                roof_p.rod(
                    (sx * eave_x, sy * u0, roof_z(u0, sx * eave_x) + 0.08),
                    (sx * eave_x, sy * u1, roof_z(u1, sx * eave_x) + 0.08),
                    0.092,
                    mat_cap,
                    sides=8,
                )
            # 飞檐角尖翘起
            corner_tip = Vector((sx * eave_x, sy * eave_y, roof_z(eave_y, sx * eave_x) + 0.08))
            for k in range(5):
                t0, t1 = k / 5.0, (k + 1) / 5.0
                q0 = corner_tip + Vector((sx * 0.26 * t0, sy * 0.22 * t0, 0.24 * t0 * t0))
                q1 = corner_tip + Vector((sx * 0.26 * t1, sy * 0.22 * t1, 0.24 * t1 * t1))
                roof_p.rod(q0, q1, 0.095 - 0.06 * t0, mat_cap, sides=8)

    objs = [
        wall_p.flush("Cottage_Walls", col, bevel=0.008),
        wood_p.flush("Cottage_Timber", col, bevel=0.005),
        roof_p.flush("Cottage_RoofTiles", col),
    ]

    # 4) 檐下旧绢红灯笼 + 真实局部暖点光（挂在面向镜头/岔路的门旁西檐下，温润醒目）
    if with_lantern and "lantern" in mats:
        lan_local = Vector((1.65, hy + 0.42, wall_h - 0.46))
        lan_world = xf @ lan_local
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.20, location=lan_world)
        lan = bpy.context.object
        lan.name = "Cottage_Lantern"
        lan.scale = (0.85, 0.85, 1.42)
        lan.data.materials.append(mats["lantern"])
        for c in list(lan.users_collection):
            c.objects.unlink(lan)
        col.objects.link(lan)
        objs.append(lan)

        ldata = bpy.data.lights.new("Cottage_Lantern_Glow", type="POINT")
        ldata.energy = 115.0
        ldata.color = (1.0, 0.45, 0.14)
        ldata.shadow_soft_size = 0.25
        lobj = bpy.data.objects.new("Cottage_Lantern_Glow", ldata)
        lobj.location = lan_world + Vector((0.0, 0.12, -0.05))
        col.objects.link(lobj)
        objs.append(lobj)

    return objs


def build_bamboo_grove_module(
    col: bpy.types.Collection,
    culm_specs: list[tuple[float, float, float, float, float]],
    mats: dict[str, bpy.types.Material],
    rng: random.Random,
    name: str = "BambooGrove",
) -> tuple[bpy.types.Object, bpy.types.Object]:
    """高密修长古风翠竹林模块。

    culm_specs: list of (x, y, base_z, height, lean_angle_rad)
    """
    culms = Parts()
    leaves = Parts()
    mat_culm = mats["bamboo_culm"]
    mat_leaf_pool = [mats["bamboo_leaf_dark"], mats["bamboo_leaf_mid"], mats["bamboo_leaf_light"]]

    for cx, cy, bz, h, lean_ang in culm_specs:
        r0 = rng.uniform(0.036, 0.058)
        segs = 9
        lean_amt = rng.uniform(0.32, 0.88)
        pts = []
        for s in range(segs + 1):
            t = s / segs
            bend = (t ** 1.85) * lean_amt
            pts.append(Vector((cx + cos(lean_ang) * bend, cy + sin(lean_ang) * bend, bz + h * t)))
        for s in range(segs):
            r_a = r0 * (1.0 - 0.58 * (s / segs))
            r_b = r0 * (1.0 - 0.58 * ((s + 1) / segs))
            culms.rod(pts[s], pts[s + 1], r_a, mat_culm, end=r_b, sides=6)
            # 竹节微凸环
            if 0 < s < segs:
                culms.rod(
                    pts[s] - Vector((0, 0, 0.015)),
                    pts[s] + Vector((0, 0, 0.015)),
                    r_a * 1.18,
                    mat_culm,
                    sides=6,
                )

        # 中上部挂密布竹枝与细长竹叶羽片（底部清雅见竹竿，顶部成片阴翳）
        for s in range(3, segs + 1):
            anchor = pts[s]
            n_twigs = 3 if s < 6 else 5
            for _ in range(n_twigs):
                az = rng.uniform(0, 2 * pi)
                twig_len = rng.uniform(0.45, 1.15) * (0.75 + 0.35 * (s / segs))
                twig_end = anchor + Vector((cos(az) * twig_len, sin(az) * twig_len, rng.uniform(-0.18, 0.36)))
                culms.rod(anchor, twig_end, 0.008, mat_culm, end=0.003, sides=4)
                n_blades = rng.randint(8, 14)
                for b in range(n_blades):
                    frac = rng.uniform(0.28, 1.0)
                    lp = anchor.lerp(twig_end, frac) + Vector(
                        (rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), rng.uniform(-0.08, 0.08))
                    )
                    la = az + rng.uniform(-1.35, 1.35)
                    ldir = Vector((cos(la), sin(la), rng.uniform(-0.15, 0.25)))
                    leaves.leaf_blade(
                        lp,
                        ldir,
                        length=rng.uniform(0.24, 0.44),
                        width=rng.uniform(0.042, 0.072),
                        droop=rng.uniform(0.08, 0.18),
                        mat=rng.choice(mat_leaf_pool),
                    )

    c_obj = culms.flush(f"{name}_Culms", col, smooth=True)
    l_obj = leaves.flush(f"{name}_Leaves", col)
    return c_obj, l_obj


def build_canopy_gobo_proxy(
    col: bpy.types.Collection,
    sun_dir: Vector,
    shadow_zones: list[tuple[float, float, float]],
    mat: bpy.types.Material,
    rng: random.Random,
) -> bpy.types.Object:
    """不可见树冠遮光代理（完全复刻 court_v2.py overhead 电影级打光黑科技）。

    shadow_zones: list of (ground_x, ground_y, radius) —— 指定地面要被树冠压暗的区域。
    代理物体放在日光逆方向 9~13 米高空，`visible_camera = False`，相机看不见它，
    但 Cycles 硬件光追会通过它的枝叶缝隙把真实斑驳树影投射到地面和桥面上！
    """
    p = Parts()
    sdir = sun_dir.normalized()
    for gx, gy, rad in shadow_zones:
        n_clumps = max(8, int(rad * 6))
        for _ in range(n_clumps):
            a = rng.uniform(0, 2 * pi)
            r = rad * (rng.random() ** 0.58)
            h = rng.uniform(8.5, 12.5)
            center = Vector((gx + r * cos(a), gy + r * sin(a), 0.0)) + sdir * h
            for _ in range(12):
                lp = center + Vector((rng.gauss(0, 0.52), rng.gauss(0, 0.52), rng.gauss(0, 0.32)))
                ang = rng.uniform(0, 2 * pi)
                p.leaf_blade(
                    lp,
                    Vector((cos(ang), sin(ang), rng.uniform(-0.2, 0.2))),
                    length=rng.uniform(0.28, 0.62),
                    width=rng.uniform(0.14, 0.28),
                    droop=0.05,
                    mat=mat,
                )
    ob = p.flush("Canopy_Gobo_Proxy", col)
    ob.visible_camera = False
    ob.visible_glossy = False
    ob.visible_diffuse = False
    return ob
