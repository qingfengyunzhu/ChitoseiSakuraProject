"""Stage 1: Lossless 1.5m grid vectorization & semantic extraction from floor plan PNGs."""

import base64
from collections import deque
import json
from pathlib import Path

import bpy
import numpy as np

from . import config
from . import room_registry


def _load_png_rgb_topdown(filepath: Path) -> np.ndarray:
    """Load PNG via Blender image API into an (H, W, 3) uint8 top-down numpy array."""
    img = bpy.data.images.load(str(filepath), check_existing=False)
    w, h = img.size
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    bpy.data.images.remove(img)
    arr = (buf.reshape(h, w, 4)[:, :, :3] * 255.0 + 0.5).astype(np.uint8)
    # Flip vertically so row=0 is North (top of image), and crop out right legend
    return arr[::-1, : config.MAP_PX_W, :]


def _sample_exact_grid(rgb: np.ndarray) -> tuple[np.ndarray, int]:
    """Sample 16x16 pixel cells into a (GRID_H, GRID_W) exact class grid."""
    cell = config.CELL_PX
    gh, gw = config.GRID_H, config.GRID_W
    grid = np.zeros((gh, gw), dtype=np.int32)
    impure_cells = 0

    for r in range(gh):
        r0, r1 = r * cell, (r + 1) * cell
        for c in range(gw):
            blk = rgb[r0:r1, c * cell : (c + 1) * cell]
            best_cid = config.CID_EMPTY
            best_cnt = 0
            total_colored = 0
            for cid, (pr, pg, pb) in config.PALETTE.items():
                cnt = int(
                    np.sum((blk[:, :, 0] == pr) & (blk[:, :, 1] == pg) & (blk[:, :, 2] == pb))
                )
                total_colored += cnt
                if cnt > best_cnt:
                    best_cnt = cnt
                    best_cid = cid
            if best_cnt > 0:
                grid[r, c] = best_cid
                if best_cnt < total_colored * 0.95:
                    impure_cells += 1

    return grid, impure_cells


def _detect_arrow_direction(rgb: np.ndarray, c0: int, r0: int, c1: int, r1: int) -> str | None:
    """Detect white arrow direction ('N', 'S', 'E', 'W') inside a 1F stair cell region."""
    sub = rgb[r0 * config.CELL_PX : r1 * config.CELL_PX, c0 * config.CELL_PX : c1 * config.CELL_PX]
    wm = (sub[:, :, 0] > 240) & (sub[:, :, 1] > 240) & (sub[:, :, 2] > 240)
    if int(wm.sum()) < 8:
        return None
    ys, xs = np.where(wm)
    wspan = int(np.ptp(xs)) + 1
    hspan = int(np.ptp(ys)) + 1
    if wspan > hspan:
        mid = (int(xs.min()) + int(xs.max())) * 0.5
        l_spread = int(np.ptp(ys[xs < mid])) if np.any(xs < mid) else 0
        r_spread = int(np.ptp(ys[xs >= mid])) if np.any(xs >= mid) else 0
        return "E" if r_spread > l_spread else "W"
    mid = (int(ys.min()) + int(ys.max())) * 0.5
    t_spread = int(np.ptp(xs[ys < mid])) if np.any(ys < mid) else 0
    b_spread = int(np.ptp(xs[ys >= mid])) if np.any(ys >= mid) else 0
    return "N" if t_spread > b_spread else "S"


def _connected_components(mask: np.ndarray) -> list[list[tuple[int, int]]]:
    """Return 4-connected components as lists of (row, col) tuples."""
    gh, gw = mask.shape
    vis = np.zeros((gh, gw), dtype=bool)
    comps: list[list[tuple[int, int]]] = []
    for r in range(gh):
        for c in range(gw):
            if mask[r, c] and not vis[r, c]:
                q = deque([(r, c)])
                vis[r, c] = True
                cells: list[tuple[int, int]] = []
                while q:
                    cr, cc = q.popleft()
                    cells.append((cr, cc))
                    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nr, nc = cr + dr, cc + dc
                        if 0 <= nr < gh and 0 <= nc < gw and not vis[nr, nc] and mask[nr, nc]:
                            vis[nr, nc] = True
                            q.append((nr, nc))
                comps.append(cells)
    return comps


def _mask_standalone_buildings(grid: np.ndarray) -> np.ndarray:
    """Return boolean mask of all cells belonging to standalone buildings & playground."""
    mask = np.zeros_like(grid, dtype=bool)
    for spec in config.STANDALONE_SPECS.values():
        c0, r0, c1, r1 = spec["bbox"]
        mask[r0:r1, c0:c1] = True
    return mask


def _find_enclosed_atrium_cells(grid: np.ndarray) -> list[tuple[int, int]]:
    """Find empty white cells completely enclosed by building cells (the 2F/3F lightwell)."""
    gh, gw = grid.shape
    empty = grid == config.CID_EMPTY
    outside = np.zeros((gh, gw), dtype=bool)
    q = deque()
    for c in range(gw):
        for r in (0, gh - 1):
            if empty[r, c] and not outside[r, c]:
                outside[r, c] = True
                q.append((r, c))
    for r in range(gh):
        for c in (0, gw - 1):
            if empty[r, c] and not outside[r, c]:
                outside[r, c] = True
                q.append((r, c))
    while q:
        cr, cc = q.popleft()
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nr, nc = cr + dr, cc + dc
            if 0 <= nr < gh and 0 <= nc < gw and empty[nr, nc] and not outside[nr, nc]:
                outside[nr, nc] = True
                q.append((nr, nc))
    enclosed = empty & (~outside)
    # Keep only enclosed voids adjacent to corridor cells (the true atrium, not large courtyard)
    atrium_cells: list[tuple[int, int]] = []
    for comp in _connected_components(enclosed):
        if len(comp) <= 60:
            atrium_cells.extend(comp)
    return atrium_cells


def _extract_main_rooms(
    floor_num: int, grid: np.ndarray, standalone_mask: np.ndarray
) -> tuple[np.ndarray, list[dict]]:
    """Segment main teaching building rooms into unique room IDs with semantic labels."""
    gh, gw = grid.shape
    room_id_grid = np.zeros((gh, gw), dtype=np.int32)
    rooms: list[dict] = []
    next_id = 1

    # Segment orange_L and orange_D separately (excluding standalone buildings)
    for cid in (config.CID_ORANGE_L, config.CID_ORANGE_D):
        mask = (grid == cid) & (~standalone_mask)
        for comp in _connected_components(mask):
            rs = [p[0] for p in comp]
            cs = [p[1] for p in comp]
            bc0, br0, bc1, br1 = min(cs), min(rs), max(cs) + 1, max(rs) + 1

            # Apply explicit same-color split rules if this component matches
            sub_groups = [comp]
            for rule in room_registry.SAME_COLOR_SPLITS.get(floor_num, []):
                rc0, rr0, rc1, rr1 = rule["bbox"]
                if bc0 >= rc0 and br0 >= rr0 and bc1 <= rc1 and br1 <= rr1:
                    new_groups = []
                    for grp in sub_groups:
                        if rule["axis"] == "col":
                            g1 = [p for p in grp if p[1] < rule["value"]]
                            g2 = [p for p in grp if p[1] >= rule["value"]]
                        else:
                            g1 = [p for p in grp if p[0] < rule["value"]]
                            g2 = [p for p in grp if p[0] >= rule["value"]]
                        if g1:
                            new_groups.append(g1)
                        if g2:
                            new_groups.append(g2)
                    sub_groups = new_groups

            for grp in sub_groups:
                rid = next_id
                next_id += 1
                grp_set = set(grp)
                for r, c in grp:
                    room_id_grid[r, c] = rid
                grs = [p[0] for p in grp]
                gcs = [p[1] for p in grp]
                c0, r0, c1, r1 = min(gcs), min(grs), max(gcs) + 1, max(grs) + 1

                # Match semantic label from registry
                name = f"房间_{floor_num}F_{rid:02d}"
                category = "classroom"
                for (pc, pr), lbl_name, lbl_cat in room_registry.ROOM_LABELS.get(floor_num, []):
                    if (pr, pc) in grp_set:
                        name = lbl_name
                        category = lbl_cat
                        break

                rooms.append(
                    {
                        "id": rid,
                        "floor": floor_num,
                        "name": name,
                        "category": category,
                        "bbox": [c0, r0, c1, r1],
                        "area_m2": round(len(grp) * (config.CELL_M ** 2), 2),
                        "cells": grp,
                    }
                )

    rooms.sort(key=lambda x: (x["bbox"][1], x["bbox"][0]))
    return room_id_grid, rooms


def _classify_stairs(floor_num: int, grid: np.ndarray, rgb_f1: np.ndarray) -> list[dict]:
    """Classify every stair component into interior staircase vs exterior entrance steps."""
    standalone_stair_boxes = {
        spec["stair_bbox"]: key
        for key, spec in config.STANDALONE_SPECS.items()
        if spec.get("stair_bbox")
    }
    stairs: list[dict] = []
    used_cells = np.zeros_like(grid, dtype=bool)

    # 1) First register canonical interior staircases (exact alignment across floors)
    # Note: Library stair (108,100)-(110,106) connects Library 1F -> 2F ONLY (no 3F above library!)
    canon_list = list(room_registry.INTERIOR_STAIRS)
    if floor_num in (1, 2):
        canon_list.extend(room_registry.INTERIOR_STAIRS_1F_2F_ONLY)

    lib_only_boxes = {(c0, r0, c1, r1) for (c0, r0, c1, r1, _, _) in room_registry.INTERIOR_STAIRS_1F_2F_ONLY}
    for c0, r0, c1, r1, default_dir, name in canon_list:
        sub = grid[r0:r1, c0:c1] == config.CID_STAIR
        if np.any(sub):
            used_cells[r0:r1, c0:c1] |= sub
            arrow = _detect_arrow_direction(rgb_f1, c0, r0, c1, r1) or default_dir
            is_lib_2f_top = floor_num == 2 and (c0, r0, c1, r1) in lib_only_boxes
            stairs.append(
                {
                    "floor": floor_num,
                    "name": name,
                    "kind": "stair_landing_top" if is_lib_2f_top else "interior_stair",
                    "bbox": [c0, r0, c1, r1],
                    "direction": arrow,
                }
            )

    # 2) Remaining stair cells are exterior entrance / courtyard / standalone building steps
    rem_mask = (grid == config.CID_STAIR) & (~used_cells)
    for idx, comp in enumerate(_connected_components(rem_mask), 1):
        rs = [p[0] for p in comp]
        cs = [p[1] for p in comp]
        c0, r0, c1, r1 = min(cs), min(rs), max(cs) + 1, max(rs) + 1
        arrow = _detect_arrow_direction(rgb_f1, c0, r0, c1, r1)

        if (c0, r0, c1, r1) in standalone_stair_boxes:
            bkey = standalone_stair_boxes[(c0, r0, c1, r1)]
            kind = "standalone_entrance"
            name = f"{config.STANDALONE_SPECS[bkey]['name_cn']}入口台阶"
            if not arrow:
                arrow = "N" if bkey != "gym_2" else "E"
        elif floor_num == 1:
            kind = "exterior_step"
            if (c0, r0, c1, r1) == (92, 116, 100, 120):
                name = "学生入口台阶"
            elif (c0, r0, c1, r1) == (6, 100, 10, 102):
                name = "访客入口台阶"
            else:
                name = f"室外入口台阶_{idx:02d}"
            arrow = arrow or "N"
        else:
            # 2F small balcony/bridge door step north of east hall (86,70)-(88,72)
            kind = "balcony_step"
            name = f"2F挑台台阶_{idx:02d}"
            arrow = arrow or "N"

        stairs.append(
            {
                "floor": floor_num,
                "name": name,
                "kind": kind,
                "bbox": [c0, r0, c1, r1],
                "direction": arrow,
            }
        )

    return stairs


def _load_cached_floorplans(save_json: bool = True) -> dict:
    """Fallback loader using lossless 1.5m grids in campus_meta.json + campus_layout.json when source PNGs are absent."""
    meta_path = config.CAMPUS_META_CACHE_PATH
    layout_path = config.LAYOUT_JSON_PATH
    if not meta_path.exists() or not layout_path.exists():
        raise FileNotFoundError(
            f"Missing floorplan PNGs and cached fallback files ({meta_path}, {layout_path})."
        )

    meta_data = json.loads(meta_path.read_text(encoding="utf-8"))
    layout_data = json.loads(layout_path.read_text(encoding="utf-8"))

    floors_data: dict[int, dict] = {}
    impure_report: dict[int, int] = {}
    raw_impure = layout_data.get("meta", {}).get("impure_cells", {})

    for fnum in (1, 2, 3):
        f_meta = meta_data["floors"][str(fnum)]
        f_layout = layout_data["floors"][str(fnum)]
        grid = (
            np.frombuffer(base64.b64decode(f_meta["grid_b64"]), dtype=np.uint8)
            .reshape(config.GRID_H, config.GRID_W)
            .astype(np.int32)
        )
        room_id_grid = (
            np.frombuffer(base64.b64decode(f_meta["room_id_grid_b64"]), dtype=np.uint8)
            .reshape(config.GRID_H, config.GRID_W)
            .astype(np.int32)
        )
        atrium_cells = [(int(r), int(c)) for r, c in np.argwhere(grid == config.CID_ATRIUM)]
        skybridge_cells = [(int(r), int(c)) for r, c in np.argwhere(grid == config.CID_SKYBRIDGE)]

        rooms = []
        for rm in f_layout["rooms"]:
            rm_copy = dict(rm)
            rm_copy["bbox"] = tuple(int(v) for v in rm["bbox"])
            rm_copy["cells"] = [(int(r), int(c)) for r, c in np.argwhere(room_id_grid == int(rm["id"]))]
            rooms.append(rm_copy)

        stairs = []
        for st in f_layout["stairs"]:
            st_copy = dict(st)
            st_copy["bbox"] = tuple(int(v) for v in st["bbox"])
            stairs.append(st_copy)

        imp = int(raw_impure.get(str(fnum), 0))
        impure_report[fnum] = imp
        floors_data[fnum] = {
            "floor": fnum,
            "grid": grid,
            "room_id_grid": room_id_grid,
            "rooms": rooms,
            "stairs": stairs,
            "atrium_cells": atrium_cells,
            "skybridge_cells": skybridge_cells,
            "impure_cells": imp,
        }

    g1 = floors_data[1]["grid"]
    layout = {
        "meta": {
            "grid_w": config.GRID_W,
            "grid_h": config.GRID_H,
            "cell_m": config.CELL_M,
            "floor_height": config.FLOOR_HEIGHT,
            "impure_cells": impure_report,
        },
        "floors": floors_data,
        "site": {
            "road_mask": (g1 == config.CID_ROAD),
            "parking_mask": (g1 == config.CID_PARKING),
            "courtyard_mask": (g1 == config.CID_COURTYARD),
            "standalone_specs": config.STANDALONE_SPECS,
            "parking_specs": config.PARKING_SPECS,
        },
    }
    print(f"[Parse] Source floorplan PNGs not found; loaded lossless cached grids from {meta_path.name} + {layout_path.name}.")
    return layout


def parse_all_floorplans(save_json: bool = True) -> dict:
    """Parse all three floor plan PNGs into a lossless structured campus layout dict."""
    if not all(config.FLOORPLAN_FILES[fnum].exists() for fnum in (1, 2, 3)):
        return _load_cached_floorplans(save_json=save_json)

    rgb_by_floor: dict[int, np.ndarray] = {}
    grid_by_floor: dict[int, np.ndarray] = {}
    impure_report: dict[int, int] = {}

    for fnum in (1, 2, 3):
        rgb = _load_png_rgb_topdown(config.FLOORPLAN_FILES[fnum])
        grid, impure = _sample_exact_grid(rgb)
        if impure != 0:
            raise AssertionError(
                f"Floor {fnum} grid sampling detected {impure} impure cells (expected 0)."
            )
        rgb_by_floor[fnum] = rgb
        grid_by_floor[fnum] = grid
        impure_report[fnum] = impure

    standalone_mask = _mask_standalone_buildings(grid_by_floor[1])
    courtyard_mask_1f = grid_by_floor[1] == config.CID_COURTYARD

    floors_data: dict[int, dict] = {}
    for fnum in (1, 2, 3):
        grid = grid_by_floor[fnum].copy()

        # Identify 2F/3F enclosed atrium (lightwell above 1F Lobby)
        atrium_cells: list[tuple[int, int]] = []
        if fnum in (2, 3):
            atrium_cells = _find_enclosed_atrium_cells(grid)
            for r, c in atrium_cells:
                grid[r, c] = config.CID_ATRIUM

        # Identify 3F East skybridge (only the dedicated bridge spanning over courtyard at col >= 80)
        skybridge_cells: list[tuple[int, int]] = []
        if fnum == 3:
            sb_mask = (grid == config.CID_CORRIDOR) & courtyard_mask_1f
            sb_mask[:, :80] = False
            rs, cs = np.where(sb_mask)
            skybridge_cells = list(zip(rs.tolist(), cs.tolist()))
            for r, c in skybridge_cells:
                grid[r, c] = config.CID_SKYBRIDGE

        room_id_grid, rooms = _extract_main_rooms(fnum, grid, standalone_mask)
        stairs = _classify_stairs(fnum, grid, rgb_by_floor[1])

        floors_data[fnum] = {
            "floor": fnum,
            "grid": grid,
            "room_id_grid": room_id_grid,
            "rooms": rooms,
            "stairs": stairs,
            "atrium_cells": atrium_cells,
            "skybridge_cells": skybridge_cells,
            "impure_cells": impure_report[fnum],
        }

    # Site layers from 1F
    g1 = grid_by_floor[1]
    site_data = {
        "road_mask": (g1 == config.CID_ROAD),
        "parking_mask": (g1 == config.CID_PARKING),
        "courtyard_mask": (g1 == config.CID_COURTYARD),
        "standalone_specs": config.STANDALONE_SPECS,
        "parking_specs": config.PARKING_SPECS,
    }

    layout = {
        "meta": {
            "grid_w": config.GRID_W,
            "grid_h": config.GRID_H,
            "cell_m": config.CELL_M,
            "floor_height": config.FLOOR_HEIGHT,
            "impure_cells": impure_report,
        },
        "floors": floors_data,
        "site": site_data,
    }

    if save_json:
        config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        serializable = {
            "meta": layout["meta"],
            "floors": {
                str(fnum): {
                    "floor": fdata["floor"],
                    "room_count": len(fdata["rooms"]),
                    "stair_count": len(fdata["stairs"]),
                    "atrium_cell_count": len(fdata["atrium_cells"]),
                    "skybridge_cell_count": len(fdata["skybridge_cells"]),
                    "rooms": [
                        {k: v for k, v in rm.items() if k != "cells"}
                        for rm in fdata["rooms"]
                    ],
                    "stairs": fdata["stairs"],
                }
                for fnum, fdata in floors_data.items()
            },
            "standalone_buildings": config.STANDALONE_SPECS,
        }
        config.LAYOUT_JSON_PATH.write_text(
            json.dumps(serializable, ensure_ascii=False, indent=2), encoding="utf-8"
        )

    return layout
