"""Parse & symmetrically align 1F/2F/3F lamp positions from user-annotated PNGs.

Reads 细调修改/灯光标注/灯光标注_{1,2,3}F.png, detects color-coded lamp dots,
applies room-grid & corridor-centerline symmetry snapping, and returns clean
Blender-world lamp coordinates shared by both build_furniture.py (3D models)
and export_campus_phase1.py (runtime light centers).
"""

from __future__ import annotations

from collections import deque
import json
from pathlib import Path
import numpy as np

from . import config

LAMP_MAPS_DIR = config.WORKSPACE_DIR / "细调修改" / "灯光标注"
CACHED_LAMPS_JSON = Path(__file__).resolve().parent / "annotated_lamps.json"

MARKER_RGB = {
    "room": np.array([255, 0, 0], dtype=np.int16),
    "corridor": np.array([0, 50, 255], dtype=np.int16),
    "gym": np.array([255, 0, 220], dtype=np.int16),
    "outdoor_flood": np.array([0, 200, 40], dtype=np.int16),
}


def has_annotated_lamp_pngs() -> bool:
    return all((LAMP_MAPS_DIR / f"灯光标注_{f}F.png").exists() for f in (1, 2, 3))


def has_annotated_lamp_maps() -> bool:
    return has_annotated_lamp_pngs() or CACHED_LAMPS_JSON.exists()


def _px_to_world_xy(px: float, py: float) -> tuple[float, float]:
    col = px / config.CELL_PX
    row = py / config.CELL_PX
    return config.cell_to_world_xy(col, row)


def _load_map_rgb(png_path: Path) -> np.ndarray:
    """Load PNG into top-down (MAP_PX_H, MAP_PX_W, 3) uint8 numpy array (works inside Blender or system Python)."""
    try:
        import bpy

        img = bpy.data.images.load(str(png_path), check_existing=False)
        w, h = img.size
        buf = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        bpy.data.images.remove(img)
        arr = (buf.reshape(h, w, 4)[:, :, :3] * 255.0 + 0.5).astype(np.uint8)
        return arr[::-1, : config.MAP_PX_W, :]
    except ImportError:
        from PIL import Image

        return np.array(Image.open(png_path).convert("RGB"))[: config.MAP_PX_H, : config.MAP_PX_W, :]


def _detect_markers_in_png(png_path: Path) -> dict[str, list[tuple[float, float]]]:
    """Detect connected marker blobs on map area (x < MAP_PX_W) and return Blender (x, y) centroids."""
    arr = _load_map_rgb(png_path)
    # Subsample 2x2 for fast BFS clustering (markers are ~16px diameter)
    sub = arr[::2, ::2, :].astype(np.int16)
    result: dict[str, list[tuple[float, float]]] = {}

    for kind, target in MARKER_RGB.items():
        diff = np.abs(sub - target[None, None, :]).sum(axis=2)
        ys, xs = np.where(diff < 95)
        pts = set(zip(xs.tolist(), ys.tolist()))
        blobs: list[tuple[float, float]] = []
        while pts:
            sx, sy = pts.pop()
            q = deque([(sx, sy)])
            sum_x, sum_y, cnt = sx, sy, 1
            while q:
                x, y = q.popleft()
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nb = (x + dx, y + dy)
                        if nb in pts:
                            pts.remove(nb)
                            q.append(nb)
                            sum_x += nb[0]
                            sum_y += nb[1]
                            cnt += 1
            if cnt >= 6:
                px = (sum_x / cnt) * 2.0 + 0.5
                py = (sum_y / cnt) * 2.0 + 0.5
                blobs.append(_px_to_world_xy(px, py))
        result[kind] = blobs
    return result


def _cluster_1d(values: list[float], tol: float) -> list[list[int]]:
    """Group indices whose 1D values are within tol of adjacent sorted neighbors."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    clusters: list[list[int]] = []
    for idx in order:
        if not clusters or values[idx] - values[clusters[-1][-1]] > tol:
            clusters.append([idx])
        else:
            clusters[-1].append(idx)
    return clusters


def _symmetric_coords(a: float, b: float, n: int, pair_ratio: float = 0.28) -> list[float]:
    span = b - a
    if n <= 1:
        return [0.5 * (a + b)]
    if n == 2:
        return [a + span * pair_ratio, a + span * (1.0 - pair_ratio)]
    step = span / n
    return [a + (i + 0.5) * step for i in range(n)]


def _symmetrize_room_lamps(
    raw_pts: list[tuple[float, float]],
    fd: dict,
    fnum: int,
) -> list[dict]:
    """Assign red markers to rooms and snap each room's lamps to crisp symmetric layouts."""
    rid_grid = fd["room_id_grid"]
    rooms = fd["rooms"]
    room_by_id = {int(rm["id"]): rm for rm in rooms}
    pts_by_rid: dict[int, list[tuple[float, float]]] = {}
    orphan_pts: list[tuple[float, float]] = []

    for bx, by in raw_pts:
        col = int(bx / config.CELL_M)
        row = int(config.GRID_H - by / config.CELL_M)
        rid = 0
        if 0 <= col < config.GRID_W and 0 <= row < config.GRID_H:
            rid = int(rid_grid[row, col])
        # Fallback: search immediate 1-cell neighborhood if hand-drawn dot sat on wall edge
        if rid == 0:
            best_d = 999.0
            for rm in rooms:
                rx0, ry0, rx1, ry1 = config.bbox_to_world(*rm["bbox"])
                cx = max(rx0, min(rx1, bx))
                cy = max(ry0, min(ry1, by))
                d = ((bx - cx) ** 2 + (by - cy) ** 2) ** 0.5
                if d < 1.2 and d < best_d:
                    best_d = d
                    rid = int(rm["id"])
        if rid > 0:
            pts_by_rid.setdefault(rid, []).append((bx, by))
        else:
            orphan_pts.append((bx, by))

    snapped: list[dict] = []
    for rid, pts in sorted(pts_by_rid.items()):
        rm = room_by_id[rid]
        rname = rm["name"]
        x0, y0, x1, y1 = config.bbox_to_world(*rm["bbox"])
        k = len(pts)

        # Special L-shaped Library stair rooms (阅览室 on 1F, 讨论室 on 2F): keep clear of stair c=108..110, r=100..106
        if rname in ("阅览室", "讨论室") and fnum in (1, 2):
            st_x1 = 110 * config.CELL_M  # 165.0
            st_y0 = (config.GRID_H - 106) * config.CELL_M  # 28.5
            st_y1 = (config.GRID_H - 100) * config.CELL_M  # 37.5
            # Separate dots in the top strip (y > st_y1) vs East strip (x >= st_x1)
            top_pts = [p for p in pts if p[1] >= st_y1 - 0.3]
            east_pts = [p for p in pts if p[1] < st_y1 - 0.3]
            if top_pts:
                txs = _symmetric_coords(x0 + 0.5, x1 - 0.5, len(top_pts), pair_ratio=0.30)
                ty = 0.5 * (st_y1 + y1)
                for tx in txs:
                    snapped.append({"x": round(tx, 3), "y": round(ty, 3), "kind": "room", "label": rname})
            if east_pts:
                ex = 0.5 * (st_x1 + x1)
                eys = _symmetric_coords(y0 + 0.3, st_y1, len(east_pts), pair_ratio=0.28)
                for ey in eys:
                    snapped.append({"x": round(ex, 3), "y": round(ey, 3), "kind": "room", "label": rname})
            continue

        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        x_clusters = _cluster_1d(xs, tol=1.55)
        y_clusters = _cluster_1d(ys, tol=1.55)
        nx, ny = len(x_clusters), len(y_clusters)

        if k == 1:
            snapped.append({"x": round(0.5 * (x0 + x1), 3), "y": round(0.5 * (y0 + y1), 3), "kind": "room", "label": rname})
        elif nx * ny == k:
            # Clean symmetric nx * ny grid inside room bounds
            sym_xs = _symmetric_coords(x0, x1, nx, pair_ratio=0.29)
            sym_ys = _symmetric_coords(y0, y1, ny, pair_ratio=0.31)
            for sx in sym_xs:
                for sy in sym_ys:
                    snapped.append({"x": round(sx, 3), "y": round(sy, 3), "kind": "room", "label": rname})
        else:
            # Irregular count: snap each cluster cleanly to its row/column average inside margins
            x_rep = {}
            for cl in x_clusters:
                mean_x = sum(xs[i] for i in cl) / len(cl)
                mean_x = max(x0 + 0.85, min(x1 - 0.85, mean_x))
                for i in cl:
                    x_rep[i] = mean_x
            y_rep = {}
            for cl in y_clusters:
                mean_y = sum(ys[i] for i in cl) / len(cl)
                mean_y = max(y0 + 0.85, min(y1 - 0.85, mean_y))
                for i in cl:
                    y_rep[i] = mean_y
            for i in range(k):
                snapped.append({"x": round(x_rep[i], 3), "y": round(y_rep[i], 3), "kind": "room", "label": rname})

    for bx, by in orphan_pts:
        snapped.append({"x": round(bx, 3), "y": round(by, 3), "kind": "room", "label": f"{fnum}F室内"})

    return snapped


def _symmetrize_corridor_lamps(
    raw_pts: list[tuple[float, float]],
    fd: dict,
    fnum: int,
    atrium_mask: np.ndarray | None = None,
) -> list[dict]:
    """Snap corridor blue markers onto exact corridor centerlines and straight symmetric alignment rows/cols."""
    if not raw_pts:
        return []
    grid = fd["grid"]
    corr_mask = (grid == config.CID_CORRIDOR) | (grid == config.CID_SKYBRIDGE) | (grid == config.CID_STAIR)

    # 1. Center each marker inside narrow 2-3 cell corridor runs
    centered: list[list[float]] = []
    for bx, by in raw_pts:
        col = int(max(0, min(config.GRID_W - 1, bx / config.CELL_M)))
        row = int(max(0, min(config.GRID_H - 1, config.GRID_H - by / config.CELL_M)))

        # Measure continuous corridor span horizontally and vertically through (row, col)
        c_lo = col
        while c_lo > 0 and corr_mask[row, c_lo - 1]:
            c_lo -= 1
        c_hi = col + 1
        while c_hi < config.GRID_W and corr_mask[row, c_hi]:
            c_hi += 1

        r_lo = row
        while r_lo > 0 and corr_mask[r_lo - 1, col]:
            r_lo -= 1
        r_hi = row + 1
        while r_hi < config.GRID_H and corr_mask[r_hi, col]:
            r_hi += 1

        span_c = c_hi - c_lo
        span_r = r_hi - r_lo

        nx, ny = bx, by
        # Narrow horizontal hallway (2-3 cells tall, longer horizontally) -> exact Y centerline
        if 1 <= span_r <= 3 and span_c >= span_r + 2:
            ny = (config.GRID_H - 0.5 * (r_lo + r_hi)) * config.CELL_M
        # Narrow vertical hallway (2-3 cells wide, longer vertically) -> exact X centerline
        if 1 <= span_c <= 3 and span_r >= span_c + 2:
            nx = 0.5 * (c_lo + c_hi) * config.CELL_M

        centered.append([nx, ny])

    # 2. Align collinear corridor lamps along straight X/Y axes (cluster within 1.15m)
    xs = [p[0] for p in centered]
    ys = [p[1] for p in centered]

    for cl in _cluster_1d(xs, tol=1.15):
        # Snap cluster mean to nearest 0.75m (half-cell) for razor-crisp architectural symmetry
        avg = sum(xs[i] for i in cl) / len(cl)
        snapped_x = round(avg / 0.75) * 0.75
        for i in cl:
            centered[i][0] = snapped_x

    for cl in _cluster_1d(ys, tol=1.15):
        avg = sum(ys[i] for i in cl) / len(cl)
        snapped_y = round(avg / 0.75) * 0.75
        for i in cl:
            centered[i][1] = snapped_y

    # 3. Deduplicate any accidental overlapping points & keep clear of 1F atrium open void (no ceiling!)
    out: list[dict] = []
    for nx, ny in centered:
        if fnum == 1 and atrium_mask is not None:
            col = int(max(0, min(config.GRID_W - 1, nx / config.CELL_M)))
            row = int(max(0, min(config.GRID_H - 1, config.GRID_H - ny / config.CELL_M)))
            if atrium_mask[row, col]:
                continue
        if any(((nx - o["x"]) ** 2 + (ny - o["y"]) ** 2) ** 0.5 < 1.2 for o in out):
            continue
        out.append({"x": round(nx, 3), "y": round(ny, 3), "kind": "corridor", "label": f"{fnum}F走廊"})

    return out


def compute_lamp_plan(layout: dict) -> dict[int, list[dict]]:
    """Return symmetry-snapped lamp coordinates per floor (1, 2, 3) in Blender XY."""
    if not has_annotated_lamp_pngs() and CACHED_LAMPS_JSON.exists():
        raw_cached = json.loads(CACHED_LAMPS_JSON.read_text(encoding="utf-8"))
        return {int(k): list(v) for k, v in raw_cached.items()}

    atrium_mask = layout["floors"][2]["grid"] == config.CID_ATRIUM
    plan: dict[int, list[dict]] = {1: [], 2: [], 3: []}

    for fnum in (1, 2, 3):
        png_path = LAMP_MAPS_DIR / f"灯光标注_{fnum}F.png"
        if not png_path.exists():
            continue
        raw = _detect_markers_in_png(png_path)
        fd = layout["floors"][fnum]

        room_lamps = _symmetrize_room_lamps(raw.get("room", []), fd, fnum)
        corr_lamps = _symmetrize_corridor_lamps(raw.get("corridor", []), fd, fnum, atrium_mask=atrium_mask)
        plan[fnum].extend(room_lamps)
        plan[fnum].extend(corr_lamps)

        # Gym 1 high-bay lamps (preserve exact symmetric 3x4 grid matching Standalone_第一体育馆 fixtures)
        gym_raw = raw.get("gym", [])
        if fnum == 1 and gym_raw:
            gx0, gy0, gx1, gy1 = config.bbox_to_world(*layout["site"]["standalone_specs"]["gym_1"]["bbox"])
            gcx = 0.5 * (gx0 + gx1)
            for lx in (gcx - 11.0, gcx, gcx + 11.0):
                for ly in (gy0 + 8.0, gy0 + 17.0, gy0 + 26.0, gy0 + 35.0):
                    plan[1].append({"x": round(lx, 3), "y": round(ly, 3), "kind": "gym", "label": "第一体育馆"})

        # Outdoor floodlights / street lamps (green markers)
        flood_raw = raw.get("outdoor_flood", [])
        if fnum == 1 and flood_raw:
            pg_x0, pg_y0, pg_x1, pg_y1 = config.bbox_to_world(*layout["site"]["standalone_specs"]["playground"]["bbox"])
            pg_corners = [
                (pg_x0 + 2.2, pg_y0 + 2.2),
                (pg_x0 + 2.2, pg_y1 - 2.2),
                (pg_x1 - 2.2, pg_y0 + 2.2),
                (pg_x1 - 2.2, pg_y1 - 2.2),
            ]
            for fx, fy in flood_raw:
                # Snap near playground corners to exact floodlight tower centers
                snapped_corner = None
                for cx, cy in pg_corners:
                    if ((fx - cx) ** 2 + (fy - cy) ** 2) ** 0.5 < 4.5:
                        snapped_corner = (cx, cy)
                        break
                sx, sy = snapped_corner if snapped_corner else (fx, fy)
                plan[1].append({"x": round(sx, 3), "y": round(sy, 3), "kind": "outdoor_flood", "label": "室外泛光灯"})

    return plan
