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

    t_sea = min(1.0, sea_dist / 58.0)
    smooth_t = t_sea * t_sea * (3.0 - 2.0 * t_sea)
    wz_sea = -11.5 * smooth_t
    if wx > 480.0 and wy > 160.0:
        p_dist = math.hypot((wx - 660.0) * 0.72, (wy - 390.0) * 0.85)
        pen = max(0.0, 1.0 - p_dist / 250.0)
        if pen > 0.0:
            wz_sea = max(wz_sea, -10.0 + pen * 58.0)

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
    wz_hill = smooth_h * coastal_fade * (52.0 + 30.0 * (0.5 + 0.5 * ridge)) - (1.0 - coastal_fade) * 10.5

    if dx_e > 0.0 or dy_s > 0.0:
        # Smooth Hermite transition from bay to NE coastal hills (eliminates 33m vertical cliff discontinuity)
        u = max(0.0, min(1.0, (hill_dist - 15.0) / 70.0))
        blend = u * u * (3.0 - 2.0 * u)
        return wz_sea * (1.0 - blend) + wz_hill * blend
    return wz_hill


def _build_terrain_bvh() -> BVHTree | None:
    """Build BVHTree of actual Site_Onagawa_Coastal_Terrain mesh for exact raycast grounding."""
    terr_obj = bpy.data.objects.get("Site_Onagawa_Coastal_Terrain")
    if terr_obj is None or terr_obj.type != "MESH":
        return None
    bm_t = bmesh.new()
    bm_t.from_mesh(terr_obj.data)
    bm_t.transform(terr_obj.matrix_world)
    bvh = BVHTree.FromBMesh(bm_t)
    bm_t.free()
    return bvh


def _sample_terrain_z(wx: float, wy: float, terr_bvh: BVHTree | None) -> float:
    """Raycast downward onto terrain BVH mesh (fallback to analytic coastal elevation)."""
    if terr_bvh is not None:
        hit_loc, _, _, _ = terr_bvh.ray_cast(Vector((wx, wy, 200.0)), Vector((0.0, 0.0, -1.0)))
        if hit_loc is not None:
            return float(hit_loc.z)
    return _eval_coastal_z(wx, wy)


def _finalize_asset_mesh(
    name: str,
    bm: bmesh.types.BMesh,
    asset_mats: list[bpy.types.Material],
    smooth_mat_indices: tuple[int, ...] = (),
    uv_scale: float = 0.5,
) -> bpy.types.Mesh:
    """Convert BMesh into a reusable Asset_* Mesh with 1-3 materials, UVs & outward normals."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh_utils.apply_box_uvs(bm, uv_scale=uv_scale)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth_mat_indices:
        smooth_set = set(smooth_mat_indices)
        mesh.polygons.foreach_set("use_smooth", [p.material_index in smooth_set for p in mesh.polygons])
    for mat in asset_mats:
        mesh.materials.append(mat)
    return mesh


def _place_instance(
    name: str,
    mesh: bpy.types.Mesh,
    col: bpy.types.Collection,
    loc: tuple[float, float, float],
    rot_z: float = 0.0,
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> bpy.types.Object:
    """Place a GPU-instancing-safe object (strictly positive scale, no negative handedness)."""
    sx, sy, sz = abs(scale[0]), abs(scale[1]), abs(scale[2])
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = (0.0, 0.0, rot_z)
    obj.scale = (max(1e-3, sx), max(1e-3, sy), max(1e-3, sz))
    col.objects.link(obj)
    return obj


def _add_tapered_limb(
    bm: bmesh.types.BMesh,
    p0: Vector,
    p1: Vector,
    r0: float,
    r1: float,
    segs: int,
    mat_idx: int,
    cap_ends: bool = False,
) -> None:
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
    if cap_ends and segs >= 3:
        f0 = bm.faces.new(list(reversed(ring0)))
        f0.material_index = mat_idx
        f1 = bm.faces.new(ring1)
        f1.material_index = mat_idx


def _add_wheel_x(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    cz: float,
    radius: float,
    half_width: float,
    segs: int,
    mat_idx: int,
) -> None:
    """Add a wheel cylinder aligned along the X axle (used for bicycles & motorcycles)."""
    left, right = [], []
    for i in range(segs):
        ang = 2.0 * math.pi * i / segs
        dy = radius * math.cos(ang)
        dz = radius * math.sin(ang)
        left.append(bm.verts.new((cx - half_width, cy + dy, cz + dz)))
        right.append(bm.verts.new((cx + half_width, cy + dy, cz + dz)))
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((left[i], right[i], right[ni], left[ni]))
        f.material_index = mat_idx
    fl = bm.faces.new(list(reversed(left)))
    fl.material_index = mat_idx
    fr = bm.faces.new(right)
    fr.material_index = mat_idx


def _add_rotated_box(
    bm: bmesh.types.BMesh,
    center: Vector,
    size: tuple[float, float, float],
    rot_x: float,
    rot_y: float,
    rot_z: float,
    mat_idx: int,
) -> None:
    """Add a 3D box rotated around its center by Euler angles (rx, ry, rz)."""
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    if hx <= 1e-5 or hy <= 1e-5 or hz <= 1e-5:
        return
    m = Matrix.Translation(center) @ Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Rotation(rot_y, 4, "Y") @ Matrix.Rotation(rot_x, 4, "X")
    corners = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    ]
    vs = [bm.verts.new(m @ Vector(c)) for c in corners]
    quads = (
        (vs[0], vs[3], vs[2], vs[1]),
        (vs[4], vs[5], vs[6], vs[7]),
        (vs[0], vs[1], vs[5], vs[4]),
        (vs[2], vs[3], vs[7], vs[6]),
        (vs[3], vs[0], vs[4], vs[7]),
        (vs[1], vs[2], vs[6], vs[5]),
    )
    for q in quads:
        f = bm.faces.new(q)
        f.material_index = mat_idx


# ==============================================================================
# Core Terrain, Roads, Parking & Athletics Field Builders
# ==============================================================================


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
    """Create a seamless Onagawa, Miyagi coastal terrain: flat campus terrace -> natural shoreline -> Pacific Bay & Tohoku hills."""
    bm_sea = bmesh.new()
    mesh_utils.add_box(bm_sea, -680.0, -680.0, -10.5, 1150.0, 980.0, -8.5, SM["ocean_pacific"])
    mesh_utils.finalize_bmesh_object("Site_Onagawa_Bay_Ocean", bm_sea, col, mats, uv_scale=0.05)

    # Single continuous terrain mesh: strictly flat Z=0 across entire campus, organically sloping into bay & hills outside
    bm_terr = bmesh.new()
    world_w = config.GRID_W * config.CELL_M  # 315m
    world_h = config.GRID_H * config.CELL_M  # 187.5m

    xs = sorted(set(
        list(np.linspace(-560.0, -25.0, 26))
        + list(np.linspace(-25.0, world_w + 20.0, 24))
        + list(np.linspace(world_w + 20.0, 860.0, 34))
    ))
    ys = sorted(set(
        list(np.linspace(-420.0, -18.0, 20))
        + list(np.linspace(-18.0, world_h + 24.0, 18))
        + list(np.linspace(world_h + 24.0, 780.0, 32))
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
            if avg_z > 6.5:
                f.material_index = SM["mountain_forest"]
            elif avg_z < -3.5:
                f.material_index = SM["concrete_plinth"]
            else:
                f.material_index = SM["site_grass"]
            face_heights.append(avg_z)

    terr_obj = mesh_utils.finalize_bmesh_object("Site_Onagawa_Coastal_Terrain", bm_terr, col, mats, uv_scale=0.04)
    if terr_obj is not None:
        terr_obj.data.polygons.foreach_set("use_smooth", [True] * len(face_heights))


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

    # North-West Sports Equipment Shed (体育器具库)
    sh_x0, sh_x1 = x0 + 1.5, x0 + 7.5
    sh_y0, sh_y1 = y1 - 8.2, y1 - 2.0
    mesh_utils.add_box(bm, sh_x0, sh_y0, 0.02, sh_x1, sh_y1, 0.20, SM["concrete_plinth"])
    mesh_utils.add_box(bm, sh_x0, sh_y0, 0.20, sh_x1, sh_y1, 2.95, SM["ext_wall_cream"])
    mesh_utils.add_box(bm, sh_x0 + 1.6, sh_y0 - 0.05, 0.20, sh_x1 - 1.6, sh_y0 + 0.06, 2.35, SM["door_wood"])
    mesh_utils.add_gable_roof_along(
        bm, sh_x0, sh_y0, sh_x1, sh_y1, 2.95, 4.10, "X",
        SM["roof_tile_terracotta"], SM["ext_wall_cream"], SM["frame_dark_alu"], overhang=0.45,
    )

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

    # 4 Corner Stadium Floodlight Towers (glow at night!)
    for lx in (x0 + 2.2, x1 - 2.2):
        for ly in (y0 + 2.2, y1 - 2.2):
            mesh_utils.add_cylinder_z(bm, lx, ly, 0.02, 11.5, 0.18, 8, SM["metal_steel_light"])
            mesh_utils.add_box(bm, lx - 0.9, ly - 0.3, 11.2, lx + 0.9, ly + 0.3, 12.1, SM["frame_dark_alu"])
            mesh_utils.add_box(bm, lx - 0.75, ly - 0.34, 11.35, lx + 0.75, ly + 0.34, 11.95, SM["lamp_milk_glass"])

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


def _create_sakura_tree_mesh(
    name: str,
    blossom_mat: bpy.types.Material,
    bark_mat: bpy.types.Material,
    seed: int,
) -> bpy.types.Mesh:
    """Build an organic Japanese Somei-Yoshino Sakura tree (染井吉野桜) with gnarled dark trunk, wide spreading boughs & pale-pink blossom clouds."""
    rng = random.Random(seed)
    bm = bmesh.new()

    # Gnarled, gently leaning dark-bark trunk with subtle root flare
    pts = [Vector((0.0, 0.0, 0.0))]
    cur = Vector((0.0, 0.0, 0.0))
    trunk_h = rng.uniform(3.15, 3.45)
    lean_x = rng.uniform(-0.22, 0.22)
    lean_y = rng.uniform(-0.22, 0.22)
    for s in range(4):
        cur = cur + Vector((
            lean_x * 0.45 + rng.uniform(-0.16, 0.16),
            lean_y * 0.45 + rng.uniform(-0.16, 0.16),
            trunk_h / 4.0,
        ))
        pts.append(cur.copy())
    radii = [0.30, 0.24, 0.19, 0.14, 0.085]
    for s in range(4):
        _add_tapered_limb(bm, pts[s], pts[s + 1], radii[s], radii[s + 1], 7, 0)

    # Graceful wide umbrella-like spreading boughs + forked sub-branches
    branch_tips: list[tuple[Vector, float]] = [(pts[-1] + Vector((0.0, 0.0, 0.55)), 1.48)]
    n_branches = 7
    for bi in range(n_branches):
        ang = (2.0 * math.pi * bi / n_branches) + rng.uniform(-0.25, 0.25)
        base_pt = pts[2] if bi % 2 == 0 else pts[3]
        reach = rng.uniform(1.95, 2.85)
        mid_lift = rng.uniform(0.75, 1.30)
        end_lift = rng.uniform(0.95, 1.75)
        mid_pt = base_pt + Vector((math.cos(ang) * reach * 0.55, math.sin(ang) * reach * 0.55, mid_lift))
        tip = base_pt + Vector((math.cos(ang) * reach, math.sin(ang) * reach, end_lift))
        _add_tapered_limb(bm, base_pt, mid_pt, 0.11, 0.068, 5, 0)
        _add_tapered_limb(bm, mid_pt, tip, 0.068, 0.032, 5, 0)
        branch_tips.append((tip, rng.uniform(1.05, 1.48)))

        ang2 = ang + rng.uniform(-0.62, 0.62)
        tip2 = mid_pt + Vector((math.cos(ang2) * reach * 0.58, math.sin(ang2) * reach * 0.58, rng.uniform(0.55, 1.10)))
        _add_tapered_limb(bm, mid_pt, tip2, 0.062, 0.026, 4, 0)
        branch_tips.append((tip2, rng.uniform(0.85, 1.25)))

    # Billowing pale-pink layered blossom clouds (poly budget ~2.5k tris, matching pine/zelkova for automatic LOD1!)
    for tip, rad in branch_tips:
        for _ in range(2):
            off = Vector((rng.uniform(-0.52, 0.52), rng.uniform(-0.52, 0.52), rng.uniform(-0.15, 0.34)))
            ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rad * rng.uniform(0.72, 1.02))
            c = tip + off
            z_squash = 0.56
            for v in ret["verts"]:
                jitter = 1.0 + rng.uniform(-0.24, 0.24)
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
    mesh.materials.append(blossom_mat)
    return mesh


def _create_bicycle_mesh(mat_lib: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """Build Asset_SchoolBicycle (~190 tris, 3 mats: vending_blue frame, road_asphalt tires, leather_brown saddle & basket)."""
    bm = bmesh.new()
    # 0 = frame (vending_blue), 1 = tires/grips (road_asphalt), 2 = saddle & front basket (leather_brown)
    _add_wheel_x(bm, 0.0, -0.52, 0.32, 0.32, 0.028, 10, 1)  # Rear wheel
    _add_wheel_x(bm, 0.0, 0.54, 0.32, 0.32, 0.028, 10, 1)   # Front wheel

    # Step-through Japanese mamachari tubular frame
    bb = Vector((0.0, -0.04, 0.30))
    rear_ax = Vector((0.0, -0.52, 0.32))
    front_ax = Vector((0.0, 0.54, 0.32))
    seat_top = Vector((0.0, -0.18, 0.78))
    head_bot = Vector((0.0, 0.36, 0.64))
    head_top = Vector((0.0, 0.33, 0.88))
    stem_top = Vector((0.0, 0.31, 0.98))

    _add_tapered_limb(bm, bb, seat_top, 0.020, 0.018, 5, 0)       # Seat tube
    _add_tapered_limb(bm, bb, head_bot, 0.020, 0.020, 5, 0)       # Step-through downtube
    _add_tapered_limb(bm, head_bot, head_top, 0.022, 0.022, 5, 0) # Head tube
    _add_tapered_limb(bm, head_bot, front_ax, 0.018, 0.014, 5, 0) # Front fork
    _add_tapered_limb(bm, rear_ax, bb, 0.015, 0.015, 4, 0)        # Chainstay
    _add_tapered_limb(bm, rear_ax, seat_top, 0.014, 0.014, 4, 0)  # Seatstay
    _add_tapered_limb(bm, head_top, stem_top, 0.016, 0.015, 5, 0) # Handlebar stem

    # Swept upright handlebars & grips
    _add_tapered_limb(bm, Vector((-0.25, 0.25, 0.99)), Vector((0.0, 0.31, 0.98)), 0.014, 0.015, 5, 1)
    _add_tapered_limb(bm, Vector((0.25, 0.25, 0.99)), Vector((0.0, 0.31, 0.98)), 0.014, 0.015, 5, 1)

    # Rear cargo rack
    mesh_utils.add_box(bm, -0.09, -0.70, 0.66, 0.09, -0.30, 0.69, 0)
    # Chestnut leather saddle
    mesh_utils.add_box(bm, -0.09, -0.30, 0.79, 0.09, -0.06, 0.85, 2)
    # Front wire basket (brown woven/lacquered basket)
    mesh_utils.add_box(bm, -0.15, 0.38, 0.70, 0.15, 0.62, 0.92, 2)
    # Kickstand
    _add_tapered_limb(bm, Vector((-0.02, -0.08, 0.28)), Vector((-0.16, -0.14, 0.0)), 0.010, 0.008, 4, 1)

    return _finalize_asset_mesh(
        "Asset_SchoolBicycle",
        bm,
        [mat_lib["vending_blue"], mat_lib["road_asphalt"], mat_lib["leather_brown"]],
        smooth_mat_indices=(0, 1),
    )


def _create_motorcycle_mesh(
    name: str,
    body_mat: bpy.types.Material,
    mat_lib: dict[str, bpy.types.Material],
    sporty: bool,
) -> bpy.types.Mesh:
    """Build sporty (S1000RR) or retro motorcycle (~240 tris, 3 mats: body, road_asphalt, stainless_steel)."""
    bm = bmesh.new()
    # 0 = body/tank/fairing, 1 = tires/seat/frame (road_asphalt), 2 = chrome/exhaust/forks (stainless_steel)
    _add_wheel_x(bm, 0.0, -0.68, 0.31, 0.31, 0.085, 12, 1)  # Chunky rear tire
    _add_wheel_x(bm, 0.0, 0.72, 0.30, 0.30, 0.065, 12, 1)   # Front tire

    # Engine block & lower frame cradle
    mesh_utils.add_box(bm, -0.16, -0.22, 0.24, 0.16, 0.26, 0.62, 1)
    mesh_utils.add_box(bm, -0.18, -0.14, 0.32, 0.18, 0.18, 0.56, 2)

    # Twin telescopic front forks
    for sx in (-0.11, 0.11):
        _add_tapered_limb(bm, Vector((sx, 0.72, 0.30)), Vector((sx, 0.44, 0.92)), 0.026, 0.028, 6, 2)
    # Rear swingarm
    for sx in (-0.12, 0.12):
        _add_tapered_limb(bm, Vector((sx, -0.68, 0.31)), Vector((sx, -0.18, 0.38)), 0.024, 0.028, 5, 2)

    if sporty:
        # 神奈川彩云's white BMW S1000RR sportbike silhouette
        # Sculpted aerodynamic side fairings & nose cowl
        _add_rotated_box(bm, Vector((0.0, 0.34, 0.68)), (0.42, 0.72, 0.42), 0.18, 0.0, 0.0, 0)
        _add_rotated_box(bm, Vector((0.0, 0.64, 0.84)), (0.36, 0.40, 0.26), 0.32, 0.0, 0.0, 0)
        # Tinted sport windscreen
        _add_rotated_box(bm, Vector((0.0, 0.54, 1.03)), (0.28, 0.28, 0.05), 0.68, 0.0, 0.0, 1)
        # Sculpted fuel tank & aggressive upswept tail cowl
        mesh_utils.add_box(bm, -0.18, -0.08, 0.66, 0.18, 0.38, 0.92, 0)
        mesh_utils.add_box(bm, -0.14, -0.46, 0.70, 0.14, -0.06, 0.80, 1)  # Sport saddle
        _add_rotated_box(bm, Vector((0.0, -0.66, 0.88)), (0.24, 0.52, 0.18), -0.26, 0.0, 0.0, 0)
        # Low clip-on handlebars & upswept stainless titanium exhaust
        _add_tapered_limb(bm, Vector((-0.34, 0.36, 0.86)), Vector((0.34, 0.36, 0.86)), 0.018, 0.018, 6, 1)
        _add_tapered_limb(bm, Vector((0.20, -0.08, 0.28)), Vector((0.22, -0.74, 0.54)), 0.042, 0.055, 7, 2, cap_ends=True)
    else:
        # 葉山一色's retro classic red motorcycle silhouette
        # Rounded teardrop fuel tank & side covers
        mesh_utils.add_box(bm, -0.17, -0.04, 0.68, 0.17, 0.42, 0.93, 0)
        mesh_utils.add_box(bm, -0.15, -0.58, 0.64, 0.15, -0.02, 0.77, 1)  # Long flat retro bench seat
        # Front & rear curved fenders
        mesh_utils.add_box(bm, -0.08, 0.52, 0.58, 0.08, 0.88, 0.64, 0)
        mesh_utils.add_box(bm, -0.10, -0.92, 0.58, 0.10, -0.54, 0.66, 0)
        # Classic round chrome-rimmed headlamp + upright swept handlebars
        _add_tapered_limb(bm, Vector((0.0, 0.52, 0.84)), Vector((0.0, 0.68, 0.84)), 0.095, 0.095, 8, 2, cap_ends=True)
        _add_tapered_limb(bm, Vector((-0.38, 0.34, 0.99)), Vector((0.0, 0.44, 0.94)), 0.018, 0.018, 6, 2)
        _add_tapered_limb(bm, Vector((0.38, 0.34, 0.99)), Vector((0.0, 0.44, 0.94)), 0.018, 0.018, 6, 2)
        # Twin low chrome peashooter exhausts
        for sx in (-0.20, 0.20):
            _add_tapered_limb(bm, Vector((sx, -0.05, 0.26)), Vector((sx, -0.82, 0.30)), 0.036, 0.048, 7, 2, cap_ends=True)

    # Side kickstand
    _add_tapered_limb(bm, Vector((-0.14, -0.12, 0.26)), Vector((-0.30, -0.16, 0.0)), 0.014, 0.012, 4, 2)

    return _finalize_asset_mesh(
        name,
        bm,
        [body_mat, mat_lib["road_asphalt"], mat_lib["stainless_steel"]],
        smooth_mat_indices=(0, 1, 2),
    )


def _create_basketball_hoop_mesh(mat_lib: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """Build Asset_BasketballHoop facing +X (3 mats: metal_steel_light, marking_white, vending_red)."""
    bm = bmesh.new()
    # 0 = steel stanchion, 1 = backboard & net (marking_white), 2 = rim & shooter square (vending_red)
    mesh_utils.add_box(bm, -0.55, -0.45, 0.0, 0.22, 0.45, 0.28, 0)       # Base plinth
    mesh_utils.add_box(bm, -0.32, -0.09, 0.28, -0.14, 0.09, 3.38, 0)     # Main stanchion post
    _add_tapered_limb(bm, Vector((-0.22, 0.0, 3.22)), Vector((0.76, 0.0, 3.34)), 0.075, 0.065, 6, 0)  # Boom arm
    _add_tapered_limb(bm, Vector((-0.22, 0.0, 2.55)), Vector((0.68, 0.0, 3.24)), 0.040, 0.038, 6, 0)  # Support brace

    # Official 1.80m x 1.05m backboard (x=0.76..0.82, z=2.90..3.95)
    mesh_utils.add_box(bm, 0.76, -0.90, 2.90, 0.82, 0.90, 3.95, 1)
    # Red target rectangle on backboard face
    mesh_utils.add_box(bm, 0.82, -0.29, 3.05, 0.835, 0.29, 3.10, 2)
    mesh_utils.add_box(bm, 0.82, -0.29, 3.45, 0.835, 0.29, 3.50, 2)
    mesh_utils.add_box(bm, 0.82, -0.29, 3.05, 0.835, -0.24, 3.50, 2)
    mesh_utils.add_box(bm, 0.82, 0.24, 3.05, 0.835, 0.29, 3.50, 2)

    # Orange-red rim ring (10-sided torus approximation) & white tapered net cone
    rim_cx, rim_z, rim_r = 1.12, 3.05, 0.23
    mesh_utils.add_box(bm, 0.82, -0.06, 3.01, 0.91, 0.06, 3.09, 2)  # Rim bracket
    segs = 10
    for i in range(segs):
        a0 = 2.0 * math.pi * i / segs
        a1 = 2.0 * math.pi * (i + 1) / segs
        p0 = Vector((rim_cx + rim_r * math.cos(a0), rim_r * math.sin(a0), rim_z))
        p1 = Vector((rim_cx + rim_r * math.cos(a1), rim_r * math.sin(a1), rim_z))
        _add_tapered_limb(bm, p0, p1, 0.016, 0.016, 4, 2)
    # Open tapered white net skirt
    _add_tapered_limb(bm, Vector((rim_cx, 0.0, rim_z - 0.42)), Vector((rim_cx, 0.0, rim_z - 0.02)), 0.13, 0.21, 8, 1)

    return _finalize_asset_mesh(
        "Asset_BasketballHoop",
        bm,
        [mat_lib["metal_steel_light"], mat_lib["marking_white"], mat_lib["vending_red"]],
        smooth_mat_indices=(0, 2),
    )


def _create_pingpong_table_mesh(mat_lib: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """Build Asset_PingPongTable (1.525m x 2.74m, 3 mats: concrete_plinth, green_felt, marking_white)."""
    bm = bmesh.new()
    # 0 = concrete legs/pedestal, 1 = green_felt tabletop, 2 = white lines & net
    mesh_utils.add_box(bm, -0.58, -0.96, 0.0, 0.58, -0.82, 0.70, 0)   # South concrete leg slab
    mesh_utils.add_box(bm, -0.58, 0.82, 0.0, 0.58, 0.96, 0.70, 0)     # North concrete leg slab
    mesh_utils.add_box(bm, -0.08, -0.82, 0.16, 0.08, 0.82, 0.68, 0)   # Central longitudinal concrete beam

    # Playing deck (1.525m x 2.74m)
    hx, hy = 0.7625, 1.37
    mesh_utils.add_box(bm, -hx, -hy, 0.70, hx, hy, 0.76, 1)
    # Crisp white boundary & center lines
    lw = 0.028
    mesh_utils.add_box(bm, -hx, -hy, 0.76, hx, -hy + lw, 0.766, 2)
    mesh_utils.add_box(bm, -hx, hy - lw, 0.76, hx, hy, 0.766, 2)
    mesh_utils.add_box(bm, -hx, -hy, 0.76, -hx + lw, hy, 0.766, 2)
    mesh_utils.add_box(bm, hx - lw, -hy, 0.76, hx, hy, 0.766, 2)
    mesh_utils.add_box(bm, -0.012, -hy, 0.76, 0.012, hy, 0.766, 2)
    # Central net posts & white net panel
    mesh_utils.add_box(bm, -hx - 0.08, -0.018, 0.74, -hx + 0.02, 0.018, 0.92, 0)
    mesh_utils.add_box(bm, hx - 0.02, -0.018, 0.74, hx + 0.08, 0.018, 0.92, 0)
    mesh_utils.add_box(bm, -hx - 0.06, -0.008, 0.77, hx + 0.06, 0.008, 0.91, 2)

    return _finalize_asset_mesh(
        "Asset_PingPongTable",
        bm,
        [mat_lib["concrete_plinth"], mat_lib["green_felt"], mat_lib["marking_white"]],
    )


def _create_cat_mesh(
    name: str,
    coat_mat: bpy.types.Material,
    mat_lib: dict[str, bpy.types.Material],
) -> bpy.types.Mesh:
    """Build a cute low-poly seated campus stray cat (~90 tris, 2 mats: coat + dark accent)."""
    bm = bmesh.new()
    # 0 = coat (ext_brick_warm for 錆 / leather_brown for レイちゃん), 1 = collar/eyes/nose (frame_dark_alu)
    # Seated body ellipsoid (facing +Y)
    ret_b = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.14)
    for v in ret_b["verts"]:
        v.co.x *= 0.85
        v.co.y *= 1.15
        v.co.z = 0.14 + v.co.z * 1.18
        for f in v.link_faces:
            f.material_index = 0

    # Cute rounded head
    ret_h = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.095)
    for v in ret_h["verts"]:
        v.co.y += 0.10
        v.co.z += 0.34
        for f in v.link_faces:
            f.material_index = 0

    # Twin pointed triangular ears
    for sx in (-0.055, 0.055):
        e0 = bm.verts.new((sx - 0.028, 0.08, 0.40))
        e1 = bm.verts.new((sx + 0.028, 0.08, 0.40))
        e2 = bm.verts.new((sx, 0.13, 0.40))
        et = bm.verts.new((sx * 1.18, 0.10, 0.49))
        for tri in ((e0, e1, et), (e1, e2, et), (e2, e0, et)):
            f = bm.faces.new(tri)
            f.material_index = 0

    # Tucked front paws
    for sx in (-0.048, 0.048):
        mesh_utils.add_box(bm, sx - 0.026, 0.08, 0.0, sx + 0.026, 0.19, 0.06, 0)

    # Curled tail wrapping neatly around right haunch
    tail_pts = [
        Vector((0.0, -0.14, 0.05)),
        Vector((0.11, -0.13, 0.04)),
        Vector((0.16, -0.02, 0.045)),
        Vector((0.13, 0.09, 0.055)),
    ]
    for i in range(len(tail_pts) - 1):
        _add_tapered_limb(bm, tail_pts[i], tail_pts[i + 1], 0.026 - i * 0.004, 0.022 - i * 0.004, 5, 0, cap_ends=(i == len(tail_pts) - 2))

    # Subtle collar ring + tiny nose dot
    mesh_utils.add_cylinder_z(bm, 0.0, 0.07, 0.255, 0.278, 0.072, 8, 1)
    mesh_utils.add_box(bm, -0.012, 0.185, 0.325, 0.012, 0.205, 0.345, 1)

    return _finalize_asset_mesh(name, bm, [coat_mat, mat_lib["frame_dark_alu"]], smooth_mat_indices=(0,))


def _create_garden_bed_mesh(mat_lib: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """Build Asset_GardenBed (3.2m x 1.6m raised cedar veggie/flower bed with soil, greens & tomato trellises)."""
    bm = bmesh.new()
    # 0 = door_wood (cedar planks & trellises), 1 = terracotta_pot (soil), 2 = plant_leaf (greens)
    hx, hy, h = 1.60, 0.80, 0.42
    t = 0.07
    # Cedar raised planter walls + corner posts
    mesh_utils.add_box(bm, -hx, -hy, 0.0, hx, -hy + t, h, 0)
    mesh_utils.add_box(bm, -hx, hy - t, 0.0, hx, hy, h, 0)
    mesh_utils.add_box(bm, -hx, -hy + t, 0.0, -hx + t, hy - t, h, 0)
    mesh_utils.add_box(bm, hx - t, -hy + t, 0.0, hx, hy - t, h, 0)
    for px in (-hx + 0.04, 0.0, hx - 0.04):
        for py in (-hy + 0.04, hy - 0.04):
            mesh_utils.add_box(bm, px - 0.05, py - 0.05, 0.0, px + 0.05, py + 0.05, h + 0.04, 0)

    # Rich garden soil bed
    mesh_utils.add_box(bm, -hx + t, -hy + t, 0.05, hx - t, hy - t, h - 0.04, 1)

    # 2 lush rows of leafy vegetables / herbs
    rng = random.Random(9012)
    for row_y in (-0.34, 0.34):
        for cx in (-1.15, -0.68, -0.22, 0.24, 0.70, 1.15):
            rad = rng.uniform(0.16, 0.22)
            ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=rad)
            for v in ret["verts"]:
                v.co.x = cx + v.co.x * 1.1
                v.co.y = row_y + v.co.y * 1.0
                v.co.z = h + 0.05 + v.co.z * 0.72
                for f in v.link_faces:
                    f.material_index = 2

    # Tiny wooden A-frame tomato trellises along the back row (+Y)
    for tx in (-0.95, 0.0, 0.95):
        _add_tapered_limb(bm, Vector((tx, 0.14, h - 0.05)), Vector((tx, 0.36, 1.26)), 0.018, 0.014, 4, 0)
        _add_tapered_limb(bm, Vector((tx, 0.56, h - 0.05)), Vector((tx, 0.36, 1.26)), 0.018, 0.014, 4, 0)
    _add_tapered_limb(bm, Vector((-1.10, 0.36, 1.24)), Vector((1.10, 0.36, 1.24)), 0.016, 0.016, 4, 0)
    _add_tapered_limb(bm, Vector((-1.05, 0.25, 0.84)), Vector((1.05, 0.25, 0.84)), 0.014, 0.014, 4, 0)

    return _finalize_asset_mesh(
        "Asset_GardenBed",
        bm,
        [mat_lib["door_wood"], mat_lib["terracotta_pot"], mat_lib["plant_leaf"]],
    )


def _create_lamppost_mesh(mat_lib: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """Build Asset_CampusLampPost (~130 tris, 3 mats: frame_dark_alu, lamp_milk_glass, brass_gold)."""
    bm = bmesh.new()
    # 0 = dark cast iron (frame_dark_alu), 1 = glowing milk-glass lantern, 2 = brass_gold accents
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.0, 0.18, 0.21, 6, 0)      # Plinth foot
    _add_tapered_limb(bm, Vector((0.0, 0.0, 0.18)), Vector((0.0, 0.0, 0.72)), 0.15, 0.075, 6, 0)  # Fluted base
    _add_tapered_limb(bm, Vector((0.0, 0.0, 0.72)), Vector((0.0, 0.0, 3.08)), 0.058, 0.038, 6, 0) # Slender shaft
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 3.06, 3.16, 0.095, 6, 2)     # Brass collar ring
    # Hexagonal glowing Taisho milk-glass lantern
    _add_tapered_limb(bm, Vector((0.0, 0.0, 3.16)), Vector((0.0, 0.0, 3.62)), 0.125, 0.185, 6, 1, cap_ends=True)
    # Stepped pagoda lantern cap + brass finial
    _add_tapered_limb(bm, Vector((0.0, 0.0, 3.60)), Vector((0.0, 0.0, 3.86)), 0.24, 0.04, 6, 0, cap_ends=True)
    _add_tapered_limb(bm, Vector((0.0, 0.0, 3.86)), Vector((0.0, 0.0, 4.02)), 0.032, 0.008, 5, 2, cap_ends=True)

    return _finalize_asset_mesh(
        "Asset_CampusLampPost",
        bm,
        [mat_lib["frame_dark_alu"], mat_lib["lamp_milk_glass"], mat_lib["brass_gold"]],
        smooth_mat_indices=(1,),
    )


def _create_outdoor_bench_mesh(mat_lib: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """Build Asset_OutdoorBench facing -Y (1.60m x 0.58m x 0.82m, 2 mats: door_wood, frame_dark_alu)."""
    bm = bmesh.new()
    # 0 = door_wood slats, 1 = frame_dark_alu cast-iron frame
    for sx in (-0.68, 0.68):
        mesh_utils.add_box(bm, sx - 0.03, -0.26, 0.0, sx + 0.03, -0.20, 0.58, 1)  # Front leg + armrest support
        mesh_utils.add_box(bm, sx - 0.03, 0.18, 0.0, sx + 0.03, 0.24, 0.82, 1)    # Rear leg + backrest post
        mesh_utils.add_box(bm, sx - 0.03, -0.26, 0.39, sx + 0.03, 0.24, 0.43, 1)  # Seat bracket
        mesh_utils.add_box(bm, sx - 0.03, -0.26, 0.56, sx + 0.03, 0.22, 0.60, 1)  # Armrest bar
    mesh_utils.add_box(bm, -0.68, -0.02, 0.18, 0.68, 0.03, 0.22, 1)               # Lower tie stretcher

    # 3 wooden seat slats
    for sy in (-0.19, -0.04, 0.11):
        mesh_utils.add_box(bm, -0.80, sy - 0.055, 0.43, 0.80, sy + 0.055, 0.47, 0)
    # 2 wooden backrest slats
    for sz in (0.62, 0.76):
        mesh_utils.add_box(bm, -0.80, 0.16, sz - 0.055, 0.80, 0.21, sz + 0.055, 0)

    return _finalize_asset_mesh(
        "Asset_OutdoorBench",
        bm,
        [mat_lib["door_wood"], mat_lib["frame_dark_alu"]],
    )


def _create_trashbin_mesh(mat_lib: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """Build Asset_TrashBin facing -Y (Japanese twin-compartment sorting bin, 3 mats)."""
    bm = bmesh.new()
    # 0 = stainless_steel body, 1 = vending_blue recycling trim, 2 = frame_dark_alu hood/slots
    mesh_utils.add_box(bm, -0.39, -0.21, 0.0, 0.39, 0.21, 0.72, 0)        # Main steel bin cabinet
    mesh_utils.add_box(bm, -0.38, -0.22, 0.52, -0.02, -0.20, 0.66, 1)     # Left recycling accent badge
    mesh_utils.add_box(bm, 0.02, -0.22, 0.52, 0.38, -0.20, 0.66, 2)       # Right burnable accent badge
    # Top rain hood + twin recessed chute ports
    mesh_utils.add_box(bm, -0.40, -0.22, 0.72, 0.40, 0.22, 0.88, 2)
    mesh_utils.add_box(bm, -0.32, -0.23, 0.74, -0.06, -0.18, 0.84, 0)
    mesh_utils.add_box(bm, 0.06, -0.23, 0.74, 0.32, -0.18, 0.84, 0)

    return _finalize_asset_mesh(
        "Asset_TrashBin",
        bm,
        [mat_lib["stainless_steel"], mat_lib["vending_blue"], mat_lib["frame_dark_alu"]],
    )


def _create_vending_machine_mesh(mat_lib: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """Build Asset_VendingMachine facing -Y (1.16m x 0.72m x 1.86m, 3 mats: vending_red, screen_glow, frame_dark_alu)."""
    bm = bmesh.new()
    # 0 = vending_red enamel cabinet, 1 = screen_glow backlit showcase, 2 = frame_dark_alu trim & chute
    mesh_utils.add_box(bm, -0.56, -0.34, 0.0, 0.56, 0.34, 0.07, 2)        # Base plinth
    mesh_utils.add_box(bm, -0.58, -0.36, 0.07, 0.58, 0.36, 1.86, 0)       # Red cabinet shell
    # Backlit beverage showcase panel
    mesh_utils.add_box(bm, -0.48, -0.38, 0.94, 0.48, -0.35, 1.72, 1)
    # 3 shelf dividers + selection button strip
    for sz in (1.18, 1.44, 1.68):
        mesh_utils.add_box(bm, -0.48, -0.39, sz - 0.015, 0.48, -0.36, sz + 0.015, 2)
    # Recessed pickup slot + coin/bill acceptor bezel
    mesh_utils.add_box(bm, -0.44, -0.38, 0.24, 0.24, -0.35, 0.54, 2)
    mesh_utils.add_box(bm, 0.30, -0.38, 0.62, 0.48, -0.35, 0.88, 2)

    return _finalize_asset_mesh(
        "Asset_VendingMachine",
        bm,
        [mat_lib["vending_red"], mat_lib["screen_glow"], mat_lib["frame_dark_alu"]],
    )


# ==============================================================================
# Tier 3 Outdoor Facilities, Landmarks & Easter Eggs
# ==============================================================================


def _build_east_sports_courts(
    mats: list,
    mat_lib: dict[str, bpy.types.Material],
    col: bpy.types.Collection,
    prop_col: bpy.types.Collection,
) -> None:
    """Build East outdoor Basketball Court, Tennis/Volleyball Court & 3 Concrete Ping-Pong Tables (PDF p.24)."""
    bm = bmesh.new()

    # 1) Outdoor Basketball Court: x=[271..299], y=[47..65] (28m x 18m; sunk base z=-0.04 & stepped layers to prevent Z-fighting)
    bx0, by0, bx1, by1 = 271.0, 47.0, 299.0, 65.0
    bcx, bcy = 0.5 * (bx0 + bx1), 0.5 * (by0 + by1)
    mesh_utils.add_box(bm, bx0 - 0.8, by0 - 0.8, -0.04, bx1 + 0.8, by1 + 0.8, 0.040, SM["concrete_plinth"])
    mesh_utils.add_box(bm, bx0, by0, 0.036, bx1, by1, 0.062, SM["court_blue"])

    lw = 0.09
    z0, z1 = 0.060, 0.074
    # Outer boundary & half-court center line
    mesh_utils.add_box(bm, bx0, by0, z0, bx1, by0 + lw, z1, SM["marking_white"])
    mesh_utils.add_box(bm, bx0, by1 - lw, z0, bx1, by1, z1, SM["marking_white"])
    mesh_utils.add_box(bm, bx0, by0, z0, bx0 + lw, by1, z1, SM["marking_white"])
    mesh_utils.add_box(bm, bx1 - lw, by0, z0, bx1, by1, z1, SM["marking_white"])
    mesh_utils.add_box(bm, bcx - lw * 0.5, by0, z0, bcx + lw * 0.5, by1, z1, SM["marking_white"])
    _add_arc_band(bm, bcx, bcy, 1.75, 1.84, 0.0, 2.0 * math.pi, z1, SM["marking_white"], segs=24)

    # Left/Right paint key boxes, free-throw circles & 3-point arcs
    for end_x, sgn in ((bx0, 1.0), (bx1, -1.0)):
        kx_far = end_x + sgn * 5.8
        kx0, kx1 = min(end_x, kx_far), max(end_x, kx_far)
        mesh_utils.add_box(bm, kx0, bcy - 2.45, z0, kx1, bcy - 2.45 + lw, z1, SM["marking_white"])
        mesh_utils.add_box(bm, kx0, bcy + 2.45 - lw, z0, kx1, bcy + 2.45, z1, SM["marking_white"])
        mesh_utils.add_box(bm, kx_far - lw * 0.5, bcy - 2.45, z0, kx_far + lw * 0.5, bcy + 2.45, z1, SM["marking_white"])
        _add_arc_band(bm, kx_far, bcy, 1.75, 1.84, 0.0, 2.0 * math.pi, z1, SM["marking_white"], segs=20)
        hoop_x = end_x + sgn * 1.575
        if sgn > 0:
            _add_arc_band(bm, hoop_x, bcy, 6.68, 6.77, -0.44 * math.pi, 0.44 * math.pi, z1, SM["marking_white"], segs=20)
        else:
            _add_arc_band(bm, hoop_x, bcy, 6.68, 6.77, 0.56 * math.pi, 1.44 * math.pi, z1, SM["marking_white"], segs=20)

    # 2) Outdoor Tennis / Volleyball Court: x=[271..299], y=[21..39] (28m x 18m; sunk base z=-0.04 & clean stepped layers)
    tx0, ty0, tx1, ty1 = 271.0, 21.0, 299.0, 39.0
    tcx, tcy = 0.5 * (tx0 + tx1), 0.5 * (ty0 + ty1)
    mesh_utils.add_box(bm, tx0 - 0.8, ty0 - 0.8, -0.04, tx1 + 0.8, ty1 + 0.8, 0.040, SM["concrete_plinth"])
    mesh_utils.add_box(bm, tx0, ty0, 0.036, tx1, ty1, 0.058, SM["court_blue"])
    # Official 23.77m x 10.97m inner green court deck
    ix0, ix1 = tcx - 11.885, tcx + 11.885
    iy0, iy1 = tcy - 5.485, tcy + 5.485
    mesh_utils.add_box(bm, ix0, iy0, 0.054, ix1, iy1, 0.072, SM["green_felt"])

    tz0, tz1 = 0.070, 0.084
    # Doubles outer sidelines & baselines
    mesh_utils.add_box(bm, ix0, iy0, tz0, ix1, iy0 + lw, tz1, SM["marking_white"])
    mesh_utils.add_box(bm, ix0, iy1 - lw, tz0, ix1, iy1, tz1, SM["marking_white"])
    mesh_utils.add_box(bm, ix0, iy0, tz0, ix0 + lw, iy1, tz1, SM["marking_white"])
    mesh_utils.add_box(bm, ix1 - lw, iy0, tz0, ix1, iy1, tz1, SM["marking_white"])
    # Singles sidelines (inset 1.37m)
    sy0, sy1 = iy0 + 1.37, iy1 - 1.37
    mesh_utils.add_box(bm, ix0, sy0, tz0, ix1, sy0 + lw, tz1, SM["marking_white"])
    mesh_utils.add_box(bm, ix0, sy1 - lw, tz0, ix1, sy1, tz1, SM["marking_white"])
    # Service lines (6.40m from center net) & center service line
    mesh_utils.add_box(bm, tcx - 6.40, sy0, tz0, tcx - 6.40 + lw, sy1, tz1, SM["marking_white"])
    mesh_utils.add_box(bm, tcx + 6.40 - lw, sy0, tz0, tcx + 6.40, sy1, tz1, SM["marking_white"])
    mesh_utils.add_box(bm, tcx - 6.40, tcy - lw * 0.5, tz0, tcx + 6.40, tcy + lw * 0.5, tz1, SM["marking_white"])

    # Tennis net posts & crisp white net mesh
    for ny in (iy0 - 0.55, iy1 + 0.55):
        mesh_utils.add_cylinder_z(bm, tcx, ny, 0.048, 1.12, 0.055, 8, SM["frame_dark_alu"])
    mesh_utils.add_box(bm, tcx - 0.025, iy0 - 0.52, 1.00, tcx + 0.025, iy1 + 0.52, 1.07, SM["marking_white"])  # Top headband
    for nz in (0.20, 0.42, 0.64, 0.84):
        mesh_utils.add_box(bm, tcx - 0.012, iy0 - 0.50, nz, tcx + 0.012, iy1 + 0.50, nz + 0.02, SM["marking_white"])
    for ny in np.arange(iy0 - 0.4, iy1 + 0.45, 0.65):
        mesh_utils.add_box(bm, tcx - 0.012, float(ny) - 0.012, 0.12, tcx + 0.012, float(ny) + 0.012, 1.02, SM["marking_white"])

    # 3) Concrete Ping-Pong Promenade Pad: x=[263.5..267.5], y=[29.5..48.5] (sunk base z=-0.04)
    mesh_utils.add_box(bm, 263.5, 29.5, -0.04, 267.5, 48.5, 0.045, SM["concrete_plinth"])

    mesh_utils.finalize_bmesh_object("Site_East_Sports_Courts", bm, col, mats)

    # Instanced Basketball Hoops (2 copies -> GPU-instanced!)
    hoop_mesh = _create_basketball_hoop_mesh(mat_lib)
    _place_instance("Site_BballHoop_West", hoop_mesh, prop_col, (270.6, 56.0, 0.035), rot_z=0.0)
    _place_instance("Site_BballHoop_East", hoop_mesh, prop_col, (299.4, 56.0, 0.035), rot_z=math.pi)

    # Instanced Concrete Ping-Pong Tables (3 copies -> GPU-instanced!)
    pp_mesh = _create_pingpong_table_mesh(mat_lib)
    for idx, py in enumerate((32.0, 39.0, 46.0), 1):
        _place_instance(f"Site_PingPong_{idx:02d}", pp_mesh, prop_col, (265.5, py, 0.04), rot_z=0.0)


def _build_nw_woods_pond_and_swing(
    mats: list,
    mat_lib: dict[str, bpy.types.Material],
    col: bpy.types.Collection,
    prop_col: bpy.types.Collection,
) -> None:
    """Build NW behind-museum artificial pond (人工湖), lakeside pier, run-down swing (雨宫泣歌地标) & stray cats (錆 & レイちゃん)."""
    bm_pond = bmesh.new()

    # 1) Tranquil 16-sided organic natural pond centered at (27.5, 90.0), ~14.0m x 11.4m (x=[20.5..34.5], y=[84.3..95.7])
    pcx, pcy = 27.5, 90.0
    n_seg = 18
    in_pts, out_pts = [], []
    for i in range(n_seg):
        ang = 2.0 * math.pi * i / n_seg
        # Gentle organic kidney contour
        wobble = 1.0 + 0.09 * math.sin(2.0 * ang + 0.4) - 0.06 * math.cos(3.0 * ang - 0.2)
        rx = 6.7 * wobble
        ry = 5.4 * wobble
        ca, sa = math.cos(ang), math.sin(ang)
        in_pts.append((pcx + rx * ca, pcy + ry * sa))
        out_pts.append((pcx + (rx + 0.72) * ca, pcy + (ry + 0.72) * sa))

    # Recessed dark pond floor + tranquil pond_water surface (z=0.05)
    v_bed = [bm_pond.verts.new((p[0], p[1], -0.02)) for p in in_pts]
    f_bed = bm_pond.faces.new(v_bed)
    f_bed.material_index = SM["road_asphalt"]

    v_water = [bm_pond.verts.new((p[0], p[1], 0.05)) for p in in_pts]
    f_water = bm_pond.faces.new(v_water)
    f_water.material_index = SM["pond_water"]

    # Dressed coastal granite stone coping rim (z=0.0..0.28)
    v_in_b = [bm_pond.verts.new((p[0], p[1], -0.02)) for p in in_pts]
    v_in_t = [bm_pond.verts.new((p[0], p[1], 0.28)) for p in in_pts]
    v_out_b = [bm_pond.verts.new((p[0], p[1], -0.02)) for p in out_pts]
    v_out_t = [bm_pond.verts.new((p[0], p[1], 0.28)) for p in out_pts]
    for i in range(n_seg):
        ni = (i + 1) % n_seg
        for q in (
            (v_out_t[i], v_out_t[ni], v_in_t[ni], v_in_t[i]),
            (v_out_b[i], v_out_b[ni], v_out_t[ni], v_out_t[i]),
            (v_in_t[i], v_in_t[ni], v_in_b[ni], v_in_b[i]),
        ):
            f = bm_pond.faces.new(q)
            f.material_index = SM["concrete_plinth"]

    # Decorative lakeside mossy boulders + floating lily pads & sakura petals
    boulder_coords = [(21.2, 87.2, 0.55), (22.6, 94.8, 0.65), (32.8, 94.6, 0.60), (33.8, 88.2, 0.50)]
    for bx, by, br in boulder_coords:
        mesh_utils.add_cylinder_z(bm_pond, bx, by, 0.0, br * 0.85, br, 7, SM["concrete_plinth"])
    for lx, ly, lr in ((24.6, 91.5, 0.36), (25.4, 92.2, 0.28), (29.8, 89.2, 0.38), (30.6, 90.0, 0.30), (27.2, 93.1, 0.34)):
        mesh_utils.add_cylinder_z(bm_pond, lx, ly, 0.055, 0.070, lr, 8, SM["plant_leaf"])
    for fx, fy in ((25.0, 91.8), (30.2, 89.6)):
        mesh_utils.add_cylinder_z(bm_pond, fx, fy, 0.070, 0.105, 0.10, 6, SM["sakura_blossom"])

    # Wooden lakeside viewing pier on South edge: x=[25.2..29.8], y=[82.6..86.2]
    px0, px1, py0, py1 = 25.2, 29.8, 82.6, 86.2
    for px in (px0 + 0.18, 0.5 * (px0 + px1), px1 - 0.18):
        for py in (py0 + 0.18, py1 - 0.18):
            mesh_utils.add_cylinder_z(bm_pond, px, py, -0.08, 0.30, 0.09, 8, SM["frame_dark_alu"])
    # Timber stringers & weathered deck planks
    mesh_utils.add_box(bm_pond, px0 + 0.08, py0 + 0.08, 0.22, px1 - 0.08, py1 - 0.08, 0.28, SM["frame_dark_alu"])
    for sy in np.arange(py0, py1 - 0.15, 0.34):
        mesh_utils.add_box(bm_pond, px0, float(sy), 0.28, px1, float(sy) + 0.30, 0.34, SM["door_wood"])
    # Low timber side bollards along pier flanks
    for px in (px0 + 0.14, px1 - 0.14):
        for py in (py0 + 0.25, py0 + 1.80, py1 - 0.25):
            mesh_utils.add_box(bm_pond, px - 0.07, py - 0.07, 0.34, px + 0.07, py + 0.07, 0.88, SM["frame_dark_alu"])
        mesh_utils.add_box(bm_pond, px - 0.04, py0 + 0.25, 0.78, px + 0.04, py1 - 0.25, 0.84, SM["door_wood"])

    # Gravel stepping stones winding from Museum rear lawn to Pier & around to Swing
    step_stones = [
        (27.5, 73.5), (27.2, 75.2), (27.8, 76.9), (27.4, 78.6), (27.6, 80.3), (27.5, 81.8),
        (30.8, 82.2), (32.4, 83.2), (34.4, 84.8), (35.8, 86.8), (36.8, 89.2), (37.8, 91.2), (39.0, 92.6),
    ]
    for sx, sy in step_stones:
        mesh_utils.add_cylinder_z(bm_pond, sx, sy, 0.0, 0.055, 0.52, 8, SM["courtyard_paver"])

    # Stone lakeside bench on South-East shore (seat for 錆!) at (33.2, 82.2)
    _add_rotated_box(bm_pond, Vector((33.2, 82.2, 0.18)), (1.50, 0.42, 0.36), 0.0, 0.0, 0.55, SM["concrete_plinth"])
    _add_rotated_box(bm_pond, Vector((33.2, 82.2, 0.405)), (1.80, 0.56, 0.09), 0.0, 0.0, 0.55, SM["ext_wall_accent"])

    mesh_utils.finalize_bmesh_object("Site_NW_Woods_Pond_Area", bm_pond, col, mats)

    # 2) Run-Down Wooden Swing Set (破旧秋千, 雨宫泣歌地标) at (41.5, 93.2), facing W toward the pond
    # Clear of E-W road (y<=88.5) by >=2.9m and North parking (x>=58.5) by >=15m!
    bm_sw = bmesh.new()
    scx, scy = 41.5, 93.2
    half_span = 1.65  # North-South A-frame legs at y=91.55 and y=94.85
    leg_spread = 1.05  # East-West base spread
    top_z = 2.68

    for sy in (scy - half_span, scy + half_span):
        p_top = Vector((scx, sy, top_z))
        p_w = Vector((scx - leg_spread, sy, 0.0))
        p_e = Vector((scx + leg_spread, sy, 0.0))
        _add_tapered_limb(bm_sw, p_w, p_top, 0.085, 0.072, 6, SM["frame_dark_alu"], cap_ends=True)
        _add_tapered_limb(bm_sw, p_e, p_top, 0.085, 0.072, 6, SM["frame_dark_alu"], cap_ends=True)
        # Concrete footings
        mesh_utils.add_box(bm_sw, scx - leg_spread - 0.14, sy - 0.14, 0.0, scx - leg_spread + 0.14, sy + 0.14, 0.16, SM["concrete_plinth"])
        mesh_utils.add_box(bm_sw, scx + leg_spread - 0.14, sy - 0.14, 0.0, scx + leg_spread + 0.14, sy + 0.14, 0.16, SM["concrete_plinth"])
        # Horizontal A-frame side brace
        _add_tapered_limb(bm_sw, Vector((scx - 0.62, sy, 1.10)), Vector((scx + 0.62, sy, 1.10)), 0.05, 0.05, 5, SM["door_wood"])

    # Weathered timber top crossbeam
    _add_tapered_limb(
        bm_sw,
        Vector((scx, scy - half_span - 0.22, top_z)),
        Vector((scx, scy + half_span + 0.22, top_z)),
        0.085, 0.085, 6, SM["door_wood"], cap_ends=True,
    )

    # Twin hanging swing seats: South seat level, North seat slightly tilted (weathered nostalgic charm!)
    # South seat (level, y = scy - 0.62)
    s1_y = scy - 0.62
    for dy in (-0.28, 0.28):
        _add_tapered_limb(bm_sw, Vector((scx, s1_y + dy, top_z - 0.04)), Vector((scx, s1_y + dy, 0.56)), 0.014, 0.014, 4, SM["metal_steel_light"])
    mesh_utils.add_box(bm_sw, scx - 0.16, s1_y - 0.32, 0.52, scx + 0.16, s1_y + 0.32, 0.57, SM["door_wood"])

    # North seat (tilted ~14 deg with slacker right chain, y = scy + 0.62)
    s2_y = scy + 0.62
    _add_tapered_limb(bm_sw, Vector((scx, s2_y - 0.28, top_z - 0.04)), Vector((scx - 0.04, s2_y - 0.28, 0.62)), 0.014, 0.014, 4, SM["metal_steel_light"])
    _add_tapered_limb(bm_sw, Vector((scx, s2_y + 0.28, top_z - 0.04)), Vector((scx + 0.08, s2_y + 0.28, 0.48)), 0.014, 0.014, 4, SM["metal_steel_light"])
    _add_rotated_box(bm_sw, Vector((scx + 0.02, s2_y, 0.55)), (0.32, 0.64, 0.05), -0.24, 0.08, 0.10, SM["door_wood"])

    mesh_utils.finalize_bmesh_object("Site_RunDown_Swing", bm_sw, col, mats)

    # 3) Campus Stray Cats: 錆 (ginger-rust on lakeside stone bench) & レイちゃん (brown near Museum portico)
    cat_sabi_mesh = _create_cat_mesh("Asset_CatStatue_Sabi", mat_lib["ext_brick_warm"], mat_lib)
    cat_rei_mesh = _create_cat_mesh("Asset_CatStatue_Rei", mat_lib["leather_brown"], mat_lib)
    _place_instance("Site_Cat_Sabi", cat_sabi_mesh, prop_col, (33.2, 82.2, 0.45), rot_z=0.55)
    _place_instance("Site_Cat_Rei", cat_rei_mesh, prop_col, (22.6, 48.2, 0.05), rot_z=math.pi - 0.25)


def _build_garden_beds_and_flagpole(
    mats: list,
    mat_lib: dict[str, bpy.types.Material],
    col: bpy.types.Collection,
    prop_col: bpy.types.Collection,
) -> None:
    """Build Gardening Club 4 raised veggie beds + water tap (NE courtyard edge) & Granite-Plinth Campus Flagpole (h=11m)."""
    # 1) 4 Raised Cedar Vegetable/Flower Beds (GPU-instanced Asset_GardenBed)
    # Placed at x=[117.2..124.6], y=[53.5..57.4] -> >=3.0m clear of default_spawn (114.75, 51.75) & zero building/stair clash!
    bed_mesh = _create_garden_bed_mesh(mat_lib)
    bed_centers = [
        (118.8, 54.3),
        (123.0, 54.3),
        (118.8, 56.6),
        (123.0, 56.6),
    ]
    for idx, (bx, by) in enumerate(bed_centers, 1):
        _place_instance(f"Site_GardenBed_{idx}", bed_mesh, prop_col, (bx, by, 0.05), rot_z=0.0)

    # Small stone garden water tap & trough (水栓柱) at (115.6, 56.8)
    bm_tap = bmesh.new()
    tx, ty = 115.6, 56.8
    mesh_utils.add_box(bm_tap, tx - 0.34, ty - 0.32, 0.05, tx + 0.34, ty + 0.32, 0.24, SM["concrete_plinth"])
    mesh_utils.add_box(bm_tap, tx - 0.24, ty - 0.22, 0.20, tx + 0.24, ty + 0.16, 0.25, SM["pond_water"])
    mesh_utils.add_box(bm_tap, tx - 0.12, ty + 0.14, 0.24, tx + 0.12, ty + 0.32, 0.96, SM["concrete_plinth"])
    mesh_utils.add_cylinder_z(bm_tap, tx, ty + 0.05, 0.72, 0.80, 0.025, 6, SM["stainless_steel"])
    mesh_utils.add_box(bm_tap, tx - 0.025, ty + 0.03, 0.78, tx + 0.025, ty + 0.16, 0.83, SM["stainless_steel"])
    mesh_utils.add_box(bm_tap, tx - 0.05, ty + 0.06, 0.83, tx + 0.05, ty + 0.11, 0.86, SM["brass_gold"])
    mesh_utils.finalize_bmesh_object("Site_Garden_WaterTap", bm_tap, col, mats)

    # 2) Granite-Plinth Campus Flagpole (h=11.0m) at (114.75, 45.6) — 6.15m South of default_spawn (114.75, 51.75)!
    bm_fp = bmesh.new()
    fx, fy = 114.75, 45.6
    # 2-tier dressed granite plinth + brass commemorative plaque facing North toward courtyard
    mesh_utils.add_box(bm_fp, fx - 0.95, fy - 0.95, 0.05, fx + 0.95, fy + 0.95, 0.38, SM["concrete_plinth"])
    mesh_utils.add_box(bm_fp, fx - 0.62, fy - 0.62, 0.38, fx + 0.62, fy + 0.62, 0.78, SM["ext_wall_accent"])
    mesh_utils.add_box(bm_fp, fx - 0.32, fy + 0.61, 0.46, fx + 0.32, fy + 0.65, 0.72, SM["brass_gold"])
    # Tapered stainless mast (z=0.78..11.0) + brass finial sphere
    _add_tapered_limb(bm_fp, Vector((fx, fy, 0.78)), Vector((fx, fy, 11.0)), 0.080, 0.042, 10, SM["stainless_steel"], cap_ends=True)
    ret_fin = bmesh.ops.create_icosphere(bm_fp, subdivisions=1, radius=0.12)
    for v in ret_fin["verts"]:
        v.co += Vector((fx, fy, 11.12))
        for f in v.link_faces:
            f.material_index = SM["brass_gold"]
    # Gently waving Chitosei Sakura Academy banner (z=9.45..10.65, fluttering East in sea breeze)
    flag_segs = [
        (0.08, 0.66, 0.00, 0.06),
        (0.66, 1.24, 0.06, -0.05),
        (1.24, 1.82, -0.05, 0.04),
    ]
    for dx0, dx1, dy0, dy1 in flag_segs:
        ym = fy + 0.5 * (dy0 + dy1)
        mesh_utils.add_box(bm_fp, fx + dx0, ym - 0.015, 9.48, fx + dx1, ym + 0.015, 10.64, SM["marking_white"])
        # Sakura-pink horizontal crest band & emblem square
        mesh_utils.add_box(bm_fp, fx + dx0, ym - 0.020, 9.88, fx + dx1, ym + 0.020, 10.24, SM["sakura_blossom"])
    mesh_utils.add_box(bm_fp, fx + 0.42, fy + 0.005, 9.92, fx + 0.72, fy + 0.055, 10.20, SM["ext_brick_warm"])

    mesh_utils.finalize_bmesh_object("Site_Campus_Flagpole", bm_fp, col, mats)


def _build_guardhouse_and_vehicles(
    mats: list,
    mat_lib: dict[str, bpy.types.Material],
    col: bpy.types.Collection,
    prop_col: bpy.types.Collection,
) -> None:
    """Build Taisho Red-Brick SE Main Gate Guardhouse (门卫室), 34 Parked Bicycles & 2 Front-Gate Motorcycles."""
    # 1) Taisho Red-Brick & Timber Guardhouse right inside SE Main Gate on the road-free North curb strip!
    # Road occupies y=[1.5..7.5], Playground fence starts at y=16.5 -> x=[214.0..218.2], y=[8.2..11.2] is 100% road-free!
    bm_gh = bmesh.new()
    gx0, gy0, gx1, gy1 = 214.0, 8.2, 218.2, 11.2

    # Flagstone curb apron connecting Guardhouse & Motorcycle parking bay seamlessly to road curb (y=7.5)
    mesh_utils.add_box(bm_gh, 213.8, 7.5, 0.0, 222.2, 11.5, 0.04, SM["courtyard_paver"])

    # Dressed granite plinth + Taisho red-brick lower dado + cream lime plaster upper walls
    mesh_utils.add_box(bm_gh, gx0 - 0.08, gy0 - 0.08, 0.04, gx1 + 0.08, gy1 + 0.08, 0.46, SM["concrete_plinth"])
    mesh_utils.add_box(bm_gh, gx0, gy0, 0.46, gx1, gy1, 1.18, SM["ext_brick_warm"])
    mesh_utils.add_box(bm_gh, gx0, gy0, 1.18, gx1, gy1, 2.65, SM["ext_wall_cream"])
    # Red brick corner pilasters & stone stringcourse
    for px in (gx0, gx1):
        for py in (gy0, gy1):
            mesh_utils.add_box(bm_gh, px - 0.14, py - 0.14, 0.46, px + 0.14, py + 0.14, 2.65, SM["ext_brick_warm"])
    mesh_utils.add_box(bm_gh, gx0 - 0.05, gy0 - 0.05, 1.15, gx1 + 0.05, gy1 + 0.05, 1.24, SM["ext_wall_accent"])

    # South watch window (facing Main Gate road) & East watch window (facing Gate & Motorcycles)
    # Dark timber sash frame + glass + warm glowing interior desk lamp!
    mesh_utils.add_box(bm_gh, gx0 + 0.65, gy0 - 0.08, 1.24, gx1 - 0.65, gy0 + 0.06, 2.26, SM["frame_dark_alu"])
    mesh_utils.add_box(bm_gh, gx0 + 0.78, gy0 - 0.06, 1.34, gx1 - 0.78, gy0 + 0.08, 2.16, SM["glass_window"])
    mesh_utils.add_box(bm_gh, gx0 + 1.05, gy0 + 0.02, 1.48, gx1 - 1.05, gy0 + 0.14, 1.98, SM["lamp_milk_glass"])
    # Vertical center mullion on South window
    mesh_utils.add_box(bm_gh, 0.5 * (gx0 + gx1) - 0.04, gy0 - 0.09, 1.24, 0.5 * (gx0 + gx1) + 0.04, gy0 + 0.06, 2.26, SM["frame_dark_alu"])
    # Stone sill ledge
    mesh_utils.add_box(bm_gh, gx0 + 0.55, gy0 - 0.16, 1.18, gx1 - 0.55, gy0 + 0.04, 1.26, SM["ext_wall_accent"])

    # East watch window
    mesh_utils.add_box(bm_gh, gx1 - 0.06, gy0 + 0.55, 1.24, gx1 + 0.08, gy1 - 0.55, 2.24, SM["frame_dark_alu"])
    mesh_utils.add_box(bm_gh, gx1 - 0.04, gy0 + 0.68, 1.34, gx1 + 0.06, gy1 - 0.68, 2.14, SM["glass_window"])
    mesh_utils.add_box(bm_gh, gx1 - 0.12, gy0 + 0.88, 1.48, gx1 - 0.02, gy1 - 0.88, 1.96, SM["lamp_milk_glass"])

    # Wooden side door on West facade + brass guardhouse nameplate on South brick dado
    mesh_utils.add_box(bm_gh, gx0 - 0.06, gy0 + 0.90, 0.46, gx0 + 0.05, gy0 + 1.90, 2.32, SM["door_wood"])
    mesh_utils.add_box(bm_gh, gx1 - 0.56, gy0 - 0.04, 0.72, gx1 - 0.18, gy0 + 0.02, 1.02, SM["brass_gold"])

    # Pitched smoked-kawara gable roof
    mesh_utils.add_gable_roof_along(
        bm_gh, gx0, gy0, gx1, gy1, 2.65, 3.65, "X",
        SM["roof_tile_terracotta"], SM["ext_wall_cream"], SM["frame_dark_alu"], overhang=0.45,
    )

    mesh_utils.finalize_bmesh_object("Site_MainGate_Guardhouse", bm_gh, col, mats)

    # 2) Parked Student Bicycles (34 GPU-instanced copies of Asset_SchoolBicycle!)
    bike_mesh = _create_bicycle_mesh(mat_lib)
    rng_bike = random.Random(31415)
    bike_idx = 0

    # SW Bike Shed: x=[6.0..57.0], y=[7.5..13.5] (shed racks at x=7.9, 9.3, ... step 1.4m; bays centered at x+0.7m)
    sw_slots = [7.9 + 0.7 + i * 1.4 for i in range(34) if 8.4 <= (7.9 + 0.7 + i * 1.4) <= 55.2]
    # Pick 24 neatly spaced slots across the SW bike shed
    sw_chosen = [sw_slots[int(round(k * (len(sw_slots) - 1) / 23.0))] for k in range(24)]
    for bx in sw_chosen:
        bike_idx += 1
        yaw = (0.0 if bike_idx % 3 != 0 else math.pi) + rng_bike.uniform(-0.12, 0.12)
        by = 10.5 + rng_bike.uniform(-0.22, 0.22)
        _place_instance(f"Site_Bicycle_{bike_idx:03d}", bike_mesh, prop_col, (bx, by, 0.045), rot_z=yaw)

    # SE Bike Shed: x=[226.5..244.5], y=[0.0..7.5] (shed racks at x=228.4, 229.8, ... step 1.4m; bays at x+0.7m)
    se_slots = [228.4 + 0.7 + i * 1.4 for i in range(10)]
    for bx in se_slots:
        bike_idx += 1
        yaw = (0.0 if bike_idx % 2 == 0 else math.pi) + rng_bike.uniform(-0.12, 0.12)
        by = 3.75 + rng_bike.uniform(-0.25, 0.25)
        _place_instance(f"Site_Bicycle_{bike_idx:03d}", bike_mesh, prop_col, (bx, by, 0.045), rot_z=yaw)

    # 3) Front-Gate Motorcycles Easter Egg (parked on the Guardhouse flagstone bay, strictly North of road y=7.5!)
    moto_red_mesh = _create_motorcycle_mesh("Asset_Motorcycle_Red", mat_lib["vending_red"], mat_lib, sporty=False)
    moto_white_mesh = _create_motorcycle_mesh("Asset_Motorcycle_White", mat_lib["marking_white"], mat_lib, sporty=True)
    # 葉山一色's retro red bike & 神奈川彩云's white BMW S1000RR
    _place_instance("Site_Motorcycle_Hayama", moto_red_mesh, prop_col, (219.4, 9.4, 0.04), rot_z=math.pi + 0.14)
    _place_instance("Site_Motorcycle_Kanagawa", moto_white_mesh, prop_col, (221.0, 9.4, 0.04), rot_z=math.pi - 0.10)


def _build_street_furniture(
    mat_lib: dict[str, bpy.types.Material],
    prop_col: bpy.types.Collection,
) -> None:
    """Place GPU-instanced Taisho campus lamp posts, park benches, sorting trash bins & outdoor vending machines."""
    lamp_mesh = _create_lamppost_mesh(mat_lib)
    bench_mesh = _create_outdoor_bench_mesh(mat_lib)
    bin_mesh = _create_trashbin_mesh(mat_lib)
    vend_mesh = _create_vending_machine_mesh(mat_lib)

    # 24 Vintage Taisho Lamp Posts (all strictly clear of road_mask, buildings, planters & default_spawn!)
    lamp_coords = [
        # Main N-S Avenue (road x=[183..189])
        (182.4, 14.0, 0.0),
        (189.6, 32.0, 0.0),
        (189.6, 67.5, 0.0),
        (189.6, 102.0, 0.0),
        (182.4, 116.0, 0.0),
        (182.4, 142.0, 0.0),
        (189.6, 158.0, 0.0),
        # South Main Road North curb (road y=[1.5..7.5], clear of SW shed & South entrance stairs x=[138..150])
        (64.0, 8.0, 0.0),
        (92.0, 8.0, 0.0),
        (124.0, 8.0, 0.0),
        (162.0, 8.0, 0.0),
        (206.0, 8.0, 0.0),
        (227.5, 8.0, 0.0),
        # Courtyard & Canteen Plaza (courtyard paver z=0.05; Canteen lamps flank plaza South entrance >=4.5m clear of Hero Sakura)
        (80.0, 45.0, 0.05),
        (100.0, 56.5, 0.05),
        (141.0, 45.0, 0.05),
        (117.2, 83.2, 0.05),
        (134.8, 83.2, 0.05),
        # West Road / Museum & NW Pond Path (strictly clear of wooden pier x=[25.2..29.8], y=[82.6..86.2] & stepping stones)
        (38.3, 46.0, 0.0),
        (38.3, 72.0, 0.0),
        (21.8, 79.6, 0.0),
        (37.8, 95.2, 0.0),
        # East Outdoor Sports Courts Promenade
        (268.8, 43.0, 0.0),
        (268.8, 66.8, 0.0),
    ]
    for idx, loc in enumerate(lamp_coords, 1):
        _place_instance(f"Site_LampPost_{idx:03d}", lamp_mesh, prop_col, loc, rot_z=0.0)

    # 14 Park Benches (rot_z=0 faces -Y South; pi faces +Y North; pi/2 faces +X East; -pi/2 faces -X West)
    bench_specs = [
        # Central Courtyard (4)
        (72.0, 55.8, 0.05, 0.0),
        (90.0, 55.8, 0.05, 0.0),
        (108.0, 55.8, 0.05, 0.0),
        (150.0, 45.5, 0.05, math.pi),
        # Canteen Plaza flanking 千岁樱 (2)
        (121.0, 94.5, 0.05, 0.5 * math.pi),
        (131.0, 94.5, 0.05, -0.5 * math.pi),
        # East Sports Courts sideline (4)
        (269.0, 52.0, 0.0, 0.5 * math.pi),
        (269.0, 60.0, 0.0, 0.5 * math.pi),
        (269.0, 26.0, 0.0, 0.5 * math.pi),
        (269.0, 34.0, 0.0, 0.5 * math.pi),
        # NW Pond & Swing Woods (2)
        (23.0, 82.5, 0.0, math.pi - 0.35),
        (36.8, 95.8, 0.0, -0.65),
        # South Sakura Lawn / Avenue (2)
        (104.0, 10.2, 0.0, math.pi),
        (198.0, 9.8, 0.0, math.pi),
    ]
    for idx, (bx, by, bz, yaw) in enumerate(bench_specs, 1):
        _place_instance(f"Site_Bench_{idx:03d}", bench_mesh, prop_col, (bx, by, bz), rot_z=yaw)

    # 10 Sorting Trash Bins (beside benches, entrances, courts & guardhouse)
    bin_specs = [
        (67.5, 56.0, 0.05, 0.0),
        (145.5, 45.5, 0.05, math.pi),
        (115.2, 87.5, 0.05, 0.5 * math.pi),
        (136.5, 87.5, 0.05, -0.5 * math.pi),
        (190.4, 38.5, 0.0, -0.5 * math.pi),
        (190.4, 96.5, 0.0, -0.5 * math.pi),
        (268.8, 45.2, 0.0, 0.5 * math.pi),
        (268.8, 22.0, 0.0, 0.5 * math.pi),
        (24.5, 82.5, 0.0, math.pi),
        (213.2, 9.5, 0.04, 0.0),
    ]
    for idx, (tx, ty, tz, yaw) in enumerate(bin_specs, 1):
        _place_instance(f"Site_TrashBin_{idx:03d}", bin_mesh, prop_col, (tx, ty, tz), rot_z=yaw)

    # 2 Outdoor Beverage Vending Machines (near Canteen East entrance & Playground West entrance)
    # Local front faces -Y -> rot_z=+pi/2 faces +X East; rot_z=-pi/2 faces -X West
    _place_instance("Site_Vending_01", vend_mesh, prop_col, (114.55, 90.0, 0.05), rot_z=0.5 * math.pi)
    _place_instance("Site_Vending_02", vend_mesh, prop_col, (191.45, 47.0, 0.0), rot_z=-0.5 * math.pi)


# ==============================================================================
# Courtyard, Hero Chitosei Sakura & Campus/Hillside Trees
# ==============================================================================


def _build_tree_exclusion_boxes(layout: dict) -> list[tuple[float, float, float, float]]:
    """Collect exact world-space AABBs for ALL buildings, roads, parking lots, courts, pond & outdoor landmarks."""
    boxes: list[tuple[float, float, float, float]] = []

    # 1) All standalone buildings + stair porticos
    for skey, sspec in layout["site"]["standalone_specs"].items():
        bx0, by0, bx1, by1 = config.bbox_to_world(*sspec["bbox"])
        boxes.append((bx0, by0, bx1, by1))
        if sspec.get("stair_bbox"):
            sx0, sy0, sx1, sy1 = config.bbox_to_world(*sspec["stair_bbox"])
            if skey == "theatre":
                boxes.append((sx0 - 1.5, sy0, sx1 + 1.5, by0))
            elif skey == "museum":
                mcx = 0.5 * (bx0 + bx1)
                boxes.append((mcx - 3.6, sy0, mcx + 3.6, by0))
            else:
                boxes.append((sx0, sy0, sx1, sy1))

    # 2) MainBuilding 1F footprint (rooms, corridors & stairs)
    g1 = layout["floors"][1]["grid"]
    main_mask = (
        (g1 == config.CID_ORANGE_L)
        | (g1 == config.CID_ORANGE_D)
        | (g1 == config.CID_CORRIDOR)
        | (g1 == config.CID_STAIR)
    )
    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(main_mask):
        boxes.append(config.bbox_to_world(c0, r0, c1, r1))

    # 3) All roads
    road_mask = layout["site"]["road_mask"]
    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(road_mask):
        boxes.append(config.bbox_to_world(c0, r0, c1, r1))

    # 4) All parking lots (car & bicycle sheds)
    for pspec in layout["site"]["parking_specs"]:
        boxes.append(config.bbox_to_world(*pspec["bbox"]))

    # 5) All new outdoor facilities (courts, ping-pong, pond, swing, guardhouse, flagpole, garden beds)
    for box in OUTDOOR_LANDMARK_BOXES.values():
        boxes.append(box)

    return boxes


def _build_courtyard_and_trees(
    layout: dict,
    mats: list,
    mat_lib: dict,
    col: bpy.types.Collection,
    terr_bvh: BVHTree | None,
) -> None:
    bm = bmesh.new()
    courtyard_mask = layout["site"]["courtyard_mask"]
    g1 = layout["floors"][1]["grid"]

    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(courtyard_mask):
        x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
        mesh_utils.add_box(bm, x0, y0, 0.0, x1, y1, 0.05, SM["courtyard_paver"])

    # Courtyard raised masonry planters: 2 blooming Sakura (Asset_SakuraTree_A/B) + 2 Coastal Pines!
    # Tuple: (tx, ty, tz, tkind, scale_mult, forced_name)
    tree_entries: list[tuple[float, float, float, str, float, str | None]] = []
    planter_cells = [
        (46, 90, 50, 94, "sakura_a"),
        (58, 90, 62, 94, "pine"),
        (70, 90, 74, 94, "sakura_b"),
        (98, 90, 102, 93, "pine"),
    ]
    for c0, r0, c1, r1, tkind in planter_cells:
        if np.all(courtyard_mask[r0:r1, c0:c1]):
            x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
            mesh_utils.add_box(bm, x0, y0, 0.05, x1, y1, 0.50, SM["concrete_plinth"])
            mesh_utils.add_box(bm, x0 + 0.25, y0 + 0.25, 0.44, x1 - 0.25, y1 - 0.25, 0.51, SM["site_grass"])
            mesh_utils.add_box(bm, x0 + 0.5, y0 - 0.45, 0.42, x1 - 0.5, y0 - 0.05, 0.48, SM["door_wood"])
            mesh_utils.add_box(bm, x0 + 0.5, y1 + 0.05, 0.42, x1 - 0.5, y1 + 0.45, 0.48, SM["door_wood"])
            tree_entries.append((0.5 * (x0 + x1), 0.5 * (y0 + y1), 0.48, tkind, 1.0, None))

    # Hero "Chitosei Sakura" (千岁樱) Ceremonial Octagonal Stone Tree Surround in Canteen Entrance Plaza (126.0, 94.5)
    # 12.0m strictly clear of Canteen (x=114), Gym 1 (x=138), North Road (y=106.5) & MainBuilding stairs (y=82.5)!
    hcx, hcy = 126.0, 94.5
    mesh_utils.add_cylinder_z(bm, hcx, hcy, 0.05, 0.48, 2.25, 8, SM["concrete_plinth"])
    mesh_utils.add_cylinder_z(bm, hcx, hcy, 0.48, 0.54, 2.38, 8, SM["ext_wall_accent"])
    mesh_utils.add_cylinder_z(bm, hcx, hcy, 0.44, 0.52, 1.85, 8, SM["site_grass"])
    tree_entries.append((hcx, hcy, 0.48, "sakura_a", 1.38, "Tree_Sakura_Chitosei"))

    mesh_utils.finalize_bmesh_object("Site_Courtyard_Plaza", bm, col, mats)

    # Exact >=4.0m world-space clearance exclusion boxes (buildings, MainBuilding 1F, roads, parking, courts, pond, swing, guardhouse)
    excl_boxes = _build_tree_exclusion_boxes(layout)
    world_w = config.GRID_W * config.CELL_M  # 315.0m
    world_h = config.GRID_H * config.CELL_M  # 187.5m

    placed_xy: list[tuple[float, float]] = [(e[0], e[1]) for e in tree_entries]

    def _is_clear(wx: float, wy: float, pad: float = 4.0, min_tree_gap: float = 4.6) -> bool:
        if not (3.2 <= wx <= world_w - 3.2 and 3.2 <= wy <= world_h - 3.2):
            return False
        for bx0, by0, bx1, by1 in excl_boxes:
            if (bx0 - pad) <= wx <= (bx1 + pad) and (by0 - pad) <= wy <= (by1 + pad):
                return False
        for px, py in placed_xy:
            if (wx - px) ** 2 + (wy - py) ** 2 < min_tree_gap * min_tree_gap:
                return False
        return True

    def _try_add_campus_tree(
        wx: float,
        wy: float,
        tkind: str,
        pad: float = 4.0,
        scale_mult: float = 1.0,
        min_tree_gap: float = 4.6,
    ) -> bool:
        if not _is_clear(wx, wy, pad=pad, min_tree_gap=min_tree_gap):
            return False
        tz = _sample_terrain_z(wx, wy, terr_bvh)
        tree_entries.append((wx, wy, tz, tkind, scale_mult, None))
        placed_xy.append((wx, wy))
        return True

    # 1) Curated NW Behind-Museum Grove ringing Artificial Pond & Run-Down Swing (10 trees: 6 Sakura + 4 Pine)
    # All verified >=4.0m clear of roads, museum, parking, pond & swing!
    nw_grove_specs = [
        (15.2, 81.5, "sakura_a"),
        (14.0, 91.0, "pine"),
        (15.6, 100.5, "sakura_b"),
        (23.5, 102.2, "sakura_a"),
        (31.5, 102.5, "pine"),
        (39.5, 101.2, "sakura_b"),
        (48.2, 98.5, "sakura_a"),
        (49.5, 93.0, "pine"),
        (21.0, 76.2, "sakura_b"),
        (33.2, 76.2, "pine"),
    ]
    for wx, wy, tkind in nw_grove_specs:
        _try_add_campus_tree(wx, wy, tkind, pad=4.0)

    # 2) Curated Sakura Avenues flanking South Main Gate road, South facade lawn & Canteen/Theatre north lawn
    curated_avenue_specs = [
        # South Main Gate road avenue (strictly y=12.0 -> 4.5m N of South road y=7.5 & 4.5m S of Playground y=16.5!)
        (196.5, 12.0, "sakura_a"),
        (206.5, 12.0, "sakura_b"),
        (236.5, 12.0, "sakura_a"),
        (246.5, 12.0, "sakura_b"),
        (256.5, 12.0, "sakura_a"),
        # South Facade Lawn West & East of Main Entrance (strictly >=4.5m from road y=7.5 & MainBuilding walls!)
        (66.5, 12.0, "sakura_b"),
        (76.5, 12.0, "sakura_a"),
        (86.5, 12.0, "sakura_b"),
        (96.5, 12.0, "sakura_a"),
        (114.5, 12.0, "sakura_b"),
        (126.5, 12.0, "sakura_a"),
        (161.5, 12.0, "sakura_a"),
        (172.5, 12.0, "sakura_b"),
        # Canteen / Theatre Plaza & North Lawn
        (68.0, 108.0, "sakura_a"),
        (75.5, 118.0, "sakura_b"),
        (92.0, 118.5, "sakura_a"),
        (100.0, 130.0, "sakura_b"),
        (176.5, 122.0, "sakura_a"),
        (176.5, 136.0, "sakura_b"),
        # East Sports Courts scenic perimeter backdrop
        (306.5, 28.0, "sakura_a"),
        (306.5, 42.0, "sakura_b"),
        (306.5, 58.0, "sakura_a"),
        (285.0, 13.5, "sakura_b"),
        (285.0, 73.5, "sakura_a"),
    ]
    for wx, wy, tkind in curated_avenue_specs:
        _try_add_campus_tree(wx, wy, tkind, pad=4.0)

    # 3) Auto-scattered campus interior trees (strictly >=4.0m clear of ALL buildings/roads/parking/courts/pond!)
    # Fills perimeter & open campus lawns mostly with Tohoku coastal pines & autumn zelkovas so the overall
    # campus interior mix balances right around ~45-48% blooming Sakura framing the key avenues & plazas!
    gh, gw = g1.shape
    road_mask = layout["site"]["road_mask"]
    idx_seed = 0
    for r in range(5, gh - 5, 7):
        for c in range(5, gw - 5, 8):
            if g1[r, c] != config.CID_EMPTY:
                continue
            near_road = np.any(road_mask[max(0, r - 6) : min(gh, r + 7), max(0, c - 6) : min(gw, c + 7)])
            near_edge = (r < 14 or c < 14 or c > gw - 16)
            if not (near_road or (near_edge and (r + c) % 2 == 0)):
                continue
            wx, wy = config.cell_to_world_xy(c + 0.5, r + 0.5)
            mod = idx_seed % 10
            if mod in (0, 5):
                tkind = "sakura_a" if idx_seed % 2 == 0 else "sakura_b"
            elif mod in (3, 8):
                tkind = "autumn"
            else:
                tkind = "pine"
            if _try_add_campus_tree(wx, wy, tkind, pad=4.0, min_tree_gap=7.2):
                idx_seed += 1

    # Build reusable 2-material tree meshes (all GPU-instanced with automatic LOD1!)
    tree_col = mesh_utils.ensure_collection("Site_Trees", parent=col)
    pine_mesh_a = _create_realistic_tree_mesh("Asset_CoastalPine_A", mat_lib["tree_foliage"], mat_lib["tree_bark"], seed=101, is_pine=True)
    pine_mesh_b = _create_realistic_tree_mesh("Asset_CoastalPine_B", mat_lib["tree_foliage"], mat_lib["tree_bark"], seed=202, is_pine=True)
    autumn_mesh = _create_realistic_tree_mesh("Asset_TohokuZelkova", mat_lib["tree_foliage_autumn"], mat_lib["tree_bark"], seed=303, is_pine=False)
    sakura_mesh_a = _create_sakura_tree_mesh("Asset_SakuraTree_A", mat_lib["sakura_blossom"], mat_lib["tree_bark"], seed=404)
    sakura_mesh_b = _create_sakura_tree_mesh("Asset_SakuraTree_B", mat_lib["sakura_blossom"], mat_lib["tree_bark"], seed=505)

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
    """Build a realistic low-poly Tohoku coastal town house grounded firmly on sloped terrain via BVH raycast."""
    z_ground = _sample_terrain_z(cx, cy, terr_bvh)
    if z_ground < -2.2:
        return
    z_min_corner = min(
        z_ground,
        _sample_terrain_z(cx - w * 0.5, cy - d * 0.5, terr_bvh),
        _sample_terrain_z(cx + w * 0.5, cy - d * 0.5, terr_bvh),
        _sample_terrain_z(cx - w * 0.5, cy + d * 0.5, terr_bvh),
        _sample_terrain_z(cx + w * 0.5, cy + d * 0.5, terr_bvh),
    )
    z_base = z_min_corner - 3.5
    z0 = z_ground + 0.35
    h = stories * 3.05
    z1 = z0 + h
    x0, x1 = cx - w * 0.5, cx + w * 0.5
    y0, y1 = cy - d * 0.5, cy + d * 0.5

    mesh_utils.add_box(bm, x0 - 0.15, y0 - 0.15, z_base, x1 + 0.15, y1 + 0.15, z0, SM["concrete_plinth"])
    mesh_utils.add_box(bm, x0, y0, z0, x1, y1, z1, wall_mat)

    rise = 1.9 + rng.uniform(0.2, 0.9)
    if rng.random() < 0.55:
        mesh_utils.add_gable_roof_along(
            bm, x0, y0, x1, y1, z1, z1 + rise, roof_axis,
            SM["roof_tile_terracotta"], wall_mat, SM["frame_dark_alu"], overhang=0.55,
        )
    else:
        mesh_utils.add_pitched_hip_roof(
            bm, x0, y0, x1, y1, z1, z1 + rise,
            SM["roof_tile_terracotta"], SM["frame_dark_alu"], SM["frame_dark_alu"], overhang=0.55,
        )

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


def _build_surrounding_tohoku_town(
    mats: list,
    col: bpy.types.Collection,
    terr_bvh: BVHTree | None = None,
) -> None:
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

    # 2) West Tohoku coastal town neighborhood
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
            _add_tohoku_house(bm, cx, cy, w, d, stories, wmat, "Y" if rng.random() < 0.5 else "X", rng, terr_bvh)

    # 3) North hillside residential & civic buildings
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
            _add_tohoku_house(bm, cx, cy, w, d, stories, wmat, "X", rng, terr_bvh)

    # 4) South-West coastal town waterfront shops & station-street buildings
    for px in np.arange(-105.0, 15.0, 19.0):
        _add_tohoku_house(
            bm, float(px), -22.0 + rng.uniform(-2.0, 2.0),
            rng.uniform(10.0, 14.0), rng.uniform(8.5, 11.0), 2,
            rng.choice(wall_palette), "X", rng, terr_bvh,
        )

    # 5) Onagawa Bay waterfront seawall, harbor pier & breakwater (South & East horizon)
    mesh_utils.add_box(bm, -20.0, -13.0, -4.5, world_w + 10.0, -9.2, 0.35, SM["concrete_plinth"])
    mesh_utils.add_box(bm, world_w + 6.5, -13.0, -4.5, world_w + 10.5, 140.0, 0.35, SM["concrete_plinth"])

    mesh_utils.add_box(bm, 180.0, -105.0, -10.0, 355.0, -96.0, -6.2, SM["concrete_plinth"])
    mesh_utils.add_box(bm, 355.0, -105.0, -10.0, 364.0, -35.0, -6.2, SM["concrete_plinth"])
    mesh_utils.add_cylinder_z(bm, 184.0, -100.5, -6.2, 2.8, 1.35, 12, SM["marking_white"])
    mesh_utils.add_cylinder_z(bm, 184.0, -100.5, 2.8, 4.3, 0.95, 12, SM["lamp_milk_glass"])
    mesh_utils.add_cylinder_z(bm, 184.0, -100.5, 4.3, 5.1, 1.15, 12, SM["ext_brick_warm"])

    for bx, by, bl in ((230.0, -78.0, 11.0), (268.0, -82.0, 13.0), (382.0, 15.0, 12.0), (395.0, 62.0, 10.5)):
        mesh_utils.add_box(bm, bx - bl * 0.5, by - 2.0, -8.7, bx + bl * 0.5, by + 2.0, -7.2, SM["marking_white"])
        mesh_utils.add_box(bm, bx - bl * 0.52, by - 2.05, -8.3, bx + bl * 0.52, by + 2.05, -7.85, SM["road_asphalt"])
        mesh_utils.add_box(bm, bx - 1.8, by - 1.3, -7.2, bx + 2.2, by + 1.3, -5.2, SM["marking_white"])
        mesh_utils.add_box(bm, bx - 1.5, by - 1.35, -6.4, bx + 1.9, by + 1.35, -5.6, SM["glass_window"])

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
