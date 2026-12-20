"""Global configuration and style parameters for the Blender 5.3 Endfield-style character pipeline."""

from pathlib import Path

WORKSPACE_DIR = Path(r"D:\ComputerScience\WorkSpace\261214_school_model")
PACKAGE_DIR = Path(__file__).resolve().parent
REF_DIR = WORKSPACE_DIR / "立绘"
OUTPUT_DIR = PACKAGE_DIR / "output"
RENDERS_DIR = OUTPUT_DIR / "renders"
GLB_DIR = OUTPUT_DIR / "glb"

ROSTER_BLEND_PATH = OUTPUT_DIR / "school_characters_roster.blend"
LIBRARY_BLEND_PATH = OUTPUT_DIR / "action_expression_library.blend"
AUDIT_JSON_PATH = OUTPUT_DIR / "character_audit.json"

# Canonical reference proportions (meters, 1 BU = 1 m, matches blender_campus)
CANONICAL_HEIGHT = 1.62  # Average high-school student height in meters

# Rendering settings
RENDER_RES_X = 1600
RENDER_RES_Y = 960
PORTRAIT_RES_X = 960
PORTRAIT_RES_Y = 1200
EEVEE_SAMPLES = 32

# Animation timing
FPS = 30

# School uniform canonical palette (千岁樱女高 winter sailor uniform, item-01 + illustrations)
UNIFORM_NAVY = (0.105, 0.138, 0.265)        # Deep authentic sailor navy (reads crisp navy under AgX)
UNIFORM_NAVY_DARK = (0.082, 0.112, 0.225)   # Richer navy for pleated skirt / keeper
UNIFORM_WHITE = (0.94, 0.95, 0.97)          # Clean off-white for collar stripes, scarf & socks
UNIFORM_EMBLEM_GOLD = (0.90, 0.87, 0.78)    # Subtle pale silver-ivory fleur-de-lis emblem
SKIN_BASE = (0.98, 0.85, 0.78)              # Luminous Endfield anime fair skin
SKIN_PALE = (0.97, 0.90, 0.87)              # Pale complexion (雨宫弦子 / 神代夏歌 / 二阶堂汐)
SKIN_TAN = (0.86, 0.68, 0.56)               # Healthy wheat-tan complexion (禾祺弦溯)
LOAFER_BLACK = (0.045, 0.045, 0.052)
SNEAKER_WHITE = (0.90, 0.90, 0.91)
TIGHTS_BLACK = (0.055, 0.055, 0.068)
TIGHTS_WHITE = (0.93, 0.93, 0.95)
KNEE_SOCK_DARK = (0.095, 0.088, 0.098)
