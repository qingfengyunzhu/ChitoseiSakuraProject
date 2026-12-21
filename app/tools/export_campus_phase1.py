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
                inner_k, _ = (k1, id1) if k2 == "GYM1" else (k2, id2)
                if inner_k == "CORRIDOR":
                    return ("GYM1_DOOR", 0, 0)
                if inner_k in ("STAIR", "ROOM"):
                    return ("GYM1_SOLID", 0, 0)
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

    # ---- Open First Gymnasium (第一体育馆) perimeter walls + South courtyard entrance door ----
    gym1_spec = layout["site"]["standalone_specs"]["gym_1"]
    gx0, gy0, gx1, gy1 = campus_cfg.bbox_to_world(*gym1_spec["bbox"])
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

    def _add_wall_blender(floor_num: int, axis: str, coord: float, s0: float, s1: float, thick: float):
        if s1 - s0 < 0.05:
            return
        if axis == "X":
            walls_three.append({"floor": floor_num, "x0": round(s0, 3), "z0": round(-coord, 3), "x1": round(s1, 3), "z1": round(-coord, 3), "thick": round(thick, 3)})
        else:
            walls_three.append({"floor": floor_num, "x0": round(coord, 3), "z0": round(-s1, 3), "x1": round(coord, 3), "z1": round(-s0, 3), "thick": round(thick, 3)})

    def _add_1f_wall_blender(axis: str, coord: float, s0: float, s1: float, thick: float):
        _add_wall_blender(1, axis, coord, s0, s1, thick)

    def _add_custom_openable_door(
        door_id: str,
        floor_num: int,
        axis_three: str,
        coord: float,
        ou0: float,
        ou1: float,
        z0: float,
        raw_height: float,
        kind: str,
        room_name: str,
    ):
        fw = 0.07
        in_u0, in_u1 = ou0 + fw, ou1 - fw
        in_z1 = z0 + raw_height - fw
        width = max(0.4, in_u1 - in_u0)
        height = max(1.8, in_z1 - z0)
        if axis_three == "X":
            p0 = [round(in_u0, 3), round(z0, 3), round(-coord, 3)]
            p1 = [round(in_u1, 3), round(z0, 3), round(-coord, 3)]
            center = [round(0.5 * (in_u0 + in_u1), 3), round(z0, 3), round(-coord, 3)]
            carve_boxes_by_floor[floor_num].append(
                (in_u0 - 0.005, in_u1 + 0.005, coord - 0.09, coord + 0.09, z0 - 0.02, in_z1 + 0.005)
            )
        else:
            p0 = [round(coord, 3), round(z0, 3), round(-in_u1, 3)]
            p1 = [round(coord, 3), round(z0, 3), round(-in_u0, 3)]
            center = [round(coord, 3), round(z0, 3), round(-0.5 * (in_u0 + in_u1), 3)]
            carve_boxes_by_floor[floor_num].append(
                (coord - 0.09, coord + 0.09, in_u0 - 0.005, in_u1 + 0.005, z0 - 0.02, in_z1 + 0.005)
            )
        doors_meta.append(
            {
                "id": door_id,
                "floor": floor_num,
                "axis": axis_three,
                "p0": p0,
                "p1": p1,
                "center": center,
                "width": round(width, 3),
                "height": round(height, 3),
                "kind": kind,
                "isDouble": kind in ("door_double", "door_glass"),
                "isGlass": kind == "door_glass",
                "roomId": 0,
                "roomName": room_name,
                "openable": True,
            }
        )

    # Gym 1 North, East, West (offset +0.20m to match build_buildings wx0, split around GYM1_DOOR), South (split around South courtyard entrance)
    g1_wx0 = gx0 + 0.20
    _add_1f_wall_blender("X", gy1 - gwt * 0.5, g1_wx0, gx1, gwt)
    _add_1f_wall_blender("Y", gx1 - gwt * 0.5, gy0, gy1, gwt)
    _add_1f_wall_blender("Y", g1_wx0 + gwt * 0.5, gy0, g1_wdy - 1.0, gwt)
    _add_1f_wall_blender("Y", g1_wx0 + gwt * 0.5, g1_wdy + 1.0, gy1, gwt)
    _add_1f_wall_blender("X", gy0 + gwt * 0.5, g1_wx0, gcx - 1.5, gwt)
    _add_1f_wall_blender("X", gy0 + gwt * 0.5, gcx + 1.5, gx1, gwt)

    # Carve static west door leaf inside Standalone_第一体育馆 as well (MainBuilding_1F leaf already carved)
    carve_boxes_by_floor[1].append((gx0 - 0.05, g1_wx0 + gwt + 0.10, g1_wdy - 0.94, g1_wdy + 0.94, gz0 - 0.02, gz0 + 2.25))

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

    # ---- Open Canteen (食堂, 1F-2F): perimeter walls, 2F stairwell guardrails, South glass door & stairs ----
    cant_x0, cant_y0, cant_x1, cant_y1 = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["canteen"]["bbox"])
    cant_wt = 0.28
    # 1F Canteen walls (South split around door x=[100.70, 103.30])
    _add_wall_blender(1, "X", cant_y1 - cant_wt * 0.5, cant_x0, cant_x1, cant_wt)
    _add_wall_blender(1, "Y", cant_x0 + cant_wt * 0.5, cant_y0, cant_y1, cant_wt)
    _add_wall_blender(1, "Y", cant_x1 - cant_wt * 0.5, cant_y0, cant_y1, cant_wt)
    _add_wall_blender(1, "X", cant_y0 + cant_wt * 0.5, cant_x0, 100.70, cant_wt)
    _add_wall_blender(1, "X", cant_y0 + cant_wt * 0.5, 103.30, cant_x1, cant_wt)
    # 2F Canteen full perimeter walls + NW stairwell guardrails (East x=92.81, South y=92.74)
    _add_wall_blender(2, "X", cant_y0 + cant_wt * 0.5, cant_x0, cant_x1, cant_wt)
    _add_wall_blender(2, "X", cant_y1 - cant_wt * 0.5, cant_x0, cant_x1, cant_wt)
    _add_wall_blender(2, "Y", cant_x0 + cant_wt * 0.5, cant_y0, cant_y1, cant_wt)
    _add_wall_blender(2, "Y", cant_x1 - cant_wt * 0.5, cant_y0, cant_y1, cant_wt)
    _add_wall_blender(2, "Y", 92.81, 92.74, 99.90, 0.14)
    _add_wall_blender(2, "X", 92.74, 90.28, 92.81, 0.14)
    _add_custom_openable_door("door_canteen_main", 1, "X", 85.64, 100.70, 103.30, 0.30, 2.45, "door_glass", "食堂正门")
    stairs_meta.append(
        {
            "id": "stair_canteen_ext",
            "name": "食堂入口台阶",
            "fromFloor": 1,
            "toFloor": 1,
            "minX": 100.2,
            "maxX": 103.8,
            "minZ": -85.5,
            "maxZ": -84.5,
            "y0": 0.05,
            "y1": 0.34,
            "direction": "N",
            "landing": 0.0,
        }
    )
    stairs_meta.append(
        {
            "id": "stair_canteen_1f_2f",
            "name": "食堂楼梯",
            "fromFloor": 1,
            "toFloor": 2,
            "minX": 90.4,
            "maxX": 92.6,
            "minZ": -99.6,
            "maxZ": -93.0,
            "y0": 0.3,
            "y1": 3.9,
            "direction": "N",
            "landing": 0.0,
        }
    )

    # ---- Open School History Museum (校史馆, 1F-2F): perimeter walls, portico columns, guardrails, door & stairs ----
    mus_x0, mus_y0, mus_x1, mus_y1 = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["museum"]["bbox"])
    mus_cx = 0.5 * (mus_x0 + mus_x1)
    mus_wt = 0.34
    # 1F Museum walls (South split around door x=[25.70, 28.30]) + 4 classical portico columns at y=47.3..47.4
    _add_wall_blender(1, "X", mus_y1 - mus_wt * 0.5, mus_x0, mus_x1, mus_wt)
    _add_wall_blender(1, "Y", mus_x0 + mus_wt * 0.5, mus_y0, mus_y1, mus_wt)
    _add_wall_blender(1, "Y", mus_x1 - mus_wt * 0.5, mus_y0, mus_y1, mus_wt)
    _add_wall_blender(1, "X", mus_y0 + mus_wt * 0.5, mus_x0, 25.70, mus_wt)
    _add_wall_blender(1, "X", mus_y0 + mus_wt * 0.5, 28.30, mus_x1, mus_wt)
    for col_dx in (-3.25, -2.25, 2.25, 3.25):
        col_x = mus_cx + col_dx
        _add_wall_blender(1, "X", 47.35, col_x - 0.08, col_x + 0.08, 0.36)
    # 2F Museum full perimeter walls + West stairwell guardrails (East x=20.66, South y=55.24)
    _add_wall_blender(2, "X", mus_y0 + mus_wt * 0.5, mus_x0, mus_x1, mus_wt)
    _add_wall_blender(2, "X", mus_y1 - mus_wt * 0.5, mus_x0, mus_x1, mus_wt)
    _add_wall_blender(2, "Y", mus_x0 + mus_wt * 0.5, mus_y0, mus_y1, mus_wt)
    _add_wall_blender(2, "Y", mus_x1 - mus_wt * 0.5, mus_y0, mus_y1, mus_wt)
    _add_wall_blender(2, "Y", 20.66, 55.24, 62.40, 0.14)
    _add_wall_blender(2, "X", 55.24, 18.34, 20.66, 0.14)
    _add_custom_openable_door("door_museum_main", 1, "X", 49.67, 25.70, 28.30, 0.50, 2.60, "door_double", "校史馆大门")
    stairs_meta.append(
        {
            "id": "stair_museum_ext",
            "name": "校史馆入口台阶",
            "fromFloor": 1,
            "toFloor": 1,
            "minX": 24.2,
            "maxX": 29.8,
            "minZ": -49.5,
            "maxZ": -43.5,
            "y0": 0.05,
            "y1": 0.5,
            "direction": "N",
            "landing": 0.15,
        }
    )
    stairs_meta.append(
        {
            "id": "stair_museum_1f_2f",
            "name": "校史馆楼梯",
            "fromFloor": 1,
            "toFloor": 2,
            "minX": 18.45,
            "maxX": 20.45,
            "minZ": -62.1,
            "maxZ": -55.5,
            "y0": 0.5,
            "y1": 4.1,
            "direction": "N",
            "landing": 0.0,
        }
    )

    # ---- Open Astronomical Observatory (天文台, 1F-4F): walls, stairwell guardrails, 4F dome drum, door & stairs ----
    obs_x0, obs_y0, obs_x1, obs_y1 = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["observatory"]["bbox"])
    obs_cx, obs_cy = 0.5 * (obs_x0 + obs_x1), 0.5 * (obs_y0 + obs_y1)  # (186.0, 177.0)
    obs_wt = 0.34
    # 1F Observatory walls (South split around door x=[184.90, 187.10])
    _add_wall_blender(1, "X", obs_y1 - obs_wt * 0.5, obs_x0, obs_x1, obs_wt)
    _add_wall_blender(1, "Y", obs_x0 + obs_wt * 0.5, obs_y0, obs_y1, obs_wt)
    _add_wall_blender(1, "Y", obs_x1 - obs_wt * 0.5, obs_y0, obs_y1, obs_wt)
    _add_wall_blender(1, "X", obs_y0 + obs_wt * 0.5, obs_x0, 184.90, obs_wt)
    _add_wall_blender(1, "X", obs_y0 + obs_wt * 0.5, 187.10, obs_x1, obs_wt)
    # 2F Observatory perimeter walls + Flight 1 stairwell guardrails around [180.34, 182.45] x [173.6, 180.7]
    _add_wall_blender(2, "X", obs_y0 + obs_wt * 0.5, obs_x0, obs_x1, obs_wt)
    _add_wall_blender(2, "X", obs_y1 - obs_wt * 0.5, obs_x0, obs_x1, obs_wt)
    _add_wall_blender(2, "Y", obs_x0 + obs_wt * 0.5, obs_y0, obs_y1, obs_wt)
    _add_wall_blender(2, "Y", obs_x1 - obs_wt * 0.5, obs_y0, obs_y1, obs_wt)
    _add_wall_blender(2, "Y", 182.51, 173.54, 180.70, 0.14)
    _add_wall_blender(2, "X", 173.54, 180.34, 182.51, 0.14)
    # 3F Observatory perimeter walls + Flight 2 stairwell guardrails around [182.6, 189.7] x [180.45, 182.66]
    _add_wall_blender(3, "X", obs_y0 + obs_wt * 0.5, obs_x0, obs_x1, obs_wt)
    _add_wall_blender(3, "X", obs_y1 - obs_wt * 0.5, obs_x0, obs_x1, obs_wt)
    _add_wall_blender(3, "Y", obs_x0 + obs_wt * 0.5, obs_y0, obs_y1, obs_wt)
    _add_wall_blender(3, "Y", obs_x1 - obs_wt * 0.5, obs_y0, obs_y1, obs_wt)
    _add_wall_blender(3, "X", 180.39, 182.54, 189.70, 0.14)
    _add_wall_blender(3, "Y", 182.54, 180.39, 182.66, 0.14)
    # 4F Observatory deck perimeter balustrades + Flight 3 stairwell guardrails around [189.55, 191.66] x [173.6, 180.7]
    _add_wall_blender(4, "X", obs_y0 + 0.08, obs_x0, obs_x1, 0.18)
    _add_wall_blender(4, "X", obs_y1 - 0.08, obs_x0, obs_x1, 0.18)
    _add_wall_blender(4, "Y", obs_x0 + 0.08, obs_y0, obs_y1, 0.18)
    _add_wall_blender(4, "Y", obs_x1 - 0.08, obs_y0, obs_y1, 0.18)
    _add_wall_blender(4, "Y", 189.49, 173.60, 180.76, 0.14)
    _add_wall_blender(4, "X", 180.76, 189.49, 191.66, 0.14)
    # 8-segment circular dome drum walls at r=3.25m around (186.0, 177.0) skipping South archway +/-26 deg facing -Y
    dome_r = 3.25
    arch_start = math.radians(270.0 + 26.0)
    arch_end = math.radians(270.0 + 360.0 - 26.0)
    for seg_i in range(8):
        a0 = arch_start + (arch_end - arch_start) * (seg_i / 8.0)
        a1 = arch_start + (arch_end - arch_start) * ((seg_i + 1) / 8.0)
        p0x, p0y = obs_cx + dome_r * math.cos(a0), obs_cy + dome_r * math.sin(a0)
        p1x, p1y = obs_cx + dome_r * math.cos(a1), obs_cy + dome_r * math.sin(a1)
        walls_three.append(
            {
                "floor": 4,
                "x0": round(p0x, 3),
                "z0": round(-p0y, 3),
                "x1": round(p1x, 3),
                "z1": round(-p1y, 3),
                "thick": 0.34,
            }
        )
    _add_custom_openable_door("door_observatory_main", 1, "X", 171.17, 184.90, 187.10, 0.30, 2.45, "door_double", "天文台大门")
    stairs_meta.extend(
        [
            {
                "id": "stair_observatory_ext",
                "name": "天文台入口台阶",
                "fromFloor": 1,
                "toFloor": 1,
                "minX": 183.2,
                "maxX": 188.8,
                "minZ": -171.0,
                "maxZ": -168.0,
                "y0": 0.05,
                "y1": 0.3,
                "direction": "N",
                "landing": 0.15,
            },
            {
                "id": "stair_observatory_1f_2f",
                "name": "天文台1F-2F楼梯",
                "fromFloor": 1,
                "toFloor": 2,
                "minX": 180.5,
                "maxX": 182.3,
                "minZ": -180.4,
                "maxZ": -173.8,
                "y0": 0.3,
                "y1": 3.9,
                "direction": "N",
                "landing": 0.0,
            },
            {
                "id": "stair_observatory_2f_3f",
                "name": "天文台2F-3F楼梯",
                "fromFloor": 2,
                "toFloor": 3,
                "minX": 182.8,
                "maxX": 189.4,
                "minZ": -182.4,
                "maxZ": -180.6,
                "y0": 3.9,
                "y1": 7.5,
                "direction": "E",
                "landing": 0.0,
            },
            {
                "id": "stair_observatory_3f_4f",
                "name": "天文台3F-4F楼梯",
                "fromFloor": 3,
                "toFloor": 4,
                "minX": 189.7,
                "maxX": 191.5,
                "minZ": -180.4,
                "maxZ": -173.8,
                "y0": 7.5,
                "y1": 11.1,
                "direction": "S",
                "landing": 0.0,
            },
        ]
    )

    # ---- Open 4F Ocean-View Rooftop Terrace (屋上·观海天台): perimeter chain-link fence, penthouse, door & 3F->4F stair ----
    rt_x0, rt_y0, rt_x1, rt_y1 = 66.0, 19.5, 102.0, 34.5
    rt_pt = 0.24
    # Terrace 4-edge parapet & tall chain-link fence walls
    _add_wall_blender(4, "X", rt_y0 + rt_pt * 0.5, rt_x0, rt_x1, rt_pt)
    _add_wall_blender(4, "Y", rt_x0 + rt_pt * 0.5, rt_y0, rt_y1, rt_pt)
    _add_wall_blender(4, "Y", rt_x1 - rt_pt * 0.5, rt_y0, rt_y1, rt_pt)
    _add_wall_blender(4, "X", rt_y1 - rt_pt * 0.5, rt_x0, 68.72, rt_pt)
    _add_wall_blender(4, "X", rt_y1 - rt_pt * 0.5, 80.08, rt_x1, rt_pt)
    # Rooftop Stair Penthouse (屋上塔屋) walls: x=[68.60, 80.20], y=[31.10, 34.62], East wall split around doorway y=[32.0, 33.6]
    _add_wall_blender(4, "Y", 68.72, 31.10, 34.62, 0.24)
    _add_wall_blender(4, "X", 34.51, 68.60, 80.20, 0.24)
    _add_wall_blender(4, "X", 31.22, 68.60, 80.20, 0.24)
    _add_wall_blender(4, "Y", 80.08, 31.10, 32.00, 0.24)
    _add_wall_blender(4, "Y", 80.08, 33.60, 34.62, 0.24)
    # Interior stairwell edge guards along penthouse North/South edges (prevents clipping past stairwell opening)
    _add_wall_blender(4, "X", 31.42, 69.00, 78.00, 0.12)
    _add_wall_blender(4, "X", 34.44, 69.00, 78.00, 0.12)
    _add_custom_openable_door("door_4f_rooftop", 4, "Z", 80.08, 32.00, 33.60, 11.10, 2.25, "door_double", "观海天台门")
    stairs_meta.append(
        {
            "id": "stair_3f_rooftop",
            "name": "南翼屋上楼梯",
            "fromFloor": 3,
            "toFloor": 4,
            "minX": 69.0,
            "maxX": 78.0,
            "minZ": -34.5,
            "maxZ": -31.5,
            "y0": 7.5,
            "y1": 11.1,
            "direction": "E",
            "landing": 1.2,
        }
    )

    # ---- Closed Standalone Buildings: exact ground-level (z <= 3m) perimeter walls + entrance stairs/porticos ----
    # Enforces full PLAYER_RADIUS pushout along exterior masonry, pilasters & portico columns without blocking overhead eaves!
    closed_pads = {
        "theatre": (0.20, 0.20),
        "gym_2": (0.28, 0.04),
    }

    def _add_1f_closed_box_walls(bx0: float, by0: float, bx1: float, by1: float, thick: float = 0.24):
        _add_1f_wall_blender("X", by0, bx0, bx1, thick)
        _add_1f_wall_blender("X", by1, bx0, bx1, thick)
        _add_1f_wall_blender("Y", bx0, by0, by1, thick)
        _add_1f_wall_blender("Y", bx1, by0, by1, thick)

    for skey, (px, py) in closed_pads.items():
        sspec = layout["site"]["standalone_specs"].get(skey)
        if not sspec:
            continue
        bx0, by0, bx1, by1 = campus_cfg.bbox_to_world(*sspec["bbox"])
        _add_1f_closed_box_walls(bx0 - px, by0 - py, bx1 + px, by1 + py, 0.24)
        if sspec.get("stair_bbox"):
            sx0, sy0, sx1, sy1 = campus_cfg.bbox_to_world(*sspec["stair_bbox"])
            if skey == "theatre":
                _add_1f_closed_box_walls(sx0 - 1.5, sy0, sx1 + 1.5, by0, 0.24)
            else:
                _add_1f_closed_box_walls(sx0, sy0, sx1, sy1, 0.24)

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
        # Tiers 1-3 Expansion PBR Materials (16 materials synced with materials.py)
        "sakura_blossom": ((0.95, 0.72, 0.80, 1), 0.82, 0.0, tex_sakura, (2.0, 2.0), 1.0, None, 0.0),
        "curtain_white": ((0.92, 0.90, 0.85, 1), 0.88, 0.0, tex_curtain, (2.0, 2.0), 1.0, None, 0.0),
        "stainless_steel": ((0.74, 0.76, 0.78, 1), 0.28, 0.86, tex_steel, (1.5, 1.5), 1.0, None, 0.0),
        "brass_gold": ((0.78, 0.60, 0.24, 1), 0.28, 0.88, tex_brass, (1.5, 1.5), 1.0, None, 0.0),
        "vending_red": ((0.64, 0.11, 0.10, 1), 0.30, 0.14, None, (1.0, 1.0), 1.0, None, 0.0),
        "vending_blue": ((0.15, 0.34, 0.54, 1), 0.34, 0.12, None, (1.0, 1.0), 1.0, None, 0.0),
        "green_felt": ((0.10, 0.34, 0.19, 1), 0.76, 0.0, tex_green_felt, (2.0, 2.0), 1.0, None, 0.0),
        "velvet_purple": ((0.24, 0.11, 0.28, 1), 0.88, 0.0, tex_velvet_purple, (2.0, 2.0), 1.0, None, 0.0),
        "leather_brown": ((0.28, 0.13, 0.06, 1), 0.44, 0.0, tex_leather_brown, (2.0, 2.0), 1.0, None, 0.0),
        "cork_board": ((0.56, 0.40, 0.24, 1), 0.84, 0.0, tex_cork, (2.5, 2.5), 1.0, None, 0.0),
        "mirror_chrome": ((0.86, 0.90, 0.92, 1), 0.06, 0.95, None, (1.0, 1.0), 1.0, None, 0.0),
        "screen_glow": ((0.50, 0.74, 0.90, 1), 0.20, 0.0, None, (1.0, 1.0), 1.0, (0.48, 0.72, 0.92, 1), 0.45),
        "pond_water": ((0.07, 0.23, 0.25, 1), 0.10, 0.06, tex_pond, (3.0, 3.0), 1.0, None, 0.0),
        "plant_leaf": ((0.15, 0.36, 0.11, 1), 0.78, 0.0, tex_plant_leaf, (2.5, 2.5), 1.0, None, 0.0),
        "terracotta_pot": ((0.48, 0.22, 0.12, 1), 0.84, 0.0, tex_terracotta, (2.0, 2.0), 1.0, None, 0.0),
        "court_blue": ((0.18, 0.31, 0.45, 1), 0.78, 0.0, tex_court_blue, (5.0, 5.0), 1.0, None, 0.0),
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
            is_target = (
                (tag in obj.name)
                or (fnum == 1 and obj.name in standalone_door_targets)
                or (fnum == 4 and obj.name == "MainBuilding_Roofs_Skylight")
            )
            if not is_target:
                continue
            mesh = obj.data
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bm.faces.ensure_lookup_table()
            to_del = []
            mw = obj.matrix_world
            for face in bm.faces:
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
) -> tuple[list[dict], list[dict], list[dict]]:
    """Extract exact 1F-4F & outdoor furniture collision AABBs, interactive chair seats & ceiling lamp coordinates."""
    colliders: list[dict] = []
    chairs: list[dict] = []
    lamps: list[dict] = []
    chair_idx = 0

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

    def local_dir_to_three_rot_y(obj: bpy.types.Object, fdx: float, fdy: float) -> float:
        rot_z = float(obj.rotation_euler.z)
        c_ang, s_ang = math.cos(rot_z), math.sin(rot_z)
        wx = fdx * c_ang - fdy * s_ang
        wy = fdx * s_ang + fdy * c_ang
        return round(math.atan2(wx, -wy), 3)

    def resolve_zone_and_floor_z(
        bx: float,
        by: float,
        fnum: int,
        rid_grid: np.ndarray | None,
        room_name_by_id: dict[int, str],
    ) -> tuple[str, float]:
        if cant_box[0] <= bx <= cant_box[2] and cant_box[1] <= by <= cant_box[3]:
            return ("食堂" if fnum == 1 else f"食堂{fnum}F", 0.34 if fnum == 1 else 3.90)
        if mus_box[0] <= bx <= mus_box[2] and mus_box[1] <= by <= mus_box[3]:
            return ("校史馆" if fnum == 1 else f"校史馆{fnum}F", 0.54 if fnum == 1 else 4.10)
        if obs_box[0] <= bx <= obs_box[2] and obs_box[1] <= by <= obs_box[3]:
            obs_y_map = {1: 0.34, 2: 3.90, 3: 7.50, 4: 11.10}
            return (f"天文台{fnum}F", obs_y_map.get(fnum, campus_cfg.floor_z(fnum)))
        if fnum == 4 and 66.0 <= bx <= 102.0 and 19.5 <= by <= 34.5:
            return ("观海天台", 11.10)
        zf_default = campus_cfg.floor_z(fnum)
        if rid_grid is not None:
            col = int(bx / campus_cfg.CELL_M)
            row = int(campus_cfg.GRID_H - by / campus_cfg.CELL_M)
            if 0 <= col < campus_cfg.GRID_W and 0 <= row < campus_cfg.GRID_H:
                rid = int(rid_grid[row, col])
                return (room_name_by_id.get(rid, f"{fnum}F走廊"), zf_default)
        return (f"{fnum}F天台" if fnum == 4 else f"{fnum}F走廊", zf_default)

    for fnum in (1, 2, 3, 4):
        fd = layout["floors"].get(fnum)
        rid_grid = fd["room_id_grid"] if fd is not None else None
        grid = fd["grid"] if fd is not None else None
        room_name_by_id = {int(rm["id"]): rm["name"] for rm in fd["rooms"]} if fd is not None else {}
        zf = campus_cfg.floor_z(fnum)
        z_ceil = zf + campus_cfg.FLOOR_HEIGHT - campus_cfg.SLAB_THICKNESS

        f_col = bpy.data.collections.get(f"Furniture_{fnum}F")
        if f_col is not None:
            for obj in f_col.objects:
                if obj.type != "MESH":
                    continue
                loc = obj.location
                mesh_name = obj.data.name if obj.data else ""

                # Export ALL ceiling lamps (MainBuilding, Canteen, Museum, Observatory) with balanced watt ratings
                if (
                    obj.name.startswith("Lamp_")
                    or "_Lamp_" in obj.name
                    or "_RoomLamp_" in obj.name
                    or "_CorrLamp_" in obj.name
                    or "PendantLamp" in mesh_name
                ):
                    # Place light source at the EXACT geometric center of Asset_TaishoPendantLamp's milk-glass globe (z - 0.76)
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

                rname, zf_zone = resolve_zone_and_floor_z(float(loc.x), float(loc.y), fnum, rid_grid, room_name_by_id)

                # Skip elevated wall props (high ACs/clocks) and flat floor/desk items (rugs/books)
                mw = obj.matrix_world
                corners = [mw @ mathutils.Vector(c) for c in obj.bound_box]
                bz_min = min(p.z for p in corners)
                bz_max = max(p.z for p in corners)
                if bz_min >= zf_zone + 1.55 or bz_max <= zf_zone + 0.14:
                    continue

                rot_y_three = round(math.pi * 0.5 + float(obj.rotation_euler.z), 3)

                if "StudentDesk" in mesh_name:
                    box_d = local_box_to_three_aabb(obj, -0.23, -0.34, 0.23, 0.34)
                    colliders.append({**box_d, "floor": fnum, "name": f"{rname}课桌"})
                    chair_idx += 1
                    cid_str = f"chair_{fnum}f_{chair_idx}"
                    box_c = local_box_to_three_aabb(obj, -0.66, -0.19, -0.31, 0.19)
                    colliders.append({**box_c, "floor": fnum, "name": f"{rname}椅子", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"坐在「{rname}」课桌椅上",
                            "pos": local_pt_to_three(obj, -0.49, 0.0, zf_zone),
                            "standPos": local_pt_to_three(obj, -0.50, 0.52, zf_zone),
                            "rotY": rot_y_three,
                        }
                    )
                elif "TeacherPodium" in mesh_name:
                    box_p = local_box_to_three_aabb(obj, -1.00, -0.74, 0.16, 0.74)
                    colliders.append({**box_p, "floor": fnum, "name": f"{rname}讲台"})
                elif "Piano" in mesh_name:
                    body_x1 = 0.84 if "GrandPiano" in mesh_name else 0.32
                    box_pi = local_box_to_three_aabb(obj, -0.52, -0.78, body_x1, 0.78)
                    colliders.append({**box_pi, "floor": fnum, "name": f"{rname}钢琴"})
                    chair_idx += 1
                    cid_str = f"chair_{fnum}f_{chair_idx}"
                    box_b = local_box_to_three_aabb(obj, -0.94, -0.36, -0.62, 0.36)
                    colliders.append({**box_b, "floor": fnum, "name": f"{rname}琴凳", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"坐在「{rname}」钢琴凳上",
                            "pos": local_pt_to_three(obj, -0.78, 0.0, zf_zone),
                            "standPos": local_pt_to_three(obj, -1.25, 0.0, zf_zone),
                            "rotY": rot_y_three,
                        }
                    )
                elif "OfficeDesk" in mesh_name or "ComputerDesk" in mesh_name:
                    box_od = local_box_to_three_aabb(obj, -0.40, -0.72, 0.40, 0.72)
                    colliders.append({**box_od, "floor": fnum, "name": f"{rname}书桌"})
                    chair_idx += 1
                    cid_str = f"chair_{fnum}f_{chair_idx}"
                    box_oc = local_box_to_three_aabb(obj, -0.86, -0.24, -0.42, 0.24)
                    colliders.append({**box_oc, "floor": fnum, "name": f"{rname}座椅", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"坐在「{rname}」座椅上",
                            "pos": local_pt_to_three(obj, -0.64, 0.0, zf_zone),
                            "standPos": local_pt_to_three(obj, -0.64, 0.62, zf_zone),
                            "rotY": rot_y_three,
                        }
                    )
                elif "DiningTableSet" in mesh_name:
                    box_dt = local_box_to_three_aabb(obj, -1.05, -0.40, 1.05, 0.40)
                    colliders.append({**box_dt, "floor": fnum, "name": f"{rname}餐桌"})
                    for by_seat, by_stand, fdy, b_y0, b_y1 in (
                        (-0.60, -1.08, 1.0, -0.73, -0.47),
                        (0.60, 1.08, -1.0, 0.47, 0.73),
                    ):
                        chair_idx += 1
                        cid_str = f"chair_{fnum}f_{chair_idx}"
                        box_bn = local_box_to_three_aabb(obj, -1.00, b_y0, 1.00, b_y1)
                        colliders.append({**box_bn, "floor": fnum, "name": f"{rname}餐桌长凳", "chairId": cid_str})
                        chairs.append(
                            {
                                "id": cid_str,
                                "floor": fnum,
                                "roomName": rname,
                                "label": f"坐在「{rname}」餐桌长凳上",
                                "pos": local_pt_to_three(obj, 0.0, by_seat, zf_zone),
                                "standPos": local_pt_to_three(obj, 0.0, by_stand, zf_zone),
                                "rotY": local_dir_to_three_rot_y(obj, 0.0, fdy),
                            }
                        )
                elif "StandingBench" in mesh_name:
                    rot_bench = local_dir_to_three_rot_y(obj, 0.0, -1.0)
                    for sx_seat, bx0_h, bx1_h in ((-0.42, -0.80, 0.0), (0.42, 0.0, 0.80)):
                        chair_idx += 1
                        cid_str = f"chair_{fnum}f_{chair_idx}"
                        box_sb = local_box_to_three_aabb(obj, bx0_h, -0.25, bx1_h, 0.25)
                        colliders.append({**box_sb, "floor": fnum, "name": f"{rname}休息长椅", "chairId": cid_str})
                        chairs.append(
                            {
                                "id": cid_str,
                                "floor": fnum,
                                "roomName": rname,
                                "label": f"坐在「{rname}」休息长椅上",
                                "pos": local_pt_to_three(obj, sx_seat, 0.0, zf_zone),
                                "standPos": local_pt_to_three(obj, sx_seat, -0.68, zf_zone),
                                "rotY": rot_bench,
                            }
                        )
                elif "LoungeTableSet" in mesh_name:
                    box_lt = local_box_to_three_aabb(obj, -0.56, -0.56, 0.56, 0.56)
                    colliders.append({**box_lt, "floor": fnum, "name": f"{rname}圆桌"})
                    for sx_seat, sx_stand, fdx, cx0_b, cx1_b in (
                        (-0.68, -1.12, 1.0, -0.86, -0.50),
                        (0.68, 1.12, -1.0, 0.50, 0.86),
                    ):
                        chair_idx += 1
                        cid_str = f"chair_{fnum}f_{chair_idx}"
                        box_lc = local_box_to_three_aabb(obj, cx0_b, -0.18, cx1_b, 0.18)
                        colliders.append({**box_lc, "floor": fnum, "name": f"{rname}圆桌椅", "chairId": cid_str})
                        chairs.append(
                            {
                                "id": cid_str,
                                "floor": fnum,
                                "roomName": rname,
                                "label": f"坐在「{rname}」圆桌椅上",
                                "pos": local_pt_to_three(obj, sx_seat, 0.0, zf_zone),
                                "standPos": local_pt_to_three(obj, sx_stand, 0.0, zf_zone),
                                "rotY": local_dir_to_three_rot_y(obj, fdx, 0.0),
                            }
                        )
                elif "TeaTableSet" in mesh_name:
                    box_tt = local_box_to_three_aabb(obj, -0.56, -0.38, 0.56, 0.38)
                    colliders.append({**box_tt, "floor": fnum, "name": f"{rname}茶桌"})
                    for sx_seat, sy_seat, sy_stand, fdy, cy0_b, cy1_b in (
                        (-0.28, -0.56, -1.02, 1.0, -0.74, -0.38),
                        (0.28, 0.56, 1.02, -1.0, 0.38, 0.74),
                    ):
                        chair_idx += 1
                        cid_str = f"chair_{fnum}f_{chair_idx}"
                        box_tc = local_box_to_three_aabb(obj, -0.48, cy0_b, 0.48, cy1_b)
                        colliders.append({**box_tc, "floor": fnum, "name": f"{rname}茶桌椅", "chairId": cid_str})
                        chairs.append(
                            {
                                "id": cid_str,
                                "floor": fnum,
                                "roomName": rname,
                                "label": f"坐在「{rname}」茶桌椅上",
                                "pos": local_pt_to_three(obj, sx_seat, sy_seat, zf_zone),
                                "standPos": local_pt_to_three(obj, sx_seat, sy_stand, zf_zone),
                                "rotY": local_dir_to_three_rot_y(obj, 0.0, fdy),
                            }
                        )
                elif "GameTable" in mesh_name:
                    box_gt = local_box_to_three_aabb(obj, -0.48, -0.48, 0.48, 0.48)
                    colliders.append({**box_gt, "floor": fnum, "name": f"{rname}棋牌桌"})
                    for sx_seat, sx_stand, fdx, cx0_b, cx1_b in (
                        (-0.54, -0.98, 1.0, -0.70, -0.38),
                        (0.54, 0.98, -1.0, 0.38, 0.70),
                    ):
                        chair_idx += 1
                        cid_str = f"chair_{fnum}f_{chair_idx}"
                        box_gc = local_box_to_three_aabb(obj, cx0_b, -0.16, cx1_b, 0.16)
                        colliders.append({**box_gc, "floor": fnum, "name": f"{rname}棋牌桌凳", "chairId": cid_str})
                        chairs.append(
                            {
                                "id": cid_str,
                                "floor": fnum,
                                "roomName": rname,
                                "label": f"坐在「{rname}」棋牌桌凳上",
                                "pos": local_pt_to_three(obj, sx_seat, 0.0, zf_zone),
                                "standPos": local_pt_to_three(obj, sx_stand, 0.0, zf_zone),
                                "rotY": local_dir_to_three_rot_y(obj, fdx, 0.0),
                            }
                        )
                elif "StudyCarrel" in mesh_name:
                    box_sc = local_box_to_three_aabb(obj, -0.52, -0.36, 0.52, 0.36)
                    colliders.append({**box_sc, "floor": fnum, "name": f"{rname}自习隔间"})
                    chair_idx += 1
                    cid_str = f"chair_{fnum}f_{chair_idx}"
                    box_scc = local_box_to_three_aabb(obj, -0.20, -0.66, 0.20, -0.30)
                    colliders.append({**box_scc, "floor": fnum, "name": f"{rname}自习座椅", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"坐在「{rname}」自习座椅上",
                            "pos": local_pt_to_three(obj, 0.0, -0.46, zf_zone),
                            "standPos": local_pt_to_three(obj, 0.0, -0.96, zf_zone),
                            "rotY": local_dir_to_three_rot_y(obj, 0.0, 1.0),
                        }
                    )
                elif "ExecutiveDesk" in mesh_name:
                    box_ed = local_box_to_three_aabb(obj, -0.90, -0.47, 0.90, 0.47)
                    colliders.append({**box_ed, "floor": fnum, "name": f"{rname}大班台"})
                    chair_idx += 1
                    cid_str = f"chair_{fnum}f_{chair_idx}"
                    box_ec = local_box_to_three_aabb(obj, -0.30, -0.96, 0.30, -0.46)
                    colliders.append({**box_ec, "floor": fnum, "name": f"{rname}大班椅", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"坐在「{rname}」大班椅上",
                            "pos": local_pt_to_three(obj, 0.0, -0.69, zf_zone),
                            "standPos": local_pt_to_three(obj, 0.0, -1.25, zf_zone),
                            "rotY": local_dir_to_three_rot_y(obj, 0.0, 1.0),
                        }
                    )
                elif "BroadcastDesk" in mesh_name:
                    box_bd = local_box_to_three_aabb(obj, -0.92, -0.42, 0.92, 0.42)
                    colliders.append({**box_bd, "floor": fnum, "name": f"{rname}播音台"})
                    chair_idx += 1
                    cid_str = f"chair_{fnum}f_{chair_idx}"
                    box_bc = local_box_to_three_aabb(obj, -0.32, -0.80, 0.12, -0.36)
                    colliders.append({**box_bc, "floor": fnum, "name": f"{rname}播音台座椅", "chairId": cid_str})
                    chairs.append(
                        {
                            "id": cid_str,
                            "floor": fnum,
                            "roomName": rname,
                            "label": f"坐在「{rname}」播音台座椅上",
                            "pos": local_pt_to_three(obj, -0.10, -0.58, zf_zone),
                            "standPos": local_pt_to_three(obj, -0.10, -1.08, zf_zone),
                            "rotY": local_dir_to_three_rot_y(obj, 0.0, 1.0),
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

    # ---- Add First Gymnasium (第一体育馆) high-bay lamps (exact globe center z0 + eh - 1.25), furniture colliders & sittable benches ----
    gym1_spec = layout["site"]["standalone_specs"]["gym_1"]
    gx0, gy0, gx1, gy1 = campus_cfg.bbox_to_world(*gym1_spec["bbox"])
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

    # ---- Add Playground (操场) structure colliders, sittable bleachers & dugout seats, & 4 floodlight lamps ----
    pg_x0, pg_y0, pg_x1, pg_y1 = campus_cfg.bbox_to_world(*layout["site"]["standalone_specs"]["playground"]["bbox"])
    pg_cx, pg_cy = 0.5 * (pg_x0 + pg_x1), 0.5 * (pg_y0 + pg_y1)
    colliders.append({"floor": 1, "minX": round(pg_x0 + 1.45, 3), "maxX": round(pg_x0 + 7.55, 3), "minZ": round(-(pg_y1 - 1.95), 3), "maxZ": round(-(pg_y1 - 8.25), 3), "name": "操场体育器具库"})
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
    for lx in (pg_x0 + 2.2, pg_x1 - 2.2):
        for ly in (pg_y0 + 2.2, pg_y1 - 2.2):
            lamps.append({"floor": 1, "pos": [round(lx, 2), 11.65, round(-ly, 2)], "kind": "outdoor_flood", "watt": 3200})

    print(
        f"[Export] Extracted {len(colliders)} furniture/outdoor colliders, {len(chairs)} chairs, and {len(lamps)} lamps across 1F-4F."
    )
    return colliders, chairs, lamps


def export_campus_glb(
    carve_boxes_by_floor: dict[int, list[tuple[float, float, float, float, float, float]]],
    layout: dict,
) -> tuple[Path, list[dict], list[dict], list[dict]]:
    blend_path = campus_cfg.BLEND_OUTPUT_PATH
    if not blend_path.exists():
        raise FileNotFoundError(f"Campus blend file not found: {blend_path}")

    bpy.ops.wm.open_mainfile(filepath=str(blend_path))

    for obj in list(bpy.data.objects):
        if obj.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(obj, do_unlink=True)

    furniture_colliders, chairs, lamps = extract_all_floors_furniture_chairs_and_lamps(layout)
    converted = convert_all_materials_to_gltf_native()
    carved = carve_openable_door_leaves(carve_boxes_by_floor)
    print(f"[Export] Converted {converted} materials to glTF PBR textures; carved {carved} static 1F-3F door faces.")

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
    return out_glb, furniture_colliders, chairs, lamps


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
    states: dict[int, dict],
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
        g: np.ndarray = grid1 if fnum == 1 else fd["grid"].astype(np.uint8).copy()
        if fnum in (2, 3):
            # Clear 180 floating non-interior CID_STAIR cells (1F exterior/standalone steps printed on 2F/3F PNGs)
            non_int_stair = (g == campus_cfg.CID_STAIR) & (~states[fnum]["int_stair_mask"])
            g[non_int_stair] = campus_cfg.CID_EMPTY
        rg: np.ndarray = fd["room_id_grid"].astype(np.uint8)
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
            "pos": cell_center_three(0.5 * (g1_c0 + g1_c1), 0.5 * (g1_r0 + g1_r1) + 2.0, campus_cfg.GROUND_PLINTH_H),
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
    g1_x0, g1_y0, g1_x1, g1_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["gym_1"]["bbox"])
    g1_cx = 0.5 * (g1_x0 + g1_x1)
    ct_x0, ct_y0, ct_x1, ct_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["canteen"]["bbox"])
    ms_x0, ms_y0, ms_x1, ms_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["museum"]["bbox"])
    ob_x0, ob_y0, ob_x1, ob_y1 = campus_cfg.bbox_to_world(*campus_cfg.STANDALONE_SPECS["observatory"]["bbox"])

    meta = {
        "version": "phase6-tiers1-3-v1",
        "grid_w": campus_cfg.GRID_W,
        "grid_h": campus_cfg.GRID_H,
        "cell_m": campus_cfg.CELL_M,
        "floor_height": campus_cfg.FLOOR_HEIGHT,
        "floor1_y": z1,
        "outdoor_y": 0.0,
        "open_standalone_bounds": {
            "playground": {
                "minX": round(pg_x0, 3),
                "maxX": round(pg_x1, 3),
                "minZ": round(-pg_y1, 3),
                "maxZ": round(-pg_y0, 3),
                "groundY": 0.05,
                "isIndoors": False,
                "label": "室外 · 操场",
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
            "canteen": {
                "minX": round(ct_x0, 3),
                "maxX": round(ct_x1, 3),
                "minZ": round(-ct_y1, 3),
                "maxZ": round(-ct_y0, 3),
                "groundY": 0.34,
                "floorY": 0.34,
                "floors": [1, 2],
                "floorYMap": {"1": 0.34, "2": 3.9},
                "isIndoors": True,
                "label": "食堂",
            },
            "museum": {
                "minX": round(ms_x0, 3),
                "maxX": round(ms_x1, 3),
                "minZ": round(-ms_y1, 3),
                "maxZ": round(-ms_y0, 3),
                "groundY": 0.54,
                "floorY": 0.54,
                "floors": [1, 2],
                "floorYMap": {"1": 0.54, "2": 4.1},
                "isIndoors": True,
                "label": "校史馆",
            },
            "observatory": {
                "minX": round(ob_x0, 3),
                "maxX": round(ob_x1, 3),
                "minZ": round(-ob_y1, 3),
                "maxZ": round(-ob_y0, 3),
                "groundY": 0.34,
                "floorY": 0.34,
                "floors": [1, 2, 3, 4],
                "floorYMap": {"1": 0.34, "2": 3.9, "3": 7.5, "4": 11.1},
                "isIndoors": True,
                "label": "天文台",
            },
            "rooftop_terrace": {
                "minX": 66.0,
                "maxX": 102.0,
                "minZ": -34.5,
                "maxZ": -19.5,
                "groundY": 11.1,
                "floorY": 11.1,
                "floors": [4],
                "floorYMap": {"4": 11.1},
                "isIndoors": False,
                "label": "屋上 · 观海天台",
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
    _, furniture_colliders, chairs, lamps = export_campus_glb(extra["carve_boxes_by_floor"], layout)
    export_campus_meta(layout, walls_three, doors_meta, stairs_meta, furniture_colliders, chairs, lamps, extra["states"])
    print("[Export] Multi-floor 1F-3F campus + Tohoku surroundings export complete!")


if __name__ == "__main__":
    main()
