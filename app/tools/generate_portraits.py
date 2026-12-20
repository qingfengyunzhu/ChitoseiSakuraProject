"""Generate crisp upper-body front-view portraits from character 3-view reference sheets.

Crops the front view (left figure of turnaround sheets, or full figure for single standing art)
to an upper-body portrait (head to waist) and saves lightweight high-res WebP images to:
    app/client/public/assets/portraits/<charId>.webp

Also populates `portraitUrl` on each character entry in app/shared/characters.json.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from PIL import Image

WORKSPACE = Path(__file__).resolve().parents[2]
CHARACTERS_JSON = WORKSPACE / "app" / "shared" / "characters.json"
OUT_DIR = WORKSPACE / "app" / "client" / "public" / "assets" / "portraits"

SOURCE_DIRS = [
    WORKSPACE / "素材" / "立绘" / "drive-download-20261220T074738Z-1-001",
    WORKSPACE / "素材" / "立绘" / "outputs_1216",
    WORKSPACE / "素材" / "立绘" / "drive-download-20261215T133651Z-1-001",
    WORKSPACE / "素材" / "立绘" / "旧立绘",
]

VARIANT_MAP = str.maketrans({
    "瀬": "濑",
    "葉": "叶",
    "実": "实",
    "遠": "远",
    "終": "终",
    "宮": "宫",
    "無": "无",
    "鶴": "鹤",
    "見": "见",
    "野": "夜",
})


def norm(s: str) -> str:
    return s.replace(" ", "").replace("·", "").translate(VARIANT_MAP).lower()


def find_source_image(char: dict, all_files: list[Path]) -> Path | None:
    keys = [norm(char["name"])]
    alias = char.get("alias", "")
    if alias:
        for part in alias.replace("／", "/").replace("、", "/").split("/"):
            p = norm(part)
            if len(p) >= 2:
                keys.append(p)
    if "山内" in char["name"]:
        keys.append("ushio")

    # Prioritize outputs_1216 -> drive-download -> 旧立绘
    for src_dir in SOURCE_DIRS:
        dir_files = [f for f in all_files if f.parent == src_dir]
        for key in keys:
            for fp in dir_files:
                if key in norm(fp.stem):
                    return fp
    return None


def crop_front_upper_body(img: Image.Image) -> Image.Image:
    rgb = img.convert("RGB")
    w, h = rgb.size
    is_three_view = w > h * 1.25

    # Extract front-view region (left ~38% on 3-view sheets; full width on single standing art)
    region_x1 = int(w * 0.39) if is_three_view else w
    front_strip = rgb.crop((0, 0, region_x1, h))
    sw, sh = front_strip.size

    # Sample top-left corner as background color and detect foreground bounding box
    bg = front_strip.getpixel((2, 2))
    px = front_strip.load()

    step = 2
    min_y, max_y = sh, 0
    for y in range(0, sh, step):
        row_has_fg = False
        for x in range(0, sw, step):
            r, g, b = px[x, y]
            if abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2]) > 36:
                row_has_fg = True
                break
        if row_has_fg:
            if y < min_y:
                min_y = y
            if y > max_y:
                max_y = y

    if max_y <= min_y + 40:
        # Fallback proportional crop
        min_y = int(sh * 0.05)
        max_y = int(sh * 0.94)

    fig_h = max_y - min_y

    # Compute horizontal center of the upper body (head + shoulders: top 38% of figure)
    head_y1 = min(sh, min_y + int(fig_h * 0.38))
    xs = []
    for y in range(min_y, head_y1, step):
        for x in range(0, sw, step):
            r, g, b = px[x, y]
            if abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2]) > 36:
                xs.append(x)

    if xs:
        cx = 0.5 * (min(xs) + max(xs))
    else:
        cx = sw * (0.58 if is_three_view else 0.50)

    # Frame upper body (head + sailor collar/ribbon + chest to waist) in crisp 3:4 portrait aspect
    top = max(0, int(min_y - fig_h * 0.07))
    crop_h = int(fig_h * 0.48)
    bottom = min(sh, top + crop_h)
    actual_h = bottom - top
    crop_w = int(actual_h * 0.78)

    left = int(cx - crop_w * 0.5)
    right = left + crop_w
    if left < 0:
        right -= left
        left = 0
    if right > sw:
        left = max(0, left - (right - sw))
        right = sw

    cropped = front_strip.crop((left, top, right, bottom))
    target_w = 480
    target_h = int(round(target_w * (cropped.height / max(1, cropped.width))))
    return cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    chars = json.loads(CHARACTERS_JSON.read_text(encoding="utf-8"))

    all_files: list[Path] = []
    for d in SOURCE_DIRS:
        if d.exists():
            for name in sorted(os.listdir(d)):
                fp = d / name
                if fp.is_file() and fp.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp"):
                    all_files.append(fp)

    generated = 0
    missing = []
    for ch in chars:
        src = find_source_image(ch, all_files)
        if src is None:
            ch["portraitUrl"] = ""
            missing.append(f"{ch['charId']} ({ch['name']})")
            continue
        with Image.open(src) as im:
            portrait = crop_front_upper_body(im)
            out_path = OUT_DIR / f"{ch['charId']}.webp"
            portrait.save(out_path, "WEBP", quality=90, method=5)
            ch["portraitUrl"] = f"/assets/portraits/{ch['charId']}.webp"
            generated += 1

    CHARACTERS_JSON.write_text(json.dumps(chars, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[Portraits] Generated {generated}/{len(chars)} upper-body portraits in {OUT_DIR}")
    if missing:
        print(f"[Portraits] Missing 3-view source: {', '.join(missing)}")


if __name__ == "__main__":
    main()
