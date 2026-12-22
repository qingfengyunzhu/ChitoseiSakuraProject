r"""Export textured campus GLB + exact 1F wall/door collision segments + 44 YSM character catalog.

Fixes glTF procedural-shader washout by converting all 45 Blender procedural materials into
glTF-native Principled BSDF materials with packed procedural image textures (bricks, Taisho wood
planks, kawara roof tiles, plaster, flagstones, grass, track, transparent glass, etc.).

Also extracts the exact 1F wall runs and door openings from build_architecture logic, carves out
static 1F interactive door leaves from the campus mesh so Three.js can animate real swinging doors,
and writes exact wall/door segments into campus_meta.json so players cannot clip through walls.

Run with Blender 5.3:
    D:\Blender5.3\blender.exe --background --python app/tools/export_campus_phase1.py
"""

from __future__ import annotations

import base64
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import mathutils
import numpy as np

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE))
sys.path.insert(0, str(WORKSPACE / "模型制作"))

from blender_campus import build_architecture as arch
from blender_campus import build_site as site_mod
from blender_campus import config as campus_cfg
from blender_campus import room_registry
from blender_campus.parse_floorplans import parse_all_floorplans

CLIENT_ASSETS_DIR = WORKSPACE / "app" / "client" / "public" / "assets"
SHARED_DIR = WORKSPACE / "app" / "shared"


def blender_to_three(x: float, y: float, z: float) -> list[float]:
    return [round(x, 3), round(z, 3), round(-y, 3)]


def cell_center_three(col: float, row: float, z_blender: float) -> list[float]:
    bx, by = campus_cfg.cell_to_world_xy(col + 0.5, row + 0.5)
    return blender_to_three(bx, by, z_blender)


# =============================================================================
# 1. Exact Multi-Floor (1F / 2F / 3F) Wall Segments, Doors & Stairs Extraction
# =============================================================================
def extract_all_floors_walls_doors_stairs(layout: dict) -> tuple[list[dict], list[dict], list[dict], dict]:
    """Compute exact 1F/2F/3F wall collision segments, openable doors, and inter-floor stairs."""
    states = arch._build_floor_state_grids(layout)

    walls_three: list[dict] = []
    doors_meta: list[dict] = []
    stairs_meta: list[dict] = []
    carve_boxes_by_floor: dict[int, list[tuple[float, float, float, float, float, float]]] = {1: [], 2: [], 3: [], 4: []}
    door_counter = 0

    for fnum in (1, 2, 3):
        st = states[fnum]
        zf = campus_cfg.floor_z(fnum)

        stair_cut_mask = np.zeros((campus_cfg.GRID_H, campus_cfg.GRID_W), dtype=bool)
        if fnum > 1:
            for bst in states[fnum - 1]["int_stairs"]:
                c0, r0, c1, r1 = bst["bbox"]
                if c1 - c0 > r1 - r0:
                    stair_cut_mask[r0:r1, c0 + 1 : c1 - 1] = True
                elif c0 >= 108 and bst.get("direction") == "N":
                    stair_cut_mask[r0 + 1 : r1, c0:c1] = True
                else:
                    stair_cut_mask[r0 + 1 : r1 - 1, c0:c1] = True

        ext_step_mask = np.zeros((campus_cfg.GRID_H, campus_cfg.GRID_W), dtype=bool)
        if fnum == 1:
            for est in st["ext_stairs"]:
                c0, r0, c1, r1 = est["bbox"]
                ext_step_mask[
                    max(0, r0 - 1) : min(campus_cfg.GRID_H, r1 + 1),
                    max(0, c0 - 1) : min(campus_cfg.GRID_W, c1 + 1),
                ] = True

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

            # Independent Library Building separator wall along col=108
            if fnum in (1, 2) and c1 != c2 and min(c1, c2) == 107 and max(c1, c2) == 108 and 96 <= r1 < 114:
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
                if id1 in lib_rids and id2 in lib_rids:
                    return None
                a, b = (id1, id2) if id1 < id2 else (id2, id1)
                return ("ROOM_ROOM", a, b)
            if pair == {"ROOM", "STAIR"}:
                rid = id1 if k1 == "ROOM" else id2
                if rid in seminar_rids:
                    return ("ATRIUM_RAIL", 0, 0)
                if rid in lib_rids and (is_lib_cell(r1, c1) or is_lib_cell(r2, c2)):
                    if fnum == 1:
                        return None
                    sr = r1 if k1 == "STAIR" else r2
                    rr = r1 if k1 == "ROOM" else r2
                    if rr < sr:
                        return None
                    if sr == 100 and rr == 100:
                        return None
                    return ("ATRIUM_RAIL", 0, 0)
                return ("ROOM_STAIR", rid, 0)
            if pair == {"STAIR", "CORRIDOR"} and fnum in (2, 3):
                sr, sc = (r1, c1) if k1 == "STAIR" else (r2, c2)
                if stair_cut_mask[sr, sc]:
                    return ("ATRIUM_RAIL", 0, 0)
            return None

        h_edges, v_edges = [], []
        for r in range(campus_cfg.GRID_H + 1):
            for c in range(campus_cfg.GRID_W):
                r1 = min(max(r - 1, 0), campus_cfg.GRID_H - 1)
                r2 = min(max(r, 0), campus_cfg.GRID_H - 1)
                res = classify_pair(
                    arch._cell_tag(st, r - 1, c),
                    arch._cell_tag(st, r, c),
                    r1,
                    c,
                    r2,
                    c,
                )
                if res:
                    h_edges.append((r, c, res[0], res[1], res[2]))

        for c in range(campus_cfg.GRID_W + 1):
            for r in range(campus_cfg.GRID_H):
                c1 = min(max(c - 1, 0), campus_cfg.GRID_W - 1)
                c2 = min(max(c, 0), campus_cfg.GRID_W - 1)
                res = classify_pair(
                    arch._cell_tag(st, r, c - 1),
                    arch._cell_tag(st, r, c),
                    r,
                    c1,
                    r,
                    c2,
                )
                if res:
                    v_edges.append((c, r, res[0], res[1], res[2]))

        h_runs = arch._merge_runs(h_edges)
        v_runs = arch._merge_runs(v_edges)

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

        def add_wall_seg_blender(axis: str, coord: float, s0: float, s1: float, thick: float):
            if s1 - s0 < 0.05:
                return
            if axis == "X":
                walls_three.append(
                    {
                        "floor": fnum,
                        "x0": round(s0, 3),
                        "z0": round(-coord, 3),
                        "x1": round(s1, 3),
                        "z1": round(-coord, 3),
                        "thick": round(thick, 3),
                    }
                )
            else:
                walls_three.append(
                    {
                        "floor": fnum,
                        "x0": round(coord, 3),
                        "z0": round(-s1, 3),
                        "x1": round(coord, 3),
                        "z1": round(-s0, 3),
                        "thick": round(thick, 3),
                    }
                )

        def process_run(orient: str, idx: int, run: dict):
            nonlocal door_counter
            kind = run["kind"]
            if orient == "H":
                axis = "X"
                coord = (campus_cfg.GRID_H - run["fixed"]) * campus_cfg.CELL_M
                u0, u1 = run["s0"] * campus_cfg.CELL_M, run["s1"] * campus_cfg.CELL_M
            else:
                axis = "Y"
                coord = run["fixed"] * campus_cfg.CELL_M
                u0 = (campus_cfg.GRID_H - run["s1"]) * campus_cfg.CELL_M
                u1 = (campus_cfg.GRID_H - run["s0"]) * campus_cfg.CELL_M

            thick = (
                campus_cfg.EXT_WALL_THICK
                if kind.startswith("EXT") or kind in ("GYM1_DOOR", "GYM1_SOLID", "SKYBRIDGE_SIDE", "LIB_SEP_WALL", "LIB_ENTRANCE")
                else campus_cfg.INT_WALL_THICK
            )
            door_ops: list[dict] = []
            room_id = 0
            room_name = ""
            openable = False

            if kind == "SEMINAR_LOW_WALL":
                span = u1 - u0
                gap = min(3.4, span * 0.40) if span >= 5.0 else min(2.2, span * 0.45)
                mid = 0.5 * (u0 + u1)
                add_wall_seg_blender(axis, coord, u0, mid - gap * 0.5, thick)
                add_wall_seg_blender(axis, coord, mid + gap * 0.5, u1, thick)
                return

            if kind == "EXT_ENTRANCE":
                ops = arch._exterior_window_openings(u0, u1, zf, is_corridor=True, is_entrance_zone=True)
                door_ops = [o for o in ops if o["kind"].startswith("door")]
                room_name = "教学楼入口大门"
                openable = True
            elif kind == "LIB_ENTRANCE":
                mid = 0.5 * (u0 + u1)
                dw = min(1.80, (u1 - u0) - 0.30)
                door_ops = [{"u0": mid - dw * 0.5, "u1": mid + dw * 0.5, "z0": zf, "z1": zf + 2.30, "kind": "door_double"}]
                room_name = "图书馆入口大门"
                openable = True
            elif kind == "GYM1_DOOR":
                if fnum == 1 and u1 - u0 >= 2.2:
                    mid = 0.5 * (u0 + u1)
                    door_ops = [{"u0": mid - 1.0, "u1": mid + 1.0, "z0": zf, "z1": zf + 2.30, "kind": "door_double"}]
                    room_name = "第一体育馆西通道门"
                    openable = True
            elif kind == "ROOM_CORR":
                rid = run["id_a"]
                rm = st["room_map"][rid]
                room_id = int(rid)
                room_name = rm["name"]
                openable = True  # All rooms on 1F/2F/3F are open!
                best = best_corr_span_by_room.get(rid)
                place_door = best is not None and best[0] == orient and best[1] == idx
                if place_door:
                    ops = arch._corridor_partition_openings(u0, u1, zf, rm["category"], place_door=True)
                    door_ops = [o for o in ops if o["kind"].startswith("door")]
            elif kind == "ROOM_ROOM":
                pair = (run["id_a"], run["id_b"])
                if pair in fallback_room_pairs and pair not in used_fallback_pairs and (u1 - u0) >= 1.5:
                    used_fallback_pairs.add(pair)
                    mid = 0.5 * (u0 + u1)
                    rm_a = st["room_map"][pair[0]]
                    rm_b = st["room_map"][pair[1]]
                    room_id = int(pair[0])
                    room_name = f"{rm_a['name']}/{rm_b['name']}"
                    openable = True
                    door_ops = [{"u0": mid - 0.50, "u1": mid + 0.50, "z0": zf, "z1": zf + campus_cfg.DOOR_HEIGHT, "kind": "door_single"}]

            door_ops.sort(key=lambda o: o["u0"])
            cursor = u0
            for op in door_ops:
                ou0 = max(u0, op["u0"])
                ou1 = min(u1, op["u1"])
                add_wall_seg_blender(axis, coord, cursor, ou0, thick)
                cursor = ou1

                door_counter += 1
                fw = 0.07
                in_u0, in_u1 = ou0 + fw, ou1 - fw
                in_z1 = op["z1"] - fw
                width = max(0.4, in_u1 - in_u0)
                height = max(1.8, in_z1 - op["z0"])

                if axis == "X":
                    p0 = [round(in_u0, 3), round(zf, 3), round(-coord, 3)]
                    p1 = [round(in_u1, 3), round(zf, 3), round(-coord, 3)]
                    center = [round(0.5 * (in_u0 + in_u1), 3), round(zf, 3), round(-coord, 3)]
                    if openable:
                        carve_boxes_by_floor[fnum].append((in_u0 - 0.005, in_u1 + 0.005, coord - 0.09, coord + 0.09, zf - 0.02, in_z1 + 0.005))
                else:
                    p0 = [round(coord, 3), round(zf, 3), round(-in_u1, 3)]
                    p1 = [round(coord, 3), round(zf, 3), round(-in_u0, 3)]
                    center = [round(coord, 3), round(zf, 3), round(-0.5 * (in_u0 + in_u1), 3)]
                    if openable:
                        carve_boxes_by_floor[fnum].append((coord - 0.09, coord + 0.09, in_u0 - 0.005, in_u1 + 0.005, zf - 0.02, in_z1 + 0.005))

                doors_meta.append(
                    {
                        "id": f"door_{fnum}f_{door_counter}",
                        "floor": fnum,
                        "axis": "X" if axis == "X" else "Z",
                        "p0": p0,
                        "p1": p1,
                        "center": center,
                        "width": round(width, 3),
                        "height": round(height, 3),
                        "kind": op["kind"],
                        "isDouble": op["kind"] in ("door_double", "door_glass"),
                        "isGlass": op["kind"] == "door_glass",
                        "roomId": room_id,
                        "roomName": room_name,
                        "openable": openable,
                    }
                )

            add_wall_seg_blender(axis, coord, cursor, u1, thick)

        for idx, run in enumerate(h_runs):
            process_run("H", idx, run)
        for idx, run in enumerate(v_runs):
            process_run("V", idx, run)

        # Extract interior stair flights (1F->2F and 2F->3F)
        if fnum in (1, 2):
            for s_idx, ist in enumerate(st["int_stairs"], 1):
                x0, y0, x1, y1 = campus_cfg.bbox_to_world(*ist["bbox"])
                dx, dy = x1 - x0, y1 - y0
                direction = ist["direction"]
                landing = min(1.2, (dy if direction in ("N", "S") else dx) * 0.16)
                stairs_meta.append(
                    {
                        "id": f"stair_{fnum}f_{s_idx}",
                        "name": ist.get("name", f"{fnum}F楼梯{s_idx}"),
                        "fromFloor": fnum,
                        "toFloor": fnum + 1,
                        "minX": round(x0, 3),
                        "maxX": round(x1, 3),
                        "minZ": round(-y1, 3),
                        "maxZ": round(-y0, 3),
                        "y0": round(zf, 3),
                        "y1": round(zf + campus_cfg.FLOOR_HEIGHT, 3),
                        "direction": direction,
                        "landing": round(landing, 3),
                    }
                )

    # ---- Open First Gymnasium (第一体育馆, shifted East by GYM1_SHIFT_X + 3.0m covered corridor!) ----
    gym1_spec = layout["site"]["standalone_specs"]["gym_1"]
    raw_gx0, gy0, raw_gx1, gy1 = campus_cfg.bbox_to_world(*gym1_spec["bbox"])
    g1_shift = campus_cfg.GYM1_SHIFT_X
    gx0, gx1 = raw_gx0 + g1_shift, raw_gx1 + g1_shift
    gcx = 0.5 * (gx0 + gx1)
    gz0 = campus_cfg.GROUND_PLINTH_H
    gwt = 0.36
    # Find gym_1 west corridor door Y center (matches build_buildings._find_gym1_west_door_y)
    g1_c0, g1_r0, _, g1_r1 = gym1_spec["bbox"]
    f1_grid = layout["floors"][1]["grid"]
    g1_corr_rows = [r for r in range(g1_r0, g1_r1) if int(f1_grid[r, g1_c0 - 1]) == campus_cfg.CID_CORRIDOR]
    if g1_corr_rows:
        g1_wdy = 0.5 * ((campus_cfg.GRID_H - (max(g1_corr_rows) + 1)) * campus_cfg.CELL_M + (campus_cfg.GRID_H - min(g1_corr_rows)) * campus_cfg.CELL_M)
    else:
        g1_wdy = 64.5

    def _add_floor_wall_blender(fnum_w: int, axis: str, coord: float, s0: float, s1: float, thick: float):
        if s1 - s0 < 0.05:
            return
        if axis == "X":
            walls_three.append({"floor": fnum_w, "x0": round(s0, 3), "z0": round(-coord, 3), "x1": round(s1, 3), "z1": round(-coord, 3), "thick": round(thick, 3)})
        else:
            walls_three.append({"floor": fnum_w, "x0": round(coord, 3), "z0": round(-s1, 3), "x1": round(coord, 3), "z1": round(-s0, 3), "thick": round(thick, 3)})

    def _add_1f_wall_blender(axis: str, coord: float, s0: float, s1: float, thick: float):
        _add_floor_wall_blender(1, axis, coord, s0, s1, thick)

    # Shifted Gym 1 North, East, West (open portal at g1_wdy ± 1.15 connecting to covered corridor!), South (double door at gcx ± 1.5)
    _add_1f_wall_blender("X", gy1 - gwt * 0.5, gx0, gx1, gwt)
    _add_1f_wall_blender("Y", gx1 - gwt * 0.5, gy0, gy1, gwt)
    _add_1f_wall_blender("Y", gx0 + gwt * 0.5, gy0, g1_wdy - 1.15, gwt)
    _add_1f_wall_blender("Y", gx0 + gwt * 0.5, g1_wdy + 1.15, gy1, gwt)
    _add_1f_wall_blender("X", gy0 + gwt * 0.5, gx0, gcx - 1.5, gwt)
    _add_1f_wall_blender("X", gy0 + gwt * 0.5, gcx + 1.5, gx1, gwt)

    # Covered Connecting Corridor North & South walls linking Teaching Building (raw_gx0=138.0) -> Gym 1 (gx0=141.0)
    _add_1f_wall_blender("X", g1_wdy - 1.51, raw_gx0, gx0 + gwt * 0.5, 0.18)
    _add_1f_wall_blender("X", g1_wdy + 1.51, raw_gx0, gx0 + gwt * 0.5, 0.18)

    # Add openable South courtyard double door for Gym 1 + carve its static leaf in Standalone_第一体育馆
    door_counter += 1
    s_in_u0, s_in_u1 = (gcx - 1.5) + 0.07, (gcx + 1.5) - 0.07
    s_coord = gy0 + gwt * 0.5
    carve_boxes_by_floor[1].append((s_in_u0 - 0.01, s_in_u1 + 0.01, gy0 - 0.02, gy0 + gwt + 0.06, gz0 - 0.02, gz0 + 2.50))
    doors_meta.append(
        {
            "id": f"door_1f_gym1_south_{door_counter}",
            "floor": 1,
            "axis": "X",
            "p0": [round(s_in_u0, 3), round(gz0, 3), round(-s_coord, 3)],
            "p1": [round(s_in_u1, 3), round(gz0, 3), round(-s_coord, 3)],
            "center": [round(gcx, 3), round(gz0, 3), round(-s_coord, 3)],
            "width": round(s_in_u1 - s_in_u0, 3),
            "height": 2.48,
            "kind": "door_double",
            "isDouble": True,
            "isGlass": False,
            "roomId": 0,
            "roomName": "第一体育馆正门",
            "openable": True,
        }
    )

    # ---- Open Playground (操场) perimeter fence collision walls (leaving 2 wide West entrances open!) ----
    pg_x0, pg_y0, pg_x1, pg_y1 = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["playground"]["bbox"])
    pg_cy = 0.5 * (pg_y0 + pg_y1)
    west_open_1 = (pg_cy - 28.0, pg_cy - 22.0)
    west_open_2 = (pg_cy + 22.0, pg_cy + 28.0)
    _add_1f_wall_blender("Y", pg_x1 - 0.26, pg_y0, pg_y1, 0.20)
    _add_1f_wall_blender("X", pg_y0 + 0.26, pg_x0, pg_x1, 0.20)
    _add_1f_wall_blender("X", pg_y1 - 0.26, pg_x0, pg_x1, 0.20)
    _add_1f_wall_blender("Y", pg_x0 + 0.26, pg_y0, west_open_1[0], 0.20)
    _add_1f_wall_blender("Y", pg_x0 + 0.26, west_open_1[1], west_open_2[0], 0.20)
    _add_1f_wall_blender("Y", pg_x0 + 0.26, west_open_2[1], pg_y1, 0.20)

    # ---- Open Playground NW Sports Equipment Shed (操场左上角器材仓库) hollow walls & South double door ----
    sh_x0, sh_x1 = pg_x0 + 1.5, pg_x0 + 7.5
    sh_y0, sh_y1 = pg_y1 - 8.2, pg_y1 - 2.0
    sh_cx = 0.5 * (sh_x0 + sh_x1)
    sh_wt = 0.22
    sh_z0 = 0.20
    _add_1f_wall_blender("X", sh_y1 - sh_wt * 0.5, sh_x0, sh_x1, sh_wt)
    _add_1f_wall_blender("Y", sh_x0 + sh_wt * 0.5, sh_y0, sh_y1, sh_wt)
    _add_1f_wall_blender("Y", sh_x1 - sh_wt * 0.5, sh_y0, sh_y1, sh_wt)
    _add_1f_wall_blender("X", sh_y0 + sh_wt * 0.5, sh_x0, sh_cx - 1.10, sh_wt)
    _add_1f_wall_blender("X", sh_y0 + sh_wt * 0.5, sh_cx + 1.10, sh_x1, sh_wt)

    door_counter += 1
    sh_in0, sh_in1 = (sh_cx - 1.10) + 0.07, (sh_cx + 1.10) - 0.07
    sh_d_coord = sh_y0 + sh_wt * 0.5
    carve_boxes_by_floor[1].append((sh_in0 - 0.01, sh_in1 + 0.01, sh_y0 - 0.04, sh_y0 + sh_wt + 0.06, sh_z0 - 0.02, sh_z0 + 2.12))
    doors_meta.append(
        {
            "id": f"door_1f_shed_south_{door_counter}",
            "floor": 1,
            "axis": "X",
            "p0": [round(sh_in0, 3), round(sh_z0, 3), round(-sh_d_coord, 3)],
            "p1": [round(sh_in1, 3), round(sh_z0, 3), round(-sh_d_coord, 3)],
            "center": [round(sh_cx, 3), round(sh_z0, 3), round(-sh_d_coord, 3)],
            "width": round(sh_in1 - sh_in0, 3),
            "height": 2.08,
            "kind": "door_double",
            "isDouble": True,
            "isGlass": False,
            "roomId": 0,
            "roomName": "操场器材仓库",
            "openable": True,
        }
    )

    # ---- Open School History Museum (校史馆, 1F-2F) perimeter walls, South double door & stairs ----
    mus_spec = layout["site"]["standalone_specs"]["museum"]
    mx0, my0, mx1, my1 = campus_cfg.bbox_to_world(*mus_spec["bbox"])
    mcx = 0.5 * (mx0 + mx1)
    mz0 = campus_cfg.GROUND_PLINTH_H + 0.20  # 0.50
    mz2 = mz0 + 3.60                          # 4.10
    mwt = 0.34
    mst_x0, mst_x1 = mx1 - mwt - 2.10, mx1 - mwt
    mst_y0, mst_y1 = my0 + 5.0, my1 - 3.0

    # 1F perimeter walls (split around South double door mcx ± 1.3)
    _add_floor_wall_blender(1, "X", my1 - mwt * 0.5, mx0, mx1, mwt)
    _add_floor_wall_blender(1, "Y", mx0 + mwt * 0.5, my0, my1, mwt)
    _add_floor_wall_blender(1, "Y", mx1 - mwt * 0.5, my0, my1, mwt)
    _add_floor_wall_blender(1, "X", my0 + mwt * 0.5, mx0, mcx - 1.30, mwt)
    _add_floor_wall_blender(1, "X", my0 + mwt * 0.5, mcx + 1.30, mx1, mwt)
    # 2F perimeter walls + stairwell guard railings
    _add_floor_wall_blender(2, "X", my0 + mwt * 0.5, mx0, mx1, mwt)
    _add_floor_wall_blender(2, "X", my1 - mwt * 0.5, mx0, mx1, mwt)
    _add_floor_wall_blender(2, "Y", mx0 + mwt * 0.5, my0, my1, mwt)
    _add_floor_wall_blender(2, "Y", mx1 - mwt * 0.5, my0, my1, mwt)
    _add_floor_wall_blender(2, "Y", mst_x0, mst_y0, mst_y1, 0.14)
    _add_floor_wall_blender(2, "X", mst_y0, mst_x0, mst_x1, 0.14)

    door_counter += 1
    m_in0, m_in1 = (mcx - 1.30) + 0.07, (mcx + 1.30) - 0.07
    m_d_coord = my0 + mwt * 0.5
    carve_boxes_by_floor[1].append((m_in0 - 0.01, m_in1 + 0.01, my0 - 0.04, my0 + mwt + 0.06, mz0 - 0.02, mz0 + 2.55))
    doors_meta.append(
        {
            "id": f"door_1f_museum_south_{door_counter}",
            "floor": 1,
            "axis": "X",
            "p0": [round(m_in0, 3), round(mz0, 3), round(-m_d_coord, 3)],
            "p1": [round(m_in1, 3), round(mz0, 3), round(-m_d_coord, 3)],
            "center": [round(mcx, 3), round(mz0, 3), round(-m_d_coord, 3)],
            "width": round(m_in1 - m_in0, 3),
            "height": 2.52,
            "kind": "door_double",
            "isDouble": True,
            "isGlass": False,
            "roomId": 0,
            "roomName": "校史馆正门",
            "openable": True,
        }
    )

    msx0, msy0, msx1, msy1 = campus_cfg.bbox_to_world(*mus_spec["stair_bbox"])
    stairs_meta.append(
        {
            "id": "stair_museum_ext",
            "name": "校史馆入口石阶",
            "fromFloor": 1,
            "toFloor": 1,
            "minX": round(msx0, 3),
            "maxX": round(msx1, 3),
            "minZ": round(-msy1, 3),
            "maxZ": round(-msy0, 3),
            "y0": 0.0,
            "y1": round(mz0, 3),
            "direction": "N",
            "landing": 0.45,
        }
    )
    stairs_meta.append(
        {
            "id": "stair_museum_1f_2f",
            "name": "校史馆楼梯",
            "fromFloor": 1,
            "toFloor": 2,
            "minX": round(mst_x0, 3),
            "maxX": round(mst_x1, 3),
            "minZ": round(-mst_y1, 3),
            "maxZ": round(-mst_y0, 3),
            "y0": round(mz0, 3),
            "y1": round(mz2, 3),
            "direction": "N",
            "landing": round((mst_y1 - mst_y0) * 0.16, 3),
        }
    )

    # ---- Open Observatory (天文台, 1F-4F climbable dome) perimeter walls, South double door & stairs ----
    obs_spec = layout["site"]["standalone_specs"]["observatory"]
    ox0, oy0, ox1, oy1 = campus_cfg.bbox_to_world(*obs_spec["bbox"])
    ocx, ocy = 0.5 * (ox0 + ox1), 0.5 * (oy0 + oy1)
    oz0 = campus_cfg.GROUND_PLINTH_H  # 0.30
    oz2 = oz0 + 3.60                  # 3.90
    oz3 = oz0 + 7.20                  # 7.50
    oz4 = oz0 + obs_spec["eave_h"]    # 11.10
    owt = 0.34
    os1_x0, os1_x1 = ox1 - owt - 1.90, ox1 - owt
    os1_y0, os1_y1 = oy0 + 2.6, oy1 - 1.8
    os2_x0, os2_x1 = ox0 + owt, ox0 + owt + 1.90
    os2_y0, os2_y1 = oy0 + 2.6, oy1 - 1.8
    os3_x0, os3_x1 = ox1 - owt - 1.90, ox1 - owt
    os3_y0, os3_y1 = oy0 + 2.6, oy1 - 1.8

    # 1F perimeter walls (split around South double door ocx ± 1.1)
    _add_floor_wall_blender(1, "X", oy1 - owt * 0.5, ox0, ox1, owt)
    _add_floor_wall_blender(1, "Y", ox0 + owt * 0.5, oy0, oy1, owt)
    _add_floor_wall_blender(1, "Y", ox1 - owt * 0.5, oy0, oy1, owt)
    _add_floor_wall_blender(1, "X", oy0 + owt * 0.5, ox0, ocx - 1.10, owt)
    _add_floor_wall_blender(1, "X", oy0 + owt * 0.5, ocx + 1.10, ox1, owt)
    # 2F perimeter walls + East stairwell guard
    _add_floor_wall_blender(2, "X", oy0 + owt * 0.5, ox0, ox1, owt)
    _add_floor_wall_blender(2, "X", oy1 - owt * 0.5, ox0, ox1, owt)
    _add_floor_wall_blender(2, "Y", ox0 + owt * 0.5, oy0, oy1, owt)
    _add_floor_wall_blender(2, "Y", ox1 - owt * 0.5, oy0, oy1, owt)
    _add_floor_wall_blender(2, "Y", os1_x0, os1_y0, os1_y1, 0.14)
    _add_floor_wall_blender(2, "X", os1_y0, os1_x0, os1_x1, 0.14)
    # 3F perimeter walls + West stairwell guard
    _add_floor_wall_blender(3, "X", oy0 + owt * 0.5, ox0, ox1, owt)
    _add_floor_wall_blender(3, "X", oy1 - owt * 0.5, ox0, ox1, owt)
    _add_floor_wall_blender(3, "Y", ox0 + owt * 0.5, oy0, oy1, owt)
    _add_floor_wall_blender(3, "Y", ox1 - owt * 0.5, oy0, oy1, owt)
    _add_floor_wall_blender(3, "Y", os2_x1, os2_y0, os2_y1, 0.14)
    _add_floor_wall_blender(3, "X", os2_y0, os2_x0, os2_x1, 0.14)
    # 4F rooftop perimeter balustrades + East stairwell guard + hollow dome drum curved wall segments (South door open!)
    _add_floor_wall_blender(4, "X", oy0 + 0.10, ox0, ox1, 0.20)
    _add_floor_wall_blender(4, "X", oy1 - 0.10, ox0, ox1, 0.20)
    _add_floor_wall_blender(4, "Y", ox0 + 0.10, oy0, oy1, 0.20)
    _add_floor_wall_blender(4, "Y", ox1 - 0.10, oy0, oy1, 0.20)
    _add_floor_wall_blender(4, "Y", os3_x0, os3_y0, os3_y1, 0.14)
    _add_floor_wall_blender(4, "X", os3_y0, os3_x0, os3_x1, 0.14)
    dcx_o, dcy_o, dr_o = ocx - 0.75, ocy, 3.42
    n_seg_o = 28
    for si in range(n_seg_o):
        a0 = 2.0 * math.pi * si / n_seg_o
        a1 = 2.0 * math.pi * (si + 1) / n_seg_o
        amid = 0.5 * (a0 + a1)
        ang_south = abs(((amid - 1.5 * math.pi + math.pi) % (2.0 * math.pi)) - math.pi)
        if ang_south < 0.36:
            continue
        wx0 = dcx_o + dr_o * math.cos(a0)
        wy0 = dcy_o + dr_o * math.sin(a0)
        wx1 = dcx_o + dr_o * math.cos(a1)
        wy1 = dcy_o + dr_o * math.sin(a1)
        walls_three.append({
            "floor": 4,
            "x0": round(wx0, 3),
            "z0": round(-wy0, 3),
            "x1": round(wx1, 3),
            "z1": round(-wy1, 3),
            "thick": 0.26,
        })

    door_counter += 1
    o_in0, o_in1 = (ocx - 1.10) + 0.07, (ocx + 1.10) - 0.07
    o_d_coord = oy0 + owt * 0.5
    carve_boxes_by_floor[1].append((o_in0 - 0.01, o_in1 + 0.01, oy0 - 0.04, oy0 + owt + 0.06, oz0 - 0.02, oz0 + 2.40))
    doors_meta.append(
        {
            "id": f"door_1f_obs_south_{door_counter}",
            "floor": 1,
            "axis": "X",
            "p0": [round(o_in0, 3), round(oz0, 3), round(-o_d_coord, 3)],
            "p1": [round(o_in1, 3), round(oz0, 3), round(-o_d_coord, 3)],
            "center": [round(ocx, 3), round(oz0, 3), round(-o_d_coord, 3)],
            "width": round(o_in1 - o_in0, 3),
            "height": 2.38,
            "kind": "door_double",
            "isDouble": True,
            "isGlass": False,
            "roomId": 0,
            "roomName": "天文台正门",
            "openable": True,
        }
    )

    osx0, osy0, osx1, osy1 = campus_cfg.bbox_to_world(*obs_spec["stair_bbox"])
    stairs_meta.append(
        {
            "id": "stair_obs_ext",
            "name": "天文台入口石阶",
            "fromFloor": 1,
            "toFloor": 1,
            "minX": round(osx0, 3),
            "maxX": round(osx1, 3),
            "minZ": round(-osy1, 3),
            "maxZ": round(-osy0, 3),
            "y0": 0.0,
            "y1": round(oz0, 3),
            "direction": "N",
            "landing": 0.35,
        }
    )
    stairs_meta.append(
        {
            "id": "stair_obs_1f_2f",
            "name": "天文台1F-2F楼梯",
            "fromFloor": 1,
            "toFloor": 2,
            "minX": round(os1_x0, 3),
            "maxX": round(os1_x1, 3),
            "minZ": round(-os1_y1, 3),
            "maxZ": round(-os1_y0, 3),
            "y0": round(oz0, 3),
            "y1": round(oz2, 3),
            "direction": "N",
            "landing": round((os1_y1 - os1_y0) * 0.16, 3),
        }
    )
    stairs_meta.append(
        {
            "id": "stair_obs_2f_3f",
            "name": "天文台2F-3F楼梯",
            "fromFloor": 2,
            "toFloor": 3,
            "minX": round(os2_x0, 3),
            "maxX": round(os2_x1, 3),
            "minZ": round(-os2_y1, 3),
            "maxZ": round(-os2_y0, 3),
            "y0": round(oz2, 3),
            "y1": round(oz3, 3),
            "direction": "N",
            "landing": round((os2_y1 - os2_y0) * 0.16, 3),
        }
    )
    stairs_meta.append(
        {
            "id": "stair_obs_3f_4f",
            "name": "天文台3F-4F穹顶楼梯",
            "fromFloor": 3,
            "toFloor": 4,
            "minX": round(os3_x0, 3),
            "maxX": round(os3_x1, 3),
            "minZ": round(-os3_y1, 3),
            "maxZ": round(-os3_y0, 3),
            "y0": round(oz3, 3),
            "y1": round(oz4, 3),
            "direction": "N",
            "landing": round((os3_y1 - os3_y0) * 0.16, 3),
        }
    )

    return walls_three, doors_meta, stairs_meta, {"carve_boxes_by_floor": carve_boxes_by_floor, "states": states}


# =============================================================================
# 2. glTF-Native Packed Procedural PBR Textures (Fixes Gray Washed-out Shading!)
# =============================================================================
def _srgb_to_linear(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _linear_to_srgb_u8(arr: np.ndarray) -> np.ndarray:
    c = np.clip(arr, 0.0, 1.0)
    srgb = np.where(c <= 0.0031308, c * 12.92, 1.055 * (c ** (1.0 / 2.4)) - 0.055)
    return srgb


def _pack_rgba_image(name: str, rgb_linear: np.ndarray) -> bpy.types.Image:
    """Create a packed Blender Image from HxWx3 linear float array (auto sRGB encoded)."""
    h, w, _ = rgb_linear.shape
    srgb = _linear_to_srgb_u8(rgb_linear)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = srgb
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def _tile_noise(h: int, w: int, seed: int, freq: int = 8) -> np.ndarray:
    rng = np.random.default_rng(seed)
    small = rng.random((freq, freq), dtype=np.float32)
    # Bilinear upsample with wraparound
    yy = np.linspace(0, freq, h, endpoint=False)
    xx = np.linspace(0, freq, w, endpoint=False)
    y0 = np.floor(yy).astype(int) % freq
    x0 = np.floor(xx).astype(int) % freq
    y1 = (y0 + 1) % freq
    x1 = (x0 + 1) % freq
    fy = (yy - np.floor(yy))[:, None]
    fx = (xx - np.floor(xx))[None, :]
    v00 = small[y0[:, None], x0[None, :]]
    v10 = small[y0[:, None], x1[None, :]]
    v01 = small[y1[:, None], x0[None, :]]
    v11 = small[y1[:, None], x1[None, :]]
    top = v00 * (1 - fx) + v10 * fx
    bot = v01 * (1 - fx) + v11 * fx
    return top * (1 - fy) + bot * fy


def _make_brick_tex(
    name: str,
    col1: tuple[float, float, float],
    col2: tuple[float, float, float],
    mortar: tuple[float, float, float],
    rows: int = 12,
    cols: int = 6,
    mortar_px: int = 2,
    seed: int = 1,
    size: int = 256,
) -> bpy.types.Image:
    rng = np.random.default_rng(seed)
    c1 = np.array(col1, dtype=np.float32)
    c2 = np.array(col2, dtype=np.float32)
    cm = np.array(mortar, dtype=np.float32)

    img = np.zeros((size, size, 3), dtype=np.float32)
    row_h = size / rows
    col_w = size / cols

    n_fine = _tile_noise(size, size, seed + 17, 32)
    n_macro = _tile_noise(size, size, seed + 31, 6)

    for y in range(size):
        r_idx = int(y / row_h)
        y_in_row = y - r_idx * row_h
        is_h_mortar = y_in_row < mortar_px
        offset = 0.5 * col_w if (r_idx % 2 == 1) else 0.0
        for x in range(size):
            sx = (x + offset) % size
            c_idx = int(sx / col_w)
            x_in_col = sx - c_idx * col_w
            if is_h_mortar or x_in_col < mortar_px:
                img[y, x] = cm
            else:
                # Per-brick color variation
                h_val = ((r_idx * 73 + c_idx * 139 + seed * 17) % 100) / 100.0
                img[y, x] = c1 * (1.0 - h_val) + c2 * h_val

    # Add realistic grain & macro weathering
    img *= (0.86 + 0.24 * n_fine[:, :, None]) * (0.88 + 0.22 * n_macro[:, :, None])
    return _pack_rgba_image(name, img)


def _make_wood_tex(
    name: str,
    col_light: tuple[float, float, float],
    col_dark: tuple[float, float, float],
    planks: int = 8,
    vertical: bool = False,
    seed: int = 2,
    size: int = 256,
) -> bpy.types.Image:
    c1 = np.array(col_light, dtype=np.float32)
    c2 = np.array(col_dark, dtype=np.float32)

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx if vertical else yy
    v = yy if vertical else xx

    # Wood grain waves + fine fiber streaks
    n1 = _tile_noise(size, size, seed, 8)
    n2 = _tile_noise(size, size, seed + 7, 24)
    grain = 0.5 + 0.5 * np.sin((u / size * 26.0 + n1 * 2.2) * math.pi)
    grain = 0.65 * grain + 0.35 * n2

    img = c2[None, None, :] * (1.0 - grain[:, :, None]) + c1[None, None, :] * grain[:, :, None]

    # Plank seams + subtle per-plank tone shift
    if planks > 0:
        plank_px = size / planks
        p_idx = np.floor(u / plank_px).astype(int)
        u_in = u - p_idx * plank_px
        tone = 0.90 + 0.20 * (((p_idx * 37 + seed * 11) % 10) / 10.0)
        img *= tone[:, :, None]
        seam = u_in < 1.5
        img[seam] *= 0.45

    return _pack_rgba_image(name, img)


def _make_plaster_tex(
    name: str,
    col1: tuple[float, float, float],
    col2: tuple[float, float, float],
    seed: int = 3,
    size: int = 256,
) -> bpy.types.Image:
    c1 = np.array(col1, dtype=np.float32)
    c2 = np.array(col2, dtype=np.float32)
    n_macro = _tile_noise(size, size, seed, 6)
    n_micro = _tile_noise(size, size, seed + 5, 32)
    fac = np.clip(0.55 * n_macro + 0.45 * n_micro, 0.0, 1.0)
    img = c1[None, None, :] * (1.0 - fac[:, :, None]) + c2[None, None, :] * fac[:, :, None]
    return _pack_rgba_image(name, img)


def _make_kawara_tex(name: str, size: int = 256) -> bpy.types.Image:
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    wave_x = 0.5 + 0.5 * np.sin(xx / size * 16.0 * 2 * math.pi)
    row_y = (yy / (size / 14.0)) % 1.0
    ridge = np.where(row_y < 0.14, 0.62, 1.0)
    n = _tile_noise(size, size, 91, 16)
    base = np.array([0.085, 0.098, 0.118], dtype=np.float32)
    hi = np.array([0.16, 0.18, 0.21], dtype=np.float32)
    fac = np.clip(wave_x * 0.7 + n * 0.3, 0.0, 1.0)
    img = (base[None, None, :] * (1 - fac[:, :, None]) + hi[None, None, :] * fac[:, :, None]) * ridge[:, :, None]
    return _pack_rgba_image(name, img)


def _apply_gltf_pbr(
    mat: bpy.types.Material,
    base_color: tuple[float, float, float, float],
    roughness: float = 0.65,
    metallic: float = 0.0,
    image: bpy.types.Image | None = None,
    uv_scale: tuple[float, float] = (1.0, 1.0),
    alpha: float = 1.0,
    emission: tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
):
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Alpha"].default_value = alpha

    if alpha < 0.99:
        mat.blend_method = "BLEND"

    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        tex.extension = "REPEAT"
        if uv_scale != (1.0, 1.0):
            tc = nt.nodes.new("ShaderNodeTexCoord")
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
            nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
            nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])


def convert_all_materials_to_gltf_native() -> int:
    """Replace procedural node trees in school_campus.blend with rich glTF-native textures & PBR."""
    tex_brick_red = _make_brick_tex(
        "Tex_BrickRed", (0.38, 0.13, 0.085), (0.24, 0.08, 0.05), (0.56, 0.52, 0.45), rows=14, cols=6, mortar_px=2, seed=11
    )
    tex_stone_trim = _make_brick_tex(
        "Tex_StoneTrim", (0.62, 0.59, 0.52), (0.52, 0.49, 0.43), (0.34, 0.32, 0.28), rows=6, cols=4, mortar_px=2, seed=12
    )
    tex_plinth = _make_brick_tex(
        "Tex_Plinth", (0.36, 0.35, 0.33), (0.27, 0.26, 0.25), (0.18, 0.18, 0.17), rows=6, cols=4, mortar_px=3, seed=13
    )
    tex_paver = _make_brick_tex(
        "Tex_CourtyardPaver", (0.38, 0.36, 0.32), (0.28, 0.27, 0.24), (0.14, 0.17, 0.12), rows=6, cols=5, mortar_px=3, seed=14
    )
    tex_wc_tile = _make_brick_tex(
        "Tex_WCTile", (0.76, 0.78, 0.75), (0.68, 0.70, 0.68), (0.42, 0.43, 0.41), rows=10, cols=10, mortar_px=2, seed=15
    )
    tex_tatami = _make_brick_tex(
        "Tex_Tatami", (0.50, 0.52, 0.28), (0.44, 0.46, 0.24), (0.09, 0.13, 0.09), rows=4, cols=2, mortar_px=4, seed=16
    )

    tex_plaster_ext = _make_plaster_tex("Tex_PlasterExt", (0.82, 0.77, 0.68), (0.69, 0.63, 0.54), seed=21)
    tex_plaster_int = _make_plaster_tex("Tex_PlasterInt", (0.88, 0.84, 0.77), (0.79, 0.75, 0.67), seed=22)
    tex_ceiling = _make_plaster_tex("Tex_Ceiling", (0.91, 0.89, 0.83), (0.84, 0.81, 0.75), seed=23)

    tex_wood_class = _make_wood_tex("Tex_FloorClass", (0.42, 0.24, 0.11), (0.27, 0.14, 0.06), planks=10, vertical=False, seed=31)
    tex_wood_corr = _make_wood_tex("Tex_FloorCorr", (0.35, 0.19, 0.09), (0.22, 0.11, 0.05), planks=10, vertical=False, seed=32)
    tex_wood_gym = _make_wood_tex("Tex_FloorGym", (0.52, 0.33, 0.16), (0.37, 0.21, 0.09), planks=12, vertical=False, seed=33)
    tex_wood_wainscot = _make_wood_tex("Tex_Wainscot", (0.22, 0.12, 0.06), (0.12, 0.06, 0.03), planks=12, vertical=True, seed=34)
    tex_wood_door = _make_wood_tex("Tex_DoorWood", (0.32, 0.17, 0.08), (0.19, 0.095, 0.045), planks=4, vertical=True, seed=35)
    tex_wood_desk = _make_wood_tex("Tex_DeskWood", (0.42, 0.25, 0.12), (0.30, 0.17, 0.08), planks=0, vertical=False, seed=36)

    tex_kawara = _make_kawara_tex("Tex_Kawara")
    tex_copper = _make_plaster_tex("Tex_CopperDome", (0.16, 0.36, 0.30), (0.26, 0.48, 0.40), seed=41)
    tex_grass = _make_plaster_tex("Tex_Grass", (0.14, 0.24, 0.09), (0.21, 0.30, 0.11), seed=42)
    tex_turf_d = _make_plaster_tex("Tex_TurfDark", (0.10, 0.24, 0.08), (0.14, 0.29, 0.10), seed=43)
    tex_turf_l = _make_plaster_tex("Tex_TurfLight", (0.15, 0.31, 0.11), (0.20, 0.36, 0.13), seed=44)
    tex_track = _make_plaster_tex("Tex_TrackRed", (0.44, 0.18, 0.12), (0.35, 0.14, 0.09), seed=45)
    tex_asphalt = _make_plaster_tex("Tex_Asphalt", (0.13, 0.14, 0.16), (0.20, 0.21, 0.23), seed=46)
    tex_foliage = _make_plaster_tex("Tex_Foliage", (0.08, 0.19, 0.06), (0.14, 0.27, 0.09), seed=47)
    tex_autumn = _make_plaster_tex("Tex_Autumn", (0.48, 0.22, 0.07), (0.34, 0.14, 0.05), seed=48)
    tex_ocean = _make_plaster_tex("Tex_Ocean", (0.05, 0.16, 0.28), (0.09, 0.24, 0.38), seed=49)

    # Tiers 1-3 Expansion Procedural PBR Textures
    tex_sakura = _make_plaster_tex("Tex_SakuraBlossom", (0.98, 0.80, 0.86), (0.86, 0.56, 0.67), seed=51)
    tex_curtain = _make_plaster_tex("Tex_CurtainWhite", (0.93, 0.91, 0.86), (0.85, 0.82, 0.77), seed=52)
    tex_steel = _make_wood_tex("Tex_StainlessSteel", (0.78, 0.80, 0.82), (0.69, 0.71, 0.74), planks=0, vertical=False, seed=53)
    tex_brass = _make_plaster_tex("Tex_BrassGold", (0.82, 0.64, 0.27), (0.72, 0.54, 0.20), seed=54)
    tex_green_felt = _make_plaster_tex("Tex_GreenFelt", (0.11, 0.36, 0.20), (0.07, 0.26, 0.14), seed=55)
    tex_velvet_purple = _make_plaster_tex("Tex_VelvetPurple", (0.26, 0.12, 0.30), (0.16, 0.07, 0.20), seed=56)
    tex_leather_brown = _make_plaster_tex("Tex_LeatherBrown", (0.30, 0.14, 0.065), (0.20, 0.09, 0.04), seed=57)
    tex_cork = _make_plaster_tex("Tex_CorkBoard", (0.58, 0.42, 0.25), (0.45, 0.31, 0.17), seed=58)
    tex_pond = _make_plaster_tex("Tex_PondWater", (0.06, 0.20, 0.22), (0.09, 0.27, 0.29), seed=59)
    tex_plant_leaf = _make_plaster_tex("Tex_PlantLeaf", (0.19, 0.42, 0.13), (0.09, 0.25, 0.07), seed=60)
    tex_terracotta = _make_plaster_tex("Tex_TerracottaPot", (0.50, 0.23, 0.13), (0.36, 0.16, 0.09), seed=61)
    tex_court_blue = _make_plaster_tex("Tex_CourtBlue", (0.20, 0.33, 0.48), (0.14, 0.25, 0.37), seed=62)

    spec_map = {
        "ext_brick_warm": ((0.34, 0.12, 0.07, 1), 0.80, 0.0, tex_brick_red, (2.2, 2.2), 1.0, None, 0.0),
        "ext_wall_cream": ((0.80, 0.75, 0.66, 1), 0.82, 0.0, tex_plaster_ext, (1.5, 1.5), 1.0, None, 0.0),
        "ext_wall_accent": ((0.58, 0.55, 0.49, 1), 0.78, 0.0, tex_stone_trim, (1.6, 1.6), 1.0, None, 0.0),
        "concrete_plinth": ((0.32, 0.31, 0.29, 1), 0.84, 0.0, tex_plinth, (1.8, 1.8), 1.0, None, 0.0),
        "int_wall_white": ((0.86, 0.82, 0.75, 1), 0.80, 0.0, tex_plaster_int, (1.2, 1.2), 1.0, None, 0.0),
        "ceiling_white": ((0.90, 0.87, 0.81, 1), 0.86, 0.0, tex_ceiling, (1.0, 1.0), 1.0, None, 0.0),
        "floor_wood_classroom": ((0.38, 0.22, 0.10, 1), 0.38, 0.0, tex_wood_class, (2.0, 2.0), 1.0, None, 0.0),
        "floor_terrazzo": ((0.32, 0.17, 0.08, 1), 0.40, 0.0, tex_wood_corr, (2.0, 2.0), 1.0, None, 0.0),
        "floor_wood_gym": ((0.48, 0.30, 0.14, 1), 0.32, 0.0, tex_wood_gym, (2.0, 2.0), 1.0, None, 0.0),
        "floor_tile_wc": ((0.72, 0.74, 0.71, 1), 0.36, 0.0, tex_wc_tile, (2.2, 2.2), 1.0, None, 0.0),
        "floor_tatami": ((0.48, 0.50, 0.27, 1), 0.82, 0.0, tex_tatami, (1.5, 1.5), 1.0, None, 0.0),
        "wood_wainscot": ((0.20, 0.11, 0.055, 1), 0.42, 0.0, tex_wood_wainscot, (2.0, 2.0), 1.0, None, 0.0),
        "frame_dark_alu": ((0.18, 0.10, 0.05, 1), 0.44, 0.0, tex_wood_wainscot, (1.0, 1.0), 1.0, None, 0.0),
        "wood_beam": ((0.18, 0.10, 0.05, 1), 0.48, 0.0, tex_wood_wainscot, (1.0, 1.0), 1.0, None, 0.0),
        "door_wood": ((0.30, 0.16, 0.075, 1), 0.42, 0.0, tex_wood_door, (1.0, 1.0), 1.0, None, 0.0),
        "stair_tread": ((0.28, 0.16, 0.08, 1), 0.46, 0.0, tex_wood_corr, (1.5, 1.5), 1.0, None, 0.0),
        "roof_tile_terracotta": ((0.12, 0.14, 0.17, 1), 0.62, 0.12, tex_kawara, (3.0, 3.0), 1.0, None, 0.0),
        "roof_metal_bluegray": ((0.15, 0.18, 0.22, 1), 0.52, 0.25, tex_kawara, (2.5, 2.5), 1.0, None, 0.0),
        "roof_membrane": ((0.20, 0.21, 0.24, 1), 0.85, 0.0, tex_asphalt, (1.5, 1.5), 1.0, None, 0.0),
        "observatory_dome": ((0.22, 0.44, 0.37, 1), 0.42, 0.35, tex_copper, (1.5, 1.5), 1.0, None, 0.0),
        "metal_steel_light": ((0.18, 0.16, 0.13, 1), 0.38, 0.78, None, (1.0, 1.0), 1.0, None, 0.0),
        "glass_window": ((0.64, 0.80, 0.88, 1), 0.08, 0.05, None, (1.0, 1.0), 0.30, None, 0.0),
        "lamp_milk_glass": ((0.96, 0.94, 0.88, 1), 0.25, 0.0, None, (1.0, 1.0), 1.0, (1.0, 0.90, 0.68, 1), 0.0),
        "site_grass": ((0.16, 0.26, 0.10, 1), 0.90, 0.0, tex_grass, (12.0, 12.0), 1.0, None, 0.0),
        "pitch_turf_dark": ((0.12, 0.27, 0.09, 1), 0.88, 0.0, tex_turf_d, (6.0, 6.0), 1.0, None, 0.0),
        "pitch_turf_light": ((0.17, 0.33, 0.12, 1), 0.88, 0.0, tex_turf_l, (6.0, 6.0), 1.0, None, 0.0),
        "track_red": ((0.42, 0.17, 0.11, 1), 0.85, 0.0, tex_track, (6.0, 6.0), 1.0, None, 0.0),
        "road_asphalt": ((0.15, 0.16, 0.18, 1), 0.86, 0.0, tex_asphalt, (8.0, 8.0), 1.0, None, 0.0),
        "parking_asphalt": ((0.19, 0.20, 0.22, 1), 0.86, 0.0, tex_asphalt, (6.0, 6.0), 1.0, None, 0.0),
        "road_curb": ((0.52, 0.51, 0.48, 1), 0.82, 0.0, tex_plaster_ext, (2.0, 2.0), 1.0, None, 0.0),
        "marking_white": ((0.90, 0.89, 0.85, 1), 0.72, 0.0, None, (1.0, 1.0), 1.0, None, 0.0),
        "courtyard_paver": ((0.35, 0.33, 0.29, 1), 0.78, 0.0, tex_paver, (4.0, 4.0), 1.0, None, 0.0),
        "tree_bark": ((0.18, 0.12, 0.08, 1), 0.90, 0.0, tex_wood_wainscot, (1.5, 1.5), 1.0, None, 0.0),
        "tree_foliage": ((0.10, 0.22, 0.08, 1), 0.88, 0.0, tex_foliage, (2.0, 2.0), 1.0, None, 0.0),
        "tree_foliage_autumn": ((0.44, 0.20, 0.07, 1), 0.86, 0.0, tex_autumn, (2.0, 2.0), 1.0, None, 0.0),
        "ocean_pacific": ((0.06, 0.20, 0.34, 1), 0.22, 0.10, tex_ocean, (16.0, 16.0), 1.0, None, 0.0),
        "mountain_forest": ((0.08, 0.17, 0.09, 1), 0.92, 0.0, tex_foliage, (10.0, 10.0), 1.0, None, 0.0),
        "furn_desk_top": ((0.40, 0.24, 0.11, 1), 0.40, 0.0, tex_wood_desk, (1.0, 1.0), 1.0, None, 0.0),
        "furn_dark_wood": ((0.22, 0.12, 0.055, 1), 0.42, 0.0, tex_wood_wainscot, (1.0, 1.0), 1.0, None, 0.0),
        "furn_metal_leg": ((0.24, 0.14, 0.07, 1), 0.48, 0.10, None, (1.0, 1.0), 1.0, None, 0.0),
        "furn_blackboard": ((0.06, 0.16, 0.11, 1), 0.62, 0.0, None, (1.0, 1.0), 1.0, None, 0.0),
        "furn_fabric_blue": ((0.20, 0.12, 0.14, 1), 0.84, 0.0, None, (1.0, 1.0), 1.0, None, 0.0),
        "furn_white_ceramic": ((0.90, 0.89, 0.85, 1), 0.20, 0.0, None, (1.0, 1.0), 1.0, None, 0.0),
        "furn_book_accent": ((0.38, 0.15, 0.10, 1), 0.72, 0.0, None, (1.0, 1.0), 1.0, None, 0.0),
        "furn_screen_dark": ((0.07, 0.07, 0.09, 1), 0.25, 0.08, None, (1.0, 1.0), 1.0, None, 0.0),
        "mirror_silver": ((0.84, 0.89, 0.92, 1), 0.04, 0.92, None, (1.0, 1.0), 1.0, None, 0.0),
    }

    converted = 0
    for mat in bpy.data.materials:
        key = mat.name[4:] if mat.name.startswith("Mat_") else mat.name
        if key in spec_map:
            col, rough, metal, img, uvs, alpha, em, em_str = spec_map[key]
            _apply_gltf_pbr(mat, col, rough, metal, img, uvs, alpha, em, em_str)
            converted += 1
    return converted


def carve_openable_door_leaves(
    carve_boxes_by_floor: dict[int, list[tuple[float, float, float, float, float, float]]],
) -> int:
    """Remove static door leaf faces inside openable 1F-4F & standalone doorways so Three.js animated doors sit cleanly."""
    removed_faces = 0
    standalone_door_targets = {
        "Standalone_第一体育馆",
        "Standalone_食堂",
        "Standalone_校史馆",
        "Standalone_天文台",
    }
    for fnum in (1, 2, 3, 4):
        carve_boxes = carve_boxes_by_floor.get(fnum, [])
        if not carve_boxes:
            continue
        tag = f"{fnum}F"
        for obj in bpy.data.objects:
            if obj.type != "MESH":
                continue
            is_target = (tag in obj.name) or (
                fnum == 1
                and obj.name
                in (
                    "Standalone_第一体育馆",
                    "Standalone_校史馆",
                    "Standalone_天文台",
                    "Site_Playground_SportsField",
                )
            )
            if not is_target:
                continue
            mesh = obj.data
            carvable_slots = {
                idx
                for idx, m in enumerate(mesh.materials)
                if m
                and any(
                    k in m.name.lower()
                    for k in ("door_wood", "door_glass", "glass_window", "metal_steel_light", "frame_dark_alu")
                )
            }
            if not carvable_slots:
                continue
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bm.faces.ensure_lookup_table()
            to_del = []
            mw = obj.matrix_world
            for face in bm.faces:
                if face.material_index not in carvable_slots:
                    continue
                c = mw @ face.calc_center_median()
                for x0, x1, y0, y1, z0, z1 in carve_boxes:
                    if x0 <= c.x <= x1 and y0 <= c.y <= y1 and z0 <= c.z <= z1:
                        to_del.append(face)
                        break
            if to_del:
                bmesh.ops.delete(bm, geom=to_del, context="FACES")
                bm.to_mesh(mesh)
                mesh.update()
                removed_faces += len(to_del)
            bm.free()
    return removed_faces


def extract_all_floors_furniture_chairs_and_lamps(
    layout: dict,
) -> tuple[list[dict], list[dict], list[dict], list[dict], list[float] | None, list[dict]]:
    """Extract 1F/2F/3F furniture collision AABBs, seats/beds, WC stall doors, ceiling lamps, broadcast desk & WC mirrors."""
    colliders: list[dict] = []
    chairs: list[dict] = []
    lamps: list[dict] = []
    extra_doors: list[dict] = []
    wc_mirrors: list[dict] = []
    broadcast_console_pos: list[float] | None = None
    chair_idx = 0
    stall_door_idx = 0

    SKIP_COLLIDER_PREFIXES = ("Decor_", "WallProp_", "Curtain_", "Sign_", "Lamp_", "TieredHall_")
    NON_BLOCKING_MESHES = {
        "Asset_DeskBooks",
        "Asset_CurtainPanel",
        "Asset_WallClock",
        "Asset_WallAC",
        "Asset_NoticeBoard",
        "Asset_WallMirror",
    }

    cant_box = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["canteen"]["bbox"])
    mus_box = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["museum"]["bbox"])
    obs_box = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["observatory"]["bbox"])

    def local_box_to_three_aabb(obj: bpy.types.Object, lx0: float, ly0: float, lx1: float, ly1: float) -> dict:
        mw = obj.matrix_world
        pts = [
            mw @ mathutils.Vector((lx0, ly0, 0.0)),
            mw @ mathutils.Vector((lx1, ly0, 0.0)),
            mw @ mathutils.Vector((lx0, ly1, 0.0)),
            mw @ mathutils.Vector((lx1, ly1, 0.0)),
        ]
        xs = [p.x for p in pts]
        zs = [-p.y for p in pts]
        return {
            "minX": round(min(xs), 3),
            "maxX": round(max(xs), 3),
            "minZ": round(min(zs), 3),
            "maxZ": round(max(zs), 3),
        }

    def local_pt_to_three(obj: bpy.types.Object, lx: float, ly: float, z_floor: float) -> list[float]:
        p = obj.matrix_world @ mathutils.Vector((lx, ly, 0.0))
        return [round(p.x, 3), round(z_floor, 3), round(-p.y, 3)]

    def seat_rot_three(obj: bpy.types.Object, local_facing_rad: float = 0.0) -> float:
        return round(math.pi * 0.5 + float(obj.rotation_euler.z) + local_facing_rad, 3)

    for fnum in (1, 2, 3):
        fd = layout["floors"][fnum]
        rid_grid = fd["room_id_grid"]
        grid = fd["grid"]
        room_name_by_id = {int(rm["id"]): rm["name"] for rm in fd["rooms"]}
        zf = campus_cfg.floor_z(fnum)
        z_ceil = zf + campus_cfg.FLOOR_HEIGHT - campus_cfg.SLAB_THICKNESS

        f_col = bpy.data.collections.get(f"Furniture_{fnum}F")
        if f_col is not None:
            for obj in f_col.objects:
                if obj.type != "MESH":
                    continue
                loc = obj.location
                mesh_name = obj.data.name if obj.data else ""

                if "_Lamp_" in obj.name or "_RoomLamp_" in obj.name or "_CorrLamp_" in obj.name:
                    lkind = "corridor" if "_CorrLamp_" in obj.name else "room"
                    lamps.append(
                        {
                            "floor": fnum,
                            "pos": [round(float(loc.x), 2), round(float(loc.z) - 0.76, 2), round(-float(loc.y), 2)],
                            "kind": lkind,
                            "watt": 105 if lkind == "corridor" else 148,
                        }
                    )
                    continue

                # Zero-Air-Wall Filter: skip pure wall/ceiling/floor decor & tiered hall geometry
                if obj.name.startswith(SKIP_COLLIDER_PREFIXES) or mesh_name in NON_BLOCKING_MESHES:
                    continue

                col = int(loc.x / campus_cfg.CELL_M)
                row = int(campus_cfg.GRID_H - loc.y / campus_cfg.CELL_M)
                if not (0 <= col < campus_cfg.GRID_W and 0 <= row < campus_cfg.GRID_H):
                    continue

                rid = int(rid_grid[row, col])
                rname = room_name_by_id.get(rid, f"{fnum}F走廊")
                mesh_name = obj.data.name if obj.data else ""

                if "TeacherPodium" in mesh_name:
                    # Only the lectern blocks walking; chalkboard is flush on wall with 0.98m walkable gap behind lectern!
                    box_p = local_box_to_three_aabb(obj, -1.66, -0.62, -1.02, 0.62)
                    colliders.append({**box_p, "floor": fnum, "name": f"{rname}讲桌"})

                elif "OfficeDesk6" in mesh_name:
                    box_d = local_box_to_three_aabb(obj, -1.50, -0.70, 1.50, 0.70)
                    colliders.append({**box_d, "floor": fnum, "name": f"{rname}六人办公桌"})
                    for cx_l in (-1.00, 0.0, 1.00):
                        for cy_l, stand_y, face_ang in ((-0.98, -1.52, math.pi * 0.5), (0.98, 1.52, -math.pi * 0.5)):
                            chair_idx += 1
                            cid_str = f"chair_{fnum}f_{chair_idx}"
                            box_c = local_box_to_three_aabb(obj, cx_l - 0.22, cy_l - 0.22, cx_l + 0.22, cy_l + 0.22)
                            colliders.append({**box_c, "floor": fnum, "name": f"{rname}座椅", "chairId": cid_str})
                            chairs.append(
                                {
                                    "id": cid_str,
                                    "floor": fnum,
                                    "roomName": rname,
                                    "label": f"坐在「{rname}」座椅上",
                                    "pos": local_pt_to_three(obj, cx_l, cy_l, zf),
                                    "standPos": local_pt_to_three(obj, cx_l, stand_y, zf),
                                    "rotY": seat_rot_three(obj, face_ang),
                                    "seatAction": "Act_Sit",
                                }
                            )

                elif "MeetingTable12" in mesh_name:
                    box_t = local_box_to_three_aabb(obj, -2.80, -0.80, 2.80, 0.80)
                    colliders.append({**box_t, "floor": fnum, "name": f"{rname}会议桌"})
                    seat_defs = []
                    for cx_l in (-2.20, -1.10, 0.0, 1.10, 2.20):
                        seat_defs.append((cx_l, -1.08, cx_l, -1.62, math.pi * 0.5))
                        seat_defs.append((cx_l, 1.08, cx_l, 1.62, -math.pi * 0.5))
                    seat_defs.append((-3.08, 0.0, -3.62, 0.0, 0.0))
                    seat_defs.append((3.08, 0.0, 3.62, 0.0, math.pi))
                    for sx_l, sy_l, stx_l, sty_l, face_ang in seat_defs:
                        chair_idx += 1
                        cid_str = f"chair_{fnum}f_{chair_idx}"
                        box_c = local_box_to_three_aabb(obj, sx_l - 0.22, sy_l - 0.22, sx_l + 0.22, sy_l + 0.22)
                        colliders.append({**box_c, "floor": fnum, "name": f"{rname}会议椅", "chairId": cid_str})
                        chairs.append(
                            {
                                "id": cid_str,
                                "floor": fnum,
                                "roomName": rname,
                                "label": f"坐在「{rname}」会议椅上",
                                "pos": local_pt_to_three(obj, sx_l, sy_l, zf),
                                "standPos": local_pt_to_three(obj, stx_l, sty_l, zf),
                                "rotY": seat_rot_three(obj, face_ang),
                                "seatAction": "Act_Sit",
                            }
                        )

                elif "BroadcastDesk" in mesh_name or "OfficeDesk" in mesh_name:
                    box_od = local_box_to_three_aabb(obj, -0.40, -0.76, 0.40, 0.76)
                    colliders.append({**box_od, "floor": fnum, "name": f"{rname}办公桌"})
                    chair_idx += 1
                    cid_str = f"chair_{fnum}f_{chair_idx}"
                    box_oc = local_box_to_three_aabb(obj, -0.88, -0.24, -0.44, 0.24)
                    colliders.append({**box_oc, "floor": fnum, "name": f"{rname}座椅", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"坐在「{rname}」座椅上",
                            "pos": local_pt_to_three(obj, -0.66, 0.0, zf),
                            "standPos": local_pt_to_three(obj, -0.66, 0.65, zf),
                            "rotY": seat_rot_three(obj, 0.0),
                            "seatAction": "Act_Sit",
                        }
                    )
                    if "BroadcastDesk" in mesh_name:
                        broadcast_console_pos = local_pt_to_three(obj, 0.14, 0.0, zf)

                elif "SingleSofa" in mesh_name:
                    chair_idx += 1
                    cid_str = f"chair_{fnum}f_{chair_idx}"
                    box_s = local_box_to_three_aabb(obj, -0.42, -0.44, 0.40, 0.44)
                    colliders.append({**box_s, "floor": fnum, "name": f"{rname}单人沙发", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"坐在「{rname}」单人沙发上",
                            "pos": local_pt_to_three(obj, 0.02, 0.0, zf),
                            "standPos": local_pt_to_three(obj, 0.88, 0.0, zf),
                            "rotY": seat_rot_three(obj, 0.0),
                            "seatAction": "Act_Sit",
                        }
                    )

                elif "SingleBedCurtain" in mesh_name:
                    chair_idx += 1
                    cid_str = f"bed_{fnum}f_{chair_idx}"
                    box_b = local_box_to_three_aabb(obj, -1.04, -0.54, 1.04, 0.54)
                    colliders.append({**box_b, "floor": fnum, "name": f"{rname}单人床", "chairId": cid_str})
                    # Act_Lie places feet at root origin and extends body ~1.48m along -forward;
                    # placing root at local x=-0.80 (foot of bed) with rotY facing -X puts head squarely on pillow (+0.68)!
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"躺在「{rname}」单人床上",
                            "pos": local_pt_to_three(obj, -0.80, 0.0, zf + 0.42),
                            "standPos": local_pt_to_three(obj, 0.0, -1.02, zf),
                            "rotY": seat_rot_three(obj, math.pi),
                            "seatAction": "Act_Lie",
                        }
                    )

                elif "WCStallOpen" in mesh_name:
                    # 1 openable stall per WC: side dividers + toilet collider + 1 animated stall door (NO toilet sit interaction)
                    colliders.append({**local_box_to_three_aabb(obj, -0.60, -0.58, 0.60, -0.51), "floor": fnum, "name": f"{rname}隔间板"})
                    colliders.append({**local_box_to_three_aabb(obj, -0.60, 0.51, 0.60, 0.58), "floor": fnum, "name": f"{rname}隔间板"})
                    colliders.append({**local_box_to_three_aabb(obj, 0.06, -0.22, 0.54, 0.22), "floor": fnum, "name": f"{rname}马桶"})
                    stall_door_idx += 1
                    pa = local_pt_to_three(obj, -0.57, -0.40, zf)
                    pb = local_pt_to_three(obj, -0.57, 0.40, zf)
                    if pa[2] <= pb[2]:
                        p0_d, p1_d = pa, pb
                    else:
                        p0_d, p1_d = pb, pa
                    extra_doors.append(
                        {
                            "id": f"door_wc_{fnum}f_{stall_door_idx}",
                            "floor": fnum,
                            "axis": "Z",
                            "p0": p0_d,
                            "p1": p1_d,
                            "center": [round(0.5 * (p0_d[0] + p1_d[0]), 3), round(zf, 3), round(0.5 * (p0_d[2] + p1_d[2]), 3)],
                            "width": round(abs(p1_d[2] - p0_d[2]), 3),
                            "height": 1.80,
                            "kind": "door_stall",
                            "isDouble": False,
                            "isGlass": False,
                            "roomId": rid,
                            "roomName": f"{rname}隔间",
                            "openable": True,
                        }
                    )

                elif "WCStallClosed" in mesh_name:
                    colliders.append({**local_box_to_three_aabb(obj, -0.60, -0.58, 0.60, 0.58), "floor": fnum, "name": f"{rname}隔间"})

                elif "WCSink" in mesh_name:
                    colliders.append({**local_box_to_three_aabb(obj, -0.28, -1.22, 0.28, 1.22), "floor": fnum, "name": f"{rname}洗手池"})
                    wc_mirrors.append(
                        {
                            "floor": fnum,
                            "roomName": rname,
                            "pos": local_pt_to_three(obj, -0.20, 0.0, zf + 1.50),
                            "rotY": seat_rot_three(obj, 0.0),
                            "width": 2.16,
                            "height": 0.74,
                        }
                    )

                elif "TatamiTeaTable" in mesh_name:
                    colliders.append({**local_box_to_three_aabb(obj, -0.75, -0.50, 0.75, 0.50), "floor": fnum, "name": f"{rname}茶桌"})
                    # Tea table sitting spot (front South cushion facing North toward table)
                    chair_idx += 1
                    chairs.append(
                        {
                            "id": f"chair_{fnum}f_tatami_tea_{chair_idx}",
                            "floor": fnum,
                            "roomName": rname,
                            "label": "在 2F 和室茶桌前坐下",
                            "pos": local_pt_to_three(obj, 0.0, -0.84, zf),
                            "standPos": local_pt_to_three(obj, 0.0, -1.45, zf),
                            "rotY": seat_rot_three(obj, math.pi * 0.5),
                            "seatAction": "Act_Sit",
                        }
                    )
                    # 3 open tatami lie-down spots cleanly clear of tea table & door
                    for idx_lie, (lx_l, ly_l, stx_l, sty_l, label_tag) in enumerate(
                        [
                            (-3.4, -0.2, -2.5, -1.1, "西侧榻榻米"),
                            (3.4, -0.2, 2.5, -1.1, "东侧榻榻米"),
                            (-3.4, 2.2, -2.5, 1.3, "西北榻榻米"),
                        ],
                        1,
                    ):
                        chair_idx += 1
                        chairs.append(
                            {
                                "id": f"tatami_lie_{fnum}f_{idx_lie}_{chair_idx}",
                                "floor": fnum,
                                "roomName": rname,
                                "label": f"在「和室·{label_tag}」躺下休息",
                                "pos": local_pt_to_three(obj, lx_l, ly_l, zf),
                                "standPos": local_pt_to_three(obj, stx_l, sty_l, zf),
                                "rotY": seat_rot_three(obj, -math.pi * 0.5),
                                "seatAction": "Act_Lie",
                            }
                        )

                else:
                    xs = [p.x for p in corners]
                    zs = [-p.y for p in corners]
                    colliders.append(
                        {
                            "floor": fnum,
                            "minX": round(min(xs), 3),
                            "maxX": round(max(xs), 3),
                            "minZ": round(min(zs), 3),
                            "maxZ": round(max(zs), 3),
                            "name": f"{rname}家具",
                        }
                    )

        # Fallback corridor lamp sampling ONLY if no corridor 3D lamp models were placed from annotated maps
        if grid is not None:
            has_corr_models = any(l["floor"] == fnum and l["kind"] == "corridor" for l in lamps)
            if not has_corr_models:
                corr_mask = (grid == campus_cfg.CID_CORRIDOR) | (grid == campus_cfg.CID_SKYBRIDGE)
                for r in range(2, campus_cfg.GRID_H - 2, 5):
                    for c in range(2, campus_cfg.GRID_W - 2, 6):
                        if corr_mask[r, c]:
                            bx, by = campus_cfg.cell_to_world_xy(c + 0.5, r + 0.5)
                            lamps.append(
                                {
                                    "floor": fnum,
                                    "pos": [round(bx, 2), round(z_ceil - 0.76, 2), round(-by, 2)],
                                    "kind": "corridor",
                                    "watt": 105,
                                }
                            )

    # ---- Extract 1F Outdoor Sittable Benches & Instanced Facility Colliders from Site_Outdoor_Props ----
    seen_outdoor_types: set[str] = set()
    outdoor_prop_col = bpy.data.collections.get("Site_Outdoor_Props")
    if outdoor_prop_col is not None:
        for obj in outdoor_prop_col.objects:
            if obj.type != "MESH":
                continue
            mesh_name = obj.data.name if obj.data else ""
            if "OutdoorBench" in mesh_name:
                seen_outdoor_types.add("bench")
                z_base = float(obj.location.z)
                rot_ob = local_dir_to_three_rot_y(obj, 0.0, -1.0)
                for sx_seat, bx0_h, bx1_h in ((-0.42, -0.80, 0.0), (0.42, 0.0, 0.80)):
                    chair_idx += 1
                    cid_str = f"chair_1f_outdoor_{chair_idx}"
                    box_ob = local_box_to_three_aabb(obj, bx0_h, -0.26, bx1_h, 0.24)
                    colliders.append({**box_ob, "floor": 1, "name": "校园室外长椅", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": 1,
                            "roomName": "校园室外",
                            "label": "坐在「校园长椅」上",
                            "pos": local_pt_to_three(obj, sx_seat, -0.04, z_base),
                            "standPos": local_pt_to_three(obj, sx_seat, -0.78, z_base),
                            "rotY": rot_ob,
                        }
                    )
            elif "BasketballHoop" in mesh_name:
                # Base stanchion only (never block walkable court under elevated backboard/rim!)
                seen_outdoor_types.add("hoop")
                box_hp = local_box_to_three_aabb(obj, -0.55, -0.45, 0.22, 0.45)
                colliders.append({**box_hp, "floor": 1, "name": "室外篮球架"})
            elif "PingPongTable" in mesh_name:
                seen_outdoor_types.add("pingpong")
                box_pp = local_box_to_three_aabb(obj, -0.77, -1.37, 0.77, 1.37)
                colliders.append({**box_pp, "floor": 1, "name": "室外乒乓球台"})
            elif "GardenBed" in mesh_name:
                seen_outdoor_types.add("garden_bed")
                box_gb = local_box_to_three_aabb(obj, -1.60, -0.80, 1.60, 0.80)
                colliders.append({**box_gb, "floor": 1, "name": "园艺部花坛"})
            elif "VendingMachine" in mesh_name:
                seen_outdoor_types.add("vending")
                box_vm = local_box_to_three_aabb(obj, -0.58, -0.36, 0.58, 0.36)
                colliders.append({**box_vm, "floor": 1, "name": "室外自动贩卖机"})
            elif "Motorcycle" in mesh_name:
                seen_outdoor_types.add("motorcycle")
                mw = obj.matrix_world
                corners = [mw @ mathutils.Vector(c) for c in obj.bound_box]
                xs = [p.x for p in corners]
                zs = [-p.y for p in corners]
                colliders.append(
                    {
                        "floor": 1,
                        "minX": round(min(xs), 3),
                        "maxX": round(max(xs), 3),
                        "minZ": round(min(zs), 3),
                        "maxZ": round(max(zs), 3),
                        "name": "校门口摩托车",
                    }
                )
            elif "TrashBin" in mesh_name:
                box_tb = local_box_to_three_aabb(obj, -0.40, -0.22, 0.40, 0.22)
                colliders.append({**box_tb, "floor": 1, "name": "分类垃圾桶"})

    # ---- Add 1F Static Outdoor Landmark Colliders from build_site.OUTDOOR_LANDMARK_BOXES ----
    def _add_1f_box_collider(bx0: float, by0: float, bx1: float, by1: float, label: str):
        colliders.append(
            {
                "floor": 1,
                "minX": round(bx0, 3),
                "maxX": round(bx1, 3),
                "minZ": round(-by1, 3),
                "maxZ": round(-by0, 3),
                "name": label,
            }
        )

    lm_boxes = site_mod.OUTDOOR_LANDMARK_BOXES
    # 1) SE Main Gate Guardhouse (building footprint x=[214.0, 218.2], y=[8.2, 11.2]; East bay holds motorcycles)
    if "se_guardhouse" in lm_boxes:
        gh_x0, gh_y0, _, gh_y1 = lm_boxes["se_guardhouse"]
        _add_1f_box_collider(gh_x0 + 0.12, gh_y0 + 0.62, gh_x0 + 4.48, gh_y1 - 0.22, "门卫室")
    # 2) Hero Chitosei Sakura octagonal stone tree surround at (126.0, 94.5)
    if "chitosei_sakura_plaza" in lm_boxes:
        sk_x0, sk_y0, sk_x1, sk_y1 = lm_boxes["chitosei_sakura_plaza"]
        _add_1f_box_collider(sk_x0 + 0.25, sk_y0 + 0.25, sk_x1 - 0.25, sk_y1 - 0.25, "千岁樱树坛")
    # 3) NW Artificial Pond (3-part surround leaving South wooden viewing pier x=[25.2, 29.8], y=[82.6, 86.2] walkable!)
    if "nw_pond" in lm_boxes:
        pd_x0, pd_y0, pd_x1, pd_y1 = lm_boxes["nw_pond"]
        _add_1f_box_collider(pd_x0 + 0.30, 86.20, pd_x1 - 0.50, pd_y1 - 0.40, "人工湖")
        _add_1f_box_collider(pd_x0 + 0.60, 84.20, 25.20, 86.20, "人工湖西岸")
        _add_1f_box_collider(29.80, 84.20, pd_x1 - 0.80, 86.20, "人工湖东岸")
        _add_1f_box_collider(32.40, 81.60, 34.00, 82.80, "湖畔石凳")
    # 4) NW Run-Down Swing A-frame leg strips (leaves center swing bay open!)
    if "nw_swing" in lm_boxes:
        sw_x0, sw_y0, sw_x1, sw_y1 = lm_boxes["nw_swing"]
        sw_cx, sw_cy = 0.5 * (sw_x0 + sw_x1), 0.5 * (sw_y0 + sw_y1)
        _add_1f_box_collider(sw_cx - 1.20, sw_cy - 1.82, sw_cx + 1.20, sw_cy - 1.48, "破旧秋千架")
        _add_1f_box_collider(sw_cx - 1.20, sw_cy + 1.48, sw_cx + 1.20, sw_cy + 1.82, "破旧秋千架")
    # 5) Flagpole granite plinth
    if "flagpole" in lm_boxes:
        fp_x0, fp_y0, fp_x1, fp_y1 = lm_boxes["flagpole"]
        _add_1f_box_collider(fp_x0 + 0.20, fp_y0 + 0.15, fp_x1 - 0.20, fp_y1 - 0.15, "升旗台")
    # 6) Gardening Club water tap (+ fallback beds if Site_Outdoor_Props absent)
    if "garden_beds" in lm_boxes:
        _add_1f_box_collider(115.26, 56.48, 115.94, 57.12, "园艺部水栓柱")
        if "garden_bed" not in seen_outdoor_types:
            for gbx, gby in ((118.8, 54.3), (123.0, 54.3), (118.8, 56.6), (123.0, 56.6)):
                _add_1f_box_collider(gbx - 1.60, gby - 0.80, gbx + 1.60, gby + 0.80, "园艺部花坛")
    # 7) East Tennis Court center net
    if "east_tennis_court" in lm_boxes:
        tc_x0, tc_y0, tc_x1, tc_y1 = lm_boxes["east_tennis_court"]
        tc_cx, tc_cy = 0.5 * (tc_x0 + tc_x1), 0.5 * (tc_y0 + tc_y1)
        _add_1f_box_collider(tc_cx - 0.10, tc_cy - 6.05, tc_cx + 0.10, tc_cy + 6.05, "室外网球网")
    # 8) Fallbacks if Site_Outdoor_Props instances were not found in blend
    if "east_bball_court" in lm_boxes and "hoop" not in seen_outdoor_types:
        _add_1f_box_collider(270.05, 55.55, 270.82, 56.45, "室外篮球架")
        _add_1f_box_collider(299.18, 55.55, 299.95, 56.45, "室外篮球架")
    if "east_pingpong_pad" in lm_boxes and "pingpong" not in seen_outdoor_types:
        for py in (32.0, 39.0, 46.0):
            _add_1f_box_collider(264.73, py - 1.37, 266.27, py + 1.37, "室外乒乓球台")
    if "vending" not in seen_outdoor_types:
        _add_1f_box_collider(114.19, 89.42, 114.91, 90.58, "室外自动贩卖机")
        _add_1f_box_collider(191.09, 46.42, 191.81, 47.58, "室外自动贩卖机")
    if "motorcycle" not in seen_outdoor_types:
        _add_1f_box_collider(218.95, 8.40, 219.85, 10.40, "校门口摩托车")
        _add_1f_box_collider(220.55, 8.40, 221.45, 10.40, "校门口摩托车")

    # ---- Add First Gymnasium (第一体育馆, shifted East by GYM1_SHIFT_X) high-bay lamps, corridor lamp, colliders & benches ----
    gym1_spec = layout["site"]["standalone_specs"]["gym_1"]
    raw_gx0, gy0, raw_gx1, gy1 = campus_cfg.bbox_to_world(*gym1_spec["bbox"])
    gx0, gx1 = raw_gx0 + campus_cfg.GYM1_SHIFT_X, raw_gx1 + campus_cfg.GYM1_SHIFT_X
    gcx, gcy = 0.5 * (gx0 + gx1), 0.5 * (gy0 + gy1)
    gz0 = campus_cfg.GROUND_PLINTH_H
    geh = gym1_spec["eave_h"]
    g1_c0, g1_r0, _, g1_r1 = gym1_spec["bbox"]
    f1_grid = layout["floors"][1]["grid"]
    g1_corr_rows = [r for r in range(g1_r0, g1_r1) if int(f1_grid[r, g1_c0 - 1]) == campus_cfg.CID_CORRIDOR]
    g1_wdy = (
        0.5 * ((campus_cfg.GRID_H - (max(g1_corr_rows) + 1)) * campus_cfg.CELL_M + (campus_cfg.GRID_H - min(g1_corr_rows)) * campus_cfg.CELL_M)
        if g1_corr_rows
        else 64.5
    )

    # Covered connecting corridor ceiling lamp
    lamps.append({"floor": 1, "pos": [round(0.5 * (raw_gx0 + gx0), 2), round(gz0 + 2.60, 2), round(-g1_wdy, 2)], "kind": "corridor"})
    for lx in (gcx - 11.0, gcx, gcx + 11.0):
        for ly in (gy0 + 8.0, gy0 + 17.0, gy0 + 26.0, gy0 + 35.0):
            lamps.append(
                {
                    "floor": 1,
                    "pos": [round(lx, 2), round(gz0 + geh - 1.25, 2), round(-ly, 2)],
                    "kind": "gym",
                    "watt": 1350,
                }
            )

    # Gym 1 basketball hoop support posts, ball cage, stage side curtains & podium colliders
    court_cy = gcy - 3.0
    court_cl = min(26.0, (gy1 - gy0 - 0.72) - 10.0)
    for post_y in (court_cy - court_cl * 0.5 + 0.1, court_cy + court_cl * 0.5 - 0.1):
        colliders.append({"floor": 1, "minX": round(gcx - 0.25, 3), "maxX": round(gcx + 0.25, 3), "minZ": round(-(post_y + 0.25), 3), "maxZ": round(-(post_y - 0.25), 3), "name": "第一体育馆篮球架"})
    colliders.append({"floor": 1, "minX": round(gx1 - 5.55, 3), "maxX": round(gx1 - 3.85, 3), "minZ": round(-(gy0 + 2.85), 3), "maxZ": round(-(gy0 + 1.75), 3), "name": "第一体育馆球车"})
    st_x0, st_x1 = gx0 + 5.0, gx1 - 5.0
    st_y0 = gy1 - 7.0
    colliders.append({"floor": 1, "minX": round(st_x0, 3), "maxX": round(st_x0 + 2.6, 3), "minZ": round(-(st_y0 + 0.50), 3), "maxZ": round(-st_y0, 3), "name": "舞台幕布"})
    colliders.append({"floor": 1, "minX": round(st_x1 - 2.6, 3), "maxX": round(st_x1, 3), "minZ": round(-(st_y0 + 0.50), 3), "maxZ": round(-st_y0, 3), "name": "舞台幕布"})
    colliders.append({"floor": 1, "minX": round(gcx - 4.25, 3), "maxX": round(gcx - 3.25, 3), "minZ": round(-(st_y0 + 2.15), 3), "maxZ": round(-(st_y0 + 1.35), 3), "name": "体育馆演讲台"})

    # Gym 1 sideline benches (colliders + sittable spots!)
    for by in (gy0 + 8.0, gy0 + 14.0, gy0 + 20.0, gy0 + 26.0):
        chair_idx += 1
        cid_e = f"chair_1f_gym_e_{chair_idx}"
        colliders.append({"floor": 1, "minX": round(gx1 - 2.62, 3), "maxX": round(gx1 - 1.78, 3), "minZ": round(-(by + 2.12), 3), "maxZ": round(-(by - 2.12), 3), "name": "第一体育馆长椅", "chairId": cid_e})
        chairs.append({"id": cid_e, "floor": 1, "roomName": "第一体育馆", "label": "坐在「第一体育馆」观赛长椅上", "pos": [round(gx1 - 2.2, 3), round(gz0, 3), round(-by, 3)], "standPos": [round(gx1 - 3.2, 3), round(gz0, 3), round(-by, 3)], "rotY": round(-math.pi * 0.5, 3)})
        if abs(by - g1_wdy) > 3.2:
            chair_idx += 1
            cid_w = f"chair_1f_gym_w_{chair_idx}"
            colliders.append({"floor": 1, "minX": round(gx0 + 1.78, 3), "maxX": round(gx0 + 2.62, 3), "minZ": round(-(by + 2.12), 3), "maxZ": round(-(by - 2.12), 3), "name": "第一体育馆长椅", "chairId": cid_w})
            chairs.append({"id": cid_w, "floor": 1, "roomName": "第一体育馆", "label": "坐在「第一体育馆」观赛长椅上", "pos": [round(gx0 + 2.2, 3), round(gz0, 3), round(-by, 3)], "standPos": [round(gx0 + 3.2, 3), round(gz0, 3), round(-by, 3)], "rotY": round(math.pi * 0.5, 3)})

    # ---- Add Playground (操场) structure colliders, NW Equipment Shed interior racks/lamps, bleachers & 4 floodlights ----
    pg_x0, pg_y0, pg_x1, pg_y1 = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["playground"]["bbox"])
    pg_cx, pg_cy = 0.5 * (pg_x0 + pg_x1), 0.5 * (pg_y0 + pg_y1)
    # NW Equipment Shed interior utility racks (hollow interior now walkable!) + 2 ceiling lamps
    sh_x0, sh_x1 = pg_x0 + 1.5, pg_x0 + 7.5
    sh_y0, sh_y1 = pg_y1 - 8.2, pg_y1 - 2.0
    sh_cx = 0.5 * (sh_x0 + sh_x1)
    colliders.append({"floor": 1, "minX": round(sh_x0 + 0.28, 3), "maxX": round(sh_x0 + 0.90, 3), "minZ": round(-(sh_y1 - 0.88), 3), "maxZ": round(-(sh_y0 + 1.02), 3), "name": "器材仓库西侧杂货架"})
    colliders.append({"floor": 1, "minX": round(sh_x1 - 0.90, 3), "maxX": round(sh_x1 - 0.28, 3), "minZ": round(-(sh_y1 - 0.88), 3), "maxZ": round(-(sh_y0 + 1.02), 3), "name": "器材仓库东侧杂货架"})
    colliders.append({"floor": 1, "minX": round(sh_x0 + 1.12, 3), "maxX": round(sh_x1 - 1.12, 3), "minZ": round(-(sh_y1 - 0.26), 3), "maxZ": round(-(sh_y1 - 0.88), 3), "name": "器材仓库北侧杂货架"})
    for lsy in (sh_y0 + 2.0, sh_y1 - 1.9):
        lamps.append({"floor": 1, "pos": [round(sh_cx, 2), 2.52, round(-lsy, 2)], "kind": "room"})

    colliders.append({"floor": 1, "minX": round(pg_cx - 3.05, 3), "maxX": round(pg_cx + 3.05, 3), "minZ": round(-(pg_y1 - 2.25), 3), "maxZ": round(-(pg_y1 - 2.75), 3), "name": "操场记分牌"})

    # Center spectator bleachers (x0+0.65 .. x0+2.45, cy-10.5 .. cy+10.5): solid collider + 3 tiers of sittable spots!
    colliders.append({"floor": 1, "minX": round(pg_x0 + 0.62, 3), "maxX": round(pg_x0 + 2.48, 3), "minZ": round(-(pg_cy + 10.55), 3), "maxZ": round(-(pg_cy - 10.55), 3), "name": "操场看台"})
    for tier, tier_label, seat_y in ((2, "前排", 0.05), (1, "中排", 0.46), (0, "后排", 0.88)):
        seat_x = pg_x0 + 0.65 + tier * 0.60 + 0.32
        for by_off in (-8.0, -4.0, 0.0, 4.0, 8.0):
            by = pg_cy + by_off
            chair_idx += 1
            cid_b = f"chair_1f_pg_bleacher_{tier}_{chair_idx}"
            chairs.append(
                {
                    "id": cid_b,
                    "floor": 1,
                    "roomName": "操场看台",
                    "label": f"坐在「操场看台·{tier_label}」上",
                    "pos": [round(seat_x, 3), seat_y, round(-by, 3)],
                    "standPos": [round(pg_x0 + 2.95, 3), 0.05, round(-by, 3)],
                    "rotY": round(math.pi * 0.5, 3),
                }
            )

    # North & South team dugouts (x0+0.65 .. x0+2.25, clear of running track!): colliders + 3 sittable spots each!
    for dy_off, dg_label in ((-19.5, "南侧替补席"), (13.0, "北侧替补席")):
        dg_y0, dg_y1 = pg_cy + dy_off, pg_cy + dy_off + 6.5
        colliders.append({"floor": 1, "minX": round(pg_x0 + 0.62, 3), "maxX": round(pg_x0 + 1.58, 3), "minZ": round(-dg_y1, 3), "maxZ": round(-dg_y0, 3), "name": f"操场{dg_label}"})
        for s_off in (1.4, 3.25, 5.1):
            sy = dg_y0 + s_off
            chair_idx += 1
            cid_d = f"chair_1f_pg_dugout_{chair_idx}"
            chairs.append(
                {
                    "id": cid_d,
                    "floor": 1,
                    "roomName": "操场",
                    "label": f"坐在「操场·{dg_label}」上",
                    "pos": [round(pg_x0 + 1.25, 3), 0.05, round(-sy, 3)],
                    "standPos": [round(pg_x0 + 2.80, 3), 0.05, round(-sy, 3)],
                    "rotY": round(math.pi * 0.5, 3),
                }
            )
    for lx, ly in (
        (pg_x0 + 2.2, pg_y0 + 2.2),
        (pg_x1 - 2.2, pg_y0 + 2.2),
        (pg_x0 + 9.2, pg_y1 - 2.2),
        (pg_x1 - 2.2, pg_y1 - 2.2),
    ):
        lamps.append({"floor": 1, "pos": [round(lx, 2), 11.65, round(-ly, 2)], "kind": "outdoor_flood"})

    # ---- Courtyard Flowerbeds (中庭花坛) Solid Colliders + 8 Sittable Courtyard Benches ----
    courtyard_mask = layout["site"]["courtyard_mask"]
    planter_cells = [
        (46, 90, 50, 94),
        (58, 90, 62, 94),
        (70, 90, 74, 94),
        (98, 90, 102, 93),
    ]
    for p_idx, (c0, r0, c1, r1) in enumerate(planter_cells, 1):
        if np.all(courtyard_mask[r0:r1, c0:c1]):
            px0, py0, px1, py1 = campus_cfg.bbox_to_world(c0, r0, c1, r1)
            pcx = 0.5 * (px0 + px1)
            # Raised stone flowerbed body + coping rim collider (prevents walking through flowerbed!)
            colliders.append({
                "floor": 1,
                "minX": round(px0 - 0.10, 3),
                "maxX": round(px1 + 0.10, 3),
                "minZ": round(-(py1 + 0.10), 3),
                "maxZ": round(-(py0 - 0.10), 3),
                "name": f"中庭花坛{p_idx}",
            })
            # South & North flanking wooden benches (colliders + sittable spots!)
            for b_side, by_c, stand_y, face_rot in (
                ("南侧", py0 - 0.30, py0 - 1.05, 0.0),
                ("北侧", py1 + 0.30, py1 + 1.05, math.pi),
            ):
                chair_idx += 1
                cid_cb = f"chair_1f_courtyard_bench_{p_idx}_{chair_idx}"
                colliders.append({
                    "floor": 1,
                    "minX": round(px0 + 0.42, 3),
                    "maxX": round(px1 - 0.42, 3),
                    "minZ": round(-(by_c + 0.26), 3),
                    "maxZ": round(-(by_c - 0.26), 3),
                    "name": f"中庭花坛长椅",
                    "chairId": cid_cb,
                })
                chairs.append({
                    "id": cid_cb,
                    "floor": 1,
                    "roomName": "中庭广场",
                    "label": f"坐在「中庭花坛·{b_side}长椅」上",
                    "pos": [round(pcx, 3), 0.05, round(-by_c, 3)],
                    "standPos": [round(pcx, 3), 0.05, round(-stand_y, 3)],
                    "rotY": round(face_rot, 3),
                    "seatAction": "Act_Sit",
                })

    # ---- School History Museum (校史馆) 1F-2F Furniture Colliders, Benches & 12 Ceiling Lamps ----
    mus_spec = layout["site"]["standalone_specs"]["museum"]
    mx0, my0, mx1, my1 = campus_cfg.bbox_to_world(*mus_spec["bbox"])
    mcx = 0.5 * (mx0 + mx1)
    mz0 = campus_cfg.GROUND_PLINTH_H + 0.20
    mz2 = mz0 + 3.60
    mwt = 0.34
    # 1F display cases, pedestal, west wall cabinets & benches
    for dcx, dcy in ((23.2, 55.2), (23.2, 61.8), (29.6, 55.2), (29.6, 61.8)):
        colliders.append({"floor": 1, "minX": round(dcx - 1.12, 3), "maxX": round(dcx + 1.12, 3), "minZ": round(-(dcy + 0.57), 3), "maxZ": round(-(dcy - 0.57), 3), "name": "校史馆玻璃展柜"})
    colliders.append({"floor": 1, "minX": round(mcx - 0.58, 3), "maxX": round(mcx + 0.58, 3), "minZ": round(-(my1 - mwt - 0.72), 3), "maxZ": round(-(my1 - mwt - 1.68), 3), "name": "校史馆纪念底座"})
    for wy in (54.5, 62.5):
        colliders.append({"floor": 1, "minX": round(mx0 + mwt, 3), "maxX": round(mx0 + mwt + 0.65, 3), "minZ": round(-(wy + 1.62), 3), "maxZ": round(-(wy - 1.62), 3), "name": "校史馆档案柜"})
    for bx in (21.6, 31.2):
        chair_idx += 1
        cid_mb = f"chair_1f_museum_bench_{chair_idx}"
        colliders.append({"floor": 1, "minX": round(bx - 1.06, 3), "maxX": round(bx + 1.06, 3), "minZ": round(-(my0 + 2.68), 3), "maxZ": round(-(my0 + 2.02), 3), "name": "校史馆休息长椅", "chairId": cid_mb})
        chairs.append({"id": cid_mb, "floor": 1, "roomName": "校史馆", "label": "坐在「校史馆」绒面长椅上", "pos": [round(bx, 3), round(mz0, 3), round(-(my0 + 2.35), 3)], "standPos": [round(bx, 3), round(mz0, 3), round(-(my0 + 3.15), 3)], "rotY": round(math.pi, 3), "seatAction": "Act_Sit"})
    # 2F miniature diorama table, solid-wall bookshelves, low west cabinets & bench
    colliders.append({"floor": 2, "minX": round(25.8 - 1.88, 3), "maxX": round(25.8 + 1.88, 3), "minZ": round(-(58.5 + 1.08), 3), "maxZ": round(-(58.5 - 1.08), 3), "name": "校史馆校园微缩模型台"})
    for sx in (mcx - 2.0, mcx + 2.0):
        colliders.append({"floor": 2, "minX": round(sx - 1.68, 3), "maxX": round(sx + 1.68, 3), "minZ": round(-(my1 - mwt), 3), "maxZ": round(-(my1 - mwt - 0.58), 3), "name": "校史馆档案书架"})
    for wy in (54.8, 62.2):
        colliders.append({"floor": 2, "minX": round(mx0 + mwt, 3), "maxX": round(mx0 + mwt + 0.62, 3), "minZ": round(-(wy + 1.52), 3), "maxZ": round(-(wy - 1.52), 3), "name": "校史馆展柜"})
    chair_idx += 1
    cid_m2 = f"chair_2f_museum_bench_{chair_idx}"
    colliders.append({"floor": 2, "minX": round(25.8 - 1.16, 3), "maxX": round(25.8 + 1.16, 3), "minZ": round(-(my0 + 2.88), 3), "maxZ": round(-(my0 + 2.22), 3), "name": "校史馆2F长椅", "chairId": cid_m2})
    chairs.append({"id": cid_m2, "floor": 2, "roomName": "校史馆", "label": "坐在「校史馆2F」长椅上", "pos": [25.8, round(mz2, 3), round(-(my0 + 2.55), 3)], "standPos": [25.8, round(mz2, 3), round(-(my0 + 3.35), 3)], "rotY": round(math.pi, 3), "seatAction": "Act_Sit"})
    # 12 Museum ceiling lamps (6 on 1F, 6 on 2F)
    for fnum_m, lamp_z in ((1, mz2 - 0.78), (2, mz0 + mus_spec["eave_h"] - 0.70)):
        for lx in (22.5, 27.0, 31.5):
            for ly in (54.0, 63.0):
                lamps.append({"floor": fnum_m, "pos": [round(lx, 2), round(lamp_z, 2), round(-ly, 2)], "kind": "room"})

    # ---- Observatory (天文台) 1F-4F Furniture Colliders, Chairs & Ceiling Lamps ----
    obs_spec = layout["site"]["standalone_specs"]["observatory"]
    ox0, oy0, ox1, oy1 = campus_cfg.bbox_to_world(*obs_spec["bbox"])
    ocx, ocy = 0.5 * (ox0 + ox1), 0.5 * (oy0 + oy1)
    oz0 = campus_cfg.GROUND_PLINTH_H
    oz2 = oz0 + 3.60
    oz3 = oz0 + 7.20
    owt = 0.34
    # 1F Weather terminal desk (minimalist desk + Three.js pc_set) + chair + armillary + NW bookshelf
    otx, oty = ox0 + 2.0, ocy
    colliders.append({"floor": 1, "minX": round(otx - 0.46, 3), "maxX": round(otx + 0.46, 3), "minZ": round(-(oty + 0.80), 3), "maxZ": round(-(oty - 0.80), 3), "name": "天文台气象终端桌"})
    chair_idx += 1
    cid_o1 = f"chair_1f_obs_term_{chair_idx}"
    colliders.append({"floor": 1, "minX": round(otx + 0.74, 3), "maxX": round(otx + 1.24, 3), "minZ": round(-(oty + 0.24), 3), "maxZ": round(-(oty - 0.24), 3), "name": "天文台值班椅", "chairId": cid_o1})
    chairs.append({"id": cid_o1, "floor": 1, "roomName": "天文台", "label": "坐在「天文台」观测终端椅上", "pos": [round(otx + 0.99, 3), round(oz0, 3), round(-oty, 3)], "standPos": [round(otx + 1.60, 3), round(oz0, 3), round(-oty, 3)], "rotY": round(-math.pi * 0.5, 3), "seatAction": "Act_Sit"})
    colliders.append({"floor": 1, "minX": round(ocx - 0.48, 3), "maxX": round(ocx + 0.48, 3), "minZ": round(-(ocy + 2.18), 3), "maxZ": round(-(ocy + 1.22), 3), "name": "浑天仪底座"})
    colliders.append({"floor": 1, "minX": round(ox0 + 0.62, 3), "maxX": round(ox0 + 3.88, 3), "minZ": round(-(oy1 - owt), 3), "maxZ": round(-(oy1 - owt - 0.55), 3), "name": "天文资料书架"})
    # 2F Star atlas table + 2 chairs + NE bookshelf
    colliders.append({"floor": 2, "minX": round(ocx - 1.18, 3), "maxX": round(ocx + 1.18, 3), "minZ": round(-(ocy + 0.68), 3), "maxZ": round(-(ocy - 0.68), 3), "name": "星图阅览桌"})
    for sy_c, st_y, rot_c in ((ocy - 0.98, ocy - 1.55, math.pi), (ocy + 0.98, ocy + 1.55, 0.0)):
        chair_idx += 1
        cid_o2 = f"chair_2f_obs_study_{chair_idx}"
        colliders.append({"floor": 2, "minX": round(ocx - 0.26, 3), "maxX": round(ocx + 0.26, 3), "minZ": round(-(sy_c + 0.24), 3), "maxZ": round(-(sy_c - 0.24), 3), "name": "星图室座椅", "chairId": cid_o2})
        chairs.append({"id": cid_o2, "floor": 2, "roomName": "天文台2F", "label": "坐在「天文台2F」星图桌座椅上", "pos": [round(ocx, 3), round(oz2, 3), round(-sy_c, 3)], "standPos": [round(ocx, 3), round(oz2, 3), round(-st_y, 3)], "rotY": round(rot_c, 3), "seatAction": "Act_Sit"})
    colliders.append({"floor": 2, "minX": round(ox1 - 3.88, 3), "maxX": round(ox1 - 0.62, 3), "minZ": round(-(oy1 - owt), 3), "maxZ": round(-(oy1 - owt - 0.55), 3), "name": "天文台2F书架"})
    # 3F Prep table + bookshelf (NO 3F terminal!)
    colliders.append({"floor": 3, "minX": round(ocx - 1.08, 3), "maxX": round(ocx + 1.08, 3), "minZ": round(-(ocy + 0.62), 3), "maxZ": round(-(ocy - 0.62), 3), "name": "天文台3F观测桌"})
    colliders.append({"floor": 3, "minX": round(ox0 + 2.38, 3), "maxX": round(ox0 + 4.48, 3), "minZ": round(-(oy1 - owt), 3), "maxZ": round(-(oy1 - owt - 0.55), 3), "name": "天文台3F资料架"})
    # 4F Dome central brass refractor telescope pier collider
    dcx_o, dcy_o = ocx - 0.75, ocy
    colliders.append({"floor": 4, "minX": round(dcx_o - 0.62, 3), "maxX": round(dcx_o + 0.62, 3), "minZ": round(-(dcy_o + 0.62), 3), "maxZ": round(-(dcy_o - 0.62), 3), "name": "赤道仪折射望远镜"})
    # 12 Observatory ceiling lamps (4 per floor across 1F-3F)
    for fnum_o, lamp_z in ((1, oz2 - 0.72), (2, oz3 - 0.72), (3, oz0 + obs_spec["eave_h"] - 0.72)):
        for lx in (ox0 + 3.2, ox1 - 3.2):
            for ly in (oy0 + 3.0, oy1 - 3.0):
                lamps.append({"floor": fnum_o, "pos": [round(lx, 2), round(lamp_z, 2), round(-ly, 2)], "kind": "room"})

    # ---- Night Lighting for Currently-Unopened Standalone Buildings (Theatre, Gym 2, Canteen) ----
    # 1) Theatre (剧场): South portico pendants, stair-pier globes, 1F foyer & upper auditorium chandeliers
    th_spec = layout["site"]["standalone_specs"]["theatre"]
    th_x0, th_y0, th_x1, th_y1 = campus_cfg.bbox_to_world(*th_spec["bbox"])
    th_cx = 0.5 * (th_x0 + th_x1)
    th_z0 = campus_cfg.GROUND_PLINTH_H + 0.25
    th_eh = th_spec["eave_h"]
    tsx0, tsy0, tsx1, tsy1 = campus_cfg.bbox_to_world(*th_spec["stair_bbox"])
    t_port_x0, t_port_x1 = tsx0 - 1.5, tsx1 + 1.5
    t_port_y = 0.5 * ((tsy0 + 1.2) + th_y0)
    for i in range(5):
        lx = t_port_x0 + 1.9 + (t_port_x1 - t_port_x0 - 3.8) * i / 4.0
        lamps.append({"floor": 1, "pos": [round(lx, 2), round(th_z0 + 3.65, 2), round(-t_port_y, 2)], "kind": "corridor"})
    for gx_l in (tsx0 - 0.35, tsx1 + 0.35):
        lamps.append({"floor": 1, "pos": [round(gx_l, 2), round(th_z0 + 1.75, 2), round(-tsy0, 2)], "kind": "corridor"})
    # Theatre interior warm glow (1F foyer + 2F/3F upper curtain & side windows)
    for lx in (th_x0 + 10.5, th_cx - 8.0, th_cx, th_cx + 8.0, th_x1 - 10.5):
        lamps.append({"floor": 1, "pos": [round(lx, 2), round(th_z0 + 3.10, 2), round(-(th_y0 + 3.5), 2)], "kind": "room"})
        lamps.append({"floor": 2, "pos": [round(lx, 2), round(th_z0 + 6.80, 2), round(-(th_y0 + 4.2), 2)], "kind": "gym"})
    for lx in (th_x0 + 9.0, th_cx, th_x1 - 9.0):
        for ly in (th_y0 + 16.0, th_y0 + 28.0):
            lamps.append({"floor": 2, "pos": [round(lx, 2), round(th_z0 + th_eh - 2.10, 2), round(-ly, 2)], "kind": "gym"})

    # 2) Second Gymnasium (第二体育馆): 12 interior high-bay lamps + 2 West entrance lanterns
    g2_spec = layout["site"]["standalone_specs"]["gym_2"]
    g2_x0, g2_y0, g2_x1, g2_y1 = campus_cfg.bbox_to_world(*g2_spec["bbox"])
    g2_cx, g2_cy = 0.5 * (g2_x0 + g2_x1), 0.5 * (g2_y0 + g2_y1)
    g2_z0 = campus_cfg.GROUND_PLINTH_H
    g2_eh = g2_spec["eave_h"]
    for lx in (g2_cx - 11.0, g2_cx, g2_cx + 11.0):
        for ly in (g2_y0 + 8.0, g2_y0 + 17.0, g2_y0 + 26.0, g2_y0 + 35.0):
            lamps.append({"floor": 2, "pos": [round(lx, 2), round(g2_z0 + g2_eh - 1.30, 2), round(-ly, 2)], "kind": "gym"})
    for ly_l in (g2_cy - 2.95, g2_cy + 2.95):
        lamps.append({"floor": 1, "pos": [round(g2_x0 - 0.55, 2), round(g2_z0 + 2.75, 2), round(-ly_l, 2)], "kind": "corridor"})
    # Lower 1F warm bounce inside Gym 2 entrance vestibule so West glass doors glow warmly at night
    lamps.append({"floor": 1, "pos": [round(g2_x0 + 3.5, 2), round(g2_z0 + 2.80, 2), round(-g2_cy, 2)], "kind": "room"})

    # 3) Canteen (食堂): 6 ceiling lamps on 1F + 6 ceiling lamps on 2F + South entrance porch lantern
    ct_spec = layout["site"]["standalone_specs"]["canteen"]
    ct_x0, ct_y0, ct_x1, ct_y1 = campus_cfg.bbox_to_world(*ct_spec["bbox"])
    ct_cx = 0.5 * (ct_x0 + ct_x1)
    ct_z0 = campus_cfg.GROUND_PLINTH_H
    for fnum_c, lamp_z in ((1, ct_z0 + 2.80), (2, ct_z0 + ct_spec["eave_h"] - 0.72)):
        for lx in (ct_x0 + 5.0, ct_cx, ct_x1 - 5.0):
            for ly in (ct_y0 + 5.0, ct_y1 - 5.0):
                lamps.append({"floor": fnum_c, "pos": [round(lx, 2), round(lamp_z, 2), round(-ly, 2)], "kind": "room"})
    lamps.append({"floor": 1, "pos": [round(ct_cx, 2), round(ct_z0 + 2.65, 2), round(-(ct_y0 - 0.45), 2)], "kind": "corridor"})

    print(
        f"[Export] Extracted {len(colliders)} furniture colliders, {len(chairs)} seats/beds, "
        f"{len(extra_doors)} WC stall doors, {len(wc_mirrors)} WC mirrors, and {len(lamps)} ceiling lamps across 1F-3F."
    )
    return colliders, chairs, lamps, extra_doors, broadcast_console_pos, wc_mirrors


def split_heavy_building_meshes_into_chunks() -> int:
    """Split huge MainBuilding_*_OpeningsPartitions meshes into West/Center/East spatial chunks for frustum culling."""
    target_names = [
        "MainBuilding_1F_OpeningsPartitions",
        "MainBuilding_2F_OpeningsPartitions",
        "MainBuilding_3F_OpeningsPartitions",
    ]
    created = 0
    for name in target_names:
        obj = bpy.data.objects.get(name)
        if not obj or obj.type != "MESH" or not obj.data:
            continue
        mesh = obj.data
        mats = list(mesh.materials)
        cols = list(obj.users_collection) or [bpy.context.scene.collection]

        bm_src = bmesh.new()
        bm_src.from_mesh(mesh)
        bm_src.faces.ensure_lookup_table()
        if len(bm_src.faces) < 100:
            bm_src.free()
            continue

        xs = [v.co.x for v in bm_src.verts]
        min_x, max_x = min(xs), max(xs)
        span = max_x - min_x
        if span < 30.0:
            bm_src.free()
            continue

        cut1 = min_x + span / 3.0
        cut2 = min_x + 2.0 * span / 3.0
        uv_layer_src = bm_src.loops.layers.uv.active

        buckets = {"W": [], "C": [], "E": []}
        for f in bm_src.faces:
            cx = f.calc_center_median().x
            if cx < cut1:
                buckets["W"].append(f)
            elif cx < cut2:
                buckets["C"].append(f)
            else:
                buckets["E"].append(f)

        for tag, faces in buckets.items():
            if not faces:
                continue
            bm_out = bmesh.new()
            uv_out = bm_out.loops.layers.uv.new("UVMap") if uv_layer_src else None
            vert_map: dict[int, bmesh.types.BMVert] = {}
            for f in faces:
                new_verts = []
                for v in f.verts:
                    nv = vert_map.get(v.index)
                    if nv is None:
                        nv = bm_out.verts.new(v.co)
                        vert_map[v.index] = nv
                    new_verts.append(nv)
                try:
                    nf = bm_out.faces.new(new_verts)
                except ValueError:
                    continue
                nf.material_index = f.material_index
                nf.smooth = f.smooth
                if uv_layer_src and uv_out:
                    for lp_src, lp_dst in zip(f.loops, nf.loops):
                        lp_dst[uv_out].uv = lp_src[uv_layer_src].uv.copy()

            chunk_mesh = bpy.data.meshes.new(f"{name}_{tag}")
            bm_out.to_mesh(chunk_mesh)
            bm_out.free()
            for m in mats:
                chunk_mesh.materials.append(m)
            chunk_obj = bpy.data.objects.new(f"{name}_{tag}", chunk_mesh)
            chunk_obj.matrix_world = obj.matrix_world.copy()
            for c in cols:
                c.objects.link(chunk_obj)
            created += 1

        bm_src.free()
        bpy.data.objects.remove(obj, do_unlink=True)
    return created


def generate_far_tree_lod1_templates() -> int:
    """Create decimated low-poly (~18% tris) __LOD1_* proxy templates for heavy campus tree meshes."""
    lod_targets = ["Asset_CoastalPine_A", "Asset_CoastalPine_B", "Asset_TohokuZelkova"]
    created = 0
    for mesh_name in lod_targets:
        src_mesh = bpy.data.meshes.get(mesh_name)
        if not src_mesh:
            continue
        lod_mesh = src_mesh.copy()
        lod_mesh.name = f"__LOD1_{mesh_name}"
        lod_obj = bpy.data.objects.new(f"__LOD1_{mesh_name}", lod_mesh)
        lod_obj.location = (0.0, 0.0, -500.0)  # Parked out of sight; world.ts extracts its geometry and removes node
        bpy.context.scene.collection.objects.link(lod_obj)

        mod = lod_obj.modifiers.new(name="LOD1_Decimate", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = 0.18
        mod.use_collapse_triangulate = True

        deps = bpy.context.evaluated_depsgraph_get()
        eval_obj = lod_obj.evaluated_get(deps)
        decimated_mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=deps)
        decimated_mesh.name = f"__LOD1_{mesh_name}_Geo"
        lod_obj.modifiers.clear()
        lod_obj.data = decimated_mesh
        bpy.data.meshes.remove(lod_mesh)
        created += 1
    return created


def export_campus_glb(
    carve_boxes_by_floor: dict[int, list[tuple[float, float, float, float, float, float]]],
    layout: dict,
) -> tuple[Path, list[dict], list[dict], list[dict], list[dict], list[float] | None, list[dict]]:
    blend_path = campus_cfg.BLEND_OUTPUT_PATH
    if not blend_path.exists():
        raise FileNotFoundError(f"Campus blend file not found: {blend_path}")

    bpy.ops.wm.open_mainfile(filepath=str(blend_path))

    for obj in list(bpy.data.objects):
        if obj.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(obj, do_unlink=True)

    furniture_colliders, chairs, lamps, extra_doors, broadcast_console_pos, wc_mirrors = (
        extract_all_floors_furniture_chairs_and_lamps(layout)
    )
    converted = convert_all_materials_to_gltf_native()
    carved = carve_openable_door_leaves(carve_boxes_by_floor)
    chunks_created = split_heavy_building_meshes_into_chunks()
    lod_created = generate_far_tree_lod1_templates()
    print(
        f"[Export] Converted {converted} materials to glTF PBR textures; carved {carved} static 1F-3F door faces; "
        f"split {chunks_created} building chunks; generated {lod_created} far-distance tree LOD1 templates."
    )

    CLIENT_ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    out_glb = CLIENT_ASSETS_DIR / "campus.glb"

    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    size_mb = out_glb.stat().st_size / (1024 * 1024)
    print(f"[Export] Exported {out_glb} ({size_mb:.2f} MB)")
    return out_glb, furniture_colliders, chairs, lamps, extra_doors, broadcast_console_pos, wc_mirrors


def find_corridor_anchor_near_room(grid: np.ndarray, room_bbox: list[int], z_floor: float) -> list[float]:
    c0, r0, c1, r1 = room_bbox
    candidates: list[tuple[int, int]] = []
    for c in range(max(0, c0 - 1), min(campus_cfg.GRID_W, c1 + 1)):
        for r in (r0 - 1, r1):
            if 0 <= r < campus_cfg.GRID_H and int(grid[r, c]) == campus_cfg.CID_CORRIDOR:
                candidates.append((c, r))
    for r in range(max(0, r0), min(campus_cfg.GRID_H, r1)):
        for c in (c0 - 1, c1):
            if 0 <= c < campus_cfg.GRID_W and int(grid[r, c]) == campus_cfg.CID_CORRIDOR:
                candidates.append((c, r))
    if candidates:
        mc, mr = 0.5 * (c0 + c1), 0.5 * (r0 + r1)
        candidates.sort(key=lambda pt: (pt[0] - mc) ** 2 + (pt[1] - mr) ** 2)
        return cell_center_three(candidates[0][0], candidates[0][1], z_floor)
    return cell_center_three(0.5 * (c0 + c1), 0.5 * (r0 + r1), z_floor)


def export_campus_meta(
    layout: dict,
    walls_three: list[dict],
    doors_meta: list[dict],
    stairs_meta: list[dict],
    furniture_colliders: list[dict],
    chairs: list[dict],
    lamps: list[dict],
    broadcast_console_pos: list[float] | None = None,
    wc_mirrors: list[dict] | None = None,
) -> Path:
    f1 = layout["floors"][1]
    grid1: np.ndarray = f1["grid"].astype(np.uint8).copy()
    room_id_grid1: np.ndarray = f1["room_id_grid"].astype(np.uint8)
    z1 = campus_cfg.floor_z(1)

    # Seal 1F closed standalone entrance steps so players cannot walk into closed porticos/steps (canteen/museum/observatory are open!)
    closed_keys = ("theatre", "gym_2")
    for skey in closed_keys:
        sspec = layout["site"]["standalone_specs"].get(skey)
        if sspec and sspec.get("stair_bbox"):
            sc0, sr0, sc1, sr1 = sspec["stair_bbox"]
            sub = grid1[sr0:sr1, sc0:sc1]
            sub[sub == campus_cfg.CID_STAIR] = campus_cfg.CID_ORANGE_D

    floors_meta: dict[str, dict] = {}
    rooms_meta = []
    open_room_ids: list[int] = []

    for fnum in (1, 2, 3):
        fd = layout["floors"][fnum]
        g: np.ndarray = fd["grid"].astype(np.uint8).copy()
        rg: np.ndarray = fd["room_id_grid"].astype(np.uint8)
        if fnum == 1:
            # Gym 1 shifted East by 3.0m (2 grid cells): clear old West strip so outdoor grass is walkable & accurately drawn!
            g1_sc0, g1_sr0, g1_sc1, g1_sr1 = campus_cfg.STANDALONE_SPECS["gym_1"]["bbox"]
            g[g1_sr0:g1_sr1, g1_sc0 : g1_sc0 + 2] = campus_cfg.CID_EMPTY
            grid1 = g
        zf = campus_cfg.floor_z(fnum)
        floors_meta[str(fnum)] = {
            "floor": fnum,
            "floor_y": round(zf, 3),
            "grid_b64": base64.b64encode(g.tobytes()).decode("ascii"),
            "room_id_grid_b64": base64.b64encode(rg.tobytes()).decode("ascii"),
        }

        for rm in fd["rooms"]:
            c0, r0, c1, r1 = rm["bbox"]
            x0, y0, x1, y1 = campus_cfg.bbox_to_world(c0, r0, c1, r1)
            anchor = find_corridor_anchor_near_room(g, rm["bbox"], zf)
            center = cell_center_three(0.5 * (c0 + c1) - 0.5, 0.5 * (r0 + r1) - 0.5, zf)
            if fnum == 1:
                open_room_ids.append(int(rm["id"]))
            rooms_meta.append(
                {
                    "id": int(rm["id"]),
                    "floor": fnum,
                    "name": rm["name"],
                    "category": rm["category"],
                    "open": True,
                    "decoratable": room_registry.is_decoratable_room(rm["name"]),
                    "bbox_grid": [int(c0), int(r0), int(c1), int(r1)],
                    "bounds_three": {
                        "minX": round(x0, 3),
                        "maxX": round(x1, 3),
                        "minZ": round(-y1, 3),
                        "maxZ": round(-y0, 3),
                    },
                    "center": center,
                    "door_anchor": anchor,
                }
            )

    room_by_name = {r["name"]: r for r in rooms_meta}

    # Default spawn -> open flagstone spot in the center of the 1F Courtyard (中庭广场, clear of planters!)
    planter_cells = [(46, 90, 50, 94), (58, 90, 62, 94), (70, 90, 74, 94), (98, 90, 102, 93)]
    courtyard_cells = np.argwhere(grid1 == campus_cfg.CID_COURTYARD)
    default_spawn = [96.0, 0.05, -49.5]
    if len(courtyard_cells) > 0:
        # Filter out cells inside or right next to planters
        clean_cells = []
        for r, c in courtyard_cells:
            in_planter = any(
                (c0 - 1) <= c <= c1 and (r0 - 1) <= r <= r1 for c0, r0, c1, r1 in planter_cells
            )
            if not in_planter:
                clean_cells.append((int(r), int(c)))
        if clean_cells:
            med_r = float(np.median([pt[0] for pt in clean_cells]))
            med_c = float(np.median([pt[1] for pt in clean_cells]))
            clean_cells.sort(key=lambda pt: (pt[0] - med_r) ** 2 + (pt[1] - med_c) ** 2)
            best_r, best_c = clean_cells[0]
            default_spawn = cell_center_three(best_c, best_r, 0.05)

    landmarks = [
        {"id": "courtyard", "label": "室外 中庭广场", "floor": 1, "pos": default_spawn},
    ]
    pg_c0, pg_r0, pg_c1, pg_r1 = campus_cfg.STANDALONE_SPECS["playground"]["bbox"]
    g1_c0, g1_r0, g1_c1, g1_r1 = campus_cfg.STANDALONE_SPECS["gym_1"]["bbox"]
    landmarks.append(
        {
            "id": "playground",
            "label": "室外 操场",
            "floor": 1,
            "pos": cell_center_three(0.5 * (pg_c0 + pg_c1), 0.5 * (pg_r0 + pg_r1), 0.05),
        }
    )
    landmarks.append(
        {
            "id": "gym_1",
            "label": "1F 第一体育馆",
            "floor": 1,
            "pos": cell_center_three(0.5 * (g1_c0 + g1_c1) + 2.0, 0.5 * (g1_r0 + g1_r1) + 2.0, campus_cfg.GROUND_PLINTH_H),
        }
    )
    mus_x0, mus_y0, mus_x1, mus_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["museum"]["bbox"])
    obs_x0, obs_y0, obs_x1, obs_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["observatory"]["bbox"])
    pg_x0_lm, pg_y0_lm, pg_x1_lm, pg_y1_lm = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["playground"]["bbox"])
    landmarks.append(
        {
            "id": "museum",
            "label": "1F 校史馆",
            "floor": 1,
            "pos": [round(0.5 * (mus_x0 + mus_x1), 3), round(campus_cfg.GROUND_PLINTH_H + 0.20, 3), round(-(mus_y0 + 2.2), 3)],
        }
    )
    landmarks.append(
        {
            "id": "observatory",
            "label": "1F 天文台",
            "floor": 1,
            "pos": [round(0.5 * (obs_x0 + obs_x1), 3), round(campus_cfg.GROUND_PLINTH_H, 3), round(-(obs_y0 + 2.0), 3)],
        }
    )
    landmarks.append(
        {
            "id": "observatory_dome",
            "label": "4F 天文台穹顶层",
            "floor": 4,
            "pos": [round(0.5 * (obs_x0 + obs_x1) - 0.75, 3), round(campus_cfg.GROUND_PLINTH_H + 10.8, 3), round(-(obs_y0 + 1.4), 3)],
        }
    )
    landmarks.append(
        {
            "id": "playground_shed",
            "label": "1F 操场器材仓库",
            "floor": 1,
            "pos": [round(pg_x0_lm + 4.5, 3), 0.20, round(-(pg_y1_lm - 5.2), 3)],
        }
    )
    landmarks.extend(
        [
            {"id": "canteen", "label": "1F 食堂", "floor": 1, "pos": [102.0, 0.34, -87.6]},
            {"id": "museum", "label": "1F 校史馆", "floor": 1, "pos": [27.0, 0.54, -51.8]},
            {"id": "observatory", "label": "1F 天文台", "floor": 1, "pos": [186.0, 0.34, -173.2]},
            {"id": "rooftop_terrace", "label": "4F 屋上·观海天台", "floor": 4, "pos": [83.0, 11.1, -27.0]},
            {"id": "east_sports_courts", "label": "室外 东侧室外球场", "floor": 1, "pos": [274.0, 0.04, -43.0]},
            {"id": "nw_woods_pond", "label": "室外 小树林与人工湖", "floor": 1, "pos": [27.5, 0.05, -81.8]},
        ]
    )

    for name, label in [
        ("一年A班", "1F 一年A班"),
        ("一年B班", "1F 一年B班"),
        ("影研社", "1F 影研社"),
        ("轻音部", "1F 轻音部"),
        ("阅览室", "1F 图书馆·阅览室"),
        ("图书室_1F", "1F 图书馆·图书室"),
        ("保健室", "1F 保健室"),
        ("讨论室", "2F 图书馆·讨论室"),
        ("静音自习室", "2F 图书馆·静音自习室"),
        ("放送室", "2F 放送室"),
        ("和室", "2F 和室"),
        ("学生会办公室", "2F 学生会"),
        ("二年A班", "2F 二年A班"),
        ("三年A班", "2F 三年A班"),
        ("魔法研究社", "2F 魔法研究社"),
        ("校长室", "3F 校长室"),
        ("研讨空间_3F", "3F 研讨空间"),
    ]:
        if name in room_by_name:
            rm = room_by_name[name]
            # Library zones are inside the independent 2-story Library building (never spawn outside LIB_SEP_WALL!)
            if name == "阅览室":
                pos = cell_center_three(109.5, 107.0, campus_cfg.floor_z(1))
            elif name == "图书室_1F":
                pos = cell_center_three(114.5, 106.5, campus_cfg.floor_z(1))
            elif name == "讨论室":
                pos = cell_center_three(111.5, 100.5, campus_cfg.floor_z(2))
            elif name == "静音自习室":
                pos = cell_center_three(111.5, 109.5, campus_cfg.floor_z(2))
            else:
                pos = rm["door_anchor"]
            landmarks.append({"id": name, "label": label, "floor": rm["floor"], "pos": pos})

    # Add 3F Skybridge landmark
    sb_cells = np.argwhere(layout["floors"][3]["grid"] == campus_cfg.CID_SKYBRIDGE)
    if len(sb_cells) > 0:
        sr = int(np.median(sb_cells[:, 0]))
        sc = int(np.median(sb_cells[:, 1]))
        landmarks.append(
            {
                "id": "skybridge_3f",
                "label": "3F 空中连廊",
                "floor": 3,
                "pos": cell_center_three(sc, sr, campus_cfg.floor_z(3)),
            }
        )

    pg_x0, pg_y0, pg_x1, pg_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["playground"]["bbox"])
    raw_g1_x0, g1_y0, raw_g1_x1, g1_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["gym_1"]["bbox"])
    g1_x0, g1_x1 = raw_g1_x0 + campus_cfg.GYM1_SHIFT_X, raw_g1_x1 + campus_cfg.GYM1_SHIFT_X
    g1_cx = 0.5 * (g1_x0 + g1_x1)
    g1_c0_b, g1_r0_b, _, g1_r1_b = campus_cfg.STANDALONE_SPECS["gym_1"]["bbox"]
    g1_corr_rows_b = [r for r in range(g1_r0_b, g1_r1_b) if int(f1["grid"][r, g1_c0_b - 1]) == campus_cfg.CID_CORRIDOR]
    g1_wdy_b = (
        0.5 * ((campus_cfg.GRID_H - (max(g1_corr_rows_b) + 1)) * campus_cfg.CELL_M + (campus_cfg.GRID_H - min(g1_corr_rows_b)) * campus_cfg.CELL_M)
        if g1_corr_rows_b
        else 64.5
    )
    m_x0, m_y0, m_x1, m_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["museum"]["bbox"])
    o_x0, o_y0, o_x1, o_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["observatory"]["bbox"])
    o_cx, o_cy = 0.5 * (o_x0 + o_x1), 0.5 * (o_y0 + o_y1)
    sh_x0, sh_x1 = pg_x0 + 1.5, pg_x0 + 7.5
    sh_y0, sh_y1 = pg_y1 - 8.2, pg_y1 - 2.0

    # Only 1F Observatory Meteorological Terminal (reuses decor `pc_set` + tower mesh in Three.js!)
    observatory_terminals = [
        {
            "id": "obs_weather_1f",
            "floor": 1,
            "label": "查看「天文台 1F · 女川町气象观测终端」",
            "pos": [round(o_x0 + 2.55, 3), round(campus_cfg.GROUND_PLINTH_H, 3), round(-o_cy, 3)],
            "deskPos": [round(o_x0 + 2.00, 3), round(campus_cfg.GROUND_PLINTH_H + 0.75, 3), round(-o_cy, 3)],
            "towerPos": [round(o_x0 + 1.92, 3), round(campus_cfg.GROUND_PLINTH_H, 3), round(-(o_cy + 0.50), 3)],
            "rotY": round(math.pi * 0.5, 3),
        },
    ]

    meta = {
        "version": "phase5-fine-tune-v2",
        "grid_w": campus_cfg.GRID_W,
        "grid_h": campus_cfg.GRID_H,
        "cell_m": campus_cfg.CELL_M,
        "floor_height": campus_cfg.FLOOR_HEIGHT,
        "floor1_y": z1,
        "outdoor_y": 0.0,
        "open_standalone_bounds": {
            "playground_shed": {
                "minX": round(sh_x0, 3),
                "maxX": round(sh_x1, 3),
                "minZ": round(-sh_y1, 3),
                "maxZ": round(-sh_y0, 3),
                "groundY": 0.20,
                "isIndoors": True,
                "label": "1F · 操场器材仓库",
                "maxFloor": 1,
                "floorYs": [0.20],
            },
            "playground": {
                "minX": round(pg_x0, 3),
                "maxX": round(pg_x1, 3),
                "minZ": round(-pg_y1, 3),
                "maxZ": round(-pg_y0, 3),
                "groundY": 0.05,
                "isIndoors": False,
                "label": "室外 · 操场",
            },
            "gym_1_corridor": {
                "minX": round(raw_g1_x0, 3),
                "maxX": round(g1_x0, 3),
                "minZ": round(-(g1_wdy_b + 1.55), 3),
                "maxZ": round(-(g1_wdy_b - 1.55), 3),
                "groundY": round(campus_cfg.GROUND_PLINTH_H, 3),
                "isIndoors": True,
                "label": "1F · 体育馆连廊",
            },
            "gym_1": {
                "minX": round(g1_x0, 3),
                "maxX": round(g1_x1, 3),
                "minZ": round(-g1_y1, 3),
                "maxZ": round(-g1_y0, 3),
                "groundY": round(campus_cfg.GROUND_PLINTH_H, 3),
                "isIndoors": True,
                "label": "1F · 第一体育馆",
                "stage": {
                    "minX": round(g1_x0 + 5.0, 3),
                    "maxX": round(g1_x1 - 5.0, 3),
                    "minZ": round(-(g1_y1 - 0.36), 3),
                    "maxZ": round(-(g1_y1 - 7.0), 3),
                    "stairMinX": round(g1_cx - 2.0, 3),
                    "stairMaxX": round(g1_cx + 2.0, 3),
                    "stairMaxZ": round(-(g1_y1 - 8.4), 3),
                    "topY": round(campus_cfg.GROUND_PLINTH_H + 0.92, 3),
                },
            },
            "museum": {
                "minX": round(m_x0, 3),
                "maxX": round(m_x1, 3),
                "minZ": round(-m_y1, 3),
                "maxZ": round(-m_y0, 3),
                "groundY": round(campus_cfg.GROUND_PLINTH_H + 0.20, 3),
                "isIndoors": True,
                "label": "校史馆",
                "maxFloor": 2,
                "floorYs": [
                    round(campus_cfg.GROUND_PLINTH_H + 0.20, 3),
                    round(campus_cfg.GROUND_PLINTH_H + 3.80, 3),
                ],
            },
            "observatory": {
                "minX": round(o_x0, 3),
                "maxX": round(o_x1, 3),
                "minZ": round(-o_y1, 3),
                "maxZ": round(-o_y0, 3),
                "groundY": round(campus_cfg.GROUND_PLINTH_H, 3),
                "isIndoors": True,
                "label": "天文台",
                "maxFloor": 4,
                "floorYs": [
                    round(campus_cfg.GROUND_PLINTH_H, 3),
                    round(campus_cfg.GROUND_PLINTH_H + 3.60, 3),
                    round(campus_cfg.GROUND_PLINTH_H + 7.20, 3),
                    round(campus_cfg.GROUND_PLINTH_H + 10.80, 3),
                ],
                "outdoorFloors": [4],
            },
        },
        "cell_types": {
            "empty": campus_cfg.CID_EMPTY,
            "orange_l": campus_cfg.CID_ORANGE_L,
            "orange_d": campus_cfg.CID_ORANGE_D,
            "corridor": campus_cfg.CID_CORRIDOR,
            "stair": campus_cfg.CID_STAIR,
            "parking": campus_cfg.CID_PARKING,
            "road": campus_cfg.CID_ROAD,
            "courtyard": campus_cfg.CID_COURTYARD,
            "atrium": campus_cfg.CID_ATRIUM,
            "skybridge": campus_cfg.CID_SKYBRIDGE,
        },
        "default_spawn": default_spawn,
        "open_room_ids": open_room_ids,
        "locked_room_ids": [],
        "floors": floors_meta,
        "rooms": rooms_meta,
        "walls": walls_three,
        "doors": doors_meta,
        "stairs": stairs_meta,
        "furniture_colliders": furniture_colliders,
        "chairs": chairs,
        "lamps": lamps,
        "broadcast_console_pos": broadcast_console_pos,
        "observatory_terminals": observatory_terminals,
        "wc_mirrors": wc_mirrors or [],
        "landmarks": landmarks,
        "grid_b64": base64.b64encode(grid1.tobytes()).decode("ascii"),
        "room_id_grid_b64": base64.b64encode(room_id_grid1.tobytes()).decode("ascii"),
    }

    out_meta = CLIENT_ASSETS_DIR / "campus_meta.json"
    out_meta.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    openable_doors = sum(1 for d in doors_meta if d["openable"])
    print(
        f"[Export] Wrote {out_meta} (floors=3, rooms={len(rooms_meta)}, walls={len(walls_three)}, doors={len(doors_meta)}, openable={openable_doors}, stairs={len(stairs_meta)}, lamps={len(lamps)}, spawn={default_spawn})"
    )
    return out_meta


def main() -> None:
    layout = parse_all_floorplans(save_json=False)
    walls_three, doors_meta, stairs_meta, extra = extract_all_floors_walls_doors_stairs(layout)
    _, furniture_colliders, chairs, lamps, extra_doors, broadcast_console_pos, wc_mirrors = export_campus_glb(
        extra["carve_boxes_by_floor"], layout
    )
    doors_meta.extend(extra_doors)
    export_campus_meta(
        layout,
        walls_three,
        doors_meta,
        stairs_meta,
        furniture_colliders,
        chairs,
        lamps,
        broadcast_console_pos,
        wc_mirrors,
    )
    print("[Export] Multi-floor 1F-3F campus + Tohoku surroundings export complete!")


if __name__ == "__main__":
    main()
