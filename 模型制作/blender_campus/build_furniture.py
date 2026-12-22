"""Stage 4A: Taisho-era solid-wood school furniture & vintage milk-glass pendant lamps (LOD 3).

Phase 1 Decoration Architecture:
- Fixed (non-decoratable) rooms receive tailored permanent furniture (lab benches, bookshelves,
  WC stalls with washbasins, utility racks, lockers, reception/principal/office sets, 12-seat
  meeting tables, infirmary/lounge curtained beds, broadcast computer terminal, tatami tea table
  & folding screen).
- Open (decoratable) rooms are intentionally left clear of floor furniture (keeping only room
  architecture, doors, windows, and ceiling pendant lamps) so players can furnish them freely.
"""

import math
from typing import Iterable

import bmesh
import bpy
import numpy as np

from . import asset_catalog
from . import config
from . import lamp_plan
from . import mesh_utils
from . import room_registry


FMAT_KEYS = [
    "furn_desk_top",      # 0  Aged solid chestnut wood
    "furn_dark_wood",     # 1  Dark lacquered Taisho wood
    "furn_metal_leg",     # 2  Solid dark timber / iron frame
    "furn_blackboard",    # 3  Deep green wooden-framed chalkboard
    "furn_fabric_blue",   # 4  Vintage Taisho burgundy/navy upholstery
    "furn_white_ceramic", # 5  Porcelain ceramic / crisp white linen
    "furn_book_accent",   # 6  Leather-bound book volumes
    "furn_screen_dark",   # 7  Dark slate / monitor / piano lacquer
    "metal_steel_light",  # 8  Antique brass / painted steel
    "lamp_milk_glass",    # 9  Warm glowing Taisho opal glass globe
    "mirror_silver",      # 10 Bright silvered bathroom mirror glass
]
FM = {k: i for i, k in enumerate(FMAT_KEYS)}


def _make_asset(name: str, bm: bmesh.types.BMesh, mats: list, smooth_mat_idx: int | None = None) -> bpy.types.Mesh:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh_utils.apply_box_uvs(bm, uv_scale=0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth_mat_idx is not None:
        mesh.polygons.foreach_set("use_smooth", [p.material_index == smooth_mat_idx for p in mesh.polygons])
    for mat in mats:
        mesh.materials.append(mat)
    return mesh


def _add_chair(bm: bmesh.types.BMesh, cx: float, cy: float, facing_angle: float, upholstery: bool = True) -> None:
    """Add a simple chair centered at (cx, cy) facing `facing_angle` (0 = +X, pi/2 = +Y, pi = -X, -pi/2 = -Y)."""
    ca = math.cos(facing_angle)
    sa = math.sin(facing_angle)

    def add_rot_box(lx0: float, ly0: float, z0: float, lx1: float, ly1: float, z1: float, mat_idx: int) -> None:
        # Rotate corners around (cx, cy)
        pts = [
            (lx0, ly0), (lx1, ly0), (lx1, ly1), (lx0, ly1),
        ]
        verts_bot = []
        verts_top = []
        for px, py in pts:
            wx = cx + px * ca - py * sa
            wy = cy + px * sa + py * ca
            verts_bot.append(bm.verts.new((wx, wy, z0)))
            verts_top.append(bm.verts.new((wx, wy, z1)))
        faces = [
            (verts_bot[0], verts_bot[3], verts_bot[2], verts_bot[1]),
            (verts_top[0], verts_top[1], verts_top[2], verts_top[3]),
            (verts_bot[0], verts_bot[1], verts_top[1], verts_top[0]),
            (verts_bot[1], verts_bot[2], verts_top[2], verts_top[1]),
            (verts_bot[2], verts_bot[3], verts_top[3], verts_top[2]),
            (verts_bot[3], verts_bot[0], verts_top[0], verts_top[3]),
        ]
        for fverts in faces:
            try:
                f = bm.faces.new(fverts)
                f.material_index = mat_idx
            except ValueError:
                pass

    seat_mat = FM["furn_fabric_blue"] if upholstery else FM["furn_desk_top"]
    # Seat cushion
    add_rot_box(-0.21, -0.22, 0.43, 0.21, 0.22, 0.48, seat_mat)
    # Backrest at local -X (behind seated person who faces +X)
    add_rot_box(-0.22, -0.22, 0.48, -0.17, 0.22, 0.90, seat_mat)
    # 4 sturdy legs
    for lx in (-0.19, 0.15):
        for ly in (-0.20, 0.16):
            add_rot_box(lx, ly, 0.0, lx + 0.04, ly + 0.04, 0.43, FM["furn_dark_wood"])


def _build_asset_library(mat_lib: dict[str, bpy.types.Material]) -> dict[str, bpy.types.Mesh]:
    # Ensure bright silvered mirror material exists for WC mirrors
    if "mirror_silver" not in mat_lib:
        m_mir = bpy.data.materials.get("Mat_mirror_silver") or bpy.data.materials.new("Mat_mirror_silver")
        m_mir.use_nodes = True
        bsdf = next((n for n in m_mir.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is not None:
            bsdf.inputs["Base Color"].default_value = (0.84, 0.88, 0.91, 1.0)
            bsdf.inputs["Metallic"].default_value = 0.92
            bsdf.inputs["Roughness"].default_value = 0.04
        mat_lib["mirror_silver"] = m_mir
    mats = [mat_lib[k] for k in FMAT_KEYS]
    assets: dict[str, bpy.types.Mesh] = {}

    # 1) Wall-flush Taisho Chalkboard + Raised Rostrum + Walkthrough Lectern
    # Origin sits at East wall inner face (x1 - 0.14):
    # - Chalkboard flush against East wall (x = -0.06..+0.02)
    # - Lectern at x = -1.66..-1.04 -> 0.98m clean walkable gap between board and lectern!
    bm = bmesh.new()
    # Raised timber rostrum platform
    mesh_utils.add_box(bm, -1.78, -2.15, 0.0, 0.02, 2.15, 0.14, FM["furn_dark_wood"])
    # Chalkboard flush on wall + dark wood frame + chalk tray
    mesh_utils.add_box(bm, -0.06, -1.90, 0.96, 0.02, 1.90, 2.30, FM["furn_blackboard"])
    mesh_utils.add_box(bm, -0.11, -1.96, 0.89, 0.02, 1.96, 0.96, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.08, -1.96, 2.28, 0.02, 1.96, 2.36, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.08, -1.96, 0.89, 0.02, -1.88, 2.36, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.08, 1.88, 0.89, 0.02, 1.96, 2.36, FM["furn_dark_wood"])
    # Solid-wood teacher lectern with generous walk-behind aisle
    mesh_utils.add_box(bm, -1.62, -0.58, 0.14, -1.06, 0.58, 1.04, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -1.66, -0.62, 1.02, -1.02, 0.62, 1.08, FM["furn_desk_top"])
    assets["teacher_podium"] = _make_asset("Asset_TaishoTeacherPodium", bm, mats)

    # 2) Taisho milk-glass globe pendant lamp
    bm = bmesh.new()
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, -0.04, 0.0, 0.08, 12, FM["metal_steel_light"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, -0.58, -0.04, 0.014, 8, FM["metal_steel_light"])
    mesh_utils.add_cylinder_z(bm, 0.0, 0.0, -0.64, -0.56, 0.06, 12, FM["metal_steel_light"])
    ret = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.17)
    for v in ret["verts"]:
        v.co.z -= 0.76
    for v in ret["verts"]:
        for f in v.link_faces:
            f.material_index = FM["lamp_milk_glass"]
    assets["pendant_lamp"] = _make_asset("Asset_TaishoPendantLamp", bm, mats, smooth_mat_idx=FM["lamp_milk_glass"])

    # 3) Science / Home-Ec lab table (black slate top + timber base + 4 stools)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.45, -1.10, 0.78, 0.45, 1.10, 0.84, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.40, -1.04, 0.0, 0.40, 1.04, 0.78, FM["furn_dark_wood"])
    for sx in (-0.72, 0.72):
        for sy in (-0.55, 0.55):
            mesh_utils.add_cylinder_z(bm, sx, sy, 0.46, 0.50, 0.16, 10, FM["furn_desk_top"])
            mesh_utils.add_cylinder_z(bm, sx, sy, 0.0, 0.46, 0.035, 8, FM["furn_metal_leg"])
    assets["lab_bench"] = _make_asset("Asset_LabBench", bm, mats)

    # 4) Tall dark-oak library bookshelf with books (length 1.90m along Y, depth 0.56m along X)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.28, -0.95, 0.0, 0.28, -0.90, 2.05, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.28, 0.90, 0.0, 0.28, 0.95, 2.05, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.02, -0.90, 0.0, 0.02, 0.90, 2.05, FM["furn_dark_wood"])
    for sh_z in (0.10, 0.50, 0.90, 1.30, 1.70, 2.00):
        mesh_utils.add_box(bm, -0.28, -0.90, sh_z, 0.28, 0.90, sh_z + 0.04, FM["furn_desk_top"])
        if sh_z < 1.95:
            bmat = FM["furn_book_accent"] if int(sh_z * 10) % 2 == 0 else FM["furn_fabric_blue"]
            mesh_utils.add_box(bm, -0.24, -0.82, sh_z + 0.04, -0.04, 0.82, sh_z + 0.30, bmat)
            mesh_utils.add_box(bm, 0.04, -0.82, sh_z + 0.04, 0.24, 0.82, sh_z + 0.30, FM["furn_book_accent"])
    assets["bookshelf"] = _make_asset("Asset_Bookshelf", bm, mats)

    # 5) Industrial Utility Rack (杂物架: length 1.80m along Y, depth 0.54m along X)
    bm = bmesh.new()
    for lx in (-0.26, 0.21):
        for ly in (-0.90, 0.85):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.05, ly + 0.05, 1.96, FM["metal_steel_light"])
    for sz in (0.12, 0.62, 1.12, 1.62, 1.92):
        mesh_utils.add_box(bm, -0.26, -0.88, sz, 0.26, 0.88, sz + 0.04, FM["furn_desk_top"])
    # Neat storage crates & supply boxes on shelves
    mesh_utils.add_box(bm, -0.21, -0.76, 0.16, 0.21, -0.18, 0.50, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.20, 0.12, 0.16, 0.20, 0.72, 0.46, FM["furn_book_accent"])
    mesh_utils.add_box(bm, -0.18, -0.68, 0.66, 0.18, 0.04, 0.96, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.20, 0.22, 0.66, 0.20, 0.76, 1.00, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.18, -0.52, 1.16, 0.18, 0.48, 1.44, FM["furn_fabric_blue"])
    assets["utility_rack"] = _make_asset("Asset_UtilityRack", bm, mats)

    # 6) Tall Metal Locker (铁皮柜: length 1.10m along Y, depth 0.46m along X, height 1.90m)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.23, -0.55, 0.0, 0.23, 0.55, 1.90, FM["metal_steel_light"])
    # Recessed door panels & vertical divider seam on front (-X face)
    mesh_utils.add_box(bm, -0.25, -0.51, 0.08, -0.22, -0.02, 1.82, FM["furn_metal_leg"])
    mesh_utils.add_box(bm, -0.25, 0.02, 0.08, -0.22, 0.51, 1.82, FM["furn_metal_leg"])
    # Handles
    mesh_utils.add_box(bm, -0.27, -0.09, 0.92, -0.24, -0.06, 1.08, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.27, 0.06, 0.92, -0.24, 0.09, 1.08, FM["furn_white_ceramic"])
    assets["metal_locker"] = _make_asset("Asset_MetalLocker", bm, mats)

    # 7) Single Office Desk + Chair (chair at -X facing +X toward desk)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.40, -0.75, 0.72, 0.40, 0.75, 0.77, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.36, -0.72, 0.0, 0.36, -0.34, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.36, 0.34, 0.0, 0.36, 0.72, 0.72, FM["furn_dark_wood"])
    _add_chair(bm, -0.66, 0.0, 0.0, upholstery=True)
    assets["office_desk"] = _make_asset("Asset_OfficeDesk", bm, mats)

    # 8) Broadcast Office Desk + Computer Terminal (chair at -X facing +X; monitor/kb/mouse on desk; tower on floor)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.40, -0.78, 0.72, 0.40, 0.78, 0.77, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.36, -0.74, 0.0, 0.36, -0.36, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.36, 0.36, 0.0, 0.36, 0.74, 0.72, FM["furn_dark_wood"])
    # Monitor + stand
    mesh_utils.add_box(bm, 0.14, -0.30, 0.87, 0.19, 0.30, 1.24, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, 0.15, -0.05, 0.77, 0.21, 0.05, 0.89, FM["metal_steel_light"])
    mesh_utils.add_box(bm, 0.06, -0.14, 0.77, 0.24, 0.14, 0.79, FM["metal_steel_light"])
    # Keyboard & mouse
    mesh_utils.add_box(bm, -0.18, -0.22, 0.77, -0.03, 0.16, 0.795, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.14, 0.24, 0.77, -0.04, 0.31, 0.80, FM["furn_screen_dark"])
    # Floor PC tower beside right pedestal
    mesh_utils.add_box(bm, -0.24, 0.12, 0.0, 0.24, 0.34, 0.46, FM["furn_screen_dark"])
    _add_chair(bm, -0.66, 0.0, 0.0, upholstery=True)
    assets["broadcast_desk"] = _make_asset("Asset_BroadcastDesk", bm, mats)

    # 9) 6-Person Office Desk (3.0m along X, 1.4m along Y; 3 chairs North facing -Y, 3 chairs South facing +Y)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -1.50, -0.70, 0.72, 1.50, 0.70, 0.77, FM["furn_desk_top"])
    # Clean legs + under-frame
    for lx in (-1.44, -0.04, 1.36):
        for ly in (-0.64, 0.56):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.08, ly + 0.08, 0.72, FM["furn_dark_wood"])
    # Low central modesty divider strip
    mesh_utils.add_box(bm, -1.46, -0.02, 0.77, 1.46, 0.02, 1.02, FM["furn_dark_wood"])
    for cx in (-1.00, 0.0, 1.00):
        _add_chair(bm, cx, -0.98, math.pi * 0.5, upholstery=True)   # South chair facing +Y
        _add_chair(bm, cx, 0.98, -math.pi * 0.5, upholstery=True)   # North chair facing -Y
    assets["office_desk_6"] = _make_asset("Asset_OfficeDesk6", bm, mats)

    # 10) 12-Person Long Conference Table (5.6m along X, 1.6m along Y; 5N + 5S + 1W + 1E = 12 chairs)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -2.80, -0.80, 0.72, 2.80, 0.80, 0.79, FM["furn_dark_wood"])
    for lx in (-2.55, -0.85, 0.85, 2.55):
        for ly in (-0.68, 0.58):
            mesh_utils.add_box(bm, lx - 0.05, ly, 0.0, lx + 0.05, ly + 0.10, 0.72, FM["furn_dark_wood"])
    for cx in (-2.20, -1.10, 0.0, 1.10, 2.20):
        _add_chair(bm, cx, -1.08, math.pi * 0.5, upholstery=True)
        _add_chair(bm, cx, 1.08, -math.pi * 0.5, upholstery=True)
    _add_chair(bm, -3.08, 0.0, 0.0, upholstery=True)
    _add_chair(bm, 3.08, 0.0, math.pi, upholstery=True)
    assets["meeting_table_12"] = _make_asset("Asset_MeetingTable12", bm, mats)

    # 11) Single Taisho Velvet Armchair Sofa (local +X is front facing direction)
    bm = bmesh.new()
    # Legs
    for lx in (-0.36, 0.28):
        for ly in (-0.38, 0.30):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.08, ly + 0.08, 0.14, FM["furn_dark_wood"])
    # Base & seat cushion
    mesh_utils.add_box(bm, -0.40, -0.42, 0.14, 0.40, 0.42, 0.44, FM["furn_fabric_blue"])
    # Backrest at -X
    mesh_utils.add_box(bm, -0.42, -0.42, 0.44, -0.22, 0.42, 0.88, FM["furn_fabric_blue"])
    # Armrests at ±Y
    mesh_utils.add_box(bm, -0.36, -0.44, 0.44, 0.36, -0.32, 0.64, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.36, 0.32, 0.44, 0.36, 0.44, 0.64, FM["furn_dark_wood"])
    assets["single_sofa"] = _make_asset("Asset_SingleSofa", bm, mats)

    # 12) Single Bed with Overhead Privacy Curtain Rail & Semi-Open Curtains (2.05m along X, 1.05m along Y)
    bm = bmesh.new()
    # Bed frame + headboard at +X
    for lx in (-0.98, 0.92):
        for ly in (-0.48, 0.42):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.06, ly + 0.06, 0.38, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -1.00, -0.50, 0.32, 1.00, 0.50, 0.42, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.94, -0.52, 0.38, 1.02, 0.52, 0.96, FM["furn_dark_wood"])
    # Crisp white mattress, folded blanket, pillow
    mesh_utils.add_box(bm, -0.96, -0.46, 0.42, 0.92, 0.46, 0.58, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.97, -0.47, 0.56, 0.25, 0.47, 0.61, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, 0.56, -0.30, 0.58, 0.88, 0.30, 0.68, FM["furn_white_ceramic"])
    # Overhead curtain rail frame (4 slim corner posts + top rail)
    for lx in (-1.08, 1.04):
        for ly in (-0.58, 0.54):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.035, ly + 0.035, 2.08, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -1.08, -0.58, 2.05, 1.08, -0.54, 2.09, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -1.08, 0.54, 2.05, 1.08, 0.58, 2.09, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -1.08, -0.58, 2.05, -1.04, 0.58, 2.09, FM["metal_steel_light"])
    mesh_utils.add_box(bm, 1.04, -0.58, 2.05, 1.08, 0.58, 2.09, FM["metal_steel_light"])
    # Privacy curtains along back (+Y) and partial head/foot drapes (front -Y open for access!)
    mesh_utils.add_box(bm, -1.04, 0.53, 0.35, 1.04, 0.57, 2.04, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 1.03, -0.54, 0.35, 1.07, 0.54, 2.04, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -1.07, -0.05, 0.35, -1.03, 0.54, 2.04, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.62, -0.57, 0.35, 1.04, -0.53, 2.04, FM["furn_white_ceramic"])
    assets["single_bed_curtain"] = _make_asset("Asset_SingleBedCurtain", bm, mats)

    # 13) Japanese Tatami Tea Table + 4 Zabuton Cushions (和室茶桌)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.75, -0.50, 0.32, 0.75, 0.50, 0.38, FM["furn_dark_wood"])
    for lx in (-0.68, 0.60):
        for ly in (-0.43, 0.35):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.08, ly + 0.08, 0.32, FM["furn_dark_wood"])
    # Zabuton floor cushions around the tea table
    for zx, zy in ((0.0, -0.82), (0.0, 0.82), (-1.08, 0.0), (1.08, 0.0)):
        mesh_utils.add_box(bm, zx - 0.28, zy - 0.28, 0.0, zx + 0.28, zy + 0.28, 0.06, FM["furn_fabric_blue"])
    assets["tatami_tea_table"] = _make_asset("Asset_TatamiTeaTable", bm, mats)

    # 14) Japanese 4-Panel Folding Screen (屏风, ~2.6m wide along X)
    bm = bmesh.new()
    panel_w = 0.66
    for i in range(4):
        px0 = -1.32 + i * panel_w
        px1 = px0 + panel_w - 0.02
        py_off = 0.08 if i % 2 == 0 else -0.08
        mesh_utils.add_box(bm, px0, py_off - 0.025, 0.0, px1, py_off + 0.025, 1.68, FM["furn_dark_wood"])
        mesh_utils.add_box(bm, px0 + 0.04, py_off - 0.03, 0.06, px1 - 0.04, py_off + 0.03, 1.62, FM["furn_white_ceramic"])
    assets["folding_screen"] = _make_asset("Asset_FoldingScreen", bm, mats)

    # 15A) Wooden WC Stall (OPENABLE — front opening left clear for animated door!)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.60, -0.57, 0.12, 0.60, -0.53, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.60, 0.53, 0.12, 0.60, 0.57, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.60, -0.57, 0.12, -0.54, -0.40, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.60, 0.40, 0.12, -0.54, 0.57, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.06, -0.21, 0.0, 0.50, 0.21, 0.42, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.34, -0.22, 0.42, 0.54, 0.22, 0.86, FM["furn_white_ceramic"])
    assets["wc_stall_open"] = _make_asset("Asset_WCStallOpen", bm, mats)

    # 15B) Wooden WC Stall (STATIC CLOSED — solid closed stall door built into mesh)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.60, -0.57, 0.12, 0.60, -0.53, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.60, 0.53, 0.12, 0.60, 0.57, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.60, -0.57, 0.12, -0.54, 0.57, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.63, 0.26, 0.90, -0.59, 0.34, 1.02, FM["metal_steel_light"])
    mesh_utils.add_box(bm, 0.06, -0.21, 0.0, 0.50, 0.21, 0.42, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.34, -0.22, 0.42, 0.54, 0.22, 0.86, FM["furn_white_ceramic"])
    assets["wc_stall_closed"] = _make_asset("Asset_WCStallClosed", bm, mats)

    # 16) WC Washbasin Counter + Ceramic Sinks + Bright Silvered Mirror (front faces +X)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.28, -1.20, 0.0, 0.26, 1.20, 0.78, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.28, -1.22, 0.78, 0.28, 1.22, 0.84, FM["furn_white_ceramic"])
    for sy in (-0.76, 0.0, 0.76):
        mesh_utils.add_box(bm, -0.14, sy - 0.26, 0.84, 0.20, sy + 0.26, 0.88, FM["furn_white_ceramic"])
        mesh_utils.add_box(bm, -0.22, sy - 0.03, 0.84, -0.12, sy + 0.03, 1.00, FM["metal_steel_light"])
        mesh_utils.add_box(bm, -0.18, sy - 0.025, 0.96, -0.02, sy + 0.025, 1.00, FM["metal_steel_light"])
    # Wall mirror frame + bright silvered mirror glass above counter
    mesh_utils.add_box(bm, -0.28, -1.14, 1.08, -0.23, 1.14, 1.92, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.23, -1.08, 1.13, -0.21, 1.08, 1.87, FM["mirror_silver"])
    assets["wc_sink"] = _make_asset("Asset_WCSink", bm, mats)

    # 17) Wooden Japanese school shoe locker (1F Lobby)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.22, -1.20, 0.0, 0.22, 1.20, 1.35, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.24, -1.22, 1.35, 0.24, 1.22, 1.40, FM["furn_dark_wood"])
    assets["shoe_locker"] = _make_asset("Asset_ShoeLocker", bm, mats)

    return assets


def _place_instance(name: str, mesh: bpy.types.Mesh, col: bpy.types.Collection, loc: tuple[float, float, float], rot_z: float = 0.0) -> None:
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    obj.rotation_euler = (0.0, 0.0, float(rot_z))
    obj.scale = (1.0, 1.0, 1.0)
    col.objects.link(obj)
    return obj


def _largest_inscribed_rect(room_id_grid: np.ndarray, rid: int) -> tuple[int, int, int, int]:
    mask = room_id_grid == rid
    rects = mesh_utils.merge_grid_to_rectangles(mask)
    if not rects:
        return (0, 0, 0, 0)
    return max(rects, key=lambda r: (r[2] - r[0]) * (r[3] - r[1]))


def _asset_world_aabb(
    key: str,
    cx: float,
    cy: float,
    rot_z: float,
) -> tuple[float, float, float, float]:
    """Compute exact rotated 2D world AABB `(x0, y0, x1, y1)` for asset `key` at `(cx, cy, rot_z)`."""
    if key in ASYM_LOCAL_BOUNDS:
        lx0, ly0, lx1, ly1 = ASYM_LOCAL_BOUNDS[key]
    else:
        hw, hd, _ = asset_catalog.ASSET_FOOTPRINTS[key]
        lx0, ly0, lx1, ly1 = -hw, -hd, hw, hd
    c = math.cos(rot_z)
    s = math.sin(rot_z)
    xs = []
    ys = []
    for lx in (lx0, lx1):
        for ly in (ly0, ly1):
            xs.append(cx + lx * c - ly * s)
            ys.append(cy + lx * s + ly * c)
    return (min(xs), min(ys), max(xs), max(ys))


def _boxes_overlap(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
    pad: float = 0.02,
) -> bool:
    return not (
        a[2] + pad <= b[0]
        or b[2] + pad <= a[0]
        or a[3] + pad <= b[1]
        or b[3] + pad <= a[1]
    )


def _wall_half_thick_for_side(
    fnum: int,
    side: str,
    c0: int,
    r0: int,
    c1: int,
    r1: int,
    grid: np.ndarray,
    rid_grid: np.ndarray,
) -> tuple[float, bool, bool]:
    """Return `(wall_half_t, is_exterior, is_corridor)` for wall `side` of rect `(c0, r0, c1, r1)`."""
    gh, gw = grid.shape
    if side == "E":
        adj_cells = [(r, c1) for r in range(r0, r1)]
        is_lib_sep = fnum in (1, 2) and c1 == 108 and r0 < 114 and r1 > 96
    elif side == "W":
        adj_cells = [(r, c0 - 1) for r in range(r0, r1)]
        is_lib_sep = fnum in (1, 2) and c0 == 108 and r0 < 114 and r1 > 96
    elif side == "S":
        adj_cells = [(r1, c) for c in range(c0, c1)]
        is_lib_sep = False
    else:  # N
        adj_cells = [(r0 - 1, c) for c in range(c0, c1)]
        is_lib_sep = False

    is_ext = any(
        r < 0
        or r >= gh
        or c < 0
        or c >= gw
        or (
            int(rid_grid[r, c]) == 0
            and int(grid[r, c])
            not in (config.CID_CORRIDOR, config.CID_SKYBRIDGE, config.CID_STAIR)
        )
        for r, c in adj_cells
    )
    is_corr = any(
        0 <= r < gh
        and 0 <= c < gw
        and int(grid[r, c]) in (config.CID_CORRIDOR, config.CID_SKYBRIDGE)
        for r, c in adj_cells
    )
    wall_half_t = (
        (config.EXT_WALL_THICK * 0.5)
        if (is_ext or is_lib_sep)
        else (config.INT_WALL_THICK * 0.5)
    )
    return wall_half_t, is_ext, is_corr


def _pick_podium_wall(
    fnum: int,
    c0: int,
    r0: int,
    c1: int,
    r1: int,
    rid: int,
    grid: np.ndarray,
    rid_grid: np.ndarray,
) -> tuple[str, float]:
    """Choose the best solid interior wall ('E', 'W', 'S', or 'N') for the teacher podium & chalkboard.

    Guarantees blackboards never block corridor doors or cover exterior Taisho windows, and returns
    the exact wall half-thickness so the chalkboard frame mounts flush against the wall inner face.
    """
    gh, gw = grid.shape

    def _score_cells(cells: list[tuple[int, int]]) -> int:
        if not cells:
            return -10000
        score = 0
        for r, c in cells:
            if r < 0 or r >= gh or c < 0 or c >= gw:
                score -= 20  # Exterior wall (windows)
                continue
            adj_rid = int(rid_grid[r, c])
            adj_cid = int(grid[r, c])
            if adj_rid > 0 and adj_rid != rid:
                score += 20  # Solid ROOM_ROOM partition wall
            elif adj_cid == config.CID_STAIR:
                score += 18  # Solid ROOM_STAIR partition wall
            elif adj_cid in (config.CID_CORRIDOR, config.CID_SKYBRIDGE):
                score -= 200  # Corridor wall (doors & high transom windows)
            else:
                score -= 20  # Exterior wall (windows)
        return score

    candidates = [
        ("E", _score_cells([(r, c1) for r in range(r0, r1)]), 4),
        ("W", _score_cells([(r, c0 - 1) for r in range(r0, r1)]), 3),
        ("S", _score_cells([(r1, c) for c in range(c0, c1)]), 2),
        ("N", _score_cells([(r0 - 1, c) for c in range(c0, c1)]), 1),
    ]
    best_side = max(candidates, key=lambda item: (item[1], item[2]))[0]
    wall_half_t, _, _ = _wall_half_thick_for_side(
        fnum, best_side, c0, r0, c1, r1, grid, rid_grid
    )
    return best_side, wall_half_t


def _podium_pose_and_grid_params(
    side: str,
    wall_half_t: float,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    zf: float,
) -> tuple[tuple[float, float, float], float]:
    """Compute exact wall-flush podium origin & rotation_z (frame back at local +0.20 sits 5mm into plaster)."""
    cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
    # Local chalkboard wood frame back is at x = +0.20; place it 5mm inside the plaster face for zero air gap
    inset = wall_half_t + 0.195
    if side == "E":
        return (x1 - inset, cy, zf), 0.0
    if side == "W":
        return (x0 + inset, cy, zf), math.pi
    if side == "S":
        return (cx, y0 + inset, zf), -math.pi * 0.5
    return (cx, y1 - inset, zf), math.pi * 0.5


def _opposite_side(side: str) -> str:
    return {"E": "W", "W": "E", "N": "S", "S": "N"}[side]


def _wall_mount_pose(
    side: str,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    wall_half_t: float,
    along_pos: float,
    z_mount: float,
    embed: float = 0.004,
) -> tuple[tuple[float, float, float], float]:
    """Pose for wall-mounted fixtures whose back sits at local `y = 0` extending into `+Y`.

    Applies a `-4mm` plaster embed for zero visual floating gap.
    """
    off = wall_half_t - embed
    if side == "S":
        return (along_pos, y0 + off, z_mount), 0.0
    if side == "N":
        return (along_pos, y1 - off, z_mount), math.pi
    if side == "E":
        return (x1 - off, along_pos, z_mount), math.pi * 0.5
    # W
    return (x0 + off, along_pos, z_mount), -math.pi * 0.5


def _wall_hug_pose(
    side: str,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    wall_half_t: float,
    along_pos: float,
    depth_half: float,
    zf: float,
    gap: float = 0.03,
) -> tuple[tuple[float, float, float], float]:
    """Pose for floor cabinets whose back sits at local `+Y` and front faces local `-Y`."""
    off = wall_half_t + depth_half + gap
    if side == "N":
        return (along_pos, y1 - off, zf), 0.0
    if side == "S":
        return (along_pos, y0 + off, zf), math.pi
    if side == "W":
        return (x0 + off, along_pos, zf), math.pi * 0.5
    # E
    return (x1 - off, along_pos, zf), -math.pi * 0.5


class RoomPlacer:
    """Room-scoped furniture placer enforcing interior bounds, doorway clearances & overlap checks."""

    def __init__(
        self,
        fnum: int,
        rm: dict,
        c0: int,
        r0: int,
        c1: int,
        r1: int,
        grid: np.ndarray,
        rid_grid: np.ndarray,
        assets: dict[str, bpy.types.Mesh],
        fcol: bpy.types.Collection,
        zf: float,
    ) -> None:
        self.fnum = fnum
        self.rm = rm
        self.rname = rm["name"]
        self.cat = rm["category"]
        self.c0, self.r0, self.c1, self.r1 = c0, r0, c1, r1
        self.x0, self.y0, self.x1, self.y1 = config.bbox_to_world(c0, r0, c1, r1)
        self.w = self.x1 - self.x0
        self.h = self.y1 - self.y0
        self.cx = 0.5 * (self.x0 + self.x1)
        self.cy = 0.5 * (self.y0 + self.y1)
        self.zf = zf
        self.assets = assets
        self.fcol = fcol
        self.grid = grid
        self.rid_grid = rid_grid

        self.wall_ht: dict[str, float] = {}
        self.wall_is_ext: dict[str, bool] = {}
        self.wall_is_corr: dict[str, bool] = {}
        for side in ("E", "W", "S", "N"):
            ht, is_ext, is_corr = _wall_half_thick_for_side(
                fnum, side, c0, r0, c1, r1, grid, rid_grid
            )
            self.wall_ht[side] = ht
            self.wall_is_ext[side] = is_ext
            self.wall_is_corr[side] = is_corr

        # Exact interior plaster bounds
        self.in_x0 = self.x0 + self.wall_ht["W"]
        self.in_x1 = self.x1 - self.wall_ht["E"]
        self.in_y0 = self.y0 + self.wall_ht["S"]
        self.in_y1 = self.y1 - self.wall_ht["N"]

        self.door_zones: list[tuple[float, float, float, float]] = self._compute_door_zones()
        self.door_sides: set[str] = self._compute_door_sides()
        self.keep_clear_zones: list[tuple[float, float, float, float]] = self._compute_keep_clear()
        self.placed_boxes: list[tuple[float, float, float, float]] = []
        self.counters: dict[str, int] = {}
        self.placed_count = 0

    def _corridor_run_for_side(self, side: str) -> tuple[float, float, int]:
        """Return `(u0, u1, cell_len)` of longest contiguous corridor run touching `side`."""
        gh, gw = self.grid.shape
        if side in ("N", "S"):
            rr = self.r0 - 1 if side == "N" else self.r1
            if rr < 0 or rr >= gh:
                return (0.0, 0.0, 0)
            best = (0, 0)
            cur_s = None
            for c in range(self.c0, self.c1):
                ok = int(self.grid[rr, c]) in (config.CID_CORRIDOR, config.CID_SKYBRIDGE)
                if ok and cur_s is None:
                    cur_s = c
                elif not ok and cur_s is not None:
                    if c - cur_s > best[1] - best[0]:
                        best = (cur_s, c)
                    cur_s = None
            if cur_s is not None and self.c1 - cur_s > best[1] - best[0]:
                best = (cur_s, self.c1)
            if best[1] <= best[0]:
                return (0.0, 0.0, 0)
            return (best[0] * config.CELL_M, best[1] * config.CELL_M, best[1] - best[0])
        else:
            cc = self.c1 if side == "E" else self.c0 - 1
            if cc < 0 or cc >= gw:
                return (0.0, 0.0, 0)
            best = (0, 0)
            cur_s = None
            for r in range(self.r0, self.r1):
                ok = int(self.grid[r, cc]) in (config.CID_CORRIDOR, config.CID_SKYBRIDGE)
                if ok and cur_s is None:
                    cur_s = r
                elif not ok and cur_s is not None:
                    if r - cur_s > best[1] - best[0]:
                        best = (cur_s, r)
                    cur_s = None
            if cur_s is not None and self.r1 - cur_s > best[1] - best[0]:
                best = (cur_s, self.r1)
            if best[1] <= best[0]:
                return (0.0, 0.0, 0)
            u0 = (config.GRID_H - best[1]) * config.CELL_M
            u1 = (config.GRID_H - best[0]) * config.CELL_M
            return (u0, u1, best[1] - best[0])

    def _compute_door_sides(self) -> set[str]:
        best_side = None
        best_len = 0
        for side in ("N", "S", "E", "W"):
            _, _, ln = self._corridor_run_for_side(side)
            if ln > best_len:
                best_len = ln
                best_side = side
        return {best_side} if best_side is not None else set()

    def _compute_door_zones(self) -> list[tuple[float, float, float, float]]:
        """Project 1.55m-deep doorway clearance rectangles matching `build_architecture.py` door spans."""
        zones: list[tuple[float, float, float, float]] = []
        best_side = None
        best_run = (0.0, 0.0, 0)
        for side in ("N", "S", "E", "W"):
            run = self._corridor_run_for_side(side)
            if run[2] > best_run[2]:
                best_run = run
                best_side = side
        if best_side is None:
            return zones

        u0, u1, _ = best_run
        span = u1 - u0
        is_double = self.cat in room_registry.DOUBLE_DOOR_CATEGORIES and span >= 2.6
        dw = config.DOOR_DOUBLE_W if is_double else config.DOOR_SINGLE_W
        half_w = dw * 0.5 + 0.35
        depth = 1.55

        centers = (
            [u0 + span * 0.24, u0 + span * 0.76]
            if (span >= 10.5 and self.cat in ("classroom", "tiered_classroom", "lab"))
            else [0.5 * (u0 + u1)]
        )
        for mid in centers:
            if best_side == "N":
                zones.append((mid - half_w, self.in_y1 - depth, mid + half_w, self.in_y1 + 0.1))
            elif best_side == "S":
                zones.append((mid - half_w, self.in_y0 - 0.1, mid + half_w, self.in_y0 + depth))
            elif best_side == "E":
                zones.append((self.in_x1 - depth, mid - half_w, self.in_x1 + 0.1, mid + half_w))
            else:  # W
                zones.append((self.in_x0 - 0.1, mid - half_w, self.in_x0 + depth, mid + half_w))
        return zones

    def _compute_keep_clear(self) -> list[tuple[float, float, float, float]]:
        zones: list[tuple[float, float, float, float]] = []
        if self.rname in INTERACTABLE_BLACKBOARD_ROOMS:
            zones.append((self.x1 - 1.25, self.y0, self.x1, self.y1))
        if self.rname in PHOTO_WALL_ROOMS:
            zones.append((self.x0, self.y0, self.x0 + 1.25, self.y1))
        if self.rname == "放送室":
            zones.append((self.cx - 0.72, self.cy - 0.72, self.cx + 0.72, self.cy + 0.72))
        if self.rname in ("阅览室", "讨论室"):
            # Library 1F-2F connecting staircase landing clearance
            zones.append((161.5, 25.0, 166.2, 40.0))
        return zones

    def _next_name(self, tag: str, is_decor: bool = False) -> str:
        k = f"{'D' if is_decor else 'F'}:{tag}"
        self.counters[k] = self.counters.get(k, 0) + 1
        idx = self.counters[k]
        if is_decor:
            return f"Decor_{self.fnum}F_{self.rname}_{tag}_{idx:02d}"
        return f"{self.rname}_{tag}_{idx:02d}"

    def solid_walls(self, exclude: Iterable[str] = ()) -> list[str]:
        """Return non-corridor, non-exterior walls first, then non-door walls."""
        ex = set(exclude)
        if self.rname in PHOTO_WALL_ROOMS:
            ex.add("W")
        if self.rname in INTERACTABLE_BLACKBOARD_ROOMS:
            ex.add("E")
        solid = [
            s
            for s in ("W", "E", "N", "S")
            if s not in ex and not self.wall_is_corr[s] and not self.wall_is_ext[s]
        ]
        non_door = [
            s
            for s in ("W", "E", "N", "S")
            if s not in ex and s not in solid and s not in self.door_sides
        ]
        return solid + non_door

    def ext_walls(self) -> list[str]:
        return [s for s in ("S", "N", "W", "E") if self.wall_is_ext[s]]

    def place(
        self,
        key: str,
        tag: str,
        cx: float,
        cy: float,
        rot_z: float = 0.0,
        z: float | None = None,
        *,
        is_decor: bool = False,
        wall_margin: float = 0.04,
        check_doors: bool = True,
        check_keep_clear: bool = True,
        check_overlap: bool = True,
        record_box: bool = True,
    ) -> bool:
        """Safely place a furniture/decor instance if it clears walls, doors, keep-clear zones & overlaps."""
        box = _asset_world_aabb(key, cx, cy, rot_z)
        if not is_decor:
            if (
                box[0] < self.in_x0 + wall_margin
                or box[2] > self.in_x1 - wall_margin
                or box[1] < self.in_y0 + wall_margin
                or box[3] > self.in_y1 - wall_margin
            ):
                return False
            if check_doors and any(_boxes_overlap(box, dz, pad=0.04) for dz in self.door_zones):
                return False
            if check_keep_clear and any(
                _boxes_overlap(box, kz, pad=0.02) for kz in self.keep_clear_zones
            ):
                return False
            if check_overlap and any(
                _boxes_overlap(box, pb, pad=0.03) for pb in self.placed_boxes
            ):
                return False

        loc_z = self.zf if z is None else z
        _place_instance(self._next_name(tag, is_decor=is_decor), self.assets[key], self.fcol, (cx, cy, loc_z), rot_z)
        if record_box and not is_decor:
            self.placed_boxes.append(box)
        self.placed_count += 1
        return True

    def place_wall_hug(
        self,
        key: str,
        tag: str,
        side: str,
        along_pos: float,
        *,
        is_decor: bool = False,
        gap: float = 0.03,
        check_doors: bool = True,
        check_keep_clear: bool = True,
        check_overlap: bool = True,
    ) -> bool:
        """Place a back-at-`+Y` floor cabinet flush against wall `side` facing into the room."""
        _, hd, _ = asset_catalog.ASSET_FOOTPRINTS[key]
        (cx, cy, cz), rot_z = _wall_hug_pose(
            side, self.x0, self.y0, self.x1, self.y1, self.wall_ht[side], along_pos, hd, self.zf, gap=gap
        )
        return self.place(
            key,
            tag,
            cx,
            cy,
            rot_z,
            cz,
            is_decor=is_decor,
            wall_margin=0.01,
            check_doors=check_doors,
            check_keep_clear=check_keep_clear,
            check_overlap=check_overlap,
        )

    def place_wall_mount(
        self,
        key: str,
        tag: str,
        side: str,
        along_pos: float,
        z_mount: float,
    ) -> bool:
        """Place a zero-collision `Decor_*` fixture flush (`-4mm` embed) on wall `side`."""
        (cx, cy, cz), rot_z = _wall_mount_pose(
            side, self.x0, self.y0, self.x1, self.y1, self.wall_ht[side], along_pos, z_mount
        )
        # Skip if mounting directly over a doorway for low-mounted props (e.g. wall_mirror / notice_board)
        if z_mount < self.zf + 2.2:
            box = _asset_world_aabb(key, cx, cy, rot_z)
            if any(_boxes_overlap(box, dz, pad=0.05) for dz in self.door_zones):
                return False
        _place_instance(self._next_name(tag, is_decor=True), self.assets[key], self.fcol, (cx, cy, cz), rot_z)
        self.placed_count += 1
        return True

    def place_bookshelf_against_wall(
        self,
        side: str,
        along_pos: float,
        tag: str = "Bookshelf",
        gap: float = 0.04,
    ) -> bool:
        """Place a double-sided `bookshelf` (depth along local X=0.28, length along local Y=0.95) flush to `side`."""
        off = self.wall_ht[side] + 0.28 + gap
        if side == "W":
            return self.place("bookshelf", tag, self.x0 + off, along_pos, 0.0, wall_margin=0.01)
        if side == "E":
            return self.place("bookshelf", tag, self.x1 - off, along_pos, 0.0, wall_margin=0.01)
        if side == "S":
            return self.place("bookshelf", tag, along_pos, self.y0 + off, math.pi * 0.5, wall_margin=0.01)
        return self.place("bookshelf", tag, along_pos, self.y1 - off, math.pi * 0.5, wall_margin=0.01)

    def add_room_wall_accents(
        self,
        *,
        podium_side: str | None = None,
        add_ac: bool = True,
        add_clock: bool = False,
        add_radiators: bool = True,
        add_curtains: bool = True,
        add_plant: bool = False,
    ) -> None:
        """Add zero-collision `Decor_*` wall AC, clock, window radiators, curtains & optional corner plant."""
        if add_ac:
            ac_walls = self.solid_walls(exclude=({podium_side} if podium_side else ()))
            if not ac_walls and podium_side:
                ac_walls = [podium_side]
            if ac_walls:
                s = ac_walls[0]
                along = self.cy if s in ("E", "W") else self.cx
                self.place_wall_mount("wall_ac", "WallAC", s, along, self.zf + 2.68)

        if add_clock and podium_side:
            along = self.cy if podium_side in ("E", "W") else self.cx
            self.place_wall_mount("wall_clock", "WallClock", podium_side, along, self.zf + 2.68)

        ext_sides = self.ext_walls()
        if add_radiators and ext_sides:
            s = ext_sides[0]
            span = self.w if s in ("N", "S") else self.h
            lo = (self.x0 if s in ("N", "S") else self.y0) + 1.8
            hi = (self.x1 if s in ("N", "S") else self.y1) - 1.8
            pts = [0.5 * (lo + hi)] if span < 8.5 else [lo + (hi - lo) * 0.25, lo + (hi - lo) * 0.75]
            off = self.wall_ht[s] + 0.10
            for pt in pts:
                if s == "S":
                    loc, rz = (pt, self.y0 + off, self.zf), 0.0
                elif s == "N":
                    loc, rz = (pt, self.y1 - off, self.zf), 0.0
                elif s == "W":
                    loc, rz = (self.x0 + off, pt, self.zf), math.pi * 0.5
                else:
                    loc, rz = (self.x1 - off, pt, self.zf), math.pi * 0.5
                if self.rname in PHOTO_WALL_ROOMS and s == "W":
                    continue
                _place_instance(self._next_name("Radiator", is_decor=True), self.assets["radiator"], self.fcol, loc, rz)
                self.placed_count += 1

        if add_curtains and ext_sides:
            s = ext_sides[0]
            if not (self.rname in PHOTO_WALL_ROOMS and s == "W"):
                u0 = self.x0 if s in ("N", "S") else self.y0
                u1 = self.x1 if s in ("N", "S") else self.y1
                span = u1 - u0
                # Flank Taisho window bays along piers (spaced every ~3.0m matching WIN_BAY_MOD)
                n_bays = max(1, int(round(span / config.WIN_BAY_MOD)))
                bay_w = span / n_bays
                pier_positions = [u0 + 0.55]
                if n_bays >= 2:
                    pier_positions.append(u0 + bay_w * (n_bays // 2))
                pier_positions.append(u1 - 0.55)
                off = self.wall_ht[s] + 0.08
                for pt in pier_positions:
                    if s == "S":
                        loc, rz = (pt, self.y0 + off, self.zf + 0.88), 0.0
                    elif s == "N":
                        loc, rz = (pt, self.y1 - off, self.zf + 0.88), 0.0
                    elif s == "W":
                        loc, rz = (self.x0 + off, pt, self.zf + 0.88), math.pi * 0.5
                    else:
                        loc, rz = (self.x1 - off, pt, self.zf + 0.88), math.pi * 0.5
                    _place_instance(
                        self._next_name("Curtain", is_decor=True), self.assets["curtain_panel"], self.fcol, loc, rz
                    )
                    self.placed_count += 1

        if add_plant:
            corners = [
                (self.in_x0 + 0.45, self.in_y0 + 0.45),
                (self.in_x1 - 0.45, self.in_y0 + 0.45),
                (self.in_x0 + 0.45, self.in_y1 - 0.45),
                (self.in_x1 - 0.45, self.in_y1 - 0.45),
            ]
            for px, py in corners:
                pbox = _asset_world_aabb("potted_plant", px, py, 0.0)
                if any(_boxes_overlap(pbox, dz, pad=0.15) for dz in self.door_zones):
                    continue
                if any(_boxes_overlap(pbox, kz, pad=0.05) for kz in self.keep_clear_zones):
                    continue
                if any(_boxes_overlap(pbox, pb, pad=0.08) for pb in self.placed_boxes):
                    continue
                _place_instance(
                    self._next_name("PottedPlant", is_decor=True),
                    self.assets["potted_plant"],
                    self.fcol,
                    (px, py, self.zf),
                    0.0,
                )
                self.placed_count += 1
                break


def _build_tiered_hall_risers(
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    zf: float,
    mat_lib: dict[str, bpy.types.Material],
    fcol: bpy.types.Collection,
) -> tuple[bpy.types.Object, list[tuple[float, float, float]]]:
    """Build a watertight 4-tier wooden stepped platform for 2F 阶梯教室 (0 open edges).

    Podium sits on the North wall (`y = y1 = 55.5`); doors sit on the East wall (`x = x1 = 60.0`).
    Risers span `x = [x0 + 0.20, x1 - 2.35]` leaving a clean `2.35m` East door aisle + side access steps!
    Returns `(obj, tiers)` where each tier tuple is `(tier_y0, tier_y1, z_top)`.
    """
    bm = bmesh.new()
    rx0 = x0 + 0.16
    rx1 = x1 - 2.35  # 57.65m (leaves 2.35m clear along East corridor doors!)
    # 4 tiers rising away from North podium wall (y=55.5) toward South wall (y=43.5)
    tier_specs = [
        (49.65, 51.55, 0.24),
        (47.75, 49.65, 0.48),
        (45.85, 47.75, 0.72),
        (43.70, 45.85, 0.96),
    ]
    # Mat slots: 0 = furn_dark_wood (riser structure), 1 = furn_desk_top (step treads)
    for ty0, ty1, th in tier_specs:
        # Solid structural base box (closed watertight manifold)
        mesh_utils.add_box(bm, rx0, ty0, zf, rx1, ty1, zf + th - 0.04, 0)
        # Warm solid-wood walking deck tread on top
        mesh_utils.add_box(bm, rx0, ty0, zf + th - 0.04, rx1, ty1, zf + th, 1)

    # Compact side-access stair treads along East edge of tiers (x=[57.65, 58.60], clears East door at x=60.0 by 1.4m!)
    sx0, sx1 = rx1, rx1 + 0.95
    step_y_ranges = [
        (50.60, 51.55, 0.12),
        (49.65, 50.60, 0.24),
        (48.70, 49.65, 0.36),
        (47.75, 48.70, 0.48),
        (46.80, 47.75, 0.60),
        (45.85, 46.80, 0.72),
        (44.80, 45.85, 0.84),
        (43.70, 44.80, 0.96),
    ]
    for sy0, sy1, sh in step_y_ranges:
        mesh_utils.add_box(bm, sx0, sy0, zf, sx1, sy1, zf + sh - 0.03, 0)
        mesh_utils.add_box(bm, sx0, sy0, zf + sh - 0.03, sx1, sy1, zf + sh, 1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh_utils.apply_box_uvs(bm, uv_scale=0.5)
    mesh = bpy.data.meshes.new("Mesh_TieredHall_2F_Risers")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat_lib["furn_dark_wood"])
    mesh.materials.append(mat_lib["furn_desk_top"])

    obj = bpy.data.objects.new("TieredHall_2F_Risers", mesh)
    obj.location = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)
    fcol.objects.link(obj)
    return obj, [(ty0, ty1, zf + th) for ty0, ty1, th in tier_specs]


def _furnish_classroom(p: RoomPlacer) -> None:
    """Standard classroom: flush podium, synced student desk grid, back-wall lockers, wall accents & desk books."""
    if p.rname in CLASSROOM_BLACKBOARD_EAST_ROOMS:
        side = "E"
        wall_half_t = p.wall_ht["E"]
    else:
        side, wall_half_t = _pick_podium_wall(
            p.fnum, p.c0, p.r0, p.c1, p.r1, p.rm["id"], p.grid, p.rid_grid
        )
    pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, p.x0, p.y0, p.x1, p.y1, p.zf)
    p.place(
        "podium",
        "Podium",
        pod_loc[0],
        pod_loc[1],
        pod_rot,
        pod_loc[2],
        wall_margin=-0.25,
        check_doors=False,
        check_keep_clear=False,
        check_overlap=False,
    )

    # Back-wall locker banks opposite the podium wall (skipping 一年A班 -X photo wall & corridor/window walls!)
    back_side = _opposite_side(side)
    if not (p.rname in PHOTO_WALL_ROOMS and back_side == "W") and not p.wall_is_ext[back_side] and back_side not in p.door_sides:
        u0 = (p.in_y0 + 1.2) if back_side in ("E", "W") else (p.in_x0 + 1.2)
        u1 = (p.in_y1 - 1.2) if back_side in ("E", "W") else (p.in_x1 - 1.2)
        for pos in np.arange(u0 + 0.6, u1 - 0.5, 1.85):
            p.place_wall_hug("locker_bank", "Locker", back_side, float(pos))

    # Student desk grid synced to podium orientation, keeping photo wall & back lockers clean
    back_pad = 1.98 if (p.rname in PHOTO_WALL_ROOMS and side == "E") else 1.50
    front_pad = 2.25
    if side == "E":
        xs_d = np.arange(p.x0 + back_pad, p.x1 - front_pad, 1.55)
        ys_d = np.arange(p.y0 + 1.20, p.y1 - 1.15, 1.25)
    elif side == "W":
        xs_d = np.arange(p.x0 + front_pad, p.x1 - back_pad, 1.55)
        ys_d = np.arange(p.y0 + 1.20, p.y1 - 1.15, 1.25)
    elif side == "S":
        xs_d = np.arange(p.x0 + 1.20, p.x1 - 1.15, 1.25)
        ys_d = np.arange(p.y0 + front_pad, p.y1 - back_pad, 1.55)
    else:  # N
        xs_d = np.arange(p.x0 + 1.20, p.x1 - 1.15, 1.25)
        ys_d = np.arange(p.y0 + back_pad, p.y1 - front_pad, 1.55)

    desk_idx = 0
    for gx in xs_d:
        for gy in ys_d:
            if p.place("student_desk", "Desk", float(gx), float(gy), pod_rot, wall_margin=0.10):
                desk_idx += 1
                # Deterministic ~35% desk books resting cleanly on desktop z = zf + 0.751
                hval = (p.fnum * 73 + int(p.rm["id"]) * 31 + desk_idx * 17) % 100
                if hval < 35:
                    jitter = ((hval % 7) - 3) * 0.04
                    _place_instance(
                        p._next_name("DeskBooks", is_decor=True),
                        p.assets["desk_books"],
                        p.fcol,
                        (float(gx), float(gy), p.zf + 0.751),
                        pod_rot + jitter,
                    )
                    p.placed_count += 1

    p.add_room_wall_accents(podium_side=side, add_ac=True, add_clock=True, add_radiators=True, add_curtains=True)


def _furnish_tiered_classroom(p: RoomPlacer, mat_lib: dict[str, bpy.types.Material]) -> None:
    """2F 阶梯教室: watertight 4-tier wooden risers + North-wall podium + tiered desks sitting on exact tier heights."""
    side = "N"
    wall_half_t = p.wall_ht["N"]
    pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, p.x0, p.y0, p.x1, p.y1, p.zf)
    p.place(
        "podium",
        "Podium",
        pod_loc[0],
        pod_loc[1],
        pod_rot,
        pod_loc[2],
        wall_margin=-0.25,
        check_doors=False,
        check_keep_clear=False,
        check_overlap=False,
    )

    _, tiers = _build_tiered_hall_risers(p.x0, p.y0, p.x1, p.y1, p.zf, mat_lib, p.fcol)
    p.placed_count += 1

    # Place tidy rows of student desks resting cleanly on each tier's exact height
    desk_idx = 0
    for ty0, ty1, tz in tiers:
        gy = 0.5 * (ty0 + ty1) + 0.14  # Desk front toward North podium, chair safely inside South tier edge
        for gx in np.arange(p.x0 + 1.05, p.x1 - 2.90, 1.25):
            if p.place(
                "student_desk",
                "TierDesk",
                float(gx),
                float(gy),
                pod_rot,
                z=tz,
                wall_margin=0.05,
                check_doors=False,
            ):
                desk_idx += 1
                if ((desk_idx * 19 + 7) % 100) < 35:
                    _place_instance(
                        p._next_name("DeskBooks", is_decor=True),
                        p.assets["desk_books"],
                        p.fcol,
                        (float(gx), float(gy), tz + 0.751),
                        pod_rot,
                    )
                    p.placed_count += 1

    p.add_room_wall_accents(podium_side=side, add_ac=True, add_clock=True, add_radiators=False, add_curtains=True)


def _furnish_infirmary(p: RoomPlacer) -> None:
    """1F 保健室: center sickbed aligned on (cx, cy, zf) rot_z=0 + 2 side sickbeds + nurse desk & clinic gear."""
    # Center sickbed strictly aligned on room center (cx, cy, zf), rot_z=0 for `bed_保健室`!
    p.place("sickbed", "Sickbed", p.cx, p.cy, 0.0, check_doors=False, check_overlap=False)
    # 2 additional sickbeds cleanly along the East wing
    p.place("sickbed", "Sickbed", p.x1 - 2.15, p.cy + 1.85, 0.0)
    p.place("sickbed", "Sickbed", p.x1 - 2.15, p.cy - 1.85, 0.0)

    # Nurse's office desk on the West side facing East
    p.place("office_desk", "NurseDesk", p.x0 + 2.35, p.cy - 0.4, 0.0)
    # Medicine cabinets & stadiometer scale
    p.place_wall_hug("medicine_cabinet", "MedCabinet", "E", p.cy)
    p.place_wall_hug("medicine_cabinet", "MedCabinet", "N", p.x0 + 2.6)
    p.place_wall_hug("health_scale", "HealthScale", "N", p.x0 + 4.0)

    p.add_room_wall_accents(add_ac=True, add_clock=False, add_radiators=True, add_curtains=True, add_plant=True)


def _furnish_tatami(p: RoomPlacer) -> None:
    """2F 和室: ZERO Western sofas! Low chabudai + 4 zabuton centered so a cushion sits at (cx, cy) + shoji screens."""
    # Offset +0.60m North so the South pair of zabuton cushions sit right at room center (cx, cy) (`seat_和室`)!
    p.place("tatami_table", "TatamiTable", p.cx, p.cy + 0.60, 0.0)
    # Folding shoji screens along East & West solid walls
    p.place("shoji_screen", "ShojiScreen", p.in_x0 + 0.85, p.cy + 0.4, math.pi * 0.5)
    p.place("shoji_screen", "ShojiScreen", p.in_x1 - 0.85, p.cy + 0.4, math.pi * 0.5)
    p.add_room_wall_accents(add_ac=True, add_clock=False, add_radiators=False, add_curtains=False, add_plant=True)
    # Extra corner plant for serene Japanese ambiance
    _place_instance(
        p._next_name("PottedPlant", is_decor=True),
        p.assets["potted_plant"],
        p.fcol,
        (p.in_x1 - 0.55, p.in_y1 - 0.55, p.zf),
        0.0,
    )
    p.placed_count += 1


def _furnish_principal_office(p: RoomPlacer) -> None:
    """3F 校长室: mahogany executive desk + sofa reception corner + 2 bookshelves + display case."""
    # Executive desk in West half facing North toward entrance
    p.place("executive_desk", "ExecDesk", p.x0 + 3.6, p.y0 + 3.0, 0.0)
    # 2 bookshelves flush along West solid wall
    p.place_bookshelf_against_wall("W", p.y0 + 2.4)
    p.place_bookshelf_against_wall("W", p.y0 + 5.2)
    # Reception velvet sofa + tea table in East half facing West
    p.place("sofa", "ReceptionSofa", p.x1 - 2.1, p.cy - 0.3, math.pi)
    # Heritage display case along East solid wall
    p.place("display_case", "DisplayCase", p.in_x1 - 0.42, p.in_y1 - 1.4, math.pi * 0.5)
    p.add_room_wall_accents(add_ac=True, add_clock=False, add_radiators=True, add_curtains=True, add_plant=True)


def _furnish_home_ec(p: RoomPlacer) -> None:
    """2F 家政教室: 6 kitchen islands in cooking rows + 2 fridges + storage shelves + teacher podium."""
    side, wall_half_t = _pick_podium_wall(
        p.fnum, p.c0, p.r0, p.c1, p.r1, p.rm["id"], p.grid, p.rid_grid
    )
    pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, p.x0, p.y0, p.x1, p.y1, p.zf)
    p.place(
        "podium",
        "Podium",
        pod_loc[0],
        pod_loc[1],
        pod_rot,
        pod_loc[2],
        wall_margin=-0.25,
        check_doors=False,
        check_keep_clear=False,
        check_overlap=False,
    )
    for gx in (p.x0 + 4.0, p.x0 + 8.2, p.x0 + 12.4):
        for gy in (p.y0 + 2.5, p.y0 + 5.6):
            p.place("kitchen_island", "KitchenIsland", gx, gy, 0.0)
    p.place_wall_hug("fridge", "Fridge", "W", p.y0 + 2.6)
    p.place_wall_hug("fridge", "Fridge", "W", p.y0 + 4.4)
    p.place_wall_hug("storage_shelf", "StorageShelf", "W", p.y0 + 6.8)
    p.add_room_wall_accents(podium_side=side, add_ac=True, add_clock=True, add_radiators=True, add_curtains=True)


def _furnish_broadcast_room(p: RoomPlacer) -> None:
    """2F 放送室: keep 1.44m x 1.44m center clear for interactive Radio Console, broadcast desk & shelves."""
    # Broadcast mixing desk cleanly South of center radio console
    p.place("broadcast_desk", "BroadcastDesk", p.cx, p.y0 + 1.9, math.pi)
    p.place_bookshelf_against_wall("W", p.cy)
    p.place_wall_hug("storage_shelf", "StorageShelf", "E", p.cy)
    p.add_room_wall_accents(add_ac=True, add_clock=False, add_radiators=True, add_curtains=True, add_plant=True)


def _furnish_wc(p: RoomPlacer) -> None:
    """All 11 WCs: upgraded stalls with ajar doors along one wall + double ceramic sink/mirror on opposite wall."""
    is_west_wc = "西" in p.rname
    if is_west_wc:
        # Door is on E wall (`x1`, centered `cy`); stalls on W wall facing E (`rot_z = pi`)
        stall_x = p.in_x0 + 0.64
        for gy in np.arange(p.in_y0 + 0.85, p.in_y1 - 0.75, 1.35):
            p.place("wc", "Stall", stall_x, float(gy), math.pi, wall_margin=0.01)
        # Double sink/mirror units on E wall cleanly flanking the centered E door
        p.place_wall_hug("wc_sink", "Sink", "E", p.y0 + 1.65)
        p.place_wall_hug("wc_sink", "Sink", "E", p.y1 - 1.65)
    else:
        # Door on N or S corridor wall; stalls along E wall facing W (`rot_z = 0.0`), sinks on opposite W wall
        stall_x = p.in_x1 - 0.64
        for gy in np.arange(p.in_y0 + 0.90, p.in_y1 - 0.80, 1.35):
            p.place("wc", "Stall", stall_x, float(gy), 0.0, wall_margin=0.01)
        p.place_wall_hug("wc_sink", "Sink", "W", p.cy - 1.75)
        p.place_wall_hug("wc_sink", "Sink", "W", p.cy + 1.75)


def _furnish_utility_room(p: RoomPlacer) -> None:
    """Furnish all 13 previously empty utility rooms (locker room, machine rooms, warehouses, prep rooms, print room)."""
    if p.rname == "教职工更衣室":
        for gy in (p.y0 + 1.8, p.y0 + 3.8, p.y0 + 5.8):
            p.place_wall_hug("locker_bank", "StaffLocker", "W", gy)
            p.place_wall_hug("locker_bank", "StaffLocker", "E", gy)
        p.place("bench", "Bench", p.cx, p.y0 + 2.5, math.pi * 0.5)
        p.place("bench", "Bench", p.cx, p.y0 + 5.3, math.pi * 0.5)
        return

    if p.cat == "machine" or "机械室" in p.rname:
        walls = p.solid_walls()
        placed_panels = 0
        for s in walls[:2]:
            u0 = (p.in_y0 + 1.2) if s in ("E", "W") else (p.in_x0 + 1.2)
            u1 = (p.in_y1 - 1.2) if s in ("E", "W") else (p.in_x1 - 1.2)
            for pos in np.arange(u0, u1, 2.0):
                if placed_panels < 3:
                    if p.place_wall_hug("machine_panel", "Switchgear", s, float(pos)):
                        placed_panels += 1
                else:
                    p.place_wall_hug("storage_shelf", "PartsRack", s, float(pos))
        # Ensure at least one storage shelf + panels in smaller machine rooms
        p.place("storage_shelf", "PartsRack", p.cx + 1.6, p.cy, 0.0)
        if placed_panels == 0:
            p.place("machine_panel", "Switchgear", p.cx - 1.2, p.cy, 0.0)
        return

    if p.rname == "印刷室":
        for gy in (p.y0 + 2.0, p.y0 + 4.4):
            p.place_wall_hug("storage_shelf", "PaperRack", "W", gy)
        p.place("office_desk", "PrintDesk", p.x1 - 1.65, p.y0 + 2.2, math.pi)
        p.place("office_desk", "PrintDesk", p.x1 - 1.65, p.y0 + 4.8, math.pi)
        p.place("comp_desk", "LayoutPC", p.cx - 0.1, p.y0 + 1.5, -math.pi * 0.5)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True)
        return

    # Warehouses (`仓库_*`) & Prep/Equipment rooms (`准备室_*`)
    candidate_walls = p.solid_walls()
    if not candidate_walls:
        candidate_walls = [s for s in ("W", "E", "S", "N") if s not in p.door_sides]
    for s in candidate_walls[:3]:
        u0 = (p.in_y0 + 1.1) if s in ("E", "W") else (p.in_x0 + 1.1)
        u1 = (p.in_y1 - 1.1) if s in ("E", "W") else (p.in_x1 - 1.1)
        for pos in np.arange(u0, u1 + 0.05, 1.95):
            p.place_wall_hug("storage_shelf", "Rack", s, float(pos))
    # Add center storage island in spacious warehouses (e.g. 12m x 9m)
    if p.w >= 9.0 and p.h >= 7.5:
        p.place("storage_shelf", "CenterRack", p.cx - 1.6, p.cy, 0.0)
        p.place("storage_shelf", "CenterRack", p.cx + 1.6, p.cy, 0.0)
    if p.placed_count == 0:
        p.place("storage_shelf", "Rack", p.cx, p.cy, 0.0, check_doors=False)


def _furnish_bespoke_club_or_music(p: RoomPlacer) -> bool:
    """Furnish all lore-specific club & music rooms. Returns True if handled."""
    rn = p.rname

    if rn == "轻音部":
        # Keep +X blackboard (x1 - 1.25 .. x1) 100% clear! Door is on S wall (y0).
        p.place("drum_kit", "DrumKit", p.x0 + 3.2, p.y1 - 2.3, math.pi)
        p.place_wall_hug("amp_stack", "AmpStack", "W", p.y0 + 3.5)
        p.place_wall_hug("amp_stack", "AmpStack", "W", p.y0 + 6.0)
        p.place("guitar_stand", "Guitar", p.x0 + 1.6, p.y0 + 1.7, 0.3)
        p.place("guitar_stand", "Guitar", p.x0 + 2.6, p.y0 + 1.7, -0.2)
        p.place("keyboard_stand", "Keyboard", p.x0 + 5.6, p.y1 - 2.2, 0.0)
        # Tea & band chill area cleanly clear of +X blackboard & S door
        p.place("lounge_table", "LoungeTable", p.x1 - 3.3, p.y1 - 2.2, 0.0)
        p.place("sofa", "BandSofa", p.x1 - 4.4, p.y0 + 2.8, 0.0)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return True

    if rn == "重音部":
        # Heavy rock / metal wall of 4 amp stacks + drums + 3 guitars + synth + spotlight
        p.place("drum_kit", "DrumKit", p.cx - 1.2, p.y0 + 2.4, 0.0)
        for idx_a, ay in enumerate((p.y0 + 2.0, p.y0 + 3.4, p.y0 + 4.8, p.y0 + 6.2)):
            p.place_wall_hug("amp_stack", "AmpStack", "W", ay)
        for gx in (p.cx + 1.8, p.cx + 2.8, p.cx + 3.8):
            p.place("guitar_stand", "Guitar", gx, p.y0 + 1.8, 0.15)
        p.place("keyboard_stand", "Keyboard", p.cx + 2.4, p.cy + 0.8, math.pi)
        p.place("spotlight", "Spotlight", p.x1 - 1.4, p.y1 - 1.5, math.pi * 0.25)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True)
        return True

    if rn == "爵士乐部":
        # Vintage classical jazz club: upright piano, drums, 2 brass stands, sofa, tea table, bookshelves
        p.place("upright_piano", "UprightPiano", p.in_x0 + 0.36, p.cy, math.pi)
        p.place("drum_kit", "DrumKit", p.x0 + 3.5, p.y0 + 2.3, 0.0)
        p.place("brass_stand", "BrassStand", p.x0 + 2.5, p.y1 - 2.2, 0.4)
        p.place("brass_stand", "BrassStand", p.x0 + 4.2, p.y1 - 2.2, -0.3)
        p.place("sofa", "JazzSofa", p.x1 - 3.6, p.y0 + 2.4, math.pi)
        p.place("tea_table", "TeaTable", p.cx + 2.2, p.y1 - 2.6, 0.0)
        p.place_bookshelf_against_wall("E", p.y0 + 2.6)
        p.place_bookshelf_against_wall("E", p.y0 + 5.6)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return True

    if rn == "文学部":
        # Monthly themed tea gatherings: 2 tea tables, 3 bookshelves, cozy sofa & plants
        p.place("tea_table", "TeaTable", p.cx - 2.4, p.cy - 0.1, 0.0)
        p.place("tea_table", "TeaTable", p.cx + 0.5, p.cy - 0.1, 0.0)
        p.place_bookshelf_against_wall("W", p.y0 + 2.6)
        p.place_bookshelf_against_wall("W", p.y0 + 5.8)
        p.place_bookshelf_against_wall("E", p.y0 + 2.4)
        p.place("sofa", "ReadingSofa", p.x1 - 1.65, p.cy + 2.2, math.pi)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return True

    if rn == "棋牌社":
        # Console shelf (FC..PS5 Pro + TV) + sofa + RTS/galgame PC + 3 board game tables + bookshelves
        p.place_wall_hug("console_shelf", "ConsoleShelf", "E", p.cy)
        p.place("sofa", "GamerSofa", p.x1 - 3.4, p.cy, 0.0)
        p.place("comp_desk", "GamingPC", p.x0 + 2.1, p.y0 + 2.0, math.pi)
        for gx in (p.x0 + 2.6, p.x0 + 5.0, p.x0 + 7.4):
            p.place("game_table", "GameTable", gx, p.y0 + 4.8, 0.0)
        p.place_bookshelf_against_wall("S", p.cx + 1.0)
        p.place_bookshelf_against_wall("S", p.cx - 2.0)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return True

    if rn == "绘画部":
        # 7 easels arranged naturally + teacher podium + storage shelves + plants
        side, wall_half_t = _pick_podium_wall(
            p.fnum, p.c0, p.r0, p.c1, p.r1, p.rm["id"], p.grid, p.rid_grid
        )
        pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, p.x0, p.y0, p.x1, p.y1, p.zf)
        p.place("podium", "Podium", pod_loc[0], pod_loc[1], pod_rot, pod_loc[2], wall_margin=-0.25, check_doors=False)
        easel_spots = [
            (p.x0 + 2.6, p.y0 + 3.0, 0.35),
            (p.x0 + 4.4, p.y0 + 3.0, 0.15),
            (p.x0 + 6.4, p.y0 + 3.0, -0.15),
            (p.x0 + 8.2, p.y0 + 3.0, -0.35),
            (p.x0 + 3.2, p.y1 - 2.4, 0.25),
            (p.x0 + 5.4, p.y1 - 2.4, 0.0),
            (p.x0 + 7.6, p.y1 - 2.4, -0.25),
        ]
        for ex, ey, rz in easel_spots:
            p.place("easel", "Easel", ex, ey, rz)
        p.place_wall_hug("storage_shelf", "ArtSupply", "W", p.y0 + 2.8)
        p.place_wall_hug("storage_shelf", "ArtSupply", "W", p.y0 + 5.8)
        p.add_room_wall_accents(podium_side=side, add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return True

    if rn == "影研社":
        # CRITICAL: Keep +X blackboard (x1 - 1.25..x1) AND -X photo wall (x0..x0 + 1.25) 100% clear!
        # Room is x=[48,57] (9m), y=[67.5,79.5] (12m), E=CORR, S=RM. Safe X zone = [49.4, 55.5].
        p.place_wall_hug("storage_shelf", "FilmGear", "S", p.cx - 1.2)
        p.place_wall_hug("storage_shelf", "FilmGear", "S", p.cx + 1.2)
        p.place("comp_desk", "EditStation", p.cx - 1.5, p.y0 + 2.4, -math.pi * 0.5)
        p.place("sofa", "FilmSofa", p.cx + 1.1, p.y0 + 2.9, math.pi * 0.5)
        p.place("camera_tripod", "CinemaCam", p.cx - 1.0, p.y1 - 2.6, -0.3)
        p.place("camera_tripod", "CinemaCam", p.cx + 1.1, p.y1 - 3.4, 0.4)
        p.place("spotlight", "StudioLight", p.cx - 1.8, p.y1 - 1.4, -0.6)
        p.place("spotlight", "StudioLight", p.cx + 1.8, p.y1 - 1.4, 0.6)
        p.add_room_wall_accents(add_ac=True, add_radiators=False, add_curtains=True, add_plant=True)
        return True

    if rn == "园艺部":
        # 4 flower/seedling shelves + lounge table + storage shelf + lush potted plants
        for px in (p.x0 + 2.2, p.x0 + 4.4, p.x0 + 6.6, p.x0 + 8.8):
            p.place("plant_shelf", "PlantShelf", px, p.y0 + 2.0, 0.0)
        p.place("lounge_table", "GardenTable", p.cx, p.cy + 1.1, 0.0)
        p.place_wall_hug("storage_shelf", "ToolRack", "W", p.cy)
        for dx, dy in ((1.0, 1.0), (1.0, 7.6), (10.6, 1.0), (10.6, 7.6)):
            _place_instance(
                p._next_name("PottedPlant", is_decor=True),
                p.assets["potted_plant"],
                p.fcol,
                (p.x0 + dx, p.y0 + dy, p.zf),
                0.0,
            )
            p.placed_count += 1
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True)
        return True

    if rn == "军事部":
        # Center tactical sand table + 2 bookshelves + display case + storage shelves
        p.place("tactical_table", "SandTable", p.cx, p.cy + 0.3, 0.0)
        p.place_bookshelf_against_wall("W", p.y0 + 2.8)
        p.place_bookshelf_against_wall("W", p.y0 + 5.8)
        p.place("display_case", "ModelCase", p.in_x1 - 0.55, p.cy + 0.5, math.pi * 0.5)
        p.place_wall_hug("storage_shelf", "GearRack", "E", p.y0 + 2.0)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return True

    if rn == "魔法研究社":
        # Center velvet crystal-ball magic table + sofa + tea table (lunch hideout) + bookshelves + plants
        p.place("magic_table", "MagicTable", p.cx - 1.5, p.cy + 0.6, 0.0)
        p.place("sofa", "HideoutSofa", p.x1 - 3.6, p.cy + 1.4, math.pi)
        p.place("tea_table", "LunchTeaTable", p.cx + 2.4, p.y0 + 3.0, 0.0)
        p.place_bookshelf_against_wall("W", p.y0 + 2.8)
        p.place_bookshelf_against_wall("W", p.y0 + 5.8)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return True

    if rn == "话剧社":
        # 2 costume racks + 2 spotlights + tall practice wall mirror + 2 benches + storage shelf
        p.place("costume_rack", "CostumeRack", p.x0 + 1.3, p.y0 + 3.2, math.pi * 0.5)
        p.place("costume_rack", "CostumeRack", p.x0 + 1.3, p.y0 + 6.2, math.pi * 0.5)
        p.place("spotlight", "StageLight", p.cx - 1.6, p.y1 - 1.6, -0.4)
        p.place("spotlight", "StageLight", p.cx + 1.6, p.y1 - 1.6, 0.4)
        p.place_wall_mount("wall_mirror", "PracticeMirror", "E", p.cy, p.zf)
        p.place("bench", "RehearsalBench", p.cx - 1.6, p.y0 + 2.6, 0.0)
        p.place("bench", "RehearsalBench", p.cx + 1.6, p.y0 + 2.6, 0.0)
        p.place_wall_hug("storage_shelf", "PropsRack", "W", p.y1 - 1.3)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True)
        return True

    if rn in ("辩论部", "辩论社"):
        # Podium + 2 facing conference tables (pro/con benches) + bookshelves
        side, wall_half_t = _pick_podium_wall(
            p.fnum, p.c0, p.r0, p.c1, p.r1, p.rm["id"], p.grid, p.rid_grid
        )
        pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, p.x0, p.y0, p.x1, p.y1, p.zf)
        p.place("podium", "Podium", pod_loc[0], pod_loc[1], pod_rot, pod_loc[2], wall_margin=-0.25, check_doors=False)
        p.place("conference_table", "ProBench", p.cx - 1.0, p.y0 + 1.9, math.pi * 0.5)
        p.place("conference_table", "ConBench", p.cx - 1.0, p.y1 - 2.85, math.pi * 0.5)
        p.place_bookshelf_against_wall("W", p.y0 + 2.6)
        p.place_bookshelf_against_wall("W", p.y0 + 5.8)
        p.add_room_wall_accents(podium_side=side, add_ac=True, add_clock=True, add_radiators=True, add_curtains=True)
        return True

    if rn == "合唱部":
        # Upright piano on solid E wall + 2 music stands + tidy rows of choir benches + bookshelf
        p.place("upright_piano", "UprightPiano", p.in_x1 - 0.36, p.cy, 0.0)
        p.place("brass_stand", "MusicStand", p.x1 - 2.3, p.cy - 1.5, -math.pi * 0.5)
        p.place("brass_stand", "MusicStand", p.x1 - 2.3, p.cy + 1.5, -math.pi * 0.5)
        for gx in (p.x0 + 2.8, p.x0 + 4.8, p.x0 + 6.8):
            for gy in (p.y0 + 2.6, p.y0 + 5.8):
                p.place("bench", "ChoirBench", gx, gy, math.pi * 0.5)
        p.place_bookshelf_against_wall("W", p.cy)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return True

    if rn == "音乐教室":
        # Grand piano on North front + 2 brass stands + neat rows of student desks facing North
        p.place("piano", "GrandPiano", p.cx - 0.5, p.y1 - 2.4, math.pi * 0.5)
        p.place("brass_stand", "MusicStand", p.cx - 3.0, p.y1 - 2.2, 0.3)
        p.place("brass_stand", "MusicStand", p.cx + 2.6, p.y1 - 2.2, -0.3)
        for gx in np.arange(p.x0 + 1.5, p.x1 - 2.2, 1.45):
            for gy in np.arange(p.y0 + 2.0, p.y1 - 4.8, 1.75):
                p.place("student_desk", "MusicSeat", float(gx), float(gy), math.pi * 0.5)
        p.add_room_wall_accents(add_ac=True, add_clock=True, add_radiators=True, add_curtains=True)
        return True

    return False


def _furnish_library_or_study(p: RoomPlacer) -> None:
    """Furnish all library rooms, archives, quiet study halls & seminar spaces."""
    rn = p.rname

    if rn == "图书室_1F":
        # Iconic Main Library 1F (9m x 27m): counter desk + catalog PC + heirloom display case + stacks + lounge
        p.place("office_desk", "LibCounter", p.x0 + 2.0, p.y1 - 3.2, 0.0)
        p.place("comp_desk", "CatalogPC", p.x0 + 2.0, p.y1 - 5.4, 0.0)
        p.place("display_case", "GenjiCase", p.cx + 1.0, p.y1 - 4.0, 0.0)
        # Rows of bookshelves in central stacks
        for gx in (p.x0 + 2.0, p.x0 + 4.5, p.x0 + 7.0):
            for gy in np.arange(p.y0 + 6.5, p.y1 - 7.5, 2.75):
                p.place("bookshelf", "Stack", float(gx), float(gy), 0.0)
        # Cozy sunlit reading lounge in South bay
        p.place("lounge_table", "ReadLounge", p.cx - 1.6, p.y0 + 2.8, 0.0)
        p.place("lounge_table", "ReadLounge", p.cx + 1.8, p.y0 + 2.8, 0.0)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return

    if rn == "图书室_2F":
        # Library 2F (9m x 18m): rows of stacks + study carrels along East window wall + display case
        p.place("display_case", "ArchiveCase", p.cx, p.y1 - 2.2, 0.0)
        for gx in (p.x0 + 2.0, p.x0 + 4.4):
            for gy in np.arange(p.y0 + 2.2, p.y1 - 4.0, 2.75):
                p.place("bookshelf", "Stack", float(gx), float(gy), 0.0)
        for gy in np.arange(p.y0 + 2.5, p.y1 - 3.5, 2.25):
            p.place("study_carrel", "Carrel", p.x1 - 1.35, float(gy), -math.pi * 0.5)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return

    if rn == "静音自习室":
        # 2F Quiet Study Hall (18m x 9m): iconic rows of study carrels w/ emerald banker lamps + West bookshelves
        p.place_bookshelf_against_wall("W", p.y0 + 2.6)
        p.place_bookshelf_against_wall("W", p.y0 + 5.8)
        for gx in np.arange(p.x0 + 2.8, p.x1 - 1.6, 2.10):
            for gy in (p.y0 + 2.2, p.y0 + 4.7, p.y0 + 7.1):
                p.place("study_carrel", "Carrel", float(gx), float(gy), 0.0)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return

    if rn == "阅览室":
        # Library 1F reading room (x=[165, 171], y=[25.5, 37.5], clear of stair landing x<166.2)
        for gy in (p.y0 + 2.4, p.y0 + 5.6, p.y0 + 8.8):
            p.place("study_carrel", "ReadCarrel", p.x1 - 1.5, float(gy), -math.pi * 0.5)
        p.place("lounge_table", "ReadTable", p.x0 + 2.5, p.y0 + 3.0, 0.0)
        p.place("lounge_table", "ReadTable", p.x0 + 2.5, p.y0 + 7.5, 0.0)
        p.add_room_wall_accents(add_ac=True, add_plant=True)
        return

    if rn.startswith("研讨空间"):
        # Open-plan 2F/3F seminar spaces (18m x 12m): round lounge tables, sofas, wall bookshelves & plants
        for gx in (p.x0 + 4.5, p.x0 + 9.2, p.x0 + 13.8):
            p.place("lounge_table", "SeminarTable", gx, p.cy + 1.6, 0.0)
        p.place("lounge_table", "SeminarTable", p.x0 + 9.2, p.cy - 2.3, 0.0)
        p.place("sofa", "SeminarSofa", p.x0 + 3.6, p.cy - 2.2, 0.0)
        p.place("sofa", "SeminarSofa", p.x1 - 3.6, p.cy - 2.2, math.pi)
        p.place_bookshelf_against_wall("W", p.cy - 1.6)
        p.place_bookshelf_against_wall("W", p.cy + 1.8)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return

    # Archives & smaller reference rooms (`资料室_1F西`, `资料室_1F东`, `档案室`)
    for gx in np.arange(p.in_x0 + 1.0, p.in_x1 - 0.9, 2.05):
        for gy in np.arange(p.in_y0 + 1.6, p.in_y1 - 1.5, 2.75):
            p.place("bookshelf", "ArchiveShelf", float(gx), float(gy), 0.0)
    p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True)


def _furnish_room(p: RoomPlacer, mat_lib: dict[str, bpy.types.Material]) -> None:
    """Dispatch each of the 97 MainBuilding rooms to its exact tailored preset."""
    rn = p.rname
    cat = p.cat

    # 1) Tier-1 Priority Bespoke Rooms
    if rn == "保健室" or cat == "infirmary":
        _furnish_infirmary(p)
        return
    if rn == "和室" or cat == "tatami":
        _furnish_tatami(p)
        return
    if rn == "校长室":
        _furnish_principal_office(p)
        return
    if rn == "阶梯教室" or cat == "tiered_classroom":
        _furnish_tiered_classroom(p, mat_lib)
        return
    if rn == "家政教室":
        _furnish_home_ec(p)
        return
    if rn == "放送室":
        _furnish_broadcast_room(p)
        return
    if cat == "wc" or rn.startswith("WC_"):
        _furnish_wc(p)
        return

    # 2) All 13 Utility Rooms + Print Room
    if cat in ("storage", "machine") or rn in ("教职工更衣室", "印刷室"):
        _furnish_utility_room(p)
        return

    # 3) All Bespoke Club & Music Rooms
    if _furnish_bespoke_club_or_music(p):
        return

    # 4) Library, Quiet Study & Seminar Rooms
    if cat in ("library", "study"):
        _furnish_library_or_study(p)
        return

    # 5) Classrooms
    if cat == "classroom":
        _furnish_classroom(p)
        return

    # 6) Science Labs (`理科教室_*`, `理科部`)
    if cat == "lab":
        side, wall_half_t = _pick_podium_wall(
            p.fnum, p.c0, p.r0, p.c1, p.r1, p.rm["id"], p.grid, p.rid_grid
        )
        pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, p.x0, p.y0, p.x1, p.y1, p.zf)
        p.place("podium", "Podium", pod_loc[0], pod_loc[1], pod_rot, pod_loc[2], wall_margin=-0.25, check_doors=False)
        back_side = _opposite_side(side)
        if not p.wall_is_ext[back_side] and back_side not in p.door_sides:
            u0 = (p.in_y0 + 1.5) if back_side in ("E", "W") else (p.in_x0 + 1.5)
            u1 = (p.in_y1 - 1.5) if back_side in ("E", "W") else (p.in_x1 - 1.5)
            for pos in np.arange(u0, u1, 2.2):
                p.place_wall_hug("storage_shelf", "LabCabinet", back_side, float(pos))
        if side == "E":
            xs_l = np.arange(p.x0 + 2.0, p.x1 - 2.3, 2.8)
            ys_l = np.arange(p.y0 + 1.8, p.y1 - 1.6, 3.0)
        elif side == "W":
            xs_l = np.arange(p.x0 + 2.3, p.x1 - 2.0, 2.8)
            ys_l = np.arange(p.y0 + 1.8, p.y1 - 1.6, 3.0)
        elif side == "S":
            xs_l = np.arange(p.x0 + 1.8, p.x1 - 1.6, 3.0)
            ys_l = np.arange(p.y0 + 2.3, p.y1 - 2.0, 2.8)
        else:
            xs_l = np.arange(p.x0 + 1.8, p.x1 - 1.6, 3.0)
            ys_l = np.arange(p.y0 + 2.0, p.y1 - 2.3, 2.8)
        for gx in xs_l:
            for gy in ys_l:
                p.place("lab_bench", "LabBench", float(gx), float(gy), pod_rot)
        p.add_room_wall_accents(podium_side=side, add_ac=True, add_clock=True, add_radiators=True, add_curtains=True)
        return

    # 7) Computer Rooms & Computer Club (`计算机教室`, `电脑社`)
    if cat == "computer":
        side, wall_half_t = _pick_podium_wall(
            p.fnum, p.c0, p.r0, p.c1, p.r1, p.rm["id"], p.grid, p.rid_grid
        )
        pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, p.x0, p.y0, p.x1, p.y1, p.zf)
        if rn == "计算机教室":
            p.place("podium", "Podium", pod_loc[0], pod_loc[1], pod_rot, pod_loc[2], wall_margin=-0.25, check_doors=False)
            if side == "S":
                xs_c = np.arange(p.x0 + 1.5, p.x1 - 1.4, 1.85)
                ys_c = np.arange(p.y0 + 2.4, p.y1 - 1.5, 2.15)
            elif side == "N":
                xs_c = np.arange(p.x0 + 1.5, p.x1 - 1.4, 1.85)
                ys_c = np.arange(p.y0 + 1.5, p.y1 - 2.4, 2.15)
            else:
                xs_c = np.arange(p.x0 + 1.8, p.x1 - 2.2, 2.15)
                ys_c = np.arange(p.y0 + 1.4, p.y1 - 1.4, 1.85)
            for gx in xs_c:
                for gy in ys_c:
                    p.place("comp_desk", "PC", float(gx), float(gy), pod_rot)
        else:
            # 电脑社: gaming/coding PC cluster + server rack / console corner
            for gx in np.arange(p.x0 + 2.0, p.x1 - 2.2, 2.3):
                for gy in np.arange(p.y0 + 1.8, p.y1 - 1.8, 2.0):
                    p.place("comp_desk", "ClubPC", float(gx), float(gy), 0.0)
            p.place_wall_hug("storage_shelf", "ServerRack", "W", p.cy)
        p.add_room_wall_accents(podium_side=side if rn == "计算机教室" else None, add_ac=True, add_radiators=True, add_curtains=True)
        return

    # 8) Meeting Rooms & Student Council (`会议室_*`, `讨论室`, `学生会办公室`)
    if cat == "meeting" or rn == "学生会办公室":
        if rn == "讨论室":
            for gy in (p.y0 + 2.5, p.y0 + 5.8, p.y0 + 9.0):
                p.place("lounge_table", "DiscussTable", p.cx + 0.4, float(gy), 0.0)
            p.place_bookshelf_against_wall("E", p.cy)
            p.add_room_wall_accents(add_ac=True, add_plant=True)
            return
        if rn == "学生会办公室":
            p.place("conference_table", "CouncilTable", p.cx + 0.6, p.cy - 0.3, math.pi * 0.5)
            p.place("office_desk", "PresDesk", p.x0 + 2.1, p.y0 + 2.4, 0.0)
            p.place("office_desk", "SecDesk", p.x0 + 2.1, p.y0 + 5.2, 0.0)
            p.place_bookshelf_against_wall("E", p.y0 + 2.8)
            p.place("display_case", "TrophyCase", p.in_x1 - 0.55, p.y0 + 6.0, math.pi * 0.5)
            p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
            return
        n_tables = max(1, int((p.w - 2.0) // 4.5))
        step_x = (p.w - 2.0) / n_tables
        for i in range(n_tables):
            tx = p.x0 + 1.0 + (i + 0.5) * step_x
            p.place("conference_table", "ConfTable", tx, p.cy - 0.2, 0.0)
        sw = p.solid_walls()
        if sw:
            p.place_bookshelf_against_wall(sw[0], p.cy if sw[0] in ("E", "W") else p.cx)
        if len(sw) >= 2:
            s2 = sw[1]
            if s2 in ("E", "W"):
                px = (p.in_x1 - 0.50) if s2 == "E" else (p.in_x0 + 0.50)
                p.place("display_case", "DisplayCase", px, p.cy, math.pi * 0.5)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return

    # 9) Reception & Faculty Lounges (`第一接待室`, `第二接待室`, `教职工休息室`)
    if cat == "reception":
        p.place("sofa", "Sofa", p.cx - 2.2, p.cy - 0.2, 0.0)
        if p.w >= 8.0:
            p.place("sofa", "Sofa", p.cx + 2.2, p.cy - 0.2, math.pi)
        p.place_bookshelf_against_wall("W", p.cy)
        p.place("tea_table", "TeaTable", p.cx, p.y0 + 2.0, 0.0)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return

    # 10) Offices (`办公室_*`, `学生指导室`, `校友会办公室`)
    if cat == "office":
        sw = p.solid_walls()
        if sw:
            s0 = sw[0]
            p.place_bookshelf_against_wall(s0, (p.cy - 1.5) if s0 in ("E", "W") else (p.cx - 1.5))
            p.place_wall_hug("locker_bank", "OfficeLocker", s0, (p.cy + 1.8) if s0 in ("E", "W") else (p.cx + 1.8))
        for gx in np.arange(p.in_x0 + 1.65, p.in_x1 - 1.25, 2.55):
            for gy in np.arange(p.in_y0 + 1.55, p.in_y1 - 1.55, 2.25):
                p.place("office_desk", "OffDesk", float(gx), float(gy), 0.0)
        if p.placed_count == 0:
            p.place("office_desk", "OffDesk", p.cx, p.cy - 0.4, 0.0)
        p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)
        return

    # 11) Generic Club / Fallback (guarantees 0 empty rooms!)
    p.place("lounge_table", "ClubTable", p.cx - 1.2, p.cy, 0.0)
    p.place("sofa", "ClubSofa", p.cx + 1.6, p.cy, math.pi)
    sw = p.solid_walls()
    if sw:
        p.place_bookshelf_against_wall(sw[0], p.cy if sw[0] in ("E", "W") else p.cx)
    p.add_room_wall_accents(add_ac=True, add_radiators=True, add_curtains=True, add_plant=True)


def _furnish_corridors_and_lore(
    assets: dict[str, bpy.types.Mesh],
    cols: dict[int, bpy.types.Collection],
) -> int:
    """Furnish 1F lobby shoe hall, atrium public grand piano, Dustie robot, warning signs, 2F vending alcoves & corridor props."""
    count = 0

    def put(fnum: int, name: str, key: str, loc: tuple[float, float, float], rot_z: float = 0.0) -> None:
        nonlocal count
        _place_instance(name, assets[key], cols[fnum], loc, rot_z)
        count += 1

    z1 = config.floor_z(1)
    z2 = config.floor_z(2)
    z3 = config.floor_z(3)

    # --- 1F Entrance Shoe Hall (x=[138, 150], y=[13.5, 25.5]) ---
    sx0, sy0, sx1, sy1 = config.bbox_to_world(92, 108, 100, 116)
    for i, lx in enumerate((sx0 + 1.8, sx0 + 4.8, sx0 + 7.8, sx0 + 10.2), 1):
        put(1, f"Lobby_ShoeLocker_{i:02d}", "shoe_locker", (lx, 0.5 * (sy0 + sy1), z1), 0.0)
    put(1, "Lobby_1F_ShoeBench_01", "bench", (sx0 + 3.3, sy1 - 2.6, z1), 0.0)
    put(1, "Lobby_1F_ShoeBench_02", "bench", (sx0 + 8.7, sy1 - 2.6, z1), 0.0)
    put(1, "Lobby_1F_TrophyCase_01", "display_case", (sx1 - 0.52, sy0 + 4.0, z1), math.pi * 0.5)
    put(1, "Decor_1F_LobbyNoticeBoard", "notice_board", (sx0 + 0.10, sy1 - 3.0, z1 + 1.55), -math.pi * 0.5)

    # --- 1F Central Atrium Public Grand Piano (学校公共钢琴) ---
    # Sunlit 15m x 15m atrium foyer (x=[123..138], y=[25.5..40.5]); >= 4.0m clearance all around!
    put(1, "Lobby_1F_PublicGrandPiano", "piano", (130.5, 35.5, z1), -math.pi * 0.5)

    # --- Dustie·Kelovasah Robot + "不要让机器人上二楼" Warning Signs ---
    put(1, "Dustie_1F_Robot", "dustie_robot", (126.0, 29.8, z1), math.pi * 0.35)
    put(1, "Decor_1F_WarningSign_01", "warning_sign", (123.6, 28.85, z1), math.pi * 0.5)
    put(1, "Decor_1F_WarningSign_02", "warning_sign", (152.3, 28.85, z1), -math.pi * 0.5)

    # --- 1F Confession Wall (表白墙) & North Foyer Bulletin Board ---
    put(1, "Decor_1F_ConfessionWall", "notice_board", (148.5, 31.42, z1 + 1.55), math.pi)
    put(1, "Decor_1F_NoticeBoard_North", "notice_board", (126.10, 75.0, z1 + 1.55), -math.pi * 0.5)

    # --- 2F Staircase Vending Machines & Rest Tables (PDF p.18) + 1F/3F Foyer Vending ---
    # Wide 9m North-East Foyer (x=[126, 135], y=[58.5, 79.5]), tucked flush against West stair wall (x=126.0)
    for fnum, zf in ((1, z1), (2, z2), (3, z3)):
        put(fnum, f"Corridor_{fnum}F_VendingRed_01", "vending_machine", (126.46, 73.5, zf), math.pi * 0.5)
        put(fnum, f"Corridor_{fnum}F_VendingBlue_01", "vending_blue", (126.46, 75.0, zf), math.pi * 0.5)
        put(fnum, f"Corridor_{fnum}F_RestBench_01", "bench", (126.38, 77.2, zf), math.pi * 0.5)

    # Extra 2F vending & rest alcove in 2F NE Foyer + 2F SE Main Hall Foyer (x=[138, 153], y=[25.5, 31.5])
    put(2, "Corridor_2F_RestTable_01", "lounge_table", (132.5, 74.5, z2), 0.0)
    put(2, "Corridor_2F_VendingRed_02", "vending_machine", (148.0, 31.04, z2), 0.0)
    put(2, "Corridor_2F_VendingBlue_02", "vending_blue", (149.4, 31.04, z2), 0.0)
    put(2, "Corridor_2F_RestBench_02", "bench", (151.3, 31.12, z2), 0.0)
    put(2, "Decor_2F_NoticeBoard_01", "notice_board", (126.10, 72.0, z2 + 1.55), -math.pi * 0.5)
    put(3, "Decor_3F_NoticeBoard_01", "notice_board", (126.10, 72.0, z3 + 1.55), -math.pi * 0.5)

    # --- 1F-3F Corridor Handwashing Troughs (手洗い場), Fire Hydrants & Potted Plants ---
    # All tucked cleanly along solid corridor walls leaving >= 2.4m clear walkway!
    for fnum, zf in ((1, z1), (2, z2), (3, z3)):
        # Outside WC_*北 (x=65.2, flush against y=70.5 North wall, >3m West of WC door at x=69.0)
        put(fnum, f"Corridor_{fnum}F_Sink_North", "corridor_sink", (65.2, 70.14, zf), 0.0)
        # Outside WC_*东 (x=159.5, flush against y=40.5 South wall, >3m East of WC door at x=156.0)
        put(fnum, f"Corridor_{fnum}F_Sink_East", "corridor_sink", (159.5, 40.86, zf), math.pi)
        # 3 zero-collision fire hydrant cabinets per floor
        put(fnum, f"Decor_{fnum}F_FireHydrant_01", "fire_hydrant", (87.0, 70.42, zf), math.pi)
        put(fnum, f"Decor_{fnum}F_FireHydrant_02", "fire_hydrant", (42.0, 31.58, zf), 0.0)
        put(fnum, f"Decor_{fnum}F_FireHydrant_03", "fire_hydrant", (138.08, 38.8, zf), math.pi * 0.5)
        # Foyer potted plants in wide corners
        put(fnum, f"Decor_{fnum}F_CorrPlant_01", "potted_plant", (126.5, 78.7, zf), 0.0)
        put(fnum, f"Decor_{fnum}F_CorrPlant_02", "potted_plant", (134.5, 78.7, zf), 0.0)
        put(fnum, f"Decor_{fnum}F_CorrPlant_03", "potted_plant", (138.6, 26.2, zf), 0.0)
        put(fnum, f"Decor_{fnum}F_CorrPlant_04", "potted_plant", (152.2, 26.2, zf), 0.0)

    return count


def _furnish_open_venues(
    assets: dict[str, bpy.types.Mesh],
    cols: dict[int, bpy.types.Collection],
) -> tuple[int, int]:
    """Furnish all 4 newly opened venues (食堂, 校史馆, 天文台, 屋上 观海天台) + 27 new interior pendant lamps.

    Returns `(total_placed, venue_lamps_placed)`.
    """
    total = 0
    lamp_count = 0

    def put(fnum: int, name: str, key: str, loc: tuple[float, float, float], rot_z: float = 0.0) -> None:
        nonlocal total, lamp_count
        _place_instance(name, assets[key], cols[fnum], loc, rot_z)
        total += 1
        if key == "pendant_lamp":
            lamp_count += 1

    # =========================================================================
    # 1) 食堂 (Canteen) 1F (z=0.34, ceil=3.65) & 2F (z=3.90, ceil=7.25)
    # Interior: x=[90.28, 113.72], y=[85.78, 103.22]
    # Clear of NW stair [90.28, 92.81] x [92.74, 99.90] & South door [99.5, 104.5] x [85.5, 88.8]
    # =========================================================================
    zc1 = 0.34
    # North wall serving counters (local -Y sneeze guard & tray rail face South at rot_z = 0.0!)
    for idx, cx in enumerate((96.5, 102.0, 107.5), 1):
        put(1, f"Canteen_1F_Counter_{idx:02d}", "canteen_counter", (cx, 102.15, zc1), 0.0)
    # East wall dessert showcases & beverage fridge (facing West into dining hall)
    put(1, "Canteen_1F_DessertCase_01", "display_case", (113.10, 95.5, zc1), math.pi * 0.5)
    put(1, "Canteen_1F_DessertCase_02", "display_case", (113.10, 98.5, zc1), math.pi * 0.5)
    put(1, "Canteen_1F_Fridge_01", "fridge", (113.12, 101.2, zc1), -math.pi * 0.5)
    # West entrance meal ticket vending machine (facing East)
    put(1, "Canteen_1F_TicketMachine", "vending_machine", (91.05, 88.5, zc1), math.pi * 0.5)
    # 8 dining table sets in 2x4 grid
    t_idx = 1
    for tx in (96.0, 100.5, 105.0, 109.5):
        for ty in (91.0, 96.2):
            put(1, f"Canteen_1F_DiningTable_{t_idx:02d}", "dining_table", (tx, ty, zc1), 0.0)
            t_idx += 1
    put(1, "Decor_Canteen_1F_Plant_01", "potted_plant", (91.0, 86.5, zc1), 0.0)
    put(1, "Decor_Canteen_1F_Plant_02", "potted_plant", (113.0, 86.5, zc1), 0.0)
    # 8 Canteen 1F pendant lamps
    l_idx = 1
    for lx in (94.5, 99.5, 104.5, 109.5):
        for ly in (90.0, 98.5):
            put(1, f"Lamp_Canteen_1F_{l_idx:02d}", "pendant_lamp", (lx, ly, 3.65), 0.0)
            l_idx += 1

    # Canteen 2F (z=3.90, ceil=7.25)
    zc2 = 3.90
    t_idx = 1
    for tx in (96.2, 100.8, 105.4, 110.0):
        for ty in (88.8, 94.2, 99.6):
            put(2, f"Canteen_2F_DiningTable_{t_idx:02d}", "dining_table", (tx, ty, zc2), 0.0)
            t_idx += 1
    put(2, "Canteen_2F_Bench_01", "bench", (91.8, 86.7, zc2), 0.0)
    put(2, "Canteen_2F_Bench_02", "bench", (91.8, 90.5, zc2), 0.0)
    put(2, "Decor_Canteen_2F_Plant_01", "potted_plant", (112.9, 86.6, zc2), 0.0)
    put(2, "Decor_Canteen_2F_Plant_02", "potted_plant", (112.9, 102.4, zc2), 0.0)
    l_idx = 1
    for lx in (94.5, 99.5, 104.5, 109.5):
        for ly in (90.0, 98.5):
            put(2, f"Lamp_Canteen_2F_{l_idx:02d}", "pendant_lamp", (lx, ly, 7.25), 0.0)
            l_idx += 1

    # =========================================================================
    # 2) 校史馆 (School History Museum) 1F (z=0.54, ceil=3.85) & 2F (z=4.10, ceil=7.45)
    # Interior: x=[18.34, 35.66], y=[49.84, 67.16]
    # Clear of West stair [18.34, 20.66] x [55.24, 62.40], South door [24.5, 29.5] x [49.5, 53.0],
    # and 2F hidden North back-room door x=[21.5, 22.6], y=67.1!
    # =========================================================================
    zm1 = 0.54
    for idx, (mx, my) in enumerate(((24.5, 56.0), (29.5, 56.0), (24.5, 61.5), (29.5, 61.5)), 1):
        put(1, f"Museum_1F_DisplayCase_{idx:02d}", "display_case", (mx, my, zm1), 0.0)
    put(1, "Museum_1F_Bookshelf_01", "bookshelf", (35.18, 55.5, zm1), 0.0)
    put(1, "Museum_1F_Bookshelf_02", "bookshelf", (35.18, 61.5, zm1), 0.0)
    put(1, "Museum_1F_Bookshelf_03", "bookshelf", (25.0, 66.68, zm1), math.pi * 0.5)
    put(1, "Museum_1F_Bookshelf_04", "bookshelf", (29.5, 66.68, zm1), math.pi * 0.5)
    put(1, "Museum_1F_Bench_01", "bench", (22.4, 51.6, zm1), 0.0)
    put(1, "Museum_1F_Bench_02", "bench", (31.6, 51.6, zm1), 0.0)
    put(1, "Decor_Museum_1F_Plant_01", "potted_plant", (19.6, 50.8, zm1), 0.0)
    put(1, "Decor_Museum_1F_Plant_02", "potted_plant", (34.4, 50.8, zm1), 0.0)
    l_idx = 1
    for lx in (23.5, 30.5):
        for ly in (54.5, 62.5):
            put(1, f"Lamp_Museum_1F_{l_idx:02d}", "pendant_lamp", (lx, ly, 3.85), 0.0)
            l_idx += 1

    # Museum 2F (z=4.10, ceil=7.45)
    zm2 = 4.10
    # East wall: 《抹茶少女》 complete archive (4 bookshelves) + 2 study carrels facing East
    for idx, my in enumerate((52.8, 55.2, 57.6, 60.0), 1):
        put(2, f"Museum_2F_MatchaShelf_{idx:02d}", "bookshelf", (35.18, my, zm2), 0.0)
    put(2, "Museum_2F_Carrel_01", "study_carrel", (32.5, 54.5, zm2), -math.pi * 0.5)
    put(2, "Museum_2F_Carrel_02", "study_carrel", (32.5, 58.0, zm2), -math.pi * 0.5)
    # Occupied-Territory Easter Egg Corner (NE: x=[25.0..32.0], y=[61.5..66.2], strictly clear of hidden North door x=[21.5..22.6]!)
    put(2, "Museum_2F_SecretSofa", "sofa", (28.5, 65.6, zm2), -math.pi * 0.5)
    put(2, "Museum_2F_SecretDesk", "office_desk", (25.8, 64.5, zm2), 0.0)
    put(2, "Museum_2F_ProjectorRig", "projector_rig", (28.5, 62.5, zm2), math.pi)
    put(2, "Decor_Museum_2F_NoticeBoard", "notice_board", (27.0, 67.12, zm2 + 1.55), math.pi)
    # South quiet lounge
    put(2, "Museum_2F_LoungeTable", "lounge_table", (26.5, 53.5, zm2), 0.0)
    put(2, "Decor_Museum_2F_Plant_01", "potted_plant", (22.0, 51.0, zm2), 0.0)
    put(2, "Decor_Museum_2F_Plant_02", "potted_plant", (34.4, 65.8, zm2), 0.0)
    l_idx = 1
    for lx in (23.5, 30.5):
        for ly in (54.5, 62.5):
            put(2, f"Lamp_Museum_2F_{l_idx:02d}", "pendant_lamp", (lx, ly, 7.45), 0.0)
            l_idx += 1

    # =========================================================================
    # 3) 天文台 (Observatory) 1F / 2F / 3F / 4F Dome
    # Interior: x=[180.34, 191.66], y=[171.34, 182.66], center (186.0, 177.0)
    # Clear of Flight 1 (W: x=[180.3..182.5]), Flight 2 (N: y=[180.4..182.7]), Flight 3 (E: x=[189.5..191.7])
    # =========================================================================
    # 1F (z=0.34, ceil=3.65)
    put(1, "Observatory_1F_Bookshelf_01", "bookshelf", (191.1, 175.4, 0.34), 0.0)
    put(1, "Observatory_1F_Bookshelf_02", "bookshelf", (191.1, 178.6, 0.34), 0.0)
    put(1, "Observatory_1F_DisplayCase", "display_case", (186.0, 177.5, 0.34), 0.0)
    put(1, "Decor_Observatory_1F_Plant_01", "potted_plant", (189.8, 181.5, 0.34), 0.0)
    put(1, "Lamp_Observatory_1F_01", "pendant_lamp", (186.0, 177.0, 3.65), 0.0)

    # 2F (z=3.90, ceil=7.25)
    put(2, "Observatory_2F_OfficeDesk", "office_desk", (186.2, 176.5, 3.90), 0.0)
    put(2, "Observatory_2F_Bookshelf", "bookshelf", (191.1, 176.5, 3.90), 0.0)
    put(2, "Decor_Observatory_2F_Plant_01", "potted_plant", (190.2, 172.4, 3.90), 0.0)
    put(2, "Lamp_Observatory_2F_01", "pendant_lamp", (186.0, 177.0, 7.25), 0.0)

    # 3F (z=7.50, ceil=10.85)
    put(3, "Observatory_3F_StorageShelf", "storage_shelf", (181.0, 176.5, 7.50), math.pi * 0.5)
    put(3, "Observatory_3F_AstroCamera", "camera_tripod", (186.0, 176.5, 7.50), math.pi * 0.25)
    put(3, "Observatory_3F_Bench", "bench", (185.5, 172.6, 7.50), 0.0)
    put(3, "Lamp_Observatory_3F_01", "pendant_lamp", (186.0, 177.0, 10.85), 0.0)

    # 4F Dome (z=11.10) — refractor tube aims SE (~315 deg) cleanly through dome slit sectors {27, 28}!
    put(4, "Observatory_4F_Telescope", "telescope", (186.0, 177.0, 11.10), math.radians(45.0))

    # =========================================================================
    # 4) 屋上 观海天台 (Ocean-View Rooftop Terrace) 4F (z=11.10 / paver 11.115)
    # Deck: x=[66.0, 102.0], y=[19.5, 34.5], clear of penthouse [68.6, 80.2] x [31.1, 34.62]
    # =========================================================================
    z_roof = 11.10
    z_paver = 11.115
    put(4, "Rooftop_4F_WaterTank", "water_tank", (69.4, 24.5, z_paver), 0.0)
    for idx, bx in enumerate((76.0, 83.0, 90.0, 96.5), 1):
        put(4, f"Rooftop_4F_Bench_{idx:02d}", "bench", (bx, 21.6, z_paver), 0.0)
    put(4, "Rooftop_4F_LunchTable_01", "lounge_table", (86.0, 27.5, z_paver), 0.0)
    put(4, "Rooftop_4F_LunchTable_02", "lounge_table", (94.5, 27.5, z_paver), 0.0)
    # Tucked flush against penthouse South wall (y=31.10), facing South over the ocean terrace
    put(4, "Rooftop_4F_Vending", "vending_blue", (74.5, 30.68, z_roof), 0.0)
    put(4, "Decor_Rooftop_Plant_01", "potted_plant", (82.5, 33.4, z_paver), 0.0)
    put(4, "Decor_Rooftop_Plant_02", "potted_plant", (99.5, 33.0, z_roof), 0.0)
    put(4, "Decor_Rooftop_Plant_03", "potted_plant", (99.5, 21.5, z_paver), 0.0)

    return total, lamp_count


def build_furniture(layout: dict, mat_lib: dict[str, bpy.types.Material]) -> int:
    """Populate all 97 MainBuilding rooms, 1F-3F corridors, 4 open venues, and all 611 pendant lamps."""
    root_col = mesh_utils.ensure_collection("03_Furniture_Interiors")
    cols: dict[int, bpy.types.Collection] = {
        fnum: mesh_utils.ensure_collection(f"Furniture_{fnum}F", parent=root_col)
        for fnum in (1, 2, 3, 4)
    }

    assets = asset_catalog.build_all_furniture_assets(mat_lib)
    total_placed = 0
    main_lamps_placed = 0
    empty_rooms: list[str] = []

    use_annotated_lamps = lamp_plan.has_annotated_lamp_maps()
    custom_lamps_by_floor = lamp_plan.compute_lamp_plan(layout) if use_annotated_lamps else {}

    for fnum in (1, 2, 3):
        fcol = cols[fnum]
        fd = layout["floors"][fnum]
        rid_grid = fd["room_id_grid"]
        grid = fd["grid"]
        zf = config.floor_z(fnum)
        z_ceil = zf + config.FLOOR_HEIGHT - config.SLAB_THICKNESS

        # 1) Preserve exact annotated MainBuilding room & corridor pendant lamps (584 total)
        if use_annotated_lamps:
            r_idx, c_idx = 1, 1
            for lspec in custom_lamps_by_floor.get(fnum, []):
                lkind = lspec["kind"]
                if lkind == "room":
                    _place_instance(
                        f"Lamp_{fnum}F_{lspec['label']}_RoomLamp_{r_idx:03d}",
                        assets["pendant_lamp"],
                        fcol,
                        (lspec["x"], lspec["y"], z_ceil),
                        0.0,
                    )
                    total_placed += 1
                    main_lamps_placed += 1
                    r_idx += 1
                elif lkind == "corridor":
                    _place_instance(
                        f"Lamp_{fnum}F_{lspec['label']}_CorrLamp_{c_idx:03d}",
                        assets["pendant_lamp"],
                        fcol,
                        (lspec["x"], lspec["y"], z_ceil),
                        0.0,
                    )
                    total_placed += 1
                    main_lamps_placed += 1
                    c_idx += 1

        # 2) Furnish EVERY room on this floor (all 97 rooms covered!)
        for rm in fd["rooms"]:
            c0, r0, c1, r1 = _largest_inscribed_rect(rid_grid, rm["id"])
            x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
            w, h = x1 - x0, y1 - y0
            cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
            rname = rm["name"]

            if w < 2.8 or h < 2.8:
                continue

            # Open decoratable rooms: keep completely empty of static floor furniture!
            if room_registry.is_decoratable_room(rname):
                continue

            # ==================== Fixed Non-Decoratable Room Furnishings ====================

            # 1) 理科教室、家政教室：保持实验台 + 调整后的贴墙黑板/可通行讲台讲桌
            if rname.startswith("理科教室") or rname == "家政教室":
                _place_instance(f"{rname}_Podium", assets["teacher_podium"], fcol, (x1 - 0.14, cy, zf), 0.0)
                total_placed += 1
                idx = 1
                for gx in np.arange(x0 + 1.8, x1 - 2.6, 2.7):
                    for gy in np.arange(y0 + 1.8, y1 - 1.6, 3.0):
                        _place_instance(f"{rname}_LabBench_{idx}", assets["lab_bench"], fcol, (float(gx), float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1

            # 2) 准备室、资料室、档案室、图书室：书架
            elif (
                rname.startswith("准备室")
                or rname.startswith("资料室")
                or rname == "档案室"
                or rname.startswith("图书室")
            ):
                idx = 1
                # Leave clear doorway entry margin on north/east depending on room shape
                gx_start = x0 + 1.25
                gx_end = x1 - 1.15
                gy_start = y0 + 1.55
                gy_end = y1 - 1.75
                for gx in np.arange(gx_start, gx_end, 2.15):
                    for gy in np.arange(gy_start, gy_end, 2.65):
                        _place_instance(f"{rname}_Shelf_{idx}", assets["bookshelf"], fcol, (float(gx), float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1

            # 3) WC (all 11): 马桶隔间（每间 WC 仅留 1 扇可开关隔间门，其余固定关闭）+ 洗手池与镜子
            elif rname.startswith("WC"):
                is_west_wc = "西" in rname
                is_north_wc = "北" in rname
                idx = 1
                if is_west_wc:
                    stall_x = x0 + 0.78
                    for gy in np.arange(y0 + 2.35, y1 - 1.10, 1.48):
                        stall_mesh = assets["wc_stall_open"] if idx == 1 else assets["wc_stall_closed"]
                        _place_instance(f"{rname}_Stall_{idx}", stall_mesh, fcol, (stall_x, float(gy), zf), math.pi)
                        total_placed += 1
                        idx += 1
                    _place_instance(f"{rname}_Sink_1", assets["wc_sink"], fcol, (cx, y0 + 0.44, zf), math.pi * 0.5)
                    total_placed += 1
                else:
                    stall_x = x1 - 0.78
                    gy_lo = y0 + (1.85 if is_north_wc else 1.40)
                    gy_hi = y1 - (1.40 if is_north_wc else 1.85)
                    for gy in np.arange(gy_lo, gy_hi, 1.55):
                        stall_mesh = assets["wc_stall_open"] if idx == 1 else assets["wc_stall_closed"]
                        _place_instance(f"{rname}_Stall_{idx}", stall_mesh, fcol, (stall_x, float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1
                    _place_instance(f"{rname}_Sink_1", assets["wc_sink"], fcol, (x0 + 0.44, cy - 1.50, zf), 0.0)
                    _place_instance(f"{rname}_Sink_2", assets["wc_sink"], fcol, (x0 + 0.44, cy + 1.50, zf), 0.0)
                    total_placed += 2

            # 4) 机械室、仓库、印刷室：杂物架
            elif rname.startswith("机械室") or rname.startswith("仓库") or rname == "印刷室":
                idx = 1
                for gx in np.arange(x0 + 1.20, x1 - 1.00, 2.20):
                    for gy in np.arange(y0 + 1.45, y1 - 1.65, 2.55):
                        _place_instance(f"{rname}_Rack_{idx}", assets["utility_rack"], fcol, (float(gx), float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1

            # 5) 校长室、第一接待室、第二接待室：1 单人办公桌+椅 + 贴实墙书架（绝不挡南侧窗户）+ 2 单人沙发
            elif rname in ("校长室", "第一接待室", "第二接待室"):
                _place_instance(f"{rname}_OffDesk_1", assets["office_desk"], fcol, (cx, y0 + 2.35, zf), math.pi * 0.5)
                # Place bookshelves flush against solid West & East interior partition walls (keeps South windows 100% open!)
                _place_instance(f"{rname}_Shelf_1", assets["bookshelf"], fcol, (x0 + 0.34, y0 + 2.10, zf), 0.0)
                _place_instance(f"{rname}_Shelf_2", assets["bookshelf"], fcol, (x1 - 0.34, y0 + 2.10, zf), 0.0)
                _place_instance(f"{rname}_Sofa_1", assets["single_sofa"], fcol, (x0 + 2.35, cy + 0.85, zf), 0.0)
                _place_instance(f"{rname}_Sofa_2", assets["single_sofa"], fcol, (x1 - 2.35, cy + 0.85, zf), math.pi)
                total_placed += 5

            # 6) 办公室（含学生会办公室）：2 张六人办公桌+配套椅 + 贴东西实墙书架（绝不挡南侧窗户！）
            elif rname.startswith("办公室") or rname == "学生会办公室":
                _place_instance(f"{rname}_Desk6_1", assets["office_desk_6"], fcol, (cx - 2.45, cy - 0.35, zf), 0.0)
                _place_instance(f"{rname}_Desk6_2", assets["office_desk_6"], fcol, (cx + 2.45, cy - 0.35, zf), 0.0)
                # Bookshelves neatly flush against solid West & East interior walls so all South windows stay unobstructed!
                _place_instance(f"{rname}_Shelf_1", assets["bookshelf"], fcol, (x0 + 0.34, cy - 1.35, zf), 0.0)
                _place_instance(f"{rname}_Shelf_2", assets["bookshelf"], fcol, (x0 + 0.34, cy + 1.15, zf), 0.0)
                _place_instance(f"{rname}_Shelf_3", assets["bookshelf"], fcol, (x1 - 0.34, cy - 1.35, zf), 0.0)
                _place_instance(f"{rname}_Shelf_4", assets["bookshelf"], fcol, (x1 - 0.34, cy + 1.15, zf), 0.0)
                total_placed += 6

            # 7) 校友会办公室、学生指导室：1 张单人办公桌+椅 + 贴东西实墙书架（不挡南窗）
            elif rname in ("校友会办公室", "学生指导室"):
                _place_instance(f"{rname}_OffDesk_1", assets["office_desk"], fcol, (cx, cy - 0.65, zf), math.pi * 0.5)
                _place_instance(f"{rname}_Shelf_1", assets["bookshelf"], fcol, (x0 + 0.34, cy - 0.30, zf), 0.0)
                _place_instance(f"{rname}_Shelf_2", assets["bookshelf"], fcol, (x1 - 0.34, cy - 0.30, zf), 0.0)
                total_placed += 3

            # 8) 教职工更衣室：铁皮柜
            elif rname == "教职工更衣室":
                idx = 1
                for gy in np.arange(y0 + 1.25, y1 - 1.55, 1.25):
                    _place_instance(f"{rname}_LockerW_{idx}", assets["metal_locker"], fcol, (x0 + 0.40, float(gy), zf), math.pi)
                    _place_instance(f"{rname}_LockerE_{idx}", assets["metal_locker"], fcol, (x1 - 0.40, float(gy), zf), 0.0)
                    total_placed += 2
                    idx += 1

            # 9) 保健室、教职工休息室：2 单人沙发 + 2 单人床及帘子（可躺）+ 铁皮柜
            elif rname in ("保健室", "教职工休息室"):
                # Two curtained single beds on East half (head at East wall, open front facing South/West)
                _place_instance(f"{rname}_Bed_1", assets["single_bed_curtain"], fcol, (x1 - 1.55, y0 + 2.15, zf), 0.0)
                _place_instance(f"{rname}_Bed_2", assets["single_bed_curtain"], fcol, (x1 - 1.55, y0 + 5.15, zf), 0.0)
                # Two single armchairs on West-south lounge side
                _place_instance(f"{rname}_Sofa_1", assets["single_sofa"], fcol, (x0 + 2.15, y0 + 2.25, zf), 0.0)
                _place_instance(f"{rname}_Sofa_2", assets["single_sofa"], fcol, (x0 + 2.15, y0 + 4.05, zf), 0.0)
                # Metal lockers against West wall (north side)
                _place_instance(f"{rname}_Locker_1", assets["metal_locker"], fcol, (x0 + 0.42, y0 + 6.15, zf), math.pi)
                _place_instance(f"{rname}_Locker_2", assets["metal_locker"], fcol, (x0 + 0.42, y0 + 7.40, zf), math.pi)
                total_placed += 6

            # 10) 会议室：1 张十二人长会议桌+配套椅
            elif rname.startswith("会议室"):
                _place_instance(f"{rname}_Meeting12_1", assets["meeting_table_12"], fcol, (cx, cy - 0.35, zf), 0.0)
                total_placed += 1

            # 11) 放送室：贴东西实墙书架（不挡南窗）+ 单人办公桌 + 广播计算机终端
            elif rname == "放送室":
                _place_instance(f"{rname}_BroadcastDesk_1", assets["broadcast_desk"], fcol, (cx, cy - 0.70, zf), math.pi * 0.5)
                _place_instance(f"{rname}_Shelf_1", assets["bookshelf"], fcol, (x1 - 0.34, cy - 0.30, zf), 0.0)
                _place_instance(f"{rname}_Shelf_2", assets["bookshelf"], fcol, (x0 + 0.34, cy - 0.30, zf), 0.0)
                total_placed += 3

            # 12) 和室：榻榻米（地面自带）+ 茶桌 + 屏风（可坐茶桌 + 可躺榻榻米点位由导出脚本生成）
            elif rname == "和室":
                _place_instance(f"{rname}_TeaTable_1", assets["tatami_tea_table"], fcol, (cx, cy + 0.35, zf), 0.0)
                _place_instance(f"{rname}_Screen_1", assets["folding_screen"], fcol, (cx, y1 - 0.55, zf), 0.0)
                total_placed += 2

    # 1F Main Entrance Foyer Shoe Lockers
    f1_col = mesh_utils.ensure_collection("Furniture_1F", parent=root_col)
    sx0, sy0, sx1, sy1 = config.bbox_to_world(92, 108, 100, 116)
    z1 = config.floor_z(1)
    for i, lx in enumerate((sx0 + 1.8, sx0 + 4.8, sx0 + 7.8, sx0 + 10.2), 1):
        _place_instance(f"Lobby_ShoeLocker_{i}", assets["shoe_locker"], f1_col, (lx, 0.5 * (sy0 + sy1), z1), 0.0)
        total_placed += 1

    print(
        f"[Furniture] Placed {total_placed} objects across 1F-4F "
        f"(MainBuilding lamps={main_lamps_placed}, Venue lamps={venue_lamps}, "
        f"Corridor/Lore={corr_count}, OpenVenues={venue_count}, EmptyRooms={len(empty_rooms)})."
    )
    assert not empty_rooms, f"Unfurnished rooms detected: {empty_rooms}"
    return total_placed
