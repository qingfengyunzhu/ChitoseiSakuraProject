"""Stage 3B: Onagawa, Miyagi coastal site, roads, stone courtyard, athletics field, pine trees & bay."""

import math
import random
import bmesh
import bpy
import numpy as np
from mathutils import Vector

from . import config
from . import mesh_utils


SMAT_KEYS = [
    "site_grass",          # 0
    "road_asphalt",        # 1
    "road_curb",           # 2
    "marking_white",       # 3
    "parking_asphalt",     # 4
    "courtyard_paver",     # 5  Stone flagstone courtyard (石畳)
    "track_red",           # 6  Weathered Tohoku clay/red track
    "pitch_turf_dark",     # 7
    "pitch_turf_light",    # 8
    "metal_steel_light",   # 9  Wrought iron
    "frame_dark_alu",      # 10 Dark Taisho timber
    "glass_window",        # 11
    "concrete_plinth",     # 12 Coastal stone masonry
    "door_wood",           # 13 Aged wood benches
    "roof_tile_terracotta",# 14 Smoked kawara roofs
    "ocean_pacific",       # 15 Onagawa Bay Pacific Ocean
    "mountain_forest",     # 16 Tohoku coastal ria mountain ridges
    "ext_wall_cream",      # 17 Tohoku plaster facades
    "ext_brick_warm",      # 18 Taisho red brick gate & accent walls
    "ext_wall_accent",     # 19 Stone coping & gate caps
    "lamp_milk_glass",     # 20 Warm town/gate lamps (lit at night)
]
SM = {k: i for i, k in enumerate(SMAT_KEYS)}


def _eval_coastal_z(wx: float, wy: float) -> float:
    """Deterministic Onagawa coastal elevation: strictly Z=0 on campus plateau, hills N/W, bay S/E."""
    world_w = config.GRID_W * config.CELL_M  # 315.0m
    world_h = config.GRID_H * config.CELL_M  # 187.5m
    if -12.0 <= wx <= world_w + 8.0 and -10.0 <= wy <= world_h + 14.0:
        return 0.0

    dx_w = max(0.0, -12.0 - wx)
    dx_e = max(0.0, wx - (world_w + 8.0))
    dy_s = max(0.0, -10.0 - wy)
    dy_n = max(0.0, wy - (world_h + 14.0))

    cove_wave = 14.0 * math.sin(wx * 0.018 + wy * 0.012) + 8.0 * math.cos(wy * 0.031 - wx * 0.015)
    sea_dist = max(0.0, math.hypot(dx_e, dy_s) + cove_wave * 0.45)
    hill_dist = max(0.0, math.hypot(dx_w * 0.95, dy_n * 1.05) - cove_wave * 0.35)

    if (dx_e > 0.0 or dy_s > 0.0) and hill_dist < 45.0:
        t_sea = min(1.0, sea_dist / 58.0)
        smooth_t = t_sea * t_sea * (3.0 - 2.0 * t_sea)
        wz = -11.5 * smooth_t
        if wx > 480.0 and wy > 160.0:
            p_dist = math.hypot((wx - 660.0) * 0.72, (wy - 390.0) * 0.85)
            pen = max(0.0, 1.0 - p_dist / 250.0)
            if pen > 0.0:
                wz = max(wz, -10.0 + pen * 58.0)
        return wz

    t_hill = min(1.0, hill_dist / 210.0)
    smooth_h = t_hill * t_hill * (3.0 - 2.0 * t_hill)
    ridge = (
        0.50 * math.sin(wx * 0.011 + 0.6) * math.cos(wy * 0.010 - 0.3)
        + 0.30 * math.sin(wx * 0.024 - wy * 0.018)
        + 0.20 * math.cos(wx * 0.043 + wy * 0.031)
    )
    coastal_fade = 1.0
    if wx > 360.0:
        coastal_fade *= max(0.0, 1.0 - (wx - 360.0) / 180.0)
    if wy < -20.0:
        coastal_fade *= max(0.0, 1.0 - (-20.0 - wy) / 110.0)
    return smooth_h * coastal_fade * (52.0 + 30.0 * (0.5 + 0.5 * ridge)) - (1.0 - coastal_fade) * 10.5


def _build_ground_and_roads(layout: dict, mats: list, col: bpy.types.Collection) -> None:
    bm = bmesh.new()

    # Exact merged road network from 1F purple cells (campus plateau itself is seamless terrain below)
    road_mask = layout["site"]["road_mask"]
    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(road_mask):
        x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
        mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, 0.04, SM["road_asphalt"])
        dx, dy = x1 - x0, y1 - y0
        if dx >= 12.0 and dy <= 9.0:
            my = 0.5 * (y0 + y1)
            for sx in np.arange(x0 + 1.5, x1 - 2.5, 5.0):
                mesh_utils.add_box(bm, float(sx), my - 0.07, 0.04, float(sx) + 2.2, my + 0.07, 0.052, SM["marking_white"])
        elif dy >= 12.0 and dx <= 9.0:
            mx = 0.5 * (x0 + x1)
            for sy in np.arange(y0 + 1.5, y1 - 2.5, 5.0):
                mesh_utils.add_box(bm, mx - 0.07, float(sy), 0.04, mx + 0.07, float(sy) + 2.2, 0.052, SM["marking_white"])

    # Weathered granite road curbs
    gh, gw = road_mask.shape
    curb_w, curb_h = 0.20, 0.13
    for r in range(gh):
        for c in range(gw):
            if not road_mask[r, c]:
                continue
            x0, y0, x1, y1 = config.bbox_to_world(c, r, c + 1, r + 1)
            if r == 0 or not road_mask[r - 1, c]:
                mesh_utils.add_box(bm, x0, y1 - curb_w, 0.04, x1, y1, curb_h, SM["road_curb"])
            if r == gh - 1 or not road_mask[r + 1, c]:
                mesh_utils.add_box(bm, x0, y0, 0.04, x1, y0 + curb_w, curb_h, SM["road_curb"])
            if c == 0 or not road_mask[r, c - 1]:
                mesh_utils.add_box(bm, x0, y0, 0.04, x0 + curb_w, y1, curb_h, SM["road_curb"])
            if c == gw - 1 or not road_mask[r, c + 1]:
                mesh_utils.add_box(bm, x1 - curb_w, y0, 0.04, x1, y1, curb_h, SM["road_curb"])

    mesh_utils.finalize_bmesh_object("Site_Ground_Roads", bm, col, mats)


def _build_onagawa_coastline(mats: list, col: bpy.types.Collection) -> None:
    """Create a seamless Onagawa, Miyagi coastal terrain: flat campus terrace -> natural shoreline -> Pacific Bay & Tohoku hills."""
    bm_sea = bmesh.new()
    mesh_utils.add_box(bm_sea, -680.0, -680.0, -10.5, 1150.0, 980.0, -8.5, SM["ocean_pacific"])
    mesh_utils.finalize_bmesh_object("Site_Onagawa_Bay_Ocean", bm_sea, col, mats, uv_scale=0.05)

    # Single continuous terrain mesh: strictly flat Z=0 across entire campus, organically sloping into bay & hills outside
    bm_terr = bmesh.new()
    world_w = config.GRID_W * config.CELL_M  # 315m
    world_h = config.GRID_H * config.CELL_M  # 187.5m

    # Non-uniform grid with extra resolution near campus shoreline boundary
    xs = sorted(set(
        list(np.linspace(-560.0, -25.0, 22))
        + list(np.linspace(-25.0, world_w + 20.0, 24))
        + list(np.linspace(world_w + 20.0, 860.0, 22))
    ))
    ys = sorted(set(
        list(np.linspace(-420.0, -18.0, 18))
        + list(np.linspace(-18.0, world_h + 24.0, 18))
        + list(np.linspace(world_h + 24.0, 780.0, 20))
    ))

    verts_grid = []
    face_heights = []
    for wy in ys:
        vrow = []
        for wx in xs:
            wz = _eval_coastal_z(wx, wy)
            vrow.append(bm_terr.verts.new((wx, wy, wz)))
        verts_grid.append(vrow)

    for j in range(len(ys) - 1):
        for i in range(len(xs) - 1):
            quad = (verts_grid[j][i], verts_grid[j][i + 1], verts_grid[j + 1][i + 1], verts_grid[j + 1][i])
            avg_z = 0.25 * sum(v.co.z for v in quad)
            f = bm_terr.faces.new(quad)
            # Campus grass on flat/coastal slope, deep mountain pine forest on hills > 6m
            if avg_z > 6.5:
                f.material_index = SM["mountain_forest"]
            elif avg_z < -3.5:
                f.material_index = SM["concrete_plinth"]  # Rocky coastal sea ledge
            else:
                f.material_index = SM["site_grass"]
            face_heights.append(avg_z)

    terr_obj = mesh_utils.finalize_bmesh_object("Site_Onagawa_Coastal_Terrain", bm_terr, col, mats, uv_scale=0.04)
    if terr_obj is not None:
        terr_obj.data.polygons.foreach_set("use_smooth", [z > 0.2 or z < -0.2 for z in face_heights])


def _build_parking_lots(layout: dict, mats: list, col: bpy.types.Collection) -> None:
    bm = bmesh.new()
    for pspec in layout["site"]["parking_specs"]:
        x0, y0, x1, y1 = config.bbox_to_world(*pspec["bbox"])
        mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, 0.045, SM["parking_asphalt"])
        dx, dy = x1 - x0, y1 - y0

        if pspec["kind"] == "car":
            if dx >= dy:
                n_stalls = max(2, int((dx - 1.0) // 2.7))
                sw = (dx - 1.0) / n_stalls
                for i in range(n_stalls + 1):
                    lx = x0 + 0.5 + i * sw
                    mesh_utils.add_box(bm, lx - 0.06, y0 + 0.6, 0.045, lx + 0.06, y1 - 0.6, 0.058, SM["marking_white"])
            else:
                n_stalls = max(2, int((dy - 1.0) // 2.7))
                sh = (dy - 1.0) / n_stalls
                for i in range(n_stalls + 1):
                    ly = y0 + 0.5 + i * sh
                    mesh_utils.add_box(bm, x0 + 0.6, ly - 0.06, 0.045, x1 - 0.6, ly + 0.06, 0.058, SM["marking_white"])
        else:
            # Vintage dark-timber & smoked-kawara pitched bicycle parking shed
            shed_y0, shed_y1 = y0 + 0.7, y1 - 0.7
            shed_x0, shed_x1 = x0 + 0.9, x1 - 0.9
            mesh_utils.add_gable_roof_along(bm, shed_x0, shed_y0, shed_x1, shed_y1, 2.35, 3.10, "X", SM["roof_tile_terracotta"], SM["frame_dark_alu"], SM["frame_dark_alu"], overhang=0.35)
            n_cols = max(2, int((shed_x1 - shed_x0) // 5.0) + 1)
            for i in range(n_cols):
                px = shed_x0 + (shed_x1 - shed_x0) * i / (n_cols - 1)
                mesh_utils.add_box(bm, px - 0.08, shed_y0 + 0.15, 0.045, px + 0.08, shed_y0 + 0.31, 2.38, SM["frame_dark_alu"])
                mesh_utils.add_box(bm, px - 0.08, shed_y1 - 0.31, 0.045, px + 0.08, shed_y1 - 0.15, 2.38, SM["frame_dark_alu"])
            for rx in np.arange(shed_x0 + 1.0, shed_x1 - 1.0, 1.4):
                mesh_utils.add_box(bm, float(rx), shed_y0 + 0.8, 0.05, float(rx) + 0.05, shed_y1 - 0.8, 0.55, SM["metal_steel_light"])

    mesh_utils.finalize_bmesh_object("Site_Parking_Lots", bm, col, mats)


def _add_stadium_ring_band(bm, cx, cy, straight_half, r_in, r_out, z0, z1, mat_idx, arc_segs=20):
    pts_in, pts_out = [], []
    for i in range(arc_segs + 1):
        ang = math.pi * i / arc_segs
        ca, sa = math.cos(ang), math.sin(ang)
        pts_in.append((cx + r_in * ca, cy + straight_half + r_in * sa))
        pts_out.append((cx + r_out * ca, cy + straight_half + r_out * sa))
    for i in range(arc_segs + 1):
        ang = math.pi + math.pi * i / arc_segs
        ca, sa = math.cos(ang), math.sin(ang)
        pts_in.append((cx + r_in * ca, cy - straight_half + r_in * sa))
        pts_out.append((cx + r_out * ca, cy - straight_half + r_out * sa))

    n = len(pts_in)
    v_in = [bm.verts.new((p[0], p[1], z1)) for p in pts_in]
    v_out = [bm.verts.new((p[0], p[1], z1)) for p in pts_out]
    for i in range(n):
        ni = (i + 1) % n
        f = bm.faces.new((v_out[i], v_out[ni], v_in[ni], v_in[i]))
        f.material_index = mat_idx


def _build_playground(layout: dict, mats: list, col: bpy.types.Collection) -> None:
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*layout["site"]["standalone_specs"]["playground"]["bbox"])
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)

    mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, 0.025, SM["site_grass"])

    r_outer, track_w = 29.5, 7.4
    r_inner = r_outer - track_w
    straight_half = 18.5

    _add_stadium_ring_band(bm, cx, cy, straight_half, r_inner, r_outer, 0.025, 0.05, SM["track_red"])
    for lane in range(7):
        rl = r_inner + track_w * lane / 6.0
        _add_stadium_ring_band(bm, cx, cy, straight_half, rl - 0.04, rl + 0.04, 0.05, 0.062, SM["marking_white"])

    pw, pl = 38.0, 60.0
    px0, px1 = cx - pw * 0.5, cx + pw * 0.5
    py0, py1 = cy - pl * 0.5, cy + pl * 0.5
    n_stripes = 10
    sh = pl / n_stripes
    for i in range(n_stripes):
        mesh_utils.add_box(bm, px0, py0 + i * sh, 0.025, px1, py0 + (i + 1) * sh, 0.045, SM["pitch_turf_dark"] if i % 2 == 0 else SM["pitch_turf_light"])

    lw = 0.14
    z0, z1 = 0.045, 0.062
    mesh_utils.add_box(bm, px0, py0, z0, px1, py0 + lw, z1, SM["marking_white"])
    mesh_utils.add_box(bm, px0, py1 - lw, z0, px1, py1, z1, SM["marking_white"])
    mesh_utils.add_box(bm, px0, py0, z0, px0 + lw, py1, z1, SM["marking_white"])
    mesh_utils.add_box(bm, px1 - lw, py0, z0, px1, py1, z1, SM["marking_white"])
    mesh_utils.add_box(bm, px0, cy - lw * 0.5, z0, px1, cy + lw * 0.5, z1, SM["marking_white"])
    _add_stadium_ring_band(bm, cx, cy, 0.0, 5.4, 5.55, z0, z1, SM["marking_white"], arc_segs=16)

    for end_y, sgn in ((py0, 1.0), (py1, -1.0)):
        box_y = end_y + sgn * 9.5
        by0, by1 = min(end_y, box_y), max(end_y, box_y)
        mesh_utils.add_box(bm, cx - 10.0, by0, z0, cx + 10.0, by0 + lw, z1, SM["marking_white"])
        mesh_utils.add_box(bm, cx - 10.0, by1 - lw, z0, cx + 10.0, by1, z1, SM["marking_white"])
        mesh_utils.add_box(bm, cx - 10.0, by0, z0, cx - 10.0 + lw, by1, z1, SM["marking_white"])
        mesh_utils.add_box(bm, cx + 10.0 - lw, by0, z0, cx + 10.0, by1, z1, SM["marking_white"])
        gw = 3.65
        gy_back = end_y - sgn * 1.8
        mesh_utils.add_box(bm, cx - gw, end_y - 0.06, 0.04, cx - gw + 0.12, end_y + 0.06, 2.48, SM["marking_white"])
        mesh_utils.add_box(bm, cx + gw - 0.12, end_y - 0.06, 0.04, cx + gw, end_y + 0.06, 2.48, SM["marking_white"])
        mesh_utils.add_box(bm, cx - gw, end_y - 0.06, 2.38, cx + gw, end_y + 0.06, 2.50, SM["marking_white"])
        mesh_utils.add_box(bm, cx - gw, min(end_y, gy_back), 2.38, cx - gw + 0.08, max(end_y, gy_back), 2.46, SM["marking_white"])
        mesh_utils.add_box(bm, cx + gw - 0.08, min(end_y, gy_back), 2.38, cx + gw, max(end_y, gy_back), 2.46, SM["marking_white"])
        mesh_utils.add_box(bm, cx - gw, gy_back - 0.05, 0.04, cx - gw + 0.08, gy_back + 0.05, 2.46, SM["marking_white"])
        mesh_utils.add_box(bm, cx + gw - 0.08, gy_back - 0.05, 0.04, cx + gw, gy_back + 0.05, 2.46, SM["marking_white"])

    # Goal nets & corner flags for soccer pitch
    for end_y, sgn in ((py0, 1.0), (py1, -1.0)):
        gw = 3.65
        gy_back = end_y - sgn * 1.8
        by0, by1 = min(end_y, gy_back), max(end_y, gy_back)
        # Net back & side panels (subtle crisp white mesh grid)
        for nx in np.arange(cx - gw + 0.45, cx + gw, 0.55):
            mesh_utils.add_box(bm, float(nx) - 0.015, gy_back - 0.015, 0.05, float(nx) + 0.015, gy_back + 0.015, 2.42, SM["marking_white"])
        for nz in (0.55, 1.15, 1.75, 2.25):
            mesh_utils.add_box(bm, cx - gw, gy_back - 0.015, nz, cx + gw, gy_back + 0.015, nz + 0.03, SM["marking_white"])
            mesh_utils.add_box(bm, cx - gw, by0, nz, cx - gw + 0.03, by1, nz + 0.03, SM["marking_white"])
            mesh_utils.add_box(bm, cx + gw - 0.03, by0, nz, cx + gw, by1, nz + 0.03, SM["marking_white"])

    for fx in (px0, px1):
        for fy in (py0, py1):
            mesh_utils.add_cylinder_z(bm, fx, fy, 0.04, 1.55, 0.025, 6, SM["marking_white"])
            mesh_utils.add_box(bm, fx, fy, 1.25, fx + 0.36, fy + 0.04, 1.52, SM["ext_brick_warm"])

    # Perimeter sports fence (with 2 wide open pedestrian entrances on West road side, clear of bleachers!)
    west_open_1 = (cy - 28.0, cy - 22.0)
    west_open_2 = (cy + 22.0, cy + 28.0)
    for fy in np.arange(y0 + 2.5, y1 - 1.5, 4.5):
        in_gap = (west_open_1[0] <= fy <= west_open_1[1]) or (west_open_2[0] <= fy <= west_open_2[1])
        if not in_gap:
            mesh_utils.add_box(bm, x0 + 0.2, float(fy) - 0.06, 0.02, x0 + 0.32, float(fy) + 0.06, 3.0, SM["metal_steel_light"])
        mesh_utils.add_box(bm, x1 - 0.32, float(fy) - 0.06, 0.02, x1 - 0.2, float(fy) + 0.06, 3.0, SM["metal_steel_light"])
    # Fence top & mid rails along East, North, South and non-gap West stretches
    for rz in (1.5, 2.92):
        mesh_utils.add_box(bm, x1 - 0.30, y0 + 0.5, rz, x1 - 0.22, y1 - 0.5, rz + 0.06, SM["metal_steel_light"])
        mesh_utils.add_box(bm, x0 + 0.3, y0 + 0.22, rz, x1 - 0.3, y0 + 0.30, rz + 0.06, SM["metal_steel_light"])
        mesh_utils.add_box(bm, x0 + 0.3, y1 - 0.30, rz, x1 - 0.3, y1 - 0.22, rz + 0.06, SM["metal_steel_light"])
        for wy0, wy1 in ((y0 + 0.5, west_open_1[0]), (west_open_1[1], west_open_2[0]), (west_open_2[1], y1 - 0.5)):
            mesh_utils.add_box(bm, x0 + 0.22, wy0, rz, x0 + 0.30, wy1, rz + 0.06, SM["metal_steel_light"])

    # Stone spectator bleachers (center) + covered wooden team dugouts (north/south flanking)
    # Kept strictly inside x0+0.65 .. x0+2.45 (192.65..194.45), leaving >=1.05m clear buffer before running track (195.5)!
    for tier in range(3):
        tx0 = x0 + 0.65 + tier * 0.60
        th = 0.42 * (3 - tier)
        mesh_utils.add_box(bm, tx0, cy - 10.5, 0.02, tx0 + 0.60, cy + 10.5, th - 0.04, SM["concrete_plinth"])
        mesh_utils.add_box(bm, tx0 + 0.06, cy - 10.4, th - 0.04, tx0 + 0.56, cy + 10.4, th + 0.01, SM["door_wood"])
    for dy_off in (-19.5, 13.0):
        dg_y0, dg_y1 = cy + dy_off, cy + dy_off + 6.5
        dg_x0, dg_x1 = x0 + 0.65, x0 + 2.25
        mesh_utils.add_box(bm, dg_x0, dg_y0, 0.04, dg_x0 + 0.10, dg_y0 + 0.10, 2.35, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, dg_x0, dg_y1 - 0.10, 0.04, dg_x0 + 0.10, dg_y1, 2.35, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, dg_x1 - 0.10, dg_y0, 0.04, dg_x1, dg_y0 + 0.10, 2.55, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, dg_x1 - 0.10, dg_y1 - 0.10, 0.04, dg_x1, dg_y1, 2.55, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, dg_x0 - 0.12, dg_y0 - 0.2, 2.40, dg_x1 + 0.12, dg_y1 + 0.2, 2.52, SM["roof_tile_terracotta"])
        mesh_utils.add_box(bm, dg_x0 + 0.25, dg_y0 + 0.5, 0.42, dg_x0 + 0.85, dg_y1 - 0.5, 0.48, SM["door_wood"])
        for leg_y in (dg_y0 + 0.8, dg_y0 + 3.2, dg_y1 - 0.8):
            mesh_utils.add_box(bm, dg_x0 + 0.32, leg_y - 0.05, 0.04, dg_x0 + 0.78, leg_y + 0.05, 0.42, SM["frame_dark_alu"])

    # North-West Sports Equipment Shed (操场左上角器材仓库 — hollow walkable interior + utility racks + ceiling lamps)
    sh_x0, sh_x1 = x0 + 1.5, x0 + 7.5
    sh_y0, sh_y1 = y1 - 8.2, y1 - 2.0
    sh_cx = 0.5 * (sh_x0 + sh_x1)
    sh_cy = 0.5 * (sh_y0 + sh_y1)
    sh_z0, sh_z1 = 0.20, 2.95
    sh_wt = 0.22
    mesh_utils.add_box(bm, sh_x0, sh_y0, 0.02, sh_x1, sh_y1, sh_z0, SM["concrete_plinth"])
    # Entry threshold ramp on South side
    mesh_utils.add_box(bm, sh_cx - 1.25, sh_y0 - 0.55, 0.02, sh_cx + 1.25, sh_y0, 0.11, SM["concrete_plinth"])
    # 4 hollow exterior walls with openable South double door & side clerestory windows
    s_ops_sh = [{"u0": sh_cx - 1.10, "u1": sh_cx + 1.10, "z0": sh_z0, "z1": sh_z0 + 2.15, "kind": "door_double"}]
    w_ops_sh = [{"u0": sh_cy - 1.1, "u1": sh_cy + 1.1, "z0": sh_z0 + 1.55, "z1": sh_z0 + 2.35, "kind": "window"}]
    mesh_utils.add_wall_with_openings(bm, "X", sh_y0 + sh_wt * 0.5, sh_x0, sh_x1, sh_z0, sh_z1, sh_wt, s_ops_sh, SM["ext_wall_cream"], SM["frame_dark_alu"], SM["glass_window"], SM["door_wood"], SM["metal_steel_light"], mat_sill_stone=SM["ext_wall_accent"])
    mesh_utils.add_wall_with_openings(bm, "X", sh_y1 - sh_wt * 0.5, sh_x0, sh_x1, sh_z0, sh_z1, sh_wt, [], SM["ext_wall_cream"], SM["frame_dark_alu"], SM["glass_window"], SM["door_wood"], SM["metal_steel_light"], mat_sill_stone=SM["ext_wall_accent"])
    mesh_utils.add_wall_with_openings(bm, "Y", sh_x0 + sh_wt * 0.5, sh_y0, sh_y1, sh_z0, sh_z1, sh_wt, w_ops_sh, SM["ext_wall_cream"], SM["frame_dark_alu"], SM["glass_window"], SM["door_wood"], SM["metal_steel_light"], mat_sill_stone=SM["ext_wall_accent"])
    mesh_utils.add_wall_with_openings(bm, "Y", sh_x1 - sh_wt * 0.5, sh_y0, sh_y1, sh_z0, sh_z1, sh_wt, w_ops_sh, SM["ext_wall_cream"], SM["frame_dark_alu"], SM["glass_window"], SM["door_wood"], SM["metal_steel_light"], mat_sill_stone=SM["ext_wall_accent"])
    # Ceiling soffit & watertight fascia beams sealing wall-to-roof junction + gable kawara roof (zero gap!)
    mesh_utils.add_box(bm, sh_x0 - 0.02, sh_y0 - 0.02, sh_z1 - 0.08, sh_x1 + 0.02, sh_y1 + 0.02, sh_z1 + 0.14, SM["ext_wall_cream"])
    mesh_utils.add_box(bm, sh_x0 - 0.08, sh_y0 - 0.06, sh_z1 - 0.04, sh_x1 + 0.08, sh_y0 + 0.24, sh_z1 + 0.16, SM["frame_dark_alu"])
    mesh_utils.add_box(bm, sh_x0 - 0.08, sh_y1 - 0.24, sh_z1 - 0.04, sh_x1 + 0.08, sh_y1 + 0.06, sh_z1 + 0.16, SM["frame_dark_alu"])
    mesh_utils.add_gable_roof_along(bm, sh_x0, sh_y0, sh_x1, sh_y1, sh_z1 - 0.02, 4.10, "X", SM["roof_tile_terracotta"], SM["ext_wall_cream"], SM["frame_dark_alu"], overhang=0.45)

    # 3 Heavy-duty interior utility / sports equipment racks (West, North, East walls)
    def _add_shed_rack(rx0: float, ry0: float, rx1: float, ry1: float) -> None:
        for px in (rx0 + 0.04, rx1 - 0.04):
            for py in (ry0 + 0.04, ry1 - 0.04):
                mesh_utils.add_box(bm, px - 0.025, py - 0.025, sh_z0, px + 0.025, py + 0.025, sh_z0 + 1.98, SM["metal_steel_light"])
        for sz in (0.18, 0.68, 1.18, 1.68, 1.96):
            mesh_utils.add_box(bm, rx0, ry0, sh_z0 + sz, rx1, ry1, sh_z0 + sz + 0.04, SM["door_wood"])
        # Crates, ball boxes & folded mats on shelves
        cx_r, cy_r = 0.5 * (rx0 + rx1), 0.5 * (ry0 + ry1)
        dx_r, dy_r = rx1 - rx0, ry1 - ry0
        if dy_r > dx_r:
            for bi, by_off in enumerate((-1.25, -0.35, 0.55, 1.30)):
                mat_b = SM["ext_brick_warm"] if bi % 2 == 0 else SM["frame_dark_alu"]
                mesh_utils.add_box(bm, rx0 + 0.08, cy_r + by_off - 0.28, sh_z0 + 0.22, rx1 - 0.08, cy_r + by_off + 0.28, sh_z0 + 0.58, mat_b)
                mesh_utils.add_box(bm, rx0 + 0.08, cy_r + by_off - 0.24, sh_z0 + 0.72, rx1 - 0.08, cy_r + by_off + 0.24, sh_z0 + 1.05, SM["ext_wall_accent"] if bi % 2 == 0 else SM["ext_brick_warm"])
                mesh_utils.add_box(bm, rx0 + 0.10, cy_r + by_off - 0.22, sh_z0 + 1.22, rx1 - 0.10, cy_r + by_off + 0.22, sh_z0 + 1.52, SM["marking_white"] if bi % 2 == 1 else SM["frame_dark_alu"])
        else:
            for bi, bx_off in enumerate((-1.15, -0.25, 0.65)):
                mat_b = SM["ext_brick_warm"] if bi % 2 == 0 else SM["frame_dark_alu"]
                mesh_utils.add_box(bm, cx_r + bx_off - 0.32, ry0 + 0.08, sh_z0 + 0.22, cx_r + bx_off + 0.32, ry1 - 0.08, sh_z0 + 0.58, mat_b)
                mesh_utils.add_box(bm, cx_r + bx_off - 0.28, ry0 + 0.08, sh_z0 + 0.72, cx_r + bx_off + 0.28, ry1 - 0.08, sh_z0 + 1.04, SM["ext_wall_accent"])
                mesh_utils.add_box(bm, cx_r + bx_off - 0.26, ry0 + 0.10, sh_z0 + 1.22, cx_r + bx_off + 0.26, ry1 - 0.10, sh_z0 + 1.54, SM["marking_white"])

    _add_shed_rack(sh_x0 + 0.30, sh_y0 + 1.05, sh_x0 + 0.88, sh_y1 - 0.90)   # West wall rack
    _add_shed_rack(sh_x1 - 0.88, sh_y0 + 1.05, sh_x1 - 0.30, sh_y1 - 0.90)   # East wall rack
    _add_shed_rack(sh_x0 + 1.15, sh_y1 - 0.86, sh_x1 - 1.15, sh_y1 - 0.28)   # North wall rack

    # 2 Ceiling milk-glass lamps inside Equipment Shed (glow warmly at night!)
    for lsy in (sh_y0 + 2.0, sh_y1 - 1.9):
        mesh_utils.add_cylinder_z(bm, sh_cx, lsy, sh_z1 - 0.30, sh_z1 - 0.08, 0.02, 6, SM["metal_steel_light"])
        mesh_utils.add_cylinder_z(bm, sh_cx, lsy, sh_z1 - 0.48, sh_z1 - 0.28, 0.16, 10, SM["lamp_milk_glass"])

    # North Scoreboard & Sports Clock
    mesh_utils.add_box(bm, cx - 2.8, y1 - 2.6, 0.04, cx - 2.55, y1 - 2.35, 3.8, SM["metal_steel_light"])
    mesh_utils.add_box(bm, cx + 2.55, y1 - 2.6, 0.04, cx + 2.8, y1 - 2.35, 3.8, SM["metal_steel_light"])
    mesh_utils.add_box(bm, cx - 3.0, y1 - 2.65, 2.0, cx + 3.0, y1 - 2.30, 3.75, SM["frame_dark_alu"])
    mesh_utils.add_box(bm, cx - 2.75, y1 - 2.68, 2.2, cx + 2.75, y1 - 2.63, 3.55, SM["road_asphalt"])

    # East Side Horizontal Exercise Bars (单杠/铁棒) & Sand Long-Jump Pit (沙坑)
    for bi, bh in enumerate((1.55, 1.85, 2.15)):
        bx0 = x1 - 4.2
        by_a = cy - 16.0 + bi * 2.4
        by_b = by_a + 2.2
        mesh_utils.add_cylinder_z(bm, bx0, by_a, 0.02, bh, 0.045, 8, SM["metal_steel_light"])
        mesh_utils.add_cylinder_z(bm, bx0, by_b, 0.02, bh, 0.045, 8, SM["metal_steel_light"])
        mesh_utils.add_box(bm, bx0 - 0.03, by_a, bh - 0.04, bx0 + 0.03, by_b, bh + 0.02, SM["metal_steel_light"])
    # Sand pit frame + sand bed
    mesh_utils.add_box(bm, x1 - 5.8, cy + 4.0, 0.02, x1 - 2.0, cy + 14.5, 0.12, SM["ext_wall_accent"])
    mesh_utils.add_box(bm, x1 - 5.5, cy + 4.3, 0.04, x1 - 2.3, cy + 14.2, 0.10, SM["courtyard_paver"])

    # 4 Corner Stadium Floodlight Towers (NW tower offset East of Equipment Shed at x0 + 9.2 so zero clipping!)
    for lx, ly in (
        (x0 + 2.2, y0 + 2.2),
        (x1 - 2.2, y0 + 2.2),
        (x0 + 9.2, y1 - 2.2),
        (x1 - 2.2, y1 - 2.2),
    ):
        mesh_utils.add_cylinder_z(bm, lx, ly, 0.02, 11.5, 0.18, 8, SM["metal_steel_light"])
        mesh_utils.add_box(bm, lx - 0.9, ly - 0.3, 11.2, lx + 0.9, ly + 0.3, 12.1, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, lx - 0.75, ly - 0.34, 11.35, lx + 0.75, ly + 0.34, 11.95, SM["lamp_milk_glass"])

    mesh_utils.finalize_bmesh_object("Site_Playground_SportsField", bm, col, mats)


def _add_tapered_limb(bm: bmesh.types.BMesh, p0: Vector, p1: Vector, r0: float, r1: float, segs: int, mat_idx: int) -> None:
    """Create a realistic tapered cylinder limb between arbitrary 3D points p0 -> p1."""
    axis = p1 - p0
    if axis.length < 1e-4:
        return
    z_dir = axis.normalized()
    up = Vector((0.0, 0.0, 1.0)) if abs(z_dir.z) < 0.95 else Vector((1.0, 0.0, 0.0))
    x_dir = z_dir.cross(up).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    ring0, ring1 = [], []
    for i in range(segs):
        ang = 2.0 * math.pi * i / segs
        ca, sa = math.cos(ang), math.sin(ang)
        off = x_dir * ca + y_dir * sa
        ring0.append(bm.verts.new(p0 + off * r0))
        ring1.append(bm.verts.new(p1 + off * r1))
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((ring0[i], ring0[ni], ring1[ni], ring1[i]))
        f.material_index = mat_idx


def _create_realistic_tree_mesh(name: str, foliage_mat: bpy.types.Material, bark_mat: bpy.types.Material, seed: int, is_pine: bool) -> bpy.types.Mesh:
    """Build an organic branched Japanese Black Pine (黒松) or Tohoku Zelkova (欅) tree."""
    rng = random.Random(seed)
    bm = bmesh.new()

    # Organic slightly curved multi-segment tapered trunk
    pts = [Vector((0.0, 0.0, 0.0))]
    cur = Vector((0.0, 0.0, 0.0))
    trunk_h = 4.6 if is_pine else 3.8
    for s in range(4):
        cur = cur + Vector((rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), trunk_h / 4.0))
        pts.append(cur.copy())
    radii = [0.24, 0.19, 0.14, 0.10, 0.06]
    for s in range(4):
        _add_tapered_limb(bm, pts[s], pts[s + 1], radii[s], radii[s + 1], 7, 0)

    # Branch boughs + irregular flattened foliage clusters (NO cartoon lollipop spheres!)
    branch_tips: list[tuple[Vector, float]] = [(pts[-1] + Vector((0.0, 0.0, 0.45)), 1.35)]
    n_branches = 7 if is_pine else 6
    for bi in range(n_branches):
        ang = (2.0 * math.pi * bi / n_branches) + rng.uniform(-0.28, 0.28)
        base_pt = pts[2] if bi % 2 == 0 else pts[3]
        reach = rng.uniform(1.4, 2.3) if is_pine else rng.uniform(1.2, 2.0)
        lift = rng.uniform(0.35, 1.15) if is_pine else rng.uniform(0.85, 1.85)
        tip = base_pt + Vector((math.cos(ang) * reach, math.sin(ang) * reach, lift))
        _add_tapered_limb(bm, base_pt, tip, 0.09, 0.035, 5, 0)
        branch_tips.append((tip, rng.uniform(0.95, 1.40)))
        # Secondary fork twig
        ang2 = ang + rng.uniform(-0.55, 0.55)
        tip2 = base_pt.lerp(tip, 0.55) + Vector((math.cos(ang2) * reach * 0.65, math.sin(ang2) * reach * 0.65, lift * 0.7))
        _add_tapered_limb(bm, base_pt.lerp(tip, 0.55), tip2, 0.06, 0.025, 4, 0)
        branch_tips.append((tip2, rng.uniform(0.75, 1.15)))

    # Populate layered, organically noise-displaced foliage tufts around each branch tip
    for tip, rad in branch_tips:
        for _ in range(2):
            off = Vector((rng.uniform(-0.48, 0.48), rng.uniform(-0.48, 0.48), rng.uniform(-0.18, 0.32)))
            ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rad * rng.uniform(0.68, 0.98))
            c = tip + off
            z_squash = 0.50 if is_pine else 0.74
            for v in ret["verts"]:
                jitter = 1.0 + rng.uniform(-0.26, 0.26)
                v.co.x = c.x + v.co.x * jitter
                v.co.y = c.y + v.co.y * jitter
                v.co.z = c.z + v.co.z * z_squash * jitter
            # Assign foliage material index directly on each newly created cluster's linked faces
            for v in ret["verts"]:
                for f in v.link_faces:
                    f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    # Keep slightly crisp leaf-cluster normals on foliage (avoid glossy balloon look!)
    mesh.polygons.foreach_set("use_smooth", [p.material_index == 0 for p in mesh.polygons])
    mesh.materials.append(bark_mat)
    mesh.materials.append(foliage_mat)
    return mesh


def _create_shrub_mesh(name: str, foliage_mat: bpy.types.Material, bark_mat: bpy.types.Material, seed: int) -> bpy.types.Mesh:
    """Build a lush, organic multi-mound evergreen / seasonal flowering bush for flowerbeds & campus lawns."""
    rng = random.Random(seed)
    bm = bmesh.new()
    # Low woody stem base
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.0, 0.25, 0.07, 6, 0)
    # 4 overlapping irregular foliage mounds (gives real 3D height & volume)
    offsets = [
        (0.0, 0.0, 0.42, 0.56),
        (0.36, 0.20, 0.34, 0.44),
        (-0.34, 0.24, 0.36, 0.46),
        (0.08, -0.34, 0.32, 0.45),
    ]
    for ox, oy, oz, rad in offsets:
        ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rad)
        for v in ret["verts"]:
            j = 1.0 + rng.uniform(-0.20, 0.20)
            v.co.x = ox + v.co.x * j
            v.co.y = oy + v.co.y * j
            v.co.z = max(0.06, oz + v.co.z * 0.72 * j)
            for f in v.link_faces:
                f.material_index = 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [p.material_index == 0 for p in mesh.polygons])
    mesh.materials.append(bark_mat)
    mesh.materials.append(foliage_mat)
    return mesh


def _build_courtyard_and_trees(layout: dict, mats: list, mat_lib: dict, col: bpy.types.Collection) -> None:
    bm = bmesh.new()
    courtyard_mask = layout["site"]["courtyard_mask"]
    g1 = layout["floors"][1]["grid"]

    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(courtyard_mask):
        x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
        mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, 0.05, SM["courtyard_paver"])

    tree_positions: list[tuple[float, float, float, str]] = []
    shrub_positions: list[tuple[float, float, float, str, float]] = []
    planter_cells = [
        (46, 90, 50, 94, "autumn"),
        (58, 90, 62, 94, "pine"),
        (70, 90, 74, 94, "autumn"),
        (98, 90, 102, 93, "pine"),
    ]
    for c0, r0, c1, r1, tkind in planter_cells:
        if np.all(courtyard_mask[r0:r1, c0:c1]):
            x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
            pcx, pcy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
            # Substantial stepped Taisho granite planter wall + raised coping rim (z = 0.05 .. 0.70m!)
            mesh_utils.add_box(bm, x0, y0, 0.05, x1, y1, 0.58, SM["concrete_plinth"])
            mesh_utils.add_box(bm, x0 - 0.08, y0 - 0.08, 0.58, x1 + 0.08, y1 + 0.08, 0.70, SM["ext_wall_accent"])
            mesh_utils.add_box(bm, x0 + 0.24, y0 + 0.24, 0.54, x1 - 0.24, y1 - 0.24, 0.66, SM["site_grass"])
            # Wooden benches mounted on South & North sides with stone legs
            mesh_utils.add_box(bm, x0 + 0.45, y0 - 0.52, 0.42, x1 - 0.45, y0 - 0.06, 0.49, SM["door_wood"])
            mesh_utils.add_box(bm, x0 + 0.45, y1 + 0.06, 0.42, x1 - 0.45, y1 + 0.52, 0.49, SM["door_wood"])
            for blx in (x0 + 0.85, x1 - 0.85):
                mesh_utils.add_box(bm, blx - 0.08, y0 - 0.46, 0.05, blx + 0.08, y0 - 0.10, 0.42, SM["concrete_plinth"])
                mesh_utils.add_box(bm, blx - 0.08, y1 + 0.10, 0.05, blx + 0.08, y1 + 0.46, 0.42, SM["concrete_plinth"])
            # Centerpiece tree + 4 lush flowering/evergreen shrubs inside each raised flowerbed
            tree_positions.append((pcx, pcy, 0.62, tkind))
            dx_s = max(0.8, (x1 - x0) * 0.28)
            dy_s = max(0.7, (y1 - y0) * 0.26)
            for s_idx, (sox, soy) in enumerate(((-dx_s, -dy_s), (dx_s, -dy_s), (-dx_s, dy_s), (dx_s, dy_s))):
                skind = "blossom" if s_idx % 2 == 0 else "green"
                shrub_positions.append((pcx + sox, pcy + soy, 0.60, skind, 0.92))

    mesh_utils.finalize_bmesh_object("Site_Courtyard_Plaza", bm, col, mats)

    # Rich campus open-ground vegetation (trees + flowering shrubs across open lawns, clear of roads/doors/buildings!)
    gh, gw = g1.shape
    road_mask = layout["site"]["road_mask"]
    idx_seed = 0
    for r in range(4, gh - 4, 5):
        for c in range(4, gw - 4, 6):
            # Enforce >= 3.0m (2 full cells) clearance from all buildings/roads so tree canopies NEVER clip indoors!
            if np.all(g1[r - 2 : r + 3, c - 2 : c + 3] == config.CID_EMPTY):
                wx, wy = config.cell_to_world_xy(c + 0.5, r + 0.5)
                # Keep exterior entrance approaches to Museum (x:22..32, y:41..50), Observatory (x:181..191, y:165..172) & shifted Gym 1 open!
                if (
                    (21.0 <= wx <= 33.0 and 41.0 <= wy <= 51.0)
                    or (181.0 <= wx <= 191.0 and 164.0 <= wy <= 172.0)
                    or (137.0 <= wx <= 183.0 and 52.0 <= wy <= 100.0)
                ):
                    continue
                near_road = np.any(road_mask[max(0, r - 4) : min(gh, r + 5), max(0, c - 4) : min(gw, c + 5)])
                near_edge = (r < 12 or c < 12 or c > gw - 14 or r > gh - 12)
                if near_road or near_edge or ((r * 7 + c * 11) % 5 == 0):
                    tkind = "autumn" if (idx_seed % 4 == 0) else "pine"
                    tree_positions.append((wx, wy, 0.0, tkind))
                    # Pair every second open-lawn tree with 1-2 low ornamental shrubs nearby
                    if idx_seed % 2 == 0:
                        shrub_positions.append((wx + 1.45, wy + 0.85, 0.0, "green", 1.15))
                        if idx_seed % 4 == 0:
                            shrub_positions.append((wx - 1.35, wy - 0.95, 0.0, "blossom", 1.05))
                    idx_seed += 1
                elif (r * 3 + c * 5) % 4 == 0:
                    # Standalone ornamental shrub clusters dotting open campus meadows
                    skind = "blossom" if (idx_seed % 3 == 0) else "green"
                    shrub_positions.append((wx, wy, 0.0, skind, 1.25))
                    shrub_positions.append((wx + 0.95, wy - 0.65, 0.0, "green", 0.95))
                    idx_seed += 1

    tree_col = mesh_utils.ensure_collection("Site_Trees", parent=col)
    pine_mesh_a = _create_realistic_tree_mesh("Asset_CoastalPine_A", mat_lib["tree_foliage"], mat_lib["tree_bark"], seed=101, is_pine=True)
    pine_mesh_b = _create_realistic_tree_mesh("Asset_CoastalPine_B", mat_lib["tree_foliage"], mat_lib["tree_bark"], seed=202, is_pine=True)
    autumn_mesh = _create_realistic_tree_mesh("Asset_TohokuZelkova", mat_lib["tree_foliage_autumn"], mat_lib["tree_bark"], seed=303, is_pine=False)
    shrub_green_mesh = _create_shrub_mesh("Asset_CampusShrub_Green", mat_lib["tree_foliage"], mat_lib["tree_bark"], seed=404)
    shrub_blossom_mesh = _create_shrub_mesh("Asset_CampusShrub_Blossom", mat_lib["tree_foliage_autumn"], mat_lib["tree_bark"], seed=505)

    for s_idx, (sx, sy, sz, skind, sc) in enumerate(shrub_positions, 1):
        smesh = shrub_blossom_mesh if skind == "blossom" else shrub_green_mesh
        sobj = bpy.data.objects.new(f"Shrub_{s_idx:03d}", smesh)
        sobj.location = (sx, sy, sz)
        sobj.scale = (sc, sc, sc * (0.85 + 0.25 * (s_idx % 3) / 2.0))
        sobj.rotation_euler = (0.0, 0.0, (s_idx * 1.91) % (2.0 * math.pi))
        tree_col.objects.link(sobj)

    # Scatter instanced coastal pines & zelkova along surrounding hills & town edges
    rng_hill = random.Random(7788)
    world_w = config.GRID_W * config.CELL_M
    world_h = config.GRID_H * config.CELL_M
    for _ in range(110):
        side = rng_hill.choice(["W", "NW", "N", "NE"])
        if side == "W":
            tx = rng_hill.uniform(-140.0, -16.0)
            ty = rng_hill.uniform(-5.0, world_h + 30.0)
        elif side == "NW":
            tx = rng_hill.uniform(-150.0, 20.0)
            ty = rng_hill.uniform(world_h + 18.0, world_h + 145.0)
        elif side == "N":
            tx = rng_hill.uniform(20.0, world_w + 15.0)
            ty = rng_hill.uniform(world_h + 22.0, world_h + 140.0)
        else:
            tx = rng_hill.uniform(world_w + 15.0, world_w + 75.0)
            ty = rng_hill.uniform(90.0, world_h + 85.0)
        tz = _eval_coastal_z(tx, ty)
        if tz > -1.0:
            tkind = "autumn" if rng_hill.random() < 0.22 else "pine"
            tree_positions.append((tx, ty, tz - 0.15, tkind))

    for idx, (tx, ty, tz, tkind) in enumerate(tree_positions, 1):
        if tkind == "autumn":
            m = autumn_mesh
        else:
            m = pine_mesh_a if idx % 2 == 0 else pine_mesh_b
        obj = bpy.data.objects.new(f"Tree_{idx:03d}", m)
        sc = 0.90 + 0.45 * ((idx * 43) % 10) / 10.0
        obj.location = (tx, ty, tz)
        obj.scale = (sc, sc, sc * (0.95 + 0.18 * (idx % 3) / 2.0))
        obj.rotation_euler = (0.0, 0.0, (idx * 1.37) % (2.0 * math.pi))
        tree_col.objects.link(obj)


def _build_campus_perimeter_and_gate(layout: dict, mats: list, col: bpy.types.Collection) -> None:
    """Build solid campus perimeter wall around the entire boundary, with iron gates ONLY at the 3 purple road entrances."""
    bm = bmesh.new()
    world_w = config.GRID_W * config.CELL_M  # 315.0m
    world_h = config.GRID_H * config.CELL_M  # 187.5m

    x_min, x_max = 0.7, world_w - 0.7
    y_min, y_max = 0.7, world_h - 0.7

    # Exact 3 entrances from 地图_1F.png purple road endpoints:
    # 1) West Upper Entrance (rows 96..100 -> y in [37.5, 43.5])
    # 2) West Lower Entrance (rows 120..124 -> y in [1.5, 7.5])
    # 3) South-East Entrance (cols 147..151 -> x in [220.5, 226.5])
    west_gate_1 = (37.5, 43.5)
    west_gate_2 = (1.5, 7.5)
    south_gate_3 = (220.5, 226.5)

    def add_solid_wall_x(xa: float, xb: float, y: float):
        if xb - xa < 0.3:
            return
        # Solid Japanese school perimeter wall: granite base + plastered/brick wall + coping cap + pilasters
        mesh_utils.add_box(bm, xa, y - 0.18, 0.0, xb, y + 0.18, 0.48, SM["concrete_plinth"])
        mesh_utils.add_box(bm, xa, y - 0.15, 0.48, xb, y + 0.15, 2.02, SM["ext_wall_cream"])
        mesh_utils.add_box(bm, xa, y - 0.21, 2.02, xb, y + 0.21, 2.16, SM["ext_wall_accent"])
        for px in np.arange(xa + 0.3, xb - 0.2, 6.0):
            mesh_utils.add_box(bm, float(px) - 0.20, y - 0.22, 0.0, float(px) + 0.20, y + 0.22, 2.22, SM["ext_brick_warm"])
            mesh_utils.add_box(bm, float(px) - 0.24, y - 0.26, 2.22, float(px) + 0.24, y + 0.26, 2.32, SM["ext_wall_accent"])

    def add_solid_wall_y(ya: float, yb: float, x: float):
        if yb - ya < 0.3:
            return
        mesh_utils.add_box(bm, x - 0.18, ya, 0.0, x + 0.18, yb, 0.48, SM["concrete_plinth"])
        mesh_utils.add_box(bm, x - 0.15, ya, 0.48, x + 0.15, yb, 2.02, SM["ext_wall_cream"])
        mesh_utils.add_box(bm, x - 0.21, ya, 2.02, x + 0.21, yb, 2.16, SM["ext_wall_accent"])
        for py in np.arange(ya + 0.3, yb - 0.2, 6.0):
            mesh_utils.add_box(bm, x - 0.22, float(py) - 0.20, 0.0, x + 0.22, float(py) + 0.20, 2.22, SM["ext_brick_warm"])
            mesh_utils.add_box(bm, x - 0.26, float(py) - 0.24, 2.22, x + 0.26, float(py) + 0.24, 2.32, SM["ext_wall_accent"])

    def add_iron_gate_x(xa: float, xb: float, y: float):
        # Twin brick gate piers + double wrought-iron lattice gate across [xa, xb]
        for gx in (xa, xb):
            mesh_utils.add_box(bm, gx - 0.44, y - 0.44, 0.0, gx + 0.44, y + 0.44, 0.45, SM["concrete_plinth"])
            mesh_utils.add_box(bm, gx - 0.38, y - 0.38, 0.45, gx + 0.38, y + 0.38, 2.85, SM["ext_brick_warm"])
            mesh_utils.add_box(bm, gx - 0.46, y - 0.46, 2.85, gx + 0.46, y + 0.46, 3.04, SM["ext_wall_accent"])
            mesh_utils.add_cylinder_z(bm, gx, y, 3.04, 3.42, 0.18, 10, SM["lamp_milk_glass"])
        ia, ib = xa + 0.42, xb - 0.42
        mid = 0.5 * (ia + ib)
        # Iron gate frames & rails
        for gz in (0.20, 1.15, 2.22):
            mesh_utils.add_box(bm, ia, y - 0.04, gz, mid - 0.04, y + 0.04, gz + 0.07, SM["metal_steel_light"])
            mesh_utils.add_box(bm, mid + 0.04, y - 0.04, gz, ib, y + 0.04, gz + 0.07, SM["metal_steel_light"])
        # Vertical iron pickets
        for px in np.arange(ia + 0.12, ib - 0.08, 0.24):
            if abs(float(px) - mid) < 0.08:
                continue
            mesh_utils.add_box(bm, float(px) - 0.02, y - 0.025, 0.14, float(px) + 0.02, y + 0.025, 2.38, SM["metal_steel_light"])
        # Center meeting stiles
        mesh_utils.add_box(bm, mid - 0.08, y - 0.045, 0.14, mid - 0.02, y + 0.045, 2.42, SM["metal_steel_light"])
        mesh_utils.add_box(bm, mid + 0.02, y - 0.045, 0.14, mid + 0.08, y + 0.045, 2.42, SM["metal_steel_light"])

    def add_iron_gate_y(ya: float, yb: float, x: float):
        for gy in (ya, yb):
            mesh_utils.add_box(bm, x - 0.44, gy - 0.44, 0.0, x + 0.44, gy + 0.44, 0.45, SM["concrete_plinth"])
            mesh_utils.add_box(bm, x - 0.38, gy - 0.38, 0.45, x + 0.38, gy + 0.38, 2.85, SM["ext_brick_warm"])
            mesh_utils.add_box(bm, x - 0.46, gy - 0.46, 2.85, x + 0.46, gy + 0.46, 3.04, SM["ext_wall_accent"])
            mesh_utils.add_cylinder_z(bm, x, gy, 3.04, 3.42, 0.18, 10, SM["lamp_milk_glass"])
        ia, ib = ya + 0.42, yb - 0.42
        mid = 0.5 * (ia + ib)
        for gz in (0.20, 1.15, 2.22):
            mesh_utils.add_box(bm, x - 0.04, ia, gz, x + 0.04, mid - 0.04, gz + 0.07, SM["metal_steel_light"])
            mesh_utils.add_box(bm, x - 0.04, mid + 0.04, gz, x + 0.04, ib, gz + 0.07, SM["metal_steel_light"])
        for py in np.arange(ia + 0.12, ib - 0.08, 0.24):
            if abs(float(py) - mid) < 0.08:
                continue
            mesh_utils.add_box(bm, x - 0.025, float(py) - 0.02, 0.14, x + 0.025, float(py) + 0.02, 2.38, SM["metal_steel_light"])
        mesh_utils.add_box(bm, x - 0.045, mid - 0.08, 0.14, x + 0.045, mid - 0.02, 2.42, SM["metal_steel_light"])
        mesh_utils.add_box(bm, x - 0.045, mid + 0.02, 0.14, x + 0.045, mid + 0.08, 2.42, SM["metal_steel_light"])

    # South wall split ONLY at South-East road entrance (gate 3)
    add_solid_wall_x(x_min, south_gate_3[0], y_min)
    add_iron_gate_x(south_gate_3[0], south_gate_3[1], y_min)
    add_solid_wall_x(south_gate_3[1], x_max, y_min)

    # West wall split ONLY at West Lower (gate 2) & West Upper (gate 1) road entrances
    add_solid_wall_y(y_min, west_gate_2[0], x_min)
    add_iron_gate_y(west_gate_2[0], west_gate_2[1], x_min)
    add_solid_wall_y(west_gate_2[1], west_gate_1[0], x_min)
    add_iron_gate_y(west_gate_1[0], west_gate_1[1], x_min)
    add_solid_wall_y(west_gate_1[1], y_max, x_min)

    # North & East walls completely solid
    add_solid_wall_x(x_min, x_max, y_max)
    add_solid_wall_y(y_min, y_max, x_max)

    mesh_utils.finalize_bmesh_object("Site_Campus_Perimeter", bm, col, mats)


def _add_tohoku_house(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    w: float,
    d: float,
    stories: int,
    wall_mat: int,
    roof_axis: str,
    rng: random.Random,
) -> None:
    """Build a realistic low-poly Tohoku coastal town house grounded firmly on sloped terrain."""
    z_ground = _eval_coastal_z(cx, cy)
    if z_ground < -2.2:
        return
    z_base = z_ground - 2.6  # Deep foundation skirt so houses never float on hillside slopes
    z0 = z_ground + 0.35
    h = stories * 3.05
    z1 = z0 + h
    x0, x1 = cx - w * 0.5, cx + w * 0.5
    y0, y1 = cy - d * 0.5, cy + d * 0.5

    # Concrete retaining plinth + house walls
    mesh_utils.add_box(bm, x0 - 0.15, y0 - 0.15, z_base, x1 + 0.15, y1 + 0.15, z0, SM["concrete_plinth"])
    mesh_utils.add_box(bm, x0, y0, z0, x1, y1, z1, wall_mat)

    # Pitched Japanese roof (gable or hip)
    rise = 1.9 + rng.uniform(0.2, 0.9)
    if rng.random() < 0.55:
        mesh_utils.add_gable_roof_along(bm, x0, y0, x1, y1, z1, z1 + rise, roof_axis, SM["roof_tile_terracotta"], wall_mat, SM["frame_dark_alu"], overhang=0.55)
    else:
        mesh_utils.add_pitched_hip_roof(bm, x0, y0, x1, y1, z1, z1 + rise, SM["roof_tile_terracotta"], SM["frame_dark_alu"], SM["frame_dark_alu"], overhang=0.55)

    # Recessed window bands on South & East faces (facing school/coast)
    for st in range(stories):
        wz0 = z0 + st * 3.05 + 1.05
        wz1 = wz0 + 1.25
        win_mat = SM["lamp_milk_glass"] if rng.random() < 0.38 else SM["glass_window"]
        n_w = max(2, int(w // 3.4))
        for i in range(n_w):
            wx = x0 + (i + 0.5) * (w / n_w)
            mesh_utils.add_box(bm, wx - 0.65, y0 - 0.05, wz0, wx + 0.65, y0 + 0.05, wz1, win_mat)
            mesh_utils.add_box(bm, wx - 0.65, y1 - 0.05, wz0, wx + 0.65, y1 + 0.05, wz1, SM["glass_window"])
        n_d = max(1, int(d // 3.6))
        for j in range(n_d):
            wy = y0 + (j + 0.5) * (d / n_d)
            mesh_utils.add_box(bm, x1 - 0.05, wy - 0.65, wz0, x1 + 0.05, wy + 0.65, wz1, win_mat)
            mesh_utils.add_box(bm, x0 - 0.05, wy - 0.65, wz0, x0 + 0.05, wy + 0.65, wz1, SM["glass_window"])


def _build_surrounding_tohoku_town(mats: list, col: bpy.types.Collection) -> None:
    """Build surrounding Tohoku coastal neighborhood, roads, harbor seawall & boats outside the campus."""
    bm = bmesh.new()
    rng = random.Random(202612)
    world_w = config.GRID_W * config.CELL_M  # 315.0m
    world_h = config.GRID_H * config.CELL_M  # 187.5m

    # 1) Outer perimeter coastal road running along South & West edges of campus
    mesh_utils.add_box(bm, -120.0, -9.2, -0.05, world_w + 6.0, -2.2, 0.03, SM["road_asphalt"])
    mesh_utils.add_box(bm, -11.5, -9.2, -0.05, -3.5, world_h + 12.0, 0.03, SM["road_asphalt"])
    for sx in np.arange(-108.0, world_w, 7.5):
        mesh_utils.add_box(bm, float(sx), -5.8, 0.03, float(sx) + 3.0, -5.6, 0.045, SM["marking_white"])

    # Utility poles along outer south & west avenue
    for px in np.arange(-95.0, world_w, 28.0):
        mesh_utils.add_cylinder_z(bm, float(px), -1.8, 0.0, 7.6, 0.11, 8, SM["concrete_plinth"])
        mesh_utils.add_box(bm, float(px) - 0.85, -1.9, 6.9, float(px) + 0.85, -1.7, 7.05, SM["metal_steel_light"])
    for py in np.arange(8.0, world_h, 28.0):
        mesh_utils.add_cylinder_z(bm, -2.5, float(py), 0.0, 7.6, 0.11, 8, SM["concrete_plinth"])
        mesh_utils.add_box(bm, -2.6, float(py) - 0.85, 6.9, -2.4, float(py) + 0.85, 7.05, SM["metal_steel_light"])

    # 2) West Tohoku coastal town neighborhood (visible looking West from campus)
    wall_palette = [SM["ext_wall_cream"], SM["ext_wall_accent"], SM["door_wood"], SM["ext_brick_warm"]]
    for row_x in (-24.0, -44.0, -68.0, -96.0):
        for py in np.arange(8.0, world_h + 10.0, 17.5):
            if rng.random() < 0.22:
                continue
            cx = row_x + rng.uniform(-3.0, 3.0)
            cy = float(py) + rng.uniform(-2.5, 2.5)
            w = rng.uniform(8.5, 13.5)
            d = rng.uniform(7.5, 11.5)
            stories = 2 if rng.random() < 0.72 else 1
            wmat = rng.choice(wall_palette)
            _add_tohoku_house(bm, cx, cy, w, d, stories, wmat, "Y" if rng.random() < 0.5 else "X", rng)

    # 3) North hillside residential & civic buildings (visible looking North above teaching building/theatre)
    for row_y in (208.0, 232.0, 260.0):
        for px in np.arange(-45.0, world_w + 10.0, 22.0):
            if rng.random() < 0.28:
                continue
            cx = float(px) + rng.uniform(-4.0, 4.0)
            cy = row_y + rng.uniform(-3.5, 3.5)
            w = rng.uniform(10.0, 16.5)
            d = rng.uniform(8.0, 12.5)
            stories = 2 if rng.random() < 0.65 else 3
            wmat = rng.choice(wall_palette)
            _add_tohoku_house(bm, cx, cy, w, d, stories, wmat, "X", rng)

    # 4) South-West coastal town waterfront shops & station-street buildings
    for px in np.arange(-105.0, 15.0, 19.0):
        _add_tohoku_house(bm, float(px), -22.0 + rng.uniform(-2.0, 2.0), rng.uniform(10.0, 14.0), rng.uniform(8.5, 11.0), 2, rng.choice(wall_palette), "X", rng)

    # 5) Onagawa Bay waterfront seawall, harbor pier & breakwater (South & East horizon)
    # Stone seawall retaining edge along South-East shore
    mesh_utils.add_box(bm, -20.0, -13.0, -4.5, world_w + 10.0, -9.2, 0.35, SM["concrete_plinth"])
    mesh_utils.add_box(bm, world_w + 6.5, -13.0, -4.5, world_w + 10.5, 140.0, 0.35, SM["concrete_plinth"])

    # Harbor concrete breakwater pier extending into Onagawa Bay (visible from playground & 2F/3F windows!)
    mesh_utils.add_box(bm, 180.0, -105.0, -10.0, 355.0, -96.0, -6.2, SM["concrete_plinth"])
    mesh_utils.add_box(bm, 355.0, -105.0, -10.0, 364.0, -35.0, -6.2, SM["concrete_plinth"])
    # Small white coastal harbor lighthouse at breakwater head
    mesh_utils.add_cylinder_z(bm, 184.0, -100.5, -6.2, 2.8, 1.35, 12, SM["marking_white"])
    mesh_utils.add_cylinder_z(bm, 184.0, -100.5, 2.8, 4.3, 0.95, 12, SM["lamp_milk_glass"])
    mesh_utils.add_cylinder_z(bm, 184.0, -100.5, 4.3, 5.1, 1.15, 12, SM["ext_brick_warm"])

    # Small coastal fishing boats docked in Onagawa Bay (z = -8.5 ocean surface)
    for bx, by, bl in ((230.0, -78.0, 11.0), (268.0, -82.0, 13.0), (382.0, 15.0, 12.0), (395.0, 62.0, 10.5)):
        mesh_utils.add_box(bm, bx - bl * 0.5, by - 2.0, -8.7, bx + bl * 0.5, by + 2.0, -7.2, SM["marking_white"])
        mesh_utils.add_box(bm, bx - bl * 0.52, by - 2.05, -8.3, bx + bl * 0.52, by + 2.05, -7.85, SM["road_asphalt"])
        mesh_utils.add_box(bm, bx - 1.8, by - 1.3, -7.2, bx + 2.2, by + 1.3, -5.2, SM["marking_white"])
        mesh_utils.add_box(bm, bx - 1.5, by - 1.35, -6.4, bx + 1.9, by + 1.35, -5.6, SM["glass_window"])

    mesh_utils.finalize_bmesh_object("Site_Surrounding_Town_Harbor", bm, col, mats)


def build_site(layout: dict, mat_lib: dict[str, bpy.types.Material]) -> None:
    col = mesh_utils.ensure_collection("00_Site_Context")
    mats = [mat_lib[k] for k in SMAT_KEYS]

    _build_ground_and_roads(layout, mats, col)
    _build_onagawa_coastline(mats, col)
    _build_parking_lots(layout, mats, col)
    _build_playground(layout, mats, col)
    _build_courtyard_and_trees(layout, mats, mat_lib, col)
    _build_campus_perimeter_and_gate(layout, mats, col)
    _build_surrounding_tohoku_town(mats, col)
