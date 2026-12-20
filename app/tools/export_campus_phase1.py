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

from blender_campus import build_architecture as arch
from blender_campus import config as campus_cfg
from blender_campus import room_registry
from blender_campus.parse_floorplans import parse_all_floorplans
from blender_characters.character_specs import CHARACTER_SPECS

CLIENT_ASSETS_DIR = WORKSPACE / "app" / "client" / "public" / "assets"
SHARED_DIR = WORKSPACE / "app" / "shared"

PHASE1_OPEN_1F_ROOMS = {
    "一年A班",
    "一年B班",
    "影研社",
    "轻音部",
    "音乐教室",
    "图书室_1F",
    "阅览室",
    "保健室",
}


def blender_to_three(x: float, y: float, z: float) -> list[float]:
    return [round(x, 3), round(z, 3), round(-y, 3)]


def cell_center_three(col: float, row: float, z_blender: float) -> list[float]:
    bx, by = campus_cfg.cell_to_world_xy(col + 0.5, row + 0.5)
    return blender_to_three(bx, by, z_blender)


# =============================================================================
# 1. Exact 1F Wall Segments & Door Openings Extraction (mirrors build_architecture.py)
# =============================================================================
def extract_1f_walls_and_doors(layout: dict) -> tuple[list[dict], list[dict], dict]:
    """Compute exact 1F wall collision segments (split around door openings) and door metadata."""
    states = arch._build_floor_state_grids(layout)
    st = states[1]
    z1 = campus_cfg.floor_z(1)

    ext_step_mask = np.zeros((campus_cfg.GRID_H, campus_cfg.GRID_W), dtype=bool)
    for est in st["ext_stairs"]:
        c0, r0, c1, r1 = est["bbox"]
        ext_step_mask[
            max(0, r0 - 1) : min(campus_cfg.GRID_H, r1 + 1),
            max(0, c0 - 1) : min(campus_cfg.GRID_W, c1 + 1),
        ] = True

    def classify_pair(t1, t2, r_adj, c_adj):
        k1, id1 = t1
        k2, id2 = t2
        if t1 == t2:
            return None
        pair = {k1, k2}
        if "ATRIUM" in pair and ("CORRIDOR" in pair or "ROOM" in pair):
            return ("ATRIUM_RAIL", 0, 0)
        if "GYM1" in pair:
            if "CORRIDOR" in pair:
                return ("GYM1_DOOR", 0, 0)
            return None
        if "OUTSIDE" in pair:
            inner_k, inner_id = (k1, id1) if k2 == "OUTSIDE" else (k2, id2)
            if inner_k == "ROOM":
                return ("EXT_ROOM", inner_id, 0)
            if inner_k == "CORRIDOR":
                if ext_step_mask[r_adj, c_adj]:
                    return ("EXT_ENTRANCE", 0, 0)
                return ("EXT_CORRIDOR", 0, 0)
            if inner_k == "STAIR":
                return ("EXT_STAIR", 0, 0)
            return None
        if pair == {"ROOM", "CORRIDOR"}:
            return ("ROOM_CORR", id1 if k1 == "ROOM" else id2, 0)
        if k1 == "ROOM" and k2 == "ROOM" and id1 != id2:
            a, b = (id1, id2) if id1 < id2 else (id2, id1)
            return ("ROOM_ROOM", a, b)
        if pair == {"ROOM", "STAIR"}:
            return ("ROOM_STAIR", id1 if k1 == "ROOM" else id2, 0)
        return None

    h_edges, v_edges = [], []
    for r in range(campus_cfg.GRID_H + 1):
        for c in range(campus_cfg.GRID_W):
            res = classify_pair(
                arch._cell_tag(st, r - 1, c),
                arch._cell_tag(st, r, c),
                min(max(r - 1, 0), campus_cfg.GRID_H - 1),
                c,
            )
            if res:
                h_edges.append((r, c, res[0], res[1], res[2]))

    for c in range(campus_cfg.GRID_W + 1):
        for r in range(campus_cfg.GRID_H):
            res = classify_pair(
                arch._cell_tag(st, r, c - 1),
                arch._cell_tag(st, r, c),
                r,
                min(max(c - 1, 0), campus_cfg.GRID_W - 1),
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
    walls_three: list[dict] = []
    doors_meta: list[dict] = []
    door_carve_boxes_blender: list[tuple[float, float, float, float, float, float]] = []
    door_counter = 0

    def add_wall_seg_blender(axis: str, coord: float, s0: float, s1: float, thick: float):
        if s1 - s0 < 0.05:
            return
        if axis == "X":
            # Horizontal wall in Blender: X in [s0, s1], Y = coord -> Three.js X in [s0, s1], Z = -coord
            walls_three.append(
                {
                    "x0": round(s0, 3),
                    "z0": round(-coord, 3),
                    "x1": round(s1, 3),
                    "z1": round(-coord, 3),
                    "thick": round(thick, 3),
                }
            )
        else:
            # Vertical wall in Blender: X = coord, Y in [s0, s1] -> Three.js X = coord, Z in [-s1, -s0]
            walls_three.append(
                {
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

        thick = campus_cfg.EXT_WALL_THICK if kind.startswith("EXT") or kind == "GYM1_DOOR" else campus_cfg.INT_WALL_THICK
        door_ops: list[dict] = []
        room_id = 0
        room_name = ""
        openable = False

        if kind == "EXT_ENTRANCE":
            ops = arch._exterior_window_openings(u0, u1, z1, is_corridor=True, is_entrance_zone=True)
            door_ops = [o for o in ops if o["kind"].startswith("door")]
            room_name = "教学楼入口大门"
            openable = True
        elif kind == "GYM1_DOOR":
            if u1 - u0 >= 2.2:
                mid = 0.5 * (u0 + u1)
                door_ops = [{"u0": mid - 1.0, "u1": mid + 1.0, "z0": z1, "z1": z1 + 2.30, "kind": "door_double"}]
                room_name = "第一体育馆通道门"
                openable = False
        elif kind == "ROOM_CORR":
            rid = run["id_a"]
            rm = st["room_map"][rid]
            room_id = int(rid)
            room_name = rm["name"]
            openable = room_name in PHASE1_OPEN_1F_ROOMS
            best = best_corr_span_by_room.get(rid)
            place_door = best is not None and best[0] == orient and best[1] == idx
            if place_door:
                ops = arch._corridor_partition_openings(u0, u1, z1, rm["category"], place_door=True)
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
                openable = (rm_a["name"] in PHASE1_OPEN_1F_ROOMS) and (rm_b["name"] in PHASE1_OPEN_1F_ROOMS)
                door_ops = [{"u0": mid - 0.50, "u1": mid + 0.50, "z0": z1, "z1": z1 + campus_cfg.DOOR_HEIGHT, "kind": "door_single"}]

        # Split solid wall around door openings so players can walk ONLY through real door gaps!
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
                p0 = [round(in_u0, 3), round(z1, 3), round(-coord, 3)]
                p1 = [round(in_u1, 3), round(z1, 3), round(-coord, 3)]
                center = [round(0.5 * (in_u0 + in_u1), 3), round(z1, 3), round(-coord, 3)]
                # Carve box in Blender coords (X, Y, Z)
                if openable:
                    door_carve_boxes_blender.append((in_u0 - 0.005, in_u1 + 0.005, coord - 0.09, coord + 0.09, z1 - 0.02, in_z1 + 0.005))
            else:
                p0 = [round(coord, 3), round(z1, 3), round(-in_u1, 3)]
                p1 = [round(coord, 3), round(z1, 3), round(-in_u0, 3)]
                center = [round(coord, 3), round(z1, 3), round(-0.5 * (in_u0 + in_u1), 3)]
                if openable:
                    door_carve_boxes_blender.append((coord - 0.09, coord + 0.09, in_u0 - 0.005, in_u1 + 0.005, z1 - 0.02, in_z1 + 0.005))

            doors_meta.append(
                {
                    "id": f"door_1f_{door_counter}",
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

    return walls_three, doors_meta, {"carve_boxes": door_carve_boxes_blender, "state_1f": st}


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
        "lamp_milk_glass": ((1.0, 0.96, 0.86, 1), 0.20, 0.0, None, (1.0, 1.0), 1.0, (1.0, 0.88, 0.64, 1), 1.8),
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
    }

    converted = 0
    for mat in bpy.data.materials:
        key = mat.name[4:] if mat.name.startswith("Mat_") else mat.name
        if key in spec_map:
            col, rough, metal, img, uvs, alpha, em, em_str = spec_map[key]
            _apply_gltf_pbr(mat, col, rough, metal, img, uvs, alpha, em, em_str)
            converted += 1
    return converted


def carve_openable_1f_door_leaves(carve_boxes: list[tuple[float, float, float, float, float, float]]) -> int:
    """Remove static door leaf faces inside openable 1F doorways so Three.js animated doors sit cleanly."""
    if not carve_boxes:
        return 0
    removed_faces = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH" or "1F" not in obj.name:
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


def extract_1f_furniture_and_chairs(layout: dict) -> tuple[list[dict], list[dict]]:
    """Extract exact 1F furniture collision AABBs & real chair seat transforms from school_campus.blend."""
    f1 = layout["floors"][1]
    rid_grid = f1["room_id_grid"]
    grid = f1["grid"]
    open_rids = {int(rm["id"]) for rm in f1["rooms"] if rm["name"] in PHASE1_OPEN_1F_ROOMS}
    room_name_by_id = {int(rm["id"]): rm["name"] for rm in f1["rooms"]}
    z1 = campus_cfg.floor_z(1)

    f1_col = bpy.data.collections.get("Furniture_1F")
    if f1_col is None:
        return [], []

    colliders: list[dict] = []
    chairs: list[dict] = []
    chair_idx = 0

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

    def local_pt_to_three(obj: bpy.types.Object, lx: float, ly: float) -> list[float]:
        p = obj.matrix_world @ mathutils.Vector((lx, ly, 0.0))
        return [round(p.x, 3), round(z1, 3), round(-p.y, 3)]

    for obj in f1_col.objects:
        if obj.type != "MESH" or "_Lamp_" in obj.name:
            continue

        loc = obj.location
        col = int(loc.x / campus_cfg.CELL_M)
        row = int(campus_cfg.GRID_H - loc.y / campus_cfg.CELL_M)
        if not (0 <= col < campus_cfg.GRID_W and 0 <= row < campus_cfg.GRID_H):
            continue

        rid = int(rid_grid[row, col])
        cid = int(grid[row, col])
        # Only include furniture in Phase 1 open rooms or 1F corridor/lobby
        if rid > 0 and rid not in open_rids:
            continue
        if rid == 0 and cid != campus_cfg.CID_CORRIDOR:
            continue

        rname = room_name_by_id.get(rid, "1F大厅")
        mesh_name = obj.data.name if obj.data else ""
        # Facing +X in Blender -> rotY = +pi/2 in Three.js (+Z is 0, +X is +pi/2)
        rot_y_three = round(math.pi * 0.5 + float(obj.rotation_euler.z), 3)

        if "StudentDesk" in mesh_name:
            # Desk body collider
            box_d = local_box_to_three_aabb(obj, -0.23, -0.34, 0.23, 0.34)
            colliders.append({**box_d, "name": f"{rname}课桌"})
            # Chair collider (linked to chairId so sitting exempts it)
            chair_idx += 1
            cid_str = f"chair_1f_{chair_idx}"
            box_c = local_box_to_three_aabb(obj, -0.66, -0.19, -0.31, 0.19)
            colliders.append({**box_c, "name": f"{rname}椅子", "chairId": cid_str})
            chairs.append(
                {
                    "id": cid_str,
                    "roomName": rname,
                    "label": f"坐在「{rname}」课桌椅上",
                    "pos": local_pt_to_three(obj, -0.49, 0.0),
                    "standPos": local_pt_to_three(obj, -0.50, 0.52),
                    "rotY": rot_y_three,
                }
            )
        elif "TeacherPodium" in mesh_name:
            # Lectern & chalkboard base collider
            box_p = local_box_to_three_aabb(obj, -1.00, -0.74, 0.16, 0.74)
            colliders.append({**box_p, "name": f"{rname}讲台"})
        elif "Piano" in mesh_name:
            box_pi = local_box_to_three_aabb(obj, -0.52, -0.78, 0.32, 0.78)
            colliders.append({**box_pi, "name": f"{rname}钢琴"})
            chair_idx += 1
            cid_str = f"chair_1f_{chair_idx}"
            box_b = local_box_to_three_aabb(obj, -0.94, -0.36, -0.62, 0.36)
            colliders.append({**box_b, "name": f"{rname}琴凳", "chairId": cid_str})
            chairs.append(
                {
                    "id": cid_str,
                    "roomName": rname,
                    "label": f"坐在「{rname}」钢琴凳上",
                    "pos": local_pt_to_three(obj, -0.78, 0.0),
                    "standPos": local_pt_to_three(obj, -1.25, 0.0),
                    "rotY": rot_y_three,
                }
            )
        elif "OfficeDesk" in mesh_name:
            box_od = local_box_to_three_aabb(obj, -0.40, -0.75, 0.40, 0.75)
            colliders.append({**box_od, "name": f"{rname}办公桌"})
            chair_idx += 1
            cid_str = f"chair_1f_{chair_idx}"
            box_oc = local_box_to_three_aabb(obj, -0.88, -0.25, -0.44, 0.25)
            colliders.append({**box_oc, "name": f"{rname}座椅", "chairId": cid_str})
            chairs.append(
                {
                    "id": cid_str,
                    "roomName": rname,
                    "label": f"坐在「{rname}」座椅上",
                    "pos": local_pt_to_three(obj, -0.66, 0.0),
                    "standPos": local_pt_to_three(obj, -0.66, 0.62),
                    "rotY": rot_y_three,
                }
            )
        else:
            # Generic furniture world bounding box (bookshelves, shoe lockers, conference tables, etc.)
            mw = obj.matrix_world
            corners = [mw @ mathutils.Vector(c) for c in obj.bound_box]
            xs = [p.x for p in corners]
            zs = [-p.y for p in corners]
            colliders.append(
                {
                    "minX": round(min(xs), 3),
                    "maxX": round(max(xs), 3),
                    "minZ": round(min(zs), 3),
                    "maxZ": round(max(zs), 3),
                    "name": f"{rname}家具",
                }
            )

    print(f"[Export] Extracted {len(colliders)} 1F furniture colliders and {len(chairs)} interactive chairs.")
    return colliders, chairs


def export_campus_glb(
    carve_boxes: list[tuple[float, float, float, float, float, float]],
    layout: dict,
) -> tuple[Path, list[dict], list[dict]]:
    blend_path = campus_cfg.BLEND_OUTPUT_PATH
    if not blend_path.exists():
        raise FileNotFoundError(f"Campus blend file not found: {blend_path}")

    bpy.ops.wm.open_mainfile(filepath=str(blend_path))

    for obj in list(bpy.data.objects):
        if obj.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(obj, do_unlink=True)

    furniture_colliders, chairs = extract_1f_furniture_and_chairs(layout)
    converted = convert_all_materials_to_gltf_native()
    carved = carve_openable_1f_door_leaves(carve_boxes)
    print(f"[Export] Converted {converted} materials to glTF PBR textures; carved {carved} static 1F door faces.")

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
    return out_glb, furniture_colliders, chairs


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
    furniture_colliders: list[dict],
    chairs: list[dict],
) -> Path:
    f1 = layout["floors"][1]
    grid: np.ndarray = f1["grid"].astype(np.uint8)
    room_id_grid: np.ndarray = f1["room_id_grid"].astype(np.uint8)
    z1 = campus_cfg.floor_z(1)

    rooms_meta = []
    open_room_ids: list[int] = []
    locked_room_ids: list[int] = []

    for rm in f1["rooms"]:
        is_open = rm["name"] in PHASE1_OPEN_1F_ROOMS
        c0, r0, c1, r1 = rm["bbox"]
        x0, y0, x1, y1 = campus_cfg.bbox_to_world(c0, r0, c1, r1)
        anchor = find_corridor_anchor_near_room(grid, rm["bbox"], z1)
        center = cell_center_three(0.5 * (c0 + c1) - 0.5, 0.5 * (r0 + r1) - 0.5, z1)
        if is_open:
            open_room_ids.append(int(rm["id"]))
        else:
            locked_room_ids.append(int(rm["id"]))
        rooms_meta.append(
            {
                "id": int(rm["id"]),
                "floor": 1,
                "name": rm["name"],
                "category": rm["category"],
                "open": is_open,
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
    default_spawn = room_by_name["一年A班"]["door_anchor"]

    landmarks = []
    for name, label in [
        ("一年A班", "1F 一年A班"),
        ("一年B班", "1F 一年B班"),
        ("影研社", "1F 影研社"),
        ("轻音部", "1F 轻音部"),
        ("音乐教室", "1F 音乐教室"),
        ("图书室_1F", "1F 图书室"),
        ("保健室", "1F 保健室"),
    ]:
        if name in room_by_name:
            landmarks.append({"id": name, "label": label, "pos": room_by_name[name]["door_anchor"]})

    courtyard_cells = np.argwhere(grid == campus_cfg.CID_COURTYARD)
    if len(courtyard_cells) > 0:
        mr = int(np.median(courtyard_cells[:, 0]))
        mc = int(np.median(courtyard_cells[:, 1]))
        landmarks.append({"id": "courtyard", "label": "室外 中庭广场", "pos": cell_center_three(mc, mr, 0.05)})
    pg_c0, pg_r0, pg_c1, pg_r1 = campus_cfg.STANDALONE_SPECS["playground"]["bbox"]
    landmarks.append({"id": "playground", "label": "室外 操场", "pos": cell_center_three(0.5 * (pg_c0 + pg_c1), 0.5 * (pg_r0 + pg_r1), 0.05)})

    meta = {
        "version": "phase3-textured-doors-v1",
        "grid_w": campus_cfg.GRID_W,
        "grid_h": campus_cfg.GRID_H,
        "cell_m": campus_cfg.CELL_M,
        "floor1_y": z1,
        "outdoor_y": 0.0,
        "cell_types": {
            "empty": campus_cfg.CID_EMPTY,
            "orange_l": campus_cfg.CID_ORANGE_L,
            "orange_d": campus_cfg.CID_ORANGE_D,
            "corridor": campus_cfg.CID_CORRIDOR,
            "stair": campus_cfg.CID_STAIR,
            "parking": campus_cfg.CID_PARKING,
            "road": campus_cfg.CID_ROAD,
            "courtyard": campus_cfg.CID_COURTYARD,
        },
        "default_spawn": default_spawn,
        "open_room_ids": open_room_ids,
        "locked_room_ids": locked_room_ids,
        "rooms": rooms_meta,
        "walls": walls_three,
        "doors": doors_meta,
        "furniture_colliders": furniture_colliders,
        "chairs": chairs,
        "landmarks": landmarks,
        "grid_b64": base64.b64encode(grid.tobytes()).decode("ascii"),
        "room_id_grid_b64": base64.b64encode(room_id_grid.tobytes()).decode("ascii"),
    }

    out_meta = CLIENT_ASSETS_DIR / "campus_meta.json"
    out_meta.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    openable_doors = sum(1 for d in doors_meta if d["openable"])
    print(f"[Export] Wrote {out_meta} (walls={len(walls_three)}, doors={len(doors_meta)}, openable={openable_doors})")
    return out_meta


def export_character_catalog() -> Path:
    glb_dir = WORKSPACE / "ysm_characters" / "output" / "glb"
    catalog = []
    for spec in CHARACTER_SPECS:
        glb_name = f"{spec.char_id}.glb"
        if not (glb_dir / glb_name).exists():
            continue
        catalog.append(
            {
                "charId": spec.char_id,
                "name": spec.name_cn,
                "alias": spec.alias,
                "group": spec.group,
                "heightCm": spec.height_cm,
                "defaultExpr": spec.default_expr,
                "hasIllustration": spec.has_illustration,
                "notes": spec.notes,
                "glbUrl": f"/assets/ysm_characters/{glb_name}?v=ysm2",
            }
        )

    SHARED_DIR.mkdir(parents=True, exist_ok=True)
    out_path = SHARED_DIR / "characters.json"
    out_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[Export] Wrote {out_path} ({len(catalog)} YSM characters)")
    return out_path


def main() -> None:
    layout = parse_all_floorplans(save_json=False)
    walls_three, doors_meta, extra = extract_1f_walls_and_doors(layout)
    _, furniture_colliders, chairs = export_campus_glb(extra["carve_boxes"], layout)
    export_campus_meta(layout, walls_three, doors_meta, furniture_colliders, chairs)
    export_character_catalog()
    print("[Export] Campus shading + wall/door/furniture collision export complete!")


if __name__ == "__main__":
    main()
