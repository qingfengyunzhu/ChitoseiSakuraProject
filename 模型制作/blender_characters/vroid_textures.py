"""
vroid_textures.py
-----------------
Pure Blender + NumPy procedural texture synthesizer built on top of
VRoid Studio's official high-res UV shading maps in `vroid_cache/textures/`.

Generates & caches in `vroid_cache/textures/generated/`:
  - Custom 千岁樱女高 Sailor Uniform textures (navy blouse w/ triple white cuff stripes,
    pleated navy skirt, crisp black/brown loafers, white sneakers, teacher outfits)
  - Warm anime FaceSkin (luminous remap + cheek blush + lip tint + optional moles/eye-bags)
  - Warm anime BodySkin + skin-tight Legwear (white crew socks, knee socks, black/white tights)
  - Custom EyeIris (single color, heterochromia L/R, dual-ring, white pupil, glowing)
  - Custom Hair Gradient/Ombre textures (VRoid official strand highlights + root-to-tip dye)
"""
import hashlib
import os
import bpy
import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(SCRIPT_DIR, "vroid_cache")
TEX_BASE = os.path.join(CACHE_DIR, "textures", "base")
TEX_CLOTH = os.path.join(CACHE_DIR, "textures", "clothing")
TEX_GEN = os.path.join(CACHE_DIR, "textures", "generated")

_ARR_CACHE = {}


def _load_rgba_array(path: str) -> np.ndarray:
    """Load PNG as float32 (H, W, 4) array in [0, 1] with row 0 = bottom (Blender convention)."""
    if path in _ARR_CACHE:
        return _ARR_CACHE[path]
    img = bpy.data.images.load(path, check_existing=True)
    w, h = img.size
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    arr = arr.reshape((h, w, 4))
    _ARR_CACHE[path] = arr
    return arr


def _save_rgba_array(arr: np.ndarray, out_path: str) -> bpy.types.Image:
    """Save float32 (H, W, 4) array to PNG and return loaded Blender Image."""
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    h, w, _ = arr.shape
    arr_c = np.clip(arr, 0.0, 1.0).astype(np.float32)
    img_name = os.path.basename(out_path)
    existing = bpy.data.images.get(img_name)
    if existing is not None:
        bpy.data.images.remove(existing)
    img = bpy.data.images.new(img_name, width=w, height=h, alpha=True)
    img.pixels.foreach_set(arr_c.reshape(-1))
    img.filepath_raw = out_path
    img.file_format = "PNG"
    img.save()
    # Reload cleanly from disk so GLB exporter & packed blend work reliably
    bpy.data.images.remove(img)
    loaded = bpy.data.images.load(out_path, check_existing=True)
    loaded.colorspace_settings.name = "sRGB"
    return loaded


def _cached_image(key: str, builder_fn):
    os.makedirs(TEX_GEN, exist_ok=True)
    path = os.path.join(TEX_GEN, f"{key}.png")
    if os.path.exists(path):
        img = bpy.data.images.load(path, check_existing=True)
        img.colorspace_settings.name = "sRGB"
        return img
    arr = builder_fn()
    return _save_rgba_array(arr, path)


def _col_tag(rgb) -> str:
    return f"{int(rgb[0]*255):02x}{int(rgb[1]*255):02x}{int(rgb[2]*255):02x}"


# ---------------------------------------------------------------------------
# 1. Warm Luminous Anime FaceSkin (+ Blush + Lip + Optional Mole / Dark Circles)
# ---------------------------------------------------------------------------
SKIN_PALETTES = {
    "porcelain": ((0.99, 0.93, 0.90), (0.86, 0.72, 0.69), (0.96, 0.66, 0.68)),
    "fair":      ((0.99, 0.90, 0.85), (0.85, 0.68, 0.62), (0.95, 0.62, 0.62)),
    "warm":      ((0.97, 0.86, 0.79), (0.82, 0.63, 0.56), (0.93, 0.58, 0.57)),
    "tan":       ((0.88, 0.72, 0.60), (0.70, 0.50, 0.40), (0.86, 0.50, 0.46)),
}


def get_face_skin_image(skin_tone="fair", mole=None, dark_circles=False, blush_strength=0.42):
    key = f"face_{skin_tone}_m{mole or 'none'}_dc{int(dark_circles)}_b{int(blush_strength*100)}"

    def build():
        base_col, shadow_col, blush_col = SKIN_PALETTES.get(skin_tone, SKIN_PALETTES["fair"])
        raw = _load_rgba_array(os.path.join(TEX_BASE, "FaceSkin_001_0.png")).copy()
        # VRoid FaceSkin is mid-gray (~0.35..0.62 in sRGB -> ~0.10..0.34 linear? Note: pixels.foreach_get returns sRGB-loaded values in [0,1]!)
        # Actually Blender loads sRGB PNGs as sRGB values directly in `img.pixels` for newly loaded sRGB images!
        lum = raw[:, :, 0]
        # Map lum [0.22 .. 0.62] -> t [0.0 .. 1.0] smoothly so shadows stay crisp and highlights warm!
        t = np.clip((lum - 0.20) / 0.42, 0.0, 1.0)
        # Keep fine dark eyelid/ear line accents crisp (<0.20)
        line_mask = np.clip(lum / 0.20, 0.35, 1.0)

        out = np.ones_like(raw)
        for c in range(3):
            col = shadow_col[c] * (1.0 - t) + base_col[c] * t
            out[:, :, c] = col * line_mask
        out[:, :, 3] = 1.0

        # Composite VRoid Cheek blush (soft anime cheek glow)
        cheek_path = os.path.join(TEX_BASE, "Cheek_101.png")
        if os.path.exists(cheek_path) and blush_strength > 0:
            chk = _load_rgba_array(cheek_path)
            if chk.shape[:2] == out.shape[:2]:
                a = chk[:, :, 3:4] * blush_strength
                for c in range(3):
                    out[:, :, c] = out[:, :, c] * (1.0 - a[:, :, 0]) + blush_col[c] * a[:, :, 0]

        # Composite subtle lip tint
        lip_path = os.path.join(TEX_BASE, "Lip_101.png")
        if os.path.exists(lip_path):
            lip = _load_rgba_array(lip_path)
            if lip.shape[:2] == out.shape[:2]:
                a = lip[:, :, 3:4] * 0.28
                lip_c = (0.94, 0.64, 0.64)
                for c in range(3):
                    out[:, :, c] = out[:, :, c] * (1.0 - a[:, :, 0]) + lip_c[c] * a[:, :, 0]

        H, W, _ = out.shape
        yy, xx = np.mgrid[0:H, 0:W]

        # Optional subtle dark circles under eyes (e.g. sleepless characters)
        if dark_circles:
            for cx in (0.34, 0.66):
                d = ((xx / W - cx) / 0.065) ** 2 + ((yy / H - 0.415) / 0.022) ** 2
                m = np.exp(-d * 1.8) * 0.22
                for c, dc_col in enumerate((0.55, 0.48, 0.58)):
                    out[:, :, c] = out[:, :, c] * (1.0 - m) + dc_col * m

        # Optional beauty mole (in Blender row 0 = bottom, so chin/mouth ~0.26, under-eye ~0.41)
        if mole:
            mole_coords = {
                "lip_left":  (0.555, 0.255),
                "lip_right": (0.445, 0.255),
                "chin":      (0.535, 0.235),
                "eye_left":  (0.655, 0.410),
                "eye_right": (0.345, 0.410),
            }
            if mole in mole_coords:
                mx, my = mole_coords[mole]
                d2 = ((xx / W - mx) ** 2 + (yy / H - my) ** 2)
                mm = np.exp(-d2 / (0.0042 ** 2)) * 0.85
                for c in range(3):
                    out[:, :, c] = out[:, :, c] * (1.0 - mm) + 0.16 * mm

        return out

    return _cached_image(key, build)


# ---------------------------------------------------------------------------
# 2. Warm Anime BodySkin + Skin-Tight Legwear (Socks / Knee Socks / Tights)
# ---------------------------------------------------------------------------
LEGWEAR_STYLES = {
    "white_crew_socks":  {"v_top": 0.145, "color": (0.95, 0.96, 0.98), "band": (0.86, 0.88, 0.92)},
    "black_crew_socks":  {"v_top": 0.145, "color": (0.14, 0.15, 0.19), "band": (0.10, 0.11, 0.14)},
    "white_knee_socks":  {"v_top": 0.225, "color": (0.95, 0.96, 0.98), "band": (0.84, 0.86, 0.90)},
    "navy_knee_socks":   {"v_top": 0.225, "color": (0.14, 0.18, 0.30), "band": (0.10, 0.13, 0.24)},
    "black_knee_socks":  {"v_top": 0.225, "color": (0.13, 0.14, 0.18), "band": (0.09, 0.10, 0.13)},
    "black_thigh_highs": {"v_top": 0.345, "color": (0.12, 0.13, 0.17), "band": (0.08, 0.09, 0.12)},
    "black_tights":      {"v_top": 0.505, "color": (0.13, 0.14, 0.18), "band": None},
    "white_tights":      {"v_top": 0.505, "color": (0.94, 0.94, 0.96), "band": None},
    "navy_tights":       {"v_top": 0.505, "color": (0.14, 0.18, 0.30), "band": None},
    "bare_legs":         None,
}


def get_body_skin_image(skin_tone="fair", legwear="white_crew_socks"):
    key = f"body_{skin_tone}_{legwear}"

    def build():
        base_col, shadow_col, _ = SKIN_PALETTES.get(skin_tone, SKIN_PALETTES["fair"])
        raw = _load_rgba_array(os.path.join(TEX_BASE, "BodySkin_F00_0.png")).copy()
        # Downsample 2048 -> 1024 for fast memory & crisp 1k textures in GLB!
        raw = raw[::2, ::2, :]
        lum = raw[:, :, 0]
        t = np.clip((lum - 0.20) / 0.40, 0.0, 1.0)
        line_mask = np.clip(lum / 0.20, 0.45, 1.0)
        out = np.ones_like(raw)
        for c in range(3):
            out[:, :, c] = (shadow_col[c] * (1.0 - t) + base_col[c] * t) * line_mask
        out[:, :, 3] = 1.0

        lw = LEGWEAR_STYLES.get(legwear)
        if lw is not None:
            H, W, _ = out.shape
            # UV v in [0, 1] corresponds directly to row / H (row 0 = v=0 bottom!)
            v_grid = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
            u_grid = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

            # Leg UV islands: u < 0.245 or u > 0.755, v < v_top
            leg_u = (u_grid < 0.245) | (u_grid > 0.755)
            leg_mask = leg_u & (v_grid <= lw["v_top"])

            # Foot UV islands (center-middle): 0.245 <= u <= 0.755 and 0.22 <= v <= 0.42
            foot_mask = (u_grid >= 0.245) & (u_grid <= 0.755) & (v_grid >= 0.215) & (v_grid <= 0.425)
            sock_mask = leg_mask | foot_mask

            # Preserve subtle fabric shading from body lum
            shade = 0.86 + 0.16 * t
            col = lw["color"]
            for c in range(3):
                out[:, :, c] = np.where(sock_mask, col[c] * shade, out[:, :, c])

            # Optional crisp ribbed cuff band at top of sock
            if lw["band"] is not None:
                band_mask = leg_u & (v_grid <= lw["v_top"]) & (v_grid >= lw["v_top"] - 0.012)
                for c in range(3):
                    out[:, :, c] = np.where(band_mask, lw["band"][c] * shade, out[:, :, c])

        return out

    return _cached_image(key, build)


# ---------------------------------------------------------------------------
# 3. EyeIris Texture (Single / Heterochromia L-R / Dual-Ring / White Pupil)
# ---------------------------------------------------------------------------
def get_eye_iris_image(
    iris_left_rgb,
    iris_right_rgb=None,
    outer_ring_rgb=None,
    white_pupil=False,
    glow_boost=1.0,
):
    if iris_right_rgb is None:
        iris_right_rgb = iris_left_rgb
    key = f"iris2_L{_col_tag(iris_left_rgb)}_R{_col_tag(iris_right_rgb)}"
    if outer_ring_rgb is not None:
        key += f"_O{_col_tag(outer_ring_rgb)}"
    if white_pupil:
        key += "_wp"
    if glow_boost != 1.0:
        key += f"_g{int(glow_boost*10)}"

    def build():
        raw = _load_rgba_array(os.path.join(TEX_BASE, "EyeIris_105.png")).copy()
        H, W, _ = raw.shape
        lum = raw[:, :, 0]
        alpha = raw[:, :, 3]
        out = np.zeros_like(raw)
        out[:, :, 3] = alpha

        yy, xx = np.mgrid[0:H, 0:W]
        # CHAR_RIGHT (-X) is LEFT HALF of image (u=0.096..0.403, center ~0.250)
        # CHAR_LEFT  (+X) is RIGHT HALF of image (u=0.597..0.904, center ~0.750)
        for side_mask, rgb, cx in [
            (xx < W // 2, iris_right_rgb, 0.250),
            (xx >= W // 2, iris_left_rgb, 0.750),
        ]:
            # Normalized radial distance inside each iris circle
            rx = (xx / W - cx) / 0.125
            ry = (yy / H - 0.505) / 0.255
            r = np.sqrt(rx * rx + ry * ry)

            # Vibrant anime iris shading (clear luminous color band, crisp lower crescent, deep upper lash shadow!)
            # Note: in Blender row 0 = bottom (yy/H small = lower iris, yy/H large = upper iris)
            v_norm = np.clip((yy / H - 0.24) / 0.52, 0.0, 1.0)  # 0 at bottom of iris, 1 at top
            # Upper lash shadow on top 28%, vibrant full color in mid, luminous bright crescent at bottom!
            top_shadow = np.where(v_norm > 0.66, 1.0 - (v_norm - 0.66) * 1.85, 1.0)
            low_glow = np.exp(-(((rx) / 0.72) ** 2 + ((v_norm - 0.24) / 0.18) ** 2)) * 0.55
            base_val = np.clip((0.88 * top_shadow + low_glow) * (0.78 + lum * 0.55), 0.18, 1.45) * glow_boost

            # Crisp dark outer limbal ring (r > 0.84)
            limbal = np.where(r > 0.84, np.clip(1.0 - (r - 0.84) * 4.5, 0.18, 1.0), 1.0)
            # Crisp pupil center (r < 0.30)
            if white_pupil:
                pupil_fac = np.where(r < 0.30, 1.0, 0.0)
            else:
                pupil_dim = np.where(r < 0.32, np.clip(0.14 + (r / 0.32) ** 2.2 * 0.86, 0.14, 1.0), 1.0)

            for c in range(3):
                if outer_ring_rgb is not None:
                    ring_mix = np.clip((r - 0.52) / 0.26, 0.0, 1.0)
                    col_c = rgb[c] * (1.0 - ring_mix) + outer_ring_rgb[c] * ring_mix
                else:
                    col_c = rgb[c]
                pix = col_c * base_val * limbal + low_glow * 0.22 * (1.0 - col_c * 0.3)
                if white_pupil:
                    pix = pix * (1.0 - pupil_fac * 0.88) + 0.97 * (pupil_fac * 0.88)
                else:
                    pix = pix * pupil_dim
                out[:, :, c] = np.where(side_mask, pix, out[:, :, c])

        return out

    return _cached_image(key, build)


# ---------------------------------------------------------------------------
# 4. Hair Ombre / Highlight Texture (Root -> Tip Gradient * VRoid Strand Tex)
# ---------------------------------------------------------------------------
def get_hair_image(base_rgb, tip_rgb=None):
    if tip_rgb is None:
        tip_rgb = base_rgb
    key = f"hair2_{_col_tag(base_rgb)}_{_col_tag(tip_rgb)}"

    def build():
        raw = _load_rgba_array(os.path.join(TEX_BASE, "N00_000_Hair_01.png")).copy()
        H, W, _ = raw.shape
        # v=1.0 (row H-1, top) = ROOT, v=0.0 (row 0, bottom) = TIP
        v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
        # Smooth anime ombre dip-dye on lower 42% of strand (v < 0.42 -> tip_rgb)
        tip_w = np.clip((0.44 - v) / 0.36, 0.0, 1.0) ** 1.15

        # Gentle vertical anime hair strand sheen + crown angel-ring highlight (avoids dark muddy patches!)
        lum = raw[:, :, 0]
        halo = np.exp(-((v - 0.72) / 0.085) ** 2) * 0.14
        strand_mod = 0.88 + lum * 0.20 + halo

        out = np.ones((H, W, 4), dtype=np.float32)
        for c in range(3):
            grad = base_rgb[c] * (1.0 - tip_w) + tip_rgb[c] * tip_w
            out[:, :, c] = np.clip(grad * strand_mod, 0.0, 1.0)
        return out

    return _cached_image(key, build)


# ---------------------------------------------------------------------------
# 5. 千岁樱女高 Sailor Uniform Textures (Navy Blouse + Cuffs, Pleated Skirt, Loafers)
# ---------------------------------------------------------------------------
def get_sailor_top_image(navy_rgb=(0.11, 0.15, 0.27), stripe_rgb=(0.95, 0.96, 0.98), short_sleeve=False):
    key = f"sailor_top_{_col_tag(navy_rgb)}_{'short' if short_sleeve else 'long'}"

    def build():
        src_name = "N00_001_02_Tops.png"
        raw = _load_rgba_array(os.path.join(TEX_CLOTH, src_name)).copy()
        # Downsample 2048 -> 1024 for crisp fast textures
        if raw.shape[0] >= 2048:
            raw = raw[::2, ::2, :]
        H, W, _ = raw.shape
        lum = raw[:, :, 0] * 0.3 + raw[:, :, 1] * 0.59 + raw[:, :, 2] * 0.11
        # Soft cloth crease modulation (0.82 .. 1.12)
        shade = np.clip(0.75 + lum * 0.34, 0.76, 1.10)

        out = np.ones((H, W, 4), dtype=np.float32)
        for c in range(3):
            out[:, :, c] = navy_rgb[c] * shade

        v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
        u = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

        # Sleeve UV islands: u < 0.245 or u > 0.755
        sleeve_u = (u < 0.245) | (u > 0.755)

        # Crisp TRIPLE WHITE CUFF STRIPES on sleeves (near v = 0.575..0.618)!
        if not short_sleeve:
            s1 = sleeve_u & (v >= 0.576) & (v <= 0.583)
            s2 = sleeve_u & (v >= 0.591) & (v <= 0.598)
            s3 = sleeve_u & (v >= 0.606) & (v <= 0.613)
            stripes = s1 | s2 | s3
            for c in range(3):
                out[:, :, c] = np.where(stripes, stripe_rgb[c] * np.clip(shade, 0.90, 1.05), out[:, :, c])

        # Alpha-trim bottom 2% of waist hem slightly? Wait: keep full solid opaque torso;
        # we'll position skirt slightly outside waist (1.03x) so blouse drapes cleanly over skirt!
        return out

    return _cached_image(key, build)


def get_sailor_skirt_image(navy_rgb=(0.10, 0.13, 0.24)):
    key = f"sailor_skirt_{_col_tag(navy_rgb)}"

    def build():
        # N00_001_01_Tops.png in cache is VRoid's official pleated skirt shading texture!
        raw = _load_rgba_array(os.path.join(TEX_CLOTH, "N00_001_01_Tops.png")).copy()
        H, W, _ = raw.shape
        lum = raw[:, :, 0] * 0.3 + raw[:, :, 1] * 0.59 + raw[:, :, 2] * 0.11
        # Remove the horizontal white hem stripe at the very bottom (v < 0.08) by clamping lum there
        v = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
        lum_clean = np.where(v < 0.10, np.minimum(lum, 0.78), lum)
        # Preserve crisp VRoid knife-pleat shadows!
        shade = np.clip(0.55 + lum_clean * 0.58, 0.52, 1.15)
        out = np.ones((H, W, 4), dtype=np.float32)
        for c in range(3):
            out[:, :, c] = navy_rgb[c] * shade
        return out

    return _cached_image(key, build)


def get_loafer_image(color="black"):
    key = f"loafer_{color}"

    def build():
        raw = _load_rgba_array(os.path.join(TEX_CLOTH, "N00_001_01_Shoes.png")).copy()
        if color == "black":
            # Deep polished black leather, keep gold buckle subtle
            return raw
        elif color == "brown":
            # Warm dark chestnut loafers
            out = raw.copy()
            lum = raw[:, :, 0] * 0.3 + raw[:, :, 1] * 0.59 + raw[:, :, 2] * 0.11
            dark = lum < 0.35
            out[:, :, 0] = np.where(dark, raw[:, :, 0] * 1.9 + 0.14, raw[:, :, 0])
            out[:, :, 1] = np.where(dark, raw[:, :, 1] * 1.2 + 0.06, raw[:, :, 1])
            out[:, :, 2] = np.where(dark, raw[:, :, 2] * 0.8 + 0.03, raw[:, :, 2])
            return out
        else:
            # White sneakers tint
            out = raw.copy()
            lum = raw[:, :, 0] * 0.3 + raw[:, :, 1] * 0.59 + raw[:, :, 2] * 0.11
            for c, tc in enumerate((0.92, 0.93, 0.95)):
                out[:, :, c] = tc * (0.78 + lum * 0.25)
            return out

    return _cached_image(key, build)
