r"""
Procedural YSM (Yes Steve Model, Spec 2 / Bedrock 1.12.0) Character Pack Generator (v2 Polished)
Character: 白石绫音 (Shiraishi Ayane) — 高一A班, 千岁樱女高冬季水手服

Outputs a complete, Minecraft-ready YSM folder pack at:
  D:\ComputerScience\WorkSpace\261214_school_model\ysm_prototype\shiraishi_ayane\
    ├── ysm.json
    ├── models/main.json
    ├── models/arm.json
    ├── textures/default.png   (256x256 silky anime pixel-art atlas)
    └── animations/main.animation.json (50 official YSM animations + refined midi-skirt & sit)
"""

import copy
import json
import math
from pathlib import Path
from PIL import Image


OUT_DIR = Path(r"D:\ComputerScience\WorkSpace\261214_school_model\ysm_prototype\shiraishi_ayane")
DEFAULT_ANIM_SRC = Path(
    r"D:\ComputerScience\WorkSpace\261214_school_model\YSM-Wiki-Issues\yes_steve_model\builtin\default\animations\main.animation.json"
)


# ---------------------------------------------------------------------------
# Color Palette (refined & color-matched to 白石绫音_三视图_00001_.png)
# ---------------------------------------------------------------------------
PAL = {
    # Skin (warm luminous anime porcelain)
    "skin_base":   (253, 234, 221, 255),
    "skin_light":  (255, 243, 234, 255),
    "skin_shad":   (242, 211, 194, 255),
    "skin_deep":   (228, 190, 173, 255),
    "skin_blush":  (250, 196, 192, 255),
    "mouth":       (220, 152, 148, 255),
    "nose":        (242, 212, 196, 255),

    # Hair: silky dark muted sage / ash-green-gray (#4B5A53) — subtle refined tonal steps!
    "hair_deep":   (44, 54, 49, 255),
    "hair_shad":   (58, 70, 64, 255),
    "hair_base":   (72, 86, 79, 255),
    "hair_mid":    (84, 100, 92, 255),
    "hair_hi":     (102, 120, 111, 255),
    "hair_spec":   (122, 141, 132, 255),

    # Eyes: vivid luminous emerald green
    "lash":        (28, 32, 38, 255),
    "sclera":      (250, 252, 255, 255),
    "sclera_shad": (218, 228, 238, 255),
    "iris_top":    (18, 114, 66, 255),
    "iris_mid":    (36, 184, 102, 255),
    "iris_bot":    (112, 238, 162, 255),
    "iris_glow":   (160, 250, 196, 255),
    "pupil":       (14, 56, 36, 255),
    "eye_spec":    (255, 255, 255, 255),

    # Sailor uniform: deep navy (#1E2A4A) + crisp white stripes & scarf
    "navy_deep":   (18, 25, 45, 255),
    "navy_shad":   (26, 36, 64, 255),
    "navy_base":   (35, 48, 84, 255),
    "navy_hi":     (47, 64, 106, 255),

    "skirt_deep":  (16, 23, 42, 255),
    "skirt_shad":  (23, 33, 58, 255),
    "skirt_base":  (31, 44, 76, 255),
    "skirt_hi":    (42, 58, 98, 255),

    "white_pure":  (248, 250, 254, 255),
    "white_soft":  (236, 241, 249, 255),
    "white_shad":  (208, 218, 234, 255),

    # Socks & black loafers
    "sock_base":   (246, 248, 252, 255),
    "sock_shad":   (222, 228, 240, 255),
    "sock_rib":    (204, 212, 226, 255),

    "shoe_deep":   (18, 20, 25, 255),
    "shoe_base":   (30, 34, 42, 255),
    "shoe_hi":     (56, 62, 74, 255),
    "shoe_sole":   (12, 14, 18, 255),
}


def lerp_col(c0, c1, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(round(c0[i] * (1.0 - t) + c1[i] * t)) for i in range(4))


# ---------------------------------------------------------------------------
# Shelf-packing 256x256 Pixel-Art Texture Atlas
# ---------------------------------------------------------------------------
class PixelAtlas:
    def __init__(self, width=256, height=256):
        self.w = width
        self.h = height
        self.img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        self.cur_x = 1
        self.cur_y = 1
        self.row_h = 0
        self.cache = {}

    def alloc(self, w, h, pad=1):
        if self.cur_x + w + pad > self.w:
            self.cur_x = 1
            self.cur_y += self.row_h + pad
            self.row_h = 0
        if self.cur_y + h + pad > self.h:
            raise RuntimeError(f"PixelAtlas overflow requesting {w}x{h}")
        x, y = self.cur_x, self.cur_y
        self.cur_x += w + pad
        self.row_h = max(self.row_h, h)
        return x, y

    def paint_tile(self, w, h, paint_fn, key=None):
        if key is not None and key in self.cache:
            return copy.deepcopy(self.cache[key])
        x0, y0 = self.alloc(w, h)
        sub = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        paint_fn(sub, w, h)
        self.img.paste(sub, (x0, y0))
        uv = {"uv": [x0, y0], "uv_size": [w, h]}
        if key is not None:
            self.cache[key] = uv
        return copy.deepcopy(uv)

    def solid_uv(self, color, key=None):
        ckey = key or ("solid", color)
        return self.paint_tile(2, 2, lambda im, w, h: im.paste(color, (0, 0, w, h)), key=ckey)

    def grad_uv(self, top_col, bot_col, w=4, h=8, key=None, border_col=None):
        ckey = key or ("grad", top_col, bot_col, w, h, border_col)
        def _paint(im, ww, hh):
            p = im.load()
            for y in range(hh):
                t = y / max(hh - 1, 1)
                col = lerp_col(top_col, bot_col, t)
                for x in range(ww):
                    c = border_col if (border_col is not None and (x == 0 or x == ww - 1)) else col
                    p[x, y] = c
        return self.paint_tile(w, h, _paint, key=ckey)

    def box_all_same(self, uv_entry):
        return {f: copy.deepcopy(uv_entry) for f in ("north", "south", "east", "west", "up", "down")}


# ---------------------------------------------------------------------------
# Refined Silky Anime Pixel-Art Painters
# ---------------------------------------------------------------------------
def paint_hair_silky(im, w, h, halo_frac=None, soft_tips=True):
    """
    Paint silky, cohesive anime hair texture (matching builtin/default's smooth pixel charm!).
    No harsh dark borders on every slab — just soft vertical strand shading + gentle unified halo!
    """
    p = im.load()
    for y in range(h):
        ty = y / max(h - 1, 1)
        for x in range(w):
            # Very soft vertical hair sheen modulation (subtle 1-step tones)
            if w >= 6 and (x % 3 == 1):
                c = PAL["hair_mid"]
            elif w >= 6 and (x % 4 == 0):
                c = PAL["hair_shad"]
            else:
                c = PAL["hair_base"]

            # Gentle darkening near very root
            if ty < 0.08:
                c = lerp_col(PAL["hair_shad"], c, ty / 0.08)

            # Soft anime halo highlight band (silky horizontal sheen, zero checkerboard!)
            if halo_frac is not None:
                d = abs(ty - halo_frac)
                if d < 0.045:
                    c = PAL["hair_spec"] if (x % 3 != 0) else PAL["hair_hi"]
                elif d < 0.10:
                    c = PAL["hair_hi"] if (x % 2 == 0) else PAL["hair_mid"]

            # Soft gradient darkening at bottom tips
            if soft_tips and ty > 0.80:
                c = lerp_col(c, PAL["hair_shad"], (ty - 0.80) / 0.20)
            if soft_tips and ty > 0.93:
                c = PAL["hair_deep"]
            p[x, y] = c


def paint_head_front(im, w, h):
    """Paint 16x16 delicate anime porcelain face (soft rosy blush, dainty calm smile)."""
    p = im.load()
    for y in range(h):
        for x in range(w):
            c = PAL["skin_base"]
            # Soft shadow right under bangs
            if y <= 2:
                c = PAL["skin_shad"]
            elif y == 3:
                c = lerp_col(PAL["skin_shad"], PAL["skin_base"], 0.5)
            # Soft vertical edge contour
            if x == 0 or x == w - 1:
                c = PAL["skin_shad"]
            if y == h - 1:
                c = PAL["skin_shad"]
            p[x, y] = c

    # Soft rosy cheek blush beneath outer corners of eyes (y=11)
    for bx in (2, 3, 12, 13):
        p[bx, 11] = PAL["skin_blush"]
    for bx in (2, 13):
        p[bx, 12] = lerp_col(PAL["skin_base"], PAL["skin_blush"], 0.5)

    # Very subtle 1px nose shadow
    p[7, 10] = PAL["nose"]

    # Delicate calm anime mouth (2px wide x 1px tall, soft rose — clean & refined!)
    p[7, 13] = PAL["mouth"]
    p[8, 13] = PAL["mouth"]


def paint_eye_iris(im, w, h):
    """Paint vivid emerald-green anime eye iris tile (6x8 px)."""
    p = im.load()
    for y in range(h):
        for x in range(w):
            if y == 0:
                c = PAL["lash"]
            elif y <= 2:
                c = PAL["iris_top"]
            elif y <= 4:
                c = PAL["iris_mid"]
            elif y == 5:
                c = PAL["iris_bot"]
            elif y == 6:
                c = PAL["iris_glow"]
            else:
                c = PAL["iris_top"]
            if (x == 0 or x == w - 1) and y >= 1:
                c = PAL["iris_top"] if y < 6 else PAL["iris_mid"]
            p[x, y] = c
    # Deep pupil center
    for py in (3, 4):
        for px in (2, 3):
            p[px, py] = PAL["pupil"]


def paint_torso_front(im, w, h):
    """Paint deep navy winter sailor blouse front (14x22 px) with V-dickey & subtle tailoring folds."""
    p = im.load()
    for y in range(h):
        for x in range(w):
            c = PAL["navy_base"]
            if x == 0 or x == w - 1:
                c = PAL["navy_shad"]
            if y in (11, 12) and 1 <= x <= w - 2:
                c = PAL["navy_shad"]
            if y >= 15 and x in (3, 10):
                c = PAL["navy_shad"]
            if y >= h - 2:
                c = PAL["navy_deep"]
            p[x, y] = c

    # Inner V-neck dickey (胸当て)
    for y in range(0, 8):
        half_w = max(1, 3 - y // 3)
        for x in range(w // 2 - half_w, w // 2 + half_w):
            p[x, y] = PAL["navy_deep"] if y == 0 else PAL["navy_shad"]
    for x in range(w // 2 - 2, w // 2 + 2):
        p[x, 1] = PAL["white_pure"]


def paint_torso_back(im, w, h):
    p = im.load()
    for y in range(h):
        for x in range(w):
            c = PAL["navy_base"]
            if x == 0 or x == w - 1:
                c = PAL["navy_shad"]
            if y >= 15 and x in (3, 6, 7, 10):
                c = PAL["navy_shad"]
            if y >= h - 2:
                c = PAL["navy_deep"]
            p[x, y] = c


def paint_sailor_collar_back(im, w, h):
    """Square navy sailor back collar (16x12 px) with 3 crisp white border stripes."""
    p = im.load()
    for y in range(h):
        for x in range(w):
            c = PAL["navy_base"]
            d_edge = min(x, (w - 1) - x, (h - 1) - y)
            if d_edge in (1, 3) and y >= 1:
                c = PAL["white_pure"]
            elif d_edge == 5 and y >= 2:
                c = PAL["white_soft"]
            elif d_edge == 0:
                c = PAL["navy_deep"]
            elif y == 0:
                c = PAL["navy_shad"]
            p[x, y] = c


def paint_sailor_collar_front(im, w, h):
    """Front angled sailor lapel strip (10x9 px) with 3 razor-sharp white parallel stripes along outer edge."""
    p = im.load()
    for y in range(h):
        for x in range(w):
            c = PAL["navy_base"]
            d = (h - 1) - y
            if d in (1, 3, 5):
                c = PAL["white_pure"]
            elif d == 0:
                c = PAL["navy_deep"]
            p[x, y] = c


def paint_sleeve_forearm(im, w, h):
    """Navy long sleeve with 3 crisp white cuff stripes (6x14 px)."""
    p = im.load()
    for y in range(h):
        for x in range(w):
            c = PAL["navy_base"]
            if x == 0 or x == w - 1:
                c = PAL["navy_shad"]
            if y == h - 7:
                c = PAL["navy_deep"]
            if y in (h - 6, h - 4, h - 2):
                c = PAL["white_pure"] if (0 < x < w - 1) else PAL["white_soft"]
            elif y == h - 1:
                c = PAL["navy_deep"]
            p[x, y] = c


def paint_pleated_skirt(im, w, h, n_pleats=5):
    """Crisp knife-pleated deep navy midi skirt panel with subtle natural pleat depth."""
    p = im.load()
    for y in range(h):
        ty = y / max(h - 1, 1)
        for x in range(w):
            period = max(2, w // n_pleats)
            phase = x % period
            if phase == 0:
                c = PAL["skirt_deep"]
            elif phase == 1:
                c = PAL["skirt_hi"]
            elif phase == period - 1:
                c = PAL["skirt_shad"]
            else:
                c = PAL["skirt_base"]
            if ty < 0.08:
                c = PAL["skirt_deep"]
            if y == h - 1:
                c = PAL["skirt_deep"]
            elif y == h - 2 and phase != 0:
                c = PAL["skirt_shad"]
            p[x, y] = c


def paint_lower_leg_with_sock(im, w, h):
    """Lower leg (20px tall): bare calf (0..11) + crisp white crew sock (12..19)."""
    p = im.load()
    for y in range(h):
        for x in range(w):
            if y < 12:
                c = PAL["skin_base"]
                if x == 0 or x == w - 1:
                    c = PAL["skin_shad"]
                if y == 0:
                    c = PAL["skin_shad"]
                elif y == 1 and 1 <= x <= w - 2:
                    c = PAL["skin_blush"]
                elif y == 11:
                    c = PAL["skin_shad"]
            else:
                c = PAL["sock_base"]
                if y == 12:
                    c = PAL["sock_rib"]
                elif y == 13:
                    c = PAL["white_pure"]
                elif y == 14 and x % 2 == 0:
                    c = PAL["sock_shad"]
                if x == 0 or x == w - 1:
                    c = PAL["sock_shad"]
            p[x, y] = c


def paint_loafer_front(im, w, h):
    p = im.load()
    for y in range(h):
        for x in range(w):
            c = PAL["shoe_base"]
            if y == h - 1:
                c = PAL["shoe_sole"]
            elif y == 0:
                c = PAL["shoe_hi"]
            elif y == 1 and 1 <= x <= w - 2:
                c = PAL["shoe_hi"]
            elif x == 0 or x == w - 1:
                c = PAL["shoe_deep"]
            p[x, y] = c


def paint_loafer_side(im, w, h):
    p = im.load()
    for y in range(h):
        for x in range(w):
            if y < 2:
                c = PAL["sock_base"] if (0 < x < w - 1) else PAL["sock_shad"]
            elif y == 2:
                c = PAL["shoe_deep"]
            elif y == h - 1:
                c = PAL["shoe_sole"]
            elif y == 3 and 1 <= x <= w - 2:
                c = PAL["shoe_hi"]
            else:
                c = PAL["shoe_base"]
            p[x, y] = c


# ---------------------------------------------------------------------------
# Cube & Bone Builder Helpers
# ---------------------------------------------------------------------------
def make_cube(origin, size, uv, pivot=None, rotation=None, inflate=None):
    c = {
        "origin": [round(float(v), 4) for v in origin],
        "size": [round(float(v), 4) for v in size],
        "uv": uv,
    }
    if inflate is not None:
        c["inflate"] = round(float(inflate), 4)
    if pivot is not None:
        c["pivot"] = [round(float(v), 4) for v in pivot]
    if rotation is not None:
        c["rotation"] = [round(float(v), 4) for v in rotation]
    return c


def make_bone(name, parent=None, pivot=(0, 0, 0), rotation=None, cubes=None):
    b = {"name": name, "pivot": [round(float(v), 4) for v in pivot]}
    if parent is not None:
        b["parent"] = parent
    if rotation is not None:
        b["rotation"] = [round(float(v), 4) for v in rotation]
    if cubes:
        b["cubes"] = cubes
    return b


def build_shiraishi_model():
    atlas = PixelAtlas(256, 256)

    # Skin tiles
    uv_skin_shad = atlas.solid_uv(PAL["skin_shad"], "skin_shad")
    uv_skin_leg = atlas.grad_uv(PAL["skin_shad"], PAL["skin_base"], 4, 8, key="skin_thigh", border_col=PAL["skin_shad"])
    uv_skin_hand = atlas.grad_uv(PAL["skin_shad"], PAL["skin_base"], 4, 6, key="skin_hand", border_col=PAL["skin_shad"])

    uv_head_front = atlas.paint_tile(16, 16, paint_head_front, "head_front")
    uv_head_side = atlas.grad_uv(PAL["skin_shad"], PAL["skin_base"], 8, 8, key="head_side")
    uv_head_back = atlas.solid_uv(PAL["hair_base"], "head_back_hair")
    uv_head_top = atlas.solid_uv(PAL["hair_base"], "head_top_hair")
    uv_head_bot = atlas.solid_uv(PAL["skin_shad"], "head_bot")

    # Silky hair tiles: ONLY unified halo tiles on crown/bangs/upper back, smooth non-striped on lower layers!
    uv_hair_bang = atlas.paint_tile(6, 12, lambda im, w, h: paint_hair_silky(im, w, h, halo_frac=0.38, soft_tips=True), "hair_bang")
    uv_hair_bang_root = atlas.paint_tile(12, 6, lambda im, w, h: paint_hair_silky(im, w, h, halo_frac=None, soft_tips=False), "hair_bang_root")
    uv_hair_crown = atlas.paint_tile(12, 12, lambda im, w, h: paint_hair_silky(im, w, h, halo_frac=0.45, soft_tips=False), "hair_crown")
    uv_hair_side_top = atlas.paint_tile(6, 14, lambda im, w, h: paint_hair_silky(im, w, h, halo_frac=0.22, soft_tips=False), "hair_side_top")
    uv_hair_side_low = atlas.paint_tile(6, 14, lambda im, w, h: paint_hair_silky(im, w, h, halo_frac=None, soft_tips=True), "hair_side_low")
    uv_hair_back_main = atlas.paint_tile(14, 24, lambda im, w, h: paint_hair_silky(im, w, h, halo_frac=0.14, soft_tips=True), "hair_back_main")
    uv_hair_back_sub = atlas.paint_tile(8, 20, lambda im, w, h: paint_hair_silky(im, w, h, halo_frac=None, soft_tips=True), "hair_back_sub")
    uv_hair_ahoge = atlas.paint_tile(6, 4, lambda im, w, h: paint_hair_silky(im, w, h, halo_frac=None, soft_tips=False), "hair_ahoge")
    uv_hair_plain = atlas.solid_uv(PAL["hair_base"], "hair_plain")
    uv_hair_shad = atlas.solid_uv(PAL["hair_shad"], "hair_shad")
    uv_hair_deep = atlas.solid_uv(PAL["hair_deep"], "hair_deep")

    # 3D Eye tiles
    uv_lash = atlas.solid_uv(PAL["lash"], "lash")
    uv_sclera = atlas.grad_uv(PAL["sclera_shad"], PAL["sclera"], 4, 4, key="sclera")
    uv_iris = atlas.paint_tile(6, 8, paint_eye_iris, "eye_iris")
    uv_pupil = atlas.solid_uv(PAL["pupil"], "eye_pupil")
    uv_spec = atlas.solid_uv(PAL["eye_spec"], "eye_spec")
    uv_brow = atlas.solid_uv(PAL["hair_deep"], "eyebrow")

    # Uniform tiles
    uv_navy = atlas.solid_uv(PAL["navy_base"], "navy_solid")
    uv_navy_shad = atlas.solid_uv(PAL["navy_shad"], "navy_shad")
    uv_navy_deep = atlas.solid_uv(PAL["navy_deep"], "navy_deep")
    uv_torso_front = atlas.paint_tile(14, 22, paint_torso_front, "torso_front")
    uv_torso_back = atlas.paint_tile(14, 22, paint_torso_back, "torso_back")
    uv_torso_side = atlas.grad_uv(PAL["navy_base"], PAL["navy_shad"], 6, 14, key="torso_side", border_col=PAL["navy_deep"])

    uv_collar_back = atlas.paint_tile(16, 12, paint_sailor_collar_back, "collar_back")
    uv_collar_front = atlas.paint_tile(10, 9, paint_sailor_collar_front, "collar_front")
    uv_scarf_white = atlas.grad_uv(PAL["white_pure"], PAL["white_soft"], 6, 10, key="scarf_white", border_col=PAL["white_shad"])
    uv_scarf_ring = atlas.solid_uv(PAL["navy_deep"], "scarf_ring")

    uv_sleeve_up = atlas.grad_uv(PAL["navy_base"], PAL["navy_shad"], 6, 12, key="sleeve_up", border_col=PAL["navy_deep"])
    uv_sleeve_cuff = atlas.paint_tile(6, 14, paint_sleeve_forearm, "sleeve_cuff")

    uv_skirt_front = atlas.paint_tile(20, 22, lambda im, w, h: paint_pleated_skirt(im, w, h, 5), "skirt_front")
    uv_skirt_side = atlas.paint_tile(12, 22, lambda im, w, h: paint_pleated_skirt(im, w, h, 3), "skirt_side")
    uv_skirt_band = atlas.solid_uv(PAL["skirt_deep"], "skirt_band")
    uv_skirt_under = atlas.solid_uv(PAL["skirt_deep"], "skirt_under")

    uv_lower_leg = atlas.paint_tile(6, 20, paint_lower_leg_with_sock, "lower_leg_sock")
    uv_sock_top = atlas.solid_uv(PAL["sock_base"], "sock_top")
    uv_shoe_front = atlas.paint_tile(6, 6, paint_loafer_front, "shoe_front")
    uv_shoe_side = atlas.paint_tile(8, 8, paint_loafer_side, "shoe_side")
    uv_shoe_base = atlas.solid_uv(PAL["shoe_base"], "shoe_base")
    uv_shoe_sole = atlas.solid_uv(PAL["shoe_sole"], "shoe_sole")

    def hair_box(front_uv, side_uv=uv_hair_shad, top_uv=uv_hair_plain):
        return {
            "north": copy.deepcopy(front_uv),
            "south": copy.deepcopy(front_uv),
            "east":  copy.deepcopy(side_uv),
            "west":  copy.deepcopy(side_uv),
            "up":    copy.deepcopy(top_uv),
            "down":  copy.deepcopy(uv_hair_deep),
        }

    def hair_box_all(uv_main, top_uv=uv_hair_plain):
        return {
            "north": copy.deepcopy(uv_main),
            "south": copy.deepcopy(uv_main),
            "east":  copy.deepcopy(uv_main),
            "west":  copy.deepcopy(uv_main),
            "up":    copy.deepcopy(top_uv),
            "down":  copy.deepcopy(uv_hair_deep),
        }

    bones = []

    # -----------------------------------------------------------------------
    # 1. Core Spine & Root Hierarchy (exact builtin/default pivots!)
    # -----------------------------------------------------------------------
    bones.append(make_bone("Root", None, [0, 0, 0]))
    bones.append(make_bone("MAllBody", "Root", [0, 20.65, 0]))
    bones.append(make_bone("AllBody", "MAllBody", [0, 20.65, 0]))
    bones.append(make_bone("UpBody", "AllBody", [0, 20.65, 0]))

    # UpperBody: Navy winter sailor blouse (extends seamlessly down over waist y=19.9..32.15 so ZERO waist gap!)
    upper_cubes = [
        make_cube([-3.5, 20.2, -2.025], [7.0, 11.55, 4.05], {
            "north": copy.deepcopy(uv_torso_front),
            "south": copy.deepcopy(uv_torso_back),
            "east":  copy.deepcopy(uv_torso_side),
            "west":  copy.deepcopy(uv_torso_side),
            "up":    copy.deepcopy(uv_navy_shad),
            "down":  copy.deepcopy(uv_navy_deep),
        }),
        make_cube([-2.7, 30.15, -2.1], [5.4, 2.0, 4.2], atlas.box_all_same(uv_navy)),
        # Soft bloused sailor hem cleanly overlapping top of skirt waistband (zero skin gaps!)
        make_cube([-3.95, 20.1, -2.35], [7.9, 1.45, 4.70], {
            "north": copy.deepcopy(uv_navy),
            "south": copy.deepcopy(uv_navy),
            "east":  copy.deepcopy(uv_navy_shad),
            "west":  copy.deepcopy(uv_navy_shad),
            "up":    copy.deepcopy(uv_navy),
            "down":  copy.deepcopy(uv_navy_deep),
        }),
        # Dark navy pelvic core hidden inside skirt
        make_cube([-3.4, 18.6, -2.1], [6.8, 1.8, 4.2], atlas.box_all_same(uv_skirt_under)),
    ]
    bones.append(make_bone("UpperBody", "UpBody", [0, 20.65, 0], cubes=upper_cubes))

    # Breast: refined subtle feminine contour tucked neatly behind collar & scarf!
    breast_cubes = [
        make_cube([-3.30, 26.8, -2.65], [6.60, 2.65, 1.75], {
            "north": copy.deepcopy(uv_navy),
            "south": copy.deepcopy(uv_navy_shad),
            "east":  copy.deepcopy(uv_navy_shad),
            "west":  copy.deepcopy(uv_navy_shad),
            "up":    copy.deepcopy(uv_navy),
            "down":  copy.deepcopy(uv_navy_deep),
        }),
    ]
    bones.append(make_bone("Breast", "UpperBody", [0.0, 28.4, -2.0], rotation=[-20.0, 0, 0], cubes=breast_cubes))

    # -----------------------------------------------------------------------
    # 2. Sailor Collar (3 white stripes) + Continuous White V-Scarf + Flat Navy Ring + Twin Tails
    #    Placed cleanly IN FRONT of bust so the V-neck, white V-scarf, ring & tails are 100% crisp!
    # -----------------------------------------------------------------------
    collar_front_uv = {
        "north": copy.deepcopy(uv_collar_front),
        "south": copy.deepcopy(uv_navy_shad),
        "east":  copy.deepcopy(uv_navy_shad),
        "west":  copy.deepcopy(uv_navy_shad),
        "up":    copy.deepcopy(uv_collar_front),
        "down":  copy.deepcopy(uv_navy_deep),
    }
    collar_back_uv = {
        "north": copy.deepcopy(uv_navy_shad),
        "south": copy.deepcopy(uv_collar_back),
        "east":  copy.deepcopy(uv_navy_shad),
        "west":  copy.deepcopy(uv_navy_shad),
        "up":    copy.deepcopy(uv_navy),
        "down":  copy.deepcopy(uv_navy_deep),
    }
    collar_cubes = [
        # Upper left & right front V-collar lapels (sloping cleanly from shoulders into V-neck)
        make_cube([0.10, 29.5, -2.68], [3.65, 2.25, 2.60], collar_front_uv,
                  pivot=[1.8, 30.8, -1.4], rotation=[6.0, -5.0, -28.0]),
        make_cube([-3.75, 29.5, -2.68], [3.65, 2.25, 2.60], collar_front_uv,
                  pivot=[-1.8, 30.8, -1.4], rotation=[6.0, 5.0, 28.0]),
        # Lower front V-lapel tips meeting smoothly at the navy scarf ring
        make_cube([-0.15, 27.6, -2.98], [2.25, 1.95, 0.52], collar_front_uv,
                  pivot=[0.8, 28.7, -2.72], rotation=[-12.0, -4.0, -32.0]),
        make_cube([-2.10, 27.6, -2.98], [2.25, 1.95, 0.52], collar_front_uv,
                  pivot=[-0.8, 28.7, -2.72], rotation=[-12.0, 4.0, 32.0]),
        # Square navy sailor back collar with 3 white border stripes
        make_cube([-3.80, 26.8, 1.98], [7.60, 5.1, 0.58], collar_back_uv,
                  pivot=[0.0, 31.6, 2.0], rotation=[5.0, 0, 0]),
        # Shoulder collar bridges
        make_cube([2.2, 31.45, -2.15], [1.65, 0.72, 4.35], atlas.box_all_same(uv_navy)),
        make_cube([-3.85, 31.45, -2.15], [1.65, 0.72, 4.35], atlas.box_all_same(uv_navy)),
        # Crisp white V-scarf bands forming a true \/ V-neck flowing into the navy scarf ring!
        make_cube([0.42, 27.15, -3.14], [0.76, 3.35, 0.40], atlas.box_all_same(uv_scarf_white),
                  pivot=[0.6, 28.8, -2.95], rotation=[-12.0, 0, 28.0]),
        make_cube([-1.18, 27.15, -3.14], [0.76, 3.35, 0.40], atlas.box_all_same(uv_scarf_white),
                  pivot=[-0.6, 28.8, -2.95], rotation=[-12.0, 0, -28.0]),
        # Flat navy scarf ring (スカーフ留め) cleanly binding the V-scarf right at chest center!
        make_cube([-0.82, 26.45, -3.34], [1.64, 0.92, 0.58], atlas.box_all_same(uv_scarf_ring),
                  pivot=[0.0, 26.9, -3.0], rotation=[-10.0, 0, 0]),
        # Twin pointed crisp white scarf tails hanging neatly down over the blouse!
        make_cube([0.05, 23.0, -3.18], [0.98, 3.55, 0.36], atlas.box_all_same(uv_scarf_white),
                  pivot=[0.45, 26.4, -3.05], rotation=[6.0, 0, -8.5]),
        make_cube([-1.03, 23.0, -3.18], [0.98, 3.55, 0.36], atlas.box_all_same(uv_scarf_white),
                  pivot=[-0.45, 26.4, -3.05], rotation=[6.0, 0, 8.5]),
    ]
    bones.append(make_bone("Collar", "UpperBody", [0, 30.925, -0.025], rotation=[0, 0, 0], cubes=collar_cubes))

    # -----------------------------------------------------------------------
    # 3. Neck, Head, 3D Layered Emerald Eyes & Eyebrows
    # -----------------------------------------------------------------------
    bones.append(make_bone("AllHead", "UpperBody", [0, 32.425, -0.025], cubes=[
        make_cube([-1.35, 31.65, -1.35], [2.7, 2.2, 2.7], atlas.box_all_same(uv_skin_shad))
    ]))
    bones.append(make_bone("MHead", "AllHead", [0, 33.05, 0]))
    bones.append(make_bone("Head", "MHead", [0, 33.05, 0], cubes=[
        make_cube([-3.5, 33.05, -3.5], [7.0, 7.0, 7.0], {
            "north": copy.deepcopy(uv_head_front),
            "south": copy.deepcopy(uv_head_back),
            "east":  copy.deepcopy(uv_head_side),
            "west":  copy.deepcopy(uv_head_side),
            "up":    copy.deepcopy(uv_head_top),
            "down":  copy.deepcopy(uv_head_bot),
        })
    ]))

    # Face / 3D Layered Eyes (exact default bone names)
    bones.append(make_bone("Face", "Head", [0, 35.0, -3.5]))
    bones.append(make_bone("Eyes", "Face", [0, 35.0, -3.5]))
    bones.append(make_bone("Eyebrow", "Eyes", [0, 36.2, -3.5]))
    bones.append(make_bone("RightEyebrow", "Eyebrow", [-2.25, 36.4, -3.55], cubes=[
        make_cube([-3.05, 36.45, -3.64], [1.6, 0.24, 0.20], atlas.box_all_same(uv_brow),
                  pivot=[-2.25, 36.55, -3.55], rotation=[0, 0, 3.0])
    ]))
    bones.append(make_bone("LeftEyebrow", "Eyebrow", [2.25, 36.4, -3.55], cubes=[
        make_cube([1.45, 36.45, -3.64], [1.6, 0.24, 0.20], atlas.box_all_same(uv_brow),
                  pivot=[2.25, 36.55, -3.55], rotation=[0, 0, -3.0])
    ]))

    bones.append(make_bone("Eyelid", "Eyes", [0, 35.2, -3.5]))
    # Right eye (-X, viewer left) — taller, gentler anime emerald eyes!
    bones.append(make_bone("RightEyelid", "Eyelid", [-2.12, 35.2, -3.52], cubes=[
        make_cube([-3.08, 35.80, -3.66], [1.92, 0.34, 0.24], atlas.box_all_same(uv_lash)),
        make_cube([-3.22, 35.64, -3.64], [0.24, 0.28, 0.20], atlas.box_all_same(uv_lash)),
        make_cube([-3.02, 34.34, -3.56], [1.82, 1.50, 0.16], atlas.box_all_same(uv_sclera)),
    ]))
    bones.append(make_bone("RightEyesBase", "RightEyelid", [-2.08, 35.05, -3.58], cubes=[
        make_cube([-2.76, 34.38, -3.61], [1.34, 1.44, 0.15], {
            "north": copy.deepcopy(uv_iris),
            "south": copy.deepcopy(uv_iris),
            "east":  copy.deepcopy(uv_pupil),
            "west":  copy.deepcopy(uv_pupil),
            "up":    copy.deepcopy(uv_lash),
            "down":  copy.deepcopy(uv_pupil),
        }),
        make_cube([-2.68, 35.34, -3.66], [0.36, 0.34, 0.12], atlas.box_all_same(uv_spec)),
        make_cube([-1.82, 34.60, -3.65], [0.20, 0.20, 0.12], atlas.box_all_same(uv_spec)),
    ]))
    bones.append(make_bone("RightPupil", "RightEyesBase", [-2.09, 35.05, -3.63], cubes=[
        make_cube([-2.30, 34.86, -3.63], [0.42, 0.50, 0.12], atlas.box_all_same(uv_pupil)),
    ]))

    # Left eye (+X, viewer right)
    bones.append(make_bone("LeftEyelid", "Eyelid", [2.12, 35.2, -3.52], cubes=[
        make_cube([1.16, 35.80, -3.66], [1.92, 0.34, 0.24], atlas.box_all_same(uv_lash)),
        make_cube([2.98, 35.64, -3.64], [0.24, 0.28, 0.20], atlas.box_all_same(uv_lash)),
        make_cube([1.20, 34.34, -3.56], [1.82, 1.50, 0.16], atlas.box_all_same(uv_sclera)),
    ]))
    bones.append(make_bone("LeftEyesBase", "LeftEyelid", [2.08, 35.05, -3.58], cubes=[
        make_cube([1.42, 34.38, -3.61], [1.34, 1.44, 0.15], {
            "north": copy.deepcopy(uv_iris),
            "south": copy.deepcopy(uv_iris),
            "east":  copy.deepcopy(uv_pupil),
            "west":  copy.deepcopy(uv_pupil),
            "up":    copy.deepcopy(uv_lash),
            "down":  copy.deepcopy(uv_pupil),
        }),
        make_cube([1.54, 35.34, -3.66], [0.36, 0.34, 0.12], atlas.box_all_same(uv_spec)),
        make_cube([2.38, 34.60, -3.65], [0.20, 0.20, 0.12], atlas.box_all_same(uv_spec)),
    ]))
    bones.append(make_bone("LeftPupil", "LeftEyesBase", [2.09, 35.05, -3.63], cubes=[
        make_cube([1.88, 34.86, -3.63], [0.42, 0.50, 0.12], atlas.box_all_same(uv_pupil)),
    ]))

    # -----------------------------------------------------------------------
    # 4. Lush Silky Hair of 白石绫音 + Graceful Signature 2 Right Cowlicks!
    # -----------------------------------------------------------------------
    hair_crown_cubes = [
        # Soft rounded voxel crown dome
        make_cube([-4.00, 39.45, -3.80], [8.00, 1.20, 7.95], hair_box_all(uv_hair_bang_root, top_uv=uv_hair_crown)),
        make_cube([-3.30, 40.40, -3.20], [6.60, 0.62, 6.85], hair_box_all(uv_hair_plain, top_uv=uv_hair_crown)),
        # Sleek side skull wrap
        make_cube([3.42, 34.0, -3.15], [0.78, 5.85, 7.25], hair_box_all(uv_hair_side_top)),
        make_cube([-4.20, 34.0, -3.15], [0.78, 5.85, 7.25], hair_box_all(uv_hair_side_top)),
        # Upper back skull hair block
        make_cube([-4.10, 33.4, 3.30], [8.20, 6.55, 1.10], hair_box_all(uv_hair_side_top)),
        make_cube([3.30, 32.0, 0.2], [0.95, 3.1, 4.0], hair_box_all(uv_hair_side_low)),
        make_cube([-4.25, 32.0, 0.2], [0.95, 3.1, 4.0], hair_box_all(uv_hair_side_low)),

        # === SIGNATURE TWO GRACEFUL OUTWARD COWLICK WISPS (Character's RIGHT = -X, Viewer's LEFT!) ===
        # Gently arched outward & curving softly downward/outward like 白石绫音_三视图_00001_.png!
        # Upper cowlick wisp (arches out from right temple y=37.4 and tapers to a delicate tip)
        make_cube([-5.15, 37.00, -0.35], [1.25, 0.56, 0.52], hair_box_all(uv_hair_ahoge),
                  pivot=[-3.95, 37.30, -0.1], rotation=[0, 6.0, 14.0]),
        make_cube([-6.10, 37.05, -0.25], [1.10, 0.34, 0.36], hair_box_all(uv_hair_ahoge),
                  pivot=[-5.05, 37.28, -0.1], rotation=[0, 8.0, -10.0]),
        # Lower cowlick wisp (arches out at ear height y=35.6 and sweeps gracefully outward-down)
        make_cube([-5.25, 35.40, 0.25], [1.35, 0.58, 0.54], hair_box_all(uv_hair_ahoge),
                  pivot=[-4.00, 35.75, 0.5], rotation=[0, -5.0, 6.0]),
        make_cube([-6.35, 35.25, 0.35], [1.22, 0.34, 0.36], hair_box_all(uv_hair_ahoge),
                  pivot=[-5.20, 35.55, 0.5], rotation=[0, -8.0, -16.0]),
    ]
    bones.append(make_bone("Hair", "Head", [0, 37.8, 0.4], cubes=hair_crown_cubes))

    # 4b. Cohesive Silky Wispy Parted Bangs (front_h1) — smooth, softly tapered, unified halo!
    bang_cubes = [
        # Continuous forehead hair curtain root
        make_cube([-4.00, 38.45, -4.08], [8.00, 1.50, 0.78], hair_box(uv_hair_bang_root, uv_hair_plain, uv_hair_crown)),
        # Wide overlapping wispy bang locks (silky, zero comb-like vertical gaps!)
        make_cube([-4.02, 35.95, -4.16], [1.38, 3.35, 0.62], hair_box(uv_hair_bang, uv_hair_plain),
                  pivot=[-3.3, 39.2, -3.85], rotation=[-3.5, 4.0, 4.0]),
        make_cube([-2.82, 36.20, -4.22], [1.45, 3.10, 0.58], hair_box(uv_hair_bang, uv_hair_plain),
                  pivot=[-2.1, 39.2, -3.9], rotation=[-4.5, 0, 1.5]),
        make_cube([-1.52, 36.48, -4.26], [1.38, 2.82, 0.55], hair_box(uv_hair_bang, uv_hair_plain),
                  pivot=[-0.85, 39.2, -3.95], rotation=[-5.0, 0, 3.0]),
        # Fine wispy center strand peeking slightly lower between eyes
        make_cube([-0.38, 36.02, -4.32], [0.80, 3.25, 0.46], hair_box(uv_hair_bang, uv_hair_plain),
                  pivot=[0.0, 39.2, -4.05], rotation=[-6.0, 0, -2.5]),
        make_cube([0.22, 36.45, -4.26], [1.38, 2.85, 0.55], hair_box(uv_hair_bang, uv_hair_plain),
                  pivot=[0.90, 39.2, -3.95], rotation=[-5.0, 0, -3.0]),
        make_cube([1.42, 36.20, -4.22], [1.45, 3.10, 0.58], hair_box(uv_hair_bang, uv_hair_plain),
                  pivot=[2.15, 39.2, -3.9], rotation=[-4.5, 0, -1.5]),
        make_cube([2.66, 35.95, -4.16], [1.38, 3.35, 0.62], hair_box(uv_hair_bang, uv_hair_plain),
                  pivot=[3.35, 39.2, -3.85], rotation=[-3.5, -4.0, -4.0]),
    ]
    bones.append(make_bone("front_h1", "Hair", [0, 39.8, -4.05], cubes=bang_cubes))

    # 4c. Sleek Long Straight Cheek Sidelocks hugging face & resting cleanly on chest (corner_h1)
    sidelock_cubes = [
        # Right cheek sidelock (-X, viewer left)
        make_cube([-4.28, 32.0, -3.85], [0.95, 7.6, 1.25], hair_box_all(uv_hair_side_top),
                  pivot=[-3.8, 39.2, -3.2], rotation=[-2.5, 4.0, 2.5]),
        make_cube([-4.18, 26.8, -3.55], [0.78, 5.6, 0.95], hair_box_all(uv_hair_side_low),
                  pivot=[-3.75, 32.2, -3.1], rotation=[-3.0, 5.0, -4.0]),
        make_cube([-3.75, 31.8, -4.05], [0.58, 5.0, 0.55], hair_box_all(uv_hair_side_low),
                  pivot=[-3.45, 36.6, -3.8], rotation=[-2.5, 6.0, -4.0]),
        make_cube([-4.45, 29.8, -2.50], [0.90, 8.9, 1.50], hair_box_all(uv_hair_side_low),
                  pivot=[-4.0, 38.5, -1.7], rotation=[2.0, 0, 4.0]),

        # Left cheek sidelock (+X, viewer right)
        make_cube([3.33, 32.0, -3.85], [0.95, 7.6, 1.25], hair_box_all(uv_hair_side_top),
                  pivot=[3.8, 39.2, -3.2], rotation=[-2.5, -4.0, -2.5]),
        make_cube([3.40, 26.8, -3.55], [0.78, 5.6, 0.95], hair_box_all(uv_hair_side_low),
                  pivot=[3.75, 32.2, -3.1], rotation=[-3.0, -5.0, 4.0]),
        make_cube([3.17, 31.8, -4.05], [0.58, 5.0, 0.55], hair_box_all(uv_hair_side_low),
                  pivot=[3.45, 36.6, -3.8], rotation=[-2.5, -6.0, 4.0]),
        make_cube([3.55, 29.8, -2.50], [0.90, 8.9, 1.50], hair_box_all(uv_hair_side_low),
                  pivot=[4.0, 38.5, -1.7], rotation=[2.0, 0, -4.0]),
    ]
    bones.append(make_bone("corner_h1", "Hair", [0, 37.5, -3.0], cubes=sidelock_cubes))

    # 4d. Silky Straight Long Back Hair Curtain (unified halo on main drape, smooth layering!)
    bones.append(make_bone("FLongHair", "Hair", [0.0, 35.5, 4.3]))
    bones.append(make_bone("MLongHair", "FLongHair", [0.0, 35.5, 4.3]))
    bones.append(make_bone("LongHair", "MLongHair", [0.0, 35.5, 4.3]))

    back_mid_cubes = [
        # Main silky straight hair sheet (y=18.2..35.8) with ONE unified upper halo sheen!
        make_cube([-3.65, 18.4, 3.40], [7.30, 17.5, 1.05], hair_box_all(uv_hair_back_main),
                  pivot=[0, 35.6, 3.9], rotation=[5.0, 0, 0]),
        # Center slightly longer tapered tip layer (smooth no-halo tile so zero staircase stripes!)
        make_cube([-2.15, 17.2, 3.72], [4.30, 13.5, 0.85], hair_box_all(uv_hair_back_sub),
                  pivot=[0, 35.6, 4.1], rotation=[5.8, 0, 0]),
        # Subtle layered flank ribbons
        make_cube([-3.40, 17.8, 3.92], [2.00, 14.5, 0.65], hair_box_all(uv_hair_back_sub),
                  pivot=[-2.4, 35.4, 4.2], rotation=[6.4, 0, 2.0]),
        make_cube([1.40, 17.8, 3.92], [2.00, 14.5, 0.65], hair_box_all(uv_hair_back_sub),
                  pivot=[2.4, 35.4, 4.2], rotation=[6.4, 0, -2.0]),
    ]
    bones.append(make_bone("hl_m", "LongHair", [0, 35.5, 4.3], cubes=back_mid_cubes))

    back_side_cubes = [
        make_cube([-4.60, 19.6, 2.50], [1.55, 15.6, 1.45], hair_box_all(uv_hair_back_sub),
                  pivot=[-3.8, 35.0, 3.2], rotation=[4.0, -9.0, 4.5]),
        make_cube([-4.68, 22.0, 0.85], [1.15, 13.2, 1.85], hair_box_all(uv_hair_side_low),
                  pivot=[-4.1, 35.0, 1.8], rotation=[2.0, 0, 5.0]),
        make_cube([3.05, 19.6, 2.50], [1.55, 15.6, 1.45], hair_box_all(uv_hair_back_sub),
                  pivot=[3.8, 35.0, 3.2], rotation=[4.0, 9.0, -4.5]),
        make_cube([3.53, 22.0, 0.85], [1.15, 13.2, 1.85], hair_box_all(uv_hair_side_low),
                  pivot=[4.1, 35.0, 1.8], rotation=[2.0, 0, -5.0]),
    ]
    bones.append(make_bone("hl_side", "LongHair", [0, 34.5, 4.1], cubes=back_side_cubes))

    bones.append(make_bone("LeftShoulderLocator", "Head", [3, 42.8, 0]))
    bones.append(make_bone("RightShoulderLocator", "Head", [-3, 42.8, 0]))

    # -----------------------------------------------------------------------
    # 5. Articulated Arms: Slightly Bloused Navy Sleeves + 3 White Cuff Stripes + Hands
    # -----------------------------------------------------------------------
    bones.append(make_bone("Arm", "UpperBody", [-0.2, 31.275, 0]))

    bones.append(make_bone("LeftArm", "Arm", [3.4, 31.025, 0], rotation=[0, 0, -18], cubes=[
        make_cube([2.60, 24.85, -1.55], [3.05, 7.2, 3.1], {
            "north": copy.deepcopy(uv_sleeve_up),
            "south": copy.deepcopy(uv_sleeve_up),
            "east":  copy.deepcopy(uv_sleeve_up),
            "west":  copy.deepcopy(uv_sleeve_up),
            "up":    copy.deepcopy(uv_navy),
            "down":  copy.deepcopy(uv_navy_deep),
        }),
    ]))
    bones.append(make_bone("LeftForeArm", "LeftArm", [4.125, 25.075, 0.025], cubes=[
        make_cube([2.55, 20.05, -1.55], [3.15, 5.25, 3.15], {
            "north": copy.deepcopy(uv_sleeve_cuff),
            "south": copy.deepcopy(uv_sleeve_cuff),
            "east":  copy.deepcopy(uv_sleeve_cuff),
            "west":  copy.deepcopy(uv_sleeve_cuff),
            "up":    copy.deepcopy(uv_navy),
            "down":  copy.deepcopy(uv_navy_deep),
        }),
        make_cube([2.85, 18.05, -1.22], [2.55, 2.3, 2.45], atlas.box_all_same(uv_skin_hand)),
    ]))
    bones.append(make_bone("LeftHand", "LeftForeArm", [4.125, 19.575, 0.025]))
    bones.append(make_bone("LeftHandLocator", "LeftHand", [4.125, 19.575, 0.025]))
    bones.append(make_bone("SheathLocator", "LeftHand", [4.125, 19.575, 0.025]))
    bones.append(make_bone("LeftWaistLocator", "LeftHand", [4.125, 19.575, 0.025]))

    bones.append(make_bone("RightArm", "Arm", [-3.4, 31.025, 0], rotation=[0, 0, 18], cubes=[
        make_cube([-5.65, 24.85, -1.55], [3.05, 7.2, 3.1], {
            "north": copy.deepcopy(uv_sleeve_up),
            "south": copy.deepcopy(uv_sleeve_up),
            "east":  copy.deepcopy(uv_sleeve_up),
            "west":  copy.deepcopy(uv_sleeve_up),
            "up":    copy.deepcopy(uv_navy),
            "down":  copy.deepcopy(uv_navy_deep),
        }),
    ]))
    bones.append(make_bone("RightForeArm", "RightArm", [-4.125, 25.075, 0.025], cubes=[
        make_cube([-5.70, 20.05, -1.55], [3.15, 5.25, 3.15], {
            "north": copy.deepcopy(uv_sleeve_cuff),
            "south": copy.deepcopy(uv_sleeve_cuff),
            "east":  copy.deepcopy(uv_sleeve_cuff),
            "west":  copy.deepcopy(uv_sleeve_cuff),
            "up":    copy.deepcopy(uv_navy),
            "down":  copy.deepcopy(uv_navy_deep),
        }),
        make_cube([-5.40, 18.05, -1.22], [2.55, 2.3, 2.45], atlas.box_all_same(uv_skin_hand)),
    ]))
    bones.append(make_bone("RightHand", "RightForeArm", [-4.125, 19.575, 0.025]))
    bones.append(make_bone("RightHandLocator", "RightHand", [-4.125, 19.575, 0.025]))
    bones.append(make_bone("BladeLocator", "RightHand", [-4.125, 19.575, 0.025]))

    bones.append(make_bone("ElytraLocator", "UpperBody", [0, 31.65, 2]))
    bones.append(make_bone("RifleLocator", "UpperBody", [0, 25.15, 2.3], rotation=[0, 0, 45]))
    bones.append(make_bone("BackpackLocator", "UpperBody", [0, 30, 0]))
    bones.append(make_bone("PistolLocator", "UpBody", [-4, 24.75, -1.6], rotation=[-30, 0, 0]))
    bones.append(make_bone("RightWaistLocator", "UpBody", [-4, 23, 0], rotation=[-5, 0, 0]))

    # -----------------------------------------------------------------------
    # 6. Lower Body: Articulated Legs + White Crew Socks + Black School Loafers
    # -----------------------------------------------------------------------
    bones.append(make_bone("DownBody", "AllBody", [0, 20.65, 0]))
    bones.append(make_bone("Leg", "DownBody", [0, 21.15, 0]))

    def make_foot_cubes(sign):
        if sign > 0:
            x_ankle, x_toe, x_strap = 0.35, 0.45, 0.42
        else:
            x_ankle, x_toe, x_strap = -4.05, -3.95, -3.98
        return [
            make_cube([x_ankle, 0.0, -2.05], [3.70, 3.4, 4.15], {
                "north": copy.deepcopy(uv_shoe_front),
                "south": copy.deepcopy(uv_shoe_side),
                "east":  copy.deepcopy(uv_shoe_side),
                "west":  copy.deepcopy(uv_shoe_side),
                "up":    copy.deepcopy(uv_sock_top),
                "down":  copy.deepcopy(uv_shoe_sole),
            }),
            make_cube([x_toe, 0.0, -4.15], [3.50, 2.25, 2.45], {
                "north": copy.deepcopy(uv_shoe_front),
                "south": copy.deepcopy(uv_shoe_base),
                "east":  copy.deepcopy(uv_shoe_front),
                "west":  copy.deepcopy(uv_shoe_front),
                "up":    copy.deepcopy(uv_shoe_front),
                "down":  copy.deepcopy(uv_shoe_sole),
            }),
            make_cube([x_strap, 2.05, -3.25], [3.56, 0.42, 0.85], atlas.box_all_same(uv_shoe_base),
                      pivot=[sign * 2.2, 2.2, -2.8], rotation=[14.0, 0, 0]),
        ]

    bones.append(make_bone("LeftLeg", "Leg", [2.4, 21.15, 0], cubes=[
        make_cube([0.45, 11.65, -1.9], [3.50, 9.8, 3.8], atlas.box_all_same(uv_skin_leg))
    ]))
    bones.append(make_bone("LeftLowerLeg", "LeftLeg", [2.2, 11.7, 0], cubes=[
        make_cube([0.55, 2.0, -1.8], [3.30, 10.0, 3.7], {
            "north": copy.deepcopy(uv_lower_leg),
            "south": copy.deepcopy(uv_lower_leg),
            "east":  copy.deepcopy(uv_lower_leg),
            "west":  copy.deepcopy(uv_lower_leg),
            "up":    copy.deepcopy(uv_skin_shad),
            "down":  copy.deepcopy(uv_sock_top),
        })
    ]))
    bones.append(make_bone("LeftFoot", "LeftLowerLeg", [2.1875, 2.5, 0.1375], cubes=make_foot_cubes(+1)))

    bones.append(make_bone("RightLeg", "Leg", [-2.4, 21.15, 0], cubes=[
        make_cube([-3.95, 11.65, -1.9], [3.50, 9.8, 3.8], atlas.box_all_same(uv_skin_leg))
    ]))
    bones.append(make_bone("RightLowerLeg", "RightLeg", [-2.2, 11.7, 0], cubes=[
        make_cube([-3.85, 2.0, -1.8], [3.30, 10.0, 3.7], {
            "north": copy.deepcopy(uv_lower_leg),
            "south": copy.deepcopy(uv_lower_leg),
            "east":  copy.deepcopy(uv_lower_leg),
            "west":  copy.deepcopy(uv_lower_leg),
            "up":    copy.deepcopy(uv_skin_shad),
            "down":  copy.deepcopy(uv_sock_top),
        })
    ]))
    bones.append(make_bone("RightFoot", "RightLowerLeg", [-2.1875, 2.5, -0.1375], cubes=make_foot_cubes(-1)))

    # -----------------------------------------------------------------------
    # 7. Seamless Below-Knee Knife-Pleated Navy Midi Skirt (y=21.2 -> y=9.8, ZERO corner/waist gaps!)
    # -----------------------------------------------------------------------
    skirt_uv_fb = {
        "north": copy.deepcopy(uv_skirt_front),
        "south": copy.deepcopy(uv_skirt_front),
        "east":  copy.deepcopy(uv_skirt_under),
        "west":  copy.deepcopy(uv_skirt_under),
        "up":    copy.deepcopy(uv_skirt_band),
        "down":  copy.deepcopy(uv_skirt_under),
    }
    skirt_uv_lr = {
        "north": copy.deepcopy(uv_skirt_under),
        "south": copy.deepcopy(uv_skirt_under),
        "east":  copy.deepcopy(uv_skirt_side),
        "west":  copy.deepcopy(uv_skirt_side),
        "up":    copy.deepcopy(uv_skirt_band),
        "down":  copy.deepcopy(uv_skirt_under),
    }

    # Solid fitted upper skirt waist/hip bell (eliminates any hip/waist peek-through!)
    skirt_core_cubes = [
        make_cube([-4.00, 18.2, -2.50], [8.00, 3.2, 5.00], skirt_uv_fb),
        make_cube([-4.30, 16.0, -2.75], [8.60, 2.6, 5.50], skirt_uv_fb),
    ]
    bones.append(make_bone("Skirt", "DownBody", [0, 21.2, 0.0], cubes=skirt_core_cubes))

    # Front pleated apron + generous angled corner wraps so zero side slits appear!
    front_skirt_cubes = [
        make_cube([-4.55, 9.8, -2.55], [9.10, 11.4, 0.85], skirt_uv_fb),
        make_cube([2.40, 9.85, -2.45], [2.75, 11.3, 0.90], skirt_uv_fb,
                  pivot=[3.6, 21.1, -2.0], rotation=[0, 28.0, -4.5]),
        make_cube([-5.15, 9.85, -2.45], [2.75, 11.3, 0.90], skirt_uv_fb,
                  pivot=[-3.6, 21.1, -2.0], rotation=[0, -28.0, 4.5]),
    ]
    bones.append(make_bone("FrontSkirt", "Skirt", [0, 21.1, -2.15], rotation=[-11.0, 0, 0], cubes=front_skirt_cubes))

    back_skirt_cubes = [
        make_cube([-4.55, 9.8, 1.70], [9.10, 11.4, 0.85], skirt_uv_fb),
        make_cube([2.40, 9.85, 1.55], [2.75, 11.3, 0.90], skirt_uv_fb,
                  pivot=[3.6, 21.1, 2.0], rotation=[0, -28.0, -4.5]),
        make_cube([-5.15, 9.85, 1.55], [2.75, 11.3, 0.90], skirt_uv_fb,
                  pivot=[-3.6, 21.1, 2.0], rotation=[0, 28.0, 4.5]),
    ]
    bones.append(make_bone("BackSkirt", "Skirt", [0, 21.1, 2.15], rotation=[11.0, 0, 0], cubes=back_skirt_cubes))

    # Generously wide side skirt panels bridging front & back seamlessly!
    left_skirt_cubes = [
        make_cube([3.55, 9.85, -3.10], [0.95, 11.3, 6.20], skirt_uv_lr),
    ]
    bones.append(make_bone("LeftSkirt", "Skirt", [3.95, 21.1, 0.0], rotation=[0, 0, -11.5], cubes=left_skirt_cubes))

    right_skirt_cubes = [
        make_cube([-4.50, 9.85, -3.10], [0.95, 11.3, 6.20], skirt_uv_lr),
    ]
    bones.append(make_bone("RightSkirt", "Skirt", [-3.95, 21.1, 0.0], rotation=[0, 0, 11.5], cubes=right_skirt_cubes))

    bones.append(make_bone("molang", "Root", [0, -0.35, 0]))

    main_json = {
        "format_version": "1.12.0",
        "minecraft:geometry": [
            {
                "description": {
                    "identifier": "geometry.shiraishi_ayane",
                    "texture_width": atlas.w,
                    "texture_height": atlas.h,
                    "visible_bounds_width": 5,
                    "visible_bounds_height": 6,
                    "visible_bounds_offset": [0, 1.5, 0],
                },
                "bones": bones,
            }
        ],
    }

    arm_json = {
        "format_version": "1.12.0",
        "minecraft:geometry": [
            {
                "description": {
                    "identifier": "geometry.shiraishi_ayane_arm",
                    "texture_width": atlas.w,
                    "texture_height": atlas.h,
                    "visible_bounds_width": 2,
                    "visible_bounds_height": 2,
                    "visible_bounds_offset": [0, 0.5, 0],
                },
                "bones": [
                    make_bone("RightArm", None, [-5, 22, 0], cubes=[
                        make_cube([-7.0, 15.0, -2.0], [3.5, 9.0, 3.5], {
                            "north": copy.deepcopy(uv_sleeve_cuff),
                            "south": copy.deepcopy(uv_sleeve_cuff),
                            "east":  copy.deepcopy(uv_sleeve_cuff),
                            "west":  copy.deepcopy(uv_sleeve_cuff),
                            "up":    copy.deepcopy(uv_navy),
                            "down":  copy.deepcopy(uv_navy_deep),
                        }),
                        make_cube([-6.7, 12.5, -1.7], [2.9, 2.6, 2.9], atlas.box_all_same(uv_skin_hand)),
                    ])
                ],
            }
        ],
    }

    return main_json, arm_json, atlas.img


def build_animations():
    """Preserve all 50 official YSM animations and tailor skirt clearance & schoolgirl sit pose cleanly."""
    data = json.loads(DEFAULT_ANIM_SRC.read_text(encoding="utf-8"))
    anims = data.get("animations", {})

    if "walk" in anims:
        b = anims["walk"].setdefault("bones", {})
        b["FrontSkirt"] = {"rotation": {"0.0": [-20, 0, 0], "0.25": [-12, 0, 0], "0.5": [-20, 0, 0], "0.75": [-12, 0, 0], "1.0": [-20, 0, 0]}}
        b["BackSkirt"]  = {"rotation": {"0.0": [18, 0, 0], "0.25": [10, 0, 0], "0.5": [18, 0, 0], "0.75": [10, 0, 0], "1.0": [18, 0, 0]}}
    if "run" in anims:
        b = anims["run"].setdefault("bones", {})
        b["FrontSkirt"] = {"rotation": {"0.0": [-34, 0, 0], "0.3333": [-26, 0, 0], "0.6667": [-34, 0, 0]}}
        b["BackSkirt"]  = {"rotation": {"0.0": [32, 0, 0], "0.3333": [24, 0, 0], "0.6667": [32, 0, 0]}}
    if "jump" in anims:
        b = anims["jump"].setdefault("bones", {})
        # Extra front skirt clearance + slight lift so raised knee clears the midi skirt cleanly!
        b["FrontSkirt"] = {"rotation": [-66, 0, 0], "position": [0, 0.6, -0.7]}
        b["BackSkirt"]  = {"rotation": [24, 0, 0]}
        b["LeftSkirt"]  = {"rotation": [-18, 0, -14]}
        b["RightSkirt"] = {"rotation": [-18, 0, 14]}

    # Graceful schoolgirl chair/bench sit pose (knees together bent 90 deg, hands resting neatly on lap!)
    anims["sit"] = {
        "loop": True,
        "bones": {
            "Root":          {"position": [0, -7.5, 0], "rotation": [0, 0, 0]},
            "UpBody":        {"rotation": [5, 0, 0]},
            "Head":          {"rotation": [-4, 4, 0]},
            "LeftArm":       {"rotation": [-34, 6, 6]},
            "LeftForeArm":   {"rotation": [-24, -18, 0]},
            "RightArm":      {"rotation": [-34, -6, -6]},
            "RightForeArm":  {"rotation": [-24, 18, 0]},
            "LeftLeg":       {"rotation": [-78, 3, 0]},
            "LeftLowerLeg":  {"rotation": [76, 0, 0]},
            "LeftFoot":      {"rotation": [4, 0, 0]},
            "RightLeg":      {"rotation": [-78, -3, 0]},
            "RightLowerLeg": {"rotation": [76, 0, 0]},
            "RightFoot":     {"rotation": [4, 0, 0]},
            "FrontSkirt":    {"rotation": [-76, 0, 0], "position": [0, 1.1, -1.0]},
            "BackSkirt":     {"rotation": [12, 0, 0]},
            "LeftSkirt":     {"rotation": [-38, 0, -12]},
            "RightSkirt":    {"rotation": [-38, 0, 12]},
            "LongHair":      {"rotation": [8, 0, 0]},
        },
    }

    return data


def build_ysm_manifest():
    return {
        "spec": 2,
        "metadata": {
            "name": "白石绫音 (Shiraishi Ayane)",
            "tips": "千岁樱女高 高一A班 — 幻想校园世界观 YSM 风格原型模型",
            "license": {"type": "All Rights Reserved"},
            "authors": [{"name": "School Model Prototype", "role": "Model & Texture"}],
        },
        "properties": {
            "height_scale": 0.7,
            "width_scale": 0.7,
            "extra_animation_names": [],
            "default_texture": "textures/default.png",
        },
        "files": {
            "player": {
                "model": {
                    "main": "models/main.json",
                    "arm": "models/arm.json",
                },
                "texture": ["textures/default.png"],
                "animation": {
                    "main": "animations/main.animation.json",
                },
            }
        },
    }


def main():
    (OUT_DIR / "models").mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "textures").mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "animations").mkdir(parents=True, exist_ok=True)

    main_json, arm_json, tex_img = build_shiraishi_model()
    anim_json = build_animations()
    ysm_json = build_ysm_manifest()

    (OUT_DIR / "models/main.json").write_text(json.dumps(main_json, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT_DIR / "models/arm.json").write_text(json.dumps(arm_json, ensure_ascii=False, indent=2), encoding="utf-8")
    tex_img.save(OUT_DIR / "textures/default.png")
    (OUT_DIR / "animations/main.animation.json").write_text(json.dumps(anim_json, ensure_ascii=False), encoding="utf-8")
    (OUT_DIR / "ysm.json").write_text(json.dumps(ysm_json, ensure_ascii=False, indent=2), encoding="utf-8")

    n_bones = len(main_json["minecraft:geometry"][0]["bones"])
    n_cubes = sum(len(b.get("cubes", [])) for b in main_json["minecraft:geometry"][0]["bones"])
    print(f"Generated polished YSM pack at: {OUT_DIR}")
    print(f"  bones={n_bones}, cubes={n_cubes}, texture={tex_img.size}, animations={len(anim_json.get('animations', {}))}")


if __name__ == "__main__":
    main()
