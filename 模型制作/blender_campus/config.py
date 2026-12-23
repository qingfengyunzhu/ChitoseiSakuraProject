"""Global configuration parameters for the Blender 5.3 school campus model."""

from pathlib import Path

# Workspace & I/O paths
PACKAGE_DIR = Path(__file__).resolve().parent
WORKSPACE_DIR = PACKAGE_DIR.parents[1]
OUTPUT_DIR = PACKAGE_DIR / "output"
RENDERS_DIR = OUTPUT_DIR / "renders"
LAYOUT_JSON_PATH = OUTPUT_DIR / "campus_layout.json"
BLEND_OUTPUT_PATH = OUTPUT_DIR / "school_campus.blend"
CAMPUS_META_CACHE_PATH = WORKSPACE_DIR / "app" / "client" / "public" / "assets" / "campus_meta.json"

def _resolve_floorplan(filename: str) -> Path:
    for candidate in (
        WORKSPACE_DIR / "素材" / filename,
        WORKSPACE_DIR / filename,
        Path(r"D:\ComputerScience\WorkSpace\261214_school_model") / "素材" / filename,
        Path(r"D:\ComputerScience\WorkSpace\261214_school_model") / filename,
    ):
        if candidate.exists():
            return candidate
    return WORKSPACE_DIR / "素材" / filename


FLOORPLAN_FILES = {
    1: _resolve_floorplan("地图_1F.png"),
    2: _resolve_floorplan("地图_2F.png"),
    3: _resolve_floorplan("地图_3F.png"),
}

# Exact pixel-to-world scale verified from 12m*9m = 128px*96px scale bar
CELL_PX = 16
CELL_M = 1.5
MAP_PX_W = 3360  # Excludes right-side legend (x >= 3360)
MAP_PX_H = 2000
GRID_W = MAP_PX_W // CELL_PX  # 210 cells = 315.0 m
GRID_H = MAP_PX_H // CELL_PX  # 125 cells = 187.5 m

# Exact RGB palette from floor plan PNGs
CID_EMPTY = 0
CID_ORANGE_L = 1
CID_ORANGE_D = 2
CID_CORRIDOR = 3
CID_STAIR = 4
CID_PARKING = 5
CID_ROAD = 6
CID_COURTYARD = 7
CID_ATRIUM = 8      # Derived: 2F/3F interior lightwell above 1F Lobby
CID_SKYBRIDGE = 9   # Derived: 3F corridor spanning over 1F Courtyard

PALETTE = {
    CID_ORANGE_L: (248, 181, 81),
    CID_ORANGE_D: (241, 145, 73),
    CID_CORRIDOR: (179, 212, 101),
    CID_STAIR: (19, 181, 177),
    CID_PARKING: (68, 138, 202),
    CID_ROAD: (95, 82, 160),
    CID_COURTYARD: (126, 107, 90),
}

# Main teaching building architectural parameters (meters)
GROUND_PLINTH_H = 0.30    # Subtle plinth raising 1F indoor slab above site Z=0
FLOOR_HEIGHT = 3.60       # Standard school floor-to-floor height (20 risers * 0.18m)
SLAB_THICKNESS = 0.25     # Floor/ceiling structural slab thickness
EXT_WALL_THICK = 0.24     # Exterior wall thickness
INT_WALL_THICK = 0.15     # Interior partition wall thickness
PARAPET_HEIGHT = 0.90     # Roof parapet height
PARAPET_THICK = 0.24      # Roof parapet thickness
RAILING_HEIGHT = 1.10     # Balustrade height for atrium & 3F skybridge

# Window & door dimensions (meters)
WIN_SILL_H = 0.90
WIN_HEAD_H = 2.75
WIN_BAY_MOD = 3.00        # Window bay spacing (2 grid cells)
WIN_FRAME_D = 0.08
WIN_FRAME_W = 0.06

CORR_HIGH_WIN_SILL = 2.15
CORR_HIGH_WIN_HEAD = 2.90

DOOR_SINGLE_W = 1.00
DOOR_DOUBLE_W = 1.70
DOOR_HEIGHT = 2.15
DOOR_OPEN_DEG = 18.0      # Slight open angle for realistic interior views

# Standalone building differentiated architectural profiles (meters)
GYM1_SHIFT_X = 3.0        # Shift First Gymnasium 3.0m East clear of Main Building; linked via covered 1F corridor
STANDALONE_SPECS = {
    "observatory": {
        "name_cn": "天文台",
        "bbox": (120, 3, 128, 11),      # 12m x 12m
        "eave_h": 10.8,
        "dome_radius": 4.4,
        "roof_type": "observatory_dome",
        "entrance_side": "S",
        "stair_bbox": (122, 11, 126, 13),
    },
    "theatre": {
        "name_cn": "剧场",
        "bbox": (70, 18, 114, 46),      # 66m x 42m
        "eave_h": 10.8,
        "flytower_h": 15.0,
        "roof_type": "theatre_flytower",
        "entrance_side": "S",
        "stair_bbox": (88, 46, 96, 50),
    },
    "canteen": {
        "name_cn": "食堂",
        "bbox": (60, 56, 76, 68),       # 24m x 18m
        "eave_h": 7.2,
        "ridge_h": 9.4,
        "roof_type": "gable_ew",
        "entrance_side": "S",
        "stair_bbox": None,
    },
    "gym_1": {
        "name_cn": "第一体育馆",
        "bbox": (92, 60, 118, 88),      # 39m x 42m (1F-2F only; physically shifted East by GYM1_SHIFT_X + connected via covered corridor)
        "eave_h": 7.6,
        "ridge_h": 10.8,
        "roof_type": "barrel_ns",
        "entrance_side": "W",
        "stair_bbox": None,
    },
    "gym_2": {
        "name_cn": "第二体育馆",
        "bbox": (182, 42, 208, 70),     # 39m x 42m (1F-3F)
        "eave_h": 9.0,
        "ridge_h": 12.6,
        "roof_type": "barrel_ns",
        "entrance_side": "W",
        "stair_bbox": (178, 52, 182, 60),
    },
    "museum": {
        "name_cn": "校史馆",
        "bbox": (12, 80, 24, 92),       # 18m x 18m
        "eave_h": 7.2,
        "ridge_h": 9.8,
        "roof_type": "hip",
        "entrance_side": "S",
        "stair_bbox": (16, 92, 20, 96),
    },
    "playground": {
        "name_cn": "操场",
        "bbox": (128, 46, 172, 114),    # 66m x 102m
        "eave_h": 0.0,
        "roof_type": "sports_field",
        "entrance_side": "W",
        "stair_bbox": None,
    },
}

# Parking lot functional classification
PARKING_SPECS = [
    {"name": "北侧停车场", "bbox": (39, 60, 54, 66), "kind": "car"},
    {"name": "西侧停车场", "bbox": (0, 84, 8, 96), "kind": "car"},
    {"name": "西南自行车停车场", "bbox": (4, 116, 38, 120), "kind": "bicycle"},
    {"name": "东南自行车停车场", "bbox": (151, 120, 163, 125), "kind": "bicycle"},
]

# Render settings
RENDER_RES_X = 1600
RENDER_RES_Y = 960
EEVEE_SAMPLES = 32


def cell_to_world_xy(col: float, row: float) -> tuple[float, float]:
    """Convert grid (col, row) vertex coordinate to Blender world (X, Y) in meters.

    Grid row=0 is North (top of image), so Y = (GRID_H - row) * CELL_M ensures
    North = +Y and East = +X.
    """
    return (col * CELL_M, (GRID_H - row) * CELL_M)


def bbox_to_world(c0: int, r0: int, c1: int, r1: int) -> tuple[float, float, float, float]:
    """Convert grid cell box (c0, r0, c1, r1) to world (x0, y0, x1, y1) with x0<x1, y0<y1."""
    x0 = c0 * CELL_M
    x1 = c1 * CELL_M
    y0 = (GRID_H - r1) * CELL_M
    y1 = (GRID_H - r0) * CELL_M
    return (x0, y0, x1, y1)


def floor_z(floor_num: int) -> float:
    """Return finished floor surface Z elevation for floor 1, 2, or 3."""
    return GROUND_PLINTH_H + (floor_num - 1) * FLOOR_HEIGHT
