"""Sculpted Endfield-style humanoid body, 千岁樱女高 sailor uniform, teacher outfits, and Dustie robot."""

import math
import bmesh
import bpy
from mathutils import Matrix, Vector

from .character_specs import CharacterSpec
from .proportions import BodyLandmarks
from . import materials


def _ensure_mat_slot(mat_list: list[bpy.types.Material], mat: bpy.types.Material) -> int:
    for i, m in enumerate(mat_list):
        if m == mat:
            return i
    mat_list.append(mat)
    return len(mat_list) - 1


def _add_loft(
    bm: bmesh.types.BMesh,
    rings: list[list[Vector]],
    mat_idx: int,
    cap_start: bool = False,
    cap_end: bool = False,
    smooth: bool = True,
    uv_layer=None,
) -> list[bmesh.types.BMFace]:
    """Create a clean quad-strip loft connecting closed point rings."""
    bm_rings: list[list[bmesh.types.BMVert]] = []
    for ring in rings:
        bm_rings.append([bm.verts.new(p) for p in ring])

    faces: list[bmesh.types.BMFace] = []
    n_rings = len(bm_rings)
    n_seg = len(bm_rings[0])

    for r in range(n_rings - 1):
        r0 = bm_rings[r]
        r1 = bm_rings[r + 1]
        v0_uv = r / max(1, n_rings - 1)
        v1_uv = (r + 1) / max(1, n_rings - 1)
        for i in range(n_seg):
            j = (i + 1) % n_seg
            try:
                f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
                f.material_index = mat_idx
                f.smooth = smooth
                faces.append(f)
                if uv_layer is not None:
                    u0 = i / n_seg
                    u1 = (i + 1) / n_seg
                    f.loops[0][uv_layer].uv = (u0, v0_uv)
                    f.loops[1][uv_layer].uv = (u1, v0_uv)
                    f.loops[2][uv_layer].uv = (u1, v1_uv)
                    f.loops[3][uv_layer].uv = (u0, v1_uv)
            except ValueError:
                pass

    if cap_start and len(bm_rings[0]) >= 3:
        center = sum((v.co for v in bm_rings[0]), Vector()) / len(bm_rings[0])
        cv = bm.verts.new(center)
        r0 = bm_rings[0]
        for i in range(n_seg):
            j = (i + 1) % n_seg
            try:
                f = bm.faces.new((cv, r0[j], r0[i]))
                f.material_index = mat_idx
                f.smooth = smooth
                faces.append(f)
            except ValueError:
                pass

    if cap_end and len(bm_rings[-1]) >= 3:
        center = sum((v.co for v in bm_rings[-1]), Vector()) / len(bm_rings[-1])
        cv = bm.verts.new(center)
        r1 = bm_rings[-1]
        for i in range(n_seg):
            j = (i + 1) % n_seg
            try:
                f = bm.faces.new((cv, r1[i], r1[j]))
                f.material_index = mat_idx
                f.smooth = smooth
                faces.append(f)
            except ValueError:
                pass
    return faces


def _add_tube_along_points(
    bm: bmesh.types.BMesh,
    pts: list[Vector],
    radii: list[tuple[float, float]],
    mat_idx: int,
    n_seg: int = 14,
    cap_start: bool = False,
    cap_end: bool = False,
    smooth: bool = True,
    ref_up: Vector = Vector((0.0, 0.0, 1.0)),
    uv_layer=None,
) -> list[bmesh.types.BMFace]:
    """Loft an elliptical cross-section smoothly along a 3D polyline."""
    rings: list[list[Vector]] = []
    n_pts = len(pts)
    for k, p in enumerate(pts):
        if k == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif k == n_pts - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[k + 1] - pts[k - 1]).normalized()

        # Construct orthonormal frame (u_ax, v_ax) perpendicular to tangent
        up = ref_up
        if abs(tangent.dot(up)) > 0.94:
            up = Vector((0.0, -1.0, 0.0))
        u_ax = tangent.cross(up).normalized()
        v_ax = u_ax.cross(tangent).normalized()

        rx, ry = radii[k]
        ring: list[Vector] = []
        for i in range(n_seg):
            th = 2.0 * math.pi * i / n_seg
            pt = p + u_ax * (rx * math.cos(th)) + v_ax * (ry * math.sin(th))
            ring.append(pt)
        rings.append(ring)
    return _add_loft(bm, rings, mat_idx, cap_start=cap_start, cap_end=cap_end, smooth=smooth, uv_layer=uv_layer)


def _add_ribbon_strip(
    bm: bmesh.types.BMesh,
    center_pts: list[Vector],
    widths: list[float],
    thickness: float,
    normals: list[Vector],
    mat_idx: int,
    smooth: bool = True,
) -> None:
    """Create a 3D thickened cloth ribbon (for sailor collar stripes, scarf tails, ties, lapels)."""
    rings: list[list[Vector]] = []
    n = len(center_pts)
    for k in range(n):
        p = center_pts[k]
        if k == 0:
            t = (center_pts[1] - center_pts[0]).normalized()
        elif k == n - 1:
            t = (center_pts[-1] - center_pts[-2]).normalized()
        else:
            t = (center_pts[k + 1] - center_pts[k - 1]).normalized()
        nrm = normals[k].normalized()
        side = t.cross(nrm)
        if side.length < 1e-5:
            side = Vector((1.0, 0.0, 0.0))
        else:
            side.normalize()
        nrm = side.cross(t).normalized()
        hw = widths[k] * 0.5
        ht = thickness * 0.5
        ring = [
            p - side * hw + nrm * ht,
            p + side * hw + nrm * ht,
            p + side * hw - nrm * ht,
            p - side * hw - nrm * ht,
        ]
        rings.append(ring)
    _add_loft(bm, rings, mat_idx, cap_start=True, cap_end=True, smooth=smooth)


def _torso_ring(
    z: float,
    rx: float,
    ry: float,
    y_shift: float = 0.0,
    bust_z: float = 0.0,
    bust_depth: float = 0.0,
    bust_radius: float = 0.05,
    bust_sep_x: float = 0.055,
    n_seg: int = 28,
    back_flatten: float = 0.0,
) -> list[Vector]:
    """Generate a smooth anatomical torso cross-section ring with natural subtle bust contour."""
    ring: list[Vector] = []
    dz = z - bust_z
    for i in range(n_seg):
        th = 2.0 * math.pi * i / n_seg
        cx = math.cos(th)
        sy = math.sin(th)
        x = rx * cx
        y = y_shift + ry * sy

        # Subtle spine indentation on back (sy > 0)
        if sy > 0.35 and back_flatten > 0.0:
            y -= back_flatten * ((sy - 0.35) / 0.65) ** 2

        # Natural feminine bust contour on front (sy < 0, since -Y is front)
        if sy < -0.15 and bust_depth > 0.002:
            # Smooth Gaussian dome centered on left & right bust mounds
            d_l = ((x - bust_sep_x) / (bust_radius * 1.15)) ** 2 + (dz / (bust_radius * 1.05)) ** 2
            d_r = ((x + bust_sep_x) / (bust_radius * 1.15)) ** 2 + (dz / (bust_radius * 1.05)) ** 2
            mound = math.exp(-d_l * 1.35) + math.exp(-d_r * 1.35)
            # Soft bridging fabric drape across sternum (sailor blouse drapes softly over bust)
            bridge = 0.32 * math.exp(-((x / (bust_sep_x * 1.25)) ** 2 + (dz / (bust_radius * 1.15)) ** 2))
            front_w = min(1.0, (-sy - 0.15) / 0.55)
            y -= bust_depth * front_w * min(1.05, mound + bridge)

        ring.append(Vector((x, y, z)))
    return ring


def _build_hand(
    bm: bmesh.types.BMesh,
    wrist: Vector,
    hand_tip: Vector,
    side_sign: float,
    scale_h: float,
    mat_skin: int,
) -> None:
    """Build a clean stylized 5-finger anime hand (palm + thumb + 4 tapered fingers)."""
    axis = (hand_tip - wrist).normalized()
    # Palm faces slightly inward/downward
    palm_in = Vector((-side_sign * 0.72, -0.45, -0.52)).normalized()
    palm_width_dir = axis.cross(palm_in).normalized()
    palm_norm = palm_width_dir.cross(axis).normalized()

    hand_len = (hand_tip - wrist).length
    palm_len = hand_len * 0.48
    palm_w = 0.021 * scale_h
    palm_t = 0.0085 * scale_h

    p0 = wrist
    p1 = wrist + axis * (palm_len * 0.45)
    p2 = wrist + axis * palm_len
    p3 = wrist + axis * (palm_len * 1.06)

    palm_pts = [p0, p1, p2, p3]
    palm_rad = [
        (palm_w * 0.68, palm_t * 0.95),
        (palm_w * 0.96, palm_t * 1.05),
        (palm_w * 1.02, palm_t * 0.92),
        (palm_w * 0.85, palm_t * 0.65),
    ]
    _add_tube_along_points(bm, palm_pts, palm_rad, mat_skin, n_seg=10, cap_start=True, cap_end=True, ref_up=palm_norm)

    # 4 slender delicate anime fingers (index, middle, ring, pinky)
    finger_specs = [
        (-0.68, 0.48, 0.0038),
        (-0.22, 0.54, 0.0040),
        (0.24, 0.50, 0.0037),
        (0.68, 0.41, 0.0033),
    ]
    for lat_frac, flen_frac, frad in finger_specs:
        base = p2 + palm_width_dir * (lat_frac * palm_w * 0.82)
        f_len = hand_len * flen_frac
        mid = base + axis * (f_len * 0.55) + palm_norm * (0.003 * scale_h)
        tip = mid + (axis * 0.88 + palm_norm * 0.36).normalized() * (f_len * 0.48)
        r0 = frad * scale_h
        _add_tube_along_points(
            bm,
            [base, mid, tip],
            [(r0, r0 * 0.92), (r0 * 0.86, r0 * 0.82), (r0 * 0.52, r0 * 0.52)],
            mat_skin,
            n_seg=6,
            cap_start=True,
            cap_end=True,
            ref_up=palm_norm,
        )

    # Delicate thumb emerging on forward/inner edge of palm
    th_base = p1 - palm_width_dir * (palm_w * 0.78) + palm_norm * (0.003 * scale_h)
    th_dir = (axis * 0.62 - palm_width_dir * 0.64 + palm_norm * 0.32).normalized()
    th_len = hand_len * 0.38
    th_mid = th_base + th_dir * (th_len * 0.52)
    th_tip = th_mid + (axis * 0.80 - palm_width_dir * 0.35 + palm_norm * 0.40).normalized() * (th_len * 0.50)
    tr = 0.0048 * scale_h
    _add_tube_along_points(
        bm,
        [th_base, th_mid, th_tip],
        [(tr, tr * 0.9), (tr * 0.85, tr * 0.80), (tr * 0.58, tr * 0.55)],
        mat_skin,
        n_seg=6,
        cap_start=True,
        cap_end=True,
        ref_up=palm_norm,
    )


def _build_shoe(
    bm: bmesh.types.BMesh,
    x_center: float,
    lm: BodyLandmarks,
    footwear: str,
    mats: dict[str, bpy.types.Material],
    mat_list: list[bpy.types.Material],
) -> None:
    """Build clean sculpted penny loafers, white sneakers, heels, or boots resting strictly at Z = 0.0."""
    s = lm.height / 1.62
    fw = lm.foot_w * 0.56
    fl = lm.foot_len
    y_heel = 0.044 * s
    y_toe = y_heel - fl

    if footwear == "white_sneakers":
        mat_upper = _ensure_mat_slot(mat_list, mats["sneakers_white"])
        mat_sole = _ensure_mat_slot(mat_list, mats["sneakers_sole"])
    elif footwear in ("heels", "boots"):
        mat_upper = _ensure_mat_slot(mat_list, mats["loafers_black"])
        mat_sole = mat_upper
    else:
        mat_upper = _ensure_mat_slot(mat_list, mats["loafers_black"])
        mat_sole = mat_upper

    # Sole plate sitting cleanly on Z = 0.0
    sole_h = 0.015 * s if footwear != "white_sneakers" else 0.020 * s
    sole_stations = [
        (y_heel, fw * 0.72),
        (y_heel - fl * 0.25, fw * 0.80),
        (y_heel - fl * 0.58, fw * 0.98),
        (y_heel - fl * 0.84, fw * 0.88),
        (y_toe, fw * 0.42),
    ]

    def _shoe_ring(z_bot: float, z_top: float, y_pos: float, half_w: float) -> list[Vector]:
        return [
            Vector((x_center - half_w, y_pos, z_bot)),
            Vector((x_center + half_w, y_pos, z_bot)),
            Vector((x_center + half_w * 0.94, y_pos, z_top)),
            Vector((x_center - half_w * 0.94, y_pos, z_top)),
        ]

    # Build sole loft along Y
    sole_rings = []
    for y_pos, hw in sole_stations:
        sole_rings.append([
            Vector((x_center - hw * 0.92, y_pos, 0.0)),
            Vector((x_center + hw * 0.92, y_pos, 0.0)),
            Vector((x_center + hw, y_pos, sole_h * 0.55)),
            Vector((x_center + hw * 0.96, y_pos, sole_h)),
            Vector((x_center - hw * 0.96, y_pos, sole_h)),
            Vector((x_center - hw, y_pos, sole_h * 0.55)),
        ])
    _add_loft(bm, sole_rings, mat_sole, cap_start=True, cap_end=True, smooth=True)

    # Distinct loafer / boot heel block
    if footwear != "white_sneakers":
        heel_h = (0.022 if footwear != "heels" else 0.042) * s
        heel_rings = [
            _shoe_ring(0.0, heel_h, y_heel + 0.002 * s, fw * 0.72),
            _shoe_ring(0.0, heel_h, y_heel - fl * 0.24, fw * 0.76),
        ]
        _add_loft(bm, heel_rings, mat_sole, cap_start=True, cap_end=True, smooth=False)

    # Sculpted shoe upper
    upper_top_h = (0.056 if footwear != "boots" else 0.135) * s
    upper_stations = [
        (y_heel + 0.002 * s, fw * 0.74, upper_top_h * 0.95),
        (y_heel - fl * 0.22, fw * 0.84, upper_top_h * 0.88),
        (y_heel - fl * 0.45, fw * 0.94, 0.054 * s),
        (y_heel - fl * 0.72, fw * 0.96, 0.044 * s),
        (y_heel - fl * 0.90, fw * 0.78, 0.032 * s),
        (y_toe - 0.003 * s, fw * 0.36, 0.022 * s),
    ]
    upper_rings = []
    for y_pos, hw, z_top in upper_stations:
        z_mid = sole_h + (z_top - sole_h) * 0.58
        upper_rings.append([
            Vector((x_center - hw * 0.95, y_pos, sole_h * 0.85)),
            Vector((x_center + hw * 0.95, y_pos, sole_h * 0.85)),
            Vector((x_center + hw * 0.92, y_pos, z_mid)),
            Vector((x_center + hw * 0.52, y_pos, z_top)),
            Vector((x_center - hw * 0.52, y_pos, z_top)),
            Vector((x_center - hw * 0.92, y_pos, z_mid)),
        ])
    _add_loft(bm, upper_rings, mat_upper, cap_start=True, cap_end=True, smooth=True)

    # Penny-loafer instep strap accent
    if footwear == "loafers":
        strap_y = y_heel - fl * 0.48
        strap_pts = [
            Vector((x_center - fw * 0.90, strap_y, sole_h + 0.015 * s)),
            Vector((x_center - fw * 0.55, strap_y, 0.056 * s)),
            Vector((x_center, strap_y, 0.060 * s)),
            Vector((x_center + fw * 0.55, strap_y, 0.056 * s)),
            Vector((x_center + fw * 0.90, strap_y, sole_h + 0.015 * s)),
        ]
        _add_ribbon_strip(
            bm,
            strap_pts,
            [0.018 * s] * 5,
            0.004 * s,
            [Vector((-1, 0, 0.5)), Vector((-0.4, 0, 1)), Vector((0, 0, 1)), Vector((0.4, 0, 1)), Vector((1, 0, 0.5))],
            mat_upper,
            smooth=True,
        )


def _build_pleated_skirt(
    bm: bmesh.types.BMesh,
    lm: BodyLandmarks,
    skirt_length: str,
    mat_skirt: int,
    mat_lining: int,
    n_pleats: int = 24,
    uv_layer=None,
) -> None:
    """Build a sleek, tailored 24-pleat Japanese school skirt calibrated to SCSP proportions."""
    H = lm.height
    s = H / 1.60
    z_top = lm.waist_z - 0.008 * s
    # Calibrated to SCSP knee = 0.322 H (midi sits gracefully just below knee ~0.275 H!)
    z_hem_map = {
        "short": lm.knee_z + 0.078 * s,
        "knee":  lm.knee_z + 0.012 * s,
        "midi":  lm.knee_z - 0.045 * s,
        "long":  lm.calf_z - 0.040 * s,
    }
    z_hem = z_hem_map.get(skirt_length, lm.knee_z - 0.045 * s)
    skirt_h = z_top - z_hem

    n_v = 8
    n_seg = n_pleats * 2
    rings: list[list[Vector]] = []

    for kv in range(n_v):
        t = kv / (n_v - 1)
        z = z_top - t * skirt_h

        # Crisp straight-A-line pleated skirt with clean hip clearance (zero thigh poke-through!)
        waist_tuck = 0.92 if kv == 0 else (0.98 if kv == 1 else 1.0)
        hip_ease = 0.014 * H * math.sin(min(1.0, t * 2.5) * math.pi * 0.5) * (1.0 - t * 0.5)
        rx_top = lm.waist_rx * 1.22
        ry_top = lm.waist_ry * 1.28
        rx_hem = lm.hip_rx * 1.50
        ry_hem = lm.hip_ry * 1.78
        rx_base = (rx_top * (1.0 - t) + rx_hem * t + hip_ease) * waist_tuck
        ry_base = (ry_top * (1.0 - t) + ry_hem * t + hip_ease) * waist_tuck

        t_pleat = max(0.0, (t - 0.12) / 0.88)
        pleat_amp = (0.0085 * (t_pleat ** 0.90)) * s
        ring: list[Vector] = []
        for i in range(n_seg):
            th = 2.0 * math.pi * i / n_seg
            is_ridge = (i % 2 == 0)
            th_adj = th + (0.015 if is_ridge else -0.015)
            dr = pleat_amp if is_ridge else -pleat_amp * 0.65
            x = (rx_base + dr) * math.cos(th_adj)
            y = 0.004 * H + (ry_base + dr) * math.sin(th_adj)
            ring.append(Vector((x, y, z)))
        rings.append(ring)

    _add_loft(bm, rings, mat_skirt, cap_start=True, cap_end=False, smooth=True, uv_layer=uv_layer)

    hem_outer = rings[-1]
    hem_inner = [Vector((p.x * 0.94, p.y * 0.94, p.z + 0.005 * s)) for p in hem_outer]
    mid_inner = [Vector((p.x * 0.62, p.y * 0.62, lm.crotch_z + 0.01 * s)) for p in hem_outer]
    _add_loft(bm, [hem_outer, hem_inner, mid_inner], mat_lining, cap_start=False, cap_end=True, smooth=True)


def _build_sailor_collar_and_tie(
    bm: bmesh.types.BMesh,
    lm: BodyLandmarks,
    tie_style: str,
    mat_navy: int,
    mat_white: int,
    mat_emblem: int,
) -> None:
    """Build the signature 千岁樱女高 sailor collar, double white trim stripes, chest pocket, and scarf/tie."""
    s = lm.height / 1.62
    sh_z = lm.shoulder_z
    sh_w = lm.shoulder_half_w * 1.03
    ch_y_f = -lm.chest_ry * 1.08 - lm.bust_depth * 0.30
    ch_y_b = lm.chest_ry * 1.06

    # 1) Back rectangular sailor flap draping down the upper back (sloped cleanly at shoulders!)
    flap_top_z = sh_z + 0.003 * s
    flap_bot_z = lm.bust_z - 0.025 * s
    flap_w_top = sh_w * 0.82
    flap_w_bot = sh_w * 0.80
    flap_y_top = lm.chest_ry * 0.90
    flap_y_bot = lm.chest_ry * 1.06
    flap_thick = 0.006 * s

    flap_rows = 4
    flap_cols = 7
    grid_front: list[list[bmesh.types.BMVert]] = []
    grid_back: list[list[bmesh.types.BMVert]] = []
    for r in range(flap_rows):
        tv = r / (flap_rows - 1)
        w = flap_w_top * (1 - tv) + flap_w_bot * tv
        y_base = flap_y_top * (1 - tv) + flap_y_bot * tv
        row_f = []
        row_b = []
        for c in range(flap_cols):
            tu = (c / (flap_cols - 1)) * 2.0 - 1.0  # -1..1
            x = tu * w
            # Gently dip top-center nape and slope outer corners to match natural shoulder contour
            z_row_top = flap_top_z - 0.010 * s * (tu ** 2)
            z = z_row_top * (1 - tv) + flap_bot_z * tv
            curve_y = y_base - 0.018 * s * (tu ** 2)
            row_f.append(bm.verts.new(Vector((x, curve_y, z))))
            row_b.append(bm.verts.new(Vector((x, curve_y + flap_thick, z))))
        grid_front.append(row_f)
        grid_back.append(row_b)

    for r in range(flap_rows - 1):
        for c in range(flap_cols - 1):
            for fverts in (
                (grid_back[r][c], grid_back[r][c + 1], grid_back[r + 1][c + 1], grid_back[r + 1][c]),
                (grid_front[r][c], grid_front[r + 1][c], grid_front[r + 1][c + 1], grid_front[r][c + 1]),
            ):
                try:
                    f = bm.faces.new(fverts)
                    f.material_index = mat_navy
                    f.smooth = True
                except ValueError:
                    pass
    # Stitch outer rim of back flap
    for c in range(flap_cols - 1):
        for r_idx, flip in ((0, False), (flap_rows - 1, True)):
            vs = (grid_front[r_idx][c], grid_front[r_idx][c + 1], grid_back[r_idx][c + 1], grid_back[r_idx][c])
            if flip:
                vs = vs[::-1]
            try:
                f = bm.faces.new(vs)
                f.material_index = mat_navy
            except ValueError:
                pass
    for r in range(flap_rows - 1):
        for c_idx, flip in ((0, True), (flap_cols - 1, False)):
            vs = (grid_front[r][c_idx], grid_front[r + 1][c_idx], grid_back[r + 1][c_idx], grid_back[r][c_idx])
            if flip:
                vs = vs[::-1]
            try:
                f = bm.faces.new(vs)
                f.material_index = mat_navy
            except ValueError:
                pass

    # Crisp double white stripes around the back flap border (bottom & left/right edges)
    for offset_idx, inset in enumerate((0.010 * s, 0.020 * s)):
        z_s = flap_bot_z + inset
        w_s = flap_w_bot - inset
        pts_bot = [
            Vector(((-1.0 + 2.0 * k / 6) * w_s, flap_y_bot + flap_thick + 0.002 * s - 0.018 * s * ((-1.0 + 2.0 * k / 6) ** 2), z_s))
            for k in range(7)
        ]
        _add_ribbon_strip(bm, pts_bot, [0.0045 * s] * 7, 0.0025 * s, [Vector((0, 1, 0))] * 7, mat_white, smooth=False)
        for sx in (-1.0, 1.0):
            pts_side = [
                Vector((
                    sx * ((flap_w_top * (1 - tv) + flap_w_bot * tv) - inset),
                    (flap_y_top * (1 - tv) + flap_y_bot * tv) + flap_thick + 0.002 * s - 0.018 * s,
                    flap_top_z * (1 - tv) + z_s * tv,
                ))
                for tv in (0.0, 0.33, 0.66, 1.0)
            ]
            _add_ribbon_strip(bm, pts_side, [0.0045 * s] * 4, 0.0025 * s, [Vector((0, 1, 0))] * 4, mat_white, smooth=False)

    # 2) Front V-shaped sailor lapels draping smoothly over sloped shoulders down to chest center knot
    knot_pt = Vector((0.0, ch_y_f - 0.011 * s, lm.bust_z + 0.012 * s))
    for sx in (-1.0, 1.0):
        lapel_pts = [
            Vector((sx * flap_w_top * 0.62, flap_y_top * 0.42, sh_z + 0.010 * s)),
            Vector((sx * sh_w * 0.68, -lm.chest_ry * 0.36, sh_z + 0.002 * s)),
            Vector((sx * lm.chest_rx * 0.56, ch_y_f - 0.007 * s, lm.chest_z + 0.014 * s)),
            Vector((sx * 0.012 * s, knot_pt.y, knot_pt.z)),
        ]
        lapel_widths = [0.044 * s, 0.048 * s, 0.042 * s, 0.022 * s]
        lapel_norms = [
            Vector((sx * 0.25, -0.25, 0.92)),
            Vector((sx * 0.35, -0.70, 0.62)),
            Vector((sx * 0.25, -0.94, 0.22)),
            Vector((0.0, -0.98, 0.15)),
        ]
        _add_ribbon_strip(bm, lapel_pts, lapel_widths, 0.006 * s, lapel_norms, mat_navy, smooth=True)

        # Crisp double white stripes running along the front sailor lapel outer edge
        for st_idx, shift_out in enumerate((0.013 * s, 0.005 * s)):
            stripe_pts = []
            for k, p in enumerate(lapel_pts):
                out_dir = Vector((sx * 0.75, -0.45, 0.25)).normalized()
                stripe_pts.append(p + out_dir * shift_out + lapel_norms[k].normalized() * (0.0040 * s))
            _add_ribbon_strip(bm, stripe_pts, [0.0035 * s] * 4, 0.0020 * s, lapel_norms, mat_white, smooth=False)

    # 3) Inner V-neck dickey panel + small white stripe + school fleur-de-lis emblem (item-01 detail)
    dickey_pts = [
        Vector((0.0, -lm.neck_r * 1.02 - 0.004 * s, lm.neck_base_z - 0.012 * s)),
        Vector((0.0, ch_y_f + 0.004 * s, lm.chest_z + 0.015 * s)),
        Vector((0.0, knot_pt.y + 0.007 * s, knot_pt.z + 0.008 * s)),
    ]
    _add_ribbon_strip(bm, dickey_pts, [0.072 * s, 0.062 * s, 0.032 * s], 0.004 * s, [Vector((0, -1, 0.15))] * 3, mat_navy)
    # Horizontal white dickey top stripe
    st_top = [
        Vector((-0.032 * s, dickey_pts[0].y - 0.003 * s, dickey_pts[0].z - 0.008 * s)),
        Vector((0.0, dickey_pts[0].y - 0.005 * s, dickey_pts[0].z - 0.008 * s)),
        Vector((0.032 * s, dickey_pts[0].y - 0.003 * s, dickey_pts[0].z - 0.008 * s)),
    ]
    _add_ribbon_strip(bm, st_top, [0.004 * s] * 3, 0.002 * s, [Vector((0, -1, 0))] * 3, mat_white, smooth=False)
    # Small diamond school emblem on dickey
    emb_c = Vector((0.0, dickey_pts[1].y - 0.004 * s, lm.chest_z + 0.025 * s))
    _add_ribbon_strip(
        bm,
        [emb_c + Vector((0, 0, 0.008 * s)), emb_c, emb_c - Vector((0, 0, 0.008 * s))],
        [0.002 * s, 0.011 * s, 0.002 * s],
        0.0025 * s,
        [Vector((0, -1, 0))] * 3,
        mat_emblem,
        smooth=False,
    )

    # 4) Left Chest Pocket (+X) with double white trim stripe
    pk_x = lm.chest_rx * 0.50
    pk_y = ch_y_f - 0.006 * s
    pk_z_top = lm.bust_z + 0.022 * s
    pk_z_bot = lm.bust_z - 0.038 * s
    pk_pts = [
        Vector((pk_x, pk_y, pk_z_top)),
        Vector((pk_x, pk_y - lm.bust_depth * 0.25, (pk_z_top + pk_z_bot) * 0.5)),
        Vector((pk_x, pk_y - lm.bust_depth * 0.15, pk_z_bot)),
    ]
    _add_ribbon_strip(bm, pk_pts, [0.056 * s, 0.054 * s, 0.044 * s], 0.004 * s, [Vector((0.25, -0.96, 0))] * 3, mat_navy)
    for dy_s in (0.004 * s, 0.011 * s):
        ps_pts = [
            Vector((pk_x - 0.027 * s, pk_y - 0.003 * s, pk_z_top - dy_s)),
            Vector((pk_x + 0.027 * s, pk_y - 0.003 * s, pk_z_top - dy_s)),
        ]
        _add_ribbon_strip(bm, ps_pts, [0.0038 * s, 0.0038 * s], 0.002 * s, [Vector((0.25, -0.96, 0))] * 2, mat_white, smooth=False)

    # 5) Neckerchief / Sailor Tie
    # Keeper loop at chest V-apex
    keeper_pts = [
        knot_pt + Vector((0, -0.006 * s, 0.011 * s)),
        knot_pt + Vector((0, -0.008 * s, -0.009 * s)),
    ]
    _add_ribbon_strip(bm, keeper_pts, [0.024 * s, 0.022 * s], 0.013 * s, [Vector((0, -1, 0))] * 2, mat_navy)

    if tie_style == "navy_tie":
        # Classic item-01 navy sailor tie with double white chevron stripes
        tie_pts = [
            knot_pt + Vector((0.0, -0.010 * s, -0.004 * s)),
            knot_pt + Vector((0.0, -0.016 * s - lm.bust_depth * 0.42, -0.055 * s)),
            knot_pt + Vector((0.0, -0.014 * s - lm.bust_depth * 0.35, -0.115 * s)),
            knot_pt + Vector((0.0, -0.012 * s - lm.bust_depth * 0.20, -0.145 * s)),
        ]
        _add_ribbon_strip(
            bm,
            tie_pts,
            [0.020 * s, 0.044 * s, 0.050 * s, 0.004 * s],
            0.006 * s,
            [Vector((0, -1, 0))] * 4,
            mat_navy,
        )
        for z_off in (-0.092 * s, -0.106 * s):
            ch_y = knot_pt.y - 0.019 * s - lm.bust_depth * 0.35
            chev = [
                Vector((-0.023 * s, ch_y, knot_pt.z + z_off + 0.010 * s)),
                Vector((0.0, ch_y - 0.002 * s, knot_pt.z + z_off)),
                Vector((0.023 * s, ch_y, knot_pt.z + z_off + 0.010 * s)),
            ]
            _add_ribbon_strip(bm, chev, [0.0045 * s] * 3, 0.0025 * s, [Vector((0, -1, 0))] * 3, mat_white, smooth=False)
    else:
        # Crisp white sailor scarf (matches all character illustrations: white V-band + two leaf tails)
        for sx in (-1.0, 1.0):
            # Upper white scarf collar band peeking under lapels
            band_pts = [
                Vector((sx * lm.chest_rx * 0.56, ch_y_f - 0.010 * s, lm.chest_z + 0.016 * s)),
                Vector((sx * 0.010 * s, knot_pt.y - 0.006 * s, knot_pt.z + 0.004 * s)),
            ]
            _add_ribbon_strip(bm, band_pts, [0.026 * s, 0.018 * s], 0.006 * s, [Vector((sx * 0.2, -0.98, 0.1))] * 2, mat_white)

        # Hanging leaf-shaped white scarf tail (refined compact proportion!)
            tail_pts = [
                knot_pt + Vector((sx * 0.005 * s, -0.009 * s, -0.005 * s)),
                knot_pt + Vector((sx * 0.019 * s, -0.015 * s - lm.bust_depth * 0.42, -0.048 * s)),
                knot_pt + Vector((sx * 0.026 * s, -0.013 * s - lm.bust_depth * 0.30, -0.095 * s)),
                knot_pt + Vector((sx * 0.022 * s, -0.010 * s - lm.bust_depth * 0.16, -0.122 * s)),
            ]
            _add_ribbon_strip(
                bm,
                tail_pts,
                [0.013 * s, 0.028 * s, 0.022 * s, 0.003 * s],
                0.005 * s,
                [Vector((sx * 0.18, -0.98, 0.0))] * 4,
                mat_white,
            )


def _build_teacher_outfit_details(
    bm: bmesh.types.BMesh,
    lm: BodyLandmarks,
    outfit: str,
    mats: dict[str, bpy.types.Material],
    mat_list: list[bpy.types.Material],
) -> tuple[int, int, int]:
    """Return (mat_top, mat_skirt, mat_accent) and add lapels/collars for the 3 teacher outfits."""
    s = lm.height / 1.62
    mat_white = _ensure_mat_slot(mat_list, mats["uniform_white"])
    if outfit == "teacher_sumire":
        mat_top = _ensure_mat_slot(mat_list, mats["teacher_charcoal"])
        mat_skirt = _ensure_mat_slot(mat_list, mats["teacher_charcoal"])
        mat_accent = _ensure_mat_slot(mat_list, mats["teacher_burgundy"])
    elif outfit == "teacher_genko":
        mat_top = _ensure_mat_slot(mat_list, mats["teacher_beige"])
        mat_skirt = _ensure_mat_slot(mat_list, mats["teacher_black"])
        mat_accent = _ensure_mat_slot(mat_list, mats["teacher_charcoal"])
    else:  # teacher_fuyumi
        mat_top = _ensure_mat_slot(mat_list, mats["teacher_olive"])
        mat_skirt = _ensure_mat_slot(mat_list, mats["teacher_black"])
        mat_accent = _ensure_mat_slot(mat_list, mats["teacher_charcoal"])

    # Tailored blazer/coat lapels + white/dark inner shirt V-panel sitting cleanly proud of bust contour
    ch_y_f = -lm.chest_ry * 1.12 - lm.bust_depth * 0.72
    inner_mat = mat_white if outfit == "teacher_sumire" else mat_accent
    inner_pts = [
        Vector((0.0, -lm.neck_r * 1.12, lm.neck_base_z - 0.006 * s)),
        Vector((0.0, ch_y_f - 0.004 * s, lm.bust_z + 0.01 * s)),
        Vector((0.0, -lm.waist_ry * 1.16, lm.waist_z + 0.03 * s)),
    ]
    _add_ribbon_strip(bm, inner_pts, [0.064 * s, 0.052 * s, 0.022 * s], 0.006 * s, [Vector((0, -1, 0))] * 3, inner_mat)

    for sx in (-1.0, 1.0):
        lap_pts = [
            Vector((sx * lm.neck_r * 1.18, -lm.neck_r * 0.45, lm.shoulder_z + 0.006 * s)),
            Vector((sx * lm.chest_rx * 0.40, ch_y_f - 0.012 * s, lm.chest_z)),
            Vector((sx * lm.chest_rx * 0.34, ch_y_f - 0.014 * s, lm.bust_z)),
            Vector((sx * lm.waist_rx * 0.20, -lm.waist_ry * 1.22, lm.waist_z + 0.028 * s)),
        ]
        _add_ribbon_strip(
            bm,
            lap_pts,
            [0.028 * s, 0.042 * s, 0.038 * s, 0.020 * s],
            0.008 * s,
            [Vector((sx * 0.22, -0.97, 0.08))] * 4,
            mat_accent if outfit == "teacher_sumire" else mat_top,
        )
    return mat_top, mat_skirt, mat_accent


def build_body_mesh(
    spec: CharacterSpec,
    lm: BodyLandmarks,
    mats: dict[str, bpy.types.Material],
) -> bpy.types.Object:
    """Build the complete sculpted body + outfit mesh for a humanoid character."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    mat_list: list[bpy.types.Material] = []

    s = lm.height / 1.62
    mat_skin = _ensure_mat_slot(mat_list, materials.get_skin_material(spec.skin))
    mat_white = _ensure_mat_slot(mat_list, mats["uniform_white"])
    mat_emblem = _ensure_mat_slot(mat_list, mats["uniform_emblem"])

    is_teacher = spec.outfit.startswith("teacher_")
    if is_teacher:
        mat_top, mat_skirt, _ = _build_teacher_outfit_details(bm, lm, spec.outfit, mats, mat_list)
        mat_lining = _ensure_mat_slot(mat_list, mats["teacher_black"])
    else:
        mat_top = _ensure_mat_slot(mat_list, mats["uniform_navy"])
        mat_skirt = _ensure_mat_slot(mat_list, mats["uniform_skirt"])
        mat_lining = mat_skirt

    # 1) Delicate slender anime neck (SCSP-calibrated: ~7cm diameter, subtle forward angle!)
    H = lm.height
    neck_rings = []
    for k in range(5):
        t = k / 4.0
        z = (lm.neck_base_z - 0.015 * s) * (1 - t) + (lm.neck_top_z + 0.014 * s) * t
        r_mult = 1.16 - 0.18 * math.sin(t * math.pi * 0.75)
        rx = lm.neck_r * r_mult
        ry = lm.neck_r * r_mult * 1.04
        y_tilt = (0.005 * H) * (1.0 - t) - (0.002 * H) * t
        neck_rings.append([
            Vector((rx * math.cos(2 * math.pi * i / 16), y_tilt + ry * math.sin(2 * math.pi * i / 16), z))
            for i in range(16)
        ])
    _add_loft(bm, neck_rings, mat_skin, cap_start=True, cap_end=True, smooth=True, uv_layer=uv_layer)

    # 2) Slender feminine torso / sailor blouse with smooth 22-deg trapezius slope & natural S-curve!
    bust_sep = lm.chest_rx * 0.44
    hem_z = lm.waist_z - (0.040 if not is_teacher else 0.078) * s
    # (z, rx, ry, y_shift, back_flatten)
    torso_stations = [
        (lm.neck_base_z + 0.002 * s, lm.neck_r * 1.32, lm.neck_r * 1.18, 0.004 * H, 0.0),
        (lm.shoulder_z + 0.010 * s,  lm.shoulder_half_w * 0.78, lm.chest_ry * 0.80, 0.005 * H, 0.0),
        (lm.shoulder_z - 0.008 * s,  lm.shoulder_half_w * 0.96, lm.chest_ry * 0.94, 0.005 * H, 0.002 * s),
        (lm.chest_z,                 lm.chest_rx * 1.04, lm.chest_ry * 1.04, 0.003 * H, 0.005 * s),
        (lm.bust_z,                  lm.chest_rx * 1.02, lm.chest_ry * 1.05, 0.000 * H, 0.006 * s),
        ((lm.bust_z + lm.waist_z) * 0.5, lm.waist_rx * 1.16, lm.waist_ry * 1.16, -0.002 * H, 0.005 * s),
        (lm.waist_z + 0.010 * s,     lm.waist_rx * 1.16, lm.waist_ry * 1.18, 0.000 * H, 0.003 * s),
        (hem_z,                      lm.waist_rx * 1.24, lm.waist_ry * 1.24, 0.003 * H, 0.002 * s),
    ]
    torso_rings = [
        _torso_ring(
            z=z,
            rx=rx,
            ry=ry,
            y_shift=ys,
            bust_z=lm.bust_z,
            bust_depth=lm.bust_depth,
            bust_radius=lm.bust_radius,
            bust_sep_x=bust_sep,
            n_seg=28,
            back_flatten=bf,
        )
        for z, rx, ry, ys, bf in torso_stations
    ]
    _add_loft(bm, torso_rings, mat_top, cap_start=True, cap_end=True, smooth=True, uv_layer=uv_layer)

    # Sailor collar, stripes, chest pocket & scarf/tie (for students)
    if not is_teacher:
        _build_sailor_collar_and_tie(bm, lm, spec.tie_style, mat_top, mat_white, mat_emblem)

    # 3) Slender Tailored Arms (SCSP-calibrated slender sleeves + fitted cuffs + delicate 5-finger hands)
    for side_sign in (1.0, -1.0):
        sh = Vector((side_sign * lm.shoulder_pt_l.x, lm.shoulder_pt_l.y, lm.shoulder_pt_l.z))
        el = Vector((side_sign * lm.elbow_pt_l.x, lm.elbow_pt_l.y, lm.elbow_pt_l.z))
        wr = Vector((side_sign * lm.wrist_pt_l.x, lm.wrist_pt_l.y, lm.wrist_pt_l.z))
        ht = Vector((side_sign * lm.hand_tip_l.x, lm.hand_tip_l.y, lm.hand_tip_l.z))

        sh_in = sh + Vector((-side_sign * 0.018 * s, 0.0, 0.006 * s))
        u_mid = sh.lerp(el, 0.50)
        f_mid = el.lerp(wr, 0.52)
        cuff_top = el.lerp(wr, 0.84)
        cuff_mid = el.lerp(wr, 0.92)
        cuff_end = wr

        r_sh = 0.032 * s
        r_el = 0.026 * s
        r_blouse = (0.031 if not is_teacher else 0.024) * s
        r_cuff = 0.020 * s

        sleeve_pts = [sh_in, sh, u_mid, el, f_mid, cuff_top]
        sleeve_r = [
            (r_sh * 0.94, r_sh * 1.04),
            (r_sh, r_sh * 1.02),
            (r_el * 1.05, r_el * 1.05),
            (r_el, r_el),
            (r_blouse, r_blouse),
            (r_blouse * 0.92, r_blouse * 0.92),
        ]
        _add_tube_along_points(bm, sleeve_pts, sleeve_r, mat_top, n_seg=14, cap_start=True, cap_end=False, uv_layer=uv_layer)

        # Fitted Wrist Cuff
        cuff_pts = [cuff_top, cuff_mid, cuff_end]
        cuff_r = [(r_cuff * 1.04, r_cuff * 1.04), (r_cuff, r_cuff), (r_cuff * 0.96, r_cuff * 0.96)]
        _add_tube_along_points(bm, cuff_pts, cuff_r, mat_top, n_seg=14, cap_start=True, cap_end=True, uv_layer=uv_layer)

        # Crisp double white stripes on sailor sleeve cuffs
        if not is_teacher:
            for f_t in (0.885, 0.945):
                p_a = el.lerp(wr, f_t - 0.015)
                p_b = el.lerp(wr, f_t + 0.015)
                r_st = r_cuff * 1.05
                _add_tube_along_points(bm, [p_a, p_b], [(r_st, r_st), (r_st, r_st)], mat_white, n_seg=14, smooth=False)

        # Delicate bare wrist transition + 5-finger hand
        wr_skin_0 = el.lerp(wr, 0.94)
        _add_tube_along_points(
            bm, [wr_skin_0, wr], [(0.015 * s, 0.012 * s), (0.014 * s, 0.011 * s)], mat_skin, n_seg=10, cap_start=True
        )
        _build_hand(bm, wr, ht, side_sign, s, mat_skin)

    # 4) Pleated Skirt
    _build_pleated_skirt(bm, lm, spec.skirt_length, mat_skirt, mat_lining, n_pleats=24, uv_layer=uv_layer)

    # 5) Sleek SCSP-Calibrated Feminine Legs + Socks/Tights + Delicate Shoes
    mat_socks_w = _ensure_mat_slot(mat_list, mats["socks_white"])
    mat_tights_b = _ensure_mat_slot(mat_list, mats["tights_black"])
    mat_tights_w = _ensure_mat_slot(mat_list, mats["tights_white"])
    mat_knee_dark = _ensure_mat_slot(mat_list, mats["knee_socks_dark"])

    for side_sign in (1.0, -1.0):
        # Crew sock reaches ~0.138 H (~12cm above ankle); knee-high sock reaches just below knee (~0.292 H)
        sock_z_crew = lm.ankle_z + 0.088 * s
        sock_z_knee = lm.knee_z - 0.038 * s

        # Exact SCSP anatomical leg curve: (z, cx_abs, rx, ry, y_off)
        # Matches Toru/Mano pure BodySkin cross-sections: Thigh W=0.076H, Knee W=0.048H, Calf W=0.050H, Ankle W=0.034H!
        leg_stations = [
            (lm.crotch_z + 0.015 * s, lm.hip_leg_x * 0.90,                   0.036 * H, 0.038 * H,  0.004 * H),
            (lm.crotch_z - 0.025 * s, lm.hip_leg_x * 0.95,                   0.036 * H, 0.038 * H,  0.003 * H),
            ((lm.crotch_z + lm.knee_z) * 0.5, (lm.hip_leg_x + lm.knee_x) * 0.5, 0.033 * H, 0.036 * H, 0.000 * H),
            (lm.knee_z + 0.035 * s,   lm.knee_x * 1.03,                      0.026 * H, 0.027 * H, -0.002 * H),
            (lm.knee_z,               lm.knee_x,                             0.024 * H, 0.026 * H, -0.003 * H),
            (sock_z_knee,             lm.knee_x * 1.04,                      0.024 * H, 0.027 * H,  0.003 * H),
            (lm.calf_z,               lm.ankle_x * 1.02,                     0.026 * H, 0.030 * H,  0.008 * H),
            (sock_z_crew,             lm.ankle_x,                            0.020 * H, 0.022 * H,  0.004 * H),
            (lm.ankle_z + 0.020 * s,  lm.ankle_x,                            0.017 * H, 0.019 * H,  0.003 * H),
            (lm.ankle_z - 0.014 * s,  lm.ankle_x,                            0.017 * H, 0.019 * H,  0.003 * H),
        ]

        def _seg_mat(z_mid: float) -> int:
            if spec.legwear == "black_tights":
                return mat_tights_b
            if spec.legwear == "white_tights":
                return mat_tights_w
            if spec.legwear == "dark_knee_socks":
                return mat_knee_dark if z_mid <= sock_z_knee else mat_skin
            if spec.legwear == "mismatched_socks":
                if side_sign > 0:
                    return mat_knee_dark if z_mid <= sock_z_knee else mat_skin
                return mat_socks_w if z_mid <= sock_z_crew else mat_skin
            return mat_socks_w if z_mid <= sock_z_crew else mat_skin

        n_leg = 16
        ring_coords: list[list[Vector]] = []
        for z, cx_abs, rx, ry, y_off in leg_stations:
            cx = side_sign * cx_abs
            ring_coords.append([
                Vector((cx + rx * math.cos(2 * math.pi * i / n_leg), y_off + ry * math.sin(2 * math.pi * i / n_leg), z))
                for i in range(n_leg)
            ])

        for k in range(len(leg_stations) - 1):
            z_mid = 0.5 * (leg_stations[k][0] + leg_stations[k + 1][0])
            seg_m = _seg_mat(z_mid)
            _add_loft(
                bm,
                [ring_coords[k], ring_coords[k + 1]],
                seg_m,
                cap_start=(k == 0),
                cap_end=(k == len(leg_stations) - 2),
                smooth=True,
                uv_layer=uv_layer,
            )

        # Crisp subtle sock cuff band where crew/knee sock meets bare skin
        if spec.legwear in ("white_socks", "dark_knee_socks", "mismatched_socks"):
            if spec.legwear == "dark_knee_socks" or (spec.legwear == "mismatched_socks" and side_sign > 0):
                z_cuff, cx_c, rx_c, ry_c, y_c, m_c = sock_z_knee, side_sign * lm.knee_x * 1.04, 0.0252 * H, 0.0282 * H, 0.003 * H, mat_knee_dark
            else:
                z_cuff, cx_c, rx_c, ry_c, y_c, m_c = sock_z_crew, side_sign * lm.ankle_x, 0.0212 * H, 0.0232 * H, 0.004 * H, mat_socks_w
            c_rings = [
                [
                    Vector((cx_c + rx_c * math.cos(2 * math.pi * i / n_leg), y_c + ry_c * math.sin(2 * math.pi * i / n_leg), z_cuff - 0.006 * s))
                    for i in range(n_leg)
                ],
                [
                    Vector((cx_c + rx_c * 1.03 * math.cos(2 * math.pi * i / n_leg), y_c + ry_c * 1.03 * math.sin(2 * math.pi * i / n_leg), z_cuff + 0.005 * s))
                    for i in range(n_leg)
                ],
            ]
            _add_loft(bm, c_rings, m_c, cap_start=False, cap_end=True, smooth=True)

        # Footwear resting strictly on Z = 0.0 at ankle_x
        _build_shoe(bm, side_sign * lm.ankle_x, lm, spec.footwear, mats, mat_list)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"Mesh_Body_{spec.char_id}")
    bm.to_mesh(mesh)
    bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(f"Body_{spec.char_id}", mesh)
    return obj


def build_dustie_robot(spec: CharacterSpec, mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build Dustie·Kelovasah — the legendary campus cleaning robot (扫地神僧)."""
    bm = bmesh.new()
    mat_list: list[bpy.types.Material] = []
    m_white = _ensure_mat_slot(mat_list, mats["robot_white"])
    m_slate = _ensure_mat_slot(mat_list, mats["robot_slate"])
    m_orange = _ensure_mat_slot(mat_list, mats["robot_orange"])
    m_visor = _ensure_mat_slot(mat_list, mats["robot_visor"])

    # Lower dark chassis disc (Z = 0.01..0.065)
    r_bot = 0.21
    n_seg = 32
    bot_rings = [
        [Vector((r_bot * 0.92 * math.cos(2 * math.pi * i / n_seg), r_bot * 0.92 * math.sin(2 * math.pi * i / n_seg), 0.010)) for i in range(n_seg)],
        [Vector((r_bot * math.cos(2 * math.pi * i / n_seg), r_bot * math.sin(2 * math.pi * i / n_seg), 0.025)) for i in range(n_seg)],
        [Vector((r_bot * math.cos(2 * math.pi * i / n_seg), r_bot * math.sin(2 * math.pi * i / n_seg), 0.070)) for i in range(n_seg)],
    ]
    _add_loft(bm, bot_rings, m_slate, cap_start=True, cap_end=True, smooth=True)

    # Upper sleek matte-white Endfield shell dome (Z = 0.068..0.135)
    top_rings = [
        [Vector((r_bot * 0.98 * math.cos(2 * math.pi * i / n_seg), r_bot * 0.98 * math.sin(2 * math.pi * i / n_seg), 0.068)) for i in range(n_seg)],
        [Vector((r_bot * 0.94 * math.cos(2 * math.pi * i / n_seg), r_bot * 0.94 * math.sin(2 * math.pi * i / n_seg), 0.105)) for i in range(n_seg)],
        [Vector((r_bot * 0.72 * math.cos(2 * math.pi * i / n_seg), r_bot * 0.72 * math.sin(2 * math.pi * i / n_seg), 0.128)) for i in range(n_seg)],
    ]
    _add_loft(bm, top_rings, m_white, cap_start=True, cap_end=True, smooth=True)

    # Orange industrial hazard ring around waist
    stripe_rings = [
        [Vector((r_bot * 1.005 * math.cos(2 * math.pi * i / n_seg), r_bot * 1.005 * math.sin(2 * math.pi * i / n_seg), 0.062)) for i in range(n_seg)],
        [Vector((r_bot * 1.005 * math.cos(2 * math.pi * i / n_seg), r_bot * 1.005 * math.sin(2 * math.pi * i / n_seg), 0.074)) for i in range(n_seg)],
    ]
    _add_loft(bm, stripe_rings, m_orange, smooth=True)

    # Top LiDAR turret + glowing cyan visor facing -Y
    turret_rings = [
        [Vector((0.065 * math.cos(2 * math.pi * i / 20), -0.02 + 0.065 * math.sin(2 * math.pi * i / 20), 0.125)) for i in range(20)],
        [Vector((0.060 * math.cos(2 * math.pi * i / 20), -0.02 + 0.060 * math.sin(2 * math.pi * i / 20), 0.168)) for i in range(20)],
    ]
    _add_loft(bm, turret_rings, m_slate, cap_start=True, cap_end=True, smooth=True)

    # Glowing front sensor eye strip facing -Y
    visor_pts = [
        Vector((-0.095, -r_bot * 0.90, 0.090)),
        Vector((0.0, -r_bot * 0.99, 0.092)),
        Vector((0.095, -r_bot * 0.90, 0.090)),
    ]
    _add_ribbon_strip(bm, visor_pts, [0.020] * 3, 0.012, [Vector((-0.4, -0.9, 0)), Vector((0, -1, 0)), Vector((0.4, -0.9, 0))], m_visor)

    # Side sweeper brushes + wheels touching Z = 0.0
    for sx in (-1.0, 1.0):
        # Wheel cylinder
        w_pts = [Vector((sx * 0.14, 0.01, 0.032)), Vector((sx * 0.175, 0.01, 0.032))]
        _add_tube_along_points(bm, w_pts, [(0.032, 0.032), (0.032, 0.032)], m_slate, n_seg=14, cap_start=True, cap_end=True)
        # Sweeper brush whiskers extending front-outward
        b_hub = Vector((sx * 0.145, -0.145, 0.016))
        for ang_deg in (0, 120, 240):
            a = math.radians(ang_deg + (25 if sx > 0 else -25))
            tip = b_hub + Vector((math.cos(a) * 0.095, math.sin(a) * 0.095, -0.008))
            _add_tube_along_points(bm, [b_hub, tip], [(0.005, 0.005), (0.002, 0.002)], m_orange, n_seg=6, cap_end=True)

    # Cute little "No 2nd Floor!" top antenna mast
    _add_tube_along_points(
        bm,
        [Vector((0.0, 0.10, 0.12)), Vector((0.0, 0.12, 0.28))],
        [(0.005, 0.005), (0.003, 0.003)],
        m_slate,
        n_seg=8,
        cap_end=True,
    )
    _add_ribbon_strip(
        bm,
        [Vector((0.0, 0.12, 0.25)), Vector((0.075, 0.12, 0.25))],
        [0.042, 0.036],
        0.004,
        [Vector((0, -1, 0)), Vector((0, -1, 0))],
        m_orange,
        smooth=False,
    )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"Mesh_{spec.char_id}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    return bpy.data.objects.new(f"Body_{spec.char_id}", mesh)
