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
import bmesh
import bpy
import numpy as np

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
    obj.location = loc
    obj.rotation_euler = (0.0, 0.0, rot_z)
    col.objects.link(obj)


def _largest_inscribed_rect(room_id_grid: np.ndarray, rid: int) -> tuple[int, int, int, int]:
    mask = room_id_grid == rid
    rects = mesh_utils.merge_grid_to_rectangles(mask)
    if not rects:
        return (0, 0, 0, 0)
    return max(rects, key=lambda r: (r[2] - r[0]) * (r[3] - r[1]))


def build_furniture(layout: dict, mat_lib: dict[str, bpy.types.Material]) -> int:
    root_col = mesh_utils.ensure_collection("06_Interior_Furniture")
    assets = _build_asset_library(mat_lib)
    total_placed = 0

    use_annotated_lamps = lamp_plan.has_annotated_lamp_maps()
    custom_lamps_by_floor = lamp_plan.compute_lamp_plan(layout) if use_annotated_lamps else {}

    for fnum in (1, 2, 3):
        fcol = mesh_utils.ensure_collection(f"Furniture_{fnum}F", parent=root_col)
        fd = layout["floors"][fnum]
        rid_grid = fd["room_id_grid"]
        zf = config.floor_z(fnum)
        z_ceil = zf + config.FLOOR_HEIGHT - config.SLAB_THICKNESS

        # Place real 3D Taisho pendant lamp fixtures for ALL annotated room & corridor lamps on this floor
        if use_annotated_lamps:
            r_idx, c_idx = 1, 1
            for lspec in custom_lamps_by_floor.get(fnum, []):
                lkind = lspec["kind"]
                if lkind == "room":
                    _place_instance(
                        f"{lspec['label']}_RoomLamp_{r_idx}",
                        assets["pendant_lamp"],
                        fcol,
                        (lspec["x"], lspec["y"], z_ceil),
                        0.0,
                    )
                    total_placed += 1
                    r_idx += 1
                elif lkind == "corridor":
                    _place_instance(
                        f"{lspec['label']}_CorrLamp_{c_idx}",
                        assets["pendant_lamp"],
                        fcol,
                        (lspec["x"], lspec["y"], z_ceil),
                        0.0,
                    )
                    total_placed += 1
                    c_idx += 1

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

    return total_placed
