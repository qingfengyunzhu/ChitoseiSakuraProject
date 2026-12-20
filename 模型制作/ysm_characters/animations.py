"""Universal YSM Actions & Facial Expressions module.

Combines:
  1. All 50 official Yes Steve Model builtin animations (loaded from
     `YSM-Wiki-Issues/yes_steve_model/builtin/default/animations/main.animation.json`).
  2. Refined campus-calibrated schoolgirl actions:
     `idle`, `walk`, `run`, `jump`, `sit`, `lie`, `wave`, `think`
     (with sit height calibrated to school_campus.blend's 0.45m chairs!).
  3. Built-in 3D facial expression animations:
     `expr_neutral`, `expr_smile`, `expr_cry`, `expr_angry`,
     `expr_surprised`, `expr_thinking`, `expr_blink`.
  4. Blender pose & keyframe clip definitions (`ACTION_CLIPS`, `EXPRESSION_POSES`)
     used by `blender_pipeline.py` to bake real Blender Actions & GLB animations.
"""

from __future__ import annotations
import copy
import json
import os
from typing import Any

OFFICIAL_YSM_ANIM_PATH = (
    r"D:\ComputerScience\WorkSpace\261214_school_model"
    r"\YSM-Wiki-Issues\yes_steve_model\builtin\default\animations\main.animation.json"
)


# =============================================================================
# Facial Expression Pose Definitions (Bedrock bone local rot / pos in units)
# Positive Z is back, Negative Z is forward toward viewer.
# Expression plates sit tucked at z=-3.28 inside head; pos=[0,0,-0.22] pops them cleanly out!
# =============================================================================
EXPRESSION_POSES: dict[str, dict[str, dict[str, list[float]]]] = {
    "Neutral": {},
    "Smile": {
        "Expr_HappyEyes": {"pos": [0.0, 0.0, -0.33]},
        "Expr_Smile":     {"pos": [0.0, 0.0, -0.33]},
        "Expr_Blush":     {"pos": [0.0, 0.0, -0.31]},
        "RightEyelid":    {"pos": [0.0, 0.0, 0.55]},
        "LeftEyelid":     {"pos": [0.0, 0.0, 0.55]},
        "RightEyebrow":   {"pos": [0.0, 0.25, 0.0], "rot": [0.0, 0.0, -8.0]},
        "LeftEyebrow":    {"pos": [0.0, 0.25, 0.0], "rot": [0.0, 0.0, 8.0]},
    },
    "Cry": {
        "Expr_Cry":       {"pos": [0.0, 0.0, -0.33]},
        "Expr_Tears":     {"pos": [0.0, 0.0, -0.32]},
        "RightEyebrow":   {"pos": [0.0, 0.12, 0.0], "rot": [0.0, 0.0, -18.0]},
        "LeftEyebrow":    {"pos": [0.0, 0.12, 0.0], "rot": [0.0, 0.0, 18.0]},
        "RightEyelid":    {"pos": [0.0, -0.28, 0.0], "rot": [0.0, 0.0, -10.0]},
        "LeftEyelid":     {"pos": [0.0, -0.28, 0.0], "rot": [0.0, 0.0, 10.0]},
    },
    "Angry": {
        "Expr_Angry":     {"pos": [0.0, 0.0, -0.33]},
        "Expr_AngerMark": {"pos": [0.0, 0.0, -0.92]},
        "RightEyebrow":   {"pos": [0.0, -0.20, 0.0], "rot": [0.0, 0.0, 22.0]},
        "LeftEyebrow":    {"pos": [0.0, -0.20, 0.0], "rot": [0.0, 0.0, -22.0]},
        "RightEyelid":    {"pos": [0.0, -0.24, 0.0], "rot": [0.0, 0.0, 14.0]},
        "LeftEyelid":     {"pos": [0.0, -0.24, 0.0], "rot": [0.0, 0.0, -14.0]},
    },
    "Surprised": {
        "Expr_Surprised": {"pos": [0.0, 0.0, -0.33]},
        "Expr_Blush":     {"pos": [0.0, 0.0, -0.31]},
        "RightEyebrow":   {"pos": [0.0, 0.44, 0.0], "rot": [0.0, 0.0, -8.0]},
        "LeftEyebrow":    {"pos": [0.0, 0.44, 0.0], "rot": [0.0, 0.0, 8.0]},
        "RightEyelid":    {"pos": [0.0, 0.24, 0.0]},
        "LeftEyelid":     {"pos": [0.0, 0.24, 0.0]},
    },
    "Thinking": {
        "Expr_Thinking":  {"pos": [0.0, 0.0, -0.33]},
        "RightEyebrow":   {"pos": [0.0, 0.28, 0.0], "rot": [0.0, 0.0, -10.0]},
        "LeftEyebrow":    {"pos": [0.0, -0.10, 0.0], "rot": [0.0, 0.0, -10.0]},
        "RightEyesBase":  {"pos": [0.18, 0.06, 0.0]},
        "LeftEyesBase":   {"pos": [0.18, 0.06, 0.0]},
    },
    "Blink": {
        "Expr_BlinkEyes": {"pos": [0.0, 0.0, -0.33]},
        "RightEyelid":    {"pos": [0.0, 0.0, 0.55]},
        "LeftEyelid":     {"pos": [0.0, 0.0, 0.55]},
    },
}


# =============================================================================
# Universal Static Showcase Poses (for renders & keyframe interpolation)
# Bedrock angles [rx, ry, rz] in degrees; Root pos in Bedrock units.
# Note on Bedrock Z-rotation sign:
#   Hanging arm (rx > -90):  LeftArm (+X) -rz = OUTWARD; RightArm (-X) +rz = OUTWARD.
#   Raised arm  (rx < -90):  LeftArm (+X) +rz = OUTWARD; RightArm (-X) -rz = OUTWARD.
# =============================================================================
STATIC_ACTION_POSES: dict[str, dict[str, dict[str, list[float]]]] = {
    "Idle": {
        "AllBody":      {"rot": [0, 0, 0]},
        "Head":         {"rot": [2.0, 4.0, 1.5]},
        "LeftArm":      {"rot": [2.0, 0, -7.5]},
        "RightArm":     {"rot": [2.0, 0, 7.5]},
        "LeftForeArm":  {"rot": [-7.0, 0, 0]},
        "RightForeArm": {"rot": [-7.0, 0, 0]},
        "FLongHair":    {"rot": [3.0, 0, 0]},
    },
    "Walk": {
        "Root":         {"pos": [0, 0.45, 0]},
        "AllBody":      {"rot": [4.0, 0, 0]},
        "UpBody":       {"rot": [0, -7.0, 0]},
        "Head":         {"rot": [-2.0, 5.0, 0]},
        "LeftLeg":      {"rot": [-26.0, 0, 0]},
        "LeftLowerLeg": {"rot": [10.0, 0, 0]},
        "LeftFoot":     {"rot": [12.0, 0, 0]},
        "RightLeg":     {"rot": [24.0, 0, 0]},
        "RightLowerLeg":{"rot": [28.0, 0, 0]},
        "LeftArm":      {"rot": [22.0, 0, -8.5]},
        "LeftForeArm":  {"rot": [-16.0, 0, 0]},
        "RightArm":     {"rot": [-26.0, 0, 8.5]},
        "RightForeArm": {"rot": [-22.0, 0, 0]},
        "FrontSkirt":   {"rot": [-22.0, 0, 0]},
        "BackSkirt":    {"rot": [18.0, 0, 0]},
        "FLongHair":    {"rot": [9.0, 0, 0]},
        "MLongHair":    {"rot": [6.0, 0, 0]},
    },
    "Run": {
        "Root":         {"pos": [0, 1.8, 0]},
        "AllBody":      {"rot": [14.0, 0, 0]},
        "UpBody":       {"rot": [4.0, 12.0, 0]},
        "Head":         {"rot": [-10.0, -8.0, 0]},
        "LeftLeg":      {"rot": [-46.0, 0, 0]},
        "LeftLowerLeg": {"rot": [42.0, 0, 0]},
        "RightLeg":     {"rot": [36.0, 0, 0]},
        "RightLowerLeg":{"rot": [62.0, 0, 0]},
        "LeftArm":      {"rot": [44.0, 0, -11.0]},
        "LeftForeArm":  {"rot": [-74.0, 0, 0]},
        "RightArm":     {"rot": [-50.0, 0, 11.0]},
        "RightForeArm": {"rot": [-68.0, 0, 0]},
        "FrontSkirt":   {"rot": [-36.0, 0, 0]},
        "BackSkirt":    {"rot": [32.0, 0, 0]},
        "FLongHair":    {"rot": [22.0, 0, 0]},
        "MLongHair":    {"rot": [16.0, 0, 0]},
        "PonyTail":     {"rot": [28.0, 0, 0]},
        "TailLeft":     {"rot": [22.0, 0, 12.0]},
        "TailRight":    {"rot": [22.0, 0, -12.0]},
    },
    "Jump": {
        "Root":         {"pos": [0, 7.2, 0]},
        "AllBody":      {"rot": [-6.0, 0, 0]},
        "Head":         {"rot": [-8.0, 0, -4.0]},
        "LeftArm":      {"rot": [-134.0, 0, 26.0]},
        "LeftForeArm":  {"rot": [-18.0, 0, 0]},
        "RightArm":     {"rot": [-128.0, 0, -26.0]},
        "RightForeArm": {"rot": [-20.0, 0, 0]},
        "LeftLeg":      {"rot": [-32.0, 0, -5.0]},
        "LeftLowerLeg": {"rot": [68.0, 0, 0]},
        "RightLeg":     {"rot": [-16.0, 0, 5.0]},
        "RightLowerLeg":{"rot": [52.0, 0, 0]},
        "FrontSkirt":   {"rot": [-28.0, 0, 0]},
        "BackSkirt":    {"rot": [26.0, 0, 0]},
        "LeftSkirt":    {"rot": [0, 0, 16.0]},
        "RightSkirt":   {"rot": [0, 0, -16.0]},
        "FLongHair":    {"rot": [26.0, 0, 0]},
        "MLongHair":    {"rot": [18.0, 0, 0]},
        "PonyTail":     {"rot": [34.0, 0, 0]},
    },
    "Sit": {
        # Calibrated for authentic 40.5u original YSM rig (21.15u legs -> sits flush on 0.45m chair!)
        "Root":         {"pos": [0, -8.4, 0]},
        "AllBody":      {"rot": [-3.0, 0, 0]},
        "Head":         {"rot": [4.0, 5.0, 0]},
        "LeftLeg":      {"rot": [-88.0, -3.0, 0]},
        "LeftLowerLeg": {"rot": [88.0, 0, 0]},
        "RightLeg":     {"rot": [-88.0, 3.0, 0]},
        "RightLowerLeg":{"rot": [88.0, 0, 0]},
        "LeftArm":      {"rot": [-28.0, 0, -8.0]},
        "LeftForeArm":  {"rot": [-42.0, 14.0, 0]},
        "RightArm":     {"rot": [-28.0, 0, 8.0]},
        "RightForeArm": {"rot": [-42.0, -14.0, 0]},
        "FrontSkirt":   {"pos": [0, 1.35, -0.45], "rot": [-82.0, 0, 0]},
        "BackSkirt":    {"rot": [12.0, 0, 0]},
        "LeftSkirt":    {"rot": [-24.0, 0, 10.0]},
        "RightSkirt":   {"rot": [-24.0, 0, -10.0]},
        "FLongHair":    {"rot": [10.0, 0, 0]},
    },
    "Lie": {
        # Lying peacefully on back cleanly above floor!
        "Root":         {"pos": [0, 3.8, 0]},
        "MAllBody":     {"rot": [-90.0, 0, 0]},
        "Head":         {"rot": [6.0, 10.0, 0]},
        "LeftArm":      {"rot": [-8.0, 0, -16.0]},
        "LeftForeArm":  {"rot": [-14.0, 0, 0]},
        "RightArm":     {"rot": [-8.0, 0, 16.0]},
        "RightForeArm": {"rot": [-16.0, 0, 0]},
        "LeftLeg":      {"rot": [4.0, 0, -4.0]},
        "RightLeg":     {"rot": [6.0, 0, 4.0]},
        "RightLowerLeg":{"rot": [10.0, 0, 0]},
        "FrontSkirt":   {"rot": [-4.0, 0, 0]},
        "BackSkirt":    {"rot": [4.0, 0, 0]},
    },
    "Wave": {
        "AllBody":      {"rot": [0, -8.0, -2.0]},
        "Head":         {"rot": [-4.0, 8.0, -8.0]},
        "RightArm":     {"rot": [-144.0, 0, -28.0]},
        "RightForeArm": {"rot": [-18.0, 0, -16.0]},
        "LeftArm":      {"rot": [6.0, 0, -12.0]},
        "LeftForeArm":  {"rot": [-24.0, 0, 0]},
        "LeftLeg":      {"rot": [-4.0, 0, -3.0]},
        "RightLeg":     {"rot": [6.0, 0, 3.0]},
    },
    "Think": {
        "AllBody":      {"rot": [3.0, 6.0, 0]},
        "Head":         {"rot": [8.0, -8.0, 8.0]},
        "RightArm":     {"rot": [-74.0, 16.0, 8.0]},
        "RightForeArm": {"rot": [-98.0, -16.0, 0]},
        "LeftArm":      {"rot": [-24.0, -10.0, -12.0]},
        "LeftForeArm":  {"rot": [-72.0, 32.0, 0]},
        "LeftLeg":      {"rot": [-4.0, 0, -3.0]},
        "RightLeg":     {"rot": [4.0, 0, 3.0]},
    },
}


# =============================================================================
# Multi-Keyframe Cyclic Action Clips (used for Blender Actions + GLB + YSM JSON)
# Each clip is (length_sec, loop_bool, {time_sec: pose_dict})
# =============================================================================
def _mirror_pose(pose: dict[str, dict[str, list[float]]]) -> dict[str, dict[str, list[float]]]:
    """Mirror Left/Right limb & twist angles for seamless walk/run second half-cycle."""
    out: dict[str, dict[str, list[float]]] = {}
    for bname, tr in pose.items():
        if bname.startswith("Left"):
            tgt = "Right" + bname[4:]
        elif bname.startswith("Right"):
            tgt = "Left" + bname[5:]
        else:
            tgt = bname
        ntr: dict[str, list[float]] = {}
        if "pos" in tr:
            p = tr["pos"]
            ntr["pos"] = [-p[0], p[1], p[2]]
        if "rot" in tr:
            r = tr["rot"]
            if bname.startswith(("Left", "Right")):
                ntr["rot"] = [r[0], -r[1], -r[2]]
            else:
                ntr["rot"] = [r[0], -r[1], -r[2]]
        out[tgt] = ntr
    return out


ACTION_CLIPS: dict[str, tuple[float, bool, dict[float, dict[str, dict[str, list[float]]]]]] = {
    "Idle": (2.0, True, {
        0.0: STATIC_ACTION_POSES["Idle"],
        1.0: {
            "Root": {"pos": [0, 0.25, 0]},
            "Head": {"rot": [-1.5, -3.0, -1.5]},
            "LeftArm": {"rot": [4.0, 0, -8.5]},
            "RightArm": {"rot": [4.0, 0, 8.5]},
            "LeftForeArm": {"rot": [-10.0, 0, 0]},
            "RightForeArm": {"rot": [-10.0, 0, 0]},
            "FLongHair": {"rot": [5.5, 0, 0]},
        },
        2.0: STATIC_ACTION_POSES["Idle"],
    }),
    "Walk": (0.8, True, {
        0.0: STATIC_ACTION_POSES["Walk"],
        0.2: {"Root": {"pos": [0, 0.85, 0]}, "AllBody": {"rot": [3.0, 0, 0]}, "LeftLeg": {"rot": [-4, 0, 0]}, "RightLeg": {"rot": [4, 0, 0]}, "LeftArm": {"rot": [4, 0, -8]}, "RightArm": {"rot": [-4, 0, 8]}},
        0.4: _mirror_pose(STATIC_ACTION_POSES["Walk"]),
        0.6: {"Root": {"pos": [0, 0.85, 0]}, "AllBody": {"rot": [3.0, 0, 0]}, "LeftLeg": {"rot": [4, 0, 0]}, "RightLeg": {"rot": [-4, 0, 0]}, "LeftArm": {"rot": [-4, 0, -8]}, "RightArm": {"rot": [4, 0, 8]}},
        0.8: STATIC_ACTION_POSES["Walk"],
    }),
    "Run": (0.56, True, {
        0.0: STATIC_ACTION_POSES["Run"],
        0.14: {"Root": {"pos": [0, 0.4, 0]}, "AllBody": {"rot": [12.0, 0, 0]}, "LeftLeg": {"rot": [-6, 0, 0]}, "RightLeg": {"rot": [12, 0, 0]}, "RightLowerLeg": {"rot": [42, 0, 0]}, "LeftArm": {"rot": [10, 0, -10]}, "LeftForeArm": {"rot": [-68, 0, 0]}, "RightArm": {"rot": [-10, 0, 10]}, "RightForeArm": {"rot": [-68, 0, 0]}},
        0.28: _mirror_pose(STATIC_ACTION_POSES["Run"]),
        0.42: {"Root": {"pos": [0, 0.4, 0]}, "AllBody": {"rot": [12.0, 0, 0]}, "LeftLeg": {"rot": [12, 0, 0]}, "LeftLowerLeg": {"rot": [42, 0, 0]}, "RightLeg": {"rot": [-6, 0, 0]}, "LeftArm": {"rot": [-10, 0, -10]}, "LeftForeArm": {"rot": [-68, 0, 0]}, "RightArm": {"rot": [10, 0, 10]}, "RightForeArm": {"rot": [-68, 0, 0]}},
        0.56: STATIC_ACTION_POSES["Run"],
    }),
    "Jump": (0.9, False, {
        0.0: STATIC_ACTION_POSES["Idle"],
        0.18: {"Root": {"pos": [0, -3.2, 0]}, "AllBody": {"rot": [14, 0, 0]}, "LeftLeg": {"rot": [-36, 0, 0]}, "LeftLowerLeg": {"rot": [66, 0, 0]}, "RightLeg": {"rot": [-36, 0, 0]}, "RightLowerLeg": {"rot": [66, 0, 0]}, "LeftArm": {"rot": [34, 0, -12]}, "RightArm": {"rot": [34, 0, 12]}},
        0.45: STATIC_ACTION_POSES["Jump"],
        0.72: {"Root": {"pos": [0, -2.4, 0]}, "AllBody": {"rot": [10, 0, 0]}, "LeftLeg": {"rot": [-28, 0, 0]}, "LeftLowerLeg": {"rot": [52, 0, 0]}, "RightLeg": {"rot": [-28, 0, 0]}, "RightLowerLeg": {"rot": [52, 0, 0]}, "LeftArm": {"rot": [18, 0, -14]}, "RightArm": {"rot": [18, 0, 14]}},
        0.90: STATIC_ACTION_POSES["Idle"],
    }),
    "Sit": (2.0, True, {
        0.0: STATIC_ACTION_POSES["Sit"],
        1.0: {**STATIC_ACTION_POSES["Sit"], "Head": {"rot": [2.0, -5.0, 2.0]}},
        2.0: STATIC_ACTION_POSES["Sit"],
    }),
    "Lie": (2.0, True, {
        0.0: STATIC_ACTION_POSES["Lie"],
        1.0: {**STATIC_ACTION_POSES["Lie"], "Head": {"rot": [4.0, 6.0, 2.0]}},
        2.0: STATIC_ACTION_POSES["Lie"],
    }),
    "Wave": (1.2, True, {
        0.0: STATIC_ACTION_POSES["Wave"],
        0.3: {**STATIC_ACTION_POSES["Wave"], "RightForeArm": {"rot": [-24.0, 0, -14.0]}},
        0.6: {**STATIC_ACTION_POSES["Wave"], "RightForeArm": {"rot": [-24.0, 0, 22.0]}},
        0.9: {**STATIC_ACTION_POSES["Wave"], "RightForeArm": {"rot": [-24.0, 0, -14.0]}},
        1.2: STATIC_ACTION_POSES["Wave"],
    }),
    "Think": (2.0, True, {
        0.0: STATIC_ACTION_POSES["Think"],
        1.0: {**STATIC_ACTION_POSES["Think"], "Head": {"rot": [10.0, -12.0, 10.0]}},
        2.0: STATIC_ACTION_POSES["Think"],
    }),
}


# =============================================================================
# Bedrock main.animation.json Generator
# =============================================================================
def _clip_to_bedrock_anim(length: float, loop: bool, frames: dict[float, dict[str, dict[str, list[float]]]]) -> dict[str, Any]:
    bones: dict[str, dict[str, dict[str, list[float]]]] = {}
    all_bones: set[str] = set()
    for p in frames.values():
        all_bones.update(p.keys())

    for bname in sorted(all_bones):
        rot_kf: dict[str, list[float]] = {}
        pos_kf: dict[str, list[float]] = {}
        has_rot = any("rot" in frames[t].get(bname, {}) for t in frames)
        has_pos = any("pos" in frames[t].get(bname, {}) for t in frames)
        for t in sorted(frames.keys()):
            ts = f"{t:.2f}"
            tr = frames[t].get(bname, {})
            if has_rot:
                rot_kf[ts] = tr.get("rot", [0.0, 0.0, 0.0])
            if has_pos:
                pos_kf[ts] = tr.get("pos", [0.0, 0.0, 0.0])
        entry: dict[str, Any] = {}
        if rot_kf:
            entry["rotation"] = rot_kf
        if pos_kf:
            entry["position"] = pos_kf
        if entry:
            bones[bname] = entry

    return {
        "loop": loop,
        "animation_length": length,
        "bones": bones,
    }


def _expr_to_bedrock_anim(pose: dict[str, dict[str, list[float]]]) -> dict[str, Any]:
    bones: dict[str, Any] = {}
    for bname, tr in pose.items():
        entry: dict[str, Any] = {}
        if "rot" in tr:
            entry["rotation"] = tr["rot"]
        if "pos" in tr:
            entry["position"] = tr["pos"]
        bones[bname] = entry
    return {"loop": True, "animation_length": 1.0, "bones": bones}


def build_ysm_animations_json() -> dict[str, Any]:
    """Build complete YSM `main.animation.json` with 50 official animations + custom actions + expressions."""
    if os.path.exists(OFFICIAL_YSM_ANIM_PATH):
        with open(OFFICIAL_YSM_ANIM_PATH, "r", encoding="utf-8") as f:
            base_anim = json.load(f)
    else:
        base_anim = {"format_version": "1.8.0", "animations": {}}

    anims = copy.deepcopy(base_anim.get("animations", {}))

    # Add our campus-calibrated school animations (as dedicated school_* + expression clips,
    # keeping official Minecraft YSM keys intact while updating `sit` for our 42.8u legs!)
    for name, (length, loop, frames) in ACTION_CLIPS.items():
        anims[f"school_{name.lower()}"] = _clip_to_bedrock_anim(length, loop, frames)

    # Also update standard `sit` so YSM in-game sit matches our 42.8u leg proportions cleanly
    anims["sit"] = _clip_to_bedrock_anim(*ACTION_CLIPS["Sit"])

    # Add all 6 facial expression clips!
    for ename, pose in EXPRESSION_POSES.items():
        anims[f"expr_{ename.lower()}"] = _expr_to_bedrock_anim(pose)

    return {"format_version": "1.8.0", "animations": anims}
