"""Stage 2: Taisho-era main teaching building (1F red brick, 2F/3F plaster, kawara roofs, wainscoting)."""

from collections import defaultdict
import bmesh
import bpy
import numpy as np

from . import config
from . import mesh_utils
from . import room_registry


MAT_KEYS = [
    "ext_wall_cream",       # 0  Taisho lime plaster (2F/3F exterior)
    "int_wall_white",       # 1  Warm aged interior plaster (漆喰)
    "concrete_plinth",      # 2  Coastal granite stone plinth
    "floor_wood_classroom", # 3  Amber oiled floorboards
    "floor_terrazzo",       # 4  Deep oiled corridor wood floorboards
    "floor_tile_wc",        # 5  Ceramic WC mosaic tile
    "floor_tatami",         # 6  Tatami mats
    "ceiling_white",        # 7  Warm plaster ceiling
    "roof_tile_terracotta", # 8  Ibushi-Kawara smoked slate roof tiles
    "frame_dark_alu",       # 9  Dark walnut/cedar Taisho wood sash frame
    "glass_window",         # 10 Vintage window glass
    "door_wood",            # 11 Taisho wooden classroom door
    "metal_steel_light",    # 12 Antique dark wrought iron / brass
    "stair_tread",          # 13 Dark timber stair treads
    "ext_wall_accent",      # 14 Carved Tohoku stone belt courses & sills
    "ext_brick_warm",       # 15 Taisho weathered red brick (1F exterior)
    "wood_wainscot",        # 16 Interior vertical wood wainscoting (腰壁)
    "wood_beam",            # 17 Interior ceiling beams & roof eaves
    "observatory_dome",     # 18 Aged verdigris copper roof ridge trim
    "roof_membrane",        # 19 Flat waterproof rooftop terrace membrane
    "courtyard_paver",      # 20 Rooftop promenade stone paver accents
]
M = {k: i for i, k in enumerate(MAT_KEYS)}


def _room_floor_mat(category: str) -> int:
    if category == "wc":
        return M["floor_tile_wc"]
    if category == "tatami":
        return M["floor_tatami"]
    if category in ("machine", "storage", "infirmary"):
        return M["floor_terrazzo"]
    return M["floor_wood_classroom"]


def _is_gym1_cell(r: int, c: int) -> bool:
    gc0, gr0, gc1, gr1 = config.STANDALONE_SPECS["gym_1"]["bbox"]
    return gr0 <= r < gr1 and gc0 <= c < gc1


def _build_floor_state_grids(layout: dict) -> dict[int, dict]:
    states: dict[int, dict] = {}
    for fnum in (1, 2, 3):
        fd = layout["floors"][fnum]
        grid = fd["grid"]
        room_id = fd["room_id_grid"]
        room_map = {rm["id"]: rm for rm in fd["rooms"]}

        int_stair_mask = np.zeros_like(grid, dtype=bool)
        ext_stairs = []
        int_stairs = []
        for st in fd["stairs"]:
            c0, r0, c1, r1 = st["bbox"]
            if st["kind"] == "interior_stair":
                int_stair_mask[r0:r1, c0:c1] = True
                int_stairs.append(st)
            elif st["kind"] == "stair_landing_top":
                int_stair_mask[r0:r1, c0:c1] = True
            elif st["kind"] in ("exterior_step", "balcony_step"):
                ext_stairs.append(st)

        corridor_mask = grid == config.CID_CORRIDOR
        skybridge_mask = grid == config.CID_SKYBRIDGE
        atrium_mask = grid == config.CID_ATRIUM
        room_mask = room_id > 0
        indoor_mask = room_mask | corridor_mask | skybridge_mask | int_stair_mask

        states[fnum] = {
            "grid": grid,
            "room_id": room_id,
            "room_map": room_map,
            "room_mask": room_mask,
            "corridor_mask": corridor_mask,
            "skybridge_mask": skybridge_mask,
            "atrium_mask": atrium_mask,
            "int_stair_mask": int_stair_mask,
            "indoor_mask": indoor_mask,
            "int_stairs": int_stairs,
            "ext_stairs": ext_stairs,
        }
    return states


def _cell_tag(st: dict, r: int, c: int) -> tuple[str, int]:
    if r < 0 or r >= config.GRID_H or c < 0 or c >= config.GRID_W:
        return ("OUTSIDE", 0)
    if st["room_id"][r, c] > 0:
        return ("ROOM", int(st["room_id"][r, c]))
    if st["corridor_mask"][r, c]:
        return ("CORRIDOR", 0)
    if st["skybridge_mask"][r, c]:
        return ("SKYBRIDGE", 0)
    if st["int_stair_mask"][r, c]:
        return ("STAIR", 0)
    if st["atrium_mask"][r, c]:
        return ("ATRIUM", 0)
    if _is_gym1_cell(r, c):
        return ("GYM1", 0)
    return ("OUTSIDE", 0)


def _merge_runs(edges: list[tuple[int, int, str, int, int]]) -> list[dict]:
    grouped = defaultdict(list)
    for fixed_idx, run_idx, kind, id_a, id_b in edges:
        grouped[(fixed_idx, kind, id_a, id_b)].append(run_idx)

    merged = []
    for (fixed_idx, kind, id_a, id_b), indices in grouped.items():
        indices.sort()
        start = prev = indices[0]
        for idx in indices[1:]:
            if idx == prev + 1:
                prev = idx
            else:
                merged.append({"fixed": fixed_idx, "s0": start, "s1": prev + 1, "kind": kind, "id_a": id_a, "id_b": id_b})
                start = prev = idx
        merged.append({"fixed": fixed_idx, "s0": start, "s1": prev + 1, "kind": kind, "id_a": id_a, "id_b": id_b})
    return merged


def _exterior_window_openings(u0: float, u1: float, z0: float, is_corridor: bool, is_entrance_zone: bool = False) -> list[dict]:
    span = u1 - u0
    openings: list[dict] = []

    if is_entrance_zone and span >= 2.4:
        mid = 0.5 * (u0 + u1)
        dw = min(2.4, span - 0.5)
        openings.append({"u0": mid - dw * 0.5, "u1": mid + dw * 0.5, "z0": z0, "z1": z0 + 2.50, "kind": "door_glass"})
        return openings

    if span < 1.8:
        return openings

    # Taller Taisho vertical window rhythm
    sill = z0 + (0.95 if is_corridor else 0.90)
    head = z0 + (2.82 if is_corridor else 2.80)
    mod = config.WIN_BAY_MOD
    n_bays = max(1, int(span // mod))
    bay_w = span / n_bays
    pier = 0.50 if not is_corridor else 0.36
    for i in range(n_bays):
        bu0 = u0 + i * bay_w + pier
        bu1 = u0 + (i + 1) * bay_w - pier
        if bu1 - bu0 >= 0.72:
            openings.append({"u0": bu0, "u1": bu1, "z0": sill, "z1": head, "kind": "curtain_window" if is_corridor else "window"})
    return openings


def _corridor_partition_openings(u0: float, u1: float, z0: float, room_cat: str, place_door: bool) -> list[dict]:
    span = u1 - u0
    openings: list[dict] = []
    if span < 1.2:
        return openings

    is_double = room_cat in room_registry.DOUBLE_DOOR_CATEGORIES and span >= 4.2
    dw = config.DOOR_DOUBLE_W if is_double else config.DOOR_SINGLE_W
    door_kind = "door_double" if is_double else "door_single"

    door_ranges: list[tuple[float, float]] = []
    if place_door:
        if span >= 9.0 and room_cat in ("classroom", "tiered_classroom", "lab", "library"):
            d1, d2 = u0 + 1.35, u1 - 1.35
            door_ranges.append((d1 - dw * 0.5, d1 + dw * 0.5))
            door_ranges.append((d2 - dw * 0.5, d2 + dw * 0.5))
        else:
            mid = 0.5 * (u0 + u1)
            dw = min(dw, span - 0.30)
            door_ranges.append((mid - dw * 0.5, mid + dw * 0.5))

    for du0, du1 in door_ranges:
        openings.append({"u0": du0, "u1": du1, "z0": z0, "z1": z0 + config.DOOR_HEIGHT, "kind": door_kind})

    # Authentic Taisho corridor wooden transom windows (欄間窓)
    if room_cat not in ("wc", "storage", "machine"):
        cursor = u0 + 0.35
        segments = []
        for du0, du1 in sorted(door_ranges):
            if du0 - 0.35 - cursor >= 1.2:
                segments.append((cursor, du0 - 0.35))
            cursor = du1 + 0.35
        if u1 - 0.35 - cursor >= 1.2:
            segments.append((cursor, u1 - 0.35))
        for su0, su1 in segments:
            openings.append({"u0": su0, "u1": su1, "z0": z0 + config.CORR_HIGH_WIN_SILL, "z1": z0 + config.CORR_HIGH_WIN_HEAD, "kind": "high_window"})

    return openings


def _build_single_floor(
    fnum: int,
    states: dict[int, dict],
    mats: list[bpy.types.Material],
    floor_col: bpy.types.Collection,
) -> dict:
    st = states[fnum]
    z_floor = config.floor_z(fnum)
    z_ceil = z_floor + config.FLOOR_HEIGHT - config.SLAB_THICKNESS

    bm_struct = bmesh.new()
    bm_openings = bmesh.new()
    bm_stairs = bmesh.new()

    stair_cut_mask = np.zeros((config.GRID_H, config.GRID_W), dtype=bool)
    if fnum > 1:
        for bst in states[fnum - 1]["int_stairs"]:
            c0, r0, c1, r1 = bst["bbox"]
            if c1 - c0 > r1 - r0:
                stair_cut_mask[r0:r1, c0 + 1 : c1 - 1] = True
            elif c0 >= 108 and bst.get("direction") == "N":
                # Library 1F->2F stair: keep top landing at r0 solid, cut r0+1..r1 for smooth ascent
                stair_cut_mask[r0 + 1 : r1, c0:c1] = True
            else:
                stair_cut_mask[r0 + 1 : r1 - 1, c0:c1] = True

    slab_z0 = 0.0 if fnum == 1 else (z_floor - config.SLAB_THICKNESS)
    solid_slab_mask = st["indoor_mask"] & (~stair_cut_mask)
    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(solid_slab_mask):
        x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
        if fnum == 1:
            mesh_utils.add_box(bm_struct, x0, y0, slab_z0, x1, y1, z_floor - 0.05, M["concrete_plinth"])
        else:
            mesh_utils.add_box(bm_struct, x0, y0, slab_z0, x1, y1, slab_z0 + 0.10, M["ceiling_white"])
            mesh_utils.add_box(bm_struct, x0, y0, slab_z0 + 0.10, x1, y1, z_floor - 0.05, M["concrete_plinth"])

    # Taisho exposed dark-timber ceiling beams (天井梁) every 3.0m inside rooms
    for rm in st["room_map"].values():
        c0, r0, c1, r1 = rm["bbox"]
        rx0, ry0, rx1, ry1 = config.bbox_to_world(c0, r0, c1, r1)
        if (rx1 - rx0) >= 4.5 and (ry1 - ry0) >= 4.5:
            for bx in np.arange(rx0 + 3.0, rx1 - 1.0, 3.0):
                mesh_utils.add_box(bm_struct, float(bx) - 0.08, ry0 + 0.12, z_ceil - 0.16, float(bx) + 0.08, ry1 - 0.12, z_ceil, M["wood_beam"])

    # Oiled wooden corridor, stair-landing & room floorboards (5cm thick finish prevents slab seam light leaks)
    corr_finish_mask = (st["corridor_mask"] | st["skybridge_mask"] | st["int_stair_mask"]) & (~stair_cut_mask)
    for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(corr_finish_mask):
        x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
        mesh_utils.add_box(bm_struct, x0, y0, z_floor - 0.05, x1, y1, z_floor, M["floor_terrazzo"])

    for rm in st["room_map"].values():
        rm_mask = st["room_id"] == rm["id"]
        fmat = _room_floor_mat(rm["category"])
        for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(rm_mask):
            x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
            mesh_utils.add_box(bm_struct, x0, y0, z_floor - 0.05, x1, y1, z_floor, fmat)

    ext_step_mask = np.zeros((config.GRID_H, config.GRID_W), dtype=bool)
    if fnum == 1:
        for est in st["ext_stairs"]:
            c0, r0, c1, r1 = est["bbox"]
            ext_step_mask[max(0, r0 - 1) : min(config.GRID_H, r1 + 1), max(0, c0 - 1) : min(config.GRID_W, c1 + 1)] = True

    h_edges, v_edges = [], []
    lib_rids = {
        rid for rid, rm in st["room_map"].items() if rm["name"] in room_registry.LIBRARY_ROOM_NAMES
    }
    seminar_rids = {
        rid for rid, rm in st["room_map"].items() if "研讨空间" in rm["name"]
    }

    def is_lib_cell(r: int, c: int) -> bool:
        return c >= 108 and 96 <= r < 114 and (st["room_id"][r, c] in lib_rids or st["int_stair_mask"][r, c])

    def classify_pair(t1, t2, r1, c1, r2, c2):
        k1, id1 = t1
        k2, id2 = t2

        # 1. Independent Library Building separator wall along col=108 (separating Teaching Building c<108 from Library c>=108)
        if fnum in (1, 2) and c1 != c2 and min(c1, c2) == 107 and max(c1, c2) == 108 and 96 <= r1 < 114:
            # On 1F ONLY, the end of the corridor outside 保健室 (r=106..108) is the Library main entrance!
            if fnum == 1 and 106 <= r1 < 108:
                return ("LIB_ENTRANCE", 0, 0)
            return ("LIB_SEP_WALL", 0, 0)

        if t1 == t2:
            return None
        pair = {k1, k2}
        if "ATRIUM" in pair and ("CORRIDOR" in pair or "ROOM" in pair):
            return ("ATRIUM_RAIL", 0, 0)
        if "SKYBRIDGE" in pair and "OUTSIDE" in pair:
            return ("SKYBRIDGE_SIDE", 0, 0)
        if "SKYBRIDGE" in pair and "CORRIDOR" in pair:
            return None
        if "GYM1" in pair:
            inner_k, inner_id = (k1, id1) if k2 == "GYM1" else (k2, id2)
            # Gym 1 is shifted 3.0m East & linked via a 1F covered corridor; only 1F corridor keeps GYM1_DOOR!
            if fnum == 1 and inner_k == "CORRIDOR":
                return ("GYM1_DOOR", 0, 0)
            if inner_k == "ROOM":
                return ("EXT_ROOM", inner_id, 0)
            if inner_k == "CORRIDOR":
                return ("EXT_CORRIDOR", 0, 0)
            if inner_k == "STAIR":
                return ("EXT_STAIR", 0, 0)
            return None
        if "OUTSIDE" in pair:
            inner_k, inner_id = (k1, id1) if k2 == "OUTSIDE" else (k2, id2)
            if inner_k == "ROOM":
                return ("EXT_ROOM", inner_id, 0)
            if inner_k == "CORRIDOR":
                if fnum == 1 and ext_step_mask[r1 if k1 != "OUTSIDE" else r2, c1 if k1 != "OUTSIDE" else c2]:
                    return ("EXT_ENTRANCE", 0, 0)
                return ("EXT_CORRIDOR", 0, 0)
            if inner_k == "STAIR":
                return ("EXT_STAIR", 0, 0)
            return None
        if pair == {"ROOM", "CORRIDOR"}:
            rid = id1 if k1 == "ROOM" else id2
            if rid in seminar_rids:
                return ("SEMINAR_LOW_WALL", rid, 0)
            return ("ROOM_CORR", rid, 0)
        if k1 == "ROOM" and k2 == "ROOM" and id1 != id2:
            # Open-plan Library: NO interior partition walls between Library functional zones!
            if id1 in lib_rids and id2 in lib_rids:
                return None
            a, b = (id1, id2) if id1 < id2 else (id2, id1)
            return ("ROOM_ROOM", a, b)
        if pair == {"ROOM", "STAIR"}:
            rid = id1 if k1 == "ROOM" else id2
            # Open 2F/3F Seminar Space bordering 大厅西楼梯: use safety balustrade instead of full solid wall
            if rid in seminar_rids:
                return ("ATRIUM_RAIL", 0, 0)
            # Inside Library (c >= 108): keep stair open on 1F; on 2F guard stairwell east & south edges with balustrade
            if rid in lib_rids and (is_lib_cell(r1, c1) or is_lib_cell(r2, c2)):
                if fnum == 1:
                    return None
                # On 2F, keep North landing (r=100) open so player walks off stair into 讨论室; rail East (c=110, r>=101) & South (r=106)
                sr = r1 if k1 == "STAIR" else r2
                rr = r1 if k1 == "ROOM" else r2
                if rr < sr:
                    return None
                if sr == 100 and rr == 100:
                    return None
                return ("ATRIUM_RAIL", 0, 0)
            return ("ROOM_STAIR", rid, 0)
        if pair == {"STAIR", "CORRIDOR"} and fnum in (2, 3):
            # Guard every open stairwell drop-off pit (stair_cut_mask) facing a corridor with a protective balustrade!
            sr, sc = (r1, c1) if k1 == "STAIR" else (r2, c2)
            if stair_cut_mask[sr, sc]:
                return ("ATRIUM_RAIL", 0, 0)
        return None

    for r in range(config.GRID_H + 1):
        for c in range(config.GRID_W):
            r1 = min(max(r - 1, 0), config.GRID_H - 1)
            r2 = min(max(r, 0), config.GRID_H - 1)
            res = classify_pair(_cell_tag(st, r - 1, c), _cell_tag(st, r, c), r1, c, r2, c)
            if res:
                h_edges.append((r, c, res[0], res[1], res[2]))

    for c in range(config.GRID_W + 1):
        for r in range(config.GRID_H):
            c1 = min(max(c - 1, 0), config.GRID_W - 1)
            c2 = min(max(c, 0), config.GRID_W - 1)
            res = classify_pair(_cell_tag(st, r, c - 1), _cell_tag(st, r, c), r, c1, r, c2)
            if res:
                v_edges.append((c, r, res[0], res[1], res[2]))

    h_runs = _merge_runs(h_edges)
    v_runs = _merge_runs(v_edges)

    rooms_with_corr_wall = set()
    best_corr_span_by_room: dict[int, tuple[str, int, int]] = {}
    for orient, runs in (("H", h_runs), ("V", v_runs)):
        for idx, run in enumerate(runs):
            if run["kind"] == "ROOM_CORR":
                rid = run["id_a"]
                rooms_with_corr_wall.add(rid)
                length = run["s1"] - run["s0"]
                prev = best_corr_span_by_room.get(rid)
                if prev is None or length > prev[2]:
                    best_corr_span_by_room[rid] = (orient, idx, length)

    fallback_room_pairs = set()
    for rid in st["room_map"]:
        if rid not in rooms_with_corr_wall:
            best_pair, best_len = None, -1
            for runs in (h_runs, v_runs):
                for run in runs:
                    if run["kind"] == "ROOM_ROOM" and (run["id_a"] == rid or run["id_b"] == rid):
                        ln = run["s1"] - run["s0"]
                        if ln > best_len:
                            best_len, best_pair = ln, (run["id_a"], run["id_b"])
            if best_pair:
                fallback_room_pairs.add(best_pair)

    used_fallback_pairs = set()
    door_count = 0

    # Taisho architectural stratification: 1F weathered red brick, 2F/3F warm aged lime plaster
    ext_wall_mat = M["ext_brick_warm"] if fnum == 1 else M["ext_wall_cream"]

    def emit_run(orient: str, idx: int, run: dict):
        nonlocal door_count
        kind = run["kind"]
        if orient == "H":
            axis = "X"
            coord = (config.GRID_H - run["fixed"]) * config.CELL_M
            u0, u1 = run["s0"] * config.CELL_M, run["s1"] * config.CELL_M
        else:
            axis = "Y"
            coord = run["fixed"] * config.CELL_M
            u0 = (config.GRID_H - run["s1"]) * config.CELL_M
            u1 = (config.GRID_H - run["s0"]) * config.CELL_M

        if kind == "ATRIUM_RAIL":
            mesh_utils.add_balustrade(bm_openings, axis, coord, u0, u1, z_floor, config.RAILING_HEIGHT, M["frame_dark_alu"], M["ext_wall_accent"])
            return

        if kind == "SEMINAR_LOW_WALL":
            # Open 2F/3F Seminar Space: low 0.95m wood-capped dwarf wall delineating the boundary with wide open walk-through gap (no door!)
            span = u1 - u0
            gap = min(3.4, span * 0.40) if span >= 5.0 else min(2.2, span * 0.45)
            mid = 0.5 * (u0 + u1)
            lw_h = 0.95
            lw_t = config.INT_WALL_THICK
            for seg_a, seg_b in ((u0, mid - gap * 0.5), (mid + gap * 0.5, u1)):
                if seg_b - seg_a < 0.25:
                    continue
                mesh_utils._wall_box(bm_openings, axis, coord, seg_a, seg_b, z_floor, z_floor + lw_h - 0.06, lw_t, M["wood_wainscot"])
                mesh_utils._wall_box(bm_openings, axis, coord, seg_a - 0.02, seg_b + 0.02, z_floor + lw_h - 0.06, z_floor + lw_h, lw_t + 0.08, M["frame_dark_alu"])
                # End-cap newel post at the open entrance side
                post_u = seg_b if seg_a == u0 else seg_a
                mesh_utils._wall_box(bm_openings, axis, coord, post_u - 0.09, post_u + 0.09, z_floor, z_floor + lw_h + 0.05, lw_t + 0.10, M["frame_dark_alu"])
            return

        if kind == "SKYBRIDGE_SIDE":
            # Authentic Taisho covered wooden gallery bridge (渡り廊下)
            ops = []
            n = max(2, int((u1 - u0) // 2.2))
            bw = (u1 - u0) / n
            for i in range(n):
                ops.append({"u0": u0 + i * bw + 0.16, "u1": u0 + (i + 1) * bw - 0.16, "z0": z_floor + 0.95, "z1": z_ceil - 0.25, "kind": "window"})
            mesh_utils.add_wall_with_openings(
                bm_openings, axis, coord, u0, u1, z_floor, z_ceil, 0.18, ops,
                M["ext_wall_cream"], M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
                mat_wainscot=M["wood_wainscot"], wainscot_h=0.95,
            )
            return

        if kind in ("EXT_ROOM", "EXT_CORRIDOR", "EXT_STAIR", "EXT_ENTRANCE"):
            is_corr = kind in ("EXT_CORRIDOR", "EXT_ENTRANCE")
            is_ent = kind == "EXT_ENTRANCE"
            ops = _exterior_window_openings(u0, u1, z_floor, is_corridor=is_corr, is_entrance_zone=is_ent)
            if is_ent and ops:
                door_count += 1
            # Beneath the walkable 4F 观海天台 terrace (x=[66,102], y=[19.5,34.5]), keep 3F exterior wall tops
            # and stone belt courses strictly below z4=11.10m so nothing protrudes through the terrace floor!
            under_rooftop = (
                fnum == 3
                and (
                    (axis == "X" and 19.4 <= coord <= 34.6 and u1 > 65.9 and u0 < 102.1)
                    or (axis == "Y" and 65.9 <= coord <= 102.1 and u1 > 19.4 and u0 < 34.6)
                )
            )
            ext_z1 = (z_floor + config.FLOOR_HEIGHT - 0.04) if under_rooftop else (z_floor + config.FLOOR_HEIGHT)
            mesh_utils.add_wall_with_openings(
                bm_struct if not ops else bm_openings,
                axis, coord, u0, u1, z_floor, ext_z1, config.EXT_WALL_THICK, ops,
                ext_wall_mat, M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
                mat_sill_stone=M["ext_wall_accent"],
                z_embed_top=0.0 if under_rooftop else 0.02,
            )
            # Carved stone belt course (腰线) separating each story on exterior facades
            bc_z0 = z_floor + config.FLOOR_HEIGHT - 0.24 if under_rooftop else z_floor + config.FLOOR_HEIGHT - 0.20
            bc_z1 = z_floor + config.FLOOR_HEIGHT - 0.04 if under_rooftop else z_floor + config.FLOOR_HEIGHT + 0.02
            mesh_utils._wall_box(bm_struct, axis, coord, u0 - 0.04, u1 + 0.04, bc_z0, bc_z1, config.EXT_WALL_THICK + 0.10, M["ext_wall_accent"])
            return

        if kind in ("LIB_SEP_WALL", "GYM1_SOLID"):
            mesh_utils.add_wall_with_openings(
                bm_struct, axis, coord, u0, u1, z_floor, z_floor + config.FLOOR_HEIGHT, config.EXT_WALL_THICK, [],
                M["int_wall_white"], M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
                mat_wainscot=M["wood_wainscot"], wainscot_h=1.15,
            )
            return

        if kind == "LIB_ENTRANCE":
            mid = 0.5 * (u0 + u1)
            dw = min(1.80, (u1 - u0) - 0.30)
            ops = [{"u0": mid - dw * 0.5, "u1": mid + dw * 0.5, "z0": z_floor, "z1": z_floor + 2.30, "kind": "door_double"}]
            door_count += 1
            mesh_utils.add_wall_with_openings(
                bm_openings, axis, coord, u0, u1, z_floor, z_ceil, config.EXT_WALL_THICK, ops,
                M["int_wall_white"], M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
                mat_wainscot=M["wood_wainscot"], wainscot_h=1.15,
            )
            return

        if kind == "GYM1_DOOR":
            mid = 0.5 * (u0 + u1)
            ops = []
            # 1F East corridor links to shifted Gym 1 through a 3.0m glazed covered corridor (y = mid ± 1.60)
            if fnum == 1 and u1 - u0 >= 2.2:
                ops.append({"u0": mid - 1.0, "u1": mid + 1.0, "z0": z_floor, "z1": z_floor + 2.30, "kind": "door_double"})
                door_count += 1
                # Flanking exterior windows outside the 3.2m connecting corridor footprint
                if (mid - 2.1) - (u0 + 0.65) >= 1.2:
                    ops.append({"u0": u0 + 0.65, "u1": mid - 2.1, "z0": z_floor + 0.95, "z1": z_floor + 2.82, "kind": "curtain_window"})
                if (u1 - 0.65) - (mid + 2.1) >= 1.2:
                    ops.append({"u0": mid + 2.1, "u1": u1 - 0.65, "z0": z_floor + 0.95, "z1": z_floor + 2.82, "kind": "curtain_window"})
            mesh_utils.add_wall_with_openings(
                bm_openings if ops else bm_struct, axis, coord, u0, u1, z_floor, z_floor + config.FLOOR_HEIGHT, config.EXT_WALL_THICK, ops,
                ext_wall_mat, M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
                mat_sill_stone=M["ext_wall_accent"],
            )
            mesh_utils._wall_box(bm_struct, axis, coord, u0 - 0.04, u1 + 0.04, z_floor + config.FLOOR_HEIGHT - 0.20, z_floor + config.FLOOR_HEIGHT + 0.02, config.EXT_WALL_THICK + 0.10, M["ext_wall_accent"])
            return

        if kind == "ROOM_CORR":
            rid = run["id_a"]
            rm = st["room_map"][rid]
            best = best_corr_span_by_room.get(rid)
            place_door = (best is not None and best[0] == orient and best[1] == idx)
            ops = _corridor_partition_openings(u0, u1, z_floor, rm["category"], place_door=place_door)
            if place_door:
                door_count += sum(1 for o in ops if o["kind"].startswith("door"))
            mesh_utils.add_wall_with_openings(
                bm_openings, axis, coord, u0, u1, z_floor, z_ceil, config.INT_WALL_THICK, ops,
                M["int_wall_white"], M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
                mat_wainscot=M["wood_wainscot"], wainscot_h=1.15,
            )
            return

        if kind == "ROOM_ROOM":
            pair = (run["id_a"], run["id_b"])
            ops = []
            if pair in fallback_room_pairs and pair not in used_fallback_pairs and (u1 - u0) >= 1.5:
                used_fallback_pairs.add(pair)
                mid = 0.5 * (u0 + u1)
                ops.append({"u0": mid - 0.50, "u1": mid + 0.50, "z0": z_floor, "z1": z_floor + config.DOOR_HEIGHT, "kind": "door_single"})
                door_count += 1
            mesh_utils.add_wall_with_openings(
                bm_struct if not ops else bm_openings, axis, coord, u0, u1, z_floor, z_ceil, config.INT_WALL_THICK, ops,
                M["int_wall_white"], M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
                mat_wainscot=M["wood_wainscot"], wainscot_h=1.15,
            )
            return

        if kind == "ROOM_STAIR":
            mesh_utils.add_wall_with_openings(
                bm_struct, axis, coord, u0, u1, z_floor, z_ceil, config.INT_WALL_THICK, [],
                M["int_wall_white"], M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
                mat_wainscot=M["wood_wainscot"], wainscot_h=1.15,
            )

    for idx, run in enumerate(h_runs):
        emit_run("H", idx, run)
    for idx, run in enumerate(v_runs):
        emit_run("V", idx, run)

    # Interior Taisho wooden staircases & exterior granite entrance steps
    if fnum in (1, 2):
        for ist in st["int_stairs"]:
            x0, y0, x1, y1 = config.bbox_to_world(*ist["bbox"])
            mesh_utils.add_stair_flight(bm_stairs, x0, y0, x1, y1, z_floor, z_floor + config.FLOOR_HEIGHT, ist["direction"], M["concrete_plinth"], M["stair_tread"], M["frame_dark_alu"], is_exterior=False)
    elif fnum == 3:
        # Extend 南翼中楼梯 (46, 102, 52, 104) with 3F->4F staircase flight up to the 观海天台 rooftop terrace!
        for ist in st["int_stairs"]:
            if tuple(ist["bbox"]) == (46, 102, 52, 104):
                x0, y0, x1, y1 = config.bbox_to_world(*ist["bbox"])
                mesh_utils.add_stair_flight(bm_stairs, x0, y0, x1, y1, z_floor, z_floor + config.FLOOR_HEIGHT, ist["direction"], M["concrete_plinth"], M["stair_tread"], M["frame_dark_alu"], is_exterior=False)

    if fnum == 1:
        for est in st["ext_stairs"]:
            x0, y0, x1, y1 = config.bbox_to_world(*est["bbox"])
            mesh_utils.add_stair_flight(bm_stairs, x0, y0, x1, y1, 0.0, config.GROUND_PLINTH_H, est["direction"], M["concrete_plinth"], M["concrete_plinth"], M["frame_dark_alu"], is_exterior=True)

    mesh_utils.finalize_bmesh_object(f"MainBuilding_{fnum}F_SlabsWalls", bm_struct, floor_col, mats)
    mesh_utils.finalize_bmesh_object(f"MainBuilding_{fnum}F_OpeningsPartitions", bm_openings, floor_col, mats)
    mesh_utils.finalize_bmesh_object(f"MainBuilding_{fnum}F_Stairs", bm_stairs, floor_col, mats)

    return {"floor": fnum, "rooms": len(st["room_map"]), "doors_placed": door_count, "interior_stairs": len(st["int_stairs"])}


def _add_chainlink_fence(
    bm: bmesh.types.BMesh,
    axis: str,
    coord: float,
    u0: float,
    u1: float,
    z0: float,
    z1: float,
    mat_steel: int,
    post_step: float = 2.4,
    wire_step: float = 0.30,
) -> None:
    """Build an iconic Japanese school rooftop tall chain-link safety fence (0 open edges)."""
    span = u1 - u0
    if span < 0.25:
        return
    # Horizontal top, mid & bottom steel rails
    z_mid = 0.5 * (z0 + z1)
    mesh_utils._wall_box(bm, axis, coord, u0, u1, z0 + 0.03, z0 + 0.08, 0.045, mat_steel)
    mesh_utils._wall_box(bm, axis, coord, u0, u1, z_mid - 0.022, z_mid + 0.022, 0.040, mat_steel)
    mesh_utils._wall_box(bm, axis, coord, u0, u1, z1 - 0.055, z1, 0.055, mat_steel)

    # Fine horizontal lattice wire strands
    for frac in (0.18, 0.34, 0.66, 0.82):
        wz = z0 + (z1 - z0) * frac
        mesh_utils._wall_box(bm, axis, coord, u0, u1, wz - 0.008, wz + 0.008, 0.016, mat_steel)

    # Primary structural steel posts every ~2.4m (including both endpoints)
    n_posts = max(1, int(round(span / post_step)))
    for i in range(n_posts + 1):
        pu = u0 + span * i / n_posts
        mesh_utils._wall_box(bm, axis, coord, pu - 0.032, pu + 0.032, z0, z1 + 0.04, 0.064, mat_steel)

    # Crisp vertical chain-link lattice mullions
    n_wires = max(2, int(round(span / wire_step)))
    for i in range(1, n_wires):
        wu = u0 + span * i / n_wires
        mesh_utils._wall_box(bm, axis, coord, wu - 0.008, wu + 0.008, z0 + 0.08, z1 - 0.055, 0.016, mat_steel)


def _build_roofs_and_skylight(
    states: dict[int, dict],
    mats: list[bpy.types.Material],
    roof_col: bpy.types.Collection,
) -> None:
    """Build authentic Japanese Ibushi-Kawara pitched hip/gable roofs & walkable 4F Ocean-View Rooftop Terrace."""
    bm_roof = bmesh.new()

    # 1) Structural ceiling deck under every roofed cell (prevents daylight leaks inside)
    for fnum in (1, 2, 3):
        cur_mask = states[fnum]["indoor_mask"]
        if fnum < 3:
            above_mask = states[fnum + 1]["indoor_mask"] | states[fnum + 1]["atrium_mask"]
            roof_mask = cur_mask & (~above_mask)
        else:
            roof_mask = cur_mask.copy()
            # Exclude South-Central Wing (44,102,68,112) — replaced by walkable 观海天台 terrace deck with stair cutout!
            roof_mask[102:112, 44:68] = False

        if not np.any(roof_mask):
            continue
        z_roof = config.floor_z(fnum) + config.FLOOR_HEIGHT
        for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(roof_mask):
            x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
            mesh_utils.add_box(bm_roof, x0, y0, z_roof - config.SLAB_THICKNESS, x1, y1, z_roof - 0.08, M["ceiling_white"])
            mesh_utils.add_box(bm_roof, x0, y0, z_roof - 0.08, x1, y1, z_roof, M["roof_tile_terracotta"])

    # 2) Authentic Taisho pitched Ibushi-Kawara hip roofs over the distinct building wings
    z3 = config.floor_z(3) + config.FLOOR_HEIGHT  # 11.10m
    z2 = config.floor_z(2) + config.FLOOR_HEIGHT

    # 3F Major Wings (exact grid bboxes matching 3F layout; South-Central Wing (44,102,68,112) is now open 观海天台!)
    pitched_wings_3f = [
        # North Wing main block (c=32..92, r=72..86)
        (32, 72, 92, 86, 3.8),
        # West Connecting Bar (c=32..42, r=86..102)
        (32, 86, 42, 102, 2.8),
        # South-West Wing (c=4..44, r=102..110) — zero East overhang so hip ends flush at terrace edge x=66.0!
        (4, 102, 44, 110, 2.6),
        # South-East Main Hall Block (c=68..108, r=96..114) — West block has zero West overhang flush at x=102.0!
        (68, 96, 86, 114, 3.4),
        (92, 96, 108, 114, 3.4),
        (86, 106, 92, 114, 2.4),
        (86, 96, 92, 98, 1.4),
    ]
    for c0, r0, c1, r1, rise in pitched_wings_3f:
        x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
        # Keep North Wing East eave tight for Gym1; flush-zero overhangs facing 观海天台 at x=66.0 & x=102.0!
        oh_e = 0.14 if (c1 == 92 and r0 == 72) else (0.0 if (c0 == 4 and c1 == 44 and r0 == 102) else None)
        oh_w = 0.0 if (c0 == 68 and c1 == 86 and r0 == 96) else None
        mesh_utils.add_pitched_hip_roof(
            bm_roof, x0, y0, x1, y1, z3, z3 + rise,
            M["roof_tile_terracotta"], M["observatory_dome"], M["wood_beam"],
            overhang=0.75, overhang_w=oh_w, overhang_e=oh_e,
        )

    # 2B) Walkable 4F Ocean-View Flat Rooftop Terrace (观海天台 / 屋上) over (44, 102, 68, 112) at z4 = 11.10m
    tx0, ty0, tx1, ty1 = config.bbox_to_world(44, 102, 68, 112)  # x=[66.0, 102.0], y=[19.5, 34.5]
    sh_x0, sh_y0, sh_x1, sh_y1 = config.bbox_to_world(46, 102, 52, 104)  # 南翼中楼梯 x=[69.0, 78.0], y=[31.5, 34.5]

    # Terrace deck slab (z=[10.85, 11.10]) split cleanly around 南翼中楼梯 cutout
    for rx0, ry0, rx1, ry1 in (
        (tx0, sh_y0, sh_x0, ty1),    # West of stairwell: x=[66.0, 69.0], y=[31.5, 34.5]
        (sh_x1, sh_y0, tx1, ty1),    # East of stairwell: x=[78.0, 102.0], y=[31.5, 34.5]
        (tx0, ty0, tx1, sh_y0),      # South main ocean terrace: x=[66.0, 102.0], y=[19.5, 31.5]
    ):
        mesh_utils.add_box(bm_roof, rx0, ry0, z3 - config.SLAB_THICKNESS, rx1, ry1, z3 - 0.06, M["ceiling_white"])
        mesh_utils.add_box(bm_roof, rx0, ry0, z3 - 0.06, rx1, ry1, z3, M["roof_membrane"])

    # Decorative stone promenade tile paver pads (courtyard_paver) on rooftop deck (zero Z-fighting)
    for px0 in (68.0, 74.0, 80.0, 86.0, 92.0, 96.5):
        px1 = min(px0 + 4.8, 100.4)
        mesh_utils.add_box(bm_roof, px0, 20.6, z3, px1, 29.8, z3 + 0.015, M["courtyard_paver"])
    mesh_utils.add_box(bm_roof, 80.5, 31.4, z3, 86.5, 33.9, z3 + 0.015, M["courtyard_paver"])

    # Stone fascia drip course + architectural support corbels along North terrace cantilever edge
    mesh_utils.add_box(bm_roof, sh_x1, ty1 - 0.10, z3 - config.SLAB_THICKNESS, tx1, ty1 + 0.08, z3, M["ext_wall_accent"])
    for cx_corb in (82.0, 88.0, 94.0, 100.0):
        mesh_utils.add_box(bm_roof, cx_corb - 0.16, 31.5, z3 - 0.52, cx_corb + 0.16, ty1 - 0.12, z3 - config.SLAB_THICKNESS, M["ext_wall_accent"])

    # Rooftop Stair Penthouse (屋上塔屋) over x=[68.6, 80.2], y=[31.1, 34.5..34.62], z=[11.10, 14.20]
    ph_x0, ph_x1 = 68.60, 80.20
    ph_y0, ph_y1 = 31.10, 34.62  # Outer North face 34.62 flush with 3F exterior wall below; inner face 34.40 clears stairs!
    ph_wt = 0.24
    ph_z_wall_top = 13.95

    # Penthouse West wall (solid) & North wall (flush continuation of 3F facade)
    mesh_utils.add_box(bm_roof, ph_x0, ph_y0, z3, ph_x0 + ph_wt, ph_y1, ph_z_wall_top, M["ext_wall_cream"])
    mesh_utils.add_box(bm_roof, ph_x0 + ph_wt, 34.40, z3, ph_x1 - ph_wt, ph_y1, ph_z_wall_top, M["ext_wall_cream"])

    # Penthouse South wall with high Taisho clerestory daylight window overlooking terrace
    ph_s_ops = [{"u0": 71.5, "u1": 76.5, "z0": z3 + 1.25, "z1": z3 + 2.25, "kind": "high_window"}]
    mesh_utils.add_wall_with_openings(
        bm_roof, "X", ph_y0 + ph_wt * 0.5, ph_x0 + ph_wt, ph_x1 - ph_wt, z3, ph_z_wall_top, ph_wt, ph_s_ops,
        M["ext_wall_cream"], M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
        z_embed_bot=0.0, z_embed_top=0.0,
    )

    # Penthouse East wall (x=[79.96, 80.20]) split cleanly around doorway y=[32.0, 33.6], z=[11.10, 13.35] (door_4f_rooftop)
    ph_e_ops = [{"u0": 32.0, "u1": 33.6, "z0": z3, "z1": 13.35, "kind": "door_double"}]
    mesh_utils.add_wall_with_openings(
        bm_roof, "Y", ph_x1 - ph_wt * 0.5, ph_y0, ph_y1, z3, ph_z_wall_top, ph_wt, ph_e_ops,
        M["ext_wall_cream"], M["frame_dark_alu"], M["glass_window"], M["door_wood"], M["metal_steel_light"],
        z_embed_bot=0.0, z_embed_top=0.0,
    )

    # Penthouse interior ceiling + flat overhanging cap roof (z=[13.95, 14.20])
    mesh_utils.add_box(bm_roof, ph_x0 + ph_wt, ph_y0 + ph_wt, ph_z_wall_top - 0.05, ph_x1 - ph_wt, 34.40, ph_z_wall_top, M["ceiling_white"])
    mesh_utils.add_box(bm_roof, ph_x0 - 0.35, ph_y0 - 0.35, ph_z_wall_top, ph_x1 + 0.35, ph_y1 + 0.32, 14.15, M["ext_wall_accent"])
    mesh_utils.add_box(bm_roof, ph_x0 - 0.35, ph_y0 - 0.35, 14.15, ph_x1 + 0.35, ph_y1 + 0.32, 14.20, M["roof_membrane"])

    # 4-Edge Stone Parapet (z=[11.10, 11.55]) + Iconic Japanese School Tall Chain-Link Safety Fence (z=[11.55, 13.30])
    pt = 0.24
    z_par_mid = z3 + 0.40  # 11.50m
    z_par_top = z3 + 0.45  # 11.55m
    z_fence_top = 13.30
    parapet_boxes = (
        (tx0, ty0, tx1, ty0 + pt),           # South edge (ocean view)
        (tx0, ty0 + pt, tx0 + pt, ty1 - pt), # West edge (flush inside x=66.0)
        (tx1 - pt, ty0 + pt, tx1, ty1 - pt), # East edge (flush inside x=102.0)
        (tx0, ty1 - pt, ph_x0, ty1),         # North-West edge (West of penthouse)
        (ph_x1, ty1 - pt, tx1, ty1),         # North-East edge (East of penthouse)
    )
    for px0, py0, px1, py1 in parapet_boxes:
        mesh_utils.add_box(bm_roof, px0, py0, z3, px1, py1, z_par_mid, M["concrete_plinth"])
        mesh_utils.add_box(bm_roof, px0, py0, z_par_mid, px1, py1, z_par_top, M["ext_wall_accent"])

    _add_chainlink_fence(bm_roof, "X", ty0 + pt * 0.5, tx0 + pt * 0.5, tx1 - pt * 0.5, z_par_top, z_fence_top, M["metal_steel_light"])
    _add_chainlink_fence(bm_roof, "Y", tx0 + pt * 0.5, ty0 + pt * 0.5, ty1 - pt * 0.5, z_par_top, z_fence_top, M["metal_steel_light"])
    _add_chainlink_fence(bm_roof, "Y", tx1 - pt * 0.5, ty0 + pt * 0.5, ty1 - pt * 0.5, z_par_top, z_fence_top, M["metal_steel_light"])
    _add_chainlink_fence(bm_roof, "X", ty1 - pt * 0.5, tx0 + pt * 0.5, ph_x0 - 0.02, z_par_top, z_fence_top, M["metal_steel_light"])
    _add_chainlink_fence(bm_roof, "X", ty1 - pt * 0.5, ph_x1 + 0.02, tx1 - pt * 0.5, z_par_top, z_fence_top, M["metal_steel_light"])

    # 3F Skybridge pitched kawara gable roof (渡り廊下屋根 - per merged rectangle)
    sb_mask = states[3]["skybridge_mask"]
    if np.any(sb_mask):
        for c0, r0, c1, r1 in mesh_utils.merge_grid_to_rectangles(sb_mask):
            x0, y0, x1, y1 = config.bbox_to_world(c0, r0, c1, r1)
            mesh_utils.add_gable_roof_along(bm_roof, x0, y0, x1, y1, z3, z3 + 1.55, "Y", M["roof_tile_terracotta"], M["ext_wall_cream"], M["observatory_dome"], overhang=0.45)

    # 2F East Library Wing pitched kawara hip roof (c=108..120, r=96..114)
    # Flush against 3F East exterior wall outer face (x0 + EXT_WALL_THICK/2) with zero West overhang so it never stabs into 3F rooms!
    x0, y0, x1, y1 = config.bbox_to_world(108, 96, 120, 114)
    mesh_utils.add_pitched_hip_roof(
        bm_roof, x0 + config.EXT_WALL_THICK * 0.5, y0, x1, y1, z2, z2 + 3.2,
        M["roof_tile_terracotta"], M["observatory_dome"], M["wood_beam"],
        overhang=0.70, overhang_w=0.0,
    )

    # 1F Student Entrance grand Taisho gabled timber porch canopy (玄関車寄せ)
    # Flush against 2F South exterior wall outer face (ey1 - EXT_WALL_THICK/2) with zero North overhang so it never stabs into 2F 二年B班/三年A班/二年A班!
    ex0, ey0, ex1, ey1 = config.bbox_to_world(92, 114, 100, 118)
    z1_top = config.floor_z(1) + config.FLOOR_HEIGHT
    mesh_utils.add_gable_roof_along(
        bm_roof, ex0, ey0, ex1, ey1 - config.EXT_WALL_THICK * 0.5, z1_top, z1_top + 1.9, "Y",
        M["roof_tile_terracotta"], M["ext_wall_cream"], M["observatory_dome"],
        overhang=0.55, overhang_n=0.0,
    )

    # 3F Atrium classical timber-framed pitched skylight lantern (採光ランタン)
    atrium_3f = states[3]["atrium_mask"]
    if np.any(atrium_3f):
        rs, cs = np.where(atrium_3f)
        ax0, ay0, ax1, ay1 = config.bbox_to_world(int(cs.min()), int(rs.min()), int(cs.max()) + 1, int(rs.max()) + 1)
        mesh_utils.add_box(bm_roof, ax0 - 0.18, ay0 - 0.18, z3, ax1 + 0.18, ay0 + 0.18, z3 + 0.65, M["wood_beam"])
        mesh_utils.add_box(bm_roof, ax0 - 0.18, ay1 - 0.18, z3, ax1 + 0.18, ay1 + 0.18, z3 + 0.65, M["wood_beam"])
        mesh_utils.add_box(bm_roof, ax0 - 0.18, ay0, z3, ax0 + 0.18, ay1, z3 + 0.65, M["wood_beam"])
        mesh_utils.add_box(bm_roof, ax1 - 0.18, ay0, z3, ax1 + 0.18, ay1, z3 + 0.65, M["wood_beam"])
        mesh_utils.add_box(bm_roof, ax0, ay0, z3 + 0.60, ax1, ay1, z3 + 0.64, M["glass_window"])
        for i in range(1, 4):
            mx = ax0 + (ax1 - ax0) * i / 4.0
            my = ay0 + (ay1 - ay0) * i / 4.0
            mesh_utils.add_box(bm_roof, mx - 0.05, ay0, z3 + 0.52, mx + 0.05, ay1, z3 + 0.68, M["wood_beam"])
            mesh_utils.add_box(bm_roof, ax0, my - 0.05, z3 + 0.52, ax1, my + 0.05, z3 + 0.68, M["wood_beam"])

    mesh_utils.finalize_bmesh_object("MainBuilding_Roofs_Skylight", bm_roof, roof_col, mats)


def build_main_building(layout: dict, mat_lib: dict[str, bpy.types.Material]) -> list[dict]:
    mats = [mat_lib[k] for k in MAT_KEYS]
    states = _build_floor_state_grids(layout)
    stats = []

    for fnum in (1, 2, 3):
        col = mesh_utils.ensure_collection(f"0{fnum}_MainBuilding_{fnum}F")
        stats.append(_build_single_floor(fnum, states, mats, col))

    roof_col = mesh_utils.ensure_collection("04_MainBuilding_Roof")
    _build_roofs_and_skylight(states, mats, roof_col)
    return stats
