"""Authentic Original-Proportion YSM (Yes Steve Model / Bedrock 1.12.0) geometry builder.

Crafted directly from official `builtin/default`, `End-夜影`, and `爱丽丝-女仆`:
  - Authentic original YSM proportions (40.5 Bedrock units, ~5.7 heads tall):
      * Head:      7.0 x 7.0 x 7.0  (y = 33.05 .. 40.05)
      * Neck:      2.4 x 1.8 x 2.4  (y = 31.85 .. 33.65)
      * UpperBody: 7.2 x 11.5 x 4.2 (y = 20.60 .. 32.10)
      * Arms:      3.0 upper / 2.75 forearm (y = 18.6 .. 31.2)
      * Legs:      3.45 thigh / 3.20 calf / 3.55 shoe (y = 0.0 .. 21.15)
      * Skirt:     Flared A-line pleated skirt (y = 10.6 .. 21.8)
  - Authentic YSM Head & Face Craft:
      * Low-set big jewel-like rectangular anime eyes (y = 34.05 .. 35.95, 1.90 tall!)
      * Bold protruding 3D Eyelid lash cubes (0.35 deep)
      * Clean Neutral face (NO drawn mouth/nose); minimalist cute 3D expression overlays
        including happy `^ ^` smiling eyes, sparkling tears, and comic anger mark!
      * Sculpted multi-cube stepped 3D hair (rounded stepped crown + 6 individual angled
        3D bangs strands + layered cheek locks + multi-column tapered 3D back hair strands
        + true 2-sided & tucked 3D inner-dye layer!).
"""

from __future__ import annotations
import json
import os
from typing import Any

from .specs import YSMCharSpec
from .atlas_painter import ATLAS_REGIONS, TEX_W, TEX_H, paint_character_atlas

# Authentic Original YSM nominal height (matches builtin/default & ysm_prototype!)
NOMINAL_HEIGHT_UNITS = 40.5


# =============================================================================
# Bedrock 1.12.0 Cube & Bone Helpers
# =============================================================================
def _uv_face(region_key: str, flip_u: bool = False, flip_v: bool = False) -> dict[str, Any]:
    x, y, w, h = ATLAS_REGIONS[region_key]
    u0 = x + (w if flip_u else 0)
    v0 = y + (h if flip_v else 0)
    uw = -w if flip_u else w
    vh = -h if flip_v else h
    return {"uv": [u0, v0], "uv_size": [uw, vh]}


def make_cube(
    origin: tuple[float, float, float],
    size: tuple[float, float, float],
    faces: str | dict[str, str],
    pivot: tuple[float, float, float] | None = None,
    rotation: tuple[float, float, float] | None = None,
    inflate: float = 0.0,
) -> dict[str, Any]:
    if isinstance(faces, str):
        uv_dict = {f: _uv_face(faces) for f in ("north", "south", "east", "west", "up", "down")}
    else:
        default_key = faces.get("default", next(iter(faces.values())))
        uv_dict = {}
        for f in ("north", "south", "east", "west", "up", "down"):
            rk = faces.get(f, default_key)
            if rk is not None:
                uv_dict[f] = _uv_face(rk)

    c: dict[str, Any] = {
        "origin": [round(origin[0], 4), round(origin[1], 4), round(origin[2], 4)],
        "size": [round(size[0], 4), round(size[1], 4), round(size[2], 4)],
        "uv": uv_dict,
    }
    if pivot is not None:
        c["pivot"] = [round(pivot[0], 4), round(pivot[1], 4), round(pivot[2], 4)]
    if rotation is not None:
        c["rotation"] = [round(rotation[0], 4), round(rotation[1], 4), round(rotation[2], 4)]
    if inflate != 0.0:
        c["inflate"] = round(inflate, 4)
    return c


def make_bone(
    name: str,
    parent: str | None,
    pivot: tuple[float, float, float],
    cubes: list[dict[str, Any]] | None = None,
    rotation: tuple[float, float, float] | None = None,
) -> dict[str, Any]:
    b: dict[str, Any] = {
        "name": name,
        "pivot": [round(pivot[0], 4), round(pivot[1], 4), round(pivot[2], 4)],
    }
    if parent is not None:
        b["parent"] = parent
    if rotation is not None:
        b["rotation"] = [round(rotation[0], 4), round(rotation[1], 4), round(rotation[2], 4)]
    if cubes:
        b["cubes"] = cubes
    return b


# =============================================================================
# Sculpted Multi-Cube 3D YSM Hair Builder (Inspired by default / End-夜影 / 爱丽丝)
# Head sits at x=[-3.5..+3.5], y=[33.05..40.05], z=[-3.5..+3.5]
# =============================================================================
def _faces_2sided(spec: YSMCharSpec, outer_key: str, inner_facing: str = "north") -> dict[str, str]:
    if spec.hair_inner_color is None:
        return {"default": outer_key}
    d = {"default": outer_key}
    d[inner_facing] = "hair_inner"
    d["down"] = "hair_inner"
    return d


def _build_hair_bones(spec: YSMCharSpec) -> list[dict[str, Any]]:
    bones: list[dict[str, Any]] = []
    style = spec.hair_style
    has_inner = spec.hair_inner_color is not None
    has_tip = spec.hair_tip_color is not None
    has_split = spec.hair_split_color is not None

    # Special case: 九部幸子 kraft paper bag with torn eye holes!
    if "paper_bag_eyeholes" in spec.accessories:
        bag_cubes = [
            make_cube(
                (-4.2, 32.3, -4.2), (8.4, 8.8, 8.4),
                {
                    "north": "paper_bag_front",
                    "south": "paper_bag_back",
                    "east": "paper_bag_side",
                    "west": "paper_bag_side",
                    "up": "paper_bag_top",
                    "down": "paper_bag_top",
                },
            ),
            make_cube((-4.1, 40.9, -0.35), (8.2, 0.55, 0.7), "paper_bag_top"),
        ]
        bones.append(make_bone("Hair", "Head", (0, 36.8, 0), bag_cubes))
        bones.append(make_bone("front_h1", "Hair", (0, 39.2, -3.6)))
        bones.append(make_bone("corner_h1", "Hair", (0, 38.0, -2.5)))
        bones.append(make_bone("FLongHair", "Hair", (0, 34.5, 3.4)))
        bones.append(make_bone("MLongHair", "FLongHair", (0, 29.0, 3.5)))
        bones.append(make_bone("LongHair", "MLongHair", (0, 24.0, 3.5)))
        return bones

    # 1) Rounded Stepped 3D Crown Cap (soft dome silhouette, NOT a flat square brick!)
    crown: list[dict[str, Any]] = []
    if has_split:
        # Tier 1 main crown wrap + Tier 2 rounded top step
        crown.append(make_cube((-3.85, 39.25, -3.85), (3.85, 1.05, 7.75), "hair_crown"))
        crown.append(make_cube((0.0, 39.25, -3.85), (3.85, 1.05, 7.75), "hair_crown_split"))
        crown.append(make_cube((-2.95, 40.25, -2.95), (2.95, 0.65, 6.00), "hair_crown"))
        crown.append(make_cube((0.0, 40.25, -2.95), (2.95, 0.65, 6.00), "hair_crown_split"))
        # Back upper shell + side temple cushions
        crown.append(make_cube((-3.85, 33.85, 2.85), (3.85, 5.55, 1.15), "hair_outer"))
        crown.append(make_cube((0.0, 33.85, 2.85), (3.85, 5.55, 1.15), "hair_split"))
        crown.append(make_cube((-4.05, 34.85, -1.75), (0.85, 4.65, 5.35), "hair_outer"))
        crown.append(make_cube((3.20, 34.85, -1.75), (0.85, 4.65, 5.35), "hair_split"))
    else:
        cw = 8.40 if style == "jellyfish_bob" else (8.05 if style == "fluffy_wavy_bob" else 7.75)
        # Main crown tier
        crown.append(make_cube((-cw / 2, 39.25, -3.85), (cw, 1.05, 7.75), "hair_crown"))
        # Soft rounded top step (classic YSM rounded-blocky dome like default & End-夜影!)
        crown.append(make_cube((-3.05, 40.25, -3.05), (6.10, 0.65, 6.15), "hair_crown"))
        # Upper back-head wrap
        crown.append(make_cube((-3.85, 33.85, 2.85), (7.70, 5.55, 1.25), "hair_outer"))
        # Soft side temple volume wraps
        sw_x = 4.18 if style in ("jellyfish_bob", "fluffy_wavy_bob") else 4.02
        crown.append(make_cube((-sw_x, 34.65, -1.75), (0.88, 4.85, 5.55), "hair_outer"))
        crown.append(make_cube((sw_x - 0.88, 34.65, -1.75), (0.88, 4.85, 5.55), "hair_outer"))

    # Jellyfish dome canopy puff (橘海月)
    if style == "jellyfish_bob":
        crown.append(make_cube((-4.55, 35.65, -3.45), (9.10, 3.65, 7.60), "hair_outer"))
        crown.append(make_cube((-4.20, 34.45, -3.15), (8.40, 1.35, 7.00), "hair_outer"))

    # Ahoge / Cowlicks (sculpted multi-cube!)
    if spec.ahoge:
        ah = "hair_outer"
        if spec.ahoge_style == "twin_right":
            crown.append(make_cube((-5.4, 37.6, -0.4), (1.7, 0.55, 0.55), ah, pivot=(-3.8, 37.8, -0.1), rotation=(0, 0, -24)))
            crown.append(make_cube((-5.1, 36.4, 0.1), (1.5, 0.50, 0.50), ah, pivot=(-3.8, 36.6, 0.3), rotation=(0, 0, 18)))
        elif spec.ahoge_style == "loop":
            crown.append(make_cube((-0.78, 40.8, -0.35), (0.45, 1.45, 0.45), ah, pivot=(-0.5, 40.8, -0.1), rotation=(0, 0, -22)))
            crown.append(make_cube((0.33, 40.8, -0.35), (0.45, 1.45, 0.45), ah, pivot=(0.5, 40.8, -0.1), rotation=(0, 0, 22)))
            crown.append(make_cube((-0.68, 42.05, -0.35), (1.36, 0.42, 0.45), ah))
        else:
            crown.append(make_cube((-0.30, 40.8, -0.40), (0.60, 1.55, 0.55), ah, pivot=(0.0, 40.8, -0.1), rotation=(12, 0, -16)))
            crown.append(make_cube((-0.98, 41.95, -0.50), (1.18, 0.50, 0.50), ah, pivot=(-0.3, 42.1, -0.2), rotation=(8, 0, 22)))

    bones.append(make_bone("Hair", "Head", (0, 37.2, 0), crown))

    # 2) Sculpted Multi-Strand 3D Bangs (`front_h1`) — inspired by default, End-夜影 & 爱丽丝!
    # 6 staggered overlapping 3D hair strand cubes framing the forehead & brow above the low-set eyes (y=36.0..39.8)!
    bangs: list[dict[str, Any]] = []
    bstyle = spec.bangs
    # Strand layout: list of (x_center, width, bottom_y, z_depth_offset, rz_deg, rx_deg)
    if bstyle == "m_bangs":
        strands = [
            (-3.05, 1.35, 36.05, -0.10, -5.0, -5.0),
            (-1.85, 1.25, 36.75, -0.18, -3.0, -7.0),
            (-0.62, 1.18, 36.35, -0.24,  4.0, -9.0),
            ( 0.58, 1.18, 36.25, -0.22, -4.0, -8.5),
            ( 1.85, 1.25, 36.80, -0.18,  3.0, -7.0),
            ( 3.05, 1.35, 36.05, -0.10,  5.0, -5.0),
        ]
    elif bstyle == "curtain":
        # Parted center sweeping diagonally down past temples (like 爱丽丝-女仆!)
        strands = [
            (-3.05, 1.45, 35.65, -0.12, -12.0, -6.0),
            (-1.90, 1.35, 36.35, -0.20, -16.0, -8.0),
            (-0.85, 1.10, 37.35, -0.22, -20.0, -8.0),
            ( 0.85, 1.10, 37.35, -0.22,  20.0, -8.0),
            ( 1.90, 1.35, 36.35, -0.20,  16.0, -8.0),
            ( 3.05, 1.45, 35.65, -0.12,  12.0, -6.0),
        ]
    elif bstyle == "side_sweep":
        strands = [
            (-3.05, 1.40, 36.85, -0.12, -8.0, -6.0),
            (-1.85, 1.30, 36.60, -0.20, -10.0, -8.0),
            (-0.60, 1.30, 36.25, -0.24, -12.0, -9.0),
            ( 0.65, 1.30, 36.00, -0.22, -9.0, -8.0),
            ( 1.90, 1.30, 35.85, -0.18, -5.0, -7.0),
            ( 3.05, 1.40, 35.65, -0.10,  4.0, -5.0),
        ]
    elif bstyle == "asym":
        strands = [
            (-3.05, 1.35, 35.80, -0.12, -6.0, -6.0),
            (-1.85, 1.30, 36.10, -0.22, -4.0, -8.0),
            (-0.62, 1.22, 36.45, -0.24,  6.0, -9.0),
            ( 0.62, 1.25, 36.15, -0.20,  4.0, -7.5),
            ( 1.85, 1.28, 36.70, -0.16,  8.0, -7.0),
            ( 3.05, 1.35, 36.00, -0.10,  6.0, -5.0),
        ]
    elif bstyle == "hime":
        # Crisp neat straight hime fringe
        strands = [
            (-3.00, 1.45, 36.15, -0.12,  0.0, -6.0),
            (-1.80, 1.30, 36.22, -0.18,  0.0, -7.0),
            (-0.60, 1.28, 36.20, -0.20,  0.0, -7.5),
            ( 0.60, 1.28, 36.20, -0.20,  0.0, -7.5),
            ( 1.80, 1.30, 36.22, -0.18,  0.0, -7.0),
            ( 3.00, 1.45, 36.15, -0.12,  0.0, -6.0),
        ]
    else:
        # Classic wispy anime bangs (soft staggered locks like default & End-夜影!)
        strands = [
            (-3.05, 1.38, 36.00, -0.12, -4.0, -6.0),
            (-1.85, 1.26, 36.35, -0.20, -2.0, -7.5),
            (-0.62, 1.24, 36.10, -0.24,  2.5, -8.5),
            ( 0.62, 1.24, 36.30, -0.22, -2.5, -8.0),
            ( 1.85, 1.26, 36.25, -0.20,  2.0, -7.5),
            ( 3.05, 1.38, 36.00, -0.12,  4.0, -6.0),
        ]

    for xc, sw, y_bot, z_off, rz, rx in strands:
        tile = "hair_split" if (has_split and xc > 0) else "hair_outer"
        sh = 39.65 - y_bot
        bangs.append(make_cube(
            (xc - sw / 2, y_bot, -3.92 + z_off), (sw, sh, 0.62),
            tile, pivot=(xc, 39.65, -3.65), rotation=(rx, 0, rz),
        ))
    # Subtle soft upper-brow backing strip so no forehead gap between angled strands
    if has_split:
        bangs.append(make_cube((-3.55, 37.85, -3.72), (3.55, 1.85, 0.38), "hair_outer"))
        bangs.append(make_cube((0.0, 37.85, -3.72), (3.55, 1.85, 0.38), "hair_split"))
    else:
        bangs.append(make_cube((-3.55, 37.85, -3.72), (7.10, 1.85, 0.38), "hair_outer"))

    bones.append(make_bone("front_h1", "Hair", (0, 39.5, -3.6), bangs))

    # 3) Sculpted Face-Framing Side Locks & Ear Curtains (`corner_h1`) + TRUE 3D Inner Dye!
    if style in ("waist_long", "wavy_long", "mid_back"):
        lock_h = 9.2
    elif style == "hime_cut":
        lock_h = 6.3
    elif style in ("shoulder_long", "shoulder_bob", "inward_bob", "fluffy_wavy_bob", "side_braid"):
        lock_h = 7.5
    elif style in ("high_ponytail", "mid_ponytail", "twintails_long"):
        lock_h = 6.6
    elif style == "low_bun":
        lock_h = 7.8
    else:
        lock_h = 5.6

    lock_y0 = 38.4 - lock_h
    r_tile = "hair_streak" if (spec.hair_streak_color and spec.hair_streak_side == "right") else ("hair_tip" if has_split else ("hair_tip" if (has_tip and style == "wavy_long") else "hair_outer"))
    l_tile = "hair_streak" if (spec.hair_streak_color and spec.hair_streak_side == "left") else ("hair_split" if has_split else ("hair_tip" if (has_tip and style == "wavy_long") else "hair_outer"))

    tilt_z = 9.0 if style == "inward_bob" else (-14.0 if spec.hair_tip_flip else (1.5 if style == "low_bun" else 3.0))
    lock_w = 1.48 if style == "hime_cut" else (1.36 if style == "fluffy_wavy_bob" else (0.96 if style == "low_bun" else 1.22))

    corner: list[dict[str, Any]] = [
        # Front cheek-framing locks (upper + tapered lower tip segment like End-夜影!)
        make_cube(
            (-4.08, lock_y0 + lock_h * 0.32, -3.65), (lock_w, lock_h * 0.68, 1.38),
            {"default": r_tile, "east": "hair_inner", "down": "hair_inner"} if has_inner else r_tile,
            pivot=(-3.75, 38.4, -2.95), rotation=(-4.0, 0, -tilt_z * 0.7),
        ),
        make_cube(
            (-4.02, lock_y0, -3.55), (lock_w * 0.82, lock_h * 0.38, 1.15),
            {"default": r_tile, "east": "hair_inner", "down": "hair_inner"} if has_inner else r_tile,
            pivot=(-3.70, lock_y0 + lock_h * 0.35, -2.95), rotation=(-2.0, 0, -tilt_z * 1.15),
        ),
        make_cube(
            (4.08 - lock_w, lock_y0 + lock_h * 0.32, -3.65), (lock_w, lock_h * 0.68, 1.38),
            {"default": l_tile, "west": "hair_inner", "down": "hair_inner"} if has_inner else l_tile,
            pivot=(3.75, 38.4, -2.95), rotation=(-4.0, 0, tilt_z * 0.7),
        ),
        make_cube(
            (4.02 - lock_w * 0.82, lock_y0, -3.55), (lock_w * 0.82, lock_h * 0.38, 1.15),
            {"default": l_tile, "west": "hair_inner", "down": "hair_inner"} if has_inner else l_tile,
            pivot=(3.70, lock_y0 + lock_h * 0.35, -2.95), rotation=(-2.0, 0, tilt_z * 1.15),
        ),
    ]

    # Mid-side volumetric ear curtains (layered in 2 stepped strands per side!)
    if style == "low_bun":
        curt_h = 4.0
    else:
        curt_h = lock_h + (0.9 if style in ("shoulder_long", "inward_bob", "shoulder_bob", "wavy_long", "fluffy_wavy_bob") else 0.0)
    curt_y0 = 37.8 - curt_h
    curt_tilt = 12.0 if style == "inward_bob" else (-15.0 if spec.hair_tip_flip else -3.0)
    for z_seg, d_seg, extra_h in [(-2.05, 1.95, 0.0), (-0.15, 2.05, 0.45)]:
        corner.append(make_cube(
            (-4.26, curt_y0 - extra_h, z_seg), (1.15, curt_h + extra_h, d_seg),
            {"default": r_tile, "east": "hair_inner", "north": "hair_inner", "down": "hair_inner"} if has_inner else r_tile,
            pivot=(-3.9, 37.8, z_seg + d_seg / 2), rotation=(0, 0, -curt_tilt),
        ))
        corner.append(make_cube(
            (4.26 - 1.15, curt_y0 - extra_h, z_seg), (1.15, curt_h + extra_h, d_seg),
            {"default": l_tile, "west": "hair_inner", "north": "hair_inner", "down": "hair_inner"} if has_inner else l_tile,
            pivot=(3.9, 37.8, z_seg + d_seg / 2), rotation=(0, 0, curt_tilt),
        ))

    # TRUE 3D INNER-DYE LAYER (tucked right inside outer side locks framing the jaw & neck!)
    if has_inner:
        ih = curt_h - 0.5
        iy0 = 36.6 - ih
        corner.append(make_cube(
            (-3.48, iy0, -1.45), (1.08, ih, 3.25), "hair_inner",
            pivot=(-3.1, 36.6, 0.1), rotation=(0, 0, -(curt_tilt + 4.0)),
        ))
        corner.append(make_cube(
            (2.40, iy0, -1.45), (1.08, ih, 3.25), "hair_inner",
            pivot=(3.1, 36.6, 0.1), rotation=(0, 0, (curt_tilt + 4.0)),
        ))
        corner.append(make_cube((-2.85, iy0 - 0.15, 1.40), (5.70, ih * 0.72, 1.25), "hair_inner"))

    bones.append(make_bone("corner_h1", "Hair", (0, 38.2, -2.2), corner))

    # 4) Sculpted Multi-Column Back Hair Chain (`FLongHair` -> `MLongHair` -> `LongHair`)!
    # Built from 4 staggered columns (outer-L, mid-L, mid-R, outer-R) so back silhouettes look lush & layered!
    f_cubes: list[dict[str, Any]] = []
    m_cubes: list[dict[str, Any]] = []
    l_cubes: list[dict[str, Any]] = []

    def add_sculpted_row(target: list, y_top: float, h: float, z0: float, depth: float, width: float,
                         tile_r: str, tile_l: str, rx_base: float = 3.0, flare_side: float = 0.0):
        # Split into 4 overlapping organic 3D hair columns with slight staggered bottom tips!
        cols = [
            (-width * 0.50, width * 0.27, -0.35, -flare_side),
            (-width * 0.25, width * 0.26,  0.15, -flare_side * 0.3),
            (-width * 0.01, width * 0.26,  0.15,  flare_side * 0.3),
            ( width * 0.23, width * 0.27, -0.35,  flare_side),
        ]
        for idx, (cx0, cw, dh, rz) in enumerate(cols):
            tk = tile_l if (has_split and idx >= 2) else tile_r
            faces = _faces_2sided(spec, tk, "north") if (has_inner and not has_split) else tk
            ch = h + dh
            target.append(make_cube(
                (cx0, y_top - ch, z0 + (0.12 if idx in (1, 2) else 0.0)), (cw, ch, depth),
                faces, pivot=(cx0 + cw / 2, y_top, z0 + depth / 2), rotation=(rx_base, 0, rz),
            ))

    if style in ("waist_long", "hime_cut"):
        tip_k = "hair_tip" if has_tip else "hair_outer"
        add_sculpted_row(f_cubes, 34.6, 6.2, 2.35, 1.85, 8.20, "hair_outer", "hair_split", rx_base=3.0, flare_side=2.0)
        add_sculpted_row(m_cubes, 28.6, 6.5, 2.55, 1.75, 8.65, "hair_outer", "hair_split", rx_base=5.0, flare_side=4.0)
        add_sculpted_row(l_cubes, 22.4, 6.2, 2.80, 1.55, 9.00, tip_k, "hair_split", rx_base=6.5, flare_side=5.5)

    elif style in ("wavy_long", "mid_back", "jellyfish_bob"):
        tip_k = "hair_tip" if has_tip else "hair_outer"
        w1 = 8.45 if style == "wavy_long" else (7.10 if style == "jellyfish_bob" else 8.10)
        w2 = 9.05 if style == "wavy_long" else (7.35 if style == "jellyfish_bob" else 8.55)
        fl = 6.5 if style == "wavy_long" else 2.5
        add_sculpted_row(f_cubes, 34.6, 6.3, 2.35, 1.80, w1, "hair_outer", "hair_split", rx_base=3.5, flare_side=fl * 0.5)
        add_sculpted_row(m_cubes, 28.5, 6.4, 2.60, 1.65, w2, tip_k, "hair_split", rx_base=7.5 if style == "wavy_long" else 4.0, flare_side=fl)

    elif style in ("shoulder_long", "shoulder_bob", "inward_bob", "fluffy_wavy_bob", "side_braid"):
        bh = 7.4 if style in ("shoulder_long", "side_braid") else 5.8
        bw = 8.60 if style == "fluffy_wavy_bob" else 8.15
        rx_b = -12.0 if style == "inward_bob" else (7.5 if style == "fluffy_wavy_bob" else 3.0)
        add_sculpted_row(f_cubes, 34.8, bh, 2.25, 1.95, bw, "hair_outer", "hair_split", rx_base=rx_b, flare_side=5.0 if style == "fluffy_wavy_bob" else 0.0)
        if style == "fluffy_wavy_bob":
            f_cubes.append(make_cube((-4.75, 29.8, -0.5), (1.35, 5.2, 4.1), "hair_outer", pivot=(-4.0, 34.6, 1.5), rotation=(0, 0, -11)))
            f_cubes.append(make_cube((3.40, 29.8, -0.5), (1.35, 5.2, 4.1), "hair_outer", pivot=(4.0, 34.6, 1.5), rotation=(0, 0, 11)))

    else:
        nh = 3.6 if style in ("short_bob", "short_fluffy", "side_tail_left") else 2.6
        add_sculpted_row(f_cubes, 34.8, nh, 2.30, 1.65, 7.80, "hair_outer", "hair_split", rx_base=-8.0)
        if spec.hair_tip_flip:
            f_cubes.append(make_cube((-4.65, 32.0, 0.8), (1.40, 3.4, 2.2), "hair_outer", pivot=(-3.8, 35.0, 1.8), rotation=(0, 0, -22)))
            f_cubes.append(make_cube((3.25, 32.0, 0.8), (1.40, 3.4, 2.2), "hair_outer", pivot=(3.8, 35.0, 1.8), rotation=(0, 0, 22)))

    bones.append(make_bone("FLongHair", "Hair", (0, 34.6, 3.1), f_cubes))
    bones.append(make_bone("MLongHair", "FLongHair", (0, 28.6, 3.2), m_cubes))
    bones.append(make_bone("LongHair", "MLongHair", (0, 22.4, 3.3), l_cubes))

    # 5) Articulated Ponytails / Twintails / Side-Tail / Side-Braid
    if style == "twintails_long":
        tie_col = "acc_pink" if spec.hair_inner_color else "acc_red"
        for side_name, sx in [("TailRight", -1.0), ("TailLeft", 1.0)]:
            px = sx * 4.05
            tcubes = [
                make_cube((px - 0.58, 37.2, 0.5), (1.16, 0.90, 1.16), tie_col),
                make_cube((px + (0.0 if sx > 0 else -2.00), 30.6, 0.4), (2.00, 7.0, 2.00), "hair_outer", pivot=(px, 37.6, 1.2), rotation=(5, 0, sx * 13)),
                make_cube((px + (0.60 if sx > 0 else -2.45), 23.4, 0.65), (1.85, 7.6, 1.75), "hair_tip" if has_tip else "hair_outer", pivot=(px + sx * 1.1, 30.8, 1.3), rotation=(4, 0, sx * 6)),
            ]
            if has_inner:
                tcubes.append(make_cube((px + (0.28 if sx > 0 else -1.20), 23.6, 0.35), (0.92, 13.4, 0.92), "hair_inner", pivot=(px, 37.4, 1.1), rotation=(4, 0, sx * 9)))
            bones.append(make_bone(side_name, "Hair", (px, 37.6, 1.2), tcubes))

    elif style in ("high_ponytail", "mid_ponytail"):
        py = 38.2 if style == "high_ponytail" else 35.4
        tail_tile = "hair_tip" if has_tip else "hair_outer"
        pt_cubes = [
            make_cube((-0.90, py - 0.5, 3.65), (1.80, 1.05, 1.15), "acc_black"),
            make_cube((-1.80, py - 6.6, 4.20), (3.60, 7.0, 2.40), "hair_outer", pivot=(0, py, 4.2), rotation=(18, 0, 0)),
            make_cube((-1.95, py - 13.0, 5.25), (3.90, 7.0, 2.10), tail_tile, pivot=(0, py - 6.4, 5.6), rotation=(8, 0, 0)),
        ]
        bones.append(make_bone("PonyTail", "Hair", (0, py, 4.1), pt_cubes))

    elif style == "low_bun":
        # Loose sculpted low chignon bun at the nape of the neck (上原遥)
        bun_cubes = [
            # Gathered base knot at nape
            make_cube((-1.65, 33.90, 3.35), (3.30, 2.30, 1.40), "hair_outer"),
            # Main rounded bun core
            make_cube((-2.15, 33.45, 3.85), (4.30, 2.95, 1.85), "hair_outer", pivot=(0, 34.9, 4.6), rotation=(6, 0, 0)),
            # Stepped rounded outer dome layer
            make_cube((-1.55, 33.95, 5.20), (3.10, 2.05, 0.85), "hair_outer", pivot=(0, 34.9, 5.4), rotation=(6, 0, 0)),
            # Soft twisted top/bottom volume wraps
            make_cube((-1.70, 36.15, 4.10), (3.40, 0.65, 1.20), "hair_outer"),
            make_cube((-1.60, 33.05, 4.05), (3.20, 0.55, 1.25), "hair_outer"),
            # Subtle loose wispy nape tufts under the bun
            make_cube((-1.35, 32.15, 3.55), (0.65, 1.25, 0.65), "hair_outer", pivot=(-1.0, 33.3, 3.8), rotation=(12, 0, -14)),
            make_cube((0.75, 32.25, 3.60), (0.65, 1.15, 0.65), "hair_outer", pivot=(1.0, 33.3, 3.8), rotation=(14, 0, 16)),
        ]
        bones.append(make_bone("LowBun", "Hair", (0, 34.8, 4.1), bun_cubes))

    elif style == "side_tail_left":
        bones.append(make_bone("SideTail", "Hair", (4.1, 37.4, -0.1), [
            make_cube((3.95, 29.0, -0.6), (1.10, 8.6, 1.18), "hair_outer", pivot=(4.1, 37.4, -0.1), rotation=(0, 0, 10)),
        ]))

    elif style == "side_braid":
        br_cubes = []
        for idx in range(5):
            by = 34.0 - idx * 1.90
            bx = 3.45 + (0.18 if idx % 2 == 0 else -0.18)
            br_cubes.append(make_cube((bx - 0.68, by - 1.75, -2.65), (1.36, 2.00, 1.28), "hair_outer"))
        br_cubes.append(make_cube((2.95, 23.0, -2.55), (1.05, 1.85, 1.05), "hair_outer"))
        br_cubes.append(make_cube((2.35, 24.6, -2.85), (2.20, 0.78, 0.58), "acc_red"))
        br_cubes.append(make_cube((2.82, 23.6, -2.85), (0.48, 1.2, 0.36), "acc_red", pivot=(3.05, 24.7, -2.7), rotation=(0, 0, -16)))
        br_cubes.append(make_cube((3.60, 23.6, -2.85), (0.48, 1.2, 0.36), "acc_red", pivot=(3.82, 24.7, -2.7), rotation=(0, 0, 16)))
        bones.append(make_bone("SideBraid", "Hair", (3.4, 34.3, -2.0), br_cubes))

    return bones


# =============================================================================
# Accessories Builder (Calibrated to 40.5u YSM Head y=33.05..40.05!)
# =============================================================================
def _build_accessory_bones(spec: YSMCharSpec) -> list[dict[str, Any]]:
    head_acc: list[dict[str, Any]] = []
    torso_acc: list[dict[str, Any]] = []
    ribbon_bones: list[dict[str, Any]] = []

    for acc in spec.accessories:
        if acc.startswith("glasses_"):
            # Aligned directly over authentic low-set YSM eyes (y = 33.95 .. 35.85)!
            lw, lh = 2.25, 1.72
            if "round" in acc:
                lw, lh = 2.10, 1.82
            head_acc.append(make_cube((-2.98, 34.05, -3.96), (lw, lh, 0.14), {"north": "glasses_lens", "south": "glasses_lens", "default": "glasses_frame"}))
            head_acc.append(make_cube((2.98 - lw, 34.05, -3.96), (lw, lh, 0.14), {"north": "glasses_lens", "south": "glasses_lens", "default": "glasses_frame"}))
            head_acc.append(make_cube((-0.85, 35.05, -3.96), (1.70, 0.24, 0.14), "glasses_frame"))
            if acc == "glasses_double_bridge":
                head_acc.append(make_cube((-0.85, 35.55, -3.96), (1.70, 0.22, 0.14), "glasses_frame"))
            head_acc.append(make_cube((-3.68, 35.10, -3.96), (0.18, 0.24, 3.85), "glasses_frame"))
            head_acc.append(make_cube((3.50, 35.10, -3.96), (0.18, 0.24, 3.85), "glasses_frame"))

        elif acc == "clip_white_bird_l":
            head_acc.append(make_cube((3.55, 37.45, -1.65), (1.50, 1.18, 0.24), {"north": "acc_bird_white", "south": "acc_bird_white", "default": "acc_white"}))

        elif acc == "clip_bronze_bird_l":
            head_acc.append(make_cube((2.75, 37.35, -4.18), (1.50, 1.15, 0.24), {"north": "acc_bird_bronze", "south": "acc_bird_bronze", "default": "acc_bronze"}, pivot=(3.4, 37.8, -4.0), rotation=(0, -18, 12)))

        elif acc == "clip_bandaid_both":
            head_acc.append(make_cube((-4.35, 37.65, -3.15), (1.55, 0.65, 0.36), "acc_bandaid", pivot=(-3.6, 37.9, -2.9), rotation=(0, 22, -24)))
            head_acc.append(make_cube((2.80, 37.65, -3.15), (1.55, 0.65, 0.36), "acc_bandaid", pivot=(3.6, 37.9, -2.9), rotation=(0, -22, 24)))

        elif acc == "clip_stars_silver":
            head_acc.append(make_cube((1.55, 37.95, -4.22), (1.02, 1.02, 0.20), {"north": "acc_star_silver", "south": "acc_star_silver", "default": "acc_silver"}))
            head_acc.append(make_cube((2.50, 37.25, -4.18), (0.90, 0.90, 0.20), {"north": "acc_star_silver", "south": "acc_star_silver", "default": "acc_silver"}))

        elif acc == "clips_two_black_l":
            head_acc.append(make_cube((2.20, 37.85, -4.22), (1.42, 0.26, 0.22), "acc_black", pivot=(2.9, 37.9, -4.0), rotation=(0, 0, -12)))
            head_acc.append(make_cube((2.30, 37.40, -4.22), (1.42, 0.26, 0.22), "acc_black", pivot=(2.9, 37.5, -4.0), rotation=(0, 0, -12)))

        elif acc == "clip_white_leaf_l":
            head_acc.append(make_cube((3.00, 37.65, -3.75), (1.95, 1.40, 0.26), {"north": "acc_leaf_white", "south": "acc_leaf_white", "default": "acc_white"}, pivot=(3.4, 37.8, -3.6), rotation=(0, -18, 28)))

        elif acc == "clip_snowflake_l":
            head_acc.append(make_cube((2.20, 37.65, -4.22), (1.12, 1.12, 0.20), {"north": "acc_snowflake", "south": "acc_snowflake", "default": "acc_silver"}))

        elif acc == "earring_silver_rect_r":
            head_acc.append(make_cube((-3.98, 34.15, -0.35), (0.30, 1.20, 0.48), "acc_silver"))

        elif acc == "earring_diamond_r":
            head_acc.append(make_cube((-3.98, 34.45, -0.30), (0.38, 0.58, 0.58), "acc_silver", pivot=(-3.8, 34.7, 0.0), rotation=(45, 0, 0)))

        elif acc == "earpiece_lime_r":
            head_acc.append(make_cube((-4.15, 35.15, -0.65), (0.68, 1.08, 0.98), "acc_lime"))

        elif acc == "necklace_green_leaf":
            torso_acc.append(make_cube((-0.42, 30.65, -2.28), (0.84, 1.00, 0.24), "acc_emerald"))
            torso_acc.append(make_cube((-1.45, 31.60, -2.22), (2.90, 0.18, 0.18), "acc_silver"))

        elif acc == "long_white_ribbons":
            for rname, rx in [("RibbonRight", -4.15), ("RibbonLeft", 3.60)]:
                rc = [make_cube((rx, 15.5, 1.15), (0.58, 20.5, 0.14), "acc_ribbon", pivot=(rx + 0.25, 36.0, 1.2), rotation=(4, 0, -3 if rx < 0 else 3))]
                ribbon_bones.append(make_bone(rname, "Hair", (rx + 0.25, 36.0, 1.2), rc))

    out: list[dict[str, Any]] = []
    if head_acc:
        out.append(make_bone("HeadAccessories", "Head", (0, 36.8, 0), head_acc))
    if torso_acc:
        out.append(make_bone("TorsoAccessories", "UpperBody", (0, 30.5, -2.1), torso_acc))
    out.extend(ribbon_bones)
    return out


# =============================================================================
# Dustie Robot Mascot Builder
# =============================================================================
def _build_dustie_geometry() -> dict[str, Any]:
    body_cubes = [
        make_cube((-6.0, 0.4, -4.4), (12.0, 2.5, 8.8), {"up": "dustie_top", "down": "dustie_bottom", "default": "dustie_side"}),
        make_cube((-4.4, 0.4, -6.0), (8.8, 2.5, 12.0), {"up": "dustie_top", "down": "dustie_bottom", "default": "dustie_side"}),
        make_cube((-2.2, 2.9, -2.2), (4.4, 0.9, 4.4), {"up": "dustie_top", "default": "dustie_side"}),
        make_cube((-3.5, 0.6, -6.2), (7.0, 1.2, 0.4), "acc_black"),
        make_cube((-7.4, 0.3, -4.8), (1.8, 0.25, 0.45), "acc_silver", pivot=(-5.6, 0.4, -4.6), rotation=(0, 24, 0)),
        make_cube((5.6, 0.3, -4.8), (1.8, 0.25, 0.45), "acc_silver", pivot=(5.6, 0.4, -4.6), rotation=(0, -24, 0)),
        make_cube((-4.2, 0.0, -0.8), (1.2, 0.5, 1.6), "acc_black"),
        make_cube((3.0, 0.0, -0.8), (1.2, 0.5, 1.6), "acc_black"),
    ]
    bones = [
        make_bone("Root", None, (0, 0, 0)),
        make_bone("MAllBody", "Root", (0, 0, 0)),
        make_bone("AllBody", "MAllBody", (0, 1.5, 0), body_cubes),
    ]
    return {
        "format_version": "1.12.0",
        "minecraft:geometry": [{
            "description": {
                "identifier": "geometry.dustie",
                "texture_width": TEX_W,
                "texture_height": TEX_H,
                "visible_bounds_width": 2,
                "visible_bounds_height": 1,
                "visible_bounds_offset": [0, 0.3, 0],
            },
            "bones": bones,
        }],
    }


# =============================================================================
# Authentic Original-Proportion YSM Humanoid Builder (40.5 Bedrock Units!)
# =============================================================================
def build_character_geometry(spec: YSMCharSpec) -> dict[str, Any]:
    if spec.outfit == "robot_dustie":
        return _build_dustie_geometry()

    # Authentic YSM proportions (matching builtin/default & ysm_prototype!)
    bw_mul = {"petite": 0.94, "slender": 0.96, "normal": 1.00, "athletic": 1.09}.get(spec.build, 1.00)
    bd_mul = {"petite": 0.95, "slender": 0.97, "normal": 1.00, "athletic": 1.08}.get(spec.build, 1.00)

    torso_w = 7.20 * bw_mul
    torso_d = 4.20 * bd_mul
    arm_w = 2.95 * (1.05 if spec.build == "athletic" else (0.94 if spec.build == "petite" else 1.00))
    forearm_w = arm_w * 0.92
    shoulder_x = torso_w / 2.0 + arm_w / 2.0 - 0.14

    leg_w = 3.45 * (1.06 if spec.build == "athletic" else 1.00)
    calf_w = leg_w * 0.92
    leg_x = 1.92 * (1.05 if spec.build == "athletic" else 1.00)

    bones: list[dict[str, Any]] = []

    # ---- Official YSM Root Hierarchy ----
    bones.append(make_bone("Root", None, (0, 0, 0)))
    bones.append(make_bone("MAllBody", "Root", (0, 0, 0)))
    bones.append(make_bone("AllBody", "MAllBody", (0, 21.15, 0)))

    # ---- Upper Body (y = 20.6 .. 32.15, height 11.55 — exact builtin/default!) ----
    bones.append(make_bone("UpBody", "AllBody", (0, 21.15, 0)))
    torso_cubes = [
        make_cube(
            (-torso_w / 2, 20.6, -torso_d / 2), (torso_w, 11.55, torso_d),
            {
                "north": "torso_front",
                "south": "torso_back",
                "east": "torso_side",
                "west": "torso_side",
                "up": "torso_side",
                "down": "pelvis_tex",
            },
        ),
        # Neck (y = 31.85 .. 33.65)
        make_cube((-1.22, 31.85, -1.22), (2.44, 1.85, 2.44), "skin_neck"),
    ]
    bones.append(make_bone("UpperBody", "UpBody", (0, 21.15, 0), torso_cubes))

    # Subtle YSM Bust
    bust_depth_map = {"flat": 0.0, "A": 0.48, "B": 0.85, "C": 1.18, "D": 1.48}
    bd = bust_depth_map.get(spec.bust, 0.85)
    breast_cubes = []
    if bd > 0.1:
        bw = torso_w * 0.92
        bh = 2.65 if spec.bust in ("C", "D") else 2.25
        breast_cubes.append(
            make_cube(
                (-bw / 2, 26.75, -torso_d / 2 - bd * 0.72), (bw, bh, bd + 0.50),
                {"north": "breast_front", "up": "breast_front", "down": "breast_front", "default": "torso_side"},
                pivot=(0, 29.2, -torso_d / 2), rotation=(-22.0, 0, 0),
            )
        )
    bones.append(make_bone("Breast", "UpperBody", (0, 29.2, -torso_d / 2), breast_cubes))

    # Sailor Collar 3D Flap & White Scarf Tie (students only)
    collar_cubes: list[dict[str, Any]] = []
    if spec.outfit == "sailor_winter":
        collar_cubes.append(
            make_cube(
                (-torso_w * 0.52, 27.6, torso_d / 2 - 0.12), (torso_w * 1.04, 4.55, 0.40),
                {"south": "collar_back", "north": "collar_back", "default": "torso_side"},
                pivot=(0, 32.0, torso_d / 2), rotation=(5.0, 0, 0),
            )
        )
        z_tie = -torso_d / 2 - (bd * 0.70 + 0.30 if bd > 0.1 else 0.34)
        collar_cubes.append(make_cube((-0.60, 27.8, z_tie), (1.20, 1.10, 0.45), "scarf_tie"))
        collar_cubes.append(make_cube((-0.72, 23.8, z_tie + 0.08), (1.44, 4.15, 0.28), "scarf_tie", pivot=(0, 28.0, z_tie), rotation=(-6.0, 0, 0)))
    bones.append(make_bone("Collar", "UpperBody", (0, 31.8, 0), collar_cubes))

    # ---- Authentic YSM Head (7.0 x 7.0 x 7.0, y = 33.05 .. 40.05!) ----
    bones.append(make_bone("AllHead", "UpperBody", (0, 33.05, 0)))
    bones.append(make_bone("MHead", "AllHead", (0, 33.05, 0)))
    head_cube = make_cube(
        (-3.5, 33.05, -3.5), (7.0, 7.0, 7.0),
        {
            "north": "head_front",
            "south": "head_back",
            "west": "head_side_r",
            "east": "head_side_l",
            "up": "head_top",
            "down": "head_bottom",
        },
    )
    bones.append(make_bone("Head", "MHead", (0, 33.05, 0), [head_cube]))
    bones.append(make_bone("Face", "Head", (0, 35.6, -3.5)))
    bones.append(make_bone("Eyes", "Face", (0, 35.05, -3.5)))

    # Low-set BIG jewel-like rectangular YSM eyes (matching default & End-夜影: y = 34.05 .. 35.95!)
    slant = 6.0 if spec.eye_style == "tsurime" else (-5.0 if spec.eye_style == "droopy" else 0.0)
    eye_h = 1.95 if spec.eye_style == "wide" else (1.58 if spec.eye_style in ("tsurime", "deadfish") else 1.82)
    eye_y0 = 33.95 if spec.eye_style == "wide" else 34.05

    # Subtle 3D Eyebrows above the eyes
    bones.append(make_bone("Eyebrow", "Face", (0, 36.4, -3.65)))
    bones.append(make_bone(
        "RightEyebrow", "Eyebrow", (-1.92, 36.38, -3.65),
        [make_cube((-2.68, 36.26, -3.68), (1.52, 0.24, 0.10), "eyebrow")],
        rotation=(0, 0, slant * 0.65),
    ))
    bones.append(make_bone(
        "LeftEyebrow", "Eyebrow", (1.92, 36.38, -3.65),
        [make_cube((1.16, 36.26, -3.68), (1.52, 0.24, 0.10), "eyebrow")],
        rotation=(0, 0, -slant * 0.65),
    ))

    # Bold 3D Protruding Upper Eyelashes (`Eyelid` — signature YSM charm!)
    bones.append(make_bone("Eyelid", "Eyes", (0, eye_y0 + eye_h, -3.62)))
    lid_y = eye_y0 + eye_h - 0.16
    bones.append(make_bone(
        "RightEyelid", "Eyelid", (-1.95, lid_y + 0.18, -3.62),
        [make_cube((-2.98, lid_y, -3.80), (2.04, 0.44, 0.34), "eyelid_r")],
        rotation=(0, 0, slant),
    ))
    bones.append(make_bone(
        "LeftEyelid", "Eyelid", (1.95, lid_y + 0.18, -3.62),
        [make_cube((0.94, lid_y, -3.80), (2.04, 0.44, 0.34), "eyelid_l")],
        rotation=(0, 0, -slant),
    ))

    # Right Eye (-X, viewer-left) & Left Eye (+X, viewer-right)
    # Full 2.0-wide sclera + 1.48-wide rectangular jewel iris!
    bones.append(make_bone(
        "RightEyesBase", "Eyes", (-1.95, eye_y0 + eye_h / 2, -3.53),
        [
            make_cube((-2.92, eye_y0, -3.53), (1.94, eye_h, 0.05), "eye_white"),
            make_cube((-2.62, eye_y0 + 0.03, -3.57), (1.42, eye_h - 0.06, 0.06), "eye_r_iris"),
        ],
    ))
    bones.append(make_bone("RightPupil", "RightEyesBase", (-1.95, eye_y0 + eye_h / 2, -3.58)))

    bones.append(make_bone(
        "LeftEyesBase", "Eyes", (1.95, eye_y0 + eye_h / 2, -3.53),
        [
            make_cube((0.98, eye_y0, -3.53), (1.94, eye_h, 0.05), "eye_white"),
            make_cube((1.20, eye_y0 + 0.03, -3.57), (1.42, eye_h - 0.06, 0.06), "eye_l_iris"),
        ],
    ))
    bones.append(make_bone("LeftPupil", "LeftEyesBase", (1.95, eye_y0 + eye_h / 2, -3.58)))

    # Built-in Minimalist 3D Expression Overlay Bones (tucked inside head at z = -3.30 in Neutral!)
    # Popping forward by pos=[0, 0, -0.32] brings them cleanly to z = -3.62!
    expr_plates = [
        ("Expr_Smile",     "mouth_smile",     (-0.46, 33.24, -3.30), (0.92, 0.56, 0.04)),
        ("Expr_Cry",       "mouth_cry",       (-0.46, 33.24, -3.30), (0.92, 0.52, 0.04)),
        ("Expr_Angry",     "mouth_angry",     (-0.46, 33.26, -3.30), (0.92, 0.48, 0.04)),
        ("Expr_Surprised", "mouth_surprised", (-0.38, 33.22, -3.30), (0.76, 0.56, 0.04)),
        ("Expr_Thinking",  "mouth_thinking",  (-0.42, 33.28, -3.30), (0.84, 0.44, 0.04)),
    ]
    for ename, rkey, orig, sz in expr_plates:
        bones.append(make_bone(
            ename, "Face", (0.0, 33.5, -3.30),
            [make_cube(orig, sz, {"north": rkey, "default": rkey})],
        ))
    # Happy `^ ^` smiling eyes overlay (pops over eyes on Smile!)
    bones.append(make_bone(
        "Expr_HappyEyes", "Face", (0.0, 35.0, -3.30),
        [
            make_cube((-2.95, eye_y0 - 0.05, -3.30), (2.02, eye_h + 0.10, 0.04), {"north": "eyelid_happy_r", "default": "eyelid_happy_r"}),
            make_cube((0.93, eye_y0 - 0.05, -3.30), (2.02, eye_h + 0.10, 0.04), {"north": "eyelid_happy_l", "default": "eyelid_happy_l"}),
        ],
    ))
    # Closed blink overlay (pops over eyes on Blink!)
    bones.append(make_bone(
        "Expr_BlinkEyes", "Face", (0.0, 35.0, -3.30),
        [
            make_cube((-2.95, eye_y0 - 0.05, -3.30), (2.02, eye_h + 0.10, 0.04), {"north": "eyelid_closed", "default": "eyelid_closed"}),
            make_cube((0.93, eye_y0 - 0.05, -3.30), (2.02, eye_h + 0.10, 0.04), {"north": "eyelid_closed", "default": "eyelid_closed"}),
        ],
    ))
    # Sparkling pixel tears (Cry)
    bones.append(make_bone(
        "Expr_Tears", "Face", (0.0, 34.0, -3.30),
        [
            make_cube((-2.35, 33.35, -3.30), (0.76, 1.05, 0.04), {"north": "tear_drop", "default": "tear_drop"}),
            make_cube((1.59, 33.35, -3.30), (0.76, 1.05, 0.04), {"north": "tear_drop", "default": "tear_drop"}),
        ],
    ))
    # Rosy anime cheek blush lines (Smile / Surprised)
    bones.append(make_bone(
        "Expr_Blush", "Face", (0.0, 33.7, -3.30),
        [
            make_cube((-2.85, 33.52, -3.30), (1.10, 0.45, 0.04), {"north": "blush_plate", "default": "blush_plate"}),
            make_cube((1.75, 33.52, -3.30), (1.10, 0.45, 0.04), {"north": "blush_plate", "default": "blush_plate"}),
        ],
    ))
    # Cute comic anime anger mark (Angry, inspired by 爱丽丝-女仆!)
    bones.append(make_bone(
        "Expr_AngerMark", "Face", (2.6, 37.8, -3.30),
        [make_cube((2.15, 37.25, -3.30), (1.15, 1.15, 0.04), {"north": "anger_mark", "default": "anger_mark"})],
    ))

    # ---- Hair & Accessories ----
    bones.extend(_build_hair_bones(spec))
    bones.extend(_build_accessory_bones(spec))

    # ---- Arms (Original YSM fuller anime arms: y = 18.6 .. 31.2!) ----
    bones.append(make_bone("Arm", "UpperBody", (0, 31.0, 0)))
    for side, sx, fa_tex in [("Left", 1.0, "sleeve_forearm"), ("Right", -1.0, "sleeve_forearm_r")]:
        ax = sx * shoulder_x
        bones.append(make_bone(
            f"{side}Arm", "Arm", (ax, 31.0, 0),
            [make_cube((ax - arm_w / 2, 25.0, -arm_w / 2), (arm_w, 6.2, arm_w), "sleeve_upper")],
        ))
        fa_len = 7.2 if spec.oversized_sleeves else 5.8
        fa_w = forearm_w * (1.14 if spec.oversized_sleeves else 1.0)
        fa_y0 = 25.0 - fa_len
        bones.append(make_bone(
            f"{side}ForeArm", f"{side}Arm", (ax, 25.0, 0),
            [make_cube((ax - fa_w / 2, fa_y0, -fa_w / 2), (fa_w, fa_len, fa_w), fa_tex)],
        ))
        hw = forearm_w * 0.86
        hand_cubes = [
            make_cube(
                (ax - hw / 2, 17.5 if not spec.oversized_sleeves else 17.3, -hw / 2),
                (hw, 1.8 if not spec.oversized_sleeves else 0.9, hw * 0.92),
                "skin_hand",
            )
        ]
        if side == "Left" and "ring_black_titanium_l" in spec.accessories:
            hand_cubes.append(make_cube((ax - hw * 0.54, 17.95, -hw * 0.52), (hw * 1.08, 0.30, hw * 1.04), "acc_black"))
        bones.append(make_bone(f"{side}Hand", f"{side}ForeArm", (ax, 19.2, 0), hand_cubes))

    # ---- Lower Body, Flared A-Line Skirt & Original-Proportion Legs (y = 0 .. 21.15!) ----
    bones.append(make_bone("DownBody", "AllBody", (0, 21.15, 0)))
    pelvis_cubes = [
        make_cube((-torso_w * 0.49, 19.2, -torso_d * 0.49), (torso_w * 0.98, 2.1, torso_d * 0.98), "pelvis_tex")
    ]
    bones.append(make_bone("Leg", "DownBody", (0, 21.15, 0), pelvis_cubes))

    has_skirt = spec.outfit in ("sailor_winter", "teacher_genko")
    bones.append(make_bone("Skirt", "DownBody", (0, 21.6, 0)))
    if has_skirt:
        is_pencil = spec.outfit == "teacher_genko"
        sk_h = 10.6 if is_pencil else 11.4
        sk_y0 = 21.6 - sk_h
        sk_w = torso_w * (1.02 if is_pencil else 1.04)
        sk_d = torso_d * (1.03 if is_pencil else 1.06)
        flare_fb = 2.0 if is_pencil else 7.5
        flare_lr = 1.5 if is_pencil else 7.0

        bones.append(make_bone(
            "FrontSkirt", "Skirt", (0, 21.6, -sk_d / 2),
            [
                make_cube((-sk_w / 2 - 0.35, sk_y0, -sk_d / 2 - 0.18), (sk_w + 0.70, sk_h, 0.52), "skirt_panel"),
                make_cube((-sk_w * 0.46, 16.5, -sk_d * 0.44), (sk_w * 0.92, 5.0, sk_d * 0.88), "pelvis_tex"),
            ],
            rotation=(-flare_fb, 0, 0),
        ))
        bones.append(make_bone(
            "BackSkirt", "Skirt", (0, 21.6, sk_d / 2),
            [make_cube((-sk_w / 2 - 0.35, sk_y0, sk_d / 2 - 0.34), (sk_w + 0.70, sk_h, 0.52), "skirt_panel")],
            rotation=(flare_fb, 0, 0),
        ))
        bones.append(make_bone(
            "LeftSkirt", "Skirt", (sk_w / 2, 21.6, 0),
            [make_cube((sk_w / 2 - 0.22, sk_y0, -sk_d / 2 - 0.32), (0.52, sk_h, sk_d + 0.64), "skirt_side")],
            rotation=(0, 0, flare_lr),
        ))
        bones.append(make_bone(
            "RightSkirt", "Skirt", (-sk_w / 2, 21.6, 0),
            [make_cube((-sk_w / 2 - 0.30, sk_y0, -sk_d / 2 - 0.32), (0.52, sk_h, sk_d + 0.64), "skirt_side")],
            rotation=(0, 0, -flare_lr),
        ))
    else:
        for sname in ("FrontSkirt", "BackSkirt", "LeftSkirt", "RightSkirt"):
            bones.append(make_bone(sname, "Skirt", (0, 21.6, 0)))

    # Legs (Thigh 9.75 + LowerLeg 9.15 + Foot 2.4 = 21.15 exact original YSM!)
    for side, sx in [("Left", 1.0), ("Right", -1.0)]:
        lx = sx * leg_x
        bones.append(make_bone(
            f"{side}Leg", "Leg", (lx, 21.15, 0),
            [make_cube((lx - leg_w / 2, 11.4, -leg_w / 2), (leg_w, 9.75, leg_w), "thigh_tex")],
        ))
        bones.append(make_bone(
            f"{side}LowerLeg", f"{side}Leg", (lx, 11.4, 0),
            [make_cube((lx - calf_w / 2, 2.35, -calf_w / 2), (calf_w, 9.05, calf_w), "lower_leg")],
        ))
        fw = calf_w * 1.08
        fl = 5.05
        foot_cubes = [
            make_cube(
                (lx - fw / 2, 0.0, -fl + calf_w * 0.58), (fw, 2.4, fl),
                {
                    "north": "shoe_front",
                    "south": "shoe_front",
                    "east": "shoe_side",
                    "west": "shoe_side",
                    "up": "shoe_top",
                    "down": "shoe_sole",
                },
            )
        ]
        if spec.footwear == "heels":
            foot_cubes.append(make_cube((lx - fw * 0.35, 0.0, calf_w * 0.05), (fw * 0.70, 0.90, 1.00), "shoe_sole"))
        bones.append(make_bone(f"{side}Foot", f"{side}LowerLeg", (lx, 2.4, 0), foot_cubes))

    return {
        "format_version": "1.12.0",
        "minecraft:geometry": [{
            "description": {
                "identifier": f"geometry.{spec.char_id}",
                "texture_width": TEX_W,
                "texture_height": TEX_H,
                "visible_bounds_width": 2.5,
                "visible_bounds_height": 3.5,
                "visible_bounds_offset": [0, 1.35, 0],
            },
            "bones": bones,
        }],
    }


def build_arm_geometry(spec: YSMCharSpec) -> dict[str, Any]:
    if spec.outfit == "robot_dustie":
        return _build_dustie_geometry()
    return {
        "format_version": "1.12.0",
        "minecraft:geometry": [{
            "description": {
                "identifier": f"geometry.{spec.char_id}_arm",
                "texture_width": TEX_W,
                "texture_height": TEX_H,
                "visible_bounds_width": 1.5,
                "visible_bounds_height": 1.5,
                "visible_bounds_offset": [0, 0.5, 0],
            },
            "bones": [
                make_bone("RightArm", None, (0, 24, 0), [
                    make_cube((-1.45, 18.0, -1.45), (2.90, 6.0, 2.90), "sleeve_upper"),
                    make_cube((-1.35, 12.2, -1.35), (2.70, 5.8, 2.70), "sleeve_forearm_r"),
                    make_cube((-1.15, 10.4, -1.15), (2.30, 1.8, 2.30), "skin_hand"),
                ]),
            ],
        }],
    }


def write_ysm_pack(spec: YSMCharSpec, out_dir: str, animations_json: dict[str, Any]) -> dict[str, str]:
    os.makedirs(os.path.join(out_dir, "models"), exist_ok=True)
    os.makedirs(os.path.join(out_dir, "textures"), exist_ok=True)
    os.makedirs(os.path.join(out_dir, "animations"), exist_ok=True)

    tex_path = os.path.join(out_dir, "textures", "default.png")
    paint_character_atlas(spec).save(tex_path)

    main_path = os.path.join(out_dir, "models", "main.json")
    arm_path = os.path.join(out_dir, "models", "arm.json")
    with open(main_path, "w", encoding="utf-8") as f:
        json.dump(build_character_geometry(spec), f, ensure_ascii=False, indent=2)
    with open(arm_path, "w", encoding="utf-8") as f:
        json.dump(build_arm_geometry(spec), f, ensure_ascii=False, indent=2)

    anim_path = os.path.join(out_dir, "animations", "main.animation.json")
    with open(anim_path, "w", encoding="utf-8") as f:
        json.dump(animations_json, f, ensure_ascii=False, indent=2)

    world_scale = round((spec.height_cm / 100.0) / (NOMINAL_HEIGHT_UNITS / 16.0), 4) if spec.outfit != "robot_dustie" else 0.56
    manifest = {
        "spec": 2,
        "metadata": {
            "name": f"{spec.name_cn} ({spec.alias})",
            "authors": [{"name": "Chitosezakura Campus Project", "role": "YSM Pipeline"}],
            "license": {"type": "All Rights Reserved"},
            "extra_info": {
                "group": spec.group,
                "height_cm": spec.height_cm,
                "world_scale": world_scale,
                "notes": spec.notes,
            },
        },
        "properties": {
            "height_scale": round(spec.height_cm / 165.0, 3),
            "width_scale": 1.0,
            "default_texture": "textures/default.png",
        },
        "files": {
            "player": {
                "model": {"main": "models/main.json", "arm": "models/arm.json"},
                "animation": {"main": "animations/main.animation.json"},
                "texture": ["textures/default.png"],
            }
        },
    }
    ysm_path = os.path.join(out_dir, "ysm.json")
    with open(ysm_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    return {
        "pack_dir": out_dir,
        "ysm_json": ysm_path,
        "main_json": main_path,
        "tex_png": tex_path,
        "anim_json": anim_path,
    }
