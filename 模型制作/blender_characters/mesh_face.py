"""Sculpted Endfield-style anime head, layered 3D jewel eyes, mouth, and universal expression Shape Keys."""

import math
import bmesh
import bpy
from mathutils import Vector

from .character_specs import CharacterSpec
from .proportions import BodyLandmarks
from . import materials


# Standard compound expression recipes (shared across all 43 humanoid characters)
EXPRESSION_PRESETS: dict[str, dict[str, float]] = {
    "Neutral": {},
    "Smile": {
        "Eye_Smile": 0.85,
        "Brow_Up": 0.25,
        "Mouth_Smile": 1.0,
        "Blush_On": 0.65,
    },
    "Cry": {
        "Eye_Sad": 1.0,
        "Brow_Sad": 1.0,
        "Mouth_Frown": 0.95,
        "Tears_On": 1.0,
        "Blush_On": 0.70,
    },
    "Angry": {
        "Eye_Angry": 1.0,
        "Brow_Down": 1.0,
        "Mouth_Angry": 0.95,
        "Blush_On": 0.25,
    },
    "Surprised": {
        "Eye_Wide": 1.0,
        "Brow_Up": 1.0,
        "Mouth_O": 1.0,
    },
    "Thinking": {
        "Eye_Half": 0.50,
        "Brow_Think": 1.0,
        "Mouth_Pout": 0.90,
    },
}


def _ensure_mat(mat_list: list[bpy.types.Material], mat: bpy.types.Material) -> int:
    for i, m in enumerate(mat_list):
        if m == mat:
            return i
    mat_list.append(mat)
    return len(mat_list) - 1


def _head_surface_point(phi: float, theta: float, lm: BodyLandmarks) -> Vector:
    """Parametric sculpted Endfield anime head surface.

    phi: 0 (south pole / chin) .. pi (north pole / crown)
    theta: 0..2*pi (theta = -pi/2 is front -Y, +pi/2 is back +Y, 0 is +X left)
    """
    rx = lm.head_w * 0.50
    ry = lm.head_d * 0.50
    rz = lm.head_h * 0.50
    cz = lm.head_center_z

    sp = math.sin(phi)
    cp = math.cos(phi)
    ct = math.cos(theta)
    st = math.sin(theta)  # st = -1 is front (-Y)

    # Vertical coordinate: slightly fuller cranium, delicate lower jaw
    z_norm = -cp  # -1 at chin, +1 at crown
    z = cz + rz * z_norm

    # Horizontal sculpting: anime V-tapered jaw & rounded cranium
    if z_norm < 0.05:
        # Lower face tapers smoothly toward delicate anime chin
        t_jaw = max(0.0, (0.05 - z_norm) / 1.05)  # 0 at cheeks -> 1 at chin tip
        x_taper = 1.0 - 0.34 * (t_jaw ** 1.35)
        y_taper = 1.0 - 0.18 * (t_jaw ** 1.25)
    else:
        # Upper cranium slightly fuller at temples & crown
        x_taper = 1.0 + 0.04 * math.sin(z_norm * math.pi)
        y_taper = 1.0 + 0.04 * math.sin(z_norm * math.pi)

    x = rx * sp * ct * x_taper
    y = ry * sp * st * y_taper

    # Front-face sculpting (st < 0) — calibrated to SCSP anime side & front profile
    if st < 0.0:
        front_fac = -st  # 0 at sides -> 1 at nose center

        # Subtle flat-ish anime eye/cheek plane so wide anime eyes nest flush
        if -0.45 < z_norm < 0.25:
            eye_plane = math.exp(-((z_norm + 0.08) / 0.28) ** 2)
            y += ry * 0.055 * eye_plane * (front_fac ** 1.6)

        # Delicate tucked anime chin
        if z_norm < -0.55:
            chin_w = math.exp(-((z_norm + 0.90) / 0.22) ** 2) * (front_fac ** 2.2)
            y -= ry * 0.045 * chin_w
            z -= rz * 0.018 * chin_w

        # Cute crisp anime nose peak (matches SCSP side profile cleanly!)
        nose_z_norm = (lm.nose_z - cz) / rz
        nose_w = math.exp(-((z_norm - nose_z_norm) / 0.10) ** 2) * (max(0.0, front_fac - 0.84) / 0.16) ** 2.0
        y -= ry * 0.145 * nose_w

        # Soft rounded anime lower cheek fullness
        cheek_w = math.exp(-((z_norm + 0.34) / 0.24) ** 2) * math.exp(-((abs(ct) - 0.56) / 0.30) ** 2)
        y -= ry * 0.040 * cheek_w * front_fac

    # Generous rounded occipital back-of-head cranium (matches SCSP side profile!)
    if st > 0.15 and z_norm > -0.30:
        y += ry * 0.16 * ((st - 0.15) / 0.85) * math.exp(-((z_norm - 0.18) / 0.62) ** 2)

    return Vector((x, y, z))


def _front_face_y(x: float, z: float, lm: BodyLandmarks) -> float:
    """Sample the exact front (-Y) surface depth of the sculpted head at world (x, z)."""
    rz = lm.head_h * 0.50
    rx = lm.head_w * 0.50
    z_norm = max(-0.98, min(0.98, (z - lm.head_center_z) / rz))
    phi = math.acos(-z_norm)
    sp = max(0.08, math.sin(phi))
    if z_norm < 0.05:
        t_jaw = max(0.0, (0.05 - z_norm) / 1.05)
        x_taper = 1.0 - 0.34 * (t_jaw ** 1.35)
    else:
        x_taper = 1.0 + 0.04 * math.sin(z_norm * math.pi)
    ct = max(-0.96, min(0.96, x / max(1e-5, rx * sp * x_taper)))
    # Front half has st = -sqrt(1 - ct^2), so theta = -acos(ct)
    theta = -math.acos(ct)
    return _head_surface_point(phi, theta, lm).y


def _add_face_patch_grid(
    bm: bmesh.types.BMesh,
    pts_grid: list[list[Vector]],
    mat_idx: int,
    uv_layer,
    tag_dict: dict,
    tag_name: str,
    side: float = 0.0,
    smooth: bool = True,
) -> list[list[bmesh.types.BMVert]]:
    """Build a tagged, UV-mapped quad grid patch facing -Y (front of face)."""
    rows = len(pts_grid)
    cols = len(pts_grid[0])
    vgrid: list[list[bmesh.types.BMVert]] = []
    for r in range(rows):
        v_param = r / max(1, rows - 1)
        row_v = []
        for c in range(cols):
            u_param = c / max(1, cols - 1)
            v = bm.verts.new(pts_grid[r][c])
            row_v.append(v)
            tag_dict[v] = (tag_name, side, u_param, v_param)
        vgrid.append(row_v)

    for r in range(rows - 1):
        v0 = r / max(1, rows - 1)
        v1 = (r + 1) / max(1, rows - 1)
        for c in range(cols - 1):
            u0 = c / max(1, cols - 1)
            u1 = (c + 1) / max(1, cols - 1)
            try:
                f = bm.faces.new((vgrid[r][c], vgrid[r][c + 1], vgrid[r + 1][c + 1], vgrid[r + 1][c]))
                f.material_index = mat_idx
                f.smooth = smooth
                f.loops[0][uv_layer].uv = (u0, v0)
                f.loops[1][uv_layer].uv = (u1, v0)
                f.loops[2][uv_layer].uv = (u1, v1)
                f.loops[3][uv_layer].uv = (u0, v1)
            except ValueError:
                pass
    return vgrid


def _add_eye_disc(
    bm: bmesh.types.BMesh,
    center_x: float,
    center_z: float,
    rx: float,
    rz: float,
    y_offset: float,
    lm: BodyLandmarks,
    mat_idx: int,
    uv_layer,
    tag_dict: dict,
    tag_name: str,
    side: float,
    n_seg: int = 20,
    n_rings: int = 2,
) -> None:
    """Create a curved circular/elliptical disc conforming cleanly to the front face surface."""
    c_y = _front_face_y(center_x, center_z, lm) + y_offset
    cv = bm.verts.new(Vector((center_x, c_y, center_z)))
    tag_dict[cv] = (tag_name, side, 0.5, 0.5)

    rings: list[list[bmesh.types.BMVert]] = []
    for k in range(1, n_rings + 1):
        frac = k / n_rings
        ring = []
        for i in range(n_seg):
            th = 2.0 * math.pi * i / n_seg
            dx = rx * frac * math.cos(th)
            dz = rz * frac * math.sin(th)
            px = center_x + dx
            pz = center_z + dz
            py = _front_face_y(px, pz, lm) + y_offset
            v = bm.verts.new(Vector((px, py, pz)))
            u = 0.5 + 0.5 * frac * math.cos(th)
            vv = 0.5 + 0.5 * frac * math.sin(th)
            tag_dict[v] = (tag_name, side, u, vv)
            ring.append(v)
        rings.append(ring)

    # Inner fan
    r0 = rings[0]
    for i in range(n_seg):
        j = (i + 1) % n_seg
        try:
            f = bm.faces.new((cv, r0[j], r0[i]))
            f.material_index = mat_idx
            f.smooth = True
            f.loops[0][uv_layer].uv = (0.5, 0.5)
            f.loops[1][uv_layer].uv = (tag_dict[r0[j]][2], tag_dict[r0[j]][3])
            f.loops[2][uv_layer].uv = (tag_dict[r0[i]][2], tag_dict[r0[i]][3])
        except ValueError:
            pass

    # Outer ring quads
    for k in range(n_rings - 1):
        ra = rings[k]
        rb = rings[k + 1]
        for i in range(n_seg):
            j = (i + 1) % n_seg
            try:
                f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
                f.material_index = mat_idx
                f.smooth = True
                for lp, vert in zip(f.loops, (ra[i], ra[j], rb[j], rb[i])):
                    lp[uv_layer].uv = (tag_dict[vert][2], tag_dict[vert][3])
            except ValueError:
                pass


def build_face_mesh(
    spec: CharacterSpec,
    lm: BodyLandmarks,
    mats: dict[str, bpy.types.Material],
) -> bpy.types.Object:
    """Build the sculpted anime head, eyes, brows, mouth, special marks, and all universal expression Shape Keys."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    mat_list: list[bpy.types.Material] = []
    # Map BMVert directly (hashable by C pointer — immune to Python wrapper GC address reuse!)
    tag_by_v: dict = {}

    hh = lm.head_h
    mat_skin = _ensure_mat(mat_list, materials.get_skin_material(spec.skin))
    mat_sclera = _ensure_mat(mat_list, mats["sclera"])
    mat_lash = _ensure_mat(mat_list, mats["lash_dark"])
    mat_mouth_in = _ensure_mat(mat_list, mats["mouth_interior"])
    mat_mouth_line = _ensure_mat(mat_list, mats["mouth_line"])
    mat_teeth = _ensure_mat(mat_list, mats["mouth_teeth"])
    mat_tongue = _ensure_mat(mat_list, mats["mouth_tongue"])
    mat_blush = _ensure_mat(mat_list, mats["blush"])
    mat_tears = _ensure_mat(mat_list, mats["tears"])
    mat_dark_c = _ensure_mat(mat_list, mats["dark_circle"])

    # Eyebrow material: darkened harmonious hair color
    brow_rgb = (
        max(0.05, spec.hair_color[0] * 0.65),
        max(0.05, spec.hair_color[1] * 0.65),
        max(0.05, spec.hair_color[2] * 0.68),
    )
    mat_brow = _ensure_mat(
        mat_list,
        materials.make_endfield_pbr(f"Mat_Brow_{spec.char_id}", brow_rgb, roughness=0.55, emission_lift=0.05, rim_strength=0.0),
    )

    # Iris materials (supports heterochromia: left eye +X, right eye -X!)
    mat_iris_l = _ensure_mat(
        mat_list,
        materials.get_iris_material(
            f"Mat_Iris_L_{spec.char_id}", spec.eye_left, spec.eye_style, spec.eye_outer_ring
        ),
    )
    if spec.eye_right == spec.eye_left:
        mat_iris_r = mat_iris_l
    else:
        mat_iris_r = _ensure_mat(
            mat_list,
            materials.get_iris_material(
                f"Mat_Iris_R_{spec.char_id}", spec.eye_right, spec.eye_style, spec.eye_outer_ring
            ),
        )

    # -------------------------------------------------------------------------
    # 1) Sculpted Anime Head Dome + Chin + Nose
    # -------------------------------------------------------------------------
    n_lat = 20
    n_lon = 28
    south_v = bm.verts.new(_head_surface_point(0.02, -math.pi * 0.5, lm))
    north_v = bm.verts.new(_head_surface_point(math.pi - 0.02, -math.pi * 0.5, lm))
    tag_by_v[south_v] = ("head", 0.0, 0.5, 0.0)
    tag_by_v[north_v] = ("head", 0.0, 0.5, 1.0)

    head_rings: list[list[bmesh.types.BMVert]] = []
    for ilat in range(1, n_lat):
        phi = math.pi * ilat / n_lat
        ring = []
        for ilon in range(n_lon):
            theta = -math.pi + 2.0 * math.pi * ilon / n_lon
            p = _head_surface_point(phi, theta, lm)
            v = bm.verts.new(p)
            tag_by_v[v] = ("head", 1.0 if p.x >= 0 else -1.0, ilon / n_lon, ilat / n_lat)
            ring.append(v)
        head_rings.append(ring)

    # South cap
    for i in range(n_lon):
        j = (i + 1) % n_lon
        f = bm.faces.new((south_v, head_rings[0][j], head_rings[0][i]))
        f.material_index = mat_skin
        f.smooth = True
    # Quads
    for r in range(len(head_rings) - 1):
        ra = head_rings[r]
        rb = head_rings[r + 1]
        for i in range(n_lon):
            j = (i + 1) % n_lon
            f = bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
            f.material_index = mat_skin
            f.smooth = True
    # North cap
    last_r = head_rings[-1]
    for i in range(n_lon):
        j = (i + 1) % n_lon
        f = bm.faces.new((north_v, last_r[i], last_r[j]))
        f.material_index = mat_skin
        f.smooth = True

    # 2) Stylized Anime Ears (Left +X and Right -X)
    for side in (1.0, -1.0):
        ear_h = hh * 0.165
        ear_d = hh * 0.085
        ear_w = hh * 0.042
        ec = Vector((side * lm.ear_x, lm.ear_y, lm.ear_z))
        # Soft curved ear shell (3 stacked rings)
        ear_rings = []
        for k, (sx_f, sz_f, sy_f) in enumerate(((0.0, 0.72, 0.85), (0.88, 1.0, 1.0), (1.0, 0.84, 0.72))):
            ring = []
            for i in range(10):
                th = 2.0 * math.pi * i / 10
                px = ec.x + side * (ear_w * sx_f + 0.004 * hh * math.cos(th))
                py = ec.y + ear_d * 0.5 * sy_f * math.cos(th) + 0.015 * hh * sx_f
                pz = ec.z + ear_h * 0.5 * sz_f * math.sin(th)
                v = bm.verts.new(Vector((px, py, pz)))
                tag_by_v[v] = ("ear", side, k / 2.0, i / 10.0)
                ring.append(v)
            ear_rings.append(ring)
        for k in range(len(ear_rings) - 1):
            for i in range(10):
                j = (i + 1) % 10
                vs = (ear_rings[k][i], ear_rings[k][j], ear_rings[k + 1][j], ear_rings[k + 1][i])
                if side < 0:
                    vs = vs[::-1]
                f = bm.faces.new(vs)
                f.material_index = mat_skin
                f.smooth = True
        # Cap outer ear tip
        tip_c = bm.verts.new(ec + Vector((side * ear_w * 0.92, 0.014 * hh, 0.0)))
        tag_by_v[tip_c] = ("ear", side, 1.0, 0.5)
        for i in range(10):
            j = (i + 1) % 10
            vs = (tip_c, ear_rings[-1][i], ear_rings[-1][j]) if side > 0 else (tip_c, ear_rings[-1][j], ear_rings[-1][i])
            f = bm.faces.new(vs)
            f.material_index = mat_skin
            f.smooth = True

    # -------------------------------------------------------------------------
    # 3) Layered 3D Anime Eyes (SCSP-calibrated big sparkling anime eyes!)
    # -------------------------------------------------------------------------
    eye_w_mul = 1.06 if spec.eye_style == "wide" else (0.96 if spec.eye_style == "tsurime" else 1.00)
    eye_h_mul = 1.12 if spec.eye_style == "wide" else (0.86 if spec.eye_style == "tsurime" else (0.92 if spec.eye_style == "droopy" else 1.02))
    eye_w = lm.eye_w * eye_w_mul
    eye_h = lm.eye_h * eye_h_mul
    iris_rx = eye_w * 0.36
    iris_rz = eye_h * 0.45

    # Tilt for tsurime (danfeng) vs droopy eyes
    outer_tilt = 0.014 * hh if spec.eye_style == "tsurime" else (-0.010 * hh if spec.eye_style == "droopy" else 0.002 * hh)

    for side in (1.0, -1.0):
        ex = side * lm.eye_x
        ez = lm.eye_z
        mat_iris = mat_iris_l if side > 0 else mat_iris_r

        # 3a) Sclera patch conforming to face
        s_rows, s_cols = 5, 9
        sclera_pts: list[list[Vector]] = []
        for r in range(s_rows):
            tv = r / (s_rows - 1)  # 0 bottom .. 1 top
            row_p = []
            for c in range(s_cols):
                tu = c / (s_cols - 1)  # 0 inner .. 1 outer
                u_signed = tu * 2.0 - 1.0
                # Almond anime eye silhouette
                env = math.sqrt(max(0.02, 1.0 - (u_signed * 0.96) ** 2))
                # Inner -> outer X coordinate (side=+1 goes +X outward, side=-1 goes -X outward)
                px = ex + side * (u_signed * eye_w * 0.5)
                z_bot = ez - eye_h * 0.44 * env + outer_tilt * max(0.0, u_signed) * 0.4
                z_top = ez + eye_h * 0.54 * env + outer_tilt * u_signed
                pz = z_bot * (1.0 - tv) + z_top * tv
                py = _front_face_y(px, pz, lm) - 0.0014
                row_p.append(Vector((px, py, pz)))
            sclera_pts.append(row_p)
        _add_face_patch_grid(bm, sclera_pts, mat_sclera, uv_layer, tag_by_v, "sclera", side=side, smooth=True)

        # 3b) Jewel Iris Disc sitting slightly proud of sclera
        _add_eye_disc(
            bm,
            center_x=ex - side * (eye_w * 0.02),
            center_z=ez + eye_h * 0.03,
            rx=iris_rx,
            rz=iris_rz,
            y_offset=-0.0024,
            lm=lm,
            mat_idx=mat_iris,
            uv_layer=uv_layer,
            tag_dict=tag_by_v,
            tag_name="iris",
            side=side,
            n_seg=20,
            n_rings=2,
        )

        # 3c) Upper Eyelash Arch (bold crisp anime upper lash with subtle outer wing)
        lash_cols = 11
        lash_pts_bot: list[Vector] = []
        lash_pts_top: list[Vector] = []
        for c in range(lash_cols):
            tu = c / (lash_cols - 1)  # 0 inner .. 1 outer
            u_signed = tu * 2.0 - 1.0
            env = math.sqrt(max(0.04, 1.0 - (u_signed * 0.94) ** 2))
            wing_x = 0.012 * hh * max(0.0, u_signed - 0.65)
            px = ex + side * (u_signed * eye_w * 0.53 + wing_x)
            z_base = ez + eye_h * 0.50 * env + outer_tilt * u_signed
            thick = hh * (0.018 + 0.012 * math.sin(tu * math.pi) + 0.007 * max(0.0, u_signed))
            py_b = _front_face_y(px, z_base, lm) - 0.0038
            py_t = _front_face_y(px, z_base + thick, lm) - 0.0036
            lash_pts_bot.append(Vector((px, py_b, z_base)))
            lash_pts_top.append(Vector((px, py_t, z_base + thick)))
        _add_face_patch_grid(bm, [lash_pts_bot, lash_pts_top], mat_lash, uv_layer, tag_by_v, "upper_lash", side=side, smooth=True)

        # 3d) Subtle Lower Eyelash Line
        low_bot: list[Vector] = []
        low_top: list[Vector] = []
        for c in range(7):
            tu = c / 6.0
            u_signed = (tu * 2.0 - 1.0) * 0.72
            env = math.sqrt(max(0.05, 1.0 - u_signed ** 2))
            px = ex + side * (u_signed * eye_w * 0.50)
            z_b = ez - eye_h * 0.45 * env + outer_tilt * max(0.0, u_signed) * 0.35
            py = _front_face_y(px, z_b, lm) - 0.0032
            low_bot.append(Vector((px, py, z_b - hh * 0.0055)))
            low_top.append(Vector((px, py, z_b + hh * 0.0030)))
        _add_face_patch_grid(bm, [low_bot, low_top], mat_lash, uv_layer, tag_by_v, "lower_lash", side=side, smooth=True)

        # 3e) Skin-colored Upper Eyelid Flap (tucked cleanly at upper lash in Basis; drops down on Blink/Half/Angry/Sad!)
        lid_rows, lid_cols = 4, 11
        lid_grid: list[list[Vector]] = []
        for r in range(lid_rows):
            tv = r / (lid_rows - 1)  # 0 moving bottom edge .. 1 anchored top brow crease
            row_p = []
            for c in range(lid_cols):
                tu = c / (lid_cols - 1)
                u_signed = tu * 2.0 - 1.0
                env = math.sqrt(max(0.04, 1.0 - (u_signed * 0.94) ** 2))
                px = ex + side * (u_signed * eye_w * 0.56)
                z_anchor_top = ez + eye_h * 0.64 * env + hh * 0.022 + outer_tilt * u_signed
                # In Basis, bottom edge sits tucked cleanly right behind upper lash
                z_edge_rest = ez + eye_h * 0.54 * env + outer_tilt * u_signed
                pz = z_edge_rest * (1.0 - tv) + z_anchor_top * tv
                py = _front_face_y(px, pz, lm) - (0.0030 if tv < 0.8 else 0.0012)
                row_p.append(Vector((px, py, pz)))
            lid_grid.append(row_p)
        _add_face_patch_grid(bm, lid_grid, mat_skin, uv_layer, tag_by_v, "eyelid_upper", side=side, smooth=True)

        # 3f) 3D Eyebrow Ribbon (clean anime arch sitting slightly proud of brow ridge)
        brow_cols = 9
        brow_bot: list[Vector] = []
        brow_top: list[Vector] = []
        for c in range(brow_cols):
            tu = c / (brow_cols - 1)  # 0 inner .. 1 outer
            u_signed = tu * 2.0 - 1.0
            px = ex + side * (u_signed * eye_w * 0.58 - 0.004 * hh)
            arch = math.sin(tu * math.pi) * hh * 0.018
            pz = lm.brow_z + arch + (outer_tilt * 0.5 * u_signed)
            b_thick = hh * (0.013 + 0.006 * (1.0 - tu))
            py = _front_face_y(px, pz, lm) - 0.0044
            brow_bot.append(Vector((px, py, pz)))
            brow_top.append(Vector((px, py, pz + b_thick)))
        _add_face_patch_grid(bm, [brow_bot, brow_top], mat_brow, uv_layer, tag_by_v, "eyebrow", side=side, smooth=True)

        # 3g) Cheek Blush Patch (tucked 3mm inside cheek in Basis; glides out cleanly with Blush_On!)
        bl_x = ex + side * (eye_w * 0.16)
        bl_z = ez - eye_h * 0.78
        _add_eye_disc(
            bm,
            center_x=bl_x,
            center_z=bl_z,
            rx=eye_w * 0.44,
            rz=eye_h * 0.24,
            y_offset=+0.0035,  # Hidden cleanly behind skin in Basis!
            lm=lm,
            mat_idx=mat_blush,
            uv_layer=uv_layer,
            tag_dict=tag_by_v,
            tag_name="blush",
            side=side,
            n_seg=12,
            n_rings=1,
        )

        # 3h) 3D Shimmering Lower-Lid Tear Arc + Rolling Teardrop (tucked behind skin in Basis; pops out in Tears_On!)
        tear_cols = 7
        t_bot, t_top = [], []
        for c in range(tear_cols):
            tu = c / (tear_cols - 1)
            u_signed = (tu * 2.0 - 1.0) * 0.78
            env = math.sqrt(max(0.05, 1.0 - u_signed ** 2))
            px = ex + side * (u_signed * eye_w * 0.50)
            pz = ez - eye_h * 0.42 * env
            py = _front_face_y(px, pz, lm) + 0.0040  # Hidden in Basis
            t_bot.append(Vector((px, py, pz - hh * 0.005)))
            t_top.append(Vector((px, py, pz + hh * 0.016)))
        _add_face_patch_grid(bm, [t_bot, t_top], mat_tears, uv_layer, tag_by_v, "tear_arc", side=side, smooth=True)

        # Teardrop gem on outer lower corner
        _add_eye_disc(
            bm,
            center_x=ex + side * (eye_w * 0.36),
            center_z=ez - eye_h * 0.62,
            rx=hh * 0.022,
            rz=hh * 0.036,
            y_offset=+0.0045,  # Hidden in Basis
            lm=lm,
            mat_idx=mat_tears,
            uv_layer=uv_layer,
            tag_dict=tag_by_v,
            tag_name="tear_drop",
            side=side,
            n_seg=10,
            n_rings=1,
        )

        # 3i) Optional Under-Eye Dark Circles (神代夏歌, 芥川晴, 雨宫弦子)
        if spec.dark_circles:
            dc_bot, dc_top = [], []
            for c in range(7):
                tu = c / 6.0
                u_signed = (tu * 2.0 - 1.0) * 0.68
                env = math.sqrt(max(0.05, 1.0 - u_signed ** 2))
                px = ex + side * (u_signed * eye_w * 0.48)
                pz = ez - eye_h * 0.56 * env
                py = _front_face_y(px, pz, lm) - 0.0012
                dc_bot.append(Vector((px, py, pz - hh * 0.015)))
                dc_top.append(Vector((px, py, pz + hh * 0.004)))
            _add_face_patch_grid(bm, [dc_bot, dc_top], mat_dark_c, uv_layer, tag_by_v, "dark_circle", side=side, smooth=True)

        # 3j) Optional Vertical Black Face Lines (雨宮泣歌 distinctive lore trait!)
        if spec.face_lines:
            fl_x = ex + side * (eye_w * 0.08)
            fl_l, fl_r = [], []
            for r in range(5):
                tv = r / 4.0
                pz = (lm.chin_z + hh * 0.06) * (1.0 - tv) + (ez - eye_h * 0.52) * tv
                py = _front_face_y(fl_x, pz, lm) - 0.0016
                fl_l.append(Vector((fl_x - hh * 0.003, py, pz)))
                fl_r.append(Vector((fl_x + hh * 0.003, py, pz)))
            _add_face_patch_grid(bm, [fl_l, fl_r], mat_lash, uv_layer, tag_by_v, "face_line", side=side, smooth=False)

    # -------------------------------------------------------------------------
    # 4) Expressive 3D Anime Mouth System (Line + Open Cavity + Teeth + Tongue + Optional Fang)
    # -------------------------------------------------------------------------
    mz = lm.mouth_z
    mw = hh * 0.165

    # 4a) Crisp Anime Mouth Line (visible in Neutral, curves in Smile/Frown/Pout)
    ml_cols = 9
    ml_bot, ml_top = [], []
    for c in range(ml_cols):
        tu = c / (ml_cols - 1)
        u_s = tu * 2.0 - 1.0  # -1..1
        px = u_s * mw * 0.46
        pz = mz + hh * 0.005 * (u_s ** 2)
        py = _front_face_y(px, pz, lm) - 0.0026
        thick = hh * (0.0085 * (1.0 - 0.30 * abs(u_s)))
        ml_bot.append(Vector((px, py, pz - thick * 0.5)))
        ml_top.append(Vector((px, py, pz + thick * 0.5)))
    _add_face_patch_grid(bm, [ml_bot, ml_top], mat_mouth_line, uv_layer, tag_by_v, "mouth_line", side=0.0, smooth=True)

    # 4b) Open Mouth Cavity + Upper Teeth + Tongue (tucked 4mm behind skin in Basis; pops out & opens cleanly!)
    mc_rows, mc_cols = 5, 9
    mc_grid: list[list[Vector]] = []
    for r in range(mc_rows):
        tv = r / (mc_rows - 1)
        row_p = []
        for c in range(mc_cols):
            tu = c / (mc_cols - 1)
            u_s = tu * 2.0 - 1.0
            env = math.sqrt(max(0.02, 1.0 - (u_s * 0.96) ** 2))
            px = u_s * mw * 0.44
            pz = mz + (tv - 0.5) * hh * 0.006 * env
            py = _front_face_y(px, pz, lm) + 0.0040  # Hidden cleanly inside mouth area in Basis
            row_p.append(Vector((px, py, pz)))
        mc_grid.append(row_p)
    _add_face_patch_grid(bm, mc_grid, mat_mouth_in, uv_layer, tag_by_v, "mouth_cavity", side=0.0, smooth=True)

    # Upper teeth strip (hidden in Basis, pops forward slightly in front of cavity in Smile / Angry)
    teeth_bot, teeth_top = [], []
    for c in range(7):
        tu = c / 6.0
        u_s = (tu * 2.0 - 1.0) * 0.78
        px = u_s * mw * 0.44
        pz = mz + hh * 0.002
        py = _front_face_y(px, pz, lm) + 0.0040
        teeth_bot.append(Vector((px, py, pz - hh * 0.002)))
        teeth_top.append(Vector((px, py, pz + hh * 0.003)))
    _add_face_patch_grid(bm, [teeth_bot, teeth_top], mat_teeth, uv_layer, tag_by_v, "mouth_teeth", side=0.0, smooth=True)

    # Tongue patch (hidden in Basis, visible inside cheerful open Smile / Surprised O)
    _add_eye_disc(
        bm,
        center_x=0.0,
        center_z=mz - hh * 0.004,
        rx=mw * 0.25,
        rz=hh * 0.004,
        y_offset=+0.0040,
        lm=lm,
        mat_idx=mat_tongue,
        uv_layer=uv_layer,
        tag_dict=tag_by_v,
        tag_name="mouth_tongue",
        side=0.0,
        n_seg=10,
        n_rings=1,
    )

    # Optional Cute Tiger Fang (虎牙 for 禾祺弦溯 & 星野美由)
    if spec.fang:
        fx = mw * 0.28
        fz = mz - hh * 0.002
        fy = _front_face_y(fx, fz, lm) - 0.0030
        v0 = bm.verts.new(Vector((fx - hh * 0.009, fy, fz + hh * 0.004)))
        v1 = bm.verts.new(Vector((fx + hh * 0.009, fy, fz + hh * 0.004)))
        v2 = bm.verts.new(Vector((fx, fy - 0.0005, fz - hh * 0.014)))
        for vv in (v0, v1, v2):
            tag_by_v[vv] = ("fang", 1.0, 0.5, 0.5)
        f = bm.faces.new((v0, v2, v1))
        f.material_index = mat_teeth
        f.smooth = False

    # Optional Beauty Mark / Mole
    if spec.mole != "none":
        if spec.mole == "lip_left":
            mx, mz_m = mw * 0.52, mz - hh * 0.032
        elif spec.mole == "eye_left":
            mx, mz_m = lm.eye_x + eye_w * 0.36, lm.eye_z - eye_h * 0.58
        else:  # mouth_corner
            mx, mz_m = -mw * 0.54, mz - hh * 0.016
        _add_eye_disc(
            bm,
            center_x=mx,
            center_z=mz_m,
            rx=hh * 0.009,
            rz=hh * 0.009,
            y_offset=-0.0020,
            lm=lm,
            mat_idx=mat_lash,
            uv_layer=uv_layer,
            tag_dict=tag_by_v,
            tag_name="mole",
            side=0.0,
            n_seg=8,
            n_rings=1,
        )

    # Build ordered index->tag list BEFORE freeing bm (exact BMVert lookup, zero GC aliasing!)
    bm.verts.ensure_lookup_table()
    vert_tags: list[tuple] = [tag_by_v.get(v, ("head", 0.0, 0.5, 0.5)) for v in bm.verts]

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"Mesh_Face_{spec.char_id}")
    bm.to_mesh(mesh)
    bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    obj = bpy.data.objects.new(f"Face_{spec.char_id}", mesh)

    # -------------------------------------------------------------------------
    # 5) Create Standardized Universal Expression Shape Keys on Face Mesh
    # -------------------------------------------------------------------------
    obj.shape_key_add(name="Basis", from_mix=False)
    base_cos = [v.co.copy() for v in mesh.vertices]

    def _add_sk(sk_name: str, deform_fn) -> bpy.types.ShapeKey:
        sk = obj.shape_key_add(name=sk_name, from_mix=False)
        sk.value = 0.0
        for idx, (tag, side, u, v) in enumerate(vert_tags):
            co = base_cos[idx].copy()
            new_co = deform_fn(co, tag, side, u, v)
            if new_co is not None:
                sk.data[idx].co = new_co
        return sk

    # Helper to slide eyelid/lash smoothly across curved eye surface
    def _eye_close_delta(co: Vector, tag: str, side: float, u: float, v: float, close_frac: float, slant_inner: float = 0.0, happy_arc: float = 0.0) -> Vector | None:
        if tag == "eyelid_upper":
            # v=0 is bottom moving edge, v=1 is fixed brow crease
            w = (1.0 - v) ** 0.85
            u_s = u * 2.0 - 1.0  # -1 inner .. +1 outer
            drop = eye_h * 0.98 * close_frac * w
            drop += slant_inner * eye_h * (-u_s) * w
            if happy_arc > 0.0:
                # Joyful ^ ^ arch: center stays slightly higher, corners dip
                arch_lift = math.sin(u * math.pi) * eye_h * 0.34 * happy_arc * w
                drop = max(0.0, drop - arch_lift)
            co.z -= drop
            co.y = _front_face_y(co.x, co.z, lm) - (0.0031 if v < 0.7 else 0.0014)
            return co
        if tag == "upper_lash":
            u_s = u * 2.0 - 1.0
            drop = eye_h * 0.90 * close_frac + slant_inner * eye_h * (-u_s)
            if happy_arc > 0.0:
                drop -= math.sin(u * math.pi) * eye_h * 0.38 * happy_arc
            co.z -= drop
            co.y = _front_face_y(co.x, co.z, lm) - 0.0039
            return co
        return None

    # --- Eye Shape Keys ---
    _add_sk("Eye_Blink", lambda co, tag, s, u, v: _eye_close_delta(co, tag, s, u, v, close_frac=1.0))
    _add_sk("Eye_Half", lambda co, tag, s, u, v: _eye_close_delta(co, tag, s, u, v, close_frac=0.45))

    def _eye_smile(co: Vector, tag: str, side: float, u: float, v: float) -> Vector | None:
        # Warm bright Endfield smile: sparkling irises stay open & joyful while lower cheek/lash rises gently!
        if tag == "lower_lash":
            lift = math.sin(u * math.pi) * eye_h * 0.24
            co.z += lift
            co.y = _front_face_y(co.x, co.z, lm) - 0.0036
            return co
        if tag == "upper_lash":
            lift = math.sin(u * math.pi) * eye_h * 0.08
            co.z += lift
            co.y = _front_face_y(co.x, co.z, lm) - 0.0040
            return co
        return None
    _add_sk("Eye_Smile", _eye_smile)

    def _eye_wide(co: Vector, tag: str, side: float, u: float, v: float) -> Vector | None:
        # Surprised wide-open eyes + slightly contracted shocked pupils/iris!
        if tag == "upper_lash":
            co.z += eye_h * 0.16 * math.sin(u * math.pi)
            co.y = _front_face_y(co.x, co.z, lm) - 0.0037
            return co
        if tag == "iris":
            # Contract iris slightly around eye center for classic anime shock!
            ex = side * lm.eye_x - side * (eye_w * 0.02)
            ez = lm.eye_z + eye_h * 0.03
            co.x = ex + (co.x - ex) * 0.78
            co.z = ez + (co.z - ez) * 0.78
            co.y = _front_face_y(co.x, co.z, lm) - 0.0025
            return co
        return None
    _add_sk("Eye_Wide", _eye_wide)

    def _eye_sad(co: Vector, tag: str, side: float, u: float, v: float) -> Vector | None:
        # Sad/crying worried eyes (outer corners droop downward!)
        return _eye_close_delta(co, tag, side, u, v, close_frac=0.32, slant_inner=-0.24)
    _add_sk("Eye_Sad", _eye_sad)

    def _eye_angry(co: Vector, tag: str, side: float, u: float, v: float) -> Vector | None:
        # Fierce angry V-slanted upper lids!
        return _eye_close_delta(co, tag, side, u, v, close_frac=0.28, slant_inner=+0.34)
    _add_sk("Eye_Angry", _eye_angry)

    # --- Eyebrow Shape Keys ---
    def _brow_move(co: Vector, tag: str, side: float, u: float, v: float, dz_in: float, dz_out: float, asym: bool = False) -> Vector | None:
        if tag != "eyebrow":
            return None
        if asym and side < 0:
            # Right eyebrow (-X) stays slightly raised/inquisitive while left brow (+X) furrows!
            dz = (dz_in * -0.45) * (1.0 - u) + (dz_out * 0.85) * u
        else:
            dz = dz_in * (1.0 - u) + dz_out * u
        co.z += dz
        co.y = _front_face_y(co.x, co.z, lm) - 0.0042
        return co

    _add_sk("Brow_Up", lambda co, t, s, u, v: _brow_move(co, t, s, u, v, hh * 0.042, hh * 0.036))
    _add_sk("Brow_Down", lambda co, t, s, u, v: _brow_move(co, t, s, u, v, -hh * 0.052, +hh * 0.014))
    _add_sk("Brow_Sad", lambda co, t, s, u, v: _brow_move(co, t, s, u, v, +hh * 0.038, -hh * 0.038))
    _add_sk("Brow_Think", lambda co, t, s, u, v: _brow_move(co, t, s, u, v, -hh * 0.030, +hh * 0.018, asym=True))

    # --- Mouth Shape Keys (clean non-z-fighting layered offsets using exact u, v!) ---
    def _mouth_open_shape(
        co: Vector,
        tag: str,
        u: float,
        v: float,
        width_mul: float,
        top_z_off: float,
        bot_z_off: float,
        corner_lift: float,
        show_teeth: bool = True,
        show_tongue: bool = True,
    ) -> Vector | None:
        if tag == "mouth_line":
            u_s = u * 2.0 - 1.0
            co.x = u_s * mw * 0.46 * width_mul
            thick = hh * 0.007 * (1.0 - 0.3 * abs(u_s))
            co.z = mz + top_z_off + corner_lift * (u_s ** 2) + (v - 0.5) * thick
            co.y = _front_face_y(co.x, co.z, lm) - 0.0048
            return co
        if tag == "mouth_cavity":
            u_s = u * 2.0 - 1.0
            env = math.sqrt(max(0.05, 1.0 - (u_s * 0.94) ** 2))
            co.x = u_s * mw * 0.44 * width_mul
            z_top = mz + top_z_off + corner_lift * (u_s ** 2)
            z_bot = mz + bot_z_off * env + corner_lift * (u_s ** 2) * 0.35
            co.z = z_bot * (1.0 - v) + z_top * v
            co.y = _front_face_y(co.x, co.z, lm) - 0.0034
            return co
        if tag == "mouth_teeth" and show_teeth:
            u_s = (u * 2.0 - 1.0) * 0.78
            co.x = u_s * mw * 0.42 * width_mul
            z_top = mz + top_z_off + corner_lift * (u_s ** 2) - hh * 0.002
            co.z = z_top if v > 0.5 else (z_top - hh * 0.018)
            co.y = _front_face_y(co.x, co.z, lm) - 0.0043
            return co
        if tag == "mouth_tongue" and show_tongue:
            u_s = u * 2.0 - 1.0
            v_s = v * 2.0 - 1.0
            co.x = u_s * mw * 0.25 * width_mul
            co.z = mz + bot_z_off * 0.62 + v_s * abs(bot_z_off) * 0.30
            co.y = _front_face_y(co.x, co.z, lm) - 0.0039
            return co
        return None

    # Happy wide open D-smile!
    _add_sk(
        "Mouth_Smile",
        lambda co, t, s, u, v: _mouth_open_shape(
            co, t, u, v, width_mul=1.22, top_z_off=+hh * 0.010, bot_z_off=-hh * 0.064, corner_lift=+hh * 0.026, show_teeth=True, show_tongue=True
        ),
    )

    # Crying quivering downturned frown
    def _mouth_frown(co: Vector, tag: str, side: float, u: float, v: float) -> Vector | None:
        if tag == "mouth_line":
            u_s = u * 2.0 - 1.0
            co.x = u_s * mw * 0.48
            thick = hh * 0.008 * (1.0 - 0.25 * abs(u_s))
            co.z = mz + hh * 0.016 - hh * 0.032 * (u_s ** 2) + hh * 0.005 * math.sin(u_s * math.pi * 2.0) + (v - 0.5) * thick
            co.y = _front_face_y(co.x, co.z, lm) - 0.0046
            return co
        return _mouth_open_shape(
            co, tag, u, v, width_mul=0.92, top_z_off=+hh * 0.008, bot_z_off=-hh * 0.036, corner_lift=-hh * 0.022, show_teeth=False, show_tongue=True
        )
    _add_sk("Mouth_Frown", _mouth_frown)

    # Angry shouting / clenched-teeth frown
    _add_sk(
        "Mouth_Angry",
        lambda co, t, s, u, v: _mouth_open_shape(
            co, t, u, v, width_mul=1.20, top_z_off=+hh * 0.018, bot_z_off=-hh * 0.052, corner_lift=-hh * 0.026, show_teeth=True, show_tongue=True
        ),
    )

    # Surprised neat "O" open mouth
    _add_sk(
        "Mouth_O",
        lambda co, t, s, u, v: _mouth_open_shape(
            co, t, u, v, width_mul=0.58, top_z_off=+hh * 0.022, bot_z_off=-hh * 0.056, corner_lift=-hh * 0.014, show_teeth=False, show_tongue=True
        ),
    )

    # Thinking cute offset pursed pout
    def _mouth_pout(co: Vector, tag: str, side: float, u: float, v: float) -> Vector | None:
        if tag == "mouth_line":
            u_s = u * 2.0 - 1.0
            co.x = u_s * mw * 0.30 + hh * 0.024
            thick = hh * 0.0085
            co.z = mz + hh * 0.008 - hh * 0.012 * (u_s ** 2) + hh * 0.009 * u_s + (v - 0.5) * thick
            co.y = _front_face_y(co.x, co.z, lm) - 0.0038
            return co
        return None
    _add_sk("Mouth_Pout", _mouth_pout)

    # Japanese 5-vowel lip-sync Shape Keys (Mouth_A, I, U, E, O_Lip)
    _add_sk("Mouth_A", lambda co, t, s, u, v: _mouth_open_shape(co, t, u, v, 0.92, +hh * 0.014, -hh * 0.060, -hh * 0.005, True, True))
    _add_sk("Mouth_I", lambda co, t, s, u, v: _mouth_open_shape(co, t, u, v, 1.24, +hh * 0.008, -hh * 0.024, +hh * 0.006, True, False))
    _add_sk("Mouth_U", lambda co, t, s, u, v: _mouth_open_shape(co, t, u, v, 0.44, +hh * 0.010, -hh * 0.032, -hh * 0.006, False, False))
    _add_sk("Mouth_E", lambda co, t, s, u, v: _mouth_open_shape(co, t, u, v, 1.12, +hh * 0.010, -hh * 0.040, +hh * 0.004, True, True))
    _add_sk("Mouth_O_Lip", lambda co, t, s, u, v: _mouth_open_shape(co, t, u, v, 0.64, +hh * 0.016, -hh * 0.048, -hh * 0.010, False, True))

    # --- Blush & 3D Tears Pop-Out Shape Keys ---
    def _blush_on(co: Vector, tag: str, side: float, u: float, v: float) -> Vector | None:
        if tag == "blush":
            co.y = _front_face_y(co.x, co.z, lm) - 0.0026
            return co
        return None
    _add_sk("Blush_On", _blush_on)

    def _tears_on(co: Vector, tag: str, side: float, u: float, v: float) -> Vector | None:
        if tag == "tear_arc":
            co.y = _front_face_y(co.x, co.z, lm) - 0.0038
            return co
        if tag == "tear_drop":
            co.y = _front_face_y(co.x, co.z, lm) - 0.0042
            co.z -= hh * 0.018
            return co
        return None
    _add_sk("Tears_On", _tears_on)

    return obj
