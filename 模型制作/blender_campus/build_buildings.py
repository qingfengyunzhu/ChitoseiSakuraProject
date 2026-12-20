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
]
BM = {k: i for i, k in enumerate(BMAT_KEYS)}


def _add_basketball_court(bm: bmesh.types.BMesh, x0: float, y0: float, x1: float, y1: float, z: float) -> None:
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    cw, cl = min(15.0, (x1 - x0) - 8.0), min(28.0, (y1 - y0) - 8.0)
    mx0, mx1 = cx - cw * 0.5, cx + cw * 0.5
    my0, my1 = cy - cl * 0.5, cy + cl * 0.5
    lw = 0.12
    zt = z + 0.015

    mesh_utils.add_box(bm, mx0, my0, z, mx1, my0 + lw, zt, BM["marking_white"])
    mesh_utils.add_box(bm, mx0, my1 - lw, z, mx1, my1, zt, BM["marking_white"])
    mesh_utils.add_box(bm, mx0, my0, z, mx0 + lw, my1, zt, BM["marking_white"])
    mesh_utils.add_box(bm, mx1 - lw, my0, z, mx1, my1, zt, BM["marking_white"])
    mesh_utils.add_box(bm, mx0, cy - lw * 0.5, z, mx1, cy + lw * 0.5, zt, BM["marking_white"])

    for end_y, dir_y in ((my0 + 1.2, 1.0), (my1 - 1.2, -1.0)):
        post_y = end_y - dir_y * 1.1
        mesh_utils.add_box(bm, cx - 0.10, post_y - 0.10, z, cx + 0.10, post_y + 0.10, z + 3.6, BM["frame_dark_alu"])
        mesh_utils.add_box(bm, cx - 0.90, end_y - 0.04, z + 2.90, cx + 0.90, end_y + 0.04, z + 3.95, BM["glass_window"])
        mesh_utils.add_box(bm, cx - 0.92, end_y - 0.06, z + 2.88, cx + 0.92, end_y + 0.06, z + 2.94, BM["frame_dark_alu"])


def _build_gym(key: str, spec: dict, mats: list, col: bpy.types.Collection) -> None:
    """Taisho brick-and-plaster gymnasium with pitched Ibushi-Kawara roof & brick buttresses."""
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*spec["bbox"])
    eh = spec["eave_h"]
    rh = spec["ridge_h"] + 1.6
    z0 = config.GROUND_PLINTH_H
    wt = 0.36
    dado_h = 3.2

    mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, z0 - 0.02, BM["concrete_plinth"])
    mesh_utils.add_box(bm, x0 + wt, y0 + wt, z0 - 0.02, x1 - wt, y1 - wt, z0, BM["floor_wood_gym"])
    _add_basketball_court(bm, x0 + wt, y0 + wt, x1 - wt, y1 - wt, z0)

    cl_z0 = z0 + eh - 2.9
    cl_z1 = z0 + eh - 0.75

    def gym_openings(u0, u1, has_entrance=False):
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
        return ops

    # Lower brick dado + upper plaster clerestory walls
    for axis, coord, u0, u1, ent in (
        ("X", y0 + wt * 0.5, x0, x1, False),
        ("X", y1 - wt * 0.5, x0, x1, False),
        ("Y", x1 - wt * 0.5, y0, y1, False),
        ("Y", x0 + wt * 0.5, y0, y1, key == "gym_2"),
    ):
        mesh_utils.add_wall_with_openings(
            bm, axis, coord, u0, u1, z0, z0 + eh, wt, gym_openings(u0, u1, ent),
            BM["ext_wall_cream"], BM["frame_dark_alu"], BM["glass_window"], BM["door_wood"], BM["metal_steel_light"],
            mat_wainscot=BM["ext_brick_warm"], wainscot_h=dado_h, mat_sill_stone=BM["ext_wall_accent"],
        )
        # Carved stone stringcourse above brick dado & at eave cornice
        mesh_utils._wall_box(bm, axis, coord, u0 - 0.08, u1 + 0.08, z0 + dado_h - 0.10, z0 + dado_h + 0.14, wt + 0.14, BM["ext_wall_accent"])
        mesh_utils._wall_box(bm, axis, coord, u0 - 0.10, u1 + 0.10, z0 + eh - 0.22, z0 + eh + 0.04, wt + 0.18, BM["ext_wall_accent"])

    # Red brick buttress pilasters along East & West walls
    for i in range(0, 8):
        py = y0 + (y1 - y0) * i / 7.0
        mesh_utils.add_box(bm, x1 - 0.10, py - 0.30, 0.0, x1 + 0.28, py + 0.30, z0 + eh, BM["ext_brick_warm"])
        mesh_utils.add_box(bm, x0 - 0.28, py - 0.30, 0.0, x0 + 0.10, py + 0.30, z0 + eh, BM["ext_brick_warm"])

    # Traditional pitched Japanese Ibushi-Kawara hip roof with verdigris copper ridge
    mesh_utils.add_pitched_hip_roof(bm, x0, y0, x1, y1, z0 + eh, z0 + rh, BM["roof_tile_terracotta"], BM["observatory_dome"], BM["wood_beam"], overhang=1.0)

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

    _build_gym("gym_1", specs["gym_1"], mats, col)
    _build_gym("gym_2", specs["gym_2"], mats, col)
    _build_theatre(specs["theatre"], mats, col)
    _build_canteen(specs["canteen"], mats, col)
    _build_museum(specs["museum"], mats, col)
    _build_observatory(specs["observatory"], mats, col)

    return [specs[k]["name_cn"] for k in ("gym_1", "gym_2", "theatre", "canteen", "museum", "observatory")]
