"""Reference-calibrated anatomical proportion calculator (calibrated to SCSP 3D anime game models).

Exact normalized landmark ratios derived from the 10 reference PMX models in `参考模型/`:
- Total height H = 1.000 (feet soles at Z = 0.0, hair crown at Z = H)
- Head+Hair height ~0.168 H (~5.95 heads at 162cm; ~5.55 at 147cm; ~6.35 at 179cm)
- Face mesh: chin ~0.832 H, skull top ~0.968 H, hair crown = 1.000 H, face width ~0.122 H
- Eyes: z ~0.888 H, center x ~0.0275 H, width ~0.031 H (wide expressive anime eyes in lower half of head)
- Neck: super slender (radius ~0.022 H), neck base ~0.805 H -> smoothly sloped trapezius to shoulders
- Shoulders: narrow & feminine (joint x = 0.068 H, z = 0.790 H; outer shoulder width ~0.176 H)
- Torso: chest z = 0.720 H (rx = 0.063 H), waist z = 0.620 H (rx = 0.054 H), hip z = 0.550 H (rx = 0.080 H)
- Legs: hip joint = 0.554 H, crotch = 0.506 H, knee = 0.322 H, calf = 0.220 H, ankle = 0.062 H
- Arms: upper_arm = 0.134 H, forearm = 0.126 H, hand = 0.082 H (A-pose ~38 deg down from horizontal)

Coordinate Convention (Blender Standard):
- +Z = Up, -Y = Front, +X = Character's Left (-X = Character's Right)
"""

from dataclasses import dataclass
import math
from mathutils import Vector

from .character_specs import CharacterSpec


@dataclass
class BodyLandmarks:
    height: float
    # Head & face geometry
    head_h: float          # Skull chin-to-skull-top height (~0.138 H)
    head_w: float          # Face width cheek-to-cheek (~0.122 H)
    head_d: float          # Head front-to-back depth (~0.124 H)
    head_center_z: float
    chin_z: float
    skull_top_z: float
    crown_z: float         # Hair crown top (= H)
    neck_base_z: float
    neck_top_z: float
    neck_r: float

    # Torso & bust
    shoulder_z: float
    shoulder_joint_x: float
    shoulder_half_w: float
    chest_z: float
    chest_rx: float
    chest_ry: float
    bust_z: float
    bust_depth: float
    bust_radius: float
    waist_z: float
    waist_rx: float
    waist_ry: float
    hip_z: float
    hip_rx: float
    hip_ry: float
    pelvis_z: float
    crotch_z: float

    # Legs (calibrated to SCSP: knee=0.322H, calf=0.220H, ankle=0.062H)
    hip_leg_x: float
    knee_x: float
    ankle_x: float
    leg_x: float           # Alias for ankle/foot center X
    knee_z: float
    calf_z: float
    ankle_z: float
    foot_len: float
    foot_w: float

    # Arms (A-pose ~40 deg down from horizontal, exact SCSP slender lengths)
    arm_angle_deg: float
    upper_arm_len: float
    forearm_len: float
    hand_len: float
    shoulder_pt_l: Vector
    elbow_pt_l: Vector
    wrist_pt_l: Vector
    hand_tip_l: Vector

    # Facial feature anchor coordinates (world meters)
    eye_z: float
    eye_x: float
    eye_y: float
    eye_w: float
    eye_h: float
    brow_z: float
    nose_z: float
    mouth_z: float
    ear_z: float
    ear_x: float
    ear_y: float


def compute_landmarks(spec: CharacterSpec) -> BodyLandmarks:
    """Compute exact real-world (meters) landmarks calibrated to the SCSP reference anime proportions."""
    H = max(1.40, spec.height_cm / 100.0)
    scale_h = H / 1.60

    # Authentic anime head scaling: petite (147cm) ~5.55 heads, standard (160cm) ~5.95 heads, tall (179cm) ~6.40 heads
    # (Total head+hair height = crown_z - chin_z)
    head_total_ratio = 5.55 + (H - 1.47) * (0.85 / 0.32)
    head_total_ratio = max(5.45, min(6.45, head_total_ratio))
    head_total_h = H / head_total_ratio  # ~0.168 H at 160cm (matches SCSP average 0.163..0.183!)

    crown_z = H
    chin_z = crown_z - head_total_h      # ~0.832 H at 160cm (SCSP Mano=0.837, Madoka=0.838, Toru=0.823!)
    # Hair dome adds ~16% volume above the bare skull cranium top
    skull_top_z = crown_z - head_total_h * 0.145
    head_h = skull_top_z - chin_z        # Bare face/skull height (~0.143 H; SCSP M_face=0.135 H)
    head_w = head_h * 0.87               # ~0.124 H (SCSP M_face W=0.120..0.123 H!)
    head_d = head_h * 0.89               # ~0.127 H
    head_center_z = chin_z + head_h * 0.50

    # Build multipliers (subtle & feminine)
    width_mul = {"petite": 0.94, "slender": 0.95, "normal": 1.00, "athletic": 1.06}.get(spec.build, 1.0)

    # Delicate slender anime neck (SCSP: neck_base 首=0.804H, head 頭=0.842H, slender diameter ~0.044H)
    neck_top_z = chin_z + head_h * 0.06
    neck_base_z = chin_z - H * 0.030     # ~0.802 H (matches SCSP 首=0.804 H!)
    neck_r = H * 0.0225 * width_mul      # Slender ~7.2cm diameter at 160cm (vs old thick 9.2cm!)

    # Narrow, naturally sloped feminine shoulders (SCSP 左腕 x=0.068H, z=0.790H)
    shoulder_z = neck_base_z - H * 0.014  # ~0.788 H (matches SCSP 左腕 y=0.790 H!)
    shoulder_joint_x = H * 0.069 * width_mul
    shoulder_half_w = H * 0.088 * width_mul  # Total shoulder span ~0.176 H (graceful, NOT wide/boxy!)

    # Slender feminine torso (SCSP: chest W=0.126H, waist W=0.110H, hip W=0.164H)
    chest_z = H * 0.728
    chest_rx = H * 0.064 * width_mul
    chest_ry = H * 0.045 * width_mul

    bust_z = H * 0.700
    bust_map = {
        "flat": (0.008, 0.028),
        "A":    (0.017, 0.034),
        "B":    (0.026, 0.040),
        "C":    (0.036, 0.045),
        "D":    (0.046, 0.050),
    }
    b_dep, b_rad = bust_map.get(spec.bust, (0.026, 0.040))
    bust_depth = b_dep * scale_h
    bust_radius = b_rad * scale_h

    waist_z = H * 0.622                  # Matches SCSP 上半身=0.593..0.620 H
    waist_rx = H * 0.053 * width_mul     # Cinched feminine waist (W=0.106H bare)
    waist_ry = H * 0.042 * width_mul

    pelvis_z = H * 0.585                 # Matches SCSP 下半身=0.592 H
    hip_z = H * 0.550                    # Matches SCSP 左足=0.554 H!
    hip_rx = H * 0.081 * width_mul       # Matches SCSP Hip W=0.162..0.168 H!
    hip_ry = H * 0.054 * width_mul
    crotch_z = H * 0.506

    # Long, sleek SCSP anime legs (hip=0.554H, knee=0.322H, calf=0.220H, ankle=0.062H!)
    hip_leg_x = H * 0.046 * width_mul    # Matches SCSP Thigh center_x = 0.045 H!
    knee_x = H * 0.036 * width_mul       # Graceful inward taper at knee (SCSP = 0.0355 H!)
    ankle_x = H * 0.039 * width_mul      # Matches SCSP 左足首 x = 0.0392 H!
    knee_z = H * 0.322                   # Matches SCSP 左ひざ y = 0.3228 H! (was 0.275 — HUGE fix!)
    calf_z = H * 0.220                   # Matches SCSP Calf peak = 0.215..0.225 H!
    ankle_z = H * 0.062                  # Matches SCSP 左足首 y = 0.0626 H!
    foot_len = H * 0.128                 # Delicate anime shoe length
    foot_w = H * 0.043

    # Exact SCSP slender arm lengths in clean 38-deg A-pose
    arm_angle_deg = 38.0
    ang = math.radians(arm_angle_deg)
    upper_arm_len = H * 0.135            # SCSP exact = 0.132..0.136 H (was 0.162!)
    forearm_len = H * 0.126              # SCSP exact = 0.125..0.129 H (was 0.148!)
    hand_len = H * 0.080                 # Delicate anime hand

    shoulder_pt_l = Vector((shoulder_joint_x, 0.006 * H, shoulder_z))
    arm_dir_u = Vector((math.cos(ang), 0.02, -math.sin(ang))).normalized()
    elbow_pt_l = shoulder_pt_l + arm_dir_u * upper_arm_len

    # Forearm continues smoothly at ~42 deg down, slightly forward
    ang_f = math.radians(arm_angle_deg + 4.0)
    arm_dir_f = Vector((math.cos(ang_f), -0.04, -math.sin(ang_f))).normalized()
    wrist_pt_l = elbow_pt_l + arm_dir_f * forearm_len
    hand_tip_l = wrist_pt_l + arm_dir_f * hand_len

    # Exact SCSP facial landmarks (M_eye_L: x=[0.012..0.043]H, z=[0.880..0.903]H -> lower 42% of bare skull!)
    eye_z = chin_z + head_h * 0.405      # ~0.890 H (matches SCSP 左目 = 0.893..0.898 H!)
    eye_x = head_w * 0.232               # ~0.0285 H (matches SCSP eye center = 0.0275 H!)
    eye_y = -head_d * 0.475
    eye_w = head_w * 0.268               # ~0.033 H (matches SCSP M_eye_L W = 0.031 H!)
    eye_h = head_h * 0.172               # ~0.024 H (matches SCSP M_eye_L H = 0.021..0.023 H!)
    brow_z = eye_z + head_h * 0.135      # Matches SCSP M_eyebrow z = 0.910 H!
    nose_z = chin_z + head_h * 0.270     # Cute low anime nose tip
    mouth_z = chin_z + head_h * 0.155    # Delicate mouth sitting cleanly above small chin
    ear_z = chin_z + head_h * 0.365      # SCSP ear sits aligned with eye-to-nose band
    ear_x = head_w * 0.495
    ear_y = head_d * 0.04

    return BodyLandmarks(
        height=H,
        head_h=head_h,
        head_w=head_w,
        head_d=head_d,
        head_center_z=head_center_z,
        chin_z=chin_z,
        skull_top_z=skull_top_z,
        crown_z=crown_z,
        neck_base_z=neck_base_z,
        neck_top_z=neck_top_z,
        neck_r=neck_r,
        shoulder_z=shoulder_z,
        shoulder_joint_x=shoulder_joint_x,
        shoulder_half_w=shoulder_half_w,
        chest_z=chest_z,
        chest_rx=chest_rx,
        chest_ry=chest_ry,
        bust_z=bust_z,
        bust_depth=bust_depth,
        bust_radius=bust_radius,
        waist_z=waist_z,
        waist_rx=waist_rx,
        waist_ry=waist_ry,
        hip_z=hip_z,
        hip_rx=hip_rx,
        hip_ry=hip_ry,
        pelvis_z=pelvis_z,
        crotch_z=crotch_z,
        hip_leg_x=hip_leg_x,
        knee_x=knee_x,
        ankle_x=ankle_x,
        leg_x=ankle_x,
        knee_z=knee_z,
        calf_z=calf_z,
        ankle_z=ankle_z,
        foot_len=foot_len,
        foot_w=foot_w,
        arm_angle_deg=arm_angle_deg,
        upper_arm_len=upper_arm_len,
        forearm_len=forearm_len,
        hand_len=hand_len,
        shoulder_pt_l=shoulder_pt_l,
        elbow_pt_l=elbow_pt_l,
        wrist_pt_l=wrist_pt_l,
        hand_tip_l=hand_tip_l,
        eye_z=eye_z,
        eye_x=eye_x,
        eye_y=eye_y,
        eye_w=eye_w,
        eye_h=eye_h,
        brow_z=brow_z,
        nose_z=nose_z,
        mouth_z=mouth_z,
        ear_z=ear_z,
        ear_x=ear_x,
        ear_y=ear_y,
    )
