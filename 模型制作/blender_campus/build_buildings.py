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
]
BM = {k: i for i, k in enumerate(BMAT_KEYS)}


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
        s_ops.append({"u0": wx - 1.4, "u1": wx + 1.4, "z0": z0 + 2.2, "z1": z0 + eh - 2.0, "kind": "window"})

    mesh_utils.add_wall_with_openings(
        bm, "X", y0 + wt * 0.5, x0, x1, z0, z0 + eh, wt, s_ops,
        BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
        mat_sill_stone=BM["ext_wall_accent"],
    )

    # Tall side windows on East & West auditorium walls
    side_ops = []
    for fy in [y0 + 5.5 + i * 5.2 for i in range(6)]:
        side_ops.append({"u0": fy - 1.3, "u1": fy + 1.3, "z0": z0 + 3.0, "z1": z0 + eh - 1.8, "kind": "window"})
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

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_canteen(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Taisho brick-and-plaster 2-story dining hall with smoked kawara gable roof."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.0
    z0 = config.GROUND_PLINTH_H
    wt = 0.28

    mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, z0, BM["concrete_plinth"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0, x1 - wt, y1 - wt, z0 + 0.02, BM["floor_terrazzo"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0 + 3.4, x1 - wt, y1 - wt, z0 + 3.6, BM["concrete_plinth"])

    for fidx in (0, 1):
        fz0 = z0 + fidx * 3.6
        fz1 = fz0 + 3.6

        def dining_ops(u0, u1, door=False):
            ops = []
            n = max(3, int((u1 - u0) // 3.8))
            bw = (u1 - u0) / n
            for i in range(n):
                if door and i == n // 2:
                    ops.append({"u0": u0 + i * bw + 0.55, "u1": u0 + (i + 1) * bw - 0.55, "z0": fz0, "z1": fz0 + 2.45, "kind": "door_glass"})
                else:
                    ops.append({"u0": u0 + i * bw + 0.50, "u1": u0 + (i + 1) * bw - 0.50, "z0": fz0 + 0.85, "z1": fz0 + 2.80, "kind": "window"})
            return ops

        wmat = BM["ext_brick_warm"] if fidx == 0 else BM["ext_wall_cream"]
        for axis, coord, u0, u1, dr in (
            ("X", y0 + wt * 0.5, x0, x1, fidx == 0),
            ("X", y1 - wt * 0.5, x0, x1, False),
            ("Y", x0 + wt * 0.5, y0, y1, False),
            ("Y", x1 - wt * 0.5, y0, y1, False),
        ):
            mesh_utils.add_wall_with_openings(
                bm, axis, coord, u0, u1, fz0, fz1, wt, dining_ops(u0, u1, dr),
                wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
                mat_sill_stone=BM["ext_wall_accent"],
            )

    mesh_utils.add_box(bm, x0 - 0.16, y0 - 0.16, z0 + 3.45, x1 + 0.16, y1 + 0.16, z0 + 3.72, BM["ext_wall_accent"])
    mesh_utils.add_gable_roof_along(bm, x0, y0, x1, y1, z0 + eh, z0 + rh, "X", BM["roof_tile_terracotta"], BM["ext_wall_cream"], BM["observatory_dome"], overhang=0.85)

    for tx in range(int(x0 + 2.5), int(x1 - 2.0), 4):
        for ty in range(int(y0 + 2.5), int(y1 - 2.0), 3):
            mesh_utils.add_box(bm, tx, ty, z0 + 0.72, tx + 2.0, ty + 0.9, z0 + 0.77, BM["furn_desk_top"])
            mesh_utils.add_box(bm, tx + 0.1, ty + 0.1, z0, tx + 0.2, ty + 0.2, z0 + 0.72, BM["furn_metal_leg"])
            mesh_utils.add_box(bm, tx + 1.8, ty + 0.7, z0, tx + 1.9, ty + 0.8, z0 + 0.72, BM["furn_metal_leg"])

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_museum(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Heritage Taisho Red-Brick School History Museum with stone portico & Ibushi-Kawara hip roof."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.2
    z0 = config.GROUND_PLINTH_H + 0.20
    wt = 0.34
    cx = 0.5 * (x0 + x1)

    mesh_utils.add_box(bm, x0 - 0.15, y0 - 0.15, 0.0, x1 + 0.15, y1 + 0.15, z0, BM["concrete_plinth"])

    for fidx in (0, 1):
        fz0 = z0 + fidx * 3.6
        fz1 = fz0 + 3.6

        def classic_ops(u0, u1, is_front=False):
            ops = []
            n = 4
            bw = (u1 - u0) / n
            for i in range(n):
                if is_front and fidx == 0 and i in (1, 2):
                    continue
                ops.append({"u0": u0 + i * bw + 0.85, "u1": u0 + (i + 1) * bw - 0.85, "z0": fz0 + 0.85, "z1": fz0 + 2.80, "kind": "window"})
            if is_front and fidx == 0:
                ops.append({"u0": 0.5 * (u0 + u1) - 1.3, "u1": 0.5 * (u0 + u1) + 1.3, "z0": fz0, "z1": fz0 + 2.60, "kind": "door_double"})
            return ops

        for axis, coord, u0, u1, fr in (
            ("X", y0 + wt * 0.5, x0, x1, True),
            ("X", y1 - wt * 0.5, x0, x1, False),
            ("Y", x0 + wt * 0.5, y0, y1, False),
            ("Y", x1 - wt * 0.5, y0, y1, False),
        ):
            mesh_utils.add_wall_with_openings(
                bm, axis, coord, u0, u1, fz0, fz1, wt, classic_ops(u0, u1, fr),
                BM["ext_brick_warm"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
                mat_sill_stone=BM["ext_wall_accent"],
            )

    mesh_utils.add_box(bm, x0 - 0.20, y0 - 0.20, z0 + 3.45, x1 + 0.20, y1 + 0.20, z0 + 3.75, BM["ext_wall_accent"])
    mesh_utils.add_box(bm, x0 - 0.28, y0 - 0.28, z0 + eh - 0.28, x1 + 0.28, y1 + 0.28, z0 + eh + 0.05, BM["ext_wall_accent"])
    mesh_utils.add_pitched_hip_roof(bm, x0, y0, x1, y1, z0 + eh, z0 + rh, BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"], overhang=0.95)

    sx0, sy0, sx1, sy1 = config.bbox_to_world(*spec["stair_bbox"])
    mesh_utils.add_stair_flight(bm, sx0, sy0, sx1, sy1, 0.0, z0, "N", BM["concrete_plinth"], BM["concrete_plinth"], BM["frame_dark_alu"], is_exterior=True)
    mesh_utils.add_box(bm, cx - 3.6, y0 - 2.6, z0 + 3.55, cx + 3.6, y0 + 0.1, z0 + 4.05, BM["ext_wall_accent"])
    mesh_utils.add_gable_roof_along(bm, cx - 3.5, y0 - 2.5, cx + 3.5, y0 + 0.1, z0 + 4.05, z0 + 5.55, "Y", BM["roof_tile_terracotta"], BM["ext_wall_accent"], BM["observatory_dome"], overhang=0.45)
    for px in (cx - 3.0, cx - 1.3, cx + 1.3, cx + 3.0):
        mesh_utils.add_cylinder_z(bm, px, y0 - 2.1, z0, z0 + 3.55, 0.22, 12, BM["ext_wall_accent"])

    mesh_utils.finalize_bmesh_object(f"Standalone_{spec['name_cn']}", bm, col, mats)


def _build_observatory(spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Meiji/Taisho red-brick & stone astronomical tower topped with oxidized verdigris copper dome."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    dr = spec["dome_radius"]
    z0 = config.GROUND_PLINTH_H
    wt = 0.34
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)

    mesh_utils.add_box(bm, x0 - 0.15, y0 - 0.15, 0.0, x1 + 0.15, y1 + 0.15, z0, BM["concrete_plinth"])

    for fidx in (0, 1, 2):
        fz0 = z0 + fidx * 3.6
        fz1 = fz0 + 3.6
        wmat = BM["ext_brick_warm"] if fidx < 2 else BM["ext_wall_cream"]
        s_ops = [{"u0": cx - 1.1, "u1": cx + 1.1, "z0": fz0, "z1": fz0 + 2.45, "kind": "door_double"}] if fidx == 0 else [{"u0": cx - 1.2, "u1": cx + 1.2, "z0": fz0 + 0.9, "z1": fz0 + 2.65, "kind": "window"}]
        side_ops = [{"u0": 0.5 * (y0 + y1) - 1.2, "u1": 0.5 * (y0 + y1) + 1.2, "z0": fz0 + 0.9, "z1": fz0 + 2.65, "kind": "window"}]
        n_ops = [{"u0": cx - 1.2, "u1": cx + 1.2, "z0": fz0 + 0.9, "z1": fz0 + 2.65, "kind": "window"}]
        mesh_utils.add_wall_with_openings(bm, "X", y0 + wt * 0.5, x0, x1, fz0, fz1, wt, s_ops, wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
        mesh_utils.add_wall_with_openings(bm, "X", y1 - wt * 0.5, x0, x1, fz0, fz1, wt, n_ops, wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
        mesh_utils.add_wall_with_openings(bm, "Y", x0 + wt * 0.5, y0, y1, fz0, fz1, wt, side_ops, wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
        mesh_utils.add_wall_with_openings(bm, "Y", x1 - wt * 0.5, y0, y1, fz0, fz1, wt, side_ops, wmat, BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"], mat_sill_stone=BM["ext_wall_accent"])
        mesh_utils.add_box(bm, x0 - 0.16, y0 - 0.16, fz1 - 0.18, x1 + 0.16, y1 + 0.16, fz1 + 0.04, BM["ext_wall_accent"])

    z_deck = z0 + eh
    mesh_utils.add_box(bm, x0 - 0.25, y0 - 0.25, z_deck - 0.25, x1 + 0.25, y1 + 0.25, z_deck, BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "X", y0, x0, x1, z_deck, 1.10, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "X", y1, x0, x1, z_deck, 1.10, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "Y", x0, y0, y1, z_deck, 1.10, BM["frame_dark_alu"], BM["ext_wall_accent"])
    mesh_utils.add_balustrade(bm, "Y", x1, y0, y1, z_deck, 1.10, BM["frame_dark_alu"], BM["ext_wall_accent"])

    # Stone drum + smooth verdigris copper dome (緑青銅ドーム)
    drum_h = 1.45
    mesh_utils.add_cylinder_z(bm, cx, cy, z_deck, z_deck + drum_h, dr, 28, BM["ext_wall_accent"])

    z_base = z_deck + drum_h
    n_seg, n_ring = 28, 10
    rings = []
    for ri in range(n_ring):
        phi = (math.pi * 0.5) * (ri / n_ring)
        rr, zz = dr * math.cos(phi), z_base + dr * math.sin(phi)
        rings.append([bm.verts.new((cx + rr * math.cos(2.0 * math.pi * si / n_seg), cy + rr * math.sin(2.0 * math.pi * si / n_seg), zz)) for si in range(n_seg)])
    apex = bm.verts.new((cx, cy, z_base + dr))

    for ri in range(n_ring - 1):
        for si in range(n_seg):
            nsi = (si + 1) % n_seg
            f = bm.faces.new((rings[ri][si], rings[ri][nsi], rings[ri + 1][nsi], rings[ri + 1][si]))
            f.material_index = BM["metal_steel_light"] if si in (20, 21) else BM["observatory_dome"]
    for si in range(n_seg):
        nsi = (si + 1) % n_seg
        f = bm.faces.new((rings[-1][si], rings[-1][nsi], apex))
        f.material_index = BM["metal_steel_light"] if si in (20, 21) else BM["observatory_dome"]
    # Cap dome base ring so the observatory dome is watertight (0 open boundary edges)
    f_cap = bm.faces.new(list(reversed(rings[0])))
    f_cap.material_index = BM["ext_wall_accent"]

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
