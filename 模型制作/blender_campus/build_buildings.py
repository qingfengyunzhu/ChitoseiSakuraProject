"""Stage 3A: Taisho-era standalone buildings (Red Brick Auditorium, Gyms, Canteen, Museum, Verdigris Observatory)."""

import math
import bmesh
import bpy

from . import config
from . import mesh_utils


BMAT_KEYS = [
    "ext_wall_cream",       # 0  Taisho lime plaster
    "ext_wall_accent",      # 1  Carved Tohoku stone trim/cornices
    "ext_brick_warm",       # 2  Taisho aged red brick (赤レンガ)
    "concrete_plinth",      # 3  Dressed coastal stone foundation
    "roof_membrane",        # 4  Dark roof deck
    "roof_metal_bluegray",  # 5  Smoked Ibushi-Kawara slate tile
    "roof_tile_terracotta", # 6  Smoked Ibushi-Kawara slate tile
    "observatory_dome",     # 7  Oxidized verdigris copper (緑青)
    "floor_wood_gym",       # 8  Oiled gym hardwood floor
    "floor_terrazzo",       # 9  Oiled wood floor
    "frame_dark_alu",       # 10 Dark walnut Taisho wood frames
    "glass_window",         # 11 Vintage glass
    "door_wood",            # 12 Dark wooden doors
    "metal_steel_light",    # 13 Wrought iron / antique brass
    "stair_tread",          # 14 Dark timber treads
    "marking_white",        # 15 Court lines
    "furn_desk_top",        # 16 Solid wood dining tables
    "furn_metal_leg",       # 17 Dark wood legs
    "wood_beam",            # 18 Dark timber eaves & beams
    "wood_wainscot",        # 19 Interior wood wainscot paneling
    "furn_fabric_blue",     # 20 Stage velvet curtains (deep burgundy)
    "furn_dark_wood",       # 21 Dark hardwood stage / podium / benches
    "lamp_milk_glass",      # 22 High-bay suspended milk-glass lamps
    "ceiling_white",        # 23 Warm plaster ceiling underside
    "int_wall_white",       # 24 Warm aged Taisho interior lime plaster
    "floor_wood_classroom", # 25 Amber oiled interior floorboards
    "brass_gold",           # 26 Polished antique brass fittings & hardware
    "cork_board",           # 27 Warm cork theatre poster display backing
]
BM = {k: i for i, k in enumerate(BMAT_KEYS)}


def _add_perimeter_cornice(
    bm: bmesh.types.BMesh,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    z0: float,
    z1: float,
    protrude: float,
    mat_idx: int,
    embed: float = 0.04,
) -> None:
    """Add a hollow 4-sided exterior stone belt/cornice band that never intrudes into interiors."""
    mesh_utils.add_box(bm, x0 - protrude, y0 - protrude, z0, x1 + protrude, y0 + embed, z1, mat_idx)
    mesh_utils.add_box(bm, x0 - protrude, y1 - embed, z0, x1 + protrude, y1 + protrude, z1, mat_idx)
    mesh_utils.add_box(bm, x0 - protrude, y0 + embed, z0, x0 + embed, y1 - embed, z1, mat_idx)
    mesh_utils.add_box(bm, x1 - embed, y0 + embed, z0, x1 + protrude, y1 - embed, z1, mat_idx)


def _add_slab_with_cutout(
    bm: bmesh.types.BMesh,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    z_bot: float,
    z_top: float,
    cut_x0: float,
    cut_y0: float,
    cut_x1: float,
    cut_y1: float,
    mat_bot: int,
    mat_top: int,
    top_thick: float = 0.05,
) -> None:
    """Emit a watertight two-layer floor/deck slab cleanly cut around a rectangular stairwell hole."""
    cx0 = max(x0, min(x1, cut_x0))
    cx1 = max(x0, min(x1, cut_x1))
    cy0 = max(y0, min(y1, cut_y0))
    cy1 = max(y0, min(y1, cut_y1))
    z_mid = max(z_bot + 0.01, z_top - top_thick)

    rects = [
        (x0, y0, cx0, y1),     # West of cutout
        (cx1, y0, x1, y1),     # East of cutout
        (cx0, y0, cx1, cy0),   # South of cutout
        (cx0, cy1, cx1, y1),   # North of cutout
    ]
    for rx0, ry0, rx1, ry1 in rects:
        if rx1 - rx0 > 1e-4 and ry1 - ry0 > 1e-4:
            mesh_utils.add_box(bm, rx0, ry0, z_bot, rx1, ry1, z_mid, mat_bot)
            mesh_utils.add_box(bm, rx0, ry0, z_mid, rx1, ry1, z_top, mat_top)


def _add_interior_wainscot(
    bm: bmesh.types.BMesh,
    axis: str,
    inner_face: float,
    inward_sign: float,
    u0: float,
    u1: float,
    z0: float,
    wainscot_h: float,
    openings: list[dict],
    mat_wainscot: int,
    mat_rail: int,
    thick: float = 0.05,
) -> None:
    """Add watertight interior wood wainscot paneling & chair rail split cleanly around doors/windows."""
    c_mid = inner_face + inward_sign * (thick * 0.5)
    r_mid = inner_face + inward_sign * (thick * 0.5 + 0.012)
    z_top = z0 + wainscot_h

    def emit_span(su0: float, su1: float, zh: float) -> None:
        if su1 - su0 <= 0.04 or zh <= z0 + 0.06:
            return
        mesh_utils._wall_box(bm, axis, c_mid, su0, su1, z0, zh, thick, mat_wainscot)
        mesh_utils._wall_box(bm, axis, r_mid, su0, su1, zh - 0.04, zh + 0.02, thick + 0.024, mat_rail)

    valid = []
    for op in sorted(openings, key=lambda o: o["u0"]):
        ou0 = max(u0, op["u0"] - 0.04)
        ou1 = min(u1, op["u1"] + 0.04)
        if ou1 - ou0 > 0.05:
            valid.append((ou0, ou1, op["z0"]))

    cursor = u0
    for ou0, ou1, oz0 in valid:
        if ou0 > cursor + 0.04:
            emit_span(cursor, ou0, z_top)
        # Under windows (sill well above floor), keep wainscot cleanly below the sill stone
        if oz0 > z0 + 0.25:
            emit_span(ou0, ou1, min(z_top, oz0 - 0.10))
        cursor = max(cursor, ou1)
    if u1 > cursor + 0.04:
        emit_span(cursor, u1, z_top)


def _add_sloped_prism(
    bm: bmesh.types.BMesh,
    axis: str,
    w0: float,
    w1: float,
    pts_uz: list[tuple[float, float]],
    mat_idx: int,
) -> None:
    """Extrude a closed 2D convex quad [(u0,z0),(u1,z1),(u2,z2),(u3,z3)] along perpendicular axis -> watertight solid."""
    if axis == "Y":
        # u is Y, extruded across X in [w0, w1]
        v_a = [bm.verts.new((w0, u, z)) for u, z in pts_uz]
        v_b = [bm.verts.new((w1, u, z)) for u, z in pts_uz]
    else:
        # u is X, extruded across Y in [w0, w1]
        v_a = [bm.verts.new((u, w0, z)) for u, z in pts_uz]
        v_b = [bm.verts.new((u, w1, z)) for u, z in pts_uz]

    n = len(pts_uz)
    created = []
    f0 = bm.faces.new(list(reversed(v_a)))
    f1 = bm.faces.new(v_b)
    created.extend((f0, f1))
    for i in range(n):
        ni = (i + 1) % n
        created.append(bm.faces.new((v_a[i], v_a[ni], v_b[ni], v_b[i])))
    for f in created:
        f.material_index = mat_idx
    bmesh.ops.recalc_face_normals(bm, faces=created)


def _add_custom_interior_stair(
    bm: bmesh.types.BMesh,
    sx0: float,
    sy0: float,
    sx1: float,
    sy1: float,
    z0: float,
    z1: float,
    direction: str,
    n_steps: int,
    handrail_side: str,
    mat_tread: int,
    mat_carriage: int,
    mat_rail: int,
) -> None:
    """Build a watertight 16-step Taisho wooden staircase with solid sloped under-carriage & inner handrail."""
    dz = z1 - z0
    step_h = dz / n_steps
    rail_h = 0.94

    if direction in ("N", "S"):
        dy = sy1 - sy0
        step_d = dy / n_steps
        for i in range(n_steps):
            sz_top = z0 + (i + 1) * step_h
            sz_bot = max(z0, z0 + i * step_h - 0.04)
            if direction == "N":
                ua = sy0 + i * step_d
                ub = sy0 + (i + 1) * step_d
                mesh_utils.add_box(bm, sx0, ua, sz_bot, sx1, min(sy1, ub + 0.02), sz_top, mat_tread)
            else:
                ub = sy1 - i * step_d
                ua = sy1 - (i + 1) * step_d
                mesh_utils.add_box(bm, sx0, max(sy0, ua - 0.02), sz_bot, sx1, ub, sz_top, mat_tread)

        # Solid sloped wooden under-carriage prism (watertight 6-face solid)
        foot_run = min(0.60, dy * 0.12)
        if direction == "N":
            carr_pts = [(sy0, z0), (sy0 + foot_run, z0), (sy1, z1 - 0.34), (sy1, z1 - 0.05)]
        else:
            carr_pts = [(sy1, z0), (sy1 - foot_run, z0), (sy0, z1 - 0.34), (sy0, z1 - 0.05)]
        _add_sloped_prism(bm, "Y", sx0 + 0.02, sx1 - 0.02, carr_pts, mat_carriage)

        # Inner wooden handrail (sloped beam + newel/baluster posts)
        hx = (sx1 - 0.045) if handrail_side == "E" else (sx0 + 0.045)
        if direction == "N":
            rail_pts = [(sy0, z0 + rail_h - 0.07), (sy1, z1 + rail_h - 0.07), (sy1, z1 + rail_h), (sy0, z0 + rail_h)]
        else:
            rail_pts = [(sy1, z0 + rail_h - 0.07), (sy0, z1 + rail_h - 0.07), (sy0, z1 + rail_h), (sy1, z0 + rail_h)]
        _add_sloped_prism(bm, "Y", hx - 0.045, hx + 0.045, rail_pts, mat_rail)
        for k in range(0, n_steps + 1, 2):
            frac = k / n_steps
            py = (sy0 + dy * frac) if direction == "N" else (sy1 - dy * frac)
            pz = z0 + dz * frac
            pw = 0.045 if k in (0, n_steps) else 0.024
            mesh_utils.add_box(bm, hx - pw, py - pw, pz, hx + pw, py + pw, pz + rail_h - 0.04, mat_rail)
    else:
        dx = sx1 - sx0
        step_d = dx / n_steps
        for i in range(n_steps):
            sz_top = z0 + (i + 1) * step_h
            sz_bot = max(z0, z0 + i * step_h - 0.04)
            if direction == "E":
                ua = sx0 + i * step_d
                ub = sx0 + (i + 1) * step_d
                mesh_utils.add_box(bm, ua, sy0, sz_bot, min(sx1, ub + 0.02), sy1, sz_top, mat_tread)
            else:
                ub = sx1 - i * step_d
                ua = sx1 - (i + 1) * step_d
                mesh_utils.add_box(bm, max(sx0, ua - 0.02), sy0, sz_bot, ub, sy1, sz_top, mat_tread)

        foot_run = min(0.60, dx * 0.12)
        if direction == "E":
            carr_pts = [(sx0, z0), (sx0 + foot_run, z0), (sx1, z1 - 0.34), (sx1, z1 - 0.05)]
        else:
            carr_pts = [(sx1, z0), (sx1 - foot_run, z0), (sx0, z1 - 0.34), (sx0, z1 - 0.05)]
        _add_sloped_prism(bm, "X", sy0 + 0.02, sy1 - 0.02, carr_pts, mat_carriage)

        hy = (sy0 + 0.045) if handrail_side == "S" else (sy1 - 0.045)
        if direction == "E":
            rail_pts = [(sx0, z0 + rail_h - 0.07), (sx1, z1 + rail_h - 0.07), (sx1, z1 + rail_h), (sx0, z0 + rail_h)]
        else:
            rail_pts = [(sx1, z0 + rail_h - 0.07), (sx0, z1 + rail_h - 0.07), (sx0, z1 + rail_h), (sx1, z0 + rail_h)]
        _add_sloped_prism(bm, "X", hy - 0.045, hy + 0.045, rail_pts, mat_rail)
        for k in range(0, n_steps + 1, 2):
            frac = k / n_steps
            px = (sx0 + dx * frac) if direction == "E" else (sx1 - dx * frac)
            pz = z0 + dz * frac
            pw = 0.045 if k in (0, n_steps) else 0.024
            mesh_utils.add_box(bm, px - pw, hy - pw, pz, px + pw, hy + pw, pz + rail_h - 0.04, mat_rail)


def _add_oculus_ring_y(
    bm: bmesh.types.BMesh,
    cx: float,
    y0: float,
    y1: float,
    cz: float,
    r_in: float,
    r_out: float,
    n_seg: int,
    mat_idx: int,
) -> None:
    """Add a closed 3D circular stone/wood ring in the XZ plane extruded along Y (0 open edges)."""
    f_out, f_in, b_out, b_in = [], [], [], []
    for i in range(n_seg):
        a = 2.0 * math.pi * i / n_seg
        ca, sa = math.cos(a), math.sin(a)
        f_out.append(bm.verts.new((cx + r_out * ca, y0, cz + r_out * sa)))
        f_in.append(bm.verts.new((cx + r_in * ca, y0, cz + r_in * sa)))
        b_out.append(bm.verts.new((cx + r_out * ca, y1, cz + r_out * sa)))
        b_in.append(bm.verts.new((cx + r_in * ca, y1, cz + r_in * sa)))
    created = []
    for i in range(n_seg):
        ni = (i + 1) % n_seg
        for fv in (
            (f_out[i], f_out[ni], f_in[ni], f_in[i]),
            (b_in[i], b_in[ni], b_out[ni], b_out[i]),
            (f_out[i], b_out[i], b_out[ni], f_out[ni]),
            (f_in[ni], b_in[ni], b_in[i], f_in[i]),
        ):
            f = bm.faces.new(fv)
            f.material_index = mat_idx
            created.append(f)
    bmesh.ops.recalc_face_normals(bm, faces=created)


def _add_disc_y(
    bm: bmesh.types.BMesh,
    cx: float,
    y0: float,
    y1: float,
    cz: float,
    radius: float,
    n_seg: int,
    mat_idx: int,
) -> None:
    """Add a closed cylinder/disc aligned along the Y axis (0 open boundary edges)."""
    vf, vb = [], []
    for i in range(n_seg):
        a = 2.0 * math.pi * i / n_seg
        px = cx + radius * math.cos(a)
        pz = cz + radius * math.sin(a)
        vf.append(bm.verts.new((px, y0, pz)))
        vb.append(bm.verts.new((px, y1, pz)))
    created = []
    created.append(bm.faces.new(list(reversed(vf))))
    created.append(bm.faces.new(vb))
    for i in range(n_seg):
        ni = (i + 1) % n_seg
        created.append(bm.faces.new((vf[i], vf[ni], vb[ni], vb[i])))
    for f in created:
        f.material_index = mat_idx
    bmesh.ops.recalc_face_normals(bm, faces=created)


def _add_basketball_court(bm: bmesh.types.BMesh, x0: float, y0: float, x1: float, y1: float, z: float, y_offset: float = 0.0) -> None:
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1) + y_offset
    cw, cl = min(15.0, (x1 - x0) - 8.0), min(26.0, (y1 - y0) - 10.0)
    mx0, mx1 = cx - cw * 0.5, cx + cw * 0.5
    my0, my1 = cy - cl * 0.5, cy + cl * 0.5
    lw = 0.12
    zt = z + 0.015

    # Perimeter + center line + center circle + painted key zones
    mesh_utils.add_box(bm, mx0, my0, z, mx1, my0 + lw, zt, BM["marking_white"])
    mesh_utils.add_box(bm, mx0, my1 - lw, z, mx1, my1, zt, BM["marking_white"])
    mesh_utils.add_box(bm, mx0, my0, z, mx0 + lw, my1, zt, BM["marking_white"])
    mesh_utils.add_box(bm, mx1 - lw, my0, z, mx1, my1, zt, BM["marking_white"])
    mesh_utils.add_box(bm, mx0, cy - lw * 0.5, z, mx1, cy + lw * 0.5, zt, BM["marking_white"])

    # Center jump circle (closed 3D 16-segment ring so zero open boundary edges exist)
    n_seg = 16
    r_in, r_out = 1.72, 1.84
    b_out, b_in, t_out, t_in = [], [], [], []
    for i in range(n_seg):
        a = 2.0 * math.pi * i / n_seg
        ca, sa = math.cos(a), math.sin(a)
        b_out.append(bm.verts.new((cx + r_out * ca, cy + r_out * sa, z)))
        b_in.append(bm.verts.new((cx + r_in * ca, cy + r_in * sa, z)))
        t_out.append(bm.verts.new((cx + r_out * ca, cy + r_out * sa, zt)))
        t_in.append(bm.verts.new((cx + r_in * ca, cy + r_in * sa, zt)))
    for i in range(n_seg):
        ni = (i + 1) % n_seg
        for fv in (
            (t_out[i], t_out[ni], t_in[ni], t_in[i]),
            (b_in[i], b_in[ni], b_out[ni], b_out[i]),
            (b_out[i], b_out[ni], t_out[ni], t_out[i]),
            (t_in[i], t_in[ni], b_in[ni], b_in[i]),
        ):
            f = bm.faces.new(fv)
            f.material_index = BM["marking_white"]

    for end_y, dir_y in ((my0 + 1.2, 1.0), (my1 - 1.2, -1.0)):
        # Key lane lines
        ky0, ky1 = min(end_y - dir_y * 1.2, end_y + dir_y * 4.6), max(end_y - dir_y * 1.2, end_y + dir_y * 4.6)
        mesh_utils.add_box(bm, cx - 2.45, ky0, z, cx - 2.45 + lw, ky1, zt, BM["marking_white"])
        mesh_utils.add_box(bm, cx + 2.45 - lw, ky0, z, cx + 2.45, ky1, zt, BM["marking_white"])
        ft_y = end_y + dir_y * 4.6
        mesh_utils.add_box(bm, cx - 2.45, ft_y - lw * 0.5, z, cx + 2.45, ft_y + lw * 0.5, zt, BM["marking_white"])

        # Hoop support, glass backboard, red metal rim & hanging net ring
        post_y = end_y - dir_y * 1.1
        mesh_utils.add_box(bm, cx - 0.10, post_y - 0.10, z, cx + 0.10, post_y + 0.10, z + 3.6, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, cx - 0.08, min(post_y, end_y), z + 3.35, cx + 0.08, max(post_y, end_y), z + 3.52, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, cx - 0.90, end_y - 0.04, z + 2.90, cx + 0.90, end_y + 0.04, z + 3.95, BM["glass_window"])
        mesh_utils.add_box(bm, cx - 0.92, end_y - 0.06, z + 2.88, cx + 0.92, end_y + 0.06, z + 2.94, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, cx - 0.92, end_y - 0.06, z + 3.92, cx + 0.92, end_y + 0.06, z + 3.98, BM["frame_dark_alu"])
        rim_y = end_y + dir_y * 0.38
        mesh_utils.add_box(bm, cx - 0.24, rim_y - 0.24, z + 3.03, cx + 0.24, rim_y + 0.24, z + 3.07, BM["ext_brick_warm"])
        mesh_utils.add_cylinder_z(bm, cx, rim_y, z + 2.65, z + 3.03, 0.19, 10, BM["marking_white"])


def _find_gym1_west_door_y(layout: dict) -> float:
    """Compute exact Blender Y center of the 1F corridor door into gym_1 (matches build_architecture GYM1_DOOR)."""
    f1 = layout["floors"][1]
    grid = f1["grid"]
    gx0, gr0, gx1, gr1 = layout["site"]["standalone_specs"]["gym_1"]["bbox"]
    corr_rows = [r for r in range(gr0, gr1) if int(grid[r, gx0 - 1]) == config.CID_CORRIDOR]
    if corr_rows:
        r_min, r_max = min(corr_rows), max(corr_rows) + 1
        y0 = (config.GRID_H - r_max) * config.CELL_M
        y1 = (config.GRID_H - r_min) * config.CELL_M
        return 0.5 * (y0 + y1)
    # Fallback center
    return 64.5


def _build_gym(key: str, spec: dict, mats: list, col: bpy.types.Collection, gym1_west_door_y: float | None = None) -> None:
    """Taisho brick-and-plaster gymnasium with pitched Ibushi-Kawara roof, brick buttresses & full gym_1 interior."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.6
    z0 = config.GROUND_PLINTH_H
    wt = 0.36
    dado_h = 3.2
    is_gym1 = key == "gym_1"
    # For gym_1, offset West exterior face to x0 + 0.20 (2cm clear of MainBuilding East stone belt courses/sills at x0 + 0.18)
    # so ZERO triangles intersect MainBuilding 1F/2F/3F walls, belt courses, or 3F East corridor!
    wx0 = (x0 + 0.20) if is_gym1 else x0

    mesh_utils.add_box(bm, wx0, y0, 0.0, x1, y1, z0 - 0.02, BM["concrete_plinth"])
    mesh_utils.add_box(bm, wx0 + wt, y0 + wt, z0 - 0.02, x1 - wt, y1 - wt, z0, BM["floor_wood_gym"])
    _add_basketball_court(bm, wx0 + wt, y0 + wt, x1 - wt, y1 - wt, z0, y_offset=-3.0 if is_gym1 else 0.0)

    cl_z0 = z0 + eh - 2.9
    cl_z1 = z0 + eh - 0.75

    def gym_openings(u0, u1, has_entrance=False, custom_doors=None):
        ops = []
        span = u1 - u0
        n = max(3, int(span // 5.5))
        bw = span / n
        for i in range(n):
            bu0, bu1 = u0 + i * bw + 0.85, u0 + (i + 1) * bw - 0.85
            if bu1 - bu0 > 1.0:
                ops.append({"u0": bu0, "u1": bu1, "z0": cl_z0, "z1": cl_z1, "kind": "window"})
        if has_entrance:
            mid = 0.5 * (u0 + u1)
            ops = [o for o in ops if o["u1"] < mid - 2.8 or o["u0"] > mid + 2.8]
            ops.append({"u0": mid - 2.4, "u1": mid + 2.4, "z0": z0, "z1": z0 + 2.8, "kind": "door_glass"})
        if custom_doors:
            for cd in custom_doors:
                ops.append(cd)
        return ops

    south_doors = None
    west_doors = None
    if is_gym1:
        # South courtyard entrance double door (openable!)
        south_doors = [{"u0": cx - 1.5, "u1": cx + 1.5, "z0": z0, "z1": z0 + 2.55, "kind": "door_double"}]
        # West 1F Teaching Building corridor portal (matching GYM1_DOOR opening; leaf carved in export)
        wdy = gym1_west_door_y if gym1_west_door_y is not None else 64.5
        west_doors = [{"u0": wdy - 1.0, "u1": wdy + 1.0, "z0": z0, "z1": z0 + 2.30, "kind": "door_double"}]

    # Lower brick dado + upper plaster clerestory walls
    for wall_tag, axis, coord, u0, u1, ent, cdoors in (
        ("S", "X", y0 + wt * 0.5, wx0, x1, False, south_doors),
        ("N", "X", y1 - wt * 0.5, wx0, x1, False, None),
        ("E", "Y", x1 - wt * 0.5, y0, y1, False, None),
        ("W", "Y", wx0 + wt * 0.5, y0, y1, key == "gym_2", west_doors),
    ):
        mesh_utils.add_wall_with_openings(
            bm, axis, coord, u0, u1, z0, z0 + eh, wt, gym_openings(u0, u1, ent, cdoors),
            BM["ext_wall_cream"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
            mat_wainscot=BM["ext_brick_warm"], wainscot_h=dado_h, mat_sill_stone=BM["ext_wall_accent"],
        )
        # Carved stone stringcourse above brick dado & at eave cornice (never protrude west of wx0 on gym_1!)
        if is_gym1 and wall_tag == "W":
            continue
        sc_u0 = u0 if (is_gym1 and axis == "X") else (u0 - 0.08)
        ec_u0 = u0 if (is_gym1 and axis == "X") else (u0 - 0.10)
        mesh_utils._wall_box(bm, axis, coord, sc_u0, u1 + 0.08, z0 + dado_h - 0.10, z0 + dado_h + 0.14, wt + 0.14, BM["ext_wall_accent"])
        mesh_utils._wall_box(bm, axis, coord, ec_u0, u1 + 0.10, z0 + eh - 0.22, z0 + eh + 0.04, wt + 0.18, BM["ext_wall_accent"])

    # Red brick buttress pilasters along East & West walls (omit gym_1 West pilasters facing MainBuilding so min X stays >= wx0)
    for i in range(0, 8):
        py = y0 + (y1 - y0) * i / 7.0
        mesh_utils.add_box(bm, x1 - 0.10, py - 0.30, 0.0, x1 + 0.28, py + 0.30, z0 + eh, BM["ext_brick_warm"])
        if not is_gym1:
            mesh_utils.add_box(bm, wx0 - 0.28, py - 0.30, 0.0, wx0 + 0.10, py + 0.30, z0 + eh, BM["ext_brick_warm"])

    # Traditional pitched Japanese Ibushi-Kawara hip roof with verdigris copper ridge
    # For gym_1, zero West overhang at wx0 = 138.125 so eave stays completely outside MainBuilding 3F East corridor!
    mesh_utils.add_pitched_hip_roof(
        bm, wx0, y0, x1, y1, z0 + eh, z0 + rh,
        BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"],
        overhang=1.0, overhang_w=0.0 if is_gym1 else None,
    )

    # Rich interior & exterior entry details for open First Gymnasium (第一体育馆)
    if is_gym1:
        # 1. South courtyard granite entrance steps + Taisho eaves canopy
        mesh_utils.add_box(bm, cx - 2.4, y0 - 1.2, 0.0, cx + 2.4, y0, z0 * 0.5, BM["concrete_plinth"])
        mesh_utils.add_box(bm, cx - 2.2, y0 - 0.65, z0 * 0.5, cx + 2.2, y0, z0, BM["concrete_plinth"])
        mesh_utils.add_gable_roof_along(
            bm, cx - 2.6, y0 - 1.8, cx + 2.6, y0 + 0.1, z0 + 3.05, z0 + 4.10, "Y",
            BM["roof_tile_terracotta"], BM["ext_wall_accent"], BM["observatory_dome"], overhang=0.35,
        )
        mesh_utils.add_box(bm, cx - 2.3, y0 - 1.5, 0.0, cx - 2.1, y0 - 1.3, z0 + 3.05, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, cx + 2.1, y0 - 1.5, 0.0, cx + 2.3, y0 - 1.3, z0 + 3.05, BM["frame_dark_alu"])

        # 2. Interior hardwood wainscot paneling along all 4 walls (split around West & South doorways)
        wh = z0 + 2.35
        wdy = gym1_west_door_y if gym1_west_door_y is not None else 64.5
        # Threshold floor bridge connecting MainBuilding corridor seamlessly into Gym1 West doorway (clear of 1F frame at x0+0.14)
        mesh_utils.add_box(bm, x0 + 0.145, wdy - 1.00, 0.0, wx0 + wt, wdy + 1.00, z0 - 0.002, BM["floor_wood_gym"])
        mesh_utils.add_box(bm, wx0 + wt, y1 - wt - 0.06, z0, x1 - wt, y1 - wt, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, x1 - wt - 0.06, y0 + wt, z0, x1 - wt, y1 - wt, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, wx0 + wt, y0 + wt, z0, cx - 1.65, y0 + wt + 0.06, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, cx + 1.65, y0 + wt, z0, x1 - wt, y0 + wt + 0.06, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, wx0 + wt, y0 + wt, z0, wx0 + wt + 0.06, wdy - 1.15, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, wx0 + wt, wdy + 1.15, z0, wx0 + wt + 0.06, y1 - wt, wh, BM["wood_wainscot"])

        # 3. North Assembly Stage (礼堂舞台) with center steps, burgundy curtains & podium
        st_x0, st_x1 = x0 + 5.0, x1 - 5.0
        st_y0, st_y1 = y1 - 7.0, y1 - wt - 0.06
        st_h = 0.92
        mesh_utils.add_box(bm, st_x0, st_y0, z0, st_x1, st_y1, z0 + st_h - 0.04, BM["furn_dark_wood"])
        mesh_utils.add_box(bm, st_x0, st_y0, z0 + st_h - 0.04, st_x1, st_y1, z0 + st_h, BM["floor_wood_gym"])
        # Stage center stairs (4 wooden risers)
        for si in range(4):
            sy_a = st_y0 - 1.40 + si * 0.35
            mesh_utils.add_box(bm, cx - 2.0, sy_a, z0, cx + 2.0, sy_a + 0.35, z0 + st_h * (si + 1) / 4.0, BM["stair_tread"])
        # Proscenium side curtains & top valance in Taisho deep burgundy
        mesh_utils.add_box(bm, st_x0, st_y0, z0 + st_h, st_x0 + 2.6, st_y0 + 0.45, z0 + eh - 0.6, BM["furn_fabric_blue"])
        mesh_utils.add_box(bm, st_x1 - 2.6, st_y0, z0 + st_h, st_x1, st_y0 + 0.45, z0 + eh - 0.6, BM["furn_fabric_blue"])
        mesh_utils.add_box(bm, st_x0, st_y0, z0 + eh - 1.65, st_x1, st_y0 + 0.50, z0 + eh - 0.45, BM["furn_fabric_blue"])
        # Stage backdrop panel & speaker's podium
        mesh_utils.add_box(bm, cx - 7.5, st_y1 - 0.35, z0 + st_h, cx + 7.5, st_y1 - 0.15, z0 + st_h + 4.4, BM["wood_wainscot"])
        mesh_utils.add_box(bm, cx - 4.2, st_y0 + 1.4, z0 + st_h, cx - 3.3, st_y0 + 2.1, z0 + st_h + 1.15, BM["furn_dark_wood"])

        # 4. Exposed dark-timber roof trusses & 12 suspended high-bay lamps (glow at night!)
        for ty in [y0 + 6.0 + i * 6.0 for i in range(6)]:
            if ty < y1 - 2.0:
                mesh_utils.add_box(bm, wx0 + wt, ty - 0.14, z0 + eh - 0.45, x1 - wt, ty + 0.14, z0 + eh - 0.10, BM["wood_beam"])
                mesh_utils.add_box(bm, cx - 0.12, ty - 0.10, z0 + eh - 0.10, cx + 0.12, ty + 0.10, z0 + rh - 0.6, BM["wood_beam"])
        for lx in (cx - 11.0, cx, cx + 11.0):
            for ly in (y0 + 8.0, y0 + 17.0, y0 + 26.0, y0 + 35.0):
                mesh_utils.add_cylinder_z(bm, lx, ly, z0 + eh - 1.05, z0 + eh - 0.20, 0.04, 6, BM["metal_steel_light"])
                mesh_utils.add_box(bm, lx - 0.48, ly - 0.48, z0 + eh - 1.22, lx + 0.48, ly + 0.48, z0 + eh - 1.02, BM["frame_dark_alu"])
                mesh_utils.add_box(bm, lx - 0.38, ly - 0.38, z0 + eh - 1.32, lx + 0.38, ly + 0.38, z0 + eh - 1.18, BM["lamp_milk_glass"])

        # 5. Sideline wooden spectator benches (East & West)
        for by in (y0 + 8.0, y0 + 14.0, y0 + 20.0, y0 + 26.0):
            # East benches
            mesh_utils.add_box(bm, x1 - 2.6, by - 2.1, z0 + 0.42, x1 - 1.8, by + 2.1, z0 + 0.48, BM["furn_desk_top"])
            for ly in (by - 1.7, by, by + 1.7):
                mesh_utils.add_box(bm, x1 - 2.5, ly - 0.06, z0, x1 - 1.9, ly + 0.06, z0 + 0.42, BM["furn_dark_wood"])
            # West benches (skip near corridor doorway)
            if abs(by - wdy) > 3.2:
                mesh_utils.add_box(bm, x0 + 1.8, by - 2.1, z0 + 0.42, x0 + 2.6, by + 2.1, z0 + 0.48, BM["furn_desk_top"])
                for ly in (by - 1.7, by, by + 1.7):
                    mesh_utils.add_box(bm, x0 + 1.9, ly - 0.06, z0, x0 + 2.5, ly + 0.06, z0 + 0.42, BM["furn_dark_wood"])

        # 6. East wall wooden gymnastic stall bars (肋木) & SE sports ball rack
        for sb_y in (y0 + 11.0, y0 + 17.0, y0 + 23.0):
            mesh_utils.add_box(bm, x1 - wt - 0.22, sb_y - 0.65, z0, x1 - wt - 0.10, sb_y - 0.57, z0 + 2.55, BM["furn_dark_wood"])
            mesh_utils.add_box(bm, x1 - wt - 0.22, sb_y + 0.57, z0, x1 - wt - 0.10, sb_y + 0.65, z0 + 2.55, BM["furn_dark_wood"])
            for rz in [z0 + 0.25 + k * 0.24 for k in range(10)]:
                mesh_utils.add_box(bm, x1 - wt - 0.18, sb_y - 0.58, rz, x1 - wt - 0.12, sb_y + 0.58, rz + 0.04, BM["furn_desk_top"])
        # Sports equipment ball cage near SE corner
        mesh_utils.add_box(bm, x1 - 5.5, y0 + 1.8, z0, x1 - 3.9, y0 + 2.8, z0 + 0.95, BM["metal_steel_light"])
        mesh_utils.add_box(bm, x1 - 5.4, y0 + 1.9, z0 + 0.10, x1 - 4.0, y0 + 2.7, z0 + 0.85, BM["ext_brick_warm"])
        # West wall mounted manual scoreboard
        mesh_utils.add_box(bm, wx0 + wt + 0.04, cy - 2.2, z0 + 3.2, wx0 + wt + 0.20, cy + 2.2, z0 + 4.8, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, wx0 + wt + 0.18, cy - 2.0, z0 + 3.35, wx0 + wt + 0.24, cy + 2.0, z0 + 4.65, BM["roof_membrane"])

    if spec.get("stair_bbox"):
        sx0, sy0, sx1, sy1 = config.bbox_to_world(*spec["stair_bbox"])
        mesh_utils.add_stair_flight(bm, sx0, sy0, sx1, sy1, 0.0, z0, "E", BM["concrete_plinth"], BM["concrete_plinth"], BM["frame_dark_alu"], is_exterior=True)
        mesh_utils.add_gable_roof_along(bm, sx0 + 0.8, sy0 + 0.5, x0 + 0.2, sy1 - 0.5, z0 + 3.4, z0 + 5.0, "X", BM["roof_tile_terracotta"], BM["ext_wall_cream"], BM["observatory_dome"], overhang=0.45)

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_theatre(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Grand Taisho Red-Brick Neo-Classical Auditorium (大正赤レンガ講堂) with portico & kawara roof."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    fh = spec["flytower_h"]
    z0 = config.GROUND_PLINTH_H + 0.25
    wt = 0.42
    cx = 0.5 * (x0 + x1)

    # Dressed Tohoku granite base
    mesh_utils.add_box(bm, x0 - 0.2, y0 - 0.2, 0.0, x1 + 0.2, y1 + 0.2, z0, BM["concrete_plinth"])

    # South front grand red-brick facade with tall Taisho windows & wooden-glass foyer doors
    s_ops = [
        {"u0": cx - 7.5, "u1": cx + 7.5, "z0": z0, "z1": z0 + 3.8, "kind": "door_glass"},
        {"u0": cx - 7.5, "u1": cx + 7.5, "z0": z0 + 4.8, "z1": z0 + eh - 1.6, "kind": "curtain_window"},
    ]
    for wx in (x0 + 7.0, x0 + 14.0, x0 + 21.0, x1 - 21.0, x1 - 14.0, x1 - 7.0):
        s_ops.append({"u0": wx - 1.4, "u1": wx + 1.4, "z0": z0 + 4.65, "z1": z0 + eh - 1.8, "kind": "window"})

    mesh_utils.add_wall_with_openings(
        bm, "X", y0 + wt * 0.5, x0, x1, z0, z0 + eh, wt, s_ops,
        BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
        mat_sill_stone=BM["ext_wall_accent"],
    )

    # Tall side windows on East & West auditorium walls (piano-nobile sills cleanly above z0+4.55 stone belt course)
    side_ops = []
    for fy in [y0 + 5.5 + i * 5.2 for i in range(6)]:
        side_ops.append({"u0": fy - 1.3, "u1": fy + 1.3, "z0": z0 + 4.65, "z1": z0 + eh - 1.8, "kind": "window"})
    mesh_utils.add_wall_with_openings(bm, "Y", x0 + wt * 0.5, y0, y1, z0, z0 + eh, wt, side_ops, BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
    mesh_utils.add_wall_with_openings(bm, "Y", x1 - wt * 0.5, y0, y1, z0, z0 + eh, wt, side_ops, BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
    mesh_utils.add_box(bm, x0, y1 - wt, z0, x1, y1, z0 + eh, BM["ext_brick_warm"])

    # Stone cornice bands & corner stone quoins (classic Taisho Meiji-Taisho brick-and-stone bands)
    mesh_utils.add_box(bm, x0 - 0.25, y0 - 0.25, z0 + 4.1, x1 + 0.25, y1 + 0.25, z0 + 4.55, BM["ext_wall_accent"])
    mesh_utils.add_box(bm, x0 - 0.35, y0 - 0.35, z0 + eh - 0.45, x1 + 0.35, y1 + 0.35, z0 + eh + 0.05, BM["ext_wall_accent"])

    # Sweeping Ibushi-Kawara hip roof + elevated brick stage flytower with hipped kawara cap
    mesh_utils.add_pitched_hip_roof(bm, x0, y0, x1, y1, z0 + eh, z0 + eh + 5.4, BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"], overhang=1.1)
    ft_x0, ft_x1 = cx - 15.0, cx + 15.0
    ft_y0, ft_y1 = y1 - 15.0, y1 - 2.0
    mesh_utils.add_box(bm, ft_x0, ft_y0, z0 + eh + 1.0, ft_x1, ft_y1, z0 + fh, BM["ext_brick_warm"])
    mesh_utils.add_box(bm, ft_x0 - 0.25, ft_y0 - 0.25, z0 + fh - 0.30, ft_x1 + 0.25, ft_y1 + 0.25, z0 + fh + 0.05, BM["ext_wall_accent"])
    mesh_utils.add_pitched_hip_roof(bm, ft_x0, ft_y0, ft_x1, ft_y1, z0 + fh, z0 + fh + 2.6, BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"], overhang=0.65)

    # Classical Taisho South entrance portico (6 stone columns + gabled kawara pediment roof + stone steps)
    sx0, sy0, sx1, sy1 = config.bbox_to_world(*spec["stair_bbox"])
    mesh_utils.add_stair_flight(bm, sx0, sy0, sx1, sy1, 0.0, z0, "N", BM["concrete_plinth"], BM["concrete_plinth"], BM["frame_dark_alu"], is_exterior=True)
    port_x0, port_x1 = sx0 - 1.5, sx1 + 1.5
    port_y0 = sy0 + 1.2
    mesh_utils.add_box(bm, port_x0, port_y0, z0 + 4.3, port_x1, y0 + 0.2, z0 + 4.85, BM["ext_wall_accent"])
    mesh_utils.add_gable_roof_along(bm, port_x0, port_y0, port_x1, y0 + 0.2, z0 + 4.85, z0 + 6.9, "Y", BM["roof_tile_terracotta"], BM["ext_wall_accent"], BM["observatory_dome"], overhang=0.55)
    for i in range(6):
        px = port_x0 + 0.8 + (port_x1 - port_x0 - 1.6) * i / 5.0
        mesh_utils.add_cylinder_z(bm, px, port_y0 + 0.7, z0, z0 + 4.3, 0.26, 14, BM["ext_wall_accent"])

    # ---- Theatre Facade Facelift (Closed/Watertight Taisho Grand Auditorium) ----
    # 1. Projecting Cast-Iron & Glass South Entrance Marquee Canopy over portico steps
    mq_x0, mq_x1 = cx - 5.2, cx + 5.2
    mq_y0, mq_y1 = port_y0 - 2.4, port_y0 + 0.05
    mq_z0, mq_z1 = z0 + 3.65, z0 + 4.05
    # Ornate cast-iron fascia perimeter frame + brass trim molding & central crest
    mesh_utils.add_box(bm, mq_x0, mq_y0, mq_z0, mq_x1, mq_y0 + 0.16, mq_z1, BM["metal_steel_light"])
    mesh_utils.add_box(bm, mq_x0, mq_y1 - 0.14, mq_z0, mq_x1, mq_y1, mq_z1, BM["metal_steel_light"])
    mesh_utils.add_box(bm, mq_x0, mq_y0 + 0.16, mq_z0, mq_x0 + 0.16, mq_y1 - 0.14, mq_z1, BM["metal_steel_light"])
    mesh_utils.add_box(bm, mq_x1 - 0.16, mq_y0 + 0.16, mq_z0, mq_x1, mq_y1 - 0.14, mq_z1, BM["metal_steel_light"])
    mesh_utils.add_box(bm, mq_x0 - 0.04, mq_y0 - 0.04, mq_z0 - 0.05, mq_x1 + 0.04, mq_y0 + 0.06, mq_z0 + 0.04, BM["brass_gold"])
    mesh_utils.add_box(bm, mq_x0 - 0.04, mq_y0 - 0.04, mq_z1 - 0.03, mq_x1 + 0.04, mq_y0 + 0.06, mq_z1 + 0.05, BM["brass_gold"])
    mesh_utils.add_box(bm, cx - 2.1, mq_y0 - 0.08, mq_z0 + 0.04, cx + 2.1, mq_y0, mq_z1 + 0.14, BM["metal_steel_light"])
    mesh_utils.add_box(bm, cx - 1.9, mq_y0 - 0.10, mq_z0 + 0.10, cx + 1.9, mq_y0 - 0.06, mq_z1 + 0.06, BM["brass_gold"])
    # Ribbed cast-iron rafters & vintage glass canopy glazing
    mesh_utils.add_box(bm, mq_x0 + 0.16, mq_y0 + 0.16, mq_z1 - 0.12, mq_x1 - 0.16, mq_y1 - 0.14, mq_z1 - 0.05, BM["glass_window"])
    n_raf = 8
    for ri in range(1, n_raf):
        rx = mq_x0 + (mq_x1 - mq_x0) * ri / n_raf
        mesh_utils.add_box(bm, rx - 0.04, mq_y0 + 0.16, mq_z0 + 0.08, rx + 0.04, mq_y1 - 0.14, mq_z1 - 0.02, BM["metal_steel_light"])
    # 4 inclined cast-iron tension tie-rods anchoring marquee to portico entablature + marquee soffit lamps
    for tx in (mq_x0 + 0.45, cx - 2.3, cx + 2.3, mq_x1 - 0.45):
        tie_pts = [(mq_y0 + 0.30, mq_z1), (mq_y0 + 0.38, mq_z1), (port_y0 + 0.04, z0 + 4.66), (port_y0 + 0.04, z0 + 4.58)]
        _add_sloped_prism(bm, "Y", tx - 0.03, tx + 0.03, tie_pts, BM["metal_steel_light"])
    for bi in range(7):
        bx = mq_x0 + 0.7 + (mq_x1 - mq_x0 - 1.4) * bi / 6.0
        mesh_utils.add_box(bm, bx - 0.08, mq_y0 + 0.35, mq_z0 - 0.12, bx + 0.08, mq_y0 + 0.51, mq_z0, BM["lamp_milk_glass"])

    # 2. Two Framed Wooden Performance Poster Boards flanking the grand entrance doors
    for px in (cx - 9.05, cx + 9.05):
        pb_w = 1.85
        pb_z0, pb_z1 = z0 + 1.05, z0 + 3.20
        # Dark walnut showcase frame & projecting cornice hood
        mesh_utils.add_box(bm, px - pb_w * 0.5, y0 - 0.18, pb_z0, px + pb_w * 0.5, y0, pb_z1, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, px - pb_w * 0.5 - 0.10, y0 - 0.28, pb_z1, px + pb_w * 0.5 + 0.10, y0, pb_z1 + 0.14, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, px - pb_w * 0.5 - 0.06, y0 - 0.24, pb_z0 - 0.08, px + pb_w * 0.5 + 0.06, y0, pb_z0, BM["ext_wall_accent"])
        # Cork pinboard backing + dual Taisho playbill sheets + brass trim & protective glass
        mesh_utils.add_box(bm, px - pb_w * 0.5 + 0.12, y0 - 0.20, pb_z0 + 0.12, px + pb_w * 0.5 - 0.12, y0 - 0.16, pb_z1 - 0.12, BM["cork_board"])
        mesh_utils.add_box(bm, px - 0.72, y0 - 0.215, pb_z0 + 0.30, px - 0.06, y0 - 0.195, pb_z1 - 0.26, BM["marking_white"])
        mesh_utils.add_box(bm, px + 0.06, y0 - 0.215, pb_z0 + 0.30, px + 0.72, y0 - 0.195, pb_z1 - 0.26, BM["furn_fabric_blue"])
        mesh_utils.add_box(bm, px - pb_w * 0.5 + 0.10, y0 - 0.24, pb_z0 + 0.10, px + pb_w * 0.5 - 0.10, y0 - 0.22, pb_z1 - 0.10, BM["glass_window"])
        for bx in (px - pb_w * 0.5 + 0.08, px + pb_w * 0.5 - 0.08):
            mesh_utils.add_box(bm, bx - 0.04, y0 - 0.25, pb_z0 + 0.08, bx + 0.04, y0 - 0.18, pb_z0 + 0.16, BM["brass_gold"])
            mesh_utils.add_box(bm, bx - 0.04, y0 - 0.25, pb_z1 - 0.16, bx + 0.04, y0 - 0.18, pb_z1 - 0.08, BM["brass_gold"])

    # 3. Decorative Brick Pediment Cornice & Round Oculus Medallion on the South Portico Gable
    ped_z0 = z0 + 4.85
    ped_z1 = z0 + 6.90
    mesh_utils.add_box(bm, port_x0 - 0.16, port_y0 - 0.18, ped_z0 - 0.10, port_x1 + 0.16, port_y0 + 0.02, ped_z0 + 0.10, BM["ext_brick_warm"])
    # Classical dentil blocks beneath the pediment bed-molding
    n_dent = 18
    for di in range(n_dent):
        dx_d = port_x0 + 0.35 + (port_x1 - port_x0 - 0.70) * di / (n_dent - 1)
        mesh_utils.add_box(bm, dx_d - 0.12, port_y0 - 0.16, ped_z0 - 0.22, dx_d + 0.12, port_y0, ped_z0 - 0.10, BM["ext_wall_accent"])
    # Raking brick-and-stone gable cornice moldings framing the tympanum triangle
    left_rake = [(port_x0 - 0.10, ped_z0), (cx, ped_z1 + 0.06), (cx, ped_z1 - 0.16), (port_x0 + 0.55, ped_z0)]
    right_rake = [(port_x1 + 0.10, ped_z0), (port_x1 - 0.55, ped_z0), (cx, ped_z1 - 0.16), (cx, ped_z1 + 0.06)]
    _add_sloped_prism(bm, "X", port_y0 - 0.16, port_y0 + 0.02, left_rake, BM["ext_brick_warm"])
    _add_sloped_prism(bm, "X", port_y0 - 0.16, port_y0 + 0.02, right_rake, BM["ext_brick_warm"])
    # Round Oculus Medallion centered in the South gable tympanum
    oc_cz = ped_z0 + 0.88
    _add_oculus_ring_y(bm, cx, port_y0 - 0.20, port_y0 + 0.02, oc_cz, 0.48, 0.66, 20, BM["ext_wall_accent"])
    _add_oculus_ring_y(bm, cx, port_y0 - 0.16, port_y0 + 0.02, oc_cz, 0.40, 0.48, 20, BM["frame_dark_alu"])
    _add_disc_y(bm, cx, port_y0 - 0.11, port_y0 - 0.04, oc_cz, 0.41, 20, BM["furn_dark_wood"])
    _add_disc_y(bm, cx, port_y0 - 0.15, port_y0 - 0.11, oc_cz, 0.41, 20, BM["glass_window"])
    # Brass radial cross muntins + 4 carved red-brick keystones at N/S/E/W
    mesh_utils.add_box(bm, cx - 0.42, port_y0 - 0.18, oc_cz - 0.03, cx + 0.42, port_y0 - 0.13, oc_cz + 0.03, BM["brass_gold"])
    mesh_utils.add_box(bm, cx - 0.03, port_y0 - 0.18, oc_cz - 0.42, cx + 0.03, port_y0 - 0.13, oc_cz + 0.42, BM["brass_gold"])
    for kx, kz, kw, kh in (
        (cx, oc_cz + 0.62, 0.18, 0.22),
        (cx, oc_cz - 0.62, 0.18, 0.22),
        (cx - 0.62, oc_cz, 0.22, 0.18),
        (cx + 0.62, oc_cz, 0.22, 0.18),
    ):
        mesh_utils.add_box(bm, kx - kw * 0.5, port_y0 - 0.23, kz - kh * 0.5, kx + kw * 0.5, port_y0 + 0.02, kz + kh * 0.5, BM["ext_brick_warm"])

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_canteen(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Open 2-story Taisho brick-and-plaster dining hall (食堂) with interior staircase, wainscot & gable roof."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.0
    z0 = config.GROUND_PLINTH_H
    wt = 0.28
    in_x0, in_x1 = x0 + wt, x1 - wt
    in_y0, in_y1 = y0 + wt, y1 - wt

    # Granite foundation plinth + 1F finished oiled wood floor (z = [0.30, 0.34])
    mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, z0, BM["concrete_plinth"])
    mesh_utils.add_box(bm, in_x0, in_y0, z0, in_x1, in_y1, z0 + 0.04, BM["floor_wood_classroom"])

    # Clean granite exterior entrance steps outside South doorway x=[100.2, 103.8], y=[y0-1.0, y0] (0.0 -> z0)
    mesh_utils.add_box(bm, 100.2, y0 - 1.0, 0.0, 103.8, y0 - 0.5, z0 * 0.5, BM["concrete_plinth"])
    mesh_utils.add_box(bm, 100.2, y0 - 0.5, 0.0, 103.8, y0, z0, BM["concrete_plinth"])

    # 2F Floor Slab (z=[3.65, 3.90], ceiling_white underside + floor_terrazzo top) cut around NW stair hole
    st_cut_x0, st_cut_x1 = 90.28, 92.75
    st_cut_y0, st_cut_y1 = 92.8, 99.9
    _add_slab_with_cutout(
        bm, in_x0, in_y0, in_x1, in_y1, 3.65, 3.90,
        st_cut_x0, st_cut_y0, st_cut_x1, st_cut_y1,
        BM["ceiling_white"], BM["floor_terrazzo"], top_thick=0.05,
    )
    # Seamless top landing cap connecting step 16 (y=99.6) flush into 2F slab north edge (y=99.9)
    mesh_utils.add_box(bm, st_cut_x0, 99.6, 3.65, st_cut_x1, st_cut_y1, 3.85, BM["ceiling_white"])
    mesh_utils.add_box(bm, st_cut_x0, 99.6, 3.85, st_cut_x1, st_cut_y1, 3.90, BM["floor_terrazzo"])

    # Interior 1F->2F Wooden Staircase in NW corner (sx=[90.40, 92.60], sy=[93.0, 99.6], climbing North)
    _add_custom_interior_stair(
        bm, 90.40, 93.0, 92.60, 99.6, z0, 3.90, "N", 16, "E",
        BM["stair_tread"], BM["furn_dark_wood"], BM["frame_dark_alu"],
    )

    # Sturdy 1.05m wooden stairwell guardrails along 2F opening East (x=92.75) & South (y=92.8) edges
    mesh_utils.add_balustrade(bm, "Y", 92.81, 92.74, 99.90, 3.90, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "X", 92.74, 90.30, 92.81, 3.90, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])

    # 2F Ceiling (z=[7.25, 7.50]) sealing attic cleanly beneath gable roof (zero roof light leaks)
    mesh_utils.add_box(bm, x0 + 0.04, y0 + 0.04, 7.25, x1 - 0.04, y1 - 0.04, 7.40, BM["ceiling_white"])
    mesh_utils.add_box(bm, x0 + 0.04, y0 + 0.04, 7.40, x1 - 0.04, y1 - 0.04, 7.50, BM["concrete_plinth"])

    # Exposed ceiling timber beams on 1F (clear of NW stairwell) and 2F
    for bx in (93.6, 97.2, 100.8, 104.4, 108.0, 111.6):
        mesh_utils.add_box(bm, bx - 0.10, in_y0, 3.47, bx + 0.10, in_y1, 3.65, BM["wood_beam"])
        mesh_utils.add_box(bm, bx - 0.10, in_y0, 7.07, bx + 0.10, in_y1, 7.25, BM["wood_beam"])
    mesh_utils.add_box(bm, 91.40, in_y0, 7.07, 91.60, in_y1, 7.25, BM["wood_beam"])

    # Exterior 1F/2F walls + interior wood wainscoting (split cleanly around doors & windows)
    for fidx in (0, 1):
        fz0 = z0 + fidx * 3.6
        fz1 = fz0 + 3.6

        def dining_ops(u0: float, u1: float, is_south_1f: bool = False) -> list[dict]:
            if is_south_1f:
                # Centered carvable double door x=[100.70, 103.30], z=[z0, z0+2.45] flanked by 3 symmetric windows each side
                ops = [{"u0": 100.70, "u1": 103.30, "z0": fz0, "z1": fz0 + 2.45, "kind": "door_double"}]
                for seg_a, seg_b in ((u0, 100.20), (103.80, u1)):
                    bw = (seg_b - seg_a) / 3.0
                    for i in range(3):
                        ops.append({"u0": seg_a + i * bw + 0.50, "u1": seg_a + (i + 1) * bw - 0.50, "z0": fz0 + 0.85, "z1": fz0 + 2.80, "kind": "window"})
                return ops
            ops = []
            n = max(3, int((u1 - u0) // 3.8))
            bw = (u1 - u0) / n
            for i in range(n):
                ops.append({"u0": u0 + i * bw + 0.50, "u1": u0 + (i + 1) * bw - 0.50, "z0": fz0 + 0.85, "z1": fz0 + 2.80, "kind": "window"})
            return ops

        wmat = BM["ext_brick_warm"] if fidx == 0 else BM["ext_wall_cream"]
        wall_defs = (
            ("X", y0 + wt * 0.5, x0, x1, fidx == 0, in_y0, +1.0, in_x0, in_x1),
            ("X", y1 - wt * 0.5, x0, x1, False, in_y1, -1.0, in_x0, in_x1),
            ("Y", x0 + wt * 0.5, y0, y1, False, in_x0, +1.0, in_y0, in_y1),
            ("Y", x1 - wt * 0.5, y0, y1, False, in_x1, -1.0, in_y0, in_y1),
        )
        for axis, coord, u0, u1, is_s1f, inner_face, in_sign, wu0, wu1 in wall_defs:
            ops = dining_ops(u0, u1, is_s1f)
            mesh_utils.add_wall_with_openings(
                bm, axis, coord, u0, u1, fz0, fz1, wt, ops,
                wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
                mat_sill_stone=BM["ext_wall_accent"],
            )
            _add_interior_wainscot(
                bm, axis, inner_face, in_sign, wu0, wu1, fz0, 1.15, ops,
                BM["wood_wainscot"], BM["frame_dark_alu"],
            )

    # Hollow exterior stone stringcourse & pitched smoked-kawara gable roof
    _add_perimeter_cornice(bm, x0, y0, x1, y1, z0 + 3.45, z0 + 3.72, 0.16, BM["ext_wall_accent"])
    mesh_utils.add_gable_roof_along(bm, x0, y0, x1, y1, z0 + eh, z0 + rh, "X", BM["roof_tile_terracotta"], BM["ext_wall_cream"], BM["observatory_dome"], overhang=0.85)

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_museum(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Open Heritage Taisho Red-Brick School History Museum (校史馆) with 1F-2F galleries, staircase & hidden 2F door."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.2
    z0 = config.GROUND_PLINTH_H + 0.20  # 0.50m
    wt = 0.34
    cx = 0.5 * (x0 + x1)
    in_x0, in_x1 = x0 + wt, x1 - wt
    in_y0, in_y1 = y0 + wt, y1 - wt

    # Granite plinth + 1F finished oiled wood floor (z=[0.50, 0.54])
    mesh_utils.add_box(bm, x0 - 0.15, y0 - 0.15, 0.0, x1 + 0.15, y1 + 0.15, z0, BM["concrete_plinth"])
    mesh_utils.add_box(bm, in_x0, in_y0, z0, in_x1, in_y1, z0 + 0.04, BM["floor_wood_classroom"])

    # 2F Floor Slab (z=[3.85, 4.10]) cut cleanly around West stairwell hole x=[18.34, 20.60], y=[55.3, 62.4]
    st_cut_x0, st_cut_x1 = 18.34, 20.60
    st_cut_y0, st_cut_y1 = 55.3, 62.4
    _add_slab_with_cutout(
        bm, in_x0, in_y0, in_x1, in_y1, 3.85, 4.10,
        st_cut_x0, st_cut_y0, st_cut_x1, st_cut_y1,
        BM["ceiling_white"], BM["floor_terrazzo"], top_thick=0.05,
    )
    # Seamless top landing cap connecting step 16 (y=62.1) flush into 2F floor (y=62.4)
    mesh_utils.add_box(bm, st_cut_x0, 62.1, 3.85, st_cut_x1, st_cut_y1, 4.05, BM["ceiling_white"])
    mesh_utils.add_box(bm, st_cut_x0, 62.1, 4.05, st_cut_x1, st_cut_y1, 4.10, BM["floor_terrazzo"])

    # Interior 1F->2F Vintage Wooden Staircase along West wall (sx=[18.45, 20.45], sy=[55.5, 62.1], climbing North)
    _add_custom_interior_stair(
        bm, 18.45, 55.5, 20.45, 62.1, z0, 4.10, "N", 16, "E",
        BM["stair_tread"], BM["furn_dark_wood"], BM["frame_dark_alu"],
    )

    # 1.05m wooden guardrails on East (x=20.60) & South (y=55.3) edges of 2F stairwell opening
    mesh_utils.add_balustrade(bm, "Y", 20.66, 55.24, 62.40, 4.10, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "X", 55.24, 18.34, 20.66, 4.10, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])

    # 2F Ceiling (z=[7.45, 7.70]) sealing hip roof attic cleanly + exposed dark timber ceiling beams
    mesh_utils.add_box(bm, x0 + 0.04, y0 + 0.04, 7.45, x1 - 0.04, y1 - 0.04, 7.60, BM["ceiling_white"])
    mesh_utils.add_box(bm, x0 + 0.04, y0 + 0.04, 7.60, x1 - 0.04, y1 - 0.04, 7.70, BM["concrete_plinth"])
    for bx in (22.0, 25.5, 29.0, 32.5):
        mesh_utils.add_box(bm, bx - 0.10, in_y0, 3.67, bx + 0.10, in_y1, 3.85, BM["wood_beam"])
        mesh_utils.add_box(bm, bx - 0.10, in_y0, 7.27, bx + 0.10, in_y1, 7.45, BM["wood_beam"])

    # Exterior 1F/2F red-brick walls + warm interior wainscoting (1F 0.50..1.70, 2F 4.10..5.30)
    for fidx in (0, 1):
        fz0 = z0 + fidx * 3.6
        fz1 = fz0 + 3.6

        def classic_ops(u0: float, u1: float, is_front: bool = False, is_north_2f: bool = False) -> list[dict]:
            ops = []
            n = 4
            bw = (u1 - u0) / n
            for i in range(n):
                if is_front and fidx == 0 and i in (1, 2):
                    continue
                if is_north_2f and i == 0:
                    # Shift NW window slightly West so x=[21.5, 22.6] sits on a clean solid brick wall pier
                    ops.append({"u0": u0 + 0.65, "u1": 21.15, "z0": fz0 + 0.85, "z1": fz0 + 2.80, "kind": "window"})
                    continue
                ops.append({"u0": u0 + i * bw + 0.85, "u1": u0 + (i + 1) * bw - 0.85, "z0": fz0 + 0.85, "z1": fz0 + 2.80, "kind": "window"})
            if is_front and fidx == 0:
                ops.append({"u0": cx - 1.3, "u1": cx + 1.3, "z0": fz0, "z1": fz0 + 2.60, "kind": "door_double"})
            return ops

        wall_defs = (
            ("X", y0 + wt * 0.5, x0, x1, True, False, in_y0, +1.0, in_x0, in_x1),
            ("X", y1 - wt * 0.5, x0, x1, False, fidx == 1, in_y1, -1.0, in_x0, in_x1),
            ("Y", x0 + wt * 0.5, y0, y1, False, False, in_x0, +1.0, in_y0, in_y1),
            ("Y", x1 - wt * 0.5, y0, y1, False, False, in_x1, -1.0, in_y0, in_y1),
        )
        for axis, coord, u0, u1, fr, is_n2f, inner_face, in_sign, wu0, wu1 in wall_defs:
            ops = classic_ops(u0, u1, fr, is_n2f)
            mesh_utils.add_wall_with_openings(
                bm, axis, coord, u0, u1, fz0, fz1, wt, ops,
                BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
                mat_sill_stone=BM["ext_wall_accent"],
            )
            wainscot_ops = list(ops)
            if is_n2f:
                # Split 2F North interior wainscot cleanly around the hidden back-room door x=[21.5, 22.6]
                wainscot_ops.append({"u0": 21.48, "u1": 22.62, "z0": fz0, "z1": fz0 + 2.10, "kind": "door_single"})
            _add_interior_wainscot(
                bm, axis, inner_face, in_sign, wu0, wu1, fz0, 1.20, wainscot_ops,
                BM["wood_wainscot"], BM["frame_dark_alu"],
            )

    # Hidden Back-Room Door Easter Egg on 2F North interior wall: x=[21.5, 22.6], y=[67.08, 67.18], z=[4.10, 6.20]
    mesh_utils.add_box(bm, 21.50, 67.08, 4.10, 21.58, 67.18, 6.20, BM["frame_dark_alu"])
    mesh_utils.add_box(bm, 22.52, 67.08, 4.10, 22.60, 67.18, 6.20, BM["frame_dark_alu"])
    mesh_utils.add_box(bm, 21.58, 67.08, 6.12, 22.52, 67.18, 6.20, BM["frame_dark_alu"])
    # Recessed dark-wood door leaf & subtle wainscot-blended inset panels (uses furn_dark_wood so door carvers leave it intact)
    mesh_utils.add_box(bm, 21.58, 67.12, 4.10, 22.52, 67.18, 6.12, BM["furn_dark_wood"])
    mesh_utils.add_box(bm, 21.68, 67.095, 4.24, 22.42, 67.12, 5.04, BM["wood_wainscot"])
    mesh_utils.add_box(bm, 21.68, 67.095, 5.18, 22.42, 67.12, 5.98, BM["wood_wainscot"])
    # Antique brass handle & keyhole escutcheon
    mesh_utils.add_box(bm, 22.36, 67.05, 5.00, 22.44, 67.12, 5.18, BM["brass_gold"])
    mesh_utils.add_box(bm, 22.32, 67.02, 5.07, 22.42, 67.06, 5.12, BM["brass_gold"])

    # Hollow exterior stone belt courses & pitched hip roof
    _add_perimeter_cornice(bm, x0, y0, x1, y1, z0 + 3.45, z0 + 3.75, 0.20, BM["ext_wall_accent"])
    _add_perimeter_cornice(bm, x0, y0, x1, y1, z0 + eh - 0.28, z0 + eh + 0.05, 0.28, BM["ext_wall_accent"])
    mesh_utils.add_pitched_hip_roof(bm, x0, y0, x1, y1, z0 + eh, z0 + rh, BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"], overhang=0.95)

    # Grand elevated granite portico & South steps (y=[43.5, 49.5] rising 0.0->0.50), keeping x=[25.0, 29.0] 100% clear!
    sx0, sy0, sx1, sy1 = config.bbox_to_world(*spec["stair_bbox"])
    port_y0 = y0 - 2.6  # 46.9m
    # Elevated flat granite portico porch platform (y=[46.9, 49.5], z=0.0..0.50)
    mesh_utils.add_box(bm, cx - 3.6, port_y0, 0.0, cx + 3.6, y0, z0, BM["concrete_plinth"])
    # Broad granite South steps (y=[43.5, 46.9], x=[24.0, 30.0]) leading straight onto portico porch
    mesh_utils.add_stair_flight(bm, sx0, sy0, sx1, port_y0, 0.0, z0, "N", BM["concrete_plinth"], BM["concrete_plinth"], BM["frame_dark_alu"], is_exterior=True)
    # Portico entablature, gabled kawara pediment & 4 classical stone columns positioned outside center walk path x=[25.0, 29.0]
    mesh_utils.add_box(bm, cx - 3.6, port_y0, z0 + 3.55, cx + 3.6, y0 + 0.1, z0 + 4.05, BM["ext_wall_accent"])
    mesh_utils.add_gable_roof_along(bm, cx - 3.5, port_y0 + 0.1, cx + 3.5, y0 + 0.1, z0 + 4.05, z0 + 5.55, "Y", BM["roof_tile_terracotta"], BM["ext_wall_accent"], BM["observatory_dome"], overhang=0.45)
    for px in (cx - 3.25, cx - 2.25, cx + 2.25, cx + 3.25):
        mesh_utils.add_cylinder_z(bm, px, y0 - 2.1, z0, z0 + 3.55, 0.20, 12, BM["ext_wall_accent"])

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_observatory(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Open 3-story Meiji/Taisho astronomical tower + 4F observation deck & walkable hollow verdigris copper dome."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    z0 = config.GROUND_PLINTH_H  # 0.30m
    wt = 0.34
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)  # (186.0, 177.0)
    in_x0, in_x1 = x0 + wt, x1 - wt  # [180.34, 191.66]
    in_y0, in_y1 = y0 + wt, y1 - wt  # [171.34, 182.66]

    # Granite plinth + 1F finished oiled wood floor (z=[0.30, 0.34])
    mesh_utils.add_box(bm, x0 - 0.15, y0 - 0.15, 0.0, x1 + 0.15, y1 + 0.15, z0, BM["concrete_plinth"])
    mesh_utils.add_box(bm, in_x0, in_y0, z0, in_x1, in_y1, z0 + 0.04, BM["floor_wood_classroom"])

    # ---- 3 Interior Floors + 3 Non-Overlapping Perimeter Stair Flights ----
    # Flight 1 (1F->2F): West wall going North x=[180.50, 182.30], y=[173.8, 180.4], z=0.30->3.90
    _add_custom_interior_stair(
        bm, 180.50, 173.8, 182.30, 180.4, 0.30, 3.90, "N", 16, "E",
        BM["stair_tread"], BM["furn_dark_wood"], BM["frame_dark_alu"],
    )
    _add_slab_with_cutout(
        bm, in_x0, in_y0, in_x1, in_y1, 3.65, 3.90,
        180.34, 173.6, 182.45, 180.7,
        BM["ceiling_white"], BM["floor_terrazzo"], top_thick=0.05,
    )
    # Seamless top landing cap for Flight 1 (y=180.4..180.7)
    mesh_utils.add_box(bm, 180.34, 180.4, 3.65, 182.45, 180.7, 3.85, BM["ceiling_white"])
    mesh_utils.add_box(bm, 180.34, 180.4, 3.85, 182.45, 180.7, 3.90, BM["floor_terrazzo"])
    # 2F stairwell guardrails (East & South edges of Flight 1 opening)
    mesh_utils.add_balustrade(bm, "Y", 182.51, 173.54, 180.70, 3.90, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "X", 173.54, 180.34, 182.51, 3.90, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])

    # Flight 2 (2F->3F): North wall going East x=[182.8, 189.4], y=[180.6, 182.4], z=3.90->7.50
    _add_custom_interior_stair(
        bm, 182.8, 180.6, 189.4, 182.4, 3.90, 7.50, "E", 16, "S",
        BM["stair_tread"], BM["furn_dark_wood"], BM["frame_dark_alu"],
    )
    _add_slab_with_cutout(
        bm, in_x0, in_y0, in_x1, in_y1, 7.25, 7.50,
        182.6, 180.45, 189.7, 182.66,
        BM["ceiling_white"], BM["floor_terrazzo"], top_thick=0.05,
    )
    # Seamless top landing cap for Flight 2 (x=189.4..189.7)
    mesh_utils.add_box(bm, 189.4, 180.45, 7.25, 189.7, 182.66, 7.45, BM["ceiling_white"])
    mesh_utils.add_box(bm, 189.4, 180.45, 7.45, 189.7, 182.66, 7.50, BM["floor_terrazzo"])
    # 3F stairwell guardrails (South & West edges of Flight 2 opening)
    mesh_utils.add_balustrade(bm, "X", 180.39, 182.54, 189.70, 7.50, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "Y", 182.54, 180.39, 182.66, 7.50, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])

    # Flight 3 (3F->4F): East wall going South x=[189.7, 191.5], y=[173.8, 180.4], z=7.50->11.10
    _add_custom_interior_stair(
        bm, 189.7, 173.8, 191.5, 180.4, 7.50, 11.10, "S", 16, "W",
        BM["stair_tread"], BM["furn_dark_wood"], BM["frame_dark_alu"],
    )

    # Exterior 1F/2F/3F walls + hollow exterior belt courses + interior wood wainscoting
    for fidx in (0, 1, 2):
        fz0 = z0 + fidx * 3.6
        # Stop 3F outer walls 0.12m below 4F deck surface (embedded inside the 0.25m deck slab) to eliminate Z-fighting at z=11.10
        fz1 = (fz0 + 3.6) if fidx < 2 else (z0 + eh - 0.12)
        wmat = BM["ext_brick_warm"] if fidx < 2 else BM["ext_wall_cream"]
        s_ops = (
            [{"u0": cx - 1.1, "u1": cx + 1.1, "z0": fz0, "z1": fz0 + 2.45, "kind": "door_double"}]
            if fidx == 0
            else [{"u0": cx - 1.2, "u1": cx + 1.2, "z0": fz0 + 0.9, "z1": fz0 + 2.65, "kind": "window"}]
        )
        side_ops = [{"u0": cy - 1.2, "u1": cy + 1.2, "z0": fz0 + 0.9, "z1": fz0 + 2.65, "kind": "window"}]
        n_ops = [{"u0": cx - 1.2, "u1": cx + 1.2, "z0": fz0 + 0.9, "z1": fz0 + 2.65, "kind": "window"}]
        wall_defs = (
            ("X", y0 + wt * 0.5, x0, x1, s_ops, in_y0, +1.0, in_x0, in_x1),
            ("X", y1 - wt * 0.5, x0, x1, n_ops, in_y1, -1.0, in_x0, in_x1),
            ("Y", x0 + wt * 0.5, y0, y1, side_ops, in_x0, +1.0, in_y0, in_y1),
            ("Y", x1 - wt * 0.5, y0, y1, side_ops, in_x1, -1.0, in_y0, in_y1),
        )
        for axis, coord, u0, u1, ops, inner_face, in_sign, wu0, wu1 in wall_defs:
            mesh_utils.add_wall_with_openings(
                bm, axis, coord, u0, u1, fz0, fz1, wt, ops,
                wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
                mat_sill_stone=BM["ext_wall_accent"],
            )
            _add_interior_wainscot(
                bm, axis, inner_face, in_sign, wu0, wu1, fz0, 1.15, ops,
                BM["wood_wainscot"], BM["frame_dark_alu"],
            )
        if fidx < 2:
            _add_perimeter_cornice(bm, x0, y0, x1, y1, fz1 - 0.18, fz1 + 0.04, 0.16, BM["ext_wall_accent"])

    # ---- 4F Roof Observation Deck (z4 = 11.10m) cut cleanly around Flight 3 stairwell ----
    z_deck = z0 + eh  # 11.10m
    _add_slab_with_cutout(
        bm, x0 - 0.25, y0 - 0.25, x1 + 0.25, y1 + 0.25, z_deck - 0.25, z_deck,
        189.55, 173.6, 191.66, 180.7,
        BM["ceiling_white"], BM["ext_wall_accent"], top_thick=0.10,
    )
    # Seamless top landing cap at South end of Flight 3 (y=173.6..173.8)
    mesh_utils.add_box(bm, 189.55, 173.6, z_deck - 0.25, 191.66, 173.8, z_deck - 0.10, BM["ceiling_white"])
    mesh_utils.add_box(bm, 189.55, 173.6, z_deck - 0.10, 191.66, 173.8, z_deck, BM["ext_wall_accent"])
    # Exterior 4F deck perimeter balustrades
    mesh_utils.add_balustrade(bm, "X", y0, x0, x1, z_deck, 1.10, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "X", y1, x0, x1, z_deck, 1.10, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "Y", x0, y0, y1, z_deck, 1.10, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "Y", x1, y0, y1, z_deck, 1.10, BM["frame_dark_alu"], BM["ext_wall_accent"])
    # 4F stairwell safety railings along West (x=189.55) & North (y=180.7) edges of Flight 3 cutout
    mesh_utils.add_balustrade(bm, "Y", 189.49, 173.60, 180.76, z_deck, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "X", 180.76, 189.49, 191.66, z_deck, 1.05, BM["frame_dark_alu"], BM["ext_wall_accent"])

    # ---- Accessible Hollow Circular Stone Drum + Thick Solidified Verdigris Copper Dome ----
    # Sized at r_out=3.42, r_in=3.08 centered at (186.0, 177.0) so drum max X = 189.42 stays cleanly West
    # of the 4F Flight 3 stairwell cutout (189.55) & safety rail (189.49) with ZERO clipping or floating overhang,
    # while leaving a spacious 6.16m-diameter circular interior chamber around Asset_ObservatoryTelescope!
    r_out = 3.42
    r_in = 3.08
    drum_h = 1.50
    z_base = z_deck + drum_h  # 12.60m
    n_seg = 32
    # South (-Y = 270 deg) is sector boundary 24; arch_sectors {22,23,24,25} = +/-22.5 deg => 2.36m wide South portal
    arch_sectors = {22, 23, 24, 25}
    slit_sectors = {27, 28}  # South-East sky observation slit (~304..326 deg)

    # 1. Hollow circular stone drum (embedded 4cm into 4F deck slab to prevent coplanar floor Z-fighting, 0 open edges)
    drum_faces = []
    d_bo, d_bi, d_to, d_ti = [], [], [], []
    z_drum_bot = z_deck - 0.04
    for si in range(n_seg):
        a = 2.0 * math.pi * si / n_seg
        ca, sa = math.cos(a), math.sin(a)
        d_bo.append(bm.verts.new((cx + r_out * ca, cy + r_out * sa, z_drum_bot)))
        d_bi.append(bm.verts.new((cx + r_in * ca, cy + r_in * sa, z_drum_bot)))
        d_to.append(bm.verts.new((cx + r_out * ca, cy + r_out * sa, z_base)))
        d_ti.append(bm.verts.new((cx + r_in * ca, cy + r_in * sa, z_base)))

    for si in range(n_seg):
        if si in arch_sectors:
            continue
        nsi = (si + 1) % n_seg
        for f_idx, fv in enumerate((
            (d_bo[si], d_bo[nsi], d_to[nsi], d_to[si]),  # outer wall (smooth)
            (d_bi[nsi], d_bi[si], d_ti[si], d_ti[nsi]),  # inner wall (smooth)
            (d_to[si], d_to[nsi], d_ti[nsi], d_ti[si]),  # top ring (flat)
            (d_bi[si], d_bi[nsi], d_bo[nsi], d_bo[si]),  # bottom ring (flat)
        )):
            f = bm.faces.new(fv)
            f.material_index = BM["ext_wall_accent"]
            f.smooth = f_idx in (0, 1)
            drum_faces.append(f)
        # Close vertical jamb caps where drum meets South archway
        if (si - 1) % n_seg in arch_sectors:
            f = bm.faces.new((d_bi[si], d_bo[si], d_to[si], d_ti[si]))
            f.material_index = BM["ext_wall_accent"]
            f.smooth = False
            drum_faces.append(f)
        if nsi in arch_sectors:
            f = bm.faces.new((d_bo[nsi], d_bi[nsi], d_ti[nsi], d_to[nsi]))
            f.material_index = BM["ext_wall_accent"]
            f.smooth = False
            drum_faces.append(f)
    bmesh.ops.recalc_face_normals(bm, faces=drum_faces)

    # 2. Thick double-walled verdigris copper hemisphere dome (embedded 2cm into drum top to eliminate seam Z-fighting)
    # First latitude band spans 0..0.32 rad -> z_in reaches 12.58 + 3.08*sin(0.32) = 13.55m (2.45m clear portal height!)
    phi_levels = [0.0, 0.32, 0.48, 0.64, 0.80, 0.96, 1.12, 1.28, 1.43]
    n_ring = len(phi_levels)
    rings_o, rings_i = [], []
    z_dome_base = z_base - 0.02
    for phi in phi_levels:
        cp, sp = math.cos(phi), math.sin(phi)
        ro_r, zo_r = r_out * cp, z_dome_base + r_out * sp
        ri_r, zi_r = r_in * cp, z_dome_base + r_in * sp
        row_o, row_i = [], []
        for si in range(n_seg):
            a = 2.0 * math.pi * si / n_seg
            ca, sa = math.cos(a), math.sin(a)
            row_o.append(bm.verts.new((cx + ro_r * ca, cy + ro_r * sa, zo_r)))
            row_i.append(bm.verts.new((cx + ri_r * ca, cy + ri_r * sa, zi_r)))
        rings_o.append(row_o)
        rings_i.append(row_i)
    apex_o = bm.verts.new((cx, cy, z_dome_base + r_out))
    apex_i = bm.verts.new((cx, cy, z_dome_base + r_in))

    def dome_active(ri: int, si: int) -> bool:
        return not (ri == 0 and si in arch_sectors)

    dome_faces = []
    for ri in range(n_ring - 1):
        for si in range(n_seg):
            if not dome_active(ri, si):
                continue
            nsi = (si + 1) % n_seg
            mat_patch = BM["metal_steel_light"] if si in slit_sectors else BM["observatory_dome"]
            fo = bm.faces.new((rings_o[ri][si], rings_o[ri][nsi], rings_o[ri + 1][nsi], rings_o[ri + 1][si]))
            fi = bm.faces.new((rings_i[ri][nsi], rings_i[ri][si], rings_i[ri + 1][si], rings_i[ri + 1][nsi]))
            fo.material_index = mat_patch
            fi.material_index = BM["int_wall_white"] if si not in slit_sectors else BM["metal_steel_light"]
            fo.smooth = True
            fi.smooth = True
            dome_faces.extend((fo, fi))

            # Stitch every open boundary edge between outer & inner shells -> 0 open boundary edges!
            if ri == 0 or not dome_active(ri - 1, si):
                f_bot = bm.faces.new((rings_o[ri][si], rings_i[ri][si], rings_i[ri][nsi], rings_o[ri][nsi]))
                f_bot.material_index = BM["frame_dark_alu"] if (ri > 0) else BM["ext_wall_accent"]
                f_bot.smooth = False
                dome_faces.append(f_bot)
            if not dome_active(ri, (si - 1) % n_seg):
                f_l = bm.faces.new((rings_i[ri][si], rings_o[ri][si], rings_o[ri + 1][si], rings_i[ri + 1][si]))
                f_l.material_index = BM["frame_dark_alu"]
                f_l.smooth = False
                dome_faces.append(f_l)
            if not dome_active(ri, nsi):
                f_r = bm.faces.new((rings_o[ri][nsi], rings_i[ri][nsi], rings_i[ri + 1][nsi], rings_o[ri + 1][nsi]))
                f_r.material_index = BM["frame_dark_alu"]
                f_r.smooth = False
                dome_faces.append(f_r)

    # Top polar cap (always active for all sectors)
    for si in range(n_seg):
        nsi = (si + 1) % n_seg
        mat_patch = BM["metal_steel_light"] if si in slit_sectors else BM["observatory_dome"]
        fo = bm.faces.new((rings_o[-1][si], rings_o[-1][nsi], apex_o))
        fi = bm.faces.new((rings_i[-1][nsi], rings_i[-1][si], apex_i))
        fo.material_index = mat_patch
        fi.material_index = BM["int_wall_white"] if si not in slit_sectors else BM["metal_steel_light"]
        fo.smooth = True
        fi.smooth = True
        dome_faces.extend((fo, fi))
    bmesh.ops.recalc_face_normals(bm, faces=dome_faces)

    # Raised dark-steel observation slit frame ribs flanking SE sky shutter (sectors 27 & 29)
    for rib_si in (27, 29):
        a = 2.0 * math.pi * rib_si / n_seg
        ca, sa = math.cos(a), math.sin(a)
        for ri in range(n_ring - 1):
            p0, p1 = phi_levels[ri], phi_levels[ri + 1]
            pm = 0.5 * (p0 + p1)
            rm = (r_out + 0.04) * math.cos(pm)
            zm = z_base + (r_out + 0.04) * math.sin(pm)
            mesh_utils.add_box(bm, cx + rm * ca - 0.06, cy + rm * sa - 0.06, zm - 0.06, cx + rm * ca + 0.06, cy + rm * sa + 0.06, zm + 0.06, BM["metal_steel_light"])

    # Walkable South exterior granite entrance steps x=[183.0, 189.0], y=[168.0, 171.0], 0.0 -> 0.30
    sx0, sy0, sx1, sy1 = config.bbox_to_world(*spec["stair_bbox"])
    mesh_utils.add_stair_flight(bm, sx0, sy0, sx1, sy1, 0.0, z0, "N", BM["concrete_plinth"], BM["concrete_plinth"], BM["frame_dark_alu"], is_exterior=True)

    obs_obj = mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)
    if obs_obj is not None:
        dome_idx = BM["observatory_dome"]
        obs_obj.data.polygons.foreach_set("use_smooth", [p.material_index == dome_idx for p in obs_obj.data.polygons])


def build_standalone_buildings(layout: dict, mat_lib: dict[str, bpy.types.Material]) -> list[str]:
    col = mesh_utils.ensure_collection("05_Standalone_Buildings")
    mats = [mat_lib[k] for k in BMAT_KEYS]
    specs = layout["site"]["standalone_specs"]

    gym1_west_door_y = _find_gym1_west_door_y(layout)
    _build_gym("gym_1", specs["gym_1"], mats, col, gym1_west_door_y=gym1_west_door_y)
    _build_gym("gym_2", specs["gym_2"], mats, col)
    _build_theatre(specs["theatre"], mats, col)
    _build_canteen(specs["canteen"], mats, col)
    _build_museum(specs["museum"], mats, col)
    _build_observatory(specs["observatory"], mats, col)

    return [specs[k]["name_cn"] for k in ("gym_1", "gym_2", "theatre", "canteen", "museum", "observatory")]
