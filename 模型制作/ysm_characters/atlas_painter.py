"""Authentic YSM-style 256x256 RGBA pixel-art texture atlas painter.

Crafted directly from studying `builtin/default`, `End-夜影`, and `爱丽丝-女仆`:
  - Clean, luminous Neutral face with ZERO blocky lips or nose dots.
  - Bold, jewel-like rectangular anime pixel eyes (low-set, 3-band iris gradient + crisp white highlights).
  - Smooth painterly YSM hair tiles (chunky harmonious pixel shading, zero noisy stripes).
  - Minimalist cute YSM expression overlays (happy `^ ^` eyes, sparkling tears, comic anger mark, tiny clean mouths).
  - Crisp sailor uniforms, 3 tailored teacher outfits, kraft paper bag w/ torn eye holes, and all accessories.
"""

from __future__ import annotations
import math
from PIL import Image
from .specs import YSMCharSpec

TEX_W = 256
TEX_H = 256


# =============================================================================
# Color Utilities & Harmonious Anime Palette Builders
# =============================================================================
def clamp8(v: float) -> int:
    return max(0, min(255, int(round(v))))


def rgba(rgb: tuple[int, int, int], a: int = 255) -> tuple[int, int, int, int]:
    return (clamp8(rgb[0]), clamp8(rgb[1]), clamp8(rgb[2]), clamp8(a))


def lerp_rgb(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    t = max(0.0, min(1.0, t))
    return (
        clamp8(a[0] + (b[0] - a[0]) * t),
        clamp8(a[1] + (b[1] - a[1]) * t),
        clamp8(a[2] + (b[2] - a[2]) * t),
    )


def lerp_rgba(a: tuple[int, int, int, int], b: tuple[int, int, int, int], t: float) -> tuple[int, int, int, int]:
    t = max(0.0, min(1.0, t))
    return (
        clamp8(a[0] + (b[0] - a[0]) * t),
        clamp8(a[1] + (b[1] - a[1]) * t),
        clamp8(a[2] + (b[2] - a[2]) * t),
        clamp8(a[3] + (b[3] - a[3]) * t),
    )


def shift_rgb(rgb: tuple[int, int, int], mul: float, cool_shadow: bool = False) -> tuple[int, int, int]:
    r, g, b = rgb
    if mul < 1.0 and cool_shadow:
        return (clamp8(r * mul * 0.95), clamp8(g * mul * 0.97), clamp8(b * mul * 1.06 + 5))
    return (clamp8(r * mul), clamp8(g * mul), clamp8(b * mul))


def make_hair_palette(base: tuple[int, int, int]) -> dict[str, tuple[int, int, int, int]]:
    """Derive a clean 5-tone painterly YSM hair ramp (inspired by default & End-夜影)."""
    lum = 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2]
    if lum < 55:
        deep = (max(14, base[0] - 10), max(14, base[1] - 10), max(20, base[2] - 6))
        shadow = (max(24, base[0] - 2), max(24, base[1] - 2), max(32, base[2] + 4))
        mid = (min(255, base[0] + 14), min(255, base[1] + 14), min(255, base[2] + 20))
        light = (min(255, base[0] + 36), min(255, base[1] + 36), min(255, base[2] + 48))
        hi = (min(255, base[0] + 64), min(255, base[1] + 66), min(255, base[2] + 82))
    elif lum > 220:
        deep = lerp_rgb(base, (164, 168, 198), 0.52)
        shadow = lerp_rgb(base, (196, 198, 222), 0.42)
        mid = base
        light = lerp_rgb(base, (255, 255, 255), 0.55)
        hi = (255, 255, 255)
    else:
        deep = shift_rgb(base, 0.68, cool_shadow=True)
        shadow = shift_rgb(base, 0.84, cool_shadow=True)
        mid = base
        light = lerp_rgb(base, (255, 252, 248), 0.24)
        hi = lerp_rgb(base, (255, 255, 255), 0.46)
    return {
        "deep": rgba(deep),
        "shadow": rgba(shadow),
        "mid": rgba(mid),
        "light": rgba(light),
        "hi": rgba(hi),
    }


def make_skin_palette(skin_kind: str) -> dict[str, tuple[int, int, int, int]]:
    if skin_kind == "pale":
        return {
            "base": (254, 244, 240, 255),
            "light": (255, 250, 248, 255),
            "shadow": (240, 214, 208, 255),
            "deep": (222, 186, 180, 255),
            "blush": (250, 186, 192, 255),
            "dark_circle": (204, 184, 198, 255),
        }
    if skin_kind == "tan":
        return {
            "base": (236, 198, 168, 255),
            "light": (246, 212, 182, 255),
            "shadow": (212, 166, 136, 255),
            "deep": (188, 140, 112, 255),
            "blush": (234, 152, 146, 255),
            "dark_circle": (182, 144, 128, 255),
        }
    return {
        "base": (254, 238, 228, 255),
        "light": (255, 246, 238, 255),
        "shadow": (242, 208, 192, 255),
        "deep": (222, 178, 162, 255),
        "blush": (250, 182, 184, 255),
        "dark_circle": (204, 176, 184, 255),
    }


# =============================================================================
# Pixel Canvas Helper
# =============================================================================
class PixelAtlas:
    def __init__(self, w: int = TEX_W, h: int = TEX_H):
        self.w = w
        self.h = h
        self.img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        self.px = self.img.load()

    def set(self, x: int, y: int, col: tuple[int, int, int, int]):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[x, y] = col

    def blend(self, x: int, y: int, col: tuple[int, int, int, int], t: float):
        if 0 <= x < self.w and 0 <= y < self.h:
            bg = self.px[x, y]
            if bg[3] == 0:
                self.px[x, y] = (col[0], col[1], col[2], clamp8(col[3] * t))
            else:
                self.px[x, y] = (
                    clamp8(bg[0] * (1 - t) + col[0] * t),
                    clamp8(bg[1] * (1 - t) + col[1] * t),
                    clamp8(bg[2] * (1 - t) + col[2] * t),
                    max(bg[3], col[3]),
                )

    def rect(self, x: int, y: int, w: int, h: int, col: tuple[int, int, int, int]):
        for yy in range(max(0, y), min(self.h, y + h)):
            for xx in range(max(0, x), min(self.w, x + w)):
                self.px[xx, yy] = col

    def hline(self, x: int, y: int, w: int, col: tuple[int, int, int, int]):
        self.rect(x, y, w, 1, col)

    def vline(self, x: int, y: int, h: int, col: tuple[int, int, int, int]):
        self.rect(x, y, 1, h, col)

    def save(self, path: str):
        self.img.save(path, "PNG")


# =============================================================================
# Atlas Layout (256 x 256)
# =============================================================================
ATLAS_REGIONS = {
    # Row 0 (y=0..31): Head & Face (clean 16x16 authentic YSM pixel grid!) + Paper bag
    "head_front":       (0,   0, 16, 16),
    "head_side_r":      (16,  0, 16, 16),
    "head_side_l":      (32,  0, 16, 16),
    "head_back":        (48,  0, 16, 16),
    "head_top":         (64,  0, 16, 16),
    "head_bottom":      (80,  0, 16, 16),
    "paper_bag_front":  (192, 0, 32, 32),
    "paper_bag_side":   (224, 0, 32, 32),

    # Row 1 (y=32..63): Clean Painterly Hair Tiles (chunky 16x16 / 16x24 YSM texels!)
    "hair_outer":       (0,   32, 16, 24),
    "hair_outer_hi":    (16,  32, 16, 24),
    "hair_inner":       (32,  32, 16, 24),
    "hair_tip":         (48,  32, 16, 24),
    "hair_split":       (64,  32, 16, 24),   # White botanical floral half for 若岛春菜
    "hair_streak":      (80,  32, 16, 24),
    "hair_crown":       (96,  32, 16, 16),
    "hair_crown_split": (112, 32, 16, 16),
    "paper_bag_back":   (208, 32, 32, 32),
    "paper_bag_top":    (240, 32, 16, 16),

    # Row 2 (y=64..95): Authentic YSM Eyes, Lashes, Brows & Minimalist Expressions
    "eye_r_iris":       (0,   64, 12, 16),
    "eye_l_iris":       (12,  64, 12, 16),
    "eye_white":        (24,  64, 12, 16),
    "eyelid_r":         (36,  64, 12, 6),
    "eyelid_l":         (36,  70, 12, 6),
    "eyelid_happy_r":   (48,  64, 12, 8),    # Curved `^` happy smiling eye!
    "eyelid_happy_l":   (48,  72, 12, 8),
    "eyelid_closed":    (60,  64, 12, 6),    # Crisp horizontal blink line
    "eyebrow":          (72,  64, 12, 4),
    # Minimalist cute anime expressions (NO boxy thick lip frames!)
    "mouth_smile":      (84,  64, 12, 8),    # Tiny cute open anime `D` smile
    "mouth_cry":        (96,  64, 12, 8),    # Delicate wavy sad pout
    "mouth_angry":      (108, 64, 12, 8),    # Sharp tiny anime `^` frown
    "mouth_surprised":  (120, 64, 12, 8),    # Tiny round `o` dot
    "mouth_thinking":   (132, 64, 12, 8),    # Tiny subtle tilted `~`
    "tear_drop":        (144, 64, 8,  12),   # Sparkling pixel tears
    "blush_plate":      (152, 64, 12, 6),    # Soft pixel blush lines
    "anger_mark":       (164, 64, 12, 12),   # Cute anime comic anger vein
    "glasses_lens":     (208, 64, 24, 16),
    "glasses_frame":    (232, 64, 16, 16),

    # Row 3 (y=96..143): Upper body / Torso / Collar / Scarf / Sleeves
    "torso_front":      (0,   96, 32, 40),
    "torso_back":       (32,  96, 32, 40),
    "torso_side":       (64,  96, 20, 40),
    "breast_front":     (84,  96, 28, 20),
    "collar_back":      (112, 96, 32, 24),
    "collar_front":     (144, 96, 32, 24),
    "scarf_tie":        (176, 96, 16, 28),
    "sleeve_upper":     (192, 96, 16, 28),
    "sleeve_forearm":   (208, 96, 16, 28),
    "skin_hand":        (224, 96, 16, 16),
    "skin_neck":        (224, 112, 16, 16),
    "sleeve_forearm_r": (240, 96, 16, 28),

    # Row 4 (y=144..199): Skirt, Thighs, Lower Legs (socks/tights/trousers), Shoes
    "skirt_panel":      (0,   144, 32, 40),
    "skirt_side":       (32,  144, 24, 40),
    "thigh_tex":        (56,  144, 16, 32),
    "lower_leg":        (72,  144, 16, 36),
    "shoe_front":       (88,  144, 16, 16),
    "shoe_side":        (104, 144, 20, 16),
    "shoe_top":         (124, 144, 16, 20),
    "shoe_sole":        (140, 144, 16, 16),
    "pelvis_tex":       (156, 144, 28, 16),

    # Row 5 (y=200..255): Accessories & Swatches & Dustie
    "acc_white":        (0,   200, 16, 16),
    "acc_silver":       (16,  200, 16, 16),
    "acc_gold":         (32,  200, 16, 16),
    "acc_bronze":       (48,  200, 16, 16),
    "acc_red":          (64,  200, 16, 16),
    "acc_pink":         (80,  200, 16, 16),
    "acc_black":        (96,  200, 16, 16),
    "acc_emerald":      (112, 200, 16, 16),
    "acc_lime":         (128, 200, 16, 16),
    "acc_bandaid":      (144, 200, 16, 16),
    "acc_ribbon":       (160, 200, 16, 32),
    "acc_bird_white":   (176, 200, 16, 16),
    "acc_bird_bronze":  (192, 200, 16, 16),
    "acc_star_silver":  (208, 200, 16, 16),
    "acc_leaf_white":   (224, 200, 16, 16),
    "acc_snowflake":    (240, 200, 16, 16),
    "dustie_top":       (0,   224, 32, 32),
    "dustie_side":      (32,  224, 32, 16),
    "dustie_bottom":    (64,  224, 32, 32),
}


# =============================================================================
# Smooth Painterly YSM Hair Tiles (Zero Noisy Stripes!)
# =============================================================================
def _paint_ysm_hair_tile(
    atlas: PixelAtlas, x0: int, y0: int, w: int, h: int,
    pal: dict[str, tuple[int, int, int, int]],
    tip_pal: dict[str, tuple[int, int, int, int]] | None = None,
    halo: bool = True,
    bright_crown: bool = False,
    floral: bool = False,
):
    """Paint clean, painterly official-YSM style hair block (smooth vertical gradient + crisp pixel halo)."""
    for y in range(h):
        yf = y / max(1, h - 1)
        tip_t = 0.0
        if tip_pal is not None and yf > 0.45:
            tip_t = min(1.0, (yf - 0.45) / 0.42)

        for x in range(w):
            # Very gentle, clean painterly shading (just like default.png & End-夜影!)
            if bright_crown:
                base_c = lerp_rgba(pal["mid"], pal["light"], 0.45) if yf < 0.5 else pal["mid"]
            elif yf < 0.16:
                base_c = lerp_rgba(pal["mid"], pal["shadow"], 0.35)
            elif yf > 0.78:
                base_c = lerp_rgba(pal["mid"], pal["shadow"], (yf - 0.78) / 0.22 * 0.55)
            else:
                base_c = pal["mid"]

            # Subtle edge occlusion on far left/right 1px of strand block
            if x == 0 or x == w - 1:
                base_c = lerp_rgba(base_c, pal["shadow"], 0.30)
            elif x in (w // 3, (2 * w) // 3):
                base_c = lerp_rgba(base_c, pal["light"], 0.18)

            # Ombre tip transition
            if tip_t > 0.0 and tip_pal is not None:
                tc = tip_pal["mid"]
                if x == 0 or x == w - 1:
                    tc = lerp_rgba(tc, tip_pal["shadow"], 0.30)
                base_c = lerp_rgba(base_c, tc, tip_t)

            # Clean crisp 2-row anime halo highlight band (characteristic of default.png!)
            if halo and 0.24 <= yf <= 0.36:
                if 2 <= x <= w - 3 and (x % 4 != 0):
                    base_c = lerp_rgba(base_c, pal["hi"], 0.45)

            atlas.set(x0 + x, y0 + y, base_c)

    # Botanical flowers & leaves for 若岛春菜's white half
    if floral:
        spots = [
            (3, 5, (246, 148, 168, 255)), (10, 4, (246, 198, 118, 255)),
            (6, 12, (244, 134, 158, 255)), (12, 14, (120, 186, 116, 255)),
            (4, 18, (118, 184, 114, 255)), (9, 19, (246, 162, 174, 255)),
        ]
        for fx, fy, fc in spots:
            if fx + 1 < w and fy + 1 < h:
                atlas.set(x0 + fx, y0 + fy, fc)
                atlas.set(x0 + fx + 1, y0 + fy, fc)
                atlas.set(x0 + fx, y0 + fy + 1, (120, 186, 116, 255) if fc[0] > 200 else (246, 186, 132, 255))


# =============================================================================
# Authentic Clean YSM Head & Face (NO Lips / NO Nose Dot on Neutral!)
# =============================================================================
def _paint_head_faces(atlas: PixelAtlas, spec: YSMCharSpec, skin: dict, hair_pal: dict, split_pal: dict | None):
    """Paint clean 16x16 authentic YSM head faces (matching builtin/default & End-夜影)."""
    # 1) Front Face (16x16): ULTRA-CLEAN luminous anime skin, ZERO blocky mouth/nose!
    x0, y0, w, h = ATLAS_REGIONS["head_front"]
    atlas.rect(x0, y0, w, h, skin["base"])
    # Soft hairline band at top 3px + subtle warm forehead shadow
    for x in range(w):
        hp = split_pal if (split_pal is not None and x >= w // 2) else hair_pal
        atlas.rect(x0 + x, y0, 1, 3, hp["mid"])
        atlas.blend(x0 + x, y0 + 3, skin["shadow"], 0.45)
    # Very gentle 1px side cheek shading & chin softness
    atlas.rect(x0, y0 + 4, 1, h - 5, skin["shadow"])
    atlas.rect(x0 + w - 1, y0 + 4, 1, h - 5, skin["shadow"])
    atlas.hline(x0, y0 + h - 1, w, lerp_rgba(skin["base"], skin["shadow"], 0.55))

    # Cute soft YSM cheek blush (right below outer corners of the low-set big eyes!)
    for bx in (2, 3, 12, 13):
        atlas.blend(x0 + bx, y0 + 13, skin["blush"], 0.48)

    # Dark circles under eyes (神代夏歌, 雨宫弦子, 芥川晴)
    if spec.dark_circles:
        for cx in (2, 3, 4, 5, 10, 11, 12, 13):
            atlas.blend(x0 + cx, y0 + 13, skin["dark_circle"], 0.70)

    # Subtle beauty marks (1 single crisp pixel; 03_amemiya_nauta uses half-size 512px fine mole below)
    mole_col = (72, 54, 52, 255)
    if spec.char_id != "03_amemiya_nauta":
        if spec.mole == "eye_left":
            atlas.set(x0 + 13, y0 + 13, mole_col)
        elif spec.mole in ("lip_left", "mouth_left"):
            atlas.set(x0 + 10, y0 + 14, mole_col)
        elif spec.mole == "mouth_right":
            atlas.set(x0 + 5, y0 + 14, mole_col)

    # Faint cheek scar (鹤见不由美)
    if spec.scars:
        atlas.blend(x0 + 12, y0 + 13, (214, 146, 138, 255), 0.72)
        atlas.blend(x0 + 13, y0 + 14, (214, 146, 138, 255), 0.72)

    # 2) Side Faces (clean skin cheek + side hair)
    for key, hp in [("head_side_r", hair_pal), ("head_side_l", split_pal if split_pal else hair_pal)]:
        sx, sy, sw, sh = ATLAS_REGIONS[key]
        _paint_ysm_hair_tile(atlas, sx, sy, sw, sh, hp, halo=False)
        if key == "head_side_r":
            atlas.rect(sx + sw - 6, sy + 5, 6, sh - 5, skin["base"])
            atlas.rect(sx + sw - 7, sy + 8, 2, 4, skin["shadow"])
        else:
            atlas.rect(sx, sy + 5, 6, sh - 5, skin["base"])
            atlas.rect(sx + 5, sy + 8, 2, 4, skin["shadow"])

    # 3) Back, Top & Bottom of Head
    bx, by, bw, bh = ATLAS_REGIONS["head_back"]
    if split_pal:
        _paint_ysm_hair_tile(atlas, bx, by, bw // 2, bh, split_pal, halo=False, floral=spec.hair_floral_right)
        _paint_ysm_hair_tile(atlas, bx + bw // 2, by, bw // 2, bh, hair_pal, halo=False)
    else:
        _paint_ysm_hair_tile(atlas, bx, by, bw, bh, hair_pal, halo=False)

    tx, ty, tw, th = ATLAS_REGIONS["head_top"]
    if split_pal:
        _paint_ysm_hair_tile(atlas, tx, ty, tw // 2, th, hair_pal, halo=False, bright_crown=True)
        _paint_ysm_hair_tile(atlas, tx + tw // 2, ty, tw // 2, th, split_pal, halo=False, bright_crown=True)
    else:
        _paint_ysm_hair_tile(atlas, tx, ty, tw, th, hair_pal, halo=False, bright_crown=True)

    ux, uy, uw, uh = ATLAS_REGIONS["head_bottom"]
    atlas.rect(ux, uy, uw, uh, skin["shadow"])
    atlas.rect(ux + 2, uy + 2, uw - 4, uh - 4, skin["base"])


# =============================================================================
# Authentic YSM Jewel-Like Rectangular Pixel Eyes & Cute Minimalist Expressions
# =============================================================================
def _paint_ysm_eye_iris(
    atlas: PixelAtlas, x0: int, y0: int, w: int, h: int,
    iris_rgb: tuple[int, int, int],
    pupil_rgb: tuple[int, int, int] | None,
    eye_style: str,
):
    """Paint bold rectangular jewel-like YSM anime iris (matching default, End-夜影, 爱丽丝-女仆!)."""
    lum = 0.299 * iris_rgb[0] + 0.587 * iris_rgb[1] + 0.114 * iris_rgb[2]
    top_dark = shift_rgb(iris_rgb, 0.40, cool_shadow=True) if lum > 65 else (18, 18, 24)
    upper_mid = shift_rgb(iris_rgb, 0.72, cool_shadow=True) if lum > 65 else (32, 32, 42)
    vibrant = iris_rgb
    lower_glow = lerp_rgb(iris_rgb, (255, 255, 255), 0.45) if lum > 55 else lerp_rgb(iris_rgb, (140, 155, 190), 0.48)
    rim_bot = lerp_rgb(iris_rgb, (255, 255, 255), 0.65) if lum > 55 else lerp_rgb(iris_rgb, (175, 190, 225), 0.55)

    # Full crisp rectangular jewel iris (classic YSM signature look!)
    for y in range(h):
        yf = y / max(1, h - 1)
        if yf < 0.22:
            col = rgba(top_dark)
        elif yf < 0.46:
            col = rgba(upper_mid)
        elif yf < 0.74:
            col = rgba(vibrant)
        elif yf < 0.88:
            col = rgba(lower_glow)
        else:
            col = rgba(rim_bot)
        for x in range(w):
            c = col
            # Soft 1px darker outline on outer left/right edges
            if x == 0 or x == w - 1:
                c = lerp_rgba(c, rgba(top_dark), 0.45)
            atlas.set(x0 + x, y0 + y, c)

    # Crisp centered vertical-rectangular pupil
    pc = rgba(pupil_rgb) if pupil_rgb is not None else rgba((18, 16, 26) if lum > 65 else (12, 12, 18))
    atlas.rect(x0 + 3, y0 + 4, w - 6, 6, pc)

    # Signature bright crisp white YSM pixel catchlights (omitted on deadfish eyes!)
    if eye_style != "deadfish":
        white = (255, 255, 255, 255)
        atlas.rect(x0 + 2, y0 + 2, 3, 3, white)        # Big upper-left jewel glint
        atlas.rect(x0 + w - 4, y0 + h - 5, 2, 2, white) # Crisp lower-right spark
        if eye_style == "glow_red":
            atlas.rect(x0 + 3, y0 + h - 4, w - 6, 2, (255, 178, 186, 255))


def _paint_expressions(atlas: PixelAtlas, spec: YSMCharSpec, skin: dict, hair_pal: dict):
    """Paint bold YSM sclera, iris, 3D eyelash eyelids, brows & minimalist cute expressions."""
    # Eye white (sclera) with crisp top shadow band (matching default.png!)
    wx, wy, ww, wh = ATLAS_REGIONS["eye_white"]
    atlas.rect(wx, wy, ww, wh, (254, 254, 255, 255))
    atlas.rect(wx, wy, ww, 3, (226, 228, 240, 255))

    # Right & Left Jewel Irises
    _paint_ysm_eye_iris(atlas, *ATLAS_REGIONS["eye_r_iris"], spec.eye_right, spec.eye_pupil_color, spec.eye_style)
    _paint_ysm_eye_iris(atlas, *ATLAS_REGIONS["eye_l_iris"], spec.eye_left, spec.eye_pupil_color, spec.eye_style)

    # Bold Dark Upper Eyelashes (3D Eyelid cubes, matching default & End-夜影!)
    lash = (34, 26, 36, 255)
    lash_hi = (66, 52, 68, 255)
    for key in ("eyelid_r", "eyelid_l"):
        ex, ey, ew, eh = ATLAS_REGIONS[key]
        atlas.rect(ex, ey, ew, eh, lash)
        atlas.hline(ex + 1, ey, ew - 2, lash_hi)

    # Happy curved `^` smiling eyes (covers eyes cleanly when Smile is active!)
    for key in ("eyelid_happy_r", "eyelid_happy_l"):
        hx, hy, hw, hh = ATLAS_REGIONS[key]
        atlas.rect(hx, hy, hw, hh, skin["base"])
        # Cute thick pixel `^` arch!
        atlas.rect(hx + 3, hy + 2, hw - 6, 2, lash)
        atlas.rect(hx + 1, hy + 4, 3, 2, lash)
        atlas.rect(hx + hw - 4, hy + 4, 3, 2, lash)

    # Closed blink line
    cx, cy, cw, ch = ATLAS_REGIONS["eyelid_closed"]
    atlas.rect(cx, cy, cw, ch, skin["base"])
    atlas.rect(cx + 1, cy + 3, cw - 2, 2, lash)

    # Subtle clean eyebrows (hair-harmonized)
    bx, by, bw, bh = ATLAS_REGIONS["eyebrow"]
    brow_col = hair_pal["deep"] if sum(spec.hair_color) < 560 else (112, 108, 122, 255)
    atlas.rect(bx + 1, by + 1, bw - 2, 2, brow_col)

    # Minimalist cute anime expression cues (NO chunky boxed lips!)
    line_c = (158, 86, 92, 255)
    pink_in = (248, 152, 162, 255)

    # 1) Smile: super cute tiny open anime `D` smile (just 6x4px delicate pixel art!)
    mx, my, mw, mh = ATLAS_REGIONS["mouth_smile"]
    atlas.hline(mx + 3, my + 2, 6, line_c)
    atlas.rect(mx + 4, my + 3, 4, 2, pink_in)
    atlas.hline(mx + 4, my + 5, 4, line_c)

    # 2) Cry: delicate tiny trembling inverted curve
    mx, my, mw, mh = ATLAS_REGIONS["mouth_cry"]
    atlas.hline(mx + 4, my + 3, 4, line_c)
    atlas.set(mx + 3, my + 4, line_c)
    atlas.set(mx + 8, my + 4, line_c)
    atlas.rect(mx + 4, my + 4, 4, 2, pink_in)

    # 3) Angry: crisp tiny sharp anime pout `^`
    mx, my, mw, mh = ATLAS_REGIONS["mouth_angry"]
    atlas.hline(mx + 4, my + 3, 4, line_c)
    atlas.set(mx + 3, my + 4, line_c)
    atlas.set(mx + 8, my + 4, line_c)

    # 4) Surprised: cute tiny round `o` dot
    mx, my, mw, mh = ATLAS_REGIONS["mouth_surprised"]
    atlas.rect(mx + 5, my + 2, 2, 4, pink_in)
    atlas.hline(mx + 5, my + 1, 2, line_c)
    atlas.hline(mx + 5, my + 6, 2, line_c)
    atlas.vline(mx + 4, my + 2, 4, line_c)
    atlas.vline(mx + 7, my + 2, 4, line_c)

    # 5) Thinking: subtle tiny offset line
    mx, my, mw, mh = ATLAS_REGIONS["mouth_thinking"]
    atlas.hline(mx + 5, my + 3, 3, line_c)
    atlas.set(mx + 8, my + 4, line_c)

    # 6) Sparkling pixel tears (Cry)
    tx, ty, tw, th = ATLAS_REGIONS["tear_drop"]
    atlas.rect(tx + 2, ty + 1, 4, 9, (148, 222, 255, 235))
    atlas.rect(tx + 3, ty + 2, 2, 7, (232, 250, 255, 250))
    atlas.rect(tx + 1, ty + 8, 6, 3, (124, 206, 252, 240))

    # 7) Cute anime blush stripes (Smile / Surprised)
    bx, by, bw, bh = ATLAS_REGIONS["blush_plate"]
    atlas.rect(bx + 1, by + 2, bw - 2, 3, (252, 162, 174, 175))
    atlas.set(bx + 3, by + 3, (255, 120, 140, 220))
    atlas.set(bx + 6, by + 3, (255, 120, 140, 220))
    atlas.set(bx + 9, by + 3, (255, 120, 140, 220))

    # 8) Cute anime comic anger mark (Angry, like 爱丽丝-女仆!)
    ax, ay, aw, ah = ATLAS_REGIONS["anger_mark"]
    red_a = (228, 34, 42, 255)
    # 4 tiny L-shaped corners forming the iconic anime `#` anger vein
    atlas.hline(ax + 2, ay + 4, 3, red_a); atlas.vline(ax + 4, ay + 2, 3, red_a)
    atlas.hline(ax + 7, ay + 4, 3, red_a); atlas.vline(ax + 7, ay + 2, 3, red_a)
    atlas.hline(ax + 2, ay + 7, 3, red_a); atlas.vline(ax + 4, ay + 7, 3, red_a)
    atlas.hline(ax + 7, ay + 7, 3, red_a); atlas.vline(ax + 7, ay + 7, 3, red_a)


def _paint_paper_bag(atlas: PixelAtlas):
    """Folded matte kraft paper bag with TWO TORN EYE HOLES aligned to low-set YSM eyes (九部幸子)."""
    base = (206, 174, 134, 255)
    light = (222, 192, 152, 255)
    shadow = (176, 144, 106, 255)
    crease = (146, 116, 82, 255)
    torn_edge = (236, 218, 188, 255)

    x0, y0, w, h = ATLAS_REGIONS["paper_bag_front"]
    atlas.rect(x0, y0, w, h, base)
    for y in range(h):
        for x in range(w):
            if (x * 7 + y * 13) % 19 == 0:
                atlas.set(x0 + x, y0 + y, shadow)
            elif (x * 11 + y * 5) % 23 == 0:
                atlas.set(x0 + x, y0 + y, light)
    atlas.vline(x0 + 1, y0, h, shadow)
    atlas.vline(x0 + w - 2, y0, h, shadow)
    atlas.hline(x0, y0 + 1, w, crease)
    atlas.hline(x0, y0 + h - 1, w, crease)

    # Torn eye holes lowered cleanly to align with authentic low-set YSM eyes (y ~ 18..24)!
    for cx in (8, 23):
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                dist = (dx * dx) / 14.5 + (dy * dy) / 11.0
                px, py = x0 + cx + dx, y0 + 21 + dy
                if dist <= 0.78:
                    atlas.set(px, py, (0, 0, 0, 0))
                elif dist <= 1.15:
                    atlas.set(px, py, torn_edge)

    sx, sy, sw, sh = ATLAS_REGIONS["paper_bag_side"]
    atlas.rect(sx, sy, sw, sh, shadow)
    atlas.rect(sx + 2, sy + 2, sw - 4, sh - 4, base)
    atlas.vline(sx + sw // 2, sy + 4, sh - 8, crease)
    for d in range(8):
        atlas.set(sx + sw // 2 - d, sy + d, crease)
        atlas.set(sx + sw // 2 + d, sy + d, crease)
        atlas.set(sx + sw // 2 - d, sy + sh - 1 - d, crease)
        atlas.set(sx + sw // 2 + d, sy + sh - 1 - d, crease)

    bx, by, bw, bh = ATLAS_REGIONS["paper_bag_back"]
    atlas.rect(bx, by, bw, bh, base)
    atlas.vline(bx + bw // 2, by, bh, shadow)
    atlas.hline(bx, by + 1, bw, crease)
    atlas.hline(bx, by + bh - 1, bw, crease)

    tx, ty, tw, th = ATLAS_REGIONS["paper_bag_top"]
    atlas.rect(tx, ty, tw, th, light)
    atlas.hline(tx, ty + th // 2, tw, crease)
    atlas.rect(tx, ty, tw, 2, shadow)


# =============================================================================
# Outfits, Legs, Shoes & Accessories (Crisp Classic YSM Pixel Art)
# =============================================================================
def _paint_sailor_uniform(atlas: PixelAtlas, spec: YSMCharSpec, skin: dict):
    navy_deep = (24, 34, 62, 255)
    navy_shadow = (32, 46, 80, 255)
    navy_mid = (42, 58, 98, 255)
    navy_hi = (56, 74, 118, 255)
    white = (246, 247, 252, 255)
    white_sh = (212, 218, 232, 255)

    x0, y0, w, h = ATLAS_REGIONS["torso_front"]
    atlas.rect(x0, y0, w, h, navy_mid)
    atlas.rect(x0, y0, 3, h, navy_shadow)
    atlas.rect(x0 + w - 3, y0, 3, h, navy_shadow)
    atlas.hline(x0, y0 + h - 2, w, navy_deep)
    for y in range(16):
        half_v = max(1, 13 - int(y * 0.85))
        cx = w // 2
        if y < 9:
            atlas.rect(x0 + cx - half_v + 4, y0 + y, max(0, (half_v - 4) * 2), 1, navy_deep)
            if y in (2, 4):
                atlas.rect(x0 + cx - half_v + 5, y0 + y, max(0, (half_v - 5) * 2), 1, white)
        for dx in (0, 2):
            if cx - half_v - dx >= 1:
                atlas.set(x0 + cx - half_v - dx, y0 + y, white)
            if cx + half_v + dx < w - 1:
                atlas.set(x0 + cx + half_v + dx, y0 + y, white)
    atlas.rect(x0 + 14, y0 + 13, 4, 4, white)
    atlas.rect(x0 + 13, y0 + 17, 6, 10, white)
    atlas.rect(x0 + 14, y0 + 27, 4, 5, white)
    atlas.vline(x0 + 15, y0 + 18, 12, white_sh)
    atlas.vline(x0 + 16, y0 + 18, 12, white_sh)
    atlas.hline(x0 + 21, y0 + 16, 6, navy_deep)
    atlas.hline(x0 + 21, y0 + 17, 6, navy_hi)

    bx, by, bw, bh = ATLAS_REGIONS["torso_back"]
    atlas.rect(bx, by, bw, bh, navy_mid)
    atlas.rect(bx + 2, by, bw - 4, 15, navy_shadow)
    atlas.hline(bx + 3, by + 13, bw - 6, white)
    atlas.hline(bx + 3, by + 11, bw - 6, white)
    atlas.vline(bx + 3, by, 14, white)
    atlas.vline(bx + 5, by, 12, white)
    atlas.vline(bx + bw - 4, by, 14, white)
    atlas.vline(bx + bw - 6, by, 12, white)
    atlas.hline(bx, by + bh - 2, bw, navy_deep)

    sx, sy, sw, sh = ATLAS_REGIONS["torso_side"]
    atlas.rect(sx, sy, sw, sh, navy_shadow)
    atlas.rect(sx + 3, sy, sw - 6, sh - 2, navy_mid)

    brx, bry, brw, brh = ATLAS_REGIONS["breast_front"]
    atlas.rect(brx, bry, brw, brh, navy_mid)
    atlas.rect(brx, bry + brh - 3, brw, 3, navy_shadow)
    atlas.rect(brx + 11, bry, 6, brh - 2, white)
    atlas.vline(brx + 13, bry + 1, brh - 4, white_sh)
    atlas.vline(brx + 14, bry + 1, brh - 4, white_sh)

    cx, cy, cw, ch = ATLAS_REGIONS["collar_back"]
    atlas.rect(cx, cy, cw, ch, navy_mid)
    atlas.hline(cx + 2, cy + ch - 3, cw - 4, white)
    atlas.hline(cx + 2, cy + ch - 6, cw - 4, white)
    atlas.vline(cx + 2, cy, ch - 2, white)
    atlas.vline(cx + cw - 3, cy, ch - 2, white)

    fx, fy, fw, fh = ATLAS_REGIONS["collar_front"]
    atlas.rect(fx, fy, fw, fh, navy_mid)
    atlas.hline(fx + 2, fy + fh - 3, fw - 4, white)

    tx, ty, tw, th = ATLAS_REGIONS["scarf_tie"]
    atlas.rect(tx, ty, tw, th, white)
    atlas.vline(tx, ty, th, white_sh)
    atlas.vline(tx + tw - 1, ty, th, white_sh)
    atlas.vline(tx + tw // 2, ty + 6, th - 8, white_sh)

    ux, uy, uw, uh = ATLAS_REGIONS["sleeve_upper"]
    atlas.rect(ux, uy, uw, uh, navy_mid)
    atlas.rect(ux, uy, 3, uh, navy_shadow)
    atlas.rect(ux + uw - 3, uy, 3, uh, navy_shadow)

    for key in ("sleeve_forearm", "sleeve_forearm_r"):
        ax, ay, aw, ah = ATLAS_REGIONS[key]
        atlas.rect(ax, ay, aw, ah, navy_mid)
        atlas.rect(ax, ay, 2, ah, navy_shadow)
        atlas.rect(ax + aw - 2, ay, 2, ah, navy_shadow)
        atlas.hline(ax, ay + ah - 6, aw, white)
        atlas.hline(ax, ay + ah - 4, aw, white)
        atlas.hline(ax, ay + ah - 2, aw, white)

    for key in ("skirt_panel", "skirt_side"):
        px, py, pw, ph = ATLAS_REGIONS[key]
        for x in range(pw):
            mod = x % 4
            col = navy_deep if mod == 0 else (navy_shadow if mod == 1 else (navy_hi if mod == 2 else navy_mid))
            atlas.vline(px + x, py, ph, col)
        atlas.rect(px, py, pw, 3, navy_deep)
        atlas.hline(px, py + ph - 1, pw, navy_deep)

    plx, ply, plw, plh = ATLAS_REGIONS["pelvis_tex"]
    atlas.rect(plx, ply, plw, plh, navy_deep)


def _paint_teacher_outfit(atlas: PixelAtlas, spec: YSMCharSpec, skin: dict):
    if spec.outfit == "teacher_sumire":
        blazer = (44, 46, 52, 255)
        blazer_sh = (30, 32, 38, 255)
        offwhite = (242, 239, 232, 255)
        brick = (164, 76, 78, 255)
        navy_inner = (46, 54, 78, 255)
        navy_sh = (34, 40, 60, 255)

        x0, y0, w, h = ATLAS_REGIONS["torso_front"]
        atlas.rect(x0, y0, w, h, blazer)
        atlas.rect(x0 + 10, y0, 12, h, navy_inner)
        atlas.rect(x0 + 11, y0, 10, 4, navy_sh)
        atlas.rect(x0 + 1, y0 + 18, 9, 20, offwhite)
        atlas.rect(x0 + 22, y0 + 2, 9, 10, offwhite)
        atlas.vline(x0 + 24, y0 + 12, 26, brick)
        atlas.hline(x0 + 22, y0 + 22, 9, brick)

        bx, by, bw, bh = ATLAS_REGIONS["torso_back"]
        atlas.rect(bx, by, bw, bh, blazer)
        atlas.rect(bx + 15, by + 13, 13, 9, offwhite)
        atlas.rect(bx + 5, by + 20, 12, 6, brick)
        atlas.vline(bx + 6, by + 2, 20, brick)

        sx, sy, sw, sh = ATLAS_REGIONS["torso_side"]
        atlas.rect(sx, sy, sw, sh, blazer_sh)
        atlas.rect(sx + 6, sy + 2, 8, 8, offwhite)
        atlas.vline(sx + 9, sy + 10, 26, brick)

        brx, bry, brw, brh = ATLAS_REGIONS["breast_front"]
        atlas.rect(brx, bry, brw, brh, blazer)
        atlas.rect(brx + 8, bry, 12, brh, navy_inner)
        atlas.rect(brx + 20, bry + 1, 7, 8, offwhite)

        ux, uy, uw, uh = ATLAS_REGIONS["sleeve_upper"]
        atlas.rect(ux, uy, uw, uh, blazer)
        atlas.rect(ux + uw - 4, uy, 4, uh, offwhite)
        for key in ("sleeve_forearm", "sleeve_forearm_r"):
            ax, ay, aw, ah = ATLAS_REGIONS[key]
            atlas.rect(ax, ay, aw, ah, blazer)
            atlas.rect(ax, ay + ah - 3, aw, 3, navy_sh)
        atlas.rect(ATLAS_REGIONS["pelvis_tex"][0], ATLAS_REGIONS["pelvis_tex"][1], 28, 16, navy_inner)

    elif spec.outfit == "teacher_genko":
        camel = (218, 186, 140, 255)
        camel_sh = (188, 154, 110, 255)
        cream = (246, 240, 224, 255)
        cream_sh = (224, 214, 194, 255)
        black_sk = (32, 34, 38, 255)
        black_sh = (22, 24, 28, 255)

        x0, y0, w, h = ATLAS_REGIONS["torso_front"]
        atlas.rect(x0, y0, w, h, camel)
        atlas.rect(x0 + 10, y0, 12, 30, cream)
        atlas.rect(x0 + 13, y0, 6, 6, skin["base"])
        atlas.rect(x0 + 15, y0 + 6, 2, 2, (82, 62, 48, 255))
        for y in range(22):
            atlas.vline(x0 + 9 + y // 6, y0 + y, 1, camel_sh)
            atlas.vline(x0 + 22 - y // 6, y0 + y, 1, camel_sh)
        atlas.rect(x0 + 10, y0 + 30, 12, 10, black_sk)
        atlas.hline(x0 + 3, y0 + 28, 6, camel_sh)
        atlas.hline(x0 + 23, y0 + 28, 6, camel_sh)

        bx, by, bw, bh = ATLAS_REGIONS["torso_back"]
        atlas.rect(bx, by, bw, bh, camel)
        atlas.vline(bx + bw // 2, by, bh, camel_sh)
        atlas.hline(bx, by + bh - 2, bw, camel_sh)

        sx, sy, sw, sh = ATLAS_REGIONS["torso_side"]
        atlas.rect(sx, sy, sw, sh, camel_sh)
        atlas.rect(sx + 3, sy, sw - 6, sh, camel)

        brx, bry, brw, brh = ATLAS_REGIONS["breast_front"]
        atlas.rect(brx, bry, brw, brh, camel)
        atlas.rect(brx + 8, bry, 12, brh, cream)
        atlas.vline(brx + 14, bry, brh, cream_sh)

        ux, uy, uw, uh = ATLAS_REGIONS["sleeve_upper"]
        atlas.rect(ux, uy, uw, uh, camel)
        atlas.rect(ux, uy, 2, uh, camel_sh)
        for key in ("sleeve_forearm", "sleeve_forearm_r"):
            ax, ay, aw, ah = ATLAS_REGIONS[key]
            atlas.rect(ax, ay, aw, ah, camel)
            atlas.rect(ax, ay + ah - 2, aw, 2, cream)

        for key in ("skirt_panel", "skirt_side"):
            px, py, pw, ph = ATLAS_REGIONS[key]
            atlas.rect(px, py, pw, ph, black_sk)
            atlas.rect(px, py, 3, ph, black_sh)
            atlas.rect(px + pw - 3, py, 3, ph, black_sh)
            atlas.hline(px, py + ph - 1, pw, black_sh)
        atlas.rect(ATLAS_REGIONS["pelvis_tex"][0], ATLAS_REGIONS["pelvis_tex"][1], 28, 16, black_sk)

    elif spec.outfit == "teacher_fuyumi":
        sage = (122, 138, 118, 255)
        sage_sh = (96, 112, 94, 255)
        sage_hi = (142, 158, 138, 255)
        terra = (192, 102, 82, 255)
        terra_sh = (162, 82, 64, 255)
        belt = (62, 44, 34, 255)
        buckle = (196, 198, 204, 255)
        pants = (40, 48, 62, 255)

        x0, y0, w, h = ATLAS_REGIONS["torso_front"]
        atlas.rect(x0, y0, w, h, sage)
        atlas.rect(x0 + 8, y0 + 2, 16, h - 6, terra)
        atlas.rect(x0 + 11, y0, 10, 4, skin["base"])
        atlas.hline(x0 + 10, y0 + 4, 12, terra_sh)
        atlas.rect(x0 + 2, y0 + 10, 5, 7, sage_sh)
        atlas.rect(x0 + w - 7, y0 + 10, 5, 7, sage_sh)
        atlas.rect(x0 + 7, y0 + h - 6, 18, 4, belt)
        atlas.rect(x0 + 14, y0 + h - 6, 4, 4, buckle)
        atlas.rect(x0 + 7, y0 + h - 2, 18, 2, pants)

        bx, by, bw, bh = ATLAS_REGIONS["torso_back"]
        atlas.rect(bx, by, bw, bh, sage)
        atlas.hline(bx, by + 9, bw, sage_sh)
        atlas.vline(bx + bw // 2, by + 9, 10, sage_sh)
        atlas.hline(bx, by + bh - 2, bw, sage_sh)

        sx, sy, sw, sh = ATLAS_REGIONS["torso_side"]
        atlas.rect(sx, sy, sw, sh, sage_sh)
        atlas.rect(sx + 3, sy, sw - 6, sh, sage)

        brx, bry, brw, brh = ATLAS_REGIONS["breast_front"]
        atlas.rect(brx, bry, brw, brh, sage)
        atlas.rect(brx + 6, bry, 16, brh, terra)
        atlas.hline(brx + 6, bry + brh - 2, 16, terra_sh)

        ux, uy, uw, uh = ATLAS_REGIONS["sleeve_upper"]
        atlas.rect(ux, uy, uw, uh, sage)
        atlas.rect(ux, uy, 2, uh, sage_sh)
        scar = (204, 146, 134, 255)
        for key in ("sleeve_forearm", "sleeve_forearm_r"):
            ax, ay, aw, ah = ATLAS_REGIONS[key]
            atlas.rect(ax, ay, aw, 7, sage_hi)
            atlas.hline(ax, ay + 6, aw, sage_sh)
            atlas.rect(ax, ay + 7, aw, ah - 7, skin["base"])
            atlas.rect(ax, ay + 7, 2, ah - 7, skin["shadow"])
            atlas.hline(ax + 4, ay + 14, 7, scar)
            atlas.hline(ax + 6, ay + 19, 5, scar)

        atlas.rect(ATLAS_REGIONS["pelvis_tex"][0], ATLAS_REGIONS["pelvis_tex"][1], 28, 16, pants)


def _paint_legs_and_shoes(atlas: PixelAtlas, spec: YSMCharSpec, skin: dict):
    hx, hy, hw, hh = ATLAS_REGIONS["skin_hand"]
    atlas.rect(hx, hy, hw, hh, skin["base"])
    atlas.rect(hx, hy + hh - 3, hw, 3, skin["shadow"])
    nx, ny, nw, nh = ATLAS_REGIONS["skin_neck"]
    atlas.rect(nx, ny, nw, nh, skin["base"])
    atlas.rect(nx, ny, nw, 4, skin["shadow"])

    tx, ty, tw, th = ATLAS_REGIONS["thigh_tex"]
    lx, ly, lw, lh = ATLAS_REGIONS["lower_leg"]

    if spec.outfit in ("teacher_sumire", "teacher_fuyumi"):
        pant = (42, 48, 70, 255) if spec.outfit == "teacher_sumire" else (38, 46, 60, 255)
        pant_sh = (28, 34, 52, 255)
        pant_hi = (56, 64, 88, 255)
        atlas.rect(tx, ty, tw, th, pant); atlas.rect(tx, ty, 3, th, pant_sh); atlas.vline(tx + tw // 2, ty, th, pant_hi)
        atlas.rect(lx, ly, lw, lh, pant); atlas.rect(lx, ly, 3, lh, pant_sh); atlas.vline(lx + lw // 2, ly, lh, pant_hi)
        if spec.outfit == "teacher_sumire":
            atlas.rect(lx, ly + lh - 4, lw, 4, skin["base"])
    elif spec.legwear == "black_tights":
        tights = (36, 36, 44, 255) if spec.outfit == "sailor_winter" else (52, 48, 54, 255)
        tights_hi = (56, 56, 66, 255) if spec.outfit == "sailor_winter" else (78, 70, 74, 255)
        atlas.rect(tx, ty, tw, th, tights); atlas.rect(tx + 5, ty, 6, th, tights_hi)
        atlas.rect(lx, ly, lw, lh, tights); atlas.rect(lx + 5, ly, 6, lh, tights_hi)
    elif spec.legwear == "white_tights":
        wt = (244, 244, 248, 255); wt_sh = (218, 220, 232, 255)
        atlas.rect(tx, ty, tw, th, wt); atlas.rect(tx, ty, 3, th, wt_sh)
        atlas.rect(lx, ly, lw, lh, wt); atlas.rect(lx, ly, 3, lh, wt_sh)
    else:
        atlas.rect(tx, ty, tw, th, skin["base"]); atlas.rect(tx, ty, 3, th, skin["shadow"])
        atlas.rect(lx, ly, lw, lh, skin["base"]); atlas.rect(lx, ly, 2, lh, skin["shadow"])
        sock_top = ly + int(lh * 0.56)
        atlas.rect(lx, sock_top, lw, ly + lh - sock_top, (246, 247, 252, 255))
        atlas.hline(lx, sock_top, lw, (214, 218, 232, 255))
        atlas.hline(lx, sock_top + 2, lw, (226, 230, 242, 255))

    if spec.footwear == "boots":
        shoe_main, shoe_hi, shoe_sole = (72, 48, 38, 255), (104, 72, 56, 255), (34, 24, 20, 255)
        atlas.rect(lx, ly + lh - 7, lw, 7, shoe_main)
        atlas.hline(lx, ly + lh - 7, lw, shoe_hi)
    elif spec.footwear == "white_sneakers":
        shoe_main, shoe_hi, shoe_sole = (242, 244, 248, 255), (255, 255, 255, 255), (192, 198, 212, 255)
    else:
        shoe_main, shoe_hi, shoe_sole = (28, 30, 36, 255), (78, 84, 98, 255), (18, 18, 22, 255)

    for key in ("shoe_front", "shoe_side", "shoe_top", "shoe_sole"):
        sx, sy, sw, sh = ATLAS_REGIONS[key]
        if key == "shoe_sole":
            atlas.rect(sx, sy, sw, sh, shoe_sole)
        elif key == "shoe_top":
            atlas.rect(sx, sy, sw, sh, shoe_main)
            atlas.rect(sx + 3, sy + 4, sw - 6, 4, shoe_hi)
            if spec.footwear in ("loafers", "heels", "oxfords"):
                in_col = (246, 247, 252, 255) if spec.legwear in ("white_socks", "white_tights") else (
                    (46, 44, 52, 255) if spec.legwear == "black_tights" else skin["base"]
                )
                atlas.rect(sx + 3, sy + sh - 7, sw - 6, 6, in_col)
        else:
            atlas.rect(sx, sy, sw, sh, shoe_main)
            atlas.rect(sx, sy + sh - 3, sw, 3, shoe_sole)
            atlas.hline(sx + 2, sy + 4, sw - 4, shoe_hi)


def _paint_accessories(atlas: PixelAtlas, spec: YSMCharSpec):
    frame_col = (196, 202, 212, 255)
    for acc in spec.accessories:
        if "red" in acc:
            frame_col = (212, 38, 46, 255)
        elif "black" in acc or "half_rim" in acc:
            frame_col = (34, 34, 40, 255)
        elif "double_bridge" in acc:
            frame_col = (188, 196, 210, 255)

    gx, gy, gw, gh = ATLAS_REGIONS["glasses_lens"]
    atlas.rect(gx, gy, gw, gh, (0, 0, 0, 0))
    is_half = "glasses_half_rim" in spec.accessories
    thick = 2 if ("glasses_black_thick" in spec.accessories or "glasses_red_deco" in spec.accessories) else 1
    atlas.rect(gx, gy, gw, thick + 1, frame_col)
    atlas.rect(gx, gy, thick, gh - (4 if is_half else 0), frame_col)
    atlas.rect(gx + gw - thick, gy, thick, gh - (4 if is_half else 0), frame_col)
    if not is_half:
        atlas.rect(gx, gy + gh - thick, gw, thick, frame_col)
    for y in range(thick + 1, gh - (1 if not is_half else 2)):
        for x in range(thick, gw - thick):
            atlas.set(gx + x, gy + y, (224, 240, 255, 52))
    for d in range(5):
        atlas.set(gx + 3 + d, gy + 3 + d, (255, 255, 255, 130))

    fx, fy, fw, fh = ATLAS_REGIONS["glasses_frame"]
    atlas.rect(fx, fy, fw, fh, frame_col)

    swatches = {
        "acc_white": (248, 248, 252, 255),
        "acc_silver": (208, 214, 224, 255),
        "acc_gold": (244, 206, 86, 255),
        "acc_bronze": (152, 102, 62, 255),
        "acc_red": (214, 42, 54, 255),
        "acc_pink": (248, 152, 184, 255),
        "acc_black": (34, 34, 40, 255),
        "acc_emerald": (34, 188, 104, 255),
        "acc_lime": (196, 228, 134, 255),
    }
    for k, c in swatches.items():
        ax, ay, aw, ah = ATLAS_REGIONS[k]
        atlas.rect(ax, ay, aw, ah, c)

    ax, ay, aw, ah = ATLAS_REGIONS["acc_bandaid"]
    atlas.rect(ax, ay, aw, ah, (242, 212, 168, 255))
    atlas.rect(ax + 5, ay + 2, 6, ah - 4, (248, 232, 202, 255))
    for dx in (2, 13):
        for dy in (4, 8, 12):
            atlas.set(ax + dx, ay + dy, (206, 168, 124, 255))

    rx, ry, rw, rh = ATLAS_REGIONS["acc_ribbon"]
    atlas.rect(rx, ry, rw, rh, (246, 248, 252, 170))
    atlas.vline(rx, ry, rh, (226, 232, 242, 210))
    atlas.vline(rx + rw - 1, ry, rh, (226, 232, 242, 210))

    for k, col, eye_c in [
        ("acc_bird_white", (252, 252, 255, 255), (42, 42, 48, 255)),
        ("acc_bird_bronze", (142, 92, 52, 255), (242, 224, 196, 255)),
    ]:
        bx, by, bw, bh = ATLAS_REGIONS[k]
        atlas.rect(bx + 3, by + 5, 9, 6, col)
        atlas.rect(bx + 1, by + 7, 4, 3, col)
        atlas.rect(bx + 11, by + 3, 4, 4, col)
        atlas.rect(bx + 6, by + 3, 4, 3, col)
        atlas.set(bx + 3, by + 7, eye_c)

    sx, sy, sw, sh = ATLAS_REGIONS["acc_star_silver"]
    sc, sc_sh = (232, 238, 248, 255), (164, 174, 194, 255)
    atlas.rect(sx + 6, sy + 2, 4, 12, sc)
    atlas.rect(sx + 2, sy + 6, 12, 4, sc)
    atlas.rect(sx + 4, sy + 4, 8, 8, sc)
    atlas.rect(sx + 6, sy + 6, 4, 4, (255, 255, 255, 255))
    atlas.hline(sx + 4, sy + 11, 8, sc_sh)

    lx, ly, lw, lh = ATLAS_REGIONS["acc_leaf_white"]
    for i in range(12):
        atlas.rect(lx + 2 + i, ly + 12 - i, 3, 2, (250, 250, 254, 255))
        atlas.set(lx + 3 + i, ly + 12 - i, (210, 214, 224, 255))

    nx, ny, nw, nh = ATLAS_REGIONS["acc_snowflake"]
    sn = (224, 242, 255, 255)
    atlas.vline(nx + 7, ny + 2, 12, sn)
    atlas.hline(nx + 2, ny + 7, 12, sn)
    for d in range(-4, 5):
        atlas.set(nx + 7 + d, ny + 7 + d, sn)
        atlas.set(nx + 7 + d, ny + 7 - d, sn)

    dx, dy, dw, dh = ATLAS_REGIONS["dustie_top"]
    atlas.rect(dx, dy, dw, dh, (236, 238, 244, 255))
    atlas.rect(dx + 2, dy + 2, dw - 4, dh - 4, (220, 224, 232, 255))
    atlas.rect(dx + 6, dy + 6, dw - 12, dh - 12, (62, 68, 80, 255))
    atlas.rect(dx + 12, dy + 12, 8, 8, (46, 224, 236, 255))
    atlas.rect(dx + 14, dy + 14, 4, 4, (220, 254, 255, 255))
    dsx, dsy, dsw, dsh = ATLAS_REGIONS["dustie_side"]
    atlas.rect(dsx, dsy, dsw, dsh, (52, 56, 66, 255))
    atlas.hline(dsx, dsy + 4, dsw, (236, 238, 244, 255))
    atlas.hline(dsx + 8, dsy + 8, 16, (46, 224, 236, 255))
    dbx, dby, dbw, dbh = ATLAS_REGIONS["dustie_bottom"]
    atlas.rect(dbx, dby, dbw, dbh, (38, 40, 46, 255))


# =============================================================================
# Public Entrypoint
# =============================================================================
def paint_character_atlas(spec: YSMCharSpec) -> PixelAtlas:
    atlas = PixelAtlas(TEX_W, TEX_H)
    skin = make_skin_palette(spec.skin)
    hair_pal = make_hair_palette(spec.hair_color)
    inner_pal = make_hair_palette(spec.hair_inner_color) if spec.hair_inner_color else make_hair_palette(shift_rgb(spec.hair_color, 0.85, True))
    tip_pal = make_hair_palette(spec.hair_tip_color) if spec.hair_tip_color else None
    split_pal = make_hair_palette(spec.hair_split_color) if spec.hair_split_color else None
    streak_pal = make_hair_palette(spec.hair_streak_color) if spec.hair_streak_color else hair_pal

    # Smooth painterly YSM hair tiles
    _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_outer"], hair_pal, halo=True)
    _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_outer_hi"], hair_pal, halo=False, bright_crown=True)
    _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_inner"], inner_pal, halo=True)
    _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_tip"], hair_pal, tip_pal=tip_pal, halo=True)
    if split_pal is not None:
        _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_split"], split_pal, halo=True, floral=spec.hair_floral_right)
        _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_crown_split"], split_pal, halo=False, bright_crown=True, floral=spec.hair_floral_right)
    else:
        _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_split"], hair_pal, halo=True)
        _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_crown_split"], hair_pal, halo=False, bright_crown=True)
    _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_streak"], streak_pal, halo=True)
    _paint_ysm_hair_tile(atlas, *ATLAS_REGIONS["hair_crown"], hair_pal, halo=False, bright_crown=True)

    # Head, Eyes, Expressions & Paper Bag
    _paint_head_faces(atlas, spec, skin, hair_pal, split_pal)
    _paint_expressions(atlas, spec, skin, hair_pal)
    _paint_paper_bag(atlas)

    # Outfit, Legs, Shoes & Accessories
    if spec.outfit == "sailor_winter":
        _paint_sailor_uniform(atlas, spec, skin)
    elif spec.outfit.startswith("teacher_"):
        _paint_teacher_outfit(atlas, spec, skin)
    _paint_legs_and_shoes(atlas, spec, skin)
    _paint_accessories(atlas, spec)

    # Fine half-size beauty mark for 雨宫泣歌 (2x nearest-neighbor upscale -> 1x1 crisp subtle mole = 1/4 area)
    if spec.char_id == "03_amemiya_nauta" and spec.mole in ("lip_left", "mouth_left"):
        hx, hy, _, _ = ATLAS_REGIONS["head_front"]
        hi_img = atlas.img.resize((atlas.w * 2, atlas.h * 2), Image.NEAREST)
        hi_px = hi_img.load()
        hi_px[hx * 2 + 20, hy * 2 + 28] = (86, 66, 62, 255)
        atlas.img = hi_img
        atlas.w *= 2
        atlas.h *= 2
        atlas.px = hi_px

    return atlas
