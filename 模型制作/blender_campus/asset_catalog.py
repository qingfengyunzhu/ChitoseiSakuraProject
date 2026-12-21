"""Modular GPU-instanced 3D interior & rooftop prop catalog for Chitosei Sakura Girls' High School.

Every asset mesh (`Asset_*`) is built procedurally via BMesh (`mesh_utils.add_box` / `add_cylinder_z`),
with outward-recalculated normals, triplanar box UVs, zero negative scale, compact local material
slots (1-3 materials per mesh for minimal Three.js draw calls), and documented bounding footprints.

Origin conventions:
- Floor-standing assets: centered on local X/Y with base resting at `z = 0.0`.
- `pendant_lamp`: ceiling mount at `z = 0.0`, milk-glass globe center at `z = -0.76`, bottom at `z = -0.88`.
- `podium`: flush-wall chalkboard frame back sits at local `x = +0.20` (compatible with `_podium_pose_and_grid_params`).
- Wall-mounted fixtures (`wall_ac`, `wall_clock`, `fire_hydrant`, `notice_board`, `wall_mirror`):
  local back plane sits at `y = 0.0` extending into `+y` (or centered around `z = 0.0` where noted).
"""

from __future__ import annotations

import math
from typing import Iterable

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

from . import mesh_utils


FMAT_KEYS: list[str] = [
    # Original 10 core furniture materials
    "furn_desk_top",       # 0  Aged solid chestnut wood
    "furn_dark_wood",      # 1  Dark lacquered Taisho wood
    "furn_metal_leg",      # 2  Dark timber / cast-iron frame
    "furn_blackboard",     # 3  Deep green chalkboard
    "furn_fabric_blue",    # 4  Vintage Taisho burgundy/navy upholstery
    "furn_white_ceramic",  # 5  Porcelain ceramic / ivory lacquer
    "furn_book_accent",    # 6  Leather-bound book volumes / warm accent
    "furn_screen_dark",    # 7  Dark slate / piano lacquer / matte black
    "metal_steel_light",   # 8  Brushed light steel / vintage metal
    "lamp_milk_glass",     # 9  Warm glowing Taisho opal glass
    # Tiers 1-3 expansion PBR materials
    "curtain_white",       # 10 Semi-sheer ivory linen curtains
    "stainless_steel",     # 11 Brushed stainless steel
    "brass_gold",          # 12 Polished antique brass
    "vending_red",         # 13 Lacquered red enamel
    "vending_blue",        # 14 Cool enamel blue
    "green_felt",          # 15 Emerald felt / banker lamp shade / terrain
    "velvet_purple",       # 16 Deep plum-indigo velvet
    "leather_brown",       # 17 Warm chestnut leather
    "cork_board",          # 18 Warm cork pinboard
    "mirror_chrome",       # 19 Reflective mirror chrome
    "screen_glow",         # 20 Backlit monitor / CRT / visor glow
    "plant_leaf",          # 21 Fresh indoor foliage
    "terracotta_pot",      # 22 Baked terracotta clay
    "glass_window",        # 23 Clear architectural / showcase glass
    "ext_wall_accent",     # 24 Carved Tohoku stone / plinth
    "ext_brick_warm",      # 25 Aged Taisho red brick
    "floor_tatami",        # 26 Woven rush tatami / straw
    "roof_membrane",       # 27 Weathered dark slate/industrial grey
]
FM: dict[str, int] = {k: i for i, k in enumerate(FMAT_KEYS)}

# Documented footprints: key -> (half_w_x, half_d_y, total_height_z) in meters
ASSET_FOOTPRINTS: dict[str, tuple[float, float, float]] = {
    # Core & upgraded existing assets
    "student_desk": (0.48, 0.36, 0.84),
    "podium": (0.72, 2.10, 2.36),
    "office_desk": (0.65, 0.75, 0.96),
    "bookshelf": (0.28, 0.95, 2.05),
    "lab_bench": (0.88, 1.10, 1.12),
    "piano": (0.85, 0.76, 1.48),
    "upright_piano": (0.64, 0.78, 1.24),
    "wc": (0.62, 0.56, 1.95),
    "sofa": (0.95, 1.00, 0.88),
    "comp_desk": (0.60, 0.60, 1.18),
    "shoe_locker": (0.24, 1.22, 1.40),
    "pendant_lamp": (0.12, 0.12, 0.88),
    "conference_table": (1.14, 1.60, 0.88),
    # Tier 1: Infirmary, Japanese Room, Home-Ec, Admin, Restroom, Lounge
    "sickbed": (1.03, 0.53, 2.15),
    "medicine_cabinet": (0.55, 0.23, 1.85),
    "health_scale": (0.23, 0.23, 1.95),
    "tatami_table": (0.80, 0.55, 0.38),
    "shoji_screen": (0.90, 0.08, 1.75),
    "kitchen_island": (1.10, 0.48, 0.86),
    "fridge": (0.38, 0.36, 1.82),
    "executive_desk": (0.90, 0.48, 0.98),
    "wc_sink": (0.80, 0.26, 1.85),
    "lounge_table": (0.65, 0.65, 0.78),
    # Tier 2: Music, Culture, Arts, Science & Specialty Clubs
    "drum_kit": (0.85, 0.70, 1.25),
    "amp_stack": (0.41, 0.22, 1.35),
    "guitar_stand": (0.24, 0.21, 1.12),
    "brass_stand": (0.28, 0.25, 1.25),
    "keyboard_stand": (0.64, 0.24, 0.86),
    "tea_table": (0.70, 0.50, 0.82),
    "console_shelf": (0.75, 0.26, 1.55),
    "game_table": (0.55, 0.55, 0.74),
    "easel": (0.36, 0.33, 1.72),
    "camera_tripod": (0.34, 0.34, 1.55),
    "plant_shelf": (0.75, 0.28, 1.65),
    "tactical_table": (1.05, 0.65, 0.84),
    "magic_table": (0.68, 0.68, 0.98),
    "costume_rack": (0.73, 0.26, 1.72),
    "spotlight": (0.30, 0.30, 1.95),
    "study_carrel": (0.53, 0.37, 1.28),
    "display_case": (0.68, 0.34, 1.22),
    "broadcast_desk": (0.93, 0.43, 1.15),
    "locker_bank": (0.80, 0.23, 1.85),
    "storage_shelf": (0.80, 0.28, 1.95),
    "machine_panel": (0.75, 0.31, 2.05),
    # Tier 3: Corridors, Canteen, Observatory, Secret Props, Wall Decor & Rooftop
    "vending_machine": (0.56, 0.36, 1.84),
    "vending_blue": (0.56, 0.36, 1.84),
    "corridor_sink": (1.00, 0.26, 0.96),
    "canteen_counter": (1.40, 0.45, 1.38),
    "dining_table": (1.05, 0.73, 0.74),
    "projector_rig": (0.38, 0.30, 1.08),
    "telescope": (0.90, 0.90, 2.55),
    "dustie_robot": (0.29, 0.29, 0.92),
    "warning_sign": (0.24, 0.21, 0.72),
    "wall_ac": (0.48, 0.12, 0.30),
    "radiator": (0.55, 0.08, 0.68),
    "wall_clock": (0.18, 0.04, 0.36),
    "curtain_panel": (0.22, 0.06, 1.85),
    "fire_hydrant": (0.32, 0.08, 1.15),
    "notice_board": (0.90, 0.05, 1.15),
    "desk_books": (0.22, 0.15, 0.08),
    "potted_plant": (0.21, 0.21, 0.95),
    "wall_mirror": (1.10, 0.04, 1.95),
    "bench": (0.80, 0.26, 0.46),
    "water_tank": (1.30, 1.00, 2.85),
}


def _finalize_asset(
    name: str,
    bm: bmesh.types.BMesh,
    mats: list[bpy.types.Material],
    smooth_mat_indices: int | Iterable[int] | None = None,
    uv_scale: float = 0.5,
) -> bpy.types.Mesh:
    """Finalize BMesh into a compact-material Mesh with outward normals and box UVs.

    Remaps `face.material_index` to a dense 0..K-1 slot list containing ONLY materials
    actually referenced by faces in `bm` (critical for GPU-instanced Three.js draw calls).
    """
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh_utils.apply_box_uvs(bm, uv_scale=uv_scale)

    used_old = sorted({f.material_index for f in bm.faces})
    remap = {old_idx: new_idx for new_idx, old_idx in enumerate(used_old)}
    for f in bm.faces:
        f.material_index = remap[f.material_index]

    local_smooth: set[int] = set()
    if smooth_mat_indices is not None:
        raw = [smooth_mat_indices] if isinstance(smooth_mat_indices, int) else list(smooth_mat_indices)
        for old_idx in raw:
            if old_idx in remap:
                local_smooth.add(remap[old_idx])

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if local_smooth:
        mesh.polygons.foreach_set("use_smooth", [p.material_index in local_smooth for p in mesh.polygons])

    for old_idx in used_old:
        mesh.materials.append(mats[old_idx])
    return mesh


def _add_rot_box(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    cz: float,
    sx: float,
    sy: float,
    sz: float,
    rot_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat_idx: int = 0,
) -> None:
    """Add an oriented watertight solid box centered at (cx, cy, cz) with full sizes (sx, sy, sz)."""
    if sx <= 1e-5 or sy <= 1e-5 or sz <= 1e-5:
        return
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    rot_m = Euler(rot_xyz, "XYZ").to_matrix()
    center = Vector((cx, cy, cz))
    corners = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz),  (hx, -hy, hz),  (hx, hy, hz),  (-hx, hy, hz),
    ]
    vs = [bm.verts.new(center + rot_m @ Vector(c)) for c in corners]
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


def _add_oriented_cylinder(
    bm: bmesh.types.BMesh,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    r0: float,
    r1: float | None = None,
    segments: int = 8,
    mat_idx: int = 0,
) -> None:
    """Add a closed watertight tapered/straight cylinder connecting p0 -> p1."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    length = axis.length
    if length <= 1e-5 or r0 <= 1e-5:
        return
    r_top = r0 if r1 is None else max(1e-4, r1)
    z_dir = axis.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(z_dir.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    x_dir = ref.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    bot, top = [], []
    for i in range(segments):
        ang = 2.0 * math.pi * i / segments
        ca, sa = math.cos(ang), math.sin(ang)
        radial = x_dir * ca + y_dir * sa
        bot.append(bm.verts.new(v0 + radial * r0))
        top.append(bm.verts.new(v1 + radial * r_top))
    for i in range(segments):
        ni = (i + 1) % segments
        f = bm.faces.new((bot[i], bot[ni], top[ni], top[i]))
        f.material_index = mat_idx
    fb = bm.faces.new(list(reversed(bot)))
    fb.material_index = mat_idx
    ft = bm.faces.new(top)
    ft.material_index = mat_idx


def _add_sphere(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    cz: float,
    radius: float,
    subdivisions: int = 2,
    mat_idx: int = 0,
    scale_z: float = 1.0,
) -> None:
    """Add a low-poly icosphere at (cx, cy, cz) with optional vertical ellipsoid factor."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    for v in ret["verts"]:
        v.co.x += cx
        v.co.y += cy
        v.co.z = v.co.z * scale_z + cz
    for v in ret["verts"]:
        for f in v.link_faces:
            f.material_index = mat_idx


def _add_simple_chair(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    facing: str,
    seat_mat: int,
    frame_mat: int,
    seat_h: float = 0.44,
    back_h: float = 0.82,
    seat_w: float = 0.38,
) -> None:
    """Add a clean compact Taisho panel-frame chair facing '+x', '-x', '+y', or '-y'."""
    hw = seat_w * 0.5
    mesh_utils.add_box(bm, cx - hw, cy - hw, seat_h - 0.04, cx + hw, cy + hw, seat_h, seat_mat)
    if facing in ("+x", "-x"):
        mesh_utils.add_box(bm, cx - hw + 0.02, cy - hw, 0.0, cx + hw - 0.02, cy - hw + 0.04, seat_h - 0.04, frame_mat)
        mesh_utils.add_box(bm, cx - hw + 0.02, cy + hw - 0.04, 0.0, cx + hw - 0.02, cy + hw, seat_h - 0.04, frame_mat)
    else:
        mesh_utils.add_box(bm, cx - hw, cy - hw + 0.02, 0.0, cx - hw + 0.04, cy + hw - 0.02, seat_h - 0.04, frame_mat)
        mesh_utils.add_box(bm, cx + hw - 0.04, cy - hw + 0.02, 0.0, cx + hw, cy + hw - 0.02, seat_h - 0.04, frame_mat)
    if facing == "+x":
        mesh_utils.add_box(bm, cx - hw, cy - hw, seat_h, cx - hw + 0.04, cy + hw, back_h, seat_mat)
    elif facing == "-x":
        mesh_utils.add_box(bm, cx + hw - 0.04, cy - hw, seat_h, cx + hw, cy + hw, back_h, seat_mat)
    elif facing == "+y":
        mesh_utils.add_box(bm, cx - hw, cy - hw, seat_h, cx + hw, cy - hw + 0.04, back_h, seat_mat)
    else:
        mesh_utils.add_box(bm, cx - hw, cy + hw - 0.04, seat_h, cx + hw, cy + hw, back_h, seat_mat)


# =============================================================================
# Core & Upgraded Existing Assets (13 meshes)
# =============================================================================

def _build_core_assets(mats: list[bpy.types.Material]) -> dict[str, bpy.types.Mesh]:
    assets: dict[str, bpy.types.Mesh] = {}

    # 1) Taisho solid-wood student desk & chair (EXACT original dimensions for seat extraction!)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.24, -0.36, 0.70, 0.24, 0.36, 0.75, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.21, -0.32, 0.56, 0.21, 0.32, 0.70, FM["furn_dark_wood"])
    for lx in (-0.22, 0.17):
        for ly in (-0.34, 0.29):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.05, ly + 0.05, 0.70, FM["furn_metal_leg"])
    mesh_utils.add_box(bm, -0.20, -0.33, 0.18, 0.20, -0.30, 0.22, FM["furn_metal_leg"])
    mesh_utils.add_box(bm, -0.20, 0.30, 0.18, 0.20, 0.33, 0.22, FM["furn_metal_leg"])
    mesh_utils.add_box(bm, -0.70, -0.21, 0.42, -0.30, 0.21, 0.46, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.72, -0.21, 0.46, -0.67, -0.17, 0.84, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.72, 0.17, 0.46, -0.67, 0.21, 0.84, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.72, -0.20, 0.68, -0.67, 0.20, 0.82, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.71, -0.20, 0.54, -0.68, 0.20, 0.62, FM["furn_desk_top"])
    for lx in (-0.70, -0.34):
        for ly in (-0.20, 0.16):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 0.42, FM["furn_metal_leg"])
    assets["student_desk"] = _finalize_asset("Asset_TaishoStudentDesk", bm, mats)

    # 2) Taisho teacher podium & chalkboard (EXACT +X frame coords x=[+0.14..+0.20] for flush wall mount!)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -1.25, -2.10, 0.0, 0.16, 2.10, 0.16, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.10, -1.90, 0.95, 0.17, 1.90, 2.30, FM["furn_blackboard"])
    mesh_utils.add_box(bm, 0.04, -1.96, 0.88, 0.20, 1.96, 0.96, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.07, -1.96, 2.28, 0.20, 1.96, 2.36, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.07, -1.96, 0.88, 0.20, -1.88, 2.36, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.07, 1.88, 0.88, 0.20, 1.96, 2.36, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.95, -0.68, 0.16, -0.28, 0.68, 1.06, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.99, -0.72, 1.04, -0.24, 0.72, 1.10, FM["furn_desk_top"])
    assets["podium"] = _finalize_asset("Asset_TaishoTeacherPodium", bm, mats)

    # 3) Office desk & upholstered chair (exact chair at x=-0.66 for seat extraction)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.40, -0.75, 0.72, 0.40, 0.75, 0.77, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.36, -0.72, 0.0, 0.36, -0.34, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.36, 0.34, 0.0, 0.36, 0.72, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.88, -0.26, 0.44, -0.44, 0.26, 0.49, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, -0.90, -0.26, 0.49, -0.84, 0.26, 0.96, FM["furn_fabric_blue"])
    mesh_utils.add_cylinder_z(bm, -0.66, 0.0, 0.0, 0.44, 0.04, 8, FM["furn_dark_wood"])
    assets["office_desk"] = _finalize_asset("Asset_OfficeDesk", bm, mats)

    # 4) Tall dark-oak library bookshelf with vintage book blocks (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.28, -0.95, 0.0, 0.28, -0.90, 2.05, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.28, 0.90, 0.0, 0.28, 0.95, 2.05, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.02, -0.90, 0.0, 0.02, 0.90, 2.05, FM["furn_dark_wood"])
    for idx, sh_z in enumerate((0.10, 0.50, 0.90, 1.30, 1.70, 2.00)):
        mesh_utils.add_box(bm, -0.28, -0.90, sh_z, 0.28, 0.90, sh_z + 0.04, FM["furn_dark_wood"])
        if sh_z < 1.95:
            bmat = FM["furn_book_accent"] if idx % 2 == 0 else FM["furn_fabric_blue"]
            mesh_utils.add_box(bm, -0.24, -0.82, sh_z + 0.04, -0.04, 0.82, sh_z + 0.30, bmat)
            mesh_utils.add_box(bm, 0.04, -0.82, sh_z + 0.04, 0.24, 0.82, sh_z + 0.30, FM["furn_book_accent"])
    assets["bookshelf"] = _finalize_asset("Asset_Bookshelf", bm, mats)

    # 5) UPGRADED Science lab bench: dark slate counter, recessed sink, brass faucet, glass beaker rack, 4 stools (3 mats)
    bm = bmesh.new()
    # Base cabinet
    mesh_utils.add_box(bm, -0.40, -1.04, 0.0, 0.40, 1.04, 0.78, FM["furn_dark_wood"])
    # Slate top split around recessed sink basin at y in [-0.94, -0.62]
    mesh_utils.add_box(bm, -0.45, -0.62, 0.78, 0.45, 1.10, 0.84, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.45, -1.10, 0.78, 0.45, -0.94, 0.84, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.45, -0.94, 0.78, -0.20, -0.62, 0.84, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, 0.20, -0.94, 0.78, 0.45, -0.62, 0.84, FM["furn_screen_dark"])
    # Recessed dark sink bottom & rim
    mesh_utils.add_box(bm, -0.20, -0.94, 0.72, 0.20, -0.62, 0.76, FM["furn_screen_dark"])
    # Brass swan-neck lab faucet
    mesh_utils.add_cylinder_z(bm, 0.0, -0.98, 0.84, 1.08, 0.018, 6, FM["brass_gold"])
    mesh_utils.add_box(bm, -0.02, -0.99, 1.05, 0.02, -0.84, 1.09, FM["brass_gold"])
    mesh_utils.add_cylinder_z(bm, 0.0, -0.85, 0.99, 1.06, 0.014, 6, FM["brass_gold"])
    # Miniature beaker rack & twin beakers
    mesh_utils.add_box(bm, -0.16, 0.45, 0.84, 0.16, 0.82, 0.87, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.16, 0.45, 0.87, 0.16, 0.49, 1.00, FM["furn_dark_wood"])
    mesh_utils.add_cylinder_z(bm, -0.06, 0.68, 0.87, 1.02, 0.042, 6, FM["brass_gold"])
    mesh_utils.add_cylinder_z(bm, 0.07, 0.70, 0.87, 1.05, 0.036, 6, FM["brass_gold"])
    # 4 wooden lab stools
    for sx in (-0.72, 0.72):
        for sy in (-0.55, 0.55):
            mesh_utils.add_cylinder_z(bm, sx, sy, 0.46, 0.50, 0.16, 8, FM["furn_dark_wood"])
            mesh_utils.add_cylinder_z(bm, sx, sy, 0.0, 0.46, 0.035, 6, FM["furn_screen_dark"])
    assets["lab_bench"] = _finalize_asset("Asset_LabBench", bm, mats)

    # 6) UPGRADED Open-lid Grand Piano + bench (~1.7m x 1.5m, bench at x=[-0.95..-0.62] for seat extraction!)
    bm = bmesh.new()
    # Front keyboard block (x in [-0.46..+0.02], y in [-0.74..+0.74])
    mesh_utils.add_box(bm, -0.46, -0.74, 0.66, 0.02, 0.74, 0.96, FM["furn_screen_dark"])
    # Stepped curved grand tail (narrowing along +x)
    mesh_utils.add_box(bm, 0.02, -0.72, 0.68, 0.48, 0.66, 0.96, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, 0.48, -0.66, 0.68, 0.84, 0.28, 0.96, FM["furn_screen_dark"])
    mesh_utils.add_cylinder_z(bm, 0.64, -0.22, 0.68, 0.96, 0.40, 10, FM["furn_screen_dark"])
    # White keybed + music desk
    mesh_utils.add_box(bm, -0.52, -0.66, 0.70, -0.34, 0.66, 0.76, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.46, -0.64, 0.76, -0.38, 0.64, 0.78, FM["furn_screen_dark"])
    _add_rot_box(bm, -0.22, 0.0, 1.07, 0.03, 0.76, 0.26, (0.0, -0.28, 0.0), FM["furn_screen_dark"])
    # Open grand piano lid propped at ~28 deg along +Y hinge + brass lid prop stick
    _add_rot_box(bm, 0.22, -0.02, 1.24, 1.16, 1.26, 0.035, (0.42, 0.0, 0.0), FM["furn_screen_dark"])
    _add_oriented_cylinder(bm, (0.18, -0.54, 0.96), (0.18, -0.40, 1.46), 0.012, 0.010, 6, FM["brass_gold"])
    # Three tapered legs + brass pedal lyre
    for lx, ly in ((-0.32, -0.62), (-0.32, 0.62), (0.68, -0.22)):
        mesh_utils.add_cylinder_z(bm, lx, ly, 0.0, 0.68, 0.045, 8, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.18, -0.18, 0.08, -0.12, 0.18, 0.14, FM["furn_screen_dark"])
    mesh_utils.add_cylinder_z(bm, -0.15, -0.10, 0.14, 0.68, 0.015, 6, FM["furn_screen_dark"])
    mesh_utils.add_cylinder_z(bm, -0.15, 0.10, 0.14, 0.68, 0.015, 6, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.25, -0.11, 0.06, -0.14, 0.11, 0.09, FM["brass_gold"])
    # Piano bench (exact seat position x=[-0.95..-0.62])
    mesh_utils.add_box(bm, -0.95, -0.38, 0.44, -0.62, 0.38, 0.50, FM["furn_screen_dark"])
    for lx in (-0.93, -0.67):
        for ly in (-0.35, 0.31):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 0.44, FM["furn_screen_dark"])
    assets["piano"] = _finalize_asset("Asset_GrandPiano", bm, mats)

    # 7) Classic Upright Piano + stool (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.32, -0.78, 0.0, 0.32, 0.78, 1.24, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.52, -0.74, 0.68, -0.32, 0.74, 0.76, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.50, -0.68, 0.74, -0.32, 0.68, 0.78, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.34, -0.12, 0.04, -0.24, 0.12, 0.08, FM["brass_gold"])
    mesh_utils.add_box(bm, -0.95, -0.36, 0.46, -0.62, 0.36, 0.51, FM["furn_screen_dark"])
    for lx in (-0.93, -0.66):
        for ly in (-0.33, 0.29):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 0.46, FM["furn_screen_dark"])
    assets["upright_piano"] = _finalize_asset("Asset_UprightPiano", bm, mats)

    # 8) UPGRADED WC Stall: twin wood partitions, front jamb + ajar door with brass latch + ceramic toilet & tank (3 mats)
    bm = bmesh.new()
    # Left & right stall partition walls
    mesh_utils.add_box(bm, -0.60, -0.55, 0.12, 0.60, -0.51, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.60, 0.51, 0.12, 0.60, 0.55, 1.95, FM["furn_dark_wood"])
    # Front side jamb pillars & top lintel rail
    mesh_utils.add_box(bm, -0.62, -0.55, 0.0, -0.56, -0.36, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.62, 0.36, 0.0, -0.56, 0.55, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.62, -0.55, 1.88, -0.56, 0.55, 1.95, FM["furn_dark_wood"])
    # Slightly ajar inward-swinging stall door (~16 deg) + brass latch handle
    _add_rot_box(bm, -0.50, -0.02, 1.00, 0.04, 0.70, 1.72, (0.0, 0.0, 0.28), FM["furn_dark_wood"])
    _add_rot_box(bm, -0.44, 0.28, 1.02, 0.07, 0.05, 0.10, (0.0, 0.0, 0.28), FM["brass_gold"])
    # Ceramic toilet base, bowl, seat & cistern tank
    mesh_utils.add_cylinder_z(bm, 0.24, 0.0, 0.0, 0.38, 0.17, 10, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.10, -0.20, 0.36, 0.44, 0.20, 0.42, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.38, -0.22, 0.42, 0.56, 0.22, 0.86, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.46, 0.18, 0.80, 0.50, 0.26, 0.83, FM["brass_gold"])
    assets["wc"] = _finalize_asset("Asset_WCStall", bm, mats)

    # 9) Taisho reception velvet sofa & dark oak tea table (2 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.45, -1.0, 0.08, 0.45, 1.0, 0.42, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, -0.45, -1.0, 0.42, -0.24, 1.0, 0.88, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, -0.45, -1.0, 0.42, 0.42, -0.84, 0.62, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, -0.45, 0.84, 0.42, 0.42, 1.0, 0.62, FM["furn_fabric_blue"])
    for lx in (-0.40, 0.36):
        for ly in (-0.94, 0.90):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.05, ly + 0.05, 0.08, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.85, -0.60, 0.36, 1.45, 0.60, 0.42, FM["furn_dark_wood"])
    for lx in (0.90, 1.35):
        for ly in (-0.55, 0.50):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.06, ly + 0.06, 0.36, FM["furn_dark_wood"])
    assets["sofa"] = _finalize_asset("Asset_SofaSet", bm, mats)

    # 10) UPGRADED Computer desk: monitor w/ glowing screen, keyboard, mouse, PC tower + swivel chair (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.35, -0.60, 0.72, 0.35, 0.60, 0.76, FM["furn_desk_top"])
    for lx in (-0.33, 0.29):
        for ly in (-0.58, 0.54):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 0.72, FM["furn_screen_dark"])
    # Beveled widescreen monitor + glowing panel facing -X
    mesh_utils.add_box(bm, 0.14, -0.28, 0.85, 0.19, 0.28, 1.18, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, 0.13, -0.25, 0.88, 0.145, 0.25, 1.15, FM["screen_glow"])
    mesh_utils.add_box(bm, 0.11, -0.06, 0.76, 0.20, 0.06, 0.85, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, 0.04, -0.14, 0.76, 0.24, 0.14, 0.78, FM["furn_screen_dark"])
    # Keyboard & mouse
    mesh_utils.add_box(bm, -0.22, -0.20, 0.76, -0.06, 0.16, 0.785, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.18, 0.22, 0.76, -0.08, 0.30, 0.79, FM["furn_screen_dark"])
    # Under-desk PC tower
    mesh_utils.add_box(bm, -0.22, 0.32, 0.02, 0.24, 0.52, 0.48, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.23, 0.38, 0.38, -0.215, 0.46, 0.42, FM["screen_glow"])
    # Chair (exact seat position x=-0.60 for seat extraction)
    mesh_utils.add_box(bm, -0.82, -0.24, 0.44, -0.38, 0.24, 0.49, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.84, -0.24, 0.49, -0.78, 0.24, 0.92, FM["furn_screen_dark"])
    mesh_utils.add_cylinder_z(bm, -0.60, 0.0, 0.05, 0.44, 0.035, 8, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.80, -0.04, 0.0, -0.40, 0.04, 0.05, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.64, -0.20, 0.0, -0.56, 0.20, 0.05, FM["furn_screen_dark"])
    assets["comp_desk"] = _finalize_asset("Asset_ComputerDesk", bm, mats)

    # 11) UPGRADED Shoe locker: open 3x6 wooden cubby grid with tiny white indoor shoes inside (3 mats)
    bm = bmesh.new()
    # Backboard, outer sides, bottom plinth, top cornice
    mesh_utils.add_box(bm, 0.18, -1.20, 0.0, 0.22, 1.20, 1.35, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.22, -1.20, 0.0, 0.22, -1.16, 1.35, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.22, 1.16, 0.0, 0.22, 1.20, 1.35, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.24, -1.22, 1.35, 0.24, 1.22, 1.40, FM["furn_dark_wood"])
    # 4 horizontal shelf boards (3 rows of cubbies)
    row_zs = (0.08, 0.50, 0.92, 1.32)
    for sz in row_zs:
        mesh_utils.add_box(bm, -0.22, -1.16, sz, 0.18, 1.16, sz + 0.03, FM["furn_desk_top"])
    # 5 interior vertical dividers (6 columns)
    for c in range(1, 6):
        vy = -1.16 + c * (2.32 / 6.0)
        mesh_utils.add_box(bm, -0.21, vy - 0.015, 0.11, 0.18, vy + 0.015, 1.32, FM["furn_desk_top"])
    # Tiny white indoor slippers (上履き) scattered inside cubbies
    col_w = 2.32 / 6.0
    for r_idx in range(3):
        sz = row_zs[r_idx] + 0.03
        for c_idx in range(6):
            if (r_idx * 5 + c_idx) % 2 == 1:
                continue
            cy = -1.16 + (c_idx + 0.5) * col_w
            mesh_utils.add_box(bm, -0.15, cy - 0.09, sz, 0.07, cy - 0.015, sz + 0.07, FM["furn_white_ceramic"])
            mesh_utils.add_box(bm, -0.15, cy + 0.015, sz, 0.07, cy + 0.09, sz + 0.07, FM["furn_white_ceramic"])
    assets["shoe_locker"] = _finalize_asset("Asset_ShoeLocker", bm, mats)

    # 12) Taisho milk-glass globe pendant lamp (EXACT mount z=0.0, globe center z=-0.76, bottom z=-0.88!)
    bm = bmesh.new()
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, -0.04, 0.0, 0.08, 10, FM["metal_steel_light"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, -0.60, -0.04, 0.014, 8, FM["metal_steel_light"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, -0.66, -0.58, 0.055, 10, FM["metal_steel_light"])
    _add_sphere(bm, 0.0, 0.0, -0.76, radius=0.12, subdivisions=2, mat_idx=FM["lamp_milk_glass"])
    assets["pendant_lamp"] = _finalize_asset(
        "Asset_TaishoPendantLamp", bm, mats, smooth_mat_indices=FM["lamp_milk_glass"]
    )

    # 13) Conference long dark-wood table & velvet chairs (2 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.65, -1.60, 0.72, 0.65, 1.60, 0.78, FM["furn_dark_wood"])
    for lx in (-0.55, 0.48):
        for ly in (-1.45, 1.38):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.08, ly + 0.08, 0.72, FM["furn_dark_wood"])
    for cy in (-1.0, 0.0, 1.0):
        for sx, sgn in ((-0.92, -1), (0.92, 1)):
            mesh_utils.add_box(bm, sx - 0.20, cy - 0.22, 0.44, sx + 0.20, cy + 0.22, 0.49, FM["furn_fabric_blue"])
            bx0 = sx + 0.16 if sgn > 0 else sx - 0.22
            mesh_utils.add_box(bm, bx0, cy - 0.22, 0.49, bx0 + 0.06, cy + 0.22, 0.88, FM["furn_fabric_blue"])
    assets["conference_table"] = _finalize_asset("Asset_ConferenceTable", bm, mats)

    return assets


# =============================================================================
# Tier 1: Infirmary, Tatami Room, Home-Ec, Admin, Restroom & Lounge (10 meshes)
# =============================================================================

def _build_tier1_assets(mats: list[bpy.types.Material]) -> dict[str, bpy.types.Mesh]:
    assets: dict[str, bpy.types.Mesh] = {}

    # 14) Infirmary sickbed with overhead U-rail & 3-side draped ivory curtains (3 mats)
    bm = bmesh.new()
    # White metal hospital bed frame, head/footboards & 4 legs
    mesh_utils.add_box(bm, -0.96, -0.46, 0.34, 0.96, 0.46, 0.42, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -0.98, -0.48, 0.0, -0.93, -0.43, 0.98, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -0.98, 0.43, 0.0, -0.93, 0.48, 0.98, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -0.98, -0.46, 0.90, -0.93, 0.46, 0.96, FM["metal_steel_light"])
    mesh_utils.add_box(bm, 0.93, -0.48, 0.0, 0.98, -0.43, 0.78, FM["metal_steel_light"])
    mesh_utils.add_box(bm, 0.93, 0.43, 0.0, 0.98, 0.48, 0.78, FM["metal_steel_light"])
    mesh_utils.add_box(bm, 0.93, -0.46, 0.72, 0.98, 0.46, 0.77, FM["metal_steel_light"])
    # Mattress, pillow & folded blanket
    mesh_utils.add_box(bm, -0.92, -0.44, 0.42, 0.92, 0.44, 0.58, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.84, -0.28, 0.58, -0.52, 0.28, 0.69, FM["curtain_white"])
    mesh_utils.add_box(bm, -0.35, -0.45, 0.56, 0.90, 0.45, 0.64, FM["furn_white_ceramic"])
    # Overhead U-frame curtain posts & top rail at z=2.12 (open on -Y side)
    for px, py in ((-1.02, -0.52), (-1.02, 0.52), (1.02, 0.52), (1.02, -0.52)):
        mesh_utils.add_cylinder_z(bm, px, py, 0.0, 2.15, 0.016, 6, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -1.03, 0.50, 2.11, 1.03, 0.53, 2.15, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -1.03, -0.52, 2.11, -1.00, 0.52, 2.15, FM["metal_steel_light"])
    mesh_utils.add_box(bm, 1.00, -0.52, 2.11, 1.03, 0.52, 2.15, FM["metal_steel_light"])
    # Tall pleated ivory curtains on +Y back, -X head, +X foot (open along -Y!)
    for i in range(5):
        cx = -0.82 + i * 0.41
        mesh_utils.add_box(bm, cx - 0.19, 0.48 + (i % 2) * 0.02, 0.22, cx + 0.19, 0.52 + (i % 2) * 0.02, 2.11, FM["curtain_white"])
    for i in range(3):
        cy = -0.32 + i * 0.32
        mesh_utils.add_box(bm, -1.03 + (i % 2) * 0.02, cy - 0.15, 0.22, -0.99 + (i % 2) * 0.02, cy + 0.15, 2.11, FM["curtain_white"])
        mesh_utils.add_box(bm, 0.99 - (i % 2) * 0.02, cy - 0.15, 0.22, 1.03 - (i % 2) * 0.02, cy + 0.15, 2.11, FM["curtain_white"])
    assets["sickbed"] = _finalize_asset("Asset_SickbedCurtain", bm, mats)

    # 15) White medical glass cabinet w/ shelves & bottles (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.55, -0.22, 0.0, 0.55, 0.22, 0.72, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.55, 0.17, 0.72, 0.55, 0.22, 1.85, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.55, -0.22, 0.72, -0.50, 0.22, 1.85, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.50, -0.22, 0.72, 0.55, 0.22, 1.85, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.55, -0.22, 1.80, 0.55, 0.22, 1.85, FM["furn_white_ceramic"])
    for sz in (1.02, 1.30, 1.56):
        mesh_utils.add_box(bm, -0.50, -0.18, sz, 0.50, 0.17, sz + 0.025, FM["furn_white_ceramic"])
        for bx in (-0.34, -0.12, 0.12, 0.34):
            mesh_utils.add_cylinder_z(bm, bx, 0.02, sz + 0.025, sz + 0.17, 0.035, 6, FM["vending_blue"])
    # Glass front doors
    mesh_utils.add_box(bm, -0.50, -0.21, 0.74, -0.02, -0.19, 1.79, FM["glass_window"])
    mesh_utils.add_box(bm, 0.02, -0.21, 0.74, 0.50, -0.19, 1.79, FM["glass_window"])
    assets["medicine_cabinet"] = _finalize_asset("Asset_MedicineCabinet", bm, mats)

    # 16) Clinic height/weight stadiometer scale (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.22, -0.22, 0.0, 0.22, 0.22, 0.09, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.17, -0.17, 0.09, 0.17, 0.17, 0.11, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.03, 0.13, 0.09, 0.03, 0.20, 1.95, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.10, -0.06, 1.58, 0.10, 0.16, 1.62, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.11, 0.08, 1.05, 0.11, 0.17, 1.15, FM["furn_white_ceramic"])
    assets["health_scale"] = _finalize_asset("Asset_HealthScale", bm, mats)

    # 17) Low lacquered Japanese chabudai (座卓), teapot, 4 cups & 4 zabuton cushions (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.62, -0.38, 0.31, 0.62, 0.38, 0.37, FM["furn_dark_wood"])
    for lx in (-0.56, 0.50):
        for ly in (-0.33, 0.27):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.06, ly + 0.06, 0.31, FM["furn_dark_wood"])
    # Teapot & 4 cups on tabletop
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.37, 0.47, 0.075, 8, FM["furn_white_ceramic"])
    for cx, cy in ((-0.34, -0.16), (-0.34, 0.16), (0.34, -0.16), (0.34, 0.16)):
        mesh_utils.add_cylinder_z(bm, cx, cy, 0.37, 0.43, 0.032, 6, FM["furn_white_ceramic"])
    # 4 square zabuton floor cushions
    for zx, zy in ((-0.34, -0.60), (0.34, -0.60), (-0.34, 0.60), (0.34, 0.60)):
        mesh_utils.add_box(bm, zx - 0.23, zy - 0.22, 0.0, zx + 0.23, zy + 0.22, 0.07, FM["furn_fabric_blue"])
    assets["tatami_table"] = _finalize_asset("Asset_TatamiTableSet", bm, mats)

    # 18) 3-panel folding lattice shoji screen (2 mats)
    bm = bmesh.new()
    for p_idx, (px, py, rot_z) in enumerate(((-0.57, 0.02, 0.22), (0.0, -0.02, -0.14), (0.57, 0.02, 0.22))):
        _add_rot_box(bm, px, py, 0.875, 0.58, 0.025, 1.75, (0.0, 0.0, rot_z), FM["furn_desk_top"])
        _add_rot_box(bm, px, py, 1.08, 0.50, 0.032, 1.24, (0.0, 0.0, rot_z), FM["curtain_white"])
        for hz in (0.76, 1.08, 1.40):
            _add_rot_box(bm, px, py, hz, 0.52, 0.036, 0.02, (0.0, 0.0, rot_z), FM["furn_desk_top"])
    assets["shoji_screen"] = _finalize_asset("Asset_ShojiScreen", bm, mats)

    # 19) Home-Ec kitchen island: stainless top, recessed sink, faucet, 2 stove burners, wood cabinets (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -1.06, -0.44, 0.0, 1.06, 0.44, 0.80, FM["furn_desk_top"])
    # Stainless countertop around recessed sink at x in [-0.88, -0.38]
    mesh_utils.add_box(bm, -0.38, -0.47, 0.80, 1.10, 0.47, 0.86, FM["stainless_steel"])
    mesh_utils.add_box(bm, -1.10, -0.47, 0.80, -0.88, 0.47, 0.86, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.88, -0.47, 0.80, -0.38, -0.24, 0.86, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.88, 0.24, 0.80, -0.38, 0.47, 0.86, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.88, -0.24, 0.74, -0.38, 0.24, 0.77, FM["stainless_steel"])
    # Faucet
    mesh_utils.add_cylinder_z(bm, -0.63, 0.30, 0.86, 1.08, 0.018, 8, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.65, 0.14, 1.05, -0.61, 0.31, 1.08, FM["stainless_steel"])
    # Twin dark gas stove burners on +X end
    mesh_utils.add_box(bm, 0.25, -0.32, 0.86, 0.95, 0.32, 0.89, FM["furn_screen_dark"])
    mesh_utils.add_cylinder_z(bm, 0.45, 0.0, 0.89, 0.915, 0.11, 10, FM["furn_screen_dark"])
    mesh_utils.add_cylinder_z(bm, 0.76, 0.0, 0.89, 0.915, 0.11, 10, FM["furn_screen_dark"])
    assets["kitchen_island"] = _finalize_asset("Asset_KitchenIsland", bm, mats)

    # 20) Cream/stainless double-door refrigerator (2 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.38, -0.34, 0.04, 0.38, 0.36, 1.82, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.37, -0.36, 0.74, 0.37, -0.33, 1.80, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.37, -0.36, 0.06, 0.37, -0.33, 0.71, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.31, -0.39, 1.04, -0.27, -0.35, 1.48, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.31, -0.39, 0.44, -0.27, -0.35, 0.64, FM["stainless_steel"])
    assets["fridge"] = _finalize_asset("Asset_Fridge", bm, mats)

    # 21) Principal mahogany executive desk w/ green blotter, brass lamp & leather chair (3 mats -> dark wood, green_felt, leather_brown)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.90, -0.47, 0.72, 0.90, 0.47, 0.78, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.85, -0.42, 0.0, -0.42, 0.42, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.42, -0.42, 0.0, 0.85, 0.42, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.42, 0.32, 0.06, 0.42, 0.42, 0.72, FM["furn_dark_wood"])
    # Emerald felt desk blotter + banker lamp shade
    mesh_utils.add_box(bm, -0.38, -0.28, 0.78, 0.38, 0.22, 0.795, FM["green_felt"])
    mesh_utils.add_cylinder_z(bm, 0.62, 0.22, 0.78, 1.02, 0.025, 8, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.50, 0.14, 1.00, 0.74, 0.30, 1.08, FM["green_felt"])
    # Plush brown leather executive swivel chair behind desk (-Y)
    mesh_utils.add_box(bm, -0.28, -0.92, 0.44, 0.28, -0.46, 0.52, FM["leather_brown"])
    mesh_utils.add_box(bm, -0.28, -0.96, 0.52, 0.28, -0.84, 1.02, FM["leather_brown"])
    mesh_utils.add_box(bm, -0.30, -0.86, 0.52, -0.24, -0.50, 0.68, FM["leather_brown"])
    mesh_utils.add_box(bm, 0.24, -0.86, 0.52, 0.30, -0.50, 0.68, FM["leather_brown"])
    mesh_utils.add_cylinder_z(bm, 0.0, -0.69, 0.04, 0.44, 0.04, 8, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.22, -0.73, 0.0, 0.22, -0.65, 0.05, FM["furn_dark_wood"])
    assets["executive_desk"] = _finalize_asset("Asset_ExecutiveDesk", bm, mats)

    # 22) Restroom double ceramic basin counter + chrome faucets + wide wall mirror (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.80, -0.25, 0.68, 0.80, 0.25, 0.80, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.76, -0.20, 0.0, -0.70, 0.20, 0.68, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.70, -0.20, 0.0, 0.76, 0.20, 0.68, FM["furn_white_ceramic"])
    for bx in (-0.42, 0.42):
        mesh_utils.add_cylinder_z(bm, bx, 0.0, 0.78, 0.85, 0.20, 10, FM["furn_white_ceramic"])
        mesh_utils.add_cylinder_z(bm, bx, 0.18, 0.80, 0.96, 0.016, 6, FM["stainless_steel"])
        mesh_utils.add_box(bm, bx - 0.015, 0.06, 0.93, bx + 0.015, 0.19, 0.96, FM["stainless_steel"])
    # Framed mirror above counter against +Y back wall
    mesh_utils.add_box(bm, -0.78, 0.21, 1.05, 0.78, 0.25, 1.85, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.74, 0.195, 1.09, 0.74, 0.215, 1.81, FM["mirror_chrome"])
    assets["wc_sink"] = _finalize_asset("Asset_WCSinkMirror", bm, mats)

    # 23) Cozy round wooden lounge/discussion table + 4 chairs (2 mats)
    bm = bmesh.new()
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.70, 0.74, 0.56, 12, FM["furn_desk_top"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.04, 0.70, 0.055, 8, FM["furn_dark_wood"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.0, 0.04, 0.28, 10, FM["furn_dark_wood"])
    _add_simple_chair(bm, -0.68, 0.0, "+x", FM["furn_desk_top"], FM["furn_dark_wood"], back_h=0.78, seat_w=0.36)
    _add_simple_chair(bm, 0.68, 0.0, "-x", FM["furn_desk_top"], FM["furn_dark_wood"], back_h=0.78, seat_w=0.36)
    _add_simple_chair(bm, 0.0, -0.68, "+y", FM["furn_desk_top"], FM["furn_dark_wood"], back_h=0.78, seat_w=0.36)
    _add_simple_chair(bm, 0.0, 0.68, "-y", FM["furn_desk_top"], FM["furn_dark_wood"], back_h=0.78, seat_w=0.36)
    assets["lounge_table"] = _finalize_asset("Asset_LoungeTableSet", bm, mats)

    return assets


# =============================================================================
# Tier 2: Music, Culture, Arts, Science & Specialty Clubs (21 meshes)
# =============================================================================

def _build_tier2_assets(mats: list[bpy.types.Material]) -> dict[str, bpy.types.Mesh]:
    assets: dict[str, bpy.types.Mesh] = {}

    # 24) Drum kit: bass drum, snare, 2 toms, 2 brass cymbals on stands, drum stool (3 mats)
    bm = bmesh.new()
    # Bass drum lying horizontally along Y axis
    _add_oriented_cylinder(bm, (0.0, -0.18, 0.30), (0.0, 0.24, 0.30), 0.28, 0.28, 10, FM["vending_red"])
    # Rack tom + floor tom + snare drum
    mesh_utils.add_cylinder_z(bm, -0.22, 0.05, 0.66, 0.88, 0.14, 8, FM["vending_red"])
    mesh_utils.add_cylinder_z(bm, 0.48, -0.08, 0.34, 0.72, 0.18, 8, FM["vending_red"])
    mesh_utils.add_cylinder_z(bm, -0.34, -0.26, 0.56, 0.70, 0.16, 8, FM["vending_red"])
    # Chrome stands & snare legs
    mesh_utils.add_cylinder_z(bm, -0.34, -0.26, 0.0, 0.56, 0.018, 5, FM["stainless_steel"])
    mesh_utils.add_cylinder_z(bm, 0.48, -0.08, 0.0, 0.34, 0.018, 5, FM["stainless_steel"])
    mesh_utils.add_cylinder_z(bm, -0.66, 0.12, 0.0, 1.18, 0.016, 5, FM["stainless_steel"])
    mesh_utils.add_cylinder_z(bm, 0.66, 0.22, 0.0, 1.24, 0.016, 5, FM["stainless_steel"])
    # Twin brass cymbals
    mesh_utils.add_cylinder_z(bm, -0.66, 0.12, 1.16, 1.19, 0.21, 8, FM["brass_gold"])
    mesh_utils.add_cylinder_z(bm, 0.66, 0.22, 1.22, 1.25, 0.24, 8, FM["brass_gold"])
    # Drummer throne stool at -Y
    mesh_utils.add_cylinder_z(bm, 0.0, -0.58, 0.46, 0.52, 0.16, 8, FM["vending_red"])
    mesh_utils.add_cylinder_z(bm, 0.0, -0.58, 0.0, 0.46, 0.025, 5, FM["stainless_steel"])
    assets["drum_kit"] = _finalize_asset("Asset_DrumKit", bm, mats)

    # 25) Twin speaker cabinet + guitar amp head w/ brass control faceplate (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.40, -0.21, 0.0, 0.40, 0.21, 0.96, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.36, -0.22, 0.06, 0.36, -0.20, 0.90, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, -0.38, -0.19, 0.96, 0.38, 0.19, 1.35, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.34, -0.205, 1.00, 0.34, -0.185, 1.12, FM["brass_gold"])
    for kx in (-0.24, -0.12, 0.0, 0.12, 0.24):
        mesh_utils.add_cylinder_z(bm, kx, -0.21, 1.04, 1.08, 0.018, 6, FM["furn_screen_dark"])
    assets["amp_stack"] = _finalize_asset("Asset_AmpStack", bm, mats)

    # 26) A-frame guitar stand holding red electric guitar/bass (3 mats)
    bm = bmesh.new()
    # A-frame steel stand
    _add_oriented_cylinder(bm, (-0.18, -0.16, 0.0), (-0.10, 0.02, 0.46), 0.014, 0.014, 6, FM["furn_screen_dark"])
    _add_oriented_cylinder(bm, (0.18, -0.16, 0.0), (0.10, 0.02, 0.46), 0.014, 0.014, 6, FM["furn_screen_dark"])
    _add_oriented_cylinder(bm, (-0.18, 0.16, 0.0), (-0.10, 0.02, 0.46), 0.014, 0.014, 6, FM["furn_screen_dark"])
    _add_oriented_cylinder(bm, (0.18, 0.16, 0.0), (0.10, 0.02, 0.46), 0.014, 0.014, 6, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.19, -0.18, 0.02, 0.19, -0.14, 0.05, FM["furn_screen_dark"])
    # Stylized tilted red electric guitar body + maple neck + headstock
    _add_rot_box(bm, 0.0, -0.02, 0.34, 0.32, 0.055, 0.42, (-0.18, 0.0, 0.0), FM["vending_red"])
    _add_rot_box(bm, 0.0, -0.05, 0.34, 0.14, 0.015, 0.24, (-0.18, 0.0, 0.0), FM["furn_white_ceramic"])
    _add_rot_box(bm, 0.0, 0.05, 0.78, 0.055, 0.03, 0.52, (-0.18, 0.0, 0.0), FM["furn_white_ceramic"])
    _add_rot_box(bm, 0.02, 0.11, 1.07, 0.085, 0.028, 0.14, (-0.18, 0.0, 0.0), FM["vending_red"])
    assets["guitar_stand"] = _finalize_asset("Asset_GuitarStand", bm, mats)

    # 27) Music stand + golden brass saxophone/violin silhouette (3 mats)
    bm = bmesh.new()
    # Tripod music stand
    mesh_utils.add_cylinder_z(bm, -0.14, 0.0, 0.06, 1.02, 0.014, 6, FM["furn_screen_dark"])
    for ang in (0.0, 2.094, 4.188):
        _add_oriented_cylinder(
            bm, (-0.14, 0.0, 0.16), (-0.14 + 0.18 * math.cos(ang), 0.18 * math.sin(ang), 0.0),
            0.012, 0.012, 6, FM["furn_screen_dark"],
        )
    _add_rot_box(bm, -0.14, 0.0, 1.12, 0.42, 0.025, 0.30, (0.55, 0.0, 0.0), FM["furn_screen_dark"])
    _add_rot_box(bm, -0.14, -0.02, 1.13, 0.34, 0.015, 0.24, (0.55, 0.0, 0.0), FM["furn_white_ceramic"])
    # Brass saxophone on companion stand
    mesh_utils.add_cylinder_z(bm, 0.18, 0.0, 0.0, 0.44, 0.015, 6, FM["furn_screen_dark"])
    mesh_utils.add_cylinder_z(bm, 0.18, 0.0, 0.0, 0.04, 0.12, 8, FM["furn_screen_dark"])
    _add_oriented_cylinder(bm, (0.18, 0.0, 0.34), (0.16, 0.04, 0.88), 0.035, 0.018, 8, FM["brass_gold"])
    _add_oriented_cylinder(bm, (0.18, 0.0, 0.34), (0.24, -0.06, 0.56), 0.032, 0.072, 8, FM["brass_gold"])
    assets["brass_stand"] = _finalize_asset("Asset_BrassStand", bm, mats)

    # 28) X-stand electric synth keyboard w/ black/white key strip (3 mats)
    bm = bmesh.new()
    for sx in (-0.42, 0.42):
        _add_oriented_cylinder(bm, (sx, -0.22, 0.0), (sx, 0.18, 0.74), 0.018, 0.018, 6, FM["furn_screen_dark"])
        _add_oriented_cylinder(bm, (sx, 0.22, 0.0), (sx, -0.18, 0.74), 0.018, 0.018, 6, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.44, -0.02, 0.35, 0.44, 0.02, 0.39, FM["furn_screen_dark"])
    # Synth body + white keybed + dark upper panel
    mesh_utils.add_box(bm, -0.64, -0.21, 0.74, 0.64, 0.21, 0.84, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.58, -0.22, 0.77, 0.58, -0.04, 0.85, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.56, -0.12, 0.845, 0.56, -0.05, 0.865, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.20, 0.04, 0.84, 0.20, 0.14, 0.855, FM["screen_glow"])
    assets["keyboard_stand"] = _finalize_asset("Asset_KeyboardStand", bm, mats)

    # 29) Literature-club vintage tea table w/ teapot, cups, cake stand & 4 chairs (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.56, -0.38, 0.70, 0.56, 0.38, 0.74, FM["furn_desk_top"])
    for lx in (-0.52, 0.47):
        for ly in (-0.34, 0.29):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.05, ly + 0.05, 0.70, FM["furn_dark_wood"])
    # Tiered cake stand, teapot & cups
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.74, 0.94, 0.015, 5, FM["furn_white_ceramic"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.78, 0.80, 0.13, 8, FM["furn_white_ceramic"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.89, 0.91, 0.09, 8, FM["furn_white_ceramic"])
    mesh_utils.add_cylinder_z(bm, -0.28, 0.08, 0.74, 0.85, 0.065, 6, FM["furn_white_ceramic"])
    for cx, cy in ((-0.36, -0.18), (0.36, -0.18), (-0.36, 0.18), (0.36, 0.18)):
        mesh_utils.add_box(bm, cx - 0.028, cy - 0.028, 0.74, cx + 0.028, cy + 0.028, 0.80, FM["furn_white_ceramic"])
    # 4 vintage wooden chairs around table
    _add_simple_chair(bm, -0.28, -0.56, "+y", FM["furn_desk_top"], FM["furn_dark_wood"], back_h=0.82, seat_w=0.35)
    _add_simple_chair(bm, 0.28, -0.56, "+y", FM["furn_desk_top"], FM["furn_dark_wood"], back_h=0.82, seat_w=0.35)
    _add_simple_chair(bm, -0.28, 0.56, "-y", FM["furn_desk_top"], FM["furn_dark_wood"], back_h=0.82, seat_w=0.35)
    _add_simple_chair(bm, 0.28, 0.56, "-y", FM["furn_desk_top"], FM["furn_dark_wood"], back_h=0.82, seat_w=0.35)
    assets["tea_table"] = _finalize_asset("Asset_TeaTableSet", bm, mats)

    # 30) Gaming club TV + retro-to-PS5 Pro console media shelf (3 mats)
    bm = bmesh.new()
    # Low media console cabinet
    mesh_utils.add_box(bm, -0.75, -0.25, 0.0, 0.75, 0.25, 0.06, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.75, -0.25, 0.34, 0.75, 0.25, 0.38, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.75, -0.25, 0.64, 0.75, 0.25, 0.68, FM["furn_screen_dark"])
    for sx in (-0.75, -0.02, 0.71):
        mesh_utils.add_box(bm, sx, -0.25, 0.06, sx + 0.04, 0.25, 0.64, FM["furn_screen_dark"])
    # Large wide screen TV on top
    mesh_utils.add_box(bm, -0.62, -0.04, 0.80, 0.62, 0.06, 1.55, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.58, -0.055, 0.84, 0.58, -0.035, 1.51, FM["screen_glow"])
    mesh_utils.add_box(bm, -0.22, -0.10, 0.68, 0.22, 0.12, 0.80, FM["furn_screen_dark"])
    # Vertical white PS5 Pro tower beside TV + retro console & cartridge rows inside shelves
    mesh_utils.add_box(bm, 0.64, -0.12, 0.68, 0.74, 0.14, 1.08, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.62, -0.16, 0.38, -0.16, 0.16, 0.48, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.10, -0.16, 0.38, 0.62, 0.16, 0.54, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.62, -0.14, 0.06, -0.10, 0.16, 0.26, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.10, -0.14, 0.06, 0.62, 0.16, 0.26, FM["screen_glow"])
    assets["console_shelf"] = _finalize_asset("Asset_ConsoleShelf", bm, mats)

    # 31) Shogi / Go / TCG game table w/ raised center board & 4 stools (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.48, -0.48, 0.70, 0.48, 0.48, 0.74, FM["furn_dark_wood"])
    for lx in (-0.44, 0.39):
        for ly in (-0.44, 0.39):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.05, ly + 0.05, 0.70, FM["furn_dark_wood"])
    # Center wooden board (将棋盤 / 碁盤) + card/piece blocks
    mesh_utils.add_box(bm, -0.22, -0.22, 0.74, 0.22, 0.22, 0.79, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.38, -0.12, 0.74, -0.28, 0.12, 0.76, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.28, -0.12, 0.74, 0.38, 0.12, 0.76, FM["furn_white_ceramic"])
    # 4 compact stools around table
    for sx, sy in ((-0.54, 0.0), (0.54, 0.0), (0.0, -0.54), (0.0, 0.54)):
        mesh_utils.add_cylinder_z(bm, sx, sy, 0.42, 0.46, 0.15, 8, FM["furn_desk_top"])
        mesh_utils.add_cylinder_z(bm, sx, sy, 0.0, 0.42, 0.032, 6, FM["furn_dark_wood"])
    assets["game_table"] = _finalize_asset("Asset_GameTable", bm, mats)

    # 32) Wooden A-frame painter's easel holding a framed canvas (3 mats)
    bm = bmesh.new()
    _add_oriented_cylinder(bm, (-0.30, -0.24, 0.0), (-0.04, 0.06, 1.72), 0.022, 0.020, 6, FM["furn_desk_top"])
    _add_oriented_cylinder(bm, (0.30, -0.24, 0.0), (0.04, 0.06, 1.72), 0.022, 0.020, 6, FM["furn_desk_top"])
    _add_oriented_cylinder(bm, (0.0, 0.30, 0.0), (0.0, 0.06, 1.66), 0.022, 0.020, 6, FM["furn_desk_top"])
    # Canvas support tray
    mesh_utils.add_box(bm, -0.34, -0.22, 0.76, 0.34, -0.12, 0.80, FM["furn_dark_wood"])
    # Framed leaning canvas
    _add_rot_box(bm, 0.0, -0.10, 1.18, 0.64, 0.04, 0.80, (0.18, 0.0, 0.0), FM["furn_dark_wood"])
    _add_rot_box(bm, 0.0, -0.115, 1.18, 0.56, 0.025, 0.72, (0.18, 0.0, 0.0), FM["curtain_white"])
    assets["easel"] = _finalize_asset("Asset_EaselCanvas", bm, mats)

    # 33) Studio cinema camera on tripod + matte box (3 mats)
    bm = bmesh.new()
    for ang in (0.0, 2.094, 4.188):
        _add_oriented_cylinder(
            bm, (0.0, 0.0, 1.24), (0.32 * math.cos(ang), 0.32 * math.sin(ang), 0.0),
            0.018, 0.014, 6, FM["furn_screen_dark"],
        )
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 1.18, 1.30, 0.055, 8, FM["stainless_steel"])
    # Cinema camera body, top handle, lens barrel & rectangular matte box facing -Y
    mesh_utils.add_box(bm, -0.11, -0.14, 1.30, 0.11, 0.22, 1.50, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.04, -0.08, 1.50, 0.04, 0.16, 1.55, FM["stainless_steel"])
    _add_oriented_cylinder(bm, (0.0, -0.14, 1.40), (0.0, -0.28, 1.40), 0.058, 0.068, 10, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.10, -0.34, 1.31, 0.10, -0.26, 1.49, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.04, -0.345, 1.36, 0.04, -0.335, 1.44, FM["screen_glow"])
    assets["camera_tripod"] = _finalize_asset("Asset_CameraTripod", bm, mats)

    # 34) 3-tier cedar flower/seedling shelf loaded with terracotta pots & green leaves (3 mats)
    bm = bmesh.new()
    for lx in (-0.73, 0.69):
        for ly in (-0.25, 0.21):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 1.65, FM["furn_desk_top"])
    for sz in (0.18, 0.70, 1.22):
        mesh_utils.add_box(bm, -0.74, -0.26, sz, 0.74, 0.26, sz + 0.035, FM["furn_desk_top"])
        for px in (-0.46, 0.0, 0.46):
            mesh_utils.add_cylinder_z(bm, px, 0.0, sz + 0.035, sz + 0.19, 0.085, 6, FM["terracotta_pot"])
            mesh_utils.add_cylinder_z(bm, px, 0.0, sz + 0.19, sz + 0.35, 0.12, 6, FM["plant_leaf"])
    assets["plant_shelf"] = _finalize_asset("Asset_PlantShelf", bm, mats)

    # 35) Military club wooden sand-table w/ contoured emerald terrain & map markers (3 mats)
    bm = bmesh.new()
    for lx in (-0.98, 0.90):
        for ly in (-0.58, 0.50):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.08, ly + 0.08, 0.68, FM["furn_dark_wood"])
    # Wooden sandbox frame
    mesh_utils.add_box(bm, -1.05, -0.65, 0.68, 1.05, 0.65, 0.80, FM["furn_dark_wood"])
    # Emerald terrain base + stepped contour hills
    mesh_utils.add_box(bm, -0.97, -0.57, 0.78, 0.97, 0.57, 0.82, FM["green_felt"])
    mesh_utils.add_box(bm, -0.78, -0.40, 0.82, -0.15, 0.28, 0.88, FM["green_felt"])
    mesh_utils.add_box(bm, -0.62, -0.22, 0.88, -0.32, 0.10, 0.94, FM["green_felt"])
    mesh_utils.add_box(bm, 0.25, -0.35, 0.82, 0.82, 0.35, 0.87, FM["green_felt"])
    # Red tactical flags / miniature markers
    for mx, my, mz in ((-0.46, -0.05, 0.94), (0.52, 0.05, 0.87), (0.05, -0.25, 0.82), (0.15, 0.30, 0.82)):
        mesh_utils.add_cylinder_z(bm, mx, my, mz, mz + 0.12, 0.012, 6, FM["vending_red"])
        mesh_utils.add_box(bm, mx, my - 0.01, mz + 0.08, mx + 0.06, my + 0.01, mz + 0.12, FM["vending_red"])
    assets["tactical_table"] = _finalize_asset("Asset_TacticalTable", bm, mats)

    # 36) Purple velvet draped round divination table w/ glowing crystal ball, tarot & brass candlesticks (3 mats)
    bm = bmesh.new()
    # Draped round table skirt
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.04, 0.76, 0.64, 12, FM["velvet_purple"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.74, 0.78, 0.67, 12, FM["velvet_purple"])
    # Brass crystal pedestal & glowing crystal ball
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.78, 0.84, 0.08, 8, FM["brass_gold"])
    _add_sphere(bm, 0.0, 0.0, 0.94, radius=0.11, subdivisions=2, mat_idx=FM["screen_glow"])
    # Twin brass candlesticks
    for cx in (-0.36, 0.36):
        mesh_utils.add_cylinder_z(bm, cx, 0.16, 0.78, 0.81, 0.055, 8, FM["brass_gold"])
        mesh_utils.add_cylinder_z(bm, cx, 0.16, 0.81, 0.97, 0.018, 6, FM["brass_gold"])
    # Tarot card fan on front edge
    for dx, rz in ((-0.16, -0.25), (0.0, 0.0), (0.16, 0.25)):
        _add_rot_box(bm, dx, -0.36, 0.79, 0.09, 0.14, 0.012, (0.0, 0.0, rz), FM["brass_gold"])
    assets["magic_table"] = _finalize_asset(
        "Asset_MagicTable", bm, mats, smooth_mat_indices=FM["screen_glow"]
    )

    # 37) Rolling steel garment rack with colorful hanging stage costumes (3 mats)
    bm = bmesh.new()
    # Base rolling bars + upright posts + top hanger rod
    mesh_utils.add_box(bm, -0.72, -0.24, 0.04, -0.68, 0.24, 0.08, FM["stainless_steel"])
    mesh_utils.add_box(bm, 0.68, -0.24, 0.04, 0.72, 0.24, 0.08, FM["stainless_steel"])
    mesh_utils.add_box(bm, -0.70, -0.02, 0.06, 0.70, 0.02, 0.09, FM["stainless_steel"])
    mesh_utils.add_cylinder_z(bm, -0.70, 0.0, 0.08, 1.70, 0.018, 6, FM["stainless_steel"])
    mesh_utils.add_cylinder_z(bm, 0.70, 0.0, 0.08, 1.70, 0.018, 6, FM["stainless_steel"])
    _add_oriented_cylinder(bm, (-0.72, 0.0, 1.68), (0.72, 0.0, 1.68), 0.018, 0.018, 6, FM["stainless_steel"])
    # Hanging stage robes & period costumes (alternating velvet purple & crimson red)
    for i, gx in enumerate((-0.52, -0.31, -0.10, 0.11, 0.32, 0.52)):
        cmat = FM["velvet_purple"] if i % 2 == 0 else FM["vending_red"]
        h_bot = 0.44 if i % 3 == 0 else 0.58
        mesh_utils.add_box(bm, gx - 0.075, -0.20, h_bot, gx + 0.075, 0.20, 1.56, cmat)
    assets["costume_rack"] = _finalize_asset("Asset_CostumeRack", bm, mats)

    # 38) Stage / film studio tripod spotlight lamp (3 mats)
    bm = bmesh.new()
    for ang in (0.0, 2.094, 4.188):
        _add_oriented_cylinder(
            bm, (0.0, 0.0, 0.42), (0.29 * math.cos(ang), 0.29 * math.sin(ang), 0.0),
            0.016, 0.014, 6, FM["furn_screen_dark"],
        )
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.35, 1.68, 0.018, 8, FM["furn_screen_dark"])
    # Lamp yoke & cylindrical Fresnel spotlight head tilted slightly downward
    mesh_utils.add_box(bm, -0.14, -0.02, 1.68, 0.14, 0.02, 1.72, FM["furn_screen_dark"])
    _add_oriented_cylinder(bm, (0.0, 0.12, 1.84), (0.0, -0.16, 1.74), 0.11, 0.13, 10, FM["furn_screen_dark"])
    _add_oriented_cylinder(bm, (0.0, -0.15, 1.745), (0.0, -0.175, 1.735), 0.10, 0.10, 10, FM["lamp_milk_glass"])
    # Barn-door flaps
    _add_rot_box(bm, -0.14, -0.20, 1.74, 0.02, 0.12, 0.18, (0.0, 0.0, 0.45), FM["furn_screen_dark"])
    _add_rot_box(bm, 0.14, -0.20, 1.74, 0.02, 0.12, 0.18, (0.0, 0.0, -0.45), FM["furn_screen_dark"])
    assets["spotlight"] = _finalize_asset("Asset_SpotlightStand", bm, mats)

    # 39) Library quiet study carrel w/ 3-side privacy dividers, iconic green banker lamp & chair (3 mats)
    bm = bmesh.new()
    # Desk surface + 3 privacy walls + upper book shelf
    mesh_utils.add_box(bm, -0.52, -0.36, 0.72, 0.52, 0.36, 0.76, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.52, -0.36, 0.0, -0.48, 0.36, 1.28, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.48, -0.36, 0.0, 0.52, 0.36, 1.28, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.52, 0.32, 0.0, 0.52, 0.36, 1.28, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.48, 0.10, 1.06, 0.48, 0.32, 1.09, FM["furn_dark_wood"])
    # Classic brass & emerald-glass banker lamp
    mesh_utils.add_cylinder_z(bm, -0.26, 0.16, 0.76, 0.79, 0.065, 8, FM["brass_gold"])
    mesh_utils.add_cylinder_z(bm, -0.26, 0.16, 0.79, 0.98, 0.015, 6, FM["brass_gold"])
    mesh_utils.add_box(bm, -0.36, 0.09, 0.96, -0.16, 0.23, 1.04, FM["green_felt"])
    # Study chair tucked at -Y
    _add_simple_chair(bm, 0.0, -0.46, "+y", FM["furn_dark_wood"], FM["furn_dark_wood"], back_h=0.84, seat_w=0.38)
    assets["study_carrel"] = _finalize_asset("Asset_StudyCarrel", bm, mats)

    # 40) Taisho wood-and-glass exhibition display case w/ velvet pad & antique artifact inside (3 mats)
    bm = bmesh.new()
    # Lower wooden plinth
    mesh_utils.add_box(bm, -0.68, -0.34, 0.0, 0.68, 0.34, 0.74, FM["furn_dark_wood"])
    # Corner timber stiles & top frame cap
    for lx in (-0.68, 0.64):
        for ly in (-0.34, 0.30):
            mesh_utils.add_box(bm, lx, ly, 0.74, lx + 0.04, ly + 0.04, 1.22, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.68, -0.34, 1.18, 0.68, 0.34, 1.22, FM["furn_dark_wood"])
    # Glass vitrine enclosure
    mesh_utils.add_box(bm, -0.65, -0.32, 0.75, 0.65, 0.32, 1.18, FM["glass_window"])
    # Velvet display cushion & golden trophy / antique chalice inside
    mesh_utils.add_box(bm, -0.48, -0.20, 0.74, 0.48, 0.20, 0.79, FM["furn_dark_wood"])
    mesh_utils.add_cylinder_z(bm, -0.20, 0.0, 0.79, 0.90, 0.05, 8, FM["brass_gold"])
    mesh_utils.add_cylinder_z(bm, -0.20, 0.0, 0.90, 1.08, 0.09, 10, FM["brass_gold"])
    mesh_utils.add_box(bm, 0.08, -0.12, 0.79, 0.38, 0.12, 0.87, FM["brass_gold"])
    assets["display_case"] = _finalize_asset("Asset_DisplayCase", bm, mats)

    # 41) Audio broadcast mixing desk w/ faders, twin mic arms, glowing monitor & chair (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.92, -0.42, 0.72, 0.92, 0.42, 0.77, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.88, -0.38, 0.0, -0.82, 0.38, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.82, -0.38, 0.0, 0.88, 0.38, 0.72, FM["furn_dark_wood"])
    # Sloped mixing console deck
    _add_rot_box(bm, -0.22, -0.02, 0.83, 0.82, 0.44, 0.10, (0.24, 0.0, 0.0), FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.56, 0.08, 0.87, 0.12, 0.16, 0.90, FM["screen_glow"])
    # Glowing broadcast monitor on +X side
    mesh_utils.add_box(bm, 0.30, 0.16, 0.86, 0.82, 0.21, 1.15, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, 0.33, 0.15, 0.89, 0.79, 0.165, 1.12, FM["screen_glow"])
    mesh_utils.add_box(bm, 0.52, 0.14, 0.77, 0.60, 0.22, 0.86, FM["furn_screen_dark"])
    # Twin articulated broadcast microphone boom arms
    for mx in (-0.64, 0.18):
        _add_oriented_cylinder(bm, (mx, 0.30, 0.77), (mx, 0.18, 1.12), 0.014, 0.014, 6, FM["furn_screen_dark"])
        _add_oriented_cylinder(bm, (mx, 0.18, 1.12), (mx, -0.06, 1.04), 0.012, 0.012, 6, FM["furn_screen_dark"])
        _add_sphere(bm, mx, -0.08, 1.03, radius=0.038, subdivisions=1, mat_idx=FM["furn_screen_dark"])
    # Operator chair
    _add_simple_chair(bm, -0.10, -0.58, "+y", FM["furn_screen_dark"], FM["furn_screen_dark"], back_h=0.92, seat_w=0.42)
    assets["broadcast_desk"] = _finalize_asset("Asset_BroadcastDesk", bm, mats)

    # 42) 4-column classroom / staff metal-and-wood locker bank (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.80, -0.22, 0.0, 0.80, 0.22, 1.85, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.80, -0.23, 1.82, 0.80, 0.23, 1.85, FM["furn_dark_wood"])
    for c in range(4):
        dx0 = -0.78 + c * 0.395
        dx1 = dx0 + 0.375
        mesh_utils.add_box(bm, dx0, -0.235, 0.06, dx1, -0.215, 1.79, FM["metal_steel_light"])
        mesh_utils.add_box(bm, dx1 - 0.06, -0.25, 0.92, dx1 - 0.035, -0.23, 1.06, FM["furn_dark_wood"])
    assets["locker_bank"] = _finalize_asset("Asset_LockerBank", bm, mats)

    # 43) 4-tier heavy storage rack stocked with boxes & equipment bins (3 mats)
    bm = bmesh.new()
    for lx in (-0.79, 0.75):
        for ly in (-0.27, 0.23):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 1.95, FM["metal_steel_light"])
    for idx, sz in enumerate((0.12, 0.64, 1.16, 1.68)):
        mesh_utils.add_box(bm, -0.78, -0.26, sz, 0.78, 0.26, sz + 0.03, FM["metal_steel_light"])
        # Stacked cardboard & plastic storage boxes
        b1 = FM["cork_board"] if idx % 2 == 0 else FM["vending_blue"]
        b2 = FM["vending_blue"] if idx % 2 == 0 else FM["cork_board"]
        mesh_utils.add_box(bm, -0.70, -0.20, sz + 0.03, -0.24, 0.20, sz + 0.34, b1)
        mesh_utils.add_box(bm, -0.18, -0.20, sz + 0.03, 0.24, 0.18, sz + 0.30, b2)
        mesh_utils.add_box(bm, 0.30, -0.18, sz + 0.03, 0.70, 0.20, sz + 0.36, b1)
    assets["storage_shelf"] = _finalize_asset("Asset_StorageShelf", bm, mats)

    # 44) Electrical switchgear / boiler control cabinet w/ gauges & conduit pipes (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.74, -0.30, 0.0, 0.74, 0.30, 1.88, FM["roof_membrane"])
    # Twin recessed panel doors
    mesh_utils.add_box(bm, -0.70, -0.32, 0.10, -0.02, -0.29, 1.80, FM["metal_steel_light"])
    mesh_utils.add_box(bm, 0.02, -0.32, 0.10, 0.70, -0.29, 1.80, FM["metal_steel_light"])
    # Analog gauge dials & red warning breaker handle
    for gx in (-0.50, -0.24, 0.24, 0.50):
        mesh_utils.add_box(bm, gx - 0.07, -0.335, 1.38, gx + 0.07, -0.315, 1.52, FM["roof_membrane"])
    mesh_utils.add_box(bm, -0.14, -0.34, 1.02, -0.06, -0.31, 1.18, FM["vending_red"])
    mesh_utils.add_box(bm, 0.06, -0.34, 1.02, 0.14, -0.31, 1.18, FM["vending_red"])
    # Top steel conduit pipes
    for px in (-0.48, -0.16, 0.16, 0.48):
        mesh_utils.add_cylinder_z(bm, px, 0.08, 1.88, 2.05, 0.032, 8, FM["metal_steel_light"])
    assets["machine_panel"] = _finalize_asset("Asset_MachinePanel", bm, mats)

    return assets


# =============================================================================
# Tier 3: Corridors, Canteen, Observatory, Secret Props, Wall Decor & Rooftop (20 meshes)
# =============================================================================

def _build_vending_bmesh(body_mat: int) -> bmesh.types.BMesh:
    """Shared Japanese beverage vending machine geometry (red or blue enamel, 3 mats)."""
    bm = bmesh.new()
    # Main enamel cabinet
    mesh_utils.add_box(bm, -0.56, -0.34, 0.04, 0.56, 0.36, 1.84, body_mat)
    # 4 base leveling feet
    for lx in (-0.50, 0.44):
        for ly in (-0.30, 0.28):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.06, ly + 0.06, 0.04, FM["furn_white_ceramic"])
    # Backlit upper beverage display window on -Y face
    mesh_utils.add_box(bm, -0.48, -0.36, 0.92, 0.48, -0.33, 1.72, FM["screen_glow"])
    # 3 shelves + stylized drink cans/bottles inside display window
    for sz in (1.02, 1.26, 1.50):
        mesh_utils.add_box(bm, -0.46, -0.368, sz - 0.02, 0.46, -0.35, sz, FM["furn_white_ceramic"])
        for bx in (-0.36, -0.18, 0.0, 0.18, 0.36):
            mesh_utils.add_box(
                bm, bx - 0.035, -0.368, sz, bx + 0.035, -0.34, sz + 0.13,
                body_mat if bx < 0 else FM["furn_white_ceramic"],
            )
    # Coin slot / selection bar & lower pickup chute
    mesh_utils.add_box(bm, 0.26, -0.365, 0.62, 0.46, -0.335, 0.86, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.44, -0.365, 0.18, 0.24, -0.33, 0.48, FM["furn_white_ceramic"])
    return bm


def _build_tier3_assets(mats: list[bpy.types.Material]) -> dict[str, bpy.types.Mesh]:
    assets: dict[str, bpy.types.Mesh] = {}

    # 45-46) Classic Japanese red & blue drinks vending machines (3 mats each)
    assets["vending_machine"] = _finalize_asset(
        "Asset_VendingMachine", _build_vending_bmesh(FM["vending_red"]), mats
    )
    assets["vending_blue"] = _finalize_asset(
        "Asset_VendingMachineBlue", _build_vending_bmesh(FM["vending_blue"]), mats
    )

    # 47) Japanese school corridor tile/stainless hand-washing trough (手洗い場, 2 mats)
    bm = bmesh.new()
    # Ceramic tiled side legs & backsplash trough
    mesh_utils.add_box(bm, -0.96, -0.22, 0.0, -0.82, 0.22, 0.62, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.82, -0.22, 0.0, 0.96, 0.22, 0.62, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -1.00, -0.25, 0.62, 1.00, 0.25, 0.72, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -1.00, -0.25, 0.72, 1.00, -0.19, 0.86, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -1.00, 0.19, 0.72, 1.00, 0.25, 0.96, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -1.00, -0.25, 0.72, -0.94, 0.25, 0.86, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.94, -0.25, 0.72, 1.00, 0.25, 0.86, FM["furn_white_ceramic"])
    # Stainless trough liner & 4 brass/chrome spigots
    mesh_utils.add_box(bm, -0.94, -0.19, 0.70, 0.94, 0.19, 0.74, FM["stainless_steel"])
    for fx in (-0.66, -0.22, 0.22, 0.66):
        mesh_utils.add_cylinder_z(bm, fx, 0.16, 0.84, 0.98, 0.015, 6, FM["stainless_steel"])
        mesh_utils.add_box(bm, fx - 0.015, 0.04, 0.94, fx + 0.015, 0.17, 0.97, FM["stainless_steel"])
    assets["corridor_sink"] = _finalize_asset("Asset_CorridorSink", bm, mats)

    # 48) Canteen wooden-front stainless-top serving counter w/ glass sneeze guard & warm trays (3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -1.38, -0.42, 0.0, 1.38, 0.42, 0.82, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -1.40, -0.45, 0.82, 1.40, 0.45, 0.88, FM["stainless_steel"])
    # Tray slide rail along -Y customer front
    mesh_utils.add_box(bm, -1.36, -0.52, 0.74, 1.36, -0.42, 0.78, FM["stainless_steel"])
    # 4 warm stainless hotel chafing trays on counter
    for tx in (-0.96, -0.32, 0.32, 0.96):
        mesh_utils.add_box(bm, tx - 0.24, -0.22, 0.88, tx + 0.24, 0.22, 0.95, FM["stainless_steel"])
    # Stainless stanchions & glass sneeze guard canopy
    for sx in (-1.34, 0.0, 1.34):
        mesh_utils.add_cylinder_z(bm, sx, -0.32, 0.88, 1.38, 0.018, 6, FM["stainless_steel"])
    mesh_utils.add_box(bm, -1.36, -0.34, 0.96, 1.36, -0.31, 1.36, FM["glass_window"])
    mesh_utils.add_box(bm, -1.36, -0.34, 1.35, 1.36, 0.02, 1.38, FM["glass_window"])
    assets["canteen_counter"] = _finalize_asset("Asset_CanteenCounter", bm, mats)

    # 49) Canteen long wood dining table + twin full-length benches (2 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -1.05, -0.40, 0.70, 1.05, 0.40, 0.75, FM["furn_desk_top"])
    for lx in (-0.94, 0.86):
        mesh_utils.add_box(bm, lx, -0.36, 0.0, lx + 0.08, 0.36, 0.70, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.90, -0.04, 0.16, 0.90, 0.04, 0.22, FM["furn_dark_wood"])
    # Twin full-length benches along -Y and +Y
    for by in (-0.60, 0.60):
        mesh_utils.add_box(bm, -1.00, by - 0.13, 0.42, 1.00, by + 0.13, 0.46, FM["furn_desk_top"])
        for lx in (-0.88, 0.82):
            mesh_utils.add_box(bm, lx, by - 0.11, 0.0, lx + 0.06, by + 0.11, 0.42, FM["furn_dark_wood"])
    assets["dining_table"] = _finalize_asset("Asset_DiningTableSet", bm, mats)

    # 50) Museum 2F secret corner cart: rolling cart + microwave + projector + white vertical PS5 tower (3 mats)
    bm = bmesh.new()
    # Metal rolling AV cart frame (3 shelves)
    for lx in (-0.36, 0.32):
        for ly in (-0.28, 0.24):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 0.88, FM["furn_screen_dark"])
    for sz in (0.12, 0.50, 0.86):
        mesh_utils.add_box(bm, -0.37, -0.29, sz, 0.37, 0.29, sz + 0.03, FM["furn_screen_dark"])
    # Microwave oven on middle shelf
    mesh_utils.add_box(bm, -0.32, -0.22, 0.53, 0.14, 0.20, 0.82, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.29, -0.23, 0.57, 0.02, -0.21, 0.78, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, 0.05, -0.23, 0.68, 0.12, -0.21, 0.75, FM["screen_glow"])
    # White vertical PS5 console tower on bottom-right / top-right
    mesh_utils.add_box(bm, 0.20, -0.14, 0.15, 0.31, 0.14, 0.50, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.23, -0.15, 0.18, 0.28, 0.15, 0.48, FM["furn_screen_dark"])
    # Cinema projector on top shelf facing -Y
    mesh_utils.add_box(bm, -0.24, -0.18, 0.89, 0.20, 0.18, 1.06, FM["furn_white_ceramic"])
    _add_oriented_cylinder(bm, (-0.08, -0.18, 0.98), (-0.08, -0.26, 0.98), 0.05, 0.055, 8, FM["screen_glow"])
    assets["projector_rig"] = _finalize_asset("Asset_ProjectorRig", bm, mats)

    # 51) Observatory heavy equatorial stone/brass pier + tilted white & brass astronomical refractor (3 mats)
    bm = bmesh.new()
    # Heavy stone observatory plinth & tapered column (embedded 2cm at base for zero Z-fighting)
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, -0.02, 0.24, 0.72, 16, FM["ext_wall_accent"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.22, 1.38, 0.26, 16, FM["ext_wall_accent"])
    # Equatorial brass mount head & counterweight shaft
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 1.36, 1.62, 0.18, 14, FM["brass_gold"])
    _add_oriented_cylinder(bm, (0.0, -0.04, 1.56), (0.0, 0.36, 1.28), 0.03, 0.03, 8, FM["brass_gold"])
    _add_oriented_cylinder(bm, (0.0, 0.24, 1.36), (0.0, 0.34, 1.29), 0.12, 0.12, 12, FM["brass_gold"])
    # Long white astronomical refractor tube aimed skyward (~42 deg toward -Y/+Z)
    _add_oriented_cylinder(bm, (0.0, 0.54, 1.24), (0.0, -0.82, 2.48), 0.13, 0.15, 16, FM["furn_white_ceramic"])
    # Brass objective dew shield, eyepiece focuser & finder scope
    _add_oriented_cylinder(bm, (0.0, -0.78, 2.44), (0.0, -0.94, 2.58), 0.16, 0.165, 16, FM["brass_gold"])
    _add_oriented_cylinder(bm, (0.0, 0.52, 1.26), (0.0, 0.72, 1.08), 0.065, 0.045, 12, FM["brass_gold"])
    _add_oriented_cylinder(bm, (0.18, 0.18, 1.72), (0.18, -0.36, 2.22), 0.035, 0.042, 10, FM["brass_gold"])
    # Smooth shading on curved cylinder side quads (keep flat end caps crisp!)
    for f in bm.faces:
        f.smooth = (len(f.verts) == 4)
    assets["telescope"] = _finalize_asset("Asset_ObservatoryTelescope", bm, mats)

    # 52) Cute brass-and-cream cleaning robot Dustie·Kelovasah w/ cyan visor, antenna & mop bumper (3 mats)
    bm = bmesh.new()
    # Low circular mop bumper skirt
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.0, 0.12, 0.28, 14, FM["brass_gold"])
    # Cream cylindrical body & domed head
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.12, 0.62, 0.22, 14, FM["furn_white_ceramic"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.58, 0.64, 0.23, 14, FM["brass_gold"])
    _add_sphere(bm, 0.0, 0.0, 0.64, radius=0.20, subdivisions=2, mat_idx=FM["furn_white_ceramic"], scale_z=0.78)
    # Glowing cyan visor band & cute stubby brass ears/arms
    mesh_utils.add_box(bm, -0.14, -0.22, 0.63, 0.14, -0.14, 0.72, FM["screen_glow"])
    mesh_utils.add_cylinder_z(bm, -0.24, 0.0, 0.34, 0.52, 0.045, 8, FM["brass_gold"])
    mesh_utils.add_cylinder_z(bm, 0.24, 0.0, 0.34, 0.52, 0.045, 8, FM["brass_gold"])
    # Top antenna & glowing bobble
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.78, 0.89, 0.012, 6, FM["brass_gold"])
    _add_sphere(bm, 0.0, 0.0, 0.90, radius=0.028, subdivisions=1, mat_idx=FM["screen_glow"])
    assets["dustie_robot"] = _finalize_asset(
        "Asset_DustieRobot", bm, mats, smooth_mat_indices=(FM["furn_white_ceramic"], FM["screen_glow"])
    )

    # 53) Yellow/wood A-frame floor warning sign "不要让机器人上二楼" (3 mats)
    bm = bmesh.new()
    _add_rot_box(bm, 0.0, -0.11, 0.36, 0.44, 0.03, 0.72, (-0.28, 0.0, 0.0), FM["brass_gold"])
    _add_rot_box(bm, 0.0, 0.11, 0.36, 0.44, 0.03, 0.72, (0.28, 0.0, 0.0), FM["brass_gold"])
    # Warning icon placards on both faces
    _add_rot_box(bm, 0.0, -0.13, 0.42, 0.30, 0.015, 0.34, (-0.28, 0.0, 0.0), FM["furn_white_ceramic"])
    _add_rot_box(bm, 0.0, 0.13, 0.42, 0.30, 0.015, 0.34, (0.28, 0.0, 0.0), FM["furn_white_ceramic"])
    _add_rot_box(bm, 0.0, -0.14, 0.46, 0.16, 0.012, 0.16, (-0.28, 0.0, 0.0), FM["vending_red"])
    _add_rot_box(bm, 0.0, 0.14, 0.46, 0.16, 0.012, 0.16, (0.28, 0.0, 0.0), FM["vending_red"])
    assets["warning_sign"] = _finalize_asset("Asset_WarningSign", bm, mats)

    # 54) Split indoor AC unit (wall-mounted: back at y=0, extends +y, centered at z=0; 2 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.48, 0.0, -0.15, 0.48, 0.24, 0.15, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.42, 0.22, -0.13, 0.42, 0.25, -0.05, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.40, 0.23, -0.11, 0.40, 0.255, -0.09, FM["furn_white_ceramic"])
    assets["wall_ac"] = _finalize_asset("Asset_WallAC", bm, mats)

    # 55) Cast-iron ribbed Tohoku winter radiator (base z=0; 2 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.52, -0.03, 0.12, 0.52, 0.03, 0.16, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -0.52, -0.03, 0.58, 0.52, 0.03, 0.62, FM["metal_steel_light"])
    for i in range(11):
        rx = -0.50 + i * 0.10
        z_bot = 0.0 if i in (0, 10) else 0.08
        mesh_utils.add_box(bm, rx - 0.028, -0.075, z_bot, rx + 0.028, 0.075, 0.68, FM["metal_steel_light"])
    # Brass shutoff valve wheel on +X end
    mesh_utils.add_cylinder_z(bm, 0.55, 0.0, 0.55, 0.64, 0.028, 8, FM["brass_gold"])
    assets["radiator"] = _finalize_asset("Asset_Radiator", bm, mats)

    # 56) Round wooden/white school wall clock (centered at z=0, back at y=0, extends +y; 3 mats)
    bm = bmesh.new()
    _add_oriented_cylinder(bm, (0.0, 0.0, 0.0), (0.0, 0.07, 0.0), 0.18, 0.18, 16, FM["furn_dark_wood"])
    _add_oriented_cylinder(bm, (0.0, 0.065, 0.0), (0.0, 0.078, 0.0), 0.15, 0.15, 16, FM["furn_white_ceramic"])
    # Clock hands
    mesh_utils.add_box(bm, -0.01, 0.076, -0.01, 0.01, 0.085, 0.11, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.01, 0.076, -0.01, 0.09, 0.085, 0.01, FM["furn_screen_dark"])
    assets["wall_clock"] = _finalize_asset("Asset_WallClock", bm, mats)

    # 57) Pleated ivory window curtain drape panel (base z=0; 2 mats)
    bm = bmesh.new()
    # Curtain rod stub at top
    _add_oriented_cylinder(bm, (-0.24, 0.0, 1.83), (0.24, 0.0, 1.83), 0.014, 0.014, 6, FM["furn_dark_wood"])
    # 5 gentle vertical pleats
    for i in range(5):
        px = -0.18 + i * 0.09
        y_off = 0.025 if i % 2 == 0 else -0.025
        mesh_utils.add_box(bm, px - 0.042, y_off - 0.028, 0.0, px + 0.042, y_off + 0.028, 1.82, FM["curtain_white"])
    assets["curtain_panel"] = _finalize_asset("Asset_CurtainPanel", bm, mats)

    # 58) Red Japanese corridor fire hydrant cabinet w/ small alarm lamp (back at y=0, extends +y, base z=0; 3 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.32, 0.0, 0.0, 0.32, 0.15, 1.15, FM["vending_red"])
    mesh_utils.add_box(bm, -0.26, 0.145, 0.08, 0.26, 0.165, 0.78, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.24, 0.15, 0.12, 0.24, 0.17, 0.74, FM["vending_red"])
    # Alarm bell plate & glowing red indicator dome on upper panel
    _add_oriented_cylinder(bm, (-0.12, 0.15, 0.96), (-0.12, 0.18, 0.96), 0.065, 0.065, 10, FM["furn_white_ceramic"])
    _add_sphere(bm, 0.14, 0.16, 0.98, radius=0.042, subdivisions=1, mat_idx=FM["lamp_milk_glass"])
    assets["fire_hydrant"] = _finalize_asset("Asset_FireHydrant", bm, mats)

    # 59) Wooden-framed cork bulletin / confession notice board w/ pinned notes (back y=0, extends +y, centered z=0; 3 mats)
    bm = bmesh.new()
    # Timber perimeter frame
    mesh_utils.add_box(bm, -0.90, 0.0, -0.575, 0.90, 0.07, -0.515, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.90, 0.0, 0.515, 0.90, 0.07, 0.575, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.90, 0.0, -0.515, -0.84, 0.07, 0.515, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.84, 0.0, -0.515, 0.90, 0.07, 0.515, FM["furn_dark_wood"])
    # Cork backing surface
    mesh_utils.add_box(bm, -0.84, 0.01, -0.515, 0.84, 0.05, 0.515, FM["cork_board"])
    # Pinned pastel/ivory school notices & confession cards
    for nx, nz, nw, nh in (
        (-0.62, 0.18, 0.26, 0.34), (-0.28, 0.22, 0.22, 0.28), (0.04, 0.14, 0.30, 0.36),
        (0.42, 0.20, 0.24, 0.30), (0.68, 0.16, 0.18, 0.24), (-0.54, -0.22, 0.28, 0.26),
        (-0.14, -0.24, 0.24, 0.30), (0.24, -0.22, 0.22, 0.26), (0.56, -0.20, 0.26, 0.28),
    ):
        mesh_utils.add_box(
            bm, nx - nw * 0.5, 0.05, nz - nh * 0.5, nx + nw * 0.5, 0.068, nz + nh * 0.5, FM["curtain_white"]
        )
    assets["notice_board"] = _finalize_asset("Asset_NoticeBoard", bm, mats)

    # 60) Open notebook + stacked textbooks + pencil case for desk tops (base z=0; 3 mats)
    bm = bmesh.new()
    # Open ivory notebook on left
    mesh_utils.add_box(bm, -0.22, -0.14, 0.0, -0.02, 0.12, 0.016, FM["furn_white_ceramic"])
    # Stacked textbooks on right
    mesh_utils.add_box(bm, 0.03, -0.12, 0.0, 0.21, 0.13, 0.036, FM["furn_book_accent"])
    _add_rot_box(bm, 0.12, 0.01, 0.056, 0.17, 0.23, 0.032, (0.0, 0.0, 0.14), FM["furn_fabric_blue"])
    # Small pencil case at top edge
    mesh_utils.add_box(bm, -0.18, 0.12, 0.0, 0.02, 0.16, 0.034, FM["furn_book_accent"])
    assets["desk_books"] = _finalize_asset("Asset_DeskBooks", bm, mats)

    # 61) Terracotta pot + multi-cluster leafy indoor plant (base z=0; 3 mats)
    bm = bmesh.new()
    _add_oriented_cylinder(bm, (0.0, 0.0, 0.0), (0.0, 0.0, 0.34), 0.14, 0.19, 10, FM["terracotta_pot"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.31, 0.36, 0.205, 10, FM["terracotta_pot"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, 0.34, 0.56, 0.025, 6, FM["furn_dark_wood"])
    # Multi-cluster foliage crown
    for cx, cy, cz, r in (
        (0.0, 0.0, 0.72, 0.20), (-0.12, 0.08, 0.58, 0.14), (0.12, -0.07, 0.60, 0.14),
        (0.06, 0.11, 0.80, 0.13), (-0.08, -0.10, 0.76, 0.13),
    ):
        _add_sphere(bm, cx, cy, cz, radius=r, subdivisions=1, mat_idx=FM["plant_leaf"], scale_z=0.88)
    assets["potted_plant"] = _finalize_asset("Asset_PottedPlant", bm, mats)

    # 62) Tall wooden-framed studio practice mirror for Drama Club (back y=0, extends +y, base z=0; 2 mats)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -1.10, 0.0, 0.0, 1.10, 0.07, 0.08, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -1.10, 0.0, 1.87, 1.10, 0.07, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -1.10, 0.0, 0.08, -1.02, 0.07, 1.87, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 1.02, 0.0, 0.08, 1.10, 0.07, 1.87, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -1.02, 0.02, 0.08, 1.02, 0.06, 1.87, FM["mirror_chrome"])
    assets["wall_mirror"] = _finalize_asset("Asset_WallMirror", bm, mats)

    # 63) Classic Taisho timber & wrought-iron rest bench (base z=0; 2 mats)
    bm = bmesh.new()
    # 3 timber seat slats
    for sy in (-0.18, 0.0, 0.18):
        mesh_utils.add_box(bm, -0.80, sy - 0.07, 0.42, 0.80, sy + 0.07, 0.46, FM["furn_desk_top"])
    # Wrought-iron end frames & under-seat tie bar
    for lx in (-0.70, 0.64):
        mesh_utils.add_box(bm, lx, -0.23, 0.0, lx + 0.06, -0.17, 0.42, FM["furn_screen_dark"])
        mesh_utils.add_box(bm, lx, 0.17, 0.0, lx + 0.06, 0.23, 0.42, FM["furn_screen_dark"])
        mesh_utils.add_box(bm, lx, -0.22, 0.36, lx + 0.06, 0.22, 0.42, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.66, -0.025, 0.16, 0.66, 0.025, 0.20, FM["furn_screen_dark"])
    assets["bench"] = _finalize_asset("Asset_StandingBench", bm, mats)

    # 64) Iconic Japanese school elevated rooftop water tank on steel legs (base z=0; 3 mats)
    bm = bmesh.new()
    # 6 steel support legs + horizontal tie beams + cross-bracing
    for lx in (-1.15, 0.0, 1.15):
        for ly in (-0.82, 0.82):
            mesh_utils.add_box(bm, lx - 0.06, ly - 0.06, 0.0, lx + 0.06, ly + 0.06, 1.15, FM["roof_membrane"])
    mesh_utils.add_box(bm, -1.25, -0.92, 1.05, 1.25, 0.92, 1.18, FM["roof_membrane"])
    mesh_utils.add_box(bm, -1.20, -0.84, 0.42, 1.20, -0.78, 0.48, FM["roof_membrane"])
    mesh_utils.add_box(bm, -1.20, 0.78, 0.42, 1.20, 0.84, 0.48, FM["roof_membrane"])
    # Ribbed FRP / painted steel rectangular water cistern
    mesh_utils.add_box(bm, -1.28, -0.96, 1.18, 1.28, 0.96, 2.75, FM["furn_white_ceramic"])
    for rx in (-0.64, 0.0, 0.64):
        mesh_utils.add_box(bm, rx - 0.03, -0.99, 1.18, rx + 0.03, 0.99, 2.77, FM["metal_steel_light"])
    # Top inspection hatch + maintenance ladder on +X side + outlet downpipe
    mesh_utils.add_cylinder_z(bm, -0.60, 0.0, 2.75, 2.85, 0.24, 10, FM["metal_steel_light"])
    mesh_utils.add_cylinder_z(bm, 0.90, -0.55, 0.0, 1.20, 0.075, 8, FM["metal_steel_light"])
    for ly in (-0.22, 0.22):
        mesh_utils.add_cylinder_z(bm, 1.30, ly, 0.0, 2.82, 0.02, 6, FM["roof_membrane"])
    for rz in (0.35, 0.85, 1.35, 1.85, 2.35):
        mesh_utils.add_box(bm, 1.28, -0.22, rz, 1.32, 0.22, rz + 0.03, FM["roof_membrane"])
    assets["water_tank"] = _finalize_asset("Asset_WaterTank", bm, mats)

    return assets


# =============================================================================
# Public Catalog Entry Point
# =============================================================================

def build_all_furniture_assets(
    mats: list[bpy.types.Material] | dict[str, bpy.types.Material],
) -> dict[str, bpy.types.Mesh]:
    """Create and return all modular GPU-instanced `Asset_*` meshes.

    Parameters
    ----------
    mats:
        Either a list aligned 1:1 with `FMAT_KEYS` or a `dict[str, bpy.types.Material]`
        keyed by material names in `FMAT_KEYS`.
    """
    if isinstance(mats, dict):
        mat_list = [mats[k] for k in FMAT_KEYS]
    else:
        mat_list = list(mats)

    assets: dict[str, bpy.types.Mesh] = {}
    assets.update(_build_core_assets(mat_list))
    assets.update(_build_tier1_assets(mat_list))
    assets.update(_build_tier2_assets(mat_list))
    assets.update(_build_tier3_assets(mat_list))
    return assets
