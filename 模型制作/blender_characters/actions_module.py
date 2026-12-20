"""Universal Blender 5.3 Action & Facial Expression Module for VRoid-based 千岁樱女高 characters.

Retargeted cleanly onto the unified VRoid VRM Humanoid Armature (`J_Bip_*`) and
VRoid Studio's official `M_N00_000_00_Face` sculpted BlendShapes (`Fcl_*`).

Provides:
- 8 Universal Body Actions (Blender 5.3 Slotted OBJECT Actions):
    Act_Idle (挂机), Act_Walk (走路), Act_Run (跑步), Act_Jump (跳跃),
    Act_Sit (坐), Act_Lie (躺), Act_Wave (挥手打招呼), Act_Think (托腮思考)
- 7 Universal Facial Expression Actions (Blender 5.3 Slotted KEY Actions):
    Expr_Neutral (平静), Expr_Smile (笑), Expr_Cry (哭),
    Expr_Angry (怒), Expr_Surprised (惊讶), Expr_Thinking (思考), Expr_Blink (眨眼)
- Clean runtime helpers: apply_action(), apply_expression(), reset_pose()
"""

import math
import bpy


ACTION_NAMES = [
    "Act_Idle",
    "Act_Walk",
    "Act_Run",
    "Act_Jump",
    "Act_Sit",
    "Act_Lie",
    "Act_Wave",
    "Act_Think",
]

EXPRESSION_NAMES = [
    "Neutral",
    "Smile",
    "Cry",
    "Angry",
    "Surprised",
    "Thinking",
    "Blink",
]

# Official VRoid Studio N00 Face BlendShape recipes (short names created in vroid_loader.py)
VROID_EXPRESSION_PRESETS: dict[str, dict[str, float]] = {
    "Neutral": {},
    "Smile": {
        "Fcl_ALL_Joy": 0.55,
        "Fcl_MTH_Fun": 0.45,
        "Fcl_MTH_Up": 0.35,
        "Fcl_EYE_Joy": 0.35,
    },
    "Cry": {
        "Fcl_ALL_Sorrow": 0.92,
        "Fcl_BRW_Sorrow": 0.55,
        "Fcl_MTH_Sorrow": 0.55,
        "Fcl_EYE_Close": 0.22,
    },
    "Angry": {
        "Fcl_ALL_Angry": 0.95,
        "Fcl_BRW_Angry": 0.55,
        "Fcl_MTH_Angry": 0.65,
    },
    "Surprised": {
        "Fcl_ALL_Surprised": 0.92,
        "Fcl_EYE_Spread": 0.45,
        "Fcl_MTH_O": 0.55,
    },
    "Thinking": {
        "Fcl_BRW_Sorrow": 0.42,
        "Fcl_BRW_Angry": 0.20,
        "Fcl_EYE_Close_L": 0.16,
        "Fcl_MTH_Small": 0.55,
        "Fcl_MTH_U": 0.30,
    },
    "Blink": {
        "Fcl_EYE_Close": 1.0,
    },
}


def _rad(deg: float) -> float:
    return math.radians(deg)


def _create_shared_object_action(
    name: str,
    frame_end: int,
    cyclic: bool,
    ref_arm: bpy.types.Object,
    keyframes: dict,
) -> bpy.types.Action:
    """Create a Blender 5.3 Slotted OBJECT Action for VRoid humanoid armatures."""
    if name in bpy.data.actions:
        bpy.data.actions.remove(bpy.data.actions[name])
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    act.use_frame_range = True
    act.frame_start = 1.0
    act.frame_end = float(frame_end)
    act.use_cyclic = cyclic

    slot = act.slots.new(id_type="OBJECT", name="VRoidHumanoidRig")
    if ref_arm.animation_data is None:
        ref_arm.animation_data_create()
    ref_arm.animation_data.action = act
    ref_arm.animation_data.action_slot = slot

    valid_bones = set(ref_arm.pose.bones.keys())
    rot_bones: set[str] = set()
    loc_bones: set[str] = set()
    for frame_data in keyframes.values():
        for bname, channels in frame_data.items():
            if bname not in valid_bones:
                continue
            if "rot" in channels:
                rot_bones.add(bname)
            if "loc" in channels:
                loc_bones.add(bname)

    frames_sorted = sorted(keyframes.keys())
    for bname in sorted(rot_bones):
        dp = f'pose.bones["{bname}"].rotation_euler'
        for axis in range(3):
            fc = act.fcurve_ensure_for_datablock(ref_arm, dp, index=axis)
            for fr in frames_sorted:
                if bname in keyframes[fr] and "rot" in keyframes[fr][bname]:
                    val = _rad(keyframes[fr][bname]["rot"][axis])
                    kp = fc.keyframe_points.insert(float(fr), val)
                    kp.interpolation = "BEZIER"
                    kp.handle_left_type = "AUTO_CLAMPED"
                    kp.handle_right_type = "AUTO_CLAMPED"
            fc.update()

    for bname in sorted(loc_bones):
        dp = f'pose.bones["{bname}"].location'
        for axis in range(3):
            fc = act.fcurve_ensure_for_datablock(ref_arm, dp, index=axis)
            for fr in frames_sorted:
                if bname in keyframes[fr] and "loc" in keyframes[fr][bname]:
                    val = keyframes[fr][bname]["loc"][axis]
                    kp = fc.keyframe_points.insert(float(fr), val)
                    kp.interpolation = "BEZIER"
                    kp.handle_left_type = "AUTO_CLAMPED"
                    kp.handle_right_type = "AUTO_CLAMPED"
            fc.update()

    if hasattr(act, "asset_mark"):
        act.asset_mark()
    return act


def _arm_relax_pose() -> dict:
    """Lower VRoid's 45-deg A-pose arms cleanly into relaxed standing sides."""
    return {
        "J_Bip_L_UpperArm": {"rot": (4.0, 0.0, -34.0)},
        "J_Bip_R_UpperArm": {"rot": (4.0, 0.0, 34.0)},
        "J_Bip_L_LowerArm": {"rot": (12.0, 0.0, -4.0)},
        "J_Bip_R_LowerArm": {"rot": (12.0, 0.0, 4.0)},
        "J_Bip_L_Hand":     {"rot": (0.0, 0.0, -4.0)},
        "J_Bip_R_Hand":     {"rot": (0.0, 0.0, 4.0)},
    }


def _merge_poses(*dicts) -> dict:
    out: dict = {}
    for d in dicts:
        for b, ch in d.items():
            out.setdefault(b, {}).update(ch)
    return out


def build_universal_action_library(ref_arm: bpy.types.Object) -> dict[str, bpy.types.Action]:
    """Build all 8 universal humanoid actions on VRoid `J_Bip_*` bones."""
    actions: dict[str, bpy.types.Action] = {}
    base_arms = _arm_relax_pose()

    # 1) Act_Idle (挂机 — 60f breathing & relaxed anime contrapposto)
    idle_f1 = _merge_poses(base_arms, {
        "J_Bip_C_Hips":       {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 2.0, 1.5)},
        "J_Bip_C_Spine":      {"rot": (1.0, -1.5, -1.0)},
        "J_Bip_C_Chest":      {"rot": (-1.5, 0.0, 0.0)},
        "J_Bip_C_Head":       {"rot": (1.5, -2.5, 2.0)},
        "J_Bip_L_UpperLeg":   {"rot": (-3.0, 0.0, -2.0)},
        "J_Bip_L_LowerLeg":   {"rot": (4.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg":   {"rot": (2.0, 0.0, 2.5)},
        "J_Bip_R_LowerLeg":   {"rot": (1.5, 0.0, 0.0)},
    })
    idle_f30 = _merge_poses(base_arms, {
        "J_Bip_C_Hips":       {"loc": (0.0, 0.008, 0.0), "rot": (0.0, -2.0, -1.5)},
        "J_Bip_C_Spine":      {"rot": (-1.0, 1.5, 1.0)},
        "J_Bip_C_Chest":      {"rot": (-3.5, 0.0, 0.0)},
        "J_Bip_C_Head":       {"rot": (-1.0, 3.0, -2.0)},
        "J_Bip_L_UpperArm":   {"rot": (6.0, 0.0, -32.0)},
        "J_Bip_R_UpperArm":   {"rot": (6.0, 0.0, 32.0)},
        "J_Bip_L_LowerArm":   {"rot": (16.0, 0.0, -4.0)},
        "J_Bip_R_LowerArm":   {"rot": (16.0, 0.0, 4.0)},
        "J_Bip_L_UpperLeg":   {"rot": (-1.5, 0.0, -1.5)},
        "J_Bip_L_LowerLeg":   {"rot": (2.5, 0.0, 0.0)},
        "J_Bip_R_UpperLeg":   {"rot": (0.5, 0.0, 2.0)},
        "J_Bip_R_LowerLeg":   {"rot": (2.5, 0.0, 0.0)},
    })
    actions["Act_Idle"] = _create_shared_object_action(
        "Act_Idle", 60, True, ref_arm, {1: idle_f1, 30: idle_f30, 60: idle_f1}
    )

    # 2) Act_Walk (走路 — 32f cyclic)
    walk_l_contact = {
        "J_Bip_C_Hips":     {"loc": (0.0, -0.025, 0.0), "rot": (4.0, -7.0, 3.0)},
        "J_Bip_C_Spine":    {"rot": (3.0, 4.0, -2.0)},
        "J_Bip_C_Chest":    {"rot": (2.0, 6.0, -1.5)},
        "J_Bip_C_Head":     {"rot": (-3.0, -4.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-26.0, 0.0, -1.0)},
        "J_Bip_L_LowerLeg": {"rot": (8.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (-8.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (22.0, 0.0, 1.0)},
        "J_Bip_R_LowerLeg": {"rot": (16.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (12.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (-18.0, 0.0, -34.0)},
        "J_Bip_L_LowerArm": {"rot": (14.0, 0.0, -4.0)},
        "J_Bip_R_UpperArm": {"rot": (24.0, 0.0, 34.0)},
        "J_Bip_R_LowerArm": {"rot": (28.0, 0.0, 4.0)},
    }
    walk_l_pass = {
        "J_Bip_C_Hips":     {"loc": (0.0, 0.012, 0.0), "rot": (3.0, 0.0, -3.5)},
        "J_Bip_C_Spine":    {"rot": (2.0, 0.0, 2.0)},
        "J_Bip_C_Chest":    {"rot": (1.0, 0.0, 1.5)},
        "J_Bip_C_Head":     {"rot": (-1.5, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-4.0, 0.0, -1.0)},
        "J_Bip_L_LowerLeg": {"rot": (6.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-14.0, 0.0, 1.0)},
        "J_Bip_R_LowerLeg": {"rot": (45.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (10.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (2.0, 0.0, -34.0)},
        "J_Bip_L_LowerArm": {"rot": (18.0, 0.0, -4.0)},
        "J_Bip_R_UpperArm": {"rot": (2.0, 0.0, 34.0)},
        "J_Bip_R_LowerArm": {"rot": (18.0, 0.0, 4.0)},
    }
    walk_r_contact = {
        "J_Bip_C_Hips":     {"loc": (0.0, -0.025, 0.0), "rot": (4.0, 7.0, -3.0)},
        "J_Bip_C_Spine":    {"rot": (3.0, -4.0, 2.0)},
        "J_Bip_C_Chest":    {"rot": (2.0, -6.0, 1.5)},
        "J_Bip_C_Head":     {"rot": (-3.0, 4.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-26.0, 0.0, 1.0)},
        "J_Bip_R_LowerLeg": {"rot": (8.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (-8.0, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (22.0, 0.0, -1.0)},
        "J_Bip_L_LowerLeg": {"rot": (16.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (12.0, 0.0, 0.0)},
        "J_Bip_R_UpperArm": {"rot": (-18.0, 0.0, 34.0)},
        "J_Bip_R_LowerArm": {"rot": (14.0, 0.0, 4.0)},
        "J_Bip_L_UpperArm": {"rot": (24.0, 0.0, -34.0)},
        "J_Bip_L_LowerArm": {"rot": (28.0, 0.0, -4.0)},
    }
    walk_r_pass = {
        "J_Bip_C_Hips":     {"loc": (0.0, 0.012, 0.0), "rot": (3.0, 0.0, 3.5)},
        "J_Bip_C_Spine":    {"rot": (2.0, 0.0, -2.0)},
        "J_Bip_C_Chest":    {"rot": (1.0, 0.0, -1.5)},
        "J_Bip_C_Head":     {"rot": (-1.5, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-4.0, 0.0, 1.0)},
        "J_Bip_R_LowerLeg": {"rot": (6.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-14.0, 0.0, -1.0)},
        "J_Bip_L_LowerLeg": {"rot": (45.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (10.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (2.0, 0.0, -34.0)},
        "J_Bip_L_LowerArm": {"rot": (18.0, 0.0, -4.0)},
        "J_Bip_R_UpperArm": {"rot": (2.0, 0.0, 34.0)},
        "J_Bip_R_LowerArm": {"rot": (18.0, 0.0, 4.0)},
    }
    actions["Act_Walk"] = _create_shared_object_action(
        "Act_Walk", 32, True, ref_arm,
        {1: walk_l_contact, 9: walk_l_pass, 17: walk_r_contact, 25: walk_r_pass, 33: walk_l_contact},
    )

    # 3) Act_Run (跑步 — 20f cyclic)
    run_l_stride = {
        "J_Bip_C_Hips":     {"loc": (0.0, 0.035, 0.0), "rot": (14.0, -14.0, 4.0)},
        "J_Bip_C_Spine":    {"rot": (8.0, 8.0, -2.0)},
        "J_Bip_C_Chest":    {"rot": (6.0, 10.0, -2.0)},
        "J_Bip_C_Head":     {"rot": (-16.0, -6.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-52.0, 0.0, -2.0)},
        "J_Bip_L_LowerLeg": {"rot": (40.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (-8.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (38.0, 0.0, 2.0)},
        "J_Bip_R_LowerLeg": {"rot": (62.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (24.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (-35.0, 0.0, -32.0)},
        "J_Bip_L_LowerArm": {"rot": (74.0, 0.0, -6.0)},
        "J_Bip_R_UpperArm": {"rot": (44.0, 0.0, 32.0)},
        "J_Bip_R_LowerArm": {"rot": (82.0, 0.0, 6.0)},
    }
    run_l_down = {
        "J_Bip_C_Hips":     {"loc": (0.0, -0.055, 0.0), "rot": (15.0, -3.0, -2.0)},
        "J_Bip_C_Spine":    {"rot": (7.0, 2.0, 1.0)},
        "J_Bip_C_Chest":    {"rot": (5.0, 2.0, 1.0)},
        "J_Bip_C_Head":     {"rot": (-14.0, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-22.0, 0.0, -1.0)},
        "J_Bip_L_LowerLeg": {"rot": (32.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (-6.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (8.0, 0.0, 1.0)},
        "J_Bip_R_LowerLeg": {"rot": (82.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (18.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (4.0, 0.0, -32.0)},
        "J_Bip_L_LowerArm": {"rot": (78.0, 0.0, -5.0)},
        "J_Bip_R_UpperArm": {"rot": (4.0, 0.0, 32.0)},
        "J_Bip_R_LowerArm": {"rot": (78.0, 0.0, 5.0)},
    }
    run_r_stride = {
        "J_Bip_C_Hips":     {"loc": (0.0, 0.035, 0.0), "rot": (14.0, 14.0, -4.0)},
        "J_Bip_C_Spine":    {"rot": (8.0, -8.0, 2.0)},
        "J_Bip_C_Chest":    {"rot": (6.0, -10.0, 2.0)},
        "J_Bip_C_Head":     {"rot": (-16.0, 6.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-52.0, 0.0, 2.0)},
        "J_Bip_R_LowerLeg": {"rot": (40.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (-8.0, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (38.0, 0.0, -2.0)},
        "J_Bip_L_LowerLeg": {"rot": (62.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (24.0, 0.0, 0.0)},
        "J_Bip_R_UpperArm": {"rot": (-35.0, 0.0, 32.0)},
        "J_Bip_R_LowerArm": {"rot": (74.0, 0.0, 6.0)},
        "J_Bip_L_UpperArm": {"rot": (44.0, 0.0, -32.0)},
        "J_Bip_L_LowerArm": {"rot": (82.0, 0.0, -6.0)},
    }
    run_r_down = {
        "J_Bip_C_Hips":     {"loc": (0.0, -0.055, 0.0), "rot": (15.0, 3.0, 2.0)},
        "J_Bip_C_Spine":    {"rot": (7.0, -2.0, -1.0)},
        "J_Bip_C_Chest":    {"rot": (5.0, -2.0, -1.0)},
        "J_Bip_C_Head":     {"rot": (-14.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-22.0, 0.0, 1.0)},
        "J_Bip_R_LowerLeg": {"rot": (32.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (-6.0, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (8.0, 0.0, -1.0)},
        "J_Bip_L_LowerLeg": {"rot": (82.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (18.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (4.0, 0.0, -32.0)},
        "J_Bip_L_LowerArm": {"rot": (78.0, 0.0, -5.0)},
        "J_Bip_R_UpperArm": {"rot": (4.0, 0.0, 32.0)},
        "J_Bip_R_LowerArm": {"rot": (78.0, 0.0, 5.0)},
    }
    actions["Act_Run"] = _create_shared_object_action(
        "Act_Run", 20, True, ref_arm,
        {1: run_l_stride, 6: run_l_down, 11: run_r_stride, 16: run_r_down, 21: run_l_stride},
    )

    # 4) Act_Jump (跳跃 — 40f)
    jump_stand = _merge_poses(base_arms, {
        "J_Bip_C_Hips":     {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
        "J_Bip_C_Spine":    {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_C_Chest":    {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_C_Head":     {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_L_LowerLeg": {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_R_LowerLeg": {"rot": (0.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (0.0, 0.0, 0.0)},
    })
    jump_crouch = {
        "J_Bip_C_Hips":     {"loc": (0.0, -0.18, 0.0), "rot": (16.0, 0.0, 0.0)},
        "J_Bip_C_Spine":    {"rot": (10.0, 0.0, 0.0)},
        "J_Bip_C_Chest":    {"rot": (6.0, 0.0, 0.0)},
        "J_Bip_C_Head":     {"rot": (-18.0, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-56.0, 0.0, -3.0)},
        "J_Bip_L_LowerLeg": {"rot": (78.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (-22.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-56.0, 0.0, 3.0)},
        "J_Bip_R_LowerLeg": {"rot": (78.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (-22.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (-32.0, 0.0, -26.0)},
        "J_Bip_L_LowerArm": {"rot": (28.0, 0.0, 0.0)},
        "J_Bip_R_UpperArm": {"rot": (-32.0, 0.0, 26.0)},
        "J_Bip_R_LowerArm": {"rot": (28.0, 0.0, 0.0)},
    }
    jump_apex = {
        "J_Bip_C_Hips":     {"loc": (0.0, 0.38, 0.0), "rot": (-6.0, 0.0, 0.0)},
        "J_Bip_C_Spine":    {"rot": (-5.0, 0.0, 0.0)},
        "J_Bip_C_Chest":    {"rot": (-5.0, 0.0, 0.0)},
        "J_Bip_C_Head":     {"rot": (6.0, 0.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-44.0, 0.0, -5.0)},
        "J_Bip_L_LowerLeg": {"rot": (88.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (28.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-26.0, 0.0, 5.0)},
        "J_Bip_R_LowerLeg": {"rot": (72.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (28.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (24.0, 0.0, 48.0)},
        "J_Bip_L_LowerArm": {"rot": (22.0, 0.0, 12.0)},
        "J_Bip_R_UpperArm": {"rot": (24.0, 0.0, -48.0)},
        "J_Bip_R_LowerArm": {"rot": (22.0, 0.0, -12.0)},
    }
    actions["Act_Jump"] = _create_shared_object_action(
        "Act_Jump", 40, False, ref_arm,
        {1: jump_stand, 10: jump_crouch, 22: jump_apex, 33: jump_crouch, 40: jump_stand},
    )

    # 5) Act_Sit (坐 — 40f seated classroom desk pose)
    sit_f1 = {
        "J_Bip_C_Hips":     {"loc": (0.0, -0.40, 0.0), "rot": (-4.0, 0.0, 0.0)},
        "J_Bip_C_Spine":    {"rot": (4.0, 0.0, 0.0)},
        "J_Bip_C_Chest":    {"rot": (2.0, 0.0, 0.0)},
        "J_Bip_C_Head":     {"rot": (2.0, -2.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-84.0, 0.0, 2.5)},
        "J_Bip_L_LowerLeg": {"rot": (86.0, 0.0, 0.0)},
        "J_Bip_L_Foot":     {"rot": (2.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-84.0, 0.0, -2.5)},
        "J_Bip_R_LowerLeg": {"rot": (86.0, 0.0, 0.0)},
        "J_Bip_R_Foot":     {"rot": (2.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (10.0, 0.0, -38.0)},
        "J_Bip_L_LowerArm": {"rot": (34.0, 0.0, -18.0)},
        "J_Bip_R_UpperArm": {"rot": (10.0, 0.0, 38.0)},
        "J_Bip_R_LowerArm": {"rot": (34.0, 0.0, 18.0)},
    }
    sit_f20 = _merge_poses(sit_f1, {
        "J_Bip_C_Chest": {"rot": (0.5, 0.0, 0.0)},
        "J_Bip_C_Head":  {"rot": (0.0, 3.0, 1.5)},
    })
    actions["Act_Sit"] = _create_shared_object_action(
        "Act_Sit", 40, True, ref_arm, {1: sit_f1, 20: sit_f20, 40: sit_f1}
    )

    # 6) Act_Lie (躺 — 40f relaxed supine nap in clean side-profile!)
    lie_f1 = {
        "J_Bip_C_Hips":     {"loc": (0.0, -0.82, 0.0), "rot": (-88.0, 88.0, 0.0)},
        "J_Bip_C_Spine":    {"rot": (-2.0, 0.0, 0.0)},
        "J_Bip_C_Chest":    {"rot": (-2.0, 0.0, 0.0)},
        "J_Bip_C_Head":     {"rot": (12.0, -15.0, 0.0)},
        "J_Bip_L_UpperLeg": {"rot": (-8.0, 0.0, -3.0)},
        "J_Bip_L_LowerLeg": {"rot": (14.0, 0.0, 0.0)},
        "J_Bip_R_UpperLeg": {"rot": (-14.0, 0.0, 4.0)},
        "J_Bip_R_LowerLeg": {"rot": (22.0, 0.0, 0.0)},
        "J_Bip_L_UpperArm": {"rot": (4.0, 0.0, -34.0)},
        "J_Bip_L_LowerArm": {"rot": (10.0, 0.0, -6.0)},
        "J_Bip_R_UpperArm": {"rot": (6.0, 0.0, 34.0)},
        "J_Bip_R_LowerArm": {"rot": (14.0, 0.0, 8.0)},
    }
    lie_f20 = _merge_poses(lie_f1, {
        "J_Bip_C_Chest": {"rot": (-4.5, 0.0, 0.0)},
        "J_Bip_C_Head":  {"rot": (10.0, -12.0, 0.0)},
    })
    actions["Act_Lie"] = _create_shared_object_action(
        "Act_Lie", 40, True, ref_arm, {1: lie_f1, 20: lie_f20, 40: lie_f1}
    )

    # 7) Act_Wave (挥手打招呼 — 40f cheerful head-height greeting!)
    wave_a = _merge_poses(base_arms, {
        "J_Bip_C_Hips":     {"loc": (0.0, 0.0, 0.0), "rot": (0.0, -4.0, 2.0)},
        "J_Bip_C_Chest":    {"rot": (-2.0, 6.0, -2.0)},
        "J_Bip_C_Head":     {"rot": (-2.0, 3.0, -5.0)},
        "J_Bip_R_UpperArm": {"rot": (16.0, 0.0, -76.0)},
        "J_Bip_R_LowerArm": {"rot": (18.0, 0.0, -68.0)},
        "J_Bip_R_Hand":     {"rot": (0.0, 0.0, -12.0)},
    })
    wave_b = _merge_poses(wave_a, {
        "J_Bip_C_Head":     {"rot": (-2.0, 3.0, 4.0)},
        "J_Bip_R_LowerArm": {"rot": (18.0, 0.0, -42.0)},
        "J_Bip_R_Hand":     {"rot": (0.0, 0.0, 12.0)},
    })
    actions["Act_Wave"] = _create_shared_object_action(
        "Act_Wave", 40, True, ref_arm, {1: wave_a, 11: wave_b, 21: wave_a, 31: wave_b, 41: wave_a}
    )

    # 8) Act_Think (托腮思考 — 40f pensive chin-rest pose)
    think_f1 = _merge_poses(base_arms, {
        "J_Bip_C_Hips":     {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 4.0, -2.0)},
        "J_Bip_C_Chest":    {"rot": (3.0, -3.0, 1.5)},
        "J_Bip_C_Head":     {"rot": (6.0, -5.0, 7.0)},
        "J_Bip_R_UpperArm": {"rot": (52.0, 0.0, 14.0)},
        "J_Bip_R_LowerArm": {"rot": (108.0, 0.0, 28.0)},
        "J_Bip_L_UpperArm": {"rot": (18.0, 0.0, -28.0)},
        "J_Bip_L_LowerArm": {"rot": (78.0, 0.0, -45.0)},
    })
    think_f20 = _merge_poses(think_f1, {
        "J_Bip_C_Head": {"rot": (8.0, -7.0, 9.0)},
    })
    actions["Act_Think"] = _create_shared_object_action(
        "Act_Think", 40, True, ref_arm, {1: think_f1, 20: think_f20, 40: think_f1}
    )

    # Reset ref_arm to rest
    reset_pose(ref_arm)
    return actions


def build_universal_expression_library(ref_face: bpy.types.Object) -> dict[str, bpy.types.Action]:
    """Build all 7 universal expression KEY Actions targeting VRoid `Fcl_*` BlendShapes."""
    if ref_face is None or ref_face.data.shape_keys is None:
        return {}
    skey = ref_face.data.shape_keys
    valid_keys = set(skey.key_blocks.keys())
    all_touched = sorted({k for preset in VROID_EXPRESSION_PRESETS.values() for k in preset if k in valid_keys})

    expr_actions: dict[str, bpy.types.Action] = {}
    for expr_name in EXPRESSION_NAMES:
        act_name = f"Expr_{expr_name}"
        if act_name in bpy.data.actions:
            bpy.data.actions.remove(bpy.data.actions[act_name])
        act = bpy.data.actions.new(act_name)
        act.use_fake_user = True
        act.use_frame_range = True
        act.frame_start = 1.0
        act.frame_end = 24.0
        act.use_cyclic = (expr_name == "Blink")

        slot = act.slots.new(id_type="KEY", name="VRoidFaceKeys")
        if skey.animation_data is None:
            skey.animation_data_create()
        skey.animation_data.action = act
        skey.animation_data.action_slot = slot

        weights = VROID_EXPRESSION_PRESETS.get(expr_name, {})
        for kname in all_touched:
            dp = f'key_blocks["{kname}"].value'
            fc = act.fcurve_ensure_for_datablock(skey, dp, index=0)
            target_v = float(weights.get(kname, 0.0))
            if expr_name == "Blink":
                pts = [(1.0, 0.0), (8.0, 0.0), (11.0, target_v), (14.0, 0.0), (24.0, 0.0)]
            else:
                pts = [(1.0, 0.0), (6.0, target_v), (18.0, target_v), (24.0, target_v)]
            for fr, val in pts:
                kp = fc.keyframe_points.insert(fr, val)
                kp.interpolation = "BEZIER"
                kp.handle_left_type = "AUTO_CLAMPED"
                kp.handle_right_type = "AUTO_CLAMPED"
            fc.update()

        if hasattr(act, "asset_mark"):
            act.asset_mark()
        expr_actions[act_name] = act

    apply_expression(ref_face, "Neutral")
    return expr_actions


def reset_pose(arm_obj: bpy.types.Object):
    if arm_obj is None:
        return
    if arm_obj.animation_data is not None:
        arm_obj.animation_data.action = None
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def apply_action(arm_obj: bpy.types.Object, action_name: str, frame: int = 1):
    """Assign a universal Slotted Action to any VRoid character rig and evaluate at `frame`."""
    if arm_obj is None:
        return
    act = bpy.data.actions.get(action_name)
    if act is None:
        return
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    arm_obj.animation_data.action = act
    if act.slots:
        arm_obj.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()


def apply_expression(face_obj: bpy.types.Object, expr_name: str, strength: float = 1.0, use_action: bool = False):
    """Apply a universal expression preset directly onto VRoid Face Shape Keys (or via KEY Action)."""
    if face_obj is None or face_obj.data.shape_keys is None:
        return
    skey = face_obj.data.shape_keys
    if use_action:
        act = bpy.data.actions.get(f"Expr_{expr_name}")
        if act is not None:
            if skey.animation_data is None:
                skey.animation_data_create()
            skey.animation_data.action = act
            if act.slots:
                skey.animation_data.action_slot = act.slots[0]
            bpy.context.scene.frame_set(12)
            bpy.context.view_layer.update()
            return
    if skey.animation_data is not None:
        skey.animation_data.action = None
    for kb in skey.key_blocks:
        kb.value = 0.0
    preset = VROID_EXPRESSION_PRESETS.get(expr_name, {})
    for kname, val in preset.items():
        kb = skey.key_blocks.get(kname)
        if kb is not None:
            kb.value = max(0.0, min(1.0, val * strength))
    face_obj.data.update()
