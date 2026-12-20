"""
vroid_hair_engine.py
--------------------
Lush, multi-layer, reference-accurate volumetric anime hair engine fitted cleanly
to VRoid Studio's N00 head/face/ear anatomy.

Solves all three visual requirements:
1. TRUE TWO-SIDED INNER-DYE (内挑染): Every sculpted hair ribbon has a 4-sided
   diamond cross-section where the OUTER faces (away from head) use Material 0
   (outer hair color B / ombre) and the INNER faces (facing head/neck) use
   Material 1 (inner-dye color A) — PLUS a dedicated lush inner-dye sub-curtain
   tucked naturally behind the ears & nape!
2. FULL ANIME HAIR VOLUME (ZERO BALDNESS / FULL BACK HAIR): Multi-tier dense
   overlapping sculpted hair curtains wrapping 360 degrees around the crown,
   temples, ears, and back of the head (36–56 overlapping ribbons) with natural
   crown lift and smooth head-following flow.
3. REFERENCE-ACCURATE SILHOUETTES: Tailored modes matching the 35 3-view sheets
   (waist_long, wavy_long, mid_back, shoulder_long, shoulder_bob, fluffy_wavy_bob,
   jellyfish_bob, short_bob, short_fluffy, outward-flipped tips, twin-tails,
   high/mid/low/side ponytails, side braids, hime sidelocks, and ahoge).
"""
import math
import bpy
import bmesh
from mathutils import Vector

from .character_specs import CharacterSpec

# VRoid N00 Head geometric reference (Blender RH, unscaled 165.2cm)
# Head mesh: x=[-0.091, +0.091], y=[-0.014, +0.134], z=[1.455, 1.652]
# Face mesh: x=[-0.096, +0.096], y=[-0.090, +0.033], z=[1.409, 1.645]
# Eyes: z ~ 1.519, Eyebrows: z ~ 1.550, Chin: z ~ 1.410, Crown top: z ~ 1.652
HEAD_CX = 0.0
HEAD_CY = 0.018    # slightly back of face center (Blender +Y is back!)
HEAD_CZ = 1.545
HEAD_RX = 0.095
HEAD_RY = 0.112
HEAD_RZ = 0.112


def _add_ribbon_strand(
    bm: bmesh.types.BMesh,
    uv_layer,
    pts: list[tuple[float, float, float]],
    normals: list[tuple[float, float, float]],
    half_widths: list[float],
    thicknesses: list[float],
    mat_outer: int = 0,
    mat_inner: int = 0,
    sx: float = 1.0,
    sy: float = 1.0,
    sz: float = 1.0,
    taper_tip: bool = True,
):
    """
    Build a smooth, volumetric 4-sided diamond anime hair strand along `pts`.
    - Faces j=0, 1 (outer ridge facing +normal) receive `mat_outer` (Color B)
    - Faces j=2, 3 (inner underside facing -normal) receive `mat_inner` (Color A for true inner-dye!)
    - UV v runs 1.0 (root) -> 0.0 (tip) for smooth ombre/dip-dye textures!
    """
    m = len(pts)
    if m < 2:
        return

    # 4-point arched diamond cross-section: (-side, +out, +side, -in)
    profile = [
        (-1.0,  0.0),
        ( 0.0,  1.0),
        ( 1.0,  0.0),
        ( 0.0, -0.55),
    ]
    u_coords = [0.08, 0.50, 0.92, 0.50]

    scaled_pts = [Vector((p[0] * sx, p[1] * sy, p[2] * sz)) for p in pts]
    scaled_nrms = [Vector((n[0], n[1], n[2])) for n in normals]

    rings = []
    for i in range(m):
        t = i / float(m - 1)
        if i == 0:
            tang = scaled_pts[1] - scaled_pts[0]
        elif i == m - 1:
            tang = scaled_pts[-1] - scaled_pts[-2]
        else:
            tang = scaled_pts[i + 1] - scaled_pts[i - 1]
        if tang.length < 1e-6:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()

        nrm = scaled_nrms[i]
        nrm = nrm - tang * nrm.dot(tang)
        if nrm.length < 1e-5:
            hc = Vector((HEAD_CX * sx, HEAD_CY * sy, HEAD_CZ * sz))
            nrm = scaled_pts[i] - hc
            nrm = nrm - tang * nrm.dot(tang)
        nrm.normalize()

        side = tang.cross(nrm)
        if side.length < 1e-5:
            side = Vector((1.0, 0.0, 0.0))
        else:
            side.normalize()

        hw = half_widths[i] * sx
        ht = thicknesses[i] * sx
        if taper_tip and i == m - 1:
            hw = max(0.0012 * sx, hw * 0.14)
            ht = max(0.0008 * sx, ht * 0.18)

        ring = []
        for pu, pv in profile:
            co = scaled_pts[i] + side * (pu * hw) + nrm * (pv * ht)
            ring.append(bm.verts.new(co))
        rings.append((ring, t))

    for i in range(m - 1):
        r0, t0 = rings[i]
        r1, t1 = rings[i + 1]
        v0 = 1.0 - t0
        v1 = 1.0 - t1
        for j in range(4):
            jn = (j + 1) % 4
            try:
                f = bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
                f.smooth = True
                # Outer 2 faces (j=0,1) -> mat_outer; Inner 2 faces (j=2,3) -> mat_inner!
                f.material_index = mat_outer if j in (0, 1) else mat_inner
                uvs = [
                    (u_coords[j], v0),
                    (u_coords[j], v1),
                    (u_coords[jn], v1),
                    (u_coords[jn], v0),
                ]
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    # Cap root & tip cleanly
    try:
        f_tip = bm.faces.new(rings[-1][0])
        f_tip.smooth = True
        f_tip.material_index = mat_outer
    except ValueError:
        pass


def _make_curtain_strand(
    az_deg: float,
    z_end: float,
    n_seg: int,
    crown_lift: float,
    radius_pad: float,
    wave_amp: float = 0.0,
    wave_freq: float = 2.0,
    wave_phase: float = 0.0,
    curl_in: float = 0.0,
    tip_flip: float = 0.0,
    shoulder_drape: bool = True,
    root_z_start: float = 1.662,
):
    """
    Generate a smooth, skull-hugging -> gracefully draping anime hair strand
    at azimuth `az_deg` (0 = front -Y, +90 = char Left +X, ±180 = straight Back +Y).
    """
    rad = math.radians(az_deg)
    # Direction on horizontal plane: 0 deg = (0, -1), +90 deg = (+1, 0), 180 deg = (0, +1)
    dx = math.sin(rad)
    dy = -math.cos(rad)
    abs_az = abs(az_deg)

    # Slight natural part offset at top of crown
    root_x = dx * 0.014
    root_y = HEAD_CY + dy * 0.016
    root_z = root_z_start + crown_lift

    # Radial extent around head oval at temple/ear level
    rx = HEAD_RX + radius_pad
    ry = HEAD_RY + radius_pad
    # Slightly fuller volume at back of head for lush anime silhouette
    back_fac = max(0.0, (abs_az - 70.0) / 110.0)
    ry += 0.012 * back_fac
    rx += 0.006 * (1.0 - abs(abs_az - 90.0) / 90.0)

    pts = []
    nrms = []
    z_mid = 1.540
    z_jaw = 1.425
    # Silky-smooth 6-segment circular/elliptical crown dome arc (ZERO polygonal corner at top!)
    n_dome = max(5, n_seg // 2)
    n_drop = max(3, n_seg - n_dome)

    for i in range(n_dome):
        u = i / float(n_dome)
        ang = u * (math.pi * 0.50)  # 0 at crown top -> pi/2 at head equator (smooth vertical tangent!)
        s_a = math.sin(ang)
        c_a = math.cos(ang)
        z = HEAD_CZ + (root_z - HEAD_CZ) * c_a
        x = root_x * (1.0 - s_a) + dx * rx * s_a
        y = HEAD_CY + (root_y - HEAD_CY) * (1.0 - s_a) + dy * ry * s_a
        pts.append((x, y, z))
        nrms.append((dx * s_a, dy * s_a, max(0.08, c_a)))

    for j in range(n_drop):
        u = j / float(max(1, n_drop - 1))
        z = HEAD_CZ * (1.0 - u) + z_end * u

        r_scale = 1.0
        if z < z_jaw and curl_in > 0.0:
            u_c = min(1.0, (z_jaw - z) / max(0.04, z_jaw - z_end))
            r_scale -= curl_in * (u_c ** 1.6)

        if shoulder_drape and z < 1.38:
            u_s = min(1.0, (1.38 - z) / 0.25)
            r_scale += 0.14 * u_s

        if tip_flip > 0.0 and u > 0.58:
            uf = (u - 0.58) / 0.42
            r_scale += tip_flip * (uf ** 1.65)

        w_rad = 0.0
        w_tan = 0.0
        if wave_amp > 0.0:
            env = math.sin(u * math.pi) ** 0.7 if u < 0.85 else 1.0
            w_rad = wave_amp * math.sin(u * math.pi * wave_freq + wave_phase) * env
            w_tan = wave_amp * 0.55 * math.cos(u * math.pi * wave_freq + wave_phase) * env

        tx, ty = -dy, dx
        x = dx * (rx * r_scale + w_rad) + tx * w_tan
        y = HEAD_CY + dy * (ry * r_scale + w_rad) + ty * w_tan

        if shoulder_drape and dy > 0.10 and z < 1.39:
            u_bk = min(1.0, (1.39 - z) / 0.18)
            y += 0.032 * dy * u_bk
            if z < 1.18:
                u_lo = min(1.0, (1.18 - z) / 0.25)
                y -= 0.012 * dy * u_lo

        pts.append((x, y, z))
        nrms.append((dx, dy, 0.06))

    return pts, nrms


def _build_tail_bundle(
    bm,
    uv_layer,
    anchor: tuple[float, float, float],
    dir_out: tuple[float, float, float],
    length: float,
    n_strands: int,
    spread_rad: float,
    curl_x: float,
    tip_flare: float,
    wave_amp: float,
    mat_outer: int,
    mat_inner: int,
    sx: float,
    sy: float,
    sz: float,
    tie_mat_idx: int = -1,
):
    """Build a lush multi-strand volumetric ponytail / twin-tail / side-tail bundle."""
    ax, ay, az = anchor
    ox, oy, oz = dir_out
    olen = math.hypot(ox, oy, oz) or 1.0
    ox, oy, oz = ox / olen, oy / olen, oz / olen

    # Hair tie ring at anchor
    if tie_mat_idx >= 0:
        tie_bm_verts = []
        n_ring = 10
        r_tie = 0.017 * sx
        for k in range(n_ring):
            a = 2.0 * math.pi * k / n_ring
            v = bm.verts.new((
                ax * sx + math.cos(a) * r_tie,
                ay * sy + math.sin(a) * r_tie * 0.7,
                az * sz + math.sin(a) * r_tie * 0.7,
            ))
            tie_bm_verts.append(v)
        # Quick torus-like sphere tie
        from mathutils import Matrix
        tm = Matrix.Translation((ax * sx, ay * sy, az * sz)) @ Matrix.Diagonal((0.020 * sx, 0.018 * sy, 0.018 * sz, 1.0))
        ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=tm)
        for v in ret["verts"]:
            for f in v.link_faces:
                f.smooth = True
                f.material_index = tie_mat_idx
        for v in tie_bm_verts:
            if v.is_valid:
                bm.verts.remove(v)

    n_seg = 11
    for s in range(n_strands):
        ang = 2.0 * math.pi * s / float(n_strands)
        ring_r = 0.010 + (0.008 if s % 2 == 0 else 0.003)
        rx_off = math.cos(ang) * ring_r
        ry_off = math.sin(ang) * ring_r

        pts = []
        nrms = []
        hws = []
        hts = []
        for i in range(n_seg):
            t = i / float(n_seg - 1)
            # Graceful arch outward from tie, then drape down with gravity
            arch = math.sin(t * math.pi * 0.72)
            spread = spread_rad * (0.35 + 1.15 * math.sin(t * math.pi * 0.85))
            x = ax + ox * (0.045 * arch + 0.025 * t) + rx_off * (1.0 + spread * 2.5) + curl_x * (t ** 2)
            y = ay + oy * (0.055 * arch + 0.035 * t) + ry_off * (1.0 + spread * 2.5)
            z = az + oz * (0.045 * arch) - length * (t ** 1.15)
            if tip_flare != 0.0 and t > 0.65:
                uf = (t - 0.65) / 0.35
                x += tip_flare * (1.0 if ox >= 0 else -1.0) * (uf ** 1.5)
                y += abs(tip_flare) * 0.4 * (uf ** 1.5)
            if wave_amp > 0.0:
                x += wave_amp * math.sin(t * 7.5 + s)
                y += wave_amp * 0.7 * math.cos(t * 6.0 + s)

            pts.append((x, y, z))
            # Outward normal from bundle centerline
            nx = math.cos(ang) * 0.8 + ox * 0.3
            ny = math.sin(ang) * 0.8 + oy * 0.3
            nrms.append((nx, ny, 0.1))
            w_env = (0.45 + 0.75 * math.sin(t * math.pi * 0.75)) * (1.0 - 0.82 * (t ** 1.8))
            hws.append(max(0.004, 0.019 * w_env))
            hts.append(max(0.003, 0.011 * w_env))

        _add_ribbon_strand(bm, uv_layer, pts, nrms, hws, hts, mat_outer, mat_inner, sx, sy, sz)


def _build_side_braid(bm, uv_layer, side: float, mat_idx: int, sx: float, sy: float, sz: float):
    """Sculpted anime braided accent hanging beside cheek/shoulder (藤原慧晴)."""
    from mathutils import Matrix
    n_links = 10
    for i in range(n_links):
        t = i / float(n_links - 1)
        x = side * (0.095 + 0.008 * t + (0.004 if i % 2 == 0 else -0.004))
        y = -0.048 - 0.015 * t
        z = 1.505 - 0.195 * t
        r = 0.011 * (1.0 - 0.35 * t)
        m = Matrix.Translation((x * sx, y * sy, z * sz)) @ Matrix.Diagonal((r * sx, r * 0.9 * sy, r * 1.35 * sz, 1.0))
        ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=m)
        for v in ret["verts"]:
            for f in v.link_faces:
                f.smooth = True
                f.material_index = mat_idx


def build_volumetric_hair(
    spec: CharacterSpec,
    prefix: str,
    col,
    arm_obj,
    hair_outer_mat,
    hair_inner_mat=None,
    hair_split_mat=None,
    hair_base_solid_mat=None,
    sx: float = 1.0,
    sy: float = 1.0,
    sz: float = 1.0,
):
    """
    Build a lush, zero-gap, multi-tier volumetric anime hair mesh tailored to
    `spec`'s exact 3-view turnaround sheet with true per-strand two-sided inner-dye!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Material slots:
    # 0 = hair_outer_mat (Color B / ombre B->tip)
    # 1 = hair_inner_mat (Color A inner-dye / highlight) OR hair_split_mat (half-and-half)
    # Optional solid base mat for pure-colored bangs/scalp when tails have ombre tips (千星爱空, 星野美由)!
    mats = [hair_outer_mat]
    has_inner = (spec.hair_inner_color is not None and hair_inner_mat is not None)
    has_split = (spec.hair_split_color is not None and hair_split_mat is not None)

    inner_idx = 0
    split_idx = 0
    if has_split:
        split_idx = len(mats)
        mats.append(hair_split_mat)
    elif has_inner:
        inner_idx = len(mats)
        mats.append(hair_inner_mat)

    solid_idx = 0
    if hair_base_solid_mat is not None:
        solid_idx = len(mats)
        mats.append(hair_base_solid_mat)

    tie_idx = -1
    if spec.hair_tail in ("twintails", "twintails_short", "high_ponytail", "mid_ponytail", "low_ponytail", "side_ponytail"):
        tie_idx = len(mats)
        tie_col = (0.94, 0.42, 0.64) if "hair_ribbons_pink" in spec.accessories else (0.14, 0.16, 0.24)
        tmat = bpy.data.materials.new(f"{prefix}_HairTie")
        tmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*tie_col, 1.0)
        tmat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.55
        mats.append(tmat)

    def pick_mats(az_deg: float, force_inner: bool = False):
        if has_split:
            m = split_idx if az_deg < 0.0 else 0
            return m, m
        if force_inner and has_inner:
            return inner_idx, inner_idx
        return 0, (inner_idx if has_inner else 0)

    # -------------------------------------------------------------------------
    # 1. DETERMINE EXACT SILHOUETTE PARAMETERS FROM SPEC & 3-VIEW
    # -------------------------------------------------------------------------
    hl = spec.hair_length
    tip_flip_flag = getattr(spec, "hair_tip_flip", False)
    is_gathered_back = spec.hair_tail in ("twintails", "twintails_short", "high_ponytail", "mid_ponytail", "low_ponytail")

    if is_gathered_back:
        # Clean full rounded gathered scalp + nape hair (covers ENTIRE back of head, zero baldness!)
        z_back = 1.435
        n_outer = 28
        crown_lift = 0.018
        curl_in = 0.14
        tip_flip = 0.0
        wave_amp = 0.002
        shoulder_drape = False
    elif hl == "waist_long":
        z_back = 1.00
        n_outer = 34
        crown_lift = 0.022
        curl_in = 0.0
        tip_flip = 0.0
        wave_amp = spec.hair_wave * 0.014
        shoulder_drape = True
    elif hl == "wavy_long":
        z_back = 1.04
        n_outer = 34
        crown_lift = 0.024
        curl_in = 0.0
        tip_flip = 0.0
        wave_amp = max(0.016, spec.hair_wave * 0.028)
        shoulder_drape = True
    elif hl == "mid_back":
        z_back = 1.16
        n_outer = 32
        crown_lift = 0.020
        curl_in = 0.0
        tip_flip = 0.0
        wave_amp = spec.hair_wave * 0.012
        shoulder_drape = True
    elif hl == "shoulder_long":
        z_back = 1.31
        n_outer = 32
        crown_lift = 0.022
        curl_in = 0.08 if not tip_flip_flag else 0.0
        tip_flip = 0.24 if tip_flip_flag else 0.0
        wave_amp = spec.hair_wave * 0.014
        shoulder_drape = True
    elif hl == "fluffy_wavy_bob":
        # 禾祺弦溯: extra-fluffy buoyant wavy shoulder bob!
        z_back = 1.355
        n_outer = 34
        crown_lift = 0.028
        curl_in = 0.0
        tip_flip = 0.26
        wave_amp = 0.019
        shoulder_drape = False
    elif hl == "shoulder_bob":
        z_back = 1.355
        n_outer = 32
        crown_lift = 0.022
        curl_in = 0.16 if not tip_flip_flag else 0.0
        tip_flip = 0.30 if tip_flip_flag else 0.0
        wave_amp = spec.hair_wave * 0.010
        shoulder_drape = False
    elif hl == "jellyfish_bob":
        # 橘海月: full round mushroom-cap bob tucked cleanly at nape!
        z_back = 1.430
        n_outer = 30
        crown_lift = 0.026
        curl_in = 0.28
        tip_flip = 0.0
        wave_amp = 0.0
        shoulder_drape = False
    elif hl == "short_bob":
        z_back = 1.415
        n_outer = 30
        crown_lift = 0.022
        curl_in = 0.20 if not tip_flip_flag else 0.0
        tip_flip = 0.26 if tip_flip_flag else 0.0
        wave_amp = 0.004
        shoulder_drape = False
    else:  # short_fluffy (叶山一色, 月野千秋, 佐佐木一恋, 小川白, 鹭沢宵, 鹤见不由美)
        z_back = 1.415 if not tip_flip_flag else 1.385
        n_outer = 32
        crown_lift = 0.026
        curl_in = 0.06 if not tip_flip_flag else 0.0
        tip_flip = 0.36 if tip_flip_flag else 0.18
        wave_amp = 0.008
        shoulder_drape = False

    # -------------------------------------------------------------------------
    # 2. TIER 1: LUSH FULL OUTER + INNER BACK & SIDE HAIR CURTAINS (ZERO GAPS!)
    # -------------------------------------------------------------------------
    # Azimuths from -174° to +174° excluding front face window (-44° .. +44°)
    # Outer tier (30–34 wide overlapping volumetric ribbons with 2-sided inner-dye!)
    az_min, az_max = 46.0, 180.0
    half_n = n_outer // 2
    outer_azs = []
    for k in range(half_n):
        frac = k / float(max(1, half_n - 1))
        az = az_min + frac * (az_max - az_min)
        outer_azs.append(az)
        if az < 178.0:
            outer_azs.append(-az)

    n_seg = 12 if z_back < 1.25 else 9
    for idx, az in enumerate(outer_azs):
        abs_az = abs(az)
        # Natural organic length variation (slightly shorter near cheeks for bob/short, full in back!)
        jitter = ((idx * 37) % 11 - 5) * 0.0035
        z_this = z_back + jitter
        if hl == "short_fluffy" and abs_az < 115.0:
            z_this -= 0.012  # fluffy ear-covering side tufts (叶山一色!)
        if hl == "jellyfish_bob" and abs_az > 110.0:
            z_this += 0.015  # crisp high mushroom nape!

        # Slight wave phase variation per strand
        ph = idx * 0.65
        m_out, m_in = pick_mats(az, force_inner=False)

        # Occasional highlight streaks on characters with streak-style inner dye (月野千秋, 元岛真理)
        if has_inner and spec.char_id in ("22_tsukino_chiaki", "32_motoshima_mari") and (idx % 5 == 1):
            m_out = inner_idx

        # When gathered ponytail/twintail has ombre tip dye (千星爱空, 星野美由), scalp & bangs stay solid base color!
        if is_gathered_back and hair_base_solid_mat is not None:
            m_out = solid_idx
            m_in = solid_idx

        pts, nrms = _make_curtain_strand(
            az_deg=az,
            z_end=z_this,
            n_seg=n_seg,
            crown_lift=crown_lift + (0.005 if abs_az > 100 else 0.0),
            radius_pad=0.014 if hl != "fluffy_wavy_bob" else 0.022,
            wave_amp=wave_amp,
            wave_freq=2.6 if hl == "fluffy_wavy_bob" else 2.2,
            wave_phase=ph,
            curl_in=curl_in,
            tip_flip=tip_flip * (1.15 if (idx % 2 == 0) else 0.72),
            shoulder_drape=shoulder_drape,
        )
        m_cur = len(pts)
        hws = []
        hts = []
        base_hw = 0.028 if z_back < 1.25 else 0.025
        for i in range(m_cur):
            t = i / float(m_cur - 1)
            w_fac = (0.58 + 0.52 * math.sin(t * math.pi * 0.82)) * (1.0 - 0.55 * (t ** 2.4))
            hws.append(base_hw * w_fac)
            hts.append(0.013 * (0.65 + 0.35 * (1.0 - t)))

        _add_ribbon_strand(bm, uv_layer, pts, nrms, hws, hts, m_out, m_in, sx, sy, sz)

    # Tier 1B: INNER VOLUMETRIC SUB-CURTAIN (tucked cleanly INSIDE below temple -> ZERO crown poke-through!)
    n_inner_side = 10
    for k in range(n_inner_side):
        frac = k / float(n_inner_side - 1)
        az_pos = 62.0 + frac * 112.0  # 62..174 deg (strictly behind outer cheek locks!)
        for sign in (1.0, -1.0):
            az = sign * az_pos
            if sign < 0 and az_pos > 172.0:
                continue
            is_inner_zone = has_inner and (az_pos < 148.0 or hl in ("shoulder_bob", "shoulder_long"))
            m_out, m_in = pick_mats(az, force_inner=is_inner_zone)
            if is_gathered_back and hair_base_solid_mat is not None and not is_inner_zone:
                m_out = solid_idx
                m_in = solid_idx
            z_in_end = z_back + (0.008 if not has_inner else -0.005)
            # Start inner sub-curtain cleanly BELOW the crown dome (at ear/temple height z=1.55) so NEVER pokes through top!
            rad = math.radians(az)
            dx, dy = math.sin(rad), -math.cos(rad)
            rx_in = HEAD_RX + 0.001
            ry_in = HEAD_RY + 0.001
            m_in_seg = 7
            pts_in = []
            nrms_in = []
            for i in range(m_in_seg):
                u = i / float(m_in_seg - 1)
                z = 1.545 * (1.0 - u) + z_in_end * u
                rs = 1.0
                if z < 1.425 and curl_in > 0.0:
                    uc = min(1.0, (1.425 - z) / max(0.04, 1.425 - z_in_end))
                    rs -= curl_in * 0.7 * (uc ** 1.5)
                if tip_flip > 0.0 and u > 0.58:
                    uf = (u - 0.58) / 0.42
                    rs += tip_flip * 0.85 * (uf ** 1.65)
                if shoulder_drape and z < 1.38:
                    rs += 0.12 * min(1.0, (1.38 - z) / 0.25)
                x = dx * rx_in * rs
                y = HEAD_CY + dy * ry_in * rs
                if shoulder_drape and dy > 0.10 and z < 1.39:
                    y += 0.026 * dy * min(1.0, (1.39 - z) / 0.18)
                pts_in.append((x, y, z))
                nrms_in.append((dx, dy, 0.05))
            hws = [0.022 * (0.65 + 0.35 * math.sin(i / (m_in_seg - 1) * math.pi)) for i in range(m_in_seg)]
            hts = [0.008 * (1.0 - 0.3 * i / (m_in_seg - 1)) for i in range(m_in_seg)]
            _add_ribbon_strand(bm, uv_layer, pts_in, nrms_in, hws, hts, m_out, m_in, sx, sy, sz)

    # -------------------------------------------------------------------------
    # 3. TIER 2: CLEAN, REFERENCE-ACCURATE ANIME BANGS & CHEEK FRAMING LOCKS
    # -------------------------------------------------------------------------
    # Front bangs span -48° .. +48° ending cleanly at eyebrow/upper-lid line (z ~ 1.528..1.542)
    bang_style = spec.bangs
    n_bangs = 11
    for k in range(n_bangs):
        u = -1.0 + 2.0 * k / float(n_bangs - 1)  # -1 (char right) .. +1 (char left)
        az = u * 46.0
        abs_u = abs(u)

        # Target bang tip Z (EYES are at z=1.519, BROWS at z=1.548 -> keep bangs cleanly above pupils!)
        if bang_style == "straight" or bang_style == "hime":
            z_tip = 1.536 - 0.012 * (abs_u ** 2)
        elif bang_style == "m_bangs":
            # M-shaped center tuft with lifted side arches over eyes!
            z_tip = 1.530 + 0.016 * math.sin(abs_u * math.pi) - 0.010 * (abs_u ** 2)
        elif bang_style == "side_sweep":
            z_tip = 1.540 - 0.022 * (u * 0.5 + 0.5)
        elif bang_style == "curtain":
            # Center parted curtain bangs revealing forehead triangle!
            if abs_u < 0.16:
                continue
            z_tip = 1.546 - 0.032 * (abs_u ** 1.4)
        else:  # asym / spiky
            z_tip = 1.534 + 0.012 * math.sin(u * 4.2) - 0.010 * (abs_u ** 2)

        # Slight sweep sideways for side_sweep / curtain
        sweep_az = az
        if bang_style == "side_sweep":
            sweep_az = az + 14.0 * (1.0 - abs_u * 0.5)
        elif bang_style == "curtain":
            sweep_az = az + (12.0 if u > 0 else -12.0) * (1.0 - abs_u * 0.4)

        n_bseg = 7
        pts = []
        nrms = []
        for i in range(n_bseg):
            t = i / float(n_bseg - 1)
            cur_az = az * (1.0 - t) + sweep_az * t
            rad = math.radians(cur_az)
            dx, dy = math.sin(rad), -math.cos(rad)
            # Smoothly arch over forehead (forehead front is y ~ -0.090 at z=1.58)
            if t < 0.35:
                v = t / 0.35
                ang = v * math.pi * 0.5
                r = math.sin(ang)
                z = 1.560 + (1.662 + crown_lift - 1.560) * math.cos(ang)
                x = dx * (HEAD_RX + 0.008) * r
                y = HEAD_CY + dy * (HEAD_RY + 0.006) * r
                nrms.append((dx * r, dy * r, max(0.1, math.cos(ang))))
            else:
                v = (t - 0.35) / 0.65
                z = 1.560 * (1.0 - v) + z_tip * v
                # Clear forehead cleanly by ~1.2cm
                rad_y = HEAD_RY + 0.008 - 0.004 * v
                rad_x = HEAD_RX + 0.008
                x = dx * rad_x
                y = HEAD_CY + dy * rad_y
                nrms.append((dx, dy, 0.12))
            pts.append((x, y, z))

        # Highlight cyan/blue/white bang streak if appropriate; keep bangs pure base color on ombre-tail characters!
        m_out, m_in = pick_mats(az, force_inner=False)
        if hair_base_solid_mat is not None and (is_gathered_back or hl in ("waist_long", "wavy_long", "mid_back")):
            m_out = solid_idx
            m_in = solid_idx
        if spec.char_id == "39_kodaiji_nogi" and 0.15 < u < 0.55 and has_inner:
            m_out = inner_idx  # 齐马蓝挑染 over left eye!
        elif spec.char_id == "23_mori_kureimo" and abs_u > 0.65 and has_inner:
            m_in = inner_idx

        base_bw = 0.017 if abs_u < 0.5 else 0.019
        hws = [base_bw * (0.6 + 0.55 * math.sin(i / (n_bseg - 1) * math.pi * 0.8)) * (1.0 - 0.72 * ((i / (n_bseg - 1)) ** 2)) for i in range(n_bseg)]
        hts = [0.008 * (1.0 - 0.5 * i / (n_bseg - 1)) for i in range(n_bseg)]
        _add_ribbon_strand(bm, uv_layer, pts, nrms, hws, hts, m_out, m_in, sx, sy, sz)

    # Cheek-framing side locks (鬓角 — crucial for anime face framing & Hime-cut / Jellyfish-bob!)
    for side in (-1.0, 1.0):
        if hl == "jellyfish_bob":
            # 橘海月: TWO distinct long straight cheek locks hanging cleanly down past collarbone!
            lock_z = 1.255
            lock_azs = [side * 47.0, side * 53.0]
            lock_hw = 0.013
        elif bang_style == "hime":
            # 石坂小南 / 诸星实: sharp blunt cheek-length hime sidelocks!
            lock_z = 1.385
            lock_azs = [side * 46.0, side * 54.0]
            lock_hw = 0.018
        elif is_gathered_back:
            # Framing cheek locks for ponytails / twintails (千星爱空, 上条依瀬, 星野美由, 夏恋, 小岛白白)
            lock_z = 1.355 if spec.hair_tail in ("high_ponytail", "mid_ponytail") else 1.395
            lock_azs = [side * 47.0, side * 55.0]
            lock_hw = 0.013
        elif hl in ("waist_long", "wavy_long", "mid_back"):
            lock_z = 1.240
            lock_azs = [side * 46.0, side * 54.0]
            lock_hw = 0.016
        else:
            lock_z = max(z_back, 1.360)
            lock_azs = [side * 46.0, side * 53.0]
            lock_hw = 0.015

        for li, laz in enumerate(lock_azs):
            m_out, m_in = pick_mats(laz, force_inner=False)
            pts, nrms = _make_curtain_strand(
                az_deg=laz,
                z_end=lock_z - li * 0.015,
                n_seg=9,
                crown_lift=crown_lift - 0.002,
                radius_pad=0.010,
                wave_amp=wave_amp * 0.5,
                wave_freq=2.0,
                wave_phase=li * 1.2,
                curl_in=0.14 if hl != "jellyfish_bob" and not tip_flip_flag else 0.0,
                tip_flip=0.22 if tip_flip_flag else 0.0,
                shoulder_drape=False,
            )
            m_len_l = len(pts)
            hws = [lock_hw * (0.7 + 0.4 * math.sin(i / float(m_len_l - 1) * math.pi)) * (1.0 - 0.65 * ((i / float(m_len_l - 1)) ** 2.2)) for i in range(m_len_l)]
            hts = [0.009 * (1.0 - 0.4 * i / float(m_len_l - 1)) for i in range(m_len_l)]
            _add_ribbon_strand(bm, uv_layer, pts, nrms, hws, hts, m_out, m_in, sx, sy, sz, taper_tip=(bang_style != "hime"))

    # -------------------------------------------------------------------------
    # 4. TIER 3: LUSH PONYTAILS / TWIN-TAILS / SIDE-TAILS / BRAIDS / AHOGE
    # -------------------------------------------------------------------------
    tail = spec.hair_tail
    if tail in ("twintails", "twintails_short"):
        # Twin-tails matching 上条依濑_三视图 & 星野美由_三视图!
        is_short_tt = (tail == "twintails_short") or spec.char_id in ("04_uejou_ise", "27_hoshino_miyu")
        tt_len = 0.235 if is_short_tt else 0.38
        flare = 0.045 if spec.char_id == "27_hoshino_miyu" else -0.018  # 星野美由 flares out; 上条依瀬 curves gently in!
        for side in (-1.0, 1.0):
            m_out, m_in = pick_mats(side * 100.0, force_inner=False)
            _build_tail_bundle(
                bm, uv_layer,
                anchor=(side * 0.102, 0.055, 1.545),
                dir_out=(side * 0.72, 0.35, 0.15),
                length=tt_len,
                n_strands=10,
                spread_rad=0.14,
                curl_x=side * (-0.018 if flare < 0 else 0.012),
                tip_flare=flare,
                wave_amp=0.004,
                mat_outer=m_out,
                mat_inner=m_in,
                sx=sx, sy=sy, sz=sz,
                tie_mat_idx=tie_idx,
            )
    elif tail == "high_ponytail":
        # 千星爱空_三视图 / 高台寺晚禾 / 小岛白白: lush high gathered ponytail!
        _build_tail_bundle(
            bm, uv_layer,
            anchor=(0.0, 0.110, 1.605),
            dir_out=(0.0, 0.85, 0.45),
            length=0.34,
            n_strands=13,
            spread_rad=0.20,
            curl_x=0.0,
            tip_flare=0.025,
            wave_amp=0.008,
            mat_outer=0,
            mat_inner=(inner_idx if has_inner else 0),
            sx=sx, sy=sy, sz=sz,
            tie_mat_idx=tie_idx,
        )
    elif tail == "mid_ponytail":
        _build_tail_bundle(
            bm, uv_layer,
            anchor=(0.0, 0.125, 1.535),
            dir_out=(0.0, 0.90, 0.15),
            length=0.38,
            n_strands=12,
            spread_rad=0.18,
            curl_x=0.0,
            tip_flare=0.015,
            wave_amp=0.006,
            mat_outer=0,
            mat_inner=(inner_idx if has_inner else 0),
            sx=sx, sy=sy, sz=sz,
            tie_mat_idx=tie_idx,
        )
    elif tail == "low_ponytail":
        _build_tail_bundle(
            bm, uv_layer,
            anchor=(0.0, 0.122, 1.445),
            dir_out=(0.0, 0.92, -0.10),
            length=0.32,
            n_strands=12,
            spread_rad=0.18,
            curl_x=0.0,
            tip_flare=0.012,
            wave_amp=0.010,
            mat_outer=0,
            mat_inner=(inner_idx if has_inner else 0),
            sx=sx, sy=sy, sz=sz,
            tie_mat_idx=tie_idx,
        )
    elif tail == "side_ponytail":
        # 春日阳菜_三视图: single emerald-green side ponytail on character's LEFT (+X)!
        _build_tail_bundle(
            bm, uv_layer,
            anchor=(0.098, 0.055, 1.535),
            dir_out=(0.75, 0.35, 0.10),
            length=0.22,
            n_strands=9,
            spread_rad=0.13,
            curl_x=-0.016,
            tip_flare=0.0,
            wave_amp=0.003,
            mat_outer=0,
            mat_inner=0,
            sx=sx, sy=sy, sz=sz,
            tie_mat_idx=tie_idx,
        )
    elif tail == "side_braid":
        # 藤原慧晴_三视图: sculpted braid on character's LEFT (+X)!
        _build_side_braid(bm, uv_layer, side=1.0, mat_idx=0, sx=sx, sy=sy, sz=sz)

    # Graceful curved anime Ahoge (森暮薯, 禾祺弦溯, 鹭沢宵, 若岛春菜, 白石绫音, 神奈川彩云, 月野千秋)
    if spec.ahoge:
        side_x = 0.032 if spec.ahoge_side == "left" else 0.002
        ah_pts = [
            (side_x, 0.010, 1.660 + crown_lift * 0.8),
            (side_x + 0.006, 0.002, 1.700 + crown_lift * 0.8),
            (side_x + 0.024, -0.008, 1.728 + crown_lift * 0.8),
            (side_x + 0.044, -0.012, 1.716 + crown_lift * 0.8),
            (side_x + 0.052, -0.012, 1.692 + crown_lift * 0.8),
        ]
        ah_nrms = [(0.0, -1.0, 0.3)] * 5
        ah_hws = [0.008, 0.009, 0.007, 0.004, 0.0015]
        ah_hts = [0.005, 0.005, 0.004, 0.0025, 0.001]
        _add_ribbon_strand(bm, uv_layer, ah_pts, ah_nrms, ah_hws, ah_hts, 0, 0, sx, sy, sz)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f"{prefix}_Hair")
    bm.to_mesh(me)
    bm.free()

    for m in mats:
        me.materials.append(m)

    obj = bpy.data.objects.new(f"{prefix}_Hair", me)
    col.objects.link(obj)

    if arm_obj is not None:
        vg_head = obj.vertex_groups.new(name="J_Bip_C_Head")
        vg_uch = obj.vertex_groups.new(name="J_Bip_C_UpperChest")
        vg_ch = obj.vertex_groups.new(name="J_Bip_C_Chest")
        z_neck = 1.38 * sz
        z_midb = 1.18 * sz
        for v in me.vertices:
            # Smoothly blend long back hair below neck onto UpperChest & Chest so it flows
            # cleanly behind the back during Run/Walk/Jump without clipping through the torso!
            if v.co.z < z_neck and v.co.y > 0.015 * sy:
                t_b = min(1.0, (z_neck - v.co.z) / max(0.05, z_neck - z_midb))
                w_head = max(0.10, 1.0 - 0.85 * t_b)
                w_uch = 0.55 * t_b
                w_ch = 0.35 * (t_b ** 1.4)
                tot = w_head + w_uch + w_ch
                vg_head.add([v.index], w_head / tot, "REPLACE")
                vg_uch.add([v.index], w_uch / tot, "REPLACE")
                vg_ch.add([v.index], w_ch / tot, "REPLACE")
            else:
                vg_head.add([v.index], 1.0, "REPLACE")
        obj.parent = arm_obj
        mod = obj.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = arm_obj

    return obj
