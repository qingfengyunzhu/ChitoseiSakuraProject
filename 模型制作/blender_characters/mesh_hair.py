"""Procedural multi-layered Endfield-style 3D anime hair generator (tapered curved ribbon locks)."""

import math
import bmesh
import bpy
from mathutils import Vector

from .character_specs import CharacterSpec
from .proportions import BodyLandmarks
from . import materials


def _ensure_mat(mat_list: list[bpy.types.Material], mat: bpy.types.Material) -> int:
    for i, m in enumerate(mat_list):
        if m == mat:
            return i
    mat_list.append(mat)
    return len(mat_list) - 1


def _add_hair_strand(
    bm: bmesh.types.BMesh,
    pts: list[Vector],
    widths: list[float],
    thicknesses: list[float],
    out_normals: list[Vector],
    mat_idx: int,
    uv_layer,
    tip_taper: bool = True,
) -> None:
    """Extrude a sculpted 6-vertex anime hair ribbon (domed outer ridge, sleek edges, tapered tip)."""
    n_pts = len(pts)
    rings: list[list[bmesh.types.BMVert]] = []

    for k in range(n_pts):
        p = pts[k]
        if k == 0:
            t = (pts[1] - pts[0]).normalized()
        elif k == n_pts - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = (pts[k + 1] - pts[k - 1]).normalized()

        nrm = out_normals[k]
        if nrm.length < 1e-5:
            nrm = Vector((0.0, -1.0, 0.0))
        else:
            nrm = nrm.normalized()

        side = t.cross(nrm)
        if side.length < 1e-5:
            side = Vector((1.0, 0.0, 0.0))
        else:
            side.normalize()
        nrm = side.cross(t).normalized()

        hw = widths[k] * 0.5
        ht = thicknesses[k] * 0.5

        # 6-point creased anime lock cross-section (center outer crest, mid-slopes, crisp edges, flat inner back)
        offsets = [
            nrm * ht,                          # 0: outer center crest
            side * (hw * 0.60) + nrm * (ht * 0.45),  # 1: outer right slope
            side * hw - nrm * (ht * 0.20),     # 2: right edge
            -nrm * (ht * 0.55),                # 3: inner back center
            -side * hw - nrm * (ht * 0.20),    # 4: left edge
            -side * (hw * 0.60) + nrm * (ht * 0.45), # 5: outer left slope
        ]
        rings.append([bm.verts.new(p + off) for off in offsets])

    n_seg = 6
    for k in range(n_pts - 1):
        v0 = k / max(1, n_pts - 1)
        v1 = (k + 1) / max(1, n_pts - 1)
        r0 = rings[k]
        r1 = rings[k + 1]
        for i in range(n_seg):
            j = (i + 1) % n_seg
            try:
                f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
                f.material_index = mat_idx
                f.smooth = True
                u0 = i / n_seg
                u1 = (i + 1) / n_seg
                f.loops[0][uv_layer].uv = (u0, v0)
                f.loops[1][uv_layer].uv = (u1, v0)
                f.loops[2][uv_layer].uv = (u1, v1)
                f.loops[3][uv_layer].uv = (u0, v1)
            except ValueError:
                pass

    # Cap root & crisp pointed tip
    root_c = bm.verts.new(pts[0])
    for i in range(n_seg):
        j = (i + 1) % n_seg
        try:
            f = bm.faces.new((root_c, rings[0][j], rings[0][i]))
            f.material_index = mat_idx
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = (0.5, 0.0)
        except ValueError:
            pass

    if tip_taper:
        tip_dir = (pts[-1] - pts[-2]).normalized()
        tip_pt = pts[-1] + tip_dir * (widths[-1] * 0.45 + 0.008)
    else:
        tip_pt = pts[-1]
    tip_v = bm.verts.new(tip_pt)
    for i in range(n_seg):
        j = (i + 1) % n_seg
        try:
            f = bm.faces.new((tip_v, rings[-1][i], rings[-1][j]))
            f.material_index = mat_idx
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = (0.5, 1.0)
        except ValueError:
            pass


def _add_scalp_cap(
    bm: bmesh.types.BMesh,
    lm: BodyLandmarks,
    mat_main: int,
    mat_split: int | None,
    uv_layer,
) -> None:
    """Build a lush, SCSP-proportioned volumetric hair dome (full rounded crown & generous occipital back volume!)."""
    rx = lm.head_w * 0.62
    ry_front = lm.head_d * 0.56
    ry_back = lm.head_d * 0.76   # Matches SCSP M_hair_00 generous back-of-head volume (y_back ~ +0.095 H!)
    cz = lm.head_center_z + lm.head_h * 0.08
    rz = (lm.crown_z - cz) * 0.99

    n_lat = 10
    n_lon = 24
    crown_v = bm.verts.new(Vector((0.0, lm.head_d * 0.08, lm.crown_z)))
    rings: list[list[bmesh.types.BMVert]] = []

    for ilat in range(1, n_lat):
        t_lat = ilat / (n_lat - 1)
        ring = []
        for ilon in range(n_lon):
            th = -math.pi + 2.0 * math.pi * ilon / n_lon  # -pi/2 front (-Y), +pi/2 back (+Y)
            st = math.sin(th)
            ct = math.cos(th)
            max_phi = math.radians(64.0) if st < -0.2 else math.radians(126.0)
            if -0.2 <= st <= 0.2:
                blend = (st + 0.2) / 0.4
                max_phi = math.radians(64.0 * (1 - blend) + 126.0 * blend)
            phi = max_phi * t_lat
            sp = math.sin(phi)
            cp = math.cos(phi)
            ry_cur = ry_back if st > 0 else ry_front
            x = rx * sp * ct
            y = lm.head_d * 0.08 * (1.0 - t_lat * 0.5) + ry_cur * sp * st
            z = cz + rz * cp
            ring.append(bm.verts.new(Vector((x, y, z))))
        rings.append(ring)

    def _pick_mat(x_avg: float) -> int:
        if mat_split is not None and x_avg < 0.0:
            return mat_split
        return mat_main

    # Crown fan
    for i in range(n_lon):
        j = (i + 1) % n_lon
        x_avg = 0.5 * (rings[0][i].co.x + rings[0][j].co.x)
        f = bm.faces.new((crown_v, rings[0][i], rings[0][j]))
        f.material_index = _pick_mat(x_avg)
        f.smooth = True
        for lp in f.loops:
            lp[uv_layer].uv = (i / n_lon, 0.05)

    for r in range(len(rings) - 1):
        v0 = 0.05 + 0.35 * (r / max(1, len(rings) - 1))
        v1 = 0.05 + 0.35 * ((r + 1) / max(1, len(rings) - 1))
        for i in range(n_lon):
            j = (i + 1) % n_lon
            x_avg = 0.5 * (rings[r][i].co.x + rings[r][j].co.x)
            f = bm.faces.new((rings[r][i], rings[r + 1][i], rings[r + 1][j], rings[r][j]))
            f.material_index = _pick_mat(x_avg)
            f.smooth = True
            f.loops[0][uv_layer].uv = (i / n_lon, v0)
            f.loops[1][uv_layer].uv = (i / n_lon, v1)
            f.loops[2][uv_layer].uv = ((i + 1) / n_lon, v1)
            f.loops[3][uv_layer].uv = ((i + 1) / n_lon, v0)


def _add_tail_bundle(
    bm: bmesh.types.BMesh,
    anchor: Vector,
    initial_dir: Vector,
    length: float,
    spread: float,
    n_locks: int,
    wave: float,
    mat_idx: int,
    mat_tie: int,
    uv_layer,
    hh: float,
) -> None:
    """Build a lively multi-strand ponytail or twintail bundle with a crisp hair-tie ring at the base."""
    d0 = initial_dir.normalized()
    # Hair tie torus-like band around anchor
    side_u = d0.cross(Vector((0.0, 0.0, 1.0)))
    if side_u.length < 1e-4:
        side_u = Vector((1.0, 0.0, 0.0))
    else:
        side_u.normalize()
    side_v = side_u.cross(d0).normalized()

    tie_r = hh * 0.11
    tie_thick = hh * 0.036
    tie_rings = []
    for k in range(3):
        off_d = (k - 1) * tie_thick * 0.6
        r_cur = tie_r * (1.12 if k == 1 else 0.92)
        tie_rings.append([
            bm.verts.new(anchor + d0 * off_d + side_u * (r_cur * math.cos(2 * math.pi * i / 12)) + side_v * (r_cur * math.sin(2 * math.pi * i / 12)))
            for i in range(12)
        ])
    for k in range(2):
        for i in range(12):
            j = (i + 1) % 12
            f = bm.faces.new((tie_rings[k][i], tie_rings[k][j], tie_rings[k + 1][j], tie_rings[k + 1][i]))
            f.material_index = mat_tie
            f.smooth = True

    # Multi-lock cascading hair bundle
    n_seg = 9
    for idx in range(n_locks):
        ang = 2.0 * math.pi * idx / n_locks
        rad_dir = side_u * math.cos(ang) + side_v * math.sin(ang)
        pts: list[Vector] = []
        widths: list[float] = []
        thicks: list[float] = []
        norms: list[Vector] = []

        lock_len = length * (0.86 + 0.16 * ((idx % 3) / 2.0))
        for k in range(n_seg):
            t = k / (n_seg - 1)
            # Arc outward initially, then cascade gracefully downward under gravity with lively flare at tips
            grav = Vector((0.0, 0.0, -1.0))
            out_arc = d0 * (math.sin(t * math.pi * 0.55) * lock_len * 0.28)
            down_drop = grav * ((t ** 1.25) * lock_len * 0.92)
            radial_fan = rad_dir * (spread * (0.25 + 0.85 * math.sin(t * math.pi * 0.85)))
            curl = rad_dir * (math.sin(t * math.pi * 3.0 + idx) * hh * 0.06 * wave)
            # Subtle upward flick at the very tip
            tip_flare = d0 * (0.045 * lock_len * (t ** 3))
            pt = anchor + out_arc + down_drop + radial_fan + curl + tip_flare
            pts.append(pt)
            w = hh * (0.14 + 0.10 * math.sin(t * math.pi * 0.7)) * (1.0 - 0.62 * (t ** 1.5))
            widths.append(max(hh * 0.035, w))
            thicks.append(max(hh * 0.020, w * 0.52))
            norms.append((rad_dir + Vector((0.0, 0.35, 0.15))).normalized())

        _add_hair_strand(bm, pts, widths, thicks, norms, mat_idx, uv_layer, tip_taper=True)


def _add_side_braid(
    bm: bmesh.types.BMesh,
    lm: BodyLandmarks,
    side: float,
    mat_idx: int,
    uv_layer,
) -> None:
    """Build a crisp interlocking 3D side braid draping over the left shoulder (藤原慧晴)."""
    hh = lm.head_h
    start = Vector((side * lm.head_w * 0.44, lm.head_d * 0.10, lm.ear_z - hh * 0.05))
    end = Vector((side * lm.shoulder_half_w * 0.62, -lm.chest_ry * 0.72, lm.bust_z - hh * 0.12))
    n_links = 10
    for k in range(n_links):
        t0 = k / n_links
        t1 = (k + 1.25) / n_links
        p0 = start.lerp(end, t0)
        p1 = start.lerp(end, min(1.0, t1))
        zig = 1.0 if (k % 2 == 0) else -1.0
        off = Vector((zig * hh * 0.030, -hh * 0.015, 0.0))
        mid = p0.lerp(p1, 0.5) + off
        r = hh * (0.065 * (1.0 - 0.35 * t0))
        _add_hair_strand(
            bm,
            [p0 - off * 0.4, mid, p1 - off * 0.3],
            [r * 1.4, r * 1.65, r * 1.2],
            [r * 0.8, r * 1.0, r * 0.7],
            [Vector((side * 0.5, -0.8, 0.2))] * 3,
            mat_idx,
            uv_layer,
            tip_taper=False,
        )


def build_hair_mesh(
    spec: CharacterSpec,
    lm: BodyLandmarks,
    mats: dict[str, bpy.types.Material],
) -> bpy.types.Object:
    """Build the full multi-layered stylized 3D anime hair mesh tailored to spec."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    mat_list: list[bpy.types.Material] = []

    hh = lm.head_h
    rx = lm.head_w * 0.61
    ry = lm.head_d * 0.58
    ry_back = lm.head_d * 0.74
    cz = lm.head_center_z + hh * 0.08
    dome_rz = lm.crown_z - cz

    mat_main = _ensure_mat(
        mat_list,
        materials.get_hair_material(
            f"Mat_Hair_{spec.char_id}",
            spec.hair_color,
            tip_rgb=spec.hair_tip_color,
        ),
    )
    # Front bangs & scalp always use pure base color (tip ombre only applies to long back/tail ends!)
    if spec.hair_tip_color is not None:
        mat_bangs = _ensure_mat(
            mat_list,
            materials.get_hair_material(f"Mat_HairBase_{spec.char_id}", spec.hair_color, tip_rgb=None),
        )
    else:
        mat_bangs = mat_main
    mat_inner = mat_main
    if spec.hair_inner_color is not None:
        mat_inner = _ensure_mat(
            mat_list,
            materials.get_hair_material(f"Mat_HairInner_{spec.char_id}", spec.hair_inner_color),
        )
    mat_split: int | None = None
    if spec.hair_split_color is not None:
        mat_split = _ensure_mat(
            mat_list,
            materials.get_hair_material(f"Mat_HairSplit_{spec.char_id}", spec.hair_split_color),
        )
    mat_tie = _ensure_mat(mat_list, mats["frame_black"])

    def _hair_mat_for_x(x_pos: float, is_inner: bool = False, is_bang: bool = False) -> int:
        if is_inner and spec.hair_inner_color is not None:
            return mat_inner
        if mat_split is not None and x_pos < 0.0:
            return mat_split
        return mat_bangs if is_bang else mat_main

    # 1) Volumetric Scalp Shell
    _add_scalp_cap(bm, lm, mat_bangs, mat_split, uv_layer)

    # 2) Front Bangs (7 lush overlapping soft-curved Endfield anime bangs framing forehead cleanly above eyes)
    crown_origin = Vector((0.0, -ry * 0.08, lm.crown_z + hh * 0.02))
    n_bangs = 7
    for i in range(n_bangs):
        u = (i / (n_bangs - 1)) * 2.0 - 1.0  # -1 (right -X) .. +1 (left +X)
        # Bangs stop cleanly near brow/upper-lash level so sparkling eyes & expressive brows stay clearly visible!
        if spec.bangs == "m_bangs":
            drop_z = lm.eye_z + hh * (0.055 if abs(u) < 0.18 else (0.105 if abs(u) < 0.72 else 0.015))
            x_sweep = u * 0.07 * hh
        elif spec.bangs == "side_sweep":
            drop_z = lm.eye_z + hh * (0.095 - 0.055 * u)
            x_sweep = hh * 0.11
        elif spec.bangs == "asym":
            jitter = ((i * 37) % 5 - 2) * 0.014 * hh
            drop_z = lm.eye_z + hh * 0.095 + jitter
            x_sweep = u * 0.04 * hh
        elif spec.bangs == "curtain":
            if abs(u) < 0.18:
                continue
            drop_z = lm.eye_z + hh * (0.095 - 0.095 * abs(u))
            x_sweep = math.copysign(0.09 * hh, u)
        elif spec.bangs == "hime":
            drop_z = lm.eye_z + hh * 0.095
            x_sweep = u * 0.02 * hh
        else:  # straight
            drop_z = lm.eye_z + hh * (0.092 - 0.042 * (u ** 2))
            x_sweep = u * 0.04 * hh

        pts = []
        widths = []
        thicks = []
        norms = []
        for k in range(7):
            t = k / 6.0
            # Start gracefully on rounded crown dome and flow forward-downward over forehead!
            ang_x = u * math.radians(50.0)
            dome_sin = math.sin(min(1.0, t * 1.45) * math.pi * 0.5)
            bx = rx * 1.04 * math.sin(ang_x) * dome_sin + x_sweep * (t ** 1.5)
            bz = crown_origin.z * (1.0 - t) + drop_z * t + math.sin(t * math.pi) * hh * 0.055
            forehead_y = -ry * 1.05 * math.sqrt(max(0.18, 1.0 - min(0.88, (bx / (rx * 1.15)) ** 2)))
            by = crown_origin.y * (1.0 - dome_sin) + (forehead_y - hh * 0.012) * dome_sin
            pts.append(Vector((bx, by, bz)))
            w = hh * (0.24 if abs(u) < 0.55 else 0.20) * (0.80 + 0.34 * math.sin(t * math.pi * 0.7)) * (1.0 - 0.58 * (t ** 1.7))
            widths.append(max(hh * 0.028, w))
            thicks.append(max(hh * 0.012, w * 0.24))
            norms.append(Vector((math.sin(ang_x) * 0.48, -0.88, 0.35 * (1 - t))).normalized())

        # Special streak highlight in bangs
        use_inner = False
        if spec.hair_inner_color is not None:
            if spec.char_id == "39_kodaiji_nogi" and i in (5,):
                use_inner = True
            elif spec.bangs == "m_bangs" and i in (2, 4):
                use_inner = True
            elif spec.char_id in ("22_tsukino_chiaki", "32_motoshima_mari", "35_sakisawa_yoi") and i in (1, 5):
                use_inner = True

        _add_hair_strand(bm, pts, widths, thicks, norms, _hair_mat_for_x(pts[-1].x, is_inner=use_inner, is_bang=True), uv_layer, tip_taper=True)

    # 3) Side Face-Framing Cheek Locks (start smoothly on rounded crown, curve over temples, zero square shelves!)
    side_len_map = {
        "short_fluffy": lm.chin_z - hh * 0.04,
        "short_bob": lm.chin_z - hh * 0.14,
        "shoulder_bob": lm.shoulder_z - hh * 0.06,
        "shoulder_long": lm.chest_z - hh * 0.05,
        "mid_back": lm.bust_z - hh * 0.08,
        "waist_long": lm.bust_z - hh * 0.14,
        "wavy_long": lm.bust_z - hh * 0.14,
    }
    side_end_z = side_len_map.get(spec.hair_length, lm.shoulder_z)
    hime_z = (lm.chin_z - hh * 0.08) if spec.bangs == "hime" else None

    for side in (1.0, -1.0):
        for layer_idx, (y_off, x_mul, is_in_layer) in enumerate(((0.0, 1.04, False), (-0.010, 0.94, True))):
            z_bot = hime_z if (hime_z is not None and layer_idx == 0) else side_end_z
            if is_in_layer and spec.hair_inner_color is None and spec.hair_length in ("short_fluffy", "short_bob"):
                continue
            pts, widths, thicks, norms = [], [], [], []
            for k in range(8):
                t = k / 7.0
                # First 35% wraps smoothly over the rounded upper cranium dome!
                if t <= 0.35:
                    phi = (t / 0.35) * math.radians(78.0)
                    z = cz + dome_rz * math.cos(phi)
                    x = side * rx * x_mul * math.sin(phi)
                    y = (-ry * 0.08 + y_off) * (1.0 - t / 0.35) + (-ry * 0.34 + y_off) * (t / 0.35)
                else:
                    td = (t - 0.35) / 0.65
                    z_temple = cz + dome_rz * math.cos(math.radians(78.0))
                    z = z_temple * (1.0 - td) + z_bot * td
                    inward_bob = -0.14 * hh * math.sin(td * math.pi * 0.85) if spec.hair_length in ("short_bob", "shoulder_bob") else 0.0
                    out_flare = 0.06 * hh * (td ** 2) if spec.hair_length == "short_fluffy" else 0.0
                    x = side * (rx * x_mul * math.sin(math.radians(78.0)) + inward_bob + out_flare)
                    y = (-ry * 0.34 + y_off) * (1.0 - td) + (-ry * 0.42 + y_off * 1.4) * td
                    if spec.hair_wave > 0.0:
                        x += side * math.sin(td * math.pi * 2.5) * hh * 0.045 * spec.hair_wave
                pts.append(Vector((x, y, z)))
                w = hh * (0.18 if not is_in_layer else 0.14) * (0.65 + 0.45 * math.sin(t * math.pi * 0.65)) * (1.0 - 0.48 * (t ** 1.6))
                widths.append(max(hh * 0.03, w))
                thicks.append(max(hh * 0.018, w * 0.40))
                norms.append(Vector((side * 0.72, -0.58, 0.38 * (1.0 - t))).normalized())

            use_bang_mat = (spec.hair_tail in ("high_ponytail", "mid_ponytail", "twintails"))
            _add_hair_strand(
                bm,
                pts,
                widths,
                thicks,
                norms,
                _hair_mat_for_x(side, is_inner=is_in_layer, is_bang=use_bang_mat),
                uv_layer,
                tip_taper=(hime_z is None or layer_idx != 0),
            )

    # 4) Main Back Hair Curtain (starts smoothly at rounded crown -> cascades over back & shoulders!)
    back_z_map = {
        "short_fluffy": lm.neck_base_z + hh * 0.02,
        "short_bob": lm.neck_base_z - hh * 0.08,
        "shoulder_bob": lm.shoulder_z - hh * 0.12,
        "shoulder_long": lm.chest_z - hh * 0.10,
        "mid_back": lm.waist_z + hh * 0.18,
        "waist_long": lm.waist_z - hh * 0.18,
        "wavy_long": lm.waist_z - hh * 0.15,
    }
    if spec.hair_tail in ("high_ponytail", "mid_ponytail", "twintails"):
        back_end_z = lm.neck_base_z + hh * 0.02
    else:
        back_end_z = back_z_map.get(spec.hair_length, lm.shoulder_z - hh * 0.10)

    n_back_locks = 15
    n_seg_b = 10
    for i in range(n_back_locks):
        frac = i / (n_back_locks - 1)
        th = math.radians(-10.0 + 200.0 * frac)
        ct = math.cos(th)
        st = math.sin(th)  # +1 at center back (+Y)

        len_mod = 1.0 + 0.07 * max(0.0, st) - 0.03 * ((i % 2) - 0.5)
        z_bot = lm.crown_z - (lm.crown_z - back_end_z) * len_mod
        z_eq = cz + hh * 0.08  # Equator transition from skull dome to hanging curtain

        pts, widths, thicks, norms = [], [], [], []
        for k in range(n_seg_b):
            t = k / (n_seg_b - 1)
            if t <= 0.34:
                # Smoothly hug lush rounded upper & occipital hair dome!
                phi = math.radians(10.0 + (t / 0.34) * 76.0)
                sp, cp = math.sin(phi), math.cos(phi)
                x = rx * 1.03 * sp * ct
                y = (ry_back if st > 0 else ry) * 1.03 * sp * st
                z = cz + dome_rz * cp
            else:
                td = (t - 0.34) / 0.66
                z = z_eq * (1.0 - td) + z_bot * td

                if z < lm.neck_base_z:
                    clear_t = min(1.0, (lm.neck_base_z - z) / max(0.08, lm.neck_base_z - lm.waist_z))
                    back_clear_y = max(ry_back * 0.96, lm.chest_ry * 1.24 + 0.028 + clear_t * 0.040)
                    side_clear_x = max(rx * 0.96, lm.shoulder_half_w * 0.92 + clear_t * 0.030)
                else:
                    back_clear_y = ry_back * 1.03
                    side_clear_x = rx * 1.03

                r_x_cur = rx * 1.03 * (1.0 - td * 0.45) + side_clear_x * (td * 0.45)
                r_y_cur = (ry_back if st > 0 else ry) * 1.03 * (1.0 - td * 0.50) + back_clear_y * (td * 0.50)

                flare = 0.0
                if spec.hair_length == "short_fluffy":
                    flare = hh * 0.13 * (td ** 2.1)
                elif spec.hair_length in ("waist_long", "wavy_long", "mid_back"):
                    flare = hh * 0.11 * (td ** 2.0)
                elif spec.hair_length in ("short_bob", "shoulder_bob"):
                    flare = hh * (0.05 * math.sin(td * math.pi) - 0.05 * (td ** 2))

                x = (r_x_cur + flare) * ct
                y = (r_y_cur + flare) * st
                if z < lm.shoulder_z + 0.03 and st > 0.15:
                    min_y = lm.chest_ry * 1.18 + 0.018 * (lm.height / 1.62)
                    if y < min_y:
                        y = min_y

                if spec.hair_wave > 0.0:
                    wave_s = math.sin(td * math.pi * 3.0 + i * 0.9) * hh * 0.065 * spec.hair_wave
                    x += wave_s * st
                    y += wave_s * 0.5

            pts.append(Vector((x, y, z)))
            w = hh * (0.25 + 0.05 * max(0.0, st)) * (0.65 + 0.42 * math.sin(t * math.pi * 0.65)) * (1.0 - 0.55 * (t ** 1.8))
            widths.append(max(hh * 0.05, w))
            thicks.append(max(hh * 0.022, w * 0.38))
            norms.append(Vector((ct, st, 0.35 * (1 - t))).normalized())

        use_nape_base = (spec.hair_tail in ("high_ponytail", "mid_ponytail", "twintails"))
        _add_hair_strand(bm, pts, widths, thicks, norms, _hair_mat_for_x(ct, is_bang=use_nape_base), uv_layer, tip_taper=True)

        if spec.hair_inner_color is not None and i in (2, 4, 7, 10, 12):
            in_pts = [Vector((p.x * 0.93, p.y * 0.92 - 0.008, p.z - hh * 0.015)) for p in pts]
            in_w = [w * 0.85 for w in widths]
            in_t = [tk * 0.80 for tk in thicks]
            _add_hair_strand(bm, in_pts, in_w, in_t, norms, mat_inner, uv_layer, tip_taper=True)

    # 5) Ponytails, Twintails & Side Braids
    if spec.hair_tail == "twintails":
        for side in (1.0, -1.0):
            anch = Vector((side * rx * 0.92, ry * 0.28, lm.crown_z - hh * 0.18))
            d_init = Vector((side * 0.82, 0.32, 0.22))
            _add_tail_bundle(
                bm, anch, d_init, length=hh * 1.95, spread=hh * 0.16, n_locks=6,
                wave=max(0.15, spec.hair_wave), mat_idx=_hair_mat_for_x(side), mat_tie=mat_tie, uv_layer=uv_layer, hh=hh,
            )
    elif spec.hair_tail == "high_ponytail":
        anch = Vector((0.0, ry * 0.88, lm.crown_z - hh * 0.14))
        d_init = Vector((0.18, 0.85, 0.42))
        _add_tail_bundle(
            bm, anch, d_init, length=hh * 2.25, spread=hh * 0.22, n_locks=8,
            wave=max(0.20, spec.hair_wave), mat_idx=mat_main, mat_tie=mat_tie, uv_layer=uv_layer, hh=hh,
        )
    elif spec.hair_tail == "mid_ponytail":
        anch = Vector((0.0, ry * 0.96, lm.head_center_z + hh * 0.08))
        d_init = Vector((0.0, 0.92, 0.10))
        _add_tail_bundle(
            bm, anch, d_init, length=hh * 1.85, spread=hh * 0.20, n_locks=7,
            wave=max(0.12, spec.hair_wave), mat_idx=mat_main, mat_tie=mat_tie, uv_layer=uv_layer, hh=hh,
        )
    elif spec.hair_tail == "low_ponytail":
        anch = Vector((0.0, ry * 0.95, lm.chin_z + hh * 0.14))
        d_init = Vector((0.0, 0.88, -0.25))
        _add_tail_bundle(
            bm, anch, d_init, length=hh * 1.35, spread=hh * 0.18, n_locks=6,
            wave=max(0.35, spec.hair_wave), mat_idx=mat_main, mat_tie=mat_tie, uv_layer=uv_layer, hh=hh,
        )
    elif spec.hair_tail == "side_ponytail":
        # Right side (-X) playful side ponytail (春日阳菜)
        anch = Vector((-rx * 0.92, ry * 0.22, lm.ear_z + hh * 0.08))
        d_init = Vector((-0.85, 0.25, 0.10))
        _add_tail_bundle(
            bm, anch, d_init, length=hh * 0.95, spread=hh * 0.12, n_locks=5,
            wave=0.15, mat_idx=mat_main, mat_tie=mat_tie, uv_layer=uv_layer, hh=hh,
        )
    elif spec.hair_tail == "side_braid":
        _add_side_braid(bm, lm, side=1.0, mat_idx=mat_main, uv_layer=uv_layer)

    # 6) Signature Ahoge (呆毛)
    if spec.ahoge:
        ax = hh * 0.12 if spec.ahoge_side == "left" else 0.0
        a_pts = [
            Vector((ax, -ry * 0.05, lm.crown_z + hh * 0.01)),
            Vector((ax + hh * 0.03, -ry * 0.04, lm.crown_z + hh * 0.14)),
            Vector((ax + hh * 0.11, -ry * 0.02, lm.crown_z + hh * 0.20)),
            Vector((ax + hh * 0.18, 0.0, lm.crown_z + hh * 0.14)),
        ]
        _add_hair_strand(
            bm,
            a_pts,
            [hh * 0.055, hh * 0.048, hh * 0.032, hh * 0.012],
            [hh * 0.028, hh * 0.024, hh * 0.016, hh * 0.008],
            [Vector((0, -1, 0.4))] * 4,
            mat_main,
            uv_layer,
            tip_taper=True,
        )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"Mesh_Hair_{spec.char_id}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    return bpy.data.objects.new(f"Hair_{spec.char_id}", mesh)
