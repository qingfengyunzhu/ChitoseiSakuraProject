"""Export current 1F/2F/3F campus lighting positions onto the original floorplan PNGs.

Reads the exact exported lamps from app/client/public/assets/campus_meta.json and overlays
color-coded circular markers onto copies of 素材/地图_1F.png, 地图_2F.png, 地图_3F.png,
saving editable maps into 细调修改/灯光标注/.

Marker colors are intentionally high-saturation and far from all floorplan palette RGBs
so the edited PNGs can be parsed back losslessly into Blender + Three.js lamp positions.
"""

from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

WORKSPACE = Path(__file__).resolve().parents[2]
META_PATH = WORKSPACE / "app" / "client" / "public" / "assets" / "campus_meta.json"
SRC_DIR = WORKSPACE / "素材"
OUT_DIR = WORKSPACE / "细调修改" / "灯光标注"

CELL_PX = 16
CELL_M = 1.5
GRID_H = 125

# Distinct marker colors (min RGB distance > 120 from all original floorplan palette colors)
KIND_STYLE = {
    "room": {
        "rgb": (255, 0, 0),       # Pure Red  #FF0000
        "hex": "#FF0000",
        "label": "室内房间灯 (标准亮度)",
        "radius": 8,
    },
    "corridor": {
        "rgb": (0, 50, 255),      # Pure Blue #0032FF
        "hex": "#0032FF",
        "label": "走廊/连廊灯 (柔和亮度)",
        "radius": 8,
    },
    "gym": {
        "rgb": (255, 0, 220),     # Magenta   #FF00DC
        "hex": "#FF00DC",
        "label": "场馆高棚灯 (强光/体育馆)",
        "radius": 10,
    },
    "outdoor_flood": {
        "rgb": (0, 200, 40),      # Bright Green #00C828
        "hex": "#00C828",
        "label": "室外泛光/路灯 (操场/中庭)",
        "radius": 11,
    },
}


def load_cn_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in (
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
    ):
        p = Path(candidate)
        if p.exists():
            try:
                return ImageFont.truetype(str(p), size=size)
            except Exception:
                pass
    return ImageFont.load_default()


def three_to_map_px(x: float, z: float) -> tuple[float, float]:
    # Blender: bx = x, by = -z; col = bx / 1.5, row = GRID_H - by / 1.5
    px = (x / CELL_M) * CELL_PX
    py = (GRID_H + z / CELL_M) * CELL_PX
    return px, py


def draw_legend(draw: ImageDraw.ImageDraw, floor: int, counts: dict[str, int]) -> None:
    # Draw a crisp legend box in the lower-right margin (x=3390..3965, y=1320..1950)
    x0, y0, x1, y1 = 3390, 1340, 3970, 1960
    draw.rectangle([x0, y0, x1, y1], fill=(252, 252, 250), outline=(45, 58, 74), width=4)

    f_title = load_cn_font(34)
    f_item = load_cn_font(25)
    f_note = load_cn_font(22)

    draw.text((x0 + 24, y0 + 22), f"{floor}F 灯光垂直分布图例", fill=(25, 36, 52), font=f_title)
    draw.line([(x0 + 20, y0 + 74), (x1 - 20, y0 + 74)], fill=(180, 190, 202), width=2)

    cy = y0 + 104
    for kind, st in KIND_STYLE.items():
        r = 14
        cx = x0 + 44
        # Crisp white halo + pure color core
        draw.ellipse([cx - r - 3, cy - r - 3, cx + r + 3, cy + r + 3], fill=(255, 255, 255), outline=(25, 25, 25), width=2)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=st["rgb"])
        cnt = counts.get(kind, 0)
        draw.text((x0 + 74, cy - 16), f"{st['label']}", fill=(30, 38, 48), font=f_item)
        draw.text((x0 + 74, cy + 16), f"{st['hex']} · 当前 {cnt} 盏", fill=(95, 108, 124), font=f_note)
        cy += 84

    draw.line([(x0 + 20, cy + 4), (x1 - 20, cy + 4)], fill=(180, 190, 202), width=2)
    tips = [
        "修改方式：",
        "• 擦除/覆盖圆点 = 删除该灯位",
        "• 用上述 4 种颜色点圆点 = 新增灯位",
        "• 换颜色 = 切换亮度/灯具类型",
    ]
    ty = cy + 20
    for line in tips:
        draw.text((x0 + 24, ty), line, fill=(52, 66, 82), font=f_note)
        ty += 34


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    meta = json.loads(META_PATH.read_text(encoding="utf-8"))
    lamps = meta.get("lamps", [])

    for fnum in (1, 2, 3):
        src_path = SRC_DIR / f"地图_{fnum}F.png"
        if not src_path.exists():
            print(f"[Warn] Missing {src_path}")
            continue

        img = Image.open(src_path).convert("RGB")
        draw = ImageDraw.Draw(img)

        floor_lamps = [l for l in lamps if int(l.get("floor", 1)) == fnum]
        counts: dict[str, int] = {}

        for lamp in floor_lamps:
            kind = lamp.get("kind", "room")
            st = KIND_STYLE.get(kind, KIND_STYLE["room"])
            counts[kind] = counts.get(kind, 0) + 1

            px, py = three_to_map_px(float(lamp["pos"][0]), float(lamp["pos"][2]))
            r = st["radius"]
            # Crisp dark outline + white ring + pure solid color center (easy to spot & machine-parse!)
            draw.ellipse([px - r - 3, py - r - 3, px + r + 3, py + r + 3], fill=(255, 255, 255), outline=(20, 20, 20), width=2)
            draw.ellipse([px - r, py - r, px + r, py + r], fill=st["rgb"])

        draw_legend(draw, fnum, counts)

        out_path = OUT_DIR / f"灯光标注_{fnum}F.png"
        img.save(out_path, "PNG")
        print(f"[LampMaps] Wrote {out_path} ({len(floor_lamps)} lamps: {counts})")

    readme = OUT_DIR / "灯光修改说明.txt"
    readme.write_text(
        "【千岁樱学园 · 灯光垂直分布图修改说明】\n\n"
        "本目录包含 1F / 2F / 3F 三张与原地图像素 1:1 对齐的灯光点位标注图（4000×2000，16px = 1.5m）：\n"
        "  • 灯光标注_1F.png\n"
        "  • 灯光标注_2F.png\n"
        "  • 灯光标注_3F.png\n\n"
        "一、四种圆点颜色含义（取色尽量接近纯色即可，支持任意绘图软件如画图/PS/SAI/CSP）：\n"
        "  1. 纯红色 #FF0000 (255,   0,   0) ：室内房间吊灯（标准室内亮度）\n"
        "  2. 纯蓝色 #0032FF (  0,  50, 255) ：走廊 / 连廊灯（柔和亮度）\n"
        "  3. 洋红色 #FF00DC (255,   0, 220) ：场馆高棚灯（第一体育馆、挑高大厅等强光）\n"
        "  4. 亮绿色 #00C828 (  0, 200,  40) ：室外泛光/路灯（操场、中庭、步道等）\n\n"
        "二、如何修改：\n"
        "  • 删除灯位：直接用周围底色把圆点盖掉或擦除即可。\n"
        "  • 新增灯位：在想要挂灯的垂直投影位置，用上面 4 种颜色之一点一个直径约 12~20px 的实心圆点即可。\n"
        "  • 调整类型：把原圆点改涂成另一种颜色即可（例如想在中庭或校道加路灯，直接点亮绿色圆点）。\n"
        "  • 请不要改动图片尺寸（保持 4000×2000）以及右侧图例区（x >= 3360）。\n\n"
        "三、改完后告诉我，我会自动从这三张图识别出所有点位，同步更新 Blender 场景灯具模型与游戏内照明！\n",
        encoding="utf-8",
    )
    print(f"[LampMaps] Wrote {readme}")


if __name__ == "__main__":
    main()
