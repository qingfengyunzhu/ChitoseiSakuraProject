"""Semantic room registry, split rules, and stair classification for 1F/2F/3F."""

# Explicit splits for same-color adjacent room clusters so each gets its own room_id and wall.
# Format: floor -> list of (target_bbox_contains_point, split_axis 'col'|'row', split_value)
SAME_COLOR_SPLITS = {
    # 1F SE: 资料室 (c=108..114, r=108..114) + 图书室 (c=114..120, r=96..114) share orange_D
    1: [
        {"bbox": (108, 96, 120, 114), "axis": "col", "value": 114},
    ],
    # 2F SE: 讨论室 (c=108..114, r=96..108) + 静音自习室 (c=108..120, r=108..114) share orange_L
    2: [
        {"bbox": (108, 96, 120, 114), "axis": "row", "value": 108},
    ],
    3: [],
}

# Semantic labels for every main-building room by (floor, approximate interior probe cell (col, row)).
# Categories drive furniture presets, door types, and window styles:
#   classroom, tiered_classroom, lab, computer, music, club, tatami,
#   office, meeting, reception, library, study, wc, infirmary, storage, machine, open_space
ROOM_LABELS = {
    1: [
        # North wing top row (west to east)
        ((35, 75), "影研社", "club"),
        ((46, 75), "WC_1F北", "wc"),
        ((54, 75), "军事部", "club"),
        ((62, 75), "绘画部", "club"),
        ((70, 75), "轻音部", "music"),
        ((78, 75), "文学部", "club"),
        # North wing bottom row & west bar
        ((36, 82), "准备室_音乐", "storage"),
        ((36, 90), "音乐教室", "music"),
        ((46, 83), "棋牌社", "club"),
        ((54, 83), "理科部", "lab"),
        ((62, 83), "重音部", "music"),
        ((70, 83), "爵士乐部", "music"),
        ((78, 83), "园艺部", "club"),
        # South wing north row (around lobby)
        ((73, 100), "机械室_1F", "machine"),
        ((79, 100), "仓库_1F", "storage"),
        ((96, 101), "办公室_1F东", "office"),
        ((104, 101), "WC_1F东", "wc"),
        ((111, 98), "阅览室", "study"),
        ((117, 104), "图书室_1F", "library"),
        # South wing bottom row (west to east)
        ((6, 107), "WC_1F西", "wc"),
        ((16, 107), "第一接待室", "reception"),
        ((24, 107), "第二接待室", "reception"),
        ((32, 107), "会议室_1F", "meeting"),
        ((40, 107), "办公室_1F西", "office"),
        ((50, 109), "理科教室_1F", "lab"),
        ((58, 109), "准备室_1F理科", "storage"),
        ((62, 109), "资料室_1F西", "library"),
        ((66, 109), "学生指导室", "office"),
        ((72, 111), "WC_1F南", "wc"),
        ((80, 111), "一年B班", "classroom"),
        ((88, 111), "一年A班", "classroom"),
        ((104, 111), "保健室", "infirmary"),
        ((111, 111), "资料室_1F东", "library"),
    ],
    2: [
        # North wing top row
        ((35, 75), "机械室_2F", "machine"),
        ((46, 75), "WC_2F北", "wc"),
        ((54, 75), "仓库_2F", "storage"),
        ((62, 75), "和室", "tatami"),
        ((70, 75), "话剧社", "club"),
        ((78, 75), "魔法研究社", "club"),
        # North wing bottom row & west bar
        ((36, 84), "计算机教室", "computer"),
        ((36, 92), "阶梯教室", "tiered_classroom"),
        ((48, 83), "理科教室_2F", "lab"),
        ((56, 83), "准备室_2F北", "storage"),
        ((62, 83), "合唱部", "music"),
        ((70, 83), "辩论部", "club"),
        ((78, 83), "电脑社", "computer"),
        # South wing north row
        ((76, 100), "研讨空间_2F南", "study"),
        ((96, 101), "办公室_2F", "office"),
        ((104, 101), "WC_2F东", "wc"),
        ((111, 100), "讨论室", "meeting"),
        ((117, 102), "图书室_2F", "library"),
        # South wing bottom row
        ((6, 107), "WC_2F西", "wc"),
        ((14, 107), "教职工更衣室", "storage"),
        ((20, 107), "教职工休息室", "reception"),
        ((26, 107), "印刷室", "office"),
        ((30, 107), "放送室", "office"),
        ((34, 107), "校友会办公室", "office"),
        ((40, 107), "会议室_2F", "meeting"),
        ((50, 109), "家政教室", "lab"),
        ((58, 109), "准备室_2F南", "storage"),
        ((64, 109), "学生会办公室", "office"),
        ((72, 111), "WC_2F南", "wc"),
        ((80, 111), "三年B班", "classroom"),
        ((88, 111), "三年A班", "classroom"),
        ((96, 111), "二年B班", "classroom"),
        ((104, 111), "二年A班", "classroom"),
        ((114, 111), "静音自习室", "study"),
    ],
    3: [
        # North wing (unlabeled on 3F PNG -> assigned standard classrooms & utility rooms)
        ((35, 75), "社团教室_3F西北", "classroom"),
        ((46, 75), "WC_3F北", "wc"),
        ((54, 75), "活动室_3F北1", "classroom"),
        ((62, 75), "活动室_3F北2", "classroom"),
        ((70, 75), "活动室_3F北3", "classroom"),
        ((78, 75), "活动室_3F北4", "classroom"),
        ((36, 84), "专业教室_3F西1", "classroom"),
        ((36, 92), "专业教室_3F西2", "classroom"),
        ((48, 83), "通用教室_3F北1", "classroom"),
        ((56, 83), "准备室_3F北", "storage"),
        ((62, 83), "通用教室_3F北2", "classroom"),
        ((70, 83), "通用教室_3F北3", "classroom"),
        ((78, 83), "通用教室_3F北4", "classroom"),
        # South wing north row
        ((76, 100), "研讨空间_3F", "study"),
        ((96, 101), "办公室_3F", "office"),
        ((104, 101), "WC_3F东", "wc"),
        # South wing bottom row
        ((6, 107), "WC_3F西", "wc"),
        ((14, 107), "档案室", "library"),
        ((20, 107), "校长室", "office"),
        ((26, 107), "仓库_3F", "storage"),
        ((34, 107), "理科教室_3F西", "lab"),
        ((42, 107), "准备室_3F西", "storage"),
        ((50, 109), "理科教室_3F南", "lab"),
        ((58, 109), "准备室_3F南", "storage"),
        ((64, 109), "通用教室_3F中", "classroom"),
        ((72, 111), "通用教室_3F南1", "classroom"),
        ((80, 111), "通用教室_3F南2", "classroom"),
        ((88, 111), "通用教室_3F南3", "classroom"),
        ((96, 111), "通用教室_3F南4", "classroom"),
        ((104, 111), "通用教室_3F南5", "classroom"),
    ],
}

# True inter-floor interior staircases (present across 1F, 2F, 3F)
# Format: (c0, r0, c1, r1, default_ascent_dir, name)
INTERIOR_STAIRS = [
    (40, 72, 42, 78, "N", "北翼西楼梯"),
    (82, 72, 84, 78, "N", "北翼东左楼梯"),
    (90, 72, 92, 78, "N", "北翼东右楼梯"),
    (10, 104, 12, 110, "S", "南翼西端楼梯"),
    (46, 102, 52, 104, "E", "南翼中楼梯"),
    (76, 104, 82, 106, "W", "大厅西楼梯"),
    (102, 104, 108, 106, "E", "大厅东楼梯"),
]

# Extra 1F-2F connecting stair arm right next to 阅览室/讨论室
INTERIOR_STAIRS_1F_2F_ONLY = [
    (108, 100, 110, 106, "N", "图书室连廊楼梯"),
]

# Categories that should use wider double doors when adjacent to a corridor
DOUBLE_DOOR_CATEGORIES = {
    "classroom",
    "tiered_classroom",
    "lab",
    "computer",
    "music",
    "library",
    "meeting",
    "study",
}

# Open zones that should not have solid corridor partition walls
OPEN_TO_CORRIDOR_CATEGORIES = {
    "open_space",
}

# Independent 2-story Library building zones (separated from Teaching Building at col=108;
# NO interior partition walls between zones inside the Library!)
LIBRARY_ROOM_NAMES = {
    "阅览室",
    "图书室_1F",
    "资料室_1F东",
    "讨论室",
    "图书室_2F",
    "静音自习室",
}

# Fixed (non-decoratable) rooms with permanent architectural/functional furniture.
# Every other room (grade classrooms, unlabeled 3F classrooms, club rooms, special classrooms,
# reading/discussion/quiet-study/seminar zones) is OPEN for player interior decoration!
FIXED_ROOM_NAMES = {
    # 理科教室 & 家政教室
    "理科教室_1F",
    "理科教室_2F",
    "理科教室_3F西",
    "理科教室_3F南",
    "家政教室",
    # 准备室、资料室、档案室、图书室
    "准备室_音乐",
    "准备室_1F理科",
    "准备室_2F北",
    "准备室_2F南",
    "准备室_3F北",
    "准备室_3F西",
    "准备室_3F南",
    "资料室_1F西",
    "资料室_1F东",
    "档案室",
    "图书室_1F",
    "图书室_2F",
    # WC (all 11)
    "WC_1F北",
    "WC_1F东",
    "WC_1F西",
    "WC_1F南",
    "WC_2F北",
    "WC_2F东",
    "WC_2F西",
    "WC_2F南",
    "WC_3F北",
    "WC_3F东",
    "WC_3F西",
    # 机械室、仓库、印刷室
    "机械室_1F",
    "机械室_2F",
    "仓库_1F",
    "仓库_2F",
    "仓库_3F",
    "印刷室",
    # 校长室、第一/二接待室
    "校长室",
    "第一接待室",
    "第二接待室",
    # 办公室（含学生会办公室）
    "办公室_1F东",
    "办公室_1F西",
    "办公室_2F",
    "办公室_3F",
    "学生会办公室",
    # 校友会办公室、学生指导室
    "校友会办公室",
    "学生指导室",
    # 教职工更衣室
    "教职工更衣室",
    # 保健室、教职工休息室
    "保健室",
    "教职工休息室",
    # 会议室
    "会议室_1F",
    "会议室_2F",
    # 放送室
    "放送室",
    # 和室
    "和室",
}


def is_decoratable_room(room_name: str) -> bool:
    return room_name not in FIXED_ROOM_NAMES
