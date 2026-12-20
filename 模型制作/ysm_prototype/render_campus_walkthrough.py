"""
Campus Walkthrough Video Generator: Shiraishi Ayane (YSM Style) inside school_campus.blend.

Demonstrates how the YSM blocky-anime character integrates with the Taisho-era school campus:
  Shot 1 (f=1..96):    Walk across entrance plaza -> climb granite steps -> enter open Student Entrance door
  Shot 2 (f=97..156):  Walk through 1F Lobby past shoe lockers -> turn east to Grand East Staircase
  Shot 3 (f=157..252): Climb 大厅东楼梯 (1F Z=0.30 -> 2F Z=3.90) step-by-step -> reach 2F corridor
  Shot 4 (f=253..360): Enter open 二年A班 classroom door -> walk to wooden desk -> sit down cleanly in chair

Modes:
  --preview-stills  : Render 6 diagnostic keyframes quickly (~12s) for visual QA
  --render-video    : Render full 360-frame (15s @ 24fps) MP4 video + save .blend
"""

import json
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Euler, Vector

ROOT = Path(r"D:\ComputerScience\WorkSpace\261214_school_model\ysm_prototype")
CAMPUS_BLEND = Path(r"D:\ComputerScience\WorkSpace\261214_school_model\blender_campus\output\school_campus.blend")
PACK = ROOT / "shiraishi_ayane"
MODEL_JSON = PACK / "models/main.json"
TEX_PNG = PACK / "textures/default.png"
ANIM_JSON = PACK / "animations/main.animation.json"

OUT_DIR = ROOT / "campus_walkthrough"
STILLS_DIR = OUT_DIR / "stills"
OUT_DIR.mkdir(parents=True, exist_ok=True)
STILLS_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(ROOT))
import ysm_to_blender as ytb


FPS = 24
TOTAL_FRAMES = 360
CHAR_SCALE = 0.62  # 40.5/16 * 0.62 = 1.57m tall (matches 2.15m doors & 0.46m school chairs!)


# ---------------------------------------------------------------------------
# 1. Cleanly Open Specific Doorways in school_campus.blend (in-memory only!)
# ---------------------------------------------------------------------------
def clear_doorway_leaf(obj_name, x0, x1, y0, y1, z0, z1, remove_mats):
    """Remove closed door-leaf polygons strictly inside the doorway bounding box, keeping outer frame intact."""
    obj = bpy.data.objects.get(obj_name)
    if not obj or obj.type != "MESH":
        return 0
    me = obj.data
    mw = obj.matrix_world
    mat_names = [m.name if m else "" for m in me.materials]

    bm = bmesh.new()
    bm.from_mesh(me)
    to_del = []
    for f in bm.faces:
        mname = mat_names[f.material_index] if f.material_index < len(mat_names) else ""
        if not any(rm in mname for rm in remove_mats):
            continue
        c = mw @ f.calc_center_median()
        if x0 <= c.x <= x1 and y0 <= c.y <= y1 and z0 <= c.z <= z1:
            to_del.append(f)
    n = len(to_del)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")
        bm.to_mesh(me)
        me.update()
    bm.free()
    return n


def add_open_door_leaves(col, name_prefix, x_left, x_right, y_wall, z_bot, height, open_inward_y_sign=1, angle_deg=78.0):
    """Place a handsome pair of Taisho wood-and-glass double doors swung cleanly open!"""
    leaf_w = (x_right - x_left) * 0.5
    thick = 0.055
    wood_mat = bpy.data.materials.get("Mat_door_wood") or bpy.data.materials.new("OpenDoorWood")

    for side, hinge_x, sign_x in (("L", x_left, +1), ("R", x_right, -1)):
        bm = bmesh.new()
        # Local box from x=0..sign_x*leaf_w, y=-thick/2..thick/2, z=0..height
        x_a, x_b = (0.0, leaf_w) if sign_x > 0 else (-leaf_w, 0.0)
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co.x = x_a if v.co.x < 0 else x_b
            v.co.y = -thick * 0.5 if v.co.y < 0 else thick * 0.5
            v.co.z = 0.0 if v.co.z < 0 else height
        me = bpy.data.meshes.new(f"{name_prefix}_{side}_Mesh")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(wood_mat)
        obj = bpy.data.objects.new(f"{name_prefix}_{side}", me)
        col.objects.link(obj)
        obj.location = Vector((hinge_x, y_wall, z_bot))
        # Swing inward into +Y (sign=+1) or -Y (sign=-1)
        rot_z = math.radians(angle_deg) * (open_inward_y_sign * sign_x)
        obj.rotation_euler = Euler((0.0, 0.0, rot_z), "XYZ")


def add_interior_lights(col):
    """Add warm Taisho pendant lighting along Lobby -> East Stairwell -> 2F Corridor -> 二年A班."""
    lights = [
        # 1F Student Lobby warm lights
        ("WalkLight_Lobby_1",  (144.3, 16.5, 3.35), 140.0, (1.0, 0.93, 0.80), 0.7),
        ("WalkLight_Lobby_2",  (144.3, 22.5, 3.35), 150.0, (1.0, 0.93, 0.80), 0.7),
        ("WalkLight_Lobby_3",  (147.5, 27.8, 3.35), 150.0, (1.0, 0.93, 0.80), 0.7),
        ("WalkLight_Corr1F",   (152.5, 29.8, 3.35), 150.0, (1.0, 0.93, 0.80), 0.7),
        # 大厅东楼梯 ascending warm lights (1F -> 2F stairwell)
        ("WalkLight_Stair_1",  (155.8, 30.0, 3.55), 170.0, (1.0, 0.94, 0.82), 0.8),
        ("WalkLight_Stair_2",  (158.8, 30.0, 5.80), 210.0, (1.0, 0.94, 0.82), 0.8),
        ("WalkLight_Stair_Top",(161.2, 28.0, 6.80), 170.0, (1.0, 0.94, 0.82), 0.8),
        # 2F 二年A班 warm Taisho lamps (matching Classroom_TaishoLamp_1..4!)
        ("WalkLight_2A_1",     (159.5, 22.8, 6.45), 160.0, (1.0, 0.93, 0.80), 0.6),
        ("WalkLight_2A_2",     (155.5, 22.8, 6.45), 160.0, (1.0, 0.93, 0.80), 0.6),
        ("WalkLight_2A_3",     (159.5, 19.2, 6.45), 160.0, (1.0, 0.93, 0.80), 0.6),
        ("WalkLight_2A_4",     (155.5, 19.2, 6.45), 160.0, (1.0, 0.93, 0.80), 0.6),
    ]
    for lname, loc, energy, color, radius in lights:
        ld = bpy.data.lights.new(lname, type="POINT")
        ld.energy = energy
        ld.color = color
        ld.shadow_soft_size = radius
        lo = bpy.data.objects.new(lname, ld)
        col.objects.link(lo)
        lo.location = Vector(loc)


# ---------------------------------------------------------------------------
# 2. Exact Floor & Stair Height Evaluator + Waypoint Path
# ---------------------------------------------------------------------------
def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def campus_ground_z(x, y, on_2f=False):
    """Exact floor/step height Z along the verified campus route."""
    if on_2f:
        return 3.90
    # South entrance exterior steps (X=138..150, Y=7.5..13.5)
    if y < 7.5:
        return 0.00
    if y < 10.5:
        return 0.15 * smoothstep((y - 7.5) / 1.2)
    if y < 13.0:
        return 0.15 + 0.15 * smoothstep((y - 10.5) / 1.0)
    # 1F大厅东楼梯 (Y=28.5..31.5, X=154.05..160.55) -> rises 0.30 -> 3.90
    if y > 28.2 and x > 153.9:
        t = max(0.0, min(1.0, (x - 154.15) / (160.55 - 154.15)))
        return 0.30 + t * (3.90 - 0.30)
    return 0.30


# Character path segments:
# (f_start, f_end, p0(x,y), p1(x,y), on_2f, mode)
# Note: in our YSM rig, facing angle yaw=0 means facing -Y (South)!
# So facing vector in Blender XY is: (+sin(yaw), -cos(yaw)) -> yaw = atan2(dx, -dy)!
# Wait: verify!
#   yaw = 0       -> (0, -1) = -Y (South, default front)
#   yaw = +pi/2   -> (+1, 0) = +X (East): check Euler(0,0,+pi/2) @ (0,-1,0) = (+1, 0, 0) YES!
#   yaw = +pi     -> (0, +1) = +Y (North): Euler(0,0,+pi) @ (0,-1,0) = (0, +1, 0) YES!
#   yaw = -pi/2   -> (-1, 0) = -X (West): Euler(0,0,-pi/2) @ (0,-1,0) = (-1, 0, 0) YES!
PATH_KEYPOINTS = [
    # (frame, x, y, z_override_or_None, yaw_deg, mode)
    # Shot 1: Outside plaza -> climb granite steps -> enter open Student Entrance door -> into Lobby
    (1,   144.30,  5.60, 0.00,  180.0, "walk"),
    (36,  144.30,  9.40, 0.15,  180.0, "walk"),
    (60,  144.30, 12.20, 0.30,  180.0, "walk"),
    (82,  144.30, 14.80, 0.30,  180.0, "walk"),
    (96,  144.30, 16.50, 0.30,  180.0, "walk"),

    # Shot 2: Walk through 1F Lobby past ShoeLockers -> turn east to foot of 大厅东楼梯
    (124, 144.30, 25.20, 0.30,  180.0, "walk"),
    (136, 145.60, 28.40, 0.30,  125.0, "walk"),
    (156, 153.60, 29.85, 0.30,   90.0, "walk"),

    # Shot 3: Climb 大厅东楼梯 (1F Z=0.30 -> 2F Z=3.90) -> arrive 2F landing -> turn south to 2F corridor
    (164, 154.30, 29.95, 0.36,   90.0, "stairs"),
    (226, 160.55, 29.95, 3.90,   90.0, "stairs"),
    (240, 161.15, 28.70, 3.90,   15.0, "walk"),
    (252, 160.55, 26.80, 3.90,    0.0, "walk"),

    # Shot 4: Walk through open 二年A班 classroom door -> aisle -> turn to chair -> sit down at Desk_36!
    (272, 160.55, 24.75, 3.90,    0.0, "walk"),
    (296, 158.50, 24.68, 3.90,  -90.0, "walk"),
    (312, 158.54, 23.92, 3.90,   15.0, "walk"),
    (324, 158.66, 23.90, 3.90,   90.0, "sit_in"),   # Turning & sitting cleanly on Desk_36 chair facing East (+X)
    (338, 158.68, 23.90, 3.90,   90.0, "sit_hold"), # Seated cleanly with hands resting on desk top!
    (360, 158.68, 23.90, 3.90,   90.0, "sit_hold"),
]


def lerp_angle_deg(a, b, t):
    diff = (b - a + 180.0) % 360.0 - 180.0
    return a + diff * t


def eval_path(frame):
    """Interpolate (x, y, z, yaw_deg, mode, seg_t) at given frame."""
    kps = PATH_KEYPOINTS
    if frame <= kps[0][0]:
        _, x, y, z, yaw, mode = kps[0]
        return x, y, z, yaw, mode, 0.0
    if frame >= kps[-1][0]:
        _, x, y, z, yaw, mode = kps[-1]
        return x, y, z, yaw, mode, 1.0
    for i in range(len(kps) - 1):
        f0, x0, y0, z0, yaw0, m0 = kps[i]
        f1, x1, y1, z1, yaw1, m1 = kps[i + 1]
        if f0 <= frame <= f1:
            t = (frame - f0) / max(f1 - f0, 1e-6)
            # Smooth ease on turn/sit transitions; steady linear on walking/stairs
            te = smoothstep(t) if m1 in ("sit_in", "sit_hold") else t
            x = x0 + (x1 - x0) * te
            y = y0 + (y1 - y0) * te
            if m0 == "stairs" and m1 == "stairs":
                z = 0.30 + ((x - 154.15) / (160.55 - 154.15)) * (3.90 - 0.30)
                z = max(0.30, min(3.90, z))
            else:
                z = z0 + (z1 - z0) * te
            yaw = lerp_angle_deg(yaw0, yaw1, smoothstep(t))
            mode = m1 if (m1 in ("sit_in", "sit_hold")) else m0
            return x, y, z, yaw, mode, t
    return kps[-1][1], kps[-1][2], kps[-1][3], kps[-1][4], kps[-1][5], 1.0


# ---------------------------------------------------------------------------
# 3. Procedural + Official YSM Pose Evaluator (Walk / Climb Stairs / Sit / Blink!)
# ---------------------------------------------------------------------------
def build_stair_climb_pose(phase):
    """Lively, natural anime stair-climbing cycle (phase in [0, 2*pi))."""
    s = math.sin(phase)
    c = math.cos(phase)

    # Higher knee lift when leg swings forward (s > 0 for Left, -s > 0 for Right)
    l_lift = max(0.0, s)
    r_lift = max(0.0, -s)
    l_hip = -34.0 * s - 16.0 * l_lift
    r_hip =  34.0 * s - 16.0 * r_lift
    l_knee = 12.0 + 52.0 * l_lift
    r_knee = 12.0 + 52.0 * r_lift

    bob = 0.55 * abs(math.sin(phase))  # slight vertical bounce per step
    return {
        "Root":          {"position": [0.0, bob, 0.0], "rotation": [0.0, 0.0, 0.0]},
        "UpBody":        {"rotation": [12.0, -5.0 * s, 2.0 * s]},
        "Head":          {"rotation": [-8.0, 4.0 * s, 0.0]},
        "LeftArm":       {"rotation": [26.0 * s, -4.0, -3.0]},
        "LeftForeArm":   {"rotation": [-24.0 - 10.0 * max(0.0, -s), 0.0, 0.0]},
        "RightArm":      {"rotation": [-26.0 * s, 4.0, 3.0]},
        "RightForeArm":  {"rotation": [-24.0 - 10.0 * max(0.0, s), 0.0, 0.0]},
        "LeftLeg":       {"rotation": [l_hip, 0.0, 0.0]},
        "LeftLowerLeg":  {"rotation": [l_knee, 0.0, 0.0]},
        "LeftFoot":      {"rotation": [-18.0 * l_lift, 0.0, 0.0]},
        "RightLeg":      {"rotation": [r_hip, 0.0, 0.0]},
        "RightLowerLeg": {"rotation": [r_knee, 0.0, 0.0]},
        "RightFoot":     {"rotation": [-18.0 * r_lift, 0.0, 0.0]},
        "FrontSkirt":    {"rotation": [-32.0 - 10.0 * max(l_lift, r_lift), 0.0, 0.0], "position": [0.0, 0.3, -0.3]},
        "BackSkirt":     {"rotation": [18.0 + 6.0 * abs(s), 0.0, 0.0]},
        "LeftSkirt":     {"rotation": [-8.0, 0.0, -4.0]},
        "RightSkirt":    {"rotation": [-8.0, 0.0, 4.0]},
        "LongHair":      {"rotation": [10.0 + 4.0 * abs(c), 0.0, 3.0 * s]},
    }


def build_desk_sit_pose(t_sec):
    """
    Graceful seated pose tailored to 二年A班_Desk_36 (seat Z=4.36 -> 0.46m above floor,
    desk top Z=4.65 -> 0.75m above floor) with gentle breathing & calm head turn!
    At CHAR_SCALE=0.62, 1 Bedrock unit = 0.03875m.
    Seated hip Y = 20.65 - 7.8 = 12.85 -> 0.498m (hips rest cleanly right ON the 0.46m wooden seat!).
    """
    breath = math.sin(t_sec * 2.2)
    head_yaw = 14.0 * math.sin(t_sec * 0.9) - 10.0  # glances calmly slightly toward camera/window!
    return {
        "Root":          {"position": [0.0, -6.9, 0.0], "rotation": [0.0, 0.0, 0.0]},
        "UpBody":        {"rotation": [8.0 + 1.2 * breath, 0.0, 0.0]},
        "Head":          {"rotation": [-4.0 + 1.0 * breath, head_yaw, 1.5 * breath]},
        # Arms & hands resting cleanly ON TOP OF the wooden school desk (Z=4.65)!
        "LeftArm":       {"rotation": [-62.0, 6.0, 8.0]},
        "LeftForeArm":   {"rotation": [-16.0, -10.0, 0.0]},
        "RightArm":      {"rotation": [-62.0, -6.0, -8.0]},
        "RightForeArm":  {"rotation": [-16.0, 10.0, 0.0]},
        # Legs bent neatly ~82 deg under the desk, feet resting on floor!
        "LeftLeg":       {"rotation": [-80.0, 2.5, 0.0]},
        "LeftLowerLeg":  {"rotation": [80.0, 0.0, 0.0]},
        "LeftFoot":      {"rotation": [0.0, 0.0, 0.0]},
        "RightLeg":      {"rotation": [-80.0, -2.5, 0.0]},
        "RightLowerLeg": {"rotation": [80.0, 0.0, 0.0]},
        "RightFoot":     {"rotation": [0.0, 0.0, 0.0]},
        "FrontSkirt":    {"rotation": [-76.0, 0.0, 0.0], "position": [0.0, 1.1, -1.0]},
        "BackSkirt":     {"rotation": [6.0, 0.0, 0.0]},
        "LeftSkirt":     {"rotation": [-38.0, 0.0, -10.0]},
        "RightSkirt":    {"rotation": [-38.0, 0.0, 10.0]},
        # Drape long hair naturally right over the chair backrest with zero clipping!
        "LongHair":      {"rotation": [18.0 + 1.5 * breath, 0.0, 0.0]},
    }


def apply_eye_blink(pose, frame):
    """Subtle natural anime eye blink every ~78 frames (3.25s) lasting 5 frames."""
    cycle = frame % 78
    if cycle in (60, 61, 62, 63, 64):
        blink_s = 0.12 if cycle in (61, 62, 63) else 0.45
        for bn in ("RightEyelid", "LeftEyelid"):
            p = dict(pose.get(bn, {}))
            p["scale"] = [1.0, blink_s, 1.0]
            pose[bn] = p
    return pose


# ---------------------------------------------------------------------------
# 4. 4-Shot Smooth Tracking Camera Rig (zero wall clipping!)
# ---------------------------------------------------------------------------
def eval_camera(frame, cx, cy, cz):
    """
    Return (cam_loc, cam_target, lens_mm) across 4 clean cinematic shots:
      Shot 1 (1..96):    Outside plaza -> front-right 3/4 dolly -> sweep into open Student Entrance
      Shot 2 (97..156):  1F Lobby tracking past shoe lockers toward 大厅东楼梯
      Shot 3 (157..252): Ascending side-3/4 glide UP 大厅东楼梯 alongside her
      Shot 4 (253..360): Inside sunlit 二年A班 classroom watching her enter door -> walk to desk -> sit down!
    """
    if frame <= 96:
        t = (frame - 1) / 95.0
        # Start outside plaza slightly right-front looking back at building facade + entrance + Ayane,
        # gently follow her up the granite steps toward the open doorway!
        cam_x = 146.4 - 1.2 * smoothstep(t)
        cam_y = 2.8 + 8.0 * t
        cam_z = 1.65 + 0.25 * smoothstep(t)
        tgt = Vector((cx, cy + 0.6, cz + 1.02))
        return Vector((cam_x, cam_y, cam_z)), tgt, 34.0

    if frame <= 156:
        t = (frame - 97) / 59.0
        # Inside 1F Lobby: placed AHEAD & slightly east so we see her FRONT/3/4 walking past shoe lockers
        # and turning smoothly east toward the Grand East Staircase!
        cam_x = 148.4 + 4.4 * smoothstep(t)
        cam_y = 26.8 + 1.6 * smoothstep(t)
        cam_z = 2.05
        tgt = Vector((cx, cy, cz + 1.00))
        return Vector((cam_x, cam_y, cam_z)), tgt, 30.0

    if frame <= 252:
        t = (frame - 157) / 95.0
        # Ascending staircase shot! Positioned slightly ahead-and-above on the stair width (Y=29.0)
        # looking down-west at her climbing UP the wooden treads toward us!
        if frame <= 232:
            ts = (frame - 157) / 75.0
            cam_x = 157.8 + 3.8 * ts
            cam_y = 28.95
            cam_z = 2.55 + 3.05 * ts
            tgt = Vector((cx, cy, cz + 1.00))
        else:
            # Smoothly pivot onto 2F corridor landing watching her turn toward 二年A班 door
            tl = (frame - 232) / 20.0
            cam_x = 161.6 - 1.8 * smoothstep(tl)
            cam_y = 28.95 - 0.6 * smoothstep(tl)
            cam_z = 5.60
            tgt = Vector((cx, cy, cz + 1.00))
        return Vector((cam_x, cam_y, cam_z)), tgt, 30.0

    # Shot 4 (253..360): Inside sunlit 二年A班 classroom!
    # Positioned toward front-south-east of Desk_36 (X=159.9..160.3, Y=21.6..22.0, Z=5.35..5.10)
    # so we watch her walk straight IN through the wide-open doorway AND see her FRONT-3/4 seated at her desk!
    t = (frame - 253) / 107.0
    ts = smoothstep(t)
    cam_x = 158.9 + 1.35 * ts
    cam_y = 21.3 + 0.75 * ts
    cam_z = 5.40 - 0.25 * ts
    tgt = Vector((cx + 0.12 * ts, cy, cz + 0.94 - 0.08 * ts))
    return Vector((cam_x, cam_y, cam_z)), tgt, 34.0


# ---------------------------------------------------------------------------
# 5. Scene Assembly & Rendering
# ---------------------------------------------------------------------------
def build_campus_walkthrough_scene():
    bpy.ops.wm.open_mainfile(filepath=str(CAMPUS_BLEND))

    # Open the two exact doorways she walks through!
    n1 = clear_doorway_leaf(
        "MainBuilding_1F_OpeningsPartitions",
        142.85, 145.15, 13.30, 13.70, 0.32, 2.55,
        remove_mats=("glass", "door", "frame", "metal"),
    )
    n2 = clear_doorway_leaf(
        "MainBuilding_2F_OpeningsPartitions",
        159.82, 161.28, 25.32, 25.68, 3.92, 6.02,
        remove_mats=("glass", "door", "frame", "metal"),
    )
    print(f"Cleared doorway faces: Entrance={n1}, Class2A={n2}")

    walk_col = bpy.data.collections.new("YSM_Walkthrough")
    bpy.context.scene.collection.children.link(walk_col)

    # Add wide-open double doors swung back cleanly (unobstructed doorway views!)
    add_open_door_leaves(walk_col, "EntranceOpenDoor", 142.90, 145.10, 13.55, 0.30, 2.25, open_inward_y_sign=+1, angle_deg=92.0)
    add_open_door_leaves(walk_col, "Class2AOpenDoor",  159.85, 161.25, 25.55, 3.90, 2.12, open_inward_y_sign=+1, angle_deg=96.0)

    # Add warm interior Taisho lights along her full path
    add_interior_lights(walk_col)

    # Import rigged YSM 白石绫音
    rig = ytb.import_ysm_rigged(
        MODEL_JSON, TEX_PNG,
        name="Ayane_YSM",
        global_scale=CHAR_SCALE,
        collection=walk_col,
    )
    root = rig["root"]

    # Create animated camera
    cam_data = bpy.data.cameras.new("WalkthroughCam")
    cam_data.clip_start = 0.05
    cam_data.clip_end = 500.0
    cam_obj = bpy.data.objects.new("WalkthroughCam", cam_data)
    walk_col.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    # Pre-load official YSM walk animation data for fast per-frame sampling
    anim_data = json.loads(ANIM_JSON.read_text(encoding="utf-8"))
    walk_anim = anim_data["animations"]["walk"]

    def sample_walk_pose(t_sec):
        wt = t_sec % 1.0
        pose = {}
        for bname, bdata in walk_anim.get("bones", {}).items():
            pose[bname] = {
                "rotation": ytb.sample_anim_channel(bdata.get("rotation"), wt, (0.0, 0.0, 0.0)),
                "position": ytb.sample_anim_channel(bdata.get("position"), wt, (0.0, 0.0, 0.0)),
                "scale":    ytb.sample_anim_channel(bdata.get("scale"), wt, (1.0, 1.0, 1.0)),
            }
        return pose

    # Keyframe character & camera across all 360 frames!
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = TOTAL_FRAMES
    scene.render.fps = FPS

    for f in range(1, TOTAL_FRAMES + 1):
        t_sec = (f - 1) / float(FPS)
        cx, cy, cz, yaw_deg, mode, seg_t = eval_path(f)

        root.location = Vector((cx, cy, cz))
        root.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        root.keyframe_insert(data_path="location", frame=f)
        root.keyframe_insert(data_path="rotation_euler", frame=f)

        # Compute character pose with smooth transitions between modes
        walk_pose = sample_walk_pose(t_sec * 1.15)
        stair_pose = build_stair_climb_pose(t_sec * 1.35 * 2.0 * math.pi)
        sit_pose = build_desk_sit_pose(t_sec)

        if mode == "walk":
            pose = walk_pose
        elif mode == "stairs":
            # Smoothly blend in/out over 6 frames at stair start/end
            if f < 164:
                pose = ytb.blend_poses(walk_pose, stair_pose, smoothstep((f - 156) / 8.0))
            elif f > 222:
                pose = ytb.blend_poses(stair_pose, walk_pose, smoothstep((f - 222) / 6.0))
            else:
                pose = stair_pose
        elif mode == "sit_in":
            pose = ytb.blend_poses(walk_pose, sit_pose, smoothstep(seg_t))
        else:
            pose = sit_pose

        pose = apply_eye_blink(pose, f)
        ytb.set_rig_pose(rig, pose, frame=f)

        # Camera transform & lens
        cam_loc, cam_tgt, lens = eval_camera(f, cx, cy, cz)
        cam_obj.location = cam_loc
        direction = cam_tgt - cam_loc
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        cam_data.lens = lens
        cam_obj.keyframe_insert(data_path="location", frame=f)
        cam_obj.keyframe_insert(data_path="rotation_euler", frame=f)
        cam_data.keyframe_insert(data_path="lens", frame=f)

    # Set clean crisp EEVEE settings (fast & faithful to campus lighting!)
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 24
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Base Contrast"
    except Exception:
        scene.view_settings.look = "None"

    return scene


def render_preview_stills(scene):
    scene.render.image_settings.file_format = "PNG"
    frames = [
        (24,  "01_plaza_approach.png"),
        (76,  "02_entering_door.png"),
        (126, "03_lobby_walk.png"),
        (194, "04_climbing_stairs.png"),
        (268, "05_entering_classroom.png"),
        (345, "06_seated_at_desk.png"),
    ]
    for f, fname in frames:
        scene.frame_set(f)
        out = STILLS_DIR / fname
        scene.render.filepath = str(out)
        bpy.ops.render.render(write_still=True)
        print("STILL_DONE:", out)


def render_video(scene):
    # Save animated scene .blend first
    blend_out = OUT_DIR / "ayane_campus_walkthrough.blend"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_out))
    print("SAVED_BLEND:", blend_out)

    # Render H.264 MP4 directly from Blender 5.3!
    mp4_out = OUT_DIR / "ayane_campus_walkthrough.mp4"
    scene.render.filepath = str(mp4_out)
    # Blender 5.x media/FFMPEG config (handle both 4.x and 5.x API cleanly)
    if hasattr(scene.render.image_settings, "media_type"):
        scene.render.image_settings.media_type = "VIDEO"
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.ffmpeg.ffmpeg_preset = "GOOD"
    scene.eevee.taa_render_samples = 16
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540

    bpy.ops.render.render(animation=True)
    print("VIDEO_DONE:", mp4_out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    scene = build_campus_walkthrough_scene()
    if "--render-video" in argv:
        render_video(scene)
    else:
        render_preview_stills(scene)
