"""Character-specific 3D accessories: glasses, cat ears, hairclips, earrings, jewelry, cardboard box, knee braces."""

import math
import bmesh
import bpy
from mathutils import Matrix, Vector

from .character_specs import CharacterSpec
from .proportions import BodyLandmarks
from .mesh_body import _add_loft, _add_tube_along_points, _add_ribbon_strip, _ensure_mat_slot
from . import materials


def _add_torus_ring(
    bm: bmesh.types.BMesh,
    center: Vector,
    normal: Vector,
    rx: float,
    rz: float,
    tube_r: float,
    mat_idx: int,
    n_major: int = 20,
    n_minor: int = 8,
    rect_power: float = 1.0,
) -> None:
    """Create a round or rounded-rectangular frame rim (used for glasses, hair bands, rings)."""
    nrm = normal.normalized()
    up = Vector((0.0, 0.0, 1.0))
    if abs(nrm.dot(up)) > 0.95:
        up = Vector((0.0, -1.0, 0.0))
    u_ax = up.cross(nrm).normalized()
    v_ax = nrm.cross(u_ax).normalized()

    # Build centerline points around loop
    c_pts: list[Vector] = []
    for i in range(n_major):
        th = 2.0 * math.pi * i / n_major
        ct = math.cos(th)
        st = math.sin(th)
        # Superellipse exponent allows crisp rounded-rectangular frames when rect_power < 1.0
        px = math.copysign(abs(ct) ** rect_power, ct) * rx
        pz = math.copysign(abs(st) ** rect_power, st) * rz
        c_pts.append(center + u_ax * px + v_ax * pz)

    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(n_major):
        p = c_pts[i]
        p_prev = c_pts[(i - 1) % n_major]
        p_next = c_pts[(i + 1) % n_major]
        tang = (p_next - p_prev).normalized()
        rad_out = tang.cross(nrm).normalized()
        ring = []
        for j in range(n_minor):
            ph = 2.0 * math.pi * j / n_minor
            pt = p + rad_out * (tube_r * math.cos(ph)) + nrm * (tube_r * math.sin(ph))
            ring.append(bm.verts.new(pt))
        rings.append(ring)

    for i in range(n_major):
        r0 = rings[i]
        r1 = rings[(i + 1) % n_major]
        for j in range(n_minor):
            jn = (j + 1) % n_minor
            try:
                f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                f.material_index = mat_idx
                f.smooth = True
            except ValueError:
                pass


def _add_glasses(
    bm: bmesh.types.BMesh,
    lm: BodyLandmarks,
    style: str,
    mats: dict[str, bpy.types.Material],
    mat_list: list[bpy.types.Material],
) -> None:
    """Build 6 distinct eyewear designs: round_thin, round_black, black_thick, red_deco, silver_rect, half_rim, double_bridge."""
    hh = lm.head_h
    y_lens = lm.eye_y - hh * 0.085
    z_lens = lm.eye_z - hh * 0.005

    mat_lens = _ensure_mat_slot(mat_list, mats["glass_lens"])
    if style in ("glasses_round_thin", "glasses_silver_rect", "glasses_double_bridge", "glasses_half_rim"):
        mat_frame = _ensure_mat_slot(mat_list, mats["metal_silver"])
    elif style == "glasses_red_deco":
        mat_frame = _ensure_mat_slot(mat_list, mats["frame_red"])
    else:
        mat_frame = _ensure_mat_slot(mat_list, mats["frame_black"])

    is_round = style in ("glasses_round_thin", "glasses_round_black", "glasses_double_bridge")
    rx = hh * (0.145 if is_round else 0.148)
    rz = hh * (0.135 if is_round else 0.098)
    tube_r = hh * (0.0085 if style in ("glasses_round_thin", "glasses_silver_rect", "glasses_double_bridge", "glasses_half_rim") else 0.0155)
    rect_p = 1.0 if is_round else 0.62

    for side in (1.0, -1.0):
        lc = Vector((side * lm.eye_x, y_lens, z_lens))
        if style == "glasses_half_rim":
            # Only top half rim (half-rim glasses for 霞沢堇)
            pts = []
            for k in range(11):
                th = math.pi * (k / 10.0)
                px = lc.x + rx * math.cos(th)
                pz = lc.z + rz * math.sin(th)
                pts.append(Vector((px, y_lens, pz)))
            _add_tube_along_points(bm, pts, [(tube_r * 1.2, tube_r * 1.2)] * len(pts), mat_frame, n_seg=6, cap_start=True, cap_end=True)
        else:
            _add_torus_ring(bm, lc, Vector((0.0, -1.0, 0.0)), rx, rz, tube_r, mat_frame, n_major=20, n_minor=6, rect_power=rect_p)

        # Thin semi-transparent glass lens disc
        cv = bm.verts.new(lc)
        l_ring = []
        for i in range(16):
            th = 2.0 * math.pi * i / 16
            ct, st = math.cos(th), math.sin(th)
            px = lc.x + math.copysign(abs(ct) ** rect_p, ct) * (rx * 0.94)
            pz = lc.z + math.copysign(abs(st) ** rect_p, st) * (rz * 0.94)
            l_ring.append(bm.verts.new(Vector((px, y_lens + 0.0005, pz))))
        for i in range(16):
            j = (i + 1) % 16
            f = bm.faces.new((cv, l_ring[j], l_ring[i]))
            f.material_index = mat_lens
            f.smooth = True

        # Temple arm extending neatly back to the top of the ear!
        t_start = Vector((side * (lm.eye_x + rx * 0.98), y_lens, z_lens + rz * 0.25))
        t_mid = Vector((side * (lm.ear_x + hh * 0.025), lm.ear_y - hh * 0.04, lm.ear_z + hh * 0.08))
        t_end = Vector((side * (lm.ear_x + hh * 0.018), lm.ear_y + hh * 0.08, lm.ear_z + hh * 0.02))
        _add_tube_along_points(bm, [t_start, t_mid, t_end], [(tube_r * 0.85, tube_r * 0.85)] * 3, mat_frame, n_seg=6, cap_end=True)

    # Nose bridge connecting left & right rims
    b_l = Vector((lm.eye_x - rx * 0.95, y_lens, z_lens + rz * 0.15))
    b_m = Vector((0.0, y_lens - hh * 0.015, z_lens + rz * 0.24))
    b_r = Vector((-(lm.eye_x - rx * 0.95), y_lens, z_lens + rz * 0.15))
    _add_tube_along_points(bm, [b_l, b_m, b_r], [(tube_r * 0.9, tube_r * 0.9)] * 3, mat_frame, n_seg=6)

    # Second upper aviator/double bridge bar (白夜花子 distinctive trait: 两个横梁!)
    if style == "glasses_double_bridge":
        b2_l = Vector((lm.eye_x - rx * 0.72, y_lens, z_lens + rz * 0.88))
        b2_m = Vector((0.0, y_lens - hh * 0.010, z_lens + rz * 0.92))
        b2_r = Vector((-(lm.eye_x - rx * 0.72), y_lens, z_lens + rz * 0.88))
        _add_tube_along_points(bm, [b2_l, b2_m, b2_r], [(tube_r * 0.85, tube_r * 0.85)] * 3, mat_frame, n_seg=6)


def _add_cardboard_box_head(
    bm: bmesh.types.BMesh,
    lm: BodyLandmarks,
    mats: dict[str, bpy.types.Material],
    mat_list: list[bpy.types.Material],
) -> None:
    """Build Cube's (九部幸子) iconic cardboard paper-bag / box head cover with cute cutout eyes & M-stripe accent!"""
    hh = lm.head_h
    mat_box = _ensure_mat_slot(mat_list, mats["cardboard"])
    mat_red = _ensure_mat_slot(mat_list, mats["cardboard_red"])
    mat_yel = _ensure_mat_slot(mat_list, mats["cardboard_yellow"])
    mat_dark = _ensure_mat_slot(mat_list, mats["frame_black"])

    bx = lm.head_w * 0.64
    by = lm.head_d * 0.64
    z0 = lm.chin_z - hh * 0.06
    z1 = lm.crown_z + hh * 0.18
    z_band = z1 - hh * 0.24

    # Main kraft-paper box body
    r_bot = [
        Vector((-bx * 1.03, -by * 1.03, z0)),
        Vector((bx * 1.03, -by * 1.03, z0)),
        Vector((bx * 1.03, by * 1.03, z0)),
        Vector((-bx * 1.03, by * 1.03, z0)),
    ]
    r_mid = [
        Vector((-bx, -by, z_band)),
        Vector((bx, -by, z_band)),
        Vector((bx, by, z_band)),
        Vector((-bx, by, z_band)),
    ]
    r_top = [
        Vector((-bx * 0.98, -by * 0.96, z1)),
        Vector((bx * 0.98, -by * 0.96, z1)),
        Vector((bx * 0.98, by * 0.96, z1)),
        Vector((-bx * 0.98, by * 0.96, z1)),
    ]
    _add_loft(bm, [r_bot, r_mid], mat_box, cap_start=False, cap_end=False, smooth=False)
    _add_loft(bm, [r_mid, r_top], mat_red, cap_start=False, cap_end=True, smooth=False)

    # Stylized golden "M" / blocky emblem on the front face (nod to `校服立绘_方块.png`!)
    fy = -by - 0.0025
    m_pts = [
        Vector((-bx * 0.56, fy, z0 + hh * 0.16)),
        Vector((-bx * 0.36, fy, z_band - hh * 0.08)),
        Vector((0.0, fy, z0 + hh * 0.36)),
        Vector((bx * 0.36, fy, z_band - hh * 0.08)),
        Vector((bx * 0.56, fy, z0 + hh * 0.16)),
    ]
    _add_ribbon_strip(bm, m_pts, [hh * 0.075] * 5, 0.003, [Vector((0, -1, 0))] * 5, mat_yel, smooth=False)

    # Two cute square cutout eye peepholes on the front so she can see!
    for side in (-1.0, 1.0):
        ex = side * bx * 0.36
        ez = lm.eye_z
        ew = hh * 0.065
        eh = hh * 0.045
        p_eye = [
            Vector((ex - ew, fy - 0.002, ez - eh)),
            Vector((ex + ew, fy - 0.002, ez - eh)),
            Vector((ex + ew, fy - 0.002, ez + eh)),
            Vector((ex - ew, fy - 0.002, ez + eh)),
        ]
        vs = [bm.verts.new(p) for p in p_eye]
        f = bm.faces.new(vs)
        f.material_index = mat_dark


def _add_cat_ears(
    bm: bmesh.types.BMesh,
    lm: BodyLandmarks,
    spec: CharacterSpec,
    mats: dict[str, bpy.types.Material],
    mat_list: list[bpy.types.Material],
) -> None:
    """Build sculpted anime cat ears perched neatly on top of the head (雨宮泣歌)."""
    hh = lm.head_h
    mat_outer = _ensure_mat_slot(mat_list, materials.get_hair_material(f"Mat_Hair_{spec.char_id}", spec.hair_color))
    mat_inner = _ensure_mat_slot(mat_list, mats["accent_pink"])

    for side in (1.0, -1.0):
        base = Vector((side * lm.head_w * 0.34, -lm.head_d * 0.02, lm.crown_z - hh * 0.06))
        tip = base + Vector((side * hh * 0.15, -hh * 0.03, hh * 0.28))
        r0 = [
            base + Vector((-side * hh * 0.08, -hh * 0.05, 0.0)),
            base + Vector((side * hh * 0.10, -hh * 0.04, -hh * 0.03)),
            base + Vector((side * hh * 0.08, hh * 0.08, -hh * 0.02)),
            base + Vector((-side * hh * 0.08, hh * 0.06, 0.0)),
        ]
        r1 = [p.lerp(tip, 0.58) for p in r0]
        _add_loft(bm, [r0, r1], mat_outer, cap_start=True, cap_end=False, smooth=True)
        # Tip pyramid
        tv = bm.verts.new(tip)
        rv = [bm.verts.new(p) for p in r1]
        for i in range(4):
            j = (i + 1) % 4
            f = bm.faces.new((tv, rv[i], rv[j]))
            f.material_index = mat_outer
            f.smooth = True

        # Cute inner pink ear triangle
        p_in = [
            base + Vector((side * hh * 0.01, -hh * 0.058, hh * 0.02)),
            base + Vector((side * hh * 0.07, -hh * 0.052, hh * 0.00)),
            tip + Vector((-side * hh * 0.02, -hh * 0.018, -hh * 0.05)),
        ]
        vs = [bm.verts.new(p) for p in p_in]
        f = bm.faces.new(vs if side > 0 else vs[::-1])
        f.material_index = mat_inner
        f.smooth = True


def build_accessories_mesh(
    spec: CharacterSpec,
    lm: BodyLandmarks,
    mats: dict[str, bpy.types.Material],
) -> tuple[bpy.types.Object | None, dict[int, str]]:
    """Build all character-specific accessories into a single clean object plus per-vertex bone binding tags."""
    if not spec.accessories:
        return None, {}

    bm = bmesh.new()
    mat_list: list[bpy.types.Material] = []
    # Track which bone each vertex belongs to ('head', 'chest', 'forearm.L', 'hand.L', 'shin.L', 'shin.R')
    vert_bone_by_v: dict = {}

    hh = lm.head_h
    s = lm.height / 1.62

    def _tag_new_verts(prev_count: int, bone_name: str) -> None:
        bm.verts.ensure_lookup_table()
        for k in range(prev_count, len(bm.verts)):
            vert_bone_by_v[bm.verts[k]] = bone_name

    for tag in spec.accessories:
        v_start = len(bm.verts)

        if tag.startswith("glasses_"):
            _add_glasses(bm, lm, tag, mats, mat_list)
            _tag_new_verts(v_start, "head")

        elif tag == "cardboard_box_head":
            _add_cardboard_box_head(bm, lm, mats, mat_list)
            _tag_new_verts(v_start, "head")

        elif tag == "cat_ears_blue":
            _add_cat_ears(bm, lm, spec, mats, mat_list)
            _tag_new_verts(v_start, "head")

        elif tag in ("clip_white_bird_r", "clip_bronze_bird_r"):
            # Cute stylized bird hairclip on right temple (-X) (春日阳菜 / 若岛春菜)
            m_clip = _ensure_mat_slot(mat_list, mats["uniform_white"] if "white" in tag else mats["metal_bronze"])
            m_beak = _ensure_mat_slot(mat_list, mats["accent_yellow"])
            bc = Vector((-lm.head_w * 0.45, -lm.head_d * 0.28, lm.brow_z + hh * 0.14))
            # Bird body oval
            _add_tube_along_points(
                bm,
                [bc + Vector((-hh * 0.05, 0, -hh * 0.02)), bc, bc + Vector((hh * 0.06, -hh * 0.01, hh * 0.02))],
                [(hh * 0.022, hh * 0.015), (hh * 0.048, hh * 0.030), (hh * 0.036, hh * 0.022)],
                m_clip,
                n_seg=10,
                cap_start=True,
                cap_end=True,
            )
            # Little yellow beak
            _add_tube_along_points(
                bm,
                [bc + Vector((hh * 0.07, -hh * 0.01, hh * 0.02)), bc + Vector((hh * 0.12, -hh * 0.015, hh * 0.01))],
                [(hh * 0.016, hh * 0.012), (hh * 0.002, hh * 0.002)],
                m_beak,
                n_seg=6,
                cap_end=True,
            )
            _tag_new_verts(v_start, "head")

        elif tag == "clip_bandaid_l":
            # Cute paired cyan/pastel band-aid hairclips on left temple (+X) (森暮薯 / 土豆)
            m_clip = _ensure_mat_slot(mat_list, mats["accent_cyan"])
            for dz in (0.0, hh * 0.055):
                c0 = Vector((lm.head_w * 0.34, -lm.head_d * 0.40, lm.brow_z + hh * 0.12 + dz))
                c1 = Vector((lm.head_w * 0.50, -lm.head_d * 0.25, lm.brow_z + hh * 0.15 + dz))
                _add_ribbon_strip(bm, [c0, c1], [hh * 0.032, hh * 0.032], hh * 0.012, [Vector((0.4, -0.9, 0.1))] * 2, m_clip)
            _tag_new_verts(v_start, "head")

        elif tag == "clips_two_black_r":
            # Two signature black hairpins on right side (-X) (二阶堂汐)
            m_pin = _ensure_mat_slot(mat_list, mats["frame_black"])
            for dz in (0.0, hh * 0.048):
                c0 = Vector((-lm.head_w * 0.36, -lm.head_d * 0.38, lm.brow_z + hh * 0.10 + dz))
                c1 = Vector((-lm.head_w * 0.52, -lm.head_d * 0.20, lm.brow_z + hh * 0.13 + dz))
                _add_ribbon_strip(bm, [c0, c1], [hh * 0.020, hh * 0.020], hh * 0.008, [Vector((-0.4, -0.9, 0.1))] * 2, m_pin)
            _tag_new_verts(v_start, "head")

        elif tag == "clip_snowflake_l":
            # Silver snowflake metal hairclip on left (+X) (山内潮)
            m_sil = _ensure_mat_slot(mat_list, mats["metal_silver"])
            sc = Vector((lm.head_w * 0.42, -lm.head_d * 0.34, lm.brow_z + hh * 0.16))
            for k in range(3):
                a = math.radians(k * 60.0)
                d = Vector((math.cos(a) * hh * 0.065, 0.0, math.sin(a) * hh * 0.065))
                _add_tube_along_points(bm, [sc - d, sc + d], [(hh * 0.008, hh * 0.008)] * 2, m_sil, n_seg=6, cap_start=True, cap_end=True)
            _tag_new_verts(v_start, "head")

        elif tag == "clip_stars_colorful":
            # Colorful star hairpins near hair roots (禾祺弦溯)
            cols = [mats["accent_yellow"], mats["accent_pink"], mats["accent_cyan"]]
            for idx, m_ref in enumerate(cols):
                m_st = _ensure_mat_slot(mat_list, m_ref)
                sc = Vector((lm.head_w * (0.28 + idx * 0.09), -lm.head_d * (0.42 - idx * 0.06), lm.brow_z + hh * (0.22 - idx * 0.04)))
                _add_torus_ring(bm, sc, Vector((0.4, -0.9, 0.2)), hh * 0.032, hh * 0.032, hh * 0.012, m_st, n_major=5, n_minor=4)
            _tag_new_verts(v_start, "head")

        elif tag == "clip_white_ornament_l":
            # Minimalist white constructivist hair ornament on left (+X) (霞沢堇)
            m_w = _ensure_mat_slot(mat_list, mats["uniform_white"])
            c0 = Vector((lm.head_w * 0.44, -lm.head_d * 0.28, lm.brow_z + hh * 0.14))
            c1 = Vector((lm.head_w * 0.54, -lm.head_d * 0.08, lm.brow_z + hh * 0.18))
            _add_ribbon_strip(bm, [c0, c1], [hh * 0.042, hh * 0.026], hh * 0.014, [Vector((0.6, -0.8, 0.1))] * 2, m_w, smooth=False)
            _tag_new_verts(v_start, "head")

        elif tag == "hair_floral_accent":
            # Delicate floral & leaf accents on the white half (-X) of 若岛春菜's hair
            m_fl = _ensure_mat_slot(mat_list, mats["accent_pink"])
            m_lf = _ensure_mat_slot(mat_list, mats["accent_green"])
            for k in range(3):
                fc = Vector((-lm.head_w * 0.52, -lm.head_d * 0.08 + k * hh * 0.10, lm.ear_z + hh * (0.14 - k * 0.16)))
                _add_torus_ring(bm, fc, Vector((-0.8, -0.5, 0.1)), hh * 0.034, hh * 0.034, hh * 0.014, m_fl, n_major=6, n_minor=5)
                _add_ribbon_strip(
                    bm, [fc, fc + Vector((-hh * 0.02, hh * 0.04, -hh * 0.05))],
                    [hh * 0.028, hh * 0.008], hh * 0.008, [Vector((-1, 0, 0))] * 2, m_lf,
                )
            _tag_new_verts(v_start, "head")

        elif tag == "bow_red_braid_l":
            # Cute red bow at the bottom of 藤原慧晴's left side braid
            m_red = _ensure_mat_slot(mat_list, mats["accent_red"])
            bc = Vector((lm.shoulder_half_w * 0.62, -lm.chest_ry * 0.78, lm.bust_z - hh * 0.10))
            for sx in (-1.0, 1.0):
                _add_ribbon_strip(
                    bm, [bc, bc + Vector((sx * hh * 0.12, -hh * 0.01, hh * 0.04)), bc + Vector((sx * hh * 0.10, -hh * 0.01, -hh * 0.05))],
                    [hh * 0.028, hh * 0.065, hh * 0.024], hh * 0.012, [Vector((0, -1, 0))] * 3, m_red,
                )
            _tag_new_verts(v_start, "chest")

        elif tag == "hair_ribbons_pink":
            # Twin pink ribbons at twintail bases (星野美由)
            m_pk = _ensure_mat_slot(mat_list, mats["accent_pink"])
            for side in (1.0, -1.0):
                rc = Vector((side * lm.head_w * 0.50, lm.head_d * 0.14, lm.crown_z - hh * 0.16))
                _add_ribbon_strip(
                    bm, [rc, rc + Vector((side * hh * 0.12, 0.0, hh * 0.08))],
                    [hh * 0.035, hh * 0.075], hh * 0.012, [Vector((0, -1, 0.2))] * 2, m_pk,
                )
                _add_ribbon_strip(
                    bm, [rc, rc + Vector((side * hh * 0.10, hh * 0.03, -hh * 0.18))],
                    [hh * 0.035, hh * 0.022], hh * 0.010, [Vector((0, -1, 0))] * 2, m_pk,
                )
            _tag_new_verts(v_start, "head")

        elif tag == "long_white_ribbons":
            # Two signature ultra-long slender trailing white hair ribbons from back of head (鹭沢宵)
            m_w = _ensure_mat_slot(mat_list, mats["uniform_white"])
            for side in (1.0, -1.0):
                r_pts = [
                    Vector((side * hh * 0.10, lm.head_d * 0.56, lm.ear_z)),
                    Vector((side * hh * 0.18, lm.chest_ry * 1.32, lm.shoulder_z)),
                    Vector((side * hh * 0.22, lm.chest_ry * 1.44, lm.waist_z)),
                    Vector((side * hh * 0.26, lm.hip_ry * 1.52, lm.crotch_z)),
                ]
                _add_ribbon_strip(bm, r_pts, [hh * 0.045, hh * 0.042, hh * 0.038, hh * 0.025], hh * 0.008, [Vector((0, 1, 0))] * 4, m_w)
            _tag_new_verts(v_start, "head")

        elif tag == "earring_silver_rect_r":
            # Right ear (-X) small silver rectangular metal pendant earring (小岛白白 / 鹭沢宵)
            m_sil = _ensure_mat_slot(mat_list, mats["metal_silver"])
            ec = Vector((-lm.ear_x - hh * 0.042, lm.ear_y - hh * 0.01, lm.ear_z - hh * 0.075))
            _add_ribbon_strip(
                bm, [ec, ec - Vector((0, 0, hh * 0.095))],
                [hh * 0.028, hh * 0.028], hh * 0.010, [Vector((0, -1, 0))] * 2, m_sil, smooth=False,
            )
            _tag_new_verts(v_start, "head")

        elif tag == "earring_bullet_r":
            # Right ear (-X) brass/gold bullet stud earring (石坂小南)
            m_g = _ensure_mat_slot(mat_list, mats["metal_gold"])
            ec = Vector((-lm.ear_x - hh * 0.045, lm.ear_y - hh * 0.01, lm.ear_z - hh * 0.068))
            _add_tube_along_points(
                bm,
                [ec, ec - Vector((0, 0, hh * 0.065)), ec - Vector((0, 0, hh * 0.095))],
                [(hh * 0.016, hh * 0.016), (hh * 0.016, hh * 0.016), (hh * 0.003, hh * 0.003)],
                m_g, n_seg=8, cap_start=True, cap_end=True,
            )
            _tag_new_verts(v_start, "head")

        elif tag == "earrings_white_flower":
            # Paired white flower stud earrings (葉山一色, matching `校服立绘_Lu.png`!)
            m_w = _ensure_mat_slot(mat_list, mats["uniform_white"])
            for side in (1.0, -1.0):
                ec = Vector((side * (lm.ear_x + hh * 0.045), lm.ear_y - hh * 0.015, lm.ear_z - hh * 0.055))
                _add_torus_ring(bm, ec, Vector((side * 0.6, -0.8, 0.0)), hh * 0.032, hh * 0.032, hh * 0.014, m_w, n_major=6, n_minor=5)
            _tag_new_verts(v_start, "head")

        elif tag == "earpiece_gold_r":
            # Pale-gold single-ear Bluetooth/monitor earpiece on right ear (-X) (高台寺晚禾)
            m_g = _ensure_mat_slot(mat_list, mats["metal_gold"])
            ec = Vector((-lm.ear_x - hh * 0.045, lm.ear_y - hh * 0.01, lm.ear_z))
            _add_torus_ring(bm, ec, Vector((-1.0, 0.0, 0.0)), hh * 0.065, hh * 0.085, hh * 0.018, m_g, n_major=14, n_minor=6)
            _tag_new_verts(v_start, "head")

        elif tag == "necklace_green_leaf":
            # Silver necklace with emerald-green leaf pendant (高台寺晚禾)
            m_sil = _ensure_mat_slot(mat_list, mats["metal_silver"])
            m_grn = _ensure_mat_slot(mat_list, mats["accent_green"])
            ch_pts = []
            for k in range(13):
                th = -math.pi * 0.85 + (math.pi * 1.70) * (k / 12.0)
                px = (lm.neck_r * 1.18) * math.sin(th)
                py = -(lm.neck_r * 1.25) * math.cos(th)
                pz = lm.neck_base_z + 0.008 * s - 0.022 * s * max(0.0, math.cos(th))
                ch_pts.append(Vector((px, py, pz)))
            _add_tube_along_points(bm, ch_pts, [(0.003 * s, 0.003 * s)] * len(ch_pts), m_sil, n_seg=6)
            # Emerald leaf pendant at front center
            pc = Vector((0.0, -lm.neck_r * 1.32, lm.neck_base_z - 0.022 * s))
            _add_ribbon_strip(
                bm, [pc, pc - Vector((0, 0.003 * s, 0.016 * s)), pc - Vector((0, 0.002 * s, 0.032 * s))],
                [0.005 * s, 0.018 * s, 0.003 * s], 0.005 * s, [Vector((0, -1, 0))] * 3, m_grn,
            )
            _tag_new_verts(v_start, "chest")

        elif tag == "choker_gold_badge":
            # Golden neck choker with mini tokusatsu hero badge (禾祺弦溯)
            m_g = _ensure_mat_slot(mat_list, mats["metal_gold"])
            m_red = _ensure_mat_slot(mat_list, mats["accent_red"])
            _add_torus_ring(
                bm, Vector((0.0, 0.0, lm.neck_base_z + 0.015 * s)), Vector((0.0, 0.0, 1.0)),
                lm.neck_r * 1.12, lm.neck_r * 1.15, 0.005 * s, m_g, n_major=18, n_minor=6,
            )
            bc = Vector((0.0, -lm.neck_r * 1.22, lm.neck_base_z + 0.002 * s))
            _add_torus_ring(bm, bc, Vector((0.0, -1.0, 0.0)), 0.014 * s, 0.014 * s, 0.005 * s, m_red, n_major=6, n_minor=5)
            _tag_new_verts(v_start, "chest")

        elif tag == "ring_black_titanium_l":
            # Black titanium ring on left (+X) index finger (神奈川彩云)
            m_blk = _ensure_mat_slot(mat_list, mats["frame_black"])
            axis = (lm.hand_tip_l - lm.wrist_pt_l).normalized()
            palm_in = Vector((-0.72, -0.45, -0.52)).normalized()
            palm_w_dir = axis.cross(palm_in).normalized()
            r_center = lm.wrist_pt_l + axis * (lm.hand_len * 0.62) - palm_w_dir * (0.016 * s)
            _add_torus_ring(bm, r_center, axis, 0.0062 * s, 0.0062 * s, 0.0022 * s, m_blk, n_major=10, n_minor=5)
            _tag_new_verts(v_start, "hand.L")

        elif tag == "smartwatch_l":
            # Military-style smartwatch on left (+X) wrist (石坂小南)
            m_blk = _ensure_mat_slot(mat_list, mats["frame_black"])
            m_scr = _ensure_mat_slot(mat_list, mats["robot_visor"])
            axis = (lm.wrist_pt_l - lm.elbow_pt_l).normalized()
            wc = lm.wrist_pt_l - axis * (0.018 * s)
            _add_torus_ring(bm, wc, axis, 0.025 * s, 0.022 * s, 0.005 * s, m_blk, n_major=14, n_minor=5)
            # Small glowing watch face
            _add_ribbon_strip(
                bm, [wc + Vector((0, -0.024 * s, 0.010 * s)), wc + Vector((0, -0.024 * s, -0.010 * s))],
                [0.018 * s, 0.018 * s], 0.006 * s, [Vector((0, -1, 0))] * 2, m_scr, smooth=False,
            )
            _tag_new_verts(v_start, "forearm.L")

        elif tag == "knee_brace_both":
            # Tactical dark support knee braces (鶴見不由美 old knee injury!)
            m_br = _ensure_mat_slot(mat_list, mats["teacher_charcoal"])
            m_str = _ensure_mat_slot(mat_list, mats["metal_silver"])
            for side, bname in ((1.0, "shin.L"), (-1.0, "shin.R")):
                v_sub = len(bm.verts)
                kc = Vector((side * lm.leg_x, -0.003 * s, lm.knee_z))
                _add_torus_ring(bm, kc, Vector((0, 0, 1)), 0.049 * s, 0.051 * s, 0.016 * s, m_br, n_major=16, n_minor=6)
                _add_torus_ring(bm, kc + Vector((0, 0, 0.018 * s)), Vector((0, 0, 1)), 0.051 * s, 0.053 * s, 0.004 * s, m_str, n_major=16, n_minor=5)
                _tag_new_verts(v_sub, bname)

    bm.verts.ensure_lookup_table()
    idx_bone_map = {idx: vert_bone_by_v.get(v, "head") for idx, v in enumerate(bm.verts)}

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"Mesh_Acc_{spec.char_id}")
    bm.to_mesh(mesh)
    bm.free()
    for m in mat_list:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(f"Acc_{spec.char_id}", mesh)
    return obj, idx_bone_map
