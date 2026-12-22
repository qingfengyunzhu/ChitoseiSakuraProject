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
    """Taisho brick-and-plaster gymnasium with pitched Ibushi-Kawara roof, full gym_1 interior + covered corridor & night lighting."""
    bm = bmesh.new()
    raw_x0, y0, raw_x1, y1 = config.bbox_to_world(*spec["bbox"])
    is_gym1 = key == "gym_1"
    shift_x = config.GYM1_SHIFT_X if is_gym1 else 0.0
    x0, x1 = raw_x0 + shift_x, raw_x1 + shift_x
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.6
    z0 = config.GROUND_PLINTH_H
    wt = 0.36
    dado_h = 3.2
    wdy = gym1_west_door_y if gym1_west_door_y is not None else 64.5

    mesh_utils.add_box(bm, wx0, y0, 0.0, x1, y1, z0 - 0.02, BM["concrete_plinth"])
    mesh_utils.add_box(bm, wx0 + wt, y0 + wt, z0 - 0.02, x1 - wt, y1 - wt, z0, BM["floor_wood_gym"])
    _add_basketball_court(bm, wx0 + wt, y0 + wt, x1 - wt, y1 - wt, z0, y_offset=-3.0 if is_gym1 else 0.0)

    cl_z0 = z0 + eh - 2.9
    cl_z1 = z0 + eh - 0.75

    def clerestory_openings(u0, u1):
        ops = []
        span = u1 - u0
        n = max(3, int(span // 5.5))
        bw = span / n
        for i in range(n):
            bu0, bu1 = u0 + i * bw + 0.85, u0 + (i + 1) * bw - 0.85
            if bu1 - bu0 > 1.0:
                ops.append({"u0": bu0, "u1": bu1, "z0": cl_z0, "z1": cl_z1, "kind": "window"})
        return ops

    # Build lower red-brick dado tier (z0..z0+dado_h) & upper plaster clerestory tier (z0+dado_h..z0+eh) separately
    # so ground-level doors NEVER collide with high clerestory windows in add_wall_with_openings!
    south_doors = [{"u0": cx - 1.5, "u1": cx + 1.5, "z0": z0, "z1": z0 + 2.55, "kind": "door_double"}] if is_gym1 else []
    gym2_west_doors = [{"u0": cy - 2.4, "u1": cy + 2.4, "z0": z0, "z1": z0 + 2.80, "kind": "door_glass"}] if key == "gym_2" else []

    for wall_tag, axis, coord, u0, u1, lower_ops in (
        ("S", "X", y0 + wt * 0.5, x0, x1, south_doors),
        ("N", "X", y1 - wt * 0.5, x0, x1, []),
        ("E", "Y", x1 - wt * 0.5, y0, y1, []),
        ("W", "Y", x0 + wt * 0.5, y0, y1, gym2_west_doors),
    ):
        if is_gym1 and wall_tag == "W":
            # Open wooden-framed archway portal connecting cleanly to the 3.0m glazed covered corridor (no blocking wall!)
            p_u0, p_u1, p_z1 = wdy - 1.15, wdy + 1.15, z0 + 2.45
            mesh_utils._wall_box(bm, "Y", coord, y0, p_u0, z0, z0 + dado_h, wt, BM["ext_brick_warm"])
            mesh_utils._wall_box(bm, "Y", coord, p_u1, y1, z0, z0 + dado_h, wt, BM["ext_brick_warm"])
            mesh_utils._wall_box(bm, "Y", coord, p_u0, p_u1, p_z1, z0 + dado_h, wt, BM["ext_brick_warm"])
            # Dark timber portal surround trim
            mesh_utils._wall_box(bm, "Y", coord, p_u0 - 0.08, p_u0, z0, p_z1 + 0.08, wt + 0.06, BM["frame_dark_alu"])
            mesh_utils._wall_box(bm, "Y", coord, p_u1, p_u1 + 0.08, z0, p_z1 + 0.08, wt + 0.06, BM["frame_dark_alu"])
            mesh_utils._wall_box(bm, "Y", coord, p_u0 - 0.08, p_u1 + 0.08, p_z1, p_z1 + 0.10, wt + 0.08, BM["frame_dark_alu"])
        else:
            mesh_utils.add_wall_with_openings(
                bm, axis, coord, u0, u1, z0, z0 + dado_h, wt, lower_ops,
                BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
                mat_sill_stone=BM["ext_wall_accent"],
            )

        # Upper cream-plaster clerestory wall with full window rhythm
        mesh_utils.add_wall_with_openings(
            bm, axis, coord, u0, u1, z0 + dado_h, z0 + eh, wt, clerestory_openings(u0, u1),
            BM["ext_wall_cream"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
            mat_sill_stone=BM["ext_wall_accent"],
        )
        # Exterior carved stone stringcourse & eave cornice
        mesh_utils._wall_box(bm, axis, coord, u0 - 0.08, u1 + 0.08, z0 + dado_h - 0.10, z0 + dado_h + 0.14, wt + 0.14, BM["ext_wall_accent"])
        mesh_utils._wall_box(bm, axis, coord, u0 - 0.10, u1 + 0.10, z0 + eh - 0.22, z0 + eh + 0.04, wt + 0.18, BM["ext_wall_accent"])

    # Red brick buttress pilasters along East & West walls (skip gym_1 corridor attachment zone!)
    for i in range(0, 8):
        py = y0 + (y1 - y0) * i / 7.0
        mesh_utils.add_box(bm, x1 - 0.10, py - 0.30, 0.0, x1 + 0.28, py + 0.30, z0 + eh, BM["ext_brick_warm"])
        if not (is_gym1 and abs(py - wdy) < 2.2):
            mesh_utils.add_box(bm, x0 - 0.28, py - 0.30, 0.0, x0 + 0.10, py + 0.30, z0 + eh, BM["ext_brick_warm"])

    # Traditional pitched Japanese Ibushi-Kawara hip roof (symmetrical overhang on all 4 sides — clears Main Building!)
    mesh_utils.add_pitched_hip_roof(
        bm, x0, y0, x1, y1, z0 + eh, z0 + rh,
        BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"],
        overhang=0.85,
    )

    # Suspended high-bay milk-glass lamps inside BOTH gym_1 and gym_2 (glow warmly at night!)
    for lx in (cx - 11.0, cx, cx + 11.0):
        for ly in (y0 + 8.0, y0 + 17.0, y0 + 26.0, y0 + 35.0):
            mesh_utils.add_cylinder_z(bm, lx, ly, z0 + eh - 1.05, z0 + eh - 0.20, 0.04, 6, BM["metal_steel_light"])
            mesh_utils.add_box(bm, lx - 0.48, ly - 0.48, z0 + eh - 1.22, lx + 0.48, ly + 0.48, z0 + eh - 1.02, BM["frame_dark_alu"])
            mesh_utils.add_box(bm, lx - 0.38, ly - 0.38, z0 + eh - 1.32, lx + 0.38, ly + 0.38, z0 + eh - 1.18, BM["lamp_milk_glass"])

    if not is_gym1:
        # Warm exterior entrance lanterns flanking Gym 2's West glass entrance
        for ly_l in (cy - 2.95, cy + 2.95):
            mesh_utils.add_box(bm, x0 - 0.28, ly_l - 0.10, z0 + 2.35, x0, ly_l + 0.10, z0 + 2.50, BM["metal_steel_light"])
            mesh_utils.add_cylinder_z(bm, x0 - 0.22, ly_l, z0 + 2.50, z0 + 2.92, 0.16, 10, BM["lamp_milk_glass"])

    # Rich interior, exterior entry & covered connecting corridor for open First Gymnasium (第一体育馆)
    if is_gym1:
        # 0. Taisho Glazed Covered Connecting Corridor (渡り廊下) bridging Teaching Building (raw_x0=138.0) -> Gym 1 (x0=141.0)
        cor_y0, cor_y1 = wdy - 1.60, wdy + 1.60
        cor_wt = 0.18
        cor_z1 = z0 + 3.05
        # Solid granite plinth & seamless oiled wood floor spanning cleanly across the 3.0m gap (zero grass gap!)
        mesh_utils.add_box(bm, raw_x0 - 0.14, cor_y0, 0.0, x0 + wt, cor_y1, z0 - 0.02, BM["concrete_plinth"])
        mesh_utils.add_box(bm, raw_x0 - 0.14, cor_y0 + cor_wt, z0 - 0.02, x0 + wt, cor_y1 - cor_wt, z0, BM["floor_wood_gym"])
        # North & South Taisho brick-and-glass corridor walls
        cor_ops = [{"u0": raw_x0 + 0.42, "u1": x0 - 0.36, "z0": z0 + 0.95, "z1": z0 + 2.55, "kind": "window"}]
        for cy_wall in (cor_y0 + cor_wt * 0.5, cor_y1 - cor_wt * 0.5):
            mesh_utils.add_wall_with_openings(
                bm, "X", cy_wall, raw_x0 + 0.06, x0 + 0.04, z0, cor_z1, cor_wt, cor_ops,
                BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
                mat_sill_stone=BM["ext_wall_accent"],
            )
        # Corridor plaster ceiling deck, pitched smoked-kawara gable roof (strictly between raw_x0..x0 -> zero clipping!) & lamp
        mesh_utils.add_box(bm, raw_x0 + 0.06, cor_y0, cor_z1 - 0.14, x0 + 0.04, cor_y1, cor_z1 + 0.02, BM["ext_wall_cream"])
        mesh_utils.add_gable_roof_along(
            bm, raw_x0 + 0.14, cor_y0 - 0.02, x0 - 0.14, cor_y1 + 0.02, cor_z1 + 0.02, cor_z1 + 0.78, "X",
            BM["roof_tile_terracotta"], BM["ext_wall_cream"], BM["observatory_dome"], overhang=0.14,
        )
        cor_mx = 0.5 * (raw_x0 + x0)
        mesh_utils.add_cylinder_z(bm, cor_mx, wdy, cor_z1 - 0.36, cor_z1 - 0.14, 0.025, 6, BM["metal_steel_light"])
        mesh_utils.add_cylinder_z(bm, cor_mx, wdy, cor_z1 - 0.56, cor_z1 - 0.34, 0.18, 10, BM["lamp_milk_glass"])

        # 1. South courtyard granite entrance steps + Taisho eaves canopy (clamped strictly outside y0 -> ZERO wall clipping!)
        mesh_utils.add_box(bm, cx - 2.4, y0 - 1.2, 0.0, cx + 2.4, y0, z0 * 0.5, BM["concrete_plinth"])
        mesh_utils.add_box(bm, cx - 2.2, y0 - 0.65, z0 * 0.5, cx + 2.2, y0, z0, BM["concrete_plinth"])
        mesh_utils.add_box(bm, cx - 2.6, y0 - 2.1, z0 + 2.95, cx + 2.6, y0 + 0.02, z0 + 3.08, BM["ext_wall_accent"])
        mesh_utils.add_gable_roof_along(
            bm, cx - 2.6, y0 - 2.1, cx + 2.6, y0 - 0.37, z0 + 3.08, z0 + 4.10, "Y",
            BM["roof_tile_terracotta"], BM["ext_wall_accent"], BM["observatory_dome"], overhang=0.35,
        )
        mesh_utils.add_box(bm, cx - 2.3, y0 - 1.9, 0.0, cx - 2.1, y0 - 1.7, z0 + 2.95, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, cx + 2.1, y0 - 1.9, 0.0, cx + 2.3, y0 - 1.7, z0 + 2.95, BM["frame_dark_alu"])

        # 2. Interior hardwood wainscot paneling along all 4 walls (split around West portal & South doorway)
        wh = z0 + 2.35
        mesh_utils.add_box(bm, x0 + wt, y1 - wt - 0.06, z0, x1 - wt, y1 - wt, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, x1 - wt - 0.06, y0 + wt, z0, x1 - wt, y1 - wt, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, wx0 + wt, y0 + wt, z0, cx - 1.65, y0 + wt + 0.06, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, cx + 1.65, y0 + wt, z0, x1 - wt, y0 + wt + 0.06, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0, x0 + wt + 0.06, wdy - 1.25, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, x0 + wt, wdy + 1.25, z0, x0 + wt + 0.06, y1 - wt, wh, BM["wood_wainscot"])

        # 3. North Assembly Stage (礼堂舞台) with center steps, burgundy curtains & podium
        st_x0, st_x1 = x0 + 5.0, x1 - 5.0
        st_y0, st_y1 = y1 - 7.0, y1 - wt - 0.06
        st_h = 0.92
        mesh_utils.add_box(bm, st_x0, st_y0, z0, st_x1, st_y1, z0 + st_h - 0.04, BM["furn_dark_wood"])
        mesh_utils.add_box(bm, st_x0, st_y0, z0 + st_h - 0.04, st_x1, st_y1, z0 + st_h, BM["floor_wood_gym"])
        for si in range(4):
            sy_a = st_y0 - 1.40 + si * 0.35
            mesh_utils.add_box(bm, cx - 2.0, sy_a, z0, cx + 2.0, sy_a + 0.35, z0 + st_h * (si + 1) / 4.0, BM["stair_tread"])
        mesh_utils.add_box(bm, st_x0, st_y0, z0 + st_h, st_x0 + 2.6, st_y0 + 0.45, z0 + eh - 0.6, BM["furn_fabric_blue"])
        mesh_utils.add_box(bm, st_x1 - 2.6, st_y0, z0 + st_h, st_x1, st_y0 + 0.45, z0 + eh - 0.6, BM["furn_fabric_blue"])
        mesh_utils.add_box(bm, st_x0, st_y0, z0 + eh - 1.65, st_x1, st_y0 + 0.50, z0 + eh - 0.45, BM["furn_fabric_blue"])
        mesh_utils.add_box(bm, cx - 7.5, st_y1 - 0.35, z0 + st_h, cx + 7.5, st_y1 - 0.15, z0 + st_h + 4.4, BM["wood_wainscot"])
        mesh_utils.add_box(bm, cx - 4.2, st_y0 + 1.4, z0 + st_h, cx - 3.3, st_y0 + 2.1, z0 + st_h + 1.15, BM["furn_dark_wood"])

        # 4. Exposed dark-timber roof trusses
        for ty in [y0 + 6.0 + i * 6.0 for i in range(6)]:
            if ty < y1 - 2.0:
                mesh_utils.add_box(bm, wx0 + wt, ty - 0.14, z0 + eh - 0.45, x1 - wt, ty + 0.14, z0 + eh - 0.10, BM["wood_beam"])
                mesh_utils.add_box(bm, cx - 0.12, ty - 0.10, z0 + eh - 0.10, cx + 0.12, ty + 0.10, z0 + rh - 0.6, BM["wood_beam"])

        # 5. Sideline wooden spectator benches (East & West)
        for by in (y0 + 8.0, y0 + 14.0, y0 + 20.0, y0 + 26.0):
            mesh_utils.add_box(bm, x1 - 2.6, by - 2.1, z0 + 0.42, x1 - 1.8, by + 2.1, z0 + 0.48, BM["furn_desk_top"])
            for ly in (by - 1.7, by, by + 1.7):
                mesh_utils.add_box(bm, x1 - 2.5, ly - 0.06, z0, x1 - 1.9, ly + 0.06, z0 + 0.42, BM["furn_dark_wood"])
            if abs(by - wdy) > 3.2:
                mesh_utils.add_box(bm, x0 + 1.8, by - 2.1, z0 + 0.42, x0 + 2.6, by + 2.1, z0 + 0.48, BM["furn_desk_top"])
                for ly in (by - 1.7, by, by + 1.7):
                    mesh_utils.add_box(bm, x0 + 1.9, ly - 0.06, z0, x0 + 2.5, ly + 0.06, z0 + 0.42, BM["furn_dark_wood"])

        # 6. East wall wooden gymnastic stall bars (肋木), SE sports ball rack & West scoreboard
        for sb_y in (y0 + 11.0, y0 + 17.0, y0 + 23.0):
            mesh_utils.add_box(bm, x1 - wt - 0.22, sb_y - 0.65, z0, x1 - wt - 0.10, sb_y - 0.57, z0 + 2.55, BM["furn_dark_wood"])
            mesh_utils.add_box(bm, x1 - wt - 0.22, sb_y + 0.57, z0, x1 - wt - 0.10, sb_y + 0.65, z0 + 2.55, BM["furn_dark_wood"])
            for rz in [z0 + 0.25 + k * 0.24 for k in range(10)]:
                mesh_utils.add_box(bm, x1 - wt - 0.18, sb_y - 0.58, rz, x1 - wt - 0.12, sb_y + 0.58, rz + 0.04, BM["furn_desk_top"])
        mesh_utils.add_box(bm, x1 - 5.5, y0 + 1.8, z0, x1 - 3.9, y0 + 2.8, z0 + 0.95, BM["metal_steel_light"])
        mesh_utils.add_box(bm, x1 - 5.4, y0 + 1.9, z0 + 0.10, x1 - 4.0, y0 + 2.7, z0 + 0.85, BM["ext_brick_warm"])
        mesh_utils.add_box(bm, x0 + wt + 0.04, cy - 2.2, z0 + 3.2, x0 + wt + 0.20, cy + 2.2, z0 + 4.8, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, x0 + wt + 0.18, cy - 2.0, z0 + 3.35, x0 + wt + 0.24, cy + 2.0, z0 + 4.65, BM["roof_membrane"])

    if spec.get("stair_bbox"):
        sx0, sy0, sx1, sy1 = config.bbox_to_world(*spec["stair_bbox"])
        mesh_utils.add_stair_flight(bm, sx0, sy0, sx1, sy1, 0.0, z0, "E", BM["concrete_plinth"], BM["concrete_plinth"], BM["frame_dark_alu"], is_exterior=True)
        mesh_utils.add_gable_roof_along(bm, sx0 + 0.8, sy0 + 0.5, x0 - 0.47, sy1 - 0.5, z0 + 3.4, z0 + 5.0, "X", BM["roof_tile_terracotta"], BM["ext_wall_cream"], BM["observatory_dome"], overhang=0.45)

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_theatre(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Grand Taisho Red-Brick Neo-Classical Auditorium (大正赤レンガ講堂) with 3 future entrance doors, portico & warm night lighting."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    fh = spec["flytower_h"]
    z0 = config.GROUND_PLINTH_H + 0.25
    wt = 0.42
    cx = 0.5 * (x0 + x1)

    # Dressed Tohoku granite base + interior floor & warm plaster foyer/auditorium inner backing (catches warm nightlight!)
    mesh_utils.add_box(bm, x0 - 0.2, y0 - 0.2, 0.0, x1 + 0.2, y1 + 0.2, z0, BM["concrete_plinth"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0, x1 - wt, y1 - wt, z0 + 0.03, BM["floor_wood_gym"])
    # Warm interior ceiling deck + foyer partition so window light bounces warmly at night
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0 + eh - 0.25, x1 - wt, y1 - wt, z0 + eh - 0.05, BM["ext_wall_cream"])
    mesh_utils.add_box(bm, x0 + 2.5, y0 + 8.5, z0, x1 - 2.5, y0 + 8.8, z0 + eh - 0.25, BM["ext_wall_cream"])

    # South front grand red-brick facade: split into ground entrance tier (3 distinct future double doors!) & upper foyer tier
    s_lower_ops = [
        {"u0": cx - 6.1, "u1": cx - 3.5, "z0": z0, "z1": z0 + 3.15, "kind": "door_double"},
        {"u0": cx - 1.5, "u1": cx + 1.5, "z0": z0, "z1": z0 + 3.30, "kind": "door_double"},
        {"u0": cx + 3.5, "u1": cx + 6.1, "z0": z0, "z1": z0 + 3.15, "kind": "door_double"},
    ]
    for wx in (x0 + 7.0, x0 + 14.0, x0 + 21.0, x1 - 21.0, x1 - 14.0, x1 - 7.0):
        s_lower_ops.append({"u0": wx - 1.4, "u1": wx + 1.4, "z0": z0 + 1.2, "z1": z0 + 3.7, "kind": "window"})

    s_upper_ops = [
        {"u0": cx - 7.5, "u1": cx + 7.5, "z0": z0 + 4.9, "z1": z0 + eh - 1.6, "kind": "curtain_window"},
    ]
    for wx in (x0 + 7.0, x0 + 14.0, x0 + 21.0, x1 - 21.0, x1 - 14.0, x1 - 7.0):
        s_upper_ops.append({"u0": wx - 1.4, "u1": wx + 1.4, "z0": z0 + 4.9, "z1": z0 + eh - 1.8, "kind": "window"})

    mesh_utils.add_wall_with_openings(
        bm, "X", y0 + wt * 0.5, x0, x1, z0, z0 + 4.35, wt, s_lower_ops,
        BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
        mat_sill_stone=BM["ext_wall_accent"],
    )
    mesh_utils.add_wall_with_openings(
        bm, "X", y0 + wt * 0.5, x0, x1, z0 + 4.35, z0 + eh, wt, s_upper_ops,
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

    # Hollow exterior stone cornice bands (never block interior night light!)
    _add_exterior_cornice_band(bm, x0, y0, x1, y1, z0 + 4.15, z0 + 4.55, 0.25, wt, BM["ext_wall_accent"])
    _add_exterior_cornice_band(bm, x0, y0, x1, y1, z0 + eh - 0.45, z0 + eh + 0.05, 0.35, wt, BM["ext_wall_accent"])

    # Sweeping Ibushi-Kawara hip roof + elevated brick stage flytower with hipped kawara cap
    mesh_utils.add_pitched_hip_roof(bm, x0, y0, x1, y1, z0 + eh, z0 + eh + 5.4, BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"], overhang=1.1)
    ft_x0, ft_x1 = cx - 15.0, cx + 15.0
    ft_y0, ft_y1 = y1 - 15.0, y1 - 2.0
    mesh_utils.add_box(bm, ft_x0, ft_y0, z0 + eh + 1.0, ft_x1, ft_y1, z0 + fh, BM["ext_brick_warm"])
    mesh_utils.add_box(bm, ft_x0 - 0.25, ft_y0 - 0.25, z0 + fh - 0.30, ft_x1 + 0.25, ft_y1 + 0.25, z0 + fh + 0.05, BM["ext_wall_accent"])
    mesh_utils.add_pitched_hip_roof(bm, ft_x0, ft_y0, ft_x1, ft_y1, z0 + fh, z0 + fh + 2.6, BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"], overhang=0.65)

    # Classical Taisho South entrance portico (6 stone columns + gabled kawara pediment roof + stone steps + warm lanterns!)
    sx0, sy0, sx1, sy1 = config.bbox_to_world(*spec["stair_bbox"])
    mesh_utils.add_stair_flight(bm, sx0, sy0, sx1, sy1, 0.0, z0, "N", BM["concrete_plinth"], BM["concrete_plinth"], BM["frame_dark_alu"], is_exterior=True)
    port_x0, port_x1 = sx0 - 1.5, sx1 + 1.5
    port_y0 = sy0 + 1.2
    mesh_utils.add_box(bm, port_x0, port_y0, z0 + 4.3, port_x1, y0 + 0.05, z0 + 4.85, BM["ext_wall_accent"])
    mesh_utils.add_gable_roof_along(bm, port_x0, port_y0, port_x1, y0 - 0.57, z0 + 4.85, z0 + 6.9, "Y", BM["roof_tile_terracotta"], BM["ext_wall_accent"], BM["observatory_dome"], overhang=0.55)
    for i in range(6):
        px = port_x0 + 0.8 + (port_x1 - port_x0 - 1.6) * i / 5.0
        mesh_utils.add_cylinder_z(bm, px, port_y0 + 0.7, z0, z0 + 4.3, 0.26, 14, BM["ext_wall_accent"])

    # Warm glowing night lamps: 5 portico pendants + 2 grand stair-pier globe lamps + interior foyer/auditorium chandeliers
    for i in range(5):
        lx = port_x0 + 1.9 + (port_x1 - port_x0 - 3.8) * i / 4.0
        ly = 0.5 * (port_y0 + y0)
        mesh_utils.add_cylinder_z(bm, lx, ly, z0 + 3.92, z0 + 4.30, 0.03, 6, BM["metal_steel_light"])
        mesh_utils.add_cylinder_z(bm, lx, ly, z0 + 3.58, z0 + 3.94, 0.22, 10, BM["lamp_milk_glass"])
    for gx in (sx0 - 0.35, sx1 + 0.35):
        mesh_utils.add_box(bm, gx - 0.32, sy0 - 0.32, 0.0, gx + 0.32, sy0 + 0.32, z0 + 1.15, BM["ext_brick_warm"])
        mesh_utils.add_box(bm, gx - 0.38, sy0 - 0.38, z0 + 1.15, gx + 0.38, sy0 + 0.38, z0 + 1.32, BM["ext_wall_accent"])
        mesh_utils.add_cylinder_z(bm, gx, sy0, z0 + 1.32, z0 + 1.82, 0.22, 12, BM["lamp_milk_glass"])
    for lx in (x0 + 12.0, cx - 10.0, cx, cx + 10.0, x1 - 12.0):
        # Foyer 1F/2F glowing chandeliers visible through South & upper curtain windows
        mesh_utils.add_cylinder_z(bm, lx, y0 + 4.2, z0 + eh - 2.35, z0 + eh - 1.65, 0.36, 10, BM["lamp_milk_glass"])
    for lx in (x0 + 9.0, cx, x1 - 9.0):
        for ly in (y0 + 16.0, y0 + 28.0):
            mesh_utils.add_cylinder_z(bm, lx, ly, z0 + eh - 2.20, z0 + eh - 1.50, 0.42, 10, BM["lamp_milk_glass"])

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_canteen(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Taisho brick-and-plaster 2-story dining hall with smoked kawara gable roof & warm night lighting."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    cx = 0.5 * (x0 + x1)
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.0
    z0 = config.GROUND_PLINTH_H
    wt = 0.28
    in_x0, in_x1 = x0 + wt, x1 - wt
    in_y0, in_y1 = y0 + wt, y1 - wt

    # Granite foundation plinth + 1F finished oiled wood floor (z = [0.30, 0.34])
    mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, z0, BM["concrete_plinth"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0, x1 - wt, y1 - wt, z0 + 0.02, BM["floor_terrazzo"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0 + 3.4, x1 - wt, y1 - wt, z0 + 3.6, BM["concrete_plinth"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0 + eh - 0.18, x1 - wt, y1 - wt, z0 + eh, BM["ext_wall_cream"])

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

    _add_exterior_cornice_band(bm, x0, y0, x1, y1, z0 + 3.45, z0 + 3.72, 0.16, wt, BM["ext_wall_accent"])
    mesh_utils.add_gable_roof_along(bm, x0, y0, x1, y1, z0 + eh, z0 + rh, "X", BM["roof_tile_terracotta"], BM["ext_wall_cream"], BM["observatory_dome"], overhang=0.85)

    for tx in range(int(x0 + 2.5), int(x1 - 2.0), 4):
        for ty in range(int(y0 + 2.5), int(y1 - 2.0), 3):
            mesh_utils.add_box(bm, tx, ty, z0 + 0.72, tx + 2.0, ty + 0.9, z0 + 0.77, BM["furn_desk_top"])
            mesh_utils.add_box(bm, tx + 0.1, ty + 0.1, z0, tx + 0.2, ty + 0.2, z0 + 0.72, BM["furn_metal_leg"])
            mesh_utils.add_box(bm, tx + 1.8, ty + 0.7, z0, tx + 1.9, ty + 0.8, z0 + 0.72, BM["furn_metal_leg"])

    # Warm suspended milk-glass ceiling lamps on 1F & 2F (6 per floor) + South entrance porch lantern
    for ceil_z in (z0 + 3.38, z0 + eh - 0.18):
        for lx in (x0 + 5.0, cx, x1 - 5.0):
            for ly in (y0 + 5.0, y1 - 5.0):
                mesh_utils.add_cylinder_z(bm, lx, ly, ceil_z - 0.42, ceil_z, 0.025, 6, BM["metal_steel_light"])
                mesh_utils.add_cylinder_z(bm, lx, ly, ceil_z - 0.68, ceil_z - 0.40, 0.22, 10, BM["lamp_milk_glass"])
    mesh_utils.add_box(bm, cx - 0.10, y0 - 0.28, z0 + 2.65, cx + 0.10, y0, z0 + 2.80, BM["metal_steel_light"])
    mesh_utils.add_cylinder_z(bm, cx, y0 - 0.22, z0 + 2.40, z0 + 2.72, 0.16, 10, BM["lamp_milk_glass"])

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _add_exterior_cornice_band(
    bm: bmesh.types.BMesh,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    z_bot: float,
    z_top: float,
    out_pad: float,
    wt: float,
    mat_idx: int,
) -> None:
    """Add 4 hollow exterior stone cornice trim strips strictly outside interior floors/stairwells."""
    inner_x0, inner_x1 = x0 + wt * 0.35, x1 - wt * 0.35
    inner_y0, inner_y1 = y0 + wt * 0.35, y1 - wt * 0.35
    # South & North exterior bands
    mesh_utils.add_box(bm, x0 - out_pad, y0 - out_pad, z_bot, x1 + out_pad, inner_y0, z_top, mat_idx)
    mesh_utils.add_box(bm, x0 - out_pad, inner_y1, z_bot, x1 + out_pad, y1 + out_pad, z_top, mat_idx)
    # West & East exterior bands
    mesh_utils.add_box(bm, x0 - out_pad, inner_y0, z_bot, inner_x0, inner_y1, z_top, mat_idx)
    mesh_utils.add_box(bm, inner_x1, inner_y0, z_bot, x1 + out_pad, inner_y1, z_top, mat_idx)


def _build_museum(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Heritage Taisho Red-Brick School History Museum (2F open gallery, hollow cornice, clear windows & stairs)."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.2
    z0 = config.GROUND_PLINTH_H + 0.20  # 0.50m
    z2 = z0 + 3.60                      # 4.10m
    wt = 0.34
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)

    # Granite foundation plinth + 1F hardwood gallery floor
    mesh_utils.add_box(bm, x0 - 0.15, y0 - 0.15, 0.0, x1 + 0.15, y1 + 0.15, z0 - 0.02, BM["concrete_plinth"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0 - 0.02, x1 - wt, y1 - wt, z0, BM["floor_wood_gym"])

    # Exterior 2-story red-brick walls (North center bays solid brick for heritage exhibit wall — zero window blocking!)
    for fidx in (0, 1):
        fz0 = z0 + fidx * 3.6
        fz1 = fz0 + 3.6

        def classic_ops(u0, u1, wall_side: str):
            ops = []
            n = 4
            bw = (u1 - u0) / n
            for i in range(n):
                if wall_side == "S" and fidx == 0 and i in (1, 2):
                    continue
                if wall_side == "N" and i in (1, 2):
                    continue  # Solid center exhibition wall on North face (1F & 2F)
                ops.append({"u0": u0 + i * bw + 0.85, "u1": u0 + (i + 1) * bw - 0.85, "z0": fz0 + 0.85, "z1": fz0 + 2.80, "kind": "window"})
            if wall_side == "S" and fidx == 0:
                ops.append({"u0": 0.5 * (u0 + u1) - 1.3, "u1": 0.5 * (u0 + u1) + 1.3, "z0": fz0, "z1": fz0 + 2.60, "kind": "door_double"})
            return ops

        for axis, coord, u0, u1, wside in (
            ("X", y0 + wt * 0.5, x0, x1, "S"),
            ("X", y1 - wt * 0.5, x0, x1, "N"),
            ("Y", x0 + wt * 0.5, y0, y1, "W"),
            ("Y", x1 - wt * 0.5, y0, y1, "E"),
        ):
            mesh_utils.add_wall_with_openings(
                bm, axis, coord, u0, u1, fz0, fz1, wt, classic_ops(u0, u1, wside),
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

    # Interior dark wood wainscot on 1F & 2F (kept at 0.82m, strictly below 0.85m window sills!)
    for fz in (z0, z2):
        wh = fz + 0.82
        mesh_utils.add_box(bm, x0 + wt, y1 - wt - 0.05, fz, x1 - wt, y1 - wt, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, x0 + wt, y0 + wt, fz, x0 + wt + 0.05, y1 - wt, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, x1 - wt - 0.05, y0 + wt, fz, x1 - wt, y1 - wt, wh, BM["wood_wainscot"])
        if fz == z0:
            mesh_utils.add_box(bm, x0 + wt, y0 + wt, fz, cx - 1.45, y0 + wt + 0.05, wh, BM["wood_wainscot"])
            mesh_utils.add_box(bm, cx + 1.45, y0 + wt, fz, x1 - wt, y0 + wt + 0.05, wh, BM["wood_wainscot"])
        else:
            mesh_utils.add_box(bm, x0 + wt, y0 + wt, fz, x1 - wt, y0 + wt + 0.05, wh, BM["wood_wainscot"])

    # Interior 1F -> 2F wooden staircase along East inner wall (x = 33.56..35.66, y = 54.5..64.5, dir N)
    st_x0, st_x1 = x1 - wt - 2.10, x1 - wt
    st_y0, st_y1 = y0 + 5.0, y1 - 3.0
    mesh_utils.add_stair_flight(
        bm, st_x0, st_y0, st_x1, st_y1, z0, z2, "N",
        BM["stair_tread"], BM["wood_wainscot"], BM["frame_dark_alu"], is_exterior=False,
    )

    # 2F hardwood floor slab with clean open stairwell cutout + wooden stairwell guard balustrades
    slab_bot = z2 - 0.24
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, slab_bot, st_x0, y1 - wt, z2, BM["floor_wood_gym"])
    mesh_utils.add_box(bm, st_x0, y0 + wt, slab_bot, x1 - wt, st_y0, z2, BM["floor_wood_gym"])
    mesh_utils.add_box(bm, st_x0, st_y1, slab_bot, x1 - wt, y1 - wt, z2, BM["floor_wood_gym"])
    mesh_utils.add_balustrade(bm, "Y", st_x0, st_y0, st_y1, z2, 1.05, BM["frame_dark_alu"], BM["wood_wainscot"])
    mesh_utils.add_balustrade(bm, "X", st_y0, st_x0, st_x1, z2, 1.05, BM["frame_dark_alu"], BM["wood_wainscot"])

    # 2F plaster ceiling deck & exposed Taisho wood beams
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0 + eh - 0.16, x1 - wt, y1 - wt, z0 + eh, BM["ext_wall_cream"])
    for by in (y0 + 4.5, cy, y1 - 4.5):
        mesh_utils.add_box(bm, x0 + wt, by - 0.12, z0 + eh - 0.36, x1 - wt, by + 0.12, z0 + eh - 0.14, BM["wood_beam"])

    # ---- 1F Exhibition Furnishings (zero window blockage!) ----
    for dcx, dcy in ((23.2, 55.2), (23.2, 61.8), (29.6, 55.2), (29.6, 61.8)):
        mesh_utils.add_box(bm, dcx - 1.10, dcy - 0.55, z0, dcx + 1.10, dcy + 0.55, z0 + 0.88, BM["furn_dark_wood"])
        mesh_utils.add_box(bm, dcx - 1.02, dcy - 0.48, z0 + 0.88, dcx + 1.02, dcy + 0.48, z0 + 0.93, BM["furn_fabric_blue"])
        mesh_utils.add_box(bm, dcx - 1.04, dcy - 0.50, z0 + 0.93, dcx + 1.04, dcy + 0.50, z0 + 1.56, BM["glass_window"])
        for vx in (dcx - 1.04, dcx + 1.04):
            for vy in (dcy - 0.50, dcy + 0.50):
                mesh_utils.add_box(bm, vx - 0.03, vy - 0.03, z0 + 0.88, vx + 0.03, vy + 0.03, z0 + 1.58, BM["metal_steel_light"])
        mesh_utils.add_box(bm, dcx - 1.06, dcy - 0.52, z0 + 1.55, dcx + 1.06, dcy + 0.52, z0 + 1.60, BM["furn_dark_wood"])
        mesh_utils.add_box(bm, dcx - 0.65, dcy - 0.22, z0 + 0.93, dcx - 0.15, dcy + 0.22, z0 + 1.08, BM["ext_brick_warm"])
        mesh_utils.add_cylinder_z(bm, dcx + 0.42, dcy, z0 + 0.93, z0 + 1.32, 0.14, 10, BM["ext_wall_accent"])

    # 1F North Heritage Timeline Wall (strictly on solid center brick span cx ± 4.0) & Pedestal
    mesh_utils.add_box(bm, cx - 3.9, y1 - wt - 0.18, z0 + 1.15, cx + 3.9, y1 - wt - 0.06, z0 + 2.85, BM["furn_dark_wood"])
    mesh_utils.add_box(bm, cx - 3.6, y1 - wt - 0.20, z0 + 1.30, cx + 3.6, y1 - wt - 0.16, z0 + 2.70, BM["ext_wall_cream"])
    mesh_utils.add_box(bm, cx - 0.55, y1 - wt - 1.65, z0, cx + 0.55, y1 - wt - 0.75, z0 + 1.05, BM["ext_wall_accent"])
    mesh_utils.add_cylinder_z(bm, cx, y1 - wt - 1.20, z0 + 1.05, z0 + 1.68, 0.22, 12, BM["metal_steel_light"])

    # 1F West Wall Low Credenza Cabinets (height 0.80m — strictly below 0.85m window sill!)
    for wy in (54.5, 62.5):
        mesh_utils.add_box(bm, x0 + wt + 0.05, wy - 1.55, z0, x0 + wt + 0.58, wy + 1.55, z0 + 0.78, BM["furn_dark_wood"])
        mesh_utils.add_box(bm, x0 + wt + 0.05, wy - 1.58, z0 + 0.78, x0 + wt + 0.62, wy + 1.58, z0 + 0.82, BM["furn_desk_top"])

    # 1F Velvet Museum Benches (flanking South hall, sittable!)
    for bx in (21.6, 31.2):
        mesh_utils.add_box(bm, bx - 1.05, y0 + 2.05, z0 + 0.42, bx + 1.05, y0 + 2.65, z0 + 0.52, BM["furn_fabric_blue"])
        for lx in (bx - 0.90, bx + 0.90):
            mesh_utils.add_box(bm, lx - 0.06, y0 + 2.12, z0, lx + 0.06, y0 + 2.58, z0 + 0.42, BM["furn_dark_wood"])

    # ---- 2F Exhibition Furnishings (zero window blockage!) ----
    mcx, mcy = 25.8, 58.5
    mesh_utils.add_box(bm, mcx - 1.85, mcy - 1.05, z2, mcx + 1.85, mcy + 1.05, z2 + 0.86, BM["furn_dark_wood"])
    mesh_utils.add_box(bm, mcx - 1.72, mcy - 0.92, z2 + 0.86, mcx + 1.72, mcy + 0.92, z2 + 0.92, BM["floor_terrazzo"])
    mesh_utils.add_box(bm, mcx - 1.15, mcy - 0.45, z2 + 0.92, mcx + 0.35, mcy + 0.45, z2 + 1.16, BM["ext_wall_cream"])
    mesh_utils.add_box(bm, mcx - 1.18, mcy - 0.48, z2 + 1.16, mcx + 0.38, mcy + 0.48, z2 + 1.24, BM["roof_tile_terracotta"])
    mesh_utils.add_box(bm, mcx + 0.60, mcy - 0.35, z2 + 0.92, mcx + 1.35, mcy + 0.40, z2 + 1.14, BM["ext_brick_warm"])
    mesh_utils.add_box(bm, mcx - 1.76, mcy - 0.96, z2 + 0.92, mcx + 1.76, mcy + 0.96, z2 + 1.52, BM["glass_window"])

    # 2F North Archival Bookshelves (strictly inside solid center brick span cx ± 4.0!)
    for sx in (cx - 2.0, cx + 2.0):
        mesh_utils.add_box(bm, sx - 1.65, y1 - wt - 0.56, z2, sx + 1.65, y1 - wt - 0.06, z2 + 2.25, BM["furn_dark_wood"])
        for sy_h in (0.45, 0.95, 1.45, 1.95):
            mesh_utils.add_box(bm, sx - 1.55, y1 - wt - 0.52, z2 + sy_h, sx + 1.55, y1 - wt - 0.14, z2 + sy_h + 0.24, BM["ext_brick_warm"])

    # 2F West Low Display Credenzas (0.80m, below window sill) + South Reading Bench
    for wy in (54.8, 62.2):
        mesh_utils.add_box(bm, x0 + wt + 0.05, wy - 1.50, z2, x0 + wt + 0.58, wy + 1.50, z2 + 0.78, BM["furn_dark_wood"])
        mesh_utils.add_box(bm, x0 + wt + 0.05, wy - 1.52, z2 + 0.78, x0 + wt + 0.60, wy + 1.52, z2 + 0.82, BM["furn_desk_top"])
    mesh_utils.add_box(bm, mcx - 1.15, y0 + 2.25, z2 + 0.42, mcx + 1.15, y0 + 2.85, z2 + 0.52, BM["furn_fabric_blue"])
    for lx in (mcx - 0.95, mcx + 0.95):
        mesh_utils.add_box(bm, lx - 0.06, y0 + 2.32, z2, lx + 0.06, y0 + 2.78, z2 + 0.42, BM["furn_dark_wood"])

    # 1F & 2F Taisho Suspended Milk-Glass Ceiling Lamps (6 per floor = 12 lamps!)
    for ceil_z in (z2 - 0.24, z0 + eh - 0.16):
        for lx in (22.5, 27.0, 31.5):
            for ly in (54.0, 63.0):
                mesh_utils.add_cylinder_z(bm, lx, ly, ceil_z - 0.42, ceil_z, 0.025, 6, BM["metal_steel_light"])
                mesh_utils.add_cylinder_z(bm, lx, ly, ceil_z - 0.66, ceil_z - 0.40, 0.20, 10, BM["lamp_milk_glass"])

    # Hollow exterior stone cornice trim bands (NEVER slice through 2F interior floor!) & kawara hip roof
    _add_exterior_cornice_band(bm, x0, y0, x1, y1, z0 + 3.40, z0 + 3.68, 0.20, wt, BM["ext_wall_accent"])
    _add_exterior_cornice_band(bm, x0, y0, x1, y1, z0 + eh - 0.28, z0 + eh + 0.05, 0.28, wt, BM["ext_wall_accent"])
    mesh_utils.add_pitched_hip_roof(bm, x0, y0, x1, y1, z0 + eh, z0 + rh, BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"], overhang=0.95)

    # Classical South Entrance Portico (kept strictly outside y0 so roof NEVER pierces 2F South wall!)
    sx0, sy0, sx1, sy1 = config.bbox_to_world(*spec["stair_bbox"])
    mesh_utils.add_stair_flight(bm, sx0, sy0, sx1, sy1, 0.0, z0, "N", BM["concrete_plinth"], BM["concrete_plinth"], BM["frame_dark_alu"], is_exterior=True)
    mesh_utils.add_box(bm, cx - 3.6, y0 - 2.6, z0 + 3.45, cx + 3.6, y0 + 0.02, z0 + 3.92, BM["ext_wall_accent"])
    # Portico gable terminates at y0 - 0.46 + 0.44 = y0 - 0.02 (flush against outer brick face!)
    mesh_utils.add_gable_roof_along(bm, cx - 3.5, y0 - 2.5, cx + 3.5, y0 - 0.46, z0 + 3.92, z0 + 5.20, "Y", BM["roof_tile_terracotta"], BM["ext_wall_accent"], BM["observatory_dome"], overhang=0.44)
    for px in (cx - 3.0, cx - 1.3, cx + 1.3, cx + 3.0):
        mesh_utils.add_cylinder_z(bm, px, y0 - 2.1, z0, z0 + 3.45, 0.22, 12, BM["ext_wall_accent"])

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_observatory(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Meiji/Taisho 4-level open astronomical tower (1F-3F + climbable 4F hollow verdigris dome & telescope)."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    z0 = config.GROUND_PLINTH_H  # 0.30m (1F)
    z2 = z0 + 3.60               # 3.90m (2F)
    z3 = z0 + 7.20               # 7.50m (3F)
    z4 = z0 + eh                 # 11.10m (4F Dome Deck)
    wt = 0.34
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)  # (186.0, 177.0)
    in_x0, in_x1 = x0 + wt, x1 - wt  # [180.34, 191.66]
    in_y0, in_y1 = y0 + wt, y1 - wt  # [171.34, 182.66]

    # Granite plinth + 1F hardwood floor
    mesh_utils.add_box(bm, x0 - 0.15, y0 - 0.15, 0.0, x1 + 0.15, y1 + 0.15, z0 - 0.02, BM["concrete_plinth"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0 - 0.02, x1 - wt, y1 - wt, z0, BM["floor_wood_gym"])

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
        mesh_utils.add_wall_with_openings(bm, "X", y0 + wt * 0.5, x0, x1, fz0, fz1, wt, s_ops, wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
        mesh_utils.add_wall_with_openings(bm, "X", y1 - wt * 0.5, x0, x1, fz0, fz1, wt, n_ops, wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
        mesh_utils.add_wall_with_openings(bm, "Y", x0 + wt * 0.5, y0, y1, fz0, fz1, wt, side_ops, wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
        mesh_utils.add_wall_with_openings(bm, "Y", x1 - wt * 0.5, y0, y1, fz0, fz1, wt, side_ops, wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
        # Hollow exterior stone cornice band (NEVER cuts through interior floor or stairs!)
        _add_exterior_cornice_band(bm, x0, y0, x1, y1, fz1 - 0.18, fz1 + 0.04, 0.18, wt, BM["ext_wall_accent"])

    # Interior wood wainscot on 1F/2F/3F (height 0.85m, below 0.90m window sill)
    for fz in (z0, z2, z3):
        wh = fz + 0.85
        mesh_utils.add_box(bm, x0 + wt, y1 - wt - 0.04, fz, x1 - wt, y1 - wt, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, x0 + wt, y0 + wt, fz, x0 + wt + 0.04, y1 - wt, wh, BM["wood_wainscot"])
        mesh_utils.add_box(bm, x1 - wt - 0.04, y0 + wt, fz, x1 - wt, y1 - wt, wh, BM["wood_wainscot"])
        if fz == z0:
            mesh_utils.add_box(bm, x0 + wt, y0 + wt, fz, cx - 1.25, y0 + wt + 0.04, wh, BM["wood_wainscot"])
            mesh_utils.add_box(bm, cx + 1.25, y0 + wt, fz, x1 - wt, y0 + wt + 0.04, wh, BM["wood_wainscot"])
        else:
            mesh_utils.add_box(bm, x0 + wt, y0 + wt, fz, x1 - wt, y0 + wt + 0.04, wh, BM["wood_wainscot"])

    # 1F -> 2F Stair along East inner wall (x = 189.76 .. 191.66, y = 173.6 .. 181.2, dir N)
    s1_x0, s1_x1 = x1 - wt - 1.90, x1 - wt
    s1_y0, s1_y1 = y0 + 2.6, y1 - 1.8
    mesh_utils.add_stair_flight(bm, s1_x0, s1_y0, s1_x1, s1_y1, z0, z2, "N", BM["stair_tread"], BM["wood_wainscot"], BM["frame_dark_alu"], is_exterior=False)

    # 2F hardwood floor slab with clean cutout over East 1F->2F stair + guard balustrades
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z2 - 0.24, s1_x0, y1 - wt, z2, BM["floor_wood_gym"])
    mesh_utils.add_box(bm, s1_x0, y0 + wt, z2 - 0.24, x1 - wt, s1_y0, z2, BM["floor_wood_gym"])
    mesh_utils.add_box(bm, s1_x0, s1_y1, z2 - 0.24, x1 - wt, y1 - wt, z2, BM["floor_wood_gym"])
    mesh_utils.add_balustrade(bm, "Y", s1_x0, s1_y0, s1_y1, z2, 1.05, BM["frame_dark_alu"], BM["wood_wainscot"])
    mesh_utils.add_balustrade(bm, "X", s1_y0, s1_x0, s1_x1, z2, 1.05, BM["frame_dark_alu"], BM["wood_wainscot"])

    # 2F -> 3F Stair along West inner wall (x = 180.34 .. 182.24, y = 173.6 .. 181.2, dir N)
    s2_x0, s2_x1 = x0 + wt, x0 + wt + 1.90
    s2_y0, s2_y1 = y0 + 2.6, y1 - 1.8
    mesh_utils.add_stair_flight(bm, s2_x0, s2_y0, s2_x1, s2_y1, z2, z3, "N", BM["stair_tread"], BM["wood_wainscot"], BM["frame_dark_alu"], is_exterior=False)

    # 3F hardwood floor slab with clean cutout over West 2F->3F stair + guard balustrades
    mesh_utils.add_box(bm, s2_x1, y0 + wt, z3 - 0.24, x1 - wt, y1 - wt, z3, BM["floor_wood_gym"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z3 - 0.24, s2_x1, s2_y0, z3, BM["floor_wood_gym"])
    mesh_utils.add_box(bm, x0 + wt, s2_y1, z3 - 0.24, s2_x1, y1 - wt, z3, BM["floor_wood_gym"])
    mesh_utils.add_balustrade(bm, "Y", s2_x1, s2_y0, s2_y1, z3, 1.05, BM["frame_dark_alu"], BM["wood_wainscot"])
    mesh_utils.add_balustrade(bm, "X", s2_y0, s2_x0, s2_x1, z3, 1.05, BM["frame_dark_alu"], BM["wood_wainscot"])

    # 3F -> 4F Stair along East inner wall (leading up to 4F Dome Deck; wrought-iron posts match 4F railing!)
    s3_x0, s3_x1 = x1 - wt - 1.90, x1 - wt
    s3_y0, s3_y1 = y0 + 2.6, y1 - 1.8
    mesh_utils.add_stair_flight(bm, s3_x0, s3_y0, s3_x1, s3_y1, z3, z4, "N", BM["stair_tread"], BM["wood_wainscot"], BM["metal_steel_light"], is_exterior=False)

    # ---- 1F Astronomy Lobby & Weather Terminal Desk (West side; PC set mounted from decorAssets in Three.js!) ----
    tx, ty = x0 + 2.0, cy
    mesh_utils.add_box(bm, tx - 0.42, ty - 0.78, z0 + 0.70, tx + 0.42, ty + 0.78, z0 + 0.75, BM["furn_desk_top"])
    for dlx in (tx - 0.36, tx + 0.36):
        for dly in (ty - 0.72, ty + 0.72):
            mesh_utils.add_box(bm, dlx - 0.03, dly - 0.03, z0, dlx + 0.03, dly + 0.03, z0 + 0.70, BM["furn_dark_wood"])
    # Operator chair
    mesh_utils.add_box(bm, tx + 0.76, ty - 0.22, z0 + 0.42, tx + 1.22, ty + 0.22, z0 + 0.48, BM["furn_fabric_blue"])
    mesh_utils.add_box(bm, tx + 1.16, ty - 0.22, z0 + 0.48, tx + 1.22, ty + 0.22, z0 + 0.86, BM["furn_dark_wood"])
    mesh_utils.add_cylinder_z(bm, tx + 0.99, ty, z0, z0 + 0.42, 0.045, 8, BM["metal_steel_light"])

    # 1F Center Brass Celestial Armillary Pedestal + NW corner bookshelf (clear of center North window!)
    mesh_utils.add_box(bm, cx - 0.45, cy + 1.25, z0, cx + 0.45, cy + 2.15, z0 + 0.96, BM["ext_wall_accent"])
    mesh_utils.add_cylinder_z(bm, cx, cy + 1.70, z0 + 0.96, z0 + 1.56, 0.32, 12, BM["observatory_dome"])
    mesh_utils.add_box(bm, x0 + 0.65, y1 - wt - 0.52, z0, x0 + 3.85, y1 - wt - 0.06, z0 + 2.15, BM["furn_dark_wood"])

    # ---- 2F Star Chart Study Room ----
    mesh_utils.add_box(bm, cx - 1.15, cy - 0.65, z2 + 0.72, cx + 1.15, cy + 0.65, z2 + 0.78, BM["furn_desk_top"])
    for lx in (cx - 1.0, cx + 1.0):
        for ly in (cy - 0.52, cy + 0.52):
            mesh_utils.add_box(bm, lx - 0.05, ly - 0.05, z2, lx + 0.05, ly + 0.05, z2 + 0.72, BM["furn_dark_wood"])
    for sy_c, back_off in ((cy - 0.98, -0.20), (cy + 0.98, 0.20)):
        mesh_utils.add_box(bm, cx - 0.24, sy_c - 0.22, z2 + 0.42, cx + 0.24, sy_c + 0.22, z2 + 0.47, BM["furn_desk_top"])
        mesh_utils.add_box(bm, cx - 0.24, sy_c + back_off - 0.03, z2 + 0.47, cx + 0.24, sy_c + back_off + 0.03, z2 + 0.86, BM["furn_dark_wood"])
        mesh_utils.add_cylinder_z(bm, cx, sy_c, z2, z2 + 0.42, 0.045, 8, BM["furn_dark_wood"])
    mesh_utils.add_box(bm, x1 - 3.85, y1 - wt - 0.52, z2, x1 - 0.65, y1 - wt - 0.06, z2 + 2.15, BM["furn_dark_wood"])

    # ---- 3F Observation Prep Room (clean open floor + NW chart bookshelf + center map table, NO 3F terminal!) ----
    mesh_utils.add_box(bm, cx - 1.05, cy - 0.60, z3 + 0.72, cx + 1.05, cy + 0.60, z3 + 0.78, BM["furn_desk_top"])
    for lx in (cx - 0.92, cx + 0.92):
        for ly in (cy - 0.48, cy + 0.48):
            mesh_utils.add_box(bm, lx - 0.05, ly - 0.05, z3, lx + 0.05, ly + 0.05, z3 + 0.72, BM["furn_dark_wood"])
    mesh_utils.add_box(bm, x0 + 2.40, y1 - wt - 0.52, z3, x0 + 4.45, y1 - wt - 0.06, z3 + 2.15, BM["furn_dark_wood"])

    # Ceiling Milk-Glass Lamps on 1F, 2F & 3F (4 per floor = 12 lamps!)
    for ceil_z in (z2 - 0.24, z3 - 0.24, z4 - 0.25):
        for lx in (x0 + 3.2, x1 - 3.2):
            for ly in (y0 + 3.0, y1 - 3.0):
                mesh_utils.add_cylinder_z(bm, lx, ly, ceil_z - 0.36, ceil_z, 0.025, 6, BM["metal_steel_light"])
                mesh_utils.add_cylinder_z(bm, lx, ly, ceil_z - 0.58, ceil_z - 0.34, 0.18, 10, BM["lamp_milk_glass"])

    # ---- 4F Climbable Rooftop Stargazing Terrace & Watertight Hollow Verdigris Copper Dome (z4 = 11.10m) ----
    # 4F roof deck floor slab split cleanly around East 3F->4F stairwell opening!
    mesh_utils.add_box(bm, x0 - 0.22, y0 - 0.22, z4 - 0.25, s3_x0, y1 + 0.22, z4, BM["ext_wall_accent"])
    mesh_utils.add_box(bm, s3_x0, y0 - 0.22, z4 - 0.25, x1 + 0.22, s3_y0, z4, BM["ext_wall_accent"])
    mesh_utils.add_box(bm, s3_x0, s3_y1, z4 - 0.25, x1 + 0.22, y1 + 0.22, z4, BM["ext_wall_accent"])
    mesh_utils.add_box(bm, s3_x1, s3_y0, z4 - 0.25, x1 + 0.22, s3_y1, z4, BM["ext_wall_accent"])

    # Unified Meiji/Taisho dark wrought-iron railings for ALL 4F perimeter edges & 4F stairwell guard rails!
    mesh_utils.add_iron_railing(bm, "X", y0 + 0.04, x0, x1, z4, 1.10, BM["metal_steel_light"], BM["ext_wall_accent"])
    mesh_utils.add_iron_railing(bm, "X", y1 - 0.04, x0, x1, z4, 1.10, BM["metal_steel_light"], BM["ext_wall_accent"])
    mesh_utils.add_iron_railing(bm, "Y", x0 + 0.04, y0, y1, z4, 1.10, BM["metal_steel_light"], BM["ext_wall_accent"])
    mesh_utils.add_iron_railing(bm, "Y", x1 - 0.04, y0, y1, z4, 1.10, BM["metal_steel_light"], BM["ext_wall_accent"])
    mesh_utils.add_iron_railing(bm, "Y", s3_x0, s3_y0, s3_y1, z4, 1.05, BM["metal_steel_light"], None)
    mesh_utils.add_iron_railing(bm, "X", s3_y0, s3_x0, s3_x1, z4, 1.05, BM["metal_steel_light"], None)

    # Watertight Hollow Stone Drum + Fully Closed Hollow Verdigris Copper Dome centered at (dcx, dcy)
    dcx, dcy = cx - 0.75, cy
    dr_out = 3.55
    dr_in = 3.28
    drum_h = 2.18
    n_seg = 28

    # Subtle circular stone base ring inside dome
    mesh_utils.add_cylinder_z(bm, dcx, dcy, z4, z4 + 0.025, dr_in + 0.05, n_seg, BM["concrete_plinth"])

    def _is_drum_door(seg_idx: int) -> bool:
        a0 = 2.0 * math.pi * seg_idx / n_seg
        a1 = 2.0 * math.pi * (seg_idx + 1) / n_seg
        amid = 0.5 * (a0 + a1)
        ang_south = abs(((amid - 1.5 * math.pi + math.pi) % (2.0 * math.pi)) - math.pi)
        return ang_south < 0.36

    # Build watertight hollow drum ring segments with solid South doorway jamb caps & lintel header!
    for si in range(n_seg):
        a0 = 2.0 * math.pi * si / n_seg
        a1 = 2.0 * math.pi * (si + 1) / n_seg
        p0o = (dcx + dr_out * math.cos(a0), dcy + dr_out * math.sin(a0))
        p1o = (dcx + dr_out * math.cos(a1), dcy + dr_out * math.sin(a1))
        p0i = (dcx + dr_in * math.cos(a0), dcy + dr_in * math.sin(a0))
        p1i = (dcx + dr_in * math.cos(a1), dcy + dr_in * math.sin(a1))

        if _is_drum_door(si):
            # Solid stone lintel header across top of South doorway (z4+drum_h-0.28 .. z4+drum_h) so drum ring is 100% closed!
            zh0 = z4 + drum_h - 0.28
            zh1 = z4 + drum_h
            vb0o, vb1o = bm.verts.new((p0o[0], p0o[1], zh0)), bm.verts.new((p1o[0], p1o[1], zh0))
            vt0o, vt1o = bm.verts.new((p0o[0], p0o[1], zh1)), bm.verts.new((p1o[0], p1o[1], zh1))
            vb0i, vb1i = bm.verts.new((p0i[0], p0i[1], zh0)), bm.verts.new((p1i[0], p1i[1], zh0))
            vt0i, vt1i = bm.verts.new((p0i[0], p0i[1], zh1)), bm.verts.new((p1i[0], p1i[1], zh1))
            for quad in (
                (vb0o, vb1o, vt1o, vt0o),
                (vb1i, vb0i, vt0i, vt1i),
                (vt0o, vt1o, vt1i, vt0i),
                (vb1o, vb0o, vb0i, vb1i),
            ):
                f = bm.faces.new(quad)
                f.material_index = BM["ext_wall_accent"]
            continue

        vb0o, vb1o = bm.verts.new((p0o[0], p0o[1], z4)), bm.verts.new((p1o[0], p1o[1], z4))
        vt0o, vt1o = bm.verts.new((p0o[0], p0o[1], z4 + drum_h)), bm.verts.new((p1o[0], p1o[1], z4 + drum_h))
        vb0i, vb1i = bm.verts.new((p0i[0], p0i[1], z4)), bm.verts.new((p1i[0], p1i[1], z4))
        vt0i, vt1i = bm.verts.new((p0i[0], p0i[1], z4 + drum_h)), bm.verts.new((p1i[0], p1i[1], z4 + drum_h))
        quads = [
            (vb0o, vb1o, vt1o, vt0o),
            (vb1i, vb0i, vt0i, vt1i),
            (vt0o, vt1o, vt1i, vt0i),
            (vb1o, vb0o, vb0i, vb1i),
        ]
        # Seal left/right doorway jamb end-caps cleanly where solid drum meets the South doorway!
        if _is_drum_door((si - 1) % n_seg):
            quads.append((vb0i, vb0o, vt0o, vt0i))
        if _is_drum_door((si + 1) % n_seg):
            quads.append((vb1o, vb1i, vt1i, vt1o))
        for quad in quads:
            f = bm.faces.new(quad)
            f.material_index = BM["ext_wall_accent"]

    # Watertight Double-Sided Hollow Verdigris Copper Dome Hemisphere (closed all the way to apex + solid slit edges!)
    z_base = z4 + drum_h
    n_ring = 10  # ri = 0..9, capped cleanly at apex vertex!
    rings_out, rings_in = [], []
    for ri in range(n_ring):
        phi = (math.pi * 0.485) * (ri / (n_ring - 1))
        ro, zo = dr_out * math.cos(phi), z_base + dr_out * math.sin(phi)
        ri_r, zi = dr_in * math.cos(phi), z_base + dr_in * math.sin(phi)
        rings_out.append([bm.verts.new((dcx + ro * math.cos(2.0 * math.pi * si / n_seg), dcy + ro * math.sin(2.0 * math.pi * si / n_seg), zo)) for si in range(n_seg)])
        rings_in.append([bm.verts.new((dcx + ri_r * math.cos(2.0 * math.pi * si / n_seg), dcy + ri_r * math.sin(2.0 * math.pi * si / n_seg), zi)) for si in range(n_seg)])

    # Apex vertices completely closing top of outer & inner dome shells!
    apex_out = bm.verts.new((dcx, dcy, z_base + dr_out))
    apex_in = bm.verts.new((dcx, dcy, z_base + dr_in))

    def _is_slit_cell(ri_idx: int, si_idx: int) -> bool:
        return si_idx in (3, 4) and 1 <= ri_idx <= n_ring - 2

    # Bottom dome soffit ring closing gap between outer & inner shells at z_base
    for si in range(n_seg):
        nsi = (si + 1) % n_seg
        fb = bm.faces.new((rings_out[0][nsi], rings_out[0][si], rings_in[0][si], rings_in[0][nsi]))
        fb.material_index = BM["metal_steel_light"]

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
            if _is_slit_cell(ri, si):
                continue
            m_idx = BM["metal_steel_light"] if si in (2, 5) else BM["observatory_dome"]
            f_out = bm.faces.new((rings_out[ri][si], rings_out[ri][nsi], rings_out[ri + 1][nsi], rings_out[ri + 1][si]))
            f_out.material_index = m_idx
            f_in = bm.faces.new((rings_in[ri][nsi], rings_in[ri][si], rings_in[ri + 1][si], rings_in[ri + 1][nsi]))
            f_in.material_index = m_idx

    # Seal ALL 4 perimeter edges of the NE sky-viewing slit (si=3..4, ri=1..n_ring-2) so zero paper-thin gaps exist!
    for ri in range(1, n_ring - 1):
        # Right slit wall (si = 3) & left slit wall (si = 5)
        f_sr = bm.faces.new((rings_out[ri][3], rings_in[ri][3], rings_in[ri + 1][3], rings_out[ri + 1][3]))
        f_sr.material_index = BM["metal_steel_light"]
        f_sl = bm.faces.new((rings_in[ri][5], rings_out[ri][5], rings_out[ri + 1][5], rings_in[ri + 1][5]))
        f_sl.material_index = BM["metal_steel_light"]
    for si in (3, 4):
        nsi = (si + 1) % n_seg
        # Bottom slit sill (ri = 1) & top slit lintel (ri = n_ring - 1)
        f_sb = bm.faces.new((rings_out[1][si], rings_out[1][nsi], rings_in[1][nsi], rings_in[1][si]))
        f_sb.material_index = BM["metal_steel_light"]
        f_st = bm.faces.new((rings_in[n_ring - 1][si], rings_in[n_ring - 1][nsi], rings_out[n_ring - 1][nsi], rings_out[n_ring - 1][si]))
        f_st.material_index = BM["metal_steel_light"]

    # Close dome apex crown completely with solid triangle fan + bronze weather finial!
    for si in range(n_seg):
        nsi = (si + 1) % n_seg
        f_ao = bm.faces.new((rings_out[n_ring - 1][si], rings_out[n_ring - 1][nsi], apex_out))
        f_ao.material_index = BM["observatory_dome"]
        f_ai = bm.faces.new((rings_in[n_ring - 1][nsi], rings_in[n_ring - 1][si], apex_in))
        f_ai.material_index = BM["observatory_dome"]
    mesh_utils.add_cylinder_z(bm, dcx, dcy, z_base + dr_out - 0.08, z_base + dr_out + 0.14, 0.36, 16, BM["metal_steel_light"])
    mesh_utils.add_cylinder_z(bm, dcx, dcy, z_base + dr_out + 0.14, z_base + dr_out + 0.65, 0.045, 8, BM["metal_steel_light"])

    # ---- Refined Meiji/Taisho Brass Equatorial Refractor Telescope (smooth oriented cylinders!) ----
    # 1. Stepped octagonal/16-sided dressed Tohoku stone pier + dark cast-iron mounting base
    mesh_utils.add_cylinder_z(bm, dcx, dcy, z4, z4 + 0.16, 0.56, 16, BM["concrete_plinth"])
    mesh_utils.add_cylinder_z(bm, dcx, dcy, z4 + 0.16, z4 + 1.32, 0.40, 16, BM["ext_wall_accent"])
    mesh_utils.add_cylinder_z(bm, dcx, dcy, z4 + 1.32, z4 + 1.44, 0.45, 16, BM["metal_steel_light"])
    mesh_utils.add_cylinder_z(bm, dcx, dcy, z4 + 1.44, z4 + 1.66, 0.24, 14, BM["metal_steel_light"])

    # 2. German Equatorial Mount Head: polar axis aimed North at 38.5 deg (real Onagawa latitude!)
    mount_c = (dcx, dcy, z4 + 1.88)
    lat_r = math.radians(38.5)
    p_pol_s = (dcx, dcy - 0.30 * math.cos(lat_r), mount_c[2] - 0.30 * math.sin(lat_r))
    p_pol_n = (dcx, dcy + 0.34 * math.cos(lat_r), mount_c[2] + 0.34 * math.sin(lat_r))
    mesh_utils.add_cylinder_oriented(bm, p_pol_s, p_pol_n, 0.13, 0.11, 16, BM["metal_steel_light"])
    # Brass RA setting circle ring
    mesh_utils.add_cylinder_oriented(
        bm,
        (dcx, dcy - 0.14 * math.cos(lat_r), mount_c[2] - 0.14 * math.sin(lat_r)),
        (dcx, dcy - 0.06 * math.cos(lat_r), mount_c[2] - 0.06 * math.sin(lat_r)),
        0.22, 0.22, 18, BM["observatory_dome"],
    )

    # Tube optical axis aimed straight through NE viewing slit center (az = 51.4 deg, elev = 42 deg)
    slit_az = 2.0 * math.pi * 4.0 / n_seg
    elev = math.radians(42.0)
    dir_x = math.cos(elev) * math.cos(slit_az)
    dir_y = math.cos(elev) * math.sin(slit_az)
    dir_z = math.sin(elev)
    # Lateral right-hand axis perpendicular to tube for equatorial offset & counterweight shaft
    lat_x, lat_y = math.sin(slit_az), -math.cos(slit_az)

    # Declination axis crossbar + offset cradle + counterweight shaft & twin iron weights
    cradle_c = (mount_c[0] + lat_x * 0.32, mount_c[1] + lat_y * 0.32, mount_c[2] + 0.16)
    cw_end = (mount_c[0] - lat_x * 0.72, mount_c[1] - lat_y * 0.72, mount_c[2] - 0.18)
    mesh_utils.add_cylinder_oriented(bm, (mount_c[0] - lat_x * 0.16, mount_c[1] - lat_y * 0.16, mount_c[2] - 0.02), cradle_c, 0.095, 0.085, 14, BM["metal_steel_light"])
    mesh_utils.add_cylinder_oriented(bm, mount_c, cw_end, 0.032, 0.032, 10, BM["metal_steel_light"])
    # Twin stepped cast-iron counterweight discs
    for frac in (0.64, 0.84):
        cwp0 = (mount_c[0] + (cw_end[0] - mount_c[0]) * (frac - 0.06), mount_c[1] + (cw_end[1] - mount_c[1]) * (frac - 0.06), mount_c[2] + (cw_end[2] - mount_c[2]) * (frac - 0.06))
        cwp1 = (mount_c[0] + (cw_end[0] - mount_c[0]) * (frac + 0.06), mount_c[1] + (cw_end[1] - mount_c[1]) * (frac + 0.06), mount_c[2] + (cw_end[2] - mount_c[2]) * (frac + 0.06))
        mesh_utils.add_cylinder_oriented(bm, cwp0, cwp1, 0.19, 0.19, 16, BM["metal_steel_light"])

    def _tube_pt(s: float, off_up: float = 0.0) -> tuple[float, float, float]:
        # Local up vector perpendicular to optical axis in vertical plane
        up_x = -math.sin(elev) * math.cos(slit_az)
        up_y = -math.sin(elev) * math.sin(slit_az)
        up_z = math.cos(elev)
        return (
            cradle_c[0] + dir_x * s + up_x * off_up,
            cradle_c[1] + dir_y * s + up_y * off_up,
            cradle_c[2] + dir_z * s + up_z * off_up,
        )

    # 3. Main 3.3m Tapered Optical Tube (classic cream-enameled Taisho refractor with bronze cradle rings & verdigris dew shield!)
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(-1.05), _tube_pt(1.55), 0.125, 0.165, 20, BM["ext_wall_cream"])
    # Bronze mounting cradle sleeve & twin clamping rings
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(-0.34), _tube_pt(0.34), 0.155, 0.162, 20, BM["metal_steel_light"])
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(-0.42), _tube_pt(-0.35), 0.162, 0.162, 20, BM["observatory_dome"])
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(0.35), _tube_pt(0.42), 0.168, 0.168, 20, BM["observatory_dome"])
    # Front objective brass collar, flared dew shield hood & dark objective lens glass
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(1.55), _tube_pt(1.68), 0.178, 0.186, 20, BM["metal_steel_light"])
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(1.68), _tube_pt(2.22), 0.182, 0.194, 20, BM["observatory_dome"])
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(1.66), _tube_pt(1.72), 0.162, 0.162, 18, BM["glass_window"])
    # Rear brass focuser drawtube, eyepiece collar & diagonal eyepiece
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(-1.42), _tube_pt(-1.05), 0.068, 0.118, 16, BM["metal_steel_light"])
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(-1.66), _tube_pt(-1.42), 0.042, 0.048, 14, BM["observatory_dome"])
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(-1.64, -0.02), _tube_pt(-1.64, 0.16), 0.030, 0.036, 12, BM["metal_steel_light"])
    # Parallel brass finder scope mounted cleanly on top of the main tube
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(-0.78, 0.25), _tube_pt(0.38, 0.25), 0.036, 0.044, 12, BM["observatory_dome"])
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(-0.48, 0.14), _tube_pt(-0.48, 0.25), 0.018, 0.018, 8, BM["metal_steel_light"])
    mesh_utils.add_cylinder_oriented(bm, _tube_pt(0.16, 0.15), _tube_pt(0.16, 0.25), 0.018, 0.018, 8, BM["metal_steel_light"])

    # 4 Warm corner lanterns on the 4F stargazing terrace wrought-iron parapet posts
    for lx in (x0 + 0.18, x1 - 0.18):
        for ly in (y0 + 0.18, y1 - 0.18):
            mesh_utils.add_cylinder_z(bm, lx, ly, z4 + 1.12, z4 + 1.48, 0.13, 10, BM["lamp_milk_glass"])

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
        obs_obj.data.polygons.foreach_set(
            "use_smooth",
            [
                (p.material_index == dome_idx)
                or (p.center.z > z4 + 1.30 and p.center.x < s3_x0 - 0.5 and math.hypot(p.center.x - dcx, p.center.y - dcy) < 2.6)
                for p in obs_obj.data.polygons
            ],
        )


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
