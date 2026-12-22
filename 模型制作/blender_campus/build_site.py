"""Stage 3B: Onagawa, Miyagi coastal site, roads, stone courtyard, athletics field, sakura & pine trees, courts, pond & outdoor props."""

import math
import random
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

from . import config
from . import mesh_utils


SMAT_KEYS = [
    "site_grass",           # 0
    "road_asphalt",         # 1
    "road_curb",            # 2
    "marking_white",        # 3
    "parking_asphalt",      # 4
    "courtyard_paver",      # 5  Stone flagstone courtyard (石畳)
    "track_red",            # 6  Weathered Tohoku clay/red track
    "pitch_turf_dark",      # 7
    "pitch_turf_light",     # 8
    "metal_steel_light",    # 9  Wrought iron
    "frame_dark_alu",       # 10 Dark Taisho timber / cast iron
    "glass_window",         # 11
    "concrete_plinth",      # 12 Coastal stone masonry
    "door_wood",            # 13 Aged wood benches & timber
    "roof_tile_terracotta", # 14 Smoked kawara roofs
    "ocean_pacific",        # 15 Onagawa Bay Pacific Ocean
    "mountain_forest",      # 16 Tohoku coastal ria mountain ridges
    "ext_wall_cream",       # 17 Tohoku plaster facades
    "ext_brick_warm",       # 18 Taisho red brick gate & accent walls
    "ext_wall_accent",      # 19 Stone coping & gate caps
    "lamp_milk_glass",      # 20 Warm town/gate lamps (lit at night)
    # Tier 1-3 Outdoor Campus Expansion PBR Materials
    "sakura_blossom",       # 21 Somei-Yoshino cherry blossoms
    "brass_gold",           # 22 Polished antique brass plaques & finials
    "vending_red",          # 23 Lacquered red enamel (vending / retro bike / hoop rim)
    "vending_blue",         # 24 Cool enamel blue (bicycles / recycling trim)
    "green_felt",           # 25 Tennis inner court / ping-pong tabletop
    "leather_brown",        # 26 Bicycle saddles, baskets & stray cat coat
    "cork_board",           # 27 Bulletin board accents
    "screen_glow",          # 28 Backlit vending machine display
    "pond_water",           # 29 Tranquil NW woods artificial pond water
    "plant_leaf",           # 30 Gardening club vegetables & lily pads
    "terracotta_pot",       # 31 Garden bed rich soil & clay accents
    "court_blue",           # 32 Outdoor basketball & tennis acrylic court
    "stainless_steel",      # 33 Flagpole mast, trash bins, motorcycle chrome
]
SM = {k: i for i, k in enumerate(SMAT_KEYS)}


# Canonical world-space bounding boxes for newly added outdoor landmarks (shared by builders & tree clearance)
OUTDOOR_LANDMARK_BOXES = {
    "east_bball_court": (270.2, 46.2, 299.8, 65.8),
    "east_tennis_court": (270.2, 20.2, 299.8, 39.8),
    "east_pingpong_pad": (263.5, 29.5, 267.5, 48.5),
    "nw_pond": (20.2, 82.0, 35.0, 96.2),
    "nw_swing": (39.5, 91.2, 43.5, 95.2),
    "se_guardhouse": (213.8, 7.5, 222.2, 11.5),
    "garden_beds": (115.0, 53.3, 125.0, 57.6),
    "flagpole": (113.6, 44.5, 115.9, 46.7),
    "chitosei_sakura_plaza": (123.5, 92.0, 128.5, 97.0),
}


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
        # Multi-stage coastal transition: campus bluff -> seawall terrace -> gentle pebble beach -> shallow bay -> deep sea
        t_sea = min(1.0, sea_dist / 92.0)
        if sea_dist < 14.0:
            # Upper coastal promenade & retaining slope
            wz = -0.35 * (sea_dist / 14.0)
        elif sea_dist < 42.0:
            # Embankment drop down to natural sandy/pebble beach shelf (z = -0.35 .. -7.6)
            tb = (sea_dist - 14.0) / 28.0
            sb = tb * tb * (3.0 - 2.0 * tb)
            wz = -0.35 - 7.35 * sb
        else:
            # Gentle sloped sandy beach & shallow tidal shelf dipping smoothly into Pacific sea (-7.7 .. -12.2)
            ts = min(1.0, (sea_dist - 42.0) / 52.0)
            wz = -7.70 - 4.50 * (ts * ts * (3.0 - 2.0 * ts))
        # Subtle coastal micro-relief along shoreline
        wz += 0.35 * math.sin(wx * 0.09 + wy * 0.07) * min(1.0, sea_dist / 25.0)
        if wx > 465.0 and wy > 130.0:
            p_dist = math.hypot((wx - 660.0) * 0.72, (wy - 390.0) * 0.85)
            pen = max(0.0, 1.0 - p_dist / 270.0)
            if pen > 0.0:
                pen_ridge = 0.78 + 0.22 * math.sin(wx * 0.025) * math.cos(wy * 0.025)
                wz = max(wz, -10.0 + pen * 64.0 * pen_ridge)
        return wz

    t_hill = min(1.0, hill_dist / 215.0)
    smooth_h = t_hill * t_hill * (3.0 - 2.0 * t_hill)
    ridge = (
        0.46 * math.sin(wx * 0.011 + 0.6) * math.cos(wy * 0.010 - 0.3)
        + 0.28 * math.sin(wx * 0.024 - wy * 0.018)
        + 0.16 * math.cos(wx * 0.043 + wy * 0.031)
        + 0.10 * math.sin(wx * 0.075 + wy * 0.062)
    )
    coastal_fade = 1.0
    if wx > 355.0:
        coastal_fade *= max(0.0, 1.0 - (wx - 355.0) / 185.0)
    if wy < -24.0:
        coastal_fade *= max(0.0, 1.0 - (-24.0 - wy) / 115.0)
    return smooth_h * coastal_fade * (56.0 + 34.0 * (0.5 + 0.5 * ridge)) - (1.0 - coastal_fade) * 10.5


def _build_ground_and_roads(layout: dict, mats: list, col: bpy.types.Collection) -> None:
    bm = bmesh.new()

    # Exact merged road network from 1F purple cells (bottom sunk to z=-0.04 to eliminate coplanar Z-fighting vs terrain z=0)
    road_mask = layout["site"]["road_mask"]
    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(road_mask):
        x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
        mesh_utils.add_box(bm, x0, y0, -0.04, x1, y1, 0.04, SM["road_asphalt"])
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
    """Create a seamless Onagawa, Miyagi coastal terrain: flat campus terrace -> seawall & pebble beach -> shallow bay -> forested Tohoku hills."""
    bm_sea = bmesh.new()
    mesh_utils.add_box(bm_sea, -680.0, -680.0, -10.5, 1150.0, 980.0, -8.5, SM["ocean_pacific"])
    mesh_utils.finalize_bmesh_object("Site_Onagawa_Bay_Ocean", bm_sea, col, mats, uv_scale=0.05)

    # Single continuous terrain mesh: strictly flat Z=0 across entire campus, organically sloping into beach, bay & terraced hills outside
    bm_terr = bmesh.new()
    world_w = config.GRID_W * config.CELL_M  # 315m
    world_h = config.GRID_H * config.CELL_M  # 187.5m

    # Higher grid density along the coastal shoreline transition band (South & East edges) for smooth beach & bluff profile
    xs = sorted(set(
        list(np.linspace(-560.0, -25.0, 24))
        + list(np.linspace(-25.0, world_w + 14.0, 24))
        + list(np.linspace(world_w + 14.0, world_w + 95.0, 14))
        + list(np.linspace(world_w + 95.0, 860.0, 18))
    ))
    ys = sorted(set(
        list(np.linspace(-420.0, -105.0, 14))
        + list(np.linspace(-105.0, -14.0, 14))
        + list(np.linspace(-14.0, world_h + 24.0, 18))
        + list(np.linspace(world_h + 24.0, 780.0, 22))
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
            z_span = max(v.co.z for v in quad) - min(v.co.z for v in quad)
            f = bm_terr.faces.new(quad)
            # Stratified coastal biome coloring: forested hills -> steep rocky cliffs -> campus lawn -> pebble beach -> sea shelf
            if avg_z > 5.5:
                f.material_index = SM["concrete_plinth"] if z_span > 5.8 else SM["mountain_forest"]
            elif avg_z < -6.2:
                f.material_index = SM["courtyard_paver"]  # Warm sandy/pebble tidal shoreline shelf
            elif avg_z < -1.8:
                f.material_index = SM["concrete_plinth"]  # Coastal stone embankment & rocky bluff
            else:
                f.material_index = SM["site_grass"]
            face_heights.append(avg_z)

    terr_obj = mesh_utils.finalize_bmesh_object("Site_Onagawa_Coastal_Terrain", bm_terr, col, mats, uv_scale=0.04)
    if terr_obj is not None:
        terr_obj.data.polygons.foreach_set("use_smooth", [True] * len(face_heights))

    # ---- Merged Low-Poly Forested Mountain Canopy Clusters & Coastal Boulders (1 draw call each, zero bald hills!) ----
    bm_forest = bmesh.new()
    rng_f = random.Random(9091)
    for _ in range(210):
        region = rng_f.choices(["W_HILL", "NW_HILL", "N_HILL", "NE_PEN"], weights=[28, 30, 30, 12], k=1)[0]
        if region == "W_HILL":
            fx = rng_f.uniform(-440.0, -95.0)
            fy = rng_f.uniform(-35.0, world_h + 100.0)
        elif region == "NW_HILL":
            fx = rng_f.uniform(-420.0, 20.0)
            fy = rng_f.uniform(world_h + 75.0, 560.0)
        elif region == "N_HILL":
            fx = rng_f.uniform(10.0, world_w + 130.0)
            fy = rng_f.uniform(world_h + 80.0, 560.0)
        else:
            fx = rng_f.uniform(510.0, 770.0)
            fy = rng_f.uniform(210.0, 520.0)
        fz = _eval_coastal_z(fx, fy)
        if fz < 5.0:
            continue
        # Cluster of 2-3 layered faceted pine/cedar canopy mounds (low-poly icosphere sub=1 -> 20 faces!)
        n_mounds = rng_f.randint(2, 3)
        for _m in range(n_mounds):
            ox = fx + rng_f.uniform(-16.0, 16.0)
            oy = fy + rng_f.uniform(-16.0, 16.0)
            oz = _eval_coastal_z(ox, oy)
            if oz < 4.5:
                continue
            rad = rng_f.uniform(11.0, 22.0)
            z_sq = rng_f.uniform(0.45, 0.72)
            ret = bmesh.ops.create_icosphere(bm_forest, subdivisions=1, radius=rad)
            mat_i = SM["pitch_turf_dark"] if rng_f.random() < 0.35 else SM["mountain_forest"]
            for v in ret["verts"]:
                j = 1.0 + rng_f.uniform(-0.22, 0.22)
                v.co.x = ox + v.co.x * j
                v.co.y = oy + v.co.y * j
                v.co.z = oz + rad * z_sq * 0.45 + v.co.z * z_sq * j
                for face in v.link_faces:
                    face.material_index = mat_i
    mesh_utils.finalize_bmesh_object("Site_Coastal_Forest_Canopies", bm_forest, col, mats, uv_scale=0.06)

    # ---- Shoreline Tidal Boulders, Wave-Breaker Tetrapods & Rocky Headland Outcrops ----
    bm_shore = bmesh.new()
    rng_s = random.Random(5152)
    # 1) South & East coastal shoreline rocks + concrete tetrapods along seawall toe
    for sx in np.arange(-45.0, world_w + 30.0, 16.0):
        for sy_off in (-18.0, -32.0, -52.0):
            rx = float(sx) + rng_s.uniform(-5.5, 5.5)
            ry = sy_off + rng_s.uniform(-4.0, 4.0)
            rz = _eval_coastal_z(rx, ry)
            if -9.8 <= rz <= -2.5:
                rad = rng_s.uniform(1.6, 3.8)
                ret = bmesh.ops.create_icosphere(bm_shore, subdivisions=1, radius=rad)
                for v in ret["verts"]:
                    v.co.x = rx + v.co.x * rng_s.uniform(0.85, 1.35)
                    v.co.y = ry + v.co.y * rng_s.uniform(0.85, 1.35)
                    v.co.z = rz + v.co.z * rng_s.uniform(0.45, 0.72)
                    for face in v.link_faces:
                        face.material_index = SM["concrete_plinth"]
    for sy in np.arange(-15.0, world_h + 15.0, 18.0):
        for sx_off in (world_w + 18.0, world_w + 36.0, world_w + 56.0):
            rx = sx_off + rng_s.uniform(-4.5, 4.5)
            ry = float(sy) + rng_s.uniform(-5.5, 5.5)
            rz = _eval_coastal_z(rx, ry)
            if -9.8 <= rz <= -2.5:
                rad = rng_s.uniform(1.8, 4.2)
                ret = bmesh.ops.create_icosphere(bm_shore, subdivisions=1, radius=rad)
                for v in ret["verts"]:
                    v.co.x = rx + v.co.x * rng_s.uniform(0.85, 1.35)
                    v.co.y = ry + v.co.y * rng_s.uniform(0.85, 1.35)
                    v.co.z = rz + v.co.z * rng_s.uniform(0.45, 0.75)
                    for face in v.link_faces:
                        face.material_index = SM["concrete_plinth"]
    # 2) Wave-breaker tetrapod armor line protecting the harbor breakwater & seawall corner
    for tx in np.arange(186.0, 354.0, 6.2):
        for ty_t in (-106.8, -109.2):
            rz = -8.4
            rad = 1.45
            ret = bmesh.ops.create_icosphere(bm_shore, subdivisions=1, radius=rad)
            for v in ret["verts"]:
                v.co.x = float(tx) + v.co.x * 1.15
                v.co.y = ty_t + v.co.y * 1.15
                v.co.z = rz + v.co.z * 0.85
                for face in v.link_faces:
                    face.material_index = SM["road_curb"]
    # 3) Subtle pale seafoam/shallow-surf ribbon hugging the waterline (cleanly above -8.5 ocean surface to prevent Z-fighting)
    mesh_utils.add_box(bm_shore, -60.0, -56.0, -8.38, world_w + 48.0, -48.0, -8.28, SM["ext_wall_accent"])
    mesh_utils.add_box(bm_shore, world_w + 42.0, -56.0, -8.38, world_w + 52.0, 155.0, -8.28, SM["ext_wall_accent"])
    mesh_utils.finalize_bmesh_object("Site_Coastal_Shoreline_Rocks", bm_shore, col, mats, uv_scale=0.12)


def _build_parking_lots(layout: dict, mats: list, col: bpy.types.Collection) -> None:
    bm = bmesh.new()
    for pspec in layout["site"]["parking_specs"]:
        x0, y0, x1, y1 = config.bbox_to_world(*pspec["bbox"])
        mesh_utils.add_box(bm, x0, y0, -0.04, x1, y1, 0.045, SM["parking_asphalt"])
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
            mesh_utils.add_gable_roof_along(
                bm, shed_x0, shed_y0, shed_x1, shed_y1, 2.35, 3.10, "X",
                SM["roof_tile_terracotta"], SM["frame_dark_alu"], SM["frame_dark_alu"], overhang=0.35,
            )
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


def _add_arc_band(bm, cx, cy, r_in, r_out, ang0, ang1, z_top, mat_idx, segs=16):
    """Flat circular arc ribbon on the XY plane (e.g. basketball 3-point arc & circles)."""
    v_in, v_out = [], []
    for i in range(segs + 1):
        ang = ang0 + (ang1 - ang0) * i / segs
        ca, sa = math.cos(ang), math.sin(ang)
        v_in.append(bm.verts.new((cx + r_in * ca, cy + r_in * sa, z_top)))
        v_out.append(bm.verts.new((cx + r_out * ca, cy + r_out * sa, z_top)))
    for i in range(segs):
        f = bm.faces.new((v_out[i], v_out[i + 1], v_in[i + 1], v_in[i]))
        f.material_index = mat_idx


def _build_playground(layout: dict, mats: list, col: bpy.types.Collection) -> None:
    bm = bmesh.new()
    x0, y0, x1, y1 = config.bbox_to_world(*layout["site"]["standalone_specs"]["playground"]["bbox"])
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)

    mesh_utils.add_box(bm, x0, y0, -0.04, x1, y1, 0.035, SM["site_grass"])

    r_outer, track_w = 29.5, 7.4
    r_inner = r_outer - track_w
    straight_half = 18.5

    _add_stadium_ring_band(bm, cx, cy, straight_half, r_inner, r_outer, 0.035, 0.060, SM["track_red"])
    for lane in range(7):
        rl = r_inner + track_w * lane / 6.0
        _add_stadium_ring_band(bm, cx, cy, straight_half, rl - 0.04, rl + 0.04, 0.060, 0.072, SM["marking_white"])

    pw, pl = 38.0, 60.0
    px0, px1 = cx - pw * 0.5, cx + pw * 0.5
    py0, py1 = cy - pl * 0.5, cy + pl * 0.5
    n_stripes = 10
    sh = pl / n_stripes
    for i in range(n_stripes):
        mesh_utils.add_box(
            bm, px0, py0 + i * sh, 0.035, px1, py0 + (i + 1) * sh, 0.056,
            SM["pitch_turf_dark"] if i % 2 == 0 else SM["pitch_turf_light"],
        )

    lw = 0.14
    z0, z1 = 0.056, 0.072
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
    for rz in (1.5, 2.92):
        mesh_utils.add_box(bm, x1 - 0.30, y0 + 0.5, rz, x1 - 0.22, y1 - 0.5, rz + 0.06, SM["metal_steel_light"])
        mesh_utils.add_box(bm, x0 + 0.3, y0 + 0.22, rz, x1 - 0.3, y0 + 0.30, rz + 0.06, SM["metal_steel_light"])
        mesh_utils.add_box(bm, x0 + 0.3, y1 - 0.30, rz, x1 - 0.3, y1 - 0.22, rz + 0.06, SM["metal_steel_light"])
        for wy0, wy1 in ((y0 + 0.5, west_open_1[0]), (west_open_1[1], west_open_2[0]), (west_open_2[1], y1 - 0.5)):
            mesh_utils.add_box(bm, x0 + 0.22, wy0, rz, x0 + 0.30, wy1, rz + 0.06, SM["metal_steel_light"])

    # Stone spectator bleachers (center) + covered wooden team dugouts (north/south flanking)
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
        mesh_utils.add_box(bm, lx - 0.75, ly - 0.42, 11.35, lx + 0.75, ly + 0.42, 11.95, SM["lamp_milk_glass"])

    mesh_utils.finalize_bmesh_object("Site_Playground_SportsField", bm, col, mats)


# ==============================================================================
# Reusable GPU-Instanced Asset_* Mesh Builders (1-3 Materials Each)
# ==============================================================================


def _create_realistic_tree_mesh(
    name: str,
    foliage_mat: bpy.types.Material,
    bark_mat: bpy.types.Material,
    seed: int,
    is_pine: bool,
) -> bpy.types.Mesh:
    """Build an organic branched Japanese Black Pine (黒松) or Tohoku Zelkova (欅) tree."""
    rng = random.Random(seed)
    bm = bmesh.new()

    pts = [Vector((0.0, 0.0, 0.0))]
    cur = Vector((0.0, 0.0, 0.0))
    trunk_h = 4.6 if is_pine else 3.8
    for s in range(4):
        cur = cur + Vector((rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), trunk_h / 4.0))
        pts.append(cur.copy())
    radii = [0.24, 0.19, 0.14, 0.10, 0.06]
    for s in range(4):
        _add_tapered_limb(bm, pts[s], pts[s + 1], radii[s], radii[s + 1], 7, 0)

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
        ang2 = ang + rng.uniform(-0.55, 0.55)
        tip2 = base_pt.lerp(tip, 0.55) + Vector((math.cos(ang2) * reach * 0.65, math.sin(ang2) * reach * 0.65, lift * 0.7))
        _add_tapered_limb(bm, base_pt.lerp(tip, 0.55), tip2, 0.06, 0.025, 4, 0)
        branch_tips.append((tip2, rng.uniform(0.75, 1.15)))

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
            for v in ret["verts"]:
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
        (46, 90, 50, 94, "sakura_a"),
        (58, 90, 62, 94, "pine"),
        (70, 90, 74, 94, "sakura_b"),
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

    # Build reusable 2-material tree meshes (all GPU-instanced with automatic LOD1!)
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

    # 4) Scatter instanced coastal pines & zelkova along surrounding hills & outer shoreline (BVH terrain raycast!)
    rng_hill = random.Random(7788)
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
        tz = _sample_terrain_z(tx, ty, terr_bvh)
        if tz > -1.0:
            tkind = "autumn" if rng_hill.random() < 0.22 else "pine"
            tree_entries.append((tx, ty, tz - 0.18, tkind, 1.0, None))

    sakura_idx = 0
    other_idx = 0
    for idx, (tx, ty, tz, tkind, scale_mult, forced_name) in enumerate(tree_entries, 1):
        if tkind == "sakura_a":
            m = sakura_mesh_a
            sakura_idx += 1
            obj_name = forced_name or f"Tree_Sakura_{sakura_idx:03d}"
        elif tkind == "sakura_b":
            m = sakura_mesh_b
            sakura_idx += 1
            obj_name = forced_name or f"Tree_Sakura_{sakura_idx:03d}"
        elif tkind == "autumn":
            m = autumn_mesh
            other_idx += 1
            obj_name = forced_name or f"Tree_{other_idx:03d}"
        else:
            m = pine_mesh_a if idx % 2 == 0 else pine_mesh_b
            other_idx += 1
            obj_name = forced_name or f"Tree_{other_idx:03d}"

        base_sc = (0.90 + 0.40 * ((idx * 43) % 10) / 10.0) if forced_name is None else 1.0
        sc = base_sc * scale_mult
        sz = sc * (0.95 + 0.16 * (idx % 3) / 2.0) if forced_name is None else sc * 0.96
        _place_instance(
            obj_name,
            m,
            tree_col,
            (tx, ty, tz),
            rot_z=(idx * 1.37) % (2.0 * math.pi),
            scale=(sc, sc, sz),
        )


# ==============================================================================
# Campus Perimeter Walls, Ceremonial Gate Plaques & Surrounding Coastal Town
# ==============================================================================


def _build_campus_perimeter_and_gate(layout: dict, mats: list, col: bpy.types.Collection) -> None:
    """Build solid campus perimeter wall around the entire boundary, with iron gates & brass school plaques at the 3 entrances."""
    bm = bmesh.new()
    world_w = config.GRID_W * config.CELL_M  # 315.0m
    world_h = config.GRID_H * config.CELL_M  # 187.5m

    x_min, x_max = 0.7, world_w - 0.7
    y_min, y_max = 0.7, world_h - 0.7

    # Exact 3 entrances from 地图_1F.png purple road endpoints:
    west_gate_1 = (37.5, 43.5)
    west_gate_2 = (1.5, 7.5)
    south_gate_3 = (220.5, 226.5)

    def add_solid_wall_x(xa: float, xb: float, y: float):
        if xb - xa < 0.3:
            return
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
        # Twin brick gate piers + vertical brass_gold school name plaques + double wrought-iron gate
        for gx in (xa, xb):
            mesh_utils.add_box(bm, gx - 0.44, y - 0.44, 0.0, gx + 0.44, y + 0.44, 0.45, SM["concrete_plinth"])
            mesh_utils.add_box(bm, gx - 0.38, y - 0.38, 0.45, gx + 0.38, y + 0.38, 2.85, SM["ext_brick_warm"])
            mesh_utils.add_box(bm, gx - 0.46, y - 0.46, 2.85, gx + 0.46, y + 0.46, 3.04, SM["ext_wall_accent"])
            mesh_utils.add_cylinder_z(bm, gx, y, 3.04, 3.42, 0.18, 10, SM["lamp_milk_glass"])
            # Vertical Taisho brass_gold school name plaque (千歲桜私立女子学园) on outer South face (and inner North face)
            for face_y, dir_s in ((y - 0.38, -1.0), (y + 0.38, 1.0)):
                ya_f, yb_f = min(face_y, face_y + dir_s * 0.03), max(face_y, face_y + dir_s * 0.03)
                ya_b, yb_b = min(face_y + dir_s * 0.02, face_y + dir_s * 0.055), max(face_y + dir_s * 0.02, face_y + dir_s * 0.055)
                mesh_utils.add_box(bm, gx - 0.16, ya_f, 1.12, gx + 0.16, yb_f, 2.36, SM["frame_dark_alu"])
                mesh_utils.add_box(bm, gx - 0.125, ya_b, 1.16, gx + 0.125, yb_b, 2.32, SM["brass_gold"])
        ia, ib = xa + 0.42, xb - 0.42
        mid = 0.5 * (ia + ib)
        for gz in (0.20, 1.15, 2.22):
            mesh_utils.add_box(bm, ia, y - 0.04, gz, mid - 0.04, y + 0.04, gz + 0.07, SM["metal_steel_light"])
            mesh_utils.add_box(bm, mid + 0.04, y - 0.04, gz, ib, y + 0.04, gz + 0.07, SM["metal_steel_light"])
        for px in np.arange(ia + 0.12, ib - 0.08, 0.24):
            if abs(float(px) - mid) < 0.08:
                continue
            mesh_utils.add_box(bm, float(px) - 0.02, y - 0.025, 0.14, float(px) + 0.02, y + 0.025, 2.38, SM["metal_steel_light"])
        mesh_utils.add_box(bm, mid - 0.08, y - 0.045, 0.14, mid - 0.02, y + 0.045, 2.42, SM["metal_steel_light"])
        mesh_utils.add_box(bm, mid + 0.02, y - 0.045, 0.14, mid + 0.08, y + 0.045, 2.42, SM["metal_steel_light"])

    def add_iron_gate_y(ya: float, yb: float, x: float):
        for gy in (ya, yb):
            mesh_utils.add_box(bm, x - 0.44, gy - 0.44, 0.0, x + 0.44, gy + 0.44, 0.45, SM["concrete_plinth"])
            mesh_utils.add_box(bm, x - 0.38, gy - 0.38, 0.45, x + 0.38, gy + 0.38, 2.85, SM["ext_brick_warm"])
            mesh_utils.add_box(bm, x - 0.46, gy - 0.46, 2.85, x + 0.46, gy + 0.46, 3.04, SM["ext_wall_accent"])
            mesh_utils.add_cylinder_z(bm, x, gy, 3.04, 3.42, 0.18, 10, SM["lamp_milk_glass"])
            # Vertical brass_gold school name plaque on outer West face (and inner East face)
            for face_x, dir_s in ((x - 0.38, -1.0), (x + 0.38, 1.0)):
                xa_f, xb_f = min(face_x, face_x + dir_s * 0.03), max(face_x, face_x + dir_s * 0.03)
                xa_b, xb_b = min(face_x + dir_s * 0.02, face_x + dir_s * 0.055), max(face_x + dir_s * 0.02, face_x + dir_s * 0.055)
                mesh_utils.add_box(bm, xa_f, gy - 0.16, 1.12, xb_f, gy + 0.16, 2.36, SM["frame_dark_alu"])
                mesh_utils.add_box(bm, xa_b, gy - 0.125, 1.16, xb_b, gy + 0.125, 2.32, SM["brass_gold"])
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
    terr_bvh: BVHTree | None = None,
) -> None:
    """Build a detailed low-poly Japanese Tohoku coastal town house (with eaves, balcony, wainscot & yard wall)."""
    z_ground = _eval_coastal_z(cx, cy)
    if z_ground < -2.4:
        return
    z_base = z_ground - 3.0  # Deep foundation skirt so houses never float on hillside slopes
    z0 = z_ground + 0.42
    h = stories * 3.05
    z1 = z0 + h
    x0, x1 = cx - w * 0.5, cx + w * 0.5
    y0, y1 = cy - d * 0.5, cy + d * 0.5

    # 1. Stepped stone retaining plinth + subtle yard boundary low wall on South/East street sides
    mesh_utils.add_box(bm, x0 - 0.22, y0 - 0.22, z_base, x1 + 0.22, y1 + 0.22, z0, SM["concrete_plinth"])
    if rng.random() < 0.65:
        yw = 1.6
        mesh_utils.add_box(bm, x0 - yw, y0 - yw, z_ground - 0.5, x1 + yw, y0 - yw + 0.22, z_ground + 0.95, SM["ext_wall_accent"])
        mesh_utils.add_box(bm, x1 + yw - 0.22, y0 - yw, z_ground - 0.5, x1 + yw, y1 + 0.6, z_ground + 0.95, SM["ext_wall_accent"])

    # 2. Ground floor timber/brick wainscot band + upper plaster body + corner timber pilasters
    if stories >= 2:
        z_mid = z0 + 3.05
        lower_mat = SM["door_wood"] if wall_mat == SM["ext_wall_cream"] else wall_mat
        mesh_utils.add_box(bm, x0, y0, z0, x1, y1, z_mid, lower_mat)
        mesh_utils.add_box(bm, x0, y0, z_mid, x1, y1, z1, wall_mat)
        # Japanese overhanging mid-floor rain eave (庇 hisashi) wrapping South & East facades
        mesh_utils.add_box(bm, x0 - 0.45, y0 - 0.58, z_mid - 0.14, x1 + 0.45, y0 + 0.05, z_mid + 0.04, SM["roof_tile_terracotta"])
        mesh_utils.add_box(bm, x1 - 0.05, y0 - 0.45, z_mid - 0.14, x1 + 0.55, y1 + 0.45, z_mid + 0.04, SM["roof_tile_terracotta"])
        # 2F wooden veranda / balcony rail on South side
        if rng.random() < 0.58:
            bx0, bx1 = x0 + w * 0.18, x1 - w * 0.18
            mesh_utils.add_box(bm, bx0, y0 - 0.95, z_mid - 0.05, bx1, y0, z_mid + 0.08, SM["concrete_plinth"])
            mesh_utils.add_box(bm, bx0, y0 - 0.95, z_mid + 0.08, bx1, y0 - 0.85, z_mid + 0.96, SM["frame_dark_alu"])
            mesh_utils.add_box(bm, bx0, y0 - 0.95, z_mid + 0.08, bx0 + 0.10, y0, z_mid + 0.96, SM["frame_dark_alu"])
            mesh_utils.add_box(bm, bx1 - 0.10, y0 - 0.95, z_mid + 0.08, bx1, y0, z_mid + 0.96, SM["frame_dark_alu"])
    else:
        mesh_utils.add_box(bm, x0, y0, z0, x1, y1, z1, wall_mat)
        # Ground-floor entry awning
        mesh_utils.add_box(bm, cx - 1.4, y0 - 0.72, z0 + 2.15, cx + 1.4, y0 + 0.05, z0 + 2.32, SM["roof_tile_terracotta"])

    # 3. Pitched Japanese roof (gable or hip with deep dark timber eaves & ridge cap)
    rise = 2.0 + rng.uniform(0.3, 1.1)
    roof_mat = SM["frame_dark_alu"] if rng.random() < 0.35 else SM["roof_tile_terracotta"]
    if rng.random() < 0.58:
        mesh_utils.add_gable_roof_along(bm, x0, y0, x1, y1, z1, z1 + rise, roof_axis, roof_mat, wall_mat, SM["frame_dark_alu"], overhang=0.68)
    else:
        mesh_utils.add_pitched_hip_roof(bm, x0, y0, x1, y1, z1, z1 + rise, roof_mat, SM["frame_dark_alu"], SM["frame_dark_alu"], overhang=0.68)

    # 4. Non-overlapping framed windows with generous 0.18m depth clearance (eliminates distant Z-fighting flicker!)
    def _add_clean_window_y(wx_c: float, y_wall: float, out_sign: float, wz0_w: float, wz1_w: float, w_mat: int) -> None:
        # Glass pane protrudes cleanly outside wall (0.04..0.18m) with ZERO overlapping dark box behind it!
        py_in = y_wall + out_sign * 0.04
        py_out = y_wall + out_sign * 0.18
        py0, py1 = (py_in, py_out) if py_in < py_out else (py_out, py_in)
        fy_in = y_wall + out_sign * 0.02
        fy_out = y_wall + out_sign * 0.22
        fy0, fy1 = (fy_in, fy_out) if fy_in < fy_out else (fy_out, fy_in)
        mesh_utils.add_box(bm, wx_c - 0.66, py0, wz0_w, wx_c + 0.66, py1, wz1_w, w_mat)
        # 4 non-overlapping perimeter trim bars (top lintel, bottom sill, left & right jambs)
        mesh_utils.add_box(bm, wx_c - 0.78, fy0, wz1_w, wx_c + 0.78, fy1, wz1_w + 0.12, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, wx_c - 0.78, fy0, wz0_w - 0.12, wx_c + 0.78, fy1, wz0_w, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, wx_c - 0.78, fy0, wz0_w, wx_c - 0.66, fy1, wz1_w, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, wx_c + 0.66, fy0, wz0_w, wx_c + 0.78, fy1, wz1_w, SM["frame_dark_alu"])

    def _add_clean_window_x(x_wall: float, wy_c: float, out_sign: float, wz0_w: float, wz1_w: float, w_mat: int) -> None:
        px_in = x_wall + out_sign * 0.04
        px_out = x_wall + out_sign * 0.18
        px0, px1 = (px_in, px_out) if px_in < px_out else (px_out, px_in)
        fx_in = x_wall + out_sign * 0.02
        fx_out = x_wall + out_sign * 0.22
        fx0, fx1 = (fx_in, fx_out) if fx_in < fx_out else (fx_out, fx_in)
        mesh_utils.add_box(bm, px0, wy_c - 0.66, wz0_w, px1, wy_c + 0.66, wz1_w, w_mat)
        mesh_utils.add_box(bm, fx0, wy_c - 0.78, wz1_w, fx1, wy_c + 0.78, wz1_w + 0.12, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, fx0, wy_c - 0.78, wz0_w - 0.12, fx1, wy_c + 0.78, wz0_w, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, fx0, wy_c - 0.78, wz0_w, fx1, wy_c - 0.66, wz1_w, SM["frame_dark_alu"])
        mesh_utils.add_box(bm, fx0, wy_c + 0.66, wz0_w, fx1, wy_c + 0.78, wz1_w, SM["frame_dark_alu"])

    for st in range(stories):
        wz0 = z0 + st * 3.05 + 1.00
        wz1 = wz0 + 1.34
        n_w = max(2, int(w // 3.4))
        for i in range(n_w):
            wx = x0 + (i + 0.5) * (w / n_w)
            win_mat = SM["lamp_milk_glass"] if rng.random() < 0.34 else SM["glass_window"]
            _add_clean_window_y(wx, y0, -1.0, wz0, wz1, win_mat)
            _add_clean_window_y(wx, y1, 1.0, wz0, wz1, SM["glass_window"])
        n_d = max(1, int(d // 3.6))
        for j in range(n_d):
            wy = y0 + (j + 0.5) * (d / n_d)
            win_mat = SM["lamp_milk_glass"] if rng.random() < 0.30 else SM["glass_window"]
            _add_clean_window_x(x1, wy, 1.0, wz0, wz1, win_mat)
            _add_clean_window_x(x0, wy, -1.0, wz0, wz1, SM["glass_window"])


def _build_surrounding_tohoku_town(mats: list, col: bpy.types.Collection) -> None:
    """Build surrounding Tohoku coastal neighborhood, coastal promenade, stepped seawall, fishing harbor & boats."""
    bm = bmesh.new()
    rng = random.Random(202612)
    world_w = config.GRID_W * config.CELL_M  # 315.0m
    world_h = config.GRID_H * config.CELL_M  # 187.5m

    # 1) Outer perimeter coastal road running along South & West edges + East seaside promenade walkway
    mesh_utils.add_box(bm, -125.0, -9.5, -0.05, world_w + 8.0, -2.0, 0.03, SM["road_asphalt"])
    mesh_utils.add_box(bm, -11.5, -9.5, -0.05, -3.5, world_h + 14.0, 0.03, SM["road_asphalt"])
    mesh_utils.add_box(bm, world_w + 1.2, -9.5, -0.04, world_w + 8.0, 155.0, 0.04, SM["courtyard_paver"])
    for sx in np.arange(-112.0, world_w, 7.5):
        mesh_utils.add_box(bm, float(sx), -5.8, 0.03, float(sx) + 3.0, -5.6, 0.045, SM["marking_white"])

    # Coastal steel guardrails & warm streetlamps along South & East seafront promenade
    for gx in np.arange(-25.0, world_w + 7.5, 4.5):
        mesh_utils.add_box(bm, float(gx) - 0.05, -10.0, 0.0, float(gx) + 0.05, -9.88, 1.05, SM["metal_steel_light"])
    mesh_utils.add_box(bm, -25.0, -10.02, 0.96, world_w + 8.0, -9.86, 1.06, SM["metal_steel_light"])
    mesh_utils.add_box(bm, -25.0, -10.02, 0.52, world_w + 8.0, -9.86, 0.60, SM["metal_steel_light"])
    for gy in np.arange(-9.0, 148.0, 4.5):
        mesh_utils.add_box(bm, world_w + 7.6, float(gy) - 0.05, 0.0, world_w + 7.72, float(gy) + 0.05, 1.05, SM["metal_steel_light"])
    mesh_utils.add_box(bm, world_w + 7.58, -10.0, 0.96, world_w + 7.74, 150.0, 1.06, SM["metal_steel_light"])
    mesh_utils.add_box(bm, world_w + 7.58, -10.0, 0.52, world_w + 7.74, 150.0, 0.60, SM["metal_steel_light"])

    # Utility poles & seafront promenade lanterns
    for px in np.arange(-95.0, world_w, 26.0):
        mesh_utils.add_cylinder_z(bm, float(px), -1.8, 0.0, 7.6, 0.11, 8, SM["concrete_plinth"])
        mesh_utils.add_box(bm, float(px) - 0.85, -1.9, 6.9, float(px) + 0.85, -1.7, 7.05, SM["metal_steel_light"])
        mesh_utils.add_cylinder_z(bm, float(px), -2.2, 6.55, 6.85, 0.16, 8, SM["lamp_milk_glass"])
    for py in np.arange(8.0, world_h, 28.0):
        mesh_utils.add_cylinder_z(bm, -2.5, float(py), 0.0, 7.6, 0.11, 8, SM["concrete_plinth"])
        mesh_utils.add_box(bm, -2.6, float(py) - 0.85, 6.9, -2.4, float(py) + 0.85, 7.05, SM["metal_steel_light"])

    # 2) West Tohoku coastal town neighborhood
    wall_palette = [SM["ext_wall_cream"], SM["ext_wall_accent"], SM["door_wood"], SM["ext_brick_warm"]]
    for row_x in (-24.0, -44.0, -68.0, -96.0):
        for py in np.arange(8.0, world_h + 10.0, 17.5):
            if rng.random() < 0.20:
                continue
            cx = row_x + rng.uniform(-3.0, 3.0)
            cy = float(py) + rng.uniform(-2.5, 2.5)
            w = rng.uniform(8.5, 13.5)
            d = rng.uniform(7.5, 11.5)
            stories = 2 if rng.random() < 0.72 else 1
            wmat = rng.choice(wall_palette)
            _add_tohoku_house(bm, cx, cy, w, d, stories, wmat, "Y" if rng.random() < 0.5 else "X", rng, terr_bvh)

    # 3) North hillside residential & civic buildings
    for row_y in (208.0, 234.0, 264.0):
        for px in np.arange(-50.0, world_w + 15.0, 22.0):
            if rng.random() < 0.25:
                continue
            cx = float(px) + rng.uniform(-4.0, 4.0)
            cy = row_y + rng.uniform(-3.5, 3.5)
            w = rng.uniform(10.0, 16.5)
            d = rng.uniform(8.0, 12.5)
            stories = 2 if rng.random() < 0.65 else 3
            wmat = rng.choice(wall_palette)
            _add_tohoku_house(bm, cx, cy, w, d, stories, wmat, "X", rng, terr_bvh)

    # 4) South-West coastal town waterfront shops & station-street buildings
    for px in np.arange(-105.0, 15.0, 18.5):
        _add_tohoku_house(bm, float(px), -22.5 + rng.uniform(-2.0, 2.0), rng.uniform(10.0, 14.0), rng.uniform(8.5, 11.0), 2, rng.choice(wall_palette), "X", rng)

    # 5) Stepped Coastal Seawall & Embankment Terraces (smooth visual transition from plateau -> beach -> sea!)
    # Upper retaining seawall + mid stone terrace + lower shoreline revetment steps
    mesh_utils.add_box(bm, -25.0, -13.2, -3.2, world_w + 11.5, -9.5, 0.35, SM["concrete_plinth"])
    mesh_utils.add_box(bm, -25.0, -17.5, -5.8, world_w + 15.5, -13.2, -2.6, SM["road_curb"])
    mesh_utils.add_box(bm, -25.0, -23.0, -8.2, world_w + 20.5, -17.5, -5.4, SM["concrete_plinth"])
    mesh_utils.add_box(bm, world_w + 7.6, -13.2, -3.2, world_w + 11.5, 150.0, 0.35, SM["concrete_plinth"])
    mesh_utils.add_box(bm, world_w + 11.5, -17.5, -5.8, world_w + 15.5, 150.0, -2.6, SM["road_curb"])
    mesh_utils.add_box(bm, world_w + 15.5, -23.0, -8.2, world_w + 20.5, 150.0, -5.4, SM["concrete_plinth"])

    # Stone beach access stairways descending from seawall promenade toward the shore
    for st_x in (92.0, 224.0):
        for step_i in range(8):
            sy0 = -10.0 - step_i * 1.4
            sz1 = 0.0 - step_i * 0.85
            mesh_utils.add_box(bm, st_x - 2.6, sy0 - 1.5, sz1 - 1.2, st_x + 2.6, sy0, sz1, SM["ext_wall_accent"])

    # 6) Onagawa Fishing Harbor Pier, Waterfront Warehouses & Coastal Lighthouse
    mesh_utils.add_box(bm, 180.0, -105.0, -10.0, 362.0, -94.0, -6.0, SM["concrete_plinth"])
    mesh_utils.add_box(bm, 352.0, -105.0, -10.0, 366.0, -20.0, -6.0, SM["concrete_plinth"])
    # Quay concrete coping & mooring bollards
    for bx_p in np.arange(196.0, 350.0, 18.0):
        mesh_utils.add_cylinder_z(bm, float(bx_p), -95.2, -6.0, -5.25, 0.24, 8, SM["frame_dark_alu"])
    # 2 Traditional Japanese coastal fishery warehouses (水産倉庫) on the East quay apron
    for wy_wh in (-82.0, -56.0):
        mesh_utils.add_box(bm, 354.0, wy_wh - 8.5, -6.0, 364.5, wy_wh + 8.5, -0.8, SM["ext_wall_cream"])
        mesh_utils.add_gable_roof_along(bm, 354.0, wy_wh - 8.5, 364.5, wy_wh + 8.5, -0.8, 1.4, "Y", SM["roof_tile_terracotta"], SM["ext_wall_cream"], SM["frame_dark_alu"], overhang=0.55)
        mesh_utils.add_box(bm, 353.8, wy_wh - 3.2, -6.0, 354.2, wy_wh + 3.2, -2.4, SM["metal_steel_light"])

    # Classic red-and-white Onagawa harbor breakwater lighthouse
    mesh_utils.add_cylinder_z(bm, 184.5, -99.5, -6.0, -1.2, 1.65, 12, SM["marking_white"])
    mesh_utils.add_cylinder_z(bm, 184.5, -99.5, -1.2, 1.4, 1.42, 12, SM["ext_brick_warm"])
    mesh_utils.add_cylinder_z(bm, 184.5, -99.5, 1.4, 3.8, 1.25, 12, SM["marking_white"])
    mesh_utils.add_cylinder_z(bm, 184.5, -99.5, 3.8, 5.2, 0.95, 12, SM["lamp_milk_glass"])
    mesh_utils.add_cylinder_z(bm, 184.5, -99.5, 5.2, 6.2, 1.18, 12, SM["ext_brick_warm"])

    # Detailed Japanese coastal fishing boats (漁船) moored in Onagawa Bay
    for bx, by, bl in (
        (225.0, -78.0, 11.5),
        (264.0, -82.0, 13.5),
        (308.0, -76.0, 11.0),
        (382.0, 12.0, 12.5),
        (396.0, 62.0, 10.8),
    ):
        # Hull + dark waterline + deck + wheelhouse cabin + fishing mast
        mesh_utils.add_box(bm, bx - bl * 0.5, by - 2.1, -8.7, bx + bl * 0.5, by + 2.1, -7.1, SM["marking_white"])
        mesh_utils.add_box(bm, bx - bl * 0.52, by - 2.15, -8.35, bx + bl * 0.52, by + 2.15, -7.80, SM["ext_brick_warm"])
        mesh_utils.add_box(bm, bx - bl * 0.44, by - 1.85, -7.1, bx + bl * 0.44, by + 1.85, -6.95, SM["door_wood"])
        mesh_utils.add_box(bm, bx - 2.0, by - 1.35, -6.95, bx + 2.2, by + 1.35, -4.95, SM["marking_white"])
        mesh_utils.add_box(bm, bx - 1.7, by - 1.48, -6.2, bx + 1.9, by + 1.48, -5.35, SM["glass_window"])
        mesh_utils.add_cylinder_z(bm, bx + 0.4, by, -4.95, -1.6, 0.09, 6, SM["metal_steel_light"])
        mesh_utils.add_box(bm, bx - 1.4, by - 0.08, -2.5, bx + 2.4, by + 0.08, -2.35, SM["metal_steel_light"])

    mesh_utils.finalize_bmesh_object("Site_Surrounding_Town_Harbor", bm, col, mats)


def build_site(layout: dict, mat_lib: dict[str, bpy.types.Material]) -> None:
    col = mesh_utils.ensure_collection("00_Site_Context")
    prop_col = mesh_utils.ensure_collection("Site_Outdoor_Props", parent=col)
    mats = [mat_lib[k] for k in SMAT_KEYS]

    _build_ground_and_roads(layout, mats, col)
    _build_onagawa_coastline(mats, col)
    terr_bvh = _build_terrain_bvh()

    _build_parking_lots(layout, mats, col)
    _build_playground(layout, mats, col)
    _build_east_sports_courts(mats, mat_lib, col, prop_col)
    _build_nw_woods_pond_and_swing(mats, mat_lib, col, prop_col)
    _build_garden_beds_and_flagpole(mats, mat_lib, col, prop_col)
    _build_guardhouse_and_vehicles(mats, mat_lib, col, prop_col)
    _build_street_furniture(mat_lib, prop_col)
    _build_courtyard_and_trees(layout, mats, mat_lib, col, terr_bvh)
    _build_campus_perimeter_and_gate(layout, mats, col)
    _build_surrounding_tohoku_town(mats, col, terr_bvh)
