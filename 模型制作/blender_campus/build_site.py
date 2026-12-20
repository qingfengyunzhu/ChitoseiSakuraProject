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
    "roof_tile_terracotta",# 14 Smoked kawara bicycle shed roofs
    "ocean_pacific",       # 15 Onagawa Bay Pacific Ocean
    "mountain_forest",     # 16 Tohoku coastal ria mountain ridges
]
SM = {k: i for i, k in enumerate(SMAT_KEYS)}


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
            # Flat safe plateau bounds covering all campus buildings, roads & parking
            in_x = -12.0 <= wx <= world_w + 8.0
            in_y = -10.0 <= wy <= world_h + 14.0
            if in_x and in_y:
                wz = 0.0
            else:
                # Signed distance outside safe campus plateau
                dx_w = max(0.0, -12.0 - wx)
                dx_e = max(0.0, wx - (world_w + 8.0))
                dy_s = max(0.0, -10.0 - wy)
                dy_n = max(0.0, wy - (world_h + 14.0))

                # Organic coastline waviness (ria coastline indentation)
                cove_wave = 14.0 * math.sin(wx * 0.018 + wy * 0.012) + 8.0 * math.cos(wy * 0.031 - wx * 0.015)

                # Sloping down toward Onagawa Bay on South & East
                sea_dist = max(0.0, math.hypot(dx_e, dy_s) + cove_wave * 0.45)
                # Rising into Tohoku forested hills on North & West
                hill_dist = max(0.0, math.hypot(dx_w * 0.95, dy_n * 1.05) - cove_wave * 0.35)

                if (dx_e > 0.0 or dy_s > 0.0) and hill_dist < 45.0:
                    # Smooth coastal slope down from Z=0 to Z=-11m underwater
                    t_sea = min(1.0, sea_dist / 58.0)
                    smooth_t = t_sea * t_sea * (3.0 - 2.0 * t_sea)
                    wz = -11.5 * smooth_t
                    # Distant wooded peninsula across Onagawa Bay in far NE
                    if wx > 480.0 and wy > 160.0:
                        p_dist = math.hypot((wx - 660.0) * 0.72, (wy - 390.0) * 0.85)
                        pen = max(0.0, 1.0 - p_dist / 250.0)
                        if pen > 0.0:
                            wz = max(wz, -10.0 + pen * 58.0)
                else:
                    t_hill = min(1.0, hill_dist / 210.0)
                    smooth_h = t_hill * t_hill * (3.0 - 2.0 * t_hill)
                    ridge = (
                        0.50 * math.sin(wx * 0.011 + 0.6) * math.cos(wy * 0.010 - 0.3)
                        + 0.30 * math.sin(wx * 0.024 - wy * 0.018)
                        + 0.20 * math.cos(wx * 0.043 + wy * 0.031)
                    )
                    # Taper hill down to sea if far East or far South
                    coastal_fade = 1.0
                    if wx > 360.0:
                        coastal_fade *= max(0.0, 1.0 - (wx - 360.0) / 180.0)
                    if wy < -20.0:
                        coastal_fade *= max(0.0, 1.0 - (-20.0 - wy) / 110.0)
                    wz = smooth_h * coastal_fade * (52.0 + 30.0 * (0.5 + 0.5 * ridge)) - (1.0 - coastal_fade) * 10.5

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

    # Perimeter wrought-iron sports fence posts & stone bleacher steps
    for fy in np.arange(y0 + 3.0, y1 - 2.0, 6.0):
        mesh_utils.add_box(bm, x0 + 0.2, float(fy) - 0.06, 0.02, x0 + 0.32, float(fy) + 0.06, 2.8, SM["metal_steel_light"])
        mesh_utils.add_box(bm, x1 - 0.32, float(fy) - 0.06, 0.02, x1 - 0.2, float(fy) + 0.06, 2.8, SM["metal_steel_light"])
    for tier in range(3):
        tx0 = x0 + 0.5 + tier * 0.65
        mesh_utils.add_box(bm, tx0, cy - 22.0, 0.02, tx0 + 0.65, cy + 22.0, 0.45 * (3 - tier), SM["concrete_plinth"])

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


def _build_courtyard_and_trees(layout: dict, mats: list, mat_lib: dict, col: bpy.types.Collection) -> None:
    bm = bmesh.new()
    courtyard_mask = layout["site"]["courtyard_mask"]
    g1 = layout["floors"][1]["grid"]

    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(courtyard_mask):
        x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
        mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, 0.05, SM["courtyard_paver"])

    tree_positions: list[tuple[float, float, float, str]] = []
    planter_cells = [
        (46, 90, 50, 94, "autumn"),
        (58, 90, 62, 94, "pine"),
        (70, 90, 74, 94, "autumn"),
        (98, 90, 102, 93, "pine"),
    ]
    for c0, r0, c1, r1, tkind in planter_cells:
        if np.all(courtyard_mask[r0:r1, c0:c1]):
            x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
            mesh_utils.add_box(bm, x0, y0, 0.05, x1, y1, 0.50, SM["concrete_plinth"])
            mesh_utils.add_box(bm, x0 + 0.25, y0 + 0.25, 0.44, x1 - 0.25, y1 - 0.25, 0.51, SM["site_grass"])
            mesh_utils.add_box(bm, x0 + 0.5, y0 - 0.45, 0.42, x1 - 0.5, y0 - 0.05, 0.48, SM["door_wood"])
            mesh_utils.add_box(bm, x0 + 0.5, y1 + 0.05, 0.42, x1 - 0.5, y1 + 0.45, 0.48, SM["door_wood"])
            tree_positions.append((0.5 * (x0 + x1), 0.5 * (y0 + y1), 0.48, tkind))

    mesh_utils.finalize_bmesh_object("Site_Courtyard_Plaza", bm, col, mats)

    # Campus coastal black pines & autumn zelkova lining roads & campus perimeter (zero overlap)
    gh, gw = g1.shape
    road_mask = layout["site"]["road_mask"]
    idx_seed = 0
    for r in range(5, gh - 5, 7):
        for c in range(5, gw - 5, 9):
            if np.all(g1[r - 1 : r + 2, c - 1 : c + 2] == config.CID_EMPTY):
                near_road = np.any(road_mask[max(0, r - 4) : min(gh, r + 5), max(0, c - 4) : min(gw, c + 5)])
                near_edge = (r < 12 or c < 12 or c > gw - 14)
                if near_road or (near_edge and (r + c) % 3 == 0):
                    wx, wy = config.cell_to_world_xy(c + 0.5, r + 0.5)
                    tkind = "autumn" if (idx_seed % 5 == 0) else "pine"
                    tree_positions.append((wx, wy, 0.0, tkind))
                    idx_seed += 1

    tree_col = mesh_utils.ensure_collection("Site_Trees", parent=col)
    pine_mesh_a = _create_realistic_tree_mesh("Asset_CoastalPine_A", mat_lib["tree_foliage"], mat_lib["tree_bark"], seed=101, is_pine=True)
    pine_mesh_b = _create_realistic_tree_mesh("Asset_CoastalPine_B", mat_lib["tree_foliage"], mat_lib["tree_bark"], seed=202, is_pine=True)
    autumn_mesh = _create_realistic_tree_mesh("Asset_TohokuZelkova", mat_lib["tree_foliage_autumn"], mat_lib["tree_bark"], seed=303, is_pine=False)

    for idx, (tx, ty, tz, tkind) in enumerate(tree_positions, 1):
        if tkind == "autumn":
            m = autumn_mesh
        else:
            m = pine_mesh_a if idx % 2 == 0 else pine_mesh_b
        obj = bpy.data.objects.new(f"Tree_{idx:03d}", m)
        sc = 0.90 + 0.38 * ((idx * 43) % 10) / 10.0
        obj.location = (tx, ty, tz)
        obj.scale = (sc, sc, sc * (0.95 + 0.15 * (idx % 3) / 2.0))
        obj.rotation_euler = (0.0, 0.0, (idx * 1.37) % (2.0 * math.pi))
        tree_col.objects.link(obj)


def build_site(layout: dict, mat_lib: dict[str, bpy.types.Material]) -> None:
    col = mesh_utils.ensure_collection("00_Site_Context")
    mats = [mat_lib[k] for k in SMAT_KEYS]

    _build_ground_and_roads(layout, mats, col)
    _build_onagawa_coastline(mats, col)
    _build_parking_lots(layout, mats, col)
    _build_playground(layout, mats, col)
    _build_courtyard_and_trees(layout, mats, mat_lib, col)
