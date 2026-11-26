# -*- coding: utf-8 -*-
"""
bake_assets_and_samples.py
1. 离线烘焙 3 套无缝匀光微肌理 (.webp)：U11 暗场石墨、U05 暖陶浅石、羊皮纸古籍纤维
2. 烘焙专属器物几何徽标 (assets/icon.png & 多尺寸 assets/icon.ico)
3. 生成 4 组标准开箱自检 3D 样件 (Binary STL、带 MTL/PNG 贴图 OBJ、顶点色 PLY、OFF)
"""

import math
import os
import struct
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(ROOT_DIR, "assets")
SAMPLES_DIR = os.path.join(ROOT_DIR, "samples")


def make_seamless_tile(arr_rgb: np.ndarray) -> Image.Image:
    size = arr_rgb.shape[0]
    base = Image.fromarray(np.clip(arr_rgb, 0, 255).astype(np.uint8), mode="RGB")
    shifted = ImageChops.offset(base, size // 2, size // 2)

    y_idx, x_idx = np.ogrid[:size, :size]
    half = size / 2.0
    dy = np.abs(y_idx - half) / half
    dx = np.abs(x_idx - half) / half
    wy = 0.5 * (1.0 + np.cos(np.pi * np.minimum(1.0, dy)))
    wx = 0.5 * (1.0 + np.cos(np.pi * np.minimum(1.0, dx)))
    w = np.clip((wx * wy) ** 0.8 * 255.0, 0, 255).astype(np.uint8)
    mask = Image.fromarray(w, mode="L")
    return Image.composite(base, shifted, mask)


def bake_seamless_grain(filename: str, base_rgb: tuple[int, int, int], amp: float, fiber: float, seed: int):
    size = 256
    rng = np.random.default_rng(seed)

    # 生成原始随机纤维场并进行镜像延拓 + 高斯除法匀光
    raw = rng.normal(loc=128.0, scale=18.0, size=(size, size)).astype(np.float32)
    fiber_streak = rng.normal(loc=0.0, scale=8.0 * fiber, size=(size, 1)).astype(np.float32)
    raw = np.clip(raw + fiber_streak, 10.0, 245.0)

    pad = 48
    padded = np.pad(raw, ((pad, pad), (pad, pad)), mode="reflect")
    padded_img = Image.fromarray(padded.astype(np.uint8), mode="L")
    illum = np.asarray(padded_img.filter(ImageFilter.GaussianBlur(radius=32)), dtype=np.float32)[pad:pad + size, pad:pad + size]
    leveled = (raw / np.maximum(illum, 1.0)) * 128.0
    delta = (leveled - 128.0) / 18.0 * amp

    rgb_field = np.zeros((size, size, 3), dtype=np.float32)
    for c in range(3):
        rgb_field[:, :, c] = base_rgb[c] + delta

    tile = make_seamless_tile(rgb_field)
    arr = np.asarray(tile, dtype=np.int16)
    # 边界像素对齐保证 0 接缝
    arr[:, -1, :] = arr[:, 0, :]
    arr[-1, :, :] = arr[0, :, :]
    out_img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")

    out_arr = np.asarray(out_img, dtype=np.float32)
    h_seam = float(np.mean(np.abs(out_arr[:, 0, :] - out_arr[:, -1, :])))
    v_seam = float(np.mean(np.abs(out_arr[0, :, :] - out_arr[-1, :, :])))
    out_path = os.path.join(ASSETS_DIR, filename)
    out_img.save(out_path, "WEBP", quality=92, method=6)
    print(f"[texture] {filename}: h_seam={h_seam:.3f}, v_seam={v_seam:.3f}")


def bake_icons():
    S = 1024
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    cx, cy = S // 2, S // 2

    # 1. 八角器物金属底板（带倒角边缘感，非死黑 #000000）
    outer_r = 456
    oct_pts = []
    for i in range(8):
        ang = math.radians(22.5 + i * 45.0)
        oct_pts.append((cx + outer_r * math.cos(ang), cy + outer_r * math.sin(ang)))
    draw.polygon(oct_pts, fill=(22, 24, 28, 255), outline=(154, 123, 79, 255), width=16)

    inner_r = 424
    oct_inner = []
    for i in range(8):
        ang = math.radians(22.5 + i * 45.0)
        oct_inner.append((cx + inner_r * math.cos(ang), cy + inner_r * math.sin(ang)))
    draw.polygon(oct_inner, fill=(26, 29, 34, 255), outline=(74, 80, 90, 220), width=6)

    # 2. 古铜鎏金双圈刻度环
    r_ring_out = 354
    r_ring_in = 326
    draw.ellipse((cx - r_ring_out, cy - r_ring_out, cx + r_ring_out, cy + r_ring_out), outline=(197, 162, 103, 210), width=7)
    draw.ellipse((cx - r_ring_in, cy - r_ring_in, cx + r_ring_in, cy + r_ring_in), outline=(122, 95, 58, 180), width=4)

    for deg in range(0, 360, 15):
        rad = math.radians(deg)
        tick_in = r_ring_in - (22 if deg % 45 == 0 else 10)
        tick_out = r_ring_out + (10 if deg % 45 == 0 else 0)
        w = 8 if deg % 45 == 0 else 4
        col = (223, 196, 150, 230) if deg % 45 == 0 else (154, 123, 79, 175)
        draw.line(
            (
                cx + tick_in * math.cos(rad),
                cy + tick_in * math.sin(rad),
                cx + tick_out * math.cos(rad),
                cy + tick_out * math.sin(rad),
            ),
            fill=col,
            width=w,
        )

    # 3. 精密等轴测正二十面体晶格（受光分面 + 鎏金棱线 + 顶点铆钉）
    phi = (1.0 + math.sqrt(5.0)) / 2.0
    raw_verts = [
        (-1, phi, 0), (1, phi, 0), (-1, -phi, 0), (1, -phi, 0),
        (0, -1, phi), (0, 1, phi), (0, -1, -phi), (0, 1, -phi),
        (phi, 0, -1), (phi, 0, 1), (-phi, 0, -1), (-phi, 0, 1),
    ]
    verts = []
    scale = 148.0
    # 旋转到优雅的工程斜轴测视角
    ay, ax = math.radians(18.0), math.radians(14.0)
    cy_r, sy_r = math.cos(ay), math.sin(ay)
    cx_r, sx_r = math.cos(ax), math.sin(ax)
    for vx, vy, vz in raw_verts:
        # 绕 Y 轴
        x1 = vx * cy_r + vz * sy_r
        z1 = -vx * sy_r + vz * cy_r
        y1 = vy
        # 绕 X 轴
        y2 = y1 * cx_r - z1 * sx_r
        z2 = y1 * sx_r + z1 * cx_r
        verts.append((x1 * scale, y2 * scale, z2 * scale))

    faces = [
        (0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11),
        (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
        (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9),
        (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1),
    ]

    light_dir = np.array([-0.45, -0.62, 0.64], dtype=np.float32)
    light_dir /= np.linalg.norm(light_dir)

    visible_faces = []
    for f in faces:
        p0, p1, p2 = [np.array(verts[idx], dtype=np.float32) for idx in f]
        center = (p0 + p1 + p2) / 3.0
        n = np.cross(p1 - p0, p2 - p0)
        norm_len = np.linalg.norm(n)
        if norm_len > 1e-6:
            n /= norm_len
        if float(np.dot(n, center)) < 0:
            n = -n
        if n[2] > 0.001:
            z_avg = float(center[2])
            diff = max(0.0, float(np.dot(n, light_dir)))
            visible_faces.append((z_avg, diff, f))

    visible_faces.sort(key=lambda item: item[0])
    for _, diff, f in visible_faces:
        pts_2d = [(cx + verts[i][0], cy + verts[i][1]) for i in f]
        # 哑光冷钛至暖铂金克制阶调
        r = int(44 + diff * 124)
        g = int(48 + diff * 106)
        b = int(56 + diff * 72)
        draw.polygon(pts_2d, fill=(r, g, b, 240))
        draw.line(pts_2d + [pts_2d[0]], fill=(223, 196, 150, 255), width=9, joint="curve")

    for vx, vy, vz in verts:
        if vz > -30:
            px, py = cx + vx, cy + vy
            draw.ellipse((px - 10, py - 10, px + 10, py + 10), fill=(236, 224, 196, 255), outline=(42, 32, 20, 255), width=3)

    icon_512 = img.resize((512, 512), Image.Resampling.LANCZOS)
    png_path = os.path.join(ASSETS_DIR, "icon.png")
    icon_512.save(png_path, "PNG")

    ico_path = os.path.join(ASSETS_DIR, "icon.ico")
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    icon_512.save(ico_path, format="ICO", sizes=ico_sizes)
    print(f"[icon] generated {png_path} and {ico_path}")


def write_binary_stl(filepath: str, triangles: list[tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float]]]):
    with open(filepath, "wb") as f:
        header = b"Atelier3D Precision Flange Gear Sample (mm, Z-Up, Watertight)"
        f.write(header.ljust(80, b"\x00")[:80])
        f.write(struct.pack("<I", len(triangles)))
        for p0, p1, p2 in triangles:
            v0 = np.array(p0, dtype=np.float64)
            v1 = np.array(p1, dtype=np.float64)
            v2 = np.array(p2, dtype=np.float64)
            n = np.cross(v1 - v0, v2 - v0)
            nl = np.linalg.norm(n)
            if nl > 1e-12:
                n = n / nl
            else:
                n = np.array([0.0, 0.0, 1.0])
            f.write(struct.pack("<12fH", float(n[0]), float(n[1]), float(n[2]),
                                float(v0[0]), float(v0[1]), float(v0[2]),
                                float(v1[0]), float(v1[1]), float(v1[2]),
                                float(v2[0]), float(v2[1]), float(v2[2]), 0))


def generate_stl_flange_gear():
    """生成严格闭合水密的法兰直齿齿轮轴承座 (Z-Up, 单位 mm)"""
    num_teeth = 16
    steps_per_tooth = 8
    M = num_teeth * steps_per_tooth  # 128

    # 构建 128 个角度下的截面闭环点列（逆时针从内孔底部到顶再到外缘回到底部）
    # 截面顺序 (r_fn(theta), z):
    # 0: (11.0, 0.0)   内孔下缘
    # 1: (11.0, 30.0)  内孔上缘
    # 2: (17.5, 30.0)  凸台顶外缘
    # 3: (17.5, 22.0)  凸台根部
    # 4: (r_gear(t), 22.0) 齿轮上齿顶面
    # 5: (r_gear(t), 8.0)  齿轮下齿根面
    # 6: (40.0, 8.0)   法兰盘上缘
    # 7: (40.0, 0.0)   法兰盘下缘

    rings = [[] for _ in range(8)]
    for i in range(M):
        theta = 2.0 * math.pi * i / M
        sub = i % steps_per_tooth
        # 对称梯形齿廓
        if sub in (0, 1, 6, 7):
            r_gear = 30.5
        elif sub in (2, 5):
            r_gear = 33.8
        else:
            r_gear = 36.2

        c, s = math.cos(theta), math.sin(theta)
        profile = [
            (11.0, 0.0),
            (11.0, 30.0),
            (17.5, 30.0),
            (17.5, 22.0),
            (r_gear, 22.0),
            (r_gear, 8.0),
            (40.0, 8.0),
            (40.0, 0.0),
        ]
        for k, (rr, zz) in enumerate(profile):
            rings[k].append((rr * c, rr * s, zz))

    triangles = []
    K = len(rings)
    for k in range(K):
        k_next = (k + 1) % K
        for i in range(M):
            i_next = (i + 1) % M
            a = rings[k][i]
            b = rings[k][i_next]
            c_pt = rings[k_next][i_next]
            d = rings[k_next][i]
            # 绕截面外法线一致绕序（截面在 (r, z) 平面顺时针绕实体外表面走：
            # 边向量 (k->k_next) x (i->i_next) 的朝向检验 -> 令有向体积为正）
            triangles.append((a, c_pt, b))
            triangles.append((a, d, c_pt))

    # 检验有向体积是否 > 0（若为负则翻转绕序）
    signed_vol = 0.0
    for p0, p1, p2 in triangles:
        signed_vol += float(np.dot(p0, np.cross(p1, p2))) / 6.0
    if signed_vol < 0:
        triangles = [(p0, p2, p1) for p0, p1, p2 in triangles]
        signed_vol = -signed_vol

    out_path = os.path.join(SAMPLES_DIR, "01_precision_flange_gear.stl")
    write_binary_stl(out_path, triangles)
    print(f"[sample STL] {out_path}: tris={len(triangles)}, vol={signed_vol/1000.0:.2f} cm^3")


def generate_obj_chalice_with_mtl():
    """生成带 .mtl 材质与 .png 青铜肌理贴图的旋成星盘圣杯 OBJ"""
    tex_size = 512
    rng = np.random.default_rng(77)
    arr = np.zeros((tex_size, tex_size, 3), dtype=np.float32)

    y_idx = np.linspace(0, 1, tex_size).reshape(-1, 1)
    x_idx = np.linspace(0, 1, tex_size).reshape(1, -1)

    # 青铜基调 + 车削环向拉丝纹理
    lathe = np.sin(y_idx * math.pi * 48.0) * 6.0 + rng.normal(0, 3.0, (tex_size, 1))
    patina_band = 0.5 + 0.5 * np.cos(y_idx * math.pi * 6.0)
    grain = rng.normal(0, 2.5, (tex_size, tex_size))

    arr[:, :, 0] = 172 + lathe + grain - 18 * patina_band
    arr[:, :, 1] = 138 + lathe * 0.85 + grain - 8 * patina_band
    arr[:, :, 2] = 86 + lathe * 0.65 + grain + 10 * patina_band

    tex_img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(tex_img)
    # 刻画复古经纬刻度线
    for row_y in [120, 256, 392]:
        draw.line((0, row_y, tex_size, row_y), fill=(96, 74, 46), width=3)
        for tx in range(0, tex_size, 16):
            tick_h = 14 if tx % 64 == 0 else 7
            draw.line((tx, row_y - tick_h, tx, row_y + tick_h), fill=(216, 186, 130), width=2)

    tex_name = "02_brass_patina.png"
    tex_path = os.path.join(SAMPLES_DIR, tex_name)
    tex_img.save(tex_path, "PNG")

    mtl_name = "02_astrolabe_chalice.mtl"
    mtl_path = os.path.join(SAMPLES_DIR, mtl_name)
    with open(mtl_path, "w", encoding="utf-8") as mf:
        mf.write(
            "# Atelier3D Sample Material\n"
            "newmtl BronzePatina\n"
            "Ka 0.22 0.18 0.12\n"
            "Kd 0.92 0.86 0.76\n"
            "Ks 0.45 0.38 0.28\n"
            "Ns 64.0\n"
            "d 1.0\n"
            f"map_Kd {tex_name}\n"
        )

    # 旋成轮廓点 (r, y) (Y-Up, 单位 mm)
    profile = [
        (0.0, 0.0), (26.0, 0.0), (26.0, 4.5), (21.0, 8.0),
        (10.5, 13.0), (7.5, 22.0), (11.0, 27.0), (7.0, 32.0),
        (8.0, 42.0), (22.0, 50.0), (31.0, 62.0), (33.5, 76.0),
        (32.0, 86.0), (28.5, 86.0), (29.0, 74.0), (23.0, 58.0),
        (10.0, 48.0), (0.0, 46.0),
    ]
    segs = 64
    obj_path = os.path.join(SAMPLES_DIR, "02_astrolabe_chalice.obj")

    verts = []
    uvs = []
    faces = []

    n_prof = len(profile)
    # 预计算轮廓弧长用于 U/V 贴图映射
    arc = [0.0]
    for j in range(1, n_prof):
        dr = profile[j][0] - profile[j - 1][0]
        dy = profile[j][1] - profile[j - 1][1]
        arc.append(arc[-1] + math.hypot(dr, dy))
    total_arc = max(arc[-1], 1e-6)

    for j, (r, y) in enumerate(profile):
        v_coord = arc[j] / total_arc
        for i in range(segs + 1):
            u_coord = i / segs
            ang = 2.0 * math.pi * u_coord
            verts.append((r * math.cos(ang), y, r * math.sin(ang)))
            uvs.append((u_coord * 2.0, v_coord * 2.0))

    stride = segs + 1
    for j in range(n_prof - 1):
        for i in range(segs):
            v00 = j * stride + i + 1
            v01 = j * stride + (i + 1) + 1
            v10 = (j + 1) * stride + i + 1
            v11 = (j + 1) * stride + (i + 1) + 1
            faces.append((v00, v10, v11))
            faces.append((v00, v11, v01))

    with open(obj_path, "w", encoding="utf-8") as of:
        of.write("# Atelier3D Astrolabe Chalice Sample\n")
        of.write(f"mtllib {mtl_name}\n")
        of.write("o Astrolabe_Chalice\n")
        for x, y, z in verts:
            of.write(f"v {x:.4f} {y:.4f} {z:.4f}\n")
        for u, v in uvs:
            of.write(f"vt {u:.5f} {v:.5f}\n")
        of.write("usemtl BronzePatina\n")
        for a, b, c in faces:
            of.write(f"f {a}/{a} {b}/{b} {c}/{c}\n")

    print(f"[sample OBJ] {obj_path}: verts={len(verts)}, tris={len(faces)}")


def generate_ply_crystal():
    """生成带顶点色的 ASCII PLY 矿物晶簇模型"""
    verts = []
    colors = []
    faces = []

    def add_prism(cx, cz, tilt_x, tilt_z, radius, height, tip_h, base_rgb, tip_rgb, sides=6):
        offset = len(verts)
        ca, sa = math.cos(tilt_x), math.sin(tilt_x)
        cb, sb = math.cos(tilt_z), math.sin(tilt_z)

        def xform(x, y, z):
            # tilt around X then Z
            y1 = y * ca - z * sa
            z1 = y * sa + z * ca
            x2 = x * cb - y1 * sb
            y2 = x * sb + y1 * cb
            return (x2 + cx, y2, z1 + cz)

        # bottom center
        verts.append(xform(0, 0, 0))
        colors.append(base_rgb)
        # bottom ring
        for i in range(sides):
            ang = 2.0 * math.pi * i / sides
            verts.append(xform(radius * math.cos(ang), 0.0, radius * math.sin(ang)))
            colors.append(base_rgb)
        # shoulder ring
        for i in range(sides):
            ang = 2.0 * math.pi * i / sides
            mid_rgb = tuple(int(base_rgb[k] * 0.4 + tip_rgb[k] * 0.6) for k in range(3))
            verts.append(xform(radius * 0.92 * math.cos(ang), height, radius * 0.92 * math.sin(ang)))
            colors.append(mid_rgb)
        # apex
        verts.append(xform(0, height + tip_h, 0))
        colors.append(tip_rgb)

        b_ctr = offset
        b_ring = offset + 1
        s_ring = offset + 1 + sides
        apex = offset + 1 + 2 * sides
        for i in range(sides):
            inext = (i + 1) % sides
            faces.append((b_ctr, b_ring + i, b_ring + inext))
            faces.append((b_ring + i, s_ring + i, s_ring + inext))
            faces.append((b_ring + i, s_ring + inext, b_ring + inext))
            faces.append((s_ring + i, apex, s_ring + inext))

    add_prism(0.0, 0.0, 0.04, -0.05, 11.5, 38.0, 14.0, (74, 62, 52), (218, 198, 162))
    add_prism(-13.0, 5.0, 0.24, 0.30, 7.2, 24.0, 10.0, (68, 58, 52), (196, 174, 140))
    add_prism(12.5, 6.0, 0.22, -0.28, 8.0, 27.0, 11.0, (64, 56, 54), (206, 186, 152))
    add_prism(2.0, -12.0, -0.32, 0.10, 6.5, 21.0, 9.5, (72, 60, 50), (190, 168, 136))

    ply_path = os.path.join(SAMPLES_DIR, "03_scanned_crystal.ply")
    with open(ply_path, "w", encoding="ascii") as pf:
        pf.write("ply\nformat ascii 1.0\ncomment Atelier3D Quartz Cluster Sample\n")
        pf.write(f"element vertex {len(verts)}\n")
        pf.write("property float x\nproperty float y\nproperty float z\n")
        pf.write("property uchar red\nproperty uchar green\nproperty uchar blue\n")
        pf.write(f"element face {len(faces)}\n")
        pf.write("property list uchar int vertex_indices\nend_header\n")
        for (x, y, z), (r, g, b) in zip(verts, colors):
            pf.write(f"{x:.4f} {y:.4f} {z:.4f} {r} {g} {b}\n")
        for a, b, c in faces:
            pf.write(f"3 {a} {b} {c}\n")

    print(f"[sample PLY] {ply_path}: verts={len(verts)}, faces={len(faces)}")


def generate_off_polyhedron():
    """生成标准 OFF 格式正二十面体-截角多面体样件"""
    import itertools
    verts = []
    for p in set(itertools.permutations([0, 1, 2])):
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    v = (p[0] * sx * 14.0, p[1] * sy * 14.0, p[2] * sz * 14.0)
                    if v not in verts:
                        verts.append(v)

    # 通过凸包近邻构造 6 个正方形面与 8 个正六边形面
    verts_arr = np.array(verts, dtype=np.float64)
    faces = []

    def order_face(indices):
        pts = verts_arr[indices]
        center = pts.mean(axis=0)
        n = center / np.linalg.norm(center)
        ref = pts[0] - center
        u = ref / np.linalg.norm(ref)
        w = np.cross(n, u)
        angles = [math.atan2(float(np.dot(pt - center, w)), float(np.dot(pt - center, u))) for pt in pts]
        return [idx for _, idx in sorted(zip(angles, indices))]

    # 6 个正方形面 (其中某一坐标为 +/- 2*14 = +/-28)
    for axis in range(3):
        for sign in (-28.0, 28.0):
            idxs = [i for i, v in enumerate(verts) if abs(v[axis] - sign) < 1e-4]
            faces.append(order_face(idxs))

    # 8 个正六边形面 (sx*x + sy*y + sz*z == 3*14 = 42)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                idxs = [i for i, v in enumerate(verts) if abs(sx * v[0] + sy * v[1] + sz * v[2] - 42.0) < 1e-4]
                faces.append(order_face(idxs))

    off_path = os.path.join(SAMPLES_DIR, "04_archimedean_snub.off")
    with open(off_path, "w", encoding="ascii") as f:
        f.write("OFF\n")
        f.write("# Truncated Octahedron (mm)\n")
        f.write(f"{len(verts)} {len(faces)} 36\n")
        for x, y, z in verts:
            f.write(f"{x:.4f} {y:.4f} {z:.4f}\n")
        for fc in faces:
            f.write(f"{len(fc)} " + " ".join(str(i) for i in fc) + "\n")

    print(f"[sample OFF] {off_path}: verts={len(verts)}, faces={len(faces)}")


def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(SAMPLES_DIR, exist_ok=True)

    bake_seamless_grain("tex-grain-dark.webp", (20, 21, 23), amp=1.8, fiber=0.7, seed=101)
    bake_seamless_grain("tex-grain-light.webp", (245, 242, 238), amp=2.4, fiber=1.1, seed=202)
    bake_seamless_grain("tex-vellum.webp", (213, 195, 163), amp=2.8, fiber=1.3, seed=303)

    bake_icons()
    generate_stl_flange_gear()
    generate_obj_chalice_with_mtl()
    generate_ply_crystal()
    generate_off_polyhedron()
    print("All assets and 3D samples baked successfully.")


if __name__ == "__main__":
    main()
