"""Stage 4A: Taisho-era solid-wood school furniture & vintage milk-glass pendant lamps (LOD 3)."""

import math
import bmesh
import bpy
import numpy as np

from . import config
from . import lamp_plan
from . import mesh_utils


FMAT_KEYS = [
    "furn_desk_top",      # 0  Aged solid chestnut wood
    "furn_dark_wood",     # 1  Dark lacquered Taisho wood
    "furn_metal_leg",     # 2  Solid dark timber frame
    "furn_blackboard",    # 3  Deep green wooden-framed chalkboard
    "furn_fabric_blue",   # 4  Vintage Taisho burgundy/navy upholstery
    "furn_white_ceramic", # 5  Porcelain ceramic
    "furn_book_accent",   # 6  Leather-bound book volumes
    "furn_screen_dark",   # 7  Dark slate / piano lacquer
    "metal_steel_light",  # 8  Antique brass lamp stem
    "lamp_milk_glass",    # 9  Warm glowing Taisho opal glass globe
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


def _build_asset_library(mat_lib: dict[str, bpy.types.Material]) -> dict[str, bpy.types.Mesh]:
    mats = [mat_lib[k] for k in FMAT_KEYS]
    assets: dict[str, bpy.types.Mesh] = {}

    # 1) Authentic Taisho solid-wood student desk & wooden school chair (木製机・椅子)
    bm = bmesh.new()
    # Thick wooden desktop + wooden book box + wooden stretchers
    mesh_utils.add_box(bm, -0.24, -0.36, 0.70, 0.24, 0.36, 0.75, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.21, -0.32, 0.56, 0.21, 0.32, 0.70, FM["furn_dark_wood"])
    for lx in (-0.22, 0.17):
        for ly in (-0.34, 0.29):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.05, ly + 0.05, 0.70, FM["furn_metal_leg"])
    # Side wooden stretcher bars
    mesh_utils.add_box(bm, -0.20, -0.33, 0.18, 0.20, -0.30, 0.22, FM["furn_metal_leg"])
    mesh_utils.add_box(bm, -0.20, 0.30, 0.18, 0.20, 0.33, 0.22, FM["furn_metal_leg"])
    # Solid wooden chair with slatted backrest
    mesh_utils.add_box(bm, -0.70, -0.21, 0.42, -0.30, 0.21, 0.46, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.72, -0.21, 0.46, -0.67, -0.17, 0.84, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.72, 0.17, 0.46, -0.67, 0.21, 0.84, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.72, -0.20, 0.68, -0.67, 0.20, 0.82, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.71, -0.20, 0.54, -0.68, 0.20, 0.62, FM["furn_desk_top"])
    for lx in (-0.70, -0.34):
        for ly in (-0.20, 0.16):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 0.42, FM["furn_metal_leg"])
    assets["student_desk"] = _make_asset("Asset_TaishoStudentDesk", bm, mats)

    # 2) Taisho wooden-framed chalkboard & raised wooden teacher's rostrum (教壇)
    bm = bmesh.new()
    # Raised timber rostrum platform
    mesh_utils.add_box(bm, -1.25, -2.10, 0.0, 0.16, 2.10, 0.16, FM["furn_dark_wood"])
    # Chalkboard with dark wood perimeter frame
    mesh_utils.add_box(bm, 0.10, -1.90, 0.95, 0.17, 1.90, 2.30, FM["furn_blackboard"])
    mesh_utils.add_box(bm, 0.04, -1.96, 0.88, 0.20, 1.96, 0.96, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.07, -1.96, 2.28, 0.20, 1.96, 2.36, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.07, -1.96, 0.88, 0.20, -1.88, 2.36, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.07, 1.88, 0.88, 0.20, 1.96, 2.36, FM["furn_dark_wood"])
    # Heavy solid-wood teacher lectern
    mesh_utils.add_box(bm, -0.95, -0.68, 0.16, -0.28, 0.68, 1.06, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.99, -0.72, 1.04, -0.24, 0.72, 1.10, FM["furn_desk_top"])
    assets["teacher_podium"] = _make_asset("Asset_TaishoTeacherPodium", bm, mats)

    # 3) Taisho milk-glass globe pendant lamp (大正ロマン乳白ガラス吊灯)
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

    # 4) Vintage science lab table (black slate top + solid timber base + wooden stools)
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.45, -1.10, 0.78, 0.45, 1.10, 0.84, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.40, -1.04, 0.0, 0.40, 1.04, 0.78, FM["furn_dark_wood"])
    for sx in (-0.72, 0.72):
        for sy in (-0.55, 0.55):
            mesh_utils.add_cylinder_z(bm, sx, sy, 0.46, 0.50, 0.16, 10, FM["furn_desk_top"])
            mesh_utils.add_cylinder_z(bm, sx, sy, 0.0, 0.46, 0.035, 8, FM["furn_metal_leg"])
    assets["lab_bench"] = _make_asset("Asset_LabBench", bm, mats)

    # 5) Study / computer desk
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.35, -0.60, 0.72, 0.35, 0.60, 0.76, FM["furn_desk_top"])
    for lx in (-0.33, 0.29):
        for ly in (-0.58, 0.54):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.04, ly + 0.04, 0.72, FM["furn_metal_leg"])
    mesh_utils.add_box(bm, 0.12, -0.26, 0.84, 0.16, 0.26, 1.16, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, 0.08, -0.06, 0.76, 0.18, 0.06, 0.84, FM["metal_steel_light"])
    mesh_utils.add_box(bm, -0.82, -0.24, 0.44, -0.38, 0.24, 0.49, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, -0.84, -0.24, 0.49, -0.78, 0.24, 0.92, FM["furn_fabric_blue"])
    mesh_utils.add_cylinder_z(bm, -0.60, 0.0, 0.0, 0.44, 0.04, 8, FM["furn_metal_leg"])
    assets["computer_desk"] = _make_asset("Asset_ComputerDesk", bm, mats)

    # 6) Tall dark-oak library bookshelf with vintage leather-bound books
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

    # 7) Taisho teacher's solid-oak office desk & burgundy chair
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.40, -0.75, 0.72, 0.40, 0.75, 0.77, FM["furn_desk_top"])
    mesh_utils.add_box(bm, -0.36, -0.72, 0.0, 0.36, -0.34, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.36, 0.34, 0.0, 0.36, 0.72, 0.72, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.88, -0.26, 0.44, -0.44, 0.26, 0.49, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, -0.90, -0.26, 0.49, -0.84, 0.26, 0.96, FM["furn_fabric_blue"])
    mesh_utils.add_cylinder_z(bm, -0.66, 0.0, 0.0, 0.44, 0.04, 8, FM["furn_dark_wood"])
    assets["office_desk"] = _make_asset("Asset_OfficeDesk", bm, mats)

    # 8) Conference long dark-wood table & velvet chairs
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
    assets["conference_table"] = _make_asset("Asset_ConferenceTable", bm, mats)

    # 9) Taisho reception velvet sofa & dark oak tea table
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.45, -1.0, 0.0, 0.45, 1.0, 0.42, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, -0.45, -1.0, 0.42, -0.25, 1.0, 0.88, FM["furn_fabric_blue"])
    mesh_utils.add_box(bm, 0.85, -0.60, 0.36, 1.45, 0.60, 0.42, FM["furn_dark_wood"])
    for lx in (0.90, 1.35):
        for ly in (-0.55, 0.50):
            mesh_utils.add_box(bm, lx, ly, 0.0, lx + 0.06, ly + 0.06, 0.36, FM["furn_dark_wood"])
    assets["sofa_set"] = _make_asset("Asset_SofaSet", bm, mats)

    # 10) Upright lacquered piano & bench
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.32, -0.78, 0.0, 0.32, 0.78, 1.24, FM["furn_screen_dark"])
    mesh_utils.add_box(bm, -0.52, -0.72, 0.70, -0.32, 0.72, 0.76, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, -0.95, -0.38, 0.46, -0.62, 0.38, 0.51, FM["furn_dark_wood"])
    assets["piano"] = _make_asset("Asset_Piano", bm, mats)

    # 11) Wooden WC stall & ceramic fixture
    bm = bmesh.new()
    mesh_utils.add_box(bm, -0.60, -0.55, 0.12, 0.60, -0.51, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, -0.60, 0.51, 0.12, 0.60, 0.55, 1.95, FM["furn_dark_wood"])
    mesh_utils.add_box(bm, 0.10, -0.22, 0.0, 0.52, 0.22, 0.42, FM["furn_white_ceramic"])
    mesh_utils.add_box(bm, 0.36, -0.22, 0.42, 0.54, 0.22, 0.84, FM["furn_white_ceramic"])
    assets["wc_stall"] = _make_asset("Asset_WCStall", bm, mats)

    # 12) Wooden Japanese school shoe locker (木製下駄箱)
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

    # Determine exact wall half-thickness at the chosen side (EXT_WALL_THICK vs INT_WALL_THICK)
    if best_side == "E":
        adj_cells = [(r, c1) for r in range(r0, r1)]
        is_lib_sep = fnum in (1, 2) and c1 == 108 and r0 < 114 and r1 > 96
    elif best_side == "W":
        adj_cells = [(r, c0 - 1) for r in range(r0, r1)]
        is_lib_sep = fnum in (1, 2) and c0 == 108 and r0 < 114 and r1 > 96
    elif best_side == "S":
        adj_cells = [(r1, c) for c in range(c0, c1)]
        is_lib_sep = False
    else:
        adj_cells = [(r0 - 1, c) for c in range(c0, c1)]
        is_lib_sep = False

    is_ext = any(
        r < 0 or r >= gh or c < 0 or c >= gw or (int(rid_grid[r, c]) == 0 and int(grid[r, c]) not in (config.CID_CORRIDOR, config.CID_SKYBRIDGE, config.CID_STAIR))
        for r, c in adj_cells
    )
    wall_half_t = (config.EXT_WALL_THICK * 0.5) if (is_ext or is_lib_sep) else (config.INT_WALL_THICK * 0.5)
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
            cat = rm["category"]
            rname = rm["name"]

            if w < 2.8 or h < 2.8:
                continue

            # Fallback heuristic lamps ONLY if no annotated lamp maps exist
            if not use_annotated_lamps and w >= 4.5 and h >= 4.5 and cat not in ("storage", "machine"):
                lx_pts = [x0 + w * 0.30, x0 + w * 0.70] if w >= 7.5 else [cx]
                ly_pts = [y0 + h * 0.32, y0 + h * 0.68] if h >= 7.0 else [cy]
                lidx = 1
                for lx in lx_pts:
                    for ly in ly_pts:
                        _place_instance(f"{rname}_Lamp_{lidx}", assets["pendant_lamp"], fcol, (lx, ly, z_ceil), 0.0)
                        total_placed += 1
                        lidx += 1

            if cat in ("classroom", "tiered_classroom", "club"):
                side, wall_half_t = _pick_podium_wall(fnum, c0, r0, c1, r1, rm["id"], fd["grid"], rid_grid)
                pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, x0, y0, x1, y1, zf)
                _place_instance(f"{rname}_Podium", assets["teacher_podium"], fcol, pod_loc, pod_rot)
                total_placed += 1
                idx = 1
                if side == "E":
                    xs_d = np.arange(x0 + 1.35, x1 - 2.15, 1.55)
                    ys_d = np.arange(y0 + 1.15, y1 - 1.15, 1.25)
                elif side == "W":
                    xs_d = np.arange(x0 + 2.15, x1 - 1.35, 1.55)
                    ys_d = np.arange(y0 + 1.15, y1 - 1.15, 1.25)
                elif side == "S":
                    xs_d = np.arange(x0 + 1.15, x1 - 1.15, 1.25)
                    ys_d = np.arange(y0 + 2.15, y1 - 1.35, 1.55)
                else:  # N
                    xs_d = np.arange(x0 + 1.15, x1 - 1.15, 1.25)
                    ys_d = np.arange(y0 + 1.35, y1 - 2.15, 1.55)
                for gx in xs_d:
                    for gy in ys_d:
                        _place_instance(f"{rname}_Desk_{idx}", assets["student_desk"], fcol, (float(gx), float(gy), zf), pod_rot)
                        total_placed += 1
                        idx += 1

            elif cat == "lab":
                side, wall_half_t = _pick_podium_wall(fnum, c0, r0, c1, r1, rm["id"], fd["grid"], rid_grid)
                pod_loc, pod_rot = _podium_pose_and_grid_params(side, wall_half_t, x0, y0, x1, y1, zf)
                _place_instance(f"{rname}_Podium", assets["teacher_podium"], fcol, pod_loc, pod_rot)
                total_placed += 1
                idx = 1
                if side == "E":
                    xs_l = np.arange(x0 + 1.8, x1 - 2.2, 2.7)
                    ys_l = np.arange(y0 + 1.8, y1 - 1.6, 3.0)
                elif side == "W":
                    xs_l = np.arange(x0 + 2.2, x1 - 1.8, 2.7)
                    ys_l = np.arange(y0 + 1.8, y1 - 1.6, 3.0)
                elif side == "S":
                    xs_l = np.arange(x0 + 1.8, x1 - 1.6, 3.0)
                    ys_l = np.arange(y0 + 2.2, y1 - 1.8, 2.7)
                else:  # N
                    xs_l = np.arange(x0 + 1.8, x1 - 1.6, 3.0)
                    ys_l = np.arange(y0 + 1.8, y1 - 2.2, 2.7)
                for gx in xs_l:
                    for gy in ys_l:
                        _place_instance(f"{rname}_LabBench_{idx}", assets["lab_bench"], fcol, (float(gx), float(gy), zf), pod_rot)
                        total_placed += 1
                        idx += 1

            elif cat == "computer":
                idx = 1
                for gx in np.arange(x0 + 1.5, x1 - 1.4, 2.1):
                    for gy in np.arange(y0 + 1.3, y1 - 1.3, 1.7):
                        _place_instance(f"{rname}_PC_{idx}", assets["computer_desk"], fcol, (float(gx), float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1

            elif cat == "library":
                idx = 1
                for gx in np.arange(x0 + 1.4, x1 - 1.4, 2.3):
                    for gy in np.arange(y0 + 1.6, y1 - 1.6, 2.8):
                        _place_instance(f"{rname}_Shelf_{idx}", assets["bookshelf"], fcol, (float(gx), float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1

            elif cat in ("office", "infirmary"):
                idx = 1
                for gx in np.arange(x0 + 1.6, x1 - 1.5, 2.6):
                    for gy in np.arange(y0 + 1.5, y1 - 1.5, 2.3):
                        _place_instance(f"{rname}_OffDesk_{idx}", assets["office_desk"], fcol, (float(gx), float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1

            elif cat == "study":
                # Reading / Quiet Study zones (阅览室, 静音自习室, 研讨空间): neat sittable wooden desks & chairs!
                idx = 1
                for gx in np.arange(x0 + 1.5, x1 - 1.2, 2.0):
                    for gy in np.arange(y0 + 1.3, y1 - 1.2, 1.85):
                        # Keep Library 1F entrance foyer & stair landing zone completely clear!
                        if rname == "阅览室" and gx < 166.2 and gy < 39.2:
                            continue
                        _place_instance(f"{rname}_StudyDesk_{idx}", assets["student_desk"], fcol, (float(gx), float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1

            elif cat == "meeting":
                if rname == "讨论室":
                    # Library 2F Discussion zone: reading/discussion tables + chairs, clear of stair top landing!
                    idx = 1
                    for gx in np.arange(x0 + 1.8, x1 - 1.4, 2.4):
                        for gy in np.arange(y0 + 1.6, y1 - 1.6, 2.5):
                            if gx < 166.2 and gy < 40.0:
                                continue
                            _place_instance(f"{rname}_DiscussDesk_{idx}", assets["office_desk"], fcol, (float(gx), float(gy), zf), 0.0)
                            total_placed += 1
                            idx += 1
                else:
                    n_tables = max(1, int((w - 1.5) // 4.5))
                    step_x = (w - 1.5) / n_tables
                    for i in range(n_tables):
                        tx = x0 + 0.75 + (i + 0.5) * step_x
                        _place_instance(f"{rname}_Table_{i+1}", assets["conference_table"], fcol, (tx, cy, zf), 0.0)
                        total_placed += 1

            elif cat == "reception":
                _place_instance(f"{rname}_Sofa_1", assets["sofa_set"], fcol, (cx - 0.8, cy, zf), 0.0)
                total_placed += 1
                if w >= 8.0:
                    _place_instance(f"{rname}_Sofa_2", assets["sofa_set"], fcol, (cx + 1.8, cy, zf), math.pi)
                    total_placed += 1

            elif cat == "music":
                _place_instance(f"{rname}_Piano", assets["piano"], fcol, (x1 - 1.2, cy, zf), 0.0)
                total_placed += 1
                idx = 1
                for gx in np.arange(x0 + 1.5, x1 - 3.0, 1.8):
                    for gy in np.arange(y0 + 1.4, y1 - 1.4, 1.5):
                        _place_instance(f"{rname}_Seat_{idx}", assets["student_desk"], fcol, (float(gx), float(gy), zf), 0.0)
                        total_placed += 1
                        idx += 1

            elif cat == "wc":
                idx = 1
                # West WCs have their corridor door on the East wall (x1); place stalls on the opposite West wall (x0) facing East!
                is_west_wc = "西" in rname
                stall_x = (x0 + 0.9) if is_west_wc else (x1 - 0.9)
                stall_rot = math.pi if is_west_wc else 0.0
                for gy in np.arange(y0 + 1.1, y1 - 1.0, 1.35):
                    _place_instance(f"{rname}_Stall_{idx}", assets["wc_stall"], fcol, (stall_x, float(gy), zf), stall_rot)
                    total_placed += 1
                    idx += 1

            elif cat == "tatami":
                _place_instance(f"{rname}_Table", assets["sofa_set"], fcol, (cx - 0.5, cy, zf), 0.0)
                total_placed += 1

    f1_col = mesh_utils.ensure_collection("Furniture_1F", parent=root_col)
    sx0, sy0, sx1, sy1 = config.bbox_to_world(92, 108, 100, 116)
    z1 = config.floor_z(1)
    for i, lx in enumerate((sx0 + 1.8, sx0 + 4.8, sx0 + 7.8, sx0 + 10.2), 1):
        _place_instance(f"Lobby_ShoeLocker_{i}", assets["shoe_locker"], f1_col, (lx, 0.5 * (sy0 + sy1), z1), 0.0)
        total_placed += 1

    return total_placed
